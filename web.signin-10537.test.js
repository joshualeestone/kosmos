'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#10537: the Kosmos+ prompt keeps Josh's sentence and his "Sign up for Kosmos+" button, and gains a quieter
 * "I already have Kosmos+, sign in" under them, which opens Settings' Kosmos+ sign-in at its email step. It shows and
 * hides with his button (a member told "coming soon" gets neither: the control), and Tab stays trapped among all three.
 * Run from the page's real showPlusGate and the prompt's Tab listener, lifted out of web/index.html.
 *
 *   node --test web.signin-10537.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const PAGE = fs.readFileSync('web/index.html', 'utf8');
const SCRIPT = PAGE.match(/<script>([\s\S]*?)<\/script>/)[1];

function lift(name) {
  const start = SCRIPT.indexOf('function ' + name + '(');
  assert.ok(start >= 0, name + ' is missing from the page');
  const end = SCRIPT.indexOf('\n}', start);
  return SCRIPT.slice(start, end + 2);
}
function liftConst(name) {
  const start = SCRIPT.indexOf('const ' + name + ' =');
  assert.ok(start >= 0, name + ' is missing from the page');
  const end = SCRIPT.indexOf(';\n', start);
  return SCRIPT.slice(start, end + 2);
}

function els() {
  const row = { hidden: false };
  const e = {};
  for (const id of ['plus-gate-modal', 'plus-gate-msg', 'plus-gate-note', 'plus-gate-go', 'plus-gate-close', 'plus-gate-signin']) {
    e[id] = { id, hidden: id === 'plus-gate-modal', disabled: false, textContent: '', focus() { e.focused = id; } };
  }
  e['plus-gate-signin'].closest = (sel) => (sel === 'p' || (sel === '[hidden]' && row.hidden) ? row : null);
  for (const id of ['plus-gate-go', 'plus-gate-close']) e[id].closest = (sel) => (sel === '[hidden]' && e[id].hidden ? e[id] : null);
  e.row = row;
  return e;
}

function open(kind, member, e) {
  const document = {
    getElementById: (id) => e[id] || null,
    activeElement: null, body: {},
    documentElement: { hasAttribute: (a) => a === 'data-fed-member' && !!member },
  };
  const src = liftConst('PLUS_GATE_COPY') + liftConst('PLUS_GATE_JOIN_NOTE') + 'let PLUS_GATE_OPENER = null;\n' + lift('showPlusGate');
  new Function('document', src + '\nshowPlusGate(' + JSON.stringify(kind) + ', null);')(document);
  return e;
}

test('#10537: Josh\'s sentence and button stay, and the sign-in shows under them for Join and for Connect', () => {
  for (const kind of ['join', 'connect']) {
    const e = open(kind, false, els());
    assert.equal(e['plus-gate-go'].hidden, false);
    assert.equal(e.row.hidden, false, kind + ': the sign-in row shows');
  }
  assert.match(PAGE, /<button class="btn uprime" type="button" id="plus-gate-go">Sign up for Kosmos\+<\/button>/);
  assert.match(PAGE, /<button type="button" class="plus-signin-link" id="plus-gate-signin">I already have Kosmos\+, sign in<\/button>/);
});

test('#10537 CONTROL: a member told "coming soon" gets neither Sign up nor the sign-in, and a reopen shows them again', () => {
  const e = open('join', true, els());
  assert.equal(e['plus-gate-go'].hidden, true);
  assert.equal(e.row.hidden, true);
  open('join', false, e);
  assert.equal(e.row.hidden, false);
});

async function signIn(answer, sec = 'plus') {
  const calls = [];
  const stubs = {
    hidePlusGate: () => calls.push('close'),
    fedPlusSignupGo: () => calls.push('settings'),
    plusSiEnter: () => calls.push('email step'),
    fetch: async (url) => { calls.push('read ' + url); if (answer instanceof Error) throw answer; return { json: async () => answer }; },
    SETTINGS_SEC: sec,
  };
  await new Function(...Object.keys(stubs), lift('plusGateSignIn') + '\nreturn plusGateSignIn();')(...Object.values(stubs));
  return calls;
}

test('#10537: the sign-in closes the prompt, opens Settings\' Kosmos+, and the email step for a computer not signed in', async () => {
  assert.match(SCRIPT, /getElementById\('plus-gate-signin'\)\.addEventListener\('click', plusGateSignIn\);/);
  assert.deepEqual(await signIn({ enrolled: false }), ['close', 'settings', 'read /api/remote', 'email step']);
  // The same step Settings' own "Already a member? Sign in" opens.
  assert.match(SCRIPT, /getElementById\('plus-signin-bottom'\)\.addEventListener\('click', plusSiEnter\);/);
});

test('#10537 CONTROL: a computer already signed in keeps its Kosmos+ section; an unreadable answer still offers the email step', async () => {
  assert.deepEqual(await signIn({ enrolled: true }), ['close', 'settings', 'read /api/remote']);
  assert.deepEqual(await signIn(new Error('offline')), ['close', 'settings', 'read /api/remote', 'email step']);
  // Left the section while the read was out: no email step opens (and no focus moves) in a tab they are not on.
  assert.deepEqual(await signIn({ enrolled: false }, 'you'), ['close', 'settings', 'read /api/remote']);
});

test('#10537: the prompt hides the sign-in when the Kosmos+ section last read this computer as signed in', () => {
  const src = liftConst('PLUS_GATE_COPY') + liftConst('PLUS_GATE_JOIN_NOTE') + 'let PLUS_GATE_OPENER = null;\n' + lift('showPlusGate');
  for (const [enrolled, hidden] of [[true, true], [false, false], [null, false]]) {
    const e = els();
    const document = { getElementById: (id) => e[id] || null, activeElement: null, body: {}, documentElement: { hasAttribute: () => false } };
    new Function('document', 'let PLUS_ENROLLED = ' + JSON.stringify(enrolled) + ';\n' + src + '\nshowPlusGate("join", null);')(document);
    assert.equal(e.row.hidden, hidden, 'enrolled ' + enrolled);
  }
  // Written only after paintPlus's stale-answer check, so an older answer landing last cannot hide or show it wrongly.
  assert.match(SCRIPT, /if \(epoch !== PLUS_EPOCH\) return;\n  if \(r\) PLUS_ENROLLED = r\.enrolled === true;/);
});

test('#10537: Tab from the sign-in wraps to Not now, and the sign-in is skipped while hidden', () => {
  const start = SCRIPT.indexOf("document.addEventListener('keydown', (e) => {\n  if (e.key !== 'Tab') return;\n  const back = document.getElementById('plus-gate-modal');");
  assert.ok(start >= 0, 'the prompt\'s Tab listener is missing');
  const body = SCRIPT.slice(start, SCRIPT.indexOf('\n});', start) + 4);
  function tab(e, from, shift) {
    let handler = null;
    let prevented = false;
    const document = {
      getElementById: (id) => e[id] || null,
      addEventListener: (_t, fn) => { handler = fn; },
      get activeElement() { return e[e.focused]; },
    };
    e['plus-gate-modal'].hidden = false;
    e['plus-gate-modal'].contains = () => true;
    e.focused = from;
    new Function('document', body)(document);
    handler({ key: 'Tab', shiftKey: !!shift, preventDefault() { prevented = true; } });
    return { to: e.focused, prevented };
  }
  const shown = els();
  assert.deepEqual(tab(shown, 'plus-gate-signin'), { to: 'plus-gate-close', prevented: true });
  assert.deepEqual(tab(shown, 'plus-gate-go'), { to: 'plus-gate-go', prevented: false }, 'Go is no longer the last');
  assert.deepEqual(tab(shown, 'plus-gate-close', true), { to: 'plus-gate-signin', prevented: true });
  const member = els();
  member['plus-gate-go'].hidden = true;
  member.row.hidden = true;
  assert.deepEqual(tab(member, 'plus-gate-close'), { to: 'plus-gate-close', prevented: true }, 'only Not now is reachable');
});

test('#10537: the sign-in is a 44px target', () => {
  const rule = PAGE.slice(PAGE.indexOf('\n#plus-gate-signin {'), PAGE.indexOf('}', PAGE.indexOf('\n#plus-gate-signin {')));
  assert.match(rule, /min-height: 44px/);
});
