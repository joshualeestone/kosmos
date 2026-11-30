'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#9514: the routes themselves say who closed a repeating task, so its closer is not told and another holder is. */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const run = promisify(execFile);

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-repeatclose-9514-'));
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

const projects = require('./engine/projects');
const tasks = require('./engine/tasks');
const repeatend = require('./engine/repeatendtell');

function repeating(holders) {
  const p = projects.create({ name: 'Watch ' + Math.random().toString(36).slice(2, 8) });
  const n = tasks.create(p.id, { sentence: 'Look at the export' }).number;
  projects.mutate(p.id, (x) => ({ ...x, agents: NAMES.slice(), tasks: x.tasks.map((t) => (t.number === n ? { ...t, parts: holders.map((who, i) => ({ id: i + 1, n: i + 1, sentence: 'x', who, createdAt: new Date().toISOString() })) } : t)) }));
  tasks.setRepeat(p.id, n, { every: 'day', at: '09:30' });
  return { id: p.id, n };
}
const owedTo = (id) => repeatend.owed(projects.readAll().filter((x) => x.id === id)).map((x) => x.holders[0]).sort();

test('#9514 a task closed with an agent\'s token: that agent is not owed a line, the other holder is', async () => {
  const { id, n } = repeating(['mara', 'kai']);
  const r = await post('/api/project/' + id + '/task/' + n + '/close', 'kai', {});
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.deepEqual(owedTo(id), ['mara']);
  const own = repeating(['kai']);
  assert.equal((await post('/api/project/' + own.id + '/task/' + own.n + '/close', 'kai', {})).status, 200);
  assert.deepEqual(owedTo(own.id), []);
  const other = repeating(['mara']);
  assert.equal((await post('/api/project/' + other.id + '/task/' + other.n + '/close', 'kai', {})).status, 200);
  assert.deepEqual(owedTo(other.id), ['mara']);
});

test('#9514 the last part closed with an agent\'s token: the same', async () => {
  for (const [by, want] of [['mara', []], ['kai', ['mara']]]) {
    const { id, n } = repeating(['mara']);
    const r = await post('/api/project/' + id + '/task/' + n + '/part/1/close', by, {});
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.deepEqual(owedTo(id), want, by);
  }
});
