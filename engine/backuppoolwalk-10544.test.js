'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#10544 poolup slice c2a: storing one batch of pool chunk names (engine/backuppoolwalk.js storeBatch, plan section
 * 3 "WALK"). A real name table in a sandbox. A local HTTP server stands in for the bucket: a write-once PUT, ETag = hex
 * MD5, a HEAD with ETag and Content-Length, and a PutObjectRetention (?retention=). A stub macRequest answers the grant,
 * pool-head and /extend routes in kosmos-relay's shapes. Nothing leaves the machine. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');
const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-poolwalk-10544-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
const bs = require('./backupstate');
const pt = require('./backuppooltable');
const up = require('./backupupload');
const pw = require('./backuppoolwalk');
up.allowHttpForTests(true);
test.after(() => fs.rmSync(SANDBOX, { recursive: true, force: true }));

const md5b64 = (b) => crypto.createHash('md5').update(b).digest('base64');
const md5hex = (b) => crypto.createHash('md5').update(b).digest('hex');
const pname = (i) => crypto.createHash('sha256').update(`pool ${i}`).digest('hex');
const iso = (ms) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');
const amzDate = (ms) => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
const SIGNED = 'content-length;content-md5;host;if-none-match;x-amz-object-lock-mode;x-amz-object-lock-retain-until-date';
const OWNER = 'org1/acct1';
const DAY = 86400 * 1000;
const FLOOR = Date.now() + 20 * DAY;   // the manifest lock: a 33-day grant or extension is past it
const keyOf = (name) => `${OWNER}/1/pool/${name}`;
const bytesOf = (i) => crypto.createHash('sha512').update(`bytes ${i}`).digest().toString('hex').repeat(80).slice(0, up.MIN_OBJECT + i);
const object = (i) => Buffer.from(bytesOf(i));
const item = (i, calls) => ({ name: pname(i), seal: () => { if (calls) calls.push(i); return object(i); } });

/* The bucket. `stored` key -> bytes; `script` key -> [[status, headers, body]] answered first, one per request. */
async function bucket() {
  const stored = new Map(), script = new Map(), seen = [], retained = new Map();
  const srv = http.createServer((req, res) => {
    const parts = []; req.on('data', (c) => parts.push(c)); req.on('end', () => {
      const u = new URL(req.url, 'http://x');
      const key = decodeURIComponent(u.pathname).replace(/^\/bucket\//, '');
      const kind = u.searchParams.has('retention') ? 'RETENTION' : req.method;
      seen.push([kind, key]);
      const q = script.get(`${kind} ${key}`);
      if (q && q.length) { const [status, headers, body] = q.shift(); res.writeHead(status, headers || {}); return res.end(body || ''); }
      if (kind === 'RETENTION') {
        if (!stored.has(key)) { res.statusCode = 404; return res.end('<Error><Code>NoSuchKey</Code></Error>'); }
        retained.set(key, true); res.statusCode = 200; return res.end();
      }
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
  return { stored, script, seen, retained, base, close: () => new Promise((r) => { srv.closeAllConnections && srv.closeAllConnections(); srv.close(r); }) };
}
const link = (b, key, signedAt, expires, signed, extra = '') => `${b.base}/bucket/${key.split('/').map(encodeURIComponent).join('/')}?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential=AKIDTEST%2F20261231%2Fus-east-1%2Fs3%2Faws4_request&X-Amz-Date=${amzDate(signedAt)}&X-Amz-Expires=${expires}&X-Amz-SignedHeaders=${signed}${extra}&X-Amz-Signature=abc`;

/* The coordinator: a pool row for every name it granted or was told of (`rows`). `remaining` on every grant; `refuse`
   (route) -> an answer to return instead. */
function coordinator(b, opts) {
  const o = opts || {};
  const rows = new Set(o.rows || []);
  const calls = [];
  const macRequest = async (method, route, body) => {
    calls.push([route, body]);
    if (o.refuse && o.refuse[route]) return o.refuse[route];
    const now = Date.now();
    if (route === up.GRANT_ROUTE) {
      const expMs = now + 15 * 60 * 1000;
      const signedAt = Math.floor(expMs / 1000) * 1000 - 15 * 60 * 1000;
      const retain = iso(signedAt + 33 * DAY);
      const pool_uploads = body.pool.map((p) => {
        rows.add(p.name);
        const key = keyOf(p.name);
        return { key, url: link(b, key, signedAt, 900, SIGNED), headers: { 'content-md5': p.md5, 'if-none-match': '*', 'x-amz-object-lock-mode': 'COMPLIANCE', 'x-amz-object-lock-retain-until-date': retain } };
      });
      const data = { epoch: 1, period: '2026-W53', retain_until: retain, expires_at: iso(expMs), uploads: [], pool_uploads };
      if (o.remaining) data.remaining = o.remaining;
      return { ok: true, data };
    }
    if (route === up.POOL_HEAD_ROUTE) {
      const expMs = now + 5 * 60 * 1000;
      const signedAt = Math.floor(expMs / 1000) * 1000 - 5 * 60 * 1000;
      const heads = [], unknown = [];
      for (const n of body.names) if (rows.has(n)) heads.push({ key: keyOf(n), url: link(b, keyOf(n), signedAt, 300, 'host') }); else unknown.push(n);
      return { ok: true, data: { epoch: 1, expires_at: iso(expMs), heads, unknown } };
    }
    if (route === up.EXTEND_ROUTE) {
      const expMs = now + 15 * 60 * 1000;
      const signedAt = Math.floor(expMs / 1000) * 1000 - 15 * 60 * 1000;
      const retain = iso(signedAt + 33 * DAY);
      const xml = up.retentionXml(retain);
      const extensions = [], unknown = [];
      for (const n of body.names) {
        if (!rows.has(n)) { unknown.push(n); continue; }
        extensions.push({ key: keyOf(n), url: link(b, keyOf(n), signedAt, 900, 'content-length%3Bcontent-md5%3Bhost', '&retention='), headers: { 'content-md5': md5b64(Buffer.from(xml)) }, body: xml });
      }
      return { ok: true, data: { epoch: 1, period: '2026-W53', retain_until: retain, expires_at: iso(expMs), extensions, unknown, allowance: { objects: 1000, bytes: null }, remaining: { objects: 990, bytes: null }, pool_lists_remaining: 39, manifests_remaining: 20 } };
    }
    throw new Error(`unexpected route ${route}`);
  };
  return { macRequest, calls, rows, routes: () => calls.map(([r]) => r) };
}

let tn = 0;
const newTable = async () => { tn += 1; return pt.startTable(`o${tn}`, `m${tn}`, bs.forEpoch({}, '1', { memberKeyId: 'ab'.repeat(16) })); };
const sealOf = (i, period = '2026-W52') => ({ md5: md5hex(object(i)), size: object(i).length, period });
const ctx = { owner: OWNER, epoch: '1', period: '2026-W53', floorMs: FLOOR };
const runOf = (over) => Object.assign({ charge: 0, worstCase: 1000, weeklyCost: 10 }, over);
const deps = (c, over) => Object.assign({ macRequest: c.macRequest, sleep: async () => {} }, over);
const at = async (fn) => { const b = await bucket(); try { return await fn(b); } finally { await b.close(); } };

test('a new name is sealed once, journaled before its PUT, granted, PUT and proved at the grant\'s lock', () => at(async (b) => {
  const t = await newTable(), c = coordinator(b), calls = [], run = runOf();
  const r = await pw.storeBatch(deps(c), t, [item(1, calls), item(2, calls), item(1, calls)], ctx, run);
  assert.equal(r.ok, true, r.because);
  assert.deepEqual(calls, [1, 2], 'each name sealed once, the repeat skipped');
  assert.deepEqual([...r.proved.keys()], [pname(1), pname(2)]);
  assert.equal(r.proved.get(pname(1)).key, keyOf(pname(1)));
  assert.ok(r.proved.get(pname(1)).lockedUntilMs > FLOOR);
  const e = await t.entry(pname(1));
  assert.equal(e.proved.md5, md5hex(object(1)));
  assert.equal(e.proved.lock, r.proved.get(pname(1)).lockedUntilMs);
  assert.ok(b.stored.has(keyOf(pname(1))));
  assert.deepEqual(c.routes(), [up.GRANT_ROUTE], 'one grant, nothing else asked');
  assert.equal(run.charge, 2, 'charged per name granted');
}));

test('a name PROVED past the manifest lock is listed with nothing asked or sealed', () => at(async (b) => {
  const t = await newTable(), c = coordinator(b), calls = [];
  await t.addSeal(pname(1), sealOf(1));
  await t.prove(pname(1), { md5: sealOf(1).md5, size: sealOf(1).size, lock: FLOOR + DAY });
  const r = await pw.storeBatch(deps(c), t, [item(1, calls)], ctx, runOf());
  assert.equal(r.ok, true, r.because);
  assert.equal(r.proved.get(pname(1)).lockedUntilMs, FLOOR + DAY);
  assert.deepEqual(c.calls, []);
  assert.deepEqual(calls, []);
}));

test('a name PROVED short of the manifest lock is extended, and listed at its new lock', () => at(async (b) => {
  const t = await newTable(), c = coordinator(b, { rows: [pname(1)] }), run = runOf();
  b.stored.set(keyOf(pname(1)), object(1));
  await t.addSeal(pname(1), sealOf(1));
  await t.prove(pname(1), { md5: sealOf(1).md5, size: sealOf(1).size, lock: Date.now() + DAY });
  const r = await pw.storeBatch(deps(c), t, [item(1)], ctx, run);
  assert.equal(r.ok, true, r.because);
  assert.ok(r.proved.get(pname(1)).lockedUntilMs > FLOOR);
  assert.deepEqual(c.routes(), [up.EXTEND_ROUTE]);
  assert.ok(b.retained.has(keyOf(pname(1))));
  assert.equal(run.charge, 1);
}));

test('a CANDIDATE whose HEAD matches a seal is proved, then extended so its real lock is journaled', () => at(async (b) => {
  const t = await newTable(), c = coordinator(b, { rows: [pname(1)] }), calls = [];
  b.stored.set(keyOf(pname(1)), object(1));
  await t.addSeal(pname(1), sealOf(1));
  const r = await pw.storeBatch(deps(c), t, [item(1, calls)], ctx, runOf());
  assert.equal(r.ok, true, r.because);
  assert.deepEqual(c.routes(), [up.POOL_HEAD_ROUTE, up.EXTEND_ROUTE]);
  assert.deepEqual(calls, [], 'nothing sealed: the HEAD proved the stored object');
  const e = await t.entry(pname(1));
  assert.ok(e.proved.lock > FLOOR, 'the extension\'s lock, not HEAD_LOCK');
  assert.equal(r.proved.get(pname(1)).lockedUntilMs, e.proved.lock);
}));

test('a CANDIDATE whose HEAD answers 404 or 403 is POSSIBLY ABSENT: a new seal and PUT', () => at(async (b) => {
  for (const status of [404, 403]) {
    const t = await newTable(), c = coordinator(b, { rows: [pname(10 + status)] });
    const i = 10 + status;
    await t.addSeal(pname(i), sealOf(i));
    if (status === 403) b.script.set(`HEAD ${keyOf(pname(i))}`, [[403]]);
    const r = await pw.storeBatch(deps(c), t, [item(i)], ctx, runOf());
    assert.equal(r.ok, true, `${status}: ${r.because}`);
    assert.deepEqual(c.routes(), [up.POOL_HEAD_ROUTE, up.GRANT_ROUTE], `${status}`);
    assert.ok(b.stored.has(keyOf(pname(i))));
  }
}));

test('a CANDIDATE the relay calls unknown loses its seals and goes on as a new name', () => at(async (b) => {
  const t = await newTable(), c = coordinator(b);
  await t.addSeal(pname(1), sealOf(1, '2026-W40'));
  const r = await pw.storeBatch(deps(c), t, [item(1)], ctx, runOf());
  assert.equal(r.ok, true, r.because);
  assert.deepEqual(c.routes(), [up.POOL_HEAD_ROUTE, up.GRANT_ROUTE]);
  const e = await t.entry(pname(1));
  assert.equal(e.proved.period, '2026-W53', 'proved with the new seal, the old one dropped');
}));

test('a CANDIDATE whose HEAD is a 200 matching no seal ROTATES', () => at(async (b) => {
  const t = await newTable(), c = coordinator(b, { rows: [pname(1)] });
  b.stored.set(keyOf(pname(1)), object(99));
  await t.addSeal(pname(1), sealOf(1));
  const r = await pw.storeBatch(deps(c), t, [item(1)], ctx, runOf());
  assert.equal(r.ok, false);
  assert.equal(r.end, 'rotate');
}));

test('a PUT\'s 412 is settled by a HEAD: a match proves it, a 200 matching none ROTATES, a 403 is access', () => at(async (b) => {
  // A match: the object S3 holds is these sealed bytes (a lost 200 from an earlier run).
  let t = await newTable(), c = coordinator(b);
  b.stored.set(keyOf(pname(1)), object(1));
  let r = await pw.storeBatch(deps(c), t, [item(1)], ctx, runOf());
  assert.equal(r.ok, true, r.because);
  assert.deepEqual(c.routes(), [up.GRANT_ROUTE, up.POOL_HEAD_ROUTE, up.EXTEND_ROUTE]);
  // Another object at the key.
  t = await newTable(); c = coordinator(b);
  b.stored.set(keyOf(pname(2)), object(98));
  r = await pw.storeBatch(deps(c), t, [item(2)], ctx, runOf());
  assert.equal(r.end, 'rotate');
  // A 403 after a 412: the object exists, so this is never possibly absent.
  t = await newTable(); c = coordinator(b);
  b.stored.set(keyOf(pname(3)), object(3));
  b.script.set(`HEAD ${keyOf(pname(3))}`, [[403]]);
  r = await pw.storeBatch(deps(c), t, [item(3)], ctx, runOf());
  assert.equal(r.end, 'access');
}));

test('a PUT refused (403) is an access fault; a stored ETag other than the seal\'s MD5 is too', () => at(async (b) => {
  let t = await newTable(), c = coordinator(b);
  b.script.set(`PUT ${keyOf(pname(1))}`, [[403, {}, '<Error><Code>AccessDenied</Code></Error>']]);
  let r = await pw.storeBatch(deps(c), t, [item(1)], ctx, runOf());
  assert.equal(r.end, 'access');
  t = await newTable(); c = coordinator(b);
  b.script.set(`PUT ${keyOf(pname(2))}`, [[200, { etag: `"${'0'.repeat(32)}"` }]]);
  r = await pw.storeBatch(deps(c), t, [item(2)], ctx, runOf());
  assert.equal(r.end, 'access');
  assert.match(r.because, /another ETag/);
}));

test('a PUT that must be retried is sent again on the same link, then ends weekly with its seal kept', () => at(async (b) => {
  let t = await newTable(), c = coordinator(b);
  b.script.set(`PUT ${keyOf(pname(1))}`, [[503]]);
  let r = await pw.storeBatch(deps(c), t, [item(1)], ctx, runOf());
  assert.equal(r.ok, true, r.because);
  assert.deepEqual(c.routes(), [up.GRANT_ROUTE], 'no new grant for a retry');
  t = await newTable(); c = coordinator(b);
  b.script.set(`PUT ${keyOf(pname(2))}`, [[503], [503], [503]]);
  r = await pw.storeBatch(deps(c), t, [item(2)], ctx, runOf());
  assert.equal(r.end, 'weekly');
  assert.equal(b.seen.filter(([k, key]) => k === 'PUT' && key === keyOf(pname(2))).length, pw.PUT_TRIES);
  assert.equal((await t.entry(pname(2))).seals.length, 1, 'the seal is kept for a later HEAD');
}));

test('the running charge: a grant past the worst case is never asked for, and a low remaining ends the batch', () => at(async (b) => {
  let t = await newTable(), c = coordinator(b);
  let run = runOf({ charge: 9, worstCase: 10 });
  let r = await pw.storeBatch(deps(c), t, [item(1), item(2)], ctx, run);
  assert.equal(r.end, 'budget');
  assert.deepEqual(c.calls, [], 'no grant asked');
  assert.equal(run.charge, 9, 'nothing charged');
  t = await newTable(); c = coordinator(b, { remaining: { objects: 5, bytes: null } });
  run = runOf({ weeklyCost: 10 });
  r = await pw.storeBatch(deps(c), t, [item(3)], ctx, run);
  assert.equal(r.end, 'budget');
  assert.equal(b.seen.filter(([k]) => k === 'PUT').length, 0, 'nothing PUT under that grant');
}));

test('at four seals a POSSIBLY ABSENT name sets its oldest seal aside, PUTs, and releases it once stored', () => at(async (b) => {
  const t = await newTable(), c = coordinator(b, { rows: [pname(1)] });
  for (const [n, w] of [[11, '2026-W49'], [12, '2026-W45'], [13, '2026-W50'], [14, '2026-W51']]) {
    await t.addSeal(pname(1), { md5: md5hex(Buffer.from(`old ${n}`)), size: 5000 + n, period: w });
  }
  const r = await pw.storeBatch(deps(c), t, [item(1)], ctx, runOf());
  assert.equal(r.ok, true, r.because);
  const e = await t.entry(pname(1));
  assert.equal(e.proved.md5, md5hex(object(1)));
  assert.deepEqual(e.aside, [], 'released once the PUT answered 200');
}));

test('bad input and a broken table end weekly, never a rejected promise', () => at(async (b) => {
  const t = await newTable(), c = coordinator(b);
  assert.equal((await pw.storeBatch(null, t, [], ctx, runOf())).end, 'weekly');
  assert.equal((await pw.storeBatch(deps(c), null, [], ctx, runOf())).end, 'weekly');
  assert.equal((await pw.storeBatch(deps(c), t, [], Object.assign({}, ctx, { owner: 'nope' }), runOf())).end, 'weekly');
  assert.equal((await pw.storeBatch(deps(c), t, [], ctx, {})).end, 'weekly');
  assert.equal((await pw.storeBatch(deps(c), t, [{ name: 'zz', seal: () => object(1) }], ctx, runOf())).end, 'weekly');
  const broken = Object.create(t);
  broken.addSeal = () => Promise.reject(new Error('EIO'));
  const r = await pw.storeBatch(deps(c), broken, [item(1)], ctx, runOf());
  assert.equal(r.end, 'weekly');
  assert.match(r.because, /could not be written/);
  assert.deepEqual(c.calls, [], 'nothing asked once the seal could not be journaled');
}));
