'use strict';

/**
 * kosmos#9519: get a check past the first-run screen, whenever it opens.
 *
 * A check loads the page with `networkidle` and dismisses first run if it is up. Looking once is a race: the page asks
 * GET /api/first-run after it starts, and on a slow machine that answer comes after the network has already been quiet
 * for half a second, so the screen opens after the look and every later click waits behind it (kosmos#4520 in one check;
 * measured for two more on kosmos#9519 by answering that request two seconds late: 6 of 6 red).
 *
 * So this waits for the page's OWN first-run answer (its resource timing, which every engine keeps, says when it ended),
 * lets the page act on it, dismisses the screen if it opened, and waits until it has closed, since it closes only once
 * the page's own POST to /api/first-run/complete has been answered. Throws, saying which of these did not happen.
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
  await page.waitForFunction(() => performance.getEntriesByType('resource')
    .some((e) => { try { return new URL(e.name).pathname === '/api/first-run' && e.responseEnd > 0; } catch { return false; } }), null, { timeout })
    .catch(() => { throw new Error('pastFirstRun: the page never had an answer to /api/first-run within ' + timeout + ' ms'); });
  // The answer has ended; the page reads it and opens the screen in the same turn or the next. Two frames and a moment.
  await page.evaluate(() => new Promise((done) => { setTimeout(() => requestAnimationFrame(() => requestAnimationFrame(done)), 150); }));
  if (!(await page.isVisible('#firstrun'))) return false;
  /* Escape asks the page to close it; the page closes it when its POST is answered, and a POST that failed leaves it up
     with a second press needed. So it is pressed again every 3 s until it has closed. */
  for (const until = Date.now() + timeout; ;) {
    await page.keyboard.press('Escape');
    const gone = await page.waitForSelector('#firstrun', { state: 'hidden', timeout: 3000 }).then(() => true, () => false);
    if (gone) break;
    if (Date.now() > until) throw new Error('pastFirstRun: the first-run screen did not close within ' + timeout + ' ms of Escape');
  }
  return true;
}

module.exports = { pastFirstRun };
