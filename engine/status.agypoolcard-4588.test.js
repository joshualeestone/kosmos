'use strict';
/* #4588 part 3: an Antigravity agent whose own quota reset has passed, while another agent on the same Google account
   is still paused (one account, one quota), reads Paused with the pool's reset, not "the quota reset at". */
const test = require('node:test');
const assert = require('node:assert/strict');
const status = require('./status');
const agyquota = require('./agyquota');

const RESET = '2026-09-28T22:11:54.000Z';
const OWN = Date.parse(RESET);
const UNKNOWN = { state: status.STATE.UNKNOWN, confidence: status.CONFIDENCE.NONE, because: 'cannot read agy' };
const quota = () => ({ found: true, state: 'idle', by: 'auto', until: RESET, because: status.QUOTA_REPORT_PREFIX + ' Google said: ...' });
test.beforeEach(() => { agyquota.POOL_MEMO.bySession.clear(); agyquota.POOL_MEMO.seen.clear(); });

test('#4588 part 3: own reset passed, pool still paused by a colleague: Paused, with poolUntil and NOT quotaUntil', () => {
  const later = OWN + 3600e3;
  agyquota.POOL_MEMO.bySession.set('colleague', later);
  const r = status.reconcileReport(quota(), UNKNOWN, OWN + 60e3);
  assert.equal(r.state, status.STATE.RATE_LIMITED);
  assert.equal(r.poolUntil, new Date(later).toISOString());
  assert.equal(r.quotaUntil, undefined, 'the pool time must not ride in quotaUntil, which feeds the pool memory');
  assert.match(r.because, /another agent on this Google account is still paused until/);
  assert.doesNotMatch(r.because, /has not picked up again/);
});

test('#4588 part 3 CONTROLS: an empty memory, or a pool reset no later than its own, keeps the post-reset wording', () => {
  const after = OWN + 60e3;
  let r = status.reconcileReport(quota(), UNKNOWN, after);
  assert.equal(r.state, status.STATE.IDLE);
  assert.match(r.because, /its turn stopped when its Google quota ran out and has not picked up again/);
  agyquota.POOL_MEMO.bySession.set('colleague', OWN);            // the pool's reset is its own (already passed)
  r = status.reconcileReport(quota(), UNKNOWN, after);
  assert.equal(r.state, status.STATE.IDLE, 'a pool reset not after its own is not a colleague holding it');
  // And before its own reset it is the ordinary pause (PR A), whatever the pool says.
  agyquota.POOL_MEMO.bySession.set('colleague', OWN + 3600e3);
  r = status.reconcileReport(quota(), UNKNOWN, OWN - 60e3);
  assert.equal(r.quotaUntil, RESET);
  assert.equal(r.poolUntil, undefined);
});

test('#4588 part 3: the card copies poolUntil to the board (snapshot field)', () => {
  const src = require('node:fs').readFileSync(require('node:path').join(__dirname, 'status.js'), 'utf8');
  assert.match(src, /^\s*poolUntil: typeof status\.poolUntil === 'string' \? status\.poolUntil : null,$/m);
});
