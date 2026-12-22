'use strict';
/* kosmos#11722 (from a feedback report on 0.8.71): an agent that re-checks the same wait and refreshes its `blocked` report
   with the same words keeps the original run (#11383, by design), but nothing showed that the refresh happened. A block
   re-reported now carries `confirmedAt`, the latest line's time, and the over-a-day reminder says it; the reminder's day
   count still runs from the run's start. A block reported once shows no confirmation. */
require('../test-support/tmpscope');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
process.env.AGENT_WORKFORCE_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-blockedconfirm-11722-'));

const test = require('node:test');
const assert = require('node:assert/strict');
const selfreport = require('./selfreport');
const nudge = require('./stalereport-nudge');
const localstamp = require('./localstamp');

/* Writes report lines with chosen times (record() stamps the clock, and the rule is about times). */
function writeReports(name, rows) {
  const file = selfreport.fileFor(name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
}

const DAY1 = '2026-12-15T09:00:00.000Z';
const LATER = '2026-12-16T05:00:00.000Z';   // 20 hours after DAY1
const NOW = Date.parse('2026-12-16T10:00:00.000Z');   // 25 hours after DAY1
const card = { stateReported: true, state: 'blocked' };
const block = { state: 'blocked', by: 'agent', because: 'waiting on the release gate', on: 'the release gate' };

test('#11722 the same block re-reported carries when it was last confirmed, and the reminder says so', () => {
  writeReports('confirmed', [{ ...block, at: DAY1 }, { ...block, at: LATER }]);
  const r = selfreport.read('confirmed');
  assert.equal(r.confirmedAt, LATER, 'the refresh is the confirmation');
  assert.equal(r.askedAt, DAY1, 'the run still starts at the first report (#11383)');
  const p = nudge.plan(card, r, null, NOW, null);
  assert.equal(p.act, 'nudge', 'still reminded, from the run start: ' + p.because);
  assert.equal(p.ageMs, NOW - Date.parse(DAY1), 'the age counts from the run start, not the refresh');
  const text = nudge.nudgeText(r, p.ageMs);
  assert.ok(text.includes('has been standing for over a day. You last confirmed it ' + localstamp.stampWords(LATER) + '. '),
    'the reminder does not say when it was last confirmed: ' + text);
});

test('#11722 CONTROL: a block reported once shows no confirmation, and its reminder reads as before', () => {
  writeReports('once', [{ ...block, at: DAY1 }]);
  const r = selfreport.read('once');
  assert.equal(r.confirmedAt, null);
  const p = nudge.plan(card, r, null, NOW, null);
  assert.equal(p.act, 'nudge');
  assert.equal(nudge.nudgeText(r, p.ageMs), 'Kosmos here, a reminder: Your own `blocked` report has been standing for over a day. '
    + 'If it is no longer in your way, clear it with: kosmos report clear. If it still holds, leave it. '
    + 'To see your card as the person sees it, run: kosmos report show');
});

test('#11722 a block re-set on something else is a new run, so nothing was confirmed yet', () => {
  writeReports('reset', [{ ...block, at: DAY1 }, { ...block, on: 'a review from the design lead', at: LATER }]);
  const r = selfreport.read('reset');
  assert.equal(r.askedAt, LATER);
  assert.equal(r.confirmedAt, null);
});

test('#11722 a confirmation belongs to the latest run: another state between two blocks starts the count again', () => {
  writeReports('between', [{ ...block, at: DAY1 }, { state: 'working', by: 'agent', at: LATER }, { ...block, at: '2026-12-16T06:00:00.000Z' }]);
  const r = selfreport.read('between');
  assert.equal(r.askedAt, '2026-12-16T06:00:00.000Z');
  assert.equal(r.confirmedAt, null, 'one line in the latest run');
});

test('#11722 only the agent\'s own block: Kosmos\'s automatic block and a repeated question carry none', () => {
  const auto = { state: 'blocked', by: 'auto', because: 'provider api (overloaded)', on: 'provider api (overloaded)' };
  writeReports('auto', [{ ...auto, at: DAY1 }, { ...auto, at: LATER }]);
  assert.equal(selfreport.read('auto').confirmedAt, null, 'an automatic block is not a check anyone made');
  const ask = { state: 'needs_you', by: 'agent', because: 'which plan do you want?' };
  writeReports('ask', [{ ...ask, at: DAY1 }, { ...ask, at: LATER }]);
  const q = selfreport.read('ask');
  assert.equal(q.askedAt, DAY1, 'control: the question is one run');
  assert.equal(q.confirmedAt, null, 'a question asked again is not a confirmed block');
});

test('#11722 a block whose latest line is not the agent\'s own (a person\'s, or no writer recorded) carries none', () => {
  writeReports('byop', [{ ...block, by: 'operator', at: DAY1 }, { ...block, by: 'operator', at: LATER }]);
  assert.equal(selfreport.read('byop').askedAt, DAY1, 'control: one run');
  assert.equal(selfreport.read('byop').confirmedAt, null);
  const legacy = { ...block }; delete legacy.by;
  writeReports('legacy', [{ ...legacy, at: DAY1 }, { ...legacy, at: LATER }]);
  assert.equal(selfreport.read('legacy').confirmedAt, null);
});
