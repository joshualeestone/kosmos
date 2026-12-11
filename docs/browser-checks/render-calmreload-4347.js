'use strict';

/**
 * kosmos#4347: a page the person is looking at reloads itself after an update, but only when nothing it shows could
 * be lost. Driven on the real page in a real browser: updateSafeReload (the page's own call when the served version
 * moves on) is called with a newer version, and the check reads whether the page actually reloaded.
 *
 * Holds checked (each must leave the page as it is): a real scroll of the mouse wheel in the last two minutes; the
 * cursor in a text box; a dialog open over the page; a chat scrolled up from its newest message. Then, with all of
 * those gone and the quiet aged past two minutes, the page reloads once, and the same version never reloads it twice.
 *
 * The scrolled chat is a `.thread` box the check adds (a real agent thread needs a running agent); the page's own
 * threadAtBottom decides whether it is at its newest message, which is what the change reads.
 *
 *   AGENT_WORKFORCE_DATA=/tmp/cr PORT=17371 node server.js &
 *   NODE_PATH="$HOME/work/pw-runtime/node_modules" \
 *     KOSMOS_URL=http://127.0.0.1:17371 node docs/browser-checks/render-calmreload-4347.js /tmp/crshots
 *
 * HEADED by default. `HEADED=0` on a machine with no console session.
 */

const { chromium } = require('playwright');
const path = require('node:path');
const { pastFirstRun } = require('./lib-past-firstrun.js');

const URL = process.env.KOSMOS_URL || 'http://127.0.0.1:17371';
const OUT = process.argv[2] || '/tmp/crshots';
const NEWER = '9.9.9-calmreload';
const fail = [];
function chk(ok, label, extra) {
  console.log((ok ? 'PASS  ' : 'FAIL  ') + label + (extra ? '  ' + extra : ''));
  if (!ok) fail.push(label);
}

(async () => {
  let b = null;
  try {
    b = await chromium.launch({ headless: process.env.HEADED === '0' });
    const pg = await b.newPage({ viewport: { width: 1400, height: 800 } });
    const errs = [];
    pg.on('pageerror', (e) => errs.push(e.message));
    await pg.goto(URL, { waitUntil: 'networkidle' });
    await pastFirstRun(pg);
    await pg.waitForTimeout(600);

    /* One mark per page load: a reload clears it. The page's own poll is kept from reloading on its own by leaving
       SERVED_VERSION as the page set it; only the check's calls pass a newer version. */
    const mark = () => pg.evaluate(() => { window.__calmreload = (window.__calmreload || 0) + 1; sessionStorage.removeItem('kosmos-auto-reloaded'); });
    const alive = () => pg.evaluate(() => window.__calmreload === 1).catch(() => false);
    const ask = () => pg.evaluate((v) => updateSafeReload(v), NEWER).catch(() => 'navigated');   // eslint-disable-line no-undef
    const clear = () => pg.evaluate(() => {
      for (const e of document.querySelectorAll('[data-calmreload]')) e.remove();
      if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
      window.kosmosLastActivity = 0;
    });
    const fresh = await pg.evaluate(() => ({
      helpers: typeof updateSafeReload === 'function' && typeof updateQuietInFront === 'function',   // eslint-disable-line no-undef
      nothing: typeof updateNothingToLose === 'function' && updateNothingToLose() === true,   // eslint-disable-line no-undef
    }));
    chk(fresh.helpers, 'the page carries updateSafeReload and updateQuietInFront');
    chk(fresh.nothing, 'a fresh board has nothing to lose (drafts, typed words, attachments)', JSON.stringify(fresh));
    await mark();

    // 1. A real wheel scroll counts as the person being there: the reload waits two minutes.
    await clear();
    await pg.mouse.move(700, 400);
    await pg.mouse.wheel(0, 120);
    await pg.waitForTimeout(150);
    const wheelAt = await pg.evaluate(() => window.kosmosLastActivity);
    chk(wheelAt > 0 && Date.now() - wheelAt < 10000, 'a wheel scroll is recorded as activity', String(wheelAt));
    chk((await ask()) === false && (await alive()), 'held: scrolled a moment ago');

    // 2. The cursor in a text box.
    await clear();
    await pg.evaluate(() => { const t = document.createElement('textarea'); t.dataset.calmreload = 'box'; document.body.appendChild(t); t.focus(); });
    await pg.evaluate(() => { window.kosmosLastActivity = 0; });
    chk((await ask()) === false && (await alive()), 'held: the cursor is in a text box');

    // 3. A dialog open over the page.
    await clear();
    await pg.evaluate(() => {
      const d = document.createElement('div'); d.dataset.calmreload = 'dialog'; d.setAttribute('role', 'dialog');
      d.style.cssText = 'position:fixed;top:80px;left:80px;width:200px;height:80px;background:#fff;z-index:9999';
      d.textContent = 'A dialog'; document.body.appendChild(d);
    });
    chk((await ask()) === false && (await alive()), 'held: a dialog is open over the page');

    // 4. A chat scrolled up from its newest message, then the same chat at its newest message.
    await clear();
    await pg.evaluate(() => {
      const t = document.createElement('div'); t.dataset.calmreload = 'thread'; t.className = 'thread';
      t.style.cssText = 'position:fixed;top:80px;left:80px;width:300px;height:200px;overflow-y:auto;z-index:9999;background:#fff';
      for (let i = 0; i < 60; i++) { const p = document.createElement('p'); p.textContent = 'Message ' + i; t.appendChild(p); }
      document.body.appendChild(t); t.scrollTop = 0;
    });
    const up = await pg.evaluate(() => { const t = document.querySelector('[data-calmreload="thread"]'); return { top: t.scrollTop, at: threadAtBottom(t) }; });   // eslint-disable-line no-undef
    chk(up.at === false, 'the added chat reads as scrolled up', JSON.stringify(up));
    chk((await ask()) === false && (await alive()), 'held: a chat is scrolled up from its newest message');
    await pg.screenshot({ path: path.join(OUT, 'calmreload-held-thread.png'), clip: { x: 0, y: 0, width: 700, height: 400 } });
    await pg.evaluate(() => { const t = document.querySelector('[data-calmreload="thread"]'); t.scrollTop = t.scrollHeight; window.kosmosLastActivity = 0; });
    const atNewest = await pg.evaluate(() => threadAtBottom(document.querySelector('[data-calmreload="thread"]')));   // eslint-disable-line no-undef
    chk(atNewest === true, 'CONTROL: the same chat at its newest message reads as at the bottom');

    // 5. Nothing open and quiet for two minutes: the page reloads itself, once.
    await clear();
    const quiet = await pg.evaluate(() => updateQuietInFront());   // eslint-disable-line no-undef
    chk(quiet === true, 'CONTROL: with nothing open and no recent activity the page reads as quiet');
    const nav = pg.waitForNavigation({ waitUntil: 'networkidle', timeout: 20000 }).then(() => true, () => false);
    await ask();
    const reloaded = await nav;
    chk(reloaded, 'reloaded: nothing open, nothing to lose, quiet for two minutes');
    chk(!(await alive()), 'the page is a new load (the mark is gone)');
    await pastFirstRun(pg);   // a reload asks for first run again
    const once = await pg.evaluate((v) => ({ key: sessionStorage.getItem('kosmos-auto-reloaded'), again: updateSafeReload(v) }), NEWER);   // eslint-disable-line no-undef
    chk(once.key === NEWER && once.again === false, 'the same version never reloads the page twice', JSON.stringify(once));
    await pg.evaluate(() => sessionStorage.removeItem('kosmos-auto-reloaded'));

    chk(errs.length === 0, 'no page errors', errs.join(' | '));
  } catch (e) {
    chk(false, 'the check ran to the end', e && e.message);
  } finally {
    if (b) await b.close().catch(() => {});
  }
  console.log(fail.length ? 'FAILED: ' + fail.length : 'ALL PASS');
  process.exit(fail.length ? 1 : 0);
})();
