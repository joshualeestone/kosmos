'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#10544 poolup slice b3: the manifest's pool list in engine/backupupload.js (plan section 5). A stub macRequest
 * answers the manifest grant and /manifest-pool in the shape of kosmos-relay coordinator/src/backup.rs (ManifestReq's
 * pool_count; ManifestPoolResp { pool_count, recorded }; the refusal codes it gives). Nothing leaves the machine. */
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const up = require('./backupupload');
up.allowHttpForTests(true);

const pname = (i) => crypto.createHash('sha256').update(`pool ${i}`).digest('hex');
const names = (n, from = 0) => Array.from({ length: n }, (_, i) => pname(from + i));
const MKEY = 'org1/acct1/1/2026-W53/manifest-abc';

/* /manifest-pool as the relay keeps it: a declared count, the names recorded so far, a retried recorded batch answered
   as it was. `refuse(n)` (the batch's index from 1) returns a refusal for that request instead. */
function listCoordinator(declared, opts) {
  const o = opts || {};
  const bodies = [];
  const recorded = new Set();
  const macRequest = async (method, route, body) => {
    bodies.push([route, body]);
    assert.equal(method, 'POST');
    assert.equal(route, up.MANIFEST_POOL_ROUTE);
    const r = o.refuse && o.refuse(bodies.length, body);
    if (r) return r;
    const fresh = body.names.filter((n) => !recorded.has(n));
    if (fresh.length) for (const n of fresh) recorded.add(n);
    const data = { pool_count: declared, recorded: recorded.size };
    if (o.tamper) o.tamper(data);
    return { ok: true, data };
  };
  return { macRequest, bodies, recorded };
}
const refusal = (status, code, because) => ({ ok: false, because: because || code, refusal: { status, code } });

test('a manifest list goes in batches of at most 900, each signed afresh, and the last answer is complete', async () => {
  const all = names(2000);
  const batches = up.poolBatchesOf(all);
  assert.deepEqual(batches.map((b) => b.length), [900, 900, 200]);
  assert.deepEqual(batches.flat(), all, 'in order, nothing dropped');
  const c = listCoordinator(all.length);
  let recorded = 0, last = null;
  for (const b of batches) {
    last = await up.askManifestPool(c.macRequest, MKEY, b, all.length, recorded);
    assert.equal(last.ok, true, last.out && last.out.because);
    recorded = last.recorded;
  }
  assert.equal(last.complete, true);
  assert.equal(last.recorded, 2000);
  assert.equal(c.bodies.length, 3);
  for (const [, body] of c.bodies) assert.equal(body.manifest, MKEY);
  assert.equal(new Set(c.bodies.map(([, b]) => b.nonce)).size, 3, 'each batch signed with its own nonce');
});

test('the largest batch (900 names, a long manifest key) fits within the 64 KiB signed-body cap', async () => {
  const longKey = `org-${'o'.repeat(60)}/acct-${'a'.repeat(60)}/1234567890123456/2026-W53/${'m'.repeat(200)}`;
  const c = listCoordinator(900);
  const r = await up.askManifestPool(c.macRequest, longKey, names(900), 900, 0);
  assert.equal(r.ok, true, r.out && r.out.because);
  const size = Buffer.byteLength(JSON.stringify(c.bodies[0][1]));
  assert.ok(size <= 64 * 1024, `largest batch body is ${size} bytes`);
  // CONTROL: the cap check is real: a key long enough to push 900 names past it is refused before sending.
  const huge = `org1/acct1/1/2026-W53/${'m'.repeat(6000)}`;
  const c2 = listCoordinator(900);
  const no = await up.askManifestPool(c2.macRequest, huge, names(900), 900, 0);
  assert.equal(no.ok, false);
  assert.match(no.out.because, /signed-request body cap/);
  assert.equal(c2.bodies.length, 0);
});

test('a retried batch the relay already recorded is answered as it was, and accepted', async () => {
  const c = listCoordinator(10);
  const b = names(10);
  const first = await up.askManifestPool(c.macRequest, MKEY, b.slice(0, 5), 10, 0);
  assert.equal(first.recorded, 5);
  // Its answer was lost: the Mac still counts 0 recorded and sends the same batch again.
  const again = await up.askManifestPool(c.macRequest, MKEY, b.slice(0, 5), 10, 0);
  assert.equal(again.ok, true, again.out && again.out.because);
  assert.equal(again.recorded, 5);
  assert.equal(again.complete, false);
});

test('an answer that is not this list is refused', async () => {
  const cases = [
    ['another pool_count', (d) => { d.pool_count = 11; }, /counts 11 pool chunks, not the 10/],
    ['pool_count as text', (d) => { d.pool_count = '10'; }, /not the 10/],
    ['recorded past the count', (d) => { d.recorded = 11; }, /records 11, not the 7/],
    ['recorded past this batch (a part list read as complete)', (d) => { d.recorded = 10; }, /records 10, not the 7/],
    ['recorded fewer than before', (d) => { d.recorded = 2; }, /records 2, not the 7/],
    ['recorded not an integer', (d) => { d.recorded = 5.5; }, /records 5.5/],
    ['no recorded', (d) => { delete d.recorded; }, /records undefined/],
  ];
  for (const [what, tamper, why] of cases) {
    const c = listCoordinator(10, { tamper });
    const r = await up.askManifestPool(c.macRequest, MKEY, names(4, 3), 10, 3);
    assert.equal(r.ok, false, `accepted: ${what}`);
    assert.match(r.out.because, why, what);
    assert.equal(r.out.grantSpent, undefined, 'a batch spends nothing');
  }
});

test('the relay\'s refusals come back with their codes for the walk to read, and a replayed batch is signed again once', async () => {
  for (const code of ['backup_pool_stale', 'backup_pool_budget', 'backup_bad_size', 'backup_bad_hash', 'backup_pool_off', 'own_lineage', 'org_consent_changed', 'backup_not_member']) {
    const c = listCoordinator(10, { refuse: () => refusal(code === 'backup_not_member' ? 403 : 400, code) });
    const r = await up.askManifestPool(c.macRequest, MKEY, names(3), 10, 0);
    assert.equal(r.ok, false);
    assert.equal(r.out.code, code);
    assert.equal(r.out.grantSpent, undefined);
    assert.equal(c.bodies.length, 1);
  }
  const c = listCoordinator(10, { refuse: (n) => (n === 1 ? refusal(400, 'replayed') : null) });
  const r = await up.askManifestPool(c.macRequest, MKEY, names(3), 10, 0);
  assert.equal(r.ok, true, r.out && r.out.because);
  assert.equal(c.bodies.length, 2);
  assert.notEqual(c.bodies[0][1].nonce, c.bodies[1][1].nonce);
  // A request that got no answer at all may work later (transient).
  const t = listCoordinator(10, { refuse: () => ({ ok: false, because: 'the tunnel is down' }) });
  const tr = await up.askManifestPool(t.macRequest, MKEY, names(3), 10, 0);
  assert.equal(tr.ok, false);
  assert.equal(tr.out.retryLater, true);
});

test('askManifestPool refuses bad requests before sending anything', async () => {
  const c = listCoordinator(10);
  const bad = [
    [MKEY, [], 10, 0], [MKEY, names(901), 2000, 0], [MKEY, [pname(1), pname(1)], 10, 0], [MKEY, ['ABC'], 10, 0],
    [MKEY, names(5), 10, 6],          // more names than are left to record
    [MKEY, names(1), 10, 10],         // the list is already complete
    [MKEY, names(1), 10, -1], [MKEY, names(1), 0, 0], [MKEY, names(1), 1000001, 0], [MKEY, names(1), 2.5, 0],
    ['', names(1), 10, 0], ['nokey', names(1), 10, 0], [null, names(1), 10, 0],
  ];
  for (const [k, n, d, r] of bad) {
    const out = await up.askManifestPool(c.macRequest, k, n, d, r);
    assert.equal(out.ok, false, JSON.stringify([k, n.length, d, r]));
  }
  assert.match((await up.askManifestPool(c.macRequest, MKEY, names(1), 10, 10)).out.because, /only while its list is not complete/);
  assert.equal(c.bodies.length, 0, 'nothing was sent');
  // CONTROL: the edges themselves are requests: 900 names; exactly the names left; the most a manifest may declare.
  assert.equal((await up.askManifestPool(listCoordinator(900).macRequest, MKEY, names(900), 900, 0)).ok, true);
  assert.equal((await up.askManifestPool(listCoordinator(10, { tamper: (d) => { d.recorded = 10; } }).macRequest, MKEY, names(4), 10, 6)).ok, true);
  assert.equal((await up.askManifestPool(listCoordinator(1000000).macRequest, MKEY, names(1), 1000000, 0)).ok, true);
});

test('the manifest grant sends pool_count only when there is one, and a hand-over or a bad count is refused before asking', async () => {
  const sent = [];
  const macRequest = async (method, route, body) => { sent.push([route, body]); return refusal(429, 'backup_quota', "refused: this period's pool lists are used up (0 left); you can ask for another in 60 seconds (HTTP 429 on /v1/org/backup/manifest, code backup_quota)"); };
  const bytes = crypto.randomBytes(up.MIN_OBJECT + 10);
  const chunks = [{ key: `org1/acct1/1/pool/${pname(1)}`, lockedUntilMs: Date.now() + 33 * 86400 * 1000 }];
  const opts = (extra) => Object.assign({ bucket: '127.0.0.1:9/bucket/', chunks, epoch: '1' }, extra);
  const deps = { macRequest, fetch: async () => { throw new Error('no PUT expected'); }, sleep: async () => {} };
  const withCount = await up.uploadManifest(deps, bytes, opts({ poolCount: 7 }));
  assert.equal(withCount.ok, false);
  const most = await up.uploadManifest(deps, bytes, opts({ poolCount: 1000000 }));
  assert.equal(sent[sent.length - 1][1].pool_count, 1000000, `the most a manifest may declare is sent: ${most.because}`);
  assert.equal(sent[0][0], up.MANIFEST_ROUTE);
  assert.equal(sent[0][1].pool_count, 7);
  assert.equal(up.poolListsUsedUp(withCount), true, `read as pool lists used up: ${withCount.because}`);
  for (const zero of [undefined, null, 0]) {
    await up.uploadManifest(deps, bytes, opts({ poolCount: zero }));
    assert.equal('pool_count' in sent[sent.length - 1][1], false, `no pool_count field for ${zero}`);
  }
  const n = sent.length;
  for (const bad of [-1, 1.5, '7', 1000001]) {
    const r = await up.uploadManifest(deps, bytes, opts({ poolCount: bad }));
    assert.equal(r.ok, false);
    assert.equal(r.grantSpent, false);
    assert.match(r.because, /pool count given/);
  }
  const ho = await up.uploadManifest(deps, bytes, { bucket: '127.0.0.1:9/bucket/', chunks: [{ key: 'handover/org1/h1/c1', lockedUntilMs: null }], handover: { id: 'h1', prefix: 'handover/org1/h1/' }, poolCount: 3 });
  assert.equal(ho.ok, false);
  assert.match(ho.because, /hand-over pack lists no pool chunks/);
  assert.equal(sent.length, n, 'nothing asked for a bad count or a hand-over with one');
});

test('poolListsUsedUp tells the pool-lists 429 from a manifests or bytes 429', () => {
  assert.equal(up.poolListsUsedUp({ status: 429, because: "refused: this period's pool lists are used up (3 left); you can ask for another in 60 seconds (HTTP 429 on /v1/org/backup/manifest, code backup_quota)" }), true);
  // The relay's own other 429 sentences (backup.rs), as the tunnel passes them on.
  assert.equal(up.poolListsUsedUp({ status: 429, because: "refused: this period's manifest allowance is used up (0 left); you can ask for another in 60 seconds (HTTP 429 on /v1/org/backup/manifest, code backup_quota)" }), false);
  assert.equal(up.poolListsUsedUp({ status: 429, because: "refused: this period's backup bytes are used up (0 bytes left); you can ask for another in 60 seconds (HTTP 429 on /v1/org/backup/manifest, code backup_quota)" }), false);
  assert.equal(up.poolListsUsedUp({ status: 429, because: "refused: this period's backup allowance is used up (0 objects and 0 bytes left) (HTTP 429, code backup_quota)" }), false);
  assert.equal(up.poolListsUsedUp({ status: 400, because: 'pool lists are used up' }), false, 'a 429 only');
  assert.equal(up.poolListsUsedUp(null), false);
});

test('review b3 r1: the batch at the count edge: exactly recordedBefore + batch accepted, the whole list completes only on its last batch', async () => {
  const c = listCoordinator(10, { tamper: (d) => { d.recorded = 7; } });
  const r = await up.askManifestPool(c.macRequest, MKEY, names(4, 3), 10, 3);
  assert.equal(r.ok, true, r.out && r.out.because);
  assert.equal(r.complete, false);
  const last = await up.askManifestPool(listCoordinator(10, { tamper: (d) => { d.recorded = 10; } }).macRequest, MKEY, names(3, 7), 10, 7);
  assert.equal(last.complete, true);
});

test('review b3 r1: poolBatchesOf refuses what could never reach its count: a Set, a repeat across batches, a bad name, nothing', () => {
  const all = names(1000);
  assert.equal(up.poolBatchesOf(new Set(all)), null);
  assert.equal(up.poolBatchesOf([...all, all[0]]), null, 'the repeat lands in the second batch');
  assert.equal(up.poolBatchesOf([...all.slice(1), 'XYZ']), null);
  assert.equal(up.poolBatchesOf([]), null);
  assert.equal(up.poolBatchesOf('abc'), null);
  assert.deepEqual(up.poolBatchesOf(all).map((b) => b.length), [900, 100]);   // CONTROL
});

test('review b3 r2, r5: poolBatchesOf refuses past 1,000,000', () => {
  const big = new Array(up.MAX_POOL_PER_MANIFEST + 1);
  for (let i = 0; i < big.length; i++) big[i] = i.toString(16).padStart(64, '0');
  assert.equal(up.poolBatchesOf(big), null);
  big.pop();
  assert.equal(up.poolBatchesOf(big).length, Math.ceil(up.MAX_POOL_PER_MANIFEST / up.MAX_POOL_BATCH));   // CONTROL: the edge itself
});

test('review b3 r5: parseManifestPool\'s argument guard refuses answers that would otherwise equal the sum', () => {
  // Each case is ACCEPTED without the guard (the answer equals recordedBefore + batchLen), so only the guard refuses it.
  const cases = [
    [{ pool_count: 10, recorded: 3 }, 10, -1, 4, 'a count-before of -1'],
    [{ pool_count: 10, recorded: 3 }, 10, 3, 0, 'a batch of 0'],
    [{ pool_count: 2.5, recorded: 2 }, 2.5, 0, 2, 'a fractional declared count'],
    [{ pool_count: 10, recorded: 4.5 }, 10, 3, 1.5, 'a fractional batch'],
    [{ pool_count: 10, recorded: 4.5 }, 10, 3.5, 1, 'a fractional count-before'],
    [{ pool_count: 0, recorded: 0 }, 0, 0, 0, 'a declared count of 0'],
  ];
  for (const [d, decl, before, len, what] of cases) assert.equal(up.parseManifestPool(d, decl, before, len).ok, false, what);
  for (const bad of [null, 'ok', 7]) assert.equal(up.parseManifestPool(bad, 10, 9, 1).ok, false, `an answer of ${JSON.stringify(bad)}`);   // review b3 r6
  assert.equal(up.parseManifestPool({ pool_count: 10, recorded: 10 }, 10, 9, 1).ok, true);   // CONTROL
});

test('review b3 r5: the LAST batch sent again on a complete list (a lost answer, or a replayed re-sign) reads complete', async () => {
  // The relay's complete-list path: a batch already all recorded is answered recorded = pool_count (has_all); any other
  // name is refused backup_bad_size.
  const all = names(6);
  const recorded = new Set();
  let sends = 0;
  const macRequest = async (method, route, body) => {
    sends++;
    if (recorded.size >= 6) {
      if (!body.names.every((n) => recorded.has(n))) return refusal(400, 'backup_bad_size');
      return { ok: true, data: { pool_count: 6, recorded: recorded.size } };
    }
    for (const n of body.names) recorded.add(n);
    return { ok: true, data: { pool_count: 6, recorded: recorded.size } };
  };
  assert.equal((await up.askManifestPool(macRequest, MKEY, all.slice(0, 4), 6, 0)).recorded, 4);
  await up.askManifestPool(macRequest, MKEY, all.slice(4), 6, 4);   // its answer lost: the Mac still counts 4
  const again = await up.askManifestPool(macRequest, MKEY, all.slice(4), 6, 4);
  assert.equal(again.ok, true, again.out && again.out.because);
  assert.equal(again.complete, true);
  assert.equal(sends, 3);
});

test('review b3 r4: recorded must be exactly the count before plus this batch; a batch past the count and a Set are refused', async () => {
  const d = (recorded) => ({ pool_count: 10, recorded });
  assert.equal(up.parseManifestPool(d(4), 10, 3, 4).ok, false, 'part of a batch kept');
  assert.equal(up.parseManifestPool(d(3), 10, 3, 4).ok, false, 'the batch not kept');
  assert.equal(up.parseManifestPool(d(7), 10, 3, 4).ok, true);   // CONTROL
  assert.match(up.parseManifestPool(d(10), 10, 3, 20).because, /would pass the 10/);
  const c = listCoordinator(10);
  const r = await up.askManifestPool(c.macRequest, MKEY, new Set(names(2)), 10, 0);
  assert.equal(r.ok, false);
  assert.equal(c.bodies.length, 0);
});

/* kosmos#10544 c3a1 (plan poolseal-10544 section 3, D3; check CR (a)): askSigned's success after a replayed first
   attempt says so; a success with no replay is unchanged. */
test('CR (a): a batch whose first attempt was refused as replayed answers replayed: true; a clean batch has no replayed key', async () => {
  const c = listCoordinator(10, { refuse: (n) => (n === 1 ? refusal(401, 'replayed') : null) });
  const r = await up.askManifestPool(c.macRequest, MKEY, names(3), 10, 0);
  assert.equal(c.bodies.length, 2, 'premise: the relay saw the first body and its re-signed retry');
  assert.notEqual(c.bodies[0][1].nonce, c.bodies[1][1].nonce, 'premise: two nonces');
  assert.equal(r.ok, true, r.out && r.out.because);
  assert.equal(r.replayed, true);
  assert.equal(r.recorded, 3);
  const clean = await up.askManifestPool(listCoordinator(10).macRequest, MKEY, names(3), 10, 0);
  assert.equal(clean.ok, true, clean.out && clean.out.because);
  assert.equal('replayed' in clean, false, 'a caller\'s answer is unchanged unless a replay happened');
});

/* kosmos#10544 c3a1 (plan poolseal-10544 section 6, D6; check C8's marker arms): badAnswer tells an answer the parser
   refused from a request that never reached the relay, which otherwise look the same. */
test('C8 marker: an answer parseManifestPool refuses sets badAnswer and no grantSpent; notSent, a thrown request and the input refusals set neither', async () => {
  const bad = await up.askManifestPool(listCoordinator(10, { tamper: (d) => { d.recorded = 9; } }).macRequest, MKEY, names(3), 10, 0);
  assert.equal(bad.ok, false);
  assert.match(bad.out.because, /records 9, not the 3/);
  assert.equal(bad.out.badAnswer, true);
  assert.equal('grantSpent' in bad.out, false);
  const notSent = await up.askManifestPool(listCoordinator(10, { refuse: () => ({ ok: false, because: 'the board is busy', notSent: true }) }).macRequest, MKEY, names(3), 10, 0);
  const thrown = await up.askManifestPool(async () => { throw new Error('socket hang up'); }, MKEY, names(3), 10, 0);
  const c = listCoordinator(10);
  const input = await up.askManifestPool(c.macRequest, MKEY, [], 10, 0);
  const inputKey = await up.askManifestPool(c.macRequest, 'nokey', names(1), 10, 0);
  assert.equal(c.bodies.length, 0, 'premise: the input refusals sent nothing');
  for (const [what, r] of [['notSent', notSent], ['thrown', thrown], ['input', input], ['input key', inputKey]]) {
    assert.equal(r.ok, false, what);
    assert.equal('badAnswer' in r.out, false, `${what}: no badAnswer`);
    assert.equal('grantSpent' in r.out, false, `${what}: no grantSpent`);
  }
});
