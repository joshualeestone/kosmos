'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#8048 slice B: each account's own box says how many agents on it were not started by Kosmos (so it cannot
 * move them). kosmos#9795 took the same count off the auto-balance setting (Josh: "What is all this text?"), so the
 * setting's test here checks it stays off. paintAutobalance is lifted out of web/index.html and RUN against stand-in
 * elements, so the lines are checked as drawn. The view it reads (server.js outsideAgentsView) is tested in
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
  const els = { 'ab-row': el(), 'ab-lines': el(), 'ab-recent': el() };
  const ctx = { document: { getElementById: (id) => els[id] || null }, paintSwitch: () => {}, acctPrimaryName: (a) => a.label,
    abRecentHtml: () => '', LAST: [], AB: ab, LIST: [{ dir: '/a', label: 'Work' }, { dir: '/b', label: 'Home' }] };
  vm.createContext(ctx);
  vm.runInContext(SOURCE + '\npaintAutobalance(AB, LIST);', ctx);
  return els['ab-lines'].innerHTML + '|RECORD|' + els['ab-recent'].innerHTML;
}
const base = { on: true, ok: true, eligible: 2, moves: [], held: [], short: [], atRisk: [], recent: [], recording: true, moving: false };
const SAID = 'not started by Kosmos';

test('kosmos#9795: the setting no longer counts the agents Kosmos did not start (each account\'s own box still does)', () => {
  for (const outside of [undefined, { count: 1, on: {} }, { count: 18, on: { '/a': 7 }, unread: 7 }]) {
    for (const extra of [{}, { atRisk: [{ from: '/a', why: 'it is at 90%' }] }, { moving: true }]) {
      const html = lines({ ...base, ...extra, outside });
      assert.ok(!html.includes(SAID) && !html.includes('has not read which account'), JSON.stringify({ outside, extra }));
    }
  }
});

test('CONTROL: the same paint draws a line when one is due, with the count still left out', () => {
  const html = lines({ ...base, atRisk: [{ from: '/a', why: 'its login has stopped working', kind: 'login' }], outside: { count: 18, on: { '/a': 7 }, unread: 7 } });
  assert.match(html, /Work needs signing in again\./);
  assert.ok(!html.includes(SAID), html);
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
