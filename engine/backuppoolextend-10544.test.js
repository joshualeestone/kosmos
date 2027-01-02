'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#10544 poolup slice c1: the extend pass (engine/backuppoolextend.js, plan section 3). A real name table in a
 * sandbox; a stub macRequest answers /extend as kosmos-relay does (the coordinator below is b2's test stub); a stub fetch
 * answers each retention PUT by key. Nothing leaves the machine. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-poolextpass-10544-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
const bs = require('./backupstate');
const pt = require('./backuppooltable');
const up = require('./backupupload');
const xp = require('./backuppoolextend');
up.allowHttpForTests(true);
test.after(() => fs.rmSync(SANDBOX, { recursive: true, force: true }));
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

const MK = 'ab'.repeat(16);
let tn = 0;
const DAY = 86400 * 1000;
const md5h = (i) => crypto.createHash('md5').update(`seal ${i}`).digest('hex');
/* A table with pool names i in `ids`, each sealed and proved with lock `lockOf(i)`. */
async function tableWith(ids, lockOf) {
  tn += 1;
  const block = bs.forEpoch({}, '1', { memberKeyId: MK });
  const t = await pt.startTable(`o${tn}`, `m${tn}`, block);
  for (const i of ids) {
    await t.addSeal(pname(i), { md5: md5h(i), size: 100 + i, period: '2026-W52' });
    await t.prove(pname(i), { md5: md5h(i), size: 100 + i, lock: lockOf(i) });
  }
  return { t, org: `o${tn}`, member: `m${tn}`, block };
}
const SHORT = () => Date.now() + 5 * DAY;    // before FLOOR: to be extended
const LONG = () => FLOOR + 2 * DAY;          // past FLOOR: already listed, nothing spent
/* A fetch answering each retention PUT by its key's name: `by(name)` returns [status, body] (default 200). */
function bucket(by) {
  const seen = [];
  const fetch = async (url, init) => {
    const name = decodeURIComponent(new URL(url).pathname.split('/').pop());
    seen.push({ name, init });
    const [status, body] = (by && by(name)) || [200, ''];
    return new Response(body, { status });
  };
  return { fetch, seen };
}
const ctx = { owner: OWNER, bucket: null, epoch: '1', floorMs: FLOOR };
const run = (c, b, t, names, extra) => xp.extendPass(Object.assign({ macRequest: c.macRequest, fetch: b.fetch }, extra || {}), t, names, ctx);
const denied = [403, '<Error><Code>AccessDenied</Code></Error>'];
const lockOf = (t, i) => (t.names.get(pname(i)).proved || {}).lock;

test('short proved names are extended and journaled; long, unproved, unknown-to-the-table and repeated names are not asked', async () => {
  const { t, org, member, block } = await tableWith([1, 2, 3], (i) => (i === 3 ? LONG() : SHORT()));
  await t.addSeal(pname(4), { md5: md5h(4), size: 104, period: '2026-W53' });   // a candidate, never proved
  const c = coordinator({ rows: [pname(1), pname(2)] });
  const b = bucket();
  const r = await run(c, b, t, [pname(1), pname(2), pname(2), pname(3), pname(4), pname(5)]);
  assert.equal(r.ok, true, r.because);
  assert.deepEqual(c.bodies.map(([, x]) => x.names), [[pname(1), pname(2)]]);
  assert.deepEqual(r.extended, [pname(1), pname(2)]);
  assert.deepEqual(r.demoted, []);
  assert.equal(b.seen.length, 2);
  for (const i of [1, 2]) assert.ok(lockOf(t, i) >= FLOOR, 'the new lock reaches the manifest lock');
  const back = await pt.loadTable(org, member, block);
  for (const i of [1, 2]) assert.equal(back.names.get(pname(i)).proved.lock, lockOf(t, i), 'journaled');
});

test('unknown and NoSuchKey become candidates keeping their proved seal; a 403 on SOME names of an answer is read as missing', async () => {
  const { t } = await tableWith([1, 2, 3, 4], SHORT);
  const c = coordinator({ rows: [pname(1), pname(2), pname(3)] });   // pname(4): unknown
  const b = bucket((n) => (n === pname(3) ? denied : null));   // pname(2) answers 200 too: a NoSuchKey would make the 403 a denial
  const r = await run(c, b, t, [1, 2, 3, 4].map(pname));
  assert.equal(r.ok, true, r.because);
  assert.deepEqual(r.extended, [pname(1), pname(2)]);
  assert.deepEqual(r.demoted.sort(), [pname(3), pname(4)].sort());
  for (const i of [3, 4]) {
    const e = t.names.get(pname(i));
    assert.equal(e.proved, null);
    assert.deepEqual(e.seals.map((s) => s.md5), [md5h(i)], 'the proved seal kept, for the walk to HEAD');
  }
});

test('a 403 on EVERY retention request of an answer is an access fault, and none of them is demoted', async () => {
  const { t } = await tableWith([1, 2, 3], SHORT);
  const c = coordinator({ rows: [pname(1), pname(2)] });   // pname(3) unknown: still demoted, a fact from the relay
  const b = bucket(() => denied);
  const r = await run(c, b, t, [1, 2, 3].map(pname));
  assert.equal(r.ok, false);
  assert.equal(r.end, 'access');
  assert.match(r.because, /every retention request/);
  for (const i of [1, 2]) assert.ok(t.names.get(pname(i)).proved, 'not demoted');
  assert.deepEqual(r.demoted, [pname(3)]);
});

test('a transient mid-answer ends the run as weekly, keeping what was done and changing nothing for that name', async () => {
  const { t } = await tableWith([1, 2, 3], SHORT);
  const c = coordinator({ rows: [1, 2, 3].map(pname) });
  const b = bucket((n) => (n === pname(2) ? [503, '<Error><Code>SlowDown</Code></Error>'] : null));
  const before = lockOf(t, 2);
  const r = await run(c, b, t, [1, 2, 3].map(pname));
  assert.equal(r.ok, false);
  assert.equal(r.end, 'weekly');
  assert.deepEqual(r.extended, [pname(1)]);
  assert.equal(lockOf(t, 2), before);
  assert.equal(b.seen.length, 2, 'nothing sent after the transient');
});

test('the relay\'s refusals map to the run\'s endings', async () => {
  const cases = [
    [{ answer: () => ({ ok: false, because: 'over', refusal: { status: 429, code: 'backup_quota' } }) }, 'weekly'],
    [{ answer: () => ({ ok: false, because: 'off', refusal: { status: 400, code: 'backup_pool_off' } }) }, 'poolOff'],
    [{ answer: () => ({ ok: false, because: 'lineage', refusal: { status: 403, code: 'own_lineage' } }) }, 'member'],
    [{ answer: () => ({ ok: false, because: 'destination', refusal: { status: 503, code: 'backup_destination_unavailable' } }) }, 'weekly'],
    [{ answer: () => ({ ok: false, because: 'consent', refusal: { status: 409, code: 'org_consent_changed' } }) }, 'member'],
    [{ answer: () => ({ ok: false, because: 'member', refusal: { status: 403, code: 'backup_not_member' } }) }, 'member'],
    [{ answer: () => ({ ok: false, because: 'the tunnel is down' }) }, 'weekly'],
    [{ answer: () => ({ ok: false, because: 'db', refusal: { status: 503, code: null } }) }, 'weekly'],
    [{ answer: () => ({ ok: false, because: 'busy', notSent: true }) }, 'weekly'],
    [{ answer: () => ({ ok: false, because: 'replay', refusal: { status: 401, code: 'replayed' } }) }, 'weekly'],
    [{ answer: () => ({ ok: false, because: 'refused (HTTP 401 on /v1/org/backup/extend): timestamp outside window', refusal: { status: 401, code: null } }) }, 'weekly'],
    [{ answer: () => ({ ok: false, because: 'refused (HTTP 401 on /v1/org/backup/extend): this computer was retired', refusal: { status: 401, code: null } }) }, 'weekly'],
    [{ answer: () => ({ ok: false, because: 'timeout', refusal: { status: 408, code: null } }) }, 'weekly'],
    [{ answer: () => ({ ok: false, because: 'off', refusal: { status: 404, code: 'backup_off' } }) }, 'member'],
    [{ answer: () => ({ ok: false, because: 'words', refusal: { status: 409, code: 'backup_not_in_words' } }) }, 'member'],
    [{ answer: () => ({ ok: false, because: 'key', refusal: { status: 409, code: 'personal_backup_key_pending' } }) }, 'member'],
    [{ answer: () => ({ ok: false, because: 'unpaid', refusal: { status: 403, code: 'org_unpaid' } }) }, 'member'],
    [{ answer: () => ({ ok: false, because: 'own bucket', refusal: { status: 404, code: 'backup_own_bucket_off' } }) }, 'member'],
    [{ answer: () => ({ ok: false, because: 'bad', refusal: { status: 400, code: 'backup_bad_size' } }) }, 'access'],
    [{ answer: () => ({ ok: false, because: 'forbidden', refusal: { status: 403, code: 'forbidden' } }) }, 'access'],
    [{ answer: () => ({ ok: false, because: 'moved', refusal: { status: 302, code: null } }) }, 'access'],
    [{ keyEpoch: 2 }, 'moved'],
    [{ tamper: (d) => { d.extensions[0].body += ' '; } }, 'access'],
  ];
  for (const [opts, end] of cases) {
    const { t } = await tableWith([1], SHORT);
    const r = await run(coordinator(Object.assign({ rows: [pname(1)] }, opts)), bucket(), t, [pname(1)]);
    assert.equal(r.ok, false);
    assert.equal(r.end, end, JSON.stringify(Object.keys(opts)) + ' ' + r.because);
    if (end === 'member') assert.match(String(r.code), /^(own_lineage|org_consent_changed|backup_not_member|backup_off|backup_not_in_words|personal_backup_key_pending|org_unpaid|backup_own_bucket_off)$/, 'with its code');
    assert.ok(t.names.get(pname(1)).proved, 'nothing changed');
  }
});

test('a retention PUT refused (a 3xx, another 4xx) is an access fault', async () => {
  for (const resp of [[301, ''], [400, '<Error><Code>InvalidRequest</Code></Error>']]) {
    const { t } = await tableWith([1], SHORT);
    const r = await run(coordinator({ rows: [pname(1)] }), bucket(() => resp), t, [pname(1)]);
    assert.equal(r.end, 'access', String(resp[0]));
  }
});

test('more than 500 short names go in calls of at most 500, each answer sent before the next call', async () => {
  const ids = Array.from({ length: 501 }, (_, i) => i + 1);
  const { t } = await tableWith(ids, SHORT);
  const order = [];
  const c = coordinator({ rows: ids.map(pname) });
  const ask = c.macRequest;
  c.macRequest = async (...a) => { order.push('ask'); return ask(...a); };
  const b = bucket();
  const f = b.fetch;
  const r = await xp.extendPass({ macRequest: c.macRequest, fetch: async (...a) => { order.push('put'); return f(...a); } }, t, ids.map(pname), ctx);
  assert.equal(r.ok, true, r.because);
  assert.deepEqual(c.bodies.map(([, x]) => x.names.length), [500, 1]);
  assert.equal(order.indexOf('ask', 1), 501, 'the second call after all 500 PUTs');
  assert.equal(r.extended.length, 501);
});

test('a link in its last minute on this Mac\'s clock is not used: the run ends as weekly before sending it', async () => {
  for (const [spent, sends] of [[15 * 60 * 1000 - 30 * 1000, 1], [15 * 60 * 1000 - 90 * 1000, 2]]) {
    const { t } = await tableWith([1, 2], SHORT);
    let clock = Date.now();
    const b = bucket(() => { clock += spent; return null; });   // the first PUT takes all but 30 s (or 90 s) of the link's life
    const r = await xp.extendPass({ macRequest: coordinator({ rows: [pname(1), pname(2)], now: clock }).macRequest, fetch: b.fetch, now: () => clock }, t, [pname(1), pname(2)], ctx);
    assert.equal(b.seen.length, sends, `with ${(15 * 60 * 1000 - spent) / 1000} s left`);
    if (sends === 1) { assert.equal(r.end, 'weekly'); assert.match(r.because, /links ran out/); } else assert.equal(r.ok, true, r.because);   // CONTROL at 90 s
  }
});

test('nothing short: no request at all', async () => {
  const { t } = await tableWith([1], LONG);
  const c = coordinator({ rows: [pname(1)] });
  const r = await run(c, bucket(), t, [pname(1)]);
  assert.equal(r.ok, true);
  assert.equal(c.bodies.length, 0);
});

test('review c1 r1: the 403 judgement covers the whole pass: a lone 403 in the last batch is read as missing when others answered 200', async () => {
  const ids = Array.from({ length: 501 }, (_, i) => i + 1);
  const { t } = await tableWith(ids, SHORT);
  const r = await run(coordinator({ rows: ids.map(pname) }), bucket((n) => (n === pname(501) ? denied : null)), t, ids.map(pname));
  assert.equal(r.ok, true, r.because);
  assert.deepEqual(r.demoted, [pname(501)]);
});

test('review c1 r1: 403s collected before a mid-pass ending are neither demoted nor an access fault', async () => {
  const { t } = await tableWith([1, 2, 3], SHORT);
  const b = bucket((n) => (n === pname(1) ? denied : n === pname(2) ? [503, ''] : null));
  const r = await run(coordinator({ rows: [1, 2, 3].map(pname) }), b, t, [1, 2, 3].map(pname));
  assert.equal(r.end, 'weekly');
  assert.ok(t.names.get(pname(1)).proved);
  assert.deepEqual(r.demoted, []);
});

test('review c1 r1: an expired retention link ends weekly; another bucket ends moved; bad input never reaches the relay and is not access', async () => {
  const { t } = await tableWith([1], SHORT);
  const exp = await run(coordinator({ rows: [pname(1)] }), bucket(() => [403, '<Error><Code>AccessDenied</Code><Message>Request has expired</Message></Error>']), t, [pname(1)]);
  assert.equal(exp.end, 'weekly', exp.because);
  const { t: t2 } = await tableWith([1], SHORT);
  const c = coordinator({ rows: [pname(1)] });
  const moved = await xp.extendPass({ macRequest: c.macRequest, fetch: bucket().fetch }, t2, [pname(1)], Object.assign({}, ctx, { bucket: { prefix: '127.0.0.1:9/other/' } }));
  assert.equal(moved.end, 'moved', moved.because);
  const c3 = coordinator({ rows: [pname(1)] });
  const bad = await xp.extendPass({ macRequest: c3.macRequest, fetch: bucket().fetch }, t2, [pname(1)], Object.assign({}, ctx, { epoch: 1 }));
  assert.equal(bad.end, 'weekly', bad.because);
  assert.equal(c3.bodies.length, 0);
});

test('review c1 r1: a refused answer the relay counted reports its names as asked', async () => {
  const { t } = await tableWith([1, 2], SHORT);
  const r = await run(coordinator({ rows: [pname(1), pname(2)], tamper: (d) => { d.extensions[0].body += ' '; } }), bucket(), t, [pname(1), pname(2)]);
  assert.equal(r.end, 'access');
  assert.deepEqual(r.asked, [pname(1), pname(2)]);
});

test('review c1 r1: a journal write that fails ends the run as weekly with what was done, never a rejected promise', async () => {
  const { t } = await tableWith([1, 2], SHORT);
  let n = 0;
  const real = t.prove.bind(t);
  t.prove = (...a) => (++n === 2 ? Promise.reject(Object.assign(new Error('EIO'), { code: 'io' })) : real(...a));
  const r = await run(coordinator({ rows: [pname(1), pname(2)] }), bucket(), t, [pname(1), pname(2)]);
  assert.equal(r.end, 'weekly');
  assert.match(r.because, /could not be written/);
  assert.deepEqual(r.extended, [pname(1)]);
});

test('review c1 r2: an answer whose every request is 403 ends access at once, so a later transient cannot hide it', async () => {
  const ids = Array.from({ length: 501 }, (_, i) => i + 1);
  const { t } = await tableWith(ids, SHORT);
  const c = coordinator({ rows: ids.map(pname) });
  const r = await run(c, bucket((n) => (n === pname(501) ? [503, ''] : denied)), t, ids.map(pname));
  assert.equal(r.end, 'access');
  assert.equal(c.bodies.length, 1, 'no second /extend spent');
  assert.deepEqual(r.demoted, []);
});

test('review c1 r2: bad input to the pass is weekly, never access', async () => {
  const { t } = await tableWith([1], SHORT);
  const c = coordinator({ rows: [pname(1)] });
  for (const [deps, tbl, cx] of [[{}, t, ctx], [{ macRequest: c.macRequest }, null, ctx], [{ macRequest: c.macRequest }, t, Object.assign({}, ctx, { floorMs: NaN })]]) {
    const r = await xp.extendPass(deps, tbl, [pname(1)], cx);
    assert.equal(r.end, 'weekly', r.because);
  }
  assert.equal(c.bodies.length, 0);
});

test('review c1 r2: with no bucket given, the first answer fixes it: a later answer in another bucket ends moved', async () => {
  const ids = Array.from({ length: 501 }, (_, i) => i + 1);
  const { t } = await tableWith(ids, SHORT);
  const c = coordinator({ rows: ids.map(pname) });
  const ask = c.macRequest;
  let n = 0;
  c.macRequest = async (...a) => {
    const r = await ask(...a);
    if (++n === 2) for (const x of r.data.extensions) x.url = x.url.replace('/bucket/', '/other/');
    return r;
  };
  const r = await run(c, bucket(), t, ids.map(pname));
  assert.equal(r.end, 'moved', r.because);
  assert.equal(r.bucketPrefix, '127.0.0.1:9/bucket/');
  assert.equal(r.extended.length, 500);
});

test('review c1 r2: unknown is demoted at once, before a later transient in the same answer', async () => {
  const { t } = await tableWith([1, 2], SHORT);
  const r = await run(coordinator({ rows: [pname(1)] }), bucket(() => [503, '']), t, [pname(1), pname(2)]);
  assert.equal(r.end, 'weekly');
  assert.deepEqual(r.demoted, [pname(2)]);
  assert.equal(t.names.get(pname(2)).proved, null);
});

test('review c1 r2: a failing demote ends weekly too; a lost answer counts its names as asked; this Mac refusing its own fetch is weekly', async () => {
  const { t } = await tableWith([1, 2], SHORT);
  t.demote = () => Promise.reject(new Error('EIO'));
  const r = await run(coordinator({ rows: [pname(1)] }), bucket(), t, [pname(1), pname(2)]);
  assert.equal(r.end, 'weekly');
  assert.match(r.because, /could not be written/);
  const { t: t2 } = await tableWith([1], SHORT);
  const lost = await run(coordinator({ answer: () => ({ ok: false, because: 'the tunnel is down' }) }), bucket(), t2, [pname(1)]);
  assert.deepEqual(lost.asked, [pname(1)]);
  const never = await run(coordinator({ answer: () => ({ ok: false, because: 'busy', notSent: true }) }), bucket(), t2, [pname(1)]);
  assert.deepEqual(never.asked, []);   // CONTROL
  const { t: t3 } = await tableWith([1], SHORT);
  const local = await xp.extendPass({ macRequest: coordinator({ rows: [pname(1)] }).macRequest, fetch: async () => { throw new TypeError('bad header'); } }, t3, [pname(1)], ctx);
  assert.equal(local.end, 'weekly', local.because);
});

test('review c1 r3: an all-unknown first answer fixes no bucket; the first answer that names one does', async () => {
  const ids = Array.from({ length: 1001 }, (_, i) => i + 1);
  const { t } = await tableWith(ids, SHORT);
  const c = coordinator({ rows: ids.slice(500).map(pname) });   // the first 500 have no relay row
  const ask = c.macRequest;
  let n = 0;
  c.macRequest = async (...a) => {
    const r = await ask(...a);
    if (++n === 3) for (const x of r.data.extensions) x.url = x.url.replace('/bucket/', '/other/');
    return r;
  };
  const r = await run(c, bucket(), t, ids.map(pname));
  assert.equal(r.end, 'moved', r.because);
  assert.equal(r.bucketPrefix, '127.0.0.1:9/bucket/');
  assert.equal(r.extended.length, 500);
});

test('review c1 r4: asked counts every name of a passing pass, and of a plain status refusal', async () => {
  const { t } = await tableWith([1, 2], SHORT);
  const ok = await run(coordinator({ rows: [pname(1), pname(2)] }), bucket(), t, [pname(1), pname(2)]);
  assert.deepEqual(ok.asked, [pname(1), pname(2)]);
  const { t: t2 } = await tableWith([1], SHORT);
  const no = await run(coordinator({ answer: () => ({ ok: false, because: 'bad', refusal: { status: 400, code: 'backup_bad_size' } }) }), bucket(), t2, [pname(1)]);
  assert.deepEqual(no.asked, [pname(1)]);
});

test('review c1 r4: no owner is refused before any request; a failing demote on NoSuchKey or an end-of-pass 403 ends weekly', async () => {
  const { t } = await tableWith([1, 2], SHORT);
  const c = coordinator({ rows: [pname(1)] });
  for (const owner of [undefined, '', 'org1', 'org1/acct1/x']) {
    const r = await xp.extendPass({ macRequest: c.macRequest, fetch: bucket().fetch }, t, [pname(1)], Object.assign({}, ctx, { owner }));
    assert.equal(r.end, 'weekly', String(owner));
  }
  assert.equal(c.bodies.length, 0);
  for (const resp of [[404, '<Error><Code>NoSuchKey</Code></Error>'], denied]) {
    const { t: tt } = await tableWith([1, 2], SHORT);
    tt.demote = () => Promise.reject(new Error('EIO'));
    // pname(1) answers 200, so a 403 on pname(2) is read as missing and demoted at the end of the pass.
    const r = await run(coordinator({ rows: [pname(1), pname(2)] }), bucket((n) => (n === pname(2) ? resp : null)), tt, [pname(1), pname(2)]);
    assert.equal(r.end, 'weekly', String(resp[0]));
    assert.match(r.because, /could not be written/);
  }
});

test('review c1 r5: the journaled lock is exactly the answer\'s retain_until', async () => {
  const { t } = await tableWith([1], SHORT);
  let retain = null;
  const r = await run(coordinator({ rows: [pname(1)], tamper: (d) => { retain = d.retain_until; } }), bucket(), t, [pname(1)]);
  assert.equal(r.ok, true, r.because);
  assert.equal(lockOf(t, 1), Date.parse(retain));
});

test('review c1 r5: the link deadline runs from the ask, so a late answer\'s links are not used', async () => {
  const { t } = await tableWith([1], SHORT);
  let clock = Date.now();
  const c = coordinator({ rows: [pname(1)], now: clock });
  const late = async (...a) => { const r = await c.macRequest(...a); clock += 14.5 * 60 * 1000; return r; };
  const b = bucket();
  const r = await xp.extendPass({ macRequest: late, fetch: b.fetch, now: () => clock }, t, [pname(1)], ctx);
  assert.equal(r.end, 'weekly');
  assert.equal(b.seen.length, 0);
});

test('review c1 r5: an answer of two or more all 403 after earlier 200s is access; a 403 in a pass with a NoSuchKey is access', async () => {
  const ids = Array.from({ length: 502 }, (_, i) => i + 1);
  const { t } = await tableWith(ids, SHORT);
  const r = await run(coordinator({ rows: ids.map(pname) }), bucket((n) => (n === pname(501) || n === pname(502) ? denied : null)), t, ids.map(pname));
  assert.equal(r.end, 'access', r.because);
  assert.deepEqual(r.demoted, []);
  const { t: t2 } = await tableWith([1, 2, 3], SHORT);
  const r2 = await run(coordinator({ rows: [1, 2, 3].map(pname) }), bucket((n) => (n === pname(1) ? [404, '<Error><Code>NoSuchKey</Code></Error>'] : n === pname(2) ? denied : null)), t2, [1, 2, 3].map(pname));
  assert.equal(r2.end, 'access', r2.because);
  assert.match(r2.because, /also answered NoSuchKey/);
});

test('review c1 r6: a pass of one request answered 403 is access, and nothing is demoted', async () => {
  const { t } = await tableWith([1], SHORT);
  const r = await run(coordinator({ rows: [pname(1)] }), bucket(() => denied), t, [pname(1)]);
  assert.equal(r.end, 'access', r.because);
  assert.deepEqual(r.demoted, []);
  assert.ok(t.names.get(pname(1)).proved);
});

test('review c1 r6 N3: a 403 and a NoSuchKey already in the answer make a later transient access, not weekly', async () => {
  const { t } = await tableWith([1, 2, 3], SHORT);
  const b = bucket((n) => (n === pname(1) ? [404, '<Error><Code>NoSuchKey</Code></Error>'] : n === pname(2) ? denied : [503, '']));
  const r = await run(coordinator({ rows: [1, 2, 3].map(pname) }), b, t, [1, 2, 3].map(pname));
  assert.equal(r.end, 'access', r.because);
  assert.match(r.because, /also answered NoSuchKey/);
  assert.ok(t.names.get(pname(2)).proved, 'the 403 name is not demoted');
  // Control: the same answer without the NoSuchKey stays weekly (a lone 403 before a transient is not yet a fault).
  const { t: t2 } = await tableWith([1, 2, 3], SHORT);
  const r2 = await run(coordinator({ rows: [1, 2, 3].map(pname) }), bucket((n) => (n === pname(2) ? denied : n === pname(3) ? [503, ''] : null)), t2, [1, 2, 3].map(pname));
  assert.equal(r2.end, 'weekly', r2.because);
});

test('review c1 r6 N4: a bucket holder with no prefix is fixed by the first answer, so a later answer in another bucket ends moved', async () => {
  const ids = Array.from({ length: 501 }, (_, i) => i + 1);
  const { t } = await tableWith(ids, SHORT);
  const c = coordinator({ rows: ids.map(pname) });
  const ask = c.macRequest;
  let n = 0;
  c.macRequest = async (...a) => {
    const r = await ask(...a);
    if (++n === 2) for (const x of r.data.extensions) x.url = x.url.replace('/bucket/', '/other/');
    return r;
  };
  const r = await xp.extendPass({ macRequest: c.macRequest, fetch: bucket().fetch }, t, ids.map(pname), Object.assign({}, ctx, { bucket: {} }));
  assert.equal(r.end, 'moved', r.because);
  assert.equal(r.bucketPrefix, '127.0.0.1:9/bucket/');
});

test('review c1 r6 N5: a name demoted between the shortlist and its answer is neither extended nor journaled', async () => {
  const { t, org, member, block } = await tableWith([1, 2], SHORT);
  const c = coordinator({ rows: [pname(1), pname(2)] });
  const ask = c.macRequest;
  c.macRequest = async (...a) => { await t.demote(pname(1)); return ask(...a); };   // a compaction meanwhile
  const b = bucket();
  const r = await run(c, b, t, [pname(1), pname(2)]);
  assert.equal(r.ok, true, r.because);
  assert.deepEqual(r.extended, [pname(2)]);
  assert.equal(t.names.get(pname(1)).proved, null, 'not proved again');
  const back = await pt.loadTable(org, member, block);
  assert.equal(back.names.get(pname(1)).proved, null, 'nothing journaled for it');
});

test('review c1 r7 W1: one 403 in a short first answer waits for the pass end, where later 200s make it missing', async () => {
  const ids = Array.from({ length: 1000 }, (_, i) => i + 1);
  const { t } = await tableWith(ids, SHORT);
  const rows = [1, ...ids.slice(500)].map(pname);   // answer 1: name 1 an extension, 499 unknown; answer 2: 500 extensions
  const c = coordinator({ rows });
  const r = await run(c, bucket((n) => (n === pname(1) ? denied : null)), t, ids.map(pname));
  assert.equal(r.ok, true, r.because);
  assert.equal(c.bodies.length, 2, 'the second answer is asked');
  assert.ok(r.demoted.includes(pname(1)), 'the 403 is read as missing');
  assert.equal(r.extended.length, 500);
  // Control: two 403s that make up all the requests of a first answer still end access at once.
  const { t: t2 } = await tableWith(ids, SHORT);
  const c2 = coordinator({ rows: [1, 2, ...ids.slice(500)].map(pname) });
  const r2 = await run(c2, bucket((n) => (n === pname(1) || n === pname(2) ? denied : null)), t2, ids.map(pname));
  assert.equal(r2.end, 'access', r2.because);
  assert.equal(c2.bodies.length, 1);
});

test('review c1 r7 W2: charged sums the extensions of every answer, not row-less unknowns; the LAST answer\'s remaining figures are returned', async () => {
  const ids = Array.from({ length: 503 }, (_, i) => i + 1);
  const { t } = await tableWith(ids, SHORT);
  // Answer 1: 500 names, 498 with a row; answer 2: 3 names, 1 with a row (names 2 and 3 of it unknown, never charged).
  const rows = ids.filter((i) => i !== 7 && i !== 9 && i !== 502 && i !== 503).map(pname);
  let n = 0;
  const c = coordinator({ rows, tamper: (d) => { n += 1; d.remaining = { objects: 1000 - n, bytes: null }; d.pool_lists_remaining = 40 - n; d.manifests_remaining = 21 - n; } });
  const r = await run(c, bucket(), t, ids.map(pname));
  assert.equal(r.ok, true, r.because);
  assert.equal(c.bodies.length, 2);
  assert.equal(r.asked.length, 503);
  assert.equal(r.charged, 498 + 1, 'summed over both answers');
  assert.deepEqual(r.remaining, { objects: 998, bytes: null }, 'the last answer\'s');
  assert.equal(r.poolListsRemaining, 38);
  assert.equal(r.manifestsRemaining, 19);
});

test('review c1 r7 N3: links running out with two or more requests, all 403, is access; with one, weekly', async () => {
  for (const [n403, want] of [[2, 'access'], [1, 'weekly']]) {
    const { t } = await tableWith([1, 2, 3], SHORT);
    let clock = Date.now();
    const b = bucket((n) => { if (n === pname(n403)) clock += 3600 * 1000; return denied; });   // the clock jumps past the links after n403 sends
    const r = await xp.extendPass({ macRequest: coordinator({ rows: [1, 2, 3].map(pname) }).macRequest, fetch: b.fetch, now: () => clock }, t, [1, 2, 3].map(pname), ctx);
    assert.equal(r.end, want, `${n403}: ${r.because}`);
    assert.deepEqual(r.demoted, []);
  }
});

test('review c1 r7 N4: a predicted value that is not a list ends weekly, never a rejected promise', async () => {
  const { t } = await tableWith([1], SHORT);
  const c = coordinator({ rows: [pname(1)] });
  for (const bad of [{}, 5]) {
    const r = await run(c, bucket(), t, bad);
    assert.equal(r.end, 'weekly', r.because);
  }
  assert.equal(c.bodies.length, 0);
});

test('review c1 r10 W1: a request refused as replayed counts its names as asked', async () => {
  const { t } = await tableWith([1], SHORT);
  const r = await run(coordinator({ rows: [pname(1)], answer: () => ({ ok: false, because: 'replay', refusal: { status: 401, code: 'replayed' } }) }), bucket(), t, [pname(1)]);
  assert.equal(r.end, 'weekly', r.because);
  assert.deepEqual(r.asked, [pname(1)]);
  assert.equal(r.charged, 0);
});

test('review c1 r10 W2: one 403 in each of two answers, nothing else sent, is access after the second answer', async () => {
  const ids = Array.from({ length: 1001 }, (_, i) => i + 1);
  const { t } = await tableWith(ids, SHORT);
  const c = coordinator({ rows: [1, 501, 1001].map(pname) });   // answers 1 and 2: one extension each, the rest unknown
  const r = await run(c, bucket(() => denied), t, ids.map(pname));
  assert.equal(r.end, 'access', r.because);
  assert.equal(c.bodies.length, 2, 'no third /extend spent');
  assert.ok(t.names.get(pname(1)).proved && t.names.get(pname(501)).proved, 'neither 403 name demoted');
});

test('review c1 r10 N1: a 403 and a NoSuchKey make links running out, or this Mac refusing its fetch, access too', async () => {
  const nsk = [404, '<Error><Code>NoSuchKey</Code></Error>'];
  // links out after the 403 and the NoSuchKey
  const { t } = await tableWith([1, 2, 3], SHORT);
  let clock = Date.now();
  const b = bucket((n) => { if (n === pname(2)) clock += 3600 * 1000; return n === pname(1) ? nsk : denied; });
  const r = await xp.extendPass({ macRequest: coordinator({ rows: [1, 2, 3].map(pname) }).macRequest, fetch: b.fetch, now: () => clock }, t, [1, 2, 3].map(pname), ctx);
  assert.equal(r.end, 'access', r.because);
  // this Mac's own fetch refusing the third request
  const { t: t2 } = await tableWith([1, 2, 3], SHORT);
  const b2 = bucket((n) => (n === pname(1) ? nsk : denied));
  const fetch2 = async (url, init) => { if (decodeURIComponent(new URL(url).pathname.split('/').pop()) === pname(3)) throw new TypeError('bad header'); return b2.fetch(url, init); };
  const r2 = await xp.extendPass({ macRequest: coordinator({ rows: [1, 2, 3].map(pname) }).macRequest, fetch: fetch2 }, t2, [1, 2, 3].map(pname), ctx);
  assert.equal(r2.end, 'access', r2.because);
});

test('review c1 r10 N4: a failed journal write after a 403 and a NoSuchKey is access, not weekly', async () => {
  const { t } = await tableWith([1, 2, 3], SHORT);
  const real = t.prove.bind(t);
  t.prove = (...a) => (a[0] === pname(3) ? Promise.reject(new Error('EIO')) : real(...a));
  const b = bucket((n) => (n === pname(1) ? [404, '<Error><Code>NoSuchKey</Code></Error>'] : n === pname(2) ? denied : null));
  const r = await run(coordinator({ rows: [1, 2, 3].map(pname) }), b, t, [1, 2, 3].map(pname));
  assert.equal(r.end, 'access', r.because);
});

test('review c1 r11 W: a replayed first attempt whose retry is never sent still counts its names as asked', async () => {
  const { t } = await tableWith([1], SHORT);
  const answers = [{ ok: false, because: 'replay', refusal: { status: 401, code: 'replayed' } }, { ok: false, because: 'busy', notSent: true }];
  const r = await run(coordinator({ rows: [pname(1)], answer: (route, body, n) => answers[n - 1] }), bucket(), t, [pname(1)]);
  assert.equal(r.end, 'weekly', r.because);
  assert.deepEqual(r.asked, [pname(1)]);
  // Control: a request never sent at all counts nothing.
  const { t: t2 } = await tableWith([1], SHORT);
  const never = await run(coordinator({ rows: [pname(1)], answer: () => ({ ok: false, because: 'busy', notSent: true }) }), bucket(), t2, [pname(1)]);
  assert.deepEqual(never.asked, []);
});

test('review c1 r11 N: a throwing predicted iterator or clock ends weekly, never a rejected promise', async () => {
  const { t } = await tableWith([1], SHORT);
  const boom = { [Symbol.iterator]: function* () { throw new Error('boom'); } };
  const r = await run(coordinator({ rows: [pname(1)] }), bucket(), t, boom);
  assert.equal(r.end, 'weekly');
  assert.match(r.because, /boom/);
  const r2 = await xp.extendPass({ macRequest: coordinator({ rows: [pname(1)] }).macRequest, fetch: bucket().fetch, now: () => { throw new Error('clock'); } }, t, [pname(1)], ctx);
  assert.equal(r2.end, 'weekly');
  assert.match(r2.because, /clock/);
});

test('review c1 r12: a proved lock exactly at the manifest lock is not asked; a later answer without figures clears them', async () => {
  const { t } = await tableWith([1, 2], (i) => (i === 1 ? FLOOR : SHORT()));
  const c = coordinator({ rows: [pname(1), pname(2)] });
  const r = await run(c, bucket(), t, [pname(1), pname(2)]);
  assert.equal(r.ok, true, r.because);
  assert.deepEqual(c.bodies.map(([, x]) => x.names), [[pname(2)]]);
  const ids = Array.from({ length: 501 }, (_, i) => i + 1);
  const { t: t2 } = await tableWith(ids, SHORT);
  let n = 0;
  const r2 = await run(coordinator({ rows: ids.map(pname), tamper: (d) => { if (++n === 2) { delete d.remaining; delete d.pool_lists_remaining; } } }), bucket(), t2, ids.map(pname));
  assert.equal(r2.ok, true, r2.because);
  assert.equal(r2.remaining, null);
  assert.equal(r2.poolListsRemaining, null);
});

/* kosmos#10544 c3a1 (plan poolseal-10544 section 6, D7; check C7): the list's stale rule forces a pass over names this
   Mac holds PROVED past the floor. */
test('C7: with force, PROVED names locked past floorMs are sent; a CANDIDATE and a name the table does not hold never are; an answer locking before floorMs is still refused', async () => {
  const { t } = await tableWith([1, 2], LONG);
  await t.addSeal(pname(3), { md5: md5h(3), size: 103, period: '2026-W53' });   // a candidate, never proved
  const predicted = [pname(1), pname(2), pname(3), pname(4)];                   // pname(4): not in the table at all
  // CONTROL: the same call without force sends nothing, since every proved lock is past the floor.
  const c0 = coordinator({ rows: [pname(1), pname(2)] });
  const r0 = await run(c0, bucket(), t, predicted);
  assert.equal(r0.ok, true, r0.because);
  assert.equal(c0.bodies.length, 0, 'without force nothing is asked');
  const c = coordinator({ rows: [pname(1), pname(2)] });
  const b = bucket();
  const r = await xp.extendPass({ macRequest: c.macRequest, fetch: b.fetch }, t, predicted, Object.assign({}, ctx, { force: true }));
  assert.equal(r.ok, true, r.because);
  assert.deepEqual(c.bodies.map(([, x]) => x.names), [[pname(1), pname(2)]], 'only the proved names, whatever their lock');
  assert.deepEqual(r.asked, [pname(1), pname(2)]);
  assert.deepEqual(r.extended, [pname(1), pname(2)]);
  assert.equal(b.seen.length, 2);
  // The answer is still checked against floorMs: a floor past the relay's 33-day lock refuses it (an access fault).
  const far = Date.now() + 35 * DAY;
  const { t: t2 } = await tableWith([1], () => far + 2 * DAY);
  const c2 = coordinator({ rows: [pname(1)] });
  const r2 = await xp.extendPass({ macRequest: c2.macRequest, fetch: bucket().fetch }, t2, [pname(1)], Object.assign({}, ctx, { floorMs: far, force: true }));
  assert.equal(c2.bodies.length, 1, 'the forced name was sent');
  assert.equal(r2.ok, false);
  assert.equal(r2.end, 'access', r2.because);
  assert.match(r2.because, /before this run's manifest lock/);
  assert.equal(t2.names.get(pname(1)).proved.lock, far + 2 * DAY, 'nothing journaled');
});
