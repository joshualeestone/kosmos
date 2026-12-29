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

function load({ narrow = false, fetch = null } = {}) {
  const els = { 'tsk-day': { hidden: true }, 'tsk-day-body': { innerHTML: '' } };
  const document = { getElementById: (id) => els[id] || null, activeElement: null };
  const window = { matchMedia: () => ({ matches: narrow }) };
  const TSK = { data: null, error: null, proj: null, q: '', win: 0, rosterUnknown: false, sel: new Set() };
  const TSK_DAY = { gen: 0, read: null, readAt: 0, goodAt: Date.now() };   // a test that sets read directly sets a fresh one
  const sorted = [];
  // eslint-disable-next-line no-new-func
  const api = new Function('document', 'window', 'TSK', 'TSK_DAY', 'fetch', 'tskSort',
    grab('function esc(') + '\n'
    + 'const tskKey = (t) => String(t.projectId) + "#" + Number(t.number);\n'
    + 'function tskAgentName(w) { return "Agent " + w; }\n'
    + 'function pjChainText(c) { return c.join(" / "); }\n'
    + 'function tskChainOf(a) { return [a.projectName]; }\n'
    + 'function tskHoldSuggestWords(t) { return t.onHoldSuggest ? " Suggested: " + t.onHoldSuggest + "." : ""; }\n'
    + grab('function tskDecisionRows(') + '\n' + grab('function tskDecisionCount(') + '\n'
    + 'const PJ_NEEDS_WHY = { held: ["Held until you are back."] };\nconst TSK_DAY_REREAD_MS = 600000;\n'
    + 'function tskFocusMark() { return null; }\nfunction tskFocusRestore() {}\n'
    + grab('function tskDayFresh(') + '\n' + grab('function tskDayShown(') + '\n' + grab('function tskDayMore(') + '\n' + grab('function tskDayRow(') + '\n'
    + grab('function tskDayWhy(') + '\n' + grab('function tskDayPaint(') + '\n' + grab('async function tskDayRead(') + '\n'
    + 'return { tskDayPaint, tskDecisionCount, tskDayRead };')(document, window, TSK, TSK_DAY, fetch,
    (list, mode) => { sorted.push(mode); return list.slice().reverse(); });   // stand-in: the list's sort, visibly applied
  return { api, els, TSK, TSK_DAY, sorted };
}

const task = (n, extra) => ({ projectId: 'p1', projectName: 'Spring', number: n, sentence: 'task ' + n, state: 'decision', ...extra });
const DAY = (finished, more) => ({ ok: true, on: true, finished, more: { finished: more || 0 } });
const fin = (n) => ({ project: 'p1', projectName: 'Spring', number: n, sentence: 'done ' + n });

test('kosmos#9944: Waiting on you is the tile\'s set: decision tasks plus questions no task carries', () => {
  const { api, els, TSK, TSK_DAY } = load();
  TSK.data = [];
  TSK_DAY.read = DAY([fin(1)]);
  const scoped = [task(4, { onHold: true, onHoldForPerson: true, onHoldBecause: 'needs your yes' }), task(5, { state: 'progress' }), task(6, { waitingOnPerson: true })];
  const asking = [{ who: 'cleo' }, { who: 'dee', held: true }];
  api.tskDayPaint(scoped, asking);
  const h = els['tsk-day-body'].innerHTML;
  assert.equal(els['tsk-day'].hidden, false);
  // The tile counts through tskDecisionCount (see the last test): here 2 + 1. The band must say the same number.
  const tile = api.tskDecisionCount(scoped, asking);
  assert.equal(tile, 4, 'CONTROL: the shared count itself');
  assert.match(h, new RegExp('Waiting on you \\(' + tile + '\\)'), h);
  assert.match(h, /data-day-agent="cleo"[^>]*>.*Agent cleo asks you something.*Waiting for your answer\./);
  assert.match(h, /data-day-agent="dee"[^>]*>.*Held until you are back\./, 'a held question says so, as the list row does');
  assert.match(h, /data-day-open="p1#4"/);
  assert.match(h, /On hold until you answer: needs your yes\./);
  assert.match(h, /data-day-open="p1#6"[\s\S]*?Waiting for your answer\./);
  assert.doesNotMatch(h, /p1#5/, 'CONTROL: a task in progress is not waiting on the person');
  // kosmos#11974: a missed-run wait asks nothing, so it says what happened, not "Waiting for your answer".
  api.tskDayPaint([task(7, { waitingOnPerson: true, repeatMissedRow: true, whoNames: ['ada-1'] }), task(8, { waitingOnPerson: true, repeatMissedDown: true, whoNames: ['ada-1'] })], []);
  const m = els['tsk-day-body'].innerHTML;
  assert.match(m, /data-day-open="p1#7"[\s\S]*?Its scheduled run did not happen\./);
  assert.match(m, /data-day-open="p1#8"[\s\S]*?Its scheduled run did not happen\./);
  assert.doesNotMatch(m, /Waiting for your answer/);
  api.tskDayPaint([task(9, { waitingOnPerson: true, repeatMissedRow: true, waitingOn: [{ who: 'ada-1', reason: 'question' }] })], []);
  assert.match(els['tsk-day-body'].innerHTML, /data-day-open="p1#9"[\s\S]*?Waiting for your answer\./, 'an agent question on the same task is not hidden');
  api.tskDayPaint([task(10, { waitingOnPerson: true, repeatMissedRow: true })], []);
  assert.match(els['tsk-day-body'].innerHTML, /data-day-open="p1#10"[\s\S]*?No scheduled run was reported\./, 'a task nobody is on claims only what Kosmos knows');
  api.tskDayPaint([task(11, { waitingOnPerson: true, repeatMissedRow: true, whoNames: ['ada-1'], repeatRunPost: { at: '2026-12-01T09:05:00Z' } })], []);
  assert.doesNotMatch(els['tsk-day-body'].innerHTML, /did not happen/, 'never beside the question whether a post was the run (#10696)');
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
    assert.match(h, new RegExp('data-day-more="decision" aria-label="and ' + (6 - cap) + ' more: show them all under Needs Your Decision">and ' + (6 - cap) + ' more</button>'), 'waiting, cap ' + cap + ': a button to the tile that lists them all');
    assert.match(h, new RegExp('<li class="tsk-day-more">and ' + (10 - cap) + ' more</li>'), 'finished, cap ' + cap);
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
  assert.match(PAGE, /TSK_FOCUS_KEYS = \['data-day-open', 'data-day-task', 'data-day-agent', 'data-day-more',/);
  assert.match(PAGE, /if \(\(b = el\('\[data-day-more\]'\)\)\) \{ TSK\.tile = b\.dataset\.dayMore; tskPaint\(\);/, '"and N more" always picks the tile, never toggles it off');
  assert.match(PAGE, /@media \(pointer: coarse\) \{ #panel-tasks \.tsk-day-open \{ min-height: 44px; \} \}/);
});

test('kosmos#9944: a failed read keeps the switch Off and a recent good answer, never an old one', async () => {
  let answer = { ok: true, json: async () => ({ ok: true, on: false }) };
  const fetch = async () => { if (answer instanceof Error) throw answer; return answer; };
  const { api, els, TSK, TSK_DAY } = load({ fetch });
  TSK.data = [];
  await api.tskDayRead();
  assert.deepEqual(TSK_DAY.read, { on: false });
  answer = new Error('offline');
  await api.tskDayRead();
  assert.deepEqual(TSK_DAY.read, { on: false }, 'a blip never shows the band the person turned off');
  assert.equal(els['tsk-day'].hidden, true);
  answer = { ok: true, json: async () => DAY([fin(1)]) };
  await api.tskDayRead();
  assert.equal(TSK_DAY.read.ok, true);
  answer = new Error('offline');
  await api.tskDayRead();
  assert.equal(TSK_DAY.read.ok, true, 'a recent good answer stays over one failed read');
  TSK_DAY.goodAt -= 3 * 600000;
  await api.tskDayRead();
  assert.deepEqual(TSK_DAY.read, { ok: false }, 'CONTROL: an old answer is not kept; the band says it could not read');
  assert.match(els['tsk-day-body'].innerHTML, /We could not read what finished today/);
  answer = { ok: true, json: async () => DAY([fin(2)]) };
  await api.tskDayRead();
  answer = { ok: true, json: async () => ({ ok: false, on: true }) };
  await api.tskDayRead();
  assert.equal(TSK_DAY.read.ok, true, 'the board saying it could not read its store is a blip too: the recent answer stays');
});

test('kosmos#9944: an open Tasks screen reads Finished again on a poll once the last read is old', () => {
  assert.match(PAGE, /try \{ tskRosterChanged\(\); \} catch[^\n]*\n    try \{ tskDayPoll\(\); \} catch/, 'the board poll calls it');
  let reads = 0;
  const panel = { hidden: false };
  // eslint-disable-next-line no-new-func
  const poll = new Function('document', 'TSK_DAY', 'tskDayRead', 'const TSK_DAY_REREAD_MS = 600000;\n' + grab('function tskDayPoll(') + '\nreturn tskDayPoll;')(
    { getElementById: () => panel }, { readAt: Date.now() }, () => { reads++; return Promise.resolve(); });
  poll();
  assert.equal(reads, 0, 'a fresh read is not repeated');
  // eslint-disable-next-line no-new-func
  const old = new Function('document', 'TSK_DAY', 'tskDayRead', 'const TSK_DAY_REREAD_MS = 600000;\n' + grab('function tskDayPoll(') + '\nreturn tskDayPoll;')(
    { getElementById: () => panel }, { readAt: Date.now() - 700000 }, () => { reads++; return Promise.resolve(); });
  old();
  assert.equal(reads, 1, 'CONTROL: an old one is read again');
  panel.hidden = true; old();
  assert.equal(reads, 1, 'not while Tasks is hidden');
  // Read on arrival (or the first load), not on the reload after Close them, which would move the list (render-tasks-view-3559).
  assert.match(PAGE, /async function tskLoad\(arrival\) \{\n(  \/\*[\s\S]*?\*\/\n)?(  if \(arrival\) \{ tskDayHoldEnd\(\);.*\n)?  if \(arrival \|\| !TSK_DAY\.readAt\) tskDayRead\(\)\.catch\(\(\) => \{\}\);/);
});

/* The Settings switch: the app icon switch's shape (web.waiting-badge-4025.test.js), run on the real functions. */
const pageLib = require('./test-support/page');
const YD_FNS = pageLib.liftAll(pageLib.scriptOf(PAGE), ['paintYourDay', 'readYourDay', 'saveYourDay']);
function switchHarness(fetchImpl) {
  const tog = { hidden: true, attrs: {}, getAttribute(k) { return this.attrs[k] === undefined ? null : this.attrs[k]; },
    hasAttribute(k) { return this.attrs[k] !== undefined; } };
  const note = { textContent: '', focus() { document.activeElement = note; } };
  const el = { 'yd-toggle': tog, 'yd-note': note };
  const document = { getElementById: (id) => el[id] || null, activeElement: null };
  const paintSwitch = (id, on) => {
    const t = el[id];
    if (on === null || on === undefined) { delete t.attrs['aria-checked']; t.hidden = true; return; }
    t.attrs['aria-checked'] = on === true ? 'true' : 'false'; t.hidden = false;
  };
  // eslint-disable-next-line no-new-func
  const switched = [];
  const api = new Function('document', 'fetch', 'paintSwitch', 'tskDaySwitched', 'let YD_EPOCH = 0; let YD_SAVING = false;\n' + YD_FNS
    + '\nreturn { paintYourDay, saveYourDay };')(document, fetchImpl, paintSwitch, (on) => switched.push(on));
  return { tog, note, document, api, switched };
}

test('kosmos#9944: the switch shows the stored position, and a failed read hides it and moves focus to the note', async () => {
  const h = switchHarness(async () => ({ ok: true, json: async () => ({ yourDay: false }) }));
  await h.api.paintYourDay();
  assert.equal(h.tog.hidden, false);
  assert.equal(h.tog.getAttribute('aria-checked'), 'false');
  for (const f of [async () => ({ ok: false, json: async () => ({}) }), async () => ({ ok: true, json: async () => ({ timezone: null }) }), async () => { throw new Error('offline'); }]) {
    const b = switchHarness(f);
    b.tog.hidden = false; b.tog.attrs['aria-checked'] = 'true'; b.document.activeElement = b.tog;
    await b.api.paintYourDay();
    assert.equal(b.tog.hidden, true);
    assert.equal(b.tog.getAttribute('aria-checked'), null, 'never a guessed position');
    assert.match(b.note.textContent, /could not read/);
    assert.equal(b.document.activeElement, b.note, 'focus does not fall to the page');
  }
});

test('kosmos#9944: a click before the setting is read writes nothing; a save paints what the board stored', async () => {
  const sent = [];
  const h = switchHarness(async (url, o) => {
    if (o && o.method === 'POST') { sent.push(JSON.parse(o.body)); return { ok: true, json: async () => ({ ok: true, yourDay: false }) }; }
    return { ok: true, json: async () => ({ yourDay: true }) };
  });
  await h.api.saveYourDay();
  assert.deepEqual(sent, [], 'not loaded: never write over a stored value');
  await h.api.paintYourDay();
  await h.api.saveYourDay();
  assert.deepEqual(sent, [{ yourDay: false }], 'CONTROL: once loaded, a click sends the other value');
  assert.equal(h.tog.getAttribute('aria-checked'), 'false');
  assert.deepEqual(h.switched, [false], 'the Tasks band is told the stored value');
});

test('kosmos#9944: a save whose answer is lost re-reads with the save still held, then says it did not come back', async () => {
  let reads = 0;
  let saving = null;
  const h = switchHarness(async (url, o) => {
    if (o && o.method === 'POST') throw new Error('lost');
    reads++;
    return { ok: true, json: async () => ({ yourDay: true }) };
  });
  await h.api.paintYourDay();
  const p = h.api.saveYourDay();
  saving = h.api.paintYourDay();   // a Settings repaint during the save must wait for it, not read on its own
  await Promise.all([p, saving]);
  assert.equal(reads, 2, 'the first paint and the save\'s own re-read; the repaint during the save did not read');
  assert.equal(h.tog.getAttribute('aria-checked'), 'true', 'what the board holds');
  assert.match(h.note.textContent, /could not save/);
  assert.deepEqual(h.switched, [true], 'the band is told what the board holds, read back after the lost answer');
});

test('kosmos#9944: switching off in Settings hides the band from the next paint and drops an answer already on its way', () => {
  // eslint-disable-next-line no-new-func
  const TSK_DAY = { gen: 3, read: { ok: true, on: true, finished: [] }, readAt: 123 };
  const sw = (t, on) => new Function('TSK_DAY', grab('function tskDaySwitched(') + '\ntskDaySwitched(' + on + ');')(t);
  sw(TSK_DAY, false);
  assert.deepEqual(TSK_DAY, { gen: 4, read: { on: false }, readAt: 0 });
  const on = { gen: 0, read: { on: false }, readAt: 9 };
  sw(on, true);
  assert.deepEqual(on, { gen: 1, read: null, readAt: 0 }, 'on: read again, hidden until it answers');
});

test('kosmos#9944: a good answer is never kept across midnight', async () => {
  let answer = { ok: true, json: async () => DAY([fin(1)]) };
  const { api, TSK, TSK_DAY } = load({ fetch: async () => { if (answer instanceof Error) throw answer; return answer; } });
  TSK.data = [];
  await api.tskDayRead();
  answer = new Error('offline');
  const d = new Date(); d.setDate(d.getDate() - 1); d.setHours(23, 59, 0, 0);
  TSK_DAY.goodAt = d.getTime();   // read yesterday at 23:59: within 20 minutes of a read just after midnight, but another day
  const realNow = Date.now;
  const midnight = new Date(); midnight.setHours(0, 1, 0, 0);
  Date.now = () => midnight.getTime();
  try { await api.tskDayRead(); } finally { Date.now = realNow; }
  assert.deepEqual(TSK_DAY.read, { ok: false }, 'yesterday\'s list is dropped, and the band says it could not read');
});

/* Focus through the real tskFocusMark / tskFocusRestore, on a stand-in DOM: enough of closest, querySelectorAll and
   getClientRects for the selectors those two functions use. */
function focusDom() {
  const doc = { activeElement: null };
  const mk = (tag, { id = '', cls = '', attrs = {} } = {}) => ({
    tagName: tag.toUpperCase(), id, cls: cls.split(' ').filter(Boolean), attrs: { ...attrs }, kids: [], parent: null,
    dataset: { key: attrs['data-key'] },
    hasAttribute(k) { return k in this.attrs; }, getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; },
    getClientRects() { return [1]; }, focus() { doc.activeElement = this; },
    add(...k) { for (const c of k) { c.parent = this; this.kids.push(c); } return this; },
    clear() { this.kids = []; return this; },
    matches(sel) {
      return sel.split(',').map((x) => x.trim()).some((one) => {
        const m = one.match(/^([a-z]*)((?:#[\w-]+)?)((?:\.[\w-]+)*)(?:\[([\w-]+)(?:="([^"]*)")?\])?$/);
        if (!m) throw new Error('stand-in DOM cannot read ' + one);
        if (m[1] && m[1].toUpperCase() !== this.tagName) return false;
        if (m[2] && m[2].slice(1) !== this.id) return false;
        for (const c of m[3].split('.').filter(Boolean)) if (!this.cls.includes(c)) return false;
        if (m[4] && !(m[4] in this.attrs)) return false;
        if (m[5] !== undefined && this.attrs[m[4]] !== m[5]) return false;
        return true;
      });
    },
    closest(sel) { for (let e = this; e; e = e.parent) if (e.matches && e.matches(sel)) return e; return null; },
    all() { return this.kids.flatMap((k) => [k, ...k.all()]); },
    querySelectorAll(sel) { const parts = sel.split(' '); return this.all().filter((e) => e.matches(parts[parts.length - 1])); },
    contains(x) { for (let e = x; e; e = e.parent) if (e === this) return true; return false; },
  });
  const panel = mk('section', { id: 'panel-tasks' });
  const day = mk('div', { id: 'tsk-day' });
  const tiles = mk('div', { id: 'tsk-tiles' });
  const groups = mk('div', { id: 'tsk-groups' });
  const projsel = mk('select', { id: 'tsk-projsel' });
  panel.add(projsel, day, tiles, groups);
  const byId = { 'panel-tasks': panel, 'tsk-day': day, 'tsk-tiles': tiles, 'tsk-groups': groups, 'tsk-projsel': projsel };
  doc.getElementById = (id) => byId[id] || null;
  doc.querySelector = (sel) => { const m = sel.match(/^#tsk-groups \.tsk-row\[data-key="([^"]*)"\]$/); return m ? groups.kids.find((r) => r.attrs['data-key'] === m[1]) || null : null; };
  const fns = grab('const TSK_FOCUS_KEYS') .split('\n')[0] + '\n' + grab('function tskFocusMark(') + '\n' + grab('function tskFocusRestore(');
  // eslint-disable-next-line no-new-func
  const api = new Function('document', 'CSS', fns + '\nreturn { tskFocusMark, tskFocusRestore };')(doc, { escape: (x) => x });
  const band = (...keys) => { day.clear(); for (const k of keys) day.add(mk('button', { cls: 'tsk-day-open', attrs: { 'data-day-open': k } })); return day.kids; };
  const row = (k) => { const r = mk('div', { cls: 'tsk-row', attrs: { 'data-key': k } }); r.add(mk('button', { cls: 'tl', attrs: { 'data-open-task': k } })); groups.add(r); return r.kids[0]; };
  return { doc, api, band, row, projsel };
}

test('kosmos#9944: a band row keeps focus across a repaint, and a row that went hands it to the band\'s first row', () => {
  const f = focusDom();
  let [a, b] = f.band('p1#4', 'p1#5');
  b.focus();
  let mark = f.api.tskFocusMark(f.doc.activeElement);
  [a, b] = f.band('p1#4', 'p1#5');
  f.api.tskFocusRestore(mark);
  assert.equal(f.doc.activeElement, b, 'CONTROL: the same row, rebuilt, has focus');
  mark = f.api.tskFocusMark(f.doc.activeElement);
  [a] = f.band('p1#4');
  f.api.tskFocusRestore(mark);
  assert.equal(f.doc.activeElement, a, 'its row went: the band\'s first row, not the project dropdown');
});

test('kosmos#9944: focus on a task in the list stays in the list when the band shows the same task', () => {
  const f = focusDom();
  f.band('p1#4');
  const title = f.row('p1#4');
  title.focus();
  const mark = f.api.tskFocusMark(f.doc.activeElement);
  f.band('p1#4');
  f.api.tskFocusRestore(mark);
  assert.equal(f.doc.activeElement, title, 'the list row, never the band row for the same task');
});

test('kosmos#9944: an answer from another day or over 20 minutes old is not shown while the next read is on its way', () => {
  const { api, els, TSK, TSK_DAY } = load();
  TSK.data = [];
  TSK_DAY.read = DAY([fin(1)]);
  api.tskDayPaint([], []);
  assert.equal(els['tsk-day'].hidden, false, 'CONTROL: a fresh answer shows');
  TSK_DAY.goodAt = Date.now() - 21 * 60000;
  api.tskDayPaint([], []);
  assert.equal(els['tsk-day'].hidden, true, 'over 20 minutes old');
  const d = new Date(); d.setDate(d.getDate() - 1);
  TSK_DAY.goodAt = d.getTime();
  api.tskDayPaint([], []);
  assert.equal(els['tsk-day'].hidden, true, 'yesterday');
});

test('kosmos#9944: waiting rows follow the list\'s sort, name the project by its path, and no empty list is drawn', () => {
  const { api, els, TSK, TSK_DAY, sorted } = load();
  TSK.data = []; TSK.sort = 'stale';
  TSK_DAY.read = DAY([fin(1)]);
  api.tskDayPaint([task(1), task(2)], []);
  assert.deepEqual(sorted, ['stale'], 'the band sorts by the list\'s own choice');
  const hb = els['tsk-day-body'].innerHTML;
  assert.ok(hb.indexOf('data-day-open="p1#2"') >= 0 && hb.indexOf('data-day-open="p1#2"') < hb.indexOf('data-day-open="p1#1"'), 'in that order');
  TSK.rosterUnknown = true;
  api.tskDayPaint([], []);
  assert.doesNotMatch(els['tsk-day-body'].innerHTML, /<ul><\/ul>/);
  assert.match(grab('function tskDayPaint('), /pjChainText\(tskChainOf\(t\)\)/, 'a subproject reads by its path, as the list row does');
});

test('kosmos#9944: a failure in the band never stops the Tasks paint', () => {
  assert.match(grab('function tskPaint('), /try \{ tskDayPaint\(scoped, asking\); \} catch \(err\) \{/);
  assert.match(grab('function tskDayPoll('), /crossed/, 'the poll re-reads once the day has changed');
});

test('kosmos#9944: a read that could not read is tried again after 30 seconds, a good one after 10 minutes', () => {
  // kosmos#11442: the poll runs on a clock pinned to <at>, so the test cannot fall across midnight. On the real clock, run
  // in the first 31 seconds after midnight, a read 31 seconds earlier was yesterday and the poll rightly re-read it.
  let reads = 0;
  const clock = (at) => class extends Date { constructor(...a) { if (a.length) super(...a); else super(at); } static now() { return at; } };
  const run = (read, age, at) => new Function('document', 'TSK_DAY', 'tskDayRead', 'Date', 'const TSK_DAY_REREAD_MS = 600000;\n' + grab('function tskDayPoll(') + '\ntskDayPoll();')(
    { getElementById: () => ({ hidden: false }) }, { read, readAt: at - age }, () => { reads++; return Promise.resolve(); }, clock(at));
  const noon = new Date(); noon.setHours(12, 0, 0, 0);
  run({ ok: false }, 31000, noon.getTime());
  assert.equal(reads, 1, 'a failed read, 31 seconds on');
  run({ ok: true, finished: [] }, 31000, noon.getTime());
  assert.equal(reads, 1, 'CONTROL: a good read is not repeated after 31 seconds');
  const justAfterMidnight = new Date(); justAfterMidnight.setHours(0, 0, 25, 0);
  run({ ok: true, finished: [] }, 31000, justAfterMidnight.getTime());
  assert.equal(reads, 2, 'a good read from before midnight is read again, 31 seconds on');
});

test('kosmos#9944: an answer that lands while rows are ticked is kept and shown by the next paint (render-tasks-view-3559)', async () => {
  const { api, els, TSK, TSK_DAY } = load({ fetch: async () => ({ ok: true, json: async () => DAY([fin(1)]) }) });
  TSK.data = []; TSK.sel = new Set(['p1#1']);
  await api.tskDayRead();
  assert.equal(els['tsk-day'].hidden, true, 'not painted mid-selection');
  assert.equal(TSK_DAY.read.ok, true, 'but kept');
  TSK.sel.clear();
  api.tskDayPaint([], []);   // the screen's next paint (Close them's reload, Clear, a filter)
  assert.equal(els['tsk-day'].hidden, false, 'the next paint shows it, with no second read');
  assert.match(els['tsk-day-body'].innerHTML, /done 1/);
  const { api: a2, els: e2, TSK: T2 } = load({ fetch: async () => ({ ok: true, json: async () => DAY([fin(1)]) }) });
  T2.data = [];
  await a2.tskDayRead();
  assert.equal(e2['tsk-day'].hidden, false, 'CONTROL: with nothing ticked the answer paints at once');
});
