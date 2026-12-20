'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#11569: the wake reminder says what a task's built mark means for the holder told, in the idle nudge's words
 * (agentnudge.markFacts and markedLine), so a holder does not open the task to find out.
 *
 *   node --test engine/taskwake-built-11569.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const fs = require('node:fs');
const nodePath = require('node:path');

process.env.AGENT_WORKFORCE_PROJECTS = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'aw-wakebuilt-'));
process.env.AGENT_WORKFORCE_DATA = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'aw-wakebuilt-data-'));
process.env.AGENT_WORKFORCE_LAUNCH = nodePath.join(process.env.AGENT_WORKFORCE_DATA, 'launch-jobs');   // never this computer's real launch jobs
process.on('exit', () => {
  for (const d of [process.env.AGENT_WORKFORCE_PROJECTS, process.env.AGENT_WORKFORCE_DATA]) {
    try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* best effort */ }
  }
});

const projects = require('./projects');
const tasks = require('./tasks');
const taskwake = require('./taskwake');
const nudge = require('./agentnudge');
const fleet = require('../test-support/fleet');

function world(names) {
  const board = fleet.install(names.map((n) => fleet.agent(n, { state: 'idle' })), { strict: false });
  let roster;
  try { roster = names.map((n) => ({ ...board.card(n) })); } finally { board.restore(); }
  const typed = [];
  return {
    roster, typed,
    o: (projs) => ({
      projects: projs, roster, now: Date.now(), allowed: true, limit: { on: false }, sent: [], book: new Map(), idleSeen: new Map(),
      idleSince: () => Date.now() - 120e3, deliver: (s, text) => { typed.push({ s, text }); return { state: 'placed' }; }, DELIVERY: { PLACED: 'placed', UNCONFIRMED: 'unconfirmed' },
    }),
  };
}
const only = (p) => projects.readAll().filter((x) => x.id === p.id);

/* A task ann and bo hold, its wake set by ann and come. `mark` marks it built by that holder first. */
function shared(name, { mark = null, sentence = 'Ship the venue list', boPart = 'Book the caterer' } = {}) {
  const p = projects.create({ name });
  for (const a of ['ann', 'bo']) projects.addAgent(p.id, a);
  const t = tasks.create(p.id, { sentence, who: 'ann' });
  tasks.addPart(p.id, t.number, { sentence: boPart, who: 'bo' });
  if (mark === 'person') tasks.setBuilt(p.id, t.number, { person: true, note: 'done here' });
  else if (mark === 'nobody') tasks.setBuilt(p.id, t.number, { by: null, note: 'done here' });
  else if (mark) tasks.setBuilt(p.id, t.number, { by: mark, note: 'done here' });
  tasks.setWake(p.id, t.number, { kind: 'at', at: Date.now() + 1000 }, { by: 'ann' });
  const setAt = tasks.byNumber(only(p)[0], t.number).wake.setAt;
  tasks.saveWakeMet(p.id, t.number, setAt, { at: new Date().toISOString(), words: 'the time came' });
  return { p, n: t.number };
}
function told(p) {
  const w = world(['ann', 'bo']);
  taskwake.sweep(w.o(only(p)));
  assert.equal(w.typed.length, 1, 'one holder told');
  return w.typed[0];
}

test('#11569 a colleague\'s mark: the wake line says it, in the idle nudge\'s exact words for the same holder', () => {
  const { p, n } = shared('Colleague', { mark: 'bo' });
  const line = told(p);
  assert.equal(line.s, 'ann', 'the agent that set the wake is told');
  assert.match(line.text, /It is already marked built by bo/);
  assert.match(line.text, /that mark covers only bo/);
  const part = nudge.openParts('ann', only(p)).find((x) => x.n === n);
  assert.ok(part && part.marked, 'fixture: the idle nudge sees the mark for ann');
  const words = nudge.markedLine(part.marked, p.id, n, { forWake: true });
  assert.ok(words && line.text.includes(words), 'the same sentence as the idle nudge:\n' + line.text + '\n' + words);
  assert.ok(nudge.nudgeText(part).includes(nudge.markedLine(part.marked, p.id, n)), 'CONTROL: the idle nudge carries the sentence itself');
  assert.equal(nudge.markedLine(part.marked, p.id, n).replace(' and Kosmos stops nudging you about it', ''), words, 'they differ only by the idle nudge\'s promise');
  assert.doesNotMatch(line.text, /stops nudging/, 'the wake does not promise what the idle nudge does');
});

test('#11569 the holder\'s own mark says so; no mark says nothing', () => {
  const own = shared('Own', { mark: 'ann' });
  const line = told(own.p);
  assert.match(line.text, /You marked it built \([^)]+\), so this is about why the wake was set, not about doing the work again\./);
  assert.doesNotMatch(line.text, /already marked built by/);
  const none = shared('None');
  assert.doesNotMatch(told(none.p).text, /marked it built|marked built/, 'CONTROL: no mark, no sentence');
});

test('#11569 a repeating task, or a tell with no task snapshot, adds nothing', () => {
  const { p, n } = shared('Plain', { mark: 'bo' });
  const item = taskwake.owed(only(p)).find((x) => x.n === n);
  assert.ok(taskwake.tellText(item, null, 'ann').includes('marked built by bo'), 'CONTROL');
  assert.doesNotMatch(taskwake.tellText({ ...item, task: undefined }, null, 'ann'), /marked built/);
  assert.doesNotMatch(taskwake.tellText({ ...item, task: { ...item.task, repeat: { every: 'day' } } }, null, 'ann'), /marked built/);
  assert.doesNotMatch(taskwake.tellText(item, null), /marked built/, 'no card and no holder named: nobody to say it about');
});

test('#11569 the person\'s mark covers everyone; an unnamed mark covers nobody, in the nudge\'s words', () => {
  const person = shared('Person', { mark: 'person' });
  assert.equal(tasks.byNumber(only(person.p)[0], person.n).builtFreesAll, true, 'fixture: the person marked it');
  const line = told(person.p);
  assert.match(line.text, /It is already marked built \([^)]+\), and that mark covers everyone on it, so this is about why the wake was set, not about doing the work again\./);
  assert.doesNotMatch(line.text, /You marked it built/);
  const nobody = shared('Nobody', { mark: 'nobody' });
  const t = tasks.byNumber(only(nobody.p)[0], nobody.n);
  assert.ok(t.builtAt && !t.builtFreesAll && !(t.builtWho || []).length, 'fixture: a mark with no name');
  const said = told(nobody.p).text;
  assert.match(said, /the mark carries no name, so it covers nobody/);
  const part = nudge.openParts('ann', only(nobody.p)).find((x) => x.n === nobody.n);
  assert.ok(said.includes(nudge.markedLine(part.marked, nobody.p.id, nobody.n, { forWake: true })), 'the same sentence as the idle nudge');
});

test('#11569 nobody holds a part: the setter told hears who marked it, not the sentence about a part it does not have', () => {
  const p = projects.create({ name: 'Unheld' });
  for (const a of ['ann', 'bo']) projects.addAgent(p.id, a);
  const t = tasks.create(p.id, { sentence: 'Watch the venue reply' });
  assert.equal(tasks.partsOf(tasks.byNumber(only(p)[0], t.number)).filter((x) => x && x.who && !x.closedAt).length, 0, 'fixture: no holder');
  tasks.setBuilt(p.id, t.number, { by: 'bo', note: 'replied' });
  tasks.setWake(p.id, t.number, { kind: 'at', at: Date.now() + 1000 }, { by: 'ann' });
  tasks.saveWakeMet(p.id, t.number, tasks.byNumber(only(p)[0], t.number).wake.setAt, { at: new Date().toISOString(), words: 'the time came' });
  const item = taskwake.owed(only(p)).find((x) => x.n === t.number);
  assert.deepEqual(item.holders, ['ann'], 'fixture: the setter is the one told');
  assert.ok(item.task.builtAt && (item.task.builtWho || []).includes('bo'), 'fixture: bo marked it');
  const text = taskwake.tellText(item, null, 'ann');
  assert.match(text, /It is already marked built by bo \([^)]+\), so this is about why the wake was set, not about doing the work again\./);
  assert.doesNotMatch(text, /your own part|mark it yourself/);
});

test('#11569 the setter told when nobody holds a part still hears its own mark; open checks are named, not called done', () => {
  const p = projects.create({ name: 'OwnUnheld' });
  for (const a of ['ann', 'bo']) projects.addAgent(p.id, a);
  const t = tasks.create(p.id, { sentence: 'Watch the courier', doneWhen: ['the courier confirms', 'the invoice is filed'] });
  assert.equal((tasks.byNumber(only(p)[0], t.number).doneWhen || []).length, 2, 'fixture: two checks');
  tasks.setBuilt(p.id, t.number, { by: 'ann', note: 'sent; invoice left' });
  tasks.setWake(p.id, t.number, { kind: 'at', at: Date.now() + 1000 }, { by: 'ann' });
  tasks.saveWakeMet(p.id, t.number, tasks.byNumber(only(p)[0], t.number).wake.setAt, { at: new Date().toISOString(), words: 'the time came' });
  const item = taskwake.owed(only(p)).find((x) => x.n === t.number);
  assert.deepEqual(item.holders, ['ann'], 'fixture: nobody holds a part, so the setter is told');
  const text = taskwake.tellText(item, null, 'ann');
  assert.match(text, /You marked it built \([^)]+\)\. 2 of its done-when checks are not yet reported met\./);
  assert.doesNotMatch(text, /not about doing the work again/, 'checks are open, so the work is not called done');
});

test('#11569 checks reported met, or unmet and moved, are not counted as open', () => {
  const p = projects.create({ name: 'Checked' });
  for (const a of ['ann', 'bo']) projects.addAgent(p.id, a);
  const t = tasks.create(p.id, { sentence: 'Send the proofs', doneWhen: ['the printer confirms', 'the index is checked'] });
  const other = tasks.create(p.id, { sentence: 'Check the index' });
  tasks.setCheckResult(p.id, t.number, 1, true, 'the printer replied', { by: 'ann' });
  tasks.setBuilt(p.id, t.number, { by: 'ann', note: 'sent' });
  const wake = () => {
    tasks.setWake(p.id, t.number, { kind: 'at', at: Date.now() + 1000 }, { by: 'ann' });
    tasks.saveWakeMet(p.id, t.number, tasks.byNumber(only(p)[0], t.number).wake.setAt, { at: new Date().toISOString(), words: 'the time came' });
    return taskwake.tellText(taskwake.owed(only(p)).find((x) => x.n === t.number), null, 'ann');
  };
  assert.match(wake(), /You marked it built \([^)]+\)\. One of its done-when checks is not yet reported met\./, 'CONTROL: one met, one open');
  tasks.setCheckResult(p.id, t.number, 2, false, 'moved to its own task', { by: 'ann', movedTo: other.number });
  assert.equal(tasks.checkResultsOf(tasks.byNumber(only(p)[0], t.number))[1].movedTo, other.number, 'fixture: check 2 moved');
  assert.match(wake(), /You marked it built \([^)]+\), so this is about why the wake was set, not about doing the work again\./);
});

test('#11569 one holder, a colleague\'s mark: the plain marked sentence, without the idle nudge\'s promise', () => {
  const p = projects.create({ name: 'Single' });
  for (const a of ['ann', 'bo']) projects.addAgent(p.id, a);
  const t = tasks.create(p.id, { sentence: 'Pack the samples', who: 'ann' });
  tasks.setBuilt(p.id, t.number, { by: 'bo', note: 'packed mine' });
  tasks.setWake(p.id, t.number, { kind: 'at', at: Date.now() + 1000 }, { by: 'ann' });
  tasks.saveWakeMet(p.id, t.number, tasks.byNumber(only(p)[0], t.number).wake.setAt, { at: new Date().toISOString(), words: 'the time came' });
  const part = nudge.openParts('ann', only(p)).find((x) => x.n === t.number);
  assert.ok(part && part.marked && !part.marked.shared, 'fixture: one holder, so not the shared wording');
  const text = told(p).text;
  assert.match(text, /It is already marked built by bo, but that mark does not cover your own part\. If your part is done too, mark it yourself \(kosmos task built /);
  assert.doesNotMatch(text, /stops nudging/);
  assert.ok(nudge.nudgeText(part).includes('mark it yourself and Kosmos stops nudging you about it'), 'CONTROL: the idle nudge keeps its promise');
});

test('#11569 a record the mark facts cannot read drops only the sentence, never the reminder', () => {
  const { p, n } = shared('Broken', { mark: 'bo' });
  const item = taskwake.owed(only(p)).find((x) => x.n === n);
  assert.ok(!Object.keys(item).includes('task'), 'the task is not copied into sweep results');
  const bad = { ...item };
  Object.defineProperty(bad, 'task', { value: { ...item.task, get parts() { throw new Error('bad record'); } }, enumerable: false });
  const text = taskwake.tellText(bad, null, 'ann');
  assert.match(text, /Pick it up now\./);
  assert.doesNotMatch(text, /marked built/);
});

test('#11569 with #11562: a held task with a colleague\'s mark says the mark, then the hold, and never "Pick it up now"', () => {
  const { p, n } = shared('HeldMarked', { mark: 'bo' });
  tasks.setOnHold(p.id, n, true, { because: 'waiting on the venue', forPerson: true });
  const line = told(p);
  assert.match(line.text, /It is already marked built by bo/);
  assert.match(line.text, /The task is still on hold, waiting on your person: check whether this changes that/);
  assert.ok(line.text.indexOf('marked built by bo') < line.text.indexOf('still on hold'), 'the mark comes before the hold:\n' + line.text);
  assert.doesNotMatch(line.text, /Pick it up now/, 'a held task is not told to be picked up');
  const open = shared('OpenMarked', { mark: 'bo' });
  assert.match(told(open.p).text, /Pick it up now/, 'CONTROL: the same task not on hold is told to pick it up');
});
