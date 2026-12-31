/**
 * kosmos#10544: restore reads a snapshot whose chunks live in the epoch's chunk pool, <org>/<member>/<epoch>/pool/<64 hex>,
 * through read grants (engine/restorefetch.js). The coordinator is a fake that applies the read route's pool rule
 * (relay coordinator/src/content.rs, kosmos#10544 step 7): a key in the manifest's period, or a pool key of the request's
 * epoch that the manifest's recorded pool list names; anything else refuses the whole call.
 */
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { hpkeKeyPair } = require('./hpke');
const { namingKeyId } = require('./backupkeys');
const devkeyhist = require('./devkeyhist');
const snap = require('./backupsnapshot');
const fmt = require('./backupformat');
const rr = require('./restorerun');
const rf = require('./restorefetch');

const NOW = Date.parse('2026-10-08T12:00:00Z');
const PERIOD = '2026-W41';
const LOCK = Date.parse('2026-11-11T00:15:00Z');
const SNAP_ID = '20261008T115500Z-0a1b2c3d';
const GRANTED = Math.floor(NOW / 1000);
const escrow = crypto.generateKeyPairSync('ed25519');
devkeyhist.setVerifyingKeyForTests(escrow.publicKey.export({ format: 'der', type: 'spki' }).subarray(-32));

const rawPub = (k) => k.export({ format: 'der', type: 'spki' }).subarray(-32).toString('hex');
const hex64 = () => crypto.randomBytes(32).toString('hex');
const poolKey = (name, epoch = '1') => `o1/m1/${epoch}/pool/${name}`;
const CANNOT = 'this backup names a file Kosmos+ could not have stored';

function history(org, member, entries, issuedAt) {
  const msg = devkeyhist.encodeHead(org, member, entries, issuedAt);
  return { org, member, entries, issuedAt, signature: crypto.sign(null, msg, escrow.privateKey).toString('base64url') };
}

/* The store and the read route. records carry the manifest's recorded pool list (rec.pool, a Set of keys). */
function world(objects, records) {
  const calls = [];
  const issued = new Map();
  const w = {
    calls,
    grant: async (body) => {
      calls.push(JSON.parse(JSON.stringify(body)));
      const rec = records.find((r) => r.key === body.manifest);
      if (!rec) return { ok: false, because: 'manifest_unknown' };
      const inPeriod = new RegExp(`^o1/${body.member}/${body.epoch}/${rec.period}/[0-9a-f]{64}$`);
      const pooled = new RegExp(`^o1/${body.member}/${body.epoch}/pool/[0-9a-f]{64}$`);
      const ok = (k) => inPeriod.test(k) || (pooled.test(k) && rec.pool.has(k));
      if (!Array.isArray(body.keys) || body.keys.length > 500 || !body.keys.every(ok)) return { ok: false, because: 'bad_content_key' };
      const expiresAt = GRANTED + 300;
      const url = (k) => { const u = `https://store.test/${k}?sig=${calls.length}`; issued.set(u, k); return u; };
      return { ok: true, answer: { member: body.member, epoch: body.epoch, expires_at: expiresAt,
        manifest: { key: rec.key, sha256: rec.sha256, size: rec.size, url: url(rec.key) },
        objects: body.keys.map((k) => ({ key: k, url: url(k) })) } };
    },
    fetch: async (u) => {
      const k = issued.get(u);
      const b = k && objects.get(k);
      return b ? new Response(b, { status: 200 }) : new Response('', { status: 404 });
    },
  };
  return w;
}

/* A real snapshot, then its chunks moved into the pool: each chunk object is stored again under its pool key (named by
   the chunk's own name, as the pool uploads it), and the opened manifest's objects map is pointed at those keys and
   sealed again with the same device key. takeSnapshot cannot write pool keys yet (the upload slice), so the manifest is
   re-sealed here; everything restore checks (the device signature, the context, every chunk's name) is real. */
async function poolSnapshot() {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'krestorepool-')));
  const root = path.join(base, 'kosmos');
  fs.mkdirSync(path.join(root, 'agents', 'a'), { recursive: true });
  const files = {
    'agents/a/notes.md': Buffer.from('plain notes\n'),
    'agents/a/memory.md': Buffer.from(Array.from({ length: 20000 }, (_, i) => `line ${i} of a memory file\n`).join('')),
    'readme.txt': Buffer.from('hello'),
  };
  for (const [rel, b] of Object.entries(files)) fs.writeFileSync(path.join(root, rel), b);
  const member = hpkeKeyPair(), nk = crypto.randomBytes(32), dev = crypto.generateKeyPairSync('ed25519');
  const ctx = { org: 'o1', member: 'm1', epoch: '1', period: PERIOD, snapshot: SNAP_ID };
  const weekly = new Map();
  let weeklyManifest = null;
  const deps = {
    now: () => NOW,
    uploadChunks: async (d, batch) => {
      const keys = new Map(), lockedUntil = new Map();
      for (const { name, object } of batch) {
        const k = `o1/m1/1/${PERIOD}/${hex64()}`;
        weekly.set(k, Buffer.from(object)); keys.set(name, k); lockedUntil.set(name, LOCK);
      }
      return { ok: true, keys, lockedUntil, bucket: 'bucket/' };
    },
    uploadManifest: async (d, bytes) => { weeklyManifest = Buffer.from(bytes); return { ok: true, key: `o1/m1/1/${PERIOD}/${hex64()}`, lockedUntilMs: LOCK }; },
  };
  const r = await snap.takeSnapshot({ root, memberPk: member.pk, namingKey: nk, namingKeyId: namingKeyId(nk), deviceKey: dev.privateKey, ctx }, deps);
  assert.equal(r.ok, true, r.because);
  const opened = fmt.openManifest(member.sk, dev.publicKey, ctx, weeklyManifest);
  assert.ok(opened && opened.objects, 'the real manifest opens');
  const objects = new Map(), pool = new Set(), moved = {};
  for (const [name, k] of Object.entries(opened.objects)) {
    const pk = poolKey(name);
    objects.set(pk, weekly.get(k)); pool.add(pk); moved[name] = pk;
  }
  const mb = fmt.sealManifest(member.pk, dev.privateKey, ctx, Object.assign({}, opened, { objects: moved }));
  const manifestKey = `o1/m1/1/${PERIOD}/${hex64()}`;
  objects.set(manifestKey, Buffer.from(mb));
  const record = { key: manifestKey, period: PERIOD, snapshot: SNAP_ID, sha256: crypto.createHash('sha256').update(mb).digest('hex'), size: mb.length, granted_at: GRANTED, pool };
  return { base, files, member, dev, objects, record };
}

function memorySink() {
  const committed = new Map();
  return { committed, begin(p) { const parts = []; return { write(b) { parts.push(Buffer.from(b)); }, commit() { committed.set(p, Buffer.concat(parts)); }, abort() {} }; } };
}

function restoreWith(s, w, extra = {}) {
  const f = rf.readGrantFetcher({ grant: w.grant, fetch: w.fetch, now: () => NOW, sleep: () => Promise.resolve(),
    org: 'o1', member: 'm1', epoch: 1, manifest: s.record });
  const plan = extra.plan ? (keys) => extra.plan(keys, f.plan) : f.plan;
  const sink = memorySink();
  return rr.runRestore({ org: 'o1', member: 'm1', epoch: 1, manifest: s.record, memberSk: s.member.sk,
    history: history('o1', 'm1', [{ kind: 'enrol', key: rawPub(s.dev.publicKey), at: GRANTED - 86400, backfill: false }], GRANTED + 60),
    now: GRANTED + 120, fetchObject: f.fetchObject, plan, planned: f.planned, sink, maxTotalBytes: 2 ** 30 })
    .then((r) => ({ r, sink, f }));
}

test('#10544: a snapshot whose chunks are all in the pool restores byte for byte through read grants', async () => {
  const s = await poolSnapshot();
  try {
    assert.ok(s.record.pool.size > 2, 'the snapshot stored several chunks, all in the pool');
    const w = world(s.objects, [s.record]);
    const { r, sink } = await restoreWith(s, w);
    assert.equal(r.ok, true, r.because);
    assert.equal(sink.committed.size, Object.keys(s.files).length);
    for (const [rel, b] of Object.entries(s.files)) assert.ok(sink.committed.get(rel) && sink.committed.get(rel).equals(b), rel);
    const asked = w.calls.flatMap((c) => c.keys);
    assert.ok(asked.length > 0 && asked.every((k) => s.record.pool.has(k)), 'only pool keys were asked for');
  } finally { fs.rmSync(s.base, { recursive: true, force: true }); }
});

test('#10544: a pool key of another epoch is not asked for and is refused by its epoch; a malformed one by shape', async () => {
  const s = await poolSnapshot();
  try {
    const w = world(s.objects, [s.record]);
    const other = poolKey(hex64(), '2');
    const { r, f } = await restoreWith(s, w, { plan: (keys, plan) => plan(keys.concat([other, 'o1/m1/1/pool/not-hex'])) });
    assert.equal(r.ok, true, r.because);
    assert.ok(!w.calls.some((c) => c.keys.includes(other)), 'never sent: the route would refuse the whole batch');
    assert.deepEqual(f.planned().unreadable.sort(), [other, 'o1/m1/1/pool/not-hex'].sort());
    const ctx = { org: 'o1', member: 'm1', epoch: '1', period: PERIOD };
    const name = hex64();
    assert.equal(rf.keyProblem(poolKey(name), ctx, { pool: true }), null);
    assert.equal(rf.keyProblem(poolKey(name, '2'), ctx, { pool: true }), rf.ANOTHER_EPOCH);
    assert.equal(rf.keyProblem(`o2/m1/1/pool/${name}`, ctx, { pool: true }), CANNOT);
    assert.equal(rf.keyProblem(`o1/m2/1/pool/${name}`, ctx, { pool: true }), CANNOT);
    assert.equal(rf.keyProblem(`o1/m1/1/Pool/${name}`, ctx, { pool: true }), CANNOT);
    assert.equal(rf.keyProblem(`o1/m1/1/pool/${name.toUpperCase()}`, ctx, { pool: true }), CANNOT);
    assert.equal(rf.keyProblem(`o1/m1/1/pool/${name}/x`, ctx, { pool: true }), CANNOT);
  } finally { fs.rmSync(s.base, { recursive: true, force: true }); }
});

test('#10544: without { pool: true } a pool key is still refused, so a manifest\'s own key must be in its period', () => {
  const ctx = { org: 'o1', member: 'm1', epoch: '1', period: PERIOD };
  const name = hex64();
  assert.equal(rf.keyProblem(poolKey(name), ctx), CANNOT);
  assert.equal(rf.keyProblem(poolKey(name), ctx, { pool: 'yes' }), CANNOT, 'only the boolean true opens the pool');
  assert.equal(rf.keyProblem(`o1/m1/1/${PERIOD}/${name}`, ctx), null);
});
