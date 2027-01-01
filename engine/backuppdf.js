'use strict';
require('./sourcehash').record(__filename);   // kosmos#10544 c2b: this file decides stored bytes (scan rules hash)
/**
 * kosmos#10780, second slice: a PDF in a backup. backupscan.compressed() skipped every PDF with deflated streams
 * (nearly all of them), because its secret scan cannot read compressed bytes. This reads one IN MEMORY, scans what is
 * inside with the backup's own rules, and answers TAKE (the file byte for byte) or REFUSE (with a reason a person can
 * read). Nothing inside is ever rewritten.
 *
 * FAIL CLOSED, the backup's rule: anything this reader does not fully understand refuses the file. In particular:
 *  - The file is walked object by object from its header to its end; every byte outside a stream body is read as
 *    text, and every stream body is read after decoding. A byte this walk does not account for refuses the file.
 *  - Streams are decoded (Flate with its predictors, ASCII85, ASCIIHex, RunLength); images in JPEG or JPEG 2000 get the
 *    backup's binary check. Any other filter refuses the file, and so does encryption or an embedded file.
 *  - Strings (metadata, link targets, form values) are decoded and read as text.
 *  - Page text is read through each font (its ToUnicode map, or a simple font's encoding). Text drawn in a font this
 *    reader cannot turn back into characters refuses the file under its own reason.
 *  - Hard limits on the file, the object count, each decoded stream, all decoded bytes, and the text read.
 */
const zlib = require('node:zlib');
const { mask, WITHHELD, UNCHECKED } = require('./secretmask');
/* kosmos#10787: the plain-text option backupscan uses; readTight already skips the random-run rule, so it needs none. */
const PLAIN = { plain: true };

const MAX_FILE = 100 * 1024 * 1024;
const MAX_OBJECTS = 200000;
const MAX_STREAM = 64 * 1024 * 1024;       // one stream, decoded
const MAX_DECODED = 64 * 1024 * 1024;      // every stream together, decoded: the backup's own cap on one file
const MAX_DECODED_RATIO = 100;             // ... and at most this many times the file (1 MB floor)
const RATIO_FLOOR = 1024 * 1024;
const MAX_TEXT = 4 * 1024 * 1024;          // text read by secretmask, all views together: a text file's bound (backupsnapshot MAX_TEXT), since the backup scans on the board's thread (review 2)
const WEASY_NAME = /\/i[0-9a-f]{32}[0-9]{1,3}(?=[\0\t\n\f\r /<>\[\]()%]|$)/g;
const XMP_THUMB = /(<xmpGImg:image>)((?:[A-Za-z0-9+/=\s]|&#xA;){1,4000000})(<\/xmpGImg:image>)/g;
/* Content that may show text: a show operator token, and a BT or a Tf token, anywhere in it, each found in one linear
   pass with no window, so a show far from its BT is not missed and no input makes the test slow (review 3). A token
   ends at any PDF delimiter, not only at white space, so BT/F1 and <hex>Tj count; and BT alone does not decide it, since
   content can set its font and show text with no BT at all (review 8). */
const BT_TOKEN = /(?<![^\0\t\n\f\r ()<>[\]{}/%])BT(?![^\0\t\n\f\r ()<>[\]{}/%])/;
const TF_TOKEN = /(?<![^\0\t\n\f\r ()<>[\]{}/%])Tf(?![^\0\t\n\f\r ()<>[\]{}/%])/;
const BI_TOKEN = /(?<![^\0\t\n\f\r ])BI(?=[\0\t\n\f\r \/])/;
const SHOW_TOKEN = /(?<![^\0\t\n\f\r ()<>[\]{}/%])(?:Tj|TJ|'|")(?![^\0\t\n\f\r ()<>[\]{}/%])/;
/* Operand counts of the operators that pick a font or show text, and the show operators (review 9). */
const OPERANDS = { Tf: 2, Tj: 1, TJ: 1, "'": 1, '"': 3 };
const SHOWS = new Set(['Tj', 'TJ', "'", '"']);
const MAX_FONT_STACK = 1024;               // q nesting kept for the font; real files nest a few deep
const showsText = (cs) => (BT_TOKEN.test(cs) || TF_TOKEN.test(cs)) && SHOW_TOKEN.test(cs);
/* A font named by Tf in content, as written (a name with #xx escapes is not matched, so its stream is refused). */
const TF_NAME = /\/([^\0\t\n\f\r ()<>[\]{}/%]{1,127})[\0\t\n\f\r ]+[-+0-9.]+[\0\t\n\f\r ]+Tf(?![^\0\t\n\f\r ()<>[\]{}/%])/g;
const MAX_DEPTH = 64;                      // nesting of arrays and dictionaries, and of forms drawn inside forms

/* Plain words, for the person: what the backup list and the restore say about a PDF left out. */
const WHY = {
  notPdf: 'it is named like a PDF but is not one Kosmos can read',
  damaged: 'it is damaged or uses a PDF feature Kosmos does not check (so it cannot be checked for passwords and keys)',
  tooBig: 'it is larger than Kosmos checks inside (100 MB, or content that unpacks to more than Kosmos reads)',
  encrypted: 'it is password protected, so Kosmos cannot check inside it',
  embedded: 'it holds another file inside it, which Kosmos does not open',
  fontText: 'its text is drawn in a way Kosmos cannot read back, so it cannot be checked for passwords and keys',
  secret: 'something inside it looks like a password or key',
  unchecked: 'part of it could not be fully checked for passwords and keys',
  // kosmos#12113: backupscan's answer for a damaged PDF found past the first 1,024 bytes of another file (a note, a tar).
  lateDamaged: 'it holds a PDF that is damaged or has more data after it, so it cannot be checked for passwords and keys',
};
class Refuse extends Error { constructor(why) { super(why); this.why = why; } }
const no = (why) => { throw new Refuse(why); };

/* ---------- lexing (on the file as latin1, so a string offset is a byte offset) ---------- */
const isWs = (c) => c === 0 || c === 9 || c === 10 || c === 12 || c === 13 || c === 32;
const isDelim = (c) => c === 40 || c === 41 || c === 60 || c === 62 || c === 91 || c === 93 || c === 123 || c === 125 || c === 47 || c === 37;
const isRegular = (c) => !isWs(c) && !isDelim(c);
function skipWs(s, i) {
  for (;;) {
    while (i < s.length && isWs(s.charCodeAt(i))) i++;
    if (s.charCodeAt(i) !== 37) return i;                                   // %: a comment to the end of the line
    while (i < s.length && s[i] !== '\n' && s[i] !== '\r') i++;
  }
}
function regularRun(s, i) { let j = i; while (j < s.length && isRegular(s.charCodeAt(j))) j++; return j; }
const NUM = /^[+-]?(\d+\.?\d*|\.\d+)$/;

function literalString(s, i) {                                               // s[i] === '('
  let depth = 1, out = '';
  i++;
  while (i < s.length) {
    const ch = s[i];
    if (ch === '\\') {
      const n = s[i + 1];
      if (n === undefined) break;
      const esc = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', '(': '(', ')': ')', '\\': '\\' }[n];
      if (esc !== undefined) { out += esc; i += 2; continue; }
      if (n >= '0' && n <= '7') { let k = i + 1, d = ''; while (k < s.length && d.length < 3 && s[k] >= '0' && s[k] <= '7') d += s[k++]; out += String.fromCharCode(parseInt(d, 8) & 0xff); i = k; continue; }
      if (n === '\r') { i += s[i + 2] === '\n' ? 3 : 2; continue; }      // a line continuation
      if (n === '\n') { i += 2; continue; }
      out += n; i += 2; continue;                                           // an unknown escape: the character itself
    }
    if (ch === '(') depth++;
    else if (ch === ')' && --depth === 0) return { v: { str: out }, i: i + 1 };
    out += ch; i++;
  }
  return no(WHY.damaged);
}
function hexString(s, i) {                                                   // s[i] === '<', not '<<'
  const end = s.indexOf('>', i);
  if (end < 0) no(WHY.damaged);
  const hex = s.slice(i + 1, end).replace(/[\0\t\n\f\r ]/g, '');
  if (!/^[0-9A-Fa-f]*$/.test(hex)) no(WHY.damaged);
  const h = hex.length % 2 ? hex + '0' : hex;
  return { v: { str: Buffer.from(h, 'hex').toString('latin1'), hex: true }, i: end + 1 };
}
function nameAt(s, i) {                                                      // s[i] === '/'
  const j = regularRun(s, i + 1);
  const raw = s.slice(i + 1, j);
  const name = raw.replace(/#([0-9A-Fa-f]{2})/g, (m, h) => String.fromCharCode(parseInt(h, 16)));
  return { v: name === raw ? { name } : { name, escaped: true }, i: j };
}

/* One value at i. Strings are also handed to `seen` (decoded), so every string in the file is read as text. */
function parseValue(s, i, ctx, depth) {
  if (depth > MAX_DEPTH) no(WHY.damaged);
  i = skipWs(s, i);
  const c = s[i];
  if (c === undefined) no(WHY.damaged);
  if (c === '(') { const r = literalString(s, i); ctx.str(r.v.str); return r; }
  if (c === '<' && s[i + 1] === '<') {
    const d = Object.create(null);
    i += 2;
    for (;;) {
      i = skipWs(s, i);
      if (s[i] === '>' && s[i + 1] === '>') return { v: { dict: d }, i: i + 2 };
      if (s[i] !== '/') no(WHY.damaged);
      const k = nameAt(s, i);
      if (k.v.escaped) ctx.str(k.v.name);
      const val = parseValue(s, k.i, ctx, depth + 1);
      d[k.v.name] = val.v; i = val.i;
    }
  }
  if (c === '<') { const r = hexString(s, i); ctx.str(r.v.str); return r; }
  if (c === '[') {
    const a = [];
    i++;
    for (;;) {
      i = skipWs(s, i);
      if (s[i] === ']') return { v: a, i: i + 1 };
      const val = parseValue(s, i, ctx, depth + 1);
      a.push(val.v); i = val.i;
    }
  }
  if (c === '/') { const r = nameAt(s, i); if (r.v.escaped) ctx.str(r.v.name); return r; }   // a value hidden by #xx is read decoded too
  const j = regularRun(s, i);
  if (j === i) no(WHY.damaged);
  const word = s.slice(i, j);
  if (NUM.test(word)) {
    // n g R: an indirect reference
    if (/^\d+$/.test(word)) {
      const a = skipWs(s, j), b = regularRun(s, a);
      if (/^\d+$/.test(s.slice(a, b))) {
        const r = skipWs(s, b);
        if (s[r] === 'R' && (r + 1 >= s.length || !isRegular(s.charCodeAt(r + 1)))) return { v: { ref: Number(word) + ' ' + Number(s.slice(a, b)) }, i: r + 1 };
      }
    }
    return { v: Number(word), i: j };
  }
  if (word === 'true') return { v: true, i: j };
  if (word === 'false') return { v: false, i: j };
  if (word === 'null') return { v: null, i: j };
  return no(WHY.damaged);
}

/* ---------- decoding ---------- */
function ascii85(b, limit = MAX_STREAM) {
  const s = b.toString('latin1').replace(/[\0\t\n\f\r ]/g, '');
  const end = s.indexOf('~>');
  const body = (end >= 0 ? s.slice(0, end) : s).replace(/^<~/, '');
  if (end >= 0 && s.slice(end + 2) !== '') no(WHY.damaged);
  // Output is bounded as it is written (a z is four bytes from one character), never after the whole stream (review 3).
  const cap = Math.min(MAX_STREAM, limit);   // the stream limit, or the file's remaining budget (review 5)
  const out = Buffer.alloc(Math.min(cap + 4, body.length * 4 + 4));
  let o = 0;
  const put = (x) => { if (o >= cap) no(WHY.tooBig); out[o++] = x; };
  let group = [];
  for (const ch of body) {
    if (ch === 'z' && group.length === 0) { put(0); put(0); put(0); put(0); continue; }
    const v = ch.charCodeAt(0) - 33;
    if (v < 0 || v > 84) no(WHY.damaged);
    group.push(v);
    if (group.length === 5) {
      let n = 0; for (const g of group) n = n * 85 + g;
      if (n > 0xffffffff) no(WHY.damaged);
      put((n >>> 24) & 255); put((n >>> 16) & 255); put((n >>> 8) & 255); put(n & 255); group = [];
    }
  }
  if (group.length === 1) no(WHY.damaged);
  if (group.length) {
    const k = group.length;
    while (group.length < 5) group.push(84);
    let n = 0; for (const g of group) n = n * 85 + g;
    const bytes = [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
    for (const x of bytes.slice(0, k - 1)) put(x);
  }
  return out.subarray(0, o);
}
function asciiHex(b) {
  const s = b.toString('latin1').replace(/[\0\t\n\f\r ]/g, '');
  const end = s.indexOf('>');
  const hex = end >= 0 ? s.slice(0, end) : s;
  if ((end >= 0 && s.slice(end + 1) !== '') || !/^[0-9A-Fa-f]*$/.test(hex)) no(WHY.damaged);
  return Buffer.from(hex.length % 2 ? hex + '0' : hex, 'hex');
}
/* Output is written into a Buffer and bounded as it grows, by the stream limit or the file's remaining budget, never
   after the whole stream (review 5, as for ASCII85). */
function runLength(b, limit = MAX_STREAM) {
  const cap = Math.min(MAX_STREAM, limit);
  const out = Buffer.alloc(Math.min(cap + 128, b.length * 128 + 128));
  let o = 0;
  let i = 0;
  while (i < b.length) {
    const n = b[i];
    if (n === 128) { i++; if (i !== b.length) no(WHY.damaged); break; }
    const k = n < 128 ? n + 1 : 257 - n;
    if (o + k > cap) no(WHY.tooBig);
    if (n < 128) { if (i + 1 + n + 1 > b.length) no(WHY.damaged); b.copy(out, o, i + 1, i + 2 + n); i += n + 2; }
    else { if (i + 1 >= b.length) no(WHY.damaged); out.fill(b[i + 1], o, o + k); i += 2; }
    o += k;
  }
  return out.subarray(0, o);
}
/* Flate: every byte of the body must be the deflate stream, its checksum, or end-of-line padding; leftovers are
   returned so they are checked too. */
function flate(b, budget) {
  let r;
  try { r = zlib.inflateSync(b, { info: true, maxOutputLength: budget }); }
  catch (e) {
    if (e && e.code === 'ERR_BUFFER_TOO_LARGE') no(WHY.tooBig);
    try { r = zlib.inflateSync(b, { info: true, maxOutputLength: budget, finishFlush: zlib.constants.Z_SYNC_FLUSH }); }
    catch { return no(WHY.damaged); }
  }
  const used = r.engine.bytesWritten;
  return { out: r.buffer, rest: b.subarray(used) };
}
function unpredict(b, parms) {
  const p = parms && parms.dict ? parms.dict : null;
  const pred = p && typeof p.Predictor === 'number' ? p.Predictor : 1;
  if (pred === 1) return b;
  const colors = p && typeof p.Colors === 'number' ? p.Colors : 1;
  const bpc = p && typeof p.BitsPerComponent === 'number' ? p.BitsPerComponent : 8;
  const cols = p && typeof p.Columns === 'number' ? p.Columns : 1;
  if (![1, 2, 4, 8, 16].includes(bpc) || colors < 1 || colors > 32 || cols < 1 || cols > 1e6) no(WHY.damaged);
  const bpp = Math.max(1, (colors * bpc) >> 3);
  const row = Math.ceil((colors * bpc * cols) / 8);
  if (pred === 2) {
    if (bpc !== 8) no(WHY.damaged);
    const out = Buffer.from(b);
    for (let r = 0; r + row <= out.length; r += row) for (let k = bpp; k < row; k++) out[r + k] = (out[r + k] + out[r + k - bpp]) & 255;
    return out;
  }
  if (pred < 10 || pred > 15) no(WHY.damaged);
  const rows = Math.floor(b.length / (row + 1));
  if (rows * (row + 1) !== b.length) no(WHY.damaged);
  const out = Buffer.alloc(rows * row);
  for (let r = 0; r < rows; r++) {
    const f = b[r * (row + 1)], src = r * (row + 1) + 1, dst = r * row;
    for (let k = 0; k < row; k++) {
      const x = b[src + k], a = k >= bpp ? out[dst + k - bpp] : 0, up = r ? out[dst - row + k] : 0, c = r && k >= bpp ? out[dst - row + k - bpp] : 0;
      let v;
      if (f === 0) v = x;
      else if (f === 1) v = x + a;
      else if (f === 2) v = x + up;
      else if (f === 3) v = x + ((a + up) >> 1);
      else if (f === 4) { const pp = a + up - c, pa = Math.abs(pp - a), pb = Math.abs(pp - up), pc = Math.abs(pp - c); v = x + (pa <= pb && pa <= pc ? a : pb <= pc ? up : c); }
      else return no(WHY.damaged);
      out[dst + k] = v & 255;
    }
  }
  return out;
}

/* ---------- fonts: how a shown string turns back into characters ---------- */
const WIN_ANSI_HIGH = { 128: 0x20ac, 130: 0x201a, 131: 0x192, 132: 0x201e, 133: 0x2026, 134: 0x2020, 135: 0x2021, 136: 0x2c6, 137: 0x2030, 138: 0x160, 139: 0x2039, 140: 0x152, 142: 0x17d,
  145: 0x2018, 146: 0x2019, 147: 0x201c, 148: 0x201d, 149: 0x2022, 150: 0x2013, 151: 0x2014, 152: 0x2dc, 153: 0x2122, 154: 0x161, 155: 0x203a, 156: 0x153, 158: 0x17e, 159: 0x178 };
const winAnsi = (c) => String.fromCharCode(WIN_ANSI_HIGH[c] || c);
/* Glyph names a font's Differences can give, for the characters a password or key is written in. */
const GLYPH = (() => {
  const g = Object.create(null);
  for (let c = 33; c < 127; c++) { const ch = String.fromCharCode(c); if (/[A-Za-z]/.test(ch)) g[ch] = ch; }
  ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'].forEach((n, k) => { g[n] = String(k); });
  Object.assign(g, { space: ' ', exclam: '!', quotedbl: '"', numbersign: '#', dollar: '$', percent: '%', ampersand: '&', quotesingle: "'", quoteright: '’',
    parenleft: '(', parenright: ')', asterisk: '*', plus: '+', comma: ',', hyphen: '-', minus: '-', period: '.', slash: '/', colon: ':', semicolon: ';', less: '<',
    equal: '=', greater: '>', question: '?', at: '@', bracketleft: '[', backslash: '\\', bracketright: ']', asciicircum: '^', underscore: '_', grave: '`',
    quoteleft: '‘', braceleft: '{', bar: '|', braceright: '}', asciitilde: '~', bullet: '•', endash: '–', emdash: '—', nbspace: ' ', uni00A0: ' ',
    quotedblleft: '“', quotedblright: '”', ellipsis: '…', fi: 'fi', fl: 'fl', ff: 'ff', ffi: 'ffi', ffl: 'ffl' });
  return g;
})();
function glyphChar(name) {
  if (GLYPH[name] !== undefined) return GLYPH[name];
  let m = /^uni([0-9A-F]{4})$/.exec(name) || /^u([0-9A-F]{4,6})$/.exec(name);
  if (m) { const n = parseInt(m[1], 16); return n <= 0x10ffff ? String.fromCodePoint(n) : null; }
  m = /^([A-Za-z]|zero|one|two|three|four|five|six|seven|eight|nine)\.[a-z0-9_]+$/.exec(name);   // a.sc, one.oldstyle
  return m ? glyphChar(m[1]) : null;
}

function parseCMap(text) {
  const spaces = [], single = new Map(), ranges = [];
  const hexes = (t) => (t.match(/<[0-9A-Fa-f\s]*>/g) || []).map((h) => h.slice(1, -1).replace(/\s/g, ''));
  const utf16 = (h) => { const b = Buffer.from(h.length % 2 ? h + '0' : h, 'hex'); if (b.length % 2) return null; const c = Buffer.from(b); c.swap16(); return c.toString('utf16le'); };
  /* Each block runs from its begin word to the first end word after it. Found with indexOf, so a begin with no end stops
     the search instead of scanning to the end once per begin, which made a small file take seconds (review 8). */
  const blocks = (begin, end) => {
    const out = [];
    for (let at = 0; ;) {
      const s = text.indexOf(begin, at);
      if (s < 0) break;
      const e = text.indexOf(end, s + begin.length);
      if (e < 0) break;
      out.push(text.slice(s + begin.length, e));
      at = e + end.length;
    }
    return out;
  };
  for (const blk of blocks('begincodespacerange', 'endcodespacerange')) {
    const h = hexes(blk);
    for (let k = 0; k + 1 < h.length; k += 2) spaces.push({ len: h[k].length / 2, lo: parseInt(h[k], 16), hi: parseInt(h[k + 1], 16) });
  }
  for (const blk of blocks('beginbfchar', 'endbfchar')) {
    const h = hexes(blk);
    for (let k = 0; k + 1 < h.length; k += 2) { const u = utf16(h[k + 1]); if (u !== null) single.set(h[k].length / 2 + ':' + parseInt(h[k], 16), u); }
  }
  /* A range is <lo> <hi> then <dst> or [<dst> ...]. Read as a walk over the hex strings and brackets, so an array with
     no closing bracket is passed over once rather than scanned to the end from every range before it (review 8). */
  for (const body of blocks('beginbfrange', 'endbfrange')) {
    const toks = body.match(/<[0-9A-Fa-f\s]*>|\[|\]/g) || [];
    const hex = (t) => t.slice(1, -1).replace(/\s/g, '');
    for (let k = 0; k + 2 < toks.length;) {
      if (toks[k][0] !== '<' || toks[k + 1][0] !== '<') { k++; continue; }
      const lo = hex(toks[k]), hi = hex(toks[k + 1]);
      if (toks[k + 2][0] === '<') { ranges.push({ len: lo.length / 2, lo: parseInt(lo, 16), hi: parseInt(hi, 16), dst: hex(toks[k + 2]) }); k += 3; continue; }
      if (toks[k + 2] !== '[') { k++; continue; }
      let j = k + 3;
      while (j < toks.length && toks[j][0] === '<') j++;
      if (toks[j] !== ']') { k++; continue; }
      ranges.push({ len: lo.length / 2, lo: parseInt(lo, 16), hi: parseInt(hi, 16), dst: toks.slice(k + 3, j).map((t) => utf16(hex(t))) });
      k = j + 1;
    }
  }
  /* Codespace ranges by code length, sorted and merged, so a code is placed by binary search and the lengths are
     worked out once per map rather than once per string (review 8). */
  const byLen = new Map();
  for (const s of spaces) {
    if (!Number.isFinite(s.lo) || !Number.isFinite(s.hi) || s.lo > s.hi) continue;   // matches no code, as before
    if (!byLen.has(s.len)) byLen.set(s.len, []);
    byLen.get(s.len).push([s.lo, s.hi]);
  }
  for (const [len, list] of byLen) {
    list.sort((a, b) => a[0] - b[0]);
    const merged = [];
    for (const r of list) { const last = merged[merged.length - 1]; if (last && r[0] <= last[1] + 1) last[1] = Math.max(last[1], r[1]); else merged.push([r[0], r[1]]); }
    byLen.set(len, merged);
  }
  const lens = [...byLen.keys()].sort((a, b) => a - b);
  const inSpace = (len, code) => {
    const list = byLen.get(len);
    if (!list) return false;
    let a = 0, b = list.length - 1;
    while (a <= b) { const m = (a + b) >> 1; if (code < list[m][0]) b = m - 1; else if (code > list[m][1]) a = m + 1; else return true; }
    return false;
  };
  return { spaces, single, ranges, lens, inSpace };
}
/* A code's range is found by binary search. The ranges are cut once into pieces that do not overlap, each owned by
   the first range in the file that covers it (filled in file order, a piece filled once): a map with thousands of
   ranges, overlapping or not, and a page of glyphs stays near linear in both (kosmos#10780 review 1). */
function cmapIndex(ranges) {
  const byLen = new Map();
  ranges.forEach((r) => { if (!byLen.has(r.len)) byLen.set(r.len, []); byLen.get(r.len).push(r); });
  const out = new Map();
  for (const [len, rs] of byLen) {
    const pts = [...new Set(rs.flatMap((r) => [r.lo, r.hi + 1]))].sort((x, y) => x - y);
    const at = (v) => { let lo = 0, hi = pts.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (pts[m] < v) lo = m + 1; else hi = m; } return lo; };
    const owner = new Array(pts.length).fill(null);
    const next = pts.map((_, k) => k);                                       // the next piece not yet filled, from k
    const find = (k) => { let r = k; while (next[r] !== r) r = next[r]; while (next[k] !== r) { const n = next[k]; next[k] = r; k = n; } return r; };
    next.push(pts.length);
    for (const r of rs) {
      const end = at(r.hi + 1);
      for (let k = find(at(r.lo)); k < end; k = find(k + 1)) { owner[k] = r; next[k] = k + 1; }
    }
    out.set(len, { pts, owner });
  }
  return out;
}
function cmapLookup(cm, len, code) {
  const s = cm.single.get(len + ':' + code);
  if (s !== undefined) return s;
  if (!cm.index) cm.index = cmapIndex(cm.ranges);
  const ix = cm.index.get(len);
  if (!ix) return null;
  let lo = 0, hi = ix.pts.length - 1, k = -1;
  while (lo <= hi) { const m = (lo + hi) >> 1; if (ix.pts[m] <= code) { k = m; lo = m + 1; } else hi = m - 1; }
  const best = k >= 0 ? ix.owner[k] : null;
  for (const r of best ? [best] : []) {
    if (Array.isArray(r.dst)) { const u = r.dst[code - r.lo]; return typeof u === 'string' ? u : null; }
    const b = Buffer.from(r.dst.length % 2 ? r.dst + '0' : r.dst, 'hex');
    if (b.length < 2 || b.length % 2) return null;
    b.writeUInt16BE((b.readUInt16BE(b.length - 2) + (code - r.lo)) & 0xffff, b.length - 2);
    const c = Buffer.from(b); c.swap16(); return c.toString('utf16le');
  }
  return null;
}

/* ---------- the header ---------- */
/* kosmos#10795: where a PDF's header starts, or -1. PDF readers accept a header up to 1,024 bytes in (after a MacBinary
   or mail wrapper, a byte-order mark, saved web headers), so a file shaped that way is a working PDF and must reach this
   reader rather than pass as other bytes. At byte 0 any '%PDF-' counts, as before; further in, only a versioned header
   (%PDF-1.x or %PDF-2.x) does, so text that merely mentions one is not taken for a PDF. The one test for every site
   (backupscan's compressed test and PDF route, dataexport's off-thread choice, and the reader itself). */
const HEADER_WITHIN = 1024;
const LATER_HEADER = /%PDF-[12]\.\d/;
function pdfHeaderAt(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 5) return -1;
  if (buf.subarray(0, 5).toString('latin1') === '%PDF-') return 0;
  const m = LATER_HEADER.exec(buf.subarray(0, HEADER_WITHIN + 8).toString('latin1'));
  return m && m.index < HEADER_WITHIN ? m.index : -1;
}

/* kosmos#11583: versioned headers from byte `from` on (by default the end of the window), the first LATE_TRIES of them.
   Readers other than Acrobat and Poppler (macOS opens these) still show such a file, so backupscan gives each a second
   look (for keys, and whether it could check all of it: kosmos#12113): the window above stays the test of what IS a
   PDF, and this list never makes a file one. Past LATE_TRIES headers in one file the rest are not read (an archive of
   many PDFs, say). */
const LATE_TRIES = 16;
function laterHeaders(buf, from = HEADER_WITHIN) {
  const out = [];
  if (!Buffer.isBuffer(buf) || !Number.isSafeInteger(from) || from < 0) return out;
  for (let i = buf.indexOf('%PDF-', from, 'latin1'); i >= 0 && out.length < LATE_TRIES; i = buf.indexOf('%PDF-', i + 1, 'latin1')) {
    if (LATER_HEADER.test(buf.subarray(i, i + 8).toString('latin1'))) out.push(i);
  }
  return out;
}

/* ---------- the scan ---------- */
/* at: where the header starts, for a header from laterHeaders (kosmos#11583); left out, the window test decides. */
function pdfScan(buf, binaryClean, isCompressed = () => false, at) {
  try { return scan(buf, binaryClean, isCompressed, at); }
  catch (e) {
    if (e instanceof Refuse) return { action: 'skip', why: e.why };
    return { action: 'skip', why: WHY.unchecked };                        // never throw: a bug refuses, it never takes
  }
}

function scan(buf, binaryClean, isCompressed, at) {
  if (buf.length > MAX_FILE) no(WHY.tooBig);
  const headerAt = at === undefined ? pdfHeaderAt(buf)
    : Number.isSafeInteger(at) && at >= 0 && LATER_HEADER.test(buf.subarray(at, at + 8).toString('latin1')) ? at : -1;
  if (headerAt < 0) no(WHY.notPdf);
  const s = buf.toString('latin1');
  let textRead = 0, decoded = 0;
  const decodedCap = Math.min(MAX_DECODED, Math.max(RATIO_FLOOR, buf.length * MAX_DECODED_RATIO));
  const strings = [];
  let stringBytes = 0;
  /* A PDF text string is PDFDocEncoding, or UTF-16BE (or LE) after a byte-order mark, or UTF-8 after one (PDF 2.0):
     each is read decoded, and as written. */
  const decodeString = (t) => {
    const b = Buffer.from(t, 'latin1');
    if (b.length >= 2 && ((b[0] === 0xfe && b[1] === 0xff) || (b[0] === 0xff && b[1] === 0xfe))) {
      const body = Buffer.from(b.subarray(2, b.length - (b.length % 2)));
      if (b[0] === 0xfe) body.swap16();
      return body.toString('utf16le');
    }
    if (b.length >= 3 && b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) return b.subarray(3).toString('utf8');
    return t;
  };
  const ctx = { str: (t) => { const d = decodeString(t); strings.push(t); if (d !== t) strings.push(d); stringBytes += t.length + (d !== t ? d.length : 0); if (stringBytes > MAX_TEXT) no(WHY.tooBig); } };
  /* names: the text is PDF syntax (the skeleton, or a decoded stream), where WeasyPrint writes its image names. */
  const readText = (raw, names = false) => {
    textRead += raw.length;
    if (textRead > MAX_TEXT) no(WHY.tooBig);
    /* Two exact values apps write that read as random runs (measured on 610 real PDFs, kosmos#10780): WeasyPrint's image
       names (/i + 32 hex + a digit) are blanked in PDF syntax only, never in strings or page text (review 5); an XMP
       thumbnail is checked as the JPEG it decodes to, and blanked only when it is one. Anything else is read under every
       rule. */
    const t = (names ? raw.replace(WEASY_NAME, '/i') : raw).replace(XMP_THUMB, (m, open, b64, close) => {
      const jpeg = Buffer.from(b64.replace(/&#xA;|\s/g, ''), 'base64');
      if (!(jpeg[0] === 0xff && jpeg[1] === 0xd8 && jpeg[2] === 0xff)) return m;
      if (!binaryClean(jpeg)) no(WHY.secret);
      return open + close;
    });
    if (t.includes('••••')) no(WHY.unchecked);       // secretmask trusts its own placeholder
    const m = mask(t, PLAIN);   // kosmos#10787: URL paths, slugs and commit ids of words are text, as in backupscan
    if (m.text === WITHHELD || m.text === UNCHECKED) no(WHY.unchecked);
    if (m.fired.length || /-----BEGIN [A-Z0-9 ]{0,40}PRIVATE KEY( BLOCK)?-----|PuTTY-User-Key-File-/.test(t)) no(WHY.secret);
  };
  const readTight = (t) => {
    if ((textRead += t.length) > MAX_TEXT) no(WHY.tooBig);
    if (t.includes('••••')) no(WHY.unchecked);       // as readText: joining runs can make the placeholder (review 5)
    const m = mask(t);
    if (m.text === WITHHELD || m.text === UNCHECKED) no(WHY.unchecked);
    if (m.fired.some((f) => f.kind !== 'long_token') || /-----BEGIN [A-Z0-9 ]{0,40}PRIVATE KEY( BLOCK)?-----|PuTTY-User-Key-File-/.test(t)) no(WHY.secret);
  };
  const readBytes = (b) => {
    if (!b.length) return;
    if (isCompressed(b)) no(WHY.embedded);   // a compressed file or another PDF inside a stream: not opened (review 7)
    const t = b.includes(0) ? null : b.toString('utf8');
    if (t !== null && Buffer.from(t, 'utf8').equals(b)) { readText(t, true); return; }
    if (!binaryClean(b)) no(WHY.secret);
  };

  /* 1. Walk the file: objects, xref tables, trailers, startxref, comments. Everything outside a stream body is kept
        as `skeleton` text; each stream body is kept for decoding. */
  const objects = new Map();          // "n g" -> { v, stream: Buffer|null }
  const streamsInOrder = [];
  const everyValue = [];             // every object's value, older definitions included (round 10)
  const defs = new Map();            // "n g" -> every definition of it (round 10, Renet); compared only where it matters
  const defined = (key, v, stream) => {
    if (!defs.has(key)) defs.set(key, []);
    defs.get(key).push({ v, stream });
  };
  const differs = (key) => {
    const ds = defs.get(key);
    if (!ds || ds.length < 2) return false;
    const sig = (d) => JSON.stringify(d.v) + (d.stream ? '#' + d.stream.toString('latin1') : '');
    const first = sig(ds[0]);
    return ds.some((d) => sig(d) !== first);
  };
  const trailers = [];
  const skeleton = [];
  let i = headerAt;
  /* An indirect /Length is read from the last definition of that object in the file: every object header is found once
     (one pass, on first need), not searched for once per stream (review 2). */
  let heads = null;
  const findLength = (d) => {
    const L = d.Length;
    if (typeof L === 'number') return L;
    if (L && L.ref) {
      if (!heads) {
        heads = new Map();
        for (const h of s.matchAll(/(?:^|[\0\t\n\f\r ])(\d+)[\0\t\n\f\r ]+(\d+)[\0\t\n\f\r ]+obj(?=[\0\t\n\f\r <\[(\/]|\d)/g)) heads.set(Number(h[1]) + ' ' + Number(h[2]), h.index + h[0].length);
      }
      const at = heads.get(L.ref);
      if (at !== undefined) { const m = /^[\0\t\n\f\r ]*(\d+)[\0\t\n\f\r ]*endobj/.exec(s.slice(at, at + 64)); if (m) return Number(m[1]); }
    }
    return no(WHY.damaged);
  };
  /* kosmos#10795 review 1: a header further in with no object before the first thing that is not PDF syntax is text
     that mentions a header, not a PDF (the scanner reads it as other bytes); once an object was read, it is a damaged
     PDF and refused, whatever follows it (a MacBinary resource fork). On the second look at a later header (`at`
     given), an xref or trailer line that does not parse is not PDF syntax either, so prose such as "trailer is the last
     part" there is a mention too (kosmos#12113 review 2). Inside the window such a line stays damaged, as before
     (review 4: loosening it there let a key in a stream after it through). */
  const notPdfSyntax = () => (headerAt > 0 && !objects.size ? WHY.notPdf : WHY.damaged);
  const badTable = () => (at === undefined ? WHY.damaged : notPdfSyntax());
  let count = 0;
  while (i < s.length) {
    const at = skipWs(s, i);
    skeleton.push(s.slice(i, at));                                           // whitespace and comments, header included
    i = at;
    if (i >= s.length) break;
    const head = /^(\d+)[\0\t\n\f\r ]+(\d+)[\0\t\n\f\r ]+obj(?![^\0\t\n\f\r ()<>[\]{}/%])/.exec(s.slice(i, i + 40));
    if (head) {
      if (++count > MAX_OBJECTS) no(WHY.tooBig);
      const key = Number(head[1]) + ' ' + Number(head[2]);
      const body = parseValue(s, i + head[0].length, ctx, 0);
      let j = skipWs(s, body.i);
      let stream = null, rec = null;
      if (s.startsWith('stream', j) && body.v && body.v.dict) {
        j += 6;
        if (s[j] === '\r' && s[j + 1] === '\n') j += 2; else if (s[j] === '\n' || s[j] === '\r') j += 1; else no(WHY.damaged);
        const len = findLength(body.v.dict);
        if (!Number.isSafeInteger(len) || len < 0 || j + len > s.length) no(WHY.damaged);
        stream = buf.subarray(j, j + len);
        skeleton.push(s.slice(i, j));
        let k = j + len;
        const e = skipWs(s, k);
        if (!s.startsWith('endstream', e)) no(WHY.damaged);
        skeleton.push(s.slice(k, e + 9));
        k = skipWs(s, e + 9);
        skeleton.push(s.slice(e + 9, k));
        j = k;
        rec = { key, dict: body.v.dict, data: stream, at: i };
        streamsInOrder.push(rec);
      } else {
        skeleton.push(s.slice(i, j));
      }
      if (!s.startsWith('endobj', j)) no(WHY.damaged);
      skeleton.push('endobj');
      i = j + 6;
      objects.set(key, { v: body.v, stream, at: i, st: rec });
      everyValue.push(body.v);
      defined(key, body.v, stream);
      continue;
    }
    if (s.startsWith('xref', i)) {
      const t = s.indexOf('trailer', i);
      const x = s.slice(i, t < 0 ? s.length : t);
      if (!/^xref[\0\t\n\f\r ]+(\d+[ \t]+\d+[\0\t\n\f\r ]+(\d{10}[ \t]\d{5}[ \t][nf][\0\t\n\f\r ]*)*)*$/.test(x)) no(badTable());
      skeleton.push(x);
      i += x.length;
      continue;
    }
    if (s.startsWith('trailer', i)) {
      let tr;
      // Before any object this can only answer notPdf for the trailer itself: a trailer holds no stream, and the plain
      // bytes scan still reads its words.
      try { tr = parseValue(s, i + 7, ctx, 0); } catch (e) { if (e instanceof Refuse && e.why === WHY.damaged) no(badTable()); throw e; }
      if (!tr.v || !tr.v.dict) no(badTable());
      trailers.push({ dict: tr.v.dict, at: i });
      skeleton.push(s.slice(i, tr.i));
      i = tr.i;
      continue;
    }
    const sx = /^startxref[\0\t\n\f\r ]+\d+/.exec(s.slice(i, i + 40));
    if (sx) { skeleton.push(sx[0]); i += sx[0].length; continue; }
    return no(notPdfSyntax());
  }
  if (!objects.size) no(WHY.notPdf);
  /* kosmos#10795: bytes before a header further in are read as any other bytes are, under every rule; after the walk,
     so text that only mentions a header goes back to the scanner whole and is masked there, not refused (review 1). */
  if (headerAt > 0) readBytes(buf.subarray(0, headerAt));

  /* 2. Encryption and embedded files refuse before anything is decoded. */
  for (const t of trailers) if (t.dict.Encrypt !== undefined) no(WHY.encrypted);
  for (const st of streamsInOrder) {
    const ty = st.dict.Type && st.dict.Type.name;
    if (ty === 'XRef' && st.dict.Encrypt !== undefined) no(WHY.encrypted);
    if (ty === 'EmbeddedFile') no(WHY.embedded);
  }

  /* 3. Decode every stream. */
  const resolve = (v, seen = 0) => (v && v.ref ? (seen > 32 ? no(WHY.damaged) : resolve((objects.get(v.ref) || { v: null }).v, seen + 1)) : v);
  /* Each stream definition is decoded and read, an older one an update replaced too; a reference reads the definition
     that wins. Sets of streams below hold definitions, never object numbers, for the same reason (review 2). */
  const decodedSt = new Map();
  const recOf = (ref) => { const o = objects.get(ref); return o ? o.st : null; };
  const decodedOf = { get: (ref) => { const r = recOf(ref); return r ? decodedSt.get(r) : undefined; } };
  const decodeStream = (dict, data) => {
    let filters = resolve(dict.Filter);
    let parms = resolve(dict.DecodeParms);
    if (filters === undefined || filters === null) filters = [];
    if (!Array.isArray(filters)) { filters = [filters]; parms = [parms]; }
    if (!Array.isArray(parms)) parms = filters.map(() => null);
    let b = data;
    for (let k = 0; k < filters.length; k++) {
      const f = resolve(filters[k]);
      const name = f && f.name;
      const p = resolve(parms[k]);
      if (name === 'FlateDecode' || name === 'Fl') {
        const r = flate(b, Math.min(MAX_STREAM, decodedCap - decoded) + 1);
        // Bytes after the deflate data ends are no part of the stream and no viewer shows them, but a program can read
        // them, and they may be compressed in a way no check here reads (raw deflate, brotli) or hold a key as hex, so
        // anything but white space there refuses the file (review 8; no real PDF of the 610 has any).
        if (r.rest.length && !/^[\0\t\n\f\r ]*$/.test(r.rest.toString('latin1'))) no(WHY.damaged);
        b = unpredict(r.out, p);
      } else if (name === 'ASCII85Decode' || name === 'A85') b = ascii85(b, decodedCap - decoded);
      else if (name === 'ASCIIHexDecode' || name === 'AHx') b = asciiHex(b);
      else if (name === 'RunLengthDecode' || name === 'RL') b = runLength(b, decodedCap - decoded);
      else if ((name === 'DCTDecode' || name === 'DCT' || name === 'JPXDecode') && k === filters.length - 1) return { image: b };
      else return no(WHY.damaged);
      if (b.length > MAX_STREAM) no(WHY.tooBig);
    }
    decoded += b.length;
    if (decoded > decodedCap) no(WHY.tooBig);
    return { bytes: b };
  };
  for (const st of streamsInOrder) {
    const d = decodeStream(st.dict, st.data);
    decodedSt.set(st, d);
    /* Object streams hold more objects. Each is parsed only within its own slice (offsets strictly increasing), so one
       large value cannot be parsed once per entry; and the later definition in the file wins, as a viewer reads it. */
    if (st.dict.Type && st.dict.Type.name === 'ObjStm' && d.bytes) {
      const os = d.bytes.toString('latin1');
      const n = resolve(st.dict.N), first = resolve(st.dict.First);
      if (!Number.isSafeInteger(n) || !Number.isSafeInteger(first) || n < 0 || first > os.length) no(WHY.damaged);
      const nums = os.slice(0, first).trim().split(/[\0\t\n\f\r ]+/).filter(Boolean).map(Number);
      if (nums.length !== 2 * n || nums.some((x) => !Number.isSafeInteger(x) || x < 0)) no(WHY.damaged);
      if ((count += n) > MAX_OBJECTS) no(WHY.tooBig);
      for (let k = 0; k < n; k++) {
        const from = first + nums[2 * k + 1];
        const to = k + 1 < n ? first + nums[2 * k + 3] : os.length;
        if (!(from < to) || to > os.length) no(WHY.damaged);
        const v = parseValue(os.slice(from, to), 0, ctx, 0).v;
        const key = nums[2 * k] + ' 0';
        const had = objects.get(key);
        everyValue.push(v);
        defined(key, v, null);
        if (!had || had.at < st.at) objects.set(key, { v, stream: null, at: st.at });
      }
    }
  }
  for (const st of streamsInOrder) {
    const ty = st.dict.Type && st.dict.Type.name;
    if (ty === 'EmbeddedFile') no(WHY.embedded);
  }
  // A file specification with an embedded file (an /EF entry), at any depth and with or without its /Type.
  const visit = (v, depth, fn) => {
    if (!v || depth > MAX_DEPTH) return;
    if (Array.isArray(v)) { for (const x of v) visit(x, depth + 1, fn); return; }
    if (v.dict) { fn(v.dict); for (const x of Object.values(v.dict)) visit(x, depth + 1, fn); }
  };
  for (const [, o] of objects) visit(o.v, 0, (d) => { if (d.EF !== undefined) no(WHY.embedded); });
  for (const st of streamsInOrder) visit({ dict: st.dict }, 0, (d) => { if (d.EF !== undefined) no(WHY.embedded); });

  /* 4. Page text, read through each font, for every page and every form it draws. */
  const fontCache = new Map();
  const fontOf = (ref, v) => {
    const k = ref || null;
    if (k && fontCache.has(k)) return fontCache.get(k);
    const f = resolve(v);
    const d = f && f.dict;
    let out = { unreadable: true };
    if (d) {
      const sub = d.Subtype && d.Subtype.name;
      const tu = d.ToUnicode && d.ToUnicode.ref ? decodedOf.get(d.ToUnicode.ref) : null;
      const cmap = tu && tu.bytes ? parseCMap(tu.bytes.toString('latin1')) : null;
      if (sub === 'Type0') out = { two: true, cmap };
      else {
        let base = null, diffs = Object.create(null);
        const enc = resolve(d.Encoding);
        const encName = enc && enc.name ? enc.name : enc && enc.dict && resolve(enc.dict.BaseEncoding) ? resolve(enc.dict.BaseEncoding).name : null;
        if (encName === 'WinAnsiEncoding' || encName === 'StandardEncoding' || encName === 'MacRomanEncoding' || encName === 'PDFDocEncoding') base = encName;
        if (enc && enc.dict && Array.isArray(resolve(enc.dict.Differences))) {
          let code = 0;
          for (const x of resolve(enc.dict.Differences)) { if (typeof x === 'number') code = x; else if (x && x.name !== undefined) diffs[code++] = x.name; }
        }
        const desc = resolve(d.FontDescriptor);
        const flags = desc && desc.dict && typeof resolve(desc.dict.Flags) === 'number' ? resolve(desc.dict.Flags) : 0;
        const symbolic = (flags & 4) !== 0 && (flags & 32) === 0;
        // No encoding said: a standard font, or a non-symbolic one, reads as the standard encoding. Not an embedded Type 1
        // program with no /Encoding at all: it uses its own built-in encoding, which can put letters at other codes (old
        // LaTeX output), so its text is read only through a ToUnicode map, and without one is unreadable (review 9).
        const builtIn = (enc === undefined || enc === null) && (sub === 'Type1' || sub === 'MMType1')
          && desc && desc.dict && (desc.dict.FontFile !== undefined || desc.dict.FontFile3 !== undefined);
        if (!base && !Object.keys(diffs).length && sub !== 'Type3' && !symbolic && !builtIn) base = 'StandardEncoding';
        out = { two: false, cmap, base, diffs, type3: sub === 'Type3' };
      }
    }
    if (k) fontCache.set(k, out);
    return out;
  };
  const showString = (font, raw) => {
    if (!font || font.unreadable) return null;
    let t = '';
    if (font.two || (font.cmap && font.cmap.spaces.length)) {
      const lens = font.cmap && font.cmap.spaces.length ? font.cmap.lens : [font.two ? 2 : 1];
      for (let k = 0; k < raw.length;) {
        let hit = false;
        for (const len of lens) {
          if (k + len > raw.length) continue;
          let code = 0; for (let q = 0; q < len; q++) code = code * 256 + raw.charCodeAt(k + q);
          const inSpace = !font.cmap || !font.cmap.spaces.length || font.cmap.inSpace(len, code);
          if (!inSpace) continue;
          const u = font.cmap ? cmapLookup(font.cmap, len, code) : null;
          if (u === null) return null;
          t += u; k += len; hit = true; break;
        }
        if (!hit) return null;
      }
      return t;
    }
    for (let k = 0; k < raw.length; k++) {
      const code = raw.charCodeAt(k);
      let u = font.cmap ? cmapLookup(font.cmap, 1, code) : null;
      if (u === null && font.diffs[code] !== undefined) u = glyphChar(font.diffs[code]);
      if (u === null && font.diffs[code] === undefined && font.base) u = font.base === 'WinAnsiEncoding' ? winAnsi(code) : String.fromCharCode(code);
      if (u === null) return null;
      t += u;
    }
    return t;
  };
  /* Interpreting content is budgeted like decoding, and the page text is counted as it grows: pages can share one
     content stream, so without a budget a small file is read once per page (kosmos#10780 review 1). */
  const pageText = [];
  const pageTight = [];
  let pageTextBytes = 0, interpreted = 0;
  const drawn = new Set();
  const ran = new Set();
  const resSets = new Set();
  /* An inline image (BI <dict> ID <data> EI) whose dictionary starts at `from`: a filter its own dictionary names (/F or
     /Filter) is decoded as an image stream's is, so the check reads the pixels and not their compressed form (review 6).
     Decode parameters are refused: no measured file has them on an inline image. Returns the index past EI, or -1 when
     there is no ID or EI. */
  const inlineImage = (cs, bytes, from) => {
    const id = /[\0\t\n\f\r ]ID[\0\t\n\f\r ]/g; id.lastIndex = from;
    const m = id.exec(cs); if (!m) return -1;
    const ei = /[\0\t\n\f\r ]EI(?=[\0\t\n\f\r ]|$)/g; ei.lastIndex = m.index + m[0].length;
    const e = ei.exec(cs); if (!e) return -1;
    // An EI token inside the data, with no white space before it, is where some viewers end the image; the text after it
    // would then be drawn while this reader took it for pixels, so the file is refused (review 9).
    if (/EI(?![^\0\t\n\f\r ()<>[\]{}/%])/.test(cs.slice(m.index + m[0].length, e.index))) no(WHY.damaged);
    const head = cs.slice(from, m.index);
    if (/\/(?:DP|DecodeParms)(?![A-Za-z0-9])/.test(head)) no(WHY.damaged);
    const fm = /\/(?:F|Filter)(?![A-Za-z0-9])[\0\t\n\f\r ]*(\/[A-Za-z0-9]+|\[[^\]]*\])/.exec(head);
    if (/\/(?:F|Filter)(?![A-Za-z0-9])/.test(head) && !fm) no(WHY.damaged);
    let px = bytes.subarray(m.index + m[0].length, e.index);
    if (fm) {
      const names = (fm[1].match(/\/[A-Za-z0-9]+/g) || []).map((n) => ({ name: n.slice(1) }));
      const d = decodeStream({ Filter: names }, px);
      if (d.image) { if (!binaryClean(d.image)) no(WHY.secret); }
      else px = d.bytes;
    }
    if (!binaryClean(px, 'image')) no(WHY.secret);   // image data, as an image stream's
    return e.index + 3;
  };
  const runContent = (bytes, resources, depth) => {
    if (depth > MAX_DEPTH) no(WHY.damaged);
    if ((interpreted += bytes.length) > decodedCap) no(WHY.tooBig);
    const res = resolve(resources);
    if (res && res.dict) resSets.add(res);
    const fonts = res && res.dict ? resolve(res.dict.Font) : null;
    const xobjs = res && res.dict ? resolve(res.dict.XObject) : null;
    const cs = bytes.toString('latin1');
    const operands = [];
    /* Text stays on one line until the baseline moves. Runs placed apart on one baseline are joined with a space in the
       line every rule reads, and without one in a tight copy that the named key rules read (not the random-run rule,
       which gluing a label to a number sets off): a value cut into runs at one height is read whole either way. */
    let font = null, line = '', tight = '', y = 0, lineY = null;
    const fontStack = [];
    const operandStrings = (v, d) => {
      if (d > MAX_DEPTH || v === null || v === undefined) return;
      if (v.str !== undefined) ctx.str(v.str);
      else if (Array.isArray(v)) for (const x of v) operandStrings(x, d + 1);
      else if (v.dict) for (const x of Object.values(v.dict)) operandStrings(x, d + 1);
    };
    const flush = () => {
      if (line) { pageText.push(line); pageTight.push(tight); pageTextBytes += line.length + tight.length; if (pageTextBytes > MAX_TEXT) no(WHY.tooBig); line = ''; tight = ''; }
    };
    const moveTo = (ny) => { if (lineY !== null && ny !== lineY) flush(); else if (line) line += ' '; y = ny; lineY = ny; };
    const show = (str) => {
      const t = showString(font, str);
      if (t === null) no(WHY.fontText);
      line += t; tight += t;
      if (line.length > MAX_TEXT) no(WHY.tooBig);
    };
    const sink = { str: () => {} };
    let i2 = 0;
    for (;;) {
      i2 = skipWs(cs, i2);
      if (i2 >= cs.length) break;
      const c = cs.charCodeAt(i2);
      if (isRegular(c) && !NUM.test(cs.slice(i2, regularRun(cs, i2))) && !/^(true|false|null)$/.test(cs.slice(i2, regularRun(cs, i2)))) {
        const j = regularRun(cs, i2);
        const op = cs.slice(i2, j);
        i2 = j;
        if (op === 'BI') {                                                   // an inline image: its bytes get the binary check
          const end = inlineImage(cs, bytes, i2);
          if (end < 0) no(WHY.damaged);
          i2 = end; operands.length = 0; continue;
        }
        /* A show or font operator with the wrong number of operands is refused: a viewer would take the last ones and
           this reader the first, so the text read could differ from the text shown (review 9). */
        const want = OPERANDS[op];
        if (want !== undefined && operands.length !== want) no(WHY.damaged);
        if (!SHOWS.has(op)) for (const v of operands) operandStrings(v, 0);   // alt text, ActualText: read decoded (review 9)
        if (op === 'Tf') { const nm = operands[0]; const ref = fonts && fonts.dict && nm && nm.name !== undefined ? fonts.dict[nm.name] : null; font = ref === undefined || ref === null ? null : fontOf(ref.ref, ref); }
        else if (op === 'Tj') { if (operands[0] && operands[0].str !== undefined) show(operands[0].str); }
        else if (op === "'" || op === '"') { flush(); const x = operands[operands.length - 1]; if (x && x.str !== undefined) show(x.str); }
        else if (op === 'TJ') { for (const x of Array.isArray(operands[0]) ? operands[0] : []) { if (x && x.str !== undefined) show(x.str); else if (typeof x === 'number' && x < -250) line += ' '; } }
        /* The font is part of the graphics state: q saves it, Q restores it, and gs can set it from an ExtGState's /Font
           (review 9). An unmatched Q leaves it as it is. */
        else if (op === 'q') { if (fontStack.push(font) > MAX_FONT_STACK) no(WHY.damaged); }
        else if (op === 'Q') { if (fontStack.length) font = fontStack.pop(); }
        else if (op === 'gs') {
          const gsd = res && res.dict ? resolve(res.dict.ExtGState) : null;
          const g = gsd && gsd.dict && operands[0] && operands[0].name !== undefined ? resolve(gsd.dict[operands[0].name]) : null;
          const gf = g && g.dict ? resolve(g.dict.Font) : undefined;
          if (gf !== undefined && gf !== null) {
            if (!Array.isArray(gf) || !gf[0] || !gf[0].ref) no(WHY.damaged);
            font = fontOf(gf[0].ref, gf[0]);
          }
        }
        else if (op === 'BT') { y = 0; }
        else if (op === 'Tm') { if (typeof operands[5] === 'number') moveTo(operands[5]); else flush(); }
        else if (op === 'Td' || op === 'TD') { if (typeof operands[1] === 'number') { if (operands[1] !== 0) moveTo(y + operands[1]); } else flush(); }
        else if (op === 'T*') { flush(); lineY = null; }
        else if (op === 'Do' && xobjs && xobjs.dict && operands[0] && operands[0].name !== undefined) {
          const ref = xobjs.dict[operands[0].name];
          if (ref && ref.ref && !drawn.has(ref.ref)) {
            const o = objects.get(ref.ref);
            const sd = o && o.v && o.v.dict;
            if (sd && sd.Subtype && sd.Subtype.name === 'Form') {
              drawn.add(ref.ref); ran.add(recOf(ref.ref));
              const dec = decodedOf.get(ref.ref);
              if (dec && dec.bytes) runContent(dec.bytes, sd.Resources !== undefined ? sd.Resources : resources, depth + 1);
            }
          }
        }
        operands.length = 0;
        continue;
      }
      const v = parseValue(cs, i2, sink, 0);
      operands.push(v.v); i2 = v.i;
    }
    flush();
  };
  // The page tree, with inherited resources; annotation appearances and Type3 glyphs are forms too.
  const pageSeen = new Set();
  const walk = (ref, inherited, depth) => {
    if (depth > MAX_DEPTH || !ref || !ref.ref || pageSeen.has(ref.ref)) return;
    pageSeen.add(ref.ref);
    const node = resolve(ref);
    const d = node && node.dict;
    if (!d) return;
    const res = d.Resources !== undefined ? d.Resources : inherited;
    const kids = resolve(d.Kids);
    if (Array.isArray(kids)) { for (const k of kids) walk(k, res, depth + 1); return; }
    const contents = resolve(d.Contents);
    const parts = Array.isArray(contents) ? contents : d.Contents ? [d.Contents] : [];
    // A page's content streams are one stream cut into pieces: read joined, so text split across them is whole.
    for (const p of parts) if (p && p.ref) ran.add(recOf(p.ref));
    const joined = Buffer.concat(parts.map((p) => { const dec = p && p.ref ? decodedOf.get(p.ref) : null; return dec && dec.bytes ? Buffer.concat([dec.bytes, Buffer.from('\n')]) : Buffer.alloc(0); }));
    runContent(joined, res, 0);
    const annots = resolve(d.Annots);
    for (const a of Array.isArray(annots) ? annots : []) {
      const ad = resolve(a); const ap = ad && ad.dict ? resolve(ad.dict.AP) : null;
      const nrm = ap && ap.dict ? ap.dict.N : null;
      const forms = nrm && nrm.ref ? [nrm] : nrm && resolve(nrm) && resolve(nrm).dict ? Object.values(resolve(nrm).dict) : [];
      for (const f of forms) {
        if (!f || !f.ref || drawn.has(f.ref)) continue;
        drawn.add(f.ref); ran.add(recOf(f.ref));
        const o = objects.get(f.ref); const dec = decodedOf.get(f.ref);
        if (o && o.v && o.v.dict && dec && dec.bytes) runContent(dec.bytes, o.v.dict.Resources !== undefined ? o.v.dict.Resources : res, 1);
      }
    }
  };
  // The document's root is the one named last in the file, in a classic trailer or a cross-reference stream alike.
  const rootRef = [...trailers.map((t) => ({ r: t.dict.Root, at: t.at })), ...streamsInOrder.filter((st) => st.dict.Type && st.dict.Type.name === 'XRef').map((st) => ({ r: st.dict.Root, at: st.at }))]
    .filter((x) => x.r && x.r.ref).sort((a, b) => a.at - b.at).map((x) => x.r).pop();
  const root = rootRef ? resolve(rootRef) : null;
  if (!root || !root.dict) no(WHY.damaged);
  walk(root.dict.Pages, null, 0);
  /* Content the page walk did not reach (a form or pattern no page draws, another appearance, an older page content a
     writer left behind, which 27 of 610 real PDFs hold): forms and patterns are run with their own resources. Any other
     stream that shows text is run with each set of fonts the document gives the names it uses, and refused when no
     set has them all, since its text can only be read through a font (kosmos#10780 review 1). Font programs and
     colour profiles are skipped. */
  const fontFiles = new Set();
  for (const [, o] of objects) visit(o.v, 0, (d) => {
    for (const k of ['FontFile', 'FontFile2', 'FontFile3', 'DestOutputProfile']) if (d[k] && d[k].ref) fontFiles.add(recOf(d[k].ref));
  });
  const markIccRefs = (v, depth) => {
    if (!v || depth > MAX_DEPTH) return;
    if (Array.isArray(v)) { if (v[0] && v[0].name === 'ICCBased' && v[1] && v[1].ref) fontFiles.add(recOf(v[1].ref)); for (const x of v) markIccRefs(x, depth + 1); }
    else if (v.dict) for (const x of Object.values(v.dict)) markIccRefs(x, depth + 1);
  };
  for (const [, o] of objects) markIccRefs(o.v, 0);
  /* The document's font maps, each distinct one once (pages often repeat one map in their own Resources), indexed by
     font name. Content no page draws is read through the maps that name every font it uses, found from its rarest name,
     and the work of finding them is bounded across the file (review 5: comparing every stream with every page's map
     was quadratic). */
  const fontMaps = [];
  const byName = new Map();
  const rests = new Set();            // objects the text reading rests on: resources, fonts, encodings, maps
  { const seen = new Set();
    const addMap = (fv) => {
      if (fv && fv.ref) rests.add(fv.ref);
      const f = resolve(fv);
      if (!f || !f.dict) return;
      const key = JSON.stringify(Object.keys(f.dict).sort().map((n) => [n, f.dict[n]]));
      if (seen.has(key)) return;
      seen.add(key);
      const at = fontMaps.push(f.dict) - 1;
      for (const n of Object.keys(f.dict)) { if (!byName.has(n)) byName.set(n, []); byName.get(n).push(at); }
    };
    for (const r of resSets) addMap(r.dict.Font);
    /* Round 10: also every font map written anywhere in the file, an older page version's included. Saved changes keep
       an old page's content after its page object is replaced, and the new page can reuse a font name for a different
       font; read through the new map only, the old text came out as other letters and a key in it was stored. */
    const walk = (v, depth) => {
      if (!v || typeof v !== 'object' || depth > 16) return;
      if (Array.isArray(v)) { for (const x of v) walk(x, depth + 1); return; }
      if (!v.dict) return;
      if (v.dict.Font !== undefined) addMap(v.dict.Font);
      if (v.dict.Resources && v.dict.Resources.ref) rests.add(v.dict.Resources.ref);
      for (const x of Object.values(v.dict)) walk(x, depth + 1);
    };
    for (const v of everyValue) walk(v, 0);
  }
  /* Round 10 (Renet, Splinter's rule): a saved change can write a font, its encoding, its ToUnicode map or a page's
     resources again under the same object number (pypdf does). Which version a reader should use is not ours to pick,
     so a file where any of them is defined twice with different content is refused by name. */
  { const rest = (v) => { if (v && v.ref) rests.add(v.ref); };
    for (const fd of fontMaps) for (const n of Object.keys(fd)) {
      rest(fd[n]);
      const f = resolve(fd[n]);
      if (!f || !f.dict) continue;
      for (const k of ['Encoding', 'ToUnicode', 'FontDescriptor', 'DescendantFonts']) rest(f.dict[k]);
      const enc = resolve(f.dict.Encoding);
      if (enc && enc.dict) rest(enc.dict.Differences);
      const ds = resolve(f.dict.DescendantFonts);
      if (Array.isArray(ds)) for (const x of ds) { rest(x); const df = resolve(x); if (df && df.dict) rest(df.dict.FontDescriptor); }
    }
    for (const k of rests) if (differs(k)) no(WHY.fontText);
  }
  const mapsFor = new Map();
  let lookups = 0;
  const MAX_FONT_LOOKUPS = 200000;
  for (const st of streamsInOrder) {
    if (ran.has(st) || fontFiles.has(st)) continue;
    const d = decodedSt.get(st);
    if (!d || !d.bytes) continue;
    const sub = st.dict.Subtype && st.dict.Subtype.name;
    if (sub === 'Image' || (st.dict.Type && ['XRef', 'ObjStm', 'Metadata'].includes(st.dict.Type.name))) continue;
    if (sub === 'Form' || resolve(st.dict.PatternType) === 1) { ran.add(st); runContent(d.bytes, st.dict.Resources, 1); continue; }
    const cs = d.bytes.toString('latin1');
    if (!showsText(cs)) {
      // no text, but its inline images still get their own filter decoded (review 7); one with no ID or EI ends the
      // search, and its bytes are still read as they are below
      for (let at = cs.search(BI_TOKEN); at >= 0;) {
        const end = inlineImage(cs, d.bytes, at + 3);
        if (end < 0) break;
        const next = cs.slice(end).search(BI_TOKEN);
        at = next < 0 ? -1 : end + next;
      }
      continue;
    }
    const used = [...new Set([...cs.matchAll(TF_NAME)].map((m) => m[1]))].sort();
    const usedKey = JSON.stringify(used);
    let maps = mapsFor.get(usedKey);
    if (!maps) {
      maps = new Map();
      const lists = used.map((n) => byName.get(n) || []);
      const rarest = lists.reduce((a, b) => (b.length < a.length ? b : a), lists[0] || []);
      if ((lookups += rarest.length * Math.max(1, used.length)) > MAX_FONT_LOOKUPS) no(WHY.tooBig);
      for (const at of rarest) {
        const fd = fontMaps[at];
        const mp = Object.create(null);
        if (!used.every((n) => fd[n] !== undefined && (mp[n] = fd[n]))) continue;
        maps.set(JSON.stringify(used.map((n) => [n, mp[n]])), mp);
      }
      mapsFor.set(usedKey, maps);
    }
    if (!maps.size) no(WHY.fontText);
    if (maps.size > 16) no(WHY.tooBig);
    for (const mp of maps.values()) runContent(d.bytes, { dict: { Font: { dict: mp } } }, 1);
  }

  /* 5. Read it all: the skeleton (everything outside stream bodies), every decoded string, the page text, and every
        decoded stream (text by its bytes, else the binary check; images get the binary check as stored). */
  readText(skeleton.join(''), true);
  readText(strings.join('\n'));
  readText(pageText.join('\n'));
  readTight(pageTight.join('\n'));
  /* Samples: an image's decoded pixels, a colour profile (an ICCBased colour space's stream) and an xref stream's
     offsets. They are read as image data is (printable runs, the random-run rule set aside), never as text: pixel
     noise sets off that rule (78 of 610 real PDFs, kosmos#10780). */
  const samples = new Set();
  const markIcc = (v, depth) => {
    if (!v || depth > MAX_DEPTH) return;
    if (Array.isArray(v)) { if (v[0] && v[0].name === 'ICCBased' && v[1] && v[1].ref) samples.add(recOf(v[1].ref)); for (const x of v) markIcc(x, depth + 1); }
    else if (v.dict) {
      if (v.dict.DestOutputProfile && v.dict.DestOutputProfile.ref) samples.add(recOf(v.dict.DestOutputProfile.ref));   // an output intent's profile
      for (const x of Object.values(v.dict)) markIcc(x, depth + 1);
    }
  };
  for (const o of objects.values()) markIcc(o.v, 0);
  // A C2PA manifest (content credentials, signed binary) is read as it is inside a JPEG: as image data.
  const isC2pa = (st) => st.dict.F && st.dict.F.dict && st.dict.F.dict.Subtype && st.dict.F.dict.Subtype.str === 'application/c2pa';
  const isSample = (st) => (st.dict.Subtype && st.dict.Subtype.name === 'Image') || (st.dict.Type && st.dict.Type.name === 'XRef') || samples.has(st) || isC2pa(st);
  for (const st of streamsInOrder) {
    const d = decodedSt.get(st);
    if (d.image) { if (!binaryClean(d.image)) no(WHY.secret); continue; }
    if (isSample(st)) { if (!binaryClean(d.bytes, 'image')) no(WHY.secret); continue; }
    readBytes(d.bytes);
  }
  return { action: 'store', data: buf, redacted: [] };
}

module.exports = { pdfScan, pdfHeaderAt, laterHeaders, LATE_TRIES, WHY, MAX_FILE, MAX_STREAM, MAX_DECODED, MAX_TEXT, ascii85, runLength };   // the two decoders for their bounds' tests
