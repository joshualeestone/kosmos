'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/* kosmos#11059: in `kosmos feedback day`, the person's room posts that name this agent, and its answers in that room,
   count as its conversation with the person (engine/feedbackday.js roomTalk), beside the direct conversation, which then
   says it is only the direct one. Counts only: no text and no other name. Readers are injected: no live store is read. */

const test = require('node:test');
const assert = require('node:assert/strict');
const day = require('./feedbackday');

const DATE = '2026-11-03';
const at = (h, m, d = 3) => new Date(2026, 10, d, h, m).toISOString();
const quiet = { readNotesFile: () => '', readThread: () => [], listTaskFiles: () => [], readTask: () => [], isGuide: () => false,
  replyChannel: () => null, readCommunity: () => [] };
const run = (rows, o) => day.digest({ name: 'Dana', date: DATE, ...quiet, readLog: () => ({ ok: true, rows }), ...(o || {}) });
// The person's post (operator), as messages.js records one that @-names an agent: `mentioned` alone (a person's post
// never carries `addressed`, messages.js keeps its @-names only).
const ask = (id, h, m, project, extra) => ({ kind: 'post', id, project, from: 'Owner', operator: true, to: ['Dana'], text: 'SECRET-ASK-' + id, at: at(h, m), ...extra });
const said = (id, h, m, project, extra) => ({ kind: 'post', id, project, from: 'Dana', to: [], text: 'SECRET-ANSWER-' + id, at: at(h, m), ...extra });

const DIRECT_NONE = 'Your direct conversation with your person in Kosmos: nothing today.';
const PLAIN_NONE = 'Your conversation with your person in Kosmos: nothing today.';

test('kosmos#11059: the card\'s case: named twice in a room and answered there reads as a conversation with the person', () => {
  const rows = [ask('m1', 9, 0, 'fleet', { mentioned: ['Dana'] }), said('m2', 9, 5, 'fleet', { replyTo: 'm1' }),
    ask('m3', 14, 0, 'fleet', { mentioned: ['Dana'] }), said('m4', 14, 3, 'fleet')];
  const out = run(rows);
  const text = out.join('\n');
  assert.ok(out.includes(DIRECT_NONE), text);
  assert.ok(out.includes('  In rooms today, your person named you in 2 posts (fleet 2), and you answered 2 of them there. That is a conversation with your person too.'), text);
  assert.ok(!out.includes(PLAIN_NONE), 'the line still reads as no conversation at all');
  for (const s of ['SECRET-ASK', 'SECRET-ANSWER', 'Owner']) assert.ok(!text.includes(s), s + ' reached the digest');
  // CONTROL: the person's own posts still never count as this agent's room posts.
  assert.ok(out.includes('  Room posts: 2 (fleet 2)'), text);
});

test('kosmos#11059: CONTROL: a person\'s room post that does not name the agent is not counted', () => {
  // review 1: "Dana: ..." with no @ is not a name on the board's rule (a plain word never addresses), so no `mentioned`.
  for (const extra of [{}, { mentioned: ['Eli'] }, { text: 'Dana: can you look at this?' }]) {
    const out = run([ask('m1', 9, 0, 'fleet', { to: ['Dana', 'Eli'], ...extra }), said('m2', 9, 5, 'fleet')]);
    assert.ok(out.includes(PLAIN_NONE), JSON.stringify(extra) + '\n' + out.join('\n'));
    assert.ok(!out.some((l) => l.startsWith('  In rooms')), JSON.stringify(extra));
  }
  // Nor an agent's post naming it (that is a room post from another agent, counted elsewhere), nor another day's.
  const other = run([{ ...ask('m1', 9, 0, 'fleet', { mentioned: ['Dana'] }), operator: undefined, from: 'Eli' }]);
  assert.ok(other.includes(PLAIN_NONE), other.join('\n'));
  const before = run([{ ...ask('m1', 9, 0, 'fleet', { mentioned: ['Dana'] }), at: at(23, 0, 2) }]);
  assert.ok(before.includes(PLAIN_NONE), before.join('\n'));
});

test('kosmos#11059: an answer is counted once, in the same room, after the post and before the next one', () => {
  const out = (rows) => run(rows).find((l) => l.startsWith('  In rooms')) || '';
  // Not answered: nothing after it, an earlier post, a post in another room.
  assert.match(out([said('m0', 8, 0, 'fleet'), ask('m1', 9, 0, 'fleet', { mentioned: ['Dana'] }), said('m2', 9, 5, 'garden')]), /named you in 1 post \(fleet 1\), and you did not answer it there/);
  // One post answers one: two asks before a single answer are one answered.
  assert.match(out([ask('m1', 9, 0, 'fleet', { mentioned: ['Dana'] }), ask('m3', 9, 1, 'fleet', { mentioned: ['Dana'] }), said('m2', 9, 5, 'fleet')]), /named you in 2 posts \(fleet 2\), and you answered 1 of them there/);
  // A reply that says which post it answers counts for that one, even after a later ask.
  assert.match(out([ask('m1', 9, 0, 'fleet', { mentioned: ['Dana'] }), ask('m3', 9, 1, 'fleet', { mentioned: ['Dana'] }),
    said('m2', 9, 5, 'fleet', { replyTo: 'm1' }), said('m4', 9, 6, 'fleet')]), /named you in 2 posts \(fleet 2\), and you answered 2 of them there/);
  // review 1: one reply that says it answers both (kosmos#9422 alsoAnswers) answers both.
  assert.match(out([ask('m1', 9, 0, 'fleet', { mentioned: ['Dana'] }), ask('m3', 9, 1, 'fleet', { mentioned: ['Dana'] }),
    said('m2', 9, 5, 'fleet', { replyTo: 'm1', alsoAnswers: ['m3'] })]), /named you in 2 posts \(fleet 2\), and you answered 2 of them there/);
  // One post: "it", never "0 of them".
  assert.match(out([ask('m1', 9, 0, 'fleet', { mentioned: ['Dana'] })]), /named you in 1 post \(fleet 1\), and you did not answer it there\./);
  assert.match(out([ask('m1', 9, 0, 'fleet', { mentioned: ['Dana'] }), said('m2', 9, 1, 'fleet')]), /named you in 1 post \(fleet 1\), and you answered it there\./);
  // Rooms are counted by room; a duplicated row is one post.
  const a = ask('m1', 9, 0, 'fleet', { mentioned: ['Dana'] });
  assert.match(out([a, a, ask('m5', 10, 0, 'garden', { mentioned: ['Dana'] }), said('m6', 10, 1, 'garden')]), /named you in 2 posts \(fleet 1, garden 1\), and you answered 1 of them there/);
});

test('kosmos#11059: beside a direct conversation, the direct count says it is only the direct one', () => {
  const thread = () => [{ role: 'user', text: 'hello', at: at(8, 0) }];
  const withThread = run([ask('m1', 9, 0, 'fleet', { mentioned: ['Dana'] })], { readThread: thread });
  const line = withThread.find((l) => l.startsWith('Your direct conversation') || l.startsWith('Your conversation'));
  assert.ok(line && line.startsWith('Your direct conversation with your person in Kosmos today: '), withThread.join('\n'));
  const alone = run([], { readThread: thread });
  const plain = alone.find((l) => l.startsWith('Your direct conversation') || l.startsWith('Your conversation'));
  assert.ok(plain && plain.startsWith('Your conversation with your person in Kosmos today: '), 'CONTROL: ' + alone.join('\n'));
});

test('kosmos#11059: a day the person named it in a room is not "nothing here today", and is a day to ask about', () => {
  const rows = [ask('m1', 9, 0, 'fleet', { mentioned: ['Dana'] })];
  assert.ok(!run(rows).some((l) => l.startsWith('Nothing here today')), run(rows).join('\n'));
  assert.ok(run([]).some((l) => l.startsWith('Nothing here today')), 'CONTROL: an empty day still says so');
  const o = { names: ['Dana'], date: DATE, ...quiet };
  assert.equal(day.hadDay({ ...o, readLog: () => ({ ok: true, rows }) }), true);
  assert.equal(day.hadDay({ ...o, readLog: () => ({ ok: true, rows: [] }) }), false, 'CONTROL: an empty day');
  assert.equal(day.hadDay({ ...o, readLog: () => ({ ok: true, rows: [ask('m1', 9, 0, 'fleet', { mentioned: ['Eli'] })] }) }), false, 'CONTROL: a post naming another agent');
});

test('kosmos#11059: a log that cannot be read adds no room line and still says the rooms could not be read', () => {
  const out = day.digest({ name: 'Dana', date: DATE, ...quiet, readLog: () => { throw new Error('gone'); } });
  assert.ok(out.includes(PLAIN_NONE), out.join('\n'));
  assert.ok(out.includes('Rooms and other agents today: Kosmos could not read them on this computer.'), out.join('\n'));
  assert.equal(day.roomTalk({ ok: false }, ['Dana'], DATE), null);
  // review 1: the exported reader works without a dateKey (it defaults to the board's own).
  assert.deepEqual(day.roomTalk({ ok: true, rows: [ask('m1', 9, 0, 'fleet', { mentioned: ['Dana'] })] }, ['Dana'], DATE), { named: [{ project: 'fleet', count: 1 }], answered: 0 });
});

test('kosmos#11059 review 1: the room line shows even when the direct conversation cannot be read', () => {
  const rows = [ask('m1', 9, 0, 'fleet', { mentioned: ['Dana'] })];
  const bad = Object.assign(new Error('bad'), { code: 'BAD_THREAD' });
  for (const readThread of [() => { throw bad; }, () => { throw new Error('gone'); }]) {
    const out = run(rows, { readThread });
    assert.ok(out.some((l) => l.startsWith('  In rooms today, your person named you in 1 post')), out.join('\n'));
  }
  // CONTROL: the setup guide shows nothing of its conversation, room line included.
  const guide = run(rows, { isGuide: () => true });
  assert.ok(!guide.some((l) => l.startsWith('  In rooms')), guide.join('\n'));
});
