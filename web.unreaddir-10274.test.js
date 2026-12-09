'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#10274 (the unreadable-subfolder case): the documents answer names subfolders Kosmos could not open
   (server.unreaddir-10274.test.js), and the project's Files (View All) and the rail say so under the list, in plain
   words, beside the partial-list note when both apply, and keep it after a file is opened, as that note is kept. */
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
    'Kosmos could not open the folder locked (its permissions do not let Kosmos read it), so the files in it are not listed.');
  assert.equal(says({ unreadFolders: ['a', 'b/c'], unreadFolderCount: 2 }),
    'Kosmos could not open 2 folders (a and b/c; their permissions do not let Kosmos read them), so the files in them are not listed.');
  assert.equal(says({ unreadFolders: ['a', 'b', 'c'], unreadFolderCount: 3 }),
    'Kosmos could not open 3 folders (a, b and c; their permissions do not let Kosmos read them), so the files in them are not listed.');
  const names = Array.from({ length: 20 }, (_, i) => 'd' + i);
  assert.equal(says({ unreadFolders: names, unreadFolderCount: 25 }),
    'Kosmos could not open 25 folders (d0, d1, d2 and 22 more; their permissions do not let Kosmos read them), so the files in them are not listed.',
    'the count is the whole count, not the names sent');
  for (const body of [{}, null, { unreadFolders: [] }, { unreadFolders: 'locked' }, { unreadFolders: [3, ''] }]) {
    assert.equal(says(body), '', 'CONTROL: ' + JSON.stringify(body));
  }
});

test('kosmos#10274: both lists set their note from the answer, say it when painted, and clear it on a failed read', () => {
  // Set from the answer, beside the partial flag, in View All and the rail.
  assert.match(SCRIPT, /PJ_DOCS_VIEW_PARTIAL = body\.truncated === true;\n\s*PJ_DOCS_VIEW_UNREAD = pjDocsUnreadSays\(body\);/);
  assert.match(SCRIPT, /PJ_DOCS_RAIL_PARTIAL = body\.truncated === true;\n\s*PJ_DOCS_RAIL_UNREAD = pjDocsUnreadSays\(body\);/);
  // Each paint that wrote the partial note now writes the unread note too: an empty list and a full one.
  const joins = SCRIPT.match(/\[(?:PJ_DOCS_(?:VIEW|RAIL)_PARTIAL \? pjDocsPartialHere\(\)|body\.truncated === true \? pjDocsPartialHere\(\)) : '', PJ_DOCS_(?:VIEW|RAIL)_UNREAD\]\.filter\(Boolean\)\.join\(' '\)/g) || [];
  assert.equal(joins.length, 6, 'View All: empty, full and the download; the rail: empty, full and the download (review 1)');
  // Every place a failed read clears the partial flag clears the note right beside it (review 1: paired, not counted).
  for (const [flag, note] of [['PJ_DOCS_VIEW_PARTIAL', 'PJ_DOCS_VIEW_UNREAD'], ['PJ_DOCS_RAIL_PARTIAL', 'PJ_DOCS_RAIL_UNREAD']]) {
    let resets = 0;
    for (let i = SCRIPT.indexOf(flag + ' = false;'); i !== -1; i = SCRIPT.indexOf(flag + ' = false;', i + 1)) {
      if (SCRIPT.slice(i - 4, i) === 'let ') continue;   // the declaration, not a reset
      resets += 1;
      const near = SCRIPT.slice(i, i + 160);
      assert.ok(near.includes(note + " = '';"), `${flag} is cleared without ${note} beside it: ` + near.slice(0, 120));
    }
    assert.ok(resets >= 1, flag + ' is never cleared');
  }
});

test('kosmos#10274: after an open, a list with unreadable folders keeps its note (View All and the rail); CONTROL: a list with none shows nothing', async () => {
  for (const [listId, msgId, which] of [['docs-list', 'docs-msg', 'view'], ['pj-docs', 'pj-docs-msg', 'rail']]) {
    const anchor = "document.getElementById('" + listId + "').addEventListener('click', ";
    const at = SCRIPT.indexOf(anchor);
    assert.ok(at > -1, `the ${listId} open handler moved`);
    const body = SCRIPT.slice(at + anchor.length, SCRIPT.indexOf('\n});', at) + 2);
    const run = async (unread, partial) => {
      const msg = { textContent: 'before' };
      // eslint-disable-next-line no-new-func
      const handler = new Function('document', 'fetch', 'PJ_CURRENT', 'pjSentence', 'asSentence',
        'PJ_DOCS_VIEW_PARTIAL', 'PJ_DOCS_PARTIAL', 'PJ_DOCS_RAIL_PARTIAL', 'kplusRemote', 'filesPvOpen', 'onLinux',
        'PJ_DOCS_VIEW_UNREAD', 'PJ_DOCS_RAIL_UNREAD', 'return ' + body)(
        { getElementById: (id) => (id === msgId ? msg : null) },
        async () => ({ ok: true, json: async () => ({ ok: true }) }),
        'proj', (s) => s, (s) => s, which === 'view' && partial, 'PARTIAL NOTE', which === 'rail' && partial,
        () => false, () => false, () => false,
        which === 'view' ? unread : '', which === 'rail' ? unread : '',
      );
      await handler({ target: { closest: () => ({ dataset: { doc: 'a/b.pdf' } }) } });
      return msg.textContent;
    };
    assert.equal(await run('UNREAD NOTE', false), 'UNREAD NOTE', `${listId}: the unread note was wiped by opening a file`);
    assert.equal(await run('UNREAD NOTE', true), 'PARTIAL NOTE UNREAD NOTE', `${listId}: both notes, partial first`);
    assert.equal(await run('', false), '', `${listId}: CONTROL: a list with no unreadable folder shows nothing after an open`);
  }
});
