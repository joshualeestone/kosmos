'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#9945: a task marked built that has had NEW INPUT since the mark says so on its row. The engine's half:
 * builtInputSinceOf(task, events), the time of the newest message, edit or done-when change that is later than the
 * latest mark and was not written by whoever made that mark (the latest marker); and say() recording who wrote a message, which that rule needs.
 * Any mark that restamps the built time clears it, whoever makes it; a wait-only correction does not restamp and does not clear.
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
});

/* Review 2 (taking back review 1's "everyone in builtWho"): the builder is the LATEST marker only. The row states a
   fact, so an earlier builder's note, or a checker's after someone else's mark, is new input worth showing. */
test('the builder is the latest marker only: after a checker\'s mark, the first builder\'s note is new input, the checker\'s own is not', () => {
  const checked = built({ builtBy: 'april', builtWho: ['rex', 'april'] });
  assert.equal(of(checked, [{ kind: 'said', at: AFTER, text: 'the file is in the folder', by: 'rex' }]), AFTER, 'an earlier marker was read as the builder');
  assert.equal(of(checked, [{ kind: 'edited', at: AFTER, title: 'Tidier', fromTitle: 'Old', by: 'rex' }]), AFTER);
  assert.equal(of(checked, [{ kind: 'said', at: AFTER, text: 'checked it twice', by: 'april' }]), null, 'the latest marker\'s own note lit it');
  assert.equal(of(checked, [{ kind: 'said', at: AFTER, text: 'the brief changed', by: 'amy' }]), AFTER, 'CONTROL: an agent that never marked counts');
  assert.equal(of(checked, [personSaid(AFTER)]), AFTER, 'CONTROL: the person counts');
  // The checker passed version 1, the builder marked version 2: the checker's objection to it is new input.
  const second = built({ builtBy: 'rex', builtWho: ['rex', 'april'] });
  assert.equal(of(second, [{ kind: 'said', at: AFTER, text: 'page three of the second cut is wrong', by: 'april' }]), AFTER, 'a checker of an earlier version could not light it');
  assert.equal(of(second, [{ kind: 'said', at: AFTER, text: 'the file is in the folder', by: 'rex' }]), null);
});

test('the person is the builder only as the LATEST marker; an agent that marked before them is not', () => {
  // The person marked after rex: builtBy is empty, rex stays in builtWho (setBuilt keeps the list), and is not the builder.
  const personLast = built({ builtBy: null, builtByPerson: true, builtFreesAll: true, builtWho: ['rex'] });
  assert.equal(of(personLast, [personSaid(AFTER)]), null, 'CONTROL: the person as the latest marker does not count');
  assert.equal(of(personLast, [{ kind: 'said', at: AFTER, text: 'found a problem', by: 'rex' }]), AFTER);
  // An agent marked after the person: only builtFreesAll still says the person once marked it. The person writing on a
  // task an agent has marked built is the main case, so their message and their edit light it.
  const agentLast = built({ builtBy: 'rex', builtWho: ['rex'], builtFreesAll: true });
  assert.equal(of(agentLast, [personSaid(AFTER)]), AFTER, 'the person\'s earlier mark muted their later message');
  assert.equal(of(agentLast, [{ kind: 'edited', at: AFTER, title: 'New', fromTitle: 'Old', person: true }]), AFTER, 'the person\'s earlier mark muted their later edit');
  assert.equal(of(agentLast, [{ kind: 'said', at: AFTER, text: 'the file is in the folder', by: 'rex' }]), null, 'the re-marking agent is the builder');
  // An agent whose name happens to equal a stale builtBy is not the builder when the person's mark is the latest.
  assert.equal(of(built({ builtByPerson: true }), [{ kind: 'said', at: AFTER, text: 'found a problem', by: 'rex' }]), AFTER);
});

test('names are compared exactly: another spelling of the builder\'s name is another writer', () => {
  assert.equal(of(built({ builtBy: 'Rex Two', builtWho: ['Rex Two'] }), [{ kind: 'said', at: AFTER, text: 'the file is in the folder', by: 'rex-two' }]), AFTER);
  assert.equal(of(built({ builtBy: 'Rex Two', builtWho: ['Rex Two'] }), [{ kind: 'said', at: AFTER, text: 'the file is in the folder', by: 'Rex Two' }]), null, 'CONTROL: the same spelling is the builder');
});

/* Review 1: changing what done means after the mark is new input, under the same writer rule as an edit. */
test('a change to the done-when checks after the mark counts, set or cleared, unless the builder made it', () => {
  assert.equal(of(built(), [{ kind: 'done-when-set', at: AFTER, doneWhen: '1) it works on the phone', person: true }]), AFTER);
  assert.equal(of(built(), [{ kind: 'done-when-cleared', at: AFTER, person: true }]), AFTER);
  assert.equal(of(built(), [{ kind: 'done-when-set', at: AFTER, doneWhen: '1) x', by: 'april' }]), AFTER);
  assert.equal(of(built(), [{ kind: 'done-when-set', at: AFTER, doneWhen: '1) x', by: 'rex' }]), null, 'the builder\'s own change lit it');
  assert.equal(of(built(), [{ kind: 'done-when-cleared', at: AFTER, by: 'rex' }]), null);
  assert.equal(of(built(), [{ kind: 'done-when-set', at: AFTER, doneWhen: '1) x' }]), null, 'a change with no writer lit it');
  assert.equal(of(built(), [{ kind: 'done-when-set', at: BEFORE, doneWhen: '1) x', person: true }]), null, 'a change before the mark lit it');
});

/* Review 1: a bare "thanks" from the person is not new input. engine/chat.js acknowledgementOnly decides. */
test('a message that only acknowledges is not new input; one that says anything more is', () => {
  const said = (text, who = { person: true }) => [{ kind: 'said', at: AFTER, text, ...who }];
  for (const text of ['thanks', 'Thanks!', 'ok', 'OK, thanks.']) assert.equal(of(built(), said(text)), null, JSON.stringify(text) + ' was read as new input');
  assert.equal(of(built(), said('ok', { by: 'april' })), null, 'another agent\'s bare ok lit it');
  assert.equal(of(built(), said('thanks, but the price on page 3 is wrong')), AFTER, 'CONTROL: thanks with new facts counts');
  assert.equal(of(built(), said('Thanks, looks good')), AFTER, 'CONTROL: an approval in other words is still new input (review 2: the row says only that)');
  // Only a message is judged by its words: an edit to a title that reads as an acknowledgement is still an edit.
  assert.equal(of(built(), [{ kind: 'edited', at: AFTER, title: 'ok', fromTitle: 'Old', text: 'ok', person: true }]), AFTER);
  // An acknowledgement newer than real input does not hide it.
  assert.equal(of(built(), said('one more thing').concat([{ kind: 'said', at: LATER, text: 'thanks', person: true }])), AFTER);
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
  // done-when-set and done-when-cleared are input (their own test above); a reported check is not.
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

test('end to end: a checker\'s mark after the builder\'s; the checker\'s own note stays quiet, the first builder\'s lights it', () => {
  const { id, n } = freshBuilt();
  assert.equal(tasks.setBuilt(id, n, { by: 'april', note: 'checked' }).ok, true);
  const t = stored(id, n);
  assert.equal(t.builtBy, 'april', 'premise: builtBy is the latest marker');
  assert.deepEqual(t.builtWho, ['rex', 'april'], 'premise: builtWho keeps every marker');
  pause(3);
  tasks.say(id, n, 'checked on a phone too', { by: 'april' });
  assert.equal(live(id, n), null, 'the latest marker\'s own note lit it');
  tasks.say(id, n, 'the file is in the folder', { by: 'rex' });
  assert.equal(live(id, n), taskchat.read(id, n).filter((e) => e.kind === 'said').pop().at, 'an earlier marker\'s note did not light it');
});

test('end to end: the person marks after the agent, and their own word stays quiet; an agent re-marks, and the person\'s next word lights it', () => {
  const { id, n } = freshBuilt();
  assert.equal(tasks.setBuilt(id, n, { person: true }).ok, true);
  assert.equal(stored(id, n).builtByPerson, true);
  pause(3);
  tasks.say(id, n, 'put it in the shared folder', { person: true });
  assert.equal(live(id, n), null, 'the person\'s word lit a task they marked built');
  pause(3);
  assert.equal(tasks.setBuilt(id, n, { by: 'rex', note: 'second cut' }).ok, true);
  const t = stored(id, n);
  assert.equal(t.builtByPerson === true, false, 'premise: an agent\'s re-mark makes the agent the latest marker');
  assert.equal(t.builtFreesAll, true, 'premise: the person\'s earlier mark is still recorded');
  assert.equal(live(id, n), null, 'CONTROL: a fresh re-mark has no input since it');
  pause(3);
  tasks.say(id, n, 'the price on page two is wrong', { person: true });
  assert.equal(live(id, n), taskchat.read(id, n).filter((e) => e.kind === 'said').pop().at, 'the person\'s earlier mark muted their later message');
});

/* Review 2: the same mark again writes nothing (engine/tasks.built-3951.test.js), so it did not clear the row. With new
   input since the mark it is recorded, as a changed mark is. */
test('end to end: the same mark again, after new input, is recorded and clears it; with no input it still writes nothing', () => {
  const builtRows = (id, n) => taskchat.read(id, n).filter((e) => e.kind === 'built').length;
  const quiet = freshBuilt();
  const quietAt = stored(quiet.id, quiet.n).builtAt;
  const quietRows = builtRows(quiet.id, quiet.n);
  const again = tasks.setBuilt(quiet.id, quiet.n, { by: 'rex', note: 'first cut' });
  assert.equal(again.ok, true);
  assert.equal(again.changed, false, 'CONTROL: the same mark with no input since it wrote something');
  assert.equal('sameAgain' in again, false);
  assert.equal(stored(quiet.id, quiet.n).builtAt, quietAt, 'CONTROL: builtAt moved with no input');
  assert.equal(builtRows(quiet.id, quiet.n), quietRows, 'CONTROL: a built row was written with no input');
  // The builder's own note is not new input, so the same mark after it is still the same mark.
  tasks.say(quiet.id, quiet.n, 'the file is in the folder', { by: 'rex' });
  pause(3);
  assert.equal(tasks.setBuilt(quiet.id, quiet.n, { by: 'rex', note: 'first cut' }).changed, false, 'the builder\'s own note made the same mark a new one');
  assert.equal(stored(quiet.id, quiet.n).builtAt, quietAt);

  const { id, n } = freshBuilt();
  const markAt = stored(id, n).builtAt;
  const rowsBefore = builtRows(id, n);
  tasks.say(id, n, 'please also cover the phone', { person: true });
  assert.ok(live(id, n), 'premise: the message lit it');
  pause(3);
  const re = tasks.setBuilt(id, n, { by: 'rex', note: 'first cut' });
  assert.equal(re.ok, true);
  assert.notEqual(re.changed, false, 'the same mark after new input was not recorded');
  assert.equal(re.sameAgain, true, 'the answer does not say it was the same mark again (the route tells nobody by it)');
  const after = stored(id, n);
  assert.ok(Date.parse(after.builtAt) > Date.parse(markAt), 'builtAt did not move');
  assert.equal(after.builtNote, 'first cut');
  assert.equal(after.builtBy, 'rex');
  assert.equal(builtRows(id, n), rowsBefore + 1, 'the usual built row was not written');
  assert.equal(live(id, n), null, 'the re-mark did not clear it');
  // And once cleared, the same mark again is a no-op again.
  assert.equal(tasks.setBuilt(id, n, { by: 'rex', note: 'first cut' }).changed, false);
  // CONTROL: a changed note after new input is a new mark, not the same one again.
  tasks.say(id, n, 'and the tablet', { person: true });
  const fresh = tasks.setBuilt(id, n, { by: 'rex', note: 'second cut' });
  assert.equal(fresh.changed, true);
  assert.equal('sameAgain' in fresh, false, 'a changed mark was called the same mark again');
});

/* Review 5: the builder's mark with ONLY a wait value (a correction, kosmos#8934) is never the same mark again, whether
   the value repeats the wait already set or changes it. Neither restamps the mark, so neither clears new input. */
test('end to end: a wait-only correction with new input present never clears it, same wait or changed; a plain same mark does', () => {
  const builtRows = (id, n) => taskchat.read(id, n).filter((e) => e.kind === 'built').length;
  const start = () => {
    const p = projects.create({ name: 'Built input ' + Math.random().toString(36).slice(2), agents: ['rex', 'april'] });
    const n = tasks.create(p.id, { sentence: 'Ship the thing', who: 'rex' }).number;
    assert.equal(tasks.setBuilt(p.id, n, { by: 'rex', note: 'first cut', waitingOn: 'person' }).ok, true);
    pause(3);
    tasks.say(p.id, n, 'please also cover the phone', { person: true });
    pause(3);
    return { id: p.id, n, markAt: stored(p.id, n).builtAt, rows: builtRows(p.id, n), input: live(p.id, n) };
  };
  // (a) the same wait again: nothing is written, and the row stays lit.
  const a = start();
  assert.ok(a.input, 'premise: the message lit it');
  const same = tasks.setBuilt(a.id, a.n, { by: 'rex', waitingOn: 'person' });
  assert.equal(same.ok, true);
  assert.equal(same.changed, false, 'repeating the wait already set was recorded: ' + JSON.stringify({ sameAgain: same.sameAgain, waitsOnly: same.waitsOnly }));
  assert.equal('sameAgain' in same, false);
  assert.equal(stored(a.id, a.n).builtAt, a.markAt, 'repeating the wait moved builtAt');
  assert.equal(builtRows(a.id, a.n), a.rows, 'repeating the wait wrote a built row');
  assert.equal(live(a.id, a.n), a.input, 'repeating the wait cleared the new input');
  // (b) a changed wait: a wait-only change as before this card, and the row stays lit.
  const b = start();
  const moved = tasks.setBuilt(b.id, b.n, { by: 'rex', waitingOn: 'review' });
  assert.equal(moved.changed, true);
  assert.equal(moved.waitsOnly, true, 'a changed wait was not a wait-only change');
  assert.equal('sameAgain' in moved, false);
  assert.equal(stored(b.id, b.n).builtWaitingOn, 'review');
  assert.equal(stored(b.id, b.n).builtAt, b.markAt, 'a changed wait moved builtAt');
  assert.equal(builtRows(b.id, b.n), b.rows);
  assert.equal(live(b.id, b.n), b.input, 'a changed wait cleared the new input');
  // CONTROL: the builder's plain identical mark (its note, no wait value) with the same input is recorded and clears it.
  const c = start();
  const plain = tasks.setBuilt(c.id, c.n, { by: 'rex', note: 'first cut' });
  assert.equal(plain.sameAgain, true, 'CONTROL: the plain same mark was not recorded: ' + JSON.stringify({ changed: plain.changed, waitsOnly: plain.waitsOnly }));
  assert.ok(Date.parse(stored(c.id, c.n).builtAt) > Date.parse(c.markAt));
  assert.equal(stored(c.id, c.n).builtWaitingOn, 'person', 'the plain mark kept the wait');
  assert.equal(live(c.id, c.n), null);

  /* Review 6: a builder whose WHOLE mark is the wait (no note, no file). Repeating that command is the same mark again:
     with new input it is recorded and clears the row, with none it writes nothing. */
  const bare = (input) => {
    const p = projects.create({ name: 'Built input ' + Math.random().toString(36).slice(2), agents: ['rex', 'april'] });
    const n = tasks.create(p.id, { sentence: 'Ship the thing', who: 'rex' }).number;
    assert.equal(tasks.setBuilt(p.id, n, { by: 'rex', waitingOn: 'person' }).ok, true);
    assert.equal(stored(p.id, n).builtNote, undefined, 'premise: the mark has no note');
    pause(3);
    if (input) tasks.say(p.id, n, 'please also cover the phone', { person: true });
    pause(3);
    return { id: p.id, n, markAt: stored(p.id, n).builtAt, rows: builtRows(p.id, n) };
  };
  const d = bare(true);
  assert.ok(live(d.id, d.n), 'premise: the message lit it');
  const whole = tasks.setBuilt(d.id, d.n, { by: 'rex', waitingOn: 'person' });
  assert.equal(whole.sameAgain, true, 'a wait-only mark repeated by its builder was not recorded: ' + JSON.stringify({ changed: whole.changed, waitsOnly: whole.waitsOnly }));
  assert.ok(Date.parse(stored(d.id, d.n).builtAt) > Date.parse(d.markAt), 'builtAt did not move');
  assert.equal(builtRows(d.id, d.n), d.rows + 1);
  assert.equal(stored(d.id, d.n).builtWaitingOn, 'person');
  assert.equal(live(d.id, d.n), null, 'the repeated wait-only mark did not clear it');
  const e = bare(false);
  const idle = tasks.setBuilt(e.id, e.n, { by: 'rex', waitingOn: 'person' });
  assert.equal(idle.changed, false, 'CONTROL: with no new input the repeated wait-only mark wrote something');
  assert.equal(stored(e.id, e.n).builtAt, e.markAt, 'CONTROL: builtAt moved with no input');
  assert.equal(builtRows(e.id, e.n), e.rows);
  // (arm a above is the third case: a NOTED mark plus a repeated wait-only command stays lit and is not restamped.)
});

test('end to end: the same mark again with a commit keeps when and by whom the commit was recorded', () => {
  const { id, n } = freshBuilt();
  const commit = { sha: 'a'.repeat(40), repo: path.join(os.tmpdir(), 'aw-builtinput-repo'), onRemote: false };
  assert.equal(tasks.setBuilt(id, n, { by: 'rex', note: 'first cut', commit }).ok, true);
  const was = stored(id, n);
  assert.ok(was.landedAt && was.landedCommit === commit.sha, 'premise: the commit was recorded: ' + JSON.stringify(was));
  pause(3);
  tasks.say(id, n, 'please also cover the phone', { person: true });
  pause(3);
  const re = tasks.setBuilt(id, n, { by: 'rex', note: 'first cut', commit });
  assert.equal(re.sameAgain, true, 'premise: the same mark with the same commit is the same mark again');
  const now = stored(id, n);
  assert.ok(Date.parse(now.builtAt) > Date.parse(was.builtAt), 'CONTROL: the mark itself was restamped');
  assert.equal(now.landedAt, was.landedAt, 'the same mark again gave an unchanged commit a new time');
  assert.equal(now.landedBy, was.landedBy);
  assert.equal(now.landedCommit, commit.sha);
});

/* Review 7, decided: the row states "new input since the task was last marked built". ANOTHER agent's mark restamps the
   built time too, so it clears it, and that agent is then the latest marker; input after that mark lights it again. */
test('end to end: another agent\'s mark after the input clears it, whoever the builder was; the person\'s next word lights it again', () => {
  const { id, n } = freshBuilt();
  tasks.say(id, n, 'please also cover the phone', { person: true });
  assert.ok(live(id, n), 'premise: the message lit it');
  const markAt = stored(id, n).builtAt;
  pause(3);
  const other = tasks.setBuilt(id, n, { by: 'april' });
  assert.equal(other.changed, true);
  assert.equal('sameAgain' in other, false, 'premise: another agent\'s mark is a new mark, not the same one again');
  const t = stored(id, n);
  assert.equal(t.builtBy, 'april', 'the latest marker is not the agent that just marked');
  assert.ok(Date.parse(t.builtAt) > Date.parse(markAt), 'premise: its mark restamped the built time');
  assert.equal(live(id, n), null, 'another agent\'s mark did not clear the new input');
  pause(3);
  tasks.say(id, n, 'and the tablet', { person: true });
  assert.equal(live(id, n), taskchat.read(id, n).filter((e) => e.kind === 'said').pop().at, 'input after the other agent\'s mark did not light it again');
});

test('end to end: the person sets, changes and clears the done-when checks after the mark; the builder\'s own change does not count', () => {
  const { id, n } = freshBuilt();
  tasks.setDoneWhen(id, n, ['It opens on a phone'], { by: 'rex' });
  assert.equal(taskchat.read(id, n).filter((e) => e.kind === 'done-when-set').pop().by, 'rex', 'premise: the row records its writer');
  assert.equal(live(id, n), null, 'the builder\'s own checks lit it');
  const other = freshBuilt();
  tasks.setDoneWhen(other.id, other.n, ['It opens on a phone'], { person: true });
  const set = taskchat.read(other.id, other.n).filter((e) => e.kind === 'done-when-set').pop();
  assert.equal(set.person, true, 'premise: the screen\'s change records the person');
  assert.equal(live(other.id, other.n), set.at);
  pause(3);
  tasks.setDoneWhen(other.id, other.n, [], { person: true });
  const cleared = taskchat.read(other.id, other.n).filter((e) => e.kind === 'done-when-cleared').pop();
  assert.ok(cleared, 'premise: clearing the checks records done-when-cleared');
  assert.equal(live(other.id, other.n), cleared.at);
});

test('end to end: the person\'s bare thanks does not light it; thanks with a correction does', () => {
  const { id, n } = freshBuilt();
  tasks.say(id, n, 'thanks', { person: true });
  tasks.say(id, n, 'ok', { person: true });
  assert.equal(live(id, n), null, 'an acknowledgement read as new input');
  tasks.say(id, n, 'thanks, but the price on page 3 is wrong', { person: true });
  assert.equal(live(id, n), taskchat.read(id, n).filter((e) => e.kind === 'said').pop().at);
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
