'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#4273)

/**
 * kosmos#10704: the person accepts a built repeating task's build and its runs go on (tasks.acceptBuilt). It takes the
 * mark off and keeps the landed commit, the check results and the built notes; the chat records `build-accepted`.
 * clearBuilt, which says the work is NOT done, is the control: it drops the commit and the results.
 *
 * ⚠️ SANDBOX BOTH ROOTS BEFORE REQUIRING anything that reads them.
 *
 *   node --test engine/acceptbuild-10704.test.js
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

process.env.AGENT_WORKFORCE_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-acc-data-'));
process.env.AGENT_WORKFORCE_PROJECTS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-acc-proj-'));

const test = require('node:test');
const assert = require('node:assert/strict');
const projects = require('../engine/projects');
const tasks = require('../engine/tasks');
const taskchat = require('../engine/taskchat');
const { phrase } = require('./taskactphrase');

const stored = (id, n) => tasks.byNumber(projects.readAll().find((x) => x.id === id), n);
/* kosmos#10911: a report counts as fresh only when it is strictly later than the accept (beforeAcceptOf), and a report
   written in the same millisecond reads as the accepted build's, the safe side. A test that means "a report made after
   the accept" waits until the clock has passed the accept's own stamp, rather than hoping the two land a millisecond apart. */
function afterAccept(id, n) {
  const at = Date.parse(stored(id, n).buildAcceptedAt);
  assert.ok(Number.isFinite(at), 'CONTROL: the accept stamped buildAcceptedAt');
  // At most a millisecond on a clock that moves; a frozen clock fails here by name rather than as a test timeout.
  for (let i = 0; Date.now() <= at; i += 1) assert.ok(i < 1e8, 'the clock did not move past the accept');
}
const LANDED = { landedCommit: 'a'.repeat(40), landedRepo: '/tmp/repo.git', landedOnRemote: true, landedBy: 'ada', landedAt: '2026-12-10T10:00:00.000Z' };
const RESULTS = { doneWhenResults: [{ check: 1, met: true, how: 'node --test, 4 of 4', by: 'ada', at: '2026-12-10T10:01:00.000Z' }] };

/* A task, made to repeat when `repeat`, marked built by ada with a note, and given a landed commit and a check result. */
function builtTask({ repeat = true } = {}) {
  const p = projects.create({ name: 'Acc ' + Math.random().toString(36).slice(2) });
  const n = tasks.create(p.id, { sentence: 'Build the importer, then sync daily' }).number;
  if (repeat) tasks.setRepeat(p.id, n, { every: 'day', at: '08:00' });
  const out = tasks.setBuilt(p.id, n, { by: 'ada', note: 'the importer is built' });
  assert.equal(out.ok, true, JSON.stringify(out));
  projects.mutate(p.id, (x) => ({ ...x, tasks: x.tasks.map((t) => (t.number === n ? { ...t, ...LANDED, ...RESULTS } : t)) }));
  return { id: p.id, n };
}

test('#10704: accept takes the mark off and keeps the repeat, the commit, the results and the notes; control: clearBuilt drops them', () => {
  const { id, n } = builtTask();
  const out = tasks.acceptBuilt(id, n, { person: true });
  assert.equal(out.ok, true, JSON.stringify(out));
  assert.equal(out.changed, true);
  const t = stored(id, n);
  assert.equal('builtAt' in t, false, 'the mark is off, so it leaves Built');
  assert.equal('builtNote' in t, false);
  assert.deepEqual(t.repeat, { every: 'day', at: '08:00' }, 'it keeps repeating');
  assert.equal(t.landedCommit, LANDED.landedCommit, 'the commit stays');
  assert.equal(t.landedOnRemote, true);
  assert.deepEqual(t.doneWhenResults, RESULTS.doneWhenResults, 'the check results stay');
  assert.equal(tasks.builtNotesOf(t).length, 1, 'the built note stays in the history');
  assert.equal(Boolean(t.closedAt), false, 'still open');

  const ctl = builtTask();
  assert.equal(tasks.clearBuilt(ctl.id, ctl.n, { person: true }).changed, true);
  const c = stored(ctl.id, ctl.n);
  assert.equal('landedCommit' in c, false, 'CONTROL: clearBuilt drops the commit');
  assert.equal('doneWhenResults' in c, false, 'CONTROL: clearBuilt drops the results');
});

test('#10704: the chat records build-accepted by the person, never unbuilt; control: clearBuilt records unbuilt', () => {
  const { id, n } = builtTask();
  tasks.acceptBuilt(id, n, { person: true });
  const kinds = taskchat.read(id, n).map((e) => e.kind);
  const ev = taskchat.read(id, n).filter((e) => e.kind === 'build-accepted');
  assert.equal(ev.length, 1, JSON.stringify(kinds));
  assert.equal(ev[0].person, true);
  assert.equal(kinds.includes('unbuilt'), false, 'it does not read as "not done"');
  assert.equal(phrase(ev[0], () => null), 'You accepted the build; it keeps repeating');

  const ctl = builtTask();
  tasks.clearBuilt(ctl.id, ctl.n, { person: true });
  assert.ok(taskchat.read(ctl.id, ctl.n).some((e) => e.kind === 'unbuilt'), 'CONTROL: a clear records unbuilt');
});

test('#10704: refused unless the person; a one-off task; a closed task; an unmarked task changes nothing', () => {
  const a = builtTask();
  const agent = tasks.acceptBuilt(a.id, a.n, {});
  assert.equal(agent.ok, false);
  assert.match(agent.because, /only the person/);
  assert.ok(stored(a.id, a.n).builtAt, 'not the person: the mark stays');

  const one = builtTask({ repeat: false });
  const oneOff = tasks.acceptBuilt(one.id, one.n, { person: true });
  assert.equal(oneOff.ok, false);
  assert.match(oneOff.because, /does not repeat/);
  assert.ok(stored(one.id, one.n).builtAt, 'a one-off keeps its mark (it is accepted by marking it done)');

  const shut = builtTask();
  tasks.close(shut.id, shut.n, {});
  const closed = tasks.acceptBuilt(shut.id, shut.n, { person: true });
  assert.equal(closed.ok, false);
  assert.equal(closed.closed, true);

  const again = builtTask();
  assert.equal(tasks.acceptBuilt(again.id, again.n, { person: true }).changed, true);
  const second = tasks.acceptBuilt(again.id, again.n, { person: true });
  assert.equal(second.ok, true);
  assert.equal(second.changed, false, 'no mark: nothing to accept');
  assert.equal(taskchat.read(again.id, again.n).filter((e) => e.kind === 'build-accepted').length, 1, 'and nothing recorded twice');

  const none = tasks.acceptBuilt(again.id, 999, { person: true });
  assert.equal(none.ok, false);
  assert.match(none.because, /no task by that number/);
});

test('#10704: after an accept, an agent can mark the next build and the person accept it again', () => {
  const { id, n } = builtTask();
  tasks.acceptBuilt(id, n, { person: true });
  assert.equal(tasks.setBuilt(id, n, { by: 'ada', note: 'the export is built too' }).ok, true);
  assert.ok(stored(id, n).builtAt, 'marked again');
  assert.equal(tasks.acceptBuilt(id, n, { person: true }).changed, true);
  assert.equal(taskchat.read(id, n).filter((e) => e.kind === 'build-accepted').length, 2);
  assert.ok(stored(id, n).repeat, 'still repeating');
});

test('#10704: a check met before the accept does not let the next bare mark through; a fresh report does', () => {
  const p = projects.create({ name: 'Acc gate ' + Math.random().toString(36).slice(2) });
  const n = tasks.create(p.id, { sentence: 'Sync the catalogue daily' }).number;
  tasks.setRepeat(p.id, n, { every: 'day', at: '08:00' });
  tasks.setDoneWhen(p.id, n, ['the import runs clean']);
  assert.deepEqual(stored(p.id, n).doneWhen, ['the import runs clean']);
  assert.equal(tasks.setCheckResult(p.id, n, 1, true, 'node --test, 4 of 4', { by: 'ada' }).changed, true);
  assert.equal(tasks.setBuilt(p.id, n, { by: 'ada' }).ok, true, 'CONTROL: every check met, so a bare mark goes through');
  assert.equal(tasks.acceptBuilt(p.id, n, { person: true }).changed, true);
  assert.equal(stored(p.id, n).doneWhenResults[0].met, true, 'the report stays on the task as its record');
  assert.deepEqual(tasks.checkCounts(stored(p.id, n)), { total: 1, reported: 0, met: 0 }, 'but it was about the accepted build');
  const bare = tasks.setBuilt(p.id, n, { by: 'ada' });
  assert.equal(bare.ok, false, JSON.stringify(bare));
  assert.equal(bare.needsNote, true);
  assert.match(bare.because, /the reports on it were about the build the person accepted/, 'the refusal says why');
  assert.equal(tasks.setBuilt(p.id, n, { by: 'ada', note: 'ran it again, clean' }).ok, true, 'with a note it goes through');
  tasks.acceptBuilt(p.id, n, { person: true });
  afterAccept(p.id, n);
  assert.equal(tasks.setCheckResult(p.id, n, 1, true, 'node --test, 4 of 4', { by: 'ada' }).changed, true, 'the same words again are a new report');
  assert.equal(tasks.setBuilt(p.id, n, { by: 'ada' }).ok, true, 'a report made after the accept counts');
});

test('#10704: a report with no time counts as the accepted build\'s', () => {
  const p = projects.create({ name: 'Acc notime ' + Math.random().toString(36).slice(2) });
  const n = tasks.create(p.id, { sentence: 'Sync the feed daily' }).number;
  tasks.setRepeat(p.id, n, { every: 'day', at: '08:00' });
  tasks.setDoneWhen(p.id, n, ['the feed syncs']);
  tasks.setBuilt(p.id, n, { by: 'ada', note: 'built' });
  projects.mutate(p.id, (x) => ({ ...x, tasks: x.tasks.map((t) => (t.number === n ? { ...t, doneWhenResults: [{ met: true, how: 'ran it', by: 'ada' }] } : t)) }));
  assert.deepEqual(tasks.checkCounts(stored(p.id, n)), { total: 1, reported: 1, met: 1 }, 'CONTROL: before the accept it counts');
  tasks.acceptBuilt(p.id, n, { person: true });
  assert.deepEqual(tasks.checkCounts(stored(p.id, n)), { total: 1, reported: 0, met: 0 });
  afterAccept(p.id, n);
  assert.equal(tasks.setCheckResult(p.id, n, 1, true, 'ran it', { by: 'ada' }).changed, true, 'the same words again are written');
  assert.deepEqual(tasks.checkCounts(stored(p.id, n)), { total: 1, reported: 1, met: 1 });
});

/* A repeating task with one done-when check whose stored report and accept time are set as given. */
function acceptedWith(report, buildAcceptedAt) {
  const p = projects.create({ name: 'Acc stamp ' + Math.random().toString(36).slice(2) });
  const n = tasks.create(p.id, { sentence: 'Sync the stock daily' }).number;
  tasks.setRepeat(p.id, n, { every: 'day', at: '08:00' });
  tasks.setDoneWhen(p.id, n, ['the stock syncs']);
  projects.mutate(p.id, (x) => ({ ...x, tasks: x.tasks.map((t) => (t.number === n ? { ...t, doneWhenResults: [report], buildAcceptedAt } : t)) }));
  return { id: p.id, n };
}

test('#10704: a report made before the accept and set aside by a replaced file gets the accept refusal, not the replaced-file one', () => {
  const { id, n } = acceptedWith({ met: true, how: 'ran it', by: 'ada', at: '2026-12-10T11:00:00.000Z', replaced: { name: 'old.csv', at: '2026-12-10T11:30:00.000Z' } }, '2026-12-10T12:00:00.000Z');
  const bare = tasks.setBuilt(id, n, { by: 'ada' });
  assert.equal(bare.ok, false, JSON.stringify(bare));
  assert.match(bare.because, /the reports on it were about the build the person accepted/);
  assert.doesNotMatch(bare.because, /old\.csv/, 'it names no file the next build never had');
  const ctl = acceptedWith({ met: true, how: 'ran it', by: 'ada', at: '2026-12-10T11:00:00.000Z', replaced: { name: 'old.csv', at: '2026-12-10T11:30:00.000Z' } }, undefined);
  assert.match(tasks.setBuilt(ctl.id, ctl.n, { by: 'ada' }).because, /old\.csv/, 'CONTROL: with no accept, the replaced-file refusal names the file');
});

test('#10704: times are compared as times: a stamp without milliseconds half a second before the accept is before it', () => {
  const { id, n } = acceptedWith({ met: true, how: 'ran it', by: 'ada', at: '2026-12-10T12:00:00Z' }, '2026-12-10T12:00:00.500Z');
  assert.deepEqual(tasks.checkCounts(stored(id, n)), { total: 1, reported: 0, met: 0 });
  const after = acceptedWith({ met: true, how: 'ran it', by: 'ada', at: '2026-12-10T12:00:01Z' }, '2026-12-10T12:00:00.500Z');
  assert.deepEqual(tasks.checkCounts(stored(after.id, after.n)), { total: 1, reported: 1, met: 1 }, 'CONTROL: one after it counts');
});
