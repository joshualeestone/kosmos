/**
 * kosmos#12108: binaryClean took a binary file's printable runs with match(/[\x20-\x7e\t]{8,}/g), which overflows
 * V8's regex stack on one run of 8 MiB or more (the file was refused by an exception, at a length that depends on V8).
 * Runs are now matched as {8} followed by *, and a raw printable run longer than 4 MiB throws RUN_TOO_LONG before
 * mask() sees it, which every caller reports as not checked, as it did the overflow.
 */
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
const test = require('node:test');
const assert = require('node:assert/strict');
const bs = require('./backupscan');

const MIB = 1024 * 1024;
const text = (len) => Buffer.from('word '.repeat(Math.ceil(len / 5)).slice(0, len));
const run = (len) => Buffer.concat([Buffer.from([0]), text(len)]);
const TOO_LONG = { code: 'RUN_TOO_LONG' };
const WAV = Buffer.concat([Buffer.from('RIFF'), Buffer.from([0, 0, 0, 0]), Buffer.from('WAVEfmt '), Buffer.alloc(16)]);

// binaryClean is called directly: scanFile turns an exception into a refusal, so only a direct call shows which.
test('#12108 one 9 MiB run throws RUN_TOO_LONG (not a regex overflow), and scanFile reports it as not checked', () => {
  const file = run(9 * MIB);
  assert.throws(() => bs.binaryClean(file), TOO_LONG);
  assert.deepEqual(bs.scanFile('agents/a/min.bin', file), { action: 'skip', why: 'could not be checked' });
});

test('#12108 a clean run of exactly 4 MiB is checked and stored; one byte longer throws', () => {
  assert.equal(bs.binaryClean(run(4 * MIB)), true);
  assert.throws(() => bs.binaryClean(run(4 * MIB + 1)), TOO_LONG);
});

test('#12108 the joined view is not capped: 3 MiB + lone byte + 3 MiB joins into one 6 MiB run, checked as on main', () => {
  const half = text(3 * MIB);
  assert.equal(bs.binaryClean(Buffer.concat([Buffer.from([0]), half, Buffer.from([1]), half])), true);
});

test('#12108 6 MiB of short lines after a NUL is checked and stored, as on main', () => {
  const lines = Buffer.from(('word '.repeat(15) + 'end\n').repeat(Math.ceil((6 * MIB) / 79)));
  assert.equal(bs.binaryClean(Buffer.concat([Buffer.from([0]), lines])), true);
});

test('#12108 the cap applies to the plain runs view alone (a media file, where the joined view does not run)', () => {
  assert.throws(() => bs.binaryClean(Buffer.concat([WAV, Buffer.from([0x80, 0x80]), text(4 * MIB + 1)])), TOO_LONG);
  assert.equal(bs.binaryClean(Buffer.concat([WAV, Buffer.from([0x80, 0x80]), text(4 * MIB)])), true, 'CONTROL: exactly 4 MiB');
});

// The minimum run length, through the product code: a known key cut into 8-character pieces by two-byte gaps (never
// lone, so never joined) is found only because each 8-character run is kept; 7-character pieces are not (control).
const KEY = 'sk-ant-api03-' + 'a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6q7r8s9t0';
const cut = (n) => KEY.match(new RegExp(`.{1,${n}}`, 'g'));
const gapped = (parts) => Buffer.concat(parts.flatMap((p, i) => (i ? [Buffer.from([1, 1]), p] : [p])));
test('#12108 runs of exactly 8 are kept by the plain runs view (a media file, where the joined view does not run)', () => {
  const at = (n) => Buffer.concat([WAV, Buffer.from([0, 0]), gapped(cut(n).map((p) => Buffer.from(p))), Buffer.from([0, 0])]);
  assert.equal(bs.binaryClean(at(8)), false, '8-character pieces found, not a throw');
  assert.equal(bs.scanFile('agents/a/k.wav', at(8)).action, 'skip', '8-character pieces');
  assert.equal(bs.scanFile('agents/a/k.wav', at(7)).action, 'store', 'CONTROL: 7-character pieces are below the minimum');
});

test('#12108 runs of exactly 8 are kept by the joined view (4 + lone byte + 4, which only it assembles)', () => {
  const lone = (n) => cut(n).map((p) => (p.length > n / 2 ? Buffer.concat([Buffer.from(p.slice(0, Math.floor(n / 2))), Buffer.from([1]), Buffer.from(p.slice(Math.floor(n / 2)))]) : Buffer.from(p)));
  const at = (n) => Buffer.concat([Buffer.from([0, 0]), gapped(lone(n)), Buffer.from([0, 0])]);
  assert.equal(bs.binaryClean(at(8)), false, 'found, not a throw');
  assert.equal(bs.scanFile('agents/a/k.bin', at(8)).action, 'skip');
  assert.equal(bs.scanFile('agents/a/k.bin', at(7)).action, 'store', 'CONTROL: 3 + lone byte + 4 is below the minimum');
});

test('#12108 the cap applies to the NUL-removed view too: NUL-separated records join into one run (main overflowed there as well)', () => {
  const rec = (n) => Buffer.concat(Array.from({ length: n }, () => Buffer.from('word '.repeat(15) + '\0')));
  assert.throws(() => bs.binaryClean(Buffer.concat([Buffer.from([0]), rec(Math.ceil((4 * MIB + 1) / 75))])), TOO_LONG);
  assert.equal(bs.binaryClean(Buffer.concat([Buffer.from([0]), rec(Math.floor((4 * MIB) / 75))])), true, 'CONTROL: under 4 MiB joined');
});

// A PDF past the 1,024-byte window gets a second look for keys (kosmos#11583). An image too long to check stops that
// read, so a key in a later image would never be read, and the plain-bytes scan cannot see inside the compressed
// streams: the file is refused as not checked instead.
const zlib = require('node:zlib');
function latePdf(imageLen) {
  const GH = 'ghp_' + 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8';
  const px = Buffer.concat([Buffer.from([0]), text(imageLen)]);
  const px2 = Buffer.concat([Buffer.from([0, 0]), Buffer.from('Access: ' + GH), Buffer.from([0, 0])]);
  const img = (p) => `/Type /XObject /Subtype /Image /Width 1 /Height ${p.length} /ColorSpace /DeviceGray /BitsPerComponent 8`;
  const st = (n, dict, raw) => { const body = zlib.deflateSync(raw); return Buffer.concat([Buffer.from(`${n} 0 obj\n<< ${dict} /Filter /FlateDecode /Length ${body.length} >>\nstream\n`, 'latin1'), body, Buffer.from('\nendstream\nendobj\n', 'latin1')]); };
  const ob = (n, o) => Buffer.from(`${n} 0 obj\n${o}\nendobj\n`, 'latin1');
  const page = (n, im, c) => ob(n, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /XObject << /${im} >> >> /Contents ${c} 0 R >>`);
  // The padding comment keeps the reader's decode budget (100 times the file) above the image's size.
  return Buffer.concat([Buffer.from('x'.repeat(2000)), Buffer.from('%PDF-1.7\n%' + 'x'.repeat(80000) + '\n', 'latin1'),
    ob(1, '<< /Type /Catalog /Pages 2 0 R >>'), ob(2, '<< /Type /Pages /Kids [3 0 R 7 0 R] /Count 2 >>'),
    page(3, 'Im1 6 0 R', 4), st(6, img(px), px), st(4, '', Buffer.from('q 1 0 0 1 0 0 cm /Im1 Do Q')),
    page(7, 'Im2 9 0 R', 8), st(8, '', Buffer.from('q 1 0 0 1 0 0 cm /Im2 Do Q')), st(9, img(px2), px2),
    Buffer.from('trailer\n<< /Size 10 /Root 1 0 R >>\n%%EOF\n', 'latin1')]);
}

test('#12108 a late PDF whose first image is too long to check is refused, not passed to the plain-bytes scan', () => {
  assert.deepEqual(bs.scanFile('agents/a/bundle.bin', latePdf(4 * MIB + 1)), { action: 'skip', why: 'could not be checked' });
  assert.equal(bs.scanFile('agents/a/bundle.bin', latePdf(4 * MIB)).why, require('./backuppdf').WHY.secret, 'CONTROL: at the cap the key in the next image is found');
});
