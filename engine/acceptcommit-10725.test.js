'use strict';
require('../test-support/tmpscope'); // required first in every suite file (#9104)
/* kosmos#10725 part 2, through the engine: after the person accepts a repeating task's build (kosmos#10704), the kept commit
 * reads as the accepted build's in task show until a later build sends a commit of its own. A next mark with no commit, or
 * with the same commit again, keeps it the accepted build's (setBuilt keeps when it was recorded); a new commit reads as
 * before. CONTROL: a marked task sent its own commit again records the time anew, as before this change.
 *
 *   node --test engine/acceptcommit-10725.test.js
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

process.env.AGENT_WORKFORCE_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-acceptcommit-data-'));
process.env.AGENT_WORKFORCE_PROJECTS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-acceptcommit-proj-'));

const test = require('node:test');
const assert = require('node:assert/strict');
const projects = require('./projects');
const tasks = require('./tasks');
const tasklist = require('./tasklist');

const SHA = 'a'.repeat(40);
const OTHER = 'c'.repeat(40);
const REPO = path.join(os.tmpdir(), 'some-repo', '.git');

function freshTask() {
  const p = projects.create({ name: 'Accept commit ' + Math.random().toString(36).slice(2), agents: ['rex'] });
  const n = tasks.create(p.id, { sentence: 'Sync hourly', who: 'rex' }).number;
  tasks.setRepeat(p.id, n, require('./taskrepeat').fromWords('day', { at: '09:00' }), { person: true });
  return { id: p.id, n };
}
const stored = (id, n) => tasks.byNumber(projects.readAll().find((x) => x.id === id), n);
const mark = (id, n, commit) => {
  const r = tasks.setBuilt(id, n, { by: 'rex', note: 'built', ...(commit ? { commit: { sha: commit, repo: REPO, onRemote: true } } : {}) });
  assert.equal(r.ok, true, JSON.stringify(r));
};
const commitLine = (id, n) => tasklist.showLines({ tasks: [stored(id, n)] }, n, id).lines.find((l) => /Commit/.test(l)) || '';
const wait = () => { const until = Date.now() + 5; while (Date.now() < until) { /* a later millisecond for the next stamp */ } };

test('accept, then a mark with no commit: the commit stays the accepted build\'s', () => {
  const { id, n } = freshTask();
  mark(id, n, SHA);
  assert.doesNotMatch(commitLine(id, n), /accepted/, 'CONTROL: before any accept, the commit reads as before: ' + commitLine(id, n));
  wait();
  assert.ok(tasks.acceptBuilt(id, n, { person: true }).changed);
  assert.match(commitLine(id, n), /; the build the person accepted$/, commitLine(id, n));
  wait();
  mark(id, n, null);
  assert.match(commitLine(id, n), /; the build the person accepted$/, 'a next mark with no commit keeps it the accepted build\'s');
});

test('accept, then the same commit sent again: still the accepted build\'s (its record time kept)', () => {
  const { id, n } = freshTask();
  mark(id, n, SHA);
  const recorded = stored(id, n).landedAt;
  wait();
  assert.ok(tasks.acceptBuilt(id, n, { person: true }).changed);
  wait();
  mark(id, n, SHA);
  assert.equal(stored(id, n).landedAt, recorded, 'the same commit keeps when it was recorded');
  assert.match(commitLine(id, n), /; the build the person accepted$/, commitLine(id, n));
});

test('accept, then a new commit: reads as the new build\'s, as before', () => {
  const { id, n } = freshTask();
  mark(id, n, SHA);
  const recorded = stored(id, n).landedAt;
  wait();
  assert.ok(tasks.acceptBuilt(id, n, { person: true }).changed);
  wait();
  mark(id, n, OTHER);
  assert.notEqual(stored(id, n).landedAt, recorded, 'a new commit is recorded anew');
  assert.match(commitLine(id, n), new RegExp(OTHER), 'premise: the new commit is the one shown');
  assert.doesNotMatch(commitLine(id, n), /accepted/);
});

test('CONTROL: a marked task sent its own commit again (no accept) records the time anew, as before this change', () => {
  const { id, n } = freshTask();
  mark(id, n, SHA);
  const first = stored(id, n).landedAt;
  wait();
  const r = tasks.setBuilt(id, n, { by: 'rex', note: 'built again, a new note', commit: { sha: SHA, repo: REPO, onRemote: true } });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.notEqual(stored(id, n).landedAt, first, 'a marked task\'s re-send is unchanged by this card');
});
