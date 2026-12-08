'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * Gap G1 (guest walk 12-08, Splinter's item 2): a board that only JOINED a project from outside was offered "Invite
 * someone outside" in the Members "+" menu and refused only after filling it in (the board answers 409 not-owner; a
 * project shared only with the account's own computers answers 409 self-shared). With a known members answer saying
 * either, the "+" now opens the agent picker directly, as a board without federation does. Anything that is not a
 * known answer for THIS project (no answer yet, a failed load, a board without the members route, another project's
 * answer, the owner) keeps the menu.
 *
 * The page's own script, evaluated whole with a DOM stub, as web.noticelines-7189.test.js does.
 *
 *   node --test web.guest-no-outside-invite.test.js
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const nodePath = require('node:path');

const PAGE = fs.readFileSync(nodePath.join(__dirname, 'web', 'index.html'), 'utf8');

// ids: elements that RECORD what the page does to them (attributes, hidden); every other element is an inert stub.
function pageFns(ids = []) {
  // The single bare <script> is the app; non-greedy, so it stops at its own </script> (web.post-receipt.test.js).
  const src = PAGE.match(/<script>([\s\S]*?)<\/script>/);
  assert.ok(src, 'the page has no script block');
  const GEOMETRY = { scrollTop: 0, scrollHeight: 0, clientHeight: 0, offsetHeight: 0 };
  const el = () => new Proxy(function () {}, {
    get: (t, k) => (k === 'textContent' || k === 'value' || k === 'innerHTML' ? '' : (k in GEOMETRY ? GEOMETRY[k] : el())),
    set: () => true,
    apply: () => el(),
  });
  // The federation gate reads "show" (fedShow), so only the members answer decides.
  const root = new Proxy(function () {}, {
    get: (t, k) => (k === 'getAttribute' ? (n) => (n === 'data-fed-ui' ? 'show' : null)
      : (k === 'clientHeight' ? 800 : (k === 'clientWidth' ? 1280 : el()))),
    set: () => true,
  });
  const rec = {};
  for (const id of ids) {
    const attrs = {};
    const own = { id, hidden: true, attrs,
      setAttribute: (k, v) => { attrs[k] = String(v); }, removeAttribute: (k) => { delete attrs[k]; },
      getAttribute: (k) => (k in attrs ? attrs[k] : null), getClientRects: () => [1], contains: () => false, focus: () => {}, hasAttribute: (k) => k in attrs,
      closest: () => null, getBoundingClientRect: () => ({ top: 100, bottom: 130, left: 900, right: 930, width: 30, height: 30 }) };
    rec[id] = new Proxy(own, { get: (t, k) => (k in t ? t[k] : el()), set: (t, k, v) => { t[k] = v; return true; } });
  }
  const document = {
    getElementById: (id) => rec[id] || el(), querySelector: () => el(), querySelectorAll: () => [],
    addEventListener: () => {}, createElement: () => el(),
    // The tab layout (no "consolidated" class): there the rail repaint does not run the sync, so an arm about
    // fedMembersLoad's own call is not passed by paintAgentList doing it instead.
    documentElement: root, body: new Proxy(function () {}, { get: (t, k) => (k === 'classList'
      ? { contains: () => false, add() {}, remove() {}, toggle() {} } : el()), set: () => true }),
    readyState: 'complete',
  };
  const window = {
    addEventListener: () => {}, matchMedia: () => ({ matches: false, addEventListener: () => {} }),
    location: { hash: '', pathname: '/' },
    localStorage: { getItem: () => null, setItem: () => {} },
  };
  let fetchImpl = () => new Promise(() => {});
  // eslint-disable-next-line no-new-func
  const fns = new Function(
    'document', 'window', 'navigator', 'fetch', 'setInterval', 'setTimeout',
    'clearInterval', 'EventSource', 'location', 'localStorage',
    src[1] + '\nreturn { pjAddPlus, pjAddMenuSync, fedInviteOpen, fedMembersLoad, fedMembersReset, fedShow, setState(fm, pj) { FED_MEMBERS = fm; PJ_CURRENT = pj; } };',
  )(document, window, {}, (...a) => fetchImpl(...a), () => 0, () => 0, () => {},
    function EventSource() {}, window.location, window.localStorage);
  return Object.assign(fns, { el, rec, setFetch(fn) { fetchImpl = fn; } });
}

const F = pageFns();

// What one press of the "+" does: 'picker' (the agent picker opened directly) or 'menu'.
function press(members, project = 'p1') {
  F.setState(members, project);
  let picker = 0;
  F.pjAddPlus(F.el(), () => { picker++; });
  return picker ? 'picker' : 'menu';
}
const answer = (body, o = {}) => Object.assign({ project: 'p1', ok: true, body, at: 0 }, o);

test('the stub reads the gate as "show", so the arms below are decided by the members answer alone', () => {
  assert.equal(F.fedShow(), true);
});

test('a project this board only joined from outside: no menu, the agent picker opens', () => {
  assert.equal(press(answer({ owner: false, owner_name: 'Ada', sealed: true, invites: [] })), 'picker');
});

test('a project shared only with this account\'s own computers: no menu, the agent picker opens', () => {
  assert.equal(press(answer({ owner: true, self_shared: true, shared: false, invites: [] })), 'picker');
});

test('CONTROL: the owner keeps the menu, and so "Invite someone outside"', () => {
  assert.equal(press(answer({ owner: true, shared: true, sealed: false, invites: [] })), 'menu');
});

test('anything that is not a known answer for this project keeps the menu', () => {
  assert.equal(press(null), 'menu', 'no answer yet');
  // A failed load that kept a refusal-shaped body: ok:false still knows nothing.
  assert.equal(press(answer({ owner: false }, { ok: false })), 'menu', 'a first load that failed');
  // A board without the members route (fedMembersLoad\'s 404) answers {}: owner is unknown, not false.
  assert.equal(press(answer({})), 'menu', 'a board without the members route');
  assert.equal(press(answer({ owner: false }, { project: 'p2' })), 'menu', 'another project\'s answer');
});

// The "+" (#pj-add-member) and the menu itself, recorded.
const R = pageFns(['pj-add-member', 'pj-addmenu']);
const plus = R.rec['pj-add-member'];
const menu = R.rec['pj-addmenu'];

test('the "+" of a refused project is not announced as a menu; the one of the owner is (control)', () => {
  R.setState(answer({ owner: true, shared: true, invites: [] }), 'p1');
  R.pjAddMenuSync();
  assert.equal(plus.getAttribute('aria-haspopup'), 'menu', 'control: the "+" of the owner is a menu button');
  R.setState(answer({ owner: false, invites: [] }), 'p1');
  R.pjAddMenuSync();
  assert.equal(plus.getAttribute('aria-haspopup'), null, 'the "+" of a guest still says it opens a menu');
  assert.equal(plus.getAttribute('aria-expanded'), null);
});

test('a menu open when the answer says this board may not invite closes; an owner answer leaves it open (control)', () => {
  R.setState(answer({ owner: true, shared: true, invites: [] }), 'p1');
  R.pjAddPlus(plus, () => { throw new Error('the owner got the picker'); });
  assert.equal(menu.hidden, false, 'setup: the menu opened');
  R.pjAddMenuSync();
  assert.equal(menu.hidden, false, 'control: an owner answer closed the menu');
  R.setState(answer({ owner: false, invites: [] }), 'p1');
  R.pjAddMenuSync();
  assert.equal(menu.hidden, true, 'the menu still offers "Invite someone outside" to a guest');
});

test('an answer that lands while the menu is open closes it and drops the menu semantics; an owner answer does not (control)', async () => {
  const L = pageFns(['pj-add-member', 'pj-addmenu']);
  const p = L.rec['pj-add-member'];
  const m = L.rec['pj-addmenu'];
  const lands = async (body) => {
    L.setFetch(async () => ({ status: 200, ok: true, json: async () => body }));
    await L.fedMembersLoad('p1');
  };
  L.setState(null, 'p1');
  L.pjAddPlus(p, () => { throw new Error('no answer yet, yet the picker opened'); });
  assert.equal(m.hidden, false, 'setup: with no answer yet the menu opens');
  await lands({ owner: true, shared: true, invites: [] });
  assert.equal(m.hidden, false, 'control: an owner answer closed the menu');
  assert.equal(p.getAttribute('aria-haspopup'), 'menu', 'control: an owner answer dropped the menu semantics');
  await lands({ owner: false, invites: [] });
  assert.equal(m.hidden, true, 'a refusing answer left the menu open, its outside item still pressable');
  assert.equal(p.getAttribute('aria-haspopup'), null, 'a refusing answer left the "+" announced as a menu');
});

test('the invite sheet does not open on a refused project, from any caller; it does for the owner (control)', () => {
  const S = pageFns(['fedinv-modal']);
  const sheet = S.rec['fedinv-modal'];
  S.setState(answer({ owner: false, invites: [] }), 'p1');
  S.fedInviteOpen(null);
  assert.equal(sheet.hidden, true, 'the invite sheet opened on a project this board only joined');
  S.setState(answer({ owner: true, shared: true, invites: [] }), 'p1');
  S.fedInviteOpen(null);
  assert.equal(sheet.hidden, false, 'control: the owner could not open the invite sheet');
});

test('an asking step opened before the refusing answer is left open (its Make is refused with a sentence; closing would drop what was typed)', () => {
  const S = pageFns(['fedinv-modal', 'fedinv-ask']);
  const sheet = S.rec['fedinv-modal'];
  S.rec['fedinv-ask'].hidden = false;   // the asking step (label, kind) is what shows before a code is made
  S.setState(null, 'p1');
  S.fedInviteOpen(null);
  assert.equal(sheet.hidden, false, 'setup: with no answer yet the sheet opens');
  S.setState(answer({ owner: false, invites: [] }), 'p1');
  S.pjAddMenuSync();
  assert.equal(sheet.hidden, false, 'the asking step closed under the person, dropping what they typed');
  // CONTROL: the same sync DOES close an asking step left from another project (main's rule), so the arm above is the
  // refusal case being left alone, not a sync that closes nothing.
  S.setState(answer({ owner: false, invites: [] }, { project: 'p2' }), 'p2');
  S.pjAddMenuSync();
  assert.equal(sheet.hidden, true, 'control: a sheet left from another project stayed open');
});

test('entering a project after a refused one makes the "+" a menu again at once, in the order openProject uses', () => {
  const S = pageFns(['pj-add-member']);
  const p = S.rec['pj-add-member'];
  S.setState(answer({ owner: false, invites: [] }), 'p1');
  S.pjAddMenuSync();
  assert.equal(p.getAttribute('aria-haspopup'), null, 'setup: the guest "+" is not a menu');
  // openProject: fedMembersReset (no answer), then PJ_CURRENT = the new project, then the sync.
  S.setState(null, 'p2');
  S.pjAddMenuSync();
  assert.equal(p.getAttribute('aria-haspopup'), 'menu', 'the next project waited for its answer to be a menu again');
  const op = PAGE.match(/function openProject\([\s\S]*?\n\}/);
  assert.ok(op, 'openProject not found');
  assert.match(op[0], /\n  PJ_CURRENT = id;\n(?:  \/\/[^\n]*\n)*  pjAddMenuSync\(\);\n/,
    'openProject does not sync the "+" right after it sets PJ_CURRENT');
});
