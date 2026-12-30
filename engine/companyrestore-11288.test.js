'use strict';
/**
 * kosmos#11288 slice 6: a company's restore on the computer that gave the code, through the real key store, snapshot, grant
 * fetcher, run, sink and world. Only Kosmos+ (macRequest) and the store (fetch) are stand-ins, and escrowd's two keys
 * are the test's own.
 *
 *   node --test engine/companyrestore-11288.test.js
 */
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#4273)
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-crestore-11288-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.HOME = SANDBOX;
fs.mkdirSync(process.env.AGENT_WORKFORCE_DATA, { recursive: true });
const backupkeys = require('./backupkeys');
const fmt = require('./backupformat');
const hpke = require('./hpke');
const snap = require('./backupsnapshot');
const worlds = require('./worlds');
const devkeyhist = require('./devkeyhist');
const releasereply = require('./releasereply');
const restorekey = require('./restorekey');
const cr = require('./companyrestore');

const raw = (k) => k.export({ format: 'der', type: 'spki' }).subarray(-32);
const b64 = (b) => Buffer.from(b).toString('base64url');
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const histKey = crypto.generateKeyPairSync('ed25519'), replyKey = crypto.generateKeyPairSync('ed25519');
devkeyhist.setVerifyingKeyForTests(raw(histKey.publicKey));
releasereply.setVerifyingKeyForTests(raw(replyKey.publicKey));

const NOW = Date.now() - 3600 * 1000;
const GRANTED = Math.floor(NOW / 1000);
const PERIOD = snap.periodOf(NOW);
const SNAP_ID = new Date(NOW - 300000).toISOString().replace(/[-:]|\.\d+/g, '') + '-0a1b2c3d';
const ROUTE = '/v1/mac/org/restore/';
let seq = 0;

/* A member's real snapshot, a key made on this computer, and a Kosmos+ that released the one to the other. */
async function company(over = {}) {
  seq += 1;
  const dataRoot = fs.mkdtempSync(path.join(SANDBOX, 'root-'));
  const pair = { org: 'corg' + seq, member: 'pat' + seq };
  restorekey.make({ org: pair.org, dataRoot });
  const kept = restorekey.read({ dataRoot });
  const member = backupkeys.newMemberKey(), dev = crypto.generateKeyPairSync('ed25519');
  const home = fs.mkdtempSync(path.join(SANDBOX, 'home-'));
  fs.mkdirSync(path.join(home, 'workers', 'ann'), { recursive: true });
  fs.writeFileSync(path.join(home, 'workers', 'ann', 'notes.md'), 'came back\n');
  if (over.twoFiles) fs.writeFileSync(path.join(home, 'workers', 'ann', 'second.md'), crypto.randomBytes(9000).toString('hex'));
  const nk = crypto.randomBytes(32), objects = new Map(), chunks = [];
  let mkey = null;
  const keyFor = (h) => `${pair.org}/${pair.member}/1/${PERIOD}/${h}`;
  const r = await snap.takeSnapshot({ roots: [{ name: 'workers', path: path.join(home, 'workers') }], memberPk: member.pk, namingKey: nk, namingKeyId: backupkeys.namingKeyId(nk),
    deviceKey: dev.privateKey, ctx: { ...pair, epoch: '1', period: PERIOD, snapshot: SNAP_ID }, ...(over.proof ? { proofKey: fmt.memberProofKey(member.sk) } : {}) }, {
    now: () => NOW,
    uploadChunks: async (d, batch) => {
      const keys = new Map(), lockedUntil = new Map();
      for (const { name, object } of batch) {
        const k = keyFor(String(objects.size + 1).padStart(64, '0'));
        objects.set(k, Buffer.from(object));
        chunks.push(k);
        keys.set(name, k);
        lockedUntil.set(name, NOW + 40 * 86400000);
      }
      return { ok: true, keys, lockedUntil, bucket: 'bucket/' };
    },
    uploadManifest: async (d, bytes) => { mkey = keyFor('f'.repeat(64)); objects.set(mkey, Buffer.from(bytes)); return { ok: true, key: mkey, lockedUntilMs: NOW + 40 * 86400000 }; },
  });
  assert.equal(r.ok, true, r.because);
  const bytes = objects.get(mkey);
  const row = { key: mkey, period: PERIOD, sha256: sha(bytes), size: bytes.length, granted_at: GRANTED, snapshot: SNAP_ID, readable: true };
  const devHex = raw(dev.publicKey).toString('hex');
  const entries = over.onlyEntries ? over.onlyEntries(devHex) : [{ kind: 'enrol', key: devHex, at: GRANTED - 86400, backfill: false }, ...(over.entries ? over.entries(devHex) : [])];
  const issuedAt = Math.floor(Date.now() / 1000);
  const history = { ...pair, entries, issuedAt, signature: b64(crypto.sign(null, devkeyhist.encodeHead(pair.org, pair.member, entries, issuedAt), histKey.privateKey)) };
  const id = sha('request ' + seq);
  const signed = (k) => ({ memberEpoch: k.epoch, memberPublic: b64(k.memberPublic), sealed: b64(k.sealed), signature: b64(crypto.sign(null, releasereply.encode(k), (over.signer || replyKey).privateKey)) });
  const one = { id, count: over.count || 1, epoch: 1, sealed: backupkeys.wrapMemberKey(member.sk, kept.pk, { ...pair, epoch: '1' }), memberPublic: member.pk, time: issuedAt };
  const w = { pair, row, id, dataRoot, kept, calls: [], chunks, objects, released: true, bound: false, over: false, proved: 0, doneFails: 0,
    answer: { id, time: issuedAt, keys: [signed(one)] }, history };
  const nonce = crypto.randomBytes(32);
  const refuse = (status, code) => ({ ok: false, because: 'mac-request: raw tunnel line', refusal: { status, code } });
  const url = (k) => `https://store.example/bucket/${k}?sig=x`;
  const answers = {
    mine(body) {
      assert.equal(body.readerPublic, b64(kept.pk));
      if (w.over) return refuse(409, 'restore_code_used');
      if (!w.bound && body.proof !== b64(nonce)) {
        const s = hpke.hpkeSeal(kept.pk, Buffer.from('kosmos-backup v1 restore-check'), Buffer.from(`kosmos-backup v1 restore-check\norg=${pair.org}\nmac=mac1\ndestination=${kept.fingerprint}`), nonce);
        return { ok: true, data: { bound: false, org: pair.org, mac: w.macNamed || 'mac1', destination: kept.fingerprint, check: b64(Buffer.concat([Buffer.from('KRC1'), s.enc, s.ct])) } };
      }
      if (!w.bound) { w.bound = true; w.proved += 1; }
      const restore = { id, member: pair.member, email: 'pat@company.test', epochs: ['1'], releasedAt: issuedAt, until: issuedAt + 7 * 86400 };
      return { ok: true, data: { bound: true, org: pair.org, destination: kept.fingerprint, restore: w.released ? restore : null } };
    },
    keys: () => ({ ok: true, data: { id, member: pair.member, answer: w.answer, history: w.history } }),
    manifests: (body) => ({ ok: true, data: { member: pair.member, epoch: body.epoch, more: false, manifests: [row] } }),
    read: (body) => ({ ok: true, data: { member: pair.member, epoch: 1, expires_at: issuedAt + 300, manifest: { key: row.key, sha256: row.sha256, size: row.size, snapshot: SNAP_ID, url: url(row.key) }, objects: body.keys.map((k) => ({ key: k, url: url(k) })) } }),
    done() {
      if (w.doneFails > 0) { w.doneFails -= 1; return { ok: false, because: 'raw' }; }
      w.over = true;
      return { ok: true, data: { ok: true } };
    },
  };
  w.opts = { dataRoot, id, retryMs: 1, base: worlds.baseRoot(process.env), maxTotalBytes: 2 ** 30,
    macRequest: async (m, route, body) => {
      assert.equal(m, 'POST');
      assert.ok(route.startsWith(ROUTE), route);
      const name = route.slice(ROUTE.length);
      w.calls.push({ route: name, body });
      if (w.down) return { ok: false, because: 'raw' };
      if (name !== 'mine' && (body.id !== id || w.over)) return refuse(403, 'restore_not_yours');
      return answers[name](body);
    },
    fetch: async (u) => {
      const b = objects.get(decodeURIComponent(new URL(u).pathname).slice('/bucket/'.length));
      return b ? new Response(b, { status: 200 }) : new Response('', { status: 404 });
    } };
  w.times = (name) => w.calls.filter((c) => c.route === name).length;
  w.key = () => restorekey.read({ dataRoot });
  return w;
}
const allWorlds = (w) => worlds.readRegistry(w.opts.base).worlds.length;

test('this computer proves its key once, then waits, then is told of the release', async () => {
  const w = await company();
  w.released = false;
  assert.deepEqual(await cr.look(w.opts), { state: 'waiting' });
  assert.equal(w.proved, 1);
  w.released = true;
  const r = await cr.look(w.opts);
  assert.equal(r.state, 'released');
  assert.deepEqual([r.org, r.restore.id, r.restore.member, r.restore.email, r.restore.epochs], [w.pair.org, w.id, w.pair.member, 'pat@company.test', ['1']]);
  assert.equal(w.proved, 1, 'it was asked to prove it again');
  assert.deepEqual(await cr.look({ ...w.opts, dataRoot: fs.mkdtempSync(path.join(SANDBOX, 'none-')) }), { state: 'none' });
});

test('nothing but Kosmos+ saying it is over takes the key, and not while a restore runs', async () => {
  const w = await company();
  w.down = true;
  assert.equal((await cr.look(w.opts)).state, 'unreachable');
  w.down = false;
  const old = { ...w.opts, macRequest: async () => ({ ok: false, because: 'Error: mac-request does not sign /v1/mac/org/restore/mine' }) };
  assert.match((await cr.look(old)).because, /^Update Kosmos on this computer first/, 'a connector from before these routes');
  w.macNamed = 'mac2';   // a check sealed for another computer does not open
  assert.equal((await cr.look(w.opts)).state, 'unreachable');
  assert.equal(w.proved, 0);
  assert.ok(w.key());
  w.over = true;
  assert.equal((await cr.look({ ...w.opts, busy: true })).state, 'unreachable');
  assert.ok(w.key());
  assert.deepEqual(await cr.look(w.opts), { state: 'finished' });
  assert.equal(w.key(), null);
});

test('the released backup comes back as its own Kosmos, Kosmos+ is told once, and the key is gone', async () => {
  const w = await company();
  const l = await cr.listBackups(w.opts);
  assert.equal(l.ok, true, JSON.stringify(l));
  assert.deepEqual(l.backups.map((b) => [b.key, b.epoch, b.problem]), [[w.row.key, 1, null]]);
  const r = await cr.restoreFiles({ key: w.row.key }, w.opts);
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.deepEqual([r.restored, r.failed, r.finished, r.moved], [1, 0, true, ['workers']]);
  assert.match(r.world.name, /pat@company\.test/);
  assert.equal(fs.readFileSync(path.join(worlds.worldBaseDir(w.opts.base, r.world), 'workers', 'ann', 'notes.md'), 'utf8'), 'came back\n');
  assert.equal(w.calls.at(-1).route, 'done');
  assert.equal(w.times('done'), 1);
  assert.equal(w.key(), null);
  assert.ok(w.calls.filter((c) => c.route !== 'mine').every((c) => c.body.id === w.id && c.body.member === undefined));
});

test('done is tried three times, and the files are the person\'s whether or not it arrives', async () => {
  const w = await company();
  w.doneFails = 2;
  const arrived = [];
  assert.equal((await cr.restoreFiles({ key: w.row.key }, { ...w.opts, onArrived: (r) => arrived.push([r.ok, r.finished, w.times('done')]) })).finished, true);
  assert.deepEqual(arrived, [[true, undefined, 0]], 'said once, before Kosmos+ is told');
  assert.equal(w.times('done'), 3);
  assert.equal(w.over, true);
  const v = await company();
  v.doneFails = 9;
  assert.equal((await cr.restoreFiles({ key: v.row.key }, v.opts)).ok, true);
  assert.equal(v.times('done'), 3);
  assert.equal(v.key(), null);
});

test('with a file that failed, or a move that failed, the restore is kept and can be tried again', async () => {
  const w = await company({ twoFiles: true });
  const lost = w.chunks[0], bytes = w.objects.get(lost);
  w.objects.delete(lost);
  const r = await cr.restoreFiles({ key: w.row.key }, w.opts);
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.ok(r.failed >= 1);
  assert.equal(r.finished, undefined);
  assert.equal(w.times('done'), 0);
  assert.ok(w.key());
  w.objects.set(lost, bytes);
  const restoreworld = { ...require('./restoreworld'), finishRestoreWorld: () => { throw new Error('the disk'); } };
  assert.equal((await cr.restoreFiles({ key: w.row.key }, { ...w.opts, restoreworld })).ok, false);
  assert.equal(w.times('done'), 0);
  assert.ok(w.key());
  assert.equal((await cr.restoreFiles({ key: w.row.key }, w.opts)).finished, true, 'CONTROL: the same restore, whole');
});

test('keys escrowd did not sign, or signed for another restore, number or epoch, open nothing and make nothing', async () => {
  const same = () => {};
  const cases = {
    'another signer': [{ signer: crypto.generateKeyPairSync('ed25519') }, same],
    'one key left out of two': [{ count: 2 }, same],
    'another time': [{}, (w) => { w.answer.time += 1; }],
    'a swapped member key': [{}, (w) => { w.answer.keys[0].memberPublic = b64(backupkeys.newMemberKey().pk); }],
    'a swapped seal': [{}, (w) => { w.answer.keys[0].sealed = b64(backupkeys.wrapMemberKey(backupkeys.newMemberKey().sk, w.kept.pk, { ...w.pair, epoch: '1' })); }],
    'another epoch': [{}, (w) => { w.answer.keys[0].memberEpoch = 2; }],
    'another request': [{}, (w) => { w.answer.id = sha('other'); }],
  };
  for (const [name, [over, change]] of Object.entries(cases)) {
    const w = await company(over);
    change(w);
    const before = allWorlds(w);
    assert.equal((await cr.restoreFiles({ key: w.row.key }, w.opts)).ok, false, name);
    assert.equal(allWorlds(w), before, name);
    assert.deepEqual([w.times('keys'), w.times('manifests'), w.times('done')], [1, 0, 0], name);
    assert.ok(w.key(), name);
  }
});

test('a snapshot is opened only under escrowd\'s signed history, never under a member proof', async () => {
  const stranger = raw(crypto.generateKeyPairSync('ed25519').publicKey).toString('hex');
  const cases = [
    ['no history', {}, (w) => { w.history = null; }, /which computers made these backups/],
    ['a history changed on the way', {}, (w) => { w.history.entries = w.history.entries.map((e) => ({ ...e, key: stranger })); }, /history/],
    // #11288: the case the plain sentence is for, a computer put on the list only after the backup was recorded.
    ['a key enrolled only after the backup', { onlyEntries: (key) => [{ kind: 'enrol', key, at: GRANTED + 3600, backfill: false }] }, () => {}, /^Kosmos\ cannot\ restore\ this\ backup:\ the\ computer\ that\ made\ it\ was\ not\ on\ your\ company's\ list\ when\ the\ backup\ was\ saved\.\ To\ ask\ about\ it,\ write\ to\ hello@installkosmos\.com\.$/],
    ['a key revoked before the backup', { entries: (key) => [{ kind: 'revoke', key, at: GRANTED - 3600 }] }, () => {}, /^Kosmos\ cannot\ restore\ this\ backup:\ the\ computer\ that\ made\ it\ was\ not\ on\ your\ company's\ list\ when\ the\ backup\ was\ saved\.\ To\ ask\ about\ it,\ write\ to\ hello@installkosmos\.com\.$/],
  ];
  for (const [name, over, change, says] of cases) {
    const w = await company({ proof: true, ...over });   // each one would open under its proof
    change(w);
    const before = allWorlds(w);
    const r = await cr.restoreFiles({ key: w.row.key }, w.opts);
    assert.equal(r.ok, false, name);
    assert.match(r.because, says, name);
    assert.equal(allWorlds(w), before, name + ': a Kosmos was made');
    assert.ok(w.key(), name);
  }
});

test('only the restore the person was shown is run, and only one restore at a time', async () => {
  const w = await company();
  assert.equal((await cr.restoreFiles({ key: w.row.key }, { ...w.opts, id: sha('shown before') })).code, 'another_restore');
  assert.equal((await cr.restoreFiles({ key: 'nope' }, w.opts)).code, 'no_such_backup');
  assert.ok(w.key());
  const [a, b] = await Promise.all([cr.restoreFiles({ key: w.row.key }, w.opts), require('./personalrestore').restoreFiles({ key: 'x' }, w.opts)]);
  assert.equal(a.ok, true, JSON.stringify(a));
  assert.equal(b.code, 'restore_running');
});

test('a refusal is said in this module\'s words, never the tunnel\'s', async () => {
  const w = await company();
  const inner = w.opts.macRequest;
  const cases = [[429, null, /an hour allows/], [409, 'read_own_bucket_unsupported', /own storage/], [403, 'restore_not_yours', /no restore for this computer/], [409, 'restore_code_waits', /two to three hours/], [500, 'x', /refused/]];
  for (const [status, code, says] of cases) {
    const macRequest = async (m, route, b) => (route.endsWith('manifests') ? { ok: false, because: 'raw tunnel line', refusal: { status, code } } : inner(m, route, b));
    assert.match((await cr.listBackups({ ...w.opts, macRequest })).because, says);
  }
});

test('escrowd\'s reply key is one shipped key, and a test key does not count outside a test', () => {
  assert.match(releasereply.VERIFYING_KEY, /^[0-9a-f]{64}$/);
  assert.notEqual(releasereply.VERIFYING_KEY, devkeyhist.VERIFYING_KEY);
  const file = JSON.stringify(path.join(__dirname, 'releasereply.js'));
  const code = `const r = require(${file}); r.setVerifyingKeyForTests(Buffer.alloc(32, 1)); process.stdout.write(r.trustAnchor().toString('hex'));`;
  const out = require('node:child_process').execFileSync(process.execPath, ['-e', code], { env: { PATH: process.env.PATH } });
  assert.equal(String(out), releasereply.VERIFYING_KEY);
});

/* Written by escrowd's own code from the same values (kosmos-relay coordinator/tests/release_vectors_8529.rs). */
test('a released key signed by escrowd\'s own code is accepted, and no other request, count, epoch, bytes, key or time is', () => {
  const k = { id: 'ab'.repeat(32), count: 2, epoch: 3, sealed: Buffer.from('not a real wrap, only hashed here'), memberPublic: Buffer.alloc(32, 5), time: 1800000123,
    signature: Buffer.from('c3e29adea24e1f2e4f62b9dfdf0f93e6330aea9fefd8bdb8dbae0b69aa264f9ca2f024ed97d1840b066a9861fe0f356d3992a8f3e4d0d48f672166df17668a0c', 'hex') };
  releasereply.setVerifyingKeyForTests(Buffer.from('7a92581ed61fdace64bd9912bd4445014760713976fda62a70e1e08ca253d9b7', 'hex'));
  try {
    assert.equal(releasereply.verifyKey(k), true);
    for (const other of [{ id: 'ac'.repeat(32) }, { count: 1 }, { epoch: 2 }, { sealed: Buffer.from('x') }, { memberPublic: Buffer.alloc(32, 6) }, { time: 1800000124 }]) {
      assert.equal(releasereply.verifyKey({ ...k, ...other }), false, Object.keys(other)[0]);
    }
  } finally { releasereply.setVerifyingKeyForTests(raw(replyKey.publicKey)); }
});
