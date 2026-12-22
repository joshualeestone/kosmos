'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#8710 slice 3: a hand-over pack, end to end. engine/backupsnapshot.js takes it with input.handover through the
 * REAL uploaders (engine/backupupload.js, hand-over layout) to a local bucket, behind a coordinator stub in the shape of
 * kosmos-relay's /v1/mac/org/handover/grant and /manifest (slice 2). Then the successor's side opens it through the
 * real restore (engine/backuprestore.js) with only what it holds: its one-time secret key, the leaving computer's
 * device public key (the coordinator's sender_pubkey), the hand-over's own context, and the bucket's bytes.
 * Nothing leaves the machine. */
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const bf = require('./backupformat');
const { hpkeKeyPair } = require('./hpke');
const br = require('./backuprestore');
const snap = require('./backupsnapshot');
const up = require('./backupupload');
up.allowHttpForTests(true);

const HO = { id: 'ho1', prefix: 'handover/org1/ho1/' };
const iso = (ms) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');
const amzDate = (ms) => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
const md5 = (b) => crypto.createHash('md5').update(b).digest('base64');
const sha256b = (b) => crypto.createHash('sha256').update(b).digest('base64');

async function bucket() {
  const stored = new Map();
  const ctl = { manifestDown: false };   // kosmos#8738: every manifest PUT is refused (403) while set
  const srv = http.createServer((req, res) => {
    const parts = []; req.on('data', (c) => parts.push(c)); req.on('end', () => {
      const key = decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/^\/bucket\//, '');
      const body = Buffer.concat(parts);
      const sha = req.headers['x-amz-checksum-sha256'];
      if (sha !== undefined && ctl.manifestDown) { res.statusCode = 403; return res.end(''); }
      if (sha !== undefined ? sha !== sha256b(body) : req.headers['content-md5'] !== md5(body)) { res.statusCode = 400; return res.end(''); }
      if (stored.has(key)) { res.statusCode = 412; return res.end(''); }
      stored.set(key, { body, lock: req.headers['x-amz-object-lock-mode'] }); res.statusCode = 200; res.end();
    });
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  return { ctl, stored, base: `http://127.0.0.1:${srv.address().port}`, close: () => new Promise((r) => { srv.closeAllConnections(); srv.close(r); }) };
}

function coordinator(b, from) {
  let n = from || 0;   // a second coordinator on one bucket starts past the first's keys (the real one names them at random)
  const calls = [];
  const urlOf = (key, signedAt, signed) => `${b.base}/bucket/${key.split('/').map(encodeURIComponent).join('/')}?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential=AKIDTEST%2F20261119%2Fus-east-2%2Fs3%2Faws4_request&X-Amz-Date=${amzDate(signedAt)}&X-Amz-Expires=900&X-Amz-SignedHeaders=${encodeURIComponent(signed)}&X-Amz-Signature=00`;
  const macRequest = async (method, route, body) => {
    calls.push(route);
    const expMs = Date.now() + 15 * 60 * 1000, signedAt = Math.floor(expMs / 1000) * 1000 - 15 * 60 * 1000;
    if (route === up.HANDOVER_GRANT_ROUTE) {
      return { ok: true, data: { expires_at: iso(expMs), uploads: body.chunks.map((c) => { const key = `${HO.prefix}c${++n}`; return { key, url: urlOf(key, signedAt, 'content-length;content-md5;host;if-none-match'), headers: { 'content-md5': c.md5, 'if-none-match': '*' } }; }) } };
    }
    if (route === up.HANDOVER_MANIFEST_ROUTE) {
      const key = `${HO.prefix}manifest`;
      return { ok: true, data: { expires_at: iso(expMs), upload: { key, url: urlOf(key, signedAt, 'content-length;host;if-none-match;x-amz-checksum-sha256'), headers: { 'x-amz-checksum-sha256': body.sha256, 'if-none-match': '*' } } } };
    }
    return { ok: false, because: `refused (HTTP 404 on ${route})` };
  };
  return { macRequest, calls };
}

/* An agent's folder on disk, as a pack would carry it. */
function agentFolder() {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'khandover-')));
  const files = {
    'agent.json': Buffer.from(JSON.stringify({ name: 'Permit Intake Assistant', role: 'document-review-coordinator' })),
    'memory/notes.md': Buffer.from('the permit queue is checked every morning\n'),
    'memory/long.md': Buffer.from(Array.from({ length: 40000 }, (_, i) => `line ${i} of the history, ${i % 89} more\n`).join('')),
    'Files/report.txt': Buffer.from('quarterly report'),
  };
  for (const [rel, bytes] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(base, rel)), { recursive: true }); fs.writeFileSync(path.join(base, rel), bytes); }
  return { root: base, files };
}

function keys() {
  const seal = hpkeKeyPair();   // the successor's one-time key: its public half reaches the sender as seal_pub
  const nk = crypto.randomBytes(32);
  return { seal, nk, nkId: require('./backupkeys').namingKeyId(nk), dev: crypto.generateKeyPairSync('ed25519'), ctx: snap.handoverContext('org1', HO.id) };
}
const packInput = (k, root, extra) => Object.assign({ root, memberPk: k.seal.pk, namingKey: k.nk, namingKeyId: k.nkId, deviceKey: k.dev.privateKey, ctx: k.ctx, handover: HO }, extra || {});
const memorySink = () => { const committed = new Map(); return { committed, begin(p) { const parts = []; return { write(b) { parts.push(Buffer.from(b)); }, commit() { committed.set(p, Buffer.concat(parts)); }, abort() {} }; } }; };

async function openAs(memberSk, devicePub, ctx, b, manifestKey) {
  const mo = b.stored.get(manifestKey).body;
  const opened = bf.openManifest(memberSk, devicePub, ctx, mo);
  if (!opened) return { opened: null };
  const sink = memorySink();
  const r = await br.restoreSnapshot({ memberSk, devicePubAtSnapshot: devicePub, ctx, manifestObject: mo,
    fetchChunk: (name) => (b.stored.get(opened.objects[name]) || {}).body || null, sink, maxTotalBytes: 2 ** 40 });
  return { opened, r, sink };
}

test('a hand-over pack goes up unlocked under its prefix and opens on the successor with its one-time key (kosmos#8710)', async () => {
  const b = await bucket();
  const w = agentFolder();
  try {
    const k = keys();
    const c = coordinator(b);
    const r = await snap.takeSnapshot(packInput(k, w.root), { macRequest: c.macRequest, fetch, sleep: async () => {} });
    assert.equal(r.ok, true, r.because);
    assert.equal(r.manifestKey, `${HO.prefix}manifest`);
    assert.ok(b.stored.size >= 3);
    for (const [key, v] of b.stored) { assert.ok(key.startsWith(HO.prefix), key); assert.equal(v.lock, undefined, key); }
    assert.ok(c.calls.every((x) => x === up.HANDOVER_GRANT_ROUTE || x === up.HANDOVER_MANIFEST_ROUTE), c.calls.join());

    const { opened, r: rr, sink } = await openAs(k.seal.sk, k.dev.publicKey, snap.handoverContext('org1', HO.id), b, r.manifestKey);
    assert.ok(opened, 'the successor could not open the manifest');
    assert.equal(rr.failed.length, 0, JSON.stringify(rr.failed));
    for (const [rel, bytes] of Object.entries(w.files)) assert.ok(sink.committed.get(rel) && sink.committed.get(rel).equals(bytes), rel);

    // Only the successor's key opens it, and only as THIS hand-over: another hand-over's context, or another one-time
    // key, opens nothing. The leaving computer's signature is checked against the key the coordinator names.
    assert.equal(bf.openManifest(hpkeKeyPair().sk, k.dev.publicKey, k.ctx, b.stored.get(r.manifestKey).body), null);
    assert.equal(bf.openManifest(k.seal.sk, k.dev.publicKey, snap.handoverContext('org1', 'ho2'), b.stored.get(r.manifestKey).body), null);
    assert.equal(bf.openManifest(k.seal.sk, k.dev.publicKey, snap.handoverContext('org2', HO.id), b.stored.get(r.manifestKey).body), null);
    assert.equal(bf.openManifest(k.seal.sk, crypto.generateKeyPairSync('ed25519').publicKey, k.ctx, b.stored.get(r.manifestKey).body), null);
  } finally { await b.close(); fs.rmSync(w.root, { recursive: true, force: true }); }
});

test('kosmos#8738: a later try given the earlier try\'s index asks no grant for the chunks it stored, and the pack still opens', async () => {
  const b = await bucket();
  const w = agentFolder();
  try {
    const k = keys();
    const deps = (c) => ({ macRequest: c.macRequest, fetch, sleep: async () => {} });
    // Try 1 stores every chunk, then its manifest upload is refused: it fails with what it stored in `added`.
    b.ctl.manifestDown = true;
    const c1 = coordinator(b);
    const r1 = await snap.takeSnapshot(packInput(k, w.root), deps(c1));
    assert.equal(r1.ok, false);
    assert.ok(r1.added instanceof Map && r1.added.size >= 2, 'try 1 stored chunks');
    for (const [, e] of r1.added) { assert.ok(e.key.startsWith(HO.prefix), e.key); assert.equal(e.lockedUntilMs, null); }
    const grants1 = c1.calls.filter((x) => x === up.HANDOVER_GRANT_ROUTE).length;
    assert.ok(grants1 >= 1);
    b.ctl.manifestDown = false;
    const storedAfter1 = b.stored.size;

    // Try 2, the same naming key, given try 1's index and bucket: no chunk grant, only the manifest.
    const c2 = coordinator(b);
    const r2 = await snap.takeSnapshot(packInput(k, w.root, { index: r1.added, bucket: r1.bucket }), deps(c2));
    assert.equal(r2.ok, true, r2.because);
    assert.deepEqual(c2.calls, [up.HANDOVER_MANIFEST_ROUTE]);
    assert.equal(b.stored.size, storedAfter1 + 1, 'only the manifest was stored');
    const { opened, r: rr, sink } = await openAs(k.seal.sk, k.dev.publicKey, k.ctx, b, r2.manifestKey);
    assert.ok(opened);
    assert.equal(rr.failed.length, 0, JSON.stringify(rr.failed));
    for (const [rel, bytes] of Object.entries(w.files)) assert.ok(sink.committed.get(rel) && sink.committed.get(rel).equals(bytes), rel);
  } finally { await b.close(); fs.rmSync(w.root, { recursive: true, force: true }); }
});

test('kosmos#8738: CONTROL: a later try with no index asks grants for every chunk again', async () => {
  const b = await bucket();
  const w = agentFolder();
  try {
    const k = keys();
    const deps = (c) => ({ macRequest: c.macRequest, fetch, sleep: async () => {} });
    b.ctl.manifestDown = true;
    const r1 = await snap.takeSnapshot(packInput(k, w.root), deps(coordinator(b)));
    assert.equal(r1.ok, false);
    b.ctl.manifestDown = false;
    const c2 = coordinator(b, 1000);
    const r2 = await snap.takeSnapshot(packInput(k, w.root), deps(c2));
    assert.equal(r2.ok, true, r2.because);
    assert.ok(c2.calls.filter((x) => x === up.HANDOVER_GRANT_ROUTE).length >= 1, c2.calls.join());
    assert.ok(b.stored.size >= 2 * r1.added.size + 1, 'every chunk stored twice');
  } finally { await b.close(); fs.rmSync(w.root, { recursive: true, force: true }); }
});

test('a hand-over pack takes only its own context, and a backup takes no hand-over context', async () => {
  const w = agentFolder();
  try {
    const k = keys();
    const asked = [];
    const deps = { macRequest: async (m, route) => { asked.push(route); return { ok: false, because: `refused (HTTP 403 on ${route})` }; }, fetch, sleep: async () => {} };
    const cases = [
      [packInput(k, w.root, { ctx: Object.assign({}, k.ctx, { member: 'someone' }) }), /context must be its own \(member\)/],
      [packInput(k, w.root, { ctx: snap.handoverContext('org2', HO.id) }), /context must be its own \(org\)/],
      [packInput(k, w.root, { ctx: { org: 'org1', member: 'ho1', epoch: '1', period: '2026-W47', snapshot: 'ho1' } }), /context must be its own \(epoch\)/],
      [packInput(k, w.root, { handover: { id: 'ho1', prefix: 'handover/org1/ho2/' } }), /is not \{ id, prefix \}/],
      [packInput(k, w.root, { handover: { id: 'ho1', prefix: 'org1/acct1/1/2026-W47/' } }), /is not \{ id, prefix \}/],
      // The control: a hand-over's context without input.handover is a backup with no usable key epoch.
      [packInput(k, w.root, { handover: undefined }), /is not one a grant can name/],
      // kosmos#8738: a hand-over takes an index only of its own earlier chunks: under its prefix, unlocked, its member key.
      [packInput(k, w.root, { index: new Map([['a'.repeat(64), { key: `${HO.prefix}c1`, lockedUntilMs: null, memberKeyId: 'x' }]]), bucket: 'b/' }), /sealed to another member key/],
      [packInput(k, w.root, { index: new Map([['a'.repeat(64), { key: 'handover/org1/ho2/c1', lockedUntilMs: null, memberKeyId: snap.memberKeyIdOf(k.seal.pk) }]]), bucket: 'b/' }), /not under this hand-over/],
      [packInput(k, w.root, { index: new Map([['a'.repeat(64), { key: `${HO.prefix}c1`, lockedUntilMs: Date.now() + 864e5, memberKeyId: snap.memberKeyIdOf(k.seal.pk) }]]), bucket: 'b/' }), /locked, which no hand-over chunk is/],
    ];
    for (const [input, re] of cases) {
      const r = await snap.takeSnapshot(input, deps);
      assert.equal(r.ok, false, String(re));
      assert.match(r.because, re);
    }
    assert.deepEqual(asked, []);
  } finally { fs.rmSync(w.root, { recursive: true, force: true }); }
});

test('a hand-over chunk that comes back locked, or outside the prefix, is not named', async () => {
  const w = agentFolder();
  try {
    for (const [why, answer] of [
      ['locked', (key) => ({ key: `${HO.prefix}${key}`, lock: Date.now() + 33 * 86400 * 1000 })],
      ['outside', (key) => ({ key: `handover/org1/ho2/${key}`, lock: null })],
    ]) {
      const k = keys();
      let n = 0;
      const uploadChunks = async (deps, batch) => {
        const keys = new Map(), lockedUntil = new Map();
        for (const c of batch) { const a = answer(`c${++n}`); keys.set(c.name, a.key); lockedUntil.set(c.name, a.lock); }
        return { ok: true, keys, lockedUntil, bucket: '127.0.0.1/bucket/' };
      };
      const uploadManifest = async () => assert.fail('no manifest may be asked for');
      const r = await snap.takeSnapshot(packInput(k, w.root), { uploadChunks, uploadManifest });
      assert.equal(r.ok, false, why);
      assert.match(r.because, why === 'locked' ? /locked, which no hand-over chunk is/ : /not under this hand-over/);
    }
  } finally { fs.rmSync(w.root, { recursive: true, force: true }); }
});

test('kosmos#8738: a manifest whose grant was answered but whose upload failed comes back to be sent again, and opens', async () => {
  const b = await bucket();
  const w = agentFolder();
  try {
    const k = keys();
    const c = coordinator(b);
    b.ctl.manifestDown = true;
    const r = await snap.takeSnapshot(packInput(k, w.root), { macRequest: c.macRequest, fetch, sleep: async () => {} });
    assert.equal(r.ok, false);
    assert.equal(r.grantSpent, true, r.because);
    assert.ok(r.resend && Buffer.isBuffer(r.resend.bytes), 'the sealed manifest comes back');
    assert.equal(b.stored.has(`${HO.prefix}manifest`), false, 'nothing landed');
    assert.ok(r.resend.chunks.length >= 1 && r.resend.chunks.every((x) => b.stored.has(x.key) && x.lockedUntilMs === null), 'it names the stored chunks');
    // Sent again later, the same bytes, through the real uploader: it lands, and the successor opens the whole pack.
    b.ctl.manifestDown = false;
    const m = await up.uploadManifest({ macRequest: c.macRequest, fetch, sleep: async () => {} }, r.resend.bytes, { bucket: r.resend.bucket, chunks: r.resend.chunks, handover: HO });
    assert.equal(m.ok, true, m.because);
    assert.ok(b.stored.get(`${HO.prefix}manifest`).body.equals(r.resend.bytes));
    const { opened, r: rr, sink } = await openAs(k.seal.sk, k.dev.publicKey, k.ctx, b, `${HO.prefix}manifest`);
    assert.ok(opened, 'the successor could not open the kept manifest');
    assert.equal(rr.failed.length, 0, JSON.stringify(rr.failed));
    for (const [rel, bytes] of Object.entries(w.files)) assert.ok(sink.committed.get(rel) && sink.committed.get(rel).equals(bytes), rel);
    // CONTROL: a manifest grant the coordinator refused (the record is still packing) hands nothing back: a new try works.
    // (A grant whose answer was lost is not known to be unspent, so that one does keep the manifest.)
    const k2 = keys();
    const r2 = await snap.takeSnapshot(packInput(k2, w.root), { macRequest: async (mth, route, body) => (route === up.HANDOVER_MANIFEST_ROUTE ? { ok: false, status: 409, refusal: { code: 'handover_wrong_state' }, because: 'Kosmos+ refused (HTTP 409 on /v1/mac/org/handover/manifest, code handover_wrong_state)' } : c.macRequest(mth, route, body)), fetch, sleep: async () => {} });
    assert.equal(r2.ok, false);
    assert.match(r2.because, /handover\/manifest, code handover_wrong_state/, 'it failed at the manifest grant, not before');
    assert.equal(r2.resend, undefined);
    // A grant whose answer was lost (no status): it may have been granted, so the manifest is kept.
    const r3 = await snap.takeSnapshot(packInput(keys(), w.root), { macRequest: async (mth, route, body) => (route === up.HANDOVER_MANIFEST_ROUTE ? { ok: false, because: 'Kosmos+ did not answer' } : c.macRequest(mth, route, body)), fetch, sleep: async () => {} });
    assert.equal(r3.ok, false);
    assert.ok(r3.resend && Buffer.isBuffer(r3.resend.bytes), r3.because);
    // A gateway's 5xx after the coordinator granted it: kept too. A 429 is a refusal: not kept.
    const via = (answer) => snap.takeSnapshot(packInput(keys(), w.root), { macRequest: async (mth, route, body) => (route === up.HANDOVER_MANIFEST_ROUTE ? answer : c.macRequest(mth, route, body)), fetch, sleep: async () => {} });
    const r5 = await via({ ok: false, status: 504, because: 'Kosmos+ refused (HTTP 504 on /v1/mac/org/handover/manifest)' });
    assert.ok(r5.resend, r5.because);
    const r4 = await via({ ok: false, status: 429, because: 'Kosmos+ refused (HTTP 429 on /v1/mac/org/handover/manifest)' });
    assert.equal(r4.resend, undefined, r4.because);
    // A send after the first one landed: the real uploader reports S3's 412, which the sender reads as landed.
    const again = await up.uploadManifest({ macRequest: c.macRequest, fetch, sleep: async () => {} }, r.resend.bytes, { bucket: r.resend.bucket, chunks: r.resend.chunks, handover: HO });
    assert.equal(again.ok, false);
    assert.equal(again.httpStatus, 412, again.because);
  } finally { await b.close(); fs.rmSync(w.root, { recursive: true, force: true }); }
});

test('kosmos#8738: a failed manifest grant carries its refusal code and status; the tunnel\'s structured refusal wins over the sentence', async () => {
  const b = await bucket();
  const w = agentFolder();
  try {
    const c = coordinator(b);
    const via = (answer) => snap.takeSnapshot(packInput(keys(), w.root), { macRequest: async (mth, route, body) => (route === up.HANDOVER_MANIFEST_ROUTE ? answer : c.macRequest(mth, route, body)), fetch, sleep: async () => {} });
    // remote.macRequest's shape: the refusal's fields beside a sentence that names none of them.
    const rl = await via({ ok: false, because: 'Kosmos+ refused the request', refusal: { status: 429, code: 'rate_limited' } });
    assert.equal(rl.ok, false);
    assert.equal(rl.code, 'rate_limited');
    assert.equal(rl.status, 429);
    assert.equal(rl.resend, undefined, 'a refusal, not a lost answer: nothing kept');
    // A structured refusal and a sentence that disagree: the structured one decides.
    const ws = await via({ ok: false, because: 'Kosmos+ refused (HTTP 504 on /v1/mac/org/handover/manifest)', refusal: { status: 409, code: 'handover_wrong_state' } });
    assert.equal(ws.code, 'handover_wrong_state');
    assert.equal(ws.status, 409);
    assert.equal(ws.resend, undefined);
    // An older tunnel prints no structured refusal: the sentence is read, once, in the uploader.
    const old = await via({ ok: false, because: 'Kosmos+ refused (HTTP 409 on /v1/mac/org/handover/manifest, code handover_wrong_state)' });
    assert.equal(old.code, 'handover_wrong_state');
    assert.equal(old.status, 409);
    assert.equal(old.resend, undefined);
    // A structured refusal without a code (the tunnel leaves out one that fails its rule): the sentence's code is read.
    const nc = await via({ ok: false, because: 'Kosmos+ refused (HTTP 409 on /v1/mac/org/handover/manifest, code handover_wrong_state)', refusal: { status: 409, code: null } });
    assert.equal(nc.code, 'handover_wrong_state');
    assert.equal(nc.status, 409);
    // A structured refusal with a neutral sentence is a refusal, not a lost answer: no retryLater.
    const fx = await via({ ok: false, because: 'Kosmos+ refused the request', refusal: { status: 409, code: 'handover_wrong_state' } });
    assert.equal(fx.code, 'handover_wrong_state');
    assert.equal(fx.retryLater, undefined);
    assert.equal(fx.resend, undefined);
    // The chunk grant, where "too big" is answered: its refusal's code and status reach the snapshot's result too.
    const big = await snap.takeSnapshot(packInput(keys(), w.root), { macRequest: async (mth, route, body) => (route === up.HANDOVER_GRANT_ROUTE ? { ok: false, because: 'Kosmos+ refused the request', refusal: { status: 413, code: 'handover_too_big' } } : c.macRequest(mth, route, body)), fetch, sleep: async () => {} });
    assert.equal(big.ok, false);
    assert.match(big.because, /chunks could not be uploaded/, 'it failed at the chunk grant');
    assert.equal(big.code, 'handover_too_big');
    assert.equal(big.status, 413);
    assert.equal(big.retryLater, undefined);
    // An uploader given in deps that returns only a sentence: a gateway's 5xx is still read as a lost answer.
    const dep = await snap.takeSnapshot(packInput(keys(), w.root), { macRequest: c.macRequest, fetch, sleep: async () => {},
      uploadManifest: async () => ({ ok: false, because: 'Kosmos+ refused (HTTP 504 on /v1/mac/org/handover/manifest)' }) });
    assert.ok(dep.resend, dep.because);
    // A lost answer (no refusal, no status): no code or status, and the manifest is kept.
    const lost = await via({ ok: false, because: 'Kosmos+ did not answer' });
    assert.equal(lost.code, undefined);
    assert.equal(lost.status, undefined);
    assert.ok(lost.resend, lost.because);
  } finally { await b.close(); fs.rmSync(w.root, { recursive: true, force: true }); }
});
