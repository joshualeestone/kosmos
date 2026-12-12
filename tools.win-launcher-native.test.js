'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * win32-launcher-native: Kosmos.exe presents itself as a Windows program.
 *
 *   node --test tools.win-launcher-native.test.js
 *
 * Plan: .claude/plans/win32-launcher-native-20260912T2148Z.md. Audit findings
 * W-04 (run from inside the zip), W-07 (no console window), W-08 (icon and
 * version information), and the zip README's Windows wording.
 *
 * 🔑 THE BINARY IS READ, NOT TRUSTED TO THE SOURCE. Kosmos.exe is committed
 * prebuilt (tools/windows/README.md), so "the source says /target:winexe" proves
 * nothing about the file that ships. The PE header and resource tree are parsed
 * here in plain JS, so these run on the Mac release lane too. Only the tests
 * that EXECUTE the exe need Windows.
 *
 * 🛑 THE EXE IS ONLY EVER RUN WHERE IT CANNOT REACH THE HAND-OFF. The board's
 * hand-off to its logon task (registering \Kosmos\board, moving engine-path)
 * lives in the real app\server.js, and no test ever gives the exe one. Every run
 * below is in a scratch folder under scratchBase() (os.tmpdir() in long form), in one of three states:
 *   1. no runtime\node.exe: Main returns before any Process.Start;
 *   2. a placeholder runtime\node.exe and no app\server.js: Main returns before
 *      any Process.Start;
 *   3. stageFakeBoard: a real node.exe copied from the test runner, and an
 *      app\server.js the test writes itself -- it starts with FAKE_BOARD_MARKER and
 *      is the only file in app\ -- with no open-board.js (so no opener) and PORT
 *      deleted from the environment. What runs is a few lines this file wrote, not
 *      the board, so there is no hand-off to reach. Its listeners use ephemeral
 *      loopback ports, never the board's.
 * The source-order test pins that nothing is started before the runtime and app
 * checks.
 *
 * KOSMOS_LAUNCHER_EXE_UNDER_TEST points every binary test at another build,
 * which is how the revert controls (a console build, a build without the icon,
 * a build with the zip detection broken) are shown to go red.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
// #5645: the scratch base in its LONG form. A Windows runner's TEMP can be spelled in 8.3 short form (RUNNER~1),
// while the product reports the long form (runneradmin): same folder, different text. realpathSync.native expands
// 8.3 names (and resolves links), so expected paths are built from the spelling the product reports.
const scratchBase = () => fs.realpathSync.native(os.tmpdir());
const { spawn, spawnSync } = require('node:child_process');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const REPO = __dirname;
const EXE_PATH = process.env.KOSMOS_LAUNCHER_EXE_UNDER_TEST || path.join(REPO, 'tools', 'windows', 'Kosmos.exe');
const EXE = fs.readFileSync(EXE_PATH);
const ICO = fs.readFileSync(path.join(REPO, 'assets', 'kosmos.ico'));
const SOURCE = fs.readFileSync(path.join(REPO, 'tools', 'windows', 'KosmosLauncher.cs'), 'utf8');
const VERIFIER = fs.readFileSync(path.join(REPO, 'tools', 'windows', 'verify-launcher.ps1'), 'utf8');
const LAUNCHER_README = fs.readFileSync(path.join(REPO, 'tools', 'windows', 'README.md'), 'utf8');
const WIN = fs.readFileSync(path.join(REPO, 'tools', 'build-kosmos-windows.sh'), 'utf8');

const ICON_SIZES = [16, 32, 48, 256];
const IMAGE_SUBSYSTEM_WINDOWS_GUI = 2;
const RT_ICON = 3;
const RT_GROUP_ICON = 14;
const RT_VERSION = 16;
const WINDOWS_ONLY = { skip: process.platform !== 'win32' && 'running Kosmos.exe needs Windows' };

/* One derivation: the texts and versions the tests expect are read out of the
   launcher's own source, so a reworded message moves the test with it. */
function sourceConstant(name) {
  const m = SOURCE.match(new RegExp('const string ' + name + ' =\\s*"([^"]*)";'));
  assert.ok(m, 'KosmosLauncher.cs no longer defines ' + name);
  return m[1];
}
const INSIDE_ZIP_MESSAGE = sourceConstant('InsideZipMessage');
const PARTIAL_EXTRACT_ADVICE = sourceConstant('PartialExtractAdvice');

/* ---- a small PE reader --------------------------------------------------- */

function peLayout(buf) {
  assert.equal(buf.toString('latin1', 0, 2), 'MZ', 'not a DOS/PE file');
  const pe = buf.readUInt32LE(0x3c);
  assert.equal(buf.toString('latin1', pe, pe + 4), 'PE\0\0', 'no PE signature');
  const sectionCount = buf.readUInt16LE(pe + 6);
  const optionalSize = buf.readUInt16LE(pe + 20);
  const opt = pe + 24;
  const magic = buf.readUInt16LE(opt);
  const dataDirectories = opt + (magic === 0x20b ? 112 : 96);
  const sections = [];
  for (let i = 0; i < sectionCount; i++) {
    const s = opt + optionalSize + i * 40;
    sections.push({ va: buf.readUInt32LE(s + 12), vsize: buf.readUInt32LE(s + 8), raw: buf.readUInt32LE(s + 20), rawSize: buf.readUInt32LE(s + 16) });
  }
  const rvaToOffset = (rva) => {
    const s = sections.find((x) => rva >= x.va && rva < x.va + Math.max(x.vsize, x.rawSize));
    assert.ok(s, 'rva 0x' + rva.toString(16) + ' is in no section');
    return rva - s.va + s.raw;
  };
  return {
    subsystem: buf.readUInt16LE(opt + 68),
    resourceRva: buf.readUInt32LE(dataDirectories + 2 * 8),
    rvaToOffset,
  };
}

/* Every resource leaf as { type, name, data }. Names are numeric ids here. */
function resources(buf) {
  const layout = peLayout(buf);
  if (!layout.resourceRva) return [];
  const root = layout.rvaToOffset(layout.resourceRva);
  const entriesOf = (dirOffset) => {
    const count = buf.readUInt16LE(dirOffset + 12) + buf.readUInt16LE(dirOffset + 14);
    const out = [];
    for (let i = 0; i < count; i++) {
      const e = dirOffset + 16 + i * 8;
      const nameField = buf.readUInt32LE(e);
      const target = buf.readUInt32LE(e + 4);
      out.push({ id: nameField & 0x80000000 ? null : nameField, isDirectory: Boolean(target & 0x80000000), offset: root + (target & 0x7fffffff) });
    }
    return out;
  };
  const leaves = [];
  for (const type of entriesOf(root)) {
    if (!type.isDirectory) continue;
    for (const name of entriesOf(type.offset)) {
      if (!name.isDirectory) continue;
      for (const lang of entriesOf(name.offset)) {
        const dataOffset = layout.rvaToOffset(buf.readUInt32LE(lang.offset));
        const size = buf.readUInt32LE(lang.offset + 4);
        leaves.push({ type: type.id, name: name.id, data: buf.subarray(dataOffset, dataOffset + size) });
      }
    }
  }
  return leaves;
}

/* The sizes an icon directory lists (a GRPICONDIR or an .ico's ICONDIR). Both
   store 256 as 0. entrySize is 14 for a group resource and 16 for a file. */
function iconDirectorySizes(buf, entrySize) {
  const count = buf.readUInt16LE(4);
  const sizes = [];
  for (let i = 0; i < count; i++) sizes.push(buf[6 + i * entrySize] || 256);
  return sizes.sort((a, b) => a - b);
}

/* The image bytes of each entry of an .ico file, in file order. */
function icoImages(buf) {
  const count = buf.readUInt16LE(4);
  const images = [];
  for (let i = 0; i < count; i++) {
    const e = 6 + i * 16;
    const size = buf.readUInt32LE(e + 8);
    const offset = buf.readUInt32LE(e + 12);
    images.push(buf.subarray(offset, offset + size));
  }
  return images;
}

/* The key/value strings of a VS_VERSIONINFO block. Every node is wLength,
   wValueLength, wType, a UTF-16 key, padding to 32 bits, a value, padding, and
   children; a text node (wType 1) measures its value in UTF-16 characters. */
function versionStrings(block) {
  const strings = {};
  const align4 = (n) => (n + 3) & ~3;
  const walk = (offset, end) => {
    while (offset + 6 <= end) {
      const length = block.readUInt16LE(offset);
      if (length === 0) break;
      const valueLength = block.readUInt16LE(offset + 2);
      const isText = block.readUInt16LE(offset + 4) === 1;
      let p = offset + 6;
      let key = '';
      for (; p + 1 < block.length; p += 2) {
        const ch = block.readUInt16LE(p);
        if (ch === 0) { p += 2; break; }
        key += String.fromCharCode(ch);
      }
      p = align4(p);
      const valueBytes = isText ? valueLength * 2 : valueLength;
      if (isText && valueLength > 0) strings[key] = block.toString('utf16le', p, p + valueBytes).replace(/\0+$/, '');
      else if (isText) strings[key] = '';
      walk(align4(p + valueBytes), offset + length);
      offset = align4(offset + length);
    }
  };
  walk(0, block.length);
  return strings;
}

/* ---- the binary --------------------------------------------------------- */

test('W-07: Kosmos.exe is a GUI-subsystem exe, so a double-click opens no console window', () => {
  assert.equal(peLayout(EXE).subsystem, IMAGE_SUBSYSTEM_WINDOWS_GUI,
    'the committed Kosmos.exe is not a GUI exe (subsystem 3 is the console window W-07 removed); rebuild it with /target:winexe');
});

/* #7492: the committed exe carries the source's words. csc stores each `const string` value in the compiled exe as
   UTF-16, behind a length prefix (the byte count, plus one in the user-string heap), so a source text change committed
   with an exe built from the previous text (the exe is rebuilt and signed on the Windows box, by hand) fails here, on
   any machine; verify-launcher.ps1 runs only on Windows. A value made with + from literals and other constants of this
   file is folded first, as csc folds it. It reads text, not bytes: verify-launcher.ps1 still owns the full comparison.
   Decodes \0 \n \r \t \" \' \\ and \uXXXX, the escapes this source uses; another would read as two characters and fail
   here rather than pass. */
function csharpLiteral(raw) {
  return raw.replace(/\\(u[0-9a-fA-F]{4}|[0nrt"'\\])/g, (_, e) => (e[0] === 'u' ? String.fromCharCode(parseInt(e.slice(1), 16))
    : { 0: '\0', n: '\n', r: '\r', t: '\t', '"': '"', "'": "'", '\\': '\\' }[e]));
}
/* kosmos#7503: C# source with every string and char literal's contents blanked (each becomes "" or '') and every comment
   replaced by a space, read one character at a time: regular "..." with backslash escapes, verbatim @"..." with "" for a
   quote, interpolated $"..." (either order with @), char '...' (which stops at a newline, so a stray apostrophe cannot
   swallow the lines after it), // and block comments. A regex over the whole file cannot do this: a '"' char literal
   or a quote in a comment would open a string that swallows the code after it. With keepStrings it keeps every string
   and char literal as written and drops only the comments.
   Review 6: what it does not model is pushed onto `problems` (a line number and what it was) rather than guessed at,
   because a guess that loses its place swallows the code after it, and an unreadable constant swallowed that way is
   lost from every count at once: a regular or interpolated string still open at the end of its line (C# cannot
   continue one there), a quote inside an interpolation hole, and a raw """ string. A # directive line is a comment.
   Review 7: the result is as long as the source, character for character (what is dropped becomes spaces, newlines
   kept), so a position in one reading is the same position in the other and in the source. */
function blankCSharpLiterals(src, { keepStrings = false, problems = [] } = {}) {
  let out = '';
  const lineAt = (at) => src.slice(0, at).split('\n').length;
  const pad = (t) => t.replace(/[^\n]/g, ' ');
  // A literal with its contents blanked: its opening (prefix and quote) and its closing quote kept, the rest spaces.
  const hollow = (t, head, closed) => t.slice(0, head) + pad(t.slice(head, closed ? -1 : undefined)) + (closed ? t.slice(-1) : '');
  for (let i = 0; i < src.length;) {
    const c = src[i];
    const from = i;
    if (c === '/' && src[i + 1] === '/') { while (i < src.length && src[i] !== '\n') i += 1; out += pad(src.slice(from, i)); continue; }
    if (c === '#' && /(^|\n)[ \t]*$/.test(src.slice(Math.max(0, i - 200), i))) { while (i < src.length && src[i] !== '\n') i += 1; out += pad(src.slice(from, i)); continue; }
    if (c === '/' && src[i + 1] === '*') { const end = src.indexOf('*/', i + 2); i = end < 0 ? src.length : end + 2; out += pad(src.slice(from, i)); continue; }
    if (c === "'") {
      i += 1;
      while (i < src.length && src[i] !== "'" && src[i] !== '\n') i += src[i] === '\\' ? 2 : 1;
      const closed = src[i] === "'";
      if (closed) i += 1;
      i = Math.min(i, src.length);
      out += keepStrings ? src.slice(from, i) : hollow(src.slice(from, i), 1, closed);
      continue;
    }
    const m = /^[@$]{0,2}"/.exec(src.slice(i, i + 3));
    if (m) {
      const verbatim = m[0].includes('@');
      const interpolated = m[0].includes('$');
      const at = i;
      // Review 7: only without @: in a verbatim string @"""q" opens with an escaped quote.
      if (!verbatim && src.startsWith('""', i + m[0].length)) problems.push('a raw """ string at line ' + lineAt(at));
      i += m[0].length;
      let hole = 0;
      let ended = '';   // 'closed', 'hole' (a quote in a hole, said already) or '' (the line or the file ran out)
      while (i < src.length) {
        if (interpolated && hole === 0 && src[i] === '{' && src[i + 1] === '{') { i += 2; continue; }
        if (interpolated && src[i] === '{') { hole += 1; i += 1; continue; }
        if (interpolated && hole > 0 && src[i] === '}') { hole -= 1; i += 1; continue; }
        if (hole > 0 && (src[i] === '"' || src[i] === "'")) { problems.push('a quote inside an interpolation hole at line ' + lineAt(i)); ended = 'hole'; break; }
        if (!verbatim && src[i] === '\n') break;
        if (verbatim && hole === 0 && src[i] === '"' && src[i + 1] === '"') { i += 2; continue; }
        if (!verbatim && src[i] === '\\') { i += 2; continue; }
        if (src[i] === '"') { i += 1; ended = 'closed'; break; }
        i += 1;
      }
      if (!ended) problems.push('a string not closed on its line at line ' + lineAt(at));
      out += keepStrings ? src.slice(at, i) : hollow(src.slice(at, i), m[0].length, ended === 'closed');
      continue;
    }
    out += c;
    i += 1;
  }
  return out;
}
/* Every `const string` in `source` as name -> value, folding + over literals and other constants of the file. A value
   that uses anything else (a call, a non-const field) is left out, by name, in `unresolved`. kosmos#7503: so is a
   declaration the value pattern does not read at all (a verbatim @"...", an interpolated $"...", a reference such as
   Foo.Bar, other spacing, the type written String or System.String, a second name after a comma): every name a
   `const string` statement declares is counted on its own, whatever its value looks like. */
function stringConstants(source) {
  const raw = new Map();
  let readings = 0;
  // kosmos#7503 review 3: read with comments dropped, so a commented-out old value cannot stand in for a live declaration.
  const code = blankCSharpLiterals(source, { keepStrings: true });
  const problems = [];
  const blanked = blankCSharpLiterals(source, { problems });
  // Review 7: a match counts only where it starts in code, not inside a string literal that spells a declaration (the
  // blanked reading has spaces there, and the two readings are the same length).
  for (const m of code.matchAll(/const string (\w+) =\s*((?:"(?:[^"\\]|\\.)*"|[A-Za-z_]\w*|\s|\+)+);/g)) {
    if (blanked.startsWith('const string', m.index)) { raw.set(m[1], m[2]); readings += 1; }
  }
  const values = new Map();
  for (let changed = true; changed;) {
    changed = false;
    for (const [name, expr] of raw) {
      if (values.has(name)) continue;
      const parts = [...expr.matchAll(/"((?:[^"\\]|\\.)*)"|([A-Za-z_]\w*)/g)];
      if (parts.some((t) => t[2] !== undefined && !values.has(t[2]))) continue;
      values.set(name, parts.map((t) => (t[2] !== undefined ? values.get(t[2]) : csharpLiteral(t[1]))).join(''));
      changed = true;
    }
  }
  const declared = new Set();
  let declarations = 0;
  // String and char contents are blanked and comments dropped first, so a ; or a comma or an = inside a value can neither
  // end a statement nor add a name, and a declaration written in a comment is not counted.
  // Review 6: a name the value pattern's \w+ cannot spell (@default, a non-ASCII letter) is still a name here, so it is
  // counted and named rather than missed by both scans alike.
  for (const st of blanked.matchAll(/\bconst\s+(?:global\s*::\s*)?(?:System\s*\.\s*)?[Ss]tring\??\s+([^;]*);/g)) {
    const names = [...st[1].matchAll(/(?:^|,)\s*(@?[\p{L}_][\p{L}\p{N}_]*)\s*=/gu)];
    for (const n of names) { declared.add(n[1]); declarations += 1; }
    // Review 7: a statement whose name neither scan can spell (a combining mark, a \uXXXX escape) is said, not lost.
    if (!names.length) problems.push('a const string with a name this test cannot read at line ' + source.slice(0, st.index).split('\n').length);
  }
  const uncollected = [...declared].filter((n) => !raw.has(n));
  return { values, unresolved: [...raw.keys()].filter((n) => !values.has(n)).concat(uncollected, problems.map((p) => '(not read: ' + p + ')')),
    declared: declarations, collected: readings };
}
// ECMA-335 II.23.2: a compressed unsigned integer, as csc writes the length in front of a blob or a user string.
function compressedLength(n) {
  if (n < 0x80) return Buffer.from([n]);
  if (n < 0x4000) return Buffer.from([0x80 | (n >> 8), n & 0xff]);
  return Buffer.from([0xc0 | ((n >> 24) & 0x1f), (n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff]);
}
/* True when `value` is in `exe` as a whole stored string: its UTF-16 bytes right after the length prefix for exactly
   that many bytes, so a value that is only the start of a longer one (a cut sentence in an older exe) is not found. */
function storedInExe(exe, value) {
  const text = Buffer.from(value, 'utf16le');
  const prefixes = [compressedLength(text.length), compressedLength(text.length + 1)];
  for (let at = exe.indexOf(text); at >= 0; at = exe.indexOf(text, at + 1)) {
    if (prefixes.some((p) => at >= p.length && exe.subarray(at - p.length, at).equals(p))) return true;
  }
  return false;
}
function constantsMissingFromExe(source, exe) {
  const { values, unresolved } = stringConstants(source);
  const named = [...values].filter(([, v]) => v);
  return { count: named.length, unresolved, missing: named.filter(([, v]) => !storedInExe(exe, v)).map(([n]) => n) };
}
test('#7492: every string constant in KosmosLauncher.cs is in the committed Kosmos.exe (no exe built from older text)', () => {
  const { count, unresolved, missing } = constantsMissingFromExe(SOURCE, EXE);
  assert.ok(count >= 50, 'found only ' + count + ' string constants in the source: the pattern no longer reads it');
  assert.deepEqual(unresolved, [], 'a const string this test cannot fold: teach stringConstants its form');
  assert.deepEqual(missing, [], 'Kosmos.exe was built from different words than KosmosLauncher.cs: rebuild and sign it on the Windows box (tools/windows/README.md)');
  // CONTROLS, so a pass above is the exe agreeing and not a check that cannot fail: one changed word is caught, and so
  // is a sentence cut off the end (the new value is the start of the old one, which an older exe still holds).
  const changed = SOURCE.replace(/(const string RunningHereMessage =\s*")Kosmos/, '$1Kosmox');
  assert.notEqual(changed, SOURCE, 'the changed-word control did not change the source');
  assert.deepEqual(constantsMissingFromExe(changed, EXE).missing, ['RunningHereMessage']);
  const cut = SOURCE.replace(/(const string RunningHereMessage =\s*"[^"]*?) To see why, run Kosmos\.exe --console\.";/, '$1";');
  assert.notEqual(cut, SOURCE, 'the cut-sentence control did not change the source');
  assert.deepEqual(constantsMissingFromExe(cut, EXE).missing, ['RunningHereMessage']);
  // kosmos#7503: a constant in a form the value pattern cannot read is named, not skipped (each form, in a copy).
  const close = SOURCE.lastIndexOf('}');
  for (const [form, decl] of [['verbatim', 'const string PlantedVerbatim = @"C:\\Kosmos";'], ['interpolated', 'const string PlantedInterpolated = $"Kosmos {1}";'],
    ['reference', 'const string PlantedReference = Other.Name;'], ['spacing', 'const  string PlantedSpacing="x";'],
    ['String', 'const String PlantedType = "x";'], ['System.String', 'const System.String PlantedFullType = "x";'],
    ['second name', 'const string PlantedFirst = "a", PlantedSecond = "b = c";'],
    ['second name after a ; in a value', 'const string PlantedSemi = "a;b", PlantedAfterSemi = "c";'],
    ['global::System.String', 'const global::System.String PlantedGlobal = "x";']]) {
    const planted = SOURCE.slice(0, close) + '    ' + decl + '\n' + SOURCE.slice(close);
    const names = [...decl.matchAll(/(Planted\w+)\s*=/g)].map((x) => x[1]);
    assert.deepEqual(stringConstants(planted).unresolved, names, 'a ' + form + ' const string was skipped silently: ' + decl);
  }
  // CONTROL: a readable constant whose value holds a ; and a comma is read, not flagged.
  for (const value of ['a;b', 'b, c = d']) {   // review 3: the comma arm needs a value with no ; before it
    const readable = SOURCE.slice(0, close) + '    const string PlantedReadable = "' + value + '";\n' + SOURCE.slice(close);
    assert.deepEqual(stringConstants(readable).unresolved, [], 'a readable constant was flagged: ' + value);
    assert.equal(stringConstants(readable).values.get('PlantedReadable'), value);
  }
  // Review 3: a commented-out old value does not stand in for a live declaration of the same name in a form not read.
  const shadowed = SOURCE.slice(0, close) + '    // const string PlantedShadow = "old";\n    const string PlantedShadow = @"new";\n' + SOURCE.slice(close);
  assert.deepEqual(stringConstants(shadowed).unresolved, ['PlantedShadow'], 'a commented-out value hid the live one');
  // Review 3: the declaration scan saw the whole real file: as many declarations as readings (counts, not names, so a
  // name declared twice, once in a form not read, does not hide). 50 is the floor this test already holds the count to.
  const whole = stringConstants(SOURCE);
  assert.ok(whole.collected >= 50 && whole.declared === whole.collected, 'the declaration scan lost part of the file: ' + whole.declared + ' declared, ' + whole.collected + ' read');
  const twice = SOURCE.slice(0, close) + '    class PlantedOther { const string RunningHereMessage = @"other"; }\n' + SOURCE.slice(close);
  const t2 = stringConstants(twice);
  assert.notEqual(t2.declared, t2.collected, 'a name declared twice, once in a form not read, was hidden');
  // An independent count: the value pattern over the raw file (no tokenizer) reads as many as the tokenized read does,
  // so a tokenizer that dropped the same code from both scans still goes red here.
  const rawCount = [...SOURCE.matchAll(/const string (\w+) =\s*((?:"(?:[^"\\]|\\.)*"|[A-Za-z_]\w*|\s|\+)+);/g)].length;
  assert.equal(whole.collected, rawCount, 'the tokenized read and the raw read disagree: ' + whole.collected + ' and ' + rawCount);
  // An odd number of quotes in an interpolation hole is a form the tokenizer does not model: it must go red, not pass.
  const hole = SOURCE.slice(0, close) + '    const string PlantedHole = $"{(true ? "a" : "b")}";\n' + SOURCE.slice(close);
  const th = stringConstants(hole);
  assert.ok(th.unresolved.length > 0 || th.declared !== th.collected, 'an interpolation hole with quotes passed silently');
  // Review 6: the two ways a lost place swallowed an UNREADABLE constant (so both counts lost it alike and agreed): an
  // odd number of quotes in a hole, and a stray quote on a directive line. And names \w+ cannot spell. Each must say so.
  // Each answer is pinned whole, so every rule is held on its own: the rules overlap, and a check for "anything
  // flagged" stayed green with any one of them removed.
  const at = SOURCE.slice(0, close).split('\n').length;   // the planted first line's number
  const notRead = (what, line) => '(not read: ' + what + ' at line ' + line + ')';
  for (const [form, lines, want] of [
    ['odd quotes in a hole', ['var s = $"{s.Replace("\\"", "")}";', 'const string PlantedU = Foo.Bar;', 'var t = "q";'],
      ['PlantedU', notRead('a quote inside an interpolation hole', at), notRead('a string not closed on its line', at)]],
    ['a quote on a #region line', ['#region say "hi', 'const string PlantedU = Foo.Bar;', '#endregion', 'var t = "q";'], ['PlantedU']],
    ['a string left open at the end of its line', ['var s = "open', 'const string PlantedU = Foo.Bar;'],
      ['PlantedU', notRead('a string not closed on its line', at)]],
    ['an @ name', ['const string @PlantedAt = "x";'], ['@PlantedAt']],
    ['a non-ASCII name', ['const string PlantedGröße = "x";'], ['PlantedGröße']],
    // Review 7: a name no scan can spell; a declaration spelled inside a string standing in for the live one; and a
    // verbatim string opening with an escaped quote, which is not a raw string.
    ['a name with a combining mark', ['const string Planted̈X = @"v";'], [notRead('a const string with a name this test cannot read', at)]],
    ['a declaration inside a string', ['var s = "const string PlantedR = PlantedO;"; const string PlantedR = @"v"; const string PlantedO = "o";'], ['PlantedR']],
    ['@"""', ['const string PlantedV = @"""q";'], ['PlantedV']]]) {
    const planted = SOURCE.slice(0, close) + lines.map((l) => '    ' + l + '\n').join('') + SOURCE.slice(close);
    assert.deepEqual(stringConstants(planted).unresolved, want, form + ' was not said as expected');
  }
  // CONTROL for the directive rule: a # inside a string or after code is not a directive, and a directive line with no
  // quote changes nothing.
  const directive = SOURCE.slice(0, close) + '    #region Words\n    const string PlantedHash = "a #b";\n    #endregion\n' + SOURCE.slice(close);
  assert.deepEqual(stringConstants(directive).unresolved, [], 'a plain #region, or a # in a value, was flagged');
  assert.equal(stringConstants(directive).values.get('PlantedHash'), 'a #b');
  // CONTROL: a declaration written only in a comment is not a constant, so it is not flagged.
  const commented = SOURCE.slice(0, close) + '    // const string PlantedInComment = @"x";\n    /* const string PlantedInBlock = $"y"; */\n' + SOURCE.slice(close);
  assert.deepEqual(stringConstants(commented).unresolved, [], 'a declaration in a comment was flagged');
  // And the folded values: a page built with + is read whole (the window's starting page).
  assert.ok(stringConstants(SOURCE).values.get('StartingPage').startsWith('<!doctype html><html><head><meta charset="utf-8">'));
});

test('W-08: Kosmos.exe carries the Kosmos icon at 16, 32, 48 and 256, byte for byte from assets/kosmos.ico', () => {
  const leaves = resources(EXE);
  const groups = leaves.filter((r) => r.type === RT_GROUP_ICON);
  assert.equal(groups.length, 1, 'Kosmos.exe has no icon group resource; it shows the generic program icon (build with /win32icon:)');
  assert.deepEqual(iconDirectorySizes(groups[0].data, 14), ICON_SIZES, 'the icon group does not list the four sizes');
  const images = leaves.filter((r) => r.type === RT_ICON).map((r) => r.data);
  const shipped = icoImages(ICO);
  assert.equal(images.length, shipped.length, 'the exe carries a different number of icon images than assets/kosmos.ico');
  for (const image of shipped) {
    assert.ok(images.some((i) => i.equals(image)), 'an image in assets/kosmos.ico is not in Kosmos.exe; the exe was built from another icon');
  }
});

test('W-08: the version information says Kosmos, carries the LAUNCHER version, and names no company yet', () => {
  const version = resources(EXE).find((r) => r.type === RT_VERSION);
  assert.ok(version, 'Kosmos.exe has no version resource');
  const strings = versionStrings(version.data);
  assert.equal(strings.FileDescription, 'Kosmos', 'FileDescription is what Task Manager and SmartScreen show');
  assert.equal(strings.ProductName, 'Kosmos');
  assert.equal(strings.FileVersion, sourceConstant('LauncherVersion'), 'the exe was not rebuilt after LauncherVersion changed');
  assert.equal(strings.ProductVersion, sourceConstant('LauncherProductVersion'));
  /* It must match the code-signing certificate's subject. The certificate is now
     issued (Kosmos Agent Manager, Inc.) and the committed exe is signed with it,
     but AssemblyCompany is a source change, so it lands with its own rebuild and
     re-sign (a follow-up). Until then these hold, and that change flips them. */
  assert.ok(!strings.CompanyName, 'Kosmos.exe names a company, but the AssemblyCompany follow-up has not landed; flip this assertion with it');
  assert.doesNotMatch(SOURCE, /\[assembly:\s*AssemblyCompany/, 'the source sets AssemblyCompany; flip this assertion in the same change (rebuild + re-sign)');
  /* Never the app's version: the exe is copied unchanged into every release. */
  const appVersion = JSON.parse(fs.readFileSync(path.join(REPO, 'package.json'), 'utf8')).version;
  assert.notEqual(strings.FileVersion.replace(/(\.0)+$/, ''), appVersion.replace(/(\.0)+$/, ''),
    'the launcher carries the app version, which goes stale at the next release');
});

test('W-08: assets/kosmos.ico holds the four sizes and is generated by the committed script', () => {
  assert.equal(ICO.readUInt16LE(2), 1, 'assets/kosmos.ico is not an icon file');
  assert.deepEqual(iconDirectorySizes(ICO, 16), ICON_SIZES);
  const script = fs.readFileSync(path.join(REPO, 'assets', 'make-kosmos-ico.ps1'), 'utf8');
  assert.match(script, /IconSizes = \{ 16, 32, 48, 256 \}/, 'the generator no longer makes the sizes this test expects');
  assert.match(script, /Kosmos-1024-shaped\.png/, 'the generator no longer reads the rounded master');
});

test('the build flags are one fact: the README documents exactly what verify-launcher.ps1 compiles with', () => {
  const flags = VERIFIER.match(/\$FLAGS = @\(([^)]*)\)/);
  assert.ok(flags, 'verify-launcher.ps1 no longer defines $FLAGS');
  const list = [...flags[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
  const icon = VERIFIER.match(/\$ICON_FLAG_FROM_REPO_ROOT = '([^']+)'/);
  assert.ok(icon, 'verify-launcher.ps1 no longer names the icon flag');
  assert.ok(list.includes('/target:winexe'), 'the verifier does not build a GUI exe');
  const block = LAUNCHER_README.match(/## Rebuilding it[\s\S]*?```\n([\s\S]*?)```/);
  assert.ok(block, 'the README lost its build command');
  const documented = block[1].split(/[\s^]+/).filter((t) => t.startsWith('/') && !t.startsWith('/out:'));
  assert.deepEqual(documented, [...list, icon[1]], 'the README and verify-launcher.ps1 build Kosmos.exe with different flags');
});

/* ---- the source, where the binary cannot say it ------------------------ */

test('🛑 nothing is started before the runtime and app checks, so a runtime-less folder never reaches the hand-off', () => {
  const main = SOURCE.slice(SOURCE.indexOf('static int Main('), SOURCE.indexOf('static int Fail('));
  const runtimeCheck = main.indexOf('if (!File.Exists(node))');
  const appCheck = main.indexOf('if (!File.Exists(server))');
  assert.ok(runtimeCheck > 0 && appCheck > runtimeCheck, 'the runtime and app checks moved');
  const starts = [...SOURCE.matchAll(/Process\.Start\(/g)].map((m) => m.index);
  /* The one start outside the launch is taskkill, in the stop path, which only runs
     once the server is already running. */
  const stopAt = SOURCE.indexOf('static void StopServerAndEverythingItStarted(');
  const stopEnd = SOURCE.indexOf('\n    }\n', stopAt);
  assert.ok(stopAt > 0 && stopEnd > stopAt, 'the stop path moved');
  assert.match(SOURCE.slice(stopAt, stopEnd), /"taskkill\.exe"\), "\/PID " \+ server\.Id \+ " \/T \/F"\)/,
    'the stop path no longer ends the board and its descendants with taskkill /T');
  const launches = starts.filter((at) => !(at > stopAt && at < stopEnd));
  assert.equal(starts.length - launches.length, 1, 'the stop path starts something other than one taskkill');
  /* win32-installer-native: every start, by the method it is in. Main starts the board window (or,
     with nobody at the desktop, the opener) and the board; RunEngineHelper starts an engine helper
     (the uninstall or the move), only after a question was answered
     (tools.win-installer-native.test.js); the move starts the moved exe. #1118: the board window
     (Kosmos.exe --window, its own process) asks the opener for the address
     (ResolveBoardAddress), falls back to the opener's browser (OpenInBrowserInstead), and hands a
     web link to the person's browser (OpenInPersonsBrowser). #4543: a board that holds its port
     and does not answer is replaced before the hand-off, by schtasks /End and /Run (RunSchtasks)
     and, when it outlives that, taskkill /T on its listener (EndProcessTree); only for a person at
     a desktop, after the checks (tools.win-launcher-stuck-board-4543.test.js). #9144: the runtime is run once,
     `node -e 0`, to find one that crashes on every run (CheckRuntime), after the checks and before anything
     else runs it, and again by the repair on its fresh copy (tools.win-launcher-runtime-9144.test.js). */
  const declarations = [...SOURCE.matchAll(/\n {4}(?:internal |public |private )?static [^\n(=]*?\b(\w+)\(/g)].map((m) => ({ name: m[1], at: m.index }));
  const ownerOf = (at) => declarations.filter((d) => d.at < at).pop().name;
  assert.deepEqual(launches.map(ownerOf).sort(),
    ['CheckRuntime', 'EndProcessTree', 'Main', 'Main', 'OpenInBrowserInstead', 'OpenInPersonsBrowser', 'ResolveBoardAddress', 'RunEngineHelper', 'RunSchtasks', 'StartLauncherAt'],
    'the launcher starts something other than the window or opener, the server, an engine helper, the installed or moved launcher, the window\'s opener and links, a stuck board\'s replacement, and the runtime check');
  const mainAt = SOURCE.indexOf('static int Main(');
  for (const at of launches.filter((l) => ownerOf(l) === 'Main')) {
    assert.ok(at > mainAt + appCheck, 'a process is started before the runtime and app checks; the tests below would reach the hand-off');
  }
  /* The move is offered only after the checks too; --uninstall comes before them, and starts nothing
     of the board's. */
  assert.ok(main.indexOf('RunInstallerDuties(') > appCheck, 'the installer duties (hand-off, move offer, Start menu) run before the runtime and app checks');
  assert.ok(main.indexOf('if (wantsUninstall) return Uninstall(here, node);') > -1 && main.indexOf('if (wantsUninstall)') < runtimeCheck,
    '--uninstall is no longer its own errand decided before the launch');
});

test('rounds 1-2 BUG: a board PROVABLY serving from the launcher (listening) gets a box that is the person\'s handle on it', () => {
  /* When the hand-off does not happen, server.js serves in place, on a hidden console
     in GUI mode. Without this box the person could neither see nor stop that board,
     and the next Kosmos.exe would die on the port it holds. */
  const handoff = require('./engine/win32handoff');
  const wait = SOURCE.match(/const int CheckForServingAfterMs = (\d+);/);
  assert.ok(wait, 'the launcher no longer names when it starts checking whether the board serves from it');
  assert.equal(Number(wait[1]), handoff.HANDOFF_CHECK_FOR_SERVING_AFTER_MS,
    'the launcher starts checking at a different time than the hand-off says: one fact, two copies, drifted');
  const handoffSource = fs.readFileSync(path.join(REPO, 'engine', 'win32handoff.js'), 'utf8');
  assert.match(handoffSource, /const HANDOFF_CHECK_FOR_SERVING_AFTER_MS = HANDOFF_BUDGET_MS \+ PROBE_TIMEOUT_MS \+ MIN_PORT_RELEASE_WAIT_MS \+ PROBE_TIMEOUT_MS;/,
    'the check mark is no longer derived from the budget and its floors');
  assert.doesNotMatch(SOURCE + handoffSource, /HandOffWorstCaseMs|HANDOFF_WORST_CASE_MS/, 'a constant still claims to be the hand-off\'s worst case, which round 2 measured it is not');
  assert.equal(sourceConstant('RunningHereMessage'),
    "Kosmos couldn't move to the background, so it's running from here instead. Keep this box open while you use Kosmos. Click OK to close it and stop Kosmos here. If 'Start Kosmos when I sign in to Windows' is on in Settings, Kosmos then tries to start again in the background by itself. To see why, run Kosmos.exe --console.");
  /* #7492: the box names the Settings switch the board watchdog (#2988) obeys. One label, two copies
     (the page's and this one), so a reworded switch must reword the box too. */
  const label = fs.readFileSync(path.join(REPO, 'web', 'index.html'), 'utf8').match(/startAtSignInLabel: '([^']+)'/);
  assert.ok(label, 'web/index.html no longer defines startAtSignInLabel');
  assert.ok(sourceConstant('RunningHereMessage').includes("If '" + label[1] + "' is on in Settings"),
    'the launcher box names a Settings switch the page does not show: ' + label[1]);
  const main = SOURCE.slice(SOURCE.indexOf('static int Main('), SOURCE.indexOf('static int Fail('));
  /* Round 2: time alone gave a healthy but slow hand-off a false box. The box is
     reached only through positive proof, and only in GUI mode. */
  /* #2983: a table that cannot be read must not fall back to time -- the board runs
     ensureInstalled and its roster syncs before the hand-off, ~72s worst case, so no
     fixed time tells a slow success from a serve-here. The box is gated on positive
     proof only: the board LISTENING, or its serve-here signal, which the board writes
     only when it decides to serve here. Neither can fire during a hand-off that goes
     on to succeed. */
  assert.match(main,
    /if \(showMessageBoxes\)\s*\{\s*int stillToWaitMs = CheckForServingAfterMs - \(int\)sinceServerStarted\.ElapsedMilliseconds;\s*if \(!p\.WaitForExit\(Math\.Max\(0, stillToWaitMs\)\)\)\s*\{\s*while \(!p\.WaitForExit\(ServingPollMs\)\)\s*\{\s*bool provablyServingHere = ListenerStateOf\(p\.Id\) == ListenerAnswer\.Listening \|\| ServeHereSignalPresent\(serveHereSignal\);\s*if \(provablyServingHere\) \{ servedHere = true; stoppedByPerson = KeepBoardUntilPersonStopsIt\(p\); break; \}\s*\}\s*\}\s*\}/,
    'the box is no longer gated on positive proof alone (the board listening, or its serve-here signal), in GUI mode');
  /* #2983: the time-derived unreadable-table fallback is gone from BOTH sides. It
     fired a false box during a slow-but-successful boot, which is the whole bug. */
  assert.doesNotMatch(SOURCE, /UnreadableTableFallbackMs|unreadableLongPastAnyHandOff|everyReadFailed/,
    'the launcher\'s time-derived unreadable-table fallback is back; #2983 removed it because it boxed a slow-but-successful boot');
  assert.doesNotMatch(handoffSource, /HANDOFF_UNREADABLE_LISTENER_FALLBACK_MS|UNREADABLE_LISTENER_MARGIN_MS/,
    'the node side still derives the removed unreadable-table fallback');
  /* #2983: the serve-here signal is one fact in two copies (convention 5): the C#
     env var name and the node one must be the same string. */
  const envVar = SOURCE.match(/const string ServeHereSignalEnvVar = "([^"]+)";/);
  assert.ok(envVar, 'the launcher no longer names the serve-here signal environment variable');
  assert.equal(envVar[1], handoff.SERVE_HERE_SIGNAL_ENV,
    'the launcher and the board name the serve-here signal variable differently: one fact, two copies, drifted');
  assert.match(main, /string serveHereSignal = ServeHereSignalPath\(\);/,
    'the launcher no longer mints a per-launch serve-here signal path');
  assert.match(main, /if \(serveHereSignal != null\) s\.EnvironmentVariables\[ServeHereSignalEnvVar\] = serveHereSignal;/,
    'the launcher does not tell the board where to write its serve-here signal');
  assert.equal([...main.matchAll(/KeepBoardUntilPersonStopsIt\(/g)].length, 1, 'the box is reachable from Main other than through the positive-proof gate');
  const lookup = SOURCE.slice(SOURCE.indexOf('internal static ListenerAnswer ListenerStateOf('), SOURCE.indexOf('// ---- presenting to a person'));
  assert.ok(lookup.length > 500, 'the listener lookup moved; this reads nothing');
  assert.match(lookup, /TcpListenerStateOf\(processId, AF_INET, IPV4_ROW_BYTES, IPV4_ROW_OWNING_PID_OFFSET\)[\s\S]*TcpListenerStateOf\(processId, AF_INET6, IPV6_ROW_BYTES, IPV6_ROW_OWNING_PID_OFFSET\)/, 'the lookup no longer reads both IPv4 and IPv6 listeners');
  assert.match(lookup, /catch \{ return ListenerAnswer\.CouldNotRead; \}/, 'an exception reading the table can crash the launcher again, taking the person\'s handle with it');
  assert.match(lookup, /const int TCP_TABLE_OWNER_PID_LISTENER = 3;/);
  assert.match(lookup, /if \(result == ERROR_INSUFFICIENT_BUFFER\) continue;/, 'the lookup no longer resizes its buffer');
  assert.match(lookup, /finally\s*\{\s*if \(table != IntPtr\.Zero\) Marshal\.FreeHGlobal\(table\);\s*\}/, 'the lookup no longer frees its buffer on every path');
  /* #4381: nor one the person's Connect ended (tools.windows-computer-mode-4381.test.js). */
  assert.match(main, /if \(p\.ExitCode != 0 && !stoppedByPerson && !endedByConnect\)/, 'a board the person stopped is reported as a crash');
  const keep = SOURCE.slice(SOURCE.indexOf('static bool KeepBoardUntilPersonStopsIt('), SOURCE.indexOf('static void StopServerAndEverythingItStarted('));
  assert.match(keep, /server\.WaitForExit\(\);/, 'nothing watches for the board ending while the box is up');
  assert.match(keep, /PostMessage\(window, WM_CLOSE,/, 'the box is not closed when the board ends by itself');
  /* Retried until the box has returned, and (round 2) checked and enumerated under
     the lock the main thread takes to mark it closed, so no WM_CLOSE reaches the
     crash box shown after it. */
  assert.match(keep, /while \(true\)\s*\{\s*lock \(runningHereBoxLock\)\s*\{\s*if \(boxIsClosed\) return;\s*EnumThreadWindows\(boxThread, closeDialogs, IntPtr\.Zero\);\s*\}/,
    'the watcher checks the box flag and enumerates outside the lock, so it can close the crash box');
  assert.match(keep,
    /ShowMessageBox\(RunningHereMessage, false\);\s*lock \(runningHereBoxLock\) \{ boxIsClosed = true; \}\s*if \(server\.HasExited\) return false;\s*StopServerAndEverythingItStarted\(server\);\s*return true;/,
    'OK does not stop the board, stops one that had already ended, or marks the box closed outside the lock');
});

test('W-07: message boxes are for a person at a desktop, and --console keeps the console launcher', () => {
  assert.match(SOURCE, /showMessageBoxes = !wantsConsole && Environment\.UserInteractive;/,
    'a non-interactive run could show a message box nobody can see and wait on it forever');
  assert.match(SOURCE, /const string ConsoleFlag = "--console";/);
  assert.match(SOURCE, /const string WindowTitle = "Kosmos";/);
  /* The server's start is the old one except for the hidden console. */
  assert.match(SOURCE, /new ProcessStartInfo\(node, "\\"" \+ server \+ "\\""\);\s*s\.UseShellExecute = false;\s*s\.WorkingDirectory = here;/);
  assert.match(SOURCE, /s\.CreateNoWindow = showMessageBoxes;/);
  assert.doesNotMatch(SOURCE, /\bs\.Redirect(StandardOutput|StandardError|StandardInput)\s*=\s*true/,
    'the server\'s output is redirected, which changes what it sees and can hang WaitForExit on a grandchild');
  /* #1118: the ONE redirect is the opener's --print-url answer to the board window, a short-lived
     helper that starts nothing, so no grandchild can hold the pipe. */
  const redirects = [...SOURCE.matchAll(/(\w+)\.Redirect(StandardOutput|StandardError|StandardInput)\s*=\s*true/g)];
  assert.deepEqual(redirects.map((m) => m[0]), ['o.RedirectStandardOutput = true'], 'something other than the opener\'s --print-url answer is redirected');
  assert.match(SOURCE, /if \(printUrlOnly\)\s*\{\s*o\.RedirectStandardOutput = true;/, 'the opener\'s output is redirected when it opens a browser too');
});

/* ---- #1118: the board's own window -------------------------------------- */

function sourceBetween(from, to) {
  const at = SOURCE.indexOf(from);
  const end = SOURCE.indexOf(to, at + 1);
  assert.ok(at > 0 && end > at, 'KosmosLauncher.cs moved ' + from);
  return SOURCE.slice(at, end);
}

test('#1118: a person at a desktop gets the board window, its own process, which never starts the board', () => {
  const main = SOURCE.slice(SOURCE.indexOf('static int Main('), SOURCE.indexOf('static int Fail('));
  assert.match(SOURCE, /const string WindowFlag = "--window";/);
  const dispatch = main.indexOf('if (wantsWindow) return RunBoardWindow(here, node, opener, app, port);');
  assert.ok(dispatch > main.indexOf('if (!File.Exists(server))'), '--window is dispatched before the runtime and app checks');
  assert.ok(dispatch < main.indexOf('RunInstallerDuties('), '--window runs the installer duties (a move offer, the Start menu) before its window');
  /* The window, not the browser, for a person at a desktop; the opener as before with nobody
     there. Both wait on open-board.js, so a test's scratch folder (no opener) starts neither. */
  /* #4381: a connect computer (never with the release switch off) opens only the window, never the opener. */
  assert.match(main, /if \(File\.Exists\(opener\) && \(!connects \|\| Environment\.UserInteractive\)\)\s*\{\s*try\s*\{\s*ProcessStartInfo o = Environment\.UserInteractive\s*\? BoardWindowStartInfo\(here\)\s*: OpenerStartInfo\(here, node, opener, app, port, false\);\s*Process\.Start\(o\);/,
    'the launch no longer chooses the window for a person at a desktop, gated on the opener');
  assert.match(sourceBetween('static ProcessStartInfo BoardWindowStartInfo(', 'static ProcessStartInfo OpenerStartInfo('),
    /new ProcessStartInfo\(Assembly\.GetExecutingAssembly\(\)\.Location, WindowFlag\)/, 'the window is not this same exe with --window');
  /* The opener's arguments are Kosmos.cmd's, as they always were. */
  assert.match(sourceBetween('static ProcessStartInfo OpenerStartInfo(', 'static int RunBoardWindow('),
    /new ProcessStartInfo\(node,\s*"\\"" \+ opener \+ "\\" --port " \+ port \+ " --app \\"" \+ app \+ "\\""/);
  /* 🛑 Closing the window must not stop the board: the window process starts nothing of it. */
  const windowMode = sourceBetween('static int RunBoardWindow(', '// ---- the console, for --console');
  assert.doesNotMatch(windowMode, /\bserver\b|RunInstallerDuties|KeepBoardUntilPersonStopsIt|StopServerAndEverythingItStarted|taskkill/,
    'the board window reaches for the board process, so closing it could stop the board');
  /* One window per board, keyed by the port, so a second double-click brings it forward and a
     test on another port never reaches the person's window. */
  assert.match(windowMode, /new Mutex\(true, "Local\\\\" \+ BoardWindowName\(port\), out firstWindow\)/);
  assert.match(SOURCE, /static string BoardWindowName\(int port\) \{ return "Kosmos\.BoardWindow\." \+ port; \}/);
});

test('#1118: the window signs in through open-board.js --print-url, one flag in two files', () => {
  assert.equal(sourceConstant('PrintUrlFlag'), '--print-url');
  const opener = fs.readFileSync(path.join(REPO, 'tools', 'kosmos-open-board.js'), 'utf8');
  assert.match(opener, /process\.argv\.includes\('--print-url'\)/, 'open-board.js no longer knows --print-url');
  /* Only its own port's address is taken from the opener's answer: never somewhere else. */
  assert.match(sourceBetween('static string ResolveBoardAddress(', 'static int OpenInBrowserInstead('),
    /if \(candidate == plain \|\| candidate\.StartsWith\(plain \+ "\/", StringComparison\.Ordinal\)\) return candidate;/);
  /* The web profile lives with the launcher's per-user state, which the uninstall removes, never
     beside Kosmos.exe inside the build the updater swaps. */
  assert.match(SOURCE, /return Path\.Combine\(LocalAppDataFolder\(\), "Kosmos\\\\WebView2"\);/);
  assert.match(SOURCE, /const string WebView2LoaderRelativePath = "runtime\\\\WebView2Loader\.dll";/);
  assert.match(WIN, /cp "\$TMP\/build\/native\/\$ARCH\/WebView2Loader\.dll" "\$STAGE\/runtime\/WebView2Loader\.dll"/, 'the build no longer puts the loader where the launcher loads it');
});

/* 🛑 COM calls a method by its slot, so a declaration line out of place is a call into the wrong
   method, and the compiler cannot see it. Each list is WebView2.h's (Microsoft.Web.WebView2
   1.0.4191.47, build/native/include), transcribed to the last slot the launcher uses. A published
   WebView2 interface never changes, so these lists never need to move with the SDK. */
const WEBVIEW2_SLOTS = {
  ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler: ['4e8a3389-c9d8-4bd2-b6b5-124fee6cc14d', ['Invoke']],
  ICoreWebView2CreateCoreWebView2ControllerCompletedHandler: ['6c4819f3-c9b7-4260-8127-c9f5bde7f68c', ['Invoke']],
  ICoreWebView2NavigationStartingEventHandler: ['9adbe429-f36d-432b-9ddc-f8881fbd76e3', ['Invoke']],
  ICoreWebView2NewWindowRequestedEventHandler: ['d4c185fe-c81c-4989-97af-2d3fa7ab5651', ['Invoke']],
  ICoreWebView2ProcessFailedEventHandler: ['79e0aea4-990b-42d9-aa1d-0fcc2e5bc7f1', ['Invoke']],
  // #6882: the reload keys (BoardWindowForm.OnAcceleratorKeyPressed).
  ICoreWebView2AcceleratorKeyPressedEventHandler: ['b29c7e28-fa79-41a8-8e44-65811c76dcb2', ['Invoke']],
  ICoreWebView2AcceleratorKeyPressedEventArgs: ['9f760f8a-fb79-42be-9990-7b56900fa9c7', ['get_KeyEventKind', 'get_VirtualKey', 'get_KeyEventLParam',
    'get_PhysicalKeyStatus', 'get_Handled', 'put_Handled']],
  ICoreWebView2Environment: ['b96d755e-0319-4e92-a296-23436f46a1fc', ['CreateCoreWebView2Controller', 'CreateWebResourceResponse']],
  ICoreWebView2Controller: ['4d00c0d1-9434-4eb6-8078-8697a560334f', ['get_IsVisible', 'put_IsVisible', 'get_Bounds', 'put_Bounds',
    'get_ZoomFactor', 'put_ZoomFactor', 'add_ZoomFactorChanged', 'remove_ZoomFactorChanged', 'SetBoundsAndZoomFactor', 'MoveFocus',
    'add_MoveFocusRequested', 'remove_MoveFocusRequested', 'add_GotFocus', 'remove_GotFocus', 'add_LostFocus', 'remove_LostFocus',
    'add_AcceleratorKeyPressed', 'remove_AcceleratorKeyPressed', 'get_ParentWindow', 'put_ParentWindow',
    'NotifyParentWindowPositionChanged', 'Close', 'get_CoreWebView2']],
  ICoreWebView2: ['76eceacb-0462-4d94-ac83-423a6793775e', ['get_Settings', 'get_Source', 'Navigate', 'NavigateToString',
    'add_NavigationStarting', 'remove_NavigationStarting', 'add_ContentLoading', 'remove_ContentLoading', 'add_SourceChanged',
    'remove_SourceChanged', 'add_HistoryChanged', 'remove_HistoryChanged', 'add_NavigationCompleted', 'remove_NavigationCompleted',
    'add_FrameNavigationStarting', 'remove_FrameNavigationStarting', 'add_FrameNavigationCompleted', 'remove_FrameNavigationCompleted',
    'add_ScriptDialogOpening', 'remove_ScriptDialogOpening', 'add_PermissionRequested', 'remove_PermissionRequested',
    'add_ProcessFailed', 'remove_ProcessFailed', 'AddScriptToExecuteOnDocumentCreated', 'RemoveScriptToExecuteOnDocumentCreated',
    'ExecuteScript', 'CapturePreview', 'Reload', 'PostWebMessageAsJson', 'PostWebMessageAsString', 'add_WebMessageReceived',
    'remove_WebMessageReceived', 'CallDevToolsProtocolMethod', 'get_BrowserProcessId', 'get_CanGoBack', 'get_CanGoForward', 'GoBack',
    'GoForward', 'GetDevToolsProtocolEventReceiver', 'Stop', 'add_NewWindowRequested',
    /* #6916: on through the WebResourceRequested slots. */
    'remove_NewWindowRequested', 'add_DocumentTitleChanged', 'remove_DocumentTitleChanged', 'get_DocumentTitle', 'AddHostObjectToScript',
    'RemoveHostObjectFromScript', 'OpenDevToolsWindow', 'add_ContainsFullScreenElementChanged', 'remove_ContainsFullScreenElementChanged',
    'get_ContainsFullScreenElement', 'add_WebResourceRequested', 'remove_WebResourceRequested', 'AddWebResourceRequestedFilter']],
  /* #6916: a request the page starts to this computer on another port is answered with a local 403 before it leaves. */
  ICoreWebView2WebResourceRequestedEventHandler: ['ab00b74c-15f1-4646-80e8-e76341d25d71', ['Invoke']],
  ICoreWebView2WebResourceRequestedEventArgs: ['453e667f-12c7-49d4-be6d-ddbe7956f57a', ['get_Request', 'get_Response', 'put_Response']],
  ICoreWebView2WebResourceRequest: ['97055cd4-512c-4264-8b5f-e3f446cea6a5', ['get_Uri']],
  ICoreWebView2WebResourceResponse: ['aafcc94f-fa27-48fd-97df-830ef75aaec9', ['get_Content']],
  ICoreWebView2Settings: ['e562e4f0-d7fa-43ac-8d71-c05150499f00', ['get_IsScriptEnabled', 'put_IsScriptEnabled',
    'get_IsWebMessageEnabled', 'put_IsWebMessageEnabled', 'get_AreDefaultScriptDialogsEnabled', 'put_AreDefaultScriptDialogsEnabled',
    'get_IsStatusBarEnabled', 'put_IsStatusBarEnabled', 'get_AreDevToolsEnabled', 'put_AreDevToolsEnabled']],
  ICoreWebView2NavigationStartingEventArgs: ['5b495469-e119-438a-9b18-7604f25f2e49', ['get_Uri', 'get_IsUserInitiated',
    'get_IsRedirected', 'get_RequestHeaders', 'get_Cancel', 'put_Cancel', 'get_NavigationId']],
  ICoreWebView2NewWindowRequestedEventArgs: ['34acb11c-fc37-4418-9132-f9c21d1eafb9', ['get_Uri', 'put_NewWindow', 'get_NewWindow', 'put_Handled']],
  ICoreWebView2ProcessFailedEventArgs: ['8155a9a4-1474-4a86-8cae-151b0fa6b8ca', ['get_ProcessFailedKind']],
  /* #3996: the page's count for the taskbar badge (chrome.webview.postMessage). */
  ICoreWebView2WebMessageReceivedEventHandler: ['57213f19-00e6-49fa-8e07-898ea01ecbd2', ['Invoke']],
  ICoreWebView2WebMessageReceivedEventArgs: ['0f99a40c-e962-4207-9e92-e3d542eff849', ['get_Source', 'get_WebMessageAsJson']],
  /* #4381: whether a connect computer's Kosmos Plus sign-in loaded. */
  ICoreWebView2NavigationCompletedEventHandler: ['d33a35bf-1c49-4f98-93ab-006e0533fe1c', ['Invoke']],
  ICoreWebView2NavigationCompletedEventArgs: ['30d68b7d-20d9-4752-a9ca-ec8448fbb5c1', ['get_IsSuccess', 'get_WebErrorStatus', 'get_NavigationId']],
  /* #5483: when a connect window's page commits (the Mac's didCommit). */
  ICoreWebView2ContentLoadingEventHandler: ['364471e7-f2be-4910-bdba-d72077d51c4b', ['Invoke']],
  ICoreWebView2ContentLoadingEventArgs: ['0c8a1275-9b6b-4901-87ad-70df25bafa6e', ['get_IsErrorPage', 'get_NavigationId']],
  /* kosmos#10448: ExecuteScript's completion (BoardWindowForm.TellHomeComputer). */
  ICoreWebView2ExecuteScriptCompletedHandler: ['49511172-cc67-4bca-9923-137112f4c4cc', ['Invoke']],
  /* #7403: a download the window does not save says why. ICoreWebView2_4 restates ICoreWebView2's 58, _2's 7 and
     _3's 5 before its own (tools.win-launcher-download-say-7403.test.js checks each against WebView2.h). */
  ICoreWebView2_4: ['20d02d59-6df2-42dc-bd06-f98a694b1302', ['get_Settings', 'get_Source', 'Navigate', 'NavigateToString', 'add_NavigationStarting', 'remove_NavigationStarting', 'add_ContentLoading', 'remove_ContentLoading', 'add_SourceChanged', 'remove_SourceChanged', 'add_HistoryChanged', 'remove_HistoryChanged', 'add_NavigationCompleted', 'remove_NavigationCompleted', 'add_FrameNavigationStarting', 'remove_FrameNavigationStarting', 'add_FrameNavigationCompleted', 'remove_FrameNavigationCompleted', 'add_ScriptDialogOpening', 'remove_ScriptDialogOpening', 'add_PermissionRequested', 'remove_PermissionRequested', 'add_ProcessFailed', 'remove_ProcessFailed', 'AddScriptToExecuteOnDocumentCreated', 'RemoveScriptToExecuteOnDocumentCreated', 'ExecuteScript', 'CapturePreview', 'Reload', 'PostWebMessageAsJson', 'PostWebMessageAsString', 'add_WebMessageReceived', 'remove_WebMessageReceived', 'CallDevToolsProtocolMethod', 'get_BrowserProcessId', 'get_CanGoBack', 'get_CanGoForward', 'GoBack', 'GoForward', 'GetDevToolsProtocolEventReceiver', 'Stop', 'add_NewWindowRequested', 'remove_NewWindowRequested', 'add_DocumentTitleChanged', 'remove_DocumentTitleChanged', 'get_DocumentTitle', 'AddHostObjectToScript', 'RemoveHostObjectFromScript', 'OpenDevToolsWindow', 'add_ContainsFullScreenElementChanged', 'remove_ContainsFullScreenElementChanged', 'get_ContainsFullScreenElement', 'add_WebResourceRequested', 'remove_WebResourceRequested', 'AddWebResourceRequestedFilter', 'RemoveWebResourceRequestedFilter', 'add_WindowCloseRequested', 'remove_WindowCloseRequested', 'add_WebResourceResponseReceived', 'remove_WebResourceResponseReceived', 'NavigateWithWebResourceRequest', 'add_DOMContentLoaded', 'remove_DOMContentLoaded', 'get_CookieManager', 'get_Environment', 'TrySuspend', 'Resume', 'get_IsSuspended', 'SetVirtualHostNameToFolderMapping', 'ClearVirtualHostNameToFolderMapping', 'add_FrameCreated', 'remove_FrameCreated', 'add_DownloadStarting']],
  ICoreWebView2DownloadStartingEventHandler: ['efedc989-c396-41ca-83f7-07f845a55724', ['Invoke']],
  ICoreWebView2DownloadStartingEventArgs: ['e99bbe21-43e9-4544-a732-282764eafa60', ['get_DownloadOperation']],
  ICoreWebView2DownloadOperation: ['3d6b6cf2-afe1-44c7-a995-c65117714336', ['add_BytesReceivedChanged', 'remove_BytesReceivedChanged', 'add_EstimatedEndTimeChanged', 'remove_EstimatedEndTimeChanged', 'add_StateChanged', 'remove_StateChanged', 'get_Uri', 'get_ContentDisposition', 'get_MimeType', 'get_TotalBytesToReceive', 'get_BytesReceived', 'get_EstimatedEndTime', 'get_ResultFilePath', 'get_State', 'get_InterruptReason']],
  ICoreWebView2StateChangedEventHandler: ['81336594-7ede-4ba9-bf71-acf0a95b58dd', ['Invoke']],
  ICoreWebView2NavigationCompletedEventArgs2: ['fdf8b738-ee1e-4db2-a329-8d7d7b74d792', ['get_IsSuccess', 'get_WebErrorStatus', 'get_NavigationId', 'get_HttpStatusCode']],
  // kosmos#8909: the worker filters (BoardWindowForm.ControllerReady), generated from WebView2.h's ICoreWebView2_22Vtbl.
  ICoreWebView2_22: ['db75dfc7-a857-4632-a398-6969dde26c0a', ['get_Settings', 'get_Source', 'Navigate', 'NavigateToString', 'add_NavigationStarting', 'remove_NavigationStarting', 'add_ContentLoading', 'remove_ContentLoading', 'add_SourceChanged', 'remove_SourceChanged', 'add_HistoryChanged', 'remove_HistoryChanged', 'add_NavigationCompleted', 'remove_NavigationCompleted', 'add_FrameNavigationStarting', 'remove_FrameNavigationStarting', 'add_FrameNavigationCompleted', 'remove_FrameNavigationCompleted', 'add_ScriptDialogOpening', 'remove_ScriptDialogOpening', 'add_PermissionRequested', 'remove_PermissionRequested', 'add_ProcessFailed', 'remove_ProcessFailed', 'AddScriptToExecuteOnDocumentCreated', 'RemoveScriptToExecuteOnDocumentCreated', 'ExecuteScript', 'CapturePreview', 'Reload', 'PostWebMessageAsJson', 'PostWebMessageAsString', 'add_WebMessageReceived', 'remove_WebMessageReceived', 'CallDevToolsProtocolMethod', 'get_BrowserProcessId', 'get_CanGoBack', 'get_CanGoForward', 'GoBack', 'GoForward', 'GetDevToolsProtocolEventReceiver', 'Stop', 'add_NewWindowRequested', 'remove_NewWindowRequested', 'add_DocumentTitleChanged', 'remove_DocumentTitleChanged', 'get_DocumentTitle', 'AddHostObjectToScript', 'RemoveHostObjectFromScript', 'OpenDevToolsWindow', 'add_ContainsFullScreenElementChanged', 'remove_ContainsFullScreenElementChanged', 'get_ContainsFullScreenElement', 'add_WebResourceRequested', 'remove_WebResourceRequested', 'AddWebResourceRequestedFilter', 'RemoveWebResourceRequestedFilter', 'add_WindowCloseRequested', 'remove_WindowCloseRequested', 'add_WebResourceResponseReceived', 'remove_WebResourceResponseReceived', 'NavigateWithWebResourceRequest', 'add_DOMContentLoaded', 'remove_DOMContentLoaded', 'get_CookieManager', 'get_Environment', 'TrySuspend', 'Resume', 'get_IsSuspended', 'SetVirtualHostNameToFolderMapping', 'ClearVirtualHostNameToFolderMapping', 'add_FrameCreated', 'remove_FrameCreated', 'add_DownloadStarting', 'remove_DownloadStarting', 'add_ClientCertificateRequested', 'remove_ClientCertificateRequested', 'OpenTaskManagerWindow', 'PrintToPdf', 'add_IsMutedChanged', 'remove_IsMutedChanged', 'get_IsMuted', 'put_IsMuted', 'add_IsDocumentPlayingAudioChanged', 'remove_IsDocumentPlayingAudioChanged', 'get_IsDocumentPlayingAudio', 'add_IsDefaultDownloadDialogOpenChanged', 'remove_IsDefaultDownloadDialogOpenChanged', 'get_IsDefaultDownloadDialogOpen', 'OpenDefaultDownloadDialog', 'CloseDefaultDownloadDialog', 'get_DefaultDownloadDialogCornerAlignment', 'put_DefaultDownloadDialogCornerAlignment', 'get_DefaultDownloadDialogMargin', 'put_DefaultDownloadDialogMargin', 'add_BasicAuthenticationRequested', 'remove_BasicAuthenticationRequested', 'CallDevToolsProtocolMethodForSession', 'add_ContextMenuRequested', 'remove_ContextMenuRequested', 'add_StatusBarTextChanged', 'remove_StatusBarTextChanged', 'get_StatusBarText', 'get_Profile', 'add_ServerCertificateErrorDetected', 'remove_ServerCertificateErrorDetected', 'ClearServerCertificateErrorActions', 'add_FaviconChanged', 'remove_FaviconChanged', 'get_FaviconUri', 'GetFavicon', 'Print', 'ShowPrintUI', 'PrintToPdfStream', 'PostSharedBufferToScript', 'add_LaunchingExternalUriScheme', 'remove_LaunchingExternalUriScheme', 'get_MemoryUsageTargetLevel', 'put_MemoryUsageTargetLevel', 'get_FrameId', 'ExecuteScriptWithResult', 'AddWebResourceRequestedFilterWithRequestSourceKinds', 'RemoveWebResourceRequestedFilterWithRequestSourceKinds']],
};

test('#1118: every WebView2 interface the launcher declares has WebView2.h\'s id and slot order', () => {
  const declared = [...SOURCE.matchAll(/\[ComImport, Guid\("([0-9a-f-]+)"\), InterfaceType\(ComInterfaceType\.InterfaceIsIUnknown\)\]\npublic interface (\w+)\n\{\n([\s\S]*?)\n\}/g)];
  assert.deepEqual(declared.map((m) => m[2]).sort(), Object.keys(WEBVIEW2_SLOTS).sort(), 'the launcher declares a WebView2 interface this test does not know, or lost one');
  for (const [, guid, name, body] of declared) {
    const [wantGuid, wantSlots] = WEBVIEW2_SLOTS[name];
    assert.equal(guid, wantGuid, name + ' has the wrong interface id');
    const slots = body.split('\n').map((line) => line.match(/^ {4}(?:\[PreserveSig\] )?\w+ (?:_unused_)?(\w+)\(/)).filter(Boolean).map((m) => m[1]);
    assert.deepEqual(slots, wantSlots, name + '\'s methods are not in WebView2.h\'s order, so a call lands in the wrong slot');
  }
});

test('#1118: the uninstall closes the window only once the person said yes, before anything is removed', () => {
  const uninstall = sourceBetween('internal static int Uninstall(', 'internal static string ForgetKeptPlaces(');
  const closes = uninstall.indexOf('closeBoardWindow(BoardPort());');
  assert.ok(closes > uninstall.indexOf('bool alsoDeleteChats = askYesNo(RemoveChatsQuestion);'), 'the window is closed before the person answered');
  assert.ok(closes < uninstall.indexOf('runEngineHelper('), 'the window is closed after the removal, which cannot delete the web profile it holds');
});

test('#3285 review: opening Kosmos.exe again signs an open window in again, through --print-url', () => {
  /* A window that came up signed out (a slow first run, a failed mint, another Kosmos's cookie)
     was stuck: a second double-click only brought it forward, and F5 reloads the same unsigned
     page, while the READ ME tells people to open Kosmos again (from the Start menu, whose shortcut runs
     the installed Kosmos.exe) for exactly this. */
  const windowProc = sourceBetween('protected override void WndProc(', 'protected override void OnFormClosed(');
  assert.match(windowProc, /if \(m\.Msg != 0 && \(uint\)m\.Msg == showMessage\)\s*\{[^}]*Activate\(\);\s*KosmosLauncher\.SetForegroundWindow\(Handle\);\s*SignInAgain\(\);\s*return;/,
    'the window only comes forward when Kosmos.exe is opened again; it does not sign in again');
  const again = sourceBetween('internal void SignInAgain(string keepPage = null)', 'void NavigateToBoard()');
  assert.match(again, /fresh = resolveBoardAddress\(\);/, 'signing in again does not ask open-board.js for a fresh address');
  /* #4381: with what the page must know about this computer's choice (WithModeQuery; nothing, on a computer that runs agents). */
  assert.match(again, /if \(fresh != null && fresh\.Contains\("\?boot="\) && webView != null\) webView\.Navigate\(KosmosLauncher\.WithModeQuery\(KosmosLauncher\.SignInAgainAddress\(fresh, keepPage, port\), mode\)\);/,
    'signing in again loads something other than a fresh signed-in address (#6512: on the page the page-asked sign-in keeps)');
  assert.match(again, /new Thread\(/, 'the fresh address is asked for on the window\'s own thread, freezing it for up to BoardWindowWaitMs');
  assert.match(again, /if \(!navigatedToBoard \|\| signingInAgain \|\| resolveBoardAddress == null\) return;/,
    'a second launch during the first load, or during a sign-in already under way, starts another');
  /* The same --print-url answer as the first load: the nonce travels over the private pipe, never argv. */
  assert.match(SOURCE, /new BoardWindowForm\(port, loader, WebView2UserDataFolder\(\),\s*\(\) => ResolveBoardAddress\(here, node, opener, app, port\), mode, here\);/);
});

test('#3285 review: no box is shown and no browser opened while the window still holds the single-instance lock', () => {
  /* A box up while the lock is held leaves a person with no window: a double-click before OK finds
     the lock taken, asks a window that is gone to come forward, and exits. */
  const run = sourceBetween('static int RunBoardWindow(', 'static BoardWindowForm ShowBoardWindow(');
  const afterLock = run.indexOf('        if (fallbackProblem != null) return OpenInBrowserInstead(');
  assert.ok(afterLock > 0, 'RunBoardWindow no longer falls back after the lock');
  const holdingLock = run.slice(0, afterLock);
  assert.match(holdingLock, /finally \{ onlyWindow\.ReleaseMutex\(\); \}\s*\}\s*$/, 'the lock is not released before the window\'s outcome is acted on');
  assert.doesNotMatch(holdingLock, /ShowMessageBox\(|OpenInBrowserInstead\(|ShowNotice\(|tellPerson\(/, 'a box or the browser fallback runs while the lock is held');
  assert.match(run.slice(afterLock), /if \(stoppedWorking\) ShowMessageBox\(WindowStoppedMessage, true\);/);
  assert.doesNotMatch(sourceBetween('static BoardWindowForm ShowBoardWindow(', 'static string ResolveBoardAddress('), /ShowMessageBox\(|OpenInBrowserInstead\(/,
    'the window\'s run shows a box itself, inside the lock');
});

test('#1118: the window keeps the board\'s own pages and sends every other web address to the browser', WINDOWS_ONLY, (t) => {
  const csc = path.join(process.env.SystemRoot || 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');
  if (!fs.existsSync(csc)) { t.skip('no .NET Framework compiler on this machine'); return; }
  const s = scratch();
  try {
    const probeSource = path.join(s.base, 'AddressProbe.cs');
    fs.writeFileSync(probeSource, [
      'class AddressProbe {',
      '  static int Main(string[] a) {',
      '    System.Console.Write(a[0] == "board" ? KosmosLauncher.IsBoardAddress(a[1], 16180) : a[0] == "own" ? KosmosLauncher.IsWindowOwnPage(a[1]) : KosmosLauncher.IsWebAddress(a[1]));',
      '    return 0;',
      '  }',
      '}',
      '',
    ].join('\n'));
    const probe = path.join(s.base, 'probe.exe');
    const built = spawnSync(csc, ['/nologo', '/target:exe', '/main:AddressProbe', '/out:' + probe, path.join(REPO, 'tools', 'windows', 'KosmosLauncher.cs'), probeSource], { encoding: 'utf8', windowsHide: true });
    assert.equal(built.status, 0, 'the probe did not compile: ' + built.stdout + built.stderr);
    const ask = (kind, address) => String(spawnSync(probe, [kind, address], { encoding: 'utf8', windowsHide: true }).stdout).trim();
    assert.equal(ask('board', 'http://127.0.0.1:16180/?boot=ab12'), 'True');
    assert.equal(ask('board', 'http://localhost:16180/settings'), 'True');
    assert.equal(ask('board', 'http://127.0.0.1:16181/'), 'False', 'another port is somebody else\'s');
    assert.equal(ask('board', 'https://127.0.0.1:16180/'), 'False', 'the board is plain http');
    assert.equal(ask('board', 'https://installkosmos.com/'), 'False');
    assert.equal(ask('web', 'https://platform.openai.com/api-keys'), 'True');
    assert.equal(ask('web', 'http://example.com/'), 'True');
    assert.equal(ask('web', 'file:///C:/Windows/System32/'), 'False', 'a page could hand ShellExecute a file: address');
    assert.equal(ask('web', 'ms-settings:privacy'), 'False');
    /* #3285 review: in the window itself only its own pages stay; mailto:, ms-settings:, search-ms:
       and file: are cancelled and refused (OnNavigationStarting), not left to WebView2's app prompt.
       #5492: this older rule now covers only a computer whose mode is Unset or Unreadable; run, both
       and connect go through ConnectLinkDecision (#5169), pinned in tools.windows-computer-mode-4381.test.js. */
    assert.equal(ask('own', 'about:blank'), 'True');
    assert.equal(ask('own', 'data:text/html;charset=utf-8,Starting'), 'True', 'the Starting Kosmos page would be cancelled');
    for (const other of ['mailto:someone@example.invalid', 'ms-settings:privacy', 'search-ms:query=x', 'file:///C:/Windows/', 'http://127.0.0.1:16181/']) {
      assert.equal(ask('own', other), 'False', other + ' would stay in the window');
    }
  } finally { fs.rmSync(s.base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); }
});

/* ---- the zip README ---------------------------------------------------- */

test('the zip README speaks Windows: Extract, sign in, the real prompts, a folder that is not Projects', () => {
  const readme = WIN.slice(WIN.indexOf("printf 'Kosmos for Windows"), WIN.indexOf('} > "$STAGE/! READ ME FIRST'));
  assert.ok(readme.length > 1000, 'the README block moved; this reads nothing');
  assert.doesNotMatch(readme, /[Uu]npack/, 'the README says "unpack"; Explorer says Extract');
  assert.doesNotMatch(readme, /log in|login/, 'the README says "log in"; Windows says sign in');
  assert.match(readme, /Extract All\.\.\./);
  /* #6679: Kosmos.exe is signed, so the Open File box names a verified publisher; the line telling people to
     click past an unverified one is gone. */
  assert.doesNotMatch(readme, /publisher could not be verified/, 'the README still tells people the publisher is unverified');
  assert.match(readme, /printf 'If a box asks whether to run Kosmos\.exe\\r\\n'\n\s*printf 'from Kosmos Agent Manager, Inc\., click Run\./, 'the README does not say what to click in the Open File box');
  assert.match(readme, /Tip: before you extract, right-click the zip, choose Properties, tick\\r\\n'\n\s*printf 'Unblock/);
  /* #6679: it says plainly that Kosmos.exe is signed, and why Windows may still warn (a new publisher). */
  assert.doesNotMatch(readme, /not signed yet|signed builds are coming|unsigned/, 'the README still says Kosmos is unsigned');
  assert.match(readme, /Kosmos\.exe is signed by Kosmos Agent Manager, Inc\. Kosmos is still\\r\\n'\n\s*printf 'new, so the first time you open it Windows may try to stop you/,
    'the README does not say Kosmos.exe is signed, and why Windows may still warn');
  assert.match(readme, /click the small "More info"|Click the small "More info"/, 'the README dropped the SmartScreen steps');
  assert.doesNotMatch(readme, /—/, 'the README carries an em dash');
  assert.doesNotMatch(readme, /have not bought/, 'the README still says a certificate was not bought');
  /* #3286: Kosmos installs itself into the per-user Programs folder, so the README no longer walks a
     person through making that folder and pasting its path; it names where Kosmos goes, and says
     nothing asks them. %LOCALAPPDATA% rather than a profile path (round 1). */
  assert.match(readme, /computer \(%%LOCALAPPDATA%%\\\\Programs\\\\Kosmos\), adds itself to the Start/, 'the README does not say where Kosmos installs itself');
  assert.match(readme, /Nothing asks you where to\\r\\n'\n\s*printf 'put it, and no administrator is needed\./);
  assert.match(readme, /Extract All\.\.\., and click Extract\. Then open the extracted folder/);
  assert.doesNotMatch(readme, /paste that path into the box|Make a new folder named Kosmos/, 'the README still has people make the install folder by hand');
  assert.doesNotMatch(readme, /AppData\\\\Local\\\\Programs/, 'the README spells out a profile path the person has to guess');
  assert.doesNotMatch(readme, /<your name>\\\\Kosmos\)/, 'the README suggests C:\\Users\\<name>\\Kosmos, where the Projects live (W-09)');
  assert.match(readme, /Bookmarks to Kosmos don\\047t stay signed in\. Always open\\r\\n'\n\s*printf 'Kosmos from the Start menu\./);
  assert.doesNotMatch(readme, /Always open Kosmos from Kosmos\.exe|double-click Kosmos\.exe again/, 'the README sends people back to the extracted Kosmos.exe after telling them they can delete the zip');
  /* win32-installer-native creates the Start menu entry, so the README may name it (#3286). */
  assert.match(readme, /open Start, type Task Scheduler, press Enter, and open\\r\\n'\n\s*printf 'Task Scheduler Library, then the Kosmos folder\./);
  assert.doesNotMatch(readme, /A window opens for a moment/, 'the README still describes the console window W-07 removed');
  assert.match(WIN, /"\$STAGE\/! READ ME FIRST - Windows will warn you\.txt"/, 'the ! filename, which sorts first, is gone');
});

/* ---- running the built exe, where it provably stops -------------------- */

function copyLauncherInto(folder, extra) {
  fs.mkdirSync(folder, { recursive: true });
  fs.copyFileSync(EXE_PATH, path.join(folder, 'Kosmos.exe'));
  if (extra && extra.placeholderRuntime) {
    fs.mkdirSync(path.join(folder, 'runtime'), { recursive: true });
    fs.writeFileSync(path.join(folder, 'runtime', 'node.exe'), '');
  }
  assert.ok(!fs.existsSync(path.join(folder, 'app', 'server.js')), 'a scratch launcher folder must never hold a server that could hand off');
  return path.join(folder, 'Kosmos.exe');
}

/* --console, output captured, stdin empty so a held window cannot wait, and a
   timeout so a launcher that did wait fails instead of hanging the suite. */
function runConsole(exe, tempFolder, timeoutMs) {
  const env = { ...process.env, TEMP: tempFolder, TMP: tempFolder };
  delete env.PORT;
  const r = spawnSync(exe, ['--console'], { env, stdio: ['ignore', 'pipe', 'pipe'], timeout: timeoutMs || 20000, windowsHide: true, encoding: 'utf8' });
  assert.equal(r.error, undefined, 'Kosmos.exe did not run: ' + (r.error && r.error.message));
  return { code: r.status, out: (r.stdout || '') + (r.stderr || '') };
}

function scratch() {
  const base = fs.mkdtempSync(path.join(scratchBase(), 'kln-'));
  const temp = path.join(base, 'fake-temp');
  const elsewhere = path.join(base, 'Users', 'someone');
  fs.mkdirSync(temp, { recursive: true });
  fs.mkdirSync(elsewhere, { recursive: true });
  return { base, temp, elsewhere };
}

test('W-04: run from Explorer\'s zip view (a Temp1_*.zip folder under TEMP, no runtime) says it is still inside the zip', WINDOWS_ONLY, () => {
  const s = scratch();
  try {
    const exe = copyLauncherInto(path.join(s.temp, 'Temp1_kosmos-win-x64.zip'));
    const r = runConsole(exe, s.temp);
    assert.equal(r.code, 1, r.out);
    assert.ok(r.out.includes(INSIDE_ZIP_MESSAGE), 'no inside-the-zip message: ' + r.out);
    assert.ok(!r.out.includes(PARTIAL_EXTRACT_ADVICE), 'the zip case got the partial-extract message too');
  } finally { fs.rmSync(s.base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); }
});

test('W-04: any extraction under TEMP (7-Zip, WinRAR) with no runtime is the zip case too', WINDOWS_ONLY, () => {
  const s = scratch();
  try {
    const exe = copyLauncherInto(path.join(s.temp, '7zO1A2B3C4D'));
    const r = runConsole(exe, s.temp);
    assert.equal(r.code, 1, r.out);
    assert.ok(r.out.includes(INSIDE_ZIP_MESSAGE), 'a Temp extraction was not recognised: ' + r.out);
  } finally { fs.rmSync(s.base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); }
});

test('W-04: a folder named *.zip outside TEMP, with no runtime, is the zip case', WINDOWS_ONLY, () => {
  const s = scratch();
  try {
    const exe = copyLauncherInto(path.join(s.elsewhere, 'Downloads', 'kosmos-win-x64.zip', 'kosmos-win-x64'));
    const r = runConsole(exe, s.temp);
    assert.equal(r.code, 1, r.out);
    assert.ok(r.out.includes(INSIDE_ZIP_MESSAGE), 'a .zip path segment was not recognised: ' + r.out);
  } finally { fs.rmSync(s.base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); }
});

function shortNameOf(p) {
  /* Verbatim, because node would otherwise escape the inner quotes as \" and
     cmd would read a different command. */
  const r = spawnSync('cmd.exe', ['/d', '/c', 'for %I in ("' + p + '") do @echo %~sI'],
    { encoding: 'utf8', windowsHide: true, windowsVerbatimArguments: true });
  return (r.stdout || '').trim() || p;
}

test('W-04: an 8.3 short name on either side (TEMP or the exe\'s own path) still matches', WINDOWS_ONLY, (t) => {
  const s = scratch();
  try {
    const longTemp = path.join(s.temp, 'Temp Folder With Spaces');
    /* No "zip" in the folder name: its 8.3 form would end in .ZIP and match on
       the .zip-segment rule, proving nothing about the temp comparison. */
    const exe = copyLauncherInto(path.join(longTemp, 'extracted by some tool'));
    const shortTemp = shortNameOf(longTemp);
    const shortExe = path.join(shortNameOf(path.dirname(exe)), 'Kosmos.exe');
    if (shortTemp.toLowerCase() === longTemp.toLowerCase()) {
      t.skip('this volume has no 8.3 names, so there is no short form to test');
      return;
    }
    assert.doesNotMatch(shortExe, /\.zip/i, 'the short exe path matches on a .zip segment, so this arm would prove nothing');
    let r = runConsole(exe, shortTemp);
    assert.equal(r.code, 1, r.out);
    assert.ok(r.out.includes(INSIDE_ZIP_MESSAGE), 'a short-name TEMP did not match the long exe path: ' + r.out);
    r = runConsole(shortExe, longTemp);
    assert.equal(r.code, 1, r.out);
    assert.ok(r.out.includes(INSIDE_ZIP_MESSAGE), 'an exe launched by its short path did not match the long TEMP: ' + r.out);
  } finally { fs.rmSync(s.base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); }
});

test('W-04 CONTROL: an ordinary folder with no runtime is a partial extract, NOT the zip case', WINDOWS_ONLY, () => {
  const s = scratch();
  try {
    const exe = copyLauncherInto(path.join(s.elsewhere, 'AppData', 'Local', 'Programs', 'Kosmos'));
    const r = runConsole(exe, s.temp);
    assert.equal(r.code, 1, r.out);
    assert.ok(r.out.includes('Kosmos could not start: the bundled runtime is missing (runtime\\node.exe).'), r.out);
    assert.ok(r.out.includes(PARTIAL_EXTRACT_ADVICE), 'no partial-extract advice: ' + r.out);
    assert.ok(!r.out.includes(INSIDE_ZIP_MESSAGE), 'an ordinary folder was taken for the inside of a zip');
  } finally { fs.rmSync(s.base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); }
});

test('round 1: a sibling of TEMP that merely starts with its name (Temp2 beside Temp) is NOT inside the zip', WINDOWS_ONLY, () => {
  const s = scratch();
  try {
    const temp = path.join(s.base, 'Temp');
    fs.mkdirSync(temp, { recursive: true });
    const exe = copyLauncherInto(path.join(s.base, 'Temp2', 'Kosmos'));
    const r = runConsole(exe, temp);
    assert.equal(r.code, 1, r.out);
    assert.ok(!r.out.includes(INSIDE_ZIP_MESSAGE), 'a folder beside TEMP with a longer name was taken for TEMP: ' + r.out);
    assert.ok(r.out.includes(PARTIAL_EXTRACT_ADVICE), r.out);
  } finally { fs.rmSync(s.base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); }
});

test('round 1: TEMP set to a whole drive (C:\\) does not make every folder on it "inside the zip"', WINDOWS_ONLY, () => {
  const s = scratch();
  try {
    const exe = copyLauncherInto(path.join(s.elsewhere, 'Kosmos'));
    const r = runConsole(exe, path.parse(s.base).root);
    assert.equal(r.code, 1, r.out);
    assert.ok(!r.out.includes(INSIDE_ZIP_MESSAGE), 'a drive-root TEMP claimed a folder on that drive: ' + r.out);
    assert.ok(r.out.includes(PARTIAL_EXTRACT_ADVICE), r.out);
  } finally { fs.rmSync(s.base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); }
});

test('round 1 CONVENTION: --console with both outputs captured and no console to attach to opens no window and does not hold', WINDOWS_ONLY, async () => {
  /* A parent with no console (a detached process, a service-like caller) makes
     AttachConsole fail. Before the fix the launcher then allocated a visible console,
     left the NUL stdin unrestored, and Hold() waited on that new window for a key. */
  const s = scratch();
  try {
    const exe = copyLauncherInto(path.join(s.elsewhere, 'Kosmos'));
    const resultFile = path.join(s.base, 'relay-result.json');
    const relay = [
      "const { spawn } = require('node:child_process');",
      "const [exe, out, waitMs] = process.argv.slice(1);",
      "const child = spawn(exe, ['--console'], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });",
      "let text = ''; let killed = false;",
      "child.stdout.on('data', (d) => { text += d; }); child.stderr.on('data', (d) => { text += d; });",
      "const timer = setTimeout(() => { killed = true; child.kill(); }, Number(waitMs));",
      "child.on('close', (code) => { clearTimeout(timer); require('node:fs').writeFileSync(out, JSON.stringify({ code, killed, text })); });",
    ].join('\n');
    const env = { ...process.env, TEMP: s.temp, TMP: s.temp };
    delete env.PORT;
    const RELAY_WAIT_MS = 10000;
    /* detached on Windows is DETACHED_PROCESS: the relay has no console, so neither
       does anything it starts, and the launcher's AttachConsole fails. */
    const relayProcess = require('node:child_process').spawn(process.execPath, ['-e', relay, exe, resultFile, String(RELAY_WAIT_MS)],
      { detached: true, stdio: 'ignore', windowsHide: true, env });
    await new Promise((resolve) => relayProcess.on('exit', resolve));
    const result = JSON.parse(fs.readFileSync(resultFile, 'utf8'));
    assert.equal(result.killed, false, 'the launcher held on a console of its own nobody can see, until it was killed: ' + result.text);
    /* Only a console the launcher allocated for itself has one attached process, and
       only then does Hold() print its prompt. Measured on the box: with a NUL stdin,
       ReadKey threw instead of blocking, so the old code did not hang there, but it
       still opened a console window and prompted into it. The prompt is the visible
       trace of that window. */
    assert.ok(!result.text.includes('Press any key to close this window.'),
      'the launcher allocated a console window of its own although both outputs were captured: ' + result.text);
    assert.equal(result.code, 1, result.text);
    assert.ok(result.text.includes(PARTIAL_EXTRACT_ADVICE), 'the captured outputs did not get the message: ' + result.text);
  } finally { fs.rmSync(s.base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); }
});

/* A folder with a real node.exe and a FAKE app\server.js: the launcher's own
   behaviour runs end to end, and the thing it starts is a script written here, not
   the board, so no hand-off exists to reach. No open-board.js, so no opener. */
const FAKE_BOARD_MARKER = '// fake board written by tools.win-launcher-native.test.js';
function stageFakeBoard(folder, serverScript) {
  const scratchRoot = path.resolve(scratchBase()).toLowerCase() + path.sep;
  assert.ok(path.resolve(folder).toLowerCase().startsWith(scratchRoot), 'a fake board must be staged under scratchBase(), never beside a real install: ' + folder);
  fs.mkdirSync(path.join(folder, 'runtime'), { recursive: true });
  fs.mkdirSync(path.join(folder, 'app'), { recursive: true });
  const exe = path.join(folder, 'Kosmos.exe');
  if (!fs.existsSync(exe)) fs.copyFileSync(EXE_PATH, exe);
  const node = path.join(folder, 'runtime', 'node.exe');
  if (!fs.existsSync(node)) fs.copyFileSync(process.execPath, node);
  fs.writeFileSync(path.join(folder, 'app', 'server.js'), FAKE_BOARD_MARKER + '\n' + serverScript + '\n');
  assert.deepEqual(fs.readdirSync(path.join(folder, 'app')), ['server.js'], 'the fake app must hold only the fake server');
  assert.ok(fs.readFileSync(path.join(folder, 'app', 'server.js'), 'utf8').startsWith(FAKE_BOARD_MARKER));
  assert.ok(!fs.existsSync(path.join(folder, 'open-board.js')), 'a scratch launcher folder must never start the real opener');
  return exe;
}

test('--console waits on the board and passes its exit code through, with the console launcher\'s lines', WINDOWS_ONLY, () => {
  const s = scratch();
  try {
    const exe = stageFakeBoard(path.join(s.elsewhere, 'Kosmos'), 'process.exit(7);');
    const r = runConsole(exe, s.temp);
    assert.equal(r.code, 7, 'the board\'s exit code did not come back: ' + r.out);
    assert.ok(r.out.includes('Starting Kosmos. It will open in a moment.'), r.out);
    assert.ok(r.out.includes('Kosmos stopped. The lines above say why.'), r.out);
  } finally { fs.rmSync(s.base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); }
});

/* The top-level windows a process owns: its main window handle, and how many message
   boxes (#32770) belong to it. PowerShell, because node has no window API; the script
   travels base64 so no quoting reaches a command line. */
function windowsOwnedBy(pid) {
  const script = [
    '$id = ' + Number(pid),
    "Add-Type -TypeDefinition @'",
    'using System; using System.Text; using System.Runtime.InteropServices;',
    'public static class LauncherWindowProbe {',
    '  public delegate bool Visit(IntPtr window, IntPtr parameter);',
    '  [DllImport("user32.dll")] static extern bool EnumWindows(Visit visit, IntPtr parameter);',
    '  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out uint processId);',
    '  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr window, StringBuilder name, int capacity);',
    '  public static int Dialogs(uint owner) {',
    '    int count = 0;',
    '    Visit visit = (window, parameter) => { uint processId; GetWindowThreadProcessId(window, out processId);',
    '      if (processId == owner) { var name = new StringBuilder(64); GetClassName(window, name, name.Capacity); if (name.ToString() == "#32770") count++; }',
    '      return true; };',
    '    EnumWindows(visit, IntPtr.Zero);',
    '    return count;',
    '  }',
    '}',
    "'@",
    '$p = Get-Process -Id $id -ErrorAction SilentlyContinue',
    '$main = 0; if ($p) { $main = [int64]$p.MainWindowHandle }',
    'Write-Output ("{0} {1}" -f $main, [LauncherWindowProbe]::Dialogs([uint32]$id))',
  ].join('\r\n');
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')],
    { encoding: 'utf8', windowsHide: true, timeout: 30000 });
  const m = String(r.stdout || '').trim().match(/(-?\d+) (\d+)\s*$/);
  assert.ok(m, 'the window probe did not run: ' + (r.stderr || r.stdout || (r.error && r.error.message)));
  return { mainWindow: Number(m[1]), dialogs: Number(m[2]) };
}

function killTree(pid) {
  spawnSync(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe'), ['/PID', String(pid), '/T', '/F'], { windowsHide: true });
}

test('rounds 1-3 BUG, --console arm: a board LISTENING past the check mark is neither boxed nor stopped, and the launcher opens no window', WINDOWS_ONLY, async () => {
  /* The fake board listens (on an ephemeral loopback port, never 16180), so a
     regression that let --console reach the box would show one: the listener gate
     alone would not keep it away. A box closed by the watcher when the board ends
     would leave the exit code green, so the window itself is looked for while the
     board is still up.
     Round 3: nothing here is timed from the test's own start. The look is timed from
     the board's "listening" marker, and the board stays up until the test writes a
     stop file AFTER the look, so neither a slow start nor a slow look (the probe
     compiles C#) lets a regressed box close, or appear, unseen. */
  const checkAfterMs = require('./engine/win32handoff').HANDOFF_CHECK_FOR_SERVING_AFTER_MS;
  /* The board starts before it listens, and a regressed box would appear within the
     check mark plus a few polls of the board starting, so this long after the marker
     is past it. */
  const LOOK_AFTER_LISTENING_MS = checkAfterMs + 2000;
  /* Only a board the test forgot to stop ends by itself, with a code the test can tell
     apart from being stopped, so it can never linger or pass unnoticed. */
  const BOARD_SELF_EXIT_CAP_MS = 60000;
  const BOARD_STOPPED_BY_TEST = 0;
  const BOARD_HIT_ITS_CAP = 3;
  const s = scratch();
  let launcher = null;
  try {
    const listeningMarker = path.join(s.base, 'board-listening');
    const stopFile = path.join(s.base, 'board-stop');
    const exe = stageFakeBoard(path.join(s.elsewhere, 'Kosmos'), [
      "const fs = require('node:fs');",
      "require('node:net').createServer().listen(0, '127.0.0.1', () => fs.writeFileSync(" + JSON.stringify(listeningMarker) + ", 'listening'));",
      'setInterval(() => { if (fs.existsSync(' + JSON.stringify(stopFile) + ')) process.exit(' + BOARD_STOPPED_BY_TEST + '); }, 100);',
      'setTimeout(() => process.exit(' + BOARD_HIT_ITS_CAP + '), ' + BOARD_SELF_EXIT_CAP_MS + ');',
    ].join('\n'));
    const env = { ...process.env, TEMP: s.temp, TMP: s.temp };
    delete env.PORT;
    launcher = spawn(exe, ['--console'], { env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    let out = '';
    launcher.stdout.on('data', (d) => { out += d; });
    launcher.stderr.on('data', (d) => { out += d; });
    const exited = new Promise((resolve) => launcher.on('exit', (code) => resolve(code)));
    let listeningAt = null;
    for (const giveUpAt = Date.now() + BOARD_SELF_EXIT_CAP_MS; Date.now() < giveUpAt && launcher.exitCode === null;) {
      if (fs.existsSync(listeningMarker)) { listeningAt = Date.now(); break; }
      await sleep(100);
    }
    assert.ok(listeningAt, 'the fake board never started listening: ' + out);
    await Promise.race([exited, sleep(LOOK_AFTER_LISTENING_MS)]);
    const windows = windowsOwnedBy(launcher.pid);
    if (windows.mainWindow !== 0 || windows.dialogs > 0) {
      killTree(launcher.pid);
      assert.fail('the --console launcher showed a window while its board was listening: ' + JSON.stringify(windows));
    }
    fs.writeFileSync(stopFile, 'stop');
    const code = await exited;
    assert.equal(code, BOARD_STOPPED_BY_TEST,
      'the launcher did not stay up with its board until the test stopped it (exit ' + code + '), so the look proved nothing: ' + out);
    assert.ok(!out.includes('Kosmos stopped'), out);
  } finally {
    if (launcher && launcher.exitCode === null) killTree(launcher.pid);
    fs.rmSync(s.base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
});

test('rounds 2-3: the listener lookup says listening (IPv4 or IPv6), not listening, or could not read (a failing or throwing table read)', WINDOWS_ONLY, async (t) => {
  /* The lookup is compiled out of the real KosmosLauncher.cs together with a
     four-line probe, in scratch, and never shipped. Real node processes do the
     listening, on ephemeral loopback ports (never 16180). */
  const csc = path.join(process.env.SystemRoot || 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');
  if (!fs.existsSync(csc)) { t.skip('no .NET Framework compiler on this machine'); return; }
  const s = scratch();
  const children = [];
  try {
    const probeSource = path.join(s.base, 'ListenerProbe.cs');
    /* The second argument swaps the table read through the launcher's internal seam:
       one that returns an error, and one that throws what a missing iphlpapi entry
       point would. */
    fs.writeFileSync(probeSource, [
      'class ListenerProbe {',
      '  static int Main(string[] a) {',
      '    if (a.Length > 1 && a[1] == "reader-fails") KosmosLauncher.readTcpTable = (System.IntPtr t, ref int b, int f) => 87u;',
      '    if (a.Length > 1 && a[1] == "reader-throws") KosmosLauncher.readTcpTable = (System.IntPtr t, ref int b, int f) => { throw new System.EntryPointNotFoundException("forced by the probe"); };',
      '    System.Console.Write(KosmosLauncher.ListenerStateOf(int.Parse(a[0])));',
      '    return 0;',
      '  }',
      '}',
      '',
    ].join('\n'));
    const probe = path.join(s.base, 'probe.exe');
    const built = spawnSync(csc, ['/nologo', '/target:exe', '/main:ListenerProbe', '/out:' + probe, path.join(REPO, 'tools', 'windows', 'KosmosLauncher.cs'), probeSource], { encoding: 'utf8', windowsHide: true });
    assert.equal(built.status, 0, 'the probe did not compile: ' + built.stdout + built.stderr);
    const lookup = (pid, reader) => {
      const r = spawnSync(probe, reader ? [String(pid), reader] : [String(pid)], { encoding: 'utf8', windowsHide: true });
      return String(r.stdout || '').trim() || ('probe exited ' + r.status + ': ' + String(r.stderr || '').trim().split('\n')[0]);
    };

    const startChild = (script) => new Promise((resolve) => {
      const child = spawn(process.execPath, ['-e', script], { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
      children.push(child);
      child.stdout.on('data', (d) => resolve({ child, said: String(d).trim() }));
      child.on('exit', () => resolve({ child, said: 'exited' }));
    });
    const LISTEN = (host) => "const s = require('node:net').createServer(); s.on('error', () => { console.log('cannot'); }); s.listen(0, '" + host + "', () => console.log('up')); setInterval(() => {}, 1000);";

    const v4 = await startChild(LISTEN('127.0.0.1'));
    assert.equal(v4.said, 'up');
    assert.equal(lookup(v4.child.pid), 'Listening', 'an IPv4 listener was not found');

    const idle = await startChild("console.log('idle'); setInterval(() => {}, 1000);");
    assert.equal(idle.said, 'idle');
    assert.equal(lookup(idle.child.pid), 'NotListening', 'a process that listens on nothing was reported listening');

    /* Round 3: a read that fails, or throws, is neither answer. It must never read as
       "not listening" (the launcher would poll forever with no box) and never crash
       the launcher -- even for a process that IS listening. */
    assert.equal(lookup(v4.child.pid, 'reader-fails'), 'CouldNotRead', 'a failed table read was taken for an answer');
    assert.equal(lookup(v4.child.pid, 'reader-throws'), 'CouldNotRead', 'a throwing table read escaped the lookup, which would crash the launcher');

    const v6 = await startChild(LISTEN('::1'));
    if (v6.said !== 'up') { t.diagnostic('no IPv6 loopback here; the IPv6 arm did not run'); return; }
    assert.equal(lookup(v6.child.pid), 'Listening', 'an IPv6-only listener was not found');
  } finally {
    for (const child of children) { try { child.kill(); } catch { /* already gone */ } }
    fs.rmSync(s.base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
});

test('#2983: the serve-here signal check says present for a written file, absent otherwise, and never throws', WINDOWS_ONLY, (t) => {
  /* ServeHereSignalPresent is the launcher's authoritative "serving here" proof on a
     box where the TCP table cannot be read. Compiled out of the real KosmosLauncher.cs
     with a tiny probe, in scratch, never shipped. */
  const csc = path.join(process.env.SystemRoot || 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');
  if (!fs.existsSync(csc)) { t.skip('no .NET Framework compiler on this machine'); return; }
  const s = scratch();
  try {
    const probeSource = path.join(s.base, 'SignalProbe.cs');
    fs.writeFileSync(probeSource, [
      'class SignalProbe {',
      '  static int Main(string[] a) {',
      '    System.Console.Write(KosmosLauncher.ServeHereSignalPresent(a.Length > 0 ? a[0] : null) ? "present" : "absent");',
      '    return 0;',
      '  }',
      '}',
      '',
    ].join('\n'));
    const probe = path.join(s.base, 'signal-probe.exe');
    const built = spawnSync(csc, ['/nologo', '/target:exe', '/main:SignalProbe', '/out:' + probe, path.join(REPO, 'tools', 'windows', 'KosmosLauncher.cs'), probeSource], { encoding: 'utf8', windowsHide: true });
    assert.equal(built.status, 0, 'the probe did not compile: ' + built.stdout + built.stderr);
    const present = (arg) => {
      const r = spawnSync(probe, arg === undefined ? [] : [arg], { encoding: 'utf8', windowsHide: true });
      return String(r.stdout || '').trim() || ('probe exited ' + r.status + ': ' + String(r.stderr || '').trim().split('\n')[0]);
    };

    const written = path.join(s.base, 'serve-here.signal');
    fs.writeFileSync(written, String(process.pid));
    assert.equal(present(written), 'present', 'a written serve-here signal was not seen, so the box would never appear on a locked-down box');

    assert.equal(present(path.join(s.base, 'never-written.signal')), 'absent', 'a missing signal was taken for present, which would box a board that handed off');
    /* An empty path (no signal asked for) and no argument at all are both absent, never a crash. */
    assert.equal(present(''), 'absent', 'an empty signal path was taken for present');
    assert.equal(present(), 'absent', 'a null signal path was taken for present');
  } finally {
    fs.rmSync(s.base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
});

test('a runtime with no app is a partial extract naming app\\server.js, and never starts anything', WINDOWS_ONLY, () => {
  const s = scratch();
  try {
    const folder = path.join(s.elsewhere, 'Kosmos-partial');
    const exe = copyLauncherInto(folder, { placeholderRuntime: true });
    const r = runConsole(exe, s.temp);
    assert.equal(r.code, 1, r.out);
    assert.ok(r.out.includes('Kosmos could not start: the application is missing (app\\server.js).'), r.out);
    assert.ok(!r.out.includes('Starting Kosmos'), 'the launcher went past the app check');
  } finally { fs.rmSync(s.base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); }
});
