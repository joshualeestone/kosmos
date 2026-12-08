'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#4273)

/**
 * kosmos#10453, through the real room path (messages._sendPostWithDelivery with a stub typer): an agent has an open
 * "needs you" question it reported, and the person posts in a project room.
 *   - a reply to the agent's own post: nothing is added, as before;
 *   - a NEW post in the question's room: the agent's typed line asks whether the post answers it, the other member's
 *     does not, once per question, and the question is never cleared by Kosmos;
 *   - a post in ANOTHER room: nothing is asked.
 *
 * ⚠️ SANDBOX BEFORE ANY ENGINE REQUIRE.
 *
 *   node --test engine/messages.roomquestion-10453.test.js
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-mrq-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'Projects');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');

const test = require('node:test');
const assert = require('node:assert/strict');
const chat = require('./chat');
const messages = require('./messages');
const projects = require('./projects');
const selfreport = require('./selfreport');
const fleet = require('../test-support/fleet');

let seq = 0;
/* A fresh pair of agents per test: the once-per-question mark is kept per agent in memory, so no test reads another's. */
function world() {
  const n = ++seq;
  const asker = 'asker' + n; const other = 'other' + n;
  const room = projects.create({ name: 'Question Room ' + n, agents: [asker, other] });
  const elsewhere = projects.create({ name: 'Other Room ' + n, agents: [asker, other] });
  return { asker, other, members: [asker, other], room: room.id, elsewhere: elsewhere.id };
}
function ask(name, fields) {
  const kept = selfreport.record(name, { state: 'needs_you', because: 'Ship on Friday or wait for legal?', by: 'agent', ...fields });
  assert.equal(kept.recorded, true, 'premise: the question was recorded: ' + JSON.stringify(kept));
  const r = selfreport.read(name);
  assert.equal(r.state, 'needs_you');
  assert.ok(r.askedAt, 'premise: the question has a start');
  return r;
}
function recorder(state) {
  const typed = [];
  const fn = (name, line, roster, _x, trailer) => { typed.push({ name, line, trailer: trailer || '' }); return { state: state || chat.DELIVERY.PLACED, because: null }; };
  return { typed, fn };
}
async function withBoard(w, fn) {
  const board = fleet.install([fleet.agent(w.asker, { state: 'needs_you' }), fleet.agent(w.other, { state: 'idle' })]);
  try { return await fn(board); } finally { board.restore(); }
}
const post = (board, w, input, r) => messages._sendPostWithDelivery({ operator: true, ...input }, board.agents, w.members, r.fn, true);
const ASKS = /\[kosmos\] your question to this person is still open on the board: "Ship on Friday or wait for legal\?"\. If this post answers it, act on the answer and run: kosmos report clear\. If it does not, leave it open: nothing more is needed\./;
const trailerOf = (r, name) => (r.typed.find((x) => x.name === name) || { trailer: null }).trailer;

test('a NEW post by the person in the question\'s room asks the agent whether it answers the question, and nobody else', async () => {
  const w = world();
  await withBoard(w, async (board) => {
    const before = ask(w.asker, { project: w.room });
    const r = recorder();
    const out = await post(board, w, { project: w.room, text: 'Friday is fine, go.' }, r);
    assert.notEqual(out.state, chat.DELIVERY.COULD_NOT, JSON.stringify(out));
    assert.match(trailerOf(r, w.asker), ASKS);
    assert.equal(trailerOf(r, w.other), '', 'a member with no open question was asked about one');
    // Kosmos asked; it did not clear.
    const after = selfreport.read(w.asker);
    assert.equal(after.state, 'needs_you', 'Kosmos cleared the question by itself');
    assert.equal(after.askedAt, before.askedAt);
  });
});

test('ONCE per question: the person\'s next post in the room asks nothing more; a new question is asked about again', async () => {
  const w = world();
  await withBoard(w, async (board) => {
    ask(w.asker, { project: w.room });
    const first = recorder();
    await post(board, w, { project: w.room, text: 'thinking about it' }, first);
    assert.match(trailerOf(first, w.asker), ASKS, 'premise: the first post asked');
    const second = recorder();
    await post(board, w, { project: w.room, text: 'still thinking' }, second);
    assert.equal(trailerOf(second, w.asker), '', 'a busy room asks at every post');
    // The agent clears it and asks something new: that is another question.
    assert.equal(selfreport.record(w.asker, { state: 'working', by: 'agent' }).recorded, true);
    await new Promise((res) => setTimeout(res, 5));
    const fresh = selfreport.record(w.asker, { state: 'needs_you', because: 'Which logo?', by: 'agent', project: w.room });
    assert.equal(fresh.recorded, true);
    assert.equal(selfreport.read(w.asker).because, 'Which logo?', 'premise: the new question is the one on file');
    const third = recorder();
    await post(board, w, { project: w.room, text: 'the blue one' }, third);
    assert.match(trailerOf(third, w.asker), /still open on the board: "Which logo\?"/, 'a new question was not asked about');
  });
});

test('a post in ANOTHER room asks nothing, and leaves the question to be asked about in its own room', async () => {
  const w = world();
  await withBoard(w, async (board) => {
    ask(w.asker, { project: w.room });
    const away = recorder();
    await post(board, w, { project: w.elsewhere, text: 'Friday is fine, go.' }, away);
    assert.ok(away.typed.some((x) => x.name === w.asker), 'premise: the post was typed to the agent there');
    assert.equal(trailerOf(away, w.asker), '', 'a post in another room asked about a question that names this one');
    // CONTROL: the same words in the question's own room do ask, so the room is what decided (and the other room's
    // post did not spend the once-per-question mark).
    const here = recorder();
    await post(board, w, { project: w.room, text: 'Friday is fine, go.' }, here);
    assert.match(trailerOf(here, w.asker), ASKS);
  });
});

test('a reply to the agent\'s own post is the person answering it directly: nothing is added, as before', async () => {
  const w = world();
  await withBoard(w, async (board) => {
    ask(w.asker, { project: w.room });
    const sender = { ok: true, card: board.agents.find((c) => c.sessionName === w.asker) };
    assert.ok(sender.card, 'premise: the asker is on the board');
    const asked = await messages._sendPostWithDelivery({ sender, project: w.room, text: '@all Ship on Friday or wait for legal?' }, board.agents, w.members, recorder().fn, true);
    assert.match(String(asked.id), /^m\d+$/, 'premise: the agent\'s post has an id: ' + JSON.stringify(asked));
    const r = recorder();
    await post(board, w, { project: w.room, text: 'Friday.', replyTo: asked.id }, r);
    assert.ok(r.typed.some((x) => x.name === w.asker), 'premise: the reply was typed to the agent');
    assert.doesNotMatch(trailerOf(r, w.asker), /still open on the board/, 'a direct reply was asked about');
    // CONTROL: a reply to ANOTHER member's post is a new post as far as this agent's question goes.
    const otherSender = { ok: true, card: board.agents.find((c) => c.sessionName === w.other) };
    const theirs = await messages._sendPostWithDelivery({ sender: otherSender, project: w.room, text: '@all lunch plans' }, board.agents, w.members, recorder().fn, true);
    const r2 = recorder();
    await post(board, w, { project: w.room, text: 'noon. Also Friday is fine.', replyTo: theirs.id }, r2);
    assert.match(trailerOf(r2, w.asker), ASKS);
  });
});

test('a question that names no room is asked about wherever the person posts; one that did not reach the agent is asked again', async () => {
  const w = world();
  await withBoard(w, async (board) => {
    ask(w.asker, {});
    assert.equal(selfreport.read(w.asker).project, null, 'premise: the question names no project');
    // The post reaches the room (the other member is typed it) but not the asker: the mark is not spent.
    const missed = recorder();
    const placed = missed.fn;
    missed.fn = (name, ...rest) => { const out = placed(name, ...rest); return name === w.asker ? { state: chat.DELIVERY.COULD_NOT, because: 'its session is not answering' } : out; };
    const first = await post(board, w, { project: w.elsewhere, text: 'Friday is fine.' }, missed);
    assert.match(String(first.id), /^m\d+$/, 'premise: the post was recorded, so the marking step ran: ' + JSON.stringify(first));
    assert.equal(first.outcomes[w.asker], chat.DELIVERY.COULD_NOT, 'premise: the asker was not reached: ' + JSON.stringify(first.outcomes));
    assert.equal(first.outcomes[w.other], chat.DELIVERY.PLACED, 'premise: the other member was');
    assert.match(trailerOf(missed, w.asker), ASKS, 'premise: the note was on the line that failed to type');
    const again = recorder();
    await post(board, w, { project: w.elsewhere, text: 'Friday is fine, did you see?' }, again);
    assert.match(trailerOf(again, w.asker), ASKS, 'a note that never reached the agent counted as asked');
  });
});

test('only a project the report NAMED, and that the agent is on, counts as another room', async () => {
  // Carried, not named: the agent said it was working on the room, then asked a question naming nothing.
  const w = world();
  await withBoard(w, async (board) => {
    assert.equal(selfreport.record(w.asker, { state: 'working', by: 'agent', project: w.room }).recorded, true);
    ask(w.asker, {});
    const rep = selfreport.read(w.asker);
    assert.equal(rep.project, w.room, 'premise: the earlier report\'s project is carried onto the question');
    assert.equal(rep.projectInferred, true, 'premise: and marked as carried, not named');
    const r = recorder();
    await post(board, w, { project: w.elsewhere, text: 'Friday is fine.' }, r);
    assert.match(trailerOf(r, w.asker), ASKS, 'a project carried from an earlier report silenced the ask in another room');
  });
  // Named, but not a project the agent is on: a project's NAME where the id belongs, and a project that does not exist.
  for (const said of ['Question Room', 'no-such-project']) {
    const w2 = world();
    await withBoard(w2, async (board) => {
      ask(w2.asker, { project: said });
      assert.equal(selfreport.read(w2.asker).project, said, 'premise: the report keeps the agent\'s own words');
      const r = recorder();
      await post(board, w2, { project: w2.room, text: 'Friday is fine.' }, r);
      assert.match(trailerOf(r, w2.asker), ASKS, 'a named project that is no room of the agent\'s (' + said + ') silenced the ask everywhere');
    });
  }
  // Named, and the agent is on it, but it was archived since: no room is left to ask in, so this one asks.
  const w4 = world();
  await withBoard(w4, async (board) => {
    ask(w4.asker, { project: w4.elsewhere });
    const live = recorder();
    await post(board, w4, { project: w4.room, text: 'Friday is fine.' }, live);
    assert.equal(trailerOf(live, w4.asker), '', 'premise: while the named project is live, another room asks nothing');
    const all = projects.readAll();
    const rec = all.find((p) => p.id === w4.elsewhere);
    assert.ok(rec, 'premise: the named project is on file');
    rec.archived = true; rec.archivedAt = new Date().toISOString();
    projects.writeAll(all);
    assert.equal(projects.readAll().find((p) => p.id === w4.elsewhere).archived, true, 'premise: it reads back archived');
    const after = recorder();
    await post(board, w4, { project: w4.room, text: 'Friday is fine.' }, after);
    assert.match(trailerOf(after, w4.asker), ASKS, 'a question that named a project archived since is never asked about anywhere');
  });
  // CONTROL: a project the agent IS on, named, still gates (the another-room arm above), and one it is NOT on does not.
  const w3 = world();
  const notMine = projects.create({ name: 'Somebody Else ' + seq, agents: [w3.other] });
  await withBoard(w3, async (board) => {
    ask(w3.asker, { project: notMine.id });
    const r = recorder();
    await post(board, w3, { project: w3.room, text: 'Friday is fine.' }, r);
    assert.match(trailerOf(r, w3.asker), ASKS, 'a project the agent is not on silenced the ask');
  });
});

test('the question\'s words are cut to the first 80 characters, and it is asked again after six hours', () => {
  const real = selfreport.read;
  const long = 'A'.repeat(79) + 'BCDEFG and a great deal more that the room does not need to read again';
  const at = '2026-12-07T10:00:00.000Z';
  selfreport.read = () => ({ found: true, state: 'needs_you', because: long, askedAt: at, project: null, by: 'agent' });
  try {
    const name = 'renote' + (++seq);
    const t0 = Date.parse('2026-12-07T12:00:00.000Z');
    const first = messages._standingQuestionAsks({ projectId: 'p1', to: [name], nowMs: t0 });
    assert.ok(first[name], 'premise: asked the first time');
    assert.ok(first[name].note.includes('"' + 'A'.repeat(79) + 'B\u2026"'), 'the words were not cut at 80 characters: ' + first[name].note);
    assert.ok(!first[name].note.includes('BC'), 'more than 80 characters of the question were typed');
    chat.markDmQuestionTold(name, at, t0);
    assert.deepEqual(messages._standingQuestionAsks({ projectId: 'p1', to: [name], nowMs: t0 + 5 * 60 * 60 * 1000 }), {}, 'asked again inside six hours');
    assert.ok(messages._standingQuestionAsks({ projectId: 'p1', to: [name], nowMs: t0 + 6 * 60 * 60 * 1000 + 1 })[name], 'never asked again, however long the question stays open');
  } finally { selfreport.read = real; }
});

test('what is never asked about: an agent\'s own post, a permission wait a hook filed, a question with no words, one already asked in the direct conversation', async () => {
  const w = world();
  await withBoard(w, async (board) => {
    ask(w.asker, { project: w.room });
    // An agent's post (not the person's) asks nothing.
    const otherSender = { ok: true, card: board.agents.find((c) => c.sessionName === w.other) };
    const r = recorder();
    await messages._sendPostWithDelivery({ sender: otherSender, project: w.room, text: '@all Friday is fine.' }, board.agents, w.members, r.fn, true);
    assert.doesNotMatch(String(trailerOf(r, w.asker)), /still open on the board/, 'a colleague\'s post was treated as the person\'s');
    // Already asked in the direct conversation (the shared mark): the room does not ask again.
    chat.markDmQuestionTold(w.asker, selfreport.read(w.asker).askedAt);
    const r2 = recorder();
    await post(board, w, { project: w.room, text: 'Friday is fine.' }, r2);
    assert.equal(trailerOf(r2, w.asker), '', 'asked in the room after being asked in the direct conversation');
  });
  // The function itself, for the reports the room path cannot easily file.
  const pick = (rep, extra) => {
    const real = selfreport.read;
    selfreport.read = () => rep;
    try { return messages._standingQuestionAsks({ projectId: 'p1', to: ['zed'], answered: null, ...extra }); } finally { selfreport.read = real; }
  };
  const base = { found: true, state: 'needs_you', because: 'Which one?', askedAt: '2026-12-07T10:00:00.000Z', project: 'p1', by: 'agent' };
  assert.ok(pick(base).zed, 'CONTROL: the plain case is asked about');
  assert.deepEqual(pick({ ...base, state: 'blocked' }), {}, 'a block is not a question to the person');
  assert.deepEqual(pick({ ...base, askedAt: null }), {}, 'a question whose start is not known cannot be asked once');
  assert.deepEqual(pick({ ...base, because: '' }), {}, 'a question with no words');
  assert.deepEqual(pick({ ...base, found: false }), {}, 'no report');
  const theirs = projects.create({ name: 'Zed Room ' + (++seq), agents: ['zed'] });
  assert.deepEqual(pick({ ...base, project: theirs.id }), {}, 'another project\'s question, named, that the member is on');
  assert.ok(pick({ ...base, project: theirs.id, projectInferred: true }).zed, 'the same project, only carried, is not another room');
  assert.deepEqual(pick({ ...base, by: 'auto' }), {}, 'a permission wait a hook filed is answered on the screen, not here');
  assert.match(pick({ ...base, held: true }).zed.note, /you held a question until this person was back, and they just posted in this room/);
  const real = selfreport.read;
  selfreport.read = () => { throw new Error('unreadable'); };
  try { assert.deepEqual(messages._standingQuestionAsks({ projectId: 'p1', to: ['zed'] }), {}, 'an unreadable report asks nothing and does not throw'); } finally { selfreport.read = real; }
});

test('the words carry no em dash and no control character', () => {
  const note = chat.dmStandingQuestionNote('Ship on Friday\nor wait?', { room: true }) + chat.dmStandingQuestionNote('x', { room: true, held: true });
  assert.doesNotMatch(note, new RegExp(String.fromCharCode(0x2014)));
  assert.doesNotMatch(note, /[\u0000-\u001f\u007f]/);
});
