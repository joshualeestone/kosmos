'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/* kosmos#10720: a retired or removed computer's words make no claim that its Kosmos+ address or name is free. Kosmos+
   decides that per request (which account asks, how long ago, whether the address was bought), so "free again" was
   false for some people (kosmos-relay#918). Read from the source, as ios/LogicTests cannot reach a SwiftUI view. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = (...p) => fs.readFileSync(path.join(__dirname, ...p), 'utf8');
const FREE = /\bfreed?\b/i;   // free, freed, free again: any of them is the promise

test('#10720: the iPhone retired row says only "Retired."', () => {
  const line = read('ios', 'Kosmos', 'AccountLogic.swift').split('\n').find((l) => /if c\.retired \{ return /.test(l));
  assert.ok(line, 'the retired row is in AccountLogic.swift');
  assert.match(line, /return "Retired\." \}/);
});

test('#10720: the iPhone account screen and its retire sample do not say the name is free', () => {
  const view = read('ios', 'Kosmos', 'AccountView.swift');
  const said = view.split('\n').filter((l) => /stops answering|stop answering/.test(l));
  assert.equal(said.length, 2, `the list note and the retire sample, and only they (${said.length})`);
  for (const l of said) assert.doesNotMatch(l, FREE, l.trim());
});

test('#10720: the board says a removed computer is removed, not that its address is free', () => {
  const m = read('web', 'index.html').match(/const PLUS_FORGET_WORDS = \{\n\s*done: '([^']*)'/);
  assert.ok(m, 'PLUS_FORGET_WORDS.done is found');
  assert.match(m[1], /removed from Kosmos\+/);
  assert.doesNotMatch(m[1], FREE, m[1]);
});

test('#10720: the board\'s remove confirm and its not-removed line do not say the address or name comes back', () => {
  const html = read('web', 'index.html');
  const sure = html.match(/<p class="fhint" id="plus-forget-sure">([^<]*)<\/p>/);
  assert.ok(sure, '#plus-forget-sure is found');
  assert.match(sure[1], /leaves your Kosmos\+ account/);
  assert.doesNotMatch(sure[1], FREE, sure[1]);
  const kept = html.match(/\n\s*kept: \(said\) => said \+ '([^']*)'/);
  assert.ok(kept, 'PLUS_FORGET_WORDS.kept is found');
  assert.doesNotMatch(kept[1], FREE, kept[1]);
  assert.doesNotMatch(kept[1], /until then/, kept[1]);
});

test('#10720: the Mac and Linux uninstaller says the address is retired, not that the name is free', () => {
  const sh = read('install', 'setup.sh');
  const from = sh.indexOf('telling the Plus service this computer is going away');
  assert.ok(from > 0, 'the retire block is found');
  const block = sh.slice(from, sh.indexOf('\n        fi\n', from));
  assert.match(block, /info "its Plus address is retired"/);
  assert.doesNotMatch(block, FREE, block);
});
