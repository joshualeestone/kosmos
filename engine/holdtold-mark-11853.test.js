'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#4273)

/**
 * kosmos#11853: `kosmos task told <project> <n>` on a for-you hold. An agent told its person about the hold in a direct
 * message that did not say "task N", so noteTold could not see it; markTold marks the hold told by that agent's first
 * message to the person since the question (or the last tell), or refuses with why.
 *
 * ⚠️ SANDBOX BOTH ROOTS BEFORE REQUIRING anything that reads them.
 *
 *   node --test engine/holdtold-mark-11853.test.js
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

process.env.AGENT_WORKFORCE_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-htm-data-'));
process.env.AGENT_WORKFORCE_PROJECTS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-htm-proj-'));
const FLEET_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-htm-fleet-'));
process.env.AGENT_WORKFORCE_WORKERS = path.join(FLEET_ROOT, 'workers');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(FLEET_ROOT, 'claude.json');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(FLEET_ROOT, 'launch');

const test = require('node:test');
const assert = require('node:assert/strict');
const projects = require('./projects');
const tasks = require('./tasks');
const taskchat = require('./taskchat');
const holdtold = require('./holdtold');

let seq = 0;
/* A project with leo and mara on it, and a task leo holds, put on hold (for the person unless forYou is false). */
function held(forYou = true) {
  const p = projects.create({ name: 'Mark ' + (++seq), agents: ['leo', 'mara'] });
  const t = tasks.create(p.id, { sentence: 'pick a price', who: 'leo' });
  tasks.setOnHold(p.id, t.number, true, forYou ? { forPerson: true, because: 'needs your yes' } : {});
  return { id: p.id, n: t.number };
}
const read = (id, n) => tasks.byNumber(projects.get(id), n);
/* When the hold was marked for the person, from the task's own history (what markTold reads). */
const markedAt = (h) => require('./askwait').markedSince(taskchat.read(h.id, h.n));
const msg = (from, ms, extra) => ({ from, at: new Date(ms).toISOString(), text: 'Which price do you want?', ...extra });

test('a direct message after the hold marks it told, by that message, as a reply tell', () => {
  const h = held();
  const since = markedAt(h);
  assert.ok(Number.isFinite(since), 'CONTROL: the hold has a for-you mark in its history');
  assert.equal(read(h.id, h.n).onHoldToldAt, undefined, 'CONTROL: not told before');
  const at = since + 60 * 1000;
  const out = holdtold.markTold('leo', h.id, h.n, { messages: [msg('leo', at)] });
  assert.deepEqual(out, { ok: true, at: new Date(at).toISOString(), first: true, said: 'Which price do you want?' });
  const t = read(h.id, h.n);
  assert.equal(t.onHoldToldAt, new Date(at).toISOString(), 'the tell is dated by the message');
  assert.equal(t.onHoldToldVia, 'reply');
  assert.equal(t.onHoldToldCount, 1);
});

test('running it again for the same message changes nothing, and says so', () => {
  const h = held();
  const at = markedAt(h) + 1000;
  holdtold.markTold('leo', h.id, h.n, { messages: [msg('leo', at)] });
  const before = read(h.id, h.n);
  const again = holdtold.markTold('leo', h.id, h.n, { messages: [msg('leo', at)] });
  assert.equal(again.ok, true);
  assert.equal(again.already, true);
  assert.deepEqual(read(h.id, h.n), before, 'no second ask: count and times as they were');
});

test('already told by a later message: an older one never counts as a new ask (it could reopen an answer)', () => {
  const h = held();
  const since = markedAt(h);
  holdtold.noteTold('leo', { via: 'task', projectId: h.id, task: h.n, at: since + 5 * 60 * 1000 });
  const before = read(h.id, h.n);
  assert.ok(before.onHoldLastToldAt, 'CONTROL: told by a later message in the task\'s conversation');
  const out = holdtold.markTold('leo', h.id, h.n, { messages: [msg('leo', since + 60 * 1000)] });
  assert.equal(out.already, true);
  assert.deepEqual(read(h.id, h.n), before);
});

test('no message to the person since the hold: refused, nothing marked', () => {
  const h = held();
  const out = holdtold.markTold('leo', h.id, h.n, { messages: [] });
  assert.equal(out.ok, false);
  assert.equal(out.status, 409);
  assert.match(out.because, /no message since/);
  assert.equal(read(h.id, h.n).onHoldToldAt, undefined);
});

test('a message up to ten minutes before the hold counts (asked, then held); an older one does not', () => {
  const ok = held();
  const near = markedAt(ok) - 5 * 60 * 1000;
  assert.equal(holdtold.markTold('leo', ok.id, ok.n, { messages: [msg('leo', near)] }).ok, true);
  assert.equal(read(ok.id, ok.n).onHoldToldAt, new Date(near).toISOString());
  const old = held();
  const far = markedAt(old) - holdtold.MARK_TOLD_BEFORE_MS - 1000;
  const out = holdtold.markTold('leo', old.id, old.n, { messages: [msg('leo', far)] });
  assert.equal(out.ok, false, 'an older message is not this question');
  assert.equal(read(old.id, old.n).onHoldToldAt, undefined);
});

test('only the agent\'s own words count: another agent\'s message and Kosmos\'s own line in its name are not a tell', () => {
  const h = held();
  const since = markedAt(h);
  const out = holdtold.markTold('leo', h.id, h.n, { messages: [msg('mara', since + 1000), msg('leo', since + 2000, { kosmos: true })] });
  assert.equal(out.ok, false);
  assert.equal(read(h.id, h.n).onHoldToldAt, undefined);
  // CONTROL: the same list with one real message from leo marks it.
  assert.equal(holdtold.markTold('leo', h.id, h.n, { messages: [msg('mara', since + 1000), msg('leo', since + 3000)] }).ok, true);
});

test('the first message since the question is the ask; a later "ok, noted" is not, and a line between is reported, not recorded', () => {
  const h = held();
  const since = markedAt(h);
  const answer = { text: '40', at: new Date(since + 5000).toISOString(), delivery: { state: 'placed' } };
  const out = holdtold.markTold('leo', h.id, h.n, { messages: [msg('leo', since + 9000, { text: 'ok, noted' }), answer, msg('leo', since + 1000)] });
  assert.equal(out.at, new Date(since + 1000).toISOString());
  assert.equal(out.said, 'Which price do you want?');
  // Their line sits before the agent's newest message, so it may answer that one: told, never recorded as the answer.
  assert.equal(out.answered, undefined);
  assert.equal(out.wrote, true);
  assert.equal(read(h.id, h.n).onHoldAnsweredAt, undefined);
});

test('ask then hold: the latest message before the hold is the ask, not an unrelated one minutes earlier', () => {
  const h = held();
  const since = markedAt(h);
  const out = holdtold.markTold('leo', h.id, h.n, { messages: [msg('leo', since - 5 * 60 * 1000, { text: 'done with the logo' }), msg('leo', since - 1000), msg('leo', since + 4000, { text: 'ok, noted' })] });
  assert.equal(out.at, new Date(since - 1000).toISOString());
  assert.equal(out.said, 'Which price do you want?');
  // CONTROL: with nothing before the hold, the first message after it is the ask (hold, then ask).
  const h2 = held();
  const s2 = markedAt(h2);
  const out2 = holdtold.markTold('leo', h2.id, h2.n, { messages: [msg('leo', s2 + 9000, { text: 'ok, noted' }), msg('leo', s2 + 1000)] });
  assert.equal(out2.at, new Date(s2 + 1000).toISOString());
});

test('an unrelated message, their reply to it, then the real ask: the reply is never recorded as the answer', () => {
  const h = held();
  const since = markedAt(h);
  const reply = { text: 'sure', at: new Date(since + 2000).toISOString(), delivery: { state: 'placed' } };
  const out = holdtold.markTold('leo', h.id, h.n, { messages: [msg('leo', since + 1000, { text: 'lunch at noon?' }), reply, msg('leo', since + 3000)] });
  assert.equal(out.ok, true);
  assert.equal(out.answered, undefined);
  assert.equal(read(h.id, h.n).onHoldAnsweredAt, undefined);
  // CONTROL: a line after the agent's newest message is recorded.
  const h2 = held();
  const s2 = markedAt(h2);
  const later = { text: '40', at: new Date(s2 + 4000).toISOString(), delivery: { state: 'placed' } };
  const out2 = holdtold.markTold('leo', h2.id, h2.n, { messages: [msg('leo', s2 + 1000, { text: 'lunch at noon?' }), msg('leo', s2 + 3000), later] });
  assert.equal(out2.answered, true);
  assert.equal(read(h2.id, h2.n).onHoldAnsweredAt, later.at);
});

test('the quoted words are cut by character, never through an emoji', () => {
  const h = held();
  const text = 'a'.repeat(56) + '\u{1F600}\u{1F600}' + 'b'.repeat(10);
  const out = holdtold.markTold('leo', h.id, h.n, { messages: [msg('leo', markedAt(h) + 1000, { text })] });
  assert.equal(out.said, 'a'.repeat(56) + '\u{1F600}...');
});

test('asking again after a tell: the first message since that tell is a new ask (count 2), and an older one is not', () => {
  const h = held();
  const since = markedAt(h);
  holdtold.markTold('leo', h.id, h.n, { messages: [msg('leo', since + 1000)] });
  assert.equal(read(h.id, h.n).onHoldToldCount, 1, 'CONTROL: the first ask');
  const again = holdtold.markTold('leo', h.id, h.n, { messages: [msg('leo', since + 1000), msg('leo', since + 60000, { text: 'any thoughts on the price?' })] });
  assert.equal(again.ok, true);
  assert.equal(again.already, undefined);
  assert.equal(again.at, new Date(since + 60000).toISOString());
  assert.equal(read(h.id, h.n).onHoldToldCount, 2);
});

test('refusals: not a for-you hold, a holder of no part, no such task or project, no agent', () => {
  const plain = held(false);
  assert.equal(holdtold.markTold('leo', plain.id, plain.n, { messages: [msg('leo', Date.now())] }).status, 409);
  const h = held();
  const later = [msg('mara', Date.now() + 1000)];
  assert.equal(holdtold.markTold('mara', h.id, h.n, { messages: later }).status, 403, 'mara holds no part of it');
  assert.equal(holdtold.markTold('leo', h.id, 999, { messages: [] }).status, 404);
  assert.equal(holdtold.markTold('leo', 'no-such-project', h.n, { messages: [] }).status, 404);
  assert.equal(holdtold.markTold('', h.id, h.n, { messages: [] }).status, 400);
  assert.equal(read(h.id, h.n).onHoldToldAt, undefined, 'none of them marked anything');
});

test('a hold with no record of when it was put (no history mark, no question date) is refused, not dated by a guess', () => {
  const h = held();
  const p = projects.get(h.id);
  const bare = [{ ...p, tasks: p.tasks.map((x) => (x.number === h.n ? { ...x, onHoldAskedSince: undefined } : x)) }];
  const out = holdtold.markTold('leo', h.id, h.n, { projects: bare, events: [], messages: [msg('leo', Date.now())] });
  assert.equal(out.status, 409);
  assert.match(out.because, /no record of when/);
  // CONTROL: the question's own date stands in for a missing history.
  assert.equal(holdtold.markTold('leo', h.id, h.n, { events: [], messages: [msg('leo', Date.now() + 1000)] }).ok, true);
});

test('a new reason is a new question: a message from before it never marks it told', () => {
  const h = held();
  tasks.setOnHold(h.id, h.n, true, { forPerson: true, because: 'a different question now' });
  const asked = Date.parse(read(h.id, h.n).onHoldAskedSince);
  assert.ok(Number.isFinite(asked), 'CONTROL: the new question is dated');
  // The hold was first marked two hours ago; the agent's last message, half an hour ago, asked the OLD question.
  const events = [{ kind: 'hold-set', forPerson: true, at: new Date(asked - 2 * 3600e3).toISOString() }];
  const old = [msg('leo', asked - 30 * 60 * 1000)];
  const out = holdtold.markTold('leo', h.id, h.n, { events, messages: old });
  assert.equal(out.ok, false, 'a message from before the new question is not its tell: ' + JSON.stringify(out));
  assert.equal(read(h.id, h.n).onHoldToldAt, undefined);
  // CONTROL: the same message with no new reason (no onHoldAskedSince newer than the mark) would have marked it,
  // so the refusal above is the new question's date at work.
  const plain = held();
  const p2 = projects.get(plain.id);
  const t2 = tasks.byNumber(p2, plain.n);
  const listed = [{ ...p2, tasks: p2.tasks.map((x) => (x.number === plain.n ? { ...t2, onHoldAskedSince: undefined } : x)) }];
  assert.equal(holdtold.markTold('leo', plain.id, plain.n, { projects: listed, events, messages: [msg('leo', asked - 30 * 60 * 1000)] }).ok, true);
  // And a message after the new question marks it.
  assert.equal(holdtold.markTold('leo', h.id, h.n, { events, messages: [msg('leo', asked + 1000)] }).ok, true);
});

test('a re-hold with the same reason keeps the question\'s date (the same ask)', () => {
  const h = held();
  const first = read(h.id, h.n).onHoldAskedSince;
  assert.ok(first, 'CONTROL: the first mark is dated');
  tasks.setOnHold(h.id, h.n, true, { forPerson: true, because: 'needs your yes' });
  assert.equal(read(h.id, h.n).onHoldAskedSince, first);
});

test('the person answered after the message and before the mark: the answer is recorded, so it never reads as still waiting', () => {
  const h = held();
  const since = markedAt(h);
  const person = { at: new Date(since + 5000).toISOString(), text: 'yes, 40', delivery: { state: 'placed' } };   // the person's own line has no from
  const out = holdtold.markTold('leo', h.id, h.n, { messages: [msg('leo', since + 1000), person] });
  assert.equal(out.ok, true);
  assert.equal(out.answered, true);
  assert.equal(read(h.id, h.n).onHoldAnsweredAt, person.at);
  // CONTROL: with no later line from the person, nothing is recorded as answered.
  const h2 = held();
  const out2 = holdtold.markTold('leo', h2.id, h2.n, { messages: [msg('leo', markedAt(h2) + 1000), { ...person, at: new Date(markedAt(h2)).toISOString() }] });
  assert.equal(out2.answered, undefined);
  assert.equal(read(h2.id, h2.n).onHoldAnsweredAt, undefined);
});

test('a hold in an archived project is refused plainly, not as a failure', () => {
  const h = held();
  const p = projects.get(h.id);
  const out = holdtold.markTold('leo', h.id, h.n, { projects: [{ ...p, archived: true }], messages: [msg('leo', Date.now() + 1000)] });
  assert.equal(out.status, 409);
  assert.match(out.because, /archived/);
});

test('only a line the person wrote and the agent got counts as their answer: not a menu keystroke, a row sent for them, or one never delivered', () => {
  const placed = { state: 'placed' };
  for (const [name, row] of [
    ['a menu answer', { text: '1', wire: '1', delivery: placed }],
    ['the board\'s automatic hello', { text: 'hello', automatic: true, delivery: placed }],
    ['a line never delivered', { text: 'yes, 40', delivery: { state: 'queued' } }],
  ]) {
    const h = held();
    const since = markedAt(h);
    const out = holdtold.markTold('leo', h.id, h.n, { messages: [msg('leo', since + 1000), { ...row, at: new Date(since + 5000).toISOString() }] });
    assert.equal(out.ok, true, name);
    assert.equal(out.answered, undefined, name);
    assert.equal(read(h.id, h.n).onHoldAnsweredAt, undefined, name);
  }
});

test('the question\'s date goes with the mark: unhold, or the mark taken off, leaves none behind', () => {
  const a = held();
  assert.ok(read(a.id, a.n).onHoldAskedSince, 'CONTROL: dated while for-you');
  tasks.setOnHold(a.id, a.n, false);
  assert.equal(read(a.id, a.n).onHoldAskedSince, undefined, 'unhold');
  const b = held();
  tasks.setOnHold(b.id, b.n, true, { forPerson: false });
  assert.equal(read(b.id, b.n).onHoldAskedSince, undefined, 'the mark taken off, still on hold');
});

test('a line from the person sent before the hold was put is not recorded as its answer; the agent is told they wrote', () => {
  const h = held();
  const since = markedAt(h);
  // asked, the person wrote, and only then was the hold put: their line came before the question it would answer.
  const out = holdtold.markTold('leo', h.id, h.n, { messages: [msg('leo', since - 4 * 60 * 1000), { text: 'hm', at: new Date(since - 60 * 1000).toISOString(), delivery: { state: 'placed' } }] });
  assert.equal(out.ok, true);
  assert.equal(out.answered, undefined);
  assert.equal(read(h.id, h.n).onHoldAnsweredAt, undefined);
  // It came after the ask, so it may answer it: the agent is told they wrote, and reads it.
  assert.equal(out.wrote, true);
  // CONTROL: a line from before the ask is not "since that message".
  const h2 = held();
  const s2 = markedAt(h2);
  const out2 = holdtold.markTold('leo', h2.id, h2.n, { messages: [{ text: 'hm', at: new Date(s2 - 6 * 60 * 1000).toISOString(), delivery: { state: 'placed' } }, msg('leo', s2 - 4 * 60 * 1000)] });
  assert.equal(out2.ok, true);
  assert.equal(out2.wrote, undefined);
});

test('after a tell, a newer message marked again is taken as asking again, and reopens an answer', () => {
  const h = held();
  const since = markedAt(h);
  const answer = { text: '40', at: new Date(since + 2000).toISOString(), delivery: { state: 'placed' } };
  const first = holdtold.markTold('leo', h.id, h.n, { messages: [msg('leo', since + 1000), answer] });
  assert.equal(first.answered, true);
  assert.equal(read(h.id, h.n).onHoldAnsweredAt, answer.at, 'CONTROL: answered');
  const again = holdtold.markTold('leo', h.id, h.n, { messages: [msg('leo', since + 1000), answer, msg('leo', since + 3000, { text: 'ok, noted' })] });
  assert.equal(again.ok, true);
  assert.equal(again.already, undefined);
  assert.equal(read(h.id, h.n).onHoldToldCount, 2);
  assert.ok(Date.parse(read(h.id, h.n).onHoldLastToldAt) > Date.parse(answer.at));
});

test('the answer names the message it took, by its first words', () => {
  const h = held();
  const out = holdtold.markTold('leo', h.id, h.n, { messages: [msg('leo', markedAt(h) + 1000, { text: 'Which price\n  do you want?' })] });
  assert.equal(out.said, 'Which price do you want?');
  const h2 = held();
  const long = 'x'.repeat(80);
  assert.equal(holdtold.markTold('leo', h2.id, h2.n, { messages: [msg('leo', markedAt(h2) + 1000, { text: long })] }).said, 'x'.repeat(57) + '...');
});
