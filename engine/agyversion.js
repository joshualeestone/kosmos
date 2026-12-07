'use strict';
/**
 * kosmos#10227: agy (Google's Antigravity CLI) replaces its own binary on any start with the network open (measured
 * 12-06: a one-word --print run took ~/.local/bin/agy from 1.5.24 to 1.5.25 within a minute), and every Antigravity
 * agent on the computer runs that one file. Nobody decides the change and, before this, nothing recorded it.
 *
 * This records it. It never runs agy (agy --version is itself a start, and not measured to be update-free): it reads
 * the file's size, date and file id, follows a link to the real file, and when they differ from the last reading it
 * appends one line to <data>/agy-account/binary-changes.log and keeps the new reading. The first reading is only a
 * baseline. Read at most once a minute unless forced.
 *
 * noticedAt is when Kosmos looked and saw the change, not when the file changed; to.mtimeMs is when the file was written.
 *
 * Kosmos does not pin agy (the decision on the card): the binary is the person's own install, agy has no switch for
 * its updater, and a pinned copy would also hold back Google's sign-in fixes. A recorded change is something a later
 * breakage can be tied to.
 *
 * A test never reads or writes the real record: with no folder set (setDirForTests) it does nothing in a test run.
 */
const fs = require('node:fs');
const path = require('node:path');

const EVERY_MS = 60 * 1000;
const KEEP_LINES = 50;
const AFTER_RUN_MS = 90 * 1000;   // agy updates from a background process of its own, which can outlive the run that started it

let dirForTests = null;
let nowForTests = null;
let lastAt = -Infinity;
let lastBin = null;
let later = (fn, ms) => { const h = setTimeout(fn, ms); if (h.unref) h.unref(); return h; };
const REAL_LATER = later;
let pending = null;
let runBin = null;     // the newest run's binary and when it ended: the later look is AFTER_RUN_MS after that one
let runAt = 0;

function now() { return nowForTests ? nowForTests() : Date.now(); }
function dir() {
  if (dirForTests) return dirForTests;
  if (require('./live-execution').inTestRun()) return null;
  return path.join(require('./store').ROOT, 'agy-account');
}

/** PURE-ish: { size, mtimeMs, ino, real } of the file bin names (a link is followed), or null if it cannot be read. */
function reading(bin) {
  try {
    const real = fs.realpathSync(bin);
    const s = fs.statSync(real);
    if (!s.isFile()) return null;
    return { size: s.size, mtimeMs: Math.round(s.mtimeMs), ino: s.ino, real };
  } catch { return null; }
}
function same(a, b) { return !!a && !!b && a.size === b.size && a.mtimeMs === b.mtimeMs && a.ino === b.ino && a.real === b.real; }

/* undefined: no record yet. null: a record that cannot be read (cut short, hand-edited). */
function readRecord(d) {
  let text;
  try { text = fs.readFileSync(path.join(d, 'binary.json'), 'utf8'); } catch (e) { return e && e.code === 'ENOENT' ? undefined : null; }
  try { const r = JSON.parse(text); return r && typeof r.size === 'number' ? r : null; } catch { return null; }
}
function writeRecord(d, rec) {
  try {
    fs.mkdirSync(d, { recursive: true, mode: 0o700 });
    require('./store').saveFlushed(path.join(d, 'binary.json'), JSON.stringify(rec));
    return true;
  } catch { return false; }
}
function appendChange(d, change) {
  const file = path.join(d, 'binary-changes.log');
  try {
    let keep = [];
    try { keep = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean); } catch { /* first one */ }
    let prev = null;
    try { prev = keep.length ? JSON.parse(keep[keep.length - 1]) : null; } catch { /* not ours */ }
    if (prev && same(prev.to, change.to) && (same(prev.from, change.from) || (prev.from === null && change.from === null))) return 'already';
    keep.push(JSON.stringify(change));
    require('./store').saveFlushed(file, keep.slice(-KEEP_LINES).join('\n') + '\n');
    return true;
  } catch { return false; }
}

/**
 * Look at bin now (or skip if looked within the minute, for the same bin). Returns the change when one was just
 * recorded ({ noticedAt, from, to }), otherwise null. Never throws.
 */
function notice(bin, { force = false } = {}) {
  try {
    if (!bin) return null;
    const t = now();
    if (!force && bin === lastBin && t >= lastAt && t - lastAt < EVERY_MS) return null;
    const d = dir();
    if (!d) return null;
    const cur = reading(bin);
    if (!cur) return null;   // gone or unreadable: says nothing about a version, so the record stands
    lastAt = t; lastBin = bin;
    const was = readRecord(d);
    if (same(was, cur)) return null;
    const noticedAt = new Date(t).toISOString();
    if (was === undefined) { writeRecord(d, { ...cur, noticedAt }); return null; }   // the first reading is a baseline, not a change
    const from = was ? { size: was.size, mtimeMs: was.mtimeMs, ino: was.ino, real: was.real } : null;   // null: the old reading was unreadable
    const change = { noticedAt, from, to: { size: cur.size, mtimeMs: cur.mtimeMs, ino: cur.ino, real: cur.real } };
    const logged = appendChange(d, change);
    if (!logged) return null;   // the record keeps the old reading
    writeRecord(d, { ...cur, noticedAt });
    if (logged === 'already') return null;
    const how = !was ? 'its last reading could not be read' : was.size === cur.size ? 'replaced, same size' : was.size + ' to ' + cur.size + ' bytes';
    console.log('agy: the Antigravity program changed (' + how + '); recorded in agy-account/binary-changes.log (kosmos#10227)');
    return change;
  } catch { return null; }
}

/** After a run of agy that Kosmos started: look now, and once more AFTER_RUN_MS after the newest such run. */
function afterRun(bin) {
  notice(bin, { force: true });
  try {
    if (!bin || !dir()) return;
    runBin = bin; runAt = now();
    if (!pending) arm(AFTER_RUN_MS);
  } catch { pending = null; }
}
function arm(ms) {
  pending = later(() => {
    pending = null;
    const left = runAt + AFTER_RUN_MS - now();
    if (left > 0) { arm(Math.min(left, AFTER_RUN_MS)); return; }   // a run ended since this was set
    notice(runBin, { force: true });
  }, ms);
}

function setDirForTests(d) { dirForTests = d || null; lastAt = -Infinity; lastBin = null; pending = null; }
function setLaterForTests(fn) { later = fn || REAL_LATER; pending = null; }
function setNowForTests(fn) { nowForTests = fn || null; }

module.exports = { notice, afterRun, setDirForTests, setNowForTests, setLaterForTests, EVERY_MS, KEEP_LINES, AFTER_RUN_MS };
