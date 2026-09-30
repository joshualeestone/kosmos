'use strict';
/* #4588 part 3: the Direct Message account line for an agent held by a colleague's pause on the same Google account. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { accountProblemOf } = require('./accountproblem');

test('#4588 part 3: a pool-held agy card gets its own line: no "add credits", no "send it a message", no promise, not typed into a manager; CONTROL: its own pause keeps PR A\'s line', () => {
  const until = new Date(Date.now() + 3600e3).toISOString();
  const held = accountProblemOf({ name: 'Ada', sessionName: 'ada', state: 'rate_limited', runner: 'antigravity', quotaUntil: null, poolUntil: until, stateEvidence: null });
  assert.ok(held, 'no account line for a pool-held card');
  assert.match(held.text, /waiting for its Google account's shared Antigravity quota/);
  assert.match(held.text, /It was reported paused until /);
  assert.doesNotMatch(held.text, /credits|send it a message|looks like|carries on|another/i, 'no advice to spend a turn, and no promise or claim it cannot keep');
  assert.equal(held.notify, false);
  const own = accountProblemOf({ name: 'Ada', sessionName: 'ada', state: 'rate_limited', runner: 'antigravity', quotaUntil: until, poolUntil: null, stateEvidence: null });
  assert.match(own.text, /has used up its Google account's Antigravity quota/, 'CONTROL');
  const stale = accountProblemOf({ name: 'Ada', sessionName: 'ada', state: 'rate_limited', runner: 'antigravity', quotaUntil: null, poolUntil: new Date(Date.now() - 60e3).toISOString(), stateEvidence: null });
  assert.ok(stale, 'a pool-held card with a past time got no line');
  assert.doesNotMatch(stale.text, /paused until/, 'a past poolUntil was said as "paused until"');
  assert.doesNotMatch(stale.text, /credits|send it a message|looks like/i, 'a stale pool-held card fell to the generic advice');
  assert.match(stale.text, /shared Antigravity quota/);
});
