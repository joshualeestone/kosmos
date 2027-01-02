'use strict';
/* #5535 E0.6, the Mac half of the upload: sealed chunk objects (engine/backupformat.js sealNamedChunk) go to the
 * org's bucket through grants the coordinator signs. Coordinator slice 2's shape (kosmos-relay putgrant-5535,
 * coordinator/src/backup.rs GrantReq / GrantResp / PutUpload):
 *
 *   POST /v1/org/backup/grant  { chunks: [{ size, md5 }], nonce }   (signed by this Mac: remote.macRequest)
 *   -> { epoch, period, retain_until, expires_at, uploads: [{ key, url, headers }] }, one upload per chunk, in order.
 *      expires_at and retain_until are ISO-8601 UTC strings ("2026-10-08T18:15:00Z").
 *
 * Each upload is a presigned PUT. Its query signature covers content-length, the digest header (content-md5 for a
 * chunk, x-amz-checksum-sha256 for a manifest), host, if-none-match and the two lock headers (six, all required
 * here); `headers` lists exactly what to send (Content-Length and Host are the HTTP client's, so they are NOT in it).
 * Measured on #5535: a matching body 200, a different body 400 BadDigest, a dropped signed header 403, a
 * second PUT 412. Keys are random per upload (two new ids), and each url's path ends with its key.
 *
 * What this module owns, and what it does not:
 *  - Before a single byte leaves, every grant must bind OUR bytes: the digest in its headers (MD5 for a chunk, SHA-256
 *    for a manifest) is the one we asked for, a Content-Length (if listed) is the object's length, X-Amz-SignedHeaders covers those six headers, If-None-Match is
 *    `*`, the url carries exactly SigV4's six query parameters and a signed time that agrees with expires_at, its host
 *    is an AWS S3 endpoint (path-style or virtual-hosted, never a website endpoint), the url is https and carries the
 *    upload's own key, and no url or key repeats. A coordinator bug cannot make the Mac write something other than what it sealed.
 *  - 412 counts as stored only after an earlier attempt on that key that MAY HAVE WRITTEN it (a lost answer, a failure
 *    after S3 received the request); not after pre-connect failures or S3's "nothing committed" answers. The key
 *    is random and only this grant's url, whose signature fixes our MD5, can write it, so whatever holds it is our
 *    bytes. (The uploader holds no read grant, so it cannot check the object's ETag as the coordinator's doc
 *    suggests; the url-to-key binding above is what makes the 412 rule sound instead.) A 412 on the FIRST attempt
 *    means the key was not ours to write: refused.
 *  - Bucket or network trouble (a lost answer, 5xx or SlowDown, 409 a write still in flight) is retried on the SAME
 *    url until the grant expires, never with a new grant (Ice Cream Kitty, from S3's docs): a landed write shows up
 *    as that 412 rather than as a second copy, and a chunk that met only such trouble until expiry ends the run
 *    retryLater, naming those chunks and keys as `unsure` (a later run writes them again, so a landed one is a locked
 *    orphan until its lock ends). Only a chunk the grant ran out on cleanly (a big batch, or a 403 that says expired)
 *    gets a new grant under a new key; MAX_REGRANTS + 1 grants in a row that store nothing end the run retryLater.
 *  - Every grant must also set the lock the plan says (COMPLIANCE, 29 to 39 days from the grant's own start), may ask
 *    for no header outside the four it is allowed (plus Content-Length), and none twice or with an unprintable
 *    value: on a bucket nobody can delete from, a wrong lock or a malformed request is not recoverable.
 *  - It never retries a grant request as-is: each request carries a fresh nonce, and each new grant spends the
 *    member's allowance again (Kitty's uploader contract, point 2), so re-granting is bounded (MAX_REGRANTS) and
 *    nothing that a new grant cannot fix (a refused PUT, a clock far ahead of the coordinator's) asks for one.
 *  - It does not decide WHAT to upload (the walker's job, after backupscan) or what a manifest says. uploadManifest
 *    uploads one sealed manifest the same way, through POST /v1/org/backup/manifest { sha256, size, nonce }, whose
 *    one upload binds x-amz-checksum-sha256 (base64 of the SHA-256) in place of content-md5; the coordinator records
 *    that hash so restore can refuse any other manifest. A manifest must go to the chunks' bucket and must never stay
 *    locked past the earliest chunk it names (the coordinator cannot check that: its request names no chunks), and must
 *    not land on a key it may not write, so the caller passes the bucket and every chunk's key and lock end, and the
 *    uploader refuses a grant that breaks any of them.
 *  - MD5 is used only because S3 checks it as an integrity header. Chunk names and restore verification stay
 *    backupformat.js's HMAC and AEAD.
 *
 * A refusal's status and code come from the tunnel's structured refusal when it prints one, else from its typed
 * text, "... (HTTP <status> on <path>, code <code>)" (refusalOfAnswer, refusalOf). Retry-After does not survive that
 * text, so a quota refusal ends the run with retryLater and the caller waits on its own clock.
 */
const crypto = require('crypto');

const GRANT_ROUTE = '/v1/org/backup/grant';
const MANIFEST_ROUTE = '/v1/org/backup/manifest';
/* kosmos#8710: a hand-over pack goes through its own two routes (kosmos-relay coordinator/src/handover.rs), under
   opts.handover = { id, prefix }: id the hand-over's, prefix `handover/<org>/<id>/` as the `mine` answer gives it. Every
   key must be that prefix plus one plain segment, there is no key epoch, and every grant must be UNLOCKED: a lock
   header in a hand-over grant is refused, as a missing one is in a backup's. Nothing else differs. */
const HANDOVER_GRANT_ROUTE = '/v1/mac/org/handover/grant';
const HANDOVER_MANIFEST_ROUTE = '/v1/mac/org/handover/manifest';
const POOL_HEAD_ROUTE = '/v1/org/backup/pool-head';   // kosmos-relay#1177
const MANIFEST_POOL_ROUTE = '/v1/org/backup/manifest-pool';   // kosmos#10544 step 5 (kosmos-relay PATH_MANIFEST_POOL)
const EXTEND_ROUTE = '/v1/org/backup/extend';        // kosmos#10544 step 4 (kosmos-relay PATH_EXTEND)
const POOL_NAME = /^[0-9a-f]{64}$/;                  // the coordinator's pool_name_ok (crate backuppool POOL_NAME_LEN)
const POOL_HEAD_WINDOW_MS = 5 * 60 * 1000;           // a pool-head link's lifetime (kosmos-relay#1177)
const PLAIN_SEGMENT = /^[A-Za-z0-9._:-]+$/;
const plainSegment = (x) => typeof x === 'string' && PLAIN_SEGMENT.test(x) && x !== '.' && x !== '..';
/* opts.handover checked: undefined when absent (a backup), null when present but unusable, else { id, prefix }. */
function handoverOf(o) {
  if (o.handover === undefined) return undefined;
  const h = o.handover;
  if (!h || typeof h !== 'object' || !plainSegment(h.id) || typeof h.prefix !== 'string') return null;
  const parts = h.prefix.split('/');
  if (parts.length !== 4 || parts[0] !== 'handover' || !plainSegment(parts[1]) || parts[2] !== h.id || parts[3] !== '') return null;
  return { id: h.id, prefix: h.prefix };
}
/* Why a key is not one of this hand-over's objects, or null. */
function handoverKeyProblem(key, ho) {
  return typeof key === 'string' && key.startsWith(ho.prefix) && plainSegment(key.slice(ho.prefix.length))
    ? null : `the key ${JSON.stringify(key)} is not under this hand-over (${ho.prefix})`;
}
// kosmos#7118: a manifest context id, the format's own rule (the coordinator checks the same one).
const { CTX_ID_RE: SNAPSHOT_ID_RE } = require('./backupformat');
const MAX_MANIFEST = 192 * 1024 * 1024;   // the coordinator's manifest ceiling, from kosmos-relay's raise of it (its floor is MIN_OBJECT, as a chunk's)
const MAX_PER_GRANT = 500;              // the coordinator's limit per grant request
const MIN_OBJECT = 4148;                // a sealed chunk's framing floor (backupformat's 4 KiB Padme floor plus framing)
const MAX_OBJECT = 5 * 1024 * 1024;     // the coordinator's per-object ceiling
const MAX_REGRANTS = 3;                 // grants in a row that store nothing before the run gives up
const INITIAL_BATCH = 8;                // the first grant's size; later ones follow the rate achieved (uploadInner)
const BACKOFF_MAX_MS = 30 * 1000;      // a retry of the same url waits at most this long (it retries until expiry)
const DEFAULT_CONCURRENCY = 4;
const MAX_CONCURRENCY = 32;
// A PUT may take 60 s plus the time to send its bytes at 16 KB/s shared by the workers sending at once (5 MiB with
// four workers: about 22 minutes). Not capped at the grant: S3 checks expiry when a request arrives.
// (The worker multiplier is capped at the default concurrency, so a caller choosing many workers cannot stretch one
// black-holed PUT's hold on its worker to hours.)
const putTimeoutFor = (size, workers) => 60 * 1000 + Math.ceil((size * Math.min(DEFAULT_CONCURRENCY, Math.max(1, workers || 1))) / 16);
// The six headers every upload's signature covers; `bind` is the digest header (content-md5 for a chunk,
// x-amz-checksum-sha256 for a manifest).
// kosmos#8710: a hand-over pack's grants are UNLOCKED (the pack is transient), so they sign only the first four.
const LOCK_HEADERS = ['x-amz-object-lock-mode', 'x-amz-object-lock-retain-until-date'];
const signedNeeded = (bind, locked = true) => ['content-length', bind, 'host', 'if-none-match', ...(locked ? LOCK_HEADERS : [])];
// The only headers a grant may ask the Mac to send (the coordinator lists four; Content-Length is tolerated if listed).
const headerAllowed = (bind, locked = true) => new Set([bind, 'if-none-match', ...(locked ? LOCK_HEADERS : []), 'content-length']);
const GRANT_WINDOW_MS = 15 * 60 * 1000;                 // the coordinator's grant lifetime (GRANT_SECS)
// An AWS S3 endpoint: path-style s3.<region> or s3-<region>, or virtual-hosted <bucket>.s3.<region>.
const S3_HOST = /^([a-z0-9][a-z0-9.-]{1,61}[a-z0-9]\.)?s3([.-][a-z0-9-]+)?\.amazonaws\.com$/;
// The only query parameters a grant's url may carry: SigV4's own. S3 honours x-amz-* request parameters in the query
// too (a legal hold, a retention, tagging, a multipart uploadId), which would act on the locked bucket unseen by the
// header checks, so any other parameter refuses the grant.
const QUERY_ALLOWED = ['X-Amz-Algorithm', 'X-Amz-Credential', 'X-Amz-Date', 'X-Amz-Expires', 'X-Amz-SignedHeaders', 'X-Amz-Signature'];
// The lock a grant may set, measured from the url's SIGNED time (X-Amz-Date), never the Mac's clock: the coordinator
// locks to the end of the week plus 30 days plus the window, or the next week's end in a week's last day, so about
// 31 days 15 minutes to 38 days 15 minutes. Outside [29, 39] days is a coordinator bug that would lock for the wrong time.
const LOCK_MIN_MS = 29 * 86400 * 1000, LOCK_MAX_MS = 39 * 86400 * 1000;
const MAX_KEY_LEN = 1024;                // S3's own limit on a key, in bytes of UTF-8 (counted as S3 counts it, review b1 r8)
const MIN_LINK_S = 60;                   // a presigned link lasting under this is refused (checkLink says why)
const SIGNED_SLACK_MS = 60 * 1000;       // how far a link's signed end may sit from its answer's expires_at
const HEAD_TIMEOUT_MS = 30 * 1000;       // one pool HEAD's timeout (headPool), and one retention PUT's (putRetention)
// Mirrors the coordinator's retain_until_for (coordinator/src/backup.rs): period_end + RETAIN_AFTER_PERIOD_SECS (30 d)
// + GRANT_SECS (15 min). If either changes there, change MANIFEST_LOCK_FLOOR_MS and GRANT_WINDOW_MS here, or a correct
// manifest is refused before its grant (fail-closed; the exact check after the grant stays the real guard).
// The coordinator locks every object to its period's end plus 30 days plus the grant window, and a period ends no
// earlier than now: so a manifest granted now locks for at least this long plus GRANT_WINDOW_MS, and chunks whose
// lock ends sooner are ones it would outlast (checked before a grant is asked for, so no allowance is spent on a
// manifest that must be refused).
const MANIFEST_LOCK_FLOOR_MS = 30 * 86400 * 1000;
// fetch refusing the request itself, before or without the network: no retry fixes these. Any other failure (a
// network code, known or not: ENETDOWN, EADDRNOTAVAIL under the macOS TIME_WAIT leak, a TLS error) is worth another try.
// Failures before any byte of the body could have left (no DNS answer, nothing listening, TLS refused): retried, but
// such an attempt cannot have written anything, so it never makes a chunk "unsure".
// (Not ENETDOWN, ENETUNREACH or EHOSTUNREACH: those can also end an established socket after the body was sent.)
const PRECONNECT_CODES = new Set(['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'UND_ERR_CONNECT_TIMEOUT', 'CERT_HAS_EXPIRED', 'DEPTH_ZERO_SELF_SIGNED_CERT', 'SELF_SIGNED_CERT_IN_CHAIN',
  'UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'ERR_TLS_CERT_ALTNAME_INVALID']);
const LOCAL_CODES = new Set(['UND_ERR_REQ_CONTENT_LENGTH_MISMATCH', 'UND_ERR_INVALID_ARG', 'UND_ERR_NOT_SUPPORTED',
  'ERR_INVALID_URL', 'ERR_INVALID_ARG_TYPE', 'ERR_INVALID_ARG_VALUE', 'ERR_INVALID_HTTP_TOKEN', 'ERR_INVALID_CHAR']);

// The test seam for plain-http upload urls (and a host that is not AWS S3, the local test bucket): a test calls
// allowHttpForTests(true). Not an argument or an environment variable, which a production caller or a child process
// could pass on by mistake. The one other way is localUploadOk below (kosmos#8529).
let httpForTests = false;
function allowHttpForTests(on) { httpForTests = !!on && !!process.env.NODE_TEST_CONTEXT; }   // and only under node --test

/* kosmos#8529: the one other way to allow a local bucket, for a throwaway coordinator on THIS Mac. The board's own
   coordinator address decides (remote.js COORDINATOR: AGENT_WORKFORCE_TUNNEL_COORDINATOR, else the production
   default, as its production checks read it). Both must hold:
   the coordinator is on this machine (a loopback address, or a *.localhost name, which RFC 6761 keeps on this
   machine: tools/fed-own-e2e.js reaches its local coordinator as login.<name>.localhost, since a board refuses an
   IP-addressed one for joins), so never production and never a coordinator elsewhere; and the one url being checked
   is a loopback address. A Mac set up against login.kosmosplus.com refuses it always. The address is all this reads:
   a developer who forwards localhost to a coordinator elsewhere (an ssh tunnel) turns it on for that coordinator's
   grants, which can then name any loopback port for a PUT of sealed bytes with the allowlisted headers only. The same
   holds for a *.localhost name on a resolver that sends such names elsewhere (RFC 6761 says it must not). */
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost']);   // not [::1]: the manifest's bucket path holds no brackets
function loopbackUrl(v) {
  try {
    const u = new URL(v);
    return (u.protocol === 'http:' || u.protocol === 'https:') && !u.username && !u.password && LOOPBACK_HOSTS.has(u.hostname);
  } catch { return false; }
}
function localCoordinator() {
  try {
    const r = require('./remote');   // its default, login.kosmosplus.com, is neither of the two below
    const c = r.COORDINATOR();
    if (loopbackUrl(c)) return true;
    const u = new URL(c);
    return (u.protocol === 'http:' || u.protocol === 'https:') && !u.username && !u.password && u.hostname.endsWith('.localhost');
  } catch { return false; }
}
/* For one upload ({ url }) or a bucket path (host/ or host/bucket/). */
function localUploadOk(u) { return localCoordinator() && !!u && typeof u.url === 'string' && loopbackUrl(u.url); }
function localBucketOk(bucket) { return localCoordinator() && typeof bucket === 'string' && loopbackUrl('http://' + bucket.split('/')[0] + '/'); }

// A nonce that makes every request body unique (the coordinator refuses a replayed one).
const freshNonce = () => crypto.randomBytes(16).toString('hex');
const md5b64 = (buf) => crypto.createHash('md5').update(buf).digest('base64');
const sha256b64 = (buf) => crypto.createHash('sha256').update(buf).digest('base64');

/* The request body for one batch: sizes and MD5s in order, plus a nonce that makes every body unique. */
function grantBody(objects) {
  return { chunks: objects.map((o) => ({ size: o.object.length, md5: md5b64(o.object) })), nonce: freshNonce() };
}

/* The status and refusal code from a refusal the tunnel passed back as text, or nulls when the text carries none. */
function refusalOf(because) {
  const m = /\(HTTP (\d{3}) on [^,)]+(?:, code ([a-z0-9_]+))?\)/.exec(String(because || ''));
  return m ? { status: Number(m[1]), code: m[2] || null } : { status: null, code: null };
}

/* kosmos#8738: the status and refusal code of a failed macRequest answer. Each field from the tunnel's structured
   refusal (remote.macRequest's `refusal`) when it has one, else from the sentence: an older tunnel prints no structured
   refusal, and the tunnel leaves out a code that fails its own rule. So the pair can come from both: a structured
   status beside the sentence's code (one answer prints both). */
function refusalOfAnswer(r) {
  const said = refusalOf(r && r.because);
  const ref = r && r.refusal && typeof r.refusal === 'object' ? r.refusal : {};
  return {
    status: Number.isInteger(ref.status) ? ref.status : said.status,
    code: typeof ref.code === 'string' && ref.code ? ref.code : said.code,
  };
}

/* A header map's value for a name, case-insensitively, or undefined. */
function headerOf(headers, name) {
  const want = name.toLowerCase();
  for (const k of Object.keys(headers)) if (k.toLowerCase() === want) return headers[k];
  return undefined;
}

/* expires_at as epoch milliseconds: an ISO-8601 string (the coordinator's form) or a number of seconds or
   milliseconds; NaN when it is neither. */
function expiryMs(v) {
  // An explicit zone is required: without one Date.parse reads the time as LOCAL, hours off on a Mac.
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T[\d:.]+(Z|[+-]\d{2}:\d{2})$/.test(v)) return Date.parse(v);
  if (typeof v === 'number' && Number.isFinite(v) && v > 0) return v < 1e12 ? v * 1000 : v;
  return NaN;
}

/* What binds an upload's bytes: the digest header a grant must sign and list (Content-MD5 for a chunk,
   x-amz-checksum-sha256 for a manifest, coordinator/src/backup.rs Integrity), its value for OUR bytes, and what to
   call it in a refusal. */
const chunkBind = (bytes) => ({ header: 'content-md5', value: md5b64(bytes), noun: 'chunk', digest: 'MD5' });
const manifestBind = (bytes) => ({ header: 'x-amz-checksum-sha256', value: sha256b64(bytes), noun: 'manifest', digest: 'SHA-256' });

/* The url rules every presigned link shares (an upload's in checkOne, a pool-head link's in checkHead): https (http
   only for a local coordinator), an S3 host on the default port, the key at the end of the path under one bucket
   segment or a virtual-hosted bucket, the query exactly the SigV4 set (each once), and a signed lifetime of at most
   `maxMs` and at least MIN_LINK_S that ends at `expiresAtMs`. `longWhat` and `whose` name the limit and the answer in
   a refusal. Returns { ok: true, url, pre, signedAtMs, xe } or { ok: false, because }. */
function checkLink(key, rawUrl, label, expiresAtMs, allowHttp, maxMs, longWhat, whose, emptyQuery = []) {
  // One key rule for every link (review b1 r9): text, not empty, and within S3's limit in UTF-8 bytes.
  if (typeof key !== 'string' || !key || Buffer.byteLength(key) > MAX_KEY_LEN) return { ok: false, because: `${label} has no usable key` };
  // Every caller reads expires_at first; this keeps a NaN from passing the signed-time check below (review b1 r6).
  if (!Number.isFinite(expiresAtMs)) return { ok: false, because: `${label} has no readable expires_at to check against` };
  let url;
  try { url = new URL(String(rawUrl)); } catch { return { ok: false, because: `${label} has no usable url` }; }
  if (!(url.protocol === 'https:' || (allowHttp && url.protocol === 'http:'))) return { ok: false, because: `${label} is not https` };
  // The bucket is AWS S3: the Mac sends its bytes only to an S3 endpoint on the default port, whatever host a grant
  // names (a coordinator bug cannot point it at a LAN address or another service; a coordinator on this Mac can name a
  // loopback port, kosmos#8529 localUploadOk). Path-style s3.<region> or
  // s3-<region>, or virtual-hosted <bucket>.s3.<region>. This pins the SERVICE, not the bucket: the Mac holds no
  // bucket name of its own, so a grant naming another bucket on S3 passes; the payload is sealed either way.
  if (!allowHttp && (url.port || !S3_HOST.test(url.hostname) || /s3-(website|control)/.test(url.hostname))) return { ok: false, because: `${label}'s host is not an AWS S3 endpoint (${url.host})` };
  let path;
  try { path = decodeURIComponent(url.pathname); } catch { return { ok: false, because: `${label} has an undecodable url path` }; }
  if (!path.endsWith('/' + key)) return { ok: false, because: `${label}'s url does not carry its key` };
  // The path is the key itself (a virtual-hosted bucket) or one bucket segment and the key (path-style), nothing
  // else, so the key the map records is the object S3 stores.
  const pre = path.slice(0, path.length - key.length);
  // A virtual-hosted S3 host (<bucket>.s3.<region>.amazonaws.com) names the bucket already: the path is the key.
  const virtualHosted = /\.s3[.-]([a-z0-9-]+\.)?amazonaws\.com$/.test(url.hostname);
  if (virtualHosted && pre !== '/') return { ok: false, because: `${label}'s url path is not its key (a virtual-hosted bucket)` };
  // A path-style S3 host takes the FIRST segment as the bucket, so there the key must follow exactly one segment.
  if (!virtualHosted && !allowHttp && !/^\/[^/]+\/$/.test(pre)) return { ok: false, because: `${label}'s url path is not one bucket segment and its key (a path-style host)` };
  // A local coordinator's bucket may also be the host alone (review b1 r3); this is reached only by its urls.
  if (!(pre === '/' || /^\/[^/]+\/$/.test(pre))) return { ok: false, because: `${label}'s url path is not its key under one bucket segment` };
  const qnames = [...url.searchParams.keys()];
  // `emptyQuery` (a retention link's `retention`, kosmos#10544 b2): names that must also be there, each with no value.
  for (const q of qnames) if (!QUERY_ALLOWED.includes(q) && !emptyQuery.includes(q)) return { ok: false, because: `${label}'s url carries a parameter it may not (${q})` };
  for (const q of emptyQuery) if (url.searchParams.get(q) !== '') return { ok: false, because: `${label}'s url has no empty ${q} parameter` };
  if (new Set(qnames).size !== qnames.length) return { ok: false, because: `${label}'s url repeats a parameter` };
  for (const q of QUERY_ALLOWED) if (!url.searchParams.get(q)) return { ok: false, because: `${label}'s url has no ${q}` };
  // The signing time is the one the url's signature covers; expires_at must agree with it, and a lock is measured
  // from it, so a field outside the signature cannot move either.
  const dm = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(url.searchParams.get('X-Amz-Date'));
  if (!dm) return { ok: false, because: `${label}'s url has no readable X-Amz-Date` };
  const signedAtMs = Date.UTC(+dm[1], +dm[2] - 1, +dm[3], +dm[4], +dm[5], +dm[6]);
  const xe = Number(url.searchParams.get('X-Amz-Expires'));
  if (!Number.isInteger(xe) || xe <= 0 || xe * 1000 > maxMs) return { ok: false, because: `${label}'s url lasts longer than ${longWhat}` };
  // Not uselessly short either. An upload: the deadline's 10 s margin leaves no time to send anything, and each such
  // grant spends allowance for nothing. A pool-head link: it is inside the walk's refetch margin from the start, so the
  // walk would ask the route again before every use (plan section 3).
  if (xe < MIN_LINK_S) return { ok: false, because: `${label}'s url lasts under a minute` };
  if (Math.abs(signedAtMs + xe * 1000 - expiresAtMs) > SIGNED_SLACK_MS) return { ok: false, because: `${label}'s signed time does not match ${whose} expires_at` };
  return { ok: true, url, pre, signedAtMs, xe };
}

/* Check ONE presigned upload against the bytes it must write. `label` names it in a refusal ("upload 3", "the
   manifest upload"). Returns { ok: true, upload: { key, url, headers }, prefix, expiresS } or { ok: false, because }.
   What spans uploads (a repeated key or url, one bucket per grant and per run) is the caller's. */
function checkOne(u, label, bytes, bind, expiresAtMs, allowHttp, locked = true) {
  if (!u || typeof u !== 'object') return { ok: false, because: `${label} is not an object` };
  const l = checkLink(u.key, u.url, label, expiresAtMs, allowHttp, GRANT_WINDOW_MS, 'a grant', "the grant's");
  if (!l.ok) return l;
  const { url, pre, signedAtMs, xe } = l;
  const signed = String(url.searchParams.get('X-Amz-SignedHeaders') || '').toLowerCase().split(';');
  const needed = signedNeeded(bind.header, locked);
  for (const h of needed) if (!signed.includes(h)) return { ok: false, because: `${label} does not sign ${h}` };
  if (signed.length !== needed.length) return { ok: false, because: `${label} signs headers outside the ${locked ? 'six' : 'four'} it may` };
  if (!u.headers || typeof u.headers !== 'object' || Array.isArray(u.headers)) return { ok: false, because: `${label} has no headers` };
  const allowed = headerAllowed(bind.header, locked);
  const headers = {};
  const names = new Set();
  for (const [k, v] of Object.entries(u.headers)) {
    const lk = k.toLowerCase();
    if (!allowed.has(lk)) return { ok: false, because: `${label} asks to send a header it may not (${k})` };
    if (names.has(lk)) return { ok: false, because: `${label} lists ${lk} twice` };
    names.add(lk);
    if (typeof v !== 'string' && typeof v !== 'number') return { ok: false, because: `${label} has a header that is not text` };
    if (!/^[\x20-\x7e]*$/.test(String(v))) return { ok: false, because: `${label} has a header value that is not printable ASCII` };
    headers[k] = String(v);
  }
  // The grant must bind OUR bytes: the digest it signed is the one we asked for, and it is write-once. Content-Length
  // is signed (checked above) and set by fetch from the body; if the grant lists it anyway, it must be ours.
  if (headerOf(headers, bind.header) !== bind.value) return { ok: false, because: `${label} does not bind this ${bind.noun}'s ${bind.digest}` };
  const cl = headerOf(headers, 'content-length');
  if (cl !== undefined && cl !== String(bytes.length)) return { ok: false, because: `${label} does not bind this ${bind.noun}'s length` };
  if (headerOf(headers, 'if-none-match') !== '*') return { ok: false, because: `${label} is not write-once` };
  // An unlocked (hand-over) grant: the header loop above already refused any lock header, so there is no lock end.
  if (!locked) return { ok: true, upload: { key: u.key, url: url.toString(), headers }, prefix: `${url.host}${pre}`, expiresS: xe, retainMs: null };
  // And the lock must be the one the plan says: COMPLIANCE, for 29 to 39 days from the grant's own start.
  if (headerOf(headers, 'x-amz-object-lock-mode') !== 'COMPLIANCE') return { ok: false, because: `${label} is not a COMPLIANCE lock` };
  // An ISO string only (a bare number would pass expiryMs but be sent as text S3 refuses).
  const retainRawKey = Object.keys(u.headers).find((k) => k.toLowerCase() === 'x-amz-object-lock-retain-until-date');
  const retainMs = retainRawKey && typeof u.headers[retainRawKey] === 'string' ? expiryMs(u.headers[retainRawKey]) : NaN;
  const lockFor = retainMs - signedAtMs;   // from the grant's own (signed) start
  if (!Number.isFinite(retainMs) || lockFor < LOCK_MIN_MS || lockFor > LOCK_MAX_MS) return { ok: false, because: `${label}'s lock is not 29 to 39 days` };
  return { ok: true, upload: { key: u.key, url: url.toString(), headers }, prefix: `${url.host}${pre}`, expiresS: xe, retainMs };
}

/* Check a grant answer against the batch it was asked for. Returns { ok: true, expiresAtMs, uploads } or
   { ok: false, because }. Every upload must bind exactly the bytes we asked to write. `seenKeys` (optional) holds
   every key granted earlier in this run: a grant repeating one is refused, since the 412-on-retry rule rests on keys
   being unique across the run, not only within one grant. */
function parseGrant(data, objects, seenKeys, runBucket, epoch, ho) {
  const allowHttp = httpForTests;
  if (!data || typeof data !== 'object') return { ok: false, because: 'the grant answer is not an object' };
  const expiresAtMs = expiryMs(data.expires_at);
  if (!Number.isFinite(expiresAtMs)) return { ok: false, because: 'the grant answer has no readable expires_at' };
  if (!Array.isArray(data.uploads) || data.uploads.length !== objects.length) return { ok: false, because: 'the grant answer does not have one upload per chunk' };
  const uploads = [];
  const keys = new Set(), urls = new Set();
  let bucketPrefix = null, minExpiresS = Infinity;
  for (let i = 0; i < objects.length; i++) {
    const o = objects[i].object, u = data.uploads[i];
    // A repeated key is named as that before anything else about the upload is read.
    const rawKey = u && typeof u === 'object' && typeof u.key === 'string' ? u.key : null;
    if (rawKey !== null && keys.has(rawKey)) return { ok: false, because: `upload ${i} repeats a key` };
    if (rawKey !== null && seenKeys && seenKeys.has(rawKey)) return { ok: false, because: `upload ${i} repeats a key an earlier grant in this run already gave` };
    const c = checkOne(u, `upload ${i}`, o, chunkBind(o), expiresAtMs, allowHttp || localUploadOk(u), !ho);
    if (!c.ok) return c;
    const { key, url } = c.upload;
    if (ho) { const kp = handoverKeyProblem(key, ho); if (kp) return { ok: false, because: `upload ${i}: ${kp}` }; }
    keys.add(key);
    if (urls.has(url)) return { ok: false, because: `upload ${i} repeats a url` };
    urls.add(url);
    // One bucket path per grant.
    if (i === 0) bucketPrefix = c.prefix; else if (c.prefix !== bucketPrefix) return { ok: false, because: `upload ${i}'s url is not under the grant's bucket path` };
    minExpiresS = Math.min(minExpiresS, c.expiresS);
    uploads.push(Object.assign(c.upload, { retainMs: c.retainMs }));
  }
  // One bucket for the whole run (runBucket: { prefix } set by the first grant), so a later grant cannot move this run's
  // locked objects to another bucket that the run's key map does not name.
  if (runBucket) {
    if (runBucket.prefix && runBucket.prefix !== bucketPrefix) return { ok: false, because: `the grant names another bucket (${bucketPrefix}) than this run's first (${runBucket.prefix})` };
  }
  const ep = epochProblem(data, uploads.map((u) => u.key), epoch, 'the grant');
  if (ep) return Object.assign({ ok: false, because: ep }, otherEpochOf(data, epoch));
  return { ok: true, expiresAtMs, lifetimeMs: minExpiresS * 1000, uploads, bucketPrefix };
}

/* One PUT. Never thrown; returns { kind, status, code }:
     stored   200: written now
     present  412 after an earlier attempt on this key that may have written it (see the header for why that is sound)
     expired  403 whose S3 body says the request expired: needs a new grant
     refused  412 on a first attempt, a redirect (never followed), any other 4xx or 403, or a LOCAL failure (fetch
              refusing the request itself: a bad header, a length mismatch, a bad url): nothing a retry or a new
              grant would change
     retry    5xx (SlowDown included), 429, 409 (a write to that key still in flight), a network failure or a
              timeout: another try on the SAME url while the grant lasts, never a new grant */
async function putOne(fetchFn, up, bytes, mayHaveLanded, timeoutMs, pool = false) {
  // (Never thrown: every failure is classified below.)
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), Math.max(1, timeoutMs || putTimeoutFor(bytes.length)));
  try {
    // redirect 'manual': a 3xx is returned, not followed, so the body never goes to an address the grant did not name.
    // (So S3's 301/307 for a wrong-region or brand-new bucket ends the run as refused: a coordinator config fault.)
    const r = await fetchFn(up.url, { method: 'PUT', headers: up.headers, body: bytes, redirect: 'manual', signal: ac.signal });
    // Only S3's <Code> and <Message> are read: at most the first 8 KB of a body from a host the grant named.
    let text = '';
    if (r.status !== 200) { try { text = await headOf(r, 8192); } catch { /* the code is optional */ } }
    else { try { await r.body?.cancel(); } catch { /* nothing to read */ } }
    const code = (/<Code>([A-Za-z]+)<\/Code>/.exec(text) || [])[1] || null;
    const s = r.status;
    // The ETag is read for a pool PUT: its circuit breaker compares it with the seal's MD5 (kosmos#10544 plan section 1).
    if (s === 200) return pool ? { kind: 'stored', status: s, code, etag: etagOf(r) } : { kind: 'stored', status: s, code };
    // kosmos#10544: a pool PUT's 412 is NEVER stored. The object at a pool key may be another run's, an earlier
    // period's, or planted; only a HEAD whose ETag and length match a seal this Mac made can prove it (plan section 3).
    if (s === 412 && pool) return { kind: 'exists', status: s, code };
    // Stored only if an EARLIER attempt on this key may have written it (its answer was lost, or S3 failed after
    // receiving it); after nothing but pre-connect failures or "nothing committed" answers, a 412 is not ours.
    if (s === 412) return { kind: mayHaveLanded ? 'present' : 'refused', status: s, code };
    // Only S3's presigned-url expiry ("Request has expired", AccessDenied), not a credential's (ExpiredToken).
    if (s === 403 && code === 'AccessDenied' && /Request has expired/.test(text)) return { kind: 'expired', status: s, code };
    // 400 RequestTimeout (the socket sat idle) and IncompleteBody (fewer bytes than signed arrived): nothing was
    // committed, and a slow link meets both, so the same url is tried again. 501 NotImplemented never changes.
    if (s === 400 && (code === 'RequestTimeout' || code === 'IncompleteBody')) return { kind: 'retry', status: s, code, nothingCommitted: true };
    if (s === 501) return { kind: 'refused', status: s, code };
    if (s === 429 || s === 409 || s >= 500) return { kind: 'retry', status: s, code };
    return { kind: 'refused', status: s, code };
  } catch (err) {
    // fetch refusing the request itself (a listed local code, or a TypeError with no cause: its own argument check)
    // is not retried; a timeout (our abort) or any network failure is.
    const c = err && ((err.cause && err.cause.code) || err.code);
    const local = LOCAL_CODES.has(c) || (err && err.name === 'TypeError' && !err.cause && !ac.signal.aborted);
    if (local) return { kind: 'refused', status: null, code: c || 'local' };
    const pre = !ac.signal.aborted && (PRECONNECT_CODES.has(c) || /^ERR_TLS_/.test(String(c || '')));
    return { kind: 'retry', status: null, code: ac.signal.aborted ? 'timeout' : (c || 'network'), preconnect: pre };
  } finally {
    clearTimeout(t);
  }
}

/* The first `max` bytes of a response body as text; the rest is not read (the stream is cancelled). */
async function headOf(r, max) {
  if (!r.body || typeof r.body.getReader !== 'function') return String((await r.text()) || '').slice(0, max);
  const reader = r.body.getReader();
  const parts = [];
  let n = 0;
  try {
    while (n < max) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(Buffer.from(value)); n += value.length;
    }
  } finally { try { await reader.cancel(); } catch { /* already closed */ } }
  return Buffer.concat(parts).subarray(0, max).toString('utf8');
}

/* A grant's expiry against this Mac's clock as it arrives: a problem sentence when one of the two clocks is wrong (over
   an hour past the expiry, or over an hour further ahead than a grant lasts), else null. */
function clockSkew(nowMs, expiresAtMs) {
  if (nowMs - expiresAtMs > 60 * 60 * 1000) return `this computer's clock reads over an hour past the grant's expiry (${new Date(expiresAtMs).toISOString()}) as it arrives: one of the two clocks is wrong (this grant's allowance is spent)`;
  if (expiresAtMs - nowMs > GRANT_WINDOW_MS + 60 * 60 * 1000) return `the grant expires ${new Date(expiresAtMs).toISOString()}, over an hour further ahead of this computer's clock than a grant lasts: one of the two clocks is wrong (this grant's allowance is spent)`;
  return null;
}

/* Upload sealed chunk objects ([{ name, object }]). deps: { macRequest, fetch?, now?, sleep? }. opts.epoch: the member
   key epoch the chunks were sealed under (a context id, '1'); a grant naming another epoch is refused (#5744).
   Resolves { ok: true, keys, lockedUntil, bucket }: keys a Map from each chunk's name to the key it is stored under,
   lockedUntil a Map from each name to its lock's end (ms), bucket the bucket path they are all under. Or
   { ok: false, because, code?, status?, retryLater?, grantSpent?, keys, lockedUntil, bucket } with the chunks stored so far,
   their lock ends and bucket (null if none was granted), so a later manifest can name them without uploading them
   again. grantSpent has uploadManifest's three states: true when any grant in this run answered (its allowance is
   spent); false when the run refused before asking for any; absent when a grant request failed or was refused (it
   may still have spent one). otherEpoch (an integer) when a grant's answer named another key epoch than opts.epoch:
   nothing was sent under it (see otherEpochOf). Never throws. */
async function uploadChunks(deps, objects, opts) {
  const keys = new Map();
  // Run-wide: chunks that met trouble and are not stored (their write may have landed), and every key granted.
  const run = { troubled: new Map(), seenKeys: new Set(), bucket: { prefix: null }, locked: new Map(), asked: false, granted: false };
  // Every result carries what was stored: each stored chunk's lock end, the bucket, and whether a grant was spent.
  const withStored = (r) => Object.assign(r, {
    lockedUntil: new Map([...keys.keys()].map((n) => [n, run.locked.get(n)])), bucket: run.bucket.prefix,
  }, r.ok ? {} : run.granted ? { grantSpent: true } : run.asked ? {} : { grantSpent: false });
  try {
    return withStored(await uploadInner(deps, objects, opts, keys, run));
  } catch (err) {
    const unsure = [...run.troubled.values()].map((x) => ({ name: x.c.name, key: x.key }));
    return withStored(Object.assign({ ok: false, because: `the uploader failed: ${(err && err.message) || err}`, keys }, unsure.length ? { unsure } : {}));
  }
}
async function uploadInner(deps, objects, opts, keys, run) {
  const o = opts || {};
  if (!deps || typeof deps.macRequest !== 'function') return { ok: false, because: 'no signed-request function', keys };
  const fetchFn = deps.fetch || globalThis.fetch;
  if (typeof fetchFn !== 'function') return { ok: false, because: 'no fetch here', keys };
  const now = deps.now || Date.now;
  const sleep = deps.sleep || ((ms) => new Promise((r) => setTimeout(r, ms)));
  const conc = Number.isInteger(o.concurrency) && o.concurrency > 0 ? Math.min(o.concurrency, MAX_CONCURRENCY) : DEFAULT_CONCURRENCY;
  // A test seam; a value that is not a positive number falls back to the size-based timeout.
  const timeoutFor = (size) => (Number.isFinite(o.putTimeoutMs) && o.putTimeoutMs > 0 ? o.putTimeoutMs : putTimeoutFor(size, conc));
  if (!Array.isArray(objects)) return { ok: false, because: 'no chunks', keys };
  const epoch = sealedEpoch(o);
  if (epoch === undefined) return { ok: false, because: `the key epoch given (${JSON.stringify(o.epoch)}) is not an epoch`, keys };
  const ho = handoverOf(o);
  if (ho === null) return { ok: false, because: 'the hand-over given is not { id, prefix } with prefix handover/<org>/<id>/', keys };
  if (ho && epoch !== null) return { ok: false, because: 'a hand-over pack has no key epoch', keys };
  for (const c of objects) {
    if (!c || typeof c.name !== 'string' || !Buffer.isBuffer(c.object)) return { ok: false, because: 'a chunk is not { name, object }', keys };
    if (c.object.length < MIN_OBJECT || c.object.length > MAX_OBJECT) return { ok: false, because: `a chunk is ${c.object.length} bytes, outside ${MIN_OBJECT} to ${MAX_OBJECT}`, keys };
  }
  // A name already stored (the same content twice in one run) is uploaded once.
  const todo = [];
  const byName = new Map();
  for (const c of objects) {
    const first = byName.get(c.name);
    if (first) { if (!first.object.equals(c.object)) return { ok: false, because: 'two chunks share a name but not their bytes', keys }; continue; }
    byName.set(c.name, c); todo.push(c);
  }

  // Grants are sized to what one window can carry: they start at INITIAL_BATCH, and each next grant is sized from the
  // rate the last one achieved (see below). So a slow uplink is charged for roughly what it sends.
  let queue = todo.slice();
  let batch = Math.min(INITIAL_BATCH, MAX_PER_GRANT);
  let fruitless = 0;
  while (queue.length) {
    const pending = queue.splice(0, batch);
    // The grant's clock starts when it is ASKED for (the coordinator signs between then and its answer), on this Mac's
    // clock, so the deadline below never runs past the real expiry because the answer was slow.
    const asked = now();
    run.asked = true;
    const g = await askGrant(deps.macRequest, pending, run.seenKeys, run.bucket, epoch, ho);
    if (g.ok || (g.out && g.out.grantSpent)) run.granted = true;
    if (!g.ok) return Object.assign({ ok: false, keys }, g.out);
    for (const u of g.uploads) run.seenKeys.add(u.key);
    if (!run.bucket.prefix) run.bucket.prefix = g.bucketPrefix;
    // A grant already over when it arrives is not a slow network but a clock ahead of the coordinator's: a new grant
    // would be "expired" too, and each spends allowance. Stop and say so.
    // Both directions get the same hour: within it, a Mac clock that is off still works, since the deadline below is
    // measured on this Mac's own clock and S3 never reads it.
    // And never far ahead of this Mac's clock (more than the window plus an hour): one of the two clocks is wrong.
    // (An hour of tolerance: a Mac a few minutes slow still backs up; S3 itself refuses a request whose signing time is
    // more than 15 minutes off its own clock.)
    { const skew = clockSkew(now(), g.expiresAtMs); if (skew) return { ok: false, because: skew, keys }; }   // grantSpent: added by uploadChunks (a grant answered)
    // This grant's deadline on THIS Mac's clock: when it was asked for plus the url's own lifetime, less a 10 s
    // margin. So a Mac clock that is minutes off does not end a grant early or late (the skew checks above catch a
    // clock that is far off). The PUTs are bounded by S3's own check on arrival either way.
    const deadline = asked + g.lifetimeMs - 10 * 1000;
    const left = [], stuck = [];   // stuck: [{ chunk, key }], a write that may have landed under key
    const unreached = [];           // chunks that met a pre-connect failure and no trouble until the deadline: nothing written
    const troubledNow = run.troubled; // name -> { c, key } for chunks that met trouble and are not (yet) stored
    // anyReached: some attempt on THIS grant, by any chunk, did not fail before connecting (S3 answered, or the request
    // may have left; a local refusal sets it too, but a refusal stops the run before it is read). Then the bucket is
    // reachable, and chunks that only failed to connect are granted again like any chunk left.
    let stop = null, stored = 0, anyReached = false;
    await eachLimited(g.uploads.map((up, i) => [up, pending[i]]), conc, async ([up, c]) => {
      let troubled = false, preOnly = false;
      for (let attempt = 0; ; attempt++) {
        if (stop) return;
        // Out of time on this grant. A chunk that met bucket or network trouble does NOT get a new grant (that spends
        // allowance and could write a second locked copy if an answer was lost): the run ends retryLater.
        const remaining = deadline - now();
        // (Out of time before any attempt still re-grants here, unlike uploadManifestInner: chunk grants are 200,000 a week.)
        if (remaining <= 0) { if (troubled) stuck.push({ c, key: up.key }); else if (preOnly) unreached.push(c); else left.push(c); return; }
        // NOT capped at the grant's remaining time: S3 checks a presigned url's expiry when the request ARRIVES, so a PUT
        // started in time may finish after it. Aborting it at the deadline would turn a landed write into an unknown.
        const r = await putOne(fetchFn, up, c.object, troubled, timeoutFor(c.object.length));
        if (!r.preconnect) anyReached = true;
        if (r.kind === 'stored' || r.kind === 'present') { keys.set(c.name, up.key); run.locked.set(c.name, up.retainMs); troubledNow.delete(c.name); stored++; return; }
        // S3 says the grant expired. After trouble that is the same case as above: an earlier attempt may have landed.
        if (r.kind === 'expired') { if (troubled) stuck.push({ c, key: up.key }); else left.push(c); return; }
        if (r.kind === 'refused') { stop = stop || `the bucket refused a chunk (${r.status ? 'HTTP ' + r.status : 'locally'}${r.code ? ' ' + r.code : ''}); a new grant would not change that`; return; }
        // (uploadManifestInner carries the same retry rules for its one upload: change both together.)
        // troubled: an attempt that may have written this chunk (a lost answer, a failure after S3 got the request).
        // Not a pre-connect failure, and not S3 saying it committed nothing.
        if (r.preconnect) { preOnly = true; } else if (!r.nothingCommitted) { troubled = true; troubledNow.set(c.name, { c, key: up.key }); }
        // Jittered, so workers that met the same SlowDown do not retry in lockstep.
        await sleep(Math.min(BACKOFF_MAX_MS, 500 * 2 ** attempt) * (0.5 + Math.random() / 2));
      }
    });
    // A refusal stops the run; chunks that met trouble on the way may still have landed, so they are named too.
    if (stop) {
      const unsure = [...troubledNow.values()].map((x) => ({ name: x.c.name, key: x.key }));
      return Object.assign({ ok: false, because: stop, keys }, unsure.length ? { unsure } : {});
    }
    // unsure: chunks whose write may have landed under these keys (an answer was lost). A later run uploads them again
    // under new keys, so a landed one becomes a locked orphan until its lock ends; the caller may record them.
    // Trouble first: a write that may have landed is never followed by a new grant, whatever else the grant met.
    if (stuck.length) return { ok: false, retryLater: true, because: `${stuck.length} chunks met bucket or network trouble until their grant expired; try again later`, keys, unsure: stuck.map((x) => ({ name: x.c.name, key: x.key })) };
    // The bucket could not even be reached by ANY attempt on this grant: no new grant (it could not be reached either),
    // and nothing is unsure. If some attempt did reach it, a connect failure was passing: those chunks are left.
    if (unreached.length && !anyReached) return { ok: false, retryLater: true, because: `the bucket could not be reached (${unreached.length} chunks never connected before their grant ran out); try again later`, keys };
    for (const c of unreached) left.push(c);
    // The next grant is sized from the RATE this one achieved: about 80% of what the link carries in one window,
    // never more than double this grant (so it settles instead of swinging), at least 1, at most MAX_PER_GRANT.
    // A grant that ran out (chunks left) counts as having used its whole window, whatever the clock says: S3 can end a
    // grant early (a coordinator clock behind S3's), and a short elapsed would read as a fast link and over-ask.
    const elapsed = Math.max(1, now() - asked, left.length ? g.lifetimeMs : 0);
    const fits = Math.floor((stored * g.lifetimeMs * 0.8) / elapsed);
    batch = Math.max(1, Math.min(MAX_PER_GRANT, batch * 2, fits));
    if (left.length) {
      fruitless = stored ? 0 : fruitless + 1;
      if (fruitless > MAX_REGRANTS) return { ok: false, retryLater: true, because: `${MAX_REGRANTS + 1} grants in a row stored nothing before they expired; try again later`, keys };
      queue = left.concat(queue);
    } else {
      fruitless = 0;
    }
  }
  // Every chunk asked for has a key, or this is not a success.
  for (const c of todo) if (!keys.has(c.name)) return { ok: false, because: 'a chunk was left without a stored key', keys };
  // uploadChunks' withStored adds lockedUntil (each chunk's lock end, ms) and bucket (the bucket path every key is under; null only
  // for an empty list, since a repeated name is still uploaded once). A walker that skips chunks stored by EARLIER runs
  // must keep their bucket path itself, as it keeps their lock ends and keys.
  return { ok: true, keys };
}

/* ---- kosmos#10544 slice b1: the pool's grant, PUT and HEAD (plan sections 1 and 3). The run decides what to do with
   each answer (slice c); these only ask, check and classify. ---- */

/* An ETag header without its quotes, or null. */
function etagOf(r) {
  const v = r && r.headers && typeof r.headers.get === 'function' ? r.headers.get('etag') : null;
  if (typeof v !== 'string') return null;
  // A strong ETag, quoted or bare (S3 sends it quoted); a weak or half-quoted one is no proof of bytes.
  const m = /^\s*(?:"([^"]*)"|([^"\s]+))\s*$/.exec(v);
  return m ? (m[1] !== undefined ? m[1] : m[2]) : null;
}

const MD5_HEX = /^[0-9a-f]{32}$/;

/* A pool entry: { name, object } (the sealed bytes) for a grant and its PUT. */
function poolEntryProblem(e, i) {
  if (!e || typeof e !== 'object' || typeof e.name !== 'string' || !POOL_NAME.test(e.name)) return `pool entry ${i} has no pool name`;
  if (!Buffer.isBuffer(e.object) || e.object.length < MIN_OBJECT || e.object.length > MAX_OBJECT) return `pool entry ${i} is not a sealed chunk`;
  return null;
}

/* The body of a pool-only grant (the walk asks for pool chunks alone; `chunks` stays empty). Each name once. */
function poolGrantBody(entries) {
  return { chunks: [], pool: entries.map((e) => ({ name: e.name, size: e.object.length, md5: md5b64(e.object) })), nonce: freshNonce() };
}

/* The pool key a grant must give for a name: <org>/<account>/<epoch>/pool/<name>, under the run's owner. Its epoch is
   checked with the answer's by epochProblem, so a moved member reads as one. */
function poolKeyProblem(key, name, owner) {
  const parts = String(key).split('/');
  if (parts.length !== 5 || parts[3] !== 'pool' || parts[4] !== name) return `is not this name's pool key`;
  // The EPOCH_ID arm is a second layer: both callers require an epoch id, and epochProblem then holds every key's third
  // segment to it, so no answer reaches here with another (review b1 r7).
  if (!parts[0] || !parts[1] || !EPOCH_ID.test(parts[2])) return 'is not under an <org>/<account>/<epoch> path';
  if (owner && `${parts[0]}/${parts[1]}` !== owner) return `is not under ${owner}, this run's account`;
  return null;
}

/* A pool grant's `remaining` allowance (kosmos-relay#1178): { objects, bytes }, each a non-negative safe integer or
   null (no limit). Anything else reads as null, unknown, so the walk never charges against a number it invented. */
function remainingOf(r) {
  if (!r || typeof r !== 'object' || Array.isArray(r)) return null;
  const ok = (v) => v === null || (Number.isSafeInteger(v) && v >= 0);
  return ok(r.objects) && ok(r.bytes) ? { objects: r.objects, bytes: r.bytes } : null;
}

/* Check a pool grant answer against the entries it was asked for: one `pool_uploads` entry per name, in order, each
   bound to that chunk's MD5 and length, write-once and locked 29 to 39 days (checkOne, as a chunk's), at that name's
   exact pool key, under the run's owner, epoch and bucket. No `uploads` (the request named no chunks). A key an
   earlier grant in this run gave is ALLOWED, unlike a chunk's: a regrant for the same name on expiry returns the same
   pool key (plan c), and a pool 412 is never read as stored, so the uniqueness a chunk's 412 rule rests on is not
   needed. Returns { ok, expiresAtMs, lifetimeMs, uploads: [{ key, url, headers, retainMs }], bucketPrefix, owner, period,
   remaining } or
   { ok: false, because, otherEpoch? }. */
function parsePoolGrant(data, entries, owner, runBucket, epoch) {
  const allowHttp = httpForTests;
  if (!data || typeof data !== 'object') return { ok: false, because: 'the pool grant answer is not an object' };
  const expiresAtMs = expiryMs(data.expires_at);
  if (!Number.isFinite(expiresAtMs)) return { ok: false, because: 'the pool grant answer has no readable expires_at' };
  if (data.uploads !== undefined && !(Array.isArray(data.uploads) && data.uploads.length === 0)) return { ok: false, because: 'the pool grant answer has chunk uploads nobody asked for' };
  if (!Array.isArray(data.pool_uploads) || data.pool_uploads.length !== entries.length) return { ok: false, because: 'the pool grant answer does not have one upload per pool name' };
  // (Distinct names give distinct keys, and checkOne binds each url's path to its key, so no url can repeat.)
  const uploads = [];
  let bucketPrefix = null, minExpiresS = Infinity, answerOwner = null;   // with no owner yet, one answer has one
  for (let i = 0; i < entries.length; i++) {
    const o = entries[i].object, u = data.pool_uploads[i];
    const c = checkOne(u, `pool upload ${i}`, o, chunkBind(o), expiresAtMs, allowHttp || localUploadOk(u), true);
    if (!c.ok) return c;
    // The epoch is epochProblem's (below), so a moved member reads as otherEpoch, never as a malformed key (review b1 r1).
    const kp = poolKeyProblem(c.upload.key, entries[i].name, owner || answerOwner);
    if (kp) return { ok: false, because: `pool upload ${i}'s key ${kp}` };
    answerOwner = ownerOf(c.upload.key);
    if (i === 0) bucketPrefix = c.prefix; else if (c.prefix !== bucketPrefix) return { ok: false, because: `pool upload ${i}'s url is not under the grant's bucket path` };
    minExpiresS = Math.min(minExpiresS, c.expiresS);
    uploads.push(Object.assign(c.upload, { retainMs: c.retainMs }));
  }
  if (runBucket && runBucket.prefix && runBucket.prefix !== bucketPrefix) return { ok: false, otherBucket: true, because: `the pool grant names another bucket (${bucketPrefix}) than this run's first (${runBucket.prefix})` };
  const ep = epochProblem(data, uploads.map((u) => u.key), epoch, 'the pool grant');
  if (ep) return Object.assign({ ok: false, because: ep }, otherEpochOf(data, epoch));
  // period and remaining (kosmos-relay#1178, when sent) are passed on for the walk's running charge (plan section 3).
  return { ok: true, expiresAtMs, lifetimeMs: minExpiresS * 1000, uploads, bucketPrefix, owner: answerOwner, period: typeof data.period === 'string' ? data.period : null, remaining: remainingOf(data.remaining) };
}

/* Ask for a pool grant. Resolves as askSigned: the parsed grant, or { ok: false, out }. Entries are checked first, and a
   repeated name is refused before anything is sent (the coordinator would refuse it 400 backup_bad_hash). */
async function askPoolGrant(macRequest, entries, owner, runBucket, epoch) {
  if (!isKeyEpoch(epoch) || typeof epoch !== 'string') return { ok: false, out: { grantSpent: false, because: 'a pool grant needs the key epoch its chunks were sealed under, as a context id' } };
  if (!Array.isArray(entries) || entries.length < 1 || entries.length > MAX_PER_GRANT) return { ok: false, out: { grantSpent: false, because: `a pool grant names 1 to ${MAX_PER_GRANT} chunks` } };
  const seen = new Set();
  for (let i = 0; i < entries.length; i++) {
    const p = poolEntryProblem(entries[i], i);
    if (p) return { ok: false, out: { grantSpent: false, because: p } };
    if (seen.has(entries[i].name)) return { ok: false, out: { grantSpent: false, because: `pool entry ${i} repeats a name` } };
    seen.add(entries[i].name);
  }
  return askSigned(macRequest, GRANT_ROUTE, () => poolGrantBody(entries), (d) => parsePoolGrant(d, entries, owner, runBucket, epoch));
}

/* A pool PUT: putOne with the pool's rules. { kind: 'stored', etag } on 200 (the caller compares etag with the seal's
   MD5: a mismatch is the circuit breaker); { kind: 'exists' } on ANY 412, never 'present'; the rest as putOne. */
const putPool = (fetchFn, up, bytes, timeoutMs) => putOne(fetchFn, up, bytes, false, timeoutMs, true);

/* ---- kosmos#10544 poolup slice b2: /extend and the retention request (plan sections 3 and 4) ---- */

/* The PutObjectRetention body for a COMPLIANCE lock until `retainUntil` (the coordinator's ISO string), byte for byte as
   kosmos-relay's retention_xml builds and signs it. */
const retentionXml = (retainUntil) =>
  `<Retention xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><Mode>COMPLIANCE</Mode><RetainUntilDate>${retainUntil}</RetainUntilDate></Retention>`;
const RETENTION_SIGNED = 'content-length;content-md5;host';
// The coordinator's iso(): whole seconds, UTC, a Z (backup.rs iso). Any other spelling is not the body it signed.
const ISO_SECONDS = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;

/* An answer's count of what is left (kosmos-relay#1178): a non-negative safe integer, else null (unknown). */
const countOf = (v) => (Number.isSafeInteger(v) && v >= 0 ? v : null);

/* Check one lock extension (plan section 4): the exact pool key of `name` under the run's owner; the url as every link
   (https to S3, the key in the path, signed lifetime at most a grant's, agreeing with expires_at) with its query exactly
   the SigV4 set plus an empty `retention`; signing exactly content-length, content-md5 and host; sending only
   content-md5 (and content-length, if listed, equal to the body's); the body exactly retentionXml(retainUntil) and
   content-md5 that body's MD5. The lock date is the answer's, checked once by parseExtend. Returns
   { ok, ext: { key, url, headers, body }, prefix, signedAtMs } or { ok: false, because }. */
function checkRetention(e, name, label, retainUntil, expiresAtMs, owner, allowHttp) {
  if (!e || typeof e !== 'object') return { ok: false, because: `${label} is not an object` };
  const kp = poolKeyProblem(e.key, name, owner);
  if (kp) return { ok: false, because: `${label}'s key ${kp}` };
  const l = checkLink(e.key, e.url, label, expiresAtMs, allowHttp, GRANT_WINDOW_MS, 'a grant', "the answer's", ['retention']);
  if (!l.ok) return l;
  const { url, pre, signedAtMs } = l;
  if (String(url.searchParams.get('X-Amz-SignedHeaders')).toLowerCase() !== RETENTION_SIGNED) return { ok: false, because: `${label} does not sign exactly ${RETENTION_SIGNED}` };
  const body = retentionXml(retainUntil);
  if (e.body !== body) return { ok: false, because: `${label}'s body is not the COMPLIANCE lock until ${retainUntil}` };
  if (!e.headers || typeof e.headers !== 'object' || Array.isArray(e.headers)) return { ok: false, because: `${label} has no headers` };
  const headers = {};
  const names = new Set();
  for (const [k, v] of Object.entries(e.headers)) {
    const lk = k.toLowerCase();
    if (lk !== 'content-md5' && lk !== 'content-length') return { ok: false, because: `${label} asks to send a header it may not (${k})` };
    if (names.has(lk)) return { ok: false, because: `${label} lists ${lk} twice` };
    names.add(lk);
    if (typeof v !== 'string' && typeof v !== 'number') return { ok: false, because: `${label} has a header that is not text` };
    headers[k] = String(v);
  }
  if (headerOf(headers, 'content-md5') !== md5b64(Buffer.from(body))) return { ok: false, because: `${label} does not bind its body's MD5` };
  const cl = headerOf(headers, 'content-length');
  if (cl !== undefined && cl !== String(Buffer.byteLength(body))) return { ok: false, because: `${label} does not bind its body's length` };
  return { ok: true, ext: { key: e.key, url: url.toString(), headers, body }, prefix: `${url.host}${pre}`, signedAtMs };
}

/* Check an /extend answer against the names asked (kosmos-relay coordinator/src/backup.rs ExtendResp): every name in
   exactly one of `extensions` (by key, never by position) and `unknown`, nothing else; the answer's epoch, and every key
   under it; one bucket, the run's if it has one; `retain_until` the coordinator's ISO form, at or after `floorMs` (this
   run's manifest lock) and 29 to 39 days from each link's signed start, the PUT ceiling (checkOne's). Returns
   { ok, expiresAtMs, lifetimeMs, retainMs, extensions: Map name -> { key, url, headers, body }, unknown: Set, bucketPrefix, owner,
   period, remaining, poolListsRemaining, manifestsRemaining } or { ok: false, because, otherEpoch? }. */
function parseExtend(data, names, owner, runBucket, epoch, floorMs) {
  const allowHttp = httpForTests;
  if (!data || typeof data !== 'object') return { ok: false, because: 'the extend answer is not an object' };
  if (!Array.isArray(data.extensions) || !Array.isArray(data.unknown)) return { ok: false, because: 'the extend answer has no extensions and unknown lists' };
  // The epoch first, as the pool-head answer's, before any date check (review b2 r3): `unknown` under another epoch says nothing about this one's objects.
  const ep = epochProblem(data, data.extensions.map((x) => (x && typeof x.key === 'string' ? x.key : '')), epoch, 'the extend answer');
  if (ep) return Object.assign({ ok: false, because: ep }, otherEpochOf(data, epoch));
  const expiresAtMs = expiryMs(data.expires_at);
  const retainUntil = data.retain_until;
  const retainMs = typeof retainUntil === 'string' && ISO_SECONDS.test(retainUntil) ? Date.parse(retainUntil) : NaN;
  if (data.extensions.length) {
    if (!Number.isFinite(expiresAtMs)) return { ok: false, because: 'the extend answer has no readable expires_at' };
    if (!Number.isFinite(retainMs)) return { ok: false, because: 'the extend answer has no retain_until in the coordinator\'s form' };
    // A probe (floorMs null, plan section 2b) asks about names that have no row: an extension in its answer is refused.
    if (floorMs === null) return { ok: false, because: 'the extend probe answer extends a name, but a probe names only unused ones' };
    if (retainMs < floorMs) return { ok: false, because: `the extend answer locks until ${retainUntil}, before this run's manifest lock` };
  }
  const asked = new Set(names);
  const extensions = new Map(), unknown = new Set();
  let bucketPrefix = null, answerOwner = null, minExpiresS = Infinity;
  for (let i = 0; i < data.extensions.length; i++) {
    const x = data.extensions[i];
    const name = x && typeof x.key === 'string' ? x.key.split('/')[4] : undefined;
    if (!asked.has(name)) return { ok: false, because: `extension ${i} is for a name nobody asked about` };
    if (extensions.has(name)) return { ok: false, because: `extension ${i} repeats a name` };
    const c = checkRetention(x, name, `extension ${i}`, retainUntil, expiresAtMs, owner || answerOwner, allowHttp || localUploadOk(x));
    if (!c.ok) return c;
    answerOwner = ownerOf(x.key);
    // The lock's length from this link's own signed start (the date is the answer's, one for all).
    const lockFor = retainMs - c.signedAtMs;
    if (lockFor < LOCK_MIN_MS || lockFor > LOCK_MAX_MS) return { ok: false, because: `extension ${i}'s lock is not 29 to 39 days` };
    if (bucketPrefix === null) bucketPrefix = c.prefix; else if (c.prefix !== bucketPrefix) return { ok: false, because: `extension ${i}'s url is not under the answer's bucket path` };
    minExpiresS = Math.min(minExpiresS, Number(new URL(c.ext.url).searchParams.get('X-Amz-Expires')));
    extensions.set(name, c.ext);
  }
  for (const n of data.unknown) {
    if (!asked.has(n)) return { ok: false, because: 'the extend answer lists unknown a name nobody asked about' };
    if (extensions.has(n) || unknown.has(n)) return { ok: false, because: 'the extend answer lists a name twice' };
    unknown.add(n);
  }
  if (extensions.size + unknown.size !== asked.size) return { ok: false, because: 'the extend answer leaves a name out' };
  if (bucketPrefix && runBucket && runBucket.prefix && runBucket.prefix !== bucketPrefix) return { ok: false, otherBucket: true, because: `the extend answer names another bucket (${bucketPrefix}) than this run's (${runBucket.prefix})` };
  // lifetimeMs, as a pool grant's: the shortest link's signed life, for a deadline on this Mac's own clock (review b2 r2 N8).
  return { ok: true, expiresAtMs: Number.isFinite(expiresAtMs) ? expiresAtMs : null, lifetimeMs: Number.isFinite(minExpiresS) ? minExpiresS * 1000 : null, retainMs: Number.isFinite(retainMs) ? retainMs : null, extensions, unknown, bucketPrefix, owner: answerOwner,
    period: typeof data.period === 'string' ? data.period : null, remaining: remainingOf(data.remaining),
    poolListsRemaining: countOf(data.pool_lists_remaining), manifestsRemaining: countOf(data.manifests_remaining) };
}

/* Ask /extend about 1 to 500 distinct pool names. `floorMs` is this run's manifest lock: an answer locking earlier is
   refused. null is the free probe of plan section 2b (names never used, so an answer extending any is refused). Resolves as askSigned; a 429 backup_quota reads retryLater, and the walk decides what it means (plan
   section 3: the pool run ends and falls through to weekly). Each known name spends one object of the allowance, so a
   refused answer keeps askSigned's grantSpent. */
async function askExtend(macRequest, names, owner, runBucket, epoch, floorMs) {
  if (!isKeyEpoch(epoch) || typeof epoch !== 'string') return { ok: false, out: { grantSpent: false, because: 'an extend request needs the key epoch its names were sealed under, as a context id' } };
  if (!Array.isArray(names) || names.length < 1 || names.length > MAX_PER_GRANT || !names.every((n) => typeof n === 'string' && POOL_NAME.test(n)) || new Set(names).size !== names.length) {
    return { ok: false, out: { grantSpent: false, because: `an extend request names 1 to ${MAX_PER_GRANT} distinct pool names` } };
  }
  // floorMs null is the probe (plan section 2b), made before the period's manifest lock is known: no name may be extended.
  if (floorMs !== null && !Number.isFinite(floorMs)) return { ok: false, out: { grantSpent: false, because: "an extend request needs this run's manifest lock to check its date against, or null for a probe" } };
  return askSigned(macRequest, EXTEND_ROUTE, () => ({ names: names.slice(), nonce: freshNonce() }), (d) => parseExtend(d, names, owner, runBucket, epoch, floorMs));
}

/* Send one lock extension (a PutObjectRetention). Never thrown; returns { kind, status, code }:
     extended   200
     nosuchkey  404 NoSuchKey (the object is gone; the walk makes the name a CANDIDATE)
     denied     403 AccessDenied, not expiry (S3's answer for a missing key to a key that cannot list: the walk decides,
                from the whole answer, whether it is possibly absent or an access fault)
     expired    403 "Request has expired"
     retry      RequestTimeTooSkewed, RequestTimeout, IncompleteBody, 409, 429, 5xx, a network failure or a timeout
     refused    a redirect (never followed), any other 4xx, or fetch refusing the request itself */
async function putRetention(fetchFn, ext, timeoutMs = HEAD_TIMEOUT_MS) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), Math.max(1, timeoutMs));
  try {
    // The body as bytes: a string body makes fetch add a content-type the answer did not list (review b2 r2 N4).
    const r = await fetchFn(ext.url, { method: 'PUT', headers: ext.headers, body: Buffer.from(ext.body), redirect: 'manual', signal: ac.signal });
    let text = '';
    if (r.status !== 200) { try { text = await headOf(r, 8192); } catch { /* the code is optional */ } }
    else { try { await r.body?.cancel(); } catch { /* nothing to read */ } }
    const code = (/<Code>([A-Za-z]+)<\/Code>/.exec(text) || [])[1] || null;
    const s = r.status;
    if (s === 200) return { kind: 'extended', status: s, code };
    if (s === 404 && code === 'NoSuchKey') return { kind: 'nosuchkey', status: s, code };
    if (s === 403 && code === 'AccessDenied' && /Request has expired/.test(text)) return { kind: 'expired', status: s, code };
    if (s === 403 && code === 'AccessDenied') return { kind: 'denied', status: s, code };
    if (((s === 400 || s === 403) && code === 'RequestTimeTooSkewed') || (s === 400 && (code === 'RequestTimeout' || code === 'IncompleteBody'))) return { kind: 'retry', status: s, code };
    if (s === 429 || s === 409 || (s >= 500 && s !== 501)) return { kind: 'retry', status: s, code };
    return { kind: 'refused', status: s, code };
  } catch (err) {
    const c = err && ((err.cause && err.cause.code) || err.code);
    if (LOCAL_CODES.has(c) || (err && err.name === 'TypeError' && !err.cause && !ac.signal.aborted)) return { kind: 'refused', status: null, code: c || 'local' };
    return { kind: 'retry', status: null, code: ac.signal.aborted ? 'timeout' : (c || 'network') };
  } finally {
    clearTimeout(t);
  }
}

/* Check one pool-head link (plan section 3): https to an S3 host (a loopback coordinator's in tests), the exact pool key
   in the path under one bucket segment or a virtual-hosted bucket, the query exactly the SigV4 set, signing only
   `host`, lasting at most the route's five minutes and agreeing with expires_at. Returns { ok, url, prefix } or
   { ok: false, because }. */
function checkHead(h, label, expiresAtMs, allowHttp) {
  if (!h || typeof h !== 'object') return { ok: false, because: `${label} is not an object` };
  const l = checkLink(h.key, h.url, label, expiresAtMs, allowHttp, POOL_HEAD_WINDOW_MS, 'a pool-head link', "the answer's");
  if (!l.ok) return l;
  const { url, pre } = l;
  if (String(url.searchParams.get('X-Amz-SignedHeaders')).toLowerCase() !== 'host') return { ok: false, because: `${label} signs more than host` };
  return { ok: true, url: url.toString(), prefix: `${url.host}${pre}`, expiresS: l.xe };
}

/* Check a pool-head answer against the names asked: every name is in exactly one of `heads` (by key, never by
   position) and `unknown`, nothing else is, each head's key is that name's pool key under the run's owner and epoch,
   one bucket, the run's if it has one. Returns { ok, expiresAtMs, lifetimeMs, heads: Map name -> { key, url }, unknown: Set } or
   { ok: false, because }. lifetimeMs is the shortest link's signed life (null with no heads), for a deadline on this Mac's own
   clock from when it asked (kosmos#10544 c2a review r1 W4), never expires_at against it. */
function parsePoolHead(data, names, owner, runBucket, epoch) {
  const allowHttp = httpForTests;
  if (!data || typeof data !== 'object') return { ok: false, because: 'the pool-head answer is not an object' };
  const expiresAtMs = expiryMs(data.expires_at);
  if (!Array.isArray(data.heads) || !Array.isArray(data.unknown)) return { ok: false, because: 'the pool-head answer has no heads and unknown lists' };
  if (data.heads.length && !Number.isFinite(expiresAtMs)) return { ok: false, because: 'the pool-head answer has no readable expires_at' };
  // The answer's epoch first (kosmos-relay#1177 always sends it): `unknown` under another epoch says nothing about this
  // one's objects, and dropping seals on it would lose them (review b1 r1). A moved member reads as otherEpoch.
  const ep = epochProblem(data, data.heads.map((h) => (h && typeof h.key === 'string' ? h.key : '')), epoch, 'the pool-head answer');
  if (ep) return Object.assign({ ok: false, because: ep }, otherEpochOf(data, epoch));
  const asked = new Set(names);
  const heads = new Map(), unknown = new Set();
  let bucketPrefix = null, answerOwner = null, minExpiresS = Infinity;
  for (let i = 0; i < data.heads.length; i++) {
    const h = data.heads[i];
    const name = h && typeof h.key === 'string' ? h.key.split('/')[4] : undefined;
    if (!asked.has(name)) return { ok: false, because: `pool head ${i} is for a name nobody asked about` };
    if (heads.has(name)) return { ok: false, because: `pool head ${i} repeats a name` };
    const kp = poolKeyProblem(h.key, name, owner || answerOwner);
    if (kp) return { ok: false, because: `pool head ${i}'s key ${kp}` };
    answerOwner = ownerOf(h.key);
    const c = checkHead(h, `pool head ${i}`, expiresAtMs, allowHttp || localUploadOk(h));
    if (!c.ok) return c;
    if (bucketPrefix === null) bucketPrefix = c.prefix; else if (c.prefix !== bucketPrefix) return { ok: false, because: `pool head ${i}'s url is not under the answer's bucket path` };
    if (c.expiresS < minExpiresS) minExpiresS = c.expiresS;
    heads.set(name, { key: h.key, url: c.url });
  }
  for (const n of data.unknown) {
    if (!asked.has(n)) return { ok: false, because: 'the pool-head answer lists unknown a name nobody asked about' };
    if (heads.has(n) || unknown.has(n)) return { ok: false, because: 'the pool-head answer lists a name twice' };
    unknown.add(n);
  }
  if (heads.size + unknown.size !== asked.size) return { ok: false, because: 'the pool-head answer leaves a name out' };
  if (bucketPrefix && runBucket && runBucket.prefix && runBucket.prefix !== bucketPrefix) return { ok: false, otherBucket: true, because: `the pool-head answer names another bucket (${bucketPrefix}) than this run's (${runBucket.prefix})` };
  return { ok: true, expiresAtMs, lifetimeMs: Number.isFinite(minExpiresS) ? minExpiresS * 1000 : null, heads, unknown, bucketPrefix, owner: answerOwner };
}

/* Ask the pool-head route about 1 to 500 distinct pool names (spends nothing). Resolves as askSigned. */
async function askPoolHead(macRequest, names, owner, runBucket, epoch) {
  if (!isKeyEpoch(epoch) || typeof epoch !== 'string') return { ok: false, out: { because: 'a pool-head request needs the key epoch its names were sealed under, as a context id' } };
  if (!Array.isArray(names) || names.length < 1 || names.length > MAX_PER_GRANT || !names.every((n) => typeof n === 'string' && POOL_NAME.test(n)) || new Set(names).size !== names.length) {
    return { ok: false, out: { because: `a pool-head request names 1 to ${MAX_PER_GRANT} distinct pool names` } };
  }
  const r = await askSigned(macRequest, POOL_HEAD_ROUTE, () => ({ names: names.slice(), nonce: freshNonce() }), (d) => parsePoolHead(d, names, owner, runBucket, epoch));
  // The route spends nothing, so askSigned's grantSpent (set on every answer it refuses) does not apply (review b1 r2).
  // It is kept as badAnswer: the relay ANSWERED and the answer failed its checks, which the walk reads as access
  // (kosmos#10544 c2a review r3 W1), never as a request that did not reach it.
  if (!r.ok && r.out && r.out.grantSpent) { delete r.out.grantSpent; r.out.badAnswer = true; }
  return r;
}

/* One HEAD of a pool object. Never thrown; returns { kind, status, etag?, length? }:
     found    200, with its ETag (quotes stripped) and Content-Length (null when unreadable)
     denied   403 (S3's answer for a missing object to a key that cannot list; the caller decides what it means)
     absent   404
     retry    5xx, 429, a network failure or a timeout
     refused  a redirect (never followed) or any other status */
async function headPool(fetchFn, url, timeoutMs = HEAD_TIMEOUT_MS) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), Math.max(1, timeoutMs));
  try {
    const r = await fetchFn(url, { method: 'HEAD', redirect: 'manual', signal: ac.signal });
    try { await r.body?.cancel(); } catch { /* a HEAD has no body */ }
    const s = r.status;
    if (s === 200) {
      const cl = r.headers && typeof r.headers.get === 'function' ? r.headers.get('content-length') : null;
      const length = typeof cl === 'string' && /^\d+$/.test(cl.trim()) ? Number(cl.trim()) : null;
      return { kind: 'found', status: s, etag: etagOf(r), length };
    }
    if (s === 403) return { kind: 'denied', status: s };
    if (s === 404) return { kind: 'absent', status: s };
    if (s === 429 || s >= 500) return { kind: 'retry', status: s };
    return { kind: 'refused', status: s };
  } catch (err) {
    const c = err && ((err.cause && err.cause.code) || err.code);
    // fetch refusing the request itself is not retried, as in putOne.
    if (LOCAL_CODES.has(c) || (err && err.name === 'TypeError' && !err.cause && !ac.signal.aborted)) return { kind: 'refused', status: null, code: c || 'local' };
    return { kind: 'retry', status: null, code: ac.signal.aborted ? 'timeout' : (c || 'network') };
  } finally {
    clearTimeout(t);
  }
}

/* What a found HEAD says about a name's seals ({ md5 hex, size }), never on the ETag alone:
     { verdict: 'proved', seal }  the first seal whose MD5 equals the ETag AND whose size equals the length
     { verdict: 'mismatch' }      a readable MD5 ETag and length matching none: an object this Mac never sealed (ROTATE)
     { verdict: 'unreadable' }    not a 200, or its ETag or length cannot be read: never a rotation (review b1 r3) */
function headProves(found, seals) {
  if (!found || found.kind !== 'found' || typeof found.etag !== 'string' || !Number.isSafeInteger(found.length)) return { verdict: 'unreadable' };
  // Only a readable seal (lowercase MD5 hex and a safe-integer size) can be compared with; with none, the HEAD proves
  // nothing either way and is never a rotation (review b1 r4, r5).
  const readable = Array.isArray(seals) ? seals.filter((s) => s && typeof s.md5 === 'string' && MD5_HEX.test(s.md5) && Number.isSafeInteger(s.size) && s.size >= 0) : [];
  if (readable.length === 0) return { verdict: 'unreadable' };
  const etag = found.etag.toLowerCase();
  if (!MD5_HEX.test(etag)) return { verdict: 'unreadable' };
  for (const s of readable) if (s.md5 === etag && s.size === found.length) return { verdict: 'proved', seal: s };
  return { verdict: 'mismatch' };
}

/* ---- kosmos#10544 poolup slice b3: the manifest's pool list (plan section 5) ---- */

const MAX_POOL_PER_MANIFEST = 1000000;   // kosmos-relay MAX_POOL_PER_MANIFEST: the most pool chunks one manifest declares
const MAX_POOL_BATCH = 900;              // names per /manifest-pool batch, so the signed body stays within 64 KiB
const MAX_SIGNED_BODY = 64 * 1024;       // the signed-request body cap (plan section 5)

/* A manifest's distinct pool names (an array of 1 to MAX_POOL_PER_MANIFEST) in batches of at most MAX_POOL_BATCH, in
   order; null for anything else (a Set, a repeated or malformed name), so a list that could never reach its declared
   count is refused before any batch is sent (review b3 r1). */
function poolBatchesOf(names) {
  if (!Array.isArray(names) || names.length < 1 || names.length > MAX_POOL_PER_MANIFEST
    || !names.every((n) => typeof n === 'string' && POOL_NAME.test(n)) || new Set(names).size !== names.length) return null;
  const out = [];
  for (let i = 0; i < names.length; i += MAX_POOL_BATCH) out.push(names.slice(i, i + MAX_POOL_BATCH));
  return out;
}

/* Whether a manifest grant's refusal is the period's pool lists being used up (kosmos-relay's 429 "this period's pool
   lists are used up"), which marks the period (then weekly), as against a manifests or bytes 429 (overAllowance, as
   today). Told apart by its message, as plan section 5 says: the relay gives both the same code.
   Not "nothing spent": the relay checks the pool lists twice, and the second check (in the declare's transaction) runs
   after the manifest's own allowance is spent (backup.rs: "the manifest's own allowance stays spent"), while askSigned
   reads every refusal as unknown. #12032's count (onManifestAsk, before the send) counts it either way. */
function poolListsUsedUp(out) {
  return !!out && out.status === 429 && /pool lists are used up/.test(String(out.because || ''));
}

/* Check a /manifest-pool answer (kosmos-relay ManifestPoolResp { pool_count, recorded }): pool_count is the count this
   manifest declared, and recorded EXACTLY recordedBefore + batchLen. One batch is in flight, a manifest's batches
   share no name (poolBatchesOf), and the relay adds a batch all or nothing (backup_manifest_pool_add), so nothing else
   is right. A batch whose answer was lost and is sent again reads the same (recordedBefore is still the count before
   it, and the relay adds nothing the second time), and so does the last batch sent again on a complete list (the relay
   answers recorded = pool_count). A higher count would read a part-recorded list as complete (review b3 r1); a lower
   one, a batch the relay did not keep (review b3 r4).
   Returns { ok, poolCount, recorded, complete } or { ok: false, because }. */
function parseManifestPool(data, declared, recordedBefore, batchLen) {
  if (!data || typeof data !== 'object') return { ok: false, because: 'the pool list answer is not an object' };
  // Each argument checked (review b3 r2, r3, r5): the exact compare below refuses a NaN sum, but a count-before of -1, a
  // batch of 0 or a fractional count would make a wrong answer equal the sum and pass.
  if (!Number.isSafeInteger(declared) || declared < 1 || !Number.isSafeInteger(recordedBefore) || recordedBefore < 0 || recordedBefore >= declared
    || !Number.isSafeInteger(batchLen) || batchLen < 1) return { ok: false, because: 'a pool list answer is checked against its declared count, the count recorded before and its batch\'s size' };
  if (data.pool_count !== declared) return { ok: false, because: `the pool list answer counts ${JSON.stringify(data.pool_count)} pool chunks, not the ${declared} this manifest declared` };
  const want = recordedBefore + batchLen;
  if (want > declared) return { ok: false, because: `a batch of ${batchLen} after ${recordedBefore} recorded would pass the ${declared} this manifest declared` };
  if (data.recorded !== want) return { ok: false, because: `the pool list answer records ${JSON.stringify(data.recorded)}, not the ${want} this batch makes` };
  return { ok: true, poolCount: declared, recorded: data.recorded, complete: data.recorded === declared };
}

/* Send one batch of a manifest's pool names (1 to MAX_POOL_BATCH distinct names) for the manifest at `manifestKey`
   (its grant's upload key), which declared `declared` pool chunks, `recordedBefore` of them recorded so far. Each batch
   is signed afresh (a replayed one is signed again once, askSigned). Spends no allowance, so a refusal carries no
   grantSpent; an answer the parser refused carries badAnswer: true instead (kosmos#10544 c3a1). Resolves as askSigned:
   the parsed answer ({ ok: true, poolCount, recorded, complete }), or { ok: false, out: { because, code, status,
   retryLater, badAnswer?, reached? } }, whose code the list's listEnd reads (plan section 5: backup_pool_stale,
   backup_pool_budget, backup_bad_size, backup_bad_hash, backup_pool_off, and the member codes). */
async function askManifestPool(macRequest, manifestKey, names, declared, recordedBefore) {
  if (typeof manifestKey !== 'string' || !manifestKey || ownerOf(manifestKey) === null) return { ok: false, out: { because: 'a pool list needs its manifest\'s key, as its grant gave it' } };
  if (!Number.isSafeInteger(declared) || declared < 1 || declared > MAX_POOL_PER_MANIFEST) return { ok: false, out: { because: `a pool list's manifest declares 1 to ${MAX_POOL_PER_MANIFEST} pool chunks` } };
  if (!Number.isSafeInteger(recordedBefore) || recordedBefore < 0 || recordedBefore >= declared) return { ok: false, out: { because: 'a pool list batch is sent only while its list is not complete' } };
  if (!Array.isArray(names) || names.length < 1 || names.length > MAX_POOL_BATCH || names.length > declared - recordedBefore
    || !names.every((n) => typeof n === 'string' && POOL_NAME.test(n)) || new Set(names).size !== names.length) {
    return { ok: false, out: { because: `a pool list batch names 1 to ${MAX_POOL_BATCH} distinct pool names, no more than are left to record` } };
  }
  const makeBody = () => ({ manifest: manifestKey, names: names.slice(), nonce: freshNonce() });
  if (Buffer.byteLength(JSON.stringify(makeBody())) > MAX_SIGNED_BODY) return { ok: false, out: { because: 'a pool list batch would pass the signed-request body cap' } };
  const r = await askSigned(macRequest, MANIFEST_POOL_ROUTE, makeBody, (d) => parseManifestPool(d, declared, recordedBefore, names.length));
  // The route spends nothing (as the pool-head route), so grantSpent goes; where it was there, the relay answered and
  // the answer was refused, which badAnswer keeps (kosmos#10544 c3a1, plan poolseal-10544 section 6, D6): without it a
  // refused answer reads like a request that never left this Mac.
  if (!r.ok && r.out) { if (r.out.grantSpent) r.out.badAnswer = true; delete r.out.grantSpent; }
  return r;
}

/* Whether a stored pool PUT's ETag is the MD5 of the bytes sent (hex). False is the circuit breaker (plan section 1). */
function storedMatches(stored, md5hex) {
  return !!stored && stored.kind === 'stored' && typeof stored.etag === 'string' && MD5_HEX.test(String(md5hex)) && stored.etag.toLowerCase() === md5hex;
}

/* One signed request for a grant, with one fresh-nonce retry for a replayed body. `makeBody()` builds a body with a
   new nonce; `parse(data)` checks the answer. { ok: true, ..., replayed? } or { ok: false, out: { because, code, status, retryLater,
   grantSpent?, otherBucket?, otherEpoch?, reached? } } (reached, and replayed on a success: a first attempt refused as
   replayed reached the relay, so the relay may have charged two deliveries of one request; kosmos#10544 c3a1). */
async function askSigned(macRequest, route, makeBody, parse) {
  // A first attempt refused as replayed reached the relay, so the retry's refusal says reached: true even when the
  // retry itself was never sent (review kosmos#10544 c1 r11: a caller counting what the relay may have charged).
  let reached = false;
  for (let i = 0; i < 2; i++) {
    let r;
    try { r = await macRequest('POST', route, makeBody()); } catch (err) { r = { ok: false, because: (err && err.message) || 'the grant request failed' }; }
    if (r && r.ok) {
      // A parser that throws on an answer is a refusal of that answer like any other.
      let p;
      try { p = parse(r.data); } catch (err) { p = { ok: false, because: `the grant answer could not be read: ${(err && err.message) || err}` }; }
      // kosmos#10544 c3a1 (plan poolseal-10544 section 3, D3): a success after a first attempt refused as replayed says
      // so (`replayed: true` on a copy), since the delivery the relay called a replay may already have been charged; a
      // success with no replay is the parser's answer unchanged. A refused parse after one says reached, as a refusal does.
      if (p.ok) return reached ? Object.assign({}, p, { replayed: true }) : p;
      // An answer we refuse still spent the grant's allowance (and, for a manifest, left a recorded hash).
      return { ok: false, out: Object.assign({ because: p.because, grantSpent: true }, p.otherBucket ? { otherBucket: true } : {},
        p.otherEpoch !== undefined ? { otherEpoch: p.otherEpoch } : {}, reached ? { reached: true } : {}) };
    }
    const because = (r && r.because) || 'Kosmos+ did not answer';
    const { status, code } = refusalOfAnswer(r);
    if (code === 'replayed' && i === 0) { reached = true; continue; }   // a fresh nonce makes a new body; one retry
    // No status at all: the request did not get an answer (network, timeout, the tunnel), so a later run may work.
    // (r.notSent is the board refusing before sending: not enrolled, or busy; that is not "later" by itself.)
    const transient = status === null && !(r && r.notSent);
    return { ok: false, out: Object.assign({ because, code: code || undefined, status: status === null ? undefined : status, retryLater: code === 'backup_quota' || status === 429 || transient || undefined }, reached ? { reached: true } : {}) };
  }
  return { ok: false, out: { because: 'the grant request was refused as replayed twice', code: 'replayed' } };
}
const askGrant = (macRequest, batch, seenKeys, runBucket, epoch, ho) =>
  askSigned(macRequest, ho ? HANDOVER_GRANT_ROUTE : GRANT_ROUTE, () => (ho ? Object.assign({ id: ho.id }, grantBody(batch)) : grantBody(batch)),
    (d) => parseGrant(d, batch, seenKeys, runBucket, epoch, ho));

/* Check a manifest grant answer against the manifest's bytes: the same per-upload checks as a chunk's, bound by
   x-amz-checksum-sha256, and under `runPrefix`, the chunks' bucket path. { ok: true, expiresAtMs, lifetimeMs, upload }
   or { ok: false, because }. */
function parseManifestGrant(data, bytes, runPrefix, epoch, snapshot, ho) {
  if (!data || typeof data !== 'object') return { ok: false, because: 'the manifest grant answer is not an object' };
  // kosmos#7118 review: a coordinator that kept the snapshot id echoes it. One from before kosmos#7118 ignores the field
  // and grants anyway; a manifest stored there could never be opened by anyone but this Mac, so it is refused, not
  // uploaded (nothing is PUT; the grant itself is spent, as any refusal after an answer).
  if (snapshot !== undefined && data.snapshot !== snapshot) {
    return { ok: false, because: 'Kosmos+ did not keep this backup\'s snapshot id, so nobody could open it later; it needs a newer Kosmos+' };
  }
  const expiresAtMs = expiryMs(data.expires_at);
  if (!Number.isFinite(expiresAtMs)) return { ok: false, because: 'the manifest grant answer has no readable expires_at' };
  if (!data.upload || typeof data.upload !== 'object' || Array.isArray(data.upload)) return { ok: false, because: 'the manifest grant answer has no upload' };
  const c = checkOne(data.upload, 'the manifest upload', bytes, manifestBind(bytes), expiresAtMs, httpForTests || localUploadOk(data.upload), !ho);
  if (!c.ok) return c;
  if (ho) { const kp = handoverKeyProblem(c.upload.key, ho); if (kp) return { ok: false, because: `the manifest upload: ${kp}` }; }
  // otherBucket: the caller's chunks are in a bucket the coordinator no longer grants to (a walker's index is stale).
  if (c.prefix !== runPrefix) return { ok: false, otherBucket: true, because: `the manifest grant names another bucket (${c.prefix}) than its chunks' (${runPrefix})` };
  const ep = epochProblem(data, [c.upload.key], epoch, 'the manifest grant');
  if (ep) return Object.assign({ ok: false, because: ep }, otherEpochOf(data, epoch));
  return { ok: true, expiresAtMs, lifetimeMs: c.expiresS * 1000, upload: Object.assign(c.upload, { retainMs: c.retainMs }) };
}

/* #5744: the coordinator files every object under the member's CURRENT key epoch (<org>/<account>/<epoch>/...), chosen
   per request, and a member who lost their key moves to the next one. Bytes sealed under one epoch's member key and
   filed under another's would be opened by a reviewer with the wrong key, so when the caller names the epoch it sealed
   under (opts.epoch), a grant whose answer or key names another is refused before anything is sent. */
const EPOCH_ID = /^[1-9][0-9]{0,15}$/;
/* Whether a context's epoch is one a grant can name (backupkeys allows any context id; the coordinator's are integers). */
const isKeyEpoch = (e) => (typeof e === 'string' || typeof e === 'number') && EPOCH_ID.test(String(e));
/* The caller's opts.epoch as a context id ('1'), null when it gives none, or undefined when it gives one we cannot use. */
function sealedEpoch(o) {
  if (o.epoch === undefined || o.epoch === null) return null;
  return isKeyEpoch(o.epoch) ? String(o.epoch) : undefined;
}
function epochProblem(data, keys, epoch, label) {
  if (epoch === null || epoch === undefined) return null;
  if (!Number.isInteger(data.epoch) || String(data.epoch) !== epoch) return `${label} names key epoch ${JSON.stringify(data.epoch)}, not ${epoch}, the epoch these bytes were sealed under; nothing was sent`;
  const off = keys.find((k) => String(k).split('/')[2] !== epoch);
  if (off !== undefined) return `${label}'s key ${off} is not under key epoch ${epoch}, the epoch these bytes were sealed under; nothing was sent`;
  return null;
}

/* { otherEpoch } when a grant's ANSWER names another key epoch than the one sealed under: the member's current epoch has
   moved (the job reads that as this computer's key being stale, kosmos#5744). Only an integer the coordinator could
   name; a key path under another epoch with a matching answer is a malformed grant, not a moved member, and gives {}. */
function otherEpochOf(data, epoch) {
  return epoch && isKeyEpoch(data && data.epoch) && Number.isSafeInteger(data.epoch) && String(data.epoch) !== epoch ? { otherEpoch: data.epoch } : {};
}

/* A key's <org>/<account> (its first two segments), or null when it has fewer than three non-empty leading ones. */
function ownerOf(key) {
  const parts = String(key).split('/');
  return parts.length >= 3 && parts[0] && parts[1] && parts[2] ? `${parts[0]}/${parts[1]}` : null;
}

/* Upload one sealed manifest. deps as uploadChunks, plus deps.memoryAt(point), tests only: called synchronously at
   'upload-before-ask', a synchronous throw from it ignored, the hook synchronous (kosmos#10544 c3a3).
   opts (both required):
     bucket   the bucket path its chunks are under (uploadChunks' `bucket`); the manifest goes there too
     chunks   every chunk it names, as [{ key, lockedUntilMs }] (for this run's chunks, uploadChunks' keys and
              lockedUntil; for chunks stored by an earlier run, the caller's record), at least one, all under one
              <org>/<account> key path (the manifest's own key must be under it too). From these the
              uploader takes the EARLIEST lock end itself (a manifest locked past it would name chunks that can be
              gone) and the keys (a manifest grant naming one is refused, since a 412 on it would read as the
              manifest stored). The lock check refuses before the grant when THIS MAC'S clock already shows it,
              which errs toward refusing when that clock runs fast; else as the grant arrives, its allowance spent,
              before any byte is sent.
   Plus snapshot (kosmos#7118), the snapshot id the manifest is sealed under (its context's `snapshot`): sent with the
   grant so the coordinator keeps it, since nobody but this Mac could open the manifest without it (the id is the time
   and 4 random bytes). Optional; one that is not a context id (backupformat CTX_ID_RE) is refused before any grant.
   Plus poolCount (kosmos#10544 slice b3): how many DISTINCT pool chunks this snapshot lists, 0 to 1,000,000; sent as
   pool_count when above 0, so the walk must pass it for any pool manifest: without it the relay keeps no list for this
   manifest and every /manifest-pool batch is refused (backup_bad_hash) after the manifest is stored. A hand-over pack
   takes none.
   Plus epoch, as uploadChunks (the manifest's own key must be under it; the chunks it names may be under an earlier
   one), and putTimeoutMs, as uploadChunks; by default one PUT may take a minute plus its bytes at 16 KB/s, so a black-holed
   PUT of a 192 MiB manifest holds the call about 3.5 hours before it ends retryLater. The bytes are copied on entry,
   so a caller reusing its buffer meanwhile cannot change what is sent. Resolves { ok: true, key, sha256,
   lockedUntilMs } or { ok: false, because, code?, status?, retryLater?, unsure?, outlastsChunks?, grantSpent?, otherEpoch? }, unsure being
   [{ key }] when a write may have landed. Three states of grantSpent: true on every refusal made after a grant
   answered (its allowance is spent; a manifest's hash is recorded); false on every refusal made before a grant was
   asked for; absent when the grant request itself failed or was refused (no answer, a refusal, an error), which
   may still have spent a grant (the coordinator takes the allowance before it answers, so a lost answer can cost
   one). Never throws.
   outlastsChunks is NOT a retry-later: the caller must upload the old chunks again first, never retry the same call.
   A backup must therefore finish (manifest included) in the period its chunks were granted in, or its chunks must be
   granted on that period's last day: the coordinator moves only last-day grants to the next period's date, so a
   manifest after Monday 00:00 UTC naming earlier chunks is refused, and those chunks must be uploaded again.
   It comes with grantSpent: false when refused before any grant (this Mac's clock already showed it), or true when
   refused as the grant arrived: that spent one of the period's 50 manifest grants and left the coordinator a
   recorded hash that was never stored.
   The PUT is retried and classified exactly as a chunk's: the same url until the grant runs out, a 412 counted as
   stored only after an attempt that may have written it, a new grant only when one ran out cleanly. */
async function uploadManifest(deps, bytes, opts) {
  // What has happened so far, for an unexpected throw: a grant answered (its allowance spent), and the key of an
  // upload whose write may have landed, so the caller is never told less than the inner code knew.
  const st = { asked: false, granted: false, unsureKey: null };
  try {
    return await uploadManifestInner(deps, bytes, opts || {}, st);
  } catch (err) {
    return Object.assign({ ok: false, because: `the manifest uploader failed: ${(err && err.message) || err}` },
      st.granted ? { grantSpent: true } : st.asked ? {} : { grantSpent: false }, st.unsureKey ? { unsure: [{ key: st.unsureKey }] } : {});
  }
}
async function uploadManifestInner(deps, bytes, o, st) {
  if (!deps || typeof deps.macRequest !== 'function') return { ok: false, grantSpent: false, because: 'no signed-request function' };
  const fetchFn = deps.fetch || globalThis.fetch;
  if (typeof fetchFn !== 'function') return { ok: false, grantSpent: false, because: 'no fetch here' };
  const now = deps.now || Date.now;
  const sleep = deps.sleep || ((ms) => new Promise((r) => setTimeout(r, ms)));
  if (!Buffer.isBuffer(bytes)) return { ok: false, grantSpent: false, because: 'the manifest is not bytes' };
  // Our own copy: what is hashed is what is sent, whatever the caller does meanwhile (at the 192 MiB ceiling, a second
  // 192 MiB held for the call; a walker that wants less should keep manifests small).
  bytes = Buffer.from(bytes);
  if (bytes.length < MIN_OBJECT || bytes.length > MAX_MANIFEST) return { ok: false, grantSpent: false, because: `the manifest is ${bytes.length} bytes, outside ${MIN_OBJECT} to ${MAX_MANIFEST}` };
  if (typeof o.bucket !== 'string' || !o.bucket) return { ok: false, grantSpent: false, because: "no bucket for the manifest (its chunks' bucket path)" };
  const epoch = sealedEpoch(o);
  if (epoch === undefined) return { ok: false, grantSpent: false, because: `the key epoch given (${JSON.stringify(o.epoch)}) is not an epoch` };
  const ho = handoverOf(o);
  if (ho === null) return { ok: false, grantSpent: false, because: 'the hand-over given is not { id, prefix } with prefix handover/<org>/<id>/' };
  if (ho && epoch !== null) return { ok: false, grantSpent: false, because: 'a hand-over pack has no key epoch' };
  // The shape uploadChunks returns, host/ or host/bucket/ with the host in lower case (a URL's host always is) and no
  // port (checkOne refuses one on S3; only a local bucket has one: the test seam's, or a throwaway
  // coordinator's on this Mac, kosmos#8529), checked before any grant: anything
  // else would be refused only after a grant had been spent on it.
  if (!((httpForTests || localBucketOk(o.bucket)) ? /^[a-z0-9.:-]+\/([^/]+\/)?$/ : /^[a-z0-9.-]+\/([^/]+\/)?$/).test(o.bucket)) return { ok: false, grantSpent: false, because: `the manifest's bucket (${o.bucket}) is not a bucket path as uploadChunks returns it (host/ or host/bucket/)` };
  // Every chunk it names, as { key, lockedUntilMs }: not a string, and not a Map (uploadChunks' keys Map iterates
  // [name, key] pairs). From them: the keys this call must not write, and the earliest lock end.
  const list = o.chunks;
  if (list == null || typeof list[Symbol.iterator] !== 'function' || typeof list === 'string' || list instanceof Map) return { ok: false, grantSpent: false, because: "no list of the manifest's chunks" };
  // Every key this call must not write: the chunks' and each earlier manifest grant's. The 412 rule rests on a key
  // being this upload's alone, as in uploadChunks.
  const avoid = new Set();
  let floor = Infinity;
  for (const c of list) {
    if (!c || typeof c !== 'object' || typeof c.key !== 'string' || !c.key) return { ok: false, grantSpent: false, because: "the manifest's chunks are not all { key, lockedUntilMs }" };
    // A hand-over's chunks were stored unlocked (uploadChunks gives them a null lock end) and under its prefix; there is
    // no lock floor to keep.
    if (ho) {
      if (c.lockedUntilMs !== null) return { ok: false, grantSpent: false, because: `the manifest's chunk ${c.key} has a lock end, which no hand-over chunk has` };
      const kp = handoverKeyProblem(c.key, ho);
      if (kp) return { ok: false, grantSpent: false, because: `the manifest's chunk: ${kp}` };
      avoid.add(c.key);
      continue;
    }
    if (typeof c.lockedUntilMs !== 'number' || !Number.isFinite(c.lockedUntilMs)) return { ok: false, grantSpent: false, because: `no lock end for the manifest's chunk ${c.key}` };
    // No real lock ends later than its grant's signed time plus LOCK_MAX_MS, and that grant was made in the past (an
    // hour of clock tolerance, as clockSkew): a later value is the wrong unit or never a lock date, and it would raise
    // the floor until the outlast check could not fire.
    // And none is before 2020 (the product did not exist): a value that small is seconds, not milliseconds, and would
    // otherwise read as chunks long gone.
    if (c.lockedUntilMs < Date.UTC(2020, 0, 1)) return { ok: false, grantSpent: false, because: `the lock end given for the manifest's chunk ${c.key} (${c.lockedUntilMs}) is before 2020: not a lock date in milliseconds` };
    if (c.lockedUntilMs > now() + LOCK_MAX_MS + 60 * 60 * 1000) return { ok: false, grantSpent: false, because: `the lock end given for the manifest's chunk ${c.key} (${c.lockedUntilMs}) is later than any lock a grant can set: not a lock date in milliseconds` };
    avoid.add(c.key);
    floor = Math.min(floor, c.lockedUntilMs);
  }
  if (!avoid.size) return { ok: false, grantSpent: false, because: 'a manifest must name at least one chunk' };
  const chunkKeys = new Set(avoid);   // the chunks' keys alone (avoid grows with each manifest grant below)
  // Every key the coordinator builds is <org>/<account>/<epoch>/<period>/<random>, from the authenticated member. The
  // chunks must share one <org>/<account>, and the manifest's key must too (checked as it arrives): a coordinator bug
  // cannot file this member's manifest under another member's path. (Not the epoch or period: a manifest may name
  // chunks from the period before.)
  const owners = new Set([...avoid].map(ownerOf));
  if (!ho && (owners.has(null) || owners.size !== 1)) return { ok: false, grantSpent: false, because: "the manifest's chunk keys are not all under one <org>/<account> path" };
  const owner = [...owners][0];
  // No clock margin here (deliberately; see the plan): one would refuse every correct manifest in a period's last hour.
  // The residual is a Mac clock slightly behind the coordinator's at Monday 00:00 UTC, refused after the grant instead.
  // Strictly less: a correct manifest's lock is period_end + 30 d + the window with period_end after now, so a floor
  // equal to now + 30 d + the window cannot belong to one, and the exact check after the grant decides it.
  if (!ho && floor < now() + MANIFEST_LOCK_FLOOR_MS + GRANT_WINDOW_MS) return { ok: false, outlastsChunks: true, grantSpent: false, because: `a manifest granted now stays locked past ${new Date(floor).toISOString()}, when the earliest chunk it names may be gone; upload those chunks again first` };
  const timeoutMs = Number.isFinite(o.putTimeoutMs) && o.putTimeoutMs > 0 ? o.putTimeoutMs : putTimeoutFor(bytes.length, 1);
  const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
  // kosmos#7118: the context's snapshot id travels with the grant (the coordinator keeps it for whoever opens the
  // manifest). Checked by the context's own rule, before anything is asked or spent.
  // A hand-over's coordinator keeps no snapshot id (the successor reads the context from the sealed manifest).
  const snapshot = ho ? undefined : o.snapshot;
  // kosmos#10544 slice b3: how many distinct pool chunks this snapshot lists (sent as pool_count only when more than 0;
  // absent or 0 is today's form). A hand-over pack has none.
  const poolCount = o.poolCount === undefined || o.poolCount === null ? 0 : o.poolCount;
  if (!Number.isSafeInteger(poolCount) || poolCount < 0 || poolCount > MAX_POOL_PER_MANIFEST) return { ok: false, grantSpent: false, because: `the pool count given (${JSON.stringify(o.poolCount)}) is not 0 to ${MAX_POOL_PER_MANIFEST}` };
  if (ho && poolCount > 0) return { ok: false, grantSpent: false, because: 'a hand-over pack lists no pool chunks' };
  if (snapshot !== undefined && (typeof snapshot !== 'string' || !SNAPSHOT_ID_RE.test(snapshot))) {
    return { ok: false, grantSpent: false, because: 'the snapshot id is not a manifest context id' };
  }
  // Tests only (kosmos#10544 c3a3, section 8's M2): the copy and the key sets are held here, before the first await.
  if (typeof deps.memoryAt === 'function') { try { deps.memoryAt('upload-before-ask'); } catch { /* a reading never stops the run */ } }
  for (let grants = 0; grants <= MAX_REGRANTS; grants++) {
    const asked = now();
    st.asked = true;
    // kosmos#12032: counted BEFORE the request is sent, since the coordinator charges each grant one of the period's 50.
    if (typeof deps.onManifestAsk === 'function') { try { deps.onManifestAsk(); } catch { /* counting never stops the run */ } }
    // A hand-over's route takes the digest as standard base64 (it goes into the signed x-amz-checksum-sha256 header):
    // kosmos-relay coordinator/src/handover.rs mac_manifest refuses anything but b64_32 (handover_bad_hash).
    const g = await askSigned(deps.macRequest, ho ? HANDOVER_MANIFEST_ROUTE : MANIFEST_ROUTE,
      () => (ho ? { id: ho.id, sha256: sha256b64(bytes), size: bytes.length, nonce: freshNonce() }
        : Object.assign({ sha256, size: bytes.length }, snapshot !== undefined ? { snapshot } : {}, poolCount > 0 ? { pool_count: poolCount } : {}, { nonce: freshNonce() })),
      (d) => parseManifestGrant(d, bytes, o.bucket, epoch, snapshot, ho));
    // kosmos#10544 c3a1 (plan poolseal-10544 section 3, D3): a first attempt refused as replayed may have been charged as
    // well as its retry, so one counted ask can cost the relay two. Told to a caller that asks (the pool phase charges
    // the size again); the ask count above is not touched, and no weekly or hand-over caller passes it.
    if (typeof deps.onManifestReplay === 'function' && (g.replayed === true || (g.out && g.out.reached === true))) {
      try { deps.onManifestReplay(); } catch { /* counting never stops the run */ }
    }
    const earlier = st.granted;   // a grant answered before THIS request (read before this one's answer is counted)
    if (g.out && g.out.grantSpent) st.granted = true;
    // A re-grant request that fails still follows a grant that answered: that one's allowance is spent.
    if (!g.ok) return Object.assign({ ok: false }, g.out, earlier ? { grantSpent: true, because: `an earlier manifest grant ran out with nothing stored, then ${g.out.because}` } : {});
    st.granted = true;
    const skew = clockSkew(now(), g.expiresAtMs);
    if (skew) return { ok: false, because: skew, grantSpent: true };
    const up = g.upload;
    // kosmos#8710: a hand-over's manifest has ONE key, <prefix>manifest, and the coordinator grants that same key again
    // for the same hash and size when an upload lapsed (handover.rs mac_manifest). It is unlocked and write-once
    // (If-None-Match), so a re-grant of it is the retry, never a second manifest: allowed, and nothing else is.
    const handoverManifestKey = ho ? `${ho.prefix}manifest` : null;
    if (ho ? (up.key !== handoverManifestKey || chunkKeys.has(up.key)) : avoid.has(up.key)) return { ok: false, grantSpent: true, because: 'the manifest grant names a key it must not write (a chunk key, or a key an earlier manifest grant gave); nothing was sent (this grant\'s allowance is spent)' };
    avoid.add(up.key);
    if (!ho && ownerOf(up.key) !== owner) return { ok: false, grantSpent: true, because: `the manifest grant's key is not under its chunks' path (${owner}/); nothing was sent (this grant's allowance is spent)` };
    if (!ho && up.retainMs > floor) return { ok: false, outlastsChunks: true, grantSpent: true, because: `the manifest grant locks until ${new Date(up.retainMs).toISOString()}, past the earliest chunk it names (${new Date(floor).toISOString()}); nothing was sent (this grant's allowance is spent)` };
    const deadline = asked + g.lifetimeMs - 10 * 1000;
    // reached: an attempt on this grant got past connecting (S3 answered, or the request may have left). Until then,
    // S3 has seen nothing from this grant, so its first answer being "expired" is the clock case below.
    let troubled = false, preOnly = false, cleanRanOut = false, reached = false;
    for (let attempt = 0; ; attempt++) {
      // Out of time when no attempt on this grant got past connecting: the bucket cannot be reached, and a new grant
      // could not reach it either, so no re-grant (below). If one did reach it (say S3 answered "committed nothing"),
      // a connect failure was passing and a new grant is asked for. Unlike S3 answering "expired" (next arm).
      if (deadline - now() <= 0) {
        // Out of time before a single attempt: the grant's answer itself took its whole life, so a new grant would be
        // as slow. Stop rather than spend another of the period's 50 manifest grants. (The chunk worker re-grants
        // here; its allowance is 200,000 a week, and that path is reviewed separately.)
        if (attempt === 0) return { ok: false, retryLater: true, grantSpent: true, because: 'the manifest grant ran out before a single upload attempt (its answer was too slow); try again later' };
        cleanRanOut = !troubled && !(preOnly && !reached); break;
      }
      const r = await putOne(fetchFn, up, bytes, troubled, timeoutMs);
      if (r.kind === 'stored' || r.kind === 'present') return { ok: true, key: up.key, sha256, lockedUntilMs: up.retainMs };
      if (r.kind === 'expired') {
        // S3 checks expiry when a request ARRIVES, and a PUT is only started before the deadline: "expired" on the
        // first attempt that REACHED S3 (earlier ones only failed to connect) means S3's clock and the coordinator's disagree by more than the window. A new grant would hit
        // the same wall (and the chunk worker, at 200,000 grants a week, may re-grant; manifests are 50).
        if (!reached) return { ok: false, retryLater: true, grantSpent: true, because: 'S3 said the manifest grant had expired on the first attempt that reached it: its clock and the coordinator\'s disagree; try again later' };
        cleanRanOut = !troubled; break;
      }
      // kosmos#8738: httpStatus, so a hand-over sender sending a kept manifest again can tell a 412 (already there) apart.
      if (r.kind === 'refused') return Object.assign({ ok: false, grantSpent: true, httpStatus: r.status || null, because: `the bucket refused the manifest (${r.status ? 'HTTP ' + r.status : 'locally'}${r.code ? ' ' + r.code : ''}); a new grant would not change that` }, troubled ? { unsure: [{ key: up.key }] } : {});
      // The chunk worker in uploadInner carries the same rules: change both together.
      if (r.preconnect) { preOnly = true; } else { reached = true; if (!r.nothingCommitted) { troubled = true; st.unsureKey = up.key; } }
      await sleep(Math.min(BACKOFF_MAX_MS, 500 * 2 ** attempt) * (0.5 + Math.random() / 2));
    }
    // A write that may have landed is never followed by a new grant (a second locked manifest): try again later.
    if (troubled) return { ok: false, retryLater: true, grantSpent: true, because: 'the manifest met bucket or network trouble until its grant expired; try again later', unsure: [{ key: up.key }] };
    if (!cleanRanOut) return { ok: false, retryLater: true, grantSpent: true, because: 'the bucket could not be reached before the manifest grant ran out; try again later' };
  }
  return { ok: false, retryLater: true, grantSpent: true, because: `${MAX_REGRANTS + 1} manifest grants in a row ran out before it was stored; try again later` };
}

/* Run fn over items with at most n at once. If one throws, no worker starts another item, every worker in flight is
   awaited, and only then is the first error thrown: nothing keeps uploading after the caller has its result. */
async function eachLimited(items, n, fn) {
  let next = 0, failed = null;
  const worker = async () => {
    while (!failed && next < items.length) {
      const i = next++;
      try { await fn(items[i]); } catch (err) { failed = failed || { err }; }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(n, items.length)) }, worker));
  if (failed) throw failed.err;
}

module.exports = { MANIFEST_POOL_ROUTE, MAX_POOL_BATCH, MAX_POOL_PER_MANIFEST, poolBatchesOf, poolListsUsedUp, parseManifestPool, askManifestPool, EXTEND_ROUTE, retentionXml, parseExtend, askExtend, putRetention, POOL_HEAD_ROUTE, poolGrantBody, parsePoolGrant, askPoolGrant, putPool, parsePoolHead, askPoolHead, headPool, headProves, storedMatches, allowHttpForTests, GRANT_ROUTE, MANIFEST_ROUTE, HANDOVER_GRANT_ROUTE, HANDOVER_MANIFEST_ROUTE, MAX_PER_GRANT, MIN_OBJECT, MAX_OBJECT, MAX_MANIFEST, MAX_REGRANTS, INITIAL_BATCH, BACKOFF_MAX_MS, grantBody, refusalOf, refusalOfAnswer, expiryMs, parseGrant, parseManifestGrant, putOne, uploadChunks, uploadManifest, isKeyEpoch };
