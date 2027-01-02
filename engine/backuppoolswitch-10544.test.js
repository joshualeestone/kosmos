'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#10544 poolswitch d1 (plan .claude/plans/poolswitch-10544.md section 7): the new module's own parts. S4 the
   probe over the shared fake relay, S3's otherEpoch answer of the probe itself and its two name-unknown checks, S9's round trips through the real state write and
   the precheck sealed rule, S11's constant and rotate's repeated period, S14 the gate and re-gate arithmetic. Nothing leaves the machine. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-poolswitch-10544-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
const bs = require('./backupstate');
const snap = require('./backupsnapshot');
const up = require('./backupupload');
const px = require('./backuppoolextend');
const ps = require('./backuppoolswitch');
const fake = require('../test-support/poolfake-10544');
up.allowHttpForTests(true);
test.after(() => fs.rmSync(SANDBOX, { recursive: true, force: true }));

const MK = 'ab'.repeat(16);
const DAY = 86400 * 1000, WEEK = 7 * DAY;

/* ---- S4 ---- */
test('S4 the probe spends nothing: two probes, one /extend and one pool-head each, fresh unknown 64-hex names, no grant, no PUT', async () => {
  const b = await fake.bucket();
  try {
    const c = fake.coordinator(b, { owner: 'o1/m1', epoch: 1 });
    const names = [];
    for (let run = 0; run < 2; run++) {
      const before = c.calls.length;
      const r = await ps.probe(c.macRequest, { owner: 'o1/m1', epoch: '1', bucket: null });
      assert.equal(r.admit, true, `premise: probe ${run} reached both routes and admitted`);
      const mine = c.calls.slice(before);
      assert.deepEqual(mine.map(([route]) => route), [up.EXTEND_ROUTE, up.POOL_HEAD_ROUTE], 'exactly one /extend then one pool-head, no grant route');
      assert.equal(mine[0][1].names.length, 1);
      assert.deepEqual(mine[1][1].names, mine[0][1].names, 'the same name to both routes');
      names.push(mine[0][1].names[0]);
    }
    for (const n of names) assert.match(n, /^[0-9a-f]{64}$/);
    assert.notEqual(names[0], names[1], 'a fresh name each probe');
    assert.ok(!c.routes().includes(up.GRANT_ROUTE), 'no grant request');
    assert.equal(b.seen.length, 0, 'the bucket saw nothing');
  } finally { await b.close(); }
});

/* ---- S11's constant ---- */
test('S11 POOL_TABLE_LOAD_MAX is a positive safe integer', () => {
  assert.ok(Number.isSafeInteger(ps.POOL_TABLE_LOAD_MAX) && ps.POOL_TABLE_LOAD_MAX > 0);
});

/* ---- S9's round trips ---- */
let rt = 0;
async function roundTrip(block) {
  rt += 1;
  const org = `rt${rt}`, member = `rm${rt}`;
  await bs.writeStateAsync(org, member, { job: {}, periods: [] });
  const ino0 = fs.lstatSync(bs.fileFor(org, member), { bigint: true }).ino;
  await bs.writeStateAsync(org, member, { job: {}, periods: [], pool: block });
  const ino1 = fs.lstatSync(bs.fileFor(org, member), { bigint: true }).ino;
  assert.notEqual(ino1, ino0, 'premise: the file was written again (a new file renamed in)');
  const read = await bs.readStateAsync(org, member);
  assert.equal(read.ok, true);
  return read.state.pool;
}
const L = '2026-W41';
const base = (over) => Object.assign(bs.forEpoch({}, '1', { memberKeyId: MK }), { runStarted: { period: L, started: Date.UTC(2026, 9, 6), kind: 'run' } }, over || {});
const apOf = (over) => Object.assign({ bucketPrefix: null, demoted: 0 }, over || {});
const NOW = Date.UTC(2026, 9, 7, 12);
const ROWS = [
  ['complete', {}], ['unchanged', {}], ['precheck', {}], ['precheck staleIndex', {}, 'precheck', true], ['choice', {}],
  ['access', {}], ['breaker', {}], ['poolOff', {}], ['poolLists', {}], ['rotate', {}], ['moved bucket', { moved: 'bucket' }, 'moved'],
  ['moved epoch', { moved: 'epoch' }, 'moved'], ['newPeriod', {}], ['budget', { bucketPrefix: 'h/bucket/' }], ['failed', {}],
];
test('S9 every ending round-trips through the real state write with rotationOwed null, and so do rotate and consumeLeftover', async () => {
  for (const [label, ap, endName, stale] of ROWS) {
    const end = endName || label;
    const { block } = ps.endedBlock(base(), { period: L, end, answer: apOf(ap), staleIndex: !!stale, nowMs: NOW });
    const back = await roundTrip(block);
    assert.equal(back.rotationOwed, null, `${label}: no rotation owed after the write`);
    assert.deepEqual(back, Object.assign({}, block, { namingKey: back.namingKey }), `${label}: read back as written`);
    assert.ok(back.namingKey.equals(block.namingKey), `${label}: the naming key read back`);
  }
  const r = ps.rotate(base({ rotations: ['2026-W39'] }), { period: L, nowMs: NOW });
  const rb = await roundTrip(r);
  assert.deepEqual(rb, Object.assign({}, r, { namingKey: rb.namingKey }));
  assert.equal(rb.rotationOwed, null);
  const cl = ps.consumeLeftover(base());
  const cb = await roundTrip(cl);
  assert.deepEqual(cb, Object.assign({}, cl, { namingKey: cb.namingKey }));
  assert.equal(cb.rotationOwed, null);
});

/* ---- S14 ---- */
const MAXF = snap.MAX_FILE, KEYLEN = 60;
const Lw = snap.MAX_KEY_LEN, NL = snap.CHUNK_NAME_LEN;
const upper = (f) => { const n = snap.chunksMax(f, MAXF); return { objects: n, bytes: f.size > MAXF ? 0 : snap.sealedMax(2 * f.size) + n * 4148 }; };
const shapeOf = (f, n, len) => { const pj = Buffer.byteLength(JSON.stringify(f.path)); return f.size > MAXF ? 2 * pj + 1024 : 2 * pj + 1024 + n * (NL + 3) + n * (NL + 6 + len); };
const file = (p, size) => ({ path: p, size, dev: 1, ino: 2, mtimeNs: '1', ctimeNs: '2' });
const proved = (f, chunks, sealedBytes, allProved = true) => ({ path: f.path, predicted: true, skipped: false, chunks, sealedBytes, names: [], allProved, shortNames: [] });
const unpred = (f) => ({ path: f.path, predicted: false, skipped: false, chunks: null, sealedBytes: null, names: null, allProved: false, shortNames: [] });
const skippedRow = (f) => ({ path: f.path, predicted: true, skipped: true, chunks: 0, sealedBytes: 0, names: [], allProved: true, shortNames: [] });
const viewOf = (files, predictions, over) => Object.assign({ files, predictions, skipped: [], skippedExtra: 0, maxFile: MAXF, keyLen: KEYLEN, extendNames: [] }, over || {});
/* The figures 4.6 states, computed here from the primitives, independent of the module's running sums. */
function expected(v) {
  let wO = 0, wB = 0, xO = 0, xB = 0, listed = 0, sP = 1024, sW = 1024;
  for (const s of v.skipped) { sP += snap.entryBytes(s); sW += snap.entryBytes(s); }
  v.files.forEach((f, i) => {
    const row = v.predictions[i], u = upper(f);
    const pred = row.predicted;
    const known = !pred ? u : row.skipped ? { objects: 0, bytes: 0 } : { objects: row.chunks, bytes: row.sealedBytes };
    wO += known.objects; wB += known.bytes;
    if (!pred || !row.allProved) { xO += 2 * u.objects; xB += 2 * u.bytes; }
    const n = pred ? (row.skipped ? 0 : row.chunks) : snap.chunksMax(f, MAXF);
    listed += n; sP += shapeOf(f, n, v.keyLen); sW += shapeOf(f, n, Lw);
  });
  const mP = snap.sealedMax(sP), mW = snap.sealedMax(sW);
  return { worstCase: { objects: xO + 2 * v.extendNames.length + 2 * listed + 8, bytes: xB + 8 * mP }, weeklyCost: { objects: wO + 8, bytes: wB + 8 * mW }, mP, mW };
}
const sum = (a, b) => ({ objects: a.objects + b.objects, bytes: a.bytes + b.bytes });
const MB = 2 ** 20;
const mixed = () => {
  const fs_ = [file('a/known.txt', 3 * MB), file('a/notproved.txt', 2 * MB), file('a/new.txt', MB), file('a/skip.bin', 5), file('a/big.iso', MAXF + 1)];
  const rows = [proved(fs_[0], 3, 3 * MB + 9000), proved(fs_[1], 2, 2 * MB + 7000, false), unpred(fs_[2]), skippedRow(fs_[3]), unpred(fs_[4])];
  return viewOf(fs_, rows, { skipped: [{ path: 'a/left.bin', why: 'a file that could not be read' }], extendNames: ['11'.repeat(32), '22'.repeat(32), '33'.repeat(32)] });
};

test('S14 the gate answers exactly the stated figures over a mixed tree (8 bounds, the replay, extendNames once, skipped 0, unpredicted UPPER)', () => {
  const v = mixed();
  const e = expected(v);
  assert.ok(e.mW > e.mP, 'premise: the fallback manifest bound is above the pool one in bytes');
  const a = ps.gateFor({ remaining: { objects: 1e9, bytes: 2 ** 50 } }).poolGate(v);
  assert.equal(a.go, true);
  assert.deepEqual(a.worstCase, e.worstCase);
  assert.deepEqual(a.weeklyCost, e.weeklyCost);
  assert.deepEqual(a.remaining, { objects: 1e9, bytes: 2 ** 50 });
});
test('S14 boundary, bytes arm: remaining bytes at worstCase + weeklyCost admits; one byte less refuses', () => {
  const v = mixed();
  const e = expected(v);
  const fit = sum(e.worstCase, e.weeklyCost);
  assert.equal(ps.gateFor({ remaining: { objects: fit.objects + 1000, bytes: fit.bytes } }).poolGate(v).go, true, 'an exact fit in bytes admits');
  assert.deepEqual(ps.gateFor({ remaining: { objects: fit.objects + 1000, bytes: fit.bytes - 1 } }).poolGate(v), { go: false }, 'one byte less refuses');
});
test('S14 boundary, objects twin: remaining at worstCase + weeklyCost in both units admits; one object less (bytes exact) refuses', () => {
  const v = mixed();
  const e = expected(v);
  const fit = sum(e.worstCase, e.weeklyCost);
  assert.equal(ps.gateFor({ remaining: fit }).poolGate(v).go, true, 'an exact fit in both units admits');
  assert.deepEqual(ps.gateFor({ remaining: { objects: fit.objects - 1, bytes: fit.bytes } }).poolGate(v), { go: false }, 'one object less refuses');
});
test('S14 the fallback manifest bound: weeklyCost is KNOWN + 8 x M_weekly and worstCase\'s manifest term is 8 x M_pool, exactly', () => {
  const fl = [file('b/1.txt', 4 * MB), file('b/2.txt', 4 * MB)];
  const v = viewOf(fl, [proved(fl[0], 4, 4 * MB + 100), proved(fl[1], 5, 4 * MB + 200)]);
  const e = expected(v);
  assert.ok(e.mW > e.mP, 'premise: M_weekly above M_pool in bytes');
  const a = ps.gateFor({ remaining: { objects: 1e9, bytes: 2 ** 50 } }).poolGate(v);
  assert.equal(a.weeklyCost.bytes, 8 * MB + 300 + 8 * e.mW);
  assert.equal(a.worstCase.bytes, 8 * e.mP, 'all proved: only the manifest term in bytes');
  assert.equal(a.worstCase.objects, 2 * 9 + 8, 'the listed names twice plus 8 bounds');
});
test('S14 70 percent: an all-proved tree whose known cost is 70 percent of the byte remaining is admitted; the same tree unpredicted is not', () => {
  const fl = Array.from({ length: 6 }, (_, i) => file(`c/${i}.dat`, 8 * MB));
  const rowsP = fl.map((f) => proved(f, 8, 8 * MB + 4096));
  const v = viewOf(fl, rowsP);
  const knownBytes = fl.length * (8 * MB + 4096);
  const rem = { objects: 100000, bytes: Math.ceil(knownBytes / 0.7) };
  assert.equal(ps.gateFor({ remaining: rem }).poolGate(v).go, true);
  assert.deepEqual(ps.gateFor({ remaining: rem }).poolGate(viewOf(fl, fl.map(unpred))), { go: false });
});
test('S14 not all proved: a predicted row with allProved false adds exactly 2 x UPPER to worstCase and its KNOWN to weeklyCost', () => {
  const f = file('d/x.txt', 2 * MB);
  const u = upper(f), known = { objects: 2, bytes: 2 * MB + 50 };
  assert.ok(known.objects < u.objects && known.bytes < u.bytes, 'premise: KNOWN strictly below UPPER in both units');
  const g = (allProved) => ps.gateFor({ remaining: { objects: 1e9, bytes: 2 ** 50 } }).poolGate(viewOf([f], [proved(f, known.objects, known.bytes, allProved)]));
  const yes = g(true), no = g(false);
  assert.deepEqual({ objects: no.worstCase.objects - yes.worstCase.objects, bytes: no.worstCase.bytes - yes.worstCase.bytes }, { objects: 2 * u.objects, bytes: 2 * u.bytes });
  assert.deepEqual(no.weeklyCost, yes.weeklyCost);
  assert.equal(yes.weeklyCost.objects, known.objects + 8);
});

/* The re-gate arms, over one predicted row whose KNOWN is below its UPPER, beside a second file left alone. */
function regateRig(allProved) {
  const f = file('e/x.txt', 2 * MB), o = file('e/other.txt', MB);
  const u = upper(f);
  const row = proved(f, 2, 2 * MB + 50, allProved);
  const v = viewOf([f, o], [row, proved(o, 1, MB + 10)]);
  const pair = ps.gateFor({ remaining: { objects: 1e9, bytes: 2 ** 50 } });
  const g = pair.poolGate(v);
  assert.equal(g.go, true);
  assert.ok(row.chunks < u.objects && row.sealedBytes < u.bytes, 'premise: KNOWN strictly below UPPER');
  // The manifest bounds after the row's chunk count moves to chunksMax.
  const vUp = viewOf([f, o], [unpred(f), proved(o, 1, MB + 10)]);
  const eUp = expected(vUp), e0 = expected(v);
  const rg = (demoted) => pair.poolRegate({ phase: 'walk', demoted, asked: 0, remaining: null, chargeAtRemaining: null, charge: { objects: 0, bytes: 0 } });
  return { f, u, row, g, rg, dMW: eUp.mW - e0.mW, dMP: eUp.mP - e0.mP, dN: u.objects - row.chunks };
}
const diff = (a, b) => ({ objects: a.objects - b.objects, bytes: a.bytes - b.bytes });
test('S14 re-gate: a names demotion with allProved false re-prices weeklyCost by UPPER - KNOWN plus 8 x the M_weekly rise; worstCase only by the names and M_pool', () => {
  const r = regateRig(false);
  assert.ok(r.dMW > r.dMP && r.dMP > 0, 'premise: the bounds rise, M_weekly by more');
  const a = r.rg([{ path: r.f.path, row: r.row, kind: 'names', allProved: false }]);
  assert.equal(a.go, true);
  assert.deepEqual(diff(a.weeklyCost, r.g.weeklyCost), { objects: r.u.objects - r.row.chunks, bytes: r.u.bytes - r.row.sealedBytes + 8 * r.dMW });
  assert.deepEqual(diff(a.worstCase, r.g.worstCase), { objects: 2 * r.dN, bytes: 8 * r.dMP });
  // And through the real roomLeft: a remaining that fits the gate's totals but not the re-priced ones ends the run.
  const rem = sum(r.g.worstCase, r.g.weeklyCost);
  const zero = { objects: 0, bytes: 0 };
  assert.equal(px.roomLeft(rem, zero, zero, r.g.worstCase, r.g.weeklyCost), true, 'premise: the gate\'s figure fits');
  assert.equal(px.roomLeft(rem, zero, zero, a.worstCase, a.weeklyCost), false, 'the re-priced figure does not: the run ends budget at this re-gate');
});
test('S14 re-gate: names with allProved true rises both; pass raises worstCase by 2 x UPPER only; pass then names counts it once; names twice changes nothing', () => {
  let r = regateRig(true);
  let a = r.rg([{ path: r.f.path, row: r.row, kind: 'names', allProved: true }]);
  assert.deepEqual(diff(a.worstCase, r.g.worstCase), { objects: 2 * r.dN + 2 * r.u.objects, bytes: 8 * r.dMP + 2 * r.u.bytes });
  assert.deepEqual(diff(a.weeklyCost, r.g.weeklyCost), { objects: r.u.objects - r.row.chunks, bytes: r.u.bytes - r.row.sealedBytes + 8 * r.dMW });
  const again = r.rg([{ path: r.f.path, row: r.row, kind: 'names', allProved: true }]);
  assert.deepEqual(again, a, 'the same names path twice: the second changes nothing');
  r = regateRig(true);
  a = r.rg([{ path: r.f.path, row: r.row, kind: 'pass' }]);
  assert.deepEqual(diff(a.worstCase, r.g.worstCase), { objects: 2 * r.u.objects, bytes: 2 * r.u.bytes });
  assert.deepEqual(a.weeklyCost, r.g.weeklyCost, 'a pass demotion leaves weeklyCost');
  const b = r.rg([{ path: r.f.path, row: r.row, kind: 'names', allProved: true }]);
  assert.deepEqual(diff(b.worstCase, r.g.worstCase), { objects: 2 * r.dN + 2 * r.u.objects, bytes: 8 * r.dMP + 2 * r.u.bytes }, 'pass then names: 2 x UPPER once');
  assert.deepEqual(diff(b.weeklyCost, r.g.weeklyCost), { objects: r.u.objects - r.row.chunks, bytes: r.u.bytes - r.row.sealedBytes + 8 * r.dMW }, 'and weeklyCost still raised');
});
test('S14 re-gate: a demoted path not in the gate\'s view answers go false', () => {
  const r = regateRig(true);
  assert.deepEqual(r.rg([{ path: 'not/there.txt', row: r.row, kind: 'pass' }]), { go: false });
});
test('S14 re-gate: a demotion of a kind the snapshot does not emit answers go false; pass and names on the same rig go on (the control)', () => {
  const r = regateRig(true);
  assert.deepEqual(r.rg([{ path: r.f.path, row: r.row, kind: 'other' }]), { go: false });
  assert.equal(regateRig(true).rg([{ path: r.f.path, row: r.row, kind: 'pass' }]).go, true, 'CONTROL: a pass demotion goes on');
  assert.equal(regateRig(true).rg([{ path: r.f.path, row: r.row, kind: 'names', allProved: true }]).go, true, 'CONTROL: a names demotion goes on');
});
test('S14 re-gate: a names demotion of a row claiming more bytes than its UPPER cannot lower weeklyCost (the max(0, UPPER - KNOWN) floor)', () => {
  const f = file('g/x.txt', 2 * MB), o = file('g/other.txt', MB);
  const u = upper(f);
  const row = proved(f, 2, u.bytes + 5000, false);
  assert.ok(row.sealedBytes > u.bytes && row.chunks < u.objects, 'premise: KNOWN above UPPER in bytes, below it in objects');
  const v = viewOf([f, o], [row, proved(o, 1, MB + 10)]);
  const pair = ps.gateFor({ remaining: { objects: 1e9, bytes: 2 ** 50 } });
  const g = pair.poolGate(v);
  assert.equal(g.go, true);
  const dMW = expected(viewOf([f, o], [unpred(f), proved(o, 1, MB + 10)])).mW - expected(v).mW;
  const a = pair.poolRegate({ phase: 'walk', demoted: [{ path: f.path, row, kind: 'names', allProved: false }], asked: 0, remaining: null, chargeAtRemaining: null, charge: { objects: 0, bytes: 0 } });
  assert.equal(a.go, true);
  assert.deepEqual(diff(a.weeklyCost, g.weeklyCost), { objects: u.objects - row.chunks, bytes: 8 * dMW }, 'the file\'s bytes stay at KNOWN; only the manifest bound rises');
});

/* ---- the probe's otherEpoch answer ---- */
test('S3 the probe answers otherEpoch for an /extend answer in another epoch, and sends no pool-head; the same answer in the run\'s epoch admits (the control)', async () => {
  const stub = (epoch) => {
    const calls = [];
    const macRequest = async (m, route, body) => {
      calls.push(route);
      if (route === up.EXTEND_ROUTE) return { ok: true, data: { epoch, period: L, extensions: [], unknown: body.names.slice(), remaining: { objects: 1000, bytes: 2 ** 40 } } };
      if (route === up.POOL_HEAD_ROUTE) return { ok: true, data: { epoch, heads: [], unknown: body.names.slice() } };
      throw new Error(`unexpected route ${route}`);
    };
    return { macRequest, calls };
  };
  const other = stub(2);
  assert.deepEqual(await ps.probe(other.macRequest, { owner: 'o1/m1', epoch: '1', bucket: null }), { otherEpoch: true });
  assert.deepEqual(other.calls, [up.EXTEND_ROUTE], 'no pool-head');
  const same = stub(1);
  const ok = await ps.probe(same.macRequest, { owner: 'o1/m1', epoch: '1', bucket: null });
  assert.equal(ok.admit, true, 'CONTROL: the run\'s own epoch admits');
  assert.deepEqual(same.calls, [up.EXTEND_ROUTE, up.POOL_HEAD_ROUTE]);
});

/* ---- the probe's "name unknown" checks, over stubbed asks (code round 2 NIT 2) ---- */
test('S3 the probe answers weekly when /extend or pool-head does not list its name unknown; both listing it admits (the control)', async () => {
  const realExtend = up.askExtend, realHead = up.askPoolHead;
  const extendOk = (unknownIt) => async (m, names) => ({ ok: true, remaining: { objects: 10, bytes: 10 }, period: L, unknown: new Set(unknownIt ? names : []), extensions: new Map() });
  const headOk = (unknownIt) => async (m, names) => ({ ok: true, heads: unknownIt ? new Map() : new Map([[names[0], { key: 'k', url: 'u' }]]), unknown: new Set(unknownIt ? names : []) });
  const arm = async (ext, head) => { up.askExtend = ext; up.askPoolHead = head; try { return await ps.probe(async () => { throw new Error('no route'); }, { owner: 'o1/m1', epoch: '1', bucket: null }); } finally { up.askExtend = realExtend; up.askPoolHead = realHead; } };
  let heads = 0;
  const countingHead = (unknownIt) => async (...a) => { heads += 1; return headOk(unknownIt)(...a); };
  const x = await arm(extendOk(false), countingHead(true));
  assert.equal(x.weekly, true); assert.equal(x.because, 'the extend probe did not answer its name unknown');
  assert.equal(heads, 0, 'no pool-head after an /extend that did not list the name unknown');
  const h = await arm(extendOk(true), headOk(false));
  assert.equal(h.weekly, true); assert.equal(h.because, 'the pool-head probe did not answer its name unknown');
  const ok = await arm(extendOk(true), headOk(true));
  assert.equal(ok.admit, true, 'CONTROL: both list the name unknown');
});

/* ---- two backstops no run reaches (code round 2 NIT 4) ---- */
test('S11 rotate in a period already rotated: the period listed once, and no breaker from itself', () => {
  const r = ps.rotate(base({ rotations: [L] }), { period: L, nowMs: NOW });
  assert.deepEqual(r.rotations, [L]);
  assert.equal(r.poolOffUntil, null, 'the period itself is not another rotation');
  const c = ps.rotate(base({ rotations: ['2026-W39'] }), { period: L, nowMs: NOW });
  assert.equal(c.poolOffUntil, NOW + 28 * DAY, 'CONTROL: another period inside 8 weeks trips the breaker');
});
test('S9 a precheck answer with demoted names keeps sealed; a failed one deletes it (the control)', () => {
  assert.equal(ps.endedBlock(base(), { period: L, end: 'precheck', answer: apOf({ demoted: 2 }), nowMs: NOW }).deleteSealed, false);
  assert.equal(ps.endedBlock(base(), { period: L, end: 'failed', answer: apOf({ demoted: 2 }), nowMs: NOW }).deleteSealed, true, 'CONTROL');
});
