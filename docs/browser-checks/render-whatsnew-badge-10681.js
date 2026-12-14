'use strict';
// Browser-check-surface: whatsnew wn-badge

/**
 * kosmos#10681: What's New's "Now available on iPhone" item with Apple's App Store badge. Opens the real window
 * (wnOpen) with what a Mac board serves (engine/whatsnew.js readFull, so a key the board drops is dropped here too) for a
 * file led by the pool's App Store item (release/whats-new-pool.json), no board: the page and the two badge files from web/icons, served on a stub
 * http origin (WebKit does not route file:// requests), in Chromium and WebKit:
 *  - the badge link goes to the App Store listing, and its image has loaded (light: the black one);
 *  - Tab goes X, badge, "See everything", the iPhone band's badge (kosmos#11107), X, in WebKit too (which skips links on
 *    Tab unless the page moves focus); Shift+Tab from the X goes to the band's badge;
 *  - in a narrow window (393 px; What's New never opens on a phone, kosmos#7839) the badge sits under the words and the link is no wider than its artwork (the empty row is not a link);
 *  - dark, by the system or by a forced Dark on a light system, at 1280: the white badge shows and the black one does
 *    not (and the reverse on a light window);
 *  - a file whose only item has the badge, at 1280: the badge sits under the words, which keep at least 200 px;
 *  - no page error.
 *
 *   NODE_PATH="$HOME/work/pw-runtime/node_modules" node docs/browser-checks/render-whatsnew-badge-10681.js
 */

const nodePath = require('node:path');
const fs = require('node:fs');
let pw;
try { pw = require('playwright'); }
catch { console.log('render-whatsnew-badge-10681: playwright is not on NODE_PATH - SKIPPED, not passed.'); process.exit(0); }

const ROOT = nodePath.join(__dirname, '..', '..');
const PAGE = nodePath.join(ROOT, 'web', 'index.html');
const FILE = nodePath.join(ROOT, 'web', 'whats-new.json');
const VERSION = JSON.parse(fs.readFileSync(FILE, 'utf8')).version;
// The window as a Mac board serves it, led by the pool's App Store item: from the pool, so this check still has a badge to
// draw after that item has shipped and the built file no longer carries it.
function badgedServed(root, version, file) {
  // The pool's App Store item (shipped or not), ahead of the built file's other items, through engine/whatsnew.js readFull.
  const pool = JSON.parse(fs.readFileSync(nodePath.join(root, 'release', 'whats-new-pool.json'), 'utf8'));
  const item = pool.items.find((i) => i.badge === 'app-store');
  if (!item) return null;
  const built = JSON.parse(fs.readFileSync(file, 'utf8'));
  const others = (built.highlights || []).filter((h) => h.badge === undefined && h.title !== item.title);
  const tmp = nodePath.join(fs.mkdtempSync(nodePath.join(require('node:os').tmpdir(), 'wnbadge-')), 'whats-new.json');
  try {
    fs.writeFileSync(tmp, JSON.stringify({ version, highlights: [{ icon: item.icon, title: item.title, line: item.line, badge: item.badge }, ...others].slice(0, 5) }));
    return require(nodePath.join(root, 'engine', 'whatsnew.js')).readFull(version, tmp, 'darwin');
  } finally { try { fs.rmSync(nodePath.dirname(tmp), { recursive: true, force: true }); } catch { /* a temp folder left behind */ } }
}
const SERVED = badgedServed(ROOT, VERSION, FILE);
const ORIGIN = 'http://kosmos-badge.test';
const STORE = 'https://apps.apple.com/us/app/kosmos-ai-agent-manager/id6824041543';
const fails = [];
const say = (ok, label, extra) => { console.log((ok ? 'PASS  ' : 'FAIL  ') + label + (extra ? '  ' + extra : '')); if (!ok) fails.push(label); };

(async () => {
  if (!SERVED || !SERVED.highlights.some((h) => h.badge === 'app-store')) {
    say(false, 'the pool has no App Store item, or the window would not show it', JSON.stringify(SERVED));
    process.exit(1);
  }
  for (const engine of ['chromium', 'webkit']) {
    let browser;
    try { browser = await pw[engine].launch({ headless: process.env.HEADED === '0' }); }
    catch (err) { say(false, '[' + engine + '] could not start a browser', err && err.message ? err.message.split('\n')[0] : String(err)); continue; }
    for (const w of [393, 1280]) {
      const tag = '[' + engine + ' ' + w + ']';
      const ctx = await browser.newContext({ viewport: { width: w, height: 850 }, colorScheme: 'light' });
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
      await page.evaluate((s) => wnOpen(s.version, s.highlights), { version: VERSION, highlights: SERVED.highlights });
      await page.waitForFunction(() => { const i = document.querySelector('#wn-tiles .wn-badge img.on-light'); return i && i.complete; }, null, { timeout: 15000 }).catch(() => {});
      const r = await page.evaluate(() => {
        const a = document.querySelector('#wn-tiles .wn-badge');   // the item's, not the band's (kosmos#11107)
        if (!a) return { error: 'no .wn-badge in the window' };
        const img = a.querySelector('img.on-light');
        const words = a.closest('.wn-tile').querySelector('.wn-words').getBoundingClientRect();
        const ar = a.getBoundingClientRect(), ir = img.getBoundingClientRect();
        return { href: a.href, loaded: img.complete && img.naturalWidth > 0, aw: Math.round(ar.width), iw: Math.round(ir.width), ih: Math.round(ir.height),
          below: ar.top >= words.bottom - 1, beside: ar.left >= words.right - 1 };
      });
      if (r.error) { say(false, tag + ' ' + r.error); await ctx.close(); continue; }
      say(r.href === STORE, tag + ' the badge links to the App Store listing', r.href);
      say(r.loaded && r.ih === 40, tag + ' the badge image loaded, 40 px high', JSON.stringify(r));
      say(r.aw <= r.iw + 2, tag + ' the link is no wider than its artwork', JSON.stringify(r));
      if (w === 393) say(r.below, tag + ' in a narrow window the badge sits under the words', JSON.stringify(r));
      else say(r.beside, tag + ' in a wide window the badge sits beside the words', JSON.stringify(r));
      // Keyboard: the window's own Tab handling.
      await page.focus('#wn-x');
      const order = [];
      for (let i = 0; i < 4; i++) {
        await page.keyboard.press('Tab');
        order.push(await page.evaluate(() => { const e = document.activeElement; return e.id || (e.closest('#wn-band') ? 'band-badge' : e.classList.contains('wn-badge') ? 'badge' : e.tagName); }));
      }
      say(order.join(',') === 'badge,wn-more,band-badge,wn-x', tag + ' Tab goes X, badge, See everything, band badge, X', order.join(','));
      await page.focus('#wn-x');
      await page.keyboard.press('Shift+Tab');
      const back = await page.evaluate(() => (document.activeElement.closest('#wn-band') ? 'band-badge' : document.activeElement.id));
      say(back === 'band-badge', tag + ' Shift+Tab from the X goes round to the band\'s badge', back);
      say(errs.length === 0, tag + ' no page error', errs.join(' | '));
      await ctx.close();
    }
    // The badge item alone (a platform's cut can leave only it): one 320px tile, the badge under the words.
    {
      const tag = '[' + engine + ' alone 1280]';
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 850 }, colorScheme: 'light' });
      await ctx.route(ORIGIN + '/**', (r) => {
        const p = new URL(r.request().url()).pathname;
        if (p === '/') return r.fulfill({ status: 200, contentType: 'text/html', body: fs.readFileSync(PAGE) });
        const m = p.match(/^\/icons\/(app-store-(?:black|white)\.svg)$/);
        if (m) return r.fulfill({ status: 200, contentType: 'image/svg+xml', body: fs.readFileSync(nodePath.join(ROOT, 'web', 'icons', m[1])) });
        return r.fulfill({ status: 404, contentType: 'application/json', body: '{}' });
      });
      const page = await ctx.newPage();
      await page.goto(ORIGIN + '/');
      const r = await page.evaluate((s) => {
        wnOpen(s.version, s.highlights.filter((h) => h.badge));
        const t = document.querySelector('#wn-tiles');
        const a = t.querySelector('.wn-badge'), w = t.querySelector('.wn-words').getBoundingClientRect();
        return { one: t.classList.contains('one'), tiles: t.children.length, below: a.getBoundingClientRect().top >= w.bottom - 1, wordsW: Math.round(w.width) };
      }, { version: VERSION, highlights: SERVED.highlights });
      say(r.one && r.tiles === 1, tag + ' one tile', JSON.stringify(r));
      say(r.below && r.wordsW >= 200, tag + ' the badge sits under the words, which keep their width', JSON.stringify(r));
      await ctx.close();
    }
    // Light and dark: the visible image is the one for the window's colour, whether the system or Settings chose it.
    for (const [label, scheme, forced, want] of [['light', 'light', null, 'on-light'], ['dark system', 'dark', null, 'on-dark'],
      ['forced Dark on a light system', 'light', 'dark', 'on-dark'], ['forced Light on a dark system', 'dark', 'light', 'on-light']]) {
      const tag = '[' + engine + ' ' + label + ']';
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 850 }, colorScheme: scheme });
      await ctx.route(ORIGIN + '/**', (r) => {
        const p = new URL(r.request().url()).pathname;
        if (p === '/') return r.fulfill({ status: 200, contentType: 'text/html', body: fs.readFileSync(PAGE) });
        const m = p.match(/^\/icons\/(app-store-(?:black|white)\.svg)$/);
        if (m) return r.fulfill({ status: 200, contentType: 'image/svg+xml', body: fs.readFileSync(nodePath.join(ROOT, 'web', 'icons', m[1])) });
        return r.fulfill({ status: 404, contentType: 'application/json', body: '{}' });
      });
      const page = await ctx.newPage();
      await page.goto(ORIGIN + '/');
      const shown = await page.evaluate(([f, s]) => {
        if (f) document.documentElement.setAttribute('data-theme', f);
        wnOpen(s.version, s.highlights);
        return [...document.querySelectorAll('#wn-tiles .wn-badge img')].filter((i) => getComputedStyle(i).display !== 'none').map((i) => i.className);
      }, [forced, { version: VERSION, highlights: SERVED.highlights }]);
      say(shown.length === 1 && shown[0] === want, tag + ' only the ' + want + ' badge shows', JSON.stringify(shown));
      await ctx.close();
    }
    await browser.close();
  }
  console.log(fails.length ? '\n' + fails.length + ' FAILED' : '\nall good');
  process.exit(fails.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
