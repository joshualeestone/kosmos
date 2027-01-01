'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
// kosmos#10544 poolup slice c2b: the walk builds each listed file's stat entry (plan poolwire-10544 section 3, and its
// "Checks to write": entries, the exact path set, statEntries on every answer).
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const bf = require('./backupformat');
const { hpkeKeyPair } = require('./hpke');
const sm = require('./secretmask');
const snap = require('./backupsnapshot');
const pp = require('./backuppoolpredict');

const NOW = Date.parse('2026-10-08T12:00:00Z');
const PERIOD = '2026-W41';
const LOCK = Date.parse('2026-11-11T00:15:00Z');
const AHEAD = () => Date.now() + 10_000;   // a statClock past every stamp this test writes, so nothing is racy
sm.setKnownSecrets(['a-known-secret-for-this-test-7Qx2']);   // with no set loaded the tag is null and no entry is written

function keys() {
  const member = hpkeKeyPair(), nk = crypto.randomBytes(32), dev = crypto.generateKeyPairSync('ed25519');
  return { member, nk, nkId: require('./backupkeys').namingKeyId(nk), dev, poolKey: crypto.randomBytes(32),
    ctx: { org: 'o1', member: 'm1', epoch: '1', period: PERIOD, snapshot: 's-' + crypto.randomBytes(4).toString('hex') } };
}
function store({ throwOnUpload } = {}) {
  const objects = new Map(), manifests = [];
  let n = 0;
  return {
    objects, manifests,
    uploadChunks: async (deps, batch) => {
      if (throwOnUpload) throw new Error('an uploader that throws');
      const keys_ = new Map(), lockedUntil = new Map();
      for (const { name, object } of batch) { const key = `o1/acct1/1/${PERIOD}/k${++n}`; objects.set(key, Buffer.from(object)); keys_.set(name, key); lockedUntil.set(name, LOCK); }
      return { ok: true, keys: keys_, lockedUntil, bucket: 'bucket/' };
    },
    uploadManifest: async (deps, bytes) => { manifests.push(bytes); return { ok: true, key: `o1/acct1/1/${PERIOD}/m${manifests.length}`, lockedUntilMs: LOCK }; },
  };
}
function tree(files) {
  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'kbstat-')));
  const root = path.join(base, 'kosmos');
  for (const [rel, b] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), b); }
  return { base, root, done: () => fs.rmSync(base, { recursive: true, force: true }) };
}
const take = (k, input, st, deps = {}) => snap.takeSnapshot(Object.assign({ memberPk: k.member.pk, namingKey: k.nk, namingKeyId: k.nkId, deviceKey: k.dev.privateKey, ctx: k.ctx, poolNamingKey: k.poolKey }, input),
  Object.assign({ now: () => NOW, uploadChunks: st.uploadChunks, uploadManifest: st.uploadManifest, statClock: AHEAD }, deps));
const byPath = (r) => new Map((r.statEntries || []).map((e) => [e.path, e]));
const GZ = Buffer.concat([Buffer.from('1f8b0800000000000003', 'hex'), crypto.randomBytes(64)]);
const BIG_TEXT = 16 * 1024 * 1024;   // maxText for the runs with a file of several 1 MiB pieces
const text = (n) => Buffer.from(Array.from({ length: n }, (_, i) => `line ${i} of a text file, ${i % 97} words\n`).join(''));

test('stored files: the exact path set has entries; names are the pool names in order; sealedBytes sums real seals', async () => {
  const big = text(120000);   // about 5 MB: several pieces (CDC avg 1 MiB)
  // a repeated run of bytes: pieces may repeat. big and its first half (about 6.5 MB), under secretmask's MASK_TEXT_MAX
  // (kosmos#12112): big twice (8.6 MB) is now refused as too long to check.
  const rep = Buffer.concat([big, big.subarray(0, big.length >> 1)]);
  const w = tree({ 'a/notes.md': Buffer.from('plain notes\n'), 'a/big.txt': big, 'a/rep.txt': rep, 'b/tiny.txt': Buffer.from('x') });
  const k = keys();
  try {
    const r = await take(k, { root: w.root }, store(), { maxText: BIG_TEXT });
    assert.equal(r.ok, true, r.because);
    const m = byPath(r);
    assert.deepEqual([...m.keys()].sort(), ['a/big.txt', 'a/notes.md', 'a/rep.txt', 'b/tiny.txt']);
    for (const [p, e] of m) {
      const data = fs.readFileSync(path.join(w.root, p));
      const pieces = [...bf.chunkBuffer(data)];
      assert.deepEqual(e.names, pieces.map((x) => bf.chunkName(k.poolKey, x)), p);
      assert.equal(e.chunks, pieces.length);
      assert.equal(e.sealedBytes, pieces.reduce((n, x) => n + bf.sealNamedChunk(k.member.pk, k.nk, x).object.length, 0), p);
      const st = fs.lstatSync(path.join(w.root, p), { bigint: true });
      assert.equal(e.size, Number(st.size));
      assert.equal(e.mtimeNs, String(st.mtimeNs));
      assert.equal(e.ctimeNs, String(st.ctimeNs));
      assert.equal(e.ino, String(st.ino));
      assert.match(e.scanKey, /^[0-9a-f]{64}$/);
    }
    assert.ok(m.get('a/big.txt').chunks > 1, 'CONTROL: the big file has several pieces');
  } finally { w.done(); }
});

test('a seal around the frame floor and across a Padme step matches sealedSizeOf', () => {
  const k = keys();
  for (const n of [1, 4095, 4096, 4097, 5000, 65537, 70000]) {
    const b = crypto.randomBytes(n);
    assert.equal(bf.sealNamedChunk(k.member.pk, k.nk, b).object.length, bf.sealedSizeOf(n), String(n));
  }
});

test('the entries round-trip: a table holding them predicts every unchanged file', async () => {
  const w = tree({ 'a/one.txt': text(500), 'a/two.txt': Buffer.from('two\n') });
  const k = keys();
  try {
    const r = await take(k, { root: w.root }, store());
    const listed = await snap.listRoots([{ name: '', path: w.root }], fs);
    const table = { statOf: (p) => byPath(r).get(p) || null, peek: () => null };
    const tag = sm.knownSecretsTag(k.poolKey), rulesHash = require('./sourcehash').scanRulesHash();
    const got = await pp.predictFiles(listed.files, table, { tag, rulesHash, maxText: 4 * 1024 * 1024, nowMs: NOW, floorMs: NOW + 1 });   // maxText: the walk default MAX_TEXT
    assert.equal(got.ok, true);
    assert.deepEqual(got.files.map((x) => [x.path, x.predicted]), [['a/one.txt', true], ['a/two.txt', true]]);
  } finally { w.done(); }
});

test('deterministic skips write SKIPPED; every other skip writes none', async () => {
  const w = tree({
    'a/z.bin': GZ,                                           // scanFile's compressed verdict
    'a/huge.txt': text(400),                                 // text over maxText, not a lineBlocks file
    'a/k.json': Buffer.from('[1, 2]'),                      // keepKeys: parses, not an object
    'a/bad.json': Buffer.from('{ not json'),                // keepKeys: a SyntaxError
    'a/ok.json': Buffer.from('{"keep": 1, "drop": 2}'),      // CONTROL: kept and stored
    'a/odd.txt': Buffer.from('odd content\n'),               // the scanner's catch-all (through the seam)
    'a/twice.txt': Buffer.from('ab\n'),                      // a copy over twice its size (through the seam)
  });
  const k = keys();
  const scanFile = (p, buf) => {
    if (p === 'a/odd.txt') return { action: 'skip', why: 'could not be checked' };
    if (p === 'a/twice.txt') return { action: 'store', data: Buffer.alloc(buf.length * 2 + 2, 0x61) };
    return require('./backupscan').scanFile(p, buf);
  };
  const keep = ['k.json', 'bad.json', 'ok.json'].reduce((o, n) => Object.assign(o, { [n]: ['keep'] }), {});
  try {
    const r = await take(k, { roots: [{ name: 'a', path: path.join(w.root, 'a'), keepKeys: keep }] }, store(), { scanFile, maxText: 4096 });
    assert.equal(r.ok, true, r.because);
    const m = byPath(r);
    for (const p of ['a/z.bin', 'a/huge.txt', 'a/k.json', 'a/bad.json', 'a/twice.txt']) assert.equal(m.get(p) && m.get(p).skipped, true, p);
    assert.equal(m.has('a/odd.txt'), false, 'the catch-all writes no entry');
    assert.equal(m.get('a/ok.json').skipped, undefined, 'CONTROL: the kept file is a stored entry');
    assert.ok(m.get('a/ok.json').chunks >= 1);
    const skippedPaths = r.skippedList.map((s) => s.path).sort();
    assert.deepEqual(skippedPaths, ['a/bad.json', 'a/huge.txt', 'a/k.json', 'a/odd.txt', 'a/twice.txt', 'a/z.bin'], 'the skip records themselves are unchanged');
  } finally { w.done(); }
});

test('lineBlocks: a line too long writes SKIPPED; a log with no whole line writes SKIPPED', async () => {
  const w = tree({ 'log/long.jsonl': Buffer.from('{"a":"' + 'x'.repeat(9000) + '"}\n'), 'log/part.jsonl': Buffer.from('{"a":1'), 'log/ok.jsonl': Buffer.from('{"a":2}\n') });
  const k = keys();
  try {
    const r = await take(k, { roots: [{ name: 'log', path: path.join(w.root, 'log'), lineBlocks: ['long.jsonl', 'part.jsonl'] }] }, store(), { maxText: 4096 });
    assert.equal(r.ok, true, r.because);
    const m = byPath(r);
    assert.equal(m.get('log/long.jsonl').skipped, true);
    assert.equal(m.get('log/part.jsonl').skipped, true);
    assert.equal(m.get('log/ok.jsonl').chunks, 1, 'CONTROL: a whole-line log is stored');
  } finally { w.done(); }
});

test('no known-secrets set loaded gives a null tag, and a null tag gives a null scan key', async () => {
  const { execFileSync } = require('child_process');
  const out = execFileSync(process.execPath, ['-e', `
    const sm = require(${JSON.stringify(require.resolve('./secretmask'))});
    console.log(JSON.stringify(sm.knownSecretsTag(Buffer.alloc(32, 1))));`], { encoding: 'utf8' });
  assert.equal(JSON.parse(out.trim()), null, 'a fresh process with no set answers a null tag');
  assert.equal(pp.scanKeyOf({ path: 'a' }, { tag: null, rulesHash: 'b'.repeat(64), maxText: 1 }), null);
});

test('racy: a statClock at the files\' own stamps writes none; one 10 s ahead writes all (the control)', async () => {
  const w = tree({ 'a/one.txt': Buffer.from('one\n'), 'a/two.txt': Buffer.from('two\n') });
  const k = keys();
  try {
    const stampMs = Number(fs.lstatSync(path.join(w.root, 'a/one.txt'), { bigint: true }).mtimeNs / 1000000n);
    const racy = await take(k, { root: w.root }, store(), { statClock: () => stampMs });
    assert.deepEqual(racy.statEntries, []);
    const ok = await take(k, { root: w.root }, store());
    assert.equal(ok.statEntries.length, 2);
    const fractional = await take(k, { root: w.root }, store(), { statClock: () => Date.now() + 10_000.5 });
    assert.equal(fractional.statEntries.length, 2, 'a fractional clock still writes');
  } finally { w.done(); }
});

test('a statClock giving NaN for one file writes no entry for it; the others remain and nothing is dropped', async () => {
  const w = tree({ 'a/1.txt': Buffer.from('1\n'), 'a/2.txt': Buffer.from('2\n'), 'a/3.txt': Buffer.from('3\n') });
  const k = keys();
  let i = 0;
  try {
    const r = await take(k, { root: w.root }, store(), { statClock: () => (++i === 2 ? NaN : Date.now() + 10_000) });
    assert.equal(r.statEntriesDropped, undefined);
    assert.deepEqual(r.statEntries.map((e) => e.path), ['a/1.txt', 'a/3.txt']);
  } finally { w.done(); }
});

/* A yielder factory whose pause runs `onPause(n)` on its n-th call, then yields as the real one does. */
const counting = (onPause) => () => { let n = 0; return async () => { n += 1; onPause(n); await new Promise((r) => setImmediate(r)); }; };

test('a set reloaded between a lineBlocks file\'s blocks writes no entry; so does A, B, A; the same run with no reload writes it', async () => {
  const lines = Array.from({ length: 200 }, (_, i) => JSON.stringify({ i, text: 'a line of the log '.repeat(3) })).join('\n') + '\n';
  const w = tree({ 'log/m.jsonl': Buffer.from(lines) });
  const k = keys();
  const roots = [{ name: 'log', path: path.join(w.root, 'log'), lineBlocks: ['m.jsonl'] }];
  try {
    const control = await take(k, { roots }, store(), { maxText: 4096, yielder: counting(() => {}) });
    assert.equal(control.statEntries.length, 1, 'CONTROL: no reload, an entry');
    // The walk's pauses: 1 the per-file one; then scanLineBlocks pauses BEFORE each block (code review c2b 3 N1), so 2 is
    // before the first block and 3 before the second: the reload at 3 leaves block 1 masked under A, block 2 under B.
    let reloaded = false;
    const once = await take(k, { roots }, store(), { maxText: 4096, yielder: counting((n) => { if (n === 3) { reloaded = true; sm.setKnownSecrets(['another-secret-set-B-9Lw4']); } }) });
    assert.equal(reloaded, true, 'the file has a second block');
    assert.deepEqual(once.statEntries, []);
    sm.setKnownSecrets(['a-known-secret-for-this-test-7Qx2']);
    const aba = await take(k, { roots }, store(), { maxText: 4096, yielder: counting((n) => {
      if (n === 2) sm.setKnownSecrets(['another-secret-set-B-9Lw4']);          // before block 1: block 1 under B
      if (n === 3) sm.setKnownSecrets(['a-known-secret-for-this-test-7Qx2']);  // before block 2: the rest under A
    }) });
    assert.deepEqual(aba.statEntries, [], 'A, B, A: the tag matches again, the build count does not');
  } finally { sm.setKnownSecrets(['a-known-secret-for-this-test-7Qx2']); w.done(); }
});

test('a set reloaded on a pause inside the piece loop writes no entry (against the no-reload control)', async () => {
  const w = tree({ 'a/big.txt': text(120000) });
  const k = keys();
  try {
    let pieces = 0;
    const control = await take(k, { root: w.root }, store(), { maxText: BIG_TEXT, pieceHook: () => { pieces += 1; } });
    assert.equal(control.statEntries.length, 1);
    assert.ok(pieces > 2, 'CONTROL: several pieces, so pause 3 is inside the piece loop');
    const r = await take(k, { root: w.root }, store(), { maxText: BIG_TEXT, yielder: counting((n) => { if (n === 3) sm.setKnownSecrets(['another-secret-set-B-9Lw4']); }) });
    assert.deepEqual(r.statEntries, []);
  } finally { sm.setKnownSecrets(['a-known-secret-for-this-test-7Qx2']); w.done(); }
});

test('a throw in entry building (entryHook or pieceHook) drops every entry and the backup still completes', async () => {
  const w = tree({ 'a/one.txt': Buffer.from('one\n'), 'a/two.txt': Buffer.from('two\n') });
  const k = keys();
  try {
    for (const deps of [{ entryHook: (f) => { if (f.path === 'a/two.txt') throw new Error('x'); } }, { pieceHook: () => { throw new Error('y'); } }]) {
      const st = store();
      const r = await take(k, { root: w.root }, st, deps);
      assert.equal(r.ok, true, r.because);
      assert.equal(st.manifests.length, 1, 'the manifest was uploaded');
      assert.equal(r.statEntriesDropped, true);
      assert.equal('statEntries' in r, false);
    }
  } finally { w.done(); }
});

test('statEntries ride every answer with a valid pool key: stored, unchanged, a roots fail, a thrown run; none without one', async () => {
  const w = tree({ 'a/one.txt': Buffer.from('one\n') });
  const k = keys();
  try {
    const st = store();
    const first = await take(k, { root: w.root }, st);
    assert.equal(first.statEntries.length, 1);
    const again = await take(Object.assign({}, k, { ctx: Object.assign({}, k.ctx, { snapshot: 's-again' }) }), { root: w.root, index: first.added, bucket: first.bucket,
      lastSealed: first.sealedHash }, st);   // the snapshot reads input.lastSealed (code review c2b 1 W2)
    assert.equal(again.ok, true, again.because);
    assert.equal(again.unchanged, true, 'the unchanged answer is the one exercised');
    assert.equal(again.statEntries.length, 1, 'the unchanged answer carries the entries');
    const rootsFail = await take(k, { root: 'relative/path' }, store());
    assert.equal(rootsFail.ok, false);
    assert.deepEqual(rootsFail.statEntries, []);
    const thrown = await take(k, { root: w.root }, store({ throwOnUpload: true }));
    assert.equal(thrown.ok, false);
    assert.match(thrown.because, /failed unexpectedly/);
    assert.ok(Array.isArray(thrown.statEntries), 'the thrown answer carries them too');
    const noKey = await take(Object.assign({}, k, { poolKey: undefined }), { root: w.root }, store());
    assert.equal(noKey.ok, true);
    assert.equal('statEntries' in noKey, false);
    const badKey = await take(Object.assign({}, k, { poolKey: Buffer.alloc(5) }), { root: w.root }, store());
    assert.equal(badKey.ok, false);
    assert.equal('statEntries' in badKey, false, 'a key that is not 32 bytes: no key to name with');
    const nullInput = await snap.takeSnapshot(null, {});
    assert.equal(nullInput.ok, false);
  } finally { w.done(); }
});
