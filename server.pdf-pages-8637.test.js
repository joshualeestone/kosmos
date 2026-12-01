'use strict';
/*
 * kosmos#8637: the file preview flips through every page of a multi-page PDF. The two preview routes (a chat
 * attachment's, and a Files list's) take ?page=N for the pages past the first, and a HEAD answers the page count in
 * x-kosmos-pdf-pages, which is how the viewer learns whether to show arrows. A GET of page 1 does what it did before
 * (no count is read). A page past the end, page 0 or a page that is not a number is 404; a count that cannot be read
 * gives no header and no later pages. PDFKit (engine/pdfpages.js) is replaced by a seam here; its real drawing is
 * engine/pdfpages-8637.test.js's.
 *
 *   node --test server.pdf-pages-8637.test.js
 */
require('./test-support/tmpscope');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const assert = require('node:assert');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-pdfpages-'));
process.env.HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-pdfpages-home-'));
process.env.AGENT_WORKFORCE_DRY_RUN = '1';
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_CLAUDE_BIN = '/bin/echo';
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
process.env.AGENT_WORKFORCE_PROJECTS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-pdfpages-proj-'));
process.env.AGENT_WORKFORCE_WORKERS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-pdfpages-work-'));
process.env.AGENT_WORKFORCE_LAUNCH = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-pdfpages-launch-'));
process.on('exit', () => { try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* best effort */ } });

const { start, server } = require('./server');
const dmfiles = require('./engine/dmfiles');
const attachments = require('./engine/attachments');
const filepreview = require('./engine/filepreview');
const pdfpages = require('./engine/pdfpages');
const store = require('./engine/store');
const CACHE = () => path.join(store.ROOT, 'filepreview');

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const base = () => `http://127.0.0.1:${server.address().port}`;
let FILES = null;
/* The seam: `pages` is what the count answers (null: it cannot be read); every call is recorded. */
const seam = { pages: 3, counts: [], renders: [] };
function useSeam() {
  pdfpages.setImplForTest({
    count: (file) => { seam.counts.push(file); return seam.pages; },
    render: (file, index, out, side) => { seam.renders.push({ file, index, side }); fs.writeFileSync(out, Buffer.concat([PNG, Buffer.from('page-' + (index + 1) + ':'), fs.readFileSync(file)])); return true; },
  });
}
function reset(pages) { seam.pages = pages; seam.counts.length = 0; seam.renders.length = 0; }

test.before(async () => {
  await start(0);
  attachments.setRenderer((file, dir) => { fs.writeFileSync(path.join(dir, 'preview.png'), Buffer.concat([PNG, Buffer.from('first:'), fs.readFileSync(file)])); });
  useSeam();
  FILES = dmfiles.filesDir('ava');
  fs.mkdirSync(FILES, { recursive: true });
});
test.after(() => { pdfpages.setImplForTest(null); attachments.setRenderer(null); server.close(); });

let N = 0;
const pdfRec = () => attachments.save('agent', 'ava', { name: 'three-' + (++N) + '.pdf', type: 'application/pdf', bytes: Buffer.from('%PDF-1.4 three ' + N) });

test('attachment: a GET of page 1 is the first page as before, and reads no count', async () => {
  reset(3);
  const rec = pdfRec();
  const res = await fetch(`${base()}/api/attachment/${rec.id}/preview`);
  assert.equal(res.status, 200);
  assert.match(Buffer.from(await res.arrayBuffer()).toString('latin1'), /first:%PDF-1\.4 three/);
  assert.equal(res.headers.get('x-kosmos-pdf-pages'), null, 'a plain GET carries no count');
  assert.equal(seam.counts.length, 0, 'a plain GET read the count');
});

test('attachment: a HEAD answers the page count, read once and kept', async () => {
  reset(3);
  const rec = pdfRec();
  const h1 = await fetch(`${base()}/api/attachment/${rec.id}/preview`, { method: 'HEAD' });
  assert.equal(h1.status, 200);
  assert.equal(h1.headers.get('x-kosmos-pdf-pages'), '3');
  const h2 = await fetch(`${base()}/api/attachment/${rec.id}/preview`, { method: 'HEAD' });
  assert.equal(h2.headers.get('x-kosmos-pdf-pages'), '3');
  assert.equal(seam.counts.length, 1, 'the count was read again instead of kept');
  // CONTROL for the unread-count test below: a good count IS kept, under this name.
  assert.equal(fs.readFileSync(path.join(rec.dir, '.pdf-pages'), 'utf8'), '3');
});

test('attachment: ?page=2 and ?page=3 are those pages; 4, 0 and a word are 404', async () => {
  reset(3);
  const rec = pdfRec();
  for (const n of [2, 3]) {
    const res = await fetch(`${base()}/api/attachment/${rec.id}/preview?page=${n}`);
    assert.equal(res.status, 200, 'page ' + n);
    assert.equal(res.headers.get('content-type'), 'image/png');
    assert.match(res.headers.get('content-security-policy') || '', /sandbox/);
    assert.match(Buffer.from(await res.arrayBuffer()).toString('latin1'), new RegExp('page-' + n + ':%PDF'));
  }
  for (const bad of ['4', '0', 'two', '-1', '2.5']) {
    const res = await fetch(`${base()}/api/attachment/${rec.id}/preview?page=${bad}`);
    assert.equal(res.status, 404, 'page ' + bad + ' was served');
    await res.arrayBuffer();
  }
  assert.deepEqual(seam.renders.map((r) => r.index), [1, 2], 'only pages 2 and 3 were drawn');
});

test('attachment: a count that cannot be read gives no header and no later page (the viewer stays one page)', async () => {
  reset(null);
  const rec = pdfRec();
  const h = await fetch(`${base()}/api/attachment/${rec.id}/preview`, { method: 'HEAD' });
  assert.equal(h.status, 200, 'CONTROL: the first page is still there');
  assert.equal(h.headers.get('x-kosmos-pdf-pages'), null);
  const p2 = await fetch(`${base()}/api/attachment/${rec.id}/preview?page=2`);
  assert.equal(p2.status, 404);
  await p2.arrayBuffer();
  assert.equal(seam.renders.length, 0);
  assert.equal(fs.existsSync(path.join(rec.dir, '.pdf-pages')), false, 'an unread count was kept');
  // Review 6: and it is not asked again at once (a PDF PDFKit cannot read would cost a run on every open).
  await (await fetch(`${base()}/api/attachment/${rec.id}/preview`, { method: 'HEAD' })).arrayBuffer();
  assert.equal(seam.counts.length, 1, 'a failed count was tried again at once');
});

test('attachment: an image says nothing about pages', async () => {
  reset(3);
  const rec = attachments.save('agent', 'ava', { name: 'shot.png', type: 'image/png', bytes: PNG });
  const h = await fetch(`${base()}/api/attachment/${rec.id}/preview`, { method: 'HEAD' });
  assert.equal(h.status, 200);
  assert.equal(h.headers.get('x-kosmos-pdf-pages'), null);
  assert.equal(seam.counts.length, 0);
  // Review 2: a page number that is not one is refused for a PDF only; an image ignores it, as it did before.
  for (const q of ['?page=abc', '?page=0', '?page=2']) {
    const r = await fetch(`${base()}/api/attachment/${rec.id}/preview${q}`);
    assert.equal(r.status, 200, 'an image refused ' + q);
    await r.arrayBuffer();
  }
});

const filesUrl = (name, q) => `${base()}/api/agent/ava/files/preview?name=${encodeURIComponent(name)}${q || ''}`;

test('Files list: HEAD gives the count, ?page=2 the page drawn from a private copy, past the end is 404', async () => {
  reset(3);
  const listed = path.join(FILES, 'report.pdf');
  fs.writeFileSync(listed, Buffer.from('%PDF-1.4 report v1'));
  const g = await fetch(filesUrl('report.pdf'));
  assert.equal(g.status, 200, 'CONTROL: the first page');
  assert.equal(g.headers.get('x-kosmos-pdf-pages'), null);
  await g.arrayBuffer();
  assert.equal(seam.counts.length, 0, 'a plain GET read the count');
  const h = await fetch(filesUrl('report.pdf'), { method: 'HEAD' });
  assert.equal(h.headers.get('x-kosmos-pdf-pages'), '3');
  const p2 = await fetch(filesUrl('report.pdf', '&page=2'));
  assert.equal(p2.status, 200);
  assert.match(Buffer.from(await p2.arrayBuffer()).toString('latin1'), /page-2:%PDF-1\.4 report v1/);
  for (const r of seam.renders.concat(seam.counts.map((file) => ({ file })))) {
    // The private copy is gone once drawn, so this compares the recorded path itself: inside the board's cache, never the person's folder.
    assert.ok(path.resolve(r.file).startsWith(path.resolve(CACHE()) + path.sep), 'PDFKit read a file outside the cache: ' + r.file);
    assert.ok(!path.resolve(r.file).startsWith(path.resolve(FILES) + path.sep), 'PDFKit read the person\'s own path');
  }
  const p4 = await fetch(filesUrl('report.pdf', '&page=4'));
  assert.equal(p4.status, 404);
  await p4.arrayBuffer();
  const p0 = await fetch(filesUrl('report.pdf', '&page=0'));
  assert.equal(p0.status, 404);
  await p0.arrayBuffer();
});

test('Files list: a changed file is drawn afresh, and the older pages and count go', async () => {
  reset(3);
  const listed = path.join(FILES, 'changes.pdf');
  fs.writeFileSync(listed, Buffer.from('%PDF-1.4 changes v1'));
  await (await fetch(filesUrl('changes.pdf'))).arrayBuffer();
  await fetch(filesUrl('changes.pdf'), { method: 'HEAD' });
  await (await fetch(filesUrl('changes.pdf', '&page=2'))).arrayBuffer();
  const dir = fs.readdirSync(CACHE()).map((d) => path.join(CACHE(), d))
    .find((d) => fs.readdirSync(d).some((n) => /-p2\.png$/.test(n)) && JSON.parse(fs.readFileSync(path.join(d, 'source.json'), 'utf8')).target.endsWith('changes.pdf'));
  assert.ok(dir, 'no cache folder holds page 2');
  const before = fs.readdirSync(dir).filter((n) => /\.(png|pages)$/.test(n)).sort();
  assert.equal(before.length, 3, 'the first page, page 2 and the count: ' + before.join(','));
  fs.writeFileSync(listed, Buffer.from('%PDF-1.4 changes v2, longer'));
  const p2 = await fetch(filesUrl('changes.pdf', '&page=2'));
  assert.match(Buffer.from(await p2.arrayBuffer()).toString('latin1'), /page-2:%PDF-1\.4 changes v2/, 'the old page 2 was served');
  const after = fs.readdirSync(dir).filter((n) => /\.(png|pages)$/.test(n));
  assert.ok(!after.some((n) => before.includes(n)), 'an older stamp\'s picture or count stayed: ' + after.join(','));
});

test('Files list: a count that cannot be read is no header and no page 2, and leaves no empty folder', async () => {
  reset(null);
  fs.writeFileSync(path.join(FILES, 'nocount.pdf'), Buffer.from('%PDF-1.4 nocount'));
  const folders = () => (fs.existsSync(CACHE()) ? fs.readdirSync(CACHE()).length : 0);
  const had = folders();
  const p2 = await fetch(filesUrl('nocount.pdf', '&page=2'));
  assert.equal(p2.status, 404);
  await p2.arrayBuffer();
  assert.equal(folders(), had, 'a failed later page left a folder behind');
  const h = await fetch(filesUrl('nocount.pdf'), { method: 'HEAD' });
  assert.equal(h.status, 200, 'CONTROL: the first page');
  assert.equal(h.headers.get('x-kosmos-pdf-pages'), null);
  assert.equal(seam.counts.length, 1, 'the failed count was tried again at once');
});

test('filepreview.preview refuses a page that is not a whole number from 1', async () => {
  reset(3);
  fs.writeFileSync(path.join(FILES, 'direct.pdf'), Buffer.from('%PDF-1.4 direct'));
  for (const page of [0, -2, 1.5, '2']) {
    const r = await filepreview.preview(FILES, 'direct.pdf', 'ava', { maxDepth: 0, page });
    assert.equal(r.ok, false, 'page ' + JSON.stringify(page));
  }
  const ok = await filepreview.preview(FILES, 'direct.pdf', 'ava', { maxDepth: 0, page: 2 });
  assert.equal(ok.ok, true, 'CONTROL: page 2');
  assert.equal(ok.pages, 3);
});

test('attachment: a PDF uploaded as "pages.txt" (or any page-file name) is never overwritten by its own count or pages', async () => {
  reset(3);
  const body = Buffer.from('%PDF-1.4 the only copy');
  for (const name of ['pages.txt', '.pdf-pages', 'preview-p2.png', '.pdf-page-2.png', '.pdf-zoom-2.jpg']) {
    const rec = attachments.save('agent', 'ava', { name, type: 'application/pdf', bytes: body });
    assert.ok(!['.pdf-pages', '.pdf-page-2.png', '.pdf-zoom-2.jpg'].includes(path.basename(rec.file)), 'stored under a page file\'s name: ' + rec.file);
    const h = await fetch(`${base()}/api/attachment/${rec.id}/preview`, { method: 'HEAD' });
    if (rec.kind === 'pdf') {
      assert.equal(h.headers.get('x-kosmos-pdf-pages'), '3', name);
      await (await fetch(`${base()}/api/attachment/${rec.id}/preview?page=2`)).arrayBuffer();
    }
    assert.deepEqual(fs.readFileSync(rec.file), body, name + ': the upload itself was overwritten');
  }
});

test('Files list: the viewer\'s HEAD counts without drawing page 1 (its GET does that), and the count is kept', async () => {
  reset(3);
  let drawn = 0;
  attachments.setRenderer((file, dir) => { drawn++; fs.writeFileSync(path.join(dir, 'preview.png'), Buffer.concat([PNG, Buffer.from('first:'), fs.readFileSync(file)])); });
  try {
    fs.writeFileSync(path.join(FILES, 'headonly.pdf'), Buffer.from('%PDF-1.4 headonly'));
    const h = await fetch(filesUrl('headonly.pdf'), { method: 'HEAD' });
    assert.equal(h.status, 200);
    assert.equal(h.headers.get('x-kosmos-pdf-pages'), '3');
    assert.equal(drawn, 0, 'the HEAD drew page 1');
    const g = await fetch(filesUrl('headonly.pdf'));
    assert.match(Buffer.from(await g.arrayBuffer()).toString('latin1'), /first:%PDF-1\.4 headonly/, 'CONTROL: the GET draws page 1');
    assert.equal(drawn, 1);
    await fetch(filesUrl('headonly.pdf'), { method: 'HEAD' });
    assert.equal(seam.counts.length, 1, 'the count was read again instead of kept');
  } finally {
    attachments.setRenderer((file, dir) => { fs.writeFileSync(path.join(dir, 'preview.png'), Buffer.concat([PNG, Buffer.from('first:'), fs.readFileSync(file)])); });
  }
});

test('Files list: flipping a PDF whose first page was never drawn counts once, not once per page', async () => {
  reset(4);
  fs.writeFileSync(path.join(FILES, 'direct-pages.pdf'), Buffer.from('%PDF-1.4 direct-pages'));
  for (const n of [2, 3, 4]) {
    const r = await fetch(filesUrl('direct-pages.pdf', '&page=' + n));
    assert.equal(r.status, 200, 'page ' + n);
    await r.arrayBuffer();
  }
  assert.equal(seam.counts.length, 1);
});

test('Files list: an image and a text file answer a HEAD and a page number as before (the page logic is a PDF\'s only)', async () => {
  reset(3);
  fs.writeFileSync(path.join(FILES, 'pic.png'), PNG);
  fs.writeFileSync(path.join(FILES, 'words.txt'), 'hello words');
  for (const [name, type] of [['pic.png', /^image\/png/], ['words.txt', /^text\/plain/]]) {
    for (const [method, q] of [['HEAD', ''], ['GET', '&page=abc'], ['GET', '&page=2']]) {
      const r = await fetch(filesUrl(name, q), { method });
      assert.equal(r.status, 200, name + ' ' + method + q);
      assert.match(r.headers.get('content-type') || '', type);
      assert.equal(r.headers.get('x-kosmos-pdf-pages'), null);
      await r.arrayBuffer();
    }
  }
  const got = await (await fetch(filesUrl('words.txt'))).text();
  assert.equal(got, 'hello words', 'CONTROL: the text itself');
  assert.equal(seam.counts.length, 0, 'a non-PDF was counted');
});

test('Files list: later pages are capped across the whole cache, oldest first; first pages and counts are never touched', async () => {
  reset(3);
  const store2 = require('./engine/store');
  const root = path.join(store2.ROOT, 'filepreview');
  // 50 folders (well under the 200-folder cap) with 9 later pages each: 450, over the 400 kept across the cache.
  const laterPages = () => (fs.existsSync(root) ? fs.readdirSync(root) : []).reduce((n, d) => n + (fs.statSync(path.join(root, d)).isDirectory() ? fs.readdirSync(path.join(root, d)).filter((f) => /^[0-9a-f]{32}-p\d+\.png$/.test(f)).length : 0), 0);
  const before = laterPages();   // earlier tests' pages, all newer than the ones made below
  const made = [];
  let age = 0;
  for (let i = 0; i < 50; i++) {
    const d = path.join(root, 'zz' + String(i).padStart(30, '0'));
    fs.mkdirSync(d, { recursive: true });
    const h = 'a'.repeat(31) + (i % 10);
    for (let p = 2; p <= 10; p++) {
      const page = path.join(d, h + '-p' + p + '.png');
      fs.writeFileSync(page, 'p');
      const t = new Date(Date.now() - (1000 - age++) * 1000);
      fs.utimesSync(page, t, t);
      made.push(page);
    }
    fs.writeFileSync(path.join(d, h + '.png'), 'first');
    fs.writeFileSync(path.join(d, h + '.pages'), '10');
  }
  fs.writeFileSync(path.join(FILES, 'capped.pdf'), Buffer.from('%PDF-1.4 capped'));
  const r = await fetch(filesUrl('capped.pdf', '&page=2'));
  assert.equal(r.status, 200);
  await r.arrayBuffer();
  // before + 450 made + 1 drawn; 400 kept, and every one removed is from the oldest of those made here.
  const gone = before + 450 + 1 - 400;
  assert.equal(laterPages(), 400, 'the cache does not hold exactly 400 later pages');
  assert.equal(made.slice(0, gone).filter((f) => fs.existsSync(f)).length, 0, 'an old later page stayed');
  assert.equal(made.slice(gone).filter((f) => fs.existsSync(f)).length, 450 - gone, 'a newer later page went before an older one');
  for (let i = 0; i < 50; i++) {
    const d = path.join(root, 'zz' + String(i).padStart(30, '0'));
    assert.equal(fs.readdirSync(d).filter((n) => /^a{31}\d\.(png|pages)$/.test(n)).length, 2, 'a first page or a count was removed in ' + d);
    fs.rmSync(d, { recursive: true, force: true });
  }
});

/* kosmos#9470: the zoom's larger picture of a page, on both routes. */
test('#9470 attachment: ?zoom=1 draws the page at 4096 once and keeps it apart; anything else is the plain page', async () => {
  reset(3);
  const rec = pdfRec();
  for (const [q, n] of [['?zoom=1', 1], ['?page=2&zoom=1', 2], ['?page=2&zoom=1', 2]]) {
    const res = await fetch(`${base()}/api/attachment/${rec.id}/preview${q}`);
    assert.equal(res.status, 200, q);
    assert.equal(res.headers.get('content-type'), 'image/jpeg');
    assert.match(Buffer.from(await res.arrayBuffer()).toString('latin1'), new RegExp('page-' + n + ':%PDF'));
  }
  assert.deepEqual(seam.renders.map((r) => [r.index, r.side]), [[0, 4096], [1, 4096]], 'one drawing per page, at the zoom size');
  for (const q of ['?page=2', '?page=2&zoom=2', '?page=2&zoom=', '?page=2&zoom=true']) assert.equal((await fetch(`${base()}/api/attachment/${rec.id}/preview${q}`)).status, 200, q);
  assert.deepEqual(seam.renders.slice(2).map((r) => [r.index, r.side]), [[1, 1024]], 'the plain page is its own picture, drawn once');
  for (const q of ['?page=4&zoom=1', '?page=0&zoom=1', '?page=x&zoom=1']) assert.equal((await fetch(`${base()}/api/attachment/${rec.id}/preview${q}`)).status, 404, q);
  reset(3);
  const head = await fetch(`${base()}/api/attachment/${rec.id}/preview?zoom=1`, { method: 'HEAD' });
  assert.equal(head.headers.get('x-kosmos-pdf-pages'), '3');
  assert.equal(seam.renders.length, 0, 'a HEAD drew a larger page');
});

test('#9470 attachment: at most ZOOM_KEEP larger pages are kept, and the plain ones are not touched', async () => {
  reset(20);
  const rec = pdfRec();
  assert.equal((await fetch(`${base()}/api/attachment/${rec.id}/preview?page=2`)).status, 200);
  for (let n = 1; n <= pdfpages.ZOOM_KEEP + 2; n++) assert.equal((await fetch(`${base()}/api/attachment/${rec.id}/preview?page=${n}&zoom=1`)).status, 200);
  const names = fs.readdirSync(rec.dir);
  assert.equal(names.filter((x) => /^\.pdf-zoom-\d+\.jpg$/.test(x)).length, pdfpages.ZOOM_KEEP);
  assert.ok(names.includes('.pdf-page-2.png'));
});

test('#9470: an image answers its own bytes with ?zoom=1, already full size', async () => {
  const bytes = Buffer.concat([PNG, Buffer.from('the whole picture')]);
  const rec = attachments.save('agent', 'ava', { name: 'photo.png', type: 'image/png', bytes });
  const res = await fetch(`${base()}/api/attachment/${rec.id}/preview?zoom=1`);
  assert.equal(res.status, 200);
  assert.ok(Buffer.from(await res.arrayBuffer()).equals(bytes), 'the preview is not the file itself');
});

test('#9470 Files list: ?zoom=1 draws the page larger from a private copy, kept beside the plain one; past the end is 404', async () => {
  reset(3);
  fs.writeFileSync(path.join(FILES, 'zoomed.pdf'), '%PDF-1.4 zoomed');
  const url = `${base()}/api/agent/ava/files/preview?name=zoomed.pdf`;
  for (const [q, n] of [['&zoom=1', 1], ['&page=2&zoom=1', 2], ['&page=2&zoom=1', 2], ['&page=2', 2]]) {
    const res = await fetch(url + q);
    assert.equal(res.status, 200, q);
    assert.match(Buffer.from(await res.arrayBuffer()).toString('latin1'), new RegExp('page-' + n + ':%PDF'));
  }
  assert.deepEqual(seam.renders.map((r) => [r.index, r.side]), [[0, 4096], [1, 4096], [1, 1024]]);
  assert.ok(seam.renders.every((r) => r.file !== path.join(FILES, 'zoomed.pdf')), 'the renderer was given the person\'s own path');
  assert.equal((await fetch(url + '&page=4&zoom=1')).status, 404);
  const kept = fs.readdirSync(CACHE()).flatMap((d) => { try { return fs.readdirSync(path.join(CACHE(), d)); } catch { return []; } });
  assert.ok(kept.some((x) => /^[0-9a-f]{32}-p1z\.jpg$/.test(x)) && kept.some((x) => /^[0-9a-f]{32}-p2z\.jpg$/.test(x)) && kept.some((x) => /^[0-9a-f]{32}-p2\.png$/.test(x)), kept.join(' '));
});

test('#9470: a larger page that would not draw is not tried again at once, and the plain page is not affected', async () => {
  reset(3);
  const rec = pdfRec();
  pdfpages.setImplForTest({ count: () => 3, render: (f, i, out, side) => { seam.renders.push({ index: i, side }); if (side === pdfpages.ZOOM_SIDE) return false; fs.writeFileSync(out, 'plain'); return true; } });
  try {
    for (let k = 0; k < 2; k++) assert.equal((await fetch(`${base()}/api/attachment/${rec.id}/preview?page=2&zoom=1`)).status, 404);
    assert.equal((await fetch(`${base()}/api/attachment/${rec.id}/preview?page=2`)).status, 200);
    assert.deepEqual(seam.renders.map((r) => r.side), [4096, 1024]);
  } finally { useSeam(); }
});

test('#9470 Files list: the larger page is a JPEG, a failed drawing is remembered and a changed file drops the old one', async () => {
  reset(3);
  const f = path.join(FILES, 'drops.pdf');
  fs.writeFileSync(f, '%PDF-1.4 drops v1');
  const url = filesUrl('drops.pdf', '&page=2&zoom=1');
  const one = await fetch(url);
  assert.equal(one.headers.get('content-type'), 'image/jpeg');
  await one.arrayBuffer();
  const zs = () => fs.readdirSync(CACHE()).flatMap((d) => { try { return fs.readdirSync(path.join(CACHE(), d)).filter((x) => /-p2z\.jpg$/.test(x)).map((x) => d + '/' + x); } catch { return []; } });
  const before = zs();
  fs.writeFileSync(f, '%PDF-1.4 drops v2, longer than it was');
  await (await fetch(url)).arrayBuffer();
  const after = zs();
  assert.equal(after.length, before.length, 'the old file\'s larger page stayed: ' + after.join(' '));
  assert.notDeepEqual(after, before);
  fs.writeFileSync(f, '%PDF-1.4 drops v3, which will not draw larger at all');
  pdfpages.setImplForTest({ count: () => 3, render: (x, i, out, side) => { seam.renders.push({ index: i, side }); return false; } });
  try {
    const n = seam.renders.length;
    for (let k = 0; k < 2; k++) assert.equal((await fetch(url)).status, 404);
    assert.equal(seam.renders.length - n, 1, 'a page that would not draw was drawn again at once');
  } finally { useSeam(); }
});

test('#9470 Files list: at most 40 larger pages in all, and they never push out a plain one', async () => {
  reset(9);
  const dir = path.join(CACHE(), 'f'.repeat(32));
  fs.mkdirSync(dir, { recursive: true });
  const h = 'e'.repeat(32);
  for (let n = 1; n <= 60; n++) fs.writeFileSync(path.join(dir, h + '-p' + n + 'z.jpg'), 'x');
  fs.writeFileSync(path.join(dir, h + '-p1.png'), 'plain');
  fs.writeFileSync(path.join(FILES, 'capped.pdf'), '%PDF-1.4 capped');
  await (await fetch(filesUrl('capped.pdf', '&page=3&zoom=1'))).arrayBuffer();
  const all = fs.readdirSync(CACHE()).flatMap((d) => { try { return fs.readdirSync(path.join(CACHE(), d)); } catch { return []; } });
  assert.equal(all.filter((x) => /^[0-9a-f]{32}-p\d+z\.jpg$/.test(x)).length, 40);
  assert.ok(fs.existsSync(path.join(dir, h + '-p1.png')), 'a plain page was pushed out');
  fs.rmSync(dir, { recursive: true, force: true });
});
