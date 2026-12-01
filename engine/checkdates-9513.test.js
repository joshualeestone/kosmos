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
process.env.AGENT_WORKFORCE_PROJECTS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-cd-proj-'));

const test = require('node:test');
const assert = require('node:assert/strict');
const { waitsForADate } = require('./checkdates');
const nudge = require('./agentnudge');

const at = (y, mo, d, h = 10) => new Date(y, mo - 1, d, h, 0, 0, 0).getTime();
const NOW = at(2026, 12, 1);
const met = (how = 'x') => ({ met: true, how, by: 'mara', at: '2026-11-30T00:00:00.000Z' });
const unmet = (more = {}) => ({ met: false, how: 'x', by: 'mara', at: '2026-11-30T00:00:00.000Z', ...more });
const T = (doneWhen, doneWhenResults, more = {}) => ({ number: 1, sentence: 'watch it', doneWhen, ...(doneWhenResults ? { doneWhenResults } : {}),
  parts: [{ id: 1, n: 1, sentence: 'watch it', who: 'mara', createdAt: '2026-11-01T00:00:00.000Z' }], createdAt: '2026-11-01T00:00:00.000Z', ...more });

test('the card: both due checks reported, the next one dated in the future', () => {
  const t = T(['2026-11-20: it runs', '2026-11-27: it runs', '2026-12-04: it runs'], [met(), met(), null]);
  assert.equal(waitsForADate(t, NOW), true);
  assert.equal(waitsForADate(t, at(2026, 12, 3, 23)), true, 'the evening before');
  assert.equal(waitsForADate(t, at(2026, 12, 4, 0)), false, 'the day itself');
  assert.equal(waitsForADate(T(t.doneWhen, [met(), null, null]), NOW), false, 'a due check not reported');
  assert.equal(waitsForADate(T(t.doneWhen, [met(), unmet(), null]), NOW), false, 'a due check reported unmet is work left');
  assert.equal(waitsForADate(T(t.doneWhen, [met(), unmet({ movedTo: 7 }), null]), NOW), true, 'its unmet part went to another task');
});

test('two future checks: the earliest decides', () => {
  const t = T(['2026-12-09: second', '2026-12-04: first']);
  assert.equal(waitsForADate(t, at(2026, 12, 3)), true);
  assert.equal(waitsForADate(t, at(2026, 12, 4)), false);
});

test('only words that begin with a not-before date count', () => {
  for (const w of ['2026-12-04: it runs', 'On 2026-12-04 it runs', 'after 2026-12-04 nobody asked', 'From 2026-12-04, the new page', 'not before 2026-12-04: look', 'Check again on 2026-12-04', 'recheck on 2026-12-04']) {
    assert.equal(waitsForADate(T([w]), NOW), true, w);
  }
  for (const w of ['by 2026-12-04 the draft is sent', 'before 2026-12-04 it is sent', 'until 2026-12-04 it stays up', 'sent by 2026-12-04', 'the 2026-12-04 export is read', '2026-02-30: no such day', '2026-12-045', '2026-11-30: past', 'on Friday', '']) {
    assert.equal(waitsForADate(T([w]), NOW), false, w);
  }
  assert.equal(waitsForADate(T(['after 2026-12-04 nobody asked']), at(2026, 12, 4)), true, '"after" waits out the day itself');
  assert.equal(waitsForADate(T(['after 2026-12-04 nobody asked']), at(2026, 12, 5, 0)), false);
});

test('no checks, or every check met, is not waiting', () => {
  assert.equal(waitsForADate(T(undefined), NOW), false);
  assert.equal(waitsForADate(T(['2026-12-04: it runs'], [met()]), NOW), false);
  assert.equal(waitsForADate(null, NOW), false);
});

test('the nudge: nothing to name until the day, then the task; an undated task beside it is still named', () => {
  const dated = T(['2026-12-04: it runs']);
  const p = [{ id: 'p', name: 'P', agents: ['mara'], tasks: [dated] }];
  assert.deepEqual(nudge.openParts('mara', p, NOW), []);
  assert.deepEqual(nudge.openParts('mara', p, at(2026, 12, 4)).map((x) => x.n), [1]);
  const two = [{ id: 'p', name: 'P', agents: ['mara'], tasks: [dated, { ...T(undefined), number: 2 }] }];
  assert.deepEqual(nudge.openParts('mara', two, NOW).map((x) => x.n), [2]);
});

test('the sweep itself uses its own clock', () => {
  const p = [{ id: 'p', name: 'P', agents: ['mara'], tasks: [T(['2026-12-04: it runs'])] }];
  const card = { sessionName: 'mara', name: 'Mara', state: 'idle', stateConfidence: 'high', isNamedOurs: true, isAgentPane: true, target: 'mara:0.0' };
  const go = (now) => { const sent = []; nudge.sweepOnce({ toAsk: [{ session: 'mara', from: 'idle', to: 'idle' }], next: new Map([['mara', {}]]), roster: [card], projects: p, book: new Map(), sent: [], now,
    intervalMs: 900000, limit: { on: false }, deliver: (s, text) => { sent.push(text); return { state: 'placed' }; }, DELIVERY: { PLACED: 'placed' } }); return sent.length; };
  assert.equal(go(at(2026, 12, 4)), 1, 'CONTROL: on the day it is nudged');
  assert.equal(go(NOW), 0);
});
