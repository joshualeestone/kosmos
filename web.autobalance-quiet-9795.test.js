'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#9795 (Josh, 12-03 08:03, on Settings > "Move agents off an account that is running out": "What is all this
 * text? ... It just looks terrible."). The row is one line of description, at most one status line (only when it
 * needs the person, with its button), the last real move, and a closed Show history. paintAutobalance and
 * abRecentHtml are lifted out of web/index.html and RUN against stand-in elements, so the lines are checked as drawn.
 *
 *   node --test web.autobalance-quiet-9795.test.js
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
/* The board's LAST is a real card (fixture-discipline): sandbox the roots before requiring the fleet. */
const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'autobalance-9795-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fleet = require('./test-support/fleet');
const BOARD = fleet.install([fleet.agent('echo', { displayName: 'Echo' })]);
test.after(() => { try { BOARD.restore(); } catch { /* best effort */ } fs.rmSync(SANDBOX, { recursive: true, force: true }); });

const PAGE = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');
function lift(name) {
  const at = PAGE.indexOf('function ' + name + '(');
  const end = PAGE.indexOf('\n}\n', at);
  assert.ok(at > 0 && end > at, name + ' moved or was renamed; restate this lift');
  return PAGE.slice(at, end + 2);
}
const SOURCE = lift('paintAutobalance') + lift('abRecentHtml') + lift('esc');
const LIST = [{ dir: '/w', label: 'work@example.com', email: 'work@example.com', connection: { badge: 'working', loginEnded: true } },
  { dir: '/s', label: 'spare@example.com' }, { dir: '/h', label: 'home@example.com', connection: { badge: 'working', loginEnded: true } }];

function paint(ab) {
  const el = () => ({ innerHTML: '', hidden: false });
  const els = { 'ab-row': el(), 'ab-lines': el(), 'ab-recent': el() };
  const ctx = { document: { getElementById: (id) => els[id] || null }, paintSwitch: () => {}, acctPrimaryName: (a) => a.label,
    LAST: BOARD.agents, AB: ab, LIST };
  vm.createContext(ctx);
  vm.runInContext(SOURCE + '\npaintAutobalance(AB, LIST);', ctx);
  return { status: els['ab-lines'].innerHTML, recent: els['ab-recent'].innerHTML, hidden: els['ab-row'].hidden };
}
const base = { on: true, ok: true, eligible: 2, moves: [], held: [], short: [], atRisk: [], recent: [], recording: true, moving: true };
const text = (html) => html.replace(/<[^>]+>/g, '').trim();
const paras = (html) => (html.match(/<p\b/g) || []).length;
const NOV28 = new Date(new Date().getFullYear() - 1, 10, 28, 15, 10).getTime();   // a day that is never today

test('all well: no status line at all, whatever the engine would move', () => {
  const busy = { ...base,
    moves: [{ agent: 'echo', from: '/w', to: '/s', why: 'it is at 85%' }],
    held: [{ from: '/h', why: 'it is at 90%' }], short: ['/w'],
    atRisk: [{ from: '/w', why: 'it is at 85%', kind: 'usage' }],
    outside: { count: 18, on: { '/w': 7 }, unread: 7 }, lastTick: 'gap', unmeasuredNow: true };
  for (const ab of [base, busy, { ...busy, moving: false }, { ...busy, unreadable: true }, { ...busy, movePaused: 'record' }]) {
    assert.equal(paint(ab).status, '', JSON.stringify(ab));
  }
});

test('an account whose login expired is the one status line, with Sign in again for it', () => {
  const { status } = paint({ ...base, atRisk: [{ from: '/w', why: 'its login has stopped working', kind: 'login' }, { from: '/s', why: 'it is at 85%', kind: 'usage' }] });
  assert.equal(paras(status), 1);
  assert.equal(text(status), "work@example.com's login expired. Sign in again");
  assert.match(status, /<button type="button" class="linkish ab-reauth" data-ab-reauth="\/w" aria-label="Sign in again as work@example.com">Sign in again<\/button>/);
});

test('two expired logins: one line names both, its button signs in the first', () => {
  const { status } = paint({ ...base, atRisk: [{ from: '/w', why: 'x', kind: 'login' }, { from: '/h', why: 'x', kind: 'login' }, { from: '/w', why: 'y', kind: 'login', model: 'Opus' }] });
  assert.equal(paras(status), 1);
  assert.match(text(status), /^The logins for work@example\.com and home@example\.com expired\. Sign in again$/);
  assert.equal((status.match(/data-ab-reauth=/g) || []).length, 1);
  assert.match(status, /data-ab-reauth="\/w"/);
});

test('one account is said as its own row says it: ended, run out, refused, or signed out', () => {
  const said = (conn) => {
    const list = [{ dir: '/x', label: 'x@example.com', connection: conn }, { dir: '/s', label: 'spare@example.com' }];
    const el = () => ({ innerHTML: '', hidden: false });
    const els = { 'ab-row': el(), 'ab-lines': el(), 'ab-recent': el() };
    const ctx = { document: { getElementById: (id) => els[id] || null }, paintSwitch: () => {}, acctPrimaryName: (a) => a.label, LAST: [],
      AB: { ...base, atRisk: [{ from: '/x', why: 'x', kind: 'login' }] }, LIST: list };
    vm.createContext(ctx);
    vm.runInContext(SOURCE + '\npaintAutobalance(AB, LIST);', ctx);
    return text(els['ab-lines'].innerHTML);
  };
  assert.equal(said({ badge: 'working', loginEnded: true }), "x@example.com's login expired. Sign in again");
  assert.equal(said({ badge: 'rejected' }), 'x@example.com is not connected. Sign in again');
  assert.equal(said({ badge: 'working' }), 'x@example.com needs signing in again. Sign in again', 'usage refused while the row reads Working (round 8)');
  assert.equal(said({ badge: 'working', loginEnded: true, loginStopsAt: Date.now() + 3600e3 }), "x@example.com's sign-in has run out. Sign in again", 'agents still working until a stop time: not expired');
  assert.equal(said({ badge: 'signed_out', state: 'none' }), 'x@example.com is not connected. Sign in again', 'the row\'s own fallback words (round 5)');
});

test('two accounts not all ended are said together without a reason', () => {
  const { status } = paint({ ...base, atRisk: [{ from: '/w', why: 'x', kind: 'login' }, { from: '/s', why: 'x', kind: 'login' }] });
  assert.equal(text(status), 'work@example.com and spare@example.com need signing in again. Sign in again');
});

test('an expired login outranks a switch-off reason: still one line', () => {
  const { status } = paint({ ...base, moving: false, offOutside: { moves: true }, atRisk: [{ from: '/w', why: 'x', kind: 'login' }] });
  assert.equal(paras(status), 1);
  assert.match(status, /login expired/);
});

test('the setting unread says so; off says nothing and draws no record', () => {
  assert.equal(text(paint({ ...base, ok: false, on: null }).status), 'We could not read this setting just now.');
  const off = paint({ ...base, on: false, atRisk: [{ from: '/w', why: 'x', kind: 'login' }], recent: [{ kind: 'move', outcome: 'changed', agent: 'echo', from: '/w', to: '/s', at: NOV28 }] });
  assert.equal(off.status, '');
  assert.equal(off.recent, '');
});

test('fewer than two accounts hides the row', () => {
  assert.equal(paint({ ...base, eligible: 1 }).hidden, true);
  assert.equal(paint(base).hidden, false, 'CONTROL');
});

test('the last real move is one short line; history is closed and holds the mover lines only', () => {
  const recent = [
    { kind: 'works', works: 'yes', agent: 'echo', to: '/s', at: NOV28 + 3e6 },
    { kind: 'move', outcome: 'changed', agent: 'echo', from: '/w', to: '/s', why: 'it was at 85%', at: NOV28 },
    { kind: 'decision', at: NOV28 - 1e6, moves: [{ agent: 'ada', from: '/w', to: '/s', why: 'it was at 81%' }] },
    { kind: 'skipped', agent: 'ada', because: 'it was busy', at: NOV28 - 2e6 },
    { kind: 'move', outcome: 'changed', agent: 'ada', from: '/h', to: '/w', at: NOV28 - 9e7 },
  ];
  const { recent: html } = paint({ ...base, recent });
  const last = html.match(/<p class="dhint ab-last"[^>]*>([^<]*)<\/p>/);
  assert.ok(last, html);
  assert.match(last[1], new RegExp('^Moved Echo to spare@example\\.com, [A-Z][a-z]{2} 28, ' + (new Date().getFullYear() - 1) + '\\.$'), 'another year says its year (challenge round 3)');
  assert.match(html, /<details class="ab-history"[^>]*><summary class="linkish">Show history<\/summary>/);
  assert.ok(!/<details[^>]*\bopen\b/.test(html), 'history opens closed');
  const hist = html.slice(html.indexOf('<details'));
  assert.equal(paras(hist), 3, 'two moves and the skip, nothing else');
  assert.ok(!html.includes('would have moved'), 'a would-move line was drawn');
  assert.ok(!html.includes('seen working'), 'a seen-working line was drawn');
  assert.ok(!html.includes('Lately'), 'the old heading was drawn');
  const pos = ['Kosmos moved Echo', 'did not move ada', 'Kosmos moved ada'].map((t) => hist.indexOf(t));   // ada has no board name here, so her session name is drawn
  assert.ok(pos.every((x) => x >= 0) && pos[0] < pos[1] && pos[1] < pos[2], 'newest first ' + JSON.stringify(pos));
});

test('a move today says today; no move at all draws no last line', () => {
  // kosmos#11221: a minute ago, but never before local midnight. Run in the first minute after midnight, a minute ago is
  // yesterday and the page rightly says yesterday's date (seen on CI at 00:01 UTC).
  const movedToday = Math.max(Date.now() - 60000, new Date().setHours(0, 0, 0, 0));
  const today = paint({ ...base, recent: [{ kind: 'move', outcome: 'changed', agent: 'echo', from: '/w', to: '/s', at: movedToday }] }).recent;
  assert.match(today, />Moved Echo to spare@example\.com, today\.</);
  const thisYear = new Date(); thisYear.setDate(thisYear.getDate() === 1 ? 2 : 1); thisYear.setHours(9, 0, 0, 0);
  if (thisYear.toDateString() !== new Date().toDateString() && thisYear.getTime() < Date.now()) {
    const html = paint({ ...base, recent: [{ kind: 'move', outcome: 'changed', agent: 'echo', from: '/w', to: '/s', at: thisYear.getTime() }] }).recent;
    assert.match(html, />Moved Echo to spare@example\.com, [A-Z][a-z]{2} \d{1,2}\.</, 'CONTROL: this year says no year');
  }
  const none = paint({ ...base, recent: [{ kind: 'skipped', agent: 'ada', at: NOV28 }] }).recent;
  assert.ok(!none.includes('ab-last'), none);
  assert.match(none, /Show history/);
  assert.equal(paint({ ...base, recent: [{ kind: 'decision', moves: [{ agent: 'ada', from: '/w', to: '/s' }] }, { kind: 'works', works: 'yes', agent: 'ada', to: '/s' }] }).recent, '', 'only hidden kinds: nothing at all');
});

test('a name with markup is shown as text, in the status line and the record', () => {
  const evil = [{ dir: '/w', label: '<b>work</b>' }, { dir: '/s', label: 'spare' }];
  const el = () => ({ innerHTML: '', hidden: false });
  const els = { 'ab-row': el(), 'ab-lines': el(), 'ab-recent': el() };
  const ctx = { document: { getElementById: (id) => els[id] || null }, paintSwitch: () => {}, acctPrimaryName: (a) => a.label, LAST: [],
    AB: { ...base, atRisk: [{ from: '/w', kind: 'login', why: 'x' }], recent: [{ kind: 'move', outcome: 'changed', agent: '<i>x</i>', from: '/s', to: '/w', at: NOV28 }] }, LIST: evil };
  vm.createContext(ctx);
  vm.runInContext(SOURCE + '\npaintAutobalance(AB, LIST);', ctx);
  assert.ok(!/<b>|<i>/.test(els['ab-lines'].innerHTML + els['ab-recent'].innerHTML));
});

test('the description is one line, and the long one and its parts are gone from the page', () => {
  const row = PAGE.slice(PAGE.indexOf('<div class="setrow" id="ab-row"'), PAGE.indexOf('id="ab-toggle"'));
  assert.match(row, /<p class="dhint" style="margin:2px 0 0;">When an account gets close to its weekly limit, Kosmos moves idle agents to one with more room\.<\/p>/);
  for (const gone of ['id="ab-dry"', 'id="ab-outside"', '80% of its weekly limit', 'Nothing is moved']) assert.ok(!row.includes(gone), gone);
});

test('the history drawn open (it was open before the repaint) says Hide history', () => {
  const ctxRun = (wasOpen) => {
    const el = () => ({ innerHTML: '', hidden: false });
    const els = { 'ab-row': el(), 'ab-lines': el(), 'ab-recent': el() };
    els['ab-recent'].querySelector = (q) => (wasOpen && q === 'details.ab-history[open]' ? {} : null);
    const ctx = { document: { getElementById: (id) => els[id] || null }, paintSwitch: () => {}, acctPrimaryName: (a) => a.label,
      LAST: [], AB: { ...base, recent: [{ kind: 'move', outcome: 'changed', agent: 'echo', from: '/w', to: '/s', at: NOV28 }] }, LIST };
    vm.createContext(ctx);
    vm.runInContext(SOURCE + '\npaintAutobalance(AB, LIST);', ctx);
    return els['ab-recent'].innerHTML;
  };
  assert.match(ctxRun(true), /<details class="ab-history"[^>]* open><summary class="linkish">Hide history<\/summary>/);
  assert.match(ctxRun(false), /<details class="ab-history"[^>]*"><summary class="linkish">Show history<\/summary>/, 'CONTROL: closed before, closed now');
});
