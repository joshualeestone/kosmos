'use strict';
require('../test-support/tmpscope'); // required first in every suite file (#9104)
/* kosmos#9497: `kosmos project show` on a paused, archived or all-waiting project says that beside a stale running
 * summary, so a project resting on purpose does not read as a team neglecting its record. */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'projectview-9497-'));
process.env.AGENT_WORKFORCE_DATA = path.join(DIR, 'data');
process.env.AGENT_WORKFORCE_LAUNCH = require('node:path').join(process.env.AGENT_WORKFORCE_DATA, 'launch-jobs');   // kosmos#10167: never this computer's real launch jobs
process.env.AGENT_WORKFORCE_WORKERS = path.join(DIR, 'workers');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(DIR, 'projects');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const v = require('./projectview');
const projects = require('./projects');
const fleet = require('../test-support/fleet');

test.after(() => fs.rmSync(DIR, { recursive: true, force: true }));
const NOW = Date.parse('2026-11-30T17:00:00Z');
const BOARD = fleet.install([
  fleet.agent('ida', { state: 'idle' }),
  fleet.agent('mark', { state: 'working' }),
]);
test.after(() => BOARD.restore());

function folderWith(name, ageMin) {
  const f = path.join(DIR, name + '-' + ageMin);
  fs.mkdirSync(path.join(f, 'summaries'), { recursive: true });
  const p = path.join(f, 'summaries', '2026-11-28-09.md');
  fs.writeFileSync(p, 'x');
  const t = new Date(NOW - ageMin * 60000);
  fs.utimesSync(p, t, t);
  return f;
}
const OPEN = { number: 1, sentence: 'open' };
const HELD = { number: 2, sentence: 'held', onHold: true };
const BUILT = { number: 3, sentence: 'built', builtAt: '2026-11-29T12:00:00Z', builtBy: 'ida' };
/* The member's line of `project show`, for a project that is `over`, with a summary `ageMin` minutes old. */
function line(name, over, { ageMin = 2 * 24 * 60, activity, member } = {}) {
  const raw = { id: 'pp', name: 'Pp', folder: '/p/pp', createdAt: '2026-09-01T00:00:00Z', agents: [name], tasks: [OPEN], ...over };
  const described = projects.describe(raw, BOARD.agents, [raw]);
  const folder = folderWith(name, ageMin);
  const view = v.overviewOf(described, BOARD.agents, { now: NOW, folderOf: () => folder, readBrief: () => ({ found: false }),
    readReport: () => ({ found: false }), allProjects: [raw], lastPostAt: () => null, lastActivityOf: () => null });
  if (activity !== undefined) view.activity = activity;
  if (member) Object.assign(view.members[0], { summary: { ...view.members[0].summary, ...member } });
  const l = v.renderShow({ project: view }).find((x) => x.includes('| summary: '));
  return { text: l.slice(l.indexOf('| summary: ') + 11), state: view.members[0].summary.state, expected: view.activity && view.activity.expected };
}

test('#9497 CONTROL: in a project with open work the stale summary reads as before', () => {
  const r = line('ida', {});
  assert.equal(r.state, 'stale');
  assert.equal(r.expected, null);
  assert.match(r.text, /^older than the 4-hour rhythm \(summaries\/2026-11-28-09\.md, /, r.text);
  assert.doesNotMatch(r.text, /no update expected/, r.text);
});

for (const [what, over, why] of [
  ['paused', { paused: true }, 'the project is paused'],
  ['archived', { archived: true }, 'the project is archived'],
  ['all on hold', { tasks: [HELD] }, 'every unfinished task here is on hold or built and waiting'],
  ['one on hold and one built', { tasks: [HELD, BUILT] }, 'every unfinished task here is on hold or built and waiting'],
]) {
  test(`#9497: ${what}: the line says why no update is expected, keeps the age, and does not read as overdue`, () => {
    const r = line('ida', over);
    assert.equal(r.state, 'stale', 'the state itself is the same fact');
    assert.ok(r.text.startsWith('no update expected for this project, since ' + why + ' (last one summaries/2026-11-28-09.md, '), r.text);
    assert.match(r.text, /ago\)$/, r.text);
    assert.doesNotMatch(r.text, /older than the/, r.text);
  });
}

test('#9497: one open task beside a held one is not resting; nor is a test project, nor an unknown reason', () => {
  assert.match(line('ida', { tasks: [OPEN, HELD] }).text, /^older than the/);
  const t = line('ida', { testOnly: true });
  assert.equal(t.expected, 'test');
  assert.match(t.text, /^older than the/);
  for (const expected of ['newer-reason', 'toString', '__proto__', 7, null]) {
    assert.match(line('ida', {}, { activity: { expected } }).text, /^older than the/, String(expected));
  }
  assert.match(line('ida', { paused: true }, { activity: null }).text, /^older than the/, 'an older board sends no activity');
});

test('#9497: a member working now keeps its own line whole, with the rest added: the summary is the agent\'s, not the project\'s', () => {
  const r = line('mark', { paused: true });
  assert.match(r.text, /^older than the 4-hour rhythm \(/, r.text);
  assert.match(r.text, /; the project is paused$/, r.text);
});

test('#9497: a member that is not running gets the resting line too', () => {
  assert.match(line('gone', { paused: true }).text, /^no update expected for this project, since the project is paused /);
  assert.match(line('gone', {}).text, /^older than the/, 'CONTROL: with open work it reads as before');
});

test('#9497: a summary that is current says so, paused or not', () => {
  assert.match(line('ida', { paused: true }, { ageMin: 20 }).text, /^current \(/);
});

test('#9497: what was measured stays in a resting line: work since it was written, idle since, rate limited', () => {
  const worked = line('ida', { paused: true }, { member: { workedSince: 300, workAllReported: true, idleMinutes: 90, idleKind: 'idle' } }).text;
  assert.match(worked, /; 5h 0m of reported work since it was written; idle since 1h 30m ago\)$/, worked);
  const limited = line('ida', { paused: true }, { member: { limitedNow: true } }).text;
  assert.match(limited, /^no update expected for this project, since the project is paused \(.*; rate limited now\)$/, limited);
});

test('kosmos#10959: a project whose tasks wait on an outside event is not parked, but its members still rest', () => {
  const EVENT = { number: 4, sentence: 'event', onHold: true, onHoldUntil: { event: 'release 0.8.61 is served' } };
  const r = line('ida', { tasks: [EVENT, BUILT] });
  assert.equal(r.expected, null, 'an event hold parked the project');
  assert.match(r.text, /^no update expected for this project, since every unfinished task here is on hold or built and waiting/, r.text);
  // CONTROL: an open task beside it, and the overdue reading is back.
  const c = line('ida', { tasks: [EVENT, OPEN] });
  assert.match(c.text, /^older than the 4-hour rhythm/, c.text);
});
