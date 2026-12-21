'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#10414: plusLead(), where Add leads someone without Kosmos+ for a team that comes with it. It is lifted from
 * the shipped page and run with stand-ins for the two page calls it makes, so the test runs the real function: it
 * must open the Settings panel and land on its Kosmos+ section (the one that holds Join Kosmos+ and Sign in), and
 * nothing else. The marketplace screen (kosmos#10403 slice B) is its caller.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const page = require('./test-support/page');

const SCRIPT = page.scriptOf(fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8'));

test('#10414: plusLead opens Settings at its Kosmos+ section', () => {
  const calls = [];
  // kosmos#11618: plusLead also writes one line in the section; a page without it still lands (the getElementById null).
  const run = new Function('showTab', 'settingsGo', 'document', page.lift(SCRIPT, 'plusLead') + '\nreturn plusLead;')(
    (t) => calls.push(['showTab', t]), (s) => calls.push(['settingsGo', s]), { getElementById: () => null });
  run();
  assert.deepEqual(calls, [['showTab', 'settings'], ['settingsGo', 'plus']]);
});

test('#10414 CONTROL: the Kosmos+ section it lands on exists in the page, and settingsGo knows it', () => {
  assert.match(SCRIPT, /settingsGo\('plus'\)/, 'other callers land there the same way');
  const html = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');
  assert.match(html, /id="plus-site-link"[^>]*>Join Kosmos\+/, 'the section holds Join Kosmos+');
});
