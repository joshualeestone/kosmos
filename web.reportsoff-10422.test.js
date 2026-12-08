'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits
/**
 * kosmos#10422 slice 2: a Windows agent whose session could not reach Kosmos when it started (the card's reportsOff)
 * says so on the state pill's hover, in the page's own words, and an idle one reads "Not reporting". stateReadAttrs is
 * lifted from the page and RUN; the pill word is a source pin, as web.stateread-5949.test.js and
 * engine/reportsmissing-9422.test.js do for theirs.
 *   node --test web.reportsoff-10422.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const nodePath = require('node:path');

const RAW = fs.readFileSync(nodePath.join(__dirname, 'web', 'index.html'), 'utf8');
function pageFnSource(name) {
  const start = RAW.indexOf('function ' + name + '(');
  assert.ok(start > -1, name + ' vanished from web/index.html');
  let depth = 0;
  for (let k = RAW.indexOf('{', start); k < RAW.length; k += 1) {
    if (RAW[k] === '{') depth += 1;
    else if (RAW[k] === '}') { depth -= 1; if (depth === 0) return RAW.slice(start, k + 1); }
  }
  throw new Error('unbalanced ' + name);
}
function constBlock(name) {
  const start = RAW.indexOf('const ' + name + ' = {');
  assert.ok(start > -1, name + ' vanished from web/index.html');
  return RAW.slice(start, RAW.indexOf('\n};', start) + 3);
}
/* eslint-disable-next-line no-new-func */
const { stateReadAttrs } = new Function(
  [constBlock('STATE_READ_SAY'), pageFnSource('esc'), pageFnSource('stateReadOf'), pageFnSource('stateReadAttrs'),
    'return { stateReadAttrs };'].join('\n'),
)();
const SAY = 'This agent could not reach Kosmos when its session started, so Kosmos is reading its state from the screen until its reports arrive.';

test('kosmos#10422: a card with reportsOff carries the mark and the hover sentence', () => {
  const attrs = stateReadAttrs({ state: 'working', reportsOff: true });
  assert.match(attrs, / data-reports="off"/);
  assert.ok(attrs.includes(' title="' + SAY + '"'), attrs);
});

test('kosmos#10422: the sentence joins the pill\'s own hover and a held reading in one title', () => {
  const attrs = stateReadAttrs({ state: 'working', stateRead: 'remembered', reportsOff: true }, 'The pill says this.');
  assert.equal((attrs.match(/ title="/g) || []).length, 1, attrs);
  assert.ok(attrs.includes('The pill says this. Kosmos could not check on this agent just now'), attrs);
  assert.ok(attrs.includes(SAY + '"'), attrs);
});

test('kosmos#10422 CONTROL: a card without it, or with it false, adds nothing', () => {
  assert.equal(stateReadAttrs({ state: 'idle' }), '');
  assert.equal(stateReadAttrs({ state: 'idle', reportsOff: false }), '');
  assert.equal(stateReadAttrs({ state: 'idle', reportsOff: 'yes' }), '');
});

test('kosmos#10422: an idle card with reportsOff reads "Not reporting", calm (source pin)', () => {
  assert.match(pageFnSource('stateCopyOf'), /if \(a && a\.state === 'idle' && a\.reportsOff === true\) return \{ label: 'Not reporting', attn: false \};/);
});

test('kosmos#10422: the page\'s words carry no em dash', () => {
  assert.doesNotMatch(SAY, /—/);
  assert.ok(pageFnSource('stateReadAttrs').includes(SAY), 'the sentence in this test drifted from the page');
});
