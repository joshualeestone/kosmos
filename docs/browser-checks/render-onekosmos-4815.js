'use strict';
// Browser-check-surface: MULTI_KOSMOS worldsw-onekosmos worldsw-fixed worldswOneKosmos worldsw-tip worldsw-tip-x computersReadSoon
// (#2518) the distinctive web/index.html tokens this check asserts: one Kosmos per computer (kosmos#4815).
/* kosmos#4815 (Josh, #admin 2026-09-30 19:50): "I want to remove multiple Kosmoses ... I just want it commented out
 * so that it's not visible on anything." The structure stays behind one switch (MULTI_KOSMOS, default off).
 *
 * On a board with TWO Kosmoses, rendered through the SHIPPED worldswRender and computersFetch (the computers read
 * is stubbed), in the real page, both engines, light and dark:
 *   - one computer on the account: the top-left shows nothing (#6396), nothing opens, and no "Kosmoses" or
 *     "New Kosmos" is visible anywhere on the page;
 *   - not signed in (the route's { ok: false }): nothing there either (#6396);
 *   - four computers: it names this one, opens, and the menu holds ONLY Your computers (no Kosmoses list, no New
 *     Kosmos, and no separator above the section, since nothing sits above it);
 *   - a screen reader hears the openable one as a menu; the hidden one is not in the accessibility tree;
 *   - after a good read, a FAILED read keeps the name and the menu and says it could not reach the computers, and a
 *     SLOW read shows "Checking your computers..." rather than an empty menu (review round 1);
 *   - at BOOT, with nothing called by hand: four computers name this one and open; no answer starts with nothing
 *     there and recovers on the page's own re-read (review round 2);
 *   - failed reads back off, and a hidden tab waits and reads when it is looked at again (review round 5);
 *   - #6403: another computer arriving shows the switcher without a reload (window focus or the tab shown again, a
 *     minute after the last read; CONTROL within the minute), with a one-line tip the first time; the menu, the close
 *     button and a click on it put it away; once only across a reload; a forced
 *     read that finds one computer looks again soon (CONTROL: an ordinary read waits); seen only when a person can see
 *     it (a hidden tab, a layout that hides it, then a resize); a forced read owed while hidden; no look-back reads
 *     while not signed in (CONTROL: a forced read still reads); a click on the tip puts it away; back to one computer,
 *     the tip goes;
 *   - CONTROL, the answer this check must be able to give: with the switch back on (localStorage
 *     kosmos.multiKosmos = 1), the same board shows the Kosmoses list, New Kosmos and "Kosmos 1".
 *
 * Run: NODE_PATH=$HOME/work/pw-runtime/node_modules node docs/browser-checks/render-onekosmos-4815.js
 *      (HEADED=0 on a machine with no console session)
 */
const path = require('node:path');
const playwright = require('playwright');
const ENGINES = ['chromium', 'webkit'];
const PAGE = 'file://' + path.join(path.resolve(__dirname, '..', '..'), 'web', 'index.html');

const problems = [];
let pass = 0;
function ok(name, cond, detail) { if (cond) pass += 1; else problems.push(name + (detail ? ' -- ' + detail : '')); }

const DOMAIN = 'kosmosplus.example';
const ME = { name: 'studio-laptop', address: 'studio-laptop.' + DOMAIN, this: true, online: true };
const ANSWERS = {
  one: { ok: true, domain: DOMAIN, computers: [ME] },
  // The route's real shapes (engine/account-computers.js): not signed in is MARKED; Kosmos+ failing is a bare ok: false.
  none: { ok: false, signedIn: false, because: 'this computer is not signed in to Kosmos+' },
  down: { ok: false, because: 'Kosmos+ did not answer' },
  four: { ok: true, domain: DOMAIN, computers: [ME,
    { name: 'desk-mini', address: 'desk-mini.' + DOMAIN, this: false, online: true },
    { name: 'render-box', address: 'render-box.' + DOMAIN, this: false, online: true, updating: true },
    { name: 'garage-pc', address: 'garage-pc.' + DOMAIN, this: false, online: false }] },
};
const WORLDS = { worlds: [{ id: 'w1', name: 'Kosmos 1' }, { id: 'w2', name: 'Client work' }], activeWorldId: 'w1', bootedWorldId: 'w1' };

(async () => {
  for (const engine of ENGINES) {
    const browser = await playwright[engine].launch({ headless: process.env.HEADED === '0' });
    for (const theme of ['light', 'dark']) {
      for (const multi of [false, true]) {
        const page = await browser.newPage({ viewport: { width: 1200, height: 900 }, colorScheme: theme });
        if (multi) await page.addInitScript(() => { try { localStorage.setItem('kosmos.multiKosmos', '1'); } catch {} });
        const HARNESS = /ERR_FILE_NOT_FOUND|URL scheme "file"|Failed to (fetch|load)|access control checks|Cross origin requests are only supported for HTTP|Not allowed to load local resource/;
        page.on('pageerror', (e) => { if (!HARNESS.test(e.message)) problems.push(`[${engine} ${theme}] pageerror: ${e.message}`); });
        await page.addInitScript((answers) => {
          window.setInterval = () => 0;
          window.__answers = answers; window.__which = window.__bootWhich || 'one';
          const real = window.fetch;
          window.fetch = (url, opts) => {
            if (String(url).indexOf('/api/remote/computers') !== -1) {
              const which = window.__which;
              if (which === 'fail') return Promise.reject(new TypeError('the relay did not answer'));
              const body = () => new Response(JSON.stringify(window.__answers[which === 'slow' ? 'four' : which]), { status: 200, headers: { 'content-type': 'application/json' } });
              if (which === 'slow') return new Promise((r) => setTimeout(() => r(body()), 800));
              return Promise.resolve(body());
            }
            return real(url, opts);
          };
        }, ANSWERS);
        await page.goto(PAGE);
        const t = `[${engine} ${theme}${multi ? ' switch ON' : ''}]`;

        /* Render the two-Kosmos board through the shipped functions, with one computers answer, then read it. */
        const read = (which) => page.evaluate(async ({ worlds, which }) => {
          const fr = document.getElementById('firstrun'); if (fr) fr.hidden = true;
          window.__which = which;
          worldswClose();
          worldswRender(worlds, {});
          await computersFetch();
          const sw = document.getElementById('worldsw'), btn = document.getElementById('worldsw-btn');
          const chev = btn.querySelector('.worldsw-chev');
          const vis = (id) => { const el = document.getElementById(id); return !!el && !el.hidden && el.getClientRects().length > 0; };
          const out = {
            shown: vis('worldsw'),
            name: document.getElementById('worldsw-name').textContent,
            chev: !!chev && getComputedStyle(chev).display !== 'none',
            border: getComputedStyle(btn).borderTopColor,
            listShown: vis('worldsw-list'), newShown: vis('worldsw-new'),
            expanded: btn.getAttribute('aria-expanded'), tab: btn.getAttribute('tabindex'),
          };
          btn.click();
          await new Promise((r) => setTimeout(r, 50));
          out.opened = vis('worldsw-menu');
          // #6396: inside a hidden switcher nothing is visible, so the attributes say what the code did.
          out.menuOpen = !document.getElementById('worldsw-menu').hidden;
          out.listOn = !document.getElementById('worldsw-list').hidden; out.newOn = !document.getElementById('worldsw-new').hidden;
          out.listInMenu = vis('worldsw-list'); out.newInMenu = vis('worldsw-new'); out.computers = vis('worldsw-computers');
          out.sepAbove = getComputedStyle(document.getElementById('worldsw-computers')).borderTopWidth;
          // Every visible word on the page, menu open: "Kosmoses" (plural) and "New Kosmos" must be nowhere.
          out.plural = /Kosmoses|New Kosmos/.test(document.body.innerText);
          worldswClose();
          return out;
        }, { worlds: WORLDS, which });

        if (!multi) {
          const one = await read('one');
          ok(`${t} #6396: one computer: nothing shows top-left and nothing opens`, !one.shown && !one.menuOpen, JSON.stringify(one));
          ok(`${t} one computer: no Kosmoses list, no New Kosmos, no "Kosmoses" or "New Kosmos" on the page`, !one.listOn && !one.newOn && !one.plural, JSON.stringify(one));
          const none = await read('none');
          ok(`${t} #6396: not signed in (the marked answer): nothing shows top-left, nothing opens`, !none.shown && !none.menuOpen && !none.plural, JSON.stringify(none));
          /* #6396 reviews 1, 2: the open menu, focused, when a re-read says one computer: the menu and the At a glance sheet
             go, and focus lands on a visible header control (the K mark), not the page; in both layouts. */
          const hide = (layout) => page.evaluate(async ({ worlds, layout }) => {
            const cons = layout === 'consolidated';
            document.documentElement.setAttribute('data-layout', cons ? 'consolidated' : 'tabs');
            document.body.classList.toggle('consolidated', cons);
            // The K mark is the first of the fallbacks and shows in both layouts, so it is where focus must land.
            const where = () => { const a = document.activeElement; return { onK: !!a && a.id === 'klink' && a.getClientRects().length > 0, tag: a && a.tagName + '#' + a.id }; };
            window.__which = 'four'; worldswRender(worlds, {}); await computersFetch();
            document.getElementById('worldsw-btn').click(); await new Promise((r) => setTimeout(r, 80));
            const row = document.getElementById('worldsw-glance'); if (row) row.focus();   // a control in the open menu
            const before = { open: !document.getElementById('worldsw-menu').hidden, inside: document.getElementById('worldsw').contains(document.activeElement) };
            window.__which = 'one'; await computersFetch(); await new Promise((r) => setTimeout(r, 50));
            const out = { before, menuOpen: !document.getElementById('worldsw-menu').hidden, focus: where() };
            // The At a glance sheet open when it hides: it closes, and the scroll lock it holds lets go.
            window.__which = 'four'; worldswRender(worlds, {}); await computersFetch();
            wvOpen(); await new Promise((r) => setTimeout(r, 50));
            out.wvBefore = !document.getElementById('wv-modal').hidden;
            out.lockedBefore = getComputedStyle(document.documentElement).overflow === 'hidden';
            window.__which = 'one'; await computersFetch(); await new Promise((r) => setTimeout(r, 50));
            out.wvOpen = !document.getElementById('wv-modal').hidden;
            out.locked = getComputedStyle(document.documentElement).overflow === 'hidden';
            out.wvFocus = where();
            document.documentElement.setAttribute('data-layout', 'tabs'); document.body.classList.remove('consolidated');
            return out;
          }, { worlds: WORLDS, layout });
          for (const layout of ['tabs', 'consolidated']) {
            const gone = await hide(layout);
            ok(`${t} #6396 (${layout}): hiding with the menu open and focused closes it and moves focus to the K mark, not the page`,
              gone.before.open && gone.before.inside && !gone.menuOpen && gone.focus.onK, JSON.stringify(gone));
            ok(`${t} #6396 (${layout}): hiding with At a glance open closes the sheet and lets go of its scroll lock, focus on the K mark`,
              gone.wvBefore && gone.lockedBefore && !gone.wvOpen && !gone.locked && gone.wvFocus.onK, JSON.stringify(gone));
          }
          const four = await read('four');
          ok(`${t} four computers: it shows, names this one and opens (#6396 CONTROL: the hidden arms above can fail)`, four.shown && four.name === 'studio-laptop' && four.chev && four.opened, JSON.stringify(four));
          ok(`${t} four computers: the menu holds only Your computers, with no separator above it`,
            four.computers && !four.listInMenu && !four.newInMenu && four.sepAbove === '0px' && !four.plural, JSON.stringify(four));
          ok(`${t} a screen reader: the openable one is a menu button and a Tab stop`,
            four.expanded === 'false' && four.tab === null, JSON.stringify({ four: [four.expanded, four.tab] }));
          /* #6403: the switcher appears without a reload once another computer is there, with a one-line tip the first time. */
          const tip = await page.evaluate(async ({ worlds }) => {
            const vis = (id) => { const el = document.getElementById(id); return !!el && !el.hidden && el.getClientRects().length > 0; };
            try { localStorage.removeItem('kosmos.switcherTipSeen'); } catch {} COMPUTERS_TIP_SHOWN = false;
            window.__which = 'one'; worldswRender(worlds, {}); await computersFetch();
            const before = { shown: vis('worldsw'), tip: !document.getElementById('worldsw-tip').hidden };   // the tip's own state
            // The page looked at again a minute or more after the last answer reads again (the window's focus).
            COMPUTERS_READ_AT = Date.now() - 61 * 1000;
            window.__which = 'four';
            window.dispatchEvent(new Event('focus'));
            await new Promise((r) => setTimeout(r, 150));
            const after = { shown: vis('worldsw'), tip: vis('worldsw-tip'), says: (document.getElementById('worldsw-tip') || {}).textContent || '' };
            document.getElementById('worldsw-btn').click(); await new Promise((r) => setTimeout(r, 60));
            const opened = { tip: vis('worldsw-tip'), menu: vis('worldsw-menu') };
            worldswClose();
            return { before, after, opened };
          }, { worlds: WORLDS });
          ok(`${t} #6403: one computer: no switcher, no tip`, !tip.before.shown && !tip.before.tip, JSON.stringify(tip));
          ok(`${t} #6403: another computer arrives and the window is looked at again: the switcher shows with its one-line tip, no reload`,
            tip.after.shown && tip.after.tip && /Switch between your computers here\./.test(tip.after.says), JSON.stringify(tip));
          ok(`${t} #6403: opening the menu puts the tip away`, tip.opened.menu && !tip.opened.tip, JSON.stringify(tip));
          /* CONTROL for the focus read: a look back within a minute of the last answer does not read again. */
          const recent = await page.evaluate(async ({ worlds }) => {
            window.__which = 'one'; worldswRender(worlds, {}); await computersFetch();
            window.__which = 'four';
            window.dispatchEvent(new Event('focus'));
            await new Promise((r) => setTimeout(r, 150));
            return { shown: !document.getElementById('worldsw').hidden };
          }, { worlds: WORLDS });
          ok(`${t} #6403 CONTROL: looked at again within a minute: no extra read, still nothing top-left`, !recent.shown, JSON.stringify(recent));
          /* #6403 review 1: the close button puts the tip away and leaves focus on the switcher; the tab shown again a minute
             after the last look reads too (visibilitychange, not only focus). */
          const closeAndShow = await page.evaluate(async ({ worlds }) => {
            try { localStorage.removeItem('kosmos.switcherTipSeen'); } catch {} COMPUTERS_TIP_SHOWN = false;
            window.__which = 'one'; worldswRender(worlds, {}); await computersFetch();
            COMPUTERS_READ_AT = Date.now() - 61 * 1000;
            COMPUTERS_STALE_WHILE_HIDDEN = false;   // isolate the look-back path from the stale-tab one
            window.__which = 'four';
            document.dispatchEvent(new Event('visibilitychange'));
            await new Promise((r) => setTimeout(r, 150));
            const btn = document.getElementById('worldsw-btn');
            const shown = !document.getElementById('worldsw').hidden && !document.getElementById('worldsw-tip').hidden;
            const described = btn.getAttribute('aria-describedby');
            document.getElementById('worldsw-tip-x').click();
            const a = document.activeElement;
            return { shown, described, tipAfter: !document.getElementById('worldsw-tip').hidden, focus: a && a.id, describedAfter: btn.getAttribute('aria-describedby') };
          }, { worlds: WORLDS });
          ok(`${t} #6403: the tab shown again reads too; the tip describes the switcher while it is up`,
            closeAndShow.shown && closeAndShow.described === 'worldsw-tip-text', JSON.stringify(closeAndShow));
          ok(`${t} #6403: the tip's close button puts it away and focus stays on the switcher`,
            !closeAndShow.tipAfter && closeAndShow.focus === 'worldsw-btn' && closeAndShow.describedAfter === null, JSON.stringify(closeAndShow));
          /* #6403 review 2: a forced read (after an Allow, or let in) that still finds one computer looks again soon, not in
             five minutes; CONTROL: an ordinary read that finds one computer does not. */
          const soon = await page.evaluate(async ({ worlds }) => {
            window.__kosmosComputersRetryMs = 200;   // the follow-up is min(15 s, the first retry), shortened here
            const run = async (force) => {
              window.__which = 'one'; worldswRender(worlds, {}); await computersFetch();
              COMPUTERS_READ_AT = 0; COMPUTERS_EXPECT_UNTIL = 0;
              if (force) computersReadSoon(true); else await computersFetch();
              await new Promise((r) => setTimeout(r, 100));
              window.__which = 'four';
              await new Promise((r) => setTimeout(r, 500));
              return !document.getElementById('worldsw').hidden;
            };
            const forced = await run(true);
            const plain = await run(false);
            delete window.__kosmosComputersRetryMs;
            return { forced, plain };
          }, { worlds: WORLDS });
          ok(`${t} #6403: a forced read that finds one computer looks again soon and then shows the switcher`, soon.forced === true, JSON.stringify(soon));
          ok(`${t} #6403 CONTROL: an ordinary read that finds one computer waits (no switcher half a second later)`, soon.plain === false, JSON.stringify(soon));
          /* #6403 reviews 5, 7: the tip takes clicks itself (review 7); it is marked seen only once it can be seen (CONTROL:
             shown, it is); a forced read owed while hidden brings its follow-ups when the tab is shown. */
          const r5 = await page.evaluate(async ({ worlds }) => {
            const reset = () => { try { localStorage.removeItem('kosmos.switcherTipSeen'); } catch {} COMPUTERS_TIP_SHOWN = false; };
            const key = () => { try { return localStorage.getItem('kosmos.switcherTipSeen'); } catch { return 'n/a'; } };
            // Visible: marked seen.
            reset(); window.__which = 'one'; worldswRender(worlds, {}); await computersFetch();
            window.__which = 'four'; await computersFetch(); await new Promise((r) => setTimeout(r, 30));
            const tip = document.getElementById('worldsw-tip');
            // What a click at the tip's centre lands on: the tip itself, never a control hidden under it.
            const rc = tip.getBoundingClientRect();
            const hit = document.elementFromPoint(rc.left + rc.width / 2, rc.top + rc.height / 2);
            const pe = { onTip: !!hit && tip.contains(hit) };
            const seenVisible = key();
            // The switcher hidden by the layout (a phone over Kosmos+): not marked.
            reset(); window.__which = 'one'; worldswRender(worlds, {}); await computersFetch();
            const sw = document.getElementById('worldsw'); sw.style.setProperty('display', 'none', 'important');
            window.__which = 'four'; await computersFetch(); await new Promise((r) => setTimeout(r, 30));
            const seenHidden = key();
            sw.style.removeProperty('display');
            // Forced while hidden: shown again, the read carries the follow-up window.
            window.__which = 'one'; worldswRender(worlds, {}); await computersFetch();
            window.__hid5 = true;
            Object.defineProperty(document, 'hidden', { configurable: true, get: () => window.__hid5 });
            COMPUTERS_EXPECT_UNTIL = 0;
            computersReadSoon(true);
            const owedWhileHidden = COMPUTERS_EXPECT_UNTIL === 0 && COMPUTERS_STALE_WHILE_HIDDEN === true;
            window.__hid5 = false; document.dispatchEvent(new Event('visibilitychange'));
            const expectAfter = COMPUTERS_EXPECT_UNTIL > Date.now();
            delete document.hidden;
            await new Promise((r) => setTimeout(r, 50));
            COMPUTERS_EXPECT_UNTIL = 0;   // close the follow-up window (the next arm's read clears any timer still set)
            return { pe, seenVisible, seenHidden, owedWhileHidden, expectAfter };
          }, { worlds: WORLDS });
          ok(`${t} #6403: a click at the tip's centre lands on the tip, never on a control hidden under it`, r5.pe.onTip === true, JSON.stringify(r5));
          ok(`${t} #6403 CONTROL: a tip that was shown is marked seen`, r5.seenVisible === '1', JSON.stringify(r5));
          ok(`${t} #6403: a tip the layout hides is not marked seen`, r5.seenHidden === null, JSON.stringify(r5));
          ok(`${t} #6403: a forced read owed while hidden brings its follow-ups when the tab is shown`, r5.owedWhileHidden && r5.expectAfter, JSON.stringify(r5));
          /* #6403 review 6: a tip shown in a hidden tab is not seen until the tab is shown; one the layout hid is seen once a
             resize lays it out. */
          const r6 = await page.evaluate(async ({ worlds }) => {
            const reset = () => { try { localStorage.removeItem('kosmos.switcherTipSeen'); } catch {} COMPUTERS_TIP_SHOWN = false; };
            const key = () => { try { return localStorage.getItem('kosmos.switcherTipSeen'); } catch { return 'n/a'; } };
            reset(); window.__which = 'one'; worldswRender(worlds, {}); await computersFetch();
            window.__hid6 = true;
            Object.defineProperty(document, 'hidden', { configurable: true, get: () => window.__hid6 });
            window.__which = 'four'; await computersFetch(); await new Promise((r) => setTimeout(r, 30));
            const whileHidden = key();
            window.__hid6 = false; document.dispatchEvent(new Event('visibilitychange'));
            const afterShown = key();
            delete document.hidden;
            reset(); window.__which = 'one'; worldswRender(worlds, {}); await computersFetch();
            const sw = document.getElementById('worldsw'); sw.style.setProperty('display', 'none', 'important');
            window.__which = 'four'; await computersFetch(); await new Promise((r) => setTimeout(r, 30));
            const whileLaidOut = key();
            sw.style.removeProperty('display'); window.dispatchEvent(new Event('resize'));
            const afterResize = key();
            return { whileHidden, afterShown, whileLaidOut, afterResize };
          }, { worlds: WORLDS });
          ok(`${t} #6403: a tip shown in a hidden tab is seen only once the tab is shown`, r6.whileHidden === null && r6.afterShown === '1', JSON.stringify(r6));
          ok(`${t} #6403: a tip the layout hid is seen once a resize shows it`, r6.whileLaidOut === null && r6.afterResize === '1', JSON.stringify(r6));
          /* #6403 review 8: a board not signed in to Kosmos+ does not read on a look back (nothing to find); a forced read does. */
          const signedOut = await page.evaluate(async ({ worlds }) => {
            window.__which = 'none'; worldswRender(worlds, {}); await computersFetch();
            const flag = COMPUTERS_SIGNED_OUT;
            COMPUTERS_READ_AT = Date.now() - 61 * 1000;
            window.__which = 'four';
            window.dispatchEvent(new Event('focus'));
            await new Promise((r) => setTimeout(r, 150));
            const afterLook = !document.getElementById('worldsw').hidden;
            computersReadSoon(true);
            await new Promise((r) => setTimeout(r, 150));
            return { flag, afterLook, afterForced: !document.getElementById('worldsw').hidden };
          }, { worlds: WORLDS });
          ok(`${t} #6403: not signed in, a look back does not read; a forced read still does (CONTROL)`,
            signedOut.flag === true && signedOut.afterLook === false && signedOut.afterForced === true, JSON.stringify(signedOut));
          /* #6403 review 15: once the Kosmos+ panel sees this computer on and enrolled, the stale "not signed in" is gone;
             CONTROL: on but not enrolled keeps it. */
          const signedIn = await page.evaluate(() => {
            COMPUTERS_SIGNED_OUT = true; computersSignedInNow({ on: true, enrolled: false }); const kept = COMPUTERS_SIGNED_OUT;
            computersSignedInNow({ on: true, enrolled: true }); const cleared = !COMPUTERS_SIGNED_OUT;
            return { kept, cleared };
          });
          ok(`${t} #6403: signed in (on and enrolled) clears a stale "not signed in"; CONTROL: not enrolled keeps it`,
            signedIn.kept === true && signedIn.cleared === true, JSON.stringify(signedIn));
          /* #6403 review 14: a real mouse click on the tip, over a clickable control placed under it, puts the tip away and
             never reaches the control; CONTROL: with the tip gone, the same click does reach it (so the test can fail). */
          const under = await page.evaluate(async ({ worlds }) => {
            try { localStorage.removeItem('kosmos.switcherTipSeen'); } catch {} COMPUTERS_TIP_SHOWN = false;
            window.__which = 'one'; worldswRender(worlds, {}); await computersFetch();
            window.__which = 'four'; await computersFetch(); await new Promise((r) => setTimeout(r, 30));
            const tip = document.getElementById('worldsw-tip'), r = tip.getBoundingClientRect();
            const b = document.createElement('button'); b.id = 'under-tip'; b.textContent = 'under'; window.__underBtn = b;
            Object.assign(b.style, { position: 'fixed', left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px', zIndex: '1' });
            window.__underHits = 0; b.addEventListener('click', () => { window.__underHits += 1; });
            document.body.appendChild(b);
            return { up: !tip.hidden, x: r.left + r.width / 2, y: r.top + r.height / 2 };
          }, { worlds: WORLDS });
          await page.mouse.click(under.x, under.y);
          const afterTipClick = await page.evaluate(() => ({ hits: window.__underHits, tipUp: !document.getElementById('worldsw-tip').hidden }));
          await page.mouse.click(under.x, under.y);
          const afterGone = await page.evaluate(() => { const n = window.__underHits; const b = window.__underBtn; if (b) b.remove(); return n; });
          ok(`${t} #6403: a click on the tip puts it away and never reaches a control under it`, under.up && afterTipClick.hits === 0 && !afterTipClick.tipUp, JSON.stringify({ under, afterTipClick }));
          ok(`${t} #6403 CONTROL: with the tip gone, the same click reaches that control`, afterGone === 1, String(afterGone));
          /* Shown once, end to end: the page itself writes the seen flag (the tip shown and seen), and a click on the tip text
             puts it away; then after a reload with two computers from the start, no tip. */
          const wrote = await page.evaluate(async ({ worlds }) => {
            try { localStorage.removeItem('kosmos.switcherTipSeen'); } catch {} COMPUTERS_TIP_SHOWN = false;
            // Its own setup: the tip up with four computers, then back to one: the tip goes and no longer describes the switcher.
            window.__which = 'one'; worldswRender(worlds, {}); await computersFetch();
            window.__which = 'four'; await computersFetch();
            const upFirst = !document.getElementById('worldsw-tip').hidden;
            window.__which = 'one'; await computersFetch();
            const downBefore = upFirst && document.getElementById('worldsw-tip').hidden && !document.getElementById('worldsw-btn').getAttribute('aria-describedby');
            try { localStorage.removeItem('kosmos.switcherTipSeen'); } catch {} COMPUTERS_TIP_SHOWN = false;
            window.__which = 'four'; await computersFetch(); await new Promise((r) => setTimeout(r, 30));
            const key = (() => { try { return localStorage.getItem('kosmos.switcherTipSeen'); } catch { return 'n/a'; } })();
            document.getElementById('worldsw-tip-text').click();
            const a = document.activeElement;
            return { downBefore, key, tipAfterClick: !document.getElementById('worldsw-tip').hidden, focus: a && a.id };
          }, { worlds: WORLDS });
          ok(`${t} #6403: back to one computer, a tip still up goes and no longer describes the switcher`, wrote.downBefore === true, JSON.stringify(wrote));
          ok(`${t} #6403: the page writes the seen flag itself; a click on the tip's text puts it away, focus on the switcher`,
            wrote.key === '1' && !wrote.tipAfterClick && wrote.focus === 'worldsw-btn', JSON.stringify(wrote));
          await page.reload();
          const again = await page.evaluate(async ({ worlds }) => {
            const fr = document.getElementById('firstrun'); if (fr) fr.hidden = true;
            window.__which = 'four'; worldswRender(worlds, {}); await computersFetch();
            const t = document.getElementById('worldsw-tip');
            return { shown: !document.getElementById('worldsw').hidden, tip: !!t && !t.hidden };
          }, { worlds: WORLDS });
          ok(`${t} #6403: the tip shows once; after a reload the switcher shows without it`, again.shown && !again.tip, JSON.stringify(again));
          /* After a good read of four, a read that FAILS must not lock the menu or lose the name (review round 1). */
          const after = await page.evaluate(async () => {
            window.__which = 'down';   // what production sends when Kosmos+ does not answer (always a 200)
            const btn = document.getElementById('worldsw-btn');
            btn.click();
            await new Promise((r) => setTimeout(r, 120));
            const list = document.getElementById('worldsw-computers-list');
            const out = { name: document.getElementById('worldsw-name').textContent, fixed: document.getElementById('worldsw').classList.contains('worldsw-fixed'),
              opened: !document.getElementById('worldsw-menu').hidden, says: list.textContent };
            worldswClose();
            return out;
          });
          ok(`${t} Kosmos+ not answering after a good read keeps the name and the menu, and says it could not reach them`,
            after.name === 'studio-laptop' && !after.fixed && after.opened && /could not reach your computers/.test(after.says), JSON.stringify(after));
          /* A slow read: the open menu is never an empty box. */
          const slow = await page.evaluate(async () => {
            window.__which = 'slow';
            document.getElementById('worldsw-btn').click();
            await new Promise((r) => setTimeout(r, 150));
            const box = document.getElementById('worldsw-computers');
            const during = { shown: !box.hidden, says: document.getElementById('worldsw-computers-list').textContent };
            await new Promise((r) => setTimeout(r, 1000));
            const rows = document.querySelectorAll('#worldsw-computers-list a.worldsw-row, #worldsw-computers-list div.worldsw-row[aria-current]').length;
            worldswClose();
            return { during, rows };
          });
          ok(`${t} a slow read: the open menu says it is checking, then shows the computers`,
            slow.during.shown && /Checking your computers/.test(slow.during.says) && slow.rows >= 2, JSON.stringify(slow));
          /* The BOOT read, with nothing called by hand (review round 2): the page reads Your computers itself. */
          const boot = async (which, retryMs) => {
            const bp = await browser.newPage({ viewport: { width: 1200, height: 900 }, colorScheme: theme });
            await bp.addInitScript(({ w, ms }) => { window.__bootWhich = w; if (ms) window.__kosmosComputersRetryMs = ms; }, { w: which, ms: retryMs });
            await bp.addInitScript((answers) => {
              window.setInterval = () => 0;
              window.__answers = answers; window.__which = window.__bootWhich || 'one';
              const real = window.fetch;
              window.fetch = (url, opts) => {
                if (String(url).indexOf('/api/remote/computers') !== -1) {
                  window.__calls = (window.__calls || 0) + 1;
                  if (window.__which === 'fail') return Promise.reject(new TypeError('the relay did not answer'));
                  return Promise.resolve(new Response(JSON.stringify(window.__answers[window.__which]), { status: 200, headers: { 'content-type': 'application/json' } }));
                }
                return real(url, opts);
              };
            }, ANSWERS);
            await bp.goto(PAGE);
            return bp;
          };
          const look = (bp) => bp.evaluate(() => ({ name: document.getElementById('worldsw-name').textContent,
            shown: !document.getElementById('worldsw').hidden, fixed: document.getElementById('worldsw').classList.contains('worldsw-fixed') }));
          const b4 = await boot('four');
          await b4.waitForTimeout(400);
          const b4look = await look(b4);
          await b4.evaluate(() => { const fr = document.getElementById('firstrun'); if (fr) fr.hidden = true; document.getElementById('worldsw-btn').click(); });
          await b4.waitForTimeout(150);
          const b4open = await b4.evaluate(() => !document.getElementById('worldsw-menu').hidden);
          ok(`${t} at boot, four computers: the page names this one and the menu opens, with nothing called by hand`,
            b4look.shown && b4look.name === 'studio-laptop' && !b4look.fixed && b4open, JSON.stringify({ ...b4look, b4open }));
          await b4.close();
          const bf = await boot('down', 200);
          await bf.waitForTimeout(120);
          const bfBefore = await look(bf);
          await bf.evaluate(() => { window.__which = 'four'; });
          /* kosmos#12012: the page's retries back off (200, 600, 1400 ms after the first failed read), so a fixed 800 ms
             wait missed the recovery twice on a slow WebKit run (12-31). Wait for it, bounded well past the third retry. */
          await bf.waitForFunction(() => !document.getElementById('worldsw').hidden
            && document.getElementById('worldsw-name').textContent === 'studio-laptop', null, { timeout: 5000 }).catch(() => {});
          const bfAfter = await look(bf);
          ok(`${t} at boot, Kosmos+ not answering: nothing top-left, then the page reads again and recovers on its own`,
            !bfBefore.shown && bfAfter.shown && bfAfter.name === 'studio-laptop' && !bfAfter.fixed, JSON.stringify({ bfBefore, bfAfter }));
          await bf.close();
          /* The retries back off (review round 5): with a 200 ms first wait, Kosmos+ down for 1.1 s is read at boot, then
             at 200, 600 (and 1400) ms: about 3 reads. A flat 200 ms would make about 6. */
          const bb = await boot('down', 200);
          await bb.waitForTimeout(1100);
          const calls = await bb.evaluate(() => window.__calls || 0);
          ok(`${t} retries back off rather than keep the same pace`, calls >= 2 && calls <= 4, String(calls));
          await bb.close();
          /* A hidden tab does not read; it reads when it is looked at again (review round 5). */
          const bh = await boot('down', 200);
          await bh.evaluate(() => {
            window.__hid = true;
            Object.defineProperty(document, 'hidden', { configurable: true, get: () => window.__hid });
            Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (window.__hid ? 'hidden' : 'visible') });
          });
          await bh.waitForTimeout(500);
          await bh.evaluate(() => { window.__which = 'four'; });
          await bh.waitForTimeout(500);
          const hiddenLook = await look(bh);
          await bh.evaluate(() => { window.__hid = false; document.dispatchEvent(new Event('visibilitychange')); });
          await bh.waitForTimeout(300);
          const shownLook = await look(bh);
          ok(`${t} a hidden tab waits, and reads (and recovers) when it is looked at again`,
            !hiddenLook.shown && shownLook.shown && !shownLook.fixed && shownLook.name === 'studio-laptop', JSON.stringify({ hiddenLook, shownLook }));
          await bh.close();
          /* #8325: a browser that remembers two computers shows the control before the first answer lands, a browser that
             does not stays empty (the control), and the answer corrects it and clears what was remembered. */
          for (const seededLoad of [true, false]) {
            const s = await browser.newPage({ viewport: { width: 1200, height: 900 }, colorScheme: theme });
            await s.addInitScript(({ answers, seededLoad }) => {
              if (seededLoad) localStorage.setItem('kosmos.computersSeen', JSON.stringify({ openable: true, name: 'studio-laptop' }));
              window.setInterval = () => 0;
              const real = window.fetch;
              window.fetch = (url, opts) => (String(url).indexOf('/api/remote/computers') !== -1
                ? new Promise((r) => { (window.__heldComputers = window.__heldComputers || []).push(() => r(new Response(JSON.stringify(answers.one), { status: 200, headers: { 'content-type': 'application/json' } }))); })   // held until released, so "before the first answer" cannot race
                : real(url, opts));
            }, { answers: ANSWERS, seededLoad });
            await s.goto(PAGE);
            const shownNow = () => s.evaluate(() => { const el = document.getElementById('worldsw'); return !!el && !el.hidden && el.getClientRects().length > 0; });
            await s.evaluate(() => { const fr = document.getElementById('firstrun'); if (fr) fr.hidden = true; });   // nothing else called by hand: the boot paints it
            const before = await shownNow();
            ok(`${t} #8325: before the first answer the control is ${seededLoad ? 'shown from memory' : 'absent with nothing remembered'}`, before === seededLoad, String(before));
            await s.evaluate(() => { const read = computersFetch(); (window.__heldComputers || []).forEach((release) => release()); return read; });
            const after = await shownNow();
            const kept = await s.evaluate(() => localStorage.getItem('kosmos.computersSeen'));
            ok(`${t} #8325: the answer corrects it and clears what was remembered`, after === false && kept === null, after + ' ' + kept);
            await s.close();
          }
        } else {
          const c = await read('one');
          ok(`${t} CONTROL: with the switch on, the Kosmoses list, New Kosmos and "Kosmos 1" are back`,
            c.name === 'Kosmos 1' && c.opened && c.listInMenu && c.newInMenu && c.plural, JSON.stringify(c));
        }
        await page.close();
      }
    }
    await browser.close();
  }
  console.log(problems.length ? `FAIL ${problems.length}:\n  ${problems.join('\n  ')}` : 'all checks passed');
  console.log(`${pass}/${pass + problems.length} passed`);
  // 2 engines x 2 themes x 42 asserts = 168 (#8325 adds four; #6396: two one-computer asserts became one, two hide arms x2 layouts; #6403: twenty-one, six of them with CONTROLs).
  process.exit(problems.length || pass + problems.length < 168 ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
