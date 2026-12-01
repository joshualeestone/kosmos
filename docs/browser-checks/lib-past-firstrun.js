'use strict';

/**
 * kosmos#9519: get a check past the first-run screen, whenever it opens.
 *
 * A check loads the page with `networkidle` and dismisses first run if it is up. Looking once is a race: the page asks
 * GET /api/first-run after it starts, and on a slow machine that answer comes after the network has already been quiet
 * for half a second, so the screen opens after the look and every later click waits behind it (kosmos#4520 in one check;
 * measured for two more on kosmos#9519 by answering that request two seconds late: 6 of 6 red).
 *
 * So this waits until the page itself says it has asked and acted on the answer (FIRST_RUN_ASKED, set by firstRunBoot
 * whatever the answer was, an error included, and after the screen has been opened; not while the per-computer
 * choice screen waits for a person), dismisses the screen if it opened,
 * and waits until it has closed, since it closes only once the page's own POST to /api/first-run/complete has been
 * answered. It does not depend on how the page was served: a stubbed fetch and a file:// page say so too.
 *
 *   const { pastFirstRun } = require('./lib-past-firstrun.js');
 *   await page.goto(url, { waitUntil: 'networkidle' });
 *   await pastFirstRun(page);
 *
 * Call it after EVERY load of the page (a reload asks again). A check about first run itself does not use it.
 * Seeding beforehand (POST /api/first-run/complete before the page loads, as render-no-conflict-3729 does) is as good
 * where the check starts the board itself.
 */
async function pastFirstRun(page, { timeout = 30000 } = {}) {
  try {
    await page.waitForFunction(() => typeof FIRST_RUN_ASKED !== 'undefined' && FIRST_RUN_ASKED === true, null, { timeout, polling: 100 });   // not per frame: a background page draws none
  } catch (err) {
    if (err && err.name === 'TimeoutError') throw new Error('pastFirstRun: the page had not acted on /api/first-run within ' + timeout + ' ms');
    throw err;   // a closed page or a lost context is its own news
  }
  if (!(await page.isVisible('#firstrun'))) return false;
  /* Escape asks the page to close it; the page closes it when its POST is answered, and a POST that failed leaves it up
     with a second press needed. So it is pressed again while it is up: each press only after a look that still sees it. */
  for (const until = Date.now() + timeout; ;) {
    await page.keyboard.press('Escape');
    const gone = await page.waitForSelector('#firstrun', { state: 'hidden', timeout: 10000 }).then(() => true, () => false);
    if (gone) break;
    if (Date.now() > until) throw new Error('pastFirstRun: the first-run screen did not close within ' + timeout + ' ms of Escape');
  }
  return true;
}

module.exports = { pastFirstRun };
