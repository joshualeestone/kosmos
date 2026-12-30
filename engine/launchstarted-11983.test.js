'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
process.env.AGENT_WORKFORCE_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-launchstarted-11983-'));
/**
 * kosmos#11983: an Antigravity or Muse launch reports a start marked 'launch' (it was an idle), so the board knows a
 * session began (an owed re-read notice ends, the instructions copy is taken), while the readers that place messages
 * by turn marks read it exactly as they read the launch idle before.
 *
 *   node --test engine/launchstarted-11983.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const selfreport = require('./selfreport');
const { status, STATUS } = require('./msgstatus');
const ac = require('./answercheck');
const ir = require('./instructionreread');

const T = Date.parse('2026-12-30T08:00:00Z');
const launch = { state: 'started', at: T, by: 'auto', turn: 'launch' };
const plainStart = { state: 'started', at: T, by: 'auto' };
const msg = { kind: 'message', id: 'm1', from: 'writer', to: 'agy1', text: 'hello', at: new Date(T + 60000).toISOString(), state: 'placed' };
const read = (rows) => status('m1', { rows: [msg], history: () => rows, sessionOf: (x) => x });

test('the record keeps the launch mark only on an automatic start', () => {
  selfreport.record('agy1', { state: 'started', text: '', auto: true, turn: 'launch' });
  selfreport.record('agy1', { state: 'idle', text: '', auto: true, turn: 'launch' });   // not a start: dropped
  const hist = selfreport.history('agy1');
  assert.deepEqual(hist.map((r) => [r.state, r.turn || null]), [['started', 'launch'], ['idle', null]]);
  selfreport.record('agy2', { state: 'started', text: '', turn: 'launch' });   // not automatic: dropped
  assert.equal((selfreport.history('agy2') || []).filter((r) => r.turn === 'launch').length, 0, 'a launch mark kept on a report the agent chose to make');
});

test('msgstatus: a launch start with no turn marks after it reads cannot tell; CONTROL: a plain start reads not yet', () => {
  assert.equal(read([launch]).status, STATUS.UNKNOWN, 'a launch start was read as a session mark: "not yet" for a runner that marks no turns');
  assert.equal(read([plainStart]).status, STATUS.NOT_YET);
  // And it is no session end either: a launch AFTER the message does not end the answer, as the launch idle did not.
  const after = { ...launch, at: T + 120000 };
  assert.equal(read([plainStart, after]).status, STATUS.NOT_YET, 'a launch after the message changed its reading (the launch idle read not yet)');
  assert.equal(read([plainStart, { ...plainStart, at: T + 120000 }]).status, STATUS.SESSION_ENDED, 'CONTROL: a plain start after it ends the answer');
});

test('answercheck: a launch start since the newest marked end reads as unmarked, as the launch idle did; CONTROL: without it, marked', () => {
  const end = { state: 'idle', at: T - 1000, by: 'auto', turn: 'end' };
  assert.equal(ac.marksEndsNow([end, launch]), false);
  assert.equal(ac.marksEndsNow([end]), true);
  assert.equal(ac.marksEndsNow([end, plainStart]), true, 'CONTROL: only the launch start is read this way');
});

test('the re-read pass: a launch start after the last owe ends the debt (it read the new file)', () => {
  assert.equal(ir.startedSince([launch], T - 1), true);
  assert.equal(ir.startedSince([launch], T + 1), false, 'CONTROL: a start before the owe does not end it');
});

/* Review 1: selfreport.record and read treat an automatic start as a new run. A launch start keeps what the launch
   idle kept. */
test('review 1: a launch start does not erase a question the agent asked its person; CONTROL: a plain start does (#5943)', () => {
  assert.equal(selfreport.record('asker1', { state: 'needs_you', text: '', because: 'which folder?', auto: false }).recorded, true, 'setup: the question was not recorded');
  const r = selfreport.record('asker1', { state: 'started', text: '', auto: true, turn: 'launch' });
  assert.equal(r.recorded, false, 'a launch start was recorded over a wait on a person');
  assert.equal(selfreport.read('asker1').state, 'needs_you', 'a relaunch erased the agent\'s question');
  assert.equal(selfreport.record('asker2', { state: 'needs_you', text: '', because: 'which folder?', auto: false }).recorded, true, 'setup: the question was not recorded');
  assert.equal(selfreport.record('asker2', { state: 'started', text: '', auto: true }).recorded, true);
  assert.equal(selfreport.read('asker2').state, 'started', 'CONTROL: a plain start no longer retires the wait');
});

test('review 1: a launch start keeps the carried project and the last answer; CONTROL: a plain start clears both', () => {
  const fin = { text: 'Done, the file is saved.', startedAt: new Date(T).toISOString() };
  for (const [who, extra, kept] of [['muse1', { turn: 'launch' }, true], ['muse2', {}, false]]) {
    selfreport.record(who, { state: 'working', text: '', auto: false, project: 'p1' });
    selfreport.record(who, { state: 'idle', text: '', auto: true, final: fin });
    assert.equal(selfreport.record(who, { state: 'started', text: '', auto: true, ...extra }).recorded, true);
    const got = selfreport.read(who);
    assert.equal(got.project === 'p1', kept, who + ': project ' + JSON.stringify(got.project));
    assert.equal(!!(got.final && got.final.text), kept, who + ': final ' + JSON.stringify(got.final));
  }
});
