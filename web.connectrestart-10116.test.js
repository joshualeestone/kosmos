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

function nothingToLose(voice, speak, conv) {
  // eslint-disable-next-line no-new-func
  return new Function('VOICE', 'SPEAK', 'CONV', 'UPDATE_TYPED',
    page.lift(SCRIPT, 'updateNothingToLose') + '\nreturn updateNothingToLose();')(voice, speak, conv, new Set());
}

test('#10116: dictation in progress holds a restart; a dictation that ended does not', () => {
  // The page's own sequence: idle, the mic pressed, the recognizer listening, then stopped (btn cleared, listening left true).
  const voice = { listening: false, btn: null };
  assert.equal(nothingToLose(voice), true, 'CONTROL: no dictation, nothing else: safe');
  voice.btn = {};
  assert.equal(nothingToLose(voice), false, 'the mic was pressed and the recognizer has not started yet');
  voice.listening = true;
  assert.equal(nothingToLose(voice), false, 'the recognizer is listening');
  voice.btn = null;   // 'stopped' and voiceCancel clear btn; nothing clears listening until the next dictation starts
  assert.equal(nothingToLose(voice), true, 'review 1: a dictation that ended must not hold every later restart');
  assert.equal(nothingToLose(undefined), true, 'CONTROL: a page with no dictation at all is still safe');
});

test('#10116 review 1: a message being read aloud holds a restart until the reading ends', () => {
  assert.equal(nothingToLose(undefined, { btn: {} }), false, 'reading aloud');
  assert.equal(nothingToLose(undefined, { btn: null }), true, 'CONTROL: the reading ended (speakStop clears btn)');
  assert.match(SCRIPT, /function speakStop\(\) \{\n  const was = SPEAK\.btn;\n  SPEAK\.btn = null;/);
  assert.match(SCRIPT, /const done = \(\) => \{ if \(SPEAK\.seq === mine && SPEAK\.btn\) speakStop\(\); \};/);
});

test('#10116: the flags read are the ones dictation sets and clears', () => {
  assert.match(SCRIPT, /const VOICE = \{ btn: null,[^\n]*listening: false/);
  assert.match(SCRIPT, /VOICE\.listening = true;/);
  // Stopped and cancel clear btn: a restart waits no longer than the dictation.
  assert.match(SCRIPT, /if \(ev\.kind === 'stopped'\) \{ VOICE\.btn = null;/);
  assert.match(SCRIPT, /\n  VOICE\.btn = null; VOICE\.box = null; VOICE\.where = ''; VOICE\.id = '';\n/);
});

test('#10116 review 2: conversation mode reading a reply aloud holds a restart until it ends', () => {
  assert.equal(nothingToLose(undefined, { btn: null }, { key: 'a|1' }), false, 'conversation mode is reading');
  assert.equal(nothingToLose(undefined, { btn: null }, { key: '' }), true, 'CONTROL: nothing being read');
  // Every way a reading ends clears the key: its last piece's end or error, and convStop.
  assert.match(SCRIPT, /const done = \(\) => \{ if \(CONV\.seq === mine\) \{ CONV\.key = ''; CONV\.where = ''; \} \};\n      u\.onend = done; u\.onerror = done;/);
  assert.match(SCRIPT, /function convStop\(\) \{\n  CONV\.seq\+\+;\n  if \(!CONV\.key\) return;\n  CONV\.key = '';/);
});
