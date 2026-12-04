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
const CHEV = SCRIPT.match(/const PJ_REACH_CHEV = [^\n]+/);
assert.ok(CHEV, 'the page no longer has PJ_REACH_CHEV');
const ctx = { esc };
vm.runInNewContext(WORDS[0] + '\n' + CHEV[0] + '\n' + lift(SCRIPT, 'pjReachSentence') + '\n' + lift(SCRIPT, 'pjReachHtml')
  + '\nthis.pjReachHtml = pjReachHtml; this.WORDS = PJ_REACH_WORDS;', ctx);
const html = (r, current, open) => ctx.pjReachHtml(r, current, open);
// Each line of the section as text: the summary, each finding, each member, each note.
const lines = (h) => (h.match(/<(summary|p|li)[^>]*>[\s\S]*?<\/\1>/g) || []).map((x) => x.replace(/<svg[\s\S]*?<\/svg>/g, '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim());
const classOf = (h, textStart) => { const m = h.match(new RegExp('<p class="([a-z-]+)">' + textStart)); return m ? m[1] : null; };

const ONE = { project: 'shop', computer: ['GitHub', 'Notion'], unsure: ['Vercel'], members: [
  { name: 'Mira', plugins: 'yes', loads: ['notion', 'linear'], found: ['Figma'] },
  { name: 'Noor', plugins: 'no', why: 'account', loads: [], found: [] },
  { name: 'Odo', plugins: 'no', why: 'codex', found: [] },
  { name: 'Pia', plugins: 'na', found: [] },
  { name: 'Quin', plugins: 'same', loads: ['tickets'], loadsMore: 2, found: [] },
  { name: 'Rui', plugins: 'unknown', found: [] },
  { name: 'Sol', plugins: 'yes', loads: [], loadsMore: 1, found: [] },
] };

test('kosmos#9837: each finding is on its own line, answer first, and the notes come after', () => {
  const h = html(ONE, 'shop', true);
  assert.deepEqual(lines(h), [
    'What this room can reach',
    'Connected for every member: GitHub, Notion',
    'Kosmos could not tell: Vercel',
    'Connected means a sign-in or key is stored. Kosmos has not checked that it still works.',
    'Mira: your Claude and Codex plugins reach it. Loads notion, linear. Found working: Figma.',
    'Noor: your Claude and Codex plugins do not reach it (separate account). Loads no plugin or connector.',
    'Odo: your Claude and Codex plugins do not reach it (Codex keeps them out).',
    'Pia: another AI, which does not load your Claude or Codex plugins.',
    'Quin: nothing in your Claude or Codex app is missing for it. Loads tickets, and 2 more that Kosmos does not name.',
    'Rui: Kosmos could not tell whether the plugins and connectors in your own Claude or Codex app reach it.',
    'Sol: your Claude and Codex plugins reach it. Loads 1 that Kosmos does not name.',
    'Not listed: a connector you added only in your claude.ai account, which Kosmos cannot read. Kosmos connections are added under Settings, Connections; a plugin or connector, in your own Claude or Codex app.',
  ]);
  // Design review: the findings are lines, the caveat and the "Not listed" paragraph are muted notes.
  assert.equal(classOf(h, 'Connected for every member'), 'pjreach-line');
  assert.equal(classOf(h, 'Kosmos could not tell: '), 'pjreach-line');
  assert.equal(classOf(h, 'Connected means'), 'pjreach-note');
  assert.equal(classOf(h, 'Not listed'), 'pjreach-note');
  // The card's check: one member is named for the connector only it loads.
  assert.equal(lines(h).filter((l) => /linear/.test(l)).length, 1);
  // Words: the reader is not told about an "MCP server", and no member is called a Claude account.
  assert.equal(/MCP server/.test(h), false);
  assert.equal(/Claude account/.test(h.replace(/claude\.ai account/g, '')), false);
});

test('kosmos#9837 control: nothing connected says so and carries no caveat; an unsure service is never "nothing"', () => {
  const none = lines(html({ project: 'shop', computer: [], unsure: [], members: [{ name: 'Mira', plugins: 'yes', loads: [], found: [] }] }, 'shop', true));
  assert.equal(none[1], 'Nothing is connected on this computer yet.');
  assert.equal(none.some((l) => /Connected means/.test(l)), false, 'the caveat explains a word about a thing that is not there');
  assert.equal(none.some((l) => /Connected for every member/.test(l)), false);
  // CONTROL: with something connected the caveat is there (so its absence above means something).
  assert.equal(lines(html(ONE, 'shop', true)).some((l) => /^Connected means/.test(l)), true);
  const unsure = lines(html({ project: 'shop', computer: [], unsure: ['GitHub', 'Vercel'], members: [] }, 'shop', true));
  assert.equal(unsure[1], 'Kosmos could not tell: GitHub, Vercel');
  assert.equal(unsure.some((l) => /Nothing is connected/.test(l)), false);
  const unread = lines(html({ project: 'shop', computer: null, unsure: ['GitHub'], members: [] }, 'shop', true));
  assert.equal(unread[1], 'Kosmos could not read the connections on this computer just now.');
  assert.equal(unread.some((l) => /Nothing is connected|could not tell:/.test(l)), false, 'an unread list was shown as an empty or a partial one');
});

test('kosmos#9837: when every member has the same answer it is said once, for all of them', () => {
  const m = (name) => ({ name, plugins: 'unknown', found: [] });
  const three = lines(html({ project: 'shop', computer: [], members: [m('Ada'), m('Basil'), m('Cleo')] }, 'shop', true));
  assert.equal(three.filter((l) => /could not tell whether/.test(l)).length, 1);
  assert.equal(three[2], 'Ada, Basil and Cleo: Kosmos could not tell whether the plugins and connectors in your own Claude or Codex app reach them.');
  const two = lines(html({ project: 'shop', computer: [], members: [m('Ada'), m('Basil')] }, 'shop', true));
  assert.equal(two[2], 'Ada and Basil: Kosmos could not tell whether the plugins and connectors in your own Claude or Codex app reach them.');
  // CONTROL: one member that differs, and each has its own line again; a single member is never "them".
  const mixed = lines(html({ project: 'shop', computer: [], members: [m('Ada'), { name: 'Basil', plugins: 'yes', loads: [], found: [] }] }, 'shop', true));
  assert.equal(mixed.filter((l) => /^(Ada|Basil): /.test(l)).length, 2);
  const one = lines(html({ project: 'shop', computer: [], members: [m('Ada')] }, 'shop', true));
  assert.equal(one[2], 'Ada: Kosmos could not tell whether the plugins and connectors in your own Claude or Codex app reach it.');
});

test('kosmos#9837: nothing is drawn for another project\'s answer, or with no answer', () => {
  assert.equal(html(ONE, 'other', false), '');
  assert.equal(html(null, 'shop', false), '');
  assert.equal(html(ONE, null, false), '');
});

test('kosmos#9837: the section is closed until opened, stays as the person left it, and its line carries the app\'s chevron', () => {
  assert.match(html(ONE, 'shop', false), /^<details><summary><svg class="pjreach-chev" [^>]*aria-hidden="true">/);
  assert.match(html(ONE, 'shop', true), /^<details open><summary>/);
  // The same mark the Settings connection folds draw.
  const theirs = PAGE.match(/<svg class="con-chev"[^>]*>(<path [^>]*\/>)<\/svg>/);
  assert.ok(theirs && html(ONE, 'shop', false).includes(theirs[1]), 'the chevron is not the one the app\'s other closed lines use');
  assert.match(PAGE, /\.pjreach > details > summary \{[^}]*min-height: 44px;[^}]*display: flex;/);
  assert.match(PAGE, /\.pjreach > details\[open\] \.pjreach-chev \{ transform: rotate\(90deg\); \}/);
  // `.panel p` outranks a bare class: the two paragraph styles must be written to win over it.
  assert.match(PAGE, /\n\.panel p\.pjreach-line \{[^}]*font-size: \.8125rem;/);
  assert.match(PAGE, /\n\.panel p\.pjreach-note \{[^}]*font-size: \.75rem;[^}]*color: var\(--label-2\);/);
});

test('kosmos#9837: a name is text, never markup, and a word the page does not know reads as not known', () => {
  for (const word of ['__proto__', 'constructor', 'toString', 'brand-new']) {
    assert.equal(lines(html({ project: 'shop', computer: [], members: [{ name: 'X', plugins: word, found: [] }] }, 'shop', true))[2],
      'X: Kosmos could not tell whether the plugins and connectors in your own Claude or Codex app reach it.', word);
  }
  const h = html({ project: 'shop', computer: ['<img src=x onerror=1>'], members: [{ name: '<b>x</b>', plugins: 'yes', loads: ['<u>z</u>'], found: ['<i>y</i>', 7, ''] }] }, 'shop', true);
  assert.equal(/<img|<i>|<b>x|<u>/.test(h), false, 'a name reached the page as markup');
  assert.match(h, /Loads &lt;u&gt;z&lt;\/u&gt;\. Found working: &lt;i&gt;y&lt;\/i&gt;\./);
});

test('kosmos#9837: every reach word the board can send is one the page knows', () => {
  const rc = require('./engine/roomconnections');
  const sent = [{ reaches: true }, { reaches: false, reason: 'separate-account-folder' }, { reaches: false, reason: 'codex-isolated-runtime' },
    { reaches: null, reason: 'not-applicable' }, { reaches: null, reason: 'no-evidence' }, null].map((r) => rc.pluginsWord(r).plugins);
  assert.deepEqual([...new Set(sent)].sort(), Object.keys(ctx.WORDS).sort(), 'the board and the page name different sets of words');
});

test('kosmos#9837: the page says "connected" of a stored key and never that it works', () => {
  const all = lines(html(ONE, 'shop', true));
  const working = all.filter((l) => /working|works/.test(l));
  assert.equal(working.every((l) => /Found working: |has not checked that it still works/.test(l)), true, working.join(' | '));
});

test('kosmos#9837: the section is in the page, under the members, and painted with the project', () => {
  assert.match(PAGE, /<div id="pj-one-agents" class="pj-members"><\/div>\s*<!--[^>]*kosmos#9837[\s\S]*?-->\s*<div id="pj-reach" class="pjreach"><\/div>/);
  assert.match(lift(SCRIPT, 'paintOneProject'), /typeof pjReachPaint === 'function'\) \{ pjReachPaint\(\); pjReachDue\(\); \}/);
  assert.match(lift(SCRIPT, 'pjReachLoad'), /fetch\('\/api\/project\/' \+ encodeURIComponent\(project\) \+ '\/overview'/);
});
