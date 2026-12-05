'use strict';
/**
 * kosmos#10088: "Download my Kosmos", one zip a person can keep, taken before a Cloud computer is deleted (and useful on
 * any computer). Composed from reviewed parts, never a second copy of them:
 *
 *   engine/backuptick.js      which folders are the person's work (rootsFor, over inputsHere): the workers folder, the
 *                             projects, agent and project folders elsewhere, and each agent's own transcripts. Kosmos's
 *                             own data, provider sign-in folders and every hidden folder in the home are refused there.
 *   engine/backupsnapshot.js  the walk (listFiles: no links followed, no hard links, deny-listed folders pruned) and the
 *                             read (readListed: opened without following a link, the same file the walk saw, its real
 *                             path inside the root, at most MAX_FILE bytes)
 *   engine/backupscan.js      what may leave (scanFile): credential-shaped paths skipped, credentials masked in place,
 *                             compressed and unscannable files skipped. FAIL CLOSED, as in a backup.
 *   engine/zipwrite.js        the zip records (stored entries, UTF-8 names, no ZIP64)
 *
 * So the export holds exactly what a backup would hold, in a form that opens on any computer. What was left out, and
 * why, is written into the zip as LEFT-OUT.txt, and counted in the summary the page shows first.
 *
 * Each file is read and scanned ONCE, in memory (at most MAX_FILE), and its header written with the size and CRC of the
 * bytes that follow, so nothing is read twice and a file that changes between two reads cannot make the zip lie. The
 * whole length is not known in advance (a masked file changes size), so the caller streams without a content-length;
 * a cut download has no central directory and every unzipper refuses it.
 *
 * Limits, said and not worked around: no ZIP64, so at most LIMIT_ENTRIES - 1 files and under 4 GB in one zip. The
 * summary says "too large" before anything starts when the listed sizes already pass that, and a download that passes
 * it while streaming (masking lengthens text) stops with an error rather than writing a zip that is wrong.
 */
const fs = require('fs');
const zlib = require('zlib');
const zipwrite = require('./zipwrite');

const TOP = 'Kosmos';
const LEFT_OUT_NAME = 'LEFT-OUT.txt';
const LEFT_OUT_LINES = 5000;   // the file names that many, then counts the rest
// A margin under the format's own limits, for the headers, LEFT-OUT.txt and the central directory.
const MAX_BYTES = 3.5 * 2 ** 30;
const MAX_ENTRIES = zipwrite.LIMIT_ENTRIES - 2;

function parts(deps) {
  return {
    tick: (deps && deps.backuptick) || require('./backuptick'),
    snap: (deps && deps.backupsnapshot) || require('./backupsnapshot'),
    scan: (deps && deps.backupscan) || require('./backupscan'),
    fs: (deps && deps.fs) || fs,
  };
}

/* Every file that may go in, through the snapshot's own lister (listRoots: roots nested by folder identity refused,
   each file judged again with its root's parent folders in front, the file limit across all roots). Returns
   { ok, files, left, skipped, over } or { ok: false, because }. files: listRoots' own records ({ path: '<root>/<rel>',
   rel, rootReal, near, dev, ino, size }), which readListed takes as they are. left: folders rootsFor left out. */
async function collect(input, deps) {
  const p = parts(deps);
  const { roots, left: rootLeft } = p.tick.rootsFor(input || {});
  const left = (rootLeft || []).slice();
  if (!roots.length) return { ok: false, because: left.length ? `nothing could be exported: ${left[0].what}, because ${left[0].why}` : 'nothing could be exported' };
  let listed;
  try { listed = await p.snap.listRoots(roots, p.fs, null); } catch { listed = 'could not be listed'; }
  if (typeof listed === 'string') return { ok: false, because: `nothing could be exported: ${listed}` };
  if (listed.over) return { ok: false, because: 'there are more files than one export can list' };
  const skipped = listed.skipped.map((s) => ({ path: s.path, why: s.why }));
  // Each file's root by the root's real path, as listRoots resolved it: a root's name can have several parts
  // (agents/<id>, elsewhere/<slug>, a transcript root), so the first segment of the path is not it.
  const nameOf = new Map();
  for (const r of roots) { try { nameOf.set(p.fs.realpathSync(r.path), r.name); } catch { /* listRoots left it out */ } }
  const files = listed.files.map((f) => Object.assign({}, f, { root: nameOf.get(f.rootReal) || f.path.split('/')[0] }));
  return { ok: true, files, left, skipped, skippedExtra: listed.skippedExtra || 0 };
}

/* What the page shows before the download: per root its file count and listed size, the totals, what is left out, and
   whether one zip can hold it. Sizes are as listed; masking can change a text file's size by a little. */
async function summary(input, deps) {
  const c = await collect(input, deps);
  if (!c.ok) return c;
  const per = new Map();
  let bytes = 0;
  for (const f of c.files) {
    const name = f.root;
    const r = per.get(name) || { name, files: 0, bytes: 0 };
    r.files += 1; r.bytes += f.size; bytes += f.size;
    per.set(name, r);
  }
  const roots = [...per.values()];
  const files = c.files.length;
  const maxFile = parts(deps).snap.MAX_FILE;
  const tooBigFiles = c.files.filter((f) => f.size > maxFile).length;
  const tooLarge = files > MAX_ENTRIES ? `more than ${MAX_ENTRIES} files, more than one download can hold`
    : bytes > MAX_BYTES ? 'more than 3.5 GB, more than one download can hold' : null;
  return { ok: true, roots, files, bytes, left: c.left, skipped: c.skipped.length + c.skippedExtra, tooBigFiles, tooLarge };
}

/* The date as this computer's clock reads it (the file name and LEFT-OUT.txt), not UTC's. */
function localDate(d) {
  const two = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

function leftOutText(left, skipped, masked, extra, when) {
  const lines = [
    `What this download from Kosmos (${when}) did not include, and why.`,
    'Credentials are never included: files shaped like keys, tokens or sign-in stores are left out, and a credential',
    'found inside a text file is replaced in place, so the rest of the file is kept.',
    '',
  ];
  if (left.length) {
    lines.push('Folders left out:');
    for (const l of left) lines.push(`  ${l.what}: ${l.why}`);
    lines.push('');
  }
  if (masked.length) {
    lines.push('Files kept with a credential replaced:');
    for (const m of masked.slice(0, LEFT_OUT_LINES)) lines.push(`  ${m}`);
    if (masked.length > LEFT_OUT_LINES) lines.push(`  and ${masked.length - LEFT_OUT_LINES} more`);
    lines.push('');
  }
  if (skipped.length) {
    lines.push('Files left out:');
    for (const s of skipped.slice(0, LEFT_OUT_LINES)) lines.push(`  ${s.path}: ${s.why}`);
    if (skipped.length + extra > LEFT_OUT_LINES) lines.push(`  and ${skipped.length + extra - Math.min(skipped.length, LEFT_OUT_LINES)} more`);
  }
  if (!left.length && !masked.length && !skipped.length) lines.push('Nothing was left out.');
  return Buffer.from(lines.join('\n') + '\n', 'utf8');
}

/* Writes the zip through put(buf) (a promise, the caller's backpressure). deps.aborted(), when given, is asked before each
   file: a client gone while files are only being skipped (no put to fail) still stops the run. Resolves { files, skipped, masked } after the
   last byte; rejects when collect fails, put fails, or the zip would pass the format's limits. */
async function writeExport(input, put, deps = {}) {
  const p = parts(deps);
  const c = await collect(input, deps);
  if (!c.ok) throw new Error(c.because);
  const now = deps.now ? deps.now() : new Date();
  const maxBytes = deps.maxBytes || MAX_BYTES;
  const maxEntries = deps.maxEntries || MAX_ENTRIES;
  const skipped = c.skipped.slice();
  const masked = [];
  const central = [];
  let offset = 0, count = 0;
  const add = async (entry, data) => {
    const h = zipwrite.localHeader(entry);
    if (count + 1 > maxEntries || offset + h.length + data.length > maxBytes) throw new Error('the export grew past what one download can hold');
    await put(h);
    if (data.length) await put(data);
    central.push(zipwrite.centralRecord(entry, offset));
    offset += h.length + data.length;
    count += 1;
  };
  for (const f of c.files) {
    if (deps.aborted && deps.aborted()) throw new Error('the download was stopped');
    const name = `${TOP}/${f.path}`;
    let got;
    try { got = p.snap.readListed(p.fs, f.rootReal, f, p.snap.MAX_FILE); } catch { got = { why: 'a file that could not be read' }; }
    if (!got || !got.buf) { skipped.push({ path: f.path, why: (got && got.why) || 'a file that could not be read' }); continue; }
    const d = p.scan.scanFile(f.path, got.buf);
    if (!d || d.action !== 'store' || !Buffer.isBuffer(d.data)) { skipped.push({ path: f.path, why: (d && d.why) || 'it could not be checked' }); continue; }
    const entry = { name, isDir: false, size: d.data.length, crc: zlib.crc32(d.data), mtime: now };
    try { zipwrite.localHeader(entry); } catch { skipped.push({ path: f.path, why: 'its name cannot be written into a zip' }); continue; }
    if (d.redacted && d.redacted.length) masked.push(f.path);
    await add(entry, d.data);
  }
  const files = count;
  const text = leftOutText(c.left, skipped, masked, c.skippedExtra, localDate(now));
  await add({ name: `${TOP}/${LEFT_OUT_NAME}`, isDir: false, size: text.length, crc: zlib.crc32(text), mtime: now }, text);
  const cd = Buffer.concat(central);
  await put(cd);
  await put(zipwrite.endRecord(count, cd.length, offset));
  return { files, skipped: skipped.length, masked: masked.length };
}

module.exports = { localDate, summary, writeExport, collect, TOP, LEFT_OUT_NAME, MAX_BYTES, MAX_ENTRIES };
