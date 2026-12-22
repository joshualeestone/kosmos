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
  // Anything but white space after the deflate data refuses the file, read or not (review 8); white space there is taken.
  const afterPdf = (tail) => pdf(['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    { data: Buffer.concat([zlib.deflateSync(Buffer.from(words('cover'))), tail]), filter: '/Filter /FlateDecode' }, HELV]);
  refused(scan(afterPdf(Buffer.from(' ' + GH))), bp.WHY.damaged);
  refused(scan(afterPdf(Buffer.from(' ' + Buffer.from(GH).toString('hex')))), bp.WHY.damaged);
  refused(scan(afterPdf(zlib.deflateRawSync(Buffer.from('token ' + GH)))), bp.WHY.damaged);
  refused(scan(afterPdf(zlib.brotliCompressSync(Buffer.from('token ' + GH)))), bp.WHY.damaged);
  const ws = afterPdf(Buffer.from(' \r\n\0'));
  taken(scan(ws), ws);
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

/* ---------- review round 1: amplification, content outside the page tree, updates, baselines ---------- */

/* n pages that all draw object 4; `content` is that one stream. */
const sharedPages = (n, content) => {
  const kids = Array.from({ length: n }, (_, k) => `${6 + k} 0 R`).join(' ');
  const pages = Array.from({ length: n }, () => '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>');
  return pdf(['<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Kids [${kids}] /Count ${n} >>`, '<< >>', { data: content, flate: true }, HELV, ...pages]);
};

test('#10780 review 1: pages sharing one large content stream are refused as too big, quickly (CONTROL: one page drawing it is taken)', () => {
  const big = '0 0 m\n'.repeat(150000);                               // 900 KB decoded, a few KB in the file
  const many = sharedPages(1500, big);
  const t0 = Date.now();
  refused(scan(many), bp.WHY.tooBig);
  assert.ok(Date.now() - t0 < 5000, `refused in ${Date.now() - t0} ms`);
  const one = sharedPages(1, big);
  taken(scan(one), one);
});

/* An object stream holding `entries` ([number, offset]) over `body`, as object 6 after the page. */
const objStm = (entries, body) => {
  const head = entries.map(([n, o]) => `${n} ${o}`).join(' ') + '\n';
  return { dict: `/Type /ObjStm /N ${entries.length} /First ${head.length}`, data: head + body, flate: true };
};

test('#10780 review 1: object stream entries that share or reverse their offsets are refused as damaged (CONTROL: increasing offsets are taken)', () => {
  const arr = '[' + '0 '.repeat(2000) + ']';
  refused(scan(page(words('cover'), { more: [objStm([[20, 0], [21, 0], [22, 0]], arr)] })), bp.WHY.damaged);
  refused(scan(page(words('cover'), { more: [objStm([[20, 4], [21, 0]], '(a) (b)')] })), bp.WHY.damaged);
  const ok = page(words('cover'), { more: [objStm([[20, 0], [21, 4]], '(a) (b)')] });
  taken(scan(ok), ok);
});

/* A composite (Type0) font as object 6 with its ToUnicode map as object 7; hex shows text through it. */
const T0CMAP = '/CIDInit /ProcSet findresource begin 12 dict begin begincmap 1 begincodespacerange <0000> <FFFF> endcodespacerange '
  + '1 beginbfrange <0020> <007E> <0020> endbfrange endcmap CMapName currentdict /CMap defineresource pop end end';
const T0 = '<< /Type /Font /Subtype /Type0 /BaseFont /ABCDEF+Calibri /Encoding /Identity-H /ToUnicode 7 0 R >>';
const hex4 = (t) => '<' + [...t].map((c) => c.charCodeAt(0).toString(16).padStart(4, '0')).join('') + '>';
const t0page = (pageContent, more) => pdf([
  '<< /Type /Catalog /Pages 2 0 R >>',
  '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
  '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> /Contents 4 0 R >>',
  { data: pageContent, flate: true },
  HELV, T0, { data: T0CMAP, flate: true },
  ...more]);

test('#10780 review 1: text in content no page draws is read through the fonts it names (CONTROL: the same stream with clean words is taken)', () => {
  const orphan = (t) => ({ data: `BT /F2 12 Tf 72 700 Td ${hex4(t)} Tj ET`, flate: true });
  refused(scan(t0page(words('cover'), [orphan('token ' + GH)])), bp.WHY.secret);
  // a tiling pattern no page uses, drawing with its own resources
  refused(scan(t0page(words('cover'), [{ dict: '/Type /Pattern /PatternType 1 /PaintType 1 /TilingType 1 /BBox [0 0 10 10] /XStep 10 /YStep 10 /Resources << /Font << /F2 6 0 R >> >>', data: `BT /F2 12 Tf 0 0 Td ${hex4('token ' + GH)} Tj ET`, flate: true }])), bp.WHY.secret);
  // a font no set of the document's fonts names: the text cannot be read, so the file is refused
  refused(scan(t0page(words('cover'), [{ data: `BT /F9 12 Tf 72 700 Td ${hex4('Quarterly')} Tj ET`, flate: true }])), bp.WHY.fontText);
  const ok = t0page(words('cover'), [orphan('Quarterly figures')]);
  taken(scan(ok), ok);
});

test('#10780 review 1: an update that replaces a page, directly or in an object stream, still has the old content read; the newer page is the one walked', () => {
  // The update redefines page 3 with new contents; the old stream (object 4) still holds the key.
  const base = t0page(`BT /F2 12 Tf 72 720 Td ${hex4('token ' + GH)} Tj ET`, []);
  const upd = Buffer.concat([base, Buffer.from('3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> /Contents 9 0 R >>\nendobj\n9 0 obj\n<< /Length 37 >>\nstream\nBT /F1 12 Tf 72 720 Td (cover) Tj ET\nendstream\nendobj\n', 'latin1')]);
  refused(scan(upd), bp.WHY.secret);
  // A newer page 3 inside an object stream wins over the older direct one: its contents (object 9) show the key.
  const page3 = '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R /F9 6 0 R >> >> /Contents 9 0 R >>';
  const stm = (shown) => {
    const head = '3 0\n';
    const body = Buffer.from(head + page3, 'latin1');
    const c = `BT /F9 12 Tf 72 720 Td ${hex4(shown)} Tj ET`;
    return Buffer.from(`8 0 obj\n<< /Type /ObjStm /N 1 /First ${head.length} /Length ${body.length} >>\nstream\n${body.toString('latin1')}\nendstream\nendobj\n9 0 obj\n<< /Length ${c.length} >>\nstream\n${c}\nendstream\nendobj\n`, 'latin1');
  };
  const clean = t0page(words('cover'), []);
  refused(scan(Buffer.concat([clean, stm('token ' + GH)])), bp.WHY.secret);
  const ok = Buffer.concat([clean, stm('Quarterly figures')]);
  taken(scan(ok), ok);
});

test('#10780 review 1: a value cut into runs on one baseline is read whole (CONTROL: the same runs on two lines are taken)', () => {
  const two = (y2) => page(`BT /F1 12 Tf 1 0 0 1 72 700 Tm (password: hun) Tj 1 0 0 1 160 ${y2} Tm (ter2xyz9qv) Tj ET`);
  refused(scan(two(700)), bp.WHY.secret);
  refused(scan(page('BT /F1 12 Tf 72 700 Td (password: hun) Tj ET BT /F1 12 Tf 1 0 0 1 160 700 Tm (ter2xyz9qv) Tj ET')), bp.WHY.secret);
  const ok = two(650);
  taken(scan(ok), ok);
});

test('#10780 review 1: a file attached through a nested file specification, /Type or not, is refused (CONTROL: an annotation without one is taken)', () => {
  const att = (fs) => page(words('cover'), { pageExtra: '/Annots [6 0 R]', more: [`<< /Type /Annot /Subtype /FileAttachment /Rect [0 0 10 10] ${fs} >>`, { data: 'hello', flate: true }] });
  refused(scan(att('/FS << /F (a.txt) /EF << /F 7 0 R >> >>')), bp.WHY.embedded);
  const ok = att('/Contents (a note)');
  taken(scan(ok), ok);
});

test('#10780 review 1: a value hidden in a name by #xx escapes is read decoded (CONTROL: an ordinary escaped name is taken)', () => {
  const hid = '/' + [...GH].map((c) => '#' + c.charCodeAt(0).toString(16)).join('');
  refused(scan(page(words('cover'), { more: [`<< /Custom ${hid} >>`], trailer: '/Root 1 0 R /Info 6 0 R' })), bp.WHY.secret);
  const ok = page(words('cover'), { more: ['<< /Custom /Quarterly#20Report >>'], trailer: '/Root 1 0 R /Info 6 0 R' });
  taken(scan(ok), ok);
});

test('#10780 review 1: a font map with many ranges reads a long page quickly, and overlapping ranges give the first one in the file', () => {
  const N = 40000;
  const code = (k) => (0x4000 + k).toString(16).padStart(4, '0');
  const many = Array.from({ length: N }, (_, k) => `<${code(k)}> <${code(k)}> <0041>`).join(' ');
  // The identity range comes first; a later range over the same codes would turn every letter into Z.
  const cmap = (first, later) => `begincmap 1 begincodespacerange <0000> <FFFF> endcodespacerange 2 beginbfrange ${first} ${later} endbfrange ${N} beginbfrange ${many} endbfrange endcmap`;
  const doc = (map, content) => pdf([
    '<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F2 5 0 R >> >> /Contents 4 0 R >>',
    { data: content, flate: true },
    '<< /Type /Font /Subtype /Type0 /BaseFont /X /Encoding /Identity-H /ToUnicode 6 0 R >>',
    { data: map, flate: true }]);
  const last = '<' + code(N - 1).repeat(200000) + '>';                // the last range, 200000 times
  const ok = doc(cmap('<0020> <007E> <0020>', '<0020> <007E> <005A>'), `BT /F2 12 Tf 72 720 Td ${last} Tj ET`);
  const t0 = Date.now();
  taken(scan(ok), ok);
  assert.ok(Date.now() - t0 < 4000, `read in ${Date.now() - t0} ms`);
  refused(scan(doc(cmap('<0020> <007E> <0020>', '<0020> <007E> <005A>'), `BT /F2 12 Tf 72 720 Td ${hex4('token ' + GH)} Tj ET`)), bp.WHY.secret);
  const z = doc(cmap('<0020> <007E> <005A>', '<0020> <007E> <0020>'), `BT /F2 12 Tf 72 720 Td ${hex4('token ' + GH)} Tj ET`);
  taken(scan(z), z);                                                   // CONTROL: first range turns it into Zs
  // A wide range last in the file overlaps every other: many distinct codes are still read quickly.
  const wide = doc(cmap('<0020> <007E> <0020>', '<0000> <FFFF> <0041>'), 'BT /F2 12 Tf 72 720 Td <' + Array.from({ length: N }, (_, k) => code(k)).join('').repeat(3) + '> Tj ET');
  const t1 = Date.now();
  taken(scan(wide), wide);
  assert.ok(Date.now() - t1 < 4000, `read in ${Date.now() - t1} ms`);
});

test('#10780 review 1: the root named last in the file is the one walked, in a trailer or a cross-reference stream (CONTROL: clean words under it are taken)', () => {
  // A cross-reference stream early names root 1; the trailer at the end names root 7, whose page shows the text
  // through a font only that page names.
  const doc = (shown) => pdf([
    '<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    { data: 'q 0 0 1 1 re f Q', flate: true }, HELV,
    { dict: '/Type /XRef /Size 13 /W [1 1 1] /Root 1 0 R', data: '' },
    '<< /Type /Catalog /Pages 8 0 R >>', '<< /Type /Pages /Kids [9 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 8 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F7 11 0 R >> >> /Contents 10 0 R >>',
    { data: `BT /F7 12 Tf 72 720 Td ${hex4(shown)} Tj ET`, flate: true },
    '<< /Type /Font /Subtype /Type0 /BaseFont /ABCDEF+Calibri /Encoding /Identity-H /ToUnicode 12 0 R >>',
    { data: T0CMAP, flate: true }], { trailer: '/Root 7 0 R' });
  refused(scan(doc('token ' + GH)), bp.WHY.secret);
  const ok = doc('Quarterly figures');
  taken(scan(ok), ok);
});

/* ---------- review round 2: superseded streams, indirect lengths, the text bound ---------- */

/* `base` with object `n` defined again at the end, as a Flate stream holding `data` (an incremental update). */
const redefine = (base, n, data, dict = '') => {
  const z = zlib.deflateSync(Buffer.from(data, 'latin1'));
  return Buffer.concat([base, Buffer.from(`${n} 0 obj\n<< ${dict} /Filter /FlateDecode /Length ${z.length} >>\nstream\n`, 'latin1'), z, Buffer.from('\nendstream\nendobj\n', 'latin1')]);
};

test('#10780 review 2: a stream an update replaced is still read, whichever definition holds the key (CONTROL: both clean are taken)', () => {
  const old = (t) => page(words('cover'), { more: [{ data: t, flate: true }] });
  refused(scan(redefine(old('aws ' + AKIA), 6, 'nothing here')), bp.WHY.secret);
  refused(scan(redefine(old('nothing here'), 6, 'aws ' + AKIA)), bp.WHY.secret);
  // the page's own content replaced: the old content (with the key) is no page's any more, and still read
  refused(scan(redefine(page(words('token ' + GH)), 4, words('cover'))), bp.WHY.secret);
  // ... and drawn through a composite font, so only reading it as content finds the key
  refused(scan(redefine(t0page(`BT /F2 12 Tf 72 720 Td ${hex4('token ' + GH)} Tj ET`, []), 4, words('cover'))), bp.WHY.secret);
  const ok = redefine(old('nothing here'), 6, 'still nothing');
  taken(scan(ok), ok);
});

test('#10780 review 2: an indirect /Length is read from the last definition of that object (CONTROL: a direct length is taken)', () => {
  const body = words('cover');
  const doc = (lens) => pdf([
    '<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    { dict: '', data: body, filter: '', lengthRef: true }, HELV, ...lens]);
  const withRef = (lens) => Buffer.from(doc(lens).toString('latin1').replace(`/Length ${body.length} >>`, '/Length 6 0 R >>'), 'latin1');
  const ok = withRef([String(body.length)]);
  taken(scan(ok), ok);
  const later = Buffer.concat([withRef(['3']), Buffer.from(`6 0 obj\n${body.length}\nendobj\n`, 'latin1')]);
  taken(scan(later), later);
  refused(scan(withRef(['3'])), bp.WHY.damaged);                       // the only definition is wrong: damaged
  const direct = page(words('cover'), { flate: false });
  taken(scan(direct), direct);
});

test('#10780 review 2: a PDF whose text is past the bound a text file gets is refused as too big (CONTROL: a short page is taken)', () => {
  refused(scan(page(words('lorem ipsum '.repeat(Math.ceil(bp.MAX_TEXT / 24))))), bp.WHY.tooBig);
  assert.ok(bp.MAX_TEXT <= require('./backupsnapshot').MAX_TEXT, 'no more text than a text file is masked on the board\'s thread');
  const ok = page(words('lorem ipsum '.repeat(1000)));
  taken(scan(ok), ok);
});

test('#10780 review 3: content no page draws is read when its first shown string is far from its BT (CONTROL: clean words are taken)', () => {
  const pad = '1 0 0 1 72 700 Tm '.repeat(300);   // about 5,400 characters before the show
  const orphan = (t) => ({ data: `BT /F2 12 Tf ${pad}${hex4(t)} Tj ET`, flate: true });
  refused(scan(t0page(words('cover'), [orphan('token ' + GH)])), bp.WHY.secret);
  const ok = t0page(words('cover'), [orphan('Quarterly figures')]);
  taken(scan(ok), ok);
});

/* A file of about 200 KB: the decode budget is 100 times the file, so the content below is decoded and reaches the
   check, rather than being refused as too big first (as it would be in a small file). */
const PAD200K = { dict: '/Type /XObject /Subtype /Image /Width 500 /Height 400 /ColorSpace /DeviceGray /BitsPerComponent 8', data: Buffer.alloc(200000), flate: false };

test('#10780 review 3: deciding whether unreached content shows text takes linear time (3,000,000 BT tokens; the windowed test took 15 s)', () => {
  const t0 = Date.now();
  const r = scan(t0page(words('cover'), [PAD200K, { data: 'BT '.repeat(3000000) + '(x) Tj', flate: true }]));
  assert.ok(Date.now() - t0 < 3000, 'took ' + (Date.now() - t0) + ' ms');
  refused(r, bp.WHY.fontText);   // a show with no font set: it reached the check, and cannot be read back
});

test('#10780 review 3: ASCII85 stops at the stream limit while it decodes, not after (CONTROL: the limit itself decodes; a file chaining it under deflate is too big)', () => {
  const zs = (n) => Buffer.from('z'.repeat(n) + '~>', 'latin1');
  assert.throws(() => bp.ascii85(zs(bp.MAX_STREAM / 4 + 1)), (e) => e.why === bp.WHY.tooBig);
  assert.equal(bp.ascii85(zs(bp.MAX_STREAM / 4)).length, bp.MAX_STREAM, 'CONTROL: exactly the limit');
  assert.throws(() => bp.ascii85(zs(10), 39), (e) => e.why === bp.WHY.tooBig, 'the remaining budget of the file bounds it too (review 5)');
  assert.equal(bp.ascii85(zs(10), 40).length, 40);
  const chain = (n) => page(words('cover'), { more: [PAD200K, { dict: '/Type /XObject /Subtype /Form /BBox [0 0 1 1]', data: zlib.deflateSync(zs(n)), filter: '/Filter [/FlateDecode /ASCII85Decode]' }] });
  refused(scan(chain(17 * 1024 * 1024)), bp.WHY.tooBig);
  const ok = chain(64);
  taken(scan(ok), ok);
});

test('#10780 review 3: an inline image is image data, not text: ASCII85 noise is taken (CONTROL: a key among its bytes is still refused)', () => {
  const noise = a85(NOISE.subarray(0, 400));
  const ok = page(`q BI /W 20 /H 20 /CS /G /BPC 8 /F /A85 ID ${noise}~> EI Q ` + words('cover'));
  taken(scan(ok), ok);
  refused(scan(page(`q BI /W 20 /H 20 /CS /G /BPC 8 /F /A85 ID ${noise}${GH}~> EI Q ` + words('cover'))), bp.WHY.secret);
});

test('#10780 review 5: content no page draws is matched to the fonts in linear time when many pages repeat one font map (CONTROL: taken)', () => {
  const N = 6000;
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Kids [${Array.from({ length: N }, (_, k) => `${4 + k} 0 R`).join(' ')}] /Count ${N} >>`, HELV];
  for (let k = 0; k < N; k++) objs.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> >>');
  for (let k = 0; k < N; k++) objs.push({ data: 'BT /F1 1 Tf (a) Tj ET' });
  const f = pdf(objs);
  const t0 = Date.now();
  taken(scan(f), f);
  assert.ok(Date.now() - t0 < 3000, 'took ' + (Date.now() - t0) + ' ms (quadratic took about 8 s)');
});

test('#10780 review 5: RunLength content is read (CONTROL: clean is taken), and its output is bounded while it decodes', () => {
  const rle = (t) => Buffer.concat([Buffer.from([t.length - 1]), Buffer.from(t, 'latin1'), Buffer.from([128])]);
  const withRle = (t) => page(words('cover'), { more: [{ dict: '/Type /XObject /Subtype /Form /BBox [0 0 1 1]', data: rle(t), filter: '/Filter /RunLengthDecode' }] });
  refused(scan(withRle('token ' + GH)), bp.WHY.secret);
  const ok = withRle('A plain note');
  taken(scan(ok), ok);
  const run = Buffer.from([0x81, 0x41, 128]);   // one byte repeated 128 times
  assert.throws(() => bp.runLength(run, 127), (e) => e.why === bp.WHY.tooBig);
  assert.equal(bp.runLength(run, 128).length, 128, 'CONTROL: exactly the limit');
  assert.deepEqual(bp.runLength(Buffer.from([2, 65, 66, 67, 0x81, 68, 128])), Buffer.from('ABC' + 'D'.repeat(128)), 'literal and repeated runs, byte for byte');
  // under deflate: 80 MB from a small file is refused as too big, quickly
  const bomb = Buffer.alloc(2 * 640000, 0x81); for (let i = 1; i < bomb.length; i += 2) bomb[i] = 0x41;
  const t0 = Date.now();
  refused(scan(page(words('cover'), { more: [PAD200K, { dict: '/Type /XObject /Subtype /Form /BBox [0 0 1 1]', data: zlib.deflateSync(Buffer.concat([bomb, Buffer.from([128])])), filter: '/Filter [/FlateDecode /RunLengthDecode]' }] })), bp.WHY.tooBig);
  assert.ok(Date.now() - t0 < 3000, 'took ' + (Date.now() - t0) + ' ms');
});

test('#10780 review 5: runs on one baseline that join into the masking placeholder are refused (CONTROL: on two lines, taken)', () => {
  refused(scan(page('BT /F1 12 Tf 72 720 Td (\x95\x95) Tj 30 0 Td (\x95\x95 note) Tj ET')), bp.WHY.unchecked);
  const ok = page('BT /F1 12 Tf 72 720 Td (\x95\x95) Tj 0 -20 Td (\x95\x95 note) Tj ET');
  taken(scan(ok), ok);
});

test('#10780 review 5: matching unreached content to fonts has a work budget across the file (CONTROL: fewer streams are taken)', () => {
  // 2000 pages, each map naming the same 20 fonts plus one of its own (so no two are equal), and streams no page draws
  // each using a different pair of the 20: every pair has 2000 maps to look through.
  const N = 2000;
  const common = Array.from({ length: 20 }, (_, i) => `/A${i} 3 0 R`).join(' ');
  const build = (pairs) => {
    const objs = ['<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Kids [${Array.from({ length: N }, (_, k) => `${4 + k} 0 R`).join(' ')}] /Count ${N} >>`, HELV];
    for (let k = 0; k < N; k++) objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << ${common} /U${k} 3 0 R >> >> >>`);
    let n = 0;
    for (let i = 0; i < 20 && n < pairs; i++) for (let j = i + 1; j < 20 && n < pairs; j++, n++) objs.push({ data: `BT /A${i} 1 Tf (a) Tj /A${j} 1 Tf (b) Tj ET` });
    return pdf(objs);
  };
  const t0 = Date.now();
  refused(scan(build(190)), bp.WHY.tooBig);
  assert.ok(Date.now() - t0 < 3000, 'took ' + (Date.now() - t0) + ' ms');
  const ok = build(20);
  taken(scan(ok), ok);
});

test('#10780 review 5: the budget is charged per distinct font map and from the rarest name (CONTROL: such files are taken, quickly)', () => {
  const N = 3000;
  const head = () => ['<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Kids [${Array.from({ length: N }, (_, k) => `${4 + k} 0 R`).join(' ')}] /Count ${N} >>`, HELV];
  const pg = (fonts) => `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << ${fonts} >> >> >>`;
  // every page repeats one map of ten fonts; 45 streams use different pairs of them (one map, not 3000, to look through)
  const same = head();
  const ten = Array.from({ length: 10 }, (_, i) => `/A${i} 3 0 R`).join(' ');
  for (let k = 0; k < N; k++) same.push(pg(ten));
  for (let i = 0; i < 10; i++) for (let j = i + 1; j < 10; j++) same.push({ data: `BT /A${i} 1 Tf (a) Tj /A${j} 1 Tf (b) Tj ET` });
  // every page has a common font and one of its own; each stream uses the common one and one page's own
  const rare = head();
  for (let k = 0; k < N; k++) rare.push(pg(`/A 3 0 R /U${k} 3 0 R`));
  for (let k = 0; k < N; k++) rare.push({ data: `BT /A 1 Tf (a) Tj /U${k} 1 Tf (b) Tj ET` });
  for (const objs of [same, rare]) {
    const f = pdf(objs);
    const t0 = Date.now();
    taken(scan(f), f);
    assert.ok(Date.now() - t0 < 3000, 'took ' + (Date.now() - t0) + ' ms');
  }
});

test('#10780 review 6: an inline image with a filter is decoded before its check (CONTROL: clean pixels under the same filter are taken)', () => {
  const inline = (filter, data) => page(`q BI /W 20 /H 20 /CS /G /BPC 8 ${filter} ID ${data.toString('latin1')} EI Q ` + words('cover'));
  const keyed = Buffer.from('password = "Hunter2Secret99xq" ' + GH);
  refused(scan(inline('/F /Fl', zlib.deflateSync(keyed))), bp.WHY.secret);
  refused(scan(inline('/Filter [/AHx]', Buffer.from(keyed.toString('hex') + '>'))), bp.WHY.secret);
  const ok = inline('/F /Fl', zlib.deflateSync(NOISE.subarray(0, 400)));
  taken(scan(ok), ok);
  // decode parameters, or a filter key with no readable value, are refused
  refused(scan(inline('/F /Fl /DP << /Predictor 12 >>', zlib.deflateSync(NOISE.subarray(0, 400)))), bp.WHY.damaged);
  refused(scan(inline('/F 7', NOISE.subarray(0, 400))), bp.WHY.damaged);
});

test('#10780 review 7: a compressed file or another PDF inside a stream is refused, as at the top level (CONTROL: the same bytes uncompressed are read)', () => {
  const keyed = Buffer.from('password = "Hunter2Secret99xq" ' + GH);
  const clean = Buffer.from('a short note about the garden '.repeat(20));
  const inStream = (data, flate) => page(words('cover'), { more: [{ data: data.toString('latin1'), flate }] });
  refused(scan(inStream(zlib.gzipSync(keyed), true)), bp.WHY.embedded);       // gzip under Flate
  refused(scan(inStream(zlib.gzipSync(clean), false)), bp.WHY.embedded);      // raw gzip, even of clean text: not opened
  refused(scan(inStream(Buffer.concat([Buffer.from('PK\x03\x04', 'latin1'), clean]), true)), bp.WHY.embedded);
  const ok = inStream(clean, true);
  taken(scan(ok), ok);
});

test('#10780 review 7: an inline image in content no page draws has its own filter decoded too (CONTROL: clean pixels taken)', () => {
  const unreached = (data) => page(words('cover'), { more: [{ data: `q BI /W 20 /H 20 /CS /G /BPC 8 /F /Fl ID ${data.toString('latin1')} EI Q` }] });
  refused(scan(unreached(zlib.deflateSync(Buffer.from('password = "Hunter2Secret99xq" ' + GH)))), bp.WHY.secret);
  const two = page(words('cover'), { more: [{ data: `q BI /W 20 /H 20 /CS /G /BPC 8 /F /Fl ID ${zlib.deflateSync(NOISE.subarray(0, 400)).toString('latin1')} EI Q q BI /W 20 /H 20 /CS /G /BPC 8 /F /Fl ID ${zlib.deflateSync(Buffer.from('password = "Hunter2Secret99xq" ' + GH)).toString('latin1')} EI Q` }] });
  refused(scan(two), bp.WHY.secret);                                           // the second of two
  const ok = unreached(zlib.deflateSync(NOISE.subarray(0, 400)));
  taken(scan(ok), ok);
  // no EI: the search ends and the stream is read as it is, nothing thrown
  const open = page(words('cover'), { more: [{ data: 'q BI /W 2 /H 2 /CS /G /BPC 8 ID abcd Q' }] });
  taken(scan(open), open);
});

test('#10780 review 8: content no page draws is read when a token touches a delimiter, or sets a font with no BT (CONTROL: clean words are taken)', () => {
  const forms = [
    (t) => `BT/F2 12 Tf 72 700 Td${hex4(t)}Tj ET`,          // no white space after BT, none before or after Tj
    (t) => `/F2 12 Tf ${hex4(t)} Tj`,                       // a font and a show, with no BT at all
    (t) => `BT /F2 12 Tf[${hex4(t)}]TJ ET`,                 // TJ right after its array
    (t) => `/F2 12 Tf ${hex4(t)}Tj%`,                       // the only show ends at a comment, not white space
  ];
  // a show with no font set refuses the file, BT touching its string or not (CONTROL: spaced the same)
  refused(scan(t0page(words('cover'), [{ data: `BT${hex4('Quarterly')}Tj ET`, flate: true }])), bp.WHY.fontText);
  refused(scan(t0page(words('cover'), [{ data: `BT ${hex4('Quarterly')} Tj ET`, flate: true }])), bp.WHY.fontText);
  for (const f of forms) {
    refused(scan(t0page(words('cover'), [{ data: f('token ' + GH), flate: true }])), bp.WHY.secret);
    const ok = t0page(words('cover'), [{ data: f('Quarterly figures'), flate: true }]);
    taken(scan(ok), ok);
  }
});

/* A page drawn in a composite font whose ToUnicode map is given. */
const mapDoc = (map, content) => pdf([
  '<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
  '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F2 5 0 R >> >> /Contents 4 0 R >>',
  { data: content, flate: true },
  '<< /Type /Font /Subtype /Type0 /BaseFont /X /Encoding /Identity-H /ToUnicode 6 0 R >>',
  { data: map, flate: true }]);

test('#10780 review 8: a font map full of begin words with no end, or a range array with no closing bracket, is read in linear time (CONTROL: its text is still read)', () => {
  const good = 'begincmap 1 begincodespacerange <0000> <FFFF> endcodespacerange 1 beginbfrange <0020> <007E> <0020> endbfrange ';
  const shown = `BT /F2 12 Tf 72 720 Td ${hex4('Quarterly figures')} Tj ET`;
  // each about 900 KB decoded, under the 1 MB floor of the unpack limit; the old matching took seconds on each
  const fill = (s) => s.repeat(Math.floor(900000 / s.length));
  for (const junk of [fill('beginbfrange '), fill('beginbfchar '), fill('begincodespacerange '),
    'beginbfrange ' + fill('<00> <FF> [') + ' endbfrange ']) {
    const doc = mapDoc(good + junk + 'endcmap', shown);
    const t0 = Date.now();
    taken(scan(doc), doc);
    assert.ok(Date.now() - t0 < 1500, `read in ${Date.now() - t0} ms`);
  }
  refused(scan(mapDoc(good + 'beginbfrange '.repeat(1000) + 'endcmap', `BT /F2 12 Tf 72 720 Td ${hex4('token ' + GH)} Tj ET`)), bp.WHY.secret);
  // a range after an array with no closing bracket is still read, as it was before (CONTROL: without it the text is unreadable)
  const after = (r) => mapDoc(`begincmap 1 begincodespacerange <0000> <FFFF> endcodespacerange 2 beginbfrange <0000> <0001> [ ${r} endbfrange endcmap`, shown);
  const read = after('<0020> <007E> <0020>');
  taken(scan(read), read);
  refused(scan(after('')), bp.WHY.fontText);
});

test('#10780 review 8: many codespace ranges cost no time per shown string, and a range with an empty end matches no code', () => {
  // 60,000 one-code ranges from FFFF down, then the one holding the text, so a search range by range reaches it last;
  // 720 KB, under the 1 MB floor of the unpack limit
  const one = (k) => { const h = (0xffff - k).toString(16).padStart(4, '0'); return `<${h}><${h}>`; };
  const ranges = Array.from({ length: 59999 }, (_, k) => one(k)).join('') + '<0020><007E>';
  const map = `begincmap 60000 begincodespacerange ${ranges} endcodespacerange 1 beginbfrange <0020> <007E> <0020> endbfrange endcmap`;
  // many short strings (the code lengths were worked out per string), then one long one (each glyph searched every range)
  for (const content of ['BT /F2 12 Tf ' + `${hex4('Q')} Tj `.repeat(8000) + 'ET', `BT /F2 12 Tf ${hex4('Q'.repeat(40000))} Tj ET`]) {
    const doc = mapDoc(map, content);
    const t0 = Date.now();
    taken(scan(doc), doc);
    assert.ok(Date.now() - t0 < 1500, `read in ${Date.now() - t0} ms`);
  }
  // <0000> <> names no range, so no code is in it and the text cannot be read, key or not
  const empty = (t) => mapDoc('begincmap 1 begincodespacerange <0000> <> endcodespacerange 1 beginbfrange <0020> <007E> <0020> endbfrange endcmap',
    `BT /F2 12 Tf 72 720 Td ${hex4(t)} Tj ET`);
  refused(scan(empty('Quarterly figures')), bp.WHY.fontText);
  refused(scan(empty('token ' + GH)), bp.WHY.fontText);
});

/* A page with two fonts: F1 Helvetica, F2 a composite font whose map turns every code into the letter Z. */
const ZMAP = 'begincmap 1 begincodespacerange <0000> <FFFF> endcodespacerange 1 beginbfrange <0000> <FFFF> <005A> endbfrange endcmap';
const twoFonts = (content, gsFont) => pdf([
  '<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
  `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R /F2 6 0 R >>${gsFont ? ' /ExtGState << /GS1 << /Font [5 0 R 12] >> >>' : ''} >> /Contents 4 0 R >>`,
  { data: content, flate: true }, HELV,
  '<< /Type /Font /Subtype /Type0 /BaseFont /X /Encoding /Identity-H /ToUnicode 7 0 R >>', { data: ZMAP, flate: true }]);
const hex1 = (t) => '<' + Buffer.from(t, 'latin1').toString('hex') + '>';

test('#10780 review 9: the font is restored by Q and set by gs, as a viewer does (CONTROL: clean words are taken)', () => {
  const qQ = (t) => `BT /F1 12 Tf ET q BT /F2 12 Tf ET Q BT 72 720 Td ${hex1(t)} Tj ET`;
  const gs = (t) => `BT /F2 12 Tf /GS1 gs 72 720 Td ${hex1(t)} Tj ET`;
  for (const [f, extg] of [[qQ, false], [gs, true]]) {
    refused(scan(twoFonts(f('token ' + GH), extg)), bp.WHY.secret);
    const ok = twoFonts(f('Quarterly figures'), extg);
    taken(scan(ok), ok);
  }
  // an unmatched Q keeps the font
  const unmatched = twoFonts(`BT /F1 12 Tf Q 72 720 Td ${hex1('token ' + GH)} Tj ET`);
  refused(scan(unmatched), bp.WHY.secret);
});

test('#10780 review 9: a show or font operator with the wrong number of operands is refused as damaged (CONTROL: the right count is taken)', () => {
  for (const c of [`BT /F1 12 Tf 72 720 Td (cover) ${hex1('Quarterly')} Tj ET`, `BT /F1 12 Tf [(cover)] [${hex1('Quarterly')}] TJ ET`,
    `BT /F2 /F1 12 Tf 72 720 Td ${hex1('Quarterly')} Tj ET`, `BT /F1 12 Tf 72 720 Td 1 2 3 (cover) " ET`, `BT /F1 Tf 72 720 Td (cover) Tj ET`]) {
    refused(scan(twoFonts(c)), bp.WHY.damaged);
  }
  const ok = twoFonts(`BT /F1 12 Tf 72 720 Td (cover) Tj [(cover)] TJ (more) ' 1 2 (end) " ET`);
  taken(scan(ok), ok);
});

test('#10780 review 9: an inline image whose data holds an EI token is refused (CONTROL: one ended by a spaced EI is taken)', () => {
  const ei = (sep) => twoFonts(`q BI /W 4 /H 1 /CS /G /BPC 8 ID abcd${sep}EI Q BT /F1 12 Tf 72 720 Td (cover) Tj ET q BI /W 1 /H 1 /CS /G /BPC 8 ID x EI Q`);
  refused(scan(ei('')), bp.WHY.damaged);
  refused(scan(ei('EI/')), bp.WHY.damaged);
  const ok = ei(' ');
  taken(scan(ok), ok);
});

test('#10780 review 9: strings handed to other operators (alt text, ActualText) are read decoded (CONTROL: clean alt text is taken)', () => {
  const alt = (t) => twoFonts(`/Figure << /Alt ${hex1(t)} /ActualText <FEFF${Buffer.from(t, 'utf16le').swap16().toString('hex')}> >> BDC EMC BT /F1 12 Tf 72 720 Td (cover) Tj ET`);
  refused(scan(alt('token ' + GH)), bp.WHY.secret);
  const ok = alt('A chart of quarterly figures');
  taken(scan(ok), ok);
});

test('#10780 review 9: an embedded Type 1 font with no /Encoding is read only through a ToUnicode map (CONTROL: the standard font, and the same font with a map, are taken)', () => {
  const t1 = (desc, extra = []) => pdf([
    '<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    { data: 'BT /F1 12 Tf 72 720 Td (Quarterly figures) Tj ET', flate: true },
    `<< /Type /Font /Subtype /Type1 /BaseFont /CMTT10 /FirstChar 32 /LastChar 126 ${desc} >>`, ...extra]);
  const embedded = t1('/FontDescriptor 6 0 R', ['<< /Type /FontDescriptor /FontName /CMTT10 /Flags 32 /FontFile 7 0 R >>', { data: 'not a real font program', flate: true }]);
  refused(scan(embedded), bp.WHY.fontText);
  const standard = t1('');                                         // Helvetica-like: no program, the standard encoding
  taken(scan(standard), standard);
  const mapped = t1('/FontDescriptor 6 0 R /ToUnicode 8 0 R', ['<< /Type /FontDescriptor /FontName /CMTT10 /Flags 32 /FontFile 7 0 R >>', { data: 'not a real font program', flate: true },
    { data: 'begincmap 1 begincodespacerange <00> <FF> endcodespacerange 1 beginbfrange <20> <7E> <0020> endbfrange endcmap', flate: true }]);
  taken(scan(mapped), mapped);
});

test('#10780 review 10: an older page version drawn in a font whose name the new page reuses is read through its own font (CONTROL: the same update with no key is taken)', () => {
  const build = (secret, inStream = false) => {
    const chars = [...new Set(secret)];
    const hex = (n) => n.toString(16).padStart(4, '0');
    const codes = [...secret].map((c) => hex(chars.indexOf(c) + 1)).join('');
    const tu = '/CIDInit /ProcSet findresource begin 12 dict begin begincmap\n1 begincodespacerange <0000> <FFFF> endcodespacerange\n'
      + `${chars.length} beginbfchar\n${chars.map((c, i) => `<${hex(i + 1)}> <${hex(c.charCodeAt(0))}>`).join('\n')}\nendbfchar\nendcmap end end`;
    const st = (n, body) => `${n} 0 obj\n<< /Length ${body.length} >>\nstream\n${body}\nendstream\nendobj\n`;
    // the first page version inside an object stream, as Acrobat writes from PDF 1.5
    const objStm = (page) => { const head = '3 0 '; const body = head + page; return `10 0 obj\n<< /Type /ObjStm /N 1 /First ${head.length} /Length ${body.length} >>\nstream\n${body}\nendstream\nendobj\n`; };
    let p = '%PDF-1.7\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n'
      + (inStream ? objStm('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>')
        : '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>\nendobj\n')
      + st(4, `BT /F1 12 Tf 72 700 Td <${codes}> Tj ET`)
      + '5 0 obj\n<< /Type /Font /Subtype /Type0 /BaseFont /AAAAAA+X /Encoding /Identity-H /DescendantFonts [6 0 R] /ToUnicode 7 0 R >>\nendobj\n'
      + '6 0 obj\n<< /Type /Font /Subtype /CIDFontType2 /BaseFont /AAAAAA+X /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> >>\nendobj\n'
      + st(7, tu) + 'trailer\n<< /Root 1 0 R /Size 10 >>\n%%EOF\n';
    p += '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 9 0 R >> >> /Contents 8 0 R >>\nendobj\n'
      + st(8, 'BT /F1 12 Tf 72 700 Td (Hello world) Tj ET')
      + '9 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\nendobj\ntrailer\n<< /Root 1 0 R /Size 10 /Prev 9 >>\n%%EOF\n';
    return Buffer.from(p, 'latin1');
  };
  for (const inStream of [false, true]) {
    refused(scan(build('key sk-ant-api03-' + 'Zq7Hn2Vb8Lk4Xw9Tc3Rm6Yd1Fs5Gj0Pa'.repeat(3), inStream)));
    const plain = build('Quarterly figures for the board', inStream);
    taken(scan(plain), plain);
  }
});

test('#10780 review 10 (Renet): a saved change that writes a font, its map or a resources object again with other content is refused by name (CONTROL: written again unchanged, taken)', () => {
  const st = (n, body) => `${n} 0 obj\n<< /Length ${body.length} >>\nstream\n${body}\nendstream\nendobj\n`;
  const head = '%PDF-1.7\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n'
    + '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources 6 0 R /Contents 4 0 R >>\nendobj\n'
    + st(4, 'BT /F1 12 Tf 72 700 Td <0102> Tj ET')
    + '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding /ToUnicode 7 0 R >>\nendobj\n'
    + '6 0 obj\n<< /Font << /F1 5 0 R >> >>\nendobj\n'
    + st(7, 'begincmap 1 begincodespacerange <00> <FF> endcodespacerange 2 beginbfchar <01> <0048> <02> <0069> endbfchar endcmap')
    + 'trailer\n<< /Root 1 0 R /Size 8 >>\n%%EOF\n';
  const tail = 'trailer\n<< /Root 1 0 R /Size 8 /Prev 9 >>\n%%EOF\n';
  const again = [
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>\nendobj\n',
    st(7, 'begincmap 1 begincodespacerange <00> <FF> endcodespacerange 2 beginbfchar <01> <004F> <02> <004B> endbfchar endcmap'),
    '6 0 obj\n<< /Font << /F1 5 0 R /F2 5 0 R >> >>\nendobj\n',
  ];
  for (const a of again) refused(scan(Buffer.from(head + a + tail, 'latin1')), bp.WHY.fontText);
  // (Renet) a descendant-font array and a /Differences array, each its own object, written again
  const cid = '%PDF-1.7\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n'
    + '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R /F2 10 0 R >> >> /Contents 4 0 R >>\nendobj\n'
    + st(4, 'BT /F1 12 Tf 72 700 Td <0001> Tj /F2 12 Tf (A) Tj ET')
    + '5 0 obj\n<< /Type /Font /Subtype /Type0 /BaseFont /X /Encoding /Identity-H /DescendantFonts 6 0 R /ToUnicode 7 0 R >>\nendobj\n'
    + '6 0 obj\n[8 0 R]\nendobj\n'
    + st(7, 'begincmap 1 begincodespacerange <0000> <FFFF> endcodespacerange 1 beginbfchar <0001> <0048> endbfchar endcmap')
    + '8 0 obj\n<< /Type /Font /Subtype /CIDFontType2 /BaseFont /X /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> >>\nendobj\n'
    + '9 0 obj\n<< /Type /Font /Subtype /CIDFontType2 /BaseFont /Y /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> >>\nendobj\n'
    + '10 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding 11 0 R >>\nendobj\n'
    + '11 0 obj\n<< /Type /Encoding /BaseEncoding /WinAnsiEncoding /Differences 12 0 R >>\nendobj\n12 0 obj\n[65 /B]\nendobj\n'
    + 'trailer\n<< /Root 1 0 R /Size 13 >>\n%%EOF\n';
  const cidTail = 'trailer\n<< /Root 1 0 R /Size 13 /Prev 9 >>\n%%EOF\n';
  for (const a of ['6 0 obj\n[9 0 R]\nendobj\n', '12 0 obj\n[65 /C]\nendobj\n']) refused(scan(Buffer.from(cid + a + cidTail, 'latin1')), bp.WHY.fontText);
  const cidSame = Buffer.from(cid + '6 0 obj\n[8 0 R]\nendobj\n' + cidTail, 'latin1');
  taken(scan(cidSame), cidSame);
  // the page's font dictionary as its own object, written again
  const head2 = head.replace('/Resources 6 0 R', '/Resources << /Font 6 0 R >>').replace('6 0 obj\n<< /Font << /F1 5 0 R >> >>', '6 0 obj\n<< /F1 5 0 R >>');
  assert.notEqual(head2, head);
  refused(scan(Buffer.from(head2 + '6 0 obj\n<< /F1 5 0 R /F2 5 0 R >>\nendobj\n' + tail, 'latin1')), bp.WHY.fontText);
  const same = Buffer.from(head + '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding /ToUnicode 7 0 R >>\nendobj\n' + tail, 'latin1');
  taken(scan(same), same);
});

/* kosmos#10787: a PDF holding ordinary links is kept, as a text file is (the plain-text option). */
test('#10787 a PDF with a commit link, a tree link, a dated news link or a slug is taken (CONTROL: a random run in the same place is refused)', () => {
  for (const text of [
    'https://github.com/GardenTools/garden-tools-contracts/commit/109778c17c7020618ea4e035efb9f0f9b82d43ca',
    'https://github.com/GardenTools/garden-tools-contracts/tree/f6fea85717b1a09300c7a783554696a0d6f3df12/contracts',
    'https://example.com/2026/06/17/garden-club-closes-38m-funding-round-help-companies-automate-repetitive-work/',
    'r03-testing-and-fuzzing-opportunities-phase-1',   // both refused by the random-run rule without the option (measured)
  ]) {
    const buf = page(words(text));
    taken(scan(buf), buf);
  }
  refused(scan(page(words('https://github.com/someone/project/tree/' + 'aZ9kQ2mX7pL4wR8t' + 'Y1uI6oP3sD5fG0hJ'))), bp.WHY.secret);
  refused(scan(page(words('https://github.com/GardenTools/garden-tools-contracts/commit/109778c17c7020618ea4e035efb9f0f9b82d43ca ' + GH))), bp.WHY.secret);   // a named key beside a plain link still refuses
});
