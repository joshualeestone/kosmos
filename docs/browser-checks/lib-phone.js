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
 * `<meta name="viewport" content="width=device-width, ...">`, 390 px wide):
 *   - `hasTouch: true` matches (hover: none), (pointer: coarse) and the phone query on both engines.
 *   - PHONE is `hasTouch` ONLY, on purpose. With `isMobile: true` on Chromium, a page holding a 600 px element reports
 *     `innerWidth` 608, not 390 (the mobile viewport widens to its content), so an arm that tests for sideways scroll
 *     as `scrollWidth > innerWidth` can no longer fail. With `hasTouch` alone, `innerWidth` stays 390 and the same page
 *     fails that test as it should. (WebKit kept 390 either way.)
 *   - touch cannot be added to an open context. On Chromium, CDP Emulation.setTouchEmulationEnabled does it for an
 *     open page: the media queries switch at once, the emulation survives a reload, and turning it off restores the
 *     mouse. The CDP session must stay attached: detaching it drops the emulation.
 *
 * Use PHONE in every newPage / newContext that means a phone. For a phone arm that resizes a page it shares with
 * desktop arms, use phoneAt(page, size) on Chromium: it RESIZES FIRST and then turns touch on. That order matters: a
 * 1280 px landscape page with touch is a tablet to the board (TABLET_LAYOUT_MQ), and turning touch on before narrowing
 * would flip the layout for a moment. Its off() turns touch off; the caller then resizes back, so the page is a narrow
 * mouse window for a moment on the way out, never a touch tablet.
 *
 * An arm that means a narrow MOUSE window (the desktop layout surviving narrow, or the contrast to a touch arm) opens
 * without PHONE on purpose, and says so with the marker NARROW_MOUSE in a comment, so the next sweep does not flag it.
 * An arm at a phone width whose rule under test reads width alone (usually beside a touch phone arm) says WIDTH_ONLY.
 * Older arms that still pass isMobile are kosmos#9787.
 */
const PHONE = Object.freeze({ hasTouch: true });

const engineOf = (page) => {
  const browser = page.context().browser();
  return browser && browser.browserType ? browser.browserType().name() : '';
};

/* Resize an open Chromium page to a phone size, then turn touch on, and prove the page is a phone (the board's phone
   query matches at that size). Returns an async off() that turns touch off and detaches; it leaves the size alone. */
async function phoneAt(page, size) {
  const engine = engineOf(page);
  if (engine !== 'chromium') throw new Error(`lib-phone phoneAt: CDP touch emulation is Chromium-only (this is ${engine || 'unknown'}); open a PHONE context instead`);
  await page.setViewportSize(size);
  const cdp = await page.context().newCDPSession(page);
  const off = async () => {
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: false })
      .catch((e) => console.log(`lib-phone: turning touch off failed (${e.message}); detaching drops it anyway (measured)`));
    await cdp.detach().catch((e) => console.log(`lib-phone: detaching the touch session failed (${e.message})`));
  };
  let is;
  try {
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    is = await page.evaluate(() => ({
      hoverNone: window.matchMedia('(hover: none)').matches,
      phone: window.matchMedia('(max-width: 40rem) and (hover: none)').matches,
      landscapePhone: window.matchMedia('(hover: none) and (orientation: landscape) and (max-height: 30rem) and (max-width: 56rem)').matches,
    }));
  } catch (e) {
    await off();
    throw e;
  }
  // A subset of the board's PNAV_PHONE_MQ on purpose (its (hover: none) forms): stricter than the board, never looser.
  if (!is.hoverNone || !(is.phone || is.landscapePhone)) {
    await off();
    throw new Error(`lib-phone phoneAt: the page is not a phone at ${size.width}x${size.height} with touch on ${JSON.stringify(is)}`);
  }
  return off;
}

/* For a file that runs the same arm on Chromium and WebKit on one shared page: phoneAt on Chromium; on any other engine
   only the resize, so the arm runs there as a narrow MOUSE window. Each caller says so in its own result label. */
async function phoneAtIfChromium(page, size) {
  if (engineOf(page) === 'chromium') return phoneAt(page, size);
  await page.setViewportSize(size);
  return async () => {};
}

module.exports = { PHONE, phoneAt, phoneAtIfChromium };
