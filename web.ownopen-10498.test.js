'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
// kosmos#10498: in an unsealed room shared with the person's other computers, the own section says who can read the
// room and what keeps a computer out, where the list of computers would be. Runs the page's real fedOwnHtml/fedOwnSig.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const page = require('./test-support/page');

const SCRIPT = page.scriptOf(fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8'));
const SRC = page.lift(SCRIPT, 'fedOwnHtml') + '\n' + page.lift(SCRIPT, 'fedOwnSig');
function render(o) {
  return new Function('FED_OWN', 'PJ_CURRENT', 'fedShow', 'FED_OWN_BUSY', 'FED_OWN_CONFIRMED', 'FED_OWN_MSG', 'esc',
    'fedOwnCodeHtml', 'fedOwnWhens', 'fedOwnName', 'fedOwnSpelled', SRC + '\nreturn { html: fedOwnHtml(), sig: fedOwnSig(FED_OWN) };')(
    o, 'p1', () => true, null, null, null, (s) => String(s), () => '', () => [], () => 'today', (c) => c);
}
const BASE = { project: 'p1', waiting: [], allowed: [], code: null, pending: false };

test('#10498: an unsealed room open to the account says who reads it and what keeps a computer out', () => {
  const { html } = render({ ...BASE, openToAccount: true });
  assert.match(html, /Your other computers in this room/);
  assert.match(html, /Every computer on your Kosmos\+ account can read this project\. Allowing a computer only lets it post here\./);
  assert.match(html, /To keep a computer out, remove it on your account page: it stops reading within about ten minutes, and what it already read stays on it\./);
  assert.doesNotMatch(html, /\bMac\b/);
});

test('#10498: the control, a room not open to the account, shows nothing there', () => {
  assert.equal(render({ ...BASE }).html, '');
});

test('#10498: a sealed room\'s list wins over the line (its rows carry Remove)', () => {
  const { html } = render({ ...BASE, openToAccount: true, allowed: [{ pub: 'k1', at: 1 }] });
  assert.match(html, /data-own-act="remove"/);
  assert.doesNotMatch(html, /remove it on your account page/);
});

test('#10498: the section\'s signature changes when the room stops being open, so a press\'s sentence is dropped', () => {
  assert.notEqual(render({ ...BASE, openToAccount: true }).sig, render({ ...BASE }).sig);
});

test('#10498: the open flag follows the list\'s miss rule (an answer replaces it, a miss keeps it, the third miss drops it)', () => {
  const kept = new Function(page.lift(SCRIPT, 'fedOwnOpenKept') + '\nreturn fedOwnOpenKept;')();
  const prev = { openToAccount: true };
  assert.equal(kept({ computers: [], openToAccount: true }, null, 0), true, 'an answer that says open');
  assert.equal(kept({ computers: [] }, prev, 0), false, 'an answer without it turns it off, even after open');
  assert.equal(kept(null, prev, 1), true, 'first miss keeps it');
  assert.equal(kept({ error: 'x' }, prev, 2), true, 'an answer with no list is a miss too');
  assert.equal(kept(null, prev, 3), false, 'the third miss drops it');
  assert.equal(kept(null, null, 1), false, 'nothing to keep');
});

test('#10498: fedOwnLoad hands fedOwnOpenKept the answer, the last state and the miss count, in that order', () => {
  const load = page.lift(SCRIPT, 'fedOwnLoad');
  assert.match(load, /const openToAccount = fedOwnOpenKept\(allowedAns, prev, allowedMissed\);/);
  assert.match(load, /FED_OWN = \{[^}]*\bopenToAccount\b/);
});
