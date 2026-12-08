'use strict';
/**
 * kosmos#10452: a smaller copy of a large image a person attached, kept beside the original as `.smaller.jpg`, so an
 * agent can look at a phone photo without first shrinking a file of several megabytes itself. The original is never
 * changed or replaced; engine/attachments.js wireNote names the smaller copy first and the original after it.
 *
 * Which images: an attachment of kind 'image' larger than SMALLER_OVER_BYTES on disk, or whose longest side (read from
 * its header, attachments.imageFacts) is over SMALLER_OVER_SIDE pixels. A smaller one gets no copy, and neither does:
 *   - one whose header says its longest side is already SMALLER_SIDE or less (sips -Z would ENLARGE it; review 1);
 *   - a GIF or a WebP, which can be animated: a JPEG copy would be one frame (review 1);
 *   - a copy that comes out no smaller on disk than the original (an image with no readable size, such as HEIC);
 *   - one whose header claims over MAX_PIXELS (review 2: a few KB that claim 30000x30000 would have sips allocate
 *     gigabytes; sips has a time limit here but no memory limit). An image whose size is not read here (HEIC, or a
 *     JPEG whose frame header sits past the first 256 KB) is asked its size first by `sips -g`, which reads only its
 *     header; one whose size cannot be learned that way gets no copy (review 3);
 *   - any image, off macOS with no test resizer (there is no sips), answered at once without touching the file.
 * Only an image that wants a copy joins the queue (review 2: a PDF must not wait behind a burst of photos).
 *
 * How: macOS's own `sips`, in a subprocess with a timeout, writing to a temporary dot name and renamed into place, so
 * nothing ever reads a half-written copy. The file is a person's bytes: it is never decoded here. Off macOS there is no
 * `sips`, so no copy is made and the agent is told about the original only, as before.
 *
 * Copies are made one at a time (a burst of uploads queues instead of starting a dozen subprocesses), and a copy that
 * could not be made says nothing: the original is still there and still named. The upload waits for its copy at most
 * WAIT_MS, queue included (review 1: a burst of photos must not hold the last upload for minutes); a copy that lands
 * later is still named in any message sent after it lands.
 */
const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');
const attachments = require('./attachments');

const SMALLER_NAME = '.smaller.jpg';   // a dot name: safeName strips leading dots, so no upload is ever stored under it
const SMALLER_OVER_BYTES = 2 * 1024 * 1024;
const SMALLER_OVER_SIDE = 2048;
const SMALLER_SIDE = 1600;             // the copy's longest side
const SIPS = '/usr/bin/sips';
const SIPS_TIMEOUT_MS = 20000;
let WAIT_MS = 15000;
/* Test seam: shortens the wait, so the slow-queue path is reached without waiting 15 s. */
function setWaitMs(ms) { WAIT_MS = ms; }
const ANIMATABLE = new Set(['image/gif', 'image/webp']);
const MAX_PIXELS = 100 * 1000 * 1000;

/* Test seam: a stand-in for sips, (file, out, side) => void or a promise, which writes `out` or throws. */
let resizer = null;
function setResizer(fn) { resizer = typeof fn === 'function' ? fn : null; }
/* Test seam: a stand-in for `sips -g`, (file) => { width, height } or null, or a promise of one. */
let prober = null;
function setProber(fn) { prober = typeof fn === 'function' ? fn : null; }

/** An image's pixel size from macOS (`sips -g pixelWidth -g pixelHeight`, header only), or null. */
function probe(file) {
  if (prober) return Promise.resolve().then(() => prober(file)).catch(() => null);
  if (process.platform !== 'darwin') return Promise.resolve(null);
  return new Promise((resolve) => {
    execFile(SIPS, ['-g', 'pixelWidth', '-g', 'pixelHeight', file], { timeout: 5000, maxBuffer: 64 * 1024 }, (err, out) => {
      const w = /pixelWidth:\s*(\d+)/.exec(String(out || ''));
      const h = /pixelHeight:\s*(\d+)/.exec(String(out || ''));
      resolve(!err && w && h && Number(w[1]) > 0 && Number(h[1]) > 0 ? { width: Number(w[1]), height: Number(h[1]) } : null);
    });
  });
}

function headFacts(file) {
  let fd = null;
  try {
    fd = fs.openSync(file, 'r');
    const buf = Buffer.allocUnsafe(256 * 1024);
    const n = fs.readSync(fd, buf, 0, buf.length, 0);
    return attachments.imageFacts(buf.subarray(0, n));
  } catch { return null; } finally { if (fd !== null) try { fs.closeSync(fd); } catch { /* closed */ } }
}

/** Whether this stored attachment gets a smaller copy. */
function wanted(rec) {
  if (!rec || rec.kind !== 'image' || typeof rec.file !== 'string' || typeof rec.dir !== 'string') return false;
  if (!resizer && process.platform !== 'darwin') return false;   // no sips: nothing could make the copy
  let st = null;
  try { st = fs.statSync(rec.file); } catch { return false; }
  if (!st.isFile()) return false;   // never open a FIFO or a device
  const f = headFacts(rec.file);
  if (f && ANIMATABLE.has(f.type)) return false;
  if (f && f.width * f.height > MAX_PIXELS) return false;
  if (f && Math.max(f.width, f.height) <= SMALLER_SIDE) return false;   // already no larger than the copy would be
  if (st.size > SMALLER_OVER_BYTES) return true;
  return !!f && Math.max(f.width, f.height) > SMALLER_OVER_SIDE;
}

/** The smaller copy's path when it is there, else null. */
function smallerOf(rec) {
  if (!rec || rec.kind !== 'image' || typeof rec.dir !== 'string') return null;
  const at = path.join(rec.dir, SMALLER_NAME);
  try { return fs.statSync(at).isFile() ? at : null; } catch { return null; }
}

function runSips(file, out) {
  return new Promise((resolve) => {
    if (resizer) {
      Promise.resolve().then(() => resizer(file, out, SMALLER_SIDE)).catch(() => { /* none made */ }).then(() => resolve());
      return;
    }
    if (process.platform !== 'darwin') { resolve(); return; }
    execFile(SIPS, ['-Z', String(SMALLER_SIDE), '-s', 'format', 'jpeg', '-s', 'formatOptions', '80', file, '--out', out],
      { timeout: SIPS_TIMEOUT_MS }, () => resolve());
  });
}

let queue = Promise.resolve();
/** Resolves when every copy queued so far is done (tests). */
function settled() { return queue; }
/** Make the smaller copy when the image wants one. Resolves to its path, or null. Never rejects. */
function make(rec) {
  if (!wanted(rec)) return Promise.resolve(null);   // checked again in the queue: the file can change while it waits
  const job = queue.then(async () => {
    if (!wanted(rec)) return null;
    const out = path.join(rec.dir, SMALLER_NAME);
    /* A temporary copy a crash left in this folder (sweepOrphans keeps folders that have a record; review 1). */
    try { for (const n of fs.readdirSync(rec.dir)) if (/^\.smaller-\d+-\d+\.jpg$/.test(n)) fs.rmSync(path.join(rec.dir, n), { force: true }); } catch { /* best effort */ }
    if (!headFacts(rec.file)) {
      const size = await probe(rec.file);
      if (!size || size.width * size.height > MAX_PIXELS || Math.max(size.width, size.height) <= SMALLER_SIDE) return null;
    }
    const tmp = path.join(rec.dir, '.smaller-' + process.pid + '-' + Date.now() + '.jpg');
    try {
      await runSips(rec.file, tmp);
      /* Only a JPEG with a size, smaller on disk than the original, counts as made (a resizer that wrote something
         else, or nothing, or a copy no smaller, makes none). */
      const f = headFacts(tmp);
      if (!f || f.type !== 'image/jpeg') return null;
      if (fs.statSync(tmp).size >= fs.statSync(rec.file).size) return null;
      /* The upload was taken back while sips ran (the person left; server.js discardStored): write nothing into it. */
      if (!fs.existsSync(path.join(rec.dir, 'record.json'))) return null;
      fs.renameSync(tmp, out);
      return out;
    } catch { return null; } finally {
      try { fs.rmSync(tmp, { force: true }); } catch { /* best effort */ }
    }
  });
  queue = job.catch(() => null);
  let timer = null;
  const late = new Promise((resolve) => { timer = setTimeout(() => resolve(null), WAIT_MS); if (timer.unref) timer.unref(); });
  return Promise.race([job.catch(() => null), late]).finally(() => clearTimeout(timer));
}

module.exports = { SMALLER_NAME, SMALLER_OVER_BYTES, SMALLER_OVER_SIDE, SMALLER_SIDE, MAX_PIXELS, wanted, smallerOf, make, settled, setResizer, setProber, setWaitMs };
