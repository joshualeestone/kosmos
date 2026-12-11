'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#4347: after an update, a page the person is looking at reloads itself when nothing would be lost, instead of
 * showing "Reload to finish updating" every time. Nothing lost means: no words unsent or half typed, no file waiting or
 * going up, nothing sending (updateNothingToLose, unchanged), and in front of the person also nothing open over the
 * page (a dialog, a window, a menu, What's New), nothing read aloud, and no click, key or scroll for 30 s
 * (updateQuietInFront). Otherwise the line stays, as before. A hidden tab keeps its old rule (no quiet needed).
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const nodePath = require('node:path');

const PAGE = fs.readFileSync(nodePath.join(__dirname, 'web', 'index.html'), 'utf8');
const page = require('./test-support/page');
const SCRIPT = page.scriptOf(PAGE);
const SRC = page.liftAll(SCRIPT, ['updateNothingToLose', 'updateQuietInFront', 'updateSafeReload']);

function run({ hidden = false, served = '0.2.76', already = null, hold = false, menu = false, modal = false, open = [],
  drafts = {}, typed = [], attached = null, uploading = 0, sending = false, omit = [] } = {}) {
  const store = { 'kosmos-auto-reloaded': already };
  let reloaded = 0;
  const doc = {
    hidden,
    querySelectorAll: (sel) => {
      assert.match(sel, /\[aria-modal="true"\]/);
      assert.match(sel, /\[role="dialog"\]/);
      return open.map((shown) => ({ getClientRects: () => (shown ? [{}] : []) }));
    },
  };
  const ss = { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; } };
  const win = { location: { reload: () => { reloaded += 1; } } };
  const helpers = {
    restartHold: () => hold,
    tipMenuOpen: () => menu,
    tipModalOpen: () => modal,
  };
  for (const k of omit) helpers[k] = undefined;
  const got = new Function('document', 'sessionStorage', 'window', 'restartHold', 'tipMenuOpen', 'tipModalOpen',
    'TALK_SENDING', 'TALK_DRAFTS', 'UPDATE_TYPED', 'ATTACH_PENDING', 'ATTACH_UPLOADING',
    SRC + '\nreturn updateSafeReload(' + JSON.stringify(served) + ');')(
    doc, ss, win, helpers.restartHold, helpers.tipMenuOpen, helpers.tipModalOpen,
    sending, drafts, new Set(typed.map((v) => ({ value: v, isConnected: true }))),
    attached || { room: {}, agent: {} }, uploading);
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
  for (const k of ['restartHold', 'tipModalOpen']) {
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
