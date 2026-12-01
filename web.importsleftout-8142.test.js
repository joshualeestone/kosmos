'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#8142: a Claude agent whose instruction file imports a file from outside its folder, which Claude Code leaves out
 * without a word when nobody is asked. The card's `importsLeftOut` (engine/status.js importsLeftOutOf) becomes one
 * sentence: the pill's hover and the agent's own page, never a line on the tile (#6716). Runs the page's own stateReason.
 *
 *   node --test web.importsleftout-8142.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const nodePath = require('node:path');

const PAGE = fs.readFileSync(nodePath.join(__dirname, 'web', 'index.html'), 'utf8');
function pageFnSource(name) {
  const start = PAGE.indexOf('function ' + name + '(');
  assert.notEqual(start, -1, name + ' is gone from the page');
  let depth = 0;
  for (let k = PAGE.indexOf('{', start); k < PAGE.length; k++) {
    if (PAGE[k] === '{') depth += 1;
    else if (PAGE[k] === '}') { depth -= 1; if (depth === 0) return PAGE.slice(start, k + 1); }
  }
  throw new Error('unbalanced ' + name);
}
const api = new Function([pageFnSource('waitingLine'), pageFnSource('stateReason'), 'return { stateReason };'].join('\n'))();

const CARD = (importsLeftOut, extra) => ({ name: 'Agent 1', state: 'idle', isNamedOurs: true, runner: 'claude', importsLeftOut, ...extra });
const ONE = { files: [{ as: '../shared/brief.md', from: 'CLAUDE.md' }], more: 0 };

test('one import left out: says which, from which file, and what to do', () => {
  assert.equal(api.stateReason(CARD(ONE)),
    'Its instructions use ../shared/brief.md from outside its folder (in CLAUDE.md), and it is not reading it. To include it, put a copy in its folder.');
  assert.equal(api.stateReason(CARD(ONE, { state: 'working' })), api.stateReason(CARD(ONE)), 'working says the same');
});

test('more than one: the first is named and the rest are counted, with the cap\'s overflow', () => {
  const two = { files: [{ as: '../a.md', from: 'CLAUDE.md' }, { as: '../b.md', from: 'CLAUDE.local.md' }], more: 0 };
  assert.equal(api.stateReason(CARD(two)),
    'Its instructions use ../a.md and 1 more file from outside its folder (in CLAUDE.md), and it is not reading them. To include them, put a copy in its folder.');
  assert.match(api.stateReason(CARD({ ...two, more: 3 })), /\.\.\/a\.md and 4 more files /);
});

test('a tile carries no sentence (#6716)', () => {
  assert.equal(api.stateReason(CARD(ONE), { card: true }), '');
});

test('NEGATIVE: none, a malformed field, or a state that says itself, says nothing about imports', () => {
  assert.doesNotMatch(api.stateReason(CARD(null)) || '', /outside its folder/);
  assert.doesNotMatch(api.stateReason(CARD({ files: [] })) || '', /outside its folder/);
  assert.doesNotMatch(api.stateReason(CARD({ files: [{ as: 7, from: 'CLAUDE.md' }] })) || '', /outside its folder/);
  assert.doesNotMatch(api.stateReason(CARD(ONE, { state: 'stopped' })) || '', /outside its folder/);
});

test('a sentence that says what to do now goes first: a restart line outranks it', () => {
  const restarted = { at: new Date().toISOString(), why: 'Claude stopped unexpectedly (exit code 2).' };
  assert.match(api.stateReason(CARD(ONE, { restarted })), /^Restarted at /);
});
