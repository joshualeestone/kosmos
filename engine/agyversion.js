'use strict';
/**
 * kosmos#10227: agy (Google's Antigravity CLI) replaces its own binary on any start with the network open (measured
 * 12-06: a one-word --print run took ~/.local/bin/agy from 1.5.24 to 1.5.25 within a minute), and every Antigravity
 * agent on the computer runs that one file. Nobody decides the change and, before this, nothing recorded it.
 *
 * This records it. It never runs agy (agy --version is itself a start, and not measured to be update-free): it reads
 * the file's size, date and file id, follows a link to the real file, and when they differ from the last reading it
 * appends one line to <data>/agy-account/binary-changes.log and keeps the new reading. The first reading is only a
 * baseline. Read at most once a minute, so agystatus.installed() can call it on every render.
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

let dirForTests = null;
let nowForTests = null;
let lastAt = -Infinity;
let lastBin = null;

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

function readRecord(d) {
  try { const r = JSON.parse(fs.readFileSync(path.join(d, 'binary.json'), 'utf8')); return r && typeof r.size === 'number' ? r : null; } catch { return null; }
}
function writeRecord(d, rec) {
  const file = path.join(d, 'binary.json');
  const tmp = file + '.' + process.pid + '.tmp';
  try {
    fs.mkdirSync(d, { recursive: true, mode: 0o700 });
    fs.writeFileSync(tmp, JSON.stringify(rec), { mode: 0o600 });
    fs.renameSync(tmp, file);
    return true;
  } catch { try { fs.rmSync(tmp, { force: true }); } catch { /* none */ } return false; }
}
function appendChange(d, line) {
  const file = path.join(d, 'binary-changes.log');
  try {
    let keep = [];
    try { keep = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean); } catch { /* first one */ }
    keep.push(line);
    fs.writeFileSync(file, keep.slice(-KEEP_LINES).join('\n') + '\n', { mode: 0o600 });
  } catch { /* best effort, as the sign-in record */ }
}

/**
 * Look at bin now (or skip if looked within the minute, for the same bin). Returns the change when one was just
 * recorded ({ at, from, to }), otherwise null. Never throws.
 */
function notice(bin, { force = false } = {}) {
  try {
    if (!bin) return null;
    const t = now();
    if (!force && bin === lastBin && t - lastAt < EVERY_MS) return null;
    lastAt = t; lastBin = bin;
    const d = dir();
    if (!d) return null;
    const cur = reading(bin);
    if (!cur) return null;   // gone or unreadable: says nothing about a version, so the record stands
    const was = readRecord(d);
    if (same(was, cur)) return null;
    const at = new Date(t).toISOString();
    if (!writeRecord(d, { ...cur, at })) return null;
    if (!was) return null;   // the first reading is a baseline, not a change
    const change = { at, from: { size: was.size, mtimeMs: was.mtimeMs, ino: was.ino, real: was.real }, to: { size: cur.size, mtimeMs: cur.mtimeMs, ino: cur.ino, real: cur.real } };
    appendChange(d, JSON.stringify(change));
    console.log('agy: the Antigravity program changed (' + was.size + ' to ' + cur.size + ' bytes); recorded in agy-account/binary-changes.log (kosmos#10227)');
    return change;
  } catch { return null; }
}

/** The most recent recorded change, or null. */
function lastChange() {
  const d = dir();
  if (!d) return null;
  try {
    const lines = fs.readFileSync(path.join(d, 'binary-changes.log'), 'utf8').split('\n').filter(Boolean);
    return lines.length ? JSON.parse(lines[lines.length - 1]) : null;
  } catch { return null; }
}

function setDirForTests(d) { dirForTests = d || null; lastAt = -Infinity; lastBin = null; }
function setNowForTests(fn) { nowForTests = fn || null; }

module.exports = { notice, lastChange, reading, setDirForTests, setNowForTests, EVERY_MS, KEEP_LINES };
