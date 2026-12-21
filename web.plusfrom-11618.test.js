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
  const line = { hidden: true, textContent: '' };
  const calls = [];
  const run = new Function('showTab', 'settingsGo', 'document', page.lift(SCRIPT, 'plusLead') + '\nreturn plusLead;')(
    (t) => calls.push(['showTab', t]),
    (s) => { calls.push(['settingsGo', s]); line.hidden = true; line.textContent = ''; },   // as the real one clears it
    { getElementById: (id) => (id === 'plus-from' ? line : null) });
  return { run, line, calls };
}

test('#11618: plusLead names the team in one line, after landing on Kosmos+', () => {
  const { run, line, calls } = lead();
  run('Help Desk');
  assert.deepEqual(calls, [['showTab', 'settings'], ['settingsGo', 'plus']]);
  assert.equal(line.hidden, false);
  assert.equal(line.textContent, 'Help Desk comes with Kosmos+.');
});

test('#11618: with no name it still says why', () => {
  const { run, line } = lead();
  run('  ');
  assert.equal(line.textContent, 'This team comes with Kosmos+.');
  assert.equal(line.hidden, false);
});

test('#11618: the line is in the Kosmos+ section, hidden until plusLead shows it', () => {
  const sec = HTML.slice(HTML.indexOf('id="s-sec-plus"'));
  const at = sec.indexOf('id="plus-from"');
  assert.ok(at > 0 && at < sec.indexOf('id="plus-asks"'), 'at the top of the section, before the requests');
  assert.match(sec.slice(at - 60, at + 60), /<p class="plus-from" id="plus-from" role="status" hidden><\/p>/);
});

test('#11618: settingsGo clears the line on every arrival, so going back to Kosmos+ later does not show a stale one', () => {
  const body = page.lift(SCRIPT, 'settingsGo');
  const clear = body.indexOf("getElementById('plus-from')");
  assert.ok(clear > 0, 'settingsGo reads the line');
  assert.match(body.slice(clear, clear + 200), /hidden = true; plusFrom\.textContent = ''/);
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
