'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* #718 mobile: the project room on a phone. The geometry and the tap behaviour are measured
   by docs/browser-checks/render-room-msgbox-2806.js (phone, touch and hover arms). This file
   pins SOURCE, not behaviour: that the conversation-first order is written as a DOM move, and
   that the touchscreen rules sit where they must. Whether they work is the browser check's job. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const html = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');
/* Every @media block, found by COUNTING BRACES. A lazy match up to the first "\n}" ran on for
   hundreds of lines past a one-line block (main's `@media (hover: none) { ... }` at the top of
   the page), so a rule moved out of its block still read as inside it. */
function mediaBlocks() {
  // Where CSS comments are, so an "@media" MENTIONED in a comment is not read as a block.
  const comments = [];
  for (let open = html.indexOf('/*'); open !== -1; open = html.indexOf('/*', open + 2)) {
    const close = html.indexOf('*/', open + 2);
    comments.push([open, close < 0 ? html.length : close + 2]);
    if (close < 0) break;
    open = close;
  }
  const inComment = (index) => comments.some(([from, to]) => index >= from && index < to);
  const found = []; const mediaStart = /@media ([^{]+) \{/g; let match;
  while ((match = mediaStart.exec(html))) {
    if (inComment(match.index)) continue;
    let cursor = mediaStart.lastIndex, depth = 1;
    // Count braces in CSS only: skip comments and quoted strings (both hold braces on this page).
    while (depth && cursor < html.length) {
      const char = html[cursor];
      if (char === '/' && html[cursor + 1] === '*') { const close = html.indexOf('*/', cursor + 2); cursor = close < 0 ? html.length : close + 2; continue; }
      if (char === '"' || char === "'") { cursor += 1; while (cursor < html.length && html[cursor] !== char) { if (html[cursor] === '\\') cursor += 1; cursor += 1; } cursor += 1; continue; }
      if (char === '{') depth += 1; else if (char === '}') depth -= 1;
      cursor += 1;
    }
    found.push({ query: match[1].trim(), start: match.index, end: cursor, body: html.slice(mediaStart.lastIndex, cursor - 1) });
    mediaStart.lastIndex = cursor;
  }
  return found;
}
const MEDIA = mediaBlocks();
const blocks = (q) => MEDIA.filter((b) => b.query === '(' + q + ')').map((b) => b.body).join('\n');
const outsideMedia = (q) => { let t = html; MEDIA.filter((b) => b.query === '(' + q + ')').sort((a, b) => b.start - a.start).forEach((b) => { t = t.slice(0, b.start) + t.slice(b.end); }); return t; };

test('on a phone the conversation comes first IN THE DOM, never by CSS order (#1017)', () => {
  // A visual-only reorder splits reading order from tab order; the browser check measures the
  // real DOM order at 375, 800x400 and 834x1194 (render-room-msgbox-2806, phone and tablet arms).
  const phone = blocks('max-width: 30rem');
  assert.match(phone, /#pj-room\.thread \{/, 'the phone block was found (an empty block would make the next line vacuous)');
  // No CSS order on either column, in any rule anywhere on the page.
  assert.doesNotMatch(html, /\.pj(mid|split)\b[^{}]*\{[^}]*\border\s*:/);
  // Grid placement splits reading order the same way; none on either column at phone width.
  assert.doesNotMatch(phone, /\.pj(mid|split)\b[^{}]*\{[^}]*\bgrid-(row|column|area)\s*:/);
  assert.match(html, /function pjPhoneOrder\(\) \{/);
  // The Members/Files column is what moves. The conversation column holds the composer, and
  // moving it would blur the composer (iOS does not restore the keyboard for a scripted focus).
  // Anchored to its branch: a swap of the phone and wide moves must fail here, not only in the browser.
  assert.match(html, /if \(window\.matchMedia\(PJ_PHONE_MQ\)\.matches \|\| tablet\) \{\n    if \(mid\.nextElementSibling !== split\) mid\.after\(split\);\n  \} else if \(mid\.previousElementSibling !== split\) \{\n    grid\.insertBefore\(split, mid\);\n  \}/);
  assert.doesNotMatch(html, /grid\.insertBefore\(mid,|split\.after\(mid\)/);
  assert.match(html, /pjPhoneMq\.addEventListener\('change', pjPhoneOrder\)/);
});

test('an upright tablet moves the room by DOM too: Tasks first, then the conversation (#6107)', () => {
  const q = html.match(/const PJ_TABLET_MQ = '([^']+)';/);
  assert.ok(q, 'PJ_TABLET_MQ is declared');
  // What the query says, not only that the copies agree: a touch screen (a mouse in a tall window keeps the desktop
  // layout) held upright (landscape waits on its own design).
  assert.match(q[1], /\(hover: none\) and \(pointer: coarse\)/, 'the tablet query requires a touch screen');
  assert.match(q[1], /\(orientation: portrait\)/, 'the tablet query requires portrait');
  const tablet = MEDIA.filter((b) => b.query === q[1]).map((b) => b.body).join('\n');
  // The CSS block with the script's exact query holds the room's tablet rules (the swipe row of tasks).
  assert.match(tablet, /#pj-tasklist \{ flex-direction: row;/, 'the room tablet rules live under PJ_TABLET_MQ');
  // The agent cards' tablet block is the same tablet, so it must carry the same query (written three times by value).
  assert.match(tablet, /#grid\.cards \{ grid-template-columns: repeat\(auto-fill, minmax\(min\(100%, 330px\), 1fr\)\);/, 'the card tablet rules live under PJ_TABLET_MQ too');
  // Reading order follows the DOM: the same no-CSS-order rule as the phone, for the tablet block.
  assert.doesNotMatch(tablet, /\border\s*:/);
  // Tasks moves to the front on a tablet and back to the end otherwise; the conversation column never moves.
  assert.match(html, /if \(tablet\) \{ if \(grid\.firstElementChild !== tasks\) grid\.insertBefore\(tasks, grid\.firstElementChild\); \}\n    else if \(grid\.firstElementChild === tasks\) grid\.append\(tasks\);/);
  assert.match(html, /pjTabletMq\.addEventListener\('change', pjPhoneOrder\)/);
  // placeLook can run before the room's const queries exist; it waits on a hoisted var set right after them (a
  // typeof check on a const in its dead zone would still throw).
  assert.match(html, /const PJ_TABLET_MQ = '[^']+';\n(?:\/\/[^\n]*\n)*var PJ_ORDER_READY = true;/);
  assert.match(html, /\n  if \(PJ_ORDER_READY\) pjPhoneOrder\(\);\n\}\nfunction lookToggleClick\(\)/);
  // Not in the consolidated view or the new look, which place Tasks themselves.
  // kosmos#4658: the predicate lives in pjTabletUpright, shared with the sealed-room line above the room (fedOwnPaint).
  assert.match(html, /const tablet = pjTabletUpright\(\);/);
  assert.match(html, /function pjTabletUpright\(\) \{\n  return window\.matchMedia\(PJ_TABLET_MQ\)\.matches && !document\.body\.classList\.contains\('consolidated'\)\n    && document\.documentElement\.dataset\.look !== 'new';\n\}/);
});

test("the script's phone and touch queries are the CSS blocks' exact queries", () => {
  // Duplicated by value (CLAUDE.md #5): if the CSS moves to another width, the DOM move must too.
  const q = (name) => { const m = html.match(new RegExp('const ' + name + " = '([^']+)';")); assert.ok(m, name + ' is declared'); return m[1]; };
  const block = (query) => MEDIA.filter((b) => b.query === query).map((b) => b.body).join('\n');
  assert.match(block(q('PJ_PHONE_MQ')), /#pj-room\.thread \{ padding: 12px 6px;/, 'the room phone rules live under PJ_PHONE_MQ');
  assert.match(block(q('PJ_TOUCH_MQ')), /#pj-room \.msg\.rxn-show \.rxn-quick \{/, 'the room touch rules live under PJ_TOUCH_MQ');
});

test('the link card has no left bar and the same border as the file card beside it', () => {
  const rule = (sel) => { const m = html.match(new RegExp('\\n\\' + sel + ' \\{([^}]*)\\}')); assert.ok(m, sel + ' rule found'); return m[1]; };
  const lpv = rule('.lpv'); const att = rule('.att');
  assert.doesNotMatch(lpv, /border-left/, 'no left accent bar (Josh, 2026-09-24)');
  const border = (r) => (r.match(/border: ([^;]+);/) || [])[1];
  assert.ok(border(lpv) && border(lpv) === border(att), 'lpv ' + border(lpv) + ' vs att ' + border(att));
});

test('on a touchscreen only a tap (or focus) opens the room reaction bar, never sticky hover', () => {
  const t = blocks('hover: none');
  assert.match(t, /#pj-room \.msg\.rxn-show \.rxn-quick \{ opacity: 1; pointer-events: auto; \}/);
  assert.match(t, /#pj-room \.msg:hover:not\(\.rxn-show\) \.rxn-quick:not\(:focus-within\) \{ opacity: 0; pointer-events: none; \}/);
  assert.match(t, /#pj-room \.msg:hover:not\(\.rxn-show\) \.msg-bd,\n  #pj-room \.msg:hover:not\(\.rxn-show\) \.msg-bd::before \{ background-image: none; \}/, 'no sticky hover tint either');
  assert.match(t, /#pj-room \.rxn \{ min-height: var\(--room-tap\); padding: 2px 10px; \}/, 'a reaction pill is thumb-size on ANY touchscreen, landscape phones included');
  assert.match(t, /#pj-room \.rxn-quick \{ gap: 4px; top: auto; bottom: calc\(100% \+ 4px\); \}/, 'the open bar sits wholly above the message, clear of a one-line bubble');
  const lift = t.match(/#pj-room \.msg\.rxn-show \.msg-b, #pj-room \.msg\.rxn-below \.msg-b \{ z-index: (\d+); \}/);
  const comp = html.match(/\n\.pjmid \.composer \{ position: sticky; bottom: 0; z-index: (\d+);/);
  assert.ok(lift && comp, 'the open-row lift and the sticky composer rule are both found');
  assert.ok(Number(lift[1]) >= 1 && Number(lift[1]) < Number(comp[1]), 'the open row is above its neighbours (z auto) but under the sticky composer: ' + lift[1] + ' vs ' + comp[1]);
  assert.match(t, /\.pjmid #pj-post-mirror \.pj-mirror-in \{ font-size: max\(16px, 1rem\); \}/, 'the composer\'s @mention mirror matches the composer (16px through the project page\'s one field rule)');
  assert.match(t, /#pj-room \.msg\.rxn-below \.rxn-quick \{ bottom: auto; top: calc\(100% \+ 4px\); \}/, 'and below it where the thread top would cut it');
  assert.match(html, /document\.addEventListener\('pointerdown', \(e\) => \{\n  if \(!RXN_SHOW_POST\) return;[^\n]*\n  const room = document\.getElementById\('pj-room'\);/, 'outside taps close on pointerdown (iOS sends no click to a document listener for plain content)');
  assert.match(t, /#pj-room \.msg:not\(\.you\) \.rxn-quick \{ right: auto; left: 0; \}/, 'an agent bar starts at its bubble, not past the thread edge');
  // #718: the DM's open row, likewise, above its neighbours but under the DM's sticky composer bar.
  const dmLift = t.match(/#d-dmthread \.msg\.rxn-show \.msg-b, #d-dmthread \.msg\.rxn-below \.msg-b \{ z-index: (\d+); \}/);
  const dmBar = html.match(/#d-talk-box \.dmbar \{ position: sticky; bottom: 0; z-index: (\d+); \}/);
  assert.ok(dmLift && dmBar, 'the DM open-row lift and the DM sticky composer rule are both found');
  assert.ok(Number(dmLift[1]) >= 1 && Number(dmLift[1]) < Number(dmBar[1]), 'DM lift ' + dmLift[1] + ' vs DM composer ' + dmBar[1]);
});

test('the tap listener is registered before the data-open-agent one, which must stay last', () => {
  const tap = html.indexOf("if (e.target.closest('.rxn-pick, .rxn, .rxn-reply, .rxn-free, .rxn-dots')) { pjRxnClose(); return; }");   // #3745: Reply closes it too; #6949: and Free; kosmos#7614: and "...", which took the copy buttons' place
  // The data-open-agent listener itself (its code, not the comment above it).
  const last = html.indexOf("const t = e.target && e.target.closest ? e.target.closest('[data-open-agent]') : null;");
  assert.ok(tap > 0 && last > 0 && tap < last, 'tap listener at ' + tap + ', last listener at ' + last);
  // #718: the handler is now a named function registered on both threads, so the line above only finds
  // its body; the REGISTRATION below is the assertion that carries the ordering.
  const reg = html.indexOf("for (const id of rxnHosts()) document.getElementById(id).addEventListener('click', pjRxnTap);");
  assert.ok(reg > 0 && reg < last, 'tap registration at ' + reg + ', last listener at ' + last);
});

test("your own bubble's room cap repeats the base bubble cap (78ch), pinned", () => {
  const base = html.match(/\n\.msg-bd \{ [^}]*max-width: ([\d.]+ch);/);
  const room = html.match(/#pj-room \.msg\.you \.msg-bd \{ max-width: min\(([\d.]+ch), 100%\); \}/);
  assert.ok(base && room, 'both rules found');
  assert.equal(room[1], base[1]);
});

test('the projects row fits an iPhone SE: Add Project at its narrowest, the sort and toggle may wrap', () => {
  // The harness (overflow) and the 2806 phone arm (no overlap, whole sort label) are the behaviour
  // checks; this pins the rules so they cannot quietly go.
  const phone = blocks('max-width: 30rem');
  assert.match(phone, /#pj-list-view \.statsrow \{ grid-template-columns: min-content minmax\(0, 1fr\); \}/);
  assert.match(phone, /#pj-list-view \.statsrow > \.viewctl \{ min-width: 0; width: 100%; justify-content: flex-end; flex-wrap: wrap; gap: 8px; \}/);
  assert.match(phone, /#pj-list-view \.sortctl \{ flex: 0 0 auto; \}/, 'the sort never shrinks below its label');
  assert.match(phone, /#pj-list-view \.viewctl > \.viewtoggle \{ flex: 0 0 auto; \}/, 'nor the toggle below its buttons');
  const mq = html.match(/const PJ_PHONE_MQ = '\(max-width: ([\d.]+rem)\)';/)[1];
  const rowBlock = html.match(/@media \(max-width: ([\d.]+rem)\) \{\n(?:  \/\*[^\n]*\*\/\n)?  #pj-list-view \.statsrow/);
  assert.ok(rowBlock, 'the projects-row block moved; re-anchor');
  assert.equal(rowBlock[1], mq);
});

test('the pinned bar keeps the same gap from its edge as the CSS bar does from its message', () => {
  const js = html.match(/const RXN_BAR_GAP_PX = (\d+);/);
  const css = blocks('hover: none').match(/#pj-room \.rxn-quick \{ gap: 4px; top: auto; bottom: calc\(100% \+ (\d+)px\); \}/);
  assert.ok(js && css, 'both found');
  assert.equal(js[1], css[1]);
});

test('every field on the project page and its Tasks and members dialogs is 16px on a touchscreen only', () => {
  // The behaviour is swept in the browser (render-room-msgbox-2806, phone arm); this pins that
  // the rule stays inside the touch query, so a mouse layout is unchanged.
  const t = blocks('hover: none');
  const field = 'input:not\\(\\[type=checkbox\\]\\):not\\(\\[type=radio\\]\\), select, textarea';
  const rule = new RegExp(':is\\(#pj-list-view, #pj-one-view, #pj-task-view, #pj-docs-view, #pj-settings-view, #pj-add-view\\) :is\\(' + field + '\\),\\n  #nt-modal :is\\(' + field + '\\), #am-modal :is\\(' + field + '\\) \\{ font-size: max\\(16px, 1rem\\); \\}');
  assert.match(t, rule, 'the project page\'s own views (not all of #panel-projects: the one-screen layout puts Settings and Tasks inside it)');
  assert.doesNotMatch(outsideMedia('hover: none'), /#pj-add-view\) :is\(input:not/, 'never outside the touch query');
  // One rule, scoped: no unscoped class that reaches other screens (Settings uses .tk-inp).
  assert.doesNotMatch(t, /(^|[\s,])\.tk-inp\s*[,{]/m, '.tk-inp is not raised app-wide');
});

test('the media-block reader is sound: real blocks only, none overlapping, each closed inside its own <style>', () => {
  const junk = MEDIA.filter((b) => /\n|\*\//.test(b.query)).map((b) => b.query.slice(0, 60));
  assert.deepEqual(junk, [], 'a "query" spanning lines or a comment end is prose, not a block');
  for (let i = 1; i < MEDIA.length; i += 1) assert.ok(MEDIA[i].start >= MEDIA[i - 1].end, 'blocks overlap at ' + MEDIA[i].start);
  // Every block closes, and closes inside its own <style> element (a reader that ran past the
  // block's end would cross the </style>). Nested @media (dark mode inside a block) is valid CSS.
  const bad = MEDIA.filter((b) => { const close = html.indexOf('</style>', b.start); return close < 0 || b.end > close; }).map((b) => b.query);
  assert.deepEqual(bad, [], 'a block ran past its own </style>');
  assert.ok(MEDIA.some((b) => b.query === '(hover: none)' && !b.body.includes('\n')), 'the one-line touch block (the case that fooled the old reader) is read as its own block');
});

test('the 16px rule and the textarea line-height rule name the same places, and the line height is only for .tk-inp', () => {
  // Two copies of one list: a place added to one and not the other would go unnoticed.
  const t = blocks('hover: none');
  const fontViews = (t.match(/:is\((#pj-list-view[^)]*)\) :is\(input:not/) || [])[1];
  const lineViews = (t.match(/:is\((#pj-list-view[^)]*)\) textarea\.tk-inp \{ line-height: 1\.35; \}/) || [])[1];
  assert.ok(fontViews && lineViews, 'both rules found');
  const dialogs = [...t.matchAll(/(#[\w-]+) :is\(input:not\(\[type=checkbox\]\)/g)].map((m) => m[1]);
  assert.deepEqual(lineViews.split(', '), [...fontViews.split(', '), ...dialogs]);
  // The composer is a textarea in #pj-one-view: an unqualified textarea rule would change its line
  // height away from its mirror's (measured 21.6 vs 24px, the round 28 blocker).
  assert.doesNotMatch(t, /#pj-add-view, #nt-modal, #am-modal\) textarea \{/);
});
