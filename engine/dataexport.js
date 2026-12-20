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
 *                             compressed and unscannable files skipped. FAIL CLOSED, as in a backup, except for
 *                             compressed files on a Files page (kosmos#10157, onAFilesPage below).
 *   engine/zipwrite.js        the zip records (stored entries, UTF-8 names, no ZIP64)
 *
 * So the export holds what a backup would hold, plus those compressed files, in a form that opens on any computer. What was left out, and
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
const path = require('path');
const zlib = require('zlib');
const zipwrite = require('./zipwrite');

/* Files at least this large are scanned on a worker thread: a whole-file scan of 60 MB held the board's one thread
   about 3 s (measured, review 3), and the person is watching that board while the download runs. Smaller ones are
   scanned here, where a worker's copy would cost more than the scan. */
const OFF_THREAD_BYTES = 1024 * 1024;
// Office files and PDFs (kosmos#10780) are read inside, so they go to the scan worker off the board's thread.
// A PDF is read by its bytes, whatever it is called (the scanner chooses the PDF reader by them too). A header past the
// first 1,024 bytes is not one here: the scanner's second look for keys there (kosmos#11583) runs where the file does.
const isPdfBytes = (b) => require('./backuppdf').pdfHeaderAt(b) >= 0;   // kosmos#10795: the one header test
const OFFICE_NAME = new RegExp(`\\.(${[...require('./backupoffice').OFFICE_EXTS, 'pdf'].join('|')})$`, 'i');
// The worker's own heap is bounded (a whole-file scan of MAX_FILE needs a few hundred MB; see backupsnapshot MAX_FILE).
const WORKER_LIMITS = { maxOldGenerationSizeMb: 1024 };

/* An error whose message is a sentence for the person (the route forwards only these; any other is replaced). */
function said(message) { const e = new Error(message); e.said = true; return e; }

/* One worker for one export, started at the first large file. A worker that cannot START (none can be made, or it fails
   before it says ready) answers here instead: the same answer, slower. A worker that dies or misanswers mid-file fails
   CLOSED for the files it held ("it could not be checked", as the scan itself does), and the next large file gets a new
   worker, up to MAX_RESTARTS; past that, large files are left out rather than scanned on the board's thread. close()
   ends it. Its scanner is always the real backupscan (the worker loads its own copy); a test that injects
   deps.backupscan gets that one only below offThreadBytes, or gives scanWorkerFile. */
const MAX_RESTARTS = 2;
// One file's answer is waited for this long; past it the worker is ended and the file left out (a scan that never ends
// would otherwise hold the download, and its one-at-a-time place, until the board restarts).
const SCAN_WAIT_MS = 60 * 1000;
function offThreadScanner(scan, workerFile, waitMs = SCAN_WAIT_MS) {
  let w = null, online = false, cannotStart = false, restarts = 0, next = 0;
  const waiting = new Map();
  const here = (rel, buf) => scan.scanFile(rel, buf);
  const UNCHECKED = { action: 'skip', why: 'it could not be checked' };
  // Every handler names its own worker: an old worker's late exit must never touch the next one.
  const fail = (me) => {
    if (me !== w) return;
    const wasOnline = online;
    const left = [...waiting.values()];
    waiting.clear();
    w = null; online = false;
    me.terminate().catch(() => {});
    if (!wasOnline) cannotStart = true;
    else restarts += 1;
    for (const r of left) { clearTimeout(r.timer); (wasOnline ? r.skip : r.here)(); }
  };
  const start = () => {
    let me;
    try { me = new (require('node:worker_threads').Worker)(workerFile || require('node:path').join(__dirname, 'dataexport-scan-worker.js'), { resourceLimits: WORKER_LIMITS }); } catch { cannotStart = true; return; }
    w = me;
    me.on('message', (m) => {
      if (me !== w) return;
      if (m && m.ready === true) {   // its scanner loaded (dataexport-scan-worker.js)
        online = true;
        /* Files are sent only now (#10268): the Worker's error event is not ordered with the messages on its port, so
           a worker that threw on a file sent before ready could read as one that never started. */
        for (const [id, r] of waiting) {
          try { me.postMessage({ id, rel: r.rel, buf: r.buf }); } catch { waiting.delete(id); clearTimeout(r.timer); r.skip(); }
        }
        return;
      }
      const r = waiting.get(m && m.id);
      if (!r) return;
      waiting.delete(m.id);
      clearTimeout(r.timer);
      if (!m.ok) { r.skip(); return; }
      const data = m.data ? Buffer.from(m.data.buffer, m.data.byteOffset, m.data.byteLength) : m.data;
      r.resolve({ action: m.action, why: m.why, data, redacted: m.redacted });
    });
    me.on('messageerror', () => fail(me));
    me.on('error', () => fail(me));
    me.on('exit', () => { if (me === w && waiting.size) fail(me); if (me === w) { w = null; online = false; } });
  };
  return {
    scan(rel, buf) {
      if (cannotStart) return Promise.resolve(here(rel, buf));
      if (restarts > MAX_RESTARTS) return Promise.resolve({ action: 'skip', why: 'it could not be checked off the board\u2019s thread' });
      if (!w) start();
      if (!w) return Promise.resolve(here(rel, buf));
      const me = w;
      return new Promise((resolve) => {
        const id = ++next;
        const r = { rel, buf, resolve, here: () => resolve(here(rel, buf)), skip: () => resolve(UNCHECKED) };
        /* No answer in time: a worker that said it was ready is one that died mid-file (fails closed, counts as a
           restart); one that never said so never started, and the file is scanned here, as for a worker that cannot
           start (review 7: forcing it online cost the wait on every large file, then left the rest out). */
        r.timer = setTimeout(() => { if (waiting.has(id)) fail(me); }, waitMs);
        if (r.timer.unref) r.timer.unref();
        waiting.set(id, r);
        if (!online) return;   // sent when the worker says ready (#10268)
        try { me.postMessage({ id, rel, buf }); } catch { waiting.delete(id); clearTimeout(r.timer); resolve(UNCHECKED); }
      });
    },
    close() { if (w) { w.terminate().catch(() => {}); w = null; } },
  };
}

/* kosmos#10157: where the board's own Files pages already hand files out as they are, unscanned, the export may keep a
   compressed file too (a zip, an Office document, a PDF with compressed streams), byte for byte. Judged by the export
   path's SHAPE, not by asking the pages: `Files` one folder under an agent root (workers/<x> or agents/<id>), up to
   FILES_BROWSE_DEPTH folders down; or a project root's folder (projects/<x>, elsewhere/<id>), up to the projects
   module's LIST_MAX_DEPTH; with the names on the way passing the pages' own isScratchName and LIST_SKIP_DIRS, and no
   backslash or U+FFFD. The plan names where shape and page can differ. Anywhere else, and for any name the backup's
   credential rules refuse, a compressed file stays out as before. */
const FILES_BROWSE_DEPTH = 8;   // server.js AGENT_BROWSE_DEPTH (pinned by dataexport-10157.test.js)
// recorded: { projects, agents }, the recorded folders directly inside the projects and workers folders (recordedOf).
function onAFilesPage(rel, deps, recorded) {
  if (typeof rel !== 'string') return false;
  const segs = rel.split('/');
  let base, depth;
  // workers/<agent>/Files/..., agents/<id>/Files/...: the agent root `agents/<id>` is the agent's own folder.
  // workers/<x> counts only where Kosmos records an agent there; agents/<id> roots are built from recorded agents.
  if (segs[0] === 'workers' && segs.length >= 4 && segs[2] === 'Files' && recorded && recorded.agents instanceof Set && recorded.agents.has(segs[1])) { base = 3; depth = FILES_BROWSE_DEPTH; }
  else if (segs[0] === 'agents' && segs.length >= 4 && segs[2] === 'Files') { base = 3; depth = FILES_BROWSE_DEPTH; }
  // projects/<project>/..., elsewhere/<project>/...: the project's folder, as its page lists it.
  // A folder in the projects folder counts only when Kosmos records a project there; elsewhere/<id> roots are built
  // from recorded projects already (backuptick.rootsFor).
  else if (segs[0] === 'projects' && segs.length >= 3 && recorded && recorded.projects instanceof Set && recorded.projects.has(segs[1])) { base = 2; depth = null; }
  else if (segs[0] === 'elsewhere' && segs.length >= 3) { base = 2; depth = null; }
  else return false;
  let pr;
  try { pr = (deps && deps.projects) || require('./projects'); } catch { return false; }
  if (depth === null) depth = pr.LIST_MAX_DEPTH;
  if (!Number.isInteger(depth) || !pr.LIST_SKIP_DIRS || typeof pr.isScratchName !== 'function') return false;
  const below = segs.slice(base);            // the folders under the page's top, then the file's name
  if (below.length - 1 > depth) return false;
  for (let i = 0; i < below.length; i++) {
    const n = below[i];
    if (!n || pr.isScratchName(n) || n.includes('\\') || n.includes('\uFFFD')) return false;
    if (i < below.length - 1 && pr.LIST_SKIP_DIRS.has(n)) return false;
  }
  return !pr.isScratchName(segs[1]);   // the agent's or the project's own folder
}
/* backupscan.compressed's answer on the bytes (their first bytes, or a PDF's /FlateDecode), AND every credential name
   rule but the compressed-name one. Keyed on the bytes, not the name; see dataexport-10157.test.js for what that keeps. */
function keepAsIs(scan, rel, buf) {
  if (typeof scan.compressed !== 'function') return false;
  try { return scan.pathDecision(rel, { compressedOk: true }).include === true && scan.compressed(buf) === true; } catch { return false; }
}

const TOP = 'Kosmos';
const LEFT_OUT_NAME = 'LEFT-OUT.txt';
const LEFT_OUT_LINES = 5000;   // the file names that many, then counts the rest
// kosmos#10157 review 3: the list in the zip is the lasting record, and the zip takes minutes anyway, so its repositories
// check gets more time than the page's (repohistory.BUDGET_MS).
const ZIP_REPO_BUDGET_MS = 20 * 1000;
// A margin under the format's own limits, for the headers, LEFT-OUT.txt and the central directory.
const MAX_BYTES = 3.5 * 2 ** 30;
const MAX_ENTRIES = zipwrite.LIMIT_ENTRIES - 2;
/* While writing: the format's own limit, less room for the central directory (65,533 records of at most a few hundred
   bytes each). Between this and MAX_BYTES sit LEFT-OUT.txt and anything masking adds, so a Kosmos the look passed is
   never cut part way (review 8). */
const HARD_BYTES = zipwrite.LIMIT_32 - 128 * 2 ** 20;

function parts(deps) {
  return {
    tick: (deps && deps.backuptick) || require('./backuptick'),
    snap: (deps && deps.backupsnapshot) || require('./backupsnapshot'),
    scan: (deps && deps.backupscan) || require('./backupscan'),
    fs: (deps && deps.fs) || fs,
  };
}

/* The names, directly inside `dir`, of the folders `list` records (by real path): the projects folder's recorded
   projects, or the workers folder's recorded agents. */
function recordedIn(dir, list, key) {
  const out = new Set();
  const real = (x) => { try { return fs.realpathSync.native(x); } catch { return null; } };
  const d = typeof dir === 'string' ? real(dir) : null;
  if (!d) return out;
  for (const r of list || []) {
    const f = r && typeof r[key] === 'string' ? real(r[key]) : null;
    if (f && path.dirname(f) === d) out.add(path.basename(f));
  }
  return out;
}
function recordedOf(input) {
  return { projects: recordedIn(input && input.projectsDir, input && input.projects, 'folder'),
    agents: recordedIn(input && input.workersDir, input && input.agents, 'dir') };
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
  // The backup's own check of its roots first (takeSnapshot does the same): names, repeats, nesting, the optional cap.
  let checked;
  try { checked = p.snap.rootsOf({ roots }); } catch { checked = 'the folders could not be checked'; }
  if (typeof checked === 'string') return { ok: false, because: `nothing could be exported: ${checked}` };
  let listed;
  // kosmos#10157: the lister waives the compressed-NAME rule on a Files page; writeExport keeps only compressed BYTES.
  const recorded = recordedOf(input);
  try { listed = await p.snap.listRoots(checked, p.fs, null, { compressedOk: (stored) => onAFilesPage(stored, deps, recorded) }); } catch { listed = 'could not be listed'; }
  if (typeof listed === 'string') return { ok: false, because: `nothing could be exported: ${listed}` };
  if (listed.over) return { ok: false, because: 'there are more files than one export can list' };
  const skipped = listed.skipped.map((s) => ({ path: s.path, why: s.why }));
  // Each file's root: a root's name can have several parts (agents/<id>, elsewhere/<slug>, a transcript root), so the
  // first segment of the path is not it.
  // By the longest root name the stored path starts with, never the real path: transcript roots that keep only named
  // files may share one folder (every agent's Codex sessions), and each file's stored path carries its own root's name.
  const names = roots.map((r) => r.name).filter((n) => typeof n === 'string' && n).sort((a, b) => b.length - a.length);
  let files = listed.files.map((f) => Object.assign({}, f, { root: names.find((n) => f.path.startsWith(n + '/')) || f.path.split('/')[0] }));
  // kosmos#10157 review 5: files listed only because the waiver set aside the compressed-NAME rule are left out and
  // named when they are what makes the export too large.
  const onlyByWaiver = (f) => f.compressedOk === true && p.scan.pathDecision(f.path).include !== true;
  const maxEntries = ((deps && deps.maxEntries) || MAX_ENTRIES) - 1;
  const maxBytes = (deps && deps.maxBytes) || MAX_BYTES;
  if (files.some(onlyByWaiver) && tooLargeFor(files, maxEntries, maxBytes, p.snap.MAX_FILE)) {
    const without = files.filter((f) => !onlyByWaiver(f));
    if (!tooLargeFor(without, maxEntries, maxBytes, p.snap.MAX_FILE)) {
      for (const f of files) if (onlyByWaiver(f)) skipped.push({ path: f.path, why: 'named as a compressed file; left out so the download fits' });
      files = without;
    }
  }
  return { ok: true, files, left, skipped, skippedExtra: listed.skippedExtra || 0, recorded, roots };
}

/* Why these listed files cannot be one zip, or null. Each file counts its data and its two headers (local and central,
   30 and 46 bytes plus its name each), so what is judged here is what the zip spends (review 8). LEFT-OUT.txt and what
   masking adds are not known yet; they are what the gap between maxBytes and the format's own limit (HARD_BYTES, the
   bound while writing) is for. */
function tooLargeFor(files, maxEntries, maxBytes, maxFile) {
  // A file over MAX_FILE is never read and never in the zip (it is named in LEFT-OUT.txt), so it counts toward neither.
  files = files.filter((f) => !(f.size > maxFile));
  if (files.length > maxEntries) return `more than ${maxEntries} files, more than one download can hold`;
  const bytes = files.reduce((n, f) => n + f.size + 76 + 2 * Buffer.byteLength(`${TOP}/${f.path}`), 0);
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
    if (f.size > parts(deps).snap.MAX_FILE) continue;   // never in the zip: counted in tooBigFiles instead
    r.files += 1; r.bytes += f.size; bytes += f.size;
    per.set(name, r);
  }
  const roots = [...per.values()];
  const maxFile = parts(deps).snap.MAX_FILE;
  // Files a backup would not take for their size alone (text over MAX_TEXT is known only once read, so it is not here).
  const tooBigFiles = c.files.filter((f) => f.size > maxFile).length;
  const files = c.files.length - tooBigFiles;
  const tooLarge = tooLargeFor(c.files, ((deps && deps.maxEntries) || MAX_ENTRIES) - 1, (deps && deps.maxBytes) || MAX_BYTES, maxFile);
  // Known only while the zip is made, so not counted here: what the scan leaves out (compressed content such as a zip,
  // a gzip or a PDF with compressed streams, text over MAX_TEXT, anything still shaped like a credential). LEFT-OUT.txt names them.
  const notCounted = 'Compressed files (zip archives, many PDFs) outside Files and project folders, text files over ' + Math.round(parts(deps).snap.MAX_TEXT / 2 ** 20) + ' MB, and anything that still looks like a password or key are left out while the download is made; the list inside it names each one.';
  // kosmos#10157 item 2: checkouts whose history is only here (.git is never in the zip), so the page can say push first.
  const base = { ok: true, notCounted, roots, files, bytes, left: c.left, skipped: c.skipped.length + c.skippedExtra, tooBigFiles, tooLarge, repos: null };
  if (deps && deps.repos === false) return base;
  // The walk's answer, before the repositories check: a click's look needs only this (cl-3), so it does not wait for git.
  if (deps && deps.onWalked) deps.onWalked(base);
  // The page shows the folder and its kind only; branch names (which LEFT-OUT.txt masks) are not sent to it (cl-7).
  const h = await historyOf(c, deps);
  const repos = Object.assign({}, h, { noneChecked: require('./repohistory').noneChecked(h),
    repos: (h.repos || []).map(({ branches, ...r }) => (branches ? Object.assign(r, { branchCount: branches.length }) : r)) });
  return Object.assign({}, base, { repos });
}

/* The date as this computer's clock reads it (the file name and LEFT-OUT.txt), not UTC's. */
function localDate(d) {
  const two = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

/* kosmos#10157 item 2: never fails the export; a check that throws is said as such, never as "none". */
async function historyOf(c, deps) {
  try { return await require('./repohistory').notOnARemote(c.skipped, c.skippedExtra, c.roots, (deps && deps.repohistory) || {}); }
  catch { return { repos: [], incomplete: true, why: ['the check itself failed'] }; }
}

function leftOutText(left, skipped, masked, extra, when, asIs = [], repoLines = []) {
  const lines = [
    `What this download from Kosmos (${when}) did not include, and why.`,
    'Files shaped like keys, tokens or sign-in stores are left out, and a credential found inside a text file is',
    'replaced in place, so the rest of the file is kept.',
    '',
  ];
  // kosmos#10157 item 2 review 1: the one thing to DO goes first, not under a list of skipped files thousands of lines long.
  if (repoLines.length) lines.push(...repoLines);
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
  if (asIs.length) {
    lines.push('Compressed files kept as they are, from Files and project folders (not checked for credentials, as the');
    lines.push('Files pages hand them out):');
    for (const a of asIs.slice(0, LEFT_OUT_LINES)) lines.push(`  ${a}`);
    if (asIs.length > LEFT_OUT_LINES) lines.push(`  and ${asIs.length - LEFT_OUT_LINES} more`);
    lines.push('');
  }
  if (skipped.length) {
    lines.push('Files left out:');
    for (const s of skipped.slice(0, LEFT_OUT_LINES)) lines.push(`  ${s.path}: ${s.why}`);
    if (skipped.length + extra > LEFT_OUT_LINES) lines.push(`  and ${skipped.length + extra - Math.min(skipped.length, LEFT_OUT_LINES)} more`);
  }
  if (!left.length && !masked.length && !skipped.length && !repoLines.length) lines.push('Nothing was left out.');
  return Buffer.from(lines.join('\n') + '\n', 'utf8');
}

/* Writes the zip through put(buf) (a promise, the caller's backpressure). deps.aborted(), when given, is asked before each
   file: a client gone while files are only being skipped (no put to fail) still stops the run. Resolves { files, skipped, masked } after the
   last byte; rejects when collect fails, put fails, or the zip would pass the format's limits. */
async function writeExport(input, put, deps = {}) {
  // A run that fails (a put that throws, the zip over a limit) stops the repositories check it started too (cl-3), as
  // a client gone does: it reads aborted.
  let failed = false;
  const d = Object.assign({}, deps, { aborted: () => failed || !!(deps.aborted && deps.aborted()) });
  try { return await writeExportRun(input, put, d); } catch (e) { failed = true; throw e; }
}
async function writeExportRun(input, put, deps) {
  const p = parts(deps);
  const c = await collect(input, deps);
  if (!c.ok) throw said(c.because);
  const over = tooLargeFor(c.files, (deps.maxEntries || MAX_ENTRIES) - 1, deps.maxBytes || MAX_BYTES, p.snap.MAX_FILE);   // one entry kept for LEFT-OUT.txt
  if (over) throw said(over);   // before the first byte, so the route refuses instead of cutting a download
  /* Review 7: the route may send its head now. Before this the walk is all; after it, a run of skipped files writes
     nothing, and a head held back until the first stored file can outlast the tunnel's wait for one. */
  if (deps.started) deps.started();
  // kosmos#10157 review 7: the repositories check runs while the files stream (it reads only .git folders and runs git),
  // so the download does not sit finished-but-waiting for it at the end. historyOf never rejects.
  const history = historyOf(c, Object.assign({}, deps, { repohistory: Object.assign({ aborted: deps.aborted, budgetMs: ZIP_REPO_BUDGET_MS }, deps.repohistory) }));
  const now = deps.now ? deps.now() : new Date();
  const hardBytes = deps.hardBytes || HARD_BYTES;
  const maxEntries = deps.maxEntries || MAX_ENTRIES;
  const skipped = c.skipped.slice();
  const masked = [];
  const asIs = [];   // kosmos#10157
  const central = [];
  let offset = 0, count = 0;
  const add = async (entry, data) => {
    const h = zipwrite.localHeader(entry);
    if (count + 1 > maxEntries || offset + h.length + data.length > hardBytes) throw said('the export grew past what one download can hold');
    await put(h);
    if (data.length) await put(data);
    central.push(zipwrite.centralRecord(entry, offset));
    offset += h.length + data.length;
    count += 1;
  };
  const { MAX_FILE: maxFile, MAX_TEXT: maxText } = p.snap;
  const mb = (n) => Math.round(n / 1024 / 1024);
  const offAt = Number.isSafeInteger(deps.offThreadBytes) ? deps.offThreadBytes : OFF_THREAD_BYTES;
  const scanner = offThreadScanner(p.scan, deps.scanWorkerFile, deps.scanWaitMs);
  try {
  const pause = p.snap.yielder();   // as the backup's loop: a run of skipped files writes nothing, so nothing else waits
  for (const f of c.files) {
    await pause();
    if (deps.aborted && deps.aborted()) throw said('the download was stopped');
    const name = `${TOP}/${f.path}`;
    // The backup's own order and reasons (backupsnapshot takeSnapshot): over the cap is never read; a file that grew
    // since the walk is skipped; text over MAX_TEXT is never scanned (one scan holds it whole on the board's thread).
    if (f.size > maxFile) { skipped.push({ path: f.path, why: `larger than ${mb(maxFile)} MB, too large to scan` }); continue; }
    let got;
    try { got = p.snap.readListed(p.fs, f.rootReal, f, maxFile); } catch { got = { why: 'a file that could not be read' }; }
    if (!got || !got.buf) { skipped.push({ path: f.path, why: (got && got.why) || 'a file that could not be read' }); continue; }
    if (got.buf.length > f.size) { skipped.push({ path: f.path, why: 'it grew while the export was made' }); continue; }
    if (got.buf.length > maxText && p.snap.looksLikeText(got.buf)) { skipped.push({ path: f.path, why: `text larger than ${mb(maxText)} MB, too large to scan safely` }); continue; }
    // kosmos#10157: before the scan (a compressed file needs none, and would be refused by it).
    const kept = f.compressedOk === true && onAFilesPage(f.path, deps, c.recorded) && keepAsIs(p.scan, f.path, got.buf);
    const d = kept ? { action: 'store', data: got.buf, redacted: [] }
      // kosmos#10780: an office file of any size is opened and its parts scanned, so it never runs on the board's thread.
      : got.buf.length >= offAt || OFFICE_NAME.test(f.path) || isPdfBytes(got.buf) ? await scanner.scan(f.path, got.buf) : p.scan.scanFile(f.path, got.buf);
    if (!d || d.action !== 'store' || !Buffer.isBuffer(d.data)) { skipped.push({ path: f.path, why: (d && d.why) || 'it could not be checked' }); continue; }
    const entry = { name, isDir: false, size: d.data.length, crc: zlib.crc32(d.data), mtime: now };
    try { zipwrite.localHeader(entry); } catch { skipped.push({ path: f.path, why: 'its name cannot be written into a zip' }); continue; }
    // With the kinds found, so the person knows what to change (secretmask's kind names, never the values).
    if (d.redacted && d.redacted.length) masked.push(`${f.path} (${d.redacted.map((x) => x && x.kind).filter(Boolean).join(', ') || 'a credential'})`);
    await add(entry, d.data);
    if (kept) asIs.push(f.path);
  }
  } finally { scanner.close(); }
  const files = count;
  const text = leftOutText(c.left, skipped, masked, c.skippedExtra, localDate(now), asIs, require('./repohistory').leftOutLines(await history));
  await add({ name: `${TOP}/${LEFT_OUT_NAME}`, isDir: false, size: text.length, crc: zlib.crc32(text), mtime: now }, text);
  const cd = Buffer.concat(central);
  await put(cd);
  await put(zipwrite.endRecord(count, cd.length, offset));
  return { files, skipped: skipped.length, masked: masked.length, keptAsIs: asIs.length };
}

module.exports = { localDate, summary, writeExport, collect, onAFilesPage, isPdfBytes, TOP, LEFT_OUT_NAME, MAX_BYTES, MAX_ENTRIES, FILES_BROWSE_DEPTH };
