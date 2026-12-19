'use strict';
/**
 * Delete what is left of an agent (#514).
 *
 * `remove.js`'s first rule is that nothing on disk is ever deleted, and that
 * rule is what makes a removal reversible. It is also why a removed agent's
 * name stays taken: `create.js` refuses a name whose folder or job file still
 * exists. So a person who removed an agent and wants the name back has,
 * until this module, no way through the product. This is the separate verb
 * that frees the name, kept out of `remove.js` on purpose so the never-delete
 * rule there stays true to the letter.
 *
 * THE TWO QUESTIONS (the product's own rule for anything you cannot take
 * back): can the person undo it themselves, and before anyone acted on it?
 * A folder that goes to the Mac's Trash answers yes to both, so that is what
 * this does whenever it can: the folder and the job file are MOVED into
 * `~/.Trash` under a dated name, where Finder shows them and the person can
 * drag them back (on Linux the desktop Trash, `~/.local/share/Trash`, with the
 * record a file manager needs to put them back; #5445; on Windows the Recycle
 * Bin, kosmos#7820). Only when the Trash cannot take them (a different volume,
 * no Trash directory, or on Windows anything that rules the Recycle Bin out)
 * are they deleted for good, and the plan says which BEFORE the click, so the
 * confirmation is never lighter than the act.
 *
 * What it touches, and nothing else: `<WORKERS_DIR>/<name>`,
 * `<AGENTS_DIR>/<label>.plist` (both resolved by `create.js`, one definition
 * of where an agent lives), the agent's SENDER TOKENS, its failed-restart
 * record, its community moderation standing (#5000, which goes back to the
 * start), and (#4994) its COMMUNITY ACCOUNT, which is retired: a request file
 * under the community folder, and a never-send mark on its posts and comments
 * in the board's community store.
 *
 * 🛑 ON WINDOWS THE SECOND OF THOSE IS NOT A FILE (#570). The job is a Scheduled
 * Task, so this module -- which exists to say a name is FREE -- was looking for a
 * plist that platform never writes, finding none, and freeing names while the
 * task stayed registered to start an agent under them at the next logon. The
 * win32 arm asks `win32job` and unregisters the task instead of moving a file;
 * a look it cannot make REFUSES rather than reporting an empty machine.
 *
 * 🛑 THE TOKENS ARE HERE BECAUSE OF #1131, AND THE LAST LINE OF THIS FILE IS
 * WHY. On success it says "The name is free." A freed name is re-usable, and
 * until this call the token store was the one thing that outlived the files:
 * `resolve()` matches a token to a NAME, so a credential minted for the old
 * agent re-attached to the next agent that took the name. `sendertoken`'s own
 * header has always said a caller that deletes an agent MUST call `revoke()`.
 * Nothing did. Deleting the files while leaving the credential is the half of
 * the job that looks finished. A folder that is a symlink, or that resolves
 * outside WORKERS_DIR, is refused rather than followed. A name with a live
 * session is refused: this is for leftovers, and a running agent is not one.
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync, execFile } = require('node:child_process');
const create = require('./create');
const remove = require('./remove');
const liveExec = require('./live-execution');
const sendertoken = require('./sendertoken');
const status = require('./status');

const OUTCOME = { DELETED: 'deleted', REFUSED: 'refused', PARTIAL: 'partial' };
/* 🛑 A FUNCTION, NOT A CONST (#1432). Frozen at require time this read past
   the sandbox seam: a caller setting `AGENT_WORKFORCE_HOME` AFTER requiring
   this module operated on the operator's real machine while believing it was
   sandboxed. Measured elsewhere in this class: `accounts.list()` returned four
   of the operator's real accounts against an empty fixture (#1419). */
function homeDir() { return process.env.AGENT_WORKFORCE_HOME || os.homedir(); }
/* #5445: on Linux the desktop Trash is the freedesktop one, $XDG_DATA_HOME/Trash/files (default
   ~/.local/share/Trash/files), not ~/.Trash, which no Linux file manager shows. A sandboxed home
   (AGENT_WORKFORCE_HOME) ignores XDG_DATA_HOME, which names the person's real folder. */
function linuxTrashRoot() {
  const xdg = !process.env.AGENT_WORKFORCE_HOME && process.env.XDG_DATA_HOME;
  return path.join(xdg && path.isAbsolute(xdg) ? xdg : path.join(homeDir(), '.local', 'share'), 'Trash');
}
const TRASH = (platform) => process.env.AGENT_WORKFORCE_TRASH
  || ((platform || process.platform) === 'linux' ? path.join(linuxTrashRoot(), 'files') : path.join(homeDir(), '.Trash'));
/* A walk that stops counting past this many entries: the numbers are for a
   sentence, and "more than 20,000 files" is the honest form past it. */
const WALK_CAP = 20000;

/* Test seam for the one thing this runs: `launchctl bootout` before the job
   file goes, so launchd does not keep a job whose file has vanished. */
let runner = null;
/* Drive root -> { info, at }: the drive probe's answer, kept a minute (the agent page asks on every visit, and each ask
   is a PowerShell start; a minute is short enough that a changed Recycle Bin setting is seen). A probe that gave no
   answer is kept 5 s, and a running delete's own re-plan reads the answers its warm kept whatever their age. Cleared by
   setRunner/resetForTests (below) so a test's new answer is heard. */
const driveTypes = new Map();
/* kosmos#7835: drive root -> the probe running for it off the board, so two pages opening together share one. */
const probing = new Map();
/* #1598: honor AGENT_WORKFORCE_DRY_RUN, symmetric with remove.js. Without this,
   an operator who set the env on the opted-in board got asymmetric behaviour,
   remove dry-runs while this executes live. Read at load (the board reads env at
   startup); a test controls it through resetForTests. */
let DRY_RUN = process.env.AGENT_WORKFORCE_DRY_RUN === '1';
function setRunner(fn) { runner = typeof fn === 'function' ? fn : null; if (!runner) DRY_RUN = true; driveTypes.clear(); probing.clear(); }
/* Test seam (#1598): back to fail-closed (no runner, dry-run flag off) so a test
   can exercise the live-execution gate directly. */
function resetForTests() { runner = null; DRY_RUN = false; driveTypes.clear(); probing.clear(); }
function run(file, args, opts) {
  if (runner) return runner(file, args, opts);
  if (DRY_RUN) return { ok: true, stdout: '', dryRun: true };
  /* #1598: fail closed, the same gate as remove.js. This module had NO dry-run
     default of its own, so before the fix a fresh require went straight to live
     launchctl/tmux (its one call spells `launchctl` bare and also boots jobs).
     Live only when production has opted in; otherwise refuseOrWarn throws in a
     test (refusing to fake success) or warns loudly and we dry-run in prod. */
  if (!liveExec.liveExecutionAllowed()) {
    liveExec.refuseOrWarn('engine/delete-leftover.js', file, args);
    return { ok: true, stdout: '', dryRun: true };
  }
  try {
    return { ok: true, stdout: execFileSync(file, args, { encoding: 'utf8', timeout: (opts && opts.timeout) || 20000, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, ...(opts && opts.env ? { env: opts.env } : {}) }) };
  } catch (err) {
    return { ok: false, code: err && err.status, stderr: String(err && err.stderr || '') };
  }
}
/* kosmos#7835: run() without holding the board, for the Windows PowerShell calls that can take seconds (the drive probe)
   or minutes (a Recycle Bin move behind a hidden error dialog). The same seams and gate as run(): a test runner (whose
   answer may be a promise), the dry-run flag, the live-execution gate. */
async function runAsync(file, args, opts) {
  if (runner) return runner(file, args, opts);
  if (DRY_RUN) return { ok: true, stdout: '', dryRun: true };
  if (!liveExec.liveExecutionAllowed()) {
    liveExec.refuseOrWarn('engine/delete-leftover.js', file, args);
    return { ok: true, stdout: '', dryRun: true };
  }
  return execAsync(file, args, opts);
}
/* The live half, the shape of remove.js's execAsync (#6173), with this module's env and windowsHide: it ALWAYS answers.
   SIGKILL at the limit (a SIGTERM can be ignored); a last timer answers even when the pipes never close (a grandchild,
   such as a hidden dialog's, holding them), so a delete's hold on its name always ends; stdin closed, as run()'s
   'ignore'; a process killed at its limit has no exit code (Windows reports it as exit 1, which would read as a real
   answer). */
const EXEC_HARD_GRACE_MS = 5000;
function execAsync(file, args, opts) {
  return new Promise((resolve) => {
    const text = (v) => (v == null ? '' : String(v)).slice(0, 2000);
    const limit = (opts && opts.timeout) || 20000;
    let answered = false;
    let hard = null;
    const answer = (v) => { if (answered) return; answered = true; clearTimeout(hard); resolve(v); };
    let child;
    try {
      child = execFile(file, args, { encoding: 'utf8', timeout: limit, killSignal: 'SIGKILL', windowsHide: true, ...(opts && opts.env ? { env: opts.env } : {}) },
        (err, stdout, stderr) => {
          if (!err) { answer({ ok: true, stdout: String(stdout || '') }); return; }
          // No stdout on a failure, as run(): a line printed before the kill is not this answer.
          answer({ ok: false, code: !err.killed && typeof err.code === 'number' ? err.code : null, stderr: text(stderr) });
        });
    } catch (err) { answer({ ok: false, code: null, stderr: text(err && err.message) }); return; }
    hard = setTimeout(() => answer({ ok: false, code: null, stderr: 'it did not answer within its time limit' }), limit + EXEC_HARD_GRACE_MS);
    if (hard.unref) hard.unref();
    if (child && child.stdin) child.stdin.end();
  });
}

function insideDir(child, parent) {
  const rel = path.relative(parent, child);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

/** Count what a folder holds: files, bytes, newest change. Never follows
    symlinks. Capped, and says so. */
function measure(dir) {
  let files = 0;
  let bytes = 0;
  let newest = 0;
  let capped = false;
  let git = false;
  const stack = [dir];
  while (stack.length) {
    const d = stack.pop();
    let entries;
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { continue; }
    for (const e of entries) {
      if (files >= WALK_CAP) { capped = true; break; }
      const p = path.join(d, e.name);
      if (e.isSymbolicLink()) { files += 1; continue; }
      if (e.isDirectory()) {
        if (d === dir && e.name === '.git') git = true;
        stack.push(p);
        continue;
      }
      files += 1;
      try {
        const st = fs.statSync(p);
        bytes += st.size;
        if (st.mtimeMs > newest) newest = st.mtimeMs;
      } catch { /* counted, not sized */ }
    }
    if (capped) break;
  }
  return { files, bytes, newest: newest ? Math.floor(newest / 1000) : 0, capped, git };
}

function sizeWords(bytes) {
  if (bytes < 1024) return bytes + ' bytes';
  if (bytes < 1024 * 1024) return Math.round(bytes / 1024) + ' KB';
  if (bytes < 1024 * 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(1).replace(/\.0$/, '') + ' MB';
  return (bytes / (1024 * 1024 * 1024)).toFixed(1).replace(/\.0$/, '') + ' GB';
}
function agoWords(unix, now) {
  if (!unix) return '';
  const s = Math.max(0, Math.floor((now || Date.now()) / 1000 - unix));
  if (s < 60) return 'a moment ago';
  const m = Math.floor(s / 60);
  if (m < 60) return m + (m === 1 ? ' minute ago' : ' minutes ago');
  const h = Math.floor(m / 60);
  if (h < 24) return h + (h === 1 ? ' hour ago' : ' hours ago');
  const d = Math.floor(h / 24);
  if (d === 1) return 'yesterday';
  if (d < 30) return d + ' days ago';
  return 'on ' + new Date(unix * 1000).toISOString().slice(0, 10);
}
function filesWords(m) {
  const n = m.capped ? 'more than ' + m.files.toLocaleString('en-US') : m.files.toLocaleString('en-US');
  return n + (m.files === 1 && !m.capped ? ' file' : ' files');
}

/* kosmos#7820: ON WINDOWS THE TRASH IS THE RECYCLE BIN, which is not a folder Kosmos can rename into: `%USERPROFILE%\.Trash`
   does not exist there and no Windows person would look in it, so before this every Windows folder was deleted for good.
   The move goes through Windows PowerShell's VisualBasic FileSystem.DeleteDirectory(..., SendToRecycleBin), the one call
   that puts a folder where Explorer's Restore can bring it back, with no new binary. The path reaches PowerShell in an
   environment variable, never inside the script text, so no character in a folder name can become code.
   🛑 THE RECYCLE BIN CAN SAY YES AND DELETE ANYWAY. With 'OnlyErrorDialogs' nothing is asked, so Windows deletes outright
   when the drive has no Recycle Bin (removable, network), when the drive is set to remove files immediately (the
   volume's NukeOnDelete, or the NoRecycleFiles policy), or when the folder is bigger than the Recycle Bin may hold. So
   the plan offers the Recycle Bin only when the drive probe rules all of those out (`binVerdict`); anything it cannot
   read answers no and keeps the honest "for good" sentence and the typed name. After the move the script counts the
   folder IN the Recycle Bin: only then does the outcome say the files are there.
   ⚠️ 'OnlyErrorDialogs' still shows ERROR dialogs (there is no option that recycles and hides them). A file held open can
   raise one from the hidden PowerShell, which nobody may see; the call then waits until the timeout ends it, and the
   folder can be left partly in the Recycle Bin. Both calls are synchronous, like the fs.rmSync they replace, so the
   whole board waits with them (every page and request), which is accepted here and named in the plan; the drive answer
   is kept a minute per drive so a plan and its delete ask once. */
function powershell() { return status.win32Powershell(); }   // one copy of the path (status.js)
const RECYCLE_PATH_VAR = 'KOSMOS_RECYCLE_PATH';
/* Prints one line of JSON, or UNKNOWN: the drive's type and size, the NoRecycleFiles policy, and the volume's own
   Recycle Bin settings (NukeOnDelete, MaxCapacity in MB), which are null when they could not be read. */
const DRIVE_SCRIPT = [
  "$ErrorActionPreference='Stop'",
  '[Console]::OutputEncoding=[System.Text.Encoding]::UTF8',
  String.raw`try { $r=[System.IO.Path]::GetPathRoot($env:KOSMOS_RECYCLE_PATH); if (-not $r -or $r.StartsWith('\\')) { 'UNKNOWN'; exit 0 }`
    + String.raw`; $d=New-Object System.IO.DriveInfo $r; $o=[ordered]@{ type=[string]$d.DriveType; total=[int64]$d.TotalSize; policy=$false; nuke=$null; maxMB=$null; globalNuke=$null; globalMaxMB=$null }`
    + String.raw`; $g=Get-ItemProperty -LiteralPath 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\BitBucket' -ErrorAction SilentlyContinue; if ($g) { $o.globalNuke=$g.NukeOnDelete; $o.globalMaxMB=$g.MaxCapacity }`
    + String.raw`; foreach ($k in 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Policies\Explorer','HKLM:\Software\Microsoft\Windows\CurrentVersion\Policies\Explorer') { $v=(Get-ItemProperty -LiteralPath $k -Name NoRecycleFiles -ErrorAction SilentlyContinue).NoRecycleFiles; if ($v -eq 1) { $o.policy=$true } }`
    + String.raw`; try { $vol=(Get-CimInstance Win32_Volume -Filter ('DriveLetter=''' + $r.Substring(0,2) + '''')).DeviceID; if ($vol -match '\{[0-9A-Fa-f-]+\}') { $bb=Get-ItemProperty -LiteralPath ('HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\BitBucket\Volume\' + $Matches[0]) -ErrorAction SilentlyContinue; if ($bb) { $o.nuke=$bb.NukeOnDelete; $o.maxMB=$bb.MaxCapacity } } } catch { }`
    + String.raw`; $o | ConvertTo-Json -Compress } catch { 'UNKNOWN' }`,
].join('; ');
/* The Recycle Bin is offered only with room to spare: 90% of its limit. With no limit recorded for the volume, 5% of
   the drive stands in for it, the low end of what Windows sets by default. */
const BIN_ROOM = 0.9;
const BIN_DEFAULT_SHARE = 0.05;
/** win32: from the drive probe's answer and the folder's measure, whether the Recycle Bin will really keep it. */
function binVerdict(info, m) {
  // globalNuke: Windows' "one setting for all drives" switch, read whether or not that mode is on (a yes there is a no).
  if (!info || info.type !== 'Fixed' || info.policy === true || Number(info.nuke) === 1 || Number(info.globalNuke) === 1) return false;
  if (m && m.capped) return false;   // its size is not known, so it cannot be said to fit
  // The smaller of the volume's own limit and the "one setting for all drives" one, whichever were read.
  const limits = [info.maxMB, info.globalMaxMB].filter((v) => v !== null && v !== undefined && Number.isFinite(Number(v))).map(Number);
  const maxBytes = limits.length
    ? Math.min(...limits) * 1024 * 1024
    : (Number.isFinite(Number(info.total)) && Number(info.total) > 0 ? Number(info.total) * BIN_DEFAULT_SHARE : 0);
  return maxBytes > 0 && ((m && m.bytes) || 0) <= maxBytes * BIN_ROOM;
}
/* Whether the folder landed in the Recycle Bin is read by COUNTING the items there with its name and original folder,
   before and after the call: a new one means it is there. No delete time is compared (the Recycle Bin's own time and
   PowerShell's clock need not agree on a time zone), and an older item with the same name cannot pass for this one. */
const RECYCLE_SCRIPT = [
  "$ErrorActionPreference='Stop'",
  '[Console]::OutputEncoding=[System.Text.Encoding]::UTF8',
  '$p=$env:KOSMOS_RECYCLE_PATH',
  '$dir=[System.IO.Path]::GetDirectoryName($p); $leaf=[System.IO.Path]::GetFileName($p); $stem=[System.IO.Path]::GetFileNameWithoutExtension($p); $isFile=Test-Path -LiteralPath $p -PathType Leaf',
  // Each count stops after 15 s, so a large Recycle Bin cannot eat the move's own time; a stopped count reads UNVERIFIED.
  "function Get-KosmosBinCount { $sw=[System.Diagnostics.Stopwatch]::StartNew(); $n=0; foreach ($i in (New-Object -ComObject Shell.Application).Namespace(10).Items()) { if ($sw.Elapsed.TotalSeconds -gt 15) { throw 'slow' }; if (($i.Name -eq $leaf -or ($isFile -and $i.Name -eq $stem)) -and ([string]$i.ExtendedProperty('System.Recycle.DeletedFrom')).TrimEnd([char]92) -eq $dir.TrimEnd([char]92)) { $n++ } }; $n }",
  '$before=$null; try { $before=Get-KosmosBinCount } catch { }',
  // A single file (an agent's settings or picture) goes through DeleteFile, a folder through DeleteDirectory.
  "try { Add-Type -AssemblyName Microsoft.VisualBasic; if (Test-Path -LiteralPath $p -PathType Leaf) { [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile($p, 'OnlyErrorDialogs', 'SendToRecycleBin') } else { [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteDirectory($p, 'OnlyErrorDialogs', 'SendToRecycleBin') } } catch { $e=$_.Exception; if ($e.InnerException) { $e=$e.InnerException }; 'FAILED ' + $e.Message; exit 0 }",
  "if (Test-Path -LiteralPath $p) { 'STILL'; exit 0 }",
  "if ($null -eq $before) { 'UNVERIFIED'; exit 0 }",
  "$after=$null; try { $after=Get-KosmosBinCount } catch { 'UNVERIFIED'; exit 0 }",
  "if ($after -gt $before) { 'RECYCLED' } else { 'GONE' }",
].join('; ');
const DRIVE_KEEP_MS = 60000;
/* kosmos#7835 item 2: a probe that gave no answer (timed out on a busy machine) is kept only this long, so one slow
   start does not make every plan on that drive say "for good" for a whole minute. */
const DRIVE_FAIL_KEEP_MS = 5000;
const keptFor = (kept) => (kept && kept.info ? DRIVE_KEEP_MS : DRIVE_FAIL_KEEP_MS);
const DRIVE_TIMEOUT_MS = 5000;
/* kosmos#7835 item 5: the warm runs off the board, so it can wait for a cold PowerShell start (often past 5 s on a
   Windows machine just started), which would otherwise make the first plan after it say "for good". */
const DRIVE_WARM_TIMEOUT_MS = 20000;
const RECYCLE_TIMEOUT_MS = 120000;
function psRun(script, p, timeout) {
  return run(powershell(), ['-NoProfile', '-NonInteractive', '-Command', script], { env: { ...process.env, [RECYCLE_PATH_VAR]: p }, timeout });
}
function psRunAsync(script, p, timeout) {
  return runAsync(powershell(), ['-NoProfile', '-NonInteractive', '-Command', script], { env: { ...process.env, [RECYCLE_PATH_VAR]: p }, timeout });
}
/* The real path of the folder that HOLDS `p`, joined with `p`'s own name: a link on the way is judged by the volume
   the files are on, and a link AT `p` (a settings file or picture can be one) is what goes to the Recycle Bin, never
   the file it points at, as renameSync and rmSync act on the link itself on the Mac and Linux. */
function realPath(p) {
  const P = /^[A-Za-z]:[\\/]|^\\\\/.test(p) ? path.win32 : path;   // a Windows path is split by Windows rules on any host
  return P.join(fs.realpathSync.native(P.dirname(p)), P.basename(p));
}
/* The path the probe asks about and its drive root, or null when the Recycle Bin is ruled out before any probe (a path
   that cannot be read, a network share). */
function driveOf(p) {
  if (typeof p !== 'string' || p.startsWith('\\\\')) return null;
  let real = p;
  try { real = realPath(p); } catch (err) { if (!(err && err.code === 'ENOENT')) return null; }
  if (real.startsWith('\\\\')) return null;
  return { real, root: path.win32.parse(real).root.toLowerCase() };
}
function keepDrive(root, out) {
  let info = null;
  if (out && out.ok) { try { info = JSON.parse(String(out.stdout || '').trim()); } catch { info = null; } }
  if (root && !(out && out.dryRun)) driveTypes.set(root, { info, at: Date.now() });
  return info;
}
/* `pinned` (kosmos#7835): drive roots a running delete warmed. Its own re-plan reads their kept answers whatever their
   age (a short keep could run out between the warm and the re-plan and start the probe again on the board's thread);
   every other plan keeps the ordinary 5 s / 60 s keeps. */
function freshDrive(root, pinned) {
  const kept = root ? driveTypes.get(root) : null;
  // A pinned answer can be a failed one (no answer, so "for good"): the re-plan then asks for the typed name, and a
  // delete confirmed without it is refused with that plan, so the person confirms the stronger loss.
  if (kept && pinned && pinned.includes(root)) return kept;
  return kept && Date.now() - kept.at < keptFor(kept) ? kept : null;
}
/** win32: whether the Recycle Bin can take `p`, whose measure (bytes, capped) is `m`. See `binVerdict`; any answer
    we cannot read is false. kosmos#7835: `how.probe` false answers from a kept probe only, never starting PowerShell;
    `how.pinned` names drive roots whose kept answer stands whatever its age. */
function recycleBinCanTake(p, m, how) {
  const d = driveOf(p);
  if (!d) return false;
  const kept = freshDrive(d.root, how && how.pinned);
  if (kept) return binVerdict(kept.info, m);
  if (how && how.probe === false) return false;
  let out;
  try { out = psRun(DRIVE_SCRIPT, d.real, DRIVE_TIMEOUT_MS); } catch (err) {
    if (err && err.code === 'LIVE_EXECUTION_REFUSED') throw err;   // live-execution.js: let the refusal through
    out = { ok: false };
  }
  return binVerdict(keepDrive(d.root, out), m);
}
/* kosmos#7835: the same probe without holding the board, kept for the synchronous plan that follows. One probe per
   drive at a time: two agent pages opening together share it. */
function warmDrive(p) {
  const d = driveOf(p);
  if (!d || !d.root) return Promise.resolve(null);
  if (freshDrive(d.root)) return Promise.resolve(d.root);
  const before = driveTypes.get(d.root);
  const stored = () => (driveTypes.get(d.root) !== before ? d.root : null);
  if (probing.has(d.root)) return probing.get(d.root).then(stored);
  const go = (async () => {
    let out;
    try { out = await psRunAsync(DRIVE_SCRIPT, d.real, DRIVE_WARM_TIMEOUT_MS); } catch (err) {
      if (err && err.code === 'LIVE_EXECUTION_REFUSED') return;   // the synchronous plan meets the refusal itself
      out = { ok: false };
    }
    keepDrive(d.root, out);
  })().finally(() => { if (probing.get(d.root) === go) probing.delete(d.root); });
  probing.set(d.root, go);
  return go.then(stored);
}
/** win32: send `p` to the Recycle Bin. 'recycled' (it is there), 'gone' (it is gone, and not found in the Recycle Bin),
    'unverified' (it is gone, and the Recycle Bin could not be read), or throws with what went wrong. The folder's
    absence is checked here too: the script's word alone is not trusted. */
function recycle(p) {
  return recycleOutcome(p, psRun(RECYCLE_SCRIPT, realPath(p), RECYCLE_TIMEOUT_MS));
}
/* kosmos#7835: the same move without holding the board. */
async function recycleAsync(p) {
  return recycleOutcome(p, await psRunAsync(RECYCLE_SCRIPT, realPath(p), RECYCLE_TIMEOUT_MS));
}
/* What the move's answer means: { where, note? }, or throws while it is still there. kosmos#7835 item 4: an error
   Windows raised after it was already gone is kept as the step's note, not dropped. */
function recycleOutcome(p, out) {
  const said = String((out && out.stdout) || '').trim();
  if (fs.existsSync(p)) {
    if (said.startsWith('FAILED ')) throw new Error(said.slice(7));
    if (said === 'STILL') throw new Error('Windows left it where it was');
    // PowerShell that timed out or did not start: say which, for whoever reads the step.
    if (out && out.ok === false) {
      const why = String(out.stderr || '').trim().split(/\r?\n/)[0];
      throw new Error('Windows PowerShell did not finish' + (out.code !== undefined && out.code !== null ? ` (exit ${out.code})` : '') + (why ? `: ${why}` : ''));
    }
    throw new Error('still there');
  }
  if (said.startsWith('FAILED ')) return { where: 'unverified', note: 'Windows said: ' + said.slice(7) };
  return { where: said === 'RECYCLED' ? 'recycled' : (said === 'GONE' ? 'gone' : 'unverified') };
}
/* The words for where the files go: a Windows person looks for the Recycle Bin, not the Trash. */
function binWords(platform) { return platform === 'win32' ? 'the Recycle Bin' : 'the Trash'; }

/** Whether the Trash can take a path: it exists, and it is on the same
    volume, so a rename works and nothing is copied-then-deleted. */
/* kosmos#7835: what a plan's options say about probing the drive (see recycleBinCanTake). */
function probeHow(opts) { return { probe: !(opts && opts.probe === false), pinned: (opts && opts.pinned) || null }; }
function trashCanTake(p, platform, m, how) {
  if ((platform || process.platform) === 'win32') return recycleBinCanTake(p, m, how);
  try {
    let t;
    try { t = fs.statSync(TRASH(platform)); } catch (e) {
      /* #5445: a Linux desktop makes its Trash on first use, so a missing one is made at the move (as the Mac's
         mkdir does); the volume is then its home's. Anywhere else a missing Trash still cannot take it. */
      if (!(e && e.code === 'ENOENT' && (platform || process.platform) === 'linux' && !process.env.AGENT_WORKFORCE_TRASH)) throw e;
      // The nearest folder that exists on the way to it: the volume the mkdir will make the Trash on (review 1).
      let at = path.dirname(TRASH(platform));
      for (;;) { try { t = fs.statSync(at); break; } catch (e2) { if (!(e2 && e2.code === 'ENOENT') || path.dirname(at) === at) throw e2; at = path.dirname(at); } }
    }
    if (!t.isDirectory()) return false;
    return fs.statSync(p).dev === t.dev;
  } catch { return false; }
}

/* #5003: the agent's own spelling of `asked`, read from the disk, on a case-blind platform, and only when the two differ
   in case alone. In order:
   1. (Mac) the name inside its auto-start file's real name: that file IS the launchd label the delete must stop, so
      when it exists its spelling wins and the folder is NOT read at all (the early return is deliberate).
   2. its folder's real name, but only when no folder is recorded for the agent, so the folder is the default one in
      the workers folder (workerDir answers a recorded folder or that, nothing else). A connected agent's recorded
      folder can be named anything (discover.connect lets a person type the name), so its name says nothing.
   A linked folder is not read here (plan() refuses it). Anything unreadable leaves `asked`.
   ⚠️ KNOWN GAP: a Windows leftover with ONLY its startup task. Task Scheduler ignores case, so the task is removed,
   but the board's other records keep the asked spelling. Reading the task's real name means parsing schtasks
   output, which this Mac-built change cannot test against a real Windows answer. */
function realCaseName(asked, platform) {
  if (platform !== 'darwin' && platform !== 'win32') return asked;
  const sameButCase = (real) => (typeof real === 'string' && real !== asked && real.toLowerCase() === asked.toLowerCase() ? real : null);
  if (platform === 'darwin') {
    try {
      const real = path.basename(fs.realpathSync.native(create.plistPath(asked)), '.plist');
      const parsed = create.parseServiceLabel(real);
      const named = sameButCase(parsed && parsed.name);
      if (parsed) return named || asked;
    } catch { /* no auto-start file: try the folder */ }
  }
  let recorded = null;
  try { recorded = require('./store').readProfile(asked).dir || null; } catch { recorded = null; }
  if (recorded) return asked;
  try {
    const dir = create.workerDir(asked);
    const st = fs.lstatSync(dir);
    if (!st.isDirectory() || st.isSymbolicLink()) return asked;
    const real = fs.realpathSync.native(dir);
    return sameButCase(path.basename(real)) || asked;
  } catch { return asked; }
}

/* kosmos#8685: the agent's own session in a roster read (status.paneLook), by its session name or by its claim (this
   world's launch key: `name`, or `name+world` in a named world), case-blind where the disk is. { live, byClaim }, live
   null when neither is there. One rule for plan() and for planAsync's question "is it running, so no listing is needed". */
function liveIn(look, clean, platform) {
  const caseBlind = platform === 'darwin' || platform === 'win32';
  const sameName = (a) => (caseBlind ? String(a).toLowerCase() === clean.toLowerCase() : a === clean);
  const byName = look.roster.find((c) => sameName(c.sessionName)) || null;
  if (byName) return { live: byName, byClaim: false };
  const identity = require('./launchidentity');
  const key = identity.launchKey(clean, identity.currentWorldId());
  const c = look.claims.find((r) => (caseBlind ? r.claim.toLowerCase() === key.toLowerCase() : r.claim === key));
  return c ? { live: { session: c.session, sessionName: c.session }, byClaim: true } : { live: null, byClaim: false };
}

/**
 * What deleting would do, in the engine's words. `ok: false` with a `because`
 * when it must not be offered. The confirmation paints THESE words, never its
 * own, so the description of the act cannot drift from the act.
 */
function plan(name, opts) {
  const now = (opts && opts.now) || Date.now();
  /* ⚠️ INJECTED, NOT READ (#570). This module decides whether a NAME IS FREE,
     and on win32 it asked a `.plist` -- a file that platform never writes -- so
     it could not see a leftover Scheduled Task and would free a name while the
     task stayed registered, ready to start an agent under it at the next logon.
     The default is the real platform, so production is unchanged; the parameter
     is what lets the fleet's Macs drive the win32 arm. */
  const platform = (opts && opts.platform) || process.platform;
  /* #5003: on a case-blind disk the leftover may be asked for in a case other than its own ('miles' for Miles). The
     files are found either way, but launchd's label, the removed-list record and the board's other records are
     keyed by the agent's OWN spelling, so every later step uses the name as it is on disk. */
  const clean = realCaseName(create.cleanName(name), platform);
  const unsafe = remove.unsafeToActOn(clean);
  if (unsafe) return { ok: false, because: unsafe };
  /* #6173 (Liu Kang m5550): an agent an account move holds is not a leftover. Its restart closes the window before it
     loads the new job, and in that gap there is no live session while the folder and job file are all there, which is
     exactly what a leftover looks like. Refused in the move's own sentence before anything below is read. */
  const held = remove.moveRefusal(clean);
  if (held) return { ok: false, because: held.because };
  const shown = status.readIdentity(clean).displayName || clean;

  let live = null;
  /* #5003: a Mac's or a Windows disk does not tell case apart, so workerDir('miles') and plistPath('miles') find the
     files of an agent named Miles. The running check must be just as blind to case, or a delete asked as 'miles'
     while Miles runs finds no live session and moves the RUNNING agent's folder and job. Case-blind here is the safe
     side: on a rare case-sensitive disk it refuses a delete that would have been fine, and the sentence says Kosmos took
     the two names as one. */
  const caseBlind = platform === 'darwin' || platform === 'win32';
  const sameName = (a) => (caseBlind ? String(a).toLowerCase() === clean.toLowerCase() : a === clean);
  /* kosmos#8640: the session name alone missed a running agent whose session was renamed (its @kosmos_agent claim still
     names it) and one a person's own tooling started in a session of its own (no claim, but working in the agent's
     folder), and offered that agent's folder and job. Both count as running now. */
  let byClaim = false;
  let byFolder = false;
  /* kosmos#8685: planAsync may hand in the roster read it already made (opts.look); then this plan's later roster
     question (namedRecords) uses that same read, so the page reads it once. A plan with none handed reads as before,
     the stored-records look included (#7819: that look failing on its own refuses). */
  const rosterLook = (opts && opts.look) || null;
  try {
    const look = rosterLook || status.paneLook();
    ({ live, byClaim } = liveIn(look, clean, platform));
    /* A pane working INSIDE the agent's folder, whatever its session or claim. It may be the agent or anything else
       working there; either way nothing in that folder is offered. Real paths, so a symlinked workers folder still
       matches; case-blind where the disk is. */
    if (!live) {
      /* The agent's folder (workerDir: the one a profile records, when usable, else workers/<name>) is resolved ONCE,
         as written and as a real path; a pane's folder is compared as tmux gives it, which is already the real working
         folder, so nothing per pane touches the disk on the board's thread. A folder outside where Kosmos keeps
         agents is left out: below, the plan refuses one that exists ("not where Kosmos keeps agents"), and no pane
         can work in one that does not, so matching panes under it (a whole home or projects folder) would only
         put the wrong sentence first. */
      const fold = (p) => (caseBlind ? p.toLowerCase() : p);
      const homes = new Set();
      const dir = create.workerDir(clean);
      let underWorkers = false;
      try { underWorkers = insideDir(fs.realpathSync(dir), fs.realpathSync(create.WORKERS_DIR)); }
      catch { underWorkers = typeof dir === 'string' && insideDir(path.resolve(dir), path.resolve(create.WORKERS_DIR)); }
      if (typeof dir === 'string' && dir && path.isAbsolute(dir) && underWorkers) {
        homes.add(fold(path.resolve(dir)));
        try { homes.add(fold(fs.realpathSync(dir))); } catch { /* not there: as written only */ }
        /* kosmos#8640 (Windows): and its long form. realpathSync does not expand an 8.3 spelling (a short workers root,
           an 8.3 TEMP); the native one does, and the process paths are compared in their long form too. */
        if (platform === 'win32') { try { homes.add(fold(fs.realpathSync.native(dir))); } catch { /* not there */ } }
      }
      const inside = (f) => { const n = fold(path.resolve(f)); for (const h of homes) if (n === h || n.startsWith(h + path.sep)) return true; return false; };
      /* Read even when the roster is empty: the roster keeps only sessions it can name as agents, and a pane in a session
         it cannot name is exactly the one this check is for. */
      let folders = [];
      /* kosmos#8640 (Windows only, so the Mac and Linux read is unchanged): only for a folder that is there: nothing can
         be working in one that is not, and on Windows the read is a whole process listing. */
      if (homes.size && (platform !== 'win32' || fs.existsSync(dir))) {
        /* Its own sentence: a line the listing could not attribute (kosmos#8644: a pane line that will not read, or a tail
           with no pane before it) can be ANY pane on this computer, so "try again in a moment" would promise a remedy that
           does not exist until that pane closes. */
        /* kosmos#8644 item 1: planAsync reads the folders off the board's thread first and hands them in (opts.folders,
           the listing or the Error it threw), so a wedged tmux waits there; plan() alone still reads them itself. A
           failed read refuses exactly as before. */
        const handed = opts && Object.prototype.hasOwnProperty.call(opts, 'folders');
        try { if (handed && opts.folders instanceof Error) throw opts.folders; folders = handed ? opts.folders : status.paneFolders(); }
        catch {
          /* kosmos#8640 (Windows): there the read is Windows' own list of running programs, and closing windows does not
             fix a list Windows would not give; say what is true there. */
          if (platform === 'win32') return { ok: false, because: `Windows would not tell us which programs are running right now, so we could not check whether ${shown} is running and have not offered to delete anything. Try again in a minute; if it keeps happening, restarting the computer may help.` };
          return { ok: false, because: `Something open on this computer could not be read, so we could not check whether ${shown} is running and have not offered to delete anything. Closing windows you are not using may help.` };
        }
      }
      const pane = folders.find((r) => inside(r.folder));
      if (pane) { live = { session: pane.session, sessionName: pane.session }; byFolder = true; }
      /* kosmos#8644 item 2: a folder cut short by a newline in its name is only the START of the real one: head, a newline,
         the rest. A head already inside this agent's folder is found above. Otherwise the real folder can be inside it
         only when this agent's own folder begins with the head and a newline (a folder with a newline in its name,
         which cleanName allows). Then fail closed, as one unreadable line did for every agent before; otherwise it is
         someone else's pane, and it no longer holds anybody's delete. (Review 1: a string prefix alone also refused
         "age<newline>nt5", which is not inside agent5.) */
      else if (folders.some((r) => r.cut && [...homes].some((h) => h.startsWith(fold(r.folder) + '\n')))) {
        return { ok: false, because: `Something open on this computer could not be read, so we could not check whether ${shown} is running and have not offered to delete anything. Closing windows you are not using may help.` };
      }
    }
  }
  catch {
    return { ok: false, because: `we could not check whether ${shown} is running right now, so we have not offered to delete anything. Try again in a moment.` };
  }
  if (live && byFolder) {
    return { ok: false, because: `Something is still open and working in ${shown}'s folder right now (it shows as "${live.session}"), so nothing of ${shown} is offered for deletion. Close it and try again if you want ${shown} gone.` };
  }
  if (live && byClaim) {
    return { ok: false, because: `${shown} is running under another name here, so there is nothing left over to delete. Remove it first if you want it gone.` };
  }
  if (live) {
    const who = live.sessionName === clean ? shown : (status.readIdentity(live.sessionName).displayName || live.sessionName);
    const same = live.sessionName === clean ? '' : ` (Kosmos treats ${clean} and ${live.sessionName} as the same name here)`;
    return { ok: false, because: `${who} is running${same}, so there is nothing left over to delete. Remove it first if you want it gone.` };
  }

  const folderPath = create.workerDir(clean);
  /* On the Mac the job is a FILE, and freeing the name means moving it to the
     Trash beside the folder. On Windows it is a REGISTRATION, so there is
     nothing to move and `path` stays null -- `del` below removes it through
     `win32job` instead. `label` is what a person would recognise in Task
     Scheduler, the same role the launchd label plays. */
  const jobPath = platform === 'win32'
    ? null
    : (platform === 'linux' ? require('./linuxjob').unitPath(clean) : create.plistPath(clean));
  let folder = null;
  let lst = null;
  try { lst = fs.lstatSync(folderPath); } catch { lst = null; }
  if (lst) {
    if (lst.isSymbolicLink()) {
      return { ok: false, because: `${shown}'s folder is a link to somewhere else, so Kosmos will not delete it. Remove the link yourself if you are sure.` };
    }
    if (!lst.isDirectory() || !insideDir(fs.realpathSync(folderPath), fs.realpathSync(create.WORKERS_DIR))) {
      return { ok: false, because: `${shown}'s folder is not where Kosmos keeps agents, so Kosmos will not delete it.` };
    }
    const m = measure(folderPath);
    folder = { path: folderPath, ...m, trash: trashCanTake(folderPath, platform, m, probeHow(opts)) };
  }
  let job = null;
  if (platform === 'win32') {
    const win32job = require('./win32job');
    const seen = win32job.presence(clean);
    /* 🛑 A LOOK THAT FAILED IS NOT "NOTHING IS LEFT". Every other refusal in
       this function is a sentence about something we could see; this one has to
       be a sentence about not being able to see. Freeing a name while a task
       still points at it is how an agent comes back at logon under a name
       somebody has since given to a different agent -- the worst outcome this
       module has, and it costs one refusal to avoid. Same posture as the
       running-agent check above, which refuses for the same reason. */
    if (!seen.known) {
      return { ok: false, because: `we could not check whether anything still starts ${shown} at login, so we have not offered to delete anything. Try again in a moment.` };
    }
    if (seen.registered) job = { path: null, label: win32job.taskName(clean), task: true, trash: false };
  } else if (fs.existsSync(jobPath)) {
    const isLinux = platform === 'linux';
    job = {
      path: jobPath,
      label: isLinux ? require('./linuxjob').unitName(clean) : create.serviceLabel(clean),
      /* #4918 review 1: a systemd unit is deleted by linuxjob.remove, never moved to the Trash, so the Trash promise
         is never made for it. */
      trash: isLinux ? false : trashCanTake(jobPath, platform),
      ...(isLinux ? { unit: true } : {}),
    };
  }
  /* kosmos#7825: with no folder and no job, the name's stored settings or picture can still be left over (a delete from
     before #7819, or a #7819 PARTIAL), and a new agent under the name would start with them. Offered only when they are
     not somebody's on purpose: see strandedRefusal. */
  let recs = null;
  let damagedSettings = false;
  if (!folder && !job) {
    try { recs = namedRecords(clean, null, rosterLook, platform); } catch {
      return { ok: false, because: `we could not check what Kosmos has stored for ${shown}, so we have not offered to delete anything. Try again in a moment.` };
    }
    if (recs.kept && !recs.records.length) {   // kosmos#11047 round 3: a Codex home that is not shared still goes
      const kw = recs.keptWords;
      return { ok: false, because: `nothing of ${shown} is left on this computer except ${kw.words}, which stay${kw.plural ? '' : 's'} because ${recs.kept}, so there is nothing to delete.` };
    }
    if (!recs.records.length) {
      return { ok: false, because: `nothing of ${shown} is left on this computer, so there is nothing to delete. If the name is still refused, something else holds it.` };
    }
    const st = strandedRefusal(clean, shown);
    if (st.because) return { ok: false, because: st.because };
    damagedSettings = st.damaged;
  }
  /* kosmos#8475: a Windows task with no folder is removed ALONE. Nothing can tell an agent folder that was deleted from
     one moved elsewhere or on a disk that is not connected (#8471, nine review rounds), so the delete is made fully
     recoverable instead of the guess sharper: only the Scheduled Task goes. Its settings and picture stay (they then show
     as their own settings-only row, whose delete can go to the Recycle Bin), and so do its community account, standing,
     sender tokens, history and any removal record. If the folder comes back, register.survey lists the agent in
     `missing` (folder, profile, no job) and Start at login (register.repair, create.installJob) registers the task again,
     on the account folder and model the profile recorded when the task was written (kosmos#8478), or, where nothing was
     recorded or it cannot be put back, the main account and the model it last ran (see startsAgainWords). So the
     recorded-folder checks settings alone need (strandedRefusal) do not refuse here: nothing they protect is touched.
     Refused: a name waiting to start (the list leaves it out), and any task while the workers
     folder itself is missing, behind a dead link or cannot be checked (every agent would read like this). review 4: when
     strandedRefusal would have refused (its recorded folder out of sight, gone or behind a dead link: perhaps an
     unplugged disk or a dropped share), the task still goes alone, but the name is typed and the plan says why first. */
  if (!folder && job && job.task) {
    let pending = null;
    try { pending = require('./worldstarts').pendingNames(); } catch { pending = null; }
    if (pending === null) return { ok: false, because: `we could not check whether ${shown} is waiting to start, so we have not offered to delete anything. Try again in a moment.` };
    const store = require('./store');
    const keyOf = (n) => { try { return store.safeKey(n); } catch { return null; } };
    const key = keyOf(clean);
    if (pending.some((n) => n === clean || (key && keyOf(n) === key))) return { ok: false, because: `${shown} is waiting to start on this computer, so its startup job is not left over.` };
    /* The way out, if the folder is gone for good: the task, named as Task Scheduler shows it, which a person can delete.
       Kept from #8471: while the whole workers folder is missing or behind a dead link, every agent with a task reads
       like this, and removing them all would leave a whole fleet to set up again by hand once the disk is back. */
    const wayOut = ` If that folder is gone for good, open Task Scheduler, delete ${String(job.label).split('\\').pop()} in the ${String(job.label).split('\\')[0]} folder of the Task Scheduler Library, then try again here.`;
    const wAt = resolveRecordedFolder(create.WORKERS_DIR);
    if (wAt.because === 'dangling') return { ok: false, because: `the folder Kosmos keeps its agents in is behind a link that leads nowhere right now, perhaps to a disk or a shared folder that is not connected, so Kosmos will not remove ${shown}'s startup job.${wayOut}` };
    if (wAt.because) return { ok: false, because: `we could not check the folder Kosmos keeps its agents in, so we have not offered to remove ${shown}'s startup job. Try again in a moment.` };
    if (!workersFolderThere()) return { ok: false, because: `the folder Kosmos keeps its agents in is not there right now, perhaps on a disk that is not connected, so Kosmos will not remove ${shown}'s startup job.${wayOut}` };
    /* kosmos#8475 review: with nothing stored under the name (no settings or picture, or only ones another agent shares),
       there is no settings-only row to come back to, and the agent cannot be brought back by Start at login either (the
       survey needs a profile). Removing the task alone would leave a removed agent's name on the removed list for good
       (create refuses a removed name, and the next click finds nothing to delete). So that case is the full delete it
       was on main, below: the task, its tokens, its community account and the removal record, and the name is free.
       review 2: ONLY for a name on the removed list. namedRecords also answers "none" when another folder or a running
       session maps to the same stored key (pear.8475 beside pear8475), and a listed, healthy agent whose folder was only
       moved must not lose its tokens, standing and community account to that. A look at the removed list that fails
       reads as not removed: the task-only delete, which loses nothing for good.
       review 5: and only for a name WITH a profile. With none (a picture alone, or nothing) it is never a healthy moved
       agent: the survey and the settings-only list both need a profile, so neither Start at login nor a second delete
       could come, and the task-only words would promise both. Such a name gets main's full delete (typed when a picture
       goes for good), after main's checks below. A look at the profile that fails refuses. */
    let stored;
    try { stored = namedRecords(clean, null, rosterLook, platform); } catch {
      return { ok: false, because: `we could not check what Kosmos has stored for ${shown}, so we have not offered to delete anything. Try again in a moment.` };
    }
    let hasProfile = true;
    try { fs.statSync(require('./store').profilePath(clean)); } catch (e) {
      if (e && e.code === 'ENOENT') hasProfile = false;
      else return { ok: false, because: `we could not check what Kosmos has stored for ${shown}, so we have not offered to delete anything. Try again in a moment.` };
    }
    let removedNow = false;
    try { removedNow = remove.isRemoved(clean) === true; } catch { removedNow = false; }
    if (hasProfile && (stored.records.length || !removedNow)) {
      /* review 4 (friction, not refusal): where main refused through strandedRefusal, the agent may be healthy with its
         folder only out of sight, and after its task goes it may come back on the main account and the model it last
         ran (whatever its profile does not record: kosmos#8478), and only if it has run here. So the name is typed and the reason comes first. */
      const out = outOfSightWords(clean, shown);
      const unsure = out ? out.words : null;
      const words = taskOnlyWords(clean, shown, removedNow, platform, stored.records, out ? out.lead : null, true);
      const taskOnlyPlan = {
        ok: true,
        name: clean,
        shown,
        taskOnly: true,
        toTrash: false,
        typeToConfirm: unsure ? shown : null,   // otherwise nothing is lost for good: the task can be set up again
        folder: null,
        records: { files: [], trash: false, kept: null, keptWords: null },
        job: { path: null, label: job.label, task: true },
        question: `Remove ${shown}'s startup job?`,
        // The way back first (it is why nothing else goes), then what stays and how to delete it.
        reassurance: `${unsure ? unsure + ' ' : ''}Only its startup job is removed, so nothing starts ${shown} when you log in. ${words.back}${words.stay ? ' ' + words.stay : ''}`,
        loses: ['Its startup job, so nothing tries to start it again'],
        verb: 'Remove its startup job',
        keep: 'Keep its startup job',   // the dialog's cancel button: "Keep the files" names files this act never touches
        // review 2: no promise about the name: a removed agent's removal record still holds it once the task is gone.
        hint: `Something on this computer still starts ${shown} when you log in.`,
      };
      taskOnlyPlan.confirm = confirmFingerprint(taskOnlyPlan, { retiresCommunity: false, marksUnsent: false });   // kosmos#8477: the task-only delete retires no account and marks nothing
      return taskOnlyPlan;
    }
    /* review 3: the full delete for a removed name gets the checks main gave every Windows task with no folder
       (kosmos#8471): a recorded folder behind a dead link or on a disk that is not connected, a name waiting to start, a
       damaged settings file. Its tokens, standing and community account do not come back, so an agent whose folder may
       only be out of sight is refused, never offered. (The workers-folder refusals above have already run.) */
    const st = strandedRefusal(clean, shown);
    if (st.because) return { ok: false, because: st.because };
    damagedSettings = st.damaged;
  }
  const recordsOnly = Boolean(recs);

  /* One mode for the whole act, so the sentence is one sentence: to the
     Trash only if EVERYTHING can go there. */
  /* #4918 review 31: a systemd unit is removed by systemd whatever happens to the folder, so it does not decide whether
     the folder can go to the Trash (a folder-only Linux leftover already does). */
  // review 32: only with a folder; a unit-only leftover moves nothing, so it never promises the Trash.
  /* kosmos#7820: a Scheduled Task too. It is unregistered, never moved, so it does not decide whether the folder can go
     to the Recycle Bin; without this a removed Windows agent (folder plus disabled task, the usual leftover) never could. */
  const toTrash = (!folder || folder.trash) && (!job || job.trash || (Boolean(job.unit || job.task) && Boolean(folder)));
  const loses = [];
  if (folder) {
    const what = filesWords(folder) + (folder.files ? ', ' + sizeWords(folder.bytes) : '');
    const when = folder.newest ? ', last changed ' + agoWords(folder.newest, now) : '';
    loses.push(`Its folder: ${what}${when}` + (folder.git ? ', including a git repository' : ''));
  }
  /* ⚠️ THE NOUN FOLLOWS THE SUBSTRATE, because the person has to be able to go
     and look at the thing we name. On the Mac it is a file in a folder they can
     open; on Windows it is an entry in Task Scheduler and there is no file to
     speak of. Calling a Scheduled Task an "auto-start file" sends somebody
     hunting for something that does not exist. */
  const jobIsTask = Boolean(job && job.task);
  // #4918 review 30: a systemd unit is a registration too, not a file the person keeps: same nouns as a Scheduled Task.
  const jobIsService = jobIsTask || Boolean(job && job.unit);
  if (job) {
    loses.push(jobIsService
      ? 'Its startup job, so nothing tries to start it again'
      : 'Its auto-start file, so nothing tries to start it again');
  }
  /* #7819: its settings and picture go with the files. To the Trash only when the folder goes there AND the Trash can
     take them (the data root can be on another volume); otherwise deleted for good, and the plan says which. */
  /* A look that failed refuses, as the running check above does: read as "nothing stored", the plan would promise a
     free name and leave the profile behind. */
  if (!recs) try { recs = namedRecords(clean, folder ? folder.path : null, rosterLook, platform); } catch {
    return { ok: false, because: `we could not check what Kosmos has stored for ${shown}, so we have not offered to delete anything. Try again in a moment.` };
  }
  const bin = binWords(platform);   // kosmos#7820
  /* kosmos#11047 review 2: a Linux leftover with only its systemd unit moves nothing (the unit is removed, not moved),
     so toTrash is false there, which used to send its records for good with the false reason "cannot go to the
     Trash". The unit does not decide where the records go: the Trash takes them when it can. (A Codex home can be
     gigabytes of thread history.) A Windows task-only leftover is the taskOnly plan, records untouched, so not here. */
  const unitOnly = !folder && Boolean(job && job.unit);
  const recordsTrash = (toTrash || unitOnly) && recs.records.every((r) => trashCanTake(r.file, platform, undefined, probeHow(opts)));
  const recordsLost = recs.records.length > 0 && !recordsTrash;
  if (recs.records.length) {
    const w = recordsWords(recs.records);
    loses.push(`${w.cap}: ${recordsTrash ? (recordsOnly || !folder ? `to ${bin}` : `to ${bin} with the files`) : 'deleted for good'}, and a new agent with this name starts without ${w.plural ? 'them' : 'it'}`);
  }
  if (damagedSettings) loses.push('Its settings file is not in a form Kosmos can read, so Kosmos could not check what it recorded before offering it');
  // Kept, and said before the click: a new agent under the name will share them.
  if (recs.kept) loses.push(`${recs.keptWords.cap} stay${recs.keptWords.plural ? '' : 's'}: ${recs.kept}, and a new agent with this name shares ${recs.keptWords.plural ? 'them' : 'it'}`);
  /* #4994: the delete retires the name's community account, which no Trash brings back, so the confirmation says so
     rather than promising everything can be got back. */
  let community = false;
  let communityUnread = false;   // kosmos#8477 review 4: a read that threw, so a refusal can say so rather than "changed"
  try { community = require('./communitysend').hasAccount(clean); } catch { community = true; communityUnread = true; }   // cannot tell: say it
  if (community) loses.push('Its community account: anything it posted there stays up, and a new agent with this name joins as a new account, under a changed public name if the old one is still taken');
  /* What it wrote for the community and has not sent is marked never to send by the delete, and a folder brought back
     from the Trash does not undo that, so it is named even when there is no account. */
  let waiting = 0;
  try { waiting = require('./communitysend').unsentCount(clean); } catch { waiting = 1; communityUnread = true; }
  if (waiting) loses.push('Anything it wrote for the community that has not gone out yet: it never goes, even if you bring its folder back');
  const question = `Delete what is left of ${shown}?`;
  /* A Scheduled Task holds nothing a person can lose, so a job-only leftover is
     not the "gone for good" case the Trash sentence is written for. */
  const jobOnlyTask = jobIsService && !folder;
  let reassurance = toTrash && job && (job.unit || job.task) && folder
    // #4918 review 31: the folder goes to the Trash; the unit is removed, not moved, so "everything" would be false.
    ? `Its files go to ${bin}, where you can get them back until you empty it, and its startup job is removed${community ? '. Its community account does not come back' : waiting ? '. Anything it wrote for the community that has not gone out stays unsent' : ''}. After this, the name ${shown} is free for a new agent.`
    : toTrash
    ? (community || waiting
      ? `Its files go to ${bin}, where you can get them back until you empty it. ${community ? 'Its community account does not come back' : 'Anything it wrote for the community that has not gone out stays unsent'}. After this, the name ${shown} is free for a new agent.`
      : `${recs.kept ? `Its files go to ${bin}, where you can get them back until you empty it` : `Everything goes to ${bin}, where you can get it back until you empty it`}. After this, the name ${shown} is free for a new agent.`)
    : jobOnlyTask
      ? `Nothing you can lose is stored in it${community ? ', but its community account does not come back' : waiting ? ', but anything it wrote for the community that has not gone out stays unsent' : ''}. After this, the name ${shown} is free for a new agent.`
      : `This cannot be undone: ${bin} cannot take these files, so they will be deleted for good${community ? ', and its community account does not come back' : waiting ? ', and anything it wrote for the community that has not gone out stays unsent' : ''}. After this, the name ${shown} is free for a new agent.`;
  /* #7819: a sentence promising the Trash, or "nothing you can lose", is false once settings or a picture go for good. */
  if (recordsLost && (toTrash || jobOnlyTask)) {
    const w = recordsWords(recs.records);
    const tail = `${community ? ', and its community account does not come back' : waiting ? ', and anything it wrote for the community that has not gone out stays unsent' : ''}. After this, the name ${shown} is free for a new agent.`;
    reassurance = !toTrash && jobIsTask
      /* kosmos#8471, kosmos#8475: a Windows task with no folder and settings left is the taskOnly plan above since
         #8475 (the task goes alone, the settings stay), so this arm is reached only if settings appear between that
         look and the one below. Kept so that race still reads true: the full delete would then delete them for good.
         (A Linux unit-only leftover reaches the other arm only when the Trash truly cannot take the records: kosmos#11047.) */
      /* One "and" per sentence: the settings (and picture, which recordsWords joins with its own "and") and what else
         does not come back are sentences of their own here. */
      ? `Its startup job is removed. ${w.cap} ${w.plural ? 'are' : 'is'} deleted for good${community ? '. Its community account does not come back' : waiting ? '. Anything it wrote for the community that has not gone out stays unsent' : ''}. After this, the name ${shown} is free for a new agent.`
      : `${toTrash ? `Its files go to ${bin}, where you can get them back until you empty it${job && (job.unit || job.task) ? ', and its startup job is removed' : ''}, but ` : ''}${toTrash ? w.words : w.cap} cannot go to ${bin}, so ${w.plural ? 'they are' : 'it is'} deleted for good${tail}`;
  }
  // kosmos#11047 review 2: the unit is removed and the records go to the Trash, so say both, and never "nothing you can lose".
  if (unitOnly && recordsTrash && recs.records.length) {
    const w = recordsWords(recs.records);
    reassurance = `Its startup job is removed. ${w.cap} go${w.plural ? '' : 'es'} to ${bin}, where you can get ${w.plural ? 'them' : 'it'} back until you empty it${community ? '. Its community account does not come back' : waiting ? '. Anything it wrote for the community that has not gone out stays unsent' : ''}. After this, the name ${shown} is free for a new agent.`;
  }
  // kosmos#7825: only stored records are left, so every sentence is about them; there are no files or job to name.
  const rw = recordsOnly ? recordsWords(recs.records) : null;
  if (recordsOnly) {
    const tail = `${community ? ', and its community account does not come back' : waiting ? ', and anything it wrote for the community that has not gone out stays unsent' : ''}. After this, the name ${shown} is free for a new agent.`;
    reassurance = recordsTrash
      ? `${rw.cap} go${rw.plural ? '' : 'es'} to ${bin}, where you can get ${rw.plural ? 'them' : 'it'} back until you empty it${tail}`
      : `This cannot be undone: ${bin} cannot take ${rw.words}, so ${rw.plural ? 'they are' : 'it is'} deleted for good${tail}`;
  }
  const verb = recordsOnly
    ? (recordsTrash ? `Move ${rw.words} to ${bin}` : `Delete ${rw.words} for good`)
    : folder
    ? (toTrash ? `Move ${filesWords(folder)} to ${bin}` : `Delete ${filesWords(folder)} for good`)
    /* kosmos#8471: the button names the settings when the full delete takes them for good. Since kosmos#8475 a Windows
       task with no folder and settings left is the taskOnly plan, so this is the same race-only arm as the sentence above
       (a Linux unit-only leftover names its records in the next arm when they go to the Trash: kosmos#11047). */
    : jobIsTask && recordsLost ? `Remove its startup job and delete ${recordsWords(recs.records).words}`
    : unitOnly && recordsTrash && recs.records.length ? `Remove its startup job and move ${recordsWords(recs.records).words} to ${bin}`   // kosmos#11047 review 2
    : unitOnly && recordsLost ? `Remove its startup job and delete ${recordsWords(recs.records).words}`   // kosmos#11047 round 4: as a Windows task's
    : jobIsService ? 'Remove its startup job'
      : (toTrash ? `Move the auto-start file to ${bin}` : 'Delete the auto-start file for good');
  const hint = recordsOnly
    ? `Kosmos still has ${rw.words} for ${shown}, though nothing else of it is left, and a new agent with this name would start with ${rw.plural ? 'them' : 'it'}.`
    : folder
    ? `${shown}'s folder is still on this computer (${filesWords(folder)}${folder.newest ? ', last changed ' + agoWords(folder.newest, now) : ''}), and the name stays taken until it is gone.`
    : jobIsService
      ? `Something on this computer still starts ${shown} when you log in, and the name stays taken until it is gone.`
      : `An auto-start file for ${shown} is still on this computer, and the name stays taken until it is gone.`;
  const fullPlan = {
    ok: true,
    name: clean,
    shown,
    toTrash,
    /* Typing the name is asked only when nothing can bring the FILES back --
       and a job-only Windows leftover has none, so asking there would be
       ceremony rather than protection. The Mac's cases are untouched. */
    typeToConfirm: ((toTrash || jobOnlyTask) && !recordsLost) ? null : shown,   // #7819: settings lost for good ask too
    folder: folder && { path: folder.path, files: folder.files, bytes: folder.bytes, newest: folder.newest, capped: folder.capped, git: folder.git },
    records: { files: recs.records, trash: recordsTrash, kept: recs.kept, keptWords: recs.keptWords || null },   // #7819
    /* `task` travels so `del` knows whether to move a file or unregister a job;
       `path` is null on win32 and every reader of it must check. */
    job: job && { path: job.path, label: job.label, ...(jobIsTask ? { task: true } : {}), ...(job.unit ? { unit: true } : {}) },
    question,
    reassurance,
    loses,
    verb,
    hint,
  };
  fullPlan.confirm = confirmFingerprint(fullPlan, { retiresCommunity: community, marksUnsent: Boolean(waiting) });   // kosmos#8477: as the loses list words them
  if (communityUnread) fullPlan.readFailed = true;   // kosmos#8477 review 4: del() words a refusal for it
  return fullPlan;
}

/* kosmos#7825 (review 7): where a recorded folder really is, as the disk spells it: { path } or { because }. Resolved one
   part at a time from the root, so every link on the way is followed, wherever it sits (a check that trusted the
   spelling, or stopped at the first link, let a folder behind a dangling link through, twice). The first part that is
   not there (ENOENT, or ENOTDIR under a file) and everything after it are the gone rest, joined on as written. A link
   that leads nowhere or loops is 'dangling'; any other failed look is 'unlookable'. The existing part is resolved once
   more at the end so its case is the disk's own (.../Workers is .../workers on a case-blind disk). */
function resolveRecordedFolder(dir) {
  const abs = path.resolve(dir);
  const root = path.parse(abs).root;
  const parts = abs.slice(root.length).split(path.sep).filter(Boolean);
  let at = root;
  let i = 0;
  for (; i < parts.length; i += 1) {
    const next = path.join(at, parts[i]);
    let st;
    try { st = fs.lstatSync(next); } catch (e) {
      if (e && (e.code === 'ENOENT' || e.code === 'ENOTDIR')) break;
      return { because: 'unlookable' };
    }
    if (st.isSymbolicLink()) {
      try { at = fs.realpathSync.native(next); } catch (e) {
        return { because: e && (e.code === 'ENOENT' || e.code === 'ELOOP' || e.code === 'ENOTDIR') ? 'dangling' : 'unlookable' };
      }
    } else {
      at = next;
    }
  }
  let base;
  try { base = fs.realpathSync.native(at); } catch {
    // A root that is not there (a Windows drive or share that is not connected, review 8) is a gone rest, not a passing fault.
    if (at !== root) return { because: 'unlookable' };
    base = root;
  }
  return { path: path.join(base, ...parts.slice(i)) };
}

/* kosmos#7825: why a name with only stored settings or a picture left must NOT be offered for deleting, or null when they
   are a leftover. Settings are written on purpose before an agent has a folder in two places this answers:
   - a world start waiting to retry (engine/worldstarts.js writes provider and policyHeld before a held create retries),
     read from its record. Not from policyHeld alone: removing an agent drops its entry and leaves the mark
     (remove.recordRemoval), and Repair cannot start a name with no folder (create.installJob), so a marked profile with
     no entry is stranded like any other;
   - a connected agent whose recorded folder is outside the workers folder and not reachable right now (a disk or share
     that is not connected): its folder is not gone, only out of sight.
   The profile is read here, not through store.readProfile, which answers {} for a file it cannot read: a failed look
   refuses, as every other one in plan() does. A file that reads but is not settings is offered (review 4): it cannot be
   a world start's (that is checked by the record), every reader already treats it as empty, so whatever it recorded is
   lost to its agent anyway, and refusing left it under the name for good. The plan says it could not be checked.
   { because } to refuse, else { damaged }. */
/* kosmos#8471: whether the folder Kosmos keeps its agents in is there as a folder. A workers folder that is missing or a
   link that leads nowhere makes every stopped agent with a task read as "no folder", and those agents are not leftovers.
   A look that fails reads as not there (refuse, never offer). Not a test of a folder MOVED elsewhere: nothing here can
   tell a deleted agent folder from a moved one (review 9), which is why a task with no folder is removed alone and
   its settings kept (kosmos#8475). */
function workersFolderThere() {
  try { return fs.statSync(create.WORKERS_DIR).isDirectory(); } catch { return false; }
}

/* kosmos#8475: how to get the agent back after its startup job alone was removed, if its folder was only moved. With the
   folder back where Kosmos looks (create.workerDir: the recorded folder, or the one in the workers folder), the survey
   lists it as an agent with no job and the board offers Start at login, which registers the task again (register.repair).
   A removed agent is restored first: Restore takes it off the removed list (its own enable finds no task), and only
   then does the board offer Start at login. The folder named is the one the profile records, as written (workerDir
   answers the workers folder for a recorded folder it cannot see, which is the wrong place to send a person); else
   the one in the workers folder.
   The agent as it was only where Kosmos knows it (review; kosmos#8478): the account folder a Claude or Codex agent runs
   on (win32job.configDirFor) and the model it was set to used to be kept only in the Scheduled Task, so register.repair
   started it on the main account and the model it last ran (server.js modelFor). The profile now records both each
   time the task is written, and the repair puts back what it still can; an agent whose task was last written before
   that has nothing recorded and keeps the old words. A Qwen or other vendor agent's account is in its profile and comes
   back with it. startsAgainWords says which, rather than promising the agent back unchanged. */
/* kosmos#8475 review 4: the sentence a task-only plan leads with, and the reason it asks for the name, when the settings
   checks (strandedRefusal) would have refused: its recorded folder is out of sight, gone or behind a dead link, or could
   not be checked. Null when they would not (no typing then); else { lead, words }, lead 'unreachable', 'occupied' (a
   file or link at the path) or 'unchecked'. A name waiting to start never reaches here. */
function outOfSightWords(name, shown) {
  let st;
  try { st = strandedRefusal(name, shown); } catch { st = { because: 'unreadable' }; }
  if (!st || !st.because) return null;
  let where = null;
  try { where = create.recordedDirSpelling(name); } catch { where = null; }
  const sure = 'Remove its startup job only if you are sure its folder is gone.';   // review 6: the folder, not the agent
  if (!where) return { lead: 'unchecked', words: `Kosmos could not check where its folder is right now. ${sure}` };
  /* review 5: strandedRefusal's own distinction. Something at the path (a file, or a link, which Kosmos never follows
     for an agent's folder) is not a disk to connect; nothing there may be one. A real folder never reaches here
     (plan()'s folder rule sees it first). */
  let there = false;
  try { fs.lstatSync(where); there = true; } catch { there = false; }
  /* review 5: connect BEFORE removing anything; said once, here, so the way back after it does not repeat it beside
     "Remove" and read as if the agent restarts after the removal. Each its own sentence of 30 words or fewer (#8510). */
  return there
    ? { lead: 'occupied', words: `Its folder is recorded at ${where}, but what is there now is not a folder Kosmos can use. ${sure}` }
    : { lead: 'unreachable', words: `Its folder is recorded at ${where}, which Kosmos cannot reach right now. If that is a disk or shared folder that is not connected, connect it before removing anything. ${sure}` };
}

/* `lead`: which way back is true. 'occupied' (a file or link at the recorded path): the folder goes back in place of
   what is there. 'disk': the outcome of a delete whose plan led with "cannot reach" (the outcome has no lead sentence,
   so the disk is named here). Anything else, a plain moved folder. review 7: with no lead the disk clause is never
   true: an untyped task-only plan has nothing at the agent's path inside a workers folder that is there, and any
   recorded folder out of sight gets the 'unreachable' lead and typing instead. A disk is connected, never "put back".
   #8510: short sentences, each 30 words or fewer whatever the path, so the steps are said one at a time. */
function taskOnlyBackWords(name, removed, lead = null, preview = false) {
  let where = null;
  try { where = create.recordedDirSpelling(name); } catch { where = null; }
  if (!where) where = create.workerDir(name);
  return (lead === 'occupied'
    ? `If its folder was only moved, put it back at ${where}, in place of what is there now.`
    : lead === 'disk'
      ? `If its folder was only moved, put it back at ${where}. If instead it is on a disk or shared folder that is not connected, connect it.`
      : `If its folder was only moved, put it back at ${where}.`)
    + (removed ? ' Then use Restore on its row in the removed agents list, and use Start at login when Kosmos offers it' : ' Then use Start at login when Kosmos offers it')
    + startsAgainWords(name, preview);
}
/* What Start at login (register.repair) brings back after a startup job was removed: sentences that follow one ending
   "Start at login when Kosmos offers it", so they begin ". It starts". Exported for remove.restore's sentence for the
   same state (kosmos#8475).
   #8510: they say what THIS Start at login does and what the person should do. After it, the agent has a startup job
   again, so Start at login is not offered again (register.survey) and the agent never moves to another account on its
   own (register.repair keeps a folder it could not use in the record, but that matters only if the job is removed and
   Start at login used again). So nothing here promises a later Start at login. */
function startsAgainWords(name, preview = false) {
  let provider = null;
  try { provider = require('./store').readProfile(name).provider || null; } catch { provider = null; }
  let ownAccount = provider === 'alibaba';
  try { if (require('./anthropiccompat').vendorOf(provider)) ownAccount = true; } catch { /* read as the main account */ }
  if (ownAccount) return '. It starts on the model it last ran, so choose its model again if it used another.';
  /* kosmos#8478: the profile records the account folder and model each Windows task was written with, and
     register.repair puts back whichever of them still can be, read through the same create.win32RecordedTask, so the
     sentence and the repair cannot disagree. Nothing recorded (a task last written before this change): the old words,
     still true. "Set to" because the record is what the agent was set to, not what it last ran. */
  let rec = null;
  /* `preview` (the task-only PLAN only, its task still registered): with nothing recorded yet, what the task itself
     says, because del records exactly that before it removes the task (create.recordWin32TaskFromTask). The outcome
     and Restore are read after the task is gone and say only what was actually recorded: a record that could not be
     written leaves them on the old words. */
  try { rec = create.win32RecordedTask(name, { orTask: preview === true }); } catch { rec = null; }
  if (!rec) return '. It starts on your main account and the model it last ran, so choose its account and model again if it used others.';
  /* The model is decided on its own (register.repair: rec.modelOk puts back the model it was set to, otherwise the
     model it last ran), whatever happens to the account. */
  /* "Not offered now", never "no longer offered": modelOk is also false for a model of the wrong shape and for a
     runner that offers no model choice on Windows (create.win32ModelOffered), which were never offered at all. */
  const retired = 'the model it last ran, as the model it was set to is not offered now';
  if (rec.accountOk) {
    /* kosmos#8584: an account FOLDER is read again, live, when Start at login runs (register.repair calls
       win32RecordedTask again): unplugged or signed out by then, the task goes on the main account. So for a folder the
       words say "if"; the main account is always there and keeps the flat sentence. Review 1: the main-account fallback
       is where it then stays (Start at login is not offered again), so it gets the same advice as every other outcome
       that lands there, in its own sentence to keep each under the 30-word cap. Review 2: "only if", never a plain
       "if": with the same account still signed in, repair still writes the main account when the folder is out of reach
       (a disk not connected) or its config cannot be read at that moment (being written). "Finds that same account in its
       account folder" covers reach, read and match, as the kept outcomes' words do. */
    const onFolder = 'It starts on the account it was set to only if Kosmos finds that same account in its account folder at Start at login.';
    const otherwise = ' Otherwise it starts on your main account; choose its account again if it should use another.';
    if (rec.modelOk) {
      return rec.configDir
        ? `. It starts on the model it was set to. ${onFolder}${otherwise}`
        : '. It starts on the account and model it was set to before.';
    }
    return rec.configDir
      // Review 3: the model first, as every other outcome says it, then the account, then the model advice last.
      ? `. It starts on ${retired}. ${onFolder}${otherwise} Choose its model again if it used another.`
      : `. It starts on your main account, as before, but on ${retired}. Choose its model again if it used another.`;
  }
  /* The outcomes that keep no folder: the account cannot be put back, and the words say why. round 1: removed from
     Kosmos, so its folder name may now be someone else's; round 2: or not there when the startup job was removed
     (create.win32TaskOnTask); round 3: a folder NAME is not an account, so a record that never held whose account it
     was is not trusted; and a folder this runner cannot use (win32AccountThere: a path, runner or folder name that no
     longer fits, all fixed in the record; its one live check, that the folder is there, is the reach check that
     already passed). An account signed out or changed has its own words below. */
  const because = {
    missing: 'because the account folder it used was not there when its startup job was removed',
    removed: 'because the account it used was disconnected or removed',   // round 5: forget (disconnect) clears it too
    unverifiable: 'because Kosmos did not record whose account was in the folder it used',
    unusable: 'because the account folder it used cannot be used for it now',
  }[rec.accountWhy];   // win32RecordedTask sets accountWhy to accountGone for a removed account, so one field decides
  /* Round 6: an account signed out or changed in that folder is read again, live, when Start at login runs
     (register.repair calls win32RecordedTask again). The same account signed in again by then puts the task on that
     folder, so the main account is never said as a flat fact. Round 7: "only if", like the kept outcomes, because even
     then a config being written at that moment reads as unreadable and the main account is used. */
  if (rec.accountWhy === 'changed') {
    const modelNow = rec.modelOk ? 'It starts on the model it was set to.' : `It starts on ${retired}.`;
    return `. ${modelNow} The account in the folder it used has signed out or changed.`
      + " It starts on that folder's account only if that same account is signed in there again before you use Start at login."
      + ' Otherwise it starts on your main account; choose its account again if it should use another.'
      // kosmos#8584: the model advice is its own sentence, true on both paths (the same account back, or the main one).
      + (rec.modelOk ? '' : ' Choose its model again if it used another.');
  }
  if (because) {
    return rec.modelOk
      ? `. It starts on the model it was set to, but on your main account, ${because}. Choose its account again if it should use another.`
      : `. It starts on your main account, ${because}. It also starts on ${retired}. Choose its account and model again if it used others.`;
  }
  /* The outcomes in which register.repair cannot use the folder now but keeps it in the record: out of reach
     ('unreachable'), its account could not be read or confirmed ('unreadable'), and the last of those before it is
     dropped ('unreadableGaveUp'). This Start at login puts the agent on that folder only if, by then, it is reachable and
     reads as the same account; otherwise on the main account, where it stays until its account is chosen again. */
  const kept = rec.accountWhy === 'unreachable' || rec.accountWhy === 'unreadable' || rec.accountWhy === 'unreadableGaveUp';
  /* Round 5: an outcome these words do not know (a value added to win32RecordedTask later) gets the neutral sentence,
     never the kept-folder words, which would promise a folder register.repair may not keep. */
  if (!kept) {
    return rec.modelOk
      ? '. It starts on your main account and the model it was set to. Choose its account again if it should use another.'
      : `. It starts on your main account and ${retired}. Choose its account and model again if it used others.`;
  }
  const model = rec.modelOk ? 'It starts on the model it was set to.' : `It starts on ${retired}.`;
  /* With a retired model the person will want to choose its model again. No order is asked of them: choosing the model
     first and the account second ends in the same task (setAccount rewrites it keeping the model). A model change on
     the main account does forget the kept folder, but that record matters only if the startup job is removed and Start
     at login used again, which these words no longer promise anything about (round 3). */
  const modelLater = rec.modelOk ? '' : ' Choose its model again if it used another.';
  let why;
  if (rec.accountWhy === 'unreachable') {
    // statSync cannot tell a deleted folder from one on a disk or shared folder that is not connected: "cannot reach".
    why = 'Kosmos cannot reach the account folder it last used right now.'
      + ' If that folder is on a disk or shared folder that is not connected, connect it before you use Start at login.'
      + " It starts on that folder's account only if Kosmos can reach the folder then and it holds the same account."
      // "or another account if it is gone": a folder that was deleted never comes back.
      + ' Otherwise it starts on your main account; choose its account again once that folder is back, or another account if it is gone.';
  } else {
    /* Not a changed account (Claude Code or codex may be writing its config at that moment), so never "signed out or
       changed". The reason is the engine's (create.win32RecordedTask unreadableReason). For the last such start, the
       earlier ones are said only as "could not confirm", true whichever reason they had. */
    const before = rec.accountWhy === 'unreadableGaveUp';
    why = (rec.unreadableReason === 'confirm'
      ? `Kosmos could not confirm that the account folder it last used still holds the same account${before ? ', now or at two earlier Start at logins' : ''}.`
        + " It starts on that folder's account only if Kosmos can confirm that at Start at login."
      : 'Kosmos could not read which account is in the account folder it last used.'
        + (before ? ' Kosmos also could not confirm that account at two earlier Start at logins.' : '')
        + " It starts on that folder's account only if Kosmos can read that account at Start at login and it is the same one.")
      + ' Otherwise it starts on your main account; choose its account again if it should use another.';
  }
  return `. ${model} ${why}${modelLater}`;
}

/* kosmos#8475 review: whether a profile records a folder outside the workers folder (read from the profile, never
   looked at, so a share that is gone cannot block). The settings-only list leaves such a name out, so a task-only delete
   must not tell a person its settings can be deleted "again" from there. */
function recordedOutsideWorkers(name, platform) {
  const caseBlind = platform === 'darwin' || platform === 'win32';
  const fold = (n) => (caseBlind ? String(n).toLowerCase() : String(n));
  const workers = [path.resolve(create.WORKERS_DIR)];
  try { workers.push(fs.realpathSync.native(create.WORKERS_DIR)); } catch { /* the written spelling only */ }
  let dir = null;
  try { dir = require('./store').readProfile(name).dir; } catch { dir = null; }
  if (typeof dir !== 'string' || !dir || !path.isAbsolute(dir)) return false;
  const d = path.resolve(dir);
  return !workers.some((w) => fold(d) === fold(w) || insideDir(fold(d), fold(w)));
}

/* kosmos#8475: the two sentences a task-only plan and its outcome share. `back`: how to get the agent back. `stay`: what
   stays stored, and (review) the way to delete it ONLY when that delete would be offered: the settings-only list's rule
   (recordedOutsideWorkers) and the settings-only plan's own refusals (strandedRefusal). `records` is namedRecords' list,
   or null when it could not be read (then nothing is said about it rather than a guess). */
function taskOnlyWords(name, shown, removed, platform, records, lead = null, preview = false) {
  const back = taskOnlyBackWords(name, removed, lead, preview);   // preview: the plan's words (kosmos#8478)
  if (!records || !records.length) return { back, stay: '' };
  const kw = recordsWords(records);
  let offered = false;
  try { offered = !recordedOutsideWorkers(name, platform) && !strandedRefusal(name, shown).because; } catch { offered = false; }
  const stay = `${kw.cap} stay${kw.plural ? '' : 's'} on this computer`
    // review 7: name the button the person will press (the click that got here said "Remove its startup job").
    + (offered ? `; to delete ${kw.plural ? 'them' : 'it'} too, use Delete what is left on its row in the removed agents list.` : '.');
  return { back, stay };
}

function strandedRefusal(name, shown) {
  const store = require('./store');
  const couldNot = `we could not read what Kosmos has stored for ${shown}, so we have not offered to delete anything. Try again in a moment.`;
  let prof = {};
  let raw = null;
  try { raw = fs.readFileSync(store.profilePath(name), 'utf8'); } catch (e) {
    if (!(e && e.code === 'ENOENT')) return { because: couldNot };   // a picture alone has no profile; anything else is a failed look
  }
  let damaged = false;
  if (raw !== null) { try { prof = JSON.parse(raw); } catch { damaged = true; } }
  if (!prof || typeof prof !== 'object' || Array.isArray(prof)) damaged = true;
  if (damaged) prof = {};
  const pending = require('./worldstarts').pendingNames();
  if (pending === null) return { because: `we could not check whether ${shown} is waiting to start, so we have not offered to delete anything. Try again in a moment.` };
  let key;
  try { key = store.safeKey(name); } catch { key = null; }
  const sameKey = (n) => { try { return store.safeKey(n) === key; } catch { return false; } };
  if (pending.some((n) => n === name || (key && sameKey(n)))) return { because: `${shown} is waiting to start on this computer, so what Kosmos has stored for it is not left over.` };
  const dir = typeof prof.dir === 'string' && prof.dir && path.isAbsolute(prof.dir) ? prof.dir : null;
  if (dir) {
    const where = resolveRecordedFolder(dir);
    if (where.because === 'unlookable') return { because: `we could not check where ${shown}'s folder was, so we have not offered to delete anything. Try again in a moment.` };
    if (where.because === 'dangling') return { because: `${shown}'s folder is behind a link that leads nowhere right now, perhaps to a disk or a shared folder that is not connected, so Kosmos will not delete its settings.` };
    // Both sides by the same walk (review 8): a workers folder that is gone with its last agent still resolves its parents.
    const wAt = resolveRecordedFolder(create.WORKERS_DIR);
    if (wAt.because) return { because: `we could not check where ${shown}'s folder was, so we have not offered to delete anything. Try again in a moment.` };
    const w = wAt.path;
    if (where.path !== w && !insideDir(where.path, w)) {
      /* Something is there (a link, a file), so the sentence must not send the person to check a cable (review 5). A
         real folder there never reaches this: workerDir follows it and plan()'s folder rule refuses first. */
      let there = false;
      try { fs.lstatSync(dir); there = true; } catch { there = false; }
      return { because: there
        ? `${shown}'s folder is not where Kosmos keeps agents, so Kosmos will not delete its settings.`
        // review 7: true whether its disk is unplugged or the folder is simply gone from a disk that is there.
        : `${shown}'s folder is not there now and is not where Kosmos keeps agents. It may be on a disk or a shared folder that is not connected, so Kosmos will not delete its settings.` };
    }
  }
  return { damaged };
}

/* #7819: the stored records keyed by this name: its profile, its picture files and the picture's kept originals, as
   [{ what, file }]. Keyed the way store keys them (safeKey: lower-cased, punctuation dropped), by the name asked for
   ONLY: a folder's basename can be another agent's name (a connected agent records another's freed folder,
   discover.connect), and a case variant already shares the key. Kept when a live session, or a folder in the workers
   folder that is not this leftover's own folder, has a name that maps to the same key (Miles and miles share one
   profile). Not seen: a stopped agent connected to a folder outside the workers folder under a colliding spelling.
   { records, kept } with kept a sentence about who holds them, or null. `folderPath` is the plan's folder, or null. */
/* kosmos#8644 item 3: the names of what is running here, as plan() reads them: every session's own name, and the agent a
   pane's launch claim names in this world (an agent a person's tooling relaunched under another session name still
   carries Kosmos's claim when Kosmos started it). The list and namedRecords used session names only, so the removed list
   could name an agent that was running under another name, and its delete then refused. THROWS when the panes cannot be
   read, as paneRoster does, so each caller keeps its own fail-closed answer. The folder check (paneFolders) is not here:
   the list only names agents with no folder, and namedRecords asks about another agent's stored name, not a folder. */
function runningNames(handed) {
  const identity = require('./launchidentity');
  const world = identity.currentWorldId();
  const look = handed || status.paneLook();   // kosmos#8685: a roster read the caller already made, when it has one
  const names = look.roster.map((c) => c.sessionName);
  for (const c of look.claims) { const n = identity.nameInWorld(c.claim, world); if (n) names.push(n); }
  return names;
}
/* kosmos#11047: a Codex agent's private Codex home (codexruntime.forAgent), or null. Not on Windows (it has none). A home
   the supervisor would not use (a link: it refuses one) is not Kosmos's, so it is not offered. A look that fails other
   than "not there" throws, so the plan refuses rather than reads "none". */
function codexHomeOf(name, platform) {
  if ((platform || process.platform) === 'win32') return null;
  const home = require('./codexruntime').forAgent(name);
  let st;
  try { st = fs.lstatSync(home); } catch (e) { if (e && (e.code === 'ENOENT' || e.code === 'ENOTDIR')) return null; throw e; }
  return st.isDirectory() && !st.isSymbolicLink() ? home : null;
}
function namedRecords(name, folderPath, look, platform) {
  const store = require('./store');
  let key;
  try { key = store.safeKey(name); } catch { return { records: [], kept: null }; }
  const real = (f) => { try { return fs.realpathSync.native(f); } catch { return null; } };
  const own = folderPath ? real(folderPath) : null;
  let kept = null;
  const sharers = [];   // kosmos#11047 round 3: every name sharing the stored name, for the Codex home's own test below
  const note = (n, dir) => {
    if (n === name) return;
    if (dir && own && real(dir) === own) return;   // this leftover's own folder, under its own spelling
    try { if (store.safeKey(n) === key) { sharers.push(n); if (!kept) kept = `${n} uses the same stored name`; } } catch { /* not a name */ }
  };
  for (const n of runningNames(look)) note(n, null);   // kosmos#8644: claims too, as plan() reads them
  // A workers folder that cannot be read throws (plan() refuses): read as empty it would hide a folder sharing the key.
  let entries = [];
  try { entries = fs.readdirSync(create.WORKERS_DIR, { withFileTypes: true }); } catch (e) { if (!(e && e.code === 'ENOENT')) throw e; }
  for (const e of entries) if (e.isDirectory()) note(e.name, path.join(create.WORKERS_DIR, e.name));
  const records = [];
  // Not fs.existsSync: it answers false for a file it cannot see, which would read "could not look" as "none".
  let hasProfile = true;
  try { fs.statSync(store.profilePath(name)); } catch (e) { if (e && e.code === 'ENOENT') hasProfile = false; else throw e; }
  if (hasProfile) records.push({ what: 'its settings', file: store.profilePath(name) });
  const pics = store.pictureFiles(name);
  for (const f of pics.pictures) records.push({ what: 'its picture', file: f });
  for (const f of pics.originals) records.push({ what: 'its picture', file: f });
  const codexHome = codexHomeOf(name, platform);
  if (codexHome) records.push({ what: 'its Codex history', file: codexHome, dir: true });
  /* Kept only when there is something to keep: with nothing stored, there is nothing to say stays.
     kosmos#11047 round 3: settings and picture are filed by the stored name, so a name that shares it shares them. A Codex
     home is filed by the exact name (codexruntime), so it is shared only when the other name leads to the same home:
     compared without case, since a Mac disk ignores it (on Linux that keeps a home that may not be shared, the safe way).
     Otherwise it is this name's alone, and kept it would be reused by the next agent given this name. */
  if (kept) {
    const fold = (f) => String(f).toLowerCase();
    const sharedHome = (r) => sharers.some((n) => { try { return fold(require('./codexruntime').forAgent(n)) === fold(r.file); } catch { return true; } });
    const stays = records.filter((r) => r.what !== 'its Codex history' || sharedHome(r));
    const goes = records.filter((r) => !stays.includes(r));
    return { records: goes, kept: stays.length ? kept : null, keptWords: stays.length ? recordsWords(stays) : null };
  }
  return { records, kept: null };
}
/* The kinds of stored record, in the order they are named. kosmos#11047: a Codex agent's private Codex home
   (codexruntime) is one: the supervisor reuses it for the next agent given the name, so it is left over exactly as the
   settings are. Its two singular nouns take "is"; "its settings" takes "are". */
const RECORD_KINDS = ['its settings', 'its picture', 'its Codex history'];
const SINGULAR_RECORDS = new Set(['its picture', 'its Codex history']);
const isRecordKind = (x) => RECORD_KINDS.includes(x);
/* The words for what is stored, and whether they take a plural verb: "its settings" (plural), "its picture",
   "its settings and picture", "its settings, picture and Codex history". */
function recordsWords(records) {
  const kinds = RECORD_KINDS.filter((w) => records.some((r) => r.what === w));
  const nouns = kinds.map((k) => k.replace(/^its /, ''));
  const words = 'its ' + (nouns.length > 1 ? nouns.slice(0, -1).join(', ') + ' and ' + nouns[nouns.length - 1] : nouns[0] || 'picture');
  return { words, plural: kinds.length > 1 || !SINGULAR_RECORDS.has(kinds[0] || 'its picture'), cap: words.charAt(0).toUpperCase() + words.slice(1) };
}

/* kosmos#8477: what the confirmation dialog promised, as one short string the page sends back with its DELETE, so del()
   can refuse when the fresh plan would do something else. Only what decides WHAT HAPPENS goes in: the startup job alone or
   the full delete, which folder, which startup job, the Recycle Bin (or Trash) or for good, which settings and picture and
   where they go, whether the community account is retired, and whether unsent community posts are marked never to send
   (the loses list names them exactly when there are any, and requestRetire marks them whether or not an account goes).
   Never the words: "last changed 3 minutes ago" ages while the dialog is open, and a refusal for that would be a false
   "this changed". Not whether the name is typed either (review 1): a disk coming back can drop that on an identical act,
   and the other way round, a name newly asked for, is refused by del()'s typed-name check before anything is touched.
   Built from the plan object itself (plus the two facts the object does not carry), so the GET and the re-plan cannot
   derive it two ways. */
const CONFIRM_FINGERPRINT_VERSION = '4';   // 2: unsent posts in, the typed name out (review 1); 3: the folder's git and capped (review 2); 4: its size, going for good (review 4)
/* review 4: a folder deleted FOR GOOD is confirmed at the size the dialog stated ("Its folder: 3 files, 12 KB"). The
   fingerprint holds that size coarsely, one step per factor of ten in the file count and in the bytes, so a folder grown
   materially since the dialog (3 files to thousands) is refused and an ordinary small write is not. A write that crosses
   a power of ten (9 files to 10) is refused too: that is the price of a coarse bucket, and the refusal touches nothing.
   The step is floor(log10(n)), with none (0) a step of its own below 1-9: 0 | 1-9 | 10-99 | 100-999 ...
   So a folder going for good may grow up to tenfold (3 files to 9, 12 KB to 99 KB) without a refusal; the name is typed
   there, and that is the margin accepted. Not for the Recycle Bin, where the files can be got back whatever their size. */
function sizeStep(n) { const v = Math.max(0, Number(n) || 0); return v < 1 ? -1 : Math.floor(Math.log10(v)); }
const CONFIRM_FINGERPRINT_HEX_CHARS = 16;   // 64 bits: a short value for the page to carry, far past any chance collision between two plans of one name
function confirmFingerprint(p, { retiresCommunity, marksUnsent }) {
  const promised = {
    kind: p.taskOnly ? 'startup-job-only' : 'full',
    folder: (p.folder && p.folder.path) || null,
    /* review 2: what the dialog says about the folder's contents that does not age: "including a git repository" and
       "more than N files". Not the exact count or size (they are what a write to the folder changes; only a coarse step of
       them, and only going for good, below), nor "last changed". */
    folderGit: Boolean(p.folder && p.folder.git),
    folderCapped: Boolean(p.folder && p.folder.capped),
    folderSizeForGood: p.folder && !p.toTrash ? { files: sizeStep(p.folder.files), bytes: sizeStep(p.folder.bytes) } : null,
    job: (p.job && p.job.label) || null,
    toTrash: Boolean(p.toTrash),
    records: ((p.records && p.records.files) || []).map((r) => r.file).sort(),
    recordsToTrash: Boolean(p.records && p.records.trash),
    retiresCommunity: Boolean(retiresCommunity),
    marksUnsent: Boolean(marksUnsent),
  };
  const hash = require('node:crypto').createHash('sha256').update(JSON.stringify(promised)).digest('hex');
  return CONFIRM_FINGERPRINT_VERSION + '.' + hash.slice(0, CONFIRM_FINGERPRINT_HEX_CHARS);
}
/* review 4: the fresh plan's community read threw, so its answer was the safe guess, and the difference may be only that. */
const COULD_NOT_READ_BECAUSE = 'Kosmos could not read part of what is left of this agent just now, so nothing was deleted. Look at what it says now before deleting.';
/* review 5: true in every case. The plan can differ with nothing changed on disk (a drive probe that timed out for the
   dialog said "for good", the delete's own probe answered), so the sentence speaks of what Kosmos would do, not of the files. */
const CHANGED_SINCE_SHOWN_BECAUSE = 'What Kosmos would do here is different now, so nothing was deleted. Look at what it says now before deleting.';
// review 7: "perhaps", because a request with no fingerprint can come from something other than an old page too.
const UNCONFIRMED_FULL_DELETE_BECAUSE = 'Kosmos was not told what you agreed to delete, perhaps because this page is from before an update, so nothing was deleted. Reload the page and look again before deleting.';

/* Moves the plan's records where the plan said: the Trash when p.records.trash, else deleted for good. One step per
   kind (settings, picture), failed if any file of it would not go. A dead writer's temps beside the picture
   (store.removeAvatar) are deleted after: they are copies a save never finished. */
function* moveRecords(p, platform) {
  const steps = [];
  if (p.records.kept) steps.push({ step: 'its settings and picture', ok: true, because: `kept: ${p.records.kept}` });
  const failed = new Map();
  const moved = new Set();
  for (const r of p.records.files) {
    try {
      if (p.records.trash && platform === 'win32') {
        // kosmos#7820: the Recycle Bin, as the folder; a record it did not keep is reported like the folder.
        // kosmos#7835: handed to whoever drives the delete, as the folder's move is.
        const got = yield { recycle: r.file };
        const where = got && got.where;
        if (where === 'gone') steps.binMissed = [...(steps.binMissed || []), r.what];
        else if (where === 'unverified') steps.binUnsure = [...(steps.binUnsure || []), r.what];
        if (got && got.note) steps.notes = { ...(steps.notes || {}), [r.what]: got.note };
      } else if (p.records.trash) {
        fs.mkdirSync(TRASH(platform), { recursive: true });
        const to = trashName(r.file, platform, r.dir ? 'Codex history' : null);
        fs.renameSync(r.file, to);
        if (platform === 'linux') { try { writeTrashInfo(r.file, to); } catch { /* moved; only the put-back record is missing */ } }
      } else {
        fs.rmSync(r.file, { force: true, recursive: Boolean(r.dir) });   // kosmos#11047: a Codex home is a folder
      }
      if (fs.existsSync(r.file)) throw new Error('still there');
      moved.add(r.what);
    } catch (err) {
      if (!failed.has(r.what)) failed.set(r.what, String((err && err.message) || err));
    }
  }
  for (const what of RECORD_KINDS) {
    if (failed.has(what)) steps.push({ step: what, ok: false, because: failed.get(what) });
    else if (moved.has(what)) steps.push({ step: what, ok: true, ...(steps.notes && steps.notes[what] ? { note: steps.notes[what] } : {}) });
  }
  if (moved.has('its picture') && !failed.has('its picture')) { try { require('./store').removeAvatar(p.name); } catch { /* the picture itself is gone */ } }
  return steps;
}

/* kosmos#11047: `label` follows the name ("ava Codex history"), so two things of one agent with the same base name (its
   folder and its Codex home are both "ava") are told apart in the Trash; and a name already there is never moved onto
   (a rename onto a folder fails, onto a file replaces it): " 2", " 3" and so on are added until one is free. */
function trashName(p, platform, label) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const base = `${path.basename(p)}${label ? ' ' + label : ''} (Kosmos ${stamp})`;
  for (let n = 1; ; n += 1) {
    const at = path.join(TRASH(platform), n === 1 ? base : `${base} ${n}`);
    try { fs.lstatSync(at); } catch (e) { if (e && e.code === 'ENOENT') return at; throw e; }
  }
}

/* #5445: a Linux file manager lists a trashed item, and can put it back, only with its .trashinfo beside it in
   Trash/info (the freedesktop Trash spec): where it came from and when. Not written for a test's own Trash folder. */
function writeTrashInfo(from, to) {
  if (process.env.AGENT_WORKFORCE_TRASH) return;
  const info = path.join(linuxTrashRoot(), 'info');
  fs.mkdirSync(info, { recursive: true });
  const when = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const date = `${when.getFullYear()}-${pad(when.getMonth() + 1)}-${pad(when.getDate())}T${pad(when.getHours())}:${pad(when.getMinutes())}:${pad(when.getSeconds())}`;
  const enc = path.resolve(from).split('/').map(encodeURIComponent).join('/');
  fs.writeFileSync(path.join(info, path.basename(to) + '.trashinfo'), `[Trash Info]\nPath=${enc}\nDeletionDate=${date}\n`);
}

/** The act. Re-plans first, so nothing is deleted that the plan would not
    have offered a moment ago. `typed` must match when the plan asks for it. */
function* delSteps(name, opts) {
  /* #6173: asked again here, not only through the re-plan below: the person sees the plan and confirms it in a separate
     request, and a move can start in between. */
  const held = remove.moveRefusal(realCaseName(create.cleanName(name), (opts && opts.platform) || process.platform));
  if (held) return { outcome: OUTCOME.REFUSED, because: held.because };
  /* The re-plan must ask the SAME platform the caller planned against, or a
     test (and a Mac driving the win32 arm) plans one act and performs another. */
  // kosmos#7835: and the drives delAsync warmed, whose answers this re-plan reads whatever their age.
  // kosmos#8640: and the folder listing delAsync read off the board's thread, when it handed one in.
  const handedFolders = opts && Object.prototype.hasOwnProperty.call(opts, 'folders');
  const p = plan(name, opts && (opts.platform || opts.pinned || handedFolders)
    ? { ...(opts.platform ? { platform: opts.platform } : {}), ...(opts.pinned ? { pinned: opts.pinned } : {}),
      ...(handedFolders ? { folders: opts.folders } : {}) } : undefined);
  if (!p.ok) return { outcome: OUTCOME.REFUSED, because: p.because };
  /* kosmos#9549: a sandboxed board deletes nothing of an agent whose startup job it did not create, and says so, before
     anything is touched (the folder move, the record read from the task, the job itself). Not sandboxed: null, no read. */
  if (((opts && opts.platform) || process.platform) === 'win32' && p.job) {
    const sbx = require('./win32job').sandboxRefusal(p.name);
    if (sbx) return { outcome: OUTCOME.REFUSED, because: `${sbx.because}. Nothing was deleted.`, refusedBy: 'sandbox' };
  }
  /* kosmos#8477: the person confirmed the plan the dialog showed, and this one is made again now. Between the two a
     folder can come back (a task-only removal would become the full delete, folder to the Recycle Bin with nothing to
     type), a drive can stop taking the Recycle Bin, settings can appear. So the delete runs only when this plan promises
     what that one did; otherwise nothing is touched and the fresh plan travels back for the page to show.
     A string `confirmed` (the board's route passes what the request carried): checked. Anything else, null or left out
     (a page from before this change, another caller, a caller that forgot it) is never let through to the full delete,
     which retires the community account and standing whatever the Trash keeps; the startup job alone can still go, since
     Start at login undoes it. Review 7: fails closed, so only a caller that says so by name (`unchecked: true`, which
     only tests that planned in the same tick pass today) skips the check. */
  if (!(opts && opts.unchecked === true)) {
    const sent = opts && typeof opts.confirmed === 'string' ? opts.confirmed : null;
    if (sent === null ? !p.taskOnly : sent !== p.confirm) {
      /* `changed` (all three) tells the page to show the plan sent back. review 10: `unconfirmed` marks only the one
         that says nothing about the agent (no fingerprint sent), so a script can tell it from a plan that really changed
         or a read that failed, which are refusals. */
      return { outcome: OUTCOME.REFUSED, because: sent === null ? UNCONFIRMED_FULL_DELETE_BECAUSE : p.readFailed ? COULD_NOT_READ_BECAUSE : CHANGED_SINCE_SHOWN_BECAUSE, changed: true, ...(sent === null ? { unconfirmed: true } : {}), plan: p };
    }
  }
  const platform = (opts && opts.platform) || process.platform;
  /* kosmos#8475: a Windows task with no folder: the Scheduled Task and nothing else. Before the community standing reset
     below, which cannot be undone, and with no token revoke, no history cleared, no settings moved, no removal forgotten
     and no community account retired: if the folder was only moved, Start at login brings the agent back with its
     settings, picture, tokens and history (on the account and model its profile recorded, where it can: kosmos#8478,
     see startsAgainWords). Its profile, and so that record, is one of the things that stays.
     Nothing is typed, except where its recorded folder is out of sight (review 4): then the name, checked here before
     anything is touched, with the plan travelling back as the general refusal below does. */
  if (p.taskOnly) {
    if (p.typeToConfirm && String((opts && opts.typed) || '').trim() !== p.typeToConfirm) {
      return { outcome: OUTCOME.REFUSED, because: `type ${p.typeToConfirm} to confirm; nothing was deleted`, plan: p };
    }
    /* kosmos#8478: an agent whose task was last written before its profile recorded one gets the record now, read from
       the task, so Start at login puts back its account folder and model. Never a gate: a read or write that fails
       leaves the delete as it was, and the words below, read after, say only what was recorded. */
    try { create.recordWin32TaskFromTask(p.name); } catch { /* the delete goes ahead */ }
    let out;
    try { out = require('./win32job').remove(p.name); }
    catch (err) { out = { ok: false, because: String((err && err.message) || err) }; }
    if (!(out && out.ok)) {
      return {
        outcome: OUTCOME.REFUSED,
        because: `Task Scheduler would not remove ${p.shown}'s startup job. Nothing was changed; try again in a moment, and if it keeps failing, open Task Scheduler, find ${String(p.job.label).split('\\').pop()} in the ${String(p.job.label).split('\\')[0]} folder of the Task Scheduler Library, delete it, then try again here.`,
        steps: [{ step: 'its startup job', ok: false, because: (out && out.because) || 'no reason given' }],
      };
    }
    let removedNow = false;
    try { removedNow = remove.isRemoved(p.name) === true; } catch { removedNow = false; }   // as plan() reads it
    let stored = null;
    try { stored = namedRecords(p.name, null, undefined, platform).records; } catch { stored = null; }   // null: not named, never guessed
    /* review 5, review 7: the outcome has no lead sentence, so where the plan led with "cannot reach" the way back names
       the disk ('disk'); a path holding something that is not a folder is "in place of what is there now"; otherwise a
       plain moved folder. */
    let backLead = null;
    try {
      const o = outOfSightWords(p.name, p.shown);
      backLead = o && o.lead === 'occupied' ? 'occupied' : o && o.lead === 'unreachable' ? 'disk' : null;
    } catch { backLead = null; }
    const words = taskOnlyWords(p.name, p.shown, removedNow, platform, stored, backLead);
    return {
      outcome: OUTCOME.DELETED,
      taskOnly: true,
      toTrash: false,
      shown: p.shown,
      said: `${p.shown}'s startup job is removed, so nothing starts it when you log in. ${words.back}${words.stay ? ' ' + words.stay : ''}`,
      steps: [{ step: 'its startup job', ok: true }],
    };
  }
  if (p.typeToConfirm && String((opts && opts.typed) || '').trim() !== p.typeToConfirm) {
    /* kosmos#7820: the plan travels with this refusal. On Windows the Recycle Bin answer can change between the plan
       the person read and this one (a minute-old drive answer, a probe that now times out), and a dialog that showed
       no name to type has nowhere to type it; the page repaints from this plan instead of leaving them stuck. */
    return { outcome: OUTCOME.REFUSED, because: `type ${p.typeToConfirm} to confirm; nothing was deleted`, plan: p };
  }
  const steps = [];
  /* #5000: the name's community moderation standing, FIRST. The board keys trust by the agent's name, so without
     this a new agent under the freed name would start with the deleted agent's standing. It goes before anything
     is moved because it is the one step a retry could never reach afterwards: once the folder and the job
     are gone and nothing is stored under the name, plan() finds nothing left and refuses. Resetting a leftover's standing early costs nothing (it is not
     running, and a standing only drops). If it fails, nothing has been touched yet, so the delete is refused
     whole and can simply be tried again. The folder's own name is reset too when the case differs from the one
     asked for (a Mac's disk does not tell Miles from miles; the board's trust key does). */
  try {
    const cs = require('./communitystore');
    const names = new Set([p.name]);
    if (p.folder && p.folder.path) { try { names.add(path.basename(fs.realpathSync.native(p.folder.path))); } catch { /* the asked-for name is reset above */ } }
    for (const n of names) cs.forgetTrust(n);
    steps.push({ step: 'its community standing', ok: true });
  } catch (err) {
    return {
      outcome: OUTCOME.REFUSED,
      because: 'we could not reset its standing in the community, so nothing was deleted.',
      steps: [{ step: 'its community standing', ok: false, because: String((err && err.message) || err) }],
    };
  }
  const gone = [];
  const stuck = [];
  /* kosmos#7820: what did not land in the Recycle Bin (gone and not found there) or could not be checked, by name, so the
     sentence names the folder's files or the settings and picture, whichever it was. */
  const missed = [];
  const unsure = [];
  /* kosmos#7835: a generator, so the Windows move is handed to whoever drives the delete (del in place, delAsync
     without holding the board); every other step runs here, in order, either way. */
  const move = function* (from, what) {
    let note = '';
    try {
      if (p.toTrash && platform === 'win32') {
        const got = yield { recycle: from };
        const where = got && got.where;
        if (got && got.note) note = got.note;
        if (where === 'gone') missed.push('its files');
        else if (where === 'unverified') unsure.push('its files');
      } else if (p.toTrash) {
        fs.mkdirSync(TRASH(platform), { recursive: true });
        const to = trashName(from, platform);
        fs.renameSync(from, to);
        if (platform === 'linux') { try { writeTrashInfo(from, to); } catch { /* moved; only the put-back record is missing */ } }
      } else {
        fs.rmSync(from, { recursive: true, force: true });
      }
      if (fs.existsSync(from)) throw new Error('still there');
      gone.push(what);
      steps.push({ step: what, ok: true, ...(note ? { note } : {}) });
    } catch (err) {
      stuck.push(what);
      steps.push({ step: what, ok: false, because: String(err && err.message || err) });
    }
  };
  if (p.job && p.job.task) {
    /* 🛑 THE WINDOWS JOB IS A REGISTRATION, NOT A FILE, so there is nothing to
       move: it is deleted from Task Scheduler or it is still there. `remove`
       ends the task and is idempotent about one that was never registered, and
       it reports rather than throws -- so a failure lands in `stuck` and the
       outcome is PARTIAL, exactly as an unmovable file would. It must NOT be
       silently skipped: this whole function ends by saying "The name is free",
       and a name is not free while something still starts an agent under it. */
    const what = 'its startup job';
    let out;
    try { out = require('./win32job').remove(p.name); }
    catch (err) { out = { ok: false, because: String((err && err.message) || err) }; }
    if (out && out.ok) { gone.push(what); steps.push({ step: what, ok: true }); }
    else { stuck.push(what); steps.push({ step: what, ok: false, because: (out && out.because) || 'no reason given' }); }
  } else if (p.job && p.job.unit) {
    const what = 'its startup job';
    let out;
    try {
      // { ok } only when the unit file is gone (#4918 review 1); through this module's run() seam (review 7).
      const lj = require('./linuxjob');
      lj.ensureRuntimeDir();
      out = lj.runWith((file, args) => run(file, args), () => lj.remove(p.name));
    } catch (err) {
      out = { ok: false, because: String((err && err.message) || err) };
    }
    if (out && out.ok) { gone.push(what); steps.push({ step: what, ok: true }); }
    else { stuck.push(what); steps.push({ step: what, ok: false, because: (out && out.because) || 'no reason given' }); }
  } else if (p.job) {
    /* Stop the job first, so launchd does not hold a job whose file has
       gone. Best effort: a job that was never loaded answers "not found",
       which is the state we want. */
    run('launchctl', ['bootout', `gui/${process.getuid ? process.getuid() : 501}/${p.job.label}`]);
    yield* move(p.job.path, 'its auto-start file');
  }
  /* #4918 review 31: a startup job systemd would not remove (the user bus unreachable) keeps the folder when the folder
     would be deleted for good: losing the files while the unit stays is the worst of both. Into the Trash it can go. */
  /* review 32: kept whether or not there is a Trash: the folder is what shows the leftover on the board, and moving it
     while the unit still holds the name would leave nothing to look at. */
  // review 40: with or without a folder; a unit systemd still holds keeps every record, as review 35 decided.
  /* kosmos#8471: a Windows Scheduled Task too (review 33 kept this to Linux units). With the task still registered and
     the folder in the Recycle Bin, the settings kept and the removal forgotten, nothing on the board showed the agent,
     so its delete could never be tried again from the screen. Kept whole instead, the agent stays where it was seen. */
  const taskStuck = Boolean(p.job && (p.job.unit || p.job.task) && stuck.includes('its startup job'));
  if (taskStuck) {
    if (p.folder) {
      stuck.push('its folder');
      steps.push({ step: 'its folder', ok: false, because: 'kept, because its startup job could not be removed' });
    }
    /* review 35: stop here. Nothing was deleted, so the removal record, the tokens and the crash history stay: dropping
       them would bring the agent back as an ordinary one with dead tokens and nothing on screen to retry from. */
    return {
      outcome: OUTCOME.REFUSED,
      // review 37: the community standing reset (#5000) has already run and cannot be undone, so the sentence says so.
      because: (p.job.task
        // kosmos#8471: the same sentence in Windows words; Task Scheduler is where a person would look for the task.
        /* kosmos#8471: a refusal can last (a task another account registered says "Access is denied" every time), so
           the sentence also names the task, the thing a person can delete in Task Scheduler themselves, by the folder
           and name Task Scheduler shows (Kosmos, then agent-<name>), not as one path. */
        ? `Task Scheduler would not remove ${p.shown}'s startup job${p.folder ? ', so its folder was kept too' : ''}. The name stays taken; try again in a moment, and if it keeps failing, open Task Scheduler, find ${String(p.job.label).split('\\').pop()} in the ${String(p.job.label).split('\\')[0]} folder of the Task Scheduler Library, delete it, then try again here.`
        : `systemd would not remove ${p.shown}'s startup job${p.folder ? ', so its folder was kept too' : ''}. The name stays taken; try again once this computer's user services are reachable.`)
        + ' Its standing in the community was reset, so if it comes back it starts at the beginning.',
      steps,
    };
  } else if (p.folder) yield* move(p.folder.path, 'its folder');
  /* The removed-list record, if any, is what keeps a name hidden on the
     board; with the files gone it has nothing to point at. Forgotten after the records below, and only once they went
     (kosmos#7825): the removed list's row is how a person reaches "Delete what is left" again, so settings that would not
     move keep it. */
  const forgetRemoval = () => { try { remove.forget(p.name); } catch { /* the record is inert without files */ } };
  /* #1131. NOT best-effort, unlike `forgetRemoval` above: a removal record with no
     files is inert, but a TOKEN with no files is a live credential for a name
     we are about to advertise as free. A failure here belongs in `stuck`, so
     the outcome is PARTIAL and says so, rather than DELETED with a sentence
     promising the name is free.
     ⚠️ An agent that never had a token is the COMMON case and is not a
     failure: `revoke` answers ENOENT with `ok: true`, so this stays quiet for
     every agent that never spoke. */
  let tokens;
  try { require('./disruption').clear(p.name); } catch { /* #4006: best-effort, with the tokens below */ }
  try { require('./crashloop').forget(p.name); } catch { /* #5154: its runs go with it */ }
  try { require('./heldclaude').dropFollow(p.name); } catch { /* kosmos#10781: and its choice of Claude Code */ }
  try { require('./observed').forgetAgent(p.name); } catch { /* #5959 slice 2: nor the old name's last-seen time */ }
  try { require('./stuckterminal').forget(p.name); } catch { /* #5154 slice C: its stuck-terminal anchor goes too */ }
  try { require('./toolloop').forget(p.name); } catch { /* #6071: nor a run of repeated tool failures */ }
  try { require('./ownbounds').forget(p.name); } catch { /* #5154 slice B: its own-bound give-up episodes go too */ }
  try { require('./instructionreread').forget(p.name); } catch { /* kosmos#7149: its copy of what it last read, and its changes file */ }
  try { require('./liveness').forget(p.name); } catch { /* #5957 slice 3: and its last report */ }
  /* kosmos#11392: and its self-reports. Left behind, a new agent under this name reads the old one's last report as its
     own card state: an automatic "not signed in" from a Windows Grok agent held every message to the new one for good. */
  /* A file that would not go (antivirus or the indexer holding it, or a folder in its place) is said in the log, as the
     kept messages below are. Create clears it again before a new agent takes the name, which also covers a line the
     dying agent's own hook appends after this (an append re-creates the file): keep that backstop in create.js. */
  try {
    if (require('./selfreport').forget(p.name) === false) console.error('delete-leftover: could not clear the self-reports for ' + p.name);
  } catch (e) { console.error('delete-leftover: could not clear the self-reports for ' + p.name + ': ' + ((e && e.message) || e)); }
  /* kosmos#5948: and any messages a Windows Gemini or Grok agent kept while it was signed out or out of usage, so a new
     agent made later under this name never gets them as its first turn (a removal keeps them, for a Restore). */
  try {
    const f = require('./win32codexsup').forgetKept(p.name);
    if (f && f.ok === false) console.error('delete-leftover: could not forget kept messages for ' + p.name + ': ' + f.because);
  } catch (e) { console.error('delete-leftover: could not forget kept messages for ' + p.name + ': ' + ((e && e.message) || e)); }
  try { tokens = sendertoken.revoke(p.name); } catch (err) {
    tokens = { ok: false, because: String((err && err.message) || err) };
  }
  if (tokens && tokens.ok === true) {
    steps.push({ step: 'its sender tokens', ok: true });
  } else {
    stuck.push('its sender tokens');
    steps.push({ step: 'its sender tokens', ok: false, because: (tokens && tokens.because) || 'no reason given' });
  }
  /* #7819: its settings and picture, LAST of the files: the folder is found through the profile (create.workerDir
     reads its `dir`), and an agent whose job could not be removed must keep them. Only once the folder and the job are
     gone. NOT best-effort: left behind they make a new agent under the name the old one (writeProfile keeps a stored
     `id`, #170, and every field a create does not write; the picture is the old one's). */
  if (!stuck.some((s) => s !== 'its sender tokens')) {
    const recStepsOut = yield* moveRecords(p, platform);
    for (const x of recStepsOut.binMissed || []) if (!missed.includes(x)) missed.push(x);   // kosmos#7820
    for (const x of recStepsOut.binUnsure || []) if (!unsure.includes(x)) unsure.push(x);
    for (const st of recStepsOut) {
      steps.push(st);
      if (st.ok) { if (!st.because) gone.push(st.step); } else stuck.push(st.step);
    }
  }
  if (!stuck.some(isRecordKind)) forgetRemoval();
  /* #4994: the name's community account. NOT best-effort, for the same reason as the tokens above: a new agent
     under the freed name would otherwise post as the old one, with its public posts and profile. The account is
     retired, not dropped (communitysend.requestRetire says why); this only records the request, which is applied
     before the community sender next acts. Only once the folder and the job are gone: retiring cannot be undone,
     and while either is left the agent can still start. A stuck token alone does not hold it back, because a retry
     is refused once the folder and job are gone, so this is the only chance to retire it. Stuck settings or a picture
     hold it back only when they were all that was left (kosmos#7825): plan() offers those again, so a retry reaches it,
     and retiring while nothing was deleted would be the one step of a REFUSED delete that cannot be undone. */
  const recordsOnlyPlan = !p.folder && !p.job;
  if (!stuck.some((s) => s !== 'its sender tokens' && (recordsOnlyPlan || !isRecordKind(s)))) {
    try {
      require('./communitysend').requestRetire(p.name);
      steps.push({ step: 'its community account', ok: true });
    } catch (err) {
      stuck.push('its community account');
      steps.push({ step: 'its community account', ok: false, because: String((err && err.message) || err) });
    }
  }
  /* kosmos#7820: what a Recycle Bin move that did not land there means, said on the partial path as on the full one.
     "Could not find" rather than "deleted for good": the search matches the Recycle Bin's name for the item, which
     Kosmos has not measured against every Windows setting. */
  const binMissed = missed.length > 0;
  const binUnsure = unsure.length > 0;
  const plural = (xs) => xs.length > 1 || !SINGULAR_RECORDS.has(xs[0]);   // its files, its settings: plural nouns
  const binNote = [
    binMissed ? `Kosmos could not find ${missed.join(' and ')} in the Recycle Bin afterwards, so Windows may have deleted ${plural(missed) ? 'them' : 'it'} for good.` : '',
    binUnsure ? `Kosmos could not check that Windows put ${unsure.join(' and ')} in the Recycle Bin, so look there before you empty it.` : '',
  ].filter(Boolean).join(' ');
  if (stuck.length) {
    /* #7819: a record that would not move is still a leftover; since kosmos#7825 plan() offers it alone, so the sentence
       says what it means and that deleting again clears it. */
    const left = stuck.filter(isRecordKind);
    const lw = recordsWords(left.map((what) => ({ what })));
    /* The retry is promised only where a person can reach it (review 3): the removed list's row, kept above. An agent
       deleted from its own page that was never removed has no row, and with its folder gone no page either. */
    let door = false;
    try { door = left.length > 0 && remove.isRemoved(p.name); } catch { door = false; }
    const tail = left.length ? ` ${lw.cap} ${lw.plural ? 'are' : 'is'} still on this computer, so a new agent with this name would start with ${lw.plural ? 'them' : 'it'}.${door ? ` Deleting what is left again from the removed agents list clears ${lw.plural ? 'them' : 'it'}.` : ''}` : '';
    // The verb for what could not go: a record follows the records' own mode, which can differ from the folder's.
    const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
    const verbFor = (x) => (x === 'its startup job' ? 'remove' : x === 'its sender tokens' ? 'revoke' : isRecordKind(x) ? (p.records.trash ? 'move' : 'delete') : (p.toTrash ? 'move' : 'delete'));
    return {
      outcome: gone.length ? OUTCOME.PARTIAL : OUTCOME.REFUSED,
      /* #4994: the community account is retired, not moved or deleted, and only once everything else is gone, so a
         failure there is its own sentence: the old account still answers to the name. #5000's standing reset has
         already run by here (it is unconditional and early-returns on failure), so the all-stuck tail says so. */
      because: ((stuck.length === 1 && stuck[0] === 'its community account' && gone.length)
        ? `${gone.join(' and ')} ${gone.length === 1 && gone[0] !== 'its settings' ? 'is' : 'are'} gone, but we could not retire its community account yet. Making a new agent with this name retires it first, or refuses.`
        : (stuck.some((x) => x !== 'its community account')
          // kosmos#7820: each item's own verb; a startup job is removed, never moved, whatever happens to the folder.
          ? `we could not ${stuck.filter((x) => x !== 'its community account').map((x) => verbFor(x) + ' ' + x).join(' or ')}`
            + (stuck.includes('its community account') ? ', or retire its community account yet' : '')
          : 'we could not retire its community account yet. Making a new agent with this name retires it first, or refuses')
          + '. ' + (gone.length ? `${cap(gone.join(' and '))} ${gone.length === 1 && gone[0] !== 'its settings' ? 'is' : 'are'} gone.` : `${recordsOnlyPlan ? `Nothing was ${p.records.trash ? 'moved' : 'deleted'}` : `None of its files were ${p.toTrash ? 'moved' : 'deleted'}`}. Its standing in the community was reset, so a new agent with this name starts at the beginning.`)
          // kosmos#7820: a Recycle Bin move that stopped partway leaves some files there.
          + (platform === 'win32' && p.toTrash && stuck.includes('its folder') ? ' Some of its files may already be in the Recycle Bin.' : '')) + tail
        + (binNote ? ' ' + binNote : ''),
      steps,
    };
  }
  return {
    outcome: OUTCOME.DELETED,
    toTrash: p.toTrash && !binMissed && !binUnsure,
    shown: p.shown,
    /* The sentence has to match what was actually removed: a Windows leftover
       can be a startup job and NOTHING else, and "their files are deleted" about
       an agent that had none is a false sentence in the one line that reports
       the act. */
    said: (!p.folder && !p.job   // kosmos#7825: only stored records were left
      // kosmos#7820: a record the Recycle Bin did not keep, or that could not be checked, is said as such.
      ? (() => { const w = recordsWords(p.records.files); const n = w.words.replace(/^its /, ''); return binNote ? `${p.shown}'s ${n} ${w.plural ? 'are' : 'is'} gone. ${binNote} The name is free.` : `${p.shown}'s ${n} ${w.plural ? 'are' : 'is'} ${p.records.trash ? `in ${binWords(platform)}` : 'deleted'}. The name is free.`; })()
      : !p.folder && p.job && (p.job.task || p.job.unit)   // review 32: a unit-only leftover moved nothing either
      // kosmos#11047 round 3: unless its records went to the Trash, which the plan promised, so the result says so too.
      ? (p.records && p.records.trash && p.records.files.length
        ? (() => { const w = recordsWords(p.records.files); return `Nothing starts ${p.shown} any more, and ${w.words} ${w.plural ? 'are' : 'is'} in ${binWords(platform)}. The name is free.`; })()
        : `Nothing starts ${p.shown} any more. The name is free.`)
      : p.toTrash && (binMissed || binUnsure)
        // The folder's own files are said to be in the Recycle Bin when only a record was not.
        ? `${p.shown}'s files ${missed.includes('its files') || unsure.includes('its files') ? 'are gone from its folder' : `are in ${binWords(platform)}`}. ${binNote} The name is free.`
      : p.toTrash
        ? `${p.shown}'s files are in ${binWords(platform)}. The name is free.`
        : `${p.shown}'s files are deleted. The name is free.`)
      // #7819: settings kept because another agent may own them are said, so "free" is not read as "fresh".
      + (p.records && p.records.kept ? ` ${p.records.keptWords.cap} stay${p.records.keptWords.plural ? '' : 's'} (${p.records.kept}), so a new agent with this name shares ${p.records.keptWords.plural ? 'them' : 'it'}.` : ''),
    steps,
  };
}

/* kosmos#7825 PR 2: the names whose only remains are stored settings, for the removed list, which is the one screen
   that lists agents with no card. A profile with no folder, a job KNOWN to be absent (survey's null, "could not look",
   is left out: hiding a real leftover beats offering a wrong one), not on the removed list (those rows are drawn
   already), and no world start waiting under the stored name. Built on register.survey, the reader Repair and the
   board's offline rows use, so "no folder, no job" means one thing everywhere. Not filtered by the recorded-folder rule:
   that look can block on a share that is gone, and this is polled; the click asks plan(), which refuses with the true
   sentence. Two cheap exclusions instead (review 1): a running agent (its folder can go while it runs), and a profile
   recording a folder outside the workers folder (read from the profile, never looked at, so a share that is gone
   cannot block the poll; such a folder may only be out of sight). `opts.survey` is a survey the caller already took
   (the board's 5 s poll takes one), so the list does not read every job twice.
   { ok, names: [{ name, shownAs, startsAtLogin? }] }; ok false lists none. startsAtLogin: kosmos#8475, below. */
function settingsLeftovers(opts) {
  const s = (opts && opts.survey) || require('./register').survey(opts);
  if (!s || !s.ok) return { ok: false, names: [] };
  const platform = (opts && opts.platform) || process.platform;
  const caseBlind = platform === 'darwin' || platform === 'win32';
  const fold = (n) => (caseBlind ? String(n).toLowerCase() : String(n));
  let running;
  // kosmos#8644 item 3: a session's name or a pane's claim, as plan() reads them, so the list never names an agent that
  // is running under another session name (its delete refused).
  let look = null;   // kosmos#11047: one pane read, handed to runningNames and to each Codex home's namedRecords below
  try { look = status.paneLook(); running = new Set(runningNames(look).map(fold)); } catch { return { ok: false, names: [] }; }
  /* Both spellings of the workers folder (review 3: /var is /private/var on a Mac); the workers folder exists, so
     resolving it cannot block on a share that is gone. The recorded folder itself is never looked at. One rule with the
     task-only delete's words (kosmos#8475): recordedOutsideWorkers. */
  const outside = (name) => recordedOutsideWorkers(name, platform);
  const pending = require('./worldstarts').pendingNames();
  if (pending === null) return { ok: false, names: [] };
  const store = require('./store');
  const keyOf = (n) => { try { return store.safeKey(n); } catch { return null; } };
  const waiting = new Set(pending.map(keyOf).filter(Boolean));
  /* kosmos#8475: on Windows, a Scheduled Task KNOWN to be still registered (job === true, never the null of a failed
     look) with no folder is listed too, marked startsAtLogin so its row does not say "only its settings". No other
     screen shows it (the Windows roster lists only live sessions; the restart notice needs a folder), so without this
     row only Task Scheduler could remove it. Safe although a moved folder reads the same as a deleted one (#8471): its
     delete removes the task alone (plan's taskOnly), so a wrong guess costs one Start at login. Not filtered by the
     recorded-folder rule (outside) either, for the same reason: a folder on a disk that is not connected loses nothing
     but its task. Left out while the workers folder itself is missing or leads nowhere: then every agent reads like
     this, and plan() refuses those clicks. macOS and Linux are unchanged. */
  const winTasks = platform === 'win32' && workersFolderThere();
  /* review 6: plan()'s own folder test (lstat), not the survey's fs.existsSync, which answers false for a junction that
     leads nowhere. plan() sees that junction and refuses, so a row listed from existsSync would be one whose click always
     refuses. Anything at the agent's folder path leaves the name out; a look that fails other than "not there" too. */
  const nothingAtFolder = (name) => {
    try { fs.lstatSync(create.workerDir(name)); return false; } catch (e) { return Boolean(e && (e.code === 'ENOENT' || e.code === 'ENOTDIR')); }
  };
  const taskLeft = (a) => winTasks && a.job === true && nothingAtFolder(a.name);
  const names = s.agents
    .filter((a) => a.profile === true && a.folder === false && !a.removed && !waiting.has(keyOf(a.name)) && !running.has(fold(a.name))
      && (taskLeft(a) || (a.job === false && !outside(a.name))))
    .map((a) => ({ name: a.name, shownAs: a.shownAs || a.name, ...(taskLeft(a) ? { startsAtLogin: true } : {}),
      // review 1: its delete takes a Codex home too, so its row says so (never on Windows, which has none).
      // round 4: only when the delete would take it (a home another name leads to stays, and so would the row's words).
      ...(!taskLeft(a) && (() => { try { return codexHomeOf(a.name, platform) !== null && namedRecords(a.name, null, look, platform).records.some((r) => r.what === 'its Codex history'); } catch { return false; } })() ? { codexToo: true } : {}) }));
  /* kosmos#11047: a name whose only remains are its private Codex home (a delete from before #11047 left it, and a new
     agent under the name would start with its history), marked codexOnly so its row says so. Read from the homes
     themselves (codexruntime.homes, one level), named in this world only. Left out: a name the survey knows (it has a
     profile, folder or job, so it is listed or drawn another way), anything at its folder path or its job path, a
     removed one (its own row is drawn), and one running or waiting, as above. Not on Windows, which has no such home. */
  if (platform !== 'win32') {
    const identity = require('./launchidentity');
    const world = identity.currentWorldId();
    const known = new Set([...s.agents.map((a) => fold(a.name)), ...names.map((x) => fold(x.name))]);
    const jobAt = (name) => (platform === 'linux' ? require('./linuxjob').unitPath(name) : create.plistPath(name));
    const nothingAt = (p) => { try { fs.lstatSync(p); return false; } catch (e) { return Boolean(e && (e.code === 'ENOENT' || e.code === 'ENOTDIR')); } };
    for (const home of require('./codexruntime').homes()) {
      const name = identity.nameInWorld(path.basename(home), world);
      if (!name || known.has(fold(name)) || running.has(fold(name)) || waiting.has(keyOf(name))) continue;
      let gone = false;
      /* review 1: only a row whose delete plan() would offer: a name it cannot act on, or one whose records are kept
         because another agent shares its stored name, would be a row whose Delete always refuses. */
      try {
        gone = !remove.unsafeToActOn(name) && nothingAtFolder(name) && nothingAt(jobAt(name)) && !remove.isRemoved(name)
          && namedRecords(name, null, look, platform).records.some((r) => r.what === 'its Codex history');
      } catch { gone = false; }
      if (!gone) continue;
      known.add(fold(name));
      names.push({ name, shownAs: name, codexOnly: true });
    }
  }
  return { ok: true, names };
}

/** Delete what is left of an agent, in place: a Windows move runs here and holds the caller until it ends. */
function del(name, opts) {
  const steps = delSteps(name, opts);
  let r = steps.next();
  while (!r.done) {
    let got;
    let err = null;
    try { got = recycle(r.value.recycle); } catch (e) { err = e; }
    r = err ? steps.throw(err) : steps.next(got);
  }
  return r.value;
}

/* kosmos#7835: the drive probe and the Recycle Bin moves (Windows PowerShell) held the whole board, every page, request
   and health check, while they ran: the probe up to 5 s on an agent page, a move up to 120 s behind a hidden error
   dialog. planAsync and delAsync give the same answers as plan and del with those waits off the board. Still in the
   board's own time: the plan itself (folder measure, roster), and Task Scheduler's removal of a startup job. The folder
   listing (kosmos#8640: tmux on a Mac, the process list on Windows) is read off the board's thread and handed in. */
const deleting = new Set();
/* The name a delete holds, folded as create folds a name (slugFor: "Miles Davis" and "miles-davis" are one agent), so
   any spelling of the same agent meets the hold. */
function askedKey(name) {
  try { return String(create.slugFor(name) || create.cleanName(name) || name).toLowerCase(); } catch { return String(name).toLowerCase(); }
}
/** Whether a delete of what is left under this name is running now (create and restore refuse the name meanwhile). */
function deletingName(name) { return deleting.size > 0 && name != null && deleting.has(askedKey(name)); }
/* kosmos#7835: any delete running. A board restart (an update, the restart button, a Kosmos switch) would end it partway,
   after the folder moved and before its records, so the board's restarts wait for it (server.js moveHoldsBoard). */
function deletingNow() { return deleting.size > 0; }
const DELETING_BOARD_BECAUSE = "An agent's leftover files are being deleted now, and this would restart the board in the middle of it. Try again in a minute.";
const DELETING_MOVE_BECAUSE = "An agent's leftover files are being deleted now, so no agent was moved. Try again in a minute.";
const DELETING_BECAUSE = 'a delete of what is left of this agent is running now; try again when it has finished';
/* The drive roots warmed (`roots`, for delAsync to pin), and the plan made to find the paths (`first`) with whether any
   drive still had to be asked (`probed`): when none did, `first` already read every answer the plan needs. */
async function warmFor(name, opts) {
  let first = null;
  try { first = plan(name, { ...(opts || {}), probe: false }); } catch { return { roots: [], first: null, probed: true }; }
  if (!first || first.ok !== true) return { roots: [], first: null, probed: true };
  const paths = [first.folder && first.folder.path, ...((first.records && first.records.files) || []).map((r) => r.file)].filter(Boolean);
  const probed = paths.some((p) => { const d = driveOf(p); return !!(d && d.root && !freshDrive(d.root)); });
  // Together: one after another, a failed probe's short keep could end while the next drive is still being asked.
  const roots = (await Promise.all(paths.map((p) => warmDrive(p)))).filter(Boolean);
  return { roots, first, probed };
}
/** plan, with the Windows drive probe run first without holding the board. While a delete of the name runs, its files
    are on their way out, so the plan says that rather than reading them half-moved. */
async function planAsync(name, opts) {
  const win = ((opts && opts.platform) || process.platform) === 'win32';
  if (win && deletingName(name)) return { ok: false, running: true, because: DELETING_BECAUSE };   // kosmos#7852: the page can say so
  /* kosmos#8644 item 1: the folder listing (kosmos#8640's second read: tmux on a Mac, the process list on Windows) is
     read here, off the board's thread, and handed to EVERY plan this request makes; a failure is handed in as itself,
     so plan() refuses as it would have. kosmos#8640 (Windows): read before warmFor too, whose own plan would otherwise
     read it on the board's thread (the Windows read is a PowerShell process, ~0.5 s, up to its 15 s limit), and only
     when the agent's folder is there (foldersIfNeeded) and the roster does not already show it running (#8685). */
  // The page's answer can be as old as the drive probe (up to 20 s); the delete itself reads again just before it acts
  // (delAsync), so do not make the delete reuse this read.
  /* kosmos#8685 (Windows): the roster first, read once and handed to every plan below. An agent it shows running needs
     no process listing (the plan answers "running" before it would read one), so a living agent's page no longer pays
     for one. The read is made before the listing and the probe, so the last plan here can use one about 35 s old (the
     listing's 15 s and the probe's 20 s); the delete re-plans with fresh reads before it acts (delAsync), and no handed
     read reaches that plan. */
  let look = null;
  if (win) {
    try { look = status.paneLook(); } catch { look = null; }   // unreadable: plan() reads it itself and refuses as before
  }
  const withLook = look ? { look } : {};
  let living = false;
  if (look) { try { living = !!liveIn(look, realCaseName(create.cleanName(name), 'win32'), 'win32').live; } catch { living = false; } }
  const had = living ? {} : await foldersIfNeeded(name, opts);
  const warm = win ? await warmFor(name, { ...(opts || {}), ...withLook, ...had }) : null;
  // Asked again: a delete of the name can have started while the probe ran.
  if (win && deletingName(name)) return { ok: false, running: true, because: DELETING_BECAUSE };   // kosmos#7852: the page can say so
  if (warm && warm.first && !warm.probed) return warm.first;
  return plan(name, { ...(opts || {}), ...withLook, ...had });
}
/** The folder listing, read off the board's thread: the list, or the Error the read gave (plan() refuses on it). Reads
    already running are shared (two pages opening together start one Windows read, not two); a finished one is never
    reused. `fresh` (the delete's own last read) starts its own, so it never joins one a page began before it. */
let foldersReading = null;
async function readFoldersOnce() {
  let folders;
  try { folders = await status.paneFoldersAsync(); } catch (e) { folders = e instanceof Error ? e : new Error(String(e)); }
  if (!Array.isArray(folders) && !(folders instanceof Error)) folders = new Error('the folder listing was not a list');
  return folders;
}
async function foldersOffThread(fresh = false) {
  if (fresh) return readFoldersOnce();
  if (!foldersReading) foldersReading = readFoldersOnce().finally(() => { foldersReading = null; });
  return foldersReading;
}
/** { folders } (the listing) when the agent's folder is there; else {} (plan() reads no listing for a folder that is
    not there, and should one appear before the real plan, it reads the listing itself rather than trust an unread one).
    A check of the folder only, not a plan: a second plan would read the roster a second time (kosmos#7835). The delete
    reads for a living agent too (one shared off-thread read), since only its plan decides; the page skips this for an
    agent its own roster read shows running (planAsync, #8685). The folder test is WINDOWS ONLY, the same condition as
    plan()'s: on a Mac or Linux the listing is always handed in, as before, so plan() never reads tmux on the board's
    thread (kosmos#8644 item 1). */
async function foldersIfNeeded(name, opts, fresh = false) {
  let there = true;
  const win = ((opts && opts.platform) || process.platform) === 'win32';
  if (win) {
    // The same folder plan() resolves (realCaseName, as there), so the two checks cannot disagree on the name.
    /* kosmos#8685: and under the workers root, as plan() requires before it reads a listing (a folder recorded
       elsewhere is refused there without one), so such an agent does not cost a listing nobody uses. */
    try {
      const dir = create.workerDir(realCaseName(create.cleanName(name), 'win32'));
      let under;
      try { under = insideDir(fs.realpathSync(dir), fs.realpathSync(create.WORKERS_DIR)); }
      catch { under = typeof dir === 'string' && insideDir(path.resolve(dir), path.resolve(create.WORKERS_DIR)); }
      there = fs.existsSync(dir) && under;
    } catch { there = true; }   // unsure: read
  }
  if (there) return { folders: await foldersOffThread(fresh) };
  /* Windows, no folder: a refusal is handed in, not nothing. plan() reads it only if the folder appeared in between, and
     then refuses ("try again") rather than run the 15 s process listing on the board's thread. */
  return win ? { folders: new Error('the agent\'s folder appeared while the plan was being made') } : {};
}
/** del, with the Windows drive probe and Recycle Bin moves run without holding the board. One at a time per name: a
    second delete of the same agent while one runs is refused, since its steps would interleave. */
async function delAsync(name, opts) {
  if (((opts && opts.platform) || process.platform) !== 'win32') return del(name, opts);
  const key = askedKey(name);
  if (deleting.has(key)) return { outcome: OUTCOME.REFUSED, because: DELETING_BECAUSE };
  deleting.add(key);
  try {
    // kosmos#8640 (Windows): the folder listing off the board's thread, for the warm plan; and READ AGAIN after the drive
    // probe (up to 20 s), so the re-plan that guards the delete sees the processes of the moment it runs.
    // Always read again: a warm plan refused BY the folder check re-plans into that same check, which must not read the
    // listing on the board's thread (a test holds this).
    const warm = await warmFor(name, { ...(opts || {}), ...(await foldersIfNeeded(name, opts)) });
    const steps = delSteps(name, { ...(opts || {}), pinned: warm.roots, ...(await foldersIfNeeded(name, opts, true)) });
    let r = steps.next();
    while (!r.done) {
      let got;
      let err = null;
      try { got = await recycleAsync(r.value.recycle); } catch (e) { err = e; }
      r = err ? steps.throw(err) : steps.next(got);
    }
    return r.value;
  } finally {
    deleting.delete(key);
  }
}

module.exports = { sizeStep, OUTCOME, plan, del, startsAgainWords, planAsync, delAsync, deletingName, deletingNow, DELETING_BOARD_BECAUSE, DELETING_MOVE_BECAUSE, execAsync, settingsLeftovers, setRunner, resetForTests, run, measure, TRASH, writeTrashInfo, RECYCLE_SCRIPT, DRIVE_SCRIPT, DRIVE_TIMEOUT_MS, DRIVE_WARM_TIMEOUT_MS, recycleBinCanTake, binVerdict, CHANGED_SINCE_SHOWN_BECAUSE, UNCONFIRMED_FULL_DELETE_BECAUSE, COULD_NOT_READ_BECAUSE, codexHomeOf };   // codexHomeOf: for tests (kosmos#11047)   // the scripts, the drive time limits, execAsync, recycleBinCanTake and binVerdict are exported for tests (#5445, kosmos#7820, kosmos#7835); the three kosmos#8477 refusals too
