'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#10538: the Kosmos+ prompt on Join a project gains one line under Josh's sentence, saying joining needs a
 * Kosmos+ account and who to ask, so a person with no account does not first learn it at the sign-up's checkout.
 * Josh's own sentence is unchanged; the "coming soon" member and the connect prompt get no line (the controls).
 * Run from the page's real showPlusGate and fedInviteText (step 1's ask target), lifted out of web/index.html. The invitation's text is checked by
 * docs/browser-checks/render-federation-invite-4649.js, which pins every line of it.
 *
 *   node --test web.invitepaid-10538.test.js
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

function open(kind, member, reuse) {
  const els = reuse || {};
  for (const id of ['plus-gate-modal', 'plus-gate-msg', 'plus-gate-note', 'plus-gate-go', 'plus-gate-close']) {
    if (!els[id]) els[id] = { id, hidden: id === 'plus-gate-note' || id === 'plus-gate-modal', textContent: '', focus() {} };
  }
  const document = {
    getElementById: (id) => els[id] || null,
    activeElement: null, body: {},
    documentElement: { hasAttribute: (a) => a === 'data-fed-member' && !!member },
  };
  const src = liftConst('PLUS_GATE_COPY') + liftConst('PLUS_GATE_JOIN_NOTE') + 'let PLUS_GATE_OPENER = null;\n' + lift('showPlusGate');
  new Function('document', src + '\nshowPlusGate(' + JSON.stringify(kind) + ', null);')(document);
  return els;
}

test('Join: Josh\'s sentence unchanged, and the account line under it', () => {
  const els = open('join', false);
  assert.equal(els['plus-gate-msg'].textContent, "It's a Kosmos+ feature and you must be logged in to access it.");
  assert.equal(els['plus-gate-note'].hidden, false);
  assert.equal(els['plus-gate-note'].textContent,
    'If someone invited you and you do not have a Kosmos+ account, ask them whether they have a sign-up code for you before you sign up.');
  assert.ok(!/\$|\d/.test(els['plus-gate-note'].textContent), 'no price and no code in the words');
});

test('CONTROL: the connect prompt and a member told "coming soon" show no account line', () => {
  const connect = open('connect', false);
  assert.equal(connect['plus-gate-note'].hidden, true);
  assert.equal(connect['plus-gate-note'].textContent, '');
  const soon = open('join', true);
  assert.match(soon['plus-gate-msg'].textContent, /coming to Kosmos\+ soon/);
  assert.equal(soon['plus-gate-note'].hidden, true);
});

test('the dialog names the line for a screen reader', () => {
  assert.match(PAGE, /id="plus-gate-modal"[\s\S]{0,200}aria-describedby="plus-gate-msg plus-gate-note"/);
});

test('reopening the same modal for Connect after Join hides the line and clears it', () => {
  const els = open('join', false);
  assert.equal(els['plus-gate-note'].hidden, false);
  open('connect', false, els);
  assert.equal(els['plus-gate-note'].hidden, true);
  assert.equal(els['plus-gate-note'].textContent, '');
});

// The invitation's step 1, from the page's real fedInviteText: who to ask is the name alone, else "whoever sent you
// this", never the address. (docs/browser-checks/render-federation-invite-4649.js pins the whole text in a browser.)
function invite(you, handle) {
  const src = liftConst('PLUS_NAME_RULE') + lift('fedInviteLongDate') + lift('fedInviteText');
  const fm = handle ? { ok: true, project: 'p1', body: { owner: true, owner_name: handle } } : null;
  return new Function('YOU_NAME', 'FED_MEMBERS', src + '\nreturn fedInviteText;')(you, fm)({ projectId: 'p1', project: 'Spring', code: 'KOS-CODE', expires_at: 0 });
}
test('step 1 asks the inviter by name, and never by address', () => {
  assert.match(invite('Maya Chen', 'maya'), /\n   Joining needs a Kosmos\+ account\. If you have one, sign in to Kosmos\+\. If not, ask Maya Chen whether they have a sign-up code for you before you sign up\.\n/);
  const addrOnly = invite('', 'maya');
  assert.match(addrOnly, /^maya\.kosmosplus\.com invited you/);
  assert.match(addrOnly, /ask whoever sent you this whether/);
  assert.ok(!/ask maya\.kosmosplus\.com/.test(addrOnly), 'never the address');
  assert.match(invite('', ''), /^Someone invited you[\s\S]*ask whoever sent you this whether/);
  assert.match(invite('Maya Chen', 'maya'), /\n   Signing up asks for a six-digit code sent to your email, then a phone number or an authenticator app, then the payment page, where a sign-up code goes if you were given one\. That is not the invite code below\.\n2\. /);
});
