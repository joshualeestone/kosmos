#!/usr/bin/env node
/**
 * kosmos#11292: a dialog taller than the window scrolls inside its dim (.rm-back), so its title, every field and its
 * Close can be reached. HERMETIC (file://, every fetch answered {}). Chromium and WebKit. Asserts:
 *   - Settings > AI Models > Add a provider, with each provider chosen (Claude, OpenAI, Gemini, Grok, Qwen, and Muse's
 *     step), at 1280x720, 1024x640, 844x390 and 390x664: the title, every shown control and Close are brought fully on
 *     screen by scrollIntoView and are the element under their own centre (Qwen at 1280x720 lost both ends before);
 *   - a mouse wheel over that dialog scrolls it (844x390, Qwen);
 *   - scrolled down, closed and opened again, it starts where a first open does (review 3);
 *   - a dialog that fits is still centred (control for the change of alignment: top and bottom gaps within 2px), and
 *     so is "Kosmos has been updated", whose box is a .wn-box, not a .rm-box (review 1);
 *   - the provider list still hangs past the dialog's bottom edge and its last entry can be reached (a scroll box on
 *     the dialog itself would clip it, the reason #5956 scoped New task's scroll to New task);
 *   - every other dialog on .rm-back in the page at load, made taller than an 844x390 window, has its top and its first
 *     and last control reachable; any it cannot open is named on a "note" line, and "Kosmos has been updated" (built
 *     when it opens) is opened and checked the same way;
 *   - no page error in any section.
 *
 *   NODE_PATH="$HOME/work/pw-runtime/node_modules" HEADED=0 node docs/browser-checks/render-dialog-scroll-11292.js
 */
const path = require('node:path');
let pw;
try { pw = require('playwright'); }
catch { console.log('render-dialog-scroll-11292: playwright not on NODE_PATH - SKIPPED, not passed.'); process.exit(0); }
const { closeBrowserBounded, childPidsOf } = require('./lib-bounded-close.js');

const PAGE = 'file://' + path.join(path.resolve(__dirname, '..', '..'), 'web', 'index.html');
const SIZES = [[1280, 720], [1024, 640], [844, 390], [390, 664]];
const PROVIDERS = ['claude', 'openai', 'google', 'xai', 'alibaba', 'meta'];
const fails = [];
const noErrs = (tag, errs) => say(errs.length === 0, tag + ' no page errors', errs.slice(0, 2).join(' | '));
const say = (ok, label, extra) => { console.log((ok ? 'PASS  ' : 'FAIL  ') + label + (extra ? '  ' + extra : '')); if (!ok) fails.push(label); };

async function open(browser, w, h) {
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  const errs = [];
  page.on('pageerror', (e) => { if (!/due to access control checks/.test(e.message)) errs.push(e.message); });
  await page.addInitScript(() => {
    window.fetch = async () => new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
  });
  await page.goto(PAGE);
  await page.waitForTimeout(400);
  // A bare board opens first run's welcome (#firstrun, z-index 60), which makes the rest of the page inert. Close it with
  // Escape, as other checks do (hiding it by attribute leaves the page inert), and say so if anything is still inert.
  if (await page.$('#firstrun:not([hidden])')) { await page.keyboard.press('Escape'); await page.waitForTimeout(400); }
  const inert = await page.evaluate(() => Array.from(document.querySelectorAll('body > *')).filter((n) => n.inert).map((n) => n.id || n.tagName));
  if (inert.length) say(false, 'first run closed and nothing is left inert', inert.join(', '));
  return { page, errs };
}

/* In the page: each element given is scrolled into view, then must lie inside the window and be the element (or hold
   the element) under its own centre. Returns the names of those that fail, with where they ended up. */
const REACH = (els) => {
  const bad = [];
  for (const el of els) {
    el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    const r = el.getBoundingClientRect();
    const name = el.id ? '#' + el.id : el.tagName.toLowerCase() + (el.textContent ? '"' + el.textContent.trim().slice(0, 20) + '"' : '');
    const inside = r.top >= -0.5 && r.bottom <= innerHeight + 0.5 && r.height > 0;
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    // The element itself, or something inside it (a button's icon), must be what a click there lands on.
    if (!inside || !hit || !(hit === el || el.contains(hit)))
      bad.push(name + '@' + Math.round(r.top) + '..' + Math.round(r.bottom));
  }
  return bad;
};

(async () => {
  for (const engine of ['chromium', 'webkit']) {
    let browser;
    const before = childPidsOf(process.pid);
    try { browser = await pw[engine].launch({ headless: process.env.HEADED === '0' }); }
    catch (err) { say(false, '[' + engine + '] could not start a browser', err && err.message ? err.message.split('\n')[0] : String(err)); continue; }
    const pids = childPidsOf(process.pid).filter((p) => !before.includes(p));   // the engine this launch added (#6205)
    try {
      // 1. Add a provider, every provider, every size.
      for (const [w, h] of SIZES) {
        const { page, errs } = await open(browser, w, h);
        for (const p of PROVIDERS) {
          const bad = await page.evaluate(({ p, reach }) => {
            const REACHF = new Function('return ' + reach)();
            openAcctAdd();
            acctPick(p, { focus: false });
            const dlg = document.getElementById('acct-add-dialog');
            const ctl = Array.from(dlg.querySelectorAll('button, input, select, textarea, a[href]'))
              .filter((el) => !el.closest('[hidden]') && el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden'
                /* drawn with a size: an image link whose picture has not loaded here is 0 wide */ && el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().height > 0
                && !el.classList.contains('pcombo-src'));
            const els = [document.getElementById('acct-add-t')].concat(ctl, [document.getElementById('acct-add-close')]);
            const out = REACHF(els);
            const height = Math.round(dlg.getBoundingClientRect().height);
            closeAcctAdd();
            return { out, height, n: els.length };
          }, { p, reach: REACH.toString() });
          say(bad.out.length === 0, '[' + engine + ' ' + w + 'x' + h + '] Add a provider, ' + p + ': title, ' + (bad.n - 2) + ' controls and Close reachable',
            'dialog ' + bad.height + 'px' + (bad.out.length ? '; not reached: ' + bad.out.slice(0, 4).join(', ') : ''));
        }
        noErrs('[' + engine + ' ' + w + 'x' + h + ']', errs);
        await page.close();
      }

      // 2. A wheel over the dialog scrolls it.
      {
        const { page, errs } = await open(browser, 844, 390);
        await page.evaluate(() => { openAcctAdd(); acctPick('alibaba', { focus: false }); });
        const box = await page.locator('#acct-add-dialog').boundingBox();
        await page.mouse.move(box.x + box.width / 2, Math.min(300, box.y + box.height / 2));
        const before = await page.evaluate(() => document.getElementById('acct-add-modal').scrollTop);
        await page.mouse.wheel(0, 400);
        await page.waitForTimeout(400);
        const after = await page.evaluate(() => document.getElementById('acct-add-modal').scrollTop);
        say(after > before, '[' + engine + ' 844x390] a mouse wheel over Add a provider (Qwen) scrolls it', 'scrollTop ' + before + ' -> ' + after);
        noErrs('[' + engine + ' 844x390 wheel]', errs);
        await page.close();
      }
      {
        // Reopen (review 3): a dim is hidden, not rebuilt, and keeps its scroll offset; scrolled to the bottom, closed and
        // opened again, it must start where a first open starts.
        const { page, errs } = await open(browser, 844, 390);
        const first = await page.evaluate(() => { openAcctAdd(); acctPick('alibaba', { focus: false }); return document.getElementById('acct-add-modal').scrollTop; });
        await page.waitForTimeout(50);
        const r = await page.evaluate(() => {
          const m = document.getElementById('acct-add-modal');
          m.scrollTop = m.scrollHeight; const bottom = m.scrollTop;
          closeAcctAdd(); openAcctAdd(); acctPick('alibaba', { focus: false });
          return new Promise((res) => requestAnimationFrame(() => res({ bottom, again: m.scrollTop })));
        });
        say(r.bottom > first + 50 && r.again === first, '[' + engine + ' 844x390] Add a provider scrolled down, closed and opened again starts where a first open does',
          'first ' + first + ', scrolled to ' + r.bottom + ', reopened at ' + r.again);
        noErrs('[' + engine + ' 844x390 reopen]', errs);
        await page.close();
      }

      // 3. A dialog that fits stays centred; 4. the provider list hangs past the dialog and its last entry is reachable.
      {
        const { page, errs } = await open(browser, 1280, 720);
        const c = await page.evaluate(() => {
          openAcctAdd();
          const r = document.getElementById('acct-add-dialog').getBoundingClientRect();
          return { top: Math.round(r.top), gapBottom: Math.round(innerHeight - r.bottom) };
        });
        say(c.top > 20 && Math.abs(c.top - c.gapBottom) <= 2, '[' + engine + ' 1280x720] Add a provider with nothing chosen fits and is centred',
          'gaps ' + c.top + '/' + c.gapBottom);
        const trig = page.locator('#acct-provider-field .pcombo-trigger');
        if (await trig.count()) {
          await trig.click();
          await page.waitForTimeout(200);
          const l = await page.evaluate(() => {
            const list = document.querySelector('#acct-provider-field .pcombo-list');
            if (!list || list.hidden || !list.getClientRects().length) return { error: 'the list did not open' };
            const opts = list.querySelectorAll('.pcombo-opt');
            const last = opts[opts.length - 1];
            last.scrollIntoView({ block: 'nearest' });
            const r = last.getBoundingClientRect();
            const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
            const dlg = document.getElementById('acct-add-dialog').getBoundingClientRect();
            return { n: opts.length, hit: !!hit && (hit === last || last.contains(hit)), listBottom: Math.round(list.getBoundingClientRect().bottom), dlgBottom: Math.round(dlg.bottom) };
          });
          say(!l.error && l.hit, '[' + engine + ' 1280x720] the provider list opens and its last entry is reachable, not clipped', l.error || (l.n + ' entries'));
          say(!l.error && l.listBottom > l.dlgBottom, '[' + engine + ' 1280x720] the provider list hangs past the dialog\'s bottom edge (so nothing in the dialog clips it)',
            l.error || ('list bottom ' + l.listBottom + ', dialog bottom ' + l.dlgBottom));
        } else say(false, '[' + engine + ' 1280x720] the provider combobox trigger is there');
        // "Kosmos has been updated": a .wn-box, built when it opens; centred while it fits.
        const wn = await page.evaluate(() => {
          if (typeof wnOpen !== 'function') return { error: 'wnOpen is not a function' };
          closeAcctAdd();
          wnOpen('9.9.9', [{ icon: 'spark', title: 'One thing', line: 'A line about it.' }]);
          const box = document.querySelector('#whatsnew > .wn-box');
          if (!box) return { error: 'no #whatsnew > .wn-box' };
          const r = box.getBoundingClientRect();
          return { top: Math.round(r.top), gapBottom: Math.round(innerHeight - r.bottom) };
        });
        say(!wn.error && wn.top > 20 && Math.abs(wn.top - wn.gapBottom) <= 2, '[' + engine + ' 1280x720] "Kosmos has been updated" is centred',
          wn.error || ('gaps ' + wn.top + '/' + wn.gapBottom));
        noErrs('[' + engine + ' 1280x720 list]', errs);
        await page.close();
      }

      // 5. Every other dialog on .rm-back, made taller than the window.
      {
        const { page, errs } = await open(browser, 844, 390);
        const rows = await page.evaluate((reach) => {
          const REACHF = new Function('return ' + reach)();
          const out = [];
          // Build "Kosmos has been updated" (it is made when it opens), then hide it so the loop opens it in turn.
          if (typeof wnOpen === 'function') { wnOpen('9.9.9', [{ icon: 'spark', title: 'One thing', line: 'A line about it.' }]); document.getElementById('whatsnew').hidden = true; }
          for (const bk of document.querySelectorAll('.rm-back')) {
            if (bk.id === 'acct-add-modal') continue;
            if (bk.classList.contains('pv-back')) { out.push({ id: bk.id, skipped: 'the file preview (its box fills the dim; not a dialog that can be taller)' }); continue; }
            const box = Array.from(bk.children).find((c) => c.tagName !== 'SCRIPT' && c.tagName !== 'TEMPLATE');
            if (!box) { out.push({ id: bk.id, skipped: 'no box in the dim at load' }); continue; }
            const reopen = [];
            for (let n = bk; n && n !== document.body; n = n.parentElement) if (n.hidden) { reopen.push(n); n.hidden = false; }
            if (getComputedStyle(bk).display === 'none') { reopen.forEach((n) => { n.hidden = true; }); out.push({ id: bk.id, skipped: 'not displayed in this mode' }); continue; }
            const pad = document.createElement('div');
            pad.style.height = '900px';
            box.insertBefore(pad, box.children[1] || null);
            const ctl = Array.from(box.querySelectorAll('button, input, select, textarea, a[href]'))
              .filter((el) => !el.closest('[hidden]') && el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden'
                /* drawn with a size: an image link whose picture has not loaded here is 0 wide */ && el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().height > 0);
            // Its top: the first child with a height (some dialogs fill their title only when they open, so it is empty here).
            const top = Array.from(box.children).find((c) => c !== pad && c.getBoundingClientRect().height > 0);
            const els = [top].concat(ctl.length ? [ctl[0], ctl[ctl.length - 1]] : []);
            // A box with its own max-height and scroll (#whatsnew's .wn-box, New task's form) scrolls itself, not the dim; the
            // label says so, since such a row cannot go red from the dim's change (review 2).
            const own = getComputedStyle(box); const self = /(auto|scroll)/.test(own.overflowY) && own.maxHeight !== 'none';
            out.push({ id: bk.id, bad: REACHF(els), self });
            pad.remove();
            bk.scrollTop = 0;
            reopen.forEach((n) => { n.hidden = true; });
          }
          return out;
        }, REACH.toString());
        for (const r of rows) {
          if (r.skipped) { console.log('note  [' + engine + '] #' + r.id + ': ' + r.skipped); continue; }
          say(r.bad.length === 0, '[' + engine + ' 844x390] #' + r.id + ', made taller than the window: its top and first and last controls are reachable' + (r.self ? ' (it scrolls inside its own box)' : ' (the dim scrolls)'),
            r.bad.length ? 'not reached: ' + r.bad.join(', ') : '');
        }
        say(rows.some((r) => r.id === 'whatsnew' && !r.skipped), '[' + engine + '] "Kosmos has been updated" was among the dialogs made taller');
        noErrs('[' + engine + ' 844x390 dialogs]', errs);
      }
    } finally {
      await closeBrowserBounded(browser, pids);
    }
  }
  console.log(fails.length ? '\n' + fails.length + ' FAILED' : '\nall good');
  process.exit(fails.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
