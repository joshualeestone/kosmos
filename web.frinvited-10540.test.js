'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#10540: first run's Welcome screen offers "I was invited to a project" for a person who installed Kosmos
 * only to join someone's project. It ends setup the way every exit does (frFinish), then opens Projects at Join a
 * project, or, without Kosmos+, the shared Kosmos+ prompt with Create left selected (the same as pressing Join).
 * Run from the page's real frInvitedJoin, lifted out of web/index.html.
 *
 *   node --test web.frinvited-10540.test.js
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

function run(plus) {
  const calls = [];
  const els = { 'pj-mode-create': { id: 'pj-mode-create' }, 'pj-join-code': { id: 'pj-join-code', focus() { calls.push('focus code'); } } };
  const document = { getElementById: (id) => els[id] || null };
  const stubs = {
    showTab: (t) => calls.push('tab ' + t),
    openAddProject: () => calls.push('add project'),
    fedShow: () => plus,
    showPlusGate: (kind, back) => calls.push('gate ' + kind + ' back ' + (back && back.id)),
    pjSetAddMode: (m) => calls.push('mode ' + m),
  };
  new Function('document', ...Object.keys(stubs), lift('pjEnterJoin') + lift('frInvitedJoin') + '\nfrInvitedJoin();')(document, ...Object.values(stubs));
  return calls;
}

test('#10540: the Welcome screen carries the invited link, a real button, inside the welcome pane', () => {
  const pane = PAGE.slice(PAGE.indexOf('<div class="fr-pane" id="fr-pane-1">'), PAGE.indexOf('id="fr-pane-2"'));
  assert.match(pane, /<button type="button" id="fr-invited">I was invited to a project<\/button>/);
});

test('#10540: the link ends setup through frFinish, so first run is marked seen like every other exit', () => {
  assert.match(SCRIPT, /getElementById\('fr-invited'\)\.addEventListener\('click', \(\) => frFinish\(frInvitedJoin\)\);/);
});

test('#10540: with Kosmos+, Projects opens at Join a project with the code field focused', () => {
  assert.deepEqual(run(true), ['tab projects', 'add project', 'mode join', 'focus code']);
});

test('#10540: without Kosmos+, the shared prompt for join shows and Create stays selected (as pressing Join does)', () => {
  assert.deepEqual(run(false), ['tab projects', 'add project', 'gate join back pj-mode-create', 'mode create']);
});

test('#10540: the link is 44px tall to tap', () => {
  const rule = PAGE.slice(PAGE.indexOf('\n#fr-invited {'), PAGE.indexOf('}', PAGE.indexOf('\n#fr-invited {')));
  assert.match(rule, /min-height: 44px/);
});

test('#10540: the Join choice and the invited link share one way into Join (pjEnterJoin), so they cannot drift', () => {
  const handler = SCRIPT.slice(SCRIPT.indexOf("getElementById('pj-mode-join').addEventListener('change'"));
  assert.match(handler.slice(0, handler.indexOf('\n});')), /\n  pjEnterJoin\(\);/);
  assert.match(lift('frInvitedJoin'), /if \(!pjEnterJoin\(\)\) return;/);
  assert.equal((SCRIPT.match(/showPlusGate\('join'/g) || []).length, 1, 'the Join gate is opened in one place');
});

// On a "both" computer the Kosmos+ sign-in is first run's last step (#4356, Josh), so the link lands there instead of
// Join a project; joining needs that sign-in anyway. Pinned so a change to either ending shows here.
test('#10540: on a "both" computer the link ends at the Kosmos+ sign-in; otherwise at Join a project', () => {
  for (const both of [true, false]) {
    const calls = [];
    const stubs = { frClose: () => calls.push('close'), frPlusLast: () => both, frPlusSignIn: () => calls.push('plus sign-in') };
    new Function(...Object.keys(stubs), 'then', lift('frEnd') + '\nfrEnd(then);')(...Object.values(stubs), () => calls.push('join'));
    assert.deepEqual(calls, both ? ['close', 'plus sign-in'] : ['close', 'join']);
  }
});

test('#10540: frFinish hands the link\'s action to frEnd, when the flag is saved and on "Carry on anyway"', () => {
  const src = lift('frFinish');
  assert.match(src, /if \(ok \|\| FR_FORGOT\) \{ frEnd\(then\); return; \}/);
  assert.match(src, /frActions\(\{ label: 'Carry on anyway', go: \(\) => frEnd\(then\) \}\);/);
});
