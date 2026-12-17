'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#11389 slice 2: engine/accountkey.js, the one copy of what `kosmos accounts key` decides and says (both CLIs).
 *
 *   node --test engine/accountkey-11389.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const ak = require('./accountkey');

const LISTED = { provider: 'xai', providerName: 'xAI Grok', dir: '/h/.grok-work', name: 'Work key', authMode: 'apikey', keyTail: 'a1b2' };
const LAPSED = { provider: 'xai', providerName: 'xAI Grok', dir: '/h/.grok-t5948', name: 't5948 test', authMode: null };
const GEM = { provider: 'google', providerName: 'Google Gemini', dir: '/h/.gemini-g1', authMode: 'apikey', keyTail: 'zz99' };
const DEFAULT = { provider: 'xai', dir: '/h/.grok', isDefault: true, name: 'Home', authMode: 'apikey' };
const SUB = { provider: 'xai', dir: '/h/.grok-sub', email: 'sub@example.com', authMode: 'subscription' };
const BOARD = { accounts: [LISTED, GEM, DEFAULT, SUB], unlistedAccounts: [LAPSED] };

test('kosmos#11389: an account whose key is gone (unlisted) is found by the name kosmos accounts prints for it', () => {
  assert.deepEqual(ak.target(200, BOARD, 'grok', 't5948 test'), { dir: '/h/.grok-t5948', route: 'grok' });
  assert.deepEqual(ak.target(200, BOARD, 'GROK', '  T5948 TEST '), { dir: '/h/.grok-t5948', route: 'grok' }, 'case and spaces');
});

test('kosmos#11389: a listed key account is found by its name, and one with no name by its key ending', () => {
  assert.deepEqual(ak.target(200, BOARD, 'grok', 'Work key'), { dir: '/h/.grok-work', route: 'grok' });
  assert.deepEqual(ak.target(200, BOARD, 'gemini', 'API key ending zz99'), { dir: '/h/.gemini-g1', route: 'gemini' });
});

test('kosmos#11389: the provider word must match the account (a Grok name is not a Gemini account)', () => {
  assert.match(ak.target(200, BOARD, 'gemini', 'Work key').fail, /no Gemini account called "Work key"/);
  assert.match(ak.target(200, BOARD, 'openai', 'Work key').fail, /gemini or grok/);
});

test('kosmos#11389: refusals: none by that name, two by that name, the default account, a subscription sign-in', () => {
  assert.match(ak.target(200, BOARD, 'grok', 'Nope').fail, /no Grok account called "Nope".*kosmos accounts lists them/);
  const twin = { accounts: [LISTED, Object.assign({}, LISTED, { dir: '/h/.grok-work2' })] };
  assert.match(ak.target(200, twin, 'grok', 'Work key').fail, /2 Grok accounts are called "Work key"/);
  assert.match(ak.target(200, BOARD, 'grok', 'Home').fail, /default Grok account/);
  assert.match(ak.target(200, BOARD, 'grok', 'sub@example.com').fail, /signs in rather than using a key/);
  // CONTROL: the same row listed twice (once listed, once unlisted, same folder) is one account, not two.
  const same = { accounts: [LISTED], unlistedAccounts: [LISTED] };
  assert.deepEqual(ak.target(200, same, 'grok', 'Work key'), { dir: '/h/.grok-work', route: 'grok' });
  // A Windows folder spelled two ways (case, slashes) in the two lists is one account too; two real folders are two.
  const spelled = { accounts: [{ provider: 'xai', dir: 'C:/H/.grok-w', name: 'W', authMode: 'apikey' }], unlistedAccounts: [{ provider: 'xai', dir: 'c:\\h\\.grok-w', name: 'W' }] };
  assert.deepEqual(ak.target(200, spelled, 'grok', 'W'), { dir: 'C:/H/.grok-w', route: 'grok' });
  const two = { accounts: [{ provider: 'xai', dir: 'C:/H/.grok-w', name: 'W', authMode: 'apikey' }, { provider: 'xai', dir: 'C:/H/.grok-x', name: 'W', authMode: 'apikey' }] };
  assert.match(ak.target(200, two, 'grok', 'W').fail, /2 Grok accounts are called "W"/);
});

test('kosmos#11389: a board that could not finish its account walk does not say "there is none" (it may be missing)', () => {
  const partial = Object.assign({}, BOARD, { unlistedAccounts: [], unlistedComplete: false });
  assert.match(ak.target(200, partial, 'grok', 't5948 test').fail, /could not finish checking every agent's account.*may be missing.*Try again in a minute/);
  // CONTROL: the same name on a complete walk is a plain "there is none"; a listed account still matches on a partial walk.
  assert.match(ak.target(200, Object.assign({}, partial, { unlistedComplete: true }), 'grok', 't5948 test').fail, /There is no Grok account called/);
  assert.deepEqual(ak.target(200, partial, 'grok', 'Work key'), { dir: '/h/.grok-work', route: 'grok' });
});

test('kosmos#11389: a board answer that could not be read changes nothing, and says why', () => {
  assert.match(ak.target(500, { error: 'busy.' }, 'grok', 'Work key').fail, /could not read which accounts are set up: busy, so no key was changed/);
  assert.match(ak.target(200, null, 'grok', 'Work key').fail, /could not read/);
  assert.equal(ak.target(200, BOARD, 'grok', '   ').fail, ak.USAGE);
});

test('kosmos#11389: the request body carries the folder and the trimmed key, and nothing else', () => {
  assert.deepEqual(JSON.parse(ak.body('/h/.grok-work', '  xai-key-1\n')), { dir: '/h/.grok-work', key: 'xai-key-1' });
});

test('kosmos#11389: the answer: the board\'s sentence on success, its reason (one full stop) on a refusal', () => {
  assert.deepEqual(ak.answer(200, { because: 'The new key is saved. Agents on this account use it from their next turn.' }).lines,
    ['The new key is saved. Agents on this account use it from their next turn.']);
  assert.equal(ak.answer(200, { because: 'Saved.', account: { connection: { state: 'unknown' } } }).lines.length, 2, 'an unchecked key is said to be unchecked');
  assert.equal(ak.answer(200, { because: 'Saved.', account: { connection: { state: 'connected' } } }).lines.length, 1, 'CONTROL: a checked key is not');
  assert.equal(ak.answer(400, { error: 'xAI did not accept this key.' }).fail, 'The key was not changed: xAI did not accept this key.');
  assert.equal(ak.answer(502, null).fail, 'The key was not changed: the board gave no reason.');
});
