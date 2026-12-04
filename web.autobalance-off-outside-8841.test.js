'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#8841: when usage readings or automatic moves are switched off where Kosmos is started (not in Settings),
 * Settings says so instead of only saying that nothing is recorded or moved. paintAutobalance is lifted out of
 * web/index.html and RUN against stand-in elements, so the lines are checked as drawn.
 *
 *   node --test web.autobalance-off-outside-8841.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const PAGE = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');
function lift(name) {
  const at = PAGE.indexOf('function ' + name + '(');
  const end = PAGE.indexOf('\n}\n', at);
  assert.ok(at > 0 && end > at, name + ' moved or was renamed; restate this lift');
  return PAGE.slice(at, end + 2);
}
const SOURCE = lift('paintAutobalance') + lift('esc');

function paint(ab) {
  const el = () => ({ innerHTML: '', hidden: false });
  const els = { 'ab-row': el(), 'ab-lines': el(), 'ab-recent': el() };
  const ctx = { document: { getElementById: (id) => els[id] || null }, paintSwitch: () => {}, acctPrimaryName: (a) => a.dir,
    abRecentHtml: () => '', LAST: [], AB: ab };
  vm.createContext(ctx);
  vm.runInContext(SOURCE + '\npaintAutobalance(AB, []);', ctx);
  return els['ab-lines'].innerHTML;
}
const base = { on: true, ok: true, eligible: 2, moves: [], held: [], short: [], atRisk: [], recent: [], recording: true, moving: false };
const OUTSIDE = 'in how Kosmos starts on this computer';

/* kosmos#9795: these are now the setting's one status line (#ab-lines), said only when the switch here cannot work. */
test('CONTROL: with nothing switched off outside Settings, nothing is said', () => {
  assert.equal(paint(base), '');
  assert.equal(paint({ ...base, recording: false }), '');
  assert.equal(paint({ ...base, offOutside: { readings: false, moves: false } }), '');
  assert.equal(paint({ ...base, moving: true }), '');
});

test('moves switched off where Kosmos is started are named as the reason the switch cannot move agents', () => {
  assert.match(paint({ ...base, offOutside: { readings: false, moves: true } }), /Automatic moves are switched off in how Kosmos starts on this computer, so the switch here cannot move agents\./);
});

test('a board that moves says nothing about it, whatever offOutside says (the page never says off where it moves)', () => {
  assert.ok(!paint({ ...base, moving: true, offOutside: { readings: false, moves: true } }).includes(OUTSIDE));
});

test('readings switched off where Kosmos is started are named', () => {
  assert.match(paint({ ...base, recording: false, offOutside: { readings: true, moves: true } }), /^<p[^>]*>Usage readings are switched off in how Kosmos starts on this computer, so the switch here cannot move agents\.<\/p>$/);
});

test('the record switched off (usage readings still on) is named as the record, not as usage readings', () => {
  const html = paint({ ...base, recording: false, offOutside: { readings: false, record: true, moves: false } });
  assert.match(html, /Its record is switched off in how Kosmos starts/);
  assert.ok(!html.includes('Usage readings'), 'a record brake was explained as usage readings being off');
});

test('Settings switched off shows no line at all, so no outside reason either', () => {
  assert.equal(paint({ ...base, on: false, offOutside: { readings: true, moves: true } }), '');
});
