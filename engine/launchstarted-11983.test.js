'use strict';
// Sandbox the store BEFORE requiring anything: store.js resolves its root at module load.
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
process.env.AGENT_WORKFORCE_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-launchstarted-11983-'));
/**
 * kosmos#11983: an Antigravity launch, or a Muse front's new conversation, reports an idle marked 'launch', so the board knows a session began (an
 * owed re-read notice ends, the instructions copy is taken), while every reader of the idle itself, and every reader
 * of turn marks, sees what it saw before (review 2: a dozen readers key on a literal idle, so it stays one).
 *
 *   node --test engine/launchstarted-11983.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const selfreport = require('./selfreport');
const { status } = require('./msgstatus');
const ac = require('./answercheck');
const ir = require('./instructionreread');

const T = Date.parse('2026-12-30T08:00:00Z');
const launchIdle = { state: 'idle', at: T, by: 'auto', turn: 'launch' };
const bareIdle = { state: 'idle', at: T, by: 'auto' };
const msg = { kind: 'message', id: 'm1', from: 'writer', to: 'agy1', text: 'hello', at: new Date(T + 60000).toISOString(), state: 'placed' };
const read = (rows) => status('m1', { rows: [msg], history: () => rows, sessionOf: (x) => x });

test('the record keeps the launch mark only on an automatic idle', () => {
  selfreport.record('mark1', { state: 'idle', text: '', auto: true, turn: 'launch' });
  selfreport.record('mark1', { state: 'idle', text: '', auto: false, turn: 'launch' });     // the agent's own: no mark
  selfreport.record('mark1', { state: 'started', text: '', auto: true, turn: 'launch' });   // a start: no mark
  selfreport.record('mark1', { state: 'working', text: 'x', auto: true, turn: 'launch' });  // a working: no mark
  assert.deepEqual(selfreport.history('mark1').map((r) => [r.state, r.turn || null]),
    [['idle', 'launch'], ['idle', null], ['started', null], ['working', null]]);
  // As stored (history also checks the state, so it alone cannot tell whether the record kept a stray mark).
  const stored = fs.readFileSync(selfreport.fileFor('mark1'), 'utf8').trim().split('\n').map((l) => JSON.parse(l).turn || null);
  assert.deepEqual(stored, ['launch', null, null, null], 'the record kept a launch mark on a row that is not an automatic idle');
});

test('the readers of turn marks read a launch idle as the unmarked launch idle it was; CONTROL: a turn end is a mark', () => {
  const after = { state: 'working', at: T + 120000, by: 'auto' };
  assert.deepEqual(read([launchIdle, after]), read([bareIdle, after]), 'the message reader reads the launch mark');
  assert.notDeepEqual(read([{ ...bareIdle, turn: 'end' }, after]), read([bareIdle, after]), 'CONTROL: these rows cannot tell a mark from none');
  assert.equal(ac.marksEndsNow([launchIdle]), false, 'a launch idle read as a turn end');
  assert.equal(ac.marksEndsNow([{ ...bareIdle, turn: 'end' }]), true, 'CONTROL: a marked turn end');
});

test('the re-read pass: a launch idle after the debt began is a start; CONTROL: an unmarked idle and a person\'s are not', () => {
  assert.equal(ir.startedSince([launchIdle], T - 1), true, 'a launch did not end the owed notice');
  assert.equal(ir.startedSince([launchIdle], T), false, 'a launch before the debt ended it');
  assert.equal(ir.startedSince([bareIdle], T - 1), false, 'CONTROL: a turn\'s idle is not a start');
  assert.equal(ir.startedSince([{ ...launchIdle, by: 'operator' }], T - 1), false, 'CONTROL: a person\'s idle is not a start');
});

test('a launch idle is still an idle to the record: refused over a wait on a person, keeping project and answer', () => {
  assert.equal(selfreport.record('ask1', { state: 'needs_you', text: '', because: 'which folder?', auto: false, project: 'p1' }).recorded, true, 'setup');
  assert.equal(selfreport.record('ask1', { state: 'idle', text: '', auto: true, turn: 'launch' }).recorded, false, 'a relaunch erased the agent\'s question');
  assert.equal(selfreport.read('ask1').state, 'needs_you');
});

test('server.js: a recorded launch idle takes the instructions copy and an unrecorded one drops the old marks (SOURCE pin)', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.match(src, /const sessionStart = body\.state === 'started' \|\| \(body\.state === 'idle' && body\.auto === true && body\.turn === 'launch'\);/);
  assert.match(src, /if \(sessionStart && kept && kept\.recorded === true\) \{ try \{ require\('\.\/engine\/instructionreread'\)\.rememberRead\(who\);/);
  assert.match(src, /else if \(sessionStart\) \{ try \{ require\('\.\/engine\/instructionreread'\)\.startedUnrecorded\(who\);/);
});
