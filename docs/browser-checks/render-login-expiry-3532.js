// Browser-check-surface: topnotes uabort-slot login-adv-slot utoast-slot uchip utxt acct-drift-slot
'use strict';

/**
 * #3532: the login-expiry advisory pill on the board.
 *
 * Warns, per account, before a Claude login expires so agents do not silently die
 * (Josh, #admin 2026-09-23 21:47: "Or peoples agents will just die"). The engine
 * derives per-account advisories from each agent's live refresh-token expiry and puts
 * them on the /api/status poll as `data.loginAdvisories`; paintLoginAdvisories renders
 * them into #login-adv-slot. This drives the REAL poll + paint by stubbing only
 * `data.loginAdvisories` at the network edge, everything else passed through:
 *
 *   warn      2 agents, 2 days  -> "2 agents' login expires in 2 days", .login-adv.warn
 *   urgent    1 agent,  0 days  -> "An agent's login expires today", .login-adv.urgent
 *   expired   1 agent, expired  -> "An agent's login has expired", .login-adv.urgent
 *   stopsat   #5164: expired, access token alive -> "2 agents stop working at about <time>"
 *   stoppedpast #5164: expired, access token already ran out -> "has expired" (control)
 *   drift     kosmos#11388: data.accountDrifts with one agent -> #acct-drift-slot names it and both accounts, at 1400
 *             and on a phone, never the home path; [] leaves that slot empty (its control)
 *   none      []                -> the slot is EMPTY (the control: the pill shows ONLY
 *                                  when there is an advisory, so the three above prove
 *                                  a real render and not a permanent banner)
 *
 * The poll, the paint and the slot are the page's own; only the advisory array is faked.
 *
 *   AGENT_WORKFORCE_DATA=/tmp/le PORT=17372 node server.js &
 *   NODE_PATH="$HOME/work/pw-runtime/node_modules" \
 *     KOSMOS_URL=http://127.0.0.1:17372 node docs/browser-checks/render-login-expiry-3532.js /tmp/leshots
 *
 * HEADED by default. HEADED=0 on a machine with no console session.
 */

const { chromium } = require('playwright');
const path = require('node:path');
const { phoneAt } = require('./lib-phone');   // kosmos#9783: a phone is narrow AND touch

const URL = process.env.KOSMOS_URL || 'http://127.0.0.1:17372';
const OUT = process.argv[2] || '/tmp/leshots';
const fail = [];
function chk(ok, label, extra) {
  console.log((ok ? 'PASS  ' : 'FAIL  ') + label + (extra ? '  ' + extra : ''));
  if (!ok) fail.push(label);
}

const CASES = [
  { key: 'notice', adv: [{ agents: ['renettilley'], daysLeft: 4, severity: 'notice', expired: false }],
    text: /An agent’s login expires in 4 days/, no: /Sign in again/, cls: 'notice', who: /renettilley/ },
  { key: 'warn', adv: [{ agents: ['angel', 'donnie'], daysLeft: 2, severity: 'warn', expired: false }],
    text: /2 agents’ login expires in 2 days/, no: /Sign in again/, cls: 'warn', who: /angel, donnie/ },
  { key: 'urgent', adv: [{ agents: ['leo'], daysLeft: 0, severity: 'urgent', expired: false }],
    text: /An agent’s login expires today/, no: /Sign in again/, cls: 'urgent', who: /leo/ },
  { key: 'expired', adv: [{ agents: ['mona'], daysLeft: -1, severity: 'urgent', expired: true }],
    text: /An agent’s login has expired/, cls: 'urgent', who: /mona/ },
  /* #5164 (account-e, 2026-10-03): the login ended at 06:58 but its agents worked until 13:18 on the access token they
     held. While that time is ahead, the notice says when they stop; once it has passed, "has expired" (the control). */
  { key: 'stopsat', adv: [{ agents: ['mona', 'echo'], daysLeft: -1, severity: 'urgent', expired: true, worksUntil: Date.now() + 5 * 3600000 }],
    text: /2 agents stop working (tomorrow )?at about \d{1,2}:\d{2}\s?[AP]M[\s\S]*: mona, echo\. Sign in again before then to keep them running\./, cls: 'urgent', who: /mona, echo/ },
  { key: 'stopsat1', adv: [{ agents: ['mona'], daysLeft: -1, severity: 'urgent', expired: true, worksUntil: Date.now() + 3600000 }],
    text: /An agent stops working (tomorrow )?at about \d{1,2}:\d{2}\s?[AP]M[\s\S]*Sign in again before then to keep it running\./, cls: 'urgent', who: /mona/ },
  { key: 'stoppedpast', adv: [{ agents: ['mona'], daysLeft: -1, severity: 'urgent', expired: true, worksUntil: Date.now() - 60000 }],
    text: /An agent’s login has expired[\s\S]*Sign in again to bring it back\./, cls: 'urgent', who: /mona/ },
  { key: 'none', adv: [], text: null, cls: null, who: null },
];

(async () => {
  const b = await chromium.launch({ headless: process.env.HEADED === '0' });
  for (const c of CASES) {
    const pg = await b.newPage({ viewport: { width: 1400, height: 800 } });
    const errs = [];
    pg.on('pageerror', (e) => errs.push(e.message));
    /* #6022: a poll can be in flight when the check closes the browser; inside the try, its late rejection is caught
       (and a real failure mid-check aborts the request, so it fails fast), instead of crashing the check after it passed. */
    await pg.route('**/api/status', async (route) => {
      try {
        // Every await guarded: a navigation disposes an in-flight route context, and an
        // unguarded rejection kills node AFTER the PASS lines print (render-updates-stale's
        // measured flake). A route callback losing its page is normal here, so swallow it.
        let res, data;
        try { res = await route.fetch(); data = await res.json(); } catch { await route.abort().catch(() => {}); return; }
        data.loginAdvisories = c.adv;
        await route.fulfill({ response: res, body: JSON.stringify(data), headers: { ...res.headers(), 'content-type': 'application/json' } });
      } catch { await route.abort().catch(() => {}); }
    });
    await pg.goto(URL, { waitUntil: 'networkidle' });
    if (!(await pg.$('#firstrun[hidden]'))) { await pg.keyboard.press('Escape'); await pg.waitForTimeout(400); }

    if (c.adv.length) {
      // Wait for the poll to paint the pill (it renders off data.loginAdvisories).
      await pg.waitForFunction(() => {
        const el = document.getElementById('login-adv-slot');
        return el && el.querySelector('.login-adv');
      }, null, { timeout: 12000 }).catch(() => {});
      const pill = await pg.$('#login-adv-slot .login-adv');
      chk(!!pill, c.key + ': the advisory pill renders', String(!!pill));
      if (pill) {
        const txt = await pg.$eval('#login-adv-slot', (el) => el.innerText);
        chk(c.text.test(txt), c.key + ': headline reads right', JSON.stringify(txt));
        chk(c.who.test(txt), c.key + ': the affected agents are named', JSON.stringify(txt));
        // #6520: not yet expired, the Refresh login button is the instruction; no sentence repeats it.
        if (c.no) chk(!c.no.test(txt), c.key + ': no sign-in sentence beside Refresh login (#6520)', JSON.stringify(txt));
        const hasCls = await pg.$eval('#login-adv-slot .login-adv', (el, cls) => el.classList.contains(cls), c.cls);
        chk(hasCls, c.key + ': severity class is .' + c.cls, 'classList');
      }
      const box = await pg.$('#login-adv-slot');
      if (box) await box.screenshot({ path: path.join(OUT, 'login-expiry-' + c.key + '.png') });
    } else {
      // CONTROL: empty advisories -> the slot must be empty. Give the poll a beat, then
      // assert nothing painted (proves the pill is data-driven, not a permanent banner).
      await pg.waitForTimeout(1500);
      const inner = await pg.$eval('#login-adv-slot', (el) => el.innerHTML.trim()).catch(() => 'NO-SLOT');
      chk(inner === '', 'none (CONTROL): empty advisories leave the slot empty', JSON.stringify(inner));
    }
    chk(errs.length === 0, c.key + ': no console errors', errs.join(' | '));
    await pg.unrouteAll({ behavior: 'ignoreErrors' }).catch(() => {});
    await pg.close();
  }

  /* #5164 (review 1): the day word repaints across midnight. The page's clock is pinned at 23:30 with a token that runs
     out at 01:10 the next day: "tomorrow at about 1:10 AM". Moved to 00:10 (no new advisory, same everything else), the
     notice must drop "tomorrow": the repaint signature carries the words, not only the advisory's state. */
  {
    const base = new Date(); base.setHours(23, 30, 0, 0);
    const until = new Date(base.getTime() + 100 * 60000);   // 01:10 the next day
    const adv = [{ agents: ['mona'], daysLeft: -1, severity: 'urgent', expired: true, worksUntil: until.getTime(), service: 'svc-midnight' }];
    const pg = await b.newPage({ viewport: { width: 1400, height: 800 } });
    const errs = [];
    pg.on('pageerror', (e) => errs.push(e.message));
    await pg.clock.setFixedTime(base);
    await pg.route('**/api/status', async (route) => {
      try {
        let res, data;
        try { res = await route.fetch(); data = await res.json(); } catch { await route.abort().catch(() => {}); return; }
        data.loginAdvisories = adv;
        await route.fulfill({ response: res, body: JSON.stringify(data), headers: { ...res.headers(), 'content-type': 'application/json' } });
      } catch { await route.abort().catch(() => {}); }
    });
    await pg.goto(URL, { waitUntil: 'networkidle' });
    if (!(await pg.$('#firstrun[hidden]'))) { await pg.keyboard.press('Escape'); await pg.waitForTimeout(400); }
    await pg.waitForFunction(() => document.querySelector('#login-adv-slot .login-adv'), null, { timeout: 12000 }).catch(() => {});
    const before = await pg.$eval('#login-adv-slot', (el) => el.innerText).catch(() => '');
    chk(/An agent stops working tomorrow at about 1:10\s?AM/.test(before), '5164: at 23:30 the 01:10 stop reads "tomorrow at about 1:10 AM"', JSON.stringify(before));
    await pg.clock.setFixedTime(new Date(base.getTime() + 40 * 60000));   // 00:10
    const after = await pg.waitForFunction(() => {
      const t = (document.getElementById('login-adv-slot') || {}).innerText || '';
      return /stops working at about 1:10/.test(t) && !/tomorrow/.test(t) ? t : null;
    }, null, { timeout: 15000 }).then((h) => h.jsonValue(), () => null);
    chk(!!after, '5164: after midnight it repaints without "tomorrow" (the same advisory, a new day)',
      JSON.stringify(after || await pg.$eval('#login-adv-slot', (el) => el.innerText).catch(() => '')));
    chk(errs.length === 0, '5164 midnight: no console errors', errs.join(' | '));
    await pg.unrouteAll({ behavior: 'ignoreErrors' }).catch(() => {});
    await pg.close();
  }

  /* #5018 (Josh): the account it runs under, the names he gave the agents, a close X that holds until the notice says
     something new, and a notice that floats over the page instead of pushing the navigation down. */
  {
    let adv = [{ agents: ['roo-lane', 'pixel-moss'], names: ['Roo', 'Pixel'], provider: 'Claude', service: 'Claude Code-credentials',
      email: 'owner@example.com', daysLeft: 5, severity: 'notice', expired: false }];
    const pg = await b.newPage({ viewport: { width: 1400, height: 800 } });
    const errs = [];
    let served = 0;   // advisory-carrying /api/status replies, so an absence is read only after one was served
    pg.on('pageerror', (e) => errs.push(e.message));
    await pg.route('**/api/status', async (route) => {
      try {
        let res, data;
        try { res = await route.fetch(); data = await res.json(); } catch { await route.abort().catch(() => {}); return; }
        data.loginAdvisories = adv;
        served += 1;
        await route.fulfill({ response: res, body: JSON.stringify(data), headers: { ...res.headers(), 'content-type': 'application/json' } });
      } catch { await route.abort().catch(() => {}); }
    });
    await pg.goto(URL, { waitUntil: 'networkidle' });
    if (!(await pg.$('#firstrun[hidden]'))) { await pg.keyboard.press('Escape'); await pg.waitForTimeout(400); }
    const shown = () => pg.waitForFunction(() => document.querySelector('#login-adv-slot .login-adv'), null, { timeout: 12000 }).then(() => true, () => false);
    chk(await shown(), '5018: the notice renders');
    const txt = await pg.$eval('#login-adv-slot', (el) => el.innerText).catch(() => '');
    chk(/On Claude, owner@example\.com: Roo, Pixel\./.test(txt), '5018: names the provider, the account and the given names', JSON.stringify(txt));
    chk(!/roo-lane|pixel-moss/.test(txt), '5018: no system names', JSON.stringify(txt));
    await pg.screenshot({ path: path.join(OUT, 'login-expiry-5018-overlay.png') });
    // Overlay: the header is the same height with the notice as without it, and the notice sits below the header.
    const geo = await pg.evaluate(() => {
      const h = document.querySelector('.apphead header').getBoundingClientRect();
      const n = document.querySelector('#login-adv-slot .login-adv').getBoundingClientRect();
      const tabs = document.querySelector('.apphead .tabs'); const t = tabs ? tabs.getBoundingClientRect().top : null;
      return { headH: h.height, headBottom: h.bottom, noteTop: n.top, tabsTop: t };
    });
    await pg.evaluate(() => { document.getElementById('login-adv-slot').style.display = 'none'; });
    const bare = await pg.evaluate(() => {
      const tabs = document.querySelector('.apphead .tabs');
      return { headH: document.querySelector('.apphead header').getBoundingClientRect().height, tabsTop: tabs ? tabs.getBoundingClientRect().top : null };
    });
    await pg.evaluate(() => { document.getElementById('login-adv-slot').style.display = ''; });
    chk(Math.abs(geo.headH - bare.headH) < 0.5, '5018: the header does not grow while the notice shows', JSON.stringify({ geo, bare }));
    chk(geo.tabsTop === bare.tabsTop, '5018: the navigation does not move', JSON.stringify({ geo, bare }));
    chk(geo.noteTop >= geo.headBottom, '5018: the notice floats below the header, over the page', JSON.stringify(geo));
    // On top, not just placed: every content-bearing point across the notice resolves to the notice, in the tab view
    // and in consolidated (whose header is position: static, so the stack competes with the page's own sticky layers).
    // Consolidated is the board's real layout, read from GET /api/style (stubbed in this page only, as mobile-shots
    // does), not a page-side toggle, so its panes are really there under the notice.
    // Sampled over a 5x3 grid across the notice, not its centre alone: in consolidated the centre can land in a gap of
    // the body grid, where with the stack hidden nothing is underneath, so the control had nothing to test there.
    // connbelow-5018: the Claude-unreachable line (#conn) now moves BELOW a floating notice, so on this board (no Claude
    // reachable) nothing sits under the notice any more. To test layering, the line is hidden while measuring, which
    // lifts the page itself (the agents row) back under the notice; it is restored before returning.
    const onTop = () => pg.evaluate(() => {
      const conn = document.getElementById('conn');
      const connWas = conn ? conn.hidden : true;
      if (conn) conn.hidden = true;
      try {
      const n = document.querySelector('#login-adv-slot .login-adv');
      const r = n.getBoundingClientRect();
      const pts = [];
      for (const fx of [0.1, 0.3, 0.5, 0.7, 0.9]) for (const fy of [0.25, 0.5, 0.75]) pts.push([r.left + r.width * fx, r.top + r.height * fy]);
      const hits = pts.map(([x, y]) => document.elementFromPoint(x, y));
      // CONTROL: with the stack hidden, at least one sampled point is real page content, so "on top" can fail there.
      const stack = document.getElementById('topnotes');
      stack.style.visibility = 'hidden';
      const unders = pts.map(([x, y]) => document.elementFromPoint(x, y));
      stack.style.visibility = '';
      // A real covering layer, not a bare ancestor: body/html, or a wrapper that CONTAINS the notice, cannot cover it,
      // so counting one as "content underneath" would let the control pass with no competing layer present.
      const isContent = (el) => !!el && el !== document.body && el !== document.documentElement && !el.contains(n);
      const name = (el) => (el ? (el.id || String(el.className || '') || el.tagName) : null);
      const live = pts.map((_, i) => i).filter((i) => isContent(unders[i]));
      const lost = live.filter((i) => !(hits[i] && n.contains(hits[i])));
      return { onTop: live.length > 0 && lost.length === 0, layout: document.documentElement.getAttribute('data-layout'),
        underIsContent: live.length > 0, contentPoints: live.length + '/' + pts.length,
        under: [...new Set(live.map((i) => name(unders[i])))], lostTo: lost.map((i) => name(hits[i])) };
      } finally { if (conn) conn.hidden = connWas; }
    });
    // Over New agent never: the left column's primary action stays clickable (the reason the stack is centred).
    const clearOfNew = await pg.evaluate(() => {
      const a = document.querySelector('#login-adv-slot .login-adv').getBoundingClientRect();
      const b = document.getElementById('new-agent'); if (!b || !b.getClientRects().length) return null;
      const c = b.getBoundingClientRect();
      return !(a.left < c.right && c.left < a.right && a.top < c.bottom && c.top < a.bottom);
    });
    chk(clearOfNew === true, '5018: the notice does not cover New agent', String(clearOfNew));
    for (const cons of [false, true]) {
      if (cons) {
        await pg.route('**/api/style', async (r) => {
          try {
            if (r.request().method() !== 'GET') return await r.continue();
            let resp; try { resp = await r.fetch(); } catch { return await r.continue(); }
            const j = await resp.json().catch(() => null);
            return await (j ? r.fulfill({ response: resp, json: { ...j, layout: 'consolidated' } }) : r.fulfill({ response: resp }));
          } catch { await r.abort().catch(() => {}); }
        });
        await pg.reload({ waitUntil: 'load' });
        if (!(await pg.$('#firstrun[hidden]'))) { await pg.keyboard.press('Escape'); await pg.waitForTimeout(400); }
        await pg.waitForFunction(() => document.documentElement.getAttribute('data-layout') === 'consolidated', null, { timeout: 8000 }).catch(() => {});
        // The launch cover sits over everything until the board has booted; measure the page, not the cover.
        await pg.waitForFunction(() => { const c = document.getElementById('boot-cover'); return !c || c.hidden || !c.getClientRects().length; }, null, { timeout: 15000 }).catch(() => {});
        await shown();
      }
      const top = await onTop().catch((e) => ({ error: e.message }));
      const where = cons ? 'consolidated' : 'tab view';
      if (cons) chk(top.layout === 'consolidated', '5018: CONTROL: the consolidated layout is really on', JSON.stringify(top));
      chk(top.underIsContent, '5018: CONTROL: page content sits under the notice (' + where + ')', JSON.stringify(top));
      chk(top.onTop, '5018: the notice is on top of the page (' + where + ')', JSON.stringify(top));
    }
    {   // back to the tab view for the X arms below
      await pg.unroute('**/api/style').catch(() => {});
      await pg.reload({ waitUntil: 'networkidle' });
      if (!(await pg.$('#firstrun[hidden]'))) { await pg.keyboard.press('Escape'); await pg.waitForTimeout(400); }
      await shown();
    }
    // Phone width (375): the notice, with its account line, still clears New agent and stays on screen.
    const phoneTouchOff1 = await phoneAt(pg, { width: 375, height: 812 });   // kosmos#9783: a phone is narrow AND touch since #9608
    await pg.waitForTimeout(400);
    const phone = await pg.evaluate(() => {
      const a = document.querySelector('#login-adv-slot .login-adv'); if (!a) return { rendered: false };
      const r = a.getBoundingClientRect();
      const b = document.getElementById('new-agent');
      const c = b && b.getClientRects().length ? b.getBoundingClientRect() : null;
      return { rendered: true, newAgentShown: !!c, overlap: !!c && r.left < c.right && c.left < r.right && r.top < c.bottom && c.top < r.bottom,
        onScreen: r.left >= 0 && r.right <= document.documentElement.clientWidth, box: [r.left, r.top, r.width, r.height].map(Math.round) };
    });
    chk(phone.rendered && phone.newAgentShown, '5018: CONTROL: at 375 the notice and New agent both render', JSON.stringify(phone));
    chk(phone.newAgentShown && !phone.overlap, '5018: at 375 the notice does not cover New agent', JSON.stringify(phone));
    chk(phone.onScreen, '5018: at 375 the notice stays on screen', JSON.stringify(phone));
    await phoneTouchOff1();
    await pg.setViewportSize({ width: 1400, height: 800 });
    await pg.waitForTimeout(300);

    // The X hides it, and it stays hidden across a reload while nothing changes.
    await pg.click('#login-adv-slot .login-adv .ux').catch((e) => errs.push('click: ' + e.message));
    chk(!(await pg.$('#login-adv-slot .login-adv')), '5018: the X hides the notice');
    const before = served;
    await pg.reload({ waitUntil: 'networkidle' });
    if (!(await pg.$('#firstrun[hidden]'))) { await pg.keyboard.press('Escape'); await pg.waitForTimeout(400); }
    // Two advisory replies after the reload: the first has certainly been painted by the time the second is asked for.
    for (let i = 0; i < 60 && served < before + 2; i++) await pg.waitForTimeout(250);
    chk(served >= before + 2, '5018: the reloaded page read the advisory (so the next line is not a vacuous absence)', 'served ' + (served - before));
    chk(!(await pg.$('#login-adv-slot .login-adv')), '5018: still hidden after a reload, nothing changed');
    // A change (fewer days left) brings it back, and the old dismissal is forgotten (it no longer matches a notice).
    adv = [{ ...adv[0], daysLeft: 4 }];
    await pg.reload({ waitUntil: 'networkidle' });
    if (!(await pg.$('#firstrun[hidden]'))) { await pg.keyboard.press('Escape'); await pg.waitForTimeout(400); }
    chk(await shown(), '5018: a change (5 days to 4) shows the notice again');
    // Close it again at 4 days, then the login is renewed (a reply with no notice for that account), then it nears
    // expiry again with the very same 4-day state: it shows, because the renewal forgot the dismissal. Without the
    // prune, the old key would hide it.
    await pg.click('#login-adv-slot .login-adv .ux').catch((e) => errs.push('click: ' + e.message));
    const keep = adv;
    adv = [];
    const b2 = served;
    await pg.reload({ waitUntil: 'networkidle' });
    if (!(await pg.$('#firstrun[hidden]'))) { await pg.keyboard.press('Escape'); await pg.waitForTimeout(400); }
    for (let i = 0; i < 60 && served < b2 + 2; i++) await pg.waitForTimeout(250);
    chk(served >= b2 + 2, '5018: the renewed (empty) reply was read', 'served ' + (served - b2));
    adv = keep;
    await pg.reload({ waitUntil: 'networkidle' });
    if (!(await pg.$('#firstrun[hidden]'))) { await pg.keyboard.press('Escape'); await pg.waitForTimeout(400); }
    chk(await shown(), '5018: after a renewal, the same notice later shows again (the dismissal was forgotten)');
    chk(errs.length === 0, '5018: no console errors', errs.join(' | '));
    await pg.unrouteAll({ behavior: 'ignoreErrors' }).catch(() => {});
    await pg.close();
  }

  /* #5443 (Mona Lisa): notice cards showing at once read as one column. The update-abort card and a short login card
     sit in different slots, and whichever is narrower takes the width of the wider: on desktop that is the login card
     (the abort card's long line wraps at the stack's cap); at 375 the abort card's second line is hidden, so it is the
     abort card. The login card's Refresh login and close X stay at its right edge (measured on desktop). The update chip
     is a pill and stays one, centred under the column (measured on desktop). Each layout claim has a control in the
     same page that undoes the rule under test. */
  {
    let feed = { abort: { count: 2, reason: 'board-would-not-pause' }, update: null };   // #4675: a real marker carries its reason, which chooses the card's words
    const pg = await b.newPage({ viewport: { width: 1400, height: 800 } });
    const errs = [];
    pg.on('pageerror', (e) => errs.push(e.message));
    await pg.route('**/api/status', async (route) => {
      try {
        let res, data;
        try { res = await route.fetch(); data = await res.json(); } catch { await route.abort().catch(() => {}); return; }
        data.loginAdvisories = [{ agents: ['leo'], daysLeft: 0, severity: 'urgent', expired: false }];
        data.updateAbort = feed.abort;
        data.update = feed.update;
        await route.fulfill({ response: res, body: JSON.stringify(data), headers: { ...res.headers(), 'content-type': 'application/json' } });
      } catch { await route.abort().catch(() => {}); }
    });
    await pg.goto(URL, { waitUntil: 'networkidle' });
    if (!(await pg.$('#firstrun[hidden]'))) { await pg.keyboard.press('Escape'); await pg.waitForTimeout(400); }
    await pg.waitForFunction(() => document.querySelector('#login-adv-slot .utoast') && document.querySelector('#uabort-slot .utoast'),
      null, { timeout: 12000 }).catch(() => {});
    const r1 = (v) => Math.round(v * 10) / 10;
    const edges = () => pg.evaluate(() => {
      const a = document.querySelector('#uabort-slot .utoast'); const l = document.querySelector('#login-adv-slot .utoast');
      if (!a || !l) return null;
      const ra = a.getBoundingClientRect(); const rl = l.getBoundingClientRect();
      const x = l.querySelector('.ux').getBoundingClientRect(); const go = l.querySelector('.uacts');
      const rg = go ? go.getBoundingClientRect() : null;
      return { abort: [ra.left, ra.right], login: [rl.left, rl.right], xGap: rl.right - x.right, goToX: rg ? x.left - rg.right : null };
    }).then((e) => e && { abort: e.abort.map(r1), login: e.login.map(r1), xGap: Math.round(e.xGap), goToX: e.goToX === null ? null : Math.round(e.goToX) });
    const lined = (e) => !!e && Math.abs(e.abort[0] - e.login[0]) < 1 && Math.abs(e.abort[1] - e.login[1]) < 1;
    const wide = (e, k) => e[k][1] - e[k][0];
    // Centred (the old rule), the two cards' own widths: how much spare width the narrower one has. Every control below
    // is measured against this, not against a number fitted to one machine's fonts.
    const centredSpare = async () => {
      await pg.evaluate(() => { document.getElementById('topnotes').style.alignItems = 'center'; });
      const e = await edges();
      await pg.evaluate(() => { document.getElementById('topnotes').style.alignItems = ''; });
      return e ? { e, spare: Math.abs(wide(e, 'abort') - wide(e, 'login')) } : null;
    };
    const now = await edges();
    chk(!!now, '5443: precondition: the update-abort and login cards both render', JSON.stringify(now));
    chk(lined(now), '5443: on desktop the two cards share both edges (one column)', JSON.stringify(now));
    // On desktop the login card is the narrower one, so it is the one stretched: its close X keeps its own 8px padding from the
    // right edge, and Refresh login sits just before the X, not where the words end.
    chk(!!now && now.xGap <= 12 && now.goToX !== null && now.goToX >= 0 && now.goToX <= 16,
      '5443: the stretched login card keeps Refresh login and its close X at its right edge', JSON.stringify(now));
    const box = await pg.$('#topnotes');
    if (box) await box.screenshot({ path: path.join(OUT, 'login-expiry-two-notices-5443.png') });
    // CONTROL for the line-up, and the fixture's precondition: centred instead, the two cards are at least 8px apart in
    // width. If a runner's fonts made the login card fill the column, the line-up above would pass on the text alone;
    // this red then names the fixture, not the rule.
    const centred = await centredSpare();
    chk(!!centred && centred.spare >= 8,
      '5443: CONTROL / precondition: centred instead, the two cards differ by 8px or more (else this fixture cannot show a line-up: check the fonts before the rule)', JSON.stringify(centred));
    // CONTROL for the right edge: stretched, but the words not taking the spare width, the X moves in by that spare width.
    const unGrow = await pg.addStyleTag({ content: '#login-adv-slot .utoast .utxt { flex: 0 1 auto !important; }' });
    const packed = await edges();
    chk(!!packed && !!now && !!centred && packed.xGap >= now.xGap + centred.spare - 2,
      '5443: CONTROL: stretched with the words not growing, the X moves in from the right edge by the spare width', JSON.stringify({ packed, spare: centred && centred.spare }));
    await unGrow.evaluate((el) => el.remove());
    const restored = await edges();
    chk(lined(restored) && restored.xGap <= 12, '5443: the control style is gone, so the X is back at the right edge before the next arm', JSON.stringify(restored));

    // On a phone the stack is capped at the header's width; the same two cards still share both edges (here the abort
    // card, its second line hidden under 720px, is the narrower one and is stretched).
    const phoneTouchOff2 = await phoneAt(pg, { width: 375, height: 812 });   // kosmos#9783: a phone is narrow AND touch since #9608
    await pg.waitForTimeout(300);
    const phone = await edges();
    chk(lined(phone) && phone.login[0] >= 0 && phone.login[1] <= 375, '5443: at 375 the two cards share both edges and stay on screen', JSON.stringify(phone));
    const phoneCentred = await centredSpare();
    chk(!!phoneCentred && phoneCentred.spare >= 8, '5443: CONTROL: at 375, centred instead, the same two cards are different widths', JSON.stringify(phoneCentred));
    await phoneTouchOff2();
    await pg.setViewportSize({ width: 1400, height: 800 });
    await pg.waitForTimeout(300);

    // The update chip beside the login card: still a pill (narrower than the card, one line tall), centred under it.
    feed = { abort: null, update: { version: '9.9.9' } };
    await pg.waitForFunction(() => document.querySelector('#utoast-slot .uchip') && !document.querySelector('#uabort-slot .utoast'),
      null, { timeout: 12000 }).catch(() => {});
    const chip = () => pg.evaluate(() => {
      const c = document.querySelector('#utoast-slot .uchip'); const l = document.querySelector('#login-adv-slot .utoast');
      if (!c || !l) return null;
      const rc = c.getBoundingClientRect(); const rl = l.getBoundingClientRect();
      const rs = document.getElementById('utoast-slot').getBoundingClientRect();
      return { chipMid: (rc.left + rc.right) / 2, cardMid: (rl.left + rl.right) / 2, chipW: rc.width, cardW: rl.width, chipH: rc.height,
        slotH: rs.height, chipL: rc.left, chipR: rc.right, vw: document.documentElement.clientWidth };
    }).then((e) => e && Object.fromEntries(Object.entries(e).map(([k, v]) => [k, r1(v)])));
    const ch = await chip();
    chk(!!ch, '5443: precondition: the update chip and the login card both render', JSON.stringify(ch));
    chk(!!ch && Math.abs(ch.chipMid - ch.cardMid) < 1 && ch.chipW < ch.cardW - 40 && ch.chipH <= 34,
      '5443: the update chip stays a one-line pill, centred under the login card', JSON.stringify(ch));
    // Its slot is exactly as tall as the chip, so the stack height the header and nav clear by (--topnotes-h,
    // topnotesTrack) is the chip's own. An invariant, not this change's claim: measured, the old inline chip gave the
    // same 30px slot, so the box change moved nothing here.
    chk(!!ch && Math.abs(ch.slotH - ch.chipH) < 1, '5443: the chip\'s slot is exactly the chip\'s height', JSON.stringify(ch));
    if (box) await box.screenshot({ path: path.join(OUT, 'login-expiry-chip-and-card-5443.png') });
    // CONTROL: without the centring the stretched slot leaves the chip at the column's left edge.
    const unCentre = await pg.addStyleTag({ content: '#utoast-slot > .uchip { display: inline-flex !important; margin-inline: 0 !important; }' });
    const left = await chip();
    chk(!!left && Math.abs(left.chipMid - left.cardMid) >= 20, '5443: CONTROL: not centred, the chip sits off the column centre', JSON.stringify(left));
    await unCentre.evaluate((el) => el.remove());
    // At 375 the chip may wrap (its phone rule); it stays on screen, centred under the card, its slot its own height.
    await phoneAt(pg, { width: 375, height: 812 });   // kosmos#9783: a phone (narrow AND touch); the page closes with touch on
    await pg.waitForTimeout(300);
    const chPhone = await chip();
    chk(!!chPhone && chPhone.chipL >= 0 && chPhone.chipR <= chPhone.vw && Math.abs(chPhone.chipMid - chPhone.cardMid) < 1
      && Math.abs(chPhone.slotH - chPhone.chipH) < 1, '5443: at 375 the chip stays on screen, centred under the card, its slot its own height', JSON.stringify(chPhone));
    chk(errs.length === 0, '5443: no console errors', errs.join(' | '));
    await pg.unrouteAll({ behavior: 'ignoreErrors' }).catch(() => {});
    await pg.close();
  }

  /* #3532 DARK-MODE escalation guard. The (0,3,0) dark `.utoast { --utone }` override would, without
     the theme restatement, paint notice+warn the same salmon as urgent -- collapsing the escalation
     in dark, invisibly to a classList/text assertion. Render notice and urgent in FORCED dark and
     assert their tones DIFFER (the .udot background resolves --utone). Equal tones = the bug is back. */
  async function darkTone(sev, adv) {
    const pg = await b.newPage({ viewport: { width: 1400, height: 800 }, colorScheme: 'dark' });
    const errs = [];
    pg.on('pageerror', (e) => errs.push(e.message));
    await pg.route('**/api/status', async (route) => {
      try {
        let res, data;
        try { res = await route.fetch(); data = await res.json(); } catch { await route.abort().catch(() => {}); return; }
        data.loginAdvisories = adv;
        await route.fulfill({ response: res, body: JSON.stringify(data), headers: { ...res.headers(), 'content-type': 'application/json' } });
      } catch { await route.abort().catch(() => {}); }
    });
    await pg.goto(URL, { waitUntil: 'networkidle' });
    await pg.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
    if (!(await pg.$('#firstrun[hidden]'))) { await pg.keyboard.press('Escape'); await pg.waitForTimeout(400); }
    await pg.waitForFunction((s) => {
      const el = document.querySelector('#login-adv-slot .login-adv');
      return el && el.classList.contains(s);
    }, sev, { timeout: 12000 }).catch(() => {});
    const tone = await pg.$eval('#login-adv-slot .login-adv .udot', (el) => getComputedStyle(el).backgroundColor).catch(() => '');
    if (sev === 'notice') { const box = await pg.$('#login-adv-slot'); if (box) await box.screenshot({ path: path.join(OUT, 'login-expiry-dark-notice.png') }); }
    chk(errs.length === 0, 'dark ' + sev + ': no console errors', errs.join(' | '));
    await pg.unrouteAll({ behavior: 'ignoreErrors' }).catch(() => {});
    await pg.close();
    return tone;
  }
  const noticeDark = await darkTone('notice', [{ agents: ['renettilley'], daysLeft: 4, severity: 'notice', expired: false }]);
  const urgentDark = await darkTone('urgent', [{ agents: ['leo'], daysLeft: 0, severity: 'urgent', expired: false }]);
  chk(!!noticeDark && !!urgentDark && noticeDark !== urgentDark,
    'dark mode: notice tone differs from urgent (escalation survives dark, not all salmon)',
    'notice=' + noticeDark + ' urgent=' + urgentDark);

  /* kosmos#11388: an agent on another AI account than Kosmos started it on. The same stub at the network edge, for
     data.accountDrifts; the page's own poll and paintAccountDrifts draw it. [] is the control. */
  const DRIFT = [{ agents: ['mona'], names: ['Mona Lisa'], running: '.claude-account-c', launched: null,
    runningEmail: null, launchedEmail: 'mona@example.com' }];
  for (const [key, drifts, phone] of [['drift', DRIFT, false], ['drift phone', DRIFT, true], ['drift none (CONTROL)', [], false]]) {
    const pg = await b.newPage({ viewport: { width: 1400, height: 800 } });
    if (phone) await phoneAt(pg, { width: 390, height: 844 });   // a phone: narrow AND touch (kosmos#9783); the page closes with touch on
    const errs = [];
    pg.on('pageerror', (e) => errs.push(e.message));
    await pg.route('**/api/status', async (route) => {
      try {
        let res, data;
        try { res = await route.fetch(); data = await res.json(); } catch { await route.abort().catch(() => {}); return; }
        data.accountDrifts = drifts;
        await route.fulfill({ response: res, body: JSON.stringify(data), headers: { ...res.headers(), 'content-type': 'application/json' } });
      } catch { await route.abort().catch(() => {}); }
    });
    await pg.goto(URL, { waitUntil: 'networkidle' });
    if (!(await pg.$('#firstrun[hidden]'))) { await pg.keyboard.press('Escape'); await pg.waitForTimeout(400); }
    if (drifts.length) {
      await pg.waitForFunction(() => document.querySelector('#acct-drift-slot .acct-drift'), null, { timeout: 12000 }).catch(() => {});
      const txt = await pg.$eval('#acct-drift-slot', (el) => el.innerText).catch(() => '');
      chk(/Mona Lisa is on a different AI account/.test(txt), key + ': the notice renders its headline', JSON.stringify(txt));
      chk(/Running on the account in \.claude-account-c, started on mona@example\.com\./.test(txt),
        key + ': it names the agent and both accounts', JSON.stringify(txt));
      chk(!txt.includes('/'), key + ': no path is shown', JSON.stringify(txt));
      const wide = await pg.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      chk(wide <= 0, key + ': no sideways scroll', String(wide));
      const box = await pg.$('#acct-drift-slot');
      if (box) await box.screenshot({ path: path.join(OUT, 'acct-drift-' + (phone ? 'phone' : 'desktop') + '.png') });
    } else {
      await pg.waitForTimeout(1500);
      const inner = await pg.$eval('#acct-drift-slot', (el) => el.innerHTML.trim()).catch(() => 'NO-SLOT');
      chk(inner === '', key + ': no drift leaves the slot empty', JSON.stringify(inner));
      // An empty slot takes no room: the notices stack with a gap, and an empty one must not add one.
      const shown = await pg.$eval('#acct-drift-slot', (el) => getComputedStyle(el).display).catch(() => 'NO-SLOT');
      chk(shown === 'none', key + ': the empty slot takes no room', shown);
    }
    chk(errs.length === 0, key + ': no console errors', errs.join(' | '));
    await pg.unrouteAll({ behavior: 'ignoreErrors' }).catch(() => {});
    await pg.close();
  }

  await b.close();
  console.log(fail.length ? '\nFAILED: ' + fail.join(', ') : '\nall good');
  process.exit(fail.length ? 1 : 0);
})();
