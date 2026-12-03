// Browser-check-surface: plus-devlist plus-devmsg
// Browser-check-functions: removedWords paintDevices
'use strict';
/**
 * #4824: after Remove on the Devices list, the person is told what the Remove reached, from the connector's
 * answer (kosmos#4803), and the line is still there after the list repaints (it used to be cleared by it).
 * Three answers, each through a real click on Remove then the confirm's Remove:
 *   told      -> signed_out true:  "Removed. Its current sign-in on your other computers ends too; it stays ..."
 *   not told  -> signed_out false: "Removed here. Kosmos+ could not confirm its sign-in was ended ..."
 *   old       -> neither field (a connector from before kosmos#4803): "Removed here. If you let it in on your
 *                other computers too, it still opens them ...", said as how it works, not as a failure
 * The line must still be there after one of the page's own 5 s polls has repainted the list (counted, not timed).
 * CONTROL: the next Remove click clears it, so a line that never clears cannot pass.
 * kosmos#9731: with the list saying removes_everywhere, the confirm offers "Remove here" and "Remove from every
 * computer"; the latter posts everywhere: true and says the other computers take it off. CONTROL: without the flag
 * neither the second button nor the "Remove here" label appears, and the confirm's Remove posts no everywhere.
 *
 *   HEADED=0 node docs/browser-checks/render-device-remove-4824.js [shotsDir]
 */
require('./lib-sandbox-home.js');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-devremove-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
process.env.AGENT_WORKFORCE_WORKERS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-devremove-workers-'));
process.env.AGENT_WORKFORCE_PROJECTS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-devremove-projects-'));
process.env.AGENT_WORKFORCE_LAUNCH = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-devremove-launch-'));
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_CONFIG_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-devremove-config-'));
process.env.AGENT_WORKFORCE_TMUX_BIN = '/bin/echo';

let chromium;
try { ({ chromium } = require('playwright')); }
catch { console.log('render-device-remove-4824: playwright not on NODE_PATH - SKIPPED, not passed.'); process.exit(0); }
const fleet = require('../../test-support/fleet');
const srv = require('../../server.js');

const SHOTS = process.argv[2] || null;
const fail = [];
function chk(ok, label, extra) {
  console.log((ok ? 'PASS  ' : 'FAIL  ') + label + (extra ? '  ' + extra : ''));
  if (!ok) fail.push(label);
}
const now = () => Math.floor(Date.now() / 1000);
const REMOTE = { configured: true, on: true, ok: true, enrolled: true, email: 'you@example.com', status: { state: 'up', address: 'josh0925-150pm.kosmosplus.com' } };
const ANSWERS = {
  told: { ok: true, removed: true, device_id: 'd-mac', local_cutoff: true, signed_out: true },
  'not-told': { ok: true, removed: true, device_id: 'd-mac', local_cutoff: true, signed_out: false },
  old: { ok: true, removed: true, device_id: 'd-mac' },
};

/* Arms a counter of the devices-list reads (GET /api/remote/devices) that START after the page's Remove answer has
   come back, and resolves once `n` of them have FINISHED (response read), or after `ms`. Started only after the
   answer, a poll that fired before the click cannot count; finished, the read has reached the page. */
function listReadsAfterRemove(page, n, ms) {
  return new Promise((resolve) => {
    let armed = false;
    const started = new Set();
    let done = 0;
    const finish = () => { page.off('response', onRes); page.off('request', onReq); page.off('requestfinished', onFin); clearTimeout(t); resolve(done); };
    const isList = (req) => req.method() === 'GET' && /\/api\/remote\/devices(\?|$)/.test(req.url());
    const onRes = (res) => { if (/\/api\/remote\/devices\/remove$/.test(res.url())) armed = true; };
    const onReq = (req) => { if (armed && isList(req)) started.add(req); };
    const onFin = (req) => { if (started.has(req)) { done += 1; if (done >= n) finish(); } };
    const t = setTimeout(finish, ms);
    page.on('response', onRes);
    page.on('request', onReq);
    page.on('requestfinished', onFin);
  });
}

async function open(browser, BASE, answer, listExtra) {
  const page = await browser.newPage({ viewport: { width: 1400, height: 950 } });
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  const json = (o) => ({ status: 200, contentType: 'application/json', body: JSON.stringify(o) });
  await page.route('**/api/remote', (route, req) => route.fulfill(json(req.method() === 'GET' ? REMOTE : { ok: true })));
  await page.route('**/api/remote/pending', (route) => route.fulfill(json({ devices: [], email: 'you@example.com', self_device_id: 'd-self' })));
  await page.route('**/api/remote/devices**', (route) => route.fulfill(json({ on: true, allowed: [{ device_id: 'd-mac', name: 'Mac browser', allowed_at: now() - 86400, last_seen: now() - 600 }], pending: [], self_device_id: 'd-self', ...(listExtra || {}) })));
  // Registered last, so it wins over the list route for this one path (Playwright tries the newest route first).
  await page.route('**/api/remote/devices/remove', (route) => route.fulfill(json(answer || { ok: true })));
  await page.goto(BASE, { waitUntil: 'networkidle' });
  if (await page.$('#firstrun:not([hidden])')) { await page.keyboard.press('Escape'); await page.waitForTimeout(400); }
  await page.evaluate(() => showTab('settings'));
  await page.click('#s-nav button[data-go="plus"]');
  await page.waitForSelector('#plus-devlist [data-dev="remove"]', { state: 'visible', timeout: 5000 });
  return { page, errs };
}

(async () => {
  fleet.install([fleet.agent('april', { state: 'idle', displayName: 'April', role: 'a researcher' })]);
  const server = await srv.start(0);
  const BASE = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ headless: process.env.HEADED === '0' });
  try {
    for (const [key, answer] of Object.entries(ANSWERS)) {
      const { page, errs } = await open(browser, BASE, answer);
      await page.click('#plus-devlist [data-dev="remove"]');
      const confirm = await page.textContent('#plus-devlist .confirm');
      chk(/It stops right away\. It can ask again by signing in\./.test(confirm || ''), key + ': the confirm says only what Remove always does', JSON.stringify(confirm));
      // Past the repaint the Remove triggers AND past one of the page's own 5 s polls (paintPlus repaints the list):
      // two list reads that started after the Remove answer and have finished, then one tick for the paint.
      const readsP = listReadsAfterRemove(page, 2, 14000);
      await page.click('#plus-devlist [data-dev="removeyes"]');
      const reads = await readsP;
      await page.waitForTimeout(300);
      chk(reads >= 2, key + ': the list was repainted twice after the Remove answer (the click, then a poll)', 'reads=' + reads);
      const said = (await page.textContent('#plus-devmsg') || '').trim();
      const visible = await page.evaluate(() => { const e = document.getElementById('plus-devmsg'); return !!(e && e.getBoundingClientRect().height > 0); });
      if (key === 'told') chk(/^Removed\. Its current sign-in on your other computers ends too; it stays allowed there until you remove it there\.$/.test(said) && visible, key + ': says the other computers are reached, and it is still showing after the repaint', JSON.stringify(said));
      else if (key === 'old') chk(/^Removed here\. If you let it in on your other computers too, it still opens them/.test(said) && !/could not/.test(said) && visible, 'old: said as how an older connector works, still showing after the repaint', JSON.stringify(said));
      else chk(/^Removed here\. Kosmos\+ could not confirm its sign-in was ended/.test(said) && visible, key + ': says Kosmos+ could not confirm its sign-in was ended, still showing after the repaint', JSON.stringify(said));
      if (key !== 'old') chk(!/could not record/.test(said), key + ': no cutoff line when the connector recorded one', JSON.stringify(said));
      chk(!/[\u2014]/.test(said), key + ': no em dash');
      chk(errs.length === 0, key + ': no page errors', errs.join(' | '));
      if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, 'device-remove-4824-' + key + '.png') }); }
      await page.close();
    }
    // CONTROL: the next Remove click clears the line, so the arms above are not passing on a line nothing clears.
    {
      const { page } = await open(browser, BASE, ANSWERS.told);
      await page.click('#plus-devlist [data-dev="remove"]');
      await page.click('#plus-devlist [data-dev="removeyes"]');
      await page.waitForTimeout(800);
      const before = (await page.textContent('#plus-devmsg') || '').trim();
      await page.click('#plus-devlist [data-dev="remove"]');
      await page.waitForTimeout(800);
      const after = (await page.textContent('#plus-devmsg') || '').trim();
      chk(before.length > 0 && after === '', 'control: the next Remove clears what the last one said', JSON.stringify({ before, after }));
      await page.close();
    }
    // CONTROL: the measurement can see a repaint that clears the line. With what the Remove said forgotten (as the
    // old page did on every repaint), the same wait for a poll must find the line empty.
    {
      const { page } = await open(browser, BASE, ANSWERS.told);
      await page.click('#plus-devlist [data-dev="remove"]');
      const readsP = listReadsAfterRemove(page, 2, 14000);
      await page.click('#plus-devlist [data-dev="removeyes"]');
      await page.waitForFunction(() => document.getElementById('plus-devmsg').textContent.trim().length > 0, null, { timeout: 5000 });
      await page.evaluate(() => { ASK.said = ''; });
      await readsP;
      await page.waitForTimeout(300);
      const said = (await page.textContent('#plus-devmsg') || '').trim();
      chk(said === '', 'control: a poll after the line is forgotten does clear it, so the arms above can see a clearing repaint', JSON.stringify(said));
      await page.close();
    }
    // kosmos#9731: Remove everywhere, offered only when the list says this Kosmos+ takes it.
    for (const [key, extra] of [['everywhere', { removes_everywhere: true }], ['unasked', { removes_everywhere: true }], ['no-everywhere', {}],
      ['computer-row', { removes_everywhere: true, allowed: [{ device_id: 'computer:' + 'a'.repeat(32), name: 'Studio Mac', allowed_at: now() - 86400, last_seen: now() - 600 }] }]]) {
      const answer = { ok: true, removed: true, device_id: 'd-mac', local_cutoff: true, signed_out: true, ...(key === 'everywhere' ? { everywhere_asked: true } : {}) };
      const { page, errs } = await open(browser, BASE, answer, extra);
      const bodies = [];
      page.on('request', (req) => { if (/\/api\/remote\/devices\/remove$/.test(req.url())) bodies.push(req.postDataJSON()); });
      await page.click('#plus-devlist [data-dev="remove"]');
      // The confirm is drawn by the repaint the click starts (after a list read): wait for it, then look.
      await page.waitForSelector('#plus-devlist [data-dev="removeyes"]', { state: 'visible', timeout: 5000 });
      const all = await page.$('#plus-devlist [data-dev="removeall"]');
      const yesText = ((await page.textContent('#plus-devlist [data-dev="removeyes"]')) || '').trim();
      if (key === 'unasked') {
        // Review 2: the person asked for every computer, the answer does not say Kosmos+ was asked: said plainly.
        if (all) await all.click();
        await page.waitForFunction(() => document.getElementById('plus-devmsg').textContent.trim().length > 0, null, { timeout: 5000 }).catch(() => {});
        const said = (await page.textContent('#plus-devmsg') || '').trim();
        chk(/^Removed\. Kosmos\+ was not asked to take it off your other computers, so remove it on each of them too\.$/.test(said), 'unasked: says Kosmos+ was not asked (its sign-in did end: signed_out true)', JSON.stringify(said));
      } else if (key === 'everywhere') {
        chk(!!all && yesText === 'Remove here', 'everywhere: the confirm offers Remove here and Remove from every computer', JSON.stringify({ all: !!all, yesText }));
        chk(/Remove here takes it off this computer's list right away; Remove from every computer also asks Kosmos\+ to take it off the lists of all your computers\./.test((await page.textContent('#plus-devlist .confirm')) || ''), 'everywhere: the confirm says what each one does');
        if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, 'device-remove-9731-confirm.png') }); }
        if (all) await all.click();
        await page.waitForFunction(() => document.getElementById('plus-devmsg').textContent.trim().length > 0, null, { timeout: 5000 }).catch(() => {});
        const said = (await page.textContent('#plus-devmsg') || '').trim();
        chk(bodies.length === 1 && bodies[0] && bodies[0].everywhere === true && bodies[0].device_id === 'd-mac', 'everywhere: Remove from every computer posts everywhere: true', JSON.stringify(bodies));
        chk(/^Removed\. Your other computers take it off their lists too, each the next time it checks in with Kosmos\+/.test(said), 'everywhere: says the other computers take it off', JSON.stringify(said));
        chk(!/[\u2014]/.test(said), 'everywhere: no em dash');
        // The page's own words for the other everywhere answers (review 1): a cutoff it could not record is still said,
        // and a device that was not on this list is not taken off "too".
        const w = await page.evaluate(() => ({
          nocut: removedWords({ removed: true, everywhere_asked: true, signed_out: true, local_cutoff: false }),
          notlisted: removedWords({ removed: false, everywhere_asked: true, signed_out: true, local_cutoff: true }),
          owed: removedWords({ removed: true, everywhere_asked: true, signed_out: false, local_cutoff: true }),
          notlistedNocut: removedWords({ removed: false, everywhere_asked: true, signed_out: true, local_cutoff: false }),
          notlistedOwed: removedWords({ removed: false, everywhere_asked: true, signed_out: false, local_cutoff: true }),
          unread: removedWords(null, true),
          unaskedNocut: removedWords({ removed: true, signed_out: false, local_cutoff: false }, true),
          unaskedNotlisted: removedWords({ removed: false, signed_out: true, local_cutoff: false }, true),
          plainWidened: removedWords({ removed: true, everywhere_asked: true, signed_out: true, local_cutoff: true }),
        }));
        chk(/could not record the end of its current sign-in/.test(w.nocut), 'everywhere: a cutoff not recorded is still said', JSON.stringify(w.nocut));
        chk(/^It was not on this computer's list\. Your other computers take it off their lists, each/.test(w.notlisted), 'everywhere: not on this list, so no "too"', JSON.stringify(w.notlisted));
        chk(/^It was not on this computer's list\. Kosmos\+ has not taken the request yet.*keeps asking while Remote access is on here/.test(w.notlistedOwed), 'everywhere: not on this list and not taken, still retried (the relay owes it either way)', JSON.stringify(w.notlistedOwed));
        chk(/^We could not read what happened\./.test(w.unread), 'everywhere: an unreadable answer claims nothing', JSON.stringify(w.unread));
        chk(/^Removed here\. Kosmos\+ was not asked.*could not record the end/.test(w.unaskedNocut), 'unasked: keeps the cutoff line', JSON.stringify(w.unaskedNocut));
        chk(/^It was not on this computer's list\. Kosmos\+ was not asked/.test(w.unaskedNotlisted) && !/could not record/.test(w.unaskedNotlisted), 'unasked, not on this list: no cutoff worry', JSON.stringify(w.unaskedNotlisted));
        chk(/^Removed\. Your other computers take it off their lists too/.test(w.plainWidened), 'a plain Remove the tunnel widened to everywhere (an owed request): said as everywhere', JSON.stringify(w.plainWidened));
        chk(!/could not record/.test(w.notlistedNocut), 'everywhere: no cutoff worry for a device that was not on this list', JSON.stringify(w.notlistedNocut));
        chk(/Kosmos\+ has not taken the request yet/.test(w.owed) && !/could not record/.test(w.owed), 'everywhere: not yet taken, said as owed', JSON.stringify(w.owed));
        if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, 'device-remove-9731-everywhere.png') }); }
      } else if (key === 'computer-row') {
        // kosmos#9731: a computer leaves by Remove this computer on itself, so its row never offers everywhere.
        chk(!all && yesText === 'Remove', 'computer-row: no Remove from every computer on a computer\'s row, even with the flag', JSON.stringify({ all: !!all, yesText }));
      } else {
        chk(!all && yesText === 'Remove', 'control: without removes_everywhere, no second button and the confirm reads Remove', JSON.stringify({ all: !!all, yesText }));
        chk(!/Remove here takes it off/.test((await page.textContent('#plus-devlist .confirm')) || ''), 'control: no two-choice sentence without the flag');
        const sent = page.waitForRequest((req) => /\/api\/remote\/devices\/remove$/.test(req.url()), { timeout: 5000 }).catch(() => null);
        await page.click('#plus-devlist [data-dev="removeyes"]');
        await sent;
        chk(bodies.length === 1 && bodies[0] && !('everywhere' in bodies[0]), 'control: the confirm\'s Remove posts no everywhere', JSON.stringify(bodies));
      }
      chk(errs.length === 0, key + ': no page errors', errs.join(' | '));
      await page.close();
    }
    // One Remove at a time: while the connector is still telling Kosmos+ (slow; bounded by the retire timeout), the row says Removing and
    // another Remove does nothing.
    {
      const page = (await open(browser, BASE, ANSWERS.told)).page;
      await page.unroute('**/api/remote/devices/remove');
      let posts = 0;
      /* #6027: this handler waits before it answers, so the answer can land after the browser closed; inside the try,
         its late rejection is caught instead of crashing the check after it passed. */
      await page.route('**/api/remote/devices/remove', async (route) => {
        try {
          posts += 1;
          await new Promise((r) => setTimeout(r, 2500));
          await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(ANSWERS.told) });
        } catch { await route.abort().catch(() => {}); }
      });
      await page.click('#plus-devlist [data-dev="remove"]');
      await page.click('#plus-devlist [data-dev="removeyes"]');
      await page.waitForTimeout(400);
      const btn = await page.evaluate(() => { const b = document.querySelector('#plus-devlist [data-dev="remove"]'); return b ? { text: b.textContent, disabled: b.disabled } : null; });
      chk(!!btn && btn.text === 'Removing' && btn.disabled === true, 'busy: the row says Removing and its button is disabled while the Remove is out', JSON.stringify(btn));
      // The confirm's Remove is what sends; force one back on screen while the first is out and press it.
      await page.evaluate(() => { ASK.confirm = 'd-mac'; return paintDevices(); });
      const forced = await page.$('#plus-devlist [data-dev="removeyes"]');
      chk(!!forced, 'busy: a confirm was forced back on screen for the second press (otherwise this arm tests nothing)');
      if (forced) await forced.click();
      await page.waitForTimeout(3000);
      chk(posts === 1, 'busy: a second Remove while one is out sends nothing', 'posts=' + posts);
      chk(/^Removed\. Its current sign-in/.test((await page.textContent('#plus-devmsg') || '').trim()), 'busy: the answer of the first Remove is the one shown');
      await page.close();
    }
  } finally {
    await browser.close();
    server.close();
  }
  console.log(fail.length ? 'render-device-remove-4824: ' + fail.length + ' FAILED' : 'render-device-remove-4824: all passed');
  process.exit(fail.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
