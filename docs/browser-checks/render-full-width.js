'use strict';

/**
 * The board at a width above the old cap (#286, #287).
 *
 * 🛑 EVERY EXISTING RENDER CHECK RUNS AT OR BELOW 1320px AND CANNOT SEE THIS.
 * The file says so itself, about this cap, causing this class of bug:
 * "Measured at 1400px: header left 40, create left 24. Identical at =<1320px,
 * which is why every render check passed." So a green suite after a full-width
 * change proves nothing, and this runs at 1760.
 *
 * 🔑 THE LOAD-BEARING ASSERTION IS ONE ROW LINING UP WITH ANOTHER. The header's
 * left edge equals the card grid's left edge. That single equality catches the
 * ~276px overhang the grid's own comment records, the `#panel-create` margin
 * becoming a silent no-op, and any one of the fifteen capped rules being
 * missed, because all three present as two rows disagreeing about the edge.
 *
 * ⚠️ AND THE TAB CENTRING NEEDS TWO STAMP LENGTHS. A check with one status
 * message passes on a build where the tabs still slide: the offset was measured
 * as `-(headright - headleft) / 2`, so it is zero only when the two clusters
 * happen to match. Mona Lisa measured a 34px range across the real strings.
 *
 *   AGENT_WORKFORCE_DATA=/tmp/fw PORT=17441 node server.js &
 *   NODE_PATH="$HOME/work/pw-runtime/node_modules" \
 *     KOSMOS_URL=http://127.0.0.1:17441 node docs/browser-checks/render-full-width.js /tmp/fwshots
 *
 * ⚠️ HEADED by default. `HEADED=0` on a machine with no console session.
 */

const { marketplaceOff } = require('./lib-marketplace-off.js');   // kosmos#11111: this check is about the plain choice
const { chromium } = require('playwright');
const path = require('node:path');

const URL = process.env.KOSMOS_URL || 'http://127.0.0.1:17441';
const OUT = process.argv[2] || '/tmp/fwshots';
const WIDE = 1760;
const fails = [];
const say = (ok, label, extra) => {
  console.log((ok ? 'PASS  ' : 'FAIL  ') + label + (extra ? '  ' + extra : ''));
  if (!ok) fails.push(label);
};

(async () => {
  const b = await chromium.launch({ headless: process.env.HEADED === '0' });
  for (const theme of ['light', 'dark']) {
    const pg = await b.newPage({ viewport: { width: WIDE, height: 1000 }, colorScheme: theme });
    await marketplaceOff(pg);
    const errs = [];
    pg.on('pageerror', (e) => errs.push(e.message));
    await pg.goto(URL, { waitUntil: 'networkidle' });
    if (!(await pg.$('#firstrun[hidden]'))) { await pg.keyboard.press('Escape'); await pg.waitForTimeout(400); }
    await pg.waitForTimeout(1200);

    const edges = await pg.evaluate(() => {
      const box = (sel) => { const e = document.querySelector(sel); const r = e && e.getBoundingClientRect(); return r ? { left: Math.round(r.left), right: Math.round(r.right) } : null; };
      return {
        header: box('.apphead header'), cards: box('#grid'),
        /* ⚠️ BY ID, NOT BY CLASS. `.statsrow` matches the projects row too, and
           `querySelector` took the first in document order: a hidden element
           with a zero box, reported as the agents row being 1736px out of
           place. A confident false failure from a selector, which is the trap
           this suite keeps finding. */
        stats: box('#boardbar'),
        alist: box('#alist'), doc: Math.round(document.documentElement.scrollWidth),
      };
    });
    say(edges.header && edges.cards && edges.header.left === edges.cards.left,
      theme + ': the header and the card grid share a left edge',
      JSON.stringify([edges.header, edges.cards]));
    say(edges.header && edges.cards && edges.header.right === edges.cards.right,
      theme + ': and a right edge', JSON.stringify([edges.header.right, edges.cards.right]));
    say(edges.stats && edges.header && edges.stats.left === edges.header.left,
      theme + ': the stats row shares it too', JSON.stringify(edges.stats));
    /* The whole point of the change: the chrome uses the window it is given. */
    say(edges.header && edges.header.right > 1500,
      theme + ': the chrome actually spans the window', String(edges.header && edges.header.right));
    /* ⚠️ Nothing may push the page sideways; a cap removed from a fixed-column
       grid is exactly how that happens. */
    say(edges.doc <= WIDE, theme + ': the page does not scroll sideways', String(edges.doc));

    /* 🔑 THE TABS SIT ON THE PAGE CENTRE. Driven through the page's own layout.
       #3051: the agent-status stamp moved off the header row into the user menu, so it can
       no longer push the tabs off-centre; the old "the stamp length does not move the tabs"
       arm is retired (with the stamp gone from the row, the grid balances .headleft against
       .headright, and the tabs' centring is what this asserts). */
    const tabOffset = await pg.evaluate(() => {
      const t = document.querySelector('.tabs').getBoundingClientRect();
      /* 🛑 MEASURE AGAINST THE BOX THE TABS ARE ACTUALLY IN, NOT THE VIEWPORT.
         This used to compare against documentElement.clientWidth / 2 and it
         failed intermittently for a reason that had nothing to do with the
         tabs: `scrollbar-gutter: stable` (index.html, the
         html:not([data-layout="consolidated"]) rule) RESERVES 15px whenever
         the browser's scrollbars take layout width. When it does, body is
         1385 inside a 1400 clientWidth, everything centred in body sits ~7.5px
         left of the viewport centre, and this assertion read -8.
         ⇒ That is the gutter doing its job: it exists so the page does not
         jump when a scrollbar appears. The page was right and the measurement
         was against the wrong box.
         Whether the reservation materialises depends on the browser's
         scrollbar mode, which is an ENVIRONMENT variable, not a code one.
         That is why no sha, no branch and no headed/headless axis ever
         correlated with the failures, and why they clustered in time. */
      const box = document.body.getBoundingClientRect();
      return Math.round((t.left + t.right) / 2 - (box.left + box.right) / 2);
    });
    say(Math.abs(tabOffset) <= 1, theme + ': the tabs sit on the page centre', String(tabOffset));

    await pg.screenshot({ path: path.join(OUT, 'wide-' + theme + '.png'), clip: { x: 0, y: 0, width: WIDE, height: 620 } });

    /* 🛑 THE TWO RULES THAT WERE NOT SIMPLE REMOVALS, and both fail quietly.
       The create form re-derived the cap by hand in a margin, so removing the
       cap turns that expression into 0px and leaves a rule that does nothing;
       and the settings grid was a FIXED two columns, so uncapping it widens
       the boxes instead of adding a third. Neither shows up on the board. */
    await pg.evaluate(() => showTab('settings'));
    await pg.waitForTimeout(700);
    const dg = await pg.evaluate(() => {
      /* ⚠️ SCOPED TO THE PANEL ON SCREEN. A bare `.dgrid` matched the one in
         the hidden detail panel first: a zero box, reported as the settings
         grid being 1712px out of place. Second selector trap in this file. */
      /* Since settings-nav there is no grid of boxes: the panel is a nav
         column beside one section (.dbody). What full width means here is
         that the body shares the page edges and the section takes the rest
         of the row beside a fixed nav column. */
      const g = document.querySelector('#panel-settings .dbody');
      if (!g) return null;
      const r = g.getBoundingClientRect();
      const cols = getComputedStyle(g).gridTemplateColumns.split(' ').length;
      const sec = g.querySelector('.dsec:not([hidden])');
      return { left: Math.round(r.left), right: Math.round(r.right), cols,
        secWidth: sec ? Math.round(sec.getBoundingClientRect().width) : null };
    });
    say(Boolean(dg), theme + ': the settings body is on screen');
    if (dg) {
      /* #770 (Josh, 2026-08-24 22:15 and 22:32) reversed the full-width rule
         for Settings: one 34rem content column beside the nav, the pair
         centred. So the body is NOT asked to share the page edges any more;
         it is asked to be centred, and the section to be the create page's
         width. */
      say(Math.abs((dg.left + dg.right) / 2 - (edges.header.left + edges.header.right) / 2) <= 2,
        theme + ': the settings pair is centred on the page', JSON.stringify(dg));
      say(dg.cols === 2, theme + ': nav column plus one section column', String(dg.cols));
      say(dg.secWidth >= 540 && dg.secWidth <= 548, theme + ': the open section is the create page\'s width (34rem)', String(dg.secWidth));
    }

    await pg.click('.tab[data-tab="agents"]');
    await pg.waitForTimeout(400);
    await pg.click('#new-agent');
    await pg.waitForTimeout(700);
    const measureCreate = () => pg.evaluate(() => {
      const p = document.getElementById('panel-create');
      if (!p || p.hidden) return null;
      const r = p.getBoundingClientRect();
      const kind = document.getElementById('cstep-kind');
      return { left: Math.round(r.left), right: Math.round(r.right), width: Math.round(r.width),
        kindStep: !!(kind && !kind.hidden && kind.getBoundingClientRect().height > 0) };
    });
    /* #4556: the first step (Single / Team / Swarm, three big buttons in a row) widens the panel
       to 60rem; every step after it is the 34rem form. Both are measured. */
    const kindStep = await measureCreate();
    say(Boolean(kindStep && kindStep.kindStep), theme + ': New Agent opens on the Single / Team / Swarm step', JSON.stringify(kindStep));
    if (kindStep && kindStep.kindStep) {
      say(Math.abs((kindStep.left + kindStep.right) / 2 - (edges.header.left + edges.header.right) / 2) <= 2,
        theme + ': the Single / Team / Swarm step is centred on the page', JSON.stringify(kindStep));
      say(kindStep.width >= 956 && kindStep.width <= 964, theme + ': and is the 60rem measure', String(kindStep.width));
      await pg.click('#cstep-kind .nak-btn[data-path="single"]');
      await pg.waitForTimeout(400);
    }
    const create = await measureCreate();
    say(Boolean(create), theme + ': the create form is on screen');
    if (create) {
      /* The create form has been a centred 34rem column since 75316b6
         (#panel-create: max-width 34rem; margin 0 auto), the same measure
         the settings section above is held to; the gutter-left assertion
         this replaced described the layout before that and was red from
         then until #778 named it (Mona Lisa, 2026-08-24 22:53). Centred
         means its centre sits on the header's, within a pixel or two. */
      say(Math.abs((create.left + create.right) / 2 - (edges.header.left + edges.header.right) / 2) <= 2,
        theme + ': the create form is centred on the page', JSON.stringify(create));
      /* ⚠️ AND IT KEEPS ITS MEASURE. A form stretched to 1712px is the literal
         reading of full width and the one nobody asked for; 34rem is 544px
         at the default 16px, the same band the settings section is held to. */
      say(!create.kindStep, theme + ': Single went on to the form', JSON.stringify(create));
      say(create.width >= 540 && create.width <= 548, theme + ': and is the 34rem measure', String(create.width));
      await pg.screenshot({ path: path.join(OUT, 'create-' + theme + '.png'), clip: { x: 0, y: 0, width: WIDE, height: 520 } });
    }
    say(errs.length === 0, theme + ': no console errors', errs.join(' | '));
    await pg.close();
  }
  await b.close();
  console.log(fails.length ? '\nFAILED: ' + fails.join(', ') : '\nall good');
  process.exit(fails.length ? 1 : 0);
})();
