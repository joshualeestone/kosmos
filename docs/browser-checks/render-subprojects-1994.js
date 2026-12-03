'use strict';
// Browser-check-surface: pj-parent pj-crumb pj-back pj-crumb-cur pj-crumb-lead pj-crumbrow pj-crumb-link
// (#2518) the distinctive web/index.html tokens this check asserts (the ancestry/parent
// chip + the detail-page breadcrumb); a change to them must update this check at PR time.
// #3133 (6.68) REMOVED the .pjsub "X sub-projects" list-row count from web/index.html, so
// pjsub is dropped from this surface list; the check now asserts that count's ABSENCE.
// #2487 changed pj-parent to a full ancestry line; #3103/#3104
// (6.68) REMOVED the detail-page sub-projects section and the #2848 consolidated strip and
// MOVED the breadcrumb to the top of #pj-one-view (hidden in the consolidated rail), so this
// check now guards their ABSENCE + the new breadcrumb placement (see Layer 1e).
/* #1994: sub-projects UI: a project can name a parent, shown as a tree in the
 * wide Projects tab (indent) and, #2487, a full ancestry line ("Kosmos › App",
 * middle-elided past depth two) with decorative depth dots everywhere narrow, plus
 * a parent trail + sub-projects section on the detail page, plus
 * a set-parent <select> in project settings that can only offer a valid parent,
 * and (#2458) a parent <select> on the CREATE page that sends `parent` on create.
 * Drives the SHIPPED paintProjects / projectCard / paintProjectSettings / openAddProject
 * + the #pj-create handler against a real fixture PROJECTS tree in the real page, not a copy. Controls that can
 * return the dangerous answer: nothing vanishes (a child of an archived/dangling
 * parent still renders), a stored cycle still renders every row without hanging,
 * and the parent select excludes self + descendants (offer a cycle and the
 * engine would refuse it). Both themes.
 *
 * Run: NODE_PATH=$HOME/work/pw-runtime/node_modules node docs/browser-checks/render-subprojects-1994.js
 *      (HEADED=0 on a machine with no console session)
 */
const path = require('node:path');
const { chromium, webkit } = require('playwright');
const { isFilePageNoise } = require('./lib-file-console.js'); // #9161: one pattern for file:// start-up fetch noise
const PAGE = 'file://' + path.join(path.resolve(__dirname, '..', '..'), 'web', 'index.html');

const problems = [];
let pass = 0;
function ok(name, cond, detail) { if (cond) pass += 1; else problems.push(name + (detail ? ' -- ' + detail : '')); }

/* #3029: runs in the page. A very long chain, picked; reports whether the page stays inside the window. */
const FIT_LONG_CHAIN = () => {
  const panel = document.getElementById('panel-tasks');
  const wasHidden = panel.hidden;
  panel.hidden = false;   // shown directly: showTab would start a real tasks read that could repaint over the fixture
  const long = 'Spring catalogue relaunch with the regional sales teams and the new print partner';
  TSK.data = [{ projectId: 'lng', projectName: long, projectPath: [long, long], number: 1, sentence: 'x', state: 'nobody', who: [], whoNames: [] }];
  TSK.proj = 'lng'; TSK.by = 'status'; tskPaint();
  const sel = document.getElementById('tsk-projsel');
  const out = { shown: sel.getClientRects().length > 0, selRight: Math.round(sel.getBoundingClientRect().right),
    inner: window.innerWidth, docW: document.documentElement.scrollWidth };
  TSK.proj = null; TSK.data = null; tskPaint();
  panel.hidden = wasHidden;
  return out;
};

/* #3029: runs in the page. One dialog picker holding a long chain, picked, made visible; reports its fit. */
const FIT_DIALOG_PICKER = (which) => {
  const long = 'Spring catalogue relaunch with the regional sales teams and the new print partner';
  const mk = (id, name, parent) => ({ id, name, parent: parent || null, parentName: null, parentArchived: false, archived: false, summary: {}, agents: [], description: '', unread: 0 });
  PROJECTS = [mk('fa', long), mk('fb', long, 'fa'), mk('fc', long, 'fb'), mk('fd', 'Short')];
  let sel = null;
  if (which === 'create') { openAddProject(); sel = document.getElementById('pj-add-parent'); }
  if (which === 'settings') { pjPaintParentSelect(PROJECTS[3]); sel = document.getElementById('pjs-parent'); }
  if (which === 'newtask') { openNewTask(null, 'tasks'); sel = document.getElementById('nt-proj'); }
  for (let a = sel; a && a !== document.body; a = a.parentElement) { if (a.hidden) a.hidden = false; }
  sel.value = 'fc';
  const r = sel.getBoundingClientRect();
  return { which, shown: r.width > 0 && sel.value === 'fc', selRight: Math.round(r.right), inner: window.innerWidth, docW: document.documentElement.scrollWidth };
};

(async () => {
  const browser = await chromium.launch({ headless: process.env.HEADED === '0', ignoreDefaultArgs: ['--hide-scrollbars'] });
  for (const theme of ['light', 'dark']) {
    const page = await browser.newPage({ viewport: { width: 1200, height: 900 }, colorScheme: theme });
    page.on('pageerror', (e) => problems.push(`[${theme}] pageerror: ${e.message}`));
    // The page fires startup polls at file:// that cannot load. We drive the
    // render functions directly with a fixture PROJECTS, so we do NOT stub fetch
    // (a blanket {} stub breaks the unrelated members/free-agent path). Just
    // stop the 5s poll and ignore the harness's own file:// fetch errors, so a
    // genuine console error from the code under test still surfaces.
    await page.addInitScript(() => { window.setInterval = () => 0; });
    page.on('console', (m) => {
      if (m.type() !== 'error') return;
      const x = m.text();
      if (isFilePageNoise(x)) return;
      problems.push(`[${theme}] console: ${x}`);
    });
    await page.goto(PAGE);
    const t = `[${theme}]`;

    // ---- Layer 1: the tree render ----
    const tree = await page.evaluate(() => {
      const mk = (id, name, parent, parentName, archived) => ({ id, name, parent: parent || null, parentName: parentName || null, parentArchived: false, archived: !!archived, summary: {}, agents: [], description: '', unread: 0 });
      PROJECTS = [
        mk('k', 'Kosmos'), mk('app', 'App', 'k', 'Kosmos'), mk('mob', 'Mobile', 'app', 'App'),
        mk('and', 'Android', 'mob', 'Mobile'), mk('ios', 'iOS', 'mob', 'Mobile'), mk('site', 'Site', 'k', 'Kosmos'),
        mk('orph', 'Orphan', 'gone', null), mk('arch', 'Archived one', null, null, true), mk('ac', 'ArchChild', 'arch', 'Archived one'),
      ];
      PJ_SORT = 'az';
      const fr = document.getElementById('firstrun'); if (fr) fr.hidden = true;
      document.getElementById('panel-projects').hidden = false;
      // Force the wide LIST sub-view (not the asgrid grid) so the chip-vs-indent
      // rules under test apply: indent carries a nested child, the chip carries
      // an orphan. The --pj-depth STYLE attribute is set regardless of mode, so
      // the depth assertions below are mode-independent; only chipDisplay is not.
      document.getElementById('pj-list').classList.remove('asgrid');
      document.body.classList.remove('consolidated');
      paintProjects();
      const rows = Array.from(document.querySelectorAll('#pj-list .pj-row'));
      const by = {};
      rows.forEach((r, i) => { const chipEl = r.querySelector('.pj-parent'); by[r.getAttribute('data-project')] = {
        i, depth: Number(r.style.getPropertyValue('--pj-depth') || 0),
        // The COMPUTED indent, not the inline --pj-depth var we set: a typo in
        // the `calc(var(--pj-depth,0)*22px)` rule (wrong var/unit) would ship
        // green if we only read back the property we wrote.
        marginLeft: getComputedStyle(r).marginLeft,
        sub: (r.querySelector('.pjsub') || {}).textContent || '',
        chip: (chipEl || {}).textContent || '',
        chipDisplay: chipEl ? getComputedStyle(chipEl).display : 'none',
        childClass: r.classList.contains('child') };
      });
      return { count: rows.length, ids: rows.map((r) => r.getAttribute('data-project')), by };
    });
    // 8 active projects (arch is archived); NOTHING vanishes.
    ok(t + ' all active rows render (nothing vanishes)', tree.count === 8, 'count=' + tree.count + ' ids=' + tree.ids.join(','));
    // nesting: a child of an ACTIVE parent nests (depth>0, after its parent)
    ok(t + ' app nests under k', tree.by.app && tree.by.app.depth === 1 && tree.by.app.i > tree.by.k.i, JSON.stringify(tree.by.app));
    ok(t + ' mobile depth 2', tree.by.mob && tree.by.mob.depth === 2);
    ok(t + ' android/ios depth 3', tree.by.and && tree.by.and.depth === 3 && tree.by.ios.depth === 3);
    ok(t + ' children carry .child class', tree.by.app.childClass && tree.by.and.childClass && !tree.by.k.childClass);
    // #3133 (Josh, 6.68): the "X sub-projects" count was REMOVED from the
    // projects-list row (the sub-projects are listed right beneath it). No row
    // renders a .pjsub count now -- parents included -- so every row's sub is ''.
    ok(t + ' k shows no sub count (#3133 removed the list-row count)', tree.by.k.sub === '', tree.by.k.sub);
    ok(t + ' app shows no sub count (#3133 removed the list-row count)', tree.by.app.sub === '', tree.by.app.sub);
    ok(t + ' leaf shows no sub count', tree.by.and.sub === '');
    // orphan (dangling parent id) renders at top level
    ok(t + ' dangling-parent child renders at top level', tree.by.orph && tree.by.orph.depth === 0);
    // archived-parent child renders at top level BUT keeps the ancestry line (relationship not dropped)
    ok(t + ' archived-parent child renders top level', tree.by.ac && tree.by.ac.depth === 0);
    // #2487: the "under <parent>" chip became a full ancestry line ("Kosmos › App"),
    // so the relationship is now the name(s) without the "under" prefix.
    ok(t + ' archived-parent child keeps its ancestry line', /Archived one/.test(tree.by.ac.chip), tree.by.ac.chip);
    // the ancestry line carries the parent name for a nested child too
    ok(t + ' nested child has ancestry line', /Kosmos/.test(tree.by.app.chip), tree.by.app.chip);
    // In the wide LIST view the indent carries a nested child's relationship, so
    // its chip is hidden; but an orphan (archived/dangling parent) has no indent,
    // so ITS chip must stay visible or the relationship would vanish in list mode.
    ok(t + ' nested child chip hidden in list view', tree.by.app.chipDisplay === 'none', tree.by.app.chipDisplay);
    ok(t + ' orphan chip stays visible in list view', tree.by.ac.chipDisplay !== 'none', 'ac chipDisplay=' + tree.by.ac.chipDisplay);
    // COMPUTED indent renders (not just the inline var): depth 1 -> 22px, depth 2 -> 44px, top level -> 0.
    ok(t + ' computed indent depth1 = 22px', tree.by.app.marginLeft === '22px', tree.by.app.marginLeft);
    ok(t + ' computed indent depth2 = 44px', tree.by.mob.marginLeft === '44px', tree.by.mob.marginLeft);
    ok(t + ' computed indent top level = 0px', tree.by.k.marginLeft === '0px', tree.by.k.marginLeft);
    // CONTROL: without nesting, app would be at the same depth as k. Prove the
    // instrument can see the dangerous answer by checking depth actually varies.
    ok(t + ' CONTROL depth varies (grouping is real, not flat)', new Set(Object.values(tree.by).map((x) => x.depth)).size >= 3);

    // ---- Layer 1b: a stored CYCLE must still render every row, not hang ----
    const cyc = await page.evaluate(() => {
      const mk = (id, name, parent) => ({ id, name, parent: parent || null, parentName: null, archived: false, summary: {}, agents: [], description: '', unread: 0 });
      PROJECTS = [mk('a', 'A', 'b'), mk('b', 'B', 'a'), mk('c', 'C')];   // a<->b cycle, c free
      PJ_SORT = 'az';
      paintProjects();
      return Array.from(document.querySelectorAll('#pj-list .pj-row')).map((r) => r.getAttribute('data-project')).sort();
    });
    ok(t + ' cycle renders all rows (no vanish, no hang)', cyc.length === 3 && cyc.join(',') === 'a,b,c', JSON.stringify(cyc));

    // ---- Layer 1c: the GRID view drops the indent and shows the chip ----
    // The headline "chip carries the relationship where there is no indent":
    // in the asgrid grid a nested child has no indent (margin 0) and its chip
    // is visible, the inverse of list mode.
    const grid = await page.evaluate(() => {
      const mk = (id, name, parent, parentName) => ({ id, name, parent: parent || null, parentName: parentName || null, parentArchived: false, archived: false, summary: {}, agents: [], description: '', unread: 0 });
      PROJECTS = [mk('k', 'Kosmos'), mk('app', 'App', 'k', 'Kosmos')];
      PJ_SORT = 'az';
      document.body.classList.remove('consolidated');
      document.getElementById('pj-list').classList.add('asgrid');   // grid sub-view
      paintProjects();
      const row = document.querySelector('#pj-list .pj-row[data-project="app"]');
      const chip = row.querySelector('.pj-parent');
      return { marginLeft: getComputedStyle(row).marginLeft, chipDisplay: chip ? getComputedStyle(chip).display : 'none' };
    });
    ok(t + ' grid view drops the indent', grid.marginLeft === '0px', grid.marginLeft);
    ok(t + ' grid view shows the chip', grid.chipDisplay !== 'none', grid.chipDisplay);

    // ---- Layer 1d: #2487 the ancestry line (full chain + decorative dots) and
    // the detail-page parent trail + sub-projects section. The single "under
    // <parent>" chip became a full path so a grandchild is not mistaken for a
    // top-level project; deep chains middle-elide, keeping root + immediate. ----
    const anc = await page.evaluate(() => {
      const mk = (id, name, parent) => ({ id, name, parent: parent || null, parentName: parent ? name + ' parent' : null, parentArchived: false, archived: false, summary: {}, agents: [], description: '', unread: 0 });
      PROJECTS = [mk('k', 'Kosmos'), mk('app', 'App', 'k'), mk('mob', 'Mobile', 'app'), mk('gc', 'Deep', 'mob')];
      PJ_SORT = 'az';
      document.body.classList.remove('consolidated');
      document.getElementById('pj-list').classList.add('asgrid');   // grid: the ancestry line is visible
      paintProjects();
      const rowOf = (id) => document.querySelector('#pj-list .pj-row[data-project="' + id + '"]');
      const ancT = (id) => { const e = rowOf(id).querySelector('.pj-anc-t'); return e ? e.textContent : ''; };
      const dotsAria = (id) => { const d = rowOf(id).querySelector('.pj-dots'); return d ? d.getAttribute('aria-hidden') : null; };
      const out = { gcChain: ancT('gc'), mobChain: ancT('mob'), appChain: ancT('app'), gcDots: dotsAria('gc') };
      try {
        PJ_CURRENT = 'mob'; paintOneProject();
        const crumb = document.getElementById('pj-crumb');
        const back = document.getElementById('pj-back');
        out.crumbText = crumb ? crumb.textContent : null; out.hasBack = !!back;
        // #2928: the current project is a protected crumb (.pj-crumb-cur) so CSS
        // truncation eats the ancestor lead (.pj-crumb-lead), never the "you are
        // here" name. Capture both to assert the structure, not just the joined text.
        out.crumbCur = crumb ? (crumb.querySelector('.pj-crumb-cur') || {}).textContent || null : null;
        out.crumbLead = crumb ? (crumb.querySelector('.pj-crumb-lead') || {}).textContent || null : null;
        // #3125 (Josh 6.68): ancestor crumbs are CLICKABLE links (role=link,
        // data-project) so a person jumps straight to that project; the current crumb
        // is never a link, and the slash gets margin room (not a tight "A/B"). Capture
        // the structure + sep margin on this 'mob' render (ancestors Kosmos(k)+App(app));
        // the click-navigation itself is exercised below.
        out.ancLinkIds = crumb ? Array.from(crumb.querySelectorAll('.pj-crumb-link[data-project]')).map((a) => a.getAttribute('data-project')) : null;
        out.curIsLink = crumb ? !!crumb.querySelector('.pj-crumb-cur .pj-crumb-link, .pj-crumb-cur.pj-crumb-link') : null;
        { const s = crumb && crumb.querySelector('.pj-crumb-sep'); out.sepMarginL = s ? getComputedStyle(s).marginLeft : null; }
        // #3103 (6.68): the detail-page sub-projects section was removed; only the
        // breadcrumb remains here. Its hidden-branch control is the top-level crumb below.
        PJ_CURRENT = 'k'; paintOneProject();
        const topCrumbEl = document.getElementById('pj-crumb');
        out.topCrumbText = topCrumbEl ? topCrumbEl.textContent : null;
        out.topCrumbCur = topCrumbEl ? ((topCrumbEl.querySelector('.pj-crumb-cur') || {}).textContent || null) : null;
        out.topHasLead = topCrumbEl ? !!topCrumbEl.querySelector('.pj-crumb-lead') : null;
        // #6480: in today's look the top-level crumb (only its own name, repeated by the heading) is not displayed,
        // while the back chevron is; in the new look it stays (there it is the visible title). CONTROL: a
        // sub-project's trail is displayed in today's look.
        const shown = (el) => !!el && el.getClientRects().length > 0 && getComputedStyle(el).display !== 'none';
        const pjView0 = document.getElementById('pj-one-view');
        const viewHidden = pjView0 ? pjView0.hidden : null; if (pjView0) pjView0.hidden = false;
        out.topCrumbShown = shown(topCrumbEl);
        out.topBackShown = shown(document.getElementById('pj-back'));
        // Review 1: hiding the crumb is safe only because the heading names the project; pin that it does.
        { const nm = document.getElementById('pj-one-name'); out.topNameShown = shown(nm) && nm.textContent.trim() === 'Kosmos'; }
        // Review 1: on an upright tablet Tasks moves above the heading (#6107), so the crumb stays shown there.
        document.body.classList.add('pj-tasks-top');
        out.topCrumbShownTasksTop = shown(topCrumbEl);
        document.body.classList.remove('pj-tasks-top');
        // And pjPhoneOrder is what sets it: with only the upright-tablet query matching it marks the body; with none, not.
        { const realMM = window.matchMedia;
          try {
            window.matchMedia = (q) => ({ matches: q === PJ_TABLET_MQ, media: q, addEventListener() {}, removeEventListener() {} });
            pjPhoneOrder(); out.tabletSetsClass = document.body.classList.contains('pj-tasks-top');
            window.matchMedia = (q) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} });
            pjPhoneOrder(); out.notTabletClears = !document.body.classList.contains('pj-tasks-top');
          } finally { window.matchMedia = realMM; pjPhoneOrder(); } }
        document.documentElement.setAttribute('data-look', 'new');
        out.topCrumbShownNewLook = shown(topCrumbEl);
        document.documentElement.removeAttribute('data-look');
        PJ_CURRENT = 'mob'; paintOneProject();
        out.subCrumbShown = shown(document.getElementById('pj-crumb'));
        PJ_CURRENT = 'k'; paintOneProject();
        if (pjView0 && viewHidden !== null) pjView0.hidden = viewHidden;
        // #2928: the back chevron NAVIGATES, it is not just present. A subproject
        // goes UP one nesting level (openProject on the parent); a top-level project
        // returns to the list. Click it and assert the resulting state, mirroring the
        // sub-row click above (which proves openProject fires in this harness). This
        // is the card's core deliverable, so a green presence check was not enough.
        PJ_CURRENT = 'mob'; paintOneProject();          // mob's parent is app
        document.getElementById('pj-back').click();
        out.backSubCurrent = PJ_CURRENT;                // expect 'app'
        out.backSubView = PJ_VIEW;                       // expect 'one'
        PJ_CURRENT = 'k'; paintOneProject();            // k is top-level (no parent)
        document.getElementById('pj-back').click();
        out.backTopCurrent = PJ_CURRENT;                // expect null (back to list)
        out.backTopView = PJ_VIEW;                       // expect 'list'
        // #3125: clicking an ANCESTOR crumb NAVIGATES straight to that project (the
        // card's core behavior), mirroring the back-chevron click test. Re-render 'mob'
        // (ancestors Kosmos/App), click the 'app' crumb link, assert we land on 'app'.
        PJ_CURRENT = 'mob'; paintOneProject();
        { const appCrumb = document.getElementById('pj-crumb').querySelector('.pj-crumb-link[data-project="app"]'); if (appCrumb) appCrumb.click(); }
        out.crumbClickCurrent = PJ_CURRENT;              // expect 'app'
        out.crumbClickView = PJ_VIEW;                    // expect 'one'
        out.detailErr = null;
      } catch (e) { out.detailErr = String(e && e.message || e); }
      return out;
    });
    ok(t + ' ancestry: grandchild shows both ancestors', /Kosmos/.test(anc.mobChain) && /App/.test(anc.mobChain), anc.mobChain);
    ok(t + ' ancestry: great-grandchild elides middle, keeps root + immediate', /Kosmos/.test(anc.gcChain) && /Mobile/.test(anc.gcChain) && /…/.test(anc.gcChain), anc.gcChain);
    // #2487: the middle is elided VISUALLY (the … above) but the dropped name rides
    // along as vh text, so the accessible textContent still carries the full chain
    // (space is the only reason to elide and it does not bind a screen reader).
    ok(t + ' ancestry: the elided middle name still reaches a screen reader (vh)', /App/.test(anc.gcChain), anc.gcChain);
    // #2487: like the multi-ancestor chains above, the single-parent chain carries
    // the vh "In " lead-in (see the assertion below). Require the lead-in AND exactly
    // the one parent name and nothing else: anchored so it goes red if the lead-in is
    // dropped on this path, and still distinct from a nested child ("In Kosmos › App").
    ok(t + ' ancestry: child shows the one parent', /^In\s+Kosmos$/.test(anc.appChain), anc.appChain);
    ok(t + ' ancestry: depth dots are decorative (aria-hidden)', anc.gcDots === 'true', 'aria-hidden=' + anc.gcDots);
    // #2928: the detail-page trail is now a full-location breadcrumb ("Kosmos / App
    // / Mobile", current project included) beside a back chevron, replacing #2487's
    // ancestor-only #pj-one-parent trail.
    ok(t + ' detail: breadcrumb shows the full nested chain + back chevron', anc.detailErr === null && anc.hasBack === true && /Kosmos/.test(anc.crumbText || '') && /App/.test(anc.crumbText || '') && /Mobile/.test(anc.crumbText || ''), JSON.stringify({ err: anc.detailErr, back: anc.hasBack, txt: anc.crumbText }));
    // The chain must read root-to-current IN ORDER, not merely contain the names:
    // a garbled or reversed concatenation ("Mobile ... App ... Kosmos") would pass a
    // bare substring check but is the dangerous answer this asserts against.
    ok(t + ' detail: breadcrumb reads root-to-current in order', anc.detailErr === null && (anc.crumbText || '').indexOf('Kosmos') < (anc.crumbText || '').indexOf('App') && (anc.crumbText || '').indexOf('App') < (anc.crumbText || '').indexOf('Mobile'), JSON.stringify({ txt: anc.crumbText }));
    // #2928: the current project is its OWN protected crumb (.pj-crumb-cur) and the
    // ancestors sit in .pj-crumb-lead, which carries the ellipsis and shrinks first.
    // A single-ellipsis container truncated the tail -- i.e. the current name, the one
    // piece a "you are here" breadcrumb exists to show -- so this asserts the structure
    // that protects it, not merely the joined text.
    ok(t + ' #2928 detail: current project is a protected crumb, ancestors in the lead', anc.detailErr === null && anc.crumbCur === 'Mobile' && /Kosmos/.test(anc.crumbLead || '') && /App/.test(anc.crumbLead || ''), JSON.stringify({ cur: anc.crumbCur, lead: anc.crumbLead }));
    // #3125 (Josh 6.68): ancestor crumbs are clickable links in root->current order
    // (['k','app'] for Mobile), the current crumb is NOT a link, the slash has margin
    // room, and clicking an ancestor NAVIGATES. All would fail on origin/main (plain
    // text crumbs, zero sep margin, a click that goes nowhere) -> non-vacuous.
    ok(t + ' #3125 detail: ancestor crumbs are clickable links (data-project) root-to-current, current is not a link', anc.detailErr === null && JSON.stringify(anc.ancLinkIds) === JSON.stringify(['k', 'app']) && anc.curIsLink === false, JSON.stringify({ links: anc.ancLinkIds, curIsLink: anc.curIsLink }));
    ok(t + ' #3125 detail: the slash separator has margin room (Josh: "A  /  B", not "A/B")', anc.detailErr === null && parseFloat(anc.sepMarginL || '0') > 0, 'sep marginLeft=' + anc.sepMarginL);
    ok(t + ' #3125 detail: clicking an ancestor crumb navigates straight to that project', anc.detailErr === null && anc.crumbClickCurrent === 'app' && anc.crumbClickView === 'one', JSON.stringify({ cur: anc.crumbClickCurrent, view: anc.crumbClickView }));
    // #2928: clicking the back chevron NAVIGATES (the card's core behavior), not
    // merely renders. A subproject goes UP to its parent; a top-level goes to the list.
    ok(t + ' #2928 back: clicking the chevron on a subproject opens its parent', anc.detailErr === null && anc.backSubCurrent === 'app' && anc.backSubView === 'one', JSON.stringify({ err: anc.detailErr, cur: anc.backSubCurrent, view: anc.backSubView }));
    ok(t + ' #2928 back: clicking the chevron on a top-level project returns to the list', anc.detailErr === null && anc.backTopCurrent === null && anc.backTopView === 'list', JSON.stringify({ err: anc.detailErr, cur: anc.backTopCurrent, view: anc.backTopView }));
    ok(t + ' detail: a top-level project shows just its own name as the single crumb (no ancestor separators)', anc.detailErr === null && /Kosmos/.test(anc.topCrumbText || '') && !/\//.test(anc.topCrumbText || ''), JSON.stringify({ err: anc.detailErr, txt: anc.topCrumbText }));
    // #2928: and that single crumb is the protected current crumb, with NO ancestor
    // lead element at all (a top-level project has no ancestors to truncate).
    ok(t + ' #2928 detail: a top-level project is a single protected crumb with no lead', anc.detailErr === null && anc.topCrumbCur === 'Kosmos' && anc.topHasLead === false, JSON.stringify({ cur: anc.topCrumbCur, hasLead: anc.topHasLead }));
    // #6480: today's look shows a top-level project's name once (the heading), not again in the crumb; its back
    // chevron stays. The new look keeps the crumb (its visible title). CONTROL: a sub-project's trail is shown.
    ok(t + ' #6480 detail: a top-level project\'s crumb is not shown in today\'s look; the back chevron and the heading are', anc.detailErr === null && anc.topCrumbShown === false && anc.topBackShown === true && anc.topNameShown === true, JSON.stringify({ crumb: anc.topCrumbShown, back: anc.topBackShown, name: anc.topNameShown }));
    ok(t + ' #6480 review 1: with Tasks above the heading (an upright tablet), the top-level crumb stays shown', anc.detailErr === null && anc.topCrumbShownTasksTop === true, JSON.stringify({ tasksTop: anc.topCrumbShownTasksTop }));
    ok(t + ' #6480 review 1: pjPhoneOrder marks an upright tablet (body.pj-tasks-top) and clears it elsewhere', anc.detailErr === null && anc.tabletSetsClass === true && anc.notTabletClears === true, JSON.stringify({ set: anc.tabletSetsClass, cleared: anc.notTabletClears }));
    ok(t + ' #6480 detail: the new look keeps the top-level crumb (its visible title)', anc.detailErr === null && anc.topCrumbShownNewLook === true, JSON.stringify({ newLook: anc.topCrumbShownNewLook }));
    ok(t + ' #6480 CONTROL: a sub-project\'s trail is shown in today\'s look', anc.detailErr === null && anc.subCrumbShown === true, JSON.stringify({ sub: anc.subCrumbShown }));
    // #2487: the card chain gets a vh "In " lead-in so a screen reader frames the
    // names as ancestry rather than a run of unlabelled text after the card title.
    ok(t + ' ancestry: a vh "In " lead-in frames the names for a screen reader', /In\s/.test(anc.mobChain), anc.mobChain);

    // #2487 + #2929: the consolidated rail reuses projectCard and ships one rail-specific
    // rule (body.consolidated .pj-anc { justify-content: flex-start }). #2929 turned the rail
    // into an openable file tree, so a NESTED child (.child) now HIDES its chip there -- the
    // indent carries the relationship. The rail chip therefore shows only on a row the indent
    // does NOT place: a dangling/orphan child at depth 0. So assert the .pj-anc rule still has
    // coverage on THAT row (renders + displayed under the REAL consolidated state --
    // html[data-layout] + body, which the #2929 rule keys on), and, the #2929 control, that a
    // nested child's chip is hidden. An earlier version tested the nested child's chip as
    // DISPLAYED, which #2929 makes false in the real rail; it passed only because it set
    // body.consolidated without data-layout, so the #2929 rule never fired.
    const rail = await page.evaluate(() => {
      const mk = (id, name, parent, parentName) => ({ id, name, parent: parent || null, parentName: parentName || null, parentArchived: false, archived: false, summary: {}, agents: [], description: '', unread: 0 });
      PROJECTS = [mk('k', 'Kosmos'), mk('app', 'App', 'k'), mk('mob', 'Mobile', 'app'), mk('orph', 'Orphan', 'gone', 'Gone')];
      PJ_SORT = 'az';
      const origLayout = document.documentElement.getAttribute('data-layout');
      document.getElementById('pj-list').classList.remove('asgrid');
      document.documentElement.setAttribute('data-layout', 'consolidated');   // the REAL rail state
      document.body.classList.add('consolidated');
      paintProjects();
      const chipDisp = (id) => { const a = document.querySelector('#pj-list .pj-row[data-project="' + id + '"] .pj-anc'); return a ? getComputedStyle(a).display : 'none'; };
      const ancT = (id) => { const e = document.querySelector('#pj-list .pj-row[data-project="' + id + '"] .pj-anc-t'); return e ? e.textContent : ''; };
      const out = { orphTxt: ancT('orph'), orphDisp: chipDisp('orph'), nestedDisp: chipDisp('mob') };
      document.documentElement.setAttribute('data-layout', origLayout || 'tabs');   // restore for later layers
      document.body.classList.remove('consolidated');
      return out;
    });
    ok(t + ' rail (consolidated): an orphan chip renders and is displayed (covers the .pj-anc rail rule)', /Gone/.test(rail.orphTxt) && rail.orphDisp !== 'none', JSON.stringify(rail));
    // #2929: a nested child's chip is HIDDEN in the real consolidated rail -- the file-tree
    // indent carries the relationship, so the chip there would be redundant clutter.
    ok(t + ' #2929 rail: a nested child hides its chip (the tree indent carries it)', rail.nestedDisp === 'none', JSON.stringify(rail));

    // ---- Layer 1e: #3103/#3104 (6.68) the sub-projects section is GONE, and the
    // breadcrumb moved to the top of #pj-one-view (tab) / hides in the rail
    // (consolidated). This REPLACES the old #2848 consolidated-strip layer: the
    // strip, its placeSubProjects relocation, and its own click delegate were all
    // removed. Drives the SHIPPED placeProjectHead + paintOneProject in the real page.
    // These arms all return the DANGEROUS answer on origin/main (the section still
    // exists, placeSubProjects is defined, the crumb sits in .pjhead not at the top,
    // and it is shown in the rail), so this guard is non-vacuous. ----
    const cleanup = await page.evaluate(() => {
      const mk = (id, name, parent) => ({ id, name, parent: parent || null, parentName: parent ? 'Kosmos' : null, parentArchived: false, archived: false, summary: {}, agents: [], description: '', unread: 0 });
      PROJECTS = [mk('k', 'Kosmos'), mk('app', 'App', 'k')];   // k has one sub-project (app)
      PJ_SORT = 'az';
      const out = {};
      const oneView = document.getElementById('pj-one-view');
      const origLayout = document.documentElement.getAttribute('data-layout');
      const origHidden = oneView.hidden;
      try {
        // the section element is GONE from the page, and its placement helper with it.
        out.sectionGone = document.getElementById('pj-one-subprojects') === null;
        out.placeFnGone = (typeof placeSubProjects === 'undefined');
        placeProjectHead();                 // moves the head into .pjmidhead AND the crumb to the top
        oneView.hidden = false;             // so the computed-style reads below are used values, not display:none
        // TAB view: the breadcrumb is a DIRECT child of #pj-one-view (moved out of the
        // centre column to a full-width row at the top), and it is shown.
        document.documentElement.setAttribute('data-layout', 'tabs');
        document.body.classList.remove('consolidated');
        PJ_CURRENT = 'app'; paintOneProject();
        const crumb = oneView.querySelector('.pj-crumbrow');
        out.crumbAtTop = !!crumb && crumb.parentElement === oneView;
        out.crumbShownTab = !!crumb && getComputedStyle(crumb).display !== 'none';
        // CONSOLIDATED: the breadcrumb is hidden (the left project list shows location).
        document.documentElement.setAttribute('data-layout', 'consolidated');
        document.body.classList.add('consolidated');
        PJ_CURRENT = 'app'; paintOneProject();
        out.crumbHiddenCons = !!crumb && getComputedStyle(crumb).display === 'none';
        out.err = null;
      } catch (e) { out.err = String(e && e.message || e); }
      // restore for later layers (they run in the tab context)
      document.documentElement.setAttribute('data-layout', origLayout || 'tabs');
      document.body.classList.remove('consolidated');
      oneView.hidden = origHidden;
      return out;
    });
    ok(t + ' #3103 the sub-projects section element is gone from the page', cleanup.err === null && cleanup.sectionGone === true, JSON.stringify(cleanup));
    ok(t + ' #3103 the placeSubProjects relocation helper is gone', cleanup.err === null && cleanup.placeFnGone === true, JSON.stringify(cleanup));
    ok(t + ' #3103 tab view: the breadcrumb is a direct child of #pj-one-view (moved to the top) and shown', cleanup.err === null && cleanup.crumbAtTop === true && cleanup.crumbShownTab === true, JSON.stringify(cleanup));
    ok(t + ' #3104 consolidated view: the breadcrumb is hidden (the left list shows location)', cleanup.err === null && cleanup.crumbHiddenCons === true, JSON.stringify(cleanup));

    // ---- Layer 2: the set-parent select ----
    const select = await page.evaluate(() => {
      const mk = (id, name, parent, parentName, archived) => ({ id, name, parent: parent || null, parentName: parentName || null, archived: !!archived, summary: {}, agents: [], description: '', unread: 0 });
      PROJECTS = [
        mk('k', 'Kosmos'), mk('app', 'App', 'k', 'Kosmos'), mk('mob', 'Mobile', 'app', 'App'),
        mk('and', 'Android', 'mob', 'Mobile'), mk('site', 'Site', 'k', 'Kosmos'), mk('arch', 'Archived one', null, null, true),
      ];
      PJ_SORT = 'az'; PJ_CURRENT = 'app';
      paintProjectSettings(pjById('app'));
      const sel = document.getElementById('pjs-parent');
      return { value: sel.value, opts: Array.from(sel.options).map((o) => o.value) };
    });
    ok(t + ' select preselects current parent', select.value === 'k', select.value);
    ok(t + ' select offers Top level (none)', select.opts.includes(''), JSON.stringify(select.opts));
    ok(t + ' select excludes self', !select.opts.includes('app'), JSON.stringify(select.opts));
    // CONTROL that can return the dangerous answer: descendants MUST be excluded,
    // or picking one would create a cycle the engine refuses.
    ok(t + ' select excludes descendants (mob/and)', !select.opts.includes('mob') && !select.opts.includes('and'), JSON.stringify(select.opts));
    ok(t + ' select excludes archived', !select.opts.includes('arch'), JSON.stringify(select.opts));
    ok(t + ' select includes valid parents (k, site)', select.opts.includes('k') && select.opts.includes('site'), JSON.stringify(select.opts));

    // ---- Layer 2b: a current parent that is ARCHIVED must stay represented ----
    // Engine allows archiving a project that has children; if the select could
    // not show that parent it would read "Top level (none)" and a later save of
    // an unrelated field would silently send parent:null. The select must keep
    // the archived parent as its preselected value so the diff stays honest.
    const arch = await page.evaluate(() => {
      const mk = (id, name, parent, parentName, parentArchived, archived) => ({ id, name, parent: parent || null, parentName: parentName || null, parentArchived: !!parentArchived, archived: !!archived, summary: {}, agents: [], description: '', unread: 0 });
      PROJECTS = [
        mk('k', 'Kosmos', null, null, false, true),          // the parent, now ARCHIVED
        mk('app', 'App', 'k', 'Kosmos', true, false),        // child of the archived parent
        mk('site', 'Site', null, null, false, false),
      ];
      PJ_SORT = 'az'; PJ_CURRENT = 'app';
      paintProjectSettings(pjById('app'));
      const sel = document.getElementById('pjs-parent');
      const cur = Array.from(sel.options).find((o) => o.value === 'k');
      return { value: sel.value, hasArchivedParentOption: !!cur, label: cur ? cur.textContent : '' };
    });
    ok(t + ' archived parent stays the select value (no silent un-group)', arch.value === 'k', arch.value);
    ok(t + ' archived parent shown with an option', arch.hasArchivedParentOption, JSON.stringify(arch));
    ok(t + ' archived parent option is labelled archived', /archived/i.test(arch.label), arch.label);

    // ---- Layer 2c: reopening settings clears a stale parent-refusal state ----
    // A parent refusal marks #pjs-parent .bad + aria-invalid. Repainting the
    // select (reopening settings without saving) must clear that STATE, not just
    // the message text, or the field shows a red/invalid border with no reason.
    const reopen = await page.evaluate(() => {
      const mk = (id, name) => ({ id, name, parent: null, parentName: null, archived: false, summary: {}, agents: [], description: '', unread: 0 });
      PROJECTS = [mk('k', 'Kosmos'), mk('app', 'App')];
      PJ_SORT = 'az'; PJ_CURRENT = 'app';
      pjFieldBad('pjs-parent', 'pjs-parent-err', 'a prior refusal');   // simulate a refusal
      const before = document.getElementById('pjs-parent').classList.contains('bad');
      paintProjectSettings(pjById('app'));                             // reopen the panel
      const el = document.getElementById('pjs-parent');
      return { before, badAfter: el.classList.contains('bad'), ariaAfter: el.getAttribute('aria-invalid') };
    });
    ok(t + ' CONTROL field was marked bad', reopen.before);
    ok(t + ' reopening clears stale invalid state', !reopen.badAfter && !reopen.ariaAfter, JSON.stringify(reopen));

    // ---- Layer 3: the CREATE-page parent select (#2458) ----
    // The backend has accepted `parent` on create since #2467; this is the UI that
    // sends it. Drive the SHIPPED openAddProject (which populates #pj-parent) and the
    // SHIPPED #pj-create click handler, and prove: the select offers Top level + the
    // active projects (archived excluded), a fresh create starts top-level, a chosen
    // parent reaches the POST body, and -- the control that can return the dangerous
    // answer -- a top-level create OMITS parent rather than sending parent:null.
    const create = await page.evaluate(async () => {
      const mk = (id, name, archived, parent) => ({ id, name, parent: parent || null, parentName: null, parentArchived: false, archived: !!archived, summary: {}, agents: [], description: '', unread: 0 });
      // 'sub' is itself a sub-project (parent 'k'); it MUST still be offered as a parent
      // for the new project -- the create selector filters on !archived only, never on
      // !parent (nesting is allowed; the engine only refuses self/cycle, neither reachable
      // for a brand-new project). See the sub-offered assertion below.
      PROJECTS = [mk('k', 'Kosmos'), mk('site', 'Site'), mk('sub', 'Sub of Kosmos', false, 'k'), mk('arch', 'Archived one', true)];
      PJ_SORT = 'az';
      openAddProject();                                   // populates #pj-add-parent, resets to top-level
      const sel = document.getElementById('pj-add-parent');
      const opts = Array.from(sel.options).map((o) => o.value);
      const startValue = sel.value;

      // Capture the POST body via a one-shot fetch stub that REFUSES, so the handler
      // stops before loadProjects/openProject (no file:// side effects) after recording.
      const realFetch = window.fetch;
      let sent = null;
      window.fetch = async (url, o) => {
        if (String(url).indexOf('/api/projects') !== -1 && o && o.method === 'POST') {
          sent = JSON.parse(o.body);
          return { ok: false, json: async () => ({ error: 'stub: captured' }) };
        }
        return realFetch(url, o);
      };
      document.getElementById('pj-name').value = 'Login screen';
      sel.value = 'k';
      document.getElementById('pj-create').click();
      await new Promise((r) => setTimeout(r, 30));
      const withParent = sent;

      sent = null;
      sel.value = '';                                     // top-level
      document.getElementById('pj-create').click();
      await new Promise((r) => setTimeout(r, 30));
      const topLevel = sent;

      window.fetch = realFetch;
      return { opts, startValue, withParent, topLevel };
    });
    ok(t + ' create select offers Top level (none) first', create.opts[0] === '', JSON.stringify(create.opts));
    ok(t + ' create select lists active projects (k, site)', create.opts.includes('k') && create.opts.includes('site'), JSON.stringify(create.opts));
    ok(t + ' create select excludes archived', !create.opts.includes('arch'), JSON.stringify(create.opts));
    // CONTROL: an existing SUB-project must still be offered as a parent -- the create
    // selector must NOT filter on !parent. This fails if the populate ever regressed to
    // also excluding projects that have a parent (which would silently forbid nesting).
    ok(t + ' create select offers an existing sub-project as a parent (does NOT exclude by parent)', create.opts.includes('sub'), JSON.stringify(create.opts));
    ok(t + ' create starts top-level', create.startValue === '', create.startValue);
    ok(t + ' a chosen parent is sent in the create body', create.withParent && create.withParent.parent === 'k', JSON.stringify(create.withParent));
    // CONTROL: top-level MUST omit parent, not send parent:null (absent-not-null discipline).
    ok(t + ' top-level create OMITS parent (absent, not null)', create.topLevel && !('parent' in create.topLevel), JSON.stringify(create.topLevel));

    // ---- #3029: every project picker, and the Tasks screen's project names, read by the chain ----
    // Two same-named subprojects (Launch under Book A and under Book B), a grandchild, and an "Alpha - old" that a
    // joined-string sort would wedge between Alpha and Alpha's own child. Read through the page's own painters.
    const chains = await page.evaluate(() => {
      const mk = (id, name, parent) => ({ id, name, parent: parent || null, parentName: null, parentArchived: false, archived: false, summary: {}, agents: [], description: '', unread: 0 });
      PROJECTS = [mk('bb', 'Book B'), mk('ba', 'Book A'), mk('lb', 'Launch', 'bb'), mk('la', 'Launch', 'ba'), mk('ad', 'Ads', 'la'),
        mk('al2', 'Alpha - old'), mk('al', 'Alpha'), mk('als', 'Sub', 'al')];
      const texts = (id) => Array.from(document.getElementById(id).options).map((o) => o.textContent);
      openAddProject();
      const create = texts('pj-add-parent');
      pjPaintParentSelect(PROJECTS.find((x) => x.id === 'al2'));
      const settings = texts('pjs-parent');
      openNewTask(null, 'tasks');   // All tasks: the dialog asks which project, in #nt-proj
      const pick = texts('nt-proj');
      leaveNewTask();
      // The Tasks screen reads its names off the rows (projectPath), not PROJECTS.
      const row = (id, name, path) => ({ projectId: id, projectName: name, projectPath: path, number: 1, sentence: 'x', state: 'nobody', who: [], whoNames: [] });
      TSK.data = [row('la', 'Launch', ['Book A']), row('lb', 'Launch', ['Book B']), Object.assign(row('ad', 'Ads', ['Book A', 'Launch']), { state: 'built', builtAt: new Date().toISOString() }), row('ba', 'Book A', [])];
      TSK.proj = null; TSK.by = 'project';
      tskPaint();
      const tasksSel = texts('tsk-projsel');
      const heads = Array.from(document.querySelectorAll('#tsk-groups .tsk-grp h3')).map((h) => h.firstChild.textContent);
      // Under the default Group by: Status, each row's project button names the chain; search finds a parent's name.
      TSK.by = 'status'; tskPaint();
      const rowProjects = Array.from(document.querySelectorAll('#tsk-groups .tsk-row .meta [data-open-project]')).map((x) => x.textContent).sort();
      const adRow = Array.from(document.querySelectorAll('#tsk-groups .tsk-row')).find((r) => r.querySelector('[data-unbuild]'));
      const rowLabels = adRow ? { sel: (adRow.querySelector('[aria-label^="Select task"]') || {}).getAttribute?.('aria-label'),
        unbuild: adRow.querySelector('[data-unbuild]').getAttribute('aria-label') } : null;
      // Ads matches 'launch' only through its chain (Book A › Launch › Ads); the two Launches match by name.
      TSK.q = 'launch'; tskPaint();
      const found = Array.from(document.querySelectorAll('#tsk-groups .tsk-row .meta [data-open-project]')).map((x) => x.textContent).sort();
      TSK.q = ''; TSK.by = 'project';
      TSK.proj = 'ad'; tskPaint();
      const crumb = document.getElementById('tsk-crumb').textContent;
      const title = document.getElementById('tsk-title').textContent;
      const backLabel = document.getElementById('tsk-back').getAttribute('aria-label');
      // A project door into a subproject with no tasks yet: the one Tasks arm whose chain comes from PROJECTS.
      TSK.data = []; TSK.proj = 'la'; TSK.projHint = { id: 'la', name: 'Launch' }; tskPaint();
      const doorCrumb = document.getElementById('tsk-crumb').textContent;
      TSK.projHint = null; TSK.proj = null; TSK.by = 'status'; TSK.data = null;
      // A project whose ARCHIVED parent is itself a subproject: the settings picker keeps the parent's chain.
      PROJECTS = PROJECTS.concat([Object.assign(mk('olda', 'Old launch', 'ba'), { archived: true }),
        Object.assign(mk('kid', 'Kid', 'olda'), { parentName: 'Old launch', parentArchived: true })]);
      pjPaintParentSelect(PROJECTS.find((x) => x.id === 'kid'));
      const archivedParent = document.getElementById('pjs-parent').selectedOptions[0].textContent;
      return { create, settings, pick, tasksSel, heads, crumb, title, backLabel, archivedParent, rowProjects, found, rowLabels, doorCrumb };
    });
    // Pickers order by chain and word each option own name first (pjChainOption), so a cut-short closed select still names it.
    const asOption = (chain, after) => { const n = chain.split(' › '); const own = n[n.length - 1] + (after || ''); return n.length < 2 ? own : own + ', in ' + n.slice(0, -1).join(' › '); };
    const order = ['Alpha', 'Alpha › Sub', 'Alpha - old', 'Book A', 'Book A › Launch', 'Book A › Launch › Ads', 'Book B', 'Book B › Launch'].map((c) => asOption(c));
    ok(t + ' #3029 create parent picker: named by chain, each subproject after its parent', JSON.stringify(chains.create.slice(1)) === JSON.stringify(order), JSON.stringify(chains.create));
    ok(t + ' #3029 settings parent picker: the same, minus the project itself', JSON.stringify(chains.settings.slice(1)) === JSON.stringify(order.filter((x) => x !== 'Alpha - old')), JSON.stringify(chains.settings));
    ok(t + ' #3029 New task project picker: the same chains and order', JSON.stringify(chains.pick) === JSON.stringify(order), JSON.stringify(chains.pick));
    ok(t + ' #3029 Tasks Project: dropdown: the two Launches are told apart, in chain order',
      JSON.stringify(chains.tasksSel.slice(1)) === JSON.stringify(['Book A', 'Book A › Launch', 'Book A › Launch › Ads', 'Book B › Launch'].map((c) => asOption(c, ' (1)'))), JSON.stringify(chains.tasksSel));
    ok(t + ' #3029 Tasks Group by: Project headings are named and ordered by chain',
      JSON.stringify(chains.heads) === JSON.stringify(['Book A', 'Book A › Launch', 'Book A › Launch › Ads', 'Book B › Launch']), JSON.stringify(chains.heads));
    ok(t + ' #3029 Tasks crumb names the picked subproject by its chain', /All tasks › Book A › Launch › Ads/.test(chains.crumb), JSON.stringify(chains.crumb));
    ok(t + ' #3029 Tasks title names the picked subproject (the crumb carries the path); the back chevron speaks the chain',
      / on Ads$/.test(chains.title.trim()) && chains.backLabel === 'Back to Book A, Launch, Ads', JSON.stringify({ title: chains.title, back: chains.backLabel }));
    ok(t + ' #3029 Tasks rows (Group by: Status) name their project by its chain',
      JSON.stringify(chains.rowProjects) === JSON.stringify(['Book A', 'Book A › Launch', 'Book A › Launch › Ads', 'Book B › Launch']), JSON.stringify(chains.rowProjects));
    ok(t + ' #3029 Tasks search for a parent\'s name finds its subproject\'s tasks', JSON.stringify(chains.found) === JSON.stringify(['Book A › Launch', 'Book A › Launch › Ads', 'Book B › Launch']), JSON.stringify(chains.found));
    ok(t + ' #3029 a subproject row\'s checkbox and Undo labels speak the chain with commas',
      !!chains.rowLabels && /^Select task 1 of Book A, Launch, Ads( \(|$)/.test(chains.rowLabels.sel) && chains.rowLabels.unbuild === 'Undo marking task 1 of Book A, Launch, Ads built', JSON.stringify(chains.rowLabels));
    // #6523: the crumb ends at the chain; it no longer carries "· Open project".
    ok(t + ' #3029 a project door into a subproject with no tasks names it by its chain', /All tasks › Book A › Launch\s*$/.test(chains.doorCrumb), JSON.stringify(chains.doorCrumb));
    // A chain far longer than any window, PICKED (the selected text is what WebKit widened the page by): the Tasks
    // controls must shrink to the page, never scroll it sideways. Run again in WebKit below, the Mac app's engine.
    const fit = await page.evaluate(FIT_LONG_CHAIN);
    ok(t + ' #3029 a very long chain in the Project: dropdown never widens the page', fit.shown && fit.selRight <= fit.inner && fit.docW <= fit.inner, JSON.stringify(fit));
    ok(t + ' #3029 settings picker names an archived parent that is a subproject by its chain', chains.archivedParent === 'Old launch, in Book A (archived)', JSON.stringify(chains.archivedParent));

    // ---- Layer 4 removed (#3103/#3104, 6.68) ----
    // The old #2848 wiring layer drove showTab -> placeSubProjects to prove the
    // shipped code nested the consolidated strip. Both the strip and placeSubProjects
    // were removed, so there is nothing to wire here any more; Layer 1e above guards
    // their absence. The breadcrumb relocation lives in placeProjectHead, whose
    // applyLayout call site is covered by web.layout-picker.test.js.

    await page.close();
  }
  await browser.close();
  // #3029 in WebKit, the Mac app's engine: Chromium alone passed while WebKit scrolled the page sideways by 140 px.
  let wk = null;
  // The Mac app renders in WebKit, so WebKit is not optional here (as render-computers-4648): a launch failure is a failure.
  try { wk = await webkit.launch({ headless: process.env.HEADED === '0' }); } catch (e) { problems.push('[webkit] #3029 could not launch WebKit, so the long-chain fit is NOT CHECKED: ' + String(e.message || e).split('\n')[0]); }
  if (wk) {
    // NARROW_MOUSE (kosmos#9783): no touch on purpose, WebKit as the Mac app engine, a narrow app window.
    const wp = await wk.newPage({ viewport: { width: 390, height: 844 } });
    await wp.goto(PAGE);
    await wp.waitForFunction(() => typeof tskPaint === 'function');
    const wfit = await wp.evaluate(FIT_LONG_CHAIN);
    ok('[webkit 390] #3029 a very long chain, picked, never widens the page', wfit.shown && wfit.selRight <= wfit.inner && wfit.docW <= wfit.inner, JSON.stringify(wfit));
    // The three dialog pickers carry the same long options; measured inside the window today, guarded so a CSS change cannot undo it.
    for (const which of ['create', 'settings', 'newtask']) {
      // A fresh page per picker, so one picker's overflow can never be blamed on the next.
      // NARROW_MOUSE (kosmos#9783): no touch on purpose, WebKit as the Mac app engine, a narrow app window.
      const dp = await wk.newPage({ viewport: { width: 390, height: 844 } });
      await dp.goto(PAGE);
      await dp.waitForFunction(() => typeof openAddProject === 'function');
      const d = await dp.evaluate(FIT_DIALOG_PICKER, which);
      await dp.close();
      ok('[webkit 390] #3029 the ' + which + ' picker with a long chain picked never widens the page', d.shown && d.selRight <= d.inner && d.docW <= d.inner, JSON.stringify(d));
    }
    await wk.close();
  }
  if (problems.length) {
    console.log('problems:\n  ' + problems.join('\n  '));
    console.log('\n' + pass + ' passed, ' + problems.length + ' FAILED');
    process.exit(1);
  }
  console.log(pass + ' passed, problems: none');
})().catch((e) => { console.error(e); process.exit(1); });
