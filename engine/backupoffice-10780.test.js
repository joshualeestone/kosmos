'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#10780: Word, Excel, PowerPoint and OpenDocument files in a backup (engine/backupoffice.js). The secret-inside
 * refusals come first: a file with a key anywhere inside is never taken. Then the controls (the same file without the
 * key is taken byte for byte), then every zip shape the reader refuses, then the routing in backupscan.scanFile.
 * Files are built here, in memory, with a small writer of the test's own that can also write the damaged shapes.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const zlib = require('node:zlib');
const bo = require('./backupoffice');
const bs = require('./backupscan');

const KEY = 'sk-ant-api03-' + 'a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6q7r8s9t0';
const GH = 'ghp_' + 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8';
const PEM = '-----BEGIN OPENSSH PRIVATE KEY-----\nb3BlbnNzaC1rZXktdjEAAAAABG5vbmUAAAAEbm9uZQAAAAAAAAABAAAAMwAAAAtzc2gtZW\n-----END OPENSSH PRIVATE KEY-----';

/* A zip from [{ name, data, method (8 default), extra, flags, descriptor }] plus file-level options for the damaged
   shapes: gap (bytes between two entries), comment (archive comment), lie (per-entry header overrides). */
function zip(parts, opts = {}) {
  const locals = [];
  const central = [];
  let off = 0;
  parts.forEach((p, i) => {
    const data = Buffer.isBuffer(p.data) ? p.data : Buffer.from(p.data, 'utf8');
    const method = p.method === undefined ? 8 : p.method;
    const body = p.body || (method === 8 ? zlib.deflateRawSync(data) : data);
    const name = Buffer.from(p.name, 'utf8');
    const extra = p.extra ? Buffer.from(p.extra) : Buffer.alloc(0);
    const crc = p.crc !== undefined ? p.crc : zlib.crc32(data) >>> 0;
    const usize = p.usize !== undefined ? p.usize : data.length;
    const flags = (p.flags || 0) | (p.descriptor ? 8 : 0);
    const h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(flags, 6); h.writeUInt16LE(method, 8);
    h.writeUInt32LE(p.descriptor ? 0 : crc, 14); h.writeUInt32LE(p.descriptor ? 0 : body.length, 18); h.writeUInt32LE(p.descriptor ? 0 : usize, 22);
    h.writeUInt16LE(name.length, 26); h.writeUInt16LE(extra.length, 28);
    const desc = p.descriptor ? Buffer.alloc(16) : Buffer.alloc(0);
    if (p.descriptor) { desc.writeUInt32LE(0x08074b50, 0); desc.writeUInt32LE(crc, 4); desc.writeUInt32LE(body.length, 8); desc.writeUInt32LE(usize, 12); }
    const pad = opts.gap && i === 0 ? Buffer.from(opts.gap) : Buffer.alloc(0);
    locals.push(h, name, extra, body, desc, pad);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(flags, 8); c.writeUInt16LE(method, 10);
    c.writeUInt32LE(crc, 16); c.writeUInt32LE(body.length, 20); c.writeUInt32LE(usize, 24); c.writeUInt16LE(name.length, 28);
    c.writeUInt16LE(extra.length, 30); c.writeUInt32LE(off, 42);
    central.push(c, name, extra);
    off += 30 + name.length + extra.length + body.length + desc.length + pad.length;
  });
  const cd = Buffer.concat(central);
  const comment = opts.comment ? Buffer.from(opts.comment) : Buffer.alloc(0);
  const e = Buffer.alloc(22);
  e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(parts.length, 8); e.writeUInt16LE(parts.length, 10);
  e.writeUInt32LE(cd.length, 12); e.writeUInt32LE(off, 16); e.writeUInt16LE(comment.length, 20);
  return Buffer.concat([...locals, cd, e, comment]);
}

const TYPES = { name: '[Content_Types].xml', data: '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>' };
const RELS = { name: '_rels/.rels', data: '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>' };
const docXml = (...runs) => '<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p>'
  + runs.map((r) => `<w:r><w:t xml:space="preserve">${r}</w:t></w:r>`).join('') + '</w:p></w:body></w:document>';
const docx = (body, more = []) => zip([TYPES, RELS, { name: 'word/document.xml', data: body }, ...more]);
const xlsx = (strings) => zip([TYPES, { name: 'xl/workbook.xml', data: '<workbook/>' },
  { name: 'xl/sharedStrings.xml', data: '<sst>' + strings.map((s) => `<si><t>${s}</t></si>`).join('') + '</sst>' }]);
const pptx = (text) => zip([TYPES, { name: 'ppt/slides/slide1.xml', data: `<p:sld><a:p><a:r><a:t>${text}</a:t></a:r></a:p></p:sld>` }]);
const odt = (text, mimetype = 'application/vnd.oasis.opendocument.text') => zip([{ name: 'mimetype', data: mimetype, method: 0 },
  { name: 'content.xml', data: `<office:document-content><office:body><office:text><text:p>${text}</text:p></office:text></office:body></office:document-content>` },
  { name: 'META-INF/manifest.xml', data: '<manifest:manifest/>' }]);
const scan = (ext, buf) => bo.officeScan(ext, buf, bs.binaryClean, bs.compressed, bs.pathDecision);
// A stand-in binary check that reads only two key shapes: for the one test that shows which check a part reached.
const scanStub = (ext, buf) => bo.officeScan(ext, buf, (b) => !/sk-ant-|ghp_/.test(b.toString('latin1')), bs.compressed, bs.pathDecision);
const taken = (r, buf) => { assert.equal(r.action, 'store', JSON.stringify(r)); if (buf) assert.ok(r.data.equals(buf), 'taken byte for byte'); };
const refused = (r, why) => { assert.equal(r.action, 'skip', JSON.stringify(r)); if (why) assert.equal(r.why, why); };

/* ── first: a file with a secret inside is never taken ────────────────────────────────── */

test('#10780 FIRST: a key anywhere inside an office file refuses it, in plain words (CONTROL: the same file without it is taken)', () => {
  const cases = [
    ['docx', 'in a run of text', (k) => docx(docXml('Notes: ' + k))],
    ['docx', 'split across two runs', (k) => docx(docXml('Notes: ' + k.slice(0, 15), k.slice(15)))],
    ['docx', 'in a comment', (k) => docx(docXml('Notes'), [{ name: 'word/comments.xml', data: `<w:comments><w:comment><w:p><w:r><w:t>${k}</w:t></w:r></w:p></w:comment></w:comments>` }])],
    ['docx', 'in the document properties', (k) => docx(docXml('Notes'), [{ name: 'docProps/core.xml', data: `<cp:coreProperties><dc:title>${k}</dc:title></cp:coreProperties>` }])],
    ['docx', 'escaped as XML entities', (k) => docx(docXml('Notes: ' + [...k].map((c) => `&#${c.charCodeAt(0)};`).join('')))],
    ['docx', 'stored, not deflated', (k) => zip([TYPES, { name: 'word/document.xml', data: docXml(k), method: 0 }])],
    ['docx', 'in a picture part', (k) => docx(docXml('Notes'), [{ name: 'word/media/image1.png', data: Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.from('tEXtComment\0' + k)]) }])],
    ['docx', 'in an entry\'s extra field', (k) => zip([TYPES, { name: 'word/document.xml', data: docXml('Notes'), extra: Buffer.concat([Buffer.from([0x99, 0x99, 60, 0]), Buffer.from(k.padEnd(60))]) }])],
    ['xlsx', 'in a shared string', (k) => xlsx(['Name', k])],
    ['pptx', 'on a slide', (k) => pptx(k)],
    ['odt', 'in an OpenDocument paragraph', (k) => odt(k)],
  ];
  for (const [ext, where, make] of cases) {
    for (const k of [KEY, GH]) refused(scan(ext, make(k)), bo.WHY.secret);
    const clean = make('quarterly figures');
    taken(scan(ext, clean), clean);
    assert.ok(where);
  }
  // A private key block in a text part, with the real secret detector end to end through backupscan.
  const pem = docx(docXml('x'), [{ name: 'word/notes.txt', data: PEM }]);
  assert.equal(bs.scanFile('reports/q3.docx', pem).action, 'skip');
  assert.equal(bs.scanFile('reports/q3.docx', docx(docXml(KEY))).why, bo.WHY.secret);
});

/* ── the controls: real-shaped files are taken ────────────────────────────────────────── */

test('#10780 a clean docx, xlsx, pptx, odt, ods and odp is taken byte for byte through backupscan.scanFile', () => {
  const files = {
    'a/report.docx': docx(docXml('Quarterly figures, see table 2.')),
    'a/budget.xlsx': xlsx(['Rent', '1200', 'Heat']),
    'a/deck.pptx': pptx('Welcome'),
    'a/letter.odt': odt('Dear Sam'),
    'a/sheet.ods': odt('1,2,3', 'application/vnd.oasis.opendocument.spreadsheet'),
    'a/talk.odp': odt('Slide one', 'application/vnd.oasis.opendocument.presentation'),
    'a/UPPER.DOCX': docx(docXml('Case does not matter')),
  };
  for (const [rel, buf] of Object.entries(files)) { const r = bs.scanFile(rel, buf); taken(r, buf); assert.deepEqual(r.redacted, []); }
  // Written with data descriptors (bit 3), as streaming writers do: taken too.
  const streamed = zip([{ ...TYPES, descriptor: true }, { name: 'word/document.xml', data: docXml('Streamed'), descriptor: true }]);
  taken(bs.scanFile('a/streamed.docx', streamed), streamed);
});

/* ── the zip must be plain and whole ──────────────────────────────────────────────────── */

test('#10780 every zip shape the reader does not fully check is refused, never taken unchecked', () => {
  const good = docx(docXml('fine'));
  taken(scan('docx', good), good);   // CONTROL
  const doc = { name: 'word/document.xml', data: docXml('fine') };
  const D = bo.WHY.damaged;
  refused(scan('docx', zip([TYPES, { ...doc, flags: 1 }])), bo.WHY.encrypted);
  refused(scan('docx', zip([TYPES, doc], { comment: 'hidden ' + KEY })), D);
  refused(scan('docx', zip([TYPES, doc], { gap: 'hidden bytes ' + KEY })), D);
  refused(scan('docx', zip([TYPES, { ...doc, crc: 1234 }])), D);
  refused(scan('docx', zip([TYPES, { ...doc, usize: 5 }])), D);
  const deflated = zlib.deflateRawSync(Buffer.from(docXml('fine')));
  refused(scan('docx', zip([TYPES, { ...doc, body: Buffer.concat([deflated, Buffer.from(KEY)]) }])), D);   // bytes after the deflate stream
  refused(scan('docx', zip([TYPES, { ...doc, method: 12 }])), D);
  refused(scan('docx', zip([TYPES, doc, { ...doc, name: 'WORD/document.xml' }])), D);
  refused(scan('docx', zip([TYPES, { ...doc, name: '../evil.xml' }])), D);
  refused(scan('docx', zip([TYPES, { ...doc, name: 'a\\b.xml' }])), D);
  const zip64 = Buffer.from(good); zip64.writeUInt16LE(0xffff, zip64.length - 12); zip64.writeUInt16LE(0xffff, zip64.length - 14);
  refused(scan('docx', zip64), D);
  refused(scan('docx', Buffer.concat([good, Buffer.from('trailing')])), D);
});

test('#10780 the limits hold before anything is inflated: entries, one part, the ratio', () => {
  const many = Array.from({ length: bo.MAX_ENTRIES + 1 }, (_, i) => ({ name: `p/${i}.xml`, data: '<a/>' }));
  refused(scan('docx', zip([TYPES, ...many])), bo.WHY.tooBig);
  const bomb = Buffer.alloc(8 * 1024 * 1024, 0x41);   // 8 MB of one letter deflates to about 8 KB: past the ratio
  refused(scan('docx', zip([TYPES, { name: 'word/document.xml', data: bomb }])), bo.WHY.tooBig);
  // A directory that understates a part's size cannot get past inflate's own cap.
  refused(scan('docx', zip([TYPES, { name: 'word/document.xml', data: Buffer.alloc(4096, 0x41), usize: 10 }])), bo.WHY.damaged);
});

test('#10780 embedded objects are never opened: a nested office file, a zip by its bytes, a macro project, an OLE object', () => {
  const inner = docx(docXml('inner'));
  for (const extra of [
    { name: 'word/embeddings/Microsoft_Word_Document.docx', data: inner, method: 0 },
    { name: 'word/media/innocent.png', data: inner, method: 0 },
    { name: 'word/vbaProject.bin', data: 'macro' },
    { name: 'xl/embeddings/oleObject1.bin', data: 'ole' },
    { name: 'word/activeX/activeX1.xml', data: '<ax/>' },
  ]) refused(scan('docx', docx(docXml('outer'), [extra])), bo.WHY.embedded);
  // CONTROL: Excel's per-sheet printer settings are a plain record, checked as a binary and taken.
  const printer = docx(docXml('outer'), [{ name: 'xl/printerSettings/printerSettings1.bin', data: Buffer.from([0, 1, 2, 3, 4, 5]) }]);
  taken(scan('xlsx', printer), printer);
});

test('#10780 it must be the office file its name says', () => {
  refused(scan('docx', zip([{ name: 'word/document.xml', data: docXml('no content types') }])), bo.WHY.notOffice);
  refused(scan('odt', odt('x', 'application/vnd.oasis.opendocument.spreadsheet')), bo.WHY.notOffice);
  refused(scan('odt', zip([{ name: 'mimetype', data: 'application/vnd.oasis.opendocument.text' }, { name: 'content.xml', data: '<a/>' }])), bo.WHY.notOffice);   // mimetype deflated
  refused(bs.scanFile('a/fake.docx', Buffer.from('plain text pretending')), bo.WHY.notOffice);
  refused(scan('zip', docx(docXml('x'))), bo.WHY.notOffice);
});

test('#10780 every other zip is still refused: plain zip, epub, pages, numbers, and a zip under a text name', () => {
  const z = docx(docXml('fine'));
  for (const rel of ['a/x.zip', 'a/book.epub', 'a/x.pages', 'a/x.numbers', 'a/notes.txt', 'a/report.docx.zip']) assert.equal(bs.scanFile(rel, z).action, 'skip', rel);
  taken(bs.scanFile('a/report.docx', z), z);   // CONTROL
});

test('#10780 plainText: runs join, blocks break, entities decode, in one linear pass', () => {
  assert.equal(bo.plainText('<w:p><w:r><w:t>ab</w:t></w:r><w:r><w:t>cd</w:t></w:r></w:p><w:p><w:r><w:t>e&amp;f&#65;&#x42;</w:t></w:r></w:p>'), 'abcd\ne&fAB\n');
  const t0 = process.hrtime.bigint();
  bo.plainText('<'.repeat(200000) + 'a'.repeat(200000));
  assert.ok(Number(process.hrtime.bigint() - t0) / 1e6 < 2000, 'unclosed tags do not make it quadratic');
});

test('#10780 labels the app generates (a bookmark id, the app name and build, namespace names) are not read as keys; a key beside them still is', () => {
  const id = 'X' + 'da3f09c1b2e4a7d68f05c3b1e9a2d4f7c8b6e1a';   // Word's X + 39 hex bookmark id (97 of the real files)
  const body = (t) => '<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:w16du="http://schemas.microsoft.com/office/word/2023/wordml/word16du"><w:body><w:p>'
    + `<w:bookmarkStart w:id="0" w:name="${id}"/><w:r><w:t>${t}</w:t></w:r><w:bookmarkEnd w:id="0"/></w:p></w:body></w:document>`;
  const app = '<Properties><Application>LibreOffice/7.4.2.3$MacOSX_AARCH64 LibreOffice_project/382eef1f22670f7f4118c8c2dd222ec7ad009daf</Application></Properties>';
  const clean = docx(body('Contents'), [{ name: 'docProps/app.xml', data: app }]);
  taken(bs.scanFile('a/report.docx', clean), clean);
  refused(bs.scanFile('a/report.docx', docx(body('Contents ' + KEY), [{ name: 'docProps/app.xml', data: app }])), bo.WHY.secret);
  // CONTROL: the same random id typed into the text (not a bookmark's name) is read, and refuses the file.
  refused(bs.scanFile('a/report.docx', docx(body('ref ' + id))), bo.WHY.secret);
});

test('#10780 the page shows every office and PDF reason as written: its list is exactly backupoffice.WHY and backuppdf.WHY', () => {
  const page = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'web', 'index.html'), 'utf8');
  const m = page.match(/const PB_WHY_PLAIN = \[\n([\s\S]*?)\n\];/);
  assert.ok(m, 'PB_WHY_PLAIN is in the page');
  const listed = [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]);
  assert.deepEqual(listed.sort(), [...new Set([...Object.values(bo.WHY), ...Object.values(require('./backuppdf').WHY)])].sort());
});

test('#10780 a PDF is read by the PDF reader and left out only under one of its reasons (CONTROL: a gzip keeps the generic one)', () => {
  const pdf = Buffer.from('%PDF-1.7\n1 0 obj << /Filter /FlateDecode /Length 3 >> stream\nabc\nendstream endobj\n');
  assert.deepEqual(bs.scanFile('Files/report.pdf', pdf), { action: 'skip', why: require('./backuppdf').WHY.damaged });
  assert.equal(bs.scanFile('Files/data.bin', Buffer.from('1f8b0800000000000003', 'hex')).why, 'compressed content (cannot be scanned)');
});

test('#10780 review 1: a part holding compressed bytes is refused, whatever its name: gzip, zlib, xz, a deflated PDF (CONTROL: a picture is taken)', () => {
  const secret = Buffer.from(PEM + '\naws_secret_access_key = ' + KEY + '\n');
  const pdf = Buffer.concat([Buffer.from('%PDF-1.7\n1 0 obj << /Filter /FlateDecode >> stream\n'), zlib.deflateSync(secret), Buffer.from('\nendstream endobj\n')]);
  const xz = Buffer.concat([Buffer.from('fd377a585a00', 'hex'), zlib.deflateRawSync(secret)]);
  for (const [label, data] of [['gzip', zlib.gzipSync(secret)], ['zlib', zlib.deflateSync(secret)], ['xz', xz], ['pdf', pdf]]) {
    for (const method of [0, 8]) {
      const r = bs.scanFile('a/report.docx', docx(docXml('cover'), [{ name: 'word/media/image1.png', data, method }]));
      assert.deepEqual([label, method, r.action, r.why], [label, method, 'skip', bo.WHY.embedded]);
    }
  }
  const png = Buffer.concat([Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex'), Buffer.alloc(64, 7)]);
  const ok = docx(docXml('cover'), [{ name: 'word/media/image1.png', data: png, method: 0 }]);
  assert.equal(bs.scanFile('a/report.docx', ok).action, 'store');
});

/* Words that mask nothing and deflate about 3:1, as a text part of a given size. */
const prose = (bytes) => {
  const words = ['ledger', 'quarter', 'invoice', 'north', 'river', 'paper', 'seven', 'garden', 'bright', 'market', 'stone', 'window'];
  let s = ''; let i = 0; let seed = 12345;
  while (s.length < bytes) { seed = (seed * 1103515245 + 12345) % 2147483648; s += words[seed % words.length] + String(seed % 97) + (i % 13 === 0 ? '. ' : ' '); i++; }
  return `<w:document><w:body><w:p><w:r><w:t>${s.slice(0, bytes)}</w:t></w:r></w:p></w:body></w:document>`;
};

test('#10780 reviews 1 and 3: a text part over 4 MB, text parts over 4 MB in all, and parts that unpack past 100 times the file are refused before inflating (CONTROLS just under each)', () => {
  const M = 1024 * 1024;
  refused(scan('docx', docx(prose(bo.MAX_TEXT_PART + 1024))), bo.WHY.tooBig);
  taken(scan('docx', docx(prose(bo.MAX_TEXT_PART - 1024))), null);
  const parts = (each) => [0, 1].map((i) => ({ name: `word/part${i}.xml`, data: prose(each) }));
  refused(scan('docx', docx('<w:document/>', parts(2.1 * M))), bo.WHY.tooBig);   // 4.2 MB of text in two parts
  taken(scan('docx', docx('<w:document/>', parts(1.9 * M))), null);              // CONTROL: 3.8 MB
  // Small parts of one byte value each stay under the per-part ratio floor, but together unpack far past the file.
  const zeros = (n) => Array.from({ length: n }, (_, i) => ({ name: `word/media/i${i}.png`, data: Buffer.alloc(900 * 1024) }));
  refused(scan('docx', docx(docXml('x'), zeros(40))), bo.WHY.tooBig);
  const one = docx(docXml('x'), zeros(1));
  assert.ok(one.length * bo.MAX_TOTAL_RATIO < 1024 * 1024, 'CONTROL: the floor, not the ratio, admits it');
  taken(scan('docx', one), one);
});

test('#10780 review 2: a folder entry that carries bytes is refused, deflated or stored, since nothing reads them (CONTROLS: an empty folder, stored or as an empty deflate stream, is taken)', () => {
  const pem = Buffer.from(PEM);
  for (const method of [8, 0]) {
    const lie = { name: 'x/', data: '', body: pem, method, usize: 0 };
    refused(scan('docx', docx(docXml('cover'), [lie])), bo.WHY.damaged);
  }
  for (const folder of [{ name: 'x/', data: '', method: 0 }, { name: 'x/', data: '', method: 8 }]) {
    const ok = docx(docXml('cover'), [folder]);
    taken(scan('docx', ok), ok);
  }
});

test('#10780 review 3: text holding the masking placeholder is refused, as a text file is: in a run, an attribute, as character references, in a part name (CONTROL: one bullet is ordinary text)', () => {
  const B = '\u2022\u2022\u2022\u2022';
  for (const body of [
    docXml('password = ' + B + 'Xk9vQ2mLp7Rz4Tw8'),
    docXml('aws_secret_access_key = ' + B + 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY'),
    docXml('password = &#8226;&#8226;&#8226;&#8226;Xk9vQ2mLp7Rz4Tw8'),
    docXml('password = &#x2022;&#X2022;&#x02022;&#8226;Xk9vQ2mLp7Rz4Tw8'),
    '<w:document><w:body><w:p w:hint="password=' + B + 'Xk9vQ2mLp7Rz4Tw8"/></w:body></w:document>',
  ]) refused(bs.scanFile('a/report.docx', docx(body)), bo.WHY.unchecked);
  refused(bs.scanFile('a/report.docx', docx(docXml('x'), [{ name: 'word/' + B + 'secret.xml', data: '<a/>' }])), bo.WHY.secret);
  const ok = docx(docXml('\u2022 first point \u2022 second point'));
  taken(bs.scanFile('a/report.docx', ok), ok);
});

test('#10780 review 3: a password-protected Office file (an OLE container) and an encrypted OpenDocument file are named as password protected (CONTROLS: an OLE file as .odt, a plain manifest)', () => {
  const ole = Buffer.concat([Buffer.from('d0cf11e0a1b11ae1', 'hex'), Buffer.alloc(512)]);
  for (const name of ['a/q3.docx', 'a/q3.xlsx', 'a/q3.pptx']) assert.equal(bs.scanFile(name, ole).why, bo.WHY.encrypted, name);
  assert.equal(bs.scanFile('a/q3.odt', ole).why, bo.WHY.notOffice);
  const manifest = (inner) => '<manifest:manifest><manifest:file-entry manifest:full-path="content.xml">' + inner + '</manifest:file-entry></manifest:manifest>';
  const odtWith = (man) => zip([{ name: 'mimetype', data: 'application/vnd.oasis.opendocument.text', method: 0 },
    { name: 'content.xml', data: Buffer.from([0xff, 0xfe, 0x00, 0x81, 0x9a]) }, { name: 'META-INF/manifest.xml', data: man }]);
  assert.equal(bs.scanFile('a/q3.odt', odtWith(manifest('<manifest:encryption-data manifest:checksum-type="SHA1"/>'))).why, bo.WHY.encrypted);
  assert.equal(bs.scanFile('a/q3.odt', odtWith(manifest(''))).why, bo.WHY.unchecked, 'CONTROL: unreadable bytes without the manifest saying so');
});

test('#10780 review 4: a key split by deleted text, a field code, a hyperlink, a content control or a link is joined and refuses the file (CONTROL: the same words in two paragraphs are not joined)', () => {
  const half = ['password: hunter', '2xyz9qv'];
  const wrap = (open, close) => '<w:document><w:body><w:p>' + `<w:r><w:t>${half[0]}</w:t></w:r>${open}<w:r><w:t>${half[1]}</w:t></w:r>${close}` + '</w:p></w:body></w:document>';
  const del = '<w:document><w:body><w:p><w:del><w:r><w:delText>' + half[0] + '</w:delText></w:r><w:r><w:delText>' + half[1] + '</w:delText></w:r></w:del></w:p></w:body></w:document>';
  const instr = '<w:document><w:body><w:p><w:r><w:instrText>' + half[0] + '</w:instrText></w:r><w:r><w:instrText>' + half[1] + '</w:instrText></w:r></w:p></w:body></w:document>';
  for (const body of [del, instr, wrap('<w:hyperlink r:id="rId9">', '</w:hyperlink>'), wrap('<w:sdt><w:sdtContent>', '</w:sdtContent></w:sdt>'), wrap('<w:fldSimple w:instr="PAGE">', '</w:fldSimple>')]) {
    assert.ok(bo.plainText(body).includes(half.join('')), body);
    refused(bs.scanFile('a/report.docx', docx(body)), bo.WHY.secret);
  }
  const odtLink = `<text:p><text:a xlink:href="#x">${half[0]}</text:a>${half[1]}</text:p>`;
  assert.ok(bo.plainText(odtLink).includes(half.join('')));
  const apart = '<w:document><w:body><w:p><w:r><w:t>' + half[0] + '</w:t></w:r></w:p><w:p><w:r><w:t>' + half[1] + '</w:t></w:r></w:p></w:body></w:document>';
  assert.ok(!bo.plainText(apart).includes(half.join('')), 'CONTROL: a paragraph end breaks');
});

test('#10780 review 4: a label is blanked only in its own part: the app name in docProps/app.xml, a bookmark name in a Word part (CONTROL: the same in another part is read)', () => {
  const id = 'X' + 'da3f09c1b2e4a7d68f05c3b1e9a2d4f7c8b6e1a';
  const build = '<Properties><Application>LibreOffice/7.4.2.3$MacOSX_AARCH64 LibreOffice_project/382eef1f22670f7f4118c8c2dd222ec7ad009daf</Application></Properties>';
  const okApp = docx(docXml('Contents'), [{ name: 'docProps/app.xml', data: build }]);
  taken(bs.scanFile('a/report.docx', okApp), okApp);
  refused(bs.scanFile('a/report.docx', docx(docXml('Contents'), [{ name: 'docProps/custom.xml', data: build.replace(/Application/g, 'Note') }])), bo.WHY.secret);
  const okBm = docx(docXml('Contents').replace('<w:p>', `<w:p><w:bookmarkStart w:id="0" w:name="${id}"/>`));
  taken(bs.scanFile('a/report.docx', okBm), okBm);
  const bm = `<w:bookmarkStart w:id="0" w:name="${id}"/>`;
  refused(bs.scanFile('a/deck.pptx', zip([TYPES, { name: 'ppt/slides/slide1.xml', data: '<p:sld>' + bm + '</p:sld>' }])), bo.WHY.secret);
});

test('#10780 review 5: a part named like a credential file is refused by name, as that file would be (CONTROL: ordinary part names are taken)', () => {
  for (const name of ['word/.pgpass', 'word/.netrc', 'word/id_ed25519', 'word/.env', 'word/.npmrc']) {
    refused(bs.scanFile('a/report.docx', docx(docXml('cover'), [{ name, data: 'localhost:5432:db:josh:s3cr3tpw' }])), bo.WHY.secret);
  }
  const ok = docx(docXml('cover'), [{ name: 'word/settings.xml', data: '<w:settings/>' }, { name: 'docProps/core.xml', data: '<cp:coreProperties/>' }]);
  taken(bs.scanFile('a/report.docx', ok), ok);
});

/* The central record of the first part: after the locals, at the end record's directory offset. */
const firstCentral = (buf) => buf.readUInt32LE(buf.length - 22 + 16);

test('#10780 review 5: header fields that carry no content must hold what zip tools write, and a local header must repeat its directory record (CONTROL: a Unix file mode is taken)', () => {
  const base = () => docx(docXml('cover'));
  const patched = (fn) => { const b = base(); fn(b, firstCentral(b)); return b; };
  refused(scan('docx', patched((b, c) => b.write('sk-a', c + 38, 'latin1'))), bo.WHY.damaged);   // text in the attributes
  refused(scan('docx', patched((b, c) => b.writeUInt16LE(0x7a7a, c + 4))), bo.WHY.damaged);        // a version no tool writes
  refused(scan('docx', patched((b, c) => b.writeUInt16LE(3, c + 6))), bo.WHY.damaged);   // local says 20, record says 3
  refused(scan('docx', patched((b) => b.writeUInt32LE(0x5a5a5a5a, 10))), bo.WHY.damaged);          // the local time differs
  const mode = patched((b, c) => b.writeUInt32LE((0o100644 << 16) >>> 0, c + 38));
  taken(scan('docx', mode), mode);
});

test('#10780 review 6: a part whose bytes are text is read as text whatever its name (.htm, .yaml, .js), and counts against the text budget (CONTROL: the same words beside a NUL byte take the binary check)', () => {
  const line = 'password: hunter2xyz9qv';
  for (const name of ['word/afchunk.htm', 'word/settings.yaml', 'word/macro.js', 'customXml/notes']) {
    refused(scan('docx', docx(docXml('cover'), [{ name, data: 'intro\n' + line + '\n' }])), bo.WHY.secret);
  }
  const bin = docx(docXml('cover'), [{ name: 'word/media/blob.dat', data: Buffer.concat([Buffer.from([0]), Buffer.from(line)]) }]);
  taken(scanStub('docx', bin), bin);
  const M = 1024 * 1024;
  const big = (n) => Array.from({ length: n }, (_, i) => ({ name: `word/chunk${i}.htm`, data: prose(1.5 * M) }));
  refused(scan('docx', docx('<w:document/>', big(3))), bo.WHY.tooBig);   // 4.5 MB read as text by its bytes
});

test('#10780 review 6: an attribute value written with character references is read decoded (CONTROL: the plain view drops attributes)', () => {
  const body = '<w:document><w:body><w:p><w:fldSimple w:instr="pass&#119;ord: hunter2xyz9qv"/></w:p></w:body></w:document>';
  assert.ok(!bo.plainText(body).includes('hunter'), 'CONTROL: not in the plain view');
  refused(scan('docx', docx(body)), bo.WHY.secret);
});

test('#10780 review 7: UTF-16 text parts are decoded and scanned, with or without a byte-order mark, and a NUL never hides a key (CONTROL: clean UTF-16 customXml is taken)', () => {
  const xml = (t) => `<?xml version="1.0"?><ds:datastoreItem><note>${t}</note></ds:datastoreItem>`;
  const le = (s, bom) => Buffer.concat([bom ? Buffer.from([0xff, 0xfe]) : Buffer.alloc(0), Buffer.from(s, 'utf16le')]);
  const be = (s) => Buffer.concat([Buffer.from([0xfe, 0xff]), Buffer.from(s, 'utf16le').swap16()]);
  for (const data of [le(xml(GH), false), le(xml(GH), true), be(xml(GH)), le(xml(PEM), false)]) {
    refused(bs.scanFile('a/report.docx', docx(docXml('cover'), [{ name: 'customXml/item1.xml', data }])), bo.WHY.secret);
  }
  const split = Buffer.from(docXml('token ' + GH.slice(0, 10) + '\0' + GH.slice(10)), 'utf8');
  refused(bs.scanFile('a/report.docx', docx(split)), bo.WHY.unchecked);   // named as text, neither UTF-8 nor UTF-16
  const blob = Buffer.concat([Buffer.from([0, 1, 2]), Buffer.from('token ' + GH.slice(0, 10) + '\0' + GH.slice(10))]);
  refused(bs.scanFile('a/report.docx', docx(docXml('cover'), [{ name: 'word/media/blob.dat', data: blob }])), bo.WHY.secret);
  const ok = docx(docXml('cover'), [{ name: 'customXml/item1.xml', data: le(xml('quarterly figures'), true) }]);
  taken(bs.scanFile('a/report.docx', ok), ok);
});

test('#10780 review 7: only the flag bits zip tools write are allowed (CONTROL: the UTF-8 name bit is taken)', () => {
  const withFlags = (f) => { const b = docx(docXml('cover')); const c = firstCentral(b); b.writeUInt16LE(f, 6); b.writeUInt16LE(f, c + 8); return b; };
  refused(scan('docx', withFlags(0x2000)), bo.WHY.damaged);
  refused(scan('docx', withFlags(0x0010)), bo.WHY.damaged);
  const ok = withFlags(0x0800);
  taken(scan('docx', ok), ok);
});

/* Renet's attack on a492ac9fbf (kosmos#10780 issuecomment-7618783202): four places the views blanked before the scan.
   What is blanked is now read for every key shape but long_token. One test per way in; each control is the value an
   app really writes there (a build hash, a _Ref id, a schema address), which must still be taken. */
const AKIA = 'AKIA' + 'Q3VZ7XK2M4PL9RTW';
const odtWith = (more) => zip([{ name: 'mimetype', data: 'application/vnd.oasis.opendocument.text', method: 0 },
  { name: 'content.xml', data: '<office:document-content><office:body><office:text><text:p>cover</text:p></office:text></office:body></office:document-content>' },
  { name: 'META-INF/manifest.xml', data: '<manifest:manifest/>' }, ...more]);

test('#10780 attack 1: a key in docProps/app.xml <Application> is refused (CONTROL: an app name and build is taken)', () => {
  for (const k of [GH, AKIA]) refused(scan('docx', docx(docXml('cover'), [{ name: 'docProps/app.xml', data: `<Properties><Application>${k}</Application></Properties>` }])), bo.WHY.secret);
  const ok = docx(docXml('cover'), [{ name: 'docProps/app.xml', data: '<Properties><Application>Microsoft Office Word</Application><AppVersion>16.0000</AppVersion></Properties>' }]);
  taken(scan('docx', ok), ok);
});

test('#10780 attack 2: a key as a Word bookmark name is refused (CONTROL: Word and Google Docs bookmark ids are taken)', () => {
  const bm = (n) => '<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p>'
    + `<w:bookmarkStart w:id="0" w:name="${n}"/><w:r><w:t>cover</w:t></w:r><w:bookmarkEnd w:id="0"/></w:p></w:body></w:document>`;
  for (const k of [GH, AKIA]) refused(scan('docx', docx(bm(k))), bo.WHY.secret);
  for (const n of ['_Ref184722391', '_Toc97341568', 'h.3znysh7kq2v9', '_GoBack']) { const ok = docx(bm(n)); taken(scan('docx', ok), ok); }
});

test('#10780 attack 3: a key in an OpenDocument meta:generator is refused (CONTROL: a LibreOffice build string is taken)', () => {
  const meta = (g) => ({ name: 'meta.xml', data: `<office:document-meta><office:meta><meta:generator>${g}</meta:generator></office:meta></office:document-meta>` });
  for (const k of [GH, AKIA]) refused(scan('odt', odtWith([meta(k)])), bo.WHY.secret);
  const ok = odtWith([meta('LibreOffice/7.6.4.1$MacOSX_AARCH64 LibreOffice_project/e19e193f88cd6c0525a17fb7a176ed8e6a3e2aa1')]);
  taken(scan('odt', ok), ok);
});

test('#10780 attack 4: a key as a namespace value is refused, written or as character references (CONTROL: schema addresses are taken)', () => {
  const ns = (v) => `<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:k="${v}"><w:body><w:p><w:r><w:t>cover</w:t></w:r></w:p></w:body></w:document>`;
  for (const k of [GH, AKIA, 'ghp&#95;' + GH.slice(4)]) refused(scan('docx', docx(ns(k))), bo.WHY.secret);
  const ok = docx(ns('urn:schemas-microsoft-com:office:office'));
  taken(scan('docx', ok), ok);
});

/* Renet's second try on 3ed9cef9c5: a secret only the random-run rule knows, and a key split between a bookmark name and
   the text. Only the exact values apps write are blanked now; the rest of those fields is ordinary text. */
const RANDOM40 = 'wJalrXUtnF' + 'EMI/K7MDENG/bPxRfiCYzq3Lk8mPtW';

test('#10780 attack 5: a 40-character random secret with no prefix is refused in each of the four fields (CONTROL: the real values apps write there are taken)', () => {
  refused(scan('docx', docx(docXml('cover'), [{ name: 'docProps/app.xml', data: `<Properties><Application>${RANDOM40}</Application></Properties>` }])), bo.WHY.secret);
  const bm = (n) => '<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p>'
    + `<w:bookmarkStart w:id="0" w:name="${n}"/><w:r><w:t>cover</w:t></w:r><w:bookmarkEnd w:id="0"/></w:p></w:body></w:document>`;
  refused(scan('docx', docx(bm(RANDOM40))), bo.WHY.secret);
  const meta = (g) => ({ name: 'meta.xml', data: `<office:document-meta><office:meta><meta:generator>${g}</meta:generator></office:meta></office:document-meta>` });
  refused(scan('odt', odtWith([meta(RANDOM40)])), bo.WHY.secret);
  const ns = (v) => `<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:k="${v}"><w:body><w:p><w:r><w:t>cover</w:t></w:r></w:p></w:body></w:document>`;
  refused(scan('docx', docx(ns(RANDOM40))), bo.WHY.secret);
  const okBm = docx(bm('X' + 'da3f09c1b2e4a7d68f05c3b1e9a2d4f7c8b6e1a'));
  taken(scan('docx', okBm), okBm);
  const okNs = docx(ns('http://schemas.microsoft.com/office/word/2023/wordml/word16du'));
  taken(scan('docx', okNs), okNs);
  const okMeta = odtWith([meta('LibreOffice/7.6.4.1$MacOSX_AARCH64 LibreOffice_project/e19e193f88cd6c0525a17fb7a176ed8e6a3e2aa1')]);
  taken(scan('odt', okMeta), okMeta);
});

test('#10780 attack 6: a key id split between a bookmark name and its text, or over two bookmark names, is refused (CONTROL: Word bookmarks beside text are taken)', () => {
  const doc = (inner) => '<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p>' + inner + '</w:p></w:body></w:document>';
  refused(scan('docx', docx(doc(`<w:bookmarkStart w:id="0" w:name="${AKIA.slice(0, 4)}"/><w:r><w:t>${AKIA.slice(4)}</w:t></w:r><w:bookmarkEnd w:id="0"/>`))), bo.WHY.secret);
  refused(scan('docx', docx(doc(`<w:bookmarkStart w:id="0" w:name="${AKIA.slice(0, 4)}"/><w:bookmarkStart w:id="1" w:name="${AKIA.slice(4)}"/><w:r><w:t>cover</w:t></w:r>`))), bo.WHY.secret);
  const ok = docx(doc('<w:bookmarkStart w:id="0" w:name="_Ref184722391"/><w:r><w:t>Figure 3</w:t></w:r><w:bookmarkEnd w:id="0"/><w:bookmarkStart w:id="1" w:name="_GoBack"/><w:bookmarkEnd w:id="1"/>'));
  taken(scan('docx', ok), ok);
});

/* kosmos#10787: a document holding ordinary links is kept, as a text file is (the plain-text option). */
const PLAIN_TEXT = [
  'https://github.com/GardenTools/garden-tools-contracts/commit/109778c17c7020618ea4e035efb9f0f9b82d43ca',
  'https://github.com/GardenTools/garden-tools-contracts/tree/f6fea85717b1a09300c7a783554696a0d6f3df12/contracts',
  // A dated news link and a slug the random-run rule refuses without the option (measured), as secretmask-10787 pins.
  'https://example.com/2026/06/17/garden-club-closes-38m-funding-round-help-companies-automate-repetitive-work/',
  'r03-testing-and-fuzzing-opportunities-phase-1',
];
const RANDOM_RUN = 'https://github.com/someone/project/tree/' + 'aZ9kQ2mX7pL4wR8t' + 'Y1uI6oP3sD5fG0hJ';
test('#10787 an office file with a commit link, a tree link, a dated news link or a slug is taken (CONTROL: a random run in the same place is refused)', () => {
  for (const text of PLAIN_TEXT) {
    for (const [ext, buf] of [['docx', docx(docXml('See ' + text))], ['xlsx', xlsx([text])], ['pptx', pptx(text)], ['odt', odt(text)]]) {
      taken(bs.scanFile('a/notes.' + ext, buf), buf);
    }
  }
  for (const [ext, buf] of [['docx', docx(docXml('See ' + RANDOM_RUN))], ['xlsx', xlsx([RANDOM_RUN])], ['pptx', pptx(RANDOM_RUN)], ['odt', odt(RANDOM_RUN)]]) {
    refused(bs.scanFile('a/notes.' + ext, buf), bo.WHY.secret);
  }
  refused(bs.scanFile('a/notes.docx', docx(docXml('See ' + PLAIN_TEXT[0] + ' ' + KEY))), bo.WHY.secret);   // a named key still refuses
  // Part names are read with the option too: a slug-named part is taken, a random-run name is refused.
  const named = (n) => docx(docXml('Plain'), [{ name: 'customXml/' + n + '.xml', data: '<x/>' }]);
  taken(bs.scanFile('a/named.docx', named(PLAIN_TEXT[3])), named(PLAIN_TEXT[3]));
  refused(bs.scanFile('a/named.docx', named('aZ9kQ2mX7pL4wR8tY1uI6oP3sD5fG0hJ')), bo.WHY.secret);
});
