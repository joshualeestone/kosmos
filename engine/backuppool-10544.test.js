'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
// kosmos#10544 slice (i): the chunk pool's block in the backup state (engine/backupstate.js forEpoch / withPool), kept
// through every read and write, and absent unless the pool is on.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-backuppool-10544-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
const backupkeys = require('./backupkeys');
const { chunkName } = require('./backupformat');
const bs = require('./backupstate');
test.after(() => fs.rmSync(SANDBOX, { recursive: true, force: true }));

const name = (i) => crypto.createHash('sha256').update('pool' + i).digest('hex');
const MK = 'ab'.repeat(16), MK2 = 'cd'.repeat(16);
let n = 0;
const ids = () => { n += 1; return [`o${n}`, `m${n}`]; };
const period = () => ({ label: '2026-W41', namingKey: crypto.randomBytes(32), bucket: null, index: new Map() });

test('forEpoch resumes the same epoch and member key, and starts a new random key for anything else', () => {
  const k1 = crypto.randomBytes(32), k2 = crypto.randomBytes(32), k3 = crypto.randomBytes(32);
  const keys = [k1, k2, k3];
  const newKey = () => keys.shift();
  const first = bs.forEpoch({ job: {}, periods: [] }, '3', { memberKeyId: MK, newKey });
  assert.ok(first.namingKey.equals(k1));
  assert.equal(first.names.size, 0);
  const state = bs.withPool({ job: {}, periods: [] }, first, [name(1), name(2)]);
  const again = bs.forEpoch(state, '3', { memberKeyId: MK, newKey });
  assert.ok(again.namingKey.equals(k1), 'same epoch and member key: the same naming key');
  assert.deepEqual([...again.names].sort(), [name(1), name(2)].sort());
  const nextEpoch = bs.forEpoch(state, '4', { memberKeyId: MK, newKey });
  assert.ok(nextEpoch.namingKey.equals(k2), 'a new epoch: a new key');
  assert.equal(nextEpoch.names.size, 0);
  const otherMember = bs.forEpoch(state, '3', { memberKeyId: MK2, newKey });
  assert.ok(otherMember.namingKey.equals(k3), 'a changed member key: a new key');
  assert.equal(otherMember.names.size, 0);
  assert.throws(() => bs.forEpoch(state, 3, { memberKeyId: MK }), /decimal/);
  assert.throws(() => bs.forEpoch(state, '03', { memberKeyId: MK }), /decimal/);
  assert.throws(() => bs.forEpoch(state, '3', {}), /member key id/);
});

test('the pool block is written and read back exactly, and a state without one writes no pool field', () => {
  const [org, member] = ids();
  const pool = bs.forEpoch({}, '7', { memberKeyId: MK });
  const state = bs.withPool({ job: {}, periods: [period()] }, pool, [name(3), name(1), name(2)]);
  bs.writeState(org, member, state);
  const raw = JSON.parse(fs.readFileSync(bs.fileFor(org, member), 'utf8'));
  assert.deepEqual(raw.pool.names, [name(1), name(2), name(3)].sort(), 'names are stored sorted');
  assert.equal(raw.pool.namingKeyId, backupkeys.namingKeyId(pool.namingKey));
  const r = bs.readState(org, member);
  assert.equal(r.ok, true, r.because);
  assert.equal(r.state.pool.epoch, '7');
  assert.equal(r.state.pool.memberKeyId, MK);
  assert.ok(r.state.pool.namingKey.equals(pool.namingKey));
  assert.deepEqual([...r.state.pool.names].sort(), [name(1), name(2), name(3)].sort());

  // Control: the same state with no pool block writes the file exactly as before this change.
  const [org2, member2] = ids();
  bs.writeState(org2, member2, { job: {}, periods: [period()] });
  const raw2 = JSON.parse(fs.readFileSync(bs.fileFor(org2, member2), 'utf8'));
  assert.equal('pool' in raw2, false);
  assert.equal('pool' in bs.readState(org2, member2).state, false);
});

test('a later run keeps the pool block: withRun and withPeriod carry it', () => {
  const pool = bs.forEpoch({}, '2', { memberKeyId: MK });
  const p = period();
  const state = bs.withPool({ job: {}, periods: [p] }, pool, [name(5)]);
  const after = bs.withRun(state, p, { ok: true });
  assert.ok(after.pool && after.pool.names.has(name(5)));
  const moved = bs.withPeriod(state, Object.assign(period(), { label: '2026-W42' }));
  assert.ok(moved.pool && moved.pool.namingKey.equals(pool.namingKey));
});

test('a pool block that does not read is dropped and the periods still read; a bad one is never written', () => {
  const [org, member] = ids();
  const pool = bs.forEpoch({}, '5', { memberKeyId: MK });
  bs.writeState(org, member, bs.withPool({ job: {}, periods: [period()] }, pool, [name(1)]));
  const f = bs.fileFor(org, member);
  const raw = JSON.parse(fs.readFileSync(f, 'utf8'));
  raw.pool.names.push('not-a-name');
  fs.writeFileSync(f, JSON.stringify(raw), { mode: 0o600 });
  const r = bs.readState(org, member);
  assert.equal(r.ok, true, r.because);
  assert.equal('pool' in r.state, false, 'the bad block is dropped');
  assert.equal(r.state.periods.length, 1, 'the periods still read');
  // A naming key that does not match its id is the same: dropped.
  raw.pool.names = [name(1)];
  raw.pool.namingKeyId = 'x'.repeat(16);
  fs.writeFileSync(f, JSON.stringify(raw), { mode: 0o600 });
  assert.equal('pool' in bs.readState(org, member).state, false);
  // writeState refuses a block that would not read back.
  const bad = bs.withPool({ job: {}, periods: [] }, Object.assign({}, pool, { epoch: '0' }));
  assert.throws(() => bs.writeState(org, member, bad), /pool block that would not read back/);
});

test('withPool keeps only well-formed names, and pool names are stable for one key and differ under another', () => {
  const pool = bs.forEpoch({}, '9', { memberKeyId: MK });
  const s = bs.withPool({}, pool, [name(1), 'nope', name(1)]);
  assert.deepEqual([...s.pool.names], [name(1)]);
  const piece = Buffer.from('the same chunk in week 41 and week 42');
  assert.equal(chunkName(pool.namingKey, piece), chunkName(pool.namingKey, Buffer.from(piece)));
  assert.notEqual(chunkName(pool.namingKey, piece), chunkName(crypto.randomBytes(32), piece));
});
