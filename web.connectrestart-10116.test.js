'use strict';
/**
 * kosmos#10116: a connect computer restarts onto an installed update once the person is away, asking the board page
 * whether anything would be lost (window.kosmosSafeToRestart -> updateNothingToLose). Talking makes no click or key, so
 * dictation in progress must hold the restart itself: the 30 s quiet rule cannot see it.
 *
 *   node --test web.connectrestart-10116.test.js
 */
require('./test-support/tmpscope');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const nodePath = require('node:path');
const page = require('./test-support/page');

const PAGE = fs.readFileSync(nodePath.join(__dirname, 'web', 'index.html'), 'utf8');
const SCRIPT = page.scriptOf(PAGE);

function nothingToLose(voice) {
  // eslint-disable-next-line no-new-func
  return new Function('VOICE', 'UPDATE_TYPED',
    page.lift(SCRIPT, 'updateNothingToLose') + '\nreturn updateNothingToLose();')(voice, new Set());
}

test('#10116: dictation in progress holds a restart; stopped dictation does not', () => {
  assert.equal(nothingToLose({ listening: false, btn: null }), true, 'CONTROL: no dictation, nothing else: safe');
  assert.equal(nothingToLose({ listening: true, btn: null }), false, 'the recognizer is listening');
  assert.equal(nothingToLose({ listening: false, btn: {} }), false, 'the mic was pressed and the recognizer has not started yet');
  assert.equal(nothingToLose(undefined), true, 'CONTROL: a page with no dictation at all is still safe');
});

test('#10116: the flags read are the ones dictation sets and clears', () => {
  assert.match(SCRIPT, /const VOICE = \{ btn: null,[^\n]*listening: false/);
  assert.match(SCRIPT, /VOICE\.listening = true;/);
  // Stopped clears btn: a restart waits no longer than the dictation.
  assert.match(SCRIPT, /if \(ev\.kind === 'stopped'\) \{ VOICE\.btn = null;/);
});
