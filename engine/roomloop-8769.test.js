'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#8769 item 3: a room whose agent wake-ups are paused says so to the agent READING it, before it posts, not only
 * in the answer to a post already sent (#8535). roomloop.readerNote gives the line; it only reads, so a read never starts,
 * ends or moves a pause.
 *
 *   node --test engine/roomloop-8769.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const roomloop = require('./roomloop');

const HOUR = roomloop.LOOP_WINDOW_MS;

test.beforeEach(() => { roomloop.resetForTests(); roomloop.setCapForTests(3); });
test.after(() => roomloop.resetForTests());

test('nothing is said while a broad post would wake as usual (CONTROL), nor below the cap', () => {
  const now = 1_000_000_000_000;
  assert.equal(roomloop.readerNote('p', now), '');
  roomloop.noteWake('p', now - 10); roomloop.noteWake('p', now - 5);
  assert.equal(roomloop.readerNote('p', now), '', 'two wakes under a cap of three read as paused');
});

test('a count at the cap is said before any post starts the pause, and the read does not start it', () => {
  const now = 1_000_000_000_000;
  for (const d of [30, 20, 10]) roomloop.noteWake('p', now - d);
  const seen = [];
  const note = roomloop.readerNote('p', now, (ms) => { seen.push(ms); return 'T' + seen.length; });
  assert.match(note, /^\[kosmos\] Agents waking each other is at its limit in this room /);
  // Review 2: the next post is paused ITSELF (it is the one that starts the pause), and only until the count drops: the
  // oldest of the three wakes (now - 30) ages out at now - 30 + an hour.
  assert.deepEqual(seen, [now - 30 + HOUR], 'not the moment the count drops below the cap');
  assert.match(note, /An agent post made before about T1 starts a pause of an hour and is under it/);
  assert.doesNotMatch(note, /is paused itself/, 'a one-member post still gets through, so it is not paused itself');
  assert.match(note, /a post that asks more than one member wakes no one/);
  assert.match(note, /exactly one member may still get through \(10 in the pause, at most 3/);
  assert.doesNotMatch(note, /After that/, 'reads as "after my own next post"');
  assert.match(note, /Your person's post here starts the count over\.$/, 'at the cap there is no pause to end');
  // Above the cap, the moment is when enough have aged out to leave the count below it.
  roomloop.noteWake('p', now - 1);
  const seen2 = [];
  roomloop.readerNote('p', now, (ms) => { seen2.push(ms); return 'x'; });
  assert.deepEqual(seen2, [now - 20 + HOUR], 'four wakes over a cap of three drop below it when the second oldest ages out');
  assert.equal(roomloop.freesAt('p', now + 5), now + 5, 'the read started the pause (freesAt moved off "no pause")');
  // The next agent post starts it, at its own time, not the read's.
  assert.equal(roomloop.paused('p', now + 60_000), true);
  assert.equal(roomloop.freesAt('p', now + 60_000), now + 60_000 + HOUR);
});

test('during a pause: said with what is left of the one-member allowance; used up says so; a pause that ran out is not said and not ended by the read', () => {
  const now = 1_000_000_000_000;
  for (const d of [30, 20, 10]) roomloop.noteWake('p', now - d);
  assert.equal(roomloop.paused('p', now), true);
  roomloop.pairTake('p', 'ann', 'bo');
  assert.match(roomloop.readerNote('p', now + 1000), /9 more in this pause, at most 3 to the same member from you/);
  for (let i = 0; i < 9; i++) roomloop.pairTake('p', 'ann', 'x' + i);
  const spent = roomloop.readerNote('p', now + 2000);
  assert.match(spent, /posts to exactly one member that may get through during this pause are used up/);
  assert.doesNotMatch(spent, /more in this pause/);
  // Past the window: nothing said, and the read leaves the record for paused() to clear (it changes nothing).
  assert.equal(roomloop.readerNote('p', now + HOUR + 1), '');
  assert.notEqual(roomloop.freesAt('p', now + HOUR + 1), now + HOUR + 1, 'the read cleared the expired record (it must leave that to paused())');
});

test('a person\'s post ends it, and the line goes with it', () => {
  const now = 1_000_000_000_000;
  for (const d of [30, 20, 10]) roomloop.noteWake('p', now - d);
  roomloop.paused('p', now);
  assert.notEqual(roomloop.readerNote('p', now + 1), '');
  roomloop.clear('p');
  assert.equal(roomloop.readerNote('p', now + 2), '');
});

test('per project: a paused room says nothing about another', () => {
  const now = 1_000_000_000_000;
  for (const d of [30, 20, 10]) roomloop.noteWake('a', now - d);
  roomloop.paused('a', now);
  assert.notEqual(roomloop.readerNote('a', now + 1), '');
  assert.equal(roomloop.readerNote('b', now + 1), '');
});

test('review 1: during a pause it says "paused", and the time is written by the caller\'s clock when given', () => {
  const now = 1_000_000_000_000;
  for (const d of [30, 20, 10]) roomloop.noteWake('p', now - d);
  roomloop.paused('p', now);
  const seen = [];
  const note = roomloop.readerNote('p', now + 1, (ms) => { seen.push(ms); return '17:42'; });
  assert.deepEqual(seen, [now + HOUR], 'the clock was not given the pause\'s end');
  assert.match(note, /^\[kosmos\] Agents waking each other is paused in this room until about 17:42 /);
  assert.match(note, /A post that asks more than one member will wake no one\./);
  assert.doesNotMatch(note, /@all/, '@all can get through in a room of two');
  // A clock that throws or answers nothing falls back to the board's own time, never an empty time.
  assert.match(roomloop.readerNote('p', now + 1, () => { throw new Error('x'); }), /until about \S/);
  assert.match(note, /Your person's post here ends the pause\.$/);
  // Review 3: a clock answering something that is not a string falls back too, never "undefined" or "null".
  for (const odd of [undefined, null, 1742]) {
    const n = roomloop.readerNote('p', now + 1, () => odd);
    assert.doesNotMatch(n, /until about (undefined|null|1742) /, String(odd));
  }
});

test('review 4: a cap of 0 with no wake says nothing (never "Invalid Date"); wakes out of order still name the right moment', () => {
  const now = 1_000_000_000_000;
  roomloop.setCapForTests(0);
  assert.equal(roomloop.readerNote('p', now), '');
  roomloop.setCapForTests(2);
  // A wall clock stepped back: the later wake is recorded first.
  roomloop.noteWake('q', now - 10); roomloop.noteWake('q', now - 40); roomloop.noteWake('q', now - 20);
  const seen = [];
  roomloop.readerNote('q', now, (ms) => { seen.push(ms); return 'x'; });
  assert.deepEqual(seen, [now - 20 + HOUR], 'three wakes over a cap of two drop below it when the two oldest (-40, -20) have aged out');
});

test('review 5: in a room of two, a reader that has used its wakes of the other member is not told to address one member (CONTROL: the other reader is)', () => {
  const now = 1_000_000_000_000;
  for (const d of [30, 20, 10]) roomloop.noteWake('p', now - d);
  roomloop.paused('p', now);
  for (let i = 0; i < roomloop.PAIR_CAP; i++) roomloop.pairTake('p', 'ann', 'bo');
  const ann = roomloop.readerNote('p', now + 1, null, { from: 'ann', members: ['ann', 'bo'] });
  assert.match(ann, /You have used your posts to one member for every member here during this pause \(3 to each\)/);
  assert.doesNotMatch(ann, /may still get through/, 'told to address one member it can no longer wake');
  const bo = roomloop.readerNote('p', now + 1, null, { from: 'bo', members: ['ann', 'bo'] });
  assert.match(bo, /A post to exactly one member may still get through: 7 more in this pause/, 'CONTROL: bo has spent nothing on ann');
  // A room of three: ann can still wake cy, so the way through stays offered.
  const three = roomloop.readerNote('p', now + 1, null, { from: 'ann', members: ['ann', 'bo', 'cy'] });
  assert.match(three, /may still get through/);
  // Reader unknown: the project's count alone, as before.
  assert.match(roomloop.readerNote('p', now + 1), /may still get through: 7 more/);
});

test('review 5: held AND paused, the one-member way through is not offered (the hold refuses it), in both forms', () => {
  const now = 1_000_000_000_000;
  for (const d of [30, 20, 10]) roomloop.noteWake('p', now - d);
  const atCapHeld = roomloop.readerNote('p', now, null, { held: true });
  assert.match(atCapHeld, /at its limit in this room/);
  assert.doesNotMatch(atCapHeld, /exactly one member/, 'at the cap and held, the one-member clause was kept');
  assert.match(roomloop.readerNote('p', now), /exactly one member may still get through/, 'CONTROL: not held, it is offered');
  roomloop.paused('p', now);
  const liveHeld = roomloop.readerNote('p', now + 1, null, { held: true });
  assert.match(liveHeld, /paused in this room until about/);
  assert.match(liveHeld, /A post that asks more than one member will wake no one\. Your person's post here ends the pause\.$/);
  assert.doesNotMatch(liveHeld, /exactly one member/);
});

test('review 7: `held` as a function is asked only when a line is said, and one that throws reads as not held', () => {
  const now = 1_000_000_000_000;
  let asked = 0;
  assert.equal(roomloop.readerNote('p', now, null, { held: () => { asked++; return true; } }), '');
  assert.equal(asked, 0, 'the held read ran for a room with nothing to say');
  for (const d of [30, 20, 10]) roomloop.noteWake('p', now - d);
  roomloop.paused('p', now);
  assert.doesNotMatch(roomloop.readerNote('p', now + 1, null, { held: () => { asked++; return true; } }), /exactly one member/);
  assert.equal(asked, 1);
  assert.match(roomloop.readerNote('p', now + 1, null, { held: () => { throw new Error('x'); } }), /may still get through/);
});

/* kosmos#11043: the step before the pause. budgetNote says how many times agents' posts woke one another in the last hour,
   from half the cap, as a warning from 80% of it, at the cap with no pause begun as the last word before one, and
   nothing while a pause lasts (the pause lines say that). */
test('#11043: the wake count is said from half the cap, warned from 80%, said as the last word at the cap, not in a pause; reading starts nothing', () => {
  roomloop.setCapForTests(10);
  const now = 1_000_000_000_000;
  for (let i = 0; i < 4; i++) roomloop.noteWake('p', now - 100 - i);
  assert.equal(roomloop.budgetNote('p', now), '', 'CONTROL: under half the cap says nothing');
  roomloop.noteWake('p', now - 50);
  assert.equal(roomloop.budgetNote('p', now), 'Agents\' posts here have woken one another 5 of 10 times in the last hour. At 10, the next agent post here starts an hour\'s pause on agents waking each other (your person\'s post in the room ends it)');
  roomloop.noteWake('p', now - 40); roomloop.noteWake('p', now - 30);
  assert.match(roomloop.budgetNote('p', now), /^Agents' posts here have woken one another 7 of 10 /, '70% is not yet a warning');
  roomloop.noteWake('p', now - 20);
  assert.match(roomloop.budgetNote('p', now), /^Near the automatic limit: agents' posts here have woken one another 8 of 10 times in the last hour\. At 10, /);
  roomloop.noteWake('p', now - 10); roomloop.noteWake('p', now - 5);
  assert.match(roomloop.budgetNote('p', now), /^At the automatic limit: agents' posts here have woken one another 10 of 10 times in the last hour\. While the count stays there, the next agent post here starts an hour's pause, in which a post that asks more than one member wakes no one \(a post to exactly one member may still get through; /, 'review 1: the post that used the last wake is told');
  assert.equal(roomloop.pausedNow('p', now), true);
  assert.equal(roomloop.readerNote('p', now) !== '', true, 'CONTROL: the reader line speaks at the cap');
  // The read started nothing: no pause is recorded, so a wake aging out brings the count back below the cap.
  assert.match(roomloop.budgetNote('p', now - 103 + HOUR), /^Near the automatic limit: .* 9 of 10 /, 'a wake that aged out is not counted');
  assert.equal(roomloop.paused('p', now), true, 'the post that finds the cap used starts the pause');
  assert.equal(roomloop.budgetNote('p', now + 1), '', 'nothing while the pause lasts');
  assert.equal(roomloop.budgetNote('q', now), '', 'another project is its own count');
  // Review 1: over real notes (kosmos post reads them with sed, so no double quote or backslash).
  roomloop.resetForTests(); roomloop.setCapForTests(10);
  const said = [];
  for (let i = 0; i < 10; i++) { roomloop.noteWake('r', now - 10 + i); said.push(roomloop.budgetNote('r', now)); }
  assert.equal(said.filter(Boolean).length, 6, 'fixture: from 5 of 10 to 10 of 10');
  for (const note of said) assert.ok(!/["\\]/.test(note), note);
});
