'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#9843: the project page's Documents view says who made a file and what it is (pjDocMeta and the row painter).
 *   node --test web.room-files-9843.test.js */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const page = require('./test-support/page');

const PAGE = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');
const SCRIPT = page.scriptOf(PAGE);
const env = new Function(page.liftAll(SCRIPT, ['pjSize', 'fileDay', 'pjDocMeta']) + '\nreturn { pjSize, fileDay, pjDocMeta };')();
const base = { size: 2048, modified: '2026-10-20T10:00:00Z' };
// kosmos#9847 (on main since this was written): the date comes first, in fileDay's words, and the fingerprint has left the line.
const head = env.fileDay(base.modified) + ' \u00b7 ' + env.pjSize(2048);

test('kosmos#9843: a row says "made by" for a file an agent made, and only "changed by" for one already there', () => {
  assert.equal(env.pjDocMeta({ ...base, by: 'Ada', made: true }), head + ' \u00b7 made by Ada');
  assert.equal(env.pjDocMeta({ ...base, by: 'Ada', made: false }), head + ' \u00b7 changed by Ada');
  assert.equal(env.pjDocMeta({ ...base, by: 'Ada' }), head + ' \u00b7 changed by Ada', 'no "made" from the board is never read as made');
  // Design review: a later changer is said in order for a file nobody made, and beside the maker for one that was.
  assert.match(env.pjDocMeta({ ...base, by: 'Ada', made: false, changedBy: 'Basil' }), / changed by Ada, then Basil$/);
  assert.match(env.pjDocMeta({ ...base, by: 'Ada', made: true, changedBy: 'Basil' }), / made by Ada . changed by Basil$/);
  assert.doesNotMatch(env.pjDocMeta({ ...base, by: 'Ada', made: false, changedBy: 'Ada' }), /then/);
  // CONTROL: a file with no owner (the person\'s own) names nobody.
  assert.equal(env.pjDocMeta({ ...base }), head);
  assert.equal(env.pjDocMeta({ ...base, by: '', made: true }), head);
  assert.equal(env.pjDocMeta({ ...base, by: 7, made: true }), head);
});

test('kosmos#9843: "changed by" is left out when it only repeats the maker, and kept when another agent changed it last', () => {
  assert.equal(env.pjDocMeta({ ...base, by: 'Ada', made: true, changedBy: 'Ada' }), head + ' \u00b7 made by Ada');
  assert.equal(env.pjDocMeta({ ...base, by: 'Ada', made: true, changedBy: 'Basil' }), head + ' \u00b7 made by Ada \u00b7 changed by Basil');
  assert.equal(env.pjDocMeta({ ...base, changedBy: 'Basil' }), head + ' \u00b7 changed by Basil', 'CONTROL: #5812 is as it was with no owner');
});

test('kosmos#9843: the Documents view puts the file\'s line beside its name as text, in its own quieter style', () => {
  const painter = page.lift(SCRIPT, 'pjDocsPaintPage');
  assert.match(painter, /if \(typeof f\.line === 'string' && f\.line\.trim\(\)\) \{\s*const t = document\.createElement\('span'\); t\.className = 'pj-doc-t'; t\.textContent = f\.name;\s*const l = document\.createElement\('span'\); l\.className = 'pj-doc-l'; l\.textContent = f\.line\.trim\(\);/);
  assert.equal(/innerHTML[^;]*f\.line|insertAdjacentHTML\([^)]*f\.line/.test(painter), false, 'the line reaches the page as markup');
  assert.match(PAGE, /\n\.pj-doc-l \{[^}]*font: var\(--text-callout\) var\(--font-ui\); color: var\(--k-ink-2\);/);
  assert.match(PAGE, /\n#docs-list \.pj-doc-w \{ font: var\(--text-callout\) var\(--font-ui\); color: var\(--label-3\); \}/, 'the small line is not the same size as the first words');
});
