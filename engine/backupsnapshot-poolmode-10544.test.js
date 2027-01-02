'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#10544 poolup slice c2c: pool mode inside takeSnapshot (plan .claude/plans/poolmode-10544.md), through its
 * seams: the refusals, the pre-checks, the gate and re-gate hooks, the answer's pool field, the endings. The extend
 * pass and storeBatch are stood in for by deps.poolExtendPass and deps.poolStoreBatch here; the end-to-end file
 * (backupsnapshot-poolmode2-10544.test.js) runs the real ones against the shared fake relay and bucket.
 * A loaded known-secrets set is a premise (plan "Checks to write"): the first test is its control. */
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-poolmode-10544-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
const bs = require('./backupstate');
const pt = require('./backuppooltable');
const bf = require('./backupformat');
const { hpkeKeyPair } = require('./hpke');
const sm = require('./secretmask');
const snap = require('./backupsnapshot');
const pp = require('./backuppoolpredict');
const px = require('./backuppoolextend');
test.after(() => fs.rmSync(SANDBOX, { recursive: true, force: true }));
sm.setKnownSecrets(['a-known-secret-for-poolmode-10544-Vb7q']);

const DAY = 86400 * 1000, WEEK = 7 * DAY, MONDAY = Date.UTC(1970, 0, 5);
const AHEAD = () => Date.now() + 10_000;   // a statClock past every stamp this file writes (c2b's AHEAD)
// One clock reading per test (review round 13 N5): PERIOD, FLOOR() and keys()'s period all come from it.
let T0 = Date.now(), PERIOD = snap.periodOf(T0);
test.beforeEach(() => { T0 = Date.now(); PERIOD = snap.periodOf(T0); });
// backupsnapshot's manifestLockAt: the period's end + 30 days + 15 minutes (the floor both callees get).
const lockAt = (t) => MONDAY + (Math.floor((t - MONDAY) / WEEK) + 1) * WEEK + 30 * DAY + 15 * 60 * 1000;
const FLOOR = () => lockAt(T0);
const WC = { objects: 1000, bytes: 2 ** 40 }, WK = { objects: 10, bytes: 1000 }, REM = { objects: 100000, bytes: 2 ** 50 };
const GO = (over) => Object.assign({ go: true, worstCase: { ...WC }, weeklyCost: { ...WK }, remaining: { ...REM } }, over);
/* kosmos#10544 c3a2 (Reaching the phase): a worst case and a weekly cost set through BOTH hooks, one pair for every
   phase, so the pass re-gate cannot put the file's default back. wc is a pair or a function of the gate's view. */
function budget(wc, weeklyCost = WK, remaining = REM) {
  let pair = null;
  return {
    poolGate: (v) => { pair = typeof wc === 'function' ? wc(v) : wc; return GO({ worstCase: { ...pair }, weeklyCost: { ...weeklyCost }, remaining: { ...remaining } }); },
    poolRegate: () => ({ go: true, worstCase: { ...pair }, weeklyCost: { ...weeklyCost } }),
  };
}
const PFX = 'h/bucket/';   // the default given bucket (c3a2): the manifest phase needs one
const FIXED = 'the backup could not use the shared store this time, so it runs the usual way';
const MD5 = 'c'.repeat(32);

function keys(ctxOver) {
  const member = hpkeKeyPair(), nk = crypto.randomBytes(32), dev = crypto.generateKeyPairSync('ed25519');
  return { member, nk, nkId: require('./backupkeys').namingKeyId(nk), dev, poolKey: crypto.randomBytes(32),
    ctx: Object.assign({ org: 'o1', member: 'm1', epoch: '1', period: PERIOD, snapshot: 's-' + crypto.randomBytes(4).toString('hex') }, ctxOver) };
}
function tree(files) {
  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'kbpool-')));
  const root = path.join(base, 'kosmos');
  fs.mkdirSync(root, { recursive: true });
  for (const [rel, b] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), b); }
  return { base, root, done: () => fs.rmSync(base, { recursive: true, force: true }) };
}
const text = (n, tag = '') => Buffer.from(Array.from({ length: n }, (_, i) => `line ${i}${tag} of a text file, ${i % 97} words\n`).join(''));
const binary = (n, seed) => { const b = Buffer.alloc(n); let x = crypto.createHash('sha256').update(String(seed)).digest(); for (let i = 0; i < n; i += 32) { x = crypto.createHash('sha256').update(x).digest(); x.copy(b, i); } b.fill(0, 0, 64); return b; };
let tn = 0;
const newTable = async () => { tn += 1; return pt.startTable(`po${tn}`, `pm${tn}`, bs.forEpoch({}, '1', { memberKeyId: 'ab'.repeat(16) })); };
const poolNamesOf = (k, data) => [...bf.chunkBuffer(data)].map((p) => bf.chunkName(k.poolKey, p));
async function proveName(t, name, lock, period = PERIOD) {
  await t.addSeal(name, { md5: MD5, size: 100, period });
  assert.equal(await t.prove(name, { md5: MD5, size: 100, lock }), true, 'premise: the name is proved');
}

/* A stand-in storeBatch: records each call and answers ok with every item proved, or what `answer(i, items, run)` gives. */
function fakeStore(answer) {
  const calls = [];
  const fn = async (d, table, items, ctx, run) => {
    calls.push({ names: items.map((x) => x.name), ctx, charge: { ...run.charge }, items });
    const proved = new Map(items.map((x) => [x.name, { key: `${ctx.owner}/${ctx.epoch}/pool/${x.name}`, lockedUntilMs: FLOOR() + DAY }]));
    const base = { ok: true, proved, bucketPrefix: null, remaining: null, chargeAtRemaining: null, demoted: [] };
    return Object.assign(base, answer ? answer(calls.length, items, run, base) : {});
  };
  return { fn, calls };
}
/* A stand-in extendPass: asks every name and extends it, or answers what `answer(names)` gives. */
function fakePass(answer) {
  const calls = [];
  const fn = async (d, table, names, ctx) => {
    calls.push({ names: names.slice(), ctx });
    return Object.assign({ ok: true, asked: names.slice(), extended: names.slice(), demoted: [], bucketPrefix: null }, answer ? answer(names, ctx) : {});
  };
  return { fn, calls };
}
const counted = () => { const c = { n: 0 }; c.fn = async () => { c.n += 1; return { ok: false, status: 503 }; }; return c; };
const noUpload = async () => { throw new Error('a pool run called a weekly uploader'); };
/* kosmos#10544 c3a2: a stand-in uploadManifest. Records (deps, bytes, opts), counts one grant ask per call through
   deps.onManifestAsk (as the real one does before it sends), and answers ok with a key this context's key check accepts.
   o.key another key; o.replayed calls deps.onManifestReplay after each ask; o.asks makes that many asks. */
let mseq = 0;
function fakeManifest(o = {}) {
  const calls = [];
  const fn = async (deps, bytes, opts) => {
    calls.push({ deps, bytes, opts });
    for (let i = 0; i < (o.asks || 1); i++) {
      deps.onManifestAsk();
      if (o.replayed && typeof deps.onManifestReplay === 'function') deps.onManifestReplay();
    }
    mseq += 1;
    // Under the chunks' owner and epoch, this period: the key check accepts it whatever org the test's context names.
    const first = opts && opts.chunks ? [...opts.chunks][0] : null;
    const owner = first ? first.key.split('/').slice(0, 2).join('/') : 'o1/m1';
    return { ok: true, key: o.key || `${owner}/${opts && opts.epoch !== undefined ? opts.epoch : 1}/${PERIOD}/m${mseq}`, lockedUntilMs: FLOOR() };
  };
  return { fn, calls };
}
/* A stand-in sendPoolList: records its calls and answers complete. */
function fakeList(answer) {
  const calls = [];
  const fn = async (d, table, list, ctx, run, fig) => { calls.push({ list, ctx, run, fig }); return answer ? answer(list) : { ok: true, complete: true, recorded: list.names.length }; };
  return { fn, calls };
}
/* pool.stored is no longer answered (c3a2): the chunks the run handed uploadManifest, kept beside its answer. */
const chunksOf = new WeakMap();
function storedOf(r) {
  const rec = chunksOf.get(r);
  assert.ok(rec && rec.chunks, `premise: the run reached uploadManifest (${r.pool && r.pool.end}: ${r.pool && r.pool.because})`);
  const out = {};
  for (const c of rec.chunks) out[c.key.split('/pool/')[1]] = c;
  return out;
}
/* Reaching the phase (c3a2): a run expected to reach the manifest phase asserts it before its subject. */
const reached = (r) => assert.ok(r.manifestAsks >= 1, `premise: reached the manifest phase (${r.pool.end}: ${r.pool.because})`);

/* One takeSnapshot call. The pool input comes from `table` unless input.pool is given. */
function take(k, w, table, input, deps) {
  const inp = Object.assign({ memberPk: k.member.pk, namingKey: k.nk, namingKeyId: k.nkId, deviceKey: k.dev.privateKey, ctx: k.ctx, poolNamingKey: k.poolKey, root: w.root,
    pool: { table, bucket: { prefix: PFX }, deadlineMs: Date.now() + 10 * 60 * 1000 } }, input);
  const d = Object.assign({ now: Date.now, statClock: AHEAD, poolGate: () => GO(), poolRegate: () => ({ go: true, worstCase: { ...WC }, weeklyCost: { ...WK } }),
    poolStoreBatch: fakeStore().fn, poolExtendPass: fakePass().fn, macRequest: counted().fn, uploadChunks: noUpload, uploadManifest: fakeManifest().fn, poolSendList: fakeList().fn }, deps);
  const rec = { chunks: null };
  const realUm = d.uploadManifest;
  d.uploadManifest = (dd, bytes, opts) => { rec.chunks = opts && opts.chunks ? [...opts.chunks] : null; return realUm(dd, bytes, opts); };
  return snap.takeSnapshot(inp, d).then((r) => { chunksOf.set(r, rec); return r; });
}
/* The same tree as a weekly run: no pool input, the weekly uploaders given. */
function weekly(k, w, input, deps) {
  const inp = Object.assign({ memberPk: k.member.pk, namingKey: k.nk, namingKeyId: k.nkId, deviceKey: k.dev.privateKey, ctx: k.ctx, poolNamingKey: k.poolKey, root: w.root }, input);
  return snap.takeSnapshot(inp, Object.assign({ now: Date.now, statClock: AHEAD, uploadChunks: noUpload, uploadManifest: noUpload }, deps));
}
/* Prime a table with this tree's stat entries (from a pool run's answer), so every file is predicted. */
async function prime(k, w, t, deps) {
  // Its run takes a fresh table (c3a2): a complete run writes its table, and `t` must hold what prime writes alone.
  const r = await take(k, w, await newTable(), {}, deps);
  assert.ok(Array.isArray(r.statEntries) && r.statEntries.length, `premise: stat entries written (${r.pool && r.pool.because})`);
  for (const e of r.statEntries) t.setStat(e);
  return r.statEntries;
}
const statEntry = (t, p) => t.statOf(p);
/* A well-formed, current index of n entries under this context (the stale checks pass it). */
function indexOf(k, n, lock = FLOOR()) {
  const mkid = snap.memberKeyIdOf(k.member.pk);
  const m = new Map();
  for (let i = 0; i < n; i++) m.set(crypto.createHash('sha256').update(`idx ${i}`).digest('hex'), { key: `o1/acct1/1/${k.ctx.period}/r${i}`, lockedUntilMs: lock, memberKeyId: mkid });
  return m;
}

test('CONTROL: a pool run over a tree with a matching stat entry calls statOf and predicts that file', async () => {
  const w = tree({ 'a/one.txt': text(50) });
  const k = keys(), t = await newTable();
  try {
    await prime(k, w, t);
    let statOfs = 0;
    const real = t.statOf.bind(t);
    t.statOf = (p) => { statOfs += 1; return real(p); };
    let view = null;
    const r = await take(k, w, t, {}, { poolGate: (v) => { view = v; return GO(); } });
    reached(r); assert.equal(r.pool.end, 'complete', `${r.pool.end}: ${r.pool.because}`);
    assert.ok(statOfs >= 1, 'statOf was called');
    assert.equal(view.predictions[0].predicted, true);
  } finally { w.done(); }
});

test('C1 refusals: each answers input, falls through, charges nothing, sends nothing, reads no stat and no clock', async () => {
  const w = tree({ 'a/one.txt': text(20) });
  const k = keys(), t = await newTable();
  // c3a2: the manifest phase's four table calls joined the input check's list.
  const METHODS = ['peek', 'statOf', 'entry', 'prove', 'demote', 'drop', 'addSeal', 'setAside', 'setPending', 'setManifestNames', 'setStat', 'dropStat'];
  const without = (m) => { const o = { names: t.names }; for (const x of METHODS) o[x] = (...a) => t[x](...a); delete o[m]; return o; };
  const dl = () => Date.now() + 60000;
  const hoCtx = snap.handoverContext('o1', 'h1');
  const cases = [
    ['pool null', { pool: null }],
    ['pool a string', { pool: 'x' }],
    ['pool an array', { pool: [] }],
    ['a hand-over', { handover: { id: 'h1', prefix: 'handover/o1/h1/' }, ctx: hoCtx }],
    ['no poolNamingKey', { poolNamingKey: undefined }],
    ...METHODS.map((m) => [`a table without ${m}`, { pool: { table: without(m), bucket: null, deadlineMs: dl() } }]),
    ['a table without names', { pool: { table: (() => { const o = without('peek'); o.peek = t.peek.bind(t); delete o.names; return o; })(), bucket: null, deadlineMs: dl() } }],
    ['a bucket string', { pool: { table: t, bucket: 'x', deadlineMs: dl() } }],
    ['a bucket { prefix: 5 }', { pool: { table: t, bucket: { prefix: 5 }, deadlineMs: dl() } }],
    ['a gate not a function', {}, { poolGate: 5 }],
    ['a regate not a function', {}, { poolRegate: null }],
    ['a non-finite deadline', { pool: { table: t, bucket: null, deadlineMs: NaN } }],
    ['org and member of 128 characters', { ctx: Object.assign({}, k.ctx, { org: 'o'.repeat(128), member: 'm'.repeat(128) }) }],
  ];
  try {
    for (const [label, input, deps] of cases) {
      const mac = counted();
      let statOfs = 0, nows = 0;
      const realStat = t.statOf;
      t.statOf = (p) => { statOfs += 1; return realStat.call(t, p); };
      const pass = fakePass(), store = fakeStore();
      let gates = 0;
      const r = await take(k, w, t, input, Object.assign({ macRequest: mac.fn, poolExtendPass: pass.fn, poolStoreBatch: store.fn, poolGate: () => { gates += 1; return GO(); }, now: () => { nows += 1; return Date.now(); } }, deps));
      t.statOf = realStat;
      assert.equal(r.ok, false, label);
      assert.equal(r.pool.end, 'input', `${label}: ${r.pool.because}`);
      assert.equal(r.pool.fallThrough, true, label);
      assert.deepEqual(r.pool.charge, { objects: 0, bytes: 0 }, label);
      assert.equal(gates + pass.calls.length + store.calls.length, 0, `${label}: no gate, no pass, no batch`);
      assert.equal(statOfs, 0, `${label}: no statOf`);
      assert.equal(nows, 0, `${label}: the refusals run before the clock reads`);
      assert.equal(r.because, r.pool.because, `${label}: a refusal keeps its own sentence`);
      // c3b C1m (Reaching the phase): the hand-over arm is refused by its own check, not by another input refusal.
      if (label === 'a hand-over') assert.equal(r.pool.because, 'pool mode takes no hand-over');
    }
    const r31 = await take(k, w, t, { poolNamingKey: crypto.randomBytes(31) });
    assert.equal(r31.pool.end, 'failed');
    assert.equal(r31.pool.fallThrough, true);
    assert.equal(r31.pool.reason, 'failure');
    // CONTROL: a valid pool input with a non-empty, current index is not refused: it reaches the gate.
    let gated = 0;
    const rc = await take(k, w, t, { index: indexOf(k, 3), bucket: 'bucket/' }, { poolGate: () => { gated += 1; return GO(); } });
    assert.equal(gated, 1, `CONTROL reaches the gate (${rc.pool.because})`);
    reached(rc); assert.equal(rc.pool.end, 'complete');
    // c3b C1m (plan poolunch-10544 section 3): a lastSealed is no longer refused, of any shape; neither matches, so each
    // run seals.
    for (const lastSealed of ['a'.repeat(64), 5]) {
      let g = 0;
      const rl = await take(k, w, await newTable(), { lastSealed }, { poolGate: () => { g += 1; return GO(); } });
      assert.equal(g, 1, `lastSealed ${lastSealed}: reaches the gate (${rl.pool.end}: ${rl.pool.because})`);
      reached(rl); assert.equal(rl.pool.end, 'complete', `lastSealed ${lastSealed}: ${rl.pool.because}`);
    }
  } finally { w.done(); }
});

test('C4 pre-checks: a pool run answers as the weekly run, marked precheck, with no statOf and no gate', async () => {
  const w = tree({ 'a/one.txt': text(200), 'a/two.txt': text(300, 'b') });
  const k = keys(), t = await newTable();
  const realStat = t.statOf;
  const rootsId = crypto.createHash('sha256').update(JSON.stringify(snap.rootsOf({ root: w.root }).map((r) => `${r.name}\u0000${r.path}`).sort())).digest('hex').slice(0, 16);
  const twoKey = indexOf(k, 2);
  const [n0, n1] = [...twoKey.keys()];
  twoKey.get(n1).key = twoKey.get(n0).key;
  const twoOwners = indexOf(k, 2);
  twoOwners.get([...twoOwners.keys()][1]).key = `o1/acct2/1/${k.ctx.period}/r9`;
  const cases = [
    ['an index with no bucket', { index: indexOf(k, 2) }, {}, 'staleIndex'],
    ['an index entry that cannot be named', { index: new Map([['zz', { key: 'x' }]]), bucket: 'bucket/' }, {}, 'staleIndex'],
    ['one key for two chunks', { index: twoKey, bucket: 'bucket/' }, {}, 'staleIndex'],
    ['two accounts', { index: twoOwners, bucket: 'bucket/' }, {}, 'staleIndex'],
    ['overPlan', {}, { planGb: 1, maxManifestJson: 1500 }, 'overPlan'],
    ['priorStop', { priorStop: { period: '2000-W01', budget: snap.PLAN_MANIFEST_JSON_BUDGET, roots: rootsId, files: 1, bytes: 1 } }, { planGb: 1 }, 'stoppedBefore'],
    ['the manifest over', {}, { maxManifestJson: 2000 }, 'tooLarge'],
  ];
  try {
    for (const [label, input, deps, flag] of cases) {
      let statOfs = 0, gated = 0;
      t.statOf = (p) => { statOfs += 1; return realStat.call(t, p); };
      // No bucket given (c3a2: take's default is PFX), so the answer's bucketPrefix is null as on every refusal.
      const rp = await take(k, w, t, Object.assign({ pool: { table: t, bucket: null, deadlineMs: Date.now() + 10 * 60 * 1000 } }, input), Object.assign({ poolGate: () => { gated += 1; return GO(); } }, deps));
      t.statOf = realStat;
      const rw = await weekly(k, w, input, deps);
      assert.equal(rw.ok, false, `${label}: premise, the weekly run refuses`);
      assert.equal(rp.because, rw.because, label);
      assert.equal(rp[flag], true, `${label}: ${flag} top-level`);
      for (const f of ['staleIndex', 'tooLarge', 'overPlan', 'personActs', 'stoppedBefore', 'overAllowance']) assert.equal(rp[f], rw[f], `${label}: ${f}`);
      assert.equal(rp.pool.end, 'precheck', `${label}: ${rp.pool.because}`);
      assert.equal(rp.pool.fallThrough, false, label);
      assert.equal(rp.pool.reason, null, label);
      assert.equal(rp.pool.bucketPrefix, null, label);
      assert.deepEqual(rp.pool.charge, { objects: 0, bytes: 0 }, label);
      assert.equal(rp.pool.demoted, 0, label);
      assert.equal(statOfs, 0, `${label}: no statOf`);
      assert.equal(gated, 0, `${label}: no gate`);
    }
  } finally { t.statOf = realStat; w.done(); }
});

test('C4 the allowance: an index that tips it refuses both ways; an empty index passes both ways (the control)', async () => {
  const w = tree({ 'a/one.txt': text(20) });
  const k = keys(), t = await newTable();
  try {
    const big = indexOf(k, 200000);   // CHUNK_ALLOWANCE (backupsnapshot.js): with one file's chunk bound it tips
    let gated = 0;
    const rp = await take(k, w, t, { index: big, bucket: 'bucket/' }, { poolGate: () => { gated += 1; return GO(); } });
    const rw = await weekly(k, w, { index: big, bucket: 'bucket/' });
    assert.equal(rw.overAllowance, true, `premise: the weekly run is over the allowance (${rw.because})`);
    assert.equal(rp.because, rw.because);
    assert.equal(rp.overAllowance, true);
    assert.equal(rp.pool.end, 'precheck');
    assert.equal(gated, 0);
    const cp = await take(k, w, t, {});
    const cw = await weekly(k, w, {}, { uploadChunks: async (d, batch) => ({ ok: true, keys: new Map(batch.map((b, i) => [b.name, `o1/acct1/1/${PERIOD}/k${i}`])), lockedUntil: new Map(batch.map((b) => [b.name, FLOOR()])), bucket: 'bucket/' }), uploadManifest: async () => ({ ok: true, key: `o1/acct1/1/${PERIOD}/m1`, lockedUntilMs: FLOOR() }) });
    reached(cp); assert.equal(cp.pool.end, 'complete', 'CONTROL: the pool run passes');
    assert.equal(cw.ok, true, `CONTROL: the weekly run passes (${cw.because})`);
  } finally { w.done(); }
});

test('C4 the listing refusal: overlapping required roots answer as the weekly run, marked precheck, with no statOf', async () => {
  const w = tree({ 'a/one.txt': text(20), 'a/sub/two.txt': text(20, 's') });
  const k = keys(), t = await newTable();
  try {
    const roots = [{ name: 'outer', path: path.join(w.root, 'a') }, { name: 'inner', path: path.join(w.root, 'a', 'sub') }];
    let stats = 0, gates = 0;
    const real = t.statOf;
    t.statOf = (...a) => { stats += 1; return real.apply(t, a); };
    const rp = await take(k, w, t, { root: undefined, roots }, { poolGate: () => { gates += 1; return GO(); } });
    const rw = await weekly(k, w, { root: undefined, roots });
    assert.equal(rw.ok, false, 'premise: the weekly run refuses the listing');
    assert.equal(rp.pool.end, 'precheck', `${rp.pool.end}: ${rp.pool.because}`);
    assert.equal(rp.pool.fallThrough, false);
    assert.equal(rp.pool.reason, null);
    assert.equal(rp.because, rw.because, 'the same sentence both ways');
    assert.equal(stats, 0, 'no statOf');
    assert.equal(gates, 0, 'no gate');
  } finally { w.done(); }
});

test('C1 input.pool is read once: each of its fields and the bucket prefix, at entry (review round 4 N9)', async () => {
  const w = tree({ 'a/one.txt': text(20) });
  const k = keys(), t = await newTable();
  try {
    const reads = { pool: 0, table: 0, bucket: 0, prefix: 0, deadlineMs: 0 };
    const bucket = { get prefix() { reads.prefix += 1; return 'bp/'; } };
    const deadline = Date.now() + 10 * 60 * 1000;
    const pool = { get table() { reads.table += 1; return t; }, get bucket() { reads.bucket += 1; return bucket; }, get deadlineMs() { reads.deadlineMs += 1; return deadline; } };
    // Built here, not through take(): take's Object.assign would read the getter itself.
    const inp = { memberPk: k.member.pk, namingKey: k.nk, namingKeyId: k.nkId, deviceKey: k.dev.privateKey, ctx: k.ctx, poolNamingKey: k.poolKey, root: w.root };
    Object.defineProperty(inp, 'pool', { enumerable: true, get() { reads.pool += 1; return pool; } });
    const r = await snap.takeSnapshot(inp, { now: Date.now, statClock: AHEAD, poolGate: () => GO(), poolRegate: () => ({ go: true, worstCase: { ...WC }, weeklyCost: { ...WK } }),
      poolStoreBatch: fakeStore().fn, poolExtendPass: fakePass().fn, macRequest: counted().fn, uploadChunks: noUpload, uploadManifest: fakeManifest().fn, poolSendList: fakeList().fn });
    reached(r); assert.equal(r.pool.end, 'complete', `${r.pool.end}: ${r.pool.because}`);
    assert.equal(r.pool.bucketPrefix, 'bp/');
    assert.deepEqual(reads, { pool: 1, table: 1, bucket: 1, prefix: 1, deadlineMs: 1 });
    // A getter that throws (review round 6 N3): takeSnapshot answers, pool mode with no usable input, end input.
    const inp2 = Object.assign({}, inp);
    delete inp2.pool;
    Object.defineProperty(inp2, 'pool', { enumerable: true, get() { throw new Error('unreadable'); } });
    const r2 = await snap.takeSnapshot(inp2, { now: Date.now, statClock: AHEAD, poolGate: () => GO(), poolRegate: () => ({ go: true, worstCase: { ...WC }, weeklyCost: { ...WK } }),
      poolStoreBatch: fakeStore().fn, poolExtendPass: fakePass().fn, macRequest: counted().fn, uploadChunks: noUpload, uploadManifest: noUpload });
    assert.equal(r2.ok, false);
    assert.equal(r2.pool.end, 'input', `${r2.pool.end}: ${r2.pool.because}`);
    assert.equal(r2.pool.because, 'the pool input is not an object');
    // A revoked Proxy as input.pool (review round 8 N2): even Array.isArray throws on it; takeSnapshot answers input.
    const rev = Proxy.revocable({}, {});
    rev.revoke();
    const r4 = await take(k, w, t, { pool: rev.proxy });
    assert.equal(r4.pool.end, 'input', `${r4.pool.end}: ${r4.pool.because}`);
    // An array bucket (review round 10 N2) is refused, its prefix never read.
    let arrayReads = 0;
    const arr = Object.defineProperty([], 'prefix', { get() { arrayReads += 1; return 'bp/'; } });
    const ra = await take(k, w, t, { pool: { table: t, bucket: arr, deadlineMs: Date.now() + 60000 } });
    assert.equal(ra.pool.end, 'input', `${ra.pool.end}: ${ra.pool.because}`);
    assert.equal(ra.pool.because, 'the pool bucket is neither null nor { prefix }');
    assert.equal(arrayReads, 0);
    // A table whose names getter throws (review round 10 N6) is the table refusal, not a throw.
    const tt = Object.create(t, { names: { get() { throw new Error('unreadable names'); } } });
    const rt = await take(k, w, t, { pool: { table: tt, bucket: null, deadlineMs: Date.now() + 60000 } });
    assert.equal(rt.pool.end, 'input', `${rt.pool.end}: ${rt.pool.because}`);
    assert.equal(rt.pool.because, 'the pool input holds no usable name table');
    // And bucketPrefix stays null on a refusal even with a bucket given (review round 6 N7).
    const rf = await take(k, w, t, { pool: { table: t, bucket: { prefix: 'bp/' }, deadlineMs: Date.now() + 16 * 60 * 1000 } });
    assert.equal(rf.pool.end, 'input');
    assert.equal(rf.pool.bucketPrefix, null);
  } finally { w.done(); }
});

test('C6 the gate answers: malformed ones end gate, go false ends choice, each with no relay request and no pass', async () => {
  const w = tree({ 'a/one.txt': text(20) });
  const k = keys(), t = await newTable();
  const bad = [
    ['a throw', () => { throw new Error('gate'); }],
    ['go yes', () => GO({ go: 'yes' })],
    ['a null count', () => GO({ worstCase: { objects: null, bytes: 1 } })],
    ['a negative', () => GO({ worstCase: { objects: -1, bytes: 1 } })],
    ['NaN', () => GO({ weeklyCost: { objects: NaN, bytes: 1 } })],
    ['no weeklyCost', () => GO({ weeklyCost: undefined })],
    ['no remaining', () => GO({ remaining: undefined })],
    ['a remaining with a null count', () => GO({ remaining: { objects: null, bytes: 5 } })],
    ['a fractional remaining', () => GO({ remaining: { objects: 1.5, bytes: 5 } })],
  ];
  try {
    for (const [label, gate] of bad) {
      const mac = counted(), pass = fakePass();
      const r = await take(k, w, t, {}, { poolGate: gate, macRequest: mac.fn, poolExtendPass: pass.fn });
      assert.equal(r.pool.end, 'gate', label);
      assert.equal(r.pool.reason, 'failure', label);
      assert.equal(r.because, FIXED, label);
      assert.equal(mac.n + pass.calls.length, 0, label);
    }
    let reads = 0;
    const shifty = Object.assign(GO(), {});
    Object.defineProperty(shifty, 'remaining', { enumerable: true, get() { reads += 1; return reads === 1 ? { ...REM } : { objects: -1, bytes: 0 }; } });
    const rs = await take(k, w, t, {}, { poolGate: () => shifty });
    reached(rs); assert.equal(rs.pool.end, 'complete', `${rs.pool.end}: ${rs.pool.because}`);
    assert.equal(reads, 1, 'the gate answer is read once (review round 2 N5)');
    const pass = fakePass();
    const r = await take(k, w, t, {}, { poolGate: () => ({ go: false }), poolExtendPass: pass.fn });
    assert.equal(r.pool.end, 'choice');
    assert.equal(r.pool.reason, 'choice');
    assert.equal(r.pool.fallThrough, true);
    assert.equal(pass.calls.length, 0);
  } finally { w.done(); }
});

test('C7 the prediction: a throwing statOf and a past deadline end predict; keepKeys and plain files both write entries', async () => {
  const w = tree({ 'a/one.txt': text(20) });
  const k = keys(), t = await newTable();
  try {
    const realStat = t.statOf;
    t.statOf = () => { throw new Error('statOf'); };
    const r1 = await take(k, w, t);
    t.statOf = realStat;
    assert.equal(r1.pool.end, 'predict');
    assert.equal(r1.pool.why, 'table');
    const r2 = await take(k, w, t, { pool: { table: t, bucket: null, deadlineMs: Date.now() - 1 } });
    assert.equal(r2.pool.end, 'predict');
    assert.equal(r2.pool.why, 'deadline');
  } finally { w.done(); }
  // The keyCache seed (review 1 W4): without `keys` every entry would be dropped.
  const v = tree({ 'cfg/s.json': Buffer.from('{"keep": 1, "drop": 2}'), 'cfg/plain.txt': text(10) });
  try {
    const r = await take(k, v, t, { root: undefined, roots: [{ name: 'cfg', path: path.join(v.root, 'cfg'), keepKeys: { 's.json': ['keep'] } }] });
    reached(r); assert.equal(r.pool.end, 'complete', `${r.pool.end}: ${r.pool.because}`);
    assert.equal(r.statEntriesDropped, undefined);
    assert.deepEqual(r.statEntries.map((e) => e.path).sort(), ['cfg/plain.txt', 'cfg/s.json']);
  } finally { v.done(); }
});

test('C11 the pass re-gate: only allProved rows holding a demoted name, the pass figure; per-kind dedup', async () => {
  const w = tree({ 'a/A.txt': text(30, 'A'), 'a/B.txt': text(30, 'B'), 'a/C.bin': binary(3 * 1024 * 1024, 'C') });
  const k = keys(), t = await newTable();
  try {
    await prime(k, w, t);
    const [nA] = poolNamesOf(k, fs.readFileSync(path.join(w.root, 'a/A.txt')));
    const [nB] = poolNamesOf(k, fs.readFileSync(path.join(w.root, 'a/B.txt')));
    const cNames = poolNamesOf(k, fs.readFileSync(path.join(w.root, 'a/C.bin')));
    assert.ok(cNames.length >= 2, 'premise: C has two pieces or more');
    const Y = crypto.createHash('sha256').update('Y').digest('hex');
    const X = crypto.createHash('sha256').update('X').digest('hex');
    // A's row: [Y, N], both proved (Y past the floor, N short): allProved, and its walk differs at piece 0.
    // B's row: [N, X], X unproved: not allProved. N is the one short name.
    const N = nA;
    const eA = statEntry(t, 'a/A.txt'), eB = statEntry(t, 'a/B.txt'), eC = statEntry(t, 'a/C.bin');
    t.setStat(Object.assign({}, eA, { names: [Y, N], chunks: 2 }));
    t.setStat(Object.assign({}, eB, { names: [N, X], chunks: 2 }));
    t.setStat(Object.assign({}, eC, { names: cNames.slice().reverse() }));   // differs at every piece: reported once
    await proveName(t, Y, FLOOR() + 10 * DAY);
    await proveName(t, N, Date.now() + 2 * DAY);
    for (const n of cNames) await proveName(t, n, FLOOR() + 10 * DAY);
    assert.notEqual(nB, N);
    const calls = [];
    let gateRows = null;
    const pass = fakePass(() => ({ demoted: [N], remaining: { objects: 5000, bytes: 2 ** 45 } }));
    const r = await take(k, w, t, {}, {
      poolGate: (v) => { gateRows = v.predictions; return GO(); },
      poolRegate: (v) => { calls.push(v); return { go: true, worstCase: { ...WC }, weeklyCost: { ...WK } }; },
      poolExtendPass: pass.fn, batchBytes: 1,
    });
    reached(r); assert.equal(r.pool.end, 'complete', `${r.pool.end}: ${r.pool.because}`);
    assert.deepEqual(pass.calls[0].names, [N], 'premise: N is the one short name');
    const first = calls[0];
    assert.equal(first.phase, 'pass');
    assert.deepEqual(first.demoted.map((d) => [d.path, d.kind]), [['a/A.txt', 'pass']]);
    assert.equal(first.demoted[0].row, gateRows.find((x) => x.path === 'a/A.txt'), 'the gate\'s own row copy');
    assert.equal(first.asked, 1);
    assert.deepEqual(first.remaining, { objects: 5000, bytes: 2 ** 45 });
    assert.deepEqual(first.chargeAtRemaining, { objects: 1, bytes: 0 }, 'the charge when the pass figure was read');
    const walkKinds = calls.slice(1).flatMap((v) => v.demoted.map((d) => `${d.path} ${d.kind}`));
    assert.equal(walkKinds.filter((x) => x === 'a/A.txt names').length, 1, 'A once with kind names');
    assert.equal(walkKinds.filter((x) => x === 'a/C.bin names').length, 1, 'C reported once');
    const walkA = calls.slice(1).flatMap((v) => v.demoted).find((d) => d.path === 'a/A.txt' && d.kind === 'names');
    assert.equal(walkA.row, gateRows.find((x) => x.path === 'a/A.txt'), 'the walk\'s demotion carries the gate\'s own row copy too');
    assert.equal(calls.flatMap((v) => v.demoted).filter((d) => d.path === 'a/A.txt').length, 2, 'A twice over the run, once per kind');
  } finally { w.done(); }
  // No short names: one re-gate, asked 0, the gate's figure and a zero charge.
  const v = tree({ 'a/one.txt': text(20) });
  try {
    const seen = [];
    const r = await take(k, v, await newTable(), {}, { poolRegate: (x) => { seen.push(x); return { go: true, worstCase: { ...WC }, weeklyCost: { ...WK } }; } });
    reached(r); assert.equal(r.pool.end, 'complete');
    assert.equal(seen.length, 1);
    assert.equal(seen[0].asked, 0);
    assert.deepEqual(seen[0].remaining, REM);
    assert.deepEqual(seen[0].chargeAtRemaining, { objects: 0, bytes: 0 });
  } finally { v.done(); }
});

test('C12 the re-gate answers: a throw, go false and a malformed answer end regate; a go with or without remaining goes on', async () => {
  const w = tree({ 'a/one.txt': text(20) });
  const k = keys(), t = await newTable();
  try {
    const RG = (over) => Object.assign({ go: true, worstCase: { ...WC }, weeklyCost: { ...WK } }, over);
    for (const [label, regate] of [['a throw', () => { throw new Error('x'); }], ['go false', () => ({ go: false })], ['malformed', () => ({ go: true, worstCase: { objects: 1 } })],
      ['a null count', () => RG({ worstCase: { objects: null, bytes: 1 } })], ['a negative', () => RG({ worstCase: { objects: -1, bytes: 1 } })],
      ['NaN', () => RG({ weeklyCost: { objects: NaN, bytes: 1 } })]]) {
      const store = fakeStore();
      const r = await take(k, w, t, {}, { poolRegate: regate, poolStoreBatch: store.fn });
      assert.equal(r.pool.end, 'regate', label);
      assert.equal(store.calls.length, 0, label);
    }
    const r1 = await take(k, w, t, {}, { poolRegate: () => ({ go: true, worstCase: { ...WC }, weeklyCost: { ...WK } }) });
    reached(r1); assert.equal(r1.pool.end, 'complete', 'no remaining accepted');
    const r2 = await take(k, w, t, {}, { poolRegate: () => ({ go: true, worstCase: { ...WC }, weeklyCost: { ...WK }, remaining: { objects: 0, bytes: 0 } }) });
    reached(r2); assert.equal(r2.pool.end, 'complete', 'a re-gate remaining is ignored');
    // Review round 2 N5: the answer is copied first and the copy validated, so each field is read once.
    let reads = 0, remReads = 0;
    const shifty = { go: true, weeklyCost: { ...WK }, get worstCase() { reads += 1; return reads === 1 ? { ...WC } : { objects: -1, bytes: 1 }; },
      get remaining() { remReads += 1; return { ...REM }; } };
    const r3 = await take(k, w, t, {}, { poolRegate: () => shifty });
    reached(r3); assert.equal(r3.pool.end, 'complete', `${r3.pool.end}: ${r3.pool.because}`);
    assert.equal(reads, 1, 'the re-gate answer is read once');
    assert.equal(remReads, 0, 'a re-gate remaining is never read (review round 3 N5)');
  } finally { w.done(); }
});

test('C16 the estimate charges the real pool key length per name (a double difference of 10), and tooManyPieces at one below', async () => {
  const E = async (org, n) => {
    const files = {};
    const b = n === 1 ? text(2000, 'e') : text(120000, 'e');
    files['a/f.txt'] = b;
    const w = tree(files);
    const k = keys({ org });
    try {
      let est = null;
      const r = await take(k, w, await newTable(), {}, { planGb: 1, planExpectNothing: true, maxText: 16 * 1024 * 1024, onEstimate: (e) => { est = e; } });
      reached(r); assert.equal(r.pool.end, 'complete', `${r.pool.end}: ${r.pool.because}`);
      return { est, pieces: poolNamesOf(k, b).length, k, w: null };
    } finally { w.done(); }
  };
  const s1 = await E('o1', 1), l1 = await E('o1'.padEnd(12, 'x'), 1), s2 = await E('o1', 2), l2 = await E('o1'.padEnd(12, 'x'), 2);
  assert.equal(s1.pieces, 1, 'premise: one piece');
  assert.equal(s2.pieces >= 2, true, 'premise: two pieces or more');
  assert.equal((l2.est - s2.est) - (l1.est - s1.est), 10 * (s2.pieces - s1.pieces));
  // (b) maxManifestJson at the estimate passes; one below ends tooManyPieces.
  const w = tree({ 'a/f.txt': text(2000, 'e') });
  const k = keys();
  try {
    let est = null;
    await take(k, w, await newTable(), {}, { planGb: 1, planExpectNothing: true, onEstimate: (e) => { est = e; } });
    const ok = await take(k, w, await newTable(), {}, { planGb: 1, planExpectNothing: true, maxManifestJson: est });
    reached(ok); assert.equal(ok.pool.end, 'complete', `${ok.pool.end}: ${ok.pool.because}`);
    const stop = await take(k, w, await newTable(), {}, { planGb: 1, planExpectNothing: true, maxManifestJson: est - 1 });
    assert.equal(stop.pool.end, 'tooManyPieces');
  } finally { w.done(); }
});

test('C17 endings: each forced ending falls through with the fixed sentence and its flags under pool only', async () => {
  const w = tree({ 'a/one.txt': text(20), 'a/two.txt': text(30, 't') });
  const k = keys(), t = await newTable();
  const common = (r, end, label) => {
    assert.equal(r.ok, false, label);
    assert.equal(r.pool.end, end, `${label}: ${r.pool.because}`);
    assert.equal(r.because, FIXED, label);
    assert.notEqual(r.pool.because, FIXED, label);
    assert.equal(r.added.size, 0, label);
    assert.equal(r.pool.fallThrough, true, label);
    for (const f of ['overAllowance', 'otherEpoch', 'newPeriod', 'grantedPeriod', 'tooLarge', 'personActs', 'measuredStop', 'code', 'moved']) assert.equal(Object.hasOwn(r, f), false, `${label}: no top-level ${f}`);
    // Every top-level key is one of the ten allowed (review round 7 N4; c3a2 D5 adds chargedPeriod), not only the named flags above.
    const TOP = new Set(['ok', 'because', 'added', 'bucket', 'manifestAsks', 'askedAt', 'statEntries', 'statEntriesDropped', 'pool', 'chargedPeriod']);
    for (const f of Object.keys(r)) assert.ok(TOP.has(f), `${label}: top-level ${f} is not an allowed key`);
    assert.equal(Object.hasOwn(r.pool, 'past'), false, label);
    assert.equal(Object.hasOwn(r.pool, 'demotedNames'), false, label);
  };
  // The allowlist itself, on poolAnswer: a key outside the named flags (none reaches it from a c2c ending today) moves
  // under pool too; a pre-check keeps it at the top.
  const sp = () => ({ bucketPrefix: null, charge: { objects: 0, bytes: 0 }, demotedNames: new Set(), past: true });
  const pa = snap.poolAnswer({ ok: false, because: 'x', added: new Map(), bucket: null, retryLater: true, staleIndex: true, pool: { end: 'weekly', fallThrough: true, reason: 'failure' } }, sp(), false);
  assert.equal(pa.pool.retryLater, true);
  assert.equal(pa.pool.staleIndex, true);
  common(pa, 'weekly', 'poolAnswer with unnamed keys');
  const pc = snap.poolAnswer({ ok: false, because: 'x', added: new Map(), bucket: null, staleIndex: true, pool: { end: 'precheck', fallThrough: false, reason: null } }, sp(), false);
  assert.equal(pc.staleIndex, true, 'a pre-check keeps its flags at the top');
  // The ending's own pool keys win over top-level ones of the same name (review round 8 N3).
  const po = snap.poolAnswer({ ok: false, because: 'x', added: new Map(), bucket: null, code: 'top', reason: 'top', end: 'top', pool: { end: 'weekly', fallThrough: true, reason: 'failure', code: 'mine' } }, sp(), false);
  assert.equal(po.pool.code, 'mine');
  assert.equal(po.pool.end, 'weekly');
  assert.equal(po.pool.reason, 'failure');
  try {
    for (const end of ['weekly', 'access', 'breaker', 'rotate', 'budget', 'poolOff', 'member']) {
      const r = await take(k, w, t, {}, { poolStoreBatch: fakeStore(() => ({ ok: false, end, because: `the pool walk: ${end}`, code: 'c1' })).fn });
      common(r, end, `storeBatch ${end}`);
      assert.equal(r.pool.code, 'c1');
    }
    const np = await take(k, w, t, {}, { poolStoreBatch: fakeStore(() => ({ ok: false, end: 'newPeriod', because: 'the pool walk: the grant is for 2099-W01', grantedPeriod: '2099-W01' })).fn });
    common(np, 'newPeriod', 'storeBatch newPeriod');
    assert.equal(np.pool.newPeriod, true);
    assert.equal(np.pool.grantedPeriod, '2099-W01');
    const mv = await take(k, w, t, {}, { poolStoreBatch: fakeStore(() => ({ ok: false, end: 'moved', because: 'the pool walk: moved', moved: 'bucket' })).fn });
    common(mv, 'moved', 'storeBatch moved');
    assert.equal(mv.pool.moved, 'bucket');
    // every extendPass end through deps.poolExtendPass
    const short = tree({ 'a/s.txt': text(25, 's') });
    const ts = await newTable();
    await prime(k, short, ts);
    const [sn] = poolNamesOf(k, fs.readFileSync(path.join(short.root, 'a/s.txt')));
    await proveName(ts, sn, Date.now() + 2 * DAY);
    for (const end of ['weekly', 'access', 'moved', 'poolOff', 'member', 'budget']) {
      const r = await take(k, short, ts, {}, { poolExtendPass: fakePass(() => ({ ok: false, end, because: `the extend pass: ${end}`, moved: end === 'moved' ? 'epoch' : undefined })).fn });
      common(r, end, `extendPass ${end}`);
      if (end === 'moved') assert.equal(r.pool.moved, 'epoch');
    }
    short.done();
    // the tEnd period check through an advancing clock after the last storeBatch
    let jumped = false, sawUnjumped = false;
    const store = fakeStore(() => { sawUnjumped = !jumped; jumped = true; return {}; });
    const r = await take(k, w, t, {}, { poolStoreBatch: store.fn, now: () => (jumped ? Date.now() + 3 * WEEK : Date.now()) });
    assert.equal(sawUnjumped, true, 'premise: storeBatch saw the un-jumped clock');
    common(r, 'newPeriod', 'tEnd period');
    assert.equal(r.pool.newPeriod, true);
    // usable(tEnd): NaN after the last storeBatch answers failed with the fixed sentence. The first reading after it
    // is the lock ceiling's (review round 11 W1), so NaN comes from the second on.
    let done1 = false, after1 = 0;
    const rn = await take(k, w, t, {}, { poolStoreBatch: fakeStore(() => { done1 = true; return {}; }).fn, now: () => (done1 && ++after1 > 1 ? NaN : Date.now()) });
    common(rn, 'failed', 'usable(tEnd)');
    assert.equal(after1, 2, 'premise: the lock ceiling read the clock, then tEnd');
    // The lock ceiling's own reading, NaN: failed too, not a refused lock (weekly).
    let done2 = false;
    const rl = await take(k, w, t, {}, { poolStoreBatch: fakeStore(() => { done2 = true; return {}; }).fn, now: () => (done2 ? NaN : Date.now()) });
    common(rl, 'failed', 'usable(tLock)');
    // a context two weeks old: the :835 check, after past
    const old = keys({ period: snap.periodOf(Date.now() - 2 * WEEK) });
    const ro = await take(old, w, t);
    common(ro, 'failed', 'an old context');
    assert.equal(ro.pool.newPeriod, true);
    // only empty files: nothing (before the period check, even with an advancing clock)
    const e = tree({ 'a/empty.txt': Buffer.alloc(0) });
    // The clock jumps three weeks from the first reading after the after-gate deadline check, so any period check
    // placed above the nothing check would read the new period (review round 5 W1).
    let gated = false, afterGate = 0;
    const re = await take(k, e, t, {}, {
      poolGate: () => { gated = true; return GO(); },
      now: () => { if (!gated) return Date.now(); afterGate += 1; return afterGate > 1 ? Date.now() + 3 * WEEK : Date.now(); } });
    common(re, 'nothing', 'only empty files');
    assert.equal(afterGate, 1, 'premise: only the after-gate check read the clock after the gate');
    e.done();
    // a throwing scan on the second file: threw
    let scans = 0;
    const rt = await take(k, w, t, {}, { scanFile: (p, b) => { scans += 1; if (scans === 2) throw Object.assign(new Error('scan'), { code: 'EX' }); return { action: 'store', data: b }; } });
    common(rt, 'threw', 'a throwing scan');
    assert.match(rt.pool.because, /failed unexpectedly \(EX\)/);
    // the plan's between-files stop: tooManyPieces with measuredStop under pool only
    const rp = await take(k, w, t, {}, { planGb: 1, planExpectNothing: true, maxManifestJson: 1400 });
    common(rp, 'tooManyPieces', 'the plan stop');
    assert.equal(rp.pool.tooLarge, true);
    assert.equal(rp.pool.personActs, true);
    assert.equal(typeof rp.pool.measuredStop, 'object');
  } finally { w.done(); }
});

test('C17 a plan run ending at the backstop (a read-time skip last) carries measuredStop under pool only', async () => {
  // The last file is listed, then is not regular-readable at walk time: its skip charge pushes the estimate over.
  const w = tree({ 'a/one.txt': text(20), 'z/last.txt': text(20, 'z') });
  const k = keys();
  try {
    let est = null;
    await take(k, w, await newTable(), {}, { planGb: 1, planExpectNothing: true, onEstimate: (e) => { est = e; } });
    // The skip of z/last.txt (a read that grew) adds its entry; a budget just under the run with the skip, over it without.
    const grow = (f, b) => { if (f === 'z/last.txt') return { action: 'skip', verdict: 'x', why: 'x'.repeat(400) }; return { action: 'store', data: b }; };
    let est2 = null;
    await take(k, w, await newTable(), {}, { planGb: 1, planExpectNothing: true, scanFile: grow, onEstimate: (e) => { est2 = e; } });
    assert.ok(est2 !== null && est !== null);
    const r = await take(k, w, await newTable(), {}, { planGb: 1, planExpectNothing: true, scanFile: grow, maxManifestJson: est2 - 1 });
    assert.equal(r.pool.end, 'tooManyPieces', `${r.pool.end}: ${r.pool.because}`);
    assert.equal(typeof r.pool.measuredStop, 'object');
    assert.equal(Object.hasOwn(r, 'measuredStop'), false);
  } finally { w.done(); }
});

test('C18 the pool bucket and the charge ride every answer; bucket stays the index\'s', async () => {
  const w = tree({ 'a/one.txt': text(20), 'a/two.txt': text(30, 't') });
  const k = keys(), t = await newTable();
  try {
    const fixY = (i) => ({ bucketPrefix: 'host/Y' });
    // About the bucket a run LEARNS, so none is given (c3a2: take's default is PFX, which would make host/Y another bucket).
    const noBucket = () => ({ pool: { table: t, bucket: null, deadlineMs: Date.now() + 10 * 60 * 1000 } });
    const rb = await take(k, w, t, noBucket(), { batchBytes: 1, poolStoreBatch: fakeStore((i) => (i === 1 ? fixY() : { ok: false, end: 'budget', because: 'b', bucketPrefix: 'host/Y' })).fn });
    assert.equal(rb.pool.end, 'budget');
    assert.equal(rb.pool.bucketPrefix, 'host/Y');
    assert.equal(rb.bucket, null);
    const rn = await take(k, w, t, noBucket(), { poolStoreBatch: fakeStore(fixY).fn });
    reached(rn); assert.equal(rn.pool.end, 'complete');
    assert.equal(rn.pool.bucketPrefix, 'host/Y');
    let scans = 0;
    const rt = await take(k, w, t, Object.assign(noBucket(), { index: indexOf(k, 2), bucket: 'bucket/W' }), { batchBytes: 1, poolStoreBatch: fakeStore((i, items, run) => { run.charge.objects += 3; return fixY(); }).fn,
      scanFile: (p, b) => { scans += 1; if (scans === 2) throw new Error('scan'); return { action: 'store', data: b }; } });
    assert.equal(rt.pool.end, 'threw');
    assert.equal(rt.pool.bucketPrefix, 'host/Y');
    assert.deepEqual(rt.pool.charge, { objects: 3, bytes: 0 }, 'the charge before the throw');
    assert.equal(rt.bucket, 'bucket/W', 'the index\'s bucket');
    for (const r of [rb, rn, rt]) { assert.equal(Object.hasOwn(r.pool, 'past'), false); assert.equal(Object.hasOwn(r.pool, 'demotedNames'), false); }
  } finally { w.done(); }
});

test('C25 stat entries: a pool run\'s equal a weekly run\'s over one tree', async () => {
  const w = tree({ 'a/one.txt': text(20), 'a/two.bin': binary(600 * 1024, 'two'), 'a/empty.txt': Buffer.alloc(0) });
  const k = keys();
  try {
    const rp = await take(k, w, await newTable());
    const rw = await weekly(k, w, {}, { uploadChunks: async (d, batch) => ({ ok: true, keys: new Map(batch.map((b, i) => [b.name, `o1/acct1/1/${PERIOD}/k${i}${crypto.randomBytes(3).toString('hex')}`])), lockedUntil: new Map(batch.map((b) => [b.name, FLOOR()])), bucket: 'bucket/' }),
      uploadManifest: async () => ({ ok: true, key: `o1/acct1/1/${PERIOD}/m1`, lockedUntilMs: FLOOR() }) });
    assert.equal(rw.ok, true, rw.because);
    const by = (r) => [...r.statEntries].sort((a, b) => (a.path < b.path ? -1 : 1));
    assert.ok(rp.statEntries.length >= 2);
    assert.deepEqual(by(rp), by(rw));
  } finally { w.done(); }
});

test('C26 the listing: an optional root the index drops is dropped both ways; an empty index takes it both ways', async () => {
  const w = tree({ 'req/a.txt': text(20), 'opt1/b.txt': text(20, 'b'), 'opt2/c.bin': binary(2 * 1024 * 1024, 'c') });
  const k = keys();
  const roots = [{ name: 'req', path: path.join(w.root, 'req') }, { name: 'opt1', path: path.join(w.root, 'opt1'), optional: true }, { name: 'opt2', path: path.join(w.root, 'opt2'), optional: true }];
  try {
    const big = indexOf(k, 200000 - 8);
    const views = [];
    const gate = (v) => { views.push(v); return { go: false }; };
    await take(k, w, await newTable(), { root: undefined, roots, index: big, bucket: 'bucket/' }, { poolGate: gate });
    await take(k, w, await newTable(), { root: undefined, roots }, { poolGate: gate });
    const listedBig = await snap.listRoots(roots, fs, { cost: (f) => ({ chunks: Math.floor(2 * f.size / (256 * 1024)) + 1, bytes: 0, manifest: 0 }), fits: () => true });
    assert.ok(listedBig.files.length >= 3, 'premise: three files listed with room');
    assert.equal(views.length, 2);
    const paths = (v) => v.files.map((f) => f.path).sort();
    assert.ok(!paths(views[0]).some((p) => p.startsWith('opt2/')), 'the big index drops opt2');
    assert.ok(views[0].skipped.some((s) => /opt2/.test(JSON.stringify(s))), 'opt2 named in skipped');
    assert.ok(paths(views[1]).some((p) => p.startsWith('opt2/')), 'CONTROL: an empty index takes opt2');
    // The weekly run with the same big index lists the same (its skipped list names opt2 too).
    const rw = await weekly(k, w, { root: undefined, roots, index: big, bucket: 'bucket/' }, {
      uploadChunks: async (d, batch) => ({ ok: true, keys: new Map(batch.map((b, i) => [b.name, `o1/acct1/1/${PERIOD}/w${i}${crypto.randomBytes(3).toString('hex')}`])), lockedUntil: new Map(batch.map((b) => [b.name, FLOOR()])), bucket: 'bucket/' }),
      uploadManifest: async () => ({ ok: true, key: `o1/acct1/1/${PERIOD}/m26`, lockedUntilMs: FLOOR() }) });
    assert.equal(rw.ok, true, rw.because);
    const skipPaths = (list) => list.map((s) => s.path).sort();
    assert.ok(rw.skippedList.some((s) => /opt2/.test(JSON.stringify(s))), 'the weekly run names opt2 in its skippedList');
    assert.deepEqual(skipPaths(rw.skippedList), skipPaths(views[0].skipped), 'the same skips both ways');
    assert.equal(rw.files, views[0].files.length, 'the same files listed both ways');
  } finally { w.done(); }
});

test('C28 the index never names in pool mode: a piece indexed by its weekly and its pool name is still stored', async () => {
  const w = tree({ 'a/one.txt': text(20) });
  const k = keys();
  try {
    const data = fs.readFileSync(path.join(w.root, 'a/one.txt'));
    const piece = [...bf.chunkBuffer(data)][0];
    const mkid = snap.memberKeyIdOf(k.member.pk);
    const index = new Map([
      [bf.chunkName(k.nk, piece), { key: `o1/acct1/1/${PERIOD}/wk1`, lockedUntilMs: FLOOR(), memberKeyId: mkid }],
      [bf.chunkName(k.poolKey, piece), { key: `o1/acct1/1/${PERIOD}/wk2`, lockedUntilMs: FLOOR(), memberKeyId: mkid }],
    ]);
    const store = fakeStore();
    const r = await take(k, w, await newTable(), { index, bucket: 'bucket/' }, { poolStoreBatch: store.fn });
    assert.notEqual(r.pool.end, 'precheck', 'premise: the index checks passed');
    reached(r); assert.equal(r.pool.end, 'complete');
    assert.deepEqual(store.calls.flatMap((c) => c.names), [bf.chunkName(k.poolKey, piece)], 'one pool item');
    assert.doesNotMatch(JSON.stringify(r, (key, v) => (v instanceof Map ? [...v] : typeof v === 'bigint' ? String(v) : v)), /wk1|wk2/);
  } finally { w.done(); }
});

test('C34 the names test runs on every predicted row, reported before the batch holding the differing name', async () => {
  const w = tree({ 'a/np.txt': text(20, 'np'), 'a/ap.txt': text(20, 'ap'), 'a/un.txt': text(20, 'un') });
  const k = keys(), t = await newTable();
  try {
    await prime(k, w, t);
    const Z = crypto.createHash('sha256').update('Z').digest('hex');
    t.setStat(Object.assign({}, statEntry(t, 'a/np.txt'), { names: [Z] }));          // not all proved (Z unproved), names differ
    const [apName] = poolNamesOf(k, fs.readFileSync(path.join(w.root, 'a/ap.txt')));
    const W2 = crypto.createHash('sha256').update('W2').digest('hex');
    await proveName(t, W2, FLOOR() + DAY);
    t.setStat(Object.assign({}, statEntry(t, 'a/ap.txt'), { names: [W2] }));          // all proved, names differ
    // un.txt: no stat entry, so unpredicted
    t.stats.delete('a/un.txt');
    const log = [];
    const store = fakeStore((i, items) => { log.push(['store', items.map((x) => x.name)]); return {}; });
    const r = await take(k, w, t, {}, { batchBytes: 1, poolStoreBatch: store.fn, poolRegate: (v) => { log.push(['regate', v.phase, v.demoted.map((d) => [d.path, d.kind, d.allProved])]); return { go: true, worstCase: { ...WC }, weeklyCost: { ...WK } }; } });
    reached(r); assert.equal(r.pool.end, 'complete', `${r.pool.end}: ${r.pool.because}`);
    const walk = log.filter((x) => x[0] === 'regate' && x[1] === 'walk');
    const reported = walk.flatMap((x) => x[2]);
    assert.deepEqual(reported.find((d) => d[0] === 'a/np.txt'), ['a/np.txt', 'names', false]);
    assert.deepEqual(reported.find((d) => d[0] === 'a/ap.txt'), ['a/ap.txt', 'names', true]);
    assert.equal(reported.some((d) => d[0] === 'a/un.txt'), false, 'CONTROL: an unpredicted row is never tested');
    const iReg = log.findIndex((x) => x[0] === 'regate' && x[2].some((d) => d[0] === 'a/ap.txt'));
    const iStore = log.findIndex((x) => x[0] === 'store' && x[1].includes(apName));
    assert.ok(iReg >= 0 && iReg < iStore, 'reported before the batch holding its first differing name');
  } finally { w.done(); }
});

test('C35 (c) the gate timer on a real epoch clock and the far-deadline refusal', async () => {
  const w = tree({ 'a/one.txt': text(20) });
  const k = keys(), t = await newTable();
  try {
    const deadlineMs = Date.now() + 14 * 60 * 1000;
    // The gate's delay is deadlineMs - now(), 14 minutes here. The premise is about the ABSOLUTE deadline: a timer given
    // deadlineMs itself would pass setTimeout's ceiling and fire at once. (The TIMER_MAX_MS clamp is a guard that the
    // 15-minute refusal makes unreachable.)
    assert.ok(deadlineMs > 2 ** 31 - 1, 'premise: the absolute deadline is past the timer ceiling, so a timer given it would fire at once');
    const pass = fakePass();
    // A bucket given (c3a2): the deadline is the premise, and without one the run ends at the no-bucket check.
    const r = await take(k, w, t, { pool: { table: t, bucket: { prefix: PFX }, deadlineMs } }, { poolGate: () => new Promise((res) => setTimeout(() => res(GO()), 10)), poolExtendPass: pass.fn });
    reached(r); assert.equal(r.pool.end, 'complete', `${r.pool.end}: ${r.pool.because}`);
    let nows = 0, statOfs = 0;
    const realStat = t.statOf;
    t.statOf = (p) => { statOfs += 1; return realStat.call(t, p); };
    const far = await take(k, w, t, { pool: { table: t, bucket: null, deadlineMs: Date.now() + 16 * 60 * 1000 } }, { now: () => { nows += 1; return Date.now(); } });
    t.statOf = realStat;
    assert.equal(far.pool.end, 'input');
    assert.equal(nows, 1);
    assert.equal(statOfs, 0);
    // Before the fixed sentence (review round 4 N6): the refusal keeps its own at the top.
    assert.equal(far.because, far.pool.because);
    assert.notEqual(far.because, FIXED);
    // And a first clock reading that is not usable: its own sentence at the top, end failed.
    const bad = await take(k, w, t, {}, { now: () => NaN });
    assert.equal(bad.because, 'this computer\'s clock gave no usable time');
    assert.equal(bad.pool.end, 'failed');
    // A first reading far in the past (review round 8 N5): the clock check runs before the 15-minute refusal, which
    // would otherwise see every deadline as far ahead of it.
    const old = await take(k, w, t, {}, { now: () => -1e16 });
    assert.equal(old.pool.end, 'failed', `${old.pool.end}: ${old.pool.because}`);
    assert.equal(old.because, 'this computer\'s clock gave no usable time');
    assert.equal(far.pool.because, 'the pool deadline is more than 15 minutes ahead');
    // A clock stepping back an hour after the first reading, and a gate that never answers (review round 12 W1): the
    // gate-time reading is below the run's first, so the run ends deadline without racing the gate at all.
    // Which reading is the gate's: the last one before the gate is called, counted on a run that answers (the
    // prediction's own reading is checked the same way, below, so the step must come after it).
    let nC = 0, gateAt = 0;
    const cal = await take(k, w, t, {}, { now: () => { nC += 1; return Date.now(); }, poolGate: () => { gateAt = nC; return GO(); } });
    reached(cal); assert.equal(cal.pool.end, 'complete', `premise: ${cal.pool.because}`);
    assert.ok(gateAt >= 3, `premise: the gate reading is past the first and the prediction's (${gateAt})`);
    let nR = 0;
    const back = await take(k, w, t, { pool: { table: t, bucket: null, deadlineMs: Date.now() + 300 } }, { now: () => (++nR >= gateAt ? Date.now() - 3600 * 1000 : Date.now()), poolGate: () => new Promise(() => {}) });
    assert.equal(back.pool.end, 'deadline', `${back.pool.end}: ${back.pool.because}`);
    assert.equal(back.pool.because, 'this computer\'s clock went back before the pool gate');
    // The prediction's reading, below the first (review round 13 N3): deadline, before any prediction.
    let nP = 0;
    const backP = await take(k, w, t, {}, { now: () => (++nP === 1 ? Date.now() : Date.now() - 3600 * 1000) });
    assert.equal(backP.pool.end, 'deadline', `${backP.pool.end}: ${backP.pool.because}`);
    assert.equal(backP.pool.because, 'this computer\'s clock went back before the pool prediction');
    // The re-gate's default time limit (review round 11 N2): no poolHookMs, a hook answering go after 20 ms.
    const slow = await take(k, w, t, {}, { poolRegate: () => new Promise((res) => setTimeout(() => res({ go: true, worstCase: { ...WC }, weeklyCost: { ...WK } }), 20)) });
    reached(slow); assert.equal(slow.pool.end, 'complete', `${slow.pool.end}: ${slow.pool.because}`);
    // Both hook views are frozen at the top level too (review round 11 N3): a write to one of their fields throws.
    const writes = [];
    const tryWrite = (x, f) => { try { x[f] = null; writes.push(`${f} written`); } catch (e) { writes.push(e instanceof TypeError ? `${f} refused` : `${f} other`); } };
    const fr = await take(k, w, t, {}, { poolGate: (x) => { tryWrite(x, 'files'); tryWrite(x, 'skippedExtra'); return GO(); },
      poolRegate: (x) => { tryWrite(x, 'phase'); tryWrite(x, 'asked'); return { go: true, worstCase: { ...WC }, weeklyCost: { ...WK } }; } });
    reached(fr); assert.equal(fr.pool.end, 'complete', `${fr.pool.end}: ${fr.pool.because}`);
    assert.deepEqual([...new Set(writes)], ['files refused', 'skippedExtra refused', 'phase refused', 'asked refused']);
  } finally { w.done(); }
});

test('C35 (d) rows share statOf\'s array, never frozen by the hooks; the hooks get frozen copies', async () => {
  const w = tree({ 'a/one.txt': text(20) });
  const k = keys(), t = await newTable();
  try {
    await prime(k, w, t);
    // predictFiles' row names ARE the array statOf returned.
    const listed = await snap.listRoots([{ name: '', path: w.root }], fs);
    let handed = null;
    const tt = { statOf: (p) => { handed = t.statOf(p); return handed; }, peek: (n) => t.peek(n) };
    const pr = await pp.predictFiles(listed.files, tt, { tag: sm.knownSecretsTag(k.poolKey), rulesHash: require('./sourcehash').scanRulesHash(), maxText: snap.MAX_TEXT, floorMs: FLOOR(), nowMs: Date.now() });
    assert.equal(pr.files[0].names, handed.names, 'the same array');
    // Through a run: the table's array is not frozen after the gate, the gate's rows are.
    const stat = t.stats.get('a/one.txt');
    const shared = { names: t.names, statOf: (p) => (p === 'a/one.txt' ? stat : null) };
    // c3a2: the manifest phase's four table calls are forwarded too, or the input check would refuse the wrapper.
    for (const m of ['peek', 'entry', 'prove', 'demote', 'drop', 'addSeal', 'setAside', 'setPending', 'setManifestNames', 'setStat', 'dropStat']) shared[m] = (...a) => t[m](...a);
    let rowsView = null, filesThrew = false;
    const r = await take(k, w, t, { pool: { table: shared, bucket: { prefix: PFX }, deadlineMs: Date.now() + 60000 } }, { poolGate: (v) => {
      rowsView = v.predictions;
      try { v.files.push({}); } catch { filesThrew = true; }
      return GO();
    } });
    reached(r); assert.equal(r.pool.end, 'complete', `${r.pool.end}: ${r.pool.because}`);
    assert.equal(Object.isFrozen(stat.names), false, 'the table\'s array is not frozen');
    assert.equal(Object.isFrozen(rowsView), true);
    assert.equal(Object.isFrozen(rowsView[0]), true);
    assert.equal(Object.isFrozen(rowsView[0].names), true);
    assert.notEqual(rowsView[0].names, stat.names, 'a copy');
    assert.equal(filesThrew, true, 'a hook pushing to files throws');
    // A hook that writes a view's figure throws; caught, the next re-gate still sees the original.
    const w2 = tree({ 'a/one.txt': text(20), 'a/two.txt': text(20, '2') });
    const t2 = await newTable();
    await prime(k, w2, t2);
    t2.setStat(Object.assign({}, t2.statOf('a/two.txt'), { names: [crypto.createHash('sha256').update('q').digest('hex')] }));
    const seen = [];
    const r2 = await take(k, w2, t2, {}, { batchBytes: 1, poolRegate: (v) => {
      let threw = false;
      try { v.remaining.objects = 0; } catch { threw = true; }
      seen.push({ threw, remaining: { ...v.remaining } });
      return { go: true, worstCase: { ...WC }, weeklyCost: { ...WK } };
    } });
    reached(r2); assert.equal(r2.pool.end, 'complete', `${r2.pool.end}: ${r2.pool.because}`);
    assert.ok(seen.length >= 2, 'premise: a walk re-gate ran');
    assert.ok(seen.every((s) => s.threw), 'every view is frozen');
    assert.deepEqual(seen[1].remaining, REM, 'the next view carries the original figure');
    // Uncaught, the write ends regate.
    const r3 = await take(k, w2, t2, {}, { poolRegate: (v) => { v.remaining.objects = 0; return { go: true, worstCase: { ...WC }, weeklyCost: { ...WK } }; } });
    assert.equal(r3.pool.end, 'regate', 'the write throws (the view is frozen), so a valid go never returns');
    w2.done();
  } finally { w.done(); }
});

test('C36 pendingDemoted, a missing proved entry, and the gate view\'s fields', async () => {
  const P = text(40, 'P');
  const w = tree({ 'a/1.txt': P, 'a/2.txt': P });
  const k = keys(), t = await newTable();
  try {
    await prime(k, w, t);
    t.setStat(Object.assign({}, t.statOf('a/2.txt'), { names: [crypto.createHash('sha256').update('other').digest('hex')] }));
    t.stats.delete('a/1.txt');
    const store = fakeStore();
    const views = [];
    const r = await take(k, w, t, {}, { batchBytes: 1, poolStoreBatch: store.fn, poolRegate: (v) => { views.push(v); return { go: true, worstCase: { ...WC }, weeklyCost: { ...WK } }; } });
    reached(r); assert.equal(r.pool.end, 'complete', `${r.pool.end}: ${r.pool.because}`);
    assert.equal(store.calls.length, 1, 'no storeBatch call follows the demotion');
    assert.ok(store.calls.every((c) => c.names.length > 0), 'never an empty call');
    // c3a2: the demotion no later batch carried is handed to the walk re-gate before the manifest (C10), no longer answered.
    assert.deepEqual(views.filter((v) => v.phase === 'walk').map((v) => v.demoted.map((d) => [d.path, d.kind])), [[['a/2.txt', 'names']]]);
    assert.equal(Object.hasOwn(r.pool, 'pendingDemoted'), false);
    // (b) an ok answer missing one item's name in proved ends weekly.
    const rb = await take(k, w, await newTable(), {}, { poolStoreBatch: fakeStore((i, items, run, base) => { base.proved.delete(items[0].name); return {}; }).fn });
    assert.equal(rb.pool.end, 'weekly');
  } finally { w.done(); }
  // (c) keyLen, maxFile, skippedExtra; each view file holds exactly six fields; skipped is frozen copies.
  const v = tree({ 'a/one.txt': text(20), 'a/z.gz': Buffer.concat([Buffer.from('1f8b0800000000000003', 'hex'), crypto.randomBytes(64)]) });
  const k2 = keys();
  try {
    let view = null;
    const r = await take(k2, v, await newTable(), {}, { maxFile: 50 * 1024 * 1024, poolGate: (x) => { view = x; return { go: false }; } });
    assert.equal(r.pool.end, 'choice');
    assert.equal(view.keyLen, Buffer.byteLength(`o1/m1/1/pool/${'0'.repeat(64)}`));
    assert.equal(view.maxFile, 50 * 1024 * 1024);
    assert.equal(view.skippedExtra, 0);
    for (const f of view.files) {
      assert.deepEqual(Object.keys(f).sort(), ['ctimeNs', 'dev', 'ino', 'mtimeNs', 'path', 'size']);
      assert.equal(typeof f.dev, 'bigint');
      assert.equal(Object.isFrozen(f), true);
    }
    assert.equal(Object.isFrozen(view.skipped), true);
  } finally { v.done(); }
  // (d) skippedExtra past MAX_SKIPPED (review round 9 N5): deps.fs lists 100,001 names in one folder that cannot be read,
  // so the walk keeps 100,000 skips and counts one more.
  const MAX_SKIPPED = 100000;   // backupsnapshot.js's MAX_SKIPPED, which it does not export
  const g = tree({ 'a/one.txt': text(20) });
  const k3 = keys();
  try {
    const fsReal = require('fs');
    const dir = path.join(g.root, 'a');
    const ghost = (p) => path.dirname(p) === dir && path.basename(p).startsWith('ghost-');
    const fsFake = Object.assign({}, fsReal, {
      readdirSync: (p, o) => (p === dir ? fsReal.readdirSync(p, o).concat(Array.from({ length: MAX_SKIPPED + 1 }, (_, i) => `ghost-${i}`)) : fsReal.readdirSync(p, o)),
      lstatSync: (p, o) => { if (ghost(p)) throw Object.assign(new Error('gone'), { code: 'ENOENT' }); return fsReal.lstatSync(p, o); } });
    let view = null;
    const r = await take(k3, g, await newTable(), {}, { fs: fsFake, poolGate: (x) => { view = x; return { go: false }; } });
    assert.equal(r.pool.end, 'choice', `${r.pool.end}: ${r.pool.because}`);
    assert.equal(view.skipped.length, MAX_SKIPPED);
    assert.equal(view.skippedExtra, 1);
  } finally { g.done(); }
  // A WEEKLY run with a poolNamingKey writes statEntries carrying the rules hash.
  const u = tree({ 'a/one.txt': text(20) });
  try {
    const rw = await weekly(keys(), u, {}, { uploadChunks: async (d, batch) => ({ ok: true, keys: new Map(batch.map((b, i) => [b.name, `o1/acct1/1/${PERIOD}/u${i}`])), lockedUntil: new Map(batch.map((b) => [b.name, FLOOR()])), bucket: 'bucket/' }),
      uploadManifest: async () => ({ ok: true, key: `o1/acct1/1/${PERIOD}/m1`, lockedUntilMs: FLOOR() }) });
    assert.equal(rw.ok, true, rw.because);
    assert.equal(rw.statEntries.length, 1);
  } finally { u.done(); }
});

test('C29 the gate figure: one short of weeklyCost plus worstCase ends budget with no /extend; equal reaches the pass', async () => {
  const w = tree({ 'a/s.txt': text(25, 's') });
  const k = keys(), t = await newTable();
  try {
    await prime(k, w, t);
    const [sn] = poolNamesOf(k, fs.readFileSync(path.join(w.root, 'a/s.txt')));
    await proveName(t, sn, Date.now() + 2 * DAY);
    const worst = { objects: 50, bytes: 5000 }, weeklyC = { objects: 10, bytes: 1000 };
    for (const field of ['objects', 'bytes']) {
      const rem = { objects: worst.objects + weeklyC.objects, bytes: worst.bytes + weeklyC.bytes };
      rem[field] -= 1;
      const pass = fakePass();
      const r = await take(k, w, t, {}, { poolGate: () => GO({ worstCase: { ...worst }, weeklyCost: { ...weeklyC }, remaining: rem }), poolExtendPass: pass.fn });
      assert.equal(r.pool.end, 'budget', field);
      assert.equal(pass.calls.length, 0, field);
    }
    const pass = fakePass();
    const r = await take(k, w, t, {}, { poolGate: () => GO({ worstCase: { ...worst }, weeklyCost: { ...weeklyC }, remaining: { objects: 60, bytes: 6000 } }), poolExtendPass: pass.fn });
    assert.equal(pass.calls.length, 1, `CONTROL reaches the pass (${r.pool.because})`);
  } finally { w.done(); }
});

test('C37 roomLeft and batchFits, literal cases', () => {
  const amp = 10 ** 9;
  const P = (o) => ({ objects: o, bytes: amp });
  const B = (b) => ({ objects: amp, bytes: b });
  for (const [mk, label] of [[P, 'objects'], [B, 'bytes']]) {
    const L = (R, A, c, w, wk) => px.roomLeft(mk(R), mk(A), mk(c), mk(w), mk(wk));
    assert.equal(L(100, 10, 30, 30, 90), false, `${label}: 80 < 90`);
    assert.equal(L(100, 10, 30, 30, 80), true, `${label}: equality`);
    assert.equal(L(100, 10, 30, 35, 75), true, `${label}: 80 = 75 + 5`);
    assert.equal(L(100, 10, 30, 36, 75), false, `${label}: worst 36`);
    assert.equal(L(100, 10, 30, 20, 85), false, `${label}: the max floor`);
  }
  const ok = [{ objects: 100, bytes: 100 }, { objects: 10, bytes: 0 }, { objects: 30, bytes: 0 }, { objects: 30, bytes: 0 }, { objects: 80, bytes: 100 }];
  assert.equal(px.roomLeft(...ok), true, 'CONTROL: the base case passes');
  const nul = (i, f) => ok.map((x, j) => (j === i ? Object.assign({}, x, { [f]: null }) : x));
  assert.equal(px.roomLeft(...nul(0, 'objects')), false);
  assert.equal(px.roomLeft(...nul(0, 'bytes')), false);
  assert.equal(px.roomLeft(...nul(1, 'objects')), false);
  assert.equal(px.roomLeft(null, ok[1], ok[2], ok[3], ok[4]), false);
  const Bq = 5000;
  assert.equal(px.batchFits({ objects: 590, bytes: Bq }, 100, { objects: 490, bytes: Bq }), true);
  assert.equal(px.batchFits({ objects: 589, bytes: Bq }, 100, { objects: 490, bytes: Bq }), false);
  assert.equal(px.batchFits({ objects: 590, bytes: Bq - 1 }, 100, { objects: 490, bytes: Bq }), false);
  assert.equal(px.batchFits(null, 100, { objects: 490, bytes: Bq }), false);
  assert.equal(px.batchFits({ objects: null, bytes: Bq }, 100, { objects: 490, bytes: Bq }), false);
  assert.equal(px.batchFits({ objects: 590, bytes: null }, 100, { objects: 490, bytes: Bq }), false);
  assert.equal(px.lowLeft({ objects: null, bytes: 5 }, { objects: 10, bytes: 1 }), false, 'lowLeft keeps null as no limit');
});

test('C37 in c2c: a partial figure ends budget, from a storeBatch answer or the pass; a figure is adopted only with its charge', async () => {
  const w = tree({ 'a/one.txt': text(20), 'a/two.txt': text(20, '2'), 'a/three.txt': text(20, '3') });
  const k = keys(), t = await newTable();
  try {
    await prime(k, w, t);
    t.setStat(Object.assign({}, t.statOf('a/three.txt'), { names: [crypto.createHash('sha256').update('d').digest('hex')] }));
    const R = { objects: 90000, bytes: 2 ** 49 };
    const seen = [];
    const store = fakeStore((i, items, run) => (i === 1 ? { remaining: { ...R }, chargeAtRemaining: { ...run.charge } } : { remaining: { objects: 5, bytes: null }, chargeAtRemaining: { objects: 2, bytes: 0 } }));
    const r = await take(k, w, t, {}, { batchBytes: 1, poolStoreBatch: store.fn, poolRegate: (v) => { seen.push(v); return { go: true, worstCase: { ...WC }, weeklyCost: { ...WK } }; } });
    // Review round 4 W3: batch 2's partial figure (bytes null) would fail toward more room; the run ends budget there.
    assert.equal(r.pool.end, 'budget', `${r.pool.end}: ${r.pool.because}`);
    assert.match(r.pool.because, /remaining figure it cannot use/);
    assert.equal(store.calls.length, 2, 'no batch after the partial figure');
    // The pass the same way: an ok pass answering a partial figure ends budget before the walk.
    for (const [label, rem, end] of [['partial', { objects: 5, bytes: null }, 'budget'], ['no objects', { bytes: 5 }, 'budget'], ['CONTROL none', null, 'complete'], ['CONTROL full', { objects: 90000, bytes: 2 ** 49 }, 'complete']]) {
      const st = fakeStore();
      const rp = await take(k, w, t, {}, { poolExtendPass: fakePass(() => ({ remaining: rem })).fn, poolStoreBatch: st.fn });
      if (end === 'complete') reached(rp);
      assert.equal(rp.pool.end, end, `${label}: ${rp.pool.because}`);
      if (end === 'budget') assert.equal(st.calls.length, 0, label);
    }
    // Review round 2 W1: a full remaining with no chargeAtRemaining is not adopted (the run's later, larger charge
    // would grant more room than the relay did): the gate's figure and its charge stand.
    const t2 = await newTable();
    await prime(k, w, t2);
    t2.setStat(Object.assign({}, t2.statOf('a/three.txt'), { names: [crypto.createHash('sha256').update('d').digest('hex')] }));
    const seen2 = [];
    const store2 = fakeStore((i) => (i === 1 ? { remaining: { objects: 5, bytes: 5 }, chargeAtRemaining: null } : {}));
    const r2 = await take(k, w, t2, {}, { batchBytes: 1, poolStoreBatch: store2.fn, poolRegate: (v) => { seen2.push(v); return { go: true, worstCase: { ...WC }, weeklyCost: { ...WK } }; } });
    // Review round 6 W1: not adopted, and not spent past either: the run ends budget at that answer.
    assert.equal(r2.pool.end, 'budget', `${r2.pool.end}: ${r2.pool.because}`);
    assert.equal(store2.calls.length, 1, 'no batch after the figure it could not use');
    // A charge beside the figure past the run's own (review round 8 N4): it would subtract less than was spent.
    const t4 = await newTable();
    await prime(k, w, t4);
    const store4 = fakeStore((i, items, run) => (i === 1 ? { remaining: { objects: 90000, bytes: 2 ** 49 }, chargeAtRemaining: { objects: run.charge.objects + 1, bytes: 0 } } : {}));
    const r4 = await take(k, w, t4, {}, { batchBytes: 1, poolStoreBatch: store4.fn });
    assert.equal(r4.pool.end, 'budget', `${r4.pool.end}: ${r4.pool.because}`);
    assert.equal(store4.calls.length, 1);
    // The bytes half (review round 10 W1): the objects match the run's, the bytes are one past.
    const t5 = await newTable();
    await prime(k, w, t5);
    const store5 = fakeStore((i, items, run) => (i === 1 ? { remaining: { objects: 90000, bytes: 2 ** 49 }, chargeAtRemaining: { objects: run.charge.objects, bytes: run.charge.bytes + 1 } } : {}));
    const r5 = await take(k, w, t5, {}, { batchBytes: 1, poolStoreBatch: store5.fn });
    assert.equal(r5.pool.end, 'budget', `${r5.pool.end}: ${r5.pool.because}`);
    assert.equal(store5.calls.length, 1);
    // CONTROL: the same full figure WITH its charge is adopted and the run goes on.
    const t3 = await newTable();
    await prime(k, w, t3);
    t3.setStat(Object.assign({}, t3.statOf('a/three.txt'), { names: [crypto.createHash('sha256').update('d').digest('hex')] }));
    const store3 = fakeStore((i, items, run) => (i === 1 ? { remaining: { objects: 90000, bytes: 2 ** 49 }, chargeAtRemaining: { ...run.charge } } : {}));
    const r3 = await take(k, w, t3, {}, { batchBytes: 1, poolStoreBatch: store3.fn });
    reached(r3); assert.equal(r3.pool.end, 'complete', `${r3.pool.end}: ${r3.pool.because}`);
    assert.ok(store3.calls.length > 1);
  } finally { w.done(); }
});

test('C29 the pass is given the gate\'s weeklyCost (review round 7 W2)', async () => {
  const w = tree({ 'a/s.txt': text(25, 's') });
  const k = keys(), t = await newTable();
  try {
    await prime(k, w, t);
    const [sn] = poolNamesOf(k, fs.readFileSync(path.join(w.root, 'a/s.txt')));
    await proveName(t, sn, Date.now() + 2 * DAY);
    const pass = fakePass();
    const wk = { objects: 17, bytes: 4321 };
    // Through both hooks (Reaching the phase, c3a2): the pass re-gate would otherwise put WK back after the pass.
    const r = await take(k, w, t, {}, Object.assign(budget(WC, wk), { poolExtendPass: pass.fn }));
    reached(r); assert.equal(r.pool.end, 'complete', `${r.pool.end}: ${r.pool.because}`);
    assert.equal(pass.calls.length, 1, 'premise: the pass ran');
    assert.deepEqual(pass.calls[0].ctx.weeklyCost, wk);
    // An ok pass answer naming another bucket than the run's given one ends moved/bucket (review round 12 N2).
    const given = () => ({ pool: { table: t, bucket: { prefix: 'h/bucket/' }, deadlineMs: Date.now() + 60000 } });
    const pb = fakePass(() => ({ bucketPrefix: 'h/bucket2/' }));
    const rb = await take(k, w, null, given(), { poolExtendPass: pb.fn });
    assert.equal(pb.calls.length, 1, 'premise: the pass ran');
    assert.equal(rb.pool.end, 'moved', `${rb.pool.end}: ${rb.pool.because}`);
    assert.equal(rb.pool.moved, 'bucket');
    const rbc = await take(k, w, null, given(), { poolExtendPass: fakePass(() => ({ bucketPrefix: 'h/bucket/' })).fn });
    reached(rbc); assert.equal(rbc.pool.end, 'complete', `CONTROL: the same bucket goes on: ${rbc.pool.because}`);
    // A callee's end outside its list reads as weekly (review round 12 N3); one on the list passes through.
    const bad = { ok: false, end: 'noManifest', because: 'an end the pass never gives' };
    const rx = await take(k, w, t, {}, { poolExtendPass: fakePass(() => bad).fn });
    assert.equal(rx.pool.end, 'weekly', `${rx.pool.end}: ${rx.pool.because}`);
    const rxc = await take(k, w, t, {}, { poolExtendPass: fakePass(() => ({ ok: false, end: 'poolOff', because: 'off' })).fn });
    assert.equal(rxc.pool.end, 'poolOff', 'CONTROL: a listed end passes through');
    const rs = await take(k, w, t, {}, { poolStoreBatch: fakeStore(() => ({ ok: false, end: 'choice', because: 'an end storeBatch never gives' })).fn });
    assert.equal(rs.pool.end, 'weekly', `${rs.pool.end}: ${rs.pool.because}`);
    const rsc = await take(k, w, t, {}, { poolStoreBatch: fakeStore(() => ({ ok: false, end: 'rotate', because: 'rotate' })).fn });
    assert.equal(rsc.pool.end, 'rotate', 'CONTROL: a listed end passes through');
    // An unlisted end read as weekly carries no grant and no move of the callee's (review round 13 N1).
    const np = (end) => fakeStore(() => ({ ok: false, end, because: 'x', grantedPeriod: '2099-W01', moved: 'bucket' })).fn;
    const ru = await take(k, w, t, {}, { poolStoreBatch: np('newPeriodish') });
    assert.equal(ru.pool.end, 'weekly', `${ru.pool.end}: ${ru.pool.because}`);
    for (const f of ['newPeriod', 'grantedPeriod', 'moved']) assert.equal(Object.hasOwn(ru.pool, f), false, `no ${f}`);
    const ruc = await take(k, w, t, {}, { poolStoreBatch: np('newPeriod') });
    assert.equal(ruc.pool.end, 'newPeriod', 'CONTROL');
    assert.equal(ruc.pool.newPeriod, true, 'CONTROL');
    assert.equal(ruc.pool.grantedPeriod, '2099-W01', 'CONTROL');
    assert.equal(Object.hasOwn(ruc.pool, 'moved'), false, 'CONTROL: a newPeriod end carries no move');
    // An ok pass asking fewer names than it was given (review round 13 N2): two short names, one asked, a full figure;
    // the re-gate sees the charge after the refund.
    const w2 = tree({ 'a/p.txt': text(25, 'p'), 'a/q.txt': text(25, 'q') });
    try {
      const t2 = await newTable();
      await prime(k, w2, t2);
      for (const rel of ['a/p.txt', 'a/q.txt']) for (const n of poolNamesOf(k, fs.readFileSync(path.join(w2.root, rel)))) await proveName(t2, n, Date.now() + 2 * DAY);
      const views = [];
      const half = fakePass((names) => ({ asked: names.slice(0, 1), extended: names.slice(0, 1), remaining: { objects: 90000, bytes: 2 ** 49 } }));
      const rh = await take(k, w2, t2, {}, { poolExtendPass: half.fn, poolRegate: (v) => { views.push(v); return { go: true, worstCase: { ...WC }, weeklyCost: { ...WK } }; } });
      reached(rh); assert.equal(rh.pool.end, 'complete', `${rh.pool.end}: ${rh.pool.because}`);
      assert.equal(half.calls[0].names.length, 2, 'premise: two short names');
      assert.equal(views[0].chargeAtRemaining.objects, 1);
      assert.deepEqual(views[0].remaining, { objects: 90000, bytes: 2 ** 49 });
    } finally { w2.done(); }
  } finally { w.done(); }
});

test('C20 items: a pool batch is flushed at the item limit as well as at batchBytes (review round 2 W4)', async () => {
  const w = tree({ 'a/1.txt': text(20, '1'), 'a/2.txt': text(20, '2'), 'a/3.txt': text(20, '3'), 'a/4.txt': text(20, '4'), 'a/5.txt': text(20, '5') });
  const k = keys();
  try {
    assert.equal(snap.POOL_BATCH_ITEMS, 10000);
    const all = fakeStore();
    const r0 = await take(k, w, await newTable(), {}, { poolStoreBatch: all.fn });
    reached(r0); assert.equal(r0.pool.end, 'complete', `${r0.pool.end}: ${r0.pool.because}`);
    assert.deepEqual(all.calls.map((c) => c.names.length), [5], 'CONTROL: under both limits, one batch');
    const two = fakeStore();
    const r = await take(k, w, await newTable(), {}, { poolStoreBatch: two.fn, poolBatchItems: 2 });
    reached(r); assert.equal(r.pool.end, 'complete', `${r.pool.end}: ${r.pool.because}`);
    assert.deepEqual(two.calls.map((c) => c.names.length), [2, 2, 1]);
  } finally { w.done(); }
});

test('C20 keys: an ok storeBatch answer without a usable key for every item ends weekly, and nothing is stored (review round 2 N8)', async () => {
  const w = tree({ 'a/1.txt': text(20, '1') });
  const k = keys();
  try {
    const ok = (x) => `o1/m1/1/pool/${x.name}`;
    for (const [label, keyOf, lockOf] of [['an empty key', () => '', null], ['a number', () => 5, null], ['no key', () => undefined, null],
      ['another name\'s key', (x) => `o1/m1/1/pool/${'0'.repeat(x.name.length)}`, null], ['another owner\'s key', (x) => `o1/m2/1/pool/${x.name}`, null],
      ['a NaN lock', ok, () => NaN], ['a lock one below the floor', ok, () => FLOOR() - 1], ['a fractional lock', ok, () => FLOOR() + 0.5],
      ['a lock past the ceiling uploadManifest allows', ok, () => Date.now() + 39 * DAY + 2 * 3600 * 1000]]) {
      const store = fakeStore((i, items) => ({ proved: new Map(items.map((x) => [x.name, { key: keyOf(x), lockedUntilMs: lockOf ? lockOf() : FLOOR() + DAY }])) }));
      const r = await take(k, w, await newTable(), {}, { poolStoreBatch: store.fn });
      assert.equal(r.pool.end, 'weekly', label);
      assert.match(r.pool.because, /without a key for every chunk/, label);
    }
    const rc = await take(k, w, await newTable(), {}, { poolStoreBatch: fakeStore((i, items) => ({ proved: new Map(items.map((x) => [x.name, { key: ok(x), lockedUntilMs: Date.now() + 38 * DAY }])) })).fn });
    reached(rc); assert.equal(rc.pool.end, 'complete', `CONTROL: a lock inside the ceiling: ${rc.pool.because}`);
    // storeBatch naming another bucket than the run's given one (review round 10 N3) ends moved/bucket.
    const given = { pool: { table: await newTable(), bucket: { prefix: 'h/bucket/' }, deadlineMs: Date.now() + 60000 } };
    const rm = await take(k, w, null, given, { poolStoreBatch: fakeStore(() => ({ bucketPrefix: 'h/bucket2/' })).fn });
    assert.equal(rm.pool.end, 'moved', `${rm.pool.end}: ${rm.pool.because}`);
    assert.equal(rm.pool.moved, 'bucket');
    assert.equal(rm.pool.bucketPrefix, 'h/bucket/');
    const given2 = { pool: { table: await newTable(), bucket: { prefix: 'h/bucket/' }, deadlineMs: Date.now() + 60000 } };
    const rmc = await take(k, w, null, given2, { poolStoreBatch: fakeStore(() => ({ bucketPrefix: 'h/bucket/' })).fn });
    reached(rmc); assert.equal(rmc.pool.end, 'complete', `CONTROL: the same bucket goes on: ${rmc.pool.because}`);
    // Each proved entry is read once and its copy kept (review round 12 N5).
    const reads = { key: 0, lock: 0 };
    const counting = fakeStore((i, items, run, b0) => {
      for (const [n, v] of b0.proved) b0.proved.set(n, { get key() { reads.key += 1; return v.key; }, get lockedUntilMs() { reads.lock += 1; return v.lockedUntilMs; } });
      return {};
    });
    const ro = await take(k, w, await newTable(), {}, { poolStoreBatch: counting.fn });
    reached(ro); assert.equal(ro.pool.end, 'complete', `${ro.pool.end}: ${ro.pool.because}`);
    const n = Object.keys(storedOf(ro)).length;
    assert.ok(n > 0, 'premise: names stored');
    assert.deepEqual(reads, { key: n, lock: n });
    // The objects uploadManifest received (c3a2; pool.stored is no longer answered) are the copies, with no getter.
    for (const v of Object.values(storedOf(ro))) assert.deepEqual(Object.getOwnPropertyDescriptor(v, 'key').get, undefined, 'the copy, not the answer');
    // The ceiling is read at the check, as uploadManifest reads it (review round 11 W1): the run starts 30 minutes
    // into this period, the clock moves 6 days on (the same period) when storeBatch is called, and the lock is
    // 38 days past that, which is past the run's start plus LOCK_MAX_MS and an hour.
    const base = MONDAY + Math.floor((Date.now() - MONDAY) / WEEK) * WEEK + 30 * 60 * 1000;
    let moved = false;
    const kLong = keys({ period: snap.periodOf(base) });
    // A bucket given (c3a2): the walk's success is the subject, and without one the run ends at the no-bucket check.
    const rl = await take(kLong, w, await newTable(), { pool: { table: await newTable(), bucket: { prefix: PFX }, deadlineMs: base + 10 * 60 * 1000 } }, {
      now: () => (moved ? base + 6 * DAY : base),
      poolStoreBatch: fakeStore((i, items, run, b0) => { moved = true; for (const v of b0.proved.values()) v.lockedUntilMs = base + 44 * DAY; return {}; }).fn });
    assert.equal(snap.periodOf(base + 6 * DAY), snap.periodOf(base), 'premise: one period');
    assert.ok(base + 44 * DAY > base + 39 * DAY + 3600 * 1000, 'premise: past the start-time ceiling');
    reached(rl); assert.equal(rl.pool.end, 'complete', `${rl.pool.end}: ${rl.pool.because}`);
  } finally { w.done(); }
});

/* ---- kosmos#10544 c3a2 (plan .claude/plans/poolseal-10544.md "Checks to write"): the manifest phase, through its
   stand-ins (fakeManifest for uploadManifest, fakeList for sendPoolList). Each arm follows "Reaching the phase". ---- */

test('c3a C1 the pool hash: tagged apart from the weekly hash even on one key id; the weekly hash pinned', () => {
  const ctx = { epoch: '1', period: '2027-W01' }, pk = Buffer.alloc(32, 7), id = 'ab'.repeat(8);
  const m = { files: [{ path: 'a/x.txt', size: 3, chunks: ['c'.repeat(64)] }], redacted: [], skipped: [], skippedNotListed: [] };
  const weekly = snap.contentHash(ctx, pk, id, m);
  assert.equal(weekly, WEEKLY_VECTOR, 'the weekly hash over a fixed manifest is unchanged');
  assert.notEqual(snap.poolContentHash(ctx, pk, id, m), weekly, 'the same key id given as both: still apart');
  assert.notEqual(snap.poolContentHash(ctx, pk, 'cd'.repeat(8), m), weekly);
  assert.equal(snap.poolContentHash(ctx, pk, id, m), snap.poolContentHash(ctx, pk, id, m), 'stable over two calls');
  assert.notEqual(snap.poolContentHash(ctx, pk, id, m), snap.poolContentHash(ctx, pk, 'cd'.repeat(8), m), 'the pool key id is covered');
  // Section 2 (D1): every part of the manifest the hash names is covered, one at a time (code round 4 W1). The
  // unchanged check (c3b, step 3b) reads this hash, so a part left out would call changed work unchanged.
  const h0 = snap.poolContentHash(ctx, pk, id, m);
  const variants = [
    ['files[0].chunks', ctx, pk, Object.assign({}, m, { files: [Object.assign({}, m.files[0], { chunks: ['d'.repeat(64)] })] })],
    ['redacted', ctx, pk, Object.assign({}, m, { redacted: [{ path: 'a/x.txt', kinds: [{ kind: 'github_token', count: 1 }] }] })],
    ['skipped', ctx, pk, Object.assign({}, m, { skipped: [{ path: 'a/y.txt', why: 'skipped' }] })],
    ['skippedNotListed', ctx, pk, Object.assign({}, m, { skippedNotListed: 1 })],
    ['the epoch', Object.assign({}, ctx, { epoch: '2' }), pk, m],
    // c3b (plan poolunch-10544 section 2a): the period is covered, so last week's hash never answers unchanged.
    ['the period', Object.assign({}, ctx, { period: '2027-W02' }), pk, m],
    ['the member key', ctx, Buffer.alloc(32, 8), m],
  ];
  for (const [label, c, k, mm] of variants) {
    assert.ok(!(mm === m && c === ctx && k === pk), `${label}: premise, the variant changes one input`);
    assert.notEqual(snap.poolContentHash(c, k, id, mm), h0, `${label} is covered`);
  }
});
const WEEKLY_VECTOR = '01217045f57a9ec227f81803f9f6de611b73a20656fe4ca2a674c3f0511e0574';   // contentHash at origin/main over the same inputs (computed from main's source)

test('c3a C9 key arms: a key under another member ends weekly; a key under the next period carries chargedPeriod top-level', async () => {
  const w = tree({ 'a/one.txt': text(20) });
  const k = keys();
  try {
    const fm = fakeManifest({ key: `o1/m2/1/${PERIOD}/m-other` });
    const r = await take(k, w, await newTable(), {}, { uploadManifest: fm.fn });
    assert.ok(fm.calls.length >= 1, `premise: reached the manifest phase (${r.pool.end}: ${r.pool.because})`);
    assert.equal(r.pool.end, 'weekly', `${r.pool.end}: ${r.pool.because}`);
    assert.match(r.pool.because, /not this snapshot's/);
    assert.equal(r.pool.newPeriod, undefined);
    assert.equal(r.pool.grantSpent, true);
    const next = snap.periodOf(T0 + WEEK);
    const fn = fakeManifest({ key: `o1/m1/1/${next}/m-next` });
    const rn = await take(k, w, await newTable(), {}, { uploadManifest: fn.fn });
    assert.ok(fn.calls.length >= 1, `premise: reached the manifest phase (${rn.pool.end}: ${rn.pool.because})`);
    assert.equal(rn.ok, false);
    assert.equal(rn.pool.end, 'newPeriod', `${rn.pool.end}: ${rn.pool.because}`);
    assert.equal(rn.pool.newPeriod, true);
    assert.equal(rn.pool.fallThrough, true);
    assert.equal(rn.pool.grantSpent, true, 'the next-period key end: the grant was spent');
    assert.equal(rn.chargedPeriod, next, 'chargedPeriod top-level (D5)');
    assert.equal(Object.hasOwn(rn.pool, 'chargedPeriod'), false);
    assert.equal(Object.hasOwn(rn, 'overAllowance'), false, 'overAllowance never top-level');
    // A next-period key under ANOTHER member is not this snapshot's: weekly, no chargedPeriod (code round 2 N4).
    const fo = fakeManifest({ key: `o1/m2/1/${next}/m-next` });
    const ro = await take(k, w, await newTable(), {}, { uploadManifest: fo.fn });
    assert.ok(fo.calls.length >= 1, `premise: reached the manifest phase (${ro.pool.end}: ${ro.pool.because})`);
    assert.equal(ro.pool.end, 'weekly', `${ro.pool.end}: ${ro.pool.because}`);
    assert.match(ro.pool.because, /not this snapshot's/);
    assert.equal(Object.hasOwn(ro, 'chargedPeriod'), false, 'no chargedPeriod for another member\'s key');
    assert.equal(Object.hasOwn(ro.pool, 'newPeriod'), false);
    // CONTROL: the default key (this member, this period) completes.
    const rc = await take(k, w, await newTable());
    reached(rc); assert.equal(rc.pool.end, 'complete', `${rc.pool.end}: ${rc.pool.because}`);
  } finally { w.done(); }
});

test('c3a C10 the re-gate before the grant: a pending demotion is re-gated at step 5; a no ends regate before any ask', async () => {
  const P = text(40, 'P');
  const w = tree({ 'a/1.txt': P, 'a/2.txt': P });
  const k = keys();
  try {
    const arm = async (no) => {
      const t = await newTable();
      await prime(k, w, t);
      t.setStat(Object.assign({}, t.statOf('a/2.txt'), { names: [crypto.createHash('sha256').update('other').digest('hex')] }));
      t.stats.delete('a/1.txt');
      const store = fakeStore(), fm = fakeManifest(), views = [];
      // Names both hooks (the re-gate exception): no ONLY on the step 5 call, go with the file's WC and WK elsewhere.
      const r = await take(k, w, t, {}, { batchBytes: 1, poolStoreBatch: store.fn, uploadManifest: fm.fn, poolRegate: (v) => {
        views.push({ phase: v.phase, demoted: v.demoted.map((d) => [d.path, d.kind]) });
        if (no && v.phase === 'walk' && v.demoted.some((d) => d.path === 'a/2.txt')) return { go: false };
        return { go: true, worstCase: { ...WC }, weeklyCost: { ...WK } };
      } });
      return { r, store, fm, views };
    };
    const { r, store, fm, views } = await arm(true);
    assert.deepEqual(views.map((v) => v.phase), ['pass', 'walk'], 'premise: the pass re-gate, then the walk re-gate');
    assert.deepEqual(views[1].demoted, [['a/2.txt', 'names']]);
    assert.equal(store.calls.length, 1, 'premise: the walk ran its one batch first');
    assert.equal(r.pool.end, 'regate', `${r.pool.end}: ${r.pool.because}`);
    assert.equal(r.pool.because, 'the pool re-gate did not say go');
    assert.equal(r.manifestAsks, 0);
    assert.equal(fm.calls.length, 0);
    const c = await arm(false);
    reached(c.r); assert.equal(c.r.pool.end, 'complete', `CONTROL: ${c.r.pool.because}`);
  } finally { w.done(); }
});

/* The seal marker (c3a C16, used by C11 too): a stub worker that writes a marker file, then runs the real seal worker. */
function sealMarker() {
  const dir = fs.mkdtempSync(path.join(SANDBOX, 'seal-'));
  const marker = path.join(dir, 'sealed'), file = path.join(dir, 'worker.js');
  fs.writeFileSync(file, `require('fs').writeFileSync(${JSON.stringify(marker)}, 'x');\nrequire(${JSON.stringify(path.join(__dirname, 'backupseal-worker.js'))});\n`);
  return { file, sealed: () => fs.existsSync(marker), reset: () => fs.rmSync(marker, { force: true }) };
}

test('c3a C11 manifest bytes: eight sealed sizes reserved before the first ask, one charged per ask, one more per replay', async () => {
  const w = tree({ 'a/one.txt': text(20), 'a/two.txt': text(30, 't') });
  const k = keys();
  try {
    const counting = () => { const c = { n: 0 }; c.fn = async () => { c.n += 1; return true; }; return c; };
    // The size: a complete run's one sealed manifest. Its charge.bytes is exactly one size, so the walk charged 0 bytes.
    const m0 = fakeManifest();
    const r0 = await take(k, w, await newTable(), {}, { uploadManifest: m0.fn });
    reached(r0); assert.equal(r0.pool.end, 'complete', `${r0.pool.end}: ${r0.pool.because}`);
    const size = m0.calls[0].bytes.length;
    assert.ok(size > 0);
    assert.equal(r0.pool.charge.bytes, size, 'one grant: the charge rose by exactly one sealed size (from 0)');
    // The edge: worstCase.bytes exactly 0 + 8 x size asks.
    const bm = counting(), me = fakeManifest();
    const re = await take(k, w, await newTable(), {}, Object.assign(budget({ objects: WC.objects, bytes: 8 * size }), { uploadManifest: me.fn, beforeManifest: bm.fn }));
    reached(re); assert.equal(re.pool.end, 'complete', `${re.pool.end}: ${re.pool.because}`);
    assert.equal(me.calls[0].bytes.length, size, 'premise: the same sealed size');
    assert.equal(bm.n, 1);
    // One byte less ends budget at step 8: nothing asked, no reservation written.
    const bl = counting(), ml = fakeManifest();
    const rl = await take(k, w, await newTable(), {}, Object.assign(budget({ objects: WC.objects, bytes: 8 * size - 1 }), { uploadManifest: ml.fn, beforeManifest: bl.fn }));
    assert.equal(rl.pool.end, 'budget', `${rl.pool.end}: ${rl.pool.because}`);
    assert.equal(rl.pool.because, snap.MANIFEST_BYTES_WHY);
    assert.equal(rl.manifestAsks, 0);
    assert.equal(ml.calls.length, 0);
    assert.equal(bl.n, 0, 'beforeManifest never called');
    // The roomLeft half: ample bytes, the last storeBatch's full figure too small for the run: budget at step 5.
    const seal = sealMarker(), br = counting(), mr = fakeManifest();
    const sr = fakeStore((i, items, run) => ({ remaining: { objects: 5, bytes: 2 ** 50 }, chargeAtRemaining: { ...run.charge } }));
    const rr = await take(k, w, await newTable(), {}, { uploadManifest: mr.fn, beforeManifest: br.fn, sealWorkerFile: seal.file, poolStoreBatch: sr.fn });
    // Premise (Reaching the phase): the walk finished, its one batch stored, so this end is step 5's and not a walk
    // poolFlush end with the same sentence.
    assert.equal(sr.calls.length, 1, `premise: the tree's one batch was stored (${rr.pool.end}: ${rr.pool.because})`);
    assert.equal(sr.calls[0].names.length, 2, 'premise: that batch held both files, so no walk flush was left to end it');
    assert.equal(rr.pool.end, 'budget', `${rr.pool.end}: ${rr.pool.because}`);
    assert.equal(rr.pool.because, snap.POOL_ROOM_WHY);
    assert.equal(rr.manifestAsks, 0);
    assert.equal(seal.sealed(), false, 'no seal spent');
    assert.equal(br.n, 0);
    // beforeManifest refusing ends weekly, falling through, nothing asked.
    const mb = fakeManifest();
    const rb = await take(k, w, await newTable(), {}, { uploadManifest: mb.fn, beforeManifest: async () => false });
    assert.equal(rb.pool.end, 'weekly', `${rb.pool.end}: ${rb.pool.because}`);
    assert.equal(rb.pool.fallThrough, true);
    assert.equal(rb.pool.because, 'this computer could not keep the backup state, so no manifest was asked for');
    assert.equal(rb.manifestAsks, 0);
    assert.equal(mb.calls.length, 0);
    // A replayed ask charges the size twice.
    const mp = fakeManifest({ replayed: true });
    const rp = await take(k, w, await newTable(), {}, { uploadManifest: mp.fn });
    reached(rp); assert.equal(rp.pool.end, 'complete', `${rp.pool.end}: ${rp.pool.because}`);
    assert.equal(rp.manifestAsks, 1);
    assert.equal(rp.pool.charge.bytes, 2 * size, 'an ask and its replay: two sealed sizes');
    // At the doubled reserve's edge, one replayed ask: the charge stays within the worst case (the invariant).
    const rpe = await take(k, w, await newTable(), {}, Object.assign(budget({ objects: WC.objects, bytes: 8 * size }), { uploadManifest: fakeManifest({ replayed: true }).fn }));
    reached(rpe); assert.equal(rpe.pool.end, 'complete', `${rpe.pool.end}: ${rpe.pool.because}`);
    assert.ok(rpe.pool.charge.bytes <= 8 * size);
    // Four asks, each replayed: exactly the reserve at the edge; one byte less asks nothing.
    const r4 = await take(k, w, await newTable(), {}, Object.assign(budget({ objects: WC.objects, bytes: 8 * size }), { uploadManifest: fakeManifest({ asks: 4, replayed: true }).fn }));
    reached(r4); assert.equal(r4.pool.end, 'complete', `${r4.pool.end}: ${r4.pool.because}`);
    assert.equal(r4.manifestAsks, 4);
    assert.equal(r4.pool.charge.bytes, 8 * size);
    const r4l = await take(k, w, await newTable(), {}, Object.assign(budget({ objects: WC.objects, bytes: 8 * size - 1 }), { uploadManifest: fakeManifest({ asks: 4, replayed: true }).fn }));
    assert.equal(r4l.pool.end, 'budget', `${r4l.pool.end}: ${r4l.pool.because}`);
    assert.equal(r4l.pool.because, snap.MANIFEST_BYTES_WHY);
    assert.equal(r4l.manifestAsks, 0);
    assert.ok(r4l.pool.charge.bytes <= 8 * size - 1, 'the charge never passes the worst case');
  } finally { w.done(); }
});

test('c3a C16 the guards: too many pool names and no bucket end weekly before the seal', async () => {
  const w = tree({ 'a/1.txt': text(20, '1'), 'a/2.txt': text(20, '2'), 'a/3.txt': text(20, '3') });
  const k = keys();
  try {
    const seal = sealMarker();
    const arm = async (input, deps) => {
      seal.reset();
      const fm = fakeManifest();
      let before = 0;
      const r = await take(k, w, await newTable(), input, Object.assign({ uploadManifest: fm.fn, sealWorkerFile: seal.file, beforeManifest: async () => { before += 1; return true; } }, deps));
      return { r, asks: fm.calls.length, before, sealed: seal.sealed() };
    };
    const a = await arm({}, { maxPoolPerManifest: 2 });
    assert.equal(a.r.pool.end, 'weekly', `${a.r.pool.end}: ${a.r.pool.because}`);
    assert.equal(a.r.pool.because, snap.TOO_MANY_POOL_WHY);
    assert.equal(a.sealed, false, 'no seal');
    assert.equal(a.asks + a.before, 0);
    const t0 = await newTable();
    const b = await arm({ pool: { table: t0, bucket: null, deadlineMs: Date.now() + 10 * 60 * 1000 } });
    assert.equal(b.r.pool.end, 'weekly', `${b.r.pool.end}: ${b.r.pool.because}`);
    assert.equal(b.r.pool.because, snap.NO_BUCKET_WHY);
    assert.equal(b.sealed, false, 'no seal');
    assert.equal(b.asks + b.before, 0);
    // CONTROL: the seam at 3 (three distinct names) reaches the seal and completes.
    const c = await arm({}, { maxPoolPerManifest: 3 });
    assert.ok(c.asks >= 1, `premise: reached the manifest phase (${c.r.pool.end}: ${c.r.pool.because})`);
    assert.equal(c.r.pool.end, 'complete', `${c.r.pool.end}: ${c.r.pool.because}`);
    assert.equal(c.sealed, true, 'CONTROL: the seal ran (the marker is written)');
    assert.equal(Object.hasOwn(c.r, 'sealedInProcess'), false, 'sealed in the worker: no sealedInProcess');
    // D9: a seal worker that cannot start seals in process, and the ok pool answer says so (code round 2 N7).
    const fm = fakeManifest();
    const ri = await take(k, w, await newTable(), {}, { uploadManifest: fm.fn, sealWorkerFile: path.join(os.tmpdir(), 'no-such-backupseal-worker-10544.js') });
    assert.ok(fm.calls.length >= 1, `premise: reached the manifest phase (${ri.pool.end}: ${ri.pool.because})`);
    assert.equal(ri.pool.end, 'complete', `${ri.pool.end}: ${ri.pool.because}`);
    assert.equal(ri.sealedInProcess, 'worker-ended');
  } finally { w.done(); }
});

/* ---- kosmos#10544 c3b (plan .claude/plans/poolunch-10544.md "Checks to write"): the pool run's unchanged answer, step
   3b. Each arm follows "Reaching the check": its subject's end first, the walk over the whole tree, and a lastSealed
   from a priming run that completed. ---- */
const HEX64 = /^[0-9a-f]{64}$/;
const completed = (r, label = 'premise') => {
  reached(r); assert.equal(r.pool.end, 'complete', `${label}: ${r.pool.end}: ${r.pool.because}`);
  assert.match(r.sealedHash, HEX64, `${label}: a pool hash`);
};
/* The unchanged end, then the whole-tree premise (the dropped form when `dropped`). */
function unchangedOver(r, n, dropped = false, label = '') {
  assert.equal(r.pool.end, 'unchanged', `${label}${r.pool.end}: ${r.pool.because} / ${r.because}`);
  assert.equal(r.files, n, `${label}premise: the walk covered the whole tree`);
  if (dropped) {
    assert.equal(r.statEntriesDropped, true, `${label}premise: the entries were dropped`);
    assert.equal(Object.hasOwn(r, 'statEntries'), false, `${label}premise: no statEntries key`);
  } else assert.equal(r.statEntries.length, n, `${label}premise: one entry per file`);
}
const U_FILES = { 'a/1.txt': text(20, 'u1'), 'a/2.txt': text(25, 'u2'), 'a/3.txt': text(30, 'u3') };
/* A table primed with r1's stat entries, one file's left out when `leaveOut` names it (so the write is observable). */
async function primedWith(r1, leaveOut) {
  const t = await newTable();
  for (const e of r1.statEntries) if (e.path !== leaveOut) t.setStat(e);
  if (leaveOut) assert.equal(t.statOf(leaveOut), null, 'premise: the left-out entry is absent');
  return t;
}

test('c3b U1 two pool runs over one tree: the second answers unchanged, asks and seals nothing, writes its stat cache', async () => {
  const w = tree(U_FILES);
  const k = keys();
  try {
    const r1 = await take(k, w, await newTable());
    completed(r1);
    const run2 = async (lastSealed) => {
      const t2 = await primedWith(r1, 'a/3.txt');
      const pend = [];
      const realPending = t2.setPending.bind(t2);
      t2.setPending = (x) => { pend.push(x); return realPending(x); };
      const fm = fakeManifest(), fl = fakeList(), seal = sealMarker(), phases = [], views = [];
      let before = 0;
      const r = await take(k, w, t2, { lastSealed }, { uploadManifest: fm.fn, poolSendList: fl.fn, sealWorkerFile: seal.file,
        beforeManifest: async () => { before += 1; return true; },
        poolGate: (v) => { views.push(v); return GO(); },
        poolRegate: (v) => { phases.push(v.phase); return { go: true, worstCase: { ...WC }, weeklyCost: { ...WK } }; } });
      return { r, t2, pend, fm, fl, seal, before, phases, views };
    };
    const u = await run2(r1.sealedHash);
    const r = u.r;
    unchangedOver(r, 3);
    assert.equal(r.ok, true);
    assert.equal(r.unchanged, true);
    assert.equal(r.sealedHash, r1.sealedHash);
    assert.equal(r.manifestAsks, 0);
    assert.equal(Object.hasOwn(r, 'askedAt'), false);
    assert.equal(u.fm.calls.length, 0, 'no manifest grant asked');
    assert.equal(u.fl.calls.length, 0, 'no pool list sent');
    assert.equal(u.before, 0, 'no manifest request reservation');
    assert.equal(u.seal.sealed(), false, 'no seal');
    assert.equal(u.pend.length, 0, 'setPending never called');
    assert.equal(u.phases.includes('walk'), false, 'premise: no walk re-gate (nothing pending at step 5)');
    assert.deepEqual(u.views[0].extendNames, [], 'premise: the primed table proves no name, so nothing is charged');
    assert.deepEqual(r.pool, { end: 'unchanged', fallThrough: false, reason: null, poolCount: r1.pool.poolCount, statsWritten: true,
      because: undefined, bucketPrefix: PFX, charge: { objects: 0, bytes: 0 }, demoted: 0 });
    assert.deepEqual(Object.keys(r), ['ok', 'unchanged', 'sealedHash', 'files', 'skipped', 'skippedList', 'uploaded', 'reused', 'added', 'bucket', 'manifestAsks', 'statEntries', 'pool']);
    assert.equal(Object.hasOwn(r, 'because'), false);
    assert.equal(r.uploaded, 0);
    assert.equal(r.reused, 0);
    assert.equal(r.added.size, 0);
    // The table: the left-out entry written, every other entry equal to this run's, nothing pending, no manifest names.
    const left = r.statEntries.find((e) => e.path === 'a/3.txt');
    assert.ok(left, 'premise: the run entered the left-out file');
    assert.deepEqual(u.t2.statOf('a/3.txt'), left, 'the left-out entry is written');
    for (const e of r.statEntries) assert.deepEqual(u.t2.statOf(e.path), e, `${e.path}: equal to this run's entry`);
    assert.equal(u.t2.pending, null);
    assert.equal(u.t2.manifestNames.size, 0);
    // CONTROL: the same run 2 given a hash that matches nothing seals, and its spy records the three setPending calls.
    const c = await run2('f'.repeat(64));
    completed(c.r, 'CONTROL');
    assert.equal(c.seal.sealed(), true, 'CONTROL: the seal ran');
    assert.equal(c.pend.length, 3, 'CONTROL: the record, null at step 12, null in the finally');
    assert.ok(c.pend[0] && typeof c.pend[0] === 'object' && typeof c.pend[0].manifestKey === 'string', 'CONTROL: the record first');
    assert.equal(c.pend[1], null);
    assert.equal(c.pend[2], null);
  } finally { w.done(); }
});

test('c3b U2 the stat cache on unchanged: dropped entries write none, the drop rule runs, a throw answers statsWritten false', async () => {
  const w = tree(U_FILES);
  const k = keys();
  try {
    const r1 = await take(k, w, await newTable());
    completed(r1);
    // (a) The entries dropped: the second file's entry throws, after the first was entered.
    const ta = await primedWith(r1, 'a/3.txt');
    let setStats = 0;
    const realSet = ta.setStat.bind(ta);
    ta.setStat = (e) => { setStats += 1; return realSet(e); };
    const hooked = [];
    const ra = await take(k, w, ta, { lastSealed: r1.sealedHash }, { entryHook: (f) => { hooked.push(f.path); if (f.path === 'a/2.txt') throw new Error('x'); } });
    unchangedOver(ra, 3, true, '(a) ');
    assert.deepEqual(hooked, ['a/1.txt', 'a/2.txt'], '(a) premise: the first file was entered before the second threw');
    assert.equal(setStats, 0, '(a) no stat written from a run whose entries were dropped');
    assert.equal(ra.pool.statsWritten, true);
    // (b) Entries dropped as in (a): a listed file whose entry differs from the listing in size is dropped, an equal one kept.
    const tb = await primedWith(r1);
    const e3 = tb.statOf('a/3.txt'), e1 = tb.statOf('a/1.txt');
    tb.setStat(Object.assign({}, e3, { size: e3.size + 1 }));
    assert.equal(tb.statOf('a/3.txt').size, e3.size + 1, '(b) premise: the table holds the changed size');
    const rb = await take(k, w, tb, { lastSealed: r1.sealedHash }, { entryHook: (f) => { if (f.path === 'a/2.txt') throw new Error('x'); } });
    unchangedOver(rb, 3, true, '(b) ');
    assert.equal(tb.statOf('a/3.txt'), null, '(b) the changed entry was dropped');
    assert.deepEqual(tb.statOf('a/1.txt'), e1, '(b) the equal entry was kept');
    // (c) A setStat that throws: still ok and unchanged, statsWritten false.
    const tc = await primedWith(r1, 'a/3.txt');
    tc.setStat = () => { throw new Error('setStat'); };
    const rc = await take(k, w, tc, { lastSealed: r1.sealedHash });
    unchangedOver(rc, 3, false, '(c) ');
    assert.equal(rc.ok, true);
    assert.equal(rc.unchanged, true);
    assert.equal(rc.pool.statsWritten, false);
  } finally { w.done(); }
});

test('c3b U3 a demoted name seals: by the walk\'s storeBatch and by the pass, the hash matching', async () => {
  const w = tree(U_FILES);
  const k = keys();
  const N = poolNamesOf(k, U_FILES['a/2.txt'])[0];
  try {
    const r1 = await take(k, w, await newTable());
    completed(r1);
    assert.ok(Object.keys(storedOf(r1)).includes(N), 'premise: N is one of the tree\'s names');
    // (a) storeBatch answers N demoted.
    const ta = await primedWith(r1, 'a/3.txt');
    const ra = await take(k, w, ta, { lastSealed: r1.sealedHash }, { poolStoreBatch: fakeStore(() => ({ demoted: [N] })).fn });
    completed(ra, '(a)');
    assert.equal(ra.sealedHash, r1.sealedHash, '(a) the hash matched: only the demotion decided');
    assert.equal(ra.pool.demoted, 1);
    // (b) The pass answers N demoted: the table predicts N and proves it short, so the pass asks it.
    const tb = await primedWith(r1);
    await proveName(tb, N, FLOOR() - 1);
    let asked = null;
    const pass = fakePass((names) => { asked = names.slice(); return { extended: names.filter((x) => x !== N), demoted: [N] }; });
    const rb = await take(k, w, tb, { lastSealed: r1.sealedHash }, { poolExtendPass: pass.fn });
    assert.deepEqual(asked, [N], '(b) premise: the pass asked N');
    completed(rb, '(b)');
    assert.equal(rb.sealedHash, r1.sealedHash, '(b) the hash matched: only the demotion decided');
    assert.equal(rb.pool.demoted, 1);
  } finally { w.done(); }
});

test('c3b U4 the hash separates the two kinds: a weekly hash never answers a pool run unchanged, nor a pool hash a weekly run', async () => {
  const w = tree({ 'a/one.txt': text(20), 'a/two.bin': binary(600 * 1024, 'two'), 'a/empty.txt': Buffer.alloc(0) });
  const k = keys();
  try {
    const wk = (input) => {
      const um = { n: 0 };
      const p = weekly(k, w, input, { uploadChunks: async (d, batch) => ({ ok: true, keys: new Map(batch.map((b, i) => [b.name, `o1/acct1/1/${PERIOD}/k${i}${crypto.randomBytes(3).toString('hex')}`])), lockedUntil: new Map(batch.map((b) => [b.name, FLOOR()])), bucket: 'bucket/' }),
        uploadManifest: async () => { um.n += 1; return { ok: true, key: `o1/acct1/1/${PERIOD}/m${um.n}`, lockedUntilMs: FLOOR() }; } });
      return p.then((r) => ({ r, um: um.n }));
    };
    // (a) The weekly run's hash given to a pool run: it seals, with another hash.
    const w1 = await wk({});
    assert.equal(w1.r.ok, true, w1.r.because);
    assert.match(w1.r.sealedHash, HEX64, '(a) premise: a weekly hash');
    const pa = await take(k, w, await newTable(), { lastSealed: w1.r.sealedHash });
    completed(pa, '(a)');
    assert.notEqual(pa.sealedHash, w1.r.sealedHash);
    // (b) The pool run's hash given to a weekly run: it stores a manifest.
    const wb = await wk({ lastSealed: pa.sealedHash });
    assert.equal(wb.r.ok, true, wb.r.because);
    assert.equal(wb.um, 1, '(b) the weekly manifest was uploaded');
    assert.equal(Object.hasOwn(wb.r, 'unchanged'), false);
    // CONTROL for (b): its own hash answers the weekly run unchanged, the stub not called.
    const wc = await wk({ lastSealed: w1.r.sealedHash });
    assert.equal(wc.r.unchanged, true, `CONTROL: ${wc.r.because}`);
    assert.equal(wc.um, 0);
    // (c) The pool unchanged answer's keys: the weekly unchanged answer's, plus pool.
    const tc = await primedWith(pa);
    const pc = await take(k, w, tc, { lastSealed: pa.sealedHash });
    unchangedOver(pc, pa.files, false, '(c) ');
    assert.deepEqual(Object.keys(pc), [...Object.keys(wc.r), 'pool']);
  } finally { w.done(); }
});

test('c3b U5 the check sits after steps 2 and 3 and before steps 4 and 5', async () => {
  const P = text(40, 'P');
  const w = tree({ 'a/1.txt': P, 'a/2.txt': P });
  const w3 = tree({ 'a/1.txt': text(20, '1'), 'a/2.txt': text(20, '2'), 'a/3.txt': text(20, '3') });
  const k = keys();
  try {
    // (a) c3a C10's setup, copied: a names demotion pending at step 5, whose walk re-gate says no.
    const arm = async (no, lastSealed) => {
      const t = await newTable();
      await prime(k, w, t);
      t.setStat(Object.assign({}, t.statOf('a/2.txt'), { names: [crypto.createHash('sha256').update('other').digest('hex')] }));
      t.stats.delete('a/1.txt');
      const store = fakeStore(), fm = fakeManifest(), views = [];
      const r = await take(k, w, t, lastSealed === undefined ? {} : { lastSealed }, { batchBytes: 1, poolStoreBatch: store.fn, uploadManifest: fm.fn, poolRegate: (v) => {
        views.push({ phase: v.phase, demoted: v.demoted.map((d) => [d.path, d.kind]) });
        if (no && v.phase === 'walk' && v.demoted.some((d) => d.path === 'a/2.txt')) return { go: false };
        return { go: true, worstCase: { ...WC }, weeklyCost: { ...WK } };
      } });
      return { r, store, fm, views };
    };
    const ctl = await arm(true);
    assert.deepEqual(ctl.views.map((v) => v.phase), ['pass', 'walk'], '(a) CONTROL premise: the pass re-gate, then the walk re-gate');
    assert.deepEqual(ctl.views[1].demoted, [['a/2.txt', 'names']]);
    assert.equal(ctl.store.calls.length, 1);
    assert.equal(ctl.r.pool.end, 'regate', `(a) CONTROL: ${ctl.r.pool.end}: ${ctl.r.pool.because}`);
    assert.equal(ctl.r.pool.because, 'the pool re-gate did not say go');
    const go = await arm(false);
    completed(go.r, '(a) the lastSealed source');
    const a = await arm(true, go.r.sealedHash);
    unchangedOver(a.r, 2, false, '(a) ');
    // Code round 1 W1: two files, one content, so one name; the unchanged answer counts names, not files.
    assert.equal(go.r.pool.poolCount, 1, '(a) premise: the two files are one pool name');
    assert.equal(a.r.pool.poolCount, 1, '(a) poolCount counts the distinct names (two files, one name)');
    assert.deepEqual(a.views.map((v) => v.phase), ['pass'], '(a) no walk re-gate');
    assert.equal(a.store.calls.length, 1, '(a) the walk ran its batch');
    assert.equal(a.r.manifestAsks, 0);
    // The three-file tree's lastSealed.
    const r0 = await take(k, w3, await newTable());
    completed(r0);
    // (b) c3a C11's roomLeft arm: a storeBatch figure too small ends budget at step 5, unless the answer is unchanged.
    const small = () => fakeStore((i, items, run) => ({ remaining: { objects: 5, bytes: 2 ** 50 }, chargeAtRemaining: { ...run.charge } })).fn;
    const rb = await take(k, w3, await newTable(), { lastSealed: r0.sealedHash }, { poolStoreBatch: small() });
    unchangedOver(rb, 3, false, '(b) ');
    const rbc = await take(k, w3, await newTable(), {}, { poolStoreBatch: small() });
    assert.equal(rbc.pool.end, 'budget', `(b) CONTROL: ${rbc.pool.end}: ${rbc.pool.because}`);
    assert.equal(rbc.pool.because, snap.POOL_ROOM_WHY);
    // (c) No bucket given or named: unchanged with a null prefix; without the lastSealed, weekly at step 4.
    const noBucket = async () => ({ table: await newTable(), bucket: null, deadlineMs: Date.now() + 10 * 60 * 1000 });
    const rc = await take(k, w3, null, { pool: await noBucket(), lastSealed: r0.sealedHash });
    unchangedOver(rc, 3, false, '(c) ');
    assert.equal(rc.pool.bucketPrefix, null);
    const rcc = await take(k, w3, null, { pool: await noBucket() });
    assert.equal(rcc.pool.end, 'weekly', `(c) CONTROL: ${rcc.pool.end}: ${rcc.pool.because}`);
    assert.equal(rcc.pool.because, snap.NO_BUCKET_WHY);
    // (d) Three names over a limit of two: weekly at step 3, whatever the lastSealed (round 6 N4); at three, unchanged.
    const rd = await take(k, w3, await newTable(), { lastSealed: r0.sealedHash }, { maxPoolPerManifest: 2 });
    assert.equal(r0.pool.poolCount, 3, '(d) premise: three distinct names');
    assert.equal(rd.pool.end, 'weekly', `(d) ${rd.pool.end}: ${rd.pool.because}`);
    assert.equal(rd.pool.because, snap.TOO_MANY_POOL_WHY);
    const rdc = await take(k, w3, await newTable(), { lastSealed: r0.sealedHash }, { maxPoolPerManifest: 3 });
    unchangedOver(rdc, 3, false, '(d) CONTROL ');
  } finally { w.done(); w3.done(); }
});

test('c3b U9 unlisted skips (code round 1 W2, W3): the sealed manifest and the hash carry them, unchanged counts them, one more seals', async () => {
  // The C-pre (d) fixture: deps.fs lists n names in a/ that cannot be read, so past MAX_SKIPPED the walk only counts them.
  // The names are zero-padded, so the n + 1st sorts last and the listed skips stay the same.
  const MAX_SKIPPED = 100000;   // backupsnapshot.js's MAX_SKIPPED, which it does not export
  const w = tree({ 'a/one.txt': text(20, 'g1') });
  const k = keys();
  const dir = path.join(w.root, 'a');
  const ghostFs = (n) => Object.assign({}, fs, {
    readdirSync: (p, o) => (p === dir ? fs.readdirSync(p, o).concat(Array.from({ length: n }, (_, i) => `ghost-${String(i).padStart(6, '0')}`)) : fs.readdirSync(p, o)),
    lstatSync: (p, o) => { if (path.dirname(p) === dir && path.basename(p).startsWith('ghost-')) throw Object.assign(new Error('gone'), { code: 'ENOENT' }); return fs.lstatSync(p, o); } });
  const { isDeepStrictEqual } = require('node:util');   // a failure here must not print 100,000 skips
  const opened = (fm) => bf.openManifest(k.member.sk, crypto.createPublicKey(k.dev.privateKey), k.ctx, fm.calls[fm.calls.length - 1].bytes);
  try {
    const fm1 = fakeManifest();
    const r1 = await take(k, w, await newTable(), {}, { fs: ghostFs(MAX_SKIPPED + 1), uploadManifest: fm1.fn });
    completed(r1);
    assert.equal(r1.skipped, MAX_SKIPPED + 1, 'premise: every skip counted, one past MAX_SKIPPED');
    assert.ok(r1.skippedList.length > 0 && r1.skippedList.length < r1.skipped, 'premise: the answer lists some skips, not all');
    // W3: the sealed manifest says one unlisted skip, and its hash is the answer's (so the hash took the same count).
    const om = opened(fm1);
    assert.ok(om, 'premise: the sealed manifest opens');
    assert.equal(om.skipped.length, MAX_SKIPPED, 'premise: the manifest lists MAX_SKIPPED skips');
    assert.equal(om.skippedNotListed, 1, 'the sealed manifest counts the unlisted skip');
    // The seal writes keys sorted; the hash was taken over the walk's own field order (C2's rebuild).
    const inOrder = Object.assign({}, om, { files: om.files.map((f) => ({ path: f.path, size: f.size, sha256: f.sha256, chunks: f.chunks })),
      skipped: om.skipped.map((x) => ({ path: x.path, why: x.why })) });
    assert.equal(snap.poolContentHash(k.ctx, k.member.pk, om.namingKeyId, inOrder), r1.sealedHash, 'the hash is over the manifest\'s own fields, skippedNotListed included');
    // W2: the unchanged answer counts every skip, unlisted ones included, and lists the same skips.
    const r2 = await take(k, w, await primedWith(r1), { lastSealed: r1.sealedHash }, { fs: ghostFs(MAX_SKIPPED + 1) });
    unchangedOver(r2, 1);
    assert.equal(r2.skipped, r1.skipped, 'unchanged: skipped counts the unlisted skip');
    assert.ok(isDeepStrictEqual(r2.skippedList, r1.skippedList), 'unchanged: the same skips listed');
    assert.equal(r2.files, r1.files);
    // W3: a run whose only change is one more unlisted skip is not unchanged: it seals, with another hash.
    const fm3 = fakeManifest();
    const r3 = await take(k, w, await primedWith(r1), { lastSealed: r1.sealedHash }, { fs: ghostFs(MAX_SKIPPED + 2), uploadManifest: fm3.fn });
    completed(r3, 'one more unlisted skip');
    assert.notEqual(r3.sealedHash, r1.sealedHash, 'the unlisted count is in the hash');
    const om3 = opened(fm3);
    assert.ok(isDeepStrictEqual(om3.skipped, om.skipped), 'premise: the listed skips are the same');
    assert.equal(om3.skippedNotListed, 2);
  } finally { w.done(); }
});
