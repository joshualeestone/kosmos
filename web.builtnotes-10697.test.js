'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#10697: the task page lists the notes of earlier built marks (newest first, the current one not twice), and a
 * met check's file is drawn as the card a message's file is (pjAttachmentCard), opening /api/attachment/<id>. A check
 * without a file reads as before (the control).
 *
 *   node --test web.builtnotes-10697.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const page = require('./test-support/page');

const RAW = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');
const SCRIPT = page.scriptOf(RAW);
// eslint-disable-next-line no-new-func
const fns = new Function('PV_ATTS', page.liftAll(SCRIPT, ['tkCheckResults', 'tkCheckFileCard', 'tkEarlierBuiltNotes', 'pjAttachmentCard', 'pjFileWord', 'pjSize', 'esc'])
  + '\nreturn { tkCheckResults, tkCheckFileCard, tkEarlierBuiltNotes };')(new Map());

const FILE = { id: 'ab'.repeat(12), name: 'shot <1>.png', type: 'image/png', size: 2048, kind: 'image' };

test('a met check carries its file; an unmet one or a malformed one does not', () => {
  const r = fns.tkCheckResults({ doneWhen: ['a', 'b', 'c', 'd'], doneWhenResults: [
    { met: true, how: 'looked', by: 'otto', file: FILE },
    { met: true, how: 'looked', by: 'otto' },
    { met: false, how: 'no', by: 'otto', file: FILE },
    { met: true, how: 'looked', by: 'otto', file: { ...FILE, id: '../x' } },
  ] });
  assert.equal(r[0].file.id, FILE.id);
  assert.equal(r[0].file.name, FILE.name);
  assert.equal(r[1].file, undefined, 'CONTROL: a check without a file has none');
  assert.equal(r[2].file, undefined, 'an unmet report never shows one');
  assert.equal(r[3].file, undefined, 'an id that is not an attachment id is not read');
});

test('the file is drawn as an attachment card: escaped, a download link, the preview only for a small image', () => {
  const html = fns.tkCheckFileCard(FILE);
  assert.match(html, /^<a class="att att-image haspic" href="\/api\/attachment\/(ab){12}" download="shot &lt;1&gt;\.png" data-att="(ab){12}"/);
  assert.match(html, /<img src="\/api\/attachment\/(ab){12}\/preview"/);
  assert.doesNotMatch(html, /<1>/, 'the name is escaped');
  assert.doesNotMatch(fns.tkCheckFileCard({ ...FILE, size: 30 * 1024 * 1024 }), /\/preview/, 'no preview past 25 MB, as the store makes none');
  assert.equal(fns.tkCheckFileCard({ ...FILE, id: 'x' }), '', 'no card for a bad id');
  assert.equal(fns.tkCheckFileCard(null), '');
});

test('the check list draws the card after the report, and only for a check with a file', () => {
  assert.match(SCRIPT, /const card = it\.file && typeof tkCheckFileCard === 'function' \? tkCheckFileCard\(it\.file\) : '';/);
  assert.match(SCRIPT, /file: r && r\.file \? r\.file : null \}\)\);/);
});

test('earlier built notes: newest first, the current mark\'s note left out, every note kept after the mark is off', () => {
  const notes = [
    { note: 'second', by: 'otto', at: '2026-12-10T12:00:00.000Z' },
    { note: 'first', by: 'mara', at: '2026-12-10T10:00:00.000Z' },
    { note: 'by the person', at: '2026-12-09T10:00:00.000Z', person: true },
  ];
  const built = { builtAt: notes[0].at, builtNote: 'second', builtNotes: notes };
  assert.deepEqual(fns.tkEarlierBuiltNotes(built).map((e) => e.note), ['first', 'by the person']);
  assert.equal(fns.tkEarlierBuiltNotes(built)[1].person, true);
  assert.deepEqual(fns.tkEarlierBuiltNotes({ builtNotes: notes }).map((e) => e.note), ['second', 'first', 'by the person'], 'mark off: all of them');
  assert.deepEqual(fns.tkEarlierBuiltNotes({ ...built, closedAt: '2026-12-10T13:00:00.000Z' }).map((e) => e.note), ['second', 'first', 'by the person'],
    'closed: the state line no longer shows the note, so the list does');
  assert.deepEqual(fns.tkEarlierBuiltNotes({ builtAt: notes[0].at, builtNote: 'second', builtNotes: [notes[0]] }), [], 'CONTROL: built once lists none');
  assert.deepEqual(fns.tkEarlierBuiltNotes({}), []);
  assert.deepEqual(fns.tkEarlierBuiltNotes({ builtNotes: [{ note: '', at: 'x' }, { note: 'no time' }, 'text'] }), [], 'malformed entries are not read');
});

test('the page has the row, hidden until there is a note, and draws the notes as text', () => {
  assert.match(RAW, /<div class="tmeta" id="tk-builtnotes-row" hidden><span>Earlier built notes<\/span><b><ol id="tk-builtnotes"/);
  assert.match(SCRIPT, /li\.append\(head, document\.createTextNode\(it\.note\)\);/, 'an agent\'s words never reach innerHTML');
  assert.match(SCRIPT, /row\.hidden = !items\.length;\s*\} \}\s*\/\* #8464 item 2/);
});

test('an incomplete upload is said beside the check\'s file, as in a message', () => {
  const r = fns.tkCheckResults({ doneWhen: ['a'], doneWhenResults: [{ met: true, how: 'x', by: 'o', file: { ...FILE, incomplete: true } }] });
  assert.equal(r[0].file.incomplete, true);
  assert.match(fns.tkCheckFileCard(r[0].file), /incomplete upload, please send again/);
  assert.doesNotMatch(fns.tkCheckFileCard(FILE), /incomplete upload/, 'control');
});
