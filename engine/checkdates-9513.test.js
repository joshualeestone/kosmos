'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#9513: the Prompter does not nudge an agent about a task whose every open done-when check waits for a day to come,
 * and does again when the first day arrives. Times are local, as the board's calendar is.
 *
 *   node --test engine/checkdates-9513.test.js
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
process.env.AGENT_WORKFORCE_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-cd-data-'));
process.env.AGENT_WORKFORCE_LAUNCH = require('node:path').join(process.env.AGENT_WORKFORCE_DATA, 'launch-jobs');   // kosmos#10167: never this computer's real launch jobs
process.env.AGENT_WORKFORCE_PROJECTS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-cd-proj-'));

const test = require('node:test');
const assert = require('node:assert/strict');
const { waitsForADate } = require('./checkdates');
const fleet = require('../test-support/fleet');
test.after(() => { try { fleet.restore(); } catch { /* best effort */ } });
const card = fleet.install([fleet.agent('mara', { state: 'idle' })]).agents[0];
const MARA = card.sessionName;
const nudge = require('./agentnudge');

const at = (y, mo, d, h = 10) => new Date(y, mo - 1, d, h, 0, 0, 0).getTime();
const NOW = at(2026, 12, 1);
const met = (how = 'x') => ({ met: true, how, by: 'mara', at: '2026-11-30T00:00:00.000Z' });
const unmet = (more = {}) => ({ met: false, how: 'x', by: 'mara', at: '2026-11-30T00:00:00.000Z', ...more });
const T = (doneWhen, doneWhenResults, more = {}) => ({ number: 1, sentence: 'watch it', doneWhen, ...(doneWhenResults ? { doneWhenResults } : {}),
  parts: [{ id: 1, n: 1, sentence: 'watch it', who: MARA, createdAt: '2026-11-01T00:00:00.000Z' }], createdAt: '2026-11-01T00:00:00.000Z', ...more });
/* The card's task: what was due is reported, the last waits for `words`. */
const W = (words, more) => T(['2026-11-20: it runs', words], [met(), null], more);
const waits = (t, now = NOW, who = MARA) => waitsForADate(t, who, now);

test('the card: both due checks reported, the next one dated in the future', () => {
  const t = T(['2026-11-20: it runs', '2026-11-27: it runs', '2026-12-04: it runs'], [met(), met(), null]);
  assert.equal(waits(t), true);
  assert.equal(waits(t, at(2026, 12, 3, 23)), true, 'the evening before');
  assert.equal(waits(t, at(2026, 12, 4, 0)), false, 'the day itself');
  assert.equal(waits(T(t.doneWhen, [met(), null, null])), false, 'a due check not reported');
  assert.equal(waits(T(t.doneWhen, [met(), unmet(), null])), false, 'a due check reported unmet is work left');
  assert.equal(waits(T(t.doneWhen, [met(), unmet({ movedTo: 7 }), null])), true, 'its unmet part went to another task');
  assert.equal(waits(T(t.doneWhen, [met(), met(), unmet()])), false, 'looked at early and found unmet is work left');
});

test('two future checks: the earliest decides', () => {
  const t = T(['it starts', '2026-12-09: second', '2026-12-04: first'], [met(), null, null]);
  assert.equal(waits(t, at(2026, 12, 3)), true);
  assert.equal(waits(t, at(2026, 12, 4)), false);
});

test('only words that begin with a day nothing can be done before count; a deadline never does', () => {
  for (const w of ['2026-12-04: it runs', '2026-12-04', 'On 2026-12-04: it runs', 'after 2026-12-04 nobody asked', 'not before 2026-12-04: look', 'no earlier than 2026-12-04 look', 'Check on 2026-12-04', 'check again on 2026-12-04 that it runs', 'recheck on 2026-12-04']) {
    assert.equal(waits(W(w)), true, w);
  }
  for (const w of ['by 2026-12-04 the draft is sent', 'before 2026-12-04 it is sent', 'until 2026-12-04 it stays up', 'sent by 2026-12-04', 'the 2026-12-04 export is read', '2026-12-04 export is read',
    '2026-12-04 at the latest: sent', '2026-12-04: the deadline for the draft', '2026-12-04: or sooner', 'on 2026-12-04, or before if ready', 'on 2026-12-04 the newsletter goes out',
    'from 2026-12-04 the page shows the new price', 'starting 2026-12-04 it runs', '2026-12-04T02:00Z: it runs', 'after 2026-12-04T02:00Z', '2026-02-30: no such day', '2026-13-01: no such month', '2026-12-045: x', '2026-11-30: past', '2027-12-04: far off', '9999-12-31: never', 'on Friday: x', '']) {
    assert.equal(waits(W(w)), false, w);
  }
  assert.equal(waits(W('after 2026-12-04 nobody asked'), at(2026, 12, 4)), true, '"after" waits out the day itself');
  assert.equal(waits(W('after 2026-12-04 nobody asked'), at(2026, 12, 5, 0)), false);
  assert.equal(waits(W('2027-03-01: the last one')), true, 'ninety days');
  assert.equal(waits(W('2027-03-02: the last one')), false, 'one more');
});

test('not waiting: nothing reported, all met, given since, a colleague\'s part, a repeat, a passed due date, another agent asking', () => {
  assert.equal(waits(T(['2026-12-04: it runs'])), false, 'not begun');
  assert.equal(waits(T(undefined)), false);
  assert.equal(waits(T(['2026-12-04: it runs'], [met()])), false);
  assert.equal(waits(null), false);
  const part = { id: 1, n: 1, sentence: 'x', who: MARA, createdAt: '2026-11-01T00:00:00.000Z' };
  assert.equal(waits(W('2026-12-04: x', { parts: [{ ...part, movedAt: '2026-11-30T12:00:00.000Z' }] })), false, 'given after the report');
  assert.equal(waits(W('2026-12-04: x', { parts: [part, { ...part, id: 2, who: 'kai' }] })), false, 'a colleague still has a part');
  assert.equal(waits(W('2026-12-04: x', { parts: [part, { ...part, id: 2, who: 'kai', closedAt: '2026-11-20T00:00:00.000Z' }] })), true, 'CONTROL: theirs is closed');
  assert.equal(waits(W('2026-12-04: x', { repeat: { every: 'day', at: '09:00' } })), false);
  assert.equal(waits(W('2026-12-04: x', { dueDate: '2026-11-28' })), false);
  assert.equal(waits(W('2026-12-04: x', { dueDate: '2026-12-05' })), true, 'CONTROL');
  assert.equal(waits(W('2026-12-04: x'), NOW, 'kai'), false);
});

test('the nudge: nothing to name until the day, then the task; an undated task beside it is still named', () => {
  const dated = W('2026-12-04: it runs');
  const p = [{ id: 'p', name: 'P', agents: [MARA], tasks: [dated] }];
  assert.deepEqual(nudge.openParts(MARA, p, NOW), []);
  assert.deepEqual(nudge.openParts(MARA, p, at(2026, 12, 4)).map((x) => x.n), [1]);
  const two = [{ id: 'p', name: 'P', agents: [MARA], tasks: [dated, { ...T(undefined), number: 2 }] }];
  assert.deepEqual(nudge.openParts(MARA, two, NOW).map((x) => x.n), [2]);
});

const pass = (now, book, tasksOf) => { const sent = []; nudge.sweepOnce({ toAsk: [{ session: MARA, from: 'idle', to: 'idle' }], next: new Map([[MARA, { open: true }]]), roster: [card],
  projects: [{ id: 'p', name: 'P', agents: [MARA], tasks: tasksOf }], book, sent: [], now, intervalMs: 900000, limit: { on: false }, deliver: (s2, text) => { sent.push(text); return { state: 'placed' }; }, DELIVERY: { PLACED: 'placed' } }); return sent.length; };

test('the sweep: not before the day, and once on it, though the stall it was nudged in never ended', () => {
  const book = new Map();
  const due = T(['2026-11-20: it runs', '2026-12-04: it runs']);       // the first check is due and not reported
  assert.equal(pass(NOW, book, [due]), 1, 'CONTROL: nudged about the due check');
  const reported = W('2026-12-04: it runs');
  for (const d of [1, 2, 3]) assert.equal(pass(at(2026, 12, d, 12), book, [reported]), 0, 'Dec ' + d);
  assert.equal(pass(at(2026, 12, 4, 9), book, [reported]), 1, 'the day came');
  assert.equal(pass(at(2026, 12, 4, 10), book, [reported]), 0, 'once');
});

test('other work given while it waits keeps the stall\'s rule; the waited task still re-arms; spent tries stay spent', () => {
  const book = new Map(); const waiting = W('2026-12-04: it runs'); const other = { ...T(undefined), number: 2 };
  assert.equal(pass(NOW, book, [T(['2026-11-20: it runs', '2026-12-04: it runs'])]), 1);
  assert.equal(pass(NOW + 3600000, book, [waiting]), 0);
  assert.equal(pass(NOW + 7200000, book, [waiting, other]), 0, 'new work in a stall already nudged');
  assert.equal(pass(at(2026, 12, 4, 9), book, [waiting, other]), 1, 'the day came');
  const both = new Map();
  assert.equal(pass(NOW, both, [waiting, other]), 1, 'nudged about the other work');
  assert.equal(pass(NOW + 3600000, both, [waiting, other]), 0);
  const texts = [];
  nudge.sweepOnce({ toAsk: [{ session: MARA, from: 'idle', to: 'idle' }], next: new Map([[MARA, { open: true }]]), roster: [card], projects: [{ id: 'p', name: 'P', agents: [MARA], tasks: [{ ...other, sentence: 'the other job' }, { ...waiting, number: 1 }] }],
    book: both, sent: [], now: at(2026, 12, 4, 9), intervalMs: 900000, limit: { on: false }, deliver: (x, text) => { texts.push(text); return { state: 'placed' }; }, DELIVERY: { PLACED: 'placed' } });
  assert.equal(texts.length, 1, 'the day came, after a nudge about other work');
  assert.match(texts[0], /watch it/); assert.doesNotMatch(texts[0], /the other job/, 'nudged about the other work again');
  const spent = new Map([[MARA, { nudgedAt: null, tries: 3, delivery: 'x' }]]);
  let bounds = 0;
  nudge.sweepOnce({ toAsk: [{ session: MARA, from: 'idle', to: 'idle' }], next: new Map([[MARA, { open: true }]]), roster: [card], projects: [{ id: 'p', name: 'P', agents: [MARA], tasks: [waiting] }],
    book: spent, sent: [], now: NOW, intervalMs: 900000, limit: { on: false }, deliver: () => ({ state: 'placed' }), DELIVERY: { PLACED: 'placed' }, bound: () => { bounds += 1; } });
  assert.equal(bounds, 0, 'an agent that waits was shown as given up');
  assert.equal(pass(at(2026, 12, 4, 9), spent, [waiting]), 0, 'three tries that reached nothing were forgotten');
});

test('a waiting task in a paused project leaves no mark', () => {
  const seen = {};
  nudge.openParts(MARA, [{ id: 'p', name: 'P', paused: true, agents: [MARA], tasks: [W('2026-12-04: it runs')] }], NOW, seen);
  assert.deepEqual(seen, {});
});

test('the one-nudge-per-stall rule is unchanged for everything else', () => {
  const book = new Map(); const plain = { ...T(undefined), number: 2 };
  assert.equal(pass(NOW, book, [plain]), 1);
  assert.equal(pass(NOW + 3600000, book, []), 0, 'finished');
  assert.equal(pass(NOW + 7200000, book, [plain]), 0, 'work again in the same stall');
});

test('the person\'s check-in does not list an agent that waits for a day', () => {
  const p = [{ id: 'p', name: 'P', agents: [MARA], tasks: [W('2026-12-04: it runs')] }];
  const ask = [{ session: MARA, from: 'idle', to: 'idle' }];
  assert.deepEqual(nudge.realStalls(ask, p, NOW), []);
  assert.equal(nudge.realStalls(ask, p, at(2026, 12, 4)).length, 1, 'CONTROL');
});

test('kosmos#9803: a met report made before its file was replaced is work left, not a wait', () => {
  const t = T(['2026-11-20: it runs', '2026-11-27: it runs', '2026-12-04: it runs'], [met(), met(), null]);
  assert.equal(waits(t), true, 'CONTROL: the same task with plain reports waits');
  const stale = { ...met(), replaced: { name: 'r.md', at: '2026-11-30T01:00:00.000Z' } };
  assert.equal(waits(T(t.doneWhen, [met(), stale, null])), false);
});
