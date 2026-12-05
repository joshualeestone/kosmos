/**
 * THE #2129 ONE-CLICK FALLBACK ROUTE, DRIVEN OVER HTTP.
 * POST /api/agent/:name/trust-and-restart.
 *
 * 🛑 WHY THIS FILE EXISTS. The keystone fix (#2382) auto-trusts a fresh agent's
 * folder by keying the write on the on-disk realpath the runner looks up. This
 * route is the insurance for the case that fix cannot reach -- a silent write
 * failure, or a runner that changes its trust format -- where the agent still
 * lands on the terminal trust menu a white-collar user cannot answer. So the
 * two properties worth pinning by CONTENT (a source regex sees neither) are:
 *   1. the trust key it writes is the NATIVE realpath -- the same call the
 *      runner uses -- so the escape and the create-time write can never
 *      disagree about spelling (the exact #2382 divergence; on Windows, Claude Code's key is that path with forward
 *      slashes, #2281, and codex's is it single-quoted); and
 *   2. the trust write is BEST-EFFORT and NON-GATING: a failed write still
 *      restarts, because the restart is the half that unbricks the agent. A
 *      route that withheld the restart on a trust-write refusal would leave the
 *      agent exactly as stuck as before while reporting a failure.
 *
 * 🛑 WHY ITS OWN FILE, NOT server.test.js: that suite states it NEVER sets
 * AGENT_WORKFORCE_HOME, and arms reason from it. A default-account trust write
 * resolves defaultAgentConfig() = AGENT_WORKFORCE_HOME/.claude.json (and the
 * codex home likewise), so an unsealed run would write the OPERATOR'S REAL
 * ~/.claude.json / ~/.codex. This file seals its own roots -- all of them,
 * both providers -- so the default-account arm (the fresh-user catastrophe
 * itself) can be exercised without touching a real config.
 */

require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
const test = require('node:test');
const jobfix = require('./test-support/jobfixture');   // #5432: the agent's job as this platform writes it (plist / systemd unit)
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const nodePath = require('node:path');

/* Seal BEFORE requiring anything: the trust/create modules resolve their homes
   per call, but the rule is seal-first rather than depend on which is lazy. */
const SANDBOX = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'srv-trust-restart-2129-'));
const HOME = nodePath.join(SANDBOX, 'home');
const BIN = nodePath.join(SANDBOX, 'bin');
for (const d of [HOME, BIN, nodePath.join(SANDBOX, 'data'), nodePath.join(SANDBOX, 'workers'),
  nodePath.join(SANDBOX, 'launch'), nodePath.join(SANDBOX, 'projects')]) {
  fs.mkdirSync(d, { recursive: true });
}
process.env.AGENT_WORKFORCE_HOME = HOME;
process.env.AGENT_WORKFORCE_DATA = nodePath.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = nodePath.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = nodePath.join(SANDBOX, 'launch');
// #5432: on Linux the agent's job is a systemd user unit, kept in this sandbox too (a sandboxed board without it refuses
// every systemd call, so a create ends partial on a Linux runner). macOS and Windows never read it.
process.env.AGENT_WORKFORCE_SYSTEMD_DIR = require('node:path').join(process.env.AGENT_WORKFORCE_LAUNCH, 'systemd', 'user');
process.env.AGENT_WORKFORCE_PROJECTS = nodePath.join(SANDBOX, 'projects');
/* 🛑 EVERY ROOT THAT COULD FALL BACK TO A REAL CONFIG, both providers. A
   default-account claude trust write targets defaultAgentConfig(), a default
   codex one targets defaultAgentCodexHome(); each reads AGENT_WORKFORCE_HOME
   but ALSO an explicit override, and an ambient override on a developer's box
   would walk straight through the HOME seal into a real file. Delete them. */
delete process.env.AGENT_WORKFORCE_CLAUDE_CONFIG;
delete process.env.CLAUDE_CONFIG_DIR;
delete process.env.AGENT_WORKFORCE_CODEX_HOME;
delete process.env.CODEX_HOME;

const CLAUDE_BIN = nodePath.join(BIN, 'claude');
const CODEX_BIN = nodePath.join(BIN, 'codex');
const TMUX_BIN = nodePath.join(BIN, 'tmux');
fs.writeFileSync(TMUX_BIN, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
// kosmos#9262: the runner stand-ins through runnerstub, so Windows can run them too (a .cmd beside each)
for (const n of ['claude', 'codex']) require('./test-support/runnerstub').writeRunnerStub(BIN, n);
process.env.AGENT_WORKFORCE_CLAUDE_BIN = CLAUDE_BIN;
process.env.AGENT_WORKFORCE_CODEX_BIN = CODEX_BIN;

/* The shared fake tmux + pane file, so an agent reads as RUNNING from the real
   producer (fleet), not a hand-typed pane line. The restart only runs on an
   agent it can confirm is ours and live. */
const FAKE_TMUX = nodePath.join(__dirname, 'test-support', 'fake-tmux.sh');
const PANES = nodePath.join(SANDBOX, 'panes.txt');
process.env.AGENT_WORKFORCE_TMUX_BIN = FAKE_TMUX;
process.env.AGENT_WORKFORCE_FAKE_PANES = PANES;

/* kosmos#9262: on Windows the roster reads fake tmux's panes in process (faketmux-win, nothing elsewhere), so the restart
   finds this agent as the board's own; after every variable above, which it reads when it is asked. */
require('./test-support/faketmux-win').serveOnWindows();
const fleet = require('./test-support/fleet');
const create = require('./engine/create');
const trust = require('./engine/trust');
const store = require('./engine/store');
const { KEY } = require('./engine/trust');

/* kosmos#9262: on Windows the running agents, for the restart's stop and its did-it-come-up look (jobfix.win32Processes:
   the live list, taskkill, and the supervisor's state file); null elsewhere. */
const procs = process.platform === 'win32' ? jobfix.win32Processes() : null;
/* Make an agent Kosmos would recognise: a folder, a launch job for the given
   runner/account, a profile, and a running pane. Returns the worker folder,
   which is what the trust write is keyed on. */
function born(name, { runner = 'claude', configDir = null } = {}) {
  fs.mkdirSync(create.AGENTS_DIR, { recursive: true });
  fs.mkdirSync(create.workerDir(name), { recursive: true });
  const bin = runner === 'codex' ? CODEX_BIN : CLAUDE_BIN;
  fs.writeFileSync(jobfix.jobPath(name),
    jobfix.jobFor(name, bin, TMUX_BIN, null, configDir, runner), 'utf8');
  store.writeProfile(name, { provider: runner === 'codex' ? 'openai' : 'anthropic' });
  /* Running, or restart answers on a refusal branch and the arm proves nothing. */
  fs.writeFileSync(PANES, fleet.line({ session: name + '-discord', title: 'working' }) + '\n');
  // kosmos#9262: on Windows a running agent is a process, which the restart finds through the table, not a pane
  if (procs) { procs.reset(); procs.start(name, runner); }   // a fresh table per arm, so no arm reads another's agent
  const job = create.readJob(name);
  assert.ok(job && job.runner === runner,
    'the seeded agent is not readable as a ' + runner + ' job, so every assertion below would be right for the wrong reason: ' + JSON.stringify(job));
  /* ⚠️ RECOMPUTED AFTER writeProfile RECORDS THE DIR. workerDir() returns the raw
     WORKERS/name path until a profile is on disk, then returns the RECORDED
     (realpath-resolved) dir. The route resolves the folder AFTER born has run,
     so it sees the recorded spelling -- return that, or an arm compares the
     trust key against a path the route never used. */
  return create.workerDir(name);
}

/* 🔑 THE SEAM THAT MAKES DRIVING THE RESTART SAFE, and it is not DRY_RUN.
   run() consults `runner` before DRY_RUN, so this intercepts launchctl and tmux
   while the trust write (which does not shell out) runs for real.
   ⚠️ has-session must answer GONE after the kill, or remove.restart -- which
   re-checks and refuses to claim a restart over a live window -- lands every
   call on its partial branch. This answers the way a real tmux does once the
   session is closed. */
// #5500: and systemctl, as systemd answers it, for the Linux job (on a Mac it answers nothing and falls through).
const systemd = jobfix.systemdStub();
/* kosmos#9262: on Windows a restart's Task Scheduler and taskkill steps go to jobfixture's stand-ins (jobfix.win32Step,
   null off Windows), so its /End and /Run reach the task file the test wrote and its kill reaches the process table. */
const fakeRun = (file, args) => jobfix.win32Step(file, args) || systemd(file, args) || (Array.isArray(args) && args[0] === 'has-session'
  ? { ok: false, code: 1 }
  : { ok: true, stdout: '' });
create.setRunner(fakeRun);
/* remove.js keeps its OWN runner: the restart lives there, so intercepting only
   create leaves the window-close shelling out for real. */
require('./engine/remove').setRunner(fakeRun);

const { start, server } = require('./server');
let base = '';

test.before(async () => {
  await start(0);
  base = 'http://127.0.0.1:' + server.address().port;
});
test.after(() => {
  try { server.close(); } catch { /* the port is going away anyway */ }
  create.setRunner(null);
  require('./engine/remove').setRunner(null);
  if (procs) procs.stop();   // kosmos#9262: win32stop's seams back, and the table's rows and state files gone
});

async function trustAndRestart(name) {
  const res = await fetch(base + '/api/agent/' + encodeURIComponent(name) + '/trust-and-restart', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{}',
  });
  return { status: res.status, body: await res.json() };
}

test('a Claude default-account agent: the trust key is the NATIVE realpath, and it restarts', async () => {
  const name = 'tr-claude-default';
  const folder = born(name);
  const r = await trustAndRestart(name);

  assert.equal(r.status, 200, 'the route did not answer 200: ' + JSON.stringify(r.body));
  assert.equal(r.body.trusted && r.body.trusted.wrote, true, 'the trust write was not reported done: ' + JSON.stringify(r.body.trusted));
  assert.equal(r.body.trusted.runner, 'claude', JSON.stringify(r.body.trusted));
  assert.equal(r.body.outcome, 'restarted', 'the agent was not restarted: ' + JSON.stringify(r.body));

  /* The default-account write lands in AGENT_WORKFORCE_HOME/.claude.json. */
  const cfgPath = nodePath.join(HOME, '.claude.json');
  assert.ok(fs.existsSync(cfgPath), 'the default-account config was not created (createIfAbsent should have made it)');
  const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));

  /* 🔑 THE KEYSTONE PROPERTY. The runner looks its cwd up by the OS realpath
     (process.cwd()/canonicalize), which fs.realpathSync.native returns. If the
     route keyed on the raw folder path (or plain fs.realpathSync, which does
     NOT case-fold on macOS) this key would be absent and the menu would fire.
     The route MUST have written under the native spelling. */
  /* On Windows Claude Code reads the forward-slash spelling of the path (measured on a real Windows box, #2281,
     engine/trust.win32-key-2281.test.js); elsewhere the native realpath is the key as it is. */
  const nativeKey = process.platform === 'win32' ? fs.realpathSync.native(folder).replace(/\\/g, '/') : fs.realpathSync.native(folder);
  assert.ok(cfg.projects && cfg.projects[nativeKey],
    'no trust entry under the native realpath key -- the runner would not find it: keys=' + JSON.stringify(Object.keys(cfg.projects || {})) + ' wanted=' + nativeKey);
  assert.equal(cfg.projects[nativeKey][KEY], true,
    'the folder was not marked trusted under the native key: ' + JSON.stringify(cfg.projects[nativeKey]));
});

test('a codex agent: a trusted [projects.…] block is written (single-quoted on Windows), and it restarts', async () => {
  const name = 'tr-codex-default';
  const folder = born(name, { runner: 'codex' });
  const r = await trustAndRestart(name);

  assert.equal(r.status, 200, 'the route did not answer 200: ' + JSON.stringify(r.body));
  assert.equal(r.body.trusted.runner, 'codex', JSON.stringify(r.body.trusted));
  assert.equal(r.body.outcome, 'restarted', JSON.stringify(r.body));
  const tomlPath = nodePath.join(HOME, '.codex', 'config.toml');
  /* kosmos#9419: off Windows a default-account Codex agent's trust goes into its private home at the restart (the
     supervisor), so the route writes nothing into the person's ~/.codex and says it wrote nothing; it still restarts. */
  if (process.platform !== 'win32') {
    assert.equal(r.body.trusted.wrote, false, JSON.stringify(r.body.trusted));
    assert.match(String(r.body.trusted.because), /its own Codex home when it starts/, JSON.stringify(r.body.trusted));
    assert.equal(fs.existsSync(tomlPath), false, "kosmos#9419: the route wrote into the person's own ~/.codex");
    return;
  }
  assert.equal(r.body.trusted && r.body.trusted.wrote, true, JSON.stringify(r.body.trusted));

  assert.ok(fs.existsSync(tomlPath), 'the codex config.toml was not written');
  const toml = fs.readFileSync(tomlPath, 'utf8');
  /* codex looks the folder up under its own on-disk canonical spelling
     (std::fs::canonicalize), which fs.realpathSync.native mirrors. Assert the
     block trusts the folder AS THE RUNNER SEES IT -- idempotent, so it holds
     whichever spelling create.workerDir happened to return. `folder` is kept
     as the arm's control that the agent was actually seeded. */
  assert.ok(folder, 'the codex agent was not seeded');
  const codexKey = fs.realpathSync.native(create.workerDir(name));
  /* On Windows the key is a TOML literal (single-quoted) holding the backslash path verbatim, which is what codex there
     reads (measured against real codex, engine/create.js tomlProjectKeyString's notes); elsewhere a double-quoted one.
     Chosen by the platform, not by the path, so this does not reuse the product's own rule. */
  const codexHeader = process.platform === 'win32' ? `[projects.'${codexKey}']` : `[projects."${codexKey}"]`;
  assert.ok(toml.includes(codexHeader),
    'no trusted project block for the agent folder as the runner canonicalizes it (' + codexKey + '): ' + toml);
  assert.match(toml, /trust_level = "trusted"/, 'the block does not mark the folder trusted: ' + toml);
});

test('BEST-EFFORT / NON-GATING: a failed trust write still restarts the agent', async (t) => {
  /* Force a soft trust-write REFUSAL without touching any real file: a
     non-default claude account whose .claude.json is a SYMLINK. trustFolder
     refuses a symlinked config (it will not replace somebody's arrangement) and
     returns {ok:false, because:'…symlink…'} rather than throwing. The route
     must then STILL restart -- withholding it would leave the agent as stuck as
     before while reporting a failure, the exact defect this route removes. */
  const name = 'tr-claude-symlink';
  const acct = nodePath.join(SANDBOX, 'acct-symlink');
  fs.mkdirSync(acct, { recursive: true });
  try { fs.symlinkSync(nodePath.join(SANDBOX, 'elsewhere.json'), nodePath.join(acct, '.claude.json')); } catch (e) {
    /* kosmos#9262: Windows makes a file symlink only for an administrator or with Developer Mode on. GitHub's runner is an
       administrator, so on CI a refusal stays a red (the job would otherwise drop this arm without saying so); on a
       person's own Windows computer it skips, with the reason. */
    if (process.platform === 'win32' && e && e.code === 'EPERM' && !require('./tools/windows-tests').onCi(process.env)) { t.skip('this Windows account may not make a file symlink (it needs administrator rights or Developer Mode)'); return; }
    throw e;
  }
  born(name, { configDir: acct });

  const r = await trustAndRestart(name);

  assert.equal(r.status, 200, 'a soft trust-write failure was allowed to gate the restart: ' + JSON.stringify(r.body));
  assert.equal(r.body.trusted && r.body.trusted.wrote, false,
    'control: the trust write should have SOFT-FAILED here, so this arm is not testing what it claims: ' + JSON.stringify(r.body.trusted));
  assert.match(String(r.body.trusted.because || ''), /symlink/,
    'the reason is not the symlink refusal, so the write may have failed for an unrelated reason: ' + JSON.stringify(r.body.trusted));
  assert.equal(r.body.outcome, 'restarted',
    'THE CONTRACT: the restart must run even when the trust write did not: ' + JSON.stringify(r.body));
});

test('an unknown agent: the route ANSWERS (no crash), skips the trust write, and surfaces the restart refusal', async () => {
  const r = await trustAndRestart('no-such-agent-here');
  /* No job -> nothing to key a trust write on -> skipped, not fatal. The
     restart gives its own friendly refusal, and the route carries both. */
  assert.equal(r.status, 400, 'a missing agent should be a friendly 400, not a 200 or a 500: ' + JSON.stringify(r.body));
  assert.equal(r.body.trusted && r.body.trusted.wrote, false, JSON.stringify(r.body.trusted));
  assert.equal(r.body.outcome, 'refused', JSON.stringify(r.body));
  assert.match(String(r.body.because || ''), /not started by Kosmos/,
    'the refusal does not explain why in the words the plain restart route uses: ' + JSON.stringify(r.body));
});

/* kosmos#10032: when the trust WAS written and the restart did not finish, the restart's own "Nothing was changed." is
   false (the folder trust is saved), so the route says the trust is saved and leaves that sentence out. Its
   may-have-closed next step stays (this route gives no next step of its own). An unwritten or already-there trust
   leaves the restart's answer whole, which is the control: the same out, a different trust, a different answer. */
test('kosmos#10032: a saved trust with an unfinished restart does not say "Nothing was changed."', () => {
  const { _trustRestartAnswerForTest: answer } = require('./server');
  const removal = require('./engine/remove');
  const partial = { outcome: 'partial', steps: [], because: `Kosmos could not stop alice. ${removal.RESTART_MAY_HAVE_CLOSED} Nothing was changed.` };
  const refused = { outcome: 'refused', steps: [], because: 'alice is not running, and Kosmos could not start it. Nothing was changed.' };
  const wrote = { wrote: true, runner: 'claude', already: false };

  const p = answer(partial, wrote);
  assert.match(p.because, /^Its folder trust is saved\. /, JSON.stringify(p));
  assert.doesNotMatch(p.because, /Nothing was changed/, JSON.stringify(p));
  assert.ok(p.because.includes(removal.RESTART_MAY_HAVE_CLOSED), 'the may-have-closed next step was dropped: ' + p.because);
  assert.equal(p.outcome, 'partial');
  assert.deepEqual(p.trusted, wrote);

  const r = answer(refused, wrote);
  assert.match(r.because, /^Its folder trust is saved\. alice is not running/, JSON.stringify(r));
  assert.doesNotMatch(r.because, /Nothing was changed/);

  /* Review 1: a sandboxed board's refusal says "Nothing has changed."; a lowercase reason is raised after the lead. */
  const sandboxed = { outcome: 'refused', steps: [], refusedBy: 'sandbox', because: 'this board is a sandbox and did not create alice. Nothing has changed.' };
  const sb = answer(sandboxed, wrote);
  assert.equal(sb.because, 'Its folder trust is saved. This board is a sandbox and did not create alice.', JSON.stringify(sb));
  const notStarted = { outcome: 'refused', steps: [], because: 'it was not started: it is quiet hours. Nothing was changed.' };
  assert.equal(answer(notStarted, wrote).because, 'Its folder trust is saved. It was not started: it is quiet hours.');
  /* An agent's name is never re-cased: "alice" above stays "alice", and nor does one that starts like a word. */
  assert.equal(answer({ outcome: 'refused', steps: [], because: 'its-bot is not running. Nothing was changed.' }, wrote).because,
    'Its folder trust is saved. its-bot is not running.');
  /* kosmos#10032 review 5: the reason a restart gives while the agent is being deleted starts with "what". */
  assert.equal(answer({ outcome: 'refused', steps: [], because: 'what is left of this agent is being deleted now, so it was not started. Nothing was changed.' }, wrote).because,
    'Its folder trust is saved. What is left of this agent is being deleted now, so it was not started.');
  assert.match(require('node:fs').readFileSync(require('node:path').join(__dirname, 'engine', 'create.js'), 'utf8'),
    /already: !!t\.already && !t\.also \}/, "the claude arm reads a newly written second key as already again (review 5)");
  /* The routes answer through these helpers (the tests above call them directly, so pin the calls). */
  const src = require('node:fs').readFileSync(require('node:path').join(__dirname, 'server.js'), 'utf8');
  assert.match(src, /sendJson\(res, out\.outcome === removal\.OUTCOME\.REFUSED \? 400 : 200, trustRestartAnswer\(out, trusted\)\);/, 'trust-and-restart no longer answers through trustRestartAnswer');
  assert.match(src, /because: savedThenWhy\('Your answer is saved\.', out\) \}\);/, 'decline-imports no longer answers through savedThenWhy');

  /* Controls: nothing was written, so the restart's sentence is true and stays. */
  for (const t of [{ wrote: false, because: 'no job' }, { wrote: true, runner: 'claude', already: true }, { wrote: true, runner: 'codex', already: true }, undefined]) {
    assert.equal(answer(partial, t).because, partial.because, JSON.stringify(t));
    assert.equal(answer(refused, t).because, refused.because, JSON.stringify(t));
  }
  /* A finished restart keeps its own sentence whatever the trust did. */
  const ok = { outcome: 'restarted', steps: [], because: 'alice is restarting.' };
  assert.equal(answer(ok, wrote).because, ok.because);
});
