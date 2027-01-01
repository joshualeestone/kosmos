'use strict';
// Browser-check-surface: sbadge cstep-market cstep-marketteam pj-one-view

/**
 * kosmos#10934 (Josh 12-12 16:56): Apple's App Store badge kept up at the bottom left of the desktop app, with an X on
 * hover that hides it (for good since kosmos#12049, which adds Google Play's badge beside it). The page and the badge files from web/icons (the black one is drawn), served on a stub http origin (WebKit
 * does not route file:// requests), no board, in Chromium and WebKit:
 *  - 1280x800, light: the badge sits 16 px from the left and bottom edges, links to the App Store listing, and its black
 *    artwork has loaded at 40 px high; the X is not shown;
 *  - the pointer on the badge shows the X at its right; Tab reaches the badge, then the X (the X shows on focus);
 *  - kosmos#12049: Google Play's badge 10 px to the right of Apple's, its mark 40 px high, linked to the Play listing, and
 *    the X to ITS right; on an agent's page (body.has-myagents) the two stand one above the other inside My Agents' 268
 *    px; not in an open project room, nor on an agent's page without My Agents; a click on the Play badge's middle
 *    reaches its link;
 *  - a click on the X removes the badge and keeps the time; a reload leaves it out; a close years old still leaves it out,
 *    and a close under #10934's old key does not (the control), and that key is gone after the launch (kosmos#12095);
 *  - dark (the system's): the same black Apple badge (Mona Lisa's review: one Apple badge on a screen);
 *  - the X sits to the pair's right, 10 px clear (Apple's clear space), centred on its height; the X is a cross of two bars
 *    centred in its circle within half a pixel (kosmos#12049); the pointer can cross to it; at rest the gap takes no click;
 *  - a phone (393 wide, touch, no hover) and the iPhone app's mark (html.kapptabs) at 1280: no badge on screen;
 *  - task 62: closed by the keyboard, the focus goes to the screen's open section or its tab (by the pointer, nowhere); the Close them
 *    bar hides the badge only on the Tasks page; the hide and the My Agents padding rule never overlap or both miss.
 *  - review 1: a window 1100 wide, a 1280 touch screen with no hover, My Agents folded, and (review 6) the one-screen layout and the Tasks Close them bar: no badge on screen;
 *  - kosmos#11111: the store and a team's page in New Agent: no badge on screen (the chart reaches the corner); a team page
 *    left unhidden with New Agent closed, and New Agent open on its Role step: the badge shows;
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
const PLAY = 'https://play.google.com/store/apps/details?id=io.kosmos.app';
const KEY = 'kosmos.storeBadges.closedAt';
const fails = [];
const say = (ok, label, extra) => { console.log((ok ? 'PASS  ' : 'FAIL  ') + label + (extra ? '  ' + extra : '')); if (!ok) fails.push(label); };

async function open(browser, opts, before) {
  const ctx = await browser.newContext(Object.assign({ viewport: { width: 1280, height: 800 }, colorScheme: 'light' }, opts));
  await ctx.route(ORIGIN + '/**', (r) => {
    const p = new URL(r.request().url()).pathname;
    if (p === '/') return r.fulfill({ status: 200, contentType: 'text/html', body: fs.readFileSync(PAGE) });
    const m = p.match(/^\/icons\/(app-store-(?:black|white)\.svg)$/);
    if (m) return r.fulfill({ status: 200, contentType: 'image/svg+xml', body: fs.readFileSync(nodePath.join(ROOT, 'web', 'icons', m[1])) });
    if (p === '/icons/google-play-badge.png') return r.fulfill({ status: 200, contentType: 'image/png', body: fs.readFileSync(nodePath.join(ROOT, 'web', 'icons', 'google-play-badge.png')) });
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
  const a = b.querySelector('a');
  const r = a.getBoundingClientRect();   // the badge itself (the wrapper also holds the X's corner)
  const pa = b.querySelector('a.sbadge-play');
  const pr = pa ? pa.getBoundingClientRect() : null;   // kosmos#12049: Google Play's, beside it
  const x = document.getElementById('sbadge-x');
  const xs = getComputedStyle(x), xr = x.getBoundingClientRect();
  const imgs = [...b.querySelectorAll('img')].map((i) => ({ src: i.getAttribute('src'), shown: getComputedStyle(i).display !== 'none', loaded: i.complete && i.naturalWidth > 0, h: i.getBoundingClientRect().height }));
  // What a click in the wrapper's gap between the badge and the X lands on.
  const ex = r.right + 5, ey = r.top + r.height / 2, under = document.elementFromPoint(ex, ey);
  return { present: true, shown: cs.display !== 'none' && r.width > 0, left: r.left, bottom: innerHeight - r.bottom, right: r.right, top: r.top,
    href: a.getAttribute('href'), play: pr ? { href: pa.getAttribute('href'), left: pr.left, right: pr.right, top: pr.top, bottom: pr.bottom, h: pr.height } : null, xShown: Number(xs.opacity) > 0.5 && xs.pointerEvents !== 'none',
    xL: xr.left, xB: xr.bottom, xT: xr.top, xCx: xr.left + xr.width / 2, xCy: xr.top + xr.height / 2, imgs,
    cornerFree: !(under && under.closest('#sbadge')),
    // kosmos#12049: and in the gap between the pair (Google Play's badge, the last) and the X.
    pairFree: (() => { const end = pr ? pr.right : r.right; const u = document.elementFromPoint(end + 5, ey); return !(u && u.closest('#sbadge')); })(),
    // And at the X's own centre: an unseen X must not take a click either.
    xFree: (() => { const u = document.elementFromPoint(xr.left + xr.width / 2, xr.top + xr.height / 2); return !(u && u.closest('#sbadge')); })() };
});
// Every badge image, not only the first: black() needs Google Play's PNG loaded too (kosmos#12049).
const settle = (page) => page.waitForFunction(() => [...document.querySelectorAll('#sbadge img')].every((i) => i.complete), null, { timeout: 15000 }).catch(() => {});
// Apple's black badge loaded at 40 px (Mona Lisa's review: the same Apple badge in both themes), then Google Play's, loaded,
// drawn 60 px with its own margin so its link (its mark) is 40 px high (kosmos#12049, as in the Kosmos+ pane).
const black = (r) => r.imgs.length === 2 && r.imgs[0].src === '/icons/app-store-black.svg' && r.imgs[0].shown && r.imgs[0].loaded && Math.abs(r.imgs[0].h - 40) < 0.5
  && r.imgs[1].src === '/icons/google-play-badge.png' && r.imgs[1].shown && r.imgs[1].loaded && Math.abs(r.imgs[1].h - 60) < 0.5 && !!r.play && Math.abs(r.play.h - 40) < 0.5;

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
        say(!!r.play && r.play.href === PLAY && Math.abs(r.play.left - (r.right + 10)) <= 0.5 && Math.abs(r.play.top - r.top) <= 0.5,
          tag + ' Google Play\'s badge sits 10 px to its right, on the same line, linked to the Play listing', JSON.stringify(r.play));
        const hit = await page.evaluate(() => { const a = document.querySelector('#sbadge a.sbadge-play'), r = a.getBoundingClientRect(); const u = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!(u && u.closest('a.sbadge-play')); });
        say(hit, tag + ' a click on the middle of Google Play\'s badge reaches its link');
        say(black(r), tag + ' light: Apple\'s black badge, loaded, 40 px high', JSON.stringify(r.imgs));
        say(r.cornerFree, tag + ' at rest, the gap beside the badge takes no click (the page under it does)');
        say(r.pairFree, tag + ' at rest, the gap between the pair and the X takes no click either');
        say(r.xFree, tag + ' at rest, the unseen X takes no click either');
        say(!r.xShown, tag + ' the X is hidden until the pointer or the keyboard comes');
        await page.hover('#sbadge > a');
        await page.waitForTimeout(250);
        const h = await look(page);
        say(h.xShown && !!h.play && Math.abs(h.xL - (h.play.right + 10)) <= 0.5 && Math.abs(h.xCy - (h.top + 20)) <= 0.5 && h.xT >= h.top && h.xB <= h.top + 40,
          tag + ' the pointer on it shows the X to the right of the pair, 10 px clear (Apple\'s clear space), centred on its height', JSON.stringify({ xShown: h.xShown, xL: h.xL, xCy: h.xCy, play: h.play, top: h.top }));
        // A person moving the pointer from the badge to the X, through the gap, keeps the X up and can press it.
        await page.mouse.move(h.right - 6, h.top + 6);
        await page.mouse.move(h.xCx, h.xCy, { steps: 12 });
        await page.waitForTimeout(150);
        const onX = await page.evaluate(() => { const x = document.getElementById('sbadge-x'), r = x.getBoundingClientRect(); const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return { at: at === x, shown: Number(getComputedStyle(x).opacity) > 0.5 }; });
        say(onX.at && onX.shown, tag + ' the pointer crossing the gap to the X keeps it up, and the X is what is under it', JSON.stringify(onX));
        // kosmos#12049 (Josh 12-31): the cross is centred in its circle, by the box its two bars draw, within half a pixel
        // both ways. CONTROL: the same measure on both bars moved 3 px to the right reads off-centre, so the check can fail.
        const ctr = await page.evaluate(() => {
          const x = document.getElementById('sbadge-x'), bars = [...x.querySelectorAll('.sbadge-xbar')];
          if (bars.length !== 2) return { bars: bars.length };
          const off = () => { const r = x.getBoundingClientRect(), b = bars.map((e) => e.getBoundingClientRect());
            const l = Math.min(b[0].left, b[1].left), rt = Math.max(b[0].right, b[1].right);
            const t = Math.min(b[0].top, b[1].top), bt = Math.max(b[0].bottom, b[1].bottom);
            return { w: rt - l, h: bt - t, dx: (l + rt) / 2 - (r.left + r.width / 2), dy: (t + bt) / 2 - (r.top + r.height / 2) }; };
          const now = off(); bars.forEach((e) => { e.style.left = 'calc(50% + 3px)'; }); const moved = off(); bars.forEach((e) => { e.style.left = ''; });
          return { bars: 2, glyph: x.textContent.trim() === '', svg: !!x.querySelector('svg'), now, moved };
        });
        say(ctr.bars === 2 && ctr.glyph && !ctr.svg && ctr.now.w > 8 && ctr.now.h > 8 && Math.abs(ctr.now.dx) <= 0.5 && Math.abs(ctr.now.dy) <= 0.5, tag + ' the X is a drawn cross of two bars, centred in its circle both ways', JSON.stringify(ctr));
        say(ctr.bars === 2 && Math.abs(ctr.moved.dx) > 2, tag + ' CONTROL: a cross moved 3 px reads off-centre', JSON.stringify(ctr.moved || null));
        // The control for the resting arm: with the pointer on the badge the gap IS the wrapper's, so the probe can say no.
        await page.hover('#sbadge > a');
        await page.waitForTimeout(150);
        const held = await look(page);
        say(!held.cornerFree, tag + ' control: with the pointer on the badge, the gap belongs to it');
        say(!held.pairFree, tag + ' control: and so does the gap between the pair and the X');
        // A mouse click on the badge (its navigation held back here) then the pointer away: the X goes and the gap frees,
        // though Chromium leaves the focus on the link (review 3: :focus-within kept both).
        await page.evaluate(() => document.querySelector('#sbadge > a').addEventListener('click', (e) => e.preventDefault()));
        await page.click('#sbadge > a');
        await page.mouse.move(640, 300);
        await page.waitForTimeout(250);
        const ac = await look(page);
        const focusedLink = await page.evaluate(() => document.activeElement === document.querySelector('#sbadge > a'));
        // Chromium focuses a link on a click: that is the case this arm exists for, so it must have happened there.
        if (engine === 'chromium') say(focusedLink, tag + ' (the click left the focus on the link, the case under test)');
        say(!ac.xShown && ac.cornerFree && ac.xFree, tag + ' after a mouse click on the badge and the pointer away, the X hides and the gap takes no click', JSON.stringify({ xShown: ac.xShown, cornerFree: ac.cornerFree, focusedLink }));
        await page.evaluate(() => document.activeElement && document.activeElement.blur());
        await page.mouse.move(640, 300);
        await page.waitForTimeout(250);
        say(!(await look(page)).xShown, tag + ' the pointer away hides the X again');
        // The keyboard. Chromium: Tab goes from the badge to its X. WebKit (the Mac app) skips links on Tab by default, so
        // there the focus is put on the X by script (Tab skips buttons too in the Mac's WebKit, by default), so this arm
        // checks only that keyboard focus on the X shows it, not that Tab reaches it. WebKit counts a script's focus as
        // keyboard focus (:focus-visible) only when the last input was a key, and a modifier alone (Shift) is not one
        // there: Linux WebKit in CI failed after a Shift. So a real key, Tab, goes first.
        if (engine === 'chromium') {
          await page.focus('#sbadge > a');
          const k1 = await page.evaluate(() => document.activeElement && document.activeElement.closest('#sbadge') ? document.activeElement.tagName : '');
          await page.keyboard.press('Tab');
          await page.waitForTimeout(200);
          const kp = await page.evaluate(() => !!(document.activeElement && document.activeElement.matches('#sbadge a.sbadge-play')));
          await page.keyboard.press('Tab');
          await page.waitForTimeout(200);
          const k2 = await page.evaluate(() => document.activeElement ? document.activeElement.id : '');
          say(k1 === 'A' && kp && k2 === 'sbadge-x' && (await look(page)).xShown, tag + ' Tab goes from the App Store badge to Google Play\'s, then to the X, and the X shows', k1 + ' -> ' + (kp ? 'play' : '?') + ' -> ' + k2);
        } else {
          await page.keyboard.press('Tab');
          await page.focus('#sbadge-x');
          await page.waitForTimeout(200);
          const on = await page.evaluate(() => ({ id: document.activeElement ? document.activeElement.id : '', fv: document.querySelector('#sbadge-x').matches(':focus-visible') }));
          say(on.id === 'sbadge-x' && on.fv && (await look(page)).xShown, tag + ' the X shows while it has the keyboard focus (put there by script after a key)', JSON.stringify(on));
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
    // Task 62: closed from the keyboard (Enter on the X), the focus goes to the screen on show, not the body: its open
    // section (Settings, an agent's conversation), its own tab (the agents board, Projects, Tasks), on Create's second
    // step its heading, or on Create's first step (no tab, no heading) its first control. CONTROL: before the close the
    // focus is on the X, so the arm sees a move and not a focus that was never there.
    // An agent's conversation (#panel-detail) is shown here by hand, as openDetail leaves it: this page has no board.
    for (const where of ['agents', 'projects', 'settings', 'tasks', 'create', 'create-step', 'conversation']) {
      const { ctx, page } = await open(browser, {});
      await settle(page);
      // Tasks is reachable only while its tab is in the bar (the board shows it from 25 tasks, #3559), so it is shown.
      if (where === 'tasks') await page.evaluate(() => { document.querySelector('#tabs .tab[data-tab="tasks"]').hidden = false; });
      if (where === 'projects' || where === 'settings' || where === 'tasks') await page.evaluate((w) => showTab(w), where);
      if (where === 'create') {   // the plain choice, as the board opens it where the marketplace is off (kosmos#11111: it is on unless set off)
        await page.evaluate(() => openCreate());
        await page.waitForFunction(() => !document.getElementById('cstep-market').hidden, null, { timeout: 5000 });
        say(await page.evaluate(() => document.getElementById('sbadge').getClientRects().length === 0), tag + ' on the marketplace the badge is not drawn');
        await page.evaluate(() => { MARKET_SEEN = false; openCreate(); });   // off last time, and not readable now: off
        await page.waitForFunction(() => !document.getElementById('cstep-kind').hidden && !document.getElementById('cstep-kind').classList.contains('nak-wait'), null, { timeout: 5000 });
      }
      // Create's second step, the screen choosing a path leaves. This calls cstep('role') directly, so nothing has
      // focused the heading; the focus is put on the X below. Its heading is the focusable one (tabindex -1).
      if (where === 'create-step') await page.evaluate(() => { openCreate(); cstep('role'); });
      // With My Agents, as a board with agents to list sets it (kosmos#12049: without it the badge is not on that page).
      if (where === 'conversation') await page.evaluate(() => { document.querySelectorAll('section.panel').forEach((p) => { p.hidden = true; }); document.getElementById('panel-detail').hidden = false; document.body.classList.add('has-myagents'); });
      await page.keyboard.press('Tab');
      await page.focus('#sbadge-x');
      const before = await page.evaluate(() => document.activeElement ? document.activeElement.id : '');
      await page.keyboard.press('Enter');
      const k = await page.evaluate(() => { const a = document.activeElement; return { gone: !document.getElementById('sbadge'), tag: a ? a.tagName : '', id: a ? a.id : '', tab: a ? a.getAttribute('data-tab') : null, tabindex: a ? a.getAttribute('tabindex') : null, outline: a ? getComputedStyle(a).outlineStyle : '', underline: a ? getComputedStyle(a).textDecorationLine : '', label: a ? a.getAttribute('aria-label') : null, inCreate: !!(a && a.closest('#panel-create')) }; });
      // A keyboard landing shows where it landed and has a name: an open section with the kbd-landed ring (#4961), or
      // the screen's own lit tab (focusBoardHome), which draws its own ring. Nothing on the page is changed to get there.
      const landed = where === 'settings' ? /^s-sec-/.test(k.id) && k.outline === 'solid' && !!k.label
        : where === 'conversation' ? k.id === 'd-sec-talk' && k.outline === 'solid' && !!k.label
        : where === 'create' ? k.id === 'create-back' && k.inCreate
        : where === 'create-step' ? k.id === 'cstep-role-title' && k.inCreate && k.underline === 'underline'   // its mark: an underline since kosmos#11111
        : k.tab === where && k.outline !== 'none';
      say(before === 'sbadge-x' && k.gone && landed, tag + ' closed by the keyboard on ' + where + ', the focus goes to ' + (where === 'settings' || where === 'conversation' ? 'its open section, with the landing ring' : where === 'create' ? 'its first control (Back)' : where === 'create-step' ? 'its step heading' : 'its own tab, with its ring') + ' (not the body)', JSON.stringify({ before, ...k }));
      await ctx.close();
    }
    // kosmos#12049: a close is for good. One years old still leaves it out; one under #10934's old 30-day key (the App
    // Store badge alone) does not, which is also the CONTROL that a page with a close stored can show the badge.
    {
      const { ctx, page } = await open(browser, {}, `try { localStorage.setItem('${KEY}', String(Date.now() - 3 * 365 * 864e5)); } catch {}`);
      await settle(page);
      say(!(await look(page)).present, tag + ' a close three years old: still left out');
      await ctx.close();
    }
    {
      const { ctx, page } = await open(browser, {}, `try { localStorage.setItem('kosmos.storeBadge.closedAt', String(Date.now())); } catch {}`);
      await settle(page);
      say((await look(page)).shown === true, tag + ' CONTROL: a close of the App Store badge alone (the old key) does not hide the pair');
      // kosmos#12095: the launch removes the old key, which nothing reads.
      say((await page.evaluate(() => localStorage.getItem('kosmos.storeBadge.closedAt'))) === null, tag + ' the old key is gone after the launch');
      await ctx.close();
    }
    // kosmos#12049: on an agent's page, My Agents (268 px) is too narrow for the pair side by side, so it stacks: Apple's
    // above, Google Play's 10 px under it, both 16 px from the left, and the X to the pair's right, centred on its height,
    // all inside the column. body.has-myagents is set by hand, as paintMyAgents does (this page has no board).
    // CONTROL: the side-by-side arm above.
    {
      const where = 'agent';
      const { ctx, page } = await open(browser, {});
      await settle(page);
      await page.evaluate(() => document.body.classList.add('has-myagents'));
      await page.hover('#sbadge > a');
      await page.waitForTimeout(250);
      const s = await look(page);
      const ok = s.present && !!s.play && Math.abs(s.play.left - 16) <= 0.5 && Math.abs(s.play.top - (s.top + 50)) <= 0.5
        && Math.abs(s.bottom - 16 - 50) <= 0.5 && s.xShown && Math.abs(s.xCy - (s.top + 45)) <= 0.5
        && Math.abs(s.xL - (Math.max(s.right, s.play.right) + 10)) <= 0.5 && s.xL + 24 <= 268;
      say(ok, tag + ' on an agent\'s page the two stack inside My Agents, the X centred on the pair', JSON.stringify({ top: s.top, right: s.right, bottom: s.bottom, play: s.play, xL: s.xL, xCy: s.xCy }));
      // The Play badge's image takes no pointer (its transparent margin is no link): its link's own box does.
      const hit = await page.evaluate(() => { const a = document.querySelector('#sbadge a.sbadge-play'), r = a.getBoundingClientRect(); const u = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!(u && u.closest('a.sbadge-play')); });
      say(hit, tag + ' a click on the middle of Google Play\'s badge reaches its link (' + where + ')');
      await ctx.close();
    }
    // kosmos#12049: an open project room: no badge on screen. CONTROL: Projects with no project open, shown.
    {
      const { ctx, page } = await open(browser, {});
      await settle(page);
      await page.evaluate(() => { document.querySelectorAll('section.panel').forEach((p) => { p.hidden = p.id !== 'panel-projects'; }); });
      const list = (await look(page)).shown;
      await page.evaluate(() => { document.getElementById('pj-one-view').hidden = false; });
      const room = (await look(page)).shown;
      say(list === true && room === false, tag + ' an open project room: no badge on screen (CONTROL: Projects with none open, shown)', JSON.stringify({ list, room }));
      await ctx.close();
    }
    // kosmos#12049: an agent's page with no My Agents column: no badge on screen. CONTROL: the same page with it, shown.
    {
      const { ctx, page } = await open(browser, {});
      await settle(page);
      await page.evaluate(() => { document.querySelectorAll('section.panel').forEach((p) => { p.hidden = true; }); document.getElementById('panel-detail').hidden = false; });
      const bare = (await look(page)).shown;
      await page.evaluate(() => document.body.classList.add('has-myagents'));
      const withList = (await look(page)).shown;
      say(bare === false && withList === true, tag + ' an agent\'s page with no My Agents: no badge on screen (CONTROL: with it, shown)', JSON.stringify({ bare, withList }));
      await ctx.close();
    }
    // Dark, by the system.
    {
      const { ctx, page } = await open(browser, { colorScheme: 'dark' });
      await settle(page);
      const r = await look(page);
      say(r.present && black(r), tag + ' dark: the same black Apple badge as the light theme and the Kosmos+ pane', JSON.stringify(r.imgs));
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
      ['My Agents folded (body.myagents-folded)', {}, () => document.body.classList.add('myagents-folded')],
      // Review 6: the one-screen layout, and the Tasks page's sticky Close them bar while tasks are selected.
      ['the one-screen layout (body.consolidated)', {}, () => document.body.classList.add('consolidated')],
      ['the Tasks Close them bar up (#tsk-bulk shown, on the Tasks page)', {}, () => { document.getElementById('panel-tasks').hidden = false; document.getElementById('tsk-bulk').hidden = false; }],
      // kosmos#11111: the store (Discover) and a team's page, whose workflow chart reaches the bottom left corner.
      ['the store (Discover, in New Agent)', {}, () => { document.getElementById('panel-create').hidden = false; document.getElementById('cstep-market').hidden = false; }],
      ['a team\'s page in the store', {}, () => { document.getElementById('panel-create').hidden = false; document.getElementById('cstep-marketteam').hidden = false; }]]) {
      const { ctx, page } = await open(browser, opts);
      await settle(page);
      if (after) await page.evaluate(after);
      const r = await look(page);
      say(!r.present || !r.shown, tag + ' ' + what + ': no badge on screen', JSON.stringify({ present: r.present, shown: r.shown }));
      await ctx.close();
    }
    // kosmos#11111 CONTROL: a team's page left unhidden while New Agent is closed hides nothing (the rule is not just
    // "the team page element is unhidden").
    {
      const { ctx, page } = await open(browser, {});
      await settle(page);
      await page.evaluate(() => { document.getElementById('panel-create').hidden = true; document.getElementById('cstep-marketteam').hidden = false; });
      const r = await look(page);
      say(r.present && r.shown, tag + ' a team page left unhidden while New Agent is closed: the badge still shows', JSON.stringify({ present: r.present, shown: r.shown }));
      await ctx.close();
    }
    // kosmos#11111 CONTROL, the other half: New Agent open on a screen that is not the store shows the badge (the rule is
    // not just "New Agent is open").
    {
      const { ctx, page } = await open(browser, {});
      await settle(page);
      const open2 = await page.evaluate(() => { openCreate(); cstep('role'); return !document.getElementById('panel-create').hidden && !document.getElementById('cstep-role').hidden && document.getElementById('cstep-market').hidden; });
      const r = await look(page);
      say(open2 && r.present && r.shown, tag + ' New Agent open on its Role step, not the store: the badge still shows', JSON.stringify({ open: open2, present: r.present, shown: r.shown }));
      await ctx.close();
    }
    // Review 4: a close by the pointer moves no focus. Only Chromium can catch a regression here: it focuses a clicked
    // button, so without the keyboard test the agents board's tab would take the focus; WebKit never focuses it.
    {
      const { ctx, page } = await open(browser, {});
      await settle(page);
      await page.hover('#sbadge > a');
      await page.waitForTimeout(250);
      await page.click('#sbadge-x');
      const m = await page.evaluate(() => { const a = document.activeElement; return { gone: !document.getElementById('sbadge'), tag: a ? a.tagName : '', tab: a ? a.getAttribute('data-tab') : null }; });
      say(m.gone && m.tab === null && m.tag === 'BODY', tag + ' closed by the pointer: the badge goes and no focus moves (no tab takes it)', JSON.stringify(m));
      await ctx.close();
    }
    // Task 62: the hide and the My Agents padding rule are found, and exactly one matches either side of 1160 (so no
    // whole width is left with the badge and no padding, or neither). It cannot reach a width
    // between 1159 and 1160: measured, both engines lay a 1159.5px frame out 1160 wide, so the old max-width: 1159px
    // passes here too, and the exact complement is kept as a definition, not a measured fix.
    {
      const { ctx, page } = await open(browser, {});
      await settle(page);
      const q = await page.evaluate(() => {
        const css = [...document.styleSheets].flatMap((sh) => { try { return [...sh.cssRules]; } catch { return []; } });
        // The two rules by their 1160 media query too: find takes the first match, so another block that also hides
        // .sbadge, placed before them, is not taken for them.
        const at1160 = (r) => r.media && /1160px/.test(r.media.mediaText) && r.cssRules;
        const hide = css.find((r) => at1160(r) && [...r.cssRules].some((x) => x.selectorText === '.sbadge' && x.style.display === 'none'));
        const pad = css.find((r) => at1160(r) && [...r.cssRules].some((x) => /body\.has-sbadge/.test(x.selectorText || '')));
        return { hide: hide ? hide.media.mediaText : '', pad: pad ? pad.media.mediaText : '' };
      });
      // Each width is an iframe's: media queries inside it read the frame's width.
      const rows = await page.evaluate(async ([a, b]) => {
        const out = [];
        for (const w of [1100, 1159, 1160, 1280]) {
          const f = document.createElement('iframe');
          f.style.cssText = 'position:fixed;left:0;top:0;border:0;height:50px;width:' + w + 'px';
          document.body.appendChild(f);
          await new Promise((r) => setTimeout(r, 30));
          const m = f.contentWindow.matchMedia;
          out.push({ w: f.contentWindow.innerWidth, frame: w, hide: m(a).matches, pad: m(b).matches });
          f.remove();
        }
        return out;
      }, [q.hide, q.pad]);
      say(!!q.hide && !!q.pad && rows.length === 4 && rows.every((r) => r.hide !== r.pad), tag + ' the hide and the My Agents padding rule: exactly one matches either side of 1160', JSON.stringify({ q, rows }));
      await ctx.close();
      // Review 4: the hover half, on a screen with no hover (Chromium's mobile emulation; Playwright's WebKit has none).
      if (engine === 'chromium') {
        const t = await browser.newContext({ viewport: { width: 1280, height: 800 }, hasTouch: true, isMobile: true });
        const tp = await t.newPage();
        // The viewport tag, or mobile emulation lays the page out 980 wide and the width half alone would hide it.
        await tp.setContent('<meta name="viewport" content="width=device-width"><p>x</p>');
        const h = await tp.evaluate(([a, b]) => ({ w: innerWidth, none: matchMedia('(hover: none)').matches, hide: matchMedia(a).matches, pad: matchMedia(b).matches }), [q.hide, q.pad]);
        say(h.w >= 1160 && h.none && h.hide && !h.pad, tag + ' with no hover at 1280 wide: the hide matches and the padding rule does not', JSON.stringify(h));
        await t.close();
      }
    }
    // The Close them bar going away again brings the badge back (and is the control that the bar arm saw the bar).
    {
      const { ctx, page } = await open(browser, {});
      await settle(page);
      await page.evaluate(() => { document.getElementById('panel-tasks').hidden = false; document.getElementById('tsk-bulk').hidden = false; });
      const up = await look(page);
      // Task 62: a selection left on the Tasks page keeps the bar unhidden after another page is opened; it hides the
      // badge only while Tasks is on screen.
      await page.evaluate(() => { document.getElementById('panel-tasks').hidden = true; });
      const away = await look(page);
      await page.evaluate(() => { document.getElementById('panel-tasks').hidden = false; document.getElementById('tsk-bulk').hidden = true; });
      const down = await look(page);
      say(up.present && !up.shown && away.shown && down.shown, tag + ' the badge leaves while the Close them bar is up on the Tasks page, and shows on another page and when the bar goes', JSON.stringify({ up: up.shown, away: away.shown, down: down.shown }));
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
