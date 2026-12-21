'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#11651 (slice 1 of #11642 on the Mac, after the iPhone's #11644): Talk mode in a direct conversation.
 *
 * The pure rules are EXECUTED, lifted out of the page the way web.voice-4409.test.js lifts its helpers: a grep for a
 * function name proves nothing about what it does with an input. The wiring (where the button is drawn, that it is
 * the Mac app only, that Talk wraps the voice events rather than changing them) is read from source, each read naming
 * the failure it guards.
 *
 *   node --test web.talkmac-11651.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const PAGE = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');

function fn(name) {
  const at = PAGE.indexOf('\nfunction ' + name + '(');
  assert.notEqual(at, -1, name + ' is gone from the page');
  const end = PAGE.indexOf('\n}\n', at);
  return PAGE.slice(at + 1, end + 2);
}
function constant(name) {
  const m = PAGE.match(new RegExp('\\nconst ' + name + ' = ([0-9]+);'));
  assert.ok(m, name + ' is gone from the page');
  return Number(m[1]);
}
const QUIET = constant('HF_QUIET_MS');
const COUNT = constant('HF_COUNT');
// eslint-disable-next-line no-new-func
const lifted = new Function('HF_QUIET_MS', 'HF_COUNT', fn('hfAdded') + fn('hfCountdownLeft') + fn('hfNext')
  + fn('hfPermissionLine') + fn('hfBarLine')
  + 'return { hfAdded, hfCountdownLeft, hfNext, hfPermissionLine, hfBarLine };')(QUIET, COUNT);

test('#11651: the instrument is reading the real page', () => {
  assert.ok(PAGE.length > 1000000, 'index.html read back only ' + PAGE.length + ' bytes');
});

test('#11651: the timings decided on #11642: 1.5 s of quiet, then a 2 s countdown', () => {
  assert.equal(QUIET, 1500);
  assert.equal(COUNT, 2);
});

test('#11651: only words said since the microphone opened can start a send', () => {
  const { hfAdded } = lifted;
  assert.equal(hfAdded('', ''), false, 'an empty box');
  assert.equal(hfAdded('draft from before', 'draft from before'), false, 'a draft already in the box was sent by itself');
  assert.equal(hfAdded('  draft  ', 'draft'), false, 'spacing alone is not new words');
  assert.equal(hfAdded('draft and more', 'draft'), true, 'control: new words after a draft');
  assert.equal(hfAdded('hello', ''), true, 'control: words into an empty box');
  assert.equal(hfAdded('   ', ''), false, 'blank is never words');
});

test('#11651: the countdown starts after the quiet, counts whole seconds, and reaches 0 to send', () => {
  const { hfCountdownLeft } = lifted;
  const t0 = 100000;
  assert.equal(hfCountdownLeft('hi', t0, t0 + 1499), null, 'counting before 1.5 s of quiet');
  assert.equal(hfCountdownLeft('hi', t0, t0 + 1500), 2, 'the countdown opens at 2');
  assert.equal(hfCountdownLeft('hi', t0, t0 + 2600), 1);
  assert.equal(hfCountdownLeft('hi', t0, t0 + 3499), 1);
  assert.equal(hfCountdownLeft('hi', t0, t0 + 3500), 0, 'sent at the end of the countdown');
  assert.equal(hfCountdownLeft('', t0, t0 + 9000), null, 'no words, no send, however long the quiet');
  assert.equal(hfCountdownLeft('hi', 0, t0 + 9000), null, 'nothing heard yet, no send');
});

test('#11651: a permission is asked first, once; otherwise the newest unread agent row is read', () => {
  const { hfNext } = lifted;
  const rows = [{ mid: 'a', text: 'old' }, { mid: 'b', text: 'newer' }, { mid: 'c', text: 'newest' }];
  const ask = { id: 'r1', text: 'May I run this?' };
  assert.deepEqual(hfNext(rows, ask, new Set(), new Set()), { kind: 'ask', id: 'r1', text: 'May I run this?' }, 'a reply was read before the permission');
  assert.deepEqual(hfNext(rows, ask, new Set(['a', 'b']), new Set(['r1'])), { kind: 'read', id: 'c', text: 'newest' }, 'a permission already asked was asked again');
  assert.deepEqual(hfNext(rows, null, new Set(['a']), new Set()), { kind: 'read', id: 'c', text: 'newest' }, 'the newest only, not each one');
  assert.deepEqual(hfNext(rows, null, new Set(['a', 'b', 'c']), new Set()), { kind: 'none' }, 'everything read');
  assert.deepEqual(hfNext([{ mid: 'x', text: '' }], null, new Set(), new Set()), { kind: 'none' }, 'a row with no words is not read');
  assert.deepEqual(hfNext([], { id: '', text: 'x' }, new Set(), new Set()), { kind: 'none' }, 'a permission with no id is not one');
});

test('#11651: a permission says it is answered by a click, and the bar says each step', () => {
  const { hfPermissionLine, hfBarLine } = lifted;
  assert.match(hfPermissionLine('Angel', 'Run tests?'), /^Angel is asking permission\. Run tests\? Answer with a click on the screen\.$/);
  assert.equal(hfBarLine('counting', 'Angel', 2), 'Sending in 2');
  assert.equal(hfBarLine('waiting', 'Angel'), 'Sent. Waiting for Angel.');
  assert.equal(hfBarLine('notsent', 'Angel'), 'Not sent. Check the words, then try again or cancel.');
  assert.equal(hfBarLine('off', 'Angel'), '', 'off draws no bar');
  for (const p of ['listening', 'counting', 'sending', 'waiting', 'reading', 'ask', 'notsent']) {
    assert.ok(!hfBarLine(p, 'A', 1).includes(String.fromCharCode(0x2014)), p + ' line has an em dash');
  }
});

test('#11651: Talk is in the DM header beside search, not in the message box, and in the Mac app only', () => {
  const head = PAGE.indexOf('<div class="d-talk-caprow">');
  const hf = PAGE.indexOf('id="d-hf"');
  const search = PAGE.indexOf('id="d-talk-search-wrap"');
  assert.ok(head !== -1 && hf > head && hf < search, 'the Talk button left the header row (Josh 10-09: not the input box)');
  const bar = PAGE.indexOf('class="dmbar composerbox"');
  assert.ok(hf < bar, 'the Talk button moved into the message box');
  assert.match(PAGE, /html\.has-hf \.hfbtn \{ display: grid; \}/, 'drawn only under html.has-hf');
  assert.match(PAGE, /if \(vb && !vb\.phone && speakCan\(\)\) document\.documentElement\.classList\.add\('has-hf'\)/,
    'has-hf must need the native (non-phone) bridge: a phone page would send the audio away');
  assert.ok(!/id="d-hfbar"[^>]*aria-live/.test(PAGE), 'the countdown bar must not be a live region: a screen reader would be heard by the microphone');
});

test('#11651: Talk wraps the voice events and sends through the composer, changing neither', () => {
  assert.match(PAGE, /const pageVoiceEvent = window\.kosmosVoiceEvent;\n\s+window\.kosmosVoiceEvent = \(ev\) => \{ pageVoiceEvent\(ev\); try \{ hfVoiceEvent\(ev\); \}/,
    'the page\'s own voice handler must run first, and a Talk error must never reach it');
  assert.match(fn('hfSend'), /send\.click\(\)/, 'Talk must send through the composer\'s own Send, so every send guard applies');
  assert.match(fn('hfSpeak'), /if \(VOICE\.btn\) voiceCancel\(\);/, 'the microphone must close before a reading, or the voice is typed into the box');
  assert.match(PAGE, /hfFollow\(thread\);   \/\/ kosmos#11651/, 'paintTalk no longer hands Talk the drawn thread');
  const id = (fn('hfRows').match(/getElementById\('([^']+)'\)/) || [])[1];
  assert.ok(id && PAGE.includes('id="' + id + '"'), 'hfRows reads a thread id the page does not have (' + id + '): every row on screen would be read as new');
});
