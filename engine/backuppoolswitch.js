'use strict';
/**
 * kosmos#10544 poolswitch d1 (plan .claude/plans/poolswitch-10544.md sections 4.2 to 4.7): the pure parts of a pool run,
 * called from backuprun's snapshotStep, which keeps the orchestration, every state write and every table FILE call.
 *
 *   probe(macRequest, { owner, epoch, bucket })   one fresh random name sent to /extend (floorMs null) and then to the
 *       pool-head route; both spend nothing. Answers { admit: true, period, remaining } | { poolOff: true, because }
 *       | { otherEpoch: true } | { weekly: true, because }. Never throws for a refusal (askSigned catches a throwing
 *       macRequest), so a throw from here is a bug the caller catches (4.10).
 *   consumeLeftover(block)   the block with a crashed run's mark consumed (parent 2a): kind run marks its period
 *       weekly 'failure' only when that period has no reason yet; kind fill adds nothing; runStarted null.
 *   gateFor({ remaining })   { poolGate, poolRegate }, two closures over one run's figures (4.6).
 *   rotate(block, { period, nowMs, newKey? })   the ONE rotation transition (2d and the rotate row of 4.7).
 *   endedBlock(block, { period, end, answer, staleIndex, nowMs })   what one pool ending records in the block (4.7);
 *       answer is the GUARDED pool object (poolOfAnswer). Answers { block, deleteSealed }.
 *   poolOfAnswer(answer)   { ap, end }: the pool object read once, guarded (a missing one reads as end 'failed').
 *   POOL_TABLE_LOAD_MAX   the byte cap every production table load passes (a d1 placeholder; d4 sets the figure).
 * Nothing here writes state or touches a table file.
 */
const crypto = require('crypto');
const up = require('./backupupload');
const snap = require('./backupsnapshot');
const { periodEndMs } = require('./backuppoolwalk');
const backupkeys = require('./backupkeys');
// roomLeft is the snapshot's own boundary test (backupsnapshot.js:1274), so the gate and the snapshot cannot disagree at
// the boundary (plan 4.6, review 16 N2; poolswitch-decisions.md d1-1 on why this module requires it).
const { roomLeft } = require('./backuppoolextend');

const DAY_MS = 24 * 60 * 60 * 1000;
const WEEK_MS = 7 * DAY_MS;
const POOL_MARKS = 8;
const POOL_OFF_DAY_MS = DAY_MS;
const POOL_OFF_WEEK_MS = 7 * DAY_MS;
const BREAKER_MS = 28 * DAY_MS;
// The state file's own bucket test (POOL_CLEAN.bucket, backupstate.js:275): a longer prefix would not read back.
const BUCKET_MAX = 1024;
// kosmos#10544 d1 placeholder (plan 4.4, "D1's figure"): 256 MiB, known to be below a freshly compacted table at the j3
// tree. It acts on no real Mac before d4 opens the memory gate, and d4 replaces it with a measured figure.
const POOL_TABLE_LOAD_MAX = 268435456;
// The manifest bounds a pool run and its fallback may seal: 2 x (MAX_REGRANTS + 1), replays charged twice (D5).
const MANIFEST_BOUNDS = 8;

/* ---- the probe (4.3) ---- */

const safeCount = (v) => Number.isSafeInteger(v) && v >= 0;
const NOT_SIGNED = (route) => `does not sign POST "${route}"`;
/* A refusal that says the route is not offered: the code, the tunnel's exact text for THAT route, or a 404 that does
   not carry the backup_off code (the coordinator's "backup is off", which is not the pool's). */
function notOffered(out, route, code) {
  const o = out || {};
  const c = o.code || null;
  if (c === code) return true;
  if (typeof o.because === 'string' && o.because.includes(NOT_SIGNED(route))) return true;
  return o.status === 404 && c !== 'backup_off';
}
async function probe(macRequest, { owner, epoch, bucket } = {}) {
  const name = crypto.randomBytes(32).toString('hex');
  const runBucket = bucket && typeof bucket === 'object' ? bucket : null;
  const x = await up.askExtend(macRequest, [name], owner, runBucket, epoch, null);
  if (!x || !x.ok) {
    const out = (x && x.out) || {};
    if (notOffered(out, up.EXTEND_ROUTE, 'backup_pool_off')) return { poolOff: true, because: out.because || 'the extend route is not offered' };
    if (out.otherEpoch !== undefined) return { otherEpoch: true };
    return { weekly: true, because: out.because || 'the extend probe was refused' };
  }
  // D9: a remaining that is null, or a count that is null (remainingOf answers null for a malformed one too), is the
  // relay saying it keeps no pool allowance: pool-off for a day, never a figure invented here.
  if (!x.remaining || !safeCount(x.remaining.objects) || !safeCount(x.remaining.bytes)) return { poolOff: true, because: 'the extend probe answered no remaining allowance' };
  if (!(x.unknown instanceof Set) || !x.unknown.has(name)) return { weekly: true, because: 'the extend probe did not answer its name unknown' };
  // A null period is not skew (review 13 N1): a missing field says nothing about the relay's clock.
  if (typeof x.period !== 'string') return { weekly: true, because: 'the extend probe answered no period' };
  const h = await up.askPoolHead(macRequest, [name], owner, runBucket, epoch);
  if (!h || !h.ok) {
    const out = (h && h.out) || {};
    if (notOffered(out, up.POOL_HEAD_ROUTE, 'read_needs_escrowd')) return { poolOff: true, because: out.because || 'the pool-head route is not offered' };
    return { weekly: true, because: out.because || 'the pool-head probe was refused' };
  }
  if (!(h.unknown instanceof Set) || !h.unknown.has(name)) return { weekly: true, because: 'the pool-head probe did not answer its name unknown' };
  return { admit: true, period: x.period, remaining: { objects: x.remaining.objects, bytes: x.remaining.bytes } };
}

/* ---- block transitions (2a, 2d, 4.7) ---- */

const newestFirst = (a, b) => (a < b ? 1 : a > b ? -1 : 0);
const fullMark = (m) => Object.assign({ period: m.period, weekly: null, weeklyByChoice: null, poolListsUsedUp: null, fillDone: null }, m);
function copyBlock(block) {
  const out = Object.assign({}, block);
  if (Array.isArray(block.marks)) out.marks = block.marks.map((m) => Object.assign({}, m));
  if (Array.isArray(block.rotations)) out.rotations = block.rotations.slice();
  if (block.runStarted && typeof block.runStarted === 'object') out.runStarted = Object.assign({}, block.runStarted);
  return out;
}
/* The period's mark, or null. */
function markOf(block, period) {
  const marks = block && Array.isArray(block.marks) ? block.marks : [];
  return marks.find((m) => m && m.period === period) || null;
}
/* The block's marks with `period`'s mark changed by `fields` (made when absent), newest first, at most 8. */
function marksWith(block, period, fields) {
  const marks = (Array.isArray(block.marks) ? block.marks : []).filter((m) => m && m.period !== period).map((m) => Object.assign({}, m));
  const had = markOf(block, period);
  marks.push(fullMark(Object.assign({}, had || { period }, fields)));
  return marks.sort((a, b) => newestFirst(a.period, b.period)).slice(0, POOL_MARKS);
}
/* A period's reason, set once: a reason is never moved from failure back to choice (parent :66). */
function withReason(block, period, reason) {
  const had = markOf(block, period);
  if (had && had.weekly === 'failure') return block.marks.map((m) => Object.assign({}, m));
  return marksWith(block, period, { weekly: reason });
}

function consumeLeftover(block) {
  const out = copyBlock(block);
  const rs = block.runStarted;
  if (rs && typeof rs === 'object') {
    const had = markOf(block, rs.period);
    if (rs.kind === 'run' && !(had && had.weekly)) out.marks = marksWith(block, rs.period, { weekly: 'failure' });
  }
  out.runStarted = null;
  return out;
}

function rotate(block, { period, nowMs, newKey } = {}) {
  const out = copyBlock(block);
  out.namingKey = typeof newKey === 'function' ? newKey() : backupkeys.newNamingKey();
  out.bucket = null;
  const before = (Array.isArray(block.rotations) ? block.rotations : []).filter((r) => r !== period);
  out.rotations = [period].concat(before).sort(newestFirst).slice(0, POOL_MARKS);
  out.rotationOwed = null;
  out.runStarted = null;
  out.marks = withReason(block, period, 'failure');
  // The 28-day breaker: another rotation inside the same 8 consecutive periods (a periodEndMs difference below 8 weeks).
  const end = periodEndMs(period);
  const near = end !== null && before.some((r) => { const e = periodEndMs(r); return e !== null && Math.abs(end - e) < 8 * WEEK_MS; });
  if (near) out.poolOffUntil = nowMs + BREAKER_MS;
  // tableKeyId is KEPT, so the next 2d reads MOVED (parent :200).
  return out;
}

/* The pool object read once, guarded (4.7): a missing or non-object pool reads as {} with end 'failed'. */
function poolOfAnswer(answer) {
  const ap = answer && answer.pool && typeof answer.pool === 'object' ? answer.pool : {};
  const end = typeof ap.end === 'string' ? ap.end : 'failed';
  return { ap, end };
}
const SUCCESS_ENDS = new Set(['complete', 'unchanged']);
function endedBlock(block, { period, end, answer, staleIndex, nowMs } = {}) {
  const ap = answer && typeof answer === 'object' ? answer : {};
  let out = copyBlock(block);
  let deleteSealed = false;
  const rotates = end === 'rotate' || (end === 'moved' && ap.moved === 'bucket');
  if (rotates) {
    out = rotate(block, { period, nowMs });
    deleteSealed = true;
  } else {
    if (SUCCESS_ENDS.has(end)) out.accessFaultSince = null;
    else if (end === 'precheck') { if (staleIndex !== true) out.marks = withReason(block, period, 'failure'); }
    else if (end === 'choice') out.marks = withReason(block, period, 'choice');
    else {
      out.marks = withReason(block, period, 'failure');
      if (end === 'access') {
        const since = block.accessFaultSince;
        if (since === null || since === undefined) out.accessFaultSince = nowMs;
        else if (snap.periodOf(since) < period) out.poolOffUntil = nowMs + POOL_OFF_WEEK_MS;
      } else if (end === 'breaker') out.poolOffUntil = nowMs + POOL_OFF_WEEK_MS;
      else if (end === 'poolOff') out.poolOffUntil = nowMs + POOL_OFF_DAY_MS;
      else if (end === 'poolLists') out.marks = marksWith(Object.assign({}, block, { marks: out.marks }), period, { poolListsUsedUp: true });
    }
    // The bucket rule: learned once, never over another, and only a prefix the state file can read back.
    const bp = ap.bucketPrefix;
    if ((block.bucket === null || block.bucket === undefined) && typeof bp === 'string' && bp && bp.length <= BUCKET_MAX) out.bucket = bp;
  }
  // Every fall-through that demoted a name drops the period's kept hash (P4): what is stored no longer matches it.
  const fallThrough = !SUCCESS_ENDS.has(end) && end !== 'precheck';
  if (fallThrough && typeof ap.demoted === 'number' && ap.demoted > 0) deleteSealed = true;
  out.runStarted = null;
  return { block: out, deleteSealed };
}

/* ---- the gate and the re-gate (4.6) ---- */

const UPPER_BYTES_PER_CHUNK = 4148;
function gateFor({ remaining } = {}) {
  const rem = remaining && typeof remaining === 'object' ? { objects: remaining.objects, bytes: remaining.bytes } : null;
  const zero = () => ({ objects: 0, bytes: 0 });
  // The run's figures, set by the gate and moved by the re-gate. byPath: path -> the file's per-file figures and flags.
  let byPath = null, sums = null, keyLen = 0, extendN = 0;
  const shape = (f, n, L) => (f.over ? 2 * f.pathJson + 1024 : 2 * f.pathJson + 1024 + n * (snap.CHUNK_NAME_LEN + 3) + n * (snap.CHUNK_NAME_LEN + 6 + L));
  const nOf = (f) => (f.nUpper ? f.nMax : f.nRow);
  const weeklyOf = (f, x) => (f.weeklyUpper ? f.known[x] + Math.max(0, f.upper[x] - f.known[x]) : f.known[x]);
  const worstOf = (f, x) => (f.worstUpper ? 2 * f.upper[x] : 0);
  function totals() {
    const mPool = snap.sealedMax(sums.sPool), mWeekly = snap.sealedMax(sums.sWeekly);
    return {
      worstCase: { objects: sums.worstO + 2 * extendN + 2 * sums.listed + MANIFEST_BOUNDS, bytes: sums.worstB + MANIFEST_BOUNDS * mPool },
      weeklyCost: { objects: sums.weeklyO + MANIFEST_BOUNDS, bytes: sums.weeklyB + MANIFEST_BOUNDS * mWeekly },
    };
  }
  /* A per-file change: take the file out of the sums, change its flags, put it back. */
  function put(f, sign) {
    sums.weeklyO += sign * weeklyOf(f, 'objects'); sums.weeklyB += sign * weeklyOf(f, 'bytes');
    sums.worstO += sign * worstOf(f, 'objects'); sums.worstB += sign * worstOf(f, 'bytes');
    sums.listed += sign * nOf(f);
    sums.sPool += sign * shape(f, nOf(f), keyLen); sums.sWeekly += sign * shape(f, nOf(f), snap.MAX_KEY_LEN);
  }
  function move(f, change) { put(f, -1); change(f); put(f, 1); }
  const poolGate = (view) => {
    const maxFile = view.maxFile;
    keyLen = view.keyLen;
    extendN = Array.isArray(view.extendNames) ? view.extendNames.length : 0;
    byPath = new Map();
    sums = { weeklyO: 0, weeklyB: 0, worstO: 0, worstB: 0, listed: 0, sPool: 1024, sWeekly: 1024 };
    for (const s of view.skipped || []) { const b = snap.entryBytes(s); sums.sPool += b; sums.sWeekly += b; }
    const files = view.files || [], rows = view.predictions || [];
    for (let i = 0; i < files.length; i++) {
      const file = files[i], row = rows[i] || {};
      const nMax = snap.chunksMax(file, maxFile);
      const over = file.size > maxFile;
      const upper = { objects: nMax, bytes: over ? 0 : snap.sealedMax(2 * file.size) + nMax * UPPER_BYTES_PER_CHUNK };
      const predicted = row.predicted === true;
      const known = !predicted ? { objects: upper.objects, bytes: upper.bytes }
        : row.skipped === true ? zero() : { objects: row.chunks, bytes: row.sealedBytes };
      const f = { pathJson: Buffer.byteLength(JSON.stringify(file.path)), over, nMax, nRow: predicted ? (row.skipped === true ? 0 : row.chunks) : nMax,
        upper, known, weeklyUpper: !predicted, worstUpper: !predicted || row.allProved !== true, nUpper: !predicted };
      byPath.set(file.path, f);
      put(f, 1);
    }
    const t = totals();
    if (!roomLeft(rem, zero(), zero(), t.worstCase, t.weeklyCost)) return { go: false };
    return { go: true, worstCase: t.worstCase, weeklyCost: t.weeklyCost, remaining: { objects: rem.objects, bytes: rem.bytes } };
  };
  const poolRegate = (view) => {
    if (!byPath) return { go: false };
    for (const d of (view && view.demoted) || []) {
      const f = byPath.get(d && d.path);
      if (!f) return { go: false };
      if (d.kind === 'pass') move(f, (x) => { x.worstUpper = true; });
      else if (d.kind === 'names') move(f, (x) => { x.weeklyUpper = true; x.nUpper = true; if (d.allProved === true) x.worstUpper = true; });
      else return { go: false };   // a kind the snapshot does not emit today fails closed, as an unknown path does
    }
    const t = totals();
    return { go: true, worstCase: t.worstCase, weeklyCost: t.weeklyCost };
  };
  return { poolGate, poolRegate };
}

module.exports = { probe, consumeLeftover, gateFor, rotate, endedBlock, poolOfAnswer, markOf, marksWith, POOL_TABLE_LOAD_MAX, BUCKET_MAX };
