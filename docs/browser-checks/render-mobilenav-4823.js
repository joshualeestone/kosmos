// Browser-check-surface: kplus-bar kplus-menu pnav pnav-item pnav-back pnav-logout pnav-computers pnav-dot pnav-themeopt lpill lpres boardbar new-agent setNavBadge
'use strict';

/**
 * Josh's mobile web redesign (kosmos#4823, 2026-09-30 20:54 and 20:56, mockups navigation-mock.png and
 * agents-listview-mock.png): on a phone viewing the board through Kosmos+, the bar is the whole header (apple.com's
 * 48px, the Kosmos+ mark left, two lines right; since kosmos#9608 on the board's own ground), the two lines
 * open a full-screen menu (Agents, Projects, Tasks
 * when its tab shows, Settings, with the tab bubbles), Settings goes one level deeper the apple.com way (a back chevron,
 * every Settings section, Switch Computers when there is another computer, Appearance, a small Log out), and the Agents
 * page has no count tiles and no grid, a square plus, and white rows with the ring, the dot and a state pill.
 *
 * Harness: the real board (render-plus-bar-3837's), reached through remote.test, at 430x932 (the size Josh's mock was
 * drawn at), in Chromium and WebKit (a phone on Kosmos+ is Safari). Chromium maps remote.test to loopback; WebKit has
 * no such switch, so its context answers remote.test from the same board through Playwright's router, with service
 * workers blocked so every request goes through it. CONTROLS: the same phone size on the Mac's own address (127.0.0.1)
 * keeps today's header and board, and the remote board at 1280 wide keeps today's list.
 *
 *   NODE_PATH=~/work/pw-runtime/node_modules HEADED=0 node docs/browser-checks/render-mobilenav-4823.js
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
require('./lib-sandbox-home.js'); // #3675: never read the host Mac's real accounts

const ROOTS = [];
const mkroot = (tag) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-mnav-' + tag)); ROOTS.push(d); return d; };
const SANDBOX = mkroot('');
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
process.env.AGENT_WORKFORCE_WORKERS = mkroot('workers-');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_CONFIG_ROOT = mkroot('config-');
process.env.AGENT_WORKFORCE_LAUNCH = mkroot('launch-');
process.env.AGENT_WORKFORCE_PROJECTS = mkroot('projects-');
process.env.AGENT_WORKFORCE_TMUX_BIN = '/bin/echo';
process.env.AGENT_WORKFORCE_ALLOWED_HOSTS = 'remote.test';   // read when server.js loads, so set before it

const playwright = require('playwright');
const fleet = require('../../test-support/fleet');
const srv = require('../../server.js');

const ENGINES = ['chromium', 'webkit'];
const fail = [];
let pass = 0;
function chk(ok, label, extra) {
  if (ok) { pass++; console.log('PASS  ' + label + (extra ? '  ' + extra : '')); }
  else { fail.push(label); console.log('FAIL  ' + label + (extra ? '  --  ' + extra : '')); }
}
const NAVY = 'rgb(23, 35, 61)';
// The Settings page's sections on this board, in order, by their words (never read back from the page: a list read
// with the code's own method would agree with the code even when both are wrong).
const SECTIONS = ['Your Profile', 'AI Models', 'Connections', 'Global Skills', 'AI Policies', 'Computer', 'Notifications', 'Automation', 'Token Usage', 'Text Size', 'Updates', 'Kosmos+', 'Advanced'];

/* kosmos#10226 (kosmos#6725's predicate, the same line, pinned by render-leaving-rejection-6725): WebKit reports each
   request a navigation cancels as "Fetch API cannot load <url> due to access control checks." and Playwright passes it
   on as a page error, though no page code raised it. LO1's Log out reloads the page, and four nightly runs (12-06 to
   12-10) failed "no page errors" on exactly that: /api/status, /api/tips and /api/setup-guide on remote.test, WebKit
   only, right after LO1. Ignored only for THIS board's own address, and only while LEAVING holds the page: from LO1's
   click until the new document is up, plus 250ms; around open()'s own reload, until its new document commits, plus
   250ms; and from the start of the page's teardown (kosmos#10870, below). A cross-origin failure, or one at any other
   moment, still counts. */
const cutOffByReload = (msg, base) => /due to access control checks\.?$/.test(msg)
  && new RegExp('^(?:Fetch API cannot load )?(?:https?:)?/{0,2}' + base.replace(/^https?:\/\//, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '/').test(msg);
const LEAVING = new WeakSet();
/* kosmos#10870: closing a page probably cancels its polls the same way. The 12-12 nightly's three arrived 2548ms after a
   light remote.test page opened (OPENED_AT, stamped before open() loads it), with no Log out on it; on this Mac the
   reduced-motion arm (R1) starts its teardown about 1.8s after that same stamp. So LEAVING also opens when unroute
   starts, and those are counted apart (CLOSING, read only for that count) with the kinds of page they came from, so
   a night with any says whether R1's teardown was one. The stamp is when Playwright delivers the error, so one raised
   just before a teardown and delivered after it counts as that teardown's. */
const CLOSING = new WeakSet();
/* kosmos#10870: the nightly runner reports these cut-offs OUTSIDE LO1's window (ignored=0 on three red nights) and
   this Mac never reports them at all, so the failure text says when each one came, for the next red night to read. */
const LO1_AT = new WeakMap();   // page -> { click: ms, newDoc: ms or 0, noDoc: true when none came within 8s }
const OPENED_AT = new WeakMap();   // page -> ms it was opened
const PAGE_TAG = new WeakMap();   // page -> its host and open() options, for the teardown note below
// kosmos#10870: page -> ms open() handed it to its arm; before that, open() is still loading and reloading it.
const READY_AT = new WeakMap();
const RELOADED_AT = new WeakMap();   // kosmos#10870: page -> ms open()'s own reload committed (its new document began)
const RELOAD_STARTED_AT = new WeakMap();   // kosmos#10870: page -> ms open()'s own reload was started
const RELOADING = new WeakSet();   // kosmos#10870: pages inside open()'s own reload window, counted apart
const TWO = { ok: true, domain: 'kosmosplus.example', computers: [
  { name: 'studio-laptop', address: 'studio-laptop.kosmosplus.example', this: true, online: true },
  { name: 'desk-mini', address: 'desk-mini.kosmosplus.example', this: false, online: true },
] };

// Everything the arms read, in one pass, so an arm cannot read a different moment from its neighbour.
const look = (page) => page.evaluate(() => {
  const vis = (el) => !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
  const rect = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); return { l: Math.round(r.left), t: Math.round(r.top), r: Math.round(r.right), b: Math.round(r.bottom), w: Math.round(r.width), h: Math.round(r.height) }; };
  const q = (s) => document.querySelector(s);
  const nav = q('#pnav');
  const level = nav ? [...nav.querySelectorAll('.pnav-level')].filter((l) => !l.hidden).map((l) => l.dataset.level) : [];
  const items = (lv) => nav ? [...nav.querySelectorAll('.pnav-level[data-level="' + lv + '"] .pnav-item')].filter(vis).map((b) => b.querySelector('.pnav-text').textContent) : [];
  const firstItem = nav && nav.querySelector('.pnav-level[data-level="main"] .pnav-item .pnav-text');
  const rowOf = (sel) => { const r = q(sel); return r && { bg: getComputedStyle(r).backgroundColor, img: getComputedStyle(r).backgroundImage,
    ring: vis(r.querySelector('.lring')) ? rect(r.querySelector('.lring')) : null, dot: vis(r.querySelector('.lpres')),
    pill: vis(r.querySelector('.lpill')) ? getComputedStyle(r.querySelector('.lpill'), '::after').content.replace(/^"|"$/g, '') : null, mem: vis(r.querySelector('.lmem')), task: vis(r.querySelector('.ltask')) }; };
  return {
    /* The page's own width: CI's browser reserves a scrollbar gutter (415 of 430), a phone does not. Read from the body's
       right edge: on CI documentElement.clientWidth still read 430 while the gutter took 15px (run 36861960715). */
    pageW: Math.round(document.body.getBoundingClientRect().right),
    cw: document.documentElement.clientWidth, iw: window.innerWidth,
    bar: rect(q('#kplus-bar')), barBg: q('#kplus-bar') ? getComputedStyle(q('#kplus-bar')).backgroundColor : null,
    // kosmos#9608: the board's own ground, read off a probe painted with --k-bg, which the bar and the menu now take.
    ground: (() => { const p = document.createElement('div'); p.style.background = 'var(--k-bg)'; document.body.appendChild(p); const c = getComputedStyle(p).backgroundColor; p.remove(); return c; })(),
    mark: rect(q('#kplus-bar canvas')), menuBtn: vis(q('#kplus-menu')) ? rect(q('#kplus-menu')) : null,
    /* Any Log out drawn in the header, whatever its id (kosmos#6718 review 1: #plus-logout sits in Settings, never shown
       on the board, so testing it could not fail). The phone menu's Log out is in #pnav, on body, not the header. */
    logoutBtn: [...document.querySelectorAll('.apphead button, .apphead a')].some((b) => vis(b) && /log\s*out/i.test(b.textContent)), klink: vis(q('#klink')), userpop: vis(q('#userpop')), burger: vis(q('#burger')),
    apphead: rect(q('.apphead')), stats: vis(q('#boardbar .stats')), gridBtn: vis(q('#boardbar .vt[data-layout="grid"]')),
    newAgent: rect(q('#new-agent')), newAgentName: q('#new-agent') ? q('#new-agent').textContent.replace(/\s+/g, ' ').trim() : '',
    sortH: rect(q('#agent-sort')) && rect(q('#agent-sort')).h, vtH: rect(q('#boardbar .vt[data-layout="list"]')) && rect(q('#boardbar .vt[data-layout="list"]')).h,
    layout: typeof BOARD_LAYOUT !== 'undefined' ? BOARD_LAYOUT : null, saved: (() => { try { return localStorage.getItem('kosmos.layout.agents'); } catch { return 'X'; } })(),
    listShown: vis(q('#alist')),
    idle: rowOf('#alist .lrow:not(.working):not(.notrunning)'), working: rowOf('#alist .lrow.working'),
    nav: nav && { shown: !nav.hidden, rect: rect(nav), bg: getComputedStyle(nav).backgroundColor, level, items: items(level[0] || 'main'),
      font: firstItem ? getComputedStyle(firstItem).fontSize : null, textLeft: firstItem ? Math.round(firstItem.getBoundingClientRect().left) : null,
      x: vis(q('#pnav-x')), back: vis(q('#pnav-back')) && getComputedStyle(q('#pnav-back')).opacity === '1',
      logout: vis(q('#pnav-logout')), msg: q('#pnav-msg').textContent, computers: vis(q('#pnav-computers')),
      themes: [...nav.querySelectorAll('.pnav-themeopt')].filter(vis).map((b) => b.dataset.themeSet + ':' + b.getAttribute('aria-checked')),
      dots: [...nav.querySelectorAll('.pnav-level[data-level="settings"] .pnav-item')].filter((b) => b.querySelector('.pnav-dot')).map((b) => b.querySelector('.pnav-text').textContent),
      needsWords: [...nav.querySelectorAll('.pnav-text')].some((t) => /needs you/.test(t.textContent)),
      comps: [...nav.querySelectorAll('.pnav-level[data-level="computers"] .pnav-item')].filter(vis).map((b) => b.tagName + ':' + b.querySelector('.pnav-text').textContent),
      badge: vis(q('#nav-badge-agents-m')) ? q('#nav-badge-agents-m').textContent : null, focusIn: nav.contains(document.activeElement) },
    tabBadge: q('#nav-badge-agents') && !q('#nav-badge-agents').hidden ? q('#nav-badge-agents').textContent : null,
    up: document.documentElement.classList.contains('pnav-up'), expanded: q('#kplus-menu') && q('#kplus-menu').getAttribute('aria-expanded'),
    tab: q('#tabs .tab.on') ? q('#tabs .tab.on').dataset.tab : null, settingsShown: vis(q('#panel-settings')), secOn: q('#s-nav button.on') ? q('#s-nav button.on').dataset.go : null,
    focus: document.activeElement && document.activeElement.id,
  };
});
// The menu at rest: open, no level move pending, nothing animating inside it.
const settled = (page) => page.waitForFunction(() => {
  const n = document.getElementById('pnav');
  if (!n) return true;
  if (n.hidden) return true;
  return !n.classList.contains('opening') && typeof PNAV_PENDING !== 'undefined' && PNAV_PENDING === null
    && n.getAnimations({ subtree: true }).filter((a) => a.playState === 'running').length === 0
    && document.getAnimations().filter((a) => a.playState === 'running' && a.effect && a.effect.target && n.contains(a.effect.target)).length === 0;
}, null, { timeout: 5000 }).then(() => true, () => { unsettled++; return false; });
let unsettled = 0;   // a wait that timed out is reported, never swallowed (review round 2)
// kosmos#5921: a proxied request aborted while its page was still open, and a teardown call that failed, are counted
// and checked at the end, so neither can pass silently; neither replaces an arm's own error.
let abortedLive = 0;
const abortedWhy = [];   // which request, and why, so a red count can be diagnosed
const teardownFails = [];

(async () => {
  fleet.install([
    fleet.agent('marcus', { state: 'idle', displayName: 'Marcus Webb', role: 'Director of Research & Market Intelligence' }),
    fleet.agent('elon', { state: 'working', displayName: 'Elon', role: 'Project Manager' }),
  ]);
  const server = await srv.start(0);
  const port = server.address().port;
  const errs = [];
  let ignored = 0;   // kosmos#10226: printed with "no page errors", so a log shows whether the filter fired
  let atTeardown = 0;   // kosmos#10870: of those, how many came once the page's teardown had started
  // kosmos#10870: of those, each kind of page (engine, theme, host, options, LO1) -> how many, and the first one's age
  // after its page opened; and the most any one page had, which a check below keeps to a handful.
  const teardownKinds = new Map();
  const teardownPerPage = new WeakMap();
  let teardownMost = 0, teardownMostTag = '';
  // kosmos#10870: the same for open()'s own reload window: how many, and the most any one page had.
  let atReload = 0, reloadMost = 0, reloadMostTag = '';
  const reloadPerPage = new WeakMap();
  for (const engine of ENGINES) {
    const browser = await playwright[engine].launch(engine === 'chromium'
      ? { headless: process.env.HEADED === '0', args: ['--host-resolver-rules=MAP remote.test 127.0.0.1'] }
      : { headless: process.env.HEADED === '0' });
    // kosmos#5921: stop routing before a context closes. A route handler still between r.fetch and r.fulfill when its
    // context closes otherwise throws ("Fetch response has been disposed", "Request context disposed") where nothing
    // catches it, and the whole check dies after its assertions passed. render-login-expiry-3532 and
    // render-teamcreate-4557 unroute the page this way; this check also routes on the context (WebKit's remote.test),
    // so it unroutes both. ignoreErrors makes Playwright ignore errors from handlers already running when it is called.
    const live = new Map();   // every context that got a page, so a failing arm still unroutes before browser.close
    // The page closes before the context's route goes: on WebKit that route is what answers remote.test, and a page
    // still polling without it would reach real DNS and report a page error.
    const unroute = async (ctx, page) => {
      LEAVING.add(page); CLOSING.add(page);   // kosmos#10870
      await page.unrouteAll({ behavior: 'ignoreErrors' }).catch(() => {});
      await page.close().catch((e) => teardownFails.push('page.close: ' + (e && e.message)));
      await ctx.unrouteAll({ behavior: 'ignoreErrors' }).catch(() => {});
    };
    const shut = async (ctx, page) => {
      live.delete(ctx);   // first: from here on an abort on its proxy is teardown, not a failure while open
      await unroute(ctx, page);
      await ctx.close().catch((e) => teardownFails.push('ctx.close: ' + (e && e.message)));
    };
    const open = async (host, theme, opts) => {
      const ctx = await browser.newContext(Object.assign({ viewport: { width: 430, height: 932 }, colorScheme: theme, hasTouch: true, serviceWorkers: 'block' }, opts || {}));
      await ctx.addInitScript(() => { try { localStorage.setItem('kosmos.switcherTipSeen', '1'); } catch {} });   // #6403: the switcher's one-time tip is not this check's subject
      if (engine === 'webkit' && host === 'remote.test') {
        // remote.test answered by the same board on loopback; the Host header stays remote.test, which the board accepts.
        // Self-contained (kosmos#5921): this route outlives the page at teardown, so a fetch or fulfil it cannot finish
        // (the page closed under it) aborts that one request instead of throwing where nothing catches it. An abort
        // while the page is still open is counted, and the end of the run fails on any.
        await ctx.route(/^http:\/\/remote\.test(:\d+)?\//, async (r) => {
          try {
            const u = new URL(r.request().url());
            const res = await r.fetch({ url: 'http://127.0.0.1:' + port + u.pathname + u.search, headers: Object.assign({}, r.request().headers(), { host: 'remote.test:' + port }) });
            return await r.fulfill({ response: res });
          } catch (e) {
            const pg = live.get(ctx);
            if (pg && !pg.isClosed()) { abortedLive++; abortedWhy.push(r.request().url() + ': ' + (e && e.message)); }
            return r.abort().catch(() => {});
          }
        });
      }
      const page = await ctx.newPage();
      live.set(ctx, page);
      OPENED_AT.set(page, Date.now());
      PAGE_TAG.set(page, host + (opts ? ' ' + Object.keys(opts).join('+') : ''));   // kosmos#10870: names R1 (reducedMotion)
      page.on('pageerror', (e) => {
        if (LEAVING.has(page) && cutOffByReload(e.message, 'http://' + host + ':' + port)) {
          ignored += 1;
          if (RELOADING.has(page)) {
            atReload += 1;
            const mine = (reloadPerPage.get(page) || 0) + 1;
            reloadPerPage.set(page, mine);
            if (mine > reloadMost) { reloadMost = mine; reloadMostTag = engine + ' ' + theme + ' ' + PAGE_TAG.get(page); }
          }
          if (CLOSING.has(page)) {
            atTeardown += 1;
            const tag = engine + ' ' + theme + ' ' + PAGE_TAG.get(page) + (LO1_AT.has(page) ? ' LO1' : '');
            const k = teardownKinds.get(tag) || { n: 0, first: Date.now() - OPENED_AT.get(page) };
            k.n += 1; teardownKinds.set(tag, k);
            const mine = (teardownPerPage.get(page) || 0) + 1;
            teardownPerPage.set(page, mine);
            if (mine > teardownMost) { teardownMost = mine; teardownMostTag = tag; }
          }
          return;
        }
        let when = '';   // put before the message: the run's summary keeps only the first 200 characters of a FAIL line
        if (cutOffByReload(e.message, 'http://' + host + ':' + port)) {
          const now = Date.now(), t = LO1_AT.get(page);
          const ready = READY_AT.get(page);
          when = '[' + (now - OPENED_AT.get(page)) + 'ms after this page opened, '
            + (ready ? 'arm +' + (now - ready) + 'ms, '
              : RELOADED_AT.has(page) ? 'in open(), ' + (now - RELOADED_AT.get(page)) + 'ms after its reload committed, '
                : RELOAD_STARTED_AT.has(page)
                  ? 'in open(), ' + (now - RELOAD_STARTED_AT.get(page)) + 'ms after a reload that never committed, '
                  : 'in open(), before its reload, ')
            + (!t ? 'no Log out click on this page'
              : (now - t.click) + 'ms after the LO1 click, '
                + (t.newDoc ? (now - t.newDoc) + 'ms after the new document' : t.noDoc ? 'the wait for the new document ended without one' : 'before the new document'))
            + '] ';
        }
        errs.push(engine + ' ' + theme + ': ' + when + e.message);
      });
      // A known context reading and an unread message, so the ring and the bubbles have something to show.
      /* #6022: a poll can be in flight when the check closes the browser; inside the try, its late rejection is caught
         (and a real failure mid-check aborts the request, so it fails fast), instead of crashing the check after it passed. */
      await page.route('**/api/status*', async (r) => {
        try {
          const res = await r.fetch({ url: r.request().url().replace(/^http:\/\/remote\.test/, 'http://127.0.0.1') }); let j;
          try { j = await res.json(); } catch { return await r.fulfill({ response: res }); }
          (j.agents || []).forEach((a, i) => { a.context = Object.assign({}, a.context || {}, { percent: 40 + i * 20 }); a.dmUnread = i === 0 ? 3 : 0; });
          return await r.fulfill({ response: res, json: j });
        } catch { await r.abort().catch(() => {}); }
      });
      await page.route('**/api/remote/computers*', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(TWO) }));
      await page.route('**/_kosmos/logout', (r) => r.fulfill({ status: 404, body: '' }));
      await page.goto('http://' + host + ':' + port + '/', { waitUntil: 'networkidle' });
      if (await page.$('#firstrun:not([hidden])')) { await page.keyboard.press('Escape'); await page.waitForTimeout(200); }
      await page.evaluate(() => { try { localStorage.setItem('kosmos.layout.agents', 'grid'); } catch { /* reported by the saved arm */ } });
      /* kosmos#10870: three nights (12-12 to 12-14) failed on /api/status, /api/tips and /api/setup-guide cut off "in
         open()", 2.2 to 3.2s after the page opened. This reload cancels whatever the old document has in flight, as LO1's
         does, so that is allowed, as for LO1: from just before it until the new document commits, plus 250ms, counted
         apart and held to a handful per page below. The new document's startup is covered for its first 250ms only:
         the network-idle wait comes after the window. A reload that never commits holds the window open until it times
         out, and its throw then fails the arm. Measured on this Mac, the reload comes about 1.1s after open on WebKit
         with no request in flight, so this reload may not be the cause. The failure text says when Playwright
         delivered a cut-off relative to the reload, which is not always when it was raised. */
      LEAVING.add(page); RELOADING.add(page); RELOAD_STARTED_AT.set(page, Date.now());
      try {
        await page.reload({ waitUntil: 'commit' });
        RELOADED_AT.set(page, Date.now());
        await page.waitForTimeout(250);
      } finally { LEAVING.delete(page); RELOADING.delete(page); }
      await page.waitForLoadState('networkidle');
      if (await page.$('#firstrun:not([hidden])')) { await page.keyboard.press('Escape'); await page.waitForTimeout(200); }
      await page.waitForFunction(() => document.querySelectorAll('#alist .lrow, #grid .acard').length >= 2 && (document.getElementById('nav-badge-agents') || {}).hidden === false, null, { timeout: 15000 }).catch(() => {});
      READY_AT.set(page, Date.now());
      return { ctx, page };
    };
    const E = '[' + engine + '] ';
    try {
      // L CONTROL: a phone-size window on the Mac's own address keeps today's header and board.
      {
        const { ctx, page } = await open('127.0.0.1', 'light');
        const l = await look(page);
        chk(!l.bar && !l.nav && l.klink && l.burger && l.stats && l.gridBtn && l.layout === 'grid',
          E + 'L CONTROL: on the Mac itself at phone width there is no Kosmos+ bar or phone menu; the K mark, the menu button, the count tiles and the grid stay',
          JSON.stringify({ bar: !!l.bar, nav: !!l.nav, klink: l.klink, burger: l.burger, stats: l.stats, grid: l.gridBtn, layout: l.layout }));
        await shut(ctx, page);
      }
      for (const theme of ['light', 'dark']) {
        const T = E + theme + ' ';
        const { ctx, page } = await open('remote.test', theme);
        let l = await look(page);
        chk(l.bar && l.bar.t === 0 && l.bar.h === 48 && l.bar.l === 0 && l.bar.r === l.pageW && l.barBg === l.ground && l.barBg !== NAVY,
          T + 'H1 the bar is apple.com\'s 48px, edge to edge at the top, on the board\'s own ground, not navy (kosmos#9608)', JSON.stringify({ bar: l.bar, bg: l.barBg, ground: l.ground, pageW: l.pageW, cw: l.cw, iw: l.iw }));
        chk(l.mark && l.mark.h === 14 && l.mark.l === 16 && Math.abs((l.mark.t + l.mark.h / 2) - 24) <= 1,
          T + 'H2 the Kosmos+ mark is 14px tall, 16px in, centred on the bar (Josh\'s mock)', JSON.stringify(l.mark));
        chk(l.menuBtn && l.menuBtn.r === l.pageW && l.menuBtn.h === 48 && l.menuBtn.t === 0,
          T + 'H3 the two lines sit at the right of the bar in a 48px box', JSON.stringify({ btn: l.menuBtn, pageW: l.pageW, cw: l.cw }));
        chk(!l.logoutBtn && !l.klink && !l.userpop && !l.burger,
          T + 'H4 no Log out button, K mark, name or old menu button in the header', JSON.stringify({ out: l.logoutBtn, klink: l.klink, userpop: l.userpop, burger: l.burger }));
        chk(l.apphead && l.apphead.b === 48, T + 'H5 on a quiet board the bar is the whole header', JSON.stringify(l.apphead));
        chk(!l.stats && !l.gridBtn, T + 'A1 no count tiles and no grid button', JSON.stringify({ stats: l.stats, grid: l.gridBtn }));
        chk(l.layout === 'list' && l.saved === 'grid' && l.listShown, T + 'A2 a saved grid shows as the list here, and the saved choice is kept', JSON.stringify({ layout: l.layout, saved: l.saved, list: l.listShown }));
        chk(l.newAgent && l.newAgent.w === 44 && l.newAgent.h === 44 && l.newAgentName.includes('New agent') && l.sortH === 44 && l.vtH === 44,
          T + 'A3 New agent is a 44px square plus (still named New agent), the sort and the view buttons 44px tall', JSON.stringify({ na: l.newAgent, name: l.newAgentName, sort: l.sortH, vt: l.vtH }));
        chk(l.idle && l.idle.ring && l.idle.ring.w === 74 && l.idle.dot && l.idle.pill === 'Idle' && !l.idle.mem && !l.idle.task,
          T + 'A4 a row has the 74px ring, the dot and a state pill, and no memory bar or task line', JSON.stringify(l.idle));
        // The state washes are background IMAGES; the ground is only white when there is none (round 1: the colour alone passes on main).
        chk(l.working && l.working.img === 'none' && l.idle.img === 'none' && (theme === 'dark' || (l.working.bg === 'rgb(255, 255, 255)' && l.idle.bg === 'rgb(255, 255, 255)')),
          T + 'A5 rows have no state wash: a working row is white too', JSON.stringify({ working: l.working && [l.working.bg, l.working.img], idle: [l.idle.bg, l.idle.img] }));

        // A second sample half a pulse later: the working pulse animates the ground colour (review round 3).
        await page.waitForTimeout(1800);
        const l2 = await look(page);
        chk(l2.working && l2.working.img === 'none' && (theme === 'dark' || l2.working.bg === 'rgb(255, 255, 255)'),
          T + 'A6 the working row stays white through its pulse', JSON.stringify(l2.working && [l2.working.bg, l2.working.img]));

        // The menu.
        await page.click('#kplus-menu');
        await settled(page);
        l = await look(page);
        chk(l.nav && l.nav.shown && l.nav.rect.t === 0 && l.nav.rect.l === 0 && l.nav.rect.w === 430 && l.nav.rect.h === 932 && l.nav.bg === l.ground && l.nav.bg !== NAVY && l.up && l.expanded === 'true',
          T + 'M1 the menu takes the whole screen on the board\'s own ground, not navy (kosmos#9608), and the page stops scrolling', JSON.stringify({ nav: l.nav && l.nav.rect, bg: l.nav && l.nav.bg, up: l.up, exp: l.expanded }));
        chk(l.nav && JSON.stringify(l.nav.items) === JSON.stringify(['Agents', 'Projects', 'Settings']) && l.nav.font === '28px' && l.nav.textLeft === 63,
          T + 'M2 Agents, Projects, Settings (Tasks waits for its tab) in 28px type, 63px in (the mock)', JSON.stringify(l.nav && { items: l.nav.items, font: l.nav.font, left: l.nav.textLeft }));
        const capTop = await page.evaluate(() => { const t = document.querySelector('#pnav .pnav-level[data-level="main"] .pnav-item .pnav-text'); return Math.round(t.getBoundingClientRect().top); });
        chk(Math.abs(capTop - 54) <= 4, T + 'M2b the first word sits where Josh\'s mock has it (its line box at about 54px, capitals at about 61)', String(capTop));
        chk(l.nav && l.nav.badge === '3' && l.tabBadge === '3', T + 'M3 the Agents bubble says what the Agents tab bubble says', JSON.stringify({ menu: l.nav && l.nav.badge, tab: l.tabBadge }));
        chk(l.nav && l.nav.x && !l.nav.back && l.nav.focusIn, T + 'M4 an X, no back chevron on the first level, and focus inside the menu', JSON.stringify(l.nav && { x: l.nav.x, back: l.nav.back, focus: l.nav.focusIn }));
        for (let i = 0; i < 9; i++) await page.keyboard.press('Tab');
        l = await look(page);
        chk(l.nav && l.nav.focusIn, T + 'M5 Tab stays inside the menu', JSON.stringify({ focus: l.focus }));
        for (let i = 0; i < 9; i++) await page.keyboard.press('Shift+Tab');
        l = await look(page);
        chk(l.nav && l.nav.focusIn, T + 'M6 Shift+Tab stays inside the menu', JSON.stringify({ focus: l.focus }));
        // The board's other layers treat the open menu as covering (What's New, the community notice, tips), the
        // menu's keys stand down while a screen above makes it inert, and the status stamp reads as the page's does.
        // (The one-time community notice this also held is gone from main, #4820.)
        const cov = await page.evaluate(() => ({ tip: tipModalOpen(), wn: wnCovered() }));
        chk(cov.tip && cov.wn, T + 'K1 with the menu open, tips and What\'s New wait', JSON.stringify(cov));
        const stamp = await page.evaluate(() => ({ menu: document.getElementById('pnav-stamp').textContent,
          page: [...document.getElementById('checked').childNodes].map((n) => n.textContent.replace(/\s+/g, ' ').trim()).filter(Boolean).join(' ') }));
        chk(stamp.menu !== '' && stamp.menu === stamp.page && !/[a-z][A-Z]/.test(stamp.menu), T + 'K2 the menu carries the Agent status stamp, its parts spaced', JSON.stringify(stamp));
        await page.evaluate(() => { document.getElementById('pnav').inert = true; });
        await page.keyboard.press('Escape');
        const inertOpen = await page.evaluate(() => !document.getElementById('pnav').hidden);
        await page.evaluate(() => { document.getElementById('pnav').inert = false; });
        chk(inertOpen, T + 'K3 while a screen above makes the menu inert, its Escape does nothing', String(inertOpen));

        // Settings, one level deeper, opened from the Agents tab (the Settings panel itself is hidden then).
        await page.click('[data-pnav-go="settings"]');
        await page.waitForFunction(() => !document.getElementById('pnav-computers').hidden, null, { timeout: 5000 }).catch(() => {});
        await settled(page);
        l = await look(page);
        chk(l.nav && JSON.stringify(l.nav.level) === '["settings"]' && JSON.stringify(l.nav.items) === JSON.stringify(SECTIONS) && !l.nav.needsWords,
          T + 'S1 Settings lists every Settings section by its own words, from the Agents tab, with no "(needs you)" when nothing does', JSON.stringify(l.nav && { level: l.nav.level, items: l.nav.items }));
        chk(l.nav && l.nav.back && l.nav.logout && l.nav.computers && l.nav.focusIn && l.nav.themes.length === 2,
          T + 'S2 a back chevron, Switch Computers (another computer is online), Appearance, Log out, and focus inside',
          JSON.stringify(l.nav && { back: l.nav.back, out: l.nav.logout, comps: l.nav.computers, themes: l.nav.themes, focus: l.nav.focusIn }));
        chk(l.nav && l.nav.themes.includes(theme + ':true'), T + 'S3 Appearance shows the theme in use', JSON.stringify(l.nav && l.nav.themes));
        await page.click('#pnav-logout');
        await page.waitForFunction(() => document.getElementById('pnav-msg').textContent !== '', null, { timeout: 12000 }).catch(() => {});
        l = await look(page);
        chk(l.nav && l.nav.msg === 'Log out is not available on this Kosmos yet.', T + 'S4 Log out runs the Kosmos+ log out and says what happened', JSON.stringify(l.nav && l.nav.msg));

        // Switch Computers, a third level. Its read is slowed here, so the arm can see the level BEFORE the answer: an
        // earlier read's "Online" link must not be offered while a fresh one is on its way (review round 5).
        await page.unroute('**/api/remote/computers*');
        /* #6027: this handler waits before it answers, so the answer can land after the browser closed; inside the try,
           its late rejection is caught instead of crashing the check after it passed. */
        await page.route('**/api/remote/computers*', async (r) => {
          try {
            await new Promise((res) => setTimeout(res, 1500));
            return await r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(TWO) });
          } catch { await r.abort().catch(() => {}); }
        });
        const stale = await page.evaluate(() => document.querySelectorAll('#worldsw-computers-list a').length);
        chk(stale > 0, T + 'C0 precondition: an earlier read left an Online link that the fresh read must clear', String(stale));
        await page.click('#pnav-computers');
        await page.waitForTimeout(400);
        const early = await page.evaluate(() => [...document.querySelectorAll('#pnav .pnav-level[data-level="computers"] a.pnav-item')].length);
        chk(early === 0, T + 'C0 before the fresh answer lands the level offers no link', String(early));
        await page.waitForFunction(() => document.querySelectorAll('#pnav .pnav-level[data-level="computers"] a.pnav-item').length > 0, null, { timeout: 6000 }).catch(() => {});
        await settled(page);
        l = await look(page);
        chk(l.nav && JSON.stringify(l.nav.level) === '["computers"]' && JSON.stringify(l.nav.comps) === JSON.stringify(['DIV:studio-laptop', 'A:desk-mini']) && l.nav.focusIn,
          T + 'C1 Switch Computers lists the account\'s computers (this one plain, the other a link) and focus stays in the menu', JSON.stringify(l.nav && { level: l.nav.level, comps: l.nav.comps, focus: l.focus }));
        await page.keyboard.press('Escape');
        await settled(page);
        l = await look(page);
        chk(l.nav && l.nav.shown && JSON.stringify(l.nav.level) === '["settings"]', T + 'C2 Escape one level deep goes back a level, not out', JSON.stringify(l.nav && l.nav.level));
        // Escape left focus on Switch Computers (it came back to the item that went forward).
        const backTo = await page.evaluate(() => document.activeElement && document.activeElement.id);
        chk(backTo === 'pnav-computers', T + 'C3 coming back, focus is on the item that went forward', JSON.stringify(backTo));
        // Appearance: choosing the other theme applies it, and the pair shows it.
        const other = theme === 'light' ? 'dark' : 'light';
        await page.click('.pnav-themeopt[data-theme-set="' + other + '"]');
        const th = await page.evaluate(() => ({ attr: document.documentElement.getAttribute('data-theme'),
          opts: [...document.querySelectorAll('#pnav .pnav-themeopt')].map((b) => b.dataset.themeSet + ':' + b.getAttribute('aria-checked') + ':' + b.tabIndex) }));
        chk(th.attr === other && th.opts.includes(other + ':true:0') && th.opts.includes(theme + ':false:-1'), T + 'P1 Appearance applies the theme chosen and moves the tab stop to it', JSON.stringify(th));
        await page.click('.pnav-themeopt[data-theme-set="' + theme + '"]');
        await page.click('#pnav-back');
        await settled(page);
        l = await look(page);
        chk(l.nav && JSON.stringify(l.nav.level) === '["main"]' && !l.nav.back, T + 'B1 back returns to the first level and the chevron goes', JSON.stringify(l.nav && { level: l.nav.level, back: l.nav.back }));

        // A needs-you section shows its dot; a second tap inside the 160ms move leaves exactly one level.
        // Closed in the middle of a move, then opened again: it opens on the first level, one level, nothing hanging.
        await page.evaluate(() => { document.querySelector('[data-pnav-go="settings"]').click(); document.getElementById('pnav-x').click(); });
        await page.click('#kplus-menu');
        await settled(page);
        l = await look(page);
        chk(l.nav && l.nav.shown && JSON.stringify(l.nav.level) === '["main"]' && !l.nav.back, T + 'B3 closed mid-move and reopened, the menu is on its first level', JSON.stringify(l.nav && { level: l.nav.level, back: l.nav.back }));
        await page.evaluate(() => document.querySelector('#s-nav button[data-go="plus"]').setAttribute('data-dot', '1'));
        await page.evaluate(() => { document.querySelector('[data-pnav-go="settings"]').click(); document.getElementById('pnav-back').click(); });
        await settled(page);
        l = await look(page);
        chk(l.nav && JSON.stringify(l.nav.level) === '["main"]', T + 'B2 forward and back inside one move leave exactly one level on screen', JSON.stringify(l.nav && l.nav.level));
        await page.click('[data-pnav-go="settings"]');
        await settled(page);
        l = await look(page);
        chk(l.nav && JSON.stringify(l.nav.dots) === '["Kosmos+"]', T + 'D1 a Settings section that needs you carries its dot in the menu', JSON.stringify(l.nav && l.nav.dots));
        await page.evaluate(() => document.querySelector('#s-nav button[data-go="plus"]').removeAttribute('data-dot'));
        await page.click('[data-pnav-sec="accounts"]');
        await page.waitForFunction(() => document.getElementById('pnav').hidden, null, { timeout: 3000 }).catch(() => {});
        l = await look(page);
        // Settings has no tab of its own in the tab bar, so the arm reads the Settings panel (round on render: it read the tab).
        chk(l.nav && !l.nav.shown && l.settingsShown && l.secOn === 'accounts' && !l.up && l.focus === 'kplus-menu',
          T + 'S5 a section opens that Settings section, closes the menu, and focus goes to the two lines', JSON.stringify({ shown: l.nav && l.nav.shown, settings: l.settingsShown, sec: l.secOn, up: l.up, focus: l.focus }));

        // Agents from the menu, and Escape on the first level.
        await page.click('#kplus-menu');
        await settled(page);
        await page.click('[data-pnav-tab="agents"]');
        l = await look(page);
        chk(l.nav && !l.nav.shown && l.tab === 'agents', T + 'T1 Agents in the menu opens the Agents tab', JSON.stringify({ shown: l.nav && l.nav.shown, tab: l.tab }));
        await page.click('#kplus-menu');
        await settled(page);
        await page.keyboard.press('Escape');
        l = await look(page);
        chk(l.nav && !l.nav.shown && l.focus === 'kplus-menu' && l.expanded === 'false', T + 'T2 Escape closes it and focus goes back to the two lines', JSON.stringify({ shown: l.nav && l.nav.shown, focus: l.focus, exp: l.expanded }));
        const cov2 = await page.evaluate(() => ({ tip: tipModalOpen(), wn: wnCovered() }));
        chk(!cov2.tip && !cov2.wn, T + 'K4 CONTROL: with the menu closed, tips and What\'s New are not held by it', JSON.stringify(cov2));

        // Wider while a level deep: the menu goes, and the board is today's again (the grid comes back).
        await page.click('#kplus-menu');
        await settled(page);
        await page.click('[data-pnav-go="settings"]');
        await settled(page);
        // #6107: this page has touch, and a touch screen held sideways at 960px+ opens on one screen by default; this arm
        // measures today's tabbed board, so it chooses tabs on the tablet before widening.
        await page.evaluate(() => { try { localStorage.setItem('kosmos-tablet-layout', 'tabs'); } catch { /* storage refused */ } });
        await page.setViewportSize({ width: 1280, height: 900 });
        await page.waitForFunction(() => document.getElementById('pnav').hidden && BOARD_LAYOUT === 'grid', null, { timeout: 3000 }).catch(() => {});
        l = await look(page);
        // kosmos#6718: at a desktop width no Kosmos+ bar is drawn and its Log out is gone (it is in Settings > Kosmos+).
        chk(l.nav && !l.nav.shown && !l.menuBtn && !l.logoutBtn && !(l.bar && l.bar.h > 0) && l.stats && l.gridBtn && l.layout === 'grid' && l.saved === 'grid' && !l.up,
          T + 'W1 CONTROL: at 1280 the menu closes, today\'s header and board are back with the saved grid, and no Kosmos+ bar is drawn',
          JSON.stringify({ shown: l.nav && l.nav.shown, menuBtn: !!l.menuBtn, out: l.logoutBtn, bar: l.bar, stats: l.stats, grid: l.gridBtn, layout: l.layout, saved: l.saved, up: l.up }));
        await shut(ctx, page);
      }
      // A phone held sideways is still a phone (the board's PHONE_WIDTH): the bar and its menu button stay.
      // Chromium only: "hover: none" needs a mobile emulation, which Playwright offers in Chromium and not in WebKit.
      if (engine === 'chromium') {
        const { ctx, page } = await open('remote.test', 'light', { viewport: { width: 844, height: 390 }, isMobile: true });
        const l = await look(page);
        chk(l.bar && l.bar.h === 48 && l.menuBtn && !l.klink && !l.burger && !l.stats && !l.gridBtn,
          E + 'O1 sideways (844x390, touch) keeps the phone header and Agents page', JSON.stringify({ bar: l.bar, menuBtn: !!l.menuBtn, klink: l.klink, burger: l.burger, stats: l.stats, grid: l.gridBtn }));
        await shut(ctx, page);
      }
      // Reduced motion: the level changes at once, with no movement.
      {
        const { ctx, page } = await open('remote.test', 'light', { reducedMotion: 'reduce' });
        await page.click('#kplus-menu');
        await page.evaluate(() => document.querySelector('[data-pnav-go="settings"]').click());
        const now = await page.evaluate(() => ({ level: [...document.querySelectorAll('#pnav .pnav-level')].filter((x) => !x.hidden).map((x) => x.dataset.level),
          running: document.getAnimations().filter((a) => a.playState === 'running' && a.effect && a.effect.target && document.getElementById('pnav').contains(a.effect.target)).length }));
        chk(JSON.stringify(now.level) === '["settings"]' && now.running === 0, E + 'R1 with reduced motion Settings is there at once, nothing moving', JSON.stringify(now));
        await shut(ctx, page);
      }
      // kosmos#4879: the phone menu's Log out, when it works, lands where the bar's does (P4 in render-plus-bar-3837):
      // the address's start, '/#signed-out', reloaded. Its own context, since it leaves the board. S4 covers the refusal.
      // (LO1, not S5: S5 is the Settings-section arm above.)
      {
        const { ctx, page } = await open('remote.test', 'light');
        await page.unroute('**/_kosmos/logout');
        let asked = 0;
        await page.route('**/_kosmos/logout', (r) => { asked++; return r.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' }); });
        chk(await page.evaluate(() => location.pathname === '/' && location.search === ''), E + 'LO1 precondition: the board\'s address is a bare /', await page.evaluate(() => location.href));
        await page.click('#kplus-menu');
        await page.evaluate(() => document.querySelector('[data-pnav-go="settings"]').click());
        await page.waitForFunction(() => { const b = document.getElementById('pnav-logout'); return b && b.offsetParent !== null; }, null, { timeout: 5000 }).catch(() => {});
        await page.evaluate(() => { window.__before = true; });
        LEAVING.add(page);   // kosmos#10226: open from the click until the new document is up, plus 250ms, as in 4872
        const lo1 = { click: Date.now(), newDoc: 0 };
        LO1_AT.set(page, lo1);
        try {
          await page.click('#pnav-logout');
          if (await page.waitForFunction(() => !window.__before, null, { timeout: 8000 }).then(() => true, () => false)) lo1.newDoc = Date.now();
          else lo1.noDoc = true;
          await page.waitForTimeout(250);
        } finally { LEAVING.delete(page); }
        const s5 = await page.evaluate(() => ({ reloaded: !window.__before, path: location.pathname, hash: location.hash, host: location.hostname }));
        chk(asked === 1 && s5.reloaded && s5.path + s5.hash === '/#signed-out' && s5.host === 'remote.test',
          E + 'LO1 the phone menu\'s Log out that works posts once and lands on the address\'s start, signed out', JSON.stringify({ asked, lo1: s5 }));
        await shut(ctx, page);
      }
    } finally {
      for (const [ctx, page] of [...live]) { live.delete(ctx); await unroute(ctx, page); }
      await browser.close().catch((e) => teardownFails.push('browser.close: ' + (e && e.message)));
    }
  }
  // The errors first: a red line is cut to 200 characters in the run's summary, so the counts and the kinds of page
  // after them survive only in the full log.
  chk(errs.length === 0, 'no page errors', JSON.stringify(errs.slice(0, 3))
    + ' ignored cut-offs=' + ignored + ' (at teardown ' + atTeardown + ', at open()\'s reload ' + atReload + ')'
    + [...teardownKinds]
      .map(([t, k]) => ' [teardown: ' + t + ' x' + k.n + ', first ' + k.first + 'ms after open]').join(''));
  // kosmos#10870: a page's teardown can cancel only what it had in flight (if the 12-12 nightly's three came from one,
  // that was three polls), so the window above stays a diagnostic: many more on one page would be something else. A
  // real teardown fault with 6 or fewer own-address cut-offs on a page is still hidden; 6 is a guess, not a measure.
  chk(teardownMost <= 6, 'no page had more than 6 of its own cut-offs at teardown',
    teardownMost + (teardownMostTag ? ' (' + teardownMostTag + ')' : ''));
  // kosmos#10870: open()'s reload can cancel only what the old document had in flight, so the bound is teardown's. A real
  // fault with 6 or fewer own-address cut-offs in that window is still hidden; 6 is a guess, not a measure.
  chk(reloadMost <= 6, 'no page had more than 6 of its own cut-offs at open()\'s reload',
    reloadMost + (reloadMostTag ? ' (' + reloadMostTag + ')' : ''));
  chk(unsettled === 0, 'every wait for the menu to settle settled', String(unsettled));
  chk(abortedLive === 0, 'no proxied remote.test request failed while its page was open (kosmos#5921)', abortedLive + ' ' + JSON.stringify(abortedWhy.slice(0, 3)));
  chk(teardownFails.length === 0, 'every context and browser closed cleanly (kosmos#5921)', JSON.stringify(teardownFails));
  server.close();
  for (const d of ROOTS) fs.rmSync(d, { recursive: true, force: true });
  console.log(`\nrender-mobilenav-4823: ${pass} passed, ${fail.length} failed`);
  for (const f of fail) console.log('  FAIL  ' + f);
  process.exit(fail.length ? 1 : 0);
})().catch((e) => { console.log('FAIL  render-mobilenav-4823 crashed: ' + (e && e.stack || e)); process.exit(1); });
