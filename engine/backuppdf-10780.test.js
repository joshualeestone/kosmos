'use strict';
require('../test-support/tmpscope');
/* kosmos#10780, the PDF slice: a PDF is read inside and taken byte for byte, or refused with a reason. Made-up values
   only. Every refusal has a clean twin that is taken, so a test can fail in both directions. */
const test = require('node:test');
const assert = require('node:assert');
const zlib = require('node:zlib');
const bs = require('./backupscan');
const bp = require('./backuppdf');

const GH = 'ghp_' + 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8';
const AKIA = 'AKIA' + 'Q3VZ7XK2M4PL9RTW';
const scan = (buf) => bs.scanFile('Files/report.pdf', buf);
const taken = (r, buf) => { assert.equal(r.action, 'store', JSON.stringify(r)); assert.ok(r.data.equals(buf), 'taken byte for byte'); };
const refused = (r, why) => { assert.equal(r.action, 'skip', JSON.stringify(r)); if (why) assert.equal(r.why, why); };

/* A PDF from object bodies. An object is a string (no stream) or { dict, data, flate, a85, predictor }; numbered from 1.
   The trailer gets /Root 1 0 R unless `trailer` says otherwise. `tail` is appended raw (an incremental update). */
function pdf(objs, { trailer = '/Root 1 0 R', tail = '' } = {}) {
  const parts = [Buffer.from('%PDF-1.7\n%\xe2\xe3\xcf\xd3\n', 'latin1')];
  let at = parts[0].length;
  const offs = [];
  objs.forEach((o, k) => {
    offs.push(at);
    let chunk;
    if (typeof o === 'string') chunk = Buffer.from(`${k + 1} 0 obj\n${o}\nendobj\n`, 'latin1');
    else {
      let data = Buffer.isBuffer(o.data) ? o.data : Buffer.from(o.data, 'latin1');
      const filters = [];
      if (o.flate) { data = zlib.deflateSync(data); filters.push('/FlateDecode'); }
      if (o.a85) { data = Buffer.from(a85(data) + '~>', 'latin1'); filters.unshift('/ASCII85Decode'); }
      const f = o.filter !== undefined ? o.filter : filters.length === 1 ? `/Filter ${filters[0]}` : filters.length ? `/Filter [${filters.join(' ')}]` : '';
      const extra = o.parms ? ` /DecodeParms ${o.parms}` : '';
      chunk = Buffer.concat([Buffer.from(`${k + 1} 0 obj\n<< ${o.dict || ''} ${f}${extra} /Length ${data.length} >>\nstream\n`, 'latin1'), data, Buffer.from('\nendstream\nendobj\n', 'latin1')]);
    }
    parts.push(chunk); at += chunk.length;
  });
  const xref = `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offs.map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('');
  parts.push(Buffer.from(`${xref}trailer\n<< /Size ${objs.length + 1} ${trailer} >>\nstartxref\n${at}\n%%EOF\n${tail}`, 'latin1'));
  return Buffer.concat(parts);
}
function a85(b) {
  let out = '';
  for (let i = 0; i < b.length; i += 4) {
    const chunk = Buffer.concat([b.subarray(i, i + 4), Buffer.alloc(4)]).subarray(0, 4);
    let n = chunk.readUInt32BE(0);
    const k = Math.min(4, b.length - i);
    if (n === 0 && k === 4) { out += 'z'; continue; }
    const d = [];
    for (let q = 0; q < 5; q++) { d.unshift(String.fromCharCode(33 + (n % 85))); n = Math.floor(n / 85); }
    out += d.join('').slice(0, k + 1);
  }
  return out;
}
const esc = (t) => t.replace(/[\\()]/g, (c) => '\\' + c);
/* One page; `content` is its content stream, `font` the body of object 5 (the font /F1), `more` extra objects from 6. */
const HELV = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
const page = (content, { font = HELV, more = [], flate = true, pageExtra = '', trailer } = {}) => pdf([
  '<< /Type /Catalog /Pages 2 0 R >>',
  '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
  `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R ${pageExtra} >>`,
  { data: content, flate },
  font,
  ...more], trailer ? { trailer } : {});
const words = (t) => `BT /F1 12 Tf 72 720 Td (${esc(t)}) Tj ET`;

/* ---------- a PDF holding a key is refused: these come first ---------- */

test('#10780 PDF: a key in the page text is refused (CONTROL: the same page with clean words is taken)', () => {
  for (const k of [GH, AKIA, 'password: hunter2xyz9qv']) refused(scan(page(words('Access: ' + k))), bp.WHY.secret);
  const ok = page(words('Quarterly figures for the spring catalogue'));
  taken(scan(ok), ok);
});

test('#10780 PDF: a key cut across shown strings, a TJ array and two content streams is read whole', () => {
  const cut = (k) => [k.slice(0, 6), k.slice(6)];
  const [a, b] = cut(GH);
  refused(scan(page(`BT /F1 12 Tf 72 720 Td (${a}) Tj (${b}) Tj ET`)), bp.WHY.secret);
  refused(scan(page(`BT /F1 12 Tf 72 720 Td [(${a}) -12 (${b})] TJ ET`)), bp.WHY.secret);
  const two = pdf(['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /Resources << /Font << /F1 5 0 R >> >> /Contents [4 0 R 6 0 R] >>',
    { data: `BT /F1 12 Tf 72 720 Td (${a}) Tj`, flate: true }, HELV, { data: `(${b}) Tj ET`, flate: true }]);
  refused(scan(two), bp.WHY.secret);
  const ok = page('BT /F1 12 Tf 72 720 Td (Quarterly) Tj ( figures) Tj ET');
  taken(scan(ok), ok);
});

test('#10780 PDF: a key drawn in a composite font is read through its ToUnicode map, hex strings included (CONTROL: clean words taken)', () => {
  const cmap = '/CIDInit /ProcSet findresource begin 12 dict begin begincmap 1 begincodespacerange <0000> <FFFF> endcodespacerange\n'
    + '1 beginbfrange <0020> <007E> <0020> endbfrange endcmap CMapName currentdict /CMap defineresource pop end end';
  const hex = (t) => '<' + [...t].map((c) => c.charCodeAt(0).toString(16).padStart(4, '0')).join('') + '>';
  const t0 = { font: '<< /Type /Font /Subtype /Type0 /BaseFont /ABCDEF+Calibri /Encoding /Identity-H /ToUnicode 6 0 R >>', more: [{ data: cmap, flate: true }] };
  refused(scan(page(`BT /F1 12 Tf 72 720 Td ${hex('token ' + GH)} Tj ET`, t0)), bp.WHY.secret);
  const ok = page(`BT /F1 12 Tf 72 720 Td ${hex('Quarterly figures')} Tj ET`, t0);
  taken(scan(ok), ok);
});

test('#10780 PDF: a key in the metadata, a link or a form value is refused, however the string is written', () => {
  const utf16 = '<FEFF' + Buffer.from(GH, 'utf16le').swap16().toString('hex') + '>';
  const octal = '(' + [...GH].map((c) => '\\' + c.charCodeAt(0).toString(8).padStart(3, '0')).join('') + ')';
  for (const v of [`(${GH})`, utf16, octal]) {
    refused(scan(page(words('cover'), { more: [`<< /Title ${v} >>`], trailer: '/Root 1 0 R /Info 6 0 R' })), bp.WHY.secret);
  }
  refused(scan(page(words('cover'), { pageExtra: '/Annots [6 0 R]', more: [`<< /Type /Annot /Subtype /Link /Rect [0 0 1 1] /A << /S /URI /URI (https://example.test/?key=${GH}) >> >>`] })), bp.WHY.secret);
  const ok = page(words('cover'), { more: ['<< /Title (Spring catalogue) /Author (Ada) >>'], trailer: '/Root 1 0 R /Info 6 0 R' });
  taken(scan(ok), ok);
});

test('#10780 PDF: a key inside an object stream, behind a predictor, under ASCII85, or after the deflate data is refused', () => {
  const objstm = (k) => { const body = `<< /Title (${k}) >>`; return { dict: `/Type /ObjStm /N 1 /First 4`, data: `7 0 ${body}`, flate: true }; };
  refused(scan(page(words('cover'), { more: [objstm(GH)] })), bp.WHY.secret);
  const png = (text, cols) => { const b = Buffer.from(text, 'latin1'); const rows = []; for (let i = 0; i < b.length; i += cols) { const row = Buffer.alloc(cols); b.copy(row, 0, i, i + cols); const sub = Buffer.alloc(cols); for (let k = 0; k < cols; k++) sub[k] = (row[k] - (k ? row[k - 1] : 0)) & 255; rows.push(Buffer.from([1]), sub); } return Buffer.concat(rows); };
  const meta = (k) => ({ dict: '/Type /Metadata /Subtype /XML', data: png(`<x:xmpmeta><note>token ${k}</note></x:xmpmeta>`, 8), flate: true, parms: '<< /Predictor 12 /Columns 8 >>' });
  refused(scan(page(words('cover'), { more: [meta(GH)] })), bp.WHY.secret);
  const plain = page(words('token ' + GH), { flate: false });
  assert.ok(plain.toString('latin1').includes(GH), 'CONTROL: the uncompressed page holds the key as written');
  refused(scan(plain), bp.WHY.secret);
  const a85page = pdf(['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>', { data: words('token ' + GH), flate: true, a85: true }, HELV]);
  refused(scan(a85page), bp.WHY.secret);
  const after = Buffer.concat([zlib.deflateSync(Buffer.from(words('cover'))), Buffer.from(' ' + GH)]);
  refused(scan(pdf(['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>', { data: after, filter: '/Filter /FlateDecode' }, HELV])), bp.WHY.secret);
  const ok = page(words('cover'), { more: [meta('quarterly'), objstm('Spring catalogue')] });
  taken(scan(ok), ok);
});

test('#10780 PDF: a key in an incremental update, a comment, or an inline image is refused', () => {
  refused(scan(Buffer.concat([page(words('cover')), Buffer.from(`9 0 obj\n<< /Note (${GH}) >>\nendobj\n`)])), bp.WHY.secret);
  refused(scan(Buffer.concat([page(words('cover')), Buffer.from(`% ${GH}\n`)])), bp.WHY.secret);
  refused(scan(page(`q BI /W 4 /H 1 /CS /G /BPC 8 ID \x00\x01${GH}\x02 EI Q ` + words('cover'))), bp.WHY.secret);
  const ok = page(`q BI /W 4 /H 1 /CS /G /BPC 8 ID \x00\x01\x02\x03 EI Q ` + words('cover'));
  taken(scan(ok), ok);
});

/* ---------- what is left out, and why ---------- */

test('#10780 PDF: a password-protected PDF and one holding another file are named as such (CONTROL: a plain one is taken)', () => {
  refused(scan(page(words('cover'), { trailer: '/Root 1 0 R /Encrypt << /Filter /Standard /V 2 >>' })), bp.WHY.encrypted);
  refused(scan(page(words('cover'), { more: [{ dict: '/Type /EmbeddedFile', data: 'hello', flate: true }] })), bp.WHY.embedded);
  refused(scan(page(words('cover'), { more: ['<< /Type /Filespec /F (a.txt) /EF << /F 7 0 R >> >>', '<< /Length 0 >>'] })), bp.WHY.embedded);
  const ok = page(words('cover'));
  taken(scan(ok), ok);
});

test('#10780 PDF: text drawn in a font Kosmos cannot read back is left out under its own reason (CONTROL: the same font, unused, is taken)', () => {
  const t3 = '<< /Type /Font /Subtype /Type3 /FontBBox [0 0 1 1] /FontMatrix [1 0 0 1 0 0] /CharProcs << >> /Encoding << /Differences [65 /g1 /g2] >> /FirstChar 65 /LastChar 66 /Widths [1 1] >>';
  refused(scan(page(words('AB'), { font: t3 })), bp.WHY.fontText);
  const sym = '<< /Type /Font /Subtype /TrueType /BaseFont /ABCDEF+Wingdings /FontDescriptor 6 0 R >>';
  refused(scan(page(words('AB'), { font: sym, more: ['<< /Type /FontDescriptor /Flags 4 >>'] })), bp.WHY.fontText);
  const t0 = '<< /Type /Font /Subtype /Type0 /BaseFont /X /Encoding /Identity-H >>';
  refused(scan(page('BT /F1 12 Tf 72 720 Td <00410042> Tj ET', { font: t0 })), bp.WHY.fontText);
  const ok = page('q 0 0 1 1 re f Q', { font: t3 });
  taken(scan(ok), ok);
  const named = page(words('AB'), { font: t3.replace('/g1 /g2', '/A /B') });   // Differences with real glyph names read back
  taken(scan(named), named);
});

test('#10780 PDF: a filter Kosmos does not read, a damaged file, or an object past the limits is refused (CONTROL: taken)', () => {
  refused(scan(page(words('cover'), { more: [{ dict: '/Type /XObject /Subtype /Image /Width 1 /Height 1', data: 'x', filter: '/Filter /LZWDecode' }] })), bp.WHY.damaged);
  refused(scan(Buffer.concat([page(words('cover')), Buffer.from('garbage that is no object\n')])), bp.WHY.damaged);
  const bomb = page(words('cover'), { more: [{ data: Buffer.alloc(80 * 1024 * 1024), flate: true }] });
  refused(scan(bomb), bp.WHY.tooBig);
  refused(scan(Buffer.from('%PDF-1.7\nnot really\n')), bp.WHY.damaged);
  const ok = page(words('cover'), { more: [{ dict: '/Type /XObject /Subtype /Image /Width 1 /Height 1 /ColorSpace /DeviceGray /BitsPerComponent 8', data: Buffer.from([0xff, 0xd8, 0xff, 0xd9]), filter: '/Filter /DCTDecode' }] });
  taken(scan(ok), ok);
});

test('#10780 PDF: an uncompressed PDF goes to the same reader and is never redacted (CONTROL: a clean one is taken whole)', () => {
  const r = scan(page(words('token ' + GH), { flate: false }));
  refused(r, bp.WHY.secret);
  const ok = page(words('cover'), { flate: false });
  taken(scan(ok), ok);
});

/* ---------- what apps write that reads as random: read as what it is (measured on 610 real PDFs) ---------- */

/* Printable noise cut by a NUL every third byte: the runs view sees nothing, deleting the control bytes
   stitches a long random run. That is what decoded pixels and colour profiles looked like to the binary check. */
const NOISE = (() => { const out = []; let x = 12345; for (let i = 0; i < 3000; i++) { x = (x * 1103515245 + 12345) & 0x7fffffff; out.push(i % 3 === 2 ? 0 : 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'.charCodeAt(x % 62)); } return Buffer.from(out); })();

test('#10780 PDF: decoded image pixels, a colour profile (ICCBased or an output intent) and a C2PA manifest are read as image data (CONTROL: the same bytes in an ordinary stream are refused; a key among the pixels still is)', () => {
  assert.equal(bs.binaryClean(NOISE), false, 'CONTROL: the noise is refused when read as an ordinary binary');
  const img = (data) => ({ dict: '/Type /XObject /Subtype /Image /Width 1000 /Height 1 /ColorSpace /DeviceRGB /BitsPerComponent 8', data, flate: true });
  const okImg = page(words('cover'), { more: [img(NOISE)] });
  taken(scan(okImg), okImg);
  refused(scan(page(words('cover'), { more: [img(Buffer.concat([NOISE, Buffer.from(' token ' + GH + ' ')]))] })), bp.WHY.secret);
  const okIcc = page(words('cover'), { more: ['[/ICCBased 7 0 R]', { dict: '/N 3', data: NOISE, flate: true }] });
  taken(scan(okIcc), okIcc);
  const okIntent = page(words('cover'), { more: ['<< /Type /OutputIntent /S /GTS_PDFX /DestOutputProfile 7 0 R >>', { dict: '/N 4', data: NOISE }] });
  taken(scan(okIntent), okIntent);
  const okC2pa = page(words('cover'), { more: [{ dict: '/F << /Subtype (application/c2pa) >>', data: NOISE }] });
  taken(scan(okC2pa), okC2pa);
  refused(scan(page(words('cover'), { more: [{ dict: '/N 3', data: NOISE, flate: true }] })), bp.WHY.secret);
});

test('#10780 PDF: WeasyPrint\'s image names (/i + 32 hex + a digit) are not read as keys (CONTROL: another name of that length, and a key as a name, are)', () => {
  // As WeasyPrint writes it: no space between a reference's R and the next name (a name after a space reads as a path).
  const named = (n) => page(words('cover'), { more: [`<< /XObject << /x0 7 0 R${n} 7 0 R >> >>`, '<< /Type /XObject /Subtype /Form /BBox [0 0 1 1] /Length 0 >>'] });
  const ok = named('/if054d67cc17f75d34469788d25949af21');
  taken(scan(ok), ok);
  refused(scan(named('/iQ3x9Fk2LmZ8pR4tW7yB1nC6vD0hJ5sG2a')), bp.WHY.secret);
  refused(scan(named('/' + AKIA)), bp.WHY.secret);
});

test('#10780 PDF: an XMP thumbnail is checked as the JPEG it decodes to (CONTROL: base64 that is not a JPEG is read as text; a key inside the JPEG refuses the file)', () => {
  const thumb = (b) => page(words('cover'), { more: [{ dict: '/Type /Metadata /Subtype /XML', data: `<x:xmpmeta><xmpGImg:image>${b.toString('base64').replace(/(.{76})/g, '$1&#xA;')}</xmpGImg:image></x:xmpmeta>`, flate: true }] });
  const jpeg = (rest) => Buffer.concat([Buffer.from('ffd8ffe000104a464946', 'hex'), rest]);
  const randomish = Buffer.from(Array.from({ length: 600 }, (_, i) => (i * 7919 + 13) % 251));
  const ok = thumb(jpeg(randomish));
  taken(scan(ok), ok);
  refused(scan(thumb(randomish)), bp.WHY.secret);
  refused(scan(thumb(jpeg(Buffer.concat([randomish, Buffer.from(' ' + GH + ' ')])))), bp.WHY.secret);
});
