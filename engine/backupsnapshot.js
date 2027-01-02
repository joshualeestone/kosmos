'use strict';
require('./sourcehash').record(__filename);   // kosmos#10544 c2b: this file decides stored bytes (scan rules hash)
/**
 * kosmos#5535 (E0.6) build-order step 3: the snapshot walker. One snapshot of a work Kosmos, composed from the
 * reviewed parts on main:
 *   engine/backupscan.js    what may leave (path deny-list, content scan with redaction, the real-path check)
 *   engine/backupformat.js  content-defined chunks, sealed and named; the manifest, sealed and signed
 *   engine/backupupload.js  the chunk uploader and the manifest uploader
 *
 * Order, and why: files are walked, decided and chunked one at a time; sealed chunks the period does not hold yet are
 * uploaded in bounded batches; the manifest is sealed and uploaded LAST. A snapshot without a manifest is incomplete
 * and ignored (design v1 section 4), so a crash or a refused grant never leaves one that looks whole.
 *
 * The period: chunks are named with the period's naming key BEFORE any grant, so ctx.period must be the period the
 * coordinator will grant in (periodOf, its period_of). Every granted chunk key carries its period
 * (<org>/<account>/<epoch>/<period>/<random>), and so must every index entry; a key from another period stops the
 * run. The manifest is granted only inside ctx.period too, so its key, the coordinator's record of it and its sealed
 * context always name the same period (a run that crosses Monday 00:00 UTC stops as newPeriod and starts again).
 *
 * What is read, and how:
 *  - The deny-list (backupscan pathDecision) is applied BEFORE anything is opened: a denied folder (.git, .ssh,
 *    secrets/ ...) is pruned during the walk and recorded once; a denied file is recorded without being read.
 *  - Hard links are never read (a file with more than one name): a hard-linked tree, such as a pnpm node_modules, is
 *    never backed up, and each such file is named in `skipped`.
 *  - Links are never followed (a followed link needs a check-then-read, and a folder link can loop): each is
 *    recorded as skipped.
 *  - A file is opened once, without following a final link and without blocking (a FIFO swapped in cannot hang the
 *    run), and the open descriptor must be a regular file with the device and inode the walk saw. (O_NOFOLLOW,
 *    O_NONBLOCK and O_NOCTTY are POSIX: where the platform lacks them, as on Windows, they are 0, and the device,
 *    inode and real-path checks below are what holds.) Its real path is then checked (inside the work Kosmos, naming
 *    the same inode, and the deny-list again on it), and at most maxFile + 1 bytes are read.
 *    KNOWN RESIDUAL: only the FINAL path component is pinned. Node has no openat or F_GETPATH, so every check resolves
 *    the folders again; a process running as this person that keeps swapping a folder inside the work Kosmos for a link
 *    and back can, with timing luck, have a file from outside read. Such a process can already read those files itself,
 *    and the content scan still runs on what is read.
 *
 * Memory: sealed chunks wait in batches of at most batchBytes; one file is read whole and scanned in one call
 * (backupscan works on one buffer), so the per-file peak is set by the two caps (see MAX_FILE): about 300 MB resident
 * at either measured ceiling.
 *
 * Results stay on this Mac. `because` is a sentence for the person or the log here: the walker's own are fixed text (an
 * unexpected error gives only its code, never its message, which can carry paths), and an uploader's refusal is passed
 * on as the uploader wrote it (its own reviewed sentences). Names in the manifest are checked for credential kinds
 * secretmask names; a generic long token used as a name (secretmask's long_token, which fires on ordinary long names
 * too) is not masked, a known residual.
 *
 * Not here: key storage (the member public key, the naming key and the device key are inputs), persisting the period
 * index (the caller keeps it: `added` is returned on every result, failed or not), the schedule and freshness.
 */
const crypto = require('crypto');
const nodeFs = require('fs');
const path = require('path');
const { CDC, chunkBuffer, chunkName, sealNamedChunk, sealedSizeOf, sealManifest, memberProof, checkBackupContext } = require('./backupformat');
const { scanFile, pathDecision, insideWorkKosmos } = require('./backupscan');
const { uploadChunks, uploadManifest, MAX_MANIFEST, isKeyEpoch, MAX_REGRANTS, MAX_POOL_PER_MANIFEST, poolListsUsedUp } = require('./backupupload');
const { pathProblem, collisionKey, collidingPaths } = require('./backuprestore');
const { mask, knownSecretsTag, knownSetBuilds } = require('./secretmask');
const { scanKeyOf, predictFiles } = require('./backuppoolpredict');   // kosmos#10544 c2b: the one scan key, shared with the prediction
// kosmos#10544 c2c (plan poolmode-10544 section 11): pool mode's walk and extend pass. Neither loads the name table module.
const { storeBatch } = require('./backuppoolwalk');
const { extendPass, shortNamesOf, roomLeft, calleeEnd, POOL_PASS_ENDS, POOL_LIST_ENDS, STATE_CODES } = require('./backuppoolextend');
// kosmos#10544 c3a2 (plan poolseal-10544 sections 5 and 6): the pool manifest's list, sent after the manifest is stored.
const { sendPoolList } = require('./backuppoollist');
const { scanRulesHash } = require('./sourcehash');
/* kosmos#10544 c2b: git's racy-clean margin. A stat entry is written only when the file's mtime and ctime are both at
   least this long before its read began, so a file written within a 2 s mtime granularity of the read is never cached
   as unchanged (plan poolwire-10544 section 3, D6). */
const RACY_MARGIN_MS = 2000;
const { namingKeyId: namingKeyIdOf } = require('./backupkeys');
/* A name holding something shaped like a credential (names were never checked, so a file named after a
   pasted token put it in the manifest). secretmask on each segment, specific kinds only: its generic long_token fires
   on ordinary long names (measured: 271 of 8,146 real paths), the specific kinds on 1 (an "xai" in a plan name).
   Returns the name with those parts masked, or null when nothing fired. */
function nameMasked(name) {
  const m = mask(name);
  return m.fired.some((f) => f.kind !== 'long_token') ? m.text : null;
}

const FORMAT = 1;
// A file is read whole to be scanned (backupscan works on one buffer), so a bigger one is skipped, and says so.
// Measured (review 39), backupscan.scanFile on this Mac: a 66 MB real binary (photos) 235 ms and 290 MB resident; text
// is far dearer: 3 MB 202 ms and 300 MB, 7 MB 1.5 s and about 1 GB, 14 MB 2.5 s and 1.5 GB (secretmask over the whole
// text), in one synchronous call the walker cannot interrupt. So two caps: 64 MB for a file, 4 MB for one that looks
// like text. A file over either is skipped and named, never scanned.
const MAX_FILE = 64 * 1024 * 1024;
const MAX_TEXT = 4 * 1024 * 1024;
/* Looks like text to the scanner: no NUL in the first 8 KiB (UTF-8 and the like), or UTF-16 (a BOM, or every other byte
   NUL), which backupscan decodes and scans as text. A cheap stand-in for the scanner's own decision: a binary with no
   early NUL is capped as text, which only skips it (the safe side). */
function looksLikeText(buf) {
  const head = buf.subarray(0, 8192);
  if (head.length >= 2 && ((head[0] === 0xff && head[1] === 0xfe) || (head[0] === 0xfe && head[1] === 0xff))) return true;
  if (!head.includes(0)) return true;
  let zerosOdd = 0, zerosEven = 0;
  for (let i = 0; i < Math.min(head.length, 512); i++) if (head[i] === 0) { if (i % 2) zerosOdd++; else zerosEven++; }
  const half = Math.min(head.length, 512) / 2;
  return zerosOdd >= half * 0.9 || zerosEven >= half * 0.9;
}
// Sealed chunk bytes held before a batch is uploaded.
const BATCH_BYTES = 64 * 1024 * 1024;
// Restore's own default ceiling on entries (engine/backuprestore.js MAX_FILES).
const MAX_FILES = 500000;
// The manifest's JSON must fit a ceiling after framing and padding (Padme adds at most about 12%): a company's here.
const COMPANY_MANIFEST_OBJECT = 64 * 1024 * 1024;
const MANIFEST_JSON_BUDGET = Math.floor(COMPANY_MANIFEST_OBJECT * 0.8);
// kosmos#7404: a plan's manifest may be larger, to the coordinator's ceiling. Measured on generated manifests of real
// name and key lengths: 286 bytes a chunk, so the top of the chart (about 477,000 chunks) is 130 MiB of JSON.
const PLAN_MANIFEST_JSON_BUDGET = Math.floor(MAX_MANIFEST * 0.8);
const MAX_SKIPPED = 100000;
// Named to the person (kosmos#7404), newest first: a read-time skip (a film, an archive) is what they want to see, and a
// walk-time one (a link) comes earlier. Past MAX_SKIPPED, the newest that were kept. `skipped` is the whole count.
// 200 is a guess at what a person reads.
const SKIPS_REPORTED = 200;
const MAX_DEPTH = 256;
const SPLIT_WINDOW = 8;   // segments joined when looking for a credential split across folder names
// The clock skew tolerated between this Mac and the coordinator, as backupupload's clock check does (an hour): within it
// of a Monday, the context may name either neighbouring period, since the coordinator's clock decides the grant's.
const SKEW_MS = 60 * 60 * 1000;
const periodsNear = (t) => new Set([periodOf(t - SKEW_MS), periodOf(t), periodOf(t + SKEW_MS)]);
// The coordinator's allowance per member per weekly period (docs/coordinator-api.md "Allowances"): chunk objects and
// bytes, spent at grant time. A snapshot that could pass either is refused before it spends any.
// The bound is cautious (chunks at the 256 KiB minimum, redaction doubling every file), so it refuses at roughly 25 GB
// of files by that arithmetic (an estimate, not measured), though real chunks average 1 MiB; the refusal says so.
const CHUNK_ALLOWANCE = 200000, BYTE_ALLOWANCE = 64 * 2 ** 30;
// A sealed chunk object at most: the chunk, Padme padding (at most about 12%, here 13%), framing; never below the floor.
const sealedMax = (n) => Math.max(4148, Math.ceil(n * 1.13) + 4096);
const DAY_MS = 24 * 60 * 60 * 1000;
const WEEK_MS = 7 * DAY_MS;
const MONDAY_EPOCH = Date.UTC(1970, 0, 5);   // the first Monday 00:00 UTC after the Unix epoch
const CHUNK_NAME_LEN = 64;
// The longest object key the walker accepts (the coordinator's are about 140: two ids, epoch, period, two 32-hex ids).
const MAX_KEY_LEN = 256;
// kosmos#7404: a personal backup's plan, sold in GB of files. Its objects mirror the coordinator's member_caps: this many
// a GB, never fewer than a company's allowance.
const PLAN_BYTES_PER_GB = 1e9, PLAN_OBJECTS_PER_GB = 1200;
// What a plan's run expects, in place of the worst case, which is about ten times this and would hold every plan near
// 20 GB: chunks at the format's average, and keys at the coordinator's length. PLAN_FILE_BYTES is a file's own manifest
// entry past its path, an estimate.
const PLAN_KEY_LEN = 140, PLAN_FILE_BYTES = 200;
// Batches between a plan's checkpoints (about 16 GB): a first backup of hundreds of GB takes days, and a killed run must
// keep what it stored, or the retry spends the week's allowance on the same chunks.
const CHECKPOINT_BATCHES = 256;
// The bounds backupupload.uploadManifest puts on a chunk's lock end (its LOCK_MAX_MS, plus an hour), checked here up front.
const LOCK_FLOOR_MS = Date.UTC(2020, 0, 1), LOCK_MAX_MS = 39 * 86400 * 1000;
const ownerOf = (key) => key.split('/').slice(0, 2).join('/');
/* kosmos#10544 c2c (plan poolmode-10544): pool mode. A re-gate is local arithmetic over the answer it is given, so it is
   given POOL_HOOK_MS; the gate is given what is left before input.pool.deadlineMs, which may be at most
   POOL_DEADLINE_AHEAD_MS past the run's first clock reading. Past the refusals every pool answer's sentence is
   POOL_FALL_BACK (the callee's own, which can name a pool name, is kept in pool.because), and only POOL_TOP_KEYS stay at
   the top of the answer: every other key moves under pool, so no pool ending drives a weekly behaviour, except
   precheck, complete and unchanged (poolAnswer). */
const POOL_HOOK_MS = 2 * 60 * 1000;
const POOL_DEADLINE_AHEAD_MS = 15 * 60 * 1000;
const POOL_FALL_BACK = 'the backup could not use the shared store this time, so it runs the usual way';
// chargedPeriod (kosmos#10544 c3a2, D5): the week the relay charged a manifest request moves the run's count there, pool or weekly.
const POOL_TOP_KEYS = new Set(['ok', 'because', 'added', 'bucket', 'manifestAsks', 'askedAt', 'statEntries', 'statEntriesDropped', 'pool', 'chargedPeriod']);
// setTimeout turns a longer delay into 1 ms. A guard only: the far-deadline refusal keeps the gate's delay under 15 minutes.
const TIMER_MAX_MS = 2147483647;
// The ends each pool callee may answer (plan poolmode-10544 section 2); any other reads as weekly. POOL_PASS_ENDS and
// calleeEnd live in backuppoolextend.js (kosmos#10544 c3a1), shared with the list's forced pass.
const POOL_WALK_ENDS = new Set(['weekly', 'access', 'breaker', 'rotate', 'budget', 'newPeriod', 'moved', 'poolOff', 'member']);
// A pool batch is flushed at POOL_BATCH_ITEMS items as well as at batchBytes: an all-free tree holds no sealed bytes.
const POOL_BATCH_ITEMS = 10000;
const poolCount = (v) => Number.isSafeInteger(v) && v >= 0;
const poolPair = (x) => !!x && typeof x === 'object' && poolCount(x.objects) && poolCount(x.bytes);
const fullFigure = (x) => !!x && typeof x === 'object' && Number.isSafeInteger(x.objects) && Number.isSafeInteger(x.bytes);
const pairCopy = (x) => ({ objects: x.objects, bytes: x.bytes });
/* A hook's answer copied first, each field read once, so what is validated is what is used (a getter cannot answer one
   value to the check and another to the run). Null for a non-object or a copy that throws. Only the gate's remaining
   is read: a re-gate's is ignored (section 6). */
function answerCopy(v, isGate) {
  if (!v || typeof v !== 'object') return null;
  try {
    const c = { go: v.go };
    for (const f of isGate ? ['worstCase', 'weeklyCost', 'remaining'] : ['worstCase', 'weeklyCost']) { const x = v[f]; c[f] = x && typeof x === 'object' ? pairCopy(x) : x; }
    return c;
  } catch { return null; }
}
/* A hook raced against a real timer: { value }, { threw: true } or { timedOut: true }. A hook that settles after its race
   was lost is ignored. */
async function raceHook(call, ms) {
  let timer = null;
  const late = new Promise((resolve) => { timer = setTimeout(() => resolve({ timedOut: true }), ms); });
  let answer;
  try { answer = Promise.resolve(call()).then((value) => ({ value }), () => ({ threw: true })); } catch { answer = Promise.resolve({ threw: true }); }
  try { return await Promise.race([answer, late]); } finally { clearTimeout(timer); }
}
/* A pool chunk's key, as the relay builds it (kosmos-relay backuppool.rs pool_key): restore reads org and member from it. */
const poolKeyOf = (ctx, name) => `${ctx.org}/${ctx.member}/${ctx.epoch}/pool/${name}`;
// The manifest phase (kosmos#10544 c3a2, section 7) also calls setPending, setManifestNames, setStat and dropStat, so a
// table lacking one ends input before anything is sent.
const POOL_TABLE_METHODS = ['peek', 'statOf', 'entry', 'prove', 'demote', 'drop', 'addSeal', 'setAside', 'setPending', 'setManifestNames', 'setStat', 'dropStat'];
/* kosmos#10544 c3a2: the pool manifest phase's own stops before anything is asked (plan poolseal-10544 sections 2 to 4).
   TOO_MANY_POOL_WHY guards a seal: behind today's JSON budget it cannot fire in production (the budget ends such a walk
   first; MAX_FILES caps files, not chunk names), and it stays in case the budget ever grows. */
const TOO_MANY_POOL_WHY = 'the manifest would name more pool chunks than one manifest may';
const NO_BUCKET_WHY = 'no bucket is known for the pool manifest';
const MANIFEST_BYTES_WHY = 'the manifest grants would pass the running charge';
const POOL_ROOM_WHY = 'the relay has too little left for what this run may still spend and a weekly backup';
/* input.pool read once, at entry: its three fields (and the bucket's prefix) copied, so every later site reads the same
   values. Null for a non-object or one whose fields cannot be read. */
function pinOf(p) {
  try {   // Array.isArray throws on a revoked Proxy, so it is inside too
    if (!p || typeof p !== 'object' || Array.isArray(p)) return null;
    const b = p.bucket;
    // An object's prefix is read once, here; an array is no bucket holder, so it is given a prefix nothing accepts.
    const bucket = b && typeof b === 'object' ? (Array.isArray(b) ? { prefix: null } : { prefix: b.prefix }) : b;
    return { table: p.table, bucket, deadlineMs: p.deadlineMs };
  } catch { return null; }
}
/* Why pool mode refuses this input (plan poolmode-10544 section 1), or null. Read before anything is read or sent. */
function poolInputProblem(input, p, deps, ctx) {
  if (!p) return 'the pool input is not an object';
  const b = p.bucket;
  if (b !== null && !(b && typeof b === 'object' && typeof b.prefix === 'string' && b.prefix)) return 'the pool bucket is neither null nor { prefix }';
  if (input.poolNamingKey === undefined) return 'pool mode needs the pool naming key';
  // A hand-over is never pooled (kosmos#10544 c3b accepts lastSealed: plan poolunch-10544).
  if (input.handover !== undefined) return 'pool mode takes no hand-over';
  const t = p.table;
  let tableOk = false;
  try { tableOk = !!t && typeof t === 'object' && t.names instanceof Map && POOL_TABLE_METHODS.every((m) => typeof t[m] === 'function'); } catch { tableOk = false; }
  if (!tableOk) return 'the pool input holds no usable name table';
  if (typeof deps.poolGate !== 'function' || typeof deps.poolRegate !== 'function') return 'pool mode needs its gate and re-gate';
  if (!Number.isFinite(p.deadlineMs)) return 'the pool input names no deadline';
  // The pre-walk reserve charges MAX_KEY_LEN per object, so a longer pool key could break the manifest bound (D6).
  if (Buffer.byteLength(poolKeyOf(ctx, '0'.repeat(CHUNK_NAME_LEN))) > MAX_KEY_LEN) return `a pool key would be longer than ${MAX_KEY_LEN} characters`;
  return null;
}
/* What a callee's stop hands on to the pool field: its code, which move, and a new period's grant. `end` is the end the
   run answers (calleeEnd's), not the callee's own: an end read as weekly carries no move and no grant. */
function poolStopFields(x, end) {
  const o = {};
  if (x && x.code) o.code = x.code;
  if (end === 'moved' && x && (x.moved === 'epoch' || x.moved === 'bucket')) o.moved = x.moved;
  if (end === 'newPeriod') { o.newPeriod = true; if (typeof x.grantedPeriod === 'string') o.grantedPeriod = x.grantedPeriod; }
  return o;
}
/* The pool answer (plan poolmode-10544 section 2): the pool field merged over the run's pool state, the fixed sentence
   and the allowlist past the refusals (precheck, complete and unchanged exempt), and the internal fields never handed out. */
function poolAnswer(r, sp, threw) {
  const given = r.pool && typeof r.pool === 'object' ? r.pool : { end: threw ? 'threw' : 'failed', fallThrough: true, reason: 'failure' };
  const pool = Object.assign({}, given, { because: given.because !== undefined ? given.because : r.because });
  const out = {};
  // A complete pool run is a stored snapshot (c3a2, D9): its answer keeps the weekly ok shape, outside the allowlist,
  // and an unchanged one answers as the weekly unchanged one (c3b).
  const moveAll = sp.past && pool.end !== 'precheck' && pool.end !== 'complete' && pool.end !== 'unchanged';
  for (const [k, v] of Object.entries(r)) {
    if (k === 'pool') continue;
    // Under pool, the ending's own key (its code, end, reason) wins over a top-level one of the same name.
    if (moveAll && !POOL_TOP_KEYS.has(k)) { if (!(k in pool)) pool[k] = v; } else out[k] = v;
  }
  if (moveAll) out.because = POOL_FALL_BACK;
  out.pool = Object.assign(pool, { bucketPrefix: sp.bucketPrefix, charge: pairCopy(sp.charge), demoted: sp.demotedNames.size });
  return out;
}
/* The lock a manifest granted at time t gets: its period's end + 30 days + 15 minutes (backup.rs manifest_retain_until,
   RETAIN_AFTER_PERIOD_SECS and GRANT_SECS). An index chunk must outlast it (checked here, not after uploads). */
const manifestLockAt = (t) => MONDAY_EPOCH + (Math.floor((t - MONDAY_EPOCH) / WEEK_MS) + 1) * WEEK_MS + 30 * DAY_MS + 15 * 60 * 1000;
/* The member key a chunk was sealed to, as recorded in each index entry: the first 16 bytes of a domain-tagged SHA-256 of
   the public key, hex. An index entry under another member key cannot be named (the new private key cannot open it). */
const memberKeyIdOf = (pk) => crypto.createHash('sha256').update('kosmos-backup v1 member-key-id\0').update(pk).digest().subarray(0, 16).toString('hex');

/** The coordinator's period label for a time: the ISO week of the Monday 00:00 UTC that starts it, "2026-W41". (The
    coordinator falls back to "p<start>" for a time its time crate cannot hold, outside years -9999 to 9999; takeSnapshot refuses a clock
    whose year is past 9998, either way, before using this.) */
function periodOf(ms) {
  const start = MONDAY_EPOCH + Math.floor((ms - MONDAY_EPOCH) / WEEK_MS) * WEEK_MS;
  // ISO week-numbering year: the year of the Thursday of that week.
  const thursday = new Date(start + 3 * DAY_MS);
  const year = thursday.getUTCFullYear();
  const jan1 = new Date(0); jan1.setUTCFullYear(year, 0, 1);   // not Date.UTC, which reads years 0 to 99 as 1900 on
  const week = 1 + Math.floor((thursday - jan1) / WEEK_MS);
  return `${year}-W${String(week).padStart(2, '0')}`;
}

/* The epoch segment of a coordinator object key (<org>/<account>/<epoch>/<period>/<random>), or null (kosmos#7156). */
function epochOfKey(key) {
  const parts = typeof key === 'string' ? key.split('/') : [];
  return parts.length === 5 ? parts[2] : null;
}

/* The period segment of a coordinator object key (<org>/<account>/<epoch>/<period>/<random>), or null. */
function periodOfKey(key) {
  const parts = typeof key === 'string' ? key.split('/') : [];
  return parts.length === 5 ? parts[3] : null;
}

/* Why a coordinator key cannot stand for a chunk of this context, or null: it must be <org>/<account>/<epoch>/<period>/<random>
   with the context's org and period (one under another period was named with another naming key: a manifest naming it
   would not restore). NOT the epoch segment, which is checked where it matters: the uploader checks that a NEW grant
   names ctx.epoch (#5744), and an index entry under another epoch is a stale index (kosmos#7156, in snapshotInner);
   which member key sealed an indexed chunk is the index entry's memberKeyId. */
function keyProblem(key, ctx) {
  const parts = typeof key === 'string' ? key.split('/') : [];
  // Plain segments only: the manifest budget charges a key at its byte length, which JSON keeps only for these.
  if (parts.length !== 5 || parts.some((x) => !/^[A-Za-z0-9._:-]+$/.test(x) || x === '.' || x === '..')) return 'not a coordinator object key';
  if (parts[0] !== ctx.org) return `under org ${parts[0]}, not ${ctx.org}`;
  if (parts[3] !== ctx.period) return `in period ${parts[3]}, not ${ctx.period}`;
  return null;
}

/* kosmos#8710: a hand-over pack. Its context follows from the hand-over, so both computers know it without the
   coordinator carrying it: unique per hand-over, so another hand-over's pack cannot pass as this one's. */
/* kosmos#8738: a failed manifest grant whose answer may have been lost: no status (and not refused on this board) or a 5xx. */
function lostAnswer(m) {
  // askSigned's status (uploadManifest carries its fields onto its result); the sentence only for a result without one
  // (an uploader given in deps).
  const status = Number.isInteger(m.status) ? m.status : require('./backupupload').refusalOf(m.because).status;
  return status === null ? m.retryLater === true : status >= 500;
}
/* kosmos#8738: the uploader's refusal code and HTTP status, carried onto a failed snapshot's result so a caller decides
   on them rather than on the wording of `because`. */
function refusalFields(r) {
  return Object.assign({}, r && typeof r.code === 'string' && r.code ? { code: r.code } : {}, r && Number.isInteger(r.status) ? { status: r.status } : {});
}
function handoverContext(org, id) { return { org, member: id, epoch: 'handover', period: 'handover', snapshot: id }; }
const plainSegment = (x) => typeof x === 'string' && /^[A-Za-z0-9._:-]+$/.test(x) && x !== '.' && x !== '..';
/* input.handover checked against the context: undefined when absent (a backup), a sentence when unusable, else
   { id, prefix } (prefix `handover/<org>/<id>/`, as the coordinator builds every key of it). */
function handoverInput(h, ctx) {
  if (h === undefined) return undefined;
  const parts = h && typeof h.prefix === 'string' ? h.prefix.split('/') : [];
  if (!h || !plainSegment(h.id) || parts.length !== 4 || parts[0] !== 'handover' || !plainSegment(parts[1]) || parts[2] !== h.id || parts[3] !== '') {
    return 'the hand-over given is not { id, prefix } with prefix handover/<org>/<id>/';
  }
  const want = handoverContext(parts[1], h.id);
  for (const k of Object.keys(want)) if (!ctx || ctx[k] !== want[k]) return `a hand-over pack's context must be its own (${k})`;
  return { id: h.id, prefix: h.prefix };
}
/* Why a key is not one of this hand-over's objects (its prefix plus one plain segment), or null. */
function handoverKeyProblem(key, ho) {
  return typeof key === 'string' && key.startsWith(ho.prefix) && plainSegment(key.slice(ho.prefix.length)) ? null : `not under this hand-over (${ho.prefix})`;
}

/* The deny-list, on the path AS RESTORE WILL WRITE IT: restore reads '\\' as a folder separator, so a Mac
   name like ".ssh\\id_rsa" comes back as .ssh/id_rsa; every rule anchors on '/', so the name as written would pass. */
const asRestored = (rel) => rel.replace(/\\/g, '/');
// And on restore's own equivalence of it: collisionKey drops invisible characters and folds case, so
// ".git<zero-width space>" is .git to restore. Denied if either reading is.
// (The second reading's `why` is a rule's name, never the folded path itself.)
// o: pathDecision's options (kosmos#10157: { compressedOk } for a file the export may keep compressed), on both readings.
const denied = (rel, o) => { const a = pathDecision(asRestored(rel), o); return a.include ? pathDecision(collisionKey(rel), o) : a; };
/* kosmos#10157: pathDecision's options for one file, from a caller's predicate (true: the compressed-name rule is waived
   there). Only "Download my Kosmos" passes one; the backup never does, so a snapshot is unchanged. */
const waiver = (pred, rel) => (typeof pred === 'function' && pred(rel) === true ? { compressedOk: true } : undefined);
/* A well-formed key of this context in every way but its period: decided from the key, never from keyProblem's sentence. */
const onlyPeriodDiffers = (key, ctx) => periodOfKey(key) !== null && periodOfKey(key) !== ctx.period
  && keyProblem(key, Object.assign({}, ctx, { period: periodOfKey(key) })) === null;

/* A folder the deny-list refuses: every folder rule ends in '/', so a bare child name matches exactly those. A rule on a
   NAME only (".env", "credentials") is not a folder rule: a folder so named is walked, and each file in it is judged
   by name and content as usual. */
const folderDenied = (rel) => { const d = denied(`${rel}/x`); return d.include ? null : d.why; };

/* Gives the event loop a turn once YIELD_MS of synchronous work has passed (review 34: the board's process runs this, and
   a large walk would otherwise hold it for seconds). Real time, not the injected clock. */
const YIELD_MS = 20;
function yielder() {
  let last = Date.now();
  return async () => { if (Date.now() - last >= YIELD_MS) { await new Promise((r) => setImmediate(r)); last = Date.now(); } };
}

/** Every regular file under root (absolute) the deny-list allows, as sorted '/'-separated relative paths with the
    device and inode seen, and what was skipped (links, denied folders and files, anything not a file or folder, a
    folder that could not be read). Nothing is opened but folders. fs is injectable for tests. */
async function listFiles(root, fs = nodeFs, { maxFiles = MAX_FILES, maxSkipped = MAX_SKIPPED, exclude = [], only, compressedOk } = {}) {
  const pause = yielder();
  // only (#5686): the paths to keep, in a folder shared with others' files. Anything else, and every folder leading to
  // none of them, is passed over in silence: never counted against maxFiles, never named in skipped.
  // Exact paths, not restore's collision reading: in a folder shared with others, a name differing only in case would be
  // someone else's file.
  const keep = Array.isArray(only) ? new Set(only) : null;
  const toward = new Set();
  if (keep) for (const k of keep) { const segs = k.split('/'); for (let i = 1; i < segs.length; i++) toward.add(segs.slice(0, i).join('/')); }
  // Folders the caller leaves out (review 34: a large dependency tree could otherwise make every snapshot tooLarge),
  // as '/'-separated relative paths; each is recorded once as skipped.
  // Matched as restore compares names (collisionKey: case, invisible characters, '\\' as '/'), with a leading "./" and
  // trailing '/' dropped: "Deps" or "./deps" leaves out deps on a case-insensitive volume, as a person would expect.
  const excluded = new Set((Array.isArray(exclude) ? exclude : []).filter((x) => typeof x === 'string' && x)
    .map((x) => collisionKey(x.replace(/\\/g, '/').replace(/^(\.\/)+/, '').replace(/\/+$/, ''))));
  // Another volume mounted inside the work Kosmos (an external disk, a network share) is not crossed: what
  // is backed up is this computer's work Kosmos, and a mount can bring in anything. Recorded as skipped.
  let rootDev = null;
  try { rootDev = fs.lstatSync(root, { bigint: true }).dev; } catch { /* the walk reports the unreadable root */ }
  const files = [];
  const skipped = [];
  let skippedExtra = 0, over = false;
  // Bounded, whatever the tree holds: past maxFiles the walk stops, and skips past maxSkipped are only counted.
  const skip = (x) => { if (skipped.length < maxSkipped) skipped.push(x); else skippedExtra++; };
  const walk = async (rel, depth, seen) => {
    if (over) return;
    await pause();
    // A depth cap: recursion this deep is a pathological tree, skipped by name rather than a stack overflow.
    if (depth > MAX_DEPTH) { skip({ path: rel, why: `folders nested more than ${MAX_DEPTH} deep` }); return; }
    let names;
    try { names = fs.readdirSync(path.join(root, rel)); } catch { skip({ path: rel || '.', why: 'a folder that could not be read' }); return; }
    // The folder listed must be the one the walk saw: a folder swapped for a link after its lstat would be
    // listed through the link. Checked again after listing; its files are also each checked at the open.
    if (seen) {
      let again = null;
      try { again = fs.lstatSync(path.join(root, rel), { bigint: true }); } catch { /* gone */ }
      if (!again || !again.isDirectory() || again.dev !== seen.dev || again.ino !== seen.ino) { skip({ path: rel, why: 'replaced while the snapshot was taken' }); return; }
    }
    for (const name of names.sort()) {
      if (over) return;
      await pause();   // per entry: one flat folder can hold hundreds of thousands
      const r = rel ? `${rel}/${name}` : name;
      if (keep && !keep.has(r) && !toward.has(r)) continue;
      // Recorded under the masked name: the skipped list leaves the Mac too.
      const masked = nameMasked(name);
      // And a token split across folder boundaries: secretmask does not read a token across '/', so
      // each name is also checked joined to the 1 to 7 names above it (every window ending here; windows ending higher
      // were checked on the way down). '\\' inside a name is a boundary to restore, so its parts count as segments.
      // Measured on 8,146 real paths: 0 windows of up to 6 fire only joined. A hit is recorded with the whole window
      // masked. Residual: a token split over more than 8 segments.
      const segs = asRestored(r).split('/');
      let hit = 0;
      for (let w = 2; w <= Math.min(SPLIT_WINDOW, segs.length) && !hit; w++) if (nameMasked(segs.slice(-w).join('')) !== null) hit = w;
      // A window hit masks the whole window (it covers this name too); else a name that fired alone is masked by itself.
      if (hit) { skip({ path: segs.slice(0, -hit).concat(['\u2022\u2022\u2022\u2022']).join('/'), why: 'a path holding something shaped like a credential' }); continue; }
      if (masked !== null) { skip({ path: rel ? `${rel}/${masked}` : masked, why: 'a name holding something shaped like a credential' }); continue; }
      let st;
      // bigint: device and inode compared exactly (a Number loses precision above 2^53).
      try { st = fs.lstatSync(path.join(root, r), { bigint: true }); } catch { skip({ path: r, why: 'an entry that could not be read' }); continue; }
      if (st.isSymbolicLink()) { skip({ path: r, why: 'a link (links are not followed)' }); continue; }
      if (st.isDirectory()) {
        if (rootDev !== null && st.dev !== rootDev) { skip({ path: r, why: 'another volume mounted inside the work Kosmos (not crossed)' }); continue; }
        const why = folderDenied(r);
        if (excluded.has(collisionKey(r))) skip({ path: r, why: 'left out by the backup\'s settings' });
        else if (why) skip({ path: r, why }); else await walk(r, depth + 1, st);
        continue;
      }
      if (!st.isFile()) { skip({ path: r, why: 'not a regular file' }); continue; }
      // Hard links are skipped here too, so a hard-linked tree takes no part of the file count, the manifest reserve
      // or the allowance (it could otherwise refuse a whole snapshot as tooLarge); readListed checks again at the open.
      if (st.nlink > 1n) { skip({ path: r, why: 'stored under more than one name (a hard link; another name may be outside the work Kosmos)' }); continue; }
      const w = waiver(compressedOk, r);
      const d = denied(r, w);
      if (!d.include) { skip({ path: r, why: d.why }); continue; }
      // A path restore would refuse (engine/backuprestore.js pathProblem) is not stored: it could never come back.
      const problem = pathProblem(r);
      if (problem) { skip({ path: r, why: `${problem}: restore cannot write it` }); continue; }
      // Number: exact up to 2^53 bytes, far past maxFile, so the cap test stays right.
      // kosmos#10544 c2b: mtimeNs and ctimeNs (decimal strings of the same bigint lstat) for the stat cache's prediction.
      const stamp = { mtimeNs: String(st.mtimeNs), ctimeNs: String(st.ctimeNs) };
      files.push(w ? Object.assign({ path: r, dev: st.dev, ino: st.ino, size: Number(st.size), compressedOk: true }, stamp) : Object.assign({ path: r, dev: st.dev, ino: st.ino, size: Number(st.size) }, stamp));
      if (files.length > maxFiles) over = true;
    }
  };
  await walk('', 0, null);
  files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  // Restore refuses every entry that collides (engine/backuprestore.js collidingPaths): the same key (case, invisible
  // characters, '\\' as '/'), or a file whose key is another entry's folder. Keep-first, in sorted order, on a trie of
  // key segments; the rest are skipped and named. The kept set is then checked with restore's own rule.
  const node = () => ({ kids: new Map(), file: null });
  const trie = node(), kept = [];
  for (const f of files) {
    await pause();
    let n = trie, clash = null;
    for (const seg of collisionKey(f.path).split('/')) {
      if (n.file) { clash = n.file; break; }
      if (!n.kids.has(seg)) n.kids.set(seg, node());
      n = n.kids.get(seg);
    }
    if (!clash && n.file) clash = n.file;
    if (!clash && n.kids.size) clash = 'a folder of the same name';
    if (clash) { skip({ path: f.path, why: `restore would refuse it beside ${clash} (names it treats as one)` }); continue; }
    n.file = f.path; kept.push(f);
  }
  // Restore's own rule has the last word: anything it would still refuse is skipped too (a throw here would
  // have refused the whole snapshot over one name).
  const refused = collidingPaths(kept);
  const out = refused.size ? kept.filter((f) => { if (!refused.has(f.path)) return true; skip({ path: f.path, why: 'restore would refuse it as colliding with another name' }); return false; }) : kept;
  return { files: out, skipped, skippedExtra, over };
}

/* #5686: a snapshot may cover several named roots, because a world's work is not under one folder: the default world
   keeps its data, its agents and its projects in three places, and an agent's own sessions live in its provider's
   folder. input.roots is [{ name, path, exclude?, optional?, only?, refused? }] (see takeSnapshot); each root is walked with every rule a single root gets, and its
   files are stored as `<name>/<path in the root>`, so restore puts each back under its name. input.root (one folder,
   paths stored as they are) still works, alone. Returns the roots, or why they cannot be used (a sentence). */
const ROOT_NAME = /^[a-z0-9][a-z0-9-]{0,31}(\/[a-z0-9][a-z0-9-]{0,31}){0,3}$/;
const MAX_ROOTS = 64;            // required roots (a world's own folders)
const MAX_OPTIONAL_ROOTS = 1024;  // optional roots (provider session folders: a few per agent)
const UNNAMED_ROOT = 'a session folder';   // how an optional root with an unusable name is recorded in skipped
/* Why a root name cannot be used, or null. Shared with engine/backupsessions.js, which builds names from agent ids.
   A name restore refuses (a Windows device name such as con or aux) would store files that can never come back; a name
   the deny-list refuses as a folder (secrets) would have every file read and then dropped; every stored path starts
   with the name, and every other name in a manifest is masked when it is secret-shaped. */
/* kosmos#10517 slice 2: a root's keepKeys, { file: [key, ...] }: that JSON file is stored with only those keys, so
   the rest of it never leaves this computer. Anything malformed is dropped. */
function keepKeysOf(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return undefined;
  const out = {};
  for (const [file, keys] of Object.entries(v)) {
    if (typeof file === 'string' && file && Array.isArray(keys)) out[file] = keys.filter((k) => typeof k === 'string' && k);
  }
  return Object.keys(out).length ? out : undefined;
}

/* { kept } | { kind: 'notObject' } (a SyntaxError or a parse that is not an object: decided by the bytes, so a stat entry
   may cache it as SKIPPED) | { kind: 'unread' } (any other throw, which can be transient: no entry). kosmos#10544 c2b D4.
   kind, not why: neither ever reaches a person (the skip record keeps its own why), so neither needs plain words. */
function keptKeysVerdict(buf, keys) {
  let o;
  try { o = JSON.parse(buf.toString('utf8')); } catch (err) { return { kind: err instanceof SyntaxError ? 'notObject' : 'unread' }; }
  if (!o || typeof o !== 'object' || Array.isArray(o)) return { kind: 'notObject' };
  const kept = {};
  for (const k of keys) if (Object.prototype.hasOwnProperty.call(o, k)) kept[k] = o[k];
  return { kept: Buffer.from(JSON.stringify(kept, null, 2)) };
}

/* kosmos#10517: whether `rel` (inside its root) is one of the root's lineBlocks: a path, or a folder ending in '/'. */
function lineBlocked(list, rel) {
  return Array.isArray(list) && typeof rel === 'string' && list.some((x) => (x.endsWith('/') ? rel.startsWith(x) && rel.length > x.length : rel === x));
}

/* kosmos#10517: scanFile over a JSON-lines buffer one block of whole lines at a time, each block at most maxText bytes,
   with a turn for the event loop between blocks (the cap exists because one scan is synchronous and its memory grows
   with the text: review 39's measures above). A JSON line holds no raw newline, so nothing a scan looks for spans two
   blocks, and a cut at a newline byte never splits a UTF-8 character. Any block that would not be stored as it is
   decides for the whole file; a line longer than the cap is skipped, as the whole file was before. */
async function scanLineBlocks(rel, buf, maxText, pause) {
  const parts = [];
  const kinds = new Map();   // kind -> count, summed over the blocks (scanFile's redacted: [{ kind, count }])
  let at = 0;
  while (at < buf.length) {
    let end = Math.min(buf.length, at + maxText);
    if (end < buf.length) {
      const nl = buf.lastIndexOf(0x0a, end - 1);
      if (nl < at) return { action: 'skip', why: `a line longer than ${Math.round(maxText / 1024 / 1024)} MB, too large to scan safely`, verdict: 'lineTooLong' };   // deterministic (kosmos#10544 c2b)
      end = nl + 1;
    }
    await pause();
    const d = scanFile(rel, buf.subarray(at, end));
    if (d.action !== 'store') return d;
    parts.push(d.data);
    for (const r of d.redacted || []) if (r && r.kind) kinds.set(r.kind, (kinds.get(r.kind) || 0) + (Number(r.count) || 0));
    at = end;
  }
  return { action: 'store', data: Buffer.concat(parts), redacted: [...kinds].map(([kind, count]) => ({ kind, count })) };
}

/* Whether any of `only` (paths relative to an outer root) is the folder `rel` (relative to the same root) or inside it.
   Folded to lower case, so it errs toward a conflict on a case-sensitive volume, never toward a file stored twice. */
function namesInside(only, rel) {
  if (typeof rel !== 'string' || !rel || rel.startsWith('..') || path.isAbsolute(rel)) return true;
  const r = rel.split(path.sep).join('/').toLowerCase();
  return only.some((x) => { const k = String(x).toLowerCase(); return k === r || k.startsWith(r + '/'); });
}

function rootNameProblem(name) {
  if (typeof name !== 'string' || !ROOT_NAME.test(name)) return 'each root needs a name of lowercase letters, digits and hyphens, up to four parts joined by /';
  if (pathProblem(`${name}/x`)) return `the root name ${name} is not one every system accepts`;
  if (!pathDecision(`${name}/x`).include) return `the root name ${name} is one the backup never stores`;
  if (nameMasked(name.replace(/\//g, ' ')) !== null) return `the root name ${name} looks like a secret`;
  return null;
}

function rootsOf(input) {
  if (input.roots === undefined) {
    if (typeof input.root !== 'string' || !path.isAbsolute(input.root)) return 'the work Kosmos folder must be an absolute path';
    return [{ name: '', path: input.root, exclude: input.exclude }];
  }
  if (input.root !== undefined || input.exclude !== undefined) return 'give roots (each with its own exclude), or one root, not both';
  if (!Array.isArray(input.roots) || !input.roots.length) return 'roots must be a list of folders';
  // Required roots are judged first and every problem with one fails the snapshot (a world's data is never silently
  // absent). Optional roots (a provider's session folders) are judged after them and NEVER fail it: one that cannot be
  // used becomes a refused root, recorded in skipped with its reason, under its name when the name itself is usable.
  const required = input.roots.filter((r) => !(r && r.optional === true)), optional = input.roots.filter((r) => r && r.optional === true);
  if (required.length > MAX_ROOTS) return `at most ${MAX_ROOTS} required roots`;
  const names = [], out = [];
  const problem = (r) => {
    if (typeof r.name !== 'string') return 'each root needs a name';
    const bad = rootNameProblem(r.name);
    if (bad) return bad;
    // refused: a root its caller could not take safely (engine/backupsessions.js), recorded in skipped with that reason.
    if (r.refused !== undefined && (typeof r.refused !== 'string' || !r.refused || r.optional !== true)) return `the root ${r.name} can be refused only as an optional root, with a reason`;
    if (r.refused === undefined && (typeof r.path !== 'string' || !path.isAbsolute(r.path))) return `the root ${r.name} must be an absolute path`;
    // One name inside another (`sessions` and `sessions/claude`) would let two roots write the same restored path.
    if (names.some((n) => n === r.name || n.startsWith(r.name + '/') || r.name.startsWith(n + '/'))) return `the root name ${r.name} repeats or contains another root's name`;
    if (r.only !== undefined && (!Array.isArray(r.only) || r.only.some((x) => typeof x !== 'string' || !x))) return `the root ${r.name}'s only must be a list of paths inside it`;
    // More named files than one snapshot can hold (an optional root is left out for this in listRoots).
    if (r.only !== undefined && new Set(r.only).size > MAX_FILES && !r.optional) return `the root ${r.name} names more than ${MAX_FILES} files, more than one snapshot can list`;
    return null;
  };
  const take = (r) => { names.push(r.name); out.push({ name: r.name, path: r.path, exclude: r.exclude, optional: r.optional === true, refused: r.refused, only: r.only === undefined ? undefined : [...new Set(r.only)], lineBlocks: Array.isArray(r.lineBlocks) ? r.lineBlocks.filter((x) => typeof x === 'string' && x) : undefined, keepKeys: keepKeysOf(r.keepKeys) }); };
  for (const r of required) {
    if (!r) return 'each root needs a name';
    const p = problem(r);
    if (p) return p;
    take(r);
  }
  optional.forEach((r, k) => {
    const p = k >= MAX_OPTIONAL_ROOTS ? `more than ${MAX_OPTIONAL_ROOTS} session folders, more than one snapshot takes` : problem(r);
    if (!p) { take(r); return; }
    // Recorded under its name only if that name is usable and not already taken; else under a fixed label, so a bad
    // name never reaches the manifest.
    const usable = typeof r.name === 'string' && !rootNameProblem(r.name) && !names.some((n) => n === r.name || n.startsWith(r.name + '/') || r.name.startsWith(n + '/'));
    out.push({ name: usable ? r.name : UNNAMED_ROOT, refused: p.replace(/^the root name \S+ /, 'its name ').replace(/^the root \S+ /, ''), optional: true, label: !usable });
    if (usable) names.push(r.name);
  });
  // So the files (and the manifest) come out in one order, sorted by stored path, whatever order the caller lists them in.
  // Sorted by name + '/', which is the order of the stored paths they start (by name alone, `data-old` would follow
  // `data`, while `data-old/x` sorts before `data/x`).
  return out.sort((x, y) => { const a = x.name + '/', b = y.name + '/'; return a < b ? -1 : a > b ? 1 : 0; });
}

/* The last folders of a named root's real path, as a prefix ('Users/me/.claude/'): enough for every deny rule anchored
   on a parent folder (the deepest, .config/gh/, needs two). Three, so a rule never sees more of the path than it needs.
   A root deeper than that below a credential folder (.config/gh/a/b/c) is not judged by that folder's rule: choosing
   such a root is the caller's mistake, and the content scan still stands behind it. */
const NEAR_SEGMENTS = 3;
function nearOf(real) {
  const segs = real.split(path.sep).filter(Boolean);
  return segs.length ? segs.slice(-NEAR_SEGMENTS).join('/') + '/' : '';
}

/* Every root's listing, merged: each file carries its root's real path and its path inside it (rel), and its stored
   path is prefixed with the root's name. A root inside another (by folder identity) is refused: its files would be stored
   twice. The file and skipped limits count every root together. Returns the merged listing, or why not (a sentence). */
// opts.compressedOk (kosmos#10157): a predicate on the STORED path ('<root name>/<path>'); see waiver.
async function listRoots(roots, fs, budgets, opts) {
  const gone = [];
  // An optional root (a provider's session folder, which the provider can remove, move or misplace at any time) is
  // recorded in skipped and left out whenever it cannot be taken safely; a required root that cannot fails the snapshot,
  // so a world's data is never silently absent. leave() decides which, for one root and a reason.
  const leave = (r, why) => { if (r.optional) { gone.push({ path: r.name, why }); return null; } return r.name ? `the root ${r.name} ${why}` : `the work Kosmos folder ${why}`; };
  let entries = [];
  for (const r of roots) {
    if (typeof r.refused === 'string') { const f = leave(r, r.refused); if (f) return f; continue; }
    if (r.only && r.only.length > MAX_FILES) { const f = leave(r, `names more than ${MAX_FILES} files, more than one snapshot can list`); if (f) return f; continue; }
    let real, st;
    try { real = fs.realpathSync(r.path); st = fs.statSync(real, { bigint: true }); } catch { real = null; }
    if (!real || !st.isDirectory()) { const f = leave(r, 'could not be read'); if (f) return f; continue; }
    // A root chosen file by file (`only`) was checked by its caller at its real path: if that path is not its real
    // path any more (a folder below it became a link), what was checked is not what would be walked.
    if (r.only && real !== path.resolve(r.path)) { const f = leave(r, 'changed after it was chosen (its path is no longer its real path)'); if (f) return f; continue; }
    entries.push({ r, real, id: `${st.dev}:${st.ino}` });
  }
  // A root inside another is found by the folders' identity, not their spelling: a real path keeps the case it was given
  // (on a case-insensitive volume /USERS/x and /Users/x are one folder). So every folder from each root up to the
  // volume's top is compared, by device and inode, with every other root. The same folder is allowed for roots that
  // each keep only named files (every agent's Codex rollouts share one sessions folder): each takes only its own.
  // A conflict leaves out every optional root in it; between required roots only, it fails the snapshot.
  const conflict = (x, y, why) => {
    if (!x.r.optional && !y.r.optional) return `the root ${x.r.name} ${why} the root ${y.r.name}`;
    for (const e of [x, y]) if (e.r.optional && !e.out) { e.out = true; gone.push({ path: e.r.name, why: `${why} the root ${(e === x ? y : x).r.name}` }); }
    return null;
  };
  const pauseNest = yielder();
  for (const e of entries) {
    await pauseNest();
    let at = e.real;
    for (;;) {
      let id;
      try { const st = fs.statSync(at, { bigint: true }); id = `${st.dev}:${st.ino}`; } catch { id = null; }
      for (const o of entries) {
        if (o === e || o.id !== id || o.out || e.out) continue;
        // The same folder (by identity, whatever its spelling) for two roots that each keep only named files.
        if (at === e.real && e.r.only && o.r.only) continue;
        // kosmos#10517: a root that keeps only named files may hold another root (the board's data root holds each Codex
        // agent's runtime sessions), when none of its named files is inside that root, so no file is stored twice.
        // Compared folded: on a case-insensitive volume a name differing only in case is the same file.
        if (at !== e.real && o.r.only && !namesInside(o.r.only, path.relative(at, e.real))) continue;
        const f = conflict(e, o, at === e.real ? 'is the same folder as' : 'is inside');
        if (f) return `${f}, so its files would be stored twice`;
      }
      const up = path.dirname(at);
      if (up === at) break;
      at = up;
    }
  }
  // Roots sharing one folder must not name the same file: it would be stored twice, under two agents.
  // Every claimant of each file is kept, not just the first: with three, the third would otherwise keep a file the first
  // two were left out over. A file named by two or more roots leaves out every optional one of them; two required
  // roots naming one file fail the snapshot.
  const claimants = new Map();
  for (const e of entries) {
    if (e.out) continue;
    for (const rel of e.r.only || []) {
      const key = `${e.id}\0${rel}`;
      if (!claimants.has(key)) claimants.set(key, []);
      claimants.get(key).push(e);
    }
  }
  for (const list of claimants.values()) {
    if (list.length < 2) continue;
    const required = list.filter((e) => !e.r.optional);
    if (required.length > 1) return `the root ${required[0].r.name} names a file also named by the root ${required[1].r.name}`;
    for (const e of list) {
      if (!e.r.optional || e.out) continue;
      e.out = true;
      gone.push({ path: e.r.name, why: `names a file also named by the root ${list.find((o) => o !== e).r.name}` });
    }
  }
  entries = entries.filter((e) => !e.out);
  roots = entries.map((e) => e.r);
  const reals = entries.map((e) => e.real);
  const out = { files: [], skipped: [], skippedExtra: 0, over: false };   // `gone` is added at the end
  const pre = (name, p) => (!name ? p : p === '.' ? name : `${name}/${p}`);
  // Required roots first, then optional ones, each optional root taken only if it still fits the file limit and fits()
  // beside everything taken so far; one that does not is left out and recorded (its own skips with it). Sorted by stored
  // path at the end, so the order does not depend on this.
  const totals = { chunks: 0, bytes: 0, manifest: 0 };   // what the roots taken so far cost (see budgets in snapshotInner)
  const pause = yielder();
  const order = roots.map((r, i) => i).sort((x, y) => (roots[x].optional === roots[y].optional ? x - y : roots[x].optional ? 1 : -1));
  for (const i of order) {
    if (out.over) break;
    const opt = roots[i].optional;
    const pred = opts && typeof opts.compressedOk === 'function' ? ((r) => opts.compressedOk(pre(roots[i].name, r))) : undefined;
    const got = await listFiles(reals[i], fs, { exclude: roots[i].exclude, only: roots[i].only, maxFiles: MAX_FILES - out.files.length, maxSkipped: Math.max(0, MAX_SKIPPED - out.skipped.length), compressedOk: pred });
    const mine = [], mySkips = [];
    let myExtra = got.skippedExtra;
    for (const f of got.files) {
      const stored = pre(roots[i].name, f.path);
      // The walk judged the path inside the root; restore judges the stored one, which is longer by the name.
      const problem = roots[i].name ? pathProblem(stored) : null;
      if (problem) { mySkips.push({ path: stored, why: `restore would refuse it: ${problem}` }); continue; }
      // The deny-list judged the path inside the root, so a rule anchored on a parent folder (.claude/.credentials.json,
      // .gemini/oauth_creds.json, .ssh/) never fired when the root IS that folder. Judged again with the root's own last
      // folders in front, the way the file sits on disk; readListed does the same on the real path.
      // Named roots only: the single `root` (a work Kosmos folder) is judged as it always was.
      const near = roots[i].name ? nearOf(reals[i]) : '';
      const d = near ? pathDecision(near + f.path, f.compressedOk ? { compressedOk: true } : undefined) : { include: true };
      if (!d.include) { mySkips.push({ path: stored, why: d.why }); continue; }
      mine.push(Object.assign({}, f, { rel: f.path, path: stored, rootReal: reals[i], near }, lineBlocked(roots[i].lineBlocks, f.path) ? { lineBlocks: true } : {}, roots[i].keepKeys && Object.prototype.hasOwnProperty.call(roots[i].keepKeys, f.path) ? { keepKeys: roots[i].keepKeys[f.path] } : {}));
    }
    for (const x of got.skipped) mySkips.push(Object.assign({}, x, { path: pre(roots[i].name, x.path) }));
    const c = budgets ? budgets.cost(mine, mySkips) : null;
    const goneBytes = gone.reduce((n, x) => n + entryBytes(x), 0) + 512;   // left-out records, and one more for this root
    const fitsHere = !c || budgets.fits({ chunks: totals.chunks + c.chunks, bytes: totals.bytes + c.bytes, manifest: totals.manifest + c.manifest + goneBytes });
    if (opt && !(budgets && budgets.keepOptional) && (got.over || !fitsHere)) {
      gone.push({ path: roots[i].name, why: got.over ? `more files than one snapshot can list beside the other folders` : 'too large to fit this week\'s backup beside the other folders' });
      await pause();
      continue;
    }
    if (c) { totals.chunks += c.chunks; totals.bytes += c.bytes; totals.manifest += c.manifest; }
    await pause();
    // One element per call: spreading a listing this large into push() passes each file as an argument, and past
    // roughly 120,000 of them V8 throws RangeError (kosmos#12106: one root of 500,000 files failed the whole snapshot).
    for (const f of mine) out.files.push(f);
    for (const x of mySkips) { if (out.skipped.length < MAX_SKIPPED) out.skipped.push(x); else myExtra++; }
    out.skippedExtra += myExtra;
    out.over = got.over;
  }
  for (const x of gone.splice(0)) { if (out.skipped.length < MAX_SKIPPED) out.skipped.push(x); else out.skippedExtra++; }
  out.files.sort((x, y) => (x.path < y.path ? -1 : x.path > y.path ? 1 : 0));
  return out;
}

/* Read the file the walk found, or say why not: { buf } or { why }. One open, no final link followed, never blocking. */
function readListed(fs, rootReal, f, maxFile) {
  const abs = path.join(rootReal, f.rel);
  const c = fs.constants || nodeFs.constants;
  // O_NOCTTY: a terminal device swapped in is refused by the fstat check below, and must not become ours first.
  const flags = c.O_RDONLY | (c.O_NOFOLLOW || 0) | (c.O_NONBLOCK || 0) | (c.O_NOCTTY || 0);
  let fd;
  try { fd = fs.openSync(abs, flags); } catch { return { why: 'a file that could not be opened (gone, or replaced by a link)' }; }
  try {
    const st = fs.fstatSync(fd, { bigint: true });
    if (!st.isFile() || st.dev !== f.dev || st.ino !== f.ino) return { why: 'replaced while the snapshot was taken' };
    // A hard link has no real path of its own to check: another name for it may be outside the work Kosmos.
    if (st.nlink > 1n) return { why: 'stored under more than one name (a hard link; another name may be outside the work Kosmos)' };
    // The real path, which must name the very file opened (a folder swapped for a link during the walk, and
    // back again before this lookup, would otherwise let the path checked differ from the file read). With hard links
    // refused above, the same device and inode mean the same file.
    const real = fs.realpathSync(abs);
    if (!insideWorkKosmos(real, rootReal)) return { why: 'its real path is outside the work Kosmos' };
    const rs = fs.statSync(real, { bigint: true });
    if (rs.dev !== st.dev || rs.ino !== st.ino) return { why: 'replaced while the snapshot was taken' };
    const relReal = path.relative(rootReal, real).split(path.sep).join('/');
    const wv = f.compressedOk === true ? { compressedOk: true } : undefined;   // kosmos#10157: as the walk judged it
    const d = denied(relReal, wv);
    if (!d.include) return { why: d.why };
    if (f.near) { const dn = pathDecision(f.near + relReal, wv); if (!dn.include) return { why: dn.why }; }
    const size = Number(st.size);
    if (size > maxFile) return { why: `larger than ${Math.round(maxFile / 1024 / 1024)} MB, too large to scan` };
    // One byte more than allowed: filling it means the file grew past maxFile after the size check.
    const buf = Buffer.alloc(Math.min(size, maxFile) + 1);
    let n = 0;
    for (;;) {
      const got = fs.readSync(fd, buf, n, buf.length - n, null);
      if (got === 0) break;
      n += got;
      // The buffer holds one byte more than the file had: filling it means it grew during the read, or,
      // when it was already at the cap, that it passed the cap.
      if (n === buf.length) return { why: size >= maxFile ? `larger than ${Math.round(maxFile / 1024 / 1024)} MB, too large to scan` : 'it grew while the snapshot was taken' };
    }
    return { buf: buf.subarray(0, n) };
  } catch { return { why: 'a file that could not be read' }; } finally { try { fs.closeSync(fd); } catch { /* already closed */ } }
}

const isKey32 = (b) => Buffer.isBuffer(b) && b.length === 32;
// A manifest entry's JSON size, for the running budget (canonicalJson writes the same characters as JSON.stringify).
const entryBytes = (x) => Buffer.byteLength(JSON.stringify(x)) + 1;
/* An UPPER bound on what one listed file can add to the manifest, from its size alone. A file over maxFile is only ever
   a skip entry (counting its size made one big disk image fail every snapshot). Otherwise every chunk but a
   file's last is at least CDC.min, and the stored bytes may be at most twice the file's (redaction can lengthen text),
   so it has at most floor(2 * size / CDC.min) + 1 chunks; each adds a name to the file entry and one objects entry
   with the longest key accepted; plus the entry itself and a redaction record or a skip entry, within the fixed 1024
   (measured worst case: all 17 kinds secretmask can report, 8-digit counts, is 703 bytes past the path, and
   with the file entry 815; about 200 bytes to spare).
   So a snapshot is limited to about 20 GB of files under maxFile: past that this bound passes the manifest ceiling
   even where the real manifest would not (at 1 MiB average chunks and real key lengths it is about a tenth). */
const chunksMax = (f, maxFile) => (f.size > maxFile ? 0 : Math.floor((2 * f.size) / CDC.min) + 1);
function upperBound(f, maxFile) {
  const pathJson = Buffer.byteLength(JSON.stringify(f.path));
  if (f.size > maxFile) return 2 * pathJson + 1024;
  const n = chunksMax(f, maxFile);
  return 2 * pathJson + 1024 + n * (CHUNK_NAME_LEN + 3) + n * (CHUNK_NAME_LEN + 6 + MAX_KEY_LEN);
}

/**
 * Take one snapshot.
 *   input: { root | roots, memberPk, namingKey, namingKeyId, deviceKey, ctx, index?, bucket?, exclude?, priorStop?, poolNamingKey?, lastSealed? }
 *   lastSealed (kosmos#12032): the content hash of the period's last COMPLETED manifest; the same content again answers
 *   { ok: true, unchanged: true, sealedHash, files, skipped, skippedList, uploaded, reused, added, bucket } (no manifestKey:
 *   nothing was sealed or granted). A hand-over always seals. In pool mode the hash is the pool hash (poolContentHash,
 *   which covers the period, so a hash from another period never matches) and the answer also carries
 *   `pool` { end: 'unchanged', ... } (kosmos#10544 c3b); a run with a demoted name never answers unchanged.
 *     poolNamingKey (kosmos#10544) the chunk pool's epoch naming key (32 bytes): in a weekly run each chunk's pool name
 *                  is computed beside its weekly name and answered as poolNames (and named in the stat entries); in
 *                  pool mode it is the only name a chunk gets.
 *     priorStop    (kosmos#7746) the measuredStop a plan's earlier run stopped on, as the caller kept it
 *     exclude      folders to leave out, as '/'-separated paths relative to root (each named once in skipped)
 *     root         the work Kosmos folder (absolute)
 *     roots        instead of root (and exclude): [{ name, path, exclude?, optional?, only? }], several folders, each stored under its
 *                  name (lowercase letters, digits, hyphens; up to four parts joined by '/'; none inside another, by
 *                  name or by real path, except roots on one folder that each keep only named files). A REQUIRED
 *                  root that cannot be used fails the snapshot; an OPTIONAL one (at most 1024) never does: it is
 *                  left out and recorded in skipped (unreadable, conflicting, too large, a bad name). `only`: the paths
 *                  inside the root to keep; nothing else from it is stored or named. See rootsOf.
 *     proofKey     a personal backup's member proof key (backupformat.memberProofKey), or absent for a company's
 *     memberPk     the member's backup public key (32 bytes), namingKey this period's naming key (32 bytes) and
 *                  namingKeyId its id (backupkeys namingKeyId), deviceKey the device's Ed25519 private KeyObject
 *     ctx          the manifest context { org, member, epoch, period, snapshot }; period must be periodOf(now)
 *     index        this period's chunks stored by earlier runs: Map name -> { key, lockedUntilMs, memberKeyId }, all under
 *                  bucket; memberKeyId binds each to the member key it was sealed to (an entry for another is stale)
 *   deps: { macRequest, fetch?, now?, sleep?, fs?, uploadChunks?, uploadManifest?, batchBytes?, maxFile?, maxManifestJson?, planGb?, checkpoint?, planExpectNothing? (tests only: skips the expectation, to reach the measured stop), memoryAt? (tests only, section 8's M2 readings) }
 *     planGb       a personal backup's plan in GB of files: sizes the run to it (see PLAN_BYTES_PER_GB)
 * Every answer carries manifestAsks (kosmos#12032: manifest grant requests sent, each charged by the coordinator) and,
 * when one was sent, askedAt (when the first was). A stored manifest also carries sealedHash.
 * kosmos#10544 c2b: with a 32-byte poolNamingKey every answer also carries statEntries (the pool table's stat entries,
 * possibly empty) or statEntriesDropped: true (entry building threw; none of this run's entries can be trusted), so c3
 * can tell a dropped run from an empty one. Without that key it carries neither. Seams for tests: deps.yielder (the
 * pause factory), deps.scanFile, deps.statClock (default Date.now), deps.entryHook(f), deps.pieceHook, deps.statEntryOf.
 * Resolves { ok: true, manifestKey, files, skipped, skippedList (at most SKIPS_REPORTED { path, why }), uploaded, reused, added, bucket, poolNames? } or
 * { ok: false, because, code?, status? (an upload's refusal code and HTTP status), retryLater?, newPeriod?, grantedPeriod?, staleIndex?, tooLarge?, overAllowance?, grantSpent?, unsure?, otherEpoch?, added, bucket }.
 *   chargedPeriod (kosmos#12032): on a manifest stored under another period's key (newPeriod), that key's period: the
 *   week the coordinator charged its requests to.
 *   otherEpoch: a grant named another key epoch than ctx.epoch (the uploaders' otherEpoch): nothing was sent under it.
 *   overAllowance: the week's backup allowance would be passed (refused before anything is spent), or is used up
 *     (backup_quota, which can arrive after some batches were stored: they are in `added`): not this period.
 *   newPeriod: a period boundary passed (the context's, or a grant's): start again with the new period's context and
 *     naming key; this input can never succeed. grantedPeriod, when present, is the period the coordinator granted in:
 *     build the new context with THAT period (the coordinator's clock decides it; this Mac's may be up to an hour off).
 *   added (Map name -> { key, lockedUntilMs, memberKeyId }) is every chunk this run stored in ctx.period under `bucket`,
 *     failed or not; keep memberKeyId with each entry (an index entry without it is stale).
 *   staleIndex: the index cannot be used (another bucket, period or key epoch (kosmos#7156), malformed, or chunks whose locks end too soon):
 *     drop it, keep `added` under `bucket`, and take the next snapshot from that.
 *   tooLarge: the manifest would pass its ceiling (too many files): not a retry.
 *   overPlan, with personActs and tooLarge: a plan's run whose files do not fit the plan; nothing was spent. personActs
 *     and tooLarge alone: a plan's run stopped on the measured manifest size; what was stored is in `added`, and
 *     `measuredStop` { files, bytes, budget, at, roots, period } names the listing it stopped on, for the caller to keep. With
 *     `stoppedBefore` as well: a listing no smaller than priorStop, stopped before anything was spent (nothing stored).
 * Never throws. (If an injected uploader throws mid-batch, that batch's stored chunks cannot be known, so they are not in
 * `added`; the real uploaders never throw.)
 * kosmos#10544 c2c, POOL MODE (plan poolmode-10544), when input.pool is given: { table, bucket: null | { prefix },
 * deadlineMs }, with deps.poolGate(view) and deps.poolRegate(view). It stores the pool names of every file through
 * storeBatch, then runs the manifest phase (below). Every answer but a complete or an unchanged one is ok false with a `pool` field
 * { end, because, fallThrough, reason, bucketPrefix, charge, demoted, ... }. Nothing in production passes input.pool
 * yet (slice d).
 *   A fail before the pool refusals (the roots, the keys, the context) keeps its own sentence at the top, end failed.
 *   The refusals keep their own sentence at the top, reason failure, end input: input.pool not an object (or not
 *     readable), its bucket neither null nor { prefix }, no poolNamingKey, a hand-over given, no
 *     usable name table, poolGate or poolRegate not a function, no finite deadlineMs, a pool key longer than
 *     MAX_KEY_LEN, and the 15-minute refusal (a deadlineMs more than POOL_DEADLINE_AHEAD_MS past the first clock
 *     reading). A first clock reading that is not usable keeps its own sentence too, end failed. bucketPrefix is
 *     null on all of them. The run's bucket is the given one, else the first a pass or storeBatch answer names; an ok
 *     storeBatch answer naming another ends moved (moved: bucket). Past them, every answer's `because` is POOL_FALL_BACK (its own sentence in pool.because)
 *     and every key but POOL_TOP_KEYS sits under pool, with three exceptions: a pre-check the weekly run would refuse the
 *     same way (the index, the listing, the size checks) keeps its own sentence and flags at the top, with end
 *     precheck, fallThrough false and reason null; the complete answer (the manifest phase, below) keeps a weekly
 *     stored answer's keys at the top, with end complete; and the unchanged answer (the manifest phase, below)
 *     keeps the weekly unchanged answer's keys at the top, with end unchanged.
 *   The deadline: the prediction ends predict past it, the gate is raced against what is left of it (end deadline),
 *     and the gate's answer is refused if the clock is past it when it arrives (end deadline).
 *   The gate, once, after the prediction and before anything is sent, raced against the time left to deadlineMs
 *     (never more than deadlineMs less the first reading; a reading below the first ends deadline):
 *     view { files: [{ path, size, dev, ino, mtimeNs, ctimeNs }], predictions (one frozen row per listed file, in
 *     order, from predictFiles), skipped, skippedExtra, maxFile, keyLen (the real pool key length), extendNames (the
 *     names the extend pass will send, lapsed PROVED names included) }, all frozen copies.
 *     answer { go: true, worstCase, weeklyCost, remaining }, each { objects, bytes } of non-negative safe integers and
 *     all three REQUIRED (remaining is the relay's figure the run starts from); { go: false } is the person's choice
 *     (end choice); anything else ends gate. A go must pass roomLeft(remaining, zero, zero, worstCase, weeklyCost),
 *     else end budget. An answer that arrives after the deadline: a go is refused (end deadline), while a late
 *     { go: false } still ends choice and a late malformed answer still ends gate.
 *   worstCase and weeklyCost are RUN TOTALS: worstCase bounds everything this run may charge, what it has already
 *     charged included (but a replayed /extend of the list's forced stale pass is charged again after the pass, so
 *     pool.charge.objects may pass worstCase.objects by at most one batch), and weeklyCost is what a weekly backup
 *     needs left after it. Before the pass the run is
 *     charged extendNames.length objects against worstCase (end budget if that passes it), and the names the pass
 *     did not ask are given back after it.
 *   After a figure (a failing answer keeps its own end, whatever its figure): the pass's full remaining replaces the
 *     last one when it asked at least one name, at the charge after the pass; a storeBatch answer's replaces it only
 *     with the full chargeAtRemaining it was read at, and not past the run's charge. A remaining that is non-null but cannot be used so (a count
 *     null, or a storeBatch figure with no full charge beside it) ends budget. Every walk batch after a full figure
 *     must pass roomLeft first (else end budget).
 *   Every ok storeBatch answer proves each item's own pool key at a safe-integer lock from the manifest's floor up
 *     to a clock reading taken then plus LOCK_MAX_MS and an hour (uploadManifest's bound), else end weekly; an
 *     unusable reading there ends failed.
 *   A callee's failing end outside its list (POOL_PASS_ENDS, POOL_WALK_ENDS) reads as weekly.
 *   The manifest phase (kosmos#10544 c3a2, plan poolseal-10544), after every batch is stored: every chunk a file
 *     names is stored (else weekly), the distinct names fit MAX_POOL_PER_MANIFEST (deps.maxPoolPerManifest, tests only;
 *     else weekly), then, when input.lastSealed equals the pool hash and no name was demoted, the unchanged answer: the
 *     stat cache written, nothing sealed or asked, pool { end: 'unchanged', fallThrough: false, reason: null, poolCount,
 *     statsWritten } (c3b); else a bucket is known (else weekly), the pending demotions are re-gated (roomLeft first when a full
 *     figure arrived), the manifest naming only pool keys is built and sealed, its bytes checked against the worst case
 *     (charge + 2 x (MAX_REGRANTS + 1) x size, else budget, nothing asked), deps.beforeManifest (a refusal ends weekly),
 *     then the grant and PUT (each ask charged its size, a replayed one twice), the key check, the pending record, the
 *     list (deps.poolSendList, tests only, else sendPoolList), and on COMPLETE the table writes in memory and an ok
 *     answer shaped as a weekly stored one, sealedHash the pool hash, pool { end: 'complete', fallThrough: false,
 *     reason: null, poolCount, statsWritten }. Its successful ends: complete, unchanged. Its fall-through ends: poolLists, poolOff, moved, member, newPeriod
 *     (chargedPeriod top-level on a key in the next period), weekly, budget, regate, access, abandon.
 *   The re-gate, once after a pass that succeeds (its demoted may be empty) and before each walk batch while
 *     demotions are pending, raced
 *     against deps.poolHookMs (POOL_HOOK_MS): view { phase: 'pass' | 'walk', demoted: [{ path, row, kind: 'pass' |
 *     'names', allProved? }], asked, remaining, chargeAtRemaining, charge }, frozen copies.
 *     answer { go: true, worstCase, weeklyCost } (the same run totals, replacing the gate's); a remaining in it is
 *     ignored; anything else ends regate, and the new limits must still pass roomLeft (else end budget).
 * Seams for tests:
 * deps.poolExtendPass, deps.poolStoreBatch, deps.poolSeal, deps.poolHookMs, deps.poolBatchItems (the item limit,
 * POOL_BATCH_ITEMS), deps.poolSendList (the pool list sender, sendPoolList), deps.maxPoolPerManifest (the
 * MAX_POOL_PER_MANIFEST limit), deps.onEstimate(estimate) and deps.memoryAt(point) (kosmos#10544 c3a3, section 8's
 * M2 readings: called synchronously, a synchronous throw ignored (the hook must be synchronous), at after-stringify
 * and after-post in the pool phase's sealOffThread, upload-before-ask in uploadManifest, after-batches in sendPoolList
 * and after-manifest-names; a weekly or hand-over run's uploadManifest is handed deps whole, so it reads
 * upload-before-ask too, while its sealOffThread reads nothing; a pool run that answers unchanged reads none (it ends
 * before the seal, c3b)).
 */
async function takeSnapshot(input, deps) {
  const added = new Map();
  const state = { bucket: null };
  const fail = (because, extra) => Object.assign({ ok: false, because, added, bucket: state.bucket }, extra || {});
  /* kosmos#12032: every manifest grant REQUEST this run sends, counted before it is sent (backupupload calls
     onManifestAsk), since the coordinator charges each one of the period's 50 (a run can send up to 4). Returned on every
     answer as manifestAsks, with askedAt (when the first was sent) when there was one; backuprun keeps them per period. */
  const asks = { n: 0, at: null };
  const d = Object.assign({}, deps || {}, { onManifestAsk: () => {
    asks.n += 1;
    if (asks.at === null) { const t = typeof (deps || {}).now === 'function' ? deps.now() : Date.now(); asks.at = Number.isSafeInteger(t) ? t : null; }
    try { if (deps && typeof deps.onManifestAsk === 'function') deps.onManifestAsk(); } catch { /* the count above stands */ }
  } });
  // kosmos#10544 c2b: with a valid pool naming key, every answer carries statEntries (or statEntriesDropped), the fails
  // before the walk included (they carry []). Set before rootsOf, and tested here, so a null input still answers a fail.
  if (isKey32((input || {}).poolNamingKey)) state.statEntries = [];
  // kosmos#10544 c2c: pool mode when the input carries `pool` (read before rootsOf, so a null input still answers).
  // Read once (every pool site uses state.pool.pin); a getter that throws is pool mode with no usable input (end input).
  let rawPool, poolUnreadable = false;
  try { rawPool = input ? input.pool : undefined; } catch { poolUnreadable = true; }
  if (poolUnreadable || rawPool !== undefined) state.pool = { bucketPrefix: null, charge: { objects: 0, bytes: 0 }, demotedNames: new Set(), past: false, pin: poolUnreadable ? null : pinOf(rawPool) };
  let r, threw = false;
  try {
    r = await snapshotInner(input || {}, d, added, state, fail);
  } catch (err) {
    // A fixed sentence and the error's code, never its message: an fs error carries absolute paths.
    threw = true;
    r = fail(`the snapshot failed unexpectedly${err && err.code ? ` (${err.code})` : ''}`);
  }
  const stats = !state.statEntries ? {} : state.statEntriesDropped ? { statEntriesDropped: true } : { statEntries: state.statEntries };
  r = Object.assign(r, { manifestAsks: asks.n }, asks.n && asks.at !== null ? { askedAt: asks.at } : {}, stats);
  return state.pool ? poolAnswer(r, state.pool, threw) : r;
}

/* kosmos#12032: what a manifest says, as one hash, so a run whose tree is unchanged since the last COMPLETED manifest of
   the period seals nothing and asks for no grant. Covers the key epoch, the member key and the naming key id as well as
   every file, redaction and skip, so a key change or a new epoch always seals. */
function contentHash(ctx, memberPk, namingKeyId, m) {
  const pk = Buffer.isBuffer(memberPk) ? memberPk.toString('base64') : String(memberPk);
  return crypto.createHash('sha256').update(JSON.stringify([String(ctx.epoch), pk, namingKeyId, m.files, m.redacted, m.skipped, m.skippedNotListed])).digest('hex');
}
/* kosmos#10544 c3a2 (plan poolseal-10544 section 2, D1): a pool manifest's hash. The leading 'pool' keeps it apart from
   every weekly hash (whose array starts with the epoch, a digit string) even if one key were passed as both naming
   keys; the pool naming key id and, through files[].chunks, the pool names are covered, and the period (kosmos#10544 c3b:
   the pool naming key lasts an epoch, so without it an unchanged tree would hash the same every week). contentHash is
   unchanged, so no stored weekly hash moves. */
function poolContentHash(ctx, memberPk, poolKeyId, m) {
  const pk = Buffer.isBuffer(memberPk) ? memberPk.toString('base64') : String(memberPk);
  return crypto.createHash('sha256').update(JSON.stringify(['pool', String(ctx.epoch), String(ctx.period), pk, poolKeyId, m.files, m.redacted, m.skipped, m.skippedNotListed])).digest('hex');
}
/* kosmos#10544 c3b (plan poolunch-10544 section 4): a successful pool run's stat cache writes (c3a section 7 steps 3 and
   4), in memory, for the complete and the unchanged ends. Throws on failure; each caller answers statsWritten false. */
function poolStatWrites(table, state, listed) {
  const entries = state.statEntriesDropped || !Array.isArray(state.statEntries) ? [] : state.statEntries;
  for (const e of entries) table.setStat(e);
  // A listed file with no entry this run loses an old entry whose stat differs from the listing; an unchanged one
  // keeps it (a run with no known-secrets tag writes no entries and must not wipe a cache that is still right).
  const entered = new Set(entries.map((e) => e.path));
  for (const f of listed.files) {
    if (entered.has(f.path)) continue;
    const old = table.statOf(f.path);
    if (old && (String(old.size) !== String(f.size) || String(old.mtimeNs) !== String(f.mtimeNs) || String(old.ctimeNs) !== String(f.ctimeNs) || String(old.ino) !== String(f.ino))) table.dropStat(f.path);
  }
}

async function snapshotInner(input, deps, added, state, fail) {
  const { memberPk, namingKey, namingKeyId, deviceKey, ctx, proofKey } = input;
  // kosmos#10544 slice (i): with the chunk pool on, each chunk's pool name (the epoch's naming key) is computed beside its
  // weekly name and, in a weekly run, returned as poolNames. In pool mode (c2c) it is the chunk's only name.
  const poolNamingKey = input.poolNamingKey;
  // kosmos#10544 c2c review 2 W2: only the weekly answer reads it, so pool mode neither makes nor fills it.
  const poolNames = poolNamingKey && !state.pool ? new Set() : null;
  // kosmos#10544 c2c (plan poolmode-10544): pool mode, its endings and the pre-check field (fallThrough false: the weekly
  // run would refuse the same way, D2).
  const poolMode = !!state.pool;
  // kosmos#10544 c2c: pool mode is OFF in production until slice d, and d may not turn it on before the memory gate in
  // .claude/plans/poolup-10544.md (slice d, "Memory gate", Baron 01-01) is met.
  const pin = poolMode ? state.pool.pin : null;
  const poolEnd = (end, because, extra) => fail(because, { pool: Object.assign({ end, fallThrough: true, reason: end === 'choice' ? 'choice' : 'failure' }, extra || {}) });
  const pre = (extra) => (poolMode ? Object.assign({}, extra || {}, { pool: { end: 'precheck', fallThrough: false, reason: null } }) : extra);
  const endedAs = (end) => (poolMode ? { pool: { end, fallThrough: true, reason: 'failure' } } : {});
  const now = deps.now || Date.now;
  const fs = deps.fs || nodeFs;
  const putChunks = deps.uploadChunks || uploadChunks;
  const putManifest = deps.uploadManifest || uploadManifest;
  const pos = (n, dflt) => (Number.isSafeInteger(n) && n > 0 ? n : dflt);
  const poolBatchItems = pos(deps.poolBatchItems, POOL_BATCH_ITEMS);
  const batchBytes = pos(deps.batchBytes, BATCH_BYTES), maxFile = pos(deps.maxFile, MAX_FILE), maxText = pos(deps.maxText, MAX_TEXT);
  const planGb = pos(deps.planGb, null);
  const budget = pos(deps.maxManifestJson, planGb ? PLAN_MANIFEST_JSON_BUDGET : MANIFEST_JSON_BUDGET);
  const planBytes = planGb ? planGb * PLAN_BYTES_PER_GB : null;
  const chunkCap = indexCapFor(planGb);
  const plannedChunks = (f) => (f.size > maxFile ? 0 : Math.floor(f.size / CDC.avg) + 1);
  const keyCharge = planGb ? PLAN_KEY_LEN : MAX_KEY_LEN;
  // A run that stopped on the measured size repeats hourly within its week and reuses its index, so what a person moves is
  // seen next hour. kosmos#7746 item 3: the stop names the listing it was measured on (measuredOn), so the caller can keep
  // it, and in a later week a listing no smaller stops before anything is spent (priorStop, below).
  let measuredOn = null;
  const tooManyPieces = () => fail('your files are split into more pieces than one backup can list, so this backup did not finish. Move some small files out of your agents\' folders and projects', Object.assign({ tooLarge: true, personActs: true }, measuredOn ? { measuredStop: measuredOn } : {}, endedAs('tooManyPieces')));
  const roots = rootsOf(input);
  if (typeof roots === 'string') return fail(roots);
  if (!isKey32(memberPk) || !isKey32(namingKey)) return fail('the member key and the naming key must be 32-byte Buffers');
  if (poolNamingKey !== undefined && !isKey32(poolNamingKey)) return fail('the pool naming key must be a 32-byte Buffer');
  // The id the manifest records must be THIS naming key's: restore matches it against the naming key it
  // unwraps, so a stale id (last period's) would lock in a manifest that can never be opened.
  if (typeof namingKeyId !== 'string' || namingKeyId !== namingKeyIdOf(namingKey)) return fail('the naming key id is not this naming key\'s (backupkeys namingKeyId)');
  // The device key is used only to sign the manifest, after every chunk is uploaded: checked here, before anything is
  // spent, with sealManifest's own rule.
  if (!deviceKey || deviceKey.type !== 'private' || deviceKey.asymmetricKeyType !== 'ed25519') return fail('the device key must be an Ed25519 private key');
  if (proofKey !== undefined && !isKey32(proofKey)) return fail('the member proof key must be a 32-byte Buffer');
  try { checkBackupContext(ctx); } catch (err) { return fail(err.message); }
  // kosmos#8710: a hand-over pack has no week and no key epoch; every other rule below is the backup's.
  const ho = handoverInput(input.handover, ctx);
  if (typeof ho === 'string') return fail(ho);
  // #5744: ctx.epoch is passed to the uploader, which refuses an epoch it cannot check grants against.
  if (!ho && !isKeyEpoch(ctx.epoch)) return fail(`the context's key epoch (${JSON.stringify(ctx.epoch)}) is not one a grant can name (1, 2, ...)`);
  // kosmos#10544 c2c section 1: pool mode's refusals, before anything is read or sent and before the clock is read.
  if (poolMode) {
    const problem = poolInputProblem(input, pin, deps, ctx);
    if (problem) return poolEnd('input', problem);
  }
  const t = now();
  // A Date can hold only about 275,000 years either side of 1970: past that, periodOf reads "NaN-WNaN".
  // And within years -9999 to 9999, outside which the coordinator labels periods differently ("p<start>").
  const usable = (x) => Number.isFinite(x) && Number.isFinite(new Date(x).getTime()) && Math.abs(new Date(x).getUTCFullYear()) <= 9998;   // 9998: an ISO week year can run one past the calendar's
  if (!usable(t)) return fail('this computer\'s clock gave no usable time');
  // The bound every pool hook rests on: a deadline far past the first clock reading is refused (review 14). After the
  // clock check, so the bound is measured from a usable reading.
  if (poolMode && pin.deadlineMs > t + POOL_DEADLINE_AHEAD_MS) return poolEnd('input', `the pool deadline is more than ${POOL_DEADLINE_AHEAD_MS / 60000} minutes ahead`);
  // Past the refusals: every later answer carries the fixed sentence, and the given bucket is the run's (section 2:
  // bucketPrefix is null on every refusal).
  if (poolMode) { state.pool.past = true; state.pool.bucketPrefix = pin.bucket ? pin.bucket.prefix : null; }
  const period = periodOf(t);
  // newPeriod, not retryLater: the same input fails again; the caller needs this period's context and naming key.
  // The context's period must be this clock's, or a neighbouring one within the tolerated skew (the coordinator's clock
  // decides which period a grant lands in; a wrong-period failure reports it as grantedPeriod, and a context built from
  // that must be accepted, or the retry loops).
  if (!ho && !periodsNear(t).has(ctx.period)) return fail(`the context names period ${ctx.period}, but this computer's clock is in ${period}`, { newPeriod: true });
  // The manifest lock for the CONTEXT's period, which may be a neighbour of this clock's (see periodsNear).
  const tCtx = [t, t - SKEW_MS, t + SKEW_MS].find((x) => periodOf(x) === ctx.period);
  const ctxManifestLock = ho ? null : manifestLockAt(tCtx);
  // The key and lock rules this snapshot applies: a hand-over's prefix and no lock, or the backup's period path and lock.
  const keyOf = (key) => (ho ? handoverKeyProblem(key, ho) : keyProblem(key, ctx));
  const periodOnly = (key) => !ho && onlyPeriodDiffers(key, ctx);

  // The index, under one named bucket, checked before anything is read: for a backup, every entry this period's, with a
  // lock end.
  // kosmos#8738: a hand-over's index is the chunks an earlier try of the SAME hand-over stored: each under its prefix,
  // unlocked (as every hand-over chunk is), sealed to this pack's member key. No period, epoch or lock applies.
  const index = input.index instanceof Map ? input.index : new Map();
  const mkid = memberKeyIdOf(memberPk);
  if (index.size) {
    if (typeof input.bucket !== 'string' || !input.bucket) return fail('an index of earlier chunks needs the bucket they are stored under', pre({ staleIndex: true }));
    let checked = 0;
    for (const [name, e] of index) {
      // kosmos#7746: a turn for the event loop every 50,000 entries (the top plan's index is 600,000).
      if (++checked % 50000 === 0) await new Promise((resolve) => setImmediate(resolve));
      const why = typeof name !== 'string' || !/^[0-9a-f]{64}$/.test(name) || !e ? 'malformed'
        : keyOf(e.key) || (Buffer.byteLength(e.key) > MAX_KEY_LEN ? `a key longer than ${MAX_KEY_LEN} characters` : null)
          || (e.memberKeyId !== mkid ? 'sealed to another member key' : null)
          || (ho ? (e.lockedUntilMs !== null ? 'locked, which no hand-over chunk is' : null) : backupEntryProblem(e));
      if (why) return fail(`the index holds an entry this snapshot cannot name (${why})`, pre({ staleIndex: true }));
    }
    state.bucket = input.bucket;
  }
  /* Why a backup's index entry cannot be named under this context's epoch and locks (never asked of a hand-over's). */
  function backupEntryProblem(e) {
    return (
          /* kosmos#7156 (option a): an entry stored under another key epoch than this snapshot's is stale too: this run stops
             as staleIndex before anything is granted, withRun drops the index, and the NEXT run seals and stores
             everything again under its epoch. One snapshot, one epoch: restore opens it with one member
             key, and the read route (kosmos-relay, #5686 c) grants one epoch per request. A registered key never changes epoch today
             (backupmemberkey moves only an unregistered one, and the coordinator refuses a key reused for another epoch),
             so an entry under another epoch also has another memberKeyId; this says so here instead of resting on that. */
          (epochOfKey(e.key) !== String(ctx.epoch) ? 'stored under another key epoch' : null)
          || (!Number.isSafeInteger(e.lockedUntilMs) || e.lockedUntilMs < LOCK_FLOOR_MS || e.lockedUntilMs > t + LOCK_MAX_MS + 3600 * 1000 ? 'a lock end no grant could set' : null)
          // A lock that ends before any manifest granted now would (period end + 30 days + the window; at least now + 30
          // days + 15 min): uploadManifest would refuse it as outlasting it. Mirrors the coordinator's
          // RETAIN_AFTER_PERIOD_SECS (30 days) and GRANT_SECS (15 minutes) in backup.rs retain_until_for.
          || (e.lockedUntilMs < ctxManifestLock ? 'a lock that ends before this snapshot\'s manifest would' : null));
  }
  // Every key this snapshot names, so none is ever named for two chunks (a repeat across batches, or of an
  // index key, would point two names at one object; on a versioned bucket restore could only open one of them).
  const usedKeys = new Set([...index.values()].map((e) => e.key));
  if (usedKeys.size !== index.size) return fail('the index names one key for two chunks', pre({ staleIndex: true }));
  // One <org>/<account> for every chunk the manifest names, as uploadManifest requires: the index's, or the
  // first grant's.
  const owners = new Set([...usedKeys].map(ownerOf));
  if (owners.size > 1) return fail('the index names chunks under more than one account', pre({ staleIndex: true }));
  let owner = owners.size ? [...owners][0] : null;

  // What a set of listed files and skips costs against this snapshot's three limits (the week's chunk and byte allowance,
  // the manifest's upper bound, skips included: each is charged as it is recorded), and whether running totals fit them,
  // with the same arithmetic as the checks after listing. listRoots keeps running totals and takes an optional root only
  // if the totals plus its own cost still fit, so session folders never cost the world its data.
  const cost = (fl, sk) => ({
    chunks: fl.reduce((n, f) => n + chunksMax(f, maxFile), 0),
    bytes: fl.reduce((n, f) => n + (f.size > maxFile ? 0 : sealedMax(2 * f.size) + chunksMax(f, maxFile) * 4148), 0),
    manifest: fl.reduce((n, f) => n + upperBound(f, maxFile), 0) + sk.reduce((n, x) => n + entryBytes(x), 0),
  });
  // A plan keeps every limit out of here: an optional folder dropped to fit would read as a good backup with it missing.
  const fits = (t) => !!planGb || (index.size + t.chunks <= CHUNK_ALLOWANCE && t.bytes + sealedMax(budget) <= BYTE_ALLOWANCE && 1024 + t.manifest <= budget);
  const listed = await listRoots(roots, fs, { cost, fits, keepOptional: !!planGb });
  if (typeof listed === 'string') return fail(listed, pre());
  const pause = (typeof deps.yielder === 'function' ? deps.yielder : yielder)();   // a seam for tests (kosmos#10544 c2b)
  if (listed.over && planGb) return fail(`you have more than ${MAX_FILES} files in your agents' folders and projects, so nothing was backed up. Move some out`, pre({ tooLarge: true, personActs: true }));
  if (listed.over) return fail(`the work Kosmos holds more than ${MAX_FILES} files, more than one snapshot can list`, pre({ tooLarge: true }));
  // The manifest budget, kept so that NOTHING is uploaded unless the finished manifest is sure to fit (for a company; a
  // plan's run has no reserve: it expects once before the walk, then stops on the measured size, with keys at keyCharge):
  //   estimate  the exact JSON so far (entries, objects, skips), with keys not yet granted charged at MAX_KEY_LEN
  //   reserve   the upper bound of every listed file not yet finished (the current one included)
  // The check before the walk is the guard, and it is enough by construction: every file's exact charge (its entry, its
  // objects at their real key length, a redaction record or a skip) is at most its reserve, so the final manifest is at
  // most that sum. No check runs per batch (a mutant showed it redundant): mid-file it would count pending chunks twice,
  // once charged and once in the file's reserve, and could only trip spuriously, after earlier batches were stored.
  let estimate = 1024;
  const ub = (f) => (planGb ? 0 : upperBound(f, maxFile));
  let reserve = listed.files.reduce((n, f) => n + ub(f), 0);
  const listedBytes = listed.files.reduce((n, f) => n + (f.size > maxFile ? 0 : f.size), 0);
  const over = () => estimate + reserve > budget;
  if (planGb) {
    // `roots`: which folders the listing came from (a short hash of their paths, sorted), so another set of folders of
    // the same size is tried rather than stopped.
    const rootsId = crypto.createHash('sha256').update(JSON.stringify(roots.map((r) => `${r.name}\u0000${r.path}`).sort())).digest('hex').slice(0, 16);
    measuredOn = { files: listed.files.length, bytes: listedBytes, budget, at: t, roots: rootsId, period: ctx.period };
  }

  const skipped = [];
  // Every skip is charged to the manifest estimate as it happens, so the last batch is never uploaded for a manifest
  // its skipped list would push over the ceiling.
  let skippedExtra = listed.skippedExtra;
  const skip = (s) => { if (skipped.length < MAX_SKIPPED) { estimate += entryBytes(s); skipped.push(s); } else skippedExtra++; };
  for (const s of listed.skipped) skip(s);
  // The allowance, before anything is spent. Chunks: this period's earlier ones (the index) plus this run's upper bound.
  // Bytes: this run's upper bound only: the index records no sizes, and charging each earlier chunk at the
  // largest size refused ordinary second runs. Bytes spent earlier in the period are caught by the coordinator's
  // backup_quota refusal, which ends the run as overAllowance below.
  // A plan's chunks at the format's average, no slack, no index: a second run's files ARE its index, and what a run
  // really spends is the coordinator's to refuse.
  const expectedChunks = listed.files.reduce((n, f) => n + plannedChunks(f), 0);
  const chunkBound = index.size + listed.files.reduce((n, f) => n + chunksMax(f, maxFile), 0);
  const expectedManifest = 1024 + expectedChunks * (2 * CHUNK_NAME_LEN + 9 + PLAN_KEY_LEN) + listed.files.reduce((n, f) => n + PLAN_FILE_BYTES + 2 * Buffer.byteLength(f.path), 0);
  if (planGb && (listedBytes > planBytes || expectedChunks > chunkCap || (expectedManifest > budget && !deps.planExpectNothing))) {
    const gb = (n) => Math.ceil(n / PLAN_BYTES_PER_GB);
    const why = listedBytes > planBytes ? `your files are about ${gb(listedBytes)} GB and your plan covers ${planGb} GB, so nothing was backed up. Move some out of your agents' folders and projects, or choose a larger plan`
      : expectedChunks > chunkCap ? 'you have more small files than your plan covers, so nothing was backed up. Move some out of your agents\' folders and projects, or choose a larger plan'
        : 'your files are split into more pieces than one backup can list, so nothing was backed up. Move some small files out of your agents\' folders and projects';
    return fail(why, pre({ tooLarge: true, overPlan: true, personActs: true }));
  }
  // kosmos#7746 item 3, after the plan's own checks (whose sentence is the more useful one) and before anything is spent:
  // in a LATER week than the stop's, a listing at least as large as the one a run already stopped on (files and bytes),
  // from the same folders under the same manifest budget, would stop again after spending that week's chunks, so this run
  // stops now. In the stop's own week it goes on: the index makes the repeat cheap, and with stored chunks charged at
  // their real key length it may fit. Smaller in either, other folders or another budget, it tries. No measuredStop rides
  // this answer: the stop kept is the one measured.
  const prior = input.priorStop;
  // ISO week labels (2026-W09) sort as their weeks do, so `>` is later, never merely different (a clock gone back, or
  // an earlier granted week, is not a later week).
  if (measuredOn && prior && typeof prior.period === 'string' && ctx.period > prior.period && prior.budget === measuredOn.budget && prior.roots === measuredOn.roots && Number.isSafeInteger(prior.files)
    && Number.isSafeInteger(prior.bytes) && measuredOn.files >= prior.files && measuredOn.bytes >= prior.bytes) {
    return fail('your files are still split into more pieces than one backup can list, so this backup did not try again. Move some small files out of your agents\' folders and projects, and it tries at the next backup; otherwise it tries again within four weeks', pre({ tooLarge: true, personActs: true, stoppedBefore: true }));
  }
  // The manifest counts too: the 64 GiB is chunks and manifests together.
  const byteBound = listed.files.reduce((n, f) => n + (f.size > maxFile ? 0 : sealedMax(2 * f.size) + chunksMax(f, maxFile) * 4148), 0) + sealedMax(budget);
  if (!planGb && (chunkBound > CHUNK_ALLOWANCE || byteBound > BYTE_ALLOWANCE)) {
    return fail(`the work Kosmos is too large to back up in one week: ${listed.files.length} files, ${Math.round(listedBytes / 2 ** 20)} MB, could pass the weekly allowance (${CHUNK_ALLOWANCE} chunks, 64 GB; the allowance limit: about 25 GB of files fit, under a cautious estimate)`, pre({ tooLarge: true, overAllowance: true }));
  }
  const tooLargeWhy = () => `the work Kosmos is too large for one snapshot: ${listed.files.length} files, ${Math.round(listedBytes / 2 ** 20)} MB, could make a manifest past its size limit (the manifest limit: about 20 GB of files, a cautious estimate)`;
  if (over()) return fail(tooLargeWhy(), pre({ tooLarge: true }));

  /* kosmos#10544 c2c (plan poolmode-10544 section 3): the scan rules hash, once per run, in both modes (a weekly run with
     a pool naming key writes stat entries too), and the scan-key cache (below), declared here so pool mode can seed it
     with the tag the prediction used: one HMAC then serves both while the known-secrets set is not rebuilt. */
  const rulesHash = state.statEntries ? scanRulesHash() : null;
  let keyCache = null;   // { builds, tag, keys: Map(tuple -> scan key) }
  /* Pool mode (sections 3 to 6): predict, gate, extend pass, re-gate; the walk (section 7) stores through storeBatch. */
  const poolOwner = ctx ? `${ctx.org}/${ctx.member}` : null;   // D5: restore reads org and member from a pool key
  const keyLen = poolMode ? Buffer.byteLength(poolKeyOf(ctx, '0'.repeat(CHUNK_NAME_LEN))) : 0;
  const poolBucket = () => (state.pool && state.pool.bucketPrefix ? { prefix: state.pool.bucketPrefix } : null);
  const reported = new Set();   // `${kind}\0${path}`: a row is reported demoted at most once per kind
  let prows = null, vrows = null, run = null, lastRem = null, lastAt = null, demotedBefore = null;
  /* A re-gate: frozen copies of the figures it judges, raced against POOL_HOOK_MS; a go replaces the run's limits with
     fresh copies and must then pass roomLeft (section 6). */
  const poolRegate = async (phase, demoted, askedN) => {
    const view = Object.freeze({ phase, demoted: Object.freeze(demoted.slice()), asked: askedN, remaining: Object.freeze(pairCopy(lastRem)),
      chargeAtRemaining: Object.freeze(pairCopy(lastAt)), charge: Object.freeze(pairCopy(run.charge)) });
    const g = await raceHook(() => deps.poolRegate(view), pos(deps.poolHookMs, POOL_HOOK_MS));
    const a = g.timedOut || g.threw ? null : answerCopy(g.value, false);
    if (!a || a.go !== true || !poolPair(a.worstCase) || !poolPair(a.weeklyCost)) return poolEnd('regate', 'the pool re-gate did not say go');
    run.worstCase = a.worstCase; run.weeklyCost = a.weeklyCost;
    if (!roomLeft(lastRem, lastAt, run.charge, run.worstCase, run.weeklyCost)) return poolEnd('budget', POOL_ROOM_WHY);
    return null;
  };
  if (poolMode) {
    const table = pin.table;
    const builds0 = knownSetBuilds(), tag0 = knownSecretsTag(poolNamingKey);
    keyCache = { builds: builds0, tag: tag0, keys: new Map() };
    const nowMs = now();
    // As at the gate: a reading below the run's first is a clock that went back.
    if (!(nowMs >= t)) return poolEnd('deadline', 'this computer\'s clock went back before the pool prediction');
    const pr = await predictFiles(listed.files, table, { tag: tag0, rulesHash, maxText, floorMs: ctxManifestLock, nowMs, deadlineMs: pin.deadlineMs, now });
    if (!pr || pr.ok !== true) {
      const predictWhy = pr && typeof pr.why === 'string' && pr.why ? pr.why : null;
      return poolEnd('predict', predictWhy ? `the pool prediction could not be made (${predictWhy})` : 'the pool prediction gave no answer', {
        why: predictWhy });
    }
    // One row per listed file, in order: the walk reads row i for file i.
    if (!Array.isArray(pr.files) || pr.files.length !== listed.files.length || pr.files.some((row, i) => !row || row.path !== listed.files[i].path)) {
      return poolEnd('predict', 'the pool prediction did not answer one row per listed file');
    }
    prows = pr.files;
    // The hooks get frozen copies, so none can reorder, shorten or rewrite what the walk reads.
    const frozenList = (x) => (Array.isArray(x) ? Object.freeze(x.slice()) : x);
    vrows = Object.freeze(prows.map((row) => Object.freeze(Object.assign({}, row, { names: frozenList(row.names), shortNames: frozenList(row.shortNames) }))));
    // Taken before the gate: the rows' shortNames leave out a lapsed PROVED name, which the pass still sends (review 2 W2).
    const short = await shortNamesOf(table, pr.names, ctxManifestLock, pause);
    const viewFiles = Object.freeze(listed.files.map((f) => Object.freeze({ path: f.path, size: f.size, dev: f.dev, ino: f.ino, mtimeNs: f.mtimeNs, ctimeNs: f.ctimeNs })));
    const viewSkipped = Object.freeze(listed.skipped.map((x) => Object.freeze(Object.assign({}, x))));
    // A clock that stepped back past the run's first reading would give the gate more time than the deadline allows:
    // such a reading is unusable here, and the race is capped at the deadline's distance from that first reading.
    const tGate = now();
    if (!(tGate >= t)) return poolEnd('deadline', 'this computer\'s clock went back before the pool gate');
    const g = await raceHook(() => deps.poolGate(Object.freeze({ files: viewFiles, predictions: vrows, skipped: viewSkipped, skippedExtra: listed.skippedExtra, maxFile, keyLen, extendNames: Object.freeze(short.slice()) })),
      Math.min(Math.max(pin.deadlineMs - tGate, 0), Math.max(pin.deadlineMs - t, 0), TIMER_MAX_MS));
    if (g.timedOut) return poolEnd('deadline', 'the pool gate did not answer before the deadline');
    const ga = g.threw ? null : answerCopy(g.value, true);
    if (ga && ga.go === false) return poolEnd('choice', 'the pool gate chose the weekly backup');
    if (!ga || ga.go !== true || !poolPair(ga.worstCase) || !poolPair(ga.weeklyCost) || !poolPair(ga.remaining)) return poolEnd('gate', 'the pool gate gave no usable answer');
    if (!(now() <= pin.deadlineMs)) return poolEnd('deadline', 'the pool deadline passed while the gate answered');
    run = { charge: state.pool.charge, worstCase: ga.worstCase, weeklyCost: ga.weeklyCost };
    lastRem = ga.remaining; lastAt = { objects: 0, bytes: 0 };
    // Parent 2e's pool-mode condition, held here: the worst case and the full weekly cost both fit the relay's figure.
    if (!roomLeft(lastRem, lastAt, { objects: 0, bytes: 0 }, run.worstCase, run.weeklyCost)) return poolEnd('budget', 'the relay has too little left for this run and a weekly backup');
    // The pass is charged what it may send before anything is sent; the names it did not ask are given back.
    if (run.charge.objects + short.length > run.worstCase.objects) return poolEnd('budget', 'the extend pass would pass the running charge');
    run.charge.objects += short.length;
    const xr = await (typeof deps.poolExtendPass === 'function' ? deps.poolExtendPass : extendPass)({ macRequest: deps.macRequest, fetch: deps.fetch, now }, table, short,
      { owner: poolOwner, bucket: poolBucket(), epoch: ctx.epoch, floorMs: ctxManifestLock, weeklyCost: run.weeklyCost });
    const asked = xr && Array.isArray(xr.asked) ? Math.min(xr.asked.length, short.length) : short.length;
    run.charge.objects -= short.length - asked;
    // From every answer, ok or not (review 3 W2, review 5 W1).
    const passOtherBucket = !!(xr && typeof xr.bucketPrefix === 'string' && xr.bucketPrefix && state.pool.bucketPrefix && xr.bucketPrefix !== state.pool.bucketPrefix);
    if (xr && typeof xr.bucketPrefix === 'string' && xr.bucketPrefix && !state.pool.bucketPrefix) state.pool.bucketPrefix = xr.bucketPrefix;
    const passDemoted = xr && Array.isArray(xr.demoted) ? xr.demoted : [];
    for (const n of passDemoted) state.pool.demotedNames.add(n);
    if (!xr || xr.ok !== true) { const e = calleeEnd(xr, POOL_PASS_ENDS); return poolEnd(e, (xr && xr.because) || 'the extend pass gave no answer', poolStopFields(xr, e)); }
    if (passOtherBucket) return poolEnd('moved', 'the extend pass answered under another bucket than this run\'s', { moved: 'bucket' });
    // A partial figure (a count null) would fail toward more room: the run stops instead (review round 4 W3).
    if (xr.remaining != null && !fullFigure(xr.remaining)) return poolEnd('budget', 'the extend pass answered a partial remaining figure');
    if (asked > 0 && fullFigure(xr.remaining)) { lastRem = pairCopy(xr.remaining); lastAt = pairCopy(run.charge); }
    demotedBefore = new Set(passDemoted);
    // The rows the pass costed below their upper bound (allProved) that hold a name it demoted.
    const passRows = [];
    if (demotedBefore.size) {
      for (let i = 0; i < prows.length; i++) {
        await pause();
        const row = prows[i];
        if (!row.predicted || !row.allProved || !Array.isArray(row.names) || !row.names.some((n) => demotedBefore.has(n))) continue;
        if (reported.has(`pass\0${row.path}`)) continue;
        reported.add(`pass\0${row.path}`);
        passRows.push(Object.freeze({ path: row.path, row: vrows[i], kind: 'pass' }));
      }
    }
    const rs = await poolRegate('pass', passRows, asked);
    if (rs) return rs;
  }
  const files = [], redacted = [];
  const objects = {};        // every referenced chunk: name -> key (filled as chunks are stored or reused)
  const pending = new Map(); // sealed this run, not yet uploaded: name -> object
  let pendingBytes = 0, uploaded = 0, reused = 0, batchesSinceCheckpoint = 0;

  // Upload what is pending; on any failure, stop. Keys must be this period's and under one bucket.
  const flush = async () => {
    if (!pending.size) return null;
    // No size check here: for a company the one check before the walk guarantees the finished manifest fits (see there).
    const batch = [...pending].map(([name, object]) => ({ name, object }));
    const r = await putChunks(deps, batch, ho ? { handover: ho } : { epoch: ctx.epoch });
    const stored = (r && r.keys instanceof Map) ? r.keys : new Map();
    const lockOf = (name) => (r && r.lockedUntil instanceof Map ? r.lockedUntil.get(name) : undefined);
    // kosmos#8738: a hand-over entry also carries its sealed object's length, so a later try can check, by HEAD, that
    // the object it reuses is still the one stored. A backup's entry is unchanged.
    const entryOf = (name, key) => Object.assign({ key, lockedUntilMs: lockOf(name), memberKeyId: mkid }, ho ? { size: pending.get(name).length } : {});
    const spent = r && r.grantSpent !== undefined ? { grantSpent: r.grantSpent } : {};
    if (r && r.bucket && state.bucket && r.bucket !== state.bucket) {
      // Another bucket than the index's: the index cannot be used with these. `added` is reported under ONE bucket, so it
      // becomes what this batch stored under the NEW bucket; chunks earlier batches of this run stored under the old
      // bucket are dropped from it (stored, locked, and named by nothing until their lock ends), deliberately.
      added.clear(); state.bucket = r.bucket;
      for (const [name, key] of stored) {
        if (pending.has(name) && !usedKeys.has(key) && !keyOf(key) && (!owner || ownerOf(key) === owner) && Buffer.byteLength(key) <= MAX_KEY_LEN
          && (ho ? lockOf(name) === null : Number.isSafeInteger(lockOf(name)) && lockOf(name) >= ctxManifestLock)) {
          added.set(name, entryOf(name, key)); usedKeys.add(key);
        }
      }
      // staleIndex only when there was an index to drop; without one, the next run is a full snapshot anyway.
      return fail((index.size ? 'a grant named another bucket than the index\'s: drop the index and take a full snapshot' : 'two grants in one snapshot named different buckets: take a full snapshot') + '; chunks stored under the earlier bucket in this run are not kept', Object.assign(index.size ? { staleIndex: true } : {}, spent,
        // The same answer's own signals are kept (unsure keys, a spent allowance, a retry).
        r.unsure ? { unsure: r.unsure } : {}, r.code === 'backup_quota' ? { overAllowance: true } : {}, r.retryLater && r.code !== 'backup_quota' ? { retryLater: true } : {}));
    }
    if (r && r.bucket && !state.bucket) state.bucket = r.bucket;
    // Stored keys with no bucket named: whether or not an index set one, they cannot be checked
    // against it or filed. Not recorded; a malformed answer.
    if (stored.size && !(r && r.bucket)) return fail('the uploader answered stored chunks without naming their bucket', spent);
    // Every usable stored chunk is recorded before any failure is returned, so the caller's index keeps it.
    const wrongPeriod = [];
    let noLock = false, badKey = null, shortLock = false;
    for (const [name, key] of stored) {
      if (!pending.has(name)) { badKey = badKey || 'for a chunk this run did not ask to store'; continue; }
      if (usedKeys.has(key)) { badKey = badKey || 'repeats a key already named'; continue; }
      const kp = keyOf(key) || (owner && ownerOf(key) !== owner ? `under account path ${ownerOf(key)}, not ${owner}` : null);
      if (kp && periodOnly(key) && (!owner || ownerOf(key) === owner)) { wrongPeriod.push(periodOfKey(key)); continue; }
      if (kp) { badKey = badKey || kp; continue; }
      if (ho) {
        // A hand-over chunk is stored unlocked; one that came back with a lock end was not granted as one.
        if (lockOf(name) !== null) { badKey = badKey || 'locked, which no hand-over chunk is'; continue; }
      } else {
        if (!Number.isSafeInteger(lockOf(name))) { noLock = true; continue; }
        // A lock shorter than this snapshot's manifest will get: the manifest could never name it.
        if (lockOf(name) < ctxManifestLock) { shortLock = true; continue; }
      }
      if (Buffer.byteLength(key) > MAX_KEY_LEN) { badKey = badKey || `longer than ${MAX_KEY_LEN} characters`; continue; }
      added.set(name, entryOf(name, key));
      usedKeys.add(key);
      owner = owner || ownerOf(key);
      objects[name] = key;
      estimate += Buffer.byteLength(key) - keyCharge;   // charged at keyCharge when it was sealed (only pending names reach here)
    }
    if (badKey) return fail(`a granted key is not one this snapshot can name (${badKey})`, spent);
    if (noLock) return fail('a stored chunk came back without its lock end', spent);
    if (shortLock) return fail('a stored chunk came back locked for less time than this snapshot\'s manifest would be', spent);
    if (wrongPeriod.length) return fail(`a chunk was granted in period ${wrongPeriod[0]}, not ${ctx.period} (a period boundary passed); start again in the new period (chunks granted there are not kept: they stay stored, unnamed, until their lock ends)`, Object.assign({ newPeriod: true, grantedPeriod: wrongPeriod[0] }, spent));
    // backup_quota: this period's allowance is spent (by earlier runs, or anything signing as this computer): not a
    // retry this period.
    if (r && r.code === 'backup_quota') return fail(`the period's backup allowance is used up: ${r.because || 'backup_quota'}`, Object.assign({ overAllowance: true }, refusalFields(r), r.unsure ? { unsure: r.unsure } : {}, spent));
    if (!r || !r.ok) return fail(`chunks could not be uploaded: ${(r && r.because) || 'no answer'}`, Object.assign({}, refusalFields(r), r && r.retryLater ? { retryLater: true } : {}, r && r.unsure ? { unsure: r.unsure } : {},
      r && r.otherEpoch !== undefined ? { otherEpoch: r.otherEpoch } : {}, spent));
    for (const name of pending.keys()) if (!objects[name]) return fail('the uploader reported success without a key for every chunk', spent);
    uploaded += pending.size;
    pending.clear(); pendingBytes = 0;
    if (planGb && deps.checkpoint && ++batchesSinceCheckpoint >= pos(deps.checkpointBatches, CHECKPOINT_BATCHES)) {
      batchesSinceCheckpoint = 0;
      // Awaited (kosmos#7746): backuprun's checkpoint writes the state with turns for the event loop, and two writes of
      // one file must never overlap.
      await deps.checkpoint(added, state.bucket);
    }
    return null;
  };

  /* kosmos#10544 c2b (plan poolwire-10544 section 3): each file's stat entry, built beside the walk. The tag, the set's
     build count and readStartMs are read once when the file's read begins; the entry is pushed only when the build count
     reads the same at push time and the stat is not racy. Any throw drops every entry, never the
     backup. statClock is the real wall clock (never deps.now, which tests fake). */
  const scan = typeof deps.scanFile === 'function' ? deps.scanFile : scanFile;
  const statClock = typeof deps.statClock === 'function' ? deps.statClock : Date.now;
  let eb = null;   // the entry being built for the current file, or null
  const dropEntries = () => { state.statEntriesDropped = true; eb = null; };
  /* The tag and the scan keys, kept per build of the known-secrets set (code review c2b 1 W5): the tag changes only when
     setKnownSecrets rebuilds, and every rebuild (one that throws included) raises knownSetBuilds, so one HMAC per build
     and one key string per distinct (keepKeys, lineBlocks) serve every file, instead of two HMACs and a new 64-character
     string per file (about 5 s and 57 MiB at 500,000 files). */
  const scanKeyFor = (f, builds) => {
    if (!keyCache || keyCache.builds !== builds) keyCache = { builds, tag: knownSecretsTag(poolNamingKey), keys: new Map() };
    if (keyCache.tag === null) return null;
    const tuple = JSON.stringify([Array.isArray(f.keepKeys) ? f.keepKeys : null, !!f.lineBlocks]);
    let key = keyCache.keys.get(tuple);
    if (key === undefined) { key = scanKeyOf(f, { tag: keyCache.tag, rulesHash, maxText }); keyCache.keys.set(tuple, key); }
    return key;
  };
  const startEntry = (f) => {
    eb = null;
    if (!state.statEntries || state.statEntriesDropped) return;
    try {
      if (typeof deps.entryHook === 'function') deps.entryHook(f);
      const builds = knownSetBuilds();
      const key = scanKeyFor(f, builds);
      if (key !== null) eb = { f, key, builds, readStartMs: statClock(), names: [], sealedBytes: 0 };
    } catch { dropEntries(); }
  };
  const pushEntry = (skippedEntry) => {
    const b = eb;
    eb = null;
    if (!b || !state.statEntries || state.statEntriesDropped) return;
    try {
      if (knownSetBuilds() !== b.builds) return;   // rebuilt during the file (A, B, A included): the tag alone cannot see that
      if (!Number.isFinite(b.readStartMs)) return;
      const before = BigInt(Math.floor(b.readStartMs) - RACY_MARGIN_MS) * 1000000n;
      if (!(BigInt(b.f.mtimeNs) < before && BigInt(b.f.ctimeNs) < before)) return;   // racy, or a stamp in the future
      const base = { path: b.f.path, size: b.f.size, mtimeNs: b.f.mtimeNs, ctimeNs: b.f.ctimeNs, ino: String(b.f.ino), scanKey: b.key };
      // deps.statEntryOf is a seam (no real walk builds an entry the table rejects); lazy, so loading this file loads
      // neither backuppooltable nor backupstate (plan review c2b 17 N1).
      const accept = typeof deps.statEntryOf === 'function' ? deps.statEntryOf : require('./backuppooltable').statEntryOf;
      const e = accept(skippedEntry ? Object.assign(base, { skipped: true })
        : Object.assign(base, { chunks: b.names.length, sealedBytes: b.sealedBytes, names: b.names }));
      if (e) state.statEntries.push(e);
    } catch { dropEntries(); }
  };
  const skipSure = (x) => { skip(x); pushEntry(true); };   // a skip decided by the content's size or shape alone

  /* kosmos#10544 c2c section 7: pool mode's batches. Each item holds a COPY of its piece (chunkBuffer's pieces are views of
     the whole file's buffer), and is sealed by storeBatch only if it is PUT. Before every storeBatch call: roomLeft on the
     newest full figure, then a re-gate with every demotion still pending. No empty call is ever sent. */
  const sealPool = typeof deps.poolSeal === 'function' ? deps.poolSeal : sealNamedChunk;
  const putPoolBatch = typeof deps.poolStoreBatch === 'function' ? deps.poolStoreBatch : storeBatch;
  let items = [], itemBytes = 0, pendingDem = [], roomDue = false;
  const queued = new Set();
  let stored = Object.create(null);   // pool name -> { key, lockedUntilMs }, the pool manifest's objects (released after its PUT)
  const poolFlush = async () => {
    if (!items.length) return null;
    if (roomDue && !roomLeft(lastRem, lastAt, run.charge, run.worstCase, run.weeklyCost)) return poolEnd('budget', POOL_ROOM_WHY);
    roomDue = false;
    if (pendingDem.length) {
      const rs = await poolRegate('walk', pendingDem, 0);
      pendingDem = [];
      if (rs) return rs;
    }
    const batch = items;
    items = []; itemBytes = 0;
    const sr = await putPoolBatch({ macRequest: deps.macRequest, fetch: deps.fetch, now, sleep: deps.sleep }, pin.table, batch,
      { owner: poolOwner, epoch: ctx.epoch, period: ctx.period, floorMs: ctxManifestLock, bucket: poolBucket(), demotedBefore }, run);
    queued.clear();
    // From every answer, before branching on ok (review 3 W2, review 5 W1).
    // Adopted only when the run has none, as from the pass; a different one on an ok answer is a move (below).
    const otherBucket = !!(sr && typeof sr.bucketPrefix === 'string' && sr.bucketPrefix && state.pool.bucketPrefix && sr.bucketPrefix !== state.pool.bucketPrefix);
    if (sr && typeof sr.bucketPrefix === 'string' && sr.bucketPrefix && !state.pool.bucketPrefix) state.pool.bucketPrefix = sr.bucketPrefix;
    for (const n of sr && Array.isArray(sr.demoted) ? sr.demoted : []) state.pool.demotedNames.add(n);
    // Only a full figure replaces the last one, and it keeps the charge storeBatch read it at (review 9 W1, 16 W3).
    // A figure without the charge it was read at is not adopted: the run's later, larger charge would grant more room.
    // The charge it was read at cannot be past the run's own: a larger one would subtract less than was spent.
    const usableFigure = sr && fullFigure(sr.remaining) && fullFigure(sr.chargeAtRemaining)
      && sr.chargeAtRemaining.objects <= run.charge.objects && sr.chargeAtRemaining.bytes <= run.charge.bytes;
    if (usableFigure) { lastRem = pairCopy(sr.remaining); lastAt = pairCopy(sr.chargeAtRemaining); roomDue = true; }
    if (!sr || sr.ok !== true) { const e = calleeEnd(sr, POOL_WALK_ENDS); return poolEnd(e, (sr && sr.because) || 'the pool walk gave no answer', poolStopFields(sr, e)); }
    // A figure the run cannot use in full (a count null, or no charge beside it) would let it spend on an older one
    // (review round 4 W3, round 6 W1).
    if (otherBucket) return poolEnd('moved', 'the pool walk answered under another bucket than this run\'s', { moved: 'bucket' });
    if (sr.remaining != null && !usableFigure) return poolEnd('budget', 'the pool walk answered a remaining figure it cannot use');
    // uploadManifest bounds a lock end by ITS clock reading plus LOCK_MAX_MS and an hour, so this reads the clock now,
    // not at the run's start: a long or suspended run would refuse locks the manifest takes.
    const tLock = now();
    if (!usable(tLock)) return fail('this computer\'s clock gave no usable time');   // fails closed, as at the start
    const lockMax = tLock + LOCK_MAX_MS + 3600 * 1000;
    for (const it of batch) {
      // Read once: the copy is what is checked and what is kept.
      let got = null;
      try { const g0 = sr.proved instanceof Map ? sr.proved.get(it.name) : null; got = g0 && typeof g0 === 'object' ? { key: g0.key, lockedUntilMs: g0.lockedUntilMs } : null; } catch { got = null; }
      // Its own pool key, locked at least to the manifest's floor: what the pool manifest names (review round 6 N2).
      if (!got || got.key !== poolKeyOf(ctx, it.name) || !Number.isSafeInteger(got.lockedUntilMs) || got.lockedUntilMs < ctxManifestLock
        || !(got.lockedUntilMs <= lockMax)) {   // the bound uploadManifest puts on a lock end (LOCK_MAX_MS)
        return poolEnd('weekly', 'the pool walk reported success without a key for every chunk');
      }
      stored[it.name] = got;
    }
    return null;
  };

  let fileIndex = -1;
  for (const f of listed.files) {
    fileIndex++;
    // Over the cap at walk time: its reserve is a skip entry only, so it is never read (one that shrank before
    // the read was stored past its reserve).
    if (f.size > maxFile) { skip({ path: f.path, why: `larger than ${Math.round(maxFile / 1024 / 1024)} MB, too large to scan` }); continue; }
    await pause();
    startEntry(f);
    const got = readListed(fs, f.rootReal, f, maxFile);
    if (!got.buf) { skip({ path: f.path, why: got.why }); continue; }
    // kosmos#10517 (reviews 3, 4): a room log is appended to (messages.ids.jsonl is also compacted by a rename, which
    // readListed refuses as replaced), and a busy board writes to it between the walk and the open. Its records are whole lines, so the walked bytes up to their last newline are the log as it stood: that is
    // kept, never a line half written (whether or not the log grew since the walk). One that grows during the read
    // itself is still skipped by readListed. A log with no whole line yet has nothing to keep.
    // Only a .jsonl (review 5): anything else in a room-log folder, such as the .DS_Store Finder leaves, is not cut.
    if (f.lineBlocks && /\.jsonl$/i.test(f.path) && got.buf.length > 0) {
      if (f.size === 0) { skip({ path: f.path, why: 'it grew while the snapshot was taken' }); continue; }
      const cut = got.buf.lastIndexOf(0x0a, Math.min(got.buf.length, f.size) - 1) + 1;
      if (cut <= 0) { skipSure({ path: f.path, why: 'it changed while the snapshot was taken (no whole line yet)' }); continue; }
      got.buf = got.buf.subarray(0, cut);
    }
    // Grown since the walk: its reserve was sized from the walk's size, and it is being written to.
    if (got.buf.length > f.size) { skip({ path: f.path, why: 'it grew while the snapshot was taken' }); continue; }
    if (f.keepKeys) {
      const kept = keptKeysVerdict(got.buf, f.keepKeys);
      if (!kept.kept) { (kept.kind === 'notObject' ? skipSure : skip)({ path: f.path, why: 'could not be read' }); continue; }   // never stored whole
      got.buf = kept.kept;
    }
    let d;
    if (got.buf.length > maxText && looksLikeText(got.buf)) {
      // kosmos#10517: a room log (a .jsonl its root names in lineBlocks) is never rotated, so it outgrows the cap; it is
      // scanned a block of whole lines at a time instead, each under the cap, with a turn between blocks.
      if (!(f.lineBlocks && /\.jsonl$/i.test(f.path))) { skipSure({ path: f.path, why: `text larger than ${Math.round(maxText / 1024 / 1024)} MB, too large to scan safely` }); continue; }
      d = await scanLineBlocks(f.path, got.buf, maxText, pause);
    } else d = scan(f.path, got.buf);
    if (d.action !== 'store') { (d.verdict === 'compressed' || d.verdict === 'lineTooLong' ? skipSure : skip)({ path: f.path, why: d.why || 'not stored' }); continue; }
    const data = d.data;
    // The reserve assumed at most twice the file's size; a copy past that would break the bound, so it is not stored.
    // (The +1 adds no chunk to upperBound's floor(2 * size / CDC.min) + 1: 2 * size + 1 is odd and CDC.min is even.)
    if (data.length > 2 * f.size + 1) { skipSure({ path: f.path, why: 'its redacted copy is over twice its size' }); continue; }
    if (d.redacted && d.redacted.length) { redacted.push({ path: f.path, kinds: d.redacted }); estimate += entryBytes(redacted[redacted.length - 1]); }
    const names = [];
    let pieceAt = 0, demotedHere = false;
    for (const piece of chunkBuffer(data)) {
      // Named first, sealed only if it will be uploaded (sealing every chunk re-encrypted the whole work
      // Kosmos on every run, to upload only what changed).
      await pause();
      const poolName = poolNamingKey ? chunkName(poolNamingKey, piece) : null;   // one HMAC feeds poolNames and the entry
      const name = poolMode ? poolName : chunkName(namingKey, piece);   // c2c: pool mode names no weekly chunk (P1)
      names.push(name);
      if (poolNames) poolNames.add(poolName);
      if (eb) {
        try {
          if (typeof deps.pieceHook === 'function') deps.pieceHook(piece);
          eb.names.push(poolName);
          eb.sealedBytes += sealedSizeOf(piece.length);
        } catch { dropEntries(); }
      }
      if (poolMode) {
        // The names test (D4), on every predicted row: the file is demoted at its first piece whose pool name is not
        // its row's, before that piece is queued, and reported once per kind.
        const row = prows[fileIndex];
        if (row.predicted && !demotedHere && (!Array.isArray(row.names) || pieceAt >= row.names.length || row.names[pieceAt] !== name)) {
          demotedHere = true;
          if (!reported.has(`names\0${row.path}`)) {
            reported.add(`names\0${row.path}`);
            pendingDem.push(Object.freeze({ path: row.path, row: vrows[fileIndex], kind: 'names', allProved: row.allProved }));
          }
        }
        pieceAt++;
        if (name in stored || queued.has(name)) continue;
        estimate += CHUNK_NAME_LEN + 6 + keyLen;   // the real pool key length, known before any grant
        const copy = Buffer.from(piece);
        queued.add(name);
        items.push({ name, seal: () => {
          const sealedPool = sealPool(memberPk, poolNamingKey, copy);
          if (!sealedPool || sealedPool.name !== name) throw new Error('a pool chunk was sealed under another name than it was given');
          return sealedPool.object;
        } });
        itemBytes += copy.length;
        if (itemBytes >= batchBytes || items.length >= poolBatchItems) { const stop = await poolFlush(); if (stop) return stop; }
        continue;
      }
      if (objects[name] || pending.has(name)) continue;
      const known = index.get(name);
      // Every name this snapshot references gets one objects entry: its JSON is counted once, here.
      // A key is charged at its byte length, which is its JSON length only because keyProblem allows plain segments
      // ([A-Za-z0-9._:-]); widen that rule and this charge must escape (pinned by the "a key with a quote" test).
      estimate += CHUNK_NAME_LEN + 6 + (known ? Buffer.byteLength(known.key) : keyCharge);
      if (known) { objects[name] = known.key; reused++; continue; }
      const sealed = sealNamedChunk(memberPk, namingKey, piece);
      if (sealed.name !== name) return fail('a chunk was sealed under another name than it was given');   // cannot differ today
      const { object } = sealed;
      pending.set(name, object); pendingBytes += object.length;
      if (pendingBytes >= batchBytes) { const stop = await flush(); if (stop) return stop; }
    }
    const entry = { path: f.path, size: data.length, sha256: crypto.createHash('sha256').update(data).digest('hex'), chunks: names };
    estimate += entryBytes(entry);
    // Between files only: mid-file the entry is not charged yet, and a stop here spends at most one more batch than needed.
    if (planGb && estimate > budget) return tooManyPieces();

    files.push(entry);
    pushEntry(false);
  }
  if (poolMode) {
    const stopP = await poolFlush();
    if (stopP) return stopP;
    if (typeof deps.onEstimate === 'function') deps.onEstimate(estimate);   // tests only (C16)
  }
  const stop = await flush();
  if (stop) return stop;
  // A backstop for a company: by construction (the check before the walk) it cannot fire. A plan's skips land here.
  if (estimate > budget) return planGb ? tooManyPieces() : fail(tooLargeWhy(), Object.assign({ tooLarge: true }, endedAs('tooLarge')));

  // Every chunk a file names, with its key and lock end, for the manifest uploader's checks. Not in pool mode: every pool
  // name misses both maps; the pool manifest's chunks are the stored map's (the manifest phase, below).
  const chunks = [];
  if (!poolMode) {
    for (const name of Object.keys(objects)) {
      const e = added.get(name) || index.get(name);
      if (!e) return fail('a chunk the manifest names has no stored key');
      chunks.push({ key: e.key, lockedUntilMs: e.lockedUntilMs });
    }
  }
  if (poolMode ? !Object.keys(stored).length : !chunks.length) return fail('there is nothing to back up: no file with content (empty files alone make no snapshot, since a manifest must name at least one chunk)', endedAs('nothing'));
  // A period boundary passed during the run: NO manifest grant is asked for. The manifest is sealed with
  // ctx.period, but the coordinator would file it under the period of the moment it is granted (its key and record), so a
  // restore looking it up by that period could not open it; and its lock would be the new period's, which earlier
  // chunks may not outlast. The run starts again in the new period, with its context and naming key.
  const tEnd = now();
  if (!usable(tEnd)) return fail('this computer\'s clock gave no usable time');   // fails closed, as at the start
  // This Mac's own clock saw a boundary pass during the run (it read ctx.period at the start, another now): no grant,
  // whatever the skew tolerance would allow (review 37). A context accepted as a neighbour at the start is judged by
  // the tolerance; the manifest key is checked after the grant either way.
  const crossed = periodOf(t) === ctx.period && periodOf(tEnd) !== ctx.period;
  if (!ho && (crossed || !periodsNear(tEnd).has(ctx.period))) return fail(`a period boundary passed during the snapshot (now ${periodOf(tEnd)}): start again in the new period`, Object.assign({ newPeriod: true }, endedAs('newPeriod')));
  // kosmos#10544 c3a2 (plan poolseal-10544 section 1): the pool manifest phase, its steps in this order. A separate
  // block with its own returns, so a weekly answer cannot pick up a pool field.
  if (poolMode) {
    // 1. Release what the phase no longer reads (section 8; items and queued are already empty).
    prows = null; vrows = null;
    // 2. Every chunk a file names is stored (a guard: every queued item is stored or the run already ended).
    for (const f of files) for (const n of f.chunks) if (!(n in stored)) return poolEnd('weekly', 'a chunk the manifest names has no stored key');
    // 3. The distinct pool names fit one manifest, before a seal is spent (uploadManifest would refuse it only after).
    //    Behind today's JSON budget (MAX_FILES caps files, not names) this guard is unreachable in production; it stays as a guard against
    //    spending a seal if that budget ever grows. deps.maxPoolPerManifest is a test seam only.
    const poolList = Object.keys(stored);
    if (poolList.length > pos(deps.maxPoolPerManifest, MAX_POOL_PER_MANIFEST)) return poolEnd('weekly', TOO_MANY_POOL_WHY);
    // 3b. kosmos#10544 c3b (plan poolunch-10544 sections 1 and 2): the pool hash, once, and the unchanged answer when it
    //     equals input.lastSealed and no name was demoted. After steps 2 and 3 (every name stored, the manifest could
    //     exist) and before steps 4 and 5: it spends nothing and needs no bucket (the key id in the hash covers it).
    //     The four hashed fields are one object, which step 6's manifest is built from, so the hash and the sealed
    //     manifest cannot disagree (code round 1 W3).
    const poolKeyId = namingKeyIdOf(poolNamingKey);
    const hashed = { files, redacted, skipped, skippedNotListed: skippedExtra };
    const poolHash = poolContentHash(ctx, memberPk, poolKeyId, hashed);
    const last = input.lastSealed;   // read once
    if (typeof last === 'string' && last === poolHash && state.pool.demotedNames.size === 0) {
      let statsWritten = true;
      try { poolStatWrites(pin.table, state, listed); } catch { statsWritten = false; }   // c3b step 3b (plan poolunch-10544 section 4)
      return { ok: true, unchanged: true, sealedHash: poolHash, files: files.length, skipped: skipped.length + skippedExtra,
        skippedList: skipped.slice(-SKIPS_REPORTED).reverse(), uploaded, reused, added, bucket: state.bucket,
        pool: { end: 'unchanged', fallThrough: false, reason: null, poolCount: poolList.length, statsWritten } };
    }
    // 4. A bucket is known: the manifest goes to the pool chunks' bucket.
    if (!state.pool.bucketPrefix) return poolEnd('weekly', NO_BUCKET_WHY);
    // 5. The pending demotions re-gated before the manifest grant (D2), roomLeft first whenever a full figure arrived,
    //    with nothing pending too (as poolFlush judges it).
    if (roomDue && !roomLeft(lastRem, lastAt, run.charge, run.worstCase, run.weeklyCost)) return poolEnd('budget', POOL_ROOM_WHY);
    roomDue = false;
    if (pendingDem.length) {
      const rs = await poolRegate('walk', pendingDem, 0);
      if (rs) return rs;
    }
    pendingDem = null;
    // 6. The manifest (P1): the weekly shape with the pool naming key and pool keys only; nothing from the index.
    let poolObjects = {};
    for (const n of poolList) poolObjects[n] = stored[n].key;
    let pm = Object.assign({ format: FORMAT, takenAt: new Date(t).toISOString(), namingKeyId: poolKeyId, namingKey: poolNamingKey.toString('base64'),
      objects: poolObjects }, hashed);   // step 3b's hashed fields, the same object (code round 1 W3)
    if (proofKey !== undefined) pm.memberProof = memberProof(proofKey, ctx, crypto.createPublicKey(deviceKey));
    // 7. Sealed as the weekly one is, then the manifest, its objects and the files released (the count kept).
    let poolSealedHere = null;
    let sealedP = await sealOffThread(memberPk, deviceKey, ctx, pm, Object.assign({ report: (how, why) => { poolSealedHere = how === 'here' ? why : null; } },
      deps.sealWorkerFile ? { workerFile: deps.sealWorkerFile } : {},   // sealWorkerFile: tests only
      typeof deps.memoryAt === 'function' ? { memoryAt: deps.memoryAt } : {}));   // memoryAt: tests only (M2, section 8)
    pm = null; poolObjects = null;
    const fileCount = files.length;
    files.length = 0;
    // 8. D3: four grant asks at most, each of which a replay can charge twice, must fit the worst case before the first.
    //    No roomLeft here: step 5's cannot pass where this one would fail (the manifest reaches it only through worstCase).
    const size = sealedP.length;
    if (run.charge.bytes + 2 * (MAX_REGRANTS + 1) * size > run.worstCase.bytes) return poolEnd('budget', MANIFEST_BYTES_WHY);
    // 9. The caller keeps its manifest request count on disk first; a refusal ends the pool run, never fails it.
    if (typeof deps.beforeManifest === 'function' && (await deps.beforeManifest(added, state.bucket)) !== true) {
      return poolEnd('weekly', 'this computer could not keep the backup state, so no manifest was asked for');
    }
    // 10. The grant and PUT: each counted ask charged the size, and again when its first delivery was refused replayed.
    const dPool = Object.assign({}, deps, {
      onManifestAsk: () => { deps.onManifestAsk(); run.charge.bytes += size; },
      onManifestReplay: () => { run.charge.bytes += size; } });
    // uploadManifest takes the earliest lock of the chunks as its floor: the lowest PROVED lock (parent section 3).
    const m = await putManifest(dPool, sealedP, { bucket: state.pool.bucketPrefix, chunks: Object.values(stored), epoch: ctx.epoch, snapshot: ctx.snapshot, poolCount: poolList.length });
    if (!m || m.ok !== true) {
      const why = `the manifest could not be uploaded: ${(m && m.because) || 'no answer'}`;
      const code = m && typeof m.code === 'string' && m.code ? { code: m.code } : {};
      if (poolListsUsedUp(m)) return poolEnd('poolLists', why, code);
      if (m && m.code === 'backup_pool_off') return poolEnd('poolOff', why, code);
      if (m && m.otherBucket) return poolEnd('moved', why, { moved: 'bucket' });
      if (m && m.otherEpoch !== undefined) return poolEnd('moved', why, { moved: 'epoch' });
      if (m && m.code && STATE_CODES.has(m.code)) return poolEnd('member', why, code);
      const tNow = now();
      if (m && m.outlastsChunks && usable(tNow) && periodOf(tNow) !== periodOf(t)) return poolEnd('newPeriod', why, { newPeriod: true });
      return poolEnd('weekly', why, Object.assign(code, m && m.unsure ? { unsure: m.unsure } : {}));
    }
    // The key check, with the pool owner (the index's owner can differ).
    const pmk = keyOf(m.key) || (ownerOf(m.key) !== poolOwner ? 'under another account path' : null);
    if (pmk && periodOnly(m.key) && ownerOf(m.key) === poolOwner) {
      return fail(`the manifest was stored under a key ${pmk} (a period boundary passed as it was granted): start again in the new period`,
        { chargedPeriod: periodOfKey(m.key), pool: { end: 'newPeriod', fallThrough: true, reason: 'failure', newPeriod: true, grantSpent: true } });
    }
    if (pmk) return poolEnd('weekly', `the manifest was stored under a key that is not this snapshot's (${pmk})`, { grantSpent: true });
    const manifestKey = m.key;
    stored = null; sealedP = null;
    // 11. The pending record (D4, memory only), then the list; every end after it clears the record.
    const table = pin.table;
    table.setPending({ manifestKey, period: ctx.period, epoch: ctx.epoch, memberKeyId: mkid, bucket: state.pool.bucketPrefix, names: poolList, poolCount: poolList.length });
    try {
      const sendList = typeof deps.poolSendList === 'function' ? deps.poolSendList : sendPoolList;
      const lr = await sendList({ macRequest: deps.macRequest, fetch: deps.fetch, now, poolExtendPass: deps.poolExtendPass, memoryAt: deps.memoryAt }, table, { manifestKey, names: poolList },
        { owner: poolOwner, epoch: ctx.epoch, floorMs: ctxManifestLock }, run, { lastRem: pairCopy(lastRem), lastAt: pairCopy(lastAt), bucketPrefix: state.pool.bucketPrefix });
      // From every answer, before any branch (as the walk's pass, section 6 "The caller's read").
      for (const n of Array.isArray(lr && lr.demoted) ? lr.demoted : []) state.pool.demotedNames.add(n);
      if (!lr || lr.ok !== true) { const e = calleeEnd(lr, POOL_LIST_ENDS); return poolEnd(e, (lr && lr.because) || 'the pool list gave no answer', poolStopFields(lr, e)); }
      if (lr.complete !== true) return poolEnd('abandon', 'the pool list answered without completing');
      // 12. COMPLETE: the table writes, in memory (section 7; d compacts and writes the state file). A throw in them
      //     keeps the answer ok: the manifest and its list are complete on the relay.
      table.setPending(null);
      let statsWritten = true;
      try {
        table.setManifestNames(poolList);
        if (typeof deps.memoryAt === 'function') { try { deps.memoryAt('after-manifest-names'); } catch { /* a reading never stops the run */ } }   // tests only (M2, section 8)
        poolStatWrites(table, state, listed);
      } catch { statsWritten = false; }
      // D9: a stored snapshot's answer (backuprun, withRun and personalbackup read it as one), poolNames left out.
      return Object.assign({ ok: true, manifestKey, sealedHash: poolHash, files: fileCount, skipped: skipped.length + skippedExtra, skippedList: skipped.slice(-SKIPS_REPORTED).reverse(), uploaded, reused, added, bucket: state.bucket },
        poolSealedHere ? { sealedInProcess: poolSealedHere } : {}, { pool: { end: 'complete', fallThrough: false, reason: null, poolCount: poolList.length, statsWritten } });
    } finally { table.setPending(null); }
  }
  // The weekly manifest, built only here: pool mode never builds or signs it.
  const manifest = {
    // namingKey (#5535): the period's naming key itself, so a restore has it from the sealed, device-signed manifest
    // rather than from a stored wrap, which is unauthenticated (engine/backupkeys.js) and kept nowhere. The manifest is
    // sealed to the member public key, as a wrap would be. The 1024 bytes the estimate starts at cover it (the fixed
    // fields come to about 270 with it).
    format: FORMAT, takenAt: new Date(t).toISOString(), namingKeyId, namingKey: namingKey.toString('base64'),   // t: the reading already checked
    files, objects, redacted, skipped, skippedNotListed: skippedExtra,
  };
  // kosmos#7404 slice D: a personal backup's only proof of who made it (backupformat.js). About 170 bytes, inside the
  // 1024 above. A company run passes no proofKey and its manifest is unchanged.
  if (proofKey !== undefined) manifest.memberProof = memberProof(proofKey, ctx, crypto.createPublicKey(deviceKey));
  // kosmos#12032: unchanged since the period's last completed manifest (input.lastSealed, kept by backuprun only after a
  // manifest was stored): no seal and no grant. A hand-over always sends its manifest.
  const sealedHash = contentHash(ctx, memberPk, namingKeyId, manifest);
  if (!ho && typeof input.lastSealed === 'string' && input.lastSealed === sealedHash) {
    return { ok: true, unchanged: true, sealedHash, files: files.length, skipped: skipped.length + skippedExtra, skippedList: skipped.slice(-SKIPS_REPORTED).reverse(), uploaded, reused, added, bucket: state.bucket };
  }
  // Cannot throw on this content: file and redacted paths passed pathProblem, skipped ones are walk paths, every other value is a fixed sentence, a number,
  // hex or a key of plain segments, and the context and keys were checked before anything was read. If it ever did,
  // takeSnapshot's catch returns `added` intact.
  // kosmos#7746: sealed in a worker; a worker refusal rejects with an Error, which takeSnapshot's catch handles as above.
  let sealedHere = null;
  const sealed = await sealOffThread(memberPk, deviceKey, ctx, manifest, Object.assign({ report: (how, why) => { sealedHere = how === 'here' ? why : null; } },
    deps.sealWorkerFile ? { workerFile: deps.sealWorkerFile } : {}));   // sealWorkerFile: tests only
  // kosmos#12032: the caller keeps its count of manifest requests on disk before any is sent; one it cannot keep asks
  // for nothing (a request sent uncounted could pass the period's allowance unseen). It is handed what this run has
  // uploaded and where, so the write keeps every chunk a checkpoint kept (review 3).
  if (!ho && typeof deps.beforeManifest === 'function' && (await deps.beforeManifest(added, state.bucket)) !== true) {
    return fail('this computer could not keep the backup state, so no manifest was asked for', { retryLater: true });
  }
  // kosmos#7118: with the snapshot id the manifest is sealed under, so a restore (or the console) can open it.
  const m = await putManifest(deps, sealed, ho ? { bucket: state.bucket, chunks, handover: ho } : { bucket: state.bucket, chunks, epoch: ctx.epoch, snapshot: ctx.snapshot });
  if (!m || !m.ok) {
    // outlastsChunks: the named chunks lock out too soon for this manifest. Every lock was checked against this period's
    // manifest lock, so in practice Monday passed since (a FRESH reading says so; the one above cannot). Else
    // it is the index's (staleIndex, only when there is one).
    const tNow = now();
    const passed = m && m.outlastsChunks && usable(tNow) && periodOf(tNow) !== periodOf(t);   // a boundary since the start
    // otherBucket: the coordinator now grants to another bucket. With an index, drop it; without one, this
    // run's chunks are in the abandoned bucket, so none is handed back to be kept as an index.
    // With or without an index, every chunk this run stored is in that bucket: none is handed back, and no bucket is named.
    if (m && m.otherBucket) { added.clear(); state.bucket = null; }
    return fail(`the manifest could not be uploaded: ${(m && m.because) || 'no answer'}`, Object.assign({}, refusalFields(m),
      // backup_quota on the manifest grant is the period's allowance, as on chunks: not this period, never a retry.
      m && m.code === 'backup_quota' ? { overAllowance: true } : (m && m.retryLater ? { retryLater: true } : {}),
      m && m.unsure ? { unsure: m.unsure } : {},
      passed ? { newPeriod: true } : (m && m.outlastsChunks && index.size ? { staleIndex: true } : {}),
      m && m.otherBucket && index.size ? { staleIndex: true } : {}, m && m.grantSpent !== undefined ? { grantSpent: m.grantSpent } : {},
      m && m.otherEpoch !== undefined ? { otherEpoch: m.otherEpoch } : {},
      // kosmos#8738: a hand-over's manifest grant moves the record to `packed`, so once it was granted no new try can
      // replace this manifest (a new naming key gives a new hash; the coordinator re-grants the same hash only). What
      // the sender needs to send THIS manifest again: its sealed bytes and the chunks it names (all stored by now).
      // Also when the grant's answer was lost (it may have been granted): no refusal code, and no status at all or a 5xx
      // (a gateway that timed out after the coordinator granted it). Never after a refusal (a 4xx, a 429). If the record
      // stayed `packing`, the next try removes the kept files first.
      ho && m && (m.grantSpent === true || (m.grantSpent === undefined && !m.code && lostAnswer(m))) && !m.otherBucket && state.bucket ? { resend: { bytes: sealed, bucket: state.bucket, chunks } } : {}));
  }
  // The manifest's key must be this context's: Monday 00:00 UTC can pass between the check above and the
  // coordinator signing the grant, and uploadManifest checks only the owner. A key in another period files the manifest
  // where a restore looking it up by period cannot open it; said, not hidden (it is stored and locked either way).
  const mk = keyOf(m.key) || (owner && ownerOf(m.key) !== owner ? 'under another account path' : null);
  // newPeriod only when the period is what differs; another org or a malformed key is a plain failure.
  if (mk && periodOnly(m.key) && (!owner || ownerOf(m.key) === owner)) return fail(`the manifest was stored under a key ${mk} (a period boundary passed as it was granted): start again in the new period`, { newPeriod: true, grantSpent: true, chargedPeriod: periodOfKey(m.key) });
  if (mk) return fail(`the manifest was stored under a key that is not this snapshot's (${mk})`, { grantSpent: true });
  // sealedInProcess: the seal worker could not be used, so the board waited for the seal (kosmos#7746); its value says
  // which way ('not-sent', 'no-worker', 'worker-ended', 'no-answer').
  return Object.assign({ ok: true, manifestKey: m.key, sealedHash, files: files.length, skipped: skipped.length + skippedExtra, skippedList: skipped.slice(-SKIPS_REPORTED).reverse(), uploaded, reused, added, bucket: state.bucket }, poolNames ? { poolNames: [...poolNames] } : {}, sealedHere ? { sealedInProcess: sealedHere } : {});
}

/* kosmos#7746: the manifest sealed in a worker thread (engine/backupseal-worker.js), so the board is not frozen for the
   seal (one block of 1.6 to 1.8 s at 477,000 chunks, measured). The main thread keeps one JSON.stringify of the manifest
   and the copy of that string into the worker's message. The worker parses it and seals it as sealManifest would here; a
   seal error comes back as a throw, as it would here. A worker that cannot start, ends without answering, or does not
   answer within SEAL_WAIT_MS seals here instead: never no seal. opts.report(how, why), told 'worker', or 'here' with a
   reason below, says which sealed (snapshotInner uses it to flag a run sealed here; tests check the path).
   opts.workerFile, opts.waitMs, opts.onWorker and opts.memoryAt are for tests only. opts.memoryAt(point) is called
   synchronously at 'after-stringify' and 'after-post' (kosmos#10544 c3a3, section 8's M2 readings); absent, nothing is
   read, and a synchronous throw from it is ignored (the hook must be synchronous: a returned promise is not awaited,
   and a rejected one is an unhandled rejection). */
const SEAL_WAIT_MS = 10 * 60 * 1000;
/* JSON.stringify would quietly rewrite values sealManifest's canonicalJson refuses (undefined dropped, NaN to null, -0 to
   0, a Date to a string), and the worker would then seal the rewritten manifest. This replacer refuses them instead, so
   such a manifest is sealed here, where canonicalJson refuses it as it always did. It reads the value before toJSON
   (this[key]). Measured: about 60 to 150 ms more than a plain stringify at 477,000 chunks. Not mirrored, because each
   needs a look at every object's own keys: an array's extra properties, symbol keys and hidden properties, which
   JSON.stringify drops; the snapshot builds none of them. An object carrying a callable toJSON, own or not, is refused
   (JSON.stringify would call it before this replacer saw the result). */
function sealable(key, value) {
  const v = this[key];
  if (v === null || typeof v === 'string' || typeof v === 'boolean') return value;
  if (typeof v === 'number') {
    if (!Number.isFinite(v) || Object.is(v, -0) || (Number.isInteger(v) && !Number.isSafeInteger(v))) throw new Error('not sealable');
    return value;
  }
  if (Array.isArray(v)) return value;
  if (typeof v === 'object') {
    // A toJSON is called by JSON.stringify before this sees its result, so an object carrying one is refused whole.
    const proto = Object.getPrototypeOf(v);
    if ((proto === Object.prototype || proto === null) && typeof v.toJSON !== 'function') return value;
  }
  throw new Error('not sealable');   // undefined, a function, a symbol, a bigint, a Date or any other class
}
function sealOffThread(memberPk, deviceKey, ctx, manifest, opts = {}) {
  const report = typeof opts.report === 'function' ? opts.report : () => {};
  const file = opts.workerFile || require('node:path').join(__dirname, 'backupseal-worker.js');
  const waitMs = Number.isSafeInteger(opts.waitMs) && opts.waitMs > 0 ? opts.waitMs : SEAL_WAIT_MS;
  return new Promise((resolve, reject) => {
    let settled = false, w = null, timer = null;
    const done = () => { settled = true; if (timer) clearTimeout(timer); };
    // The seal here, as before this change, so it freezes the board for the seal's time again; `why` says which way the
    // worker could not be used: 'not-sent' (the manifest or keys could not be handed over), 'no-worker' (no worker could
    // be made at all), 'worker-ended' (it failed, a missing worker file included, or ended without answering), 'no-answer' (none within the wait).
    let json;
    const here = (why) => {
      done();
      json = null;   // the string is not held while the seal is made here
      if (w) w.terminate().catch(() => {});
      try { report('here', why); } catch { /* a report hook never stops the seal */ }
      try { resolve(sealManifest(memberPk, deviceKey, ctx, manifest)); } catch (err) { reject(err); }
    };
    // A member key that is not bytes is not handed over (Uint8Array would quietly turn it into another one).
    if (!Buffer.isBuffer(memberPk) && !(memberPk instanceof Uint8Array)) { here('not-sent'); return; }
    try { json = JSON.stringify(manifest, sealable); } catch { here('not-sent'); return; }   // before any worker starts
    if (typeof opts.memoryAt === 'function') { try { opts.memoryAt('after-stringify'); } catch { /* a reading never stops the run */ } }
    try { w = new (require('node:worker_threads').Worker)(file); } catch { w = null; here('no-worker'); return; }
    w.once('message', (m) => {
      if (settled) return;
      // The worker failed without the seal refusing (its copy or its post): sealed here, and said so.
      if (!(m && (m.ok || m.refused))) { here('worker-ended'); return; }
      let sealed = null;
      if (m && m.ok) {
        try { sealed = Buffer.from(m.sealed.buffer, m.sealed.byteOffset, m.sealed.byteLength); } catch { sealed = null; }
        if (!sealed) { here('worker-ended'); return; }   // an answer in a shape this side cannot read
      }
      done();
      w.terminate().catch(() => {});
      try { report('worker'); } catch { /* a report hook never stops the seal */ }
      if (sealed) resolve(sealed);
      else reject(new Error(m.message || 'the manifest could not be sealed'));   // the seal itself refused
    });
    // An answer that cannot be read arrives as messageerror, with no message, error or exit after it.
    w.once('messageerror', () => { if (!settled) here('worker-ended'); });
    w.once('error', () => { if (!settled) here('worker-ended'); });
    w.once('exit', () => { if (!settled) here('worker-ended'); });
    timer = setTimeout(() => { if (!settled) here('no-answer'); }, waitMs);
    if (timer.unref) timer.unref();   // the live worker keeps the process up; the timer never does on its own
    // Tests only, once every listener is attached, so a hook that throws still leaves the worker's events handled.
    if (typeof opts.onWorker === 'function') { try { opts.onWorker(w); } catch { here('worker-ended'); return; } }
    try {
      w.postMessage({ memberPk: new Uint8Array(memberPk), deviceKey, ctx, json });
      json = null;   // not held past the post, so a fallback seal does not also hold it
      if (typeof opts.memoryAt === 'function') { try { opts.memoryAt('after-post'); } catch { /* a reading never stops the run */ } }
    } catch { json = null; if (!settled) here('not-sent'); }
  });
}

/** The most chunk objects one period can hold for this run: a company's allowance, or a personal plan's (kosmos#7746: the
 *  state's index is capped at the same number, so the two limits cannot differ by accident). */
function indexCapFor(planGb) {
  return Number.isSafeInteger(planGb) && planGb > 0 ? Math.max(CHUNK_ALLOWANCE, planGb * PLAN_OBJECTS_PER_GB) : CHUNK_ALLOWANCE;
}

module.exports = {
  handoverContext,
  indexCapFor, sealOffThread, MANIFEST_JSON_BUDGET, PLAN_MANIFEST_JSON_BUDGET, periodOf, memberKeyIdOf, listFiles, listRoots, rootsOf, readListed, looksLikeText, yielder, takeSnapshot, rootNameProblem, MAX_FILE, MAX_TEXT, BATCH_BYTES, MAX_FILES, POOL_BATCH_ITEMS,
  poolAnswer,   // exported for its unit check (C17): no reachable ending today carries a key outside the named flags
  // kosmos#10544 c3a2: exported for C1 (the two hashes) and for the checks that assert a stop's exact sentence.
  poolContentHash, contentHash, TOO_MANY_POOL_WHY, NO_BUCKET_WHY, MANIFEST_BYTES_WHY, POOL_ROOM_WHY,
  // kosmos#10544 poolswitch (plan poolswitch-10544 4.6): the bounds the pool gate prices with, in the same arithmetic.
  chunksMax, sealedMax, entryBytes, CHUNK_NAME_LEN, MAX_KEY_LEN,
};
