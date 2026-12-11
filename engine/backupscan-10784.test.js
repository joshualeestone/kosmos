'use strict';
require('../test-support/tmpscope');
/* kosmos#10784: a PNG's deflated text (zTXt, and iTXt with its compression flag) is read like the rest of the
   picture's text. Made-up key values only. */
const test = require('node:test');
const assert = require('node:assert');
const zlib = require('node:zlib');
const bs = require('./backupscan');

const GH = 'ghp_' + 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8';
const scan = (buf) => bs.scanFile('Files/photo.png', buf);
const taken = (buf) => { const r = scan(buf); assert.equal(r.action, 'store', JSON.stringify(r)); assert.ok(r.data.equals(buf), 'taken byte for byte'); };
const refused = (buf) => { const r = scan(buf); assert.equal(r.action, 'skip', JSON.stringify(r)); };

const chunk = (type, data) => {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(body) >>> 0);
  return Buffer.concat([len, body, crc]);
};
const IHDR = (() => { const d = Buffer.alloc(13); d.writeUInt32BE(2, 0); d.writeUInt32BE(2, 4); d[8] = 8; d[9] = 0; return chunk('IHDR', d); })();
const IDAT = chunk('IDAT', zlib.deflateSync(Buffer.from([0, 10, 200, 0, 90, 30])));
const IEND = chunk('IEND', Buffer.alloc(0));
const png = (extra = [], tail = Buffer.alloc(0)) => Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), IHDR, ...extra, IDAT, IEND, tail]);
const kw = (k) => Buffer.from(k + '\0', 'latin1');
const zTXt = (k, text) => chunk('zTXt', Buffer.concat([kw(k), Buffer.from([0]), zlib.deflateSync(Buffer.from(text, 'utf8'))]));
const tEXt = (k, text) => chunk('tEXt', Buffer.concat([kw(k), Buffer.from(text, 'latin1')]));
const iTXt = (k, text, compressed) => chunk('iTXt', Buffer.concat([kw(k), Buffer.from([compressed ? 1 : 0, 0]), Buffer.from('en\0\0', 'latin1'),
  compressed ? zlib.deflateSync(Buffer.from(text, 'utf8')) : Buffer.from(text, 'utf8')]));

test('#10784: a key in a zTXt chunk is refused (CONTROL: the same key in tEXt is refused; clean zTXt is taken)', () => {
  refused(png([zTXt('Comment', 'token ' + GH)]));
  refused(png([tEXt('Comment', 'token ' + GH)]));
  taken(png([zTXt('Software', 'a drawing tool, version 4')]));
});

test('#10784: a key in a compressed iTXt chunk is refused (CONTROL: clean, compressed or not, is taken)', () => {
  refused(png([iTXt('Description', 'token ' + GH, true)]));
  taken(png([iTXt('Description', 'A sunset over the lake', true)]));
  taken(png([iTXt('Description', 'A sunset over the lake', false)]));
});

test('#10784: compressed XMP is read as the picture\'s other text is: its long ids are not keys, a key in it is', () => {
  const xmp = (v) => `<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF><rdf:Description xmpMM:InstanceID="xmp.iid:3f9a1c7e-58b2-4d0a-9e61-7b2c4f8d1a03" xmpMM:DocumentID="xmp.did:7e1b9c42-0a6d-4f3e-8b15-c92d6e4a7f10" dc:title="${v}"/></rdf:RDF></x:xmpmeta>`;
  taken(png([iTXt('XML:com.adobe.xmp', xmp('Lake'), true)]));
  refused(png([iTXt('XML:com.adobe.xmp', xmp(GH), true)]));
});

test('#10784: compressed text that cannot be read is refused: bad deflate data, past 4 MB, a bad method byte', () => {
  refused(png([chunk('zTXt', Buffer.concat([kw('Comment'), Buffer.from([0]), Buffer.from('not deflate data at all')]))]));
  const t0 = Date.now();
  refused(png([zTXt('Comment', 'a'.repeat(5 * 1024 * 1024))]));
  assert.ok(Date.now() - t0 < 3000, 'took ' + (Date.now() - t0) + ' ms');
  refused(png([chunk('zTXt', Buffer.concat([kw('Comment'), Buffer.from([7]), zlib.deflateSync(Buffer.from('fine'))]))]));
  taken(png([zTXt('Comment', 'a'.repeat(1024 * 1024))]));   // CONTROL: 1 MB of plain words is read and taken
});

test('#10784: a compressed text chunk the walk does not reach (after IEND, or past a broken length) is refused (CONTROL: clean bytes after IEND are taken)', () => {
  refused(png([], zTXt('Comment', 'token ' + GH)));
  refused(png([], zTXt('Comment', 'a clean note')));   // not read, so not known clean
  const broken = Buffer.from('ffffff00', 'hex');   // a length past the end of the file
  refused(Buffer.concat([png([]).subarray(0, 33), broken, Buffer.from('zTXt'), png([zTXt('Comment', 'note')]).subarray(33)]));
  taken(png([], Buffer.from('some trailing bytes a tool left')));
});

test('#10784: a file that is not a PNG is read as before (CONTROL: deflated bytes in it are not inflated)', () => {
  const r = bs.scanFile('Files/data.bin', Buffer.concat([Buffer.from('BINARY\0\0'), zTXt('Comment', 'token ' + GH)]));
  assert.equal(r.action, 'store', 'no PNG signature: the deflated key is not read, as before this change');
});

test('#10784: the bound is exact: in a file of 42 KB or more, 4 MB of text is read and one byte more is refused', () => {
  const big = chunk('prVt', Buffer.alloc(42 * 1024));   // 100 times this passes 4 MB, so the 4 MB ceiling applies
  taken(png([big, zTXt('Comment', 'a'.repeat(4 * 1024 * 1024))]));
  refused(png([big, zTXt('Comment', 'a'.repeat(4 * 1024 * 1024 + 1))]));
  refused(png([big, zTXt('Comment', 'a'.repeat(3 * 1024 * 1024)), zTXt('Comment', 'a'.repeat(1024 * 1024 + 1))]));   // across chunks
});

test('#10784: compressed XMP gets the picture\'s XMP rule (an xmpDM:key attribute name is not a key; CONTROL: a key as its value is)', () => {
  const xmp = (v) => `<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF><rdf:Description xmpDM:key="${v}" dc:title="Lake"/></rdf:RDF></x:xmpmeta>`;
  taken(png([iTXt('XML:com.adobe.xmp', xmp('keywordExt_123e4567'), true)]));   // as the media test in backupscan.test.js
  refused(png([iTXt('XML:com.adobe.xmp', xmp(GH), true)]));
});

test('#10784 review 1: compressed text gets the same views as plain text: UTF-16, and a key split by a NUL or a control byte (CONTROL: the same in tEXt is refused; clean UTF-16 is taken)', () => {
  const z = (k, buf) => chunk('zTXt', Buffer.concat([kw(k), Buffer.from([0]), zlib.deflateSync(buf)]));
  const k16 = Buffer.from('token ' + GH, 'utf16le');
  const nul = Buffer.from('token ' + GH.slice(0, 12) + '\0' + GH.slice(12), 'latin1');
  const ctl = Buffer.from('token ' + GH.slice(0, 12) + '\x01' + GH.slice(12), 'latin1');
  for (const b of [k16, nul, ctl]) {
    refused(png([z('Comment', b)]));
    refused(png([chunk('tEXt', Buffer.concat([kw('Comment'), b]))]));
  }
  taken(png([z('Comment', Buffer.from('A sunset over the lake, taken in the evening', 'utf16le'))]));
});

test('#10784 review 1: a second deflate stream after the first is refused (CONTROL: one stream is taken)', () => {
  const two = Buffer.concat([zlib.deflateSync(Buffer.from('a clean note')), zlib.deflateSync(Buffer.from('token ' + GH))]);
  refused(png([chunk('zTXt', Buffer.concat([kw('Comment'), Buffer.from([0]), two]))]));
  refused(png([chunk('zTXt', Buffer.concat([kw('Comment'), Buffer.from([0]), zlib.deflateSync(Buffer.from('a clean note')), zlib.deflateSync(Buffer.from('another'))]))]));
  taken(png([zTXt('Comment', 'a clean note')]));
});

test('#10784 review 1: an iTXt compression flag other than 0 or 1 is refused, and so is a length that runs past the end (CONTROL: flag 0 taken)', () => {
  const it = (flag) => chunk('iTXt', Buffer.concat([kw('Description'), Buffer.from([flag, 0]), Buffer.from('en\0\0', 'latin1'), zlib.deflateSync(Buffer.from('token ' + GH))]));
  refused(png([it(2)]));
  taken(png([iTXt('Description', 'A sunset over the lake', false)]));
  const cut = Buffer.concat([Buffer.from('00100000', 'hex'), Buffer.from('zTXt', 'latin1'), Buffer.from('Comment\0\0', 'latin1')]);
  refused(Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), IHDR, IDAT, cut]));
});

test('#10784 review 1: compressed text holding the masking placeholder is refused (CONTROL: the same words without it are taken)', () => {
  refused(png([zTXt('Comment', 'password = ••••Hunter2Secret99xq')]));
  taken(png([zTXt('Comment', 'password = (none set)')]));
});

test('#10784 review 3: a PNG whose chunks would pass for UTF-16 text still has its deflated text read (CONTROL: the same file with clean text is taken)', () => {
  const pad = chunk('prVt', Buffer.from('x'.repeat(5000), 'utf16le'));
  const even = (b) => (b.length % 2 ? Buffer.concat([b, Buffer.from([0])]) : b);
  refused(even(png([pad, zTXt('Comment', 'token ' + GH)])));
  const ok = even(png([pad, zTXt('Comment', 'a clean note')]));
  taken(ok);
});

test('#10784 review 5: the text budget scales with the file: a small file gets 1 MB, a 20 KB file 100 times its size (CONTROL: at the budget, taken)', () => {
  refused(png([zTXt('Comment', 'a'.repeat(1024 * 1024 + 1))]));    // a few KB: the 1 MB floor
  taken(png([zTXt('Comment', 'a'.repeat(1024 * 1024))]));
  const mid = (n) => { const f = png([chunk('prVt', Buffer.alloc(20 * 1024)), zTXt('Comment', 'a'.repeat(n))]); return f; };
  const cap = 100 * mid(2 * 1024 * 1024).length;                    // between the floor and the ceiling
  assert.ok(cap > 1024 * 1024 && cap < 4 * 1024 * 1024);
  taken(mid(2 * 1024 * 1024));
  refused(mid(3 * 1024 * 1024));
  // many empty chunks add no text, and stay quick
  const t0 = Date.now();
  taken(png(Array.from({ length: 20000 }, () => zTXt('Comment', ''))));
  assert.ok(Date.now() - t0 < 3000, 'took ' + (Date.now() - t0) + ' ms');
});

test('#10784 review 6: the iCCP colour profile is inflated and read, UTF-16 descriptions too (CONTROL: an ordinary profile is taken)', () => {
  const iccp = (body) => chunk('iCCP', Buffer.concat([kw('ICC Profile'), Buffer.from([0]), zlib.deflateSync(body)]));
  const prof = (desc) => Buffer.concat([Buffer.alloc(128), Buffer.from('desc', 'latin1'), Buffer.alloc(8), desc, Buffer.alloc(64)]);
  refused(png([iccp(prof(Buffer.from('token ' + GH, 'latin1')))]));
  refused(png([iccp(prof(Buffer.from('token ' + GH, 'utf16le').swap16()))]));     // mluc text is UTF-16BE
  taken(png([iccp(prof(Buffer.from('sRGB IEC61966-2.1', 'utf16le').swap16()))]));
  refused(png([chunk('iCCP', Buffer.concat([kw('ICC Profile'), Buffer.from([0]), Buffer.from('not deflate data')]))]));
  refused(png([chunk('iCCP', Buffer.concat([kw('ICC Profile'), Buffer.from([1]), zlib.deflateSync(prof(Buffer.from('a clean profile', 'latin1')))]))]));   // method 1 does not exist
  refused(png([], iccp(prof(Buffer.from('a clean profile', 'latin1')))));            // after IEND: not read, so not known clean
});

test('#10784 review 6: another PNG inside a chunk is refused (CONTROL: the same chunk without it is taken)', () => {
  const inner = png([zTXt('Comment', 'token ' + GH)]);
  refused(png([chunk('prVt', inner)]));
  taken(png([chunk('prVt', Buffer.from('a private note from the drawing tool'))]));
});

test('#10784 review 6: raw deflate with no zlib header (as Apple writes some profiles) is read too (CONTROL: a key in it is refused; data neither form reads is refused)', () => {
  const raw = (k, body) => chunk(k === 'iCCP' ? 'iCCP' : 'zTXt', Buffer.concat([kw(k === 'iCCP' ? 'ICC Profile' : 'Comment'), Buffer.from([0]), zlib.deflateRawSync(body)]));
  taken(png([raw('iCCP', Buffer.from('Display P3 profile, clean'))]));
  refused(png([raw('iCCP', Buffer.from('token ' + GH))]));
  taken(png([raw('zTXt', Buffer.from('a clean note'))]));
  refused(png([raw('zTXt', Buffer.from('token ' + GH))]));
  refused(png([chunk('zTXt', Buffer.concat([kw('Comment'), Buffer.from([0]), zlib.deflateRawSync(Buffer.from('a')), Buffer.from('trailing')]))]));   // bytes left over
});

test('#10784 review 7: a hex "Raw profile type" body is decoded and read, in zTXt and in plain tEXt (CONTROL: a clean one is taken)', () => {
  const body = (s) => { const h = Buffer.from(s, 'latin1').toString('hex'); return `\nxmp\n${String(s.length).padStart(8)}\n${h.match(/.{1,72}/g).join('\n')}\n`; };
  const xmp = (v) => `<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF><rdf:Description dc:description="${v}"/></rdf:RDF></x:xmpmeta>`;
  refused(png([zTXt('Raw profile type xmp', body(xmp('token ' + GH)))]));
  refused(png([tEXt('Raw profile type xmp', body(xmp('token ' + GH)))]));
  taken(png([zTXt('Raw profile type xmp', body(xmp('A sunset over the lake')))]));
  taken(png([tEXt('Raw profile type xmp', body(xmp('A sunset over the lake')))]));
  taken(png([zTXt('Comment', body(xmp('token ' + GH)).replace(/[^0-9a-f\n ]/g, ''))]));   // another keyword: not decoded
});

test('#10784 review 7: another PNG inside IDAT is refused too; many empty raw-deflate chunks stay quick', () => {
  const inner = png([zTXt('Comment', 'token ' + GH)]);
  refused(Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), IHDR, chunk('IDAT', inner), IEND]));
  const empty = chunk('zTXt', Buffer.concat([kw('Comment'), Buffer.from([0]), zlib.deflateRawSync(Buffer.alloc(0))]));
  const t0 = Date.now();
  taken(png(Array.from({ length: 40000 }, () => empty)));
  assert.ok(Date.now() - t0 < 2000, 'took ' + (Date.now() - t0) + ' ms');
});

test('#10784 review 8: a "Raw profile type" body of spaces is read in linear time, in tEXt and zTXt (CONTROL: a key after the spaces is refused)', () => {
  const spaces = ' '.repeat(400000);
  for (const mk of [tEXt, zTXt]) {
    const t0 = Date.now();
    taken(png([mk('Raw profile type x', spaces)]));
    taken(png([mk('Raw profile type x', '\nx\n' + spaces)]));
    assert.ok(Date.now() - t0 < 1500, 'took ' + (Date.now() - t0) + ' ms');
  }
  const h = Buffer.from('token ' + GH, 'latin1').toString('hex');
  refused(png([tEXt('Raw profile type x', '\nx\n  40\n' + ' '.repeat(100000) + h + '\n')]));
});

test('#10784 review 9: a PNG inside inflated or hex-decoded data is refused, and a profile holding the placeholder is refused (CONTROL: clean ones are taken)', () => {
  const inner = png([zTXt('Comment', 'token ' + GH)]);
  const iccp = (body) => chunk('iCCP', Buffer.concat([kw('ICC Profile'), Buffer.from([0]), zlib.deflateSync(body)]));
  const hexBody = (b) => `\nx\n${String(b.length).padStart(8)}\n${b.toString('hex')}\n`;
  refused(png([zTXt('Comment', inner.toString('latin1'))]));
  refused(png([iccp(inner)]));
  refused(png([tEXt('Raw profile type x', hexBody(inner))]));
  taken(png([iccp(Buffer.from('a clean profile description'))]));
  refused(png([iccp(Buffer.from('password = ••••Hunter2Secret99xq'))]));
  taken(png([iccp(Buffer.from('password = (none set)'))]));
});

test('#10784 review 10: a key with no named shape in any PNG text chunk is refused, as in a .txt file (CONTROL: ordinary words and ids are taken)', () => {
  const RANDOM = 'Zq8Rv2Lm7Xp4Kt9Wb3Nc6Hd1Fs5Gj0Ty';                    // fake, matched only by the random-run rule
  for (const make of [(t) => zTXt('Comment', t), (t) => tEXt('Comment', t), (t) => iTXt('Comment', t, false), (t) => iTXt('Comment', t, true)]) {
    refused(png([make('token ' + RANDOM)]));
    taken(png([make('Made on a sunny afternoon in the garden, image 2024-06-01 #4471')]));
  }
});

test('#10784 review 10: after IEND, a compressed chunk type refuses the file only in a chunk header (CONTROL: a text trailer naming it is taken)', () => {
  taken(png([], Buffer.from('saved by tool; chunks: iTXt tEXt zTXt iCCP')));
  // a zTXt chunk after IEND, whether its length fits or runs past the end
  const hidden = zTXt('C', 'token ' + GH);
  refused(png([], hidden));
  const long = Buffer.from(hidden); long.writeUInt32BE(9999, 0);
  refused(png([], long));
});

test('#10784 review 10: plain text counts against the same text budget as inflated text (CONTROL: under it, taken)', () => {
  // a small file: the budget is its 1 MB floor. Inflated text just under it, then plain text that tips it over.
  const near = zTXt('Comment', 'word '.repeat(Math.floor((1024 * 1024 - 20) / 5)));   // 20 bytes under the budget
  refused(png([near, tEXt('Comment', 'one more line of ordinary words, enough to pass the floor')]));
  taken(png([near, tEXt('Comment', 'short')]));
});

test('#10784 final review: a key in a text chunk keyword or an iTXt translated keyword is refused (CONTROL: ordinary keywords are taken)', () => {
  const RANDOM = 'Zq8Rv2Lm7Xp4Kt9Wb3Nc6Hd1Fs5Gj0Ty';
  const trans = (t) => chunk('iTXt', Buffer.concat([kw('Title'), Buffer.from([0, 0]), Buffer.from('en\0' + t + '\0', 'utf8'), Buffer.from('a quiet picture')]));
  for (const make of [(k) => tEXt(k, 'a quiet picture'), (k) => zTXt(k, 'a quiet picture'), (k) => iTXt(k, 'a quiet picture', false), trans]) {
    refused(png([make('token ' + RANDOM)]));
    taken(png([make('Comment')]));
  }
});
