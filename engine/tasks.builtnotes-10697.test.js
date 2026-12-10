'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#10697 (feedback): a task keeps every built note, newest first, not only the last; and a check reported met can
 * carry one file, kept with the check's report.
 *
 * ⚠️ SANDBOX BOTH ROOTS BEFORE REQUIRING anything that reads them.
 *
 *   node --test engine/tasks.builtnotes-10697.test.js
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-builtnotes-data-'));
const PROJ = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-builtnotes-proj-'));
process.env.AGENT_WORKFORCE_DATA = DATA;
process.env.AGENT_WORKFORCE_PROJECTS = PROJ;

const test = require('node:test');
const assert = require('node:assert/strict');
const projects = require('../engine/projects');
const tasks = require('../engine/tasks');
const tasklist = require('../engine/tasklist');
const taskchat = require('../engine/taskchat');

test.after(() => {
  fs.rmSync(DATA, { recursive: true, force: true });
  fs.rmSync(PROJ, { recursive: true, force: true });
});

const project = () => projects.create({ name: 'Notes ' + Math.random().toString(36).slice(2) }).id;
const stored = (id, n) => tasks.byNumber(projects.readAll().find((x) => x.id === id), n);
const status = (fn) => { try { fn(); } catch (e) { return [e.status || 400, e.message]; } return [200, '']; };
const FILE = { id: 'ab'.repeat(12), name: 'shot.png', type: 'image/png', size: 1234, kind: 'image' };

test('building twice keeps both notes, newest first, and builtNote is still the latest', () => {
  const id = project();
  const n = tasks.create(id, { sentence: 'Ship it' }).number;
  assert.equal(tasks.setBuilt(id, n, { by: 'mara', note: 'first pass: the page loads' }).ok, true);
  assert.equal(tasks.setBuilt(id, n, { by: 'mara', note: 'second pass: fixed the phone layout' }).ok, true);
  const t = stored(id, n);
  assert.equal(t.builtNote, 'second pass: fixed the phone layout', 'the latest note is read where it always was');
  assert.deepEqual(t.builtNotes.map((e) => e.note), ['second pass: fixed the phone layout', 'first pass: the page loads']);
  assert.ok(t.builtNotes.every((e) => e.by === 'mara' && typeof e.at === 'string'));
  assert.equal(t.builtNotes[0].at, t.builtAt, 'the newest is the current mark');
});

test('task show lists the earlier note once, and a task built once lists none', () => {
  const id = project();
  const n = tasks.create(id, { sentence: 'Ship it', doneWhen: ['the page loads', 'it works on a phone'] }).number;
  const show = () => tasklist.showLines({ tasks: [{ ...stored(id, n), projectId: id, isClosed: false }] }, n, id).lines.join('\n');
  tasks.setBuilt(id, n, { by: 'mara', note: 'only pass' });
  assert.match(show(), /only pass/, 'control: the note is shown');
  assert.doesNotMatch(show(), /Earlier built notes/, 'built once: nothing earlier');
  tasks.setBuilt(id, n, { by: 'otto', note: 'second pass' });
  const text = show();
  assert.match(text, /Earlier built notes, newest first:\n {2}[^\n]*, by "?mara"?:\n[^\n]*only pass/);
  assert.equal(text.split('second pass').length - 1, 1, 'the current note is not said twice');
  // A check's file is named under its report; a check without one says nothing of a file.
  tasks.setCheckResult(id, n, 1, true, 'opened it', { by: 'mara', file: FILE });
  tasks.setCheckResult(id, n, 2, true, 'opened it on a phone', { by: 'mara' });
  const checks = show();
  assert.match(checks, /says met: "opened it"[^\n]*\n {7}with "?shot\.png"? as its proof/);
  assert.equal(checks.split('as its proof').length - 1, 1, 'only the check with a file names one');
});

test('a mark with no note, a correction and taking the mark off all keep the notes', () => {
  const id = project();
  const n = tasks.create(id, { sentence: 'Ship it' }).number;
  tasks.setBuilt(id, n, { by: 'mara', note: 'one' });
  tasks.setBuilt(id, n, { by: 'mara', waitingOn: 'review' });   // a correction of the wait keeps the note, adds none
  assert.deepEqual(stored(id, n).builtNotes.map((e) => e.note), ['one'], 'a correction lists nothing new');
  tasks.setBuilt(id, n, { by: 'otto', note: 'two' });
  tasks.clearBuilt(id, n, { by: 'otto' });
  const t = stored(id, n);
  assert.equal(t.builtAt, undefined, 'the mark is off');
  assert.deepEqual(t.builtNotes.map((e) => e.note), ['two', 'one'], 'its notes stay, as its activity does');
  tasks.setBuilt(id, n, { by: 'otto', note: 'three' });
  assert.deepEqual(stored(id, n).builtNotes.map((e) => e.note), ['three', 'two', 'one']);
});

test('a task marked before the list existed starts the list with its one note', () => {
  const id = project();
  const n = tasks.create(id, { sentence: 'Ship it' }).number;
  tasks.setBuilt(id, n, { by: 'mara', note: 'old note' });
  // As an older board left it: the note, no list.
  projects.mutate(id, (p) => ({ ...p, tasks: p.tasks.map((x) => { if (x.number !== n) return x; const { builtNotes, ...rest } = x; void builtNotes; return rest; }) }));
  assert.equal(stored(id, n).builtNotes, undefined, 'control: the list is gone');
  tasks.setBuilt(id, n, { by: 'otto', note: 'new note' });
  assert.deepEqual(stored(id, n).builtNotes.map((e) => e.note), ['new note', 'old note']);
});

test('the list is capped, newest kept', () => {
  const id = project();
  const n = tasks.create(id, { sentence: 'Ship it' }).number;
  for (let i = 1; i <= tasks.BUILT_NOTES_KEEP + 3; i++) tasks.setBuilt(id, n, { by: i % 2 ? 'mara' : 'otto', note: 'pass ' + i });
  const notes = stored(id, n).builtNotes.map((e) => e.note);
  assert.equal(notes.length, tasks.BUILT_NOTES_KEEP);
  assert.equal(notes[0], 'pass ' + (tasks.BUILT_NOTES_KEEP + 3));
  assert.ok(!notes.includes('pass 1'), 'the oldest went');
});

test('a met check keeps its file; a check without one reads as before', () => {
  const id = project();
  const n = tasks.create(id, { sentence: 'Ship it', doneWhen: ['the page loads', 'it works on a phone'] }).number;
  tasks.setCheckResult(id, n, 1, true, 'opened it in a browser', { by: 'mara', file: FILE });
  tasks.setCheckResult(id, n, 2, true, 'opened it on a phone', { by: 'mara' });
  const rs = tasks.checkResultsOf(stored(id, n));
  assert.deepEqual(rs[0].file, FILE);
  assert.equal('file' in rs[1], false, 'a check without a file has no file field');
  // Reporting the other check again keeps check 1's file (every report is rewritten through checkResultsOf).
  tasks.setCheckResult(id, n, 2, true, 'opened it on a second phone', { by: 'mara' });
  assert.deepEqual(tasks.checkResultsOf(stored(id, n))[0].file, FILE, 'a neighbour report does not drop the file');
  // Reporting check 1 again without a file replaces the report, file and all.
  tasks.setCheckResult(id, n, 1, true, 'opened it again', { by: 'mara' });
  assert.equal('file' in tasks.checkResultsOf(stored(id, n))[0], false);
});

test('the same words again with a file is a new report; without one it is unchanged', () => {
  const id = project();
  const n = tasks.create(id, { sentence: 'Ship it', doneWhen: ['the page loads'] }).number;
  assert.equal(tasks.setCheckResult(id, n, 1, true, 'looked', { by: 'mara' }).changed, true);
  assert.equal(tasks.setCheckResult(id, n, 1, true, 'looked', { by: 'mara' }).changed, false, 'control: same words, no write');
  assert.equal(tasks.setCheckResult(id, n, 1, true, 'looked', { by: 'mara', file: FILE }).changed, true, 'a file is new');
  assert.equal(tasks.setCheckResult(id, n, 1, true, 'looked', { by: 'mara' }).changed, true, 'dropping the file is a change too');
});

test('only a met check carries a file, and only a well-formed one', () => {
  const id = project();
  const n = tasks.create(id, { sentence: 'Ship it', doneWhen: ['the page loads'] }).number;
  const [code, msg] = status(() => tasks.setCheckResult(id, n, 1, false, 'it does not', { by: 'mara', file: FILE }));
  assert.equal(code, 400); assert.match(msg, /only a check reported met can carry a file/);
  for (const bad of [{ ...FILE, id: 'nothex' }, { ...FILE, name: '../x' }, { ...FILE, name: 'a\nb' }, 'shot.png']) {
    assert.equal(status(() => tasks.setCheckResult(id, n, 1, true, 'looked', { by: 'mara', file: bad }))[0], 400, JSON.stringify(bad));
  }
  assert.equal(stored(id, n).doneWhenResults, undefined, 'nothing was written by a refusal');
  // A stored file that is not well formed reads as none (checkResultsOf), and an unmet report never shows one.
  projects.mutate(id, (p) => ({ ...p, tasks: p.tasks.map((x) => (x.number === n ? { ...x, doneWhenResults: [{ met: false, how: 'no', by: 'mara', file: FILE }] } : x)) }));
  assert.equal('file' in tasks.checkResultsOf(stored(id, n))[0], false);
});

const showOf = (id, n) => tasklist.showLines({ tasks: [{ ...stored(id, n), projectId: id, isClosed: false }] }, n, id).lines.join('\n');

test('the same mark again after new input moves builtAt, and its note is still the current one, said once', async () => {
  const id = project();
  const n = tasks.create(id, { sentence: 'Ship it' }).number;
  tasks.setBuilt(id, n, { by: 'rex', note: 'first cut' });
  const was = stored(id, n).builtAt;
  await new Promise((r) => setTimeout(r, 5));
  tasks.say(id, n, 'please also cover the phone', { person: true });
  await new Promise((r) => setTimeout(r, 5));
  const r = tasks.setBuilt(id, n, { by: 'rex', note: 'first cut' });
  assert.equal(r.sameAgain, true, 'control: this is the kosmos#9945 same-mark-again path');
  const t = stored(id, n);
  assert.notEqual(t.builtAt, was, 'control: the mark was restamped');
  assert.deepEqual(t.builtNotes.map((e) => [e.note, e.at]), [['first cut', t.builtAt]], 'one entry, moved with the mark');
  assert.doesNotMatch(showOf(id, n), /Earlier built notes/, 'not listed as an earlier note of itself');
});

test('a correction of the wait leaves the current note current', () => {
  const id = project();
  const n = tasks.create(id, { sentence: 'Ship it' }).number;
  tasks.setBuilt(id, n, { by: 'mara', note: 'one' });
  tasks.setBuilt(id, n, { by: 'mara', waitingOn: 'review' });
  const t = stored(id, n);
  assert.equal(t.builtNotes[0].at, t.builtAt);
  assert.doesNotMatch(showOf(id, n), /Earlier built notes/);
});

test('an incomplete upload stays marked on the check; a name with a backslash is refused in words', () => {
  const id = project();
  const n = tasks.create(id, { sentence: 'Ship it', doneWhen: ['the page loads'] }).number;
  tasks.setCheckResult(id, n, 1, true, 'looked', { by: 'mara', file: { ...FILE, incomplete: true } });
  assert.equal(tasks.checkResultsOf(stored(id, n))[0].file.incomplete, true);
  tasks.setCheckResult(id, n, 1, true, 'looked again', { by: 'mara', file: FILE });
  assert.equal('incomplete' in tasks.checkResultsOf(stored(id, n))[0].file, false, 'control: a whole file is not marked');
  assert.match(status(() => tasks.setCheckResult(id, n, 1, true, 'looked', { by: 'mara', file: { ...FILE, name: 'a\\b.png' } }))[1], /backslash/);
});

test('the check report in the task history names the file by id and name, as plain values', () => {
  const id = project();
  const n = tasks.create(id, { sentence: 'Ship it', doneWhen: ['the page loads'] }).number;
  tasks.setCheckResult(id, n, 1, true, 'looked', { by: 'mara', file: FILE });
  const row = taskchat.read(id, n).filter((r) => r && r.kind === 'check-reported').pop();
  assert.ok(row, 'control: the report was recorded');
  assert.equal(row.fileId, FILE.id);
  assert.equal(row.fileName, FILE.name);
  assert.equal(JSON.stringify(row).includes('[object Object]'), false);
});
