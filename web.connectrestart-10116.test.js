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

test('#10116: the flags read are the ones dictation sets and clears', () => {
  assert.match(SCRIPT, /const VOICE = \{ btn: null,[^\n]*listening: false/);
  assert.match(SCRIPT, /VOICE\.listening = true;/);
  // Stopped and cancel clear btn: a restart waits no longer than the dictation.
  assert.match(SCRIPT, /if \(ev\.kind === 'stopped'\) \{ VOICE\.btn = null;/);
  assert.match(SCRIPT, /\n  VOICE\.btn = null; VOICE\.box = null; VOICE\.where = ''; VOICE\.id = '';\n/);
});

function hold(speak, conv, whatsNewOpen, synth) {
  const win = { kosmosLastActivity: 0, kosmosWhatsNewPending: false };
  const doc = { getElementById: (id) => (id === 'whatsnew' && whatsNewOpen ? {} : null) };
  // eslint-disable-next-line no-new-func
  return new Function('window', 'document', 'SPEAK', 'CONV', 'VOICE', 'UPDATE_TYPED', 'RESTART_QUIET_MS', 'RESTART_WN_HOLD_MS', 'speechSynthesis',
    page.liftAll(SCRIPT, ['restartHold', 'restartHoldWhy', 'updateNothingToLose']) + '\nfunction updateShowsOver() { return false; } function updateShowsLoss() { return false; } function updateShowsOnce() { return false; }\n'
    + '\nreturn { hold: restartHold(), why: restartHoldWhy(), lose: !updateNothingToLose() };')(
    win, doc, speak, conv, undefined, new Set(), 30000, 3900000, synth || { speaking: true, pending: false });
}

test('#10116 review 4: reading aloud says hold (not now), never "would lose words"', () => {
  const read = hold({ btn: {} }, { key: '' }, false);
  assert.equal(read.hold, true, 'a message read aloud holds');
  assert.equal(read.lose, false, 'and loses nothing: the #4347 question and the download alert must not say words would be lost');
  const conv = hold({ btn: null }, { key: 'a|1' }, false);
  assert.equal(conv.hold, true, 'conversation mode reading a reply holds');
  assert.equal(conv.lose, false);
  const none = hold({ btn: null }, { key: '' }, false);
  assert.equal(none.hold, false, 'CONTROL: nothing read aloud, nothing held');
});

test('#10116 review 4: reading aloud with What\'s New open is not the What\'s New hand-over (which restarts when unattended)', () => {
  assert.equal(hold({ btn: {} }, { key: '' }, true).why, 'other');
  assert.equal(hold({ btn: null }, { key: '' }, true).why, 'whatsnew', 'CONTROL: What\'s New alone is still the hand-over');
});

test('#10116: every way a reading ends clears what holds it', () => {
  assert.match(SCRIPT, /function speakStop\(\) \{\n  const was = SPEAK\.btn;\n  SPEAK\.btn = null;/);
  assert.match(SCRIPT, /const done = \(\) => \{ if \(SPEAK\.seq === mine && SPEAK\.btn\) speakStop\(\); \};/);
  assert.match(SCRIPT, /const done = \(\) => \{ if \(CONV\.seq === mine\) \{ CONV\.key = ''; CONV\.where = ''; \} \};\n      u\.onend = done; u\.onerror = done;/);
  assert.match(SCRIPT, /function convStop\(\) \{\n  CONV\.seq\+\+;\n  if \(!CONV\.key\) return;\n  CONV\.key = '';/);
});

test('#10116 review 5: a reading whose end never fired holds nothing once the browser has stopped speaking', () => {
  assert.equal(hold({ btn: {} }, { key: '' }, false, { speaking: false, pending: false }).hold, false, 'a stuck flag with nothing spoken');
  assert.equal(hold({ btn: null }, { key: 'a|1' }, false, { speaking: false, pending: false }).hold, false);
  assert.equal(hold({ btn: {} }, { key: '' }, false, { speaking: false, pending: true }).hold, true, 'CONTROL: speech queued still holds');
});
