'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#9944: the Your day band on the Tasks screen (web/index.html, tskDayPaint). These run the page's own functions
 * on a stand-in document. The design review's must-fixes are the reason for most of them: the band's "Waiting on you"
 * is the same set the Needs Your Decision tile counts, and every row is a button that opens its task.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const nodePath = require('node:path');

const PAGE = fs.readFileSync(nodePath.join(__dirname, 'web', 'index.html'), 'utf8');
function grab(sig) {
  const at = PAGE.indexOf(sig);
  assert.notEqual(at, -1, sig + ' is gone from the page');
  return PAGE.slice(at, PAGE.indexOf('\n}', at) + 2);
}

function load({ narrow = false } = {}) {
  const els = { 'tsk-day': { hidden: true }, 'tsk-day-body': { innerHTML: '' } };
  const document = { getElementById: (id) => els[id] || null };
  const window = { matchMedia: () => ({ matches: narrow }) };
  const TSK = { data: null, error: null, proj: null, q: '', win: 0, rosterUnknown: false };
  const TSK_DAY = { gen: 0, read: null, day: '' };
  // eslint-disable-next-line no-new-func
  const api = new Function('document', 'window', 'TSK', 'TSK_DAY',
    grab('function esc(') + '\n'
    + 'const tskKey = (t) => String(t.projectId) + "#" + Number(t.number);\n'
    + 'function tskAgentName(w) { return "Agent " + w; }\n'
    + 'function pjChainText(c) { return c.join(" / "); }\n'
    + 'function tskChainOf(a) { return [a.projectName]; }\n'
    + 'function tskHoldSuggestWords(t) { return t.onHoldSuggest ? " Suggested: " + t.onHoldSuggest + "." : ""; }\n'
    + grab('function tskDecisionRows(') + '\n' + grab('function tskDecisionCount(') + '\n'
    + 'function tskDayToday() { return ""; }\nfunction tskDayRead() { return Promise.resolve(); }\n'
    + grab('function tskDayShown(') + '\n' + grab('function tskDayMore(') + '\n' + grab('function tskDayRow(') + '\n'
    + grab('function tskDayWhy(') + '\n' + grab('function tskDayPaint(') + '\n'
    + 'return { tskDayPaint, tskDecisionCount };')(document, window, TSK, TSK_DAY);
  return { api, els, TSK, TSK_DAY };
}

const task = (n, extra) => ({ projectId: 'p1', projectName: 'Spring', number: n, sentence: 'task ' + n, state: 'decision', ...extra });
const DAY = (finished, more) => ({ ok: true, on: true, finished, more: { finished: more || 0 } });
const fin = (n) => ({ project: 'p1', projectName: 'Spring', number: n, sentence: 'done ' + n });

test('kosmos#9944: Waiting on you is the tile\'s set: decision tasks plus questions no task carries', () => {
  const { api, els, TSK, TSK_DAY } = load();
  TSK.data = [];
  TSK_DAY.read = DAY([fin(1)]);
  const scoped = [task(4, { onHold: true, onHoldForPerson: true, onHoldBecause: 'needs your yes' }), task(5, { state: 'progress' }), task(6, { waitingOnPerson: true })];
  const asking = [{ who: 'cleo' }];
  api.tskDayPaint(scoped, asking);
  const h = els['tsk-day-body'].innerHTML;
  assert.equal(els['tsk-day'].hidden, false);
  // The tile counts through tskDecisionCount (see the last test): here 2 + 1. The band must say the same number.
  const tile = api.tskDecisionCount(scoped, asking);
  assert.equal(tile, 3, 'CONTROL: the shared count itself');
  assert.match(h, new RegExp('Waiting on you \\(' + tile + '\\)'), h);
  assert.match(h, /data-day-agent="cleo"[^>]*>.*Agent cleo asks you something/);
  assert.match(h, /data-day-open="p1#4"/);
  assert.match(h, /On hold until you answer: needs your yes\./);
  assert.match(h, /data-day-open="p1#6"[\s\S]*?Waiting for your answer\./);
  assert.doesNotMatch(h, /p1#5/, 'CONTROL: a task in progress is not waiting on the person');
  assert.match(h, /data-day-task="p1#1"/, 'a finished row opens its task too');
});

test('kosmos#9944: every row is a button; the counts and words are escaped', () => {
  const { api, els, TSK, TSK_DAY } = load();
  TSK.data = [];
  TSK_DAY.read = DAY([{ project: 'p<x>', projectName: '<i>Alpha</i>', number: 2, sentence: '<b>bold</b>' }], '3');
  api.tskDayPaint([], []);
  const h = els['tsk-day-body'].innerHTML;
  assert.doesNotMatch(h, /<b>bold<\/b>|<i>Alpha/, h);
  assert.match(h, /&lt;b&gt;bold/);
  assert.match(h, /data-day-task="p&lt;x&gt;#2"/);
  assert.match(h, /Finished today \(4\)/, 'a string "more" is a number, never joined as text ("13")');
  const rows = h.match(/<li>/g) || [];
  const buttons = h.match(/<li><button type="button" class="tsk-day-open"/g) || [];
  assert.ok(rows.length > 0 && rows.length === buttons.length, 'every row is a button');
});

test('kosmos#9944: lists show 5 on a wide screen and 3 on a narrow one, then "and N more"', () => {
  for (const [narrow, cap] of [[false, 5], [true, 3]]) {
    const { api, els, TSK, TSK_DAY } = load({ narrow });
    TSK.data = [];
    TSK_DAY.read = DAY([1, 2, 3, 4, 5, 6, 7].map(fin), 3);
    api.tskDayPaint([1, 2, 3, 4, 5, 6].map((n) => task(n)), []);
    const h = els['tsk-day-body'].innerHTML;
    assert.match(h, /Finished today \(10\)/);
    assert.match(h, new RegExp('and ' + (10 - cap) + ' more'), 'finished, cap ' + cap);
    assert.match(h, new RegExp('and ' + (6 - cap) + ' more'), 'waiting, cap ' + cap);
    assert.equal((h.match(/data-day-task=/g) || []).length, cap);
    assert.equal((h.match(/data-day-open=/g) || []).length, cap);
  }
});

test('kosmos#9944: both empty is one line; one empty keeps its own line', () => {
  const { api, els, TSK, TSK_DAY } = load();
  TSK.data = [];
  TSK_DAY.read = DAY([]);
  api.tskDayPaint([], []);
  assert.equal(els['tsk-day-body'].innerHTML, '<p class="tsk-day-none">Nothing finished yet today, and nothing is waiting on you.</p>');
  api.tskDayPaint([task(1)], []);
  assert.match(els['tsk-day-body'].innerHTML, /Nothing finished yet today\.<\/p>[\s\S]*Waiting on you \(1\)/, 'CONTROL: one item splits the band again');
});

test('kosmos#9944: what it could not read is said, never "nothing"', () => {
  const { api, els, TSK, TSK_DAY } = load();
  TSK.data = [];
  TSK_DAY.read = { ok: false };
  api.tskDayPaint([], []);
  let h = els['tsk-day-body'].innerHTML;
  assert.match(h, /We could not read what finished today\./);
  assert.doesNotMatch(h, /Nothing finished/);
  TSK_DAY.read = DAY([]);
  TSK.data = null; TSK.error = 'we could not read your tasks just now';
  api.tskDayPaint([], []);
  h = els['tsk-day-body'].innerHTML;
  assert.match(h, /We could not read what is waiting on you\./);
  assert.doesNotMatch(h, /Nothing is waiting/);
  TSK.data = []; TSK.error = null; TSK.rosterUnknown = true;
  api.tskDayPaint([], []);
  h = els['tsk-day-body'].innerHTML;
  assert.match(h, /could not read every agent/, 'the tile shows "?" here; the band must not say nothing waits');
  assert.doesNotMatch(h, /Nothing is waiting|Waiting on you \(0\)/);
});

test('kosmos#9944: hidden when off, before either read answers, on one project, and under a search or a window', () => {
  const { api, els, TSK, TSK_DAY } = load();
  TSK.data = [];
  const shown = () => { els['tsk-day'].hidden = true; api.tskDayPaint([], []); return !els['tsk-day'].hidden; };
  TSK_DAY.read = null; assert.equal(shown(), false, 'the route has not answered');
  TSK_DAY.read = { on: false }; assert.equal(shown(), false, 'off in Settings');
  TSK_DAY.read = DAY([]);
  assert.equal(shown(), true, 'CONTROL: shown on the all-projects view');
  TSK.proj = 'p1'; assert.equal(shown(), false, 'one project'); TSK.proj = null;
  TSK.q = 'x'; assert.equal(shown(), false, 'a search'); TSK.q = '';
  TSK.win = 7; assert.equal(shown(), false, 'a Created window'); TSK.win = 0;
  TSK.data = null; assert.equal(shown(), false, 'the tasks are still being read');
});

test('kosmos#9944: the tile\'s paint hands the band the same two arrays it counts, and the rows open through the panel', () => {
  const paint = grab('function tskPaint(');
  const handOff = paint.indexOf('tskDayPaint(scoped, asking)');
  const tileCount = paint.indexOf("g.k === 'decision' ? tskDecisionCount(scoped, asking)");
  assert.ok(handOff > 0 && tileCount > handOff, 'tskPaint must pass the tile\'s own scoped and asking to the band, and the tile must count through tskDecisionCount');
  assert.match(grab('function tskDayPaint('), /waitN = tskDecisionCount\(scoped, asking\)/, 'the band counts through the same function');
  assert.match(PAGE, /if \(\(b = el\('\[data-day-open\]'\)\)\) \{ tskOpenTask\(b\.dataset\.dayOpen\)/);
  assert.match(PAGE, /if \(\(b = el\('\[data-day-task\]'\)\)\) \{ tskOpenDayTask\(b\.dataset\.dayTask\)/);
  assert.match(PAGE, /if \(\(b = el\('\[data-day-agent\]'\)\)\) \{ openDetail\(b\.dataset\.dayAgent\)/);
  assert.match(PAGE, /TSK_FOCUS_KEYS = \['data-day-open', 'data-day-task', 'data-day-agent',/);
  assert.match(PAGE, /@media \(pointer: coarse\) \{ #panel-tasks \.tsk-day-open \{ min-height: 44px; \} \}/);
});
