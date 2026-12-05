#!/usr/bin/env node
'use strict';
/**
 * kosmos#9942: print every folder a board started with THIS environment would read and write, and where each comes
 * from, so a tester can see that a throwaway board is truly separate (or where it is not) BEFORE starting anything.
 *
 *   node tools/print-roots.js            (run it with exactly the environment the board will get)
 *   node tools/print-roots.js --json
 *
 * Read-only: it asks the engine's own pure resolvers (store.dataRootFor, store.workersRootFor, win32anchor.anchorDir,
 * win32job.taskFilePath, the Mac launch folder and the Linux unit folder) and writes nothing, starts nothing and reads
 * no task, so it is safe to run beside a live board.
 *
 * Each folder is also resolved with every AGENT_WORKFORCE_* variable removed (the product's own folders). A folder that
 * comes out the same both ways while this environment sets any of them is the real install's, and is flagged: that is
 * the half-sandboxed state engine/sandbox.js refuses for the four directories it knows, extended here to the folders it
 * does not check (the Windows update anchor, the agents' task files, the Claude account folder).
 *
 * Two Windows facts it states rather than guesses, because both have produced wrong test results:
 *   - agents' scheduled tasks always live in the ONE real Task Scheduler (\Kosmos\agent-<name>); a sandbox board's agents
 *     get real tasks too. Only where the board READS each task's file moves with AGENT_WORKFORCE_LAUNCH, to a folder
 *     nothing writes, so anything keyed on that file reads "no job" there (kosmos#9891);
 *   - with no AGENT_WORKFORCE_DATA, the update anchor follows LOCALAPPDATA. A Kosmos.exe started with a redirected
 *     LOCALAPPDATA hands off to the INSTALLED copy, which re-registers the real board tasks against that anchor
 *     (kosmos#9985), so never launch Kosmos.exe with a changed LOCALAPPDATA to test.
 */
const fs = require('node:fs');   // review 5: read-only (realpath, a size)
const os = require('node:os');
const path = require('node:path');

const ENGINE = path.join(__dirname, '..', 'engine');
const store = require(path.join(ENGINE, 'store'));

const SANDBOX_VARS = ['AGENT_WORKFORCE_DATA', 'AGENT_WORKFORCE_PROJECTS', 'AGENT_WORKFORCE_WORKERS', 'AGENT_WORKFORCE_LAUNCH', 'AGENT_WORKFORCE_HOME'];

/* The account's own profile folder, from the system's user record, not from HOME or USERPROFILE (which a sandbox may
   point elsewhere; win32job.accountHome reads it the same way, #9557). */
function accountProfile() {
  try { const h = os.userInfo().homedir; if (h) return h; } catch { /* below */ }
  return os.homedir();
}

/* The product's own environment for this account: no AGENT_WORKFORCE_* variable, and the folder variables a sandbox
   may move (HOME, USERPROFILE, LOCALAPPDATA, APPDATA, CLAUDE_CONFIG_DIR) back at the account's defaults. */
function withoutSandbox(env) {
  const e = { ...env };
  for (const k of Object.keys(e)) if (/^AGENT_WORKFORCE_/i.test(k)) delete e[k];
  delete e.CLAUDE_CONFIG_DIR;
  const profile = accountProfile();
  e.HOME = profile;
  e.USERPROFILE = profile;
  e.LOCALAPPDATA = path.win32.join(profile, 'AppData', 'Local');
  e.APPDATA = path.win32.join(profile, 'AppData', 'Roaming');
  return e;
}

/* The folders for one environment. Pure: reads only `env`, `platform` and `accountHome` (the home the board's own
   os.homedir() would answer under this environment; the product's profile for the real baseline). */
function rootsFor(env, platform = process.platform, osHome = os.homedir(), profile = accountProfile()) {
  /* Review 1: each folder with the home the ENGINE uses for it, not one home for all. store and create (data, agents'
     folders, the Mac launch folder) take AGENT_WORKFORCE_HOME, else os.homedir(); projects.projectsRoot, the board's
     win32anchor.anchorDir calls and linuxjob's default unit folder take os.homedir() alone (USERPROFILE on Windows,
     HOME elsewhere). An AGENT_WORKFORCE_HOME-only sandbox therefore keeps the REAL projects and anchor
     (win32board.js says so too), and this must show it. */
  const kosmosHome = env.AGENT_WORKFORCE_HOME || osHome;
  const j = platform === 'win32' ? path.win32 : path.posix;
  const out = [];
  const add = (key, label, value, source) => out.push({ key, label, value, source });
  add('data', 'data store', (() => { try { return store.dataRootFor(platform, kosmosHome, env); } catch (e) { return 'unresolved (' + (e && e.message) + ')'; } })(),
    env.AGENT_WORKFORCE_DATA ? 'AGENT_WORKFORCE_DATA' : env.AGENT_WORKFORCE_HOME ? 'AGENT_WORKFORCE_HOME' : 'the default');
  add('workers', "agents' folders", store.workersRootFor(env, kosmosHome, platform),
    env.AGENT_WORKFORCE_WORKERS ? 'AGENT_WORKFORCE_WORKERS' : env.AGENT_WORKFORCE_HOME ? 'AGENT_WORKFORCE_HOME' : 'the default');
  add('projects', 'projects', env.AGENT_WORKFORCE_PROJECTS || j.join(osHome, 'Kosmos', 'Projects'),
    env.AGENT_WORKFORCE_PROJECTS ? 'AGENT_WORKFORCE_PROJECTS' : 'the home (' + (platform === 'win32' ? 'USERPROFILE' : 'HOME') + '; AGENT_WORKFORCE_HOME does not move it)');
  if (platform === 'win32') {
    let anchor = null;
    try { anchor = require(path.join(ENGINE, 'win32anchor')).anchorDir('win32', osHome, env); } catch (e) { anchor = 'unresolved (' + (e && e.message) + ')'; }
    add('anchor', 'update anchor (node copy, engine pointer, boot shims)', anchor,
      env.AGENT_WORKFORCE_DATA ? 'AGENT_WORKFORCE_DATA' : env.AGENT_WORKFORCE_HOME ? 'AGENT_WORKFORCE_HOME (with USERPROFILE)' : env.LOCALAPPDATA ? 'LOCALAPPDATA' : 'the default');
    const taskRoot = env.AGENT_WORKFORCE_LAUNCH
      ? j.join(env.AGENT_WORKFORCE_LAUNCH, 'win32-tasks')
      : j.join(env.SystemRoot || env.SYSTEMROOT || 'C:\\Windows', 'System32', 'Tasks');
    add('taskfiles', "where the board READS each agent's task file", taskRoot,
      env.AGENT_WORKFORCE_LAUNCH ? 'AGENT_WORKFORCE_LAUNCH (a folder nothing writes: job-file reads say "no job", kosmos#9891)' : 'the default');
  } else if (platform === 'darwin') {
    add('launch', 'launch agents (each agent\'s plist)', env.AGENT_WORKFORCE_LAUNCH || j.join(kosmosHome, 'Library', 'LaunchAgents'),
      env.AGENT_WORKFORCE_LAUNCH ? 'AGENT_WORKFORCE_LAUNCH' : 'the default');
  } else {
    // Review 1: linuxjob.defaultSystemdDir: AGENT_WORKFORCE_SYSTEMD_DIR, else <LAUNCH>/systemd/user, else ~/.config/systemd/user.
    const unitDir = env.AGENT_WORKFORCE_SYSTEMD_DIR || (env.AGENT_WORKFORCE_LAUNCH ? j.join(env.AGENT_WORKFORCE_LAUNCH, 'systemd', 'user') : j.join(osHome, '.config', 'systemd', 'user'));
    add('launch', 'systemd user units', unitDir,
      env.AGENT_WORKFORCE_SYSTEMD_DIR ? 'AGENT_WORKFORCE_SYSTEMD_DIR' : env.AGENT_WORKFORCE_LAUNCH ? 'AGENT_WORKFORCE_LAUNCH' : 'the default');
  }
  /* Review 1: on Windows the agents run as scheduled tasks under the ACCOUNT, which start with the account's own
     profile, so the default Claude folder they use is the profile's whatever this environment's USERPROFILE says. */
  if (platform === 'win32') {
    add('claude', "the default Claude account's folder the agents use (they run as tasks under this account)", j.join(profile, '.claude'),
      "the account's own profile: a scheduled task does not inherit this environment's USERPROFILE");
  } else {
    /* Review 2: a default-account agent's plist (create.js) or unit (linuxjob.js) sets HOME to the Kosmos home and passes
       no CLAUDE_CONFIG_DIR, so the board's own CLAUDE_CONFIG_DIR never reaches it. */
    add('claude', "the default Claude account's folder the agents use", j.join(kosmosHome, '.claude'),
      'the agents\' HOME (AGENT_WORKFORCE_HOME, else HOME); the board\'s CLAUDE_CONFIG_DIR is not passed to them');
  }
  /* Review 4: the board's OWN home (os.homedir(): USERPROFILE on Windows, HOME elsewhere), which it reads whatever
     AGENT_WORKFORCE_HOME says: the import scan (discover.defaultScanRoots) walks it, and the agents' Claude-folder
     fallback (create.agentClaudeRoot) can read ~/.claude under it. A sandbox that moves AGENT_WORKFORCE_HOME but leaves
     this home real is not isolated. */
  add('board-home', "the board's own home (the import scan and the Claude-folder fallback read it)", osHome,
    platform === 'win32' ? 'USERPROFILE' : 'HOME');
  /* Review 2: on Windows the agents run as scheduled tasks, which carry NO environment. They get the board's folders only
     through the sandbox roots file (win32anchor ROOTS_KEYS: DATA, PROJECTS, WORKERS, AGENT_WORKFORCE_HOME), written only
     when AGENT_WORKFORCE_DATA is set; everything else they resolve from the account's own profile. So the agents' data,
     agents' folders and projects are listed again as the AGENTS see them. */
  if (platform === 'win32') {
    const agentEnv = { USERPROFILE: profile, HOME: profile, APPDATA: j.join(profile, 'AppData', 'Roaming'), LOCALAPPDATA: j.join(profile, 'AppData', 'Local') };
    if (env.AGENT_WORKFORCE_DATA) for (const k of ['AGENT_WORKFORCE_DATA', 'AGENT_WORKFORCE_PROJECTS', 'AGENT_WORKFORCE_WORKERS', 'AGENT_WORKFORCE_HOME']) if (env[k]) agentEnv[k] = env[k];
    const via = env.AGENT_WORKFORCE_DATA ? 'the sandbox roots file the board writes for its agents' : 'nothing: no AGENT_WORKFORCE_DATA, so no roots file, and a task carries no environment';
    const agentHome = agentEnv.AGENT_WORKFORCE_HOME || profile;
    add('agent-data', 'the AGENTS\' data store (as their tasks resolve it)', (() => { try { return store.dataRootFor('win32', agentHome, agentEnv); } catch (e) { return 'unresolved (' + (e && e.message) + ')'; } })(), via);
    add('agent-workers', 'the AGENTS\' folders (as their tasks resolve them)', store.workersRootFor(agentEnv, agentHome, 'win32'), via);
    add('agent-projects', 'the AGENTS\' projects (as their tasks resolve them)', agentEnv.AGENT_WORKFORCE_PROJECTS || j.join(profile, 'Kosmos', 'Projects'), via);
  }
  return out;
}

/* Review 1: one folder however it is spelled: separators, a trailing separator, "." and "..", and on Windows the case. */
function samePath(a, b, platform = process.platform) {
  const p = platform === 'win32' ? path.win32 : path.posix;
  const norm = (x) => {
    let s = String(x);
    /* Review 5: a link to a real folder is the real folder. Only when this platform's paths are being compared and the
       folder exists (read-only; nothing is created). */
    if (platform === process.platform) { try { s = fs.realpathSync.native(s); } catch { /* not there: compare as spelled */ } }
    s = p.normalize(s);
    if (platform === 'win32') s = s.replace(/\//g, '\\');
    // Review 5: Windows and the default Mac disk (APFS) both ignore case.
    if (platform === 'win32' || platform === 'darwin') s = s.toLowerCase();
    return s.length > 1 ? s.replace(/[\\/]+$/, '') : s;
  };
  return norm(a) === norm(b);
}

/* Review 5: a tmux binary given as AGENT_WORKFORCE_TMUX_BIN that is the real program (a full-size executable, not a small
   stub script) is the real fleet's server unless TMUX_TMPDIR gives it a socket folder of its own. Read-only: a size. */
/* Review 7: a TMUX_TMPDIR is a socket folder of the sandbox's OWN only when it sits inside one of the sandbox's own
   folders; one inherited from the person's shell (create.js and linuxjob.js pass it to the agents) is the real server's. */
function ownSocketDir(env) {
  const t = env.TMUX_TMPDIR;
  if (!t) return false;
  const own = SANDBOX_VARS.map((k) => env[k]).filter(Boolean);
  const norm = (x) => path.posix.normalize(String(x)).replace(/\/+$/, '');
  return own.some((d) => norm(t) === norm(d) || norm(t).startsWith(norm(d) + '/'));
}
/* Is AGENT_WORKFORCE_TMUX_BIN a small stub script (an existing FILE under 64 KB, named by a path)? Read-only. */
function tmuxStub(env) {
  const bin = env.AGENT_WORKFORCE_TMUX_BIN;
  if (!bin || !/[\\/]/.test(bin)) return false;   // review 7: a bare name runs the tmux on PATH, never a stub
  try { const st = fs.statSync(bin); return st.isFile() && st.size <= 64 * 1024; } catch { return false; }
}
/* Review 8: the Mac/Linux launcher marks a tmux it picked itself (KOSMOS_TMUX_BIN_PICKED=1, and PICKED_AS names the
   value it picked). Its pick is always a real tmux (a system one, or the bundled one), however small: an asdf-style shim
   is a small file too, so a launcher pick is never a stub (the engine/status.js rule). */
function launcherPick(env) {
  return env.KOSMOS_TMUX_BIN_PICKED === '1' && !!env.AGENT_WORKFORCE_TMUX_BIN
    && env.KOSMOS_TMUX_BIN_PICKED_AS === env.AGENT_WORKFORCE_TMUX_BIN;
}
/* Review 8: with the marker set at all, install/kosmos re-picks (it takes the value for an earlier launcher's pick), so
   a stub given over an inherited marker (a tester in an agent's pane inherits the server's environment) is swapped for
   the real tmux when the board is started through the CLI. */
function cliRepicks(env) { return env.KOSMOS_TMUX_BIN_PICKED === '1'; }
function realTmux(env) {
  if (ownSocketDir(env)) return false;   // its own socket folder, inside the sandbox: not the fleet's server
  if (cliRepicks(env)) return true;      // review 8: the launcher's pick, or its re-pick, is the real tmux
  /* Review 6/7: no stub, a bare name, a missing path or a full-size program all run a real tmux on the default socket.
     A small wrapper that itself calls the real tmux cannot be told apart: a stated limit. */
  return !tmuxStub(env);
}

function report(env = process.env, platform = process.platform) {
  /* What the board's os.homedir() answers under `env` (USERPROFILE on Windows, HOME elsewhere), and the account's own
     profile for the product's baseline. */
  const homeUnder = platform === 'win32' ? (env.USERPROFILE || os.homedir()) : (env.HOME || os.homedir());
  const mine = rootsFor(env, platform, homeUnder);
  const real = rootsFor(withoutSandbox(env), platform, accountProfile());
  const rows = mine.map((r) => {
    const productValue = (real.find((x) => x.key === r.key) || {}).value;
    return { ...r, realInstall: samePath(r.value, productValue, platform) };
  });
  /* Review 3: sandboxed when any AGENT_WORKFORCE_* is set OR any folder already differs from the product's (a sandbox
     that moves only USERPROFILE, APPDATA or LOCALAPPDATA sets none of them, and its agents still use the real folders). */
  // Review 5: any AGENT_WORKFORCE_* variable at all (e.g. only a tmux stub) also makes it a sandbox.
  /* Review 6: only the five folder variables (or a folder already moved) make it a sandbox: the Mac/Linux CLI exports
     AGENT_WORKFORCE_TMUX_BIN for the REAL board too (install/kosmos), so that one alone is the product. */
  // Review 7: a small tmux stub is also a sandbox's mark (the CLI only ever exports a real tmux program).
  // Review 8: ... unless the launcher picked it (a small shim the launcher chose is the real tmux).
  const sandboxed = SANDBOX_VARS.some((k) => env[k]) || rows.some((r) => !r.realInstall) || (tmuxStub(env) && !launcherPick(env));
  const notes = [];
  if (platform === 'win32') {
    notes.push('Scheduled tasks: always the one real Task Scheduler (\\Kosmos\\...). A sandbox board\'s agents get real tasks named after them, so in the default world a sandbox agent with a real agent\'s name REPLACES that agent\'s task: use names no real agent has.');
    if (!env.AGENT_WORKFORCE_DATA && env.LOCALAPPDATA) notes.push('The update anchor follows LOCALAPPDATA here. Never launch Kosmos.exe with a changed LOCALAPPDATA to test: it hands off to the installed copy, which re-registers the real board tasks against that anchor (kosmos#9985).');
  }
  if (platform !== 'win32' && cliRepicks(env) && !launcherPick(env)) {
    notes.push('KOSMOS_TMUX_BIN_PICKED=1 is set but does not name this tmux (inherited from an agent\'s pane?): started through the kosmos command, the board re-picks the REAL tmux over AGENT_WORKFORCE_TMUX_BIN. Unset KOSMOS_TMUX_BIN_PICKED and KOSMOS_TMUX_BIN_PICKED_AS to keep a stub.');
  }
  let sandboxVerdict = null;
  try { sandboxVerdict = require(path.join(ENGINE, 'sandbox')).audit(env); } catch { sandboxVerdict = null; }
  // Review 5: a folder that could not be resolved is never counted as isolated either.
  const flagged = sandboxed ? rows.filter((r) => r.realInstall || /^unresolved \(/.test(String(r.value))) : [];
  /* Review 3: the agents' terminal server (Mac/Linux): sandbox.audit's own verdict that tmux is not inert counts as a
     shared real folder, so a sandbox on the real tmux server is never called isolated. Review 5: so does a real tmux
     program given as the stub with no socket folder of its own. */
  if (sandboxed && platform !== 'win32' && ((sandboxVerdict && sandboxVerdict.tmuxInert === false) || realTmux(env))) {
    flagged.push({ key: 'tmux', label: 'the agents\' terminal server (tmux)', value: 'the real one', source: 'engine/sandbox.js audit: AGENT_WORKFORCE_TMUX_BIN is not a stub' });
  }
  return { platform, sandboxed, rows, flagged, notes, sandboxAudit: sandboxVerdict };
}

function print(r, write = (s) => process.stdout.write(s + '\n')) {
  write('Kosmos folders for this environment (' + r.platform + (r.sandboxed ? ', sandboxed' : ', the product\'s own') + '):');
  for (const row of r.rows) {
    const flag = r.sandboxed && row.realInstall ? '   <-- the REAL install\'s'
      : r.sandboxed && /^unresolved \(/.test(String(row.value)) ? '   <-- UNRESOLVED (not isolated)' : '';   // review 6
    write('  ' + row.label + ': ' + row.value + '  [' + row.source + ']' + flag);
  }
  for (const f of r.flagged) if (!r.rows.includes(f)) write('  ' + f.label + ': ' + f.value + '  [' + f.source + ']   <-- the REAL install\'s');
  for (const n of r.notes) write('  note: ' + n);
  if (r.sandboxed) {
    const n = r.flagged.length;
    write(n ? 'NOT ISOLATED: ' + n + (n === 1 ? ' of these folders is' : ' of these folders are') + ' the real install\'s (marked above).' : 'Isolated: none of these folders is the real install\'s.');
  }
}

if (require.main === module) {
  const r = report();
  if (process.argv.includes('--json')) process.stdout.write(JSON.stringify(r, null, 2) + '\n');
  else print(r);
  process.exitCode = r.sandboxed && r.flagged.length ? 1 : 0;
}

module.exports = { rootsFor, report, print, withoutSandbox, samePath, accountProfile, SANDBOX_VARS };
