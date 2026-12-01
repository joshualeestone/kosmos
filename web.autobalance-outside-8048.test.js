'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#8048 slice B: Settings says how many agents here were not started by Kosmos (so it cannot move them), and how
 * many sit on each account that is running out. paintAutobalance is lifted out of web/index.html and RUN against
 * stand-in elements, so the lines are checked as drawn. The view it reads (server.js outsideAgentsView) is tested in
 * server.usagepoll-plan-8846.test.js, which sandboxes the board.
 *
 *   node --test web.autobalance-outside-8048.test.js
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

function lines(ab) {
  const el = () => ({ innerHTML: '', hidden: false });
  const els = { 'ab-row': el(), 'ab-lines': el(), 'ab-recent': el(), 'ab-dry': el() };
  const ctx = { document: { getElementById: (id) => els[id] || null }, paintSwitch: () => {}, acctPrimaryName: (a) => a.label,
    abRecentHtml: () => '', LAST: [], AB: ab, LIST: [{ dir: '/a', label: 'Work' }, { dir: '/b', label: 'Home' }] };
  vm.createContext(ctx);
  vm.runInContext(SOURCE + '\npaintAutobalance(AB, LIST);', ctx);
  return els['ab-lines'].innerHTML;
}
const base = { on: true, ok: true, eligible: 2, moves: [], held: [], short: [], atRisk: [], recent: [], recording: true, moving: false };
const SAID = 'not started by Kosmos';

test('CONTROL: with no such agents, or no view, nothing is said about them', () => {
  for (const outside of [undefined, null, { count: 0, on: {} }, { count: '3', on: {} }]) {
    const html = lines({ ...base, outside });
    assert.match(html, /Nothing to move right now/);
    assert.ok(!html.includes(SAID), JSON.stringify(outside));
  }
});

test('the count is said, one and many, after what would move', () => {
  assert.match(lines({ ...base, outside: { count: 1, on: {} } }), /Nothing to move right now\.<\/p>.*One agent here was not started by Kosmos, so Kosmos cannot move it\./);
  assert.match(lines({ ...base, outside: { count: 18, on: { '/a': 7 } } }), /18 agents here were not started by Kosmos, so Kosmos cannot move them\./);
});

test('an account running out says how many of them are on it; one that is not running out does not', () => {
  const html = lines({ ...base, atRisk: [{ from: '/a', why: 'it is at 90%' }], outside: { count: 9, on: { '/a': 7, '/b': 2 } } });
  assert.match(html, /Work, which is running out, has 7 of them on it\./);
  assert.ok(!html.includes('Home,'), 'an account that is not running out was named');
  assert.match(lines({ ...base, atRisk: [{ from: '/a', why: 'x' }], outside: { count: 1, on: { '/a': 1 } } }), /Work, which is running out, has one of them on it\./);
  assert.match(lines({ ...base, atRisk: [{ from: '/a', why: 'x', kind: 'login' }], outside: { count: 2, on: { '/a': 2 } } }), /Work, which cannot be used right now, has 2 of them on it\./);
  const twice = lines({ ...base, atRisk: [{ from: '/a', why: 'x' }, { from: '/a', why: 'y', model: 'Opus' }], outside: { count: 2, on: { '/a': 2 } } });
  assert.equal(twice.split('has 2 of them').length - 1, 1, 'an account at risk twice (account and model) was said twice');
});

test('the switch off, or the setting unread, says nothing about them', () => {
  assert.ok(!lines({ ...base, on: false, outside: { count: 3, on: {} } }).includes(SAID));
  assert.ok(!lines({ ...base, ok: false, on: null, outside: { count: 3, on: {} } }).includes(SAID));
});

