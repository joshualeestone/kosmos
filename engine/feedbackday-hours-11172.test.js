'use strict';
/* kosmos#11172: `kosmos feedback day` saw one calendar day, so a session that ended just before midnight read as an
   almost empty day the next morning (two agents' feedback). `--hours N` reads the last N hours as one span, across
   midnight, through every section the day view has.
   node --test engine/feedbackday-hours-11172.test.js */
require('../test-support/tmpscope');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const day = require('./feedbackday');
const fb = require('./feedback');
const nudge = require('./feedbacknudge');

// Now is 09:00 on the 15th; the span is the 24 hours from 09:00 on the 14th.
const NOW = new Date(2026, 11, 15, 9, 0).getTime();
const at = (d, h, m = 0) => new Date(2026, 11, d, h, m).toISOString();
const SPAN = day.dayArg(['--hours', '24'], NOW).date;

test('kosmos#11172: dayArg takes --hours N (1 to HOURS_MAX) as a span ending now; --date and none are unchanged', () => {
  assert.deepEqual(day.dayArg(['--hours', '24'], NOW), { date: { from: NOW - 24 * 3600000, to: NOW, hours: 24 } });
  assert.deepEqual(day.dayArg(['--hours', '1'], NOW).date.hours, 1);
  assert.deepEqual(day.dayArg(['--hours', String(day.HOURS_MAX)], NOW).date.hours, day.HOURS_MAX);
  for (const bad of ['0', String(day.HOURS_MAX + 1), '1.5', '-3', 'abc', '', '24h', ' 24', '0024x']) {
    assert.ok(day.dayArg(['--hours', bad], NOW).error, 'CONTROL: --hours ' + JSON.stringify(bad) + ' was taken');
  }
  assert.equal(day.dayArg(['--hours'], NOW).usage, true, 'CONTROL: --hours with no number');
  assert.equal(day.dayArg(['--hours', '24', '--date', '2026-12-14'], NOW).usage, true, 'CONTROL: both at once');
  assert.deepEqual(day.dayArg([], NOW), { date: null });
  assert.deepEqual(day.dayArg(['--date', '2026-12-14'], NOW), { date: '2026-12-14' });
  assert.match(day.DAY_USAGE, /--hours N/);
});

test('kosmos#11172: spanDays lists every local day a span touches, oldest first', () => {
  assert.deepEqual(day.spanDays(SPAN, fb.dateKey), ['2026-12-14', '2026-12-15']);
  assert.deepEqual(day.spanDays({ from: NOW - 3600000, to: NOW }, fb.dateKey), ['2026-12-15'], 'an hour inside one day');
  assert.deepEqual(day.spanDays(day.dayArg(['--hours', '72'], NOW).date, fb.dateKey), ['2026-12-12', '2026-12-13', '2026-12-14', '2026-12-15']);
});

/* One fixture with activity on both sides of midnight, and one item of each kind just BEFORE the span's start (08:59
   on the 14th), which must not count. Each section's count is checked against both. */
const rows = {
  'launch.task-2': [
    { at: at(14, 8, 59), kind: 'built', by: 'Dana' },             // before the span
    { at: at(14, 22, 30), kind: 'built', by: 'Dana' },            // evening, in the span
  ],
  'launch.task-3': [
    { at: at(15, 1, 0), kind: 'marked', by: 'Dana' },             // after midnight, in the span
    { at: at(14, 8, 59), kind: 'said', by: 'Dana', text: 'x' },   // before the span
    { at: at(14, 23, 0), kind: 'said', by: 'Dana', text: 'x' },
    { at: at(15, 0, 30), kind: 'said', by: 'Dana', text: 'x' },
  ],
  'launch.task-4': [{ at: at(14, 8, 59), kind: 'built', by: 'Dana' }],   // only before the span
};
const thread = [
  { from: 'Dana', text: 'too early', at: at(14, 8, 59) },
  { from: '', text: 'evening ask', at: at(14, 21, 0) },
  { from: 'Dana', text: 'late answer', at: at(15, 0, 15) },
];
const log = { ok: true, rows: [
  { kind: 'post', id: 'p0', project: 'fleet', from: 'Dana', to: [], text: 'x', at: at(14, 8, 59) },
  { kind: 'post', id: 'p1', project: 'fleet', from: 'Dana', to: [], text: 'x', at: at(14, 23, 30) },
  { kind: 'post', id: 'p2', project: 'fleet', from: 'Dana', to: [], text: 'x', at: at(15, 2, 0) },
] };
const community = [
  { kind: 'post', id: 'c0', at: at(14, 8, 59), state: 'sent' },
  { kind: 'post', id: 'c1', at: at(14, 20, 0), state: 'sent' },
  { kind: 'comment', id: 'k1', at: at(15, 3, 0), state: 'sent' },
];
const notes = {
  '2026-12-14': [JSON.stringify({ at: at(14, 8, 59), by: 'Dana', text: 'too early note' }), JSON.stringify({ at: at(14, 22, 0), by: 'Dana', text: 'built the cut' })].join('\n'),
  '2026-12-15': JSON.stringify({ at: at(15, 1, 30), by: 'Dana', text: 'walked the release' }),
};
const seams = {
  name: 'Dana', isGuide: () => false, replyChannel: () => null,
  readThread: () => thread, readLog: () => log, readCommunity: () => community,
  listTaskFiles: () => Object.keys(rows).map((k) => k + '.jsonl'),
  readTask: (p, n) => rows[p + '.task-' + n] || [],
  readNotesFile: (d) => notes[d] || '',
};

test('kosmos#11172: the last 24 hours count work from both sides of midnight and nothing before the span', () => {
  const out = day.digest({ ...seams, date: SPAN, asked: true }).join('\n');
  assert.match(out, /^Your last 24 hours on this computer, 2026-12-14 09:00 to 2026-12-15 09:00 \(/);
  assert.match(out, /Your conversation with your person in Kosmos in the last 24 hours: 1 from them, 1 from you\./);
  assert.match(out, /12-14 21:00 them: evening ask/);
  assert.match(out, /12-15 00:15 you: late answer/);
  assert.doesNotMatch(out, /too early/, 'CONTROL: a message from before the span was shown');
  assert.match(out, /Tasks you changed in the last 24 hours \(/);
  assert.match(out, /launch #2: built/);
  assert.match(out, /launch #3: marked/);
  assert.doesNotMatch(out, /launch #4/, 'CONTROL: a task changed only before the span was listed');
  assert.match(out, /Messages you wrote on tasks in the last 24 hours: 2 /, 'the 08:59 message is outside');
  assert.match(out, /Room posts: 2 \(fleet 2\)/, 'the 08:59 post is outside');
  assert.match(out, /Posts: 1 \(/);
  assert.match(out, /Comments: 1 \(/);
  assert.match(out, /12-14 22:00 built the cut/);
  assert.match(out, /12-15 01:30 walked the release/);
  assert.ok(out.indexOf('built the cut') < out.indexOf('walked the release'), 'notes oldest first across the two files');
  assert.doesNotMatch(out, /\btoday\b/, 'a span still says today');
  assert.doesNotMatch(out, /Nothing here today/);
});

test('kosmos#11172: CONTROL, the same fixture read as one calendar day misses the evening (the defect)', () => {
  const out = day.digest({ ...seams, date: '2026-12-15', asked: true }).join('\n');
  assert.match(out, /1 from you\./);
  assert.doesNotMatch(out, /evening ask/);
  assert.match(out, /Room posts: 1 \(fleet 1\)/);
  assert.doesNotMatch(out, /built the cut/);
});

test('kosmos#11172: a span of one hour says "hour"', () => {
  const out = day.digest({ ...seams, date: day.dayArg(['--hours', '1'], NOW).date, asked: true }).join('\n');
  assert.match(out, /^Your last 1 hour on this computer/);
  assert.match(out, /in the last 1 hour: none\./);
});

test('kosmos#11172: listTaskFilesIn with a span keeps a file written since its start and drops one before', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-fbhours11172-'));
  const f = path.join(dir, 'proj.task-7.jsonl');
  fs.writeFileSync(f, '');
  const inside = new Date(SPAN.from + 60000);
  const before = new Date(SPAN.from - 60000);
  fs.utimesSync(f, inside, inside);
  assert.deepEqual(day.listTaskFilesIn(dir, SPAN, fb.dateKey), ['proj.task-7.jsonl']);
  fs.utimesSync(f, before, before);
  assert.deepEqual(day.listTaskFilesIn(dir, SPAN, fb.dateKey), [], 'CONTROL: a file last written before the span was read');
});

test('kosmos#11172: the empty-today hint and the daily ask name --hours 24', () => {
  const today = fb.today();
  const empty = day.digest({ name: 'Dana', isGuide: () => false, replyChannel: () => null, readThread: () => [], readLog: () => ({ ok: true, rows: [] }),
    readCommunity: () => [], listTaskFiles: () => [], readTask: () => [], readNotesFile: () => '' }).join('\n');
  if (fb.today() === today) assert.match(empty, /Or read the last 24 hours, across midnight: kosmos feedback day --hours 24/);
  assert.match(nudge.nudgeText(), /`kosmos feedback day --hours 24` reads the last 24 hours/);
});
