'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#9847 (Mona Lisa's design review of kosmos#9843): how every file row writes its size and its date.
 *   - a size under 1 KB reads "N bytes" ("1 byte" for one); a bare "B" read as a typo.
 *   - a date names its month ("Dec 3"), with the year only when it is not this year; "12/3/2026" is 3 December here
 *     and 12 March elsewhere.
 *   - the row painters use that one form: the Documents view, an agent's Files list and its folders.
 * The fingerprint leaving the small line is pinned in web.fingerprints-6761.test.js, beside the rest of #6761.
 *   node --test web.filerows-9847.test.js
 */
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');
const page = require('./test-support/page');

const SCRIPT = page.scriptOf(fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8'));
const env = new Function(page.liftAll(SCRIPT, ['pjSize', 'fileDay']) + '\nreturn { pjSize, fileDay };')();

test('a size under 1 KB is written in bytes, the way a person says it', () => {
  assert.equal(env.pjSize(0), '0 bytes');
  assert.equal(env.pjSize(1), '1 byte');
  assert.equal(env.pjSize(353), '353 bytes');
  assert.equal(env.pjSize(1023), '1023 bytes');
  assert.equal(env.pjSize(1024), '1 KB', 'CONTROL: from 1 KB up nothing changed');
  assert.equal(env.pjSize(5 * 1024 * 1024), '5.0 MB');
  assert.equal(env.pjSize(-1), '');
  assert.equal(env.pjSize('x'), '');
  assert.doesNotMatch(env.pjSize(353), / B$/, 'the bare B is back');
});

test('a date names its month, and its year only when it is not this year', () => {
  const now = new Date();
  const thisYear = new Date(now.getFullYear(), 2, 12, 12);   // 12 March, this year
  const lastYear = new Date(now.getFullYear() - 1, 2, 12, 12);
  // The month as this locale writes it INSIDE a date (some languages write a month differently on its own).
  const month = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).formatToParts(thisYear).find((p) => p.type === 'month').value;
  assert.equal(env.fileDay(thisYear), thisYear.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }));
  assert.ok(env.fileDay(thisYear).includes(month), 'the month is not a word');
  assert.ok(!env.fileDay(thisYear).includes(String(now.getFullYear())), 'this year was written out');
  assert.ok(env.fileDay(lastYear).includes(String(now.getFullYear() - 1)), 'another year was left out');
  assert.equal(env.fileDay(thisYear.toISOString()), env.fileDay(thisYear), 'a string and a Date give the same day');
  assert.notEqual(env.fileDay(thisYear), thisYear.toLocaleDateString(), 'CONTROL: the all-number form is back');
  for (const none of [null, undefined, '', 'not a date', new Date('x')]) assert.equal(env.fileDay(none), '', String(none));
});

// A source check only; what each painter WRITES is pinned in web.agent-files-3614, web.filebrowser-6724 and web.filewho-5812.
test('Mona\u2019s review: both lists write the date first, then the size; the Files screen line is 12px', () => {
  const meta = new Function(page.liftAll(SCRIPT, ['pjSize', 'fileDay', 'pjDocMeta']) + '\nreturn pjDocMeta;')();
  const d = '2026-10-20T10:00:00Z';
  assert.equal(meta({ size: 353, modified: d }), env.fileDay(d) + ' · 353 bytes');
  assert.equal(meta({ size: 353 }), '353 bytes', 'CONTROL: no date, no leading dot');
  assert.match(page.lift(SCRIPT, 'agentFileRow'), /w\.textContent = \(day && !compact \? day \+ ' · ' : ''\) \+ pjSize\(f\.size\);/, 'the Files screen is not date first');
  const html = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');
  assert.match(html, /\n#d-filesall-list \.pj-doc-w \{ font: var\(--text-callout\) var\(--font-ui\); \}/, 'the Files screen line is not 12px');
});

test('the file row painters write their dates with fileDay, not the all-number form', () => {
  for (const name of ['agentFileRow', 'agentDirRow', 'pjDocMeta']) {
    const src = page.lift(SCRIPT, name);
    assert.match(src, /fileDay\(/, name + ' does not use fileDay');
    assert.doesNotMatch(src, /toLocaleDateString\(\)/, name + ' writes the all-number date');
  }
});
