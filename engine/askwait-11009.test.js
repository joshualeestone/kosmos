'use strict';
require('../test-support/tmpscope');   // first: every temp dir this file makes is swept at exit (#4273)

/**
 * kosmos#11009: `kosmos asks` lists an agent's own open questions to its person, oldest first, each with how long it has
 * waited: its standing needs_you report (dated from when it was first asked), the open tasks it holds on hold for the
 * person (dated from when the hold was marked for them), and the direct messages it sent after the person last wrote.
 *   node --test engine/askwait-11009.test.js
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const askwait = require('./askwait');

const H = 3600 * 1000;
const NOW = Date.parse('2026-12-13T18:00:00Z');
const iso = (ms) => new Date(ms).toISOString();
const row = (state, at, by, because) => ({ state, at, by, ...(because !== undefined ? { because } : {}) });

test('#11009 the standing question: dated from when it was first asked; automatic rows neither make nor end it', () => {
  const asked = [row('working', NOW - 30 * H, 'auto'), row('needs_you', NOW - 26 * H, 'agent', 'May I merge #12?'),
    row('idle', NOW - 25 * H, 'auto'), row('needs_you', NOW - 3 * H, 'agent', 'May I merge #12?'), row('working', NOW - H, 'auto')];
  assert.deepEqual(askwait.standingQuestion(asked), { atMs: NOW - 26 * H, words: 'May I merge #12?' }, 'asking again reset its age');
  // A different question is a new one, dated from when it was asked.
  const changed = [row('needs_you', NOW - 26 * H, 'agent', 'May I merge #12?'), row('needs_you', NOW - 3 * H, 'agent', 'Which account?')];
  assert.deepEqual(askwait.standingQuestion(changed), { atMs: NOW - 3 * H, words: 'Which account?' });
  // Ended by any later report of its own, and by a person's clear.
  assert.equal(askwait.standingQuestion([...asked, row('working', NOW - 10 * 60000, 'agent', 'merging')]), null);
  assert.equal(askwait.standingQuestion([...asked, row('idle', NOW - 10 * 60000, 'operator')]), null);
  // A blocked report waits on whoever it names, not necessarily the person; an automatic needs_you (a permission
  // prompt) is not the agent's question; a report from before authors were kept is not its own either.
  assert.equal(askwait.standingQuestion([row('blocked', NOW - 2 * H, 'agent', 'on CI')]), null);
  assert.equal(askwait.standingQuestion([row('needs_you', NOW - 2 * H, 'auto', 'permission')]), null);
  assert.equal(askwait.standingQuestion([row('needs_you', NOW - 2 * H, null, 'old')]), null);
  assert.equal(askwait.standingQuestion(null), null);
  // Not held to the away digest's 7-day window: an old question is the one this exists to show.
  assert.deepEqual(askwait.standingQuestion([row('needs_you', NOW - 20 * 24 * H, 'agent', 'still?')]), { atMs: NOW - 20 * 24 * H, words: 'still?' });
});

test('#11009 a hold for the person is dated from when it was marked for them; taking the mark or the hold off starts again', () => {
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

test('#11009 direct messages sent after the person last wrote: counted from their last message; automatic lines are not theirs', () => {
  const m = (from, ms, extra) => ({ ...(from ? { from } : {}), text: 'x', at: iso(ms), ...extra });
  const rows = [m(null, NOW - 40 * H), m('leo', NOW - 39 * H), m(null, NOW - 30 * H), m('leo', NOW - 20 * H), m('leo', NOW - 5 * H),
    m(null, NOW - 2 * H, { automatic: true }), m(null, NOW - H, { wire: 'telegram' })];
  assert.deepEqual(askwait.sentSinceTheyWrote(rows, 'leo'), { count: 2, oldestMs: NOW - 20 * H });
  assert.deepEqual(askwait.sentSinceTheyWrote([...rows, m(null, NOW - 30 * 60000)], 'leo'), { count: 0, oldestMs: null }, 'their answer did not clear it');
  // Never written to: every message of its own counts.
  assert.deepEqual(askwait.sentSinceTheyWrote([m('leo', NOW - 3 * H), m('leo', NOW - H)], 'leo'), { count: 2, oldestMs: NOW - 3 * H });
  assert.deepEqual(askwait.sentSinceTheyWrote([m('mara', NOW - H)], 'leo'), { count: 0, oldestMs: null }, 'another sender was counted');
});

test('#11009 the list is oldest first, an undated item last; the text gives each its age and never one it does not have', () => {
  const history = [row('needs_you', NOW - 3 * H, 'agent', 'Which "account"?\nline two')];
  const messages = [{ text: 'hi', at: iso(NOW - 50 * H) }, { from: 'leo', text: 'q', at: iso(NOW - 30 * 60000) }];
  const projects = [{ id: 'site', tasks: [] }];
  const items = askwait.collect({ history, projects, isMine: () => true, read: () => [], messages, me: 'leo' });
  assert.deepEqual(items.map((x) => x.kind), ['question', 'messages']);
  const t = askwait.text([...items, { kind: 'hold', projectId: 'site', number: 7, title: 'Ship it', because: '', atMs: null }], NOW);
  const lines = t.trim().split('\n');
  assert.equal(lines[0], 'Waiting on your person, oldest first (3):');
  assert.match(lines[1], /^- waiting 3 hours: your needs_you report, "Which account \? line two"/, 'its words were not made plain: ' + lines[1]);
  assert.match(lines[2], /^- waiting 30 minutes: 1 direct message you sent them since they last wrote \(kosmos inbox shows them; Kosmos cannot tell which are questions\)$/);
  assert.match(lines[3], /^- date unknown: task 7 of site, on hold for them: "Ship it" \(kosmos task show site 7\)$/);
  // Nothing open says so plainly; without the agent's own token it says the tasks were not looked at.
  assert.match(askwait.text([], NOW), /^Nothing of yours is waiting on your person/);
  const noTok = askwait.text([], NOW, { tasksRead: false });
  assert.doesNotMatch(noTok, /Nothing of yours|you hold no open task/, 'tasks never looked at were reported as none');
  assert.match(noTok, /listed only when you run this with your own agent token/);
  assert.equal(askwait.ageWords(90 * 60000), '1 hour');
  assert.equal(askwait.ageWords(49 * H), '2 days');
});
