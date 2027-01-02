'use strict';
/**
 * kosmos#10544 poolup (plan 5.23, section 1): the chunk pool's NAME TABLE, its own file beside the backup state file
 * (engine/backupstate.js), at a FIXED path per (org, member), so a downgrade that rebuilds the state's pool block from
 * three fields cannot lose where it is. Older builds never touch it. Owner-only (0600) in the state's 0700 folder.
 *
 * The file is lines of JSON. The first is the HEADER { t: 'h', v: 1, namingKeyId, epoch, memberKeyId }: whose table it
 * is. The rest is an append-only JOURNAL, compacted atomically (temp file, then rename). Records:
 *   { t: 'c', n, md5, size, period }   a seal APPENDED just before a PUT of that name (flushed to disk first)
 *   { t: 'p', n, md5, size, lock }     that seal is PROVED (P2 holds for it), with its lock (ms); again with a later lock
 *                                      when it is extended
 *   { t: 'd', n }                      the PROVED name is a CANDIDATE again, keeping its proved seal (demoted, evicted)
 *   { t: 'x', n }                      the name's seals are dropped (the relay answered unknown: no row, no object)
 *   { t: 'a', n, md5, size }           that seal of a FULL candidate is SET ASIDE (c2a, plan section 3): it no longer
 *                                      counts toward MAX_SEALS, so a new seal can be added, but a HEAD is still compared
 *                                      against it. A proof clears it (the replacing PUT's 200, or a HEAD that settled the
 *                                      name), and a drop drops it with the name
 *   { t: 's', path, ... }              a stat cache entry (statEntryOf), written by compaction
 *   { t: 'm', n }                      one name of the last completed manifest, written by compaction
 *   { t: 'q', pending }                the pending manifest (section 5), written by compaction; DISCARDED by every load
 *                                      (it exists only inside the run that saved it)
 * A name is raw 32 bytes, written as 64 hex. A seal is { md5 (32 hex), size (bytes), period (ISO week) }; a name holds
 * at most MAX_SEALS, never two with the same md5 and size (a retry of the same sealed bytes adds nothing), and an
 * earlier seal is never replaced (each seal is randomized, and any earlier one may be the object S3 holds).
 *
 * A torn last line (no newline: a crash mid-append) is dropped, and the next append cuts it off the file first. Any other
 * line that does not parse or validate fails the load with code 'corrupt' (the caller sets rotationOwed); a read error
 * (EIO, EMFILE) fails it with code 'io' and owes nothing; a step past its deadline fails with code 'deadline'; a header
 * that is not the block's fails it with 'mismatch' (a reading, taken first); a table past the caller's byte cap, or too
 * large for one read or one string, fails with 'toolarge' (the 2d caller sets rotationOwed, poolswitch D12). Every step is asynchronous and yields every LINES_PER_TURN
 * lines, so a large table never holds the event loop.
 *
 * fileFor(org, member)            the table's path (backupstate.tableFileFor: the state file's name with .pooltable)
 * headerFor(block)                the header a table for this pool block carries
 * readHeader(org, member, { deadlineMs, now }) { exists: false } | { exists: true, header (null when the first line is unreadable) }
 * reading(block, info)            plan section 1's readings at 2d: 'MOVED' | 'FRESH' | 'ADOPT' | 'STRAY' | 'MISSING' |
 *                                 'MISMATCH' | 'MATCH' (rotation owed is judged by the caller first)
 * The UNKNOWN reading (no block, or a legacy one, and a table file present) is taken when the STATE FILE is parsed, in
 *   backupstate.readState, which owns this path (tableFileFor), so neither module requires the other's reads.
 * startTable(org, member, block)  an empty table for the block (header only), replacing any file there: FRESH, MOVED and
 *                                 STRAY. The caller records tableKeyId only after it resolves
 * loadTable(org, member, block, { deadlineMs, now, maxBytes }) -> table: the MATCH case. Throws coded errors as above.
 *                                 maxBytes (a positive safe integer; absent or anything else is no cap): a file larger
 *                                 fails 'toolarge' before it is read (kosmos#10544 poolswitch D12)
 * table.entry(name) -> Promise of a copy { proved: proof | null, seals: [seal], aside: [seal] }, or null for no entry
 * table.setAside(name): c2a's set-aside, answering the seal set aside, or false
 * table.addSeal / prove / demote / drop: append the record, then change memory (one job at a time per path, compaction
 *                                 included; memory is never ahead of the file)
 * table.setStat / dropStat / setManifestNames / setPending: memory only, written by compact
 * table.peek(name): c2b, synchronous: the name's { proved, seals, aside } as copies, or null. Refuses as a job does
 *                                 (broken 'deadline', unsettled 'deadline', stale 'io') and throws 'busy' while a job on
 *                                 the path is queued or running
 * table.statOf(path): c2b, synchronous: a copy of that path's stat entry, or null; the same refusals as peek
 * table.compact({ keepPaths?, evict?, deadlineMs, now }): the whole table, atomically. keepPaths, when given, keeps
 *                                 only the stat entries for those paths. evict { indexCap, keepNames? }, when given,
 *                                 applies the PROVED cap (plan section 1): past indexCap plus the names the kept stat
 *                                 entries use, the PROVED entries with the OLDEST lock lose their proof and keep their seal
 *                                 as a candidate, never a name of the last completed manifest, the pending manifest or
 *                                 keepNames (this run's predictions). Answers { evicted }
 * table.counts() -> Promise { names, proved, seals } (seals counts each proved entry's proved seal and set-aside seals too); sealCapFor(indexCap) is the seal cap (four times indexCap)
 * table.oldestSealNames(n) -> Promise of up to n names with no proof, oldest seal period first: what the HEAD pass asks about at
 *                                 the seal cap (an `unknown` answer is then table.drop)
 */
const fs = require('fs');
const path = require('path');
const backupstate = require('./backupstate');
const backupkeys = require('./backupkeys');

const NAME_RE = /^[0-9a-f]{64}$/;
const HEX32_RE = /^[0-9a-f]{32}$/;
const HEX64_RE = /^[0-9a-f]{64}$/;
const PERIOD_RE = /^[0-9]{4}-W(0[1-9]|[1-4][0-9]|5[0-3])$/;
const EPOCH_RE = /^[1-9][0-9]{0,15}$/;
const DEC_RE = /^(0|[1-9][0-9]{0,30})$/;
const SIGNED_DEC_RE = /^(0|-?[1-9][0-9]{0,30})$/;   // a time before 1970 is negative
const MAX_SEALS = 4;
const SEAL_CAP_FACTOR = 4;       // plan section 1: seals have their own cap, four times indexCapFor
// Refuses what compact's evict refuses: a NaN cap would never read as reached, so the HEAD pass would never run (review a3 round 3).
const sealCapFor = (indexCap) => {
  if (!Number.isSafeInteger(indexCap) || indexCap < 0) throw new TypeError('backuppooltable: sealCapFor needs a whole indexCap');
  return SEAL_CAP_FACTOR * indexCap;
};
const LINES_PER_TURN = 5000;
const MAX_PATH = 32768;          // a Windows long path
const isStr = (re, v) => typeof v === 'string' && re.test(v);
const asideOf = (e) => e.aside || [];
const isPosInt = (n) => Number.isSafeInteger(n) && n > 0;
const isCount = (n) => Number.isSafeInteger(n) && n >= 0;
const turn = () => new Promise((resolve) => setImmediate(resolve));
/* The k least items by less(), in order, without sorting them all in one turn (plan section 1: bounded work per turn,
   review a3 round 1): a max-heap of size k, fed one item at a time, then drained; step() runs after every item. */
async function leastK(items, k, less, step) {
  const h = [];
  const up = (i) => { while (i > 0) { const p = (i - 1) >> 1; if (!less(h[p], h[i])) break; [h[p], h[i]] = [h[i], h[p]]; i = p; } };
  const down = (i) => {
    for (;;) {
      const l = 2 * i + 1, r = l + 1;
      let m = i;
      if (l < h.length && less(h[m], h[l])) m = l;
      if (r < h.length && less(h[m], h[r])) m = r;
      if (m === i) return;
      [h[m], h[i]] = [h[i], h[m]]; i = m;
    }
  };
  if (k <= 0) return [];
  for (const x of items) {
    if (h.length < k) { h.push(x); up(h.length - 1); } else if (less(x, h[0])) { h[0] = x; down(0); }
    await step();
  }
  const out = new Array(h.length);
  for (let i = h.length - 1; i >= 0; i--) {   // drained largest first, so out ends least first
    out[i] = h[0];
    const last = h.pop();
    if (h.length) { h[0] = last; down(0); }
    await step();
  }
  return out;
}
// A disk that cannot flush (some network and FUSE mounts): as securewrite's flushOrThrow (FLUSH_UNSUPPORTED), the flush
// is skipped, since no stronger guarantee is possible there (review a2 round 3).
/* Undefined on win32 (#1732 fs-const-platform-flag): captured here and ORed in undefined-safe. Where it is missing, the
   lstat refusal of a link before each open and the inode and size checks on the file actually opened are the guard (the
   link tests run on Windows too, review a2 round 15). */
const NOFOLLOW = fs.constants.O_NOFOLLOW;
const FLUSH_UNSUPPORTED = new Set(['EINVAL', 'ENOTSUP', 'EOPNOTSUPP', 'ENOSYS']);
const noFlush = (err) => !!err && (FLUSH_UNSUPPORTED.has(err.code) || (process.platform === 'win32' && (err.code === 'EPERM' || err.code === 'EISDIR')));
const APPEND_TIMEOUT_MS = 60_000;
// Paths with an abandoned write that has not settled: no table is loaded or started there until it has (review a2 round 4).
const unsettled = new Map();      // path -> count of abandoned writes not yet settled (two tables on one path, review a2 round 5)
function markUnsettled(f, settled) {
  unsettled.set(f, (unsettled.get(f) || 0) + 1);
  settled.then(() => { const n = (unsettled.get(f) || 1) - 1; if (n > 0) unsettled.set(f, n); else unsettled.delete(f); });
}
const queues = new Map();         // path -> the tail of its job queue (Table.serial)
// path -> a count of the writes to it in this process. A table writes only at the count it last saw (its load, start or
// own write): any other table's write, failed or whole, makes it stale, and a stale table never cuts, writes or renames
// (review a2 round 10: no size check can tell another table's bytes from a torn tail of the same length).
const gens = new Map();
const genOf = (f) => gens.get(f) || 0;
const bumpGen = (f) => { const g = genOf(f) + 1; gens.set(f, g); return g; };
/* One queue per PATH, shared by every table on it and by startTable: no two writes to one path at once (rounds 9, 11). */
/* path -> jobs queued or running (kosmos#10544 c2b). Raised when a job is queued and lowered INSIDE the job's own promise,
   before its caller's await resumes: the queue map's entry outlives an awaited job by a turn (plan review c2b 6 W2), so
   the synchronous readers (peek, statOf) test this count, never the map. */
const pending = new Map();
const pendingOf = (f) => pending.get(f) || 0;
function onPath(f, job) {
  pending.set(f, pendingOf(f) + 1);
  const lower = () => { const n = pendingOf(f) - 1; if (n > 0) pending.set(f, n); else pending.delete(f); };
  const mine = (queues.get(f) || Promise.resolve()).then(async () => { try { return await job(); } finally { lower(); } });
  const tail = mine.catch(() => {});
  queues.set(f, tail);
  tail.then(() => { if (queues.get(f) === tail) queues.delete(f); });
  return mine;
}
function refuseStale(t, f) {
  if (t.gen !== genOf(f)) throw coded('io', 'another table wrote the name table in this run', Object.assign(new Error('stale'), { code: 'ESTALE' }));
}
const refuseUnsettled = (f) => { if (unsettled.has(f)) throw coded('deadline', 'an earlier write to the name table has not settled'); };
/* A promise raced against an absolute deadline (ms, as clock() reads), rejecting 'deadline'; Infinity races nothing. */
async function within(promise, deadline, clock, what) {
  const left = deadline - clock();
  // Past the largest timer Node keeps (about 24.8 days) a timer fires at once, so a deadline that far off races nothing (round 7).
  if (!Number.isFinite(left) || left > 2147483647) return promise;
  let timer;
  const late = new Promise((_, reject) => {
    timer = setTimeout(() => reject(coded('deadline', `the name table ${what} passed its deadline`)), Math.max(0, left));
    if (timer.unref) timer.unref();
  });
  try { return await Promise.race([promise, late]); } finally { clearTimeout(timer); }
}

const fileFor = (org, member) => backupstate.tableFileFor(org, member);

/* The file's size is one this table can explain: exactly goodLen, or with a torn tail from goodLen up to knownEnd. */
function sizeOk(size, goodLen, tornAt, knownEnd) {
  const n = Number(size);
  return tornAt === null ? n === goodLen : n >= goodLen && n <= Math.max(goodLen, knownEnd);
}
/* The names eviction never takes: the last completed manifest's, the pending manifest's, and the run's predictions. */
function namesOf(manifestNames, pending, keepNames) {
  const out = new Set(manifestNames);
  if (pending && Array.isArray(pending.names)) for (const nm of pending.names) out.add(nm);
  if (keepNames) for (const nm of keepNames) out.add(nm);
  return out;
}
function coded(code, message, cause) { return Object.assign(new Error(`backuppooltable: ${message}`), { code }, cause ? { cause } : {}); }

function headerFor(block) {
  return { t: 'h', v: 1, namingKeyId: backupkeys.namingKeyId(block.namingKey), epoch: block.epoch, memberKeyId: block.memberKeyId };
}
function headerOf(x) {
  if (!x || typeof x !== 'object' || x.t !== 'h' || x.v !== 1 || !isStr(HEX32_RE, x.namingKeyId) || !isStr(EPOCH_RE, x.epoch) || !isStr(HEX32_RE, x.memberKeyId)) return null;
  return { t: 'h', v: 1, namingKeyId: x.namingKeyId, epoch: x.epoch, memberKeyId: x.memberKeyId };
}
const sameHeader = (a, b) => !!a && !!b && a.namingKeyId === b.namingKeyId && a.epoch === b.epoch && a.memberKeyId === b.memberKeyId;

/* The first line only, so a reading costs no full load. A link is refused as unreadable, never followed. */
async function readHeader(org, member, opts = {}) {
  const clock = typeof opts.now === 'function' ? opts.now : Date.now;
  const deadline = Number.isFinite(opts.deadlineMs) ? opts.deadlineMs : Infinity;
  return within(readHeaderNow(org, member), deadline, clock, 'header read');
}
async function readHeaderNow(org, member) {
  const f = fileFor(org, member);
  let st;
  try { st = await fs.promises.lstat(f); } catch (err) {
    if (err && err.code === 'ENOENT') return { exists: false };
    throw coded('io', 'the name table could not be read', err);
  }
  if (!st.isFile()) return { exists: true, header: null };
  let fh;
  try {
    fh = await fs.promises.open(f, fs.constants.O_RDONLY | (NOFOLLOW || 0));
    const buf = Buffer.alloc(512);
    const { bytesRead } = await fh.read(buf, 0, buf.length, 0);
    const text = buf.subarray(0, bytesRead).toString('utf8');
    const nl = text.indexOf('\n');
    if (nl < 0) return { exists: true, header: null };
    let x;
    try { x = JSON.parse(text.slice(0, nl)); } catch { return { exists: true, header: null }; }
    return { exists: true, header: headerOf(x) };
  } catch (err) {
    if (err && err.code === 'ENOENT') return { exists: false };
    if (err && err.code === 'ELOOP') return { exists: true, header: null };
    throw coded('io', 'the name table could not be read', err);
  } finally { if (fh) await fh.close().catch(() => {}); }
}

/* Plan section 1, in its order. info is readHeader's answer. */
function reading(block, info) {
  const nk = backupkeys.namingKeyId(block.namingKey);
  const tk = block.tableKeyId === undefined ? null : block.tableKeyId;
  const matches = !!(info && info.exists) && sameHeader(info.header, headerFor(block));
  if (tk !== null && tk !== nk) return 'MOVED';
  if (tk === null) {
    if (!info || !info.exists) return 'FRESH';
    return matches ? 'ADOPT' : 'STRAY';
  }
  if (!info || !info.exists) return 'MISSING';
  return matches ? 'MATCH' : 'MISMATCH';
}

function sealOf(x) {
  if (!x || !isStr(HEX32_RE, x.md5) || !isPosInt(x.size) || !isStr(PERIOD_RE, x.period)) return null;
  return { md5: x.md5, size: x.size, period: x.period };
}
function proofOf(x) {
  if (!x || !isStr(HEX32_RE, x.md5) || !isPosInt(x.size) || !isPosInt(x.lock)) return null;
  return { md5: x.md5, size: x.size, lock: x.lock };
}
/* A stat cache entry: the file's stat and scan key, then its chunk count, sealed bytes and pool names, or SKIPPED. */
function statEntryOf(x) {
  if (!x || typeof x !== 'object' || typeof x.path !== 'string' || !x.path || x.path.length > MAX_PATH) return null;
  if (!isCount(x.size) || !isStr(SIGNED_DEC_RE, x.mtimeNs) || !isStr(SIGNED_DEC_RE, x.ctimeNs) || !isStr(DEC_RE, x.ino) || !isStr(HEX64_RE, x.scanKey)) return null;
  const out = { path: x.path, size: x.size, mtimeNs: x.mtimeNs, ctimeNs: x.ctimeNs, ino: x.ino, scanKey: x.scanKey };
  if (x.skipped === true) return Object.assign(out, { skipped: true });
  if (!isCount(x.chunks) || !isCount(x.sealedBytes) || !Array.isArray(x.names) || x.names.length !== x.chunks || !x.names.every((n) => isStr(NAME_RE, n))) return null;
  return Object.assign(out, { chunks: x.chunks, sealedBytes: x.sealedBytes, names: x.names.slice() });
}

class Table {
  constructor(org, member, header) {
    this.org = org; this.member = member; this.header = header;
    // kosmos#10544 c2c (c2b N6): the path once, not a sha256 per call (peek and statOf read it on every name and file).
    this.file = fileFor(org, member);
    this.names = new Map();        // name -> { seals: [seal], proved: proof | null, aside: [seal] }
    this.stats = new Map();        // path -> stat entry
    this.manifestNames = new Set();
    this.pending = null;
    this.discardedPending = false; // a load found one (and dropped it)
    this.goodLen = 0;              // bytes of the file that are whole lines this table wrote or read
    this.tornAt = null;            // the file may hold more than goodLen (a torn tail, a failed append): cut at the next append
    // The largest size the file can have from this table's own reading and writes: the bytes read at load, or the end of
    // a failed write. With a torn tail, more than this is another writer's lines, never cut or renamed away (round 9).
    this.knownEnd = 0;
    this.gen = 0;                  // genOf(path) when this table last read or wrote it
    this.ino = null;               // the file this table read or wrote: an append refuses any other (review a2 round 3)
    this.broken = null;            // set when a write passed its deadline: every later job is refused (the run goes weekly)
    this.appendTimeoutMs = APPEND_TIMEOUT_MS;
  }

  /* Memory changes, each with its check first: a change is made in memory only after its record is on disk (or, in a
     load, read from it), so memory is never ahead of the file. */
  sealCheck(name, seal) {
    const e = this.names.get(name);
    if (!e) return 'ok';
    if (e.seals.some((x) => x.md5 === seal.md5 && x.size === seal.size)) return 'known';
    if (e.proved && e.proved.md5 === seal.md5 && e.proved.size === seal.size) return 'known';
    if (asideOf(e).some((x) => x.md5 === seal.md5 && x.size === seal.size)) return 'known';
    if (e.seals.length + (e.proved ? 1 : 0) >= MAX_SEALS) return 'full';
    return 'ok';
  }
  applySeal(name, seal) {
    const r = this.sealCheck(name, seal);
    if (r !== 'ok') return r === 'full' ? 'full' : false;
    const e = this.names.get(name) || { seals: [], proved: null };
    e.seals.push(seal);
    this.names.set(name, e);
    return true;
  }
  proofCheck(name, proof) {
    const e = this.names.get(name);
    if (!e) return false;
    const was = !!e.proved && e.proved.md5 === proof.md5 && e.proved.size === proof.size;
    const same = (x) => x.md5 === proof.md5 && x.size === proof.size;
    if (!was && !e.seals.some(same) && !asideOf(e).some(same)) return false;
    return !(was && e.proved.lock >= proof.lock);   // a lock never moves back
  }
  applyProof(name, proof) {
    if (!this.proofCheck(name, proof)) return false;
    const e = this.names.get(name);
    const was = !!e.proved && e.proved.md5 === proof.md5 && e.proved.size === proof.size;
    // An extension of the proved seal raises only its lock: a seal added after the proof (a later PUT) is kept, since S3
    // may hold it (review a2 round 3).
    if (was) { e.proved = Object.assign({}, e.proved, { lock: proof.lock }); return true; }
    const same = (x) => x.md5 === proof.md5 && x.size === proof.size;
    const period = (e.seals.find(same) || asideOf(e).find(same)).period;
    // In memory the proof keeps the period its seal was written in (for a demotion and compaction).
    e.proved = Object.assign({}, proof, { period });
    e.seals = [];                  // a new proof says which object S3 holds
    delete e.aside;                // so the set-aside seals are settled too (no field on an entry with none)
    return true;
  }
  demoteCheck(name) { const e = this.names.get(name); return !!(e && e.proved); }
  applyDemote(name) {
    if (!this.demoteCheck(name)) return false;
    const e = this.names.get(name);
    e.seals.push({ md5: e.proved.md5, size: e.proved.size, period: e.proved.period });
    e.proved = null;
    return true;
  }
  applyDrop(name) { return this.names.delete(name); }
  /* The seal to set aside: with no seal given (a change), the oldest (earliest period, then the first written) of a FULL
     candidate, since only then is one set aside; with a seal (a record read back), that seal of a candidate, full or not,
     since compaction writes each set-aside seal before the others. */
  asideCheck(name, seal) {
    const e = this.names.get(name);
    if (!e || e.proved) return null;
    if (seal) return e.seals.findIndex((x) => x.md5 === seal.md5 && x.size === seal.size);
    if (e.seals.length < MAX_SEALS) return null;
    let at = 0;
    for (let i = 1; i < e.seals.length; i++) if (e.seals[i].period < e.seals[at].period) at = i;
    return at;
  }
  applyAside(name, seal) {
    const at = this.asideCheck(name, seal);
    if (at === null || at < 0) return false;
    const e = this.names.get(name);
    e.aside = asideOf(e).concat(e.seals.splice(at, 1));
    return true;
  }

  /* One record from the file, already parsed. Throws 'corrupt' when it does not validate. */
  applyRecord(x) {
    if (!x || typeof x !== 'object') throw coded('corrupt', 'a line of the name table is not a record');
    if (x.t === 's') { const s = statEntryOf(x); if (!s) throw coded('corrupt', 'a stat cache entry does not read'); this.stats.set(s.path, s); return; }
    if (x.t === 'q') { this.discardedPending = true; return; }
    if (!isStr(NAME_RE, x.n)) throw coded('corrupt', 'a name in the name table does not read');
    if (x.t === 'c') { const s = sealOf(x); if (!s) throw coded('corrupt', 'a seal does not read'); this.applySeal(x.n, s); return; }
    if (x.t === 'p') { const p = proofOf(x); if (!p) throw coded('corrupt', 'a proof does not read'); this.applyProof(x.n, p); return; }
    if (x.t === 'd') { this.applyDemote(x.n); return; }
    if (x.t === 'x') { this.applyDrop(x.n); return; }
    if (x.t === 'a') {
      const s = sealOf(Object.assign({ period: '2000-W01' }, x));
      if (!s) throw coded('corrupt', 'a set-aside seal does not read');
      this.applyAside(x.n, s); return;
    }
    if (x.t === 'm') { this.manifestNames.add(x.n); return; }
    throw coded('corrupt', 'a line of the name table is not a record');
  }

  /* Every change and every compaction is one job in this queue, so none lands in the middle of another (review a2 round
     1: a compaction that yields would otherwise snapshot around a change and rename it away). */
  serial(job) {
    return onPath(this.file, () => {
      if (this.broken) throw coded('deadline', 'an earlier write to the name table passed its deadline; it is not written again in this run');
      // Every job, not only the writes: a stale table's memory is not the file's, so it answers nothing ('known'
      // included) that a caller would act on (review a2 round 14).
      // An abandoned write on the path is reported first, as at load and start: that is why the table is behind.
      refuseUnsettled(this.file);
      refuseStale(this, this.file);
      return job();
    });
  }

  /* One record on disk, at goodLen. Only a SETTLED, successful write moves goodLen; a write that was attempted and failed
     sets tornAt (the next write cuts back to the last whole line); a refusal before any write changes nothing, so the
     guard refuses again next time (review a2 round 4). A write past appendTimeoutMs is abandoned: the table is retired
     (every later job refused), the abandoned work checks that before each step that touches the file, and while it has
     not settled the path is marked unsettled, so no load or start in this process can open a table there (a write
     already issued cannot be cancelled, and could otherwise land on the next table's records). */
  async appendLine(record, flush) {
    const f = this.file;
    // Another table on this path may have a write still in flight, which lstat cannot see yet: refused before anything
    // is touched, as a load or start is (review a2 round 7).
    refuseUnsettled(f);
    refuseStale(this, f);
    const line = Buffer.from(JSON.stringify(record) + '\n', 'utf8');
    const pos = this.goodLen, tornAt = this.tornAt, ino = this.ino, knownEnd = this.knownEnd;
    let fh = null, attempted = false, cut = false, abandoned = false;
    const stop = () => { if (abandoned) throw Object.assign(new Error('abandoned'), { code: 'EABANDONED' }); };
    const work = (async () => {
      // A link at the path is refused on every platform (O_NOFOLLOW is undefined on Windows), and so is any file but the
      // one this table read or wrote, or one whose size is not what it knows: a write there would leave a gap or land on
      // another writer's lines (review a2 round 3).
      // Inodes as BigInt: an NTFS file id can pass 2^53, where two files could round to one Number (review a2 round 6).
      const st = await fs.promises.lstat(f, { bigint: true });
      stop();
      if (!st.isFile()) throw Object.assign(new Error('the name table is not a file'), { code: 'ENOTFILE' });
      if (ino !== null && st.ino !== ino) throw Object.assign(new Error('the name table was replaced'), { code: 'EREPLACED' });
      if (!sizeOk(st.size, pos, tornAt, knownEnd)) throw Object.assign(new Error('the name table changed size'), { code: 'ESIZE' });
      // Written at goodLen, not with O_APPEND: on Windows an append handle cannot be truncated (review a2 round 2), and
      // there is one writer per table (one run at a time).
      fh = await fs.promises.open(f, fs.constants.O_WRONLY | (NOFOLLOW || 0));
      stop();
      // The same checks on the file actually opened (on Windows O_NOFOLLOW is 0, so one could be swapped in between).
      const fst = await fh.stat({ bigint: true });
      stop();
      if (!fst.isFile() || (ino !== null && fst.ino !== ino) || !sizeOk(fst.size, pos, tornAt, knownEnd)) throw Object.assign(new Error('the name table changed under the write'), { code: 'EREPLACED' });
      if (tornAt !== null) { attempted = true; await fh.truncate(tornAt); cut = true; stop(); }
      attempted = true;
      const { bytesWritten } = await fh.write(line, 0, line.length, pos);
      if (bytesWritten !== line.length) throw Object.assign(new Error('a short write'), { code: 'ESHORT' });
      if (flush) { try { await fh.sync(); } catch (err) { if (!noFlush(err)) throw err; } }
    })();
    // The close is part of the write: a disk that reports a failed write only at close (a network mount) fails it too.
    let closeErr = null;
    const settled = work.then(() => {}, () => {}).then(async () => { if (fh) await fh.close().catch((e) => { closeErr = e || new Error('close failed'); }); });
    const OWN_TIMEOUT = new Error('the write passed its deadline');   // our deadline, never a filesystem ETIMEDOUT
    let timer;
    const deadline = new Promise((_, reject) => {
      timer = setTimeout(() => reject(OWN_TIMEOUT), this.appendTimeoutMs);
      if (timer.unref) timer.unref();
    });
    try {
      await Promise.race([work, deadline]);
      // Closed before the next job starts (a rename over an open file fails on Windows), under the same deadline: a
      // close that hangs is a hung write (review a2 round 5).
      await Promise.race([settled, deadline]);
      clearTimeout(timer);
      if (closeErr) { attempted = true; throw closeErr; }
      this.goodLen = pos + line.length;
      this.knownEnd = this.goodLen;
      this.tornAt = null;
      this.gen = bumpGen(f);
    } catch (err) {
      clearTimeout(timer);
      if (err === OWN_TIMEOUT) {
        abandoned = true;
        this.broken = err;
        markUnsettled(f, settled);
        bumpGen(f);
        throw coded('deadline', 'a write to the name table passed its deadline', err);
      }
      try { await within(settled, Date.now() + this.appendTimeoutMs, Date.now, 'close'); } catch {
        abandoned = true; this.broken = err; markUnsettled(f, settled); bumpGen(f);
        throw coded('deadline', 'a write to the name table did not settle', err);
      }
      // Attempted and failed: the file may hold part of the line (or was cut to tornAt), so the next write cuts back.
      if (attempted) {
        // The file changed (part of a line, or a cut), so other tables' view of it is stale. This table held the count:
        // refuseStale ran at the top, and the path's queue (startTable included) lets nothing write in between.
        this.gen = bumpGen(f);
        this.tornAt = cut ? pos : (tornAt !== null ? tornAt : pos);
        // Not cut: the old tail may still be there, so the larger of the two ends.
        this.knownEnd = cut ? pos + line.length : Math.max(knownEnd, pos + line.length);
      }
      throw coded('io', 'the name table could not be written', err);
    }
  }

  /* A seal, flushed to disk before the caller's PUT. Answers 'added', 'known' (the same sealed bytes) or 'full'. A seal
     whose append failed is not in memory, so a retry appends it again. */
  addSeal(name, seal) {
    const s = isStr(NAME_RE, name) ? sealOf(seal) : null;
    if (!s) return Promise.reject(new TypeError('backuppooltable: addSeal needs a name and a seal { md5, size, period }'));
    return this.serial(async () => {
      const r = this.sealCheck(name, s);
      if (r !== 'ok') return r;
      await this.appendLine(Object.assign({ t: 'c', n: name }, s), true);
      this.applySeal(name, s);
      return 'added';
    });
  }
  prove(name, proof) {
    const p = isStr(NAME_RE, name) ? proofOf(proof) : null;
    if (!p) return Promise.reject(new TypeError('backuppooltable: prove needs a name and { md5, size, lock }'));
    return this.serial(async () => {
      if (!this.proofCheck(name, p)) return false;
      await this.appendLine(Object.assign({ t: 'p', n: name }, p), false);
      return this.applyProof(name, p);
    });
  }
  // A demotion and a drop are flushed: lost in a power cut, a proof would stand on bytes S3 may no longer hold.
  demote(name) {
    if (!isStr(NAME_RE, name)) return Promise.reject(new TypeError('backuppooltable: demote needs a name'));
    return this.serial(async () => {
      if (!this.demoteCheck(name)) return false;
      await this.appendLine({ t: 'd', n: name }, true);
      return this.applyDemote(name);
    });
  }
  drop(name) {
    if (!isStr(NAME_RE, name)) return Promise.reject(new TypeError('backuppooltable: drop needs a name'));
    return this.serial(async () => {
      if (!this.names.has(name)) return false;
      await this.appendLine({ t: 'x', n: name }, true);
      return this.applyDrop(name);
    });
  }
  /* c2a: set the oldest seal of a full candidate aside (flushed, as a demotion is), so a new seal can be added. */
  setAside(name) {
    if (!isStr(NAME_RE, name)) return Promise.reject(new TypeError('backuppooltable: setAside needs a name'));
    return this.serial(async () => {
      const at = this.asideCheck(name);
      if (at === null) return false;
      const { md5, size, period } = this.names.get(name).seals[at];
      await this.appendLine({ t: 'a', n: name, md5, size }, true);
      this.applyAside(name, { md5, size });
      return { md5, size, period };
    });
  }
  entry(name) {
    if (!isStr(NAME_RE, name)) return Promise.reject(new TypeError('backuppooltable: entry needs a name'));
    return this.serial(() => {
      const e = this.names.get(name);
      if (!e) return null;
      const copy = (x) => Object.assign({}, x);
      return { proved: e.proved ? copy(e.proved) : null, seals: e.seals.map(copy), aside: asideOf(e).map(copy) };
    });
  }

  /* kosmos#10544 c2b: synchronous reads for the prediction, which runs between table jobs. Each refuses as a serial job
     does (broken, unsettled, stale), and THROWS while a job on the path is queued or running (pendingOf), so a demote or
     compaction queued during the prediction's yields is never read past. One that starts and ends within a single
     yield is not seen; safe while nothing writes the table concurrently with a prediction. */
  refuseSync() {
    const f = this.file;
    if (pendingOf(f) > 0) throw coded('busy', 'the name table has a job in flight');
    if (this.broken) throw coded('deadline', 'an earlier write to the name table passed its deadline; it is not written again in this run');
    refuseUnsettled(f);
    refuseStale(this, f);
  }
  peek(name) {
    if (!isStr(NAME_RE, name)) throw new TypeError('backuppooltable: peek needs a name');
    this.refuseSync();
    const e = this.names.get(name);
    if (!e) return null;
    const copy = (x) => Object.assign({}, x);
    return { proved: e.proved ? copy(e.proved) : null, seals: e.seals.map(copy), aside: asideOf(e).map(copy) };
  }
  statOf(p) {
    if (typeof p !== 'string' || !p) throw new TypeError('backuppooltable: statOf needs a path');
    this.refuseSync();
    const x = this.stats.get(p);
    return x ? Object.assign({}, x, x.names ? { names: x.names.slice() } : {}) : null;
  }

  setStat(entry) {
    const s = statEntryOf(entry);
    if (!s) throw new TypeError('backuppooltable: setStat needs a whole entry');
    this.stats.set(s.path, s);       // any write replaces the entry whole
  }
  dropStat(p) { this.stats.delete(p); }
  setManifestNames(names) {
    const next = new Set();
    for (const n of names) { if (!isStr(NAME_RE, n)) throw new TypeError('backuppooltable: a manifest name is 64 hex'); next.add(n); }
    this.manifestNames = next;
  }
  // A pending manifest's names (plan section 5: its distinct names, in `names`) are protected from eviction, so a
  // `names` that is not a list of pool names is refused rather than silently protecting nothing (review a3 round 1).
  setPending(pending) {
    if (pending && typeof pending === 'object' && pending.names !== undefined && !(Array.isArray(pending.names) && pending.names.every((nm) => isStr(NAME_RE, nm)))) {
      throw new TypeError('backuppooltable: a pending manifest\'s names are pool names');
    }
    // kosmos#10544 c3a1 (plan poolseal-10544 section 5, D4): copied by field, the names by slice (the array copied, its
    // immutable strings shared), not through JSON, which at 1,000,000 names made about 90 MiB of new strings. The
    // record's values are strings and integers, so the copy reads the same, and a caller's later change to its array
    // still cannot reach the table.
    if (!pending || typeof pending !== 'object') { this.pending = null; return; }
    const copy = Object.assign({}, pending);
    if (Array.isArray(pending.names)) copy.names = pending.names.slice();
    this.pending = copy;
  }

  /* The whole table, atomically, as a job in the queue (no change lands mid-snapshot). Bounded turns; past its deadline
     it throws 'deadline' and the file is as it was. Residual, stated: the final join and the write are one synchronous
     step over the whole body. */
  compact(opts = {}) { return this.serial(() => this.compactNow(opts)); }
  async compactNow(opts) {
    refuseUnsettled(this.file);   // as in appendLine (review a2 round 7)
    refuseStale(this, this.file);
    const clock = typeof opts.now === 'function' ? opts.now : Date.now;
    const deadline = Number.isFinite(opts.deadlineMs) ? opts.deadlineMs : Infinity;
    const keep = opts.keepPaths instanceof Set ? opts.keepPaths : null;
    // Any evict but a whole { indexCap } is refused below (true, 5 and [] have no whole indexCap).
    const evict = opts.evict || null;
    if (evict && !(Number.isSafeInteger(evict.indexCap) && evict.indexCap >= 0)) throw new TypeError('backuppooltable: evict needs a whole indexCap');
    if (evict && evict.keepNames !== undefined && !(evict.keepNames instanceof Set)) throw new TypeError('backuppooltable: evict.keepNames is a Set');
    // A name in another form (raw bytes, upper case) would protect nothing, silently (review a3 round 4).
    if (evict && evict.keepNames) for (const nm of evict.keepNames) if (!isStr(NAME_RE, nm)) throw new TypeError('backuppooltable: evict.keepNames holds pool names');
    // setStat and setManifestNames are memory only and not queued: the snapshot is taken here, when the job starts, and a
    // change after it waits for the next compaction.
    const stats = [...this.stats];
    const manifestNames = [...this.manifestNames];
    const pending = this.pending;
    const lines = [JSON.stringify(this.header)];
    let n = 0;
    const step = async () => { if (++n % LINES_PER_TURN === 0) { await turn(); if (clock() > deadline) throw coded('deadline', 'the name table compaction passed its deadline'); } };
    const keptStats = stats.filter(([p]) => !keep || keep.has(p));
    const victims = evict ? await this.victims(evict, keptStats, manifestNames, pending, step) : new Set();
    const victimSlot = new Map();   // name -> its slot in lines
    for (const [name, e] of this.names) {
      if (e.proved && victims.has(name)) {
        // Evicted: written as applyDemote leaves it (the seals, then the proved seal), so a load reads a candidate. One
        // slot of `lines`, so the check before the write can put the proved form back (review a3 round 1).
        const { md5, size, period } = e.proved;
        const block = e.seals.map((x) => JSON.stringify(Object.assign({ t: 'c', n: name }, x)));
        block.push(JSON.stringify({ t: 'c', n: name, md5, size, period }));
        victimSlot.set(name, lines.length);
        lines.push(block.join('\n'));
        await step();
        continue;
      }
      if (e.proved) {
        // The proved seal and its proof first: a proof read back clears the seals before it (review a2 round 1), so
        // seals added after the proof must come after it.
        const { md5, size, lock, period } = e.proved;
        lines.push(JSON.stringify({ t: 'c', n: name, md5, size, period }));
        lines.push(JSON.stringify({ t: 'p', n: name, md5, size, lock }));
      }
      // Set-aside seals first, each as its seal then its set-aside record, so a load never reads the name as full before
      // they leave the count (a proved entry has none: a proof clears them).
      for (const x of asideOf(e)) {
        lines.push(JSON.stringify(Object.assign({ t: 'c', n: name }, x)));
        lines.push(JSON.stringify({ t: 'a', n: name, md5: x.md5, size: x.size }));
        await step();
      }
      for (const x of e.seals) { lines.push(JSON.stringify(Object.assign({ t: 'c', n: name }, x))); await step(); }
      await step();
    }
    const pruned = [];
    for (const [p, x] of stats) {
      if (keep && !keep.has(p)) { pruned.push(p); continue; }
      lines.push(JSON.stringify(Object.assign({ t: 's' }, x))); await step();
    }
    for (const name of manifestNames) { lines.push(JSON.stringify({ t: 'm', n: name })); await step(); }
    if (pending) lines.push(JSON.stringify({ t: 'q', pending }));
    if (clock() > deadline) throw coded('deadline', 'the name table compaction passed its deadline');
    // setManifestNames and setPending are not queued, so either may have run during the walk's turns. Their names are
    // protected from eviction from the moment they are set: a victim protected NOW is written proved, as it was, and
    // stays so in memory (review a3 round 1). Synchronous from here to the write, so nothing can run in between.
    // keepNames is the caller's live Set: a name added during the walk is checked here as at the start (review a3 round 5).
    if (victims.size && evict.keepNames) for (const nm of evict.keepNames) if (!isStr(NAME_RE, nm)) throw new TypeError('backuppooltable: evict.keepNames holds pool names');
    const nowProtected = victims.size ? this.protectedNames(evict) : new Set();
    for (const name of [...victims]) {
      if (!nowProtected.has(name)) continue;
      const e = this.names.get(name);
      const { md5, size, lock, period } = e.proved;
      const block = [JSON.stringify({ t: 'c', n: name, md5, size, period }), JSON.stringify({ t: 'p', n: name, md5, size, lock })];
      for (const x of e.seals) block.push(JSON.stringify(Object.assign({ t: 'c', n: name }, x)));
      lines[victimSlot.get(name)] = block.join('\n');
      victims.delete(name);
    }
    let body;
    try { body = lines.join('\n') + '\n'; } catch (err) { throw coded('toolarge', 'the name table is too large to write', err); }
    // The same guards as an append, read synchronously right before the synchronous write (nothing can run between): a
    // compaction never renames over a file another writer replaced or grew, nor over a path with a write in flight
    // (review a2 round 8).
    const f = this.file;
    refuseUnsettled(f);
    refuseStale(this, f);
    let st;
    try { st = fs.lstatSync(f, { bigint: true }); } catch (err) { throw coded('io', 'the name table could not be checked', err); }
    if (!st.isFile() || (this.ino !== null && st.ino !== this.ino) || !sizeOk(st.size, this.goodLen, this.tornAt, this.knownEnd)) {
      throw coded('io', 'the name table changed under the compaction', Object.assign(new Error('changed'), { code: 'EREPLACED' }));
    }
    this.ino = writeFile(f, body);
    this.gen = bumpGen(f);
    for (const name of victims) this.applyDemote(name);   // a queued job: nothing changed these since the snapshot
    // A pruned entry leaves memory too, unless setStat replaced it while this compaction ran.
    const seen = new Map(stats);
    for (const p of pruned) if (this.stats.get(p) === seen.get(p)) this.stats.delete(p);
    this.goodLen = Buffer.byteLength(body, 'utf8');
    this.knownEnd = this.goodLen;
    this.tornAt = null;
    return { evicted: victims.size };
  }

  /* The PROVED entries a compaction evicts (plan section 1): the cap is indexCap plus the distinct names the kept stat
     entries use; past it, OLDEST lock first (then name, so the choice is the same on every run), never a protected name.
     Fewer than the excess when too many are protected: the cap is a bound on what may be evicted, not a promise. */
  async victims(evict, keptStats, manifestNames, pending, step) {
    const statNames = new Set();
    // A SKIPPED entry (a file the pool does not take) has no names (review a3 round 2).
    for (const [, x] of keptStats) { if (x.names) for (const nm of x.names) { statNames.add(nm); await step(); } await step(); }
    const cap = evict.indexCap + statNames.size;
    const protectedNames = namesOf(manifestNames, pending, evict.keepNames);
    let proved = 0;
    const open = [];
    for (const [name, e] of this.names) {
      if (e.proved) { proved += 1; if (!protectedNames.has(name)) open.push([e.proved.lock, name]); }
      await step();
    }
    const excess = proved - cap;
    if (excess <= 0) return new Set();
    const less = (x, y) => x[0] < y[0] || (x[0] === y[0] && x[1] < y[1]);
    return new Set((await leastK(open, excess, less, step)).map((x) => x[1]));
  }
  protectedNames(evict) { return namesOf(this.manifestNames, this.pending, evict && evict.keepNames); }

  // Both walks yield every LINES_PER_TURN entries, as a load and a compaction do: a large table never holds the loop.
  // Queued, so a stale table refuses them as it refuses a write (review a3 round 1: slice d acts on these answers).
  counts() { return this.serial(() => this.countsNow()); }
  async countsNow() {
    let proved = 0, seals = 0, i = 0;
    for (const e of this.names.values()) {
      if (e.proved) proved += 1;
      seals += e.seals.length + asideOf(e).length + (e.proved ? 1 : 0);
      if (++i % LINES_PER_TURN === 0) await turn();
    }
    return { names: this.names.size, proved, seals };
  }

  /* Up to n names with no proof, oldest seal period first (then name): the HEAD pass at the seal cap asks about these,
     and drops each one answered `unknown` (no row means no object, plan section 1). A proved name is never offered. */
  oldestSealNames(n) {
    if (!Number.isSafeInteger(n) || n < 0) return Promise.reject(new TypeError('backuppooltable: oldestSealNames needs a whole count'));
    return this.serial(() => this.oldestSealNamesNow(n));
  }
  async oldestSealNamesNow(n) {
    let i = 0;
    const step = async () => { if (++i % LINES_PER_TURN === 0) await turn(); };
    const open = [];
    for (const [name, e] of this.names) {
      await step();
      if (e.proved || e.seals.length === 0) continue;
      // Ranked by its oldest seal, set-aside ones included: they are its oldest by construction (kosmos#10544 c2a r6).
      let oldest = e.seals[0].period;
      for (const x of e.seals.concat(asideOf(e))) if (x.period < oldest) oldest = x.period;
      open.push([oldest, name]);
    }
    const less = (x, y) => x[0] < y[0] || (x[0] === y[0] && x[1] < y[1]);
    return (await leastK(open, n, less, step)).map((x) => x[1]);
  }
}

function writeFile(f, body) {
  try {
    fs.mkdirSync(path.dirname(f), { recursive: true, mode: 0o700 });
    require('./securewrite').writeSecret(f, body, 0o600, { atomicOnly: true });
    return fs.lstatSync(f, { bigint: true }).ino;    // the file just renamed in: appends refuse any other
  } catch (err) { throw coded('io', 'the name table could not be written', err); }
}

async function startTable(org, member, block) {
  const f = fileFor(org, member);
  const header = headerFor(block);
  // In the path's queue: it never replaces the file under another table's write in flight (review a2 round 11).
  return onPath(f, () => {
    refuseUnsettled(f);
    const body = JSON.stringify(header) + '\n';
    const ino = writeFile(f, body);
    const t = new Table(org, member, header);
    t.gen = bumpGen(f);                       // every table read before this one is stale
    t.goodLen = Buffer.byteLength(body, 'utf8');
    t.knownEnd = t.goodLen;
    t.ino = ino;
    return t;
  });
}

async function loadTable(org, member, block, opts = {}) {
  const clock = typeof opts.now === 'function' ? opts.now : Date.now;
  const deadline = Number.isFinite(opts.deadlineMs) ? opts.deadlineMs : Infinity;
  // kosmos#10544 poolswitch D12: the caller's byte cap, judged from the lstat before the read; anything but a positive
  // safe integer is no cap, so callers that pass none are unchanged.
  const maxBytes = Number.isSafeInteger(opts.maxBytes) && opts.maxBytes > 0 ? opts.maxBytes : Infinity;
  const f = fileFor(org, member);
  refuseUnsettled(f);
  const gen = genOf(f);            // taken before the read: a write that lands during it makes this table stale
  let buf, ino = null;
  try {
    // The reads themselves race the deadline: a hung disk ends as a caught 'deadline' (review a2 round 4).
    const st = await within(fs.promises.lstat(f, { bigint: true }), deadline, clock, 'load');
    if (!st.isFile()) throw coded('corrupt', 'the name table is not a file');
    ino = st.ino;
    // st.size is a BigInt ({ bigint: true }); Number() of a table's size is exact far past any cap.
    if (Number(st.size) > maxBytes) throw coded('toolarge', 'the name table is past its load cap');
    buf = await within(fs.promises.readFile(f, { flag: fs.constants.O_RDONLY | (NOFOLLOW || 0) }), deadline, clock, 'load');
  } catch (err) {
    if (err && (err.code === 'corrupt' || err.code === 'deadline' || err.code === 'toolarge')) throw err;
    if (err && err.code === 'ERR_FS_FILE_TOO_LARGE') throw coded('toolarge', 'the name table is too large to read', err);
    throw coded('io', 'the name table could not be read', err);
  }
  // The backstop: the cap bounds what was READ, not only what lstat saw.
  if (buf.length > maxBytes) throw coded('toolarge', 'the name table is past its load cap');
  await turn();
  if (clock() > deadline) throw coded('deadline', 'the name table load passed its deadline');
  // The whole lines end at the last newline BYTE (review a2 round 1: counted in decoded text, a stray invalid UTF-8 byte
  // would move the cut). What follows it is a torn tail, dropped here and cut off at the next append.
  const goodLen = buf.lastIndexOf(0x0a) + 1;
  const tornAt = goodLen < buf.length ? goodLen : null;
  const readLen = buf.length;
  let lines;
  try { lines = buf.subarray(0, goodLen).toString('utf8').split('\n'); } catch (err) { throw coded('toolarge', 'the name table is too large to read', err); }
  buf = null;
  lines.pop();                     // the '' after the last newline
  let first;
  try { first = JSON.parse(lines[0]); } catch { first = null; }
  const header = headerOf(first);
  // A header that is not this block's is a reading (MISMATCH), never a table: the caller takes readings first.
  if (!header || !sameHeader(header, headerFor(block))) throw coded('mismatch', 'the name table is not this pool key\'s');
  const t = new Table(org, member, header);
  t.goodLen = goodLen;
  t.knownEnd = readLen;
  t.gen = gen;
  t.tornAt = tornAt;
  t.ino = ino;
  for (let i = 1; i < lines.length; i++) {
    // A power cut can leave an unflushed region as NUL bytes ahead of a later, flushed line (review a2 round 5): those
    // bytes are a lost record, never corruption, so they are stripped and what follows them is read.
    const line = lines[i].replace(/^\u0000+/, '');
    if (line !== '') {
      let x;
      try { x = JSON.parse(line); } catch { throw coded('corrupt', 'a line of the name table does not parse'); }
      t.applyRecord(x);
    }
    if (i % LINES_PER_TURN === 0) { await turn(); if (clock() > deadline) throw coded('deadline', 'the name table load passed its deadline'); }
  }
  return t;
}

module.exports = { fileFor, headerFor, readHeader, reading, startTable, loadTable, statEntryOf, sealCapFor, MAX_SEALS };
