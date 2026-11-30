'use strict';

/**
 * kosmos#9496: `kosmos agent check` through the real server and both CLIs: every other running agent is sent one message
 * in the asker's name, and what its report hook recorded after it is what the check says.
 *
 *   node --test server.agent-check-9496.test.js
 */
require('./test-support/tmpscope');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const run = promisify(execFile);

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-answercheck-9496-'));
const HOME = path.join(SANDBOX, 'home');
fs.mkdirSync(HOME, { recursive: true });
process.env.HOME = HOME;
process.env.USERPROFILE = HOME;
process.env.AGENT_WORKFORCE_HOME = HOME;
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG_DIR = path.join(SANDBOX, 'claude-config-dir');
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const app = require('./server');
const { start, server, boardAuthState } = app;
const status = require('./engine/status');
const create = require('./engine/create');
const chat = require('./engine/chat');
const selfreport = require('./engine/selfreport');
const sendertoken = require('./engine/sendertoken');
const fleet = require('./test-support/fleet');

const answercheck = require('./engine/answercheck');

const NAMES = ['writer', 'mara', 'kai'];
const tokens = {};
let base;

test.before(async () => {
  status.setPaneSource(() => NAMES.map((n) => fleet.line({ session: n, claim: n })).join('\n') + '\n');
  await start(0);
  base = `http://127.0.0.1:${server.address().port}`;
  for (const n of NAMES) {
    fs.mkdirSync(create.workerDir(n), { recursive: true });
    const minted = sendertoken.mint(n);
    assert.ok(minted.ok, 'could not mint a token for ' + n + ': ' + minted.because);
    tokens[n] = minted.token;
  }
  // Each agent has reported before (a turn ended earlier), so "no history" is not what these tests meet.
  for (const n of NAMES) assert.equal(selfreport.record(n, { state: 'idle', because: 'finished responding', auto: true }).recorded, true);
  await new Promise((done) => setTimeout(done, 5));
  // Typing is the tmux runner: the check before typing is answered as the agent's own live Claude pane.
  chat.setRunner((args) => {
    if (args[0] !== 'display-message') return { ran: true, spawnFailed: false, status: 0, out: '', err: '' };
    const target = String(args[args.indexOf('-t') + 1] || '');
    const session = target.split(':')[0].replace(/^=/, '');
    return { ran: true, spawnFailed: false, status: 0, out: '2.1.212\t' + session + '\t0\n', err: '' };
  });
  chat.setDryRun(false);
});
test.after(() => {
  chat.setRunner(null);
  chat.setDryRun(true);
  status.setPaneSource(null);
  try { server.close(); } catch { /* already down */ }
  fs.rmSync(SANDBOX, { recursive: true, force: true });
});

async function post(route, from, body) {
  const res = await fetch(base + route, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-kosmos-agent-token': tokens[from] },
    body: JSON.stringify(body),
  });
  return { status: res.status, json: await res.json().catch(() => null) };
}
const hook = (who, state, because) => assert.equal(selfreport.record(who, { state, because, auto: true }).recorded, true);
const tick = () => new Promise((done) => setTimeout(done, 5));   // so a report's time is after the send's


const turnOf = async (who) => { await tick(); hook(who, 'working', 'answering a prompt'); await tick(); hook(who, 'idle', 'finished responding'); };
const pings = () => require('./engine/messages').readLog().filter((r) => r.kind === 'message' && r.from === 'writer' && String(r.text).startsWith('Answer check '));
const sentTo = (id) => pings().filter((r) => r.text.startsWith('Answer check ' + id + ','));
async function until(fn) { for (let i = 0; i < 200; i += 1) { if (await fn()) return; await new Promise((r) => setTimeout(r, 20)); } assert.fail('never became true'); }

test('#9496 every other running agent is asked, once, as an FYI from the asker; who answered is who finished a new turn', async () => {
  answercheck.resetForTests();
  const r = await post('/api/agents/check', 'writer', {});
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.asked, 2);
  const id = r.json.id;
  await until(() => sentTo(id).length === 2);
  assert.deepEqual(sentTo(id).map((x) => x.to).sort(), ['kai', 'mara']);
  assert.ok(sentTo(id).every((x) => x.replyExpected === false && x.state === 'placed'), JSON.stringify(sentTo(id)));
  await turnOf('mara');
  let v;
  await until(async () => { v = (await post('/api/agents/check/status', 'writer', { id })).json; return v.agents.every((a) => a.words !== 'being sent'); });
  const by = Object.fromEntries(v.agents.map((a) => [a.session, a]));
  assert.equal(by.mara.kind, 'answered', JSON.stringify(v));
  assert.equal(by.kai.kind, 'waiting');
  assert.equal(v.done, false);
  await turnOf('kai');
  v = (await post('/api/agents/check/status', 'writer', { id })).json;
  assert.equal(v.done, true, JSON.stringify(v));
  // Only the asker reads it, and a second check within the minute is refused.
  assert.equal((await post('/api/agents/check/status', 'kai', { id })).status, 404);
  assert.equal((await post('/api/agents/check', 'kai', {})).status, 429);
});

test('#9496 a page, a caller nobody can name, and (on an enforcing board) a pane claim alone are refused and nothing is sent', async () => {
  answercheck.resetForTests();
  const before = require('./engine/messages').readLog().length;
  const raw = (body, headers) => fetch(base + '/api/agents/check', { method: 'POST', headers: { 'content-type': 'application/json', ...(headers || {}) }, body: JSON.stringify(body) });
  assert.equal((await raw({ from_pane: '%99' })).status, 403);
  assert.equal((await raw({}, { 'x-kosmos-agent-token': 'ab'.repeat(16) })).status, 403);
  assert.equal((await raw({}, { origin: base, 'sec-fetch-site': 'same-origin' })).status, 403);
  const was = { on: boardAuthState.on, token: boardAuthState.token };
  boardAuthState.on = true; boardAuthState.token = 'board-token-9496';
  try {
    assert.ok((await raw({ from_pane: '%1' })).status >= 400);
    assert.equal((await post('/api/agents/check', 'writer', {})).status, 200, 'an agent token alone is enough on an enforcing board');
  } finally { boardAuthState.on = was.on; boardAuthState.token = was.token; }
  await until(() => require('./engine/messages').readLog().length >= before + 2);
  assert.equal((await fetch(base + '/api/agents/check', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '[]' })).status, 400);
});

test('#9496 the bash CLI waits, prints who answered, and exits 1 when one did not', { skip: process.platform === 'win32' }, async () => {
  const env = { PATH: '/usr/bin:/bin:/usr/sbin:/sbin', HOME, KOSMOS_HOME: HOME, KOSMOS_PORT: String(server.address().port), TMPDIR: os.tmpdir(),
    AGENT_WORKFORCE_TMUX_BIN: path.join(__dirname, 'test-support', 'fake-tmux.sh'), KOSMOS_AGENT_TOKEN: tokens.writer };
  env.PATH = path.dirname(process.execPath) + ':' + env.PATH;   // the engine's node
  fs.symlinkSync(path.join(__dirname, 'engine'), path.join(HOME, 'engine'));   // as installed: the words are the engine's
  const cli = (args) => run('bash', [path.join(__dirname, 'install', 'kosmos'), 'agent', 'check', ...args], { env, timeout: 60000 })
    .then((r) => ({ code: 0, text: r.stdout + r.stderr }), (e) => ({ code: e.code, text: String(e.stdout) + String(e.stderr) }));
  for (const bad of [['--wait'], ['--wait', '9'], ['--wait=601'], ['--wait', 'x'], ['everyone']]) {
    const r = await cli(bad);
    assert.equal(r.code, 2, bad.join(' ') + ': ' + r.text);
  }
  answercheck.resetForTests();
  const had = pings().length;
  const going = cli(['--wait', '30']);
  await until(() => pings().length >= had + 2);
  await turnOf('mara'); await turnOf('kai');
  let r = await going;
  assert.equal(r.code, 0, r.text);
  assert.match(r.text, /Asked 2 running agents to answer; waiting up to 30 s\./);
  assert.match(r.text, /Answered:\s+(?:kai|mara)\s+\d+ s\s+(?:kai|mara)\s+\d+ s\s+2 of 2 running agents answered\./);
  r = await cli([]);
  assert.equal(r.code, 1, r.text);
  assert.match(r.text, /Kosmos did not start the check: an answer check was started less than a minute ago/);
  answercheck.resetForTests();
  r = await cli(['--wait=10']);
  assert.equal(r.code, 1, r.text);
  assert.match(r.text, /Did not answer within 10 s:[\s\S]*no answer: it has not started a turn[\s\S]*0 of 2 running agents answered\./);
});

test('#9496 the Windows CLI does the same', async () => {
  const wincli = require('./tools/windows/kosmos-cli.js');
  const winRun = async (argv, onSleep) => {
    const out = []; const err = [];
    const h = { resolveUrl: () => base, readBoardToken: () => null,
      agentToken: (e) => (/^[0-9a-f]+$/.test(e.KOSMOS_AGENT_TOKEN || '') ? e.KOSMOS_AGENT_TOKEN : null) };
    const code = await wincli.main(['agent', 'check', ...argv], { env: { KOSMOS_AGENT_TOKEN: tokens.writer }, hook: h, url: base,
      sleep: onSleep || (() => new Promise((r) => setTimeout(r, 50))), out: (x) => out.push(x), err: (x) => err.push(x) });
    return { code, out: out.join('\n'), err: err.join('\n') };
  };
  for (const bad of [['--wait'], ['--wait', '9'], ['--wait=601'], ['everyone']]) assert.equal((await winRun(bad)).code, 2, bad.join(' '));
  answercheck.resetForTests();
  let asked = false;
  const had = pings().length;
  const yes = await winRun([], async () => {
    if (!asked) { asked = true; await until(() => pings().length >= had + 2); await turnOf('mara'); await turnOf('kai'); }
  });
  assert.equal(yes.code, 0, yes.out + yes.err);
  assert.match(yes.out, /Asked 2 running agents[\s\S]*2 of 2 running agents answered\./);
  assert.match((await winRun([])).err, /did not start the check: an answer check was started less than a minute ago/);
  answercheck.resetForTests();
  const no = await winRun(['--wait', '10']);
  assert.equal(no.code, 1, no.out + no.err);
  assert.match(no.out, /Did not answer within 10 s:/);
});
