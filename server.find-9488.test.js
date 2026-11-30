'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#9488: GET /api/find, who is shown what. The engine's own rules are in engine/find-9488.test.js.
   SANDBOX EVERY ROOT BEFORE ANY REQUIRE (HOME included). */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const SANDBOX = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aw-find9488srv-')));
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
process.env.AGENT_WORKFORCE_FAKE_PANES = path.join(SANDBOX, 'panes.txt');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const { start, server, boardAuthState } = require('./server');
const projects = require('./engine/projects');
const sendertoken = require('./engine/sendertoken');
const replyfile = require('./engine/replyfile');
const fleet = require('./test-support/fleet');

let base;
test.before(async () => { await start(0); base = `http://127.0.0.1:${server.address().port}`; });
test.after(() => { try { server.close(); } catch { /* already down */ } fs.rmSync(SANDBOX, { recursive: true, force: true }); });

const BOARD = 'BOARDTOKEN_test_9488_find_0123456789abcdef';
const put = (...parts) => { const f = path.join(...parts); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, 'SECRET CONTENTS'); };
const find = async (q, headers = {}, extra = '') => {
  const r = await fetch(base + '/api/find?q=' + encodeURIComponent(q) + extra, { headers });
  const text = await r.text();
  let json = null; try { json = JSON.parse(text); } catch { /* text */ }
  return { status: r.status, text, json };
};
const names = (r) => r.json.matches.map((m) => m.name).sort();

/* mara is on Open and not on Closed; otto is on Closed. Enforcement on. */
let made = null;
function setUp(t) {
  const board = fleet.install([fleet.agent('mara', { state: 'idle' }), fleet.agent('otto', { state: 'idle' })]);
  const was = { on: boardAuthState.on, token: boardAuthState.token };
  boardAuthState.on = true; boardAuthState.token = BOARD;
  const wasRoot = replyfile.searchFiles;
  replyfile.searchFiles = (n) => { const d = path.join(SANDBOX, 'workers', n, 'Files'); return fs.existsSync(d) ? d : null; };
  t.after(() => { boardAuthState.on = was.on; boardAuthState.token = was.token; replyfile.searchFiles = wasRoot; board.restore(); });
  if (!made) {
    const mk = (name, agent) => { const folder = path.join(HOME, 'Projects', name); fs.mkdirSync(folder, { recursive: true }); const r = projects.create({ name, folder, agents: [agent] }); assert.ok(r && r.ok !== false, JSON.stringify(r)); return folder; };
    made = { open: mk('Open', 'mara'), closed: mk('Closed', 'otto') };
    put(made.open, 'plan open.txt'); put(made.closed, 'plan closed.txt');
    put(SANDBOX, 'workers', 'mara', 'Files', 'plan mara.txt'); put(SANDBOX, 'workers', 'otto', 'Files', 'plan otto.txt');
    put(SANDBOX, 'workers', 'otto', 'Inbox', 'plan private.txt');
  }
  return { mara: sendertoken.mint('mara').token, otto: sendertoken.mint('otto').token };
}

test('kosmos#9488: an agent held to its own token is shown its own Files and its projects, and never another\'s', async (t) => {
  const tok = setUp(t);
  const r = await find('plan', { 'x-kosmos-agent-token': tok.mara });
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(names(r), ['plan mara.txt', 'plan open.txt']);
  assert.equal(r.json.narrow, true);
  assert.ok(!r.text.includes('losed') && !r.text.includes('otto'), 'a project or agent it may not see was named at all');
  assert.deepEqual(names(await find('plan', { 'x-kosmos-agent-token': tok.otto })), ['plan closed.txt', 'plan otto.txt'], 'CONTROL: the other agent sees the other half');
  for (const extra of ['&project=Closed', '&narrow=0', '&agent=otto', '&from_pane=%251']) assert.deepEqual(names(await find('plan', { 'x-kosmos-agent-token': tok.mara }, extra)), ['plan mara.txt', 'plan open.txt'], extra + ' widened it');
});

test('kosmos#9488: a caller that may already read this board finds another agent\'s file with one command, by name and place', async (t) => {
  const tok = setUp(t);
  const r = await find('plan', { 'x-kosmos-agent-token': tok.mara, 'x-kosmos-board-token': BOARD });
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(names(r), ['plan closed.txt', 'plan mara.txt', 'plan open.txt', 'plan otto.txt']);
  const other = r.json.matches.find((m) => m.name === 'plan otto.txt');
  assert.deepEqual([other.kind, other.place], ['agent', 'otto']);
  assert.ok(!r.text.includes('private') && !r.text.includes('SECRET') && !r.text.includes(SANDBOX), 'an Inbox, contents or a disk path was answered');
  const text = await find('plan otto', { 'x-kosmos-agent-token': tok.mara, 'x-kosmos-board-token': BOARD }, '&as=text');
  assert.match(text.text, /1 file matches/); assert.match(text.text, /plan otto\.txt {2}in otto.s Files, changed \d{4}-\d\d-\d\d/);
});

test('kosmos#9488: nobody, a dead token, another site, a remote session and another Kosmos are shown nothing', async (t) => {
  const tok = setUp(t);
  const both = { 'x-kosmos-agent-token': tok.mara, 'x-kosmos-board-token': BOARD };
  assert.equal((await find('plan', both)).status, 200, 'CONTROL');
  for (const [why, headers] of [['no token', {}], ['a token of nobody', { 'x-kosmos-agent-token': 'f'.repeat(64) }], ['another site', { ...both, origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' }],
    ['a remote session', { ...both, 'x-forwarded-for': '203.0.113.9', 'x-forwarded-host': 'abc.kosmosplus.com', 'x-forwarded-proto': 'https' }], ['another Kosmos', { ...both, 'x-kosmos-world': 'some-other-world' }]]) {
    const r = await find('plan', headers);
    assert.ok(r.status >= 400, why + ' got ' + r.status);
    assert.ok(!/plan (open|closed|mara|otto)/.test(r.text), why + ' was told a name');
  }
});

test('kosmos#9488: no words is a usage answer, and an unreadable project list is said, never "nothing found"', async (t) => {
  const tok = setUp(t);
  const b = { 'x-kosmos-board-token': BOARD };
  assert.equal((await find('  ', b)).status, 400);
  const real = projects.readAll;
  projects.readAll = () => { throw new Error('unreadable'); };
  try { const r = await find('plan', b); assert.equal(r.status, 503); assert.match(r.text, /did not look/); } finally { projects.readAll = real; }
  const register = require('./engine/register'); const known = register.known;
  register.known = () => ({ ok: false });
  try {
    assert.equal((await find('plan', { 'x-kosmos-agent-token': tok.mara })).status, 503, 'a narrow caller was answered from a list of agents not read in full');
    const wide = await find('plan', b);
    assert.equal(wide.status, 200); assert.match(wide.json.partial.join(' '), /list of agents could not be read in full/);
  } finally { register.known = known; }
});

test('kosmos#9488: two agents on one token key: neither is shown the Files folder they share', async (t) => {
  const tok = setUp(t);
  const real = sendertoken.resolveName;
  sendertoken.resolveName = (x) => { const w = real(x); return w && w.ok ? { ...w, name: 'mara', twins: true } : w; };
  try { assert.deepEqual(names(await find('plan', { 'x-kosmos-agent-token': tok.mara })), ['plan open.txt']); } finally { sendertoken.resolveName = real; }
});
