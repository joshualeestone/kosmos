'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
// kosmos#10544 poolup (plan 5.23, section 1): the pool block's own fields in the backup state. Every field round-trips;
// a bad non-key field never costs the block (it reads or writes null and sets rotationOwed); a bad key field never
// fails a write; an older build's block reads as legacy; forEpoch and withPool keep the block whole, and a new epoch
// carries everything but the key and the bucket.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-poolstate-10544-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
const bs = require('./backupstate');
test.after(() => fs.rmSync(SANDBOX, { recursive: true, force: true }));

const MK = 'ab'.repeat(16), MK2 = 'cd'.repeat(16), TK = 'ef'.repeat(16);
let n = 0;
const ids = () => { n += 1; return [`o${n}`, `m${n}`]; };

/* A block with every field set to a real value. */
function fullPool(epoch = '4', memberKeyId = MK) {
  return Object.assign(bs.forEpoch({}, epoch, { memberKeyId }), {
    bucket: 'kosmos-backup-test/org1/acct1/4/pool',
    tableKeyId: TK,
    marks: [
      { period: '2026-W52', weekly: 'choice', weeklyByChoice: true, poolListsUsedUp: null, fillDone: true },
      { period: '2026-W53', weekly: null, weeklyByChoice: null, poolListsUsedUp: true, fillDone: null },
    ],
    rotations: ['2026-W40', '2026-W51'],
    runStarted: { period: '2026-W53', started: 1_798_000_000_000, kind: 'fill' },
    weeklyTable: { period: '2026-W53' },
    rotationOwed: null,
    poolOffUntil: 1_799_000_000_000,
    accessFaultSince: 1_797_000_000_000,
  });
}
const rawOf = (org, member) => JSON.parse(fs.readFileSync(bs.fileFor(org, member), 'utf8'));
const putRaw = (org, member, raw) => fs.writeFileSync(bs.fileFor(org, member), JSON.stringify(raw), { mode: 0o600 });
const fields = (p) => Object.fromEntries(bs.POOL_FIELDS.map((k) => [k, p[k]]));

test('every pool field is written and read back, sync and async, marks and rotations newest first', async () => {
  const [org, member] = ids();
  const pool = fullPool();
  bs.writeState(org, member, bs.withPool({ job: {}, periods: [] }, pool));
  const want = Object.assign(fields(pool), {
    marks: [pool.marks[1], pool.marks[0]],       // newest first
    rotations: ['2026-W51', '2026-W40'],
  });
  for (const r of [bs.readState(org, member), await bs.readStateAsync(org, member)]) {
    assert.equal(r.ok, true);
    assert.deepEqual(fields(r.state.pool), want);
    assert.equal('legacy' in r.state.pool, false, 'a block this build wrote is not legacy');
    assert.ok(r.state.pool.namingKey.equals(pool.namingKey));
  }
  const [orgA, memberA] = ids();
  await bs.writeStateAsync(orgA, memberA, bs.withPool({ job: {}, periods: [] }, pool));
  assert.deepEqual(fields(bs.readState(orgA, memberA).state.pool), want, 'the async write keeps every field too');
});

test('a malformed non-key field reads null and sets rotationOwed, and the block and its other fields survive', () => {
  const bad = {
    bucket: '', tableKeyId: 'xyz', marks: [{ period: '2026-W99' }], rotations: ['not a week'],
    runStarted: { period: '2026-W53', started: 1, kind: 'walk' }, weeklyTable: { period: 7 },
    rotationOwed: false, poolOffUntil: -1, accessFaultSince: 1.5,
  };
  assert.deepEqual(Object.keys(bad).sort(), bs.POOL_FIELDS.slice().sort(), 'every field is tried');
  for (const k of bs.POOL_FIELDS) {
    const [org, member] = ids();
    bs.writeState(org, member, bs.withPool({ job: {}, periods: [] }, fullPool()));
    const raw = rawOf(org, member);
    raw.pool[k] = bad[k];
    putRaw(org, member, raw);
    const r = bs.readState(org, member);
    assert.equal(r.ok, true, k);
    assert.ok(r.state.pool, `${k}: the block is kept`);
    if (k !== 'rotationOwed') assert.equal(r.state.pool[k], null, `${k} reads null`);
    assert.equal(r.state.pool.rotationOwed, true, `${k}: rotation owed`);
    for (const other of bs.POOL_FIELDS) {
      if (other === k || other === 'rotationOwed') continue;
      assert.notEqual(r.state.pool[other], null, `${k}: ${other} survived`);
    }
  }
  // CONTROL: the same block unchanged reads with no rotation owed.
  const [org, member] = ids();
  bs.writeState(org, member, bs.withPool({ job: {}, periods: [] }, fullPool()));
  assert.equal(bs.readState(org, member).state.pool.rotationOwed, null);
});

test('a stored list longer than 8, or marks repeating a period, do not validate', () => {
  const weeks = Array.from({ length: 9 }, (_, i) => `2026-W${String(40 + i).padStart(2, '0')}`);
  const mark = (period) => ({ period, weekly: null, weeklyByChoice: null, poolListsUsedUp: null, fillDone: null });
  for (const [k, v] of [['rotations', weeks], ['marks', weeks.map(mark)], ['marks', [mark('2026-W50'), mark('2026-W50')]]]) {
    const [org, member] = ids();
    bs.writeState(org, member, bs.withPool({ job: {}, periods: [] }, fullPool()));
    const raw = rawOf(org, member);
    raw.pool[k] = v;
    putRaw(org, member, raw);
    const p = bs.readState(org, member).state.pool;
    assert.equal(p[k], null, `${k} (${v.length})`);
    assert.equal(p.rotationOwed, true);
  }
});

test('a write keeps only the newest 8 marks and rotations, and the result reads back', () => {
  const [org, member] = ids();
  const weeks = Array.from({ length: 11 }, (_, i) => `2026-W${String(40 + i).padStart(2, '0')}`);
  const pool = Object.assign(fullPool(), {
    rotations: weeks.slice(),
    marks: weeks.map((period) => ({ period, weekly: 'failure', weeklyByChoice: null, poolListsUsedUp: null, fillDone: null })),
  });
  bs.writeState(org, member, bs.withPool({ job: {}, periods: [] }, pool));
  const p = bs.readState(org, member).state.pool;
  const newest = weeks.slice(3).reverse();
  assert.deepEqual(p.rotations, newest);
  assert.deepEqual(p.marks.map((m) => m.period), newest);
  assert.equal(p.rotationOwed, null, 'trimming is not a fault');
});

test('a bad non-key field in memory is written null with rotationOwed, and the rest of the write goes ahead', () => {
  const [org, member] = ids();
  const pool = Object.assign(fullPool(), { poolOffUntil: 'soon' });
  bs.writeState(org, member, bs.withPool({ job: {}, periods: [] }, pool));
  const raw = rawOf(org, member);
  assert.equal(raw.pool.poolOffUntil, null);
  assert.equal(raw.pool.rotationOwed, true);
  assert.equal(raw.pool.tableKeyId, TK, 'the other fields are written');
  // CONTROL: the same block with a good value writes it and owes nothing.
  bs.writeState(org, member, bs.withPool({ job: {}, periods: [] }, fullPool()));
  assert.equal(rawOf(org, member).pool.poolOffUntil, 1_799_000_000_000);
  assert.equal(rawOf(org, member).pool.rotationOwed, null);
});

test('an older build\'s block (no poolup fields) reads as legacy with every field null, and legacy is never written', () => {
  const [org, member] = ids();
  const pool = fullPool();
  bs.writeState(org, member, bs.withPool({ job: {}, periods: [] }, pool));
  const raw = rawOf(org, member);
  for (const k of bs.POOL_FIELDS) delete raw.pool[k];
  putRaw(org, member, raw);
  const p = bs.readState(org, member).state.pool;
  assert.equal(p.legacy, true);
  for (const k of bs.POOL_FIELDS) assert.equal(p[k], null, k);
  assert.ok(p.namingKey.equals(pool.namingKey), 'the key is kept');
  // One field missing is enough.
  const [org2, member2] = ids();
  bs.writeState(org2, member2, bs.withPool({ job: {}, periods: [] }, pool));
  const raw2 = rawOf(org2, member2);
  delete raw2.pool.weeklyTable;
  putRaw(org2, member2, raw2);
  assert.equal(bs.readState(org2, member2).state.pool.legacy, true);
  assert.equal(bs.readState(org2, member2).state.pool.tableKeyId, TK, 'the present fields still read');
  // Written again, every field is present and the block is no longer legacy.
  bs.writeState(org, member, bs.readState(org, member).state);
  assert.equal('legacy' in rawOf(org, member).pool, false, 'legacy is in memory only');
  assert.equal('legacy' in bs.readState(org, member).state.pool, false);
});

test('forEpoch keeps a matching block whole, and as a copy', () => {
  const pool = fullPool('6');
  const state = bs.withPool({ job: {}, periods: [] }, pool);
  const kept = bs.forEpoch(state, '6', { memberKeyId: MK });
  assert.deepEqual(fields(kept), fields(pool));
  assert.ok(kept.namingKey.equals(pool.namingKey));
  kept.marks[0].fillDone = null;
  kept.rotations.push('2026-W01');
  assert.equal(state.pool.marks[0].fillDone, true, 'changing the answer leaves the state as it was');
  assert.equal(state.pool.rotations.length, 2);
  // withPool and a new-epoch forEpoch copy too (review a1 NIT 1).
  const placed = bs.withPool({ job: {}, periods: [] }, pool);
  placed.pool.marks[0].fillDone = null;
  assert.equal(pool.marks[0].fillDone, true, 'withPool copies the marks');
  const next = bs.forEpoch(state, '9', { memberKeyId: MK });
  next.marks[0].fillDone = null;
  next.runStarted.kind = 'run';
  assert.equal(state.pool.marks[0].fillDone, true, 'a new epoch copies the marks');
  assert.equal(state.pool.runStarted.kind, 'fill');
});

test('a value no cleaner can read (a Symbol) never fails the write: fields null, rotation owed', () => {
  const [org, member] = ids();
  bs.writeState(org, member, bs.withPool({ job: {}, periods: [] }, Object.assign(fullPool(), { tableKeyId: Symbol('x') })));
  const p = bs.readState(org, member).state.pool;
  assert.ok(p, 'the block was written');
  assert.equal(p.rotationOwed, true);
  assert.equal(p.tableKeyId, null);
  // Only that field: the breakers and history survive (review a1 round 2 W1).
  assert.equal(p.poolOffUntil, 1_799_000_000_000);
  assert.deepEqual(p.rotations, ['2026-W51', '2026-W40']);
  assert.equal(p.marks.length, 2);
  // A list whose sort throws is refused alone, too.
  const [o2, m2] = ids();
  bs.writeState(o2, m2, bs.withPool({ job: {}, periods: [] }, Object.assign(fullPool(), { rotations: [Symbol('a'), '2026-W40'] })));
  const p2 = bs.readState(o2, m2).state.pool;
  assert.equal(p2.rotations, null);
  assert.equal(p2.tableKeyId, TK);
});

test('a key field no regex can read (a Symbol member key id) leaves the block out and says so; a good write says not', () => {
  const [org, member] = ids();
  const r = bs.writeState(org, member, bs.withPool({ job: {}, periods: [] }, Object.assign(fullPool(), { memberKeyId: Symbol('k') })));
  assert.deepEqual(r, { poolLeftOut: true });
  assert.equal('pool' in bs.readState(org, member).state, false);
  assert.deepEqual(bs.writeState(org, member, bs.withPool({ job: {}, periods: [] }, fullPool())), { poolLeftOut: false });
  assert.deepEqual(bs.writeState(org, member, { job: {}, periods: [] }), { poolLeftOut: false }, 'no block: nothing left out');
});

test('non-string values never pass a pattern: an array tableKeyId or period, an object that cannot become a string', () => {
  for (const [k, v] of [['tableKeyId', ['ef'.repeat(16)]], ['rotations', [['2026-W40']]], ['weeklyTable', { period: ['2026-W40'] }],
    ['tableKeyId', { toString: 0, valueOf: 0 }]]) {
    const [org, member] = ids();
    bs.writeState(org, member, bs.withPool({ job: {}, periods: [] }, fullPool()));
    const raw = rawOf(org, member);
    raw.pool[k] = v;
    putRaw(org, member, raw);
    const r = bs.readState(org, member);
    assert.equal(r.ok, true, `${k}: the state still reads`);
    assert.equal(r.state.pool[k], null, `${k} reads null`);
    assert.equal(r.state.pool.rotationOwed, true);
  }
  // A stored member key id that is an array is a key field: the block is dropped, the state still reads.
  const [org, member] = ids();
  bs.writeState(org, member, bs.withPool({ job: {}, periods: [] }, fullPool()));
  const raw = rawOf(org, member);
  raw.pool.memberKeyId = [MK];
  putRaw(org, member, raw);
  assert.equal('pool' in bs.readState(org, member).state, false);
});

test('a mark written with only some of its keys keeps the list, its unset keys null', () => {
  const [org, member] = ids();
  const pool = Object.assign(fullPool(), { marks: [{ period: '2026-W53', fillDone: true }, { period: '2026-W52', weekly: 'failure' }] });
  bs.writeState(org, member, bs.withPool({ job: {}, periods: [] }, pool));
  const p = bs.readState(org, member).state.pool;
  assert.deepEqual(p.marks, [
    { period: '2026-W53', weekly: null, weeklyByChoice: null, poolListsUsedUp: null, fillDone: true },
    { period: '2026-W52', weekly: 'failure', weeklyByChoice: null, poolListsUsedUp: null, fillDone: null },
  ]);
  assert.equal(p.rotationOwed, null);
});

test('forEpoch for a new epoch makes a new key and no bucket, and carries every other field', () => {
  const pool = fullPool('6');
  const state = bs.withPool({ job: {}, periods: [] }, pool);
  const next = bs.forEpoch(state, '7', { memberKeyId: MK2 });
  assert.equal(next.epoch, '7');
  assert.equal(next.memberKeyId, MK2);
  assert.ok(!next.namingKey.equals(pool.namingKey), 'a new naming key');
  assert.equal(next.bucket, null, 'no bucket under the new key');
  const want = fields(pool);
  want.bucket = null;
  assert.deepEqual(fields(next), want, 'marks, rotations, breakers and tableKeyId carried');
  assert.equal(next.rotationOwed, null, 'a new epoch is not a rotation');
});

test('the same epoch under another member key carries the fields and owes a rotation', () => {
  const state = bs.withPool({ job: {}, periods: [] }, fullPool('6'));
  const next = bs.forEpoch(state, '6', { memberKeyId: MK2 });
  assert.equal(next.rotationOwed, true);
  assert.equal(next.tableKeyId, TK);
  assert.equal(next.bucket, null);
  // CONTROL: the same member key owes nothing.
  assert.equal(bs.forEpoch(state, '6', { memberKeyId: MK }).rotationOwed, null);
});

test('a first block has every field null, and withRun and withPeriod carry a whole block', () => {
  const first = bs.forEpoch({ job: {}, periods: [] }, '2', { memberKeyId: MK });
  for (const k of bs.POOL_FIELDS) assert.equal(first[k], null, k);
  const pool = fullPool('2');
  const p = { label: '2026-W41', namingKey: crypto.randomBytes(32), bucket: null, index: new Map() };
  const state = bs.withPool({ job: {}, periods: [p] }, pool);
  assert.deepEqual(fields(bs.withRun(state, p, { ok: true }).pool), fields(pool));
  assert.deepEqual(fields(bs.withPeriod(state, Object.assign({}, p, { label: '2026-W42' })).pool), fields(pool));
});

test('a field whose read throws (a getter) costs only that field, on write', () => {
  const [org, member] = ids();
  const bad = {};
  Object.defineProperty(bad, 'period', { enumerable: true, get() { throw new Error('boom'); } });
  // Placed by hand: withPool would copy the mark and meet the getter first.
  bs.writeState(org, member, { job: {}, periods: [], pool: Object.assign(fullPool(), { marks: [bad] }) });
  const p = bs.readState(org, member).state.pool;
  assert.equal(p.marks, null);
  assert.equal(p.rotationOwed, true);
  assert.equal(p.tableKeyId, TK, 'the other fields survive');
});

test('forEpoch refuses a member key id that is not a string, and a new block carries no legacy flag', () => {
  assert.throws(() => bs.forEpoch({}, '3', { memberKeyId: [MK] }), /member key id/);
  const legacyState = { job: {}, periods: [], pool: Object.assign(fullPool('3'), { legacy: true }) };
  assert.equal(bs.forEpoch(legacyState, '3', { memberKeyId: MK }).legacy, true, 'a kept block keeps it');
  assert.equal('legacy' in bs.forEpoch(legacyState, '4', { memberKeyId: MK }), false, 'a new block does not');
});
