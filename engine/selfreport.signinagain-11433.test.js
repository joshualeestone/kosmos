'use strict';

/* kosmos#11433: a Claude agent whose sign-in was refused, then signed in again without a restart, answers its next message,
   and its card must stop saying the sign-in is broken. */

// Sandbox the store BEFORE requiring anything (store.js resolves its root at module load).
require('../test-support/tmpscope');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
process.env.AGENT_WORKFORCE_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-selfreport-11433-'));

const test = require('node:test');
const assert = require('node:assert/strict');
const selfreport = require('./selfreport');
const sendertoken = require('./sendertoken');
const store = require('./store');

const RUN = 'a0a0a0a0a001';
const idle = { state: 'idle', because: 'finished responding', auto: true, instance: RUN, runner: 'claude' };
const working = { state: 'working', because: 'answering a prompt', auto: true, instance: RUN, runner: 'claude' };
const block = (kind) => ({ state: 'blocked', on: 'provider api (' + kind + ')', owner: 'provider', auto: true, instance: RUN, runner: 'claude' });
const put = (who, entry) => selfreport.record(who, entry).recorded;

test('kosmos#11433: a Claude turn that ends well clears its sign-in block, in the same run', () => {
  const who = 'signed-in-again-11433';
  assert.equal(put(who, idle), true);
  assert.equal(put(who, block('authentication_failed')), true);
  assert.equal(put(who, working), false, 'a turn that has only started cleared it');
  assert.equal(selfreport.read(who).state, 'blocked');
  assert.equal(put(who, idle), true, 'the card keeps saying the sign-in is broken');
  assert.equal(selfreport.read(who).state, 'idle');
});

test('kosmos#11433: several refused turns in a row, with a server error among them, still clear', () => {
  const who = 'several-11433';
  assert.equal(put(who, idle), true);
  for (const kind of ['authentication_failed', 'server_error', 'authentication_failed']) assert.equal(put(who, block(kind)), true);
  assert.equal(put(who, idle), true);
  assert.equal(selfreport.read(who).state, 'idle');
});

test('kosmos#11433: a refused turn after that blocks it again', () => {
  const who = 'again-11433';
  for (const e of [idle, block('authentication_failed'), idle, block('authentication_failed')]) assert.equal(put(who, e), true);
  assert.equal(selfreport.read(who).state, 'blocked');
});

test('kosmos#11433: a question or a block the agent raised before the refusal is kept', () => {
  const ask = 'question-11433';
  assert.equal(put(ask, { state: 'needs_you', because: 'which account should this use?', instance: RUN }), true);
  assert.equal(put(ask, block('authentication_failed')), true);
  assert.equal(put(ask, idle), false, 'a question under the block was lost');
  const own = 'own-block-11433';
  assert.equal(put(own, { state: 'blocked', on: 'provider api (authentication_failed)', owner: 'Josh', instance: RUN }), true);
  assert.equal(put(own, idle), false, 'a block the agent reported itself was cleared');
});

test('kosmos#11433: another runner, or an unknown one, keeps its sign-in block', () => {
  for (const runner of ['codex', 'gemini', 'grok', 'qwen', undefined]) {
    const who = 'runner-' + runner + '-11433';
    assert.equal(put(who, { ...block('authentication_failed'), runner }), true);
    assert.equal(put(who, { ...idle, runner }), false, runner + ' was cleared');
  }
});

test('kosmos#11433: a usage limit, billing and a bad request keep their block on Claude', () => {
  for (const kind of ['rate_limit', 'billing_error', 'invalid_request', 'unknown', 'an api error']) {
    const who = 'kind-' + kind.replace(/ /g, '-') + '-11433';
    assert.equal(put(who, block(kind)), true);
    assert.equal(put(who, idle), false, kind + ' was cleared');
  }
});

test('kosmos#11433: the runner is not stored on the line', () => {
  const who = 'not-stored-11433';
  assert.equal(put(who, idle), true);
  assert.doesNotMatch(fs.readFileSync(selfreport.fileFor(who), 'utf8'), /runner/);
});

test('kosmos#11433: after a restart, a sign-in block over the ended run\'s other blocks still clears (kosmos#8782)', () => {
  for (const kind of ['rate_limit', 'billing_error', 'an api error']) {
    const who = 'ended-run-' + kind.replace(/ /g, '-') + '-11433';
    const now = 'b0b0b0b0b002';
    fs.mkdirSync(sendertoken.DIR, { recursive: true });
    fs.writeFileSync(path.join(sendertoken.DIR, store.safeKey(who) + '.json'), JSON.stringify({ tokens: [{ token: 'test-token', instance: now }] }));
    for (const e of [idle, block(kind), block('authentication_failed')]) assert.equal(put(who, e), true);
    assert.equal(put(who, { ...idle, instance: now }), true, kind + ' under the sign-in block kept it');
    assert.equal(selfreport.read(who).state, 'idle');
  }
});

test('kosmos#12121: in the same run, a usage limit under the sign-in block no longer keeps it (it did in #11433)', () => {
  const who = 'limit-under-11433';
  for (const e of [idle, block('rate_limit'), block('authentication_failed')]) assert.equal(put(who, e), true);
  assert.equal(put(who, idle), true);
  assert.equal(selfreport.read(who).state, 'idle');
});

test('kosmos#12121: any other automatic block under the sign-in block still keeps it (billing, a bad request, an unknown error)', () => {
  for (const kind of ['billing_error', 'invalid_request', 'an api error']) {
    const who = 'other-under-12121-' + kind.replace(/ /g, '-');
    for (const e of [idle, block(kind), block('authentication_failed')]) assert.equal(put(who, e), true);
    assert.equal(put(who, idle), false, kind + ' under the sign-in block was cleared');
  }
});

test('kosmos#12121: the agent\'s own question under the usage limit and the sign-in block still keeps it', () => {
  const who = 'asked-under-limit-12121';
  const asked = { state: 'needs_you', because: 'which branch?', instance: RUN };
  for (const e of [idle, asked, block('rate_limit'), block('authentication_failed')]) assert.equal(put(who, e), true);
  assert.equal(put(who, idle), false, 'the question under both blocks was dropped');
  assert.equal(selfreport.read(who).state, 'blocked');
});

test('kosmos#12121: a usage limit left by an earlier run under the sign-in block no longer keeps it either', () => {
  const who = 'limit-older-run-12121';
  const older = { ...block('rate_limit'), instance: 'a0a0a0a0a0a1' };
  for (const e of [idle, older, block('authentication_failed')]) assert.equal(put(who, e), true);
  assert.equal(put(who, idle), true);
  assert.equal(selfreport.read(who).state, 'idle');
});

test('kosmos#12121: a passing error over the sign-in block over a usage limit no longer keeps it', () => {
  const who = 'limit-signin-passing-12121';
  for (const e of [idle, block('rate_limit'), block('authentication_failed'), block('server_error')]) assert.equal(put(who, e), true);
  assert.equal(put(who, idle), true);
  assert.equal(selfreport.read(who).state, 'idle');
});

test('kosmos#12121: a usage limit under a passing error with no sign-in block still keeps it', () => {
  const who = 'limit-passing-only-12121';
  for (const e of [idle, block('rate_limit'), block('server_error')]) assert.equal(put(who, e), true);
  assert.equal(put(who, idle), false);
  assert.equal(selfreport.read(who).state, 'blocked');
});

test('kosmos#12121: a usage limit under the sign-in block of a runner other than Claude still keeps it', () => {
  const who = 'limit-under-grok-12121';
  for (const e of [idle, block('rate_limit'), block('authentication_failed')]) assert.equal(put(who, e), true);
  assert.equal(put(who, { ...idle, runner: 'grok' }), false);
});

test('kosmos#12121: a usage limit standing alone is not cleared by an idle (its rule is unchanged)', () => {
  const who = 'limit-alone-12121';
  for (const e of [idle, block('rate_limit')]) assert.equal(put(who, e), true);
  assert.equal(put(who, idle), false);
});
