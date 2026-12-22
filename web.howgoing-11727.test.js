'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#11727 (#11642 slice 2, step 2): "How is it going?" in Talk mode's bar on the Mac. While the agent works, a
 * press asks GET /api/agent/:name/progress (#11697) for one sentence and speaks it. It only reads: nothing goes to the
 * agent.
 *
 * The pure rules are EXECUTED, lifted out of the page as web.talkmac-11651.test.js lifts its own. The wiring is read
 * from source, each read naming the failure it guards. Those reads are SOURCE PINS: they catch the line being removed
 * or reworded, not a broken equivalent. The behaviour (focus, the mic, nothing sent, cards, typing, late answers, the
 * 8 s give-up) is proved by docs/browser-checks/render-howgoing-11727.js G0 to G13.
 *
 *   node --test web.howgoing-11727.test.js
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
// eslint-disable-next-line no-new-func
const lifted = new Function(fn('hfProgressShown') + fn('hfProgressSentence') + fn('hfBarLine')
  + 'return { hfProgressShown, hfProgressSentence, hfBarLine };')();

test('#11727: the instrument is reading the real page', () => {
  assert.ok(PAGE.length > 1000000, 'index.html read back only ' + PAGE.length + ' bytes');
});

test('#11727: the button shows only while the agent works and it is the person\u2019s turn', () => {
  const { hfProgressShown } = lifted;
  for (const phase of ['listening', 'waiting', 'typing']) {
    assert.equal(hfProgressShown(phase, true, false), true, 'control: hidden while working in ' + phase);
    assert.equal(hfProgressShown(phase, false, false), false, 'shown for an agent that is not working, in ' + phase);
    assert.equal(hfProgressShown(phase, true, true), false, 'shown over a reading, in ' + phase);
  }
  for (const phase of ['off', 'counting', 'sending', 'reading', 'ask', 'notsent', 'unsure', 'confirm', 'progress']) {
    assert.equal(hfProgressShown(phase, true, false), false, 'shown in ' + phase);
  }
  // Review 2: dictated words waiting in the box would be cut and their first half sent.
  assert.equal(hfProgressShown('listening', true, false, true), false, 'shown over dictated words');
  assert.equal(hfProgressShown('typing', true, false, true), true, 'control: typed words stay typed, so the button may show');
});

test('#11727: only a good body\u2019s sentence is spoken', () => {
  const { hfProgressSentence } = lifted;
  assert.equal(hfProgressSentence({ ok: true, sentence: ' mara is working. ' }), 'mara is working.', 'control');
  assert.equal(hfProgressSentence({ ok: false, because: 'we could not find one agent by that name on this computer' }), '', 'a refusal was read out');
  assert.equal(hfProgressSentence({ ok: true }), '', 'no sentence');
  assert.equal(hfProgressSentence({ ok: true, sentence: 42 }), '', 'not words');
  assert.equal(hfProgressSentence(null), '', 'a body that did not parse');
  assert.equal(hfProgressSentence({ ok: 'yes', sentence: 'x' }), '', 'only ok: true counts');
});

test('#11727: the bar says it is asking, naming the agent', () => {
  assert.equal(lifted.hfBarLine('progress', 'mara', 0, false), 'Asking how mara is doing\u2026');
  assert.equal(lifted.hfBarLine('reading', 'mara', 0, false, true), 'Reading how mara is doing', 'the progress sentence was called a reply');
  assert.equal(lifted.hfBarLine('reading', 'mara', 0, false), 'Reading mara\u2019s reply', 'control: a reply is still a reply');
});

test('#11727: the button sits in Talk\u2019s bar, before End, hidden until painted', () => {
  const bar = PAGE.match(/<div class="hfbar" id="d-hfbar"[^\n]*<\/div>/);
  assert.ok(bar, 'the bar is gone');
  const prog = bar[0].indexOf('<button class="linkish" id="d-hfprog" type="button" hidden>How is it going?</button>');
  assert.notEqual(prog, -1, 'the button is not in the bar, or not hidden at first');
  assert.ok(prog < bar[0].indexOf('id="d-hfend"'), 'End is no longer the last button');
});

test('#11727: a press reads the progress route and sends nothing to the agent', () => {
  const src = fn('hfProgress');
  assert.match(src, /fetch\('\/api\/agent\/' \+ encodeURIComponent\(name\) \+ '\/progress', ac \? \{ cache: 'no-store', signal: ac\.signal \} : \{ cache: 'no-store' \}\)/, 'it no longer asks the progress route');
  assert.match(src, /setTimeout\(\(\) => \{ if \(ac\) ac\.abort\(\); failed\(\); \}, HF_PROG_GIVEUP_MS\)/, 'a route that never answers leaves Talk asking with the mic closed');
  assert.doesNotMatch(src, /method\s*:/, 'it sends a request other than a GET');
  assert.doesNotMatch(src, /d-send|sendTalk|\.click\(\)/, 'it goes near the composer\u2019s send');
  // The microphone closes before the sentence can be spoken into it.
  const cancel = src.indexOf('voiceCancel()');
  assert.ok(cancel !== -1 && cancel < src.indexOf('fetch('), 'the microphone is not closed before the ask');
  // A late answer, after Talk ended, another ask, or a move to another conversation, says nothing.
  assert.match(src, /mine !== HF\.progSeq \|\| HF\.phase !== 'progress' \|\| HF\.where !== where\) return;/, 'a late answer can still be spoken');
  assert.match(src, /if \(!hfPlaceOk\(\)\) \{ hfEnd\('Talk ended when this conversation was left'\); return; \}/, 'an answer in a left conversation leaves Talk asking with the mic closed');
  assert.match(src, /HF\.manual = true;\s*\n\s*hfSpeak\(text, 'reading', true\)/, 'the reading does not go back to the person\u2019s turn when it ends');
  assert.match(src, /const failed = \(\) => say\(/, 'a failure is not spoken through the same way back');
});

test('#11727: the click is wired, and a new Talk drops an earlier ask', () => {
  // Review 1: a card or a keystroke during the ask goes back to the turn before it, never to a countdown over typed words.
  assert.match(fn('hfFollow'), /HF\.beforeAsk = HF\.phase === 'progress' \? HF\.afterManual :/, 'a card during the ask can count typed words down');
  assert.match(fn('hfTyped'), /HF\.phase === 'waiting' \|\| HF\.phase === 'progress'\) \{ HF\.typed = true; return; \}/, 'typing during the ask is forgotten');
  assert.match(PAGE, /closest\('#d-hf, #d-hfcancel, #d-hfsend, #d-hfstop, #d-hftalk, #d-hfprog, #d-hfend'\)/, 'the button\u2019s click is not caught');
  assert.match(PAGE, /else if \(t\.id === 'd-hfprog'\) hfProgress\(\);/, 'the button does nothing');
  assert.match(fn('hfStart'), /HF\.progSeq \+= 1;/, 'an answer from an earlier Talk could be read in this one');
  assert.match(fn('hfPaint'), /show\('d-hfprog', hfOn\(\) && hfProgressNow\(\)\);/, 'the button is not painted by the rule');
  assert.match(fn('hfPaint'), /if \(progFocused && prog\.hidden\) hfFocusLine\(\);/, 'a focused button that hides drops focus, or hands it to End');
  assert.match(fn('hfFocusBack'), /if \(t\.id === 'd-hfprog'\)/, 'a press hands focus to End, which a second Enter presses');
});
