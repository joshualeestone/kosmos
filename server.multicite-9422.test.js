'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#9422 item 2: one reply can answer several posts (`kosmos post --in-reply-to m12,m15 ...`). Before, a reader who
 * answered three short asks in one combined reply saw "you posted [x] after [m] without citing it" under two of them for
 * days, and an ask the list keeps stayed on it. Now the first id is the post the reply quotes (every check is about it, as
 * before); each other id must be a post of this room, and counts as answered (messages.answeredIds).
 *
 *   node --test server.multicite-9422.test.js
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-multicite-9422-'));
process.env.HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-multicite-9422-home-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
process.env.AGENT_WORKFORCE_WORKERS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-multicite-9422-w-'));
process.env.AGENT_WORKFORCE_PROJECTS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-multicite-9422-p-'));
process.env.AGENT_WORKFORCE_LAUNCH = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-multicite-9422-l-'));
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_CLAUDE_BIN = '/bin/echo';
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';

require('./test-support/faketmux-win').serveOnWindows();   // kosmos#8378: fake tmux's reads on Windows, where its script cannot run
const { start, server } = require('./server');
const fleet = require('./test-support/fleet');
const sendertoken = require('./engine/sendertoken');
const messages = require('./engine/messages');
const chat = require('./engine/chat');
const projects = require('./engine/projects');

let board;
let base;
async function post(body, who) {
  const res = await fetch(`${base}/api/post`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-kosmos-agent-token': sendertoken.mint(who).token }, body: JSON.stringify(body) });
  return { status: res.status, json: await res.json() };
}
const room = async (project, who) => (await fetch(`${base}/api/project/${encodeURIComponent(project)}/room?as=text`, {
  headers: { 'x-kosmos-agent-token': sendertoken.mint(who).token } })).text();
const rowOf = (id) => messages.readLog().find((r) => r && r.id === id);
const postsIn = (project) => messages.readLog().filter((r) => r && r.kind === 'post' && r.project === project).length;

test.before(async () => {
  await start(0);
  base = `http://127.0.0.1:${server.address().port}`;
  board = fleet.install([fleet.agent('dana', { state: 'idle' }), fleet.agent('mara', { state: 'idle' })]);
  chat.setRunner((args) => (args[0] === 'display-message'
    ? { ran: true, spawnFailed: false, status: 0, out: '2.1.212\t\t0\n', err: '' }
    : { ran: true, spawnFailed: false, status: 0, out: '', err: '' }));
  chat.setDryRun(false);
  chat.setPauser(() => Promise.resolve());
});
test.after(() => {
  messages.resetForTests();
  chat.setRunner(null);
  chat.setDryRun(true);
  if (board) board.restore();
  server.closeAllConnections();
  server.close();
  for (const d of [SANDBOX, process.env.HOME, process.env.AGENT_WORKFORCE_WORKERS, process.env.AGENT_WORKFORCE_PROJECTS, process.env.AGENT_WORKFORCE_LAUNCH]) { try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* best effort */ } }
});

function newRoom(name) {
  const p = projects.create({ name });
  projects.addAgent(p.id, 'dana');
  projects.addAgent(p.id, 'mara');
  return p.id;
}
async function asks(pid, n) {
  const ids = [];
  for (let i = 0; i < n; i++) {
    const a = await post({ project: pid, text: '@dana question ' + i + ' for you?', from_pane: '' }, 'mara');
    assert.equal(a.status, 200, JSON.stringify(a.json));
    assert.match(String(a.json.delivery && a.json.delivery.id), /^m\d+$/, 'premise: the ask posted: ' + JSON.stringify(a.json));
    ids.push(a.json.delivery.id);
  }
  return ids;
}

test('#9422 one reply citing three asks: it quotes the first, records the others, and the room reads all three as answered', async () => {
  const pid = newRoom('Multicite 9422 a');
  const [a, b, c] = await asks(pid, 3);
  const r = await post({ project: pid, text: 'answering all three: yes, yes, no', from_pane: '', in_reply_to: a + ', ' + b + ',' + c }, 'dana');
  assert.equal(r.status, 200, JSON.stringify(r.json));
  const id = r.json.delivery && r.json.delivery.id;
  assert.match(String(id), /^m\d+$/, 'the reply was not posted: ' + JSON.stringify(r.json));
  const row = rowOf(id);
  assert.equal(row.replyTo, a, 'the first id is the one it quotes');
  assert.deepEqual(row.alsoAnswers, [b, c]);
  assert.deepEqual(messages.answeredIds(row), [a, b, c]);
  const t = await room(pid, 'dana');
  for (const x of [a, b, c]) {
    assert.ok(t.includes('you already answered [' + x + '] in [' + id + ']'), x + ' not read as answered:\n' + t);
    assert.ok(!t.includes('after [' + x + '] without citing it'), x + ' still reads as uncited:\n' + t);
  }
  assert.ok(t.includes('(answering [' + a + '], [' + b + '], [' + c + '])'), 'the reply line names what it answers:\n' + t);
});

test('#9422 CONTROL: the same reply citing only the newest ask leaves the two before it uncited', async () => {
  const pid = newRoom('Multicite 9422 b');
  const [a, b, c] = await asks(pid, 3);
  const r = await post({ project: pid, text: 'answering all three: yes, yes, no', from_pane: '', in_reply_to: c }, 'dana');
  const id = r.json.delivery && r.json.delivery.id;
  assert.match(String(id), /^m\d+$/, JSON.stringify(r.json));
  assert.equal(rowOf(id).alsoAnswers, undefined, 'a single id writes no alsoAnswers, so the row is as before');
  const t = await room(pid, 'dana');
  assert.ok(t.includes('you already answered [' + c + ']'), t);
  for (const x of [a, b]) assert.ok(t.includes('after [' + x + '] without citing it'), x + ':\n' + t);
});

test('#9422 the combined reply that quotes the newest and cites the two before it: none reads as uncited', async () => {
  const pid = newRoom('Multicite 9422 f');
  const [a, b, c] = await asks(pid, 3);
  const r = await post({ project: pid, text: 'answering all three: yes, yes, no', from_pane: '', in_reply_to: [c, a, b].join(',') }, 'dana');
  const id = r.json.delivery && r.json.delivery.id;
  assert.match(String(id), /^m\d+$/, JSON.stringify(r.json));
  const t = await room(pid, 'dana');
  for (const x of [a, b]) assert.ok(!t.includes('after [' + x + '] without citing it'), x + ':\n' + t);
});

test('#9422 an id from another room, or one that is not an id, posts nothing', async () => {
  const pid = newRoom('Multicite 9422 c');
  const other = newRoom('Multicite 9422 d');
  const [a] = await asks(pid, 1);
  const [elsewhere] = await asks(other, 1);
  const before = postsIn(pid);
  const r1 = await post({ project: pid, text: 'answer', from_pane: '', in_reply_to: a + ',' + elsewhere }, 'dana');
  assert.equal(r1.json.delivery && r1.json.delivery.state, 'could_not', JSON.stringify(r1.json));
  assert.match(r1.json.delivery.because, new RegExp(elsewhere + ' is not one of this room'));
  const r2 = await post({ project: pid, text: 'answer', from_pane: '', in_reply_to: a + ',banana' }, 'dana');
  assert.equal(r2.json.delivery && r2.json.delivery.state, 'could_not', JSON.stringify(r2.json));
  assert.match(r2.json.delivery.because, /not a post id like m12/);
  assert.equal(postsIn(pid), before, 'a refused reply was posted anyway');
});

test('#9422 a repeated id, or the quoted one again, is recorded once', async () => {
  const pid = newRoom('Multicite 9422 e');
  const [a, b] = await asks(pid, 2);
  const r = await post({ project: pid, text: 'both', from_pane: '', in_reply_to: [a, b, a, b].join(',') }, 'dana');
  const id = r.json.delivery && r.json.delivery.id;
  assert.match(String(id), /^m\d+$/, JSON.stringify(r.json));
  assert.deepEqual(rowOf(id).alsoAnswers, [b]);
});
