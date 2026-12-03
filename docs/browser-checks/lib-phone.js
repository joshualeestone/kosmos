'use strict';
/* kosmos#9783: what a page check must pass to open a PHONE.
 *
 * Since kosmos#9608 (railkeep-9608) the board's phone is narrow AND touch: PNAV_PHONE_MQ and the phone @media rules in
 * web/index.html read `(max-width: 40rem) and (hover: none)` / `(pointer: coarse)`, and the tap-target rules read
 * `(hover: none)` or `(pointer: coarse)` alone. A page opened at a phone width with a mouse is a narrow DESKTOP window
 * now: it gets none of those, so an arm written for a phone that opens without touch tests something else and can
 * still pass.
 *
 * Measured 2026-12-03 (Playwright in ~/work/pw-runtime, Chromium and WebKit, a page with the board's
 * `<meta name="viewport" content="width=device-width, ...">`):
 *   - a context with `hasTouch: true` matches (hover: none), (pointer: coarse) and the phone query; so does
 *     `hasTouch: true, isMobile: true`. Without the viewport meta tag, isMobile lays a page out at 980 px and the phone
 *     query does NOT match, so a hermetic page built with setContent needs that tag too.
 *   - touch cannot be added to an open context. On Chromium, CDP Emulation.setTouchEmulationEnabled does it for an
 *     open page and the media queries switch at once (`ontouchstart` appears only after a reload; the board reads
 *     media queries, not that). The CDP session must stay attached: detaching it drops the emulation. Turning it off
 *     again restores the mouse, so a later desktop arm on the same page is a desktop again.
 *
 * Use PHONE in every newPage / newContext that means a phone. Use touchOn only for a phone arm that resizes a page it
 * shares with desktop arms, and only on Chromium (it throws elsewhere: open a PHONE context there instead).
 *
 * An arm that means a narrow MOUSE window (the desktop layout surviving narrow, or the contrast to a touch arm) opens
 * without PHONE on purpose, and says so with the marker NARROW_MOUSE in a comment, so the next sweep does not flag it.
 */
const PHONE = Object.freeze({ hasTouch: true, isMobile: true });

/* Turn touch on for an open Chromium page; returns an async off() that turns it off and detaches. */
async function touchOn(page) {
  const ctx = page.context();
  const browser = ctx.browser();
  const engine = browser && browser.browserType ? browser.browserType().name() : '';
  if (engine !== 'chromium') throw new Error(`lib-phone touchOn: CDP touch emulation is Chromium-only (this is ${engine || 'unknown'}); open a PHONE context instead`);
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  const on = await page.evaluate(() => window.matchMedia('(hover: none)').matches);
  if (!on) throw new Error('lib-phone touchOn: (hover: none) still does not match after CDP touch emulation');
  return async () => {
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: false });
    await cdp.detach().catch(() => {});
  };
}

/* For a file that runs the same arm on Chromium and WebKit on one shared page: touch on Chromium, and on any other engine
   a no-op that leaves the arm a narrow mouse window there (said in the result as `touched: false`). Use it only where
   opening a separate PHONE context would rewrite the arm; the Chromium pass is then the phone, the WebKit pass is not. */
async function touchOnIfChromium(page) {
  const browser = page.context().browser();
  const engine = browser && browser.browserType ? browser.browserType().name() : '';
  if (engine !== 'chromium') { const off = async () => {}; off.touched = false; return off; }
  const off = await touchOn(page); off.touched = true; return off;
}

module.exports = { PHONE, touchOn, touchOnIfChromium };
