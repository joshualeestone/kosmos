// Browser-check-surface: d-sec-talk d-talk-box d-dmthread d-say d-send d-nav dhead dav-wrap d-talk-caprow panel-detail d-linklost-msg d-mute
'use strict';

/**
 * #3969 (#718; Liu Kang m1061): the agent chat on a phone held sideways. On main at 640x360 the
 * conversation was 0px and the message box below the screen; at 740x360 (past the 40rem phone block)
 * the chat sat under the whole profile, about 900px down a scrolling page. On the REAL page, a phone
 * held sideways (touch, landscape, at most 30rem tall, narrower than 56rem) at 640x360, 740x360, 667x375 and
 * 852x393, light and dark (from 56rem, a 932x430 Pro Max, keeps the side-by-side layout, asserted separately below):
 *   - the page does not scroll, and there is no sideways scroll;
 *   - at least MIN_THREAD_PX of the conversation is on screen, and the message box and Post are on screen;
 *   - the Profile tab is on screen and a 44px target (the rest of the agent is one tap away);
 *   - the All agents link and the header avatar step aside, and an empty search box steps aside while the
 *     conversation keeps its heading for screen readers; at 640x360 a search that is filtering stays on screen;
 * and, as controls: portrait phones keep the chat-first layout as before (the "All agents" link, the
 * search row and the avatar are shown), and a short but wide window with a mouse (800x400) does not get
 * the sideways rules.
 *
 * Harness as render-dm-chatfirst-718.js: file://, fetch stubbed, the agent opened through openDetail. No
 * board and no real conversation. Touch is emulated; WebKit is an engine approximation, not Safari.
 * KOSMOS_PAGE=<index.html> runs it against another build (the negative control on main).
 *
 *   NODE_PATH="$HOME/work/pw-runtime/node_modules" HEADED=0 node docs/browser-checks/render-dm-sideways-3969.js
 *   ENGINES=chromium,webkit ... for both engines. The gate runs Chromium only.
 */
const path = require('node:path');
const pw = require('playwright');

const PAGE = 'file://' + (process.env.KOSMOS_PAGE || path.join(path.resolve(__dirname, '..', '..'), 'web', 'index.html'));
const fail = [];
let RAN = 0;
const chk = (ok, label, extra) => {
  RAN += 1;
  console.log((ok ? 'PASS  ' : 'FAIL  ') + label + (extra ? '  ' + extra : ''));
  if (!ok) fail.push(label);
};

/** Enough of the conversation to read a message or two (measured 57 to 90px sideways, 125px at 932x430, on the fixed page). */
const MIN_THREAD_PX = 50;
const MIN_TAP_PX = 44;
const SIDEWAYS = [[640, 360], [740, 360], [667, 375], [852, 393]];   // from 56rem (a 932x430 Pro Max) the side-by-side layout already fits the chat
const PORTRAIT = [[375, 667], [393, 852]];
/* The card's fourth size, a 932x430 Pro Max held sideways, is past the 56rem ceiling, so it keeps the side-by-side
   layout. Asserted, not assumed: the conversation has room and the message box and Post are on screen. */
const WIDE_SIDEWAYS = [[932, 430]];

const at = (i) => new Date(Date.now() - (60 - i) * 60e3).toISOString();
const FX = { messages: Array.from({ length: 12 }, (_, i) => (i % 2 ? { at: at(i), text: 'message ' + i + ' from the person', delivery: { state: 'placed' } } : { from: 'april', at: at(i), text: 'reply ' + i + ' from the agent' })), olderCount: 0, presence: 'on', asking: false };

async function open(browser, eng, w, h, theme, touch, extra) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, colorScheme: theme, hasTouch: touch, isMobile: touch && eng === 'chromium' });
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(e.message));
  await page.addInitScript(() => {
    const enc = (o) => new Response(JSON.stringify(o), { status: 200, headers: { 'content-type': 'application/json' } });
    window.setInterval = () => 0;
    window.fetch = async (url) => { const u = String(url); if (u.includes('/thread')) return enc(window.__fx); if (u.includes('avatar')) return new Response('', { status: 404 }); return enc({}); };
  });
  await page.goto(PAGE);
  await page.evaluate(([f, extra]) => {
    window.__fx = f;
    if (extra && extra.swarm) SWARMS_ON = true;
    const fr = document.getElementById('firstrun'); if (fr) fr.hidden = true;
    document.querySelectorAll('body > *').forEach((el) => { el.inert = false; });
    LAST = [Object.assign({ sessionName: 'april', name: 'April', role: 'Researcher', status: 'working', isNamedOurs: true, nameDerived: true }, extra || {})];
    openDetail('april', 'talk');
  }, [FX, extra || null]);
  await page.evaluate(() => paintTalk('april', 'April'));
  await page.waitForTimeout(300);
  return { ctx, page, errs };
}

/* Runs in the page: what a person sees without scrolling. */
function measure() {
  const vis = window.visualViewport ? window.visualViewport.height : innerHeight;
  const R = (s) => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, h: r.height, shown: r.height > 0 && getComputedStyle(e).display !== 'none' }; };
  const t = R('#d-dmthread');
  const shownThread = t ? Math.max(0, Math.min(t.bottom, vis) - Math.max(t.top, 0)) : 0;
  const say = R('#d-say'); const send = R('#d-send'); const prof = R('#d-nav [data-go=profile]');
  return {
    vis: Math.round(vis), docH: document.documentElement.scrollHeight, docW: document.documentElement.scrollWidth, vw: document.documentElement.clientWidth,
    shownThread: Math.round(shownThread),
    composer: !!(say && send && say.shown && say.bottom <= vis + 0.5 && send.bottom <= vis + 0.5 && say.top >= 0),
    profile: prof ? { onScreen: prof.shown && prof.top >= 0 && prof.bottom <= vis + 0.5, h: Math.round(prof.h) } : null,
    back: !!(R('#panel-detail > .back') || {}).shown, search: !!(R('#d-talk-search-wrap') || {}).shown, mute: !!(R('#d-mute') || {}).shown, avatar: !!(R('.dhead .dav-wrap') || {}).shown,
    // The conversation's heading stays in the tree for screen readers (visually hidden on a phone), whatever the search box does.
    heading: (() => { const e = document.getElementById('d-talk-label'); return !!e && getComputedStyle(e).display !== 'none' && getComputedStyle(e.parentElement).display !== 'none'; })(),
    /* kosmos#5388: the empty lost-link follow-up line is in the accessibility tree (not display:none) and OUT of the
       flow (not a flex item, so its parent's gap is not charged for it). */
    linkMsg: (() => { const e = document.getElementById('d-linklost-msg'); if (!e) return null; const cs = getComputedStyle(e);
      return { empty: e.textContent === '', display: cs.display, position: cs.position }; })(),
  };
}

(async () => {
  for (const eng of (process.env.ENGINES || 'chromium').split(',')) {
    const browser = await pw[eng].launch({ headless: process.env.HEADED !== '1' });
    try {
      for (const [w, h] of SIDEWAYS) for (const theme of ['light', 'dark']) {
        const t = `[${eng} ${w}x${h} sideways ${theme}]`;
        const { ctx, page, errs } = await open(browser, eng, w, h, theme, true);
        const m = await page.evaluate(measure);
        chk(m.docH <= m.vis + 1 && m.docW <= m.vw, `${t} the page does not scroll, down or sideways`, JSON.stringify({ docH: m.docH, vis: m.vis, docW: m.docW, vw: m.vw }));
        chk(m.shownThread >= MIN_THREAD_PX, `${t} at least ${MIN_THREAD_PX}px of the conversation is on screen`, `shown=${m.shownThread}`);
        chk(!!m.linkMsg && m.linkMsg.empty && m.linkMsg.display !== 'none' && m.linkMsg.position === 'absolute',
          `${t} #5388 the empty lost-link line is not display:none (kept for screen readers) and is out of the flow (no gap charged)`, JSON.stringify(m.linkMsg));
        chk(m.composer, `${t} the message box and Post are on screen`, JSON.stringify(m));
        chk(m.profile && m.profile.onScreen && m.profile.h >= MIN_TAP_PX, `${t} the Profile tab is on screen and a ${MIN_TAP_PX}px target`, JSON.stringify(m.profile));
        chk(!m.search && m.heading, `${t} an empty search box steps aside, and the conversation keeps its heading for screen readers`, JSON.stringify({ search: m.search, heading: m.heading }));
        chk(!m.mute, `${t} the mute bell steps aside with the empty search (kosmos#11485)`, JSON.stringify({ mute: m.mute }));
        // The two other rules this block exists for, asserted directly (review round 2): the room is not left to the thread count alone.
        chk(!m.back && !m.avatar, `${t} the All agents link and the header avatar step aside`, JSON.stringify({ back: m.back, avatar: m.avatar }));
        if (w === 640 && theme === 'light') {
          /* A crowded header (review round 1): a swarm agent whose sign-in stopped, with Sign in again pinned. Since
             #4433 its controls are in the Swarm Settings view, not the header. The message box must still be on screen. */
          const s2 = await open(browser, eng, w, h, theme, true, { state: 'auth_failed', swarm: { active: true } });
          const m2 = await s2.page.evaluate(measure);
          const re = await s2.page.evaluate(() => { const e = document.getElementById('d-reauth'); const sw = document.getElementById('d-nav-swarm');
            return !!e && !e.hidden && e.getBoundingClientRect().height > 0 && !!sw && !sw.hidden && !document.querySelector('.dhead #d-swarm-panel, .dhead .swcard'); });
          chk(re && m2.composer && m2.docH <= m2.vis + 1 && s2.errs.length === 0, `${t} a swarm agent whose sign-in stopped: Sign in again and the Swarm Settings box show, no swarm control is in the header, and the message box stays on screen`, JSON.stringify({ reauthAndSwarm: re, composer: m2.composer, docH: m2.docH, vis: m2.vis, errs: s2.errs }));
          await s2.ctx.close();
        }
        if (w === 640) {
          /* A search that is filtering the conversation must stay on screen with its clear button: turning the
             phone must not leave a hidden filter (review round 1). */
          await page.evaluate(() => { const s = document.getElementById('d-talk-search'); s.value = 'reply'; s.dispatchEvent(new Event('input', { bubbles: true })); s.blur(); });
          await page.waitForTimeout(150);
          const f = await page.evaluate(measure);
          chk(f.mute, `${t} the mute bell comes back while a search is filtering the chat (kosmos#11485)`, JSON.stringify({ mute: f.mute }));
          chk(f.search && f.composer, `${t} a search that is filtering the chat stays on screen, and so does the message box`, JSON.stringify({ search: f.search, composer: f.composer, shownThread: f.shownThread }));
        }
        chk(errs.length === 0, `${t} no page errors`, errs.join(' | '));
        await ctx.close();
      }
      for (const [w, h] of WIDE_SIDEWAYS) for (const theme of ['light', 'dark']) {
        const t = `[${eng} ${w}x${h} sideways, side-by-side layout ${theme}]`;
        const { ctx, page, errs } = await open(browser, eng, w, h, theme, true);
        const m = await page.evaluate(measure);
        chk(m.docH <= m.vis + 1 && m.docW <= m.vw, `${t} the page does not scroll, down or sideways`, JSON.stringify({ docH: m.docH, vis: m.vis, docW: m.docW, vw: m.vw }));
        chk(m.shownThread >= MIN_THREAD_PX, `${t} at least ${MIN_THREAD_PX}px of the conversation is on screen`, `shown=${m.shownThread}`);
        chk(!!m.linkMsg && m.linkMsg.empty && m.linkMsg.display !== 'none' && m.linkMsg.position === 'absolute',
          `${t} #5388 the empty lost-link line is not display:none (kept for screen readers) and is out of the flow (no gap charged)`, JSON.stringify(m.linkMsg));
        chk(m.composer, `${t} the message box and Post are on screen`, JSON.stringify(m));
        chk(errs.length === 0, `${t} no page errors`, errs.join(' | '));
        await ctx.close();
      }
      for (const [w, h] of PORTRAIT) {
        const t = `[${eng} ${w}x${h} portrait]`;
        const { ctx, page, errs } = await open(browser, eng, w, h, 'light', true);
        const m = await page.evaluate(measure);
        chk(m.back && m.search && m.avatar && m.composer && m.docH <= m.vis + 1, `${t} unchanged: the All agents link, the search row and the avatar show, the composer is on screen, no page scroll`, JSON.stringify(m));
        chk(errs.length === 0, `${t} no page errors`, errs.join(' | '));
        await ctx.close();
      }
      {
        const t = `[${eng} 800x400 mouse]`;
        const { ctx, page, errs } = await open(browser, eng, 800, 400, 'light', false);
        const m = await page.evaluate(measure);
        chk(!m.back && await page.isVisible('#d-rail-back') && m.search && m.avatar, `${t} a short wide window with a mouse does not get the sideways rules (its All agents link is the icon rail's, #9499)`, JSON.stringify({ back: m.back, search: m.search, avatar: m.avatar }));
        chk(errs.length === 0, `${t} no page errors`, errs.join(' | '));
        await ctx.close();
      }
    } finally {
      await browser.close();
    }
  }
  const EXPECTED_PER_ENGINE = 93;   // 8 sideways runs x 9 (#11485: +1 the bell steps aside), 2 of them (640x360) +2 active search (+1 the bell comes back), 1 (640x360 light) +1 signed-out swarm, 2 wide-sideways runs x 5, 2 portrait x 2, 1 mouse run x 2 (#5388: +1 per sideways and wide run)
  const want = EXPECTED_PER_ENGINE * (process.env.ENGINES || 'chromium').split(',').length;
  if (RAN !== want) { console.log(`FAIL  ran ${RAN} checks, expected ${want}`); fail.push('check count'); }
  console.log(fail.length ? `\n${fail.length} FAILED` : `\nALL PASS (${RAN} checks)`);
  process.exit(fail.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
