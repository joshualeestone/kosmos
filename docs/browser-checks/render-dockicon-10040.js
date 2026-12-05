'use strict';
// Browser-check-surface: s7-dock s7-app s7-k

/**
 * kosmos#10040: the Kosmos icon in the Mac first-run dock drawing (the success screen) stays inside its 40px tile, in
 * light and dark, chosen in Settings or by the system. It was 42px in the 40px tile: `#firstrun .fc-k` (the header
 * icon) outranked the tile's class-only `.s7-app.s7-k .fc-k`, since an id beats classes. #10010 found the same on the
 * Windows taskbar tile; render-runmark-10010.js's icon arm is the pattern.
 *
 * Arms: the tile is 40x40, and the icon is 40x40 and inside it. Control: main's cascade rebuilt in the page (the
 * page's own tile rule renamed back to the class-only `.s7-app.s7-k .fc-k`, no size forced), so the header rule's
 * 42px reaches the icon again and the icon arms fail: the check proves the cause on every run.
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

/* In the page: stamp the Mac, show the success screen's dock, and measure the Kosmos tile and its icon. `old`
   renames the page's own tile rule back to main's class-only selector, for the control. */
const SETUP = ({ theme, old }) => {
  const meta = document.querySelector('meta[name="kosmos-platform"]');
  if (meta) meta.setAttribute('content', 'darwin');
  if (typeof applyPlatformCopy === 'function') applyPlatformCopy(document);
  if (theme) document.documentElement.setAttribute('data-theme', theme); else document.documentElement.removeAttribute('data-theme');
  if (old) {
    let renamed = 0;
    const walk = (rules) => { for (const r of rules) {
      if (r.selectorText === '#firstrun .s7-app.s7-k .fc-k') { r.selectorText = '.s7-app.s7-k .fc-k'; renamed += 1; }
      else if (r.cssRules) walk(r.cssRules);
    } };
    for (const sh of document.styleSheets) { try { walk(sh.cssRules); } catch (e) { /* a sheet it may not read */ } }
    if (renamed !== 1) return { error: 'control: the tile rule was found ' + renamed + ' times, not once' };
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
    tileSize: [Math.round(box.width), Math.round(box.height)],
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
    say(r.tileSize[0] === 40 && r.tileSize[1] === 40, label + ': the Kosmos tile is 40x40', r.says);
    say(!!r.iconSize && r.iconSize[0] === 40 && r.iconSize[1] === 40, label + ': the Kosmos icon is the tile rule\'s 40x40', r.says);
  }
  const old = await read('light', 'light', true);
  say(!old.error && old.iconInTile === false && !!old.iconSize && old.iconSize[0] === 42,
    'CONTROL: with main\'s class-only tile rule, the header rule\'s 42px reaches the icon and the icon arms fail', old.error || old.says);
  say(errs.length === 0, 'no page errors', errs.join(' | '));
  await browser.close();
  console.log(fails.length ? 'FAILED: ' + fails.length : 'ALL PASS');
  process.exit(fails.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
