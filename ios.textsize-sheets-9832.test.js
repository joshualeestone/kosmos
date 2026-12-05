'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/* kosmos#9832: the app's Text size reaches a sheet or a full-screen cover only if its content carries .appTextSize()
   (measured on the simulator: the Retire sheet's sentence kept its height at 137.5% when only the root carried it). Read
   from the source: every .sheet( and .fullScreenCover( in ios/Kosmos whose content closure follows its arguments wraps
   that content in .appTextSize(). */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const dir = path.join(__dirname, 'ios', 'Kosmos');

// The index just past a string literal starting at i ("..." with \( ) interpolation, or """...""").
function pastString(s, i) {
  if (s.startsWith('"""', i)) return s.indexOf('"""', i + 3) + 3;
  i += 1;
  while (s[i] !== '"') {
    if (s[i] === '\\' && s[i + 1] === '(') { i = matching(s, i + 1, '(', ')') + 1; continue; }
    if (s[i] === '\\') { i += 2; continue; }
    i += 1;
  }
  return i + 1;
}
// The index of the bracket closing the one at i, skipping strings and line comments.
function matching(s, i, open, close) {
  let depth = 0;
  while (i < s.length) {
    const ch = s[i];
    if (ch === '"') { i = pastString(s, i); continue; }
    if (s.startsWith('//', i)) { i = s.indexOf('\n', i); continue; }
    if (ch === open) depth += 1;
    else if (ch === close) { depth -= 1; if (depth === 0) return i; }
    i += 1;
  }
  throw new Error('unmatched ' + open);
}
// Every presentation in one source: its line and its content closure's text, or content: null when its content is not
// a trailing closure (a labelled content: argument, say), which the test counts as missing so it is never skipped.
function presentations(src) {
  const found = [];
  const re = /\.(sheet|fullScreenCover|popover)\(/g;
  let m;
  while ((m = re.exec(src))) {
    const open = m.index + m[0].length - 1;
    const close = matching(src, open, '(', ')');
    const line = src.slice(0, m.index).split('\n').length;
    let k = close + 1;
    while (src[k] === ' ' || src[k] === '\t') k += 1;
    if (src[k] === '{') { found.push({ line, body: src.slice(k + 1, matching(src, k, '{', '}')) }); continue; }
    if (/\bcontent:/.test(src.slice(open, close))) found.push({ line, body: null });
    // otherwise not a presentation (an enum case such as .sheet(file, folder:))
  }
  return found;
}
// Wrapped means the content itself ends in .appTextSize(), comments aside: a mention elsewhere in it does not count.
function wrapped(body) {
  if (body === null) return false;
  const code = body.split('\n').map((l) => l.replace(/(^|\s)\/\/.*$/, '')).join('\n').trim();
  return /\.appTextSize\(\)$/.test(code);
}
function swiftUnder(d) {
  return fs.readdirSync(d, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? swiftUnder(path.join(d, e.name)) : e.name.endsWith('.swift') ? [path.join(d, e.name)] : []);
}

test('#9832: every sheet and full-screen cover in the app carries the app text size', () => {
  const files = swiftUnder(dir);
  assert.ok(files.length > 20, 'the app sources were read');
  let seen = 0;
  const missing = [];
  for (const f of files) {
    for (const p of presentations(fs.readFileSync(f, 'utf8'))) {
      seen += 1;
      if (!wrapped(p.body)) missing.push(`${path.relative(dir, f)}:${p.line}`);
    }
  }
  assert.ok(seen >= 20, `found the app's presentations (${seen})`);
  assert.deepEqual(missing, [], 'presentations without .appTextSize()');
});

test('#9832 CONTROL: each shape a bare presentation can take is found, and an enum case named sheet is not one', () => {
  const src = [
    'x.sheet(isPresented: $a) { Group { One() }.appTextSize() }',
    'y.fullScreenCover(item: $b) { b in Two(label: "a } brace \\(b.name)") }',
    'z.sheet(isPresented: $c) { Group { Three() } // .appTextSize() later\n }',
    'w.sheet(isPresented: $d) { Outer().sheet(isPresented: $e) { Group { Inner() }.appTextSize() } }',
    'v.sheet(isPresented: $f, content: { Five() })',
    'u.popover(isPresented: $g) { Six() }',
    'waiting.append(.sheet(file, folder: folder))',
  ].join('\n');
  const found = presentations(src);
  assert.equal(found.length, 7, 'seven presentations (an outer and an inner on one line), the enum case skipped');
  assert.deepEqual(found.filter((p) => !wrapped(p.body)).map((p) => p.line), [2, 3, 5, 6, 7],   // the comment case spans lines 3 and 4
    'the bare cover, a mention in a comment, an outer whose inner is wrapped, a content: argument, a popover');
});
