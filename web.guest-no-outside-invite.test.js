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

function pageFns() {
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
    get: (t, k) => (k === 'getAttribute' ? (n) => (n === 'data-fed-ui' ? 'show' : null) : el()),
    set: () => true,
  });
  const document = {
    getElementById: () => el(), querySelector: () => el(), querySelectorAll: () => [],
    addEventListener: () => {}, createElement: () => el(),
    documentElement: root, body: el(), readyState: 'complete',
  };
  const window = {
    addEventListener: () => {}, matchMedia: () => ({ matches: false, addEventListener: () => {} }),
    location: { hash: '', pathname: '/' },
    localStorage: { getItem: () => null, setItem: () => {} },
  };
  // eslint-disable-next-line no-new-func
  const fns = new Function(
    'document', 'window', 'navigator', 'fetch', 'setInterval', 'setTimeout',
    'clearInterval', 'EventSource', 'location', 'localStorage',
    src[1] + '\nreturn { pjAddPlus, fedShow, setState(fm, pj) { FED_MEMBERS = fm; PJ_CURRENT = pj; } };',
  )(document, window, {}, () => new Promise(() => {}), () => 0, () => 0, () => {},
    function EventSource() {}, window.location, window.localStorage);
  return Object.assign(fns, { el });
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
  assert.equal(press(answer({}, { ok: false })), 'menu', 'a first load that failed');
  // A board without the members route (fedMembersLoad\'s 404) answers {}: owner is unknown, not false.
  assert.equal(press(answer({})), 'menu', 'a board without the members route');
  assert.equal(press(answer({ owner: false }, { project: 'p2' })), 'menu', 'another project\'s answer');
});
