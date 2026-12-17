'use strict';
/* kosmos#11383 (from a daily feedback report): an agent re-set its `blocked` report hours earlier, on something else, and
   still got the "standing over a day" reminder, as the day was counted from the first block. A blocked report's run (its
   askedAt, which `kosmos report show` and the reminder both age it by) is now also keyed on what it is blocked on (--on).
   The same block reported again is still the same run (refreshing its time would hide a stale wait), and a question
   (needs_you) keeps its key, since its date also places it in the chat (#5943). */
require('../test-support/tmpscope');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
process.env.AGENT_WORKFORCE_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-stalereport-on-11383-'));

const test = require('node:test');
const assert = require('node:assert/strict');
const selfreport = require('./selfreport');
const nudge = require('./stalereport-nudge');

/* Writes report lines with chosen times (record() stamps the clock, and the run-start rule is about times). */
function writeReports(name, rows) {
  const file = selfreport.fileFor(name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
}

const DAY1 = '2026-12-15T09:00:00.000Z';
const LATER = '2026-12-16T05:00:00.000Z';   // 20 hours after DAY1
const NOW = Date.parse('2026-12-16T10:00:00.000Z');   // 25 hours after DAY1, 5 hours after LATER
const card = { stateReported: true, state: 'blocked' };

test('#11383 a block re-set on something else starts a new run: dated from the re-set, not reminded', () => {
  writeReports('reblock', [
    { state: 'blocked', by: 'agent', on: 'the release gate', at: DAY1 },
    { state: 'blocked', by: 'agent', on: 'a review from the design lead', at: LATER },
  ]);
  const r = selfreport.read('reblock');
  assert.equal(r.state, 'blocked');
  assert.equal(r.askedAt, LATER, 'the block is dated from the re-set on something else');
  assert.equal(nudge.plan(card, r, null, NOW, null).act, 'none', 'five hours old: no reminder');
});

test('#11383 CONTROL: the same block reported again stays one run, dated from the first, and is reminded', () => {
  writeReports('sameblock', [
    { state: 'blocked', by: 'agent', on: 'the release gate', at: DAY1 },
    { state: 'blocked', by: 'agent', on: 'the release gate', at: LATER },
  ]);
  const r = selfreport.read('sameblock');
  assert.equal(r.at, LATER, 'control: the latest line is the newest');
  assert.equal(r.askedAt, DAY1, 'the same block re-reported keeps its first time');
  const p = nudge.plan(card, r, null, NOW, null);
  assert.equal(p.act, 'nudge', 'over a day old: reminded (' + p.because + ')');
});

test('#11383 new words on a block still start a new run (unchanged), and so does a new --on with the same words', () => {
  writeReports('rewords', [
    { state: 'blocked', by: 'agent', because: 'waiting on the gate', at: DAY1 },
    { state: 'blocked', by: 'agent', because: 'waiting on a reviewer', at: LATER },
  ]);
  assert.equal(selfreport.read('rewords').askedAt, LATER);
  writeReports('reon', [
    { state: 'blocked', by: 'agent', because: 'cannot go on', on: 'the release gate', at: DAY1 },
    { state: 'blocked', by: 'agent', because: 'cannot go on', on: 'a reviewer', at: LATER },
  ]);
  assert.equal(selfreport.read('reon').askedAt, LATER);
});

test('#11383 a question keeps its key: the same words with a different --on are one ask (its chat placement holds)', () => {
  writeReports('askon', [
    { state: 'needs_you', by: 'agent', because: 'Which price?', on: 'the pricing page', at: DAY1 },
    { state: 'needs_you', by: 'agent', because: 'Which price?', on: 'the order form', at: LATER },
  ]);
  assert.equal(selfreport.read('askon').askedAt, DAY1);
});

test('#11383 review 1: adding --on to a block that had none is a new block; a Kosmos-written provider block keeps one run', () => {
  writeReports('addon', [
    { state: 'blocked', by: 'agent', because: 'waiting', at: DAY1 },
    { state: 'blocked', by: 'agent', because: 'waiting', on: 'the release gate', at: LATER },
  ]);
  assert.equal(selfreport.read('addon').askedAt, LATER);
  writeReports('outage', [
    { state: 'blocked', by: 'auto', on: 'provider api (rate_limit)', at: DAY1 },
    { state: 'blocked', by: 'auto', on: 'provider api (overloaded)', at: LATER },
  ]);
  assert.equal(selfreport.read('outage').askedAt, DAY1, 'one outage that changes kind is one wait');
});
