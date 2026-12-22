'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#11618: Add on a team that comes with Kosmos+, without it, opens Settings at Kosmos+ (plusLead, #10414) and
 * now says why in one line naming the team. The line belongs to that one arrival: settingsGo clears it on every
 * arrival, and plusLead writes it after landing. These run the shipped functions, lifted from the page.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const page = require('./test-support/page');

const HTML = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');
const SCRIPT = page.scriptOf(HTML);

function lead() {
  const line = { textContent: 'stale' };
  const calls = [];
  const run = new Function('showTab', 'settingsGo', 'document', page.lift(SCRIPT, 'plusLead') + '\nreturn plusLead;')(
    (t) => calls.push(['showTab', t]),
    (s) => calls.push(['settingsGo', s]),
    { getElementById: (id) => (id === 'plus-from' ? line : null) });
  return { run, line, calls };
}

function clearer(line) {
  return new Function('document', page.lift(SCRIPT, 'plusFromClear') + '\nreturn plusFromClear;')(
    { getElementById: (id) => (id === 'plus-from' ? line : null) });
}

test('#11618: plusLead names the team in one line, after landing on Kosmos+', () => {
  const { run, line, calls } = lead();
  run('Help Desk');
  assert.deepEqual(calls, [['showTab', 'settings'], ['settingsGo', 'plus']]);
  assert.equal(line.textContent, 'Help Desk comes with Kosmos+.');
});

test('#11618: with no name it still says why', () => {
  const { run, line } = lead();
  run('  ');
  assert.equal(line.textContent, 'This team comes with Kosmos+.');
});

test('#11618: the line is at the top of the Kosmos+ section and empty, with no hidden attribute', () => {
  const sec = HTML.slice(HTML.indexOf('id="s-sec-plus"'));
  const at = sec.indexOf('id="plus-from"');
  assert.ok(at > 0 && at < sec.indexOf('id="plus-asks"'), 'at the top of the section, before the requests');
  assert.match(sec.slice(at - 60, at + 80), /<p class="plus-from" id="plus-from" role="status" aria-live="polite"><\/p>/);
});

test('#11618: plusFromClear empties the line', () => {
  const line = { textContent: 'Help Desk comes with Kosmos+.' };
  clearer(line)();
  assert.equal(line.textContent, '');
});

test('#11618: the line is cleared on every Settings arrival and on leaving Settings', () => {
  assert.match(page.lift(SCRIPT, 'settingsGo'), /plusFromClear\(\)/, 'settingsGo clears it');
  assert.match(page.lift(SCRIPT, 'showTab'), /if \(tab !== 'settings' && typeof plusFromClear === 'function'\) plusFromClear\(\);/, 'leaving Settings clears it');
});

test('#11618: both ways in pass the name (the marketplace Add, and guided setup)', () => {
  assert.match(SCRIPT, /window\.plusLead\(marketName\(t\)\); return;/, 'marketplace Add');
  assert.match(SCRIPT, /GS = null; const mt = marketEntry\(key\); plusLead\(mt \? marketName\(mt\) : ''\); return;/, 'guided setup');
});

test('#11618 CONTROL: a free team never reaches plusLead from Add (the Kosmos+ check comes first)', () => {
  const at = SCRIPT.indexOf("document.getElementById('mk-add').addEventListener('click'");
  const handler = SCRIPT.slice(at, SCRIPT.indexOf('\n});', at));
  const gate = handler.indexOf('MARKET_PLUS && MARKET_PLUS.have === false');
  assert.ok(gate > 0 && gate < handler.indexOf('plusLead('), 'plusLead only inside the Kosmos+ gate');
});

test('#11618: entering sign-in clears the line, and an empty line is out of the flex flow but not display:none', () => {
  const si = page.lift(SCRIPT, 'plusSiEnter');
  assert.match(si, /plusFromClear\(\)/, 'plusSiEnter clears the team line');
  const rule = /#s-sec-plus > #plus-from:empty \{([^}]*)\}/.exec(HTML);
  assert.ok(rule, 'the empty-line rule exists');
  assert.match(rule[1], /position:\s*absolute/);
  assert.doesNotMatch(rule[1], /display:\s*none/);
});
