'use strict';
/**
 * kosmos#5535 E0.6 slice (c), first half: what one backup run keeps for the next, per (org, member).
 *
 * Design on #5535 (comment 6114619425). One owner-only file beside the member key's folder, holding:
 *   job     engine/backupjob.js's state: { lostEpoch?, waitUntilMs?, waits? }
 *   stop    (optional, kosmos#7746) where a plan's run last stopped on the measured manifest size (cleanStop)
 *   periods up to two periods' run state, most recently used first: [{ label, namingKey, bucket, index }]. Two,
 *           because near Monday 00:00 this clock's week and the coordinator's granted week can differ, and each must keep
 *           its own naming key and index rather than overwrite the other's every run (review 7).
 *     label      the ISO week (backupsnapshot periodOf), e.g. 2026-W41
 *     namingKey  the period's naming key (32 bytes). A SECRET, kept only here and inside the sealed, device-signed
 *                manifests: the next run in the same period reuses it so unchanged files deduplicate. A Mac never takes
 *                a naming key from storage (backupkeys.js); this file is this Mac's own, 0600 in a 0700 folder, as the
 *                member key is.
 *     bucket     the bucket path the period's chunks are under (takeSnapshot's `bucket`), or null before any chunk
 *     index      Map name -> { key, lockedUntilMs, memberKeyId }: the chunks stored this period (takeSnapshot's `index`)
 *   pool    (optional, kosmos#10544 slice i, only while KOSMOS_BACKUP_POOL is on, kept after it is turned off)
 *           { epoch, memberKeyId, namingKey }: the chunk pool's naming key for one member-key epoch. A SECRET, kept only
 *           here (in no manifest yet: nothing is uploaded to a pool until slice ii). No names are kept (the name table
 *           is its own file, poolup plan section 1).
 *           kosmos#10544 poolup (plan 5.23, section 1), every one written, explicitly null when unset (POOL_FIELDS):
 *     bucket            the pool's bucket path, null until an answer with a URL under this key sets it
 *     tableKeyId        the namingKeyId the name table file was created for (set only after that file exists)
 *     marks             per relay period, at most the newest 8: { period, weekly: 'choice' | 'failure' | null,
 *                       weeklyByChoice, poolListsUsedUp, fillDone (each true or null) }
 *     rotations         the periods of the newest 8 rotations (the 28-day breaker reads them)
 *     runStarted        { period, started (ms), kind: 'run' | 'fill' } or null: a pool run or fill under way
 *     weeklyTable       { period } or null: a weekly run's table step under way
 *     rotationOwed      true or null
 *     poolOffUntil      ms or null; accessFaultSince  ms or null (both kept across periods)
 *           A pool block NEVER fails a state write (plan review 25). Written, a non-key field that does not validate is
 *           written null and rotationOwed is set; a block whose KEY fields (epoch, memberKeyId, namingKey) do not
 *           validate is left out of the write. Read, a malformed non-key field reads null and sets rotationOwed; a key
 *           field that does not read drops the block, as before. A block read with any of these fields ABSENT (written
 *           by an older build) carries `legacy: true` in memory only; it is never written. The UNKNOWN reading
 *           (legacy or no block, and a table file present) must be taken WHEN THE FILE IS PARSED and turned into
 *           rotationOwed there (the name table slice does it), never judged later: the run's first write puts every
 *           field in and erases the evidence (plan section 1, review 23).
 *
 * forEpoch(state, epoch, { memberKeyId, newKey? }) -> the pool block for that epoch and member key: the kept block WHOLE
 *   when both match; else a new naming key and a null bucket, carrying every other field of the stored block (the marks,
 *   rotations, breakers and tableKeyId: the relay counts one allowance per account and period, not per epoch). The
 *   same epoch with a different member key also sets rotationOwed (a member key never changes inside an epoch).
 * withPool(state, pool) -> the state with that pool block, whole (kosmos#10544)
 * readState(org, member) -> { ok: true, state } | { ok: false, because }
 *   readStateAsync and writeStateAsync (kosmos#7746) give the same answers and the same errors (as rejections) as
 *   readState and writeState, giving the event loop a turn every 50,000 rows and between steps; JSON.parse and
 *   JSON.stringify of the whole file each stay one block. A run uses them; at the top plan the sync ones block for seconds.
 *   Async writes of one file run in the order asked; a sync writeState (or discardState, which answers ok: false) while
 *   one is in flight is refused: it would land in the middle of it. The sync throw has no code (a caller mistake), so a
 *   caller on the run path uses the async versions only. A caller must not change a state's index Maps while a write of
 *   it is in flight: the write reads them across its turns (backuprun hands it a copy, withRun's).
 *   A missing file is ok and empty ({ job: {}, periods: [] }). A file that is a link, malformed, or for another
 *   (org, member) is NOT ok, and is never overwritten in place; the way out is discardState. A file that could not be
 *   read for a passing reason (EBUSY, EAGAIN, EPERM, EACCES: a scanner, or a rename in progress on Windows) is NOT ok
 *   with `retry`: NEVER discard on a retry, the file may be good. EACCES and EPERM are usually lasting on macOS and Linux
 *   (a restored file with mode 000), so a caller bounds its retries and tells the person after a few.
 * org and member must be non-empty strings in every function (a number would hash to the same file and then read as
 *   another member's): a caller mistake throws.
 * discardState(org, member) -> { ok, because? }: renames the file aside (<file>.bad-<time>), never deleting it, so the
 *   next run starts a fresh period with a new naming key. Its chunks are not lost: the manifests that name them are
 *   stored; only deduplication against them is. The caller decides when (a refused read, said to the person once).
 * writeState(org, member, state) -> { poolLeftOut }: atomic (securewrite, owner-only). Throws on a state this module would not read back,
 *   and REFUSES to replace an existing file that is not plainly this module's for (org, member): a link, a foreign or
 *   corrupt start, or a file it cannot read (that throw carries `retry` when the reason is passing). So a caller that
 *   falls back to a fresh state after a refused read cannot overwrite the good or set-aside-worthy file: it must
 *   discardState first (after which there is no file) or wait out the retry. "Plainly ours" is readState's own test, the
 *   whole file (review 10: a head-only check let a body-corrupt file be overwritten, and refused a reformatted good one),
 *   so a write costs one read first, UNLESS the file is exactly the one this process last read or wrote as ours (kosmos#7746:
 *   the same device, inode, size, and mtime and ctime in ns, kept only when a read saw the same before and after it); then
 *   the write replaces it without re-reading. A program cannot set a ctime back, so a file replaced meanwhile is read in
 *   full (on a filesystem with nanosecond times, as APFS, ext4 and NTFS have, and short of changing the clock). The window between that read and the rename is covered by
 *   the one-run-at-a-time duty (the folder is 0700: only this user can put a file there meanwhile). A passing error
 *   from the write itself (Windows refusing the rename while a scanner holds the file) throws with retry too, and every
 *   error FROM THE WRITE ITSELF carries the underlying `code` and `cause` (a full disk, a read-only folder), so the
 *   caller can tell the person why. The refusal to replace a file not ours carries code 'refused' (and retry when the
 *   read was passing); a state that would not read back throws with no code (a caller mistake). EACCES and EPERM are retry on write as on read, and the same bounded-retry duty applies.
 *   (kosmos#9307) Except a save securewrite refuses as ERR_KOSMOS_TEMP_SWAPPED (a swapped or planted temp name): its code
 *   is not a retry code, so it is not retry, whatever the other attempts failed with.
 * forPeriod(state, label, { memberKeyId, nowMs, newKey? }) -> period: the stored period whose label IS `label`, its index
 *   pruned of entries sealed to another member key (a #5744 rotation, which takeSnapshot would refuse as a stale index,
 *   costing a run) and, defensively, of locks already ended (uploadManifest's own floor is stricter: a chunk must
 *   outlast the new manifest's lock, now + 30 days + 15 minutes; within one period every kept row does); otherwise a
 *   fresh period with a new naming key and an empty index.
 *   Nothing else: which label to run is the CALLER's decision, since only it sees takeSnapshot's answers (this clock's
 *   periodOf(now), or the coordinator's grantedPeriod after a newPeriod answer). Five review rounds of keeping a stored
 *   neighbouring period here each failed one way or the other: a kept EARLIER period can never deduplicate after the
 *   COORDINATOR's Monday 00:00 (its chunks' locks end before any new manifest's would, so uploadManifest refuses it,
 *   measured by review 6), and a kept LATER one needs the coordinator's word, which only the caller has.
 *   What starting fresh costs: deduplication against the period left, never a restore (its naming key is inside every
 *   manifest stored in it). With both weeks kept (SLOTS), a run near Monday 00:00 that starts in its clock's week and is
 *   granted in the other resumes the other week's key and index, so what it costs is the first batch of each such run
 *   (uploaded under the wrong week, left out of both indexes) for the skew window, about an hour a week. ONE path costs
 *   more (review 8): the coordinator ahead and nothing changed. Every chunk deduplicates, so no chunk grant answers
 *   newPeriod; the manifest is granted in the next week and outlives this week's chunks, so takeSnapshot answers
 *   staleIndex (no grantedPeriod). The run takes no snapshot, spends one manifest grant, and withRun drops this week's
 *   index, so the next run's first batch is the whole tree (up to a batch). A caller that wants to avoid it can, on a
 *   staleIndex answer within an hour of its clock's Monday 00:00, run periodOf(now + 1 hour) once; that choice is the
 *   caller's, as every week choice is.
 *   Size: a slot of 200000 rows is about 35 MB (measured: 283 ms to write, 251 ms to read on this Mac). A full one at
 *   600000 rows, the top plan's, measured 162 MiB, 186 ms to stringify and 204 ms to parse, so two full slots are about
 *   324 MiB. The previous week's slot stays until a third week arrives,
 *   carried but unused after the coordinator's Monday; accepted (it is dropped by the next week's first run).
 * withPeriod(state, period) -> state: `period` in the first slot, replacing its label's slot; at most SLOTS kept, the
 *   least recently used dropped. For writing a fresh period before its snapshot.
 * withRun(state, period, result, { maxIndex? }) -> state: withPeriod with the period after a takeSnapshot result, plus `leftOut` (how
 *   many `added` rows it did not keep: malformed, another period's, past the cap, or with no bucket; not persisted; the cap
 *   is maxIndex, the run's own (kosmos#7746), never above MAX_INDEX), so
 *   a caller bug shows. The index is dropped ONLY when the
 *   result says so: staleIndex, or chunks stored under a DIFFERENT non-null bucket. A null bucket is not "another
 *   bucket": takeSnapshot returns null on every failure before it reads the index (a bad root, the clock, a key), and
 *   that run touched nothing. `added` rows are checked as readState checks them; a malformed one is left out (it is
 *   stored, only not deduplicated against), and the index is capped at MAX_INDEX, so writeState never throws on it.
 *
 * DUTIES OF THE CALLER (the run, slice (c) second half), because this file is written once per run:
 *   - Write the state with a NEW period (withPeriod(state, forPeriod(...))) BEFORE the snapshot, so a run that dies keeps
 *     the key and the next run in the period deduplicates against it.
 *   - Write after the run. A run killed before that loses its `added` (those chunks are stored, locked, and named by no
 *     manifest; the next run uploads them again and spends allowance again).
 *   - One run at a time per (org, member): two runs reading and writing this file lose one run's `added`.
 *   - Run the period of this clock (periodOf(now)). On a newPeriod answer WITH grantedPeriod, run once more with that
 *     label (forPeriod resumes that week's slot if kept; the coordinator's clock decides); WITHOUT it, stop, and the
 *     next run uses its clock's period again. Never loop on newPeriod within a run.
 *   - Files discardState set aside (<file>.bad-<time>, 0600, each holding that period's naming key) are never removed
 *     here; they are kept for a person to look at.
 *
 * `because` is a fixed sentence, never a path or a byte of the file.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const store = require('./store');
const backupkeys = require('./backupkeys');

// Weeks 01 to 53 only (what periodOf writes).
const PERIOD_RE = /^[0-9]{4}-W(0[1-9]|[1-4][0-9]|5[0-3])$/;
const TRANSIENT = new Set(['EBUSY', 'EAGAIN', 'EPERM', 'EACCES']);
function ids(org, member) {
  if (typeof org !== 'string' || !org || typeof member !== 'string' || !member) throw new TypeError('backupstate: org and member must be non-empty strings');
  // A lone surrogate hashes (as UTF-8, U+FFFD) to another id's file; refused like any other caller mistake.
  if (!org.isWellFormed() || !member.isWellFormed()) throw new TypeError('backupstate: org and member must be well-formed text');
}
const NAME_RE = /^[0-9a-f]{64}$/;
const HEX32_RE = /^[0-9a-f]{32}$/;
const KEY_SEG_RE = /^[A-Za-z0-9._:-]+$/;
// Two periods kept: near Monday 00:00 this clock's week and the coordinator's granted week can differ, and each keeps
// its own naming key and index instead of overwriting the other's every run (review 7).
const SLOTS = 2;
const MAX_INDEX = 600000;   // the most objects a week can hold: the top plan's (backupsnapshot); withRun caps at the run's own cap, never above this

function dir() { return path.join(store.ROOT, 'backupstate'); }
function fileFor(org, member) {
  ids(org, member);
  const h = crypto.createHash('sha256').update(String(org) + '\u0000' + String(member)).digest('hex').slice(0, 24);
  return path.join(dir(), h + '.json');
}
/* kosmos#10544 poolup: the chunk pool's name table (engine/backuppooltable.js), beside the state file at a fixed path. */
function tableFileFor(org, member) { return fileFor(org, member).replace(/\.json$/, '.pooltable'); }
/* Whether a name table is at the path. Only ENOENT is "none": any other error counts as one there, since the UNKNOWN
   reading it guards cannot be taken again once a write has put every field in (review a2 round 2). Costs a rotation. */
function tableThere(org, member) {
  try { fs.lstatSync(tableFileFor(org, member)); return true; } catch (err) { return !(err && err.code === 'ENOENT'); }
}
const b64 = (buf) => Buffer.from(buf).toString('base64url');
const unb64 = (s) => { try { const b = Buffer.from(String(s), 'base64url'); return b.length === 32 && b64(b) === String(s) ? b : null; } catch { return null; } };
const isEpoch = (e) => Number.isSafeInteger(e) && e >= 1;
const isPosInt = (n) => Number.isSafeInteger(n) && n > 0;
const goodKey = (k) => typeof k === 'string' && k.length <= 1024 && k.split('/').length === 5 && k.split('/').every((s) => KEY_SEG_RE.test(s) && s !== '.' && s !== '..');

/* kosmos#7746 item 3: where a plan's run last stopped on the measured manifest size: { files, bytes } of its listing, the
   manifest budget it was measured under, when (ms), which folders (a hash) and which week, or undefined. Kept beside the job so a later run whose listing is
   no smaller stops before it spends anything (backuprun and backupsnapshot say when it no longer applies). */
function cleanStop(s) {
  if (!s || typeof s !== 'object' || !isPosInt(s.files) || !Number.isSafeInteger(s.bytes) || s.bytes < 0 || !isPosInt(s.budget) || !isPosInt(s.at)
    || typeof s.roots !== 'string' || !/^[0-9a-f]{16}$/.test(s.roots) || typeof s.period !== 'string' || !PERIOD_RE.test(s.period)) return undefined;
  return { files: s.files, bytes: s.bytes, budget: s.budget, at: s.at, roots: s.roots, period: s.period };
}
function cleanJob(j) {
  const out = {};
  if (!j || typeof j !== 'object') return out;
  if (isEpoch(j.lostEpoch)) out.lostEpoch = j.lostEpoch;
  if (isPosInt(j.waitUntilMs)) out.waitUntilMs = j.waitUntilMs;
  if (isPosInt(j.waits)) out.waits = j.waits;
  return out;
}

/* Whether one index entry is one this module writes, for a period. */
const goodEntry = (name, e, label) => NAME_RE.test(name) && e && goodKey(e.key) && isPosInt(e.lockedUntilMs) && HEX32_RE.test(e.memberKeyId)
  && e.key.split('/')[3] === label;

/* kosmos#7746: the row check and the row building pause every ROWS_PER_PAUSE rows, so the async readState and writeState
   can give the event loop a turn. At the top plan (two slots of 600000) each was one block of about 900 ms (measured on
   #7746). The sync versions run the same steps straight through. */
const ROWS_PER_PAUSE = 50000;
const runSync = (gen) => { let r = gen.next(); while (!r.done) r = gen.next(); return r.value; };
const turn = () => new Promise((resolve) => setImmediate(resolve));
async function runAsync(gen) { let r = gen.next(); while (!r.done) { await turn(); r = gen.next(); } return r.value; }

/* A period as stored (null for a null input), or undefined when any part is not one this module writes. */
function* periodSteps(p) {
  if (p === null) return null;
  if (!p || typeof p !== 'object' || !PERIOD_RE.test(p.label)) return undefined;
  const namingKey = unb64(p.namingKey);
  if (!namingKey) return undefined;
  if (p.namingKeyId !== backupkeys.namingKeyId(namingKey)) return undefined;
  if (p.bucket !== null && (typeof p.bucket !== 'string' || !p.bucket || p.bucket.length > 1024)) return undefined;
  if (!Array.isArray(p.index) || p.index.length > MAX_INDEX) return undefined;
  const index = new Map();
  let n = 0;
  for (const row of p.index) {
    if (++n % ROWS_PER_PAUSE === 0) yield;
    if (!Array.isArray(row) || row.length !== 4) return undefined;
    const [name, key, lockedUntilMs, memberKeyId] = row;
    if (!NAME_RE.test(name) || !goodKey(key) || !isPosInt(lockedUntilMs) || !HEX32_RE.test(memberKeyId) || index.has(name)) return undefined;
    if (key.split('/')[3] !== p.label) return undefined;   // every chunk is filed under its period (backupsnapshot keyProblem)
    index.set(name, { key, lockedUntilMs, memberKeyId });
  }
  if (index.size && p.bucket === null) return undefined;
  const pace = paceOf(p);
  if (pace === undefined) return undefined;
  return Object.assign({ label: p.label, namingKey, bucket: p.bucket, index }, pace);
}

/* kosmos#12032: a period's pacing fields, each optional, as stored or carried. undefined when any is malformed.
     sealed        the content hash of the period's last COMPLETED manifest (backupsnapshot contentHash)
     manifestAsks  manifest grant requests sent this period (each is charged one of the coordinator's 50)
     askedAt       when the last run that sent one started sending (ms), and askedFor "<epoch>:<memberKeyId>" it was for */
const ASKED_FOR_RE = /^[1-9][0-9]{0,15}:[0-9a-f]{32}$/;   // backupupload EPOCH_ID, then the member key id
function paceOf(p) {
  const out = {};
  if (p.sealed !== undefined) { if (typeof p.sealed !== 'string' || !/^[0-9a-f]{64}$/.test(p.sealed)) return undefined; out.sealed = p.sealed; }
  if (p.manifestAsks !== undefined) { if (!Number.isSafeInteger(p.manifestAsks) || p.manifestAsks < 0) return undefined; out.manifestAsks = p.manifestAsks; }
  if (p.askedAt !== undefined || p.askedFor !== undefined) {
    if (!isPosInt(p.askedAt) || typeof p.askedFor !== 'string' || !ASKED_FOR_RE.test(p.askedFor)) return undefined;
    out.askedAt = p.askedAt; out.askedFor = p.askedFor;
  }
  return out;
}

/* kosmos#10544 slice (i): the chunk pool's block, kept only while KOSMOS_BACKUP_POOL is on (backuprun) and kept through
   every read and write after it is turned off. One RANDOM naming key per member-key EPOCH (a member key never changes
   inside one, backupmemberkey), so a chunk's pool name is the same every week of the epoch. Stored as { epoch,
   memberKeyId, namingKey, namingKeyId }; in memory namingKey is a Buffer. No names are kept yet: nothing is uploaded to
   a pool until slice (ii), and a kept name would read as "already in the pool" there (review 1). Answers the block, null
   for none, or undefined when it is not one this module writes. */
const POOL_EPOCH_RE = /^[1-9][0-9]{0,15}$/;
function poolOf(x) {
  if (x === undefined || x === null) return null;
  if (!x || typeof x !== 'object' || typeof x.epoch !== 'string' || !POOL_EPOCH_RE.test(x.epoch) || !isStr(HEX32_RE, x.memberKeyId)) return undefined;
  const namingKey = unb64(x.namingKey);
  if (!namingKey || x.namingKeyId !== backupkeys.namingKeyId(namingKey)) return undefined;
  const fields = poolFieldsOf(x);
  return Object.assign({ epoch: x.epoch, memberKeyId: x.memberKeyId, namingKey }, fields.values, fields.legacy ? { legacy: true } : {});
}

/* kosmos#10544 poolup (plan section 1): the pool block's non-key fields. Each is cleaned on its own: a malformed one
   is null and sets rotationOwed (so the breakers and history survive one bad field); an absent one is null and marks
   the block legacy (an older build wrote it). Answers { values, legacy }. */
const POOL_MARKS = 8;
const POOL_FIELDS = ['bucket', 'tableKeyId', 'marks', 'rotations', 'runStarted', 'weeklyTable', 'rotationOwed', 'poolOffUntil', 'accessFaultSince'];
const POOL_WEEKLY = new Set(['choice', 'failure']);
const POOL_RUN_KINDS = new Set(['run', 'fill']);
// A regex test only of a string (review a1 round 2: test() coerces, so ['<hex>'] passed and {"toString":0} threw).
const isStr = (re, v) => typeof v === 'string' && re.test(v);
const trueOrNull = (v) => (v === true || v === null ? v : undefined);
const periodsNewest = (a, b) => (a < b ? 1 : a > b ? -1 : 0);
function poolMarkOf(m) {
  if (!m || typeof m !== 'object' || !isStr(PERIOD_RE, m.period)) return undefined;
  const weekly = m.weekly === null || POOL_WEEKLY.has(m.weekly) ? m.weekly : undefined;
  const out = { period: m.period, weekly, weeklyByChoice: trueOrNull(m.weeklyByChoice), poolListsUsedUp: trueOrNull(m.poolListsUsedUp), fillDone: trueOrNull(m.fillDone) };
  return Object.values(out).includes(undefined) ? undefined : out;
}
const POOL_CLEAN = {
  bucket: (v) => (v === null || (typeof v === 'string' && v && v.length <= 1024) ? v : undefined),
  tableKeyId: (v) => (v === null || isStr(HEX32_RE, v) ? v : undefined),
  // Written newest first, at most 8; read, a longer or repeated list does not validate (this module never writes one).
  marks: (v) => {
    if (v === null) return null;
    if (!Array.isArray(v) || v.length > POOL_MARKS) return undefined;
    const out = v.map(poolMarkOf);
    if (out.includes(undefined) || new Set(out.map((m) => m.period)).size !== out.length) return undefined;
    return out.sort((a, b) => periodsNewest(a.period, b.period));
  },
  rotations: (v) => {
    if (v === null) return null;
    if (!Array.isArray(v) || v.length > POOL_MARKS || !v.every((p) => isStr(PERIOD_RE, p))) return undefined;
    return v.slice().sort(periodsNewest);
  },
  runStarted: (v) => (v === null ? null
    : v && typeof v === 'object' && isStr(PERIOD_RE, v.period) && isPosInt(v.started) && POOL_RUN_KINDS.has(v.kind)
      ? { period: v.period, started: v.started, kind: v.kind } : undefined),
  weeklyTable: (v) => (v === null ? null : v && typeof v === 'object' && isStr(PERIOD_RE, v.period) ? { period: v.period } : undefined),
  rotationOwed: trueOrNull,
  poolOffUntil: (v) => (v === null || isPosInt(v) ? v : undefined),
  accessFaultSince: (v) => (v === null || isPosInt(v) ? v : undefined),
};
function poolFieldsOf(x) {
  const values = {};
  let legacy = false, owed = false;
  for (const k of POOL_FIELDS) {
    if (!(k in x)) { legacy = true; values[k] = null; continue; }
    let v;
    try { v = POOL_CLEAN[k](x[k]); } catch { v = undefined; }   // one field that throws costs only itself
    if (v === undefined) { owed = true; values[k] = null; } else values[k] = v;
  }
  if (owed) values.rotationOwed = true;
  return { values, legacy };
}
/* The fields as written: the newest 8 marks and rotations (older ones are dropped at every write), every field present. */
function poolFieldsForWrite(p) {
  const src = Object.assign({}, p);
  // Each trim is caught on its own: a list that cannot be sorted is left whole for its cleaner to refuse.
  if (Array.isArray(src.marks)) {
    try {
      // A mark's unset keys are written null (review a1 round 2 NIT 1: { period, fillDone: true } must not cost the list).
      const marks = src.marks.map((m) => (m && typeof m === 'object' ? Object.assign({ weekly: null, weeklyByChoice: null, poolListsUsedUp: null, fillDone: null }, m) : m));
      src.marks = marks.sort((a, b) => periodsNewest(a && a.period, b && b.period)).slice(0, POOL_MARKS);
    } catch { /* left whole */ }
  }
  if (Array.isArray(src.rotations)) { try { src.rotations = src.rotations.slice().sort(periodsNewest).slice(0, POOL_MARKS); } catch { /* left whole */ } }
  for (const k of POOL_FIELDS) if (!(k in src) || src[k] === undefined) src[k] = null;
  return poolFieldsOf(src).values;
}

/* kosmos#7746: the file this process last read or wrote as ours, per path: device, inode, size, and mtime and ctime (ns;
   no program can set a ctime back, as it can an mtime). mayReplaceSteps
   skips its full re-read when the file on disk still matches; any other file gets the whole check. */
const known = new Map();
function fingerprint(st) { return `${st.dev}:${st.ino}:${st.size}:${st.mtimeNs}:${st.ctimeNs}`; }
function remember(f) { try { known.set(f, fingerprint(fs.lstatSync(f, { bigint: true }))); } catch { known.delete(f); } }
function stillOurs(f) {
  const k = known.get(f);
  if (!k) return false;
  try { const st = fs.lstatSync(f, { bigint: true }); return st.isFile() && fingerprint(st) === k; } catch { return false; }
}

function readState(org, member) { return runSync(readSteps(org, member)); }
/* A read that does not answer ok forgets the file: only a read that found it ours may let a write skip its re-read. */
function* readSteps(org, member) {
  const f = fileFor(org, member), knownAtStart = known.get(f);
  const r = yield* readFileSteps(org, member);
  // A write that landed while this read was paused is newer than what this read found: left as it is.
  if (!r.ok && known.get(f) === knownAtStart) known.delete(f);
  return r;
}
/** readState with a turn for the event loop every ROWS_PER_PAUSE rows (kosmos#7746). The same answers. */
function readStateAsync(org, member) { return runAsync(readSteps(org, member)); }
function* readFileSteps(org, member) {
  ids(org, member);
  const f = fileFor(org, member);
  try { if (fs.lstatSync(f).isSymbolicLink()) return { ok: false, because: 'the backup state file is a link, so it was not read' }; } catch { /* missing: the read decides */ }
  let raw;
  // Fingerprinted before and after the read: kept only when both agree, so it describes the bytes read, never a file
  // swapped in meanwhile (then nothing is remembered and the next write checks in full).
  let before = null, loose = false;
  const knownAtStart = known.get(f);   // a write that lands while this read is paused is newer: never replaced below
  try {
    const st = fs.lstatSync(f, { bigint: true });
    before = fingerprint(st);
    // On Windows the mode bits stand only for the read-only attribute (the profile's ACLs protect the file), and every
    // file reads as other than 0600. There a file is loose only when it is read-only: the chmod clears that, or the next
    // write's rename would be refused. A writable file is not touched, so its fingerprint can still be kept.
    loose = process.platform === 'win32' ? (Number(st.mode) & 0o200) === 0 : (Number(st.mode) & 0o777) !== 0o600;
  } catch { /* missing: the read decides */ }
  try { raw = fs.readFileSync(f, 'utf8'); } catch (err) {
    // kosmos#10544 poolup: no state file is no block, so a name table there is the UNKNOWN reading too (review a2 round 2).
    if (err && err.code === 'ENOENT') return { ok: true, state: Object.assign({ job: {}, periods: [] }, tableThere(org, member) ? { poolUnknown: true } : {}) };
    return Object.assign({ ok: false, because: 'the backup state file could not be read' }, err && TRANSIENT.has(err.code) ? { retry: true } : {});
  }
  let after = null;
  try { after = fingerprint(fs.lstatSync(f, { bigint: true })); } catch { /* gone after the read: nothing remembered */ }
  yield;
  let got;
  try { got = JSON.parse(raw); } catch { return { ok: false, because: 'the backup state file is not one this computer wrote' }; }
  raw = null;
  if (!got || got.v !== 1 || got.org !== org || got.member !== member) return { ok: false, because: 'the backup state file is not one this computer wrote' };
  yield;
  const periods = [];
  if (Array.isArray(got.periods) && got.periods.length <= SLOTS) {
    for (const x of got.periods) { const one = yield* periodSteps(x); periods.push(one); if (!one) break; }
  } else periods.push(undefined);
  if (periods.some((x) => !x) || new Set(periods.map((x) => x.label)).size !== periods.length) return { ok: false, because: 'the backup state file is not one this computer wrote' };
  // A file left looser (a copy, a restore) is made owner-only once it has read as ours, best effort. (Its contents were
  // trusted first, as backupmemberkey does: the folder is 0700, so only this user could have loosened it.)
  // Only a loose file is changed, since a chmod moves the ctime the fingerprint holds: that file is then not
  // remembered, and the next write reads it in full once.
  if (loose) try { fs.chmodSync(f, 0o600); } catch { /* the read stands */ }
  if (known.get(f) === knownAtStart) { if (before && before === after && !loose) known.set(f, before); else known.delete(f); }
  const stop = cleanStop(got.stop);
  // A pool block that does not read is dropped, not refused: it costs only dedup (the periods are what restore needs).
  const pool = poolOf(got.pool);
  // kosmos#10544 poolup (plan section 1): the UNKNOWN reading, taken HERE, at parse, before any write of the run can put
  // every field in and erase the evidence. No block (or one an older build rebuilt) and a name table at the path: no
  // recorded key owns that table, so a rotation is owed. On a block it is set on the block (and so written); with no
  // block, poolUnknown (memory only) makes forEpoch's new block carry it, and the next parse finds it again until then.
  let poolUnknown = false;
  if (!pool || pool.legacy === true) poolUnknown = tableThere(org, member);
  if (poolUnknown && pool) pool.rotationOwed = true;
  return { ok: true, state: Object.assign({ job: cleanJob(got.job), periods }, stop ? { stop } : {}, pool ? { pool } : {}, poolUnknown && !pool ? { poolUnknown: true } : {}) };
}

/* Throws unless the file for (org, member) is absent or reads as this module's (readState's own test), with err.retry
   when the read failed for a passing reason. */
function* mayReplaceSteps(org, member) {
  if (stillOurs(fileFor(org, member))) return;
  const r = yield* readSteps(org, member);
  if (r.ok) return;
  throw Object.assign(new Error(r.retry ? 'backupstate: the existing state file could not be read just now; try again'
    : 'backupstate: the existing state file is not one this computer wrote; discardState it first'), { code: 'refused', retry: r.retry === true });
}

/* kosmos#7746: an async write takes turns, so two writes of one file could interleave and the older body land last. Async
   writes of one file run one after another (`writing` holds the newest one's promise), and a sync write while one is in
   flight throws: it would land in the middle of it. */
const writing = new Map();
function writeState(org, member, state) {
  if (writing.has(fileFor(org, member))) throw new Error('backupstate: a write of this state file is still in progress');
  return runSync(writeSteps(org, member, state));
}
/** writeState with a turn for the event loop every ROWS_PER_PAUSE rows (kosmos#7746). The same result and throws. */
function writeStateAsync(org, member, state) {
  let f;
  try { f = fileFor(org, member); } catch (err) { return Promise.reject(err); }   // a bad id rejects, as readStateAsync does
  const prev = writing.get(f) || Promise.resolve();
  let tail;
  // The entry is cleared inside the chain, before `mine` settles, so a caller resuming from `await` finds no write in
  // flight (cleared afterwards, a sync write straight after the await would throw).
  const mine = prev.catch(() => {}).then(() => runAsync(writeSteps(org, member, state)))
    .finally(() => { if (writing.get(f) === tail) writing.delete(f); });
  tail = mine.catch(() => {});
  writing.set(f, tail);
  return mine;
}
function* writeSteps(org, member, state) {
  ids(org, member);
  const list = (state && state.periods) || [];
  const periods = [];
  for (const p of list) {
    const index = [];
    for (const [name, e] of p.index) {
      if (index.push([name, e.key, e.lockedUntilMs, e.memberKeyId]) % ROWS_PER_PAUSE === 0) yield;
    }
    periods.push(Object.assign({ label: p.label, namingKey: b64(p.namingKey), namingKeyId: backupkeys.namingKeyId(p.namingKey), bucket: p.bucket, index }, paceOf(p) || {}));
  }
  // Never write what would not read back: a file that read as "not ours" would stop every later run.
  let readsBack = periods.length <= SLOTS && new Set(periods.map((x) => x.label)).size === periods.length;
  for (const x of periods) if (readsBack && (yield* periodSteps(x)) === undefined) readsBack = false;
  if (!readsBack) throw new Error('backupstate: refusing to write a period that would not read back');
  yield;
  const stop = cleanStop(state && state.stop);
  // kosmos#10544 poolup (plan review 25): a pool block never fails a state write. Key fields that would not read back
  // leave the block out (it reads as missing, and forEpoch makes a new one, as today); a bad non-key field is written
  // null with rotationOwed set (poolFieldsForWrite).
  let pool = null;
  if (state && state.pool) {
    const sp = state.pool;
    let keys = null;
    try {
      keys = { epoch: sp.epoch, memberKeyId: sp.memberKeyId, namingKey: b64(sp.namingKey), namingKeyId: backupkeys.namingKeyId(sp.namingKey) };
      if (poolOf(Object.assign({}, keys, Object.fromEntries(POOL_FIELDS.map((k) => [k, null])))) === undefined) keys = null;
    } catch { keys = null; }
    if (keys) {
      // Caught too (review a1 W1): a value no JSON could hold (a Symbol) makes a cleaner throw; the fields are then
      // written null with rotationOwed, never a failed write.
      let f;
      try { f = poolFieldsForWrite(sp); } catch { f = Object.assign(Object.fromEntries(POOL_FIELDS.map((k) => [k, null])), { rotationOwed: true }); }
      pool = Object.assign(keys, f);
    }
  }
  const body = JSON.stringify(Object.assign({ v: 1, org, member, job: cleanJob(state && state.job), periods }, stop ? { stop } : {}, pool ? { pool } : {}));
  yield;
  yield* mayReplaceSteps(org, member);
  try {
    fs.mkdirSync(dir(), { recursive: true, mode: 0o700 });
    try { fs.chmodSync(dir(), 0o700); } catch { /* the file itself is 0600 either way */ }
    require('./securewrite').writeSecret(fileFor(org, member), body, 0o600, { atomicOnly: true });
    // No turn for this process between the rename and this lstat, so it fingerprints the file just written (another
    // process writing in that instant is the one-run-at-a-time duty above).
    remember(fileFor(org, member));
  } catch (err) {
    known.delete(fileFor(org, member));   // the rename may have happened before the throw: nothing is remembered
    const code = err && typeof err.code === 'string' ? err.code : undefined;
    throw Object.assign(new Error(`backupstate: the state file could not be written${code && /^[A-Z0-9_]{1,32}$/.test(code) ? ` (${code})` : ''}`),
      { code, cause: err, retry: TRANSIENT.has(code) || TRANSIENT.has(err && err.cause && err.cause.code) });
  }
  // kosmos#10544 poolup (plan section 2, review 29): a block left out is said, so the run drops its in-memory block and
  // passes no poolNamingKey to the snapshot (that half is backuprun's, slice d).
  return { poolLeftOut: !!(state && state.pool) && !pool };
}

function forPeriod(state, label, opts = {}) {
  if (!PERIOD_RE.test(label)) throw new Error('backupstate: a period label is an ISO week, such as 2026-W41');
  if (!HEX32_RE.test(opts.memberKeyId) || !Number.isSafeInteger(opts.nowMs)) throw new Error('backupstate: forPeriod needs the member key id and the time');
  const p = ((state && state.periods) || []).find((x) => x.label === label);
  if (p) {
    const index = new Map();
    for (const [name, e] of p.index) if (e.memberKeyId === opts.memberKeyId && e.lockedUntilMs > opts.nowMs) index.set(name, e);
    return Object.assign({ label, namingKey: p.namingKey, bucket: p.bucket, index }, paceOf(p) || {});
  }
  const namingKey = opts.newKey ? opts.newKey() : backupkeys.newNamingKey();
  return { label, namingKey, bucket: null, index: new Map() };
}

/* kosmos#10544 slice (i): the pool block for `epoch` (a decimal string, as the manifest's ctx carries it) under this
   member key: the kept one when both match, else a new random naming key (another epoch, or a member key that changed). */
function forEpoch(state, epoch, opts = {}) {
  if (typeof epoch !== 'string' || !POOL_EPOCH_RE.test(epoch)) throw new Error('backupstate: an epoch is a decimal number, such as "3"');
  if (!isStr(HEX32_RE, opts.memberKeyId)) throw new Error('backupstate: forEpoch needs the member key id');
  const p = state && state.pool;
  if (p && p.epoch === epoch && p.memberKeyId === opts.memberKeyId) return copyPool(p);
  // A new block: a new naming key and no bucket, every other field carried (plan section 1: the marks of every period,
  // the rotation history, the breakers and tableKeyId, so the next 2d reads MOVED). The same epoch under another member
  // key is a corrupt block (a member key never changes inside an epoch): rotation owed.
  const carried = {};
  for (const k of POOL_FIELDS) carried[k] = p && p[k] !== undefined ? copyField(p[k]) : null;
  carried.bucket = null;
  if (p && p.epoch === epoch && p.memberKeyId !== opts.memberKeyId) carried.rotationOwed = true;
  if (!p && state && state.poolUnknown === true) carried.rotationOwed = true;   // the UNKNOWN reading, from readState
  // A new block carries no legacy flag: it is written with every field (legacy is read only at parse).
  return Object.assign({ epoch, memberKeyId: opts.memberKeyId, namingKey: opts.newKey ? opts.newKey() : backupkeys.newNamingKey() }, carried);
}
const copyField = (v) => (Array.isArray(v) ? v.map((m) => (m && typeof m === 'object' ? Object.assign({}, m) : m)) : v && typeof v === 'object' ? Object.assign({}, v) : v);
/* A copy of the block: its arrays and objects are new, its naming key Buffer is shared, as before (nothing writes into it). */
function copyPool(p) {
  const out = { epoch: p.epoch, memberKeyId: p.memberKeyId, namingKey: p.namingKey };
  for (const k of POOL_FIELDS) out[k] = p[k] !== undefined ? copyField(p[k]) : null;
  if (p.legacy) out.legacy = true;
  return out;
}

/* The state with `pool` as its pool block, whole. */
function withPool(state, pool) {
  return Object.assign({}, state, { pool: copyPool(pool) });
}

function withRun(state, period, result, opts = {}) {
  const r = result || {};
  // kosmos#7746: the run's own cap (backupsnapshot indexCapFor: a company's 200000, a plan's), never above MAX_INDEX.
  const cap = Number.isSafeInteger(opts.maxIndex) && opts.maxIndex > 0 ? Math.min(opts.maxIndex, MAX_INDEX) : MAX_INDEX;
  let index = period.index, bucket = period.bucket, leftOut = 0;
  if (r.staleIndex) index = new Map();
  if (typeof r.bucket === 'string' && r.bucket && r.bucket !== bucket) {
    // The run's chunks are under ANOTHER bucket: the old index named chunks this period can no longer use.
    index = new Map();
    bucket = r.bucket;
  }
  if (r.added instanceof Map && r.added.size && !bucket) leftOut += r.added.size;
  if (r.added instanceof Map && r.added.size && bucket) {
    index = new Map(index);
    for (const [name, e] of r.added) {
      if (index.size < cap && goodEntry(name, e, period.label)) index.set(name, { key: e.key, lockedUntilMs: e.lockedUntilMs, memberKeyId: e.memberKeyId });
      else leftOut++;
    }
  }
  // kosmos#12032: the pacing fields. Every grant request sent is added, whatever the run's outcome; sealed only from a run
  // whose manifest was stored (ok and not unchanged: an unchanged run's hash is the one already kept).
  const pace = Object.assign({}, paceOf(period) || {});
  // An index dropped (staleIndex, another bucket) means the last manifest's chunks are not this period's to reuse:
  // its hash no longer stands for what is stored, so the next run seals (review 2).
  if (r.staleIndex || (typeof r.bucket === 'string' && r.bucket && r.bucket !== period.bucket)) delete pace.sealed;
  const sent = Number.isSafeInteger(r.manifestAsks) && r.manifestAsks > 0 ? r.manifestAsks : 0;
  if (sent) {
    // A request sent may have stored another manifest (a kill, an unsure answer): the kept hash no longer names the
    // newest manifest, so it is dropped, and set again below only from a manifest known to be stored (review 4).
    delete pace.sealed;
    pace.manifestAsks = (pace.manifestAsks || 0) + sent;
    if (isPosInt(r.askedAt) && typeof opts.askedFor === 'string' && ASKED_FOR_RE.test(opts.askedFor)) { pace.askedAt = r.askedAt; pace.askedFor = opts.askedFor; }
  }
  if (r.ok === true && !r.unchanged && typeof r.sealedHash === 'string' && /^[0-9a-f]{64}$/.test(r.sealedHash)) pace.sealed = r.sealedHash;
  return Object.assign(withPeriod(state, Object.assign({ label: period.label, namingKey: period.namingKey, bucket, index }, pace)), { leftOut });
}

/* The state with `period` in the first slot (replacing any slot of its label), the other slots after it, at most SLOTS
   kept (the least recently used dropped). For writing a fresh period BEFORE its snapshot, and used by withRun. */
function withPeriod(state, period) {
  const others = ((state && state.periods) || []).filter((x) => x.label !== period.label);
  return Object.assign({}, state, { periods: [period].concat(others).slice(0, SLOTS) });
}

function discardState(org, member) {
  ids(org, member);
  const f = fileFor(org, member);
  // kosmos#7746: an async write in flight would put the old state back after the discard.
  if (writing.has(f)) return { ok: false, because: 'the backup state is being written just now; try again' };
  known.delete(f);
  try { fs.renameSync(f, `${f}.bad-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`); return { ok: true }; } catch (err) {
    if (err && err.code === 'ENOENT') return { ok: true };
    return { ok: false, because: 'the backup state file could not be set aside' };
  }
}

module.exports = { readState, readStateAsync, writeState, writeStateAsync, forPeriod, forEpoch, withPool, withRun, withPeriod, discardState, fileFor, tableFileFor, POOL_FIELDS };
