'use strict';
// Browser-check-surface: plus-arrive plus-restore

/**
 * kosmos#11288 slice 6: the restore a company sends to this computer, in Settings, Kosmos+ (#plus-arrive). The shipped page
 * loaded from disk, no board: fetch is a small stand-in that answers as /api/org/restorekey and /api/org/restore do, and
 * every press is a real click, at a computer's width and a phone's, in Chromium and WebKit:
 *  - a code Kosmos+ has not confirmed says so, and offers nothing to restore;
 *  - waiting: the code, and that Kosmos+ has it; one confirmed before is never called unconfirmed;
 *  - released: whose work it is, one Restore, and the code still there;
 *  - Restore reads the list and starts the NEWEST one; while it runs the code cannot be removed, Stop asks first, and a
 *    stop on its way says so with no second Stop; a personal restore refused meanwhile keeps its reason on screen;
 *  - the end is said in the personal restore's words, with Open the copy, and the code is gone;
 *  - a newest backup that cannot be restored starts nothing: the list is shown with the reason, and an older one can be picked, which asks once;
 *  - a refusal is shown, a phone has no sideways scroll, and the page throws nothing.
 *
 *   NODE_PATH="$HOME/work/pw-runtime/node_modules" node docs/browser-checks/render-company-restore-11288.js
 *   SHOTS=<folder> also saves a picture of each state.
 */

const nodePath = require('node:path');
let pw;
try { pw = require('playwright'); }
catch { console.log('render-company-restore-11288: playwright is not on NODE_PATH - SKIPPED, not passed.'); process.exit(0); }

const PAGE = nodePath.join(__dirname, '..', '..', 'web', 'index.html');
const fails = [];
const say = (ok, label, extra) => { console.log((ok ? 'PASS  ' : 'FAIL  ') + label + (!ok && extra ? '  ' + extra : '')); if (!ok) fails.push(label); };

/* In the page: the board's two routes, from window.__b. */
function standIn() {
  const b = window.__b = { key: true, restore: { state: 'none', running: false, startedAt: null, last: null }, posts: [], backups: [], refuse: null };
  const code = '3f9a 21c0 7d4e 88b1 c25a 0f6e 91b3 d7a4 0be7 c4d2 56f8 1a9e e403 7bc5 a8d2 6f13';
  window.setInterval = () => 0;
  window.fetch = async (url, init) => {
    const answer = (j) => ({ ok: true, status: 200, json: async () => JSON.parse(JSON.stringify(j)) });
    if (url === '/api/org/restorekey') return answer(b.key ? { offer: false, key: { org: 'o', code, createdAt: Date.now() } } : { offer: true, key: null });
    if (url !== '/api/org/restore') return { ok: false, status: 404, json: async () => ({}) };
    if (!init || init.method !== 'POST') return answer(b.restore);
    const body = JSON.parse(init.body);
    b.posts.push(body);
    if (b.refuse) return answer({ ok: false, because: b.refuse });
    if (body.list) return answer({ ok: true, more: false, backups: b.backups });
    if (body.stop) return answer({ ok: true });
    b.restore = { ...b.restore, running: true, startedAt: Date.now() };
    return answer({ ok: true, startedAt: b.restore.startedAt });
  };
}

(async () => {
  for (const engine of ['chromium', 'webkit']) for (const width of [1280, 390]) {
    const tag = `[${engine} ${width}]`;
    let browser;
    try { browser = await pw[engine].launch({ headless: process.env.HEADED === '0' }); }
    catch (err) { say(false, tag + ' could not start a browser', String(err && err.message).split('\n')[0]); continue; }
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    const errs = [];
    page.on('pageerror', (e) => { if (!/due to access control checks/.test(e.message)) errs.push(e.message); });
    await page.addInitScript(standIn);
    await page.goto('file://' + PAGE);
    await page.waitForFunction(() => typeof plusArriveShow === 'function');
    await page.evaluate(() => {
      for (let a = document.getElementById('plus-restore'); a && a !== document.body; a = a.parentElement) { a.hidden = false; if (getComputedStyle(a).display === 'none') a.style.display = 'block'; }
      for (const d of document.querySelectorAll('[id^="s-sec-"]')) if (d.id !== 's-sec-plus') d.hidden = true;
    });
    const arrive = page.locator('#plus-arrive'), words = () => page.locator('#plus-arrive-say').innerText();
    const shown = (id) => page.locator('#plus-' + id).isVisible();
    /* What the board answers from now on, read by the page as it does at its next look. */
    const board = async (restore, more) => {
      await page.evaluate(([r, m]) => {
        Object.assign(window.__b, m || {});
        window.__b.restore = { running: false, startedAt: null, last: null, ...r };
        PLUS_ARRIVE.at = 0; PLUS_ARRIVE.reading = false; PLUS_RESTORE.at = 0;
        plusRestoreMaybe('acme');
      }, [restore, more]);
      await page.waitForTimeout(60);
    };
    const pic = async (name) => {
      if (process.env.SHOTS) await page.locator('#plus-restore').screenshot({ path: nodePath.join(process.env.SHOTS, `${name}-${engine}-${width}.png`) });
      const over = await page.evaluate(() => { const r = document.getElementById('plus-restore').getBoundingClientRect(); return [...document.querySelectorAll('#plus-restore *')].some((e) => e.getClientRects().length && e.getBoundingClientRect().right > r.right + 1); });
      say(!over, `${tag} ${name}: nothing runs past the panel's edge`);
    };
    const R = { id: 'ab'.repeat(32), email: 'pat@company.test' };
    const day = 86400, now = Math.floor(Date.now() / 1000);

    await board({ state: 'unreachable', because: 'Kosmos+ could not be reached.' });
    say(/not confirmed this code yet/.test(await words()) && !(await shown('arrive-go')) && await shown('restore-code'), tag + ' an unconfirmed code says so and offers no restore', await words());
    await pic('unconfirmed');

    await board({ state: 'unreachable', confirmed: true, because: 'Kosmos+ refused to hand over this restore.' });
    say(/^Kosmos\+ refused to hand over this restore\. Kosmos asks again/.test(await words()), tag + ' a code confirmed before is not called unconfirmed', await words());
    await board({ state: 'waiting' });
    say(/^This computer is ready to receive/.test(await words()) && await shown('restore-code') && await shown('restore-keep') && !(await shown('arrive-go')), tag + ' waiting: the code, and that Kosmos+ has it', await words());
    await pic('waiting');

    await board({ state: 'released', restore: R }, { backups: [{ key: 'new', epoch: 1, takenAt: now - day, problem: null }, { key: 'old', epoch: 1, takenAt: now - 9 * day, problem: null }] });
    say(/^pat@company\.test's backed up work is ready/.test(await words()) && /one backup, and then the code is used up/.test(await words()) && await shown('arrive-go') && await shown('restore-code') && !(await shown('restore-keep')), tag + ' released: whose work, one Restore, the code kept', await words());
    await pic('released');

    await board({ state: 'released', restore: R, otherRunning: true });
    say(/has to wait for it/.test(await words()) && !(await shown('arrive-go')) && !(await shown('arrive-see')), tag + ' while a personal restore runs it waits, and says so', await words());
    await board({ state: 'released', restore: R });
    await page.click('#plus-arrive-go');
    await page.waitForSelector('#plus-arrive-stop', { state: 'visible' });
    const posts = await page.evaluate(() => window.__b.posts);
    say(JSON.stringify(posts) === JSON.stringify([{ id: R.id, list: true }, { id: R.id, key: 'new' }]), tag + ' Restore starts the newest', JSON.stringify(posts));
    say(/^Restoring the backup from /.test(await words()) && !(await shown('restore-remove')) && !(await shown('arrive-go')), tag + ' running: which one, and the code cannot be removed', await words());
    say(await page.evaluate(() => document.activeElement.id) === 'plus-arrive-stop', tag + ' the keyboard is on Stop');
    await pic('running');
    await page.click('#plus-arrive-stop');
    say(await shown('arrive-ask') && (await page.evaluate(() => window.__b.posts.length)) === 2, tag + ' Stop asks first');
    await page.click('#plus-arrive-no');
    say(!(await shown('arrive-ask')) && await shown('arrive-stop'), tag + ' Keep going keeps it going');
    // The personal panel's refusal while this one holds the slot: kept by a read that says so, cleared by one that does not.
    const kept = await page.evaluate(async () => {
      const was = window.fetch, out = [];
      for (const otherRunning of [true, false]) {
        window.fetch = async () => ({ ok: true, json: async () => ({ running: false, startedAt: null, last: null, ...(otherRunning ? { otherRunning } : {}) }) });
        pbfMsg('A restore is already running on this computer.'); PBF.msgRunning = true;
        pbfRead(true);
        await new Promise((r) => setTimeout(r, 30));
        out.push(document.getElementById('pb-files-msg').textContent !== '');
      }
      window.fetch = was;
      return out;
    });
    say(kept[0] === true && kept[1] === false, tag + ' the personal panel keeps its refusal while this restore runs', JSON.stringify(kept));
    await page.click('#plus-arrive-stop');
    await page.click('#plus-arrive-yes');
    await page.waitForTimeout(60);
    say((await words()) === 'Stopping the restore.' && !(await shown('arrive-stop')) && !(await shown('arrive-ask'))
      && await page.evaluate(() => document.activeElement.id) === 'plus-arrive-say', tag + ' a stop on its way says so, keeps the keyboard, and offers no second Stop', await words());

    await board({ state: 'none', last: { ok: true, restored: 41, failed: 0, world: { id: 'w1', name: 'Restored: pat@company.test, Dec 16 (ab12)' }, details: { failed: [], leftOutAtBackup: 1, leftOut: [{ path: 'workers/ann/big.mov', why: 'too-big' }] } } }, { key: false });
    await page.waitForTimeout(60);
    say(/^Restored 41 files into Restored: pat@company\.test/.test(await words()) && await shown('arrive-open') && !(await shown('restore-code')), tag + ' the end: what came back, Open the copy, and no code', await words());
    say(await page.evaluate(() => document.activeElement.id) === 'plus-arrive-say', tag + ' the keyboard is on the result');
    say(await page.locator('#plus-arrive-leftout').isVisible(), tag + ' the file the backup left out is named');
    await pic('finished');

    await board({ state: 'released', restore: R, last: { ok: true, restored: 40, failed: 1, world: { id: 'w1', name: 'Restored: pat' }, details: { failed: [{ path: 'workers/ann/notes.md', why: 'x' }] } } }, { key: true });
    say(/can restore again/.test(await words()) && await shown('arrive-failed') && await shown('arrive-go'), tag + ' a file that failed is named, and the restore can be tried again', await words());

    await board({ state: 'released', restore: R }, { posts: [], backups: [{ key: 'new', epoch: 1, takenAt: now - day, problem: 'this backup cannot be opened' }, { key: 'old', epoch: 1, takenAt: now - 9 * day, problem: null }] });
    await page.click('#plus-arrive-go');
    await page.waitForSelector('#plus-arrive-list', { state: 'visible' });
    say((await page.evaluate(() => window.__b.posts.length)) === 1 && /newest backup cannot be restored/.test(await page.locator('#plus-arrive-msg').innerText())
      && (await page.locator('#plus-arrive-list button').count()) === 1, tag + ' a newest one that will not open starts nothing, and the older one is offered');
    await pic('list');
    await page.click('#plus-arrive-list button');
    say(/It is not the newest/.test(await page.locator('#plus-arrive-sure').innerText()) && (await page.evaluate(() => window.__b.posts.length)) === 1, tag + ' an older one asks once');
    await pic('older');
    await page.click('#plus-arrive-no');
    say(!(await shown('arrive-ask')) && await page.evaluate(() => document.activeElement.textContent) === 'Restore', tag + ' Not now goes back to its row');
    await page.evaluate(() => { window.__b.refuse = 'A restore is already running on this computer.'; });
    await page.click('#plus-arrive-list button');
    await page.click('#plus-arrive-yes');
    await page.waitForTimeout(60);
    say(/already running/.test(await page.locator('#plus-arrive-msg').innerText()) && !(await shown('arrive-stop')), tag + ' a refusal is shown');
    await board({ state: 'waiting' }, { refuse: null });
    say((await page.locator('#plus-arrive-msg').innerText()) === '', tag + ' and goes when what it was about has');
    await board({ state: 'released', restore: R, running: true, startedAt: Date.now(), arrived: true });
    say(/^The files are here/.test(await words()) && !(await shown('arrive-stop')), tag + ' once the files are here there is nothing to stop', await words());

    await board({ state: 'none', over: true }, { key: false, refuse: null });
    say(/That restore is over/.test(await words()) && !(await shown('arrive-go')), tag + ' a restore that is over says so', await words());
    say(!errs.length, tag + ' the page threw nothing', errs.join(' | '));
    await browser.close();
  }
  console.log(fails.length ? `${fails.length} FAILED` : 'ALL PASSED');
  process.exit(fails.length ? 1 : 0);
})();
