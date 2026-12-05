'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#4273: CI fails a run that leaves them)

/**
 * kosmos#5429: a provider switch carries the MODEL too, so provider, account and model change in ONE restart.
 * Harness copied from server.switch-provider-google-xai-3296.test.js (the #3296/#3391 notes below are its own).
 *
 * #3296 / #3391: the POST /api/agent/:name/provider route, EXECUTED for a switch to
 * google (Gemini) and xai (Grok).
 *
 * Why this file exists: engine/create.setprovider-google-xai-3296.test.js drives the
 * ENGINE, and web.switch-account-1373.test.js only source-greps the templated copy. So
 * the route's four-way generalization -- the vendor `label`, the `acctNoun` phrase, the
 * anthropic-keyed `dropped` sentence, and `acct = openaiAccount || account` -- had no
 * arm that actually runs it and reads the composed sentence back. A source-grep passes
 * even if the sentence is assembled wrong; this boots the server and asserts the bytes.
 *
 * The harness is the sibling switch-account-1373 route test's, narrowed to what these
 * arms need: fake claude/codex/gemini/grok bins via the env overrides resolveBin honours,
 * a fake tmux + a running pane line so the switch lands on the OK branch (whose sentence
 * is the one under test), and a fakeRun whose has-session answers GONE so remove.restart
 * reports a real restart rather than the partial branch.
 *
 *   node --test server.switch-provider-google-xai-3296.test.js
 */

const SKIP_FAKE_RUNNER = require('./test-support/skip-on-win32').skipOnWin32('it stands in the agent runner with a shell script named as the real program, which Windows cannot run by name, so the board finds no runner there; the route exists on Windows, so its coverage there is owed on kosmos#9262');   // kosmos#8378
const test = require('node:test');
const jobfix = require('./test-support/jobfixture');   // #5432: the agent's job as this platform writes it (plist / systemd unit)
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const nodePath = require('node:path');

const SANDBOX = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'srv-switch-model-5429-'));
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
delete process.env.AGENT_WORKFORCE_CODEX_HOME;
delete process.env.CODEX_HOME;
delete process.env.AGENT_WORKFORCE_GEMINI_HOME;
delete process.env.AGENT_WORKFORCE_GROK_HOME;

const CLAUDE_BIN = nodePath.join(BIN, 'claude');
const CODEX_BIN = nodePath.join(BIN, 'codex');
const GEMINI_BIN = nodePath.join(BIN, 'gemini');
const GROK_BIN = nodePath.join(BIN, 'grok');
const TMUX_BIN = nodePath.join(BIN, 'tmux');
for (const b of [CLAUDE_BIN, CODEX_BIN, GEMINI_BIN, GROK_BIN, TMUX_BIN]) {
  fs.writeFileSync(b, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
}
process.env.AGENT_WORKFORCE_CLAUDE_BIN = CLAUDE_BIN;
process.env.AGENT_WORKFORCE_CODEX_BIN = CODEX_BIN;
process.env.AGENT_WORKFORCE_GEMINI_BIN = GEMINI_BIN; // resolveBin('gemini') honours this
process.env.AGENT_WORKFORCE_GROK_BIN = GROK_BIN;     // resolveBin('grok') honours this

const FAKE_TMUX = nodePath.join(__dirname, 'test-support', 'fake-tmux.sh');
const PANES = nodePath.join(SANDBOX, 'panes.txt');
process.env.AGENT_WORKFORCE_TMUX_BIN = FAKE_TMUX;
process.env.AGENT_WORKFORCE_FAKE_PANES = PANES;

const fleet = require('./test-support/fleet');
const create = require('./engine/create');
const store = require('./engine/store');

/* A named Gemini account: a <home>/.gemini-<label> dir with a non-empty mode-600 key
   file, so geminiaccounts.list() includes it (rowFor gates on a stored key) and the
   route can name its keyTail. */
function seedGemini(label, key) {
  const dir = nodePath.join(HOME, '.gemini-' + label);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(nodePath.join(dir, '.kosmos-gemini-apikey'), key, { mode: 0o600 });
  return nodePath.resolve(dir);
}
const GEMINI_ALPHA = seedGemini('alpha', 'gm-key-alpha-WXYZ');

/* Born on claude and made to read RUNNING, so the switch reaches the OK branch (the one
   whose "It runs on your <provider> account" sentence these arms exist to check). `model`
   is optional: an agent born WITH one exercises the `dropped` model sentence. */
function born(name, model) {
  fs.mkdirSync(create.AGENTS_DIR, { recursive: true });
  fs.mkdirSync(create.workerDir(name), { recursive: true });
  fs.writeFileSync(jobfix.jobPath(name),
    jobfix.jobFor(name, CLAUDE_BIN, TMUX_BIN, model || null, null, 'claude'), 'utf8');
  store.writeProfile(name, { provider: 'anthropic' });
  fs.writeFileSync(PANES, fleet.line({ session: name + '-discord', title: 'working' }) + '\n');
  assert.equal(store.readProfile(name).provider, 'anthropic',
    'the seeded agent is not readable as a Claude job, so every assertion below would be right for the wrong reason');
  return name;
}

// #5500: and systemctl, as systemd answers it, for the Linux job (on a Mac it answers nothing and falls through).
const systemd = jobfix.systemdStub();
const fakeRun = (file, args) => systemd(file, args) || (Array.isArray(args) && args[0] === 'has-session'
  ? { ok: false, code: 1 }
  : { ok: true, stdout: '' });
create.setRunner(fakeRun);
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
});

async function switchTo(name, body) {
  const res = await fetch(base + '/api/agent/' + encodeURIComponent(name) + '/provider', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}


/* Count the restarts the route makes (it calls removal.restart once per switch). */
const removal = require('./engine/remove');
const realRestart = removal.restart;
let restarts = 0;
removal.restart = (...a) => { restarts += 1; return realRestart(...a); };
test.after(() => { removal.restart = realRestart; });
const plist = (name) => fs.readFileSync(jobfix.jobPath(name), 'utf8');

test('#5429 route: Gemini to Claude WITH a model is one restart, lands on that model, and says so', { skip: SKIP_FAKE_RUNNER }, async () => {
  const name = born('srv-sm-g2c');
  let r = await switchTo(name, { provider: 'google' });
  assert.equal(r.status, 200, 'setup: on Gemini first ' + JSON.stringify(r.body));
  restarts = 0;
  r = await switchTo(name, { provider: 'anthropic', model: 'opus55' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.provider, 'anthropic');
  assert.equal(restarts, 1, 'one restart for provider and model together');
  assert.match(plist(name), /claude-opus-5-5/, 'the switched job carries the picked model');
  assert.equal(r.body.model && r.body.model.label, 'Claude Opus 5.5');
  assert.match(r.body.because, /it starts on your main Claude account and Claude Opus 5\.5/i, r.body.because);
  assert.doesNotMatch(r.body.because, /default model/, 'a picked model is never called the default');
});

test('#5429 route: CONTROL: with no model it starts on Claude\'s default, as before', { skip: SKIP_FAKE_RUNNER }, async () => {
  const name = born('srv-sm-g2c-none');
  await switchTo(name, { provider: 'google' });
  const r = await switchTo(name, { provider: 'anthropic' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.because, /Claude’s own default model/, r.body.because);
  assert.equal(r.body.model, undefined);
});

test('#5429 route: a model that is not a Claude model is refused BEFORE anything changes', { skip: SKIP_FAKE_RUNNER }, async () => {
  const name = born('srv-sm-bad');
  await switchTo(name, { provider: 'google' });
  restarts = 0;
  const r = await switchTo(name, { provider: 'anthropic', model: 'gpt-9' });
  assert.equal(r.status, 400);
  assert.match(r.body.because, /not a Claude model/);
  assert.equal(restarts, 0, 'nothing restarted');
  assert.equal(store.readProfile(name).provider, 'google', 'still on Gemini: nothing was written');
});

test('#5429 route: a model sent with a switch to a provider that picks its own is refused, nothing changed', async () => {
  const name = born('srv-sm-gem');
  const r = await switchTo(name, { provider: 'google', model: 'opus55' });
  assert.equal(r.status, 400);
  assert.match(r.body.because, /picks its own model/);
  assert.equal(store.readProfile(name).provider, 'anthropic');
});

/* Review 1: the OpenAI path. The account's model list is stubbed (the route reads it through openaiaccounts). */
/* An OpenAI API-key sign-in in the sandbox home (as server.switch-account-1373.test.js seeds one), so the switch has
   somewhere to land; the switch sends it as the account. */
function seedOpenai(label) {
  const dir = nodePath.join(HOME, '.codex-' + label);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(nodePath.join(dir, 'auth.json'), JSON.stringify({ auth_mode: 'apikey', OPENAI_API_KEY: 'sk-proj-switchmodel5429test' + label }));
  return nodePath.resolve(dir);
}
const OAI = seedOpenai('sm');
const openaiAccounts = require('./engine/openaiaccounts');
function withOpenaiList(list, fn) {
  const realModels = openaiAccounts.accountModels;
  const realAllow = openaiAccounts.runnableAllowlist;
  openaiAccounts.accountModels = async () => { if (list instanceof Error) throw list; return { ok: true, models: list.map((k) => ({ key: k })) }; };
  openaiAccounts.runnableAllowlist = (got) => (got && Array.isArray(got.models) ? got.models.map((m) => m.key) : null);
  return Promise.resolve(fn()).finally(() => { openaiAccounts.accountModels = realModels; openaiAccounts.runnableAllowlist = realAllow; });
}

test('#5429 route: to OpenAI with a model the account runs: one restart, the model is in the switched job', { skip: SKIP_FAKE_RUNNER }, () => withOpenaiList(['gpt-6'], async () => {
  const name = born('srv-sm-oai-ok');
  restarts = 0;
  const r = await switchTo(name, { provider: 'openai', account: OAI, model: 'gpt-6' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.provider, 'openai');
  assert.equal(restarts, 1);
  assert.match(plist(name), /gpt-6/, 'the switched Codex job carries the model');
}));

test('#5429 route: to OpenAI with a model the account does not run: refused, nothing changed', () => withOpenaiList(['gpt-6'], async () => {
  const name = born('srv-sm-oai-no');
  restarts = 0;
  const r = await switchTo(name, { provider: 'openai', account: OAI, model: 'gpt-9' });
  assert.equal(r.status, 400);
  assert.match(r.body.because, /not a model that account can run/);
  assert.equal(restarts, 0);
  assert.equal(store.readProfile(name).provider, 'anthropic');
}));

test("#5429 route: when the account's list cannot be read it fails open, as the model route does", { skip: SKIP_FAKE_RUNNER }, () => withOpenaiList(new Error('offline'), async () => {
  const name = born('srv-sm-oai-open');
  const r = await switchTo(name, { provider: 'openai', account: OAI, model: 'gpt-6' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(plist(name), /gpt-6/);
}));

test('#5429 review 2: when the switch is partial (the picked Claude account could not be applied), the picked model is still named', { skip: SKIP_FAKE_RUNNER }, async () => {
  const name = born('srv-sm-partial');
  await switchTo(name, { provider: 'google' });
  const real = create.setProvider;
  // The real switch runs; its answer is marked partial, as the engine does when the picked Claude account is refused.
  create.setProvider = (...a) => { const w = real(...a); return { ...w, outcome: create.OUTCOME.PARTIAL, because: 'srv-sm-partial is switched to Claude, on your main Claude account: it could not be moved to b@example.com (test).' }; };
  let r;
  try { r = await switchTo(name, { provider: 'anthropic', model: 'opus55' }); } finally { create.setProvider = real; }
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.outcome, 'partial');
  assert.equal(r.body.model && r.body.model.label, 'Claude Opus 5.5', 'Runs on can name it');
  assert.match(r.body.because, /It runs on Claude Opus 5\.5\./, r.body.because);
  assert.match(plist(name), /claude-opus-5-5/, 'the model was written');
});


test('#5534: under a company model list, a switch WITH a listed model goes through and one without is refused, before anything changes', { skip: SKIP_FAKE_RUNNER }, async () => {
  const orgpolicy = require('./engine/orgpolicy');
  const name = born('srv-sm-policy');
  let r = await switchTo(name, { provider: 'google' });
  assert.equal(r.status, 200, 'setup: on Gemini first ' + JSON.stringify(r.body));
  fs.mkdirSync(nodePath.dirname(orgpolicy.APPLIED()), { recursive: true });
  fs.writeFileSync(orgpolicy.APPLIED(), JSON.stringify({ org: 'org-1', version: 1, applied_at: 1,
    policy: { providers_allowed: null, models_allowed: { anthropic: ['opus55'] } } }));
  try {
    r = await switchTo(name, { provider: 'anthropic' });
    assert.equal(r.status, 400, 'a model-less switch went through under a model list');
    assert.match(String(r.body.because), /allows only some models on Anthropic Claude/);
    assert.equal(store.readProfile(name).provider, 'google', 'a refused switch changed the provider');
    r = await switchTo(name, { provider: 'anthropic', model: 'opus55' });
    assert.equal(r.status, 200, 'a switch with the listed model was refused: ' + JSON.stringify(r.body));
    assert.match(plist(name), /claude-opus-5-5/);
  } finally {
    fs.rmSync(orgpolicy.APPLIED(), { force: true });
  }
});

// #7467: the #5091 partial answer (the picked Claude account refused, the restart worked) says the conversation did not
// come across, as the ordinary result does, for an agent switched to Claude from another family.
test('#7467: a switch to Claude whose picked account was refused, restarted, says its conversation did not come across', { skip: SKIP_FAKE_RUNNER }, async () => {
  const name = born('srv-sm-7467');
  await switchTo(name, { provider: 'google' });
  const real = create.setProvider;
  create.setProvider = (...a) => { const w = real(...a); return { ...w, outcome: create.OUTCOME.PARTIAL, because: 'srv-sm-7467 is switched to Claude, on your main Claude account: it could not be moved to b@example.com (test).' }; };
  let r;
  try { r = await switchTo(name, { provider: 'anthropic' }); } finally { create.setProvider = real; }
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.outcome, 'partial');
  assert.equal(r.body.restarted, true, 'setup: the restart worked (the branch under test)');
  assert.match(r.body.because, /^srv-sm-7467 is switched to Claude, on your main Claude account: it could not be moved to b@example\.com \(test\)\. /, r.body.because);
  assert.match(r.body.because, /It keeps its name, its instructions and its files, but its conversation does not come across: Claude cannot read what it said on Gemini\./, r.body.because);
  assert.match(r.body.because, /Anything it only remembered from talking is lost\./, r.body.because);
  /* kosmos#9948: a switch that does not ask for the watch (this one sends no `watch`) keeps today's words. */
  assert.match(r.body.because, /\. It is starting again now\.$/, 'the conversation words come before the restart sentence');
  assert.doesNotMatch(r.body.because, /Claude it is\./, 'the partial keeps its own first sentence');
});

test('#7467 CONTROL: a partial whose switch keeps its conversation (carried null, as a same-family switch is) keeps today\'s words', { skip: SKIP_FAKE_RUNNER }, async () => {
  const name = born('srv-sm-7467c');
  await switchTo(name, { provider: 'google' });
  const real = create.setProvider;
  create.setProvider = (...a) => { const w = real(...a); return { ...w, carried: null, outcome: create.OUTCOME.PARTIAL, because: 'srv-sm-7467c is switched to Claude, on your main Claude account: it could not be moved to b@example.com (test).' }; };
  let r;
  try { r = await switchTo(name, { provider: 'anthropic' }); } finally { create.setProvider = real; }
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.outcome, 'partial');
  // kosmos#9948: no `watch` asked, so today's words, as above.
  assert.match(r.body.because, /^srv-sm-7467c is switched to Claude, on your main Claude account: it could not be moved to b@example\.com \(test\)\. It is starting again now\.$/);
});

/* kosmos#8618 (feedback: the switch refused a model's full id, and its refusal did not say what it accepts). */
test('kosmos#8618 route: a switch to Claude takes a model\'s full id as well as its menu key, and a refusal names the keys', { skip: SKIP_FAKE_RUNNER }, async () => {
  const name = born('srv-sm-fullid');
  await switchTo(name, { provider: 'google' });
  restarts = 0;
  let r = await switchTo(name, { provider: 'anthropic', model: 'claude-opus-5-5' });
  assert.equal(r.status, 200, 'the full id was refused: ' + JSON.stringify(r.body));
  assert.match(plist(name), /claude-opus-5-5/, 'the switched job does not carry the model named by its full id');
  assert.equal(r.body.model && r.body.model.label, 'Claude Opus 5.5');
  const other = born('srv-sm-fullid-bad');
  await switchTo(other, { provider: 'google' });
  restarts = 0;
  r = await switchTo(other, { provider: 'anthropic', model: 'claude-opus-5-5x' });
  assert.equal(r.status, 400, 'CONTROL: a near id is still refused');
  assert.equal(restarts, 0, 'a refused switch restarted the agent');
  const listed = create.modelsFor('anthropic').map((m) => m.key + ' (' + m.label + ')').join(', ');
  const defaultId = create.modelsFor('anthropic').find((m) => m.default).arg;
  assert.ok(r.body.because.endsWith('pick a model from the list: ' + listed + '. A model\'s full id works too, such as ' + defaultId), r.body.because);
  assert.equal(store.readProfile(other).provider, 'google', 'a refused switch changed the provider');
});

/* kosmos#9948: the route's watch end to end, not only its source. The pane's pid and colour capture are
   injected (status seams); the budget is set past the 3 s steady window, so 'prompt' and 'dialog' are both reachable.
   CONTROL inside: a screen that never changes from the OLD pid reads 'unsure', never 'prompt'. */
test('kosmos#9948: a switch onto Claude says where the new session got to (dialog, prompt, and the old pid never counts)', { skip: SKIP_FAKE_RUNNER }, async () => {
  const status = require('./engine/status');
  const NBSP = ' ';
  const NOTICE = ['  Autocompact now defaults to 400K tokens', '', '  ❯ Use 400K', '    Keep 1M', '', '  Enter to confirm · Esc to cancel'].join('\n');
  const BOX = ['⏺ Done.', '', '─'.repeat(40), `❯${NBSP}`, '─'.repeat(40)].join('\n');
  const was = process.env.AGENT_WORKFORCE_SWITCH_SETTLE_MS;
  const run = async (name, screen, pids) => {
    let calls = 0;
    status.setPanePidRead(() => pids(calls++));
    status.setAnsiCapture(() => screen);
    try { return await switchTo(name, { provider: 'anthropic', watch: true }); }
    finally { status.setPanePidRead(null); status.setAnsiCapture(null); }
  };
  process.env.AGENT_WORKFORCE_SWITCH_SETTLE_MS = '5000';
  try {
    const a = born('srv-sm-9948a'); await switchTo(a, { provider: 'google' });
    let r = await run(a, NOTICE, (i) => (i === 0 ? '100' : '200'));
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.reached, 'dialog', JSON.stringify(r.body));
    assert.match(r.body.because, /stopped before its prompt: it is asking whether to keep its old setting/);

    const b = born('srv-sm-9948b'); await switchTo(b, { provider: 'google' });
    r = await run(b, BOX, (i) => (i === 0 ? '100' : '200'));
    assert.equal(r.body.reached, 'prompt', JSON.stringify(r.body));
    assert.match(r.body.because, /It is starting again now, and it will look idle until you say something to it\./);

    const c = born('srv-sm-9948c'); await switchTo(c, { provider: 'google' });
    r = await run(c, BOX, () => '100');   // CONTROL: the pid never changes, so the box is the old session's
    assert.equal(r.body.reached, 'unsure', JSON.stringify(r.body));
    assert.match(r.body.because, /did not see it reach its prompt within 5 seconds/);

    // CONTROL: a caller that does not ask for the watch (the iPhone app gives a request 15 s) is answered at
    // once with today's words and no `reached`, even with the notice on screen.
    const d = born('srv-sm-9948d'); await switchTo(d, { provider: 'google' });
    status.setPanePidRead((() => { let i = 0; return () => (i++ === 0 ? '100' : '200'); })());
    status.setAnsiCapture(() => NOTICE);
    const t0 = Date.now();
    try { r = await switchTo(d, { provider: 'anthropic' }); } finally { status.setPanePidRead(null); status.setAnsiCapture(null); }
    assert.equal(r.body.reached, undefined, JSON.stringify(r.body));
    assert.ok(Date.now() - t0 < 4000, `an unwatched switch waited ${Date.now() - t0} ms`);

    // The model route too, end to end: a model switch that asks for the watch says where the new session stopped.
    const e = born('srv-sm-9948e');
    status.setPanePidRead((() => { let i = 0; return () => (i++ === 0 ? '100' : '200'); })());
    status.setAnsiCapture(() => NOTICE);
    try {
      const res = await fetch(base + '/api/agent/' + encodeURIComponent(e) + '/model', {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: 'haiku', watch: true }),
      });
      r = { status: res.status, body: await res.json() };
    } finally { status.setPanePidRead(null); status.setAnsiCapture(null); }
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.reached, 'dialog', JSON.stringify(r.body));
    assert.match(r.body.because, /stopped before its prompt: it is asking whether to keep its old setting/);
  } finally { if (was === undefined) delete process.env.AGENT_WORKFORCE_SWITCH_SETTLE_MS; else process.env.AGENT_WORKFORCE_SWITCH_SETTLE_MS = was; }
});
