'use strict';
require('./sourcehash').record(__filename);   // kosmos#10544 c2b: this file decides stored bytes (scan rules hash)
/**
 * kosmos#10780: an office file (Word, Excel, PowerPoint, and their OpenDocument kin) in a backup. They are zips, and
 * engine/backupscan.js skipped every zip because its secret scan cannot read deflated bytes, so no office file was
 * ever backed up. This opens one IN MEMORY, scans what is inside with the backup's own rules, and answers TAKE (the
 * file byte for byte) or REFUSE (with a reason a person can read). Nothing inside is ever rewritten.
 *
 * FAIL CLOSED, the backup's rule: anything this reader does not fully understand refuses the file. In particular:
 *  - The zip must be plain and whole: no zip64, no encryption, stored or deflate only, no archive or entry comment,
 *    one disk, and its records must cover the file end to end with no gap, so there are no bytes the scan never saw.
 *    Each local header must agree with its directory record, each entry must inflate to exactly its stated size, use
 *    exactly its stored bytes, and match its CRC.
 *  - Hard limits on the file, the entry count, each entry's size, the total size and the compression ratio, checked
 *    from the directory BEFORE anything is inflated, and again by inflate's own output cap.
 *  - It must be the office file its name says: [Content_Types].xml for docx/xlsx/pptx, a stored `mimetype` naming the
 *    matching OpenDocument type for odt/ods/odp.
 *  - An embedded object (a nested office file or zip, an OLE object, a macro project, ActiveX) is not opened: refused.
 *  - Text (UTF-8 or UTF-16, by its bytes) is scanned as written, with character references decoded, and with the
 *    markup removed (the inline run tags only; other markup becomes a line break); other parts go through the backup's binary
 *    check. Anything that fires refuses the whole file.
 */
const zlib = require('node:zlib');
const { mask, WITHHELD, UNCHECKED } = require('./secretmask');

const MAX_FILE = 100 * 1024 * 1024;        // the office file itself
const MAX_ENTRIES = 5000;
const MAX_ENTRY = 64 * 1024 * 1024;        // one part, inflated
const MAX_TOTAL = 64 * 1024 * 1024;        // every part together, inflated: the backup's own cap on one file
const MAX_RATIO = 200;                     // inflated : stored, for any part over RATIO_FLOOR
const RATIO_FLOOR = 1024 * 1024;
const MAX_NAME = 1024;
const EMPTY_DEFLATE = Buffer.from([0x03, 0x00]);
/* secretmask passes over a value that starts with its own placeholder, so text holding it is refused, as backupscan
   refuses it in a text file; bullets written as character references count too. */
const PLACEHOLDER = '\u2022\u2022\u2022\u2022';
const BULLET_REF = /&#(?:x0*2022|0*8226);/gi;
const holdsPlaceholder = (t) => t.includes(PLACEHOLDER) || t.replace(BULLET_REF, '\u2022').includes(PLACEHOLDER);
const OLE = Buffer.from('d0cf11e0a1b11ae1', 'hex');   // how Word, Excel and PowerPoint save a password-protected file
/* Text parts are masked twice on the board's thread, so they get the bound a text file gets (backupsnapshot MAX_TEXT,
   4 MB) and a budget for the file as a whole. All parts together may unpack to at most MAX_TOTAL_RATIO times the file. */
const MAX_TEXT_PART = 4 * 1024 * 1024;
const MAX_TEXT_TOTAL = 4 * 1024 * 1024;
const MAX_TOTAL_RATIO = 100;

const OOXML = { docx: 1, xlsx: 1, pptx: 1 };
const ODF = { odt: 'application/vnd.oasis.opendocument.text', ods: 'application/vnd.oasis.opendocument.spreadsheet', odp: 'application/vnd.oasis.opendocument.presentation' };
/** The office endings this reader takes, lower case, no dot. */
const OFFICE_EXTS = [...Object.keys(OOXML), ...Object.keys(ODF)];

/* Plain words, for the person: what the backup list and the restore say about a file left out. */
const WHY = {
  notOffice: 'it is named like an office file but is not one Kosmos can read',
  damaged: 'it is damaged or uses a zip feature Kosmos does not check (so it cannot be checked for passwords and keys)',
  tooBig: 'it is larger than Kosmos checks inside (100 MB, or parts that unpack to more than Kosmos reads)',
  encrypted: 'it is password protected, so Kosmos cannot check inside it',
  embedded: 'it holds another file inside it (an embedded document, a macro or an object), which Kosmos does not open',
  secret: 'something inside it looks like a password or key',
  unchecked: 'part of it could not be fully checked for passwords and keys',
};
const refuse = (why) => ({ action: 'skip', why });

const TEXT_PART = /(\.(xml|rels|txt|csv|json|rdf|svg|vml)|^mimetype)$/i;
const EMBEDDED = /(^|\/)(embeddings|activeX|Object [^/]*|ObjectReplacements|Basic|Scripts)\/|vbaProject|vbaData|oleObject|\.(bin|ole|docx|xlsx|pptx|docm|xlsm|pptm|odt|ods|odp|zip|jar|exe|dll)$/i;
// printerSettings*.bin (Excel on Windows writes one per sheet) is a plain DEVMODE record, not an object: binary-checked.
const PRINTER = /(^|\/)printerSettings\/printerSettings\d*\.bin$/i;
/* Only the exact values apps write that read as random runs are blanked (measured on 1,289 real files, kosmos#10780,
   Splinter 05:27): Word's X + 39 hex bookmark names, LibreOffice's build hash after LibreOffice_project/, and namespace
   addresses on the standard schema hosts. Anything else in those places is ordinary text and goes through every rule. */
const XMLNS = /\sxmlns(?::[A-Za-z_][\w.-]{0,60})?="(?:https?:\/\/(?:schemas\.microsoft\.com|schemas\.openxmlformats\.org|purl\.org|www\.w3\.org|schemas\.apple\.com)(?:\/[A-Za-z0-9.-]{1,24}){1,8}\/?|urn:(?:schemas-microsoft-com|oasis:names:tc:opendocument)(?::[A-Za-z0-9.-]{1,24}){1,8})"/g;
/* Each label is blanked only in the parts it belongs to: bookmark names in Word's parts, the build hash in
   docProps/app.xml and meta.xml. Anywhere else the same text is scanned like any text. */
const BOOKMARK_RUN = /(?:<w:bookmarkStart\b[^<>]{0,800}>)+/g;
const BOOKMARK = /(<w:bookmarkStart\b[^<>]{0,400}?\sw:name=")X[0-9a-f]{39}(?=")/g;
const BUILD = /(<(?:Application|meta:generator)>[^<>]{0,200}?LibreOffice_project\/)[0-9a-f]{40}(?=[^<>]{0,200}<\/)/g;
const LABEL = { 'docProps/app.xml': BUILD, 'meta.xml': BUILD };
function blankGenerated(s, name) {
  let out = name.startsWith('word/') ? s.replace(BOOKMARK, '$1') : s;
  if (LABEL[name]) out = out.replace(LABEL[name], '$1');
  return out;
}
/* What blankGenerated and XMLNS take out of the views, gathered so it is still read: against every key shape except
   long_token, the random-run rule those values set off (kosmos#10780, Renet's attack 05:45). */
function blankedValues(s, name) {
  const out = [];
  const take = (re) => { re.lastIndex = 0; let m; while ((m = re.exec(s))) out.push(m[0]); };
  if (name.startsWith('word/')) take(BOOKMARK);
  if (LABEL[name]) take(LABEL[name]);
  take(XMLNS);
  return out.join('\n');
}
const SHAPE_ONLY_NOISE = 'long_token';
/* kosmos#10787: a document is left out whole on a false alarm, as a text file is, so its text is read with the plain-text
   option backupscan uses (secretmask plainShape): URL paths, slugs and commit ids of words are text, and every named key
   rule still applies. The blanked-value pass below already reads every rule but this one, so it needs no option. */
const PLAIN = { plain: true };
const withheld = (t) => t === WITHHELD || t === UNCHECKED;
const KEY_OPEN = /-----BEGIN [A-Z0-9 ]{0,40}PRIVATE KEY( BLOCK)?-----|PuTTY-User-Key-File-/;

/* The text of an XML part with its markup removed, one linear pass. Tags inside a line of text (a run, its text, its
   formatting, a span) disappear, so a word split across two runs is joined; the end of any other element, and a
   line or tab break, becomes a line break, so separate values (two cells, two properties) never run together.
   Entities are decoded. */
const INLINE = new Set(['r', 't', 'rPr', 'span', 'ins', 'del', 'smartTag', 'proofErr', 'bookmarkStart', 'bookmarkEnd', 'softHyphen', 'lang', 'noProof',
  'delText', 'instrText', 'fldSimple', 'fldChar', 'hyperlink', 'sdt', 'sdtPr', 'sdtContent', 'sdtEndPr', 'customXml', 'moveFrom', 'moveTo',
  'dir', 'bdo', 'a', 'fld', 'rubyBase', 'ruby', 'rt']);
const BREAK = new Set(['br', 'tab', 'cr', 'line-break', 's']);
function plainText(xml) {
  return xml.replace(/<(\/?)(?:[A-Za-z_][\w.-]{0,60}:)?([A-Za-z_][\w.-]{0,60})?[^<>]*>/g, (m, close, name) => {
    if (BREAK.has(name)) return '\n';
    // A bookmark's name is read where it sits, joined to what follows, so a key split between a name and its text is whole.
    if (name === 'bookmarkStart') { const n = /\sw:name="([^"<>]{0,400})"/.exec(m); return n ? n[1] : ''; }
    return close && !INLINE.has(name) ? '\n' : '';
  })
    .replace(ENTITY, entityChar);
}
const ENTITY = /&(#x[0-9a-fA-F]{1,6}|#[0-9]{1,7}|amp|lt|gt|quot|apos);/g;
function entityChar(m, e) {
  if (e[0] !== '#') return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[e];
  const n = e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
  return n <= 0x10ffff ? String.fromCodePoint(n) : '';
}
/* True when this text view is clean: nothing key-shaped fires and the search finished. */
function textClean(s) {
  if (KEY_OPEN.test(s) || holdsPlaceholder(s)) return false;
  const m = mask(s, PLAIN);
  return !m.fired.length && !withheld(m.text);
}

/* Read the zip strictly. Returns { entries: [{ name, method, flags, crc, csize, usize, dataAt }] } or { why }. */
function readZip(buf) {
  const n = buf.length;
  if (n < 22) return { why: WHY.damaged };
  const eocd = n - 22;   // no archive comment: the end record is the last 22 bytes, exactly
  if (buf.readUInt32LE(eocd) !== 0x06054b50 || buf.readUInt16LE(eocd + 20) !== 0) return { why: WHY.damaged };
  if (buf.readUInt16LE(eocd + 4) !== 0 || buf.readUInt16LE(eocd + 6) !== 0) return { why: WHY.damaged };   // one disk
  const count = buf.readUInt16LE(eocd + 10);
  const cdSize = buf.readUInt32LE(eocd + 12);
  const cdAt = buf.readUInt32LE(eocd + 16);
  if (count !== buf.readUInt16LE(eocd + 8) || count === 0xffff || cdSize === 0xffffffff || cdAt === 0xffffffff) return { why: WHY.damaged };   // zip64
  if (count > MAX_ENTRIES) return { why: WHY.tooBig };
  if (cdAt + cdSize !== eocd) return { why: WHY.damaged };   // nothing between the directory and its end record
  const entries = [];
  const seen = new Set();
  let at = cdAt;
  let total = 0, text = 0;
  for (let k = 0; k < count; k++) {
    if (at + 46 > eocd || buf.readUInt32LE(at) !== 0x02014b50) return { why: WHY.damaged };
    const flags = buf.readUInt16LE(at + 8);
    const method = buf.readUInt16LE(at + 10);
    const crc = buf.readUInt32LE(at + 16);
    const csize = buf.readUInt32LE(at + 20);
    const usize = buf.readUInt32LE(at + 24);
    const nameLen = buf.readUInt16LE(at + 28);
    const extraLen = buf.readUInt16LE(at + 30);
    const commentLen = buf.readUInt16LE(at + 32);
    const disk = buf.readUInt16LE(at + 34);
    const local = buf.readUInt32LE(at + 42);
    if (flags & 0x0001 || flags & 0x0040) return { why: WHY.encrypted };
    if (flags & ~0x080e) return { why: WHY.damaged };   // only the deflate options, the data descriptor and UTF-8 names
    if (csize === 0xffffffff || usize === 0xffffffff || local === 0xffffffff) return { why: WHY.damaged };
    if (commentLen || disk || (method !== 0 && method !== 8) || nameLen === 0 || nameLen > MAX_NAME) return { why: WHY.damaged };
    if (at + 46 + nameLen + extraLen > eocd) return { why: WHY.damaged };
    const nameBuf = buf.subarray(at + 46, at + 46 + nameLen);
    const name = nameBuf.toString('utf8');
    if (!Buffer.from(name, 'utf8').equals(nameBuf) || name.includes('\0') || name.includes('\\') || name.startsWith('/') || name.split('/').includes('..')) return { why: WHY.damaged };
    const key = name.toLowerCase();
    if (seen.has(key)) return { why: WHY.damaged };
    seen.add(key);
    if (usize > MAX_ENTRY) return { why: WHY.tooBig };
    if (method === 0 && csize !== usize) return { why: WHY.damaged };
    if (usize > RATIO_FLOOR && usize > csize * MAX_RATIO) return { why: WHY.tooBig };
    total += usize;
    if (total > MAX_TOTAL || total > Math.max(RATIO_FLOOR, buf.length * MAX_TOTAL_RATIO)) return { why: WHY.tooBig };
    if (TEXT_PART.test(name)) { text += usize; if (usize > MAX_TEXT_PART || text > MAX_TEXT_TOTAL) return { why: WHY.tooBig }; }
    // The header fields that carry no content must hold what zip tools write, so they cannot carry text: a version
    // (a known host, a spec version), a text-or-binary flag, and attributes that are DOS bits or a file or folder mode.
    const made = buf.readUInt16LE(at + 4), needed = buf.readUInt16LE(at + 6), internal = buf.readUInt16LE(at + 36);
    const ext = buf.readUInt32LE(at + 38), mode = ext >>> 16, dosBits = ext & 0xffff;
    if ((made & 0xff) > 63 || (made >>> 8) > 19 || needed > 63 || internal > 3 || dosBits > 0xff
      || (mode && !((mode & 0xf000) === 0x8000 || (mode & 0xf000) === 0x4000 || (mode & 0xf000) === 0))) return { why: WHY.damaged };
    const when = buf.readUInt32LE(at + 12);
    entries.push({ name, method, flags, crc, csize, usize, local, needed, when, extra: buf.subarray(at + 46 + nameLen, at + 46 + nameLen + extraLen) });
    at += 46 + nameLen + extraLen;
  }
  if (at !== eocd) return { why: WHY.damaged };
  // The entries, in file order, must tile [0, cdAt) exactly: local header, name, extra, data, optional descriptor.
  const ordered = [...entries].sort((a, b) => a.local - b.local);
  let pos = 0;
  for (const e of ordered) {
    if (e.local !== pos || pos + 30 > cdAt || buf.readUInt32LE(pos) !== 0x04034b50) return { why: WHY.damaged };
    const lflags = buf.readUInt16LE(pos + 6);
    const lmethod = buf.readUInt16LE(pos + 8);
    const lcrc = buf.readUInt32LE(pos + 14);
    const lcsize = buf.readUInt32LE(pos + 18);
    const lusize = buf.readUInt32LE(pos + 22);
    const lnameLen = buf.readUInt16LE(pos + 26);
    const lextraLen = buf.readUInt16LE(pos + 28);
    if (lflags !== e.flags || lmethod !== e.method) return { why: WHY.damaged };
    const descriptor = (e.flags & 0x0008) !== 0;
    if (!descriptor && (lcrc !== e.crc || lcsize !== e.csize || lusize !== e.usize)) return { why: WHY.damaged };
    if (descriptor && !((lcrc === 0 && lcsize === 0 && lusize === 0) || (lcrc === e.crc && lcsize === e.csize && lusize === e.usize))) return { why: WHY.damaged };
    if (pos + 30 + lnameLen + lextraLen > cdAt || !buf.subarray(pos + 30, pos + 30 + lnameLen).equals(Buffer.from(e.name, 'utf8'))) return { why: WHY.damaged };
    if (buf.readUInt16LE(pos + 4) !== e.needed || buf.readUInt32LE(pos + 10) !== e.when) return { why: WHY.damaged };   // the same as its directory record
    e.localExtra = buf.subarray(pos + 30 + lnameLen, pos + 30 + lnameLen + lextraLen);
    e.dataAt = pos + 30 + lnameLen + lextraLen;
    pos = e.dataAt + e.csize;
    if (pos > cdAt) return { why: WHY.damaged };
    if (descriptor) {
      // crc, csize, usize, with or without the optional signature in front.
      const signed = pos + 16 <= cdAt && buf.readUInt32LE(pos) === 0x08074b50;
      const d = signed ? pos + 4 : pos;
      if (d + 12 > cdAt || buf.readUInt32LE(d) !== e.crc || buf.readUInt32LE(d + 4) !== e.csize || buf.readUInt32LE(d + 8) !== e.usize) return { why: WHY.damaged };
      pos = d + 12;
    }
  }
  if (pos !== cdAt) return { why: WHY.damaged };
  return { entries, textBytes: text };
}

/* One entry's bytes, inflated, or null when they are not exactly what the directory says. */
function contentOf(buf, e) {
  const raw = buf.subarray(e.dataAt, e.dataAt + e.csize);
  let out;
  if (e.method === 0) out = raw;
  else {
    try {
      const r = zlib.inflateRawSync(raw, { maxOutputLength: Math.max(1, e.usize), info: true });
      if (r.engine.bytesWritten !== raw.length) return null;   // stored bytes past the end of the deflate stream
      out = r.buffer;
    } catch { return null; }
  }
  if (out.length !== e.usize || (zlib.crc32(out) >>> 0) !== e.crc) return null;
  return out;
}

/* The text of a part, or null: UTF-16 by its byte-order mark or (for ASCII-range text) its zero high bytes, then
   UTF-8 with no NUL. Decoded only when it re-encodes to exactly the bytes, so nothing is lost on the way. */
function utf16Of(b) {
  if (b.length >= 2 && b[0] === 0xff && b[1] === 0xfe) return 'le';
  if (b.length >= 2 && b[0] === 0xfe && b[1] === 0xff) return 'be';
  if (b.length < 16 || b.length % 2) return null;
  let odd = 0, even = 0;
  for (let i = 0; i < b.length; i += 2) { if (b[i] === 0) even++; if (b[i + 1] === 0) odd++; }
  const half = b.length / 2;
  if (odd === half && even === 0) return 'le';
  if (even === half && odd === 0) return 'be';
  return null;
}
function textOf(b) {
  const enc = utf16Of(b);
  if (enc) {
    if (b.length % 2) return null;
    const le = enc === 'le' ? Buffer.from(b) : Buffer.from(b).swap16();
    const t = le.toString('utf16le');
    if (!Buffer.from(t, 'utf16le').equals(le)) return null;
    const body = t.charCodeAt(0) === 0xfeff ? t.slice(1) : t;
    return body.includes('\0') ? null : body;
  }
  if (b.includes(0)) return null;
  const t = b.toString('utf8');
  return Buffer.from(t, 'utf8').equals(b) ? t : null;
}

/**
 * Decide one office file. ext is its ending without the dot, lower case; binaryClean is backupscan's check for a
 * non-text part. Returns { action: 'store', data: buf, redacted: [] } or { action: 'skip', why }. Never throws.
 */
function officeScan(ext, buf, binaryClean, compressed, pathDecision) {
  try {
    if (!OFFICE_EXTS.includes(ext)) return refuse(WHY.notOffice);
    if (OOXML[ext] && Buffer.isBuffer(buf) && buf.subarray(0, 8).equals(OLE)) return refuse(WHY.encrypted);
    if (!Buffer.isBuffer(buf) || buf.length < 4 || buf.readUInt32LE(0) !== 0x04034b50) return refuse(WHY.notOffice);
    if (buf.length > MAX_FILE) return refuse(WHY.tooBig);
    const z = readZip(buf);
    if (z.why) return refuse(z.why);
    const names = new Set(z.entries.map((e) => e.name));
    if (OOXML[ext] && !names.has('[Content_Types].xml')) return refuse(WHY.notOffice);
    if (ODF[ext]) {
      const first = z.entries.find((e) => e.local === 0);
      const mt = first && first.name === 'mimetype' && first.method === 0 ? contentOf(buf, first) : null;
      if (!mt || mt.toString('latin1') !== ODF[ext]) return refuse(WHY.notOffice);
      // A password-protected OpenDocument file says so in its manifest: named for what it is, before its parts.
      const man = z.entries.find((e) => e.name === 'META-INF/manifest.xml');
      const manText = man ? contentOf(buf, man) : null;
      if (manText && manText.includes('encryption-data')) return refuse(WHY.encrypted);
    }
    let readAsText = z.textBytes;
    for (const e of z.entries) {
      // Bytes outside the parts: names and extra fields are read as text too, so nothing in the file goes unscanned.
      for (const x of [e.extra, e.localExtra]) if (x && x.length && !binaryClean(x)) return refuse(WHY.secret);
      if (!textClean(e.name)) return refuse(WHY.secret);
      // A part named like a credential file (.pgpass, id_ed25519, .env) is refused by name, as that file would be.
      if (!e.name.endsWith('/') && !pathDecision(e.name, { compressedOk: true }).include) return refuse(WHY.secret);
      // A folder holds nothing: no stored bytes, or only the two bytes of an empty deflate stream. Bytes it carried
      // would never be read, so any other shape is refused.
      if (e.name.endsWith('/')) {
        const raw = buf.subarray(e.dataAt, e.dataAt + e.csize);
        if (e.usize || !(e.csize === 0 || (e.method === 8 && raw.equals(EMPTY_DEFLATE)))) return refuse(WHY.damaged);
        continue;
      }
      if (EMBEDDED.test(e.name) && !PRINTER.test(e.name)) return refuse(WHY.embedded);
      const data = contentOf(buf, e);
      if (!data) return refuse(WHY.damaged);
      // Compressed bytes (a zip, gzip, zlib, xz, a deflated PDF: backupscan's compressed()) cannot be read for a key.
      if (compressed(data)) return refuse(WHY.embedded);
      // A part is read as text when its bytes are UTF-16 (Word often writes customXml that way) or UTF-8 with no NUL,
      // whatever its name. A part named as text that is neither is refused; any other part goes to the binary check,
      // which also reads it with the NULs removed. Text found by its bytes counts against the budget.
      const asText = textOf(data);
      const isText = asText !== null;
      if (TEXT_PART.test(e.name) && !isText) return refuse(WHY.unchecked);   // named as text, neither UTF-8 nor UTF-16: no guessing
      if (isText && !TEXT_PART.test(e.name)) { readAsText += Buffer.byteLength(asText); if (readAsText > MAX_TEXT_TOTAL) return refuse(WHY.tooBig); }
      if (isText) {
        const text = asText;
        if (holdsPlaceholder(text)) return refuse(WHY.unchecked);
        // As written, less the namespace names (schema addresses that read as a random run); the same with character
        // references decoded (an attribute's value); and as plain text.
        const kept = blankGenerated(text, e.name);
        const written = kept.replace(XMLNS, '');
        // A run of bookmark names is also read on its own, closed by a line break, so a key split over two names is whole.
        const runs = kept.includes('bookmarkStart') ? [plainText(kept.replace(BOOKMARK_RUN, '$&<w:br/>'))] : [];
        for (const view of [written, written.replace(ENTITY, entityChar), plainText(kept), ...runs]) {
          const m = mask(view, PLAIN);
          if (withheld(m.text)) return refuse(WHY.unchecked);
          if (m.fired.length || KEY_OPEN.test(view)) return refuse(WHY.secret);
        }
        // What was blanked is read too, as written and decoded, for every key shape but the random-run rule.
        const gone = blankedValues(text, e.name);
        if (gone) {
          for (const view of [gone, gone.replace(ENTITY, entityChar)]) {
            const m = mask(view);
            if (withheld(m.text)) return refuse(WHY.unchecked);
            if (m.fired.some((f) => f.kind !== SHAPE_ONLY_NOISE) || KEY_OPEN.test(view)) return refuse(WHY.secret);
          }
        }
      } else if (!binaryClean(data)) return refuse(WHY.secret);
    }
    return { action: 'store', data: buf, redacted: [] };
  } catch {
    return refuse(WHY.unchecked);
  }
}

module.exports = { officeScan, OFFICE_EXTS, WHY, plainText, MAX_FILE, MAX_ENTRIES, MAX_ENTRY, MAX_TOTAL, MAX_RATIO, MAX_TEXT_PART, MAX_TEXT_TOTAL, MAX_TOTAL_RATIO };
