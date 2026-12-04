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
// Every presentation in one source: its line and its content closure's text.
function presentations(src) {
  const found = [];
  const re = /\.(sheet|fullScreenCover)\(/g;
  let m;
  while ((m = re.exec(src))) {
    const close = matching(src, m.index + m[0].length - 1, '(', ')');
    let k = close + 1;
    while (src[k] === ' ' || src[k] === '\t') k += 1;
    if (src[k] !== '{') continue;   // not a presentation (an enum case such as .sheet(file, folder:))
    const end = matching(src, k, '{', '}');
    found.push({ line: src.slice(0, m.index).split('\n').length, body: src.slice(k + 1, end) });
  }
  return found;
}

test('#9832: every sheet and full-screen cover in the app carries the app text size', () => {
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.swift'));
  assert.ok(files.length > 20, 'the app sources were read');
  let seen = 0;
  const missing = [];
  for (const f of files) {
    for (const p of presentations(fs.readFileSync(path.join(dir, f), 'utf8'))) {
      seen += 1;
      if (!p.body.includes('.appTextSize()')) missing.push(`${f}:${p.line}`);
    }
  }
  assert.ok(seen >= 20, `found the app's presentations (${seen})`);
  assert.deepEqual(missing, [], 'presentations without .appTextSize()');
});

test('#9832 CONTROL: a presentation without the size is found, and an enum case named sheet is not a presentation', () => {
  const src = [
    'x.sheet(isPresented: $a) { Group { One() }.appTextSize() }',
    'y.fullScreenCover(item: $b) { b in Two(label: "a } brace \\(b.name)") }',
    'waiting.append(.sheet(file, folder: folder))',
  ].join('\n');
  const found = presentations(src);
  assert.equal(found.length, 2, 'two presentations, the enum case skipped');
  assert.equal(found.filter((p) => !p.body.includes('.appTextSize()')).length, 1, 'the bare cover is the one missing it');
});
