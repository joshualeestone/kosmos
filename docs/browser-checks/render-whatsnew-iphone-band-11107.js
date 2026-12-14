'use strict';
// Browser-check-surface: whatsnew wn-band wn-stores wn-badge

/**
 * kosmos#11107: the "Get Kosmos on iPhone" band at the bottom of every release's What's New box (Josh picked B, the band,
 * 2026-12-14). Opens the real window (wnOpen) with what a Mac board and a Windows board serve for this release
 * (engine/whatsnew.js readFull of web/whats-new.json), and with an empty and a one-item file, no board: the page and the
 * two badge files from web/icons, on a stub http origin (WebKit does not route file:// requests), in Chromium and WebKit:
 *  - the band is in the box, below "See everything that changed", whatever the file holds (a release's box with no band
 *    fails here);
 *  - it reaches the box's left, right and bottom edges, at 1280 and in a narrow window (393 px, where the box's padding
 *    is smaller), and the badge's link goes to the App Store listing with its image loaded, 40 px high;
 *  - beside the badge in a wide window there is room for a second store badge (Google Play's, once Android is in the
 *    box): the words keep their width with an extra 135 px badge added;
 *  - Tab goes X, See everything, the band's badge, X; Shift+Tab from the X goes to the band's badge;
 *  - light, dark by the system, a forced Dark on a light system and a forced Light on a dark one: exactly one badge
 *    image shows, the one for the window's colour;
 *  - no page error.
 *
 *   NODE_PATH="$HOME/work/pw-runtime/node_modules" node docs/browser-checks/render-whatsnew-iphone-band-11107.js
 */

const nodePath = require('node:path');
const fs = require('node:fs');
let pw;
try { pw = require('playwright'); }
catch { console.log('render-whatsnew-iphone-band-11107: playwright is not on NODE_PATH - SKIPPED, not passed.'); process.exit(0); }

const ROOT = nodePath.join(__dirname, '..', '..');
const PAGE = nodePath.join(ROOT, 'web', 'index.html');
const FILE = nodePath.join(ROOT, 'web', 'whats-new.json');
const VERSION = JSON.parse(fs.readFileSync(FILE, 'utf8')).version;
const whatsnew = require(nodePath.join(ROOT, 'engine', 'whatsnew.js'));
const SERVED = { mac: whatsnew.readFull(VERSION, FILE, 'darwin'), windows: whatsnew.readFull(VERSION, FILE, 'win32') };
const ORIGIN = 'http://kosmos-band.test';
const STORE = 'https://apps.apple.com/us/app/kosmos-ai-agent-manager/id6824041543';
const fails = [];
const say = (ok, label, extra) => { console.log((ok ? 'PASS  ' : 'FAIL  ') + label + (extra ? '  ' + extra : '')); if (!ok) fails.push(label); };

async function open(browser, w, scheme) {
  const ctx = await browser.newContext({ viewport: { width: w, height: 850 }, colorScheme: scheme });
  await ctx.route(ORIGIN + '/**', (r) => {
    const p = new URL(r.request().url()).pathname;
    if (p === '/') return r.fulfill({ status: 200, contentType: 'text/html', body: fs.readFileSync(PAGE) });
    const m = p.match(/^\/icons\/(app-store-(?:black|white)\.svg)$/);
    if (m) return r.fulfill({ status: 200, contentType: 'image/svg+xml', body: fs.readFileSync(nodePath.join(ROOT, 'web', 'icons', m[1])) });
    return r.fulfill({ status: 404, contentType: 'application/json', body: '{}' });
  });
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => { if (!/due to access control checks/.test(e.message)) errs.push(e.message); });
  await page.goto(ORIGIN + '/');
  return { ctx, page, errs };
}

// Where the band sits in the box, measured after the window opened with these highlights.
async function measure(page, highlights) {
  await page.evaluate((h) => wnOpen(h.version, h.highlights), { version: VERSION, highlights });
  await page.waitForFunction(() => { const i = document.querySelector('#wn-band .wn-badge img.on-light'); return i && i.complete; }, null, { timeout: 15000 }).catch(() => {});
  return page.evaluate(() => {
    const box = document.querySelector('#whatsnew .wn-box');
    const band = box && box.querySelector('.wn-band');
    if (!band) return { error: 'no .wn-band in the box' };
    const a = band.querySelector('.wn-badge');
    if (!a) return { error: 'no App Store badge in the band' };
    const img = a.querySelector('img.on-light');
    const bs = getComputedStyle(box);
    const inner = { left: box.getBoundingClientRect().left + parseFloat(bs.borderLeftWidth),
      right: box.getBoundingClientRect().right - parseFloat(bs.borderRightWidth) };
    box.scrollTop = box.scrollHeight;   // the bottom edge, also when the box scrolls in a short window
    const br = band.getBoundingClientRect(), more = document.getElementById('wn-more').getBoundingClientRect();
    const boxBottom = box.getBoundingClientRect().bottom - parseFloat(bs.borderBottomWidth);
    return { href: a.href, loaded: img.complete && img.naturalWidth > 0, ih: Math.round(img.getBoundingClientRect().height),
      left: Math.round(br.left - inner.left), right: Math.round(inner.right - br.right), bottom: Math.round(boxBottom - br.bottom),
      belowMore: br.top >= more.bottom - 1, last: box.lastElementChild === band };
  });
}

(async () => {
  for (const [plat, s] of Object.entries(SERVED)) {
    if (!s || !Array.isArray(s.highlights) || !s.highlights.length) { say(false, plat + ': the board serves no What\'s New for ' + VERSION, JSON.stringify(s)); process.exit(1); }
  }
  for (const engine of ['chromium', 'webkit']) {
    let browser;
    try { browser = await pw[engine].launch({ headless: process.env.HEADED === '0' }); }
    catch (err) { say(false, '[' + engine + '] could not start a browser', err && err.message ? err.message.split('\n')[0] : String(err)); continue; }
    // Every box: each platform's served file, one item, and none.
    const cases = [['mac', SERVED.mac.highlights], ['windows', SERVED.windows.highlights], ['one item', SERVED.mac.highlights.slice(0, 1)], ['no items', []]];
    for (const w of [1280, 393]) {
      const { ctx, page, errs } = await open(browser, w, 'light');
      for (const [label, highlights] of cases) {
        const tag = '[' + engine + ' ' + w + ' ' + label + ']';
        const r = await measure(page, highlights);
        if (r.error) { say(false, tag + ' ' + r.error); continue; }
        say(r.last && r.belowMore, tag + ' the band is the box\'s last part, below See everything', JSON.stringify(r));
        say(Math.abs(r.left) <= 1 && Math.abs(r.right) <= 1 && Math.abs(r.bottom) <= 1, tag + ' the band reaches the box\'s sides and bottom', JSON.stringify(r));
        say(r.href === STORE && r.loaded && r.ih === 40, tag + ' the badge links to the App Store listing, image loaded, 40 px', JSON.stringify(r));
      }
      say(errs.length === 0, '[' + engine + ' ' + w + '] no page error', errs.join(' | '));
      await ctx.close();
    }
    // Room for Google Play's badge beside Apple's, in a wide window: a second badge keeps the words their width and the
    // band on one row.
    {
      const tag = '[' + engine + ' 1280 two stores]';
      const { ctx, page } = await open(browser, 1280, 'light');
      await page.evaluate((h) => wnOpen(h.version, h.highlights), { version: VERSION, highlights: SERVED.mac.highlights });
      const r = await page.evaluate(() => {
        const stores = document.querySelector('#wn-band .wn-stores');
        const extra = document.createElement('span');   // a 135 px stand-in, measured only, never a focus stop
        extra.style.cssText = 'display:inline-block;width:135px;height:40px';
        stores.appendChild(extra);
        const words = document.querySelector('#wn-band .wn-band-w').getBoundingClientRect();
        const badges = [...stores.children].map((c) => c.getBoundingClientRect());
        return { wordsW: Math.round(words.width), oneRow: badges.every((b) => Math.abs(b.top - badges[0].top) <= 1) && badges[0].top < words.bottom,
          besideWords: badges[0].left >= words.right - 1 };
      });
      say(r.wordsW >= 240 && r.oneRow && r.besideWords, tag + ' a second store badge fits beside Apple\'s, the words keep their width', JSON.stringify(r));
      await ctx.close();
    }
    // Keyboard: the window's own Tab handling reaches the band's badge after See everything.
    {
      const tag = '[' + engine + ' keys]';
      const { ctx, page } = await open(browser, 1280, 'light');
      await page.evaluate((h) => wnOpen(h.version, h.highlights), { version: VERSION, highlights: SERVED.mac.highlights });
      const name = () => page.evaluate(() => { const e = document.activeElement; return e.id || (e.closest('#wn-band') ? 'band-badge' : e.tagName); });
      await page.focus('#wn-x');
      const order = [];
      for (let i = 0; i < 3; i++) { await page.keyboard.press('Tab'); order.push(await name()); }
      say(order.join(',') === 'wn-more,band-badge,wn-x', tag + ' Tab goes X, See everything, the band\'s badge, X', order.join(','));
      await page.focus('#wn-x');
      await page.keyboard.press('Shift+Tab');
      const back = await name();
      say(back === 'band-badge', tag + ' Shift+Tab from the X goes round to the band\'s badge', back);
      await ctx.close();
    }
    // Light and dark: the visible image is the one for the window's colour.
    for (const [label, scheme, forced, want] of [['light', 'light', null, 'on-light'], ['dark system', 'dark', null, 'on-dark'],
      ['forced Dark on a light system', 'light', 'dark', 'on-dark'], ['forced Light on a dark system', 'dark', 'light', 'on-light']]) {
      const tag = '[' + engine + ' ' + label + ']';
      const { ctx, page } = await open(browser, 1280, scheme);
      const shown = await page.evaluate(([f, h]) => {
        if (f) document.documentElement.setAttribute('data-theme', f);
        wnOpen(h.version, h.highlights);
        return [...document.querySelectorAll('#wn-band .wn-badge img')].filter((i) => getComputedStyle(i).display !== 'none').map((i) => i.className);
      }, [forced, { version: VERSION, highlights: SERVED.mac.highlights }]);
      say(shown.length === 1 && shown[0] === want, tag + ' only the ' + want + ' badge shows in the band', JSON.stringify(shown));
      await ctx.close();
    }
    await browser.close();
  }
  console.log(fails.length ? '\n' + fails.length + ' FAILED' : '\nall good');
  process.exit(fails.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
