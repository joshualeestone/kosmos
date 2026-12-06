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

const dialog = (paths) => [
  '────────────────────────────────',
  '  Allow external CLAUDE.md file imports?',
  '',
  '  External imports:',
  ...paths.map((p) => '    ' + p),
  '',
  '  Important: Only use Claude Code with files you trust. Accessing untrusted files may pose security risks',
  '',
  '  ❯ No, disable external imports',
  '    Yes, allow external imports',
  '',
  '  Enter to confirm · Esc to cancel',
].join('\n');

test('the listed files are read from under the heading, and only from there', () => {
  assert.deepEqual(importsfrom.listedImports(dialog(['/a/b.md', '/c/d.md'])), ['/a/b.md', '/c/d.md']);
  // The security line and the answer rows are not paths.
  assert.deepEqual(importsfrom.listedImports(dialog(['/a/b.md'])), ['/a/b.md']);
  // No heading on the screen (it scrolled out of the capture): nothing is listed.
  assert.deepEqual(importsfrom.listedImports('    /a/b.md\n\n  ❯ No, disable external imports\n    Yes, allow external imports'), []);
  // An answered copy above the live dialog: the LAST heading is the live one.
  assert.deepEqual(importsfrom.listedImports(dialog(['/old/one.md']) + '\n' + dialog(['/live/two.md'])), ['/live/two.md']);
  // A Windows path is a path.
  assert.deepEqual(importsfrom.listedImports(dialog(['C:\\Users\\x\\.claude\\NOTES.md'])), ['C:\\Users\\x\\.claude\\NOTES.md']);
  // Review round 1: a list is taken only when it is whole. A row this does not model ends it with nothing.
  for (const odd of ['~/other/OWN.md', '../x/OWN.md', '… and 3 more']) {
    assert.deepEqual(importsfrom.listedImports(dialog(['/a/b.md', odd])), [], odd);
  }
  assert.deepEqual(importsfrom.listedImports('  External imports:\n    /a/b.md'), [], 'the screen ends inside the list');
  assert.deepEqual(importsfrom.listedImports('  External imports:\n    /a/b.md\n\n  some other screen'), [], 'no answer rows follow');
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
  ].join('\n');
  // `@someone` IS read: a bare word after @ may be a file beside the instructions. Reading one too many only adds a
  // path to the set, and a path counts only when the question itself lists it.
  assert.deepEqual(importsfrom.importTokens(text), ['DOMAIN.md', '~/shared/rules.md', './near.md', '/abs/else.md', 'someone']);
});

test('the home instructions imports are followed, relative to the file that names them', () => {
  const home = homeWith('@DOMAIN.md\n@~/notes/far.md\n', {
    '.claude/DOMAIN.md': 'words\n@deeper/NESTED.md\n',
    '.claude/deeper/NESTED.md': 'the end\n',
    'notes/far.md': 'far\n',
  });
  const t = importsfrom.homeImportTargets(home);
  for (const rel of ['.claude/DOMAIN.md', '.claude/deeper/NESTED.md', 'notes/far.md']) {
    assert.ok(t.has(path.join(home, rel)), rel);
  }
  // CONTROL: a file nothing imports is not there, so the set is not "everything under the home folder".
  fs.writeFileSync(path.join(home, '.claude', 'UNNAMED.md'), 'x');
  assert.equal(importsfrom.homeImportTargets(home).has(path.join(home, '.claude', 'UNNAMED.md')), false);
  // No instructions file, or one with no import: nothing.
  assert.equal(importsfrom.homeImportTargets(homeWith(null)).size, 0);
  assert.equal(importsfrom.homeImportTargets(homeWith('plain words\n')).size, 0);
});

test('an import loop ends', () => {
  const home = homeWith('@A.md\n', { '.claude/A.md': '@B.md\n', '.claude/B.md': '@A.md\n@CLAUDE.md\n' });
  const t = importsfrom.homeImportTargets(home);
  assert.ok(t.has(path.join(home, '.claude', 'A.md')) && t.has(path.join(home, '.claude', 'B.md')));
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
});

test('a home file full of @ words that name nothing is cut off, and the reading is kept between polls', () => {
  const words = Array.from({ length: 5000 }, (_, i) => `@nothing-${i}.md`).join('\n');
  const home = homeWith(words + '\n');
  const first = importsfrom.homeImportTargets(home);
  assert.ok(first.size <= 256, `took ${first.size}`);
  assert.ok(first.size >= 200, 'CONTROL: it did read up to the cap');
  assert.equal(importsfrom.homeImportTargets(home), first, 'the same reading is handed back while the file is unchanged');
  // A changed file is read again at once.
  fs.writeFileSync(path.join(home, '.claude', 'CLAUDE.md'), '@ONE.md\n');
  const again = importsfrom.homeImportTargets(home);
  assert.notEqual(again, first);
  assert.ok(again.has(path.join(home, '.claude', 'ONE.md')) && again.size === 1);
});

test('it never throws on a home folder it cannot read', () => {
  assert.equal(importsfrom.fromHomeInstructions(dialog(['/a.md']), { home: path.join(SANDBOX, 'no-such-home'), configDir: '/x' }), false);
  assert.equal(importsfrom.fromHomeInstructions(undefined, undefined), false);
});
