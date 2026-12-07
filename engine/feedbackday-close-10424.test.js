'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/* kosmos#10424: a task an agent closed, or closed as replaced, through the close route counts in its `kosmos feedback day`.
   Real closes (engine/tasks.js close) into a sandboxed store, read back by the day summary's own readers. */

const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
process.env.AGENT_WORKFORCE_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-fd10424-data-'));
process.env.AGENT_WORKFORCE_PROJECTS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-fd10424-proj-'));

const test = require('node:test');
const assert = require('node:assert/strict');
const projects = require('./projects');
const tasks = require('./tasks');
const taskchat = require('./taskchat');
const day = require('./feedbackday');
const fb = require('./feedback');

const TODAY = fb.dateKey(new Date());
function summary(name) {
  return day.digest({ name, date: TODAY, readLog: () => ({ ok: true, rows: [] }), readNotesFile: () => '', readThread: () => [],
    isGuide: () => false, replyChannel: () => null }).join('\n');
}
function project() {
  const p = projects.create({ name: 'Close ' + Math.random().toString(36).slice(2, 8) });
  const make = (s) => tasks.create(p.id, { sentence: s }).number;
  return { id: p.id, make };
}

test('#10424: a close and a close as replaced by the agent both count, each said as what it was', () => {
  const { id, make } = project();
  const a = make('Write the export');
  const b = make('Write the old export');
  tasks.close(id, a, { closedBy: 'dana' });
  tasks.close(id, b, { replacedBy: a, closedBy: 'dana' });
  const out = summary('dana');
  assert.match(out, new RegExp(' #' + a + ': closed$', 'm'), out);
  assert.match(out, new RegExp(' #' + b + ': closed as replaced$', 'm'), out);
  assert.equal(taskchat.read(id, a).find((r) => r.kind === 'closed').by, 'dana', 'the closed row names its closer');
});

test('#10424: a task closed as never run in one step is said so', () => {
  const { id, make } = project();
  const t = make('Not needed');
  tasks.close(id, t, { notRun: true, closedBy: 'jo' });
  assert.match(summary('jo'), new RegExp(' #' + t + ': closed as not run$', 'm'));
});

test('#10424: a day whose only work was a close is a day (hadDay, which the feedback nudge reads)', () => {
  const { id, make } = project();
  const none = { readThread: () => [], readLog: () => ({ ok: true, rows: [] }), readNotesFile: () => '', replyChannel: () => null };
  assert.equal(day.hadDay({ names: ['kai'], ...none }), false, 'CONTROL: no work is no day');
  tasks.close(id, make('Closed by kai'), { closedBy: 'kai' });
  assert.equal(day.hadDay({ names: ['kai'], ...none }), true);
});

test('#10424: a closed task marked never run later by the agent counts as not-run', () => {
  const { id, make } = project();
  const t = make('Closed, then marked never run');
  tasks.close(id, t, {});
  tasks.close(id, t, { notRun: true, closedBy: 'ivy' });
  assert.match(summary('ivy'), new RegExp(' #' + t + ': not-run$', 'm'));
});

test('#10424: a close with no options (the bulk route and the Assigner call it so) names nobody', () => {
  const { id, make } = project();
  const t = make('Closed in bulk');
  tasks.close(id, t);
  assert.ok(!('by' in taskchat.read(id, t).find((r) => r.kind === 'closed')));
});

test('#10424: a task closed earlier and marked replaced later by the agent counts as replaced', () => {
  const { id, make } = project();
  const a = make('Keep this');
  const b = make('Close then replace');
  tasks.close(id, b, {});
  tasks.close(id, b, { replacedBy: a, closedBy: 'erin' });
  const out = summary('erin');
  assert.match(out, new RegExp(' #' + b + ': replaced$', 'm'), out);
});

test('#10424: a close by the person (no closer), or by another agent, is not this agent\'s', () => {
  const { id, make } = project();
  const a = make('Closed on the screen');
  const b = make('Closed by a colleague');
  tasks.close(id, a, {});
  tasks.close(id, b, { closedBy: 'eli' });
  assert.ok(!('by' in taskchat.read(id, a).find((r) => r.kind === 'closed')), 'a close with no closer names nobody');
  assert.match(summary('fay'), /Tasks you changed today: none\./);
  assert.ok(!new RegExp(' #' + a + ':').test(summary('eli')), 'the person\'s close in the same project went to the colleague');
  assert.match(summary('eli'), new RegExp(' #' + b + ': closed$', 'm'), 'CONTROL: the colleague\'s own day has it');
});

test('#10424: a part closed by a caller only a pane claim named (by, no closedBy) credits nobody\'s day', () => {
  const { id, make } = project();
  const t = make('One part');
  const ids = tasks.partsOf(tasks.byNumber(projects.readAll().find((x) => x.id === id), t)).map((p) => p.id);
  assert.equal(tasks.setPartClosed(id, t, ids[0], new Date().toISOString(), { by: 'quin' }).ok, true);
  const rows = taskchat.read(id, t);
  assert.ok(rows.some((r) => r.kind === 'part-closed'), 'the fixture closed the part');
  assert.ok(!rows.filter((r) => r.kind === 'part-closed' || r.kind === 'closed').some((r) => 'by' in r), 'a pane claim was credited with a close');
  assert.match(summary('quin'), /Tasks you changed today: none\./, 'a pane claim was counted in its agent\'s day');
});

test('#10424: a subtask closed with its parent names the same closer', () => {
  const { id, make } = project();
  const parent = make('The parent');
  const child = tasks.create(id, { sentence: 'The child', parent }).number;
  tasks.setBuilt(id, child, { by: 'gus', note: 'done' });
  const r = tasks.close(id, parent, { closedBy: 'gus', withBuilt: true });
  assert.deepEqual(r.closedWith, [child], 'the fixture closed the child with its parent');
  assert.equal(taskchat.read(id, child).find((x) => x.kind === 'closed').by, 'gus');
});

test('#10424: closing a task\'s last part counts as the agent\'s close of the task; putting a part back names nobody', () => {
  const { id, make } = project();
  const t = make('Two parts');
  assert.equal(tasks.addPart(id, t, { sentence: 'the second half' }).ok, true);
  const ids = tasks.partsOf(tasks.byNumber(projects.readAll().find((x) => x.id === id), t)).map((p) => p.id);
  assert.equal(ids.length, 2, 'the fixture has two parts');
  assert.equal(tasks.setPartClosed(id, t, ids[0], new Date().toISOString(), { by: 'hal', closedBy: 'hal' }).ok, true);
  assert.equal(tasks.setPartClosed(id, t, ids[1], new Date().toISOString(), { by: 'hal', closedBy: 'hal' }).ok, true);
  const rows = taskchat.read(id, t);
  assert.equal(rows.find((r) => r.kind === 'closed').by, 'hal', 'the closed row from the last part names its closer');
  assert.match(summary('hal'), new RegExp(' #' + t + ': part-closed, closed$', 'm'));
  tasks.setPartClosed(id, t, ids[1], null, { by: 'hal', closedBy: 'hal' });
  assert.ok(!taskchat.read(id, t).filter((r) => r.kind === 'reopened' || r.kind === 'part-reopened').some((r) => 'by' in r), 'a reopen named its agent');
});

/* Review 5: the closer comes from the routes, which these engine tests do not run; pin that both still pass it. */
test('#10424: the close route passes its token agent as closedBy, and the part route its caller as by', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.match(src, /tasks\.close\(id, taskAct\[2\], \{[^}]*closedBy: actor \}\)/, 'the close route no longer names its closer');
  assert.match(src, /tasks\.setPartClosed\(id, partAct\[2\], partAct\[3\], [^;]*\{ by: changedBy, closedBy: closedByToken \}\)/, 'the part route no longer names its closer');
  assert.match(src, /closedByToken = changedBy && c\.byToken \? changedBy : null;/, 'the part route credits a pane claim as a closer');
  assert.match(src, /actor = who\.card \? who\.card\.sessionName : null;/, 'the close route\'s actor is no longer the token\'s card');
});
