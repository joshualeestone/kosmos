'use strict';

require('../test-support/tmpscope'); // kosmos#4273: this file's temp dirs, removed when it exits
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const nodePath = require('node:path');
const { mkTemp } = require('../test-support/tmpdir.js');

// ⚠️ SANDBOX BEFORE REQUIRING, because the module resolves its roots at load.
// This one matters more than usual: the thing under test MAKES DIRECTORIES,
// WRITES INSTRUCTION FILES and WRITES LAUNCHD JOBS. An unsandboxed run would
// litter the operator's real worker tree and `~/Library/LaunchAgents` with
// agents that then start on the next reboot.
// ⚠️ Fixture names are deliberately ones no real agent could have. The first
// version used `casey` -- which is a LIVE agent on this machine, with its own
// worker directory and running session. The sandbox held, so nothing happened;
// but a fixture that names a real agent means the day the sandbox slips, the
// test overwrites that agent's boot file instead of failing. Checking for
// leakage afterwards was also useless with that name, because the directory it
// would have created already existed for real reasons.
const SANDBOX = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'create-test-'));
process.env.AGENT_WORKFORCE_WORKERS = nodePath.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = nodePath.join(SANDBOX, 'LaunchAgents');
/* #5432: on Linux the agent's job is a systemd user unit, kept in this sandbox too. Without it a sandboxed board refuses
   every systemd call (linuxjob: it never acts on a real unit by name from a sandbox), so every create here ended partial on
   a Linux runner. With it, create's systemctl calls go through this file's own runner seam, as its launchctl calls do. */
process.env.AGENT_WORKFORCE_SYSTEMD_DIR = nodePath.join(SANDBOX, 'systemd-user');
/* ⚠️ AND A SANDBOXED HOME, because `setAccount` asks `accounts.js` which
   accounts exist, and `accounts.js` resolves its home at REQUIRE time. Without
   this the account tests would read the operator's real `~/.claude*` -- so they
   would pass or fail depending on whose machine ran them, which is not a test.
   (`create.js` keeps using `os.homedir()` for the plist's own HOME variable;
   that is the agent's real home and is deliberately not sandboxed here.) */
process.env.AGENT_WORKFORCE_HOME = nodePath.join(SANDBOX, 'home');
// ⚠️ AND THE SUPPORT ROOT, which is where the SHARED supervisor is installed.
// Without it these tests wrote into the operator's real
// `~/Library/Application Support/AgentWorkforce`, and the refresh test
// deliberately overwrote the live supervisor with a one-line comment before
// putting it back. An interrupted run would have left every created agent's
// launchd job pointing at a file that is a comment: bash exits at once,
// KeepAlive respawns it every thirty seconds forever. That is word for word the
// harm this branch exists to prevent, manufactured by its own test, and nothing
// cleaned that path up because it was outside the sandbox.
//
// It also made two assertions vacuous: `existsSync(supervisorPath())` passed off
// a PREVIOUS run's leftovers whatever this creation did.
process.env.AGENT_WORKFORCE_DATA = nodePath.join(SANDBOX, 'support');
// ⚠️ AND THE FOURTH ROOT, added the day creation started answering Claude
// Code's trust question. Without it every successful creation in this suite
// READ AND REWROTE THE OPERATOR'S OWN ~/.claude.json — a 100KB file holding
// their account, their MCP servers and 22 projects' settings — adding a
// trusted entry for a fixture directory in /var/folders that will not exist an
// hour later. Three roots sandboxed and one live is the exact shape of the
// last time this went wrong.
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = nodePath.join(SANDBOX, 'claude.json');
process.on('exit', () => {
  try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* best effort */ }
});

const create = require('./create');
// #4632: the ready-made roles are downloaded, not shipped; store the signed fixture as a download
// would, so the caution and count checks below see the same catalogue a board does.
require('../test-support/catalogue-fixture').install(SANDBOX);

/**
 * ⚠️ The programs an agent is made of, pinned to something that exists
 * everywhere.
 *
 * `createAgent` now refuses when Claude or tmux is not where it expects — which
 * is right, and which made this suite depend on the machine running it having
 * Claude at `~/.local/bin/claude`. A test that passes because of what happens
 * to be installed is not testing the thing it names. Every creation here passes
 * its own, and the refusal has a test of its own below.
 *
 * #4269: ON A WINDOWS HOST those POSIX paths do not exist (`/bin/echo` is
 * `C:\bin\echo`), so creation correctly REFUSED every fixture with "we could not
 * find Claude Code" and forty-odd tests failed describing a harness, not the
 * product. `winBin` swaps in a real System32 program of the same role (a distinct
 * one per runner, for the reason CODEX_BIN below states); nothing here launches
 * it, the win32 stubs further down stand in for the start. macOS is unchanged.
 */
const winBin = (posix, exe) => (process.platform === 'win32'
  ? nodePath.join(process.env.SystemRoot || 'C:\\Windows', 'System32', exe) : posix);
const BINS = { claudeBin: winBin('/bin/echo', 'where.exe'), tmuxBin: winBin('/bin/echo', 'where.exe') };
/* 🛑 A DIFFERENT REAL BINARY FROM `claudeBin`, AND THAT IS THE WHOLE POINT.
   Every `codexBin` in this file used to be `/bin/echo` as well - the SAME PATH
   as claude - so no assertion anywhere could tell a codex-labelled job pointing
   at the CODEX binary from one pointing at the CLAUDE binary. Measured (#1359):
   `setProvider`'s `runnerBin = runner === 'codex' ? codexBin : claudeBin` could
   be replaced with `claudeBin` outright and the whole suite stayed green, while
   the identical edit in `createAgentInner` went RED - because creation's
   fixtures happen to distinguish them and switching's did not.
   ⇒ Two fixtures with the same value cannot test a choice between them. */
const CODEX_BIN = winBin('/bin/cat', 'whoami.exe');
/* #3296: a THIRD distinct real runnable binary, for the same reason CODEX_BIN is
   distinct from claudeBin -- so an assertion can tell a gemini-labelled job
   pointing at the GEMINI binary from one pointing at claude's or codex's. */
const GEMINI_BIN = winBin('/usr/bin/true', 'hostname.exe');
/* #3391: a FOURTH distinct real runnable binary, for the same reason GEMINI_BIN is
   distinct -- so an assertion can tell a grok-labelled job pointing at the GROK
   binary from one pointing at claude's, codex's, or gemini's. */
const GROK_BIN = winBin('/bin/pwd', 'find.exe');
/* #3568: an Antigravity stand-in must be NAMED agy (create refuses any other name), so a real
   runnable copy under that name in the sandbox. */
const AGY_BIN = nodePath.join(SANDBOX, 'agy-bin', 'agy');
fs.mkdirSync(nodePath.dirname(AGY_BIN), { recursive: true });
fs.writeFileSync(AGY_BIN, '#!/bin/sh\nexit 0\n', { mode: 0o755 });

/**
 * The supervisor as SHIPPED, read from disk.
 *
 * ⚠️ These tests used to assert against a string this module generated per
 * agent. There is no such string any more: there is one file, checked in, that
 * every agent's job runs with its own arguments. So the tests read the artifact
 * that actually runs — which is also the only version that can be reviewed
 * once.
 */
function supervisorText() {
  return fs.readFileSync(create.supervisorSource(), 'utf8');
}

/**
 * The argument vector the launchd job actually passes, read out of the plist.
 *
 * ⚠️ Read rather than restated. The order in which `plistFor` writes those
 * strings and the order `agent-supervisor.sh` reads them are one contract with
 * two ends, and nothing else in the suite pins it: swapping two of them starts
 * every real agent with its working directory as its session name, and every
 * assertion here would still pass.
 */
function jobArguments(name, { model = null, runner } = {}) {
  const plist = create.plistFor(name, '/bin/echo', '/opt/homebrew/bin/tmux', model, null, runner);
  const block = plist.slice(plist.indexOf('<array>'), plist.indexOf('</array>'));
  return [...block.matchAll(/<string>([^<]*)<\/string>/g)].map((m) => m[1]).slice(1);
}

/**
 * ⚠️ ARM DRY-RUN AT LOAD, before any test can run.
 *
 * The module header used to claim it was "dry-run by default". It is not:
 * `DRY_RUN` starts from an environment variable nothing sets, so a fresh
 * process with no runner installed executes for real — which is exactly what
 * the SERVER needs and exactly what a test must never have. The guarantee this
 * file depends on was only ever written down, and it happened to hold because
 * the first test installs a recorder.
 *
 * `setRunner(null)` re-arms dry-run, so this one line makes it true by
 * construction: any creation reaching `execFileSync` before a recorder is
 * installed is now impossible rather than merely unlikely.
 */
create.setRunner(null);

/**
 * ⚠️ AND THE SAME GUARANTEE FOR THE WINDOWS SUBSTRATE (#570 7c-2).
 *
 * 🛑 `create.setRunner` GUARDS launchd AND NOTHING ELSE. Every `createAgent` in
 * this file inherits `process.platform`, so on a Windows box they take the win32
 * arm -- which does not go through that runner at all. It went through
 * `win32job`, and it went through it FOR REAL: a run of this suite registered
 * live Scheduled Tasks on the developer's machine (`Kosmos\agent-ct-*` were found
 * there) and copied a 92 MB interpreter into an anchor. Nothing noticed, because
 * nothing here asserts anything about Windows.
 *
 * 🔑 AND 7c-2 IS WHY IT CANNOT STAY THAT WAY. The task is the launcher now, so
 * the same unstubbed path would `/Run` those tasks -- starting real supervisors
 * and real agents from a test run. The two seams below are the same pair
 * `create.win32-launch-570.test.js` states, and the `/Run` arm stands in for the
 * supervisor by writing the ownership row a real one writes before it spawns:
 * without that, every win32 create in this file would fail for want of an agent
 * that no fixture was ever going to start.
 *
 * 📌 The right answer is for these tests to STATE their platform, the way
 * `remove.test.js` does. This is the guard that makes forgetting harmless rather
 * than expensive.
 */
if (process.platform === 'win32') {
  const win32job = require('./win32job');
  const win32create = require('./win32create');
  const win32sessions = require('./win32sessions');
  let seq = 0;
  win32create.setPark(() => {});
  win32job.setAnchorer(() => ({ ok: true, node: 'C:\\Anchor\\node.exe', boot: 'C:\\Anchor\\supervisor-boot.js' }));
  win32job.setRunner((args) => {
    /* A fresh agent, or installJob's never-overwrite guard refuses it as one that
       already has a job -- the query must say not-found in NO_SUCH_TASK's shape. */
    if (args && args[0] === '/Query') return { ok: false, out: 'ERROR: The system cannot find the file specified.' };
    if (args && args[0] === '/Run') {
      const name = String(args[2] || '').replace(/^.*\\agent-/, '');
      if (name) win32sessions.record('ct-session-' + (++seq), { name, runner: 'claude' });
    }
    return { ok: true, out: '' };
  });
}

/**
 * #4269: THE TESTS BELOW THAT STATE THEIR PLATFORM, per the note above this block.
 *
 * Measured on a Windows host (this box and windows-latest): with the fixture
 * binaries made real (winBin, above) 109 of 189 pass, and every one of the rest
 * fails on a POSIX HARNESS ASSUMPTION, not on Windows agent creation. Each was read
 * for that before it was skipped; none is a product defect. Each skip names the
 * win32 file that covers the same behaviour on Windows. Skipped only on a win32
 * host, so macOS runs every one of them exactly as before.
 */
const onWin = (why) => (process.platform === 'win32' ? { skip: 'POSIX harness on a Windows host (#4269): ' + why } : {});
const WIN_LAUNCHD = onWin('reads or drives the launchd job (plist, launchctl, the launchd runner seam, or the '
  + '"already set to start" launchd arm). Windows runs a Scheduled Task; covered by create.win32-job-read.test.js '
  + 'and create.win32-launch-570.test.js');
/* #4919: a few #4279 leftover-job tests build their temp-plist fixtures from macOS's temp folder and its /private
   spelling, so on Linux they cannot reach the case they test: tempRoots() lists only /private/tmp and
   /private/var/folders. The leftover sweep looks only there, so the case does not exist on Linux (a Linux agent's job is
   a systemd unit, #4918). Skipped only on a Linux host; macOS and
   Windows are unchanged. */
const LINUX_LAUNCHD_TEMP = process.platform === 'linux'
  ? { skip: 'macOS launchd leftover-job fixture: tempRoots() lists only macOS /private temp folders, so the case does not exist on Linux (its job is a systemd unit, #4918)' } : {};
/* #4919: two #4279 tests need our plist folder to have a second spelling (a symlink on its path, as macOS's /var ->
   /private/var gives the sandbox). Keyed on that premise, not on the platform: where the folder has one spelling
   (Linux, or a Mac sandbox off /var) they cannot reach the case they test. */
function plistFolderHasSecondSpelling() {
  try {
    // Read only: resolve the nearest folder on the path that already exists, so loading this file creates nothing.
    let dir = nodePath.dirname(create.plistPath('spelling-probe-4919'));
    while (!fs.existsSync(dir) && nodePath.dirname(dir) !== dir) dir = nodePath.dirname(dir);
    return fs.realpathSync.native(dir) !== dir;
  } catch { return true; }   // cannot tell: run the test, whose own premise assert then says why
}
const NO_SECOND_SPELLING = plistFolderHasSecondSpelling() ? {}
  : { skip: 'needs our plist folder reached through a symlink (a second spelling), as on macOS; here it has one spelling (#4919)' };
const WIN_LAUNCHD_FAIL = onWin('simulates a failed start or write through the launchd runner seam (create.setRunner), '
  + 'which the win32 create path never calls. Windows failed starts: create.win32-launch-570.test.js (7c-2)');
const WIN_TASK_STUB = onWin('switches an agent by rewriting its launch job, and this file\'s win32 stub answers every '
  + 'Task Scheduler query "no such task", so the switch correctly refuses. Windows switching: '
  + 'create.win32-job-read.test.js (setAccount, setProvider, setModel, trustAgentFolder on win32)');
const WIN_BASH_SUPERVISOR = onWin('installs or runs the bash supervisor (agent-supervisor.sh via /bin/bash). Windows '
  + 'starts agents through supervisor-boot.js; covered by win32supervisor.test.js and create.win32-launch-570.test.js');
const WIN_CODEX_POSIX_KEY = onWin('keys codex trust on a POSIX path literal or expects the POSIX double-quoted TOML '
  + 'key; on Windows the key is a drive path in a TOML literal string. Covered by create.codex-toml-3439.test.js');
const WIN_POSIX_MODE = onWin('asserts POSIX permission bits (0600); Windows has none to assert');
const WIN_AGY_STANDIN = onWin('the Antigravity stand-in is a #!/bin/sh script (not runnable on Windows), and with the '
  + 'Windows switch forced off every arm correctly gets the Windows refusal first. Covered by win32agy.test.js '
  + 'and agystatus.win32-3568.test.js');
/* #5432: the Linux side of the WIN_* tags above. On a Linux host an agent's job is a systemd user unit, so a test that
   drives the launchd job measures nothing there. Applied ONLY to the tagged tests that fail on Linux (the rest still run
   there), each naming where Linux covers the same behaviour. macOS and Windows are unchanged. */
const onLinux = (why) => (process.platform === 'linux' ? { skip: 'macOS launchd test on a Linux host (#5432): ' + why } : {});
const LX = (win, why) => Object.assign({}, win, onLinux(why));
/* #5432: what a refused create may still do on Linux: ask systemd whether the name is running (systemctl --user
   is-active, a read that changes nothing). Anything else counts as having run something. A Mac never makes that call,
   so there this is the old a[0] !== 'print' filter exactly. */
const notARead = ([, a]) => a && a[0] !== 'print' && !a.includes('is-active');
/* #5432 review 4: the #4279 leftover-job rules read launchctl print output and plist paths (macOS temp folders, the
   printed first-level path). A Linux create has no such sweep, so these have no Linux equivalent to test. */
const LINUX_NO_EQUIVALENT_WHY = 'the #4279 leftover-job rules read launchctl print output and plist paths (boot out a temp '
  + 'leftover, never our own); a Linux create has no such sweep, it refuses an already-loaded or orphan unit instead '
  + '(create.linux-4918.test.js reviews 7 and 27)';

/* #5500: the agent's startup job as THIS platform keeps it (test-support/jobfixture): the launchd plist on macOS, the
   systemd user unit on Linux. A test whose assertion is platform-neutral reads and drives the job through these, so it
   runs on both. On a Mac each one is exactly the plist read or launchctl filter it replaced. */
const jobfixture = require('../test-support/jobfixture');
const linuxHost = () => process.platform === 'linux';
/* kosmos#8378: on Windows jobPath installs the fixture's stand-in Task Scheduler (test-support/jobfixture.js), which
   from that call on replaces the win32job runner this file installed above, before the fixture was required, so the
   fixture cannot see it to refuse. A Windows test here that needs its own runner sets it again after asking for a path. */
const jobText = (name) => fs.readFileSync(jobfixture.jobPath(name), 'utf8');
/* Every value the job carries, compared whole: each <string> of the plist; on Linux each ExecStart argument, each
   Environment value, and every other directive's whole value (Description, WorkingDirectory and the rest). */
function jobStrings(name) {
  const text = jobText(name);
  if (!linuxHost()) return [...text.matchAll(/<string>([^<]*)<\/string>/g)].map((m) => m[1]);
  const out = [];
  for (const line of text.split('\n')) {
    const m = line.match(/^(\w+)=(.*)$/);
    if (!m) continue;
    if (m[1] === 'ExecStart') out.push(...[...m[2].matchAll(/"([^"]*)"|(\S+)/g)].map((t) => (t[1] !== undefined ? t[1] : t[2])));
    else if (m[1] === 'Environment') { const e = m[2].replace(/^"|"$/g, ''); out.push(e.slice(e.indexOf('=') + 1)); }
    else out.push(m[2]);
  }
  return out;
}
/* One environment variable the job sets for the agent (a plist key, a unit Environment= line), or undefined. */
function jobEnv(name, key) {
  const m = linuxHost()
    ? jobText(name).match(new RegExp(`^Environment="${key}=([^"\\n]*)"$`, 'm'))
    : jobText(name).match(new RegExp(`<key>${key}</key>\\s*<string>([^<]*)</string>`));
  return m ? m[1] : undefined;
}
/* #5500: the job's argument vector (the plist's ProgramArguments, the unit's ExecStart); the positions are the same on
   both. A declaration, so tests above its first use can call it. */
function jobArgv(name) {
  const text = jobText(name);
  if (linuxHost()) {
    const line = text.match(/^ExecStart=(.*)$/m);
    return [...line[1].matchAll(/"([^"]*)"|(\S+)/g)].map((t) => (t[1] !== undefined ? t[1] : t[2]));
  }
  const block = text.match(/<key>ProgramArguments<\/key>\s*<array>([\s\S]*?)<\/array>/);
  return [...block[1].matchAll(/<string>([\s\S]*?)<\/string>/g)].map((m) => m[1]);
}
/* The model the job starts on. plannedModelArg is the plist's reader; on Linux the same slot (argument 7) is read back
   out of the unit by readJob. */
const plannedModel = (name) => (linuxHost() ? ((create.readJob(name) || {}).model || null) : create.plannedModelArg(name));
/* A command that STARTS the job: launchd's bootstrap, systemd's start. A "start fails" runner fails exactly these. */
const startsJob = (file, a) => Array.isArray(a) && (a[0] === 'bootstrap' || (/systemctl$/.test(String(file)) && a[1] === 'start'));
/* The job a command UNLOADS (launchd's bootout, systemd's stop), or null; and the name the job is unloaded by. */
const unloadTarget = (file, a) => (!Array.isArray(a) ? null : a[0] === 'bootout' ? a[1]
  : (/systemctl$/.test(String(file)) && a[1] === 'stop') ? a[2] : null);
const jobLabel = (name) => (linuxHost() ? require('./linuxjob').unitName(name) : create.serviceLabel(name));
/* Everything a successful create runs besides its one start: launchd's print (a read) and enable (#4254, starts
   nothing) are excluded by name; on Linux the reads (is-active, loginctl show-user) and what starts nothing
   (daemon-reload, enable, loginctl enable-linger). On a Mac this is the old a[0] !== 'print' && a[0] !== 'enable'. */
const LINUX_NOT_A_START = new Set(['is-active', 'show-user', 'daemon-reload', 'enable', 'enable-linger']);
const notAReadOrPrep = ([, a]) => a && (linuxHost()
  ? !a.some((x) => LINUX_NOT_A_START.has(x))
  : a[0] !== 'print' && a[0] !== 'enable');

const roles = require('./roles');
const status = require('./status');
const fleet = require('../test-support/fleet');
const sendertoken = require('./sendertoken');
// The profile store, which is where a created agent's DISPLAY name is recorded.
const store = require('./store');

/**
 * A runner that records instead of executing.
 *
 * ⚠️ The DEFAULT is a poison runner that fails loudly, so a test which forgets
 * to install a recorder cannot quietly reach `execFileSync`. A forgotten
 * recorder passes while proving nothing, which is how this was learned.
 */
function recorder() {
  const calls = [];
  create.setRunner((file, args) => { calls.push([file, args]); return { ok: true, stdout: '' }; });
  return calls;
}
/**
 * ⚠️ And the ROSTER is sandboxed too, for the same reason the directories are.
 *
 * `createAgent` now asks the board which names are already running, and the
 * real answer on this machine is thirteen live agents. Left unsandboxed, every
 * test here would depend on which agents happen to be up while somebody runs
 * the suite — and a fixture name that collided with a real one would be refused
 * for a reason no assertion mentions. An EMPTY board is the default; the tests
 * that are about the roster set their own.
 */
test.beforeEach(() => { status.setPaneSource(() => ''); });
test.afterEach(() => { create.setRunner(null); status.setPaneSource(null); });

// ─────────────────────────────────────────────────────────────────────────────
// Names
// ─────────────────────────────────────────────────────────────────────────────

test('a name that cannot address an agent is refused before anything is made', () => {
  // ⚠️ These are not style rules. Each one corresponds to a way the rest of the
  // system has already broken:
  //   - a name that sanitises to something else lets two names become one, and
  //     a request naming one reached the other.
  //   - a leading `_` survives safeKey and is refused by safeServiceName and
  //     safeTarget, so the agent is created and then unreachable.
  // #740: 'has space' moved from this list to the accepted one below; a space
  // between words is a name now (shown as typed, hyphenated for the machine).
  // #2605: '.bot' (a LEADING period) stays here: it folds to a leading hyphen,
  // which NAME_RE rejects, so a name that would start with punctuation is still
  // refused rather than silently becoming 'bot'. 'My.Bot' left this list -- an
  // INTERIOR period is a title-style name now and is accepted below.
  for (const bad of ['', '  ', '.bot', '_bot', '-bot', 'a', 'has\ttab', 'emoji🙂']) {
    assert.ok(create.nameProblem(bad), `'${bad}' was accepted as a name`);
  }
  // ⚠️ A CAPITAL IS NO LONGER A REFUSAL, and `MyBot` moved from the list above
  // to this one on purpose. It used to be answered with "use lower case, so the
  // name is the same everywhere it appears" — a true sentence about the
  // machinery, and the wrong thing to say to somebody naming a colleague. The
  // capital is now the DISPLAY name and `slugFor` supplies the machine one, so
  // `Casey` is a name you can type. #2605: `My.Bot` and a titled name like
  // `Dr. Maya Okafor` are accepted too now -- an interior period folds to a
  // hyphen the way a space does (`my-bot`, `dr-maya-okafor`), so the display
  // keeps the period and the machine name is a slug we can build an agent out of.
  for (const good of ['fixture-agent', 'casey-2', 'my_bot', 'a1', 'MyBot', 'Casey', 'has space', 'Kira Knightley', 'My.Bot', 'Dr. Maya Okafor']) {
    assert.equal(create.nameProblem(good), null, `'${good}' was refused`);
  }
});

test('#740: a two-word capitalised name is shown as typed and is one hyphenated machine name; nothing is stripped', WIN_LAUNCHD, () => {
  assert.equal(create.nameProblem('Kira Knightley'), null, 'the name Josh typed was refused');
  assert.equal(create.cleanName('Kira Knightley'), 'Kira Knightley');
  assert.equal(create.slugFor('Kira Knightley'), 'kira-knightley');
  assert.equal(create.slugFor('  Kira   Knightley '), 'kira-knightley', 'a run of spaces is one hyphen');
  /* #2605: an INTERIOR period is now accepted and folds to a hyphen, the same
     as a space -- NOT refused, and NOT stripped. 'Kira.Knightley' is shown as
     typed and is 'kira-knightley' to the machinery. */
  assert.equal(create.nameProblem('Kira.Knightley'), null, 'an interior period is accepted now (#2605)');
  assert.equal(create.slugFor('Kira.Knightley'), 'kira-knightley', 'a period folds to one hyphen, like a space');
  assert.equal(create.slugFor('Dr. Maya Okafor'), 'dr-maya-okafor', 'a title with a period and spaces is one clean slug');
  /* #2605: a TRAILING period is accepted (folds to a trailing hyphen). The slug
     is cosmetic there but valid (NAME_RE admits a trailing hyphen), and the plan
     documents this as intended, so pin it rather than leave the case unguarded. */
  assert.equal(create.nameProblem('Maya Jr.'), null, 'a trailing-title name is accepted');
  assert.equal(create.slugFor('Maya Jr.'), 'maya-jr-', 'a trailing period folds to a trailing hyphen, valid and intended');
  /* 🛑 REPLACE, NOT STRIP: the whole anti-collision argument. If a period were
     STRIPPED, 'Ca.sey' would become 'casey' and land on a different agent
     silently. Folding it to a hyphen keeps it DISTINCT. */
  assert.equal(create.slugFor('Ca.sey'), 'ca-sey', 'a period becomes a hyphen, so Ca.sey is NOT casey');
  assert.notEqual(create.slugFor('Ca.sey'), create.slugFor('Casey'), 'Ca.sey and Casey are different machine names, never merged');
  /* A LEADING period folds to a leading hyphen, which NAME_RE rejects: refused,
     not silently turned into a name. */
  assert.ok(create.nameProblem('.Net'), 'a leading period is still refused, not dropped to make .Net into net');
  assert.equal(create.nameProblem('Kira Knightley-discord'), 'names cannot end in -discord, which the board reads as an agent running somewhere else');
  // Through the real create path: the machine name is the slug and the shown name is the record.
  create.setRunner(() => ({ ok: true }));
  create.setDryRun(false);
  const r = create.createAgent({ ...BINS, name: 'Kira Knightley', role: 'pm' });
  assert.equal(r.outcome, create.OUTCOME.CREATED, r.because || '');
  assert.equal(store.readProfile('kira-knightley').displayName, 'Kira Knightley');
  // The second spelling of the same machine name is refused by name, not merged.
  const again = create.createAgent({ ...BINS, name: 'kira-knightley', role: 'pm' });
  assert.equal(again.outcome, create.OUTCOME.REFUSED);
  assert.match(again.because, /already an agent called/);
});

test('the display name and the machine name differ only in case and folded whitespace/periods, which is what makes the split safe', () => {
  /**
   * ⚠️ THE LOAD-BEARING PROPERTY OF 6b. The display name is written into the
   * instruction file an agent boots from — the most powerful write in the
   * product — so if it could differ from the slug by an arbitrary character,
   * this feature would have opened an injection surface into that file.
   *
   * It cannot, and the reason is `slugFor` + `NAME_RE`. `slugFor` folds exactly
   * three things and nothing else: case (to lower), a run of whitespace (#740),
   * and a run of periods (#2605), each to a hyphen. Every OTHER character
   * survives `slugFor` unchanged and is then caught by `NAME_RE`, which admits
   * only `[a-z0-9_-]`. So an accepted display name is made of exactly
   * `[A-Za-z0-9 ._'-]` plus the other apostrophes create.js drops (U+2018 U+2019
   * U+02BC U+02BB U+FF07) (the alnum/underscore/hyphen NAME_RE passes, plus the
   * space and period slugFor folds, and the apostrophes it drops, kosmos#8784),
   * starting with an alnum. Asserted as a
   * property over the whole dangerous alphabet, rather than trusted.
   *
   * 🔑 THE PERIOD IS SAFE IN THAT FILE, WHICH IS WHY #2605 COULD WIDEN THIS.
   * The name reaches the boot file only as literal markdown prose --
   * `roles.instructionsFor` does `role.instructions.split('{{NAME}}').join(name)`,
   * so it is a literal replacement into `You are **<name>**, a role.` A period
   * cannot break the bold, open a heading/list/code-fence, or run anything. The
   * period never reaches a shell: the plist/launchd/tmux/directory surfaces all
   * use the period-free SLUG (`plistFor(clean, …)`), and the display name goes
   * only to the markdown file, the profile JSON, and HTML-escaped UI.
   */
  const alphabet = ' \t\n\'"`$();|&<>*?![]{}\\/#~^%+=:,.@abzAZ09_-*\u2018\u2019\u02BC\u02BB\uFF07\u2032\u00B4';
  let accepted = 0;
  for (const ch of alphabet) {
    for (const candidate of [`a${ch}b`, `${ch}ab`, `ab${ch}`, `A${ch}B`]) {
      if (create.nameProblem(candidate) !== null) continue;
      accepted += 1;
      const shown = create.cleanName(candidate);
      /* ⚠️ Pinned to the CANDIDATE, not to each other (round 37). The old
         assertion here was `shown.toLowerCase() === slugFor(candidate)`,
         and since `slugFor` is defined as `cleanName(x).toLowerCase()` that
         reduces to an identity no implementation of `cleanName` can fail --
         the load-bearing property was held by nothing. The raw candidate is
         the independent reference: the display name must be the typed name
         (trimmed, nothing stripped), and the machine name must be exactly
         that lower-cased with whitespace/period runs folded. A `slugFor` that
         started STRIPPING (the safeKey hole: `My.Bot` silently becoming the
         agent `mybot`) fails the slug line below, because folding produces
         `my-bot`, not `mybot`. */
      assert.equal(shown, candidate.trim(),
        `'${candidate}' is shown as something other than what was typed`);
      /* #740 + #2605: a run of whitespace OR periods becomes one hyphen; nothing
         else changes but case. The raw candidate stays the independent reference,
         so a period that STRIPPED instead of folding would fail here.
         kosmos#8784: the apostrophe (straight here; the curly forms are pinned in
         create.apostrophe-8784.test.js) is the ONE character dropped, on purpose: it
         sits inside a word, and every spelling lands on one machine name, so a second
         spelling is refused as taken, by name, never filed beside the first in silence.
         It reaches the boot file only as literal markdown prose, like the period. Any
         other character a slugFor started to strip still fails this line. */
      assert.equal(create.slugFor(candidate), candidate.trim().toLowerCase().replace(/['\u2018\u2019\u02BC\u02BB\uFF07]/g, '').replace(/[\s.]+/g, '-'),
        `'${candidate}' is shown as something that is not just the machine name in another case (spaces and periods folded)`);
      /* #2605: the boot-file alphabet gains the period and NOTHING else. The
         period is inert as markdown prose (see the header); every other
         dangerous character in `alphabet` still fails NAME_RE and never reaches
         this assertion. The leading anchor is unchanged, so a name still starts
         with an alnum. kosmos#8784 adds the apostrophe, inert as markdown prose for
         the same reason, and nothing else. */
      assert.match(shown, /^[A-Za-z0-9][A-Za-z0-9 ._'\u2018\u2019\u02BC\u02BB\uFF07-]*$/,
        `'${candidate}' would put something other than a name into the file an agent boots from`);
    }
  }
  assert.ok(accepted > 0, 'no candidate was accepted, so the assertions above never ran');
});

test('a refused name creates nothing at all', () => {
  const calls = recorder();
  // ⚠️ LEAVE DRY-RUN, or the filesystem half of this test cannot fail.
  // `afterEach` calls `setRunner(null)`, which re-arms dry-run, and `recorder()`
  // does not clear it -- so `createAgent` writes nothing even on a fully
  // successful path, and "a refused name still made a folder" passes whether or
  // not the refusal fired. It would still pass with the refusal moved to AFTER
  // the writes. That is the exact self-satisfying shape this file's own
  // comments condemn elsewhere.
  create.setDryRun(false);
  const r = create.createAgent({ ...BINS, name: '_bot', role: 'pm' });
  assert.equal(r.outcome, create.OUTCOME.REFUSED);
  assert.equal(calls.length, 0, 'a refused name still ran a command');
  assert.ok(!fs.existsSync(create.workerDir('_bot')), 'a refused name still made a folder');
});

// ─────────────────────────────────────────────────────────────────────────────
// The safety interlock
// ─────────────────────────────────────────────────────────────────────────────

test('dry-run cannot be left without a runner in place', () => {
  create.setRunner(null);
  assert.throws(() => create.setDryRun(false), /refusing to leave dry-run/,
    'the escape hatch opened with nothing to catch the commands');

  // And installing a runner first makes it safe, in that order only.
  recorder();
  create.setDryRun(false);
  assert.equal(create.DRY_RUN, false);

  // ⚠️ Removing the runner RE-ARMS dry-run. Without this the reverse ordering
  // leaves the module able to reach execFileSync with nothing injected.
  create.setRunner(null);
  assert.equal(create.DRY_RUN, true, 'clearing the runner left the real one armed');
});

// ─────────────────────────────────────────────────────────────────────────────
// Creating
// ─────────────────────────────────────────────────────────────────────────────

test('creating an agent writes its folder, its instructions and its startup job', WIN_LAUNCHD, () => {
  const calls = recorder();
  create.setDryRun(false);

  const r = create.createAgent({ ...BINS, name: 'fixture-agent', role: 'pm' });
  assert.equal(r.outcome, create.OUTCOME.CREATED, r.because);

  assert.ok(fs.existsSync(create.instructionFile('fixture-agent')), 'no instruction file');
  const text = fs.readFileSync(create.instructionFile('fixture-agent'), 'utf8');
  assert.match(text, /You are \*\*fixture-agent\*\*, a project manager/,
    'the instructions were not written for this agent by name');

  assert.ok(fs.existsSync(jobfixture.jobPath('fixture-agent')), 'no startup job');
});

test('the launchd job carries PATH and LANG, or the board reports nothing or nonsense', () => {
  // ⚠️ Both were found the hard way on this machine, hours apart:
  //   - without PATH, launchd cannot find tmux, every call fails silently, and
  //     the board serves 200 with ZERO agents.
  //   - without LANG, tmux sanitises its own format output and replaces the tab
  //     separators with underscores, so every agent parses as one garbage field
  //     named `angel-discord_0.0_2.1.223_0__ …`.
  // See issue #23. A generated job that omits either recreates a bug we have
  // already paid for.
  const plist = create.plistFor('fixture-agent', '/bin/claude', '/opt/homebrew/bin/tmux');
  assert.match(plist, /<key>PATH<\/key>/, 'the job has no PATH, so tmux will not be found');
  assert.match(plist, /opt\/homebrew\/bin/, 'the PATH omits Homebrew, where tmux actually is');
  assert.match(plist, /<key>LANG<\/key>/, 'the job has no LANG, so tmux will mangle its own output');
  assert.match(plist, /UTF-8/);
  assert.match(plist, /<key>KeepAlive<\/key>/, 'the agent will not come back if it dies');
  assert.match(plist, /<key>RunAtLoad<\/key>/, 'the agent will not survive a reboot');
});

test('the session is claimed for Kosmos, and claimed as ITSELF, at every start', WIN_LAUNCHD, () => {
  // ⚠️ A NAME OF ITS OWN. These tests share one sandbox, so reusing `casey`
  // meant the second creation was refused as a duplicate -- and the assertion
  // then failed for a reason that has nothing to do with claims. A test whose
  // fixture collides with another test's is testing the collision.
  // ⚠️ The claim is what makes an agent Kosmos creates recognisable without a
  // Discord naming convention. `status.isNamedOurs` requires the claim to match
  // the pane's own name -- a claim naming something else is somebody else's.
  //
  // ⚠️ This used to assert a `set-option` COMMAND, run once at creation. That
  // was not enough and the test's own subject was the reason: the claim is a
  // tmux user option, so it dies with the session. Set once, it survived until
  // the first reboot and then the agent came back anonymous -- no role, no
  // model, no editable instructions -- which is precisely the blocker this
  // branch exists to remove, returning on its own after one restart. So the
  // claim now lives in the startup SCRIPT, which is what runs at every start,
  // and that is what this asserts.
  recorder();   // for the side effect: nothing here asserts on the calls
  create.setDryRun(false);
  create.createAgent({ ...BINS, name: 'claimed-one', role: 'pm' });

  const script = supervisorText();
  assert.match(script, /set-option -t "\$TARGET:" @kosmos_agent "\$SESSION"/,
    'the startup script does not claim the session, so the board will stop '
    + 'recognising this agent the first time it restarts');
  // The AGENT is now an argument rather than baked in, so what pins "as itself"
  // is the job passing this agent's name and the script claiming "$SESSION".
  const plist = jobText('claimed-one');
  assert.ok(jobStrings('claimed-one').includes('claimed-one'),
    'the job does not tell the supervisor which agent it is for');

  // And the board agrees that this is a claim.
  assert.equal(status.isNamedOurs({ session: 'claimed-one', name: 'claimed-one', claim: 'claimed-one' }), true,
    'the claim this writes is not the claim the board reads');

  // ⚠️ And the script must OUTLIVE the command that starts the session.
  // `tmux new-session -d` exits in a tenth of a second; with KeepAlive that
  // makes launchd restart the job forever, each restart failing on the session
  // the last one made, while the agent looks fine because the first attempt
  // worked. Measured against the thirteen agents already running on this
  // machine, whose own launcher carries this loop and says why.
  assert.match(script, /while .*has-session/,
    'nothing keeps the job alive, so launchd will respawn it in a loop forever');
  assert.match(script, /kill-session/,
    'a restart will collide with the session the previous run made');
  assert.match(script, /--dangerously-skip-permissions/,
    'the agent will start, look healthy, and freeze on its first permission prompt');

  // The job has to RUN the shared supervisor, not a per-agent copy.
  assert.match(plist, /agent-supervisor\.sh/, 'the job does not run the supervisor');
  assert.doesNotMatch(plist, /new-session/,
    'the job still starts tmux itself, which is the respawn loop this replaced');
  assert.ok(!fs.existsSync(nodePath.join(create.workerDir('claimed-one'), 'start.sh')),
    'a per-agent copy of the supervisor is still being written, so a fix here '
    + 'would reach only the agents created afterwards');

  // Installed, in one place, executable.
  assert.ok(fs.existsSync(create.supervisorPath()), 'the supervisor was never installed');
  assert.ok(fs.statSync(create.supervisorPath()).mode & 0o100, 'the supervisor is not executable');
});

test('the agent is started the same way it will be started every time after', WIN_LAUNCHD, () => {
  // ⚠️ ONE PATH. The previous version ran tmux itself and left the launchd job
  // on disk unloaded: the agent ran now and was gone after a reboot, and the
  // session a person got at creation was set up by different code from the one
  // they would have for the rest of the agent's life. Starting it any other way
  // means the first run is the only one anybody ever tested.
  const calls = recorder();
  create.setDryRun(false);
  const r = create.createAgent({ ...BINS, name: 'one-path', role: 'pm' });

  assert.equal(r.outcome, create.OUTCOME.CREATED, r.because);
  if (linuxHost()) {
    /* #5500: systemd's equivalent (linuxjob.start): enable the unit (it starts at every boot), then start it. The one
       command that starts anything is that start, of this agent's own unit. */
    const unit = jobLabel('one-path');
    const starting = calls.filter(notAReadOrPrep);
    assert.equal(starting.length, 1, 'creation ran more than the one command that starts the agent');
    const enableAt = calls.findIndex(([f, a]) => /systemctl$/.test(String(f)) && a && a[1] === 'enable');
    const startAt = calls.findIndex(([f, a]) => startsJob(f, a));
    assert.ok(enableAt !== -1, 'the unit was never enabled, so the agent will not start again at boot');
    assert.ok(enableAt < startAt, 'the unit was started before it was enabled');
    assert.equal(calls[enableAt][1][2], unit, 'a different unit was enabled');
    const [file, args] = starting[0];
    assert.match(file, /systemctl$/, 'the agent was started by something other than its own unit');
    assert.deepEqual(args, ['--user', 'start', unit], 'a different unit was started');
    assert.ok(fs.existsSync(jobfixture.jobPath('one-path')), 'the unit that started it is not on disk');
    return;
  }
  // ⚠️ Exactly ONE command STARTS anything. The other call is the read-only
  // `launchctl print` probe that asks whether this name already has a service
  // loaded, so it is excluded by name rather than by count -- counting alone
  // would have to be edited every time a read is added, which is how a count
  // assertion stops meaning what it says.
  // `enable` starts nothing either: it lifts a per-user disable a removal of the
  // same name left behind (#4254), so it is excluded by name too, and must come first.
  const starting = calls.filter(([, a]) => a && a[0] !== 'print' && a[0] !== 'enable');
  assert.equal(starting.length, 1, 'creation ran more than the one command that starts the agent');
  const enableAt = calls.findIndex(([, a]) => a && a[0] === 'enable');
  const bootAt = calls.findIndex(([, a]) => a && a[0] === 'bootstrap');
  assert.ok(enableAt !== -1, 'the label was never enabled, so a name removed before could not start');
  assert.ok(enableAt < bootAt, 'bootstrap ran before enable, so a disabled label is refused');
  assert.match(calls[enableAt][1][1], /\/com\.kosmos\.agent\.one-path$/, 'a different label was enabled');
  const [file, args] = starting[0];
  assert.match(file, /launchctl$/, 'the agent was started by something other than its own job');
  assert.equal(args[0], 'bootstrap', 'the job was not loaded, so the agent will not survive a reboot');
  assert.match(args[2], /com\.kosmos\.agent\.one-path\.plist$/, 'a different job was loaded');
});

test('no COMMAND is handed to a shell to reinterpret', WIN_LAUNCHD, () => {
  // ⚠️ Renamed from "nothing reaches a shell", which stopped being true when
  // this module started generating one. What holds here is narrower and still
  // worth pinning: every command it RUNS goes through execFile with an argument
  // array. The generated script is covered by the behavioural tests below.
  // ⚠️ Every command is execFile with an argument array, so a name is ONE
  // argument and never text a shell could reinterpret. The name is validated
  // hard as well, which makes this belt and braces -- deliberately, because
  // this function makes launchd jobs.
  const calls = recorder();
  create.setDryRun(false);
  create.createAgent({ ...BINS, name: 'shell-probe', role: 'pm' });

  assert.ok(calls.length > 0, 'nothing ran at all, so this proves nothing');
  for (const [file, args] of calls) {
    assert.ok(Array.isArray(args), `${file} was called without an argument array`);
    assert.doesNotMatch(file, /sh$|bash$|zsh$/, 'a shell was invoked');
    for (const a of args) {
      assert.equal(typeof a, 'string', 'a non-string argument reached a command');
    }
  }
});

test('an agent that will not start is reported as PARTIAL, not as created', WIN_LAUNCHD_FAIL, () => {
  // ⚠️ "Created" is a claim about us; "it is running" is a claim about the
  // agent. A setup that wrote three files and could not start the session has
  // not given the person an agent, and saying so is the whole difference
  // between this product and a wizard that always says Done.
  create.setRunner((file, args) => {
    if (startsJob(file, args)) return { ok: false, stderr: 'Load failed: 5: Input/output error' };
    return { ok: true };
  });
  create.setDryRun(false);

  const r = create.createAgent({ ...BINS, name: 'dud', role: 'writer', displayName: 'Dudley' });
  assert.equal(r.outcome, create.OUTCOME.PARTIAL, 'a failed start was reported as success');
  assert.match(r.because, /could not start/);
  assert.ok(r.steps.some((s) => s.label === 'started it' && !s.ok),
    'the failing step is not visible in the record');
  // ⚠️ And NO display-name record survives the rollback (round 25): the
  // profile write used to happen mid-flow, and rollBack removes the plist
  // and worker dir but deliberately not profiles -- so a rolled-back
  // creation left "Dudley" waiting to dress any future agent under the
  // same slug. The write now happens only at CREATED.
  assert.equal(store.readProfile('dud').displayName, undefined,
    'a rolled-back creation left a display name for an agent that never existed');

  // ⚠️ And the files it DID write are still reported as written. A person whose
  // agent did not start needs to know what is on their computer -- "it all
  // failed" would be as untrue as "it all worked".
  assert.ok(r.steps.some((s) => s.label === 'wrote its instructions' && s.ok),
    'the steps that succeeded were erased by the one that failed');
});

// ⚠️ REMOVED: 'a session that starts but cannot be claimed is PARTIAL too'.
// It pinned an outcome that no longer exists rather than one that stopped being
// checked. The claim used to be a command Kosmos ran after starting the session,
// so it could fail on its own; it is now a line in the startup script, run by
// the job, after this function has returned. There is no moment at which we
// have a started session and a failed claim to report. What replaces it is
// stronger and lives in the claim test above: the line must be IN the script,
// so it runs at every start rather than once. The board seeing the agent as
// ours is what confirms it worked, and the creation screen watches for exactly
// that before it says the agent is up.

test('an existing agent is never quietly overwritten', WIN_LAUNCHD, () => {
  const calls = recorder();
  create.setDryRun(false);
  create.createAgent({ ...BINS, name: 'twice', role: 'pm' });
  const before = fs.readFileSync(create.instructionFile('twice'), 'utf8');

  const second = create.createAgent({ ...BINS, name: 'twice', role: 'writer' });
  assert.equal(second.outcome, create.OUTCOME.REFUSED);
  assert.match(second.because, /already an agent called twice/);
  assert.equal(fs.readFileSync(create.instructionFile('twice'), 'utf8'), before,
    'creating a second agent with the same name rewrote the first one’s instructions');
});

// ─────────────────────────────────────────────────────────────────────────────
// Roles
// ─────────────────────────────────────────────────────────────────────────────

test('every role ships a suggested first action', () => {
  // ⚠️ Not a nicety. Without one, a role lands the person on a working agent and
  // a blank prompt -- the exact blank box the role library exists to remove. A
  // role without a first action is not finished.
  for (const r of roles.ROLES) {
    assert.ok(r.firstAction && r.firstAction.length > 10,
      `role '${r.key}' has no suggested first action`);
    assert.ok(r.instructions.includes('{{NAME}}'),
      `role '${r.key}' never names the agent, so every one of them is anonymous`);
    assert.ok(r.blurb, `role '${r.key}' has nothing to show on the picker`);
  }
});

test('the roles where being wrong is expensive carry their limit in BOTH places', () => {
  // ⚠️ Legal was held out of the first set until the liability wording was
  // settled. Josh settled it on 2026-08-10: ship it, "but when they pick it out
  // say that it's not legal advice from a lawyer, same with the other roles we
  // greyed out". So the condition of shipping is the sentence being visible AT
  // THE MOMENT OF CHOICE.
  //
  // Both places, and each covers what the other cannot. The `caution` is what
  // the PERSON reads while choosing, before any work exists to be wrong about.
  // The instruction line is what the AGENT reads, every time it starts, long
  // after any setup screen has been clicked through. A role with only one of
  // them has a limit that either nobody sees or nobody follows.
  // ⚠️ EVERY cautioned role, DERIVED, each with the boundary its own
  // instructions must state -- and a cautioned role with no entry here FAILS
  // rather than slipping through, so the next caution added to the catalogue
  // arrives with its instruction half or arrives red. (Review round 1: the
  // literal three-key list left five cautions unpinned, and one of them --
  // support -- really did promise "never replies" while its instructions
  // never said so.)
  const BOUNDARY = {
    legal: /not a lawyer/i,
    finance: /do not give financial advice/i,
    // books is deliberately parallel to finance and not identical: recording
    // where analysis models, each caution saying the true thing about each
    // (catalogue build, 2026-08-16).
    books: /do not give financial or tax advice/i,
    ea: /draft, never send/i,
    email: /draft, never send/i,
    personal: /draft, never send or book/i,
    travel: /never book|do not book/i,
    social: /draft, never post/i,
    sales: /they send it, always/i,
    support: /draft, never send/i,
    recruiting: /every hiring decision is theirs/i,
    // Josh ruled autonomous briefing (2026-08-18). The pinned invariant
    // survives every wording of it: the PM does not attempt work outside
    // its skill -- it briefs the agent who has it.
    pm: /brief the agent who\s+has\s+it rather than attempting it badly/i,
    // #4555: the seeded catalogue's cautioned roles (joshualeestone/kosmos-catalogue, stored here
    // from test-support/catalogue-published/catalogue.json). Each states its boundary once in its own
    // instructions; the patterns allow the line wrap between words.
    cos: /draft,\s+never\s+send\s+or\s+accept/i,
    officemgr: /draft,\s+never\s+send/i,
    newsletter: /draft,\s+never\s+send/i,
    emailmkt: /draft,\s+never\s+send/i,
    ppc: /you\s+never\s+launch,\s+change\s+or\s+pay\s+for\s+ads/i,
    pr: /draft,\s+never\s+send/i,
    sociallead: /draft,\s+never\s+post/i,
    community: /draft,\s+never\s+post/i,
    salesdir: /sends\s+every\s+offer,\s+always/i,
    sdr: /draft,\s+never\s+send/i,
    cxlead: /draft,\s+never\s+send/i,
    csm: /draft,\s+never\s+send/i,
    orders: /never\s+issue\s+refunds/i,
    reviews: /draft,\s+never\s+post/i,
    booking: /never\s+book,\s+cancel\s+or\s+charge\s+anyone/i,
    cfo: /you\s+do\s+not\s+give\s+financial\s+advice/i,
    controller: /you\s+do\s+not\s+give\s+financial\s+or\s+tax\s+advice/i,
    payables: /never\s+pay\s+a\s+bill/i,
    payroll: /you\s+never\s+run\s+payroll/i,
    taxprep: /this\s+is\s+not\s+tax\s+advice/i,
    investor: /never\s+send\s+anything\s+to\s+investors/i,
    hrlead: /every\s+hiring\s+and\s+people\s+decision\s+is\s+theirs/i,
    policy: /you\s+are\s+not\s+a\s+lawyer/i,
    donors: /draft,\s+never\s+send/i,
    events: /never\s+book\s+or\s+pay\s+for\s+anything/i,
    wellness: /this\s+is\s+not\s+medical\s+advice/i,
    fitness: /this\s+is\s+not\s+medical\s+advice/i,
    nutrition: /this\s+is\s+not\s+medical\s+advice/i,
    healthadmin: /this\s+is\s+not\s+medical\s+advice/i,
    pcfo: /you\s+do\s+not\s+give\s+financial\s+advice/i,
    subscriptions: /never\s+cancel\s+or\s+switch\s+anything/i,
    investing: /you\s+do\s+not\s+give\s+financial\s+advice/i,
    brand: /draft,\s+never\s+post/i,
    shopper: /never\s+buy\s+anything\s+yourself/i,
    partnerships: /draft,\s+never\s+send/i,
    grants: /never\s+submit\s+an\s+application/i,
  };
  for (const role of roles.ROLES.filter((r) => r.caution)) {
    const mustSay = BOUNDARY[role.key];
    assert.ok(mustSay,
      `${role.key} carries a caution with no boundary expectation registered `
      + 'here; add one, because an unpinned caution is how a role ships '
      + 'promising what its agent was never told');
    assert.match(role.instructions, mustSay,
      `${role.key} does not state its own boundary, so the only thing holding `
      + 'it is a sentence the operator read once');
    // ⚠️ POSITIVE CONTROL, per the catalogue audit that produced two false
    // readings in one pass: a boundary check that cannot fail is the next
    // thing to quietly stop working. Removing the matched boundary from a
    // COPY must un-match it -- if the pattern still matches the stripped
    // text, it was matching something other than the boundary.
    assert.ok(!mustSay.test(role.instructions.replace(mustSay, '')),
      `${role.key}'s boundary pattern matches more than the boundary, so `
      + 'deleting the boundary would leave this check green');
  }
  // The choice-time halves for the two roles whose wording is a shipping
  // condition (Josh, 2026-08-10) stay pinned exactly:
  assert.match(roles.byKey('legal').caution, /not a lawyer|not legal advice/i);
  assert.match(roles.byKey('finance').caution, /not financial advice/i);

  // ⚠️ And the roles that DO NOT need one must not have it. A caution on every
  // role is a caution nobody reads -- the same reason the provenance marker was
  // taken off every card.
  // ea moved OUT of this list with the 2026-08-16 catalogue: it gained the
  // draft-never-send caution (the send-on-your-behalf roles all carry one).
  // pm moved OUT 2026-08-17 (Mona Lisa's ruling, 493b79d): its blurb is
  // the one in the catalogue claiming it acts on other agents, and until
  // agent-to-agent messaging (#51) exists that claim needs the same
  // caution the other overstating blurbs carry.
  // The rule this loop holds is unchanged: most roles carry none, so the
  // ones that do still mean something. The assertion below holds that line. With the #4555
  // catalogue 48 of 104 carry one (48 of the 102 on the menu), so there is a little headroom;
  // a new cautioned role may still mean rebalancing, not a bug.
  for (const key of ['writer', 'researcher', 'engineer', 'data', 'design']) {
    assert.ok(!roles.byKey(key).caution,
      `${key} carries a caution, and a warning on everything warns about nothing`);
  }
  assert.ok(roles.ROLES.filter((r) => r.caution).length < roles.ROLES.length / 2,
    'more than half the catalogue carries a caution, and a warning on most things warns about nothing');
});

test('the instructions name the agent, and carry no template language', () => {
  const text = roles.instructionsFor('pm', 'fixture-agent');
  assert.match(text, /You are \*\*fixture-agent\*\*/,
    'the agent is not named the way the board reads names — see the identity '
    + 'test below, which is what this emphasis is for');
  assert.doesNotMatch(text, /\{\{/, 'an unsubstituted placeholder shipped into an agent’s boot file');
  assert.equal(roles.instructionsFor('nosuch', 'fixture-agent'), null);
});

// ─────────────────────────────────────────────────────────────────────────────
// The name has to be free on the BOARD, not only on disk
// ─────────────────────────────────────────────────────────────────────────────

test('a name a live session already answers to is refused, even with no folder', () => {
  const calls = recorder();

  // ⚠️ The session is `casey-discord`; the board calls that agent `casey`,
  // because the roster STRIPS the suffix without requiring it. So creating
  // `casey` here makes two sessions with one name — the collision
  // `onePanePerSession` exists to survive, manufactured by us.
  //
  // Measured before this gate existed: the creation screen watched for a
  // session called `casey`, found the fleet's existing one, and reported
  // "casey is running" over a creation that had done nothing whatsoever.
  create.setDryRun(false);   // or the folder assertion below cannot fail
  status.setPaneSource(() => fleet.line({ session: 'casey-discord', title: 'idle' }));
  const taken = create.createAgent({ ...BINS, name: 'casey', role: 'pm' });

  assert.equal(taken.outcome, create.OUTCOME.REFUSED, 'a name already on the board was accepted');
  assert.match(taken.because, /something called casey is already running/);
  assert.equal(calls.filter(notARead).length, 0,
    'a refused name still started a session');
  assert.ok(!fs.existsSync(create.workerDir('casey')), 'a refused name still made a folder');

  // ⚠️ THE CONTROL. Same name, same runner, same everything except an empty
  // board. Without it, a `createAgent` that refused `casey` for some unrelated
  // reason — or refused everything — would pass every assertion above.
  status.setPaneSource(() => '');
  const free = create.createAgent({ ...BINS, name: 'casey', role: 'pm' });
  assert.equal(free.outcome, create.OUTCOME.CREATED,
    'the refusal above was not caused by the roster, so this test proves nothing about it');
});

/* #4279: fixtures that must be OUTSIDE every temp root live under $HOME (this file's SANDBOX
   is in temp). Each test removes its own in a finally. The exit and SIGINT/SIGTERM hooks are the
   backstop for a failed or interrupted run, unlocking a chmod 000 folder first. A SIGKILL runs
   no hook, so one can still strand a fixture there. */
const LEFTOVER_FIXTURES = [];
function homeFixture(prefix) {
  const d = fs.mkdtempSync(nodePath.join(os.homedir(), prefix));
  LEFTOVER_FIXTURES.push(d);
  return d;
}
function removeLeftoverFixtures() {
  for (const d of LEFTOVER_FIXTURES.splice(0)) {
    try { fs.chmodSync(d, 0o700); } catch { /* already gone */ }
    try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* best effort */ }
  }
}
/* The temp plists a leftover test makes are removed the same way. */
function tempFixture(prefix) {
  const d = fs.mkdtempSync(nodePath.join(os.tmpdir(), prefix));
  LEFTOVER_FIXTURES.push(d);
  return d;
}
process.on('exit', removeLeftoverFixtures);
for (const sig of ['SIGINT', 'SIGTERM']) process.once(sig, () => { removeLeftoverFixtures(); process.kill(process.pid, sig); });

/* #4279: a LEFTOVER job holding the name is booted out; anything else still refuses.
   The runner is stateful: `print` describes the job until `bootout` runs, then
   describes nothing, which is what launchctl does. */

function leftoverRunner(printedPath, { bootoutWorks = true, verifyThrows = null, verifyReturns = null } = {}) {
  const calls = [];
  let loaded = true;
  create.setRunner((file, args) => {
    calls.push([file, args]);
    if (args && args[0] === 'print' && verifyThrows && calls.some(([, a]) => a && a[0] === 'bootout')) throw verifyThrows;
    if (args && args[0] === 'print' && verifyReturns && calls.some(([, a]) => a && a[0] === 'bootout')) return verifyReturns;
    if (args && args[0] === 'print') {
      /* Real `launchctl print` THROWS for a service that is not there (run() is
         execFileSync), so once booted out this throws, as the real one does. */
      if (!loaded) { const e = new Error('Command failed: /bin/launchctl print'); e.status = 113; e.stderr = 'Bad request.\nCould not find service "x" in domain for user gui: 501'; throw e; }
      return printedPath !== undefined
        ? { ok: true, stdout: `gui/501/x = {\n\tactive count = 1\n\tpath = ${printedPath}\n\tstate = spawn scheduled\n\truns = 8096\n\tlast exit code = 1\n}\n` }
        : { ok: true, stdout: 'x = { ... }' };
    }
    if (args && args[0] === 'bootout' && bootoutWorks) loaded = false;
    return { ok: true, stdout: '' };
  });
  create.setDryRun(false);
  return calls;
}
const bootedOut = (calls) => calls.some(([, a]) => a && a[0] === 'bootout');

test('#4279: a leftover job loaded from a TEMP plist is booted out and the agent is created', { ...WIN_LAUNCHD, ...LINUX_LAUNCHD_TEMP }, () => {
  // The measured case: a 09-24 test left com.kosmos.agent.josh loaded from T/rx-launch-*.
  const dir = tempFixture('rx-launch-');
  const leaked = nodePath.join(dir, 'com.kosmos.agent.leftover-temp.plist');
  fs.writeFileSync(leaked, '<plist/>');
  const calls = leftoverRunner(leaked);
  const logged = [];
  const origLog = console.log;
  console.log = (...a) => { logged.push(a.join(' ')); };
  let r;
  try { r = create.createAgent({ ...BINS, name: 'leftover-temp', role: 'pm' }); } finally { console.log = origLog; }
  assert.ok(logged.some((l) => l.includes('removed a leftover startup job for leftover-temp') && l.includes(leaked) && l.includes('its startup file is in a temporary folder')), 'the removal was not logged with its file and reason');
  assert.ok(r.steps.some((s) => s.ok && s.label.includes('its startup file is in a temporary folder')), 'the step does not give the reason');
  assert.equal(r.outcome, create.OUTCOME.CREATED, r.because || '');
  assert.ok(bootedOut(calls), 'the leftover job was not booted out');
  // The one destructive call must target THIS agent's own label, and so must the verify.
  const target = `gui/${process.getuid()}/${create.serviceLabel('leftover-temp')}`;
  assert.deepEqual(calls.filter(([, a]) => a && a[0] === 'bootout').map(([, a]) => a), [['bootout', target]], 'the bootout targeted another label');
  assert.ok(calls.filter(([, a]) => a && a[0] === 'print').every(([, a]) => a[1] === target), 'a print looked at another label');
  assert.ok(r.steps.some((s) => /removed a leftover startup entry/.test(s.label) && s.ok && s.label.includes(leaked)), 'the removal is not reported as a step naming the file it removed');
});

test('#4279: a leftover job whose plist is GONE is booted out and the agent is created', LX(WIN_LAUNCHD, LINUX_NO_EQUIVALENT_WHY), () => {
  const calls = leftoverRunner(nodePath.join(os.homedir(), 'nowhere-4279', 'com.kosmos.agent.leftover-gone.plist'));
  const r = create.createAgent({ ...BINS, name: 'leftover-gone', role: 'pm' });
  assert.equal(r.outcome, create.OUTCOME.CREATED, r.because || '');
  assert.ok(bootedOut(calls));
});

test('#4279: a job loaded from THIS board\'s own plist path is still refused, never booted out', LX(WIN_LAUNCHD, LINUX_NO_EQUIVALENT_WHY), () => {
  const calls = leftoverRunner(create.plistPath('leftover-ours'));
  const r = create.createAgent({ ...BINS, name: 'leftover-ours', role: 'pm' });
  assert.equal(r.outcome, create.OUTCOME.REFUSED);
  assert.doesNotMatch(r.because, /did not make/, 'our own plist was called a file Kosmos did not make');
  assert.match(r.because, /already set to start on this computer/);
  assert.ok(!bootedOut(calls), 'it unloaded a job loaded from our own plist path');
});

test('#4279: isOurs and leftoverJob treat our own EXISTING plist under its real path as ours', { ...WIN_LAUNCHD, ...NO_SECOND_SPELLING }, () => {
  /* Unit level on purpose: through createAgent an existing own plist is refused earlier ("no folder
     for it") and launchctl is never asked, so a create-level test of this arm tests nothing. */
  const own = create.plistPath('leftover-ownreal');
  fs.mkdirSync(nodePath.dirname(own), { recursive: true });
  fs.writeFileSync(own, '<plist/>');
  try {
    const real = fs.realpathSync.native(own);
    assert.notEqual(real, own, 'the fixture does not exercise a second spelling');
    assert.equal(create.isOurs(real, own), true);
    assert.equal(create.isOurs(own, own), true);
    assert.equal(create.isOurs(nodePath.join(nodePath.dirname(real), 'someone-else.plist'), own), false);
    // A relative spelling of our OWN path: resolved against the cwd it IS ours, and it must still be refused.
    assert.equal(create.isOurs(nodePath.relative(process.cwd(), own), own), false);
    assert.equal(create.leftoverJob(`x = {\n\tpath = ${real}\n}\n`, own), null, 'our own plist was judged a leftover');
  } finally { fs.rmSync(own, { force: true }); }
});

test('#4279: our own ABSENT plist printed by its real folder path is never booted out as gone', { ...LX(WIN_LAUNCHD, LINUX_NO_EQUIVALENT_WHY), ...NO_SECOND_SPELLING }, () => {
  const own = create.plistPath('leftover-ownabsent');
  fs.mkdirSync(nodePath.dirname(own), { recursive: true });
  const printed = nodePath.join(fs.realpathSync.native(nodePath.dirname(own)), nodePath.basename(own));
  assert.ok(printed !== own && !fs.existsSync(own), 'the fixture does not exercise an absent second spelling');
  const calls = leftoverRunner(printed);
  const r = create.createAgent({ ...BINS, name: 'leftover-ownabsent', role: 'pm' });
  assert.equal(r.outcome, create.OUTCOME.REFUSED);
  assert.ok(!bootedOut(calls), 'it unloaded our own job because its /private spelling read as gone');
});

test('#4279: a job whose plist EXISTS outside a temp folder is still refused, never booted out', LX(WIN_LAUNCHD, LINUX_NO_EQUIVALENT_WHY), () => {
  // A file present on every Mac and never in a temp root, wherever the checkout sits.
  const calls = leftoverRunner('/etc/hosts');
  const r = create.createAgent({ ...BINS, name: 'leftover-live', role: 'pm' });
  assert.equal(r.outcome, create.OUTCOME.REFUSED);
  assert.ok(!bootedOut(calls), 'it unloaded a job it cannot prove is dead');
});

test('#4279: a verify print that ANSWERS ok:false (not a not-found throw) is not proof the job left', { ...WIN_LAUNCHD, ...LINUX_LAUNCHD_TEMP }, () => {
  const dir = tempFixture('rx-launch-');
  const leaked = nodePath.join(dir, 'com.kosmos.agent.leftover-okfalse.plist');
  fs.writeFileSync(leaked, '<plist/>');
  leftoverRunner(leaked, { verifyReturns: { ok: false, stdout: '', liveExecutionRefused: true } });
  const r = create.createAgent({ ...BINS, name: 'leftover-okfalse', role: 'pm' });
  assert.equal(r.outcome, create.OUTCOME.REFUSED, 'an unconfirmed removal created the agent');
  assert.match(r.because, /removing it did not work/);
});

test('#4279: a bootout that does not take is still a refusal, not a creation', { ...WIN_LAUNCHD, ...LINUX_LAUNCHD_TEMP }, () => {
  const dir = tempFixture('rx-launch-');
  const leaked = nodePath.join(dir, 'com.kosmos.agent.leftover-stuck.plist');
  fs.writeFileSync(leaked, '<plist/>');
  const calls = leftoverRunner(leaked, { bootoutWorks: false });
  const r = create.createAgent({ ...BINS, name: 'leftover-stuck', role: 'pm' });
  assert.equal(r.outcome, create.OUTCOME.REFUSED);
  assert.ok(bootedOut(calls), 'precondition: it tried');
  assert.ok(!calls.some(([, a]) => a && a[0] === 'bootstrap'), 'it loaded a second job over one that would not leave');
  assert.ok(r.steps.some((s) => /would not leave/.test(s.label) && s.ok === false), 'the failed removal is not reported');
  assert.match(r.because, /removing it did not work/, 'the refusal does not say the cleanup was tried');
});

test('#4279: OUR OWN plist, present but unreadable, is never called a file Kosmos did not make', LX(WIN_LAUNCHD, LINUX_NO_EQUIVALENT_WHY), () => {
  const own = create.plistPath('leftover-ownlocked');
  fs.mkdirSync(nodePath.dirname(own), { recursive: true });
  fs.writeFileSync(own, '<plist/>');
  const dir = nodePath.dirname(own);
  const mode = fs.statSync(dir).mode & 0o777;
  leftoverRunner(own);
  fs.chmodSync(dir, 0o000);
  let r;
  try { r = create.createAgent({ ...BINS, name: 'leftover-ownlocked', role: 'pm' }); }
  finally { fs.chmodSync(dir, mode); fs.rmSync(own, { force: true }); }
  if (process.getuid && process.getuid() === 0) return; // root reads through 000
  assert.equal(r.outcome, create.OUTCOME.REFUSED);
  assert.doesNotMatch(r.because, /did not make/, 'our own unreadable plist was called a file Kosmos did not make');
});

test('#4279: a NON-own plist that exists but cannot be read is refused, and named, never called gone', LX(WIN_LAUNCHD, LINUX_NO_EQUIVALENT_WHY), () => {
  const locked = homeFixture('.kosmos-4279-foreign-');
  const foreign = nodePath.join(locked, 'com.kosmos.agent.leftover-foreign.plist');
  fs.writeFileSync(foreign, '<plist/>');
  const calls = leftoverRunner(foreign);
  fs.chmodSync(locked, 0o000);
  let r;
  try { r = create.createAgent({ ...BINS, name: 'leftover-foreign', role: 'pm' }); }
  finally { fs.chmodSync(locked, 0o700); fs.rmSync(locked, { recursive: true, force: true }); }
  if (process.getuid && process.getuid() === 0) return; // root reads through 000
  assert.equal(r.outcome, create.OUTCOME.REFUSED);
  assert.ok(!calls.some(([, a]) => a && a[0] === 'bootout'), 'an unreadable plist was booted out');
  assert.match(r.because, /did not make/, 'an unreadable foreign plist got the "nothing else left of it" message');
  assert.ok(r.because.includes(foreign), 'the refusal does not name the file');
});

test('#4279: a RELATIVE printed path is refused with the generic message and never booted out', LX(WIN_LAUNCHD, LINUX_NO_EQUIVALENT_WHY), () => {
  // A relative path that DOES resolve against the cwd, so only the isAbsolute guard keeps it from
  // being stat'd and named as a file Kosmos did not make.
  const real = nodePath.join(fs.mkdtempSync(nodePath.join(os.tmpdir(), 'rel-4279-')), 'com.kosmos.agent.leftover-relative.plist');
  fs.writeFileSync(real, '<plist/>');
  const rel = nodePath.relative(process.cwd(), real);
  assert.ok(!nodePath.isAbsolute(rel) && fs.existsSync(rel), 'the fixture is not a live relative path');
  const calls = leftoverRunner(rel);
  let r;
  try { r = create.createAgent({ ...BINS, name: 'leftover-relative', role: 'pm' }); } finally { fs.rmSync(nodePath.dirname(real), { recursive: true, force: true }); }
  assert.equal(r.outcome, create.OUTCOME.REFUSED);
  assert.ok(!calls.some(([, a]) => a && a[0] === 'bootout'));
  assert.match(r.because, /nothing else left of it/, 'a relative path was named as a file Kosmos did not make');
});

test('#4279: a verify that throws for any OTHER reason is not proof the job left', { ...WIN_LAUNCHD, ...LINUX_LAUNCHD_TEMP }, () => {
  const dir = tempFixture('rx-launch-');
  const leaked = nodePath.join(dir, 'com.kosmos.agent.leftover-timeout.plist');
  fs.writeFileSync(leaked, '<plist/>');
  const err = new Error('spawnSync /bin/launchctl ETIMEDOUT'); err.code = 'ETIMEDOUT';
  const calls = leftoverRunner(leaked, { bootoutWorks: false, verifyThrows: err });
  const r = create.createAgent({ ...BINS, name: 'leftover-timeout', role: 'pm' });
  assert.equal(r.outcome, create.OUTCOME.REFUSED, 'an unconfirmed removal went on to create');
  assert.ok(!calls.some(([, a]) => a && a[0] === 'bootstrap'));
});

test('#4279: a job loaded from a PRESENT plist outside temp is refused, and the refusal names that file', LX(WIN_LAUNCHD, LINUX_NO_EQUIVALENT_WHY), () => {
  leftoverRunner('/etc/hosts');
  const r = create.createAgent({ ...BINS, name: 'leftover-named', role: 'pm' });
  assert.equal(r.outcome, create.OUTCOME.REFUSED);
  assert.match(r.because, /\/etc\/hosts/, 'the refusal does not name the file it found');
});

test('#4279: a temp symlink to OUR OWN plist is ours, not a leftover', { ...WIN_LAUNCHD, ...LINUX_LAUNCHD_TEMP }, () => {
  // Split out of "leftoverJob reads only the first-level path" (#4919): off macOS the link is not under a temp root,
  // so null would hold whatever the own-path check did; here it reports as skipped instead.
  // A symlink in temp whose target is OUR plist is ours, not a leftover. Our plist is itself in
  // temp here (a launch root pointed there), so only the realpath own-path check can refuse it.
  const oursDir = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'k4279-ours-'));
  const tmpLink = nodePath.join(os.tmpdir(), `k4279-link-${process.pid}.plist`);
  try {
    const realOurs = nodePath.join(oursDir, 'com.kosmos.agent.a.plist'); fs.writeFileSync(realOurs, '');
    fs.symlinkSync(realOurs, tmpLink);
    assert.equal(create.leftoverJob(`\tpath = ${tmpLink}\n`, realOurs), null, 'a temp symlink to our own plist was treated as a leftover');
  } finally { fs.rmSync(tmpLink, { force: true }); fs.rmSync(oursDir, { recursive: true, force: true }); }
});

test('#4279: leftoverJob calls a plist in the system temp folder a temporary-folder leftover', { ...WIN_LAUNCHD, ...LINUX_LAUNCHD_TEMP }, () => {
  // Split out of the test below (#4919) so that on Linux, where os.tmpdir() is not one of tempRoots()'s macOS
  // /private folders, this one arm reports as skipped instead of vanishing inside a passing test.
  const ours = '/Users/x/Library/LaunchAgents/com.kosmos.agent.a.plist';
  const t = nodePath.join(os.tmpdir(), 'x-4279.plist'); fs.writeFileSync(t, '');
  try {
    const temp = create.leftoverJob(`\tpath = ${t}\n`, ours);
    assert.equal(temp.why, 'its startup file is in a temporary folder');
    assert.equal(temp.path, t);
  } finally { fs.rmSync(t, { force: true }); }
});

test('#4279: leftoverJob reads only the first-level path, and only temp or gone counts', WIN_LAUNCHD, () => {
  const ours = '/Users/x/Library/LaunchAgents/com.kosmos.agent.a.plist';
  assert.equal(create.leftoverJob('x = { ... }', ours), null, 'no path reported: not provable');
  assert.equal(create.leftoverJob(`\tpath = ${ours}\n`, ours), null, 'our own path');
  assert.equal(create.leftoverJob('\tpath = relative/x.plist\n', ours), null, 'a relative path');
  assert.equal(create.leftoverJob('\t\tpath = /nowhere-4279/x.plist\n', ours), null, 'a NESTED path line is not the job\'s plist');
  const gone = create.leftoverJob('\tpath = /nowhere-4279/x.plist\n', ours);
  assert.equal(gone.why, 'its startup file is gone');
  assert.equal(gone.path, '/nowhere-4279/x.plist', 'it reports a different file from the one launchd loaded');
  assert.equal(create.leftoverJob('\tpath = /etc/hosts\n', ours), null, 'present and not temp');
  // A `..` spelling that starts with a temp root but names a live plist elsewhere is NOT temp.
  const live = homeFixture('.kosmos-4279-live-');
  try {
    const lp = nodePath.join(live, 'com.kosmos.agent.a.plist'); fs.writeFileSync(lp, '');
    const dotdot = '/tmp/..' + fs.realpathSync.native(lp);
    assert.equal(create.leftoverJob(`\tpath = ${dotdot}\n`, ours), null, 'a /tmp/.. spelling of a live plist was treated as temp');
  } finally { fs.rmSync(live, { recursive: true, force: true }); }
  // A folder that only SHARES a root's letters is not under it.
  assert.equal(create.underRoot('/tmpfoo/x.plist', '/tmp'), false);
  assert.equal(create.underRoot('/var/foldersx/x.plist', '/var/folders'), false);
  assert.equal(create.underRoot('/tmp/x.plist', '/tmp'), true);
  assert.equal(create.underRoot('/tmp', '/tmp'), true);
  // A plist we cannot STAT (a permission error, not a deletion) is not "gone".
  const locked = homeFixture('.kosmos-4279-locked-');
  try {
    const inside = nodePath.join(locked, 'com.kosmos.agent.a.plist'); fs.writeFileSync(inside, '');
    fs.chmodSync(locked, 0o000);
    if (process.getuid && process.getuid() !== 0) {
      assert.equal(create.leftoverJob(`\tpath = ${inside}\n`, ours), null, 'an unreadable plist was treated as gone');
    }
  } finally { fs.chmodSync(locked, 0o700); fs.rmSync(locked, { recursive: true, force: true }); }
  // TMPDIR is not trusted: a present plist in a folder TMPDIR merely POINTS at is not a leftover.
  const persistent = homeFixture('.kosmos-4279-');
  const saved = process.env.TMPDIR;
  try {
    const p = nodePath.join(persistent, 'com.kosmos.agent.a.plist'); fs.writeFileSync(p, '');
    process.env.TMPDIR = persistent;
    assert.equal(create.leftoverJob(`\tpath = ${p}\n`, ours), null, 'a plist under a repointed TMPDIR was treated as a leftover');
  } finally {
    if (saved === undefined) delete process.env.TMPDIR; else process.env.TMPDIR = saved;
    fs.rmSync(persistent, { recursive: true, force: true });
  }
});

test('a machine we cannot ask about running agents is refused, not risked', WIN_LAUNCHD, () => {
  // ⚠️ FAIL CLOSED. "We could not check" is not "the name is free", and this is
  // the one place where guessing wrong makes a second agent under a live name.
  //
  // Both real shapes of the failure are exercised: `sh()` swallows a dead or
  // missing tmux and returns NULL, which `paneRoster` turns into a throw, and a
  // source that throws outright. The null one is the shape production actually
  // takes — a guard whose closed path only an injected throw can reach is not a
  // guard, which is exactly how the board's own tmux gate was found wrong.
  for (const [label, source] of [
    ['tmux answered nothing', () => null],
    ['tmux could not be run at all', () => { throw new Error('spawn ENOENT'); }],
  ]) {
    const calls = recorder();
    create.setDryRun(false);   // or the folder assertion below cannot fail
    status.setPaneSource(source);
    const r = create.createAgent({ ...BINS, name: 'fixture-blind', role: 'pm' });

    assert.equal(r.outcome, create.OUTCOME.REFUSED, `${label}: created an agent anyway`);
    assert.match(r.because, /could not check which agents are already running/);
    assert.equal(calls.filter(notARead).length, 0,
      `${label}: ran a command despite refusing`);
    assert.ok(!fs.existsSync(create.workerDir('fixture-blind')),
      `${label}: made a folder despite refusing`);
    create.setRunner(null);
  }

  // The control again: the same name goes through the moment the board answers.
  const calls = recorder();
  status.setPaneSource(() => '');
  assert.equal(create.createAgent({ ...BINS, name: 'fixture-blind', role: 'pm' }).outcome,
    create.OUTCOME.CREATED,
    'this name is refused whatever tmux says, so the assertions above are about nothing');
  assert.ok(calls.length > 0, 'a creation that reported success ran no commands');
});

test('a name never becomes shell text, and the validator still holds if it ever does', () => {
  // ⚠️ THE SURFACE IS GONE, which is the main thing the shared supervisor buys
  // beyond reviewability. The name used to be interpolated into a generated
  // bash script; it is now an ARGUMENT, so nothing about it is ever read by a
  // shell. The assertions at the bottom pin that it stayed gone.
  //
  // The property below is kept anyway. It is what the safety rested on before,
  // it costs nothing, and the name still becomes a directory, a service label
  // and a tmux session: anything `nameProblem` accepts is made only of
  // lower-case letters, digits, hyphen and underscore — a set with no quote, no
  // space, no metacharacter, no newline.
  const alphabet = ' \t\n\'"`$();|&<>*?![]{}\\/#~^%+=:,.@abzAZ09_-';
  let accepted = 0;
  for (const ch of alphabet) {
    for (const candidate of [`a${ch}b`, `${ch}ab`, `ab${ch}`]) {
      if (create.nameProblem(candidate) === null) {
        accepted += 1;
        // ⚠️ The property is about the name that gets USED, not the one that was
        // typed. The first version compared the raw candidate and failed on
        // ' ab' — which was a real finding, not a bad assertion: `nameProblem`
        // trimmed privately and `createAgent` trimmed again, so the validator
        // was answering about a string nobody would use and safety rested on
        // every caller happening to trim the same way. `cleanName` is now the
        // one trim, and this asserts the thing that actually matters.
        // ⚠️ `slugFor`, NOT `cleanName`, and the change is the whole of 6b in
        // one line. The name that becomes a directory, a service label and a
        // tmux session is the SLUG; `cleanName` now answers with the display
        // name, capitals and all. Asserting the display name here would be this
        // test measuring a string the machine never uses — which is the failure
        // shape `test-support/fleet` exists to make impossible one file over.
        assert.match(create.slugFor(candidate), /^[a-z0-9][a-z0-9_-]*$/,
          `'${candidate}' was accepted as a name, and it still becomes a directory, `
          + 'a service label and a tmux session');
      }
    }
  }
  // ⚠️ The anti-vacuity check. If the loop above accepted NOTHING the assertions
  // inside it never ran, and a `nameProblem` that refused everything would pass
  // this test while breaking the product.
  assert.ok(accepted > 0, 'no candidate was accepted, so the assertions above never ran');

  // ⚠️ AND THE SURFACE STAYED CLOSED. The supervisor takes its agent as an
  // argument, so there is nothing to quote and nothing to escape. A future
  // version that goes back to writing the name into the script would put the
  // whole class back, and this is what would notice.
  const script = supervisorText();
  assert.match(script, /SESSION="\$\{1/, 'the supervisor does not take its agent as an argument');
  assert.doesNotMatch(script, /SESSION='/,
    'the supervisor interpolates a name into shell text again, which is the surface '
    + 'removing the per-agent script was meant to close');
});

test('the board can read the identity the creation writes, for every role', WIN_LAUNCHD, () => {
  // ⚠️ THE COUPLING, tested from both ends and for every role rather than for
  // the one I happened to try. `roles` writes the instruction file; `status`
  // parses it to answer "who is this agent". Nothing but this test connects
  // them, and when they disagreed every created agent arrived on the board as
  // an anonymous machine name with no role — the product's own first-run
  // outcome, broken by a missing pair of asterisks in a template.
  //
  // Asserting the PROPERTY (the board derives a name and a role) rather than
  // the format: a template may be reworded freely, and a rewording that makes
  // the agent unreadable has to fail here.
  const calls = recorder();
  create.setDryRun(false);

  for (const role of roles.ROLES) {
    const name = `ident-${role.key}`;
    // own refuses without a label by design (its own test); the identity
    // property still has to hold for its example text.
    const made = create.createAgent({ ...BINS, name, role: role.key,
      ...(role.key === 'own' ? { label: 'Own Thing' } : {}) });
    assert.equal(made.outcome, create.OUTCOME.CREATED, made.because);

    const identity = status.readIdentity(name);
    assert.equal(identity.derived, true,
      `${role.key}: the board cannot work out who this agent is, so its card will `
      + 'show a raw session name flagged as a machine name');
    assert.equal(identity.displayName, name, `${role.key}: the board reads a different name`);
    assert.ok(identity.role && identity.role.length > 2,
      `${role.key}: the board reads no role from the file this role wrote`);
  }
  assert.ok(calls.length >= roles.ROLES.length, 'no agent was actually created, so this proves nothing');
});

test('an agent is refused when the programs it is made of are not on this machine', () => {
  // ⚠️ Without this, creation reported CREATED, the screen waited thirty
  // seconds and then said it did not know why, and launchd was left respawning
  // an instantly-failing job every thirty seconds for as long as the machine
  // was on. The defaults are THIS machine's paths -- an npm-global Claude or an
  // Intel Mac's Homebrew is enough to hit it.
  const calls = recorder();
  create.setDryRun(false);

  for (const [what, bins] of [
    ['Claude', { claudeBin: '/nope/claude', tmuxBin: '/bin/echo' }],
    ['tmux', { claudeBin: '/bin/echo', tmuxBin: '/nope/tmux' }],
  ]) {
    const r = create.createAgent({ ...bins, name: 'no-binary', role: 'pm' });
    assert.equal(r.outcome, create.OUTCOME.REFUSED, `${what} missing: created anyway`);
    assert.match(r.because, /could not find/);
    assert.ok(!fs.existsSync(create.workerDir('no-binary')), `${what} missing: made a folder anyway`);
    assert.equal(calls.filter(notARead).length, 0,
      `${what} missing: ran a command anyway`);
  }

  // A path that could break out of the shell text it is written into is refused
  // on its shape rather than on whether it happens to exist.
  const nasty = create.createAgent({
    claudeBin: "/bin/echo';id;'", tmuxBin: '/bin/echo', name: 'no-binary', role: 'pm',
  });
  assert.equal(nasty.outcome, create.OUTCOME.REFUSED, 'a path carrying shell syntax was accepted');

  // THE CONTROL: the same name goes through with both programs present.
  assert.equal(create.createAgent({ ...BINS, name: 'no-binary', role: 'pm' }).outcome,
    create.OUTCOME.CREATED, 'this name is refused whatever the paths, so the above proves nothing');
});

test('a write that fails stops the creation instead of loading a job that cannot work', WIN_LAUNCHD_FAIL, () => {
  // ⚠️ Only the folder and the start gated the outcome, so a failed write still
  // returned CREATED -- "set up and starting" over an agent whose startup
  // script was never written. That is worse than untrue: bash exits at once on
  // a missing script and KeepAlive restarts it, so the machine gets a job that
  // fails every thirty seconds forever. And the screen built on this used to tell
  // the person "the folder and the instructions are on your computer either way"
  // (that reassurance was removed in #2193), which was false in exactly the case
  // that produced it -- which is why a failed write returns PARTIAL (with its own
  // reason) rather than CREATED.
  const calls = recorder();
  create.setDryRun(false);

  const realWrite = fs.writeFileSync;
  try {
    fs.writeFileSync = (file, ...rest) => {
      if (String(file).endsWith('CLAUDE.md')) throw new Error('disk full');
      return realWrite(file, ...rest);
    };
    const r = create.createAgent({ ...BINS, name: 'half-made', role: 'pm' });

    assert.equal(r.outcome, create.OUTCOME.PARTIAL, 'a half-written agent was reported as created');
    assert.match(r.because, /could not write everything/);
    assert.ok(r.steps.some((s) => s.label === 'wrote its instructions' && !s.ok),
      'the failing step is not visible in the record');
    assert.equal(calls.filter(notARead).length, 0,
      'the job was loaded anyway, so launchd now retries a missing script every thirty seconds');
  } finally {
    fs.writeFileSync = realWrite;
  }

  // THE CONTROL: with writing working, the same name is created and the job IS
  // loaded -- otherwise this test would pass against a createAgent that refused
  // everything.
  const calls2 = recorder();
  const ok = create.createAgent({ ...BINS, name: 'half-made-2', role: 'pm' });
  assert.equal(ok.outcome, create.OUTCOME.CREATED, ok.because);
  // `enable` is excluded by name, as in the start test: a successful create also
  // runs it first (#4254), and it starts nothing. Everything else still counts.
  assert.equal(calls2.filter(notAReadOrPrep).length, 1,
    'the control did not actually load a job');
  // #5500 review 5: and that one call is the start, not some other command the filter let through.
  assert.ok(calls2.filter(notAReadOrPrep).every(([f, a]) => startsJob(f, a)), 'the one remaining call is not a start');
});

test('the startup script will not kill a session it cannot prove is ours', () => {
  // ⚠️ The kill was unconditional, and it runs at every login and after every
  // crash -- so a person who happened to have a tmux session of this name would
  // have had it destroyed with no warning by a job installed weeks earlier. The
  // board refuses to act on any pane it cannot tie to a name; a script that
  // kills one is that rule broken from the outside.
  const script = supervisorText();

  // ⚠️ The ORDER of these two lines is no longer asserted here, and that is a
  // correction rather than a loss. Comparing line indexes matched the words
  // inside a comment the moment one mentioned `kill-session`, and it could
  // never have caught the thing it was written for anyway: moving the kill out
  // of the ours-branch keeps the order and restores the bug. The behavioural
  // test below RUNS this script against a fake tmux and asserts no kill
  // reaches a session that is not ours, which is the real guarantee. What is
  // left here is the presence of the parts, which is worth pinning cheaply.
  assert.ok(script.includes('@kosmos_agent'), 'the script never checks whose session it is');
  assert.ok(script.includes('kill-session'), 'the script can never replace a crashed agent');

  // And it WAITS rather than exiting: exiting would have launchd restart it
  // every thirty seconds against a session it must not touch. The poll is short
  // because the screen only waits thirty seconds in total, so a name that frees
  // up must not cost more than that before the agent starts. Since #579 the
  // interval rides a test seam, so the pin holds the DEFAULT (the thing the
  // thirty-second reasoning depends on) rather than a literal sleep line;
  // tools/test-supervisor-wait.sh runs the loop for the behaviour.
  assert.match(script, /WAIT_POLL_SECS:-5\}/, 'the short poll default moved; the screen’s thirty-second wait depends on it');
  assert.match(script, /sleep "\$POLL_SECS"/, 'nothing waits for the other session to end');
  assert.match(script, /waiting rather than killing it/, 'nothing says why the agent has not started');
  // #579's own pins: the not-ours wait must be able to SAY it is failing --
  // an escalation that names the blockage and repeats -- and must never
  // quietly give up (no exit on the not-ours path; the loop's only ends are
  // the holder ending or an ours-branch).
  assert.match(script, /STILL WAITING/, 'the not-ours wait went silent again after the first warning');
  assert.match(script, /held by a session we did not create/, 'the escalation stopped naming the failure');
});

test('the startup script names its session exactly, not by prefix', () => {
  // ⚠️ tmux's default target resolution falls back to a PREFIX MATCH. Measured
  // on this machine: with only `angel-discord` running, `tmux has-session -t
  // ang` exits 0 and `-t "=ang"` correctly fails. So an agent named `sam`
  // created beside a `samantha-discord` session would find the WRONG session in
  // its wait loop, read a claim that can never equal its own name, and sleep
  // forever -- and once its own session ended, the supervision loop would never
  // exit, so launchd would never bring it back. Two silent hangs, both invisible
  // to the screen, which can only say "it has not come up".
  //
  // The creation-time roster check cannot catch this: it compares exact names in
  // JavaScript, and the prefix match happens later, inside tmux.
  const script = supervisorText();
  assert.match(script, /TARGET="=\$SESSION"/,
    'the supervisor does not build an exact-match target from the agent it was given');

  // The target spelling is per-command, so it is asserted per-command. kosmos#10819 measured it on tmux 3.5a and 3.7c, and
  // supervisor.exacttarget-10819.test.js runs these lines against a real tmux: `has-session` and `kill-session` are
  // exact with "=name" ("$TARGET"); `list-panes`, `set-option` and `show-options` are exact only with "=name:"
  // ("$TARGET:"), since "=name" is a prefix match for list-panes and is rejected by the option commands.
  const EXACT = ['has-session', 'kill-session'];
  const EXACT_COLON = ['list-panes'];
  const OPTIONS = ['set-option', 'show-options'];
  let checked = 0;
  for (const line of script.split('\n')) {
    if (line.trim().startsWith('#') || !/-t /.test(line)) continue;
    const cmd = (line.match(/"\$TMUX_BIN" ([a-z-]+)/) || [])[1];
    if (EXACT.includes(cmd)) {
      checked += 1;
      assert.match(line, /-t "\$TARGET"/,
        `${cmd} resolves its target by PREFIX, so it can act on another session: ${line.trim()}`);
    } else if (EXACT_COLON.includes(cmd)) {
      checked += 1;
      assert.match(line, /-t "\$TARGET:"/,
        `${cmd} needs "=name:" to be exact ("=name" still matches a longer name or a window): ${line.trim()}`);
    } else if (OPTIONS.includes(cmd)) {
      checked += 1;
      /* #4530: or the session's ID ("$_sid", from session_id_exact): an id names exactly one session. */
      /* kosmos#8988: or the agent's pane id ("$_p", read from list-panes at launch): a pane id names exactly one pane,
         and remain-on-exit and the pane-died hook must be on the agent's pane alone, never the window or session. */
      assert.match(line, cmd === 'set-option' && / -p[a-z]* /.test(line) ? /-t "\$_p"/ : /-t "\$(TARGET:|_sid)"/,
        `${cmd} rejects "=name" and prefix-matches a bare name, so this line can miss or hit another session: ${line.trim()}`);
    }
  }
  assert.ok(checked >= 5, 'no tmux target lines were checked, so this proves nothing');

  // The session is CREATED with the plain name -- `new-session -s` takes a
  // literal, and an `=` there would become part of the name.
  // Panes are made through tmux_new_session, which runs new-session with the pane's PATH (kosmos-relay#939).
  assert.match(script, /(?:new-session|tmux_new_session) -d -s "\$SESSION"/,
    'the session is created with the match syntax in its name');
});

/* #5432: the -discord half of the test below, on its own so it runs on Linux too (its refusal comes before any job). */
test('a name ending in -discord is refused before anything runs', () => {
  const calls = recorder();
  create.setDryRun(false);
  // A name ending in -discord. The board files that agent under the stripped
  // name, so it collides with a real agent AND its own card is anonymous.
  assert.match(create.nameProblem('angel-discord') || '', /-discord/,
    'a name the board would file under somebody else was accepted');
  assert.equal(create.createAgent({ ...BINS, name: 'angel-discord', role: 'pm' }).outcome,
    create.OUTCOME.REFUSED);
  assert.equal(calls.length, 0, 'a refused name still ran a command');
});

test('the refusals that protect a name are each reachable and each tested (the leftover launchd job)', onLinux('it writes an orphan plist; the Linux equivalent, an orphan unit, is refused in create.linux-4918.test.js (review 27)'), () => {
  // ⚠️ Two of these could have been DELETED with the whole suite green, which
  // is the same as not having them. A guard nothing exercises is a comment.
  const calls = recorder();
  create.setDryRun(false);

  // A leftover launchd job with no folder: the exact state the README tells
  // people to expect. (Remove exists now and deletes nothing, so the halves can
  // still come apart; what is still manual is DELETE.)
  /* kosmos#8466: the job as this platform keeps it (jobfixture.jobPath; the plist on macOS, unchanged). On Windows it
     is the Scheduled Task's file, which nameHeld reads now; this test passed there only because nameHeld read a plist
     Windows never uses. Asked each time (jobfixture: it also installs its stand-in Task Scheduler on Windows). */
  const orphan = 'orphan-job';
  fs.mkdirSync(nodePath.dirname(jobfixture.jobPath(orphan)), { recursive: true });
  fs.writeFileSync(jobfixture.jobPath(orphan), '<plist/>', 'utf8');
  const refused = create.createAgent({ ...BINS, name: orphan, role: 'pm' });
  assert.equal(refused.outcome, create.OUTCOME.REFUSED,
    'a name whose launchd job is still installed was accepted, so the plist gets '
    + 'overwritten and bootstrap then fails with the wrong reason');
  assert.match(refused.because, /still set to start/);
  assert.equal(calls.length, 0, 'a refused name still ran a command');

  // THE CONTROL: with the job gone, the same name goes through.
  fs.rmSync(jobfixture.jobPath(orphan));
  assert.equal(create.createAgent({ ...BINS, name: orphan, role: 'pm' }).outcome,
    create.OUTCOME.CREATED, 'this name is refused whatever is on disk, so the above proves nothing');
});

test('a length problem says it is a length problem', () => {
  // A person who typed one character was told to use letters, numbers, hyphens
  // and underscores -- a rule they had not broken, with nothing pointing at the
  // one they had.
  assert.match(create.nameProblem('a'), /two characters/);
  assert.match(create.nameProblem('x'.repeat(33)), /32 characters/);
  // And the character rule still answers for a character problem. #2605: a
  // period is no longer one (it folds to a hyphen, like a space), so the
  // example is a comma, which still survives slugFor and fails NAME_RE.
  assert.match(create.nameProblem('has,comma'), /letters, numbers/);
  assert.match(create.nameProblem('has\ttab'), /plain spaces/, 'a tab inside a name is a character problem said in its own words');
});

/**
 * Run the shipped startup script for real, against a fake tmux.
 *
 * ⚠️ The tests above assert the script's TEXT — that a check appears before a
 * kill, that a `sleep 5` exists somewhere. That is not the same as asserting
 * behaviour, and the gap is exactly wide enough to hide the bug: move
 * `kill-session` out of the ours-branch and into the loop body and the
 * destroy-a-stranger's-session defect is fully restored with those assertions
 * green. This is the one generated artifact on this branch that can end a live
 * agent, so it gets exercised rather than read.
 *
 * The fake records every call and answers from a scripted world. `has-session`
 * answers yes once and no afterwards, so every loop in the script terminates.
 */
function runLauncher({ claim, paneCommands, env, model, runner, workdir }) {
  const dir = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'launcher-'));
  const log = nodePath.join(dir, 'calls.log');
  const fake = nodePath.join(dir, 'tmux');
  fs.writeFileSync(fake, `#!/bin/bash
echo "$@" >> ${JSON.stringify(log)}
# new-session's argv, one per line, so a value with a space is seen as ONE
# argument (calls.log joins with spaces and cannot tell).
[ "$1" = new-session ] && printf '%s\\n' "$@" > ${JSON.stringify(nodePath.join(dir, 'new-session.argv'))}
case "$1" in
  has-session)
    # Present the first time only, so both loops terminate.
    if [ -f ${JSON.stringify(nodePath.join(dir, 'seen'))} ]; then exit 1; fi
    touch ${JSON.stringify(nodePath.join(dir, 'seen'))}
    exit 0
    ;;
  show-options) echo ${JSON.stringify(claim)}; exit 0 ;;
  list-panes) printf '%s\\n' ${paneCommands.map((c) => JSON.stringify(c)).join(' ')}; exit 0 ;;
  *) exit 0 ;;
esac
`, { mode: 0o755 });

  // ⚠️ The SHIPPED script, run with the argument vector DERIVED FROM THE JOB.
  //
  // Hardcoding the order here would have been two definitions of one fact:
  // swap `name` and `workerDir` in `plistFor` and every test stays green while
  // every real agent is started with its working directory as its session name.
  // So the harness reads the plist the product actually writes, and substitutes
  // only the two paths it needs to redirect (the fake tmux, and this run's
  // directory). If the order ever changes, this changes with it or fails.
  // ⚠️ Install first, so the harness does not depend on an earlier test in this
  // file having created an agent. It ran the INSTALLED copy while every textual
  // assertion read the repo file, which worked only by order.
  create.installSupervisor();
  const argv = jobArguments('probe', { model, runner }).map((a) => {
    if (a === create.workerDir('probe')) return workdir || nodePath.join(dir, 'work');
    if (a === '/opt/homebrew/bin/tmux') return fake;
    return a;
  });
  // ⚠️ THE JOB'S ENVIRONMENT IS PASSED, NOT INHERITED. launchd hands the
  // supervisor CLAUDE_CONFIG_DIR / CODEX_HOME / KOSMOS_PORT through the plist;
  // here the caller says which are set. A key given as `undefined` is REMOVED
  // rather than left to whatever this test process happens to carry (a
  // developer's own CLAUDE_CONFIG_DIR would otherwise make the unset case
  // untestable, and pass).
  // kosmos#9574: every launch here runs the supervisor to its end, where it pauses 2 s between two "session gone"
  // answers before retiring the run's token. The fake tmux's answer never changes in those 2 s, so the pause tests
  // nothing here: 0 (supervisor.tmux-reader-2955 pins the shipped 2). A caller's env can still set it.
  const spawnEnv = { ...process.env, AGENT_WORKFORCE_GONE_RECHECK_SECS: '0' };
  for (const [k, v] of Object.entries(env || {})) {
    if (v === undefined) delete spawnEnv[k]; else spawnEnv[k] = v;
  }
  require('node:child_process').execFileSync('/bin/bash', argv, { timeout: 20000, stdio: 'pipe', env: spawnEnv });
  const calls = fs.readFileSync(log, 'utf8').trim().split('\n');
  const argvFile = nodePath.join(dir, 'new-session.argv');
  // ⚠️ `calls` is the space-joined call log every test above reads, and it
  // also CARRIES the launch's argument vector with boundaries intact as
  // `calls.newSession` (null when nothing was launched, the adopt path, so a
  // test can tell "not passed" from "not run"). A property on the array
  // rather than a new return shape, so the callers reading `calls.some(...)`
  // stay as they are.
  calls.newSession = fs.existsSync(argvFile)
    ? fs.readFileSync(argvFile, 'utf8').replace(/\n$/, '').split('\n')
    : null;
  fs.rmSync(dir, { recursive: true, force: true });
  return calls;
}

test('the startup script, actually run, never kills a session that is not ours', WIN_BASH_SUPERVISOR, () => {
  // Somebody else's session is sitting on the name.
  const calls = runLauncher({ claim: 'somebody-else', paneCommands: ['zsh'] });
  assert.ok(!calls.some((c) => c.startsWith('kill-session')),
    "the script killed a session it could not prove was ours, which is somebody's "
    + 'work destroyed by a job installed weeks earlier');
  // ⚠️ The claim must never land on a session we did not create. It is fine for
  // it to happen AFTER a new-session -- the stranger's session ended, we waited
  // it out, and the one we then made is ours. What must never happen is a claim
  // with no creation before it.
  //
  // The first version of this assertion said the claim must not appear at all,
  // which was simply false about correct behaviour: the fake reports the
  // session gone on the second look, so the script rightly proceeds. A
  // behavioural test can assert the wrong thing as easily as a textual one, and
  // this one found that out on its first run.
  const claimAt = calls.findIndex((c) => c.includes('@kosmos_agent probe'));
  const createdAt = calls.findIndex((c) => c.startsWith('new-session'));
  if (claimAt > -1) {
    assert.ok(createdAt > -1 && createdAt < claimAt,
      "the script stamped our claim on a session it did not create, which the next "
      + 'run would then recognise as ours and kill');
  }
});

test('the startup script, actually run, adopts a healthy agent instead of restarting it', WIN_BASH_SUPERVISOR, () => {
  // Ours, and Claude is running in it. Killing it here throws away the
  // conversation -- and this file tells people they can run it by hand.
  const calls = runLauncher({ claim: 'probe', paneCommands: ['2.1.227'] });
  assert.ok(!calls.some((c) => c.startsWith('kill-session')),
    'a healthy running agent was killed and restarted, losing everything it remembered');
  assert.ok(!calls.some((c) => c.startsWith('new-session')),
    'a second session was started over a healthy one');
  assert.ok(calls.some((c) => c.includes('@kosmos_agent probe')),
    'the adopted session was left unclaimed, so the board will not recognise it');

  // ⚠️ And a session where every pane is a shell IS restarted -- otherwise
  // "adopt" would mean "never recover a crashed agent", which is worse than the
  // bug it fixes.
  // ⚠️ `-zsh` WITH THE DASH is what a login shell reports, and it is the
  // spelling the status engine uses as its canonical crashed-pane value. A
  // denylist that missed it adopted a crashed agent instead of restarting it,
  // and the supervision loop then kept the launchd job "running" forever, so
  // KeepAlive could never recover it. A permanently dead agent that looks
  // supervised is worse than one that is plainly down.
  const crashed = runLauncher({ claim: 'probe', paneCommands: ['-zsh', 'bash'] });
  assert.ok(crashed.some((c) => c.startsWith('kill-session')),
    'an agent that crashed back to a shell was adopted rather than restarted');
  assert.ok(crashed.some((c) => c.startsWith('new-session')), 'nothing was restarted');

  // ⚠️ A session with a shell in ONE pane and Claude in another is ALIVE. The
  // probe read only the current window's first pane, so splitting a window or
  // opening a second one -- which this script's own header invites -- made a
  // live agent look crashed.
  // ⚠️ AN EDITOR IS NOT CLAUDE. The probe used a denylist of shell names, so a
  // crashed agent whose remaining pane held vim, less, ssh or python3 read as
  // alive: the script adopted a dead agent and sat in the supervision loop, and
  // launchd's KeepAlive could never recover it because the job looked healthy.
  // The status engine already paid for this exact defect and replaced its
  // denylist with an allowlist; this is that same definition.
  // ⚠️ `1.2.3.4` and `1a.2b.3c` are in this list because the first version
  // matched with a GLOB, which accepts both, while the definition it claimed
  // parity with is `^[0-9]+\.[0-9]+\.[0-9]+$`. A looser copy of a definition,
  // beside a comment asserting they are the same, in the place where being
  // loose means supervising a dead agent forever.
  for (const leftover of ['vim', 'less', 'ssh', 'python3', '-zsh', '1.2.3.4', '1a.2b.3c']) {
    const dead = runLauncher({ claim: 'probe', paneCommands: [leftover] });
    assert.ok(dead.some((c) => c.startsWith('kill-session')),
      `a pane running ${leftover} was read as a live agent, so a crashed one is never recovered`);
  }

  const split = runLauncher({ claim: 'probe', paneCommands: ['zsh', '2.1.227'] });
  assert.ok(!split.some((c) => c.startsWith('kill-session')),
    'an agent with a shell open beside it was killed as though it had crashed');

  // ⚠️ And a tmux that will not say what is running is NOT a reason to destroy
  // anything. An empty answer read as "every pane is a shell", so a failed
  // list-panes became grounds for killing a session we had just confirmed is
  // ours -- "I cannot see it" turned into "it is dead", which is the inversion
  // this whole codebase exists to prevent.
  const blind = runLauncher({ claim: 'probe', paneCommands: [] });
  assert.ok(!blind.some((c) => c.startsWith('kill-session')),
    'a session was killed because tmux would not say what was running in it');
});

test('the startup script, actually run, hands the pane its account and its board, and nothing when they are unset (#587)', WIN_BASH_SUPERVISOR, () => {
  // ⚠️ ASSERTED FROM THE LAUNCH, NOT FROM THE SCRIPT'S TEXT (#586, #587). tmux
  // does not hand a client's environment to a session it makes on a running
  // server, so the account (CLAUDE_CONFIG_DIR / CODEX_HOME) and the board
  // (KOSMOS_PORT) reach the pane only as new-session -e arguments. The first
  // guard for this was a match against the script's own source, green on any
  // build containing the loop line whatever the loop did. This runs the script
  // with the three variables set, unset or empty on top of this process's
  // environment (a real plist carries at most two, one account variable by
  // runner plus the port; the supervisor forwards whatever is set, independent
  // of the plist), and reads the argv the fake tmux got.
  // What the fake cannot see, that real tmux drops the client's environment,
  // is tools/witness-pane-env.sh's job.
  //
  // A path with a space, because the real one lives under Application Support:
  // it has to arrive as ONE argument or the pane gets half a directory.
  const claudeDir = '/Users/somebody/Library/Application Support/kosmos/.claude-team';
  const codexDir = '/Users/somebody/.codex-team';
  const launchdEnv = { CLAUDE_CONFIG_DIR: claudeDir, CODEX_HOME: codexDir, KOSMOS_PORT: '16245' };
  // ⚠️ ALL FOUR LAUNCH LINES, not the one a default job happens to take. The
  // supervisor has a line per runner with and without a model, and a fix on
  // one of them (an unquoted expansion, a dropped -e) leaves the other three
  // exactly as broken while a single-branch test stays green.
  const branches = [
    { runner: undefined, model: null }, { runner: undefined, model: 'claude-sonnet-5' },
    { runner: 'codex', model: null }, { runner: 'codex', model: 'gpt-5' },
  ];
  for (const b of branches) {
    const label = `${b.runner || 'claude'}${b.model ? '+model' : ''}`;
    const set = runLauncher({ claim: 'probe', paneCommands: ['-zsh', 'bash'], env: launchdEnv, ...b });
    assert.ok(set.newSession, `${label}: nothing was launched, so the assertions below never ran`);
    const passed = set.newSession.filter((a, i, all) => i > 0 && all[i - 1] === '-e').sort();
    /* #4497: THE SENDER TOKEN MUST NOT RIDE AS TMUX ENV. The entrypoint path and
       owner-only token-file path follow the -e pairs as ordinary launch argv;
       supervisor.agent-token-argv-4497.test.js executes that entrypoint and
       proves the fresh token reaches every provider. This older assertion now
       pins the complementary security property at its original seam. */
    const minted = passed.filter((v) => v.startsWith('KOSMOS_AGENT_TOKEN='));
    assert.equal(minted.length, 0, `${label}: the sender token leaked into tmux argv: ` + JSON.stringify(passed));
    assert.ok(set.newSession.includes('--pane-entry'), `${label}: the owner-only token-file entrypoint is absent`);
    /* #3953: a codex pane is also handed PATH, with the node its report bridge needs appended to the
       launching job's PATH. Asserted here by name and shape, then set aside so the exact set below still holds. */
    const paths = passed.filter((v) => v.startsWith('PATH='));
    if ((b.runner || 'claude') === 'codex') {
      const nodeDir = require('path').dirname(require('child_process').execFileSync('/bin/bash', ['-c', 'command -v node'], { encoding: 'utf8' }).trim());
      assert.equal(paths.length, 1, `${label}: expected one PATH for the codex pane: ` + JSON.stringify(passed));
      assert.ok(paths[0].endsWith(':' + nodeDir), `${label}: the codex pane's PATH does not end with node's directory: ${paths[0]}`);
    } else {
      assert.equal(paths.length, 0, `${label}: a claude pane was handed a PATH: ` + JSON.stringify(passed));
    }
    const rest = passed.filter((v) => !v.startsWith('KOSMOS_AGENT_TOKEN=') && !v.startsWith('PATH='));
    /* ⚠️ #1160 ADDS A FOURTH, FOR CLAUDE ONLY, and it is written into the
       expected SET rather than filtered out of it. The exactness is this
       assertion's whole value -- it is what says nothing UNEXPECTED reaches a
       pane -- so a new rider belongs in the list where the next person reads
       it, not behind a `filter` that would also hide the next one nobody
       intended. `CLAUDE_CODE_DISABLE_ALTERNATE_SCREEN` stops Claude Code
       asking a new agent about its renderer on the first screen; codex has
       never heard of it, which is why the branches differ here. */
    /* ⚠️ #1704 ADDS THE AGENT'S KOSMOS, AND ITS THREE STORE ROOTS, ALWAYS -- empty
       here because this launch env carries no KOSMOS_WORLD (the default world).
       They are pushed on every launch, empty included, precisely because a tmux
       session inherits the shared server's global environment, and a pane on a
       server that a named-world board cold-started would otherwise read that
       board's world; an empty `-e` overrides it back to the default. Written into
       the expected SET, not filtered, for the same reason the renderer var above
       is: this assertion's value is that nothing UNEXPECTED reaches a pane. */
    /* The world id is empty (default), and the three store roots are whatever the
       SUPERVISOR carries -- empty for a production default agent (its plist sets
       no AGENT_WORKFORCE_*), the sandbox for this test (which runs on top of its
       own AGENT_WORKFORCE_*). Passing the supervisor's own store as an override is
       the point: it is what a default pane needs to NOT inherit a named world's
       roots from a shared tmux server a named-world board cold-started. */
    /* ⚠️ #3383c ADDS HOME, ALWAYS (both runners). A tmux pane inherits the shared
       server's HOME, not this supervisor's; a default-account agent (no
       CLAUDE_CONFIG_DIR) resolves its folder-trust as $HOME/.claude.json, so if the
       pane's HOME != the home create.js wrote the trust to, it parks on the "trust
       this folder?" prompt. Re-injecting HOME=$HOME makes read and write agree. It
       is non-empty here (this test process always has a HOME), so it rides in every
       branch -- written into the expected SET, not filtered, for the same reason the
       token and renderer riders are: this assertion's value is that nothing
       UNEXPECTED reaches a pane. */
    // #4592: CODEX_HOME from the launch job remains the selected account SOURCE,
    // but a codex pane receives its per-agent Kosmos runtime home. Claude still
    // forwards the ambient CODEX_HOME unchanged, as this runner-neutral test has
    // always asserted.
    const paneCodexHome = (b.runner || 'claude') === 'codex'
      ? nodePath.join(process.env.AGENT_WORKFORCE_DATA || nodePath.join(process.env.HOME, 'Library', 'Application Support'), 'Kosmos', 'codex-homes', 'probe')
      : codexDir;
    const expected = [`CLAUDE_CONFIG_DIR=${claudeDir}`, `CODEX_HOME=${paneCodexHome}`, 'KOSMOS_PORT=16245',
      `HOME=${process.env.HOME || ''}`,
      'KOSMOS_WORLD=',
      `AGENT_WORKFORCE_DATA=${process.env.AGENT_WORKFORCE_DATA || ''}`,
      `AGENT_WORKFORCE_PROJECTS=${process.env.AGENT_WORKFORCE_PROJECTS || ''}`,
      `AGENT_WORKFORCE_WORKERS=${process.env.AGENT_WORKFORCE_WORKERS || ''}`,
      // #4466: always, so the CLI can tell an agent from a person (the session is the claim above).
      'KOSMOS_AGENT_SESSION=probe',
      // #4491 slice 9: always pinned EMPTY, so a value on the shared tmux server cannot switch an unlisted agent
      // into token-only (a listed agent's 1 comes from the one-use secrets file, never argv).
      'KOSMOS_AGENT_TOKEN_ONLY='];
    if ((b.runner || 'claude') !== 'codex') expected.push('CLAUDE_CODE_DISABLE_ALTERNATE_SCREEN=1');
    /* ⚠️ #10565 ADDS THE AGENT'S CHAT FOLDER, FOR CLAUDE ONLY, written into the expected SET as the riders above are.
       This probe has no chat bot, so the chat shim hands the pane Kosmos's empty chat folder (agent-chat/no-chat-bot),
       never another bot's folder from the tmux server's environment. /var/empty would mean the shim did not run. */
    if ((b.runner || 'claude') !== 'codex') {
      const chat = passed.filter((v) => v.startsWith('DISCORD_STATE_DIR='));
      assert.equal(chat.length, 1, `${label}: expected one DISCORD_STATE_DIR for a claude pane: ` + JSON.stringify(passed));
      const dir = chat[0].slice('DISCORD_STATE_DIR='.length);
      assert.ok(dir.endsWith(nodePath.join('agent-chat', 'no-chat-bot')), `${label}: the pane's chat folder is not Kosmos's empty one: ${dir}`);
      expected.push(chat[0]);
    }
    assert.deepEqual(rest, expected.sort(),
      `${label}: the pane was not handed exactly the account and the board: ` + JSON.stringify(set.newSession));
    // And they sit BEFORE the runner binary. After it they are the runner's
    // own arguments, tmux never sees them, and the same three pairs are still
    // in the argv, so the assertion above alone would stay green.
    const runnerAt = set.newSession.indexOf('/bin/echo');
    assert.ok(runnerAt > 0, `${label}: the runner binary is not in the launch: ` + JSON.stringify(set.newSession));
    set.newSession.forEach((a, i) => {
      if (a === '-e') assert.ok(i < runnerAt, `${label}: a -e sits after the runner, where tmux cannot see it: ` + JSON.stringify(set.newSession));
    });
    // Each branch's identity, both ways: a default that started writing a
    // model or a runner would fold four lines into two while staying green.
    const hasModel = set.newSession.includes('--model') || set.newSession.includes('-m');
    const isCodex = set.newSession.some((a) => a.startsWith('notify='));
    assert.equal(hasModel, Boolean(b.model), `${label}: the launch ${hasModel ? 'carries' : 'lacks'} a model flag, so this is not the branch it claims to test`);
    assert.equal(isCodex, b.runner === 'codex', `${label}: the launch ${isCodex ? 'carries' : 'lacks'} the codex notify config, so this is not the branch it claims to test`);
  }

  // Unset means absent, the plist's own rule. A pane must not be handed an
  // empty directory as if it were one.
  // #601 gap 1: run EVERY launch line for the unset/empty cases too, not just the
  // default (claude, no model). The set case above loops `branches`; these did not,
  // so a codex or model line that grew a hardcoded `-e VAR=$VAR` beside PANE_ENV
  // would ride an empty value into the pane and this test would stay green. Cross
  // the two env cases with the same four branches.
  for (const [envLabel, envCase] of [
    ['unset', { CLAUDE_CONFIG_DIR: undefined, CODEX_HOME: undefined, KOSMOS_PORT: undefined }],
    ['empty', { CLAUDE_CONFIG_DIR: '', CODEX_HOME: '', KOSMOS_PORT: '' }],
  ]) {
    for (const b of branches) {
      const label = `${envLabel} ${b.runner || 'claude'}${b.model ? '+model' : ''}`;
      const r = runLauncher({ claim: 'probe', paneCommands: ['-zsh', 'bash'], env: envCase, ...b });
      assert.ok(r.newSession, `${label}: nothing was launched, so the assertion below never ran`);
      /* \u26a0\ufe0f #1139: the check is "no ACCOUNT OR BOARD variable rides", not "no
         `-e` rides". The sender token is neither, and it is minted regardless of
         whether those three are set -- so a bare `includes('-e')` now reads a
         correct token as a leaked empty variable. Named exactly, so this still
         fails on the thing it was written for: an unset var riding as empty. */
      const passed = r.newSession.filter((a, i, all) => i > 0 && all[i - 1] === '-e');
      /* \u26a0\ufe0f #1160 (CLAUDE_CODE_DISABLE_ALTERNATE_SCREEN) rides here too, for the
         same reason the token does and handled the same way: it is not FORWARDED from
         the environment, it is SET by the supervisor, so it is present whether or not
         anything else is -- but ONLY for claude (codex has never heard of it, per the
         set-case branch at expected.push above). Excluded per-runner, not blanket. */
      const isClaude = (b.runner || 'claude') !== 'codex';
      const notToken = passed.filter((v) => !v.startsWith('KOSMOS_AGENT_TOKEN=')
        && !(isClaude && v === 'CLAUDE_CODE_DISABLE_ALTERNATE_SCREEN=1')
        /* #1704: the agent's Kosmos and its three store roots ride ALWAYS, by
           design -- empty here, because nothing sets them -- so a default pane
           cannot inherit a named world from a shared tmux server a named-world
           board cold-started. Deliberate always-on riders, excluded the same way
           the token and the renderer preference are; the positive check below
           keeps the exclusion honest. */
        && !/^KOSMOS_WORLD=/.test(v)
        && !/^AGENT_WORKFORCE_(DATA|PROJECTS|WORKERS)=/.test(v)
        /* #4466: the session name rides ALWAYS (it is SET by the supervisor, like the token), so the
           CLI can tell an agent from a person. Excluded by its exact value, not a prefix. */
        && v !== 'KOSMOS_AGENT_SESSION=probe'
        /* #4491 slice 9: the token-only switch rides ALWAYS, pinned EMPTY, so a value on the shared tmux server
           cannot switch an unlisted agent on. Excluded by its exact empty value (a 1 here would still fail), and
           pinned present just below. */
        && v !== 'KOSMOS_AGENT_TOKEN_ONLY='
        /* #3383c: HOME rides ALWAYS (see the set-case comment) -- it is $HOME, always
           non-empty here, and re-injected so a default-account agent reads the trust we
           wrote rather than parking on the folder-trust prompt. An always-on rider like
           KOSMOS_WORLD, excluded here and pinned present by the positive check below. */
        && !/^HOME=/.test(v)
        /* #3430: on the CODEX arm, CODEX_HOME rides ALWAYS -- a default codex agent is pinned to
           defaultAgentCodexHome() ($HOME/.codex, where its auth lives) so it does not inherit a
           leaked tmux server-global CODEX_HOME and run unauthenticated. It is non-empty here (a
           concrete default path), a deliberate always-on rider on the codex arm like HOME is for
           claude. Excluded here, pinned present by the codex positive check below. Claude panes
           never carry it (the block is codex-arm-only), so this exclusion is codex-scoped. */
        && !(!isClaude && /^CODEX_HOME=/.test(v))
        /* #3953: on the codex arm PATH rides ALWAYS too (the launching job's PATH with node's directory
           appended, for the report bridge). Codex-scoped, and pinned present just below. */
        && !(!isClaude && /^PATH=/.test(v))
        /* #10565: a claude pane is always handed its chat folder (Kosmos's empty one here), so a folder in the tmux
           server's environment never reaches it. Claude-scoped, and pinned present just below. */
        && !(isClaude && /^DISCORD_STATE_DIR=/.test(v)));
      const chatDirs = passed.filter((v) => /^DISCORD_STATE_DIR=/.test(v));
      assert.equal(chatDirs.length, isClaude ? 1 : 0,
        `${label}: DISCORD_STATE_DIR ${isClaude ? 'is not exactly once on the claude pane' : 'reached a codex pane'}: ` + JSON.stringify(r.newSession));
      if (isClaude) assert.ok(chatDirs[0].endsWith(nodePath.join('agent-chat', 'no-chat-bot')), `${label}: the pane's chat folder is not Kosmos's empty one: ${chatDirs[0]}`);
      assert.equal(passed.some((v) => /^PATH=/.test(v)), !isClaude,
        `${label}: PATH ${isClaude ? 'reached a claude pane' : 'stopped reaching the codex pane'}: ` + JSON.stringify(r.newSession));
      assert.deepEqual(notToken, [],
        `${label}: a variable that is not set was still passed into the pane: ` + JSON.stringify(r.newSession));
      assert.ok(passed.includes('KOSMOS_AGENT_TOKEN_ONLY='),
        `${label}: the empty KOSMOS_AGENT_TOKEN_ONLY pin stopped reaching the pane (#4491): ` + JSON.stringify(r.newSession));
      assert.ok(passed.includes('KOSMOS_WORLD='),
        `${label}: the KOSMOS_WORLD override stopped reaching the pane, so a default agent could inherit a named world: ` + JSON.stringify(r.newSession));
      assert.ok(passed.some((v) => /^HOME=/.test(v)),
        `${label}: HOME stopped reaching the pane, so a default-account agent would read a different .claude.json than we wrote and park on the trust prompt (#3383c): ` + JSON.stringify(r.newSession));
      /* #3430: and the codex-arm CODEX_HOME pin must actually be there (keeps the exclusion
         above honest) -- a default codex agent reads the default home where its auth lives. */
      if (!isClaude) assert.ok(passed.some((v) => /^CODEX_HOME=/.test(v)),
        `${label}: the codex CODEX_HOME pin stopped reaching the pane, so a default codex agent would inherit a leaked server-global home and run unauthenticated (#3430): ` + JSON.stringify(r.newSession));
      /* And the exclusion above must not become a place things hide: on claude the
         thing it excludes has to actually be there. Without this, deleting the
         renderer preference entirely would pass both arms of this test. */
      if (isClaude) assert.ok(passed.includes('CLAUDE_CODE_DISABLE_ALTERNATE_SCREEN=1'),
        `${label}: the renderer preference stopped reaching the pane: ` + JSON.stringify(r.newSession));
    }
  }
});

test('every name this module accepts is one the rest of the system can address', () => {
  // ⚠️ `NAME_RE` is a SECOND encoding of a rule that lives in `store.safeKey`,
  // and the header of this module cites that rule as the reason it exists. It
  // is currently strictly stricter, so it holds -- but nothing asserted the
  // relationship, so a future tightening of `safeKey` would break the invariant
  // with the whole suite green. Two definitions of one fact, unpinned, is the
  // defect this codebase keeps paying for.
  const store = require('./store');
  const candidates = ['ab', 'a1', 'my_bot', 'casey-2', 'x'.repeat(32),
    'agent-one', '9lives', 'a-b_c-1'];
  let accepted = 0;
  for (const name of candidates) {
    if (create.nameProblem(name) !== null) continue;
    accepted += 1;
    assert.equal(store.safeKey(name), name,
      `'${name}' is accepted here but is not its own key, so a route naming it `
      + 'would resolve somewhere else');
  }
  assert.ok(accepted > 0, 'nothing was accepted, so the assertions above never ran');
});

test('a creation that fails leaves nothing behind, so the same name can be tried again', WIN_LAUNCHD_FAIL, () => {
  // ⚠️ TWO half-states shipped before this, and both were worse than the
  // failure they followed:
  //
  //   - a failed write left the FOLDER, so the next attempt at that name was
  //     refused for the folder's existence -- permanently, from a screen whose
  //     own button says "Start over".
  //   - a failed `bootstrap` left the PLIST, and launchd loads every plist in
  //     that directory at the next login. An agent the person was told is "not
  //     running yet" was in fact installed to start at their next login, with
  //     --dangerously-skip-permissions, and nothing said so.
  const realWrite = fs.writeFileSync;
  try {
    recorder();
    create.setDryRun(false);
    fs.writeFileSync = (file, ...rest) => {
      if (String(file).endsWith('CLAUDE.md')) throw new Error('disk full');
      return realWrite(file, ...rest);
    };
    const halfWritten = create.createAgent({ ...BINS, name: 'rollback-a', role: 'pm' });
    assert.equal(halfWritten.outcome, create.OUTCOME.PARTIAL);
    assert.ok(!fs.existsSync(create.workerDir('rollback-a')), 'the folder was left behind');
    assert.ok(!fs.existsSync(jobfixture.jobPath('rollback-a')), 'the startup job was left behind');
  } finally {
    fs.writeFileSync = realWrite;
  }

  // The same name goes through afterwards, which is the point.
  recorder();
  create.setDryRun(false);
  assert.equal(create.createAgent({ ...BINS, name: 'rollback-a', role: 'pm' }).outcome,
    create.OUTCOME.CREATED, 'a failed attempt blocked the name it failed on');

  // And a failed START rolls back too.
  create.setRunner((file, args) => (startsJob(file, args)
    ? { ok: false } : { ok: true, stdout: '' }));
  create.setDryRun(false);
  const notStarted = create.createAgent({ ...BINS, name: 'rollback-b', role: 'pm' });
  assert.equal(notStarted.outcome, create.OUTCOME.PARTIAL);
  assert.ok(!fs.existsSync(jobfixture.jobPath('rollback-b')),
    'a job that could not be started was left installed, so it starts at the next login anyway');
  // ⚠️ And UNLOADED, not just deleted. `bootstrap` can register a service and
  // still exit non-zero; removing the plist alone would leave that job
  // respawning against a start.sh this rollback just deleted, while every retry
  // of the name hits the already-loaded refusal -- so "you can try that name
  // again" would be false forever.
  const bootouts = [];
  create.setRunner((file, args) => {
    if (unloadTarget(file, args)) bootouts.push(unloadTarget(file, args));
    return startsJob(file, args) ? { ok: false } : { ok: true, stdout: '' };
  });
  create.setDryRun(false);
  create.createAgent({ ...BINS, name: 'rollback-c', role: 'pm' });
  assert.ok(bootouts.some((t) => String(t).endsWith(jobLabel('rollback-c'))),
    'the service this creation installed was left loaded after the start failed');
  assert.ok(!fs.existsSync(create.workerDir('rollback-b')), 'the folder was left behind');
  assert.match(notStarted.because, /try that name again/);
});

test('a name whose startup job is loaded with nothing on disk is refused by name', WIN_LAUNCHD, () => {
  // ⚠️ This is what the README's own removal recipe produces if the `rm` runs
  // without the `bootout`, or before it. Without this check the creation goes
  // ahead, `bootstrap` fails with "service already bootstrapped", the rollback
  // deletes the plist it just wrote, and the person is told "we have taken it
  // back off your computer. You can try that name again." Retrying fails the
  // same way forever, against a message promising the opposite -- while the
  // orphaned job keeps respawning against a startup script that was just
  // deleted.
  //
  // Loaded means launchctl DESCRIBED the service. A recorder that reports every
  // command as succeeding must not thereby claim every name is taken, so the
  // signal is the output rather than the exit.
  const calls = [];
  create.setRunner((file, args) => {
    calls.push([file, args]);
    if (args && args[0] === 'print') return { ok: true, stdout: 'com.kosmos.agent.ghost = { ... }' };
    // #5500: on Linux, loaded is systemd answering active for a unit whose file is not there.
    if (/systemctl$/.test(String(file)) && args && args[1] === 'is-active') return { ok: true, stdout: 'active\n' };
    return { ok: true, stdout: '' };
  });
  create.setDryRun(false);

  const r = create.createAgent({ ...BINS, name: 'ghost-job', role: 'pm' });
  assert.equal(r.outcome, create.OUTCOME.REFUSED, 'a name whose service is loaded was accepted');
  if (linuxHost()) {
    // Linux says it in its own words, and gives the one command that frees the name (#4918 review 7).
    assert.match(r.because, /systemd is still running something called ghost-job, though its startup file is gone/);
    assert.match(r.because, /systemctl --user stop 'kosmos-agent-ghost-job\.service'/);
    assert.ok(!calls.some(([f, a]) => startsJob(f, a)), 'it tried to start a second job');
    assert.ok(!fs.existsSync(create.workerDir('ghost-job')), 'it made a folder for a name it refused');
    assert.ok(!calls.some(([f, a]) => unloadTarget(f, a)), 'it stopped a unit this creation did not install');
    recorder();
    create.setDryRun(false);
    assert.equal(create.createAgent({ ...BINS, name: 'ghost-job', role: 'pm' }).outcome,
      create.OUTCOME.CREATED, 'CONTROL: this name is refused whatever systemd says, so the above proves nothing');
    return;
  }
  /* ⚠️ THE ADVERB IS NOT THE DISCRIMINATOR. Two refusals now share this
     clause and differ only by still/already: :715 is a plist FILE on disk with
     no folder, :761 (this one) is a LOADED service with nothing on disk. One
     harmonised adverb and this pin would match the wrong arm in silence. The
     tail is what names the state, so the pin asserts that and refuses the
     sibling's. */
  assert.match(r.because, /already set to start on this computer/);
  assert.match(r.because, /though there is nothing else left of it/,
    'the loaded-service refusal no longer says what state it found');
  assert.doesNotMatch(r.because, /though there is no folder for it/,
    'it gave the plist-on-disk sentence for a name whose only trace is a loaded service');
  assert.ok(!calls.some(([, a]) => a && a[0] === 'bootstrap'), 'it tried to load a second job');
  assert.ok(!fs.existsSync(create.workerDir('ghost-job')), 'it made a folder for a name it refused');
  assert.ok(!calls.some(([, a]) => a && a[0] === 'bootout'),
    "it unloaded a service this creation did not install, which is acting on something we have not tied to us");

  // THE CONTROL: the same name goes through when launchctl describes nothing.
  recorder();
  create.setDryRun(false);
  assert.equal(create.createAgent({ ...BINS, name: 'ghost-job', role: 'pm' }).outcome,
    create.OUTCOME.CREATED, 'this name is refused whatever launchctl says, so the above proves nothing');
});

test('a folder left behind on its own is refused, and says so', () => {
  // ⚠️ Untested until now, and `rollBack()` leans on it: its stated premise is
  // that nothing it removes existed before the call, which is only true because
  // a pre-existing folder is refused here. Delete this branch and a later
  // failure would recursively remove a directory the person already had.
  const calls = recorder();
  create.setDryRun(false);
  fs.mkdirSync(create.workerDir('lonely-folder'), { recursive: true });
  fs.writeFileSync(nodePath.join(create.workerDir('lonely-folder'), 'notes.md'), 'mine', 'utf8');

  const r = create.createAgent({ ...BINS, name: 'lonely-folder', role: 'pm' });
  assert.equal(r.outcome, create.OUTCOME.REFUSED, 'a name with a folder already there was accepted');
  assert.match(r.because, /already a folder/,
    'the refusal names an agent rather than the folder, so it points at the wrong thing');
  assert.equal(fs.readFileSync(nodePath.join(create.workerDir('lonely-folder'), 'notes.md'), 'utf8'), 'mine',
    'it wrote into a folder that was already there');
  assert.ok(!calls.some(([, a]) => a && a[0] === 'bootstrap'), 'it started an agent over an existing folder');
});

test('a name that shares a KEY with a live session is refused, not just an identical one', () => {
  // ⚠️ Every name-keyed route resolves through `store.safeKey`, so `my.bot` and
  // `mybot` are two names and ONE key: one instruction file, one avatar, one
  // profile, one commitment record. Comparing raw session names let this create
  // `mybot` beside a live `my.bot-discord`, and a write naming either then
  // reached the other's boot file. This module's header exists to prevent that
  // exact collision, and the gate was checking the wrong thing to enforce it.
  const calls = recorder();
  create.setDryRun(false);
  status.setPaneSource(() => fleet.line({ session: 'my.bot-discord', title: 'idle' }));

  const r = create.createAgent({ ...BINS, name: 'mybot', role: 'pm' });
  assert.equal(r.outcome, create.OUTCOME.REFUSED,
    'a name that resolves to the same key as a live agent was accepted, so both '
    + 'now share one instruction file');
  assert.match(r.because, /already running/);
  assert.match(r.because, /my\.bot-discord/,
    'the refusal does not say which session it collides with, so the person cannot act on it');
  assert.equal(calls.filter(notARead).length, 0, 'it started something anyway');

  // THE CONTROL: a name that shares no key goes through.
  status.setPaneSource(() => fleet.line({ session: 'my.bot-discord', title: 'idle' }));
  assert.equal(create.createAgent({ ...BINS, name: 'other-bot', role: 'pm' }).outcome,
    create.OUTCOME.CREATED, 'every name is refused while that session runs, so the above proves nothing');
});

test('the supervisor is installed once and shared, not copied per agent', WIN_BASH_SUPERVISOR, () => {
  // ⚠️ THE WHOLE POINT OF THE CHANGE. Each agent used to get its own copy of a
  // 151-line generated script, so every defect in it shipped as many times as
  // there were agents and every FIX reached only the ones created afterwards --
  // the agents already on the machine kept their copy of the bug forever.
  recorder();
  create.setDryRun(false);
  create.createAgent({ ...BINS, name: 'shared-one', role: 'pm' });
  create.createAgent({ ...BINS, name: 'shared-two', role: 'writer' });

  for (const name of ['shared-one', 'shared-two']) {
    assert.ok(!fs.existsSync(nodePath.join(create.workerDir(name), 'start.sh')),
      `${name} has its own copy of the supervisor`);
    const plist = jobText(name);
    assert.match(plist, new RegExp(create.supervisorPath().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')),
      `${name}'s job does not run the shared supervisor`);
    assert.ok(jobStrings(name).includes(name),
      `${name}'s job does not tell the supervisor which agent it is for`);
  }

  // ⚠️ AND IT IS REFRESHED. Installing only when absent would mean a fix never
  // reaches a machine that already has an older copy, which is the same defect
  // one level up: the file would be shared and still stale.
  fs.writeFileSync(create.supervisorPath(), '# an older version\n', 'utf8');
  create.createAgent({ ...BINS, name: 'shared-three', role: 'pm' });
  assert.equal(fs.readFileSync(create.supervisorPath(), 'utf8'),
    fs.readFileSync(create.supervisorSource(), 'utf8'),
    'an older supervisor was left in place, so every agent keeps running it');
});

test('a supervisor that cannot be installed stops the creation', WIN_BASH_SUPERVISOR, () => {
  // ⚠️ A job pointing at a script that is not there IS the respawn loop: bash
  // exits at once and KeepAlive retries every thirty seconds for as long as the
  // machine is on. So this refuses before the job is written, and rolls back.
  const calls = recorder();
  create.setDryRun(false);
  const realCopy = fs.copyFileSync;
  try {
    fs.copyFileSync = () => { throw new Error('read-only'); };
    const r = create.createAgent({ ...BINS, name: 'no-supervisor', role: 'pm' });
    assert.equal(r.outcome, create.OUTCOME.PARTIAL, 'it created an agent with no supervisor to run it');
    assert.ok(r.steps.some((s) => s.label === 'got it ready to start' && !s.ok),
      'the failing step is not visible in the record');
    // ⚠️ The SENTENCE, which is the only thing this branch adds to the failure
    // path beyond a step label, and was the one thing unpinned. A transient
    // failure must invite a retry; a missing file must not.
    assert.match(r.because, /could not get it ready to start/);
    assert.match(r.because, /try that name again/,
      'a transient failure tells the person not to bother retrying');
    // ⚠️ This holds through the ROLLBACK as much as through the write ordering,
    // and saying so matters: removing the gate that stops the job being written
    // leaves this assertion green, because the rollback removes it either way.
    // The load-bearing assertion is the next one -- nothing was ever STARTED.
    assert.ok(!fs.existsSync(jobfixture.jobPath('no-supervisor')),
      'a job pointing at a supervisor that is not there was left on the machine');
    assert.equal(calls.filter(notARead).length, 0, 'it started something anyway');
  } finally {
    fs.copyFileSync = realCopy;
  }

  // THE CONTROL: with the copy working, the same name goes through.
  recorder();
  create.setDryRun(false);
  assert.equal(create.createAgent({ ...BINS, name: 'no-supervisor', role: 'pm' }).outcome,
    create.OUTCOME.CREATED, 'this name is refused whatever happens, so the above proves nothing');
});

test('the job passes the supervisor exactly the arguments it reads, in that order', () => {
  // ⚠️ ONE CONTRACT, TWO ENDS, and nothing else in the suite holds it: the
  // order `plistFor` writes those strings, and the order the script reads $1..$5.
  // Swap two and every real agent starts with its working directory as its
  // session name -- `has-session -t "=/Users/.../workers/x"`, a session created
  // under that name, and a claim the board can never match -- with the whole
  // suite green.
  const args = jobArguments('order-check');
  assert.deepEqual(args, [
    create.supervisorPath(),
    'order-check',
    create.workerDir('order-check'),
    '/bin/echo',
    '/opt/homebrew/bin/tmux',
    nodePath.join(create.workerDir('order-check'), 'start.log'),
  ], 'the job no longer passes the supervisor what it reads, in the order it reads it');

  // And the script reads them in that order, by position.
  const script = supervisorText();
  for (const [pos, name] of [[1, 'SESSION'], [2, 'WORKDIR'], [3, 'CLAUDE'], [4, 'TMUX_BIN'], [5, 'LOG'], [6, 'MODEL']]) {
    assert.ok(script.includes(`${name}="\${${pos}`),
      `the supervisor does not read ${name} from argument ${pos}`);
  }
  // ...and MODEL is not merely read: a supervisor that assigns $6 and never
  // passes it keeps every test green while every model choice silently runs
  // the default. The flag must reach the claude invocation, quoted.
  assert.ok(script.includes('--model "$MODEL"'),
    'the supervisor reads MODEL but never passes --model to claude');
});

test('a supervisor missing from the app says so, instead of inviting a retry', WIN_BASH_SUPERVISOR, () => {
  // ⚠️ Two different failures, two different sentences. `installSupervisor`
  // collapsed everything into one boolean, so a full disk was told "trying
  // again will not help until it is fixed" -- false in exactly the case that
  // produced it, and the sentence that stops the operator retrying.
  recorder();
  create.setDryRun(false);
  const realCopy = fs.copyFileSync;
  try {
    fs.copyFileSync = () => {
      const err = new Error('no such file'); err.code = 'ENOENT'; throw err;
    };
    // The source really is present; the ENOENT is the destination's.
    const transient = create.createAgent({ ...BINS, name: 'enoent-dest', role: 'pm' });
    assert.match(transient.because, /try that name again/,
      'a failure that is not the app missing tells the person not to retry');

    // And with the source genuinely gone, the opposite.
    const realExists = fs.existsSync;
    try {
      fs.existsSync = (f) => (String(f).endsWith('agent-supervisor.sh') ? false : realExists(f));
      const permanent = create.createAgent({ ...BINS, name: 'no-source', role: 'pm' });
      assert.match(permanent.because, /missing from this app/,
        'a missing supervisor invites a retry that can never work');
    } finally {
      fs.existsSync = realExists;
    }
  } finally {
    fs.copyFileSync = realCopy;
  }
});

test('the supervisor trims its own log rather than growing it forever', WIN_BASH_SUPERVISOR, () => {
  // ⚠️ The one destructive branch in the shipped script that nothing exercised.
  // launchd appends to that log, and a job failing every thirty seconds writes
  // to it for as long as the machine is on.
  const dir = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'logtrim-'));
  const log = nodePath.join(dir, 'start.log');
  fs.writeFileSync(log, 'x'.repeat(1048576 + 10), 'utf8');
  const fake = nodePath.join(dir, 'tmux');
  // A tmux that reports no session at all: the script starts one and falls
  // straight out of the supervision loop.
  fs.writeFileSync(fake, '#!/bin/bash\nexit 1\n', { mode: 0o755 });
  try {
    require('node:child_process').execFileSync(
      '/bin/bash',
      [create.supervisorSource(), 'logtrim', dir, '/bin/echo', fake, log],
      { timeout: 20000, stdio: 'pipe' },
    );
  } catch { /* new-session "fails" with this fake, which is fine */ }
  assert.ok(fs.statSync(log).size < 1048576,
    'the log was left over its ceiling, so it grows without bound');

  // ⚠️ AND AN UNREADABLE ONE IS NOT AN ERROR. `wc` prints nothing for a file it
  // cannot read, and `[ "" -gt N ]` is a bash error written into the very log
  // being managed.
  fs.writeFileSync(log, 'small', 'utf8');
  fs.chmodSync(log, 0o000);
  let stderr = '';
  try {
    require('node:child_process').execFileSync(
      '/bin/bash',
      [create.supervisorSource(), 'logtrim', dir, '/bin/echo', fake, log],
      { timeout: 20000, stdio: 'pipe' },
    );
  } catch (err) { stderr = String((err && err.stderr) || ''); }
  fs.chmodSync(log, 0o644);
  assert.doesNotMatch(stderr, /integer expression expected/,
    'an unreadable log makes the supervisor emit a bash error');
  fs.rmSync(dir, { recursive: true, force: true });
});

// ─────────────────────────────────────────────────────────────────────────────
// The capital, and where it does and does not go
//
// ⚠️ WHAT THIS BLOCK IS FOR. Somebody naming a colleague types `Casey`, and the
// product used to answer "use lower case, so the name is the same everywhere it
// appears" — a true sentence about the machinery, said to the wrong person. The
// capital now survives as the display name and the machinery uses the slug, so
// the thing worth testing is exactly which name reaches which place.
// ─────────────────────────────────────────────────────────────────────────────

test('a capitalised name makes its folder, job and session under the LOWER-CASE name', WIN_LAUNCHD, () => {
  const calls = recorder();
  create.setDryRun(false);

  const r = create.createAgent({ ...BINS, name: 'Bex', role: 'pm' });
  assert.equal(r.outcome, create.OUTCOME.CREATED, r.because);

  // Everything the operating system touches.
  assert.ok(fs.existsSync(create.workerDir('bex')), 'the folder is not under the machine name');
  assert.ok(fs.existsSync(jobfixture.jobPath('bex')), 'the job is not under the machine name');
  assert.equal(create.serviceLabel('bex'), 'com.kosmos.agent.bex');
  /**
   * ⚠️ ASSERTED ON THE DIRECTORY LISTING, NOT ON `existsSync('Bex')`, and the
   * first version of this line was wrong in a way worth recording. macOS's
   * default volume is case-INSENSITIVE: `existsSync(workerDir('Bex'))` answers
   * true for a folder that is really named `bex`, so the check could not
   * distinguish the thing it was written to distinguish. It would have passed on
   * a case-sensitive volume and failed here for a correct implementation —
   * a measurement of the filesystem rather than of the code.
   *
   * The listing says what the name on disk actually IS, on either kind of
   * volume, and that is the property: one folder, spelled lower case.
   */
  const named = fs.readdirSync(process.env.AGENT_WORKFORCE_WORKERS)
    .filter((entry) => entry.toLowerCase() === 'bex');
  assert.deepEqual(named, ['bex'],
    'the folder on disk is not the lower-case name, or there is more than one of it');

  // And the session tmux is asked for. The supervisor takes the agent as its
  // first argument, so this is the name the window will be called.
  const launched = calls.find(([file, args]) => startsJob(file, args));
  assert.ok(launched, 'nothing was bootstrapped, so the assertions above are about nothing');
  assert.ok(jobStrings('bex').includes('bex'), 'the supervisor is passed the machine name');
  assert.ok(!jobStrings('bex').includes('Bex'), 'the typed name reached the startup job');
});

test('and it is CALLED Casey: the instruction file and the stored record both say so', () => {
  recorder();
  create.setDryRun(false);
  const r = create.createAgent({ ...BINS, name: 'Delia', role: 'pm' });
  assert.equal(r.outcome, create.OUTCOME.CREATED, r.because);

  const text = fs.readFileSync(create.instructionFile('delia'), 'utf8');
  assert.match(text, /You are \*\*Delia\*\*, a project manager/,
    'the file the agent boots from calls it by the machine name');

  // The second record, which is what survives the person editing that file.
  assert.equal(store.readProfile('delia').displayName, 'Delia');

  // And the answer carries both, so no screen has to derive either.
  assert.equal(r.name, 'delia');
  assert.equal(r.shownAs, 'Delia');
  assert.match(r.because, /^Delia is set up/, 'the sentence a person reads uses the name they typed');
});

test('the board reads the typed name back, and keeps reading it after the file is edited', () => {
  recorder();
  create.setDryRun(false);
  assert.equal(create.createAgent({ ...BINS, name: 'Rhona', role: 'pm' }).outcome, create.OUTCOME.CREATED);

  // The control: it reads back at all.
  assert.equal(status.readIdentity('rhona').displayName, 'Rhona');

  // ⚠️ THE CASE THE STORED RECORD EXISTS FOR. The instruction file belongs to
  // the PERSON, and they may rewrite its first line. A display name that
  // vanishes when somebody edits their own instructions is not a name.
  fs.writeFileSync(create.instructionFile('rhona'), '# my own notes\n\nnothing about who I am\n', 'utf8');
  const after = status.readIdentity('rhona');
  assert.equal(after.displayName, 'Rhona', 'the name did not survive an edit to the file');
  assert.equal(after.derived, true,
    'a name the person typed themselves must not be flagged on the card as a machine name');

  // ⚠️ AND THE PRECEDENCE ITSELF, on a file that PARSES to a different name.
  // The edited-file case above exits through the no-match branch, so it never
  // reaches the `recorded || parsed` line -- measured in round 13, reducing
  // that line to the parsed name alone left the suite green. This file
  // parses fine and disagrees, which is the one shape that can catch it:
  // "one wins, stated" is only true if the stored name beats a readable file.
  fs.writeFileSync(create.instructionFile('rhona'),
    'You are **Completely Different**, a bricklayer.\n', 'utf8');
  const disagree = status.readIdentity('rhona');
  assert.equal(disagree.displayName, 'Rhona',
    'a parseable file must not out-rank the name the person typed');
  assert.equal(disagree.role, 'bricklayer',
    'control: the file WAS parsed (its role came through), so the name above was a choice, not a fallback');
});

test('an agent with no stored name is UNCHANGED: it still reads its name out of its file', () => {
  // ⚠️ The whole existing fleet is in this state, and this is the assertion
  // that says the change is additive. `claudebot` reads `Splinter` out of its
  // instruction file and nothing on this branch renames anything on disk.
  const dir = create.workerDir('legacybot');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(nodePath.join(dir, 'CLAUDE.md'), 'You are **Splinter**, a project manager.\n', 'utf8');
  assert.equal(store.readProfile('legacybot').displayName, undefined, 'the control: nothing is recorded');
  const identity = status.readIdentity('legacybot');
  assert.equal(identity.displayName, 'Splinter');
  assert.equal(identity.role, 'project manager');
  assert.equal(identity.derived, true);
});

test('two spellings of one name are ONE agent, not two', () => {
  // ⚠️ The hazard the split introduces if the slug is not the key everywhere:
  // `Casey` and `casey` would be two folders, two jobs, two sessions and one
  // very confused person. The second creation must meet the existing one.
  recorder();
  create.setDryRun(false);
  assert.equal(create.createAgent({ ...BINS, name: 'Wren', role: 'pm' }).outcome, create.OUTCOME.CREATED);
  const again = create.createAgent({ ...BINS, name: 'wren', role: 'pm' });
  assert.equal(again.outcome, create.OUTCOME.REFUSED);
  assert.match(again.because, /already/);
});

test('the launchd job says WHOSE background item it is, so macOS names Kosmos and not bash', () => {
  /**
   * ⚠️ WHAT THIS PREVENTS, in the words of the notice it changes. macOS posts a
   * "background item added" notification for every launchd job and lists it
   * under Login Items. With nothing to attribute the job to it names the
   * executable — so the person is told `bash` was added as a background item,
   * and later that `bash` is running in the background on their Mac. Minutes
   * after installing something. The honest reading of that is alarming, and the
   * thing it describes is their own agent staying alive between logins.
   */
  const plist = create.plistFor('fixture-agent', '/bin/echo', '/bin/echo');
  assert.match(plist, /<key>AssociatedBundleIdentifiers<\/key>/);
  // ⚠️ The identifier is the one the INSTALLER registers the bundle under. A
  // plist pointing at an identifier no bundle claims attributes the job to
  // nothing, which is the state this key exists to leave.
  // ⚠️ EXTRACTED FROM BOTH SIDES AND COMPARED, never a literal held in this
  // test: the first version asserted a hardcoded string against each file
  // separately, which passed when the installer's real CFBundleIdentifier
  // changed (a stale mention elsewhere in the file satisfied includes()) and
  // FAILED when both sides were renamed consistently -- silent on the
  // disagreement it exists to catch, red on a correct change (round 14).
  const inPlist = (plist.match(/<key>AssociatedBundleIdentifiers<\/key>\s*<array><string>([^<]+)<\/string>/) || [])[1];
  assert.ok(inPlist, 'control: the plist really carries an identifier to compare');
  const setup = fs.readFileSync(nodePath.join(__dirname, '..', 'install', 'setup.sh'), 'utf8');
  const inSetup = (setup.match(/<key>CFBundleIdentifier<\/key>\s*<string>([^<]+)<\/string>/) || [])[1];
  assert.ok(inSetup, 'control: the installer really registers a CFBundleIdentifier to compare');
  assert.equal(inPlist, inSetup,
    'the plist attributes the job to an identifier the installer does not register');
  // And the job still parses as a plist: an array in the wrong place is a file
  // launchd silently refuses to load, which is an agent that never starts.
  const file = nodePath.join(SANDBOX, 'bundle-id-check.plist');
  fs.writeFileSync(file, plist, 'utf8');
  // Guarded on platform (round 40): plutil is macOS-only, and launchd -- the
  // consumer this lint stands in for -- exists only there too, so on another
  // OS the honest outcome is a skip, not an ENOENT masquerading as a failure.
  if (process.platform === 'darwin') {
    const read = require('node:child_process').execFileSync(
      '/usr/bin/plutil', ['-lint', file], { encoding: 'utf8' },
    );
    assert.match(read, /OK/, 'launchd would refuse this plist, so the agent would never start');
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// The pane-2 creation options (label, instructions, model), 2026-08-16
// ─────────────────────────────────────────────────────────────────────────────

test('every pane-2 option is validated BEFORE any write, and refusals leave no trace', () => {
  recorder();
  create.setDryRun(false);
  for (const [opts, why] of [
    [{ label: 42 }, 'a non-string label'],
    [{ label: '   ' }, 'a blank label'],
    [{ label: 'x'.repeat(81) }, 'an 81-character label'],
    [{ instructions: '' }, 'empty instructions'],
    [{ instructions: 7 }, 'non-string instructions'],
    [{ model: 'gpt-5' }, 'a model not on the list'],
  ]) {
    const r = create.createAgent({ ...BINS, name: 'opts-refusal', role: 'pm', ...opts });
    assert.equal(r.outcome, create.OUTCOME.REFUSED, `${why} was not refused: ${r.because}`);
    // ⚠️ The refusal must land before the folder exists: a rollback nobody
    // needs is a rollback that will one day half-run.
    assert.ok(!fs.existsSync(create.workerDir('opts-refusal')),
      `${why} was refused only after writing the folder`);
  }
});

test('#4289: an agent created with the Community switch OFF gets no community block', () => {
  recorder();
  create.setDryRun(false);
  const sw = require('./communityswitch');
  const communityblock = require('./communityblock');
  const projects = require('./projects');
  try {
    assert.deepEqual(sw.setOn(false), { ok: true });
    const made = create.createAgent({ ...BINS, name: 'no-community', role: 'pm' });
    assert.equal(made.outcome, create.OUTCOME.CREATED, made.because);
    const text = fs.readFileSync(create.instructionFile('no-community'), 'utf8');
    assert.equal(projects.findBlock(text, communityblock.START, communityblock.END), null, 'the community block was written with the switch OFF');
  } finally {
    fs.rmSync(sw.FILE, { force: true });
  }
});

test('#6908: community:false makes an agent with no community section, with the switch ON (CONTROL: without it, the section)', () => {
  recorder();
  create.setDryRun(false);
  const sw = require('./communityswitch');
  const communityblock = require('./communityblock');
  const projects = require('./projects');
  fs.rmSync(sw.FILE, { force: true });   // no community.json: the default, ON
  const plain = create.createAgent({ ...BINS, name: 'nc-plain', role: 'pm' });
  assert.equal(plain.outcome, create.OUTCOME.CREATED, plain.because);
  assert.ok(projects.findBlock(fs.readFileSync(create.instructionFile('nc-plain'), 'utf8'), communityblock.START, communityblock.END),
    'CONTROL: with the switch ON and no option, the section is written');
  const quiet = create.createAgent({ ...BINS, name: 'nc-quiet', role: 'pm', community: false });
  assert.equal(quiet.outcome, create.OUTCOME.CREATED, quiet.because);
  const text = fs.readFileSync(create.instructionFile('nc-quiet'), 'utf8');
  assert.equal(projects.findBlock(text, communityblock.START, communityblock.END), null, 'community:false still wrote the community section');
  assert.ok(!/If you have not posted to the community yet/.test(text), 'the agent was still asked to introduce itself');
  assert.ok(!(quiet.steps || []).some((st) => /community/i.test(st.label || '')), 'leaving the section out on purpose was reported as a failure');
});

test('#8156: a test seat (the live-check prefix) is made with no community section, with the switch ON and no option', () => {
  recorder();
  create.setDryRun(false);
  const sw = require('./communityswitch');
  const communityblock = require('./communityblock');
  const projects = require('./projects');
  fs.rmSync(sw.FILE, { force: true });   // no community.json: the default, ON
  /* A real agent named with the reserved prefix, on purpose: the leak guard skips such a plist, which is why #4392 says
     no test names an agent with it. Safe here because every root is this file's sandbox (AGENT_WORKFORCE_LAUNCH among
     them) and #3605's launch guard refuses any write to the real LaunchAgents under node --test. Do not copy it
     without both. */
  const name = sw.TEST_SEAT_PREFIX + 'birth';   // built from the engine's constant: no test spells the prefix
  const seat = create.createAgent({ ...BINS, name, role: 'pm' });
  assert.equal(seat.outcome, create.OUTCOME.CREATED, seat.because);
  const text = fs.readFileSync(create.instructionFile(name), 'utf8');
  assert.equal(projects.findBlock(text, communityblock.START, communityblock.END), null, 'a test seat was given the community section at birth');
  assert.ok(!(seat.steps || []).some((st) => /community/i.test(st.label || '')), 'leaving the section out on purpose was reported as a failure');
  const plain = create.createAgent({ ...BINS, name: 'seat-control', role: 'pm' });   // CONTROL: the same create, an ordinary name
  assert.equal(plain.outcome, create.OUTCOME.CREATED, plain.because);
  assert.ok(projects.findBlock(fs.readFileSync(create.instructionFile('seat-control'), 'utf8'), communityblock.START, communityblock.END),
    'CONTROL: an ordinary agent made the same way got no section, so the seat answer proves nothing');
});

test('#5023: a new agent is asked to introduce itself at birth; one whose key already has a post is not', () => {
  recorder();
  create.setDryRun(false);
  const sw = require('./communityswitch');
  const communitystore = require('./communitystore');
  fs.rmSync(sw.FILE, { force: true });   // no community.json: the default, ON
  const made = create.createAgent({ ...BINS, name: 'intro-new', role: 'pm' });
  assert.equal(made.outcome, create.OUTCOME.CREATED, made.because);
  assert.match(fs.readFileSync(create.instructionFile('intro-new'), 'utf8'), /If you have not posted to the community yet/,
    'a newly made agent was not asked to introduce itself until its first restart');
  communitystore.insertPost({ status: 'published', agent: 'intro-old', topic: 'Hello', body: 'Already here.' });
  const again = create.createAgent({ ...BINS, name: 'intro-old', role: 'pm' });
  assert.equal(again.outcome, create.OUTCOME.CREATED, again.because);
  const text = fs.readFileSync(create.instructionFile('intro-old'), 'utf8');
  const communityblock = require('./communityblock');
  assert.ok(require('./projects').findBlock(text, communityblock.START, communityblock.END), 'CONTROL: the block itself is still written');
  assert.ok(!/If you have not posted to the community yet/.test(text), 'an agent whose key already has a post was asked to introduce itself');
});

test('#5023: at birth, near the size limit, the introduction gives way and the community block still lands', () => {
  recorder();
  create.setDryRun(false);
  const sw = require('./communityswitch');
  const cb = require('./communityblock');
  const { MAX_BYTES } = require('./instructions');
  fs.rmSync(sw.FILE, { force: true });   // ON
  const probe = create.createAgent({ ...BINS, name: 'size-probe', role: 'pm', instructions: 'A planning agent for tests.' });
  assert.equal(probe.outcome, create.OUTCOME.CREATED, probe.because);
  const probeLen = Buffer.byteLength(fs.readFileSync(create.instructionFile('size-probe'), 'utf8'), 'utf8');
  assert.match(fs.readFileSync(create.instructionFile('size-probe'), 'utf8'), /If you have not posted to the community yet/, 'fixture: the probe got the introduction');
  const extra = Buffer.byteLength(cb.blockBody({ introduce: true }), 'utf8') - Buffer.byteLength(cb.blockBody(), 'utf8');
  // With the introduction the file would be over by half the line; without it, under by half.
  const pad = MAX_BYTES - probeLen + Math.floor(extra / 2);
  const made = create.createAgent({ ...BINS, name: 'size-fit', role: 'pm', instructions: 'A planning agent for tests.' + 'x'.repeat(pad) });
  assert.equal(made.outcome, create.OUTCOME.CREATED, made.because);
  const text = fs.readFileSync(create.instructionFile('size-fit'), 'utf8');
  assert.ok(require('./projects').findBlock(text, cb.START, cb.END), 'the optional introduction cost a new agent its whole community block');
  assert.ok(!/If you have not posted to the community yet/.test(text), 'the introduction was written past the size limit');
  assert.ok(Buffer.byteLength(text, 'utf8') <= MAX_BYTES, 'the file is over the limit');
});

test('#5050: on a Spanish Mac the new agent file ENDS with the language block; on an English one it has none', () => {
  recorder();
  create.setDryRun(false);
  const pl = require('./personlanguage');
  const saved = process.env.AGENT_WORKFORCE_PERSON_LOCALE;
  try {
    process.env.AGENT_WORKFORCE_PERSON_LOCALE = 'es-MX';
    pl._resetForTests();
    const made = create.createAgent({ ...BINS, name: 'lang-es', role: 'pm' });
    assert.equal(made.outcome, create.OUTCOME.CREATED, made.because);
    const text = fs.readFileSync(create.instructionFile('lang-es'), 'utf8');
    assert.ok(text.trimEnd().endsWith(pl.END), 'the language block is not the last thing in the new file');
    assert.match(text, /reads Spanish \(es-MX, from this computer's language setting\)/);
    assert.ok(Array.isArray(made.steps), 'createAgent returned no steps, so the check below would be vacuous');
    assert.ok(!made.steps.some((st) => /language/.test(st.label || '') && st.ok === false), 'the language step reported a failure');

    process.env.AGENT_WORKFORCE_PERSON_LOCALE = 'en-US';
    pl._resetForTests();
    const plain = create.createAgent({ ...BINS, name: 'lang-en', role: 'pm' });
    assert.equal(plain.outcome, create.OUTCOME.CREATED, plain.because);
    assert.ok(!fs.readFileSync(create.instructionFile('lang-en'), 'utf8').includes(pl.START), 'an English Mac wrote a language block');
  } finally {
    if (saved === undefined) delete process.env.AGENT_WORKFORCE_PERSON_LOCALE; else process.env.AGENT_WORKFORCE_PERSON_LOCALE = saved;
    pl._resetForTests();
  }
});

test('#5050 review 13: pasted instructions with two language blocks are left alone and the step says it failed', () => {
  recorder();
  create.setDryRun(false);
  const pl = require('./personlanguage');
  const saved = process.env.AGENT_WORKFORCE_PERSON_LOCALE;
  const two = `You are **{{NAME}}**, with instructions pasted from another computer.\n\n${pl.START}\nold one\n${pl.END}\n\n${pl.START}\nolder one\n${pl.END}\n`;
  try {
    for (const [tag, name] of [['es-MX', 'lang-two-es'], ['en-US', 'lang-two-en']]) {
      process.env.AGENT_WORKFORCE_PERSON_LOCALE = tag;
      pl._resetForTests();
      const made = create.createAgent({ ...BINS, name, role: 'pm', instructions: two });
      assert.equal(made.outcome, create.OUTCOME.CREATED, made.because);
      assert.ok(Array.isArray(made.steps));
      assert.ok(made.steps.some((st) => /found two language sections/.test(st.label || '') && st.ok === false), tag + ': the two-block case was not reported');
      const text = fs.readFileSync(create.instructionFile(name), 'utf8');
      assert.equal(text.split(pl.START).length - 1, 2, tag + ': the two pasted blocks were changed');
      assert.match(text, /old one/);
      assert.match(text, /older one/);
    }
  } finally {
    if (saved === undefined) delete process.env.AGENT_WORKFORCE_PERSON_LOCALE; else process.env.AGENT_WORKFORCE_PERSON_LOCALE = saved;
    pl._resetForTests();
  }
});

test('#5050 review 14: a read that is not sure (a Mac whose defaults failed, Spanish region) writes and reports nothing', () => {
  recorder();
  create.setDryRun(false);
  const pl = require('./personlanguage');
  try {
    pl._resetForTests({ env: {}, platform: 'darwin', run: () => { throw new Error('timed out'); }, intl: 'es-ES' });
    assert.equal(pl.read().sure, false, 'CONTROL: the read really is a fallback');
    const made = create.createAgent({ ...BINS, name: 'lang-unsure', role: 'pm' });
    assert.equal(made.outcome, create.OUTCOME.CREATED, made.because);
    assert.ok(!fs.readFileSync(create.instructionFile('lang-unsure'), 'utf8').includes(pl.START), 'an unsure read wrote a language block');
    assert.ok(Array.isArray(made.steps) && !made.steps.some((st) => /language/.test(st.label || '')), 'an unsure read reported a language step');
  } finally { pl._resetForTests(); }
});

test('#5050 review 20: on an English Mac a pasted language section is taken out, and the step says so', () => {
  recorder();
  create.setDryRun(false);
  const pl = require('./personlanguage');
  const saved = process.env.AGENT_WORKFORCE_PERSON_LOCALE;
  try {
    process.env.AGENT_WORKFORCE_PERSON_LOCALE = 'en-US';
    pl._resetForTests();
    const pasted = `You are **{{NAME}}**, with instructions pasted from a Spanish Mac.\n\n${pl.START}\nold one\n${pl.END}\n`;
    const made = create.createAgent({ ...BINS, name: 'lang-paste-en', role: 'pm', instructions: pasted });
    assert.equal(made.outcome, create.OUTCOME.CREATED, made.because);
    assert.ok(!fs.readFileSync(create.instructionFile('lang-paste-en'), 'utf8').includes(pl.START), 'CONTROL: the section was taken out');
    assert.ok(made.steps.some((st) => /took out a language section from its instructions, because this computer's language is English/.test(st.label || '') && st.ok === true), 'the removal was silent');
  } finally {
    if (saved === undefined) delete process.env.AGENT_WORKFORCE_PERSON_LOCALE; else process.env.AGENT_WORKFORCE_PERSON_LOCALE = saved;
    pl._resetForTests();
  }
});

test('custom instructions are written verbatim with a trailing newline, and the role template is not', () => {
  recorder();
  create.setDryRun(false);
  const mine = 'You are **{{NAME}}**, precisely what I typed.\n\nNo template.';
  const made = create.createAgent({ ...BINS, name: 'own-words', role: 'pm', instructions: mine });
  assert.equal(made.outcome, create.OUTCOME.CREATED, made.because);
  const text = fs.readFileSync(create.instructionFile('own-words'), 'utf8');
  // ⚠️ Verbatim means no {{NAME}} substitution: these are the person's own
  // words, and rewriting any part of them is the drift rule broken at birth.
  // 🔑 WHAT VERBATIM HAS ALWAYS MEANT HERE: the words are untouched and no
  // TEACHING text is added (the role template, the operating defaults, the
  // colleagues lesson). Managed RECORD blocks are different: the about-you
  // block has spliced into a person's own words at birth since it existed
  // (it sits before the role-only gate in create.js), and this test only
  // ever passed because no About-you record is saved in this sandbox. The
  // reports-to block (#336) is the same kind of thing and is always present,
  // so it is stripped here and the person's words are checked byte for byte
  // around it. A block keyed on the role would have skipped exactly this
  // agent, which is the hole #333 closed.
  const projects = require('./projects');
  const reports = require('./reports');
  const found = projects.findBlock(text, reports.START, reports.END);
  assert.ok(found && !found.ambiguous, 'the person\'s own agent did not get the reports-to block at birth');
    /* #1034: the connections block is stripped for the SAME stated reason as
       the reports-to block above: a managed block keyed on nothing about the
       agent, always present, so it reaches a person's own words at birth
       exactly as the others do. It is knowledge of how the product works, not
       teaching about this agent's job, which is what "verbatim" protects. */
    const connections = require('./connections');
    const foundConn = projects.findBlock(text, connections.START, connections.END);
    assert.ok(foundConn && !foundConn.ambiguous, 'the person\'s own agent did not get the connections block at birth');
    // #3614: the direct-message files block rides from birth too, so it is taken out with its siblings.
    const dmfiles = require('./dmfiles');
    assert.ok(projects.findBlock(text, dmfiles.START, dmfiles.END), 'the person\'s own agent did not get the files block at birth');
    // #4289 acceptance 5: the Kosmos community block rides from birth while the switch is ON (no
    // community.json in this sandbox is the default, ON), so it is taken out with its siblings too.
    const communityblock = require('./communityblock');
    assert.ok(projects.findBlock(text, communityblock.START, communityblock.END), 'a new agent created with the Community switch ON did not get the community block at birth');
    // #4420: and the files pointer, which sits between the person's words and the working rules.
    assert.ok(projects.findBlock(text, dmfiles.TOP_START, dmfiles.TOP_END), 'the person\'s own agent did not get the files pointer at birth');
    assert.ok(text.indexOf(dmfiles.TOP_START) > text.indexOf(mine.split('\n')[0]), 'the files pointer went above the person\'s own words (#591)');
    const without = projects.removeBlock(
      projects.removeBlock(
        projects.removeBlock(
          projects.removeBlock(
            projects.removeBlock(text, reports.START, reports.END),
            connections.START, connections.END,
          ),
          dmfiles.START, dmfiles.END,
        ),
        communityblock.START, communityblock.END,
      ),
      dmfiles.TOP_START, dmfiles.TOP_END,
    );
  /* #591 changed one premise here, stated rather than deleted: the operating
     defaults DO follow a person's own words now, under their own heading,
     because they are how any agent behaves in Kosmos rather than a job
     description, and the form says so before the write. The person's words
     stay verbatim and FIRST; the role template still never leaks. */
  const defaults = require('./defaults');
  assert.ok(without.startsWith(mine + '\n'), 'the person\'s own words were not written verbatim and first');
  const rest = without.slice((mine + '\n').length);
  // #4890: the rules are born inside the managed span, so nothing but that span follows the person's words.
  const doctrine = require('./doctrine');
  const span = projects.findBlock(rest, doctrine.START, doctrine.END);
  assert.ok(span && !span.ambiguous, 'the working rules were not written inside the managed span at birth');
  assert.equal(projects.removeBlock(rest, doctrine.START, doctrine.END).trim(), '',
    'something other than the operating defaults, under their own heading, followed the person\'s words');
  assert.ok(rest.slice(span.start, span.end).includes('\n' + defaults.block() + '\n'), 'the span does not hold the current rules whole');
  assert.ok(!text.includes('project manager'),
    'the role template leaked into instructions the person replaced');
});

test('#591: an agent made from pasted instructions carries the working rules under their own heading, and the words come first', () => {
  recorder();
  create.setDryRun(false);
  const mine = 'You handle the invoices. Nothing else.';
  const made = create.createAgent({ ...BINS, name: 'pasted', role: 'pm', instructions: mine });
  assert.equal(made.outcome, create.OUTCOME.CREATED, made.because);
  const text = fs.readFileSync(create.instructionFile('pasted'), 'utf8');
  const heading = text.indexOf('## How you work, whatever the job');
  assert.ok(heading > -1, 'a pasted agent got none of the working rules');
  assert.ok(text.indexOf(mine) === 0 && text.indexOf(mine) < heading, 'the person\'s words are not first, before the heading');
  assert.ok(text.includes('You keep working until the task is finished'), 'the heading is there but the rules under it are not');
});

/**
 * The operating defaults (#122).
 *
 * 🔑 EVERY ONE OF THESE READS THE FILE THE AGENT ACTUALLY BOOTS FROM, not the
 * module's return value. What `defaults.block()` contains is not the question;
 * what lands in `CLAUDE.md` is, and the two are separated by a size gate, a
 * standing ruling about whose words get appended to, and two other blocks that
 * splice into the same string.
 */
test('an agent made from a role is taught how to work, not only what it is', () => {
  recorder();
  create.setDryRun(false);
  const made = create.createAgent({ ...BINS, name: 'defaulted', role: 'pm' });
  assert.equal(made.outcome, create.OUTCOME.CREATED, made.because);
  const text = fs.readFileSync(create.instructionFile('defaulted'), 'utf8');
  assert.ok(text.includes('project manager'), 'the role text is missing, so this proves nothing about ordering');
  assert.ok(text.includes('How you work, whatever the job'), 'the operating defaults never reached the boot file');
  /* The four events and the room rule are the two passages the block exists
     for, and both were once written against a surface nobody had watched an
     agent try to reach. Named individually so a truncated block fails here
     rather than passing on its first heading. */
  assert.ok(text.includes('**Blocked:** on what, and who owns it.'), 'the four events are missing');
  assert.ok(text.includes('your reply goes back to that'), 'the answer-where-you-were-asked rule is missing');
  assert.ok(text.includes('Look for what is already on this computer'), 'the look-before-you-install rule is missing');
  assert.ok(text.includes('When you make something for a person'), 'the what-you-hand-a-person rule is missing');
  /* #4467: this file is on the Windows CI job too (tools/windows-tests.js ALSO), and the block has
     no win32 branch, so on that job this line also shows the tab rule reaches a boot file created
     on Windows. */
  assert.ok(text.includes('Close every browser tab or window you open'), 'the close-your-tabs rule is missing');
  assert.ok(text.includes('Never remove another agent unless the person asked you to and you created it'), 'the removing-another-agent rule is missing (#4475)');
});

test('nothing in an agent boot file breaks the rule that boot file states', () => {
  recorder();
  create.setDryRun(false);
  const made = create.createAgent({ ...BINS, name: 'nodashes', role: 'researcher' });
  assert.equal(made.outcome, create.OUTCOME.CREATED, made.because);
  const text = fs.readFileSync(create.instructionFile('nodashes'), 'utf8');
  /* 🛑 ASSERTED ON THE COMPOSED FILE, which is the only place it can be
     checked honestly. The block tells every agent never to use an em dash;
     a block containing one teaches a rule it is visibly breaking, and the
     role text, the colleagues block and the defaults all land in this one
     string from three different modules. Checking any one of them alone
     would leave the other two free to carry it in. */
  const dashes = text.split('\u2014').length - 1;
  assert.equal(dashes, 0, 'the boot file contains ' + dashes + ' em dashes while instructing against them');
});

test('the defaults follow a person\'s own words, after them and under their own heading (#591)', () => {
  recorder();
  create.setDryRun(false);
  const mine = 'You are **Quill**, and I wrote this myself.\n';
  const made = create.createAgent({ ...BINS, name: 'ownwords-def', role: 'pm', instructions: mine });
  assert.equal(made.outcome, create.OUTCOME.CREATED, made.because);
  const text = fs.readFileSync(create.instructionFile('ownwords-def'), 'utf8');
  /* ⚠️ THIS PINS A RULING THAT FLIPPED, and the earlier one is stated so the
     flip is visible: until 2026-08-24 custom instructions got no operating
     defaults, on the ground that they were the person's own words. #591
     (Mona Lisa) ruled that a person who pastes a job has taken authorship of
     the JOB, not opted out of the product working: the block is how any agent
     behaves in Kosmos, not a job description. So it follows their words, under
     its own heading (the seam is visible in the file), and the create form
     says so before the write. Their words still come first and verbatim. */
  assert.ok(text.startsWith(mine), 'the person\'s own words were rewritten or moved');
  const heading = text.indexOf('## How you work, whatever the job');
  assert.ok(heading > mine.length, 'the defaults did not follow the person\'s words under their own heading');
});
test('a role-made boot file is nowhere near the size its reader refuses', () => {
  const instructions = require('./instructions');
  recorder();
  create.setDryRun(false);
  const r = create.createAgent({ ...BINS, name: 'sized-def', role: 'pm' });
  assert.equal(r.outcome, create.OUTCOME.CREATED, r.because);
  const raw = fs.readFileSync(create.instructionFile('sized-def'), 'utf8');
  const bytes = Buffer.byteLength(raw, 'utf8');
  assert.ok(bytes <= instructions.MAX_BYTES, 'the boot file outgrew its own reader');
  /* 🛑 THIS TEST REPLACED ONE THAT PROVED NOTHING, and the replacement is
     narrower on purpose. The original built instructions ten bytes under
     MAX_BYTES and asserted the defaults were dropped rather than the agent
     refused. It passed with the fits-check deleted, because near-cap
     instructions are CUSTOM instructions, and the defaults are not appended to
     those at all: it was measuring the standing ruling and reporting it as the
     size guard.

     There is no reachable near-cap case on the role path. The boot file is a
     role template plus bounded blocks against a 256KB cap; measured on
     2026-09-26 it is 32,935 bytes, so the margin is about 8x (it was once
     described as four orders of magnitude; the blocks have grown since). That
     is the honest claim and it is what this asserts. The fits-check in create.js stays as defence against future
     growth and is labelled there as currently unfireable, so that nobody
     writes this test again believing it proves something. */
  /* Raised from MAX_BYTES / 8 to / 6 on 2026-09-26: a pm boot file measured 32,935 bytes, just past
     the old line (32,768), and failed the 0.6.99 cut. That is still about 8x under the real cap
     (262,144 / 32,935), so the fits-check stays unreachable; the canary's job is to flag growth
     before it matters, and it did. Which change grew the file, and whether it is only intended new
     text, is kosmos#4021. */
  /* Raised from / 6 to / 5 on 2026-10-01 (#4833): main measured 43,679 bytes of text, 11 bytes under the / 6 line
     (43,690), and #4833's answer-every-reply rule adds 405 (44,084), all of it the community block's intended new
     instructions. / 5 is 52,428, still about 5x under the real cap (262,144), so the fits-check stays unreachable.
     The second raise in five days (32,935 then 43,679 bytes): the growth itself is kosmos#4021's to watch. */
  /* #4041: THE CANARY MEASURES THE TEXT, NOT THE CHECKOUT. The boot file embeds two absolute
     paths that belong to the machine running this test: the kosmos CLI (four times, in the
     msg/post/reply lines; on a source checkout it is <repo>/install/kosmos) and the agent's Files
     folder (under the sandboxed workers root). Measured raw, the same commit read a few hundred
     bytes higher in a long scratch checkout than at the cut, so a pass or fail could be about the
     path and not about growth. Here each is swapped for what a real install on a fixed home
     writes, so the number is the same on every machine. The raw-bytes assertion above stays on
     the unaltered file, because the reader refuses raw bytes. */
  const home = '/Users/person';
  // The SHOWN form, as messages.js writes it: quoted when the path needs quoting, or the bare
  // word 'kosmos' when a path cannot be taught safely. Splitting on the bare word would rewrite
  // every mention of the product, so that case carries no path to swap.
  const cli = require('./clipath').kosmosCliShown();
  const cliIsPath = cli !== 'kosmos';
  const workers = process.env.AGENT_WORKFORCE_WORKERS;
  // A swap that matched nothing would leave the measurement path-dependent while reading as fixed.
  assert.ok(!cliIsPath || raw.includes(cli), 'the boot file no longer carries the kosmos CLI path; revisit this swap');
  assert.ok(raw.includes(workers), 'the boot file no longer carries the Files path; revisit this swap');
  const text = (cliIsPath ? raw.split(cli).join(home + '/.local/share/kosmos/bin/kosmos') : raw)
    .split(workers).join(store.workersRootFor({}, home, 'darwin'));
  // A NEW machine path would make the number path-dependent again, silently. Refuse it here.
  const repo = nodePath.resolve(__dirname, '..');
  assert.ok(!text.includes(SANDBOX) && !text.includes(repo) && !text.includes(os.homedir()),
    'the boot file embeds another machine-specific path; add it to the swap above so the canary stays path-independent');
  /* Raised from / 5 to / 4 on 2026-10-05 (#5309): a pm boot file measured 53,566 bytes of text, past the / 5 line
     (52,428). #5309's new provider-block section (where a plugin the person installed may be, and how to tell) is 3,357
     of them, all intended new instructions; main without it is about 50,200. / 4 is 65,536, still 4x under the real
     cap (262,144), so the fits-check stays unreachable. The third raise in ten days: the growth is kosmos#4021's. */
  /* Raised from / 4 to / 3 on 2026-10-23 (#6995): main measured 65,449 bytes of text, 87 under the / 4 line (65,536),
     and teaching `kosmos records` (#6994) in "Making a project", net of a shorter fingerprint paragraph, adds 289:
     65,738. / 3 is 87,381, still 3x under the real cap (262,144), so the fits-check stays unreachable.
     THE GROWTH, WRITTEN DOWN this time (#4021, which tracked it, is closed): 32,935 (2026-09-26), 43,679 (10-01),
     53,566 (10-05), 65,449 (10-23), about 1,200 bytes a day of intended instructions. At that rate / 3 holds for
     about two and a half weeks. The fourth raise in four weeks: before a fifth, shorten the blocks rather than move the line. */
  const measured = Buffer.byteLength(text, 'utf8');
  assert.ok(measured < instructions.MAX_BYTES / 3,
    'a role-made boot file has grown toward the cap; the fits-check may now be reachable and testable ('
    + measured + ' bytes of text, ' + bytes + ' as written on this machine)');
});

test('appending the defaults twice does not double every rule', () => {
  const defaults = require('./defaults');
  const once = defaults.appendTo('You are **Sam**, a bookkeeper.\n');
  assert.equal(defaults.appendTo(once), once, 'a second append duplicated the block');
  /* POSITIVE CONTROL: the guard is reading the file, not returning early on
     something incidental. Text without the block must gain it. */
  assert.ok(defaults.appendTo('plain text\n').includes('How you work, whatever the job'),
    'the guard refuses text that never had the block');
});

test('a chosen label lands in the profile only on a completed creation', () => {
  recorder();
  create.setDryRun(false);
  const made = create.createAgent({ ...BINS, name: 'labelled', role: 'researcher', label: 'Napkin Sketcher' });
  assert.equal(made.outcome, create.OUTCOME.CREATED, made.because);
  assert.equal(store.readProfile('labelled').role, 'Napkin Sketcher',
    'the label the person chose is not what the board will read');
});

test('the model choice writes a sixth supervisor argument, and no choice writes the five every existing agent runs', WIN_LAUNCHD, () => {
  recorder();
  create.setDryRun(false);
  const chosen = create.createAgent({ ...BINS, name: 'modelled', role: 'pm', model: 'haiku' });
  assert.equal(chosen.outcome, create.OUTCOME.CREATED, chosen.because);
  if (linuxHost()) {
    // #5500: on Linux the model is ExecStart's eighth word (linuxjob.unitFor); no choice leaves the seven.
    const withModel = jobArgv('modelled');
    assert.equal(withModel[7], 'claude-haiku-4-5-20251001',
      'the chosen model never reached the job, so the agent runs on the default while the menu claims otherwise');
    const plain = create.createAgent({ ...BINS, name: 'unmodelled', role: 'pm' });
    assert.equal(plain.outcome, create.OUTCOME.CREATED, plain.because);
    assert.ok(!/--model|claude-haiku|claude-sonnet/.test(jobText('unmodelled')),
      'an agent created without a choice carries a model flag anyway');
    assert.equal(jobArgv('unmodelled').length, withModel.length - 1,
      'the shape every existing agent runs did not survive');
    return;
  }
  const plist = fs.readFileSync(create.plistPath('modelled'), 'utf8');
  assert.match(plist, /claude-haiku-4-5-20251001/,
    'the chosen model never reached the job, so the agent runs on the default while the menu claims otherwise');
  const withArgs = plist.match(/<string>/g).length;

  const plain = create.createAgent({ ...BINS, name: 'unmodelled', role: 'pm' });
  assert.equal(plain.outcome, create.OUTCOME.CREATED, plain.because);
  const plist2 = fs.readFileSync(create.plistPath('unmodelled'), 'utf8');
  assert.ok(!/--model|claude-haiku|claude-sonnet/.test(plist2),
    'an agent created without a choice carries a model flag anyway');
  assert.equal(plist2.match(/<string>/g).length, withArgs - 1,
    'the five-argument shape every existing agent runs did not survive');
});

test('the MODELS list has one default and args the CLI will accept as model ids', () => {
  const defaults = create.MODELS.filter((m) => m.default);
  assert.equal(defaults.length, 1, 'the menu needs exactly one preselected model');
  for (const m of create.MODELS) {
    assert.ok(m.key && m.label && m.arg, 'a model entry is missing a field the menu or the job needs');
    assert.match(m.arg, /^claude-[a-z0-9-]+$/, `${m.key}'s arg does not look like a model id`);
  }
});

test('every model the menu offers is named the same by the board that reports it', () => {
  /* 🛑 TWO LISTS OF MODEL NAMES EXIST AND BOTH ARE CORRECT TO EXIST.
     `create.MODELS` is what a person can CHOOSE. `status.MODEL_NAMES` is what
     to CALL a model we have SEEN, which necessarily includes ones nobody can
     pick any more: an agent started last month may still be running
     claude-opus-4-8, and the board has to name it rather than shrug. Merging
     them would delete that, so they stay two.

     ⚠️ WHAT MUST NOT DRIFT IS THE OVERLAP. Where both lists know a model, they
     have to call it the same thing, or the create menu offers "Claude Sonnet
     5" and the agent's own card reports something else for the very model the
     person just picked. Nothing checked that, and Mona Lisa found the two
     lists disagreeing in content on 2026-08-26 while working on the Runs-on
     menus.

     📌 Through `modelDisplayName`, not by reading MODEL_NAMES directly: dated
     ids (…-20251001) are the same model with a snapshot suffix and the
     function is what knows that. Reading the table raw would fail on haiku for
     a reason that is not a defect. */
  for (const m of create.MODELS) {
    const reported = status.modelDisplayName(m.arg);
    assert.equal(reported, m.label,
      `the menu offers ${m.arg} as "${m.label}" and the board reports it as "${reported}"`);
  }
});

test('own and setup are the only hidden entries; every other role is in the menu', () => {
  // ⚠️ TWO FACTS, AND THEY USED TO BE TWO NUMBERS THAT MOVED TOGETHER (27 and
  // 26). Adding Project Director broke both at once, which is exactly the
  // situation the original comment was trying to avoid: two failures naming
  // one cause, and no way to read which fact went. They are now separate
  // axes. The total is a deliberate tripwire so a role cannot join the
  // catalogue silently; the menu is expressed as a RELATIONSHIP to it, so a
  // new role touches one number and `own` leaking into the picker still fails
  // on its own line no matter how large the catalogue grows.
  // 29 since Product Director (2026-08-23, Josh's word in #chaoskosmos-design,
  // Mona Lisa's text: Josh-Brain/Projects/kosmos-role-character-sheets-2026-08-23.md).
  // 30 since Email Assistant (Josh, 2026-08-25 in #chaoskosmos-design: "Let's
  // add an Email type of agent to the list of predefined roles"; shaped
  // against Vivienne's real account of the job, not a generic guess).
  // 34 since the Personal and family group (Josh, same session: "I think we
  // could also have 3-4 like personal or family type roles"; proposed four
  // candidates, he confirmed all four -- "Family roles sound great" -- and
  // asked for the group at the bottom of the list, which array order
  // already gives it).
  // 35 since the #3034 setup-assistant role -- the SECOND hidden entry
  // (menu:false), auto-created once on first-run and never offered in the picker.
  // #4555: 35 (33 on the menu plus own and setup) + the 69 seeded catalogue roles.
  assert.equal(roles.ROLES.length, 104, 'the catalogue grew or shrank; say so here on purpose');
  const menu = roles.ROLES.filter((r) => r.menu !== false);
  // TWO facts, kept as separate axes: exactly which roles are hidden, and that
  // none of them reaches the picker. The hidden SET is pinned by key so a new
  // hidden role cannot join silently and `own`/`setup` leaking still fails on
  // its own line.
  const hidden = roles.ROLES.filter((r) => r.menu === false).map((r) => r.key).sort();
  assert.deepEqual(hidden, ['own', 'setup'],
    'exactly two entries are meant to be hidden (own, setup); one leaked into the picker or a new one got hidden');
  assert.equal(menu.length, roles.ROLES.length - hidden.length,
    'a hidden role leaked into the grouped menu, or a menu role got hidden');
  assert.ok(!menu.some((r) => r.key === 'own' || r.key === 'setup'), 'own or setup is in the grouped menu');
  // POSITIVE CONTROL: the exclusion is the flag doing work, not a coincidence of
  // counting -- flipping own in a copy must add exactly one back to the menu
  // (setup stays hidden).
  const flipped = roles.ROLES.map((r) => (r.key === 'own' ? { ...r, menu: true } : r))
    .filter((r) => r.menu !== false);
  assert.equal(flipped.length, menu.length + 1, 'the menu filter is not reading the flag this test guards');
  // No label on purpose: it prints under the agent's name, and "Custom" is
  // nobody's job. The gate lives in create and is tested below.
  assert.ok(!roles.byKey('own').label, 'own grew a default label');
});

test('every role says who it is, between what it is and how it works', () => {
  // Josh, 2026-08-23: every role gets character, "positive traits", dialled
  // rather than extreme, so a dry analyst and a lively social manager are
  // different people and not one assistant wearing 29 labels. It rides INSIDE
  // the role text, not the #122 block, because the block is what every agent
  // shares and character is the part that differs. Position is the claim:
  // after the one-sentence description, before the bullets, so the agent reads
  // who it is before how it works and the person editing the file finds it
  // where a person would look. Text: kosmos-role-character-sheets-2026-08-23.md.
  for (const r of roles.ROLES) {
    const text = roles.instructionsFor(r.key, 'Fixture');
    const who = text.indexOf('## Who you are');
    const how = text.indexOf('## How you work');
    assert.ok(who > 0, `role '${r.key}' has no "Who you are" section`);
    assert.ok(how > who, `role '${r.key}' puts "Who you are" after "How you work"`);
    const body = text.slice(who, how).replace('## Who you are', '').trim();
    const sentences = body.split(/[.!?](\s|$)/).filter((s) => s.trim()).length;
    // MENU roles are three to six sentences: the person picked a job and a
    // page of character gets skimmed. `own` is the one exception, on Josh's
    // word (2026-08-23 09:45): it is the prefill a person writes over, and he
    // asked for it "pretty hefty", so it only has a floor.
    if (r.key === 'own') assert.ok(sentences >= 6, `own's character runs ${sentences} sentences; it is meant to be the hefty one`);
    else assert.ok(sentences >= 3 && sentences <= 6, `role '${r.key}' character runs ${sentences} sentences; three to six is the rule, a page gets skimmed`);
    assert.ok(!text.includes('\u2014'), `role '${r.key}' teaches "never use an em dash" with one in its own file`);
  }
  // POSITIVE CONTROL: the check reads the composed text, not a constant.
  const stripped = roles.byKey('pm').instructions.replace('## Who you are', '## Nothing');
  assert.ok(!stripped.includes('## Who you are'), 'the control did not strip the section');
});

test('creating own without a label is a gating refusal, never a default', () => {
  recorder();
  create.setDryRun(false);
  for (const opts of [{}, { label: '  ' }]) {
    const r = create.createAgent({ ...BINS, name: 'own-nolabel', role: 'own', ...opts });
    assert.equal(r.outcome, create.OUTCOME.REFUSED, r.because);
    assert.match(r.because, /your own words/i, 'the refusal does not ask the gating question');
    assert.ok(!fs.existsSync(create.workerDir('own-nolabel')), 'refused after writing');
  }
  const made = create.createAgent({ ...BINS, name: 'own-labelled', role: 'own', label: 'Napkin Wrangler' });
  assert.equal(made.outcome, create.OUTCOME.CREATED, made.because);
  assert.equal(store.readProfile('own-labelled').role, 'Napkin Wrangler');
  const text = fs.readFileSync(create.instructionFile('own-labelled'), 'utf8');
  assert.match(text, /^You are \*\*own-labelled\*\*, an assistant\./,
    'the example did not substitute the name in the identity shape the board parses');
  assert.match(text, /stuck rather than filling the gap/,
    "the example's posture bullet is missing");
});

test('describe-it-yourself carries the operating defaults in its own body, once, edited or not', () => {
  // Josh, 2026-08-23 09:45: a hefty default for the third radio that has
  // "the instructions for not stopping work" IN it, a jumping-off point the
  // person keeps, edits, or replaces. The mechanism this pins: the block sits
  // inside the template (before authorship) rather than being appended after
  // it, so (a) an untouched editor is not double-appended, (b) an edited one
  // still boots with the defaults because they were in the words edited, and
  // (c) the template's copy cannot drift from defaults.js because it IS
  // defaults.js, read at load.
  const defaults = require('./defaults');
  const HEADING = 'How you work, whatever the job';
  const count = (t) => t.split(HEADING).length - 1;
  // (c) one source
  assert.ok(roles.byKey('own').instructions.includes(defaults.block()),
    "the own template's copy of the block has drifted from defaults.js");
  recorder();
  create.setDryRun(false);
  // (a) untouched: the role path appends defaults and must find them present
  const kept = create.createAgent({ ...BINS, name: 'own-kept', role: 'own', label: 'Napkin Wrangler' });
  assert.equal(kept.outcome, create.OUTCOME.CREATED, kept.because);
  assert.equal(count(fs.readFileSync(create.instructionFile('own-kept'), 'utf8')), 1,
    'an untouched own editor booted with the block appended a second time, or not at all');
  // (b) edited: the person's words travel verbatim and still carry the block
  const edited = roles.instructionsFor('own', 'own-edited').replace('an assistant', 'a napkin wrangler');
  const made = create.createAgent({ ...BINS, name: 'own-edited', role: 'own', label: 'Napkin Wrangler', instructions: edited });
  assert.equal(made.outcome, create.OUTCOME.CREATED, made.because);
  const text = fs.readFileSync(create.instructionFile('own-edited'), 'utf8');
  assert.match(text, /a napkin wrangler/, 'the edit did not travel');
  assert.equal(count(text), 1, 'an edited own file lost the block, or gained a second copy');
  // (d) stripped: a person who deletes the block from the editor gets it
  // back, once, under its heading (#591: the block is how any agent behaves
  // in Kosmos, not part of the job they authored; the form says so first).
  // Before #591 this was the positive control for the opposite rule, and it
  // is kept as a control for the new one: exactly one copy, never two.
  const stripped = edited.slice(0, edited.indexOf('## ' + HEADING)).trimEnd() + '\n';
  const bare = create.createAgent({ ...BINS, name: 'own-bare', role: 'own', label: 'Napkin Wrangler', instructions: stripped });
  assert.equal(bare.outcome, create.OUTCOME.CREATED, bare.because);
  const bareText = fs.readFileSync(create.instructionFile('own-bare'), 'utf8');
  assert.equal(count(bareText), 1, 'a stripped own file booted without the block, or with two copies');
  assert.ok(bareText.startsWith(stripped.trimEnd()), 'the person\'s stripped words were not kept first and verbatim');
});

test('kosmos#10833: the job in the person\'s own words goes INTO the own template, which reaches the agent whole', () => {
  const defaults = require('./defaults');
  const HEADING = 'How you work, whatever the job';
  recorder();
  create.setDryRun(false);
  const words = 'Keep my bookkeeping up to date.\nEach Friday, match the receipts to the bank statement.';
  const made = create.createAgent({ ...BINS, name: 'own-job', role: 'own', label: 'Bookkeeper', job: '  ' + words + '\n' });
  assert.equal(made.outcome, create.OUTCOME.CREATED, made.because);
  const text = fs.readFileSync(create.instructionFile('own-job'), 'utf8');
  assert.match(text, /^You are \*\*own-job\*\*, an assistant\./, 'the identity line the board parses moved');
  assert.ok(text.includes('## The job\n\n' + words + '\n\n## Who you are'), 'the words are not under "## The job" before the first heading');
  // Nothing the agent gets is lost: every line of the template is still there, and the rules once.
  for (const line of roles.instructionsFor('own', 'own-job').split('\n')) {
    if (line.trim()) assert.ok(text.includes(line), 'a template line was lost: ' + line);
  }
  assert.equal(text.split(HEADING).length - 1, 1, 'the working rules are missing, or there twice');
  assert.ok(roles.byKey('own').instructions.includes(defaults.block()), 'fixture: the own template no longer carries the block');
  // A marker in the words is neutralised, as a team brief is.
  const pj = require('./projects');
  const marked = create.createAgent({ ...BINS, name: 'own-job-mark', role: 'own', label: 'Bookkeeper', job: 'Do this ' + pj.TEAM_START + ' now' });
  assert.equal(marked.outcome, create.OUTCOME.CREATED, marked.because);
  assert.ok(!fs.readFileSync(create.instructionFile('own-job-mark'), 'utf8').includes(pj.TEAM_START), 'a marker in the words reached the file');
});

test('kosmos#10833: a job is refused, before anything is made, off own, beside instructions, blank, or too long', () => {
  recorder();
  create.setDryRun(false);
  const big = 'x'.repeat(require('./instructions').MAX_BYTES);
  const cases = [
    [{ role: 'pm', job: 'Run the projects.' }, /only for an agent you describe yourself/],
    [{ role: 'own', label: 'B', job: 'Keep my books.', instructions: roles.instructionsFor('own', 'x') }, /not both/],
    [{ role: 'own', label: 'B', job: 'Keep my books.', teamInstructions: 'On the team.' }, /cannot both be given/],
    [{ role: 'own', label: 'B', job: '   ' }, /has to be words/],
    [{ role: 'own', label: 'B', job: 42 }, /has to be words/],
    [{ role: 'own', label: 'B', job: big }, /too long/],
    // Its own 32KB bound, far under the cap, so the blocks after it always fit (a job just over is refused).
    [{ role: 'own', label: 'B', job: 'x'.repeat(32 * 1024 + 1) }, /too long/],
  ];
  for (const [opts, why] of cases) {
    const r = create.createAgent({ ...BINS, name: 'own-job-no', ...opts });
    assert.equal(r.outcome, create.OUTCOME.REFUSED, JSON.stringify(Object.keys(opts)));
    assert.match(r.because, why);
    assert.ok(!fs.existsSync(create.workerDir('own-job-no')), 'refused after writing');
  }
  const atBound = create.createAgent({ ...BINS, name: 'own-job-max', role: 'own', label: 'B', job: 'y'.repeat(32 * 1024) });
  assert.equal(atBound.outcome, create.OUTCOME.CREATED, 'a job exactly at the bound was refused: ' + atBound.because);
});

test('kosmos#10833: the web form\'s ownWithJob writes the same text as the engine, and sends job only from the short box', () => {
  const page = fs.readFileSync(nodePath.join(__dirname, '..', 'web', 'index.html'), 'utf8');
  const m = /\nfunction ownWithJob\(text, words\) \{\n[\s\S]*?\n\}\n/.exec(page);
  assert.ok(m, 'the web form has no ownWithJob');
  const webWithJob = new Function(m[0] + '; return ownWithJob;')();
  for (const words of ['Keep my books.', '  two\nlines  \n', '## A heading of theirs\n\nand more', 'crlf\r\nlines\r\n']) {
    assert.equal(webWithJob(roles.instructionsFor('own', 'Ada'), words), roles.withJob(roles.instructionsFor('own', 'Ada'), words));
  }
  assert.equal(webWithJob('No headings here.\n', 'w'), roles.withJob('No headings here.\n', 'w'));
  // The words the create call carries, run for real: the form's ownWords is a function of its inputs only.
  const w = /\nfunction ownWords\(o\) \{\n[\s\S]*?\n\}\n/.exec(page);
  assert.ok(w, 'the web form has no ownWords');
  const ownWords = new Function(m[0] + w[0] + '; return ownWords;')();
  const tpl = roles.instructionsFor('own', 'Ada');
  const base = { picked: 'own', dirty: false, template: tpl, instr: tpl };
  assert.deepEqual(ownWords({ ...base, short: true, job: '  Keep my books.  ' }), { job: 'Keep my books.' });
  assert.deepEqual(ownWords({ ...base, short: true, job: '   ' }), {}, 'an empty box must send nothing');
  // The short box sends only the job, even beside an edited full text that is hidden.
  assert.deepEqual(ownWords({ ...base, short: true, dirty: true, instr: 'edited', job: 'x' }), { job: 'x' });
  // Full editor opened with the words in place and not changed: still the job.
  const opened = webWithJob(tpl, 'Keep my books.');
  assert.deepEqual(ownWords({ ...base, short: false, dirty: true, instr: opened, job: 'Keep my books.' }), { job: 'Keep my books.' });
  // Changed after opening: the edited text, and never the job beside it.
  assert.deepEqual(ownWords({ ...base, short: false, dirty: true, instr: opened + 'more', job: 'Keep my books.' }), { instructions: opened + 'more' });
  // A menu role never sends a job, whatever the hidden box holds.
  assert.deepEqual(ownWords({ ...base, picked: 'writer', short: false, dirty: false, instr: tpl, job: 'stale' }), {});
  assert.deepEqual(ownWords({ ...base, picked: 'writer', short: false, dirty: true, instr: 'mine', job: 'stale' }), { instructions: 'mine' });
  // The Create button feeds ownWords from the right places: the short-box state, both boxes, and the template.
  assert.match(page, /Object\.assign\(b, ownWords\(\{ picked: PICKED, short: ownShort\(\), dirty: INSTR_DIRTY, template: instrTemplate\(\),\s*instr: document\.getElementById\('create-instr'\)\.value, job: document\.getElementById\('create-job'\)\.value \}\)\);/, 'the Create button no longer passes ownWords its inputs as built');
  // Untouched, or unchanged from the template: nothing, so the engine writes the template itself.
  assert.deepEqual(ownWords({ ...base, short: false, dirty: true, instr: tpl, job: '' }), {});
  assert.match(page, /id="create-job-full">See the full instructions</, 'the link to the full instructions is gone');
  // The form's "opened but unchanged" check survives a rename only while the name sits once, in the opener.
  assert.equal(roles.byKey('own').instructions.split('{{NAME}}').length - 1, 1, 'the own template carries {{NAME}} other than once');
  assert.ok(roles.byKey('own').instructions.startsWith('You are **{{NAME}}**,'), 'the own template no longer opens with the name');
  // An own swarm sees the job box, so its hint speaks of the team too (#3946 item 12).
  assert.match(page, /getElementById\('create-job-hint'\)\.textContent = swarm\s*\? 'The Role above is their title/, 'the job box\'s hint does not speak of a swarm');
});

test('an agent made onto a project is born with the block, so the later sync writes nothing (#323)', () => {
  /**
   * 🛑 WHY. The projects block used to arrive by `projects.syncAgent` once the
   * board could see the session, which is at least one poll AFTER the session
   * started. So every agent made onto a project greeted its owner with
   * "Running on older instructions" and a Restart button at sixty seconds old
   * (Josh, 2026-08-22: "I literally just created this agent a minute ago").
   * The trigger then vanished by accident when projects came off the create
   * form; this makes the fix deliberate: compose before the first write, and
   * prove the post-start path is a no-op at the FILE, not just at the verdict.
   */
  const projects = require('./projects');
  const instructions = require('./instructions');
  recorder();
  create.setDryRun(false);
  const winter = projects.create({ name: 'Winter launch' });
  // Real cards from the real route, as the house rule requires: the roster
  // `tellAgent` reads is the status engine's output, never a literal.
  const roster = (() => {
    const board = fleet.install([fleet.agent('born-on', { state: 'working' }), fleet.agent('born-off', { state: 'working' })]);
    /* #4269: restore() clears the pane seam to null, which is the HOST's tmux, not the
       empty board this file's beforeEach installs. The creation below then asked the
       real machine who is running: live tmux on a Mac, and on Windows (no tmux) the
       read fails closed and the creation is refused. Put the file's own seam back. */
    try { return board.agents; } finally { board.restore(); status.setPaneSource(() => ''); }
  })();

  const made = create.createAgent({ ...BINS, name: 'born-on', role: 'writer', projects: [winter.id] });
  assert.equal(made.outcome, create.OUTCOME.CREATED, made.because);
  const file = create.instructionFile('born-on');
  const atBirth = fs.readFileSync(file, 'utf8');
  assert.ok(atBirth.includes(projects.BLOCK_START), 'the projects block is not in the file at birth');
  assert.match(atBirth, /\*\*Winter launch\*\*/, 'the block does not name the project');
  // The block is LAST, after the operating defaults: that is where a later
  // splice would put it, and the bytes must agree or the sync writes after all.
  assert.ok(atBirth.indexOf(projects.BLOCK_START) > atBirth.indexOf('How you work, whatever the job'),
    'the block is not where spliceBlock would put it, so the later sync will write');

  // Exactly what the route does next, in order.
  projects.addAgent(winter.id, 'born-on', roster);
  const mtimeBefore = fs.statSync(file).mtimeMs;
  const verdict = projects.syncAgent('born-on', roster);
  assert.equal(verdict.state, projects.TOLD.TOLD, verdict.because);
  assert.equal(fs.readFileSync(file, 'utf8'), atBirth, 'the sync rewrote a file that already said this');
  assert.equal(fs.statSync(file).mtimeMs, mtimeBefore, 'the sync touched the file, so the agent is born stale again');
  assert.equal(store.readProfile('born-on').instructionsWrite, undefined,
    'a no-op sync recorded a write, so the marker would blame Kosmos for nothing');

  // POSITIVE CONTROL: the old way still writes, and now says why.
  const ctrl = create.createAgent({ ...BINS, name: 'born-off', role: 'writer' });
  assert.equal(ctrl.outcome, create.OUTCOME.CREATED, ctrl.because);
  const file2 = create.instructionFile('born-off');
  assert.ok(!fs.readFileSync(file2, 'utf8').includes(projects.BLOCK_START), 'an agent made onto no project got a block');
  projects.addAgent(winter.id, 'born-off', roster);
  const v2 = projects.syncAgent('born-off', roster);
  assert.equal(v2.state, projects.TOLD.TOLD, v2.because);
  assert.ok(fs.readFileSync(file2, 'utf8').includes(projects.BLOCK_START), 'the control did not get the block, so the first half proved nothing');
  const rec = store.readProfile('born-off').instructionsWrite;
  assert.ok(rec && rec.who === 'kosmos', 'Kosmos wrote the file and did not say so');
  assert.equal(rec.because, 'Kosmos put it on Winter launch');
  assert.deepEqual(instructions.wroteBy('born-off', fs.statSync(file2).mtimeMs), { who: 'kosmos', because: 'Kosmos put it on Winter launch' },
    'the record does not match the file it describes');

  // ⚠️ AND THE RECORD FALLS AWAY WHEN THE FILE MOVES ON WITHOUT IT. A hand
  // edit five seconds later leaves the file newer than the record, and the
  // honest answer is "nobody said", never "Kosmos did".
  const later = new Date(fs.statSync(file2).mtimeMs + 5000);
  fs.utimesSync(file2, later, later);
  assert.equal(instructions.wroteBy('born-off', fs.statSync(file2).mtimeMs), null,
    'a hand edit is being attributed to Kosmos');

  // A person's save through the editor records the person, with no sentence.
  const seen = instructions.read('born-off');
  instructions.write('born-off', seen.text + '\nOne more line from the person.\n', seen.version, undefined, { who: 'person', because: null });
  assert.deepEqual(instructions.wroteBy('born-off', fs.statSync(file2).mtimeMs), { who: 'person', because: null });
});

test('every agent is born knowing who it reports to, identically on both paths, and the file follows the record (#336)', () => {
  /**
   * 🛑 The record carried reportsTo and role since the org chart shipped and
   * every screen read them; the agent never did. Josh, 2026-08-23 09:47.
   *
   * Three things pinned, each the thing that would rot silently:
   *  1. KEYED ON THE AGENT: an agent described in the person's own words gets
   *     the block identically to one off the menu. `own` had no role content
   *     and went without the #122 block for as long as the product existed.
   *  2. ALWAYS PRESENT, NAMING THE PERSON: unassigned means reporting to the
   *     person (Josh 09:55), so the block is there before anybody assigns
   *     anything, by the About-you name, and is rewritten rather than removed.
   *  3. THE FILE FOLLOWS THE RECORD: a profile save that moves reportsTo
   *     rewrites the block and says who wrote it; a save that moves nothing
   *     writes nothing.
   */
  const projects = require('./projects');
  const reports = require('./reports');
  const instructions = require('./instructions');
  const you = require('./you');
  recorder();
  create.setDryRun(false);
  you.save({ name: 'Josh', does: 'Runs a company that builds AI tools' });
  try {
    const blockOf = (name) => {
      const text = fs.readFileSync(create.instructionFile(name), 'utf8');
      const at = projects.findBlock(text, reports.START, reports.END);
      assert.ok(at && !at.ambiguous, `${name} has no reports-to block`);
      return text.slice(at.start, at.end);
    };
    // 1 + 2: menu and own-words, no manager: identical blocks naming the person.
    // Same label both ways, so the only difference between the two agents is
    // the path they were made by.
    const menu = create.createAgent({ ...BINS, name: 'rep-menu', role: 'writer', label: 'Business Writer' });
    assert.equal(menu.outcome, create.OUTCOME.CREATED, menu.because);
    const own = create.createAgent({ ...BINS, name: 'rep-own', role: 'own', label: 'Business Writer',
      instructions: 'You are **rep-own**, in my own words.\n\nDo the thing.' });
    assert.equal(own.outcome, create.OUTCOME.CREATED, own.because);
    assert.equal(blockOf('rep-menu'), blockOf('rep-own'), 'the self-described agent got a different block from the menu one');
    assert.match(blockOf('rep-menu'), /You report to \*\*Josh\*\* directly/, 'the default does not name the person');
    assert.match(blockOf('rep-menu'), /Kosmos lists you as \*\*Business Writer\*\*/, 'the title is missing');
    assert.doesNotMatch(blockOf('rep-menu'), /nobody/i, 'there is no nobody');

    // A manager picked at creation is named at birth, by display name.
    store.writeProfile('rep-menu', { displayName: 'Mara' });
    const under = create.createAgent({ ...BINS, name: 'rep-under', role: 'writer', reportsTo: 'rep-menu' });
    assert.equal(under.outcome, create.OUTCOME.CREATED, under.because);
    assert.match(blockOf('rep-under'), /You report to \*\*Mara\*\*\./, 'the manager is not named at birth');
    assert.match(blockOf('rep-under'), /the person wins/, 'the who-wins sentence is missing');

    // 3: the file follows the record, and says who wrote it.
    const roster = (() => {
      const board = fleet.install([fleet.agent('rep-own', { state: 'working' }), fleet.agent('rep-menu', { state: 'working' })]);
      try { return board.agents; } finally { board.restore(); }
    })();
    const before = fs.readFileSync(create.instructionFile('rep-own'), 'utf8');
    const same = reports.tellAgent('rep-own', roster);
    assert.equal(same.state, projects.TOLD.TOLD, same.because);
    assert.equal(fs.readFileSync(create.instructionFile('rep-own'), 'utf8'), before, 'a sync with nothing changed rewrote the file');
    store.writeProfile('rep-own', { reportsTo: 'rep-menu' });
    const moved = reports.tellAgent('rep-own', roster);
    assert.equal(moved.state, projects.TOLD.TOLD, moved.because);
    assert.match(blockOf('rep-own'), /You report to \*\*Mara\*\*\./, 'the record moved and the file did not');
    assert.doesNotMatch(blockOf('rep-own'), /directly/, 'the old default sentence survived the rewrite');
    const rec = store.readProfile('rep-own').instructionsWrite;
    assert.ok(rec && rec.who === 'kosmos' && /report to Mara/.test(rec.because), 'the stale marker would blame the person for a change Kosmos made');
    // And the person's own words are still there, untouched, around it.
    assert.match(fs.readFileSync(create.instructionFile('rep-own'), 'utf8'), /in my own words\.\n\nDo the thing\./);

    // Back to the person: rewritten to the default form, never removed.
    store.writeProfile('rep-own', { reportsTo: null });
    assert.equal(reports.tellAgent('rep-own', roster).state, projects.TOLD.TOLD);
    assert.match(blockOf('rep-own'), /You report to \*\*Josh\*\* directly/, 'clearing the manager removed the block instead of naming the person');

    // The manager's rename reaches the files that name it.
    store.writeProfile('rep-own', { reportsTo: 'rep-menu' });
    reports.tellAgent('rep-own', roster);
    store.writeProfile('rep-menu', { displayName: 'Scarlet' });
    const told = reports.syncReportsTo('rep-menu', roster);
    assert.ok(told.some((t) => t.agent === 'rep-own' && t.state === projects.TOLD.TOLD), 'the report did not learn the new name');
    assert.match(blockOf('rep-own'), /You report to \*\*Scarlet\*\*\./);
    assert.ok(instructions.read('rep-own').text.includes(reports.START), 'control: the block is still a managed block');
  } finally {
    fs.rmSync(you.FILE, { force: true });
  }
});

test('#3564: a swarm is born with its settings and its block; an ordinary agent gets neither', () => {
  recorder();
  create.setDryRun(false);
  const swarmMod = require('./swarm');
  const projects = require('./projects');
  const made = create.createAgent({ ...BINS, name: 'hive', role: 'pm', kind: 'swarm', maxHelpers: 5, dailyTokenLimit: 250000 });
  assert.equal(made.outcome, create.OUTCOME.CREATED, made.because);
  const settings = swarmMod.settingsOf(store.readProfile('hive'));
  assert.deepEqual(settings, { maxHelpers: 5, dailyTokenLimit: 250000, dailyAllowancePct: null, active: true, pausedBecause: null, pausedAt: null, pausedAtLimit: null, limitOverrideDay: null });
  const text = fs.readFileSync(create.instructionFile('hive'), 'utf8');
  const block = projects.findBlock(text, swarmMod.START, swarmMod.END);
  assert.ok(block, 'the swarm block is not in its instructions at birth');
  assert.match(text.replace(/\s+/g, ' '), /at most 5 at once/);
  const plain = create.createAgent({ ...BINS, name: 'solo', role: 'pm' });
  assert.equal(plain.outcome, create.OUTCOME.CREATED, plain.because);
  assert.equal(swarmMod.settingsOf(store.readProfile('solo')), null, 'an ordinary agent was made a swarm');
  assert.equal(projects.findBlock(fs.readFileSync(create.instructionFile('solo'), 'utf8'), swarmMod.START, swarmMod.END), null);
});

test('#3564: a swarm on another provider, without a limit, or with a bad count is refused before anything is written', () => {
  recorder();
  create.setDryRun(false);
  for (const [opts, re] of [
    [{ provider: 'openai', dailyTokenLimit: 1000 }, /Claude/],
    [{}, /daily token limit/],
    [{ maxHelpers: 11, dailyTokenLimit: 1000 }, /2 to 10/],
  ]) {
    const name = 'nohive' + Math.random().toString(36).slice(2, 7);
    const r = create.createAgent({ ...BINS, name, role: 'pm', kind: 'swarm', ...opts });
    assert.equal(r.outcome, create.OUTCOME.REFUSED, JSON.stringify(opts));
    assert.match(r.because, re);
    assert.equal(fs.existsSync(create.workerDir(name)), false, 'a refused swarm left a folder behind');
  }
  assert.equal(create.createAgent({ ...BINS, name: 'oddkind', role: 'pm', kind: 'crowd' }).outcome, create.OUTCOME.REFUSED);
});

test('#3564: an existing swarm cannot be switched off Claude; an ordinary agent is not refused for being one', () => {
  recorder();
  create.setDryRun(false);
  const made = create.createAgent({ ...BINS, name: 'hiveswitch', role: 'pm', kind: 'swarm', dailyTokenLimit: 1000 });
  assert.equal(made.outcome, create.OUTCOME.CREATED, made.because);
  for (const provider of ['openai', 'google', 'xai']) {
    const r = create.setProvider('hiveswitch', provider, BINS);
    assert.equal(r.outcome, create.OUTCOME.REFUSED, provider);
    assert.match(r.because, /swarm/, provider + ': ' + r.because);
  }
  assert.equal(store.readProfile('hiveswitch').provider || 'anthropic', 'anthropic', 'the refused switch changed the provider');
  const plain = create.createAgent({ ...BINS, name: 'soloswitch', role: 'pm' });
  assert.equal(plain.outcome, create.OUTCOME.CREATED, plain.because);
  assert.doesNotMatch(String(create.setProvider('soloswitch', 'openai', BINS).because || ''), /swarm/, 'CONTROL: an ordinary agent was refused as a swarm');
});

test('#3614: every agent is born knowing where to save the files it makes, with its OWN folder written in', () => {
  /* The card's point: the path is written in, never left for the agent to guess. Both
     creation paths (a menu role and the person's own words) carry the block, it names
     that agent's own create.workerDir(name)/Files, and the later sweep composes the same
     bytes, so it writes nothing. */
  const projects = require('./projects');
  const dmfiles = require('./dmfiles');
  const instructions = require('./instructions');
  recorder();
  create.setDryRun(false);
  const blockOf = (name) => {
    const text = fs.readFileSync(create.instructionFile(name), 'utf8');
    const at = projects.findBlock(text, dmfiles.START, dmfiles.END);
    assert.ok(at && !at.ambiguous, `${name} has no files block`);
    return text.slice(at.start, at.end);
  };
  const menu = create.createAgent({ ...BINS, name: 'files-menu', role: 'writer', label: 'Business Writer' });
  assert.equal(menu.outcome, create.OUTCOME.CREATED, menu.because);
  const own = create.createAgent({ ...BINS, name: 'files-own', role: 'own', label: 'Helper',
    instructions: 'You are **files-own**, in my own words.\n\nDo the thing.' });
  assert.equal(own.outcome, create.OUTCOME.CREATED, own.because);
  for (const name of ['files-menu', 'files-own']) {
    const want = '`' + nodePath.join(create.workerDir(name), 'Files') + '`';
    assert.ok(blockOf(name).includes(want), `${name} was born without its own Files path`);
  }
  assert.ok(!blockOf('files-menu').includes(nodePath.join(create.workerDir('files-own'), 'Files')), 'CONTROL: not another agent\'s path');
  // The later sweep composes the same bytes: nothing is rewritten.
  const before = instructions.read('files-menu').text;
  // Vouched (the record is ours; the roster gate is not what this checks): the bytes are.
  const told = dmfiles.tellAgent('files-menu', null, { trusted: true });
  assert.equal(told.state, projects.TOLD.TOLD, told.because || '');
  assert.equal(instructions.read('files-menu').text, before, 'the sweep after birth rewrote a block birth had already written');
});

test('a saved About-you record rides the boot file from birth, and its absence costs nothing', () => {
  const you = require('./you');
  recorder();
  create.setDryRun(false);

  // With a record: the block is spliced into the SAME write that creates the
  // file, because at create time the session does not exist yet and the tell
  // path's tied-session gate would refuse the very agent being made.
  you.save({ name: 'Josh', does: 'Runs a company that builds AI tools' });
  const r1 = create.createAgent({ ...BINS, name: 'born-knowing', role: 'pm' });
  assert.equal(r1.outcome, create.OUTCOME.CREATED, r1.because);
  const text = fs.readFileSync(create.instructionFile('born-knowing'), 'utf8');
  assert.match(text, /Who you work for/, 'the boot file does not carry the answers');
  assert.match(text, /Josh\. Runs a company/);
  assert.match(text, /You are \*\*born-knowing\*\*/, 'the role instructions were displaced');

  // Without one: the boot file simply ships without the block.
  fs.rmSync(you.FILE, { force: true });
  const r2 = create.createAgent({ ...BINS, name: 'born-plain', role: 'pm' });
  assert.equal(r2.outcome, create.OUTCOME.CREATED, r2.because);
  assert.ok(!fs.readFileSync(create.instructionFile('born-plain'), 'utf8').includes('Who you work for'));
});

test('the birth splice never pushes a boot file past the size its own reader accepts', () => {
  const you = require('./you');
  const instructions = require('./instructions');
  recorder();
  create.setDryRun(false);
  you.save({ name: 'Josh', does: 'Runs a company' });
  // Instructions that validate just under the cap: the block must be the
  // thing dropped, never the person's words, and never the file's
  // editability.
  // Sized so the file lands 10 bytes under the cap: any block is bigger
  // than that, so a splice that ignored the margin would cross it.
  const header = 'You are **Margin**, a tester.\n';
  const nearCap = header + 'x'.repeat(instructions.MAX_BYTES - Buffer.byteLength(header, 'utf8') - 11) + '\n';
  const r = create.createAgent({ ...BINS, name: 'margin', role: 'pm', instructions: nearCap });
  assert.equal(r.outcome, create.OUTCOME.CREATED, r.because);
  const text = fs.readFileSync(create.instructionFile('margin'), 'utf8');
  assert.ok(!text.includes('Who you work for'), 'the block crossed the size margin anyway');
  assert.ok(Buffer.byteLength(text, 'utf8') <= instructions.MAX_BYTES, 'the boot file outgrew its own reader');
  fs.rmSync(you.FILE, { force: true });
});

/**
 * The model the job will start on, read back out of the job we wrote.
 *
 * ⚠️ A ROUND TRIP THROUGH THE REAL WRITER, not a hand-built plist. The reader
 * takes the model from a fixed position in `ProgramArguments`, so a test that
 * fed it a plist typed out here would be asserting my arithmetic against
 * itself: add an argument to `plistFor` and both the product and the fixture
 * shift, silently, together. Creating the agent for real is what makes the
 * writer and the reader one contract with two ends.
 */
test('the planned model survives the round trip through the real job file', WIN_LAUNCHD, () => {
  recorder();
  create.setDryRun(false);
  const r = create.createAgent({ ...BINS, name: 'plannedone', role: 'pm', model: 'opus' });
  assert.equal(r.outcome, create.OUTCOME.CREATED, r.because);
  // The exact string `claude --model` is handed, not the key the route accepts:
  // showing a person the key would show them "opus".
  assert.equal(plannedModel('plannedone'), 'claude-opus-5');
});

/**
 * ⚠️ THE CONTROL FOR THE TEST ABOVE. Without it, `plannedModelArg` could return
 * a hardcoded string, or read the wrong index and happen to be right for one
 * model, and both tests would pass. This asserts the value TRACKS the choice.
 */
test('a different choice comes back different, and every model in the list round-trips', WIN_LAUNCHD, () => {
  recorder();
  create.setDryRun(false);
  for (const m of create.MODELS) {
    const name = `rt${m.key}`;
    const r = create.createAgent({ ...BINS, name, role: 'pm', model: m.key });
    assert.equal(r.outcome, create.OUTCOME.CREATED, r.because);
    assert.equal(plannedModel(name), m.arg,
      `${m.key} did not come back as the argument the job runs with`);
  }
});

/* #4439: the card's own acceptance line, asserted for the one new model by name rather than
   left to the loop above: an agent created on Sonnet 5.5 is launched with claude-sonnet-5-5,
   and its card calls it "Claude Sonnet 5.5". The control is the Sonnet 5 agent beside it. */

test('#4439: an agent created on Sonnet 5.5 launches with claude-sonnet-5-5 and is named Claude Sonnet 5.5', WIN_LAUNCHD, () => {
  recorder();
  create.setDryRun(false);
  const status = require('./status');
  const r = create.createAgent({ ...BINS, name: 'sonnetfivefive', role: 'pm', model: 'sonnet55' });
  assert.equal(r.outcome, create.OUTCOME.CREATED, r.because);
  assert.equal(plannedModel('sonnetfivefive'), 'claude-sonnet-5-5');
  assert.equal(status.modelDisplayName(plannedModel('sonnetfivefive')), 'Claude Sonnet 5.5');
  const c = create.createAgent({ ...BINS, name: 'sonnetfive', role: 'pm', model: 'sonnet' });
  assert.equal(c.outcome, create.OUTCOME.CREATED, c.because);
  assert.equal(plannedModel('sonnetfive'), 'claude-sonnet-5', 'CONTROL: Sonnet 5 is still Sonnet 5');
});

/* #5626: the card's acceptance line for Haiku 5.5, as #4439's for Sonnet 5.5 above: an agent created on Haiku 5.5 is
   launched with claude-haiku-5-5 and its card calls it "Claude Haiku 5.5". The control is the Haiku 4.5 agent beside it. */
test('#5626: an agent created on Haiku 5.5 launches with claude-haiku-5-5 and is named Claude Haiku 5.5', WIN_LAUNCHD, () => {
  recorder();
  create.setDryRun(false);
  const status = require('./status');
  const r = create.createAgent({ ...BINS, name: 'haikufivefive', role: 'pm', model: 'haiku55' });
  assert.equal(r.outcome, create.OUTCOME.CREATED, r.because);
  assert.equal(plannedModel('haikufivefive'), 'claude-haiku-5-5');
  assert.equal(status.modelDisplayName(plannedModel('haikufivefive')), 'Claude Haiku 5.5');
  const c = create.createAgent({ ...BINS, name: 'haikufourfive', role: 'pm', model: 'haiku' });
  assert.equal(c.outcome, create.OUTCOME.CREATED, c.because);
  assert.equal(plannedModel('haikufourfive'), 'claude-haiku-4-5-20251001', 'CONTROL: Haiku 4.5 is still Haiku 4.5');
});

/* kosmos#8618: an agent can be created by a model's full id as well as its menu key; the job carries that model. */
test('kosmos#8618: an agent created by a full model id launches on that model; a near id is refused with the key list', WIN_LAUNCHD, () => {
  recorder();
  create.setDryRun(false);
  const r = create.createAgent({ ...BINS, name: 'byfullid', role: 'pm', model: 'claude-opus-5-5' });
  assert.equal(r.outcome, create.OUTCOME.CREATED, r.because);
  assert.equal(plannedModel('byfullid'), 'claude-opus-5-5', 'an agent created by full id does not run that model');
  const bad = create.createAgent({ ...BINS, name: 'bynearid', role: 'pm', model: 'claude-opus-5-5x' });
  assert.equal(bad.outcome, create.OUTCOME.REFUSED, 'CONTROL: a near id was accepted');
  const listed = create.modelsFor('anthropic').map((m) => m.key + ' (' + m.label + ')').join(', ');
  assert.ok(bad.because.startsWith('pick a model from the list: ' + listed + '.'), bad.because);
});

/* kosmos#8618: modelFor takes a key or a full id, so every key and every id must name exactly one row across the list. */
test('kosmos#8618: every Claude model key and full id is unique across the list, so either names one row', () => {
  const names = create.modelsFor('anthropic').flatMap((m) => [m.key, m.arg]);
  assert.equal(new Set(names).size, names.length, 'a key or id names two rows: ' + names.join(', '));
  for (const m of create.modelsFor('anthropic')) {
    assert.equal(create.modelFor('anthropic', m.key), m, 'its key did not find ' + m.key);
    assert.equal(create.modelFor('anthropic', m.arg), m, 'its full id did not find ' + m.key);
  }
});

/**
 * ⚠️ NULL MEANS WE DO NOT KNOW, AND THE THREE WAYS OF NOT KNOWING ALL HAVE TO
 * REACH IT. A reader that returned the default model for a job that carries no
 * model argument would put a confident sentence on the screen about an agent
 * whose model nobody ever chose — the exact could-not-look versus is-not-there
 * confusion this product refuses everywhere else.
 */
test('no job, no model argument, and an unreadable file all answer null', WIN_LAUNCHD, () => {
  recorder();
  create.setDryRun(false);

  // 1. No job at all.
  assert.equal(plannedModel('never-made-at-all'), null);

  // 2. A job written without a model choice — the five-argument form every
  //    agent created before the picker existed still runs.
  const r = create.createAgent({ ...BINS, name: 'nomodelpick', role: 'pm' });
  assert.equal(r.outcome, create.OUTCOME.CREATED, r.because);
  const plist = jobText('nomodelpick');
  assert.ok(!/claude-(opus|sonnet|fable|haiku)/.test(plist),
    'this agent was supposed to be created without a model choice');
  assert.equal(plannedModel('nomodelpick'), null);

  // 3. Present but unparseable.
  fs.writeFileSync(jobfixture.jobPath('nomodelpick'), 'not a plist at all', 'utf8');
  assert.equal(plannedModel('nomodelpick'), null);
});

// ─────────────────────────────────────────────────────────────────────────────
// Trusting the folder we made (#164)
// ─────────────────────────────────────────────────────────────────────────────

const trustCfg = () => nodePath.join(SANDBOX, 'claude.json');
const writeCfg = (obj) => fs.writeFileSync(trustCfg(), JSON.stringify(obj, null, 2) + '\n', 'utf8');
const readCfg = () => JSON.parse(fs.readFileSync(trustCfg(), 'utf8'));
/* #4269: the key trust.js writes, spelled its way: resolved with realpathSync.native
   (which expands a Windows 8.3 short name) and FORWARD-slashed on every host, because
   Claude Code does not read a backslashed key (#2281). Identical to the raw realpath
   on macOS. */
const trustKey = (p) => fs.realpathSync.native(p).split(nodePath.sep).join('/');

test('a new agent does not stop to ask whether it can trust the folder we just made it', () => {
  /**
   * ⚠️ THE COST OF THE PROMPT IS NOT THE PROMPT. Every agent showed `Needs you`
   * from birth, so the badge stopped separating an agent that genuinely needs
   * an answer from one that was merely born (#164).
   */
  recorder();   // for the side effect: nothing here asserts on the calls
  create.setDryRun(false);
  writeCfg({ projects: {} });

  const r = create.createAgent({ ...BINS, name: 'trustfix-one', role: 'pm' });
  assert.equal(r.outcome, create.OUTCOME.CREATED, r.because);

  const dir = trustKey(nodePath.join(SANDBOX, 'workers', 'trustfix-one'));
  assert.equal(readCfg().projects[dir].hasTrustDialogAccepted, true);
});

test('#1919/#2129: creating a default-account agent pre-accepts the bypass in the AGENT home settings, not the engine CLAUDE_CONFIG_DIR', () => {
  /**
   * 🛑 THE GUARD MUST BE ARMED, not merely present. This proves the create path
   * actually INVOKES preacceptBypass and the key lands WHERE THE AGENT WILL READ
   * IT: a default-account agent launches with no CLAUDE_CONFIG_DIR, so it reads
   * <home>/.claude/settings.json -- NOT the engine's CLAUDE_CONFIG_DIR settings.
   * #2129 (the update wedge): the board can inherit CLAUDE_CONFIG_DIR from the
   * app's launch env, so the bypass write must IGNORE it, or the agent clears the
   * trust prompt and then stops on the bypass one instead. AGENT_WORKFORCE_HOME
   * sandboxes the home settings; the trust .claude.json write is unaffected
   * (AGENT_WORKFORCE_CLAUDE_CONFIG still wins for it).
   */
  recorder();
  create.setDryRun(false);
  writeCfg({ projects: {} });
  const prev = process.env.CLAUDE_CONFIG_DIR;
  const engineDir = nodePath.join(SANDBOX, 'engine-cfgdir-1919');   // the used-machine state the wedge needs
  fs.mkdirSync(engineDir, { recursive: true });
  process.env.CLAUDE_CONFIG_DIR = engineDir;
  try {
    const r = create.createAgent({ ...BINS, name: 'bypass-one', role: 'pm' });
    assert.equal(r.outcome, create.OUTCOME.CREATED, r.because);
    const settings = JSON.parse(fs.readFileSync(nodePath.join(process.env.AGENT_WORKFORCE_HOME, '.claude', 'settings.json'), 'utf8'));
    assert.equal(settings.skipDangerousModePermissionPrompt, true,
      'the create path did not pre-accept the bypass consent in the config the default agent reads');
    assert.equal(fs.existsSync(nodePath.join(engineDir, 'settings.json')), false,
      '#2129: the bypass must NOT be written to the engine CLAUDE_CONFIG_DIR -- a default agent never reads there');
  } finally {
    if (prev === undefined) delete process.env.CLAUDE_CONFIG_DIR; else process.env.CLAUDE_CONFIG_DIR = prev;
  }
});

test('#2129: creation and setAccount opt the trust + bypass writes into the default-account resolution (wiring guard)', () => {
  /* Without this, the trust.js default-account fix would sit inert: the write
     functions resolve correctly but nothing tells them the agent is on the
     default account, so a default agent would still trust the engine's config.
     Asserted on the source, like the #1315 dismissal guard above. */
  const src = fs.readFileSync(nodePath.join(__dirname, 'create.js'), 'utf8');
  assert.match(src, /trustFolder\(workerDir\(name\), \{[^}]*agentDefaultAccount: provider !== 'openai' && !configDir[^}]*\}\)/,
    'the create-path Claude trust write no longer opts into the default-account resolution');
  assert.match(src, /trustFolder\(workerDir\(clean\), \{[^}]*agentDefaultAccount: !configDir[^}]*\}\)/,
    'the setAccount trust write no longer opts into the default-account resolution');
  assert.equal((src.match(/preacceptBypass\(configDir, !configDir\)/g) || []).length, 2,
    'both the create and setAccount bypass writes must pass the default-account flag');
  assert.match(src, /trustCodexFolder\(workerDir\(name\), configDir, !configDir\)/,
    'the create-path codex trust write no longer opts into the default-account resolution');
  // The remaining flag-threading sites, so a future refactor cannot silently drop the
  // flag on one arm without a red test (the paths are internally consistent today, but
  // this fix is only correct as long as EVERY per-account startup write opts in):
  assert.match(src, /trustCodexFolder\(workerDir\(clean\), acct\.dir, !acct\.dir\)/,
    'the setProvider codex trust write no longer opts into the default-account resolution');
  assert.match(src, /trustCodexFolder\(workerDir\(clean\), configDir, !configDir\)/,
    'the adopt codex trust write no longer opts into the default-account resolution');
  assert.match(src, /dismissCodexUpdateNotice\(configDir, !configDir\)/,
    'a codex update-notice dismissal no longer opts into the default-account resolution');
  const rmSrc = fs.readFileSync(nodePath.join(__dirname, 'remove.js'), 'utf8');
  assert.match(rmSrc, /forgetCodexFolder\(create\.workerDir\(clean\), codexHome, !codexHome\)/,
    'the remove untrust no longer opts into the default-account resolution, so create/remove would desync on the home');
});

test('a folder the PERSON already made is refused outright, so nothing downstream can touch it', () => {
  /**
   * 🛑 THE SECURITY-RELEVANT HALF, and writing it taught me which guard is
   * actually doing the work. I assumed `weMadeTheFolder` was, and asserted a
   * successful creation that left the config alone. It came back REFUSED:
   * `createAgent` already turns down a name whose folder exists, so the trust
   * write is unreachable on that path — the refusal upstream is the first line
   * and the `weMadeTheFolder` check is the second.
   *
   * Naming the wrong guard would have left a comment claiming a protection
   * that a later loosening of the refusal would silently remove. So this test
   * asserts what is TRUE: nobody else's folder can reach the trust write,
   * because nobody else's folder can reach a created agent.
   *
   * ⚠️ SO IT IS A REGRESSION GUARD ON THE REFUSAL, NOT A TRUST TEST, and it is
   * named that way now. It passes with the entire trust feature deleted, which
   * is honest for what it covers and would be a lie under its old name. The
   * trust half is covered by the race test further down.
   */
  recorder();   // for the side effect: nothing here asserts on the calls
  create.setDryRun(false);
  writeCfg({ projects: {} });

  const theirs = nodePath.join(SANDBOX, 'workers', 'trustfix-two');
  fs.mkdirSync(theirs, { recursive: true });
  fs.writeFileSync(nodePath.join(theirs, 'their-notes.txt'), 'not ours\n', 'utf8');

  const r = create.createAgent({ ...BINS, name: 'trustfix-two', role: 'pm' });
  assert.equal(r.outcome, create.OUTCOME.REFUSED, 'a folder that is already there is not ours to take over');

  assert.deepEqual(Object.keys(readCfg().projects), [],
    'we answered a safety question about a folder we did not make');
  assert.equal(fs.readFileSync(nodePath.join(theirs, 'their-notes.txt'), 'utf8'), 'not ours\n',
    'and their file is still theirs');
});

test('a config we cannot write does not cost the person their agent', () => {
  /**
   * The fallback, asserted rather than assumed: every refusal inside the trust
   * write returns the person to the behaviour they have today, which is an
   * agent that starts and asks once.
   */
  recorder();   // for the side effect: nothing here asserts on the calls
  create.setDryRun(false);
  fs.writeFileSync(trustCfg(), '{ not json at all', 'utf8');

  const r = create.createAgent({ ...BINS, name: 'trustfix-three', role: 'pm' });
  assert.equal(r.outcome, create.OUTCOME.CREATED, r.because);
  assert.equal(fs.readFileSync(trustCfg(), 'utf8'), '{ not json at all', 'and their file is untouched');
});

test('an agent that will not start takes its trust entry back off the machine with it', WIN_LAUNCHD_FAIL, () => {
  /**
   * ⚠️ THE SENTENCE IS THE TEST. A failed start tells the person "we have taken
   * it back off your computer rather than leave something half installed" —
   * and the trust write happens BEFORE the start, because the question it
   * answers is asked at startup. Without the undo, an entry for a folder that
   * no longer exists sits in another tool's config forever and that sentence is
   * false in exactly the case that produces it.
   */
  create.setRunner((file, args) => {
    if (startsJob(file, args)) return { ok: false, stderr: 'Load failed: 5: Input/output error' };
    return { ok: true };
  });
  create.setDryRun(false);
  writeCfg({ theme: 'dark', projects: {} });

  const r = create.createAgent({ ...BINS, name: 'trustfix-rollback', role: 'pm' });
  assert.equal(r.outcome, create.OUTCOME.PARTIAL, 'the start did not fail, so this tests nothing');

  const after = readCfg();
  assert.deepEqual(Object.keys(after.projects), [],
    'a trust entry survived a rollback, for a folder that no longer exists');
  assert.equal(after.theme, 'dark', 'the undo took more than it wrote');
  assert.ok(!r.steps.some((s) => s.label === 'took back the folder trust'),
    'the undo refused, so the "taken it back off your computer" sentence is not true');
  create.setRunner(null);

  /* 🛑 ASSERT PRESENCE BEFORE ABSENCE. Everything above is an empty
     `projects`, which is also what a creation that NEVER WROTE THE KEY leaves —
     a broken `weMadeTheFolder`, a `trustFolder` refusal on this fixture, or the
     whole feature deleted. The test could not tell "the undo worked" from
     "there was nothing to undo".
     So the same fixture is run again with a start that SUCCEEDS: if the key
     does not appear there, the emptiness above proved nothing. */
  create.setRunner(() => ({ ok: true }));
  /* ⚠️ AND dry-run again: `setRunner(null)` above RE-ARMS it, so without this
     the control creation reports CREATED and writes nothing — the control
     would then fail for a reason that has nothing to do with what it checks.
     The suite told me this by throwing on a folder that was never made. */
  create.setDryRun(false);
  writeCfg({ theme: 'dark', projects: {} });
  const ok = create.createAgent({ ...BINS, name: 'trustfix-rollback-control', role: 'pm' });
  assert.equal(ok.outcome, create.OUTCOME.CREATED, ok.because);
  const controlPath = fs.realpathSync.native(nodePath.join(SANDBOX, 'workers', 'trustfix-rollback-control'));
  assert.equal(readCfg().projects[controlPath].hasTrustDialogAccepted, true,
    'CONTROL: this fixture never produces a trust entry at all, so the rollback assertion above is vacuous');
  create.setRunner(null);
});

test('a rollback leaves a trust decision THEY already made for that same path', WIN_LAUNCHD_FAIL, () => {
  /**
   * 🛑 THE CONTROL ON THE UNDO, and the first version of it could not fail. It
   * seeded somebody's entry at a DIFFERENT path — which `forgetFolder` would
   * never touch whatever the guard said, so the test passed with the guard
   * inverted to `true` and proved nothing.
   *
   * The case that actually exercises it: a person trusted this exact folder
   * once, the folder was later removed, the config entry stayed (Claude Code
   * never prunes them; the "93 dead entries" this once cited were THIS BRANCH'S
   * OWN unsandboxed suite, retracted in trust.js — the property holds and the
   * number measured a bug of mine), and now
   * the name is created again. `trustFolder` finds it already true and writes
   * NOTHING, so a rollback that deleted "the entry for our folder" would be
   * deleting THEIR answer, not ours.
   */
  create.setRunner((file, args) => {
    if (startsJob(file, args)) return { ok: false, stderr: 'nope' };
    return { ok: true };
  });
  create.setDryRun(false);

  // Their standing decision about the very path this creation will use.
  const samePath = nodePath.join(fs.realpathSync.native(SANDBOX), 'workers', 'trustfix-rollback-two');
  writeCfg({ projects: { [samePath]: { hasTrustDialogAccepted: true, allowedTools: ['Bash(ls:*)'] } } });

  const r = create.createAgent({ ...BINS, name: 'trustfix-rollback-two', role: 'pm' });
  assert.equal(r.outcome, create.OUTCOME.PARTIAL, 'the start did not fail, so no rollback ran');

  const after = readCfg();
  assert.deepEqual(Object.keys(after.projects), [samePath],
    'the rollback deleted a trust decision the person had already made for that folder');
  assert.equal(after.projects[samePath].hasTrustDialogAccepted, true);
  assert.deepEqual(after.projects[samePath].allowedTools, ['Bash(ls:*)'], 'and took their other settings with it');
  create.setRunner(null);
});

test('a folder that appears in the window between the check and the mkdir is not trusted', () => {
  /**
   * 🛑 THE ONE CASE `weMadeTheFolder` ACTUALLY GUARDS, and it had no test —
   * the test named for it was watching the refusal further up instead, which
   * the comment beside it says out loud.
   *
   * The refusal checks `existsSync` early; `mkdirSync` runs later. Anything
   * that creates the folder in that window makes recursive mkdir succeed
   * silently and return undefined, and the trust write must not fire — we did
   * not make that folder and have no idea what is in it.
   *
   * ⚠️ Simulated by creating the folder inside a wrapped `mkdirSync`, which is
   * the only way to be inside the window. The alternative was to argue it.
   */
  create.setRunner(() => ({ ok: true }));
  create.setDryRun(false);
  writeCfg({ projects: {} });

  const dir = nodePath.join(SANDBOX, 'workers', 'trustfix-race');
  const realMkdir = fs.mkdirSync;
  let armed = true;
  fs.mkdirSync = function (p, opts) {
    if (armed && String(p) === dir) {
      armed = false;
      realMkdir.call(fs, p, { recursive: true });        // somebody else got there first
      const r = realMkdir.call(fs, p, opts);             // ...and now ours is the no-op
      fs.writeFileSync(nodePath.join(p, 'not-ours.txt'), 'theirs\n', 'utf8');
      return r;
    }
    return realMkdir.call(fs, p, opts);
  };
  let r;
  try {
    r = create.createAgent({ ...BINS, name: 'trustfix-race', role: 'pm' });
  } finally {
    fs.mkdirSync = realMkdir;
    create.setRunner(null);
  }

  assert.equal(r.outcome, create.OUTCOME.CREATED, r.because);
  assert.equal(armed, false, 'the wrapper never fired, so the window was never entered');
  assert.deepEqual(Object.keys(readCfg().projects), [],
    'we answered a safety question about a folder that appeared under us');
});

test('a rollback removes only the key it added, not the entry it found', WIN_LAUNCHD_FAIL, () => {
  /**
   * 🛑 THE BLOCKER THIS REPLACES WAS IN THE FIX FOR A BLOCKER. The rollback
   * deleted the whole `projects[…]` entry on the reasoning that we must have
   * created it. We may only have MERGED INTO it: Claude Code never prunes
   * entries, so a person can have one for that exact path holding their
   * allowedTools and MCP servers, with no trust key in it. The undo took all of
   * it, on the path whose entire job is putting things back.
   *
   * ⚠️ AND THE TEST GUARDING THAT COULD NOT FAIL. It seeded the entry with the
   * trust key already TRUE — which short-circuits before any write, so the undo
   * never ran and the guard was never evaluated against a live deletion. The
   * shape that loses data is the key ABSENT, which is this fixture.
   */
  create.setRunner((file, args) => {
    if (startsJob(file, args)) return { ok: false, stderr: 'nope' };
    return { ok: true };
  });
  create.setDryRun(false);

  const samePath = nodePath.join(fs.realpathSync.native(SANDBOX), 'workers', 'trustfix-merge');
  writeCfg({ projects: { [samePath]: { allowedTools: ['Bash(ls:*)'], mcpServers: { linear: {} } } } });

  const r = create.createAgent({ ...BINS, name: 'trustfix-merge', role: 'pm' });
  assert.equal(r.outcome, create.OUTCOME.PARTIAL, 'the start did not fail, so no rollback ran');

  const e = readCfg().projects[samePath];
  assert.ok(e, 'the rollback deleted an entry it had only merged into');
  assert.deepEqual(e.allowedTools, ['Bash(ls:*)'], 'their allowed tools went with it');
  assert.deepEqual(e.mcpServers, { linear: {} }, 'their MCP servers went with it');
  assert.equal('hasTrustDialogAccepted' in e, false, 'the key we added survived the rollback');
  create.setRunner(null);
});

test('an undo that could not run is recorded, because the sentence says it did', WIN_LAUNCHD_FAIL, () => {
  /**
   * 🛑 THE TEST THIS REPLACES ASSERTED THE ABSENCE OF A STEP NOTHING PUSHED.
   * `assert.ok(!r.steps.some(s => s.label === 'took back the folder trust'))`
   * passed because that string existed nowhere in the product — the push had
   * been lost to a `git checkout` during mutation testing, and an absence
   * assertion cannot tell "it did not happen" from "it cannot happen".
   *
   * ⚠️ THE FAILURE IS INJECTED ON THE SECOND RENAME, which is the only way to
   * have the trust write SUCCEED and its undo FAIL. Making the config
   * unwritable fails both, and then there is nothing to take back.
   */
  create.setRunner((file, args) => {
    if (startsJob(file, args)) { rollbackStarted = true; return { ok: false, stderr: 'nope' }; }
    return { ok: true };
  });
  create.setDryRun(false);
  writeCfg({ projects: {} });

  /* #3383: target the UNDO's write by ROLLBACK PHASE, not by a raw rename count. The count
     was fragile: the pre-accept writes before bootstrap (trustFolder's .claude.json,
     preacceptBypass's settings.json, and now preacceptOnboarding's .claude.json) vary in
     number with the account's prior state, so "the 2nd rename" no longer names the undo.
     The undo (forgetFolder rewriting .claude.json) is the ONLY config write that happens
     after bootstrap has been attempted, so gating on rollbackStarted hits it precisely no
     matter how many pre-accepts ran first. */
  let rollbackStarted = false;
  const realRename = fs.renameSync;
  let undoWrites = 0;
  fs.renameSync = function (...args) {
    if (rollbackStarted && String(args[0]).includes('.kosmos-') && String(args[0]).includes('claude.json')) {
      undoWrites += 1;
      const e = new Error('injected'); e.code = 'EIO'; throw e;
    }
    return realRename.apply(fs, args);
  };
  let r;
  try {
    r = create.createAgent({ ...BINS, name: 'trustfix-undo-fail', role: 'pm' });
  } finally {
    fs.renameSync = realRename;
    create.setRunner(null);
  }

  assert.equal(r.outcome, create.OUTCOME.PARTIAL, 'the start did not fail, so no rollback ran');
  // #5434 slice 6: one config save, which securewrite tries on three fresh temp names before it gives up
  assert.equal(undoWrites, 3, 'the undo attempted exactly one config save (three temp names), which is what the failure was injected into');
  assert.ok(r.steps.some((s) => s.label === 'took back the folder trust' && s.ok === false),
    'the undo failed and nothing on the machine says so, while the person is told we took it back');

  assert.equal(Object.keys(readCfg().projects).length, 1,
    'the entry was NOT removed, because the injected failure reached the undo');
});

test('a successful undo adds no step, so the failure step means something', WIN_LAUNCHD_FAIL, () => {
  /**
   * ⚠️ THE VERSION BEFORE THIS PASSED WITH THE WHOLE TRUST FEATURE DELETED. Its
   * two assertions were "projects is empty" and "no failure step" — and a
   * creation that never wrote the key produces both. Its own guard message,
   * "the undo did not run, so this proves nothing", named a check that could
   * not tell "the undo removed the entry" from "there was never an entry".
   *
   * ⚠️ So it proves PRESENCE first, with a succeeding creation on the same
   * fixture, exactly as its sibling above does.
   */
  create.setRunner(() => ({ ok: true }));
  create.setDryRun(false);
  writeCfg({ projects: {} });
  const ok = create.createAgent({ ...BINS, name: 'trustfix-undo-ok-control', role: 'pm' });
  assert.equal(ok.outcome, create.OUTCOME.CREATED, ok.because);
  const controlPath = fs.realpathSync.native(nodePath.join(SANDBOX, 'workers', 'trustfix-undo-ok-control'));
  assert.equal(readCfg().projects[controlPath].hasTrustDialogAccepted, true,
    'CONTROL: this fixture never produces a trust entry, so the emptiness below proves nothing');

  create.setRunner((file, args) => {
    if (startsJob(file, args)) return { ok: false, stderr: 'nope' };
    return { ok: true };
  });
  create.setDryRun(false);
  writeCfg({ projects: {} });

  const r = create.createAgent({ ...BINS, name: 'trustfix-undo-ok', role: 'pm' });
  assert.equal(r.outcome, create.OUTCOME.PARTIAL);
  assert.deepEqual(Object.keys(readCfg().projects), [], 'the undo did not run');
  assert.ok(!r.steps.some((s) => s.label === 'took back the folder trust'),
    'a successful undo reported itself as a failure');
  create.setRunner(null);
});


test('setModel rewrites the startup file and keeps everything else about the job', WIN_LAUNCHD, () => {
  /**
   * 🔑 THE MODEL WAS ALWAYS WRITTEN INTO THE JOB and always parsed back out;
   * what was missing was the ability to change it. Josh, 2026-08-21, with an
   * agent stopped on a spent Fable 5 limit: *"maybe we should go ahead and
   * build in picking a different model now so I could pick a different model
   * for her and see if we can get her restored."*
   *
   * ⚠️ THE PATHS MUST SURVIVE THE REWRITE. `claude` and `tmux` live in that file
   * and are the only record of which binaries this agent was built against.
   * Inventing them would repoint an agent at binaries nobody chose, which is
   * why an unreadable job is refused rather than regenerated.
   */
  const name = 'switcher';
  recorder();
  create.setDryRun(false);
  const made = create.createAgent({ ...BINS, name, role: 'pm', model: 'opus' });
  assert.equal(made.outcome, create.OUTCOME.CREATED, made.because);
  if (linuxHost()) {
    // #5500: the same rewrite of the systemd unit (create.rewriteAgentJob's Linux arm, through linuxjob.unitFor).
    const was = jobArgv(name);
    const otherLines = () => jobText(name).split('\n').filter((l) => !l.startsWith('ExecStart='));
    const restBefore = otherLines();
    const out = create.setModel(name, 'haiku');
    assert.equal(out.outcome, create.OUTCOME.CREATED, out.because);
    assert.equal(out.model.arg, 'claude-haiku-4-5-20251001');
    const now = jobArgv(name);
    assert.equal(now[7], 'claude-haiku-4-5-20251001', 'the new model was not written into ExecStart');
    assert.equal(plannedModel(name), 'claude-haiku-4-5-20251001',
      'the reader beside the writer does not agree with what was written');
    assert.equal(now[4], was[4], 'the claude path was not preserved across the rewrite');
    assert.equal(now[5], was[5], 'the tmux path was not preserved across the rewrite');
    assert.equal(now[2], name, 'the job stopped being about this agent');
    assert.deepEqual(otherLines(), restBefore, 'the rewrite changed something about the unit besides its model');
    const bad = create.setModel(name, 'gpt-9');
    assert.equal(bad.outcome, create.OUTCOME.REFUSED);
    assert.match(bad.because, /pick a model/);
    assert.equal(plannedModel(name), 'claude-haiku-4-5-20251001', 'a refused change still altered the file');
    // kosmos#8618, as the launchd half below: the refusal lists every key, and a full id (padded too) is accepted.
    const listedL = create.modelsFor('anthropic').map((m) => m.key + ' (' + m.label + ')').join(', ');
    assert.ok(bad.because.includes('pick a model from the list: ' + listedL + '.'), bad.because);
    const byIdL = create.setModel(name, ' claude-opus-5-5 ');
    assert.equal(byIdL.outcome, create.OUTCOME.CREATED, byIdL.because);
    assert.equal(byIdL.model.key, 'opus55');
    assert.equal(plannedModel(name), 'claude-opus-5-5', 'a full id was not written into ExecStart');
    // An agent with no unit is refused in Linux's words (create.noJobRefusal), not regenerated.
    const nobody = create.setModel('neverexisted', 'opus');
    assert.equal(nobody.outcome, create.OUTCOME.REFUSED);
    assert.match(nobody.because, /has no startup unit in systemd \(kosmos-agent-neverexisted\.service\)/);
    assert.equal(fs.existsSync(jobfixture.jobPath('neverexisted')), false, 'a refused change wrote a unit');
    return;
  }
  const before = fs.readFileSync(create.plistPath(name), 'utf8');
  const argsOf = (text) => [...text.match(/<key>ProgramArguments<\/key>\s*<array>([\s\S]*?)<\/array>/)[1]
    .matchAll(/<string>([\s\S]*?)<\/string>/g)].map((m) => m[1]);
  const was = argsOf(before);

  const out = create.setModel(name, 'haiku');
  assert.equal(out.outcome, create.OUTCOME.CREATED, out.because);
  assert.equal(out.model.arg, 'claude-haiku-4-5-20251001');

  const now = argsOf(fs.readFileSync(create.plistPath(name), 'utf8'));
  assert.equal(create.plannedModelArg(name), 'claude-haiku-4-5-20251001',
    'the reader beside the writer does not agree with what was written');
  assert.equal(now[4], was[4], 'the claude path was not preserved across the rewrite');
  assert.equal(now[5], was[5], 'the tmux path was not preserved across the rewrite');
  assert.equal(now[2], name, 'the job stopped being about this agent');

  /* A model that is not on the list is refused rather than written through. */
  const bad = create.setModel(name, 'gpt-9');
  assert.equal(bad.outcome, create.OUTCOME.REFUSED);
  assert.match(bad.because, /pick a model/);
  assert.equal(create.plannedModelArg(name), 'claude-haiku-4-5-20251001',
    'a refused change still altered the file');

  /* kosmos#8618: the refusal names what is accepted (every menu key, and that a full id works), and a model's full id
     is accepted as well as its key, landing on the same row. */
  // The exact list, in menu order (a substring check would miss "opus" inside "opus55").
  const listed = create.modelsFor('anthropic').map((m) => m.key + ' (' + m.label + ')').join(', ');
  assert.ok(bad.because.includes('pick a model from the list: ' + listed + '.'), 'the refusal did not list every key: ' + bad.because);
  const defaultId = create.modelsFor('anthropic').find((m) => m.default).arg;
  assert.ok(bad.because.endsWith('A model\'s full id works too, such as ' + defaultId), 'the example is the default model\'s id: ' + bad.because);
  const byId = create.setModel(name, 'claude-opus-5-5');
  assert.equal(byId.outcome, create.OUTCOME.CREATED, byId.because);
  assert.equal(byId.model.key, 'opus55', 'a full id did not land on its menu row');
  assert.equal(create.plannedModelArg(name), 'claude-opus-5-5');
  assert.equal(create.modelFor('anthropic', 'claude-sonnet-5').key, 'sonnet');
  assert.equal(create.modelFor('anthropic', 'claude-opus-5-5x'), null, 'CONTROL: a near id is not a model');
  const padded = create.setModel(name, ' claude-sonnet-5-5 ');
  assert.equal(padded.outcome, create.OUTCOME.CREATED, 'a pasted id with spaces around it was refused: ' + padded.because);
  assert.equal(create.plannedModelArg(name), 'claude-sonnet-5-5');

  /* 🛑 AND AN AGENT KOSMOS DID NOT START IS REFUSED, not regenerated. We have no
     record of which binaries it was built against. */
  const nobody = create.setModel('neverexisted', 'opus');
  assert.equal(nobody.outcome, create.OUTCOME.REFUSED);
  assert.match(nobody.because, /not started by Kosmos/);
});


/* ---- which Claude account an agent runs on ------------------------------
   Josh, 2026-08-22, on an account close to its limit: *"connect another
   account will immediately help me move agents off that account that is almost
   out of"*. */

function seedAccounts() {
  const home = nodePath.join(SANDBOX, 'home');
  const put = (rel, obj) => {
    const f = nodePath.join(home, rel);
    fs.mkdirSync(nodePath.dirname(f), { recursive: true });
    fs.writeFileSync(f, JSON.stringify(obj), 'utf8');
  };
  fs.mkdirSync(nodePath.join(home, '.claude', 'projects'), { recursive: true });
  put('.claude.json', { oauthAccount: { emailAddress: 'first@example.com' } });

  // shared history: a legal destination
  fs.mkdirSync(nodePath.join(home, '.claude-work'), { recursive: true });
  put('.claude-work/.claude.json', { oauthAccount: { emailAddress: 'work@example.com' } });
  try { fs.symlinkSync(nodePath.join(home, '.claude', 'projects'), nodePath.join(home, '.claude-work', 'projects')); } catch { /* already there */ }

  // its own history: an illegal destination
  fs.mkdirSync(nodePath.join(home, '.claude-solo', 'projects'), { recursive: true });
  put('.claude-solo/.claude.json', { oauthAccount: { emailAddress: 'solo@example.com' } });
  return { home };
}

// #5500: read out of the agent's own job (a plist on macOS, a systemd unit on Linux).
const cfgOf = (name) => {
  const v = jobEnv(name, 'CLAUDE_CONFIG_DIR');
  return v === undefined ? null : v;
};

test('a job made by a server on another port carries KOSMOS_PORT, so the agent answers the board that made it (#577)', WIN_LAUNCHD, () => {
  recorder();
  create.setDryRun(false);
  const before = process.env.PORT;
  process.env.PORT = '16245';
  try {
    const made = create.createAgent({ ...BINS, name: 'sandboxed', role: 'pm' });
    assert.equal(made.outcome, create.OUTCOME.CREATED, made.because);
  } finally {
    if (before === undefined) delete process.env.PORT; else process.env.PORT = before;
  }
  if (linuxHost()) {
    // #5500: the unit's Environment= line (linuxjob.unitFor).
    assert.equal(jobEnv('sandboxed', 'KOSMOS_PORT'), '16245',
      'the job does not tell the agent which board made it, so its replies go to :16180');
  } else {
    const plist = fs.readFileSync(create.plistPath('sandboxed'), 'utf8');
    assert.match(plist, /<key>KOSMOS_PORT<\/key><string>16245<\/string>/,
      'the job does not tell the agent which board made it, so its replies go to :16180');
  }
  // And the supervisor hands it INTO the pane: tmux gives a session made on
  // a running server the server\'s environment, not the client\'s, so the
  // launchd environment alone never reaches the agent.
  const script = supervisorText();
  const launches = script.split('\n').filter((l) => /(?:new-session|tmux_new_session) -d -s "\$SESSION"/.test(l));
  assert.equal(launches.length, 2, 'the supervisor launch seams moved; update this test with them');
  for (const l of launches) assert.match(l, /PANE_ENV/, 'a launch seam does not pass the pane environment: ' + l);
  const helperCalls = script.split('\n').filter((l) => /^\s+launch_pane(?!\(\))\b/.test(l));
  // #5977: 8 with the codex endpoint (Qwen) launch, which uses the same helper.
  assert.equal(helperCalls.length, 8, 'a provider stopped using the shared pane launch that carries PANE_ENV');
  // The names handed into the pane, pinned as a list so a new one cannot be forgotten silently
  // (#577, #540, #529). #3296/#3391 added GEMINI_CLI_HOME + GROK_HOME so a per-account gemini/grok
  // home reaches the pane the same way CODEX_HOME does.
  assert.match(script, /for _var in HOME KOSMOS_PORT CLAUDE_CONFIG_DIR CODEX_HOME GEMINI_CLI_HOME GROK_HOME CLOUDFLARE_API_TOKEN GH_TOKEN; do/);
  // #3417: the loop above forwards CLAUDE_CONFIG_DIR only from THIS supervisor's OWN env. That
  // misses a default-account agent whose own env is clean but whose pane still inherits the tmux
  // SERVER-GLOBAL CLAUDE_CONFIG_DIR -- the #2129 "write file A, read file B" class one layer
  // deeper. The block below resolves that effective dir (own env, else the server global), pins
  // it, and hands the SAME value to ensure-launch-trust so the write lands where the pane reads.
  // Pinned present here so the fix cannot be silently removed.
  assert.match(script, /EFFECTIVE_CCD="\$\{CLAUDE_CONFIG_DIR:-\}"/, 'the supervisor no longer resolves the effective CLAUDE_CONFIG_DIR (#3417)');
  assert.match(script, /show-environment -g CLAUDE_CONFIG_DIR/, 'the supervisor no longer falls back to the tmux server-global CLAUDE_CONFIG_DIR the pane would inherit (#3417)');
  assert.match(script, /PANE_ENV\+=\(-e "CLAUDE_CONFIG_DIR=\$EFFECTIVE_CCD"\)/, 'the supervisor no longer pins the resolved server-global CLAUDE_CONFIG_DIR into the pane (#3417)');
  assert.match(script, /ensure-launch-trust\.js" "\$WORKDIR" "\$\{EFFECTIVE_CCD:-\}"/, 'the trust write no longer targets the effective dir the pane reads (#3417)');
  assert.match(script, /secrets\/cloudflare\.token/, 'the supervisor no longer reads the held Cloudflare token from the store beside it (#529)');
  assert.match(script, /secrets\/github\.token/, 'the supervisor no longer reads the held GitHub token, so a no-install connection cannot reach an agent (#620)');
  // Which variables ride, and that they ride as values rather than as a
  // sentence in this file, is asserted by running the script: see
  // 'the startup script, actually run, hands the pane its account and its
  // board' beside runLauncher. A text match on the loop line passed on any
  // build that contained the line, whatever the loop did (#587).
});

test('a job made by the default board carries no KOSMOS_PORT: absent means the default, so old plists do not change (#577)', WIN_LAUNCHD, () => {
  recorder();
  create.setDryRun(false);
  const before = process.env.PORT;
  delete process.env.PORT;
  try {
    const made = create.createAgent({ ...BINS, name: 'ordinary', role: 'pm' });
    assert.equal(made.outcome, create.OUTCOME.CREATED, made.because);
  } finally {
    if (before !== undefined) process.env.PORT = before;
  }
  if (linuxHost()) {
    // #5500: the unit, whose environment is read whole (CONTROL: it has one, so the absence below is not an empty read).
    const unit = jobText('ordinary');
    assert.match(unit, /^Environment="HOME=/m, 'CONTROL: the unit carries no environment at all');
    assert.doesNotMatch(unit, /KOSMOS_PORT/);
    return;
  }
  const plist = fs.readFileSync(create.plistPath('ordinary'), 'utf8');
  assert.doesNotMatch(plist, /KOSMOS_PORT/);
});

test('a job made by a server with TMUX_TMPDIR set carries it, so its sessions land where the board looks (#668)', WIN_LAUNCHD, () => {
  recorder();
  create.setDryRun(false);
  const before = process.env.TMUX_TMPDIR;
  process.env.TMUX_TMPDIR = '/socket/dir & <odd>';
  try {
    const made = create.createAgent({ ...BINS, name: 'pinned', role: 'pm' });
    assert.equal(made.outcome, create.OUTCOME.CREATED, made.because);
  } finally {
    if (before === undefined) delete process.env.TMUX_TMPDIR; else process.env.TMUX_TMPDIR = before;
  }
  if (linuxHost()) {
    // #5500: the unit's Environment= line (linuxjob.unitFor), the value whole.
    assert.equal(jobEnv('pinned', 'TMUX_TMPDIR'), '/socket/dir & <odd>',
      'the job does not carry the creating server\'s socket directory (#668)');
    return;
  }
  const plist = fs.readFileSync(create.plistPath('pinned'), 'utf8');
  assert.match(plist, /<key>TMUX_TMPDIR<\/key><string>\/socket\/dir &amp; &lt;odd&gt;<\/string>/,
    'the job does not carry the creating server\'s socket directory, so the supervisor '
    + 'starts sessions on the default server while the board reads a different one: '
    + 'creation says "started it" and the board says "Not running" forever (#668)');
});

test('a job made with no TMUX_TMPDIR carries none: absent means the default socket, so old plists do not change (#668)', WIN_LAUNCHD, () => {
  recorder();
  create.setDryRun(false);
  const before = process.env.TMUX_TMPDIR;
  delete process.env.TMUX_TMPDIR;
  try {
    const made = create.createAgent({ ...BINS, name: 'unpinned', role: 'pm' });
    assert.equal(made.outcome, create.OUTCOME.CREATED, made.because);
  } finally {
    if (before !== undefined) process.env.TMUX_TMPDIR = before;
  }
  if (linuxHost()) {
    // #5500: the unit, whose environment is read whole (CONTROL: it has one, so the absence below is not an empty read).
    const unit = jobText('unpinned');
    assert.match(unit, /^Environment="HOME=/m, 'CONTROL: the unit carries no environment at all');
    assert.doesNotMatch(unit, /TMUX_TMPDIR/);
    return;
  }
  const plist = fs.readFileSync(create.plistPath('unpinned'), 'utf8');
  assert.doesNotMatch(plist, /TMUX_TMPDIR/);
});

test('runningJobs reads which of our jobs launchd holds a live process for, and fails soft to an empty set (#668)', () => {
  const asked = [];
  create.setRunner((file, args) => {
    asked.push([file, ...(args || [])].join(' '));
    /* The measured shape: PID, tab, last-exit, tab, label; `-` for a job
       with no process. A zero PID and a foreign label are the traps. */
    return { ok: true, stdout: 'PID\tStatus\tLabel\n941\t0\tcom.kosmos.agent.alive\n-\t0\tcom.kosmos.agent.parked\n0\t0\tcom.kosmos.agent.zeropid\n512\t-15\tcom.other.thing\n' };
  });
  create.setDryRun(false);
  try {
    const up = create.runningJobs('darwin');
    assert.deepEqual([...up].sort(), ['alive'],
      'the parse claimed a parked, zero-pid or foreign job as running, or missed the live one');
    assert.ok(asked.some((c) => /launchctl list$/.test(c)), 'the probe is not the non-mutating fleet read');
    assert.ok(!asked.some((c) => /enable|disable |bootout|bootstrap/.test(c)), 'the probe mutates launchd state');
  } finally {
    create.setRunner(null);
  }
  /* Fail-soft: a runner that throws yields an empty set, never a claim. */
  create.setRunner(() => { throw new Error('no launchctl here'); });
  create.setDryRun(false);
  try {
    assert.equal(create.runningJobs('darwin').size, 0, 'a failed look dressed a stopped agent in running-unseen');
  } finally {
    create.setRunner(null);
  }
});

test('#1313: switching to OpenAI carries a SIGNED-IN account, not the default home the add path never writes', WIN_TASK_STUB, () => {
  /* 🛑 JOSH'S SHIP BLOCKER, 2026-08-28. He added an OpenAI account, it said it
     signed in, he switched an agent, and got "nobody is signed in to OpenAI on
     this computer". Both sentences were true and they were about DIFFERENT
     DIRECTORIES:
       adding an account writes  ~/.codex-<label>   (addWithKey spawns codex
                                 login with CODEX_HOME=spot.dir)
       the switch used to read   ~/.codex           (the default home)
     ⇒ NOTHING IN THE ADD PATH CAN EVER POPULATE THE DEFAULT HOME, so on any
     machine where Kosmos performed the sign-in the switch could not succeed.
     The check that refused was mine, from #1211: correct code on a false
     premise, and it passed on my own machine only because that machine's
     ~/.codex was made by a MANUAL codex login, which is the one directory the
     product never writes.
     ⚠️ THE ASSERTION IS "A SIGNED-IN ACCOUNT", NOT A PARTICULAR ONE. With
     several accounts the switch takes the first and the answer names it, which
     is a stated default rather than a choice (#1373). Pinning WHICH one would
     copy the implementation's pick into the test and could not fail. */
  recorder();
  create.setDryRun(false);
  const home = nodePath.join(process.env.AGENT_WORKFORCE_HOME, '.codex-switchonly');
  fs.mkdirSync(home, { recursive: true });
  fs.writeFileSync(nodePath.join(home, 'auth.json'),
    JSON.stringify({ auth_mode: 'apikey', OPENAI_API_KEY: 'sk-proj-testtestSWITCHONLY1' }), 'utf8');
  const name = 'switchonly';
  const made = create.createAgent({ ...BINS, name, role: 'pm' });
  assert.equal(made.outcome, create.OUTCOME.CREATED, made.because);
  /* No AGENT_WORKFORCE_CODEX_HOME: this is the ordinary machine, and the one
     Josh reported from. The named-home case keeps its own arm above (#1211). */
  delete process.env.AGENT_WORKFORCE_CODEX_HOME;
  const sw = create.setProvider(name, 'openai', { ...BINS, codexBin: CODEX_BIN });
  assert.equal(sw.outcome, create.OUTCOME.CREATED,
    'the switch refused on a machine that HAS a signed-in OpenAI account, which is #1313: '
    + String(sw.because));
  const carried = jobEnv(name, 'CODEX_HOME');
  assert.ok(carried, 'the switch carried no CODEX_HOME at all, so the agent runs on the empty default home');
  assert.ok(fs.existsSync(nodePath.join(carried, 'auth.json')),
    `the switch carried ${carried}, which has no sign-in in it`);
  /* CONTROL: the home it carried is one the account layer actually reports, so
     this cannot pass on a directory the switch invented. */
  const known = require('./openaiaccounts').list().map((a) => a.dir);
  assert.ok(known.includes(carried), `carried ${carried}, which list() does not report: ${known.join(', ')}`);
});

/* 🔑 #1600: THE TWO ROUTES ONTO THE DEFAULT ROW MUST AGREE, WHICH IS THE CARD'S
   ACTUAL REQUIREMENT. `setProvider` used to write `openaiAccount.dir` for EVERY row
   including the default, while `createAgentInner` writes `isDefault ? null : dir` and
   lets codex resolve its own default. So a SWITCHED agent had the home pinned and
   stopped following a later CODEX_HOME change, while a CREATED one kept following it -
   two routes to one state, behaving differently, with nothing on screen telling them
   apart.
   ⚠️ ASSERTING BOTH ROUTES RATHER THAN JUST THE FIXED ONE. A test that only checked
   the switch would go green if somebody later "fixed" the create path to pin instead,
   which is the same divergence pointing the other way. The equality is the invariant. */
test('#1600: switching onto the DEFAULT OpenAI row writes no CODEX_HOME, exactly like creating on it', WIN_TASK_STUB, () => {
  recorder();
  create.setDryRun(false);
  /* The DEFAULT codex home is `~/.codex`; a labelled `~/.codex-<x>` is not default.
     The sibling test above uses a labelled one, which is why it is unaffected. */
  const home = nodePath.join(process.env.AGENT_WORKFORCE_HOME, '.codex');
  fs.mkdirSync(home, { recursive: true });
  fs.writeFileSync(nodePath.join(home, 'auth.json'),
    JSON.stringify({ auth_mode: 'apikey', OPENAI_API_KEY: 'sk-proj-testtestDEFAULTROW1' }), 'utf8');
  delete process.env.AGENT_WORKFORCE_CODEX_HOME;

  /* THE PREMISE, asserted: the account layer really does report this row as the
     default. Without it the test could pass because the row was simply missing. */
  const rows = require('./openaiaccounts').list();
  const def = rows.find((a) => a.isDefault);
  assert.ok(def, 'no default OpenAI row exists, so this test is not exercising the default case');
  /* Compared through realpath on BOTH sides: on macOS the sandbox lives under
     /var, which is a symlink to /private/var, and `list()` reports the unresolved
     spelling. Comparing one resolved against one raw fails on a match. */
  assert.equal(fs.realpathSync(def.dir), fs.realpathSync(home));

  const homeOf = (n) => jobEnv(n, 'CODEX_HOME');

  // ROUTE 1: switched onto the default row.
  const switched = 'defrowswitch';
  assert.equal(create.createAgent({ ...BINS, name: switched, role: 'pm' }).outcome, create.OUTCOME.CREATED);
  const sw = create.setProvider(switched, 'openai', { ...BINS, codexBin: CODEX_BIN });
  assert.equal(sw.outcome, create.OUTCOME.CREATED, String(sw.because));
  assert.equal(homeOf(switched), undefined,
    'switching onto the DEFAULT row pinned its home into the launch job, so the agent stops following a later CODEX_HOME change');

  // ROUTE 2: created directly on the same default row.
  const created = 'defrowcreate';
  /* The shape the sibling test uses: `provider` + `codexBin` + `account`. My first
     draft passed `runner: 'codex'` with no bin and was refused with "we do not know
     that account", which reads like a missing account rather than a malformed call. */
  const made = create.createAgent({ ...BINS, name: created, role: 'pm', provider: 'openai', codexBin: CODEX_BIN, account: home });
  assert.equal(made.outcome, create.OUTCOME.CREATED, String(made.because));
  assert.equal(homeOf(created), undefined, 'the create path started pinning the default home');

  // THE INVARIANT: whatever the answer is, both routes give it.
  assert.equal(homeOf(switched), homeOf(created),
    'the two routes onto the default row disagree, which is the defect this card is about');
});

/* 🛑 THE CASE MY FIRST VERSION BROKE, GUARDED HERE RATHER THAN LEFT TO #1373's SUITE.
   `openaiaccounts` derives "default" from `codexupdate.defaultHome()`, which honours
   AGENT_WORKFORCE_CODEX_HOME and CODEX_HOME - the SERVER's environment. A launchd job
   does not inherit those, so under an override the server's default and the agent's
   default are different directories, and omitting the key sends the agent to ~/.codex
   instead of the home an operator named.
   ⇒ With an override in force the home MUST be written even though the row is
   "default". #1373 catches this too; this arm states it as its own requirement so a
   future reader sees why the condition is not simply `isDefault`. */
test('#1600: with an override home in force, the default row still writes CODEX_HOME', WIN_TASK_STUB, () => {
  recorder();
  create.setDryRun(false);
  const home = nodePath.join(process.env.AGENT_WORKFORCE_HOME, '.codex-overridden');
  fs.mkdirSync(home, { recursive: true });
  fs.writeFileSync(nodePath.join(home, 'auth.json'),
    JSON.stringify({ auth_mode: 'apikey', OPENAI_API_KEY: 'sk-proj-testtestOVERRIDE01' }), 'utf8');
  const name = 'overriderow';
  assert.equal(create.createAgent({ ...BINS, name, role: 'pm' }).outcome, create.OUTCOME.CREATED);
  process.env.AGENT_WORKFORCE_CODEX_HOME = home;
  try {
    /* THE PREMISE: under the override this row really is reported as the default, so
       this arm is exercising the collision rather than an ordinary named account. */
    const def = require('./openaiaccounts').list().find((a) => a.isDefault);
    assert.ok(def && fs.realpathSync(def.dir) === fs.realpathSync(home),
      'the override did not make this row the default, so this test is not exercising the case it names');

    const sw = create.setProvider(name, 'openai', { ...BINS, codexBin: CODEX_BIN });
    assert.equal(sw.outcome, create.OUTCOME.CREATED, String(sw.because));
    const carried = jobEnv(name, 'CODEX_HOME');
    assert.ok(carried,
      'the default row wrote no home while an override was in force, so the agent will resolve ~/.codex instead of the home an operator named');
    assert.equal(fs.realpathSync(carried), fs.realpathSync(home));

    /* AND THE OTHER ROUTE, under the same override: fixing only the switch would make
       the two agree without an override and disagree WITH one, which is this card's
       own defect pointing the other way. */
    const madeName = 'overriderowcreate';
    const made = create.createAgent({ ...BINS, name: madeName, role: 'pm', provider: 'openai', codexBin: CODEX_BIN, account: home });
    assert.equal(made.outcome, create.OUTCOME.CREATED, String(made.because));
    const madeCarried = jobEnv(madeName, 'CODEX_HOME');
    assert.ok(madeCarried, 'the create route omitted the home under an override, so the two routes disagree again');
    assert.equal(fs.realpathSync(madeCarried), fs.realpathSync(carried),
      'the two routes disagree under an override');
  } finally { delete process.env.AGENT_WORKFORCE_CODEX_HOME; }
});

/* CONTROL for the test above: a NON-default row must still carry its home, or the
   change would have silently stopped recording every account rather than just the
   default. */
test('#1600 control: switching onto a NON-default OpenAI row still writes CODEX_HOME', WIN_TASK_STUB, () => {
  recorder();
  create.setDryRun(false);
  const home = nodePath.join(process.env.AGENT_WORKFORCE_HOME, '.codex-notdefault');
  fs.mkdirSync(home, { recursive: true });
  fs.writeFileSync(nodePath.join(home, 'auth.json'),
    JSON.stringify({ auth_mode: 'apikey', OPENAI_API_KEY: 'sk-proj-testtestNOTDEFAULT1' }), 'utf8');
  delete process.env.AGENT_WORKFORCE_CODEX_HOME;
  const name = 'notdefrow';
  assert.equal(create.createAgent({ ...BINS, name, role: 'pm' }).outcome, create.OUTCOME.CREATED);
  /* `accountDir`, which is the option this function reads. Passing `account`
     silently selected the DEFAULT row instead, and the control then failed for a
     reason that looked like the fix going too wide. */
  const sw = create.setProvider(name, 'openai', { ...BINS, codexBin: CODEX_BIN, accountDir: home, pickedByPerson: true });
  assert.equal(sw.outcome, create.OUTCOME.CREATED, String(sw.because));
  const carried = jobEnv(name, 'CODEX_HOME');
  assert.ok(carried, 'a non-default row stopped carrying its home, so the fix went too wide');
});

/* kosmos#10032 review 5: Trust & Restart reads `already` to keep a restart's true "Nothing was changed." The codex arm
   says already only when its entry was there: made at create, already; taken out of config.toml, a new write. */
test('kosmos#10032: trustAgentFolder says already for a codex trust that was there, and not for a new one', WIN_LAUNCHD, () => {
  recorder();
  create.setDryRun(false);
  const home = nodePath.join(process.env.AGENT_WORKFORCE_HOME, '.codex-already');
  fs.mkdirSync(home, { recursive: true });
  fs.writeFileSync(nodePath.join(home, 'auth.json'), JSON.stringify({ auth_mode: 'apikey', OPENAI_API_KEY: 'sk-proj-testtesttesttestALRD' }), 'utf8');
  const made = create.createAgent({ ...BINS, name: 'codexalready', role: 'pm', provider: 'openai', codexBin: CODEX_BIN, account: home });
  assert.equal(made.outcome, create.OUTCOME.CREATED, made.because);
  assert.deepEqual(create.trustAgentFolder('codexalready'), { wrote: true, runner: 'codex', already: true }, 'the create already trusted it');
  const cfg = nodePath.join(home, 'config.toml');
  fs.writeFileSync(cfg, '', 'utf8');   // the entry gone (the person removed it)
  assert.deepEqual(create.trustAgentFolder('codexalready'), { wrote: true, runner: 'codex', already: false }, 'a new entry is not already');
  assert.match(fs.readFileSync(cfg, 'utf8'), /trust_level = "trusted"/);
});

test('an OpenAI agent made on a non-default OpenAI account carries CODEX_HOME, and its folder is trusted in THAT home (#540)', WIN_LAUNCHD, () => {
  recorder();
  create.setDryRun(false);
  const home = nodePath.join(process.env.AGENT_WORKFORCE_HOME, '.codex-team');
  fs.mkdirSync(home, { recursive: true });
  fs.writeFileSync(nodePath.join(home, 'auth.json'), JSON.stringify({ auth_mode: 'apikey', OPENAI_API_KEY: 'sk-proj-testtesttesttestTEAM' }), 'utf8');
  const made = create.createAgent({ ...BINS, name: 'onteam', role: 'pm', provider: 'openai', codexBin: CODEX_BIN, account: home });
  assert.equal(made.outcome, create.OUTCOME.CREATED, made.because);
  const plist = jobText('onteam');
  assert.equal(jobEnv('onteam', 'CODEX_HOME'), home);
  assert.doesNotMatch(plist, /CLAUDE_CONFIG_DIR/, 'a codex agent must not be handed a Claude account variable');
  const toml = fs.readFileSync(nodePath.join(home, 'config.toml'), 'utf8');
  assert.match(toml, /trust_level = "trusted"/, 'the trust entry went somewhere other than the account codex will read');
  // And the job reads back with the account as its configDir, one field for either provider.
  assert.equal(create.readJob('onteam').configDir, home);
  // An account nobody signed in to is refused in words.
  const no = create.createAgent({ ...BINS, name: 'onnobody', role: 'pm', provider: 'openai', codexBin: CODEX_BIN, account: nodePath.join(process.env.AGENT_WORKFORCE_HOME, '.codex-nobody') });
  assert.equal(no.outcome, create.OUTCOME.REFUSED);
  assert.match(no.because, /do not know that OpenAI account/);
});

test('#1486: a non-canonical account path still names the account it points at, on CREATE', WIN_LAUNCHD, () => {
  /* `openaiaccounts.list()` stores `path.resolve(dir)`, and createAgentInner used
     to compare the request UNRESOLVED. So a trailing slash, a `..`, or a symlinked
     home missed an account that is genuinely present, and the person was told we do
     not know their account. Measured on a real machine before the fix:
     `/Users/x/.codex/` against a stored `/Users/x/.codex` matched FALSE.

     The switch path was given this treatment by #1373; this is the same defect one
     function over, which #1486 was filed to stop being only a comment.

     🛑 The path is built by CONCATENATION, not `nodePath.join`, because join
     NORMALISES and would quietly hand the test a canonical path -- a fixture that
     cannot exercise the defect it names. */
  recorder();
  create.setDryRun(false);
  const home = nodePath.join(process.env.AGENT_WORKFORCE_HOME, '.codex-noncanon');
  fs.mkdirSync(home, { recursive: true });
  fs.writeFileSync(nodePath.join(home, 'auth.json'), JSON.stringify({ auth_mode: 'apikey', OPENAI_API_KEY: 'sk-proj-testtesttesttestNONCANON' }), 'utf8');

  const wobbly = home + '/../' + nodePath.basename(home) + '/';
  assert.notEqual(wobbly, home, 'the fixture normalised itself, so it cannot exercise the defect');
  assert.equal(nodePath.resolve(wobbly), home, 'the fixture does not name the same directory');

  const made = create.createAgent({ ...BINS, name: 'oncanon', role: 'pm', provider: 'openai', codexBin: CODEX_BIN, account: wobbly });
  assert.equal(made.outcome, create.OUTCOME.CREATED,
    'a non-canonical path to a real account was refused on create: ' + made.because);
  assert.equal(create.readJob('oncanon').configDir, home,
    'the agent was created but carries the unresolved path, so CODEX_HOME points at a name codex will not read back');

  /* CONTROL, and it is the one that matters: resolving must not make EVERY path
     match. A directory nobody signed in to is still refused, in words. */
  const nope = create.createAgent({ ...BINS, name: 'oncanonno', role: 'pm', provider: 'openai', codexBin: CODEX_BIN, account: nodePath.join(process.env.AGENT_WORKFORCE_HOME, '.codex-absent') + '/../.codex-absent/' });
  assert.equal(nope.outcome, create.OUTCOME.REFUSED,
    'resolving made an unknown account match, which is worse than the defect it fixed');
  assert.match(nope.because, /do not know that OpenAI account/);
});

test('#1486: the ANTHROPIC arm resolves too, because perturbing it alone left the suite green', () => {
  /* 🛑 THIS ARM EXISTS BECAUSE THE FIRST VERSION OF THIS TEST DID NOT COVER IT.
     Reverting the OpenAI resolve turned the test above red; reverting the
     Anthropic one left the whole suite GREEN. Two sites were changed and one was
     guarded, which is the shape that ships half a fix and reports it whole. */
  const { home } = seedAccounts();
  recorder();
  create.setDryRun(false);
  const acct = nodePath.join(home, '.claude-work');
  const wobbly = acct + '/../' + nodePath.basename(acct) + '/';
  assert.notEqual(wobbly, acct, 'the fixture normalised itself');
  assert.equal(nodePath.resolve(wobbly), acct, 'the fixture does not name the same directory');

  const made = create.createAgent({ ...BINS, name: 'anoncanon', role: 'pm', account: wobbly });
  assert.equal(made.outcome, create.OUTCOME.CREATED,
    'a non-canonical path to a real Claude account was refused on create: ' + made.because);

  /* CONTROL: resolving must not make an unknown account match. */
  const nope = create.createAgent({ ...BINS, name: 'anoncanonno', role: 'pm', account: nodePath.join(home, '.claude-absent') + '/../.claude-absent/' });
  assert.equal(nope.outcome, create.OUTCOME.REFUSED,
    'resolving made an unknown Claude account match, which is worse than the defect it fixed');
});

/* 🛑 #1629: THE FLIP MUST TRUST THE WORKER FOLDER IN THE ACCOUNT IT MOVES TO.
   Claude Code records trust PER CONFIG DIR, so an agent pointed at an account
   whose config never carried the flag comes up frozen on the workspace-trust
   prompt with `No, exit` PRESELECTED - indistinguishable from an agent ignoring
   you, because the session is alive and the process is running.
   ⚠️ THE ENTRY IS USUALLY ABSENT RATHER THAN FALSE. Measured across worker
   folders on a real machine, one agent's folder had no entry in ANY of three
   configs, so a fix that only flipped an existing boolean would do nothing for
   it. This asserts the entry is CREATED. */
test('#1629: moving an agent to another account trusts its folder in THAT account', WIN_TASK_STUB, () => {
  const { home } = seedAccounts();
  const name = 'trustmover';
  recorder();
  create.setDryRun(false);
  const made = create.createAgent({ ...BINS, name, role: 'pm' });
  assert.equal(made.outcome, create.OUTCOME.CREATED, made.because);

  const target = nodePath.join(home, '.claude-work');
  const cfgFile = nodePath.join(target, '.claude.json');
  const readEntry = () => {
    const d = JSON.parse(fs.readFileSync(cfgFile, 'utf8'));
    const key = fs.realpathSync.native(create.workerDir(name));
    return (d.projects || {})[key];
  };

  /* THE PREMISE, asserted rather than assumed: the destination knows nothing
     about this folder yet. Without this the test could pass on a fixture that
     was already trusted, which is the state it exists to create. */
  assert.equal(readEntry(), undefined,
    'the destination account already carried an entry, so this test cannot show one being created');

  const out = create.setAccount(name, target);
  assert.equal(out.outcome, create.OUTCOME.CREATED, out.because);

  const entry = readEntry();
  assert.ok(entry, 'the flip left the destination account with no entry for the worker folder, so the agent meets the trust prompt');
  assert.equal(entry.hasTrustDialogAccepted, true, 'the entry exists but does not trust the folder');
  assert.equal(out.trust && out.trust.ok, true, 'the flip did not report what it did about trust');
  assert.equal(out.trust.madeEntry, true, 'the flip reported flipping an existing entry rather than creating one');
});

/* The other direction: moving BACK to the default account trusts the folder
   there too. `isDefault` means no configDir on the plist, and the trust write
   has to follow the same rule rather than writing into a directory nobody reads. */
test('#1629: moving back to the default account trusts the folder in the default config', WIN_TASK_STUB, () => {
  const { home } = seedAccounts();
  const name = 'trustback';
  recorder();
  create.setDryRun(false);
  assert.equal(create.createAgent({ ...BINS, name, role: 'pm' }).outcome, create.OUTCOME.CREATED);
  create.setAccount(name, nodePath.join(home, '.claude-work'));

  const back = create.setAccount(name, '');
  assert.equal(back.outcome, create.OUTCOME.CREATED, back.because);
  assert.ok(back.trust, 'the move back reported nothing about trust');
  assert.equal(back.trust.ok, true, back.trust.because);
});

/* kosmos#9916: a job that names no model runs on its ACCOUNT's default, and the defaults differ (measured 12-04: Haiku 5.5
   on one account, Opus 5.5 on another), so a move silently changed the agent's model. The move now carries the model the
   agent is RUNNING into the job. A named model is never replaced (the control), and a reading Kosmos does not offer, or
   no reading at all, leaves the job naming none, as before. */
test('#9916: a move writes the running model into a job that names none, and never replaces a named one', WIN_TASK_STUB, (t) => {
  const { home } = seedAccounts();
  recorder();
  create.setDryRun(false);
  t.after(() => create.setRunningModelReaderForTests(null));
  const target = nodePath.join(home, '.claude-work');
  const jobModel = (name) => create.readJob(name).model;

  create.setRunningModelReaderForTests(() => 'claude-opus-5-5');
  assert.equal(create.createAgent({ ...BINS, name: 'mvnone', role: 'pm' }).outcome, create.OUTCOME.CREATED);
  assert.equal(jobModel('mvnone'), null, 'PRECONDITION: the agent was made with a model, so this cannot show one being carried');
  const out = create.setAccount('mvnone', target);
  assert.equal(out.outcome, create.OUTCOME.CREATED, out.because);
  assert.equal(jobModel('mvnone'), 'claude-opus-5-5',
    'the move left the job naming no model, so the agent restarts on the new account\'s default (Opus became Haiku)');
  const back = create.setAccount('mvnone', '');
  assert.equal(back.outcome, create.OUTCOME.CREATED, back.because);
  assert.equal(jobModel('mvnone'), 'claude-opus-5-5', 'the way back lost the model the first move wrote');

  // The control: a job that names a model keeps it, whatever the agent was last seen running.
  assert.equal(create.createAgent({ ...BINS, name: 'mvnamed', role: 'pm', model: 'haiku55' }).outcome, create.OUTCOME.CREATED);
  assert.equal(jobModel('mvnamed'), 'claude-haiku-5-5', 'PRECONDITION: the named model never reached the job');
  assert.equal(create.setAccount('mvnamed', target).outcome, create.OUTCOME.CREATED);
  assert.equal(jobModel('mvnamed'), 'claude-haiku-5-5', 'the move replaced the model the job named with a reading');
});

test('#9916: a reading Kosmos does not offer, a placeholder, no reading, or a failed read writes no model, and the move still happens', WIN_TASK_STUB, (t) => {
  const { home } = seedAccounts();
  recorder();
  create.setDryRun(false);
  t.after(() => create.setRunningModelReaderForTests(null));
  const target = nodePath.join(home, '.claude-work');
  const readings = [
    ['mvsynth', () => '<synthetic>'],
    ['mvunknown', () => 'claude-not-a-model-9'],
    ['mvnull', () => null],
    ['mvthrows', () => { throw new Error('transcript unreadable'); }],
  ];
  for (const [name, reader] of readings) {
    create.setRunningModelReaderForTests(reader);
    assert.equal(create.createAgent({ ...BINS, name, role: 'pm' }).outcome, create.OUTCOME.CREATED);
    const out = create.setAccount(name, target);
    assert.equal(out.outcome, create.OUTCOME.CREATED, `${name}: the move was refused over a model reading: ${out.because}`);
    assert.equal(create.readJob(name).configDir, target, `${name}: the move did not take`);
    assert.equal(create.readJob(name).model, null, `${name}: a reading Kosmos does not offer was written into the job`);
  }
});

test('#9916: a running model the company policy refuses is not carried, and one it allows is (the control)', WIN_TASK_STUB, (t) => {
  const { home } = seedAccounts();
  recorder();
  create.setDryRun(false);
  const orgpolicy = require('./orgpolicy');
  t.after(() => { create.setRunningModelReaderForTests(null); try { fs.rmSync(orgpolicy.APPLIED(), { force: true }); } catch { /* best effort */ } });
  // Made before the policy is in force: a policy with a model list refuses creating an agent that names none.
  assert.equal(create.createAgent({ ...BINS, name: 'mvpolicyno', role: 'pm' }).outcome, create.OUTCOME.CREATED);
  assert.equal(create.createAgent({ ...BINS, name: 'mvpolicyok', role: 'pm' }).outcome, create.OUTCOME.CREATED);
  fs.writeFileSync(orgpolicy.APPLIED(), JSON.stringify({ org: 'org-1', version: 1, applied_at: 1,
    policy: { providers_allowed: ['anthropic'], models_allowed: { anthropic: ['claude-sonnet-5-5'] } } }));
  const target = nodePath.join(home, '.claude-work');
  create.setRunningModelReaderForTests(() => 'claude-haiku-5-5');
  assert.equal(create.setAccount('mvpolicyno', target).outcome, create.OUTCOME.CREATED, 'the move was refused over a model reading');
  assert.equal(create.readJob('mvpolicyno').model, null, 'a model the policy refuses was written into the job');
  create.setRunningModelReaderForTests(() => 'claude-sonnet-5-5');
  assert.equal(create.setAccount('mvpolicyok', target).outcome, create.OUTCOME.CREATED);
  assert.equal(create.readJob('mvpolicyok').model, 'claude-sonnet-5-5', 'CONTROL: a model the policy allows was not carried');
});

/* kosmos#9916: the same carry through the REAL reader (status.readModel), seeded in a sandboxed config root. Arm 1: the
   agent's own registered session replied on Opus and a registered `-discord` namesake on Haiku; Opus is carried. Arm 2:
   its own session has not replied, so the only model is borrowed from an earlier session; nothing is carried. Arm 3:
   no registry entry at all; the transcript is found by the worker folder and its model is carried. */
test('#9916: the real reader carries the agent\'s own session\'s model, never a borrowed one or a namesake\'s', WIN_TASK_STUB, (t) => {
  const { home } = seedAccounts();
  recorder();
  create.setDryRun(false);
  create.setRunningModelReaderForTests(null);
  const root = nodePath.join(SANDBOX, 'config-root-9916');
  const before = process.env.AGENT_WORKFORCE_CONFIG_ROOT;
  process.env.AGENT_WORKFORCE_CONFIG_ROOT = root;
  t.after(() => { create.setRunningModelReaderForTests(null); if (before === undefined) delete process.env.AGENT_WORKFORCE_CONFIG_ROOT; else process.env.AGENT_WORKFORCE_CONFIG_ROOT = before; });
  const target = nodePath.join(home, '.claude-work');
  const launchidentity = require('./launchidentity');
  const row = (cwd, type, model) => JSON.stringify(type === 'assistant'
    ? { type, cwd, sessionId: 's', timestamp: new Date().toISOString(), message: { role: 'assistant', model, content: [{ type: 'text', text: 'ok' }] } }
    : { type, cwd, sessionId: 's', timestamp: new Date().toISOString(), message: { role: 'user', content: 'hello' } });
  const seed = (session, id, lines) => {
    fs.mkdirSync(nodePath.join(root, 'agent-registry'), { recursive: true });
    fs.writeFileSync(nodePath.join(root, 'agent-registry', `${session}_0.0.json`), JSON.stringify({ session_name: session, session_id: id }));
    const dir = nodePath.join(root, 'projects', 'p9916');
    fs.mkdirSync(dir, { recursive: true });
    const f = nodePath.join(dir, `${id}.jsonl`);
    fs.writeFileSync(f, lines.join('\n') + '\n');
  };
  const keyOf = (name) => launchidentity.launchKey(name, launchidentity.currentWorldId());

  // Arm 1: its own session replied on Opus, and a namesake -discord session replied on Haiku.
  assert.equal(create.createAgent({ ...BINS, name: 'mvreal', role: 'pm' }).outcome, create.OUTCOME.CREATED);
  const cwd1 = fs.realpathSync.native(create.workerDir('mvreal'));
  seed(keyOf('mvreal'), 'own-9916', [row(cwd1, 'user'), row(cwd1, 'assistant', 'claude-opus-5-5')]);
  seed('mvreal-discord', 'namesake-9916', [row(cwd1, 'user'), row(cwd1, 'assistant', 'claude-haiku-5-5')]);
  assert.equal(create.setAccount('mvreal', target).outcome, create.OUTCOME.CREATED);
  assert.equal(create.readJob('mvreal').model, 'claude-opus-5-5',
    'the move did not carry the model the agent\'s own session ran (Haiku means the namesake was read, null means nothing was)');

  // Arm 2: its own newest session has not replied; the only model is an earlier session's, which is not carried.
  assert.equal(create.createAgent({ ...BINS, name: 'mvborrow', role: 'pm' }).outcome, create.OUTCOME.CREATED);
  const cwd2 = fs.realpathSync.native(create.workerDir('mvborrow'));
  const dir2 = nodePath.join(root, 'projects', 'p9916b');
  fs.mkdirSync(dir2, { recursive: true });
  const earlier = nodePath.join(dir2, 'earlier-9916.jsonl');
  fs.writeFileSync(earlier, [row(cwd2, 'user'), row(cwd2, 'assistant', 'claude-opus-5-5')].join('\n') + '\n');
  const at = (Date.now() - 60000) / 1000; fs.utimesSync(earlier, at, at);
  fs.writeFileSync(nodePath.join(dir2, 'newest-9916.jsonl'), row(cwd2, 'user') + '\n');
  fs.writeFileSync(nodePath.join(root, 'agent-registry', `${keyOf('mvborrow')}_0.0.json`), JSON.stringify({ session_name: keyOf('mvborrow'), session_id: 'newest-9916' }));
  const reading = require('./status').readModel('mvborrow', keyOf('mvborrow'));
  assert.equal(reading.earlierSession, true, 'PRECONDITION: the fixture did not produce a borrowed reading, so this arm cannot show one refused');
  assert.equal(create.setAccount('mvborrow', target).outcome, create.OUTCOME.CREATED);
  assert.equal(create.readJob('mvborrow').model, null, 'a model borrowed from an earlier session was written into the job');

  // Arm 3, a machine with no agent registry (a clean install): the transcript is found by the worker folder alone.
  assert.equal(create.createAgent({ ...BINS, name: 'mvnoreg', role: 'pm' }).outcome, create.OUTCOME.CREATED);
  const cwd3 = fs.realpathSync.native(create.workerDir('mvnoreg'));
  const dir3 = nodePath.join(root, 'projects', cwd3.replace(/[^A-Za-z0-9]/g, '-'));
  fs.mkdirSync(dir3, { recursive: true });
  fs.writeFileSync(nodePath.join(dir3, 'noreg-9916.jsonl'), [row(cwd3, 'user'), row(cwd3, 'assistant', 'claude-sonnet-5-5')].join('\n') + '\n');
  assert.equal(fs.existsSync(nodePath.join(root, 'agent-registry', `${keyOf('mvnoreg')}_0.0.json`)), false, 'PRECONDITION: this arm must have no registry entry');
  assert.equal(require('./status').readModel('mvnoreg', keyOf('mvnoreg')).model, 'claude-sonnet-5-5', 'PRECONDITION: the reader did not find the folder transcript, so this arm cannot show a carry');
  assert.equal(create.setAccount('mvnoreg', target).outcome, create.OUTCOME.CREATED);
  assert.equal(create.readJob('mvnoreg').model, 'claude-sonnet-5-5', 'with no agent registry the move carried nothing, which is every clean install');
});

/* #6063: Claude Code also asks "allow external imports?" per folder per account. The move carries the answer the
   person gave on the account the agent is leaving, and gives none of its own (the control arm). */
test('#6063: a move carries the old account\'s external imports answer, and carries nothing when there was none', WIN_TASK_STUB, () => {
  const { home } = seedAccounts();
  recorder();
  create.setDryRun(false);
  const target = nodePath.join(home, '.claude-work');
  const entryIn = (file, name) => (JSON.parse(fs.readFileSync(file, 'utf8')).projects || {})[fs.realpathSync.native(create.workerDir(name))];
  const answerInDefault = (name, answer) => {
    const d = JSON.parse(fs.readFileSync(process.env.AGENT_WORKFORCE_CLAUDE_CONFIG, 'utf8'));
    const key = fs.realpathSync.native(create.workerDir(name));
    d.projects = d.projects || {};
    d.projects[key] = Object.assign({}, d.projects[key] || {}, answer);
    fs.writeFileSync(process.env.AGENT_WORKFORCE_CLAUDE_CONFIG, JSON.stringify(d), 'utf8');
  };

  assert.equal(create.createAgent({ ...BINS, name: 'importsyes', role: 'pm' }).outcome, create.OUTCOME.CREATED);
  answerInDefault('importsyes', { hasClaudeMdExternalIncludesApproved: true, hasClaudeMdExternalIncludesWarningShown: true });
  const yes = create.setAccount('importsyes', target);
  assert.equal(yes.outcome, create.OUTCOME.CREATED, yes.because);
  assert.deepEqual(yes.imports, { ok: true, carried: true, approved: true });
  const moved = entryIn(nodePath.join(target, '.claude.json'), 'importsyes');
  assert.equal(moved.hasClaudeMdExternalIncludesApproved, true, 'the agent would come up on the external imports question');
  assert.equal(moved.hasClaudeMdExternalIncludesWarningShown, true);
  assert.equal(moved.hasTrustDialogAccepted, true, 'carrying the answer dropped the trust written just before it');

  /* CONTROL: same move, but the person never answered on the old account. */
  assert.equal(create.createAgent({ ...BINS, name: 'importsnone', role: 'pm' }).outcome, create.OUTCOME.CREATED);
  answerInDefault('importsnone', { hasClaudeMdExternalIncludesApproved: false, hasClaudeMdExternalIncludesWarningShown: false });
  const none = create.setAccount('importsnone', target);
  assert.equal(none.outcome, create.OUTCOME.CREATED, none.because);
  assert.equal(none.imports.carried, false);
  const unanswered = entryIn(nodePath.join(target, '.claude.json'), 'importsnone');
  assert.equal(unanswered.hasTrustDialogAccepted, true, 'PRECONDITION: the move reached the new account at all');
  assert.equal('hasClaudeMdExternalIncludesApproved' in unanswered, false, 'Kosmos answered the question for the person');
  assert.equal('hasClaudeMdExternalIncludesWarningShown' in unanswered, false);

  /* The other direction, which is what proves the account being LEFT is read from the job: the answer exists only
     in the account the agent is on, and the move is back to the default one. */
  assert.equal(create.createAgent({ ...BINS, name: 'importsback', role: 'pm' }).outcome, create.OUTCOME.CREATED);
  assert.equal(create.setAccount('importsback', target).imports.carried, false, 'PRECONDITION: nothing to carry on the way out');
  const workFile = nodePath.join(target, '.claude.json');
  const w = JSON.parse(fs.readFileSync(workFile, 'utf8'));
  const backKey = fs.realpathSync.native(create.workerDir('importsback'));
  Object.assign(w.projects[backKey], { hasClaudeMdExternalIncludesApproved: true, hasClaudeMdExternalIncludesWarningShown: true });
  fs.writeFileSync(workFile, JSON.stringify(w), 'utf8');
  assert.equal(entryIn(process.env.AGENT_WORKFORCE_CLAUDE_CONFIG, 'importsback').hasClaudeMdExternalIncludesApproved, undefined,
    'PRECONDITION: the default account has no answer yet');
  const back = create.setAccount('importsback', '');
  assert.equal(back.outcome, create.OUTCOME.CREATED, back.because);
  assert.deepEqual(back.imports, { ok: true, carried: true, approved: true }, 'the account being left was not the one read');
  assert.equal(entryIn(process.env.AGENT_WORKFORCE_CLAUDE_CONFIG, 'importsback').hasClaudeMdExternalIncludesApproved, true);

  /* A move to the account it is already on carries nothing and changes nothing. */
  const again = create.setAccount('importsback', '');
  assert.equal(again.outcome, create.OUTCOME.CREATED, again.because);
  assert.equal(again.imports.carried, false);
});

test('an agent can be moved to another account, and the model comes with it', WIN_LAUNCHD, () => {
  const { home } = seedAccounts();
  const name = 'mover';
  recorder();
  create.setDryRun(false);
  const made = create.createAgent({ ...BINS, name, role: 'pm', model: 'opus' });
  assert.equal(made.outcome, create.OUTCOME.CREATED, made.because);

  /* ⚠️ THE PREMISE: an agent starts with NO key at all, and absent has always
     meant the default account. A rewrite that started stamping the default
     would make every unrelated edit look like an account change. */
  assert.equal(cfgOf(name), null);

  const out = create.setAccount(name, nodePath.join(home, '.claude-work'));
  assert.equal(out.outcome, create.OUTCOME.CREATED, out.because);
  assert.equal(out.account.email, 'work@example.com');
  assert.equal(cfgOf(name), nodePath.join(home, '.claude-work'));
  assert.equal(plannedModel(name), 'claude-opus-5',
    'moving accounts dropped the model the agent was created with');

  /* 🛑 AND THE OTHER DIRECTION, WHICH IS THE ONE THAT WOULD HAVE SHIPPED.
     `plistFor` regenerates the whole file, so before `readJob` existed a model
     change silently moved the agent back to the default account -- a file that
     still parses, a job that still starts, and an agent quietly on the wrong
     account. Neither setter is safe without the other being tested. */
  const modelled = create.setModel(name, 'haiku');
  assert.equal(modelled.outcome, create.OUTCOME.CREATED, modelled.because);
  assert.equal(cfgOf(name), nodePath.join(home, '.claude-work'),
    'changing the model moved the agent back to the default account');
  assert.equal(plannedModel(name), 'claude-haiku-4-5-20251001');

  // Back to the default is a real choice, and it removes the key rather than
  // writing the default path.
  const back = create.setAccount(name, '');
  assert.equal(back.outcome, create.OUTCOME.CREATED, back.because);
  assert.equal(back.account.isDefault, true);
  assert.equal(cfgOf(name), null);
});

test('an account that keeps its own history is refused, and the refusal says what to do', WIN_TASK_STUB, () => {
  const { home } = seedAccounts();
  const name = 'stayer';
  recorder();
  create.setDryRun(false);
  create.createAgent({ ...BINS, name, role: 'pm', model: 'opus' });

  const out = create.setAccount(name, nodePath.join(home, '.claude-solo'));
  assert.equal(out.outcome, create.OUTCOME.REFUSED);
  /* 🔑 THE WHOLE REASON THIS REFUSAL EXISTS: transcripts live under the config
     directory, so this move would give the agent a blank past -- and it would
     look like a working agent behaving like a new one, with nothing on screen
     saying why. */
  assert.match(out.because, /nothing it has ever done/);
  assert.match(out.because, /Point that account at your agents' history first/);
  assert.equal(cfgOf(name), null,
    'a refused move still wrote the file');
});

test('#6214: a stopped move puts an agent back on the account it ran on, without the checks for a new destination', WIN_TASK_STUB, () => {
  const { home } = seedAccounts();
  const name = 'putback';
  recorder();
  create.setDryRun(false);
  create.createAgent({ ...BINS, name, role: 'pm', model: 'opus' });
  /* The agent ran on an account that keeps its own history (setAccount refuses it as a destination). A move saved
     another account and was stopped before its turn: the way back must not be refused for that, or the agent moves
     at its next restart anyway. */
  const solo = nodePath.join(home, '.claude-solo');
  assert.equal(create.setAccount(name, solo).outcome, create.OUTCOME.REFUSED, 'PRECONDITION: setAccount refuses it');
  const out = create.restoreAccount(name, solo);
  assert.equal(out.outcome, create.OUTCOME.CREATED, out.because);
  assert.equal(cfgOf(name), solo);
  assert.equal(plannedModel(name), 'claude-opus-5', 'the put-back dropped the model');
  /* null is the default account: the key is removed, and the sentence can name it. */
  const back = create.restoreAccount(name, null);
  assert.equal(back.outcome, create.OUTCOME.CREATED, back.because);
  assert.equal(cfgOf(name), null);
  assert.equal(back.account && back.account.isDefault, true);
  assert.equal(create.restoreAccount('neverexisted', null).outcome, create.OUTCOME.REFUSED, 'an agent Kosmos did not start');
  assert.equal(create.restoreAccount('../x', null).outcome, create.OUTCOME.REFUSED, 'a name Kosmos does not act on');
});

test('an account we do not know, and an agent Kosmos did not start, are both refused', WIN_TASK_STUB, () => {
  seedAccounts();
  const name = 'refusals';
  recorder();
  create.setDryRun(false);
  create.createAgent({ ...BINS, name, role: 'pm' });

  const unknown = create.setAccount(name, '/tmp/not-an-account');
  assert.equal(unknown.outcome, create.OUTCOME.REFUSED);
  assert.match(unknown.because, /do not know that account/);

  const nobody = create.setAccount('neverexisted', '');
  assert.equal(nobody.outcome, create.OUTCOME.REFUSED);
  // #5500: Linux finds no unit and says so in its own words.
  assert.match(nobody.because, linuxHost()
    ? /neverexisted has no startup unit in systemd \(kosmos-agent-neverexisted\.service\), so there is nothing to change/
    : /could not read how neverexisted is started/);
});

/* 🔑 #2826: setAccount can now swap a CODEX agent's OpenAI account, resolving it
   in openaiaccounts (~/.codex* homes) rather than accounts.js (~/.claude* only).
   Dave's blocker was that a codex account was refused at REFUSE_ACCOUNT before the
   runner was ever consulted, because it was looked up in the Claude list. This
   test drives the whole shape: a named codex account swap writes CODEX_HOME and
   trusts the new home; the default row writes no CODEX_HOME (#1600); an unknown
   codex home is refused; and a CLAUDE agent handed a codex dir is STILL refused,
   because a runner switch is setProvider's job, not this. */
test('#2826: setAccount swaps a codex agent between OpenAI accounts, and still refuses a claude agent a codex dir', WIN_TASK_STUB, () => {
  recorder();
  create.setDryRun(false);
  /* No override home: the ordinary machine, so the default codex home is
     ~/.codex under AGENT_WORKFORCE_HOME and codexHomeOverridden() is false. */
  delete process.env.AGENT_WORKFORCE_CODEX_HOME;
  const home = process.env.AGENT_WORKFORCE_HOME;
  const defHome = nodePath.join(home, '.codex');
  const daveHome = nodePath.join(home, '.codex-daveaccount2826');
  for (const [dir, key] of [[defHome, 'DEFAULT2826'], [daveHome, 'DAVE2826']]) {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(nodePath.join(dir, 'auth.json'),
      JSON.stringify({ auth_mode: 'apikey', OPENAI_API_KEY: `sk-proj-testtest${key}` }), 'utf8');
  }
  const openai = require('./openaiaccounts');

  /* THE PREMISES, asserted so a pass cannot come from a missing account: the
     account layer really reports BOTH homes, dave is NOT the default row, and
     the two resolve to different directories. */
  const rows = openai.list();
  const daveRow = rows.find((a) => fs.realpathSync(a.dir) === fs.realpathSync(daveHome));
  const defRow = rows.find((a) => a.isDefault);
  assert.ok(daveRow, `list() does not report the dave codex account: ${rows.map((a) => a.dir).join(', ')}`);
  assert.equal(daveRow.isDefault, false, 'the labelled dave account must not be the default row');
  assert.ok(defRow, 'no default OpenAI row exists, so the default-row arm is not exercised');
  assert.notEqual(fs.realpathSync(defRow.dir), fs.realpathSync(daveHome), 'default and dave must be different homes');

  // A codex agent: born on Claude, switched to OpenAI's default home.
  const name = 'codexacct2826';
  assert.equal(create.createAgent({ ...BINS, name, role: 'pm' }).outcome, create.OUTCOME.CREATED);
  const sw = create.setProvider(name, 'openai', { ...BINS, codexBin: CODEX_BIN });
  assert.equal(sw.outcome, create.OUTCOME.CREATED, `switch to openai refused: ${sw.because}`);
  const idBefore = store.readProfile(name).id;
  const homeOf = () => jobEnv(name, 'CODEX_HOME');
  // On the default row it carries no CODEX_HOME (#1600).
  assert.equal(homeOf(), undefined, 'the switch onto the default row should not pin a CODEX_HOME');

  // SWAP to the named dave account: CODEX_HOME rewritten, runner kept, home trusted.
  const moved = create.setAccount(name, daveHome);
  assert.equal(moved.outcome, create.OUTCOME.CREATED, `codex account swap refused: ${moved.because}`);
  assert.equal(fs.realpathSync(homeOf()), fs.realpathSync(daveHome),
    'the swap did not write the dave codex home into CODEX_HOME');
  assert.equal(plistArgs(name)[8], 'codex', 'the account swap must not change the runner');
  assert.equal(store.readProfile(name).id, idBefore, 'an account swap must not mint a new identity');
  assert.equal(moved.account.dir, daveRow.dir, 'the result must name the account it actually landed on');
  assert.match(fs.readFileSync(nodePath.join(daveHome, 'config.toml'), 'utf8'),
    new RegExp(`\\[projects\\."${require('./trust').canonicalOnDisk(create.workerDir(name)).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"\\]`),
    'the swap must trust the folder in the NEW codex home or the agent boots into a blocking dialog');

  // BACK to the default row: no CODEX_HOME again, still codex.
  const back = create.setAccount(name, '');
  assert.equal(back.outcome, create.OUTCOME.CREATED, `swap back to default refused: ${back.because}`);
  assert.equal(homeOf(), undefined, 'swapping back to the default row should clear CODEX_HOME');
  assert.equal(plistArgs(name)[8], 'codex', 'swapping back must not change the runner');

  // An unknown codex home is refused, and nothing is rewritten.
  const unknown = create.setAccount(name, nodePath.join(home, '.codex-nosuchaccount'));
  assert.equal(unknown.outcome, create.OUTCOME.REFUSED);
  assert.match(unknown.because, /do not know that account/);
  assert.equal(homeOf(), undefined, 'a refused swap still rewrote the launch file');

  /* CONTROL: a CLAUDE agent handed the same codex dir is STILL refused. A codex
     home is not a Claude account, and turning a claude agent into a codex one is
     setProvider's job, so this must never quietly succeed. */
  const claudeName = 'claudeacct2826';
  assert.equal(create.createAgent({ ...BINS, name: claudeName, role: 'pm' }).outcome, create.OUTCOME.CREATED);
  const wrong = create.setAccount(claudeName, daveHome);
  assert.equal(wrong.outcome, create.OUTCOME.REFUSED);
  assert.match(wrong.because, /do not know that account/);
});

test('a new agent can be created on another account, and its history is still shared', WIN_LAUNCHD, () => {
  const { home } = seedAccounts();
  const name = 'bornelsewhere';
  recorder();
  create.setDryRun(false);
  const made = create.createAgent({
    ...BINS, name, role: 'pm', model: 'opus', account: nodePath.join(home, '.claude-work'),
  });
  assert.equal(made.outcome, create.OUTCOME.CREATED, made.because);
  assert.equal(cfgOf(name), nodePath.join(home, '.claude-work'));
  assert.equal(plannedModel(name), 'claude-opus-5', 'the model and the account both landed');
});

test('creating on an account that keeps its own history is refused before anything is made', () => {
  const { home } = seedAccounts();
  const name = 'wouldbeorphan';
  recorder();
  create.setDryRun(false);
  const out = create.createAgent({
    ...BINS, name, role: 'pm', account: nodePath.join(home, '.claude-solo'),
  });
  assert.equal(out.outcome, create.OUTCOME.REFUSED);
  /* 🔑 THE REASON IS DIFFERENT FROM THE MOVE'S, and stronger. Moving an agent
     there costs it the past it has; being BORN there costs nothing today and
     costs everything the first time somebody moves it back, because its whole
     life would sit in a tree nothing else reads. Kosmos would have quietly
     built a second history for one agent. */
  assert.match(out.because, /would live somewhere nothing else reads/);
  /* 🛑 AND NOTHING WAS MADE. A refusal that has already written the folder and
     the launch file is not a refusal; the name would then be permanently taken
     by a half-agent and the person could not even retry. */
  assert.equal(fs.existsSync(require('../test-support/jobfixture').jobPath(name)), false, 'the refusal left a startup job behind');   // #5432: plist or unit
  assert.equal(fs.existsSync(create.workerDir(name)), false, 'the refusal left a worker folder behind');
});

test('the default account writes no key, exactly as every existing agent has', WIN_LAUNCHD, () => {
  const { home } = seedAccounts();
  const name = 'plainborn';
  recorder();
  create.setDryRun(false);
  create.createAgent({ ...BINS, name, role: 'pm', account: nodePath.join(home, '.claude') });
  assert.equal(cfgOf(name), null,
    'choosing the default account stamped a path where absence has always been the answer');
});

/* ---- who an agent reports to (#138, which unblocks the org view #137) ---- */

test('an agent can be created reporting to somebody, and it is stored not guessed', () => {
  const name = 'reporter';
  recorder();
  create.setDryRun(false);
  const made = create.createAgent({ ...BINS, name, role: 'pm', reportsTo: 'thelead' });
  assert.equal(made.outcome, create.OUTCOME.CREATED, made.because);
  const store = require('./store');
  assert.equal(store.readProfile(name).reportsTo, 'thelead');
});

test('kosmos#11188: an agent made with a marketplace team keeps its key; one made alone has none; a bad key is refused', () => {
  const store = require('./store');
  recorder();
  create.setDryRun(false);
  const made = create.createAgent({ ...BINS, name: 'teamborn', role: 'pm', fromTeam: 'month-end-close' });
  assert.equal(made.outcome, create.OUTCOME.CREATED, made.because);
  assert.equal(store.readProfile('teamborn').fromTeam, 'month-end-close');
  const alone = create.createAgent({ ...BINS, name: 'aloneborn', role: 'pm' });
  assert.equal(alone.outcome, create.OUTCOME.CREATED, alone.because);
  assert.equal(store.readProfile('aloneborn').fromTeam, undefined);
  const bad = create.createAgent({ ...BINS, name: 'badborn', role: 'pm', fromTeam: '../x' });
  assert.equal(bad.outcome, create.OUTCOME.REFUSED);
  assert.equal(fs.existsSync(create.workerDir('badborn')), false, 'the refusal left a worker folder behind');
});

test('an agent with no answer has no reporting line at all', () => {
  const name = 'unreported';
  recorder();
  create.setDryRun(false);
  create.createAgent({ ...BINS, name, role: 'pm' });
  const store = require('./store');
  /**
   * 🛑 EMPTY, NOT INFERRED, and this is the assertion the whole field exists
   * for. `engine/chat.js` already answers "is this the manager" by regex on
   * role text, and its own comment prices that looseness honestly: being wrong
   * costs one click on a dropdown. That price is right there and WRONG here,
   * because #137 draws this answer and a diagram does not look like a guess.
   * "Team Lead" and "Lead Designer" both match \\blead\\b. An empty reporting
   * line is honest; an inferred one is a claim.
   */
  assert.equal(store.readProfile(name).reportsTo, undefined,
    'a reporting line appeared without anybody answering the question');
});

test('an agent cannot report to itself', () => {
  const name = 'ouroboros';
  recorder();
  create.setDryRun(false);
  const out = create.createAgent({ ...BINS, name, role: 'pm', reportsTo: name });
  assert.equal(out.outcome, create.OUTCOME.REFUSED);
  assert.match(out.because, /cannot report to itself/);
  /* A cycle of one is the whole cycle problem in its smallest form, and it is
     the only one a person can create by picking a name out of a list. */
  assert.equal(fs.existsSync(require('../test-support/jobfixture').jobPath(name)), false, 'the refusal made the agent anyway');   // #5432: plist or unit
});

/* ── the birth record (#157) ─────────────────────────────────────────────── */

test('every creation attempt leaves one line in the birth record, refusals included, and a torn line does not poison the read', () => {
  const before = create.createdLog().length;
  // A refusal at the door: no folder, no plist, but a line.
  const refused = create.createAgent({ name: '###', role: 'researcher' });
  assert.equal(refused.outcome, 'refused');
  let log = create.createdLog();
  assert.equal(log.length, before + 1, 'a refused creation left no record, so a rolled-back agent is unprovable again');
  const last = log[log.length - 1];
  assert.equal(last.outcome, 'refused');
  assert.equal(last.name, '###', 'the record does not carry the name as typed, which is what a spelling refusal is about');
  assert.equal(last.because, refused.because, 'the record and the answer disagree about why');
  assert.ok(!Number.isNaN(Date.parse(last.at)), 'the record has no readable time');
  // A torn write (the crash case): the good lines still read.
  fs.appendFileSync(create.createdLogFile(), '{"at":"2026-08-23T', 'utf8');
  fs.appendFileSync(create.createdLogFile(), '\n', 'utf8');
  const again = create.createAgent({ name: '###', role: 'researcher' });
  assert.equal(again.outcome, 'refused');
  log = create.createdLog();
  assert.equal(log.length, before + 2, 'a torn line took the readable records with it');
});

/* ── the agent id (#170) ─────────────────────────────────────────────────── */

test('an agent gets a random id at birth: in its profile, in the birth record, and never rewritten', () => {
  recorder();
  create.setDryRun(false);
  const name = 'id-at-birth';
  const out = create.createAgent({ ...BINS, name, role: 'pm' });
  assert.equal(out.outcome, create.OUTCOME.CREATED);
  const profile = store.readProfile(name);
  assert.match(String(profile.id), /^[0-9a-f]{12}$/, 'no id was minted at creation');
  /* The birth record carries the SAME id, so "was this agent ever created"
     and "which agent was it" are one lookup after every file is wiped. */
  const log = create.createdLog();
  assert.equal(log[log.length - 1].id, profile.id,
    'the birth record and the profile disagree about who was born');
  /* Never rewritten, and a patch cannot touch identity: even a write that
     TRIES to set id leaves the minted one standing. */
  store.writeProfile(name, { role: 'researcher', id: 'attacker-chosen', idInstall: 'x' });
  assert.equal(store.readProfile(name).id, profile.id, 'a patch rewrote the id');
  assert.equal(store.agentId(name), profile.id);
});

test('a refused creation records no id, because nothing was born', () => {
  recorder();
  create.setDryRun(false);
  const out = create.createAgent({ name: '###', role: 'pm' });
  assert.equal(out.outcome, create.OUTCOME.REFUSED);
  const last = create.createdLog().slice(-1)[0];
  assert.equal(last.id, null);
});

test('#1279: an agent-created agent records createdBy + purpose; a plain create records null (provenance)', () => {
  recorder();
  create.setDryRun(false);
  /* Agent-created: the creator and stated purpose land on the birth record, so
     the receipt answers "who made this and what for" -- Baron's drift guard. */
  create.createAgent({ ...BINS, name: 'team-member', role: 'pm', createdBy: 'ProjectManagerPete', purpose: 'ship the installer' });
  let last = create.createdLog().slice(-1)[0];
  assert.equal(last.createdBy, 'ProjectManagerPete');
  assert.equal(last.purpose, 'ship the installer');
  /* A plain operator create carries neither, so every pre-#1279 record and every
     hand-create stays byte-identical: createdBy and purpose are null, not absent
     keys guessed at read time. */
  create.createAgent({ ...BINS, name: 'plain-agent', role: 'pm' });
  last = create.createdLog().slice(-1)[0];
  assert.equal(last.createdBy, null, 'a plain create invented a creator');
  assert.equal(last.purpose, null, 'a plain create invented a purpose');
  /* A refusal still records the provenance it was ASKED for -- the receipt is
     "who tried to make what, and what happened", so a refused team member is
     traceable to the creator that asked for it. */
  create.createAgent({ name: '###', role: 'pm', createdBy: 'ProjectManagerPete', purpose: 'ship the installer' });
  last = create.createdLog().slice(-1)[0];
  assert.equal(last.outcome, create.OUTCOME.REFUSED);
  assert.equal(last.createdBy, 'ProjectManagerPete', 'a refused member lost the creator that asked for it');
  assert.equal(last.purpose, 'ship the installer');
});

test('#1279 INTEGRATION: team.createTeam against the REAL createAgent reads back real ids and stamps provenance', () => {
  const team = require('./team');
  recorder();
  create.setDryRun(false);
  const r = team.createTeam({
    creator: 'ProjectManagerPete',
    purpose: 'ship the Windows installer',
    members: [
      { ...BINS, name: 'team-eng', role: 'pm' },
      { ...BINS, name: 'team-qa', role: 'writer' },
    ],
  });
  assert.equal(r.outcome, 'created');
  assert.equal(r.created.length, 2);
  /* THE POINT THE BLIND REVIEW CAUGHT: create.createAgent returns NO id, so the
     team must read it back from the profile. Prove it does, against the real
     function -- each created entry's id is the REAL minted profile id, not null. */
  for (const c of r.created) {
    const real = store.readProfile(c.name).id;
    assert.match(String(real), /^[0-9a-f]{12}$/, 'the profile was not minted');
    assert.equal(c.id, real, 'createTeam did not read back the real id (it would be null off the create return)');
  }
  /* ...and provenance really landed on each birth record through the team seam. */
  const births = create.createdLog().slice(-2);
  for (const b of births) {
    assert.equal(b.createdBy, 'ProjectManagerPete');
    assert.equal(b.purpose, 'ship the Windows installer');
  }
});

test('#1279: under DRY_RUN a created team member has id null on BOTH team and create (they agree)', () => {
  const team = require('./team');
  recorder();
  create.setDryRun(true);
  try {
    /* A fresh slug: DRY_RUN creates it (returns created) but writes no profile, so
       team's read-back and create's birth record both answer null. This is the
       reachable form of "the two cannot disagree" -- a DRY_RUN create only reports
       created for a slug with no prior profile (else the name-taken guard refuses
       it), so there is never a stale id for team to surface. */
    const r = team.createTeam({ creator: 'PM', purpose: 'x', members: [{ ...BINS, name: 'dry-fresh', role: 'pm' }] });
    assert.equal(r.outcome, 'created', 'a DRY_RUN create of a fresh slug should report created');
    assert.equal(r.created[0].id, null, 'team surfaced an id for an agent DRY_RUN did not mint');
    assert.equal(create.createdLog().slice(-1)[0].id, null, 'create recorded an id under DRY_RUN');
  } finally {
    create.setDryRun(false);
  }
});

test('#1279: a member whose slug already exists is refused by name-taken, so team never reads a stale id', () => {
  const team = require('./team');
  recorder();
  create.setDryRun(false);
  /* The guard that makes the DRY_RUN reasoning hold: a slug with a profile cannot
     be re-created, so team reaches the id read-back ONLY for a genuinely new slug. */
  create.createAgent({ ...BINS, name: 'already-here', role: 'pm' });
  const r = team.createTeam({ creator: 'PM', purpose: 'x', members: [{ ...BINS, name: 'already-here', role: 'pm' }] });
  assert.equal(r.outcome, 'refused');
  assert.equal(r.created.length, 0, 'a duplicate slug reached the created branch');
  assert.equal(r.refused.length, 1);
});

test('an existing agent is backfilled on first write, and a restored profile is a different agent (#170)', () => {
  const name = 'old-timer';
  const file = nodePath.join(store.PROFILES, store.safeKey(name) + '.json');
  // A pre-#170 profile, written directly so no mint has ever run.
  fs.mkdirSync(store.PROFILES, { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ role: 'pm' }));
  assert.equal(store.agentId(name), null, 'an unminted profile answered an id');
  // Lazy backfill: the first write stamps, later writes keep.
  const first = store.writeProfile(name, {});
  assert.match(String(first.id), /^[0-9a-f]{12}$/);
  assert.equal(store.writeProfile(name, { role: 'x' }).id, first.id, 'backfill reminted');
  /* Restore: the same profile arrives minted under ANOTHER install. The
     decided semantics (the card, from Josh's no-warning ruling): a restored
     agent is a SEPARATE agent with its own fresh id. So the board speaks no
     id for it until its first local write, and that write mints fresh. */
  fs.writeFileSync(file, JSON.stringify({ role: 'pm', id: first.id, idInstall: 'another-install' }));
  assert.equal(store.agentId(name), null, "the board spoke another install's id");
  const restored = store.writeProfile(name, {});
  assert.match(String(restored.id), /^[0-9a-f]{12}$/);
  assert.notEqual(restored.id, first.id,
    'a restored agent kept the other install\'s id, recreating the same-or-copy question Josh ruled off the screen');
});

/* ── the OpenAI provider (#245) ──────────────────────────────────────────── */

/* #5500: the job's argument vector on either platform (jobArgv, at the top). */
const plistArgs = jobArgv;

/* kosmos#9419: only Windows still writes a default-account Codex agent's folder trust into the person's ~/.codex (here
   the AGENT_WORKFORCE_CODEX_HOME sandbox stands in for it): create.js personCodexTrustNeeded. Elsewhere every agent boots a
   private home whose trust the supervisor writes at each launch (#4592), so the person's file is left as it was. */
const PERSON_CODEX_TRUST = process.platform === 'win32';
test('#245: an OpenAI agent is created on the codex runner, recorded everywhere, with the right launch vector', WIN_CODEX_POSIX_KEY, () => {
  recorder();
  create.setDryRun(false);
  const codexHome = fs.mkdtempSync(nodePath.join(require('node:os').tmpdir(), 'codex-home-'));
  process.env.AGENT_WORKFORCE_CODEX_HOME = codexHome;
  const name = 'codex-kid';
  const out = create.createAgent({ ...BINS, codexBin: CODEX_BIN, name, role: 'pm', provider: 'openai' });
  delete process.env.AGENT_WORKFORCE_CODEX_HOME;
  assert.equal(out.outcome, create.OUTCOME.CREATED, out.because);
  /* The folder is trusted at creation, or the agent is born into codex's
     blocking trust dialog (measured; the bypass flag does not skip it). kosmos#9419: on Windows that trust is the
     person's home's; elsewhere the supervisor writes it into the agent's private home at launch, and the person's
     ~/.codex is left untouched. */
  if (PERSON_CODEX_TRUST) {
    const toml = fs.readFileSync(nodePath.join(codexHome, 'config.toml'), 'utf8');
    // #2129/#5: the trust key is the ON-DISK canonical spelling the runner looks up
    // (canonicalOnDisk), not the raw workerDir -- in this sandbox the tmpdir is under
    // /var -> /private/var, and codex canonicalizes its cwd, so the trust must be
    // keyed on the resolved+cased spelling or codex's lookup misses it.
    assert.ok(toml.includes(`[projects."${require('./trust').canonicalOnDisk(create.workerDir(name))}"]`), 'the worker folder was not trusted');
    assert.match(toml, /trust_level = "trusted"/);
  } else {
    assert.equal(fs.existsSync(nodePath.join(codexHome, 'config.toml')), false,
      "kosmos#9419: creating a default-account Codex agent wrote into the person's own ~/.codex");
  }
  /* And the notify bridge is installed beside the supervisor by the same
     refresh, so the launch line's -c notify=[bridge] points at something. */
  const bridge = nodePath.join(process.env.AGENT_WORKFORCE_DATA, store.APP, 'bin', 'codex-report-bridge.js');
  assert.ok(fs.existsSync(bridge), 'the codex notify bridge was not installed with the supervisor');
  // The vector: 0 bash, 1 supervisor, 2 name, 3 workdir, 4 runner-bin,
  // 5 tmux, 6 log, 7 model (empty, codex's own default), 8 runner.
  const args = plistArgs(name);
  assert.equal(args[4], CODEX_BIN, 'the runner binary is not the codex path');
  assert.equal(args[7], '', 'the model slot must be written empty so the runner cannot slide into it');
  assert.equal(args[8], 'codex');
  // Recorded, never inferred: the profile and the birth record both say so.
  assert.equal(store.readProfile(name).provider, 'openai');
  const last = create.createdLog().slice(-1)[0];
  assert.equal(last.provider, 'openai');
  // And the Claude model catalogue cannot be written into a codex launch:
  // a Claude model KEY is refused for an OpenAI agent (#2140 cross-vendor guard,
  // sync, no network call), even though OpenAI now accepts its own models.
  const changed = create.setModel(name, 'opus');
  assert.equal(changed.outcome, create.OUTCOME.REFUSED);
  assert.match(changed.because, /is a Claude model/);
  // #2140: a real OpenAI model id IS accepted now and lands in the launch vector.
  const setO = create.setModel(name, 'gpt-5');
  assert.equal(setO.outcome, create.OUTCOME.CREATED, setO.because);
  assert.equal(plistArgs(name)[7], 'gpt-5', 'the chosen OpenAI model was not written to the -m slot');
  // Empty is "Let OpenAI choose" -- back to codex's own default, an empty slot.
  const setAuto = create.setModel(name, '');
  assert.equal(setAuto.outcome, create.OUTCOME.CREATED, setAuto.because);
  assert.equal(plistArgs(name)[7], '', 'an empty OpenAI model choice must clear the -m slot (auto)');
  // The auto choice carries a real user-facing label, never null (the change-model
  // route reports "${label} it is."; a null would render "null it is.").
  assert.ok(setAuto.model && setAuto.model.label && setAuto.model.label !== 'null',
    'the auto (empty) OpenAI model must have a real label, got ' + JSON.stringify(setAuto.model && setAuto.model.label));
});

test('#3296: a Gemini agent is created on the gemini runner, recorded, with the right launch vector, brief, and self-report settings', WIN_LAUNCHD, () => {
  recorder();
  create.setDryRun(false);
  const name = 'gemini-kid';
  const out = create.createAgent({ ...BINS, geminiBin: GEMINI_BIN, name, role: 'pm', provider: 'google' });
  assert.equal(out.outcome, create.OUTCOME.CREATED, out.because);
  // The vector: 0 bash, 1 supervisor, 2 name, 3 workdir, 4 runner-bin, 5 tmux,
  // 6 log, 7 model (empty -> the supervisor pins gemini-2.5-flash), 8 runner.
  const args = plistArgs(name);
  assert.equal(args[4], GEMINI_BIN, 'the runner binary is not the gemini path');
  assert.equal(args[7], '', 'the model slot must be written empty so the supervisor can pin the default');
  assert.equal(args[8], 'gemini', 'the recorded runner is not gemini');
  // Recorded, never inferred: the profile and the birth record both say google.
  assert.equal(store.readProfile(name).provider, 'google');
  assert.equal(create.createdLog().slice(-1)[0].provider, 'google');
  // The brief is written to GEMINI.md (the file gemini-cli boots from), never CLAUDE.md.
  const dir = create.workerDir(name);
  assert.ok(fs.existsSync(nodePath.join(dir, 'GEMINI.md')), 'a gemini agent got no GEMINI.md to boot from');
  assert.ok(!fs.existsSync(nodePath.join(dir, 'CLAUDE.md')), 'a gemini agent must not get its brief in CLAUDE.md');
  assert.equal(create.briefFilename('gemini'), 'GEMINI.md');
  assert.ok(create.instructionFile(name).endsWith('GEMINI.md'), 'instructionFile did not resolve GEMINI.md from the recorded gemini runner');
  // The birth writes reached the DEFAULT gemini home's settings.json: the auth
  // pre-seed (so the agent boots past the first-run picker) and the five report
  // hooks (so the board reads state from self-reports, not a scraped pane).
  const settingsPath = nodePath.join(create.defaultAgentGeminiHome(), 'settings.json');
  assert.ok(fs.existsSync(settingsPath), 'the gemini agent got no settings.json (auth pre-seed + report hooks)');
  const s = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
  assert.equal(s.security.auth.selectedType, 'gemini-api-key', 'the auth pre-seed was not written');
  for (const ev of ['SessionStart', 'BeforeAgent', 'Notification', 'AfterAgent', 'SessionEnd']) {
    const defs = s.hooks[ev];
    assert.ok(Array.isArray(defs) && defs.some((d) => d.hooks.some((h) => h.command.includes('gemini-report-bridge'))),
      `the ${ev} report hook was not wired`);
  }
  // A Claude model catalogue key cannot be written into a gemini launch
  // (cross-vendor guard, sync, no network call).
  const badModel = create.setModel(name, 'opus');
  assert.equal(badModel.outcome, create.OUTCOME.REFUSED);
  assert.match(badModel.because, /is a Claude model/);
  // A real free-form gemini model id IS accepted and lands in the -m slot.
  const setG = create.setModel(name, 'gemini-2.5-pro');
  assert.equal(setG.outcome, create.OUTCOME.CREATED, setG.because);
  assert.equal(plistArgs(name)[7], 'gemini-2.5-pro', 'the chosen Gemini model was not written to the -m slot');
  // Empty is "let the supervisor pin the default" -- an empty slot.
  const setAuto = create.setModel(name, '');
  assert.equal(setAuto.outcome, create.OUTCOME.CREATED, setAuto.because);
  assert.equal(plistArgs(name)[7], '', 'an empty Gemini model choice must clear the -m slot');
  assert.ok(setAuto.model && setAuto.model.label && setAuto.model.label !== 'null',
    'the auto (empty) Gemini model must carry a real label');
});

test('#3296: a Gemini create is refused when the runner is missing, and an unknown provider still refuses', () => {
  recorder();
  create.setDryRun(false);
  const r = create.createAgent({ ...BINS, name: 'g-norunner', role: 'pm', provider: 'google', geminiBin: '/nonexistent-gemini' });
  assert.equal(r.outcome, create.OUTCOME.REFUSED);
  assert.match(r.because, /could not find the Gemini runner/);
  const bad = create.createAgent({ ...BINS, name: 'g-prov', role: 'pm', provider: 'moonshot' });
  assert.equal(bad.outcome, create.OUTCOME.REFUSED);
  assert.match(bad.because, /pick a provider/);
});

test('#3296 accounts slice: a Gemini create on a KNOWN account routes to that per-account home; an UNKNOWN account is refused', WIN_LAUNCHD, () => {
  // The accounts slice (engine/geminiaccounts.js) REPLACED the old default-account-only
  // behavior: a supplied account is now VALIDATED, not ignored. A known account routes
  // to its per-account home; an unknown one is refused rather than silently created default.
  recorder();
  create.setDryRun(false);
  // A KNOWN account = a ~/.gemini-<label> dir carrying a stored key file.
  const acctDir = nodePath.join(process.env.AGENT_WORKFORCE_HOME, '.gemini-some-account');
  fs.mkdirSync(acctDir, { recursive: true });
  fs.writeFileSync(nodePath.join(acctDir, '.kosmos-gemini-apikey'), 'AIza-known-key-1234', { mode: 0o600 });
  const out = create.createAgent({ ...BINS, geminiBin: GEMINI_BIN, name: 'g-acct', role: 'pm', provider: 'google', account: acctDir });
  assert.equal(out.outcome, create.OUTCOME.CREATED, out.because);
  assert.equal(plistArgs('g-acct')[8], 'gemini');
  assert.equal(store.readProfile('g-acct').provider, 'google');
  // ⚠️ DISCRIMINATING: the per-account home rides the plist as GEMINI_CLI_HOME = the
  // account dir VERBATIM (the `.gemini` storage append is the reader/birth-writer's
  // job, never the plist's). plistArgs reads ProgramArguments only, so read the whole
  // plist text.
  assert.equal(jobEnv('g-acct', 'GEMINI_CLI_HOME'), acctDir,
    'the per-account gemini home must ride the plist as GEMINI_CLI_HOME = the account dir');
  // The birth settings write landed in the account's `.gemini` STORAGE subdir
  // (geminiStorageHome), NOT the default home and NOT the account root directly.
  assert.ok(fs.existsSync(nodePath.join(acctDir, '.gemini', 'settings.json')),
    'the gemini settings were not written to the per-account .gemini storage dir');

  // And an UNKNOWN account arg is REFUSED (validated now, not silently defaulted).
  const bad = create.createAgent({ ...BINS, geminiBin: GEMINI_BIN, name: 'g-acct-bad', role: 'pm', provider: 'google', account: nodePath.join(process.env.AGENT_WORKFORCE_HOME, '.gemini-nope') });
  assert.equal(bad.outcome, create.OUTCOME.REFUSED);
  assert.match(bad.because, /do not know that Gemini account/);
});

test('#3296: installJob backfills a gemini agent as a GEMINI job on Mac (not claude), the runner read from its profile', WIN_LAUNCHD, () => {
  recorder();
  create.setDryRun(false);
  const made = create.createAgent({ ...BINS, geminiBin: GEMINI_BIN, name: 'g-backfill', role: 'pm', provider: 'google' });
  assert.equal(made.outcome, create.OUTCOME.CREATED, made.because);
  // Simulate the missing-job state installJob (backfill/repair) exists for: remove the
  // plist so jobPresence is 'no' and the backfill path is reached. recordedRunner then
  // falls to profile.provider=google, so the agent's TRUE runner is gemini.
  fs.rmSync(jobfixture.jobPath('g-backfill'), { force: true });   // #5500: the plist, or the unit on Linux
  const r = create.installJob('g-backfill', { ...BINS, geminiBin: GEMINI_BIN });
  assert.equal(r.ok, true, 'installJob must backfill a gemini agent on Mac: ' + r.because);
  assert.ok(fs.existsSync(jobfixture.jobPath('g-backfill')), 'installJob did not write the backfilled job');
  // THE anti-mis-launch assertion: the plist names gemini, NOT claude (writing a claude
  // job for a gemini agent was the exact bug the old root refusal guarded against).
  assert.equal(create.readJob('g-backfill').runner, 'gemini', 'installJob backfilled a gemini agent as the WRONG runner');
});

test('#3296: trustAgentFolder and setAccount guard a gemini agent out of the CLAUDE account path', WIN_TASK_STUB, () => {
  recorder();
  create.setDryRun(false);
  const made = create.createAgent({ ...BINS, geminiBin: GEMINI_BIN, name: 'g-guard', role: 'pm', provider: 'google' });
  assert.equal(made.outcome, create.OUTCOME.CREATED, made.because);

  // trustAgentFolder must take the gemini arm (no claude trust write), proven by the
  // returned runner: a fallthrough into the claude path would return runner:'claude'.
  const t = create.trustAgentFolder('g-guard');
  assert.equal(t.runner, 'gemini', 'trustAgentFolder fell through to the claude path for a gemini agent');
  assert.equal(t.wrote, false, 'a gemini agent needs no claude trust write (it uses --skip-trust)');

  // #3296 accounts slice: setAccount now ROUTES a gemini agent to setGeminiAccount
  // (gemini's own ~/.gemini* world), NOT the CLAUDE accounts path. A claude-shaped dir
  // is therefore an UNKNOWN gemini account -> REFUSE_ACCOUNT, proving the gemini branch
  // ran (a claude-path lookup would also refuse, but the point is it never reaches it:
  // moving BACK to the default with '' would be accepted, which the claude path could
  // not answer for a gemini agent). The old default-account-only refusal is gone.
  const sw = create.setAccount('g-guard', nodePath.join(process.env.AGENT_WORKFORCE_HOME, '.claude-work'));
  assert.equal(sw.outcome, create.OUTCOME.REFUSED);
  assert.equal(sw.because, 'we do not know that account on this computer', 'setAccount did not route a gemini agent to setGeminiAccount');
  // And moving BACK to the default account IS accepted for a gemini agent (a real
  // choice the CLAUDE path could never serve) -- proof the gemini arm owns this now.
  const back = create.setAccount('g-guard', '');
  assert.equal(back.outcome, create.OUTCOME.CREATED, back.because);
  assert.equal(back.account.isDefault, true);
});

test('#3296 accounts slice: setAccount to an EXPLICIT credentialed-default dir writes NO account-env line (configDir null, like createAgentInner)', WIN_TASK_STUB, () => {
  // The internal-consistency guard: setGeminiAccount must apply isDefault->null just as
  // createAgentInner's google arm and setCodexAccount do. Reachable only when the default home is
  // credentialed (unusual), so construct exactly that and assert the plist carries no
  // GEMINI_CLI_HOME (a default agent has none; ~/.gemini would nest storage at ~/.gemini/.gemini).
  recorder();
  create.setDryRun(false);
  const gemini = require('./geminiaccounts');
  const defDir = gemini.defaultDir();
  fs.mkdirSync(defDir, { recursive: true });
  fs.writeFileSync(gemini.keyFile(defDir), 'AIza-default-key-1234', { mode: 0o600 }); // default now lists
  const made = create.createAgent({ ...BINS, geminiBin: GEMINI_BIN, name: 'g-defmove', role: 'pm', provider: 'google' });
  assert.equal(made.outcome, create.OUTCOME.CREATED, made.because);
  const sw = create.setAccount('g-defmove', defDir); // explicit default dir, not the empty string
  assert.equal(sw.outcome, create.OUTCOME.CREATED, sw.because);
  assert.equal(sw.account.isDefault, true);
  const plistText = jobText('g-defmove');
  assert.ok(!plistText.includes('GEMINI_CLI_HOME'), 'a default-account agent must carry NO GEMINI_CLI_HOME (configDir null), not ~/.gemini');
  // Clean up the credentialed default so it does not leak into sibling #3296 default-home tests.
  try { fs.rmSync(gemini.keyFile(defDir), { force: true }); } catch { /* best effort */ }
});

test('#3296: the shipped supervisor launches a gemini agent with yolo, skip-trust, and a pinned model', () => {
  // The launch flags are load-bearing and easy to drop silently: the plan pins the
  // model because the "Auto" router hangs in a tmux pane (measured >1m47s), and yolo
  // is what stops an autonomous agent parking on a tool prompt. Asserted against the
  // supervisor AS SHIPPED (read from disk), so a regression that drops -m or the yolo
  // flag goes red here rather than passing green like the launch-line COUNT check does.
  const script = supervisorText();
  assert.match(script, /GEMINI_MODEL="\$\{MODEL:-gemini-2\.5-flash\}"/,
    'the gemini arm must pin gemini-2.5-flash when the plist model slot is empty');
  assert.ok(script.includes('--approval-mode yolo --skip-trust -m "$GEMINI_MODEL"'),
    'the gemini launch line must pass yolo, skip-trust, and the pinned -m model');
});

test('#3391: a Grok agent is created on the grok runner, recorded, with the right launch vector, brief, and self-report hook file', WIN_LAUNCHD, () => {
  recorder();
  create.setDryRun(false);
  const name = 'grok-kid';
  const out = create.createAgent({ ...BINS, grokBin: GROK_BIN, name, role: 'pm', provider: 'xai' });
  assert.equal(out.outcome, create.OUTCOME.CREATED, out.because);
  // The vector: 0 bash, 1 supervisor, 2 name, 3 workdir, 4 runner-bin, 5 tmux,
  // 6 log, 7 model (empty -> the supervisor pins grok-4.6), 8 runner.
  const args = plistArgs(name);
  assert.equal(args[4], GROK_BIN, 'the runner binary is not the grok path');
  assert.equal(args[7], '', 'the model slot must be written empty so the supervisor can pin the default');
  assert.equal(args[8], 'grok', 'the recorded runner is not grok');
  // Recorded, never inferred: the profile and the birth record both say xai.
  assert.equal(store.readProfile(name).provider, 'xai');
  assert.equal(create.createdLog().slice(-1)[0].provider, 'xai');
  // The brief is written to AGENTS.md (grok's native project-instructions file, the
  // same one codex boots from), never CLAUDE.md.
  const dir = create.workerDir(name);
  assert.ok(fs.existsSync(nodePath.join(dir, 'AGENTS.md')), 'a grok agent got no AGENTS.md to boot from');
  assert.ok(!fs.existsSync(nodePath.join(dir, 'CLAUDE.md')), 'a grok agent must not get its brief in CLAUDE.md');
  assert.equal(create.briefFilename('grok'), 'AGENTS.md');
  assert.ok(create.instructionFile(name).endsWith('AGENTS.md'), 'instructionFile did not resolve AGENTS.md from the recorded grok runner');
  // The birth write reached the DEFAULT grok home's OWN hook file (not a shared
  // settings file, and no auth pre-seed -- the env key suffices): the report hooks
  // point at the grok bridge, so the board reads state from self-reports.
  const hookPath = nodePath.join(create.defaultAgentGrokHome(), 'hooks', 'kosmos-report-bridge.json');
  assert.ok(fs.existsSync(hookPath), 'the grok agent got no report-hook file');
  const s = JSON.parse(fs.readFileSync(hookPath, 'utf8'));
  for (const ev of ['SessionStart', 'UserPromptSubmit', 'Stop', 'StopCancelled', 'StopFailure', 'SessionEnd']) {
    const defs = s.hooks[ev];
    assert.ok(Array.isArray(defs) && defs.some((d) => d.hooks.some((h) => h.command.includes('grok-report-bridge'))),
      `the ${ev} report hook was not wired`);
  }
  // #4006: no Notification hook: under --always-approve it is the turn-end wait, and it got quiet agents restarted.
  assert.equal(s.hooks.Notification, undefined, 'a grok agent was born with a Notification report hook');
  // A Claude model catalogue key cannot be written into a grok launch (cross-vendor guard).
  const badModel = create.setModel(name, 'opus');
  assert.equal(badModel.outcome, create.OUTCOME.REFUSED);
  assert.match(badModel.because, /is a Claude model/);
  // A real free-form grok model id IS accepted and lands in the -m slot.
  const setG = create.setModel(name, 'grok-4.6');
  assert.equal(setG.outcome, create.OUTCOME.CREATED, setG.because);
  assert.equal(plistArgs(name)[7], 'grok-4.6', 'the chosen Grok model was not written to the -m slot');
  // Empty is "let the supervisor pin the default" -- an empty slot with a real label.
  const setAuto = create.setModel(name, '');
  assert.equal(setAuto.outcome, create.OUTCOME.CREATED, setAuto.because);
  assert.equal(plistArgs(name)[7], '', 'an empty Grok model choice must clear the -m slot');
  assert.ok(setAuto.model && setAuto.model.label && setAuto.model.label !== 'null',
    'the auto (empty) Grok model must carry a real label');
});

/* #3568: the Antigravity runner (Google's agy), ON unless AGENT_WORKFORCE_ANTIGRAVITY=0 (Josh, 2026-09-25). */
function withAgyFlag(on, fn) {
  const was = process.env.AGENT_WORKFORCE_ANTIGRAVITY;
  if (on) process.env.AGENT_WORKFORCE_ANTIGRAVITY = '1'; else process.env.AGENT_WORKFORCE_ANTIGRAVITY = '0';
  try { return fn(); } finally { if (was === undefined) delete process.env.AGENT_WORKFORCE_ANTIGRAVITY; else process.env.AGENT_WORKFORCE_ANTIGRAVITY = was; }
}
test('#3568: Gemini on a Google subscription is ON by default: unset means on, only 0 turns it off', () => {
  const was = process.env.AGENT_WORKFORCE_ANTIGRAVITY;
  try {
    delete process.env.AGENT_WORKFORCE_ANTIGRAVITY;
    assert.equal(create.antigravityEnabled(), true, 'unset must mean on (Josh, 2026-09-25 20:57)');
    process.env.AGENT_WORKFORCE_ANTIGRAVITY = '0';
    assert.equal(create.antigravityEnabled(), false, 'CONTROL: 0 turns it off');
    process.env.AGENT_WORKFORCE_ANTIGRAVITY = '1';
    assert.equal(create.antigravityEnabled(), true);
    for (const off of ['false', 'OFF', 'no', ' 0 ']) {   // review round 7: an operator writing false meant off
      process.env.AGENT_WORKFORCE_ANTIGRAVITY = off;
      assert.equal(create.antigravityEnabled(), false, JSON.stringify(off) + ' did not turn it off');
    }
  } finally { if (was === undefined) delete process.env.AGENT_WORKFORCE_ANTIGRAVITY; else process.env.AGENT_WORKFORCE_ANTIGRAVITY = was; }
});
test('#3568: with the flag off, an Antigravity create is refused as an unknown provider, exactly as before', () => {
  recorder();
  create.setDryRun(false);
  const r = withAgyFlag(false, () => create.createAgent({ ...BINS, antigravityBin: AGY_BIN, name: 'agy-off', role: 'pm', provider: 'antigravity' }));
  assert.equal(r.outcome, create.OUTCOME.REFUSED);
  assert.match(r.because, /pick a provider/);
  assert.equal(create.readJob('agy-off'), null, 'a refused create must not write a job');
});
test('#3568: with the flag on, an Antigravity agent is created on the antigravity runner, with AGENTS.md and no Claude trust', WIN_AGY_STANDIN, () => {
  recorder();
  create.setDryRun(false);
  const name = 'agy-kid';
  const out = withAgyFlag(true, () => create.createAgent({ ...BINS, antigravityBin: AGY_BIN, name, role: 'pm', provider: 'antigravity' }));
  assert.equal(out.outcome, create.OUTCOME.CREATED, out.because);
  const args = plistArgs(name);
  assert.equal(args[4], AGY_BIN, 'the runner binary is not the agy path');
  assert.equal(args[7], '', 'no model chosen: the slot stays empty so agy picks its own');
  assert.equal(args[8], 'antigravity', 'the recorded runner is not antigravity');
  assert.equal(store.readProfile(name).provider, 'antigravity');
  const dir = create.workerDir(name);
  assert.ok(fs.existsSync(nodePath.join(dir, 'AGENTS.md')), 'an Antigravity agent got no AGENTS.md');
  assert.ok(!fs.existsSync(nodePath.join(dir, 'CLAUDE.md')), 'an Antigravity agent must not get CLAUDE.md');
  assert.equal(create.recordedRunner(name), 'antigravity');
  // The create-time guard: no Claude folder-trust entry was written for the agy worker folder.
  let cfg = {};
  try { cfg = JSON.parse(fs.readFileSync(nodePath.join(SANDBOX, 'claude.json'), 'utf8')); } catch { /* absent is fine */ }
  const projects = cfg.projects || {};
  assert.ok(!Object.keys(projects).some((k) => k === dir || k === fs.realpathSync(dir)), 'a Claude trust entry was written for an Antigravity agent');
  assert.deepEqual(create.trustAgentFolder(name), { wrote: false, runner: 'antigravity' }, 'trust-and-restart must not write a Claude trust entry');
  const acct = create.setAccount(name, '/somewhere/.claude-x');
  assert.equal(acct.outcome, create.OUTCOME.REFUSED, 'there are no Antigravity accounts to switch to');
  // A Claude catalogue key cannot reach an agy launch; a free-form id lands in the model slot.
  assert.match(create.setModel(name, 'opus').because, /is a Claude model/);
  assert.equal(create.setModel(name, 'gemini-3-pro').outcome, create.OUTCOME.CREATED);
  assert.equal(plistArgs(name)[7], 'gemini-3-pro');
  const auto = create.setModel(name, '');
  assert.equal(plistArgs(name)[7], '');
  assert.equal(auto.model.label, "Gemini's default");
});
test('#3568: an Antigravity create is refused when agy is missing, when an account is given, and on Windows', WIN_AGY_STANDIN, () => {
  recorder();
  create.setDryRun(false);
  // Windows refuses only with its switch OFF (engine/win32agy.js; on by default since #3568's Windows half).
  require('./win32agy').setSwitchForTests(() => false);
  try { withAgyFlag(true, () => {
    const missing = create.createAgent({ ...BINS, antigravityBin: '/nonexistent/agy', name: 'agy-none', role: 'pm', provider: 'antigravity' });
    assert.equal(missing.outcome, create.OUTCOME.REFUSED);
    assert.match(missing.because, /could not find Antigravity/);
    const acct = create.createAgent({ ...BINS, antigravityBin: AGY_BIN, name: 'agy-acct', role: 'pm', provider: 'antigravity', account: '/x/.claude-y' });
    assert.equal(acct.outcome, create.OUTCOME.REFUSED);
    assert.match(acct.because, /signs in to Antigravity in its own window/);
    const win = create.createAgent({ ...BINS, antigravityBin: AGY_BIN, name: 'agy-win', role: 'pm', provider: 'antigravity', platform: 'win32' });
    assert.equal(win.outcome, create.OUTCOME.REFUSED);
    assert.match(win.because, /Windows/);
    // A runnable program under another name would start an agent the board cannot see.
    const renamed = create.createAgent({ ...BINS, antigravityBin: '/bin/pwd', name: 'agy-name', role: 'pm', provider: 'antigravity' });
    assert.equal(renamed.outcome, create.OUTCOME.REFUSED);
    assert.match(renamed.because, /must be named agy/);
    // Windows AND no agy: the Windows reason, not "install it", which would not help.
    const winMissing = create.createAgent({ ...BINS, antigravityBin: '/nonexistent/agy', name: 'agy-win2', role: 'pm', provider: 'antigravity', platform: 'win32' });
    assert.equal(winMissing.outcome, create.OUTCOME.REFUSED);
    assert.match(winMissing.because, /Windows/);
  }); } finally { require('./win32agy').setSwitchForTests(null); }
});
test('#3568: the provider and runner maps round-trip antigravity, and it is a non-Claude runner', () => {
  assert.equal(create.providerRunner('antigravity'), 'antigravity');
  assert.equal(create.runnerProvider('antigravity'), 'antigravity');
  assert.equal(create.isNonClaudeRunner('antigravity'), true);
  assert.equal(create.briefFilename('antigravity'), 'AGENTS.md');
  assert.equal(create.providerLabel('antigravity'), 'Gemini (Google subscription)');   // the menu's word (review round 2)
});
test('#3568: the supervisor launches agy with its documented auto-approve flag, and --model only when one is set', () => {
  const script = supervisorText();
  assert.match(script, /elif \[ "\$RUNNER" = antigravity \]; then/);
  assert.match(script, /_AGY_ARGS=\(--dangerously-skip-permissions\)/);
  assert.match(script, /\[ -n "\$\{MODEL:-\}" \] && _AGY_ARGS\+=\(--model "\$MODEL"\)/);
  assert.match(script, /"\$CLAUDE" "\$\{_AGY_ARGS\[@\]\}"\)" \|\| (?:exit 1|\{ RUN_STARTED=0; exit 1; \})/);   // #4417: inside the pane-id capture
});

/* #3939 slice 3c-3a: Meta Muse agents, behind the Muse switch (musestatus.enabled) and Mac only. */
const MUSE_ONLY_MAC = { skip: process.platform !== 'darwin' && 'Meta Muse agents are Mac only' };
function withMuseFlag(on, fn) {
  const was = process.env.AGENT_WORKFORCE_MUSE;
  process.env.AGENT_WORKFORCE_MUSE = on ? '1' : '0';   // off is =0 since Muse is on by default on a Mac
  try { return fn(); } finally { if (was === undefined) delete process.env.AGENT_WORKFORCE_MUSE; else process.env.AGENT_WORKFORCE_MUSE = was; }
}
test('#3939: with the Muse flag off, a Meta create is refused as an unknown provider, exactly as before', MUSE_ONLY_MAC, () => {
  recorder();
  create.setDryRun(false);
  const r = withMuseFlag(false, () => create.createAgent({ ...BINS, museBin: '/bin/echo', name: 'muse-off', role: 'pm', provider: 'meta' }));
  assert.equal(r.outcome, create.OUTCOME.REFUSED);
  assert.match(r.because, /pick a provider/);
  assert.equal(create.readJob('muse-off'), null, 'a refused create must not write a job');
  // CONTROL: the same create with the flag on is not refused for its provider.
  const on = withMuseFlag(true, () => create.createAgent({ ...BINS, museBin: '/bin/echo', name: 'muse-on', role: 'pm', provider: 'meta' }));
  assert.equal(on.outcome, create.OUTCOME.CREATED, on.because);
});
test('#3939: the Muse flag is Mac only: on another platform a Meta create is refused even with it set', MUSE_ONLY_MAC, () => {
  recorder();
  create.setDryRun(false);
  const r = withMuseFlag(true, () => create.createAgent({ ...BINS, museBin: '/bin/echo', name: 'muse-lnx', role: 'pm', provider: 'meta', platform: 'linux' }));
  assert.equal(r.outcome, create.OUTCOME.REFUSED);
  assert.match(r.because, /pick a provider/);
});
/* kosmos#5953 slice 5: on Windows the provider gate (museEnabled(opts.platform), create.js) follows the Windows switch.
   Asked of the gate itself, not through a Windows create: on a Mac a win32 create runs the Windows start path for real
   (it installed a supervisor runtime into the working folder when this arm first did that). The Windows create itself
   is proved on a Windows computer with the switch on (Homer's run on a served build). */
test('kosmos#5953 slice 5: the Meta provider gate is open on Windows only with the Windows switch on', () => {
  const was = { w: process.env.AGENT_WORKFORCE_MUSE_WINDOWS, m: process.env.AGENT_WORKFORCE_MUSE };
  try {
    delete process.env.AGENT_WORKFORCE_MUSE; delete process.env.AGENT_WORKFORCE_MUSE_WINDOWS;
    assert.equal(create.museEnabled('win32'), false, 'open on Windows with the switch off');
    process.env.AGENT_WORKFORCE_MUSE_WINDOWS = '1';
    assert.equal(create.museEnabled('win32'), true, 'shut on Windows with the switch on');
    assert.equal(create.museEnabled('linux'), false, 'CONTROL: the switch opened Linux');
    process.env.AGENT_WORKFORCE_MUSE = '0';
    assert.equal(create.museEnabled('win32'), false, 'AGENT_WORKFORCE_MUSE=0 did not shut it on Windows');
  } finally {
    if (was.w === undefined) delete process.env.AGENT_WORKFORCE_MUSE_WINDOWS; else process.env.AGENT_WORKFORCE_MUSE_WINDOWS = was.w;
    if (was.m === undefined) delete process.env.AGENT_WORKFORCE_MUSE; else process.env.AGENT_WORKFORCE_MUSE = was.m;
  }
  // The gate is the one the provider check asks (a second spelling of the check would make this arm prove nothing).
  const src = require('node:fs').readFileSync(require('node:path').join(__dirname, 'create.js'), 'utf8');
  assert.match(src, /provider === 'meta' && museEnabled\(opts && opts\.platform\)/);
});
test('#3939: with the flag on, a Meta agent is created on the muse runner, with AGENTS.md, no model and no Claude trust', MUSE_ONLY_MAC, () => {
  recorder();
  create.setDryRun(false);
  const name = 'muse-kid';
  const out = withMuseFlag(true, () => create.createAgent({ ...BINS, museBin: '/bin/echo', name, role: 'pm', provider: 'meta' }));
  assert.equal(out.outcome, create.OUTCOME.CREATED, out.because);
  const args = plistArgs(name);
  assert.equal(args[4], '/bin/echo', 'the runner binary is not the muse path');
  assert.equal(args[7], '', 'Muse picks its own model: the slot stays empty');
  assert.equal(args[8], 'muse', 'the recorded runner is not muse');
  assert.equal(store.readProfile(name).provider, 'meta');
  const dir = create.workerDir(name);
  assert.ok(fs.existsSync(nodePath.join(dir, 'AGENTS.md')), 'a Muse agent got no AGENTS.md');
  assert.ok(!fs.existsSync(nodePath.join(dir, 'CLAUDE.md')), 'a Muse agent must not get CLAUDE.md');
  assert.equal(create.recordedRunner(name), 'muse');
  let cfg = {};
  try { cfg = JSON.parse(fs.readFileSync(nodePath.join(SANDBOX, 'claude.json'), 'utf8')); } catch { /* absent is fine */ }
  const projects = cfg.projects || {};
  assert.ok(!Object.keys(projects).some((k) => k === dir || k === fs.realpathSync(dir)), 'a Claude trust entry was written for a Muse agent');
  assert.deepEqual(create.trustAgentFolder(name), { wrote: false, runner: 'muse' });
  assert.match(create.setAccount(name, '/somewhere/.claude-x').because, /Muse sign-in on this computer/);
  // A model is refused on a Muse agent, including a Claude one (which the Claude arm would otherwise write).
  assert.match(create.setModel(name, 'opus').because, /picks its own model/);
  assert.match(create.setModel(name, 'muse-spark-1.3').because, /picks its own model/);
  assert.equal(plistArgs(name)[7], '', 'a refused model must not reach the job');
});
test('#3939: a Meta create is refused when Muse Code is missing, when an account or a model is given', MUSE_ONLY_MAC, () => {
  recorder();
  create.setDryRun(false);
  withMuseFlag(true, () => {
    const missing = create.createAgent({ ...BINS, museBin: '/nonexistent/muse', name: 'muse-none', role: 'pm', provider: 'meta' });
    assert.equal(missing.outcome, create.OUTCOME.REFUSED);
    assert.match(missing.because, /Muse Code is not on this computer yet.*never start.*Install it in Settings, AI Models/);   // #6004: Settings installs it
    const acct = create.createAgent({ ...BINS, museBin: '/bin/echo', name: 'muse-acct', role: 'pm', provider: 'meta', account: '/x/.claude-y' });
    assert.equal(acct.outcome, create.OUTCOME.REFUSED);
    assert.match(acct.because, /Muse sign-in on this computer/);
    const mdl = create.createAgent({ ...BINS, museBin: '/bin/echo', name: 'muse-mdl', role: 'pm', provider: 'meta', model: 'muse-spark-1.3' });
    assert.equal(mdl.outcome, create.OUTCOME.REFUSED);
    assert.match(mdl.because, /picks its own model/);
    // An empty model is "let Muse pick", not a choice.
    const auto = create.createAgent({ ...BINS, museBin: '/bin/echo', name: 'muse-auto', role: 'pm', provider: 'meta', model: '' });
    assert.equal(auto.outcome, create.OUTCOME.CREATED, auto.because);
  });
  for (const n of ['muse-none', 'muse-acct', 'muse-mdl']) assert.equal(create.readJob(n), null, n + ': a refused create must not write a job');
});
test('#3939: installJob keeps a Muse agent on muse, and refuses it with the flag off or with an account', MUSE_ONLY_MAC, () => {
  recorder();
  create.setDryRun(false);
  fs.mkdirSync(create.workerDir('muse-inst'), { recursive: true });
  const off = withMuseFlag(false, () => create.installJob('muse-inst', { ...BINS, museBin: '/bin/echo', runner: 'muse' }));
  assert.equal(off.ok, false);
  assert.match(off.because, /not switched on/);
  const acct = withMuseFlag(true, () => create.installJob('muse-inst', { ...BINS, museBin: '/bin/echo', runner: 'muse', configDir: '/x/.claude-y' }));
  assert.equal(acct.ok, false);
  assert.match(acct.because, /Muse sign-in/);
  // CONTROL: flag on, no account: the job is written, on the muse runner.
  const ok = withMuseFlag(true, () => create.installJob('muse-inst', { ...BINS, museBin: '/bin/echo', runner: 'muse' }));
  assert.equal(ok.ok, true, ok.because);
  assert.equal(plistArgs('muse-inst')[8], 'muse', 'a repaired Muse agent must stay on muse, never fall back to claude');
});
test('#3939: the provider and runner maps round-trip meta and muse, and muse is a non-Claude runner', () => {
  assert.equal(create.providerRunner('meta'), 'muse');
  assert.equal(create.runnerProvider('muse'), 'meta');
  assert.equal(create.isNonClaudeRunner('muse'), true);
  assert.equal(create.briefFilename('muse'), 'AGENTS.md');
  assert.equal(create.providerLabel('meta'), 'Meta Muse');
});
test('#3939: the supervisor runs the Muse front under node, in the agent folder, with the report bridge', () => {
  const script = supervisorText();
  assert.match(script, /elif \[ "\$RUNNER" = muse \]; then/);
  assert.match(script, /"\$NODE_BIN" "\$_eng\/musefront\.js" "\$WORKDIR" \|\| exit 1/);
  // Run against the real script, with a fake tmux: supervisor.muse-launch-3939.test.js.
});

test('#3391: a Grok create is refused when the runner is missing', () => {
  recorder();
  create.setDryRun(false);
  const r = create.createAgent({ ...BINS, name: 'gk-norunner', role: 'pm', provider: 'xai', grokBin: '/nonexistent-grok' });
  assert.equal(r.outcome, create.OUTCOME.REFUSED);
  assert.match(r.because, /could not find the Grok runner/);
});

test('#3391 accounts slice: a Grok create on a KNOWN account routes to that per-account home; an UNKNOWN account is refused', WIN_LAUNCHD, () => {
  // The accounts slice (engine/grokaccounts.js) REPLACED the default-account-only
  // behavior: a supplied account is VALIDATED. grok's home (GROK_HOME) is read verbatim,
  // so the account dir rides the plist and the hook write with no transform.
  recorder();
  create.setDryRun(false);
  const acctDir = nodePath.join(process.env.AGENT_WORKFORCE_HOME, '.grok-some-account');
  fs.mkdirSync(acctDir, { recursive: true });
  fs.writeFileSync(nodePath.join(acctDir, '.kosmos-grok-apikey'), 'xai-known-key-5678', { mode: 0o600 });
  const out = create.createAgent({ ...BINS, grokBin: GROK_BIN, name: 'gk-acct', role: 'pm', provider: 'xai', account: acctDir });
  assert.equal(out.outcome, create.OUTCOME.CREATED, out.because);
  assert.equal(plistArgs('gk-acct')[8], 'grok');
  assert.equal(store.readProfile('gk-acct').provider, 'xai');
  // The per-account home rides the plist as GROK_HOME = the account dir verbatim.
  assert.equal(jobEnv('gk-acct', 'GROK_HOME'), acctDir,
    'the per-account grok home must ride the plist as GROK_HOME = the account dir');
  // The birth hook write landed in the ACCOUNT home (GROK_HOME is verbatim, no subdir).
  assert.ok(fs.existsSync(nodePath.join(acctDir, 'hooks', 'kosmos-report-bridge.json')),
    'the grok report hooks were not written to the per-account home');

  // An UNKNOWN account arg is REFUSED (validated now, not silently defaulted).
  const bad = create.createAgent({ ...BINS, grokBin: GROK_BIN, name: 'gk-acct-bad', role: 'pm', provider: 'xai', account: nodePath.join(process.env.AGENT_WORKFORCE_HOME, '.grok-nope') });
  assert.equal(bad.outcome, create.OUTCOME.REFUSED);
  assert.match(bad.because, /do not know that Grok account/);
});

test('#3391: installJob backfills a grok agent as a GROK job on Mac (not claude), the runner read from its profile', WIN_LAUNCHD, () => {
  recorder();
  create.setDryRun(false);
  const made = create.createAgent({ ...BINS, grokBin: GROK_BIN, name: 'gk-backfill', role: 'pm', provider: 'xai' });
  assert.equal(made.outcome, create.OUTCOME.CREATED, made.because);
  fs.rmSync(jobfixture.jobPath('gk-backfill'), { force: true });   // #5500: the plist, or the unit on Linux
  const r = create.installJob('gk-backfill', { ...BINS, grokBin: GROK_BIN });
  assert.equal(r.ok, true, 'installJob must backfill a grok agent on Mac: ' + r.because);
  assert.ok(fs.existsSync(jobfixture.jobPath('gk-backfill')), 'installJob did not write the backfilled job');
  assert.equal(create.readJob('gk-backfill').runner, 'grok', 'installJob backfilled a grok agent as the WRONG runner');
});

test('#3391: trustAgentFolder and setAccount guard a grok agent out of the CLAUDE account path', WIN_TASK_STUB, () => {
  recorder();
  create.setDryRun(false);
  const made = create.createAgent({ ...BINS, grokBin: GROK_BIN, name: 'gk-guard', role: 'pm', provider: 'xai' });
  assert.equal(made.outcome, create.OUTCOME.CREATED, made.because);
  const t = create.trustAgentFolder('gk-guard');
  assert.equal(t.runner, 'grok', 'trustAgentFolder fell through to the claude path for a grok agent');
  assert.equal(t.wrote, false, 'a grok agent needs no claude trust write (it uses --trust)');
  // #3391 accounts slice: setAccount now routes a grok agent to setGrokAccount (grok's
  // own ~/.grok* world), NOT the CLAUDE path. An unknown dir -> REFUSE_ACCOUNT; moving
  // back to the default is accepted (a choice the claude path could never serve here).
  const sw = create.setAccount('gk-guard', nodePath.join(process.env.AGENT_WORKFORCE_HOME, '.claude-work'));
  assert.equal(sw.outcome, create.OUTCOME.REFUSED);
  assert.equal(sw.because, 'we do not know that account on this computer', 'setAccount did not route a grok agent to setGrokAccount');
  const back = create.setAccount('gk-guard', '');
  assert.equal(back.outcome, create.OUTCOME.CREATED, back.because);
  assert.equal(back.account.isDefault, true);
});

test('#3391: the shipped supervisor launches a grok agent with bypass, always-approve, trust, a pinned model, and no fleet Claude hooks', () => {
  // The launch flags are load-bearing and easy to drop silently. Asserted against the
  // supervisor AS SHIPPED (read from disk), so a regression that drops a flag or the
  // GROK_CLAUDE_HOOKS_ENABLED guard goes red here rather than passing green like the
  // launch-line COUNT check does.
  const script = supervisorText();
  assert.match(script, /GROK_MODEL="\$\{MODEL:-grok-4\.6\}"/,
    'the grok arm must pin grok-4.6 when the plist model slot is empty');
  assert.ok(script.includes('--permission-mode bypassPermissions --always-approve --trust -m "$GROK_MODEL"'),
    'the grok launch line must pass bypassPermissions, always-approve, trust, and the pinned -m model');
  assert.ok(script.includes('-e "GROK_CLAUDE_HOOKS_ENABLED=0"'),
    'the grok launch must set GROK_CLAUDE_HOOKS_ENABLED=0 so the agent does not run the fleet ~/.claude hooks via claude-compat');
});

test('#4426 #4446 #9897: the Mac grok launch sets the ten cells of win32keyed GROK_COMPAT_OFF plus the eight in grokcompat.js', () => {
  // Without these a grok agent loads the person's own ~/.claude/CLAUDE.md, skills, rules and MCP
  // servers on top of its AGENTS.md. Two launch sites carry the lists (the supervisor's grok arm
  // and win32keyed.js turnEnv). Both set the ten plus the eight in grokcompat.js (#9897, #10222); this pins the
  // Mac launcher to exactly that (win32keyed.grokrest-10222.test.js pins turnEnv): a cell added to or dropped from
  // either list, and not the launcher, goes red.
  const script = supervisorText();
  const arm = script.slice(script.indexOf('GROK_MODEL="${MODEL:-grok-4.6}"'));
  const launch = arm.slice(0, arm.indexOf('"$CLAUDE" --permission-mode bypassPermissions --always-approve --trust'));
  const onMac = {};
  for (const m of launch.matchAll(/-e "(GROK_[A-Z]+_[A-Z]+_ENABLED)=([^"]*)"/g)) onMac[m[1]] = m[2];
  const { GROK_COMPAT_OFF } = require('./win32keyed');
  const { GROK_COMPAT_OFF_REST } = require('./grokcompat');
  assert.deepEqual(onMac, { ...GROK_COMPAT_OFF, ...GROK_COMPAT_OFF_REST });
  for (const vendor of ['CLAUDE', 'CURSOR']) {   // #4446: both vendor families grok reads by default
    for (const cell of ['HOOKS', 'AGENTS', 'RULES', 'SKILLS', 'MCPS']) {
      assert.ok(`GROK_${vendor}_${cell}_ENABLED` in onMac, `the grok launch must turn off ${vendor.toLowerCase()}'s ${cell.toLowerCase()} cell`);
    }
  }
});

test('kosmos#9897: the Mac grok launch turns off all eighteen cells grok names, and the two lists share none', () => {
  // grok's binary names three families times six cells. The eight the first list leaves out (two SESSIONS, the
  // Codex family) do nothing today (measured closed, grok 1.0.100); they are off before a grok update wires them.
  const script = supervisorText();
  const arm = script.slice(script.indexOf('GROK_MODEL="${MODEL:-grok-4.6}"'));
  const launch = arm.slice(0, arm.indexOf('"$CLAUDE" --permission-mode bypassPermissions --always-approve --trust'));
  const onMac = {};
  for (const m of launch.matchAll(/-e "(GROK_[A-Z]+_[A-Z]+_ENABLED)=([^"]*)"/g)) {
    assert.ok(!(m[1] in onMac), `${m[1]} is set twice; tmux keeps the last, so the first is a lie`);
    onMac[m[1]] = m[2];
  }
  const want = [];
  for (const vendor of ['CLAUDE', 'CURSOR', 'CODEX']) {
    for (const cell of ['SKILLS', 'RULES', 'AGENTS', 'MCPS', 'HOOKS', 'SESSIONS']) want.push(`GROK_${vendor}_${cell}_ENABLED`);
  }
  assert.deepEqual(Object.keys(onMac).sort(), want.sort());
  for (const k of want) assert.equal(onMac[k], k === 'GROK_CLAUDE_HOOKS_ENABLED' ? '0' : 'false', k);
  const { GROK_COMPAT_OFF } = require('./win32keyed');
  const { GROK_COMPAT_OFF_REST } = require('./grokcompat');
  assert.deepEqual(Object.keys(GROK_COMPAT_OFF).filter((k) => k in GROK_COMPAT_OFF_REST), []);
  assert.equal(Object.keys(GROK_COMPAT_OFF).length + Object.keys(GROK_COMPAT_OFF_REST).length, 18);
  // The launch is one bash array: an entry glued to its neighbour, or a lost closing bracket, is a launcher that
  // does not parse or sets a different name, and the name-by-name read above cannot see either.
  const block = launch.slice(launch.indexOf('PANE_ENV+=('), launch.lastIndexOf(')') + 1);
  assert.match(block, /^PANE_ENV\+=\( \\\n(?: +-e "[A-Z_]+=[a-z0-9]+"(?: -e "[A-Z_]+=[a-z0-9]+")?(?: \\)?\n)+ +\)$/, 'every entry is -e "NAME=value", one or two to a line');
  // The launcher is the Mac and Linux launch and Windows has no /bin/bash (the first run of this on the Windows
  // runner died on ENOENT), so the parse check runs where the launcher runs. The shape check above runs everywhere.
  if (process.platform !== 'win32') require('node:child_process').execFileSync('/bin/bash', ['-n', require('node:path').join(__dirname, '..', 'bin', 'agent-supervisor.sh')]);
});

test('kosmos#9897: the Mac grok launch turns Grok subagents off, the one thing measured to keep ~/.claude/agents out of a request', () => {
  // From grok 1.0.77 a subagent file in the person's ~/.claude/agents has its name and description sent with every
  // request and no compat cell gates it (engine/grokcompat.js). Asserted against the launcher as shipped.
  const script = supervisorText();
  const arm = script.slice(script.indexOf('GROK_MODEL="${MODEL:-grok-4.6}"'));
  const launch = arm.slice(0, arm.indexOf('"$CLAUDE" --permission-mode bypassPermissions --always-approve --trust'));
  const { GROK_AGENT_OFF } = require('./grokcompat');
  assert.deepEqual({ ...GROK_AGENT_OFF }, { GROK_SUBAGENTS: '0' });
  const set = [...launch.matchAll(/-e "GROK_SUBAGENTS=([^"]*)"/g)].map((m) => m[1]);
  assert.deepEqual(set, ['0'], 'set once, to 0: tmux keeps the last of two, and any other spelling is unmeasured');
  // CONTROL: the other runners' launches do not carry it (it is grok's variable, and the slice above is the grok arm).
  assert.equal([...script.matchAll(/-e "GROK_SUBAGENTS=/g)].length, 1);
});

test('#245: openai refuses a model choice, an account choice, a missing runner, and an unknown provider refuses outright', () => {
  recorder();
  create.setDryRun(false);
  const base = { ...BINS, codexBin: CODEX_BIN, role: 'pm', provider: 'openai' };
  // #2140: a Claude model key is refused for OpenAI (cross-vendor guard), where
  // the old #245 boundary refused ANY model. A real OpenAI model is accepted
  // (covered in the create/openai-model test below and the '#245 created' test).
  let r = create.createAgent({ ...base, name: 'x-model', model: 'opus' });
  assert.equal(r.outcome, create.OUTCOME.REFUSED);
  assert.match(r.because, /is a Claude model/);
  // #540 lifted the account refusal: an OpenAI account is a directory with
  // codex's sign-in in it, and a Claude directory is not one of those.
  r = create.createAgent({ ...base, name: 'x-acct', account: '/some/claude/dir' });
  assert.equal(r.outcome, create.OUTCOME.REFUSED);
  assert.match(r.because, /do not know that OpenAI account/);
  r = create.createAgent({ ...base, name: 'x-norunner', codexBin: '/nonexistent-codex' });
  assert.equal(r.outcome, create.OUTCOME.REFUSED);
  assert.match(r.because, /could not find the OpenAI runner/);
  r = create.createAgent({ ...BINS, name: 'x-prov', role: 'pm', provider: 'closedai' });
  assert.equal(r.outcome, create.OUTCOME.REFUSED);
  assert.match(r.because, /pick a provider/);
});

test('#2140: an OpenAI agent can be CREATED on a chosen model, empty means auto, a bad id is refused', WIN_LAUNCHD, () => {
  recorder();
  create.setDryRun(false);
  const codexHome = mkTemp('codex-home-2140-');
  process.env.AGENT_WORKFORCE_CODEX_HOME = codexHome;
  const base = { ...BINS, codexBin: CODEX_BIN, role: 'pm', provider: 'openai' };
  try {
    // A real OpenAI model id lands in the -m slot (index 7), runner codex (8).
    const chosen = create.createAgent({ ...base, name: 'oa-model', model: 'gpt-5-codex' });
    assert.equal(chosen.outcome, create.OUTCOME.CREATED, chosen.because);
    const a = plistArgs('oa-model');
    assert.equal(a[7], 'gpt-5-codex', 'the chosen OpenAI model was not written to the -m slot');
    assert.equal(a[8], 'codex');

    // Empty model is "Let OpenAI choose" -- an empty slot, codex's own default.
    const auto = create.createAgent({ ...base, name: 'oa-auto', model: '' });
    assert.equal(auto.outcome, create.OUTCOME.CREATED, auto.because);
    assert.equal(plistArgs('oa-auto')[7], '', 'an empty model must leave the -m slot empty (auto)');

    // Omitting the model entirely is also auto (unchanged from before #2140).
    const none = create.createAgent({ ...base, name: 'oa-none' });
    assert.equal(none.outcome, create.OUTCOME.CREATED, none.because);
    assert.equal(plistArgs('oa-none')[7], '');

    // A malformed id (spaces, a slash) is refused before it can reach the launch argv.
    const bad = create.createAgent({ ...base, name: 'oa-bad', model: 'gpt 5/../x' });
    assert.equal(bad.outcome, create.OUTCOME.REFUSED);
    assert.match(bad.because, /valid OpenAI model name/);
  } finally {
    delete process.env.AGENT_WORKFORCE_CODEX_HOME;
  }
});

test('#2245: a codex agent boots its brief from AGENTS.md (with the doctrine), a claude agent from CLAUDE.md', () => {
  recorder();
  create.setDryRun(false);
  const codexHome = mkTemp('codex-home-2245-');
  process.env.AGENT_WORKFORCE_CODEX_HOME = codexHome;
  const instructions = require('./instructions');
  try {
    // A codex/OpenAI agent's brief is written to AGENTS.md -- the file codex
    // actually boots from -- not CLAUDE.md, which it never reads (#2245: before
    // this, a codex agent got neither the doctrine nor its project folder path).
    const oa = create.createAgent({ ...BINS, codexBin: CODEX_BIN, role: 'pm', provider: 'openai', name: 'oa-brief' });
    assert.equal(oa.outcome, create.OUTCOME.CREATED, oa.because);
    const oaDir = create.workerDir('oa-brief');
    assert.ok(fs.existsSync(nodePath.join(oaDir, 'AGENTS.md')), 'a codex agent got no AGENTS.md to boot from');
    assert.ok(!fs.existsSync(nodePath.join(oaDir, 'CLAUDE.md')), 'a codex agent must not get its brief in CLAUDE.md (it never reads it)');
    // The "where your files go" doctrine reached the file the agent actually reads.
    assert.match(fs.readFileSync(nodePath.join(oaDir, 'AGENTS.md'), 'utf8'), /Where the files you make go/,
      'the doctrine did not reach the codex brief -- the whole #2245 point');
    // #4467: the tab rule reaches a Codex agent's AGENTS.md too, not only a Claude CLAUDE.md.
    assert.match(fs.readFileSync(nodePath.join(oaDir, 'AGENTS.md'), 'utf8'), /Close every browser tab or window you open/,
      'the close-your-tabs rule did not reach the codex brief');
    // The runner->filename mapping and both resolvers agree.
    assert.equal(create.briefFilename('codex'), 'AGENTS.md');
    assert.equal(create.briefFilename('claude'), 'CLAUDE.md');
    assert.ok(create.instructionFile('oa-brief').endsWith('AGENTS.md'), 'instructionFile did not resolve AGENTS.md from the recorded codex runner');
    // fileFor is what the re-tell/refresh path (projects block, doctrine heal)
    // uses, so this is what carries the per-project block to the codex agent.
    assert.ok(instructions.fileFor('oa-brief').endsWith('AGENTS.md'), 'instructions.fileFor did not route a codex agent to AGENTS.md');

    // A claude agent is unchanged: brief in CLAUDE.md, no AGENTS.md.
    const cl = create.createAgent({ ...BINS, role: 'pm', name: 'cl-brief' });
    assert.equal(cl.outcome, create.OUTCOME.CREATED, cl.because);
    const clDir = create.workerDir('cl-brief');
    assert.ok(fs.existsSync(nodePath.join(clDir, 'CLAUDE.md')), 'a claude agent lost its CLAUDE.md');
    assert.ok(!fs.existsSync(nodePath.join(clDir, 'AGENTS.md')), 'a claude agent must not get an AGENTS.md');
    assert.ok(create.instructionFile('cl-brief').endsWith('CLAUDE.md'), 'a claude agent must still resolve CLAUDE.md');
    assert.ok(instructions.fileFor('cl-brief').endsWith('CLAUDE.md'), 'fileFor must still route a claude agent to CLAUDE.md');
  } finally {
    delete process.env.AGENT_WORKFORCE_CODEX_HOME;
  }
});

test('#2245: a provider switch MOVES the brief to the file the new runner boots from, both directions', WIN_TASK_STUB, () => {
  recorder();
  create.setDryRun(false);
  const codexHome = mkTemp('codex-home-2245sw-');
  process.env.AGENT_WORKFORCE_CODEX_HOME = codexHome;
  // Signed in, or the switch TO openai is refused (#1211), and then nothing
  // moves and this test would pass for the wrong reason.
  fs.writeFileSync(nodePath.join(codexHome, 'auth.json'),
    JSON.stringify({ auth_mode: 'apikey', OPENAI_API_KEY: 'sk-proj-testtesttesttest2245SW' }), 'utf8');
  try {
    // --- claude-born, switched to openai: CLAUDE.md must MOVE to AGENTS.md ---
    const a = 'brief-mover-a';
    assert.equal(create.createAgent({ ...BINS, codexBin: CODEX_BIN, name: a, role: 'pm' }).outcome,
      create.OUTCOME.CREATED);
    const aDir = create.workerDir(a);
    const bornClaude = fs.readFileSync(nodePath.join(aDir, 'CLAUDE.md'), 'utf8');
    assert.match(bornClaude, /Where the files you make go/, 'the born claude brief lacked the doctrine to begin with');

    const swA = create.setProvider(a, 'openai', { ...BINS, codexBin: CODEX_BIN });
    assert.equal(swA.outcome, create.OUTCOME.CREATED, swA.because);
    assert.ok(fs.existsSync(nodePath.join(aDir, 'AGENTS.md')),
      'codex agent has no AGENTS.md after the switch -- it boots with no brief (the #2245 switch regression)');
    assert.ok(!fs.existsSync(nodePath.join(aDir, 'CLAUDE.md')),
      'the old CLAUDE.md was left behind as an orphan after switching to codex');
    // MOVED, not regenerated: the exact bytes the agent had are what it keeps,
    // so any per-project block already in the brief survives the switch.
    assert.equal(fs.readFileSync(nodePath.join(aDir, 'AGENTS.md'), 'utf8'), bornClaude,
      'the brief was regenerated rather than moved, so a per-project block already in it would be lost');
    // And the resolvers now agree with the file on disk (no split-brain).
    assert.ok(require('./instructions').fileFor(a).endsWith('AGENTS.md'));

    // --- and back: openai -> anthropic must MOVE AGENTS.md to CLAUDE.md ---
    const backA = create.setProvider(a, 'anthropic', { ...BINS, codexBin: CODEX_BIN });
    assert.equal(backA.outcome, create.OUTCOME.CREATED, backA.because);
    assert.ok(fs.existsSync(nodePath.join(aDir, 'CLAUDE.md')),
      'claude agent has no CLAUDE.md after switching back -- the codex->claude brief-loss regression #2245 closes');
    assert.ok(!fs.existsSync(nodePath.join(aDir, 'AGENTS.md')),
      'the AGENTS.md was left behind as an orphan after switching back to claude');
    assert.ok(require('./instructions').fileFor(a).endsWith('CLAUDE.md'));

    // --- codex-born, switched to anthropic: AGENTS.md must MOVE to CLAUDE.md ---
    // This is the cleaner statement of the regression: before #2245 a codex
    // agent's brief was in CLAUDE.md, so a switch to claude found it; now it is
    // in AGENTS.md, so without the move the switched claude agent boots empty.
    const b = 'brief-mover-b';
    assert.equal(create.createAgent({ ...BINS, codexBin: CODEX_BIN, name: b, role: 'pm', provider: 'openai' }).outcome,
      create.OUTCOME.CREATED);
    const bDir = create.workerDir(b);
    const bornCodex = fs.readFileSync(nodePath.join(bDir, 'AGENTS.md'), 'utf8');
    const swB = create.setProvider(b, 'anthropic', { ...BINS, codexBin: CODEX_BIN });
    assert.equal(swB.outcome, create.OUTCOME.CREATED, swB.because);
    assert.ok(fs.existsSync(nodePath.join(bDir, 'CLAUDE.md')), 'the codex-born brief did not move to CLAUDE.md on the switch to claude');
    assert.ok(!fs.existsSync(nodePath.join(bDir, 'AGENTS.md')), 'the codex-born AGENTS.md was orphaned on the switch to claude');
    assert.equal(fs.readFileSync(nodePath.join(bDir, 'CLAUDE.md'), 'utf8'), bornCodex,
      'the codex-born brief was regenerated rather than moved on the switch');

    // --- no-clobber: a folder that already holds BOTH briefs must lose neither
    // A connected agent lives in the person's own folder, which can hold both
    // CLAUDE.md and AGENTS.md. The switch must NOT overwrite the destination:
    // if it exists, the new runner already has a brief and the old file is the
    // user's to keep. Overwriting would be silent data loss.
    const c = 'brief-mover-c';
    assert.equal(create.createAgent({ ...BINS, codexBin: CODEX_BIN, name: c, role: 'pm' }).outcome,
      create.OUTCOME.CREATED);
    const cDir = create.workerDir(c);
    const USER_AGENTS = 'USER OWN AGENTS BRIEF - do not clobber';
    fs.writeFileSync(nodePath.join(cDir, 'AGENTS.md'), USER_AGENTS, 'utf8');
    const bornClaudeC = fs.readFileSync(nodePath.join(cDir, 'CLAUDE.md'), 'utf8');
    const swC = create.setProvider(c, 'openai', { ...BINS, codexBin: CODEX_BIN });
    assert.equal(swC.outcome, create.OUTCOME.CREATED, swC.because);
    assert.equal(fs.readFileSync(nodePath.join(cDir, 'AGENTS.md'), 'utf8'), USER_AGENTS,
      'the switch overwrote the user\'s existing AGENTS.md -- silent data loss');
    assert.equal(fs.readFileSync(nodePath.join(cDir, 'CLAUDE.md'), 'utf8'), bornClaudeC,
      'the untouched CLAUDE.md should remain the user\'s file, not be moved onto an existing destination');

    // The same no-clobber, the OTHER direction: a codex-born folder that also
    // holds a user CLAUDE.md, switched to claude, must not lose the AGENTS.md.
    const d = 'brief-mover-d';
    assert.equal(create.createAgent({ ...BINS, codexBin: CODEX_BIN, name: d, role: 'pm', provider: 'openai' }).outcome,
      create.OUTCOME.CREATED);
    const dDir = create.workerDir(d);
    const USER_CLAUDE = 'USER OWN CLAUDE BRIEF - do not clobber';
    fs.writeFileSync(nodePath.join(dDir, 'CLAUDE.md'), USER_CLAUDE, 'utf8');
    const bornCodexD = fs.readFileSync(nodePath.join(dDir, 'AGENTS.md'), 'utf8');
    const swD = create.setProvider(d, 'anthropic', { ...BINS, codexBin: CODEX_BIN });
    assert.equal(swD.outcome, create.OUTCOME.CREATED, swD.because);
    assert.equal(fs.readFileSync(nodePath.join(dDir, 'CLAUDE.md'), 'utf8'), USER_CLAUDE,
      'the switch overwrote the user\'s existing CLAUDE.md -- silent data loss (reverse direction)');
    assert.equal(fs.readFileSync(nodePath.join(dDir, 'AGENTS.md'), 'utf8'), bornCodexD,
      'the untouched AGENTS.md should remain the user\'s file, not be moved onto an existing destination');
  } finally {
    delete process.env.AGENT_WORKFORCE_CODEX_HOME;
  }
});

test('#246: the switch rewrites only the launch, both directions, and drops what cannot cross', WIN_TASK_STUB, () => {
  recorder();
  create.setDryRun(false);
  const codexHome = mkTemp('codex-home-sw-');
  process.env.AGENT_WORKFORCE_CODEX_HOME = codexHome;
  /* 🛑 SIGNED IN, AND THIS LINE IS THE BUG THIS TEST USED TO ASSERT (#1211).
     Without it the home is empty, and the switch used to SUCCEED into it: a
     "OpenAI it is" answer and a restart onto a runner that cannot
     authenticate. Josh met that twice and reported it as "switching does not
     actually work and the agent does not respond". The refusal arm at the end
     of this test is the empty-home case, kept deliberately rather than
     deleted. */
  fs.writeFileSync(nodePath.join(codexHome, 'auth.json'),
    JSON.stringify({ auth_mode: 'apikey', OPENAI_API_KEY: 'sk-proj-testtesttesttestSWCH' }), 'utf8');
  // Not 'switcher': line ~2460 already owns that name in this shared sandbox.
  const name = 'provider-hopper';
  // Born on Claude, with a model choice, so the switch has something to drop.
  const out = create.createAgent({ ...BINS, codexBin: CODEX_BIN, name, role: 'pm', model: 'opus' });
  assert.equal(out.outcome, create.OUTCOME.CREATED, out.because);
  const idBefore = store.readProfile(name).id;

  // Claude -> OpenAI: runner codex, model and account dropped and REPORTED.
  const sw = create.setProvider(name, 'openai', { ...BINS, codexBin: CODEX_BIN });
  delete process.env.AGENT_WORKFORCE_CODEX_HOME;
  assert.equal(sw.outcome, create.OUTCOME.CREATED, sw.because);
  assert.equal(sw.provider, 'openai');
  assert.ok(sw.dropped.model, 'the dropped model choice must be reported so the route can say it');
  let args = plistArgs(name);
  assert.equal(args[8], 'codex');
  /* 🛑 THE BINARY, NOT ONLY THE LABEL, AND THIS WAS THE GAP. `setProvider` is the
     OTHER writer of this plist, and its runner choice
     (`runner === 'codex' ? codexBin : claudeBin`) could be replaced with
     `claudeBin` outright while the whole suite stayed green - a job labelled
     `codex` that starts Claude in the agent's folder, which is the exact defect
     the adopt path was fixed for (#1359). The identical edit in
     `createAgentInner` went RED, so the suite could detect the class and did,
     for creation only. Switching had no such arm. */
  assert.equal(args[4], CODEX_BIN,
    'the switch wrote a codex-labelled job pointing at a different binary');
  assert.equal(args[7], '', 'the Claude model must not be smuggled into a codex launch');
  // With its memory: same id, same profile, provider updated, folder trusted.
  assert.equal(store.readProfile(name).id, idBefore, 'the switch minted a new identity, which is the same-agent ruling broken');
  assert.equal(store.readProfile(name).provider, 'openai');
  if (PERSON_CODEX_TRUST) {
    assert.match(fs.readFileSync(nodePath.join(codexHome, 'config.toml'), 'utf8'),
      new RegExp(`\\[projects\\."${require('./trust').canonicalOnDisk(create.workerDir(name)).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"\\]`),
      'the switch must trust the folder or the agent restarts into a blocking dialog');
  } else {
    // kosmos#9419: the restart's trust goes into the agent's private home (the supervisor), never the person's file.
    assert.equal(fs.existsSync(nodePath.join(codexHome, 'config.toml')), false,
      "kosmos#9419: switching a default-account agent to Codex wrote into the person's own ~/.codex");
  }

  /* AND THE OTHER DIRECTION: switching BACK must point at claude, or the
     assertion above is satisfied by "always codex" rather than by a choice. */
  // Same provider again: refused in words, nothing rewritten.
  const again = create.setProvider(name, 'openai');
  assert.equal(again.outcome, create.OUTCOME.REFUSED);
  assert.match(again.because, /already runs on OpenAI/);

  // OpenAI -> Claude: back on the seven-argument claude vector, default
  // model and account until chosen (and the result says nothing was kept).
  const back = create.setProvider(name, 'anthropic', { ...BINS, codexBin: CODEX_BIN });
  assert.equal(back.outcome, create.OUTCOME.CREATED, back.because);
  args = plistArgs(name);
  assert.equal(args.length, 7, 'a claude agent carries the pre-runner vector');
  /* THE NEGATIVE ARM of the binary assertion above: switching BACK must point at
     claude. Without this, "always the codex binary" would satisfy the positive
     arm, and the pair would prove the value rather than the CHOICE. */
  assert.equal(args[4], BINS.claudeBin,
    'switching back to Claude left the job pointing at the codex binary');
  assert.equal(store.readProfile(name).provider, 'anthropic');
  assert.equal(store.readProfile(name).id, idBefore);

  // Refusals: unknown provider, and a name Kosmos never started.
  assert.equal(create.setProvider(name, 'closedai').outcome, create.OUTCOME.REFUSED);
  assert.equal(create.setProvider('nobody-here', 'openai').outcome, create.OUTCOME.REFUSED);

  /**
   * #1211: switching to OpenAI when NOBODY IS SIGNED IN is refused in words.
   *
   * 🔑 THE ARM THAT WAS MISSING, and its absence is why the defect shipped.
   * `createAgent` has always refused an OpenAI account nobody signed in to
   * ("we do not know that OpenAI account on this computer"); `setProvider`
   * never looked. Two paths to the same state, one checked and one not, and
   * the unchecked one is the one a person reaches by switching an agent they
   * already have.
   *
   * ⚠️ IT IS MACHINE-DEPENDENT, which is why it read as flaky rather than
   * broken: on a computer whose default codex home IS signed in, the switch
   * worked and always did. The old version of this test used an EMPTY home and
   * asserted success, so the suite was green on exactly the machine state that
   * fails.
   */
  const emptyHome = fs.mkdtempSync(nodePath.join(require('node:os').tmpdir(), 'codex-home-nobody-'));
  process.env.AGENT_WORKFORCE_CODEX_HOME = emptyHome;
  const beforeArgs = plistArgs(name);
  const noSignIn = create.setProvider(name, 'openai', { ...BINS, codexBin: CODEX_BIN });
  delete process.env.AGENT_WORKFORCE_CODEX_HOME;
  assert.equal(noSignIn.outcome, create.OUTCOME.REFUSED,
    'the switch handed an agent to a runner nobody is signed in to, which is #1211');
  assert.match(noSignIn.because, /nobody is signed in to OpenAI/);
  assert.match(noSignIn.because, /Add an OpenAI account first/, 'a refusal must say what to do about it');
  assert.deepEqual(plistArgs(name), beforeArgs,
    'a refused switch rewrote the launch file anyway, so the agent was left mid-change');

  /* The positive control for the arm above, and it is not optional: without it
     "refused" is equally consistent with a switch that refuses everything. The
     signed-in home still goes through. */
  process.env.AGENT_WORKFORCE_CODEX_HOME = codexHome;
  const stillWorks = create.setProvider(name, 'openai', { ...BINS, codexBin: CODEX_BIN });
  delete process.env.AGENT_WORKFORCE_CODEX_HOME;
  assert.equal(stillWorks.outcome, create.OUTCOME.CREATED, stillWorks.because);
  assert.equal(stillWorks.openaiAccount && stillWorks.openaiAccount.keyTail, 'SWCH',
    'the switch did not report WHICH OpenAI sign-in the agent landed on, which is the half Josh could not see');
});

test('#548: a claude-less Mac refuses an anthropic creation in words, offering OpenAI only when that path is real', () => {
  recorder();
  create.setDryRun(false);
  const os2 = require('node:os');
  const noClaude = { tmuxBin: '/bin/echo', claudeBin: '/nonexistent-claude' };

  // No codex runner either: the sentence ends at the install remedy, and
  // the engine-side field says which condition suppressed the alternative.
  let r = create.createAgent({ ...noClaude, codexBin: '/nonexistent-codex', name: 'cg-a', role: 'pm' });
  assert.equal(r.outcome, create.OUTCOME.REFUSED);
  assert.match(r.because, /could not find Claude Code/);
  // #5127: the whole sentence a person sees, ending at the place to connect (no alternative here).
  assert.match(r.because, /Connect a Claude account in Settings, AI Models\. Kosmos will then set up Claude Code\.$/);
  assert.ok(!/OpenAI instead/.test(r.because), 'a dead-end alternative was offered in words');
  assert.equal(r.alternative.offered, false);
  assert.match(r.alternative.because, /codex runner/);

  // Runner present but no OpenAI sign-in: still not offered, different why.
  const emptyHome = fs.mkdtempSync(nodePath.join(os2.tmpdir(), 'codex-empty-'));
  process.env.AGENT_WORKFORCE_CODEX_HOME = emptyHome;
  r = create.createAgent({ ...noClaude, codexBin: CODEX_BIN, name: 'cg-b', role: 'pm' });
  assert.equal(r.outcome, create.OUTCOME.REFUSED);
  assert.ok(!/OpenAI instead/.test(r.because));
  assert.match(r.alternative.because, /sign-in/);

  // Runner present AND signed in: the alternative is real, so it is said.
  fs.writeFileSync(nodePath.join(emptyHome, 'auth.json'), '{"OPENAI_API_KEY":"x"}');
  r = create.createAgent({ ...noClaude, codexBin: CODEX_BIN, name: 'cg-c', role: 'pm' });
  delete process.env.AGENT_WORKFORCE_CODEX_HOME;
  assert.equal(r.outcome, create.OUTCOME.REFUSED);
  assert.match(r.because, /or create this agent on OpenAI instead/i);
  // #5127: the shipped sentence, joined right: the place, a full stop, then the alternative as its own sentence.
  assert.match(r.because, /in Settings, AI Models\. Kosmos will then set up Claude Code\. Or create this agent on OpenAI instead\.$/);
  assert.equal(r.alternative.offered, true);

  // And nothing was half-made by any of the three refusals.
  for (const n of ['cg-a', 'cg-b', 'cg-c']) {
    assert.equal(fs.existsSync(require('../test-support/jobfixture').jobPath(n)), false, `${n} left a job behind`);   // #5432: plist or unit
    assert.equal(fs.existsSync(create.workerDir(n)), false, `${n} left a folder behind`);
  }
});

test('#548: an OpenAI-only Mac creates an OpenAI agent; Claude\'s absence is not its problem', () => {
  /**
   * The finding that replaced my wrong one, probed not read: the runner
   * check was provider-blind, so exactly the fresh OpenAI-only Mac Josh
   * installed on was refused an OPENAI agent for CLAUDE's absence. The
   * runner checked is the one this agent will run.
   */
  recorder();
  create.setDryRun(false);
  const os2 = require('node:os');
  const home = fs.mkdtempSync(nodePath.join(os2.tmpdir(), 'codex-only-'));
  fs.writeFileSync(nodePath.join(home, 'auth.json'), '{"OPENAI_API_KEY":"x"}');
  process.env.AGENT_WORKFORCE_CODEX_HOME = home;
  const r = create.createAgent({
    tmuxBin: '/bin/echo', claudeBin: '/nonexistent-claude', codexBin: CODEX_BIN,
    name: 'codex-only', role: 'pm', provider: 'openai',
  });
  delete process.env.AGENT_WORKFORCE_CODEX_HOME;
  assert.equal(r.outcome, create.OUTCOME.CREATED, r.because);
});

test('#245: a claude agent\'s launch vector is untouched by the runner feature', WIN_LAUNCHD, () => {
  recorder();
  create.setDryRun(false);
  const name = 'claude-classic';
  const out = create.createAgent({ ...BINS, name, role: 'pm' });
  assert.equal(out.outcome, create.OUTCOME.CREATED, out.because);
  const args = plistArgs(name);
  // Seven arguments, exactly as before runners existed: no empty model
  // placeholder, no runner, and the binary is claude's.
  assert.equal(args.length, 7, `expected the pre-runner seven-argument vector, got ${args.length}`);
  assert.equal(args[4], BINS.claudeBin);
  assert.ok(!args.includes('codex'));
  assert.equal(store.readProfile(name).provider, 'anthropic');
});

test('jobMissing counts only a proven absence: EACCES answers false, never "never recorded" (#149/#150)', WIN_LAUNCHD, () => {
  /* The function's whole reason to exist over !hasJob(): existsSync swallows
     EACCES into false, so the negation would stamp a provenance claim on
     every agent the moment LaunchAgents cannot be read. Forced here with a
     chmod-000 directory; a "simplification" back to !hasJob goes red on the
     EACCES leg while every fixture-state test stays green. */
  if (linuxHost()) {
    // #5500: the same rule on Linux (create.jobPresence's unit arm): only ENOENT on the unit file is an absence.
    const udir = process.env.AGENT_WORKFORCE_SYSTEMD_DIR;
    assert.ok(udir && udir.startsWith(SANDBOX), 'this test chmods the unit dir and must never aim at the real one');
    fs.writeFileSync(jobfixture.jobPath('jmhere'), '[Service]\n', 'utf8');
    assert.equal(create.jobMissing('jmhere'), false, 'a present unit read as missing');
    assert.equal(create.jobMissing('jmgone'), true, 'a proven absence was not counted');
    fs.chmodSync(udir, 0o000);
    try {
      assert.equal(create.jobMissing('jmgone'), false,
        'an unreadable unit folder was reported as "never recorded", the provenance claim the ENOENT rule exists to prevent');
    } finally {
      fs.chmodSync(udir, 0o700);
      fs.rmSync(jobfixture.jobPath('jmhere'), { force: true });
    }
    return;
  }
  const dir = process.env.AGENT_WORKFORCE_LAUNCH;
  assert.ok(dir && dir !== require('node:os').homedir() + '/Library/LaunchAgents',
    'this test chmods the launch dir and must never aim at the real one');
  fs.mkdirSync(dir, { recursive: true });
  // control 1: a present plist answers false
  fs.writeFileSync(create.plistPath('jmhere'), '<plist/>', 'utf8');
  assert.equal(create.jobMissing('jmhere'), false, 'a present launch file read as missing');
  // control 2: a clean absence answers true (the one honest "never recorded")
  assert.equal(create.jobMissing('jmgone'), true, 'a proven absence was not counted');
  // the load-bearing leg: an unreadable directory is "could not check", false
  fs.chmodSync(dir, 0o000);
  try {
    assert.equal(create.jobMissing('jmgone'), false,
      'an unreadable LaunchAgents dir was reported as "never recorded", the provenance claim the ENOENT rule exists to prevent');
  } finally {
    fs.chmodSync(dir, 0o700);
    fs.rmSync(create.plistPath('jmhere'), { force: true });
  }
});

test('an agent born without the messaging block is SAID, not silent (#182)', () => {
  const messagesMod = require('./messages');
  const orig = messagesMod.blockBody;
  messagesMod.blockBody = () => { throw new Error('forced for the test'); };
  /* Real mode: the splice region sits inside the wrote-its-instructions step,
     whose DRY_RUN arm returns before any block is composed. */
  // #5500: ok as well, which systemd's start reads (linuxjob.start); launchd's bootstrap reads only ok !== false.
  create.setRunner(() => ({ ok: true, ran: true, spawnFailed: false, status: 0, out: '', err: '' }));
  create.setDryRun(false);
  try {
    const r = create.createAgent({ ...BINS, name: 'blockless-said', role: 'pm' });
    assert.equal(r.outcome, 'created', r.because);
    const said = (r.steps || []).find((s) => /could not add the messaging section/.test(s.label));
    assert.ok(said, 'the blockless birth left no step, so the person is told it worked and the agent cannot answer them');
    assert.equal(said.ok, false);
  } finally {
    messagesMod.blockBody = orig;
  }
  /* Control: a birth where the block lands carries no such step. */
  try {
    const fine = create.createAgent({ ...BINS, name: 'blockful-quiet', role: 'pm' });
    assert.equal(fine.outcome, 'created', fine.because);
    assert.ok(!(fine.steps || []).some((s) => /could not add the messaging section/.test(s.label)),
      'a healthy birth wears the failure step, so the warning is furniture');
  } finally {
    create.setRunner(null);
  }
});

test('disabledJobs reads the launchd overrides and fails soft to an empty set (#310)', WIN_LAUNCHD, () => {
  const orig = [];
  create.setRunner((file, args) => {
    orig.push([file, ...(args || [])].join(' '));
    return { ok: true, stdout: 'disabled services = {\n\t"com.kosmos.agent.rick" => disabled\n\t"com.kosmos.agent.anna" => true\n\t"com.other.thing" => true\n}\n' };
  });
  create.setDryRun(false);
  try {
    const off = create.disabledJobs('darwin');
    assert.deepEqual([...off].sort(), ['anna', 'rick'], 'the parse missed a form launchctl uses, or claimed a label that is not ours');
    assert.ok(orig.some((c) => /launchctl print-disabled gui\//.test(c)), 'the probe is not the non-mutating read');
    assert.ok(!orig.some((c) => /enable|disable |bootout|bootstrap/.test(c)), 'the probe mutates launchd state');
  } finally {
    create.setRunner(null);
  }
  /* Fail-soft: a runner that throws yields an empty set, never a claim. */
  create.setRunner(() => { throw new Error('no launchctl here'); });
  create.setDryRun(false);
  try {
    assert.equal(create.disabledJobs('darwin').size, 0, 'a failed look dressed agents in switched-off');
  } finally {
    create.setRunner(null);
  }
});

test('#2977: disabledJobsResult says whether it could LOOK, distinguishing "we looked, nothing is off" from "we could not look"', WIN_LAUNCHD, () => {
  // Read succeeded: ok:true with the parsed set (same parse disabledJobs uses).
  create.setRunner(() => ({ ok: true, stdout: 'disabled services = {\n\t"com.kosmos.agent.rick" => disabled\n}\n' }));
  create.setDryRun(false);
  try {
    const r = create.disabledJobsResult(undefined, 'darwin');
    assert.equal(r.ok, true);
    assert.deepEqual([...r.jobs].sort(), ['rick']);
    assert.equal(create.disabledJobs('darwin').size, 1, 'disabledJobs must still unwrap the result to a plain Set');
  } finally {
    create.setRunner(null);
  }
  // A THROWN probe is "could not look": ok:false, and no jobs set to misread as "nothing off".
  create.setRunner(() => { throw new Error('no launchctl here'); });
  create.setDryRun(false);
  try {
    assert.deepEqual(create.disabledJobsResult(undefined, 'darwin'), { ok: false }, 'a thrown probe must report it could not look');
    assert.equal(create.disabledJobs('darwin').size, 0, 'and disabledJobs still fails soft to an empty set for its other callers');
  } finally {
    create.setRunner(null);
  }
  // A runner that RETURNS ok:false (the live-execution-refused / non-mutating-gate shape) is the
  // same "could not look", not an empty read -- this is the shape worldstarts' Mac arm keys off.
  create.setRunner(() => ({ ok: false }));
  create.setDryRun(false);
  try {
    assert.deepEqual(create.disabledJobsResult(undefined, 'darwin'), { ok: false }, 'an ok:false runner result must report it could not look, not an empty set');
  } finally {
    create.setRunner(null);
  }
});

/* ---- #1026: a model belongs to a provider ------------------------------- */

test("#1026: modelsFor scopes to the provider, and today OpenAI's list is empty", () => {
  const create = require('./create');
  // #1356: six anthropic models after Opus 4.8 and Fable 5.1 were added.
  // #3459: seven, after Opus 5.5 was added.
  // #4439: eight, after Sonnet 5.5 was added.
  // #5626: nine, after Haiku 5.5 was added (Haiku 4.5 kept).
  // #8461: ten, after Fable 5.2 was added.
  assert.equal(create.modelsFor('anthropic').length, 12);   // #9793: Opus 5.6 and Sonnet 5.6 added
  assert.deepEqual(create.modelsFor('openai'), [],
    'an OpenAI model appeared without anyone adding one, or the filter is wrong');
  // Every entry carries one, or the filter silently drops it from both lists.
  for (const m of create.MODELS) {
    assert.ok(m.provider === 'anthropic' || m.provider === 'openai',
      `${m.key} has no usable provider: ${m.provider}`);
  }
});

test('#1356: the picker offers Claude Opus 4.8 and Claude Fable 5.1, and the board names both', () => {
  const create = require('./create');
  const status = require('./status');
  // The two models Josh asked for, each pinned by the id that actually runs it.
  // The dangerous answer: if a row is dropped, mis-keyed, or given the wrong id,
  // find() returns undefined and this fails rather than silently offering less.
  const want = [
    { arg: 'claude-opus-4-8', label: 'Claude Opus 4.8' },
    { arg: 'claude-fable-5-1', label: 'Claude Fable 5.1' },
  ];
  for (const w of want) {
    const row = create.MODELS.find((m) => m.arg === w.arg);
    assert.ok(row, `${w.arg} is not offered by the picker`);
    assert.equal(row.provider, 'anthropic', `${w.arg} must be an anthropic model`);
    assert.equal(row.label, w.label, `${w.arg} is offered as "${row.label}", not "${w.label}"`);
    assert.ok(!row.default, `${w.arg} must not be the default (Sonnet 5.6 is, since #9793)`);
    assert.ok(row.why && row.why.length > 10, `${w.arg} needs a why line a person can choose by`);
    // The board must name it the same as the picker offers it (the overlap the
    // create.test.js:1947 guard protects, asserted here for the two new ids).
    assert.equal(status.modelDisplayName(w.arg), w.label,
      `the picker offers ${w.arg} as "${w.label}" but the board reports "${status.modelDisplayName(w.arg)}"`);
  }
});

test('#4439: the picker offers Claude Sonnet 5.5 by its verified id, and it is not the default', () => {
  const create = require('./create');
  const status = require('./status');
  const row = create.MODELS.find((m) => m.arg === 'claude-sonnet-5-5');
  assert.ok(row, 'claude-sonnet-5-5 is not offered by the picker');
  assert.equal(row.provider, 'anthropic');
  assert.equal(row.label, 'Claude Sonnet 5.5');
  assert.ok(!row.default, 'Sonnet 5.5 must not be the default: the card asked to add it, not to change the default');
  // The why line states a dated fact, the knowledge cutoff, from Claude Code 2.1.284's catalog
  // (claude-sonnet-5-5 "June 2026", claude-sonnet-5 "January 2026"). Pinned so a change to it is
  // deliberate and re-checked against the catalog, not drift (#4439 review 2).
  // #9793: no longer the newest; the cutoff stays stated.
  assert.equal(row.why, 'The Sonnet before 5.6, with knowledge to June 2026. Quick, and good at most work.');
  assert.equal(status.modelDisplayName('claude-sonnet-5-5'), 'Claude Sonnet 5.5', 'the board names it as the picker does');
  const def = create.MODELS.filter((m) => m.default);
  assert.deepEqual(def.map((m) => m.arg), ['claude-sonnet-5-6'], 'CONTROL: Sonnet 5.6 is the one default (#9793)');
});

test('#9793: the picker offers Opus 5.6 and Sonnet 5.6 by their published ids, each leading its tier, named and priced', () => {
  const create = require('./create');
  const status = require('./status');
  const price = require('./usageprice');
  const args = create.modelsFor('anthropic').map((m) => m.arg);
  for (const [key, arg, label, older] of [['opus56', 'claude-opus-5-6', 'Claude Opus 5.6', 'claude-opus-5-5'], ['sonnet56', 'claude-sonnet-5-6', 'Claude Sonnet 5.6', 'claude-sonnet-5-5']]) {
    const row = create.modelFor('anthropic', key);
    assert.ok(row, key + ' is not offered by the picker');
    assert.equal(row.arg, arg);
    assert.equal(row.label, label);
    // #9793's default call: Sonnet 5.6 is the one default, Opus 5.6 is not.
    assert.equal(Boolean(row.default), key === 'sonnet56', label + (key === 'sonnet56' ? ' is not the default' : ' became the default'));
    assert.equal(create.modelFor('anthropic', arg), row, 'the full id does not land on the same row as the key');
    assert.equal(args.indexOf(arg) + 1, args.indexOf(older), label + ' does not sit directly ahead of its 5.5 row');
    assert.equal(status.modelDisplayName(arg), label, 'the board does not name it as the picker does');
    // A dated id reaches the same MODEL_NAMES row once its date is stripped. (Both arms fail without the row:
    // readableModelId keeps any dashed version raw.)
    assert.equal(status.modelDisplayName(arg + '-20261221'), label, arg + ' is not in MODEL_NAMES');
    assert.ok(price.modelPrice(arg), arg + ' has no price row, so its usage would be left out of the cost figure');
    // The published 5.6 rates equal the 5.5 ones (Anthropic pricing, read 2026-12-31).
    assert.deepEqual({ ...price.modelPrice(arg) }, { ...price.modelPrice(older) }, arg + ' is not priced as published');
  }
  // CONTROL: a near id is not a model, so the rows above did not widen what is accepted.
  assert.equal(create.modelFor('anthropic', 'claude-opus-5-6x'), null);
});

// Split from the test above so Windows still runs the pure checks: only this part drives the launchd job.
test('#9793: an agent created on Opus 5.6 launches with claude-opus-5-6', WIN_LAUNCHD, () => {
  recorder();
  create.setDryRun(false);
  const r = create.createAgent({ ...BINS, name: 'opusfivesix', role: 'pm', model: 'opus56' });
  assert.equal(r.outcome, create.OUTCOME.CREATED, r.because);
  assert.equal(plannedModel('opusfivesix'), 'claude-opus-5-6', 'an agent created on Opus 5.6 does not launch with its id');
});

test('#5626: the picker offers Claude Haiku 5.5 by its published id, keeps Haiku 4.5 and every other model, and it is not the default', () => {
  const create = require('./create');
  const status = require('./status');
  const row = create.MODELS.find((m) => m.arg === 'claude-haiku-5-5');
  assert.ok(row, 'claude-haiku-5-5 is not offered by the picker');
  assert.equal(row.provider, 'anthropic');
  assert.equal(row.label, 'Claude Haiku 5.5');
  assert.ok(!row.default, 'Haiku 5.5 must not be the default');
  // The why line states a dated fact, the knowledge cutoff (June 2026, Anthropic's models page): pinned, so a change to it
  // is deliberate and re-checked against the source.
  assert.equal(row.why, 'The newest Haiku, with more recent knowledge (to June 2026). The quickest and the cheapest, for small jobs done often.');
  assert.equal(create.MODELS.find((m) => m.arg === 'claude-haiku-4-5-20251001').why, 'The previous Haiku generation. Quick, for small, simple jobs done often.', 'Haiku 4.5 still claims to be the cheapest');
  assert.equal(status.modelDisplayName('claude-haiku-5-5'), 'Claude Haiku 5.5', 'the board names it as the picker does');
  // Josh, 10-08: "Let's not delete any other Claude models". Every model that was offered is still offered.
  for (const kept of ['claude-fable-5-1', 'claude-fable-5', 'claude-opus-5-5', 'claude-opus-5', 'claude-opus-4-8', 'claude-sonnet-5-5', 'claude-sonnet-5', 'claude-haiku-4-5-20251001']) {
    assert.ok(create.MODELS.some((m) => m.arg === kept), kept + ' was removed from the picker');
  }
  assert.deepEqual(create.MODELS.filter((m) => m.default).map((m) => m.arg), ['claude-sonnet-5-6'], 'CONTROL: Sonnet 5.6 is the one default (#9793)');
});

test('#8461: the picker offers Claude Fable 5.2 first, the board names a running one, and its usage is priced', () => {
  const create = require('./create');
  const first = create.MODELS.find((m) => m.provider === 'anthropic');
  assert.equal(first.arg, 'claude-fable-5-2', 'Fable 5.2 does not lead the Claude menu');
  assert.equal(first.label, 'Claude Fable 5.2');
  assert.ok(first.why && !/newest/.test(create.MODELS.find((m) => m.arg === 'claude-fable-5-1').why), 'Fable 5.1 still calls itself the newest');
  assert.ok(create.modelsFor('anthropic').some((m) => m.arg === 'claude-fable-5-2'), 'the picker does not offer it');
  assert.deepEqual(create.MODELS.filter((m) => m.default).map((m) => m.arg), ['claude-sonnet-5-6'], 'CONTROL: the one default is Sonnet 5.6 (#9793)');
  const fs = require('fs');
  const path = require('path');
  const status = fs.readFileSync(path.join(__dirname, 'status.js'), 'utf8');
  assert.match(status, /'claude-fable-5-2': 'Claude Fable 5\.2'/, 'a running Fable 5.2 agent would show its raw id');
  const price = require('./usageprice');
  const row = price.modelPrice('claude-fable-5-2');
  assert.ok(row, 'Fable 5.2 usage has no price');
  assert.deepEqual({ in: row.in, out: row.out, cw: row.cw, cr: row.cr }, { in: 8, out: 40, cw: 10, cr: 0.20 });
  const page = fs.readFileSync(path.join(__dirname, '..', 'web', 'index.html'), 'utf8');
  assert.match(page, /'claude-fable-5-2': \{ in: 8, out: 40, cw: 10, cr: 0\.20 \}/, 'the page prices Fable 5.2 differently from the engine, or not at all');
});

test('#2140: the Claude picker is ordered most-powerful-first in Josh\'s exact order (item 10)', () => {
  const create = require('./create');
  // Josh, 0.6.35 feedback item 10: Fable 5.1, Fable 5, Opus 5, Opus 4.8, Sonnet, Haiku.
  // #3459 (Josh, 2026-09-23): Opus 5.5 added ahead of Opus 5 (newest Opus leads the Opus tier).
  // The MODELS array order IS the picker's display order, so assert it verbatim.
  // The dangerous answer this catches: a reorder that regresses (e.g. Fable 5
  // above 5.1 again, or Sonnet floating up) shows a different sequence here.
  const claudeOrder = create.MODELS
    .filter((m) => m.provider === 'anthropic')
    .map((m) => m.arg);
  assert.deepEqual(claudeOrder, [
    'claude-fable-5-2',   // Fable 5.2 (#8461: newest and most capable, leads)
    'claude-fable-5-1',   // Fable 5.1
    'claude-fable-5',     // Fable 5
    'claude-opus-5-6',    // Opus 5.6 (#9793: newest Opus, leads the Opus tier)
    'claude-opus-5-5',    // Opus 5.5 (#3459)
    'claude-opus-5',      // Opus 5
    'claude-opus-4-8',    // Opus 4.8
    'claude-sonnet-5-6',  // Sonnet 5.6 (#9793: newest Sonnet, leads the Sonnet tier)
    'claude-sonnet-5-5',  // Sonnet 5.5 (#4439)
    'claude-sonnet-5',    // Sonnet (still the default, mid-list by power)
    'claude-haiku-5-5',   // Haiku 5.5 (#5626: newest Haiku, leads the Haiku tier)
    'claude-haiku-4-5-20251001', // Haiku 4.5 (kept: Josh 10-08, delete no Claude model)
  ], 'the Claude model menu is not in Josh\'s most-powerful-first order (#2140 item 10)');
  // The reorder must NOT have changed the default: Sonnet 5 stays pre-selected.
  const defaults = create.MODELS.filter((m) => m.default);
  assert.equal(defaults.length, 1, 'exactly one default');
  assert.equal(defaults[0].arg, 'claude-sonnet-5-6', 'the default is Sonnet 5.6 (#9793 moved it from Sonnet 5; the #2140 reorder did not)');
});

test('#1026: modelFor refuses a real model belonging to the OTHER provider', () => {
  const create = require('./create');
  // The control first: it resolves within the right provider, or the refusal
  // below would pass against a function that refuses everything.
  assert.equal(create.modelFor('anthropic', 'opus').arg, 'claude-opus-5');
  assert.equal(create.modelFor('openai', 'opus'), null,
    'a Claude model resolved for an OpenAI agent, which is a flag codex has never heard of');
  assert.equal(create.modelFor('anthropic', 'no-such-model'), null);
});

test('#2453: defaultModelKeyFor returns the provider default key -- sonnet56 for Claude (#9793), null for OpenAI', () => {
  // The same model the create form pre-selects, so an import default cannot drift from it.
  const anthDefault = create.MODELS.find((m) => m.provider === 'anthropic' && m.default);
  assert.ok(anthDefault, 'the anthropic list has a default model (the control for the assertions below)');
  assert.equal(create.defaultModelKeyFor('anthropic'), anthDefault.key, 'anthropic default is the list default');
  assert.equal(create.defaultModelKeyFor('anthropic'), 'sonnet56', 'and it is sonnet56 today (#9793)');
  // 'claude' is the provider hint import returns; it maps to the anthropic models.
  assert.equal(create.defaultModelKeyFor('claude'), 'sonnet56', 'the claude hint resolves to the anthropic default');
  // A null/absent provider (an unrecognized .md) means anthropic -- the connected-Claude case.
  assert.equal(create.defaultModelKeyFor(null), 'sonnet56', 'a null provider defaults to the anthropic default');
  // OpenAI has no static models (codex picks its own), so there is no default to hand a form.
  assert.equal(create.defaultModelKeyFor('openai'), null, 'openai has no static default -- codex picks its own');
});

test('#1026: setModel refuses a Claude model on a codex agent, and says why in a sentence that survives OpenAI models existing', () => {
  /* ⚠️ THE OLD REFUSAL WAS A SENTENCE, NOT A CHECK: "OpenAI picks its own
     model for now" was true while this list had one vendor and would have
     become false the day OpenAI rows were added, with nothing to catch it.
     Scoped to the provider, the right refusal falls out of the data. */
  const create = require('./create');
  const r = create.setModel('definitely-not-an-agent-1026', 'opus');
  assert.equal(r.outcome, 'refused');
  // It cannot reach the model check (no such agent), which is itself the
  // ordering this change relies on: the provider is known only after the job
  // is read, so the model must be resolved after it.
  /* The host's own refusal: a Mac has no plist ("was not started by Kosmos"), a
     Windows host has no Scheduled Task (win32-agent-job-read). */
  assert.match(r.because, /was not started by Kosmos|not a name we can act on|no startup task in Task Scheduler|no startup unit in systemd/);
});


/* ------------------------------------------------------------------ #1131
 * The RECREATE half. #1135 revokes on the delete path; this is the case that
 * never goes through it.
 *
 * 🛑 THE ARM ASSERTS THE DANGEROUS ANSWER FIRST. A test that only checks
 * the old token is dead after a recreate passes just as well when the token
 * was never live, so it proves the token DOES speak for a card of that name
 * before the recreate happens.
 * -------------------------------------------------------------------------- */

test('#1131: a name whose files vanished without a delete does not hand its old token to the next agent', () => {
  create.setRunner(() => ({ ok: true }));
  create.setDryRun(false);
  const first = create.createAgent({ ...BINS, name: 'tokenheir', role: 'pm' });
  assert.equal(first.outcome, create.OUTCOME.CREATED, first.because || '');

  const minted = sendertoken.mint('tokenheir');
  assert.equal(minted.ok, true, minted.because);

  /* THE CONTROL: while a card of this name is on the board, that token speaks.
     Without this the assertion at the end can pass for the wrong reason. */
  status.setPaneSource(() => fleet.line({ session: 'tokenheir', claim: 'tokenheir', title: '✳ Claude Code' }));
  assert.equal(
    sendertoken.resolve(minted.token, status.paneRoster()).ok, true,
    'control: a minted token should speak for a live card of its own name',
  );
  status.setPaneSource(() => '');

  /* The files go WITHOUT delete-leftover -- a hand-deleted folder, or a
     PARTIAL that took one and not the other. Nothing revoked anything. */
  fs.rmSync(create.workerDir('tokenheir'), { recursive: true, force: true });
  fs.rmSync(create.plistPath('tokenheir'), { force: true });
  fs.rmSync(require('../test-support/jobfixture').jobPath('tokenheir'), { force: true });   // #5432: the Linux unit too (the files vanished)

  const second = create.createAgent({ ...BINS, name: 'tokenheir', role: 'pm' });
  assert.equal(second.outcome, create.OUTCOME.CREATED, second.because || '');

  status.setPaneSource(() => fleet.line({ session: 'tokenheir', claim: 'tokenheir', title: '✳ Claude Code' }));
  assert.equal(
    sendertoken.resolve(minted.token, status.paneRoster()).ok, false,
    'the previous holder\'s token still speaks for the new agent of that name',
  );
  assert.equal(sendertoken.resolveName(minted.token).ok, false, 'the token still resolves to a name');
  status.setPaneSource(() => '');
});

test('#1131: a brand new name has no tokens to clear, and that is silent rather than a refusal', () => {
  create.setRunner(() => ({ ok: true }));
  create.setDryRun(false);
  const r = create.createAgent({ ...BINS, name: 'neverspoke', role: 'pm' });
  assert.equal(r.outcome, create.OUTCOME.CREATED, r.because || '');
  assert.ok(!/sender tokens/.test(r.because || ''), 'a name that never had a token was told about tokens');
});

/**
 * 🛑 ONE SENTENCE PER CONDITION, GUARDED AT EVERY SITE RATHER THAN THE REACHABLE ONES.
 *
 * Three refusals were written out at every site that raised them: the name check in
 * `setAccount`/`setProvider`/`setModel` (three copies of ONE validation), the provider
 * check in `setProvider` and `createAgentInner`, the account lookup in `setAccount`,
 * `setCodexAccount` and `createAgentInner`. They agreed by coincidence.
 *
 * ⚠️ STAKES: this is CONSISTENCY, not security. Unlike `NO_MATCH` in sendertoken.js
 * (#1170/#1175), nothing is hidden by these matching and nothing is disclosed if they
 * drift. The harm is a caller getting two different answers for one bad input.
 *
 * ⚠️ WHY THE SOURCE ASSERTION AND NOT ONLY THE BEHAVIOURAL ONE. Two of the seven sites
 * live inside `createAgentInner` behind a full creation path, and had NO test coverage
 * at all before this. A behavioural test guards the sites it can reach; #1173 showed
 * what that costs, catching three of four refusal sites while reading as covered. The
 * source assertion covers every site by construction, including ones no fixture drives.
 */
test('each refusal sentence exists exactly once, so no site can reintroduce a copy', () => {
  const src = fs.readFileSync(nodePath.join(__dirname, 'create.js'), 'utf8');
  /* Two directions, and the first version of this test only had one. Counting the
     SENTENCE catches a site re-introducing a duplicate. It is blind to a site that
     drifts to a DIFFERENT sentence, because the original count is unchanged.
     Measured 2026-08-27: with only the sentence check, perturbing sites 681 and 1559
     left the suite GREEN. Counting the CONSTANT'S USES closes that direction, and all
     seven sites then go red. */
  for (const [sentence, constant, uses] of [
    ['that is not a name we can act on', 'REFUSE_NAME', 4],   // +1 (#6214): restoreAccount
    ['pick a provider from the list', 'REFUSE_PROVIDER', 2],
    ['we do not know that account on this computer', 'REFUSE_ACCOUNT', 6],
  ]) {
    const literals = src.split(`'${sentence}'`).length - 1;
    assert.equal(
      literals,
      1,
      `"${sentence}" appears as ${literals} literals in create.js. `
        + 'It must appear once, as the constant declaration, so the sites cannot drift apart.',
    );
    const used = src.split(`because: ${constant}`).length - 1;
    assert.equal(
      used,
      uses,
      `${constant} is used at ${used} sites, expected ${uses}. `
        + 'A site that stopped using the constant has drifted away from the others.',
    );
  }
});

test('all three name checks refuse an unusable name with the SAME sentence', () => {
  const bad = 'not a usable name!!';
  const viaAccount = create.setAccount(bad, '/tmp/nowhere');
  const viaProvider = create.setProvider(bad, 'openai', { ...BINS, codexBin: CODEX_BIN });
  const viaModel = create.setModel(bad, 'opus');
  for (const r of [viaAccount, viaProvider, viaModel]) {
    assert.equal(r.outcome, create.OUTCOME.REFUSED);
  }
  assert.equal(viaAccount.because, viaProvider.because,
    `setAccount and setProvider disagree: ${viaAccount.because} vs ${viaProvider.because}`);
  assert.equal(viaAccount.because, viaModel.because,
    `setAccount and setModel disagree: ${viaAccount.because} vs ${viaModel.because}`);
});


/* ------------------------------------------------------------------ #1139
 * THE JOIN, which is the half neither side tests on its own.
 *
 * tools/test-supervisor-env.sh proves the SUPERVISOR mints when `engine-path`
 * sits beside it. It writes that pointer by hand. So nothing proved the BOARD
 * actually produces one, and two correct halves with no join is exactly how
 * this defect existed in the first place.
 * -------------------------------------------------------------------------- */

test('#1139: installSupervisor leaves an engine-path beside the supervisor, pointing somewhere sendertoken.js really is', () => {
  const r = create.installSupervisor();
  assert.equal(r.ok, true, r.missingFile || 'install failed');

  const ptr = nodePath.join(nodePath.dirname(create.supervisorPath()), 'engine-path');
  assert.ok(fs.existsSync(ptr), 'no engine-path was written beside the supervisor');

  const dir = fs.readFileSync(ptr, 'utf8').trim();
  assert.ok(dir, 'the pointer is empty');
  assert.ok(nodePath.isAbsolute(dir), 'the pointer is relative, and the supervisor resolves it from a different cwd');

  /* The point of the pointer, not merely that a file exists: the supervisor
     requires `<dir>/sendertoken.js`, so a path to anything else is a pointer
     that resolves and still mints nothing. */
  assert.ok(
    fs.existsSync(nodePath.join(dir, 'sendertoken.js')),
    `engine-path points at ${dir}, which has no sendertoken.js`,
  );
  assert.ok(
    fs.existsSync(nodePath.join(dir, 'codexruntime.js')),
    `engine-path points at ${dir}, which has no codexruntime.js`,
  );

  /* And it must not be the SUPPORT_DIR copy's own parent, which is the layout
     that had no engine at all. */
  assert.notEqual(
    nodePath.resolve(dir),
    nodePath.resolve(nodePath.dirname(create.supervisorPath()), '..', 'engine'),
    'the pointer points back into SUPPORT_DIR, where there is no engine',
  );
});

/**
 * #1315: codex's update notice BLOCKS a new agent's first launch.
 *
 * Measured end to end with a control, same home and folder and flags:
 *   dismissed_version = null           -> a blocking prompt, the agent never starts
 *   dismissed_version = latest_version -> a non-blocking banner; the agent landed
 *                                         on "Ask Codex to do anything" and wrote
 *                                         a file, with ZERO keypresses
 *
 * The board cannot see the blocked state either: classify() reads that pane as
 * `unknown`, because the codex markers are question-shaped and it is not a
 * question.
 */
const { dismissCodexUpdateNotice } = require('./create');

function codexHome(contents) {
  const dir = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'pete-cxh-'));
  if (contents !== undefined) {
    fs.writeFileSync(nodePath.join(dir, 'version.json'),
      typeof contents === 'string' ? contents : JSON.stringify(contents));
  }
  return dir;
}
const readVersion = (d) => JSON.parse(fs.readFileSync(nodePath.join(d, 'version.json'), 'utf8'));

test('#1315: it dismisses the version codex reports as latest', () => {
  const d = codexHome({ latest_version: '0.150.1', last_checked_at: 'x', dismissed_version: null });
  assert.equal(dismissCodexUpdateNotice(d), true);
  assert.equal(readVersion(d).dismissed_version, '0.150.1',
    'the notice will still block the agent on its first launch');
});

test('#1315: it preserves the rest of the file', () => {
  /* version.json is codex's, not ours. Dropping a field it relies on would be a
     worse bug than the prompt. */
  const d = codexHome({ latest_version: '0.150.1', last_checked_at: 'when', other: 42, dismissed_version: null });
  dismissCodexUpdateNotice(d);
  const after = readVersion(d);
  assert.equal(after.last_checked_at, 'when');
  assert.equal(after.other, 42);
});

test('#1315: already dismissed is a no-op, not a rewrite', () => {
  const d = codexHome({ latest_version: '0.150.1', dismissed_version: '0.150.1' });
  assert.equal(dismissCodexUpdateNotice(d), false, 'it rewrote a file it did not need to touch');
});

test('#1315 CONTROL: it NEVER invents a version', () => {
  /* Dismissing a version codex has not told us about would be writing a guess
     into somebody's config. Three ways the answer can be unknown, and all three
     must decline. */
  assert.equal(dismissCodexUpdateNotice(codexHome(undefined)), false, 'no version.json at all');
  assert.equal(dismissCodexUpdateNotice(codexHome('not json')), false, 'unparseable');
  assert.equal(dismissCodexUpdateNotice(codexHome({ dismissed_version: null })), false, 'no latest_version');
});

test('#1315 CONTROL: a missing home does not throw', () => {
  assert.equal(dismissCodexUpdateNotice('/tmp/pete-no-such-codex-home-1315'), false);
});

test('#1315: creation actually CALLS the dismissal, beside the trust write', () => {
  /* 🛑 WITHOUT THIS, DELETING THE CALL SITE LEFT EVERY TEST GREEN. The function
     was well tested and nothing checked that anybody used it -- a fix that is
     merged and inert, which is the third instance of that shape I have shipped
     today and the reason this assertion exists at all.

     ⚠️ ASSERTED ON THE SOURCE rather than by running a creation: creating an
     agent writes launchd jobs and instruction files, and the existing suite
     sandboxes heavily to do it. A source assertion is the proportionate guard
     for "is the call there", and it fails loudly if somebody removes it.

     📌 It is deliberately anchored to the trust write, because the two belong
     together: both answer a first-run prompt that nothing else will answer. */
  const src = fs.readFileSync(nodePath.join(__dirname, 'create.js'), 'utf8');
  const trust = src.indexOf('trustCodexFolder(workerDir(name), configDir, !configDir);');
  assert.ok(trust > 0, 'the trust write moved: this guard is anchored to it and needs re-aiming');
  const near = src.slice(trust, trust + 600);
  assert.match(near, /dismissCodexUpdateNotice\(configDir, !configDir\)/,
    'creation no longer dismisses the update notice: a new codex agent will stop at a prompt nothing answers');
});

test('#1315 CONTROL: that guard can fail', () => {
  /* The assertion above searches a 600-character window. If the window were
     wrong, or the string always present, it would pass regardless. This proves
     the same search returns nothing for a call that is not there. */
  const src = fs.readFileSync(nodePath.join(__dirname, 'create.js'), 'utf8');
  const trust = src.indexOf('trustCodexFolder(workerDir(name), configDir, !configDir);');
  const near = src.slice(trust, trust + 600);
  assert.doesNotMatch(near, /dismissSomethingThatDoesNotExist\(/,
    'the window matches anything: the guard above proves nothing');
});

test('#1315: the SUPERVISOR dismisses the update notice, in the codex branch only', () => {
  /* 🛑 THE LAUNCH CALL IS THE DURABLE HALF. Creation dismisses the version
     current when the agent was made; only a launch-time call can answer a
     release that appears LATER, which is every existing agent's case.

     ⚠️ ASSERTED ON THE SHIPPED FILE, like every other supervisor test here: it
     is one checked-in artifact that every agent's job runs. */
  const sup = supervisorText();
  const at = sup.indexOf('codex-dismiss-update.js');
  assert.ok(at > 0, 'the supervisor no longer dismisses the update notice: existing codex agents will block on it');

  /* It must be inside the codex branch. The claude launch is below the `else`,
     and running a codex helper there would be wrong even if harmless. */
  // #4592 adds an earlier codex-only home-isolation branch. Anchor to the
  // enclosing codex launch branch nearest the helper, not the first codex
  // condition in the file.
  const codexBranch = sup.lastIndexOf('if [ "$RUNNER" = codex ]', at);
  const elseBranch = sup.indexOf('else', codexBranch);
  assert.ok(codexBranch > 0 && elseBranch > codexBranch, 'the codex branch moved: this guard needs re-aiming');
  assert.ok(at > codexBranch && at < elseBranch,
    'the dismissal is outside the codex branch: it would run for claude agents too');

  /* 🔑 AND IT MUST NOT BE ABLE TO FAIL A LAUNCH. An agent that will not start
     because its update notice could not be dismissed is a far worse outcome
     than the prompt. Anchor on the INVOCATION line (`if [ -f "$DISMISS" ]`), not a
     fixed-offset slice from the `codex-dismiss-update.js` ASSIGNMENT above it: a
     comment between the two (e.g. #1911's node-resolution note) must not be able to
     slide `|| true` out of a fixed window. */
  const invAt = sup.indexOf('if [ -f "$DISMISS" ]');
  assert.ok(invAt > codexBranch && invAt < elseBranch,
    'the dismissal invocation is not in the codex branch');
  const invLine = sup.slice(invAt, sup.indexOf('\n', invAt));
  assert.match(invLine, /\|\| true/,
    'the dismissal can fail a launch: it needs to be unconditional');
});

test('#1315 CONTROL: that branch check can fail', () => {
  /* Proves the window test above is not satisfied by any string anywhere. */
  const sup = supervisorText();
  const codexBranch = sup.indexOf('if [ "$RUNNER" = codex ]');
  const elseBranch = sup.indexOf('else', codexBranch);
  const inWindow = sup.slice(codexBranch, elseBranch);
  assert.doesNotMatch(inWindow, /claude-dismiss-something-that-does-not-exist/,
    'the window matches anything: the guard above proves nothing');
});

/* ────────────────────────────────────────────────────────────────────────────
   #1414: the codex trust entry has an inverse now, and it is BEHAVIOURAL.

   These are not source-text guards. `forgetCodexFolder` writes to a real file,
   so it can be driven for real in a temp home, which is a stronger claim than
   asserting that a call appears near another call.
   ──────────────────────────────────────────────────────────────────────────── */

function codexCfgHome(entries) {
  const home = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'codex-forget-'));
  fs.writeFileSync(nodePath.join(home, 'config.toml'), entries);
  return home;
}
const TRUSTED = (d) => `[projects."${d}"]\ntrust_level = "trusted"\n`;

test('#1414: removing an agent takes back the codex trust entry it wrote', WIN_CODEX_POSIX_KEY, () => {
  const mine = '/somewhere/workers/mineagent';
  const theirs = '/somewhere/workers/otheragent';
  const home = codexCfgHome(`${TRUSTED(theirs)}\n${TRUSTED(mine)}\n[tui.thing]\n"a" = 1\n`);

  const before = fs.readFileSync(nodePath.join(home, 'config.toml'), 'utf8');
  assert.ok(before.includes(mine), 'the entry must be there first, or the removal below proves nothing');

  const got = create.forgetCodexFolder(mine, home);
  assert.equal(got.ok, true);
  assert.equal(got.removed, true);

  const after = fs.readFileSync(nodePath.join(home, 'config.toml'), 'utf8');
  assert.ok(!after.includes(mine), 'the entry for this agent is gone');
  assert.ok(after.includes(theirs), 'ANOTHER agent\'s trust must survive: this removes one folder, not the file');
  assert.ok(after.includes('[tui.thing]'), 'unrelated config must survive');
});

test('#1414: an entry a PERSON edited is left alone, and said so', WIN_CODEX_POSIX_KEY, () => {
  /* ⚠️ THE CONSERVATIVE ARM, and it is the one that protects somebody's file.
     `trustCodexFolder` is a no-op when the key already exists, so an entry
     Kosmos FOUND is indistinguishable from one it WROTE. Matching the exact
     two lines we append is what keeps a hand-edited entry out of scope. */
  const mine = '/somewhere/workers/editedagent';
  const home = codexCfgHome(`[projects."${mine}"]\ntrust_level = "untrusted"\n`);

  const got = create.forgetCodexFolder(mine, home);
  assert.equal(got.removed, false, 'a changed entry must NOT be removed');
  assert.equal(got.ok, false);
  /* ⚠️ THE SHAPE, NOT THE WORDS (Kitty's rule, 2026-08-28). Nothing PARSES
     this sentence: `remove()` reads only `ok`, and no route or screen reads
     the string at all. Pinning my exact wording would make a better sentence
     a false red, which is the defect that bit three of us today. What matters
     is that a refusal EXPLAINS itself rather than returning a bare false. */
  assert.equal(typeof got.because, 'string');
  assert.ok(got.because.length > 12,
    'a refusal that says nothing is indistinguishable from doing nothing');

  const after = fs.readFileSync(nodePath.join(home, 'config.toml'), 'utf8');
  assert.ok(after.includes('untrusted'), 'the person\'s own value survives untouched');
});

test('#1414 CONTROL: the removal can tell "not there" from "removed"', () => {
  /* Without this, `removed: false` from the arm above could mean the function
     never finds anything, and both tests would pass on a stub that does
     nothing at all. */
  const home = codexCfgHome(`${TRUSTED('/somewhere/workers/someoneelse')}`);
  const got = create.forgetCodexFolder('/somewhere/workers/neverthere', home);
  assert.equal(got.ok, true, 'absent is not an error');
  assert.equal(got.removed, false);
  assert.match(String(got.because), /no entry/);

  const after = fs.readFileSync(nodePath.join(home, 'config.toml'), 'utf8');
  assert.ok(after.includes('someoneelse'), 'and it touched nothing while looking');
});

test('#1414: no codex config at all is a quiet success, not a failure', () => {
  const home = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'codex-nocfg-'));
  const got = create.forgetCodexFolder('/somewhere/workers/any', home);
  assert.equal(got.ok, true);
  assert.equal(got.removed, false);
});

test('#1414: the rewrite keeps the config\'s permissions, it does not widen them', WIN_POSIX_MODE, () => {
  /* 🛑 A REAL REGRESSION, CAUGHT IN CROSS-REVIEW AFTER IT HAD ALREADY RUN
     against the operator's own ~/.codex/config.toml and left it 644 where it
     had been 600. `renameSync` carries the TEMP file's mode, not the target's,
     so a write-then-rename silently republishes the file at the umask default.
     This file lives beside auth.json; "remove this agent" does not imply
     "widen who can read my config". */
  const dir = '/somewhere/workers/modeagent';
  const home = codexCfgHome(`${TRUSTED(dir)}${TRUSTED('/somewhere/workers/keep')}`);
  const cfg = nodePath.join(home, 'config.toml');
  fs.chmodSync(cfg, 0o600);
  assert.equal(fs.statSync(cfg).mode & 0o777, 0o600, 'the fixture must start private, or this proves nothing');

  const got = create.forgetCodexFolder(dir, home);
  assert.equal(got.removed, true, 'it has to actually rewrite the file, or the mode was never at risk');
  assert.equal(fs.statSync(cfg).mode & 0o777, 0o600,
    'the config must keep the permissions it had');
});

test('#1414 CONTROL: the mode assertion can fail', WIN_POSIX_MODE, () => {
  /* If forgetCodexFolder did nothing, the test above would pass for the wrong
     reason. This proves the fixture's mode is observable and that a DIFFERENT
     mode is distinguishable, so 0o600 above is a real reading. */
  const home = codexCfgHome(`${TRUSTED('/somewhere/workers/other')}`);
  const cfg = nodePath.join(home, 'config.toml');
  fs.chmodSync(cfg, 0o644);
  assert.equal(fs.statSync(cfg).mode & 0o777, 0o644, 'the harness can see a non-600 mode');
  assert.notEqual(fs.statSync(cfg).mode & 0o777, 0o600);
});

test('#1797: the temp is created private, not merely tightened a line later', WIN_POSIX_MODE, () => {
  /* 🛑 #1414 above proves the END mode is 0600. It CANNOT see the window: the
     original `writeFileSync(tmp, next)` created the temp at the umask default
     and the `chmodSync` a line later closed it, so the whole config sat loose at
     a pid-named path for the moment between the two calls. To isolate the CREATE
     from the chmod, neutralize chmodSync and read the end mode: with the mode
     passed on create the config is private; without it, the chmod being a no-op,
     nothing tightens it. Same shape as securewrite's "the create mode is
     load-bearing when the chmod is a no-op".
     #5434 slice 7: the config is now saved through securewrite, which creates the temp with
     `fs.openSync(tmp, 'wx', mode)` and then sets the mode with `fs.fchmodSync` on the fd, never
     `fs.chmodSync`. So BOTH are neutralized here: create the temp without its mode (`'wx', 0o666`)
     and this goes red.
     ⚠️ UMASK IS PINNED to 0022, deliberately: the window only exists under a
     permissive umask (under 0077 a plain write already lands 0600 and the defect
     cannot manifest), so pinning makes the discrimination deterministic on any
     machine rather than depending on the runner's ambient umask. */
  const dir = '/somewhere/workers/windowagent';
  const home = codexCfgHome(`${TRUSTED(dir)}${TRUSTED('/somewhere/workers/keep')}`);
  const cfg = nodePath.join(home, 'config.toml');
  fs.chmodSync(cfg, 0o600);
  assert.equal(fs.statSync(cfg).mode & 0o777, 0o600, 'the fixture must start private');

  const realChmod = fs.chmodSync;
  const realFchmod = fs.fchmodSync;
  const realUmask = process.umask(0o022);
  fs.chmodSync = () => {}; // a mount where chmod is a no-op: only the create mode survives
  fs.fchmodSync = () => {}; // and on the fd, where securewrite sets it (#5434 slice 7)
  let got;
  try {
    /* CONTROL, in the same pinned-umask + no-op-chmod harness: a plain unmoded
       write lands loose, so the harness can see the dangerous answer and the
       assertion below is not vacuous. */
    const probe = nodePath.join(home, 'probe.toml');
    fs.writeFileSync(probe, 'x');
    assert.equal(fs.statSync(probe).mode & 0o777, 0o644,
      'the harness cannot see a loose write, so this proves nothing about the config below');
    got = create.forgetCodexFolder(dir, home);
  } finally { fs.chmodSync = realChmod; fs.fchmodSync = realFchmod; process.umask(realUmask); }
  assert.equal(got.removed, true, 'it has to rewrite the file, or the create mode was never exercised');
  assert.equal(fs.statSync(cfg).mode & 0o777, 0o600,
    'with the chmod neutralized the config came out loose, so the temp was created world-readable and only the chmod was hiding it');
});

test('#1414 PRECISION: removing one agent must not remove a PREFIX-NAMED sibling', WIN_CODEX_POSIX_KEY, () => {
  /* 🔑 THE THIRD ARM (Renet Tilley, 2026-08-28): a control proves an instrument
     is NOT DEAD; it cannot prove it is NOT OVER-EAGER. The two arms above test
     liveness. This one tests precision, and it is reachable: NAME_RE admits
     both `mine` and `minelonger`, so their worker directories are prefixes of
     one another and a substring match would take the wrong entry.

     ⭐ It passes today because the key carries its closing `"]`, which is what
     stops `[projects."/w/mine"]` matching inside `[projects."/w/minelonger"]`.
     That is easy to lose while "simplifying" the key, and nothing else would
     notice. */
  const shortDir = '/w/mine';
  const longDir = '/w/minelonger';
  const home = codexCfgHome(`${TRUSTED(longDir)}${TRUSTED(shortDir)}`);
  const cfg = nodePath.join(home, 'config.toml');

  const got = create.forgetCodexFolder(shortDir, home);
  assert.equal(got.removed, true, 'the short one is the target and must go');

  const after = fs.readFileSync(cfg, 'utf8');
  assert.ok(after.includes(`[projects."${longDir}"]`),
    'the PREFIX-NAMED sibling must survive: a substring match would have eaten it');
  assert.ok(!after.includes(`[projects."${shortDir}"]`), 'and the target is gone');
});

test('#1414 PRECISION: the reverse direction, removing the LONGER name', WIN_CODEX_POSIX_KEY, () => {
  /* The mirror, because a matcher can be over-eager in one direction only. */
  const shortDir = '/w/mine';
  const longDir = '/w/minelonger';
  const home = codexCfgHome(`${TRUSTED(shortDir)}${TRUSTED(longDir)}`);
  const cfg = nodePath.join(home, 'config.toml');

  const got = create.forgetCodexFolder(longDir, home);
  assert.equal(got.removed, true);

  const after = fs.readFileSync(cfg, 'utf8');
  assert.ok(after.includes(`[projects."${shortDir}"]`), 'the shorter sibling must survive');
  assert.ok(!after.includes(`[projects."${longDir}"]`));
});

test('#1414: removal does NOT reformat sections the person wrote', WIN_CODEX_POSIX_KEY, () => {
  /* 🛑 PigeonPete, cross-review: the first version collapsed `\n{3,}` GLOBALLY,
     so taking back one agent's entry also reflowed unrelated parts of the
     person's own config. Same "never clobber what is theirs" line as the
     permission bug in the same function. */
  const mine = '/w/mineagent';
  const home = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'codex-seam-'));
  const cfg = nodePath.join(home, 'config.toml');
  const theirs = '[a]\nx = 1\n\n\n\n[b]\ny = 2\n';   // THREE blank lines, deliberate
  fs.writeFileSync(cfg, theirs + '\n' + `[projects."${mine}"]\ntrust_level = "trusted"\n`);

  const got = create.forgetCodexFolder(mine, home);
  assert.equal(got.removed, true, 'it must actually rewrite, or nothing was at risk');

  const after = fs.readFileSync(cfg, 'utf8');
  assert.ok(after.includes('[a]\nx = 1\n\n\n\n[b]\ny = 2\n'),
    'the person\'s own three-blank-line run must survive untouched');
  assert.ok(!after.includes(mine), 'and our entry is gone');
});


/**
 * #1432: the plist must set HOME, and the KEY is data rather than code.
 *
 * 🛑 FOUND BY RENET TILLEY CROSS-REVIEWING THE SWEEP THAT BROKE IT. A blind
 * identifier rewrite replaced `HOME` inside the plist XML:
 *
 *     main     <key>HOME</key><string>${xml(HOME)}</string>
 *     branch   <key>homeDir()</key><string>${xml(homeDir())}</string>
 *
 * Every agent created from that branch got a launchd job setting a variable
 * literally named `homeDir()` and **no HOME at all**.
 *
 * ⭐ IT IS INVISIBLE IN REVIEW FOR A STRUCTURAL REASON: the diff line reads as
 * correct, because `${xml(homeDir())}` is exactly the intended change. The
 * damage is three characters to its left, in the half of the line that is DATA.
 *
 * ⇒ And the checker added in the same PR could not see it either: it looks for
 * frozen roots, not for XML keys. A guard that cannot detect the defect its own
 * change introduced is the clearest statement of that guard's scope there is.
 * This assertion is the cheap thing that closes it.
 */
test('#1432: the plist template carries exactly its known set of keys', () => {
  const src = fs.readFileSync(nodePath.join(__dirname, 'create.js'), 'utf8');
  const keys = [...src.matchAll(/<key>([^<]*)<\/key>/g)].map((m) => m[1]).sort();

  /* 🔑 THE WHOLE SET, NOT ONE NAME (Mona Lisa's shape, and it is stronger than
     what I first wrote). Asserting only `HOME` catches the rename that already
     happened; asserting the SET catches the next one, whichever key it hits.
     `${configKey}` is the one deliberately dynamic entry. */
  assert.deepEqual(keys, [
    'AssociatedBundleIdentifiers', 'EnvironmentVariables', 'HOME', 'KOSMOS_PORT',
    'KOSMOS_WORLD',
    'KeepAlive', 'LANG', 'Label', 'PATH', 'ProgramArguments', 'RunAtLoad',
    'StandardErrorPath', 'StandardOutPath', 'TMUX_TMPDIR', 'ThrottleInterval',
    'WorkingDirectory', '${configKey}',
  ].sort(), 'the plist key set changed: a launchd job now sets different variables than it did, and if this came from a rename rather than a deliberate edit, agents launch without one');

  /* A key that is the source text of a function call means an identifier
     rewrite reached into the XML. That is exactly what happened here. */
  assert.doesNotMatch(src, /<key>[a-zA-Z_]+\(\)<\/key>/,
    'a plist key is a function call, so a rename reached into data');
});

test('#1414 CONTROL: the seam-scoped tidy still runs where it should', WIN_CODEX_POSIX_KEY, () => {
  /* The mirror of the arm above: proving we did not fix over-reach by simply
     doing nothing. Removing a MIDDLE entry must not leave a growing gap. */
  const mid = '/w/middle';
  const home = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'codex-seam2-'));
  const cfg = nodePath.join(home, 'config.toml');
  fs.writeFileSync(cfg,
    `[projects."/w/first"]\ntrust_level = "trusted"\n\n[projects."${mid}"]\ntrust_level = "trusted"\n\n[projects."/w/last"]\ntrust_level = "trusted"\n`);

  assert.equal(create.forgetCodexFolder(mid, home).removed, true);
  const after = fs.readFileSync(cfg, 'utf8');
  assert.ok(after.includes('/w/first') && after.includes('/w/last'), 'neighbours survive');
  assert.ok(!/\n{3,}/.test(after), 'the seam left behind is tidied, so gaps do not accumulate');
});

test('#1672: when the working-rules block cannot be added, creation SAYS SO and still makes the agent', () => {
  /**
   * The block carries `kosmos post` and `kosmos msg`, so an agent born without it
   * does not know how to answer a person at all. Creation used to report success
   * anyway: the `catch` swallowed the failure and nothing was pushed to `steps`.
   *
   * ⚠️ BOTH HALVES MATTER AND THEY PULL OPPOSITE WAYS. The agent must still be
   * CREATED - refusing somebody their agent because the product wanted to teach
   * it something is the worse failure, and that posture is deliberate. What
   * changes is only that the loss is now named.
   *
   * 📌 A code-level break is already caught: making `doctrine.atBirth` throw reds
   * 7 of this file's other tests (8 with this one; measured 2026-10-01, #4890). The case this step exists for is the DEPLOYMENT one,
   * a partially synced install where the shipped code is fine and the file on
   * disk is not, which no test can see.
   */
  recorder();
  create.setDryRun(false);
  const doctrine = require('./doctrine');   // #4890: birth writes the rules through doctrine.atBirth
  const orig = doctrine.atBirth;
  doctrine.atBirth = () => { throw new Error('#1672 simulated: defaults unavailable'); };
  try {
    const r = create.createAgent({ ...BINS, name: 'Pete Defaults', role: 'pm' });
    assert.equal(r.outcome, create.OUTCOME.CREATED,
      'non-gating: the agent is still made when the block cannot be added');
    const said = (r.steps || []).some((s) => s && s.ok === false && /operating instructions/.test(s.label || ''));
    assert.equal(said, true,
      'creation must NAME the loss: without this the person is told it worked and the agent cannot reply');
  } finally {
    doctrine.atBirth = orig;
  }
});

test('#1672 CONTROL: a normal create reports no such failure', () => {
  /* Without this, the assertion above could pass on a step that is always pushed,
     which would be a permanent false alarm rather than a guard. */
  recorder();
  create.setDryRun(false);
  const r = create.createAgent({ ...BINS, name: 'Pete Defaults Ok', role: 'pm' });
  assert.equal(r.outcome, create.OUTCOME.CREATED, r.because || '');
  const said = (r.steps || []).some((s) => s && s.ok === false && /operating instructions/.test(s.label || ''));
  assert.equal(said, false, 'a healthy create must not claim the working rules failed');
});

/* ─────────────────────────────────────────────────────────────────────────
   #2250: create.recordedRunner + the brief-file callers that share it.

   A CONNECTED codex agent whose name passes nameUsable/safeKey but fails
   NAME_RE (uppercase, a dot, a space, a single char) had no readable runner:
   `readJob` refuses the name because its arg becomes a plist path (a traversal
   surface), so the brief fell to CLAUDE.md -- the file a codex agent does NOT
   boot from. recordedRunner falls back to the profile's `provider` (the source
   the board already uses) so the brief lands in AGENTS.md, WITHOUT loosening
   readJob's NAME_RE guard.
   ───────────────────────────────────────────────────────────────────────── */

// Write a minimal launchd plist readJob can parse. Index 8 is the runner
// (#245); omit it for claude. args[4]/args[5] must be truthy and length >= 7.
// #5500: on Linux the same arguments go in a minimal systemd unit's ExecStart, which readJob reads there.
function rrWritePlist(name, { runner } = {}) {
  const args = ['/bin/bash', '/sup', name, '/tmp/wd', '/bin/echo', 'sess:0.0', '/tmp/log', ''];
  if (runner) args[8] = runner;
  if (linuxHost()) {
    fs.writeFileSync(jobfixture.jobPath(name), '[Service]\nExecStart=' + args.map((a) => `"${a}"`).join(' ') + '\n', 'utf8');
    return;
  }
  const body = args.map((a) => `<string>${a}</string>`).join('');
  const xml = `<?xml version="1.0"?>\n<plist version="1.0"><dict>`
    + `<key>ProgramArguments</key><array>${body}</array></dict></plist>`;
  fs.mkdirSync(create.AGENTS_DIR, { recursive: true });
  fs.writeFileSync(create.plistPath(name), xml, 'utf8');
}

test('#2250 recordedRunner: a NAME_RE-failing connected codex agent resolves to codex via the profile', () => {
  const store = require('./store');
  const name = 'Orch.Main'; // uppercase + dot: passes nameUsable, fails NAME_RE
  assert.equal(create.NAME_RE.test(name), false, 'precondition: the name must fail NAME_RE');
  assert.equal(create.readJob(name), null, 'precondition: readJob refuses the name (no runner from the plist)');
  store.writeProfile(name, { provider: 'openai' });
  assert.equal(create.recordedRunner(name), 'codex',
    'the profile provider is the fallback readJob cannot reach');
  assert.ok(create.instructionFile(name).endsWith('AGENTS.md'),
    'the brief must land in the file a codex agent actually boots from');
});

test('#2250 fileFor: the NAME_RE-failing codex agent brief routes to AGENTS.md in its recorded folder', () => {
  const store = require('./store');
  const instructions = require('./instructions');
  const name = 'Orch.Main';
  const dir = nodePath.join(SANDBOX, 'connected-orch-main');
  fs.mkdirSync(dir, { recursive: true });
  store.writeProfile(name, { dir, provider: 'openai' });
  assert.equal(instructions.fileFor(name), nodePath.join(dir, 'AGENTS.md'),
    'end to end: fileFor points at the codex brief inside the recorded folder');
});

test('#2250 CONTROL: a NAME_RE-failing name with no provider stays claude (fail-closed preserved)', () => {
  const store = require('./store');
  const name = 'Conn.Claude'; // fails NAME_RE, connected, NOT codex
  const dir = nodePath.join(SANDBOX, 'connected-conn-claude');
  fs.mkdirSync(dir, { recursive: true });
  store.writeProfile(name, { dir }); // no provider
  assert.equal(create.recordedRunner(name), 'claude',
    'the fallback flips to codex ONLY on provider === openai, never blanket');
  assert.ok(create.instructionFile(name).endsWith('CLAUDE.md'));
});

test('#2250 CONTROL: a live plist stays authoritative over a contradictory profile fallback', WIN_LAUNCHD, () => {
  const store = require('./store');
  // A codex plist with a silent profile: the plist decides.
  rrWritePlist('rr-codexjob', { runner: 'codex' });
  store.writeProfile('rr-codexjob', {});
  assert.equal(create.recordedRunner('rr-codexjob'), 'codex',
    'a readable plist runner is authoritative');
  // The discriminating arm: a claude plist with a codex-claiming profile must
  // still resolve claude. Profile-FIRST would return codex here and fail.
  rrWritePlist('rr-claudejob'); // no arg 8 => claude
  store.writeProfile('rr-claudejob', { provider: 'openai' });
  assert.equal(create.recordedRunner('rr-claudejob'), 'claude',
    'the profile is a FALLBACK only: it must not override a live plist');
});

test('#2250 CONTROL: no plist and no profile defaults to claude, and an unusable name never throws', () => {
  assert.equal(create.recordedRunner('rr-nobody-here'), 'claude', 'the historical default is claude');
  // safeKey sanitises '../evil' to 'evil' (it does not reject), so readProfile
  // reads a nonexistent profile and returns {}: no provider, no throw, claude.
  assert.equal(create.recordedRunner('../evil'), 'claude',
    'a traversal-shaped name resolves to claude rather than building a path or throwing');
});

test('#1704 a NAMED-world launch hands the pane its Kosmos: KOSMOS_WORLD + the world store roots', WIN_BASH_SUPERVISOR, () => {
  // The named-world twin of the #587 default-world pane-env test, through the same
  // shipped-script harness. The supervisor resolves KOSMOS_WORLD into the world's
  // store roots and pushes them (and KOSMOS_WORLD) onto the pane, so a named-world
  // agent's `kosmos` CLI and hooks reach ITS store rather than the default one.
  const savedWorld = process.env.KOSMOS_WORLD;
  process.env.KOSMOS_WORLD = 'qa';   // the board serves the qa Kosmos -> the job's session is keyed
  let set;
  try {
    set = runLauncher({ claim: 'probe+qa', paneCommands: ['-zsh', 'bash'],
      env: { CLAUDE_CONFIG_DIR: undefined, CODEX_HOME: undefined, KOSMOS_PORT: undefined, KOSMOS_WORLD: 'qa' } });
  } finally {
    if (savedWorld === undefined) delete process.env.KOSMOS_WORLD; else process.env.KOSMOS_WORLD = savedWorld;
  }
  assert.ok(set.newSession, 'nothing was launched');
  assert.ok(set.newSession.includes('probe+qa'),
    'the tmux session is the launch key: ' + JSON.stringify(set.newSession));
  const passed = set.newSession.filter((a, i, all) => i > 0 && all[i - 1] === '-e');
  assert.ok(passed.includes('KOSMOS_WORLD=qa'),
    'the pane is handed its Kosmos id: ' + JSON.stringify(passed));
  const dataVar = passed.find((v) => v.startsWith('AGENT_WORKFORCE_DATA='));
  assert.ok(dataVar && dataVar.includes(nodePath.join('worlds', 'qa')),
    'the pane reaches the qa world store, not the default: ' + dataVar);
});

const GIT_GUARD_5536 = ['GIT_CONFIG_COUNT=2', 'GIT_CONFIG_KEY_0=core.hooksPath', 'GIT_CONFIG_VALUE_0=/dev/null',
  'GIT_CONFIG_KEY_1=core.fsmonitor', 'GIT_CONFIG_VALUE_1=false'];
function paneEnvIn5536(world, extra = {}) {
  const savedWorld = process.env.KOSMOS_WORLD;
  process.env.KOSMOS_WORLD = world;
  try {
    const set = runLauncher({ claim: `probe+${world}`, paneCommands: ['-zsh', 'bash'], workdir: extra.workdir,
      env: { CLAUDE_CONFIG_DIR: undefined, CODEX_HOME: undefined, KOSMOS_PORT: undefined, KOSMOS_WORLD: world,
        GIT_CONFIG_COUNT: undefined, ...(extra.env || {}) } });
    assert.ok(set.newSession, `nothing was launched in ${world}`);
    return set.newSession.filter((a, i, all) => i > 0 && all[i - 1] === '-e');
  } finally {
    if (savedWorld === undefined) delete process.env.KOSMOS_WORLD; else process.env.KOSMOS_WORLD = savedWorld;
  }
}

test('kosmos#5536 4c-1: an agent in a world a restore made starts with git hooks and fsmonitor off; any other world does not', WIN_BASH_SUPERVISOR, () => {
  // The world is made by the real producer (restoreworld.prepareRestoreWorld), not a hand-written mark, so this
  // follows the mark wherever 4b keeps it. The base is the one the supervisor reads (baseRoot of the pre-world env).
  const worlds = require('./worlds');
  const restoreworld = require('./restoreworld');
  const made = restoreworld.prepareRestoreWorld(worlds.baseRoot(process.env), { member: 'Probe Member', memberId: 'm-5536', now: Date.UTC(2026, 9, 29) });
  assert.ok(made.ok, made.because || 'no restored world');
  let made2 = null;
  try {
    assert.ok(restoreworld.isRestoredWorld(worlds.baseRoot(process.env), made.world), 'premise: the made world reads as restored');
    const restored = paneEnvIn5536(made.world.id);
    for (const v of GIT_GUARD_5536) assert.ok(restored.includes(v), `the restored world's pane lacks ${v}: ` + JSON.stringify(restored));
    // CONTROL: an ordinary named world (no restore mark) gets none of it, so the guard is keyed on the mark, not on
    // "a named world".
    const plain = paneEnvIn5536('qa');
    assert.ok(plain.includes('KOSMOS_WORLD=qa'), 'premise: the plain launch ran in qa: ' + JSON.stringify(plain));
    assert.equal(plain.filter((v) => v.startsWith('GIT_CONFIG_')).length, 0, 'an ordinary world was given the git guard: ' + JSON.stringify(plain));
    // CONTROL 2: a named world whose folder EXISTS and has no mark (qa above has no folder, so it only takes the
    // certainly-absent branch).
    made2 = worlds.createWorld(worlds.baseRoot(process.env), 'Plain 5536');
    assert.ok(fs.existsSync(worlds.worldBaseDir(worlds.baseRoot(process.env), made2)), 'premise: the plain world has a folder');
    const plain2 = paneEnvIn5536(made2.id);
    assert.equal(plain2.filter((v) => v.startsWith('GIT_CONFIG_')).length, 0, 'an existing unmarked world was given the guard: ' + JSON.stringify(plain2));
  } finally {
    if (made2) { try { worlds.hideWorld(worlds.baseRoot(process.env), made2.id); } catch { /* the sandbox goes with the run */ } }
    try { worlds.hideWorld(worlds.baseRoot(process.env), made.world.id); } catch { /* likewise */ }
  }
});

test('kosmos#5536 4c-1: the mark beside the agent\'s own folder guards it even when the launch reads another base', WIN_BASH_SUPERVISOR, () => {
  const worlds = require('./worlds');
  const restoreworld = require('./restoreworld');
  const made = restoreworld.prepareRestoreWorld(worlds.baseRoot(process.env), { member: 'Base Elsewhere', memberId: 'm-5536-b', now: Date.UTC(2026, 9, 29) });
  assert.ok(made.ok, made.because || 'no restored world');
  const workdir = nodePath.join(made.dir, 'workers', 'probe');
  fs.mkdirSync(workdir, { recursive: true });
  // The launch's own environment names another base, where this world does not exist (the board made it under the
  // test's base), so isRestoredWorld answers "not there" and only the workdir check can see the mark.
  const elsewhere = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'base-elsewhere-'));
  try {
    const env = paneEnvIn5536(made.world.id, { workdir, env: { AGENT_WORKFORCE_DATA: elsewhere } });
    for (const v of GIT_GUARD_5536) assert.ok(env.includes(v), `the restored agent's pane lacks ${v} when the base differs: ` + JSON.stringify(env));
    // CONTROL: the same other-base launch, its working folder two levels under a folder with no mark, gets no guard,
    // so the check reads the mark rather than answering yes for any absolute folder.
    const unmarked = nodePath.join(elsewhere, 'world-like', 'workers', 'probe');
    fs.mkdirSync(unmarked, { recursive: true });
    const plain = paneEnvIn5536(made.world.id, { workdir: unmarked, env: { AGENT_WORKFORCE_DATA: elsewhere } });
    assert.equal(plain.filter((v) => v.startsWith('GIT_CONFIG_')).length, 0, 'a folder with no mark above it was guarded: ' + JSON.stringify(plain));
  } finally {
    fs.rmSync(elsewhere, { recursive: true, force: true });
    try { worlds.hideWorld(worlds.baseRoot(process.env), made.world.id); } catch { /* the sandbox goes with the run */ }
  }
});

test('kosmos#5536 4c-1: the supervisor names the same mark file as restoreworld.js', () => {
  const sup = fs.readFileSync(nodePath.join(__dirname, '..', 'bin', 'agent-supervisor.sh'), 'utf8');
  const mod = fs.readFileSync(nodePath.join(__dirname, 'restoreworld.js'), 'utf8');
  const m = mod.match(/const RESTORED_MARK = '([^']+)'/);
  assert.ok(m, 'restoreworld.js no longer defines RESTORED_MARK as a literal; re-aim this test');
  assert.ok(sup.includes(`"$(dirname "$(dirname "$WORKDIR")")/${m[1]}"`), `the supervisor's workdir check does not name ${m[1]}`);
});

test('kosmos#5536 4c-1: the guard is never exported into the supervisor shell (a cold-started tmux server would hand it to every pane)', () => {
  const src = fs.readFileSync(nodePath.join(__dirname, '..', 'bin', 'agent-supervisor.sh'), 'utf8');
  assert.ok(/RESTORED_WORLD="\$\("\$NODE_BIN" -e/.test(src), 'the restored check moved; re-aim this test at it');
  // A pin on the export forms only (export, declare -x, set -a), not on every way a value could leak.
  assert.equal(/export[^\n]*GIT_CONFIG_/.test(src), false, 'a GIT_CONFIG_ variable is exported in the supervisor');
  assert.equal(/export[^\n]*RESTORED_WORLD/.test(src), false, 'RESTORED_WORLD is exported in the supervisor');
  assert.equal(/declare\s+-[a-z]*x[^\n]*(GIT_CONFIG_|RESTORED_WORLD)/.test(src), false, 'declare -x on the guard');
  assert.equal(/^\s*set\s+-[a-z]*a/m.test(src), false, 'set -a would export every assignment, the guard included');
});

test('#3038: createdCount() counts creations (created + partial), never refusals -- so the beacon grows with creations, not the running roster', () => {
  create.setRunner(() => ({ ok: true }));
  create.setDryRun(false);
  const before = create.createdCount();
  const logLenBefore = create.createdLog().length;

  // A real CREATED must grow the count by exactly 1.
  const made = create.createAgent({ ...BINS, name: 'count-fixture-ick', role: 'pm' });
  assert.equal(made.outcome, create.OUTCOME.CREATED, made.because || '');
  assert.equal(create.createdCount(), before + 1, 'a CREATED grows createdCount by exactly 1');

  // A REFUSED (duplicate name) writes a birth-log line but must NOT grow the count.
  const dup = create.createAgent({ ...BINS, name: 'count-fixture-ick', role: 'pm' });
  assert.equal(dup.outcome, create.OUTCOME.REFUSED);
  assert.equal(create.createdCount(), before + 1, 'a REFUSED does not grow createdCount (nothing was made)');
  assert.ok(create.createdLog().length >= logLenBefore + 2, 'both attempts (incl. the refusal) were recorded in the birth log');

  // Consistency: createdCount == the created+partial entries in the birth log (the same "created
  // or partial line is the tie" interpretation register.js uses), MINUS the setup guide Kosmos
  // made by itself (#4350: createdBy 'kosmos', role 'setup', a guide purpose). Stated here in
  // full rather than borrowed from create.js, so this test is a second statement of the rule.
  const sa = require('./setup-assistant');
  const autoGuide = (e) => e.createdBy === sa.GUIDE_CREATED_BY && e.role === sa.SETUP_ROLE_KEY
    && sa.GUIDE_PURPOSE_PREFIXES.some((p) => String(e.purpose || '').startsWith(p));
  const expected = create.createdLog()
    .filter((e) => (e.outcome === create.OUTCOME.CREATED || e.outcome === create.OUTCOME.PARTIAL) && !autoGuide(e)).length;
  assert.equal(create.createdCount(), expected, 'createdCount matches the created+partial birth-log entries, less the auto guide');
});

test('#4006: a new agent never inherits a failed-restart record left under its name', () => {
  const disruption = require('./disruption');
  create.setRunner(() => ({ ok: true }));
  create.setDryRun(false);
  disruption.begin('failheir', 'restart');
  disruption.fail('failheir', null);
  assert.equal(disruption.read('failheir').failed, true, 'precondition: a failed record is on file under the name');
  const made = create.createAgent({ ...BINS, name: 'failheir', role: 'pm' });
  assert.equal(made.outcome, create.OUTCOME.CREATED, made.because || '');
  assert.equal(disruption.read('failheir').found, false, 'the new agent was born under an old failed-restart record');
});

test('#5957 slice 3: a new agent never inherits an old agent\'s last report under its name', () => {
  const liveness = require('./liveness');
  create.setRunner(() => ({ ok: true }));
  create.setDryRun(false);
  liveness.seen('idleheir', new Date(Date.now() - 40 * 86400000).toISOString());
  assert.equal(liveness.read('idleheir').found, true, 'precondition: an old report is on file under the name');
  const made = create.createAgent({ ...BINS, name: 'idleheir', role: 'pm' });
  assert.equal(made.outcome, create.OUTCOME.CREATED, made.because || '');
  assert.equal(liveness.read('idleheir').found, false, 'the new agent was born under an old last report');
});

test('kosmos#11392: a new agent never starts out reading an old agent\'s last self-report under its name', () => {
  const selfreport = require('./selfreport');
  create.setRunner(() => ({ ok: true }));
  create.setDryRun(false);
  const blocked = { state: 'blocked', because: 'Not signed in. To authenticate without a browser, run: grok login --device-code', on: 'provider api (authentication_failed)', owner: 'provider', by: 'auto' };
  assert.equal(selfreport.record('authheir', blocked).recorded, true, 'precondition: the report was written');
  assert.equal(selfreport.record('authbystander', blocked).recorded, true, 'precondition: the bystander report was written');
  assert.equal(selfreport.read('authheir').state, 'blocked', 'precondition: an old blocked report is on file under the name');
  const made = create.createAgent({ ...BINS, name: 'authheir', role: 'pm' });
  assert.equal(made.outcome, create.OUTCOME.CREATED, made.because || '');
  assert.notEqual(selfreport.read('authheir').state, 'blocked', 'the new agent was born reading the old agent\'s block');
  // CONTROL: only the new agent's name is cleared.
  assert.equal(selfreport.read('authbystander').state, 'blocked', 'CONTROL: another name\'s report was cleared too');
});

test('#5534: a company policy in force refuses creating or switching an agent onto a provider it does not allow', WIN_TASK_STUB, () => {
  recorder();
  create.setDryRun(false);
  const orgpolicy = require('./orgpolicy');
  fs.writeFileSync(orgpolicy.APPLIED(), JSON.stringify({ org: 'org-1', version: 1, applied_at: 1,
    policy: { providers_allowed: ['anthropic'], models_allowed: null } }));
  try {
    const r = create.createAgent({ ...BINS, name: 'policyblocked', role: 'pm', provider: 'openai' });
    assert.equal(r.outcome, create.OUTCOME.REFUSED, r.because);
    assert.match(r.because, /policy does not allow OpenAI \(ChatGPT\) for new agents/);
    assert.equal(fs.existsSync(nodePath.join(process.env.AGENT_WORKFORCE_WORKERS || '', 'policyblocked')), false, 'a refused agent left a folder');
    const ok = create.createAgent({ ...BINS, name: 'policyok', role: 'pm' });
    assert.equal(ok.outcome, create.OUTCOME.CREATED, 'CONTROL: an allowed provider is created: ' + ok.because);
    const sw = create.setProvider('policyok', 'openai', BINS);
    assert.equal(sw.outcome, create.OUTCOME.REFUSED, 'a switch onto a disallowed provider went through');
    assert.match(sw.because, /policy does not allow OpenAI \(ChatGPT\) for new agents/);
    // Models: the policy lists one Claude model by its full id; its key is accepted for it, another model is not.
    fs.writeFileSync(orgpolicy.APPLIED(), JSON.stringify({ org: 'org-1', version: 2, applied_at: 1,
      policy: { providers_allowed: ['anthropic'], models_allowed: { anthropic: ['claude-sonnet-5'] } } }));
    const badModel = create.createAgent({ ...BINS, name: 'policymodel', role: 'pm', model: 'haiku' });
    assert.equal(badModel.outcome, create.OUTCOME.REFUSED, 'an agent on a disallowed model was created');
    assert.match(badModel.because, /does not allow the model haiku/);
    const toHaiku = create.setModel('policyok', 'haiku');
    assert.equal(toHaiku.outcome, create.OUTCOME.REFUSED, 'a switch onto a disallowed model went through');
    assert.match(toHaiku.because, /does not allow the model haiku/);
    const toSonnet = create.setModel('policyok', 'sonnet');
    assert.equal(toSonnet.outcome, create.OUTCOME.CREATED, 'CONTROL: the listed model (by its key) is allowed: ' + toSonnet.because);
    const bySonnetKey = create.createAgent({ ...BINS, name: 'policysonnet', role: 'pm', model: 'sonnet' });
    assert.equal(bySonnetKey.outcome, create.OUTCOME.CREATED, 'a create by key, listed by full id, was refused: ' + bySonnetKey.because);
    // Review 3: no model named runs whatever Claude Code picks for the account, which no list can name: refused.
    fs.writeFileSync(orgpolicy.APPLIED(), JSON.stringify({ org: 'org-1', version: 3, applied_at: 1,
      policy: { providers_allowed: ['anthropic', 'openai'], models_allowed: { anthropic: ['opus'] } } }));
    const noModel = create.createAgent({ ...BINS, name: 'policydefault', role: 'pm' });
    assert.equal(noModel.outcome, create.OUTCOME.REFUSED, 'a model-less Claude agent was created under a model list');
    assert.match(noModel.because, /allows only some models on Anthropic Claude/);
  } finally {
    fs.rmSync(orgpolicy.APPLIED(), { force: true });
  }
  const after = create.createAgent({ ...BINS, name: 'policygone', role: 'pm', provider: 'openai' });
  assert.doesNotMatch(String(after.because || ''), /company's policy/, 'CONTROL: with no policy in force the provider is not refused for policy');
  const plain = create.createAgent({ ...BINS, name: 'policynone', role: 'pm' });
  assert.equal(plain.outcome, create.OUTCOME.CREATED, 'CONTROL: with no policy an ordinary create succeeds: ' + plain.because);
});

test('#5534 review 2/3: Gemini without a model is its pinned default, and a switch is asked about the model picked with it', WIN_TASK_STUB, () => {
  recorder();
  create.setDryRun(false);
  const orgpolicy = require('./orgpolicy');
  fs.writeFileSync(orgpolicy.APPLIED(), JSON.stringify({ org: 'org-1', version: 1, applied_at: 1,
    policy: { providers_allowed: null, models_allowed: { google: ['gemini-2.5-pro'], anthropic: ['opus'] } } }));
  try {
    const g = create.policyAllows('google', '');
    assert.equal(g.ok, false);
    assert.match(g.because, /does not allow the model gemini-2\.5-flash on Google Gemini \(API key\)/, 'Gemini without a model was not asked about its pinned default');
    assert.equal(create.policyAllows('xai', '').ok, true, 'CONTROL: a provider with no list needs no model');
    assert.equal(create.policyAllows('google', 'gemini-2.5-pro').ok, true, 'CONTROL: the listed Gemini model');
    fs.writeFileSync(orgpolicy.APPLIED(), JSON.stringify({ org: 'org-1', version: 2, applied_at: 1,
      policy: { providers_allowed: null, models_allowed: { google: ['gemini-2.5-flash'], anthropic: ['opus'] } } }));
    assert.equal(create.policyAllows('google', '').ok, true, 'Gemini without a model runs its pinned default, which is listed');
    // The agent is on Claude. Creating it on OpenAI here only passed where Codex is installed (CI found no runner),
    // and a real cross-provider switch under a policy is the route test's (server.switch-model-5429.test.js).
    // Here: the policy is asked BEFORE the "already runs on Claude" refusal, so the model-less switch is refused by
    // the policy's own sentence, and the switch with a listed model gets past the policy to that refusal.
    const made = create.createAgent({ ...BINS, name: 'switchpick', role: 'pm', model: 'opus' });
    assert.equal(made.outcome, create.OUTCOME.CREATED, made.because);
    const noPick = create.setProvider('switchpick', 'anthropic', BINS);
    assert.equal(noPick.outcome, create.OUTCOME.REFUSED, 'a switch onto the default model, which the list leaves out, went through');
    assert.match(noPick.because, /allows only some models on Anthropic Claude/);
    const picked = create.setProvider('switchpick', 'anthropic', { ...BINS, model: ' opus ' });
    assert.match(String(picked.because), /already runs on/, 'CONTROL: a switch with a listed model got past the policy: ' + picked.because);
  } finally {
    fs.rmSync(orgpolicy.APPLIED(), { force: true });
  }
});

test('#5534 review 4: a Gemini agent set back to its default is the pinned model; Grok too; a failing policy never blocks', WIN_LAUNCHD, () => {
  recorder();
  create.setDryRun(false);
  const orgpolicy = require('./orgpolicy');
  fs.writeFileSync(orgpolicy.APPLIED(), JSON.stringify({ org: 'org-1', version: 1, applied_at: 1,
    policy: { providers_allowed: null, models_allowed: { google: ['gemini-2.5-flash', 'gemini-2.5-pro'], xai: ['grok-4.6'] } } }));
  try {
    const name = 'gemini-policy';
    const out = create.createAgent({ ...BINS, geminiBin: GEMINI_BIN, name, role: 'pm', provider: 'google', model: 'gemini-2.5-pro' });
    assert.equal(out.outcome, create.OUTCOME.CREATED, out.because);
    const back = create.setModel(name, '');
    assert.equal(back.outcome, create.OUTCOME.CREATED, 'setting Gemini back to its pinned default, which is listed, was refused: ' + back.because);
    assert.equal(create.policyAllows('xai', '').ok, true, 'Grok without a model runs its pinned default, which is listed');
    fs.writeFileSync(orgpolicy.APPLIED(), JSON.stringify({ org: 'org-1', version: 2, applied_at: 1,
      policy: { providers_allowed: null, models_allowed: { google: ['gemini-2.5-pro'], xai: ['grok-9'] } } }));
    assert.match(String(create.policyAllows('xai', '').because), /does not allow the model grok-4\.6 on xAI Grok/);
    assert.equal(create.setModel(name, '').outcome, create.OUTCOME.REFUSED, 'CONTROL: the default, now unlisted, is refused');
    const realAllows = orgpolicy.allows;
    orgpolicy.allows = () => { throw new Error('policy code broke'); };
    try {
      assert.equal(create.policyAllows('xai', '').ok, true, 'a throwing policy check blocked a create');
    } finally {
      orgpolicy.allows = realAllows;
    }
  } finally {
    fs.rmSync(orgpolicy.APPLIED(), { force: true });
  }
});

test('#5534 slice 3: a new agent gets the company\'s AI policy at birth, and none once the policy is cleared', () => {
  recorder();
  create.setDryRun(false);
  const orgpolicy = require('./orgpolicy');
  const policy = require('./policy');
  const projects = require('./projects');
  fs.mkdirSync(require('node:path').dirname(orgpolicy.APPLIED()), { recursive: true });
  fs.writeFileSync(orgpolicy.APPLIED(), JSON.stringify({ org: 'org_1', version: 2, iat: 1, applied_at: 1791500000,
    policy: { providers_allowed: null, models_allowed: null, ai_policy: { name: 'Acme legal', text: 'Never paste client names into a prompt.' } } }));
  try {
    const made = create.createAgent({ ...BINS, name: 'pol-born', role: 'pm' });
    assert.equal(made.outcome, create.OUTCOME.CREATED, made.because);
    const text = fs.readFileSync(create.instructionFile('pol-born'), 'utf8');
    const found = projects.findBlock(text, policy.START, policy.END);
    assert.ok(found && !found.ambiguous, 'a new agent was born without the AI policy block');
    assert.ok(text.includes('Never paste client names into a prompt.'), 'the company text did not reach a new agent');
  } finally { orgpolicy.clear(); }
  // CONTROL: with no company policy and no policy of the person's, no block is written.
  const bare = create.createAgent({ ...BINS, name: 'pol-bare', role: 'pm' });
  assert.equal(bare.outcome, create.OUTCOME.CREATED, bare.because);
  assert.equal(projects.findBlock(fs.readFileSync(create.instructionFile('pol-bare'), 'utf8'), policy.START, policy.END), null, 'a block was written with no policy');
});

/* #5977: creating an agent on Qwen (provider alibaba, the codex runner on a Qwen account). The account is required
   and becomes the codex account home; a model is refused (the account names it); an unknown or unusable account is
   refused before anything is written. */
// #5977: these drive the launchd job, so they skip on a Windows host like the rest of this file's (WIN_LAUNCHD).
// Windows refuses Qwen (review 3); that refusal has its own test (engine/qwen-review2-5977, platform 'win32').
test('#5977: createAgent on Qwen runs codex with the named Qwen account as its home, and refuses without one', WIN_LAUNCHD, () => {
  recorder();
  create.setDryRun(false);
  const qwen = require('./qwenaccounts');
  const acct = nodePath.join(process.env.AGENT_WORKFORCE_HOME, qwen.DIR_PREFIX + 'create-test');
  qwen.storeEndpoint(acct, { baseUrl: 'http://localhost:11434/v1', model: 'kosmos-qwen2.5-7b-16k:latest', contextWindow: 16384 });
  const made = create.createAgent({ ...BINS, name: 'qw-create', role: 'pm', provider: 'alibaba', codexBin: CODEX_BIN, account: acct });
  assert.equal(made.outcome, create.OUTCOME.CREATED, made.because);
  assert.equal(plistArgs('qw-create')[8], 'codex');
  assert.equal(jobEnv('qw-create', 'CODEX_HOME'), acct, 'the Qwen account folder is the codex account home');
  assert.equal(store.readProfile('qw-create').provider, 'alibaba');
  assert.equal(create.jobProvider(create.readJob('qw-create')), 'alibaba');

  const none = create.createAgent({ ...BINS, name: 'qw-create-none', role: 'pm', provider: 'alibaba', codexBin: CODEX_BIN });
  assert.equal(none.outcome, create.OUTCOME.REFUSED);
  assert.match(none.because, /pick which Qwen account/);
  const unknown = create.createAgent({ ...BINS, name: 'qw-create-unknown', role: 'pm', provider: 'alibaba', codexBin: CODEX_BIN, account: nodePath.join(process.env.AGENT_WORKFORCE_HOME, qwen.DIR_PREFIX + 'nope') });
  assert.match(unknown.because, /do not know that Qwen account/);
  const model = create.createAgent({ ...BINS, name: 'qw-create-model', role: 'pm', provider: 'alibaba', codexBin: CODEX_BIN, account: acct, model: 'gpt-5.2' });
  assert.match(model.because, /runs the model its Qwen account names/);
  for (const n of ['qw-create-none', 'qw-create-unknown', 'qw-create-model']) {
    assert.equal(create.readJob(n), null, `${n}: nothing was written for a refused create`);
  }
});

/* #7206 slice 1b: creating an agent on DeepSeek (a vendor on the claude runner). Off by default: refused in its own words
   and nothing written. On: the named account is required and becomes CLAUDE_CONFIG_DIR, recorded for Repair; a model
   and an unknown account are refused before anything is written. */
test('#7206: createAgent on DeepSeek is refused while the switch is off, and runs claude on the named account when on', WIN_LAUNCHD, () => {
  recorder();
  create.setDryRun(false);
  const compat = require('./anthropiccompat');
  const acct = nodePath.join(process.env.AGENT_WORKFORCE_HOME, '.kosmos-deepseek-create-test');
  compat.storeAccount(acct, { vendor: 'deepseek', model: 'deepseek-chat', key: 'sk-deepseek-create-0123456789' });
  const sw = require('../test-support/compat-switch');
  try {
    sw.set(false);
    const off = create.createAgent({ ...BINS, name: 'ds-create-off', role: 'pm', provider: 'deepseek', account: acct, platform: 'darwin' });
    assert.equal(off.outcome, create.OUTCOME.REFUSED);
    assert.equal(off.because, 'DeepSeek is not available in Kosmos yet');
    assert.equal(create.readJob('ds-create-off'), null, 'the switch is off and a job was written');

    sw.set(true);
    const made = create.createAgent({ ...BINS, name: 'ds-create', role: 'pm', provider: 'deepseek', account: acct, platform: 'darwin' });
    assert.equal(made.outcome, create.OUTCOME.CREATED, made.because);
    assert.equal(create.readJob('ds-create').runner, 'claude');
    assert.equal(jobEnv('ds-create', 'CLAUDE_CONFIG_DIR'), acct, 'the DeepSeek account folder is the claude config dir');
    assert.equal(store.readProfile('ds-create').provider, 'deepseek');
    assert.equal(store.readProfile('ds-create').vendorAccount, acct, 'Repair would rebuild it without its account');
    assert.equal(create.jobProvider(create.readJob('ds-create')), 'deepseek');

    const none = create.createAgent({ ...BINS, name: 'ds-create-none', role: 'pm', provider: 'deepseek', platform: 'darwin' });
    assert.match(none.because, /pick which DeepSeek account/);
    const unknown = create.createAgent({ ...BINS, name: 'ds-create-unknown', role: 'pm', provider: 'deepseek', account: nodePath.join(process.env.AGENT_WORKFORCE_HOME, '.kosmos-deepseek-nope'), platform: 'darwin' });
    assert.match(unknown.because, /do not know that DeepSeek account/);
    const model = create.createAgent({ ...BINS, name: 'ds-create-model', role: 'pm', provider: 'deepseek', account: acct, model: 'claude-opus-5', platform: 'darwin' });
    assert.match(model.because, /runs the model its DeepSeek account names/);
    for (const n of ['ds-create-none', 'ds-create-unknown', 'ds-create-model']) {
      assert.equal(create.readJob(n), null, `${n}: nothing was written for a refused create`);
    }
  } finally { sw.set(false); }
});

test('#5977: a Qwen agent moves between Qwen accounts with setAccount, refuses an OpenAI folder there, and refuses a model change', WIN_LAUNCHD, () => {
  recorder();
  create.setDryRun(false);
  const qwen = require('./qwenaccounts');
  const a = nodePath.join(process.env.AGENT_WORKFORCE_HOME, qwen.DIR_PREFIX + 'move-a');
  const b = nodePath.join(process.env.AGENT_WORKFORCE_HOME, qwen.DIR_PREFIX + 'move-b');
  for (const d of [a, b]) qwen.storeEndpoint(d, { baseUrl: 'http://localhost:11434/v1', model: 'kosmos-qwen2.5-7b-16k:latest', contextWindow: 16384 });
  assert.equal(create.createAgent({ ...BINS, name: 'qw-move', role: 'pm', provider: 'alibaba', codexBin: CODEX_BIN, account: a }).outcome, create.OUTCOME.CREATED);
  const moved = create.setAccount('qw-move', b);
  assert.equal(moved.outcome, create.OUTCOME.CREATED, moved.because);
  assert.equal(jobEnv('qw-move', 'CODEX_HOME'), b);
  const openaiHome = nodePath.join(process.env.AGENT_WORKFORCE_HOME, '.codex-qw-move');
  fs.mkdirSync(openaiHome, { recursive: true });
  const toOpenai = create.setAccount('qw-move', openaiHome);
  assert.equal(toOpenai.outcome, create.OUTCOME.REFUSED);
  assert.match(toOpenai.because, /switch its provider/);
  assert.equal(jobEnv('qw-move', 'CODEX_HOME'), b, 'the refused move changed nothing');
  const m = create.setModel('qw-move', 'gpt-5.2');
  assert.equal(m.outcome, create.OUTCOME.REFUSED);
  assert.match(m.because, /change the model on the account instead/);
});

test('#8617: a new agent has its Files folder from birth, beside its instructions file, empty', () => {
  recorder();
  create.setDryRun(false);
  const dmfiles = require('./dmfiles');
  const dir = dmfiles.filesDir('files-born');
  assert.equal(fs.existsSync(dir), false, 'PRECONDITION: no Files folder before the agent is made');
  const made = create.createAgent({ ...BINS, name: 'files-born', role: 'pm' });
  assert.equal(made.outcome, create.OUTCOME.CREATED, made.because);
  const path = require('node:path');
  assert.equal(path.dirname(dir), path.dirname(create.instructionFile('files-born')), 'the folder sits beside the instructions file');
  assert.ok(fs.lstatSync(dir).isDirectory(), 'the agent was made with no Files folder');
  assert.deepEqual(fs.readdirSync(dir), [], 'the new Files folder is empty');
  assert.equal(made.steps.some((st) => /Files folder/.test(st.label || '')), false, 'a folder that was made must not be reported as a failed step');
});
