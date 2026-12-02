// Browser-check-surface: drail-head drail-back drail-open d-rail-fold d-rail-back d-rail-files
'use strict';

/**
 * kosmos#9499: the agent page's panel at narrow widths. The real web/index.html with its API stubbed, a conversation open:
 *   R1  at 880, 760 and 660 wide the panel is a thin rail BESIDE the conversation, which keeps the height, composer in view;
 *   R2  every rail control is there, 40 px or more, in view, and has a name;
 *   R3  the chevron opens the panel OVER the conversation (which does not move); Escape, the chevron and a press on the
 *       conversation close it, and the keyboard is back on the chevron after Escape;
 *   R4  Profile from the rail opens Profile and closes the panel; Files and Back press the page's own controls;
 *   R5  a short window scrolls the rail and squashes nothing;
 *   R7  what the rail hides is pointed at, every way out closes the panel, Back says where it goes, the ring fits, Settings is unchanged;
 *   R6  CONTROLS: at 1400, 1000 and 500 wide (500 a touch phone), and on a phone turned sideways, there is no rail.
 *   R8  kosmos#9608: at 500 wide with a mouse (a narrow desktop window) the rail stays.
 * ENGINES=chromium,webkit adds WebKit. SHOTS=<dir> writes pictures.
 *
 *   ENGINES=chromium,webkit HEADED=0 NODE_PATH="$HOME/work/pw-runtime/node_modules" node docs/browser-checks/render-agent-rail-9499.js
 */
const path = require('node:path');
const pw = require('playwright');

const ENGINES = (process.env.ENGINES || 'chromium').split(',').map((s) => s.trim()).filter(Boolean);
if (!ENGINES.length || !ENGINES.every((e) => ['chromium', 'webkit'].includes(e))) { console.log('FAIL  render-agent-rail-9499: ENGINES names an unknown engine'); process.exit(1); }
const URL_ = 'file://' + path.join(__dirname, '..', '..', 'web', 'index.html');
let failed = 0; let passed = 0;
const say = (ok, what, extra) => { if (ok) passed++; else failed++; console.log((ok ? 'PASS  ' : 'FAIL  ') + what + (extra ? '  ' + extra : '')); };

async function open(browser, opts, look) {
  const ctx = await browser.newContext(opts); const page = await ctx.newPage();
  await page.addInitScript(() => {
    window.setInterval = () => 0;
    const enc = (o) => new Response(JSON.stringify(o), { status: 200, headers: { 'content-type': 'application/json' } });
    window.fetch = async (u) => (String(u).includes('/thread') ? enc(window.__fx) : enc({ agents: [] }));
  });
  await page.goto(URL_);
  if (look) await page.evaluate(() => { document.documentElement.setAttribute('data-look', 'new'); });
  const msgs = [];
  for (let i = 1; i <= 24; i++) { const at = new Date(Date.parse('2026-09-29T14:00:00Z') + i * 60000).toISOString(); msgs.push(i % 3 ? { from: 'sample', at, text: 'A message from the agent, number ' + i + ', long enough to wrap in a narrow window.' } : { at, text: 'A message of mine, number ' + i + '.', delivery: { state: 'placed', paneState: 'idle' } }); }
  await page.evaluate((m) => {
    window.__fx = { messages: m, olderCount: 0 }; CURRENT = { sessionName: 'sample', name: 'Sample' }; LAST = [{ sessionName: 'sample', name: 'Sample', state: 'idle' }];
    for (const e of document.querySelectorAll('body > *')) { e.inert = false; if (e.id !== 'panel-detail' && !e.classList.contains('apphead') && !/SCRIPT|STYLE/.test(e.tagName)) e.style.display = 'none'; }
    document.getElementById('panel-detail').hidden = false; document.getElementById('d-name').textContent = 'Sample'; document.getElementById('d-files').hidden = false;
  }, msgs);
  await page.evaluate(() => paintTalk('sample', 'Sample')); await page.waitForTimeout(500);
  return { ctx, page };
}
const look = (page) => page.evaluate(() => {
  const r = (sel) => { const e = document.querySelector(sel); if (!e) return null; const q = e.getBoundingClientRect(); return q.width && q.height ? { l: q.left, t: q.top, r: q.right, b: q.bottom, w: q.width, h: q.height } : null; };
  const fold = document.getElementById('d-rail-fold');
  return { left: r('#panel-detail .dleft'), talk: r('#d-talk-box'), say: r('#d-say'), fold: r('#d-rail-fold'), back: r('#d-rail-back'), files: r('#d-rail-files'), vh: innerHeight, vw: innerWidth,
    open: document.getElementById('panel-detail').classList.contains('drail-open'), expanded: fold && fold.getAttribute('aria-expanded'), focus: document.activeElement && document.activeElement.id };
});
const settle = (page) => page.waitForTimeout(200);

async function runOn(engine) {
  const browser = await pw[engine].launch({ headless: process.env.HEADED === '0' });
  try {
    for (const w of [880, 760, 660]) {
      const tag = engine + ' ' + w; const { ctx, page } = await open(browser, { viewport: { width: w, height: 720 } });
      const m = await look(page);
      say(!!(m.left && m.talk) && m.left.w <= 64 && m.talk.l >= m.left.r && Math.abs(m.talk.r - m.vw) < 1 && Math.abs(m.talk.t - m.left.t) < 60 && m.talk.b <= m.vh + 1 && m.talk.h > m.vh * 0.75 && !!m.say && m.say.b <= m.vh, tag + ' R1 a thin rail beside a full-height conversation, composer in view', JSON.stringify(m));
      const ctl = await page.evaluate(() => [...document.querySelectorAll('#d-rail-back, #d-rail-fold, #d-rail-files, #d-nav button')].filter((b) => !b.hidden).map((b) => { const q = b.getBoundingClientRect(); return { n: (b.getAttribute('aria-label') || [...b.querySelectorAll('.dnav-lab')].filter((x) => getComputedStyle(x).display !== 'none').map((x) => x.textContent).join('')).trim(), tip: b.title, w: Math.round(q.width), h: Math.round(q.height), in: q.left >= 0 && q.top >= 0 && q.bottom <= innerHeight && q.right <= 100 }; }));
      say(ctl.length === 6 && ctl.every((c) => c.n && c.tip && c.w >= 40 && c.h >= 40 && c.in), tag + ' R2 six controls, each named, 40 px or more and in the rail', JSON.stringify(ctl));
      if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, engine + '-' + w + '.png') });
      if (!m.fold) { say(false, tag + ' R3 R4 there is a chevron to press'); await ctx.close(); continue; }
      await page.click('#d-rail-fold'); await settle(page); const o = await look(page);
      say(o.open && o.expanded === 'true' && o.left.w >= 240 && o.left.r > o.talk.l + 100 && Math.abs(o.talk.l - m.talk.l) < 1 && Math.abs(o.talk.w - m.talk.w) < 1 && Math.abs(o.talk.h - m.talk.h) < 1, tag + ' R3 the chevron opens the panel over a conversation that does not move', JSON.stringify(o));
      const top = await page.evaluate(() => { const q = document.querySelector('#panel-detail .dleft').getBoundingClientRect(); const e = document.elementFromPoint(q.right - 30, q.top + 200); return !!(e && e.closest('.dleft')); });
      say(top, tag + ' R3 the open panel is on top');
      if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, engine + '-' + w + '-open.png') });
      await page.focus('#d-nav [data-go="model"]');   // away from the chevron, or the focus coming back proves nothing
      await page.keyboard.press('Escape'); await settle(page); const e1 = await look(page);
      say(!e1.open && e1.expanded === 'false' && e1.focus === 'd-rail-fold', tag + ' R3 Escape closes it, the keyboard on the chevron', JSON.stringify({ open: e1.open, f: e1.focus }));
      await page.click('#d-rail-fold'); await settle(page); await page.click('#d-rail-fold'); await settle(page);
      say(!(await look(page)).open, tag + ' R3 the chevron closes it');
      await page.click('#d-rail-fold'); await settle(page); await page.mouse.click(m.talk.r - 40, m.talk.t + m.talk.h / 2); await settle(page);
      say(!(await look(page)).open, tag + ' R3 a press on the conversation closes it');
      await page.evaluate(() => { window.__hit = []; document.getElementById('d-files-all').click = () => window.__hit.push('files'); document.getElementById('detail-back').click = () => window.__hit.push('back'); });
      await page.click('#d-rail-files'); await page.click('#d-rail-back'); const hit = await page.evaluate(() => window.__hit.join());
      say(hit === 'files,back', tag + ' R4 Files and Back press the page\'s own controls', hit);
      await page.click('#d-rail-fold'); await settle(page); await page.click('#d-nav [data-go="profile"]'); await settle(page);
      const p = await page.evaluate(() => ({ shown: !document.getElementById('d-sec-profile').hidden, talk: !document.getElementById('d-sec-talk').hidden, open: document.getElementById('panel-detail').classList.contains('drail-open'), l: document.querySelector('#panel-detail .dleft').getBoundingClientRect().right, s: document.querySelector('#panel-detail .dsecs').getBoundingClientRect().left }));
      say(p.shown && !p.talk && !p.open && p.s >= p.l, tag + ' R4 Profile opens beside the rail and the panel closes', JSON.stringify(p));
      if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, engine + '-' + w + '-profile.png') });
      await ctx.close();
    }
    { const { ctx, page } = await open(browser, { viewport: { width: 760, height: 720 } }); const tag = engine;
      const fold = () => page.evaluate(() => { const b = document.getElementById('d-rail-fold'); return b ? { needs: b.classList.contains('needs'), dot: getComputedStyle(b, '::after').content !== 'none', say: b.getAttribute('aria-label') } : {}; });
      const quiet = await fold(); await page.evaluate(() => { document.getElementById('d-reauth').hidden = false; document.getElementById('d-state').textContent = 'Signed out'; }); await settle(page); const asks = await fold();
      say(quiet.needs === false && !quiet.dot && asks.needs && asks.dot && /Sample/.test(asks.say) && /Signed out/.test(asks.say) && /needs you/.test(asks.say), tag + ' R7 a hidden Sign in again puts a dot on the chevron, whose name says whose panel and what state', JSON.stringify({ quiet, asks }));
      if (quiet.say) { await page.click('#d-rail-fold'); await settle(page); }
      say(await page.evaluate(() => { const q = document.getElementById('d-reauth').getBoundingClientRect(); const h = document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2); return q.width > 0 && !!h && h.id === 'd-reauth'; }), tag + ' R7 and Sign in again is there to press in the open panel');
      if (quiet.say) { await page.mouse.click(300, 20); await settle(page); } say(!(await look(page)).open, tag + ' R7 a press on the header closes the panel');
      if (quiet.say) { await page.click('#d-rail-fold'); await settle(page); await page.focus('#d-say'); await settle(page); } say(!(await look(page)).open && !!quiet.say, tag + ' R7 the keyboard reaching the conversation closes the panel');
      if (quiet.say) { await page.click('#d-rail-fold'); await settle(page); await page.evaluate(() => { document.getElementById('panel-detail').hidden = true; }); await settle(page); await page.evaluate(() => { document.getElementById('panel-detail').hidden = false; }); await settle(page); } say(!(await look(page)).open && !!quiet.say, tag + ' R7 leaving the page closes the panel');
      if (quiet.say) { for (const [what, go] of [['View All', () => page.evaluate(() => document.getElementById('d-files-all').dispatchEvent(new MouseEvent('click')))], ['Sign in again', () => page.evaluate(() => document.getElementById('d-reauth').dispatchEvent(new MouseEvent('click')))], ['another agent', () => page.evaluate(() => { try { openDetail('other'); } catch { /* a stubbed page has no such agent; the close comes first */ } })]]) {
        await page.evaluate(() => { document.getElementById('panel-detail').hidden = false; }); await settle(page); await page.evaluate(() => drailSet(true, false)); const was = (await look(page)).open; await go(); const now = (await look(page)).open;
        say(was && !now, tag + ' R7 ' + what + ' closes the panel', JSON.stringify({ was, now })); } }
      const st = await page.evaluate(() => { drailSet(false, false); document.getElementById('panel-detail').hidden = false; const e = document.getElementById('d-state'); e.hidden = false; const q = e.getBoundingClientRect(); return { w: q.width, h: q.height, l: q.left, r: q.right, t: e.textContent }; });
      say(st.w > 0 && st.h > 0 && st.l >= 0 && st.r <= 100, tag + ' R7 the state is on screen in the rail', JSON.stringify(st));
      const back = await page.evaluate(() => { DETAIL_FROM_PROJECT = 'p1'; PROJECTS = [{ id: 'p1', name: 'Garden' }]; detailBackPaint(); const a = (document.getElementById('d-rail-back') || { getAttribute() {} }).getAttribute('aria-label'); DETAIL_FROM_PROJECT = null; detailBackPaint(); return [a, (document.getElementById('d-rail-back') || { getAttribute() {} }).getAttribute('aria-label')].join(); });
      say(back === 'Garden,All agents', tag + ' R7 the rail\'s Back names where it goes', back);
      const ring = await page.evaluate(() => { const e = document.getElementById('d-ring'); e.innerHTML = '<svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="46"/></svg>'; const q = e.getBoundingClientRect(); const l = document.querySelector('#panel-detail .dleft'); const n = document.querySelector('#d-nav button').getBoundingClientRect(); return { w: q.width, b: q.bottom, nav: n.top, over: l.scrollWidth - l.clientWidth }; });
      say(ring.w > 40 && ring.w <= 56 && ring.b <= ring.nav && ring.over <= 0, tag + ' R7 the memory ring fits the small avatar', JSON.stringify(ring));
      const rows = await page.evaluate(() => { const n = document.getElementById('s-nav'); for (let e = n; e && e !== document.body; e = e.parentElement) { e.hidden = false; e.style.display = e === n ? '' : 'block'; } return { dir: getComputedStyle(n).flexDirection, wrap: getComputedStyle(n).flexWrap }; });
      say(rows.dir === 'row' && rows.wrap === 'wrap', tag + ' R7 CONTROL: Settings\' own list still wraps in rows', JSON.stringify(rows)); await ctx.close(); }
    { const { ctx, page } = await open(browser, { viewport: { width: 760, height: 360 } });
      const s = await page.evaluate(() => { const l = document.querySelector('#panel-detail .dleft'); return { sizes: [...document.querySelectorAll('#d-rail-back, #d-rail-fold, #d-rail-files, #d-nav button')].filter((b) => !b.hidden).map((b) => Math.round(b.getBoundingClientRect().height)), scrolls: l.scrollHeight > l.clientHeight + 1, y: getComputedStyle(l).overflowY }; });
      say(s.sizes.length === 6 && s.sizes.every((h) => h >= 40) && s.scrolls && s.y === 'auto', engine + ' R5 a short window scrolls the rail and squashes nothing', JSON.stringify(s)); await ctx.close(); }
    for (const nl of [false, true]) { const { ctx, page } = await open(browser, { viewport: { width: 760, height: 720 }, colorScheme: 'dark' }, nl); const t2 = engine + (nl ? ' new look' : ' dark');
      const m = await look(page); const pad = await page.evaluate(() => { const l = document.querySelector('#panel-detail .dleft'); const c = getComputedStyle(l); return { pl: c.paddingLeft, rad: c.borderTopLeftRadius, over: l.scrollWidth - l.clientWidth }; });
      const backs = await page.evaluate(() => ['d-rail-back', 'd-crumb-back'].filter((id) => { const q = document.getElementById(id).getBoundingClientRect(); return q.width > 0 && q.height > 0; }).join());
      say(backs === (nl ? 'd-crumb-back' : 'd-rail-back'), t2 + ' R7 one way back, not two', backs);
      say(!!m.left && m.left.w <= 64 && m.talk.l >= m.left.r && pad.pl === '0px' && pad.rad === '0px' && pad.over <= 0, t2 + ' R7 the rail is a rail', JSON.stringify({ m: m.left, pad }));
      if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, t2.replace(/ /g, '-') + '.png') });
      if (m.fold) { await page.click('#d-rail-fold'); await settle(page); const bg = await page.evaluate(() => getComputedStyle(document.querySelector('#panel-detail .dleft')).backgroundColor); say(!/rgba\(.*, 0\)|transparent/.test(bg), t2 + ' R7 the open panel is opaque', bg); if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, t2.replace(/ /g, '-') + '-open.png') }); }
      await ctx.close(); }
    // kosmos#9608 2b: a phone is narrow AND touch, so the 500 px control is a touch phone (no rail); the same width with a
    // mouse is a narrow desktop window and keeps the rail (R8).
    for (const w of [1400, 1000, 500]) { const { ctx, page } = await open(browser, { viewport: { width: w, height: 720 }, hasTouch: w <= 640 }); const m = await look(page); say(!!m.left && m.left.w > 100 && !m.fold && !m.back && !m.files, engine + ' ' + w + ' R6 CONTROL: no rail', JSON.stringify(m)); await ctx.close(); }
    { const { ctx, page } = await open(browser, { viewport: { width: 500, height: 720 } }); const m = await look(page); say(!!m.left && m.left.w <= 100, engine + ' 500 R8 kosmos#9608: a narrow window with a mouse keeps the rail', JSON.stringify(m)); await ctx.close(); }
    { const { ctx, page } = await open(browser, { viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });
      const mq = await page.evaluate(() => matchMedia('(hover: none) and (orientation: landscape) and (max-height: 30rem) and (max-width: 56rem)').matches); const m = await look(page);
      if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, engine + '-sideways.png') });
      say(mq, engine + ' R6 the sideways phone is one to the page (or the next line proves nothing)');
      say(!!m.left && m.left.w > 100 && !m.fold && !m.back && !m.files, engine + ' R6 CONTROL: a phone turned sideways has no rail', JSON.stringify(m)); await ctx.close(); }
  } finally { await browser.close(); }
}
(async () => { for (const e of ENGINES) await runOn(e); console.log(failed ? `\n${failed} failed, ${passed} passed` : `\nall passed (${passed})`); process.exit(failed ? 1 : 0); })().catch((e) => { console.log('FAIL  render-agent-rail-9499: ' + (e && e.message)); process.exit(1); });
