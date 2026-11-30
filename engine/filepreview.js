'use strict';
/**
 * #4997 (the half of Josh's #4930 its PR does not build): the full-page preview for a file in one of the three Files
 * lists (an agent's Files folder; a project's folder). A listed file is named by the name the list gave it and
 * resolved by projects.resolveListedFile in its `listed` mode: openFile's three gates (the name's shape, the folder
 * readable, the RESOLVED target inside the RESOLVED folder and a regular file) PLUS the list's own rules, which openFile
 * does not apply (no link anywhere on the path, no hidden or skipped folder, within the list's depth, and the native
 * realpath equal to the walked path, which refuses any other case or normalisation of a name). Nothing here takes a
 * path from the request. The list's count caps (its 2000-entry scan budget and how many rows it shows) are NOT
 * applied: a file past them is inside the folder, by the list's own rules, just not drawn (decided; see the plan).
 *
 * Read-only. The preview is an image's own bytes (its type from the extension, never sniffed or taken from the
 * file) or a PDF's first page drawn by attachments' renderer (macOS qlmanage, in a subprocess with a timeout).
 * That PNG is cached under the board's own data folder, one folder per resolved file (keyed by its path) holding one
 * page named by the file's stamp (device, inode, size and both times, so a changed file is drawn afresh), at most
 * CACHE_KEEP folders, and never written into the person's folder.
 */
const sheetpreview = require('./sheetpreview');   // kosmos#8122
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const store = require('./store');
const projects = require('./projects');
const attachments = require('./attachments');
const pdfpages = require('./pdfpages');   // kosmos#8637

/* Review 13: read at each use, never frozen at load (store.js #1443): a module that fixes path.join(store.ROOT, ...)
   once would keep writing private copies of a person's PDFs into whichever data root was set when it first loaded. */
function cacheDir() { return path.join(store.ROOT, 'filepreview'); }
const CACHE_KEEP = 200;   // first pages kept; the oldest go when a new one is drawn (review 1: never forever)

/* Undefined on win32 (#1732 fs-const-platform-flag): captured here and ORed in undefined-safe. The fstat identity
   check in readChecked (projects.sameOpenedFile against the walked file, and a regular file) refuses a swapped link or FIFO
   on every platform; the kernel flags are a second guard where they exist. The seam lets a macOS test take the
   kernel flag away and see the identity check refuse on its own (as instructions.js does). */
const KERNEL_NOFOLLOW = fs.constants.O_NOFOLLOW;
let NOFOLLOW = KERNEL_NOFOLLOW;
const NONBLOCK = fs.constants.O_NONBLOCK;
function _setNofollowForTest(v) { NOFOLLOW = arguments.length ? v : KERNEL_NOFOLLOW; }

/* #6734: its own limit, not the attachment cap. This preview reads the whole file (a PDF more than once: kosmos#8637's count and later pages each copy it), so when the cap
   rose to 100 MB it stayed at the 25 MB it was built under. */
const MAX_PREVIEW_BYTES = 25 * 1024 * 1024;
function tooBig(st) { return st.size > MAX_PREVIEW_BYTES; }
/* Only a file the list would show: listFiles' rules, walked (resolveListedFile's `listed` mode). An agent's Files
   list is flat (maxDepth 0); a project's walks its subfolders. */
function resolve(folder, name, where, opts) {
  return projects.resolveListedFile(folder, name, where, { listed: true, maxDepth: opts && Number.isInteger(opts.maxDepth) ? opts.maxDepth : undefined, act: opts && opts.act });
}
/* Review 1: the bytes come from ONE handle, checked to be the file the gates resolved (sameOpenedFile, no
   bigger than the cap). With resolveListedFile's own check that the resolved file IS the walked one (review 3), a
   file or parent swapped for a link, or a file grown past the cap, after the walk is refused, not followed or read
   whole. */
function readChecked(got) {
  let fd = null;
  try {
    // O_NONBLOCK (review 2): a FIFO swapped in after the walk must not block the board; isFile() below refuses it.
    fd = fs.openSync(got.target, fs.constants.O_RDONLY | (NOFOLLOW || 0) | (NONBLOCK || 0));
    const st = projects.exactOpenedStat(fs.fstatSync(fd), fd);   // #7229: the exact id on Windows
    // #5165's sameOpenedFile: the same inode (and device), or, where a drive reports inode 0, the same size and times.
    if (!st.isFile() || !projects.sameOpenedFile(got.st, st)) return { ok: false, because: 'that file changed while it was being read' };
    if (tooBig(st)) return { ok: false, because: 'that file is too big to show here' };
    const bytes = Buffer.alloc(st.size);
    let off = 0;
    while (off < st.size) { const n = fs.readSync(fd, bytes, off, st.size - off, off); if (n <= 0) break; off += n; }
    if (off !== st.size) return { ok: false, because: 'that file changed while it was being read' };   // shrank: never a cut-off picture
    return { ok: true, bytes };
  } catch { return { ok: false, because: 'that file could not be read' }; }
  finally { if (fd !== null) { try { fs.closeSync(fd); } catch { /* closed */ } } }
}
/* #6724: the START of a text file, for the preview: at most `max` bytes, through the same single checked handle as
   readChecked (O_NOFOLLOW, O_NONBLOCK, the walked file and a regular one), so a big log never loads whole. */
const TEXT_PREVIEW_BYTES = 256 * 1024;
function readHead(got, max) {
  let fd = null;
  try {
    fd = fs.openSync(got.target, fs.constants.O_RDONLY | (NOFOLLOW || 0) | (NONBLOCK || 0));
    const st = projects.exactOpenedStat(fs.fstatSync(fd), fd);   // #7229: the exact id on Windows
    if (!st.isFile() || !projects.sameOpenedFile(got.st, st)) return { ok: false, because: 'that file changed while it was being read' };
    const want = Math.min(st.size, max);
    const bytes = Buffer.alloc(want);
    let off = 0;
    while (off < want) { const n = fs.readSync(fd, bytes, off, want - off, off); if (n <= 0) break; off += n; }
    let end = off;
    /* Iteration 4: a cut can fall inside a UTF-8 character; its partial bytes are dropped, so the start shown ends on a
       whole character rather than a replacement mark. */
    if (st.size > off) {
      let i = end - 1;
      while (i >= 0 && i > end - 4 && (bytes[i] & 0xc0) === 0x80) i -= 1;
      if (i >= 0) {
        const lead = bytes[i];
        const len = lead >= 0xf0 ? 4 : lead >= 0xe0 ? 3 : lead >= 0xc0 ? 2 : 1;
        if (i + len > end) end = i;
      }
    }
    return { ok: true, bytes: bytes.subarray(0, end), cut: st.size > off };
  } catch { return { ok: false, because: 'that file could not be read' }; }
  finally { if (fd !== null) { try { fs.closeSync(fd); } catch { /* closed */ } } }
}
/* kosmos#8637 (review 9): later pages across the WHOLE cache, so CACHE_KEEP folders times KEEP_PAGES pages cannot
   grow it forty-fold. The oldest drawn go first; a first page or a count is never removed here. */
const LATER_PAGES_KEEP = 400;
const ZOOM_PAGES_KEEP = 40;   // kosmos#9470: the zoom's larger pictures, counted apart so they never push out a plain page
function pruneLaterPages(pattern = /^[0-9a-f]{32}-p\d+\.png$/, keep = LATER_PAGES_KEEP) {
  const CACHE = cacheDir();
  let dirs = [];
  try { dirs = fs.readdirSync(CACHE, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => path.join(CACHE, e.name)); } catch { return; }
  const pages = [];
  for (const d of dirs) {
    let names = [];
    try { names = fs.readdirSync(d); } catch { continue; }
    for (const n of names) {
      if (!pattern.test(n)) continue;
      let t = 0;
      try { t = fs.statSync(path.join(d, n)).mtimeMs; } catch { continue; }
      pages.push({ f: path.join(d, n), t });
    }
  }
  if (pages.length <= keep) return;
  pages.sort((a, b) => a.t - b.t);
  for (const { f } of pages.slice(0, pages.length - keep)) { try { fs.rmSync(f, { force: true }); } catch { /* next time */ } }
}
function prune() {
  let ents;
  const CACHE = cacheDir();
  try { ents = fs.readdirSync(CACHE, { withFileTypes: true }).filter((e) => e.isDirectory()); } catch { return; }
  if (ents.length <= CACHE_KEEP) return;
  const aged = ents.map((e) => { const d = path.join(CACHE, e.name); let t = 0; try { t = fs.statSync(d).mtimeMs; } catch { t = 0; } return { d, t }; })
    .sort((a, b) => a.t - b.t);
  for (const { d } of aged.slice(0, aged.length - CACHE_KEEP)) { try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* next time */ } }
}

/** kosmos#8122: the read-only grid of a spreadsheet the list shows (an .xlsx, .csv or .tsv), through the list's own rules
 * (resolve) and the same one checked handle as the preview (readChecked). The size is checked before a byte is read.
 * `{ ok: true, sheets, moreSheets, noValues, empty }` or `{ ok: false, because, tooLarge? }` (engine/sheetpreview.js). */
async function sheet(folder, name, where, opts) {
  const got = resolve(folder, name, where, opts);
  if (!got.ok) return { ...got, notFound: true };
  const kind = sheetpreview.kindOf(got.target);
  if (!kind) return { ok: false, because: 'There is no spreadsheet preview for this kind of file.' };
  if (got.st.size > sheetpreview.capFor(kind)) return { ok: false, because: sheetpreview.TOO_LARGE, tooLarge: true };
  const read = readChecked(got);
  if (!read.ok) return read;
  return sheetpreview.fromBytes(read.bytes, got.target);
}

/** The picture the preview shows: { ok, type, bytes } or { ok: false, because }. */
async function preview(folder, name, where, opts) {
  const got = resolve(folder, name, where, opts);
  if (!got.ok) return got;
  const kind = attachments.kindOf('', got.target);
  if (kind === 'image') {
    const type = attachments.imageTypeOf(got.target);
    if (!type) return { ok: false, because: 'that is not an image this board will draw' };
    const read = readChecked(got);
    return read.ok ? { ok: true, type, bytes: read.bytes } : read;
  }
  if (kind === 'text') {
    /* #6724: a text file's first TEXT_PREVIEW_BYTES, always as text/plain (an .html file too: the route's nosniff and
       sandbox CSP keep it words, never a page). A NUL byte in that start means it is not text after all. */
    const read = readHead(got, TEXT_PREVIEW_BYTES);
    if (!read.ok) return read;
    if (read.bytes.includes(0)) return { ok: false, because: 'that file is not text, so there is no preview of it' };
    return { ok: true, type: 'text/plain; charset=utf-8', bytes: read.bytes, cut: read.cut };
  }
  if (kind !== 'pdf') return { ok: false, because: 'no preview for this kind of file' };
  // The first page is drawn by macOS (qlmanage) only: no private copy is written where nothing can draw it (review 5).
  if (process.platform !== 'darwin' && !attachments.hasRenderer()) return { ok: false, because: 'this computer cannot draw a PDF\'s first page' };
  if (tooBig(got.st)) return { ok: false, because: 'that file is too big to show here' };
  const key = crypto.createHash('sha256').update(got.target).digest('hex').slice(0, 32);
  const dir = path.join(cacheDir(), key);
  /* Review 1: the stamp names THIS file (device, inode, size, both times). Review 3: the page is stored UNDER its stamp
     (one file, named by a hash of it), so a picture and the stamp it belongs to can never be paired wrongly by two
     previews racing; each render works in its own folder and is renamed into place whole. */
  const stamp = [got.st.dev, got.st.ino, got.st.size, got.st.mtimeMs, got.st.ctimeMs].concat(got.st.inoExact === undefined ? [] : [String(got.st.inoExact)]).join('|');   // hashed only (#1732: not ':'); #7229: the exact id on Windows
  const hash = crypto.createHash('sha256').update(stamp).digest('hex').slice(0, 32);
  const out = path.join(dir, hash + '.png');
  /* kosmos#8637: a page past the first (drawn by PDFKit, engine/pdfpages.js, kept as <hash>-p<N>.png beside the first)
     and, when asked (the viewer's HEAD), the page count (<hash>.pages). Page 1 is drawn as before. */
  const page = opts && opts.page !== undefined ? opts.page : 1;
  if (!Number.isInteger(page) || page < 1) return { ok: false, because: 'there is no such page' };
  const zoom = !!(opts && opts.zoom === true);   // kosmos#9470: the page at the zoom's size, page 1 too
  if (page > 1 || zoom) return laterPage(got, dir, hash, page, opts && opts.owner, zoom);
  /* The viewer's HEAD asks only for the count, at the same moment as its GET draws page 1: drawing page 1 here too
     would copy the file and run Quick Look twice (review 1). So a count-only ask counts and draws nothing, and its 200
     says nothing about whether page 1 can be drawn (the GET answers that). */
  if (opts && opts.countOnly === true) {
    const pages = await pageCount(got, dir, hash, opts.owner);
    return { ok: true, type: 'image/png', bytes: Buffer.alloc(0), ...(pages ? { pages } : {}) };
  }
  if (!fs.existsSync(out)) {
    const read = readChecked(got);   // review 2: the renderer reads a private copy, never the person's path
    if (!read.ok) return read;
    const work = path.join(dir, 'r-' + process.pid + '-' + crypto.randomBytes(6).toString('hex'));
    let made = false;
    try {
      fs.mkdirSync(work, { recursive: true });
      const copy = path.join(work, 'source.pdf');
      fs.writeFileSync(copy, read.bytes);
      const drawn = path.join(work, 'preview.png');
      made = await attachments.renderPdf(copy, work, drawn);
      if (made) {
        dropOtherStamps(dir, hash);   // kosmos#8637: this file's later pages and count stay; an older file's go
        fs.renameSync(drawn, out);
        noteSource(dir, got.target, opts && opts.owner);   // #5254: before prune/sweep, and only beside a page that exists
      }
    } catch { made = false; }
    finally { try { fs.rmSync(work, { recursive: true, force: true }); } catch { /* best effort */ } }
    if (!made) {
      // Review 10: a render that failed leaves no empty folder behind to count against CACHE_KEEP (rmdir only removes
      // an empty one, so a page another request drew stays).
      try { fs.rmdirSync(dir); } catch { /* not empty, or already gone */ }
      return { ok: false, because: 'this computer could not draw the first page' };
    }
    prune();
    sweep();   // #5254
  }
  // #5254: a page drawn before this change gets its record on its next view. Only beside a page that exists (review
  // 1: a sweep during this render may have taken the folder; never recreate it holding a record and no page).
  if (fs.existsSync(out)) noteSource(dir, got.target, opts && opts.owner);
  let bytes;
  try { bytes = fs.readFileSync(out); } catch { return { ok: false, because: 'this computer could not draw the first page' }; }
  const pages = opts && opts.count === true ? await pageCount(got, dir, hash, opts.owner) : undefined;
  return { ok: true, type: 'image/png', bytes, ...(pages ? { pages } : {}) };
}
/* kosmos#8637: the cached pictures and counts that belong to an older stamp of this file (it changed since) go; this
   stamp's first page, later pages and count stay. */
function dropOtherStamps(dir, hash) {
  let names = [];
  try { names = fs.readdirSync(dir); } catch { return; }
  for (const n of names) {
    if (!/\.(png|jpg|pages)$/.test(n) || n.startsWith(hash + '.') || n.startsWith(hash + '-p')) continue;
    try { fs.rmSync(path.join(dir, n), { force: true }); } catch { /* next time */ }
  }
}
/* kosmos#8637: runs `fn(copy, work)` on a private copy of the walked file (review 2 of #4997: nothing reads the
   person's path but the one checked handle), in its own render folder (r-<pid>-..., which sweep leaves alone while it
   is live), removed after. Answers fn's result, or { ok: false, because } when the file cannot be read. */
async function withPrivateCopy(got, dir, fn) {
  const read = readChecked(got);
  if (!read.ok) return read;
  const work = path.join(dir, 'r-' + process.pid + '-' + crypto.randomBytes(6).toString('hex'));
  try {
    fs.mkdirSync(work, { recursive: true });
    const copy = path.join(work, 'source.pdf');
    fs.writeFileSync(copy, read.bytes);
    return await fn(copy, work);
  } catch { return { ok: false, because: 'this computer could not draw that page' }; }
  finally { try { fs.rmSync(work, { recursive: true, force: true }); } catch { /* best effort */ } }
}
/* kosmos#8637: this stamp's page count, read once and kept (<hash>.pages) with the folder's source record, so sweep
   removes it when the PDF goes; null when it cannot be read, which is not kept. */
async function pageCount(got, dir, hash, owner) {
  const at = path.join(dir, hash + '.pages');
  const ok = (n) => Number.isInteger(n) && n >= 1 && n <= pdfpages.MAX_PAGES;
  try { const n = Number(fs.readFileSync(at, 'utf8').trim()); if (ok(n)) return n; } catch { /* not counted yet */ }
  if (!pdfpages.available() || pdfpages.failedRecently(hash)) return null;
  const n = await withPrivateCopy(got, dir, (copy) => pdfpages.count(copy));
  if (!ok(n)) { pdfpages.noteFailed(hash); try { fs.rmdirSync(dir); } catch { /* not empty, or never made */ } return null; }
  try {
    dropOtherStamps(dir, hash);
    // #5434: flushed before it becomes the file, 0600 like the source record beside it
    require('./securewrite').writeSecret(at, String(n), 0o600, { atomicOnly: true });
    noteSource(dir, got.target, owner);   // #5254
    prune();
  } catch { /* counted again next time */ }
  return n;
}
/* kosmos#8637: page `page` (2 or more) of the PDF, as { ok, type, bytes, pages } or { ok: false, because }. A page past
   the end, or a count that cannot be read, is no such page. */
async function laterPage(got, dir, hash, page, owner, zoom) {
  if (!pdfpages.available()) return { ok: false, because: 'this computer cannot draw that page' };
  const pages = await pageCount(got, dir, hash, owner);
  if (!pages || page > pages) {
    try { fs.rmdirSync(dir); } catch { /* not empty (this file's first page is there), or never made */ }
    return { ok: false, because: 'there is no such page' };
  }
  const out = path.join(dir, hash + '-p' + page + (zoom ? 'z.jpg' : '.png'));
  if (!fs.existsSync(out)) {
    if (zoom && pdfpages.failedRecently(out)) return { ok: false, because: 'this computer could not draw that page' };
    const made = await withPrivateCopy(got, dir, async (copy) => {
      dropOtherStamps(dir, hash);
      // pdfpages.render draws to a temporary name beside `out` and renames it into place whole (a picture that can
      // always be drawn again, so a move, like the first page's, not a flushed save).
      if (!(await pdfpages.render(copy, page - 1, out, zoom ? pdfpages.ZOOM_SIDE : pdfpages.PAGE_SIDE))) return false;
      if (zoom) { pdfpages.keepNewestPages(dir, new RegExp('^' + hash + '-p\\d+z\\.jpg$'), pdfpages.ZOOM_KEEP); pruneLaterPages(/^[0-9a-f]{32}-p\d+z\.jpg$/, ZOOM_PAGES_KEEP); }
      else pdfpages.keepNewestPages(dir, new RegExp('^' + hash + '-p\\d+\\.png$'));
      pruneLaterPages();
      noteSource(dir, got.target, owner);   // #5254: so sweep can tell when the PDF goes
      return true;
    });
    if (made !== true) {
      if (zoom && !(made && made.ok === false)) pdfpages.noteFailed(out);   // the drawing failed; a file that could not be read just now is not remembered
      try { fs.rmdirSync(dir); } catch { /* not empty, or already gone */ }
      return made && made.ok === false ? made : { ok: false, because: 'this computer could not draw that page' };
    }
    prune();
    sweep();   // #5254
  }
  try { return { ok: true, type: zoom ? 'image/jpeg' : 'image/png', bytes: fs.readFileSync(out), pages }; } catch { return { ok: false, because: 'this computer could not draw that page' }; }
}

/* #5254: a cached first page goes when its PDF, its project or its agent goes, not only when 200 newer renders push it
   out. Each cache folder carries SOURCE_FILE (mode 0600, in the board's own data folder like the picture): the
   resolved path the page was drawn from and its owner ({ kind: 'project' | 'agent', id }). sweep() removes a folder
   whose file is no longer a regular file at that path, whose project is no longer listed, or whose agent was removed,
   and any folder without a readable record (drawn before this, so its file cannot be checked; a picture is cheap to
   draw again). It runs after each new render, at board start, after a project is removed, and hourly (server.js).
   A removed-agents list that cannot be read is not taken as "nobody removed": that check is skipped, never guessed.
   Known cost (review 1): the file check is a synchronous lstat per folder (at most CACHE_KEEP), so a PDF on a network
   drive that hangs can stall the board for that sweep; an unmounted one answers at once and its page is swept. */
const SOURCE_FILE = 'source.json';
const YOUNG_MS = 10 * 60 * 1000;   // a folder with no record younger than this may be a first render in progress
function noteSource(dir, target, owner) {
  const own = owner && (owner.kind === 'project' || owner.kind === 'agent') && typeof owner.id === 'string' ? { kind: owner.kind, id: owner.id } : null;
  const body = JSON.stringify({ target, owner: own });
  const f = path.join(dir, SOURCE_FILE);
  try { if (fs.readFileSync(f, 'utf8') === body) return; } catch { /* not there yet */ }
  try {
    fs.mkdirSync(dir, { recursive: true });
    // #5434 slice 23: flushed before the rename (mode 0600, in the board's own cache folder)
    require('./securewrite').writeSecret(f, body, 0o600, { atomicOnly: true });
  } catch { /* the sweep removes a folder it cannot read a record for */ }
}
function sweep(deps = {}) {
  const CACHE = cacheDir();
  // Review 2 (WARNING): the cache folder itself must be a real folder. If it were a symlink, every old folder without a
  // record wherever it points would be removed; a folder that is not the board's own is never swept.
  try { if (!fs.lstatSync(CACHE).isDirectory()) return { removed: 0 }; } catch { return { removed: 0 }; }
  let ents;
  try { ents = fs.readdirSync(CACHE, { withFileTypes: true }).filter((e) => e.isDirectory()); } catch { return { removed: 0 }; }
  let projectIds = null;
  try { projectIds = new Set((deps.projects || projects).readAll().map((x) => x && x.id)); } catch { projectIds = null; }
  let removedAgents = null;
  try {
    const got = (deps.removal || require('./remove')).removedNames();
    removedAgents = got && got.ok ? new Set(got.names) : null;
  } catch { removedAgents = null; }
  // Review 1 (BLOCKER): a FIRST render works inside its folder (r-<pid>-...) before the record exists, so a sweep
  // during it must not take the folder. A folder with a LIVE render in it is skipped (review 2), and one with no record is left
  // until it is YOUNG_MS old (a render's own timeout is far shorter).
  const now = deps.now || Date.now();
  // Review 1: removed-agent names are stored cleaned (create.cleanName), so the owner is compared the same way.
  let clean = (n) => n;
  try { clean = require('./create').cleanName; } catch { /* compare as given */ }
  let removed = 0;
  for (const e of ents) {
    const d = path.join(CACHE, e.name);
    let inside = [];
    try { inside = fs.readdirSync(d); } catch { inside = []; }
    // Review 2 (WARNING): a render folder (r-<pid>-...) protects this folder only while it is live: its process is still
    // running and it is younger than YOUNG_MS. One a crash or restart left behind holds a full copy of the person's PDF,
    // so it is removed now, and the folder is then judged as any other.
    let rendering = false;
    for (const n of inside) {
      if (!n.startsWith('r-')) continue;
      const m = /^r-(\d+)-/.exec(n);
      const pid = m ? Number(m[1]) : NaN;
      let alive = pid === process.pid;
      if (!alive && Number.isSafeInteger(pid) && pid > 0) {
        try { (deps.kill || process.kill)(pid, 0); alive = true; } catch (er) { alive = !!(er && er.code === 'EPERM'); }
      }
      let young = false;
      // Real time, not deps.now: whether a render is still running is a fact about this moment.
      try { young = Date.now() - fs.statSync(path.join(d, n)).mtimeMs < YOUNG_MS; } catch { young = false; }
      if (alive && young) { rendering = true; continue; }
      // Review 3: a removal that fails does not shield the folder; it is judged below, which tries to remove it whole.
      try { fs.rmSync(path.join(d, n), { recursive: true, force: true }); } catch { /* judged below */ }
    }
    if (rendering) continue;   // a render is in progress here
    let rec = null;
    try { rec = JSON.parse(fs.readFileSync(path.join(d, SOURCE_FILE), 'utf8')); } catch { rec = null; }
    if (!rec) {
      let young = true;
      try { young = now - fs.statSync(d).mtimeMs < YOUNG_MS; } catch { young = true; }
      if (young) continue;
    }
    let gone = !rec || typeof rec.target !== 'string';
    if (!gone) {
      try { gone = !fs.lstatSync(rec.target).isFile(); } catch { gone = true; }
    }
    if (!gone && rec.owner && rec.owner.kind === 'project' && projectIds) gone = !projectIds.has(rec.owner.id);
    if (!gone && rec.owner && rec.owner.kind === 'agent' && removedAgents) {
      let c = rec.owner.id;
      try { c = clean(rec.owner.id) || rec.owner.id; } catch { c = rec.owner.id; }
      gone = removedAgents.has(rec.owner.id) || removedAgents.has(c);
    }
    if (gone) { try { fs.rmSync(d, { recursive: true, force: true }); removed++; } catch { /* next sweep */ } }
  }
  return { removed };
}

/** Show the listed file selected in its folder (Finder / File Explorer), never opening it. */
function reveal(folder, name, where, opts) {
  const got = resolve(folder, name, where, opts);
  if (!got.ok) return got;
  return projects.revealFile(got.target, { namedAs: path.join(String(folder), got.given) });   // the record's spelling, for Windows (as openFile)
}

module.exports = { get CACHE() { return cacheDir(); }, CACHE_KEEP, MAX_PREVIEW_BYTES, SOURCE_FILE, TEXT_PREVIEW_BYTES, resolve, preview, sheet /* kosmos#8122 */, reveal, sweep, _setNofollowForTest };
