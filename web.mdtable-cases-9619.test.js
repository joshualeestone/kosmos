'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#9619: the iPhone chat draws a Markdown table with the board's rules for what counts as one, so a message is
 * never a table in one place and pipes in the other. The rules live in test-support/mdtable-cases.json, read here against
 * the board's own renderers (lifted from web/index.html, as web.dialog-md-2701 does) and by the iPhone's logic tests
 * (ios/LogicTests/room) against Board.messageBlocks. A change to the rules on either side turns one of the two red.
 *
 *   node --test web.mdtable-cases-9619.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const page = require('./test-support/page');

const PAGE = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');
const SCRIPT = page.scriptOf(PAGE);
const lift = (names) => names.map((n) => page.lift(SCRIPT, n)).join('\n');
const CASES = JSON.parse(fs.readFileSync(path.join(__dirname, 'test-support', 'mdtable-cases.json'), 'utf8')).cases;

/* The board's renderer with its table drawing replaced by a recorder: each table it finds is recorded as the cells it would
   draw (the header's width, a missing cell or alignment empty, as pjTableHtml does), and leaves a marker in the output. */
const MARK = '\u0000TABLE\u0000';
function reader(renderer) {
  const deps = ['esc', 'pjInline', 'pjLinkPaths', 'pjRichSpans', 'pjListDepth', 'pjTableCells', 'pjTableAligns'].concat(renderer === 'pjBody' ? ['pjProse'] : []);
  const recorder = 'function pjTableHtml(headerLine, aligns, bodyLines) {'
    + ' const header = pjTableCells(headerLine);'
    + ' __tables.push({ header, aligns: header.map((_, k) => aligns[k] || ""), rows: bodyLines.map((l) => { const c = pjTableCells(l); return header.map((_, k) => (c[k] == null ? "" : c[k])); }) });'
    + ' return ' + JSON.stringify(MARK) + '; }';
  const make = new Function('__tables', 'PJ_DOC_NAMES', lift(deps) + '\n' + recorder + '\n' + lift([renderer]) + '\nreturn ' + renderer + ';');
  return (text) => { const tables = []; const html = make(tables, new Set())(text, new Set(), []); return { tables, html }; };
}
const decode = (html) => html.replace(/<[^>]*>/g, '\n').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");

test('kosmos#9619: the cases file is the real one (every case has a name, text, tables and text_kept)', () => {
  assert.ok(CASES.length >= 15, 'the cases file shrank to ' + CASES.length);
  for (const c of CASES) {
    assert.equal(typeof c.name, 'string');
    assert.equal(typeof c.text, 'string', c.name);
    assert.ok(Array.isArray(c.tables) && Array.isArray(c.text_kept), c.name);
  }
  assert.ok(CASES.some((c) => c.tables.length === 0) && CASES.some((c) => c.tables.length > 1), 'control: cases with no table and with two');
  assert.ok(CASES.some((c) => c.room_tables && JSON.stringify(c.room_tables) !== JSON.stringify(c.tables)), 'control: a case where a room and a chat differ');
});

/* A chat message is drawn by pjRich; a room post by pjBody, which hands its prose to pjProse and reads fences its own way
   (an unclosed fence leaves the whole post as prose). `room_tables`, where a case has it, is what a room finds. */
for (const renderer of ['pjRich', 'pjBody', 'pjProse']) {
  test('kosmos#9619: ' + renderer + ' finds exactly the tables the shared cases say, and keeps their text as text', () => {
    const read = reader(renderer);
    let ran = 0;
    for (const c of CASES) {
      if (c.fence && renderer === 'pjProse') continue;   // pjProse alone reads no fences; pjBody covers it for those
      const want = renderer === 'pjBody' && c.room_tables ? c.room_tables : c.tables;
      const { tables, html } = read(c.text);
      assert.deepEqual(tables, want, renderer + ': ' + c.name);
      const shown = decode(html);
      for (const t of c.text_kept) assert.ok(shown.includes(t), renderer + ': ' + c.name + ': lost the text ' + JSON.stringify(t));
      assert.equal(html.split(MARK).length - 1, want.length, renderer + ': ' + c.name + ': tables drawn');
      ran += 1;
    }
    assert.ok(ran >= 14, renderer + ' ran only ' + ran + ' cases');
  });
}
