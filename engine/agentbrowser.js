'use strict';
/**
 * Every agent's own private web browser (Windows #3629, Mac #3633, Linux kosmos#10376).
 *
 * 🛑 WHY THIS EXISTS. People asked agents to look things up on sites that draw
 * their content with JavaScript -- Google Flights, Kayak, most shops -- and the
 * agent came back empty-handed: "I can't see that website". It was telling the
 * truth. WebFetch reads the HTML the server sends, and on those sites that HTML
 * is an empty shell the page's own scripts fill in later. Only a real browser
 * runs those scripts.
 *
 * 🔑 THE AGENT GETS ITS OWN BROWSER, NEVER THE PERSON'S. The operator's ruling:
 * not Claude in Chrome, not the person's Chrome with their sign-ins. So this is
 * Microsoft's Playwright MCP server, `--headless` so no window appears, and
 * `--isolated` so the profile lives in memory and dies with the run. On Windows
 * it drives the Edge that Windows 11 ships (`--browser msedge`); on a Mac and on
 * Linux, see the Mac half below (Linux uses the same shell, its own build).
 *
 * 📌 INSTALLED ONCE, NEVER FETCHED AT LAUNCH. The server is three pinned npm
 * tarballs, fetched straight from the registry with no npm client (the Windows
 * build ships only `node`) and checked against the registry's own sha512 -- the
 * same trust anchor and the same download/tar machinery `engine/runners.js`
 * uses for Codex. It is unpacked once under the managed runners folder and run
 * with Kosmos's own node, so an agent launch never waits on the network.
 *
 * ⚠️ FAILURE IS SILENT BY DESIGN, and only in one direction. Claude Code starts
 * normally when a configured MCP server fails to start (measured on the box: a
 * server whose script is missing, and the agent still answered). But a MISSING
 * or INVALID `--mcp-config` FILE is fatal: claude refuses to start at all. So the
 * flag is only ever handed out for a file this module has just confirmed holds
 * exactly the JSON it should. No browser is an agent without a browser, never an
 * agent that does not start.
 *
 * 🍎 THE MAC HALF (#3633). A Mac has no Edge, and Playwright cannot drive Safari,
 * so on a Mac the same pinned server drives Playwright's own
 * `chrome-headless-shell`, which Kosmos downloads once into this same managed
 * folder and checks against a sha256 pinned below. It never uses the person's
 * installed Chrome. The download is about 100 MB, so it is a separate step from
 * the 4 MB server tree: `ensureShell`, started by `kickInstall` after the tree.
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');

const runners = require('./runners');

/**
 * The pin. `@playwright/mcp`'s own dependency list names exactly `playwright` and
 * `playwright-core` at one exact version, and neither of those has dependencies
 * of its own, so these three ARE the whole tree npm would install. Integrity
 * values are the registry's `dist.integrity`, and MEASURED on the box 2026-09-24:
 * each downloaded tarball's sha512 matched. PINNED, not latest, for the same
 * reason the bundled node is: the bytes must not change because a release day
 * happened.
 */
const PIN = Object.freeze({
  version: '0.0.82',
  packages: Object.freeze([
    Object.freeze({
      name: '@playwright/mcp',
      url: 'https://registry.npmjs.org/@playwright/mcp/-/mcp-0.0.82.tgz',
      integrity: 'sha512-OCqftfb8H4dnqm/njbTBRk3seUvUPttOlJUxCtEzXGETYOlRH5Qt3bbXIjmZIuWAxD9RF+yg1ASrPeXvm0y5cA==',
    }),
    Object.freeze({
      name: 'playwright',
      url: 'https://registry.npmjs.org/playwright/-/playwright-1.64.0-alpha-1789764292000.tgz',
      integrity: 'sha512-3Ngs4ERGdC912uW3srEDtNVey4u1wSaQ/EFcKhxMpz0by0K6nidaJgM087pLpJc1osytiVnL7ack5gvgPArPNw==',
    }),
    Object.freeze({
      name: 'playwright-core',
      url: 'https://registry.npmjs.org/playwright-core/-/playwright-core-1.64.0-alpha-1789764292000.tgz',
      integrity: 'sha512-ZgRaybFv4rRy7QMGnYprEGFdNJnvapNqcaER2w96bDQA+40BWIle1el1Yh9KHD3E6XYmieMB+r+UxFTCauTGGQ==',
    }),
  ]),
});

/**
 * The Mac browser pin: the `chrome-headless-shell` build the pinned playwright-core
 * asks for (its `install --dry-run` names 154.0.8037.0), one zip per Mac CPU. The
 * sha256 values and byte sizes were measured on 2026-09-24 by downloading each zip.
 * kosmos#10376: the Linux build of the same version, keyed `linux-x64`, measured the
 * same way on 2026-12-07. x64 only for now: Chrome for Testing publishes no Linux arm64
 * shell (Playwright's own arm64 build would be a separate pin, not made here).
 * On Linux the pinned Playwright runs this shell with Chromium's sandbox OFF (its own
 * default for this channel there); on a Mac it stays on. Recorded on kosmos#10376.
 * PINNED for the same reason as the server: the bytes must not change because a
 * release happened.
 */
const SHELL = Object.freeze({
  version: '154.0.8037.0',
  builds: Object.freeze({
    arm64: Object.freeze({
      url: 'https://cdn.playwright.dev/builds/cft/154.0.8037.0/mac-arm64/chrome-headless-shell-mac-arm64.zip',
      sha256: '9d4790010e56a034593b77c9e5994353885bc2dff688fe88ca71aced9b288bd7',
      bytes: 99415613,
      folder: 'chrome-headless-shell-mac-arm64',
    }),
    x64: Object.freeze({
      url: 'https://cdn.playwright.dev/builds/cft/154.0.8037.0/mac-x64/chrome-headless-shell-mac-x64.zip',
      sha256: 'b59c4af2ee92b5cea39b0cad62e40d52ce03465a5f55922b55a8a5737f3f5387',
      bytes: 104347883,
      folder: 'chrome-headless-shell-mac-x64',
    }),
    'linux-x64': Object.freeze({
      url: 'https://cdn.playwright.dev/builds/cft/154.0.8037.0/linux64/chrome-headless-shell-linux64.zip',
      sha256: 'd98816b9928479516101a699137ef551f6d21c9aad54f3a6aa541bb1bd61e7a2',
      bytes: 120531469,
      folder: 'chrome-headless-shell-linux64',
    }),
  }),
});

/* The server's name as the agent sees it: its tools arrive as
   `mcp__kosmos-browser__browser_navigate` and so on. Prefixed so it cannot
   collide with a `browser` server the person configured themselves -- their
   connectors stay theirs, this sits beside them. */
const SERVER_NAME = 'kosmos-browser';

/* The whole on-disk shape, derived from one root so a test's
   AGENT_WORKFORCE_RUNNERS_DIR sandbox moves all of it. */
function homeDir() { return path.join(runners.managedRoot(), 'playwright-mcp'); }
function treeDir() { return path.join(homeDir(), PIN.version); }
function cliPath() { return path.join(treeDir(), 'node_modules', '@playwright', 'mcp', 'cli.js'); }
function markerPath() { return path.join(treeDir(), '.verified'); }
/* kosmos#8928: one config per agent, named for it, so every browser server names its agent on its own command line
   (--output-dir below) and a server left running after its session can be traced to that agent. The key is the name
   in lowercase letters, digits, dot, dash and underscore, cut to 48, never ending in a dot. A name that
   cleaning changed, one made only of dots and underscores, or one Windows reserves for a device (con, nul, com1, with
   a leading underscore added) gets `~` and a short hash of the original name. An empty name keeps the shared file. */
const crypto = require('node:crypto');
const WIN_DEVICE = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\.|$)/;
function agentKey(agent) {
  const raw = String(agent || '');
  if (!raw) return '';
  const base = raw.toLowerCase().replace(/[^a-z0-9._-]/g, '_').slice(0, 48).replace(/\.+$/, '');
  if (base === raw && !/^[._]*$/.test(base) && !WIN_DEVICE.test(base)) return base;
  const tag = crypto.createHash('sha256').update(raw).digest('hex').slice(0, 8);
  const safe = /^[._]*$/.test(base) ? 'agent' : WIN_DEVICE.test(base) ? '_' + base : base;
  return safe + '~' + tag;   // `~` never survives the cleaning, so a hashed key cannot equal another agent's plain one
}
function configPath(agent) {
  const k = agentKey(agent);
  return k ? path.join(homeDir(), 'agents', k + '.json') : path.join(homeDir(), 'mcp-config.json');
}
/* Where the server drops auto-named files (page snapshots, console logs). Its
   default is `.playwright-mcp` inside the agent's working folder, which on this
   platform can be a person's own project folder -- so they go to temp instead. */
let outputRefusedSaid = false;   // the one console line when the output folder is refused
/* kosmos#10376: on Linux the temp folder is usually the one /tmp every account shares, so the folder carries the
   account's uid there: another account's folder of the same name would otherwise refuse this one's browser for good. */
function outputName() { return process.platform === 'linux' ? 'kosmos-agent-browser-' + process.getuid() : 'kosmos-agent-browser'; }   // getuid never throws (os.userInfo does with no passwd entry)
function outputRoot() { return path.join(os.tmpdir(), outputName()); }
function outputDir(agent) {
  const k = agentKey(agent);
  return k ? path.join(outputRoot(), k) : outputRoot();
}
/* The Mac and Linux browser, per CPU, beside the server tree. hostArch() is the one place a
   default CPU comes from: the board that installs and the shim that asks both call
   it, so they agree when both run the same node (the bundled one, installed). */
function hostArch() { return process.arch; }
/* kosmos#10376: the key of SHELL.builds for a platform and CPU: the CPU alone on a Mac (as before), `linux-<cpu>` on
   Linux, so a Linux shell can never be read as a Mac one. Every shell helper below takes this key; given none, they
   use this computer's own (shellKey()), never the bare CPU, so a Linux default can never reach a Mac pin. */
function shellKey(platform, arch) {
  const cpu = arch || hostArch();
  if (String(cpu).startsWith('linux-')) return cpu;   // already a key
  return (platform || process.platform) === 'linux' ? 'linux-' + cpu : cpu;
}
/* The platforms whose agents drive Playwright's own shell by path (Windows uses the installed Edge). */
const SHELL_PLATFORMS = new Set(['darwin', 'linux']);

/* kosmos#10970: after a download, Edge opens its own downloads hub (edge://downloads-hub/) in a new tab, and closing
   that tab by index never returns (the pinned server's page.close() has no timeout), so the tool hung for its full idle
   limit. Measured on the Windows box (Edge 159): `--disable-features=msDownloadsHub` stops the tab, the download still
   lands in the output folder, and a close by index returns in milliseconds; without it the tab opens every time.
   ⚠️ ONE --disable-features, CARRYING PLAYWRIGHT'S OWN LIST. Playwright passes its own `--disable-features=<list>`
   and appends ours after it, and Chromium reads a single value for that switch, so a bare switch of ours could replace
   Playwright's list. The union below is right whichever way it resolves. The list is Playwright's `disabledFeatures`
   in playwright-core's chromiumSwitches, AT THE PINNED VERSION: `forPin` must equal PIN.version (the test fails when the
   pin moves), so a new pin means reading that list again. Windows only: the Mac and Linux shell has no downloads hub. */
const EDGE_FEATURES = Object.freeze({
  forPin: '0.0.82',
  playwright: Object.freeze(['AvoidUnnecessaryBeforeUnloadCheckSync', 'DestroyProfileOnBrowserClose', 'DialMediaRouteProvider',
    'GlobalMediaControls', 'HttpsUpgrades', 'LensOverlay', 'MediaRouter', 'PaintHolding', 'ThirdPartyStoragePartitioning',
    'BlockOriginHeaderModificationOnRedirect', 'Translate', 'AutoDeElevate', 'OptimizationHints', 'msForceBrowserSignIn',
    'msEdgeUpdateLaunchServicesPreferredVersion']),
  ours: Object.freeze(['msDownloadsHub']),
});
/** The server's own --config document for Edge (PURE): one launch argument, Playwright's features plus ours. */
function edgeLaunchFor() {
  return { browser: { launchOptions: { args: ['--disable-features=' + EDGE_FEATURES.playwright.concat(EDGE_FEATURES.ours).join(',')] } } };
}
/* One file for every agent (its content never depends on the agent), in the pinned tree's own folder: the list belongs to
   that pin, so two Kosmos builds with different pins never overwrite each other's file. */
function edgeLaunchPath() { return path.join(treeDir(), 'edge-launch.json'); }
function shellBuild(arch) { return SHELL.builds[arch || shellKey()] || null; }
/* One folder per version AND per CPU, so installing one CPU's shell can never
   replace or delete another's. */
function shellsDir() { return path.join(homeDir(), 'chrome-headless-shell'); }
function shellDir(arch) { return path.join(shellsDir(), SHELL.version, arch || shellKey()); }
function shellExe(arch) {
  const b = shellBuild(arch);
  return b ? path.join(shellDir(arch), b.folder, 'chrome-headless-shell') : null;
}
function shellMarkerPath(arch) { return path.join(shellDir(arch), '.verified'); }
const shellStamp = (arch) => SHELL.version + ' ' + (arch || shellKey()) + ' ' + (shellBuild(arch) || {}).sha256;

/* What the marker vouches for: every package at its pinned version, so a marker
   left by another pin can never vouch for this tree. */
const stamp = () => PIN.packages.map((p) => p.name + '@' + p.url.split('/').pop()).join(' ');

/** True when the pinned tree is unpacked AND its server answered `--version`. */
function isInstalled() {
  try {
    return fs.readFileSync(markerPath(), 'utf8').trim() === stamp() && fs.existsSync(cliPath());
  } catch { return false; }
}

/** True when this CPU's shell is unpacked AND answered `--version`. */
function shellInstalled(arch) {
  try {
    const exe = shellExe(arch);
    return !!exe && fs.readFileSync(shellMarkerPath(arch), 'utf8').trim() === shellStamp(arch) && fs.existsSync(exe);
  } catch { return false; }
}

/* The opt-out, for an operator who does not want agents browsing at all: the
   environment variable, or a file named `off` in the managed folder. The file is
   the one a Mac can use, because a launchd-started supervisor does not inherit
   the operator's shell environment. */
function optOutPath() { return path.join(homeDir(), 'off'); }
function disabled(env) {
  const v = String((env || process.env).KOSMOS_AGENT_BROWSER || '').toLowerCase();
  if (v === 'off' || v === '0' || v === 'false') return true;
  try { return fs.existsSync(optOutPath()); } catch { return false; }
}

/**
 * The `--mcp-config` document. PURE, so its exact content is assertable from a
 * Mac. `node` is the node that runs the server: Kosmos's own bundled node, the one
 * the supervisor or its shim runs under.
 */
function configFor(o) {
  const x = o || {};
  /* The Mac and Linux drive Playwright's own shell by path (`--browser chromium` alone
     would ask for the full "Chrome for Testing", which is not installed). Asked for
     such a config with no path, it throws. */
  const byPath = SHELL_PLATFORMS.has(x.platform);
  if (byPath && !x.executablePath) throw new Error('a Mac or Linux browser config needs the shell\'s path');
  const browser = byPath
    ? ['--browser', 'chromium', '--executable-path', String(x.executablePath)]
    : ['--browser', 'msedge'].concat(x.edgeLaunch ? ['--config', String(x.edgeLaunch)] : []);   // kosmos#10970
  return {
    mcpServers: {
      [SERVER_NAME]: {
        type: 'stdio',
        command: String(x.node),
        args: [String(x.cli), ...browser, '--headless', '--isolated', '--output-dir', String(x.outputDir)],
      },
    },
  };
}

/**
 * Write the config if it is not already exactly right. Returns true only when the
 * file on disk now holds `text` -- which is the only condition under which the
 * flag may be handed out (a bad file stops claude from starting at all).
 *
 * ⚠️ WRITE-IF-DIFFERENT, THEN RENAME. Every agent's supervisor asks at every
 * launch, and at logon a dozen ask at once. Once the file is right nobody writes
 * it again; while it is being written nobody can read half of it.
 */
function writeConfigIfNeeded(file, text) {
  const same = () => { try { return fs.readFileSync(file, 'utf8') === text; } catch { return false; } };
  if (same()) return true;
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    require('./store').saveFlushed(file, text);   // #5434 slice 21: flushed before the rename (a unique temp, removed on failure; the folder after on POSIX)
  } catch { /* best effort: same() below decides */ }
  /* A rename refused because a sibling supervisor won the race is fine, as long as
     what it wrote is what we would have. */
  return same();
}

/* kosmos#8929: inside a test run, launchConfig writes the config only into a runners folder named by
   AGENT_WORKFORCE_RUNNERS_DIR. From a worktree runners.managedRoot() falls back to this account's default runners
   folder (the real install's, on a Mac with Kosmos), so a test that reached this (the supervisor's shim, say) rewrote
   the live config with the test's node and a temp folder its run then removed, and every agent the board started
   next got it.
   What counts as a test run is the store's rule (store.isTestProcess), reused rather than re-derived, plus one rule
   of its own, inKtRunRoot below. */
/* The machine-wide test-sandbox rule (tools/lib/process-fixture.sh _KOSMOS_KT_RE): a temp folder inside a
   tools/run-tests.sh run root marks a test that scrubbed its environment but kept TMPDIR, the shape of the live config
   that found this. Not caught: a test child given a minimal env ({ PATH }), with no marks and the default temp folder;
   and a run root made under a TMPDIR whose last folder is not T or tmp (a custom scratch folder). */
const KT_RUN_ROOT = /(^|\/)(T|tmp)\/kt\d+(\/|$)/;
function inKtRunRoot(tmp) {
  return KT_RUN_ROOT.test(String(tmp || ''));
}
/* The write location comes from THIS process's environment (runners.managedRoot reads process.env), so the sandbox is
   read there too. */
function inTestRunUnsandboxed() {
  if (process.env.AGENT_WORKFORCE_RUNNERS_DIR) return false;
  try {
    if (require('./store').isTestProcess(process.env)) return true;
  } catch { /* not knowable: the temp-folder rule decides */ }
  return inKtRunRoot(os.tmpdir());
}
/* kosmos#8928 slice 2: a browser server left running after its Claude session ended (the session exited by itself, so
   nothing stopped its children) is ended at that agent's next launch, with the headless browser it started. Only an
   exact match is touched: the server's script argument is THIS install's cli.js, its --output-dir is exactly THIS
   agent's folder (both whole arguments, so `mona` never matches `mona-lisa`), and its parent is gone. A parent that
   might be alive counts as alive: on doubt, nothing is ended. Pure, so every "never touch" case is tested over a table.
   Servers left by an earlier pinned version run another cli.js, and servers started under another node binary (the
   runtime moved, or a different NODE_BIN) name another interpreter: neither is matched (the safe direction). */
function escapeRe(t) { return String(t).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
function serverMatch(command, o) {
  /* The line must START with the interpreter that runs agents' servers (exactly that node binary, quoted or not) and
     the cli.js must be its script argument, so a `tail`, an editor or a shell merely naming these paths never matches. */
  if (!o.node) return false;   // no interpreter to compare with: nothing matches
  const script = new RegExp('^\\s*"?' + escapeRe(o.node) + '"?\\s+"?' + escapeRe(o.cli) + '"?(\\s|$)', 'i');
  const dir = new RegExp('(^|\\s)--output-dir\\s+"?' + escapeRe(o.outputDir) + '"?(\\s|$)');
  return typeof command === 'string' && script.test(command) && dir.test(command);
}
function orphanedServers(procs, o) {
  const x = o || {};
  if (!x.cli || !x.outputDir) return [];
  const parentGone = typeof x.parentGone === 'function' ? x.parentGone : () => false;
  return (procs || [])
    .filter((p) => p && Number.isInteger(p.pid) && p.pid > 1 && Number.isInteger(p.ppid) && p.ppid >= 1)
    .filter((p) => p.pid !== x.self)
    .filter((p) => serverMatch(p.command, x))
    .filter((p) => parentGone(p.ppid, p))
    .map((p) => p.pid);
}
/* What to end for one server, in order: its descendants deepest first, then the server, each with the parent it must
   still have when it is ended. On Windows a process keeps its parent's pid after the parent exits and pids are reused,
   so a descendant counts only if it was created after its parent (the `created` field). */
function endingOrder(procs, server, windows) {
  const list = procs || [];
  const me = list.find((p) => p && p.pid === server);
  const kids = (parent) => list.filter((p) => p && p.ppid === parent.pid && p.pid !== parent.pid
    && (!windows || (p.created && parent.created && p.created > parent.created)));
  const out = [];
  const walk = (parent, depth) => { if (depth > 8) return; for (const k of kids(parent)) { walk(k, depth + 1); out.push({ pid: k.pid, parent: parent.pid, command: k.command }); } };
  if (me) walk(me, 0);
  out.push({ pid: server, parent: null });
  return out;
}
/* The live process table. Mac: ps at full width (-ww: a COLUMNS in the environment would otherwise cut the command and
   the match would quietly fail). Windows: one CIM query, with each process's creation time. Failure answers []. */
function parseTable(out, windows) {
  const re = windows ? /^\s*(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/ : /^\s*(\d+)\s+(\d+)\s+(.*)$/;
  return String(out || '').split(/\r?\n/).map((l) => re.exec(l)).filter(Boolean)
    .map((m) => (windows
      ? { pid: Number(m[1]), ppid: Number(m[2]), created: /^\d{14}\.\d{6}$/.test(m[3]) ? m[3] : '', command: m[4] }
      : { pid: Number(m[1]), ppid: Number(m[2]), command: m[3] }));
}
/* The Windows scripts. Each runs as -EncodedCommand (base64 UTF-16LE), so no quoting between Node and PowerShell can
   break it; output is UTF-8, so a non-English name or temp path still matches; times are UTC in the invariant culture,
   so the listing and the ender always spell them the same way. */
const WIN_PRELUDE = '$u = New-Object Text.UTF8Encoding $false; try { [Console]::OutputEncoding = $u; [Console]::InputEncoding = $u } catch { }; $ic = [Globalization.CultureInfo]::InvariantCulture';
const WIN_TABLE = WIN_PRELUDE + '\n' + 'Get-CimInstance Win32_Process | ForEach-Object { $c = if ($_.CreationDate) { $_.CreationDate.ToUniversalTime().ToString(\'yyyyMMddHHmmss.ffffff\', $ic) } else { \'0\' }; "$($_.ProcessId) $($_.ParentProcessId) $c $($_.CommandLine)" } | Out-String -Width 32767';
const WIN_END = WIN_PRELUDE + '\n' + [
  '$plan = [Console]::In.ReadToEnd() | ConvertFrom-Json',   // the plan arrives on stdin: no length limit
  'foreach ($s in @($plan)) {',
  '  $p = Get-CimInstance Win32_Process -Filter ("ProcessId=" + [int]$s.pid)',
  '  if (-not $p -or -not $p.CreationDate) { continue }',
  "  $c = $p.CreationDate.ToUniversalTime().ToString('yyyyMMddHHmmss.ffffff', $ic)",
  '  if ($c -cne $s.created -or $p.CommandLine -cne $s.command) { continue }',
  '  try { Stop-Process -Id ([int]$s.pid) -Force -ErrorAction Stop; "ended $($s.pid)" } catch { "failed $($s.pid) $($_.Exception.Message)" }',
  '}',
].join('\n');
function psArgs(script) { return ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')]; }
/* Run one PowerShell script, optionally feeding it stdin; resolves stdout, rejects on a failed start or a non-zero exit. */
function runPs(script, input, timeoutMs) {
  return new Promise((resolve, reject) => {
    const { spawn } = require('node:child_process');
    let out = '';
    let err = '';
    /* By full path, like the repo's other PowerShell callers: this script ends processes, so no stray powershell.exe
       found on the way may stand in for it. */
    const ps = path.win32.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const child = spawn(ps, psArgs(script), { windowsHide: true });
    const timer = setTimeout(() => { try { child.kill(); } catch { /* gone */ } reject(new Error('timed out')); }, timeoutMs || 15000);
    child.stdout.setEncoding('utf8');   // one decoder for the stream, so a character split across chunks stays whole
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (t) => { out += t; });
    child.stderr.on('data', (t) => { err += t; });
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => { clearTimeout(timer); if (code === 0) resolve(out.replace(/^\uFEFF/, '')); else reject(new Error('exit ' + code + ' ' + err.slice(0, 200))); });
    child.stdin.on('error', () => { /* it exited early; close reports why */ });
    child.stdin.end(input || '');
  });
}
function macTable(pids, onFail, timeout) {
  try {
    const args = pids ? ['-ww', '-o', 'pid=,ppid=,command=', '-p', pids.join(',')] : ['-axww', '-o', 'pid=,ppid=,command='];
    return parseTable(require('node:child_process').execFileSync('/bin/ps', args, { encoding: 'utf8', timeout: Math.max(1, timeout == null ? 2000 : timeout), maxBuffer: 16 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] }));
  } catch (e) { if (onFail) onFail(e); return []; }
}
async function winTable(onFail) {
  try { return parseTable(await runPs(WIN_TABLE, '', 15000), true); }
  catch (e) { if (onFail) onFail(e); return []; }
}
/* The Mac ender. Windows ends through WIN_END above, which re-reads each pid in the same call. */
/* A pid that may be signalled: an integer above 1. 0, -1 and below would signal a process group or every process the
   user owns, and 1 is launchd. Pure, so it is tested without signalling anything. */
function endablePid(pid) { return Number.isInteger(pid) && pid > 1; }
function defaultEnd(platform) {
  return platform === 'win32' ? null : (pid) => {
    if (!endablePid(pid)) throw new Error('not a pid to end: ' + pid);
    process.kill(pid, 'SIGKILL');
  };
}
/* Each process ended is written down, so a wrong one could be traced. */
function note(line) {
  try {
    const f = path.join(homeDir(), 'ended-servers.log');
    try { if (fs.statSync(f).size > 1024 * 1024) fs.renameSync(f, f + '.1'); } catch { /* no log yet */ }
    fs.appendFileSync(f, new Date().toISOString() + ' ' + line + '\n');
  } catch { /* best effort */ }
}
function noteEnded(agent, p) { note(agentKey(agent) + ' pid ' + p.pid + ' ' + String(p.command || '').slice(0, 500)); }
function noteListFailed(agent) { return (e) => note(agentKey(agent) + ' could not list processes: ' + String((e && e.message) || e).slice(0, 200)); }
/* Ends this agent's orphaned servers and their browsers. Never throws. Fails closed: with no `end` handed in, it acts
   only when its caller says `live` (the Mac shim run as a program; the Windows supervisor only with an explicit
   endOrphans, which no real start passes yet), and never in a test run (a caller that injects its own `end`, as tests do on purpose, acts with it). Mac: inline, the whole sweep within a
   2 s budget; each pid is re-read just before SIGKILL and skipped unless it is still what was selected. Windows: its
   PowerShell starts during launchConfig but nothing waits on it; one listing plans it, and one PowerShell ends each planned pid only if its
   creation time and command line are still exactly as listed (a pid with no creation time is left). A browser whose
   server already died is not matched (nothing names its agent). Nothing is swept when the browser is off or not
   installed, or when the agent's output folder is gone (a temp cleaner can remove it; the next launch sweeps). At logon every Windows agent lists at about the same
   moment (a few PowerShells together, after their launches, bounded by timeouts). Returns the pids ended (Mac), or a
   promise of them. */
function endOrphanedServers(agent, deps) {
  const d = deps || {};
  if (!agentKey(agent)) return [];
  const platform = d.platform || process.platform;
  let end = d.end;
  if (!end) {
    let armed = false;
    /* Never in a test run, by the store's rule (--test, an inherited NODE_TEST_CONTEXT, or tools/run-tests.sh's
       KOSMOS_TEST_RUN with the temp folder inside it). */
    try { armed = d.live === true && !require('./store').isTestProcess(process.env); } catch { /* not knowable: closed */ }
    if (!armed) return [];
    end = defaultEnd(platform);
  }
  const windows = platform === 'win32';
  const alive = d.alive || ((pid) => require('./win32orphan').pidState(pid) !== 'gone');
  let listed = [];
  const o = { node: d.node || process.execPath, cli: cliPath(), outputDir: outputDir(agent), self: process.pid, parentGone: (ppid, p) => {
    if (!windows) return ppid === 1 || !alive(ppid);
    /* Windows keeps a dead parent's pid on its child and reuses pids: a "parent" created after the server is not it. */
    const parent = listed.find((x) => x.pid === ppid);
    if (parent && p && parent.created && p.created && parent.created > p.created) return true;
    return !alive(ppid);
  } };
  const plan = (procs) => {
    const steps = [];
    for (const server of orphanedServers(procs, o)) steps.push(...endingOrder(procs, server, windows));
    return steps;
  };
  const stillSelected = (now, step) => !!now && (step.parent === null ? serverMatch(now.command, o) && o.parentGone(now.ppid, now) : now.ppid === step.parent && now.command === step.command);
  if (!windows) {
    try {
      const until = Date.now() + (d.budgetMs || 2000);   // the whole sweep, listing included; the rest waits for the next launch
      const left = () => until - Date.now();
      const procs = (d.procs || (() => macTable(null, noteListFailed(agent), left())))();
      const recheck = d.recheck || ((pid) => { const ms = left(); return ms > 0 ? macTable([pid], null, ms).find((p) => p.pid === pid) || null : null; });
      const ended = [];
      for (const step of plan(procs)) {
        if (Date.now() > until) break;
        const now = recheck(step.pid);
        if (!stillSelected(now, step)) continue;
        try { end(step.pid); ended.push(step.pid); noteEnded(agent, now); } catch { /* gone already, or not ours */ }
      }
      return ended;
    } catch { return []; }
  }
  const runWin = async () => {
    try {
      const procs = await (d.procs ? Promise.resolve(d.procs()) : winTable(noteListFailed(agent)));
      listed = procs;
      const steps = plan(procs).map((step) => ({ step, p: procs.find((x) => x.pid === step.pid) || null }))
        .filter(({ step, p }) => stillSelected(p, step) && p.created);   // no creation time, no proof of identity: left
      /* A test hands in its own ender (d.recheck does not apply on this path). Otherwise ONE PowerShell re-reads each
         planned pid and ends it only if its creation time and whole command line are still exactly what was listed,
         so a pid that exited and was reused in between is never touched. */
      const ended = [];
      if (d.end) {
        for (const { step, p } of steps) { try { await end(step.pid); ended.push(step.pid); noteEnded(agent, p); } catch { /* gone */ } }
        return ended;
      }
      if (!steps.length) return ended;
      note(agentKey(agent) + ' ending ' + steps.map(({ p }) => p.pid + '@' + p.created).join(' '));   // written first: a crash below still leaves the plan
      const planJson = JSON.stringify(steps.map(({ p }) => ({ pid: p.pid, created: p.created, command: p.command })));
      let out = '';
      try { out = await runPs(WIN_END, planJson, 30000); } catch (e) { note(agentKey(agent) + ' could not end processes: ' + String((e && e.message) || e).slice(0, 200)); return ended; }
      for (const m of String(out).matchAll(/^failed (\d+) (.*)$/gm)) note(agentKey(agent) + ' could not end pid ' + m[1] + ': ' + m[2].slice(0, 200));
      if (!/^ended \d+/m.test(out)) note(agentKey(agent) + ' ended none of ' + steps.length + ' planned');
      for (const m of String(out || '').matchAll(/^ended (\d+)\s*$/gm)) {
        const pid = Number(m[1]);
        ended.push(pid);
        noteEnded(agent, steps.find(({ p }) => p.pid === pid).p);
      }
      return ended;
    } catch { return []; }
  };
  return runWin();
}

/**
 * The config path for ONE agent launch, or null. Sync and NEVER throws: it sits
 * in the launch path, and no answer here may cost an agent its start.
 *
 * 🔑 NOT INSTALLED YET IS NOT A FAILURE. Unless asked not to (`install: false`,
 * as the Mac shim does), it starts the one-time install in the background and
 * answers null, so this launch goes ahead without a browser and
 * the agent's next (re)launch picks it up. The board starts the same install at
 * boot, so on a normal machine it is long done before the first agent is made.
 */
function launchConfig(opts) {
  const o = opts || {};
  try {
    const platform = o.platform || process.platform;
    if (platform !== 'win32' && !SHELL_PLATFORMS.has(platform)) return null;
    if (disabled(o.env)) return null;
    if (inTestRunUnsandboxed()) return null;   // kosmos#8929
    const byPath = SHELL_PLATFORMS.has(platform);   // a shell by path: the Mac, and Linux since kosmos#10376
    const key = shellKey(platform, o.arch);
    if (!isInstalled() || (byPath && !shellInstalled(key))) {
      if (o.install !== false) kickInstall({ platform, arch: o.arch });
      return null;
    }
    // The browser's output goes only into a folder of ours (engine/privatedir.js); otherwise no config this time, said once.
    if (!require('./privatedir').ownedDir(outputRoot())) {
      if (!outputRefusedSaid) { outputRefusedSaid = true; console.warn('Kosmos: agents get no browser for now: its temporary folder (' + outputRoot() + ') is not a private folder of this account'); }
      return null;
    }
    /* kosmos#10970: Edge's launch file first. If it cannot be written, the agent still gets its browser, as before this
       change (the hub tab can then appear again); a browser is never lost over it. */
    let edgeLaunch;
    if (!byPath) {
      try { const f = edgeLaunchPath(); if (writeConfigIfNeeded(f, JSON.stringify(edgeLaunchFor(), null, 2) + '\n')) edgeLaunch = f; }
      catch { /* see above */ }
    }
    const text = JSON.stringify(configFor({
      node: o.node || process.execPath, cli: cliPath(), outputDir: outputDir(o.agent),
      platform, executablePath: byPath ? shellExe(key) : undefined, edgeLaunch,
    }), null, 2) + '\n';
    /* kosmos#8928 slice 2: an agent's first launch (its output folder did not exist yet) has had no session that could
       have left a server, so it sweeps nothing. Every later launch sweeps (on a Mac, within its 2 s budget). On Linux the
       sweep does nothing (agent-browser-config.js passes live only on a Mac) until it is measured there (kosmos#10376). */
    let hadSession = false;
    if (o.agent) { try { hadSession = fs.existsSync(outputDir(o.agent)); fs.mkdirSync(outputDir(o.agent), { recursive: true }); } catch { /* the server can still make it; never costs the browser */ } }   // kosmos#8928
    if (o.agent && hadSession) {
      try { const r = endOrphanedServers(o.agent, Object.assign({ platform, node: o.node || process.execPath }, o.orphans)); if (r && r.catch) r.catch(() => {}); }
      catch { /* a sweep never costs the launch its config */ }
    }
    const file = configPath(o.agent);
    return writeConfigIfNeeded(file, text) ? file : null;
  } catch { return null; }
}

let inflight = null;
/** Start the install if it is not running; never throws, never rejects. Skipped
    under `node --test`, so no suite ever downloads anything by accident. A call
    while one is in flight gets that one's promise, whatever its own opts. */
function kickInstall(opts) {
  if (process.env.NODE_TEST_CONTEXT && !(opts && opts.force)) return null;
  if (!inflight) {
    const o = opts || {};
    const platform = o.platform || process.platform;
    const byPath = SHELL_PLATFORMS.has(platform);
    const key = shellKey(platform, o.arch);
    /* kosmos#10376: a computer with no pinned shell (Linux arm64) is told so, and does not fetch the server tree for a
       browser it can never get. */
    if (byPath && !shellBuild(key)) return Promise.resolve({ ok: false, terminal: true, because: noBuildBecause(key) });
    inflight = ensureInstalled(o)
      .then((r) => (byPath && r.ok ? ensureShell(Object.assign({}, o, { platform, arch: key })) : r))
      .catch((e) => ({ ok: false, because: String((e && e.message) || e) }))
      .finally(() => { inflight = null; });
  }
  return inflight;
}

const execP = (file, args, o) => new Promise((resolve, reject) => {
  execFile(file, args, o, (err, stdout) => (err ? reject(err) : resolve(String(stdout || ''))));
});

/**
 * Install the pinned tree once. Resolves { ok, already?, because? }; never throws.
 *
 * Download -> verify sha512 -> unpack each package into a private staging tree ->
 * PROVE (the server answers `--version` with the pinned version) -> write the
 * marker -> swap the finished tree in whole. The marker is written BEFORE the
 * swap, so a tree that exists under its final name is always a complete, proven
 * one; a crash anywhere earlier leaves only a staging folder.
 *
 * 📌 PER-PROCESS STAGING, the same rule runners.install states: every supervisor
 * at logon may try this at once, and the in-memory guard cannot see across
 * processes. The first swap wins; a loser finds a proven tree and throws its own
 * copy away.
 */
async function ensureInstalled(opts) {
  const o = opts || {};
  if (isInstalled()) return { ok: true, already: true };
  const doDownload = o.download || ((url, file) => runners.download(url, file, { receivedBytes: 0 }));
  const integrityOf = o.integrityOf || runners.fileIntegrity;
  const unpack = o.unpack || ((tgz, dest) => execP(runners.tarBin(), ['-xzf', tgz, '--strip-components', '1', '-C', dest], { timeout: 120000 }));
  const prove = o.prove || ((cli) => execP(o.node || process.execPath, [cli, '--version'], { timeout: 60000, windowsHide: true }));

  const home = homeDir();
  const staging = path.join(home, '.staging-' + process.pid + '-' + Date.now());
  try {
    fs.mkdirSync(staging, { recursive: true });
    for (const p of PIN.packages) {
      const tgz = path.join(staging, p.url.split('/').pop());
      await doDownload(p.url, tgz);
      const got = await integrityOf(tgz);
      if (got !== p.integrity) throw new Error(p.name + ' did not match its pinned checksum, so it was not used');
      const dest = path.join(staging, 'tree', 'node_modules', ...p.name.split('/'));
      fs.mkdirSync(dest, { recursive: true });
      await unpack(tgz, dest);
      fs.rmSync(tgz, { force: true });
    }
    const stagedCli = path.join(staging, 'tree', 'node_modules', '@playwright', 'mcp', 'cli.js');
    const said = await prove(stagedCli);
    if (!said.includes(PIN.version)) throw new Error('the browser server did not answer with its version');
    fs.writeFileSync(path.join(staging, 'tree', '.verified'), stamp() + '\n');
    if (isInstalled()) return { ok: true, already: true };   // another process won
    fs.rmSync(treeDir(), { recursive: true, force: true });  // an unproven leftover, never a live tree
    fs.renameSync(path.join(staging, 'tree'), treeDir());
    return { ok: isInstalled() };
  } catch (e) {
    if (isInstalled()) return { ok: true, already: true };
    return { ok: false, because: String((e && e.message) || e) };
  } finally {
    try { fs.rmSync(staging, { recursive: true, force: true }); } catch { /* best effort */ }
  }
}

/* Mostly one browser install at a time, across processes: a lock file holding
   the owner's pid, which the owner touches every LOCK_BEAT_MS while it works. It
   is taken over only when its owner is gone OR its heartbeat stopped for
   LOCK_STALE_MS, so a dead owner whose pid was reused cannot hold it forever.
   ⚠️ It is not airtight: two takers of one stale lock, or a Mac that slept through
   a live owner's heartbeat, can leave two installers running. ensureShell
   re-checks for an installed shell after taking the lock and again just before
   its swap; both installers write the same pinned, checksum-verified bytes. */
const LOCK_BEAT_MS = 60 * 1000;
const LOCK_STALE_MS = 5 * 60 * 1000;
function lockPath() { return path.join(homeDir(), '.shell-install.lock'); }
function pidAlive(pid) {
  if (!(pid > 0)) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return !!(e && e.code === 'EPERM'); }
}
let beat = null;
let lockError = '';
function takeLock() {
  lockError = '';
  try { fs.mkdirSync(homeDir(), { recursive: true }); } catch (e) { lockError = String((e && e.message) || e); return false; }
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const fd = fs.openSync(lockPath(), 'wx');
      try { fs.writeSync(fd, String(process.pid)); } catch (w) {
        try { fs.closeSync(fd); } catch { /* already closed */ }
        try { fs.rmSync(lockPath(), { force: true }); } catch { /* best effort */ }
        lockError = String((w && w.message) || w);
        return false;
      }
      fs.closeSync(fd);
      /* Touches whatever is at lockPath(): after another process takes this lock over,
         that is its lock, which this only ever makes look fresher, never stale. */
      beat = setInterval(() => { try { const t = new Date(); fs.utimesSync(lockPath(), t, t); } catch { /* gone */ } }, LOCK_BEAT_MS);
      if (beat.unref) beat.unref();
      return true;
    } catch (e) {
      if (!e || e.code !== 'EEXIST') { lockError = String((e && e.message) || e); return false; }
      let owner = 0; let quiet = 0;
      try { owner = parseInt(fs.readFileSync(lockPath(), 'utf8'), 10); quiet = Date.now() - fs.statSync(lockPath()).mtimeMs; } catch { /* raced away */ }
      /* A pid that cannot be read (a lock created a moment ago, before its owner
         wrote the pid) counts as alive: only a valid pid that is gone, or a stale
         heartbeat, frees the lock. */
      /* Our own pid on a lock we do not hold is a leftover from before a restart
         (launchd can hand a new board its old pid). */
      const ownerAlive = owner === process.pid ? !!beat : (owner > 0 ? pidAlive(owner) : true);
      if (ownerAlive && quiet < LOCK_STALE_MS) { lockError = 'another browser install is already running'; return false; }
      /* Move a stale lock aside, then try to create ours again. */
      const mine = lockPath() + '.stale-' + process.pid;
      try { fs.renameSync(lockPath(), mine); } catch { /* another taker won; try once more */ }
      try { fs.rmSync(mine, { force: true }); } catch { /* best effort */ }
    }
  }
  lockError = lockError || 'another browser install is already running';
  return false;
}
function dropLock() {
  if (beat) { clearInterval(beat); beat = null; }
  try { if (parseInt(fs.readFileSync(lockPath(), 'utf8'), 10) === process.pid) fs.rmSync(lockPath(), { force: true }); } catch { /* not ours or gone */ }
}

/* Remove what an interrupted install left: staging folders whose owner pid is
   gone (named `.staging-<pid>-<ms>` and `.shell-staging-<pid>-<ms>`). Old shell
   versions are pruned to the pinned one plus the highest other, so an agent
   still running under the previous release keeps the browser its config names. */
function sweepLeftovers() {
  const home = homeDir();
  let names = [];
  try { names = fs.readdirSync(home); } catch { return; }
  for (const n of names) {
    const m = /^\.(?:shell-)?staging-(\d+)-\d+$/.exec(n);
    /* Our own pid counts as gone here: this runs before this install makes its
       staging folder, so one with our pid is from before a restart. */
    if (m && (Number(m[1]) === process.pid || !pidAlive(Number(m[1])))) {
      try { fs.rmSync(path.join(home, n), { recursive: true, force: true }); } catch { /* best effort */ }
    }
  }
  /* Only version-named folders count (a Finder .DS_Store is not a version), and
     the one kept is the highest other version, by version order. */
  const shells = shellsDir();
  const parts = (v) => v.split('.').map(Number);
  const cmp = (a, b) => {
    const x = parts(a); const y = parts(b);
    for (let i = 0; i < Math.max(x.length, y.length); i += 1) {
      if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0);
    }
    return 0;
  };
  try {
    const others = fs.readdirSync(shells)
      .filter((v) => v !== SHELL.version && /^\d+(\.\d+)+$/.test(v) && fs.statSync(path.join(shells, v)).isDirectory())
      .sort((a, b) => cmp(b, a));
    for (const v of others.slice(1)) {
      try { fs.rmSync(path.join(shells, v), { recursive: true, force: true }); } catch { /* best effort */ }
    }
  } catch { /* no shells folder yet, or one vanished mid-listing: prune nothing */ }
}

/* Which unpacker a shell key uses, from one table: python3 on Linux (LINUX_UNZIP below; Ubuntu's cloud image has it,
   not always unzip), ditto on a Mac (it keeps the bundle's symlinks and modes). `run` is a seam for the tests. */
function unzipperFor(key, run) {
  const exec = run || execP;
  const linux = String(key).startsWith('linux-');
  const file = linux ? 'python3' : '/usr/bin/ditto';
  return (zip, dest) => exec(file, linux ? ['-I', '-c', LINUX_UNZIP, zip, dest] : ['-x', '-k', zip, dest], { timeout: 300000 });
}
unzipperFor.tool = (key) => (String(key).startsWith('linux-') ? 'python3' : '/usr/bin/ditto');
const noBuildBecause = (key) => (String(key).startsWith('linux-')
  ? 'no pinned browser for this computer: the agents\' browser on Linux needs an x64 (Intel or AMD) processor, and this one is ' + String(key).slice(6)
  : 'no pinned browser for this Mac CPU (' + key + ')');
/* kosmos#10376: the Linux shell's zip: every member stays inside dest, and each keeps its Unix mode bits, so the shell
   stays executable. A link member is refused (the pinned zip has none: 287 plain files, measured 2026-12-07). */
const LINUX_UNZIP = [
  'import os, sys, zipfile',
  'zp, dest = sys.argv[1], os.path.realpath(sys.argv[2])',
  'with zipfile.ZipFile(zp) as z:',
  '    for m in z.infolist():',
  '        out = os.path.realpath(os.path.join(dest, m.filename))',
  '        if out != dest and not out.startswith(dest + os.sep): sys.exit("refused: " + m.filename + " is outside the folder")',
  '        if ((m.external_attr >> 16) & 0o170000) == 0o120000: sys.exit("refused: " + m.filename + " is a link")',
  '        got = z.extract(m, dest)',
  '        mode = (m.external_attr >> 16) & 0o777',
  '        if mode and not m.is_dir(): os.chmod(got, mode)',
].join('\n');
/* The sonames the pinned Linux shell names in its ELF NEEDED list (read with llvm-objdump -p on 2026-12-07), less
   the C library's own loader. linuxMissingLibs checks them against `ldconfig -p` before any download. */
const LINUX_SHELL_LIBS = Object.freeze(['libdl.so.2', 'libpthread.so.0', 'libglib-2.0.so.0', 'libgobject-2.0.so.0',
  'libnspr4.so', 'libnss3.so', 'libnssutil3.so', 'libgio-2.0.so.0', 'libatk-1.0.so.0', 'libatk-bridge-2.0.so.0',
  'libdbus-1.so.3', 'libm.so.6', 'libX11.so.6', 'libXcomposite.so.1', 'libXdamage.so.1', 'libXext.so.6',
  'libXfixes.so.3', 'libXrandr.so.2', 'libgbm.so.1', 'libexpat.so.1', 'libxcb.so.1', 'libxkbcommon.so.0',
  'libudev.so.1', 'libasound.so.2', 'libatspi.so.0', 'libgcc_s.so.1', 'libc.so.6']);
/* The listed sonames `ldconfig -p` does not name, or null when it cannot be read (then nothing is decided here).
   `read` is a seam for the tests. */
async function linuxMissingLibs(read) {
  let text = null;
  const tries = read ? [read] : ['/sbin/ldconfig', '/usr/sbin/ldconfig'].map((f) => () => execP(f, ['-p'], { timeout: 30000 }));
  for (const t of tries) { try { text = String(await t()); break; } catch { /* the next, or none */ } }
  if (text === null || !/=>/.test(text)) return null;
  const have = new Set(text.split('\n').map((l) => l.trim().split(/\s/)[0]).filter(Boolean));
  return LINUX_SHELL_LIBS.filter((l) => !have.has(l));
}
const missingLibBecause = (libs) => 'the agents\' browser needs ' + libs + ', which this computer does not have. On Ubuntu 24.04 (a Kosmos Cloud computer), add what it needs with: sudo apt-get install -y ' + LINUX_SHELL_PACKAGES.join(' ') + '; on another system, install the packages that provide them. Then restart Kosmos';
/* The Ubuntu 24.04 packages for the shared libraries the pinned Linux shell names (read from its ELF NEEDED list on
   2026-12-07). libc, libm and libgcc come with every system; glib, dbus, expat and udev are on Ubuntu's server image but
   listed anyway, since a container or a minimal install may lack them and the apt line must cover every library the
   check above can name. fontconfig and one font family come first: the shell starts without them, but a page then
   draws no readable text. */
const LINUX_SHELL_PACKAGES = Object.freeze(['libfontconfig1', 'fonts-liberation', 'libglib2.0-0t64', 'libdbus-1-3', 'libexpat1', 'libudev1', 'libnss3', 'libnspr4', 'libatk1.0-0t64', 'libatk-bridge2.0-0t64', 'libatspi2.0-0t64',
  'libx11-6', 'libxcb1', 'libxcomposite1', 'libxdamage1', 'libxext6', 'libxfixes3', 'libxrandr2', 'libxkbcommon0',
  'libgbm1', 'libasound2t64']);

const sha256Of = (file) => new Promise((resolve, reject) => {
  const h = require('node:crypto').createHash('sha256');
  fs.createReadStream(file).on('data', (c) => h.update(c)).on('end', () => resolve(h.digest('hex'))).on('error', reject);
});

/**
 * Install this computer's pinned `chrome-headless-shell` once (a Mac, or Linux x64). Resolves { ok, already?,
 * because? }; never throws. The same order as ensureInstalled: download -> check
 * the pinned sha256 -> unpack into private staging (`ditto` on a Mac, which keeps the
 * bundle's symlinks and modes; python3 on Linux, unzipperFor) -> PROVE (the shell answers `--version` with the
 * pinned version) -> marker -> swap in whole.
 */
async function ensureShell(opts) {
  const o = opts || {};
  const arch = o.arch || shellKey();
  const build = shellBuild(arch);
  if (!build) return { ok: false, terminal: true, because: noBuildBecause(arch) };
  if (shellInstalled(arch)) return { ok: true, already: true };
  /* kosmos#10376: on Linux, the system libraries the shell needs are checked BEFORE the 120 MB download, so a computer
     without them is told what to add and does not fetch (and throw away) the browser at every board start. Only when no
     shell is installed yet, and only from the system's library cache: with LD_LIBRARY_PATH set (libraries the cache does
     not list), or a list that cannot be read, it goes ahead and the proof below decides. */
  if (arch.startsWith('linux-') && !(o.env || process.env).LD_LIBRARY_PATH) {
    const missing = await linuxMissingLibs(o.ldconfig);
    if (missing && missing.length) return { ok: false, terminal: true, because: missingLibBecause(missing.join(', ')) };
  }
  if (!takeLock()) return { ok: false, because: lockError };
  /* Another installer may have finished between the check above and the lock. */
  if (shellInstalled(arch)) { dropLock(); return { ok: true, already: true }; }
  const doDownload = o.download || ((url, file) => runners.download(url, file, { receivedBytes: 0 }));
  const hashOf = o.sha256Of || sha256Of;
  const unzip = o.unzip || unzipperFor(arch, o.run);
  const prove = o.proveShell || ((exe) => execP(exe, ['--version'], { timeout: 60000 }));

  const staging = path.join(homeDir(), '.shell-staging-' + process.pid + '-' + Date.now());
  /* Which step failed: anything after 'download' happened to bytes that arrived
     whole, so it will not fix itself by downloading again. */
  let stage = 'download';
  try {
    sweepLeftovers();
    fs.mkdirSync(staging, { recursive: true });
    const zip = path.join(staging, build.url.split('/').pop());
    await doDownload(build.url, zip);
    /* A body of the wrong size (a cut download) is a network problem, retried as
       one; only the right size with the wrong hash is a checksum mismatch. */
    const size = fs.statSync(zip).size;
    const want = o.expectBytes || build.bytes;   // expectBytes: a test seam; production uses the pin
    if (size !== want) throw new Error('the browser download was ' + size + ' bytes, not the ' + want + ' expected; it was not used');
    stage = 'verify';
    if ((await hashOf(zip)) !== build.sha256) throw new Error('the browser download did not match its pinned checksum, so it was not used');
    stage = 'unpack';
    const tree = path.join(staging, 'tree');
    fs.mkdirSync(tree, { recursive: true });
    try { await unzip(zip, tree); } catch (e) {
      /* kosmos#10376: no python3 on this Linux computer will not fix itself; say it once rather than download again. */
      if (e && e.code === 'ENOENT' && arch.startsWith('linux-')) return { ok: false, terminal: true, afterDownload: true, because: 'the agents\' browser needs ' + unzipperFor.tool(arch) + ' to unpack, which this computer does not have. Install it, then restart Kosmos' };
      throw e;
    }
    fs.rmSync(zip, { force: true });
    stage = 'prove';
    let said;
    try { said = await prove(path.join(tree, build.folder, 'chrome-headless-shell')); } catch (e) {
      /* kosmos#10376: on Linux the shell needs system libraries a minimal install may lack. That will not fix itself,
         so it is said once, with the packages to add, and not retried. */
      const lib = (String((e && e.message) || e).match(/error while loading shared libraries: (\S+?):/) || [])[1];
      if (lib) return { ok: false, terminal: true, afterDownload: true, because: missingLibBecause(lib) };
      /* A Linux computer that cannot start the shell at all (no glibc x64 loader, as on Alpine) will not fix itself
         either. On a Mac a missing file here is left to the retry, as before. */
      const exe = path.join(tree, build.folder, 'chrome-headless-shell');
      if (e && e.code === 'ENOENT' && arch.startsWith('linux-') && fs.existsSync(exe)) return { ok: false, terminal: true, afterDownload: true, because: 'this computer cannot start the agents\' browser: it needs a 64-bit Intel or AMD Linux with glibc, such as Ubuntu' };
      throw e;
    }
    if (!said.includes(SHELL.version)) throw new Error('the browser did not answer with its version');
    fs.writeFileSync(path.join(tree, '.verified'), shellStamp(arch) + '\n');
    fs.mkdirSync(path.dirname(shellDir(arch)), { recursive: true });
    /* Checked again just before the swap; a folder without its marker is removed. */
    if (shellInstalled(arch)) return { ok: true, already: true };
    fs.rmSync(shellDir(arch), { recursive: true, force: true });
    fs.renameSync(tree, shellDir(arch));
    return { ok: shellInstalled(arch) };
  } catch (e) {
    if (shellInstalled(arch)) return { ok: true, already: true };
    return { ok: false, because: String((e && e.message) || e), afterDownload: stage !== 'download' };
  } finally {
    try { fs.rmSync(staging, { recursive: true, force: true }); } catch { /* best effort */ }
    dropLock();
  }
}

/**
 * The board's Mac and Linux install: kick it, and if it fails, say why and try again later,
 * backing off from RETRY_FIRST_MS to RETRY_MAX_MS. A login-time download that
 * meets no network would otherwise leave every agent without a browser until the
 * next board start. Timers are unref'd, so this never keeps a process alive.
 * Returns a stop function. It stops, until the next board start, at:
 *   - success;
 *   - the operator's opt-out, or AGENT_WORKFORCE_DRY_RUN=1 (a sandboxed board);
 *   - no pinned browser for this computer's CPU (or Linux without python3, or a missing system library);
 *   - STUCK_GIVE_UP failures in a row after a complete download;
 *   - MAX_ATTEMPTS attempts this run, whatever the cause.
 */
const RETRY_FIRST_MS = 60 * 1000;
const RETRY_MAX_MS = 60 * 60 * 1000;
/* A failure after the bytes arrived whole (the checksum, the unpack, the shell not
   answering its version) will not fix itself, and each try downloads about 100 MB
   again, so give up after this many in a row and say so. */
const STUCK_GIVE_UP = 3;
/* A ceiling on attempts per board run whatever the cause (a download that keeps
   arriving at the wrong size counts as a network problem and never trips the
   give-up above). With the backoff this is about a day of trying. */
const MAX_ATTEMPTS = 24;
function installWithRetry(opts) {
  const o = opts || {};
  const log = o.log || ((line) => console.log(line));
  const kick = o.kick || kickInstall;
  let delay = o.firstDelayMs || RETRY_FIRST_MS;
  let timer = null; let stopped = false; let stuck = 0; let retried = false; let attempts = 0; let swept = false;
  const schedule = o.schedule || ((fn, ms) => { const t = setTimeout(fn, ms); if (t.unref) t.unref(); return t; });
  /* Every run of the body is guarded, the first and the scheduled retries alike: a
     throwing log must not escape the board's call or a timer. */
  const attempt = () => { try { attemptOnce(); } catch { /* never fatal */ } };
  const attemptOnce = () => {
    if (stopped) return;
    if (disabled(o.env)) { log('agent browser: off (opt-out); not installing'); return; }
    /* A sandboxed board (the browser-check harness sets AGENT_WORKFORCE_DRY_RUN=1)
       must not download a browser into the real runners folder. */
    if ((o.env || process.env).AGENT_WORKFORCE_DRY_RUN === '1') return;
    /* Once, behind the same gates: a server-tree staging folder left by a killed
       install is otherwise only swept when a shell install actually runs. Only dead
       owners' folders and old versions go, so it needs no lock. */
    if (!swept) { swept = true; try { sweepLeftovers(); } catch { /* never fatal */ } }
    if (attempts >= (o.maxAttempts || MAX_ATTEMPTS)) {
      log('agent browser: ' + attempts + ' attempts this run without an install; not trying again until the board restarts');
      return;
    }
    attempts += 1;
    const p = kick({ platform: o.platform, arch: o.arch });
    if (!p) return;
    p.then((r) => {
      if (stopped) return;
      /* Logged whenever an install actually happened (first try or after retries), so
         the board log shows the browser landed; an already-present one stays quiet. */
      if (r && r.ok) { if (!r.already || retried) log('agent browser: installed'); return; }
      if (r && r.terminal) {
        log('agent browser: ' + r.because + '; not trying again');
        return;
      }
      stuck = r && r.afterDownload ? stuck + 1 : 0;
      if (stuck >= STUCK_GIVE_UP) {
        log('agent browser: the install failed after a complete download ' + stuck + ' times in a row (' + r.because + '); not trying again until the board restarts');
        return;
      }
      const wait = delay;
      delay = Math.min(delay * 2, o.maxDelayMs || RETRY_MAX_MS);
      retried = true;
      timer = schedule(attempt, wait);   // scheduled before the log, so a throwing log cannot end the retries
      log('agent browser: install did not finish (' + ((r && r.because) || 'unknown') + '); trying again in ' + Math.round(wait / 1000) + 's');
    }).catch(() => { /* a throwing log must not become an unhandled rejection */ });
  };
  attempt();
  return () => { stopped = true; if (timer) clearTimeout(timer); };
}

module.exports = {
  inKtRunRoot,   // kosmos#8929
  PIN, SHELL, SERVER_NAME, EDGE_FEATURES, edgeLaunchFor, edgeLaunchPath, shellKey, outputName, LINUX_UNZIP, LINUX_SHELL_PACKAGES, LINUX_SHELL_LIBS, unzipperFor, configFor, launchConfig, ensureInstalled, ensureShell, kickInstall, isInstalled,
  installWithRetry, hostArch, shellInstalled, shellExe, shellDir, homeDir, treeDir, cliPath, configPath, outputDir, agentKey, orphanedServers, endingOrder, endOrphanedServers, defaultEnd, endablePid, parseTable, WIN_END, WIN_TABLE, psArgs,
  optOutPath, lockPath, disabled,
};
