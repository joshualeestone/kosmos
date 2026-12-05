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

/* Files at least this large are scanned on a worker thread: a whole-file scan of 60 MB held the board's one thread
   about 3 s (measured, review 3), and the person is watching that board while the download runs. Smaller ones are
   scanned here, where a worker's copy would cost more than the scan. */
const OFF_THREAD_BYTES = 1024 * 1024;

/* One worker for one export, started at the first large file. Any failure of the worker (it cannot start, it errors or
   exits, an answer it could not send) answers that file, and every later one, on this thread: the same answer, slower.
   close() ends it. */
function offThreadScanner(scan, workerFile) {
  let w = null, broken = false, next = 0;
  const waiting = new Map();
  const here = (rel, buf) => scan.scanFile(rel, buf);
  const fail = () => {
    broken = true;
    const left = [...waiting.values()];
    waiting.clear();
    if (w) { w.terminate().catch(() => {}); w = null; }
    for (const r of left) r.here();
  };
  const start = () => {
    try { w = new (require('node:worker_threads').Worker)(workerFile || require('node:path').join(__dirname, 'dataexport-scan-worker.js')); } catch { broken = true; return; }
    w.on('message', (m) => {
      const r = waiting.get(m && m.id);
      if (!r) return;
      waiting.delete(m.id);
      if (!m.ok) { r.here(); return; }
      const data = m.data ? Buffer.from(m.data.buffer, m.data.byteOffset, m.data.byteLength) : m.data;
      r.resolve({ action: m.action, why: m.why, data, redacted: m.redacted });
    });
    w.on('messageerror', fail);
    w.on('error', fail);
    w.on('exit', () => { w = null; if (waiting.size) fail(); });
  };
  return {
    scan(rel, buf) {
      if (!broken && !w) start();
      if (broken || !w) return Promise.resolve(here(rel, buf));
      return new Promise((resolve) => {
        const id = ++next;
        waiting.set(id, { resolve, here: () => resolve(here(rel, buf)) });
        try { w.postMessage({ id, rel, buf }); } catch { waiting.delete(id); resolve(here(rel, buf)); }
      });
    },
    close() { if (w) { w.terminate().catch(() => {}); w = null; } },
  };
}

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
  // Each file's root: a root's name can have several parts (agents/<id>, elsewhere/<slug>, a transcript root), so the
  // first segment of the path is not it.
  // By the longest root name the stored path starts with, never the real path: transcript roots that keep only named
  // files may share one folder (every agent's Codex sessions), and each file's stored path carries its own root's name.
  const names = roots.map((r) => r.name).filter((n) => typeof n === 'string' && n).sort((a, b) => b.length - a.length);
  const files = listed.files.map((f) => Object.assign({}, f, { root: names.find((n) => f.path.startsWith(n + '/')) || f.path.split('/')[0] }));
  return { ok: true, files, left, skipped, skippedExtra: listed.skippedExtra || 0 };
}

/* Why these listed files cannot be one zip, or null. Listed sizes: what a masked file adds is caught while writing. */
function tooLargeFor(files, maxEntries, maxBytes) {
  if (files.length > maxEntries) return `more than ${maxEntries} files, more than one download can hold`;
  const bytes = files.reduce((n, f) => n + f.size, 0);
  if (bytes > maxBytes) return `more than ${Math.round((maxBytes / 2 ** 30) * 10) / 10} GB, more than one download can hold`;
  return null;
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
  // Files a backup would not take for their size alone (text over MAX_TEXT is known only once read, so it is not here).
  const tooBigFiles = c.files.filter((f) => f.size > maxFile).length;
  const tooLarge = tooLargeFor(c.files, MAX_ENTRIES - 1, MAX_BYTES);
  // Known only while the zip is made, so not counted here: what the scan leaves out (compressed content such as a zip,
  // a gzip or a PDF with compressed streams, text over MAX_TEXT, anything still shaped like a credential). LEFT-OUT.txt names them.
  const notCounted = 'Compressed files (zip archives, many PDFs), text files over 4 MB, and anything that still looks like a password or key are left out while the download is made; the list inside it names each one.';
  return { ok: true, notCounted, roots, files, bytes, left: c.left, skipped: c.skipped.length + c.skippedExtra, tooBigFiles, tooLarge };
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
  const over = tooLargeFor(c.files, (deps.maxEntries || MAX_ENTRIES) - 1, deps.maxBytes || MAX_BYTES);   // one entry kept for LEFT-OUT.txt
  if (over) throw new Error(over);   // before the first byte, so the route refuses instead of cutting a download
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
  const { MAX_FILE: maxFile, MAX_TEXT: maxText } = p.snap;
  const mb = (n) => Math.round(n / 1024 / 1024);
  const offAt = Number.isSafeInteger(deps.offThreadBytes) ? deps.offThreadBytes : OFF_THREAD_BYTES;
  const scanner = offThreadScanner(p.scan, deps.scanWorkerFile);
  try {
  const pause = p.snap.yielder();   // as the backup's loop: a run of skipped files writes nothing, so nothing else waits
  for (const f of c.files) {
    await pause();
    if (deps.aborted && deps.aborted()) throw new Error('the download was stopped');
    const name = `${TOP}/${f.path}`;
    // The backup's own order and reasons (backupsnapshot takeSnapshot): over the cap is never read; a file that grew
    // since the walk is skipped; text over MAX_TEXT is never scanned (one scan holds it whole on the board's thread).
    if (f.size > maxFile) { skipped.push({ path: f.path, why: `larger than ${mb(maxFile)} MB, too large to scan` }); continue; }
    let got;
    try { got = p.snap.readListed(p.fs, f.rootReal, f, maxFile); } catch { got = { why: 'a file that could not be read' }; }
    if (!got || !got.buf) { skipped.push({ path: f.path, why: (got && got.why) || 'a file that could not be read' }); continue; }
    if (got.buf.length > f.size) { skipped.push({ path: f.path, why: 'it grew while the export was made' }); continue; }
    if (got.buf.length > maxText && p.snap.looksLikeText(got.buf)) { skipped.push({ path: f.path, why: `text larger than ${mb(maxText)} MB, too large to scan safely` }); continue; }
    const d = got.buf.length >= offAt ? await scanner.scan(f.path, got.buf) : p.scan.scanFile(f.path, got.buf);
    if (!d || d.action !== 'store' || !Buffer.isBuffer(d.data)) { skipped.push({ path: f.path, why: (d && d.why) || 'it could not be checked' }); continue; }
    const entry = { name, isDir: false, size: d.data.length, crc: zlib.crc32(d.data), mtime: now };
    try { zipwrite.localHeader(entry); } catch { skipped.push({ path: f.path, why: 'its name cannot be written into a zip' }); continue; }
    if (d.redacted && d.redacted.length) masked.push(f.path);
    await add(entry, d.data);
  }
  } finally { scanner.close(); }
  const files = count;
  const text = leftOutText(c.left, skipped, masked, c.skippedExtra, localDate(now));
  await add({ name: `${TOP}/${LEFT_OUT_NAME}`, isDir: false, size: text.length, crc: zlib.crc32(text), mtime: now }, text);
  const cd = Buffer.concat(central);
  await put(cd);
  await put(zipwrite.endRecord(count, cd.length, offset));
  return { files, skipped: skipped.length, masked: masked.length };
}

module.exports = { localDate, summary, writeExport, collect, TOP, LEFT_OUT_NAME, MAX_BYTES, MAX_ENTRIES };
