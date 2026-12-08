'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#10536 (guest walk 12-08): a board that joined a project from outside showed nobody on it, only
 * "No agents on this project yet.". It now names the owner under "Shared by" (from the members answer's
 * owner_name, engine/fedmembers.js memberView), and the empty line speaks of this person's own agents.
 * Run from the page's real functions, lifted out of web/index.html.
 *
 *   node --test web.guestmembers-10536.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const PAGE = fs.readFileSync('web/index.html', 'utf8');
const SCRIPT = PAGE.match(/<script>([\s\S]*?)<\/script>/)[1];

function lift(name) {
  let start = SCRIPT.indexOf('async function ' + name + '(');
  if (start < 0) start = SCRIPT.indexOf('function ' + name + '(');
  assert.ok(start >= 0, name + ' is missing from the page');
  const end = SCRIPT.indexOf('\n}', start);
  assert.ok(end > start, 'could not bound ' + name);
  return SCRIPT.slice(start, end + 2);
}

function build(fedMembers, pjCurrent, msgs) {
  const src = ['esc', 'fedDiscLetters', 'fedRowKey', 'fedOutsideRows', 'fedShortDate', 'fedOutsideRowHtml',
    'fedIsGuestOf', 'fedSharedByHtml', 'pjNoAgentsLine', 'fedOutsideHtml'].map(lift).join('\n');
  return new Function('FED_MEMBERS', 'PJ_CURRENT', 'FED_MSGS', 'FED_BUSY', 'FED_NOT_CHECKED', 'fedShow',
    src + '\nreturn { fedIsGuestOf, fedSharedByHtml, pjNoAgentsLine, fedOutsideHtml };')(
    fedMembers, pjCurrent, msgs || {}, new Set(), 'not checked', () => true);
}

const guest = (extra) => Object.assign({ owner: false, owner_name: 'kgate2-9053', sealed: false, ended: false,
  removed: false, invites: [], checked_at: null }, extra);

test('a guest board names the owner under Shared by, in the words Verify used', () => {
  const fm = { project: 'p1', ok: true, body: guest() };
  const { fedOutsideHtml } = build(fm, 'p1');
  const html = fedOutsideHtml();
  assert.match(html, /<h4 class="fedout-h">Shared by<\/h4>/);
  assert.match(html, /kgate2-9053\.kosmosplus\.com/);
  assert.match(html, /Owner · invited you/);
  assert.ok(!/fedout-act/.test(html), 'a guest has nothing to press on the owner row');
});

test('CONTROL: the owner, an own-computer share, an ended link and a missing name show no Shared by', () => {
  const { fedSharedByHtml } = build(null, 'p1');
  assert.equal(fedSharedByHtml({ owner: true, invites: [] }), '');
  assert.equal(fedSharedByHtml(guest({ owner_name: 'your other computer' })), '');
  assert.equal(fedSharedByHtml(guest({ ended: true })), '');
  assert.equal(fedSharedByHtml(guest({ owner_name: null })), '');
  assert.equal(fedSharedByHtml(null), '');
  // The owner's own list still draws its rows and no Shared by.
  const own = { project: 'p1', ok: true, body: { owner: true, shared: true, invites: [
    { state: 'joined', label: 'Dana', edge_id: 'e1', joined_at: 1, kind: 'person' }], checked_at: 1 } };
  const html = build(own, 'p1').fedOutsideHtml();
  assert.match(html, /From outside/);
  assert.ok(!/Shared by/.test(html));
});

test('a name is escaped on the owner row', () => {
  const html = build(null, 'p1').fedSharedByHtml(guest({ owner_name: '<b>x</b>' }));
  assert.ok(!html.includes('<b>x</b>'), 'escaped');
});

test('a sentence a Remove left still shows beside Shared by on a guest board', () => {
  const fm = { project: 'p1', ok: true, body: guest() };
  const html = build(fm, 'p1', { k: 'Only the owner of this project can do that.' }).fedOutsideHtml();
  assert.match(html, /Shared by/);
  assert.match(html, /Only the owner of this project can do that\./);
});

test('the empty agent line speaks of your own agents on a guest board, and only there', () => {
  const fm = { project: 'p1', ok: true, body: guest() };
  assert.equal(build(fm, 'p1').pjNoAgentsLine({ id: 'p1' }), 'None of your agents are on it yet.');
  // CONTROLS: the owner's project, another project's answer, a failed answer, no answer at all.
  assert.equal(build({ project: 'p1', ok: true, body: { owner: true } }, 'p1').pjNoAgentsLine({ id: 'p1' }), 'No agents on this project yet.');
  assert.equal(build(fm, 'p2').pjNoAgentsLine({ id: 'p2' }), 'No agents on this project yet.');
  assert.equal(build({ project: 'p1', ok: false, body: guest() }, 'p1').pjNoAgentsLine({ id: 'p1' }), 'No agents on this project yet.');
  assert.equal(build(null, 'p1').pjNoAgentsLine({ id: 'p1' }), 'No agents on this project yet.');
});

test('every empty agent list on the page goes through pjNoAgentsLine', () => {
  // The two Members painters and the consolidated rail; the literal is left only inside pjNoAgentsLine and the
  // rail's typeof fallback.
  const calls = SCRIPT.match(/(?<!function )pjNoAgentsLine\((p|openProj)\)/g) || [];
  assert.equal(calls.length, 3, 'three call sites: ' + calls.join(', '));
  const literal = SCRIPT.split("'No agents on this project yet.'").length - 1;
  assert.equal(literal, 2, 'the line in pjNoAgentsLine and the rail fallback only');
});
