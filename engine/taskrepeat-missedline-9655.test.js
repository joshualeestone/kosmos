'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#4273: CI fails a run that leaves them)
/* kosmos#9655 (feedback: a daily task's next run kept moving while days passed with no run): taskrepeat.missedLine, one
 * sentence said from the last run, sent as repeatMissedLine and printed by `kosmos task show` (tasklist "Missed").
 *   node --test engine/taskrepeat-missedline-9655.test.js */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

process.env.AGENT_WORKFORCE_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-missedline-data-'));
process.env.AGENT_WORKFORCE_PROJECTS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-missedline-proj-'));

const test = require('node:test');
const assert = require('node:assert/strict');
const taskrepeat = require('./taskrepeat');

const H = 60 * 60 * 1000;
const D = 24 * H;
// Noon on a Tuesday, local time, so 9am slots are plainly before it.
const NOW = new Date(2026, 11, 1, 12, 0).getTime();
const iso = (ms) => new Date(ms).toISOString();
const at = (y, mo, d, h, mi = 0) => new Date(y, mo, d, h, mi).getTime();
const daily = (o) => ({ repeat: { every: 'day', at: '09:00' }, createdAt: iso(NOW - 60 * D), repeatSetAt: iso(NOW - 60 * D), ...o });

test('#9655: a missed day: said from the last run, with the run that did not happen', () => {
  const t = daily({ lastRunAt: iso(at(2026, 10, 30, 9, 5)) });
  assert.equal(taskrepeat.missedLine(t, NOW), 'The last run was yesterday at 9:05am; the run due today at 9am did not happen.');
});

test('#9655: several missed days: the count since the last run', () => {
  const t = daily({ lastRunAt: iso(at(2026, 10, 28, 9, 5)) });
  assert.equal(taskrepeat.missedLine(t, NOW), 'The last run was last Saturday at 9:05am; 3 scheduled runs since then did not happen.');
});

test('#9655: a missed week of a weekly task', () => {
  const t = { repeat: { every: 'week', day: 2, at: '09:00' }, createdAt: iso(NOW - 60 * D), repeatSetAt: iso(NOW - 60 * D),
    lastRunAt: iso(at(2026, 10, 17, 9, 5)) };   // Tuesdays at 9am; the last run answered Nov 17
  assert.equal(taskrepeat.repeatProblem(t.repeat), null, 'CONTROL: the weekly rule is a real one');
  assert.equal(taskrepeat.missedLine(t, NOW), 'The last run was Nov 17 at 9:05am; 2 scheduled runs since then did not happen.');
});

test('#9655: a run today answers today: nothing is said', () => {
  assert.equal(taskrepeat.missedLine(daily({ lastRunAt: iso(at(2026, 11, 1, 9, 5)) }), NOW), '');
});

test('#9655: a task on hold misses nothing, and the same task off hold says it', () => {
  const t = daily({ lastRunAt: iso(at(2026, 10, 28, 9, 5)) });
  assert.equal(taskrepeat.missedLine({ ...t, onHold: true }, NOW), '');
  assert.notEqual(taskrepeat.missedLine(t, NOW), '', 'CONTROL: off hold the same task says its misses');
  // The page's fields agree: nothing missed on hold, so the row and `kosmos task show` say the same.
  const held = taskrepeat.fieldsOf({ ...t, onHold: true }, NOW);
  assert.equal(held.repeatMissed, undefined);
  assert.equal(held.repeatMissedLine, undefined);
  assert.equal(taskrepeat.fieldsOf(t, NOW).repeatMissed, 3, 'CONTROL: off hold the page is sent the count');
  // A task in a paused project misses nothing either (as repeatdue and missedtell skip it).
  assert.equal(taskrepeat.missedLine({ ...t, projectPaused: true }, NOW), '');
  assert.equal(taskrepeat.fieldsOf({ ...t, projectPaused: true }, NOW).repeatMissed, undefined);
  assert.equal(taskrepeat.missedLine({ ...t, projectPaused: false }, NOW).length > 0, true, 'CONTROL: unpaused it says its misses');
  assert.equal(taskrepeat.missedLine({ ...t, projectArchived: true }, NOW), '', 'nor does a task in an archived project');
  // The projects list sets both from the project itself (engine/projects.js joinTaskClaims), not from the task.
  const projects = require('./projects');
  const realNow = Date.now();
  const live = { ...t, lastRunAt: iso(realNow - 4 * D) };   // the list reads the real clock
  const rowOf = (proj) => projects.joinTaskClaims([{ number: 1, title: 'x', ...live }], [], [], [], proj)[0];
  assert.equal(rowOf({ id: 'p', name: 'P', paused: true }).repeatMissed, undefined, 'a paused project row carries no missed count');
  assert.equal(rowOf({ id: 'p', name: 'P', paused: true }).repeatMissedLine, undefined);
  assert.equal(rowOf({ id: 'p', name: 'P', archived: true }).repeatMissedLine, undefined, 'nor an archived one');
  assert.ok(rowOf({ id: 'p', name: 'P' }).repeatMissed >= 3, 'CONTROL: the same row in a running project carries it');
});

test('#9655: a task just made misses nothing yet', () => {
  assert.equal(taskrepeat.missedLine(daily({ createdAt: iso(NOW - H), repeatSetAt: iso(NOW - H) }), NOW), '');
});

test('#9655: no run under this rule yet: counted from when the rule was set, and a run before it does not count', () => {
  const set = iso(at(2026, 10, 28, 8, 0));
  assert.equal(taskrepeat.missedLine(daily({ createdAt: set, repeatSetAt: set }), NOW),
    'No run yet; 4 scheduled runs did not happen, the latest due today at 9am.');
  assert.equal(taskrepeat.missedLine(daily({ createdAt: set, repeatSetAt: set, lastRunAt: iso(at(2026, 10, 20, 9, 0)) }), NOW),
    'No run yet; 4 scheduled runs did not happen, the latest due today at 9am.', 'a run made before the rule was set');
  const oneSet = iso(at(2026, 11, 1, 8, 0));
  assert.equal(taskrepeat.missedLine(daily({ createdAt: oneSet, repeatSetAt: oneSet }), NOW), 'No run yet; the run due today at 9am did not happen.');
});

test('#9655: a closed task says nothing; the words carry no em dash', () => {
  assert.equal(taskrepeat.missedLine(daily({ lastRunAt: iso(at(2026, 10, 28, 9, 5)), closedAt: iso(NOW) }), NOW), '');
  for (const t of [daily({ lastRunAt: iso(at(2026, 10, 28, 9, 5)) }), daily({ lastRunAt: iso(at(2026, 10, 30, 9, 5)) })]) {
    assert.ok(!taskrepeat.missedLine(t, NOW).includes('—'));
  }
});

test('#9655: fieldsOf sends the sentence; kosmos task show prints it as Missed, beside the last run', () => {
  const t = daily({ lastRunAt: iso(at(2026, 10, 28, 9, 5)) });
  const f = taskrepeat.fieldsOf(t, NOW);
  assert.equal(f.repeatMissedLine, taskrepeat.missedLine(t, NOW));
  assert.equal(f.repeatMissed, 3, 'CONTROL: the count the page already had is unchanged');
  assert.equal(taskrepeat.fieldsOf(daily({ lastRunAt: iso(at(2026, 11, 1, 9, 5)) }), NOW).repeatMissedLine, undefined, 'no line when nothing is missed');
  // The formatter both CLIs print `task show` through (engine/tasklist.js showLines), with the task as the board sends it.
  const row = { number: 4, sentence: 'Post the daily summary', state: 'assigned', ...t, ...f };
  const shown = require('./tasklist').showLines({ tasks: [row] }, 4, 'p1');
  assert.ok(shown.lines.includes('Missed: ' + f.repeatMissedLine), 'task show prints the sentence: ' + JSON.stringify(shown.lines));
  const none = require('./tasklist').showLines({ tasks: [{ ...row, repeatMissedLine: undefined }] }, 4, 'p1');
  assert.ok(!none.lines.some((l) => l.startsWith('Missed:')), 'CONTROL: no Missed line when the board sends none');
});

test('#9655: a run recorded as unchanged counts as a run (it moves lastRunAt, so the misses before it are gone)', () => {
  const projects = require('./projects');
  const tasks = require('./tasks');
  const p = projects.create({ name: 'Missed ' + Math.random().toString(36).slice(2) });
  const n = tasks.create(p.id, { sentence: 'Check the listings' }).number;
  tasks.setRepeat(p.id, n, { every: 'hour' });
  const runAt = Date.now() + 2 * H;
  tasks.recordRun(p.id, n, 'mara', 'nothing new', runAt, { unchanged: true });
  const t = tasks.byNumber(projects.readAll().find((x) => x.id === p.id), n);
  assert.equal(t.lastRunAt, iso(runAt), 'an unchanged run sets lastRunAt like any run');
  assert.equal(taskrepeat.missedLine(t, runAt + 30 * 60 * 1000), '', 'half an hour after an unchanged run, nothing is missed');
});

/* Slice B: when Kosmos was not running (engine/boardup.js), a missed run due then is said as such. */
const dn = (a, b) => ({ from: a, to: b });
test('#9655 slice B: Kosmos not running at the due time: said, and only for the runs it covers', () => {
  const t = daily({ lastRunAt: iso(at(2026, 10, 28, 9, 5)) });
  assert.equal(taskrepeat.missedLine(t, NOW, [dn(at(2026, 10, 29, 0), at(2026, 10, 30, 12))]),
    'The last run was last Saturday at 9:05am; 3 scheduled runs since then did not happen, 2 of them due while Kosmos was not running.');
  assert.equal(taskrepeat.missedLine(t, NOW, [dn(at(2026, 10, 28, 12), NOW)]),
    'The last run was last Saturday at 9:05am; 3 scheduled runs since then did not happen, all due while Kosmos was not running.');
  const one = daily({ lastRunAt: iso(at(2026, 10, 30, 9, 5)) });
  assert.equal(taskrepeat.missedLine(one, NOW, [dn(at(2026, 11, 1, 8), at(2026, 11, 1, 10))]),
    'The last run was yesterday at 9:05am; the run due today at 9am did not happen; Kosmos was not running when it was due.');
  // Past the cap only the counted slots are looked at, so the clause says "at least".
  const long = daily({ createdAt: iso(NOW - 400 * D), repeatSetAt: iso(NOW - 400 * D), lastRunAt: iso(NOW - 300 * D) });
  assert.match(taskrepeat.missedLine(long, NOW, [dn(NOW - 350 * D, NOW)]),
    /; more than 99 scheduled runs since then did not happen, at least 99 of them due while Kosmos was not running\.$/);
  // Past the count's cap, a recent down time is still seen: it is sought, not reached by walking from the oldest miss.
  assert.match(taskrepeat.missedLine(long, NOW, [dn(NOW - 10 * D - 12 * H, NOW)]),
    /; more than 99 scheduled runs since then did not happen, 11 of them due while Kosmos was not running\.$/);
  // Overlapping down times name a slot once, and use no more of the count.
  assert.equal(taskrepeat.missedLine(t, NOW, [dn(at(2026, 10, 29, 0), at(2026, 10, 30, 12)), dn(at(2026, 10, 29, 0), at(2026, 10, 29, 12))]),
    'The last run was last Saturday at 9:05am; 3 scheduled runs since then did not happen, 2 of them due while Kosmos was not running.');
  // No run yet: the clause sits with the count, before "the latest due".
  const set = iso(at(2026, 10, 28, 8, 0));
  assert.equal(taskrepeat.missedLine(daily({ createdAt: set, repeatSetAt: set }), NOW, [dn(at(2026, 10, 29, 0), at(2026, 10, 30, 12))]),
    'No run yet; 4 scheduled runs did not happen, 2 of them due while Kosmos was not running, the latest due today at 9am.');
  // CONTROL: a down time that covers no missed slot changes nothing.
  assert.equal(taskrepeat.missedLine(t, NOW, [dn(at(2026, 10, 29, 10), at(2026, 10, 29, 11))]), taskrepeat.missedLine(t, NOW, []));
});

test('#9655 slice B: boardup keeps a gap since the last beat as a down time, not a slow minute, a sleep shows at the next beat, and an unreadable file is replaced at a beat or a start', () => {
  const boardup = require('./boardup');
  fs.rmSync(boardup.file(), { force: true });
  const T = Date.now();
  assert.equal(boardup.atStart(T), null, 'a first start has no last beat to measure from');
  boardup.beat(T + 60 * 1000);
  assert.equal(boardup.atStart(T + 2 * 60 * 1000), null, 'a minute since the last beat is not a down time');
  const added = boardup.atStart(T + 2 * 60 * 1000 + 3 * H);
  assert.deepEqual(added, { from: iso(T + 2 * 60 * 1000), to: iso(T + 2 * 60 * 1000 + 3 * H) });
  const list = boardup.downs(T + 4 * H);
  assert.equal(list.length, 1);
  assert.deepEqual(list, [{ from: T + 2 * 60 * 1000, to: T + 2 * 60 * 1000 + 3 * H }], 'as ms pairs, the shape missedLine takes');
  // Old down times are dropped; the file holds at most MAX.
  const old = { lastBeatAt: iso(T), downs: [{ from: iso(T - 100 * D), to: iso(T - 99 * D) }, { from: iso(T - 2 * D), to: iso(T - D) }] };
  fs.writeFileSync(boardup.file(), JSON.stringify(old));
  boardup.atStart(T + 1000);
  assert.deepEqual(boardup.read().downs, [old.downs[1]], 'a down time older than 90 days is dropped');
  // A sleep the board process survived: the first beat after it keeps the gap; a beat a minute later keeps nothing.
  fs.rmSync(boardup.file(), { force: true });
  boardup.atStart(T);
  boardup.beat(T + 60 * 1000);
  boardup.beat(T + 60 * 1000 + 2 * H);
  boardup.beat(T + 2 * 60 * 1000 + 2 * H);
  assert.deepEqual(boardup.read().downs, [{ from: iso(T + 60 * 1000), to: iso(T + 60 * 1000 + 2 * H) }], 'a sleep is one down time');
  fs.writeFileSync(boardup.file(), '{broken');
  assert.equal(boardup.beat(T + 5 * H), true);
  assert.deepEqual(boardup.read(), { lastBeatAt: iso(T + 5 * H), downs: [] }, 'a beat replaces an unreadable record with a fresh one');
  fs.writeFileSync(boardup.file(), '{broken');
  assert.equal(boardup.atStart(T + 6 * H), null, 'no last beat to measure from in a record it could not read');
  assert.deepEqual(boardup.read(), { lastBeatAt: iso(T + 6 * H), downs: [] }, 'so does a start');
  // A file it cannot open is left alone, so a passing permission or disk error never wipes the down times.
  const kept = { lastBeatAt: iso(T + 6 * H), downs: [{ from: iso(T + H), to: iso(T + 2 * H) }] };
  fs.writeFileSync(boardup.file(), JSON.stringify(kept));
  fs.chmodSync(boardup.file(), 0o000);
  let opens = true;   // root reads a 000 file anyway, so there the arm proves nothing and is not asserted
  try { fs.readFileSync(boardup.file()); } catch { opens = false; }
  if (!opens) try {
    assert.equal(boardup.beat(T + 7 * H), false);
    assert.equal(boardup.atStart(T + 7 * H), null);
  } finally { fs.chmodSync(boardup.file(), 0o644); }
  assert.deepEqual(boardup.read(), kept, 'a record it could not open is left as it was');
  fs.rmSync(boardup.file(), { force: true });
});

test('#9655 slice B end to end: a down time boardup kept reaches fieldsOf, and the board starts it', () => {
  const boardup = require('./boardup');
  const t = daily({ lastRunAt: iso(at(2026, 10, 28, 9, 5)) });
  fs.rmSync(boardup.file(), { force: true });
  boardup.atStart(at(2026, 10, 28, 12));
  boardup.atStart(at(2026, 10, 30, 12));   // down from Nov 28 noon to Nov 30 noon: the 29th and 30th at 9am
  assert.equal(taskrepeat.fieldsOf(t, NOW).repeatMissedLine,
    'The last run was last Saturday at 9:05am; 3 scheduled runs since then did not happen, 2 of them due while Kosmos was not running.');
  // CONTROL: no down time, no clause.
  fs.rmSync(boardup.file(), { force: true });
  boardup.atStart(at(2026, 10, 28, 12));
  assert.equal(taskrepeat.fieldsOf(t, NOW).repeatMissedLine, 'The last run was last Saturday at 9:05am; 3 scheduled runs since then did not happen.');
  fs.rmSync(boardup.file(), { force: true });
  // The board records its start and beats (server.js); a best-effort try/catch would hide a broken call, so read the source.
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.match(src, /const up = require\('\.\/engine\/boardup'\); up\.atStart\(\); up\.startBeating\(\);/);
});
