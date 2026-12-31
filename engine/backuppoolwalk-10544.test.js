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
      const key = decodeURIComponent(u.pathname).replace(/^\/bucket2?\//, '');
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
  const forget = new Set(o.forget || []);   // names the pool-head route answers unknown although a row exists
  const gone = o.gone || new Set();          // names whose row the relay purged: unknown to every route until granted again
  const calls = [];
  const macRequest = async (method, route, body) => {
    calls.push([route, body]);
    if (o.refuse && o.refuse[route]) return o.refuse[route];
    if (o.after) o.after(route);
    const now = Date.now();
    if (route === up.GRANT_ROUTE) {
      o.grants = (o.grants || 0) + 1;
      const seg = o.altBucket && o.grants > 1 ? '/bucket2/' : '/bucket/';
      const expMs = now + 15 * 60 * 1000;
      const signedAt = Math.floor(expMs / 1000) * 1000 - 15 * 60 * 1000;
      const retain = iso(signedAt + 33 * DAY);
      const pool_uploads = body.pool.map((p) => {
        rows.add(p.name); gone.delete(p.name);
        const key = keyOf(p.name);
        return { key, url: link(b, key, signedAt, 900, SIGNED).replace('/bucket/', seg), headers: { 'content-md5': p.md5, 'if-none-match': '*', 'x-amz-object-lock-mode': 'COMPLIANCE', 'x-amz-object-lock-retain-until-date': retain } };
      });
      const data = { epoch: 1, period: (o.grantPeriodSeq && o.grantPeriodSeq.shift()) || o.grantPeriod || THIS_WEEK, retain_until: retain, expires_at: iso(expMs), uploads: [], pool_uploads };
      if (o.remainingSeq && o.remainingSeq.length) data.remaining = o.remainingSeq.shift(); else if (o.remaining) data.remaining = o.remaining;
      return { ok: true, data };
    }
    if (route === up.POOL_HEAD_ROUTE) {
      const expMs = now + 5 * 60 * 1000;
      const signedAt = Math.floor(expMs / 1000) * 1000 - 5 * 60 * 1000;
      const heads = [], unknown = [];
      for (const n of body.names) {
        if (!(rows.has(n) && !forget.has(n) && !gone.has(n))) { unknown.push(n); continue; }
        // A name in `short` is signed 180 s later for 120 s: it ends with the answer, but lives 120 s (W1 of round 6).
        const url = o.short && o.short.includes(n) ? link(b, keyOf(n), signedAt + 180 * 1000, 120, 'host') : link(b, keyOf(n), signedAt, 300, 'host');
        heads.push({ key: keyOf(n), url: o.headBucket2 ? url.replace('/bucket/', '/bucket2/') : url });
      }
      return { ok: true, data: { epoch: 1, expires_at: iso(expMs), heads, unknown } };
    }
    if (route === up.EXTEND_ROUTE) {
      const expMs = now + 15 * 60 * 1000;
      const signedAt = Math.floor(expMs / 1000) * 1000 - 15 * 60 * 1000;
      const retain = iso(signedAt + (o.extendLockDays || 33) * DAY);
      const xml = up.retentionXml(retain);
      const extensions = [], unknown = [];
      for (const n of body.names) {
        if (!rows.has(n) || gone.has(n) || (o.extendForget && o.extendForget.includes(n))) { unknown.push(n); continue; }
        const xurl = link(b, keyOf(n), signedAt, 900, 'content-length%3Bcontent-md5%3Bhost', '&retention=');
        extensions.push({ key: keyOf(n), url: o.extendBucket2 ? xurl.replace('/bucket/', '/bucket2/') : xurl, headers: { 'content-md5': md5b64(Buffer.from(xml)) }, body: xml });
      }
      return { ok: true, data: { epoch: 1, period: THIS_WEEK, retain_until: retain, expires_at: iso(expMs), extensions, unknown, allowance: { objects: 1000, bytes: null }, remaining: o.extendRemaining || { objects: 990, bytes: null }, pool_lists_remaining: 39, manifests_remaining: 20 } };
    }
    throw new Error(`unexpected route ${route}`);
  };
  return { macRequest, calls, rows, routes: () => calls.map(([r]) => r) };
}

let tn = 0;
const newTable = async () => { tn += 1; return pt.startTable(`o${tn}`, `m${tn}`, bs.forEpoch({}, '1', { memberKeyId: 'ab'.repeat(16) })); };
/* The coordinator's period label for a time (backup.rs period_of): the ISO week of its Monday 00:00 UTC start. The tests
   take this week and one ten weeks back from the clock, so a lock judged against FLOOR (now + 20 days) does not change
   with the date the suite runs (review c2a r4 B2): this week's lowest lock is past FLOOR, the old week's before it. */
const periodOf = (ms) => {
  const WEEK = 7 * DAY, MONDAY = Date.UTC(1970, 0, 5);
  const start = MONDAY + Math.floor((ms - MONDAY) / WEEK) * WEEK;
  const thu = new Date(start + 3 * DAY), year = thu.getUTCFullYear();
  return `${year}-W${String(1 + Math.floor((thu - Date.UTC(year, 0, 1)) / WEEK)).padStart(2, '0')}`;
};
const THIS_WEEK = periodOf(Date.now()), MID_WEEK = periodOf(Date.now() - 35 * DAY), OLD_WEEK = periodOf(Date.now() - 70 * DAY);
const sealOf = (i, period = THIS_WEEK) => ({ md5: md5hex(object(i)), size: object(i).length, period });
const ctx = { owner: OWNER, epoch: '1', period: THIS_WEEK, floorMs: FLOOR };
const runOf = (over) => Object.assign({ charge: { objects: 0, bytes: 0 }, worstCase: { objects: 1000, bytes: null }, weeklyCost: { objects: 10, bytes: 0 } }, over);
const deps = (c, over) => Object.assign({ macRequest: c.macRequest, sleep: async () => {} }, over);
const at = async (fn) => { const b = await bucket(); try { return await fn(b); } finally { await b.close(); } };

test('a new name is sealed once, journaled before its PUT, granted, PUT and proved at the grant\'s lock', () => at(async (b) => {
  const t = await newTable(), c = coordinator(b), calls = [], run = runOf();
  // The seal is in the table when the grant is asked for, so before any PUT.
  const journaled = [];
  c.macRequest = ((inner) => async (m, route, body) => { if (route === up.GRANT_ROUTE) for (const p of body.pool) journaled.push((await t.entry(p.name)).seals.length); return inner(m, route, body); })(c.macRequest);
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
  assert.deepEqual(run.charge, { objects: 2, bytes: object(1).length + object(2).length }, 'charged per name granted, in objects and bytes');
  assert.deepEqual(journaled, [1, 1], 'each seal journaled before the grant');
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
  assert.deepEqual(run.charge, { objects: 1, bytes: 0 }, 'an extend costs an object and no bytes');
}));

test('a CANDIDATE whose HEAD matches an old seal is proved, then extended so its real lock is journaled', () => at(async (b) => {
  const t = await newTable(), c = coordinator(b, { rows: [pname(1)] }), calls = [];
  b.stored.set(keyOf(pname(1)), object(1));
  await t.addSeal(pname(1), sealOf(1, OLD_WEEK));   // its lowest lock ended before the floor
  const r = await pw.storeBatch(deps(c), t, [item(1, calls)], ctx, runOf());
  assert.equal(r.ok, true, r.because);
  assert.deepEqual(c.routes(), [up.POOL_HEAD_ROUTE, up.EXTEND_ROUTE]);
  assert.deepEqual(calls, [], 'nothing sealed: the HEAD proved the stored object');
  const e = await t.entry(pname(1));
  assert.ok(e.proved.lock > FLOOR, 'the extension\'s lock, not the period\'s lower bound');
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
  await t.addSeal(pname(1), sealOf(1, OLD_WEEK));
  const r = await pw.storeBatch(deps(c), t, [item(1)], ctx, runOf());
  assert.equal(r.ok, true, r.because);
  assert.deepEqual(c.routes(), [up.POOL_HEAD_ROUTE, up.GRANT_ROUTE]);
  const e = await t.entry(pname(1));
  assert.equal(e.proved.period, THIS_WEEK, 'proved with the new seal, the old one dropped');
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
  assert.deepEqual(c.routes(), [up.GRANT_ROUTE, up.POOL_HEAD_ROUTE], 'this period\'s seal: its lower bound is past the floor, no extend');
  assert.equal(r.proved.get(pname(1)).lockedUntilMs, pw.headLockOf({ period: ctx.period }));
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

test('a PUT refused (403) is an access fault; a stored ETag other than the seal\'s MD5 is the circuit breaker', () => at(async (b) => {
  let t = await newTable(), c = coordinator(b);
  b.script.set(`PUT ${keyOf(pname(1))}`, [[403, {}, '<Error><Code>AccessDenied</Code></Error>']]);
  let r = await pw.storeBatch(deps(c), t, [item(1)], ctx, runOf());
  assert.equal(r.end, 'access');
  t = await newTable(); c = coordinator(b);
  b.script.set(`PUT ${keyOf(pname(2))}`, [[200, { etag: `"${'0'.repeat(32)}"` }]]);
  r = await pw.storeBatch(deps(c), t, [item(2)], ctx, runOf());
  assert.equal(r.end, 'breaker');
  assert.equal(r.code, 'etag_mismatch');
  assert.match(r.because, /another ETag/);
  const e = await t.entry(pname(2));
  assert.equal(e.proved, null, 'never proved');
  assert.equal(e.seals.length, 1, 'still a CANDIDATE');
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
  let run = runOf({ charge: { objects: 9, bytes: 0 }, worstCase: { objects: 10, bytes: null } });
  let r = await pw.storeBatch(deps(c), t, [item(1), item(2)], ctx, run);
  assert.equal(r.end, 'budget');
  assert.deepEqual(c.calls, [], 'no grant asked');
  assert.deepEqual(run.charge, { objects: 9, bytes: 0 }, 'nothing charged');
  assert.equal(await t.entry(pname(1)), null, 'nothing journaled for a group the budget refused');
  // In bytes too: one sealed object is past the worst case's bytes.
  t = await newTable(); c = coordinator(b);
  run = runOf({ worstCase: { objects: 1000, bytes: object(4).length - 1 } });
  r = await pw.storeBatch(deps(c), t, [item(4)], ctx, run);
  assert.equal(r.end, 'budget');
  assert.deepEqual(c.calls, []);
  assert.deepEqual(run.charge, { objects: 0, bytes: 0 });
  // A remaining below a weekly run (objects, then bytes): the links already granted are used, then the batch ends.
  for (const [i, remaining, weeklyCost] of [[3, { objects: 5, bytes: null }, { objects: 10, bytes: 0 }], [5, { objects: 500, bytes: 10 }, { objects: 1, bytes: 11 }]]) {
    t = await newTable(); c = coordinator(b, { remaining });
    run = runOf({ weeklyCost });
    const before = b.seen.filter(([k]) => k === 'PUT').length;
    r = await pw.storeBatch(deps(c), t, [item(i)], ctx, run);
    assert.equal(r.end, 'budget', JSON.stringify(remaining));
    assert.equal(b.seen.filter(([k]) => k === 'PUT').length - before, 1, 'the granted link was used, not wasted');
    assert.ok(r.proved.has(pname(i)));
  }
}));

test('at four seals a POSSIBLY ABSENT name sets its oldest seal aside, PUTs, and the proof clears it', () => at(async (b) => {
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
  assert.equal((await pw.storeBatch(deps(c), t, [], ctx, { charge: 0, worstCase: 10, weeklyCost: 1 })).end, 'weekly', 'a charge in objects alone');
  assert.equal((await pw.storeBatch(deps(c), t, [{ name: 'zz', seal: () => object(1) }], ctx, runOf())).end, 'weekly');
  const broken = Object.create(t);
  broken.addSeal = () => Promise.reject(new Error('EIO'));
  const run = runOf();
  const r = await pw.storeBatch(deps(c), broken, [item(1)], ctx, run);
  assert.equal(r.end, 'weekly');
  assert.match(r.because, /could not be written/);
  assert.deepEqual(run.charge, { objects: 0, bytes: 0 }, 'the group\'s charge given back: nothing was asked');
  assert.deepEqual(c.calls, [], 'nothing asked once the seal could not be journaled');
}));

test('periodEndMs reads a coordinator period label, and refuses a week its year does not have', () => {
  assert.equal(pw.periodEndMs('2026-W53'), Date.UTC(2027, 0, 4));
  assert.equal(pw.periodEndMs('2026-W01'), Date.UTC(2026, 0, 5), '2026-W01 starts Monday 2025-12-29');
  assert.equal(pw.periodEndMs('2027-W01'), Date.UTC(2027, 0, 11));
  assert.equal(pw.periodEndMs('2025-W53'), null, '2025 has 52 ISO weeks');
  assert.equal(pw.periodEndMs('2026-W00'), null);
  assert.equal(pw.periodEndMs('p1700000000'), 1700000000000 + 7 * DAY);
  for (const bad of ['', '2026-W5', 'handover', null, undefined, 7]) assert.equal(pw.periodEndMs(bad), null, String(bad));
  // retain_until_for: the period's end, 30 days and the grant window.
  assert.equal(pw.headLockOf({ period: '2026-W53' }), Date.UTC(2027, 0, 4) + 30 * DAY + 15 * 60 * 1000);
  assert.equal(pw.headLockOf({ period: 'nope' }), pw.HEAD_LOCK);
  // The premises the other tests rest on, on any date: this week's lowest lock is past FLOOR, the old week's before it.
  assert.equal(pw.periodEndMs(THIS_WEEK) > Date.now() && pw.periodEndMs(THIS_WEEK) <= Date.now() + 7 * DAY, true, THIS_WEEK);
  assert.ok(pw.headLockOf({ period: THIS_WEEK }) >= FLOOR);
  assert.ok(pw.headLockOf({ period: OLD_WEEK }) < FLOOR);
});

test('a CANDIDATE whose HEAD matches this period\'s seal is settled at that period\'s lowest lock, with no extend', () => at(async (b) => {
  const t = await newTable(), c = coordinator(b, { rows: [pname(1)] }), run = runOf();
  b.stored.set(keyOf(pname(1)), object(1));
  await t.addSeal(pname(1), sealOf(1, THIS_WEEK));
  const r = await pw.storeBatch(deps(c), t, [item(1)], ctx, run);
  assert.equal(r.ok, true, r.because);
  assert.deepEqual(c.routes(), [up.POOL_HEAD_ROUTE]);
  const lock = pw.headLockOf({ period: THIS_WEEK });
  assert.ok(lock >= FLOOR, 'the test premise: W52\'s lowest lock is past the floor');
  assert.equal(r.proved.get(pname(1)).lockedUntilMs, lock);
  assert.equal((await t.entry(pname(1))).proved.lock, lock);
  assert.deepEqual(run.charge, { objects: 0, bytes: 0 }, 'a HEAD spends nothing');
}));

test('at most IN_WALK_PUT sealed objects are held: each group is granted and PUT before the next is sealed', () => at(async (b) => {
  const t = await newTable(), c = coordinator(b), n = pw.IN_WALK_PUT + 4;
  const putsAtSeal = [];
  const items = [];
  for (let i = 1; i <= n; i++) items.push({ name: pname(200 + i), seal: () => { putsAtSeal.push(b.seen.filter(([k]) => k === 'PUT').length); return object(200 + i); } });
  const r = await pw.storeBatch(deps(c), t, items, ctx, runOf());
  assert.equal(r.ok, true, r.because);
  assert.equal(r.proved.size, n);
  assert.deepEqual(c.routes(), [up.GRANT_ROUTE, up.GRANT_ROUTE], 'one grant per group');
  assert.deepEqual(c.calls.map(([, body]) => body.pool.length), [pw.IN_WALK_PUT, 4]);
  assert.ok(putsAtSeal.slice(0, pw.IN_WALK_PUT).every((x) => x === 0), 'the first group sealed before any PUT');
  assert.ok(putsAtSeal.slice(pw.IN_WALK_PUT).every((x) => x === pw.IN_WALK_PUT), 'the second group sealed only after the first was PUT');
}));

test('an expired PUT link is granted again once, charged, and the new link is used', () => at(async (b) => {
  const t = await newTable(), c = coordinator(b), run = runOf();
  const expired = [403, {}, '<Error><Code>AccessDenied</Code><Message>Request has expired</Message></Error>'];
  b.script.set(`PUT ${keyOf(pname(1))}`, [expired]);
  let r = await pw.storeBatch(deps(c), t, [item(1)], ctx, run);
  assert.equal(r.ok, true, r.because);
  assert.deepEqual(c.routes(), [up.GRANT_ROUTE, up.GRANT_ROUTE]);
  assert.deepEqual(run.charge, { objects: 2, bytes: 2 * object(1).length }, 'the regrant is charged');
  // Expired again on the new link: once only, then weekly with the seal kept.
  const t2 = await newTable(), c2 = coordinator(b);
  b.script.set(`PUT ${keyOf(pname(2))}`, [expired, expired]);
  r = await pw.storeBatch(deps(c2), t2, [item(2)], ctx, runOf());
  assert.equal(r.end, 'weekly');
  assert.deepEqual(c2.routes(), [up.GRANT_ROUTE, up.GRANT_ROUTE]);
  assert.equal((await t2.entry(pname(2))).seals.length, 1);
}));

test('a PUT link past its deadline on this Mac\'s clock is never sent: it is granted again, with its own deadline', () => at(async (b) => {
  const t = await newTable();
  let shift = 0, grants = 0;
  const c = coordinator(b, { after: (route) => { if (route === up.GRANT_ROUTE && ++grants === 1) shift = 15 * 60 * 1000; } });
  const run = runOf();
  // The clock jumps 15 minutes as the first grant answers: its links are dead on arrival; the regrant's are not.
  const r = await pw.storeBatch(deps(c, { now: () => Date.now() + shift }), t, [item(1)], ctx, run);
  assert.equal(r.ok, true, r.because);
  assert.deepEqual(c.routes(), [up.GRANT_ROUTE, up.GRANT_ROUTE]);
  assert.equal(b.seen.filter(([k, key]) => k === 'PUT' && key === keyOf(pname(1))).length, 1, 'the dead link was never sent');
  assert.equal(run.charge.objects, 2);
}));

test('HEAD links past their deadline are fetched again for the names not yet HEADed; a fresh answer already dead ends weekly', () => at(async (b) => {
  let t = await newTable(), shift = 0;
  let c = coordinator(b, { rows: [pname(1), pname(2)] });
  for (const i of [1, 2]) { b.stored.set(keyOf(pname(i)), object(i)); await t.addSeal(pname(i), sealOf(i, THIS_WEEK)); }
  // The clock jumps 5 minutes after the first name is HEADed.
  const fetchFn = async (url, opts) => { const res = await fetch(url, opts); shift = 5 * 60 * 1000; return res; };
  let r = await pw.storeBatch(deps(c, { now: () => Date.now() + shift, fetch: fetchFn }), t, [item(1), item(2)], ctx, runOf());
  assert.equal(r.ok, true, r.because);
  assert.deepEqual(c.routes(), [up.POOL_HEAD_ROUTE, up.POOL_HEAD_ROUTE]);
  assert.deepEqual(c.calls.map(([, body]) => body.names.length), [2, 1], 'the second ask names only what was left');
  // A clock merely OFFSET from the relay's is no trouble: the deadline is measured from when this Mac asked (W4).
  t = await newTable(); c = coordinator(b, { rows: [pname(3)] });
  b.stored.set(keyOf(pname(3)), object(3)); await t.addSeal(pname(3), sealOf(3, THIS_WEEK));
  r = await pw.storeBatch(deps(c, { now: () => Date.now() + 3 * 3600 * 1000 }), t, [item(3)], ctx, runOf());
  assert.equal(r.ok, true, r.because);
  // A clock that jumps 5 minutes while every answer is on its way: no link can be used, and asking again would not help.
  let jump = 0;
  t = await newTable(); c = coordinator(b, { rows: [pname(3)], after: (route) => { if (route === up.POOL_HEAD_ROUTE) jump += 5 * 60 * 1000; } });
  b.stored.set(keyOf(pname(3)), object(3)); await t.addSeal(pname(3), sealOf(3, THIS_WEEK));
  r = await pw.storeBatch(deps(c, { now: () => Date.now() + jump }), t, [item(3)], ctx, runOf());
  assert.equal(r.end, 'weekly');
  assert.match(r.because, /no time left/);
  assert.deepEqual(c.routes(), [up.POOL_HEAD_ROUTE]);
}));

test('after a 412 the relay calling the name unknown ends weekly', () => at(async (b) => {
  const t = await newTable(), c = coordinator(b, { forget: [pname(1)] });
  b.stored.set(keyOf(pname(1)), object(1));
  const r = await pw.storeBatch(deps(c), t, [item(1)], ctx, runOf());
  assert.equal(r.end, 'weekly');
  assert.match(r.because, /does not know/);
  assert.equal((await t.entry(pname(1))).seals.length, 1, 'the seal is kept');
}));

test('a grant refused before it was sent gives its charge back; one that reached the relay keeps it', () => at(async (b) => {
  let t = await newTable(), c = coordinator(b, { refuse: { [up.GRANT_ROUTE]: { ok: false, notSent: true, because: 'not connected' } } }), run = runOf();
  let r = await pw.storeBatch(deps(c), t, [item(1)], ctx, run);
  assert.equal(r.ok, false);
  assert.deepEqual(run.charge, { objects: 0, bytes: 0 });
  t = await newTable(); c = coordinator(b, { refuse: { [up.GRANT_ROUTE]: { ok: false, status: 503, because: 'busy' } } }); run = runOf();
  r = await pw.storeBatch(deps(c), t, [item(1)], ctx, run);
  assert.equal(r.end, 'weekly');
  assert.deepEqual(run.charge, { objects: 1, bytes: object(1).length }, 'a lost answer may have been counted');
}));

test('a name a HEAD proved and the extend then demotes goes round once more: HEAD, then PUT', () => at(async (b) => {
  const t = await newTable(), gone = new Set();
  // The relay purges the row (and S3 the object) as the extend is asked for.
  const c = coordinator(b, { rows: [pname(1)], gone, after: (route) => { if (route === up.EXTEND_ROUTE && !gone.size) { gone.add(pname(1)); b.stored.delete(keyOf(pname(1))); } } });
  b.stored.set(keyOf(pname(1)), object(1));
  await t.addSeal(pname(1), sealOf(1, OLD_WEEK));
  const r = await pw.storeBatch(deps(c), t, [item(1)], ctx, runOf());
  assert.equal(r.ok, true, r.because);
  assert.deepEqual(c.routes(), [up.POOL_HEAD_ROUTE, up.EXTEND_ROUTE, up.POOL_HEAD_ROUTE, up.GRANT_ROUTE]);
  assert.ok(b.stored.has(keyOf(pname(1))));
  assert.ok(r.proved.get(pname(1)).lockedUntilMs > FLOOR);
}));

test('a HEAD 200 matching a SET-ASIDE seal proves the name, never ROTATES', () => at(async (b) => {
  const t = await newTable(), c = coordinator(b, { rows: [pname(1)] });
  b.stored.set(keyOf(pname(1)), object(1));
  // The stored bytes' seal is the oldest, set aside at four seals by an earlier possibly-absent answer.
  await t.addSeal(pname(1), sealOf(1, OLD_WEEK));
  for (const n of [11, 12, 13]) await t.addSeal(pname(1), { md5: md5hex(Buffer.from(`old ${n}`)), size: 5000 + n, period: MID_WEEK });
  await t.setAside(pname(1));
  assert.equal((await t.entry(pname(1))).aside[0].md5, md5hex(object(1)), 'the test premise: the match is set aside');
  const r = await pw.storeBatch(deps(c), t, [item(1)], ctx, runOf());
  assert.equal(r.ok, true, r.because);
  assert.deepEqual(c.routes(), [up.POOL_HEAD_ROUTE, up.EXTEND_ROUTE]);
  const e = await t.entry(pname(1));
  assert.equal(e.proved.md5, md5hex(object(1)));
  assert.deepEqual(e.aside, [], 'the HEAD settled it');
}));

test('a low remaining: never a regrant after it, and one on a regrant or an extend answer ends the batch too', () => at(async (b) => {
  const expired = [403, {}, '<Error><Code>AccessDenied</Code><Message>Request has expired</Message></Error>'];
  // Low on the first grant, then its link expires: no regrant is asked for.
  let t = await newTable(), c = coordinator(b, { remaining: { objects: 5, bytes: null } });
  b.script.set(`PUT ${keyOf(pname(1))}`, [expired]);
  let r = await pw.storeBatch(deps(c), t, [item(1)], ctx, runOf());
  assert.equal(r.end, 'budget');
  assert.deepEqual(c.routes(), [up.GRANT_ROUTE]);
  // Low on the regrant: its link is used, then the batch ends.
  t = await newTable(); c = coordinator(b, { remainingSeq: [{ objects: 500, bytes: null }, { objects: 5, bytes: null }] });
  b.script.set(`PUT ${keyOf(pname(2))}`, [expired]);
  r = await pw.storeBatch(deps(c), t, [item(2), item(3)], ctx, runOf());
  assert.equal(r.end, 'budget');
  assert.deepEqual(c.routes(), [up.GRANT_ROUTE, up.GRANT_ROUTE], 'the group is not finished: one regrant, then the end');
  assert.ok(r.proved.has(pname(2)));
  // Low on an extend answer: what it extended is listed, then the batch ends.
  t = await newTable(); c = coordinator(b, { rows: [pname(4)], extendRemaining: { objects: 5, bytes: null } });
  b.stored.set(keyOf(pname(4)), object(4));
  await t.addSeal(pname(4), sealOf(4)); await t.prove(pname(4), { md5: sealOf(4).md5, size: sealOf(4).size, lock: Date.now() + DAY });
  r = await pw.storeBatch(deps(c), t, [item(4)], ctx, runOf());
  assert.equal(r.end, 'budget');
  assert.ok(r.proved.get(pname(4)).lockedUntilMs > FLOOR);
}));

test('every short lock is extended in ONE pass, charged at what was asked', () => at(async (b) => {
  const names = [];
  for (let i = 300; i < 317; i++) names.push(i);
  const t = await newTable(), c = coordinator(b, { rows: names.map(pname) }), run = runOf();
  for (const i of names) {
    b.stored.set(keyOf(pname(i)), object(i));
    await t.addSeal(pname(i), sealOf(i)); await t.prove(pname(i), { md5: sealOf(i).md5, size: sealOf(i).size, lock: Date.now() + DAY });
  }
  const r = await pw.storeBatch(deps(c), t, names.map((i) => item(i)), ctx, run);
  assert.equal(r.ok, true, r.because);
  assert.deepEqual(c.routes(), [up.EXTEND_ROUTE]);
  assert.equal(c.calls[0][1].names.length, names.length);
  assert.deepEqual(run.charge, { objects: names.length, bytes: 0 });
}));

test('a CANDIDATE HEAD answering 5xx or 400 is POSSIBLY ABSENT; no answer at all ends weekly', () => at(async (b) => {
  for (const status of [503, 400]) {
    const i = 400 + status % 100, t = await newTable(), c = coordinator(b, { rows: [pname(i)] });
    await t.addSeal(pname(i), sealOf(i));
    b.script.set(`HEAD ${keyOf(pname(i))}`, [[status]]);
    const r = await pw.storeBatch(deps(c), t, [item(i)], ctx, runOf());
    assert.equal(r.ok, true, `${status}: ${r.because}`);
    assert.deepEqual(c.routes(), [up.POOL_HEAD_ROUTE, up.GRANT_ROUTE], `${status}`);
  }
  const t = await newTable(), c = coordinator(b, { rows: [pname(450)] });
  await t.addSeal(pname(450), sealOf(450));
  const noAnswer = async (url, opts) => { if (opts && opts.method === 'HEAD') { const e = new Error('fetch failed'); e.cause = { code: 'ECONNRESET' }; throw e; } return fetch(url, opts); };
  const r = await pw.storeBatch(deps(c, { fetch: noAnswer }), t, [item(450)], ctx, runOf());
  assert.equal(r.end, 'weekly');
  assert.deepEqual(c.routes(), [up.POOL_HEAD_ROUTE]);
}));

test('the pool-head route not offered, or read_needs_escrowd, is poolOff; another refusal is not', () => at(async (b) => {
  const cases = [
    [{ ok: false, because: 'refused (HTTP 409 on /v1/org/backup/pool-head, code read_needs_escrowd)', refusal: { status: 409, code: 'read_needs_escrowd' } }, 'poolOff'],
    [{ ok: false, because: 'refused (HTTP 404 on /v1/org/backup/pool-head)', refusal: { status: 404 } }, 'poolOff'],
    [{ ok: false, because: `the connector does not sign POST "${up.POOL_HEAD_ROUTE}"` }, 'poolOff'],
    [{ ok: false, because: 'refused (HTTP 403 on /v1/org/backup/pool-head, code forbidden)', refusal: { status: 403, code: 'forbidden' } }, 'access'],
  ];
  for (const [answer, end] of cases) {
    const t = await newTable(), c = coordinator(b, { refuse: { [up.POOL_HEAD_ROUTE]: answer } });
    await t.addSeal(pname(1), sealOf(1));
    const r = await pw.storeBatch(deps(c), t, [item(1)], ctx, runOf());
    assert.equal(r.end, end, answer.because);
  }
}));

test('a set-aside that cannot be journaled gives the group\'s charge back and asks for nothing', () => at(async (b) => {
  const t = await newTable(), c = coordinator(b, { rows: [pname(1)] }), run = runOf();
  for (const n of [11, 12, 13, 14]) await t.addSeal(pname(1), { md5: md5hex(Buffer.from(`old ${n}`)), size: 5000 + n, period: MID_WEEK });
  const broken = Object.create(t);
  broken.setAside = () => Promise.reject(new Error('EIO'));
  const r = await pw.storeBatch(deps(c), broken, [item(1)], ctx, run);
  assert.equal(r.end, 'weekly');
  assert.match(r.because, /could not be written/);
  assert.deepEqual(run.charge, { objects: 0, bytes: 0 });
  assert.deepEqual(c.routes(), [up.POOL_HEAD_ROUTE], 'no grant asked');
}));

test('an extend refused before it was sent gives its charge back, and what a pass extended before it ended is listed', () => at(async (b) => {
  let t = await newTable(), c = coordinator(b, { rows: [pname(1)], refuse: { [up.EXTEND_ROUTE]: { ok: false, notSent: true, because: 'not connected' } } }), run = runOf();
  await t.addSeal(pname(1), sealOf(1)); await t.prove(pname(1), { md5: sealOf(1).md5, size: sealOf(1).size, lock: Date.now() + DAY });
  let r = await pw.storeBatch(deps(c), t, [item(1)], ctx, run);
  assert.equal(r.end, 'weekly');
  assert.deepEqual(run.charge, { objects: 0, bytes: 0 }, 'nothing reached the relay');
  // An extend pass that ends after extending one name: that name is in proved.
  t = await newTable(); c = coordinator(b, { rows: [pname(2), pname(3)] });
  for (const i of [2, 3]) { b.stored.set(keyOf(pname(i)), object(i)); await t.addSeal(pname(i), sealOf(i)); await t.prove(pname(i), { md5: sealOf(i).md5, size: sealOf(i).size, lock: Date.now() + DAY }); }
  b.script.set(`RETENTION ${keyOf(pname(3))}`, [[503], [503], [503], [503], [503], [503]]);
  r = await pw.storeBatch(deps(c), t, [item(2), item(3)], ctx, runOf());
  assert.equal(r.ok, false);
  assert.ok(r.proved.has(pname(2)), r.because);
  assert.equal(r.proved.has(pname(3)), false);
}));

test('a pool-head answer that fails its checks is access; one naming another epoch is moved', () => at(async (b) => {
  const t = await newTable(), c = coordinator(b, { rows: [pname(1)] });
  await t.addSeal(pname(1), sealOf(1));
  const inner = c.macRequest;
  c.macRequest = async (m, route, body) => { const r = await inner(m, route, body); if (route === up.POOL_HEAD_ROUTE) r.data.heads[0].key = keyOf(pname(2)); return r; };
  let r = await pw.storeBatch(deps(c), t, [item(1)], ctx, runOf());
  assert.equal(r.end, 'access', r.because);
  const c2 = coordinator(b, { rows: [pname(1)] });
  const inner2 = c2.macRequest;
  c2.macRequest = async (m, route, body) => { const x = await inner2(m, route, body); if (route === up.POOL_HEAD_ROUTE) x.data.epoch = 2; return x; };
  r = await pw.storeBatch(deps(c2), t, [item(1)], ctx, runOf());
  assert.equal(r.end, 'moved', r.because);
}));

test('the run\'s bucket is fixed by the first answer and returned; a later grant under another bucket is moved', () => at(async (b) => {
  let t = await newTable(), c = coordinator(b);
  let r = await pw.storeBatch(deps(c), t, [item(1)], ctx, runOf());
  assert.equal(r.ok, true, r.because);
  assert.equal(r.bucketPrefix, `${new URL(b.base).host}/bucket/`);
  // Two groups: the second grant names another bucket than the first.
  t = await newTable(); c = coordinator(b, { altBucket: true });
  const items = [];
  for (let i = 600; i < 600 + pw.IN_WALK_PUT + 1; i++) items.push(item(i));
  r = await pw.storeBatch(deps(c), t, items, ctx, runOf());
  assert.equal(r.end, 'moved', r.because);
  assert.equal(r.proved.size, pw.IN_WALK_PUT, 'the first group was stored under the first bucket');
  assert.equal(r.bucketPrefix, `${new URL(b.base).host}/bucket/`);
  // A bucket already set on the block: an answer naming another is moved from the first grant.
  t = await newTable(); c = coordinator(b);
  r = await pw.storeBatch(deps(c), t, [item(700)], Object.assign({}, ctx, { bucket: { prefix: 'elsewhere/bucket/' } }), runOf());
  assert.equal(r.end, 'moved', r.because);
  assert.equal(r.bucketPrefix, 'elsewhere/bucket/');
}));

test('a pool-head answer\'s lifetimeMs is its SHORTEST link\'s signed life', () => at(async (b) => {
  const c = coordinator(b, { rows: [pname(1), pname(2)], short: [pname(2)] });
  const a = await up.askPoolHead(c.macRequest, [pname(1), pname(2)], OWNER, null, '1');
  assert.equal(a.ok, true, a.out && a.out.because);
  assert.equal(a.lifetimeMs, 120 * 1000);
  const one = await up.askPoolHead(coordinator(b, { rows: [pname(1)] }).macRequest, [pname(1)], OWNER, null, '1');
  assert.equal(one.lifetimeMs, 300 * 1000);
}));

test('a pool-head or extend answer fixes the run\'s bucket: a later grant under another is moved', () => at(async (b) => {
  const host = new URL(b.base).host;
  // A candidate HEAD-proved under bucket2, then a new name granted under bucket.
  let t = await newTable(), c = coordinator(b, { rows: [pname(1)], headBucket2: true });
  b.stored.set(keyOf(pname(1)), object(1)); await t.addSeal(pname(1), sealOf(1));
  let r = await pw.storeBatch(deps(c), t, [item(1), item(2)], ctx, runOf());
  assert.equal(r.end, 'moved', r.because);
  assert.equal(r.bucketPrefix, `${host}/bucket2/`);
  assert.ok(r.proved.has(pname(1)));
  // A short lock extended under bucket2, then a new name granted under bucket.
  t = await newTable(); c = coordinator(b, { rows: [pname(3)], extendBucket2: true });
  b.stored.set(keyOf(pname(3)), object(3)); await t.addSeal(pname(3), sealOf(3)); await t.prove(pname(3), { md5: sealOf(3).md5, size: sealOf(3).size, lock: Date.now() + DAY });
  r = await pw.storeBatch(deps(c), t, [item(3), item(4)], ctx, runOf());
  assert.equal(r.end, 'moved', r.because);
  assert.equal(r.bucketPrefix, `${host}/bucket2/`);
}));

test('a regrant refused for a low remaining leaves that name a CANDIDATE and uses the group\'s other links first', () => at(async (b) => {
  const t = await newTable(), c = coordinator(b, { remaining: { objects: 5, bytes: null } });
  b.script.set(`PUT ${keyOf(pname(1))}`, [[403, {}, '<Error><Code>AccessDenied</Code><Message>Request has expired</Message></Error>']]);
  const r = await pw.storeBatch(deps(c), t, [item(1), item(2)], ctx, runOf());
  assert.equal(r.end, 'budget');
  assert.deepEqual(c.routes(), [up.GRANT_ROUTE], 'no regrant');
  assert.ok(r.proved.has(pname(2)), 'the other counted link was used');
  assert.equal(r.proved.has(pname(1)), false);
  assert.equal((await t.entry(pname(1))).seals.length, 1, 'still a CANDIDATE');
}));

test('a grant for another period than the run\'s ends newPeriod before any PUT', () => at(async (b) => {
  const t = await newTable(), c = coordinator(b, { grantPeriod: periodOf(Date.now() + 7 * DAY) });
  const before = b.seen.filter(([k]) => k === 'PUT').length;
  const r = await pw.storeBatch(deps(c), t, [item(1)], ctx, runOf());
  assert.equal(r.end, 'newPeriod', r.because);
  assert.equal(b.seen.filter(([k]) => k === 'PUT').length, before);
}));

test('oldestSealNames ranks a name by its oldest seal, set-aside seals included', async () => {
  const t = await newTable();
  // A: four seals from this week, then its OLD_WEEK one (added first) set aside. B: one seal from MID_WEEK.
  await t.addSeal(pname(1), { md5: md5hex(Buffer.from('a old')), size: 6001, period: OLD_WEEK });
  for (const n of [2, 3, 4]) await t.addSeal(pname(1), { md5: md5hex(Buffer.from(`a ${n}`)), size: 6000 + n, period: THIS_WEEK });
  await t.setAside(pname(1));
  await t.addSeal(pname(2), { md5: md5hex(Buffer.from('b')), size: 7000, period: MID_WEEK });
  assert.deepEqual(await t.oldestSealNames(2), [pname(1), pname(2)]);
});

const EXPIRED = [403, {}, '<Error><Code>AccessDenied</Code><Message>Request has expired</Message></Error>'];

test('a regrant the budget refuses leaves that name a CANDIDATE, uses the group\'s other links, and ends budget', () => at(async (b) => {
  const t = await newTable(), c = coordinator(b), run = runOf({ worstCase: { objects: 2, bytes: null } });
  b.script.set(`PUT ${keyOf(pname(1))}`, [EXPIRED]);
  const r = await pw.storeBatch(deps(c), t, [item(1), item(2)], ctx, run);
  assert.equal(r.end, 'budget');
  assert.deepEqual(c.routes(), [up.GRANT_ROUTE], 'no regrant past the worst case');
  assert.equal(run.charge.objects, 2);
  assert.ok(r.proved.has(pname(2)));
  assert.equal(r.proved.has(pname(1)), false);
}));

test('a regrant for another period ends newPeriod before its PUT', () => at(async (b) => {
  const t = await newTable(), c = coordinator(b, { grantPeriodSeq: [THIS_WEEK, periodOf(Date.now() + 7 * DAY)] });
  b.script.set(`PUT ${keyOf(pname(1))}`, [EXPIRED]);
  const r = await pw.storeBatch(deps(c), t, [item(1)], ctx, runOf());
  assert.equal(r.end, 'newPeriod', r.because);
  assert.deepEqual(c.routes(), [up.GRANT_ROUTE, up.GRANT_ROUTE]);
  assert.equal(b.seen.filter(([k, key]) => k === 'PUT' && key === keyOf(pname(1))).length, 1, 'only the expired try');
}));

test('a PUT 200 with no ETag trips the circuit breaker, never a proof', () => at(async (b) => {
  const t = await newTable(), c = coordinator(b);
  b.script.set(`PUT ${keyOf(pname(1))}`, [[200, {}]]);
  const r = await pw.storeBatch(deps(c), t, [item(1)], ctx, runOf());
  assert.equal(r.end, 'breaker');
  assert.equal((await t.entry(pname(1))).proved, null);
}));

test('a PUT proof locked short of the manifest lock is extended, never listed at the grant\'s lock', () => at(async (b) => {
  const t = await newTable(), c = coordinator(b, { extendLockDays: 38 });
  const far = Object.assign({}, ctx, { floorMs: Date.now() + 35 * DAY });   // past the grant's 33 days
  const r = await pw.storeBatch(deps(c), t, [item(1)], far, runOf());
  assert.equal(r.ok, true, r.because);
  assert.deepEqual(c.routes(), [up.GRANT_ROUTE, up.EXTEND_ROUTE]);
  assert.ok(r.proved.get(pname(1)).lockedUntilMs >= far.floorMs);
}));

test('a name demoted twice in one run is an access fault (P3)', () => at(async (b) => {
  const t = await newTable(), c = coordinator(b, { rows: [pname(1)], extendForget: [pname(1)] });
  b.stored.set(keyOf(pname(1)), object(1));
  await t.addSeal(pname(1), sealOf(1, OLD_WEEK));
  const r = await pw.storeBatch(deps(c), t, [item(1)], ctx, runOf());
  assert.equal(r.end, 'access', r.because);
  assert.match(r.because, /demoted twice/);
  assert.deepEqual(c.routes(), [up.POOL_HEAD_ROUTE, up.EXTEND_ROUTE, up.POOL_HEAD_ROUTE, up.EXTEND_ROUTE]);
}));

test('a name the step-1 extend demoted and the next extend demotes again is access, with no third extend (P3)', () => at(async (b) => {
  const t = await newTable(), c = coordinator(b, { rows: [pname(1)], extendForget: [pname(1)] });
  b.stored.set(keyOf(pname(1)), object(1));
  await t.addSeal(pname(1), sealOf(1, OLD_WEEK));
  await t.prove(pname(1), { md5: sealOf(1, OLD_WEEK).md5, size: sealOf(1, OLD_WEEK).size, lock: Date.now() + DAY });
  // Exactly P3's two trips in the worst case: a third extend would end budget and hide the fault.
  const run = runOf({ worstCase: { objects: 2, bytes: null } });
  const r = await pw.storeBatch(deps(c), t, [item(1)], ctx, run);
  assert.equal(r.end, 'access', r.because);
  assert.deepEqual(c.routes(), [up.EXTEND_ROUTE, up.POOL_HEAD_ROUTE, up.EXTEND_ROUTE]);
  assert.equal(run.charge.objects, 2);
}));

test('once one regrant is refused, no other name in the group asks for one', () => at(async (b) => {
  // Room in bytes for one more regrant of the SMALLER object only: item 2 (larger, first) is refused, item 1 would fit.
  const s1 = object(1).length, s2 = object(2).length;
  assert.ok(s2 > s1, 'the test premise: item 2 is larger');
  const t = await newTable(), c = coordinator(b), run = runOf({ worstCase: { objects: 10, bytes: s1 + s2 + s1 } });
  for (const i of [1, 2]) b.script.set(`PUT ${keyOf(pname(i))}`, [EXPIRED]);
  const r = await pw.storeBatch(deps(c), t, [item(2), item(1)], ctx, run);
  assert.equal(r.end, 'budget');
  assert.deepEqual(c.routes(), [up.GRANT_ROUTE], 'no regrant for item 1 although it would fit');
}));
