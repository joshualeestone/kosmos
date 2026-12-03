'use strict';

/**
 * kosmos#9800 (Josh, 2026-12-03 08:23): in a narrow window the top bar folds its view tabs (Agents / Projects /
 * Tasks) into a menu button at the far right. The open list must drop down UNDER that button: "the pop-down menu
 * ... should be right under the hamburger but instead they're centered over in the middle of the screen."
 *
 * The cause: the wide rule `header > .tabs { justify-self: center }` still applied inside the narrow block, and on an
 * absolutely positioned grid child justify-self beats left/right, so the list shrank to its words and sat in the
 * middle of the header (measured on 0.8.43 at 520px: button x 454 to 498, list x 196 to 324).
 *
 * This opens the menu (by clicking #burger, as a person does) at narrow widths, light and dark, and asserts:
 *   - the list's right edge is within EDGE_PX of the button's right edge, and within 1px of the header's right edge
 *     (where the fix anchors it; the button itself overhangs the header by 2px below 40rem, .burger's margin: -2px);
 *   - its top is below the button's bottom, and no more than GAP_PX below it;
 *   - it lies wholly inside the window.
 *
 * CONTROL, in the same page: the old centring is forced back on with one style rule, and the same assertion must
 * then FAIL. So a pass is not an assertion that cannot see the bug. It runs in light only: the rules involved do not
 * depend on the theme, and the dark arm of the main assertion still runs. Measured by hand as well: this check run
 * against origin/main's web/index.html before the fix reports every width as wrong.
 *
 * ENGINES: Chromium and WebKit (the Mac app is a WKWebView, and the CSS comment's fallback claim is about engines).
 *
 * HERMETIC: loads web/index.html over file://, boots no server.
 *
 * Run:
 *   NODE_PATH="$HOME/work/pw-runtime/node_modules" node docs/browser-checks/render-navmenu-anchor-9800.js
 * HEADED by default; HEADED=0 on a console-less machine.
 */

const nodePath = require('node:path');

let pw;
try { pw = require('playwright'); }
catch {
  console.log('render-navmenu-anchor-9800: playwright is not on NODE_PATH - SKIPPED, not passed.');
  process.exit(0);
}

const PAGE = nodePath.join(__dirname, '..', '..', 'web', 'index.html');
const EDGE_PX = 4;    // "its right edge within a few px of the button's right edge"
const GAP_PX = 28;    // "its top just below the button": the header's own bottom padding plus the list's margin
// 360: a phone-sized window; 895: one px under the 56rem (896px) line where the menu button stops showing.
const WIDTHS = [360, 520, 700, 895];
// The Mac app is a WKWebView, so a narrow Mac window (Josh's 524px report) renders in WebKit; the board in a browser is
// usually Chromium. Both run. The runner reads this declaration to install both engines.
const ENGINES = ['chromium', 'webkit'];
const OLD_CENTRING = '.apphead .tabs { justify-self: center !important; left: 0 !important; }';

async function openAndMeasure(page) {
  await page.click('#burger');
  // The open state, not a fixed wait: the button says it is expanded and the list has lost .closed. A timeout is
  // swallowed on purpose: a list that never opened measures as null and judge() reports it as a failure.
  await page.waitForSelector('#burger[aria-expanded="true"]', { timeout: 5000 }).catch(() => {});
  await page.waitForSelector('#tabs:not(.closed)', { timeout: 5000 }).catch(() => {});
  return page.evaluate(() => {
    const rect = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 ? { l: r.left, r: r.right, t: r.top, b: r.bottom } : null; };
    const burger = document.getElementById('burger');
    return { burger: rect(burger), list: rect(document.getElementById('tabs')), header: rect(document.querySelector('.apphead header')), expanded: burger && burger.getAttribute('aria-expanded'), vw: innerWidth };
  });
}

function judge(m) {
  const wrong = [];
  if (!m.burger) return ['the menu button does not show'];
  if (!m.header) return ['the top bar header (.apphead header) was not found, so the list cannot be measured against it'];
  if (!m.list) return ['the list did not open when the menu button was pressed (aria-expanded=' + m.expanded + ')'];
  const edge = Math.round((m.list.r - m.burger.r) * 10) / 10;
  const gap = Math.round((m.list.t - m.burger.b) * 10) / 10;
  if (Math.abs(edge) > EDGE_PX) wrong.push(`the list's right edge is ${edge}px from the button's (allowed ${EDGE_PX}): list x ${Math.round(m.list.l)} to ${Math.round(m.list.r)}, button x ${Math.round(m.burger.l)} to ${Math.round(m.burger.r)}`);
  if (m.header && Math.abs(m.list.r - m.header.r) > 1) wrong.push(`the list's right edge is ${Math.round((m.list.r - m.header.r) * 10) / 10}px from the header's right edge (allowed 1)`);
  if (gap < 0 || gap > GAP_PX) wrong.push(`the list's top is ${gap}px below the button's bottom (allowed 0 to ${GAP_PX})`);
  if (m.list.l < 0 || m.list.r > m.vw) wrong.push(`the list runs out of the window (x ${Math.round(m.list.l)} to ${Math.round(m.list.r)}, window ${m.vw})`);
  return wrong;
}

(async () => {
  const problems = [];
  let measured = 0;
  for (const engine of ENGINES) {
    let browser;
    try { browser = await pw[engine].launch({ headless: process.env.HEADED === '0' }); }
    catch (err) {
      console.error('FAIL  render-navmenu-anchor-9800: could not start a browser (' + engine + ')' + (process.env.HEADED === '0' ? '.' : ' (headed; try HEADED=0).'));
      console.error('  ' + (err && err.message ? err.message.split('\n')[0] : err));
      process.exit(1);
    }
    for (const theme of ['light', 'dark']) {
      for (const width of WIDTHS) {
        const ctx = await browser.newContext({ viewport: { width, height: 800 }, colorScheme: theme });
        const page = await ctx.newPage();
        await page.goto('file://' + PAGE);
        const m = await openAndMeasure(page);
        const where = `${engine} ${width}px ${theme}`;
        const wrong = judge(m);
        for (const w of wrong) problems.push(`${where}: ${w}`);
        if (m.list && m.burger) measured++;
        console.log(`  ${where}: button ${m.burger ? Math.round(m.burger.l) + '..' + Math.round(m.burger.r) : '-'}  list ${m.list ? Math.round(m.list.l) + '..' + Math.round(m.list.r) + ' top ' + Math.round(m.list.t) : '-'}${wrong.length ? '  WRONG' : ''}`);
        // CONTROL: the old centring back on, the same assertion must fail at this width.
        if (theme === 'light' && m.list) {
          await page.addStyleTag({ content: OLD_CENTRING });
          await page.waitForFunction(() => getComputedStyle(document.getElementById('tabs')).justifySelf === 'center', null, { timeout: 5000 }).catch(() => {});
          const c = await page.evaluate(() => { const box = (el) => { const x = el.getBoundingClientRect(); return { l: x.left, r: x.right, t: x.top, b: x.bottom }; }; return { burger: box(document.getElementById('burger')), list: box(document.getElementById('tabs')), header: box(document.querySelector('.apphead header')), vw: innerWidth }; });
          const cw = judge(c);
          // Both edge rules must go red on the old centring, so each is shown able to fail, not only one.
          if (!cw.some((x) => x.includes("from the button's"))) problems.push(`CONTROL failed at ${where}: the button-edge rule did not go red on the old centring`);
          if (!cw.some((x) => x.includes("from the header's right edge"))) problems.push(`CONTROL failed at ${where}: the header-edge rule did not go red on the old centring`);
          if (!cw.length) problems.push(`CONTROL failed at ${where}: with the old centring forced back on, the list still reads as under the button (x ${Math.round(c.list.l)} to ${Math.round(c.list.r)}), so this check cannot see the bug`);
        }
        await ctx.close();
      }
    }
    await browser.close();
  }
  // A run that measured nothing is not a pass.
  const expected = ENGINES.length * WIDTHS.length * 2;
  if (measured !== expected) problems.push(`measured ${measured} open lists, expected ${expected}`);
  if (problems.length) {
    console.error('render-navmenu-anchor-9800: ' + problems.length + ' problem(s)');
    for (const p of problems) console.error('  FAIL  ' + p);
    process.exit(1);
  }
  console.log(`render-navmenu-anchor-9800: OK (the open list sits under the menu button at ${WIDTHS.join(', ')}px, light and dark, in ${ENGINES.join(' and ')}; the control, run in light, reds)`);
  process.exit(0);
})();
