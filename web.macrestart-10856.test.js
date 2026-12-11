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
    + page.liftAll(SCRIPT, ['threadAtBottom', 'updateShowsOver', 'updateShowsLoss', 'updateShowsOnce', 'restartHold', 'restartHoldWhy'])
    + '\n' + PUBS.join('\n'))(
    win, doc, () => nothingToLose, () => menu, () => modal, SLACK, ...names.map((n) => flights[n]));
  return { safe: win.kosmosSafeToRestart(), why: win.kosmosRestartHoldWhy() };
}

test('#10856: nothing on screen and nothing to lose: the window may restart', () => {
  assert.equal(ask().safe, true);
  assert.equal(ask({ nothingToLose: false }).safe, false, 'CONTROL: words to lose still say false, as before');
});

test('#10856: the window holds its restart only while a restart would cut something off', () => {
  assert.equal(ask({ visible: ['#pb-code'] }).safe, 'hold', 'restarted under the one-time recovery code');
  assert.equal(ask({ visible: ['.devcode'] }).safe, 'hold', 'restarted under a sign-in code');
  for (const b of ['RLINE', 'PLUS_ADMINKEY', 'PLUS_ORG', 'PB', 'PBP', 'PBF', 'TSK', 'WORK_ORG']) {
    assert.equal(ask({ busy: b }).safe, 'hold', 'cut off ' + b + ' while it was running');
  }
});

test('#10856 review 1: what sits on an idle board all day does NOT hold the window (it waits two hours on a hold)', () => {
  assert.equal(ask({ visible: ['#panel-settings'] }).safe, true, 'Settings left open kept the Mac off its update');
  assert.equal(ask({ visible: ['button[aria-label^="Undo"]'] }).safe, true, 'a built task\'s Undo kept the Mac off its update');
  assert.equal(ask({ active: { tagName: 'TEXTAREA' } }).safe, true, 'a focused empty box kept the Mac off its update');
  assert.equal(ask({ threads: { dm: { clientHeight: 500, scrollHeight: 3000, scrollTop: 1000 } } }).safe, true,
    'a thread left scrolled up kept the Mac off its update');
  assert.equal(ask({ open: [true] }).safe, true, 'a dialog is updateNothingToLose\'s (stubbed true here), as before');
  assert.equal(ask({ menu: true }).safe, true, 'a menu is not a loss');
  assert.equal(ask({ active: { tagName: 'TEXTAREA' }, nothingToLose: false }).safe, false,
    'CONTROL: words in a focused box still say false (the window asks after ten minutes), as before');
});

test('#10856: What\'s New is "all that holds it" only when nothing under it would be taken away', () => {
  assert.equal(ask({ whatsNewOpen: true }).why, 'whatsnew', 
    'CONTROL: with nothing to lose (stubbed true here; on a real page What\'s New itself makes it false, see the #9901 comment), What\'s New alone answers whatsnew');
  assert.equal(ask({ whatsNewOpen: true, visible: ['#pb-code'] }).why, 'other', 'the recovery code under What\'s New was treated as nothing');
  assert.equal(ask({ whatsNewOpen: true, busy: 'PB' }).why, 'other', 'a backup turning on under What\'s New was treated as nothing');
});

test('#10856: a page-shows check that throws tells the window it cannot tell, never "would lose"', () => {
  const pub = PUBS.find((p) => p.includes('kosmosSafeToRestart'));
  const win = {};
  new Function('window', 'updateNothingToLose', 'restartHold', 'updateShowsLoss', pub)(
    win, () => true, () => false, () => { throw new Error('boom'); });
  assert.equal(win.kosmosSafeToRestart(), 'unknown');
});

/* Angel's ask (m14108): the REAL functions with What's New in the page, nothing stubbed. A tiny selector matcher for
   exactly the selector shapes these functions use; any other shape throws, so a new selector fails here loudly. */
function fakePage(nodes) {
  const all = [];
  const add = (n, parent) => {
    const el = { tag: n.tag || 'div', id: n.id || '', cls: n.cls || [], attrs: n.attrs || {}, hidden: !!n.hidden, parent };
    el.getClientRects = () => { for (let e = el; e; e = e.parent) if (e.hidden) return []; return [{}]; };
    el.closest = (sel) => { for (let e = el; e; e = e.parent) if (one(e, sel)) return e; return null; };
    all.push(el);
    for (const c of n.kids || []) add(c, el);
  };
  function one(el, sel) {
    let rest = sel.trim();
    const tag = /^[a-z]+/.exec(rest);
    if (tag) { if (el.tag !== tag[0]) return false; rest = rest.slice(tag[0].length); }
    while (rest) {
      let m;
      if ((m = /^\.([\w-]+)/.exec(rest))) { if (!el.cls.includes(m[1])) return false; }
      else if ((m = /^#([\w-]+)/.exec(rest))) { if (el.id !== m[1]) return false; }
      else if ((m = /^\[([\w-]+)(\^?=)"([^"]*)"\]/.exec(rest))) {
        const v = m[1] === 'hidden' ? (el.hidden ? '' : null) : el.attrs[m[1]];
        if (v == null || (m[2] === '=' ? v !== m[3] : !String(v).startsWith(m[3]))) return false;
      } else if ((m = /^\[([\w-]+)\]/.exec(rest))) {
        if (m[1] === 'hidden' ? !el.hidden : !(m[1] in el.attrs)) return false;
      } else if ((m = /^:not\(([^()]*)\)/.exec(rest))) { if (one(el, m[1])) return false; }
      else throw new Error('fake page does not know the selector part: ' + rest);
      rest = rest.slice(m[0].length);
    }
    return true;
  }
  const list = (sel) => all.filter((el) => sel.split(',').some((s) => one(el, s)));
  for (const n of nodes) add(n, null);
  return {
    activeElement: null,
    querySelectorAll: list,
    querySelector: (sel) => list(sel)[0] || null,
    getElementById: (id) => all.find((el) => el.id === id) || null,
  };
}
const WHATSNEW = { id: 'whatsnew', cls: ['rm-back'], kids: [{ cls: ['wn-box'], attrs: { role: 'dialog', 'aria-modal': 'true' } }] };

function real(nodes, typed = []) {
  const doc = fakePage(nodes);
  const win = { kosmosLastActivity: 0, kosmosWhatsNewPending: false };
  const out = new Function('window', 'document', 'UPDATE_TYPED', 'THREAD_BOTTOM_SLACK',
    page.liftConst(SCRIPT, 'RESTART_QUIET_MS') + '\n' + page.liftConst(SCRIPT, 'RESTART_WN_HOLD_MS') + '\n'
    + page.liftAll(SCRIPT, ['tipMenuOpen', 'tipModalOpen', 'threadAtBottom', 'updateNothingToLose', 'updateShowsOver', 'updateShowsLoss',
      'updateShowsOnce', 'restartHold', 'restartHoldWhy'])
    + '\n' + PUBS.join('\n') + '\nreturn { lose: !updateNothingToLose() };')(win, doc,
    new Set(typed.map((v) => ({ value: v, isConnected: true }))), SLACK);
  return { safe: win.kosmosSafeToRestart(), why: win.kosmosRestartHoldWhy(), lose: out.lose };
}

test('#10856 (#9901, Angel m14108): with the real functions, What\'s New alone hands the restart over', () => {
  const r = real([WHATSNEW]);
  assert.equal(r.why, 'whatsnew', 'What\'s New still holds its own hand-over');
  assert.equal(r.safe, 'hold');
  assert.equal(r.lose, true, 'CONTROL: the plain check (the hidden-tab reload) still counts What\'s New as open, as before');
  assert.equal(real([]).why, 'other', 'CONTROL: no What\'s New, no hand-over');
});

test('#10856 (#9901): a second window open beside What\'s New keeps the restart held', () => {
  assert.equal(real([WHATSNEW, { id: 'del-modal', cls: ['rm-back'] }]).why, 'other', 'a second cover was left out with What\'s New');
  assert.equal(real([WHATSNEW, { attrs: { role: 'dialog' } }]).why, 'other', 'a dialog beside What\'s New was left out');
  assert.equal(real([WHATSNEW, { id: 'del-modal', cls: ['rm-back'], hidden: true }]).why, 'whatsnew', 'CONTROL: a closed cover holds nothing');
  assert.equal(real([WHATSNEW, { id: 'pb-code' }]).why, 'other', 'the recovery code under What\'s New was left out');
  assert.equal(real([WHATSNEW, { attrs: { 'aria-haspopup': 'menu', 'aria-expanded': 'true' } }]).why, 'other', 'a menu open beside What\'s New was left out');
  assert.equal(real([WHATSNEW, { id: 'panel-settings' }]).why, 'whatsnew', 'CONTROL: Settings left open under What\'s New holds nothing');
});

test('#10856 review 2: an expired sign-in code does not hold the window; a live one does', () => {
  const code = (expired) => ({ id: 'meta-code', attrs: expired ? { 'data-expired': '' } : {}, kids: [{ cls: ['devcode'] }] });
  assert.equal(real([code(false)]).safe, 'hold', 'restarted under a live sign-in code');
  assert.equal(real([code(true)]).safe, true, 'an expired code kept the Mac off its update');
  assert.equal(real([WHATSNEW, code(true)]).why, 'whatsnew', 'an expired code under What\'s New held the hand-over');
  assert.equal(real([WHATSNEW, code(false)]).why, 'other', 'CONTROL: a live code under What\'s New holds it');
  assert.match(SCRIPT, /if \(st\.state === 'expired'\) c\.setAttribute\('data-expired', ''\); else c\.removeAttribute\('data-expired'\);/,
    'the Meta sign-in no longer marks its expired code');
});

test('#10856 review 2: words typed under What\'s New keep the restart held (real functions)', () => {
  assert.equal(real([WHATSNEW], ['half a thought']).why, 'other', 'typed words under What\'s New were handed over');
  assert.equal(real([WHATSNEW], ['  ']).why, 'whatsnew', 'CONTROL: a blank box is not words');
});

test('#10856 review 2: each other cover in tipModalOpen still holds beside What\'s New', () => {
  for (const n of [{ cls: ['upd-back'] }, { cls: ['restart-back'] }, { tag: 'dialog', attrs: { open: '' } },
    { cls: ['fr-back'] }, { cls: ['frc-back'] }, { id: 'pnav' }]) {
    assert.equal(real([WHATSNEW, n]).why, 'other', JSON.stringify(n) + ' beside What\'s New was left out');
  }
});
