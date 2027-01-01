'use strict';
/* kosmos#10544 poolup: the fake relay and S3 bucket the pool tests share (moved from engine/backuppoolwalk-10544.test.js
 * in slice c2c, plan poolmode-10544 "Checks to write"). A local HTTP server stands in for the bucket: a write-once PUT,
 * ETag = hex MD5, a HEAD with ETag and Content-Length, and a PutObjectRetention (?retention=). coordinator() is a stub
 * macRequest answering the grant, pool-head and /extend routes in kosmos-relay's shapes. Nothing leaves the machine.
 *
 * coordinator(b, opts) options (every one optional):
 *   owner, epoch        the key owner '<org>/<account>' and key epoch the answers use (default 'org1/acct1', 1)
 *   nullBytes           the c2a shape: an /extend answer's remaining has bytes null, and a grant carries a remaining
 *                       only when `remaining` or `remainingSeq` is given. Without it both carry DEFAULT_REMAINING.
 *   lock33              the c2a lock: signedAt + 33 days for grants and extensions. Without it, the relay's rule
 *                       (retain_until_at: the period's end, or the next one's within its last day, + 30 days + 15 min).
 *   grantLockMs(name)   the lock one grant signs for that name (a number of ms), in place of the rule above
 *   grantBucket         the bucket path segment every grant names, from the first one on (altBucket switches at the second)
 *   extendRemaining     an /extend answer's remaining, or 'none' to leave the field out
 *   extendRefuseSeq     a per-CALL list of /extend answers, one used per request (null answers normally)
 *   and c2a's: rows, forget, gone, refuse, after, altBucket, remaining, remainingSeq, grantPeriod, grantPeriodSeq, short,
 *   headBucket2, extendForget, extendLockDays, extendBucket2.
 */
const http = require('node:http');
const crypto = require('node:crypto');
const up = require('../engine/backupupload');

const DAY = 86400 * 1000, WEEK = 7 * DAY, MONDAY = Date.UTC(1970, 0, 5);
const DEFAULT_REMAINING = Object.freeze({ objects: 990, bytes: 2 ** 40 });
const md5b64 = (b) => crypto.createHash('md5').update(b).digest('base64');
const md5hex = (b) => crypto.createHash('md5').update(b).digest('hex');
const iso = (ms) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');
const amzDate = (ms) => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
const SIGNED = 'content-length;content-md5;host;if-none-match;x-amz-object-lock-mode;x-amz-object-lock-retain-until-date';
/* The coordinator's period label for a time (backup.rs period_of): the ISO week of its Monday 00:00 UTC start. */
const periodOf = (ms) => {
  const start = MONDAY + Math.floor((ms - MONDAY) / WEEK) * WEEK;
  const thu = new Date(start + 3 * DAY), year = thu.getUTCFullYear();
  return `${year}-W${String(1 + Math.floor((thu - Date.UTC(year, 0, 1)) / WEEK)).padStart(2, '0')}`;
};
/* kosmos-relay backup.rs retain_until_at(now): retain_until_for(period end) = end + 30 days + 15 minutes, with the NEXT
   period's end when now is inside the period's last LATE_GRANT_SECS (24 hours). Whole seconds, as iso() writes them. */
function relayLockMs(now) {
  let end = MONDAY + (Math.floor((now - MONDAY) / WEEK) + 1) * WEEK;
  if (end - now < DAY) end += WEEK;
  return end + 30 * DAY + 15 * 60 * 1000;
}

/* The bucket. `stored` key -> bytes; `script` key -> [[status, headers, body]] answered first, one per request;
   `locks` key -> the x-amz-object-lock-retain-until-date header each stored PUT was sent. */
async function bucket() {
  const stored = new Map(), script = new Map(), seen = [], retained = new Map(), locks = new Map();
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
      stored.set(key, body); locks.set(key, req.headers['x-amz-object-lock-retain-until-date']);
      res.writeHead(200, { etag: `"${md5hex(body)}"` }); res.end();
    });
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  return { stored, script, seen, retained, locks, base, close: () => new Promise((r) => { srv.closeAllConnections && srv.closeAllConnections(); srv.close(r); }) };
}
const link = (b, key, signedAt, expires, signed, extra = '') => `${b.base}/bucket/${key.split('/').map(encodeURIComponent).join('/')}?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential=AKIDTEST%2F20261231%2Fus-east-1%2Fs3%2Faws4_request&X-Amz-Date=${amzDate(signedAt)}&X-Amz-Expires=${expires}&X-Amz-SignedHeaders=${signed}${extra}&X-Amz-Signature=abc`;

/* The coordinator: a pool row for every name it granted or was told of (`rows`). `calls` logs [route, body] per request. */
function coordinator(b, opts) {
  const o = opts || {};
  const owner = o.owner || 'org1/acct1', epoch = o.epoch === undefined ? 1 : o.epoch;
  const keyOf = (name) => `${owner}/${epoch}/pool/${name}`;
  const rows = new Set(o.rows || []);
  const forget = new Set(o.forget || []);   // names the pool-head route answers unknown although a row exists
  const gone = o.gone || new Set();          // names whose row the relay purged: unknown to every route until granted again
  const calls = [];
  const lockAt = (signedAt) => (o.lock33 ? signedAt + 33 * DAY : relayLockMs(Date.now()));
  const macRequest = async (method, route, body) => {
    calls.push([route, body]);
    if (o.refuse && o.refuse[route]) return o.refuse[route];
    if (route === up.EXTEND_ROUTE && o.extendRefuseSeq && o.extendRefuseSeq.length) {
      const next = o.extendRefuseSeq.shift();
      if (next) return next;
    }
    if (o.after) o.after(route);
    const now = Date.now();
    if (route === up.GRANT_ROUTE) {
      o.grants = (o.grants || 0) + 1;
      const seg = o.altBucket && o.grants > 1 ? '/bucket2/' : o.grantBucket ? `/${o.grantBucket}/` : '/bucket/';
      const expMs = now + 15 * 60 * 1000;
      const signedAt = Math.floor(expMs / 1000) * 1000 - 15 * 60 * 1000;
      const retain = iso(lockAt(signedAt));
      const pool_uploads = body.pool.map((p) => {
        rows.add(p.name); gone.delete(p.name);
        const key = keyOf(p.name);
        const mine = typeof o.grantLockMs === 'function' && Number.isFinite(o.grantLockMs(p.name)) ? iso(o.grantLockMs(p.name)) : retain;
        return { key, url: link(b, key, signedAt, 900, SIGNED).replace('/bucket/', seg), headers: { 'content-md5': p.md5, 'if-none-match': '*', 'x-amz-object-lock-mode': 'COMPLIANCE', 'x-amz-object-lock-retain-until-date': mine } };
      });
      const data = { epoch, period: (o.grantPeriodSeq && o.grantPeriodSeq.shift()) || o.grantPeriod || periodOf(now), retain_until: retain, expires_at: iso(expMs), uploads: [], pool_uploads };
      if (o.remainingSeq && o.remainingSeq.length) data.remaining = o.remainingSeq.shift();
      else if (o.remaining) data.remaining = o.remaining;
      else if (!o.nullBytes) data.remaining = Object.assign({}, DEFAULT_REMAINING);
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
      return { ok: true, data: { epoch, expires_at: iso(expMs), heads, unknown } };
    }
    if (route === up.EXTEND_ROUTE) {
      const expMs = now + 15 * 60 * 1000;
      const signedAt = Math.floor(expMs / 1000) * 1000 - 15 * 60 * 1000;
      const retain = iso(o.extendLockDays ? signedAt + o.extendLockDays * DAY : lockAt(signedAt));
      const xml = up.retentionXml(retain);
      const extensions = [], unknown = [];
      for (const n of body.names) {
        if (!rows.has(n) || gone.has(n) || (o.extendForget && o.extendForget.includes(n))) { unknown.push(n); continue; }
        const xurl = link(b, keyOf(n), signedAt, 900, 'content-length%3Bcontent-md5%3Bhost', '&retention=');
        extensions.push({ key: keyOf(n), url: o.extendBucket2 ? xurl.replace('/bucket/', '/bucket2/') : xurl, headers: { 'content-md5': md5b64(Buffer.from(xml)) }, body: xml });
      }
      const data = { epoch, period: periodOf(now), retain_until: retain, expires_at: iso(expMs), extensions, unknown, allowance: { objects: 1000, bytes: null }, pool_lists_remaining: 39, manifests_remaining: 20 };
      if (o.extendRemaining !== 'none') data.remaining = o.extendRemaining || (o.nullBytes ? { objects: 990, bytes: null } : Object.assign({}, DEFAULT_REMAINING));
      return { ok: true, data };
    }
    throw new Error(`unexpected route ${route}`);
  };
  return { macRequest, calls, rows, keyOf, routes: () => calls.map(([r]) => r) };
}

module.exports = { bucket, coordinator, link, periodOf, relayLockMs, iso, md5hex, md5b64, SIGNED, DEFAULT_REMAINING };
