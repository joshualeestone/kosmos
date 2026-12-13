'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#11035 slice 1: the pin store (engine/roompins.js). The data root is a sandbox set before any require.
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-roompins-11035-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');

const test = require('node:test');
const assert = require('node:assert/strict');
const pins = require('./roompins');

test.after(() => { fs.rmSync(SANDBOX, { recursive: true, force: true }); });
test.beforeEach(() => { fs.rmSync(pins.fileFor(), { force: true }); });

test('#11035: the file sits in the sandboxed data root', () => {
  assert.ok(pins.fileFor().startsWith(SANDBOX), pins.fileFor());
});

test('#11035: a room with no pins reads as none, and so does a missing file', () => {
  assert.deepEqual(pins.pinsFor('p1'), []);
});

test('#11035: a pin is stored with its kind, post, setter and time; the default kind is status', () => {
  const r = pins.setPin('p1', { id: 'm12', by: 'barondraxum' }, Date.parse('2026-12-13T23:00:00Z'));
  assert.equal(r.ok, true);
  assert.equal(r.replaced, null);
  assert.deepEqual(pins.pinsFor('p1'), [{ kind: 'status', id: 'm12', by: 'barondraxum', setAt: '2026-12-13T23:00:00.000Z' }]);
  assert.deepEqual(pins.pinsFor('p2'), [], 'another room is untouched');
});

test('#11035: a new pin of the same kind replaces the old one and says which', () => {
  pins.setPin('p1', { kind: 'merge-hold', id: 'm10', by: 'a' }, 1000);
  const r = pins.setPin('p1', { kind: 'merge-hold', id: 'm20', by: 'b' }, 2000);
  assert.equal(r.ok, true);
  assert.equal(r.replaced.id, 'm10');
  const got = pins.pinsFor('p1');
  assert.equal(got.length, 1);
  assert.equal(got[0].id, 'm20');
  assert.equal(got[0].by, 'b');
});

test('#11035 review 5: pinning the same post again replaces nothing, even at the limit', () => {
  for (let i = 0; i < pins.MAX_PINS; i += 1) assert.equal(pins.setPin('p1', { kind: 'k' + i, id: 'm' + (i + 1) }).ok, true);
  const again = pins.setPin('p1', { kind: 'k0', id: 'm1', by: 'b' });
  assert.equal(again.ok, true);
  assert.equal(again.replaced, null);
  assert.equal(pins.pinsFor('p1').find((p) => p.kind === 'k0').by, 'b');
});

test('#11035: pins are listed oldest set first', () => {
  pins.setPin('p1', { kind: 'b-kind', id: 'm2', by: 'x' }, 2000);
  pins.setPin('p1', { kind: 'a-kind', id: 'm1', by: 'x' }, 3000);
  pins.setPin('p1', { kind: 'c-kind', id: 'm3', by: 'x' }, 1000);
  assert.deepEqual(pins.pinsFor('p1').map((p) => p.kind), ['c-kind', 'b-kind', 'a-kind']);
});

test('#11035: at most MAX_PINS kinds; replacing one at the limit still works', () => {
  for (let i = 0; i < pins.MAX_PINS; i += 1) assert.equal(pins.setPin('p1', { kind: 'k' + i, id: 'm' + (i + 1) }).ok, true);
  const over = pins.setPin('p1', { kind: 'one-more', id: 'm99' });
  assert.equal(over.ok, false);
  assert.match(over.because, /already has 5 pins/);
  assert.equal(pins.setPin('p1', { kind: 'k0', id: 'm50' }).ok, true, 'a same-kind replace is not a new pin');
  assert.equal(pins.pinsFor('p1').length, pins.MAX_PINS);
});

test('#11035: shapes are refused before anything is written', () => {
  for (const kind of ['Merge', 'a b', '-lead', 'x'.repeat(33), 7, '../x']) {
    assert.equal(pins.setPin('p1', { kind, id: 'm1' }).ok, false, String(kind));
  }
  for (const id of ['', '12', 'm0', 'm01', 'x1', 'm1234567890123', null]) {
    assert.equal(pins.setPin('p1', { id }).ok, false, String(id));
  }
  assert.equal(fs.existsSync(pins.fileFor()), false, 'a refused pin wrote nothing');
});

test('#11035: unpin removes one kind; the last one removes the file; an absent kind is not an error', () => {
  pins.setPin('p1', { kind: 'one', id: 'm1' });
  pins.setPin('p1', { kind: 'two', id: 'm2' });
  assert.deepEqual(pins.clearPin('p1', 'one'), { ok: true, cleared: true });
  assert.deepEqual(pins.pinsFor('p1').map((p) => p.kind), ['two']);
  assert.deepEqual(pins.clearPin('p1', 'one'), { ok: true, cleared: false });
  assert.equal(pins.clearPin('p1', 'Bad Kind').ok, false);
  pins.clearPin('p1', 'two');
  assert.equal(fs.existsSync(pins.fileFor()), false);
});

test('#11035: removing a project removes its pins only', () => {
  pins.setPin('p1', { id: 'm1' });
  pins.setPin('p2', { id: 'm2' });
  pins.clearProject('p1');
  assert.deepEqual(pins.pinsFor('p1'), []);
  assert.equal(pins.pinsFor('p2').length, 1);
});

test('#11035: a project id such as __proto__ is an ordinary key', () => {
  assert.equal(pins.setPin('__proto__', { id: 'm1' }).ok, true);
  assert.equal(pins.pinsFor('__proto__').length, 1);
  assert.deepEqual(pins.pinsFor('p1'), []);
});

test('#11035: a file that does not parse reads as no pins, and the next write sets it aside and starts fresh', () => {
  fs.mkdirSync(path.dirname(pins.fileFor()), { recursive: true });
  fs.writeFileSync(pins.fileFor(), '{not json');
  assert.deepEqual(pins.pinsFor('p1'), []);
  assert.equal(pins.setPin('p1', { id: 'm7' }, 5000).ok, true);
  assert.ok(fs.existsSync(pins.fileFor() + '.broken-5000'), 'the unreadable file was kept aside');
  assert.equal(pins.pinsFor('p1')[0].id, 'm7');
});

test('#11035: a stored pin that does not read cleanly is left out', () => {
  fs.mkdirSync(path.dirname(pins.fileFor()), { recursive: true });
  fs.writeFileSync(pins.fileFor(), JSON.stringify({ p1: { good: { id: 'm3', by: 'x', setAt: 'a' }, BAD: { id: 'm4' }, bad2: { id: 'nope' } } }));
  assert.deepEqual(pins.pinsFor('p1').map((p) => p.kind), ['good']);
});
