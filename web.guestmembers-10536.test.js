'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#10536 (guest walk 12-08): on a project this board joined from another account, the Members card said
 * "No agents on this project yet." although the owner's agents are on it. The line now speaks of this person's own
 * agents there. The owner is already named in the project's header ("Shared by ...", pjPaintShared). Run from the
 * page's real pjNoAgentsLine, lifted out of web/index.html.
 *
 *   node --test web.guestmembers-10536.test.js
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
const pjNoAgentsLine = new Function(lift('pjNoAgentsLine') + '\nreturn pjNoAgentsLine;')();

test('on a project joined from another account, the empty line speaks of your own agents', () => {
  assert.equal(pjNoAgentsLine({ id: 'p1', shared: { owner: 'dana-ruiz', description: '' } }), 'None of your agents are on this project yet.');
  assert.equal(pjNoAgentsLine({ id: 'p1', shared: { owner: null } }), 'None of your agents are on this project yet.');
});

test('CONTROL: your own project, an own-computer share (sharedRoom only) and no project keep the old line', () => {
  assert.equal(pjNoAgentsLine({ id: 'p1' }), 'No agents on this project yet.');
  assert.equal(pjNoAgentsLine({ id: 'p1', sharedRoom: true }), 'No agents on this project yet.');
  assert.equal(pjNoAgentsLine(null), 'No agents on this project yet.');
});

test('the projects answer sets shared only for a member link (server.js), which is what the line keys on', () => {
  const SERVER = fs.readFileSync('server.js', 'utf8');
  assert.match(SERVER, /if \(!link \|\| link\.role !== 'member'\) return [^\n]*\n\s*return \{ \.\.\.p, \.\.\.room, shared: \{/);
});

test('every empty agent list on the page goes through pjNoAgentsLine', () => {
  // Each painter on its own, so one losing its call cannot be hidden by another gaining one.
  assert.match(lift('paintSettingsMembers'), /esc\(pjNoAgentsLine\(p\)\)/, 'Settings, Members');
  assert.match(lift('paintOneProject'), /esc\(pjNoAgentsLine\(p\)\)/, 'the project page');
  assert.match(lift('paintAgentListNow'), /typeof pjNoAgentsLine === 'function' \? pjNoAgentsLine\(openProj\)/, 'the rail');
  const literal = SCRIPT.split("'No agents on this project yet.'").length - 1;
  assert.equal(literal, 2, 'the line in pjNoAgentsLine and the rail fallback only');
});
