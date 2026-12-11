'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#4347: after an update, a page the person is looking at reloads itself when nothing would be lost, instead of
 * showing "Reload to finish updating" every time. Nothing lost means: no words unsent or half typed, no file waiting or
 * going up, nothing sending (updateNothingToLose, unchanged), and in front of the person also nothing open over the
 * page (a dialog, a window, a menu, What's New), nothing read aloud, and no click, key or scroll for 2 minutes
 * (updateQuietInFront: 2 minutes of quiet, and more). Otherwise the line stays, as before. A hidden tab keeps its old rule (no quiet needed).
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const nodePath = require('node:path');

const PAGE = fs.readFileSync(nodePath.join(__dirname, 'web', 'index.html'), 'utf8');
const page = require('./test-support/page');
const SCRIPT = page.scriptOf(PAGE);
const SRC = page.liftAll(SCRIPT, ['threadAtBottom', 'updateNothingToLose', 'updateShowsOver', 'updateShowsLoss', 'updateShowsOnce', 'updateQuietInFront', 'updateSafeReload']);

const QUIET_MS = Number(/const UPDATE_QUIET_MS = (\d+) \* 60 \* 1000;/.exec(SCRIPT)[1]) * 60 * 1000;
assert.equal(QUIET_MS, 120000, 'the quiet time is 2 minutes');
const QUIET = Date.now() - 3 * 60 * 1000;   // last input 3 minutes ago

function run({ hidden = false, served = '0.2.76', already = null, hold = false, menu = false, modal = false, open = [],
  drafts = {}, typed = [], attached = null, uploading = 0, sending = false, omit = [], lastActivity = QUIET,
  visible = [], busy = null, active = null, threads = {} } = {}) {
  const store = { 'kosmos-auto-reloaded': already };
  let reloaded = 0;
  const el = (on) => ({ getClientRects: () => (on ? [{}] : []) });
  const doc = {
    hidden,
    activeElement: active,
    querySelectorAll: (sel) => {
      if (sel.includes('[aria-modal="true"]')) {
        assert.match(sel, /\[role="dialog"\]/);
        return open.map(el);
      }
      if (sel === '.thread, .dmthread, .asp-th') return Object.values(threads);
      return visible.includes(sel) ? [el(true), el(false)] : [el(false)];
    },
  };
  const ss = { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; } };
  const win = { kosmosLastActivity: lastActivity, location: { reload: () => { reloaded += 1; } } };
  const helpers = { restartHold: () => hold, tipMenuOpen: () => menu, tipModalOpen: () => modal };
  for (const k of omit) helpers[k] = undefined;
  const flights = { RLINE: null, PLUS_ADMINKEY: null, PLUS_ORG: null, PB: null, PBP: null, PBF: null, TSK: null, WORK_ORG: null };
  if (busy) flights[busy] = { busy: true };
  const names = Object.keys(flights);
  const got = new Function('document', 'sessionStorage', 'window', 'restartHold', 'tipMenuOpen', 'tipModalOpen',
    'TALK_SENDING', 'TALK_DRAFTS', 'UPDATE_TYPED', 'ATTACH_PENDING', 'ATTACH_UPLOADING', 'UPDATE_QUIET_MS', 'THREAD_BOTTOM_SLACK', ...names,
    SRC + '\nreturn updateSafeReload(' + JSON.stringify(served) + ');')(
    doc, ss, win, helpers.restartHold, helpers.tipMenuOpen, helpers.tipModalOpen,
    sending, drafts, new Set(typed.map((v) => ({ value: v, isConnected: true }))),
    attached || { room: {}, agent: {} }, uploading, QUIET_MS, Number(/const THREAD_BOTTOM_SLACK = (\d+);/.exec(SCRIPT)[1]), ...names.map((n) => flights[n]));
  return { got, reloaded, store };
}

test('#4347: a page in front of the person, quiet and with nothing open or unsent, reloads itself once per version', () => {
  const r = run();
  assert.equal(r.got, true);
  assert.equal(r.reloaded, 1);
  assert.equal(r.store['kosmos-auto-reloaded'], '0.2.76');
  assert.equal(run({ already: '0.2.76' }).reloaded, 0, 'a board that keeps serving an old page would make a reload loop');
  assert.equal(run({ already: '0.2.75' }).reloaded, 1, 'CONTROL: a newer version reloads again');
});

test('#4347: in front of the person, the line stays while anything would be lost or anything is open', () => {
  assert.equal(run({ hold: true }).reloaded, 0, 'reloaded within 30 s of a click, under What\'s New, or while reading aloud');
  assert.equal(run({ menu: true }).reloaded, 0, 'reloaded under an open menu');
  assert.equal(run({ modal: true }).reloaded, 0, 'reloaded under an open window or first-run screen');
  assert.equal(run({ open: [true] }).reloaded, 0, 'reloaded under an open dialog');
  assert.equal(run({ open: [false, false] }).reloaded, 1, 'CONTROL: a hidden dialog box on the page is not an open one');
  assert.equal(run({ drafts: { april: 'half a thought' } }).reloaded, 0, 'lost a draft');
  assert.equal(run({ typed: ['a task comment, half typed'] }).reloaded, 0, 'lost words typed into a field');
  assert.equal(run({ attached: { room: { p1: [{ name: 'a.png' }] }, agent: {} } }).reloaded, 0, 'lost a file waiting to be sent');
  assert.equal(run({ uploading: 1 }).reloaded, 0, 'cut off a file going up');
  assert.equal(run({ sending: true }).reloaded, 0, 'reloaded mid-send');
  assert.equal(run({ drafts: { april: '   ' }, typed: [''] }).reloaded, 1, 'CONTROL: blank words are not words');
});

test('#4347: a missing quiet helper never lets the page in front reload', () => {
  for (const k of ['restartHold', 'tipMenuOpen', 'tipModalOpen']) {
    assert.equal(run({ omit: [k] }).reloaded, 0, 'reloaded in front of the person without ' + k);
  }
  assert.equal(run({ omit: ['restartHold'], hidden: true }).reloaded, 1, 'CONTROL: a hidden tab needs no quiet, as before');
});

test('#4347: a hidden tab keeps its old rule: open boxes and recent clicks do not hold it, unsent words do', () => {
  assert.equal(run({ hidden: true, hold: true, open: [true] }).reloaded, 1);
  assert.equal(run({ hidden: true, drafts: { april: 'words' } }).reloaded, 0);
});

test('#4347: the stale chip still asks for the reload on every paint, and keeps its line and button', () => {
  const i = SCRIPT.indexOf("if (!UPDATING_NOW && pageIsStale(SERVED_VERSION)) {");
  assert.ok(i > 0);
  const block = SCRIPT.slice(i, i + 700);
  assert.match(block.slice(0, 120), /updateSafeReload\(SERVED_VERSION\);/);
  assert.match(block, /Reload to finish updating/);
  assert.match(block, /id="ut-reload"/);
});

test('#4347 review 1: one-time things on the page hold the reload: Settings, a sign-in code, an Undo, anything running', () => {
  assert.equal(run({ visible: ['#panel-settings'] }).reloaded, 0, 'reloaded Settings, where a recovery code is shown once');
  assert.equal(run({ visible: ['.devcode'] }).reloaded, 0, 'reloaded under a sign-in code being typed elsewhere');
  assert.equal(run({ visible: ['button[aria-label^="Undo"]'] }).reloaded, 0, 'took away an Undo');
  for (const b of ['RLINE', 'PLUS_ADMINKEY', 'PLUS_ORG', 'PB', 'PBP', 'PBF', 'TSK', 'WORK_ORG']) {
    assert.equal(run({ busy: b }).reloaded, 0, 'cut off ' + b + ' while it was running');
  }
  assert.equal(run({ visible: ['#something-else'] }).reloaded, 1, 'CONTROL: other things on the page do not hold it');
});

test('#4347 review 1: 2 minutes of quiet, a focused text box, or a thread scrolled up hold the reload', () => {
  assert.equal(run({ lastActivity: Date.now() - 60 * 1000 }).reloaded, 0, 'reloaded a minute after a click');
  assert.equal(run({ lastActivity: 0 }).reloaded, 1, 'CONTROL: never touched since load');
  assert.equal(run({ active: { tagName: 'TEXTAREA' } }).reloaded, 0, 'reloaded with the cursor in a box');
  assert.equal(run({ active: { tagName: 'INPUT', type: 'text' } }).reloaded, 0, 'reloaded with the cursor in a field');
  assert.equal(run({ active: { tagName: 'DIV', isContentEditable: true } }).reloaded, 0, 'reloaded with the cursor in an editable');
  assert.equal(run({ active: { tagName: 'INPUT', type: 'checkbox' } }).reloaded, 1, 'CONTROL: a focused checkbox holds nothing');
  for (const id of ['dm', 'room', 'guide']) {
    const up = { clientHeight: 500, scrollHeight: 3000, scrollTop: 1000 };
    assert.equal(run({ threads: { [id]: up } }).reloaded, 0, 'lost the reader\'s place in ' + id);
  }
  assert.equal(run({ threads: { dm: { clientHeight: 500, scrollHeight: 3000, scrollTop: 2494 } } }).reloaded, 0,
    'lost the place of a reader 6 px up');
  assert.equal(run({ threads: { dm: { clientHeight: 500, scrollHeight: 3000, scrollTop: 2497 } } }).reloaded, 1,
    'CONTROL: 3 px off the newest message is at it (the page\'s own 4 px slack)');
  assert.equal(run({ threads: { 'd-dmthread': { clientHeight: 500, scrollHeight: 3000, scrollTop: 2500 } } }).reloaded, 1,
    'CONTROL: a thread at its newest message holds nothing');
  assert.equal(run({ threads: { 'd-dmthread': { clientHeight: 0, scrollHeight: 3000, scrollTop: 0 } } }).reloaded, 1,
    'CONTROL: a hidden thread holds nothing');
});

test('#4347 review 1: every element the holds name exists in the page, so no hold is a name that matches nothing', () => {
  assert.ok(PAGE.includes('id="panel-settings"'), 'panel-settings is not in the page');
  /* Review 2: each thread class the scroll hold reads must be a real scroller (overflow-y: auto in its own rule), and
     drawn somewhere, or the hold reads an element that never scrolls. */
  for (const c of ['thread', 'dmthread', 'asp-th']) {
    assert.match(PAGE, new RegExp('\\n\\.' + c.replace('-', '\\-') + ' \\{[^}]*overflow-y: auto'), '.' + c + ' does not scroll');
    assert.match(PAGE, new RegExp('class=[\\\\]?["\']' + c + '[ "\'\\\\]'), '.' + c + ' is never drawn');
  }
  assert.match(PAGE, /class="devcode[ "]/, 'no sign-in code box is drawn with class devcode');
  assert.match(PAGE, /aria-label="Undo /, 'no Undo button carries an aria-label starting "Undo"');
  for (const v of ['RLINE', 'PLUS_ADMINKEY', 'PLUS_ORG', 'PB', 'PBP', 'PBF', 'TSK', 'WORK_ORG']) {
    assert.match(SCRIPT, new RegExp('\\b' + v + '\\.busy = true'), v + '.busy is never set');
  }
});
