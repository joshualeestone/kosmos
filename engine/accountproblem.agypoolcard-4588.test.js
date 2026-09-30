'use strict';
/* #4588 part 3: the Direct Message account line for an agent held by a colleague's pause on the same Google account. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { accountProblemOf } = require('./accountproblem');

test('#4588 part 3: a pool-held agy card gets its own line: no "add credits", no "send it a message", not typed into a manager; CONTROL: its own pause keeps PR A\'s line', () => {
  const until = new Date(Date.now() + 3600e3).toISOString();
  const held = accountProblemOf({ name: 'Ada', sessionName: 'ada', state: 'rate_limited', runner: 'antigravity', quotaUntil: null, poolUntil: until, stateEvidence: null });
  assert.ok(held, 'no account line for a pool-held card');
  assert.match(held.text, /waiting for its Google account's shared Antigravity quota/);
  assert.match(held.text, /carries on by itself/);
  assert.doesNotMatch(held.text, /credits|send it a message|looks like/i);
  assert.equal(held.notify, false);
  const own = accountProblemOf({ name: 'Ada', sessionName: 'ada', state: 'rate_limited', runner: 'antigravity', quotaUntil: until, poolUntil: null, stateEvidence: null });
  assert.match(own.text, /has used up its Google account's Antigravity quota/, 'CONTROL');
});
