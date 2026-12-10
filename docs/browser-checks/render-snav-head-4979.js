// Browser-check-surface: s-nav
'use strict';
/**
 * #4979: Settings' left nav (#s-nav) is sticky, and so is the app header (.apphead), which is drawn
 * above the page. The nav stuck 16px from the window's top, under the header, so on any long Settings
 * section, once scrolled, its first pill ("Your Profile") could not be seen or clicked. It now sticks
 * 16px below the header, whose height is measured (51px on a wide window, 77px at 900px, where it
 * wraps).
 *
 * Every page load first waits (up to 20s) for the loading cover (#boot-cover) to lift, reds if it
 * never does, and logs a COVER line (kosmos#9695; see coverLifted below).
 *
 * Boots a sandboxed board. On chromium and webkit, with each saved layout (tabs, consolidated), at
 * 900 and 1200px wide, opens the Settings TAB on two long sections (Mac, Connections) and scrolls to
 * the end. Every nav pill's top must be at or below the header's bottom, and the point at the first
 * pill's centre must be the pill (so a click lands on it). Controls: body.consolidated is off (this
 * is the tab view, whatever layout is saved), the header shows, the nav is sticky, and the page
 * scrolled further than the nav's own top (so the nav is stuck, not resting where it was drawn).
 *
 * A short window (1200x480, 900x520), where the whole nav cannot fit below the header: on Mac,
 * scrolled halfway and to the end, either the nav is not sticky (it scrolls with the page) or every
 * pill is between the header and the window's bottom (control: the page scrolled).
 *
 * Either side of where it stops fitting (kosmos#9468: the header, the nav, 16px above it and the space the page leaves
 * below its column, read off the page): 6px taller the nav stays sticky with every pill between the header and the
 * bottom, halfway and at the page's end; 6px shorter it scrolls with the page, and so it does 30px shorter at the end,
 * where the old fit test (header + nav + 32px) kept it stuck and the first pill went under the header.
 *
 * A window narrowed after load: Mac at 1200x760, scrolled to the end, then 900px wide (the header
 * wraps to two lines): every pill moves below the taller header. (A window resize; the observer on
 * the header is what the taller-header arms below exercise.)
 *
 * #5018: notices no longer grow the header; they float below it in #topnotes. The floating-notice arm adds a 460x90
 * stand-in notice in its own slot in #topnotes (not the login slot, which every status poll empties), at 900x840 in
 * the tab view scrolled halfway, and asserts every pill is below the stack, the first pill takes a hit-test click, and
 * the Allow card (#askcard) is below the stack too. Both engines. The check shows the Allow card itself and stubs
 * paintAsk so the page's polls cannot hide it again, then forces one real pollAsk (#7648). The Allow card's own paint
 * logic is out of scope here: this arm measures where a shown card sits, not when the page shows it.
 * A taller header (a Kosmos+ bar, stood in for by a block added inside .apphead) at
 * 1200x760: grown by 140px the whole nav no longer fits, so it must scroll with the page;
 * grown by 40px it still fits, so it stays sticky with every pill below the taller header.
 *
 * Then the consolidated view itself (Settings opened from the user menu while body.consolidated is
 * on, where Settings is its own scroll box and the header does not stick): on the Mac section, at
 * the panel's top and scrolled to its end, the nav stays within the panel's top padding plus 16px,
 * as before #4979 (control: body.consolidated is on and the panel itself scrolled).
 *
 *   NODE_PATH=~/work/pw-runtime/node_modules HEADED=0 node docs/browser-checks/render-snav-head-4979.js
 */
require('./lib-sandbox-home.js'); // #3675: never read the host Mac's real accounts
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOTS = [];
const mkroot = (tag) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-snavhead-' + tag)); ROOTS.push(d); return d; };
const SANDBOX = mkroot('');
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
process.env.AGENT_WORKFORCE_WORKERS = mkroot('workers-');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_CONFIG_ROOT = mkroot('config-');
process.env.AGENT_WORKFORCE_LAUNCH = mkroot('launch-');
process.env.AGENT_WORKFORCE_PROJECTS = mkroot('projects-');
process.env.AGENT_WORKFORCE_TMUX_BIN = '/bin/echo';

const { chromium, webkit } = require('playwright');
const fleet = require('../../test-support/fleet');
const srv = require('../../server.js');

const fail = [];
/* kosmos#9468: a window the whole nav fits in, even below a header 40px taller. kosmos#10686: raised from 660 when
   #10621 added the 14th pill; the 14 pills need 645px at 1200 wide and 671px at 900 (measured, the 6px arms). */
const TALL = 760;
function chk(ok, label, extra) {
  console.log((ok ? 'PASS  ' : 'FAIL  ') + label + (extra ? '  ' + extra : ''));
  if (!ok) fail.push(label);
}
/* kosmos#9695: the loading cover (#boot-cover) lies over the whole board until boot lifts it, and on a slow
   runner the nav is already visible underneath. Nobody can click through the cover, so every arm measures once
   it is hidden or gone; if it never lifts, that is the red, named (the arm's later checks may also fail under
   the cover; the named line comes first).
   Every run logs the page's own poll: when it began and when it first saw the cover gone (ms since that page's
   navigation began). When the two are the same moment the cover was already gone, so the clear was at or before
   then; otherwise it cleared within one animation frame of the time given. A slow runner's lines show whether
   a real slow computer would get a cover that eats taps. */
async function coverLifted(page, where) {
  try {
    await page.waitForFunction(() => {
      const now = performance.now();
      if (window.__coverPollAt === undefined) window.__coverPollAt = now;
      const c = document.getElementById('boot-cover');
      const gone = !c || c.hidden;
      if (gone && window.__coverGoneAt === undefined) window.__coverGoneAt = now;
      return gone;
    }, null, { timeout: 20000 });
  } catch (e) {
    const timedOut = e && e.name === 'TimeoutError';
    chk(false, timedOut ? `${where}: the boot cover never cleared (#boot-cover still up after 20s)` : `${where}: could not wait for the boot cover`,
      String((e && e.message) || e).slice(0, 160));
    return;
  }
  const t = await page.evaluate(() => [window.__coverPollAt, window.__coverGoneAt,
    (performance.getEntriesByType('navigation')[0] || {}).domInteractive]).catch(() => null);
  if (!t || !Number.isFinite(t[0]) || !Number.isFinite(t[1])) { console.log(`COVER ${where}: cleared, but its times could not be read`); return; }
  const [pollAt, goneAt] = [Math.round(t[0]), Math.round(t[1])];
  const inter = t[2] > 0 ? `${Math.round(t[2])}ms` : 'unknown';
  // Past 3.5s after navigation the line is marked SLOW. It does not fail: the hosted runner is slow by nature, and a
  // hard bound there would bring back the red this wait removes. The page's own 3s fallback (setTimeout(revealBoot,
  // 3000)) starts only once its script runs, so the line also gives domInteractive, roughly when that timer was set.
  // SLOW only where the poll saw the cover up, so the time is a measured clear; a poll that began late says so.
  if (t[0] === t[1]) console.log(`COVER ${where}: #boot-cover already gone when first checked at ${goneAt}ms after navigation${goneAt > 3500 ? ' (the poll began late, so this cannot say whether the clear was slow)' : ''}`);
  else console.log(`COVER ${where}: #boot-cover cleared at ${goneAt}ms after navigation (checked from ${pollAt}ms)${goneAt > 3500 ? ` SLOW (past 3.5s after navigation; the page was interactive at ${inter})` : ''}`);
}

(async () => {
  fleet.install([fleet.agent('beatrix', { state: 'idle', displayName: 'Beatrix', role: 'Collections Coordinator' })]);
  const server = await srv.start(0);
  const URL = 'http://127.0.0.1:' + server.address().port;
  await fetch(URL + '/api/first-run/complete', { method: 'POST' });
  let ran = 0;
  let consRan = 0;
  let shortRan = 0;
  let aboveRan = 0;
  let resizeRan = 0;
  let tallRan = 0;
  let notesRan = 0;
  let phoneNotesRan = 0;
  try {
    for (const [engineName, engine] of [['chromium', chromium], ['webkit', webkit]]) {
      const browser = await engine.launch({ headless: process.env.HEADED === '0' });
      try {
        for (const layout of ['tabs', 'consolidated']) {
          await fetch(URL + '/api/style', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ layout }) });
          for (const width of [900, 1200]) {
            const page = await browser.newPage({ viewport: { width, height: TALL } });
            const errs = [];
            /* #6714: each section is a fresh page.goto, which cuts off the previous section's reads still in flight, and
               WebKit reports each as "Fetch API cannot load ... due to access control checks". On a slow CI runner more
               are in flight, so this arm went red on WebKit with every one of them caught by the page. That message is
               the navigation, not the change (the same filter as render-account-usage-6108 and four other checks); any
               other page error still fails. */
            page.on('pageerror', (e) => { if (!/due to access control checks/.test(e.message)) errs.push(e.message); });
            for (const sec of ['mac', 'connect']) {
              const tag = `${engineName} ${layout} ${width}px ${sec}`;
              await page.goto(URL + '/?tab=settings&sec=' + sec);
              await page.waitForSelector('#s-nav button[data-go]', { state: 'visible', timeout: 20000 });
              await coverLifted(page, tag);
              await page.waitForTimeout(300);
              const drawnTop = await page.evaluate(() => document.getElementById('s-nav').getBoundingClientRect().top + window.scrollY);
              await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
              await page.waitForTimeout(200);
              const r = await page.evaluate(() => {
                const head = document.querySelector('.apphead');
                const hb = head.getBoundingClientRect();
                const pills = [...document.querySelectorAll('#s-nav button[data-go]')].filter((b) => !b.hidden && b.getClientRects().length);
                const tops = pills.map((b) => Math.round(b.getBoundingClientRect().top));
                const fb = pills[0].getBoundingClientRect();
                const hit = document.elementFromPoint(fb.left + fb.width / 2, fb.top + fb.height / 2);
                return { layout: document.documentElement.getAttribute('data-layout') || 'tabs', cons: document.body.classList.contains('consolidated'), headBottom: Math.round(hb.bottom), headShown: hb.height > 0,
                  navPos: getComputedStyle(document.getElementById('s-nav')).position, y: Math.round(window.scrollY), tops, firstHit: !!(hit && pills[0].contains(hit)),
                  // #7648: name what took the click, so a miss says what covered the pill.
                  hitWas: hit ? hit.tagName.toLowerCase() + (hit.id ? '#' + hit.id : '') + (typeof hit.className === 'string' && hit.className ? '.' + hit.className.trim().split(/\s+/).join('.') : '') : null };
              });
              chk(r.layout === layout && !r.cons && r.headShown && r.navPos === 'sticky' && r.y > drawnTop,
                `${tag}: control: ${layout} saved, the tab view (no body.consolidated), the header shows, the nav is sticky and the page scrolled past it`, JSON.stringify({ drawnTop: Math.round(drawnTop), ...r }));
              chk(r.tops.length > 0 && r.tops.every((t) => t >= r.headBottom), `${tag}: every pill sits below the app header`, JSON.stringify({ headBottom: r.headBottom, tops: r.tops }));
              chk(r.firstHit, `${tag}: a click at the first pill lands on it, not on the header`, JSON.stringify({ hitWas: r.hitWas }));
              ran += 1;
            }
            chk(errs.length === 0, `${engineName} ${layout} ${width}px: no page errors`, errs.join(' | '));
            await page.close();
          }
        }
        /* A short window: the nav either scrolls with the page or fits between header and bottom. */
        await fetch(URL + '/api/style', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ layout: 'tabs' }) });
        for (const [width, height] of [[1200, 480], [900, 520]]) {
          const page = await browser.newPage({ viewport: { width, height } });
          await page.goto(URL + '/?tab=settings&sec=mac');
          await page.waitForSelector('#s-nav button[data-go]', { state: 'visible', timeout: 20000 });
          await coverLifted(page, `${engineName} short ${width}x${height} mac`);
          await page.waitForTimeout(300);
          for (const where of ['halfway', 'the end']) {
            const tag = `${engineName} short ${width}x${height} mac, scrolled ${where}`;
            await page.evaluate((wh) => { const m = document.documentElement.scrollHeight - innerHeight; window.scrollTo(0, wh === 'the end' ? m : Math.round(m / 2)); }, where);
            await page.waitForTimeout(150);
            const r = await page.evaluate(() => {
              const hb = document.querySelector('.apphead').getBoundingClientRect().bottom;
              const pills = [...document.querySelectorAll('#s-nav button[data-go]')].filter((x) => !x.hidden && x.getClientRects().length).map((x) => x.getBoundingClientRect());
              return { y: Math.round(scrollY), navPos: getComputedStyle(document.getElementById('s-nav')).position, headBottom: Math.round(hb),
                underHeader: pills.filter((p) => p.top < hb - 0.5).length, offBottom: pills.filter((p) => p.bottom > innerHeight + 0.5).length };
            });
            chk(r.y > 0, `${tag}: control: the page scrolled`, JSON.stringify(r));
            chk(r.navPos !== 'sticky' || (r.underHeader === 0 && r.offBottom === 0), `${tag}: the nav scrolls with the page, or every pill is between the header and the bottom`, JSON.stringify(r));
            shortRan += 1;
          }
          await page.close();
        }
        /* Either side of where the nav stops fitting: 6px taller it is sticky and fits, 6px shorter it is not sticky.
           kosmos#9468: what it needs is read off the page first, so a new section does not leave a fixed height behind;
           the space below the nav's column is measured at the page's end, not computed as the page computes it. */
        for (const [width, fits] of [[1200, true], [900, true], [1200, false], [900, false]]) {
          const page = await browser.newPage({ viewport: { width, height: TALL } });
          await page.goto(URL + '/?tab=settings&sec=mac');
          await page.waitForSelector('#s-nav button[data-go]', { state: 'visible', timeout: 20000 });
          await coverLifted(page, `${engineName} ${fits ? '6px taller than' : '6px shorter than'} the nav needs, ${width}px mac`);
          await page.waitForTimeout(300);
          await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
          await page.waitForTimeout(150);
          const need = await page.evaluate(() => {
            const gap = document.documentElement.scrollHeight - (document.getElementById('s-nav').parentElement.getBoundingClientRect().bottom + scrollY);
            return Math.round(document.querySelector('.apphead').getBoundingClientRect().height + document.getElementById('s-nav').getBoundingClientRect().height + 16 + Math.max(16, gap));
          });
          const needHead = await page.evaluate(() => Math.round(document.querySelector('.apphead').getBoundingClientRect().height));
          const height = need + (fits ? 6 : -6);
          await page.setViewportSize({ width, height });
          await page.waitForTimeout(400);
          await page.evaluate(() => window.scrollTo(0, Math.round((document.documentElement.scrollHeight - innerHeight) / 2)));
          await page.waitForTimeout(150);
          const look = () => page.evaluate(() => {
            const hb = document.querySelector('.apphead').getBoundingClientRect();
            const nb = document.getElementById('s-nav').getBoundingClientRect();
            const pills = [...document.querySelectorAll('#s-nav button[data-go]')].filter((x) => !x.hidden && x.getClientRects().length).map((x) => x.getBoundingClientRect());
            return { y: Math.round(scrollY), navH: Math.round(nb.height), headH: Math.round(hb.height), vh: innerHeight, navPos: getComputedStyle(document.getElementById('s-nav')).position,
              underHeader: pills.filter((p) => p.top < hb.bottom - 0.5).length, offBottom: pills.filter((p) => p.bottom > innerHeight + 0.5).length };
          });
          const r = await look();
          const tag = `${engineName} ${fits ? '6px taller than' : '6px shorter than'} the nav needs, ${width}x${height} mac, scrolled halfway`;
          chk(r.y > 0 && r.navH > 0 && r.headH === needHead && Math.abs(r.vh - need) <= 8, `${tag}: control: the page scrolled and the window is within 8px of what the nav needs`, JSON.stringify({ need, ...r }));
          if (fits) chk(r.navPos === 'sticky' && r.underHeader === 0 && r.offBottom === 0, `${tag}: sticky, and every pill is between the header and the bottom`, JSON.stringify(r));
          else chk(r.navPos === 'static', `${tag}: the nav scrolls with the page`, JSON.stringify(r));
          {
            /* kosmos#9468: at the page's end. Short of the fit, 30px short of it: a height the old fit test (header + nav +
               32px) called tall enough, where the space below the column pushed the first pill under the header. */
            if (!fits) { await page.setViewportSize({ width, height: need - 30 }); await page.waitForTimeout(400); }
            await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
            await page.waitForTimeout(150);
            const e = await look();
            if (fits) chk(e.y > r.y && e.navPos === 'sticky' && e.underHeader === 0 && e.offBottom === 0, `${tag}, then the end: no pill is pushed under the header`, JSON.stringify(e));
            else chk(e.vh > e.headH + e.navH + 32 && e.navPos === 'static', `${engineName} 30px short of the fit, ${width}px mac, the end: the old test would have kept it stuck, and it scrolls with the page`, JSON.stringify(e));
          }
          aboveRan += 1;
          await page.close();
        }
        /* A header that changes height after load: narrow the window until it wraps. */
        {
          const page = await browser.newPage({ viewport: { width: 1200, height: TALL } });
          await page.goto(URL + '/?tab=settings&sec=mac');
          await page.waitForSelector('#s-nav button[data-go]', { state: 'visible', timeout: 20000 });
          await coverLifted(page, `${engineName} resized 1200 -> 900px`);
          await page.waitForTimeout(300);
          await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
          await page.waitForTimeout(150);
          const before = await page.evaluate(() => Math.round(document.querySelector('.apphead').getBoundingClientRect().height));
          await page.setViewportSize({ width: 900, height: TALL });
          await page.waitForTimeout(400);
          await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
          await page.waitForTimeout(150);
          const r = await page.evaluate(() => {
            const head = document.querySelector('.apphead').getBoundingClientRect();
            const tops = [...document.querySelectorAll('#s-nav button[data-go]')].filter((x) => !x.hidden && x.getClientRects().length).map((x) => Math.round(x.getBoundingClientRect().top));
            return { headH: Math.round(head.height), headBottom: Math.round(head.bottom), tops, navPos: getComputedStyle(document.getElementById('s-nav')).position };
          });
          chk(r.headH > before && r.navPos === 'sticky', `${engineName} resized 1200 -> 900px: control: the header grew after load and the nav is still sticky`, JSON.stringify({ before, ...r }));
          chk(r.tops.every((t) => t >= r.headBottom), `${engineName} resized 1200 -> 900px: every pill moved below the taller header`, JSON.stringify({ headBottom: r.headBottom, tops: r.tops }));
          resizeRan += 1;
          await page.close();
        }
        /* A taller header: grown by 140px the nav no longer fits; grown by 40px it still does. kosmos#10686: 140, not 100,
           since TALL rose by 100; the loose arm asserts the nav did go static, so a window that fits it again is red. */
        for (const extra of [140, 40]) {
          const page = await browser.newPage({ viewport: { width: 1200, height: TALL } });
          await page.goto(URL + '/?tab=settings&sec=mac');
          await page.waitForSelector('#s-nav button[data-go]', { state: 'visible', timeout: 20000 });
          await coverLifted(page, `${engineName} header +${extra}px, 1200x${TALL} mac`);
          await page.evaluate((px) => { const d = document.createElement('div'); d.style.height = px + 'px'; d.dataset.check4979 = '1'; document.querySelector('.apphead').appendChild(d); }, extra);
          await page.waitForTimeout(300);
          for (const where of ['halfway', 'the end']) {
            const tag = `${engineName} header +${extra}px, 1200x${TALL} mac, scrolled ${where}`;
            await page.evaluate((wh) => { const m = document.documentElement.scrollHeight - innerHeight; window.scrollTo(0, wh === 'the end' ? m : Math.round(m / 2)); }, where);
            await page.waitForTimeout(150);
            const r = await page.evaluate(() => {
              const hb = document.querySelector('.apphead').getBoundingClientRect();
              const pills = [...document.querySelectorAll('#s-nav button[data-go]')].filter((x) => !x.hidden && x.getClientRects().length).map((x) => x.getBoundingClientRect());
              return { y: Math.round(scrollY), headH: Math.round(hb.height), navPos: getComputedStyle(document.getElementById('s-nav')).position,
                underHeader: pills.filter((p) => p.top < hb.bottom - 0.5).length, offBottom: pills.filter((p) => p.bottom > innerHeight + 0.5).length };
            });
            chk(r.y > 0 && r.headH >= 51 + extra, `${tag}: control: the header grew and the page scrolled`, JSON.stringify(r));
            if (extra === 140) chk(r.navPos === 'static', `${tag}: the nav no longer fits, so it scrolls with the page`, JSON.stringify(r));
            else chk(r.navPos === 'sticky' && r.underHeader === 0 && r.offBottom === 0, `${tag}: it still fits: sticky, every pill below the taller header and above the bottom`, JSON.stringify(r));
            tallRan += 1;
          }
          await page.close();
        }
        /* #5018: a notice that floats below the header (a wide one, in the login notice's slot) must not cover the nav:
           the nav sticks below the stack, and its first pill takes the click. */
        {
          const page = await browser.newPage({ viewport: { width: 900, height: 840 } });   // kosmos#10686: 740 until the 14th pill
          await page.goto(URL + '/?tab=settings&sec=mac');
          await page.waitForSelector('#s-nav button[data-go]', { state: 'visible', timeout: 20000 });
          await coverLifted(page, `${engineName} a floating notice, 900x840 mac`);
          await page.evaluate(() => {
            // Its own slot div in the stack (the status poll empties #login-adv-slot every 5s, and would remove it).
            const slot = document.createElement('div'); slot.dataset.check5018 = 'slot';
            const n = document.createElement('div');
            n.className = 'utoast login-adv';
            n.style.cssText = 'width:460px;height:90px;pointer-events:auto;';
            n.textContent = 'a stand-in notice';
            slot.appendChild(n);
            document.getElementById('topnotes').appendChild(slot);
            // #7648: pollAsk and pollWaiting (5s each) repaint through paintAsk, which hides an empty Allow card.
            window.__pollAskPaints = 0;
            window.paintAsk = () => { if (/pollAsk/.test(String(new Error().stack))) window.__pollAskPaints += 1; };
            const ask = document.getElementById('askcard'); if (ask) ask.hidden = false;   // the Allow card, shown
          });
          const pollAskPaints = await page.evaluate(async () => { window.__pollAskPaints = 0; await pollAsk(); return window.__pollAskPaints; });
          await page.waitForTimeout(400);
          await page.evaluate(() => { const m = document.documentElement.scrollHeight - innerHeight; window.scrollTo(0, Math.round(m / 2)); });
          await page.waitForTimeout(200);
          const r = await page.evaluate(() => {
            const nb = document.getElementById('topnotes').getBoundingClientRect();
            const pills = [...document.querySelectorAll('#s-nav button[data-go]')].filter((x) => !x.hidden && x.getClientRects().length);
            const first = pills[0]; const fb = first.getBoundingClientRect();
            const hit = document.elementFromPoint(fb.left + fb.width / 2, fb.top + fb.height / 2);
            const ask = document.getElementById('askcard'); const ab = ask && ask.getClientRects().length ? ask.getBoundingClientRect() : null;
            const y0 = Math.round(scrollY);   // the halfway scroll the nav assertions were made at
            window.scrollTo(0, 0);            // the Allow card sits at the top of the page: measure it there
            const nb0 = document.getElementById('topnotes').getBoundingClientRect();
            const ab0 = ab ? document.getElementById('askcard').getBoundingClientRect() : null;
            return { y: y0, consolidated: document.body.classList.contains('consolidated'), notesH: Math.round(nb.height), notesBottom: Math.round(nb.bottom), navPos: getComputedStyle(document.getElementById('s-nav')).position,
              underNotes: pills.filter((x) => x.getBoundingClientRect().top < nb.bottom - 0.5).length, firstTakesClick: Boolean(hit && first.contains(hit)),
              askShown: Boolean(ab0), askBelowNotes: Boolean(ab0 && ab0.top >= nb0.bottom - 0.5), askTop: ab0 ? Math.round(ab0.top) : null, notesBottomTop: Math.round(nb0.bottom),
              hitWas: hit ? hit.tagName.toLowerCase() + (hit.id ? '#' + hit.id : '') + (typeof hit.className === 'string' && hit.className ? '.' + hit.className.trim().split(/\s+/).join('.') : '') : null };
          });
          const tag = `${engineName} a floating notice, 900x840 mac, scrolled halfway`;
          chk(r.y > 0 && !r.consolidated && r.notesH >= 90 && r.navPos === 'sticky' && r.askShown, `${tag}: control: the tab view, the notice and the Allow card show, the page scrolled and the nav is sticky`, JSON.stringify(r));
          chk(pollAskPaints >= 1, `${tag}: control: pollAsk reached the stubbed repaint`, JSON.stringify({ pollAskPaints }));
          chk(r.underNotes === 0 && r.firstTakesClick, `${tag}: every pill is below the floating notice, and the first one takes the click`, JSON.stringify(r));
          chk(r.askBelowNotes, `${tag}: at the top of the page the Allow card is below the floating notice, never under it`, JSON.stringify(r));
          notesRan += 1;
          await page.close();
        }
        /* #5301: on a phone (375x667), a floating notice in #topnotes must not cover #s-nav:
           the nav has position: static below 56rem and clears the notice with --topnotes-clear.
           Every pill must be below the notice, and the pills take the hit-test click. */
        {
          const page = await browser.newPage({ viewport: { width: 375, height: 667 }, hasTouch: true });
          await page.goto(URL + '/?tab=settings&sec=mac');
          await page.waitForSelector('#s-nav button[data-go]', { state: 'visible', timeout: 20000 });
          await coverLifted(page, `${engineName} a floating notice on phone, 375x667 mac`);
          await page.evaluate(() => {
            const conn = document.getElementById('conn'); if (conn) conn.hidden = true;
            const slot = document.createElement('div'); slot.dataset.check5301 = 'slot';
            const n = document.createElement('div');
            n.className = 'utoast login-adv';
            n.style.cssText = 'width:327px;height:65px;pointer-events:auto;';
            n.textContent = 'a phone floating notice';
            slot.appendChild(n);
            document.getElementById('topnotes').appendChild(slot);
          });
          await page.waitForTimeout(400);
          const r = await page.evaluate(() => {
            const nb = document.getElementById('topnotes').getBoundingClientRect();
            const pills = [...document.querySelectorAll('#s-nav button[data-go]')].filter((x) => !x.hidden && x.getClientRects().length);
            const active = pills.find((x) => x.classList.contains('on')) || pills[0];
            const ab = active.getBoundingClientRect();
            const px = ab.left + ab.width / 2, py = ab.top + ab.height / 2;
            const hit = document.elementFromPoint(px, py);
            /* kosmos#9695: name what the point hits, with the point, the viewport, the scroll and the pill's box, so a
               red says why. These fields named the loading cover on the hosted runner, which the wait above now
               clears first; they stay for any future miss. */
            const name = (el) => (el ? el.tagName.toLowerCase() + (typeof el.id === 'string' && el.id ? '#' + el.id : '') + (typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\s+/).join('.') : '') : null);
            const chain = []; for (let el = hit; el && chain.length < 6; el = el.parentElement) { chain.push(name(el)); if (el !== hit && typeof el.id === 'string' && el.id) break; }
            /* Every element under the point, and the visual viewport (kosmos#9695). */
            const stack = document.elementsFromPoint(px, py);
            const vv = window.visualViewport;
            return { notesH: Math.round(nb.height), navPos: getComputedStyle(document.getElementById('s-nav')).position,
              underNotes: pills.filter((x) => x.getBoundingClientRect().top < nb.bottom - 0.5).length, activeTakesClick: Boolean(hit && active.contains(hit)),
              active: name(active), hit: chain.length ? chain.join(' < ') : null, at: [Math.round(px), Math.round(py)],
              viewport: [window.innerWidth, window.innerHeight], scrollY: Math.round(window.scrollY),
              pill: [Math.round(ab.left), Math.round(ab.top), Math.round(ab.width), Math.round(ab.height)],
              pillInStack: stack.some((el) => active.contains(el)), stackTop: stack.slice(0, 3).map(name),
              vv: vv ? [Math.round(vv.offsetLeft), Math.round(vv.offsetTop), Math.round(vv.width), Math.round(vv.height), vv.scale] : null };
          });
          const tag = `${engineName} a floating notice on phone, 375x667 mac`;
          chk(r.notesH >= 65 && r.navPos === 'static', `${tag}: control: notice shows and nav is static below 56rem`, JSON.stringify(r));
          chk(r.underNotes === 0 && r.activeTakesClick, `${tag}: every pill is below the floating notice, and the active pill takes the click`, JSON.stringify(r));
          phoneNotesRan += 1;
          await page.close();
        }
        /* The consolidated view: Settings from the user menu, inside Projects, its own scroll box. */
        await fetch(URL + '/api/style', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ layout: 'consolidated' }) });
        for (const width of [1000, 1280]) {
          const page = await browser.newPage({ viewport: { width, height: 700 } });   // kosmos#10686: 600 until the 14th pill
          const errs = [];
          page.on('pageerror', (e) => { if (!/due to access control checks/.test(e.message)) errs.push(e.message); });   // as above
          const tag = `${engineName} consolidated view ${width}px mac`;
          /* #6910: the page's projects reads are held until Settings has been clicked. On a slow runner they landed
             after the click, and the first one's one-time auto-open (#867) took the display column back, hiding
             Settings. Holding them makes that order certain on every run, instead of on a slow one only. The page
             makes several reads at load, so every read waits, not only the first. Released 30 s after the click regardless. */
          let releaseProjects, heldTimer;
          const projectsHeld = new Promise((r) => { releaseProjects = () => { clearTimeout(heldTimer); r(); }; });
          // The read is fetch('/api/projects'), no query. A read this pattern missed would land before the click, and
          // the first control line below would then fail, so the arm cannot pass on an untested order.
          await page.route(/\/api\/projects$/, async (r) => {
            try {
              if (r.request().method() === 'GET') await projectsHeld;
              await r.continue();
            } catch { await r.abort().catch(() => {}); }
          });
          await page.goto(URL + '/?tab=projects');
          await page.waitForSelector('#userpop-settings', { state: 'attached', timeout: 20000 });
          await coverLifted(page, tag);
          /* #5018: the Settings link opens in place only once the layout is applied (userpopSettingsGo keys on
             body.consolidated); clicked before that, on a slow CI runner, it took the tab-view path and the pills
             never showed. Wait for the same class the handler reads, so the click always means the consolidated one. */
          await page.waitForFunction(() => document.body.classList.contains('consolidated'), null, { timeout: 20000 })
            .catch((e) => { throw new Error(`${tag}: the page never became consolidated: ${e.message}`); });
          const readBeforeClick = await page.evaluate(() => PJ_LOADED_ONCE);
          chk(readBeforeClick === false, `${tag}: control: no projects read had landed when Settings was clicked (the late-read order)`, JSON.stringify({ readBeforeClick }));
          await page.evaluate(() => document.getElementById('userpop-settings').click());
          heldTimer = setTimeout(releaseProjects, 30000);   // the fallback runs from the click, so a slow boot cannot spend it
          /* #6910: a timeout here said only "hidden", which cannot tell a Settings that never opened from one that opened
             and was hidden again, or from a nav that is there but has no size. Say which, with the state that decides it.
             Settings is read twice, 300 ms after the click and at the timeout, since one late read shows the same for the
             first two. The early read runs beside the wait and is only used if the wait fails. */
          const settingsEarly = page.waitForTimeout(300)
            .then(() => page.evaluate(() => { const ps = document.getElementById('panel-settings'); return ps ? ps.hidden : 'no #panel-settings'; }))
            .catch((x) => 'not read: ' + String(x.message).slice(0, 60));
          // Released only after the early sample, so it shows whether Settings opened before any read could land.
          chk((await settingsEarly) === false, `${tag}: control: Settings opened before the held projects read was let through`, JSON.stringify({ settingsHiddenAt300ms: await settingsEarly }));
          releaseProjects();
          await page.waitForFunction(() => PJ_LOADED_ONCE === true, null, { timeout: 20000 })
            .catch((e) => { throw new Error(`${tag}: the first projects read never landed: ${e.message}`); });
          await page.waitForTimeout(300);   // the read's own paint, auto-open included, has run
          /* The late read had a project to open (so the arm tests something), and none took the column. */
          const late = await page.evaluate(() => ({ active: PROJECTS.some((x) => !x.archived), want: WANT_PROJECT || null,
            layout: document.documentElement.getAttribute('data-layout'), cur: PJ_CURRENT,
            oneShown: !document.getElementById('pj-one-view').hidden }));
          chk(late.active && late.want === null && late.layout === 'consolidated', `${tag}: control: the late read had an active project the arrival auto-open could open`, JSON.stringify(late));
          chk(late.cur === null && !late.oneShown, `${tag}: the late read did not open a project over Settings (#6910)`, JSON.stringify(late));
          await page.waitForSelector('#s-nav button[data-go="mac"]', { state: 'visible', timeout: 20000 })
            .catch(async (e) => {
              const snap = page.evaluate(() => {
                const pill = document.querySelector('#s-nav button[data-go="mac"]');
                const ps = document.getElementById('panel-settings');
                const pj = document.getElementById('panel-projects');
                const box = pill && pill.getBoundingClientRect();
                const chain = [];
                for (let n = pill; n && n !== document.documentElement; n = n.parentElement) {
                  const cs = getComputedStyle(n);
                  // an element that is itself hidden or display:none, not every element under one
                  if (n.hidden || cs.display === 'none' || (n === pill && cs.visibility !== 'visible')) {
                    chain.push({ el: n.tagName.toLowerCase() + (n.id ? '#' + n.id : ''), hidden: n.hidden, display: cs.display, visibility: cs.visibility });
                  }
                }
                return { settingsHidden: ps ? ps.hidden : 'no #panel-settings',
                  settingsParent: ps ? (ps.parentElement ? ps.parentElement.id || ps.parentElement.tagName.toLowerCase() : 'detached') : null,
                  pill: pill ? { w: Math.round(box.width), h: Math.round(box.height), visibility: getComputedStyle(pill).visibility } : 'not in the page',
                  chain,
                  // the children of #panel-projects showing at the timeout
                  shownInProjects: pj ? [...pj.children].filter((c) => !c.hidden && c.id && getComputedStyle(c).display !== 'none').map((c) => c.id) : 'no #panel-projects',
                  layout: document.documentElement.getAttribute('data-layout'), body: document.body.className, url: location.href };
              });
              // a wedged page must not swap this error for a hang: give the read 5 s
              snap.catch(() => {});   // a read that fails after the 5 s is not a second, unhandled error
              let timer;
              const st = await Promise.race([snap, new Promise((r) => { timer = setTimeout(() => r({ evalFailed: 'no answer in 5 s' }), 5000); })])
                .catch((x) => ({ evalFailed: x.message }))
                .finally(() => clearTimeout(timer));
              // key order is deliberate: the Settings fields, then the page errors, then the rest
              const pageErrors = errs.slice(0, 3).map((m) => m.slice(0, 80));
              const out = Object.assign({ settingsHidden: st.settingsHidden, settingsHiddenAt300ms: await settingsEarly,
                settingsParent: st.settingsParent, pageErrors }, st);
              throw new Error(`${tag}: Computer pill never showed: ${JSON.stringify(out)}: ${e.message}`);
            });
          await page.evaluate(() => document.querySelector('#s-nav button[data-go="mac"]').click());
          await page.waitForTimeout(300);
          const read = () => page.evaluate(() => {
            const p = document.getElementById('panel-settings');
            const pb = p.getBoundingClientRect();
            return { cons: document.body.classList.contains('consolidated'), inProjects: p.parentElement && p.parentElement.id === 'panel-projects',
              scrolled: Math.round(p.scrollTop), limit: Math.round(parseFloat(getComputedStyle(p).paddingTop) + 16),
              navFromPanel: Math.round(document.getElementById('s-nav').getBoundingClientRect().top - pb.top) };
          });
          const atTop = await read();
          await page.evaluate(() => { const p = document.getElementById('panel-settings'); p.scrollTop = p.scrollHeight; });
          await page.waitForTimeout(200);
          const atEnd = await read();
          chk(atTop.cons && atTop.inProjects && atEnd.scrolled > 0, `${tag}: control: the consolidated view, Settings inside Projects, and the panel itself scrolled`, JSON.stringify({ atTop, atEnd }));
          chk([atTop, atEnd].every((x) => x.navFromPanel >= 0 && x.navFromPanel <= x.limit), `${tag}: the nav stays stuck within the panel's top padding plus 16px, at the top and scrolled to the end`, JSON.stringify({ atTop, atEnd }));
          chk(errs.length === 0, `${tag}: no page errors`, errs.join(' | '));
          consRan += 1;
          await page.close();
        }
      } finally {
        await browser.close();
      }
    }
  } finally {
    server.close();
    for (const d of ROOTS) { try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* best effort */ } }
  }
  chk(ran === 16 && shortRan === 8 && aboveRan === 8 && resizeRan === 2 && tallRan === 8 && notesRan === 2 && phoneNotesRan === 2 && consRan === 4, 'precondition: every engine, layout, width and section ran, and the short, near-threshold, resize, taller-header, floating-notice, phone-notice and consolidated arms on both engines', `ran=${ran} shortRan=${shortRan} aboveRan=${aboveRan} resizeRan=${resizeRan} tallRan=${tallRan} notesRan=${notesRan} phoneNotesRan=${phoneNotesRan} consRan=${consRan}`);
  console.log(fail.length ? `${fail.length} check(s) FAILED` : 'all checks passed');
  process.exit(fail.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
