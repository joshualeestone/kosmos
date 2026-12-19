'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#4273)

/*
 * kosmos#10781 slice 4a: GET/POST /api/agent/<name>/claude-follow, the agent panel's "Always use your own Claude
 * Code" switch. Offered only while the hold is on; refused (409) while it is off, for an agent this board does not
 * have (404), and for a body without on: true or false (400). The answer is what heldclaude then honours.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const nodePath = require('node:path');
const jobfix = require('./test-support/jobfixture');
const HOLD_OFFERED = require('./test-support/skip-on-win32').skipOnWin32('it turns the hold on, and the hold is not offered on Windows in this slice (isOn is false there)');

const SANDBOX = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'srv-heldfollow-10781-'));
const HOME = nodePath.join(SANDBOX, 'home');
const BIN = nodePath.join(SANDBOX, 'bin');
for (const d of [HOME, BIN, nodePath.join(SANDBOX, 'data'), nodePath.join(SANDBOX, 'workers'),
  nodePath.join(SANDBOX, 'launch'), nodePath.join(SANDBOX, 'projects')]) fs.mkdirSync(d, { recursive: true });
process.env.AGENT_WORKFORCE_HOME = HOME;
process.env.AGENT_WORKFORCE_DATA = nodePath.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = nodePath.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = nodePath.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_SYSTEMD_DIR = nodePath.join(process.env.AGENT_WORKFORCE_LAUNCH, 'systemd', 'user');
process.env.AGENT_WORKFORCE_PROJECTS = nodePath.join(SANDBOX, 'projects');
const CLAUDE_BIN = nodePath.join(BIN, 'claude');
const TMUX_BIN = nodePath.join(BIN, 'tmux');
for (const b of [CLAUDE_BIN, TMUX_BIN]) fs.writeFileSync(b, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
process.env.AGENT_WORKFORCE_CLAUDE_BIN = CLAUDE_BIN;
process.env.AGENT_WORKFORCE_TMUX_BIN = nodePath.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_FAKE_PANES = nodePath.join(SANDBOX, 'panes.txt');

const create = require('./engine/create');
const held = require('./engine/heldclaude');
const systemd = jobfix.systemdStub();
const fakeRun = (file, args) => systemd(file, args) || (Array.isArray(args) && args[0] === 'has-session' ? { ok: false, code: 1 } : { ok: true, stdout: '' });
create.setRunner(fakeRun);
require('./engine/remove').setRunner(fakeRun);

function born(name, runner = 'claude') {
  fs.mkdirSync(create.AGENTS_DIR, { recursive: true });
  fs.mkdirSync(create.workerDir(name), { recursive: true });
  fs.writeFileSync(jobfix.jobPath(name), jobfix.jobFor(name, CLAUDE_BIN, TMUX_BIN, null, null, runner), 'utf8');
  assert.ok(create.readJob(name), 'fixture: the agent\'s job is readable');
  return name;
}
const R = held.root();
function hold(on) {
  fs.mkdirSync(R, { recursive: true });
  fs.writeFileSync(nodePath.join(R, 'settings.json'), JSON.stringify({ on }));
}

const { start, server } = require('./server');
let base = '';
test.before(async () => { await start(0); base = 'http://127.0.0.1:' + server.address().port; });
test.after(() => {
  try { server.close(); } catch { /* the port is going away anyway */ }
  create.setRunner(null);
  require('./engine/remove').setRunner(null);
});
const get = async (name) => { const r = await fetch(base + '/api/agent/' + encodeURIComponent(name) + '/claude-follow'); return { status: r.status, body: await r.json() }; };
const post = async (name, body) => {
  const r = await fetch(base + '/api/agent/' + encodeURIComponent(name) + '/claude-follow', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json() };
};

test('while the hold is off the switch is not offered, and setting it is refused with nothing written', async () => {
  born('ava');
  hold(false);
  assert.deepEqual((await get('ava')).body, { offered: false, on: false });
  const p = await post('ava', { on: true });
  assert.equal(p.status, 409);
  assert.match(p.body.error, /not keeping its own copy of Claude Code/);
  assert.ok(!fs.existsSync(nodePath.join(R, 'follow.json')));
});

test('with the hold on it is offered, and a round trip is what heldclaude honours', { skip: HOLD_OFFERED }, async () => {
  born('ava');
  hold(true);
  assert.deepEqual((await get('ava')).body, { offered: true, on: false }, 'CONTROL: offered, not chosen yet');
  const on = await post('ava', { on: true });
  assert.equal(on.status, 200);
  assert.equal(on.body.on, true);
  assert.match(on.body.next, /next time this agent starts/);
  assert.equal(held.follows('ava'), true);
  assert.deepEqual((await get('ava')).body, { offered: true, on: true });
  assert.equal((await post('ava', { on: false })).body.on, false);
  assert.equal(held.follows('ava'), false);
});

test('an unknown agent is 404, a bad body is 400, and neither writes', { skip: HOLD_OFFERED }, async () => {
  hold(true);
  assert.equal((await get('nobody-here')).status, 404);
  assert.equal((await post('nobody-here', { on: true })).status, 404);
  born('bo');
  for (const bad of [{}, { on: 'yes' }, { on: 1 }, null]) assert.equal((await post('bo', bad)).status, 400, JSON.stringify(bad));
  assert.equal(held.follows('bo'), false);
});

test('an agent that does not run Claude Code is never offered the choice, and setting it is refused', { skip: HOLD_OFFERED }, async () => {
  hold(true);
  born('cody', 'codex');
  assert.equal(create.readJob('cody').runner, 'codex', 'fixture: the job reads as a Codex agent');
  assert.deepEqual((await get('cody')).body, { offered: false, on: false });
  assert.equal((await post('cody', { on: true })).status, 409);
  assert.equal(held.follows('cody'), false);
});
