'use strict';

/**
 * kosmos#11535: Kosmos's quiet line at the end of an agent's direct conversation while its memory is nearly full.
 * memoryNearFull decides it from the card and auto-save's threshold; withMemoryRow adds the line, stored nowhere.
 * The route test (server.memline-11535.test.js) covers the card's real fill and auto-save off; this file covers the
 * gates the route cannot stage one at a time: a question on a working agent, an account problem, a first message not
 * picked up, every state, and an unknown fill.
 *
 *   node --test engine/chat.memline-11535.test.js
 */
require('../test-support/tmpscope');
process.env.AGENT_WORKFORCE_LAUNCH = require('node:path').join(require('node:os').tmpdir(), 'launch-jobs');   // never this computer's real launch jobs
const test = require('node:test');
const assert = require('node:assert/strict');
const chat = require('./chat');

const card = (extra = {}) => ({ name: 'Dana', state: 'working', context: { percent: 90 }, ...extra });

test('#11535 memoryNearFull: at or over the threshold, working or idle, nothing more urgent', () => {
  assert.equal(chat.memoryNearFull(card(), 85), true, 'the control: a working agent at 90% against 85');
  assert.equal(chat.memoryNearFull(card({ state: 'idle' }), 85), true);
  assert.equal(chat.memoryNearFull(card({ context: { percent: 85 } }), 85), true, 'exactly at the threshold counts, as auto-save does');
  assert.equal(chat.memoryNearFull(card({ context: { percent: 84.9 } }), 85), false);
  assert.equal(chat.memoryNearFull(card(), 95), false, 'the threshold is the one given, not a fixed 85');
});

test('#11535 memoryNearFull: never beside a question, an account problem or a first message not picked up', () => {
  assert.equal(chat.memoryNearFull(card(), 85, { asking: true }), false, 'a working agent with a question on its screen got the line');
  assert.equal(chat.memoryNearFull(card(), 85, { accountProblem: { text: 'out of usage' } }), false);
  assert.equal(chat.memoryNearFull(card({ state: 'idle' }), 85, { firstLine: true }), false);
  assert.equal(chat.memoryNearFull(card(), 85, { asking: false, accountProblem: null, firstLine: false }), true, 'the control with every gate given false');
});

test('#11535 memoryNearFull: any other state, an unknown fill or a bad threshold is no line', () => {
  for (const state of ['stopped', 'restarting', 'needs_you', 'rate_limited', 'auth_failed', 'connection_lost', 'blocked', undefined]) {
    assert.equal(chat.memoryNearFull(card({ state }), 85), false, 'state ' + state + ' got the line');
  }
  for (const context of [null, undefined, {}, { percent: null }, { percent: '90' }, { percent: NaN }]) {
    assert.equal(chat.memoryNearFull(card({ context }), 85), false, 'context ' + JSON.stringify(context) + ' got the line');
  }
  assert.equal(chat.memoryNearFull(card(), undefined), false);
  assert.equal(chat.memoryNearFull(card(), NaN), false);
  assert.equal(chat.memoryNearFull(null, 85), false);
});

test('#11535 withMemoryRow: one Kosmos line last, only when told to show, and the input is not changed', () => {
  const rows = [{ id: 'a', at: '2026-12-19T15:00:00.000Z', text: 'Done.', from: 'dana' }];
  const copy = JSON.parse(JSON.stringify(rows));
  const out = chat.withMemoryRow(rows, 'dana', true, 'Dana');
  assert.equal(out.length, 2);
  assert.deepEqual(out[1], { id: 'kosmos-memory:dana', at: null, text: chat.memoryNearFullText('Dana'), from: null, delivery: null, kind: 'kosmos' });
  assert.deepEqual(rows, copy, 'the stored rows were changed');
  assert.equal(chat.withMemoryRow(rows, 'dana', false, 'Dana'), rows);
  assert.equal(chat.withMemoryRow(rows, 'dana', 'yes', 'Dana'), rows, 'only true shows it');
  assert.deepEqual(chat.withMemoryRow(null, 'dana', true, 'Dana').map((m) => m.id), ['kosmos-memory:dana']);
});

test('#11535 the words: Mona Lisa\'s sentence, no percentage, no em dash, and the page\'s button names', () => {
  assert.equal(chat.memoryNearFullText('Dana'), 'Dana’s memory is nearly full. To start it fresh without losing its place,'
    + ' open AI Settings in Kosmos on your computer, press Restart under Fresh start, then choose “Write a handoff, then restart”.');
  assert.match(chat.memoryNearFullText('Dana'), /in Kosmos on your computer/, 'the phone apps draw this line, and their Restart has no handoff choice');
  assert.match(chat.memoryNearFullText(''), /^This agent’s memory is nearly full\./);
  assert.doesNotMatch(chat.memoryNearFullText('Dana'), /\d|%/, 'a number in a line whose fill changes under the reader');
  assert.doesNotMatch(chat.memoryNearFullText('Dana'), /\u2014/, 'an em dash in a line the person reads');
});

test('kosmos#12016: withMemoryRow takes the route\u2019s words, and an empty text means no line, never the nearly-full words', () => {
  const list = [{ id: 'm1' }];
  assert.deepEqual(chat.withMemoryRow(list, 'dana', true, 'Dana', ''), list, 'an empty text fell back to the nearly-full line');
  assert.equal(chat.withMemoryRow(list, 'dana', true, 'Dana', 'X').at(-1).text, 'X');
  assert.equal(chat.withMemoryRow(list, 'dana', true, 'Dana').at(-1).text, chat.memoryNearFullText('Dana'), 'CONTROL: no text keeps #11535 words');
  assert.equal(chat.withMemoryRow(list, 'dana', true, 'Dana', null).at(-1).text, chat.memoryNearFullText('Dana'));
});
