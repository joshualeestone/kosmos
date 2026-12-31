'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#10544 poolup slice b2: /extend and the retention request in engine/backupupload.js (plan sections 3 and 4).
 * A stub macRequest answers /extend in the shape of kosmos-relay coordinator/src/backup.rs (ExtendResp: extensions for
 * names it has rows for, presigned PutObjectRetention links signing content-length, content-md5 and host with an empty
 * `retention` query, and unknown for the rest), and a local HTTP server stands in for the bucket's retention PUT.
 * Nothing leaves the machine. */
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const crypto = require('node:crypto');
const up = require('./backupupload');
up.allowHttpForTests(true);

const md5b64 = (b) => crypto.createHash('md5').update(b).digest('base64');
const pname = (i) => crypto.createHash('sha256').update(`pool ${i}`).digest('hex');
const iso = (ms) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');
const amzDate = (ms) => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
const OWNER = 'org1/acct1';
const BASE = 'http://127.0.0.1:9';   // never contacted: only the answer checks run against these links
const keyOf = (name, owner = OWNER, epoch = 1) => `${owner}/${epoch}/pool/${name}`;
const linkFor = (base, key, signedAt, expires, signed, extraQuery) => `${base}/bucket/${key.split('/').map(encodeURIComponent).join('/')}?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential=AKIDTEST%2F20261231%2Fus-east-1%2Fs3%2Faws4_request&X-Amz-Date=${amzDate(signedAt)}&X-Amz-Expires=${expires}&X-Amz-SignedHeaders=${signed}${extraQuery === undefined ? '&retention=' : extraQuery}&X-Amz-Signature=abc`;
const FLOOR = Date.now() + 20 * 86400 * 1000;   // a manifest lock 20 days out: a 33-day extension is past it

/* The coordinator's /extend: an extension for each name with a row, unknown for the rest. `tamper(data)` edits the
   answer before it is returned. */
function coordinator(opts) {
  const o = opts || {};
  const bodies = [];
  const rows = new Set(o.rows || []);
  const macRequest = async (method, route, body) => {
    bodies.push([route, body]);
    assert.equal(method, 'POST');
    if (o.answer) return o.answer(route, body, bodies.length);
    assert.equal(route, up.EXTEND_ROUTE);
    const now = o.now || Date.now();
    const expMs = now + 15 * 60 * 1000;
    const signedAt = Math.floor(expMs / 1000) * 1000 - 15 * 60 * 1000;
    const retain = iso(signedAt + 33 * 86400 * 1000);
    const xml = up.retentionXml(retain);
    const extensions = [], unknown = [];
    for (const n of body.names) {
      if (!rows.has(n)) { unknown.push(n); continue; }
      const key = keyOf(n, o.owner || OWNER, o.keyEpoch || 1);
      extensions.push({ key, url: linkFor(o.base || BASE, key, signedAt, 900, 'content-length%3Bcontent-md5%3Bhost'), headers: { 'content-md5': md5b64(Buffer.from(xml)) }, body: xml });
    }
    const data = { epoch: o.keyEpoch || 1, period: '2026-W53', retain_until: retain, expires_at: iso(expMs), extensions, unknown,
      allowance: { objects: 1000, bytes: null }, remaining: { objects: 990, bytes: null }, pool_lists_remaining: 39, manifests_remaining: 20 };
    if (o.tamper) o.tamper(data);
    return { ok: true, data };
  };
  return { macRequest, bodies };
}

const ask = (c, names, extra) => up.askExtend(c.macRequest, names, OWNER, (extra && extra.runBucket) || null, '1', (extra && extra.floor) || FLOOR);

test('an extend answer is read by key: extensions for names with a row, unknown for the rest, and its counts', async () => {
  const names = [pname(1), pname(2), pname(3)];
  const c = coordinator({ rows: [names[0], names[2]] });
  const r = await ask(c, names);
  assert.equal(r.ok, true, r.out && r.out.because);
  const [route, body] = c.bodies[0];
  assert.equal(route, up.EXTEND_ROUTE);
  assert.deepEqual(body.names, names);
  assert.equal(typeof body.nonce, 'string');
  assert.deepEqual([...r.extensions.keys()], [names[0], names[2]]);
  assert.deepEqual([...r.unknown], [names[1]]);
  const x = r.extensions.get(names[0]);
  assert.equal(x.key, keyOf(names[0]));
  assert.match(x.body, /^<Retention xmlns="http:\/\/s3\.amazonaws\.com\/doc\/2006-03-01\/"><Mode>COMPLIANCE<\/Mode><RetainUntilDate>\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z<\/RetainUntilDate><\/Retention>$/);
  assert.equal(x.headers['content-md5'], md5b64(Buffer.from(x.body)));
  assert.ok(Number.isFinite(r.retainMs) && r.retainMs > FLOOR);
  assert.equal(r.owner, OWNER);
  assert.equal(r.period, '2026-W53');
  assert.deepEqual(r.remaining, { objects: 990, bytes: null });
  assert.equal(r.poolListsRemaining, 39);
  assert.equal(r.manifestsRemaining, 20);
  assert.equal(r.lifetimeMs, 900 * 1000, 'the shortest link\'s signed life (review b2 r2 N8)');
});

test('an answer with every name unknown is the free probe: accepted with no extensions', async () => {
  const names = [pname(4), pname(5)];
  const r = await ask(coordinator({ rows: [] }), names);
  assert.equal(r.ok, true, r.out && r.out.because);
  assert.equal(r.extensions.size, 0);
  assert.deepEqual([...r.unknown].sort(), names.slice().sort());
});

test('extensions in another order than asked are matched by key, never by position', async () => {
  const names = [pname(6), pname(7)];
  const r = await ask(coordinator({ rows: names, tamper: (d) => d.extensions.reverse() }), names);
  assert.equal(r.ok, true, r.out && r.out.because);
  assert.equal(r.extensions.get(names[0]).key, keyOf(names[0]));
  assert.equal(r.extensions.get(names[1]).key, keyOf(names[1]));
});

/* Each tamper makes one thing wrong; the answer must be refused with the reason matching `why`. */
const REFUSALS = [
  ['a name left out', (d) => d.unknown.pop(), /leaves a name out/],
  ['a name in both lists', (d) => d.unknown.push(d.extensions[0].key.split('/')[4]), /lists a name twice/],
  ['a name nobody asked about', (d) => d.unknown.push(pname(99)), /nobody asked about/],
  ['an extension for a name nobody asked about', (d) => { d.extensions[0].key = keyOf(pname(98)); }, /nobody asked about/],
  ['an extension repeated', (d) => d.extensions.push(d.extensions[0]), /repeats a name/],
  ['another account\'s key', (d) => { const x = d.extensions[0]; const n = x.key.split('/')[4]; x.key = keyOf(n, 'org1/acct2'); x.url = x.url.replace('/acct1/', '/acct2/'); }, /is not under org1\/acct1/],
  ['a chunk key, not a pool key', (d) => { const x = d.extensions[0]; const n = x.key.split('/')[4]; x.key = `org1/acct1/1/2026-W53/${n}`; }, /pool key/],
  ['a body with another date', (d) => { d.extensions[0].body = up.retentionXml(iso(Date.now() + 34 * 86400 * 1000)); }, /body is not the COMPLIANCE lock/],
  ['a GOVERNANCE body', (d) => { d.extensions[0].body = d.extensions[0].body.replace('COMPLIANCE', 'GOVERNANCE'); }, /body is not the COMPLIANCE lock/],
  ['content-md5 of another body', (d) => { d.extensions[0].headers['content-md5'] = md5b64(Buffer.from('x')); }, /does not bind its body's MD5/],
  ['no content-md5', (d) => { d.extensions[0].headers = {}; }, /does not bind its body's MD5/],
  ['a content-length that is not the body\'s', (d) => { d.extensions[0].headers['content-length'] = '1'; }, /does not bind its body's length/],
  ['an extra header to send', (d) => { d.extensions[0].headers['x-amz-bypass-governance-retention'] = 'true'; }, /header it may not/],
  ['signing if-none-match too', (d) => { d.extensions[0].url = d.extensions[0].url.replace('content-length%3Bcontent-md5%3Bhost', 'content-length%3Bcontent-md5%3Bhost%3Bif-none-match'); }, /does not sign exactly/],
  ['signing only host', (d) => { d.extensions[0].url = d.extensions[0].url.replace('content-length%3Bcontent-md5%3Bhost', 'host'); }, /does not sign exactly/],
  ['no retention query', (d) => { d.extensions[0].url = d.extensions[0].url.replace('&retention=', ''); }, /no empty retention parameter/],
  ['a retention query with a value', (d) => { d.extensions[0].url = d.extensions[0].url.replace('&retention=', '&retention=x'); }, /no empty retention parameter/],
  ['retention twice', (d) => { d.extensions[0].url = d.extensions[0].url.replace('&retention=', '&retention=&retention='); }, /repeats a parameter/],
  ['another query parameter', (d) => { d.extensions[0].url = d.extensions[0].url.replace('&retention=', '&retention=&versionId=3'); }, /parameter it may not \(versionId\)/],
  ['a link lasting longer than a grant', (d) => { d.extensions[0].url = d.extensions[0].url.replace('X-Amz-Expires=900', 'X-Amz-Expires=3600'); }, /lasts longer than a grant/],
  ['retain_until with milliseconds', (d) => { d.retain_until = d.retain_until.replace('Z', '.000Z'); }, /retain_until in the coordinator's form/],
  ['no retain_until', (d) => { delete d.retain_until; }, /retain_until in the coordinator's form/],
  ['no expires_at', (d) => { delete d.expires_at; }, /no readable expires_at/],
  ['no unknown list', (d) => { delete d.unknown; }, /no extensions and unknown lists/],
  // Review b2 r1 W1 and N4, N5.
  ['two buckets in one answer', (d) => { d.extensions[1].url = d.extensions[1].url.replace('/bucket/', '/other/'); }, /not under the answer's bucket path/],
  ['a name twice in unknown', (d) => d.unknown.push(d.unknown[0]), /lists a name twice/],
  ['content-md5 listed twice in two cases', (d) => { d.extensions[0].headers['Content-MD5'] = d.extensions[0].headers['content-md5']; }, /lists content-md5 twice/],
  ['no headers', (d) => { delete d.extensions[0].headers; }, /has no headers/],
  ['a header that is not text', (d) => { d.extensions[0].headers['content-length'] = { n: 1 }; }, /header that is not text/],
];
for (const [what, tamper, why] of REFUSALS) {
  test(`an extend answer with ${what} is refused`, async () => {
    const names = [pname(10), pname(11), pname(12)];
    const r = await ask(coordinator({ rows: [names[0], names[1]], tamper }), names);
    assert.equal(r.ok, false, `accepted: ${what}`);
    assert.match(r.out.because, why);
    assert.equal(r.out.grantSpent, true, 'an answer the Mac refuses still spent the allowance');
  });
}

test('a lock that matches its body but ends before the manifest lock, or past the PUT ceiling, is refused', async () => {
  const names = [pname(13)];
  const redate = (days) => (d) => {
    const signedAt = Date.parse(d.expires_at) - 15 * 60 * 1000;
    d.retain_until = iso(signedAt + days * 86400 * 1000);
    d.extensions[0].body = up.retentionXml(d.retain_until);
    d.extensions[0].headers['content-md5'] = md5b64(Buffer.from(d.extensions[0].body));
  };
  const early = await ask(coordinator({ rows: names, tamper: redate(33) }), names, { floor: Date.now() + 35 * 86400 * 1000 });
  assert.equal(early.ok, false);
  assert.match(early.out.because, /before this run's manifest lock/);
  const long = await ask(coordinator({ rows: names, tamper: redate(40) }), names);
  assert.equal(long.ok, false);
  assert.match(long.out.because, /lock is not 29 to 39 days/);
  const short = await ask(coordinator({ rows: names, tamper: redate(28) }), names, { floor: Date.now() });
  assert.equal(short.ok, false);
  assert.match(short.out.because, /lock is not 29 to 39 days/);
  // CONTROL: the same rewrite at 33 days, floor below it, is accepted (so the arms above refuse on the date alone).
  const ok = await ask(coordinator({ rows: names, tamper: redate(33) }), names);
  assert.equal(ok.ok, true, ok.out && ok.out.because);
});

test('an answer under another key epoch reads as a moved member, and another bucket than the run\'s is refused', async () => {
  const names = [pname(14)];
  const moved = await ask(coordinator({ rows: names, keyEpoch: 2 }), names);
  assert.equal(moved.ok, false);
  assert.equal(moved.out.otherEpoch, 2);
  const elsewhere = await ask(coordinator({ rows: names }), names, { runBucket: { prefix: '127.0.0.1:9/other/' } });
  assert.equal(elsewhere.ok, false);
  assert.match(elsewhere.out.because, /names another bucket/);
  assert.equal(elsewhere.out.otherBucket, true, 'slice c tells a bucket change from an access fault by this flag (review b2 r1 W3)');
  const same = await ask(coordinator({ rows: names }), names, { runBucket: { prefix: '127.0.0.1:9/bucket/' } });
  assert.equal(same.ok, true, same.out && same.out.because);
});

test('askExtend refuses bad requests before sending anything', async () => {
  const c = coordinator({ rows: [] });
  const many = Array.from({ length: up.MAX_PER_GRANT + 1 }, (_, i) => pname(1000 + i));
  for (const [names, epoch, floor] of [[[], '1', FLOOR], [many, '1', FLOOR], [[pname(1), pname(1)], '1', FLOOR], [['ABC'], '1', FLOOR],
    [[pname(1)], 'x', FLOOR], [[pname(1)], 1, FLOOR], [[pname(1)], '1', NaN], [[pname(1)], '1', undefined]]) {
    const r = await up.askExtend(c.macRequest, names, OWNER, null, epoch, floor);
    assert.equal(r.ok, false);
    assert.equal(r.out.grantSpent, false);
  }
  assert.equal(c.bodies.length, 0, 'nothing was sent');
  // CONTROL: exactly 500 distinct names is a request.
  const r = await up.askExtend(c.macRequest, many.slice(0, up.MAX_PER_GRANT), OWNER, null, '1', FLOOR);
  assert.equal(r.ok, true, r.out && r.out.because);
  assert.equal(c.bodies.length, 1);
});

test('a refused extend request says why, and backup_quota reads as retry later', async () => {
  const quota = coordinator({ answer: () => ({ ok: false, because: 'over the allowance', refusal: { status: 429, code: 'backup_quota' } }) });
  const q = await ask(quota, [pname(20)]);
  assert.equal(q.ok, false);
  assert.equal(q.out.code, 'backup_quota');
  assert.equal(q.out.retryLater, true);
  const off = coordinator({ answer: () => ({ ok: false, because: 'the chunk pool is not on here', refusal: { status: 400, code: 'backup_pool_off' } }) });
  const o = await ask(off, [pname(21)]);
  assert.equal(o.ok, false);
  assert.equal(o.out.code, 'backup_pool_off');
  assert.equal(o.out.retryLater, undefined);
});

test('a replayed extend is asked once more with a fresh nonce', async () => {
  const names = [pname(22)];
  const real = coordinator({ rows: names });
  const c = coordinator({ answer: (route, body, n) => (n === 1 ? { ok: false, because: 'replayed', refusal: { status: 400, code: 'replayed' } } : real.macRequest('POST', route, body)) });
  const r = await ask(c, names);
  assert.equal(r.ok, true, r.out && r.out.because);
  assert.equal(c.bodies.length, 2);
  assert.notEqual(c.bodies[0][1].nonce, c.bodies[1][1].nonce);
});

test('the retention query arm does not loosen any other link: a chunk upload or pool-head url with retention is refused', async () => {
  const now = Date.now();
  const expMs = now + 15 * 60 * 1000, signedAt = Math.floor(expMs / 1000) * 1000 - 15 * 60 * 1000;
  const obj = crypto.randomBytes(up.MIN_OBJECT);
  const key = 'org1/acct1/1/2026-W53/' + pname(30);
  const grant = (q) => ({ epoch: 1, expires_at: iso(expMs), uploads: [{ key, url: linkFor(BASE, key, signedAt, 900, 'content-length%3Bcontent-md5%3Bhost%3Bif-none-match%3Bx-amz-object-lock-mode%3Bx-amz-object-lock-retain-until-date', q),
    headers: { 'content-md5': md5b64(obj), 'if-none-match': '*', 'x-amz-object-lock-mode': 'COMPLIANCE', 'x-amz-object-lock-retain-until-date': iso(signedAt + 33 * 86400 * 1000) } }] });
  const objects = [{ hash: pname(30), object: obj }];
  const bad = up.parseGrant(grant('&retention='), objects, null, null, '1');
  assert.equal(bad.ok, false);
  assert.match(bad.because, /parameter it may not \(retention\)/);
  const good = up.parseGrant(grant(''), objects, null, null, '1');
  assert.equal(good.ok, true, good.because);   // CONTROL: the same grant without it is accepted
  const hexp = now + 5 * 60 * 1000, hAt = Math.floor(hexp / 1000) * 1000 - 5 * 60 * 1000;
  const n = pname(31), hk = keyOf(n);
  const head = (q) => ({ epoch: 1, expires_at: iso(hexp), heads: [{ key: hk, url: linkFor(BASE, hk, hAt, 300, 'host', q) }], unknown: [] });
  const hb = up.parsePoolHead(head('&retention='), [n], OWNER, null, '1');
  assert.equal(hb.ok, false);
  assert.match(hb.because, /parameter it may not \(retention\)/);
  assert.equal(up.parsePoolHead(head(''), [n], OWNER, null, '1').ok, true);   // CONTROL
});

/* ---- putRetention against a local bucket ---- */

async function bucket() {
  const seen = [];
  let script = [];
  const srv = http.createServer((req, res) => {
    const parts = []; req.on('data', (c) => parts.push(c)); req.on('end', () => {
      seen.push({ method: req.method, url: req.url, headers: req.headers, body: Buffer.concat(parts).toString('utf8') });
      const next = script.shift();
      if (!next) { res.statusCode = 200; return res.end(); }
      if (next === 'hang') return;   // never answers: the timeout arm
      const [status, code, message, headers] = next;
      res.writeHead(status, headers || {});
      res.end(code ? `<Error><Code>${code}</Code><Message>${message || ''}</Message></Error>` : '');
    });
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  return { seen, base: `http://127.0.0.1:${srv.address().port}`, set: (s) => { script = s.slice(); },
    close: () => new Promise((r) => { srv.closeAllConnections && srv.closeAllConnections(); srv.close(r); }) };
}

test('putRetention sends the extension exactly as the answer gave it and classifies every answer', async () => {
  const b = await bucket();
  try {
    const names = [pname(40)];
    const r = await ask(coordinator({ rows: names, base: b.base }), names);
    assert.equal(r.ok, true, r.out && r.out.because);
    const x = r.extensions.get(names[0]);
    const ok = await up.putRetention(fetch, x);
    assert.equal(ok.kind, 'extended');
    const sent = b.seen[0];
    assert.equal(sent.method, 'PUT');
    assert.equal(sent.body, x.body);
    assert.equal(sent.headers['content-md5'], x.headers['content-md5']);
    assert.equal(sent.headers['content-length'], String(Buffer.byteLength(x.body)));
    assert.match(sent.url, /[?&]retention=(&|$)/);
    assert.equal(sent.headers['content-type'], undefined, 'no header the answer did not list (review b2 r2 N4)');
    const cases = [
      [[404, 'NoSuchKey'], 'nosuchkey'],
      [[403, 'AccessDenied', 'Access Denied'], 'denied'],
      [[403, 'AccessDenied', 'Request has expired'], 'expired'],
      [[403, 'SignatureDoesNotMatch', 'Request has expired'], 'refused'],   // expiry is AccessDenied's alone (review b2 r2 N7)
      [[403, 'RequestTimeTooSkewed', 'The difference between the request time and the current time is too large.'], 'retry'],
      [[400, 'RequestTimeout'], 'retry'],
      [[400, 'IncompleteBody'], 'retry'],
      [[503, 'SlowDown'], 'retry'],
      [[500, 'InternalError'], 'retry'],
      [[429, null], 'retry'],
      [[409, 'OperationAborted'], 'retry'],
      [[501, 'NotImplemented'], 'refused'],
      [[400, 'InvalidRequest', 'Bucket is missing Object Lock Configuration'], 'refused'],
      [[400, 'BadDigest'], 'refused'],
      [[404, 'NoSuchBucket'], 'refused'],
      [[301, null, null, { location: 'https://elsewhere.example/' }], 'refused'],
    ];
    for (const [answer, kind] of cases) {
      b.set([answer]);
      const n = b.seen.length;
      const got = await up.putRetention(fetch, x);
      assert.equal(got.kind, kind, `${answer[0]} ${answer[1]} read as ${got.kind}`);
      assert.equal(b.seen.length, n + 1, 'one request, no redirect followed');
    }
    b.set(['hang']);
    const slow = await up.putRetention(fetch, x, 200);
    assert.equal(slow.kind, 'retry');
    assert.equal(slow.code, 'timeout');
  } finally { await b.close(); }
  // A bucket that is not listening: the request never connected, so it is a retry.
  const gone = await up.putRetention(fetch, { url: 'http://127.0.0.1:9/bucket/k?retention=', headers: {}, body: up.retentionXml(iso(Date.now())) }, 2000);
  assert.equal(gone.kind, 'retry');
});

test('with no owner given, one answer still has one owner: two accounts in one extend answer are refused (review b2 r1 W2)', async () => {
  const names = [pname(50), pname(51)];
  const tamper = (d) => { const x = d.extensions[1]; const n = x.key.split('/')[4]; x.key = keyOf(n, 'org1/acct2'); x.url = x.url.replace('/acct1/', '/acct2/'); };
  const r = await up.askExtend(coordinator({ rows: names, tamper }).macRequest, names, null, null, '1', FLOOR);
  assert.equal(r.ok, false);
  assert.match(r.out.because, /is not under org1\/acct1/);
  // CONTROL: the same answer without the second account is accepted, and its owner is read from it.
  const ok = await up.askExtend(coordinator({ rows: names }).macRequest, names, null, null, '1', FLOOR);
  assert.equal(ok.ok, true, ok.out && ok.out.because);
  assert.equal(ok.owner, OWNER);
});

test('a pool grant or pool-head answer in another bucket than the run\'s says otherBucket too (review b2 r1 W3)', async () => {
  const now = Date.now();
  const n = pname(60), key = keyOf(n);
  const hexp = now + 5 * 60 * 1000, hAt = Math.floor(hexp / 1000) * 1000 - 5 * 60 * 1000;
  const head = { epoch: 1, expires_at: iso(hexp), heads: [{ key, url: linkFor(BASE, key, hAt, 300, 'host', '') }], unknown: [] };
  const h = up.parsePoolHead(head, [n], OWNER, { prefix: '127.0.0.1:9/other/' }, '1');
  assert.equal(h.ok, false);
  assert.equal(h.otherBucket, true);
  const obj = crypto.randomBytes(up.MIN_OBJECT);
  const expMs = now + 15 * 60 * 1000, signedAt = Math.floor(expMs / 1000) * 1000 - 15 * 60 * 1000;
  const grant = { epoch: 1, expires_at: iso(expMs), uploads: [], pool_uploads: [{ key, url: linkFor(BASE, key, signedAt, 900, 'content-length%3Bcontent-md5%3Bhost%3Bif-none-match%3Bx-amz-object-lock-mode%3Bx-amz-object-lock-retain-until-date', ''),
    headers: { 'content-md5': md5b64(obj), 'if-none-match': '*', 'x-amz-object-lock-mode': 'COMPLIANCE', 'x-amz-object-lock-retain-until-date': iso(signedAt + 33 * 86400 * 1000) } }] };
  const g = up.parsePoolGrant(grant, [{ name: n, object: obj }], OWNER, { prefix: '127.0.0.1:9/other/' }, '1');
  assert.equal(g.ok, false);
  assert.equal(g.otherBucket, true);
  // CONTROL: the run's own bucket is accepted.
  assert.equal(up.parsePoolGrant(grant, [{ name: n, object: obj }], OWNER, { prefix: '127.0.0.1:9/bucket/' }, '1').ok, true);
});

test('review b2 r2: a lock date equal to the manifest lock is accepted (the usual case: both are the period end)', async () => {
  const names = [pname(70)];
  const now = Date.now();
  const first = await ask(coordinator({ rows: names, now }), names);
  assert.equal(first.ok, true, first.out && first.out.because);
  const same = await ask(coordinator({ rows: names, now }), names, { floor: first.retainMs });
  assert.equal(same.ok, true, same.out && same.out.because);
  // CONTROL: one second later is refused, so the arm above tests the edge itself.
  const after = await ask(coordinator({ rows: names, now }), names, { floor: first.retainMs + 1000 });
  assert.equal(after.ok, false);
  assert.match(after.out.because, /before this run's manifest lock/);
});

test('review b2 r2: an all-unknown answer under another key epoch still reads as a moved member', async () => {
  const r = await ask(coordinator({ rows: [], keyEpoch: 2 }), [pname(71)]);
  assert.equal(r.ok, false);
  assert.equal(r.out.otherEpoch, 2);
});

test('review b2 r2: a listed content-length equal to the body\'s is accepted', async () => {
  const names = [pname(72)];
  const r = await ask(coordinator({ rows: names, tamper: (d) => { d.extensions[0].headers['content-length'] = String(Buffer.byteLength(d.extensions[0].body)); } }), names);
  assert.equal(r.ok, true, r.out && r.out.because);
});

test('review b2 r2: counts that are not non-negative integers read as unknown (null), never passed on', async () => {
  const names = [pname(73)];
  const r = await ask(coordinator({ rows: names, tamper: (d) => { d.remaining = { objects: -1, bytes: null }; d.pool_lists_remaining = '39'; d.manifests_remaining = -1; } }), names);
  assert.equal(r.ok, true, r.out && r.out.because);
  assert.equal(r.remaining, null);
  assert.equal(r.poolListsRemaining, null);
  assert.equal(r.manifestsRemaining, null);
});

test('review b2 r2: fetch refusing the request itself is refused, not retried', async () => {
  const fake = async () => { throw new TypeError('Invalid header value'); };
  const r = await up.putRetention(fake, { url: 'http://127.0.0.1:9/bucket/k?retention=', headers: {}, body: up.retentionXml(iso(Date.now())) });
  assert.equal(r.kind, 'refused');
});

test('review b2 r2: without the test switch a retention link must be https to an AWS S3 endpoint, path-style or virtual-hosted', () => {
  const now = Date.now();
  const expMs = now + 15 * 60 * 1000, signedAt = Math.floor(expMs / 1000) * 1000 - 15 * 60 * 1000;
  const retain = iso(signedAt + 33 * 86400 * 1000), xml = up.retentionXml(retain);
  const n = pname(74), key = keyOf(n);
  const q = `X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential=AKIDTEST%2F20261231%2Fus-east-1%2Fs3%2Faws4_request&X-Amz-Date=${amzDate(signedAt)}&X-Amz-Expires=900&X-Amz-SignedHeaders=content-length%3Bcontent-md5%3Bhost&retention=&X-Amz-Signature=abc`;
  const path = key.split('/').map(encodeURIComponent).join('/');
  const answer = (url) => ({ epoch: 1, period: '2026-W53', retain_until: retain, expires_at: iso(expMs), unknown: [], extensions: [{ key, url, headers: { 'content-md5': md5b64(Buffer.from(xml)) }, body: xml }] });
  up.allowHttpForTests(false);
  try {
    const parse = (url) => up.parseExtend(answer(url), [n], OWNER, null, '1', FLOOR);
    assert.equal(parse(`https://s3.us-east-1.amazonaws.com/kbucket/${path}?${q}`).ok, true, 'path-style');
    assert.equal(parse(`https://kbucket.s3.us-east-1.amazonaws.com/${path}?${q}`).ok, true, 'virtual-hosted');
    const plain = parse(`http://s3.us-east-1.amazonaws.com/kbucket/${path}?${q}`);
    assert.equal(plain.ok, false);
    assert.match(plain.because, /is not https/);
    const other = parse(`https://storage.example.com/kbucket/${path}?${q}`);
    assert.equal(other.ok, false);
    assert.match(other.because, /not an AWS S3 endpoint/);
    const local = parse(`http://127.0.0.1:9/bucket/${path}?${q}`);
    assert.equal(local.ok, false, 'a loopback link is refused outside a local coordinator');
  } finally { up.allowHttpForTests(true); }
});

test('review b2 r3: one key under another epoch than its answer is refused, though the answer names the right one', async () => {
  const names = [pname(80), pname(81)];
  const tamper = (d) => { const x = d.extensions[1]; x.key = x.key.replace('/1/pool/', '/2/pool/'); x.url = x.url.replace('/1/pool/', '/2/pool/'); };
  const r = await ask(coordinator({ rows: names, tamper }), names);
  assert.equal(r.ok, false);
  assert.match(r.out.because, /is not under key epoch 1/);
  assert.equal(r.out.otherEpoch, undefined, 'the answer itself names this epoch: a malformed answer, not a moved member');
});

test('review b2 r3: a moved member whose answer also fails a date check still reads as moved', async () => {
  const r = await ask(coordinator({ rows: [pname(82)], keyEpoch: 2, tamper: (d) => { delete d.retain_until; } }), [pname(82)]);
  assert.equal(r.ok, false);
  assert.equal(r.out.otherEpoch, 2);
});

test("review b2 r3: the server's answer on a period's last day (a lock past 38 days, a week past the manifest lock) is accepted", async () => {
  const names = [pname(83)];
  // retain_until_at in a period's last 24 hours locks to the NEXT period's end: up to 38 days and 15 minutes after the
  // link is signed, while the manifest lock (manifest_retain_until) is this period's, a week earlier.
  const lastDay = (d) => {
    const signedAt = Date.parse(d.expires_at) - 15 * 60 * 1000;
    d.retain_until = iso(signedAt + (38 * 86400 + 15 * 60) * 1000);
    d.extensions[0].body = up.retentionXml(d.retain_until);
    d.extensions[0].headers['content-md5'] = md5b64(Buffer.from(d.extensions[0].body));
  };
  const floor = Date.now() + (31 * 86400 + 15 * 60) * 1000;
  const r = await ask(coordinator({ rows: names, tamper: lastDay }), names, { floor });
  assert.equal(r.ok, true, r.out && r.out.because);
  assert.ok(r.retainMs - floor >= 7 * 86400 * 1000 - 60 * 1000);
});

test('review b2 r3: RequestTimeTooSkewed is a retry only on a 400 or 403; a redirect carrying it is refused', async () => {
  const fake = (status) => async () => new Response(`<Error><Code>RequestTimeTooSkewed</Code></Error>`, { status, headers: status === 301 ? { location: 'https://x.example/' } : {} });
  const ext = { url: 'http://127.0.0.1:9/bucket/k?retention=', headers: {}, body: up.retentionXml(iso(Date.now())) };
  assert.equal((await up.putRetention(fake(403), ext)).kind, 'retry');
  assert.equal((await up.putRetention(fake(400), ext)).kind, 'retry');
  assert.equal((await up.putRetention(fake(301), ext)).kind, 'refused');
  assert.equal((await up.putRetention(fake(404), ext)).kind, 'refused');
});

test('review b2 r4: the free probe (floor null) accepts an all-unknown answer, even one with no dates, and refuses one that extends a name', async () => {
  const n = pname(90);
  const probe = await up.askExtend(coordinator({ rows: [], tamper: (d) => { delete d.expires_at; delete d.retain_until; } }).macRequest, [n], OWNER, null, '1', null);
  assert.equal(probe.ok, true, probe.out && probe.out.because);
  assert.equal(probe.expiresAtMs, null, 'absent reads null, as retainMs and lifetimeMs do');
  assert.equal(probe.retainMs, null);
  assert.equal(probe.lifetimeMs, null);
  assert.deepEqual([...probe.unknown], [n]);
  const known = await up.askExtend(coordinator({ rows: [n] }).macRequest, [n], OWNER, null, '1', null);
  assert.equal(known.ok, false);
  assert.match(known.out.because, /probe names only unused ones/);
});

test('review b2 r4: lifetimeMs is the SHORTEST link\'s signed life', async () => {
  const names = [pname(91), pname(92)];
  // The second link signed 300 s later for 600 s: it ends at the same expires_at, and lives 600 s.
  const tamper = (d) => {
    const x = d.extensions[1];
    const u = new URL(x.url);
    const at = Date.parse(d.expires_at) - 600 * 1000;
    u.searchParams.set('X-Amz-Date', amzDate(at));
    u.searchParams.set('X-Amz-Expires', '600');
    x.url = u.toString().replace('retention=&', 'retention=&');
  };
  const r = await ask(coordinator({ rows: names, tamper }), names);
  assert.equal(r.ok, true, r.out && r.out.because);
  assert.equal(r.lifetimeMs, 600 * 1000);
});

test('review b2 r4: putRetention refuses what fetch itself refuses (an undici argument code), and a 403 RequestTimeout', async () => {
  const ext = { url: 'http://127.0.0.1:9/bucket/k?retention=', headers: {}, body: up.retentionXml(iso(Date.now())) };
  const local = async () => { const e = new Error('bad argument'); e.cause = { code: 'UND_ERR_INVALID_ARG' }; throw e; };
  assert.equal((await up.putRetention(local, ext)).kind, 'refused');
  const t403 = async () => new Response('<Error><Code>RequestTimeout</Code></Error>', { status: 403 });
  assert.equal((await up.putRetention(t403, ext)).kind, 'refused');
  const t400 = async () => new Response('<Error><Code>RequestTimeout</Code></Error>', { status: 400 });
  assert.equal((await up.putRetention(t400, ext)).kind, 'retry');   // CONTROL
});
