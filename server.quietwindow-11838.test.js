'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#11838, the board's half of `kosmos project quiet`: GET /api/project/<id>/quiet lists the open quiet windows (a
 * merge or push helper's question), POST sets one or ends one early. Over HTTP on a fully sandboxed board, with the
 * caller named from its agent token as an agent's project pause is (server.project-pause-4771.test.js), and the room
 * told of each change.
 *
 *   node --test server.quietwindow-11838.test.js
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-quietwindow-11838-'));
const HOME = path.join(SANDBOX, 'home');
fs.mkdirSync(HOME, { recursive: true });
process.env.HOME = HOME;
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_HOME = HOME;
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG_DIR = path.join(SANDBOX, 'claude-config-dir');
process.env.AGENT_WORKFORCE_CLAUDE_BIN = '/bin/echo';
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
require('./test-support/faketmux-win').serveOnWindows();   // kosmos#8378: fake tmux's reads on Windows, where its script cannot run
const { start, server, boardAuthState } = require('./server');
const projects = require('./engine/projects');
const messages = require('./engine/messages');
const sendertoken = require('./engine/sendertoken');
const fleet = require('./test-support/fleet');

let base;
let board;
let baronToken;
let aprilToken;
let outsiderToken;
let members;
test.before(async () => {
  await start(0);
  base = `http://127.0.0.1:${server.address().port}`;
  assert.equal(boardAuthState.on, false, 'a fully-sandboxed board must not enforce');
  board = fleet.install([fleet.agent('qw-baron', { state: 'idle', displayName: 'Baron Q' }), fleet.agent('qw-april', { state: 'idle', displayName: 'April Q' }),
    fleet.agent('qw-outsider', { state: 'idle', displayName: 'Outsider Q' })]);
  const sess = (prefix) => (board.agents.find((c) => (c.sessionName || '').startsWith(prefix)) || {}).sessionName;
  const b = sendertoken.mint(sess('qw-baron'));
  const a = sendertoken.mint(sess('qw-april'));
  const o = sendertoken.mint(sess('qw-outsider'));
  assert.ok(b.ok && a.ok && o.ok, 'fixture: no token was minted');
  baronToken = b.token;
  aprilToken = a.token;
  outsiderToken = o.token;
  members = [sess('qw-baron'), sess('qw-april')];   // the outsider is on no project
});
test.after(() => {
  try { board.restore(); } catch { /* best effort */ }
  try { fleet.restore(); } catch { /* best effort */ }
  try { server.closeAllConnections(); server.close(); } catch { /* best effort */ }
  fs.rmSync(SANDBOX, { recursive: true, force: true });
});

const quiet = async (id, { token, screen, method = 'POST', body, query = '' } = {}) => {
  const headers = { 'content-type': 'application/json' };
  if (token) headers['x-kosmos-agent-token'] = token;
  if (screen) headers['sec-fetch-site'] = 'same-origin';
  const r = await fetch(`${base}/api/project/${encodeURIComponent(id)}/quiet${query}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  let json = null;
  try { json = JSON.parse(text); } catch { json = null; }
  return { status: r.status, json, text };
};
/* A project Baron Q and April Q are on (the outsider is not). */
const project = (name) => projects.create({ name, agents: members });
const notes = (pid) => messages.record().rows.filter((m) => m.kind === 'note' && m.project === pid).map((m) => m.text);

test('#11838 an agent sets a window; the helper\'s question sees it on that site and not on another', async () => {
  const p = project('Quiet Set');
  const set = await quiet(p.id, { token: baronToken, body: { site: 'staging', until: '90m', because: '0.8.76 staging cut' } });
  assert.equal(set.status, 200, set.text);
  assert.equal(set.json.window.site, 'staging');
  assert.equal(set.json.window.by, 'Baron Q', 'the owner is the agent\'s display name from its token');
  assert.equal(set.json.window.because, '0.8.76 staging cut');
  const mins = (Date.parse(set.json.window.until) - Date.parse(set.json.window.from)) / 60000;
  assert.equal(mins, 90);

  const covered = await quiet(p.id, { method: 'GET', query: '?site=staging' });
  assert.equal(covered.status, 200, covered.text);
  assert.equal(covered.json.windows.length, 1);
  assert.deepEqual(covered.json.windows[0], set.json.window);
  const other = await quiet(p.id, { method: 'GET', query: '?site=main' });
  assert.deepEqual(other.json, { windows: [] }, 'another site is open');
  const all = await quiet(p.id, { method: 'GET' });
  assert.equal(all.json.windows.length, 1);

  const said = notes(p.id);
  assert.equal(said.length, 1, JSON.stringify(said));
  assert.match(said[0], /^Baron Q set a quiet window on staging until \S+: "0\.8\.76 staging cut"\. A helper checks it with: kosmos project quiet \S+ --check staging$/);
  assert.equal(projects.readAll().find((x) => x.id === p.id).quietWindows.length, 1, 'it is on the stored project record');
  assert.equal(projects.get(p.id).quietWindows, undefined, 'the stored entries, owner key included, do not travel with a project');
});

test('#11838 another agent cannot move or end the window; its owner and the screen can end it, and the room is told', async () => {
  const p = project('Quiet Owner');
  assert.equal((await quiet(p.id, { token: baronToken, body: { site: 'staging', until: '1h' } })).status, 200);
  const steal = await quiet(p.id, { token: aprilToken, body: { site: 'staging', until: '2h' } });
  assert.equal(steal.status, 409, steal.text);
  assert.match(steal.json.error, /^Baron Q already holds a quiet window on staging until /);
  const endOther = await quiet(p.id, { token: aprilToken, body: { site: 'staging', end: true } });
  assert.equal(endOther.status, 403, endOther.text);
  assert.match(endOther.json.error, /^Baron Q set the quiet window on staging; only they can end it early/);
  assert.equal((await quiet(p.id, { method: 'GET', query: '?site=staging' })).json.windows.length, 1, 'still open after both refusals');

  const ended = await quiet(p.id, { token: baronToken, body: { site: 'staging', end: true } });
  assert.equal(ended.status, 200, ended.text);
  assert.equal(ended.json.ended.by, 'Baron Q');
  assert.deepEqual((await quiet(p.id, { method: 'GET', query: '?site=staging' })).json, { windows: [] });
  assert.match(notes(p.id).at(-1), /^Baron Q ended the quiet window on staging early \(it was set by Baron Q until /);

  // The screen ends another's window.
  assert.equal((await quiet(p.id, { token: baronToken, body: { site: 'main', until: '1h' } })).status, 200);
  const byScreen = await quiet(p.id, { screen: true, body: { site: 'main', end: true } });
  assert.equal(byScreen.status, 200, byScreen.text);
  assert.match(notes(p.id).at(-1), /^The person ended the quiet window on main early \(it was set by Baron Q until /);
  const nothing = await quiet(p.id, { token: baronToken, body: { site: 'main', end: true } });
  assert.equal(nothing.status, 404, nothing.text);
});

test('#11838 bad input and an unknown project are refused, and nothing is written', async () => {
  const p = project('Quiet Bad');
  const cases = [
    [{ site: 'a b', until: '1h' }, 400, /a site is 1 to 40/],
    [{ site: 'staging', until: 'later' }, 400, /with its zone/],
    [{ site: 'staging', until: '25h' }, 400, /at most 24 hours/],
    [{ site: 'staging', until: '1h', because: 'x'.repeat(201) }, 400, /up to 200/],
  ];
  for (const [body, status, re] of cases) {
    const r = await quiet(p.id, { token: baronToken, body });
    assert.equal(r.status, status, JSON.stringify(body) + ' ' + r.text);
    assert.match(r.json.error, re);
  }
  assert.equal(projects.readAll().find((x) => x.id === p.id).quietWindows, undefined, 'a refusal wrote a window');
  assert.equal(notes(p.id).length, 0, 'a refusal told the room');
  assert.equal((await quiet(p.id, { method: 'GET', query: '?site=a%20b' })).status, 400, 'a bad site in the question');
  assert.equal((await quiet('no-such-project', { method: 'GET' })).status, 404);
  assert.equal((await quiet('no-such-project', { token: baronToken, body: { site: 'staging', until: '1h' } })).status, 404);
});

test('#11838 a call that names no agent and is not the screen is "Someone"', async () => {
  const p = project('Quiet Someone');
  const r = await quiet(p.id, { body: { site: 'staging', until: '30m' } });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.window.by, 'Someone');
});

test('#11838 an agent not on the project can neither set a window there nor end one', async () => {
  const p = project('Quiet Outsider');
  const set = await quiet(p.id, { token: outsiderToken, body: { site: 'staging', until: '1h' } });
  assert.equal(set.status, 403, set.text);
  assert.match(set.json.error, /^that agent is not on this project, so it cannot set or end its quiet windows/);
  assert.equal(projects.readAll().find((x) => x.id === p.id).quietWindows, undefined);
  assert.equal((await quiet(p.id, { token: baronToken, body: { site: 'staging', until: '1h' } })).status, 200, 'CONTROL: a member can');
  const end = await quiet(p.id, { token: outsiderToken, body: { site: 'staging', end: true } });
  assert.equal(end.status, 403, end.text);
  assert.equal((await quiet(p.id, { method: 'GET', query: '?site=staging' })).json.windows.length, 1);
});

test('#11838 an enforcing board: an agent\'s own token alone sets and reads a window on its project, and reads none on another', async () => {
  const p = project('Quiet Token Only');
  const elsewhere = projects.create({ name: 'Quiet Not Mine' });
  const was = { on: boardAuthState.on, token: boardAuthState.token };
  boardAuthState.on = true;
  boardAuthState.token = 'BOARDTOKEN_test_11838_quietwindow_0123456789';
  try {
    assert.equal((await quiet(p.id, { method: 'GET' })).status, 403, 'CONTROL: no token at all is refused on an enforcing board');
    const set = await quiet(p.id, { token: baronToken, body: { site: 'staging', until: '45m', because: 'promote' } });
    assert.equal(set.status, 200, set.text);
    assert.equal(set.json.window.by, 'Baron Q');
    const read = await quiet(p.id, { token: aprilToken, method: 'GET', query: '?site=staging' });
    assert.equal(read.status, 200, read.text);
    assert.equal(read.json.windows[0].by, 'Baron Q');
    const notMine = await quiet(elsewhere.id, { token: aprilToken, method: 'GET' });
    assert.equal(notMine.status, 403, notMine.text);
    assert.match(notMine.json.error, /^that agent is not on this project, so it cannot read its quiet windows/);
    const outsider = await quiet(p.id, { token: outsiderToken, method: 'GET' });
    assert.equal(outsider.status, 403, outsider.text);
    // A project a process made that lists nobody takes a window from any agent (notOnProjectRefusal's exception), so
    // its read is open to a token-only agent too: a helper can read back the window its own agent set there.
    const open = projects.create({ name: 'Quiet Made Empty', agents: [], made: { via: 'process' } });
    assert.equal((await quiet(open.id, { token: outsiderToken, body: { site: 'staging', until: '1h' } })).status, 200);
    const back = await quiet(open.id, { token: outsiderToken, method: 'GET', query: '?site=staging' });
    assert.equal(back.status, 200, back.text);
    assert.equal(back.json.windows.length, 1);
  } finally {
    boardAuthState.on = was.on;
    boardAuthState.token = was.token;
  }
});

test('#11838 a site is one site whatever its case, and the reason is quoted, one line, with no marker bracket', async () => {
  const p = project('Quiet Case');
  const set = await quiet(p.id, { token: baronToken, body: { site: 'Staging', until: '1h', because: 'cut [kosmos] "now"' } });
  assert.equal(set.status, 200, set.text);
  assert.equal(set.json.window.site, 'staging', 'stored in lower case');
  assert.equal((await quiet(p.id, { method: 'GET', query: '?site=STAGING' })).json.windows.length, 1, 'a check in another case sees it');
  assert.equal((await quiet(p.id, { token: aprilToken, body: { site: 'staging', until: '2h' } })).status, 409, 'and another agent cannot take it by changing case');
  assert.match(notes(p.id).at(-1), /: "cut \(kosmos\) 'now'"\. A helper checks/);
  assert.equal(set.json.told, true, 'the answer says the room was told');
  assert.equal(set.json.window.because, "cut (kosmos) 'now'", 'square brackets are kept as round ones in what a helper reads');
  const esc = await quiet(p.id, { token: baronToken, body: { site: 'main', until: '1h', because: 'cut \u001b[31mred' } });
  assert.equal(esc.status, 400, esc.text);
  assert.match(esc.json.error, /one line of printable text/);
  assert.equal((await quiet(p.id, { method: 'GET', query: '?site=-check' })).status, 400, 'a site never starts with a dash');
});

test('#11838 an unnamed process cannot end an agent\'s window, and the agent cannot end the unnamed one', async () => {
  const p = project('Quiet Kinds');
  assert.equal((await quiet(p.id, { token: baronToken, body: { site: 'staging', until: '1h' } })).status, 200);
  assert.equal((await quiet(p.id, { body: { site: 'staging', end: true } })).status, 403, 'an unnamed process is another owner');
  assert.equal((await quiet(p.id, { body: { site: 'main', until: '1h' } })).status, 200);
  assert.equal((await quiet(p.id, { token: baronToken, body: { site: 'main', end: true } })).status, 403, 'an agent is not the unnamed owner');
  assert.equal((await quiet(p.id, { body: { site: 'main', end: true } })).status, 200, 'CONTROL: the unnamed owner can');
});
