'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#9945: a task marked built that has had NEW INPUT since the mark says so on its row. The engine's half:
 * builtInputSinceOf(task, events), the time of the newest message or edit that is later than the latest mark and was
 * not written by whoever marked it; and say() recording who wrote a message, which that rule needs.
 *
 * ⚠️ SANDBOX BOTH ROOTS BEFORE REQUIRING anything that reads them.
 *
 *   node --test engine/tasks.builtinput-9945.test.js
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

process.env.AGENT_WORKFORCE_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-builtinput-data-'));
process.env.AGENT_WORKFORCE_PROJECTS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-builtinput-proj-'));

const test = require('node:test');
const assert = require('node:assert/strict');
const projects = require('../engine/projects');
const tasks = require('../engine/tasks');
const taskchat = require('../engine/taskchat');

const MARK = '2026-11-01T10:00:00.000Z';
const BEFORE = '2026-11-01T09:00:00.000Z';
const AFTER = '2026-11-01T11:00:00.000Z';
const LATER = '2026-11-01T12:00:00.000Z';
const built = (over) => Object.assign({ number: 1, who: 'rex', createdAt: '2026-11-01T08:00:00.000Z', builtAt: MARK, builtBy: 'rex' }, over);
const personSaid = (at) => ({ kind: 'said', at, text: 'one more thing', person: true });
const of = (task, events) => tasks.builtInputSinceOf(task, events);

test('no input after the mark: null (and no transcript at all is null too)', () => {
  assert.equal(of(built(), [{ kind: 'created', at: BEFORE }, { kind: 'built', at: MARK, by: 'rex' }]), null);
  assert.equal(of(built(), []), null);
  assert.equal(of(built(), undefined), null);
  assert.equal(of(built(), [null, 'x', {}]), null, 'a malformed row was read as input');
});

test('a message from the person after the mark gives its time', () => {
  assert.equal(of(built(), [{ kind: 'built', at: MARK, by: 'rex' }, personSaid(AFTER)]), AFTER);
});

test('a message from ANOTHER agent after the mark gives its time', () => {
  assert.equal(of(built(), [{ kind: 'said', at: AFTER, text: 'the brief changed', by: 'april' }]), AFTER);
});

test('an edit after the mark gives its time (the person\'s, or another agent\'s)', () => {
  assert.equal(of(built(), [{ kind: 'edited', at: AFTER, title: 'New title', fromTitle: 'Old', person: true }]), AFTER);
  assert.equal(of(built(), [{ kind: 'edited', at: LATER, detail: 'more', fromDetail: null, by: 'april' }]), LATER);
});

test('input BEFORE the mark, or at the very moment of it, is not since the mark', () => {
  assert.equal(of(built(), [personSaid(BEFORE)]), null);
  assert.equal(of(built(), [personSaid(MARK)]), null, 'strictly later than the mark, not equal to it');
  assert.equal(of(built(), [personSaid('2026-11-01T10:00:00.001Z')]), '2026-11-01T10:00:00.001Z', 'CONTROL: one millisecond later counts');
});

test('marking it built again, later than the input, clears it by itself', () => {
  const events = [personSaid(AFTER)];
  assert.equal(of(built(), events), AFTER, 'CONTROL: it counted against the first mark');
  assert.equal(of(built({ builtAt: LATER }), events), null);
});

test('the builder\'s own word after the mark is not new input', () => {
  assert.equal(of(built(), [{ kind: 'said', at: AFTER, text: 'the file is in the folder', by: 'rex' }]), null);
  assert.equal(of(built(), [{ kind: 'edited', at: AFTER, title: 'Tidier title', fromTitle: 'Old', by: 'rex' }]), null);
  assert.equal(of(built({ builtBy: 'april' }), [{ kind: 'said', at: AFTER, text: 'the file is in the folder', by: 'rex' }]), AFTER,
    'CONTROL: the same row counts when another agent marked it');
});

test('when the PERSON marked it built, their own word is not new input, and an agent\'s is', () => {
  const byPerson = built({ builtBy: null, builtByPerson: true });
  assert.equal(of(byPerson, [personSaid(AFTER)]), null);
  assert.equal(of(byPerson, [{ kind: 'said', at: AFTER, text: 'found a problem', by: 'rex' }]), AFTER);
  // An agent whose name happens to equal a stale builtBy is still not the builder when the person marked it.
  assert.equal(of(built({ builtByPerson: true }), [{ kind: 'said', at: AFTER, text: 'x', by: 'rex' }]), AFTER);
});

test('a row that records no writer proves nothing, so it does not count', () => {
  assert.equal(of(built(), [{ kind: 'said', at: AFTER, text: 'from before writers were recorded' }]), null);
  assert.equal(of(built(), [{ kind: 'edited', at: AFTER, title: 'x', fromTitle: 'y' }]), null);
  assert.equal(of(built(), [{ kind: 'said', at: AFTER, text: 'x', by: '' }]), null);
  assert.equal(of(built(), [{ kind: 'said', at: AFTER, text: 'x', person: 'true' }]), null, 'person is a flag, never a word');
  assert.equal(of(built(), [{ kind: 'said', at: AFTER, text: 'x', person: true }]), AFTER, 'CONTROL: the same row with a writer counts');
});

test('a closed task has none, however it closed', () => {
  const events = [personSaid(AFTER)];
  assert.equal(of(built(), events), AFTER, 'CONTROL: open, it counts');
  assert.equal(of(built({ closedAt: LATER }), events), null);
  assert.equal(of(built({ who: undefined, parts: [{ id: 1, who: 'rex', closedAt: LATER }] }), events), null, 'closed because every part closed');
});

test('a task that is not marked built has none', () => {
  const events = [personSaid(AFTER)];
  assert.equal(of(built({ builtAt: undefined }), events), null);
  assert.equal(of(built({ builtAt: '' }), events), null);
  assert.equal(of(built({ builtAt: 'not a date' }), events), null);
  assert.equal(of(null, events), null);
});

test('the newest of several wins, whatever order the rows are in', () => {
  const rows = [personSaid(AFTER), { kind: 'edited', at: LATER, title: 'a', fromTitle: 'b', person: true }, personSaid('2026-11-01T11:30:00.000Z')];
  assert.equal(of(built(), rows), LATER);
  assert.equal(of(built(), rows.slice().reverse()), LATER);
  // A newer row that does not count (the builder's) does not hide an older one that does.
  assert.equal(of(built(), [personSaid(AFTER), { kind: 'said', at: LATER, text: 'noted', by: 'rex' }]), AFTER);
});

test('kinds that are not input do not count, even from the person after the mark', () => {
  for (const kind of ['assigned', 'check-reported', 'hold-set', 'hold-cleared', 'due-set', 'wake-set', 'wake-met', 'built', 'unbuilt', 'reopened', 'part-added', 'run', 'missed', 'created']) {
    assert.equal(of(built(), [{ kind, at: AFTER, person: true, by: 'april', who: 'april' }]), null, kind + ' was read as new input');
  }
  assert.equal(of(built(), [{ kind: 'said', at: AFTER, person: true }]), AFTER, 'CONTROL: the same row as a message counts');
});

/* The real writers: say() records who wrote a message, and the stored task and transcript feed the function. */
const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);   // so two stamps never share a millisecond
function freshBuilt() {
  const p = projects.create({ name: 'Built input ' + Math.random().toString(36).slice(2), agents: ['rex', 'april'] });
  const made = tasks.create(p.id, { sentence: 'Ship the thing', who: 'rex' });
  assert.equal(tasks.setBuilt(p.id, made.number, { by: 'rex', note: 'first cut' }).ok, true);
  pause(3);
  return { id: p.id, n: made.number };
}
const stored = (id, n) => tasks.byNumber(projects.readAll().find((x) => x.id === id), n);
const live = (id, n) => tasks.builtInputSinceOf(stored(id, n), taskchat.read(id, n));

test('say() records its writer: person for the screen, by for an agent, neither for an unknown caller', () => {
  const { id, n } = freshBuilt();
  tasks.say(id, n, 'from the screen', { person: true });
  tasks.say(id, n, 'from an agent', { by: 'april' });
  tasks.say(id, n, 'from nobody we know');
  tasks.say(id, n, 'both given', { person: true, by: 'april' });
  const said = taskchat.read(id, n).filter((e) => e.kind === 'said');
  assert.deepEqual(said.map((e) => [e.text, e.person === true, e.by || null]), [
    ['from the screen', true, null], ['from an agent', false, 'april'], ['from nobody we know', false, null], ['both given', true, null]]);
  assert.equal('by' in said[2] || 'person' in said[2], false, 'an unknown caller was given a writer');
});

test('end to end: the builder\'s note, then the person\'s message, then a new mark', () => {
  const { id, n } = freshBuilt();
  assert.equal(live(id, n), null, 'a fresh mark already read as having new input');
  tasks.say(id, n, 'the file is in the folder', { by: 'rex' });
  assert.equal(live(id, n), null, 'the builder\'s own note lit it');
  tasks.say(id, n, 'no writer');
  assert.equal(live(id, n), null, 'a message with no writer lit it');
  tasks.say(id, n, 'please also cover the phone', { person: true });
  const at = taskchat.read(id, n).filter((e) => e.kind === 'said').pop().at;
  assert.equal(live(id, n), at);
  pause(3);
  const markBefore = stored(id, n).builtAt;
  assert.equal(tasks.setBuilt(id, n, { by: 'rex', note: 'second cut, phone covered' }).ok, true);
  assert.ok(Date.parse(stored(id, n).builtAt) > Date.parse(markBefore), 'premise: a new mark restamps builtAt');
  assert.equal(live(id, n), null, 'a new mark did not clear it');
});

test('end to end: an edit by the person after the mark counts; undoing the mark, or closing, clears it', () => {
  const { id, n } = freshBuilt();
  tasks.setText(id, n, { detail: 'Now with a phone layout too' }, { person: true });
  const at = taskchat.read(id, n).filter((e) => e.kind === 'edited').pop().at;
  assert.equal(live(id, n), at);
  tasks.clearBuilt(id, n, { person: true });
  assert.equal(live(id, n), null, 'an unmarked task kept it');
  const again = freshBuilt();
  tasks.say(again.id, again.n, 'one more thing', { person: true });
  assert.ok(live(again.id, again.n), 'CONTROL: open and built, it counts');
  tasks.close(again.id, again.n);
  assert.equal(live(again.id, again.n), null, 'a closed task kept it');
});

test('lastActivityOf reads a transcript it is handed, and reads the store when it is handed none', () => {
  const orig = taskchat.read;
  let reads = 0;
  taskchat.read = () => { reads += 1; return [{ at: '2026-09-20T00:00:00Z', kind: 'said' }]; };
  try {
    const open = { number: 6, createdAt: '2026-09-01T00:00:00Z', closedAt: null };
    assert.equal(tasks.lastActivityOf('p', open, [{ at: '2026-09-10T00:00:00Z', kind: 'said' }]), '2026-09-10T00:00:00Z');
    assert.equal(reads, 0, 'it read the store although it was handed the rows');
    assert.equal(tasks.lastActivityOf('p', open, []), '2026-09-01T00:00:00Z', 'an empty transcript handed over is still one');
    assert.equal(reads, 0);
    assert.equal(tasks.lastActivityOf('p', open), '2026-09-20T00:00:00Z', 'CONTROL: handed none, it reads');
    assert.equal(reads, 1);
  } finally { taskchat.read = orig; }
});
