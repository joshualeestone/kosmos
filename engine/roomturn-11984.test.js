'use strict';
// Sandbox the store BEFORE requiring anything: store.js resolves its root at module load.
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
process.env.AGENT_WORKFORCE_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-roomturn-11984-'));
/**
 * kosmos#11984: when a working agent posts to a room, the board writes a copy of its standing working row with the
 * project added (server.js). In a Claude turn's first moments that row's sentence is the hook's turn-start sentence,
 * so history read the copy as a second turn start. The copy is marked `carried` and history never reads it as one.
 *
 *   node --test engine/roomturn-11984.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const selfreport = require('./selfreport');

const START = selfreport.TURN_START_TEXT;
const turns = (who) => selfreport.history(who).map((r) => [r.state, r.turn || null]);

test('a carried copy of the turn-start row is no second start; CONTROL: the same row not marked carried is one', () => {
  selfreport.record('carry1', { state: 'working', because: START, auto: true });
  selfreport.record('carry1', { state: 'working', because: START, auto: true, carried: true, project: 'p1' });
  assert.deepEqual(turns('carry1'), [['working', 'start'], ['working', null]], 'the room post\'s copy read as a turn start');
  selfreport.record('carry2', { state: 'working', because: START, auto: true });
  selfreport.record('carry2', { state: 'working', because: START, auto: true, project: 'p1' });
  assert.deepEqual(turns('carry2'), [['working', 'start'], ['working', 'start']], 'CONTROL: an unmarked copy still reads as a start');
});

test('the record keeps `carried` only on an automatic working row', () => {
  selfreport.record('carry3', { state: 'working', because: 'x', auto: true, carried: true });
  selfreport.record('carry3', { state: 'working', because: 'x', auto: false, carried: true });
  selfreport.record('carry3', { state: 'idle', because: '', auto: true, carried: true });
  const stored = fs.readFileSync(selfreport.fileFor('carry3'), 'utf8').trim().split('\n').map((l) => JSON.parse(l).carried === true);
  assert.deepEqual(stored, [true, false, false]);
  // No regression: the card still reads a carried row as it did (the mark changes no state and no sentence).
  selfreport.record('carry4', { state: 'working', because: START, auto: true, carried: true });
  const got = selfreport.read('carry4');
  assert.equal(got.state, 'working');
  assert.equal(got.because, START);
});

test('server.js: the room post\'s copy is marked carried (SOURCE pin)', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.match(src, /instance: poster\.instance, auto: true,\n\s+carried: true,/, 'the room post\'s working copy is not marked carried');
});
