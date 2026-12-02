'use strict';
/**
 * kosmos#5889: the environment a desktop opener (xdg-open, /usr/bin/open) is started with. The board's own
 * process.env carries the board's values (its tokens among them), and the child can be a browser that runs for a long
 * time, so it is given only what a desktop needs to open a page or a folder: home, path, language, the display and its
 * authority, the session bus and runtime folder, and the desktop's identity and config variables. The base list is
 * kosmos#5881's (engine/projects.js linuxOpenFolder, on its branch when this was written); once that lands it should
 * read this helper rather than keep its own copy.
 *
 * Beyond that base the list holds what xdg-open, or a browser it starts and that keeps it for its whole life, reads:
 * BROWSER (xdg-open tries it first), the XDG data, cache and state folders (mimeapps and .desktop files), the locale
 * (LANGUAGE and the standard LC_ names, by name, not by prefix: an LC_ prefix would also pass anything smuggled in an
 * LC_ variable over ssh), the user's name, TMPDIR, the toolkit backend hints, input method (CJK typing) and HiDPI
 * scaling, WSL's own variables (wslview), VS Code Remote's helper socket (its BROWSER script needs it), the Kerberos
 * credential cache (company single sign-on), MATE's desktop id, and the proxy variables.
 * Kept on purpose: the proxies and KRB5CCNAME are the person's own network and sign-in settings, and a company sign-in
 * page may not load without them. Weakest premise: a proxy URL can carry a user and password; it is the person's, and
 * the page needs it.
 *
 * openerEnv(env = process.env) -> a new object holding only the listed variables that are set.
 * winOpenerEnv(env = process.env) -> the same for the Windows opener (kosmos#5895): its own list, matched case-blind,
 *   one entry per name.
 * hasDesktop(env = process.env) -> true when something can show a page: a display (DISPLAY or WAYLAND_DISPLAY), WSL
 *   (WSL_DISTRO_NAME, where xdg-open hands the page to Windows), or VS Code Remote (BROWSER with VSCODE_IPC_HOOK_CLI,
 *   which forwards the page to the person's own machine). BROWSER alone does not count: on a server it is often a
 *   terminal browser, which shows nothing, does not exit, and would read as "opened". On Linux with none of these an
 *   opener cannot show anything, and waiting on it only delays "use the link".
 *   Known limit: a board run as the systemd user unit sees a display only if the session imported it into the user
 *   manager (GNOME and KDE do; a bare sway, Hyprland or i3 session may not), so such a board answers "use the link".
 *   Without a display xdg-open almost always failed there before too.
 */
const OPENER_KEYS = Object.freeze([
  'HOME', 'PATH', 'LANG', 'DISPLAY', 'WAYLAND_DISPLAY', 'XAUTHORITY', 'XDG_RUNTIME_DIR', 'DBUS_SESSION_BUS_ADDRESS',
  'XDG_CURRENT_DESKTOP', 'XDG_SESSION_TYPE', 'XDG_DATA_DIRS', 'XDG_CONFIG_HOME', 'XDG_CONFIG_DIRS',
  'DESKTOP_SESSION', 'XDG_SESSION_DESKTOP', 'KDE_FULL_SESSION', 'KDE_SESSION_VERSION', 'GNOME_DESKTOP_SESSION_ID',
  'MATE_DESKTOP_SESSION_ID',
  'BROWSER', 'XDG_DATA_HOME', 'XDG_CACHE_HOME', 'XDG_STATE_HOME', 'USER', 'LOGNAME', 'TMPDIR',
  'LANGUAGE', 'LC_ALL', 'LC_CTYPE', 'LC_NUMERIC', 'LC_TIME', 'LC_COLLATE', 'LC_MONETARY', 'LC_MESSAGES', 'LC_PAPER',
  'LC_NAME', 'LC_ADDRESS', 'LC_TELEPHONE', 'LC_MEASUREMENT', 'LC_IDENTIFICATION',
  'GDK_BACKEND', 'QT_QPA_PLATFORM', 'MOZ_ENABLE_WAYLAND',
  'XMODIFIERS', 'GTK_IM_MODULE', 'QT_IM_MODULE',
  'GDK_SCALE', 'GDK_DPI_SCALE', 'QT_SCALE_FACTOR', 'QT_AUTO_SCREEN_SCALE_FACTOR', 'XCURSOR_SIZE', 'XCURSOR_THEME',
  'WSL_DISTRO_NAME', 'WSL_INTEROP', 'VSCODE_IPC_HOOK_CLI', 'KRB5CCNAME',
  'http_proxy', 'https_proxy', 'no_proxy', 'all_proxy', 'HTTP_PROXY', 'HTTPS_PROXY', 'NO_PROXY', 'ALL_PROXY',
]);

function openerEnv(env = process.env) {
  const out = {};
  for (const k of OPENER_KEYS) if (typeof env[k] === 'string' && env[k]) out[k] = env[k];
  return out;
}

/**
 * kosmos#5895: the Windows opener's list. There the opener is `rundll32 url.dll,FileProtocolHandler <url>`, and
 * MEASURED on the Windows box (2026-11-09): the program it starts inherits rundll32's environment, not Explorer's (a
 * caller's marker variable reached a stand-in URL handler; the default browser, Edge, is registered as a plain command
 * line, so a browser started cold gets the same). With ONLY these present, less the CommonProgramFiles, ALLUSERSPROFILE
 * and ARM64 folder names (added after, and adding a name can only give rundll32 more), rundll32 still started the
 * handler, and a variable outside the list did not reach it. Two things add to the list, neither of them a secret:
 * node's process layer (libuv) copies a fixed set into any Windows child that lacks them, from this process
 * (HOMEDRIVE, HOMEPATH, LOGONSERVER, PATH, SYSTEMDRIVE, SYSTEMROOT, TEMP, USERDOMAIN, USERNAME, USERPROFILE, WINDIR),
 * and the browser adds two FPS_BROWSER_* profile ones. Windows variable names are case-insensitive
 * (engine/win32env.js), so the match is too, and each kept variable keeps the name it came with.
 * Kept on purpose, as on the other platforms: the proxy variables (the person's network settings). Also kept: the
 * CommonProgramFiles family, ALLUSERSPROFILE (ProgramData's older name) and the ARM64 folders, which hold no secret
 * and which an installed browser may look up. Left out on purpose, though they hold no secret either: the person's
 * other variables (PSModulePath, OneDrive, PROCESSOR_IDENTIFIER and the like, and their own tools'), because the
 * board's copies of them are not the person's; their own environment for the browser is kosmos#8369.
 * MEASURED as well (2026-11-11): Edge itself, started cold (headless, its own throwaway profile), rendered a page with this list, and
 * also with an EMPTY environment, so a missing variable here cannot stop Edge from starting. Not measured: Chrome and
 * Firefox (not on the box). rundll32 exits 0 once it hands the URL off, so a browser that failed to start for want of
 * a variable would still read as opened, the person left with the link (kosmos#8369).
 */
const WIN_OPENER_KEYS = Object.freeze([
  'SystemRoot', 'windir', 'ComSpec', 'PATHEXT', 'PATH', 'USERPROFILE', 'HOMEDRIVE', 'HOMEPATH', 'APPDATA',
  'LOCALAPPDATA', 'TEMP', 'TMP', 'ProgramFiles', 'ProgramFiles(x86)', 'ProgramW6432', 'ProgramData', 'PUBLIC',
  'SystemDrive', 'USERNAME', 'USERDOMAIN', 'COMPUTERNAME', 'OS', 'PROCESSOR_ARCHITECTURE', 'NUMBER_OF_PROCESSORS',
  'CommonProgramFiles', 'CommonProgramFiles(x86)', 'CommonProgramW6432', 'ALLUSERSPROFILE',
  'ProgramFiles(Arm)', 'CommonProgramFiles(Arm)',
  'HTTP_PROXY', 'HTTPS_PROXY', 'NO_PROXY', 'ALL_PROXY',
]);
const WIN_OPENER_LOWER = new Set(WIN_OPENER_KEYS.map((k) => k.toLowerCase()));

function winOpenerEnv(env = process.env) {
  const out = {};
  /* One per name, case-blind: the first spelling in the source wins (on purpose, not node's own rule, which sorts
     and keeps PATH over Path), so the child never gets PATH and Path both. */
  const seen = new Set();
  for (const [k, v] of Object.entries(env)) {
    const low = k.toLowerCase();
    if (typeof v !== 'string' || !v || !WIN_OPENER_LOWER.has(low) || seen.has(low)) continue;
    seen.add(low);
    out[k] = v;
  }
  return out;
}

/* kosmos#8369: the PERSON's environment for the Windows opener, as Explorer would give a program they start, rather
   than an allowlisted copy of the board's. A browser started cold keeps its environment for life and hands it to what
   it launches (protocol handlers, a downloaded file, an installer), so with only winOpenerEnv's list those lost the
   person's own variables (OneDrive, JAVA_HOME, their tools'). Built the way Windows builds a logon environment: the
   system variables (HKLM ...\Session Manager\Environment), then the person's own (HKCU\Environment), then the
   per-logon ones (HKCU\Volatile Environment: the profile folders, the user and domain), each later one winning,
   REG_EXPAND_SZ values expanded once everything is set (an unknown %NAME% left as written, as Windows does), and PATH
   the system's followed by the person's. Over winOpenerEnv(src) as the base, for the names Windows computes and
   keeps in no key (SystemRoot, ProgramFiles and the like), so nothing the list gave is lost.
   Read through PowerShell as UTF-8 JSON, raw (DoNotExpandEnvironmentNames): reg.exe prints in the console code page,
   which would garble a non-ASCII profile folder. Nothing on the board's side reaches it: Kosmos writes no registry
   environment (checked by grep, 11-29), and a board variable is in no key, so none of the board's tokens can.
   If the read fails, times out or gives a shape it does not expect, the answer is winOpenerEnv(src), as before.
   Not measurable on a runner: whether a cold default browser (Chrome, Firefox) started with this environment opens,
   and hands it on to a handler; that needs a desktop session (kosmos#8369). */
const PERSON_ENV_SCRIPT = [
  "$ErrorActionPreference = 'Stop'",
  '[Console]::OutputEncoding = [Text.Encoding]::UTF8',
  'function rows($k) {',
  '  $key = Get-Item -LiteralPath $k',
  '  foreach ($n in $key.GetValueNames()) {',
  "    if ($n -eq '') { continue }",
  '    $kind = $key.GetValueKind($n).ToString()',
  "    if ($kind -ne 'String' -and $kind -ne 'ExpandString') { continue }",
  "    [pscustomobject]@{ n = $n; t = $kind; v = [string]$key.GetValue($n, $null, 'DoNotExpandEnvironmentNames') }",
  '  }',
  '}',
  "$vol = @(); try { $vol = @(rows 'HKCU:\\Volatile Environment') } catch { }",
  "[ordered]@{ sys = @(rows 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment'); vol = $vol; user = @(rows 'HKCU:\\Environment') } | ConvertTo-Json -Depth 4 -Compress",
].join('\n');

/* kosmos#9440: how long an open waits for the registry read. 8 s for a person's open (it falls back to the list after,
   and the browser still opens); a test of the real registry on a loaded CI runner gives it longer, since a cold
   PowerShell there once took past 8 s and the arm read the list (run 46322339617). lastPersonEnvRead says how the last
   read went (ok, how long it took, why it failed), so such a red names its cause. */
let personEnvReadMs = 8000;
let lastPersonEnvRead = null;
/* kosmos#9444: the open stops WAITING at personEnvReadMs, but the read itself runs on, up to this cap, and fills the
   cache when it ends: on a computer whose PowerShell always starts slower than 8 s, the first open uses the list and
   the next ones the registry. Before, the read was killed at 8 s every time and the registry was never read there. */
const PERSON_ENV_READ_CAP_MS = 60 * 1000;
const readCapMs = () => Math.max(PERSON_ENV_READ_CAP_MS, personEnvReadMs);
/* The one read running, as { gen, waitedOut }: an open never starts a second, and once one open has waited the limit on
   it (waitedOut), later opens do not wait on it again (review 1: a sign-in awaits twice, and a hung PowerShell would
   otherwise cost every open its full wait). gen is bumped by the test seams, so a read they abandoned writes nothing. */
let personEnvSlot = null;
let personEnvGen = 0;
let registryRead = null;   // a test's stand-in for the PowerShell read itself (setPersonEnvRegistryReadForTests)
function readPersonEnvRegistry(src) {
  /* Asynchronous, never spawnSync: the board's event loop must not wait on a PowerShell start (1 to 3 s, measured on
     GitHub's Windows runner); a synchronous read once made a second sign-in open look like a first. */
  const rootKey = Object.keys(src || {}).find((k) => k.toLowerCase() === 'systemroot');
  const root = (rootKey && src[rootKey]) || 'C:\\Windows';
  const ps = require('node:path').win32.join(root, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const t0 = Date.now();
  return new Promise((resolve) => {
    try {
      require('node:child_process').execFile(ps, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
        '-EncodedCommand', Buffer.from(PERSON_ENV_SCRIPT, 'utf16le').toString('base64')],
      /* Its own environment is inherited, not narrowed to the list: without PSModulePath PowerShell cannot load
         ConvertTo-Json and every read failed on the Windows runner. It runs briefly and prints only registry rows. */
      { encoding: 'utf8', timeout: readCapMs(), windowsHide: true, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
        const took = Date.now() - t0;
        if (err) { lastPersonEnvRead = { ok: false, took, why: err.killed ? 'timed out after ' + readCapMs() + ' ms' : String(err.code || err.message) + ': ' + String(stderr || '').trim().split(/\r?\n/)[0].slice(0, 200) }; return resolve(null); }
        try { const v = JSON.parse(String(stdout || '').trim()); lastPersonEnvRead = { ok: true, took }; resolve(v); }
        catch { lastPersonEnvRead = { ok: false, took, why: 'its output was not JSON' }; resolve(null); }
      });
    } catch (e) { lastPersonEnvRead = { ok: false, took: 0, why: String(e && e.message) }; resolve(null); }
  });
}
/* The last good read, for PERSON_ENV_TTL_MS: the registry environment changes when a person sets a variable, rarely,
   so one read serves many opens, and the synchronous winPersonEnv never has to start PowerShell. */
const PERSON_ENV_TTL_MS = 10 * 60 * 1000;
let personEnvCache = null;   // { at, reg }
let personEnvReader = null;   // a test's stand-in for the registry read (setPersonEnvReaderForTests)

function expandWinVars(value, lookup) {
  return String(value).replace(/%([^%]+)%/g, (whole, name) => { const v = lookup(name); return v == null ? whole : v; });
}

function winPersonEnv(src = process.env) {
  const base = winOpenerEnv(src);
  let reg = null;
  try {
    reg = personEnvReader ? personEnvReader(src)
      : (personEnvCache && Date.now() - personEnvCache.at < PERSON_ENV_TTL_MS ? personEnvCache.reg : null);
  } catch { reg = null; }
  const rowsOf = (x) => (x == null ? [] : Array.isArray(x) ? x : [x]);   // ConvertTo-Json gives one row as an object
  const ok = (x) => x && typeof x.n === 'string' && x.n && typeof x.v === 'string' && (x.t === 'String' || x.t === 'ExpandString');
  if (!reg || typeof reg !== 'object' || !Array.isArray(rowsOf(reg.sys)) || !rowsOf(reg.sys).every(ok)
    || !rowsOf(reg.user).every(ok) || !rowsOf(reg.vol).every(ok)) return base;
  const got = new Map();   // lower-case name -> [name as first spelled, value]
  for (const [k, v] of Object.entries(base)) got.set(k.toLowerCase(), [k, v]);
  const lookup = (name) => { const e = got.get(String(name).toLowerCase()); return e ? e[1] : null; };
  const set = (name, value) => { const low = name.toLowerCase(); const had = got.get(low); got.set(low, [had ? had[0] : name, value]); };
  /* A value spawn would refuse (a NUL, or a name holding '=') would fail every open, so such a row is dropped. */
  const usable = (r) => !r.n.includes('=') && !r.n.includes('\0') && !r.v.includes('\0');
  /* Layer order as Windows builds a logon environment: the system's, then the person's own, then the per-logon ones
     (USERNAME, APPDATA, the profile folders), each later one winning. Every value is set first and the REG_EXPAND_SZ
     ones expanded after, so a value may name one listed after it (a user Path of %JAVA_HOME%\bin). PATH last: the
     system's, then the person's, a %PATH% in the person's meaning the system's (never the board's). */
  const paths = { sys: null, user: null };
  const expand = [];
  for (const layer of ['sys', 'user', 'vol']) {
    for (const row of rowsOf(reg[layer]).filter(usable)) {
      if (row.n.toLowerCase() === 'path') { if (layer !== 'vol') paths[layer] = row; continue; }
      set(row.n, row.v);
      if (row.t === 'ExpandString') expand.push(row);
    }
  }
  for (let pass = 0; pass < 2; pass += 1) {   // two passes: one value naming another that is itself expanded
    for (const row of expand) { const cur = got.get(row.n.toLowerCase()); if (cur && cur[1].includes('%')) set(row.n, expandWinVars(cur[1], lookup)); }
  }
  const pathOf = (row, prior) => (!row ? null : row.t === 'ExpandString'
    ? expandWinVars(row.v, (n) => (String(n).toLowerCase() === 'path' ? prior : lookup(n))) : row.v);
  const sysPath = pathOf(paths.sys, '');
  const userPath = pathOf(paths.user, sysPath || '');
  const merged = [sysPath, userPath].filter((p) => typeof p === 'string' && p).join(require('node:path').win32.delimiter);
  if (merged) set('Path', merged);
  const out = {};
  for (const [, [k, v]] of got) if (typeof v === 'string' && v) out[k] = v;
  return out;
}
/* winPersonEnv after making sure the registry has been read (on Windows, when the cache is empty or old): what the
   openers call. It never rejects; a failed read leaves the cache as it was and the answer is the list. */
async function winPersonEnvAsync(src = process.env) {
  if (!personEnvReader && (registryRead || process.platform === 'win32') && !(personEnvCache && Date.now() - personEnvCache.at < PERSON_ENV_TTL_MS)) {
    if (!personEnvSlot) {
      const read = registryRead || readPersonEnvRegistry;
      const slot = { gen: personEnvGen, waitedOut: false, p: null };
      /* A failed read is remembered too, for a minute (winPersonEnv then gives the list). A read that never settles is
         dropped at the cap, so the cache can be read again later. */
      const done = (reg) => {
        if (slot.gen !== personEnvGen || personEnvSlot !== slot) return;
        personEnvCache = reg && typeof reg === 'object' ? { at: Date.now(), reg } : { at: Date.now() - PERSON_ENV_TTL_MS + 60 * 1000, reg: null };
        personEnvSlot = null;
      };
      const cap = setTimeout(() => done(null), readCapMs() + 5000);
      if (cap.unref) cap.unref();
      slot.p = Promise.resolve().then(() => read(src)).catch(() => null).then((reg) => { clearTimeout(cap); done(reg); });
      personEnvSlot = slot;
    }
    const slot = personEnvSlot;
    if (!slot.waitedOut) {
      let timer = null;
      const waited = new Promise((resolve) => { timer = setTimeout(resolve, personEnvReadMs); if (timer.unref) timer.unref(); });
      await Promise.race([slot.p, waited]);
      clearTimeout(timer);
      if (personEnvSlot === slot) {
        slot.waitedOut = true;
        lastPersonEnvRead = { ok: false, took: personEnvReadMs, why: 'still running after ' + personEnvReadMs + ' ms; it fills the cache when it ends' };
      }
    }
  }
  return winPersonEnv(src);
}
function setPersonEnvReaderForTests(fn) { personEnvReader = typeof fn === 'function' ? fn : null; personEnvCache = null; personEnvSlot = null; personEnvGen++; }
function setPersonEnvReadTimeoutForTests(ms) { personEnvReadMs = Number.isFinite(ms) && ms > 0 ? ms : 8000; personEnvCache = null; personEnvSlot = null; personEnvGen++; }
function setPersonEnvRegistryReadForTests(fn) { registryRead = typeof fn === 'function' ? fn : null; personEnvCache = null; personEnvSlot = null; personEnvGen++; }
function lastPersonEnvReadForTests() { return lastPersonEnvRead; }

/* kosmos#5895: how Windows opens a URL in the default browser, the one form both Windows openers use (remote.js
   runCompanyOpener and win32signin.js browserOpenCommand): [command, args]. rundll32 by its absolute System32 path,
   never a bare name found through PATH (a rundll32.cmd earlier on PATH would run instead). SystemRoot is looked up
   case-blind, as Windows reads it. */
function winUrlOpener(url, env = process.env) {
  const rootKey = Object.keys(env || {}).find((k) => k.toLowerCase() === 'systemroot');
  const root = (rootKey && env[rootKey]) || 'C:\\Windows';
  return [require('node:path').win32.join(root, 'System32', 'rundll32.exe'), ['url.dll,FileProtocolHandler', url]];
}

function hasDesktop(env = process.env) {
  return Boolean(env.DISPLAY || env.WAYLAND_DISPLAY || env.WSL_DISTRO_NAME || (env.BROWSER && env.VSCODE_IPC_HOOK_CLI));
}

module.exports = { OPENER_KEYS, openerEnv, WIN_OPENER_KEYS, winOpenerEnv, winPersonEnv, winPersonEnvAsync, setPersonEnvReaderForTests, setPersonEnvReadTimeoutForTests, setPersonEnvRegistryReadForTests, lastPersonEnvReadForTests, expandWinVars, winUrlOpener, hasDesktop };
