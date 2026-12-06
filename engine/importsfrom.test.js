'use strict';
/* kosmos#10240: whether the files Claude Code's external imports question lists are the ones the home folder's own
 * instructions import, asked for an agent on another Claude account. Read-only; every arm uses a home folder of the
 * test's own.
 *
 *   node --test engine/importsfrom.test.js
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits
const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-importsfrom-10240-'));

const test = require('node:test');
const assert = require('node:assert/strict');
const importsfrom = require('./importsfrom');
// One call's time budget is 150 ms in the product. A loaded test machine can pause longer than that, so the tests
// run with a minute, and the tests about the budget set their own.
importsfrom.importsFromForTests.setBudget(60 * 1000);

test.after(() => { try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* best effort */ } });

/* A home folder whose .claude/CLAUDE.md is `text`, with the named extra files beside it or elsewhere. */
function homeWith(text, files) {
  const home = fs.mkdtempSync(path.join(SANDBOX, 'home-'));
  fs.mkdirSync(path.join(home, '.claude'), { recursive: true });
  if (text !== null) fs.writeFileSync(path.join(home, '.claude', 'CLAUDE.md'), text);
  for (const [rel, body] of Object.entries(files || {})) {
    const p = path.join(home, rel);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, body);
  }
  return home;
}

/* As Claude Code 2.1.337 drew it on 2026-12-06 (a real capture, the paths replaced). */
const dialog = (paths) => [
  '────────────────────────────────',
  '  Allow external CLAUDE.md file imports?',
  '',
  "  This project's CLAUDE.md or .claude/rules imports files outside the current working directory. Never allow this for third-party repositories.",
  '',
  '  External imports:',
  ...paths.map((p) => '    ' + p),
  '',
  '  Important: Only use Claude Code with files you trust. Accessing untrusted files may pose security risks https://code.claude.com/docs/en/security',
  '',
  '  ❯ No, disable external imports',
  '    Yes, allow external imports',
  '',
  '  Enter to confirm · Esc to disable',
].join('\n');

test('the listed files are read from under the heading, and only from there', () => {
  assert.deepEqual(importsfrom.listedImports(dialog(['/a/b.md', '/c/d.md'])), ['/a/b.md', '/c/d.md']);
  // The security line and the answer rows are not paths.
  assert.deepEqual(importsfrom.listedImports(dialog(['/a/b.md'])), ['/a/b.md']);
  // No heading on the screen (it scrolled out of the capture): nothing is listed.
  assert.deepEqual(importsfrom.listedImports(dialog(['/a/b.md']).split('\n').filter((l) => !/External imports:/.test(l)).join('\n')), []);
  // An answered copy above the live dialog: the LAST heading is the live one.
  assert.deepEqual(importsfrom.listedImports(dialog(['/old/one.md']) + '\n' + dialog(['/live/two.md'])), ['/live/two.md']);
  // A Windows path is a path.
  assert.deepEqual(importsfrom.listedImports(dialog(['C:\\Users\\x\\.claude\\NOTES.md'])), ['C:\\Users\\x\\.claude\\NOTES.md']);
  // Review round 1: a list is taken only when it is whole. A row this does not model ends it with nothing.
  for (const odd of ['~/other/OWN.md', '../x/OWN.md', '… and 3 more']) {
    assert.deepEqual(importsfrom.listedImports(dialog(['/a/b.md', odd])), [], odd);
  }
  const Q = '  Allow external CLAUDE.md file imports?\n';
  const IMPORTANT = '\n\n  Important: Only use Claude Code with files you trust.';
  const NO_YES = '\n\n  ❯ No, disable external imports\n    Yes, allow external imports';
  const ANSWERS = IMPORTANT + NO_YES;
  assert.deepEqual(importsfrom.listedImports(Q + '  External imports:\n    /a/b.md' + ANSWERS), ['/a/b.md'], 'CONTROL: this small screen is a whole dialog');
  assert.deepEqual(importsfrom.listedImports(Q + '  External imports:\n    /a/b.md'), [], 'the screen ends inside the list');
  assert.deepEqual(importsfrom.listedImports(Q + '  External imports:\n    /a/b.md\n\n  some other screen'), [], 'no answer rows follow');
  // Review round 2: the heading must be the live dialog's own.
  assert.deepEqual(importsfrom.listedImports('  External imports:\n    /a/b.md' + ANSWERS), [], 'no question row above the heading');
  assert.deepEqual(importsfrom.listedImports(Q + '    /old/list.md\n\n  External imports:\n    /a/b.md' + ANSWERS), [], 'a path between the question row and the heading');
  // An older heading left without its answer rows, and under it a live dialog that drew with no heading of its own.
  assert.deepEqual(importsfrom.listedImports(Q + '  External imports:\n    /home/import.md\n\n    /Volumes/x/OWN.md' + ANSWERS), [], 'another path between the list and the answers');
  assert.deepEqual(importsfrom.listedImports(Q + '  External imports:\n    /home/import.md\n\n' + Q + ANSWERS), [], 'a second question row between the list and the answers');
  // Review round 3: after the list, only the dialog's own rows, in its own order.
  const L = Q + '  External imports:\n    /a/b.md';
  for (const after of ['… and 3 more', '~/own/OWN.md', '..\\own\\OWN.md', 'some other screen']) {
    assert.deepEqual(importsfrom.listedImports(L + '\n\n    ' + after + ANSWERS), [], 'after the blank row: ' + after);
  }
  assert.deepEqual(importsfrom.listedImports(L + NO_YES), [], 'the Important paragraph is missing');
  assert.deepEqual(importsfrom.listedImports(L + '\n\n    … and 3 more' + NO_YES), [], 'another row where the Important paragraph belongs');
  assert.deepEqual(importsfrom.listedImports(L + IMPORTANT + '\n\n  some other text' + NO_YES), [], 'other text between the paragraph and the answers');
  assert.deepEqual(importsfrom.listedImports(L + IMPORTANT + '\n  /wrapped/onto/a/path.md' + NO_YES), [], 'a path inside the paragraph');
  assert.deepEqual(importsfrom.listedImports(L + IMPORTANT + '\n\n  ❯ No, disable external imports\n\n    Yes, allow external imports'), [], 'the Yes row is not straight after the No row');
  assert.deepEqual(importsfrom.listedImports(L + IMPORTANT + '\n  and a second row of the paragraph' + NO_YES), ['/a/b.md'], 'CONTROL: a paragraph that wraps onto a second row is still the dialog');
  // Colour codes and a drawn box around the rows are taken off before a row is read.
  const coloured = dialog(['/a/b.md']).split('\n').map((l) => '\x1b[38;5;246m' + l + '\x1b[0m').join('\n');
  assert.deepEqual(importsfrom.listedImports(coloured), ['/a/b.md'], 'colour codes');
  const boxed = dialog(['/a/b.md']).split('\n').map((l) => '│' + l + '  │').join('\n');
  assert.deepEqual(importsfrom.listedImports(boxed), ['/a/b.md'], 'a box around the dialog');
  // An answered copy above, and a live dialog that drew without its own heading: the old heading is not the live one.
  const headless = dialog(['/x.md']).split('\n').filter((l) => !/External imports:|\/x\.md/.test(l)).join('\n');
  assert.deepEqual(importsfrom.listedImports(dialog(['/old/one.md']) + '\n' + headless), []);
  assert.deepEqual(importsfrom.listedImports(dialog(Array.from({ length: 65 }, (_, i) => `/f/${i}.md`))), [], 'more rows than the cap');
  assert.equal(importsfrom.listedImports(dialog(Array.from({ length: 64 }, (_, i) => `/f/${i}.md`))).length, 64, 'CONTROL: the cap itself is taken');
  assert.deepEqual(importsfrom.listedImports(''), []);
  assert.deepEqual(importsfrom.listedImports(null), []);
});

test('an import is an @ that starts a word and names a path; code is skipped', () => {
  const text = [
    '# Notes',
    '@DOMAIN.md',
    'See @~/shared/rules.md and (@./near.md), also @/abs/else.md.',
    'Mail me at someone@example.com, and `@inline.md` is code.',
    '```',
    '@fenced.md',
    '```',
    '<!-- @commented.md',
    '@also-commented.md -->',
    'A lone @ is nothing, and @someone is read as a name.',
    '    @indented-code.md',
    '\t@tabbed-code.md',
    '````',
    '```',
    '@inside-a-long-fence.md',
    '```',
    '@still-inside.md',
    '````',
    '~~~',
    '```',
    '@inside-a-tilde-fence.md',
    '~~~',
    '   @three-spaces.md',
    '> ```',
    '> @fence-in-a-quote.md',
    '> ```',
    'Trailing marks come off: @marks.md... and @more.md!?',
    '<!-- a comment that never closes',
    '@after-an-unclosed-comment.md',
  ].join('\n');
  // `@someone` IS read: a bare word after @ may be a file beside the instructions. Reading one too many only adds a
  // path to the set, and a path counts only when the question itself lists it.
  // Review round 2: indented code and a fence longer than three marks are code too; three spaces are not code.
  // Review round 3: a fence inside a quote is a fence, and a comment that never closes takes the rest of the file.
  assert.deepEqual(importsfrom.importTokens(text), ['DOMAIN.md', '~/shared/rules.md', './near.md', '/abs/else.md', 'someone', 'three-spaces.md', 'marks.md', 'more.md']);
  assert.deepEqual(importsfrom.importTokens(text, 2), ['DOMAIN.md', '~/shared/rules.md'], 'at most as many as asked for');
  assert.deepEqual(importsfrom.importTokens(text, 0), [], 'none when none are asked for');
  assert.deepEqual(importsfrom.importTokens(text, -5), [], 'a spent budget is not a full one (review round 3)');
});

test('no text under the size limit takes long to read (review round 3: two more passes were quadratic)', () => {
  const size = 255 * 1024;
  const hostile = {
    'one @ word with a long run of dots inside it': '@a' + '.'.repeat(size) + 'x',
    'comment openers that never close': '<!--'.repeat(size / 4),
    'one opener per row': '<!-- note\n'.repeat(size / 10),
    'backticks': '`'.repeat(size),
    'quote marks': '> '.repeat(size / 2),
    '@ words in brackets': '(@a) '.repeat(size / 5),
  };
  for (const [what, body] of Object.entries(hostile)) {
    const t0 = process.hrtime.bigint();
    importsfrom.importTokens(body, 20000);
    const ms = Number(process.hrtime.bigint() - t0) / 1e6;
    // Each was 0.5 to 34 seconds before its fix and is a few milliseconds after; the bound is loose for a loaded machine.
    assert.ok(ms < 400, `${what}: ${ms.toFixed(0)} ms`);
  }
  assert.deepEqual(importsfrom.importTokens('@a' + '.'.repeat(50) + 'x and @b...'), ['a' + '.'.repeat(50) + 'x', 'b'], 'CONTROL: only the marks at the END of a word come off');
});

test('reading the @ words of a large file is fast (review round 2: it was 18 seconds)', () => {
  const words = Array.from({ length: 15000 }, (_, i) => `@nothing-${i}.md`).join('\n');
  assert.ok(Buffer.byteLength(words) < 256 * 1024, 'CONTROL: under the size a file is read at');
  // A count, not a clock: the text is searched once, so asking for every word returns every word, and the default
  // stops at the cap. The time is printed for the proof and bounded loosely enough for a loaded machine.
  const t0 = process.hrtime.bigint();
  assert.equal(importsfrom.importTokens(words, 20000).length, 15000);
  assert.equal(importsfrom.importTokens(words).length, 256);
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  assert.ok(ms < 3000, `took ${ms.toFixed(0)} ms`);
});

test('a screen full of long rows is read fast, and a row too long to be one is no row (review round 4)', () => {
  const hostile = [
    Array.from({ length: 300 }, () => 'x' + ' '.repeat(3000) + 'x').join('\n'),
    Array.from({ length: 300 }, () => 'x' + '│'.repeat(3000) + 'x').join('\n'),
    Array.from({ length: 300 }, () => '\x1b[' + '1'.repeat(1500) + ' '.repeat(1500) + '\x01').join('\n'),
    'x' + ' '.repeat(100000) + 'x',
  ];
  for (const screen of hostile) {
    const t0 = process.hrtime.bigint();
    assert.deepEqual(importsfrom.listedImports(screen + '\n' + dialog(['/h/.claude/A.md'])), ['/h/.claude/A.md']);
    const ms = Number(process.hrtime.bigint() - t0) / 1e6;
    assert.ok(ms < 400, `took ${ms.toFixed(0)} ms`);
  }
  // A list row padded past any real row's length is not taken as a blank row or as a path.
  const padded = dialog(['/h/.claude/A.md', '/h/.claude/B.md']).replace('/h/.claude/B.md', ' '.repeat(5000) + '/h/.claude/B.md');
  assert.deepEqual(importsfrom.listedImports(padded), []);
});

test('the files of one walk are capped together at about a megabyte (review round 4: 16 MB in one read)', () => {
  const files = {};
  const body = ('plain words\n').repeat(Math.floor(200 * 1024 / 12));
  for (let i = 0; i < 20; i += 1) files[`.claude/BIG${i}.md`] = body;
  const home = homeWith(Array.from({ length: 20 }, (_, i) => `@BIG${i}.md`).join('\n') + '\n', files);
  const before = importsfrom.importsFromForTests.counts.reads;
  const t = importsfrom.importsFromForTests.homeImportTargets(home);
  const reads = importsfrom.importsFromForTests.counts.reads - before;
  assert.ok(reads >= 5 && reads <= 8, `opened ${reads} files`);   // the home file, then 200 KB files until a megabyte is passed
  assert.ok(t.size >= 20, 'every import the home file names is still listed, opened or not');
});

test('paths hundreds of folders deep cannot hold a call: the time budget ends it (review rounds 5 and 6: 1.8 seconds, then 10)', { skip: process.platform === 'win32' ? 'paths this long need a prefix on Windows' : false }, (t) => {
  t.after(() => importsfrom.importsFromForTests.setBudget(60 * 1000));
  importsfrom.importsFromForTests.setBudget(150);   // the product's own budget
  const home = homeWith('', {});
  let deep = path.join(home, 'd');
  while (deep.length < 900) deep = path.join(deep, 'a');
  fs.mkdirSync(deep, { recursive: true });
  const words = [];
  for (let i = 0; i < 250; i += 1) { fs.writeFileSync(path.join(deep, `F${i}.md`), 'x\n'); words.push('@' + path.join(deep, `F${i}.md`)); }
  fs.writeFileSync(path.join(home, '.claude', 'CLAUDE.md'), words.join('\n') + '\n');
  const second = path.join(home, '.claude-second');
  fs.mkdirSync(second);
  const listed = Array.from({ length: 60 }, (_, i) => path.join(deep, `F${i}.md`));
  const t0 = process.hrtime.bigint();
  const answer = importsfrom.fromHomeInstructions(dialog(listed), { home, configDir: second });
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  // The budget plus one operation, with room for a loaded machine. Without the budget this call took 738 ms here.
  assert.ok(ms < 400, `took ${ms.toFixed(0)} ms`);
  assert.equal(typeof answer, 'boolean');
  // And the next poll costs nothing: the agent was refused, or the reading was kept.
  const t1 = process.hrtime.bigint();
  importsfrom.fromHomeInstructions(dialog(listed), { home, configDir: second });
  assert.ok(Number(process.hrtime.bigint() - t1) / 1e6 < 100, 'the next poll is cheap');
});

test('one call has a time budget: once it is spent the answer is no, and the disk is left alone for ten seconds (review round 6)', (t) => {
  t.after(() => importsfrom.importsFromForTests.setBudget(60 * 1000));
  const home = homeWith('@DOMAIN.md\n', { '.claude/DOMAIN.md': 'd\n' });
  const second = path.join(home, '.claude-second');
  fs.mkdirSync(second);
  const screen = dialog([path.join(home, '.claude', 'DOMAIN.md')]);
  const ask = () => importsfrom.fromHomeInstructions(screen, { home, configDir: second });
  assert.equal(ask(), true, 'CONTROL: with time to spare it is yes');
  importsfrom.importsFromForTests.setBudget(-1);   // already spent when the first disk operation asks
  const walks = importsfrom.importsFromForTests.counts.walks;
  const reads = importsfrom.importsFromForTests.counts.reads;
  const realpath = fs.realpathSync.native;
  let lookups = 0;
  fs.realpathSync.native = (...a) => { lookups += 1; return realpath(...a); };
  t.after(() => { fs.realpathSync.native = realpath; });
  assert.equal(ask(), false, 'out of time is no');
  assert.equal(importsfrom.importsFromForTests.counts.walks, walks, 'and nothing was walked');
  assert.equal(lookups, 0, 'and no path was resolved: the very first disk operation asks the budget');
  // This agent was refused: no for ten seconds, with no disk work at all.
  const keep = importsfrom.importsFromForTests;
  assert.equal(ask(), false, 'still no on the next poll');
  assert.equal(lookups, 0, 'and that poll resolved no path');
  assert.equal(importsfrom.importsFromForTests.counts.reads, reads, 'and read no file');
  keep.setBudget(60 * 1000);
  assert.equal(ask(), true, 'CONTROL: once the refusal is forgotten and there is time, yes again');
});

test('a path that cannot be resolved is a no, never "no such link"; twelve refused agents are all held (review round 7)', { skip: process.platform === 'win32' ? 'a symbolic link needs a privilege on Windows' : false }, (t) => {
  t.after(() => importsfrom.importsFromForTests.setBudget(60 * 1000));
  const home = homeWith('@DOMAIN.md\n', { '.claude/DOMAIN.md': 'd\n' });
  const screen = dialog([path.join(home, '.claude', 'DOMAIN.md')]);
  // An account folder that is a loop of links: resolving it fails, but not because nothing is there.
  fs.symlinkSync(path.join(home, 'loop-b'), path.join(home, 'loop-a'));
  fs.symlinkSync(path.join(home, 'loop-a'), path.join(home, 'loop-b'));
  assert.equal(importsfrom.fromHomeInstructions(screen, { home, configDir: path.join(home, 'loop-a') }), false, 'a loop of links');
  assert.equal(importsfrom.fromHomeInstructions(screen, { home, configDir: path.join(home, 'not-there-at-all') }), true, 'CONTROL: an account folder that is simply not there yet is another account');
  // Twelve agents refused in one round are all still held in the next (the hold was eight wide).
  const accounts = Array.from({ length: 12 }, (_, i) => { const a = path.join(home, `.claude-n${i}`); fs.mkdirSync(a); return a; });
  importsfrom.importsFromForTests.setBudget(-1);
  for (const a of accounts) assert.equal(importsfrom.fromHomeInstructions(screen, { home, configDir: a }), false);
  const realpath = fs.realpathSync.native;
  let lookups = 0;
  fs.realpathSync.native = (...a) => { lookups += 1; return realpath(...a); };
  t.after(() => { fs.realpathSync.native = realpath; });
  // The budget is generous again WITHOUT forgetting the refusals: a held agent must not reach the disk at all.
  importsfrom.importsFromForTests.setBudget(60 * 1000, true);
  for (const a of accounts) assert.equal(importsfrom.fromHomeInstructions(screen, { home, configDir: a }), false);
  assert.equal(lookups, 0, 'no agent of the twelve touched the disk in the second round');
  // Round 8: a home whose walk is refused is refused for every agent of it, not agent by agent.
  importsfrom.importsFromForTests.setBudget(60 * 1000);
  const stuck = homeWith('@LOOP.md\n', {});
  fs.symlinkSync(path.join(stuck, '.claude', 'LOOP2.md'), path.join(stuck, '.claude', 'LOOP.md'));
  fs.symlinkSync(path.join(stuck, '.claude', 'LOOP.md'), path.join(stuck, '.claude', 'LOOP2.md'));
  const stuckScreen = dialog([path.join(stuck, '.claude', 'LOOP.md')]);
  const one = path.join(stuck, '.claude-one'); const two = path.join(stuck, '.claude-two');
  fs.mkdirSync(one); fs.mkdirSync(two);
  assert.equal(importsfrom.fromHomeInstructions(stuckScreen, { home: stuck, configDir: one }), false, 'an import that is a loop of links refuses the walk');
  lookups = 0;
  assert.equal(importsfrom.fromHomeInstructions(stuckScreen, { home: stuck, configDir: two }), false, 'and another agent of that home');
  assert.equal(lookups, 0, 'is refused without touching the disk');
  // The exported reader never throws, even on a home file with an `@` word too long to be a path.
  const odd = homeWith('@' + 'x'.repeat(1100) + '.md\n', {});
  assert.doesNotThrow(() => importsfrom.importsFromForTests.homeImportTargets(odd));
});

test('the home instructions imports are followed, relative to the file that names them', () => {
  const home = homeWith('@DOMAIN.md\n@~/notes/far.md\n', {
    '.claude/DOMAIN.md': 'words\n@deeper/NESTED.md\n',
    '.claude/deeper/NESTED.md': 'the end\n',
    'notes/far.md': 'far\n',
  });
  const t = importsfrom.importsFromForTests.homeImportTargets(home);
  for (const rel of ['.claude/DOMAIN.md', '.claude/deeper/NESTED.md', 'notes/far.md']) {
    assert.ok(t.has(path.join(home, rel)), rel);
  }
  // CONTROL: a file nothing imports is not there, so the set is not "everything under the home folder".
  fs.writeFileSync(path.join(home, '.claude', 'UNNAMED.md'), 'x');
  assert.equal(importsfrom.importsFromForTests.homeImportTargets(home).has(path.join(home, '.claude', 'UNNAMED.md')), false);
  // No instructions file, or one with no import: nothing.
  assert.equal(importsfrom.importsFromForTests.homeImportTargets(homeWith(null)).size, 0);
  assert.equal(importsfrom.importsFromForTests.homeImportTargets(homeWith('plain words\n')).size, 0);
});

test('an import loop ends, and each file in it is opened once', () => {
  const home = homeWith('@A.md\n', { '.claude/A.md': '@B.md\n', '.claude/B.md': '@A.md\n@CLAUDE.md\n' });
  const before = importsfrom.importsFromForTests.counts.reads;
  const t = importsfrom.importsFromForTests.homeImportTargets(home);
  assert.ok(t.has(path.join(home, '.claude', 'A.md')) && t.has(path.join(home, '.claude', 'B.md')));
  assert.equal(importsfrom.importsFromForTests.counts.reads - before, 3, 'CLAUDE.md, A.md and B.md, once each');
});

test('imports of imports are followed five files deep and no further', () => {
  const files = {};
  for (let i = 1; i <= 7; i += 1) files[`.claude/L${i}.md`] = `@L${i + 1}.md\n`;
  const home = homeWith('@L1.md\n', files);
  const t = importsfrom.importsFromForTests.homeImportTargets(home);
  // CLAUDE.md is the first file read; L4.md is the fifth, and names L5.md.
  assert.ok(t.has(path.join(home, '.claude', 'L5.md')), 'named by the fifth file read');
  assert.equal(t.has(path.join(home, '.claude', 'L6.md')), false, 'the sixth file is not opened');
});

test('a file over the size limit is not read, and no more than 64 files are opened', () => {
  const big = '@FROM-BIG.md\n' + 'x'.repeat(256 * 1024);
  const home = homeWith('@BIG.md\n@SMALL.md\n', { '.claude/BIG.md': big, '.claude/SMALL.md': '@FROM-SMALL.md\n' });
  const t = importsfrom.importsFromForTests.homeImportTargets(home);
  assert.equal(t.has(path.join(home, '.claude', 'FROM-BIG.md')), false);
  assert.ok(t.has(path.join(home, '.claude', 'FROM-SMALL.md')), 'CONTROL: a small file beside it is read');

  const many = {};
  for (let i = 0; i < 70; i += 1) many[`.claude/F${i}.md`] = `@CHILD${i}.md\n`;
  const home2 = homeWith(Array.from({ length: 70 }, (_, i) => `@F${i}.md`).join('\n') + '\n', many);
  const before = importsfrom.importsFromForTests.counts.reads;
  const t2 = importsfrom.importsFromForTests.homeImportTargets(home2);
  assert.equal(importsfrom.importsFromForTests.counts.reads - before, 64, 'the home file and 63 more');
  assert.ok(t2.has(path.join(home2, '.claude', 'CHILD0.md')), 'CONTROL: an early file was opened');
  assert.equal(t2.has(path.join(home2, '.claude', 'CHILD69.md')), false, 'a late one was not');
});

test('the cap on @ words is on all the files together (review round 3: it was per file)', () => {
  const files = {};
  for (let i = 0; i < 63; i += 1) files[`.claude/W${i}.md`] = Array.from({ length: 5000 }, (_, k) => `@nothing-${i}-${k}.md`).join('\n') + '\n';
  const home = homeWith(Array.from({ length: 63 }, (_, i) => `@W${i}.md`).join('\n') + '\n', files);
  const t = importsfrom.importsFromForTests.homeImportTargets(home);
  // Each word adds at most two paths (as written and by real path).
  // 256 words, of which only the one that names a real file can also add its real path (review round 4: the bound
  // was 512, and the cap could be deleted under it).
  assert.ok(t.size <= 256 + 2, `took ${t.size}`);
  assert.ok(t.size >= 256, 'CONTROL: it did read up to the cap');
});

test('a link under the home folder that leads elsewhere is not followed', { skip: process.platform === 'win32' ? 'a symbolic link needs a privilege on Windows' : false }, () => {
  const disk = fs.mkdtempSync(path.join(SANDBOX, 'other-disk-'));
  fs.writeFileSync(path.join(disk, 'NOTES.md'), '@FROM-OUT.md\n');
  const home = homeWith('@~/mnt/NOTES.md\n@NEAR.md\n', { '.claude/NEAR.md': '@FROM-NEAR.md\n' });
  fs.symlinkSync(disk, path.join(home, 'mnt'));
  const before = importsfrom.importsFromForTests.counts.reads;
  const t = importsfrom.importsFromForTests.homeImportTargets(home);
  assert.equal(importsfrom.importsFromForTests.counts.reads - before, 2, 'the home file and NEAR.md; not the file on the other disk');
  assert.equal(t.has(path.join(home, 'mnt', 'FROM-OUT.md')), false, 'what the far file imports is not read');
  assert.ok(t.has(path.join(home, '.claude', 'FROM-NEAR.md')), 'CONTROL: a file really under the home folder is opened');
});

test('a file outside the home folder is named but never opened', () => {
  const outside = fs.mkdtempSync(path.join(SANDBOX, 'outside-'));
  fs.writeFileSync(path.join(outside, 'FAR.md'), '@FROM-FAR.md\n');
  const home = homeWith(`@${path.join(outside, 'FAR.md')}\n@NEAR.md\n`, { '.claude/NEAR.md': '@FROM-NEAR.md\n' });
  const t = importsfrom.importsFromForTests.homeImportTargets(home);
  assert.ok(t.has(path.join(outside, 'FAR.md')), 'it is one of the files the home instructions name');
  assert.equal(t.has(path.join(outside, 'FROM-FAR.md')), false, 'what it imports is not read');
  assert.ok(t.has(path.join(home, '.claude', 'FROM-NEAR.md')), 'CONTROL: a file under the home folder is opened');
});

test('yes only when every listed file is a home import and the agent is on another account', () => {
  const home = homeWith('@DOMAIN.md\n@BULLETINS.md\n', { '.claude/DOMAIN.md': 'd\n', '.claude/BULLETINS.md': 'b\n' });
  const second = path.join(home, '.claude-second');
  fs.mkdirSync(second);
  const d = path.join(home, '.claude', 'DOMAIN.md');
  const b = path.join(home, '.claude', 'BULLETINS.md');
  const ask = (paths, configDir) => importsfrom.fromHomeInstructions(dialog(paths), { home, configDir });

  assert.equal(ask([d, b], second), true, 'both listed files are the home imports, on a second account');
  assert.equal(ask([d], second), true, 'a subset of them is still theirs');

  // The refusals. Each differs from the yes above in one thing.
  assert.equal(ask([d, '/somewhere/else/OWN.md'], second), false, 'one listed file is not a home import');
  assert.equal(ask([d, b], null), false, 'the default account');
  assert.equal(ask([d, b], undefined), false, 'no account known');
  assert.equal(ask([d, b], path.join(home, '.claude')), false, 'the account the home instructions belong to');
  assert.equal(ask([d, b], path.join(home, '.claude', '..', '.claude') + path.sep), false, 'the same folder, spelled another way');
  if (process.platform === 'darwin' || process.platform === 'win32') {
    assert.equal(ask([d, b], path.join(home, '.CLAUDE')), false, 'the same folder in another letter case (review round 1)');
  }
  assert.equal(ask([d, '~/other/OWN.md'], second), false, 'a row after a home import that is not a whole path (review round 1)');
  assert.equal(ask([], second), false, 'nothing listed');
  if (process.platform !== 'win32') {
    // An account folder that is a link to the home .claude is that account (review round 3: nothing pinned it).
    fs.symlinkSync(path.join(home, '.claude'), path.join(home, '.claude-link'));
    assert.equal(ask([d, b], path.join(home, '.claude-link')), false, 'a link to the home .claude');
    // Review round 3: an account whose own CLAUDE.md IS the home one. Claude Code does not ask because of the home
    // file there, so the question has another cause.
    const linked = path.join(home, '.claude-linked');
    fs.mkdirSync(linked);
    fs.symlinkSync(path.join(home, '.claude', 'CLAUDE.md'), path.join(linked, 'CLAUDE.md'));
    assert.equal(ask([d, b], linked), false, 'an account whose CLAUDE.md is a link to the home one');
    const own = path.join(home, '.claude-own');
    fs.mkdirSync(own);
    fs.writeFileSync(path.join(own, 'CLAUDE.md'), 'its own words\n');
    assert.equal(ask([d, b], own), true, 'CONTROL: an account with a CLAUDE.md of its own is still another account');
    // Review round 4: the same account by another road, its own CLAUDE.md bringing the home one in.
    const brings = path.join(home, '.claude-brings');
    fs.mkdirSync(brings);
    fs.writeFileSync(path.join(brings, 'CLAUDE.md'), 'its own words\n@~/.claude/CLAUDE.md\n');
    assert.equal(ask([d, b], brings), false, 'an account whose CLAUDE.md imports the home one');
    const bringsOther = path.join(home, '.claude-brings-other');
    fs.mkdirSync(bringsOther);
    fs.writeFileSync(path.join(bringsOther, 'CLAUDE.md'), '@~/elsewhere/MID.md\n');
    assert.equal(ask([d, b], bringsOther), false, 'an account whose CLAUDE.md imports anything at all (round 5: it may reach the home one through that file)');
    // The reading is kept until the file changes: taking the import out is seen at once.
    fs.writeFileSync(path.join(bringsOther, 'CLAUDE.md'), 'no imports here, and a longer file\n');
    assert.equal(ask([d, b], bringsOther), true, 'CONTROL: the same account once its CLAUDE.md imports nothing');
    // Round 5: an account whose CLAUDE.md really lives outside the home folder is not opened, and not vouched for.
    const away = fs.mkdtempSync(path.join(SANDBOX, 'away-'));
    fs.writeFileSync(path.join(away, 'CLAUDE.md'), 'no imports\n');
    const linkedAway = path.join(home, '.claude-away');
    fs.mkdirSync(linkedAway);
    fs.symlinkSync(path.join(away, 'CLAUDE.md'), path.join(linkedAway, 'CLAUDE.md'));
    assert.equal(ask([d, b], linkedAway), false, 'an account whose CLAUDE.md is a link to a file outside the home folder');
    // Round 8: an import on an indented list row of the account's file is still an import.
    const listRow = path.join(home, '.claude-listrow');
    fs.mkdirSync(listRow);
    fs.writeFileSync(path.join(listRow, 'CLAUDE.md'), '- shared rules:\n\n    @~/.claude/CLAUDE.md\n- more\n');
    assert.equal(ask([d, b], listRow), false, 'an account whose CLAUDE.md imports on an indented row');
    // Round 5: an account folder inside the home .claude was never measured.
    const inside = path.join(home, '.claude', 'accounts', 'second');
    fs.mkdirSync(inside, { recursive: true });
    assert.equal(ask([d, b], inside), false, 'an account folder inside the home .claude');
    assert.equal(importsfrom.fromHomeInstructions(dialog([d, b]), { home, configDir: second, agentDir: path.join(home, '.claude', 'accounts') }), false, 'an agent folder inside the home .claude');
    fs.mkdirSync(path.join(home, 'agents', 'one'), { recursive: true });
    assert.equal(importsfrom.fromHomeInstructions(dialog([d, b]), { home, configDir: second, agentDir: path.join(home, 'agents', 'one') }), true, 'CONTROL: an agent folder elsewhere under the home folder');
  }
  // Review round 2: an account folder that is not a whole path cannot be told from the home one.
  assert.equal(ask([d, b], '~/.claude'), false, 'an unexpanded ~');
  assert.equal(ask([d, b], '.claude-second'), false, 'a relative folder');
  // Review round 2: the agent's own folder, when the caller gives it, must be under the home folder.
  const withDir = (agentDir) => importsfrom.fromHomeInstructions(dialog([d, b]), { home, configDir: second, agentDir });
  fs.mkdirSync(path.join(home, 'workers', 'sam'), { recursive: true });
  assert.equal(withDir(path.join(home, 'workers', 'sam')), true, 'an agent folder under the home folder');
  assert.equal(withDir(fs.mkdtempSync(path.join(SANDBOX, 'elsewhere-'))), false, 'an agent folder outside it');
  assert.equal(withDir(home), false, 'the home folder itself is not under it');
  assert.equal(withDir('workers/sam'), false, 'not a whole path');
  assert.equal(withDir(null), false, 'given, and not a path');
  if (process.platform !== 'win32') {
    // A link under the home folder to a folder elsewhere is elsewhere, and the other way round is under it.
    const out = fs.mkdtempSync(path.join(SANDBOX, 'linked-out-'));
    fs.symlinkSync(out, path.join(home, 'workers', 'linked'));
    assert.equal(withDir(path.join(home, 'workers', 'linked')), false, 'a link that leaves the home folder');
    fs.symlinkSync(path.join(home, 'workers', 'sam'), path.join(out, 'back'));
    assert.equal(withDir(path.join(out, 'back')), true, 'a link from elsewhere that lands under it');
  }
  assert.equal(importsfrom.fromHomeInstructions('❯ No, disable external imports\n  Yes, allow external imports', { home, configDir: second }), false, 'the heading is off the screen');
  assert.equal(importsfrom.fromHomeInstructions(dialog([d]), { home: homeWith('no imports here\n'), configDir: second }), false, 'home instructions that import nothing');
});

test('a listed file that reaches a home import through a link counts, by its real path', { skip: process.platform === 'win32' ? 'a symbolic link needs a privilege on Windows' : false }, () => {
  const home = homeWith('@DOMAIN.md\n', { '.claude/DOMAIN.md': 'd\n' });
  const second = path.join(home, '.claude-second');
  fs.mkdirSync(second);
  const link = path.join(home, 'linked');
  fs.symlinkSync(path.join(home, '.claude'), link);
  assert.equal(importsfrom.fromHomeInstructions(dialog([path.join(link, 'DOMAIN.md')]), { home, configDir: second }), true);
  // A listed path OUTSIDE the home folder is never resolved, even when it would lead to a home import.
  const far = path.join(fs.mkdtempSync(path.join(SANDBOX, 'farlink-')), 'linked');
  fs.symlinkSync(path.join(home, '.claude'), far);
  assert.equal(fs.realpathSync(path.join(far, 'DOMAIN.md')), fs.realpathSync(path.join(home, '.claude', 'DOMAIN.md')), 'CONTROL: it does lead there');
  assert.equal(importsfrom.fromHomeInstructions(dialog([path.join(far, 'DOMAIN.md')]), { home, configDir: second }), false);
});

test('a home file full of @ words that name nothing is cut off, and the reading is kept between polls', () => {
  const words = Array.from({ length: 5000 }, (_, i) => `@nothing-${i}.md`).join('\n');
  const home = homeWith(words + '\n');
  const c = importsfrom.importsFromForTests.counts;
  const w0 = c.walks;
  const first = importsfrom.importsFromForTests.homeImportTargets(home);
  assert.ok(first.size <= 256, `took ${first.size}`);
  assert.ok(first.size >= 200, 'CONTROL: it did read up to the cap');
  assert.equal(c.walks - w0, 1);
  const second = importsfrom.importsFromForTests.homeImportTargets(home);
  assert.equal(c.walks - w0, 1, 'not read again while the file is unchanged');
  assert.deepEqual([...second], [...first]);
  // Review round 2: what is handed out is a copy, so a caller cannot change the kept reading.
  second.add('/poisoned');
  assert.equal(importsfrom.importsFromForTests.homeImportTargets(home).has('/poisoned'), false);
  // A changed file is read again at once.
  fs.writeFileSync(path.join(home, '.claude', 'CLAUDE.md'), '@ONE.md\n');
  const again = importsfrom.importsFromForTests.homeImportTargets(home);
  assert.equal(c.walks - w0, 2);
  assert.ok(again.has(path.join(home, '.claude', 'ONE.md')) && again.size === 1);
});

test('a change to an imported file is seen at once, and the reading is read again after ten seconds', (t) => {
  const home = homeWith('@A.md\n', { '.claude/A.md': '@B.md\n', '.claude/B.md': 'the end\n' });
  const b = path.join(home, '.claude', 'B.md');
  const c = importsfrom.importsFromForTests.counts;
  let now = 1000000;
  importsfrom.importsFromForTests.setClock(() => now);
  t.after(() => importsfrom.importsFromForTests.setClock(null));
  assert.ok(importsfrom.importsFromForTests.homeImportTargets(home).has(b));
  const w0 = c.walks;
  // Review round 2: A.md stops importing B.md while CLAUDE.md is untouched.
  fs.writeFileSync(path.join(home, '.claude', 'A.md'), 'no import here any more\n');
  assert.equal(importsfrom.importsFromForTests.homeImportTargets(home).has(b), false);
  assert.equal(c.walks - w0, 1);
  // Nothing changes: kept just under ten seconds, read again at ten.
  now += 9999;
  importsfrom.importsFromForTests.homeImportTargets(home);
  assert.equal(c.walks - w0, 1, 'CONTROL: still kept just before the limit');
  now += 1;
  importsfrom.importsFromForTests.homeImportTargets(home);
  assert.equal(c.walks - w0, 2, 'read again once ten seconds have passed');
  // Review round 3: a clock set back a day must not keep the reading for the whole day.
  now -= 24 * 3600 * 1000;
  importsfrom.importsFromForTests.homeImportTargets(home);
  assert.equal(c.walks - w0, 3, 'read again when the clock went back');
  // And at most eight home folders are kept: after nine others, the first is read again.
  const first = homeWith('@A.md\n');
  importsfrom.importsFromForTests.homeImportTargets(first);
  const w1 = c.walks;
  importsfrom.importsFromForTests.homeImportTargets(first);
  assert.equal(c.walks - w1, 0, 'CONTROL: kept while it is among the last eight');
  for (let i = 0; i < 8; i += 1) importsfrom.importsFromForTests.homeImportTargets(homeWith('@A.md\n'));
  const w2 = c.walks;
  importsfrom.importsFromForTests.homeImportTargets(first);
  assert.equal(c.walks - w2, 1, 'dropped once eight others came after it');
});

test('it never throws on a home folder it cannot read', () => {
  assert.equal(importsfrom.fromHomeInstructions(dialog(['/a.md']), { home: path.join(SANDBOX, 'no-such-home'), configDir: '/x' }), false);
  assert.equal(importsfrom.fromHomeInstructions(undefined, undefined), false);
});
