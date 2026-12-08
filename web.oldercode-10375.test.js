'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits
process.env.AGENT_WORKFORCE_DATA = require('node:fs').mkdtempSync(require('node:path').join(require('node:os').tmpdir(), 'oc10375w-'));
process.env.AGENT_WORKFORCE_LAUNCH = require('node:path').join(process.env.AGENT_WORKFORCE_DATA, 'launch-jobs');   // kosmos#10167: never this computer's real launch jobs
process.env.AGENT_WORKFORCE_WORKERS = require('node:path').join(process.env.AGENT_WORKFORCE_DATA, 'workers');   // never this computer's real workers
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = require('node:path').join(process.env.AGENT_WORKFORCE_DATA, 'claude.json');
/**
 * kosmos#10375: an agent whose supervisor started on another Kosmos version (card.olderCode) gets one sentence on its
 * page and the shared Restart, like #5333's lost link. The block is cut out of paintDetailState and RUN against a stub
 * document; the markup, the empty-message rule, the clear-on-open and the detail rail are source pins.
 *   node --test web.oldercode-10375.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const nodePath = require('node:path');

const RAW = fs.readFileSync(nodePath.join(__dirname, 'web', 'index.html'), 'utf8');
const START = "  const oldCode = document.getElementById('d-oldcode');";
const END = '  /* #5668: the token-only guard';
const at = RAW.indexOf(START);
assert.ok(at > -1, 'the kosmos#10375 block vanished from paintDetailState');
const endAt = RAW.indexOf(END, at);
assert.ok(endAt > at, 'the #5668 comment that ends the kosmos#10375 block moved (re-anchor this test)');
const BLOCK = RAW.slice(at, endAt);

function stubDoc() {
  const els = {
    'd-oldcode': { hidden: true },
    'd-oldcode-text': { textContent: '' },
    'd-oldcode-restart': { dataset: { restartAgent: '' } },
  };
  return { els, getElementById: (id) => els[id] || null };
}
/* eslint-disable-next-line no-new-func */
const paint = new Function('document', 'card', 'a', BLOCK);
const run = (card, a) => { const d = stubDoc(); paint(d, card, a); return d.els; };
const fleet = require('./test-support/fleet');
/* A real card from test-support/fleet (fixture-discipline): the block reads its name, sessionName and state. */
const A = fleet.install([fleet.agent('raph', { displayName: 'Raph', state: 'idle' })]).agents.find((x) => x.sessionName === 'raph');
fleet.restore();
assert.ok(A && A.name === 'Raph' && A.state === 'idle', 'premise: the fleet card is Raph, idle');
const SAY = 'Raph is still running the version of Kosmos it started with, not the one Kosmos runs now, so recent fixes may not reach it. Restart it to bring it in step.';

test('kosmos#10375: a card with olderCode shows the sentence and aims Restart at this agent', () => {
  const els = run({ olderCode: true }, A);
  assert.equal(els['d-oldcode'].hidden, false);
  assert.equal(els['d-oldcode-text'].textContent, SAY);
  assert.equal(els['d-oldcode-restart'].dataset.restartAgent, 'raph');
});

test('kosmos#10375 CONTROL: absent, false or a non-boolean shows nothing', () => {
  for (const card of [{}, { olderCode: false }, { olderCode: 'yes' }, null]) assert.equal(run(card, A)['d-oldcode'].hidden, true, JSON.stringify(card));
});

test('kosmos#10375: not on a stopped, signed-out or restarting agent (each has its own remedy, or is already restarting)', () => {
  for (const state of ['stopped', 'auth_failed', 'restarting']) assert.equal(run({ olderCode: true }, { ...A, state })['d-oldcode'].hidden, true, state);
  assert.equal(run({ olderCode: true }, { ...A, state: 'working' })['d-oldcode'].hidden, false, 'CONTROL: a working agent shows it');
});

test('kosmos#10375: not while the card has a lost link or a refused conversation (each has its own notice and restart)', () => {
  assert.equal(run({ olderCode: true, linkLost: true }, A)['d-oldcode'].hidden, true);
  assert.equal(run({ olderCode: true, conversationRefused: true }, A)['d-oldcode'].hidden, true);
  assert.equal(run({ olderCode: true, linkLost: false, conversationRefused: false }, A)['d-oldcode'].hidden, false, 'CONTROL: shown without them');
});

test('kosmos#10375: the field is read with `in` first (a strict card object throws on a blind read)', () => {
  const strict = new Proxy({}, { get(t, k) { if (!(k in t)) throw new Error('blind read of ' + String(k)); return t[k]; }, has: (t, k) => k in t });
  assert.equal(run(strict, A)['d-oldcode'].hidden, true);
});

test('kosmos#10375: markup, empty-message rule, clear on open and the detail rail (source pins); no em dash', () => {
  assert.match(RAW, /<p class="fhint detail-linklost" id="d-oldcode" hidden><span id="d-oldcode-text"><\/span><br>/);
  assert.match(RAW, /id="d-oldcode-restart"[^>]*data-restart-agent=""[^>]*data-restart-note="d-oldcode-msg"/);
  assert.match(RAW, /<div class="fmsg" id="d-oldcode-msg" role="status" aria-live="polite"><\/div>/);
  assert.match(RAW, /#d-oldcode-msg:empty/);
  assert.match(RAW, /#d-linklost, #d-newconv, #d-oldcode \{ color:/);
  assert.match(RAW, /const om = document\.getElementById\('d-oldcode-msg'\); if \(om\) om\.textContent = '';/);
  assert.match(RAW, /const DRAIL_NEEDS = \[[^\]]*'d-oldcode'/);
  assert.doesNotMatch(BLOCK, /\u2014/);
});
