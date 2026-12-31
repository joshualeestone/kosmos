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
  const state = bs.withPool({ job: {}, periods: [] }, first);
  assert.ok(bs.forEpoch(state, '3', { memberKeyId: MK, newKey }).namingKey.equals(k1), 'same epoch and member key: the same naming key');
  assert.ok(bs.forEpoch(state, '4', { memberKeyId: MK, newKey }).namingKey.equals(k2), 'a new epoch: a new key');
  assert.ok(bs.forEpoch(state, '3', { memberKeyId: MK2, newKey }).namingKey.equals(k3), 'a changed member key: a new key');
  assert.throws(() => bs.forEpoch(state, 3, { memberKeyId: MK }), /decimal/);
  assert.throws(() => bs.forEpoch(state, '03', { memberKeyId: MK }), /decimal/);
  assert.throws(() => bs.forEpoch(state, '3', {}), /member key id/);
});

test('the pool block is written and read back exactly (sync and async), holds no names, and no block writes no pool field', async () => {
  const [org, member] = ids();
  const pool = bs.forEpoch({}, '7', { memberKeyId: MK });
  bs.writeState(org, member, bs.withPool({ job: {}, periods: [period()] }, pool));
  const raw = JSON.parse(fs.readFileSync(bs.fileFor(org, member), 'utf8'));
  // A key and the poolup fields (every one present, null when unset), never names (review 1).
  assert.deepEqual(Object.keys(raw.pool).sort(), ['epoch', 'memberKeyId', 'namingKey', 'namingKeyId'].concat(bs.POOL_FIELDS).sort());
  for (const k of bs.POOL_FIELDS) assert.equal(raw.pool[k], null, `${k} is written null when unset`);
  assert.equal(raw.pool.namingKeyId, backupkeys.namingKeyId(pool.namingKey));
  for (const r of [bs.readState(org, member), await bs.readStateAsync(org, member)]) {
    assert.equal(r.ok, true, r.because);
    assert.deepEqual({ epoch: r.state.pool.epoch, memberKeyId: r.state.pool.memberKeyId }, { epoch: '7', memberKeyId: MK });
    assert.ok(r.state.pool.namingKey.equals(pool.namingKey));
  }
  const [orgA, memberA] = ids();
  await bs.writeStateAsync(orgA, memberA, bs.withPool({ job: {}, periods: [] }, pool));
  assert.ok(bs.readState(orgA, memberA).state.pool.namingKey.equals(pool.namingKey), 'the async write keeps it too');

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
  const state = bs.withPool({ job: {}, periods: [p] }, pool);
  assert.ok(bs.withRun(state, p, { ok: true }).pool.namingKey.equals(pool.namingKey));
  assert.ok(bs.withPeriod(state, Object.assign(period(), { label: '2026-W42' })).pool.namingKey.equals(pool.namingKey));
});

test('a pool block that does not read is dropped and the periods still read; a bad one is never written', async () => {
  const [org, member] = ids();
  const pool = bs.forEpoch({}, '5', { memberKeyId: MK });
  bs.writeState(org, member, bs.withPool({ job: {}, periods: [period()] }, pool));
  const f = bs.fileFor(org, member);
  const raw = JSON.parse(fs.readFileSync(f, 'utf8'));
  raw.pool.namingKeyId = 'x'.repeat(16);
  fs.writeFileSync(f, JSON.stringify(raw), { mode: 0o600 });
  const r = bs.readState(org, member);
  assert.equal(r.ok, true, r.because);
  assert.equal('pool' in r.state, false, 'a naming key that does not match its id: the block is dropped');
  assert.equal(r.state.periods.length, 1, 'the periods still read');
  // A member key id that is not 32 hex is the same: dropped (review 4).
  raw.pool.namingKeyId = backupkeys.namingKeyId(pool.namingKey);
  fs.writeFileSync(f, JSON.stringify(raw), { mode: 0o600 });
  assert.ok(bs.readState(org, member).state.pool, 'control: the repaired block reads');
  raw.pool.memberKeyId = 'zz';
  fs.writeFileSync(f, JSON.stringify(raw), { mode: 0o600 });
  assert.equal('pool' in bs.readState(org, member).state, false);
  // kosmos#10544 poolup (plan review 25): a block whose key fields would not read back never fails the write; it is
  // left out, so the periods are written and the next run's forEpoch makes a new block.
  const bad = bs.withPool({ job: {}, periods: [period()] }, Object.assign({}, pool, { epoch: '0' }));
  assert.deepEqual(bs.writeState(org, member, bad), { poolLeftOut: true });
  const after = bs.readState(org, member);
  assert.equal(after.ok, true);
  assert.equal(after.state.periods.length, 1, 'the rest of the write went ahead');
  assert.equal('pool' in after.state, false, 'the bad block was left out, not written');
  const badKey = bs.withPool({ job: {}, periods: [] }, Object.assign({}, pool, { namingKey: Buffer.alloc(5) }));
  assert.deepEqual(await bs.writeStateAsync(org, member, badKey), { poolLeftOut: true }, 'the async write says so too');
  assert.equal('pool' in bs.readState(org, member).state, false, 'a naming key that is not 32 bytes: left out too');
});

test('sanity: chunkName under the pool key is deterministic and keyed (the real check is the takeSnapshot test in backupsnapshot.test.js)', () => {
  const pool = bs.forEpoch({}, '9', { memberKeyId: MK });
  const piece = Buffer.from('the same chunk in week 41 and week 42');
  assert.equal(chunkName(pool.namingKey, piece), chunkName(pool.namingKey, Buffer.from(piece)));
  assert.notEqual(chunkName(pool.namingKey, piece), chunkName(crypto.randomBytes(32), piece));
});
