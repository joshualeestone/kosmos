'use strict';
// Browser-check-surface: sbadge

/**
 * kosmos#10934 (Josh 12-12 16:56): Apple's App Store badge kept up at the bottom left of the desktop app, with an X on
 * hover that hides it for 30 days. The page and the two badge files from web/icons, served on a stub http origin (WebKit
 * does not route file:// requests), no board, in Chromium and WebKit:
 *  - 1280x800, light: the badge sits 16 px from the left and bottom edges, links to the App Store listing, and its black
 *    artwork has loaded at 40 px high; the X is not shown;
 *  - the pointer on the badge shows the X at its top right; Tab reaches the badge, then the X (the X shows on focus);
 *  - a click on the X removes the badge and keeps the time; a reload leaves it out; a close 31 days old shows it again;
 *  - dark (the system's): the white artwork shows and the black does not;
 *  - a phone (393 wide, touch, no hover) and the iPhone app's mark (html.kapptabs) at 1280: no badge on screen;
 *  - review 1: a window 1100 wide, a 1280 touch screen with no hover, and My Agents folded: no badge on screen;
 *  - no page error.
 *
 *   NODE_PATH="$HOME/work/pw-runtime/node_modules" node docs/browser-checks/render-storebadge-10934.js
 */

const nodePath = require('node:path');
const fs = require('node:fs');
let pw;
try { pw = require('playwright'); }
catch { console.log('render-storebadge-10934: playwright is not on NODE_PATH - SKIPPED, not passed.'); process.exit(0); }

const ROOT = nodePath.join(__dirname, '..', '..');
const PAGE = nodePath.join(ROOT, 'web', 'index.html');
const ORIGIN = 'http://kosmos-storebadge.test';
const STORE = 'https://apps.apple.com/us/app/kosmos-ai-agent-manager/id6824041543';
const KEY = 'kosmos.storeBadge.closedAt';
const fails = [];
const say = (ok, label, extra) => { console.log((ok ? 'PASS  ' : 'FAIL  ') + label + (extra ? '  ' + extra : '')); if (!ok) fails.push(label); };

async function open(browser, opts, before) {
  const ctx = await browser.newContext(Object.assign({ viewport: { width: 1280, height: 800 }, colorScheme: 'light' }, opts));
  await ctx.route(ORIGIN + '/**', (r) => {
    const p = new URL(r.request().url()).pathname;
    if (p === '/') return r.fulfill({ status: 200, contentType: 'text/html', body: fs.readFileSync(PAGE) });
    const m = p.match(/^\/icons\/(app-store-(?:black|white)\.svg)$/);
    if (m) return r.fulfill({ status: 200, contentType: 'image/svg+xml', body: fs.readFileSync(nodePath.join(ROOT, 'web', 'icons', m[1])) });
    return r.fulfill({ status: 404, contentType: 'application/json', body: '{}' });
  });
  if (before) await ctx.addInitScript(before);
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => { if (!/due to access control checks/.test(e.message)) errs.push(e.message); });
  await page.goto(ORIGIN + '/');
  return { ctx, page, errs };
}
// What a person sees of the badge: its box, the X's, and which artwork is drawn.
const look = (page) => page.evaluate(() => {
  const b = document.getElementById('sbadge');
  if (!b) return { present: false };
  const cs = getComputedStyle(b);
  const r = b.getBoundingClientRect();
  const x = document.getElementById('sbadge-x');
  const xs = getComputedStyle(x), xr = x.getBoundingClientRect();
  const a = b.querySelector('a');
  const img = (c) => { const i = b.querySelector('img.' + c); return { shown: getComputedStyle(i).display !== 'none', loaded: i.complete && i.naturalWidth > 0, h: i.getBoundingClientRect().height }; };
  return { present: true, shown: cs.display !== 'none' && r.width > 0, left: r.left, bottom: innerHeight - r.bottom, right: r.right, top: r.top,
    href: a.getAttribute('href'), xShown: Number(xs.opacity) > 0.5 && xs.pointerEvents !== 'none', xCx: xr.left + xr.width / 2, xCy: xr.top + xr.height / 2,
    light: img('on-light'), dark: img('on-dark') };
});
const settle = (page) => page.waitForFunction(() => { const i = document.querySelector('#sbadge img.on-light'); return !i || i.complete; }, null, { timeout: 15000 }).catch(() => {});

(async () => {
  for (const engine of ['chromium', 'webkit']) {
    let browser;
    try { browser = await pw[engine].launch({ headless: process.env.HEADED === '0' }); }
    catch (err) { say(false, '[' + engine + '] could not start a browser', err && err.message ? err.message.split('\n')[0] : String(err)); continue; }
    const tag = '[' + engine + ']';

    // A desktop, light, never closed.
    {
      const { ctx, page, errs } = await open(browser, {});
      await settle(page);
      const r = await look(page);
      say(r.present && r.shown, tag + ' the badge is on screen', JSON.stringify(r).slice(0, 200));
      if (r.present) {
        say(Math.abs(r.left - 16) <= 1 && Math.abs(r.bottom - 16) <= 1, tag + ' it sits 16 px from the left and the bottom', 'left ' + r.left + ', bottom ' + r.bottom);
        say(r.href === STORE, tag + ' it links to the App Store listing', r.href);
        say(r.light.shown && r.light.loaded && Math.abs(r.light.h - 40) < 0.5 && !r.dark.shown, tag + ' light: the black artwork, loaded, 40 px high; the white one hidden', JSON.stringify([r.light, r.dark]));
        say(!r.xShown, tag + ' the X is hidden until the pointer or the keyboard comes');
        await page.hover('#sbadge > a');
        await page.waitForTimeout(250);
        const h = await look(page);
        say(h.xShown && h.xCx >= h.right - 12 && h.xCx <= h.right + 12 && h.xCy >= h.top - 12 && h.xCy <= h.top + 12,
          tag + ' the pointer on it shows the X at its top right', JSON.stringify({ xShown: h.xShown, xCx: h.xCx, xCy: h.xCy, right: h.right, top: h.top }));
        await page.mouse.move(640, 300);
        await page.waitForTimeout(250);
        say(!(await look(page)).xShown, tag + ' the pointer away hides the X again');
        // The keyboard. Chromium: Tab goes from the badge to its X. WebKit (the Mac app) skips links on Tab by default, so
        // there the X, a button, is reached on its own: focusing it must show it.
        if (engine === 'chromium') {
          await page.focus('#sbadge > a');
          const k1 = await page.evaluate(() => document.activeElement && document.activeElement.closest('#sbadge') ? document.activeElement.tagName : '');
          await page.keyboard.press('Tab');
          await page.waitForTimeout(200);
          const k2 = await page.evaluate(() => document.activeElement ? document.activeElement.id : '');
          say(k1 === 'A' && k2 === 'sbadge-x' && (await look(page)).xShown, tag + ' Tab goes from the badge to its X, and the X shows', k1 + ' -> ' + k2);
        } else {
          await page.focus('#sbadge-x');
          await page.waitForTimeout(200);
          say((await look(page)).xShown, tag + ' the X shows while it has the keyboard focus');
        }
        await page.hover('#sbadge > a');
        await page.waitForTimeout(250);
        // The X: gone, and the time kept.
        await page.click('#sbadge-x');
        const after = await page.evaluate((k) => ({ gone: !document.getElementById('sbadge'), cls: document.body.classList.contains('has-sbadge'), kept: localStorage.getItem(k) }), KEY);
        say(after.gone && !after.cls && /^\d{13}$/.test(String(after.kept)), tag + ' the X removes the badge and keeps the time', JSON.stringify(after));
        await page.reload();
        await settle(page);
        say(!(await look(page)).present, tag + ' a reload after the close leaves it out');
      }
      say(errs.length === 0, tag + ' no page error', errs.join(' | ').slice(0, 300));
      await ctx.close();
    }
    // A close 31 days old: back (CONTROL for the reload above).
    {
      const { ctx, page } = await open(browser, {}, `try { localStorage.setItem('${KEY}', String(Date.now() - 31 * 864e5)); } catch {}`);
      await settle(page);
      say((await look(page)).shown === true, tag + ' a close 31 days old: the badge is back');
      await ctx.close();
    }
    // Dark, by the system.
    {
      const { ctx, page } = await open(browser, { colorScheme: 'dark' });
      await page.waitForFunction(() => { const i = document.querySelector('#sbadge img.on-dark'); return !i || i.complete; }, null, { timeout: 15000 }).catch(() => {});
      const r = await look(page);
      say(r.present && r.dark.shown && r.dark.loaded && !r.light.shown, tag + ' dark: the white artwork shows, the black does not', JSON.stringify([r.light, r.dark]));
      await ctx.close();
    }
    // A phone: narrow, touch, no hover.
    {
      const { ctx, page } = await open(browser, { viewport: { width: 393, height: 852 }, hasTouch: true, isMobile: engine === 'chromium' });
      await settle(page);
      const r = await look(page);
      say(!r.present || !r.shown, tag + ' a phone: no badge on screen', JSON.stringify({ present: r.present, shown: r.shown }));
      await ctx.close();
    }
    // Review 1: only where the corner is free. 1100 wide (below the board's 1160 side-column width): the composer starts at
    // the left edge, so no badge. A wide touch screen with no hover (an iPad held sideways): no badge, the (hover: none)
    // half on its own. My Agents folded to 60 px: no badge. CONTROL for all three: the 1280 desktop arm above shows it.
    for (const [what, opts, after] of [
      ['a window 1100 wide', { viewport: { width: 1100, height: 800 } }, null],
      ['a 1280 touch screen with no hover', { viewport: { width: 1280, height: 800 }, hasTouch: true, isMobile: engine === 'chromium' }, null],
      ['My Agents folded (body.myagents-folded)', {}, () => document.body.classList.add('myagents-folded')]]) {
      const { ctx, page } = await open(browser, opts);
      await settle(page);
      if (after) await page.evaluate(after);
      const r = await look(page);
      say(!r.present || !r.shown, tag + ' ' + what + ': no badge on screen', JSON.stringify({ present: r.present, shown: r.shown }));
      await ctx.close();
    }
    // The iPhone app's mark, at desktop width (an iPad in the app is wide). The app marks the page (ShellLogic's mark
    // script); whenever the mark lands, the CSS takes the badge off screen. CONTROL: the same page before the mark shows it.
    {
      const { ctx, page } = await open(browser, {});
      await settle(page);
      const before = await look(page);
      await page.evaluate(() => document.documentElement.classList.add('kapptabs'));
      const r = await look(page);
      say(before.shown === true && (!r.present || !r.shown), tag + ' inside the iPhone app (html.kapptabs): no badge on screen (CONTROL: shown before the mark)',
        JSON.stringify({ before: before.shown, present: r.present, shown: r.shown }));
      await ctx.close();
    }
    await browser.close();
  }
  console.log(fails.length ? 'render-storebadge-10934: ' + fails.length + ' FAILED' : 'render-storebadge-10934: all passed');
  process.exit(fails.length ? 1 : 0);
})();
