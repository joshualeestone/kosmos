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
  const els = { 'ab-row': el(), 'ab-lines': el(), 'ab-recent': el(), 'ab-dry': el(), 'ab-outside': el() };
  const ctx = { document: { getElementById: (id) => els[id] || null }, paintSwitch: () => {}, acctPrimaryName: (a) => a.label,
    abRecentHtml: () => '', LAST: [], AB: ab, LIST: [{ dir: '/a', label: 'Work' }, { dir: '/b', label: 'Home' }] };
  vm.createContext(ctx);
  vm.runInContext(SOURCE + '\npaintAutobalance(AB, LIST);', ctx);
  return els['ab-lines'].innerHTML + '|RECORD|' + els['ab-recent'].innerHTML + '|OUTSIDE|' + els['ab-outside'].innerHTML;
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
  assert.match(lines({ ...base, outside: { count: 1, on: {} } }), /Nothing to move right now\.<\/p>.*\|RECORD\|.*\|OUTSIDE\|.*One agent here was not started by Kosmos, so Kosmos cannot move it\./);
  const moving = lines({ ...base, moving: true, outside: { count: 3, on: {} } });
  assert.ok(moving.indexOf('moves them itself') < moving.indexOf('|OUTSIDE|'), 'review 1: the record\'s "moves them itself" came after the agents it cannot move');
  assert.match(moving, /\|OUTSIDE\|.*3 agents here/);
  assert.match(lines({ ...base, outside: { count: 18, on: { '/a': 7 } } }), /18 agents here were not started by Kosmos, so Kosmos cannot move them\./);
});

test('an account running out says how many of them are on it; one that is not running out does not', () => {
  const html = lines({ ...base, atRisk: [{ from: '/a', why: 'it is at 90%' }], outside: { count: 9, on: { '/a': 7, '/b': 2 } } });
  assert.match(html, /Work, which is running out, has 7 of them on it\./);
  assert.ok(!html.includes('Home,'), 'an account that is not running out was named');
  assert.match(lines({ ...base, atRisk: [{ from: '/a', why: 'x' }], outside: { count: 1, on: { '/a': 1 } } }), /Work, which is running out, has one of them on it\./);
  assert.match(lines({ ...base, atRisk: [{ from: '/a', why: 'x', kind: 'login' }], outside: { count: 2, on: { '/a': 2 } } }), /Work, which cannot be used right now, has 2 of them on it\./);
  assert.match(lines({ ...base, atRisk: [{ from: '/a', why: 'x', model: 'Opus' }], outside: { count: 2, on: { '/a': 2 } } }), /Work, which is running out for Opus, has 2 of them on it\./, 'review 1: a model\'s limit said as the whole account');
  const twice = lines({ ...base, atRisk: [{ from: '/a', why: 'x' }, { from: '/a', why: 'y', model: 'Opus' }], outside: { count: 2, on: { '/a': 2 } } });
  assert.equal(twice.split('has 2 of them').length - 1, 1, 'an account at risk twice (account and model) was said twice');
});

test('those not read yet are counted, so the numbers per account are not read as the whole', () => {
  assert.match(lines({ ...base, outside: { count: 18, on: { '/a': 7 }, unread: 7 } }), /Kosmos has not read which account 7 of them are on yet\./);
  assert.match(lines({ ...base, outside: { count: 2, on: {}, unread: 1 } }), /which account one of them is on yet\./);
  assert.ok(!lines({ ...base, outside: { count: 2, on: {}, unread: 0 } }).includes('has not read'), 'CONTROL: all read');
});

test('the switch off, or the setting unread, says nothing about them', () => {
  assert.ok(!lines({ ...base, on: false, outside: { count: 3, on: {} } }).includes(SAID));
  assert.ok(!lines({ ...base, ok: false, on: null, outside: { count: 3, on: {} } }).includes(SAID));
});


test('an account\'s own box: agents Kosmos did not start are said apart, and replace "cannot see any agents" when they are all it has', () => {
  const run = (here, named, own) => { const ctx = {}; vm.createContext(ctx); return vm.runInContext(lift('acctAgentsLines') + '\nacctAgentsLines(H, N, L);', Object.assign(ctx, { H: here, N: named, L: own })); };
  const NONE = '<p>Kosmos cannot see any agents on it on this computer.</p>', NAMES = '<p>Its agents on this computer: Ada</p>', UNSURE = '<p>Kosmos could not check which agents are on it.</p>';
  assert.equal(run({ complete: true, outside: 0 }, 0, NONE), NONE, 'CONTROL: none of them, the row as before');
  assert.equal(run({ complete: true }, 0, NONE), NONE, 'CONTROL: an older board with no count');
  assert.equal(run({ complete: true, outside: 4 }, 0, NONE), '<p class="acct-agents-line">4 agents on it on this computer were not started by Kosmos, so Kosmos cannot move them.</p>');
  assert.match(run({ complete: true, outside: 1 }, 0, NONE), /One agent on it on this computer was not started by Kosmos, so Kosmos cannot move it\./);
  assert.equal(run({ complete: true, outside: 2 }, 1, NAMES), NAMES + '<p class="acct-agents-line">2 more agents on it were not started by Kosmos, so Kosmos cannot move them.</p>');
  assert.match(run({ complete: true, outside: 1 }, 1, NAMES), /One more agent on it was/);
  const unsure = run({ complete: false, outside: 2 }, 0, UNSURE);
  assert.ok(!unsure.includes(UNSURE), 'review 1: "could not check which agents are on it" beside a count of them');
  assert.match(unsure, /2 agents on it on this computer were not started by Kosmos.*There may be more on it that Kosmos could not check\./);
  assert.match(run({ complete: true, outside: 2, outsideUnread: 1 }, 0, NONE), /There may be more on it that Kosmos could not check\./, 'an unread agent may be on it too');
  assert.ok(!run({ complete: true, outside: 2, outsideUnread: 0 }, 0, NONE).includes('may be more'), 'CONTROL: all read, all checked');
});

test('the account row draws its agents through acctAgentsLines, and an unread agent makes its list "may be short"', () => {
  const row = lift('acctUsageHtml');
  assert.match(row, /const short = here && here\.complete && !\(Number\.isInteger\(here\.outsideUnread\) && here\.outsideUnread > 0\) \? '' : ' \(some could not be checked\)';/);
  assert.match(row, /const agentsLineSaid = acctAgentsLines\(here, names\.length, agentsLine\);/);
  assert.match(row, /usage \+ agentsLineSaid \+ move/);
  assert.ok(!/usage \+ agentsLine \+ move/.test(row), 'the row still draws the old line alone');
});
