'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#10591 slice 2: `kosmos msg --status <group id>` answers for every copy of a group message, each read exactly
 * as a direct message on its own, and only for the group's sender. A group's send id finds the group. Pure: the
 * readers are stubs.
 *
 *   node --test engine/groupstatus-10591.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { status, sentence, STATUS } = require('./msgstatus');

const T0 = Date.parse('2026-12-09T12:00:00.000Z');
const at = (s) => new Date(T0 + s * 1000).toISOString();
const ms = (s) => T0 + s * 1000;
const SID = 'a'.repeat(32);

const groupRow = (extra) => ({ kind: 'group', id: 'm40', from: 'leo', to: ['mara', 'kai'], asked: ['mara', 'kai'], text: 'held', at: at(0), send_id: SID, ...extra });
const copy = (id, to, extra) => ({ kind: 'message', id, from: 'leo', to, text: 'held', at: at(0), state: 'placed', group: 'm40', send_id: id.padEnd(32, '0').replace(/m/, 'b'), ...extra });
const start = (s) => ({ state: 'working', at: ms(s), by: 'auto', turn: 'start' });
const end = (s) => ({ state: 'idle', at: ms(s), by: 'auto', turn: 'end' });
const HIST = { mara: [end(-60), start(2), end(9)], kai: [end(-60)] };
const opts = (rows, extra) => ({ rows, history: (session) => HIST[session] || null, sessionOf: (n) => n, asker: 'leo', ...extra });
const ROWS = () => [groupRow(), copy('m41', 'mara'), copy('m42', 'kai', { state: 'held' })];

test('kosmos#10591: a group id answers for each copy, each read as a direct message on its own', () => {
  const s = status('m40', opts(ROWS()));
  assert.equal(s.found, true);
  assert.equal(s.group, true);
  assert.deepEqual(s.copies.map((c) => [c.id, c.to, c.status]), [['m41', 'mara', STATUS.READ_NO_ANSWER], ['m42', 'kai', STATUS.NOT_DELIVERED]]);
  // The same answer as asking each copy's own id.
  assert.deepEqual(s.copies[0], status('m41', opts(ROWS())));
  const lines = sentence(s).split('\n');
  assert.equal(lines.length, 3);
  assert.match(lines[0], /^Message m40 was sent to several agents, one copy each with its own id:$/);
  assert.match(lines[1], /^m41: mara started a turn after your message arrived/);
  assert.match(lines[2], /^m42: Message m42 has not been typed to kai/);
});

test('kosmos#10591 control: a copy\'s own id still answers for that copy alone', () => {
  const s = status('m41', opts(ROWS()));
  assert.equal(s.found, true);
  assert.equal(s.group, undefined);
  assert.equal(s.status, STATUS.READ_NO_ANSWER);
  assert.doesNotMatch(sentence(s), /\n/);
});

test('kosmos#10591: only the sender is answered, with the same words as an id that does not exist', () => {
  const other = status('m40', opts(ROWS(), { asker: 'mara' }));
  const missing = status('m99', opts(ROWS(), { asker: 'mara' }));
  assert.equal(other.found, false);
  assert.equal(other.copies, undefined);
  assert.equal(other.because.replace('m40', 'mX'), missing.because.replace('m99', 'mX'));
});

test('kosmos#10591: the group\'s send id finds the group, and the sentence says which message it is', () => {
  const s = status(SID, opts(ROWS()));
  assert.equal(s.found, true);
  assert.equal(s.group, true);
  assert.equal(s.sendId, SID);
  assert.match(sentence(s), new RegExp('^Send id ' + SID + ' is message m40\\. Message m40 was sent to several agents'));
  // Someone else's send id is not found, whoever sent it.
  assert.equal(status(SID, opts(ROWS(), { asker: 'mara' })).found, false);
});

test('kosmos#10591: copies of another group, and messages with no group, are not counted', () => {
  const rows = [...ROWS(), copy('m43', 'raph', { group: 'm50' }), { kind: 'message', id: 'm44', from: 'leo', to: 'mara', text: 'x', at: at(1), state: 'placed' }];
  assert.deepEqual(status('m40', opts(rows)).copies.map((c) => c.id), ['m41', 'm42']);
});

test('kosmos#10591: a name with no copy row is named in its own line, as refused or still being sent', () => {
  const s = status('m40', opts([groupRow(), copy('m41', 'mara')]));
  assert.deepEqual(s.copies.map((c) => c.id), ['m41']);
  assert.deepEqual(s.noCopy, ['kai']);
  const lines = sentence(s).split('\n');
  assert.equal(lines.length, 3);
  assert.match(lines[1], /^m41: /);
  assert.equal(lines[2], 'kai: no copy of it is recorded; it was refused when sent, or is still being sent.');
  // Before any copy's send has ended, every name reads that way.
  assert.deepEqual(status('m40', opts([groupRow()])).noCopy, ['mara', 'kai']);
});

test('kosmos#10591 control: with every name copied, no line says a copy is missing', () => {
  assert.deepEqual(status('m40', opts(ROWS())).noCopy, []);
  assert.doesNotMatch(sentence(status('m40', opts(ROWS()))), /no copy of it is recorded/);
});

test('kosmos#10591: a group row with no names and no copies says so in one line', () => {
  const s = status('m40', opts([groupRow({ to: [] })]));
  assert.equal(sentence(s), 'Message m40 was sent to several agents, but Kosmos has no copy of it recorded for any of them.');
});

test('kosmos#10591: a name written resolved on its copy (it resolved only when sent) is matched as the router resolves it', () => {
  // 'Kay' is the name as typed (a display name), 'kai' the session its copy was sent to.
  const rows = [groupRow({ to: ['mara', 'Kay'] }), copy('m41', 'mara'), copy('m42', 'kai')];
  const s = status('m40', opts(rows, { sessionOf: (n) => (n === 'Kay' ? 'kai' : n) }));
  assert.deepEqual(s.noCopy, []);
  assert.doesNotMatch(sentence(s), /no copy of it is recorded/);
  // Control: with no resolution the two spellings are different agents, and the line appears.
  assert.deepEqual(status('m40', opts(rows, { sessionOf: (n) => n })).noCopy, ['Kay']);
});

test('kosmos#10591: before any copy is recorded the first line says so, and a name loses control characters', () => {
  const s = status('m40', opts([groupRow({ to: ['mara', 'k\tai'] })]));
  const lines = sentence(s).split('\n');
  assert.equal(lines[0], 'Message m40 was sent to several agents, and no copy of it is recorded yet:');
  assert.equal(lines[2], 'kai: no copy of it is recorded; it was refused when sent, or is still being sent.');
});

test('kosmos#10591: a log where a copy shares its group\'s id answers once, never recursing', () => {
  const s = status('m40', opts([groupRow(), copy('m40', 'mara')]));
  assert.equal(s.group, true);
  assert.deepEqual(s.copies.map((c) => [c.id, c.group]), [['m40', undefined]]);
});
