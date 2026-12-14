'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#11089: Try again now in the Kosmos+ pane, for a computer waiting for its first certificate
 * (paintPlusCertNow, plusCertNow, and the status line's plain words).
 *
 *   node --test web.plus-certnow-11089.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const page = require(path.join(__dirname, 'test-support/page'));
const PAGE = fs.readFileSync(path.join(__dirname, 'web/index.html'), 'utf8');
const SCRIPT = page.scriptOf(PAGE);

function world(answer) {
  const els = {};
  const el = (id) => (els[id] ||= { id, textContent: '', hidden: true, disabled: false, addEventListener() {} });
  const calls = [];
  const ctx = {
    document: { getElementById: el }, console,
    fetch: async (url, opts) => { calls.push({ url, opts }); const a = await answer(); return { ok: a.status === 200, json: async () => a.body }; },
    paintPlus: () => { ctx.painted = (ctx.painted || 0) + 1; },
  };
  const start = SCRIPT.indexOf('var PLUS_CERTNOW_GOT = false;');
  const end = SCRIPT.indexOf('function plusWords(text) {');
  assert.ok(start > 0 && end > start, 'the Try again now script moved; re-anchor this test');
  // The page's own asSentence (web.open-sentence-1199.test.js forbids another inline copy).
  const as = SCRIPT.indexOf('function asSentence(s) {');
  assert.ok(as > 0, 'asSentence moved; re-anchor this test');
  vm.runInNewContext(SCRIPT.slice(as, SCRIPT.indexOf('\n}\n', as) + 3), ctx);
  vm.runInNewContext(SCRIPT.slice(start, end), ctx);
  return { ctx, el, calls };
}
const WAIT = { nextInSecs: 480, refusal: null, words: 'This computer is waiting for its certificate. Kosmos asks for it again on its own in about 8 minutes.' };

test('the block and its button show only while the status carries firstCert', () => {
  const { ctx, el } = world(async () => ({ status: 200, body: {} }));
  ctx.paintPlusCertNow(WAIT, false);
  assert.equal(el('plus-certnow').hidden, false);
  assert.equal(el('plus-certnow-btn').hidden, false);
  // CONTROL: no wait (an ordinary failure, or off) hides it.
  ctx.paintPlusCertNow(null, false);
  assert.equal(el('plus-certnow').hidden, true);
});

test('a refused try shows Kosmos+\'s words and leaves the button for later', async () => {
  const { ctx, el, calls } = world(async () => ({ status: 400, body: { error: 'x', words: 'Kosmos+ said: the certificate limit clears on its own, in about 5 hours.' } }));
  ctx.paintPlusCertNow(WAIT, false);
  await ctx.plusCertNow();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, '/api/remote/cert-now');
  assert.equal(calls[0].opts.method, 'POST');
  assert.equal(el('plus-certnow-said').textContent, 'Kosmos+ said: the certificate limit clears on its own, in about 5 hours.');
  assert.equal(el('plus-certnow-btn').disabled, false, 'the button stayed disabled after the answer');
  ctx.paintPlusCertNow(WAIT, false);
  assert.equal(el('plus-certnow-btn').hidden, false);
  assert.equal(el('plus-certnow-said').textContent, 'Kosmos+ said: the certificate limit clears on its own, in about 5 hours.', 'the next poll wiped the answer');
});

test('a held try says when it can run again, from the server\'s sentence', async () => {
  const { ctx, el } = world(async () => ({ status: 400, body: { error: 'you can try again in 30 seconds', retryInSecs: 30 } }));
  ctx.paintPlusCertNow(WAIT, false);
  await ctx.plusCertNow();
  assert.equal(el('plus-certnow-said').textContent, 'You can try again in 30 seconds.');
});

test('a fetched certificate keeps its line until the computer is connected, and the button goes', async () => {
  const { ctx, el } = world(async () => ({ status: 200, body: { ok: true, words: 'Your certificate is here. This computer connects within two minutes.' } }));
  ctx.paintPlusCertNow(WAIT, false);
  await ctx.plusCertNow();
  // The next poll: the tunnel has not used it yet, and the wait may already be gone from the status.
  ctx.paintPlusCertNow(null, false);
  assert.equal(el('plus-certnow').hidden, false, 'the good news was hidden before the computer connected');
  assert.equal(el('plus-certnow-btn').hidden, true, 'the button stayed after the certificate came');
  assert.equal(el('plus-certnow-said').textContent, 'Your certificate is here. This computer connects within two minutes.');
  // Connected: it all goes.
  ctx.paintPlusCertNow(null, true);
  assert.equal(el('plus-certnow').hidden, true);
  assert.equal(el('plus-certnow-said').textContent, '');
});

test('kosmos#11089: switching Kosmos+ off clears the good news; another answer goes after a minute', async () => {
  const got = world(async () => ({ status: 200, body: { ok: true, words: 'Your certificate is here. This computer connects within two minutes.' } }));
  got.ctx.paintPlusCertNow(WAIT, false, true);
  await got.ctx.plusCertNow();
  got.ctx.paintPlusCertNow(null, false, true);
  assert.equal(got.el('plus-certnow').hidden, false, 'fixture: the good news must show while on and not yet up');
  got.ctx.paintPlusCertNow(null, false, false);
  assert.equal(got.el('plus-certnow').hidden, true, 'the good news stayed beside an Off pill');
  const held = world(async () => ({ status: 400, body: { error: 'you can try again in 30 seconds', retryInSecs: 30 } }));
  held.ctx.paintPlusCertNow(WAIT, false, true);
  await held.ctx.plusCertNow();
  held.ctx.paintPlusCertNow(WAIT, false, true);
  assert.equal(held.el('plus-certnow-said').textContent, 'You can try again in 30 seconds.', 'CONTROL: a fresh answer stays');
  held.ctx.PLUS_CERTNOW_SAID_AT -= 61000;
  held.ctx.paintPlusCertNow(WAIT, false, true);
  assert.equal(held.el('plus-certnow-said').textContent, '', 'a minute-old answer stayed');
  assert.equal(held.el('plus-certnow-btn').hidden, false);
});

test('a second click while a try runs does nothing', async () => {
  let release;
  const { ctx, el, calls } = world(() => new Promise((r) => { release = () => r({ status: 400, body: { error: 'x' } }); }));
  ctx.paintPlusCertNow(WAIT, false);
  const first = ctx.plusCertNow();
  await ctx.plusCertNow();
  // A poll while the try runs keeps its "Asking" line (a stale stamp from an earlier answer included).
  ctx.PLUS_CERTNOW_SAID_AT = Date.now() - 120000;
  ctx.paintPlusCertNow(WAIT, false, true);
  assert.match(el('plus-certnow-said').textContent, /^Asking Kosmos\+ for this computer/, 'a poll wiped the running try\'s line');
  release();
  await first;
  assert.equal(calls.length, 1, 'a click during a try sent a second one');
});

test('the status line shows the plain words for a first-certificate wait, and paintPlus calls the painter', () => {
  const at = SCRIPT.indexOf('function paintPlus(');
  const body = SCRIPT.slice(at, SCRIPT.indexOf('\n}\n', SCRIPT.indexOf("paintPlusCertNow(r.on === true", at)) + 3);
  assert.match(body, /const because = plusWords\(\(stat\.firstCert && stat\.firstCert\.words\) \|\| \(stat\.certArrived && stat\.certArrived\.words\) \|\| stat\.because \|\| ''\);/);
  assert.match(body, /paintPlusCertNow\(r\.on === true \? stat\.firstCert : null, up \|\| Boolean\(stat\.certArrived\), r\.on === true\)/);
  // The markup the painter reaches.
  for (const id of ['plus-certnow', 'plus-certnow-btn', 'plus-certnow-said']) assert.ok(PAGE.includes('id="' + id + '"'), 'missing #' + id);
});
