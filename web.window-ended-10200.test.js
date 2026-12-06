'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#10200 (Josh 12-06 01:08): a window opened from his own other computer went a day and the tunnel ended it; the
 * board's banner said "This phone or computer was signed out of your Kosmos", which he never did. The tunnel now says
 * `window_ended` in that 401, and every signed-out sentence then says what is true. Without the flag, nothing changes.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const nodePath = require('node:path');

const PAGE = fs.readFileSync(nodePath.join(__dirname, 'web', 'index.html'), 'utf8');
const page = require('./test-support/page');
const SCRIPT = page.scriptOf(PAGE);

// The page's own functions and sentences, with the flag as the page declares it (a `let`, so lifted by hand).
function load() {
  return new Function(page.liftAll(SCRIPT, page.PLATFORM_COPY_FNS) + '\n'
    + 'let WINDOW_ENDED = false;\n'
    + page.liftConst(SCRIPT, 'ORG_SIGNED_OUT_SENTENCE') + '\n'
    + page.liftConst(SCRIPT, 'SIGNED_OUT_SENTENCE') + '\n'
    + page.liftConst(SCRIPT, 'WINDOW_ENDED_SENTENCE') + '\n'
    + page.lift(SCRIPT, 'relaySignedOut') + '\n'
    + page.lift(SCRIPT, 'signedOutLead') + '\n'
    + page.lift(SCRIPT, 'signedOutLong') + '\n'
    + 'return { relaySignedOut, signedOutLead, signedOutLong, ORG_SIGNED_OUT_SENTENCE, SIGNED_OUT_SENTENCE };')();
}

test('a plain signed-out answer keeps the signed-out sentences (#718 state 3 unchanged)', () => {
  const p = load();
  assert.equal(p.relaySignedOut(401, { signed_out: true, error: 'this device is not signed in to this Mac' }), true);
  assert.equal(p.signedOutLead(), p.ORG_SIGNED_OUT_SENTENCE);
  assert.equal(p.signedOutLong(), p.SIGNED_OUT_SENTENCE);
});

test('an ended window never says signed out, and says nobody signed the person out (#10200)', () => {
  const p = load();
  assert.equal(p.relaySignedOut(401, { signed_out: true, window_ended: true, error: 'x' }), true);
  for (const s of [p.signedOutLead(), p.signedOutLong()]) {
    assert.doesNotMatch(s, /signed out of your Kosmos/, s);
    assert.match(s, /Nobody signed you out\./, s);
    assert.match(s, /your other computer/, s);
    assert.match(s, /and your agents are fine\./, s);
  }
  // Kept once seen: a later plain 401 in the same page does not flip it back.
  p.relaySignedOut(401, { signed_out: true });
  assert.match(p.signedOutLead(), /Nobody signed you out/);
});

test('window_ended counts only on a 401 that is a sign-out (#10200)', () => {
  for (const [status, body] of [[200, { signed_out: true, window_ended: true }], [401, { window_ended: true }], [403, { signed_out: true, window_ended: true }]]) {
    const p = load();
    p.relaySignedOut(status, body);
    assert.equal(p.signedOutLead(), p.ORG_SIGNED_OUT_SENTENCE, status + ' ' + JSON.stringify(body));
  }
});

test('a recovered projects page retires the ended-window note too (#10200 review 1)', () => {
  // staleReadMsg is a const arrow inside loadProjects: taken from the line that defines it, with the page's helpers.
  const at = SCRIPT.indexOf('const staleReadMsg = (t) =>');
  assert.ok(at > 0, 'staleReadMsg moved');
  const src = SCRIPT.slice(at, SCRIPT.lastIndexOf(';', SCRIPT.indexOf('// kosmos#10200', at)) + 1);
  const p = new Function(page.liftAll(SCRIPT, page.PLATFORM_COPY_FNS) + '\n'
    + 'let WINDOW_ENDED = false;\n'
    + page.liftConst(SCRIPT, 'SIGNED_OUT_SENTENCE') + '\n'
    + page.liftConst(SCRIPT, 'OFFLINE_SENTENCE') + '\n'
    + page.liftConst(SCRIPT, 'WINDOW_ENDED_SENTENCE') + '\n'
    + page.lift(SCRIPT, 'signedOutLong') + '\n'
    + src + '\n'
    + 'return { staleReadMsg, signedOutLong, end: () => { WINDOW_ENDED = true; } };')();
  p.end();
  assert.equal(p.staleReadMsg(p.signedOutLong()), true, 'the ended-window note would stay after a recovery');
  assert.equal(p.staleReadMsg('Something else entirely'), false, 'CONTROL');
});

test('every banner that wrote the signed-out sentence now asks signedOutLead or signedOutLong (#10200)', () => {
  // The paint sites, by their surviving direct uses: only the definitions and the guarded fallbacks remain.
  // A text scan of lines naming the old sentences: it cannot see a painter split across lines, or a new hard-coded
  // "signed out of your Kosmos" string elsewhere.
  // The helpers' own bodies are taken out first (they are where the fallback lives).
  const rest = SCRIPT.replace(page.lift(SCRIPT, 'signedOutLead'), '').replace(page.lift(SCRIPT, 'signedOutLong'), '');
  const direct = rest.split('\n').filter((l) => /\b(ORG_)?SIGNED_OUT_SENTENCE\b/.test(l)
    && !/^const (ORG_)?SIGNED_OUT_SENTENCE =/.test(l.trim())
    && !/signedOut(Lead|Long)/.test(l)
    && !/t === SIGNED_OUT_SENTENCE/.test(l));
  assert.deepEqual(direct, [], 'a signed-out sentence painted without the #10200 check');
});
