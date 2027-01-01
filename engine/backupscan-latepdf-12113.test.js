'use strict';
require('../test-support/tmpscope');
/* kosmos#12113: a PDF whose header starts more than 1,024 bytes in gets the kosmos#11583 second look. A real PDF there
   that the reader could not check all of is refused, not left to the plain-bytes scan, which cannot read inside its
   compressed streams. Only not a PDF (text that mentions a header) goes on as other bytes. Made-up values only. */
const test = require('node:test');
const assert = require('node:assert');
const zlib = require('node:zlib');
const bs = require('./backupscan');
const bp = require('./backuppdf');

const GH = 'ghp_' + 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8';
const scan = (buf, name = 'Files/report.pdf') => bs.scanFile(name, buf);
const words = (t) => Buffer.from(`BT /F1 12 Tf 72 720 Td (${t}) Tj ET`, 'utf8');
/* One page with one Flate content stream. font: false leaves the page with no font resource, so the reader cannot
   read its text back (WHY.fontText). */
function onePage(text, { font = true } = {}) {
  const content = zlib.deflateSync(words(text));
  const res = font ? '<< /Font << /F1 5 0 R >> >>' : '<< >>';
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources ${res} /Contents 4 0 R >>`,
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
function refused(r, why, label) { assert.equal(r.action, 'skip', label + ' ' + JSON.stringify(r)); assert.equal(r.why, why, String(label)); }

test('#12113: a late PDF whose text cannot be read back is refused, key or not (CONTROL: the reader says so; at byte 0 it is refused)', () => {
  for (const n of [1024, 2000, 100000]) {
    for (const text of ['Access: ' + GH, 'Quarterly figures']) {
      const p = onePage(text, { font: false });
      assert.equal(bp.pdfScan(p, bs.binaryClean, () => false).why, bp.WHY.fontText, 'CONTROL: the reader cannot read this text back');
      refused(scan(Buffer.concat([junk(n), p])), bp.WHY.fontText, `${n} ${text}`);
      refused(scan(p), bp.WHY.fontText, `CONTROL: at byte 0, ${text}`);
    }
  }
});

test('#12113: a late PDF with a part that could not be fully checked is refused', () => {
  const p = onePage('Access: \u2022\u2022\u2022\u2022');   // secretmask's own placeholder, which the reader does not trust
  assert.equal(bp.pdfScan(p, bs.binaryClean, () => false).why, bp.WHY.unchecked, 'CONTROL: the reader answers unchecked');
  refused(scan(Buffer.concat([junk(2000), p])), bp.WHY.unchecked, 'late');
});

test('#12113: the key case is unchanged, and a readable clean late PDF is still taken', () => {
  refused(scan(Buffer.concat([junk(2000), onePage('Access: ' + GH)])), bp.WHY.secret, 'readable text with a key');
  const ok = Buffer.concat([junk(2000), onePage('Quarterly figures')]);
  const r = scan(ok);
  assert.equal(r.action, 'store', JSON.stringify(r));
  assert.ok(r.data.equals(ok), 'taken byte for byte');
});

test('#12113: text that only mentions a PDF header past the window still goes on as other bytes (#11583 intent)', () => {
  const buf = Buffer.concat([junk(2000), Buffer.from('\nThe export writes %PDF-1.4 at the top of each file, then the pages.\n', 'latin1')]);
  const at = buf.indexOf('%PDF-1.4', 0, 'latin1');
  assert.deepEqual(bp.laterHeaders(buf), [at], 'CONTROL: the mention is a later header');
  assert.equal(bp.pdfScan(buf.subarray(at), bs.binaryClean, () => false, 0).why, bp.WHY.notPdf, 'CONTROL: the reader says it is not a PDF');
  const r = scan(buf, 'Files/notes.txt');
  assert.equal(r.action, 'store', JSON.stringify(r));
});

test('#12113 review 1: bytes after a late PDF do not let its key through (a tar member, a text line, a cut file)', () => {
  const tail = Buffer.from('\0\0\0\0next-member.txt hello world\n', 'latin1');
  const key = onePage('Access: ' + GH), unreadable = onePage('Access: ' + GH, { font: false });
  for (const [p, label] of [[key, 'readable key'], [unreadable, 'text it cannot read back']]) {
    refused(scan(Buffer.concat([junk(2000), p, tail])), bp.WHY.lateDamaged, label + ', then a tail');
    refused(scan(Buffer.concat([junk(2000), p])), p === key ? bp.WHY.secret : bp.WHY.fontText, 'CONTROL: without the tail, ' + label);
  }
  const cut = Buffer.concat([junk(2000), key.subarray(0, key.length - 40)]);
  assert.equal(scan(cut).action, 'skip', 'a cut late PDF ' + JSON.stringify(scan(cut)));
});

test('#12113 review 1: a mention followed by more text, lines or PDF-looking words still goes on as other bytes', () => {
  for (const t of ['\nsee %PDF-1.4 then more words\nand another line\n', '\n%PDF-1.4\nnotes about the format, then 12 0 R words\n']) {
    const buf = Buffer.concat([junk(2000), Buffer.from(t, 'latin1')]);
    const r = scan(buf, 'Files/notes.txt');
    assert.equal(r.action, 'store', JSON.stringify([t, r]));
  }
});

test('#12113 review 2: prose that starts with "xref" or "trailer" after a late header is a mention, not a damaged PDF', () => {
  for (const t of ['\n%PDF-1.4\nxref tables are described below\n', '\n%PDF-1.4\ntrailer is the last part of the file\n']) {
    const buf = Buffer.concat([junk(2000), Buffer.from(t, 'latin1')]);
    const at = buf.indexOf('%PDF-1.4', 0, 'latin1');
    assert.equal(bp.pdfScan(buf.subarray(at - 1), bs.binaryClean, () => false, 1).why, bp.WHY.notPdf, 'the reader says not a PDF ' + JSON.stringify(t));
    const r = scan(buf, 'Files/notes.txt');
    assert.equal(r.action, 'store', JSON.stringify([t, r]));
    // CONTROL: the same lines at byte 0 are a damaged PDF, so the rule only loosens for a header further in.
    assert.equal(bp.pdfScan(Buffer.from(t.slice(1), 'latin1'), bs.binaryClean, () => false).why, bp.WHY.damaged, 'CONTROL at byte 0 ' + JSON.stringify(t));
  }
});

test('#12113 review 2: a broken trailer or xref after a late PDF object is still refused as damaged', () => {
  const obj = '\n%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n';
  for (const t of [obj + 'trailer is the last part\n', obj + 'xref tables are described below\n']) {
    refused(scan(Buffer.concat([junk(2000), Buffer.from(t, 'latin1')]), 'Files/notes.txt'), bp.WHY.lateDamaged, JSON.stringify(t));
  }
});

test('#12113 review 3: a note that quotes a whole PDF object past the window is refused, and says it holds a PDF', () => {
  const note = Buffer.concat([junk(2000), Buffer.from('\n```\n%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n```\nmore notes\n', 'latin1')]);
  refused(scan(note, 'Files/notes.md'), bp.WHY.lateDamaged, 'quoted object');
  // CONTROL: the same words with no object line are a mention and are stored.
  const mention = Buffer.concat([junk(2000), Buffer.from('\n```\n%PDF-1.4\nthe header line\n```\nmore notes\n', 'latin1')]);
  assert.equal(scan(mention, 'Files/notes.md').action, 'store');
  // CONTROL: a damaged PDF inside the window keeps the plain damaged reason.
  refused(scan(Buffer.concat([junk(100), onePage('Quarterly figures'), Buffer.from('\0\0tail', 'latin1')])), bp.WHY.damaged, 'inside the window');
});

test('#12113 review 4: inside the window a bad xref or trailer line before the first object is still damaged, as on main', () => {
  const key = onePage('Access: ' + GH);
  for (const line of ['xref\nfoo\n', 'trailer\nfoo\n']) {
    const p = Buffer.concat([Buffer.from('%PDF-1.7\n' + line, 'latin1'), key.subarray(key.indexOf('1 0 obj'))]);
    refused(scan(Buffer.concat([junk(100), p])), bp.WHY.damaged, 'in the window, ' + JSON.stringify(line));
    // CONTROL: past the window the same line is a mention (the second look is looser by design).
    assert.equal(bp.pdfScan(Buffer.concat([junk(2000), p]).subarray(1999), bs.binaryClean, () => false, 1).why, bp.WHY.notPdf, 'late ' + JSON.stringify(line));
  }
});

test('#12113 review 6: a zip holding a stored late PDF keeps the compressed answer and its verdict (CONTROL: a key is still said first)', () => {
  const zip = (p) => Buffer.concat([Buffer.from('504b0304', 'hex'), junk(2000), p, Buffer.from('PK\x01\x02rest', 'latin1')]);
  for (const p of [onePage('Quarterly figures'), onePage('Access: ' + GH, { font: false })]) {
    const r = scan(zip(p), 'Files/bundle.zipx');
    assert.deepEqual(r, { action: 'skip', why: 'compressed content (cannot be scanned)', verdict: 'compressed' });
  }
  // CONTROL: a readable key in a stored PDF at the zip's end (nothing after it, so the reader gets to the key) is still
  // refused for the key, before the compressed answer.
  refused(scan(Buffer.concat([Buffer.from('504b0304', 'hex'), junk(2000), onePage('Access: ' + GH)]), 'Files/bundle.zipx'), bp.WHY.secret, 'CONTROL: readable key');
});
