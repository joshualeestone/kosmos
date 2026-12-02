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
const api = new Function([pageFnSource('waitingLine'), pageFnSource('stateReason'), pageFnSource('rulesBehindLine'),
  pageFnSource('importsLeftOutLine'), pageFnSource('pillSay'), pageFnSource('taskLine'),
  'return { stateReason, importsLeftOutLine, pillSay, taskLine };'].join('\n'))();

const CARD = (importsLeftOut, extra) => ({ name: 'Agent 1', state: 'idle', isNamedOurs: true, runner: 'claude', importsLeftOut, ...extra });
const ONE = { files: [{ as: '~/shared/brief.md', from: 'CLAUDE.md' }], more: 0 };
const ONE_SAYS = 'Its instructions use ~/shared/brief.md from outside its folder (in CLAUDE.md), and that file is not loaded with them. To include it, copy it into its folder and change the import to point at the copy.';

test('one import left out: which file, from which instruction file, what is certain, and the whole fix', () => {
  assert.equal(api.importsLeftOutLine(CARD(ONE)), ONE_SAYS);
  assert.equal(api.importsLeftOutLine(CARD(ONE, { state: 'working' })), ONE_SAYS, 'working says the same');
  assert.equal(api.pillSay(CARD(ONE)), ONE_SAYS, 'the pill hover says it');
  assert.equal(api.taskLine(CARD(ONE)), ONE_SAYS, 'the agent page says it');
});

test('more than one: the first is named, the rest counted (the cap overflow too), and every source file named', () => {
  const two = { files: [{ as: '~/a.md', from: 'CLAUDE.md' }, { as: '~/b.md', from: 'CLAUDE.local.md' }], more: 0 };
  assert.equal(api.importsLeftOutLine(CARD(two)),
    'Its instructions use ~/a.md and 1 more file from outside its folder (in CLAUDE.md, CLAUDE.local.md), and those files are not loaded with them. To include them, copy them into its folder and change the imports to point at the copies.');
  assert.match(api.importsLeftOutLine(CARD({ ...two, more: 3 })), /~\/a\.md and 4 more files /);
  const same = { files: [{ as: '~/a.md', from: 'CLAUDE.md' }, { as: '~/b.md', from: 'CLAUDE.md' }], more: 0 };
  assert.match(api.importsLeftOutLine(CARD(same)), /\(in CLAUDE\.md\)/, 'one source named once');
});

test('a tile carries no sentence (#6716)', () => {
  assert.equal(api.taskLine(CARD(ONE), { card: true }), '');
});

test('NEGATIVE: none, a malformed field, or a state that says itself, says nothing about imports', () => {
  assert.equal(api.importsLeftOutLine(CARD(null)), '');
  assert.equal(api.importsLeftOutLine(CARD({ files: [] })), '');
  assert.equal(api.importsLeftOutLine(CARD({ files: [{ as: 7, from: 'CLAUDE.md' }] })), '');
  assert.equal(api.importsLeftOutLine(CARD(ONE, { state: 'stopped' })), '');
  assert.doesNotMatch(api.stateReason(CARD(ONE)) || '', /outside its folder/, 'stateReason itself never says it');
});

test('it is said last: anything stateReason says, and the rules-behind note, go first', () => {
  const restarted = { at: new Date().toISOString(), why: 'Claude stopped unexpectedly (exit code 2).' };
  assert.match(api.pillSay(CARD(ONE, { restarted })), /^Restarted at /);
  assert.equal(api.pillSay(CARD(ONE, { rulesBehind: 3 })), 'Its working rules are 3 versions behind. Open it to update them.');
  assert.match(api.taskLine(CARD(ONE, { restarted })), /^Restarted at /, 'the agent page: a stateReason sentence goes first');
  assert.equal(api.taskLine(CARD(ONE, { rulesBehind: 3 })), ONE_SAYS, 'the agent page does not read the rules-behind note here');
});
