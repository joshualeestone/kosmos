'use strict';
// Browser-check-surface: s7-dock s7-app s7-k

/**
 * kosmos#10040: the Kosmos icon in the Mac first-run dock drawing (the success screen) stays inside its 40px tile, in
 * light and dark, chosen in Settings or by the system. It was 42px in the 40px tile: `#firstrun .fc-k` (the header
 * icon) outranked the tile's class-only `.s7-app.s7-k .fc-k`, since an id beats classes. #10010 found the same on the
 * Windows taskbar tile; render-runmark-10010.js's icon arm is the pattern.
 *
 * Arms: the icon is 40x40 and inside its tile. Control: a 42px rule forced onto the tile icon (the size main drew)
 * makes the icon arm fail; that it reached the icon on main itself was measured by running this check on main's
 * code (6 FAIL), recorded in the plan.
 *
 * Hermetic: web/index.html over file://, no board; the page's fetches are stubbed before it loads.
 *
 *   HEADED=0 NODE_PATH="$HOME/work/pw-runtime/node_modules" node docs/browser-checks/render-dockicon-10040.js
 */
const nodePath = require('node:path');
let pw;
try { pw = require('playwright'); }
catch { console.log('render-dockicon-10040: playwright is not on NODE_PATH - SKIPPED, not passed.'); process.exit(0); }

const PAGE = require('node:url').pathToFileURL(nodePath.join(__dirname, '..', '..', 'web', 'index.html')).href;
const fails = [];
const say = (ok, label, extra) => { console.log((ok ? 'PASS  ' : 'FAIL  ') + label + (extra ? '  ' + extra : '')); if (!ok) fails.push(label); };

/* In the page: stamp the Mac, show the success screen's dock, and measure the Kosmos tile and its icon. `old` forces
   the size main drew (42px) onto the tile's icon, for the control. */
const SETUP = ({ theme, old }) => {
  const meta = document.querySelector('meta[name="kosmos-platform"]');
  if (meta) meta.setAttribute('content', 'darwin');
  if (typeof applyPlatformCopy === 'function') applyPlatformCopy(document);
  if (theme) document.documentElement.setAttribute('data-theme', theme); else document.documentElement.removeAttribute('data-theme');
  if (old) {
    const s = document.createElement('style');
    s.textContent = '#firstrun .s7-app.s7-k .fc-k{width:42px!important;height:42px!important;flex:0 0 42px!important}';
    document.head.appendChild(s);
  }
  const tile = document.querySelector('.s7-dock .s7-app.s7-k');
  if (!tile) return { error: 'no Kosmos tile in the dock drawing' };
  for (let n = tile; n; n = n.parentElement) {
    n.removeAttribute('hidden');
    if (getComputedStyle(n).display === 'none') n.style.display = 'block';
  }
  tile.scrollIntoView({ block: 'center', inline: 'center' });
  const box = tile.getBoundingClientRect();
  const icon = tile.querySelector('.fc-k');
  const ib = icon ? icon.getBoundingClientRect() : null;
  return {
    drawn: box.width > 0 && box.height > 0 && !!ib && ib.width > 0,
    inFirstrun: !!tile.closest('#firstrun'),
    iconSize: ib ? [Math.round(ib.width), Math.round(ib.height)] : null,
    iconInTile: !!ib && ib.left >= box.left - 0.5 && ib.top >= box.top - 0.5 && ib.right <= box.right + 0.5 && ib.bottom <= box.bottom + 0.5,
    says: (ib ? 'icon ' + Math.round(ib.width) + 'x' + Math.round(ib.height) : 'no icon') + ' in tile ' + Math.round(box.width) + 'x' + Math.round(box.height),
  };
};

(async () => {
  const browser = await pw.chromium.launch({ headless: process.env.HEADED === '0' });
  const errs = [];
  const read = async (scheme, theme, old) => {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    page.on('pageerror', (e) => errs.push(e.message));
    await page.addInitScript(() => {
      window.setInterval = () => 0;
      window.fetch = async () => new Response('{"agents":[]}', { status: 200, headers: { 'content-type': 'application/json' } });
    });
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto(PAGE);
    const r = await page.evaluate(SETUP, { theme, old });
    await page.close();
    return r;
  };
  const cases = [['light', 'light', 'light (Settings)'], ['dark', 'dark', 'dark (Settings)'], ['light', null, 'light (the system)'], ['dark', null, 'dark (the system)'], ['dark', 'light', 'light chosen on a dark system'], ['light', 'dark', 'dark chosen on a light system']];
  for (const [scheme, theme, label] of cases) {
    const r = await read(scheme, theme, false);
    if (r.error) { say(false, label + ': ' + r.error); continue; }
    say(r.drawn && r.inFirstrun, label + ': the Kosmos dock tile and its icon are drawn, inside the first-run screen');
    say(r.iconInTile, label + ': the Kosmos icon stays inside its tile (the first-run header icon rule does not reach it)', r.says);
    say(!!r.iconSize && r.iconSize[0] === 40 && r.iconSize[1] === 40, label + ': the Kosmos icon is the tile rule\'s 40x40', r.says);
  }
  const old = await read('light', 'light', true);
  say(!old.error && old.iconInTile === false, 'CONTROL: with 42px forced onto the tile icon, the icon arm fails', old.error || old.says);
  say(errs.length === 0, 'no page errors', errs.join(' | '));
  await browser.close();
  console.log(fails.length ? 'FAILED: ' + fails.length : 'ALL PASS');
  process.exit(fails.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
