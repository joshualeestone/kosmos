'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#10452: a large image a person attached gets a smaller copy beside it, named first to the agent; the original
 * is never changed. A small image gets none.
 *
 * The images are REAL PNGs built here (a valid header, image data and checksums), so on a Mac the real sips reads
 * them. Off a Mac there is no sips; a stand-in resizer (the module's seam) writes the copy, so the file passes on any
 * platform, but the real-sips arms run only on a Mac, which is why tools/node-macos-only.txt lists it (on a pull
 * request it runs on a Mac only).
 *   node --test engine/attachsmall-10452.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const crypto = require('node:crypto');

const SANDBOX = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-attachsmall-10452-')));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
const attachments = require('./attachments');
const small = require('./attachsmall');
test.after(() => fs.rmSync(SANDBOX, { recursive: true, force: true }));

/* A real PNG of w x h pixels (8-bit greyscale, every row filter 0): flat grey, or noise (`noisy`), which does not
   compress, so the file is as heavy as a photo and a JPEG copy is smaller on disk. */
function png(w, h, noisy) {
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(td) >>> 0);
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 0; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const flat = Buffer.alloc(w + 1, 0x80); flat[0] = 0;
  const raw = Buffer.concat(Array.from({ length: h }, () => { if (!noisy) return flat; const r = crypto.randomBytes(w + 1); r[0] = 0; return r; }));
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const ON_MAC = process.platform === 'darwin' && fs.existsSync('/usr/bin/sips');
/* Off a Mac: a stand-in that writes a real (tiny) JPEG, the shape sips would leave. */
const TINY_JPEG = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/wAALCAAHAA0BAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACP/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AVN//2Q==', 'base64');
function useStandIn() { small.setResizer((file, out) => fs.writeFileSync(out, TINY_JPEG)); }
test.afterEach(() => { small.setResizer(null); small.setProber(null); });

test('kosmos#10452: premise: the built PNGs read as the size they say', () => {
  assert.deepEqual(attachments.imageFacts(png(13, 7)), { type: 'image/png', width: 13, height: 7 });
  assert.deepEqual(attachments.imageFacts(png(4032, 3024)), { type: 'image/png', width: 4032, height: 3024 });
});

test('kosmos#10452: a large phone-size image gets a smaller copy beside it, and the original is untouched', async (t) => {
  if (!ON_MAC) useStandIn();
  small.setWaitMs(120000);   // the real sips on a busy CI Mac: a slow run fails on the copy, not on the wait
  t.after(() => small.setWaitMs());
  const rec = attachments.save('project', 'p1', { name: 'IMG_0001.png', type: 'image/png', bytes: png(4032, 3024, true) });
  const before = sha(rec.file);
  assert.equal(small.wanted(rec), true, 'premise: 4032 px wide is over the threshold');
  const made = await small.make(rec);
  assert.ok(made, 'no smaller copy was made');
  assert.equal(made, path.join(rec.dir, small.SMALLER_NAME));
  const f = attachments.imageFacts(fs.readFileSync(made));
  assert.equal(f && f.type, 'image/jpeg', 'the copy is a JPEG');
  if (ON_MAC) {
    assert.equal(Math.max(f.width, f.height), small.SMALLER_SIDE, 'the copy\'s longest side');
    assert.equal(f.width, 1600); assert.equal(f.height, 1200);
  }
  assert.equal(sha(rec.file), before, 'the original changed');
  assert.deepEqual(fs.readdirSync(rec.dir).filter((n) => n.startsWith('.smaller-')), [], 'a temporary file was left behind');
  // The agent is told the smaller copy first, then the original, each with its facts.
  const note = attachments.wireNote(rec);
  const at = note.indexOf(made);
  const orig = note.indexOf('the original: ' + rec.file);
  assert.ok(at > -1 && orig > at, note);
  assert.match(note, /\(a smaller JPEG copy: image\/jpeg, /);
  assert.ok(fs.statSync(made).size < fs.statSync(rec.file).size, 'the copy is not smaller on disk');
  assert.match(note, /the original: .*IMG_0001\.png \(image\/png, 4032x3024, /);
  // The row the page draws is unchanged: the copy is for the agent only.
  assert.deepEqual(Object.keys(attachments.rowField(rec)).sort(), ['id', 'kind', 'name', 'preview', 'size', 'type', 'url']);
});

test('kosmos#10452: a small image gets no copy, and the note is as before (CONTROL)', async () => {
  let called = 0;
  small.setResizer(() => { called += 1; });
  const rec = attachments.save('project', 'p1', { name: 'shot.png', type: 'image/png', bytes: png(1280, 720) });
  assert.equal(small.wanted(rec), false);
  assert.equal(await small.make(rec), null);
  assert.equal(called, 0, 'the resizer ran for a small image');
  assert.equal(small.smallerOf(rec), null);
  assert.ok(!fs.existsSync(path.join(rec.dir, small.SMALLER_NAME)));
  assert.match(attachments.wireNote(rec), /^ \[attached file: .*shot\.png \(image\/png, 1280x720, [^)]+\)\]$/);
});

test('kosmos#10452: an image heavy on disk but no larger than the copy is never enlarged (review 1)', async () => {
  let called = 0;
  small.setResizer(() => { called += 1; });
  const big = Buffer.concat([png(800, 600), Buffer.alloc(small.SMALLER_OVER_BYTES + 1)]);   // trailing bytes after IEND
  const rec = attachments.save('project', 'p1', { name: 'big.png', type: 'image/png', bytes: big });
  assert.equal(small.wanted(rec), false);
  assert.equal(await small.make(rec), null);
  assert.equal(called, 0);
});

test('kosmos#10452: a GIF or WebP, which can be animated, gets no copy however large (review 1)', async () => {
  let called = 0;
  small.setResizer(() => { called += 1; });
  const gif = Buffer.concat([Buffer.from('GIF89a', 'latin1'), Buffer.from([0xc0, 0x0f, 0xd0, 0x0b]), Buffer.alloc(small.SMALLER_OVER_BYTES + 1)]);   // 4032x3024
  const rec = attachments.save('project', 'p1', { name: 'anim.gif', type: 'image/gif', bytes: gif });
  assert.equal(attachments.imageFacts(fs.readFileSync(rec.file)).width, 4032, 'premise: the header reads as large');
  assert.equal(small.wanted(rec), false);
  assert.equal(await small.make(rec), null);
  assert.equal(called, 0);
});

test('kosmos#10452: a HEIC, heavy or small on disk, is copied even when the JPEG is larger; a PNG copy no smaller is dropped (review 8)', async () => {
  useStandIn();
  small.setProber(() => ({ width: 4032, height: 3024 }));
  const heic = Buffer.concat([Buffer.from('\0\0\0\x18ftypheic', 'latin1'), crypto.randomBytes(small.SMALLER_OVER_BYTES + 1)]);
  const rec = attachments.save('project', 'p1', { name: 'IMG_0003.heic', type: 'image/heic', bytes: heic });
  assert.equal(rec.kind, 'image', 'premise: HEIC is stored as an image');
  assert.equal(small.wanted(rec), true);
  assert.ok(await small.make(rec));
  // A 12 MP HEIC of 1 MB (under the 2 MB bar), whose JPEG copy is larger on disk: still copied, the JPEG is readable.
  const light = Buffer.concat([Buffer.from('\0\0\0\x18ftypheic', 'latin1'), crypto.randomBytes(1024 * 1024)]);
  const rec2 = attachments.save('project', 'p1', { name: 'IMG_0004.heic', type: 'image/heic', bytes: light });
  small.setResizer((file, out) => fs.writeFileSync(out, Buffer.concat([TINY_JPEG, Buffer.alloc(light.length)])));
  assert.equal(small.wanted(rec2), true);
  assert.ok(await small.make(rec2), 'a light HEIC got no copy');
  // CONTROL: a PNG whose copy would be no smaller gets none.
  const pngRec = attachments.save('project', 'p1', { name: 'IMG_0004.png', type: 'image/png', bytes: png(3000, 2000) });
  small.setResizer((file, out) => fs.writeFileSync(out, Buffer.concat([TINY_JPEG, Buffer.alloc(fs.statSync(file).size)])));
  assert.equal(await small.make(pngRec), null, 'a PNG copy larger than the original was kept');
  assert.equal(small.smallerOf(pngRec), null);
});

test('kosmos#10452: an image whose size is not in the bytes read is asked its size first; huge, small or unknown gets no copy (review 3)', async () => {
  let called = 0;
  small.setResizer((file, out) => { called += 1; fs.writeFileSync(out, TINY_JPEG); });
  const heic = Buffer.concat([Buffer.from('\0\0\0\x18ftypheic', 'latin1'), crypto.randomBytes(small.SMALLER_OVER_BYTES + 1)]);
  for (const [size, why] of [[{ width: 30000, height: 30000 }, 'huge'], [{ width: 1200, height: 900 }, 'already small'], [null, 'unknown']]) {
    small.setProber(() => size);
    const rec = attachments.save('project', 'p1', { name: 'IMG_0009.heic', type: 'image/heic', bytes: heic });
    assert.equal(small.wanted(rec), true, 'premise: heavy on disk');
    assert.equal(await small.make(rec), null, why + ' was copied');
  }
  assert.equal(called, 0, 'sips ran');
  small.setProber(() => ({ width: 4032, height: 3024 }));   // CONTROL: a size that is fine is copied
  const ok = attachments.save('project', 'p1', { name: 'IMG_0010.heic', type: 'image/heic', bytes: heic });
  assert.ok(await small.make(ok));
  assert.equal(called, 1);
});

test('kosmos#10452: only a JPEG, PNG or HEIF by its bytes reaches sips; a TIFF named .png, or an animated PNG, never does (review 4)', async () => {
  let called = 0;
  small.setResizer((file, out) => { called += 1; fs.writeFileSync(out, TINY_JPEG); });
  small.setProber(() => ({ width: 4032, height: 3024 }));
  const tiff = attachments.save('project', 'p1', { name: 'scan.png', type: 'image/png', bytes: Buffer.concat([Buffer.from('II*\0', 'latin1'), crypto.randomBytes(small.SMALLER_OVER_BYTES + 1)]) });
  assert.equal(tiff.kind, 'image', 'premise: stored as an image by its name');
  assert.equal(small.wanted(tiff), false);
  assert.equal(await small.make(tiff), null);
  const still = png(3000, 2000);
  const at = still.indexOf('IDAT', 0, 'latin1') - 4;
  const actl = Buffer.alloc(20); actl.writeUInt32BE(8, 0); actl.write('acTL', 4, 'latin1');   // length and type; the rest is not read here
  const apng = Buffer.concat([still.subarray(0, at), actl, still.subarray(at)]);
  const rec = attachments.save('project', 'p1', { name: 'anim.png', type: 'image/png', bytes: apng });
  assert.equal(small.wanted(rec), false);
  assert.equal(called, 0, 'sips ran');
  // A text chunk that says "acTL" is not the chunk (review 6).
  const txt = Buffer.from('acTL in words', 'latin1');
  const tEXt = Buffer.concat([Buffer.alloc(4), Buffer.from('tEXt', 'latin1'), txt, Buffer.alloc(4)]); tEXt.writeUInt32BE(txt.length, 0);
  assert.equal(small.formatOf(Buffer.concat([still.subarray(0, at), tEXt, still.subarray(at)])), 'png');
  assert.equal(small.formatOf(apng), null);
  // CONTROL: the same PNG without the acTL chunk is wanted.
  assert.equal(small.wanted(attachments.save('project', 'p1', { name: 'still.png', type: 'image/png', bytes: still })), true);
  assert.equal(small.formatOf(Buffer.from('\0\0\0\x18ftypheic\0\0\0\0', 'latin1')), 'heif');
  assert.equal(small.formatOf(Buffer.from('\0\0\0\x18ftypavif\0\0\0\0', 'latin1')), null);
});

test('kosmos#10452: on a Mac the real sips -g answer is read as the size (review 4)', { skip: !ON_MAC && 'no sips here' }, async (t) => {
  const dir = fs.mkdtempSync(path.join(SANDBOX, 'probe-'));
  fs.writeFileSync(path.join(dir, 'a.png'), png(3000, 2000));
  try {
    require('node:child_process').execFileSync('/usr/bin/sips', ['-s', 'format', 'heic', path.join(dir, 'a.png'), '--out', path.join(dir, 'a.heic')], { stdio: 'ignore', timeout: 30000 });
  } catch { t.skip('this Mac cannot write HEIC (no HEVC encoder)'); return; }
  assert.deepEqual(await small.probe(path.join(dir, 'a.heic')), { width: 3000, height: 2000 });
  assert.equal(await small.probe(path.join(dir, 'missing.heic')), null);
});

test('kosmos#10452: past MAX_QUEUED copies waiting, an upload gets none at once; the queue drains and takes more (review 5)', async () => {
  let release;
  const gate = new Promise((r) => { release = r; });
  const backstop = setTimeout(() => release(), 3000);
  let ran = 0;
  try {
    small.setResizer(async (file, out) => { ran += 1; await gate; fs.writeFileSync(out, TINY_JPEG); });
    const recs = Array.from({ length: small.MAX_QUEUED + 1 }, (_, i) => attachments.save('project', 'p1', { name: 'burst' + i + '.png', type: 'image/png', bytes: png(3000, 2000) }));
    const jobs = recs.slice(0, small.MAX_QUEUED).map((r) => small.make(r));
    const t0 = Date.now();
    assert.equal(await small.make(recs[small.MAX_QUEUED]), null, 'the extra upload was queued');
    assert.ok(Date.now() - t0 < 1000);
    release();
    await Promise.all(jobs); await small.settled();
    assert.equal(ran, small.MAX_QUEUED, 'the extra upload ran sips');
    assert.ok(await small.make(recs[small.MAX_QUEUED]), 'the drained queue took no more');   // CONTROL
  } finally { clearTimeout(backstop); release(); await small.settled(); }
});

test('kosmos#10452: a non-image never gets a copy', async () => {
  useStandIn();
  const pdf = attachments.save('project', 'p1', { name: 'doc.pdf', type: 'application/pdf', bytes: Buffer.alloc(small.SMALLER_OVER_BYTES + 1, 0x41) });
  assert.equal(small.wanted(pdf), false);
  assert.equal(await small.make(pdf), null);
});

test('kosmos#10452: the upload waits for its copy only so long; a copy that lands later is still named (review 1)', { timeout: 5000 }, async () => {
  const rec = attachments.save('project', 'p1', { name: 'IMG_0005.png', type: 'image/png', bytes: png(3000, 2000) });
  let release;
  const gate = new Promise((r) => { release = r; });
  small.setWaitMs(50);
  try {
    small.setResizer(async (file, out) => { await gate; fs.writeFileSync(out, TINY_JPEG); });   // a slow sips
    const t0 = Date.now();
    const backstop = setTimeout(() => release(), 1000);   // without the wait limit, make() resolves only once released: a failure, never a hang
    assert.equal(await small.make(rec), null, 'the wait did not end on time');
    clearTimeout(backstop);
    assert.ok(Date.now() - t0 < 2000);
    assert.equal(small.smallerOf(rec), null, 'premise: no copy yet');
    release();
    small.setWaitMs();
    await small.settled();   // the slow job, now released
    assert.ok(small.smallerOf(rec), 'the copy never landed');
    assert.match(attachments.wireNote(rec), /a smaller JPEG copy/);
  } finally { release(); small.setWaitMs(); }
});

test('kosmos#10452: a header claiming a huge picture gets no copy (review 2: sips has no memory limit here)', async () => {
  let called = 0;
  small.setResizer(() => { called += 1; });
  const head = png(13, 7);
  head.writeUInt32BE(30000, 16); head.writeUInt32BE(30000, 20);   // the IHDR size; the checksum is not read here
  const rec = attachments.save('project', 'p1', { name: 'bomb.png', type: 'image/png', bytes: head });
  assert.equal(attachments.imageFacts(fs.readFileSync(rec.file)).width, 30000, 'premise: the header reads as huge');
  assert.equal(small.wanted(rec), false);
  assert.equal(await small.make(rec), null);
  assert.equal(called, 0);
});

test('kosmos#10452: a file that wants no copy is answered at once, never behind a slow copy (review 2)', async () => {
  const rec = attachments.save('project', 'p1', { name: 'IMG_0007.png', type: 'image/png', bytes: png(3000, 2000) });
  const pdf = attachments.save('project', 'p1', { name: 'notes.pdf', type: 'application/pdf', bytes: Buffer.from('%PDF-1.4') });
  let release;
  const gate = new Promise((r) => { release = r; });
  const backstop = setTimeout(() => release(), 2000);
  try {
    small.setResizer(async (file, out) => { await gate; fs.writeFileSync(out, TINY_JPEG); });
    const slow = small.make(rec);
    const t0 = Date.now();
    assert.equal(await small.make(pdf), null);
    assert.ok(Date.now() - t0 < 1000, 'the PDF waited behind the photo');
    release();
    await slow;
  } finally { clearTimeout(backstop); release(); await small.settled(); }
});

test('kosmos#10452: no copy is written into an upload taken back while sips ran (review 2)', async () => {
  const rec = attachments.save('project', 'p1', { name: 'IMG_0008.png', type: 'image/png', bytes: png(3000, 2000) });
  small.setResizer((file, out) => { fs.writeFileSync(out, TINY_JPEG); fs.rmSync(path.join(rec.dir, 'record.json')); });
  assert.equal(await small.make(rec), null);
  assert.ok(!fs.existsSync(path.join(rec.dir, small.SMALLER_NAME)));
  assert.deepEqual(fs.readdirSync(rec.dir).filter((n) => n.startsWith('.smaller')), []);
});

test('kosmos#10452: an older record stored as-is under the copy\'s names is not found as that name (reserved, review 2)', () => {
  const plant = (id, name) => {
    const dir = path.join(attachments.ROOT, 'project', 'p1', id);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, name), TINY_JPEG);
    fs.writeFileSync(path.join(dir, 'record.json'), JSON.stringify({ id, name, type: 'image/jpeg', size: 1, kind: 'image', scope: 'project', owner: 'p1' }));
    return attachments.read(id);
  };
  // CONTROL: an older record stored as-is under an ordinary dot name (safeName now strips the dot) IS found.
  assert.ok(plant('aaaaaaaaaaaaaaaaaaaaaaa1', '.photo.jpg'), 'premise: an as-is name is found');
  assert.equal(plant('aaaaaaaaaaaaaaaaaaaaaaa2', small.SMALLER_NAME), null, '.smaller.jpg was read as an upload');
  assert.equal(plant('aaaaaaaaaaaaaaaaaaaaaaa3', '.smaller-123-456.jpg'), null, 'a temporary copy was read as an upload');
});

test('kosmos#10452: a resizer that fails, or writes something that is not a JPEG, leaves no copy and the note as before', async () => {
  const rec = attachments.save('project', 'p1', { name: 'IMG_0002.png', type: 'image/png', bytes: png(3000, 2000) });
  small.setResizer(() => { throw new Error('boom'); });
  assert.equal(await small.make(rec), null);
  small.setResizer((file, out) => fs.writeFileSync(out, 'not an image'));
  assert.equal(await small.make(rec), null);
  assert.equal(small.smallerOf(rec), null);
  assert.deepEqual(fs.readdirSync(rec.dir).filter((n) => n.startsWith('.smaller')), [], 'something was left behind');
  assert.doesNotMatch(attachments.wireNote(rec), /smaller copy/);
});

test('kosmos#10452: an upload stored under the copy\'s name cannot take its place (safeName strips the dot)', () => {
  assert.notEqual(attachments.safeName(small.SMALLER_NAME), small.SMALLER_NAME);
});

test('kosmos#10452: the upload route makes the copy before it answers (source pin: the route needs a whole board)', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const at = src.indexOf("require('./engine/attachtext').render(rec)");
  assert.ok(at > -1, 'premise: the upload route renders office text first');
  const next = src.slice(at, at + 400);
  assert.match(next, /\.then\(\(\) => \(res\.destroyed \|\| \(req\.socket && req\.socket\.destroyed\) \? null : require\('\.\/engine\/attachsmall'\)\.make\(rec\)\.catch\(\(\) => null\)\)\)\s*\n\s*\.then\(\(\) => \{/);
});
