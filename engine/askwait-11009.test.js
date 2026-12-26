'use strict';
require('../test-support/tmpscope');   // first: every temp dir this file makes is swept at exit (#4273)

/**
 * kosmos#11009: `kosmos asks` lists an agent's own open questions to its person, oldest first, each with how long it has
 * waited: its standing needs_you report (dated from when it was first asked), the open tasks it holds on hold for the
 * person (dated from when it first told them, as engine/holdtold.js reads it; one never told, or answered, is listed
 * apart), and the direct messages it sent after the person last wrote.
 *   node --test engine/askwait-11009.test.js
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const askwait = require('./askwait');

const H = 3600 * 1000;
const NOW = Date.parse('2026-12-13T18:00:00Z');
const iso = (ms) => new Date(ms).toISOString();

test('#11009 the standing question is the board\'s own reading: its own needs_you, dated from askedAt, unknown when cut', () => {
  const r = (extra) => ({ found: true, state: 'needs_you', by: 'agent', because: 'May I merge #12?', askedAt: iso(NOW - 26 * H), ...extra });
  assert.deepEqual(askwait.standingQuestion(r()), { atMs: NOW - 26 * H, words: 'May I merge #12?', held: false });
  // read() gives no askedAt when the run reaches the front of a cut tail: the date is unknown, never a guess.
  assert.deepEqual(askwait.standingQuestion(r({ askedAt: null })), { atMs: null, words: 'May I merge #12?', held: false });
  // A restart or a session end makes the latest report started or stopped (as read() reads it): nothing stands.
  assert.equal(askwait.standingQuestion(r({ state: 'started', by: 'auto' })), null);
  assert.equal(askwait.standingQuestion(r({ state: 'stopped', by: 'auto' })), null);
  // A blocked report waits on whoever it names; an automatic needs_you is a permission prompt; a report from before
  // authors were kept is not known to be its own; no report at all.
  assert.equal(askwait.standingQuestion(r({ state: 'blocked' })), null);
  assert.equal(askwait.standingQuestion(r({ by: 'auto' })), null);
  assert.equal(askwait.standingQuestion(r({ by: null })), null);
  assert.equal(askwait.standingQuestion({ found: false }), null);
  assert.equal(askwait.standingQuestion(null), null);
});

test('#11009 how long a hold has been marked for the person (markedSince, for one not asked yet): taking the mark or the hold off starts again', () => {
  const ev = (kind, ms, extra) => ({ kind, at: iso(ms), ...extra });
  assert.equal(askwait.markedSince([ev('hold-set', NOW - 50 * H, { via: 'agent' }), ev('hold-set', NOW - 30 * H, { via: 'agent', markOnly: true, forPerson: true }),
    ev('hold-set', NOW - 10 * H, { via: 'agent', forPerson: true })]), NOW - 30 * H, 'a re-hold for the person moved the date');
  assert.equal(askwait.markedSince([ev('hold-set', NOW - 30 * H, { forPerson: true }), ev('hold-set', NOW - 20 * H, { markOnly: true, forPersonCleared: true }),
    ev('hold-set', NOW - 5 * H, { markOnly: true, forPerson: true })]), NOW - 5 * H, 'a mark taken off and put back kept the old date');
  assert.equal(askwait.markedSince([ev('hold-set', NOW - 30 * H, { forPerson: true }), ev('hold-cleared', NOW - 20 * H),
    ev('hold-set', NOW - 4 * H, { forPerson: true })]), NOW - 4 * H, 'a hold taken off and put back kept the old date');
  // The person taking the hold over (a hold-set by the screen, no mark) ends the wait on them.
  assert.equal(askwait.markedSince([ev('hold-set', NOW - 30 * H, { forPerson: true }), ev('hold-set', NOW - 2 * H, { via: 'screen' })]), null);
  // Out of order on disk reads the same.
  assert.equal(askwait.markedSince([ev('hold-set', NOW - 10 * H, { forPerson: true }), ev('hold-set', NOW - 30 * H, { forPerson: true })]), NOW - 30 * H);
  assert.equal(askwait.markedSince([]), null);
});

test('#11009 held for the person: only open, on-hold, marked tasks the agent holds an open part of, in live projects', () => {
  const ev = { [7]: [{ kind: 'hold-set', at: iso(NOW - 5 * H), forPerson: true }] };
  const t = (number, extra) => ({ number, sentence: 'T' + number, onHold: true, onHoldForPerson: true, who: 'leo', ...extra });
  const projects = [
    { id: 'site', tasks: [t(7, { onHoldBecause: 'why', onHoldToldAt: iso(NOW - 4 * H) }), t(8, { onHoldForPerson: false }), t(9, { onHold: false }), t(10, { who: 'mara' }),
      t(11, { closedAt: iso(NOW - H), parts: [{ who: 'leo' }] })] },   // closed, though its one part was never closed
    { id: 'old', archived: true, tasks: [t(1)] },
  ];
  const got = askwait.heldForPerson(projects, (n) => n === 'leo', (pid, n) => (pid === 'site' ? ev[n] || [] : []));
  assert.deepEqual(got.map((x) => x.number), [7], JSON.stringify(got));
  // Dated from the first tell (the age of the ask), with the mark's date beside it.
  assert.deepEqual([got[0].atMs, got[0].markedMs, got[0].answeredMs, got[0].because, got[0].title], [NOW - 4 * H, NOW - 5 * H, null, 'why', 'T7']);
  // A history that cannot be read leaves the mark's date unknown, never drops the task.
  assert.equal(askwait.heldForPerson(projects, (n) => n === 'leo', () => { throw new Error('unreadable'); })[0].markedMs, null);
  // Answered after the latest ask: answeredMs; asked again after the answer: waiting again.
  const ans = (extra) => askwait.heldForPerson([{ id: 's', tasks: [t(3, { onHoldToldAt: iso(NOW - 9 * H), onHoldAnsweredAt: iso(NOW - 2 * H), ...extra })] }], () => true, () => [])[0];
  assert.equal(ans().answeredMs, NOW - 2 * H);
  assert.equal(ans({ onHoldLastToldAt: iso(NOW - H) }).answeredMs, null);
  // ... dated from that latest ask, not the first tell (9 hours would count the round they already answered).
  assert.equal(ans({ onHoldLastToldAt: iso(NOW - H) }).atMs, NOW - H);
  // CONTROL: answered and not asked again, or never answered, keeps the first tell.
  assert.equal(ans().atMs, NOW - 9 * H);
  assert.equal(ans({ onHoldAnsweredAt: undefined, onHoldLastToldAt: iso(NOW - H) }).atMs, NOW - 9 * H);
  // Review 3: written about before any ask is not "answered after you last asked": no answer date, so it lists as not asked yet.
  const early = askwait.heldForPerson([{ id: 's', tasks: [t(5, { onHoldAnsweredAt: iso(NOW - 2 * H) })] }], () => true, () => [])[0];
  assert.deepEqual([early.atMs, early.answeredMs], [null, null], JSON.stringify(early));
  // Never told: no date, so no waiting age.
  assert.equal(askwait.heldForPerson([{ id: 's', tasks: [t(4)] }], () => true, () => [])[0].atMs, null);
});

test('#11009 direct messages sent after the person last wrote: counted from their last message or picked option; automatic lines are not theirs', () => {
  const m = (from, ms, extra) => ({ ...(from ? { from } : {}), text: 'x', at: iso(ms), ...extra });
  const rows = [m(null, NOW - 40 * H), m('leo', NOW - 39 * H), m(null, NOW - 30 * H), m('leo', NOW - 20 * H), m('leo', NOW - 5 * H),
    m(null, NOW - 2 * H, { automatic: true })];
  assert.deepEqual(askwait.sentSinceTheyWrote(rows, 'leo'), { count: 2, oldestMs: NOW - 20 * H, theyWrote: true });
  // An option the person picked (a row with `wire`) is them answering.
  assert.deepEqual(askwait.sentSinceTheyWrote([...rows, m(null, NOW - H, { wire: 'yes, merge it' })], 'leo'), { count: 0, oldestMs: null, theyWrote: true }, 'a picked option did not count');
  assert.deepEqual(askwait.sentSinceTheyWrote([...rows, m(null, NOW - 30 * 60000)], 'leo'), { count: 0, oldestMs: null, theyWrote: true }, 'their answer did not clear it');
  // Never written to: every message of its own counts.
  assert.deepEqual(askwait.sentSinceTheyWrote([m('leo', NOW - 3 * H), m('leo', NOW - H)], 'leo'), { count: 2, oldestMs: NOW - 3 * H, theyWrote: false });
  assert.deepEqual(askwait.sentSinceTheyWrote([m('mara', NOW - H)], 'leo'), { count: 0, oldestMs: null, theyWrote: false }, 'another sender was counted');
  // Review: a row of theirs with no readable date still ends the count (by position), never counting from the start.
  const undated = [m('leo', NOW - 40 * H), { text: 'answer', at: 'not a date' }, m('leo', NOW - 2 * H)];
  assert.deepEqual(askwait.sentSinceTheyWrote(undated, 'leo'), { count: 1, oldestMs: NOW - 2 * H, theyWrote: true }, 'an undated answer was ignored');
  // ... and never written to is said as such, not as "since they last wrote".
  const never = askwait.text(askwait.collect({ reading: null, projects: [], isMine: () => true, messages: [m('leo', NOW - 3 * H)], me: 'leo' }), NOW, { questionRead: true, messagesRead: true, tasks: 'read' });
  assert.match(never, /1 direct message you sent them, with no message from them in what Kosmos keeps of the conversation/, never);
  assert.doesNotMatch(never, /since they last wrote/, never);
});

test('#11009 the list is oldest first, an undated item last; the text gives each its age and never one it does not have', () => {
  const reading = { found: true, state: 'needs_you', by: 'agent', because: 'Which "account"?\nline two', askedAt: iso(NOW - 3 * H) };
  const messages = [{ text: 'hi', at: iso(NOW - 50 * H) }, { from: 'leo', text: 'q', at: iso(NOW - 30 * 60000) }];
  const projects = [{ id: 'site', tasks: [] }];
  const items = askwait.collect({ reading, projects, isMine: () => true, read: () => [], messages, me: 'leo' });
  assert.deepEqual(items.map((x) => x.kind), ['question', 'messages']);
  const t = askwait.text([...items, { kind: 'unasked', projectId: 'site', number: 7, title: 'Ship it', because: '', atMs: null, markedMs: null }], NOW);
  const lines = t.trim().split('\n');
  assert.equal(lines[0], 'Waiting on your person, oldest first (2):', 'a hold never asked was counted as waiting: ' + t);
  assert.match(lines[1], /^- waiting 3 hours: your needs_you report, "Which account \? line two"/, 'its words were not made plain: ' + lines[1]);
  assert.match(lines[2], /^- waiting 30 minutes: 1 direct message you sent them since they last wrote \(kosmos inbox shows them; Kosmos cannot tell which are questions\)$/);
  assert.equal(lines[3], 'On hold for them, but Kosmos has not seen you ask them (ask in the task, or name the task number when you ask):');
  assert.equal(lines[4], '- marked at a time not recorded: task 7 of site, on hold for them: "Ship it" (kosmos task show site 7); if you already asked them directly without naming it: kosmos task told site 7');
  // kosmos#11859: a repeating task is not offered told (it records a reading), and an id that is not one gets no command.
  assert.doesNotMatch(askwait.text([{ kind: 'unasked', projectId: 'site', number: 8, title: 'R', because: '', atMs: null, markedMs: null, repeats: true }], NOW), /task told/);
  assert.doesNotMatch(askwait.text([{ kind: 'unasked', projectId: 'a b', number: 9, title: 'B', because: '', atMs: null, markedMs: null }], NOW), /task told/);
  assert.equal(askwait.heldForPerson([{ id: 'site', tasks: [{ number: 3, sentence: 'R', onHold: true, onHoldForPerson: true, repeat: { every: 'daily' }, parts: [{ who: 'leo' }] }] }], () => true, () => [])[0].repeats, true, 'repeats not carried');
  // A held question (#7915) says so.
  assert.match(askwait.text([{ kind: 'question', atMs: NOW - H, words: 'q', held: true }], NOW), /\(held until they are back; a later report/);
  // A hold they answered is not counted as waiting, and is said apart.
  const withAnswer = askwait.text([{ kind: 'answered', projectId: 'site', number: 5, title: 'A', because: '', atMs: NOW - 9 * H, answeredMs: NOW - 2 * H }], NOW);
  assert.match(withAnswer, /^Nothing of yours is waiting on your person: [^\n]*\nThey answered these after you last asked[^\n]*\n- answered 2 hours ago: task 5 of site/, withAnswer);
  // An empty question reads without empty quotes.
  assert.match(askwait.text([{ kind: 'question', atMs: NOW - H, words: '' }], NOW), /- waiting 1 hour: your needs_you report \(a later/);
  // An id that cannot be typed back whole gets no command (it would not work), only the plain name.
  const long = askwait.text([{ kind: 'hold', projectId: 'p'.repeat(90), number: 3, title: 'T', because: '', atMs: null }], NOW);
  assert.doesNotMatch(long, /kosmos task show/, long);
  // Nothing open says so plainly; without the agent's own token it says the tasks were not looked at.
  assert.match(askwait.text([], NOW), /^Nothing of yours is waiting on your person/);
  const noTok = askwait.text([], NOW, { tasks: 'notoken' });
  assert.doesNotMatch(noTok, /Nothing of yours|no open task of yours/, 'tasks never looked at were reported as none');
  assert.match(noTok, /listed only when you run this with your own agent token/);
  // A part that could not be read is said, never reported as none, and never blamed on the token.
  const broken = askwait.text([], NOW, { questionRead: false, messagesRead: false, tasks: 'unreadable' });
  assert.doesNotMatch(broken, /Nothing of yours|no needs_you report|no open task of yours|they have written|agent token/, broken);
  assert.match(broken, /reports could not be read[\s\S]*conversation with them could not be read[\s\S]*projects could not be read/, broken);
  const oneBroken = askwait.text([], NOW, { messagesRead: false });
  assert.match(oneBroken, /no needs_you report of yours stands; no open task of yours on hold for them is waiting on them/, oneBroken);
  assert.doesNotMatch(oneBroken, /no direct message of yours is waiting/, 'unread messages were reported as answered: ' + oneBroken);
  assert.match(askwait.text([], NOW), /^Nothing of yours is waiting on your person: no needs_you report of yours stands, no open task of yours on hold for them is waiting on them, and no direct message of yours is waiting on an answer\.\n$/);
  // An id made only of dots gets no command (both CLIs refuse it).
  assert.doesNotMatch(askwait.text([{ kind: 'hold', projectId: '..', number: 2, title: 'T', because: '', atMs: null }], NOW), /kosmos task show/);
  assert.equal(askwait.ageWords(90 * 60000), '1 hour');
  assert.equal(askwait.ageWords(49 * H), '2 days');
});
