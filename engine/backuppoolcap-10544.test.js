'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
// kosmos#10544 poolup (plan section 1): the name table's caps. The PROVED cap is applied by compaction (eviction keeps
// the seal as a candidate); the seal cap is counted, and the HEAD pass at it asks about the oldest seals.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-poolcap-10544-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
const bs = require('./backupstate');
const pt = require('./backuppooltable');
test.after(() => fs.rmSync(SANDBOX, { recursive: true, force: true }));

const MK = 'ab'.repeat(16);
let n = 0;
const ids = () => { n += 1; return [`o${n}`, `m${n}`]; };
const name = (i) => crypto.createHash('sha256').update(`name ${i}`).digest('hex');
const md5 = (i) => crypto.createHash('md5').update(`seal ${i}`).digest('hex');
const seal = (i, period = '2026-W52') => ({ md5: md5(i), size: 100 + i, period });
const block = () => bs.forEpoch({}, '4', { memberKeyId: MK });
const LOCK = 3_000_000_000_000;
const stat = (p, names) => ({ path: p, size: 10, mtimeNs: '1798000000000000000', ctimeNs: '1798000000000000001', ino: '1', scanKey: 'aa'.repeat(32), chunks: names.length, sealedBytes: 70, names });

/* A table with names 1..k, each sealed and proved, name i locked at LOCK + i (so 1 is the oldest lock). */
async function provedTable(k) {
  const [org, member] = ids();
  const b = block();
  const t = await pt.startTable(org, member, b);
  for (let i = 1; i <= k; i++) {
    await t.addSeal(name(i), seal(i));
    await t.prove(name(i), { md5: md5(i), size: 100 + i, lock: LOCK + i });
  }
  return { t, org, member, b };
}
const provedNames = (t) => [...t.names].filter(([, e]) => e.proved).map(([nm]) => nm).sort();

test('past the cap, a compaction evicts the oldest-lock PROVED entries and keeps each seal as a candidate', async () => {
  const { t, org, member, b } = await provedTable(5);
  await t.addSeal(name(1), seal(101, '2026-W53'));               // seals added after the proof (later PUTs) survive too
  await t.addSeal(name(1), seal(102, '2026-W53'));
  assert.deepEqual(await t.compact({ evict: { indexCap: 3 } }), { evicted: 2 });
  assert.deepEqual(provedNames(t), [name(3), name(4), name(5)].sort(), 'the two oldest locks were evicted');
  assert.deepEqual(t.names.get(name(1)).seals, [seal(101, '2026-W53'), seal(102, '2026-W53'), seal(1)], 'every seal kept, the proved one last');
  assert.deepEqual(t.names.get(name(2)).seals, [seal(2)], 'the seal is kept as a candidate');
  for (const i of [1, 2]) assert.equal(t.names.get(name(i)).proved, null);
  const back = await pt.loadTable(org, member, b);
  assert.deepEqual(provedNames(back), provedNames(t), 'on disk as in memory');
  for (const i of [1, 2, 3]) assert.deepEqual(back.names.get(name(i)), t.names.get(name(i)), `name(${i}) reloads as it is in memory`);
  // An evicted name can be proved again (a later run's extension or HEAD).
  assert.equal(await back.prove(name(1), { md5: md5(1), size: 101, lock: LOCK + 9 }), true);
  // CONTROL: at or under the cap, nothing is evicted; with no evict option, nothing either.
  assert.deepEqual(await back.compact({ evict: { indexCap: 4 } }), { evicted: 0 });
  assert.deepEqual(await back.compact(), { evicted: 0 });
  assert.equal((await back.counts()).proved, 4);
});

test('a name of the last manifest, the pending manifest or this run\'s predictions is never evicted; the next oldest goes instead', async () => {
  const { t, org, member, b } = await provedTable(6);
  t.setManifestNames([name(1)]);
  t.setPending({ names: [name(2)] });
  assert.deepEqual(await t.compact({ evict: { indexCap: 3, keepNames: new Set([name(3)]) } }), { evicted: 3 });
  assert.deepEqual(provedNames(t), [name(1), name(2), name(3)].sort(), 'the protected stay; 4, 5 and 6 are the oldest left');
  assert.deepEqual(provedNames(await pt.loadTable(org, member, b)), provedNames(t));
  // When too many are protected, fewer than the excess are evicted: the cap is never met by evicting a protected name.
  const { t: u } = await provedTable(3);
  assert.deepEqual(await u.compact({ evict: { indexCap: 0, keepNames: new Set([name(1), name(2), name(3)]) } }), { evicted: 0 });
  assert.equal((await u.counts()).proved, 3);
});

test('the cap grows by the distinct names the kept stat entries use, and pruned entries do not count', async () => {
  const { t } = await provedTable(5);
  t.setStat(stat('/a', [name(1), name(2)]));
  t.setStat(stat('/b', [name(2), name(9)]));                 // name(2) once; name(9) has no entry and still counts
  assert.deepEqual(await t.compact({ evict: { indexCap: 2 } }), { evicted: 0 }, 'cap 2 + 3 stat names = 5');
  assert.deepEqual(await t.compact({ evict: { indexCap: 1 } }), { evicted: 1 }, 'cap 1 + 3 DISTINCT names = 4 (name(2) counted once)');
  await t.prove(name(1), { md5: md5(1), size: 101, lock: LOCK + 1 });
  assert.deepEqual(await t.compact({ keepPaths: new Set(['/a']), evict: { indexCap: 2 } }), { evicted: 1 }, 'cap 2 + 2 once /b is pruned');
  assert.equal(t.names.get(name(1)).proved, null, 'the oldest lock');
});

test('equal locks break by name, so every run evicts the same entries', async () => {
  const [org, member] = ids();
  const t = await pt.startTable(org, member, block());
  for (const i of [7, 3, 5]) { await t.addSeal(name(i), seal(i)); await t.prove(name(i), { md5: md5(i), size: 100 + i, lock: LOCK }); }
  await t.compact({ evict: { indexCap: 2 } });
  const evicted = [7, 3, 5].map(name).filter((nm) => !t.names.get(nm).proved);
  assert.deepEqual(evicted, [[7, 3, 5].map(name).sort()[0]]);
});

test('an evict option that is not whole is refused before anything is written', async () => {
  const { t, org, member, b } = await provedTable(2);
  const before = fs.readFileSync(pt.fileFor(org, member));
  for (const bad of [{ indexCap: -1 }, { indexCap: 1.5 }, { indexCap: '2' }, {}, { indexCap: 1, keepNames: [name(1)] }, { indexCap: 1, keepNames: new Set([name(1).toUpperCase()]) }, true, 5, 'x', []]) {
    await assert.rejects(t.compact({ evict: bad }), TypeError);
  }
  assert.deepEqual(fs.readFileSync(pt.fileFor(org, member)), before);
  assert.equal((await pt.loadTable(org, member, b)).names.size, 2);
});

test('counts, the seal cap, and the names the HEAD pass asks about: no proof, oldest seal period first', async () => {
  const [org, member] = ids();
  const t = await pt.startTable(org, member, block());
  await t.addSeal(name(1), seal(1, '2026-W50'));
  await t.addSeal(name(1), seal(11, '2026-W40'));            // its oldest seal is W40
  await t.addSeal(name(2), seal(2, '2026-W45'));
  await t.addSeal(name(3), seal(3, '2026-W30'));
  await t.prove(name(3), { md5: md5(3), size: 103, lock: LOCK });   // proved: never offered,
  await t.addSeal(name(3), seal(33, '2026-W01'));                   // even with a later seal older than every other
  await t.addSeal(name(4), seal(4, '2026-W45'));
  assert.deepEqual(await t.counts(), { names: 4, proved: 1, seals: 6 });
  const order = [name(1), ...[name(2), name(4)].sort()];
  assert.deepEqual(await t.oldestSealNames(10), order);
  assert.deepEqual(await t.oldestSealNames(1), [name(1)]);
  assert.deepEqual(await t.oldestSealNames(0), []);
  await assert.rejects(t.oldestSealNames(-1), TypeError);
  assert.equal(pt.sealCapFor(10), 40);
  for (const bad of [undefined, -1, 1.5, '5', NaN]) assert.throws(() => pt.sealCapFor(bad), TypeError);
  // An `unknown` answer for a name is then a drop, which the next load keeps.
  assert.equal(await t.drop(name(1)), true);
  assert.deepEqual(await t.oldestSealNames(10), [name(2), name(4)].sort());
});

test('a large table is walked in turns: the event loop runs during counts, oldestSealNames and an evicting compaction', { timeout: 60000 }, async () => {
  const [org, member] = ids();
  const t = await pt.startTable(org, member, block());
  for (let i = 0; i < 12000; i++) {                            // memory only, as a load leaves it: no 12000 appends
    t.applySeal(name(i), seal(i));
    if (i % 2 === 0) t.applyProof(name(i), { md5: md5(i), size: 100 + i, lock: LOCK + i });   // half stay candidates
  }
  for (const [what, call] of [['counts', () => t.counts()], ['oldestSealNames', () => t.oldestSealNames(5)], ['compact', () => t.compact({ evict: { indexCap: 100 } })]]) {
    let turned = false;
    setImmediate(() => { turned = true; });
    await call();
    assert.equal(turned, true, `${what}: the loop turned before it finished (a walk that never yields ends first)`);
  }
  assert.equal((await t.counts()).proved, 100);
});

test('round 2: a skipped stat entry (no names) neither breaks an evicting compaction nor widens the cap', async () => {
  const { t, org, member, b } = await provedTable(3);
  const { names: _n, chunks: _c, sealedBytes: _s, ...bare } = stat('/a.zip', []);
  t.setStat(Object.assign(bare, { skipped: true }));
  assert.deepEqual(await t.compact({ evict: { indexCap: 2 } }), { evicted: 1 }, 'cap 2 + 0 names');
  assert.equal((await pt.loadTable(org, member, b)).stats.get('/a.zip').skipped, true, 'the entry is kept');
});

test('round 2: when the write of an evicting compaction fails, nothing is demoted in memory and the file is as it was', async () => {
  const { t, org, member, b } = await provedTable(3);
  const before = fs.readFileSync(pt.fileFor(org, member));
  const sw = require('./securewrite');
  const real = sw.writeSecret;
  sw.writeSecret = () => { throw Object.assign(new Error('disk full'), { code: 'ENOSPC' }); };
  try { await assert.rejects(t.compact({ evict: { indexCap: 1 } }), (e) => e.code === 'io'); } finally { sw.writeSecret = real; }
  assert.equal((await t.counts()).proved, 3, 'memory is not ahead of disk');
  assert.deepEqual(fs.readFileSync(pt.fileFor(org, member)), before);
  assert.deepEqual(await t.compact({ evict: { indexCap: 1 } }), { evicted: 2 }, 'control: the retry evicts');
  assert.equal((await pt.loadTable(org, member, b)).names.size, 3);
});

/* 12000 proved names in memory, as a load leaves them (no 12000 appends), name i locked at LOCK + i. */
async function bigTable() {
  const [org, member] = ids();
  const b = block();
  const t = await pt.startTable(org, member, b);
  for (let i = 0; i < 12000; i++) { t.applySeal(name(i), seal(i)); t.applyProof(name(i), { md5: md5(i), size: 100 + i, lock: LOCK + i }); }
  return { t, org, member, b };
}

test('round 1: a name set as protected while a compaction runs is never evicted, in memory or on disk', { timeout: 60000 }, async () => {
  for (const how of ['manifest', 'pending', 'keepNames']) {
    const { t, org, member, b } = await bigTable();
    await t.addSeal(name(0), seal(90000, '2026-W53'));             // a later seal on the name protected in time
    const keep = new Set();
    const compacting = t.compact({ evict: { indexCap: 100, keepNames: keep } });
    await new Promise((r) => setImmediate(r));                 // the walk has yielded at least once
    if (how === 'manifest') t.setManifestNames([name(0)]); else if (how === 'pending') t.setPending({ names: [name(0)] }); else keep.add(name(0));
    assert.deepEqual(await compacting, { evicted: 11899 }, 'one fewer: name(0), the oldest lock, was protected in time');
    assert.ok(t.names.get(name(0)).proved, `${how}: still proved in memory`);
    assert.deepEqual((await pt.loadTable(org, member, b)).names.get(name(0)), t.names.get(name(0)), `${how}: on disk as in memory, later seal included`);
    assert.ok(t.names.get(name(0)).proved, `${how}: proved`);
    assert.equal(t.names.get(name(1)).proved, null, 'control: the next oldest was evicted');
  }
});

test('round 5: a name added to keepNames in another form during a compaction is refused, nothing written', { timeout: 60000 }, async () => {
  const { t, org, member } = await bigTable();
  const before = fs.readFileSync(pt.fileFor(org, member));
  const keep = new Set();
  const compacting = t.compact({ evict: { indexCap: 100, keepNames: keep } });
  await new Promise((r) => setImmediate(r));
  keep.add(name(0).toUpperCase());
  await assert.rejects(compacting, TypeError);
  assert.deepEqual(fs.readFileSync(pt.fileFor(org, member)), before);
  assert.equal((await t.counts()).proved, 12000);
});

test('round 1: a stale table answers neither counts nor oldestSealNames', async () => {
  const { t, org, member, b } = await provedTable(2);
  const other = await pt.loadTable(org, member, b);
  await other.addSeal(name(9), seal(9));
  await assert.rejects(t.counts(), (e) => e.cause && e.cause.code === 'ESTALE');
  await assert.rejects(t.oldestSealNames(5), (e) => e.cause && e.cause.code === 'ESTALE');
  assert.deepEqual(await other.counts(), { names: 3, proved: 2, seals: 3 }, 'control: the current table answers');
});

test('round 1: the eviction walk itself yields (more turns with evict than without, on the same table)', { timeout: 60000 }, async () => {
  const turnsDuring = async (fn) => {
    let turns = 0, on = true;
    const tick = () => { if (on) { turns += 1; setImmediate(tick); } };
    setImmediate(tick);
    try { await fn(); } finally { on = false; }
    return turns;
  };
  const a = await bigTable();
  const plain = await turnsDuring(() => a.t.compact());
  const c = await bigTable();
  const evicting = await turnsDuring(() => c.t.compact({ evict: { indexCap: 100 } }));
  assert.ok(evicting >= plain + 4, `the victims walk and its selection yield too (${evicting} turns, ${plain} without)`);
});

test('round 1: a pending manifest whose names are not pool names is refused, not taken as protecting nothing', async () => {
  const { t } = await provedTable(1);
  for (const bad of [{ names: 'x' }, { names: [1] }, { names: ['NOTHEX'] }]) assert.throws(() => t.setPending(bad), TypeError);
  t.setPending({ names: [name(1)], manifestKey: 'k' });
  t.setPending({ manifestKey: 'k' });                          // no names yet: allowed
  t.setPending(null);
});
