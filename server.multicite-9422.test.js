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
  // The room JSON (the page's and the phone's) carries the others too, for them to draw (kosmos#9424).
  const json = await (await fetch(`${base}/api/project/${encodeURIComponent(pid)}/room`, { headers: { 'sec-fetch-site': 'same-origin' } })).json();
  const mine = (json.rows || json.messages || json).find ? (json.rows || json.messages || json).find((m) => m && m.id === id) : null;
  assert.ok(mine, 'the reply is in the room JSON: ' + JSON.stringify(json).slice(0, 300));
  assert.deepEqual(mine.alsoAnswers, [b, c]);
});

test('#9422 a trailing comma is no piece: the list still answers both', async () => {
  const pid = newRoom('Multicite 9422 l');
  const [a, b] = await asks(pid, 2);
  const r = await post({ project: pid, text: 'both', from_pane: '', in_reply_to: a + ',' + b + ',' }, 'dana');
  const id = r.json.delivery && r.json.delivery.id;
  assert.match(String(id), /^m\d+$/, JSON.stringify(r.json));
  assert.deepEqual(messages.answeredIds(rowOf(id)), [a, b]);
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
  // Not every piece is an id: refused, and the sentence says the list was the problem.
  const r2 = await post({ project: pid, text: 'answer', from_pane: '', in_reply_to: a + ',banana' }, 'dana');
  assert.equal(r2.json.delivery && r2.json.delivery.state, 'could_not', JSON.stringify(r2.json));
  assert.match(r2.json.delivery.because, /give only their ids after --in-reply-to, like m12,m15/);
  const r3 = await post({ project: pid, text: 'answer', from_pane: '', in_reply_to: ' , ' }, 'dana');
  assert.equal(r3.json.delivery && r3.json.delivery.state, 'could_not', 'a list of nothing posted as citing nothing: ' + JSON.stringify(r3.json));
  assert.equal(postsIn(pid), before, 'a refused reply was posted anyway');
});

test('#9422 a single citation with a comma in it ("message N in Acme, Inc", the page\'s copied reference) still names N', async () => {
  const pid = newRoom('Acme, Inc');
  const [a] = await asks(pid, 1);
  const r = await post({ project: pid, text: 'answer', from_pane: '', in_reply_to: 'message ' + a.slice(1) + ' in Acme, Inc' }, 'dana');
  const id = r.json.delivery && r.json.delivery.id;
  assert.match(String(id), /^m\d+$/, 'it was refused: ' + JSON.stringify(r.json));
  assert.equal(rowOf(id).replyTo, a);
  assert.equal(rowOf(id).alsoAnswers, undefined);
});

/* Rows written straight to the log, as server.roomread-uncited-4926.test.js does, for a person's ask (which the
   waiting list keeps until it is cited) and for staleHeld. */
let seq = 0;
let clock = Date.now() - 60 * 60000;
function row(project, fields) {
  const id = 'm' + (94220 + (++seq));
  clock += 1000;
  fs.mkdirSync(path.dirname(messages.LOG), { recursive: true });
  fs.appendFileSync(messages.LOG, JSON.stringify(Object.assign({
    id, kind: 'post', from: 'mara', to: ['dana'], project, text: 'row ' + id, at: new Date(clock).toISOString(), outcomes: {},
  }, fields)) + '\n');
  return id;
}
const personAsk = (pid) => row(pid, { operator: true, from: 'you', text: 'please do this', outcomes: { dana: 'placed' } });

test('#9422 a person\'s ask cited only after the first id leaves the waiting list (the list keeps the person\'s asks)', async () => {
  const pid = newRoom('Multicite 9422 g');
  // Backdated, as server.roomread-uncited-4926.test.js does: these rows are dated before now, and a room reads none older than itself.
  projects.writeAll(projects.readAll().map((q) => (q.id === pid ? { ...q, createdAt: '2020-01-01T00:00:00.000Z' } : q)));
  const p1 = personAsk(pid);
  const p2 = personAsk(pid);
  const waiting = async () => (await fetch(`${base}/api/project/${encodeURIComponent(pid)}/room?as=text&unanswered=1`, {
    headers: { 'x-kosmos-agent-token': sendertoken.mint('dana').token } })).text();
  const before = await waiting();
  assert.ok(before.includes('[' + p1 + ']') && before.includes('[' + p2 + ']'), 'premise: both are waiting:\n' + before);
  row(pid, { from: 'dana', to: ['you'], text: 'done, both', replyTo: p2, alsoAnswers: [p1] });
  const after = await waiting();
  const listed = (id) => after.split('\n').some((l) => l.includes('[' + id + ']') && !l.includes('[kosmos]'));
  assert.ok(!listed(p1), p1 + ' is still waiting:\n' + after);
  assert.ok(!listed(p2), p2 + ' is still waiting:\n' + after);
});

test('#9422 staleHeld counts a held post cited only in alsoAnswers as answered; CONTROL: not without it', () => {
  const pid = 'held9422';
  const at = (s) => new Date(Date.parse('2026-11-29T12:00:00Z') + s * 1000).toISOString();
  const log = [
    // m1 comes AFTER the quoted m2, so N7's rule (a reply to X covers the posts a read showing X showed before it)
    // cannot be what answers it: only alsoAnswers can.
    { id: 'm2', kind: 'post', project: pid, from: 'mara', to: ['dana'], text: 'two', at: at(0), mentioned: ['dana'] },
    { id: 'm1', kind: 'post', project: pid, from: 'mara', to: ['dana'], text: 'one', at: at(1), mentioned: ['dana'] },
    { id: 'm3', kind: 'post', project: pid, from: 'dana', to: ['mara'], text: 'both', at: at(2), replyTo: 'm2', alsoAnswers: ['m1'] },
  ];
  const now = Date.parse(at(10));
  assert.ok(messages.staleHeld(pid, ['m1'], log, now, 'dana').answered.has('m1'), 'm1 was answered through alsoAnswers');
  const control = log.map((r) => (r.id === 'm3' ? Object.assign({}, r, { alsoAnswers: undefined }) : r));
  assert.ok(!messages.staleHeld(pid, ['m1'], control, now, 'dana').answered.has('m1'), 'CONTROL: without it m1 reads answered anyway');
});

test('#9422 a repeated id, or the quoted one again, is recorded once', async () => {
  const pid = newRoom('Multicite 9422 e');
  const [a, b] = await asks(pid, 2);
  const r = await post({ project: pid, text: 'both', from_pane: '', in_reply_to: [a, b, a, b].join(',') }, 'dana');
  const id = r.json.delivery && r.json.delivery.id;
  assert.match(String(id), /^m\d+$/, JSON.stringify(r.json));
  assert.deepEqual(rowOf(id).alsoAnswers, [b]);
});

test('#9422 the held-room line names every post a reply answers; CONTROL: a plain reply reads as before', () => {
  const roomhold = require('./engine/roomhold');
  const chatD = require('./engine/chat').DELIVERY;
  const line = (after) => roomhold.carriedLine('dana', 'p1', ['m1'], after, chatD.PLACED);
  const both = line({ m1: { after: [{ id: 'm3', cites: 'm2', also: ['m1'] }], total: 1 } });
  assert.ok(both.includes('m3 (replies to m2, also m1)'), both);
  const plain = line({ m1: { after: [{ id: 'm3', cites: 'm2' }], total: 1 } });
  assert.ok(plain.includes('m3 (replies to m2)'), 'CONTROL: ' + plain);
  // memberAfter carries the others it answers, from the row
  const log = [
    { id: 'm1', kind: 'post', project: 'p1', from: 'mara', text: 'one', at: '2026-11-29T12:00:00.000Z' },
    { id: 'm3', kind: 'post', project: 'p1', from: 'dana', text: 'both', at: '2026-11-29T12:00:02.000Z', replyTo: 'm2', alsoAnswers: ['m1'] },
  ];
  assert.deepEqual(messages.memberAfter('p1', ['m1'], 'dana', log).m1.after, [{ id: 'm3', cites: 'm2', also: ['m1'] }]);
});

test('#9422 laterOwnPost: a later post that cites the ask among its others is not an uncited answer; CONTROL: without it, it is', () => {
  const ask = { id: 'm1', kind: 'post', project: 'p1', from: 'mara', text: '@dana?', at: '2026-11-29T12:00:00.000Z', outcomes: { dana: chat.DELIVERY.PLACED } };
  const reply = { id: 'm4', kind: 'post', project: 'p1', from: 'dana', text: 'yes', at: '2026-11-29T12:00:03.000Z', replyTo: 'm3', alsoAnswers: ['m1'] };
  const newer = { id: 'm3', kind: 'post', project: 'p1', from: 'mara', text: 'and this?', at: '2026-11-29T12:00:02.000Z' };
  assert.equal(messages.laterOwnPost([ask, newer, reply], 0, 'dana'), null);
  const plain = Object.assign({}, reply, { alsoAnswers: undefined });
  assert.equal(messages.laterOwnPost([ask, newer, plain], 0, 'dana'), 'm4', 'CONTROL: a reply to a newer post is an uncited later post');
});

test('#9422 a retry with the same ids in another order folds into the first post; CONTROL: a different set posts again', async () => {
  const pid = newRoom('Multicite 9422 h');
  const [a, b, c] = await asks(pid, 3);
  const first = await post({ project: pid, text: 'the same words', from_pane: '', in_reply_to: [a, b, c].join(',') }, 'dana');
  const id = first.json.delivery && first.json.delivery.id;
  assert.match(String(id), /^m\d+$/, JSON.stringify(first.json));
  const n = postsIn(pid);
  const again = await post({ project: pid, text: 'the same words', from_pane: '', in_reply_to: [a, c, b].join(',') }, 'dana');
  assert.equal(postsIn(pid), n, 'the reordered retry posted twice: ' + JSON.stringify(again.json));
  const other = await post({ project: pid, text: 'the same words', from_pane: '', in_reply_to: [a, b].join(',') }, 'dana');
  assert.equal(postsIn(pid), n + 1, 'CONTROL: answering a different set is a different post: ' + JSON.stringify(other.json));
});

test('#9422 the live route refuses more than 20 ids; nothing is posted', async () => {
  const pid = newRoom('Multicite 9422 i');
  const ids = await asks(pid, 21);
  const before = postsIn(pid);
  const r = await post({ project: pid, text: 'all of them', from_pane: '', in_reply_to: ids.join(',') }, 'dana');
  assert.equal(r.json.delivery && r.json.delivery.state, 'could_not', JSON.stringify(r.json));
  assert.match(r.json.delivery.because, /up to 20 posts at once/);
  assert.equal(postsIn(pid), before);
  const ok = await post({ project: pid, text: 'twenty of them', from_pane: '', in_reply_to: ids.slice(0, 20).join(',') }, 'dana');
  assert.match(String(ok.json.delivery && ok.json.delivery.id), /^m\d+$/, 'CONTROL: 20 posts: ' + JSON.stringify(ok.json));
});

test('#9422 the outbox drain posts a kept list: another room\'s id is left out, and more than the limit is cut, never refused', async () => {
  const { drainOutboxNow } = require('./server');
  const outbox = require('./engine/outbox');
  const pid = newRoom('Multicite 9422 j');
  const other = newRoom('Multicite 9422 k');
  const ids = await asks(pid, 22);
  const [elsewhere] = await asks(other, 1);
  const n = postsIn(pid);
  assert.equal(outbox.keep({ verb: 'post', body: { project: pid, text: 'kept, answering a pile', from_pane: '', in_reply_to: [ids[0], elsewhere, ...ids.slice(1)].join(',') }, from: 'dana' }).ok, true);
  drainOutboxNow();
  for (let i = 0; i < 50 && postsIn(pid) === n; i++) await new Promise((r) => setTimeout(r, 100));
  assert.equal(postsIn(pid), n + 1, 'the kept post was not posted');
  const row = messages.readLog().filter((r) => r && r.kind === 'post' && r.project === pid).pop();
  // kosmos#11533: its time is this delivery, so its row says it was kept; a post made live does not.
  assert.equal(row.fromOutbox, true);
  assert.equal('fromOutbox' in rowOf(ids[0]), false);
  assert.equal(row.replyTo, ids[0]);
  assert.ok(!row.alsoAnswers.includes(elsewhere), 'another room\'s post was recorded as answered');
  assert.equal(row.alsoAnswers.length, 18, 'the limit after another room\'s id took one of the 19 places: ' + JSON.stringify(row.alsoAnswers));
  assert.ok(row.alsoAnswers.every((x) => ids.includes(x)));
});

test('#9422 the outbox drain keeps the ids of a kept list with one bad piece, rather than citing nothing', async () => {
  const { drainOutboxNow } = require('./server');
  const outbox = require('./engine/outbox');
  const pid = newRoom('Multicite 9422 m');
  const [a, b] = await asks(pid, 2);
  const n = postsIn(pid);
  assert.equal(outbox.keep({ verb: 'post', body: { project: pid, text: 'kept, with a typo', from_pane: '', in_reply_to: a + ',banana,' + b }, from: 'dana' }).ok, true);
  drainOutboxNow();
  for (let i = 0; i < 50 && postsIn(pid) === n; i++) await new Promise((r) => setTimeout(r, 100));
  const row = messages.readLog().filter((r) => r && r.kind === 'post' && r.project === pid).pop();
  assert.deepEqual(messages.answeredIds(row), [a, b], JSON.stringify(row));
});

test('#9422 one id with a stray comma ("m12 ,", "m12,,") is one citation, not a refused list', async () => {
  const pid = newRoom('Multicite 9422 n');
  const [a] = await asks(pid, 1);
  for (const v of [a + ' ,', a + ',,']) {
    const r = await post({ project: pid, text: 'answer ' + v, from_pane: '', in_reply_to: v }, 'dana');
    const id = r.json.delivery && r.json.delivery.id;
    assert.match(String(id), /^m\d+$/, JSON.stringify(v) + ' was refused: ' + JSON.stringify(r.json));
    assert.equal(rowOf(id).replyTo, a);
  }
});

test('#9422 the outbox drain: a first id that is no post here does not take the others with it', async () => {
  const { drainOutboxNow } = require('./server');
  const outbox = require('./engine/outbox');
  const pid = newRoom('Multicite 9422 o');
  const [a, b] = await asks(pid, 2);
  const n = postsIn(pid);
  assert.equal(outbox.keep({ verb: 'post', body: { project: pid, text: 'kept, first id lost', from_pane: '', in_reply_to: 'm999999,' + a + ',' + b }, from: 'dana' }).ok, true);
  drainOutboxNow();
  for (let i = 0; i < 50 && postsIn(pid) === n; i++) await new Promise((r) => setTimeout(r, 100));
  const row = messages.readLog().filter((r) => r && r.kind === 'post' && r.project === pid).pop();
  assert.deepEqual(messages.answeredIds(row), [a, b], JSON.stringify(row));
});

test('#9422 the outbox drain: a first id of ANOTHER room is still a misroute, never re-led into this room', async () => {
  const { drainOutboxNow } = require('./server');
  const outbox = require('./engine/outbox');
  const pid = newRoom('Multicite 9422 p');
  const other = newRoom('Multicite 9422 q');
  const [here] = await asks(pid, 1);
  const [there] = await asks(other, 1);
  const n = postsIn(pid);
  assert.equal(outbox.keep({ verb: 'post', body: { project: pid, text: 'kept, meant for the other room', from_pane: '', in_reply_to: there + ',' + here }, from: 'dana' }).ok, true);
  drainOutboxNow();
  await new Promise((r) => setTimeout(r, 1500));
  assert.equal(postsIn(pid), n, 'an answer to another room\'s post was posted into this one');
});
