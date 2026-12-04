'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#9837: the project page's "What this room can reach". The page's builder is lifted and run on rows in the shape
   the page's loader makes from the board's answer; one test below pins that the reach words the board can send are the
   ones the page knows. Names only; "connected", never "working", of a stored key. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { scriptOf, lift } = require('./test-support/page');

const PAGE = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');
const SCRIPT = scriptOf(PAGE);
const esc = (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const WORDS = SCRIPT.match(/const PJ_REACH_WORDS = \{[\s\S]*?\n\};/);
assert.ok(WORDS, 'the page no longer has PJ_REACH_WORDS');
const ctx = { esc };
vm.runInNewContext(WORDS[0] + '\n' + lift(SCRIPT, 'pjReachHtml') + '\nthis.pjReachHtml = pjReachHtml; this.WORDS = PJ_REACH_WORDS;', ctx);
const html = (r, current, open) => ctx.pjReachHtml(r, current, open);
const text = (h) => h.replace(/<\/?b>/g, '').replace(/<span>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

const ONE = { project: 'shop', computer: ['GitHub', 'Notion'], unsure: ['Vercel'], members: [
  { name: 'Mira', plugins: 'yes', loads: [], found: ['Figma'] },
  { name: 'Noor', plugins: 'no', why: 'account', loads: ['crm@acme', 'tickets'], found: [] },
  { name: 'Odo', plugins: 'no', why: 'codex', found: [] },
  { name: 'Pia', plugins: 'na', found: [] },
  { name: 'Quin', plugins: 'same', found: [] },
  { name: 'Rui', plugins: 'unknown', found: [] },
] };

test('kosmos#9837: the page names what is connected on this computer and what each member reaches', () => {
  const t = text(html(ONE, 'shop', true));
  assert.match(t, /^What this room can reach Connected on this computer, for every member: GitHub, Notion\. Kosmos cannot tell without asking the service: Vercel\. Connected means a sign-in or key is stored\. Kosmos has not checked that it still works\./);
  assert.match(t, /Mira: the plugins and connectors in your own Claude or Codex app reach it\. Its Claude folder loads no plugin or MCP server\. It has found working: Figma\./);
  assert.match(t, /Noor: the plugins and connectors in your own Claude or Codex app do not reach it \(it runs on a separate account\)\. Its Claude folder loads: crm@acme, tickets\./);
  assert.equal(/Claude account/.test(t.replace(/claude\.ai account/g, '')), false, 'review 1: no member is called a Claude account');
  assert.equal((t.match(/tickets/g) || []).length, 1, 'the card\'s check: one member is named for the connector only it loads');
  assert.match(t, /Odo: .* do not reach it \(Codex keeps them out\)\./);
  assert.match(t, /Pia: it runs on another AI, which does not load your Claude or Codex plugins\./);
  assert.match(t, /Quin: nothing your own Claude or Codex app has is missing for it\./);
  assert.match(t, /Rui: Kosmos could not tell whether your own app plugins reach it\./);
  assert.match(t, /Not listed: a connector you added only in your claude\.ai account, which Kosmos cannot read\. Kosmos connections are added under Settings, Connections; a plugin or connector, in your own Claude or Codex app\.$/);
  // Review 2: what a folder loads that Kosmos does not name is counted, so the member is not read as lacking it.
  const more = text(html({ project: 'shop', computer: [], members: [{ name: 'A', plugins: 'yes', loads: ['tickets'], loadsMore: 2, found: [] }, { name: 'B', plugins: 'yes', loads: [], loadsMore: 1, found: [] }] }, 'shop', true));
  assert.match(more, /A: [^.]*\. Its Claude folder loads: tickets, and 2 more that Kosmos does not name here\./);
  assert.match(more, /B: [^.]*\. Its Claude folder loads 1 that Kosmos does not name here\./);
  assert.equal(/B: [^.]*\. Its Claude folder loads no plugin/.test(more), false);
});

test('kosmos#9837 control: a room where nothing is connected says so, and an unread list says that instead', () => {
  const none = text(html({ project: 'shop', computer: [], members: [{ name: 'Mira', plugins: 'unknown', found: [] }] }, 'shop', true));
  assert.match(none, /Nothing is connected on this computer yet\./);
  assert.equal(/for every member:/.test(none), false);
  // Review 1: a service only a live check could answer for is never "nothing connected".
  const unsure = text(html({ project: 'shop', computer: [], unsure: ['GitHub', 'Vercel'], members: [] }, 'shop', true));
  assert.match(unsure, /Kosmos knows of no stored connection on this computer\. Kosmos cannot tell without asking the service: GitHub, Vercel\./);
  assert.equal(/Nothing is connected/.test(unsure), false);
  const unread = text(html({ project: 'shop', computer: null, members: [] }, 'shop', true));
  assert.match(unread, /Kosmos could not read the connections on this computer just now\./);
  assert.equal(/Nothing is connected/.test(unread), false, 'an unread list was shown as an empty one');
});

test('kosmos#9837: nothing is drawn for another project\'s answer, or with no answer', () => {
  assert.equal(html(ONE, 'other', false), '');
  assert.equal(html(null, 'shop', false), '');
  assert.equal(html(ONE, null, false), '');
});

test('kosmos#9837: the section is closed until opened, and stays as the person left it', () => {
  assert.match(html(ONE, 'shop', false), /^<details><summary>/);
  assert.match(html(ONE, 'shop', true), /^<details open><summary>/);
});

test('kosmos#9837: a name is text, never markup, and a word the page does not know reads as not known', () => {
  for (const word of ['__proto__', 'constructor', 'toString']) {
    assert.match(text(html({ project: 'shop', computer: [], members: [{ name: 'X', plugins: word, found: [] }] }, 'shop', true)), /X: Kosmos could not tell whether your own app plugins reach it\./, word);
  }
  const h = html({ project: 'shop', computer: ['<img src=x onerror=1>'], members: [{ name: '<b>x</b>', plugins: 'brand-new', found: ['<i>y</i>', 7, ''] }] }, 'shop', true);
  assert.equal(/<img|<i>|<b>x/.test(h), false, 'a name reached the page as markup');
  assert.match(text(h), /Kosmos could not tell whether your own app plugins reach it\. It has found working: &lt;i&gt;y&lt;\/i&gt;\./);
});

test('kosmos#9837: the page reads the board\'s own words for a member\'s reach: every word the board can send is known here', () => {
  const rc = require('./engine/roomconnections');
  const sent = [{ reaches: true }, { reaches: false, reason: 'separate-account-folder' }, { reaches: false, reason: 'codex-isolated-runtime' },
    { reaches: null, reason: 'not-applicable' }, { reaches: null, reason: 'no-evidence' }, null].map((r) => rc.pluginsWord(r).plugins);
  assert.deepEqual([...new Set(sent)].sort(), Object.keys(ctx.WORDS).sort(), 'the board and the page name different sets of words');
});

test('kosmos#9837: the page says "connected" of a stored key and never that it works', () => {
  const t = text(html(ONE, 'shop', true));
  assert.equal(/still works\./.test(t), true);
  const working = t.match(/[^.]*working[^.]*\./g) || [];
  assert.equal(working.every((s) => /It has found working: /.test(s)), true, 'the page calls something working that no member found working: ' + working.join(' | '));
});

test('kosmos#9837: the section is in the page, under the members, and painted with the project', () => {
  assert.match(PAGE, /<div id="pj-one-agents" class="pj-members"><\/div>\s*<!--[^>]*kosmos#9837[\s\S]*?-->\s*<div id="pj-reach" class="pjreach"><\/div>/);
  assert.match(lift(SCRIPT, 'paintOneProject'), /typeof pjReachPaint === 'function'\) \{ pjReachPaint\(\); pjReachDue\(\); \}/);
  assert.match(lift(SCRIPT, 'pjReachLoad'), /fetch\('\/api\/project\/' \+ encodeURIComponent\(project\) \+ '\/overview'/);
});
