'use strict';
/**
 * kosmos#10544 poolup slice c2b (plan poolwire-10544 sections 2 and 4): the scan key a stat entry carries, and the
 * prediction that reads the name table to say what an unchanged file will cost. It spends nothing and sends nothing;
 * backupsnapshot's pool mode (slice c2c, plan poolmode-10544) calls predictFiles.
 *
 * scanKeyOf(f, { tag, rulesHash, maxText })   the file's scan key (64 hex), or null when the tag or the rules hash is
 *                                             null (then no entry is written and nothing is predicted). Read from the
 *                                             LISTED file (f.keepKeys, f.lineBlocks), never from a root config.
 * predictFiles(listed, table, opts)           { ok: true, files, names } | { ok: false, why: 'table' | 'deadline' |
 *                                             'input' }. 'input': opts.nowMs or opts.floorMs is not finite, checked before
 *                                             any statOf (a NaN nowMs would read every lock as live). Never throws.
 *                                             A row and its arrays are READ-ONLY to the caller: a row's names is the array
 *                                             statOf returned, not a copy (c2c).
 *
 * It requires neither backuppooltable nor backupstate (plan review c2b 19 W1): the table comes in as an argument, so
 * loading backupsnapshot loads neither.
 */
const crypto = require('crypto');

/* A yield every PREDICT_YIELD_FILES files: about what one event-loop turn of the board can spare for this loop, as
   backupsnapshot's own walk spares per pause (plan poolwire-10544 section 4). */
const PREDICT_YIELD_FILES = 2000;
/* And every PREDICT_YIELD_NAMES names peeked, since 2,000 large files can hold far more names than 2,000 small ones
   (plan review c2b 7 N3): the parent asks for a yield every few thousand lines or names. */
const PREDICT_YIELD_NAMES = 5000;

const UNPREDICTED = (path) => ({ path, predicted: false, skipped: false, chunks: null, sealedBytes: null, names: null, allProved: false, shortNames: [] });

function scanKeyOf(f, { tag, rulesHash, maxText } = {}) {
  if (typeof tag !== 'string' || !tag || typeof rulesHash !== 'string' || !rulesHash) return null;
  if (!f || typeof f !== 'object') return null;
  const keep = Array.isArray(f.keepKeys) ? f.keepKeys.slice() : null;   // list order kept: keptKeys writes in that order
  return crypto.createHash('sha256').update(JSON.stringify([keep, !!f.lineBlocks, maxText, tag, rulesHash])).digest('hex');
}

const turn = () => new Promise((r) => setImmediate(r));   // a macrotask turn, never a microtask (plan review c2b 13 W2)

function sameStat(e, f, key) {
  return e.size === f.size && e.mtimeNs === String(f.mtimeNs) && e.ctimeNs === String(f.ctimeNs) && e.ino === String(f.ino) && e.scanKey === key;
}

/* One file's row from its stat entry, reading each name's table entry with peek. peeked counts the names read. */
function rowOf(f, e, table, nowMs, floorMs, counter) {
  if (e.skipped === true) return { path: f.path, predicted: true, skipped: true, chunks: 0, sealedBytes: 0, names: [], allProved: true, shortNames: [] };
  let allProved = true;
  const short = new Set();
  for (const name of e.names) {
    counter.peeked += 1;
    const t = table.peek(name);
    const lock = t && t.proved ? t.proved.lock : null;
    if (typeof lock !== 'number' || lock <= nowMs) { allProved = false; continue; }   // no entry, a candidate, or lapsed
    if (lock < floorMs) short.add(name);
  }
  return { path: f.path, predicted: true, skipped: false, chunks: e.chunks, sealedBytes: e.sealedBytes, names: e.names, allProved, shortNames: [...short] };
}

async function predictFiles(listed, table, opts = {}) {
  try {
    const { tag, rulesHash, maxText, floorMs, nowMs } = opts;
    if (!Number.isFinite(nowMs) || !Number.isFinite(floorMs)) return { ok: false, why: 'input' };
    const now = typeof opts.now === 'function' ? opts.now : Date.now;
    const deadlineMs = Number.isFinite(opts.deadlineMs) ? opts.deadlineMs : Infinity;
    if (now() > deadlineMs) return { ok: false, why: 'deadline' };
    const files = [];
    const names = new Set();
    const counter = { peeked: 0 };
    let sinceFiles = 0, namesAtTurn = 0;
    for (const f of Array.isArray(listed) ? listed : []) {
      if (sinceFiles >= PREDICT_YIELD_FILES || counter.peeked - namesAtTurn >= PREDICT_YIELD_NAMES) {
        await turn();
        sinceFiles = 0; namesAtTurn = counter.peeked;
        if (now() > deadlineMs) return { ok: false, why: 'deadline' };
      }
      sinceFiles += 1;
      const key = scanKeyOf(f, { tag, rulesHash, maxText });
      if (key === null) { files.push(UNPREDICTED(f && f.path)); continue; }   // statOf is never called (plan review c2b 11 N2)
      const e = table.statOf(f.path);
      if (!e || !sameStat(e, f, key)) { files.push(UNPREDICTED(f.path)); continue; }
      const row = rowOf(f, e, table, nowMs, floorMs, counter);
      for (const n of row.names) names.add(n);
      files.push(row);
    }
    return { ok: true, files, names: [...names] };
  } catch {
    return { ok: false, why: 'table' };   // a busy, stale, unsettled or broken table, or any other throw
  }
}

module.exports = { scanKeyOf, predictFiles, PREDICT_YIELD_FILES, PREDICT_YIELD_NAMES };
