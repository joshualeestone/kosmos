'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#10274 (the unreadable-subfolder case): the documents answer names subfolders Kosmos could not open
   (server.unreaddir-10274.test.js), and the project's Files (View All) and the project page's Files box say so UNDER the
   list (Mona's design review), in plain words. View All says it in its message under the list, after the partial-list
   note, and keeps it after a file is opened; the Files box has its own line under the list, which an open never touches. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const page = require('./test-support/page');

const HTML = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');
const SCRIPT = page.scriptOf(HTML);
// eslint-disable-next-line no-new-func
const says = new Function(page.lift(SCRIPT, 'pjDocsUnreadSays') + '\nreturn pjDocsUnreadSays;')();

test('kosmos#10274: one folder, a few, and many, each said in plain words; CONTROL: none, or a malformed answer, says nothing', () => {
  assert.equal(says({ unreadFolders: ['locked'], unreadFolderCount: 1 }),
    'Kosmos is not allowed to open the folder locked, so the files in it are not listed.');
  assert.equal(says({ unreadFolders: ['a', 'b/c'], unreadFolderCount: 2 }),
    'Kosmos is not allowed to open 2 folders (a and b/c), so the files in them are not listed.');
  assert.equal(says({ unreadFolders: ['a', 'b', 'c'], unreadFolderCount: 3 }),
    'Kosmos is not allowed to open 3 folders (a, b and c), so the files in them are not listed.');
  const names = Array.from({ length: 20 }, (_, i) => 'd' + i);
  assert.equal(says({ unreadFolders: names, unreadFolderCount: 25 }),
    'Kosmos is not allowed to open 25 folders (d0, d1, d2 and 22 more), so the files in them are not listed.',
    'the count is the whole count, not the names sent');
  for (const body of [{}, null, { unreadFolders: [] }, { unreadFolders: 'locked' }, { unreadFolders: [3, ''] }]) {
    assert.equal(says(body), '', 'CONTROL: ' + JSON.stringify(body));
  }
});

test('kosmos#10274: both lists set their note from the answer, say it when painted, and clear it on a failed read', () => {
  // View All: set beside the partial flag, and said in its message (an empty list, a full one, and the download).
  assert.match(SCRIPT, /PJ_DOCS_VIEW_PARTIAL = body\.truncated === true;\n\s*PJ_DOCS_VIEW_UNREAD = pjDocsUnreadSays\(body\);/);
  const joins = SCRIPT.match(/\[(?:PJ_DOCS_VIEW_PARTIAL \? pjDocsPartialHere\(\)|body\.truncated === true \? pjDocsPartialHere\(\)) : '', PJ_DOCS_VIEW_UNREAD\]\.filter\(Boolean\)\.join\(' '\)/g) || [];
  assert.equal(joins.length, 3, 'View All: empty, full and the download');
  // The Files box: an empty list says it in the message above (no list to sit under) and hides the line;
  // a full one keeps only the partial note above and says the folders in the line under the list.
  assert.match(SCRIPT, /const unread = pjDocsUnreadSays\(body\);[^\n]*\n\s*if \(!files\.length\) \{\n\s*pjDocsRailUnread\(''\);[^\n]*\n\s*msg\.textContent = \[body\.truncated === true \? pjDocsPartialHere\(\) : '', unread\]\.filter\(Boolean\)\.join\(' '\)/);
  assert.match(SCRIPT, /msg\.textContent = body\.truncated === true \? pjDocsPartialHere\(\) : '';\n\s*pjDocsRailUnread\(unread\);/);
  // Every place a failed read clears a partial flag clears its unread note right beside it (paired, not counted).
  for (const [flag, note, min] of [['PJ_DOCS_VIEW_PARTIAL', "PJ_DOCS_VIEW_UNREAD = '';", 1], ['PJ_DOCS_RAIL_PARTIAL', "pjDocsRailUnread('');", 2]]) {
    let resets = 0;
    for (let i = SCRIPT.indexOf(flag + ' = false;'); i !== -1; i = SCRIPT.indexOf(flag + ' = false;', i + 1)) {
      if (SCRIPT.slice(i - 4, i) === 'let ') continue;   // the declaration, not a reset
      resets += 1;
      const near = SCRIPT.slice(i, i + 160);
      assert.ok(near.includes(note), `${flag} is cleared without ${note} beside it: ` + near.slice(0, 120));
    }
    assert.ok(resets >= min, flag + ' is cleared in fewer places than before this change');
  }
  // A project switch clears the line with the list, so one project's folders are never said under another's name.
  assert.match(SCRIPT, /getElementById\('pj-docs-msg'\)\.textContent = '';\n\s*pjDocsRailUnread\(''\);/);
});

test('kosmos#10274 (Mona): the Files box line sits under its list in both layouts; CONTROL: View All already says it under its list', () => {
  const at = (id) => HTML.indexOf('id="' + id + '"');
  assert.ok(at('pj-docs') > -1 && at('pj-docs-unread') > at('pj-docs') && at('pj-docs-unread') < at('pj-records'),
    'the line is in the DOM after the list and before the records');
  assert.ok(at('pj-docs-msg') < at('pj-docs'), 'the message (empty, failed, partial) stays above the list');
  assert.match(HTML, /body\.consolidated \.pj3 > \.pjsplit > \.pjcard-files > #pj-docs-unread \{ grid-column: 1 \/ -1; grid-row: 4; \}/);
  assert.match(HTML, /body\.consolidated \.pj3 > \.pjsplit > \.pjcard-files > \.pj-records \{ grid-column: 1 \/ -1; grid-row: 5;/);
  assert.match(HTML, /body:not\(\.consolidated\) \.pj3 \.pjcard-files > #pj-docs-unread \{ grid-row: 4; \}/);
  assert.match(HTML, /body\.consolidated \.pj3 > \.pjsplit > \.pjcard-files > \.pj-docs \{ grid-column: 1 \/ -1; grid-row: 3;/, 'the list is row 3');
  assert.ok(at('docs-msg') > at('docs-list'), 'CONTROL: View All\'s message is under its list');
});

test('kosmos#10274: the Files box line shows its words and empties when there are none, never hidden (review 6: a live region)', () => {
  const el = { textContent: 'x', hidden: false };
  // eslint-disable-next-line no-new-func
  const set = new Function('document', page.lift(SCRIPT, 'pjDocsRailUnread') + '\nreturn pjDocsRailUnread;')({ getElementById: (id) => (id === 'pj-docs-unread' ? el : null) });
  set('Kosmos is not allowed to open the folder a, so the files in it are not listed.');
  assert.match(el.textContent, /folder a/);
  set('');
  assert.equal(el.textContent, '');
  assert.equal(el.hidden, false, 'never hidden: a live region shown and filled at once may not be announced');
  assert.ok(!/id="pj-docs-unread"[^>]*\bhidden\b/.test(HTML), 'the element starts shown (empty), not hidden');
  // Collapsed while empty, in both layouts, as the message above is.
  assert.match(HTML, /body\.consolidated \.pj3 > \.pjsplit > \.pjcard-files > #pj-docs-unread:empty \{ min-height: 0; margin: 0; \}/);
  assert.match(HTML, /body:not\(\.consolidated\) \.pj3 \.pjcard-files > #pj-docs-unread:empty \{ min-height: 0; margin: 0; \}/);
});

test('kosmos#10274: after an open, View All keeps its note; the Files box open never touches its line; CONTROL: a list with none shows nothing', async () => {
  const anchor = "document.getElementById('docs-list').addEventListener('click', ";
  const at = SCRIPT.indexOf(anchor);
  assert.ok(at > -1, 'the docs-list open handler moved');
  const body = SCRIPT.slice(at + anchor.length, SCRIPT.indexOf('\n});', at) + 2);
  const run = async (unread, partial) => {
    const msg = { textContent: 'before' };
    // eslint-disable-next-line no-new-func
    const handler = new Function('document', 'fetch', 'PJ_CURRENT', 'pjSentence', 'asSentence',
      'PJ_DOCS_VIEW_PARTIAL', 'PJ_DOCS_PARTIAL', 'PJ_DOCS_RAIL_PARTIAL', 'kplusRemote', 'filesPvOpen', 'onLinux',
      'PJ_DOCS_VIEW_UNREAD', 'return ' + body)(
      { getElementById: (id) => (id === 'docs-msg' ? msg : null) },
      async () => ({ ok: true, json: async () => ({ ok: true }) }),
      'proj', (s) => s, (s) => s, partial, 'PARTIAL NOTE', false,
      () => false, () => false, () => false,
      unread,
    );
    await handler({ target: { closest: () => ({ dataset: { doc: 'a/b.pdf' } }) } });
    return msg.textContent;
  };
  assert.equal(await run('UNREAD NOTE', false), 'UNREAD NOTE', 'the unread note was wiped by opening a file');
  assert.equal(await run('UNREAD NOTE', true), 'PARTIAL NOTE UNREAD NOTE', 'both notes, partial first');
  assert.equal(await run('', false), '', 'CONTROL: a list with no unreadable folder shows nothing after an open');
  const railAt = SCRIPT.indexOf("document.getElementById('pj-docs').addEventListener('click', ");
  assert.ok(railAt > -1, 'the pj-docs open handler moved');
  const rail = SCRIPT.slice(railAt, SCRIPT.indexOf('\n});', railAt));
  assert.ok(!/pj-docs-unread|pjDocsRailUnread/.test(rail), 'the Files box open handler writes only the message above, never the line under the list');
});
