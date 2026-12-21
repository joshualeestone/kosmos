'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * #520: the consolidated view. #2618 removed the in-tab Settings > Styles picker
 * (tiles + Activate), so the header one-press flipper (data-layout-switch) is now the
 * layout control; the first test asserts the picker's absence. What this still pins:
 * the page writes data-layout only from what the engine answered
 * (never from a click alone); the mode exists at 960px and up, with both
 * rails auto-folding below 1280px rather than the view dropping straight
 * to tabs (2026-08-25, Josh: "thats perfect, lets try that"); and the
 * consolidated CSS never removes the board's grid or list from the page, it
 * re-lays them. The fold-first behavior itself is pinned in
 * web.consolidated-breakpoint.test.js.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const PAGE = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');
const SCRIPT = PAGE.slice(PAGE.lastIndexOf('<script>'));

/* ⚠️ THE "IS IT STYLED AWAY" GUARDS MUST READ DECLARATIONS, NOT PROSE.
   They are `doesNotMatch` on the raw block, so they fire on any occurrence of a
   slot's id -- including one inside a COMMENT. That is not hypothetical: a
   comment added beside the .apphead override, explaining that those very slots
   are what the override protects, turned both guards red while the CSS was
   correct. A guard that a correct explanation can break teaches people to stop
   explaining, which is the opposite of what it is for.
   🔑 Stripping comments is what makes the assertion mean what its message says.
   The positive control below proves the strip did not also remove the guard's
   teeth: a planted `display: none` on a real slot must still be caught. */
const stripCssComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');
/* ⚠️ Declared HERE, above every use. It previously sat 61 lines below its
   first caller and worked only because node:test defers test callbacks past
   module evaluation -- a describe wrapper or an only-run would have put it in
   the temporal dead zone. */

/* The guard's regex, declared ONCE and shared by the assertion and its control,
   so the two cannot drift into testing different things -- which is exactly what
   happened when the control carried a paraphrase of it.
   ⚠️ And declared HERE for the same reason as the helper above: putting it
   beside the control left it in the temporal dead zone for the assertion that
   runs first. Same bug, one variable over, inside the fix for it. */
const GUARD = /(?:#pj-room|#pj-room-search|\.composer)(?:(?!scrollbar)[^{])*\{[^}]*display: none/;

test('#2618: the in-tab layout picker and the Styles tab are gone; the header flipper is the surviving control', () => {
  // The Settings > Styles tab (its layout tiles + Activate + the theme select) was
  // removed entirely. What replaced the in-tab tiles is the header one-press flipper
  // (data-layout-switch, #2154), which stays. The saved layout is still applied on
  // load by paintStyles. Absence assertions so a silent re-add is caught.
  assert.equal(PAGE.indexOf('id="s-sec-styles"'), -1, 'the Styles section is gone');
  assert.equal((PAGE.match(/data-layout-pick="/g) || []).length, 0, 'the in-tab layout tiles are gone');
  assert.doesNotMatch(SCRIPT, /getElementById\('layout-activate'\)/, 'the (unguarded) layout-activate handler is gone');
  assert.doesNotMatch(SCRIPT, /getElementById\('style-theme'\)\.addEventListener/, 'the theme-select change handler is gone');
  // The header flipper survives, still wired to applyLayout over /api/style.
  assert.ok((PAGE.match(/data-layout-switch="/g) || []).length >= 2, 'the header flipper (two segments) survives');
  assert.match(SCRIPT, /STYLE_LAYOUT = r\.layout === 'consolidated' \? 'consolidated' : 'tabs';\s*applyLayout\(deviceLayout\(STYLE_LAYOUT\), apply\);/, 'paintStyles still applies the saved layout on load (through the #6107 per-device rule)');
});

test('the root attribute is written from the engine\'s answer, and a click only asks the engine (off a sideways tablet, #6107)', () => {
  const fn = SCRIPT.slice(SCRIPT.indexOf('function applyLayout('), SCRIPT.indexOf('function applyStyle('));
  assert.match(fn, /document\.documentElement\.setAttribute\('data-layout', want\)/);
  assert.match(fn, /const want = layout === 'consolidated' \? 'consolidated' : 'tabs'/, 'anything but consolidated is the tabs');
  const click = fn.slice(fn.indexOf("addEventListener('click'"));
  assert.match(click, /fetch\('\/api\/style', \{ method: 'PUT'/);
  // #2618: with the in-tab Activate handler removed, the first click handler in this
  // range is the header flipper (data-layout-switch), which applies the engine's answer
  // and falls back to the pressed segment.
  assert.match(click, /applyLayout\(\(r && r\.layout\) \|\| want, true\)/, 'the header flipper applies via applyLayout (engine answer, falling back to the pressed segment)');
  assert.doesNotMatch(click, /setAttribute\('data-layout'/, 'the click writes the root attribute directly');
  assert.match(SCRIPT, /applyLayout\(deviceLayout\(STYLE_LAYOUT\), apply\);/, 'paintStyles does not carry the layout');
});

test('#6107: a sideways tablet still gets its layout when the board read fails, and keeps a press storage refused', () => {
  // A failed /api/style read on a sideways touch tablet applies the device rule (tabs as the board's answer), so it
  // does not stay on the tabbed boot paint.
  assert.match(SCRIPT, /if \(!r && ticket === STYLE_REQ && tabletLandscape\(\)\) \{ applyLayout\(deviceLayout\('tabs'\), apply\); return; \}/, 'the failed-read branch for a sideways tablet is gone');
  // The press is kept in memory before the storage write, so a refused write still keeps it for the session...
  assert.match(SCRIPT, /TABLET_LAYOUT_MINE = want;\s*try \{ localStorage\.setItem\(TABLET_LAYOUT_KEY, want\); \} catch/, 'the tablet press is no longer kept when storage refuses it');
  // ...and deviceLayout reads that session choice first.
  const dl = SCRIPT.slice(SCRIPT.indexOf('function deviceLayout('), SCRIPT.indexOf('function deviceLayout(') + 600);
  assert.match(dl, /let mine = TABLET_LAYOUT_MINE;/, 'deviceLayout no longer prefers this session\'s press');
});

test('the mode is gated on width and on the two tabs it merges; Settings stays a whole page', () => {
  assert.match(SCRIPT, /const CONSOLIDATED_MIN_WIDTH = 960;/, 'the floor moved or lost its name');
  assert.match(SCRIPT, /const CONSOLIDATED_FOLD_WIDTH = 1280;/, 'the auto-fold width moved or lost its name');
  assert.match(SCRIPT, /window\.innerWidth >= CONSOLIDATED_MIN_WIDTH/);
  // Window bumped 4000 -> 4600: #1615 grew showTab with two syncPlusChrome() calls
  // + their comments (Plus blue-skin teardown) ahead of the `const cons` line; 4600 -> 4800 for kosmos#11618's
  // one-line clear at the top of showTab.
  const st = SCRIPT.slice(SCRIPT.indexOf('function showTab('), SCRIPT.indexOf('function showTab(') + 4800);
  assert.match(st, /const cons = layoutConsolidated\(\) && \(tab === 'agents' \|\| tab === 'projects'\)/);
  assert.match(st, /document\.body\.classList\.toggle\('consolidated', cons\)/);
  assert.match(PAGE, /@media \(min-width: 960px\) \{\s*html\[data-layout="consolidated"\] body\.consolidated \{ display: grid/);
});

test('the consolidated CSS re-lays the board list and the projects panel; it hides nothing a person needs', () => {
  // #2618: the old `css` sanity-slice ended on `.laytiles {`, which was removed with the
  // Styles tab. The real coverage is the @media block below (its own anchor is the
  // tripwire if the region moves), so the vestigial length check is dropped.
  /* The whole media block, to its closing brace, so an added rule can never
     push the ones asserted on out of the window. */
  const start = PAGE.indexOf('@media (min-width: 960px) {\n  html[data-layout="consolidated"]');
  const block = PAGE.slice(start, PAGE.indexOf('\n}\n', start) + 3);
  assert.match(block, /> #alist \{ grid-column: 1/);
  assert.match(block, /> #panel-projects \{ grid-column: 2/);
  /* #980 note: the tempered selector part ((?!scrollbar)[^{])* keeps this
     guard from tripping on `::-webkit-scrollbar { display: none }` -- a
     hidden scrollbar TRACK on the composer's textarea is a #980 ask, not
     the composer being hidden. The guard still catches the real thing:
     any of these elements themselves carrying display: none. */
  assert.doesNotMatch(stripCssComments(block), GUARD, 'the room, its search or its composer is hidden in the consolidated view');
  /* ⚠️ THE CONTROL RUNS THE GUARD'S OWN REGEX, not a similar one. A first
     version asserted `/\.composer[^{]*\{[^}]*display: none/`, which never
     exercised the tempered `(?!scrollbar)` part and never touched the two id
     alternatives -- so mis-tightening the temper would blind the guard while
     this control stayed green, still reporting that it could catch a real
     display:none. A control that tests a paraphrase of the guard is not a
     control. */
  for (const planted of ['.composer { display: none; }', '#pj-room { display: none; }', '#pj-room-search { display: none; }']) {
    assert.match(stripCssComments('a{}\n  ' + planted), GUARD,
      `control: the guard no longer catches a real display:none on ${planted.split(' ')[0]}`);
  }
  assert.doesNotMatch(stripCssComments('/* .composer display: none in prose */'), GUARD,
    'control: a comment naming the composer can redden the guard again');
});

// #2618: the "no em dash in what a person reads" test anchored on id="layout-field"
// (the removed in-tab picker), so after the removal its slice was empty (PAGE.indexOf
// returns -1) and it tested nothing -- a vacuous green. Removed rather than left in
// place; no live coverage is lost, because the region it checked no longer exists.

test('piece two: the rail heads exist once, hidden until the mode, with a + on the board\'s own actions and a fold per rail', () => {
  assert.equal((PAGE.match(/id="rail-agents"/g) || []).length, 1);
  assert.equal((PAGE.match(/id="rail-projects"/g) || []).length, 1);
  assert.match(PAGE, /<div class="railhead" id="rail-agents" hidden>/);
  assert.match(PAGE, /<div class="railhead" id="rail-projects" hidden>/);
  assert.match(SCRIPT, /getElementById\('rail-agents'\)\.hidden = !cons/);
  // #3387: the agents rail + is conditional -- it adds an existing agent while a project's
  // members are grouped at the top (AGENTS_GROUPED), and is the board's own New agent otherwise.
  // kosmos#4649: while grouped it goes through pjAddPlus, which opens the Members "+" menu when the
  // federation gate is "show" and openAddMemberModal directly otherwise.
  assert.match(SCRIPT, /getElementById\('rail-agents-new'\)\.addEventListener\('click', \(e\) => \{\s*(\/\/[^\n]*\n\s*)?if \(AGENTS_GROUPED\) \{ pjAddPlus\(e\.currentTarget, openAddMemberModal\); return; \}\s*document\.getElementById\('new-agent'\)\.click\(\);\s*\}\)/, 'the agents rail + adds an existing agent when grouped, else the board\'s own New agent');
  assert.match(SCRIPT, /getElementById\('rail-projects-new'\)\.addEventListener\('click', \(\) => document\.getElementById\('pj-new'\)\.click\(\)\)/, 'the rail + is not the list\'s own New project');
  assert.match(SCRIPT, /sessionStorage\.getItem\('rail-fold-' \+ k\)/, 'a fold is not per session');
  assert.match(PAGE, /body\.consolidated\.fold-a \{ grid-template-columns: 48px/);
  /* #3126 (Josh, 6.68): the fold-p (folded-projects) CSS assertions were removed
     with the collapse control - the projects column is no longer collapsible, so
     #panel-projects never enters the 48px folded state and #pj-list is never
     hidden by a fold. The agents fold (fold-a, above) is unchanged. */
});

test('piece three: the person\'s row is retired in the consolidated view (#3051 moved the person up to the top-right user menu); the markup is kept but hidden, and paintYou still paints it', () => {
  /* #3051 (Josh, 0.6.63 for 6.65): the person moves from the bottom-left rail up to the
     top-right user menu (#userpop), which the one full-width header carries in every view
     since #2282. So the rail's bottom-left person -> Settings slot is retired (display:none
     in the consolidated view); the markup is kept (not deleted) so the shared paintRailMe and
     the document-level theme handler stay trivially correct. rail-me-go no longer clicks the
     (now-removed) Settings tab -- it routes to the panel directly. */
  assert.equal((PAGE.match(/id="rail-me"/g) || []).length, 1);
  assert.match(PAGE, /<div class="railme" id="rail-me" hidden>/);
  const row = PAGE.slice(PAGE.indexOf('id="rail-me"'), PAGE.indexOf('id="rail-me"') + 2500);
  assert.equal((row.match(/data-theme-set="(light|dark)"/g) || []).length, 2, 'the row does not carry the two theme buttons the document handler serves');
  assert.match(SCRIPT, /getElementById\('rail-me'\)\.hidden = !cons/);
  /* #3051: the Settings tab is gone, so nothing may still query it (rail-me-go and the new
     user menu both route via showTab('settings') / openConsolidatedSettings instead). */
  assert.doesNotMatch(SCRIPT, /querySelector\('\.tab\[data-tab="settings"\]'\)/, 'the removed Settings tab is still being queried somewhere');
  /* #3051: the rail person row is display:none in the consolidated view (retired, moved up). */
  assert.match(PAGE, /html\[data-layout="consolidated"\] body\.consolidated > #rail-me \{ display: none; \}/, 'the rail person row is not retired in the consolidated view (#3051)');
  /* #3051: the person -> Settings affordance is now the top-right user menu's Settings link. */
  assert.match(PAGE, /id="userpop-settings"/, 'the user menu Settings link (the new person -> Settings affordance) is missing');
  assert.match(SCRIPT, /function paintRailMe\(\)/);
  assert.match(SCRIPT, /paintRailMe\(\);\n  if \(!face\) return;/, 'paintYou no longer paints the row');
});

test('piece four: the row draws its ring only with a known memory and its warning only on needs-you, and both are hidden outside the mode', () => {
  const fn = SCRIPT.slice(SCRIPT.indexOf('function lrowRing('), SCRIPT.indexOf('function lrow('));
  assert.match(fn, /if \(pct === null\) return '';/, 'a ring is drawn for an unknown memory');
  assert.match(fn, /class="gf \$\{band\}"/, 'the ring does not use the gauge\'s own band classes');
  assert.match(SCRIPT, /\$\{av\}\$\{lrowRing\(a\)\}\$\{m\.st === 'attn' \? LROW_WARN : ''\}/, 'the warning is not gated on the needs-you state');
  /* #4823: the stopped row's .lav holds only the avatar and the phone's grey dot (.lpres off), never a ring. */
  assert.match(SCRIPT, /<div class="lav">\$\{off\}<span class="pres lpres off" aria-hidden="true"><\/span><\/div>/, 'a stopped row reads a memory the route does not emit for it');
  assert.match(PAGE, /\.lav \.lring, \.lav \.lwarn, \.lav \.lreach \{ display: none; \}/, 'the ring, warning or cannot-reach badge shows in the tabs\' list layout');
  assert.match(PAGE, /body\.consolidated \.lrow > \.lav > \.lwarn \{ display: block/);
});



test('piece five: the consolidated header stays as a top bar (#2282), keeps its notice slots, and the rails go flat', () => {
  const start = PAGE.indexOf('@media (min-width: 960px) {\n  html[data-layout="consolidated"]');
  const block = PAGE.slice(start, PAGE.indexOf('\n}\n', start) + 3);
  const decls = stripCssComments(block);
  /* #2282 (Josh 0.6.36; Mona's mock): the header no longer FOLDS AWAY in the
     consolidated view -- it stays a real full-width top bar (K mark + Kosmos switcher
     on the left, appearance + view-toggle on the right), so the top reads the same on
     every view. Only the h1 (the visually-hidden title) is hidden. The center tabs were
     hidden too until #4345 (Josh, 2026-09-28): they now stay and load into the display
     column, so nothing may hide them here. The top-right .headright controls are
     NOT hidden -- they are what USED to drift into the side rail. The RENDERED result
     is verified by render-tophead-consolidated-2282.js; here we pin the CSS rule. */
  /* #2624: the consolidated header rule states no display of its own, so it keeps the tab view's grid
     (.apphead header, 1fr auto 1fr) and the center tabs sit on the same pixels in both views. It used flex
     space-between, which moved them. A display here (flex, or none) is the regression either way. */
  const hdr = decls.match(/> \.apphead header \{([^}]*)\}/);
  assert.ok(hdr, 'the consolidated header rule is gone (#2282 keeps the header as a top bar)');
  assert.doesNotMatch(hdr[1], /\bdisplay\s*:/, 'the consolidated header sets its own display again (#2624: it keeps the tab view\'s grid)');
  assert.match(PAGE, /\.apphead header \{ display: grid; grid-template-columns: 1fr auto 1fr;/, 'the tab view\'s header grid, which the consolidated header keeps, is gone');
  assert.match(block, /> \.apphead h1 \{ display: none; \}/, 'the consolidated view no longer hides the h1 (#2282)');
  assert.doesNotMatch(decls, /> \.apphead[^{]*\.tabs\b[^{]*\{[^}]*display:\s*none/, 'the consolidated view hides the center tabs again (#4345: they stay and load into the display column)');
  assert.doesNotMatch(decls, /> \.apphead \.headright[ ,][^{]*\{[^}]*display: none/, 'the consolidated view still hides the top-right controls -- #2282 keeps them in the header instead of folding them to the rail');
  assert.doesNotMatch(decls, /> \.apphead \{[^}]*display: none/, 'the whole header is hidden, and with it the update and offline notices');
  /* ⚠️ THIS USED TO FORBID MENTIONING A SLOT AT ALL, which is a proxy for the
     real property: a slot must not be styled AWAY. kosmos#1188 moved the
     header's bottom margin onto the slots (so the gap appears only when a notice
     is actually on screen), which mentions them for a reason that is the
     opposite of hiding. Now it forbids the hiding itself. */
  for (const slot of ['#utoast-slot', '#uoffline-slot']) {   // #3955 removed #unote-slot and #unews-slot
    const rules = decls.match(new RegExp('[^{}]*' + slot + '[^{}]*\\{[^}]*\\}', 'g')) || [];
    for (const r of rules) {
      assert.doesNotMatch(r, /display:\s*none|visibility:\s*hidden/, 'a notice slot is styled away: ' + r.trim());
    }
  }
  // CONTROL: the strip must not have disarmed the check.
  assert.match(stripCssComments('/* #utoast-slot is fine */\n  #utoast-slot { display: none; }'), /#utoast-slot/,
    'stripCssComments removed a real declaration, so the two guards above can no longer catch a styled-away slot');
  assert.doesNotMatch(stripCssComments('/* mentions #utoast-slot in prose only */'), /#utoast-slot/,
    'stripCssComments no longer strips comments, so a comment naming a slot will fail the guards again');
  /* 🛑 THE K MARK IS GONE (kosmos#1188). Josh, 2026-08-27: "I want to get rid of
     the K icon in the top left corner." Its markup/painter/handler were removed
     then, and it does not return. */
  assert.doesNotMatch(PAGE, /class="railk"|id="rail-k"|rail-k-img/, 'the K mark came back to the rail head');
  /* #2850 (Josh, 2026-09-11, 0.6.57 review): the rail-head controls SWAPPED from
     the 2026-08-27 arrangement. The fold arrow now sits INSIDE .lead before the
     name (collapse-on-the-left), and the + (New agent / New project) sits out in
     .railacts on the FAR RIGHT. This matches the tab-view grammar and lines the
     collapse control up flush-left with the avatars below. These asserts lock the
     new order so a regression back to +-in-.lead is caught. */
  assert.match(PAGE, /<span class="lead"><button class="fold" type="button" id="rail-agents-fold"[^>]*>&lsaquo;<\/button><span class="railname">Agents<\/span><\/span>/,
    'the agents fold arrow is not inside .lead beside the name (collapse-on-the-left)');
  /* #3126 (Josh, 6.68): the projects column is not collapsible, so its fold arrow
     was removed; the head now holds only the name, kept aligned with the agents
     head by a CSS inset (asserted below). */
  assert.doesNotMatch(PAGE, /id="rail-projects-fold"/,
    'the projects fold control must be gone - the column is not collapsible (#3126)');
  /* The head holds only the name: no fold control (#3126) and no Tasks pill (#4595); the + stays
     alone in .railacts (next assertion). */
  assert.match(PAGE, /<span class="lead"><span class="railname">Projects<\/span><\/span>/,
    'the projects head should hold only the name (#3126 took the fold control out, #4595 the Tasks pill)');
  assert.match(PAGE, /#rail-projects \.lead \{ padding-left: 29px; \}/,
    'the projects head keeps the fold-button inset so "Projects" stays aligned with "Agents" (#3126)');
  assert.match(PAGE, /<span class="railacts">\s*<button class="fold plus" type="button" id="rail-agents-new"[^>]*>\+<\/button>\s*<\/span>/,
    'the agents + is not out in .railacts on the far right');
  assert.match(PAGE, /<span class="railacts">\s*<button class="fold plus" type="button" id="rail-projects-new"[^>]*>\+<\/button>\s*<\/span>/,
    'the projects + is not out in .railacts on the far right');
  /* #3187 (Josh 6.70): the consolidated .lrow no longer strips its ground
     (background: none removed) -- status is a grey/green/red wash now, so the
     base .lrow washes must show through the rail. The rounded borderless look
     (border 0, box-shadow none, radius, padding) is unchanged. */
  assert.match(block, /body\.consolidated \.lrow \{ border: 0; box-shadow: none; border-radius: 9px; padding: 6px 6px; \}/);
  assert.doesNotMatch(block, /body\.consolidated \.lrow \{[^}]*background: none/,
    'the consolidated rail row must NOT strip its ground -- #3187 shows the status wash there');
});

test('piece six: the board notice bars do not sit over the consolidated grid', () => {
  const start = PAGE.indexOf('@media (min-width: 960px) {\n  html[data-layout="consolidated"]');
  const block = PAGE.slice(start, PAGE.indexOf('\n}\n', start) + 3);
  /* #3048: the found/scan discovery bars were removed from the home, so the
     consolidated-hide list no longer names them; removed-wrap (the board-management
     chrome kept for the tab view) must still be hidden. #6714: the restart bar is
     gone; its notice floats in the header's notice stack, which is where notices
     go in the consolidated view too, so it is not on this list. */
  assert.match(block, /> #removed-wrap \{ display: none; \}/, 'the removed bar still stacks over the grid');
  assert.doesNotMatch(PAGE, /id="restart-wrap"/, '#6714: the full-width restart bar is back');
  assert.doesNotMatch(block, /> #found-wrap|> #scan-wrap|> #found-scan-trigger/, '#3048: the removed discovery bars must be gone from the consolidated-hide list');
  /* #3955: the news line (#newsbar, #unews-slot) is gone; the "Kosmos has been updated" window
     replaced it, so there is no longer a line here to guard against being hidden. */
});

/**
 * ⚠️ SUPERSEDES the old "project cards go flat" half of piece six, above.
 * That assertion pinned a citation nobody had checked: the comment claimed
 * the flat, borderless treatment matched "the mock", but the real mock
 * (installkosmos.com/consolidated-mock, screenshotted and read from its
 * own source 2026-08-25) draws Tasks/Members/Files as white, bordered,
 * rounded cards on a tinted column background -- the opposite of flat.
 * See web.consolidated-match-mock.test.js for the corrected behavior and
 * the full account of the citation error.
 */

test('piece seven: the projects panel drops its box padding in the consolidated view, so the title sits flush with the rail top', () => {
  const start = PAGE.indexOf('@media (min-width: 960px) {\n  html[data-layout="consolidated"]');
  const block = PAGE.slice(start, PAGE.indexOf('\n}\n', start) + 3);
  assert.match(block, /> #panel-projects \{ padding: 0; border: 0; background: none;/, 'the projects panel keeps its box padding, which sits the title below the agents rail');
  assert.match(block, /body\.consolidated \.pjhead \{ margin-bottom: 10px; padding: 0; \}/);
});

test('piece eight: the member rows go flat in the consolidated view, not boxed', () => {
  const start = PAGE.indexOf('@media (min-width: 960px) {\n  html[data-layout="consolidated"]');
  const block = PAGE.slice(start, PAGE.indexOf('\n}\n', start) + 3);
  assert.match(block, /body\.consolidated \.pj-member \{ border: 0; padding: 6px 8px;/, 'the member rows keep their box border in the consolidated view');
  assert.match(block, /body\.consolidated \.pj-member:hover \{ background: var\(--k-surface\); \}/);
});

test('piece nine, then #761 (2026-08-25): the project head moves into the conversation header in EVERY layout now, not only consolidated', () => {
  const src = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');
  // The move is a function called from the layout switch, so both boot and a click take the same path.
  assert.match(src, /document\.documentElement\.setAttribute\('data-layout', want\);\n  placeProjectHead\(\);/);
  const fn = src.match(/function placeProjectHead\(\) \{[\s\S]*?\n\}/);
  assert.ok(fn, 'placeProjectHead is defined');
  assert.match(fn[0], /mid\.insertBefore\(head, mid\.firstChild\)/, 'the head goes first in the conversation header');
  // Josh, 2026-08-25 10:12 CDT, asked for the tab view to match: there is no
  // "move it back for tabs" branch left to test for. If one reappears here
  // it is a regression of that request, not a restored feature.
  assert.doesNotMatch(fn[0], /grid\.parentElement\.insertBefore/, 'the tabs-only un-merge branch should not have returned');
  // Exercised, not just read: a bare DOM stand-in runs the merge, twice, and
  // from both starting positions (never-merged, and already-merged).
  const mk = (children = []) => { const n = { children: [...children], parentElement: null, get firstChild() { return this.children[0] || null; },
    insertBefore(node, before) { if (node.parentElement) node.parentElement.children = node.parentElement.children.filter((c) => c !== node); node.parentElement = this; const i = before ? this.children.indexOf(before) : -1; if (i < 0) this.children.push(node); else this.children.splice(i, 0, node); } }; children.forEach((c) => { c.parentElement = n; }); return n; };
  const head = mk(); const dlab = mk(); const mid = mk([dlab]); const grid = mk(); mk([head, grid]);
  const document = { querySelector: (sel) => ({ '#pj-one-view .pjhead': head, '#pj-one-view .pjmidhead': mid })[sel] };
  // eslint-disable-next-line no-new-func
  const place = new Function('document', fn[0] + '\nreturn placeProjectHead;')(document);
  place();
  assert.equal(head.parentElement, mid); assert.equal(mid.children[0], head, 'ahead of the Conversation label');
  place();
  assert.equal(mid.children.filter((c) => c === head).length, 1, 'a second apply does not duplicate it');
  place();
  assert.equal(head.parentElement, mid, 'a third apply (simulating a tab-view boot after a consolidated one) leaves it merged, never un-merges it');
  // And the CSS: the label steps aside, the header takes the rule, in
  // BOTH the consolidated-scoped block and the unscoped one that gives the
  // tab view the same shape (see the comment above the unscoped rules).
  const consolidatedBlock = src.slice(src.indexOf('html[data-layout="consolidated"]'));
  assert.match(consolidatedBlock, /body\.consolidated \.pjmidhead > \.dlab \{ display: none; \}/);
  // #3186 (Josh 6.70): the CONSOLIDATED header no longer carries the horizontal
  // rule either -- the rule still EXISTS (it sets padding/margin/gap) but must NOT
  // carry the border-bottom, matching the tab-view header #2711 item 5 already
  // stripped. So both surfaces are now rule-free.
  assert.match(consolidatedBlock, /body\.consolidated \.pjmidhead \{/, 'the consolidated header rule is missing (it should still exist, just without the border-bottom)');
  assert.doesNotMatch(consolidatedBlock, /body\.consolidated \.pjmidhead \{[^}]*border-bottom/, '#3186: the consolidated header still carries the horizontal rule (border-bottom) it should have dropped');
  assert.match(src, /\.pjmidhead:has\(\.pjhead\) > \.dlab \{ display: none; \}/, 'the tab-view (unscoped) rule hiding the label');
  // #2711 item 5 (tab) + #3186 (consolidated): NEITHER header carries the
  // horizontal rule now. The tab-view (unscoped) rule still exists and hides the
  // label (asserted above), but must NOT carry the border-bottom.
  assert.match(src, /\.pjmidhead:has\(\.pjhead\) \{/, 'the tab-view (unscoped) header rule is missing (it should still exist, just without the border-bottom)');
  assert.doesNotMatch(src, /\.pjmidhead:has\(\.pjhead\) \{[^}]*border-bottom/, 'the tab-view header rule still carries the border-bottom that #2711 item 5 removed');
});

test('piece ten: the + sits at the card heads and the minus on the member rows, in the consolidated view only', () => {
  const src = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');
  // The minus is drawn only when the project page asks for it, and carries the settings row's own data-drop.
  // #3131: pjMember gained a 4th param hideState (drops the Agents-column state label); the roster
  // call passes it true. The withMinus behaviour and its pins are unchanged.
  assert.match(src, /function pjMember\(m, suppressTold, withMinus, hideState\)/);
  assert.match(src, /withMinus\n\s+\? '<button class="pj-minus" type="button" data-drop="' \+ esc\(m\.sessionName\)/);
  // #3923: every row passes suppressTold=true; the verdicts are said once in the project notice.
  assert.match(src, /roster\.map\(\(m\) => pjMember\(m, true, true, true\)\)/, 'the project page asks for it (hideState=true, #3131)');
  // #762: Project settings asks for it too now (the same red-X treatment,
  // not a third pattern), so the count is two -- the tab/consolidated view
  // AND the settings rows -- not one.
  assert.equal((src.match(/pjMember\([^)]*, true\)/g) || []).length, 2, 'the minus is drawn somewhere other than these two call sites');
  assert.match(src, /rows\.map\(\(m\) => pjMember\(m, false, true\)\)/, 'the settings rows ask for it too (#762)');
  // One drop for both lists, both routed through the confirm modal (#762
  // moved the settings rows onto the same ask-first flow the project page
  // already had).
  assert.match(src, /async function dropMember\(btn, msg\)/);
  assert.match(src, /getElementById\('pjs-members'\)\.addEventListener\('click', \(e\) => \{\n\s+const btn = e\.target\.closest\('\.pj-minus\[data-drop\]'\);[\s\S]{0,80}openMemModal\(btn, document\.getElementById\('pjs-members-msg'\)\)/);
  // #761: the minus asks first; the dialog's Remove is what calls dropMember.
  // #762 factored the modal setup into openMemModal, shared by both
  // listeners (the settings rows above and the tab view here), so the
  // pin moved from the listener body onto the shared function.
  assert.match(src, /getElementById\('pj-one-agents'\)\.addEventListener\('click', \(e\) => \{\n\s+const btn = e\.target\.closest\('\.pj-minus\[data-drop\]'\);[\s\S]{0,80}openMemModal\(btn, document\.getElementById\('pj-one-msg'\)\)/);
  // #2574: the SAME handler also opens an agent's detail page when a member row
  // (not the minus) is clicked -- id-keyed via data-agent (sessionName), through
  // the same openDetail path the agents grid uses, passing PJ_CURRENT so Back
  // returns to the project it was opened from. Pinned here beside the minus route
  // because it is the same #pj-one-agents listener.
  assert.match(src, /const member = e\.target\.closest\('\.pj-member\[data-agent\]'\);[\s\S]{0,90}openDetail\(member\.dataset\.agent, undefined, PJ_CURRENT\)/, '#2574: a project-member click opens that agent detail, id-keyed');
  // #2574: the member row carries the id the nav keys on, and detail-back is origin-aware.
  assert.match(src, /return '<div class="pj-member'[\s\S]{0,120}data-agent="' \+ esc\(m\.sessionName\)/, '#2574: pjMember row carries data-agent=sessionName');
  assert.match(src, /getElementById\('detail-back'\)\.addEventListener\('click', \(\) => \{[\s\S]{0,200}DETAIL_FROM_PROJECT[\s\S]{0,120}openProject\(pid\)/, '#2574: detail-back returns to the project when opened from a member');
  assert.match(src, /function openMemModal\(btn, msg\) \{[\s\S]{0,1200}getElementById\('mem-modal'\)\.hidden = false;/);
  assert.match(src, /getElementById\('mem-go'\)\.addEventListener\('click', \(\) => \{[\s\S]{0,300}dropMember\(p\.btn, p\.msg \|\| document\.getElementById\('pj-one-msg'\)\)/);
  // Hidden outside the mode; on hover inside it. The Remove door steps aside there.
  // #761: the minus is in both views now; the base rule draws it hidden-until-hover, and the door is gone everywhere.
  assert.match(src, /\n\.pj-minus \{ display: grid;[^}]*opacity: 0; \}\n\.pj-member:hover \.pj-minus, \.pj-minus:focus-visible \{ opacity: 1; \}/);
  assert.match(src, /\n#pj-remove-member \{ display: none; \}/);
  const block = src.slice(src.indexOf('html[data-layout="consolidated"]'));
  assert.match(block, /body\.consolidated \.pj-member:hover \.pj-minus, [^{]*\.pj-minus:focus-visible \{ opacity: 1; \}/);
  assert.match(block, /body\.consolidated #pj-remove-member \{ display: none; \}/);
  // The + is the wired button, moved to the head row and shrunk; its words stay for the accessible name (font-size: 0, not display: none).
  // #3218: this rule used to also target `.pjcard-members > .pj-addmem`, but the Members card is
  // display:none in the consolidated view now, so it is scoped to #pj-newtask only. `.pj3 #pj-newtask`
  // (id + 3 classes/attrs) still outranks the `#pj-tasks-field > *` span-all rule (id + 2), so the +
  // lands in grid-column 2 rather than spanning -- the point this assertion guards.
  assert.match(block, /body\.consolidated \.pj3 #pj-newtask \{ grid-column: 2; grid-row: 1; width: 22px; height: 22px;[^}]*font-size: 0;/, 'the + rule outranks the card\'s span-all rule (it lost once, and sat over the label)');
  assert.doesNotMatch(src, /id="pj-newtask" type="button" style=/, 'the inline margin moved to CSS so the mode can restyle it');
});

test('#6107: a landscape touch tablet keeps its own layout, defaulting to the one-screen view; the board setting is untouched', () => {
  // The rule's query: touch, sideways, and wide enough for the one-screen view (its own 960px floor).
  assert.match(SCRIPT, /const CONSOLIDATED_TABLET_OPEN_MQ = '\(hover: none\) and \(pointer: coarse\) and \(orientation: landscape\) and \(min-width: 1100px\)';/, 'the open-rail rule is touch, sideways, 1100px and up');
  assert.match(SCRIPT, /const TABLET_LAYOUT_MQ = '\(hover: none\) and \(pointer: coarse\) and \(orientation: landscape\) and \(min-width: 960px\)';/);
  const dev = SCRIPT.slice(SCRIPT.indexOf('function deviceLayout('), SCRIPT.indexOf('function applyLayout('));
  // Off a landscape tablet the board's setting stands; on one, the tablet's own choice, the one-screen view by default.
  assert.match(dev, /if \(!tabletLandscape\(\)\) return boardLayout;/);
  assert.match(dev, /return mine === 'tabs' \? 'tabs' : 'consolidated';/);
  // The header toggle on such a tablet stores locally and returns BEFORE the PUT, so the Mac's layout never moves.
  const click = SCRIPT.slice(SCRIPT.indexOf("closest('[data-layout-switch]')"));
  const tab = click.indexOf('if (tabletLandscape()) {'), put = click.indexOf("method: 'PUT'");
  assert.ok(tab > 0 && put > tab, 'the tablet branch comes before the board PUT');
  assert.match(click.slice(tab, put), /TABLET_LAYOUT_MINE = want;\n    try \{ localStorage\.setItem\(TABLET_LAYOUT_KEY, want\);[\s\S]*applyLayout\(want, true\);\n    return;/);
  // Turning the tablet re-applies the rule.
  assert.match(SCRIPT, /tlq\.addEventListener\('change', \(\) => \{ if \(STYLE_TRIED\) applyLayout\(deviceLayout\(STYLE_LAYOUT \|\| 'tabs'\), true\); \}\)/);
});
