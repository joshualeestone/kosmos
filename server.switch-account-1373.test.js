/**
 * THE PROVIDER ROUTE, DRIVEN OVER HTTP. #1373.
 *
 * 🛑 WHY THIS FILE EXISTS, AND WHY IT IS NOT IN `server.test.js`.
 *
 * Every other layer of #1373 has an arm that RUNS: the engine is driven directly
 * by `engine/create.switch-account-1373.test.js`, and the page is rendered by
 * `docs/browser-checks/render-model-change.js`. The route between them was pinned
 * only by regexes matching `server.js` against itself, and a review proved what
 * that misses: DELETING `+ landedOn` FROM THE OK-BRANCH SENTENCE LEFT EVERY
 * ASSERTION GREEN, because a source regex inspects the `const landedOn = ...`
 * expression and never its use.
 *
 * ⚠️ THE REASON THIS WAS DEFERRED FOR A LONG TIME WAS REFUTED AND I KEPT CITING IT.
 * The stated blocker was that `AGENT_WORKFORCE_DRY_RUN` is the only thing making
 * the route safe to drive, and it also disables the account block, so any test
 * would measure a world where the feature never ran. That is false: `run()` in
 * `engine/create.js` checks `runner` BEFORE `DRY_RUN`, so `setRunner(fake)`
 * intercepts every external call while the feature stays live. Verified in this
 * file by the control at the bottom, which asserts the account block really did
 * execute rather than trusting that it did.
 *
 * 🛑 AND WHY NOT IN `server.test.js`: that suite states plainly that it NEVER SETS
 * `AGENT_WORKFORCE_HOME`, and at least one of its arms reasons from that fact.
 * `openaiaccounts.homeDir()` is `AGENT_WORKFORCE_HOME || os.homedir()`, so a route
 * test added there would enumerate THE OPERATOR'S REAL `~/.codex-*` SIGN-INS.
 * On a machine with none it would pass vacuously; on a machine with some it reads
 * private accounts into a test fixture. Sealing that root there would change an
 * invariant another test depends on, so this file seals its own instead.
 */

require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
const SKIP_FAKE_RUNNER = require('./test-support/skip-on-win32').skipOnWin32('it stands in the agent runner with a shell script named as the real program, which Windows cannot run by name, so the board finds no runner there; the route exists on Windows, so its coverage there is owed on kosmos#9262');   // kosmos#8378
const test = require('node:test');
const jobfix = require('./test-support/jobfixture');   // #5432: the agent's job as this platform writes it (plist / systemd unit)
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const nodePath = require('node:path');

/* Sealed BEFORE anything is required, because `openaiaccounts` resolves its home
   lazily but the surrounding modules read theirs per call, and the suite rule is
   to seal first rather than depend on which is which. */
const SANDBOX = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'srv-switch-1373-'));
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
/* 🛑 ALL THREE ROOTS, NOT ONE. `defaultHome()` reads
   `AGENT_WORKFORCE_CODEX_HOME || CODEX_HOME || AGENT_WORKFORCE_HOME/.codex`, so
   sealing only the third lets an ambient value on a developer's machine walk
   straight through. Sealing one root of three is the half-seal defect two
   directories over, and it fails toward reading real accounts. */
delete process.env.AGENT_WORKFORCE_CODEX_HOME;
delete process.env.CODEX_HOME;

const CLAUDE_BIN = nodePath.join(BIN, 'claude');
const CODEX_BIN = nodePath.join(BIN, 'codex');
const TMUX_BIN = nodePath.join(BIN, 'tmux');
for (const b of [CLAUDE_BIN, CODEX_BIN, TMUX_BIN]) {
  fs.writeFileSync(b, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
}
process.env.AGENT_WORKFORCE_CLAUDE_BIN = CLAUDE_BIN;
process.env.AGENT_WORKFORCE_CODEX_BIN = CODEX_BIN;
/* 🔑 THE SHARED FAKE TMUX, NOT MY OWN STUB, AND THE REASON MATTERS. The OK branch of
   the route only runs when the agent reads as RUNNING; with an inert tmux every switch
   lands on the PARTIAL branch and the `landedOn` sentence is never exercised, which is
   exactly the arm a review proved a source regex cannot see. The pane line is built by
   `test-support/fleet`, whose whole purpose is that pane fixtures come from the real
   producers rather than being hand-typed into the wrong column. */
const FAKE_TMUX = nodePath.join(__dirname, 'test-support', 'fake-tmux.sh');
const PANES = nodePath.join(SANDBOX, 'panes.txt');
process.env.AGENT_WORKFORCE_TMUX_BIN = FAKE_TMUX;
require('./test-support/faketmux-win').serveOnWindows();   // kosmos#9262: fake tmux's reads, served in process on Windows
process.env.AGENT_WORKFORCE_FAKE_PANES = PANES;

const fleet = require('./test-support/fleet');
const create = require('./engine/create');
const openai = require('./engine/openaiaccounts');
const store = require('./engine/store');

/* Two sign-ins, because a one-account world cannot tell "it honoured the choice"
   from "the default happened to be right". */
function seedAccount(label, tail) {
  const dir = nodePath.join(HOME, '.codex-' + label);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(nodePath.join(dir, 'auth.json'),
    JSON.stringify({ auth_mode: 'apikey', OPENAI_API_KEY: 'sk-proj-routetestroutetest' + tail }));
  return nodePath.resolve(dir);
}
const ALPHA = seedAccount('alpha', 'ALFA');
const BETA = seedAccount('beta', 'BETA');

/* #2790: a ChatGPT SIGN-IN account (authMode 'chatgpt'), the one shape
   openaiaccounts.checkLive can never verify. Its identity comes from the email
   in an id_token payload (identityFromData), never from a testable key, which is
   the whole reason the route now warns the person its status stays unverified. */
function seedChatgpt(label, email) {
  const dir = nodePath.join(HOME, '.codex-' + label);
  fs.mkdirSync(dir, { recursive: true });
  const payload = Buffer.from(JSON.stringify({ email })).toString('base64url');
  const idToken = 'h.' + payload + '.s';
  fs.writeFileSync(nodePath.join(dir, 'auth.json'),
    JSON.stringify({ auth_mode: 'chatgpt', tokens: { id_token: idToken } }));
  return nodePath.resolve(dir);
}
const GAMMA_SIGNIN = seedChatgpt('gamma', 'david.pickrell@example.com');

function born(name) {
  fs.mkdirSync(create.AGENTS_DIR, { recursive: true });
  fs.mkdirSync(create.workerDir(name), { recursive: true });
  fs.writeFileSync(jobfix.jobPath(name),
    jobfix.jobFor(name, CLAUDE_BIN, TMUX_BIN, null, null, 'claude'), 'utf8');
  store.writeProfile(name, { provider: 'anthropic' });
  /* Make it read as RUNNING, or the route answers on its partial branch and the
     sentence this file exists to pin is never produced. */
  fs.writeFileSync(PANES, fleet.line({ session: name + '-discord', title: 'working' }) + '\n');
  assert.equal(store.readProfile(name).provider, 'anthropic',
    'the seeded agent is not readable as a Claude job, so every assertion below would be right for the wrong reason');
  return name;
}

/* 🔑 THE SEAM THAT MAKES THIS SAFE, AND IT IS NOT DRY_RUN. `run()` consults
   `runner` first, so this intercepts launchctl and tmux while the account block
   below still executes for real. Recorded calls are not asserted on here (the
   engine suite does that); this exists so the route can be driven at all. */
/* ⚠️ NOT A BLANKET `ok: true`, AND THE REASON IS THE CODE BEING CAREFUL RATHER THAN ME
   BEING CLEVER. After killing the window the restart runs `has-session` AGAIN and requires
   it to be GONE, because "the kill's own answer is not evidence the session has gone" and
   it refuses to report a restart over a live agent. A fake that answers `ok: true` to
   everything therefore says the session survived, and every switch lands on the partial
   branch. This fake answers the way a real tmux does once the session is closed. */
// #5500: and systemctl, as systemd answers it, for the Linux job (on a Mac it answers nothing and falls through).
const systemd = jobfix.systemdStub();
const fakeRun = (file, args) => systemd(file, args) || (Array.isArray(args) && args[0] === 'has-session'
  ? { ok: false, code: 1 }
  : { ok: true, stdout: '' });
create.setRunner(fakeRun);
/* ⚠️ AND `remove` KEEPS ITS OWN RUNNER, which is the half nobody would guess from the
   route's code. The restart the switch performs lives in `engine/remove.js`, so
   intercepting only `create` left the window-close shelling out for real and every
   switch answering on the partial branch. `server.test.js` hints at this by calling
   `remove.setRunner(null)` explicitly rather than assuming create's covers it. */
require('./engine/remove').setRunner(fakeRun);

const { start, server } = require('./server');
let base = '';

test.before(async () => {
  await start(0);
  base = 'http://127.0.0.1:' + server.address().port;
});
test.after(() => {
  try { server.close(); } catch { /* the port is going away anyway */ }
  /* 📌 RESTORED RATHER THAN LEFT SET. `node --test <files>` gives each file its own process
     today, so nothing else can see these. `server.test.js` nevertheless calls
     `setRunner(null)` explicitly rather than assuming that isolation, and a file that only
     works under a process-per-file runner is one runner change away from leaking a fake
     into somebody else's suite. */
  create.setRunner(null);
  require('./engine/remove').setRunner(null);
});

async function switchTo(name, body) {
  const res = await fetch(base + '/api/agent/' + encodeURIComponent(name) + '/provider', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}

test('#1373 route: the fixture really offers a choice, or nothing below means anything', () => {
  const dirs = openai.list().map((a) => a.dir);
  assert.ok(dirs.includes(ALPHA) && dirs.includes(BETA),
    'the sandbox does not hold both sign-ins, so every assertion below is about a one-account world: ' + JSON.stringify(dirs));
  /* And the seal held: nothing outside the sandbox leaked in. */
  for (const d of dirs) {
    assert.ok(d.startsWith(SANDBOX),
      'an account outside the sandbox is visible, so this test is reading real sign-ins: ' + d);
  }
});

test('#1373 route: the PARTIAL branch names the account in the future tense', { skip: SKIP_FAKE_RUNNER }, async () => {
  /* 🛑 THE ONLY ARM THAT EXECUTES THE PARTIAL SENTENCE. Every other route test here
     seeds a fake whose `has-session` reports the window GONE, so all four land on the
     OK branch and `runsOn('Then it will run on')` was guarded by nothing
     but a source regex in the sibling file. That is precisely the mutation this file
     was created to catch on the OK branch (compute the sentence, forget to append it),
     left open one branch over.
     ⚠️ REACHED THE WAY THE FAKE'S OWN COMMENT SAYS IT IS REACHED: a `has-session`
     answering ALIVE means the restart cannot prove the window closed, so the engine
     refuses to claim a restart and the route answers `partial`. */
  const alive = () => ({ ok: true, stdout: '' });
  const name = born('route-1373-partial');
  create.setRunner(alive);
  require('./engine/remove').setRunner(alive);
  let r;
  try {
    r = await switchTo(name, { provider: 'openai', account: BETA, picked: true });
  } finally {
    create.setRunner(fakeRun);
    require('./engine/remove').setRunner(fakeRun);
  }
  assert.equal(r.status, 200, 'the route errored instead of answering partially: ' + JSON.stringify(r.body));
  assert.equal(r.body.outcome, 'partial',
    'the fixture did not reach the partial branch, so this test proves nothing about it: ' + JSON.stringify(r.body));

  assert.match(r.body.because, /Then it will run on/,
    'the partial answer dropped its account sentence entirely: ' + r.body.because);
  assert.match(r.body.because, /API key ending BETA/,
    'the partial answer names no account, so the person is told less on the branch where something went wrong: ' + r.body.because);

  /* 🛑 AND THE TENSE, WHICH IS THE WHOLE POINT OF THE BRANCH EXISTING. The sentence one
     line up says to start or restart it to put the switch into effect; a present-tense "It runs on X" would
     contradict it in the same paragraph. */
  assert.doesNotMatch(r.body.because, /It runs on/,
    'the partial answer claims present tense, contradicting "start or restart it to put the switch into effect" in its own paragraph: ' + r.body.because);
  assert.match(r.body.because, /Start or restart it from its card to put the switch into effect\./,
    'control: the partial branch no longer says what it used to, so the tense assertion above is not about the sentence it was written for: ' + r.body.because);
});

test('#1373 route: a PICKED account is named back, and the sentence says the person chose it', { skip: SKIP_FAKE_RUNNER }, async () => {
  const name = born('route-1373-picked');
  const r = await switchTo(name, { provider: 'openai', account: BETA, picked: true });
  assert.equal(r.status, 200, 'the route refused a switch it should have made: ' + JSON.stringify(r.body));
  assert.equal(r.body.outcome, 'changed', JSON.stringify(r.body));
  /* THE ASSERTION THE SOURCE REGEX COULD NOT MAKE: the sentence the person reads
     must actually carry the account. Deleting `+ landedOn` from the route leaves
     every source-level assertion green and fails exactly here. */
  assert.match(r.body.because, /It runs on the OpenAI sign-in you picked/,
    'the answer does not say the person picked it, so a real choice is reported as the computer choosing: ' + r.body.because);
  assert.match(r.body.because, /API key ending BETA/,
    'the answer names no account, so the person cannot tell which sign-in they got: ' + r.body.because);
  /* And what the route SAYS must equal what the launch job GOT. */
  const plist = fs.readFileSync(jobfix.jobPath(name), 'utf8');
  assert.ok(plist.includes(BETA),
    'the launch job did not get the account the answer named, so the sentence and the agent disagree');
});

test('#1373 route: an UNPICKED account still travels, and the sentence does NOT claim a choice', { skip: SKIP_FAKE_RUNNER }, async () => {
  const name = born('route-1373-unpicked');
  const r = await switchTo(name, { provider: 'openai', account: ALPHA, picked: false });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.because, /It runs on your OpenAI sign-in/,
    'the unpicked sentence is missing: ' + r.body.because);
  assert.doesNotMatch(r.body.because, /you picked/,
    'the route claims the person picked an account they never touched: ' + r.body.because);
  const plist = fs.readFileSync(jobfix.jobPath(name), 'utf8');
  assert.ok(plist.includes(ALPHA),
    'the visible row was not the row used, which is the wrong-account bug this card exists to fix');
});

/* 🛑 THE CASE THE CONJUNCTION EXISTS TO CLOSE, AND IT HAD NO EXECUTED ARM. `chosen` is
   `wantDir !== null && pickedByPerson === true`, so it refuses to call a STATED DEFAULT a
   choice. Every arm above passes an account, which means they all exercise the left half
   and none of them the conjunction itself. It was pinned only by a source regex, and the
   reason this file exists is that a regex inspects an expression and never its use. */
test('#1373 route: a pick claimed with NO account is not reported as a choice', { skip: SKIP_FAKE_RUNNER }, async () => {
  const name = born('route-1373-picked-no-account');
  const r = await switchTo(name, { provider: 'openai', picked: true });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.doesNotMatch(r.body.because, /you picked/,
    'a caller claimed a pick without naming an account and the route repeated the claim, so a stated default is reported as the person\'s choice: ' + r.body.because);
  /* Presence beside the absence: the switch still HAPPENED and still named a sign-in, so
     this is not passing because nothing occurred. */
  assert.match(r.body.because, /OpenAI sign-in/,
    'the switch did not report a sign-in at all, so the absence assertion above proves nothing');
});

test('#1373 route: an account that is not on this computer is REFUSED, not silently replaced', { skip: SKIP_FAKE_RUNNER }, async () => {
  const name = born('route-1373-ghost');
  const ghost = nodePath.join(HOME, '.codex-not-here-at-all');
  assert.ok(!fs.existsSync(ghost), 'the ghost must genuinely not exist or this proves nothing');
  const r = await switchTo(name, { provider: 'openai', account: ghost, picked: true });
  assert.notEqual(r.body.outcome, 'changed',
    'a picked account that is not on this computer was accepted: ' + JSON.stringify(r.body));
  /* `outcome !== 'changed'` alone would pass on a 500 or an unrelated refusal. The HTTP
     status and the sentence are the two things only an over-the-wire test can see. */
  assert.equal(r.status, 400, 'the refusal did not come back as a 400: ' + r.status);
  assert.match(String(r.body.because || r.body.error || ''), /not on this computer/,
    'the refusal does not say WHY, so a person cannot act on it: ' + JSON.stringify(r.body));
  /* The control that makes the refusal mean something: the job must be UNCHANGED,
     not merely missing a codex home. A Claude plist has no CODEX_HOME either. */
  const plist = fs.readFileSync(jobfix.jobPath(name), 'utf8');
  assert.ok(plist.includes(CLAUDE_BIN),
    'the refusal still rewrote the launch job, so "nothing was changed" is false');
  assert.equal(store.readProfile(name).provider, 'anthropic',
    'the refusal still moved the profile off anthropic');
});

/* #2790: the reason this card exists. A codex agent can land on a ChatGPT
   sign-in Kosmos can never live-check, then sit idle with no red. The route now
   says so in the sentence that names the account, so the person is not left
   staring at a grey "not checked live" badge with no idea why or what to do. */
test('#2790 route (OK branch): a ChatGPT sign-in landing warns it cannot be verified', { skip: SKIP_FAKE_RUNNER }, async () => {
  const name = born('route-2790-signin');
  const r = await switchTo(name, { provider: 'openai', account: GAMMA_SIGNIN, picked: true });
  assert.equal(r.status, 200, 'the route refused a switch it should have made: ' + JSON.stringify(r.body));
  assert.equal(r.body.outcome, 'changed', JSON.stringify(r.body));
  /* The account really is the sign-in, so the note below is about the shape it
     is meant for and not passing by accident. */
  assert.match(r.body.because, /It runs on the OpenAI sign-in you picked/,
    'the sign-in was not named, so this arm is not exercising a sign-in landing: ' + r.body.because);
  /* THE FIX: the person is told the sign-in cannot be verified AND what to do. A
     mutation deleting `+ signInNote` from the OK branch fails exactly here. */
  assert.match(r.body.because, /cannot live-check an OpenAI sign-in/,
    'the sign-in landing does not warn it is unverifiable, so an agent can die silently as in the report: ' + r.body.because);
  assert.match(r.body.because, /API-key account, which Kosmos can verify/,
    'the warning names no checkable path, so it is alarming without being actionable (card Q3): ' + r.body.because);
});

/* The control that gives the assertion above its meaning: an API-KEY account IS
   live-checkable, so it must get NO warning. Without this, a note that fired for
   every OpenAI account would pass the arm above for the wrong reason. */
test('#2790 route (OK branch, control): an API-key landing does NOT warn', { skip: SKIP_FAKE_RUNNER }, async () => {
  const name = born('route-2790-apikey-control');
  const r = await switchTo(name, { provider: 'openai', account: BETA, picked: true });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.outcome, 'changed', JSON.stringify(r.body));
  assert.match(r.body.because, /API key ending BETA/,
    'the api-key account was not named, so this control is not exercising the contrast: ' + r.body.because);
  assert.doesNotMatch(r.body.because, /cannot live-check an OpenAI sign-in/,
    'a verifiable API-key account was warned about as if it were an unverifiable sign-in: ' + r.body.because);
});

/* The PARTIAL branch appends the note too (it names the account in the future
   tense), so it needs its own executed arm: a mutation deleting `+ signInNote`
   from ONLY the partial branch would leave the OK-branch arm green. Reached the
   same way the #1373 partial arm is: a `has-session` answering ALIVE means the
   restart cannot prove the window closed, so the route answers `partial`. */
test('#2790 route (PARTIAL branch): a ChatGPT sign-in still carries the warning', { skip: SKIP_FAKE_RUNNER }, async () => {
  const alive = () => ({ ok: true, stdout: '' });
  const name = born('route-2790-signin-partial');
  create.setRunner(alive);
  require('./engine/remove').setRunner(alive);
  let r;
  try {
    r = await switchTo(name, { provider: 'openai', account: GAMMA_SIGNIN, picked: true });
  } finally {
    create.setRunner(fakeRun);
    require('./engine/remove').setRunner(fakeRun);
  }
  assert.equal(r.status, 200, 'the route errored instead of answering partially: ' + JSON.stringify(r.body));
  assert.equal(r.body.outcome, 'partial',
    'the fixture did not reach the partial branch, so this proves nothing about it: ' + JSON.stringify(r.body));
  assert.match(r.body.because, /Then it will run on/,
    'the partial branch dropped its account sentence, so the note has nothing to ride: ' + r.body.because);
  assert.match(r.body.because, /cannot live-check an OpenAI sign-in/,
    'the partial branch names a sign-in but omits the unverifiability warning: ' + r.body.because);
});

/* #2790 coupling: the note gate keys on `authMode !== 'apikey'`, which is EXACTLY
   the predicate checkLive uses to return "cannot verify" (openaiaccounts.js:1117),
   not a second derivation of it (Repo-Specific Convention #5). Pin that they agree
   on the sign-in: if checkLive ever gains a real sign-in liveness check and starts
   returning CONNECTED here, this reds, and the note that claims Kosmos "cannot
   live-check an OpenAI sign-in" must be revisited rather than silently going stale. */
test('#2790 coupling: the note predicate matches checkLive treating a sign-in as unverifiable', async () => {
  const live = await openai.checkLive(GAMMA_SIGNIN);
  assert.notEqual(live.state, 'connected',
    'checkLive now verifies a sign-in as connected, so the note claiming it cannot be live-checked is stale: ' + JSON.stringify(live));
  const row = openai.list().find((a) => a.dir === GAMMA_SIGNIN);
  assert.ok(row && row.authMode !== 'apikey',
    'the sign-in fixture is classified apikey, so the note gate would not fire for the account checkLive cannot verify: ' + JSON.stringify(row));
});

/* #2790: the reported failure was an UNPICKED default landing (5 agents on the
   default sign-in nobody explicitly chose), so pin that the note fires there too.
   `signInNote` is computed independently of `acct.chosen`, but the note rides on
   the `runsOn` sentence whose wording DOES branch on `chosen` -- so an unpicked
   arm proves the note attaches to the "your OpenAI sign-in" (default) wording as
   well as the "you picked" wording, not just by reading the code. */
test('#2790 route (OK branch, UNPICKED default): a sign-in still warns', { skip: SKIP_FAKE_RUNNER }, async () => {
  const name = born('route-2790-signin-unpicked');
  const r = await switchTo(name, { provider: 'openai', account: GAMMA_SIGNIN, picked: false });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.outcome, 'changed', JSON.stringify(r.body));
  assert.match(r.body.because, /It runs on your OpenAI sign-in/,
    'the unpicked sentence is missing, so this arm is not exercising the default wording: ' + r.body.because);
  assert.doesNotMatch(r.body.because, /you picked/,
    'an unpicked default is reported as a choice: ' + r.body.because);
  assert.match(r.body.because, /cannot live-check an OpenAI sign-in/,
    'the note did not fire on an unpicked default sign-in, which is exactly the reported case: ' + r.body.because);
});

/* #5145: the route answers the OpenAI sign-in it landed on (openaiAccount's dir), resolved. */
test('#5145 route: an OpenAI switch answers accountDir = the sign-in it landed on', { skip: SKIP_FAKE_RUNNER }, async () => {
  const name = born('route-5145-openai');
  const r = await switchTo(name, { provider: 'openai', account: BETA, picked: true });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.outcome, 'changed', JSON.stringify(r.body));
  assert.equal(r.body.accountDir, require('node:path').resolve(BETA), JSON.stringify(r.body));
});

/* #7470: a not-restarted switch said "It is still running as before" of an agent that was not running, and followed
   "We saved the switch" with the restart's own "Nothing was changed.". Both on the restart-failed branch. */
test('#7470 route: a stopped agent is never said to be still running, and the switch says what puts it into effect', { skip: SKIP_FAKE_RUNNER }, async () => {
  const name = born('route-7470-stopped');
  fs.writeFileSync(PANES, '');   // no window: the agent is not running
  const r = await switchTo(name, { provider: 'openai', account: BETA, picked: true });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.because, /is not running, so there is nothing to restart/, 'the fixture did not reach the not-running restart: ' + r.body.because);
  assert.doesNotMatch(r.body.because, /still running as before/, 'it is not running: ' + r.body.because);
  assert.match(r.body.because, /Start or restart it from its card to put the switch into effect\./, r.body.because);
  // Review 4: the positive controls for the untied test's absences, on the same switch where a start can help.
  assert.match(r.body.because, /Then it will run on/, r.body.because);
  assert.match(r.body.because, /When it does start again/, r.body.because);
  assert.equal(store.readProfile(name).provider, 'openai', 'CONTROL: the switch was saved');
});

test('#7470 route: a window that would not close is still running, and the saved switch is never followed by "Nothing was changed"', { skip: SKIP_FAKE_RUNNER }, async () => {
  const alive = () => ({ ok: true, stdout: '' });
  const name = born('route-7470-alive');
  create.setRunner(alive);
  require('./engine/remove').setRunner(alive);
  let r;
  try {
    r = await switchTo(name, { provider: 'openai', account: BETA, picked: true });
  } finally {
    create.setRunner(fakeRun);
    require('./engine/remove').setRunner(fakeRun);
  }
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.because, /We saved the switch to /, r.body.because);
  assert.match(r.body.because, /(?:is still|may still be) running the older instructions/, 'the fixture did not reach the window that would not close: ' + r.body.because);
  assert.doesNotMatch(r.body.because, /Nothing was changed/, 'the switch WAS saved: ' + r.body.because);
  assert.equal(store.readProfile(name).provider, 'openai', 'CONTROL: the switch was saved');
  // CONTROL: the restart's own words are unchanged for a restart with nothing saved before it.
  assert.equal(require('./engine/remove').RESTART_CHANGED_NOTHING, 'Nothing was changed.');
});

test('#7470 route: the model switch, its window still open, says to start or restart it to put the new model into effect, never "Nothing was changed"', async () => {
  const alive = () => ({ ok: true, stdout: '' });
  const name = born('route-7470-model');
  create.setRunner(alive);
  require('./engine/remove').setRunner(alive);
  let r;
  try {
    const res = await fetch(base + '/api/agent/' + encodeURIComponent(name) + '/model', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: 'haiku' }) });
    r = { status: res.status, body: await res.json() };
  } finally {
    create.setRunner(fakeRun);
    require('./engine/remove').setRunner(fakeRun);
  }
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.because, /We saved .*, but could not start it again: /, r.body.because);
  assert.match(r.body.because, /(?:is still|may still be) running the older instructions/, 'the fixture did not reach the window that would not close: ' + r.body.because);
  assert.doesNotMatch(r.body.because, /Nothing was changed/, 'the model WAS saved: ' + r.body.because);
  assert.doesNotMatch(r.body.because, /still running the old one until it restarts/, r.body.because);
  assert.match(r.body.because, /Start or restart it from its card to put the new model into effect\./, r.body.because);
});

test('#7470 review 2: the switch answer\'s helpers keep a full stop and leave out a step that would not help', () => {
  const { switchRestartWhy, switchNextStep, switchCanStart } = require('./server');
  assert.equal(switchRestartWhy({ because: 'we could not close X\'s window, so it is still running the older instructions. Nothing was changed.' }),
    'we could not close X\'s window, so it is still running the older instructions.');
  assert.equal(switchRestartWhy({ because: 'spawn failed' }), 'spawn failed.', 'a thrown error\'s message still ends its sentence');
  // kosmos#10029: the may-have-closed tail is left out too: the switch answer gives its own next step.
  assert.equal(switchRestartWhy({ because: 'we could not close X\'s window, so it may still be running the older instructions. We asked Windows to close it and did not get a clear answer. ' + require('./engine/remove').RESTART_MAY_HAVE_CLOSED }),
    'we could not close X\'s window, so it may still be running the older instructions. We asked Windows to close it and did not get a clear answer.');
  const may = 'we could not close X\'s window, so it may still be running the older instructions. ' + require('./engine/remove').RESTART_MAY_HAVE_CLOSED;
  assert.equal(switchRestartWhy({ because: may }, { keepNextStep: true }), may, 'the plain restart route keeps its only next step');
  const dry = 'it is still running the older instructions. Nothing was changed. (Nothing actually happened: this is a dry run.)';
  assert.equal(switchRestartWhy({ because: dry }), dry, 'under dry-run the restart\'s own words are left whole (true there)');
  assert.equal(switchRestartWhy({ because: 'launchctl failed (code 5)' }), 'launchctl failed (code 5).', 'a bare ) still ends its sentence');
  // Review 3: by the restart's own flag, never its words.
  assert.equal(switchNextStep({ because: 'anything', cannotStart: true }, 'Start it.'), '', 'a start would not help');
  assert.equal(switchCanStart({ because: 'anything', cannotStart: true }), false);
  assert.equal(switchNextStep({ because: 'X is not running, so there is nothing to restart.' }, 'Start it.'), ' Start it.', 'CONTROL');
});

test('#7470 review 3: a window Kosmos cannot tie to the agent gets no next step it cannot take, and no account or conversation sentence', { skip: SKIP_FAKE_RUNNER }, async () => {
  const name = born('route-7470-untied');
  // A pane under its name that somebody else claims: the restart (and the card's Start/Restart) leaves it alone.
  fs.writeFileSync(PANES, fleet.line({ session: name, title: 'working' }) + '\n');
  const r = await switchTo(name, { provider: 'openai', account: BETA, picked: true });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.because, /we cannot confirm it is this agent/, 'the fixture did not reach the untied refusal: ' + r.body.because);
  assert.doesNotMatch(r.body.because, /Start or restart it from its card/, 'the card meets the same refusal: ' + r.body.because);
  assert.doesNotMatch(r.body.because, /Then it will run on/, r.body.because);
  assert.doesNotMatch(r.body.because, /When it does start again/, r.body.because);
  assert.equal(store.readProfile(name).provider, 'openai', 'CONTROL: the switch was saved');
});

test('#7470 review 4: the restart marks a job Kosmos did not start as one a start cannot fix', () => {
  const name = born('route-7470-nojob');
  fs.rmSync(jobfix.jobPath(name), { force: true });   // no launch job: Kosmos did not start it
  const back = require('./engine/remove').restart(name, 'test');
  assert.match(back.because, /was not started by Kosmos/, JSON.stringify(back));
  assert.equal(back.cannotStart, true, 'the switch answer reads this flag, never the words');
  // CONTROL: a stopped agent WITH its job is one a start can help.
  const ok = born('route-7470-hasjob');
  fs.writeFileSync(PANES, '');
  const stopped = require('./engine/remove').restart(ok, 'test');
  assert.match(stopped.because, /is not running/, JSON.stringify(stopped));
  assert.notEqual(stopped.cannotStart, true);
});

/* kosmos#8666: GET /api/agent/<name>/model, what `kosmos agent model "<name>"` lists. Each provider's shape, and the
   refusals, which are setModel's own (create.modelTarget), so the list and the switch cannot disagree about whether a
   model can be chosen. */
function bornOn(name, runner, model, configDir) {
  fs.mkdirSync(create.AGENTS_DIR, { recursive: true });
  fs.mkdirSync(create.workerDir(name), { recursive: true });
  fs.writeFileSync(jobfix.jobPath(name), jobfix.jobFor(name, runner === 'codex' ? CODEX_BIN : CLAUDE_BIN, TMUX_BIN, model, configDir, runner), 'utf8');
  return name;
}
async function choices(name) {
  const res = await fetch(base + '/api/agent/' + encodeURIComponent(name) + '/model');
  return { status: res.status, body: await res.json() };
}

test('kosmos#8666: a Claude agent lists the board\'s Claude menu and the model its job starts it on', async () => {
  const name = bornOn('choices-8666-claude', 'claude', 'claude-haiku-4-5-20251001', null);
  const r = await choices(name);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.ok, true, JSON.stringify(r.body));
  assert.equal(r.body.kind, 'menu');
  assert.equal(r.body.provider, 'anthropic');
  assert.equal(r.body.set, 'claude-haiku-4-5-20251001', 'the model its job names');
  assert.deepEqual(r.body.models.map((m) => m.key), create.modelsFor('anthropic').map((m) => m.key), 'the menu is the board\'s list, in its order');
  assert.ok(r.body.models.every((m) => m.label && m.arg), JSON.stringify(r.body.models));
  assert.equal(r.body.accountDir, undefined, 'a folder path does not travel');
});

test('kosmos#8666: an OpenAI agent\'s list comes from its own account, and an account that cannot list says why', async () => {
  const name = bornOn('choices-8666-codex', 'codex', null, GAMMA_SIGNIN);
  const r = await choices(name);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.ok, true, JSON.stringify(r.body));
  assert.equal(r.body.kind, 'account');
  assert.equal(r.body.listed, false, JSON.stringify(r.body));
  // The account's own sentence (openaiaccounts.accountModels): a ChatGPT sign-in has no key to list models with.
  assert.equal(r.body.because, (await openai.accountModels(GAMMA_SIGNIN)).because);
  assert.match(r.body.because, /cannot list models/);
  assert.equal(r.body.models, undefined, 'no menu is invented for an account that could not list one');
  assert.doesNotMatch(JSON.stringify(r.body), /\.codex-gamma/, 'the account folder does not travel');
});

test('kosmos#8666: Gemini takes any model id; Muse, an account-named vendor and an agent Kosmos did not start refuse as setModel does', async () => {
  const g = await choices(bornOn('choices-8666-gemini', 'gemini', 'gemini-2.5-flash', null));
  assert.equal(g.body.ok, true, JSON.stringify(g.body));
  assert.equal(g.body.kind, 'free');
  assert.equal(g.body.vendorLabel, 'Gemini');
  assert.equal(g.body.set, 'gemini-2.5-flash');
  const muse = bornOn('choices-8666-muse', 'muse', null, null);
  const m = await choices(muse);
  assert.deepEqual({ ok: m.body.ok, because: m.body.because }, { ok: false, because: create.setModel(muse, 'sonnet').because }, 'the list and the switch refuse in one sentence');
  assert.equal(m.body.name, muse, 'the name it was read as');
  assert.match(m.body.because, /Meta Muse picks its own model/);
  const none = await choices('choices-8666-nobody');
  assert.equal(none.body.ok, false);
  assert.equal(none.body.because, create.setModel('choices-8666-nobody', 'sonnet').because);
  // kosmos#8378: Windows says the same refusal in its own words (the agent has no Task Scheduler startup task).
  // kosmos#10142: and Linux in its own (no startup unit in systemd; engine/create.js).
  assert.match(none.body.because, process.platform === 'win32' ? /has no startup task in Task Scheduler/
    : process.platform === 'linux' ? /has no startup unit in systemd/ : /was not started by Kosmos/);
});

test('kosmos#8666 review 1: an OpenAI account\'s list leaves out what the company policy does not allow, as Claude\'s does', async () => {
  const name = bornOn('choices-8666-policy', 'codex', 'gpt-5', ALPHA);
  const realModels = openai.accountModels; const realAllows = create.policyAllows;
  openai.accountModels = async () => ({ ok: true, models: [{ key: 'gpt-5', label: 'GPT 5' }, { key: 'o3', label: 'o3' }], runnableKeys: ['gpt-5', 'o3', 'o3-2025'] });
  const asked = [];
  create.policyAllows = (provider, key) => { asked.push(provider + ':' + key); return key === 'o3' ? { ok: false, because: 'not allowed' } : { ok: true }; };
  let r;
  try { r = await choices(name); } finally { openai.accountModels = realModels; create.policyAllows = realAllows; }
  assert.equal(r.body.ok, true, JSON.stringify(r.body));
  assert.deepEqual(r.body.models, [{ key: 'gpt-5', label: 'GPT 5' }], 'a model the policy refuses was listed');
  assert.deepEqual(asked, ['openai:gpt-5', 'openai:o3'], 'the policy was not asked about each listed model');
  assert.equal(r.body.runnableKeys, undefined, 'the full runnable list travelled');
  assert.equal(r.body.set, 'gpt-5');
});

test('kosmos#8666 review 3: Claude\'s menu leaves out a model the company policy does not allow, through setModel\'s own policy check', async () => {
  const name = bornOn('choices-8666-claudepolicy', 'claude', 'claude-sonnet-5', null);
  const orgpolicy = require('./engine/orgpolicy');
  const realAllows = orgpolicy.allows;
  orgpolicy.allows = ({ model } = {}) => (Array.isArray(model) && model.includes('opus55') ? { ok: false, because: 'Claude Opus 5.5 is not allowed by your company' } : { ok: true });
  let r; let refusal;
  try { r = await choices(name); refusal = create.setModel(name, 'opus55').because; } finally { orgpolicy.allows = realAllows; }
  assert.equal(r.body.ok, true, JSON.stringify(r.body));
  const keys = r.body.models.map((m) => m.key);
  assert.ok(!keys.includes('opus55'), 'a model the policy refuses was listed: ' + keys.join(','));
  assert.deepEqual(keys, create.modelsFor('anthropic').map((m) => m.key).filter((k) => k !== 'opus55'), 'more than the refused model was left out');
  assert.match(String(refusal), /not allowed by your company/, 'CONTROL: setModel refuses the same model under the same policy');
});

test('kosmos#8666 review 5: ?resolve=1 takes a name as the list prints it to the agent it names; without it, nothing is resolved', async () => {
  const name = bornOn('choices-8666-resolve', 'claude', 'claude-sonnet-5', null);
  const removal = require('./engine/remove');
  const real = removal.resolve;
  const asked = [];
  removal.resolve = (n) => {
    asked.push(n);
    if (n === 'Resolve Me') return { name, ambiguous: [], shown: {} };
    if (n === 'Twice') return { name: n, ambiguous: ['twice-a', 'twice-b'], shown: { 'twice-a': 'Twice' } };
    return { name: n, ambiguous: [], shown: {} };
  };
  let hit; let plain; let many;
  try {
    const get = async (n, q) => (await fetch(base + '/api/agent/' + encodeURIComponent(n) + '/model' + q)).json();
    hit = await get('Resolve Me', '?resolve=1');
    plain = await get('Resolve Me', '');
    many = await get('Twice', '?resolve=1');
  } finally { removal.resolve = real; }
  assert.equal(hit.ok, true, JSON.stringify(hit));
  assert.equal(hit.name, name, 'the agent\'s own name, which the CLI then switches');
  assert.equal(hit.kind, 'menu');
  assert.deepEqual(asked, ['Resolve Me', 'Twice'], 'a read without ?resolve=1 was resolved');
  assert.equal(plain.ok, false, 'CONTROL: the name as the list prints it is not an agent\'s own name');
  assert.equal(plain.because, 'that is not a name we can act on');
  assert.equal(many.ok, false);
  assert.equal(many.ambiguous, true);
  assert.match(many.because, /more than one agent is called Twice \(twice-a, shown as Twice; twice-b\); name it by one of those names/);
});

test('kosmos#8666 review 6: a name as the list prints it never comes back as a bare "cannot be changed" refusal', async () => {
  // The board here has no such agent: the answer is "no agent called" (found:false) when it read the cards, or a read
  // that failed when it could not. Either way a CLI exits 1; neither is the name rule's refusal on its own.
  const r = await (await fetch(base + '/api/agent/' + encodeURIComponent('Nobody Here') + '/model?resolve=1')).json();
  assert.equal(r.ok, false, JSON.stringify(r));
  assert.ok(r.found === false || r.readFailed === true, 'a bare refusal: ' + JSON.stringify(r));
  const plain = await (await fetch(base + '/api/agent/' + encodeURIComponent('Nobody Here') + '/model')).json();
  assert.deepEqual({ ok: plain.ok, because: plain.because, found: plain.found, readFailed: plain.readFailed },
    { ok: false, because: create.REFUSE_NAME, found: undefined, readFailed: undefined }, 'CONTROL: without ?resolve=1 the name rule answers alone');
});
