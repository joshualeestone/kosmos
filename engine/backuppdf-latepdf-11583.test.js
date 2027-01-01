'use strict';
require('../test-support/tmpscope');
/* kosmos#11583: a PDF whose header starts more than 1,024 bytes in gets a second look from the PDF reader. A key the
   reader finds refuses the file; since kosmos#12113 so does any answer but not a PDF (see that card's test file).
   Made-up values only. */
const test = require('node:test');
const assert = require('node:assert');
const zlib = require('node:zlib');
const bs = require('./backupscan');
const bp = require('./backuppdf');

const GH = 'ghp_' + 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8';
const scan = (buf, name = 'Files/report.pdf') => bs.scanFile(name, buf);
const words = (t) => `BT /F1 12 Tf 72 720 Td (${t}) Tj ET`;
function onePage(text, version = '1.7') {
  const content = zlib.deflateSync(Buffer.from(words(text), 'latin1'));
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    null,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'];
  const parts = [Buffer.from(`%PDF-${version}\n`, 'latin1')];
  objs.forEach((o, k) => parts.push(o === null
    ? Buffer.concat([Buffer.from(`4 0 obj\n<< /Filter /FlateDecode /Length ${content.length} >>\nstream\n`, 'latin1'), content, Buffer.from('\nendstream\nendobj\n', 'latin1')])
    : Buffer.from(`${k + 1} 0 obj\n${o}\nendobj\n`, 'latin1')));
  parts.push(Buffer.from('trailer\n<< /Size 6 /Root 1 0 R >>\n%%EOF\n', 'latin1'));
  return Buffer.concat(parts);
}
const junk = (n) => Buffer.from('x'.repeat(n), 'latin1');
function refused(r, why, label) { assert.equal(r.action, 'skip', label + ' ' + JSON.stringify(r)); assert.equal(r.why, why, String(label)); }
function taken(r, buf, label) {
  assert.equal(r.action, 'store', label + ' ' + JSON.stringify(r));
  assert.ok(r.data.equals(buf), label + ': taken byte for byte');
}

test('#11583: laterHeaders lists versioned headers from byte 1,024 on, the first LATE_TRIES of them', () => {
  assert.deepEqual(bp.laterHeaders(Buffer.concat([junk(1024), Buffer.from('%PDF-1.4\n')])), [1024], 'the first place past the window');
  assert.deepEqual(bp.laterHeaders(Buffer.concat([junk(1023), Buffer.from('%PDF-1.4\n')])), [], 'inside the window: the window test has it');
  assert.equal(bp.pdfHeaderAt(Buffer.concat([junk(1023), Buffer.from('%PDF-1.4\n')])), 1023, 'CONTROL: and it does');
  assert.deepEqual(bp.laterHeaders(Buffer.concat([junk(2000), Buffer.from('%PDF-2.0\n')])), [2000]);
  assert.deepEqual(bp.laterHeaders(Buffer.concat([junk(2000), Buffer.from("const h = '%PDF-';")])), [], 'a mention without a version is not a header');
  assert.deepEqual(bp.laterHeaders(Buffer.concat([junk(2000), Buffer.from('%PDF-3.0 %PDF-1.')])), [], 'nor is another version or a cut one');
  const many = Buffer.concat([junk(1100), Buffer.from(Array.from({ length: 20 }, () => '%PDF-1.4').join(' '))]);
  assert.equal(bp.LATE_TRIES, 16);
  assert.deepEqual(bp.laterHeaders(many), Array.from({ length: 16 }, (_, k) => 1100 + 9 * k), 'stops at LATE_TRIES');
  assert.deepEqual(bp.laterHeaders(Buffer.concat([junk(200), Buffer.from('%PDF-1.4 %PDF-1.5')]), 201), [209], 'from a given byte');
  assert.deepEqual(bp.laterHeaders(Buffer.from('%PDF-1.4'), 0), [0]);
  // A negative start would count from the end in indexOf: -18 here would reach the header at byte 0.
  assert.deepEqual(bp.laterHeaders(Buffer.concat([Buffer.from('%PDF-1.4'), junk(10)]), -18), [], 'a bad start lists nothing');
  assert.deepEqual(bp.laterHeaders(Buffer.concat([Buffer.from('%PDF-1.4'), junk(10)]), 0), [0], 'CONTROL: from byte 0 it is found');
  assert.deepEqual(bp.laterHeaders('%PDF-1.4'), [], 'only bytes');
  assert.deepEqual(bp.laterHeaders(Buffer.alloc(0)), []);
});

test('#11583: a PDF with more than 1,024 bytes before its header and a key in a compressed stream is refused (CONTROL: clean twin taken)', () => {
  for (const n of [1024, 1025, 2000, 100000]) {
    refused(scan(Buffer.concat([junk(n), onePage('Access: ' + GH)])), bp.WHY.secret, n);
    const ok = Buffer.concat([junk(n), onePage('Quarterly figures for the spring catalogue')]);
    taken(scan(ok), ok, n);
  }
  // CONTROL: inside the window the same file is refused by the full reader, as #10795 made it
  refused(scan(Buffer.concat([junk(1023), onePage('Access: ' + GH)])), bp.WHY.secret, 1023);
  // CONTROL: the same key written as plain text is masked by the plain scan, so a refusal above is the reader's
  const plain = scan(Buffer.concat([junk(2000), Buffer.from('Access: ' + GH + '\n')]), 'Files/notes.txt');
  assert.equal(plain.action, 'store', JSON.stringify(plain));
  assert.ok(!plain.data.toString('latin1').includes(GH));
});

test('#11583: the second look does not depend on the name: a late PDF called anything is read the same way', () => {
  const bad = Buffer.concat([junk(1500), onePage('Access: ' + GH)]);
  for (const name of ['Files/report.pdf', 'Files/saved-response.bin', 'Files/noext']) refused(scan(bad, name), bp.WHY.secret, name);
});

test('#11583: a key behind a header mention past the window is still found at the real header', () => {
  // The mention is followed by a line of words: from '%' to the end of its line is a PDF comment, so a mention alone on
  // its line would let the reader walk on into the real PDF from the mention, and this would not test the second try.
  const note = Buffer.concat([junk(1100), Buffer.from('this mentions %PDF-1.7 in words\nand goes on in words\n', 'latin1')]);
  assert.equal(bp.pdfScan(Buffer.concat([note, onePage('Access: ' + GH)]), () => true, () => false, 1114).why, bp.WHY.notPdf,
    'CONTROL: from the mention the reader finds no PDF');
  const r0 = scan(Buffer.concat([note, Buffer.from('\n')]), 'Files/notes.txt');
  assert.equal(r0.action, 'store', 'CONTROL: the mention alone is text ' + JSON.stringify(r0));
  refused(scan(Buffer.concat([note, onePage('Access: ' + GH)])), bp.WHY.secret, 'mention, then a PDF');
});

test('#12113 (was #11583): two PDFs past the window: the first, with bytes after it, refuses the file as damaged', () => {
  const clean = onePage('Quarterly figures for the spring catalogue');
  const two = Buffer.concat([junk(1500), clean, junk(300), onePage('Access: ' + GH)]);
  const second = 1500 + clean.length + 300;
  assert.deepEqual(bp.laterHeaders(two), [1500, second]);
  assert.notEqual(bp.pdfScan(two, () => true, () => false, 1500).why, bp.WHY.secret, 'CONTROL: the first walk alone does not find it');
  // kosmos#12113: the first PDF has bytes after it, so it answers damaged and that refuses the file before the second is read.
  refused(scan(two), bp.WHY.lateDamaged, 'two PDFs');
});

test('#12113 (was #11583): past the window a damaged PDF is refused too: bytes after a real PDF would otherwise hide its streams', () => {
  // A late PDF followed by bytes that are not PDF syntax: the reader calls it damaged. #11583 let this go on as other
  // bytes; kosmos#12113 refuses it, because the same tail after a PDF with a key in a compressed stream hid the key.
  const tail = Buffer.concat([Buffer.alloc(31), Buffer.from('rsrc fork bytes', 'latin1'), Buffer.alloc(60, 7)]);
  const late = Buffer.concat([junk(2000), onePage('Quarterly figures'), tail]);
  assert.equal(bp.pdfScan(late, () => true, () => false, 2000).why, bp.WHY.damaged, 'CONTROL: the reader calls it damaged');
  refused(scan(late), bp.WHY.lateDamaged, 'past the window');
  refused(scan(Buffer.concat([junk(100), onePage('Quarterly figures'), tail])), bp.WHY.damaged, 'inside the window');
});

test('#11583: pdfScan with a header position that is not a header there answers not a PDF', () => {
  const buf = Buffer.concat([junk(2000), onePage('Access: ' + GH)]);
  assert.equal(bp.pdfScan(buf, () => true, () => false, 1999).why, bp.WHY.notPdf, 'one byte early');
  // A negative position (which subarray counts from the end) and a fraction (which it cuts down) both point at the real
  // header's bytes; the checks in scan keep such a position from reaching the walk. Measured: without the checks the walk
  // still finds no object and answers the same, so these assert the answer, not which line gives it.
  assert.equal(bp.pdfScan(buf, () => true, () => false, -(buf.length - 2000)).why, bp.WHY.notPdf, 'negative');
  assert.equal(bp.pdfScan(buf, () => true, () => false, 2000.5).why, bp.WHY.notPdf, 'a fraction');
  const obj = buf.indexOf('1 0 obj', 2000, 'latin1');
  assert.equal(bp.pdfScan(buf, () => true, () => false, obj).why, bp.WHY.notPdf, 'at the first object, where the walk would find the key');
  assert.equal(bp.pdfScan(buf, () => true, () => false, 2000).why, bp.WHY.secret, 'CONTROL: at the header');
  assert.equal(bp.pdfScan(buf, () => true, () => false).why, bp.WHY.notPdf, 'CONTROL: left out, the window test decides');
});

/* ---------- review 1 ---------- */

test('#11583 review 1: a header mention inside the window does not turn the second look off', () => {
  const lead = Buffer.concat([junk(200), Buffer.from('this mentions %PDF-1.7 in words\nand goes on in words\n', 'latin1'), junk(1500)]);
  assert.equal(bp.pdfHeaderAt(lead), 214, 'CONTROL: the window finds the mention');
  refused(scan(Buffer.concat([lead, onePage('Access: ' + GH)])), bp.WHY.secret, 'mention in the window, PDF past it');
  const ok = Buffer.concat([lead, onePage('Quarterly figures')]);
  taken(scan(ok), ok, 'clean twin');
});

test('#11583 review 1: earlier mentions do not use up the tries before the one with a key (clean PDFs before it refuse as damaged since #12113)', () => {
  const mention = Buffer.from('a note on %PDF-1.4 in words\nmore words\n', 'latin1');
  const clean = onePage('Quarterly figures');
  for (const [label, before, why] of [['four mentions', [mention, mention, mention, mention], bp.WHY.secret], ['four clean PDFs', [clean, clean, clean, clean], bp.WHY.lateDamaged]]) {
    const buf = Buffer.concat([junk(1100), ...before.flatMap((b) => [b, junk(50)]), onePage('Access: ' + GH)]);
    assert.equal(bp.laterHeaders(buf).length, 5, label);
    // kosmos#12113: the reader calls a clean PDF with bytes after it damaged, which refuses (said as lateDamaged); mentions
    // still go on to the key.
    refused(scan(buf), why, label);
  }
});

test('#11583 review 1: the reader reads only from the header on, so a long prefix does not stop it before the streams', () => {
  const big = Buffer.concat([Buffer.from('plain words\n'.repeat(450000), 'latin1'), onePage('Access: ' + GH)]);
  assert.ok(big.length > 5e6);
  refused(scan(big, 'Files/saved.bin'), bp.WHY.secret, 'five MB of text, then the PDF');
});

test('#11583 review 1: the bytes before a late header are judged as other bytes only: a clean late PDF adds nothing', () => {
  const run = 'Zq8vR2mXk4Lp9Tn1Ws6Yb3Hc7Jd5Fg0QaE';  // made up, shaped like a random token
  for (const lead of [Buffer.from('notes ' + run + '\n' + 'x'.repeat(2000) + '\n', 'latin1'), junk(2000)]) {
    const buf = Buffer.concat([lead, onePage('Quarterly figures')]);
    // the twin: the same bytes with the header spoiled, which is how main read this file (as other bytes)
    const twin = Buffer.from(buf); twin.write('%PDX', lead.length, 'latin1');
    const r = scan(buf, 'Files/saved.bin'), t = scan(twin, 'Files/saved.bin');
    assert.equal(r.action, t.action, JSON.stringify([r, t]));
    assert.equal(r.why, t.why);
  }
  // CONTROL: the same comparison with a key in the PDF differs (the PDF refuses, its spoiled twin is taken)
  const bad = Buffer.concat([junk(2000), onePage('Access: ' + GH)]);
  const badTwin = Buffer.from(bad); badTwin.write('%PDX', 2000, 'latin1');
  refused(scan(bad), bp.WHY.secret, 'with the key');
  assert.equal(scan(badTwin).action, 'store', 'its twin, read as other bytes, is taken: the gap this card closes');
});

/* ---------- review 2 ---------- */

test('#11583 review 2: a mention near the start, then a real PDF still inside the window: the key is found', () => {
  const lead = Buffer.from('see %PDF-1.4 here\nand words after it\n', 'latin1');
  const buf = Buffer.concat([lead, junk(300), onePage('Access: ' + GH)]);
  const real = lead.length + 300;
  assert.ok(real < 1024);
  assert.equal(bp.pdfHeaderAt(buf), 4, 'CONTROL: the window stops at the mention');
  assert.deepEqual(bp.laterHeaders(buf), [], 'CONTROL: the default start (the end of the window) would miss it');
  assert.deepEqual(bp.laterHeaders(buf, 5), [real]);
  refused(scan(buf), bp.WHY.secret, 'mention, then a PDF inside the window');
});

test('#11583 review 2: accepted: PDF syntax past the window holding a plain key is refused, where main masked it as text', () => {
  const frag = '%PDF-1.4\n1 0 obj\n<< /Title (' + GH + ') >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n';
  const buf = Buffer.concat([junk(2000), Buffer.from(frag, 'latin1')]);
  refused(scan(buf, 'Files/x.txt'), bp.WHY.secret, 'a PDF-shaped fragment with objects and a trailer');
  const twin = Buffer.from(buf); twin.write('%PDX', 2000, 'latin1');
  const t = scan(twin, 'Files/x.txt');
  assert.equal(t.action, 'store', 'CONTROL: as main read it (header spoiled), the key is masked and the file taken');
  assert.ok(!t.data.toString('latin1').includes(GH));
});
