'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#10544 poolup slice b1: the pool's grant, PUT and HEAD in engine/backupupload.js. A local HTTP server stands in
 * for the bucket (write-once, MD5-checked, ETag = hex MD5 as S3 gives a single-part PUT under SSE-S3, HEAD answering
 * ETag and Content-Length), and a stub macRequest for the coordinator's grant and pool-head routes, in the shape of
 * kosmos-relay's coordinator/src/backup.rs (pool_uploads in request order) and of kosmos-relay#1177 (heads, unknown,
 * five-minute links signing only host). Nothing leaves the machine. */
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const crypto = require('node:crypto');
const up = require('./backupupload');
up.allowHttpForTests(true);

const md5b64 = (b) => crypto.createHash('md5').update(b).digest('base64');
const md5hex = (b) => crypto.createHash('md5').update(b).digest('hex');
const pname = (i) => crypto.createHash('sha256').update(`pool ${i}`).digest('hex');
const entry = (i, size) => ({ name: pname(i), object: crypto.randomBytes(size || up.MIN_OBJECT + i) });
const iso = (ms) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');
const amzDate = (ms) => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
const SIGNED = 'content-length;content-md5;host;if-none-match;x-amz-object-lock-mode;x-amz-object-lock-retain-until-date';

/* PUT stores once (412 after) and answers its ETag; HEAD answers ETag and Content-Length, 404 when absent. `script`
   (key -> [[status, headers]]) answers first, one entry per request of that key. */
async function bucket() {
  const stored = new Map();
  const script = new Map();
  const seen = [];
  const srv = http.createServer((req, res) => {
    const parts = []; req.on('data', (c) => parts.push(c)); req.on('end', () => {
      const key = decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/^\/bucket\//, '');
      seen.push([req.method, key]);
      const q = script.get(key);
      if (q && q.length) { const [status, headers] = q.shift(); res.writeHead(status, headers || {}); return res.end(); }
      if (req.method === 'HEAD') {
        const b = stored.get(key);
        if (!b) { res.statusCode = 404; return res.end(); }
        res.writeHead(200, { etag: `"${md5hex(b)}"`, 'content-length': String(b.length) });
        return res.end();
      }
      const body = Buffer.concat(parts);
      if (req.headers['content-md5'] !== md5b64(body)) { res.statusCode = 400; return res.end('<Error><Code>BadDigest</Code></Error>'); }
      if (req.headers['if-none-match'] === '*' && stored.has(key)) { res.statusCode = 412; return res.end('<Error><Code>PreconditionFailed</Code></Error>'); }
      stored.set(key, body); res.writeHead(200, { etag: `"${md5hex(body)}"` }); res.end();
    });
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  return { stored, script, seen, base, close: () => new Promise((r) => { srv.closeAllConnections && srv.closeAllConnections(); srv.close(r); }) };
}

const OWNER = 'org1/acct1';
const keyOf = (name, owner = OWNER, epoch = 1) => `${owner}/${epoch}/pool/${name}`;
const urlFor = (b, key, signedAt, expires, signed) => `${b.base}/bucket/${key.split('/').map(encodeURIComponent).join('/')}?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential=AKIDTEST%2F20261231%2Fus-east-1%2Fs3%2Faws4_request&X-Amz-Date=${amzDate(signedAt)}&X-Amz-Expires=${expires}&X-Amz-SignedHeaders=${signed}&X-Amz-Signature=abc`;

/* The coordinator: pool grants (pool_uploads in request order) and pool-head (heads for names it has rows for). */
function coordinator(b, opts) {
  const o = opts || {};
  const bodies = [];
  const rows = new Set(o.rows || []);
  const macRequest = async (method, route, body) => {
    bodies.push([route, body]);
    assert.equal(method, 'POST');
    const now = Date.now();
    if (route === up.GRANT_ROUTE) {
      const expMs = now + 15 * 60 * 1000;
      const signedAt = Math.floor(expMs / 1000) * 1000 - 15 * 60 * 1000;
      const retain = iso(signedAt + 33 * 86400 * 1000);
      const pool_uploads = body.pool.map((p) => {
        rows.add(p.name);
        const key = keyOf(p.name, o.owner || OWNER, o.keyEpoch || 1);
        return { key, url: urlFor(b, key, signedAt, 900, SIGNED), headers: { 'content-md5': p.md5, 'if-none-match': '*', 'x-amz-object-lock-mode': 'COMPLIANCE', 'x-amz-object-lock-retain-until-date': retain } };
      });
      // uploads: [] as the relay always sends it (coordinator/src/backup.rs; review b1 r5).
      const data = { epoch: o.keyEpoch || 1, period: '2026-W53', retain_until: retain, expires_at: iso(expMs), uploads: [], pool_uploads };
      if (o.tamper) o.tamper(data, route);
      return { ok: true, data };
    }
    if (route === up.POOL_HEAD_ROUTE) {
      const expMs = now + 5 * 60 * 1000;
      const signedAt = Math.floor(expMs / 1000) * 1000 - 5 * 60 * 1000;
      const heads = [], unknown = [];
      for (const n of body.names) {
        if (rows.has(n)) { const key = keyOf(n, o.owner || OWNER, o.keyEpoch || 1); heads.push({ key, url: urlFor(b, key, signedAt, 300, 'host') }); } else unknown.push(n);
      }
      const data = { epoch: o.keyEpoch || 1, expires_at: iso(expMs), heads, unknown };
      if (o.tamper) o.tamper(data, route);
      return { ok: true, data };
    }
    throw new Error(`unexpected route ${route}`);
  };
  return { macRequest, bodies, rows };
}

test('a pool grant asks for pool chunks alone and each upload is checked against its name, MD5 and length', async () => {
  const b = await bucket();
  try {
    const c = coordinator(b);
    const es = [entry(1), entry(2)];
    const g = await up.askPoolGrant(c.macRequest, es, OWNER, null, '1');
    assert.equal(g.ok, true, g.out && g.out.because);
    const [, body] = c.bodies[0];
    assert.deepEqual(body.chunks, []);
    assert.deepEqual(body.pool, es.map((e) => ({ name: e.name, size: e.object.length, md5: md5b64(e.object) })));
    assert.deepEqual(g.uploads.map((u) => u.key), es.map((e) => keyOf(e.name)));
    assert.equal(g.owner, OWNER);
    for (const u of g.uploads) assert.ok(Number.isFinite(u.retainMs));
  } finally { await b.close(); }
});

test('a pool grant answer that does not bind each name is refused', async () => {
  const b = await bucket();
  try {
    const es = [entry(1), entry(2)];
    const cases = {
      'swapped order': (d) => { d.pool_uploads.reverse(); },
      'another name': (d) => { const k = keyOf(pname(9)); d.pool_uploads[0].key = k; d.pool_uploads[0].url = d.pool_uploads[0].url.replace(encodeURIComponent(pname(1)), pname(9)); },
      'not a pool key': (d) => { const u = d.pool_uploads[0]; const k = u.key.replace('/pool/', '/2026-W53/'); u.url = u.url.replace('/pool/', '/2026-W53/'); u.key = k; },
      'another owner': (d) => { for (const u of d.pool_uploads) { u.url = u.url.replace('/org1/', '/org2/'); u.key = u.key.replace('org1/', 'org2/'); } },
      'another epoch in the key': (d) => { for (const u of d.pool_uploads) { u.url = u.url.replace('/acct1/1/', '/acct1/2/'); u.key = u.key.replace('/1/pool/', '/2/pool/'); } },
      'one upload short': (d) => { d.pool_uploads.pop(); },
      'chunk uploads too': (d) => { d.uploads = [d.pool_uploads[0]]; },
      'not write-once': (d) => { delete d.pool_uploads[1].headers['if-none-match']; },
      'another MD5': (d) => { d.pool_uploads[1].headers['content-md5'] = md5b64(Buffer.from('x')); },
    };
    for (const [what, tamper] of Object.entries(cases)) {
      const c = coordinator(b, { tamper });
      const g = await up.askPoolGrant(c.macRequest, es, OWNER, null, '1');
      assert.equal(g.ok, false, what);
      assert.equal(g.out.grantSpent, true, `${what}: an answer we refuse still spent the grant`);
    }
    // With no owner known yet, one answer may not mix two.
    const mixed = coordinator(b, { tamper: (d) => { const u = d.pool_uploads[1]; u.url = u.url.replace('/org1/', '/org2/'); u.key = u.key.replace('org1/', 'org2/'); } });
    assert.equal((await up.askPoolGrant(mixed.macRequest, es, null, null, '1')).ok, false, 'two owners in one answer');
    // CONTROL: the untampered answer passes with no owner known, and names it.
    const ok = await up.askPoolGrant(coordinator(b).macRequest, es, null, null, '1');
    assert.equal(ok.ok, true);
    assert.equal(ok.owner, OWNER);
  } finally { await b.close(); }
});

test('a pool grant is refused before anything is sent for a repeated name, a bad name, a non-chunk, or too many', async () => {
  const c = coordinator({ base: 'http://127.0.0.1:1' });
  const e = entry(1);
  for (const [what, es] of [['repeated', [e, e]], ['bad name', [{ name: 'ABC', object: e.object }]], ['name not a string', [{ name: [pname(1)], object: e.object }]], ['too small', [{ name: pname(1), object: Buffer.alloc(10) }]], ['none', []], ['too many', Array.from({ length: 501 }, (_, i) => entry(i, up.MIN_OBJECT))]]) {
    const g = await up.askPoolGrant(c.macRequest, es, OWNER, null, '1');
    assert.equal(g.ok, false, what);
    assert.equal(g.out.grantSpent, false, `${what}: nothing asked`);
  }
  assert.equal(c.bodies.length, 0);
});

test('a regrant for the same name gives the same pool key, and that is not refused', async () => {
  const b = await bucket();
  try {
    const c = coordinator(b);
    const e = entry(1);
    const g1 = await up.askPoolGrant(c.macRequest, [e], OWNER, null, '1');
    const g2 = await up.askPoolGrant(c.macRequest, [e], OWNER, { prefix: g1.bucketPrefix }, '1');
    assert.equal(g2.ok, true, g2.out && g2.out.because);
    assert.equal(g2.uploads[0].key, g1.uploads[0].key);
  } finally { await b.close(); }
});

test('a pool PUT: 200 gives the ETag (matching the MD5), and ANY 412 is "exists", never stored', async () => {
  const b = await bucket();
  try {
    const c = coordinator(b);
    const e = entry(1);
    const g = await up.askPoolGrant(c.macRequest, [e], OWNER, null, '1');
    const first = await up.putPool(fetch, g.uploads[0], e.object);
    assert.equal(first.kind, 'stored');
    assert.equal(up.storedMatches(first, md5hex(e.object)), true);
    // The same name again, even with the very url that just stored it (a lost answer), reads as exists, not stored.
    const again = await up.putPool(fetch, g.uploads[0], e.object);
    assert.deepEqual([again.kind, again.status], ['exists', 412]);
    // The circuit breaker: an ETag that is not the MD5 sent.
    const e2 = entry(2);
    const g2 = await up.askPoolGrant(c.macRequest, [e2], OWNER, null, '1');
    b.script.set(g2.uploads[0].key, [[200, { etag: '"' + 'f'.repeat(32) + '"' }]]);
    const bad = await up.putPool(fetch, g2.uploads[0], e2.object);
    assert.equal(bad.kind, 'stored');
    assert.equal(up.storedMatches(bad, md5hex(e2.object)), false);
    assert.equal(up.storedMatches({ kind: 'stored', etag: null }, md5hex(e2.object)), false, 'no ETag never matches');
  } finally { await b.close(); }
});

test('CONTROL: a chunk PUT keeps today\'s rules (412 on a first attempt is refused, after a possible landing present)', async () => {
  const b = await bucket();
  try {
    const c = coordinator(b);
    const e = entry(1);
    const g = await up.askPoolGrant(c.macRequest, [e], OWNER, null, '1');
    await up.putPool(fetch, g.uploads[0], e.object);
    assert.equal((await up.putOne(fetch, g.uploads[0], e.object, false)).kind, 'refused');
    assert.equal((await up.putOne(fetch, g.uploads[0], e.object, true)).kind, 'present');
  } finally { await b.close(); }
});

test('pool-head: heads for names with a row, unknown for the rest, and a HEAD that proves a seal by ETag AND length', async () => {
  const b = await bucket();
  try {
    const c = coordinator(b);
    const e1 = entry(1), e2 = entry(2);
    const g = await up.askPoolGrant(c.macRequest, [e1], OWNER, null, '1');
    await up.putPool(fetch, g.uploads[0], e1.object);
    const h = await up.askPoolHead(c.macRequest, [e1.name, e2.name], OWNER, { prefix: g.bucketPrefix }, '1');
    assert.equal(h.ok, true, h.out && h.out.because);
    assert.deepEqual([...h.heads.keys()], [e1.name]);
    assert.deepEqual([...h.unknown], [e2.name]);
    const found = await up.headPool(fetch, h.heads.get(e1.name).url);
    assert.equal(found.kind, 'found');
    const seal = { md5: md5hex(e1.object), size: e1.object.length, period: '2026-W53' };
    const other = { md5: md5hex(e2.object), size: e2.object.length, period: '2026-W52' };
    assert.deepEqual(up.headProves(found, [other, seal]), { verdict: 'proved', seal }, 'any of the seals');
    assert.deepEqual(up.headProves(found, [other]), { verdict: 'mismatch' }, 'readable and matching none: rotate');
    assert.deepEqual(up.headProves(found, [Object.assign({}, seal, { size: seal.size + 1 })]), { verdict: 'mismatch' }, 'the ETag alone never proves');
    assert.deepEqual(up.headProves(Object.assign({}, found, { length: null }), [seal]), { verdict: 'unreadable' }, 'no length: never proved, never a rotation');
    assert.deepEqual(up.headProves(Object.assign({}, found, { etag: null }), [seal]), { verdict: 'unreadable' }, 'no ETag: never proved, never a rotation');
    assert.deepEqual(up.headProves(Object.assign({}, found, { etag: 'not-an-md5' }), [seal]), { verdict: 'unreadable' });
    assert.deepEqual(up.headProves({ kind: 'denied' }, [seal]), { verdict: 'unreadable' });
    // The route spends nothing: only one grant was asked.
    assert.deepEqual(c.bodies.map(([r]) => r), [up.GRANT_ROUTE, up.POOL_HEAD_ROUTE]);
  } finally { await b.close(); }
});

test('a HEAD is classified: 403 denied, 404 absent, 5xx and 429 retry, a redirect refused and never followed', async () => {
  const b = await bucket();
  try {
    const c = coordinator(b, { rows: [pname(1)] });
    const h = await up.askPoolHead(c.macRequest, [pname(1)], OWNER, null, '1');
    const url = h.heads.get(pname(1)).url;
    const key = keyOf(pname(1));
    assert.equal((await up.headPool(fetch, url)).kind, 'absent');
    for (const [status, kind, headers] of [[403, 'denied'], [503, 'retry'], [429, 'retry'], [301, 'refused', { location: `${b.base}/bucket/elsewhere` }], [400, 'refused']]) {
      b.script.set(key, [[status, headers]]);
      assert.equal((await up.headPool(fetch, url)).kind, kind, String(status));
    }
    assert.equal(b.seen.filter(([, k]) => k === 'elsewhere').length, 0, 'the redirect (to this same bucket) was not followed');
    assert.equal((await up.headPool(fetch, 'http://127.0.0.1:1/bucket/x', 2000)).kind, 'retry', 'a refused connection');
  } finally { await b.close(); }
});

test('a pool-head answer that does not account for each name exactly, or whose links are not exact, is refused', async () => {
  const b = await bucket();
  try {
    const names = [pname(1), pname(2)];
    const rows = [pname(1)];
    const cases = {
      'a name left out': (d) => { d.unknown = []; },
      'a name twice': (d) => { d.unknown.push(pname(1)); },
      'a name nobody asked': (d) => { d.unknown.push(pname(7)); },
      'a head for another key': (d) => { const h = d.heads[0]; h.key = h.key.replace(pname(1), pname(7)); h.url = h.url.replace(pname(1), pname(7)); },
      'not a pool key': (d) => { const h = d.heads[0]; h.key = h.key.replace('/pool/', '/2026-W53/'); h.url = h.url.replace('/pool/', '/2026-W53/'); },
      'another owner': (d) => { const h = d.heads[0]; h.key = h.key.replace('org1/', 'org2/'); h.url = h.url.replace('/org1/', '/org2/'); },
      'signs more than host': (d) => { d.heads[0].url = d.heads[0].url.replace('X-Amz-SignedHeaders=host', 'X-Amz-SignedHeaders=host%3Brange'); },
      'an extra query parameter': (d) => { d.heads[0].url += '&x-id=GetObject'; },
      'a parameter swapped for another': (d) => { d.heads[0].url = d.heads[0].url.replace('X-Amz-Signature=abc', 'x-id=GetObject'); },
      'lasts past five minutes': (d) => { d.heads[0].url = d.heads[0].url.replace('X-Amz-Expires=300', 'X-Amz-Expires=360'); d.expires_at = iso(Date.parse(d.expires_at) + 60 * 1000); },
      'another epoch in the key': (d) => { const h = d.heads[0]; h.key = h.key.replace('/1/pool/', '/2/pool/'); h.url = h.url.replace('/acct1/1/', '/acct1/2/'); },
      'expires_at disagrees': (d) => { d.expires_at = iso(Date.now() + 60 * 60 * 1000); },
      'url without its key': (d) => { d.heads[0].url = d.heads[0].url.replace(encodeURIComponent(pname(1)), 'x'); },
      'not lists': (d) => { delete d.unknown; },
      'no epoch': (d) => { delete d.epoch; },
      'lasts under a minute': (d) => { d.heads[0].url = d.heads[0].url.replace('X-Amz-Expires=300', 'X-Amz-Expires=30'); d.expires_at = iso(Date.parse(d.expires_at) - 270 * 1000); },
    };
    for (const [what, tamper] of Object.entries(cases)) {
      const c = coordinator(b, { rows, tamper });
      const h = await up.askPoolHead(c.macRequest, names, OWNER, null, '1');
      assert.equal(h.ok, false, what);
    }
    const ok = await up.askPoolHead(coordinator(b, { rows }).macRequest, names, OWNER, null, '1');
    assert.equal(ok.ok, true, 'CONTROL: the untampered answer');
    // Another bucket than the run's.
    assert.equal((await up.askPoolHead(coordinator(b, { rows }).macRequest, names, OWNER, { prefix: 'elsewhere/bucket/' }, '1')).ok, false);
    // Bad requests are refused before anything is sent.
    const c = coordinator(b, { rows });
    for (const bad of [[], [pname(1), pname(1)], ['ABC'], [[pname(1)]], Array.from({ length: 501 }, (_, i) => pname(i))]) assert.equal((await up.askPoolHead(c.macRequest, bad, OWNER, null, '1')).ok, false);
    assert.equal(c.bodies.length, 0);
  } finally { await b.close(); }
});

test('pool-head refusals keep askSigned\'s reading: no read key is pool-off for the caller, a 409 is not retried', async () => {
  const refusing = (because, refusal) => async () => ({ ok: false, because, refusal });
  const off = await up.askPoolHead(refusing('refused (HTTP 400 on /v1/org/backup/pool-head, code backup_pool_off)'), [pname(1)], OWNER, null, '1');
  assert.deepEqual([off.ok, off.out.status, off.out.code], [false, 400, 'backup_pool_off']);
  const busy = await up.askPoolHead(refusing('x', { status: 409, code: 'read_needs_escrowd' }), [pname(1)], OWNER, null, '1');
  assert.deepEqual([busy.out.status, busy.out.code], [409, 'read_needs_escrowd']);
});

test('review b1 r1: a moved member reads as otherEpoch from a pool grant and from pool-head, never as a malformed key', async () => {
  const b = await bucket();
  try {
    const e = entry(1);
    const g = await up.askPoolGrant(coordinator(b, { keyEpoch: 2 }).macRequest, [e], OWNER, null, '1');
    assert.deepEqual([g.ok, g.out.otherEpoch], [false, 2]);
    // pool-head under another epoch: all unknown there says nothing about epoch 1's objects, so it is refused.
    const h = await up.askPoolHead(coordinator(b, { keyEpoch: 2 }).macRequest, [pname(1)], OWNER, null, '1');
    assert.deepEqual([h.ok, h.out.otherEpoch], [false, 2]);
    const h2 = await up.askPoolHead(coordinator(b, { keyEpoch: 2, rows: [pname(1)] }).macRequest, [pname(1)], OWNER, null, '1');
    assert.deepEqual([h2.ok, h2.out.otherEpoch], [false, 2]);
    // A key under another epoch than an answer naming ours is malformed, not moved.
    const mixed = coordinator(b, { rows: [pname(1)], tamper: (d, r) => { if (r === up.POOL_HEAD_ROUTE) { const hh = d.heads[0]; hh.key = hh.key.replace('/1/pool/', '/2/pool/'); hh.url = hh.url.replace('/acct1/1/', '/acct1/2/'); } } });
    const h3 = await up.askPoolHead(mixed.macRequest, [pname(1)], OWNER, null, '1');
    assert.deepEqual([h3.ok, h3.out.otherEpoch], [false, undefined]);
  } finally { await b.close(); }
});

test('review b1 r1: the epoch is required as a context id, before anything is sent', async () => {
  const c = coordinator({ base: 'http://127.0.0.1:1' });
  for (const bad of [null, undefined, 1, '0', 'x']) {
    assert.equal((await up.askPoolGrant(c.macRequest, [entry(1)], OWNER, null, bad)).ok, false, String(bad));
    assert.equal((await up.askPoolHead(c.macRequest, [pname(1)], OWNER, null, bad)).ok, false, String(bad));
  }
  assert.equal(c.bodies.length, 0);
});

test('review b1 r1: only a strong ETag proves or matches; a weak or half-quoted one does not', async () => {
  const b = await bucket();
  try {
    const e = entry(1);
    const c = coordinator(b);
    const g = await up.askPoolGrant(c.macRequest, [e], OWNER, null, '1');
    await up.putPool(fetch, g.uploads[0], e.object);
    const h = await up.askPoolHead(c.macRequest, [e.name], OWNER, null, '1');
    const seal = { md5: md5hex(e.object), size: e.object.length };
    for (const [etag, proves] of [[`"${seal.md5}"`, true], [seal.md5, true], [`W/"${seal.md5}"`, false], [`"${seal.md5}`, false]]) {
      b.script.set(keyOf(e.name), [[200, { etag, 'content-length': String(seal.size) }]]);
      assert.equal(up.headProves(await up.headPool(fetch, h.heads.get(e.name).url), [seal]).verdict === 'proved', proves, etag);
    }
    assert.equal(up.storedMatches({ kind: 'stored', etag: '' }, ''), false);
  } finally { await b.close(); }
});

test('review b1 r1: fetch refusing a HEAD request itself is refused, not retried', async () => {
  const refuse = async () => { throw new TypeError('Invalid URL'); };
  assert.equal((await up.headPool(refuse, 'not a url')).kind, 'refused');
});

test('review b1 r2: a pool grant under another bucket than the run\'s, or with two in one answer, is refused', async () => {
  const b = await bucket();
  try {
    const es = [entry(1), entry(2)];
    assert.equal((await up.askPoolGrant(coordinator(b).macRequest, es, OWNER, { prefix: 'elsewhere/bucket/' }, '1')).ok, false);
    const two = coordinator(b, { tamper: (d) => { d.pool_uploads[1].url = d.pool_uploads[1].url.replace('/bucket/', '/other/'); } });
    assert.equal((await up.askPoolGrant(two.macRequest, es, OWNER, null, '1')).ok, false);
    assert.equal((await up.askPoolGrant(coordinator(b).macRequest, es, OWNER, null, '1')).ok, true, 'CONTROL');
  } finally { await b.close(); }
});

test('review b1 r2: a pool-head answer with two buckets, two owners (none known yet) or a repeated parameter is refused; it never says a grant was spent', async () => {
  const b = await bucket();
  try {
    const names = [pname(1), pname(2)];
    const rows = names;
    const cases = {
      'two buckets': (d) => { d.heads[1].url = d.heads[1].url.replace('/bucket/', '/other/'); },
      'two owners': (d) => { const h = d.heads[1]; h.key = h.key.replace('org1/', 'org2/'); h.url = h.url.replace('/org1/', '/org2/'); },
      'a repeated parameter': (d) => { d.heads[0].url += '&X-Amz-Expires=300'; },
    };
    for (const [what, tamper] of Object.entries(cases)) {
      const r = await up.askPoolHead(coordinator(b, { rows, tamper }).macRequest, names, null, null, '1');
      assert.equal(r.ok, false, what);
      assert.equal(r.out.grantSpent, undefined, `${what}: the route spends nothing`);
    }
    assert.equal((await up.askPoolHead(coordinator(b, { rows }).macRequest, names, null, null, '1')).ok, true, 'CONTROL');
  } finally { await b.close(); }
});

test('review b1 r2: with http not allowed, a pool-head link must be https on an AWS S3 host', () => {
  const now = Date.now();
  const expMs = now + 5 * 60 * 1000;
  const signedAt = Math.floor(expMs / 1000) * 1000 - 5 * 60 * 1000;
  const key = keyOf(pname(1));
  const q = `?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential=AKIDTEST%2F20261231%2Fus-east-1%2Fs3%2Faws4_request&X-Amz-Date=${amzDate(signedAt)}&X-Amz-Expires=300&X-Amz-SignedHeaders=host&X-Amz-Signature=abc`;
  const answer = (url) => ({ epoch: 1, expires_at: iso(expMs), heads: [{ key, url }], unknown: [] });
  up.allowHttpForTests(false);
  try {
    for (const [url, ok] of [
      [`https://s3.us-east-1.amazonaws.com/bkt/${key}${q}`, true],
      [`https://bkt.s3.us-east-1.amazonaws.com/${key}${q}`, true],
      [`http://s3.us-east-1.amazonaws.com/bkt/${key}${q}`, false],
      [`https://evil.example.com/bkt/${key}${q}`, false],
      [`https://s3.us-east-1.amazonaws.com:8443/bkt/${key}${q}`, false],
      [`https://s3-website.us-east-1.amazonaws.com/bkt/${key}${q}`, false],
    ]) assert.equal(up.parsePoolHead(answer(url), [pname(1)], OWNER, null, '1').ok, ok, url);
  } finally { up.allowHttpForTests(true); }
});

test('review b1 r3: a local coordinator\'s head link may have no bucket segment, as its uploads may', () => {
  const expMs = Date.now() + 5 * 60 * 1000;
  const signedAt = Math.floor(expMs / 1000) * 1000 - 5 * 60 * 1000;
  const key = keyOf(pname(1));
  const url = `http://127.0.0.1:9/${key}?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential=AKIDTEST%2F20261231%2Fus-east-1%2Fs3%2Faws4_request&X-Amz-Date=${amzDate(signedAt)}&X-Amz-Expires=300&X-Amz-SignedHeaders=host&X-Amz-Signature=abc`;
  const r = up.parsePoolHead({ epoch: 1, expires_at: iso(expMs), heads: [{ key, url }], unknown: [] }, [pname(1)], OWNER, null, '1');
  assert.equal(r.ok, true, r.because);
});

test('review b1 r4: exactness cases that keep the count right, and an extra upload', async () => {
  const b = await bucket();
  try {
    const names = [pname(1), pname(2)];
    const cases = {
      'a repeated head (count kept)': [[pname(1)], (d) => { d.heads.push(d.heads[0]); }],
      'unknown swapped for an unasked name': [[], (d) => { d.unknown = [pname(1), pname(7)]; }],
      'unknown twice (count kept)': [[], (d) => { d.unknown = [pname(1), pname(2), pname(2)]; }],
      'two path segments before the key': [[pname(1)], (d) => { d.heads[0].url = d.heads[0].url.replace('/bucket/', '/bucket/extra/'); }],
    };
    up.allowHttpForTests(true);
    for (const [what, [rows, tamper]] of Object.entries(cases)) {
      assert.equal((await up.askPoolHead(coordinator(b, { rows, tamper }).macRequest, names, OWNER, null, '1')).ok, false, what);
    }
    const extra = coordinator(b, { tamper: (d) => { d.pool_uploads.push(d.pool_uploads[0]); } });
    assert.equal((await up.askPoolGrant(extra.macRequest, [entry(1)], OWNER, null, '1')).ok, false, 'an extra pool upload');
    const g = await up.askPoolGrant(coordinator(b).macRequest, [entry(1)], OWNER, null, '1');
    assert.equal(g.period, '2026-W53', 'the period is passed on');
  } finally { await b.close(); }
});

test('review b1 r4: no seals is unreadable; storedMatches needs a stored kind; Content-Length must be digits; any 5xx retries', async () => {
  const found = { kind: 'found', etag: 'a'.repeat(32), length: 5000 };
  assert.deepEqual(up.headProves(found, []), { verdict: 'unreadable' });
  assert.deepEqual(up.headProves(found, undefined), { verdict: 'unreadable' });
  assert.equal(up.storedMatches({ kind: 'exists', etag: 'a'.repeat(32) }, 'a'.repeat(32)), false);
  const b = await bucket();
  try {
    const c = coordinator(b, { rows: [pname(1)] });
    const h = await up.askPoolHead(c.macRequest, [pname(1)], OWNER, null, '1');
    const url = h.heads.get(pname(1)).url;
    const fake = async () => ({ status: 200, body: null, headers: { get: (n) => ({ etag: '"' + 'a'.repeat(32) + '"', 'content-length': '0x10' })[n] } });
    assert.equal((await up.headPool(fake, url)).length, null, 'a non-digit length is unreadable');
    b.script.set(keyOf(pname(1)), [[502], [504]]);
    assert.equal((await up.headPool(fetch, url)).kind, 'retry', '502');
    assert.equal((await up.headPool(fetch, url)).kind, 'retry', '504');
  } finally { await b.close(); }
});

test('review b1 r5: only readable seals are compared; a virtual-hosted head link is its key alone; heads need a readable expires_at; remaining is checked', async () => {
  const found = { kind: 'found', etag: 'a'.repeat(32), length: 5000 };
  const seal = { md5: 'a'.repeat(32), size: 5000 };
  const other = { md5: 'b'.repeat(32), size: 5000 };
  for (const junk of [[null], [{}], [{ md5: 'A'.repeat(32), size: 5000 }], [{ md5: 'a'.repeat(32), size: '5000' }], [{ md5: 'a'.repeat(32), size: -1 }]]) {
    assert.deepEqual(up.headProves(found, junk), { verdict: 'unreadable' }, JSON.stringify(junk));
  }
  assert.deepEqual(up.headProves(found, [{}, other]), { verdict: 'mismatch' }, 'a readable seal beside junk still decides');
  assert.deepEqual(up.headProves(found, [null, seal]), { verdict: 'proved', seal });
  const b = await bucket();
  try {
    up.allowHttpForTests(true);
    const names = [pname(1)];
    const vh = (withBucket) => (d) => { const h = d.heads[0]; const q = h.url.slice(h.url.indexOf('?')); h.url = `http://bkt.s3.us-east-1.amazonaws.com/${withBucket ? 'bkt/' : ''}${h.key.split('/').map(encodeURIComponent).join('/')}${q}`; };
    const bad = await up.askPoolHead(coordinator(b, { rows: names, tamper: vh(true) }).macRequest, names, OWNER, null, '1');
    assert.equal(bad.ok, false, 'a virtual-hosted bucket with a bucket segment too');
    assert.match(bad.out.because, /virtual-hosted/);
    const good = await up.askPoolHead(coordinator(b, { rows: names, tamper: vh(false) }).macRequest, names, OWNER, null, '1');
    assert.equal(good.ok, true, 'CONTROL: the key alone under a virtual-hosted bucket');
    const noExp = (d) => { d.expires_at = 'soon'; };
    assert.equal((await up.askPoolHead(coordinator(b, { rows: names, tamper: noExp }).macRequest, names, OWNER, null, '1')).ok, false, 'heads with no readable expires_at');
    assert.equal((await up.askPoolHead(coordinator(b, { rows: [], tamper: noExp }).macRequest, names, OWNER, null, '1')).ok, true, 'CONTROL: no heads, nothing to time');
    const rem = async (r) => (await up.askPoolGrant(coordinator(b, { tamper: (d) => { d.remaining = r; } }).macRequest, [entry(1)], OWNER, null, '1')).remaining;
    assert.deepEqual(await rem({ objects: 3, bytes: 100 }), { objects: 3, bytes: 100 });
    assert.deepEqual(await rem({ objects: null, bytes: 7 }), { objects: null, bytes: 7 }, 'null is no limit');
    for (const r of [{ objects: -1, bytes: 1 }, { objects: '3', bytes: 1 }, { objects: 1.5, bytes: 1 }, { objects: 1 }, [1, 2], 5, null]) {
      assert.equal(await rem(r), null, JSON.stringify(r));
    }
  } finally { await b.close(); }
});

test('review b1 r6: a pool grant outside tests sends only to S3 over https; expires_at, the five-segment key, the HEAD timeout and edges', async () => {
  const b = await bucket();
  try {
    const e = entry(1);
    const answer = async () => (await coordinator(b).macRequest('POST', up.GRANT_ROUTE, up.poolGrantBody([e]))).data;
    const rehost = (d, base) => { const u = d.pool_uploads[0]; u.url = base + u.url.slice(b.base.length); return d; };
    up.allowHttpForTests(false);
    try {
      assert.equal(up.parsePoolGrant(rehost(await answer(), 'https://s3.us-east-1.amazonaws.com'), [e], OWNER, null, '1').ok, true, 'CONTROL: https to S3');
      for (const base of ['https://evil.example.com', 'http://evil.example.com', 'http://s3.us-east-1.amazonaws.com', 'https://s3.us-east-1.amazonaws.com:8443']) {
        assert.equal(up.parsePoolGrant(rehost(await answer(), base), [e], OWNER, null, '1').ok, false, base);
      }
    } finally { up.allowHttpForTests(true); }
    for (const exp of ['soon', undefined, null]) {
      const d = await answer(); d.expires_at = exp;
      assert.equal(up.parsePoolGrant(d, [e], OWNER, null, '1').ok, false, `pool grant expires_at ${exp}`);
    }
    const six = (d, list) => { const u = d[list][0]; u.key += '/extra'; const i = u.url.indexOf('?'); u.url = u.url.slice(0, i) + '/extra' + u.url.slice(i); };
    const g6 = await answer(); six(g6, 'pool_uploads');
    assert.equal(up.parsePoolGrant(g6, [e], OWNER, null, '1').ok, false, 'a six-segment pool key in a grant');
    assert.equal((await up.askPoolHead(coordinator(b, { rows: [pname(1)], tamper: (d) => six(d, 'heads') }).macRequest, [pname(1)], OWNER, null, '1')).ok, false, 'a six-segment pool key in a head');
    // A long key: refused by length before anything else.
    const longOrg = 'o'.repeat(1100);
    const hl = await up.askPoolHead(coordinator(b, { rows: [pname(1)], owner: `${longOrg}/acct1` }).macRequest, [pname(1)], null, null, '1');
    assert.equal(hl.ok, false, 'a head key over the key limit');
    // MIN_LINK_S at its edge: 60 s is accepted, 59 s refused.
    const life = (s) => (d) => { d.heads[0].url = d.heads[0].url.replace('X-Amz-Expires=300', `X-Amz-Expires=${s}`); d.expires_at = iso(Date.parse(d.expires_at) - (300 - s) * 1000); };
    assert.equal((await up.askPoolHead(coordinator(b, { rows: [pname(1)], tamper: life(60) }).macRequest, [pname(1)], OWNER, null, '1')).ok, true, 'CONTROL: 60 s');
    assert.equal((await up.askPoolHead(coordinator(b, { rows: [pname(1)], tamper: life(59) }).macRequest, [pname(1)], OWNER, null, '1')).ok, false, '59 s');
    // Each request carries its own nonce.
    const c = coordinator(b, { rows: [pname(1)] });
    await up.askPoolHead(c.macRequest, [pname(1)], OWNER, null, '1'); await up.askPoolHead(c.macRequest, [pname(1)], OWNER, null, '1');
    await up.askPoolGrant(c.macRequest, [e], OWNER, null, '1'); await up.askPoolGrant(c.macRequest, [entry(2)], OWNER, null, '1');
    const nonces = c.bodies.map(([, body]) => body.nonce);
    assert.ok(nonces.every((n) => typeof n === 'string' && /^[0-9a-f]{32}$/.test(n)), 'a nonce on every request');
    assert.equal(new Set(nonces).size, nonces.length, 'never the same nonce twice');
    const url = (await up.askPoolHead(coordinator(b, { rows: [pname(1)] }).macRequest, [pname(1)], OWNER, null, '1')).heads.get(pname(1)).url;
    // A HEAD that never answers ends at its timeout as a retry.
    const hang = (u, opts) => new Promise((_, reject) => opts.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))));
    // Raced with the test's own timer: a HEAD that never times out fails here and the bucket still closes (finally).
    let timer;
    const stalled = new Promise((r) => { timer = setTimeout(() => r('stalled'), 2000); });
    const timed = await Promise.race([up.headPool(hang, url, 50), stalled]);
    clearTimeout(timer);
    assert.deepEqual(timed, { kind: 'retry', status: null, code: 'timeout' });
    // An uppercase ETag is read as the same MD5; a 204 is not a found object.
    const md5 = 'a'.repeat(32);
    const answering = (status) => async () => ({ status, body: null, headers: { get: (n) => ({ etag: '"' + md5.toUpperCase() + '"', 'content-length': '5' })[n] } });
    const f = await up.headPool(answering(200), url);
    assert.deepEqual(up.headProves(f, [{ md5, size: 5 }]).verdict, 'proved', 'an uppercase ETag');
    assert.equal((await up.headPool(answering(204), url)).kind, 'refused', 'a 204');
  } finally { await b.close(); }
});

test('review b1 r7: a name in both lists with another left out; empty owner segments before the owner is known; lifetime; stored ETag case', async () => {
  const b = await bucket();
  try {
    up.allowHttpForTests(true);
    // Both lists name A and B is missing: the count is short only if the repeat is caught first, so only that line refuses.
    const both = (d) => { d.unknown = [pname(1)]; };
    const r = await up.askPoolHead(coordinator(b, { rows: [pname(1)], tamper: both }).macRequest, [pname(1), pname(2)], OWNER, null, '1');
    assert.equal(r.ok, false, 'a name in heads and unknown');
    assert.match(r.out.because, /twice/);
    // With no owner known yet, an empty org or account segment is refused in a head and in a grant.
    for (const owner of ['/acct1', 'org1/']) {
      const h = await up.askPoolHead(coordinator(b, { rows: [pname(1)], owner }).macRequest, [pname(1)], null, null, '1');
      assert.equal(h.ok, false, `head under '${owner}'`);
      assert.match(h.out.because, /<org>\/<account>\/<epoch>/);
      const g = await up.askPoolGrant(coordinator(b, { owner }).macRequest, [entry(1)], null, null, '1');
      assert.equal(g.ok, false, `grant under '${owner}'`);
      assert.match(g.out.because, /<org>\/<account>\/<epoch>/);
    }
    assert.equal((await up.askPoolHead(coordinator(b, { rows: [pname(1)] }).macRequest, [pname(1)], null, null, '1')).ok, true, 'CONTROL: a full owner with none known');
    // The grant's lifetime is its links' X-Amz-Expires (900 s in this coordinator).
    const g = await up.askPoolGrant(coordinator(b).macRequest, [entry(1), entry(2)], OWNER, null, '1');
    assert.equal(g.lifetimeMs, 900 * 1000);
    // A stored ETag in uppercase hex is the same MD5.
    assert.equal(up.storedMatches({ kind: 'stored', etag: 'A'.repeat(32) }, 'a'.repeat(32)), true);
    assert.equal(up.storedMatches({ kind: 'stored', etag: 'B'.repeat(32) }, 'a'.repeat(32)), false, 'CONTROL: another MD5');
  } finally { await b.close(); }
});

test('review b1 r8: what the parsers hand on is exact; edges of the head window, the local coordinator, names and sizes, a 500', async () => {
  const b = await bucket();
  try {
    up.allowHttpForTests(true);
    const host = new URL(b.base).host;
    // A grant's values, read against what the coordinator sent.
    let sent;
    const g = await up.askPoolGrant(coordinator(b, { tamper: (d) => { sent = JSON.parse(JSON.stringify(d)); } }).macRequest, [entry(1)], null, null, '1');
    assert.equal(g.ok, true);
    assert.equal(g.bucketPrefix, `${host}/bucket/`);
    assert.equal(g.expiresAtMs, Date.parse(sent.expires_at));
    assert.equal(g.uploads[0].retainMs, Date.parse(sent.pool_uploads[0].headers['x-amz-object-lock-retain-until-date']));
    assert.equal(g.owner, OWNER, 'the owner read from the answer when none was known');
    let hsent;
    const h = await up.askPoolHead(coordinator(b, { rows: [pname(1)], tamper: (d) => { hsent = JSON.parse(JSON.stringify(d)); } }).macRequest, [pname(1)], null, null, '1');
    assert.equal(h.ok, true);
    assert.equal(h.bucketPrefix, `${host}/bucket/`);
    assert.equal(h.expiresAtMs, Date.parse(hsent.expires_at));
    assert.equal(h.owner, OWNER);
    // The five-minute head window, just past it: 301 s.
    const past = (d) => { d.heads[0].url = d.heads[0].url.replace('X-Amz-Expires=300', 'X-Amz-Expires=301'); d.expires_at = iso(Date.parse(d.expires_at) + 1000); };
    assert.equal((await up.askPoolHead(coordinator(b, { rows: [pname(1)], tamper: past }).macRequest, [pname(1)], OWNER, null, '1')).ok, false, '301 s');
    // A key over S3's limit in bytes, under it in characters.
    const wide = `${'\u00e9'.repeat(600)}/acct1`;
    assert.equal((await up.askPoolHead(coordinator(b, { rows: [pname(1)], owner: wide }).macRequest, [pname(1)], null, null, '1')).ok, false, 'a key of 1278 bytes in 678 characters');
    // Names and sizes are refused before anything is sent.
    const c = coordinator(b);
    for (const name of ['a'.repeat(65), 'x' + 'a'.repeat(64), 'A'.repeat(64)]) {
      assert.equal((await up.askPoolGrant(c.macRequest, [{ name, object: entry(1).object }], OWNER, null, '1')).ok, false, `grant name ${name.slice(0, 4)}.. (${name.length})`);
      assert.equal((await up.askPoolHead(c.macRequest, [name], OWNER, null, '1')).ok, false, `head name ${name.slice(0, 4)}.. (${name.length})`);
    }
    assert.equal((await up.askPoolGrant(c.macRequest, [{ name: pname(1), object: Buffer.alloc(up.MAX_OBJECT + 1) }], OWNER, null, '1')).ok, false, 'one byte over MAX_OBJECT');
    assert.equal(c.bodies.length, 0, 'nothing was sent');
    // A 500, S3's usual transient error, is a retry.
    const url = h.heads.get(pname(1)).url;
    b.script.set(keyOf(pname(1)), [[500]]);
    assert.equal((await up.headPool(fetch, url)).kind, 'retry', '500');
  } finally { await b.close(); }
});

test('review b1 r8: with the test seam off, a loopback link is accepted only when the coordinator is on this Mac', async () => {
  const b = await bucket();
  const was = process.env.AGENT_WORKFORCE_TUNNEL_COORDINATOR;
  try {
    up.allowHttpForTests(false);
    delete process.env.AGENT_WORKFORCE_TUNNEL_COORDINATOR;
    assert.equal((await up.askPoolGrant(coordinator(b).macRequest, [entry(1)], OWNER, null, '1')).ok, false, 'CONTROL: the real coordinator never names a loopback url');
    assert.equal((await up.askPoolHead(coordinator(b, { rows: [pname(1)] }).macRequest, [pname(1)], OWNER, null, '1')).ok, false, 'CONTROL: nor a loopback head link');
    process.env.AGENT_WORKFORCE_TUNNEL_COORDINATOR = 'http://127.0.0.1:9';
    assert.equal((await up.askPoolGrant(coordinator(b).macRequest, [entry(1)], OWNER, null, '1')).ok, true, 'a coordinator on this Mac may name its own bucket');
    assert.equal((await up.askPoolHead(coordinator(b, { rows: [pname(1)] }).macRequest, [pname(1)], OWNER, null, '1')).ok, true, 'and its own head links');
  } finally {
    if (was === undefined) delete process.env.AGENT_WORKFORCE_TUNNEL_COORDINATOR; else process.env.AGENT_WORKFORCE_TUNNEL_COORDINATOR = was;
    up.allowHttpForTests(true);
    await b.close();
  }
});

test('review b1 r9: one key rule for every link, at its exact limit; the shortest link sets the lifetime; period only as text', async () => {
  const b = await bucket();
  try {
    up.allowHttpForTests(true);
    // A key of exactly 1024 bytes is accepted and 1025 refused; an org of 946 characters makes 1024 with /acct1/1/pool/<64 hex>.
    const at = (orgLen, ch = 'o') => `${ch.repeat(orgLen)}/acct1`;
    assert.equal(Buffer.byteLength(keyOf(pname(1), at(946))), 1024, 'FIXTURE: the 1024-byte key');
    assert.equal((await up.askPoolGrant(coordinator(b, { owner: at(946) }).macRequest, [entry(1)], null, null, '1')).ok, true, 'CONTROL: 1024 bytes');
    const over = await up.askPoolGrant(coordinator(b, { owner: at(947) }).macRequest, [entry(1)], null, null, '1');
    assert.equal(over.ok, false, '1025 bytes');
    assert.match(over.out.because, /no usable key/);
    // Bytes, not characters, in a grant too: 678 characters, 1278 bytes.
    const wide = await up.askPoolGrant(coordinator(b, { owner: `${'\u00e9'.repeat(600)}/acct1` }).macRequest, [entry(1)], null, null, '1');
    assert.equal(wide.ok, false, 'a wide key in a grant');
    assert.match(wide.out.because, /no usable key/);
    // The shortest link sets the grant's lifetime: one link signed for 840 s (still within the slack of expires_at).
    // The short one is first, so neither "the last wins" nor "the first wins" can pass for the minimum.
    const short = (d) => { d.pool_uploads[1].url = d.pool_uploads[1].url.replace('X-Amz-Expires=900', 'X-Amz-Expires=840'); };
    const shortFirst = (d) => { d.pool_uploads[0].url = d.pool_uploads[0].url.replace('X-Amz-Expires=900', 'X-Amz-Expires=840'); };
    const g = await up.askPoolGrant(coordinator(b, { tamper: short }).macRequest, [entry(1), entry(2)], OWNER, null, '1');
    assert.equal(g.ok, true, g.out && g.out.because);
    assert.equal(g.lifetimeMs, 840 * 1000);
    const g0 = await up.askPoolGrant(coordinator(b, { tamper: shortFirst }).macRequest, [entry(1), entry(2)], OWNER, null, '1');
    assert.equal(g0.lifetimeMs, 840 * 1000, 'the short link first');
    // period is handed on only as text.
    const p5 = await up.askPoolGrant(coordinator(b, { tamper: (d) => { d.period = 5; } }).macRequest, [entry(1)], OWNER, null, '1');
    assert.equal(p5.period, null);
  } finally { await b.close(); }
});

test('review b1 r10: a link signed to end after expires_at is refused too; an empty chunk key; the accepted edges; safe integers', async () => {
  const b = await bucket();
  try {
    up.allowHttpForTests(true);
    // Both directions of the signed-time check: expires_at two minutes BEFORE the links end (the older tests move it after).
    const early = (d) => { d.expires_at = iso(Date.parse(d.expires_at) - 120 * 1000); };
    const g = await up.askPoolGrant(coordinator(b, { tamper: early }).macRequest, [entry(1)], OWNER, null, '1');
    assert.equal(g.ok, false, 'a pool grant whose links outlast expires_at');
    assert.match(g.out.because, /signed time/);
    const h = await up.askPoolHead(coordinator(b, { rows: [pname(1)], tamper: early }).macRequest, [pname(1)], OWNER, null, '1');
    assert.equal(h.ok, false, 'a head link that outlasts expires_at');
    assert.match(h.out.because, /signed time/);
    const within = (d) => { d.expires_at = iso(Date.parse(d.expires_at) - 50 * 1000); };
    assert.equal((await up.askPoolGrant(coordinator(b, { tamper: within }).macRequest, [entry(1)], OWNER, null, '1')).ok, true, 'CONTROL: 50 s, inside the slack');
    // A chunk grant's key that is empty, with a url ending at the bucket, is refused (pool keys have a second check).
    const c = { object: crypto.randomBytes(up.MIN_OBJECT) };
    const md5 = crypto.createHash('md5').update(c.object).digest('base64');
    const chunk = (key) => ({ expires_at: '2030-01-01T00:15:00Z', uploads: [{ key, url: `http://bucket.example/b/${key}?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential=c&X-Amz-Date=20300101T000000Z&X-Amz-Expires=900&X-Amz-SignedHeaders=${encodeURIComponent(SIGNED)}&X-Amz-Signature=00`, headers: { 'Content-MD5': md5, 'If-None-Match': '*', 'X-Amz-Object-Lock-Mode': 'COMPLIANCE', 'X-Amz-Object-Lock-Retain-Until-Date': '2030-02-03T00:00:00Z' } }] });
    assert.equal(up.parseGrant(chunk('a/k'), [c]).ok, true, 'CONTROL: a chunk key');
    const empty = up.parseGrant(chunk(''), [c]);
    assert.equal(empty.ok, false, 'an empty chunk key');
    assert.match(empty.because, /no usable key/);
    // The accepted edges: 500 entries and 500 names, objects of exactly MIN_OBJECT and MAX_OBJECT bytes.
    const cc = coordinator(b);
    const many = Array.from({ length: up.MAX_PER_GRANT }, (_, i) => entry(i, up.MIN_OBJECT));
    await up.askPoolGrant(cc.macRequest, many, OWNER, null, '1');
    assert.equal(cc.bodies.length, 1, '500 entries are sent');
    const hc = coordinator(b, { rows: [] });
    await up.askPoolHead(hc.macRequest, many.map((e) => e.name), OWNER, null, '1');
    assert.equal(hc.bodies.length, 1, '500 names are sent');
    const ec = coordinator(b);
    await up.askPoolGrant(ec.macRequest, [{ name: pname(1), object: Buffer.alloc(up.MIN_OBJECT) }, { name: pname(2), object: Buffer.alloc(up.MAX_OBJECT) }], OWNER, null, '1');
    assert.equal(ec.bodies.length, 1, 'objects of MIN_OBJECT and MAX_OBJECT bytes are sent');
    // Safe integers: a length past 2^53 is unreadable (never a rotation), and remaining of 2^53 is no reading.
    const seal = { md5: 'a'.repeat(32), size: 5 };
    assert.deepEqual(up.headProves({ kind: 'found', etag: 'a'.repeat(32), length: 1e20 }, [seal]), { verdict: 'unreadable' });
    const rem = await up.askPoolGrant(coordinator(b, { tamper: (d) => { d.remaining = { objects: 2 ** 53, bytes: 1 }; } }).macRequest, [entry(1)], OWNER, null, '1');
    assert.equal(rem.remaining, null, 'remaining of 2^53');
    // Unexpected chunk uploads in a pool grant, in a shape that is not an array.
    assert.equal((await up.askPoolGrant(coordinator(b, { tamper: (d) => { d.uploads = {}; } }).macRequest, [entry(1)], OWNER, null, '1')).ok, false, 'uploads: {}');
  } finally { await b.close(); }
});
