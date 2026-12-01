'use strict';
/**
 * kosmos#8439: on Windows, Kosmos's own data folders are made reachable only by the person, SYSTEM and Administrators,
 * so every secret the board keeps in them inherits that: the board token, sender tokens, member and sealing keys,
 * provider keys, community keys, undo copies, and whatever a later writer adds. File modes mean nothing on Windows
 * (Node's chmod only toggles read-only), so the access list is what counts.
 *
 * Measured on the Windows box: inside the person's profile (%APPDATA%\Kosmos) the folder already inherits exactly
 * those three, so nothing is changed there. A data folder moved outside the profile (AGENT_WORKFORCE_DATA under C:\tmp,
 * say) inherits BUILTIN\Users: read and Authenticated Users: create, so every secret in it was readable by every local
 * account. Such a folder is protected once (protect, below).
 *
 * The folder, not each write: the board writes secrets four ways (securewrite.writeSecret, eight hand-rolled writers,
 * appends, copyFileSync; survey on #8439), and an append or a copy takes the folder's inherited list, so a per-write
 * step could never carry them all. The connector's own files under remote\ set their list already (kosmos-relay
 * winacl.rs, #4597); the reset below gives them the same three, inherited.
 *
 * Never on a network drive: a share's permissions are decided by the server, which does not know this computer's
 * account, so granting it there could lock the board out of its own data (review 1). Nor on a FAT drive, which keeps
 * none. Both are reported instead.
 *
 * decide(answer) is the pure rule, so the suites can check it on any computer. ensurePrivateRoot never throws and never
 * blocks the board: it reports what it found and did.
 */
const fs = require('node:fs');
const cp = require('node:child_process');
const path = require('node:path');
const recordacl = require('./win32recordacl');

const { SYSTEM_SID, ADMINISTRATORS_SID, CREATOR_OWNER_SID } = recordacl;
const FAT = /^(FAT|FAT12|FAT16|FAT32|exFAT)$/i;
/* A folder with a million files takes a while to reset; the board does not wait for it anyway. */
const DEFAULT_ICACLS_TIMEOUT_MS = 10 * 60 * 1000;
/* Written in the folder before its contents are reset, 'done' after. 'started' alone means a reset did not finish
   (the box stopped, or icacls was killed), so the next start finishes it even though the folder reads private. */
const MARKER = '.kosmos-private-8439';
/* Review 8: the folder names Kosmos gives its own data folders (engine/store.js APP and LEGACY_APP). */
const KOSMOS_LEAVES = ['kosmos', 'agentworkforce'];

function list(v) { return v == null ? [] : Array.isArray(v) ? v : [v]; }   // ConvertTo-Json's one-item shapes

/**
 * What one folder needs. `answer` is win32recordacl.readAcls's shape for a single folder:
 * { user, dirs: [{ dir, owner, format?, driveType?, rules: [{ sid, name, allow }] }] }.
 * Returns { verdict, loose, foreignOwner }:
 *   verdict 'private'    only the person, SYSTEM, Administrators or CREATOR OWNER are let in, and one of those owns it;
 *           'protect'    anyone else is let in (loose: their SIDs), or another account owns it (foreignOwner);
 *           'network'    a network drive or a share: never changed here;
 *           'fat'        a drive that keeps no access lists;
 *           'unreadable'.
 */
function decide(answer) {
  const unreadable = { verdict: 'unreadable', loose: [], foreignOwner: false };
  if (!answer || typeof answer.user !== 'string' || !answer.user) return unreadable;
  const dirs = list(answer.dirs);
  if (dirs.length !== 1 || !dirs[0] || typeof dirs[0].dir !== 'string') return unreadable;
  const d = dirs[0];
  if (d.dir.startsWith('\\\\') || d.driveType === 'Network') return { verdict: 'network', loose: [], foreignOwner: false };
  if (typeof d.format === 'string' && FAT.test(d.format)) return { verdict: 'fat', loose: [], foreignOwner: false };
  if (d.rules == null || typeof d.owner !== 'string' || !d.owner) return unreadable;
  const own = new Set([answer.user, SYSTEM_SID, ADMINISTRATORS_SID, CREATOR_OWNER_SID]);
  const loose = [];
  for (const r of list(d.rules)) {
    if (!r || typeof r.sid !== 'string') return unreadable;
    if (r.allow === true && !own.has(r.sid) && !loose.includes(r.sid)) loose.push(r.sid);
  }
  // Review 1: an owner keeps the right to read and change the list, so a folder another account owns is not private.
  const foreignOwner = ![answer.user, SYSTEM_SID, ADMINISTRATORS_SID].includes(d.owner);
  // Review 3: owned by another PERSON's account (S-1-5-21-...) that is also let in: a folder shared between two people's
  // accounts on purpose, or one this board runs as the wrong account for. Taking it could lock that person out of their
  // own data, so it is reported, never changed.
  if (foreignOwner && /^S-1-5-21-/.test(d.owner) && list(d.rules).some((r) => r && r.sid === d.owner && r.allow === true)) {
    return { verdict: 'shared', loose, foreignOwner };
  }
  // Review 4: whether the person is let in at all. A folder only SYSTEM and Administrators may enter reads as private
  // (nobody else is let in), and making its contents inherit only would shut the person out of their own files.
  // Review 6: a Deny entry for the person anywhere on the folder counts as not let in (it may deny exactly what matters).
  const userIn = list(d.rules).some((r) => r && r.sid === answer.user && r.allow === true)
    && !list(d.rules).some((r) => r && r.sid === answer.user && r.allow === false);
  // Review 7: whether the folder lets anyone in at all (the state a cut-short change could leave), for the wording.
  const empty = !list(d.rules).some((r) => r && r.allow === true);
  return { verdict: loose.length || foreignOwner ? 'protect' : 'private', loose, foreignOwner, userIn, empty };
}

/* The folder itself, in two calls, GRANT FIRST (review 7): the three are granted for it and, through (OI)(CI),
   everything inside, while inheritance is still on; only then is inheritance turned off (nothing copied from the
   parent) and every other account's own entry removed (review 1: /grant:r replaces only the named accounts' entries).
   Stopped at any point (a kill, a timeout, the board closing), the folder and every file inside still let the person
   in: they hold either the old list or one that includes the person's own entry. *SID form, so no account name has to
   be spelt in any language. */
function icaclsSteps(root, userSid, loose = []) {
  const grant = [root, '/grant:r', `*${userSid}:(OI)(CI)F`, `*${SYSTEM_SID}:(OI)(CI)F`, `*${ADMINISTRATORS_SID}:(OI)(CI)F`, '/Q'];
  const strip = [root, '/inheritance:r'];
  if (loose.length) strip.push('/remove:g', ...loose.map((s) => `*${s}`));
  return [grant, strip.concat('/Q')];
}


function runIcacls(args, { env = process.env, icaclsTimeoutMs = DEFAULT_ICACLS_TIMEOUT_MS } = {}) {
  const exe = path.win32.join(env.SystemRoot || process.env.SystemRoot || 'C:\\Windows', 'System32', 'icacls.exe');
  return new Promise((resolve, reject) => {
    cp.execFile(exe, args, { encoding: 'utf8', timeout: icaclsTimeoutMs, windowsHide: true, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) { reject(new Error(String(stderr || stdout || err.message).trim().split(/\r?\n/)[0] || 'icacls failed')); return; }
      resolve();
    });
  });
}

/* Review 1: the board writes and reads a file there, as itself, after the change, so a list that shut the board out
   is found at once and put back rather than left to break the next write. */
function boardCanUse(root, fsImpl = fs) {
  const probe = path.join(root, `${MARKER}.${process.pid}.probe`);   // review 2: two boards starting at once
  let wrote = false;
  try {
    fsImpl.writeFileSync(probe, 'ok');
    wrote = true;
    return String(fsImpl.readFileSync(probe)) === 'ok';
  } catch { return false; } finally {
    if (wrote) { try { fsImpl.unlinkSync(probe); } catch { /* left: it names this process, and holds nothing */ } }   // review 6
  }
}

/* Review 2: icacls /C exits 0 even when it could not change some files (measured: "Failed processing 1 files", exit 0),
   so its exit says nothing about the contents. They are read instead: every file and folder inside whose list lets
   another account in, or that another account owns. Resolves to that count, or rejects when they cannot be read. */
/* Review 3: one walk does the contents, and never enters a reparse point (a junction or symlink inside could lead out
   of the data folder: icacls /T follows them, /L included, measured by the reviewer). A link itself is left as it is.
   Every other file and folder inside is taken back from another account and made to inherit only (its own entries
   dropped), then read again. Items it cannot handle (a long path, an unreadable list) are counted and named, never fatal.
   Prints JSON: { bad: <items still reachable or owned by another account>, failed: [first paths it could not handle] }. */
const CONTENTS_SCRIPT = [
  '$sidType = [System.Security.Principal.SecurityIdentifier]',
  '$me = [System.Security.Principal.WindowsIdentity]::GetCurrent().User',
  '$user = $me.Value',
  "$own = @($user, 'S-1-5-18', 'S-1-5-32-544', 'S-1-3-0')",
  "$owners = @($user, 'S-1-5-18', 'S-1-5-32-544')",
  /* Review 4: the walk makes everything inside inherit only, so it first proves the folder passes the person's own access
     down (an allow entry for them, inherited by folders and files, with at least Modify). If it does not, nothing inside
     is touched: stripping their own entries would shut them out of their files. */
  "try { $rootAcl = (New-Object System.IO.DirectoryInfo $env:KOSMOS_ACL_ROOT).GetAccessControl() } catch { [Console]::Out.Write((ConvertTo-Json -Compress -InputObject @{ unreadable = $true })); exit 0 }",
  /* Review 7: a Deny for any group the person is in counts too (it can beat an allow the walk would remove). */
  "$mine = @($user) + @([System.Security.Principal.WindowsIdentity]::GetCurrent().Groups | ForEach-Object { $_.Value })",
  '$passes = $false',
  '$both = [System.Security.AccessControl.InheritanceFlags]::ContainerInherit -bor [System.Security.AccessControl.InheritanceFlags]::ObjectInherit',
  '$modify = [System.Security.AccessControl.FileSystemRights]::Modify',
  /* Review 6: and with no propagation flag (NoPropagateInherit stops it one level down, so a grandchild made to inherit
     would get nothing), and no Deny entry for the person on the folder at all. */
  "$none = [System.Security.AccessControl.PropagationFlags]::None",
  "$denied = $false",
  "foreach ($r in $rootAcl.GetAccessRules($true, $true, $sidType)) { $who = $r.IdentityReference.Value; if ([string] $r.AccessControlType -ne 'Allow') { if ($mine -contains $who) { $denied = $true } } elseif ($who -eq $user -and (($r.InheritanceFlags -band $both) -eq $both) -and ($r.PropagationFlags -eq $none) -and (($r.FileSystemRights -band $modify) -eq $modify)) { $passes = $true } }",
  'if ($denied) { $passes = $false }',
  'if (-not $passes) { [Console]::Out.Write((ConvertTo-Json -Compress -InputObject @{ refused = $true })); exit 0 }',
  /* Review 5: a folder that cannot be listed counts as bad, the listing is read whole inside its own try (a lazy one
     could stop part way outside it), links left as they are are counted and named, and `complete` is printed only after
     the walk, so a walk cut short is never read as a clean one. */
  '$bad = 0; $failed = New-Object System.Collections.ArrayList; $links = 0; $linkNames = New-Object System.Collections.ArrayList',
  '$stack = New-Object System.Collections.Stack; $stack.Push($env:KOSMOS_ACL_ROOT)',
  'while ($stack.Count) {',
  '  $dir = $stack.Pop()',
  '  try { $items = @([System.IO.Directory]::GetFileSystemEntries($dir)) } catch { $bad++; if ($failed.Count -lt 5) { [void] $failed.Add($dir) }; continue }',
  '  foreach ($p in $items) {',
  '    try {',
  '      $attr = [System.IO.File]::GetAttributes($p)',
  "      if ($attr -band [System.IO.FileAttributes]::ReparsePoint) { $links++; if ($linkNames.Count -lt 5) { [void] $linkNames.Add($p) }; continue }",
  "      $isDir = [bool] ($attr -band [System.IO.FileAttributes]::Directory)",
  '      if ($isDir) { $info = New-Object System.IO.DirectoryInfo $p } else { $info = New-Object System.IO.FileInfo $p }',
  '      $acl = $info.GetAccessControl()',
  '      if ($owners -notcontains $acl.GetOwner($sidType).Value) { $acl.SetOwner($me) }',
  '      $acl.SetAccessRuleProtection($false, $false)',
  '      foreach ($r in @($acl.GetAccessRules($true, $false, $sidType))) { [void] $acl.RemoveAccessRuleSpecific($r) }',
  '      $info.SetAccessControl($acl)',
  '      $after = $info.GetAccessControl()',
  '      $loose = $owners -notcontains $after.GetOwner($sidType).Value',
  "      foreach ($r in $after.GetAccessRules($true, $true, $sidType)) { if ([string] $r.AccessControlType -eq 'Allow' -and $own -notcontains $r.IdentityReference.Value) { $loose = $true } }",
  '      if ($loose) { $bad++ }',
  '      if ($isDir) { $stack.Push($p) }',
  '    } catch { $bad++; if ($failed.Count -lt 5) { [void] $failed.Add($p) } }',
  '  }',
  '}',
  '[Console]::Out.Write((ConvertTo-Json -Compress -InputObject @{ bad = $bad; failed = @($failed); links = $links; linkNames = @($linkNames); complete = $true }))',
].join('\n');

function resetContents(root, { env = process.env, icaclsTimeoutMs = DEFAULT_ICACLS_TIMEOUT_MS } = {}) {
  const ps = path.win32.join(env.SystemRoot || process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const childEnv = { ...process.env, KOSMOS_ACL_ROOT: root };
  for (const key of Object.keys(childEnv)) if (key.toLowerCase() === 'psmodulepath') delete childEnv[key];
  return new Promise((resolve, reject) => {
    cp.execFile(ps, ['-NoProfile', '-NonInteractive', '-Command', CONTENTS_SCRIPT], { encoding: 'utf8', timeout: icaclsTimeoutMs, windowsHide: true, env: childEnv },
      (err, stdout) => {
        let r = null;
        try { r = JSON.parse(String(stdout).trim()); } catch { r = null; }
        if (!err && r && r.unreadable === true) { reject(new Error('its own access list could not be read, so nothing inside was changed')); return; }
        if (!err && r && r.refused === true) { reject(new Error('the folder does not pass your own access down to what is inside, so nothing inside was changed')); return; }
        if (err || !r || !Number.isInteger(r.bad) || r.complete !== true) { reject(new Error('the files inside could not be walked')); return; }
        resolve({ bad: r.bad, failed: [].concat(r.failed || []), links: Number.isInteger(r.links) ? r.links : 0, linkNames: [].concat(r.linkNames || []) });
      });
  });
}

function readMarker(root, fsImpl) { try { return String(fsImpl.readFileSync(path.join(root, MARKER))).trim(); } catch { return null; } }
/* The marker is flushed to disk before anything is changed (rawwrites-8718: a raw write a crash could lose). If a power
   cut lost a 'started' written after the folder was changed, the next start would read the folder as private with no
   marker and never finish the contents: the half-changed tree #8439 must never leave silently. A test's stand-in fs has
   no fsync, and needs none. */
function writeMarker(root, state, fsImpl) {
  const file = path.join(root, MARKER);
  try {
    fsImpl.writeFileSync(file, state + '\n');
    if (fsImpl === fs) { const fd = fs.openSync(file, 'r+'); try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); } }
    return true;
  } catch { return false; }
}

/**
 * Makes `root` (and everything in it) the person's own on Windows, if it is not already. Resolves to { outcome, detail }:
 *   'private'    nothing to do (the usual case: a folder in the person's profile);
 *   'protected'  it was reachable by others, and now is not (read again to be sure). Whatever was in it may already
 *                have been read: detail says so;
 *   'network' / 'fat'  not changed: said why in detail;
 *   'failed'     it could not be read, changed, or used after: detail says why (a change that shut the board out is
 *                undone first);
 *   'skipped'    not Windows, or the folder does not exist.
 * Never throws.
 */
/* Splinter's merge condition (12-01): a switch that turns this off without an update. KOSMOS_PRIVATE_DATA_FOLDER=0 (or
   off, false, no) makes every start leave the data folders exactly as they are; set it for the person's account
   (setx KOSMOS_PRIVATE_DATA_FOLDER 0) and restart Kosmos. Anything else, or unset, leaves it on. */
const OFF_VAR = 'KOSMOS_PRIVATE_DATA_FOLDER';
function turnedOff(env = process.env) { return /^(0|off|false|no)$/i.test(String((env && env[OFF_VAR]) || '').trim()); }

async function ensurePrivateRoot(root, opts = {}) {
  const platform = opts.platform || process.platform;
  if (platform !== 'win32') return { outcome: 'skipped', detail: 'not Windows' };
  if (turnedOff(opts.env || process.env)) return { outcome: 'off', detail: `turned off by ${OFF_VAR}` };
  const fsImpl = opts.fs || fs;
  try { if (!fsImpl.statSync(root).isDirectory()) return { outcome: 'skipped', detail: 'not a folder' }; } catch { return { outcome: 'skipped', detail: 'no such folder' }; }
  const read = opts.read || recordacl.readAcls;
  const icacls = opts.icacls || runIcacls;
  let answer;
  try { answer = await read([root], opts); } catch (e) { return { outcome: 'failed', detail: `could not read its access list (${(e && e.message) || e})` }; }
  const first = decide(answer);
  if (first.verdict === 'network') return { outcome: 'network', detail: `${root} is on a network drive, whose permissions the server decides; Kosmos does not change them. Keep the data folder on this computer to have it private` };
  if (first.verdict === 'fat') return { outcome: 'fat', detail: `${root} is on a drive that keeps no permissions, so the secrets in it cannot be kept private; keep the Kosmos data folder on an NTFS drive` };
  if (first.verdict === 'unreadable') return { outcome: 'failed', detail: 'its access list could not be read' };
  if (first.verdict === 'shared') return { outcome: 'failed', detail: `${root} belongs to another person's account on this computer, which is also let in, so Kosmos does not change it; if it should be private, its owner can make it so` };
  const resumed = first.verdict === 'private' && readMarker(root, fsImpl) === 'started';
  // Review 5: a folder that does not let the person in is said, not silently called private. Review 7: a board that can
  // still use it (running elevated, let in through Administrators) has nothing to do there, and the undo command is given
  // only for a folder that lets nobody in at all; a narrower Deny is named instead.
  if (first.verdict === 'private' && !first.userIn) {
    if (readMarker(root, fsImpl) !== 'started' && boardCanUse(root, fsImpl)) return { outcome: 'private', detail: null };
    return { outcome: 'failed', detail: first.empty
      ? `${root} lets nobody in, so the board cannot use what is in it; Kosmos changes nothing there. Run: icacls "${root}" /inheritance:e`
      : `${root} does not give you your own access (an entry for another account, or one that denies you something), so Kosmos changes nothing there` };
  }
  if (first.verdict === 'private' && !resumed) return { outcome: 'private', detail: null };
  // Review 8: only a folder named as Kosmos names its own (store.APP, or the old store.LEGACY_APP). dataRootFor always
  // adds that name to AGENT_WORKFORCE_DATA, so a person pointing it at D:\ or Documents gets D:\Kosmos; this pins that,
  // so no future caller can hand this a drive root or a person's own folder and have its contents rewritten.
  const leaf = path.win32.basename(path.win32.resolve(root)).toLowerCase();
  if (!KOSMOS_LEAVES.includes(leaf)) return { outcome: 'failed', detail: `${root} is not a Kosmos data folder (its name is not Kosmos's), so Kosmos does not change its permissions` };
  // Review 4: never through a link. A data folder that is (or sits under) a junction or symlink would have the list of
  // the folder it points at changed, which may not be Kosmos's; it is reported and left as it is.
  // Measured on a GitHub-hosted runner (12-01): comparing realpath also refused an 8.3 short spelling (RUNNER~1), which
  // is the same folder, not a link, so a person whose data path is spelt short would never be protected. Each folder on
  // the path is asked instead whether it is itself a link (Node reports a junction and a symlink alike as one).
  const lstat = opts.lstat || ((q) => fs.lstatSync(q));
  let through = null;
  try {
    for (let q = path.win32.resolve(root); ; q = path.win32.dirname(q)) {
      if (lstat(q).isSymbolicLink()) { through = q; break; }
      if (path.win32.dirname(q) === q) break;
    }
  } catch (e) { return { outcome: 'failed', detail: `could not tell whether ${root} is a link (${(e && e.message) || e}), so nothing was changed` }; }
  if (through) return { outcome: 'failed', detail: `${root} leads through a link at ${through}, so Kosmos does not change its permissions; point the data folder at the real folder to have it private` };
  let mid = first;
  if (!resumed) {
    // Review 4: the marker first, so a start that dies part way is always finished by the next one; without it, nothing.
    if (!writeMarker(root, 'started', fsImpl)) return { outcome: 'failed', detail: 'could not write in it, so nothing was changed' };
    // Review 7: grant first, strip second (icaclsSteps), so no failure here can leave the person out, and nothing has to
    // be undone (an undo spreading through the same large tree under the same timeout could itself be cut short). The
    // next start reads the folder again: still loose, it tries again; private, it finishes the contents (marker).
    const [grant, strip] = icaclsSteps(root, answer.user, first.loose);
    try {
      if (first.foreignOwner) await icacls([root, '/setowner', `*${answer.user}`, '/Q'], opts);
      await icacls(grant, opts);
    } catch (e) { return { outcome: 'failed', detail: `could not make it private (${(e && e.message) || e}); nothing was taken away, and the next start tries again` }; }
    try { await icacls(strip, opts); } catch (e) {
      return { outcome: 'failed', detail: `could not finish making it private (${(e && e.message) || e}); you keep your own access, and the next start tries again` };
    }
    if (!boardCanUse(root, fsImpl)) {
      let undone = true;
      try { await icacls([root, '/inheritance:e', '/Q'], opts); } catch { undone = false; }
      // Review 2: only inheritance is turned back on; the removed entries and any new owner stay as they were made.
      return { outcome: 'failed', detail: undone
        ? 'after making it private the board could not write in it, so its inherited permissions were turned back on (the other changes stay as made)'
        : `after making it private the board could not write in it, and turning its inherited permissions back on failed; run: icacls "${root}" /inheritance:e` };
    }
    try { mid = decide(await read([root], opts)); } catch (e) { return { outcome: 'failed', detail: `made it private but could not read it again (${(e && e.message) || e}); nothing inside was changed` }; }
    if (mid.verdict !== 'private') return { outcome: 'failed', detail: 'it is still reachable by others after making it private; nothing inside was changed' };
  }
  // Review 4: the contents are made to inherit only, so they are touched only when the folder lets the person in and the
  // board can use it now (on a resumed start too). The walk itself checks the person's entry is passed down.
  if (!mid.userIn) return { outcome: 'failed', detail: 'it does not let you in yourself, so nothing inside was changed' };
  if (resumed && !boardCanUse(root, fsImpl)) return { outcome: 'failed', detail: 'the board cannot write in it, so nothing inside was changed' };
  // Reviews 2 and 3: the contents, by one walk that never enters a junction or symlink (icacls /T would follow it out of
  // the data folder): each item taken back from another account, made to inherit only, and read again.
  let left;
  try { left = await (opts.resetContents || resetContents)(root, opts); } catch (e) { return { outcome: 'failed', detail: `made it private, but not what is inside yet (${(e && e.message) || e}); the next start tries again` }; }
  // Review 5: a path it could not handle is a failure even when nothing was counted bad.
  if (left.bad > 0 || left.failed.length) {
    return { outcome: 'failed', detail: `made it private, but ${Math.max(left.bad, left.failed.length)} file(s) or folder(s) inside are still reachable by, or owned by, another account, or could not be read`
      + (left.failed.length ? ` (for example ${left.failed.join(', ')})` : '') + '; the next start tries again' };
  }
  writeMarker(root, 'done', fsImpl);
  // Review 5: links inside are never entered (a junction, a symlink, a OneDrive placeholder), so they are named, not
  // claimed private.
  const links = left.links ? `; ${left.links} link(s) inside were left as they are (for example ${(left.linkNames || []).join(', ')})` : '';
  return { outcome: 'protected', first: !resumed, detail: (resumed ? 'finished making everything in it private'
    : 'it was reachable by other accounts on this computer until now, so the keys and tokens in it may already have been read') + links };
}

/**
 * The folders Kosmos keeps its own data in, each once: the worlds' base (it holds the registry and every named world),
 * the running world's store, and the old leaf an install from before the rename may still read its token from. A
 * folder inside another listed one is left to the outer one (its reset reaches it).
 */
function dataRoots({ base, storeRoot, legacyRoot }) {
  const all = [base, storeRoot, legacyRoot].filter((r) => typeof r === 'string' && r);
  const norm = (p) => path.win32.resolve(p).toLowerCase();
  const out = [];
  for (const r of all) {
    const n = norm(r);
    if (out.some((o) => n === norm(o) || n.startsWith(norm(o) + '\\'))) continue;
    for (let i = out.length - 1; i >= 0; i--) if (norm(out[i]).startsWith(n + '\\')) out.splice(i, 1);
    out.push(r);
  }
  return out;
}

/**
 * The board's start hook (server.js, onListening), here so a test can drive it: for each of Kosmos's data folders,
 * ensurePrivateRoot, and one log line for what it found. Splinter's conditions (12-01):
 *   - only when board auth is enforced (a real board; a fully sandboxed fixture never);
 *   - never when the off switch is set (one line says so, and no folder is read);
 *   - a test process never touches a folder under the real profile's Roaming folder (realParent), nor any when that
 *     folder is unknown;
 *   - the FIRST change to a folder writes where it wrote and how to undo it, in one line;
 *   - it never rejects: a failure is one log line, and the board has already started (the caller runs it from
 *     setImmediate).
 * Resolves to the results, for the tests.
 */
async function protectDataRoots({ enforced, platform = process.platform, env = process.env, base = null, storeRoot, legacyRoot = null,
  isTest = false, realParent = null, ensure = ensurePrivateRoot, write = (line) => process.stderr.write(line) } = {}) {
  const results = [];
  try {
    if (!enforced || platform !== 'win32') return results;
    if (turnedOff(env)) { write(`Kosmos: the data folders' permissions are not checked or changed: turned off by ${OFF_VAR}\n`); return results; }
    for (const root of dataRoots({ base, storeRoot, legacyRoot })) {
      if (isTest && (!realParent || (path.win32.resolve(root).toLowerCase() + '\\').startsWith(realParent))) continue;
      const r = await ensure(root, { env });
      results.push({ root, ...r });
      if (r.outcome === 'off') { write(`Kosmos: the data folders' permissions are not checked or changed: ${r.detail}\n`); break; }
      if (r.outcome === 'protected' && r.first) {
        write(`Kosmos: made the data folder ${root} private${r.detail ? ` (${r.detail})` : ''}. To undo: setx ${OFF_VAR} 0, restart Kosmos, then run: icacls "${root}" /inheritance:e (files' own earlier entries are not restored). Until then Kosmos keeps it private on every start\n`);
      } else if (r.outcome === 'protected') write(`Kosmos: made the data folder ${root} private${r.detail ? ` (${r.detail})` : ''}\n`);
      else if (r.outcome === 'network' || r.outcome === 'fat' || r.outcome === 'failed') write(`Kosmos: the data folder ${root} is not private: ${r.detail}\n`);
    }
  } catch (err) {
    write(`Kosmos: could not check whether the data folder is private: ${String(err && err.message)}\n`);
  }
  return results;
}

module.exports = { protectDataRoots, OFF_VAR, turnedOff, decide, icaclsSteps, dataRoots, ensurePrivateRoot, MARKER };
