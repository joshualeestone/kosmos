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
  return { verdict: loose.length || foreignOwner ? 'protect' : 'private', loose, foreignOwner };
}

/* The folder itself: inheritance off (nothing copied from the parent), exactly the three granted for it and, through
   (OI)(CI), everything inside, and every other account's own entry removed (review 1: /grant:r replaces only the
   named accounts' entries). *SID form, so no account name has to be spelt in any language. */
function icaclsArgs(root, userSid, loose = []) {
  const args = [root, '/inheritance:r',
    '/grant:r', `*${userSid}:(OI)(CI)F`, `*${SYSTEM_SID}:(OI)(CI)F`, `*${ADMINISTRATORS_SID}:(OI)(CI)F`];
  if (loose.length) args.push('/remove:g', ...loose.map((s) => `*${s}`));
  return args.concat('/Q');
}

/* Everything inside: each file and folder's own entries dropped, so it inherits only the three (review 1: a child with
   its own entry for another account kept it). /C carries on past one it cannot change; the marker records that the
   reset was not complete only if icacls itself fails. */
function resetArgs(root) { return [path.win32.join(root, '*'), '/reset', '/T', '/C', '/Q']; }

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
  try {
    fsImpl.writeFileSync(probe, 'ok');
    const back = String(fsImpl.readFileSync(probe));
    fsImpl.unlinkSync(probe);
    return back === 'ok';
  } catch { return false; }
}

/* Review 2: icacls /C exits 0 even when it could not change some files (measured: "Failed processing 1 files", exit 0),
   so its exit says nothing about the contents. They are read instead: every file and folder inside whose list lets
   another account in, or that another account owns. Resolves to that count, or rejects when they cannot be read. */
const CONTENTS_SCRIPT = [
  "$ErrorActionPreference = 'Stop'",
  '$sidType = [System.Security.Principal.SecurityIdentifier]',
  '$user = [System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value',
  "$own = @($user, 'S-1-5-18', 'S-1-5-32-544', 'S-1-3-0')",
  '$bad = 0',
  'foreach ($i in (Get-ChildItem -LiteralPath $env:KOSMOS_ACL_ROOT -Recurse -Force)) {',
  '  $acl = $i.GetAccessControl()',
  "  if (@('S-1-5-18', 'S-1-5-32-544', $user) -notcontains $acl.GetOwner($sidType).Value) { $bad++; continue }",
  "  foreach ($r in $acl.GetAccessRules($true, $true, $sidType)) { if ([string] $r.AccessControlType -eq 'Allow' -and $own -notcontains $r.IdentityReference.Value) { $bad++; break } }",
  '}',
  '[Console]::Out.Write([string] $bad)',
].join('\n');

function countLooseInside(root, { env = process.env, icaclsTimeoutMs = DEFAULT_ICACLS_TIMEOUT_MS } = {}) {
  const ps = path.win32.join(env.SystemRoot || process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const childEnv = { ...process.env, KOSMOS_ACL_ROOT: root };
  for (const key of Object.keys(childEnv)) if (key.toLowerCase() === 'psmodulepath') delete childEnv[key];
  return new Promise((resolve, reject) => {
    cp.execFile(ps, ['-NoProfile', '-NonInteractive', '-Command', CONTENTS_SCRIPT], { encoding: 'utf8', timeout: icaclsTimeoutMs, windowsHide: true, env: childEnv },
      (err, stdout) => {
        const n = Number(String(stdout).trim());
        if (err || !Number.isInteger(n)) { reject(new Error('the files inside could not be read')); return; }
        resolve(n);
      });
  });
}

function readMarker(root, fsImpl) { try { return String(fsImpl.readFileSync(path.join(root, MARKER))).trim(); } catch { return null; } }
function writeMarker(root, state, fsImpl) { try { fsImpl.writeFileSync(path.join(root, MARKER), state + '\n'); return true; } catch { return false; } }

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
async function ensurePrivateRoot(root, opts = {}) {
  const platform = opts.platform || process.platform;
  if (platform !== 'win32') return { outcome: 'skipped', detail: 'not Windows' };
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
  const resumed = first.verdict === 'private' && readMarker(root, fsImpl) === 'started';
  if (first.verdict === 'private' && !resumed) return { outcome: 'private', detail: null };
  if (!resumed) {
    writeMarker(root, 'started', fsImpl);
    try {
      if (first.foreignOwner) await icacls([root, '/setowner', `*${answer.user}`, '/Q'], opts);
      await icacls(icaclsArgs(root, answer.user, first.loose), opts);
    } catch (e) { return { outcome: 'failed', detail: `could not make it private (${(e && e.message) || e})` }; }
    if (!boardCanUse(root, fsImpl)) {
      try { await icacls([root, '/inheritance:e', '/Q'], opts); } catch { /* reported below either way */ }
      // Review 2: only inheritance is turned back on; the removed entries and any new owner stay as they were made.
      return { outcome: 'failed', detail: `after making it private the board could not write in it, so its inherited permissions were turned back on (the other changes stay; icacls "${root}" /reset undoes them)` };
    }
  }
  try {
    // Review 2: a file or folder inside that another account owns keeps the right to change its own list, so it is taken
    // back first; then everything inside inherits only the three.
    await icacls([path.win32.join(root, '*'), '/setowner', `*${answer.user}`, '/T', '/C', '/Q'], opts);
    await icacls(resetArgs(root), opts);
  } catch (e) { return { outcome: 'failed', detail: `made it private, but not everything in it yet (${(e && e.message) || e}); the next start finishes it` }; }
  // Review 2: icacls /C exits 0 past files it could not change, so the contents are read before calling it done.
  let left;
  try { left = await (opts.countLoose || countLooseInside)(root, opts); } catch (e) { return { outcome: 'failed', detail: `made it private, but could not check what is inside (${(e && e.message) || e}); the next start checks again` }; }
  if (left > 0) return { outcome: 'failed', detail: `made it private, but ${left} file(s) or folder(s) inside are still reachable by, or owned by, another account; the next start tries again` };
  writeMarker(root, 'done', fsImpl);
  let after;
  try { after = await read([root], opts); } catch (e) { return { outcome: 'failed', detail: `made it private but could not read it again (${(e && e.message) || e})` }; }
  if (decide(after).verdict !== 'private') return { outcome: 'failed', detail: 'it is still reachable by others after making it private' };
  return { outcome: 'protected', detail: resumed ? 'finished making everything in it private'
    : 'it was reachable by other accounts on this computer until now, so the keys and tokens in it may already have been read' };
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

module.exports = { decide, icaclsArgs, resetArgs, dataRoots, ensurePrivateRoot, MARKER };
