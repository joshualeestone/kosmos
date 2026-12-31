/**
 * kosmos#5535 (E0.6) step 3: engine/backupsnapshot.js takes one snapshot of a work Kosmos. The round trip goes through
 * the real format, scanner and restore (engine/backuprestore.js); only the two uploaders are stubbed, as a store that
 * keeps every object it is handed.
 */
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const bf = require('./backupformat');
const { hpkeKeyPair } = require('./hpke');
const br = require('./backuprestore');
const snap = require('./backupsnapshot');
const NO_MAC_NAMES = require('../test-support/skip-on-win32').skipOnWin32('it makes files whose names Windows cannot hold as written (a backslash, a control character, a colon, a trailing space, a reserved device name); the name judgement itself runs on every host in the kosmos#9265 arm, from an in-memory folder');   // kosmos#8378
const NO_FIFO = require('../test-support/skip-on-win32').skipOnWin32('it makes a named pipe (mkfifo), which Windows does not have');   // kosmos#8378

const NOW = Date.parse('2026-10-08T12:00:00Z');
const PERIOD = '2026-W41';
const TOKEN = 'ghp_' + 'Zq8vT2mLp4Rx9Kc1Nw7Hy3Bd6Fg0Js5Ua2Ve';
// What the coordinator sets for a 2026-W41 chunk grant: the period's end (2026-10-12) + 30 days + 15 minutes.
const LOCK = Date.parse('2026-11-11T00:15:00Z');

function keys() {
  const member = hpkeKeyPair(), nk = crypto.randomBytes(32), dev = crypto.generateKeyPairSync('ed25519');
  const nkId = require('./backupkeys').namingKeyId(nk);   // the real id (review 21: a made-up one hid a missing check)
  return { member, nk, nkId, dev, ctx: { org: 'o1', member: 'm1', epoch: '1', period: PERIOD, snapshot: 's-' + crypto.randomBytes(4).toString('hex') } };
}

/* A work Kosmos on disk: nested files, one big enough for several chunks, a planted token, a .env, a link out. */
function workKosmos() {
  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'kbsnap-')));   // kosmos#8378: .native, as trust.canonicalOnDisk is: on Windows the plain form keeps an 8.3 short name (RUNNER~1), so every sandbox folder read as a second spelling
  const root = path.join(base, 'kosmos');
  const outside = path.join(base, 'outside');
  fs.mkdirSync(path.join(root, 'agents', 'a', 'memory'), { recursive: true });
  fs.mkdirSync(outside);
  const files = {
    'agents/a/notes.md': Buffer.from('plain notes\n'),
    // Text, not random bytes: the scanner skips most random binaries (key-shaped runs turn up by chance), so a random
    // file would make this round trip flaky.
    'agents/a/memory/big.bin': Buffer.from(Array.from({ length: 60000 }, (_, i) => `line ${i} of a long memory file, ${i % 97} more words here\n`).join('')),
    'agents/a/token.md': Buffer.from(`my token is ${TOKEN} ok\n`),
    'agents/a/.env': Buffer.from('SECRET=1\n'),
    'readme.txt': Buffer.from('hello'),
  };
  for (const [rel, b] of Object.entries(files)) fs.writeFileSync(path.join(root, rel), b);
  fs.writeFileSync(path.join(outside, 'secret.txt'), 'outside the work Kosmos');
  fs.symlinkSync(path.join(outside, 'secret.txt'), path.join(root, 'agents', 'a', 'link.txt'));
  fs.symlinkSync(outside, path.join(root, 'agents', 'outdir'));
  return { base, root, files };
}

/* A store standing in for both uploaders: keeps every object, hands out keys in the given period. */
function store({ period = PERIOD, failChunksAfter, failManifest, bucket = 'bucket/', manifestAnswer, longKeys, org = 'o1', epoch = '1', keyFor, manifestPeriod } = {}) {
  const objects = new Map(), batches = [], manifests = [], chunkOpts = [];
  let n = 0;
  return {
    objects, batches, manifests, chunkOpts,
    uploadChunks: async (deps, batch, opts) => {
      batches.push(batch.length); chunkOpts.push(opts);
      const keys = new Map(), lockedUntil = new Map();
      for (const { name, object } of batch) {
        if (failChunksAfter !== undefined && n >= failChunksAfter) return { ok: false, retryLater: true, because: 'grant ran out', keys, lockedUntil, bucket };
        // longKeys: the coordinator's real shape, two ids then two 32-hex ids (about 140 characters).
        const key = longKeys ? `${org}/acct-${'b'.repeat(68)}/${epoch}/${period}/${crypto.randomBytes(32).toString('hex')}` : `${org}/acct1/${epoch}/${period}/k${++n}`;
        const k2 = keyFor ? keyFor(key, n) : key;
        objects.set(k2, Buffer.from(object)); keys.set(name, k2); lockedUntil.set(name, LOCK);
      }
      return { ok: true, keys, lockedUntil, bucket };
    },
    uploadManifest: async (deps, bytes, opts) => {
      manifests.push({ bytes, opts });
      if (manifestAnswer) return manifestAnswer;
      if (failManifest) return { ok: false, retryLater: true, because: 'manifest grant ran out' };
      // The coordinator files a manifest under the same <org>/<account> as the chunks.
      return { ok: true, key: `${org}/${longKeys ? 'acct-' + 'b'.repeat(68) : 'acct1'}/${epoch}/${manifestPeriod || PERIOD}/m${manifests.length}`, lockedUntilMs: LOCK };
    },
  };
}

function memorySink() {
  const committed = new Map();
  return { committed, begin(p) { const parts = []; return { write(b) { parts.push(Buffer.from(b)); }, commit() { committed.set(p, Buffer.concat(parts)); }, abort() {} }; } };
}

const take = (k, root, st, extra = {}) => snap.takeSnapshot(Object.assign({ root, memberPk: k.member.pk, namingKey: k.nk, namingKeyId: k.nkId, deviceKey: k.dev.privateKey, ctx: k.ctx }, extra.input || {}),
  Object.assign({ now: () => NOW, uploadChunks: st.uploadChunks, uploadManifest: st.uploadManifest }, extra.deps || {}));

async function restoreFrom(k, st, manifestBytes) {
  const opened = bf.openManifest(k.member.sk, k.dev.publicKey, k.ctx, manifestBytes);
  const sink = memorySink();
  const r = await br.restoreSnapshot({ memberSk: k.member.sk, namingKey: k.nk, devicePubAtSnapshot: k.dev.publicKey, ctx: k.ctx, manifestObject: manifestBytes,
    fetchChunk: (name) => st.objects.get(opened.objects[name]) || null, sink, maxTotalBytes: 2 ** 40 });
  return { opened, r, sink };
}

test('periodOf is the coordinator\'s ISO week label, across week and year boundaries', () => {
  for (const [at, want] of [
    ['2026-10-08T12:00:00Z', '2026-W41'], ['2026-10-11T23:59:59Z', '2026-W41'], ['2026-10-12T00:00:00Z', '2026-W42'],
    ['2021-01-03T12:00:00Z', '2020-W53'], ['2021-01-04T00:00:00Z', '2021-W01'], ['2026-12-28T00:00:00Z', '2026-W53'],
    ['2027-01-03T23:00:00Z', '2026-W53'], ['2027-01-04T00:00:00Z', '2027-W01'], ['2025-12-29T00:00:00Z', '2026-W01'],
  ]) assert.equal(snap.periodOf(Date.parse(at)), want, at);
});

test('a snapshot round-trips through the real restore byte for byte; the token, the .env and the links never leave', async () => {
  const w = workKosmos(), k = keys(), st = store();
  try {
    const r = await take(k, w.root, st);
    assert.equal(r.ok, true, r.because);
    assert.equal(st.manifests.length, 1, 'one manifest, uploaded after the chunks');
    const { opened, r: rr, sink } = await restoreFrom(k, st, st.manifests[0].bytes);
    assert.ok(opened, 'the manifest opens with the device key and context');
    assert.deepEqual([...sink.committed.keys()].sort(), ['agents/a/memory/big.bin', 'agents/a/notes.md', 'agents/a/token.md', 'readme.txt']);
    for (const p of ['agents/a/memory/big.bin', 'agents/a/notes.md', 'readme.txt']) assert.ok(sink.committed.get(p).equals(w.files[p]), p);
    assert.equal(rr.failed.length, 0);
    // The token file restores as what was UPLOADED: redacted, its kinds recorded, never its value.
    assert.ok(!sink.committed.get('agents/a/token.md').includes(TOKEN));
    assert.deepEqual(opened.redacted, [{ path: 'agents/a/token.md', kinds: [{ kind: 'github_token', count: 1 }] }]);
    const why = Object.fromEntries(opened.skipped.map((x) => [x.path, x.why]));
    assert.equal(why['agents/a/.env'], 'environment file');
    assert.match(why['agents/a/link.txt'], /link/); assert.match(why['agents/outdir'], /link/);
    // Nothing anywhere in storage holds the token or the outside file's text, decrypted.
    for (const [name, key] of Object.entries(opened.objects)) {
      const plain = bf.openVerifiedChunk(k.member.sk, k.nk, name, st.objects.get(key));
      assert.ok(plain, `chunk ${name} opens`);
      assert.ok(!plain.includes(TOKEN) && !plain.includes('outside the work Kosmos'));
    }
    assert.ok(Object.keys(opened.objects).length >= 4, 'the big file took several chunks');
    assert.equal(opened.namingKeyId, k.nkId);
    // The manifest uploader was handed the bucket and every chunk's key and lock end.
    assert.equal(st.manifests[0].opts.bucket, 'bucket/');
    assert.deepEqual(st.manifests[0].opts.chunks.map((c) => c.key).sort(), Object.values(opened.objects).sort());
    assert.ok(st.manifests[0].opts.chunks.every((c) => c.lockedUntilMs === LOCK));
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('#5744: every chunk batch and the manifest are uploaded naming the key epoch they were sealed under', async () => {
  const w = workKosmos(), k = keys(), st = store();
  try {
    const r1 = await take(k, w.root, st, { deps: { batchBytes: 1 } });
    assert.equal(r1.ok, true, r1.because);
    assert.ok(st.chunkOpts.length > 1);
    assert.ok(st.chunkOpts.every((o) => o && o.epoch === k.ctx.epoch), JSON.stringify(st.chunkOpts));
    assert.equal(st.manifests[0].opts.epoch, k.ctx.epoch);
    // A context epoch no grant can name is refused before anything is read or uploaded.
    const st2 = store();
    const r2 = await take(Object.assign({}, k, { ctx: Object.assign({}, k.ctx, { epoch: '01' }) }), w.root, st2);
    assert.equal(r2.ok, false);
    assert.match(r2.because, /key epoch \("01"\) is not one a grant can name/);
    assert.equal(st2.batches.length, 0);
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('a second snapshot in the period uploads only what changed, and still restores whole', async () => {
  const w = workKosmos(), k = keys(), st = store();
  try {
    const first = await take(k, w.root, st);
    assert.equal(first.ok, true, first.because);
    const before = st.objects.size;
    fs.writeFileSync(path.join(w.root, 'agents', 'a', 'notes.md'), 'changed notes\n');
    const second = await take(Object.assign({}, k, { ctx: Object.assign({}, k.ctx, { snapshot: 's2' }) }), w.root, st, { input: { index: first.added, bucket: first.bucket } });
    assert.equal(second.ok, true, second.because);
    assert.equal(second.uploaded, 1, 'only the changed file\'s chunk is new');
    assert.equal(st.objects.size, before + 1);
    assert.ok(second.reused >= 4);
    const k2 = Object.assign({}, k, { ctx: Object.assign({}, k.ctx, { snapshot: 's2' }) });
    const { sink } = await restoreFrom(k2, st, st.manifests[1].bytes);
    assert.equal(sink.committed.get('agents/a/notes.md').toString(), 'changed notes\n');
    assert.ok(sink.committed.get('agents/a/memory/big.bin').equals(w.files['agents/a/memory/big.bin']), 'reused chunks restore');
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('chunks are uploaded in bounded batches, never the whole snapshot at once', async () => {
  const w = workKosmos(), k = keys(), st = store();
  try {
    const r = await take(k, w.root, st, { deps: { batchBytes: 1 } });
    assert.equal(r.ok, true, r.because);
    assert.ok(st.batches.length > 1 && st.batches.every((n) => n === 1), `batches: ${st.batches}`);
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('a context for another period than this clock\'s is refused before anything is uploaded', async () => {
  const w = workKosmos(), k = keys(), st = store();
  try {
    const r = await take(k, w.root, st, { deps: { now: () => Date.parse('2026-10-12T01:30:00Z') } });
    assert.equal(r.ok, false); assert.equal(r.newPeriod, true); assert.equal(r.retryLater, undefined); assert.match(r.because, /2026-W42/);
    assert.equal(st.batches.length, 0);
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('a chunk granted in another period stops the run before the manifest (a boundary between naming and granting)', async () => {
  const w = workKosmos(), k = keys(), st = store({ period: '2026-W42' });
  try {
    const r = await take(k, w.root, st);
    assert.equal(r.ok, false); assert.equal(r.newPeriod, true); assert.equal(r.retryLater, undefined); assert.match(r.because, /period/);
    assert.equal(st.manifests.length, 0);
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('a failed chunk upload stops the run with no manifest, and returns what was stored for the index', async () => {
  const w = workKosmos(), k = keys(), st = store({ failChunksAfter: 2 });
  try {
    const r = await take(k, w.root, st, { deps: { batchBytes: 1 } });
    assert.equal(r.ok, false); assert.equal(r.retryLater, true);
    assert.equal(st.manifests.length, 0);
    assert.equal(r.added.size, 2, 'the two stored chunks are kept for the next run');
    assert.ok([...r.added.values()].every((e) => e.lockedUntilMs === LOCK && e.key.includes(PERIOD)));
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('a failed manifest upload is a failed snapshot, with every stored chunk returned', async () => {
  const w = workKosmos(), k = keys(), st = store({ failManifest: true });
  try {
    const r = await take(k, w.root, st);
    assert.equal(r.ok, false); assert.equal(r.retryLater, true); assert.match(r.because, /manifest/);
    assert.equal(r.added.size, st.objects.size);
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('a file over the size cap is skipped and named, not read', async () => {
  const w = workKosmos(), k = keys(), st = store();
  try {
    const r = await take(k, w.root, st, { deps: { maxFile: 1024 * 1024 } });
    assert.equal(r.ok, true, r.because);
    const opened = bf.openManifest(k.member.sk, k.dev.publicKey, k.ctx, st.manifests[0].bytes);
    assert.ok(opened.skipped.some((x) => x.path === 'agents/a/memory/big.bin' && /too large/.test(x.why)));
    assert.ok(!opened.files.some((f) => f.path === 'agents/a/memory/big.bin'));
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('an index of earlier chunks without their bucket is refused', async () => {
  const w = workKosmos(), k = keys(), st = store();
  try {
    const r = await take(k, w.root, st, { input: { index: new Map([['a'.repeat(64), { key: `o1/acct1/1/${PERIOD}/k9`, lockedUntilMs: LOCK }]]) } });
    assert.equal(r.ok, false); assert.match(r.because, /bucket/);
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('never throws: an uploader that throws is a failed snapshot', async () => {
  const w = workKosmos(), k = keys(), st = store();
  try {
    const r = await take(k, w.root, st, { deps: { uploadChunks: async () => { throw new Error('boom'); } } });
    assert.equal(r.ok, false); assert.match(r.because, /failed unexpectedly/); assert.doesNotMatch(r.because, /boom/, 'an error\'s own message (which can carry paths) is not passed on');
    assert.ok(r.added instanceof Map);
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('a chunk two files share is uploaded once, even when a batch boundary falls between them', async () => {
  const w = workKosmos(), k = keys(), st = store();
  try {
    fs.writeFileSync(path.join(w.root, 'agents', 'a', 'copy-of-notes.md'), w.files['agents/a/notes.md']);
    const r = await take(k, w.root, st, { deps: { batchBytes: 1 } });
    assert.equal(r.ok, true, r.because);
    const opened = bf.openManifest(k.member.sk, k.dev.publicKey, k.ctx, st.manifests[0].bytes);
    const byPath = Object.fromEntries(opened.files.map((f) => [f.path, f.chunks]));
    assert.deepEqual(byPath['agents/a/copy-of-notes.md'], byPath['agents/a/notes.md'], 'same content, same chunk name');
    assert.equal(st.objects.size, Object.keys(opened.objects).length, 'one stored object per chunk name, none twice');
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

/* The real fs, with every open recorded and any call overridable by name: (realFn, ...args) => result. */
function spyFs(over = {}) {
  const opened = [];
  const f = Object.create(fs);
  f.constants = fs.constants;
  for (const n of ['readdirSync', 'lstatSync', 'realpathSync', 'fstatSync', 'statSync', 'readSync', 'closeSync']) {
    const real = fs[n].bind(fs);
    f[n] = over[n] ? (...a) => over[n](real, ...a) : real;
  }
  const realOpen = fs.openSync.bind(fs);
  f.openSync = (p, fl) => { opened.push(p); return over.openSync ? over.openSync(realOpen, p, fl) : realOpen(p, fl); };
  return { f, opened };
}

test('a denied folder is pruned during the walk and recorded once; nothing in it, and no denied file, is ever opened', async () => {
  const w = workKosmos(), k = keys(), st = store();
  try {
    fs.mkdirSync(path.join(w.root, '.git', 'objects'), { recursive: true });
    fs.writeFileSync(path.join(w.root, '.git', 'config'), '[remote] url = https://x:tok@host/');
    fs.writeFileSync(path.join(w.root, '.git', 'objects', 'aa'), 'pack');
    fs.mkdirSync(path.join(w.root, 'agents', 'a', '.ssh'));
    fs.writeFileSync(path.join(w.root, 'agents', 'a', '.ssh', 'id_ed25519'), 'PRIVATE');
    const { f, opened } = spyFs();
    const r = await take(k, w.root, st, { deps: { fs: f } });
    assert.equal(r.ok, true, r.because);
    assert.ok(opened.length > 0, 'the spy sees opens (control)');
    assert.deepEqual(opened.filter((p) => /[\\/](\.git|\.ssh)([\\/]|$)|\.env$/.test(p)), [], 'nothing denied was opened');
    const opened2 = bf.openManifest(k.member.sk, k.dev.publicKey, k.ctx, st.manifests[0].bytes);
    const sk = opened2.skipped.map((x) => x.path);
    assert.ok(sk.includes('.git') && sk.includes('agents/a/.ssh') && sk.includes('agents/a/.env'));
    assert.ok(!sk.some((p) => p.startsWith('.git/') || p.startsWith('agents/a/.ssh/')), 'a pruned folder is recorded once, not per file');
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('a file replaced after the walk (another inode) is skipped, not read', async () => {
  const w = workKosmos(), k = keys(), st = store();
  try {
    const { f } = spyFs({ fstatSync: (real, fd, o) => { const s2 = real(fd, o); return Number(s2.size) === w.files['agents/a/notes.md'].length ? Object.assign(Object.create(Object.getPrototypeOf(s2)), s2, { ino: s2.ino + 1n }) : s2; } });
    const r = await take(k, w.root, st, { deps: { fs: f } });
    assert.equal(r.ok, true, r.because);
    const m = bf.openManifest(k.member.sk, k.dev.publicKey, k.ctx, st.manifests[0].bytes);
    assert.ok(m.skipped.some((x) => x.path === 'agents/a/notes.md' && /replaced/.test(x.why)));
    assert.ok(!m.files.some((x) => x.path === 'agents/a/notes.md'));
    assert.ok(m.files.some((x) => x.path === 'readme.txt'), 'control: the others are stored');
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('a file whose real path resolves outside the work Kosmos is skipped', async () => {
  const w = workKosmos(), k = keys(), st = store();
  try {
    const { f } = spyFs({ realpathSync: (real, p) => (String(p).endsWith('notes.md') ? path.join(w.base, 'outside', 'secret.txt') : real(p)) });
    const r = await take(k, w.root, st, { deps: { fs: f } });
    assert.equal(r.ok, true, r.because);
    const m = bf.openManifest(k.member.sk, k.dev.publicKey, k.ctx, st.manifests[0].bytes);
    assert.ok(m.skipped.some((x) => x.path === 'agents/a/notes.md' && /outside/.test(x.why)));
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('a FIFO in the work Kosmos is skipped, never opened, and does not hang the snapshot', { skip: NO_FIFO }, async () => {
  const w = workKosmos(), k = keys(), st = store();
  try {
    require('child_process').execFileSync('mkfifo', [path.join(w.root, 'agents', 'a', 'pipe')]);
    const { f, opened } = spyFs();
    const r = await take(k, w.root, st, { deps: { fs: f } });
    assert.equal(r.ok, true, r.because);
    assert.ok(!opened.some((p) => p.endsWith('pipe')));
    const m = bf.openManifest(k.member.sk, k.dev.publicKey, k.ctx, st.manifests[0].bytes);
    assert.ok(m.skipped.some((x) => x.path === 'agents/a/pipe' && /not a regular file/.test(x.why)));
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('a grant in another bucket than the index\'s is a stale index: drop it, keep what was stored under the new bucket', async () => {
  const w = workKosmos(), k = keys(), st1 = store();
  try {
    const first = await take(k, w.root, st1);
    assert.equal(first.ok, true, first.because);
    fs.writeFileSync(path.join(w.root, 'agents', 'a', 'notes.md'), 'changed\n');
    // Its own key names: two test stores both count from k1, and real keys never repeat across grants.
    const st2 = store({ bucket: 'bucket2/', keyFor: (key) => key.replace(/\/k(\d+)$/, '/b2k$1') });
    const r = await take(k, w.root, st2, { input: { index: first.added, bucket: first.bucket } });
    assert.equal(r.ok, false); assert.equal(r.staleIndex, true); assert.equal(r.retryLater, undefined, 'not a retry: the same index fails again');
    assert.equal(r.bucket, 'bucket2/');
    assert.equal(r.added.size, st2.objects.size, 'what the new bucket stored is kept');
    assert.equal(st2.manifests.length, 0);
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('an index entry from another period, or malformed, is refused before anything is read or uploaded', async () => {
  const w = workKosmos(), k = keys();
  try {
    for (const entry of [{ key: 'o1/acct1/1/2026-W40/k1', lockedUntilMs: LOCK }, { key: `o1/acct1/1/${PERIOD}/k1` }, null]) {
      const st = store();
      const { f, opened } = spyFs();
      const r = await take(k, w.root, st, { input: { index: new Map([['a'.repeat(64), entry]]), bucket: 'bucket/' }, deps: { fs: f } });
      assert.equal(r.ok, false); assert.equal(r.staleIndex, true, JSON.stringify(entry));
      assert.equal(st.batches.length, 0); assert.equal(opened.length, 0);
    }
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('a manifest that would pass its ceiling stops the run before any chunk is uploaded', async () => {
  const w = workKosmos(), k = keys(), st = store();
  try {
    const r = await take(k, w.root, st, { deps: { maxManifestJson: 600 } });
    assert.equal(r.ok, false); assert.equal(r.tooLarge, true); assert.equal(r.retryLater, undefined);
    assert.equal(st.batches.length, 0, 'nothing locked in storage for a manifest that could never be stored');
    const ok = await take(k, w.root, store(), { deps: { maxManifestJson: 1024 * 1024 } });
    assert.equal(ok.ok, true, `control: a sufficient ceiling passes (${ok.because})`);
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('a manifest refused for outlasting its chunks: a stale index only when there is one; newPeriod when Monday passed', async () => {
  const w = workKosmos(), k = keys();
  try {
    const ans = { ok: false, outlastsChunks: true, grantSpent: false, because: 'outlasts' };
    const r0 = await take(k, w.root, store({ manifestAnswer: ans }));
    assert.equal(r0.ok, false); assert.equal(r0.staleIndex, undefined, 'no index: nothing to drop'); assert.equal(r0.grantSpent, false);
    const first = await take(k, w.root, store());
    assert.equal(first.ok, true, first.because);
    const k2 = Object.assign({}, k, { ctx: Object.assign({}, k.ctx, { snapshot: 's2' }) });
    const r1 = await take(k2, w.root, store({ manifestAnswer: ans }), { input: { index: first.added, bucket: first.bucket } });
    assert.equal(r1.staleIndex, true, 'with an index, that is what to drop'); assert.equal(r1.newPeriod, undefined);
    // Monday passed between the last check and the grant: the fresh reading says newPeriod.
    const st = store({ manifestAnswer: ans });
    const real = st.uploadManifest;
    let manifestAsked = false;
    const r2 = await take(k, w.root, st, { deps: { now: () => (manifestAsked ? Date.parse('2026-10-12T00:00:01Z') : NOW), uploadManifest: async (d, b, o) => { manifestAsked = true; return real(d, b, o); } } });
    assert.equal(r2.newPeriod, true); assert.equal(r2.staleIndex, undefined);
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('a hard link is skipped: another name for it may be outside the work Kosmos', async () => {
  const w = workKosmos(), k = keys(), st = store();
  try {
    fs.linkSync(path.join(w.base, 'outside', 'secret.txt'), path.join(w.root, 'agents', 'a', 'hard.txt'));
    const r = await take(k, w.root, st);
    assert.equal(r.ok, true, r.because);
    const m = bf.openManifest(k.member.sk, k.dev.publicKey, k.ctx, st.manifests[0].bytes);
    assert.ok(m.skipped.some((x) => x.path === 'agents/a/hard.txt' && /hard link/.test(x.why)));
    assert.ok(m.files.some((x) => x.path === 'readme.txt'), 'control: a file with one link is stored');
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('a path restore would refuse, or two names restore treats as one, is skipped at backup time and named', { skip: NO_MAC_NAMES }, async () => {
  const w = workKosmos(), k = keys(), st = store();
  try {
    for (const n of ['aux.c', 'a:b.txt', 'trailing.txt ', 'Icon\r']) fs.writeFileSync(path.join(w.root, 'agents', 'a', n), 'x');
    fs.mkdirSync(path.join(w.root, 'q'));
    fs.writeFileSync(path.join(w.root, 'q', 'r.txt'), 'folder form');
    fs.writeFileSync(path.join(w.root, 'q\\r.txt'), 'backslash form');
    const r = await take(k, w.root, st);
    assert.equal(r.ok, true, r.because);
    const m = bf.openManifest(k.member.sk, k.dev.publicKey, k.ctx, st.manifests[0].bytes);
    const why = Object.fromEntries(m.skipped.map((x) => [x.path, x.why]));
    for (const n of ['aux.c', 'a:b.txt', 'trailing.txt ', 'Icon\r']) assert.match(why[`agents/a/${n}`] || '', /restore cannot write it/, JSON.stringify(n));
    const qs = ['q/r.txt', 'q\\r.txt'];
    assert.equal(qs.filter((p) => m.files.some((x) => x.path === p)).length, 1, 'exactly one of two colliding names is stored');
    assert.ok(qs.some((p) => /restore would refuse it beside/.test(why[p] || '')), 'the other is named');
    const { r: rr } = await restoreFrom(k, st, st.manifests[0].bytes);
    assert.equal(rr.failed.length, 0, `restore refuses nothing the walker stored: ${JSON.stringify(rr.failed)}`);
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('a skipped list that would push the manifest over its ceiling stops the run before the last batch is uploaded', async () => {
  const w = workKosmos(), k = keys();
  try {
    // Control: the same work Kosmos without the extra skipped files fits the same ceiling.
    const control = await take(k, w.root, store(), { deps: { maxManifestJson: 64 * 1024, batchBytes: 1 } });
    assert.equal(control.ok, true, `control: ${control.because}`);
    for (let i = 0; i < 1200; i++) fs.writeFileSync(path.join(w.root, 'agents', 'a', `k${String(i).padStart(4, '0')}.env`), 'X=1');
    const st = store();
    // batchBytes 1: every chunk is its own batch, so a skip charged late would let batches go up mid-walk.
    const r = await take(k, w.root, st, { deps: { maxManifestJson: 64 * 1024, batchBytes: 1 } });
    assert.equal(r.ok, false); assert.equal(r.tooLarge, true);
    assert.equal(st.batches.length, 0, 'nothing was locked for a manifest that could not be stored');
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('chunks stored in a batch are all kept for the index even when one comes back without its lock end', async () => {
  const w = workKosmos(), k = keys(), st = store();
  try {
    const realUpload = st.uploadChunks;
    let first = true;
    const r = await take(k, w.root, st, { deps: { batchBytes: 1024 * 1024 * 1024, uploadChunks: async (d, batch) => {
      const res = await realUpload(d, batch);
      if (first) { first = false; res.lockedUntil.delete(batch[0].name); }
      return res;
    } } });
    assert.equal(r.ok, false); assert.match(r.because, /lock end/);
    assert.equal(r.added.size, st.objects.size - 1, 'every chunk with its lock end is kept, not only those before the bad one');
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('whatever the ceiling, a run either stores a manifest that fits or uploads nothing at all (real-length keys)', async () => {
  const k = keys();
  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'kbsnap-')));   // kosmos#8378: .native, as trust.canonicalOnDisk is: on Windows the plain form keeps an 8.3 short name (RUNNER~1), so every sandbox folder read as a second spelling
  const root = path.join(base, 'kosmos');
  try {
    fs.mkdirSync(path.join(root, 'agents', 'a'), { recursive: true });
    for (let i = 0; i < 60; i++) fs.writeFileSync(path.join(root, 'agents', 'a', `f${String(i).padStart(2, '0')}.md`), `file ${i} ${crypto.randomBytes(8).toString('hex')}\n`);
    let fits = 0, refused = 0;
    for (let budget = 8000; budget <= 200000; budget += 8000) {
      const st = store({ longKeys: true });
      const r = await take(k, root, st, { deps: { maxManifestJson: budget, batchBytes: 1 } });
      if (r.ok) {
        fits++;
        const m = bf.openManifest(k.member.sk, k.dev.publicKey, k.ctx, st.manifests[0].bytes);
        assert.ok(Buffer.byteLength(bf.canonicalJson(m)) <= budget, `budget ${budget}: the stored manifest is over its ceiling`);
      } else {
        refused++;
        assert.equal(r.tooLarge, true, `budget ${budget}: ${r.because}`);
        assert.equal(st.objects.size, 0, `budget ${budget}: ${st.objects.size} chunks locked for a manifest that was never stored`);
      }
    }
    assert.ok(fits > 0 && refused > 0, `the range must cover both outcomes (fits ${fits}, refused ${refused})`);
  } finally { fs.rmSync(base, { recursive: true, force: true }); }
});

test('a file whose name is another entry\'s folder, to restore, is skipped: restore would refuse both', { skip: NO_MAC_NAMES }, async () => {
  const w = workKosmos(), k = keys(), st = store();
  try {
    fs.writeFileSync(path.join(w.root, 'q'), 'a file named q');
    fs.writeFileSync(path.join(w.root, 'q\\s.txt'), 'backslash under q');
    fs.mkdirSync(path.join(w.root, 'q\u200b'));
    fs.writeFileSync(path.join(w.root, 'q\u200b', 'r.txt'), 'under an invisible q');
    const r = await take(k, w.root, st);
    assert.equal(r.ok, true, r.because);
    const m = bf.openManifest(k.member.sk, k.dev.publicKey, k.ctx, st.manifests[0].bytes);
    const stored = m.files.map((x) => x.path).filter((p) => p.startsWith('q'));
    assert.deepEqual(stored, ['q'], 'the first in sorted order is kept, the two under it skipped');
    const { r: rr } = await restoreFrom(k, st, st.manifests[0].bytes);
    assert.equal(rr.failed.length, 0, `restore refuses nothing the walker stored: ${JSON.stringify(rr.failed)}`);
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('a granted key under another org, or over-long, fails the run, and every usable chunk is still kept', async () => {
  const w = workKosmos(), k = keys();
  try {
    // (The epoch segment of an indexed key is not checked here: the uploader checks a NEW grant's epoch, #5744; the
    // member key is bound per index entry.)
    for (const [what, opts] of [['org', { org: 'o9' }]]) {
      const st = store(opts);
      const r = await take(k, w.root, st);
      assert.equal(r.ok, false); assert.match(r.because, new RegExp(what), what);
      assert.equal(st.manifests.length, 0); assert.equal(r.added.size, 0, `${what}: none of these can be named`);
    }
    let i = 0;
    const st = store({ keyFor: (key) => (++i === 2 ? key + 'x'.repeat(300) : key) });
    const r = await take(k, w.root, st, { deps: { batchBytes: 1024 * 1024 * 1024 } });
    assert.equal(r.ok, false); assert.match(r.because, /longer than 256/);
    assert.equal(r.added.size, st.objects.size - 1, 'every usable chunk in the batch is kept, before and after the long one');
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('an index entry sealed to another member key (a rotation within the period) is stale before anything is read', async () => {
  const w = workKosmos(), k = keys(), st = store();
  try {
    const other = hpkeKeyPair();
    const r = await take(k, w.root, st, { input: { index: new Map([['a'.repeat(64), { key: `o1/acct1/1/${PERIOD}/k1`, lockedUntilMs: LOCK, memberKeyId: snap.memberKeyIdOf(other.pk) }]]), bucket: 'bucket/' } });
    assert.equal(r.ok, false); assert.equal(r.staleIndex, true); assert.match(r.because, /another member key/);
    assert.equal(st.batches.length, 0);
    // An entry from before memberKeyId was recorded is stale too: nothing says which key sealed it.
    const r2 = await take(k, w.root, store(), { input: { index: new Map([['a'.repeat(64), { key: `o1/acct1/1/${PERIOD}/k1`, lockedUntilMs: LOCK }]]), bucket: 'bucket/' } });
    assert.equal(r2.staleIndex, true);
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('the walk stops past maxFiles and only counts skips past maxSkipped', async () => {
  const w = workKosmos();
  try {
    for (let i = 0; i < 30; i++) fs.writeFileSync(path.join(w.root, `n${String(i).padStart(2, '0')}.md`), 'x');
    for (let i = 0; i < 30; i++) fs.writeFileSync(path.join(w.root, `s${String(i).padStart(2, '0')}.env`), 'x');
    const all = await snap.listFiles(w.root);
    assert.equal(all.over, false); assert.ok(all.files.length > 30); assert.equal(all.skippedExtra, 0);
    const capped = await snap.listFiles(w.root, fs, { maxFiles: 10 });
    assert.equal(capped.over, true); assert.ok(capped.files.length <= 11, `stopped early (${capped.files.length})`);
    const few = await snap.listFiles(w.root, fs, { maxSkipped: 5 });
    assert.equal(few.over, false); assert.equal(few.skipped.length, 5);
    assert.equal(few.skippedExtra, all.skipped.length - 5, 'every skip past the cap is counted');
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('an empty file round-trips as an entry with no chunks', async () => {
  const w = workKosmos(), k = keys(), st = store();
  try {
    fs.writeFileSync(path.join(w.root, 'agents', 'a', 'empty.md'), '');
    const r = await take(k, w.root, st);
    assert.equal(r.ok, true, r.because);
    const { opened, sink } = await restoreFrom(k, st, st.manifests[0].bytes);
    assert.deepEqual(opened.files.find((x) => x.path === 'agents/a/empty.md').chunks, []);
    assert.equal(sink.committed.get('agents/a/empty.md').length, 0);
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('one file far over the size cap is a skip entry, not a reason to refuse the whole snapshot', async () => {
  const w = workKosmos(), k = keys(), st = store();
  try {
    const img = path.join(w.root, 'vm.img');
    const fd = fs.openSync(img, 'w'); fs.ftruncateSync(fd, 20 * 1024 ** 3); fs.closeSync(fd);   // sparse: no disk used
    const r = await take(k, w.root, st);
    assert.equal(r.ok, true, r.because);
    const m = bf.openManifest(k.member.sk, k.dev.publicKey, k.ctx, st.manifests[0].bytes);
    assert.ok(m.skipped.some((x) => x.path === 'vm.img' && /too large/.test(x.why)));
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('a key granted twice, or for a chunk this run did not ask to store, fails the run before the manifest', async () => {
  const w = workKosmos(), k = keys();
  try {
    let first = null;
    const st = store({ keyFor: (key) => { if (!first) { first = key; return key; } return first; } });
    const r = await take(k, w.root, st, { deps: { batchBytes: 1 } });
    assert.equal(r.ok, false); assert.match(r.because, /repeats a key/);
    assert.equal(st.manifests.length, 0);
    assert.equal(r.added.size, 1, 'the first use of the key is kept, the repeat is not');
    const st2 = store();
    const real = st2.uploadChunks;
    const r2 = await take(k, w.root, st2, { deps: { uploadChunks: async (d, batch) => {
      const res = await real(d, batch);
      res.keys.set('f'.repeat(64), `o1/acct1/1/${PERIOD}/foreign`); res.lockedUntil.set('f'.repeat(64), LOCK);
      return res;
    } } });
    assert.equal(r2.ok, false); assert.match(r2.because, /did not ask/);
    assert.ok(!r2.added.has('f'.repeat(64)));
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('a file that grew after the walk is skipped as changed, not as a redaction problem', async () => {
  const w = workKosmos(), k = keys(), st = store();
  try {
    const { f } = spyFs({ lstatSync: (real, p, o) => { const s2 = real(p, o); return String(p).endsWith('readme.txt') ? Object.assign(Object.create(Object.getPrototypeOf(s2)), s2, { size: 2n }) : s2; } });
    const r = await take(k, w.root, st, { deps: { fs: f } });
    assert.equal(r.ok, true, r.because);
    const m = bf.openManifest(k.member.sk, k.dev.publicKey, k.ctx, st.manifests[0].bytes);
    assert.ok(m.skipped.some((x) => x.path === 'readme.txt' && /grew/.test(x.why)), JSON.stringify(m.skipped));
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('a file over the cap at walk time is never read, even if it shrank since', async () => {
  const w = workKosmos(), k = keys(), st = store();
  try {
    const { f, opened } = spyFs({ lstatSync: (real, p2, o) => { const s2 = real(p2, o); return String(p2).endsWith('notes.md') ? Object.assign(Object.create(Object.getPrototypeOf(s2)), s2, { size: BigInt(2 * 1024 * 1024) }) : s2; } });
    const r = await take(k, w.root, st, { deps: { fs: f, maxFile: 1024 * 1024 } });
    assert.equal(r.ok, true, r.because);
    assert.ok(!opened.some((p2) => p2.endsWith('notes.md')), 'not opened');
    const m = bf.openManifest(k.member.sk, k.dev.publicKey, k.ctx, st.manifests[0].bytes);
    assert.ok(m.skipped.some((x) => x.path === 'agents/a/notes.md' && /too large/.test(x.why)));
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('an index under two accounts, or with a lock end no grant could set, is stale before anything is read', async () => {
  const w = workKosmos(), k = keys();
  try {
    const idx = (entries) => new Map(entries.map((e, i) => [String(i).repeat(64).slice(0, 64).replace(/[^0-9]/g, '0'), e]));
    for (const [what, entries] of [
      ['two accounts', [{ key: `o1/acct1/1/${PERIOD}/k1`, lockedUntilMs: LOCK }, { key: `o1/acct2/1/${PERIOD}/k2`, lockedUntilMs: LOCK }]],
      ['seconds, not ms', [{ key: `o1/acct1/1/${PERIOD}/k1`, lockedUntilMs: Math.floor(LOCK / 1000) }]],
      ['a lock too far ahead', [{ key: `o1/acct1/1/${PERIOD}/k1`, lockedUntilMs: NOW + 90 * 86400 * 1000 }]],
      ['a key with a quote', [{ key: `o1/acct1/1/${PERIOD}/k"1`, lockedUntilMs: LOCK }]],
    ]) {
      const st = store();
      const { f, opened } = spyFs();
      const r = await take(k, w.root, st, { input: { index: idx(entries), bucket: 'bucket/' }, deps: { fs: f } });
      assert.equal(r.ok, false, what); assert.equal(r.staleIndex, true, what);
      assert.equal(st.batches.length, 0, what); assert.equal(opened.length, 0, what);
    }
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('a grant under another account than the run\'s first fails the run before the manifest', async () => {
  const w = workKosmos(), k = keys();
  try {
    let i = 0;
    const st = store({ keyFor: (key) => (++i === 2 ? key.replace('acct1', 'acct9') : key) });
    const r = await take(k, w.root, st, { deps: { batchBytes: 1 } });
    assert.equal(r.ok, false); assert.match(r.because, /account path/);
    assert.equal(st.manifests.length, 0);
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('folders nested past the depth cap are skipped by name, not a stack overflow', async () => {
  const w = workKosmos();
  try {
    let p = w.root;
    for (let i = 0; i < 260; i++) p = path.join(p, 'd');
    fs.mkdirSync(p, { recursive: true });
    fs.writeFileSync(path.join(p, 'deep.md'), 'x');
    const l = await snap.listFiles(w.root);
    assert.ok(l.skipped.some((x) => /nested more than 256 deep/.test(x.why)), 'the deep folder is named');
    assert.ok(!l.files.some((f) => f.path.endsWith('deep.md')));
    assert.ok(l.files.some((f) => f.path === 'readme.txt'), 'control: the rest is listed');
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('a clock that gives no usable time is a plain failure, not a new period', async () => {
  const w = workKosmos(), k = keys(), st = store();
  try {
    const r = await take(k, w.root, st, { deps: { now: () => NaN } });
    assert.equal(r.ok, false); assert.match(r.because, /clock/); assert.equal(r.newPeriod, undefined);
    assert.equal(st.batches.length, 0);
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('the real path checked must be the file opened: an inode that differs at the real path is skipped', async () => {
  const w = workKosmos(), k = keys(), st = store();
  try {
    const { f } = spyFs({ statSync: (real, p2, o) => { const s2 = real(p2, o); return String(p2).endsWith('notes.md') ? Object.assign(Object.create(Object.getPrototypeOf(s2)), s2, { ino: s2.ino + 1n }) : s2; } });
    const r = await take(k, w.root, st, { deps: { fs: f } });
    assert.equal(r.ok, true, r.because);
    const m = bf.openManifest(k.member.sk, k.dev.publicKey, k.ctx, st.manifests[0].bytes);
    assert.ok(m.skipped.some((x) => x.path === 'agents/a/notes.md' && /replaced/.test(x.why)));
    assert.ok(m.files.some((x) => x.path === 'readme.txt'), 'control');
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('a file that grows during the read is skipped as grown, not as too large', async () => {
  const w = workKosmos(), k = keys(), st = store();
  try {
    const { f } = spyFs({ fstatSync: (real, fd, o) => { const s2 = real(fd, o); return Number(s2.size) === w.files['agents/a/notes.md'].length ? Object.assign(Object.create(Object.getPrototypeOf(s2)), s2, { size: 3n }) : s2; } });
    const r = await take(k, w.root, st, { deps: { fs: f } });
    assert.equal(r.ok, true, r.because);
    const m = bf.openManifest(k.member.sk, k.dev.publicKey, k.ctx, st.manifests[0].bytes);
    assert.ok(m.skipped.some((x) => x.path === 'agents/a/notes.md' && /grew/.test(x.why)), JSON.stringify(m.skipped.filter((x) => x.path.endsWith('notes.md'))));
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('a snapshot that could pass the week\'s allowance is refused before anything is spent; backup_quota is not a retry', async () => {
  const w = workKosmos(), k = keys();
  try {
    const big = new Map(Array.from({ length: 199990 }, (_, i) => [i.toString(16).padStart(64, '0'), { key: `o1/acct1/1/${PERIOD}/k${i}`, lockedUntilMs: LOCK, memberKeyId: snap.memberKeyIdOf(k.member.pk) }]));
    const st = store();
    const r = await take(k, w.root, st, { input: { index: big, bucket: 'bucket/' } });
    assert.equal(r.ok, false); assert.equal(r.overAllowance, true); assert.equal(st.batches.length, 0);
    const st2 = store();
    const r2 = await take(k, w.root, st2, { deps: { uploadChunks: async () => ({ ok: false, code: 'backup_quota', because: 'refused (HTTP 429)', keys: new Map(), lockedUntil: new Map(), bucket: null }) } });
    assert.equal(r2.ok, false); assert.equal(r2.overAllowance, true); assert.equal(r2.retryLater, undefined);
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('an index chunk whose lock ends before this snapshot\'s manifest would is stale before anything is read', async () => {
  const w = workKosmos(), k = keys(), st = store();
  try {
    const r = await take(k, w.root, st, { input: { index: new Map([['a'.repeat(64), { key: `o1/acct1/1/${PERIOD}/k1`, lockedUntilMs: NOW + 10 * 86400 * 1000, memberKeyId: snap.memberKeyIdOf(k.member.pk) }]]), bucket: 'bucket/' } });
    assert.equal(r.ok, false); assert.equal(r.staleIndex, true); assert.match(r.because, /ends before/);
    assert.equal(st.batches.length, 0);
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

// kosmos#7404: one random file alone in a folder, so a plan's arithmetic is about that file.
function oneFile(bytes) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'planbound-'));
  const root = path.join(base, 'root');
  fs.mkdirSync(root);
  // Low entropy on purpose: the scanner holds back random-looking binaries of a few MB as credential-shaped.
  fs.writeFileSync(path.join(root, 'data.bin'), crypto.randomBytes(bytes).map((x) => x & 15));
  return { base, root };
}

test('a plan: files past it are refused in its own words before anything is spent', async () => {
  const w = oneFile(1024), k = keys(), st = store();
  try {
    fs.truncateSync(path.join(w.root, 'data.bin'), 1_100_000_000);   // sparse: never read, since the refusal comes first
    const r = await take(k, w.root, st, { deps: { planGb: 1, maxFile: 2_000_000_000 } });
    assert.equal(r.ok, false); assert.equal(r.overPlan, true); assert.equal(r.personActs, true);
    assert.match(r.because, /about 2 GB and your plan covers 1 GB/);
    assert.equal(r.overAllowance, undefined, 'not a pause to Monday');
    assert.equal(st.batches.length, 0);
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('a plan replaces the worst-case bound: a manifest budget that refuses a company backs up the plan', async () => {
  const w = oneFile(2 * 1024 * 1024), k = keys(), st = store();
  try {
    const deps = { maxManifestJson: 6000 };
    const company = await take(k, w.root, st, { deps });
    assert.equal(company.ok, false); assert.equal(company.tooLarge, true, company.because);
    const planned = await take(k, w.root, st, { deps: { ...deps, planGb: 25 } });
    assert.equal(planned.ok, true, planned.because);
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('a good run names what it left out, to a limit, beside the whole count', async () => {
  const w = oneFile(1024), k = keys(), st = store();
  try {
    fs.writeFileSync(path.join(w.root, 'big.bin'), Buffer.alloc(2048, 1));
    const r = await take(k, w.root, st, { deps: { maxFile: 1500 } });
    assert.equal(r.ok, true, r.because);
    assert.equal(r.skipped, 1);
    assert.equal(r.skippedList.length, 1);
    assert.match(r.skippedList[0].path, /big\.bin/);
    assert.match(r.skippedList[0].why, /too large/);
    for (let i = 0; i < 201; i++) fs.writeFileSync(path.join(w.root, `big-${i}.bin`), Buffer.alloc(2048, 1));
    const many = await take(k, w.root, store(), { deps: { maxFile: 1500 } });
    assert.equal(many.skipped, 202, 'the whole count');
    assert.equal(many.skippedList.length, 200, 'a limit on what is named');
    // A folder of links must not push a film off the list: read-time skips are named first.
    const links = path.join(w.base, 'links');
    fs.mkdirSync(links);
    for (let i = 0; i < 201; i++) fs.symlinkSync(path.join(w.root, 'data.bin'), path.join(links, `l-${i}`));
    const work = path.join(w.base, 'work');
    fs.mkdirSync(work);
    fs.writeFileSync(path.join(work, 'small.bin'), Buffer.alloc(1024, 1));
    fs.writeFileSync(path.join(work, 'big-film.bin'), Buffer.alloc(2048, 1));
    const mixed = await take(k, links, store(), { input: { root: undefined, roots: [{ name: 'links', path: links }, { name: 'work', path: work }] }, deps: { maxFile: 1500 } });
    assert.equal(mixed.ok, true, mixed.because);
    assert.ok(mixed.skipped > 200);
    assert.match(mixed.skippedList[0].path, /big-film/, 'first, ahead of every link');
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('a plan: a company keeps the 64 MiB budget; only a plan gets the larger one', () => {
  assert.equal(snap.MANIFEST_JSON_BUDGET, Math.floor(64 * 1024 * 1024 * 0.8));
  assert.equal(snap.PLAN_MANIFEST_JSON_BUDGET, Math.floor(192 * 1024 * 1024 * 0.8));
});

test('a plan: a second run\'s files are its index, so a full index does not refuse them', async () => {
  const w = oneFile(1024), k = keys(), st = store();
  try {
    const first = await take(k, w.root, st, { deps: { planGb: 25 } });
    assert.equal(first.ok, true, first.because);
    const index = new Map(first.added);
    const [, row] = [...first.added][0];
    for (let i = 0; index.size < 200000; i++) index.set(crypto.createHash('sha256').update(String(i)).digest('hex'), { ...row, key: `${row.key}x${i}` });
    const again = await take(k, w.root, st, { input: { index, bucket: first.bucket }, deps: { planGb: 25 } });
    assert.equal(again.overPlan, undefined, again.because);
    assert.equal(again.ok, true, again.because);
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('a plan: an optional folder past the plan is refused in words, never dropped from a good backup', async () => {
  const w = oneFile(1024), k = keys(), st = store();
  const extra = path.join(w.base, 'extra');
  try {
    fs.mkdirSync(extra);
    fs.writeFileSync(path.join(extra, 'big.bin'), '');
    fs.truncateSync(path.join(extra, 'big.bin'), 1_100_000_000);
    const r = await take(k, w.root, st, { input: { root: undefined, roots: [{ name: 'workers', path: w.root }, { name: 'projects', path: extra, optional: true }] }, deps: { planGb: 1, maxFile: 2_000_000_000 } });
    assert.equal(r.ok, false); assert.equal(r.overPlan, true, r.because);
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('a plan: the measured size stops a run the expectation let through, honestly across a batch', async () => {
  const w = oneFile(16 * 1024 * 1024), k = keys(), st = store();
  try {
    const whole = await take(k, w.root, st, { deps: { planGb: 25 } });
    assert.equal(whole.ok, true, whole.because);
    const n = whole.uploaded;
    assert.ok(n >= 7, `chunks: ${n}`);
    // The expectation is 17 chunks at 277 bytes. A budget just past it, and under what this many small chunks really cost.
    const keyLen = [...whole.added][0][1].key.length;
    const entry = (64 + 3) * n + 100;
    const budget = 1024 + n * (70 + keyLen) + entry - 10;
    const st2 = store();
    const r = await take(k, w.root, st2, { deps: { planGb: 25, maxManifestJson: budget, batchBytes: 1, planExpectNothing: true } });
    assert.equal(r.ok, false, `budget ${budget}`); assert.equal(r.tooLarge, true, r.because); assert.equal(r.personActs, true);
    assert.equal(r.overAllowance, undefined, 'no pause to Monday: what a person moves is seen next hour');
    assert.ok(r.added.size > 0 && st2.batches.length > 0, 'what went up before the stop is kept for the next run');
    assert.match(r.because, /more pieces than one backup can list/);
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('#7746 item 3: a measured stop names its listing; a later run no smaller stops before uploading, a smaller one tries', async () => {
  const w = oneFile(16 * 1024 * 1024), k = keys(), st = store();
  try {
    const whole = await take(k, w.root, st, { deps: { planGb: 25 } });
    assert.equal(whole.ok, true, whole.because);
    assert.equal(whole.measuredStop, undefined, 'a run that finished names no stop');
    const n = whole.uploaded, keyLen = [...whole.added][0][1].key.length;
    const budget = 1024 + n * (70 + keyLen) + (64 + 3) * n + 100 - 10;
    const deps = { planGb: 25, maxManifestJson: budget, batchBytes: 1, planExpectNothing: true };
    const st2 = store();
    const r = await take(k, w.root, st2, { deps });
    assert.equal(r.tooLarge, true, r.because); assert.ok(st2.batches.length > 0, 'premise: the first stop spent');
    assert.deepEqual(r.measuredStop, { files: 1, bytes: 16 * 1024 * 1024, budget, at: r.measuredStop.at, roots: r.measuredStop.roots, period: PERIOD });
    assert.match(r.measuredStop.roots, /^[0-9a-f]{16}$/);
    // In the stop's own week the repeat goes on (the index makes it cheap, and it may fit): no early stop.
    const stSame = store();
    const same = await take(k, w.root, stSame, { deps, input: { priorStop: r.measuredStop } });
    assert.equal(same.stoppedBefore, undefined); assert.ok(stSame.batches.length > 0);
    // A stop from a LATER week than this run's (a clock gone back, an earlier granted week) is not a later week: it tries.
    const stBack = store();
    const back = await take(k, w.root, stBack, { deps, input: { priorStop: Object.assign({}, r.measuredStop, { period: '2026-W42' }) } });
    assert.equal(back.stoppedBefore, undefined); assert.ok(stBack.batches.length > 0);
    // The rest are a later week: the stop was measured the week before.
    const earlier = Object.assign({}, r.measuredStop, { period: '2026-W40' });
    assert.ok(Number.isSafeInteger(r.measuredStop.at) && r.measuredStop.at > 0);
    // The same listing again: stopped before any batch, and said as not tried again.
    const st3 = store();
    const again = await take(k, w.root, st3, { deps, input: { priorStop: earlier } });
    assert.equal(again.ok, false); assert.equal(again.personActs, true); assert.equal(again.stoppedBefore, true);
    assert.equal(st3.batches.length, 0, 'nothing uploaded');
    assert.match(again.because, /did not try again/);
    assert.equal(again.measuredStop, undefined, 'an early stop measured nothing, so it names no stop to keep');
    // Measured under another manifest budget: the run tries.
    const st5 = store();
    const other = await take(k, w.root, st5, { deps, input: { priorStop: Object.assign({}, earlier, { budget: budget + 1 }) } });
    assert.equal(other.stoppedBefore, undefined); assert.ok(st5.batches.length > 0);
    // Measured on other folders: the run tries.
    const st6 = store();
    const moved = await take(k, w.root, st6, { deps, input: { priorStop: Object.assign({}, earlier, { roots: '0'.repeat(16) }) } });
    assert.equal(moved.stoppedBefore, undefined); assert.ok(st6.batches.length > 0);
    // A person moved files out (the stop was larger than this listing): the run tries.
    const st4 = store();
    const tried = await take(k, w.root, st4, { deps, input: { priorStop: Object.assign({}, earlier, { files: 2 }) } });
    assert.equal(tried.stoppedBefore, undefined); assert.ok(st4.batches.length > 0);
    // More bytes in the stop than in this listing (the same file count): the run tries.
    const st7 = store();
    const fewerBytes = await take(k, w.root, st7, { deps, input: { priorStop: Object.assign({}, earlier, { bytes: r.measuredStop.bytes + 1 }) } });
    assert.equal(fewerBytes.stoppedBefore, undefined); assert.ok(st7.batches.length > 0);
    // A plan's own refusal comes first, with its more useful sentence: the expectation (not skipped this time) refuses.
    const st8 = store();
    const plan = await take(k, w.root, st8, { deps: { planGb: 25, maxManifestJson: budget, batchBytes: 1 }, input: { priorStop: earlier } });
    assert.equal(plan.overPlan, true, plan.because); assert.equal(plan.stoppedBefore, undefined); assert.equal(st8.batches.length, 0);
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('a plan: a long run hands what it stored to a checkpoint, so a killed run keeps it', async () => {
  const w = oneFile(4 * 1024 * 1024), k = keys(), st = store();
  try {
    const seen = [];
    const r = await take(k, w.root, st, { deps: { planGb: 25, batchBytes: 1, checkpointBatches: 2, checkpoint: (added, bucket) => seen.push([added.size, bucket]) } });
    assert.equal(r.ok, true, r.because);
    assert.ok(seen.length >= 1 && seen[0][0] > 0 && seen[0][1], JSON.stringify(seen));
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('#7746: a checkpoint that takes turns is waited for: no batch goes up and the run does not end while it is pending', async () => {
  const w = oneFile(4 * 1024 * 1024), k = keys(), st = store();
  try {
    let pending = 0, overlaps = 0, finished = 0;
    const checkpoint = async () => {
      pending++;
      const before = st.batches.length;
      for (let i = 0; i < 5; i++) await new Promise((resolve) => setImmediate(resolve));
      if (st.batches.length !== before) overlaps++;
      pending--; finished++;
    };
    const r = await take(k, w.root, st, { deps: { planGb: 25, batchBytes: 1, checkpointBatches: 1, checkpoint } });
    assert.equal(r.ok, true, r.because);
    assert.ok(finished >= 2, `premise: checkpoints ran (${finished})`);
    assert.equal(overlaps, 0, 'a batch went up while a checkpoint was still writing');
    assert.equal(pending, 0, 'the run ended with a checkpoint still writing');
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('a plan: a folder expected to pass the manifest is refused in words before anything is spent', async () => {
  const w = oneFile(16 * 1024 * 1024), k = keys(), st = store();
  try {
    const r = await take(k, w.root, st, { deps: { planGb: 25, maxManifestJson: 2000 } });
    assert.equal(r.ok, false); assert.equal(r.overPlan, true, r.because); assert.equal(st.batches.length, 0);
    assert.doesNotMatch(r.because, /larger plan/, 'a larger plan has the same manifest limit');
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('a second run in the period, reusing what the first stored, is not refused by the allowance check', async () => {
  const w = workKosmos(), k = keys(), st = store();
  try {
    const first = await take(k, w.root, st);
    assert.equal(first.ok, true, first.because);
    // Pad the index to a realistic period's worth (15,000 earlier chunks, about 15 GB at 1 MiB average): the check must still pass.
    const idx = new Map(first.added);
    for (let i = 0; idx.size < 15000; i++) idx.set(i.toString(16).padStart(64, '0'), { key: `o1/acct1/1/${PERIOD}/x${i}`, lockedUntilMs: LOCK, memberKeyId: snap.memberKeyIdOf(k.member.pk) });
    const k2 = Object.assign({}, k, { ctx: Object.assign({}, k.ctx, { snapshot: 's2' }) });
    const r = await take(k2, w.root, st, { input: { index: idx, bucket: first.bucket } });
    assert.equal(r.ok, true, r.because);
    assert.equal(r.uploaded, 0, 'nothing changed, nothing uploaded');
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('a device key that cannot sign is refused before anything is read or uploaded', async () => {
  const w = workKosmos(), k = keys();
  try {
    for (const bad of [null, crypto.generateKeyPairSync('ed25519').publicKey, crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey]) {
      const st = store();
      const r = await snap.takeSnapshot({ root: w.root, memberPk: k.member.pk, namingKey: k.nk, namingKeyId: k.nkId, deviceKey: bad, ctx: k.ctx },
        { now: () => NOW, uploadChunks: st.uploadChunks, uploadManifest: st.uploadManifest });
      assert.equal(r.ok, false); assert.match(r.because, /device key/); assert.equal(st.batches.length, 0);
    }
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('a folder on another volume is not crossed, and is named', async () => {
  const w = workKosmos();
  try {
    const { f } = spyFs({ lstatSync: (real, p2, o) => { const s2 = real(p2, o); return String(p2).endsWith(path.join('agents', 'a', 'memory')) ? Object.assign(Object.create(Object.getPrototypeOf(s2)), s2, { dev: s2.dev + 1n }) : s2; } });
    const l = await snap.listFiles(w.root, f);
    assert.ok(l.skipped.some((x) => x.path === 'agents/a/memory' && /another volume/.test(x.why)));
    assert.ok(!l.files.some((x) => x.path.startsWith('agents/a/memory/')));
    assert.ok(l.files.some((x) => x.path === 'agents/a/notes.md'), 'control');
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('a file swapped for another file of the work Kosmos between the walk and the open is skipped', async () => {
  const w = workKosmos(), k = keys(), st = store();
  try {
    // The walk saw another inode than the one now at that name (a rename over it): the open finds a different file.
    const { f } = spyFs({ lstatSync: (real, p2, o) => { const s2 = real(p2, o); return String(p2).endsWith('notes.md') ? Object.assign(Object.create(Object.getPrototypeOf(s2)), s2, { ino: s2.ino + 1n }) : s2; } });
    const r = await take(k, w.root, st, { deps: { fs: f } });
    assert.equal(r.ok, true, r.because);
    const m = bf.openManifest(k.member.sk, k.dev.publicKey, k.ctx, st.manifests[0].bytes);
    assert.ok(m.skipped.some((x) => x.path === 'agents/a/notes.md' && /replaced/.test(x.why)));
    assert.ok(m.files.some((x) => x.path === 'readme.txt'), 'control');
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('every folder rule in the deny-list ends in "/", so a denied folder is pruned whole (the walk relies on it)', () => {
  const { pathDecision } = require('./backupscan');
  for (const dir of ['.git', 'agents/a/.ssh', 'agents/a/.aws', 'x/.config/gh', 'secrets', 'agents/a/.gnupg', 'agents/a/.kube']) {
    assert.equal(pathDecision(`${dir}/x`).include, false, `${dir} is denied as a folder`);
  }
  assert.equal(pathDecision('agents/a/notes/x').include, true, 'control: an ordinary folder is walked');
});

test('a folder that changes identity between its first look and its listing is skipped, not walked', async () => {
  const w = workKosmos();
  try {
    let n = 0;
    const { f } = spyFs({ lstatSync: (real, p2, o) => { const s2 = real(p2, o); return String(p2).endsWith(path.join('agents', 'a', 'memory')) && ++n === 2 ? Object.assign(Object.create(Object.getPrototypeOf(s2)), s2, { ino: s2.ino + 1n }) : s2; } });
    const l = await snap.listFiles(w.root, f);
    assert.ok(l.skipped.some((x) => x.path === 'agents/a/memory' && /replaced/.test(x.why)), JSON.stringify(l.skipped));
    assert.ok(!l.files.some((x) => x.path.startsWith('agents/a/memory/')));
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('stored chunks answered without a bucket are a failure, not recorded under an unknown bucket', async () => {
  const w = workKosmos(), k = keys(), st = store();
  try {
    const real = st.uploadChunks;
    const r = await take(k, w.root, st, { deps: { uploadChunks: async (d, batch) => { const res = await real(d, batch); res.bucket = null; res.grantSpent = true; return res; } } });
    assert.equal(r.ok, false); assert.match(r.because, /without naming their bucket/);
    assert.equal(r.added.size, 0); assert.equal(r.grantSpent, true);
    assert.equal(st.manifests.length, 0);
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('a Mac name with a backslash is judged as restore will write it: ".ssh\\id_rsa" is a credential path, never stored', { skip: NO_MAC_NAMES }, async () => {
  const w = workKosmos(), k = keys(), st = store();
  try {
    for (const n of ['.ssh\\id_rsa', 'secrets\\db.txt', 'x\\.npmrc']) fs.writeFileSync(path.join(w.root, n), 'PLAIN-SECRET-BYTES');
    const r = await take(k, w.root, st);
    assert.equal(r.ok, true, r.because);
    const m = bf.openManifest(k.member.sk, k.dev.publicKey, k.ctx, st.manifests[0].bytes);
    for (const n of ['.ssh\\id_rsa', 'secrets\\db.txt', 'x\\.npmrc']) {
      assert.ok(!m.files.some((x) => x.path === n), `${JSON.stringify(n)} was stored`);
      assert.ok(m.skipped.some((x) => x.path === n), `${JSON.stringify(n)} is named as skipped`);
    }
    for (const [name, key] of Object.entries(m.objects)) assert.ok(!bf.openVerifiedChunk(k.member.sk, k.nk, name, st.objects.get(key)).includes('PLAIN-SECRET-BYTES'));
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('a period boundary passed between the chunks and the manifest stops the run as newPeriod before the manifest grant', async () => {
  const w = workKosmos(), k = keys(), st = store();
  try {
    // The clock reads inside the period until the chunks are stored, then just past Monday 00:00 UTC.
    let stored = false;
    const real = st.uploadChunks;
    const r = await take(k, w.root, st, { deps: {
      now: () => (stored ? Date.parse('2026-10-12T01:30:00Z') : NOW),
      uploadChunks: async (d, batch) => { const res = await real(d, batch); stored = true; return res; },
    } });
    assert.equal(r.ok, false); assert.equal(r.newPeriod, true); assert.match(r.because, /period boundary/);
    assert.equal(st.manifests.length, 0, 'no manifest grant asked for');
    assert.ok(r.added.size > 0, 'the stored chunks are still returned');
    const ok = await take(k, w.root, store());
    assert.equal(ok.ok, true, `control: the same run inside the period stores its manifest (${ok.because})`);
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('an index key longer than the walker accepts is stale before anything is read', async () => {
  const w = workKosmos(), k = keys(), st = store();
  try {
    const long = `o1/acct-${'b'.repeat(300)}/1/${PERIOD}/k1`;
    const r = await take(k, w.root, st, { input: { index: new Map([['a'.repeat(64), { key: long, lockedUntilMs: LOCK, memberKeyId: snap.memberKeyIdOf(k.member.pk) }]]), bucket: 'bucket/' } });
    assert.equal(r.ok, false); assert.equal(r.staleIndex, true); assert.match(r.because, /longer than 256/);
    assert.equal(st.batches.length, 0);
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('the open works where the platform has no O_NOFOLLOW, O_NONBLOCK or O_NOCTTY (the identity checks hold)', async () => {
  const w = workKosmos(), k = keys(), st = store();
  try {
    const { f } = spyFs();
    f.constants = { O_RDONLY: fs.constants.O_RDONLY };
    const r = await take(k, w.root, st, { deps: { fs: f } });
    assert.equal(r.ok, true, r.because);
    const m = bf.openManifest(k.member.sk, k.dev.publicKey, k.ctx, st.manifests[0].bytes);
    assert.ok(m.files.some((x) => x.path === 'readme.txt'));
    assert.ok(m.skipped.some((x) => x.path === 'agents/a/link.txt' && /link/.test(x.why)), 'links are still never followed (the walk)');
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('a run that crosses into the next period never asks for a manifest grant, even with chunks locked long enough', async () => {
  const w = workKosmos(), k = keys();
  try {
    // Last-day grants: the coordinator locks them to the NEXT period's date (2026-10-19 + 30 days + 15 minutes).
    const longLock = Date.parse('2026-11-18T00:15:00Z');
    const st = store();
    const real = st.uploadChunks;
    let stored = false;
    const r = await take(k, w.root, st, { deps: {
      now: () => (stored ? Date.parse('2026-10-12T01:30:00Z') : Date.parse('2026-10-11T23:00:00Z')),
      uploadChunks: async (d, batch) => { const res = await real(d, batch); for (const n of res.lockedUntil.keys()) res.lockedUntil.set(n, longLock); stored = true; return res; },
    } });
    assert.equal(r.ok, false); assert.equal(r.newPeriod, true);
    assert.equal(st.manifests.length, 0, 'the manifest\'s key and record would name another period than its sealed context');
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('a denied folder or file spelled with an invisible character is denied: restore treats it as the plain name', async () => {
  const w = workKosmos(), k = keys(), st = store();
  try {
    fs.mkdirSync(path.join(w.root, '.git\u200b'));
    fs.writeFileSync(path.join(w.root, '.git\u200b', 'config'), 'url = https://x:TOKENISH@host/');
    fs.writeFileSync(path.join(w.root, 'agents', 'a', '.env\u00ad'), 'SECRET=1');
    const r = await take(k, w.root, st);
    assert.equal(r.ok, true, r.because);
    const m = bf.openManifest(k.member.sk, k.dev.publicKey, k.ctx, st.manifests[0].bytes);
    assert.ok(!m.files.some((x) => x.path.startsWith('.git\u200b')), 'the invisible-.git folder was stored');
    assert.ok(!m.files.some((x) => x.path === 'agents/a/.env\u00ad'), 'the invisible-.env file was stored');
    assert.ok(m.files.some((x) => x.path === 'readme.txt'), 'control');
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('a file or folder named with something shaped like a credential is skipped, and recorded under a masked name', async () => {
  const w = workKosmos(), k = keys(), st = store();
  try {
    fs.writeFileSync(path.join(w.root, 'agents', 'a', `${TOKEN}.md`), 'notes about it');
    fs.mkdirSync(path.join(w.root, 'agents', 'a', `dir-${TOKEN}`));
    fs.writeFileSync(path.join(w.root, 'agents', 'a', `dir-${TOKEN}`, 'x.md'), 'x');
    fs.writeFileSync(path.join(w.root, 'agents', 'a', 'setprovider-plan-long-ordinary-name-for-a-file.md'), 'kept');
    const r = await take(k, w.root, st);
    assert.equal(r.ok, true, r.because);
    const m = bf.openManifest(k.member.sk, k.dev.publicKey, k.ctx, st.manifests[0].bytes);
    const json = JSON.stringify(m);
    assert.ok(!json.includes(TOKEN), 'the token appears nowhere in the manifest');
    assert.equal(m.skipped.filter((x) => /shaped like a credential/.test(x.why)).length, 2);
    assert.ok(m.files.some((x) => x.path === 'agents/a/setprovider-plan-long-ordinary-name-for-a-file.md'), 'control: an ordinary long name is kept');
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('a manifest filed under another period than its context (Monday passed as it was granted) is not reported as success', async () => {
  const w = workKosmos(), k = keys(), st = store({ manifestPeriod: '2026-W42' });
  try {
    const r = await take(k, w.root, st);
    assert.equal(r.ok, false); assert.equal(r.newPeriod, true); assert.equal(r.grantSpent, true);
    assert.ok(r.added.size > 0, 'the stored chunks are returned');
    assert.equal(r.chargedPeriod, '2026-W42', 'kosmos#12032: names the week the coordinator charged');
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('a clock reading no Date can hold is a plain failure', async () => {
  const w = workKosmos(), k = keys(), st = store();
  try {
    const r = await take(k, w.root, st, { deps: { now: () => 9e15 } });
    assert.equal(r.ok, false); assert.match(r.because, /clock/); assert.equal(st.batches.length, 0);
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('a naming key id that is not this naming key\'s is refused before anything is read', async () => {
  const w = workKosmos(), k = keys(), st = store();
  try {
    const stale = require('./backupkeys').namingKeyId(crypto.randomBytes(32));   // last period's, say
    const { f, opened } = spyFs();
    const r = await take(k, w.root, st, { input: { namingKeyId: stale }, deps: { fs: f } });
    assert.equal(r.ok, false); assert.match(r.because, /naming key id/);
    assert.equal(st.batches.length, 0); assert.equal(opened.length, 0);
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('two grants in one run naming different buckets, with no index, fail without staleIndex (there is none to drop)', async () => {
  const w = workKosmos(), k = keys();
  try {
    let i = 0;
    const st = store();
    const real = st.uploadChunks;
    const r = await take(k, w.root, st, { deps: { batchBytes: 1, uploadChunks: async (d, batch) => { const res = await real(d, batch); if (++i === 2) res.bucket = 'bucket2/'; return res; } } });
    assert.equal(r.ok, false); assert.match(r.because, /two grants in one snapshot/); assert.equal(r.staleIndex, undefined);
    assert.equal(r.bucket, 'bucket2/');
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('with every chunk reused, a manifest grant in another bucket is a stale index (nothing uploaded to show it)', async () => {
  const w = workKosmos(), k = keys(), st = store();
  try {
    const first = await take(k, w.root, st);
    assert.equal(first.ok, true, first.because);
    const k2 = Object.assign({}, k, { ctx: Object.assign({}, k.ctx, { snapshot: 's2' }) });
    const st2 = store({ manifestAnswer: { ok: false, otherBucket: true, grantSpent: true, because: 'the manifest grant names another bucket' } });
    const r = await take(k2, w.root, st2, { input: { index: first.added, bucket: first.bucket } });
    assert.equal(r.ok, false); assert.equal(st2.batches.length, 0, 'every chunk was reused');
    assert.equal(r.staleIndex, true); assert.equal(r.grantSpent, true);
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('a token split across a folder and a file name is caught on the whole path, and recorded masked', async () => {
  const w = workKosmos(), k = keys(), st = store();
  try {
    const head = TOKEN.slice(0, 20), tail = TOKEN.slice(20);
    fs.mkdirSync(path.join(w.root, 'agents', 'a', head));
    fs.writeFileSync(path.join(w.root, 'agents', 'a', head, tail), 'x');
    const r = await take(k, w.root, st);
    assert.equal(r.ok, true, r.because);
    const m = bf.openManifest(k.member.sk, k.dev.publicKey, k.ctx, st.manifests[0].bytes);
    assert.ok(!JSON.stringify(m).includes(TOKEN), 'the joined token appears nowhere in the manifest');
    assert.ok(m.skipped.some((x) => /path holding something shaped like a credential/.test(x.why)));
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('a chunk granted a lock shorter than this snapshot\'s manifest would get fails the run before the manifest', async () => {
  const w = workKosmos(), k = keys(), st = store();
  try {
    const real = st.uploadChunks;
    const r = await take(k, w.root, st, { deps: { uploadChunks: async (d, b) => { const res = await real(d, b); for (const n of res.lockedUntil.keys()) res.lockedUntil.set(n, NOW + 29 * 86400 * 1000); return res; } } });
    assert.equal(r.ok, false); assert.match(r.because, /locked for less time/); assert.equal(st.manifests.length, 0);
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('a manifest grant in another bucket on a run with no index hands back no chunks to keep (they are in the abandoned bucket)', async () => {
  const w = workKosmos(), k = keys(), st = store({ manifestAnswer: { ok: false, otherBucket: true, grantSpent: true, because: 'another bucket' } });
  try {
    const r = await take(k, w.root, st);
    assert.equal(r.ok, false); assert.equal(r.added.size, 0); assert.equal(r.grantSpent, true);
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('a token split across three folder levels is caught, and the manifest holds no part of the joined token', async () => {
  const w = workKosmos(), k = keys(), st = store();
  try {
    // Cut so that no PAIR of these fires a specific kind (measured: ghp_ | 16 | the rest); only all three joined do.
    const [a, b, c] = [TOKEN.slice(0, 4), TOKEN.slice(4, 20), TOKEN.slice(20)];
    fs.mkdirSync(path.join(w.root, 'agents', 'a', a, b), { recursive: true });
    fs.writeFileSync(path.join(w.root, 'agents', 'a', a, b, c), 'x');
    const r = await take(k, w.root, st);
    assert.equal(r.ok, true, r.because);
    const m = bf.openManifest(k.member.sk, k.dev.publicKey, k.ctx, st.manifests[0].bytes);
    assert.ok(!JSON.stringify(m).includes(a + b + c));
    assert.ok(m.skipped.some((x) => x.path === 'agents/a/\u2022\u2022\u2022\u2022' && /credential/.test(x.why)), JSON.stringify(m.skipped.filter((x) => /credential/.test(x.why))));
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('a manifest grant in another bucket on a run with an index AND new uploads hands back none of them, and drops the index', async () => {
  const w = workKosmos(), k = keys();
  try {
    const first = await take(k, w.root, store());
    assert.equal(first.ok, true, first.because);
    fs.writeFileSync(path.join(w.root, 'agents', 'a', 'notes.md'), 'changed, so one chunk is new\n');
    const k2 = Object.assign({}, k, { ctx: Object.assign({}, k.ctx, { snapshot: 's2' }) });
    const st = store({ keyFor: (key) => key.replace(/\/k(\d+)$/, '/n$1'), manifestAnswer: { ok: false, otherBucket: true, grantSpent: true, because: 'another bucket' } });
    const r = await take(k2, w.root, st, { input: { index: first.added, bucket: first.bucket } });
    assert.equal(r.ok, false); assert.ok(st.objects.size >= 1, 'a new chunk was uploaded');
    assert.equal(r.added.size, 0, 'those chunks are in the abandoned bucket'); assert.equal(r.staleIndex, true);
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('a backslash and an invisible character together still read as the denied path restore would write', { skip: NO_MAC_NAMES }, async () => {
  const w = workKosmos(), k = keys(), st = store();
  try {
    fs.writeFileSync(path.join(w.root, '.ssh\u200b\\id_rsa'), 'PRIVATE-KEY-BYTES');
    const r = await take(k, w.root, st);
    assert.equal(r.ok, true, r.because);
    const m = bf.openManifest(k.member.sk, k.dev.publicKey, k.ctx, st.manifests[0].bytes);
    assert.ok(!m.files.some((x) => x.path === '.ssh\u200b\\id_rsa'));
    for (const [name, key] of Object.entries(m.objects)) assert.ok(!bf.openVerifiedChunk(k.member.sk, k.nk, name, st.objects.get(key)).includes('PRIVATE-KEY-BYTES'));
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

/* kosmos#9265: the name judgement in the four arms above, on every host. Those arms make real files whose names
   Windows cannot hold, so they skip there; a Windows board still judges a Mac's names (a manifest a Mac took, a share,
   a synced folder). listFiles takes the file system as a seam, so here the same names come from an in-memory folder
   and nothing is written. The verdicts are the ones the four arms assert. */
function memoryFs(root, tree) {   // tree: '/'-separated Mac paths -> 'dir' or 'file'; folders are implied by their files
  const nodes = new Map([[path.join(root), { kind: 'dir', names: new Set() }]]);
  let ino = 10n;
  for (const [rel, kind] of Object.entries(tree)) {
    const segs = rel.split('/');
    for (let i = 1; i <= segs.length; i++) {
      const at = path.join(root, ...segs.slice(0, i));
      const parent = nodes.get(path.join(root, ...segs.slice(0, i - 1)));
      parent.names.add(segs[i - 1]);
      if (!nodes.has(at)) nodes.set(at, { kind: i === segs.length ? kind : 'dir', names: new Set(), ino: ino++ });
    }
  }
  const at = (p) => { const n = nodes.get(path.join(p)); if (!n) throw Object.assign(new Error('ENOENT: ' + p), { code: 'ENOENT' }); return n; };
  return {
    readdirSync: (p) => { const n = at(p); if (n.kind !== 'dir') throw Object.assign(new Error('ENOTDIR'), { code: 'ENOTDIR' }); return [...n.names].sort(); },
    lstatSync: (p) => { const n = at(p); return { dev: 1n, ino: n.ino || 1n, nlink: 1n, size: 1n, isSymbolicLink: () => false,
      isDirectory: () => n.kind === 'dir', isFile: () => n.kind === 'file' }; },
  };
}

test('kosmos#9265: the names the four arms above make are judged the same on every host, from an in-memory folder', async () => {
  const root = path.join(os.tmpdir(), 'mem-9265-never-written');
  // Arm 1: names restore cannot write, and two names restore treats as one.
  const one = await snap.listFiles(root, memoryFs(root, { 'agents/a/aux.c': 'file', 'agents/a/a:b.txt': 'file',
    'agents/a/trailing.txt ': 'file', 'agents/a/Icon\r': 'file', 'q/r.txt': 'file', 'q\\r.txt': 'file', 'agents/a/ok.txt': 'file' }));
  const why1 = Object.fromEntries(one.skipped.map((x) => [x.path, x.why]));
  for (const n of ['aux.c', 'a:b.txt', 'trailing.txt ', 'Icon\r']) assert.match(why1[`agents/a/${n}`] || '', /restore cannot write it/, JSON.stringify(n));
  const qs = ['q/r.txt', 'q\\r.txt'];
  assert.equal(qs.filter((p) => one.files.some((x) => x.path === p)).length, 1, 'exactly one of two colliding names is kept');
  assert.ok(qs.some((p) => /restore would refuse it beside/.test(why1[p] || '')), 'the other is named');
  assert.ok(one.files.some((x) => x.path === 'agents/a/ok.txt'), 'CONTROL: an ordinary name is kept, so the folder really was walked');
  // Arm 2: a file whose name is another entry's folder, to restore.
  const two = await snap.listFiles(root, memoryFs(root, { q: 'file', 'q\\s.txt': 'file', 'q​/r.txt': 'file' }));
  assert.deepEqual(two.files.map((x) => x.path).filter((p) => p.startsWith('q')), ['q'], 'the first in sorted order is kept, the two under it skipped');
  const why2 = Object.fromEntries(two.skipped.map((x) => [x.path, x.why]));
  for (const n of ['q\\s.txt', 'q\u200b/r.txt']) assert.match(why2[n] || '', /restore would refuse it beside/, `${JSON.stringify(n)} was seen and judged colliding, not missed`);
  // Arms 3 and 4: a Mac name with a backslash is judged as the path restore will write, invisible character or not.
  // (On Windows the deny list splits on its own separator too, so there these two show the verdict, and only the Mac
  // can show that asRestored is what reaches it.)
  const creds = ['.ssh\\id_rsa', 'secrets\\db.txt', 'x\\.npmrc', '.ssh​\\id_rsa'];
  const three = await snap.listFiles(root, memoryFs(root, Object.fromEntries(creds.concat(['plain.txt']).map((n) => [n, 'file']))));
  for (const n of creds) {
    assert.ok(!three.files.some((x) => x.path === n), `${JSON.stringify(n)} was kept`);
    const hit = three.skipped.find((x) => x.path === n);
    assert.ok(hit, `${JSON.stringify(n)} is named as skipped`);
    assert.doesNotMatch(hit.why, /could not be read|not a regular file/, `${JSON.stringify(n)} was skipped as a credential, not as unreadable: ${hit.why}`);
  }
  assert.ok(three.files.some((x) => x.path === 'plain.txt'), 'CONTROL: an ordinary name beside them is kept');
});

test('a clock past year 9999 is refused (the coordinator labels such periods differently)', async () => {
  const w = workKosmos(), k = keys(), st = store();
  try {
    const r = await take(k, w.root, st, { deps: { now: () => Date.UTC(10000, 0, 6) } });
    assert.equal(r.ok, false); assert.match(r.because, /clock/); assert.equal(r.newPeriod, undefined);
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('with this Mac\'s clock up to an hour off the coordinator\'s around Monday, a retry in the granted period succeeds', async () => {
  const w = workKosmos(), k = keys();
  try {
    const local = Date.parse('2026-10-11T23:40:00Z');   // this Mac: still W41; the coordinator is already in W42
    const st = store({ period: '2026-W42' });
    const r = await take(k, w.root, st, { deps: { now: () => local } });
    assert.equal(r.ok, false); assert.equal(r.newPeriod, true); assert.equal(r.grantedPeriod, '2026-W42');
    // The caller builds the context in the period the coordinator granted in: accepted, though the local clock says W41.
    const k2 = Object.assign({}, k, { ctx: Object.assign({}, k.ctx, { period: r.grantedPeriod, snapshot: 's2' }) });
    const st2 = store({ period: '2026-W42', manifestPeriod: '2026-W42' });
    const real = st2.uploadChunks;
    const ok = await take(k2, w.root, st2, { deps: { now: () => local, uploadChunks: async (d, b) => { const res = await real(d, b); for (const n of res.lockedUntil.keys()) res.lockedUntil.set(n, Date.parse('2026-11-18T00:15:00Z')); return res; } } });
    assert.equal(ok.ok, true, ok.because);
    // A period two weeks off is still refused.
    const far = await take(Object.assign({}, k, { ctx: Object.assign({}, k.ctx, { period: '2026-W43' }) }), w.root, store(), { deps: { now: () => local } });
    assert.equal(far.ok, false); assert.equal(far.newPeriod, true);
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('a token in a file name with an invisible character inside it is still caught (secretmask reads through them)', async () => {
  const w = workKosmos(), k = keys(), st = store();
  try {
    const name = TOKEN.slice(0, 10) + '\u200b' + TOKEN.slice(10) + '.md';
    fs.writeFileSync(path.join(w.root, 'agents', 'a', name), 'x');
    const r = await take(k, w.root, st);
    assert.equal(r.ok, true, r.because);
    const m = bf.openManifest(k.member.sk, k.dev.publicKey, k.ctx, st.manifests[0].bytes);
    const json = JSON.stringify(m);
    assert.ok(!json.includes(TOKEN.slice(10)), 'no part after the invisible character reached the manifest');
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('an index lock is measured against the CONTEXT period\'s manifest lock when the context is a neighbouring period', async () => {
  const w = workKosmos(), k = keys(), st = store();
  try {
    // Local clock just past Monday (W42); the context is W41 (within the skew). A W41 lock is enough for a W41 manifest.
    const local = Date.parse('2026-10-12T00:20:00Z');
    const idx = new Map([['a'.repeat(64), { key: `o1/acct1/1/${PERIOD}/k1`, lockedUntilMs: LOCK, memberKeyId: snap.memberKeyIdOf(k.member.pk) }]]);
    const r = await take(k, w.root, st, { input: { index: idx, bucket: 'bucket/' }, deps: { now: () => local } });
    assert.notEqual(r.staleIndex, true, `a usable index was called stale: ${r.because}`);
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('backup_quota on the manifest grant is overAllowance, not a retry, as it is on chunks', async () => {
  const w = workKosmos(), k = keys(), st = store({ manifestAnswer: { ok: false, code: 'backup_quota', retryLater: true, because: 'refused (HTTP 429, code backup_quota)' } });
  try {
    const r = await take(k, w.root, st);
    assert.equal(r.ok, false); assert.equal(r.overAllowance, true); assert.equal(r.retryLater, undefined);
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('a large walk gives the event loop turns (a timer fires during it), and an excluded folder is left out and named once', async () => {
  const w = workKosmos(), k = keys(), st = store();
  try {
    fs.mkdirSync(path.join(w.root, 'deps', 'pkg'), { recursive: true });
    for (let i = 0; i < 400; i++) fs.writeFileSync(path.join(w.root, 'deps', 'pkg', `m${i}.js`), `module.exports = ${i};\n`);
    let ticks = 0;
    const timer = setInterval(() => { ticks++; }, 5);
    const r = await take(k, w.root, st);
    clearInterval(timer);
    assert.equal(r.ok, true, r.because);
    assert.ok(ticks > 0, 'no timer fired while the snapshot ran');
    const st2 = store();
    const r2 = await take(k, w.root, st2, { input: { exclude: ['deps'] } });
    assert.equal(r2.ok, true, r2.because);
    const m = bf.openManifest(k.member.sk, k.dev.publicKey, k.ctx, st2.manifests[0].bytes);
    assert.ok(!m.files.some((x) => x.path.startsWith('deps/')));
    assert.deepEqual(m.skipped.filter((x) => x.path.startsWith('deps')).map((x) => x.path), ['deps']);
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('listing one large flat folder gives the event loop turns while it lists (not only between folders)', async () => {
  const w = workKosmos();
  try {
    fs.mkdirSync(path.join(w.root, 'flat'));
    for (let i = 0; i < 300; i++) fs.writeFileSync(path.join(w.root, 'flat', `f${i}.md`), 'x');
    // A slow lstat (0.2 ms each, busy) makes the listing take about 60 ms of synchronous work in ONE folder.
    const { f } = spyFs({ lstatSync: (real, p2, o) => { const end = Date.now() + 0.2; while (Date.now() < end) { /* busy */ } return real(p2, o); } });
    let ticks = 0;
    const timer = setInterval(() => { ticks++; }, 5);
    const l = await snap.listFiles(w.root, f);
    clearInterval(timer);
    assert.ok(l.files.length >= 300);
    assert.ok(ticks > 0, 'no timer fired while one flat folder was listed');
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('exclude matches as restore compares names: "./deps" and "Deps" both leave out deps', async () => {
  const w = workKosmos();
  try {
    fs.mkdirSync(path.join(w.root, 'deps'));
    fs.writeFileSync(path.join(w.root, 'deps', 'a.js'), 'x');
    for (const ex of ['./deps', 'Deps', 'deps/']) {
      const l = await snap.listFiles(w.root, fs, { exclude: [ex] });
      assert.ok(!l.files.some((x) => x.path.startsWith('deps/')), ex);
      assert.ok(l.skipped.some((x) => x.path === 'deps'), ex);
    }
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('a hard-linked tree is skipped in the walk, so it cannot count toward the file ceiling', async () => {
  const w = workKosmos();
  try {
    fs.mkdirSync(path.join(w.root, 'store')); fs.mkdirSync(path.join(w.root, 'nm'));
    for (let i = 0; i < 30; i++) { fs.writeFileSync(path.join(w.root, 'store', `p${i}`), String(i)); fs.linkSync(path.join(w.root, 'store', `p${i}`), path.join(w.root, 'nm', `p${i}`)); }
    const l = await snap.listFiles(w.root, fs, { maxFiles: 10 });
    assert.equal(l.over, false, 'sixty hard-linked files passed a ceiling of ten: they were counted');
    assert.equal(l.skipped.filter((x) => /more than one name/.test(x.why)).length, 60);
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('a run whose own clock crosses Monday never asks for a manifest grant, even inside the hour of skew tolerance', async () => {
  const w = workKosmos(), k = keys();
  try {
    for (const after of ['2026-10-12T00:00:05Z', '2026-10-12T00:30:00Z', '2026-10-12T01:30:00Z']) {
      const st = store();
      const real = st.uploadChunks;
      let stored = false;
      const r = await take(k, w.root, st, { deps: {
        now: () => (stored ? Date.parse(after) : NOW),
        uploadChunks: async (d, b) => { const res = await real(d, b); for (const n of res.lockedUntil.keys()) res.lockedUntil.set(n, Date.parse('2026-11-18T00:15:00Z')); stored = true; return res; },
      } });
      assert.equal(r.ok, false, after); assert.equal(r.newPeriod, true, after);
      assert.equal(st.manifests.length, 0, `${after}: a manifest grant was asked for across the boundary`);
    }
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('text over the text cap is skipped and named, never scanned; a binary of that size is scanned and stored', async () => {
  const w = workKosmos(), k = keys(), st = store();
  try {
    fs.writeFileSync(path.join(w.root, 'agents', 'a', 'big.log'), 'a log line\n'.repeat(400));          // 4,400 bytes of text
    const bin = Buffer.alloc(4400); for (let i = 0; i < bin.length; i++) bin[i] = i % 3 === 0 ? 0 : 65 + (i % 7);
    fs.writeFileSync(path.join(w.root, 'agents', 'a', 'data.bin'), bin);                              // 4,400 bytes with NULs
    const r = await take(k, w.root, st, { deps: { maxText: 4096 } });
    assert.equal(r.ok, true, r.because);
    const m = bf.openManifest(k.member.sk, k.dev.publicKey, k.ctx, st.manifests[0].bytes);
    assert.ok(m.skipped.some((x) => x.path === 'agents/a/big.log' && /text larger than/.test(x.why)));
    assert.ok(m.files.some((x) => x.path === 'agents/a/data.bin'), 'a binary of the same size is stored');
    assert.ok(m.files.some((x) => x.path === 'agents/a/notes.md'), 'control: small text is stored');
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('a name masked on its own still has its split windows checked: a second token across its folder is masked too', async () => {
  const w = workKosmos(), k = keys(), st = store();
  try {
    const other = 'ghp_' + 'Aa1Bb2Cc3Dd4Ee5Ff6Gg7Hh8Ii9Jj0KkLlMm';
    const dir = other.slice(0, 4);   // "ghp_": fires nothing alone
    fs.mkdirSync(path.join(w.root, 'agents', 'a', dir));
    fs.writeFileSync(path.join(w.root, 'agents', 'a', dir, other.slice(4) + '-' + TOKEN + '.md'), 'x');
    const r = await take(k, w.root, st);
    assert.equal(r.ok, true, r.because);
    const m = bf.openManifest(k.member.sk, k.dev.publicKey, k.ctx, st.manifests[0].bytes);
    const json = JSON.stringify(m);
    assert.ok(!json.includes(TOKEN) && !json.includes(other.slice(4)), 'neither token, nor the split one, reaches the manifest');
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

/* #5686: several named roots. A world's work is not under one folder (the default world keeps data, agents and
   projects in three places), so a snapshot can take [{ name, path, exclude? }] and store each root's files under its name. */
function threeRoots() {
  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'kbroots-')));   // kosmos#8378: .native, as trust.canonicalOnDisk is: on Windows the plain form keeps an 8.3 short name (RUNNER~1), so every sandbox folder read as a second spelling
  const roots = { data: path.join(base, 'AppSupport', 'Kosmos'), workers: path.join(base, 'work', 'workers'), projects: path.join(base, 'Kosmos', 'Projects') };
  const files = {
    data: { 'chats/direct..a.json': '{"m":["hi"]}\n', 'messages.jsonl': '{"room":"r","text":"hello"}\n' },
    workers: { 'a/notes.md': 'agent notes\n', 'a/.env': 'SECRET=1\n', 'a/deps/x.js': 'dependency\n' },
    projects: { 'site/index.html': '<p>site</p>\n' },
  };
  for (const [r, fl] of Object.entries(files)) {
    for (const [rel, body] of Object.entries(fl)) { fs.mkdirSync(path.dirname(path.join(roots[r], rel)), { recursive: true }); fs.writeFileSync(path.join(roots[r], rel), body); }
  }
  return { base, roots, files };
}
const takeRoots = (k, roots, st, deps = {}) => snap.takeSnapshot({ roots, memberPk: k.member.pk, namingKey: k.nk, namingKeyId: k.nkId, deviceKey: k.dev.privateKey, ctx: k.ctx },
  Object.assign({ now: () => NOW, uploadChunks: st.uploadChunks, uploadManifest: st.uploadManifest }, deps));

test('#5686: three named roots round-trip under their names; each root keeps its own deny-list and exclude', async () => {
  const w = threeRoots(), k = keys(), st = store();
  try {
    const r = await takeRoots(k, [{ name: 'data', path: w.roots.data }, { name: 'workers', path: w.roots.workers, exclude: ['a/deps'] }, { name: 'projects', path: w.roots.projects }], st);
    assert.equal(r.ok, true, r.because);
    const { opened, r: rr, sink } = await restoreFrom(k, st, st.manifests[0].bytes);
    assert.equal(rr.failed.length, 0);
    assert.deepEqual([...sink.committed.keys()].sort(), ['data/chats/direct..a.json', 'data/messages.jsonl', 'projects/site/index.html', 'workers/a/notes.md']);
    for (const [root, fl] of Object.entries(w.files)) {
      for (const [rel, body] of Object.entries(fl)) if (sink.committed.has(`${root}/${rel}`)) assert.equal(sink.committed.get(`${root}/${rel}`).toString(), body, `${root}/${rel}`);
    }
    const why = Object.fromEntries(opened.skipped.map((x) => [x.path, x.why]));
    assert.equal(why['workers/a/.env'], 'environment file', 'the deny-list runs inside every root, and the skip names the root');
    assert.match(why['workers/a/deps'], /settings/, 'an exclude is the root\'s own, relative to it');
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('#5686: roots that cannot be used are refused before anything is read or uploaded', async () => {
  const w = threeRoots(), k = keys();
  try {
    // A symlink to a folder inside another root: realpath resolves it there.
    const other = path.join(w.base, 'other'); fs.mkdirSync(other);
    fs.symlinkSync(w.roots.data, path.join(other, 'to-data'));
    fs.symlinkSync(w.roots.data, path.join(w.base, 'link-to-data'));
    const cases = [
      [[{ name: 'data', path: w.roots.data }, { name: 'data', path: w.roots.workers }], /repeats or contains/],
      [[{ name: 'sessions', path: w.roots.data }, { name: 'sessions/claude', path: w.roots.workers }], /repeats or contains/],
      [[{ name: 'Data', path: w.roots.data }], /lowercase/],
      [[{ name: '../x', path: w.roots.data }], /lowercase/],
      [[{ name: 'data', path: 'relative/path' }], /absolute/],
      [[{ name: 'data', path: path.join(w.base, 'missing') }], /could not be read/],
      // A root inside another, by real path: its files would be stored twice.
      [[{ name: 'all', path: w.base }, { name: 'data', path: w.roots.data }], /inside the root all/],
      // Review 1: a name restore refuses, or the deny-list skips, would store files that never come back.
      [[{ name: 'con', path: w.roots.data }], /not one every system accepts/],
      [[{ name: 'sessions/aux', path: w.roots.data }], /not one every system accepts/],
      [[{ name: 'secrets', path: w.roots.data }], /never stores/],
      [[{ name: 'xoxb-1234567890-1234567890-abcd', path: w.roots.data }], /looks like a secret/],
      [[{ name: 'sessions/glpat-a1b2c3d4e5f6g7h8i9j0', path: w.roots.data }], /looks like a secret/],
      // Review 1: nesting by the folders' identity, not their spelling.
      [[{ name: 'one', path: w.roots.data }, { name: 'two', path: w.roots.data }], /same folder/],
      [[{ name: 'one', path: w.roots.data }, { name: 'two', path: w.roots.data + '/' }], /same folder/],
      [[{ name: 'all', path: w.base }, { name: 'link', path: path.join(w.base, 'link-to-data') }], /the root link is inside the root all/],
      [[{ name: 'workers', path: w.roots.workers }, { name: 'linked', path: path.join(other, 'to-data') }, { name: 'data', path: w.roots.data }], /same folder/],
      [[], /list of folders/],
    ];
    for (const [roots, want] of cases) {
      const st = store();
      const r = await takeRoots(k, roots, st);
      assert.equal(r.ok, false, JSON.stringify(roots.map((x) => x.name)));
      assert.match(r.because, want);
      assert.equal(st.batches.length + st.manifests.length, 0, 'nothing uploaded');
    }
    const st = store();
    const both = await snap.takeSnapshot({ root: w.roots.data, roots: [{ name: 'data', path: w.roots.data }], memberPk: k.member.pk, namingKey: k.nk, namingKeyId: k.nkId, deviceKey: k.dev.privateKey, ctx: k.ctx },
      { now: () => NOW, uploadChunks: st.uploadChunks, uploadManifest: st.uploadManifest });
    assert.match(both.because, /not both/);
    // CONTROL: the same roots, correctly named and not nested, are accepted.
    const ok = await takeRoots(k, [{ name: 'data', path: w.roots.data }, { name: 'sessions-claude', path: w.roots.workers }], store());
    assert.equal(ok.ok, true, ok.because);
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('#5686 review 1: a root spelled in another case is the same folder on a case-insensitive volume, and is refused', async (t) => {
  const w = threeRoots(), k = keys();
  try {
    const upper = w.roots.data.replace(/AppSupport/, 'APPSUPPORT');
    let sameFolder = false;
    try { sameFolder = fs.statSync(upper).ino === fs.statSync(w.roots.data).ino; } catch { /* a case-sensitive volume */ }
    if (!sameFolder) { t.skip('this volume is case-sensitive: the two spellings are two folders'); return; }
    const st = store();
    const r = await takeRoots(k, [{ name: 'data', path: w.roots.data }, { name: 'again', path: upper }], st);
    assert.equal(r.ok, false);
    assert.match(r.because, /same folder/);
    assert.equal(st.batches.length + st.manifests.length, 0);
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('#5686 review 1: an unreadable root folder is named by its root name in skipped', async () => {
  const w = threeRoots(), k = keys(), st = store();
  try {
    const realFs = require('fs');
    const fakeFs = Object.assign({}, realFs, { readdirSync: (p, ...a) => { if (p === w.roots.projects) { const e = new Error('denied'); e.code = 'EACCES'; throw e; } return realFs.readdirSync(p, ...a); } });
    fakeFs.realpathSync = realFs.realpathSync; fakeFs.constants = realFs.constants;
    const r = await takeRoots(k, [{ name: 'data', path: w.roots.data }, { name: 'projects', path: w.roots.projects }], st, { fs: fakeFs });
    assert.equal(r.ok, true, r.because);
    const opened = bf.openManifest(k.member.sk, k.dev.publicKey, k.ctx, st.manifests[0].bytes);
    assert.ok(opened.skipped.some((x) => x.path === 'projects'), JSON.stringify(opened.skipped));
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('#5686 review 2: the stored order does not depend on the order the roots are listed in', async () => {
  const w = threeRoots(), k = keys();
  try {
    const order = async (rs) => {
      const st = store();
      const r = await takeRoots(k, rs, st);
      assert.equal(r.ok, true, r.because);
      return bf.openManifest(k.member.sk, k.dev.publicKey, k.ctx, st.manifests[0].bytes).files.map((f) => f.path);
    };
    const a = { name: 'data', path: w.roots.data }, b = { name: 'workers', path: w.roots.workers }, c = { name: 'projects', path: w.roots.projects };
    // data-old: '-' sorts below '/', so sorting roots by name alone would put data/... before data-old/...
    const d = { name: 'data-old', path: path.join(w.base, 'old') };
    fs.mkdirSync(d.path); fs.writeFileSync(path.join(d.path, 'x.md'), 'old\n');
    const one = await order([a, b, c, d]);
    assert.deepEqual(await order([d, c, b, a]), one);
    assert.deepEqual(one, [...one].sort(), 'sorted by stored path');
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('#5686 review 3: a root that IS a provider or credential folder keeps its parent-anchored deny rules', async () => {
  const w = threeRoots(), k = keys(), st = store();
  try {
    const claude = path.join(w.base, 'home', '.claude'), gemini = path.join(w.base, 'home', '.gemini'), ssh = path.join(w.base, 'home', '.ssh');
    for (const d of [claude, gemini, ssh]) fs.mkdirSync(path.join(d, 'projects'), { recursive: true });
    fs.writeFileSync(path.join(claude, '.credentials.json'), '{"x":1}\n');
    fs.writeFileSync(path.join(claude, 'projects', 'session.jsonl'), '{"m":"hello"}\n');
    fs.writeFileSync(path.join(gemini, 'oauth_creds.json'), '{"x":1}\n');
    fs.writeFileSync(path.join(ssh, 'config'), 'Host x\n');
    // Every file opened, to show the walk refuses these by name BEFORE anything is opened (the read's own check is only
    // the second line).
    const opened = [];
    const realFs = require('fs');
    const watchFs = Object.assign({}, realFs, { openSync: (p, ...x) => { opened.push(String(p)); return realFs.openSync(p, ...x); } });
    watchFs.realpathSync = realFs.realpathSync; watchFs.constants = realFs.constants;
    const r = await takeRoots(k, [{ name: 'sessions/claude', path: claude }, { name: 'sessions/gemini', path: gemini }, { name: 'keys', path: ssh }], st, { fs: watchFs });
    assert.equal(r.ok, true, r.because);
    assert.deepEqual(opened.filter((p) => /credentials|oauth_creds|\.ssh/.test(p)), [], 'never opened');
    assert.ok(opened.some((p) => p.endsWith('session.jsonl')), 'CONTROL: the session file was opened');
    const { sink, opened: man } = await restoreFrom(k, st, st.manifests[0].bytes);
    assert.deepEqual([...sink.committed.keys()], ['sessions/claude/projects/session.jsonl'], 'only the session is stored');
    const why = Object.fromEntries(man.skipped.map((x) => [x.path, x.why]));
    assert.match(why['sessions/claude/.credentials.json'], /sign-in/);
    assert.match(why['sessions/gemini/oauth_creds.json'], /sign-in/);
    assert.match(why['keys/config'], /credential folder/);
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('#5686 review 4: a single root is judged as before, whatever folders its real path sits in', async () => {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'kbroots-legacy-')));
  const root = path.join(base, 'secrets', 'work');
  const k = keys(), st = store();
  try {
    fs.mkdirSync(path.join(root, 'a'), { recursive: true });
    fs.writeFileSync(path.join(root, 'a', 'notes.md'), 'notes\n');
    const r = await take(k, root, st);
    assert.equal(r.ok, true, r.because);
    const { sink } = await restoreFrom(k, st, st.manifests[0].bytes);
    assert.deepEqual([...sink.committed.keys()], ['a/notes.md'], 'not skipped for sitting under a folder named secrets');
  } finally { fs.rmSync(base, { recursive: true, force: true }); }
});

test('#5686 review 6: an optional root that is gone is recorded and left out; a required one fails the snapshot', async () => {
  const w = threeRoots(), k = keys();
  try {
    const gone = path.join(w.base, 'gone');
    const st = store();
    const r = await takeRoots(k, [{ name: 'data', path: w.roots.data }, { name: 'sessions/a/claude', path: gone, optional: true }], st);
    assert.equal(r.ok, true, r.because);
    const { opened, sink } = await restoreFrom(k, st, st.manifests[0].bytes);
    assert.ok(sink.committed.has('data/messages.jsonl'));
    assert.ok(opened.skipped.some((x) => x.path === 'sessions/a/claude' && /could not be read/.test(x.why)), JSON.stringify(opened.skipped));
    // CONTROL: the same root, not optional, fails before anything is uploaded.
    const st2 = store();
    const r2 = await takeRoots(k, [{ name: 'data', path: w.roots.data }, { name: 'sessions/a/claude', path: gone }], st2);
    assert.equal(r2.ok, false);
    assert.match(r2.because, /could not be read/);
    assert.equal(st2.batches.length + st2.manifests.length, 0);
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('#5686 review 6: a path restore would refuse only once the root name is in front is skipped, never stored', async () => {
  // A path inside its root just under restore's 4096-character cap, past it with the root's name in front. No Mac path
  // is that long (PATH_MAX 1024), so the folders are a fake fs: 20 folders of 200 characters and a file.
  const w = threeRoots(), k = keys(), st = store();
  try {
    const realFs = require('fs');
    const root = w.roots.projects;
    const dir = 'd'.repeat(200), file = 'f'.repeat(69);
    const rootSt = realFs.lstatSync(root, { bigint: true });
    const depthOf = (p) => (p === root ? 0 : path.relative(root, p).split(path.sep).length);
    const fake = (kind, n) => ({ dev: rootSt.dev, ino: 1000n + BigInt(n), nlink: 1n, size: 10n,
      isDirectory: () => kind === 'd', isFile: () => kind === 'f', isSymbolicLink: () => false });
    const fakeFs = Object.assign({}, realFs, {
      readdirSync: (p, ...a) => { if (!p.startsWith(root)) return realFs.readdirSync(p, ...a); const d = depthOf(p); return d < 20 ? [dir] : [file]; },
      lstatSync: (p, ...a) => { if (!p.startsWith(root) || p === root) return realFs.lstatSync(p, ...a); const d = depthOf(p); return d <= 20 ? fake('d', d) : fake('f', d); },
    });
    fakeFs.realpathSync = realFs.realpathSync; fakeFs.statSync = realFs.statSync; fakeFs.constants = realFs.constants;
    const rel = Array(20).fill(dir).join('/') + '/' + file;
    assert.ok(rel.length <= 4096 && ('projects/' + rel).length > 4096, `inside ${rel.length}, stored ${('projects/' + rel).length}`);
    const r = await takeRoots(k, [{ name: 'data', path: w.roots.data }, { name: 'projects', path: root }], st, { fs: fakeFs });
    assert.equal(r.ok, true, r.because);
    const opened = bf.openManifest(k.member.sk, k.dev.publicKey, k.ctx, st.manifests[0].bytes);
    assert.ok(!opened.files.some((f) => f.path.startsWith('projects/')), 'never stored');
    assert.ok(opened.skipped.some((x) => x.path.startsWith('projects/ddd') && /restore would refuse/.test(x.why)), 'skipped, with the reason');
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('#5686: a root with only stores just those files, and never names the others, even in skipped', async () => {
  const w = threeRoots(), k = keys(), st = store();
  try {
    const shared = path.join(w.base, 'shared');
    fs.mkdirSync(path.join(shared, 'd'), { recursive: true });
    fs.writeFileSync(path.join(shared, 'd', 'mine.jsonl'), 'mine\n');
    fs.writeFileSync(path.join(shared, 'd', 'theirs-leo.jsonl'), 'theirs\n');
    fs.writeFileSync(path.join(shared, 'theirs.env'), 'SECRET=1\n');   // would be named in skipped by the deny-list
    const r = await takeRoots(k, [{ name: 'data', path: w.roots.data }, { name: 'sessions/a/codex', path: shared, only: ['d/mine.jsonl'] }], st);
    assert.equal(r.ok, true, r.because);
    const { opened, sink } = await restoreFrom(k, st, st.manifests[0].bytes);
    assert.deepEqual([...sink.committed.keys()].filter((p) => p.startsWith('sessions/')), ['sessions/a/codex/d/mine.jsonl']);
    assert.ok(!JSON.stringify(opened.skipped).includes('theirs'), JSON.stringify(opened.skipped));
    // CONTROL: without only, the same root stores the other file and names the .env.
    const st2 = store();
    await takeRoots(k, [{ name: 'sessions/a/codex', path: shared }], st2);
    const o2 = await restoreFrom(k, st2, st2.manifests[0].bytes);
    assert.ok(o2.sink.committed.has('sessions/a/codex/d/theirs-leo.jsonl'));
    assert.ok(JSON.stringify(o2.opened.skipped).includes('theirs.env'));
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('#5686: sessionsFor\'s roots feed takeSnapshot: one agent\'s sessions stored, another\'s and the sign-ins never', async () => {
  const w = threeRoots(), k = keys(), st = store();
  const sess = require('./backupsessions');
  try {
    const agent = path.join(w.roots.workers, 'a'), other = path.join(w.roots.workers, 'b');
    fs.mkdirSync(other, { recursive: true });
    const home = path.join(w.base, 'home'), claude = path.join(home, '.claude'), codex = path.join(home, '.codex');
    const put = (p, body) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, body); };
    const tr = (cwd) => `{"type":"user","cwd":${JSON.stringify(cwd)}}\n`;
    put(path.join(claude, 'projects', sess.flatten(agent), 'x.jsonl'), tr(agent));
    put(path.join(claude, 'projects', sess.flatten(other), 'y.jsonl'), tr(other));
    put(path.join(claude, '.credentials.json'), '{"t":1}\n');
    const roll = (n, cwd) => put(path.join(codex, 'sessions', '2026', '10', '09', n), JSON.stringify({ type: 'session_meta', payload: { cwd } }) + '\n');
    roll('rollout-1.jsonl', agent); roll('rollout-2.jsonl', other);
    put(path.join(codex, 'auth.json'), '{"t":1}\n');
    const roots = [{ name: 'workers', path: w.roots.workers }, ...sess.sessionsFor(agent, { id: 'a', claudeRoots: [claude], codexHome: codex })];
    const r = await takeRoots(k, roots, st);
    assert.equal(r.ok, true, r.because);
    const { sink, opened } = await restoreFrom(k, st, st.manifests[0].bytes);
    assert.deepEqual([...sink.committed.keys()].filter((p) => p.startsWith('sessions/')), ['sessions/a/claude/x.jsonl', 'sessions/a/codex/2026/10/09/rollout-1.jsonl']);
    assert.ok(!JSON.stringify(opened).includes('rollout-2') && !JSON.stringify(opened).includes('y.jsonl'), 'the other agent\'s files are not even named');
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('#5686 review 9: with only, other files are never counted toward the file limit nor named, and their folders not walked', async () => {
  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'kbonly-')));   // kosmos#8378: .native, as trust.canonicalOnDisk is: on Windows the plain form keeps an 8.3 short name (RUNNER~1), so every sandbox folder read as a second spelling
  try {
    const put = (rel) => { fs.mkdirSync(path.dirname(path.join(base, rel)), { recursive: true }); fs.writeFileSync(path.join(base, rel), 'x\n'); };
    for (let i = 0; i < 6; i++) put(`2026/10/0${i}/rollout-${i}.jsonl`);
    put('2026/10/09/rollout-mine.jsonl');
    put('2026/10/09/theirs.env');
    const listed = await snap.listFiles(base, fs, { only: ['2026/10/09/rollout-mine.jsonl'], maxFiles: 2 });
    assert.equal(listed.over, false, 'six foreign files did not count against a limit of two');
    assert.deepEqual(listed.files.map((f) => f.path), ['2026/10/09/rollout-mine.jsonl']);
    assert.deepEqual(listed.skipped, [], 'nothing else is named');
    // CONTROL: the same folder without only is over the limit.
    assert.equal((await snap.listFiles(base, fs, { maxFiles: 2 })).over, true);
  } finally { fs.rmSync(base, { recursive: true, force: true }); }
});

test('#5686 review 10: two agents\' sessions in one shared folder (Codex) are each stored under their own name', async () => {
  const w = threeRoots(), k = keys(), st = store();
  const sess = require('./backupsessions');
  try {
    const a = path.join(w.roots.workers, 'a'), b = path.join(w.roots.workers, 'b');
    fs.mkdirSync(b, { recursive: true });
    const codex = path.join(w.base, 'home', '.codex');
    const roll = (n, cwd) => { const p = path.join(codex, 'sessions', '2026', '10', '09', n); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, JSON.stringify({ type: 'session_meta', payload: { cwd } }) + '\n'); };
    roll('rollout-1.jsonl', a); roll('rollout-2.jsonl', b);
    const roots = [...sess.sessionsFor(a, { id: 'a', codexHome: codex }), ...sess.sessionsFor(b, { id: 'b', codexHome: codex })];
    assert.equal(roots.length, 2);
    assert.equal(roots[0].path, roots[1].path, 'one folder');
    const r = await takeRoots(k, roots, st);
    assert.equal(r.ok, true, r.because);
    const { sink } = await restoreFrom(k, st, st.manifests[0].bytes);
    assert.deepEqual([...sink.committed.keys()].sort(), ['sessions/a/codex/2026/10/09/rollout-1.jsonl', 'sessions/b/codex/2026/10/09/rollout-2.jsonl']);
    // Two roots on one folder naming the same file: refused (it would be stored twice).
    const both = await takeRoots(k, [{ name: 'x', path: roots[0].path, only: ['2026/10/09/rollout-1.jsonl'] }, { name: 'y', path: roots[0].path, only: ['2026/10/09/rollout-1.jsonl'] }], store());
    assert.match(both.because, /names a file also named by/);
    // And one folder without only beside one with: still refused as the same folder.
    const bare = await takeRoots(k, [{ name: 'x', path: roots[0].path }, { name: 'y', path: roots[0].path, only: ['2026/10/09/rollout-1.jsonl'] }], store());
    assert.match(bare.because, /same folder/);
    // Review 11: a repeat inside one root's only is not two roots naming one file.
    const rep = await takeRoots(k, [{ name: 'x', path: roots[0].path, only: ['2026/10/09/rollout-1.jsonl', '2026/10/09/rollout-1.jsonl'] }], store());
    assert.equal(rep.ok, true, rep.because);
    // Review 11: an optional root naming more files than a snapshot can list is left out and recorded, not fatal.
    const many = Array.from({ length: snap.MAX_FILES + 1 }, (_, i) => `f${i}`);
    const st3 = store();
    const big = await takeRoots(k, [{ name: 'data', path: w.roots.data }, { name: 'x', path: roots[0].path, only: many, optional: true }], st3);
    assert.equal(big.ok, true, big.because);
    assert.ok(bf.openManifest(k.member.sk, k.dev.publicKey, k.ctx, st3.manifests[0].bytes).skipped.some((x) => x.path === 'x' && /more than/.test(x.why)));
    const fatal = await takeRoots(k, [{ name: 'x', path: roots[0].path, only: many }], store());
    assert.match(fatal.because, /more than/);
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('#5686 review 12: an optional root that conflicts (one file named twice, nested, changed, refused) is left out and recorded', async () => {
  const w = threeRoots(), k = keys();
  try {
    const shared = path.join(w.base, 'shared');
    fs.mkdirSync(shared); fs.writeFileSync(path.join(shared, 'session-1.jsonl'), 'x\n');
    const nested = path.join(w.roots.workers, 'a');   // inside the required workers root
    const linkAt = path.join(w.base, 'via-link');
    fs.symlinkSync(shared, linkAt);                  // its real path is not the path given
    const st = store();
    const r = await takeRoots(k, [
      { name: 'data', path: w.roots.data },
      { name: 'workers', path: w.roots.workers },
      { name: 'sessions/a/gemini', path: shared, only: ['session-1.jsonl'], optional: true },
      { name: 'sessions/b/gemini', path: shared, only: ['session-1.jsonl'], optional: true },
      // Review 13: a third claimant of the same file is left out too.
      { name: 'sessions/f/gemini', path: shared, only: ['session-1.jsonl'], optional: true },
      { name: 'sessions/c/claude', path: nested, only: ['notes.md'], optional: true },
      { name: 'sessions/d/codex', path: linkAt, only: ['session-1.jsonl'], optional: true },
      { name: 'sessions/e/claude', refused: 'a session folder that is a link', optional: true },
    ], st);
    assert.equal(r.ok, true, r.because);
    const { opened, sink } = await restoreFrom(k, st, st.manifests[0].bytes);
    assert.ok(![...sink.committed.keys()].some((p) => p.startsWith('sessions/')), 'none of the conflicting session roots stored');
    assert.ok(sink.committed.has('workers/a/notes.md'), 'the required root is untouched');
    const why = Object.fromEntries(opened.skipped.map((x) => [x.path, x.why]));
    assert.match(why['sessions/a/gemini'], /names a file also named by/);
    assert.match(why['sessions/b/gemini'], /names a file also named by/);
    assert.match(why['sessions/f/gemini'], /names a file also named by/);
    assert.match(why['sessions/c/claude'], /inside the root workers/);
    assert.match(why['sessions/d/codex'], /changed after it was chosen/);
    assert.equal(why['sessions/e/claude'], 'a session folder that is a link');
    // CONTROL: the same conflicts between REQUIRED roots fail the snapshot.
    const req = await takeRoots(k, [{ name: 'workers', path: w.roots.workers }, { name: 'sessions/c/claude', path: nested, only: ['notes.md'] }], store());
    assert.equal(req.ok, false);
    assert.match(req.because, /inside/);
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('#5686 review 14: an optional root that would push the snapshot past its limits is left out; the required data is stored', async () => {
  const w = threeRoots(), k = keys();
  try {
    const big = path.join(w.base, 'sessions-big');
    fs.mkdirSync(big);
    for (let i = 0; i < 400; i++) fs.writeFileSync(path.join(big, `s${String(i).padStart(3, '0')}.jsonl`), `{"n":${i}}\n`);
    const required = [{ name: 'data', path: w.roots.data }, { name: 'workers', path: w.roots.workers }];
    // The smallest manifest budget (doubling) the required roots fit under.
    let budget = 1024;
    for (; budget < 2 ** 26; budget *= 2) if ((await takeRoots(k, required, store(), { maxManifestJson: budget })).ok) break;
    const st = store();
    const r = await takeRoots(k, [...required, { name: 'sessions/a/claude', path: big, optional: true }], st, { maxManifestJson: budget });
    assert.equal(r.ok, true, r.because);
    const { sink, opened } = await restoreFrom(k, st, st.manifests[0].bytes);
    assert.ok(sink.committed.has('data/messages.jsonl') && sink.committed.has('workers/a/notes.md'), 'the required data is stored');
    assert.ok(![...sink.committed.keys()].some((p) => p.startsWith('sessions/')));
    assert.ok(opened.skipped.some((x) => x.path === 'sessions/a/claude' && /too large to fit/.test(x.why)), JSON.stringify(opened.skipped.slice(0, 3)));
    // CONTROL: the same root, required, fails the snapshot as too large.
    const req = await takeRoots(k, [...required, { name: 'sessions/a/claude', path: big }], store(), { maxManifestJson: budget });
    assert.equal(req.ok, false);
    assert.ok(req.tooLarge);
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('#5686 review 14: two roots naming one shared folder in different case, each with only its own files, are both stored', async (t) => {
  const w = threeRoots(), k = keys(), st = store();
  try {
    const shared = path.join(w.base, 'Shared');
    fs.mkdirSync(shared);
    fs.writeFileSync(path.join(shared, 'a.jsonl'), 'a\n'); fs.writeFileSync(path.join(shared, 'b.jsonl'), 'b\n');
    const lower = path.join(w.base, 'shared');
    let same = false;
    try { same = fs.statSync(lower).ino === fs.statSync(shared).ino; } catch { /* case-sensitive */ }
    if (!same) { t.skip('this volume is case-sensitive'); return; }
    const r = await takeRoots(k, [{ name: 'sessions/a/claude', path: shared, only: ['a.jsonl'], optional: true }, { name: 'sessions/b/claude', path: lower, only: ['b.jsonl'], optional: true }], st);
    assert.equal(r.ok, true, r.because);
    const { sink } = await restoreFrom(k, st, st.manifests[0].bytes);
    assert.deepEqual([...sink.committed.keys()].sort(), ['sessions/a/claude/a.jsonl', 'sessions/b/claude/b.jsonl']);
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('#5686 review 15: optional roots never fail the snapshot: too many, a bad name, a repeated or nesting name are recorded', async () => {
  const w = threeRoots(), k = keys();
  try {
    const extra = Array.from({ length: 70 }, (_, i) => ({ name: `sessions/agent${i}/claude`, path: path.join(w.base, `gone${i}`), optional: true }));
    const st = store();
    const r = await takeRoots(k, [
      { name: 'data', path: w.roots.data }, { name: 'workers', path: w.roots.workers },
      ...extra,
      { name: 'Bad Name', path: w.roots.projects, optional: true },
      { name: 'sessions/agent1/claude', path: w.roots.projects, optional: true },   // repeats one above
      { name: 'data/inner', path: w.roots.projects, optional: true },               // nests under a required root's name
    ], st);
    assert.equal(r.ok, true, r.because);
    const { sink, opened } = await restoreFrom(k, st, st.manifests[0].bytes);
    assert.ok(sink.committed.has('data/messages.jsonl') && sink.committed.has('workers/a/notes.md'));
    assert.ok(![...sink.committed.keys()].some((p) => p.startsWith('projects/') || p.startsWith('data/inner')), 'none of the bad optional roots stored');
    const reasons = opened.skipped.map((x) => `${x.path}: ${x.why}`);
    assert.ok(reasons.some((x) => x.startsWith('a session folder: ') && /lowercase/.test(x)), 'a bad name is recorded under a fixed label');
    assert.ok(reasons.some((x) => /repeats or contains/.test(x)), JSON.stringify(reasons.slice(-4)));
    assert.ok(!reasons.some((x) => x.startsWith('Bad Name')), 'the bad name itself never reaches the manifest');
    // CONTROL: the same bad name on a required root fails the snapshot.
    const req = await takeRoots(k, [{ name: 'data', path: w.roots.data }, { name: 'Bad Name', path: w.roots.projects }], store());
    assert.equal(req.ok, false);
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('#5686 review 16: an optional root whose SKIPS would push the manifest past its budget is left out, not fatal', async () => {
  const w = threeRoots(), k = keys();
  try {
    const noisy = path.join(w.base, 'noisy');
    fs.mkdirSync(noisy);
    // Nothing stored, everything skipped (and named in the manifest): 300 environment files.
    for (let i = 0; i < 300; i++) fs.writeFileSync(path.join(noisy, `a${String(i).padStart(3, '0')}.env`), 'X=1\n');
    const required = [{ name: 'data', path: w.roots.data }, { name: 'workers', path: w.roots.workers }];
    let budget = 1024;
    for (; budget < 2 ** 26; budget *= 2) if ((await takeRoots(k, required, store(), { maxManifestJson: budget })).ok) break;
    const st = store();
    const r = await takeRoots(k, [...required, { name: 'sessions/a/claude', path: noisy, optional: true }], st, { maxManifestJson: budget });
    assert.equal(r.ok, true, r.because);
    const { opened } = await restoreFrom(k, st, st.manifests[0].bytes);
    assert.ok(opened.skipped.some((x) => x.path === 'sessions/a/claude' && /too large to fit/.test(x.why)));
    assert.ok(!opened.skipped.some((x) => x.path.startsWith('sessions/a/claude/')), 'its own skips are not recorded either');
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('#5686: a file is read from its own root (a same-named file in another root is never read in its place)', async () => {
  const w = threeRoots(), k = keys(), st = store();
  try {
    fs.writeFileSync(path.join(w.roots.data, 'same.txt'), 'from data\n');
    fs.writeFileSync(path.join(w.roots.workers, 'same.txt'), 'from workers\n');
    const r = await takeRoots(k, [{ name: 'data', path: w.roots.data }, { name: 'workers', path: w.roots.workers }], st);
    assert.equal(r.ok, true, r.because);
    const { sink } = await restoreFrom(k, st, st.manifests[0].bytes);
    assert.equal(sink.committed.get('data/same.txt').toString(), 'from data\n');
    assert.equal(sink.committed.get('workers/same.txt').toString(), 'from workers\n');
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('#5744 slice 3: a grant for another key epoch reaches the snapshot result as otherEpoch (chunks and manifest)', async () => {
  const w = workKosmos(), k = keys();
  try {
    const st = store();
    const r = await take(k, w.root, st, { deps: { uploadChunks: async () => ({ ok: false, otherEpoch: 3, grantSpent: true, because: 'the grant names key epoch 3, not 1', keys: new Map(), lockedUntil: new Map(), bucket: null }) } });
    assert.equal(r.ok, false); assert.equal(r.otherEpoch, 3);
    const st2 = store({ manifestAnswer: { ok: false, otherEpoch: 4, grantSpent: true, because: 'the manifest grant names key epoch 4, not 1' } });
    const r2 = await take(k, w.root, st2);
    assert.equal(r2.ok, false); assert.equal(r2.otherEpoch, 4);
    // Control: a refusal without it carries none.
    const st3 = store({ manifestAnswer: { ok: false, grantSpent: true, because: 'no' } });
    const r3 = await take(k, w.root, st3);
    assert.equal(r3.ok, false); assert.equal('otherEpoch' in r3, false);
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('#5535: a snapshot carries its naming key, and restores with no naming key given', async () => {
  const w = workKosmos(), k = keys(), st = store();
  try {
    const r = await take(k, w.root, st);
    assert.equal(r.ok, true, r.because);
    const bytes = st.manifests[0].bytes;
    const opened = bf.openManifest(k.member.sk, k.dev.publicKey, k.ctx, bytes);
    assert.equal(opened.namingKey, k.nk.toString('base64'));
    assert.equal(opened.namingKeyId, k.nkId);
    const sink = memorySink();
    const out = await br.restoreSnapshot({ memberSk: k.member.sk, devicePubAtSnapshot: k.dev.publicKey, ctx: k.ctx, manifestObject: bytes,
      fetchChunk: (name) => st.objects.get(opened.objects[name]) || null, sink, maxTotalBytes: 2 ** 40 });
    assert.ok(out && out.restored.length > 0, JSON.stringify(out));
    assert.equal(out.failed.length, 0);
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('kosmos#7118: the manifest upload carries its snapshot id, and with it another process that knows only the coordinator\'s record can open it', async () => {
  const w = workKosmos(), k = keys(), st = store();
  try {
    const r = await take(k, w.root, st);
    assert.equal(r.ok, true, r.because);
    const sent = st.manifests[0].opts.snapshot;
    assert.equal(sent, k.ctx.snapshot, 'the uploader was handed the context\'s snapshot id');
    // What a destination knows: the org, member and epoch it asked about, the period and snapshot id the coordinator
    // recorded (the period is in the manifest's key; the snapshot is what this card adds), the member key and the
    // device key. Built from those alone, never from k.ctx.
    const known = { org: 'o1', member: 'm1', epoch: '1', period: PERIOD, snapshot: sent };
    assert.ok(bf.openManifest(k.member.sk, k.dev.publicKey, known, st.manifests[0].bytes), 'opens from the coordinator\'s record');
    // CONTROL: the same, with a snapshot id the coordinator did not record, does not open (it is part of the context).
    const wrong = Object.assign({}, known, { snapshot: 's-00000000' });
    assert.equal(bf.openManifest(k.member.sk, k.dev.publicKey, wrong, st.manifests[0].bytes), null);
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('kosmos#7156: an index entry stored under another key epoch is a stale index, so the chunks are sealed and stored again (option a)', async () => {
  const w = workKosmos(), k = keys(), st = store();
  try {
    const first = await take(k, w.root, st);
    assert.equal(first.ok, true, first.because);
    assert.ok(first.added.size > 0);
    for (const e of first.added.values()) assert.match(e.key, /^o1\/acct1\/1\//, 'fixture: the first run is under epoch 1');
    // The same member key under epoch 2 (the invariant that a registered key never changes epoch is the coordinator's
    // and backupmemberkey's; this snapshot does not lean on it).
    const ctx2 = Object.assign({}, k.ctx, { epoch: '2', snapshot: 's-' + crypto.randomBytes(4).toString('hex') });
    const r = await take(k, w.root, st, { input: { ctx: ctx2, index: first.added, bucket: first.bucket } });
    assert.equal(r.ok, false, 'a snapshot under epoch 2 named chunks stored under epoch 1');
    assert.equal(r.staleIndex, true);
    assert.match(r.because, /another key epoch/);
    // CONTROL: the same index under its own epoch is used as before.
    const again = await take(k, w.root, st, { input: { index: first.added, bucket: first.bucket } });
    assert.equal(again.ok, true, again.because);
    assert.equal(again.staleIndex, undefined);
    // Review 2, the recovery: withRun drops a stale index, so the next epoch-2 run seals and stores everything under /2/.
    const dropped = require('./backupstate').withRun(
      { periods: [] }, { label: PERIOD, namingKey: k.nk, bucket: first.bucket, index: first.added }, r);
    const kept = dropped.periods && dropped.periods.length ? dropped.periods[dropped.periods.length - 1].index : null;
    assert.ok(kept instanceof Map && kept.size === 0, 'withRun kept entries after a stale index (review 3: an empty index, exactly)');
    // A store granting under epoch 2, as the coordinator does for an epoch-2 key (the fake hands out its own epoch).
    const st2 = store({ epoch: '2' });
    const next = await take(k, w.root, st2, { input: { ctx: Object.assign({}, ctx2, { snapshot: 's-' + crypto.randomBytes(4).toString('hex') }), index: kept, bucket: dropped.periods[dropped.periods.length - 1].bucket || first.bucket } });
    assert.equal(next.ok, true, JSON.stringify(next.because || next));
    assert.ok(next.added.size > 0 && [...next.added.values()].every((e) => /^o1\/acct1\/2\//.test(e.key)), 'the re-seal left a chunk outside epoch 2');
    // The first (epoch 1) snapshot still restores: nothing it names was touched.
    const { r: rr, sink } = await restoreFrom(k, st, st.manifests[0].bytes);
    assert.equal(rr.failed.length, 0, JSON.stringify(rr.failed).slice(0, 300));
    assert.ok(sink.committed.size > 0, 'the epoch-1 snapshot restored nothing');
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

// A timeout, so a worker left running or a timer left armed (which would hold the process open) fails the test rather
// than hanging the file.
test('#7746: the manifest sealed in a worker opens to the same manifest; a worker that cannot start seals here; a seal error is the same', { timeout: 60000 }, async () => {
  const k = keys();
  const objects = {}, files = [];
  for (let i = 0; i < 3000; i++) { const n = crypto.createHash('sha256').update('c' + i).digest('hex'); objects[n] = `o1/acct1/1/${k.ctx.period}/${n}`; files.push({ path: `D/f${i}.txt`, size: 10 + i, chunks: [n] }); }
  const manifest = { format: 1, takenAt: new Date(NOW).toISOString(), files, objects, redacted: [], skipped: [], skippedNotListed: 0 };
  const pub = crypto.createPublicKey(k.dev.privateKey);
  const here = bf.openManifest(k.member.sk, pub, k.ctx, bf.sealManifest(k.member.pk, k.dev.privateKey, k.ctx, manifest));
  const paths = [];
  const report = (how, why) => paths.push(why ? `${how} ${why}` : how);
  // The real worker, kept alive after it answers (an interval), so only sealOffThread ending it ends it. The exit is
  // watched from the moment the worker is made, so an exit before the seal returns is not missed.
  const lingering = path.join(os.tmpdir(), `lingering-seal-worker-${process.pid}.js`);
  fs.writeFileSync(lingering, `require(${JSON.stringify(path.join(__dirname, 'backupseal-worker.js'))}); setInterval(() => {}, 1000);\n`);
  let w1 = null, w1exit = null, there;
  try {
    there = bf.openManifest(k.member.sk, pub, k.ctx, await snap.sealOffThread(k.member.pk, k.dev.privateKey, k.ctx, manifest, { report, workerFile: lingering, onWorker: (w) => { w1 = w; w1exit = new Promise((r) => w.once('exit', () => r(true))); } }));
  } finally { fs.rmSync(lingering, { force: true }); }
  const w1ended = await Promise.race([w1exit, new Promise((r) => setTimeout(() => r(false), 5000).unref())]);
  if (!w1ended) await w1.terminate();   // so a failure here fails, rather than holding the file open
  assert.equal(w1ended, true, 'the worker that answered was ended');
  assert.ok(here && there);
  assert.deepStrictEqual(there, here);
  assert.deepEqual(paths, ['worker'], 'sealed in the worker, not by the fallback');
  // A worker that cannot start (its file is missing): sealed here instead, and it still opens.
  const fallback = await snap.sealOffThread(k.member.pk, k.dev.privateKey, k.ctx, manifest, { report, workerFile: path.join(os.tmpdir(), 'no-such-backupseal-worker.js') });
  assert.deepStrictEqual(bf.openManifest(k.member.sk, pub, k.ctx, fallback), here);
  assert.equal(paths[paths.length - 1], 'here worker-ended', 'a missing file starts a worker that fails, it does not throw at start');
  // A worker that never answers: after the wait, sealed here, and the worker is ended.
  const silent = path.join(os.tmpdir(), `silent-seal-worker-${process.pid}.js`);
  fs.writeFileSync(silent, "require('node:worker_threads').parentPort.on('message', () => {});\n");
  try {
    let worker = null, workerExit = null;
    const late = await snap.sealOffThread(k.member.pk, k.dev.privateKey, k.ctx, manifest, { report, workerFile: silent, waitMs: 300, onWorker: (w) => { worker = w; workerExit = new Promise((r) => w.once('exit', () => r(true))); } });
    assert.deepStrictEqual(bf.openManifest(k.member.sk, pub, k.ctx, late), here);
    assert.equal(paths[paths.length - 1], 'here no-answer');
    // The worker that never answered is ended, not left running.
    const ended = await Promise.race([workerExit, new Promise((r) => setTimeout(() => r(false), 5000).unref())]);
    if (!ended) await worker.terminate();   // so a failure here fails, rather than holding the file open
    assert.equal(ended, true, 'the silent worker was ended');
  } finally { fs.rmSync(silent, { force: true }); }
  // A manifest the seal refuses: the worker's refusal carries the same message as a seal here.
  let mine; try { bf.sealManifest(k.member.pk, k.dev.privateKey, k.ctx, [1]); } catch (err) { mine = err.message; }
  const before = paths.length;
  await assert.rejects(snap.sealOffThread(k.member.pk, k.dev.privateKey, k.ctx, [1], { report }), (err) => err.message === mine);
  assert.deepEqual(paths.slice(before), ['worker'], 'refused by the worker itself');
  // Values JSON.stringify would quietly rewrite (and a BigInt it throws on) are not handed to the worker: the seal here
  // refuses each, with the same message as ever, so this content stays a loud failure. (Not covered, see the replacer's
  // comment: an array's extra properties, symbol keys and hidden properties, which JSON.stringify drops.)
  for (const bad of [{ b: undefined }, { a: -0 }, { a: NaN }, { a: new Date(0) }, { n: 1n }, { a: [1, undefined] }, { a: { toJSON() { return 1; } } }]) {
    let theirs; try { bf.sealManifest(k.member.pk, k.dev.privateKey, k.ctx, bad); } catch (err) { theirs = err.message; }
    assert.ok(theirs, `premise: the seal here refuses ${String(Object.keys(bad))}`);
    const b2 = paths.length;
    await assert.rejects(snap.sealOffThread(k.member.pk, k.dev.privateKey, k.ctx, bad, { report }), (err) => err.message === theirs);
    assert.deepEqual(paths.slice(b2), ['here not-sent']);
  }
  // A member key that is not bytes is not handed over.
  const b3 = paths.length;
  await assert.rejects(snap.sealOffThread('not-bytes', k.dev.privateKey, k.ctx, manifest, { report }));
  assert.deepEqual(paths.slice(b3), ['here not-sent']);
  // A worker that answers a failure that is not the seal refusing: sealed here, and reported as here.
  const failing = path.join(os.tmpdir(), `failing-seal-worker-${process.pid}.js`);
  fs.writeFileSync(failing, "require('node:worker_threads').parentPort.once('message', () => require('node:worker_threads').parentPort.postMessage({ ok: false }));\n");
  try {
    const out = await snap.sealOffThread(k.member.pk, k.dev.privateKey, k.ctx, manifest, { report, workerFile: failing });
    assert.deepStrictEqual(bf.openManifest(k.member.sk, pub, k.ctx, out), here);
    assert.equal(paths[paths.length - 1], 'here worker-ended');
  } finally { fs.rmSync(failing, { force: true }); }
  // A worker that ends without answering (exits on its message): sealed here at once, well inside the wait.
  const quits = path.join(os.tmpdir(), `quitting-seal-worker-${process.pid}.js`);
  fs.writeFileSync(quits, "require('node:worker_threads').parentPort.once('message', () => process.exit(0));\n");
  try {
    const t0 = Date.now();
    const out = await snap.sealOffThread(k.member.pk, k.dev.privateKey, k.ctx, manifest, { report, workerFile: quits, waitMs: 60000 });
    assert.deepStrictEqual(bf.openManifest(k.member.sk, pub, k.ctx, out), here);
    assert.equal(paths[paths.length - 1], 'here worker-ended');
    assert.ok(Date.now() - t0 < 30000, 'not left to the wait');
  } finally { fs.rmSync(quits, { force: true }); }
});

test('#7746: a snapshot sealed by the worker says nothing; one sealed here says sealedInProcess and why', async () => {
  const w = workKosmos(), k = keys();
  try {
    const st = store();
    const r = await take(k, w.root, st);
    assert.equal(r.ok, true, r.because);
    assert.equal('sealedInProcess' in r, false);
    const st2 = store();
    const k2 = Object.assign({}, k, { ctx: Object.assign({}, k.ctx, { snapshot: 's2' }) });
    const r2 = await take(k2, w.root, st2, { deps: { sealWorkerFile: path.join(os.tmpdir(), 'no-such-backupseal-worker.js') } });
    assert.equal(r2.ok, true, r2.because);
    assert.equal(r2.sealedInProcess, 'worker-ended');
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('kosmos#10544 slice (i): with a pool key, the same files get the same pool names in two weeks, under two weekly keys', async () => {
  const w = workKosmos(), poolKey = crypto.randomBytes(32);
  const { chunkName } = require('./backupformat');
  try {
    const week1 = keys(), week2 = keys();
    const a = await take(week1, w.root, store(), { input: { poolNamingKey: poolKey } });
    const b = await take(week2, w.root, store(), { input: { poolNamingKey: poolKey } });
    assert.equal(a.ok, true, a.because);
    assert.equal(b.ok, true, b.because);
    assert.ok(a.poolNames.length >= 5, 'every chunk has a pool name');
    assert.deepEqual([...a.poolNames].sort(), [...b.poolNames].sort(), 'same files, same pool names, whatever the week');
    const weekly1 = [...a.added.keys()], weekly2 = new Set(b.added.keys());
    assert.equal(weekly1.some((n) => weekly2.has(n)), false, 'control: the weekly names differ between the weeks');
    assert.equal(weekly1.some((n) => a.poolNames.includes(n)), false, 'a pool name is not the weekly name');
    // A second run in week 2 that reuses every chunk still names each one in the pool (review 2: a reused chunk is named too).
    const st2 = store();
    const b1 = await take(week2, w.root, st2, { input: { poolNamingKey: poolKey } });
    const b2 = await take(Object.assign({}, week2, { ctx: Object.assign({}, week2.ctx, { snapshot: 's-again' }) }), w.root, st2, { input: { poolNamingKey: poolKey, index: b1.added, bucket: b1.bucket } });
    assert.equal(b2.ok, true, b2.because);
    assert.ok(b2.reused >= 5, 'control: the chunks were reused, not uploaded again');
    assert.equal(b2.uploaded, 0);
    assert.deepEqual([...b2.poolNames].sort(), [...a.poolNames].sort());
    // A one-chunk file's pool name is the HMAC of its bytes under the pool key.
    assert.ok(a.poolNames.includes(chunkName(poolKey, w.files['agents/a/notes.md'])));
    // Without a pool key there are no pool names; a pool key that is not 32 bytes is refused before anything is spent.
    const c = await take(keys(), w.root, store());
    assert.equal('poolNames' in c, false);
    const d = await take(keys(), w.root, store(), { input: { poolNamingKey: Buffer.alloc(16) } });
    assert.equal(d.ok, false);
    assert.match(d.because, /pool naming key must be a 32-byte Buffer/);
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

/* kosmos#12032: a run whose tree is unchanged since the period's last COMPLETED manifest seals nothing and asks for no grant. */
test('#12032: an unchanged tree asks for no second manifest; a change, a new epoch or another member key does', async () => {
  const w = workKosmos(), k = keys(), st = store();
  try {
    const first = await take(k, w.root, st);
    assert.equal(first.ok, true, first.because);
    assert.match(first.sealedHash, /^[0-9a-f]{64}$/);
    assert.equal(first.manifestAsks, 0, 'the test store does not count; backupupload does (its own test)');
    const again = (ctx, extra = {}) => take(Object.assign({}, k, { ctx: Object.assign({}, k.ctx, ctx) }, extra.k || {}), w.root, st,
      { input: Object.assign({ index: first.added, bucket: first.bucket, lastSealed: first.sealedHash }, extra.input || {}) });
    const same = await again({ snapshot: 's2' });
    assert.equal(same.ok, true, same.because);
    assert.equal(same.unchanged, true);
    assert.equal(st.manifests.length, 1, 'no second grant for an unchanged tree');
    assert.equal(same.sealedHash, first.sealedHash);
    const noSealed = await again({ snapshot: 's3' }, { input: { lastSealed: undefined } });
    assert.equal(noSealed.unchanged, undefined, 'CONTROL: without a completed manifest kept, the same tree seals');
    assert.equal(st.manifests.length, 2);
    // A new epoch or member key: a fresh store and no index (an index of the old key's chunks is refused before any
    // hash, so it could not show the hash differs; review 1). Each run must SEAL, with the old hash handed in.
    const st2 = store({ epoch: '2' });
    const epoch = await take(Object.assign({}, k, { ctx: Object.assign({}, k.ctx, { snapshot: 's4', epoch: '2' }) }), w.root, st2, { input: { lastSealed: first.sealedHash } });
    assert.equal(epoch.ok, true, epoch.because);
    assert.equal(epoch.unchanged, undefined, 'a new key epoch is another manifest');
    assert.equal(st2.manifests.length, 1);
    const other = keys(), st3 = store();
    const member = await take(Object.assign({}, k, { member: other.member, ctx: Object.assign({}, k.ctx, { snapshot: 's5' }) }), w.root, st3, { input: { lastSealed: first.sealedHash } });
    assert.equal(member.ok, true, member.because);
    assert.equal(member.unchanged, undefined, 'another member key is another manifest');
    assert.equal(st3.manifests.length, 1);
    fs.writeFileSync(path.join(w.root, 'agents', 'a', 'notes.md'), 'changed for 12032\n');
    const changed = await again({ snapshot: 's6' });
    assert.equal(changed.ok, true, changed.because);
    assert.equal(changed.unchanged, undefined, 'a changed file seals');
    assert.notEqual(changed.sealedHash, first.sealedHash);
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('#12032: a failed manifest upload returns no sealedHash, so the next run seals', async () => {
  const w = workKosmos(), k = keys(), st = store({ failManifest: true });
  try {
    const r = await take(k, w.root, st);
    assert.equal(r.ok, false);
    assert.equal(r.sealedHash, undefined);
    assert.equal(r.manifestAsks, 0);
  } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
});

test('#12032: takeSnapshot returns every manifest request its upload counted, with when the first was sent, on success and failure', async () => {
  for (const [sends, fail] of [[1, false], [3, true]]) {
    const w = workKosmos(), k = keys(), st = store({ failManifest: fail });
    try {
      const uploadManifest = async (d, ...rest) => { for (let i = 0; i < sends; i++) d.onManifestAsk(); return st.uploadManifest(d, ...rest); };
      const r = await take(k, w.root, st, { deps: { uploadManifest } });
      assert.equal(r.ok, !fail, r.because);
      assert.equal(r.manifestAsks, sends);
      assert.equal(r.askedAt, NOW);
    } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
  }
});

test('#12032: a beforeManifest that could not keep the count asks for no manifest (CONTROL: true goes on)', async () => {
  for (const [answer, asked] of [[false, 0], [true, 1]]) {
    const w = workKosmos(), k = keys(), st = store();
    try {
      let calls = 0;
      const r = await take(k, w.root, st, { deps: { beforeManifest: async () => { calls++; return answer; } } });
      assert.equal(calls, 1);
      assert.equal(st.manifests.length, asked);
      assert.equal(r.ok, answer, r.because);
      if (!answer) assert.equal(r.retryLater, true);
    } finally { fs.rmSync(w.base, { recursive: true, force: true }); }
  }
});
