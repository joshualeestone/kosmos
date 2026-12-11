'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#10856: the Mac window restarts itself after an update once the page says it is safe
 * (window.kosmosSafeToRestart). It now also says 'hold' while the page shows something the restart would take away
 * (Settings with its one-time recovery code, a sign-in code, an Undo, an action running, a focused box, a thread
 * scrolled up) or anything open over it: the same holds as the page's own reload (#4347). And What's New counts as
 * "all that holds it" (restartHoldWhy 'whatsnew', so an unattended Mac still updates, #9901) only when nothing under
 * it would be taken away.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const nodePath = require('node:path');

const PAGE = fs.readFileSync(nodePath.join(__dirname, 'web', 'index.html'), 'utf8');
const page = require('./test-support/page');
const SCRIPT = page.scriptOf(PAGE);
const PUBS = SCRIPT.match(/^if \(typeof window !== 'undefined'\) window\.kosmos(SafeToRestart|RestartHoldWhy) = \(\) => \{\n[\s\S]*?\n\};$/mg) || [];
const SLACK = Number(/const THREAD_BOTTOM_SLACK = (\d+);/.exec(SCRIPT)[1]);

function ask({ visible = [], open = [], busy = null, active = null, threads = {}, menu = false, modal = false,
  whatsNewOpen = false, nothingToLose = true } = {}) {
  assert.equal(PUBS.length, 2, 'the page no longer publishes both kosmosSafeToRestart and kosmosRestartHoldWhy');
  const el = (on) => ({ getClientRects: () => (on ? [{}] : []) });
  const doc = {
    activeElement: active,
    getElementById: (id) => (id === 'whatsnew' && whatsNewOpen ? {} : null),
    querySelectorAll: (sel) => {
      if (sel.includes('[aria-modal="true"]')) return open.map(el);
      if (sel === '.thread, .dmthread, .asp-th') return Object.values(threads);
      return visible.includes(sel) ? [el(true)] : [el(false)];
    },
  };
  const win = { kosmosLastActivity: 0, kosmosWhatsNewPending: false };
  const flights = { RLINE: null, PLUS_ADMINKEY: null, PLUS_ORG: null, PB: null, PBP: null, PBF: null, TSK: null, WORK_ORG: null };
  if (busy) flights[busy] = { busy: true };
  const names = Object.keys(flights);
  new Function('window', 'document', 'updateNothingToLose', 'tipMenuOpen', 'tipModalOpen', 'THREAD_BOTTOM_SLACK', ...names,
    page.liftConst(SCRIPT, 'RESTART_QUIET_MS') + '\n' + page.liftConst(SCRIPT, 'RESTART_WN_HOLD_MS') + '\n'
    + page.liftAll(SCRIPT, ['threadAtBottom', 'updateShowsOver', 'updateShowsOnce', 'restartHold', 'restartHoldWhy'])
    + '\n' + PUBS.join('\n'))(
    win, doc, () => nothingToLose, () => menu, () => modal, SLACK, ...names.map((n) => flights[n]));
  return { safe: win.kosmosSafeToRestart(), why: win.kosmosRestartHoldWhy() };
}

test('#10856: nothing on screen and nothing to lose: the window may restart', () => {
  assert.equal(ask().safe, true);
  assert.equal(ask({ nothingToLose: false }).safe, false, 'CONTROL: words to lose still say false, as before');
});

test('#10856: the window holds its restart while the page shows something the restart would take away', () => {
  assert.equal(ask({ visible: ['#panel-settings'] }).safe, 'hold', 'restarted under Settings and its one-time recovery code');
  assert.equal(ask({ visible: ['.devcode'] }).safe, 'hold', 'restarted under a sign-in code');
  assert.equal(ask({ visible: ['button[aria-label^="Undo"]'] }).safe, 'hold', 'took away an Undo');
  for (const b of ['RLINE', 'PLUS_ADMINKEY', 'PLUS_ORG', 'PB', 'PBP', 'PBF', 'TSK', 'WORK_ORG']) {
    assert.equal(ask({ busy: b }).safe, 'hold', 'cut off ' + b + ' while it was running');
  }
  assert.equal(ask({ active: { tagName: 'TEXTAREA' } }).safe, 'hold', 'restarted with the cursor in a box');
  assert.equal(ask({ threads: { dm: { clientHeight: 500, scrollHeight: 3000, scrollTop: 1000 } } }).safe, 'hold',
    'lost the reader\'s place');
  assert.equal(ask({ threads: { dm: { clientHeight: 500, scrollHeight: 3000, scrollTop: 2500 } } }).safe, true,
    'CONTROL: a thread at its newest message holds nothing');
  assert.equal(ask({ visible: ['#something-else'] }).safe, true, 'CONTROL: other things on the page hold nothing');
});

test('#10856: anything open over the page holds the restart', () => {
  assert.equal(ask({ open: [true] }).safe, 'hold', 'restarted under an open dialog');
  assert.equal(ask({ menu: true }).safe, 'hold', 'restarted under an open menu');
  assert.equal(ask({ modal: true }).safe, 'hold', 'restarted under a cover');
  assert.equal(ask({ open: [false] }).safe, true, 'CONTROL: a hidden dialog box holds nothing');
});

test('#10856: What\'s New is "all that holds it" only when nothing under it would be taken away', () => {
  assert.equal(ask({ whatsNewOpen: true }).why, 'whatsnew', 
    'CONTROL: with nothing to lose (stubbed true here; on a real page What\'s New itself makes it false, see the #9901 comment), What\'s New alone answers whatsnew');
  assert.equal(ask({ whatsNewOpen: true, visible: ['#panel-settings'] }).why, 'other', 'Settings under What\'s New was treated as nothing');
  assert.equal(ask({ whatsNewOpen: true, busy: 'PB' }).why, 'other', 'a backup turning on under What\'s New was treated as nothing');
});

test('#10856: a page-shows check that throws tells the window it cannot tell, never "would lose"', () => {
  const pub = PUBS.find((p) => p.includes('kosmosSafeToRestart'));
  const win = {};
  new Function('window', 'updateNothingToLose', 'restartHold', 'updateShowsOver', 'updateShowsOnce', pub)(
    win, () => true, () => false, () => false, () => { throw new Error('boom'); });
  assert.equal(win.kosmosSafeToRestart(), 'unknown');
});
