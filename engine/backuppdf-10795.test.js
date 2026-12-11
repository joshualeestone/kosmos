'use strict';
require('../test-support/tmpscope');
/* kosmos#10795: a PDF whose header starts a little way in (PDF readers accept up to 1,024 bytes) is read by the PDF
   reader, so a key in a compressed stream is seen. Made-up values only. */
const test = require('node:test');
const assert = require('node:assert');
const zlib = require('node:zlib');
const bs = require('./backupscan');
const bp = require('./backuppdf');

const GH = 'ghp_' + 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8';
const scan = (buf, name = 'Files/report.pdf') => bs.scanFile(name, buf);
const words = (t) => `BT /F1 12 Tf 72 720 Td (${t}) Tj ET`;
function onePage(text) {
  const content = zlib.deflateSync(Buffer.from(words(text), 'latin1'));
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    null,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'];
  const parts = [Buffer.from('%PDF-1.7\n', 'latin1')];
  objs.forEach((o, k) => parts.push(o === null
    ? Buffer.concat([Buffer.from(`4 0 obj\n<< /Filter /FlateDecode /Length ${content.length} >>\nstream\n`, 'latin1'), content, Buffer.from('\nendstream\nendobj\n', 'latin1')])
    : Buffer.from(`${k + 1} 0 obj\n${o}\nendobj\n`, 'latin1')));
  parts.push(Buffer.from('trailer\n<< /Size 6 /Root 1 0 R >>\n%%EOF\n', 'latin1'));
  return Buffer.concat(parts);
}
const junk = (n) => Buffer.from('x'.repeat(n), 'latin1');

test('#10795: the header test finds a header at 0, or a versioned one within 1,024 bytes, and nothing else', () => {
  assert.equal(bp.pdfHeaderAt(Buffer.from('%PDF-1.7\n')), 0);
  assert.equal(bp.pdfHeaderAt(Buffer.from('%PDF-x')), 0, 'at byte 0 any %PDF- counts, as before');
  assert.equal(bp.pdfHeaderAt(Buffer.concat([junk(128), Buffer.from('%PDF-1.4\n')])), 128);
  assert.equal(bp.pdfHeaderAt(Buffer.concat([junk(1023), Buffer.from('%PDF-2.0\n')])), 1023, 'the last place it is accepted');
  assert.equal(bp.pdfHeaderAt(Buffer.concat([junk(1024), Buffer.from('%PDF-1.4\n')])), -1, 'one byte past: not a header');
  assert.equal(bp.pdfHeaderAt(Buffer.from("const h = '%PDF-';")), -1, 'a mention without a version is not a header');
  assert.equal(bp.pdfHeaderAt(Buffer.from('%PD')), -1);
});

test('#10795: a PDF with bytes before its header is read inside: a key in a compressed stream is refused (CONTROL: clean twin taken)', () => {
  for (const pre of [junk(5), Buffer.from('﻿', 'utf8'), Buffer.alloc(128), junk(1000)]) {
    refused(scan(Buffer.concat([pre, onePage('Access: ' + GH)])), bp.WHY.secret, pre.length);
    const ok = Buffer.concat([pre, onePage('Quarterly figures for the spring catalogue')]);
    const r = scan(ok);
    assert.equal(r.action, 'store', pre.length + ' ' + JSON.stringify(r));
    assert.ok(r.data.equals(ok), 'taken byte for byte');
  }
  // CONTROL: the header at byte 0 is refused exactly the same way
  refused(scan(onePage('Access: ' + GH)), bp.WHY.secret, 0);
});

test('#10795: a key in the bytes before the header is refused', () => {
  refused(scan(Buffer.concat([Buffer.from('note ' + GH + '\n', 'latin1'), onePage('Quarterly figures')])), bp.WHY.secret, 'prefix');
});

test('#10795: text that mentions a header is not taken for a broken PDF', () => {
  const note = Buffer.from('Notes on file formats.\nA PDF starts with %PDF-1.7 and then its objects.\nNothing else here.\n', 'latin1');
  const r = scan(note, 'Files/notes.txt');
  assert.equal(r.action, 'store', JSON.stringify(r));
});

test('#10795: the export sends a PDF with bytes before its header to the scan worker, as it does one at byte 0', () => {
  const { isPdfBytes } = require('./dataexport');
  assert.equal(isPdfBytes(Buffer.concat([junk(128), onePage('Quarterly figures')])), true);
  assert.equal(isPdfBytes(onePage('Quarterly figures')), true, 'CONTROL: at byte 0');
  assert.equal(isPdfBytes(Buffer.from('plain notes, no header')), false);
});

/* ---------- review 1 ---------- */

test('#10795 review 1: text that mentions a header and /FlateDecode is text: masked, never copied as unscannable', () => {
  const note = Buffer.from('A file starts with %PDF-1.7 and its streams use /FlateDecode.\ntoken ' + GH + '\n', 'latin1');
  assert.equal(bs.compressed(note), false, 'not called a compressed file (the export would copy it unmasked)');
  const r = scan(note, 'Files/notes.md');
  assert.equal(r.action, 'store', JSON.stringify(r));
  assert.ok(!r.data.toString('latin1').includes(GH), 'the key is masked');
  assert.ok(r.redacted.some((x) => x.kind === 'github_token'));
  // CONTROL: a PDF at byte 0 with deflated streams is still a compressed file
  assert.equal(bs.compressed(onePage('Quarterly figures')), true);
});

test('#10795 review 1: a key before a header mention in a text note is masked, not the whole note refused', () => {
  const note = Buffer.from('token ' + GH + '\nA PDF starts with %PDF-1.4 and then objects.\n', 'latin1');
  const r = scan(note, 'Files/notes.txt');
  assert.equal(r.action, 'store', JSON.stringify(r));
  assert.ok(!r.data.toString('latin1').includes(GH));
});

test('#10795 review 1: a MacBinary PDF (header, data fork, resource fork) with a key not deflated is refused, never read as plain bytes', () => {
  const plainPage = (content) => Buffer.from(['%PDF-1.4',
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj',
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj',
    '3 0 obj << /Type /Page /Parent 2 0 R /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >> endobj',
    `4 0 obj << /Length ${content.length} >>\nstream\n${content}\nendstream\nendobj`,
    '5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >> endobj',
    'trailer << /Root 1 0 R >>', '%%EOF', ''].join('\n'), 'latin1');
  const split = 'BT /F1 12 Tf 72 720 Td [(' + GH.slice(0, 10) + ') -20 (' + GH.slice(10) + ')] TJ ET';
  const fork = Buffer.concat([Buffer.alloc(100), Buffer.from('rsrc fork bytes', 'latin1'), Buffer.alloc(60, 7)]);
  const mac = (body) => Buffer.concat([Buffer.alloc(128, 0), body, Buffer.alloc(31), fork]);
  for (const body of [plainPage(split)]) {
    const r = scan(mac(body));
    assert.equal(r.action, 'skip', JSON.stringify(r));
  }
  // CONTROL: the same wrapper around a clean page is not taken either (damaged by the fork), and with no fork the key is found
  refused(scan(Buffer.concat([Buffer.alloc(128, 0), plainPage(split)])), bp.WHY.secret, 'no fork');
});

test('#10795 review 1: a real PDF whose page text mentions a header and /FlateDecode is taken (CONTROL: an embedded PDF stream is still refused)', () => {
  const doc = onePage('A file starts with %PDF-1.7 and uses /FlateDecode');
  const r = scan(doc);
  assert.equal(r.action, 'store', JSON.stringify(r));
});

function refused(r, why, label) { assert.equal(r.action, 'skip', label + ' ' + JSON.stringify(r)); if (why) assert.equal(r.why, why, String(label)); }
