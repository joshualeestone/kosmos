// Browser-check-surface: d-talk-box
'use strict';

/**
 * The Talk dialog box fills to the bottom of the window (#2622 part 2).
 *
 * Josh, product review: "the dialog box should fill the bottom of the screen
 * 100%, all the way down. Regardless of where the window's bottom edge is
 * dragged, the dialog box should stay 100% tall and fill that space (right now
 * it's a big empty gap)."
 *
 * This is the Talk-box analog of #2012 (which fixed WIDTH + the Terminal
 * #d-window, never the Talk #d-talk-box). A flex chain runs down to #d-dmthread with the
 * thread's own `max-height: 15rem` cap lifted. The height comes per layout: wide, the body is a
 * viewport-tall flex column and the panel fills what is left (#3497); narrow, the page scrolls and
 * #d-talk-box is its own window-tall block (talk-narrow-fill).
 *
 * 🛑 THE FILL ASSERTIONS ARE CONTROLS, not bare reads. Each would FAIL on the
 * pre-change build: #d-talk-box was content-height (~short), so on a tall window
 * its bottom sat far above the viewport bottom (the "big empty gap"). "bottom
 * within TOL of the viewport bottom, at TWO window heights" is the control.
 *
 * #3497 (Josh 2026-09-23): in the wide layout the box also meets the header rule and the
 * right edge, and the composer's bottom margin equals its side margins (A1b-A1g), including
 * when the header grows taller (A1f) and without moving the identity column (A1g).
 *
 * #3497 gutter (0.6.91 QA): A1l-A1q and A1s-A1u cover dropping the #1309 scrollbar gutter in wide Talk and
 * padding wide headers by the measured scrollbar width. A1n launches its own Chromium (without
 * --hide-scrollbars) and WebKit, so running this by hand needs both Playwright browsers.
 *
 * Scoping guard (A6): a non-Talk section (Model) must NOT be forced tall -- the
 * fill is :has()-gated to the Talk section only.
 *
 *   node docs/browser-checks/render-talk-fill-2622.js            # headed
 *   HEADED=0 node docs/browser-checks/render-talk-fill-2622.js   # headless
 *   NODE_PATH=~/work/pw-runtime/node_modules HEADED=0 node docs/browser-checks/render-talk-fill-2622.js
 */
// #3675: never read the host Mac's real accounts. This screen is measured with a connected
// subscription (without one the "cannot reach a Claude subscription" bar takes 45px under the
// Talk box), which it used to borrow from the host; it now plants the fixture one.
require('./lib-sandbox-home.js').plantSubscribedClaude();
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOTS = [];
const mkroot = (tag) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-tf-' + tag)); ROOTS.push(d); return d; };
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

// A1/A2 are the loose pre-#3497 controls (the box within TOL of the viewport bottom);
// A1b is the tight one (flush within 1px). Pre-change the gap was many hundreds of px, so TOL discriminates.
const TOL = 130;

const fail = [];
function chk(ok, label, extra) {
  console.log((ok ? 'PASS  ' : 'FAIL  ') + label + (extra ? '  ' + extra : ''));
  if (!ok) fail.push(label);
}

// Measure the Talk box / composer / thread geometry after scrolling to top.
async function measure(page) {
  return page.evaluate(() => {
    window.scrollTo(0, 0);
    const box = document.getElementById('d-talk-box');
    const panel = document.getElementById('panel-detail');
    const thread = document.getElementById('d-dmthread');
    const composer = document.querySelector('#d-talk-box .dmbar.composerbox');
    const back = document.getElementById('detail-back');
    const br = box.getBoundingClientRect();
    const pr = panel.getBoundingClientRect();
    const cr = composer ? composer.getBoundingClientRect() : null;
    return {
      innerHeight: window.innerHeight,
      panelTop: Math.round(pr.top),
      panelBottom: Math.round(pr.bottom),
      panelWidth: Math.round(pr.width),
      backWidth: back ? Math.round(back.getBoundingClientRect().width) : null,
      boxTop: Math.round(br.top),
      boxLeft: Math.round(br.left),
      boxRight: Math.round(br.right),
      viewW: window.innerWidth, // the WINDOW edge: html's clientWidth hides a reserved scrollbar gutter
      headBottom: Math.round(document.querySelector('.apphead').getBoundingClientRect().bottom),
      backRight: back ? Math.round(back.getBoundingClientRect().right) : null,
      backBottom: back ? Math.round(back.getBoundingClientRect().bottom) : null,
      identTop: (() => { const f = document.querySelector('#panel-detail .dleft > .dhead');   // by name: the icon rail's header is the first child now, and is not drawn here (#9499)
      return f ? Math.round(f.getBoundingClientRect().top) : null; })(),
      composerLeft: cr ? Math.round(cr.left) : null,
      composerRight: cr ? Math.round(cr.right) : null,
      boxBottom: Math.round(br.bottom),
      gapBelowBox: Math.round(window.innerHeight - br.bottom),
      composerBottom: cr ? Math.round(cr.bottom) : null,
      composerTop: cr ? Math.round(cr.top) : null,
      threadScrollH: thread.scrollHeight,
      threadClientH: thread.clientHeight,
      docScrollH: document.documentElement.scrollHeight,
    };
  });
}

(async () => {
  fleet.install([
    fleet.agent('beatrix', { state: 'idle', displayName: 'Beatrix', role: 'Collections Coordinator' }),
  ]);

  const server = await srv.start(0);
  const URL = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ headless: process.env.HEADED === '0' });
  try {
    const page = await browser.newPage({ viewport: { width: 1400, height: 1100 } });
    const errs = [];
    page.on('pageerror', (e) => errs.push(e.message));
    await page.goto(URL, { waitUntil: 'networkidle' });
    if (await page.$('#firstrun:not([hidden])')) { await page.keyboard.press('Escape'); await page.waitForTimeout(400); }
    await page.waitForSelector('[data-agent="beatrix"]', { timeout: 8000 });
    // Header positions and gutter on the board, before opening the agent (A1m compares Model to it).
    const headPos = () => page.evaluate(() => {
      const r = document.querySelector('.apphead .headright').getBoundingClientRect();
      const t = document.getElementById('tabs').getBoundingClientRect();
      return { headRight: Math.round(r.right), tabsLeft: Math.round(t.left),
        gutter: getComputedStyle(document.documentElement).scrollbarGutter,
        sbw: getComputedStyle(document.documentElement).getPropertyValue('--scrollbar-width').trim(),
        padRight: getComputedStyle(document.querySelector('.apphead')).paddingRight };
    });
    const boardHead = await headPos();
    await page.click('[data-agent="beatrix"]');
    await page.waitForSelector('#panel-detail:not([hidden])');
    await page.waitForTimeout(300);

    // Fill the thread with enough rows that, capped, it would want to scroll.
    await page.evaluate(() => {
      const t = document.getElementById('d-dmthread');
      for (let i = 0; i < 40; i++) {
        const row = document.createElement('div');
        row.className = 'dm' + (i % 2 ? ' mine' : '');
        row.innerHTML = '<div class="msg-b">Fixture message line ' + i + ' for the fill check.</div>';
        t.appendChild(row);
      }
    });
    await page.waitForTimeout(150);

    // --- Tall window (1100) ---
    const tall = await measure(page);
    console.log('MEASURE tall(1100): ' + JSON.stringify(tall));
    chk(tall.boxBottom > tall.innerHeight - TOL,
      'A1 tall window: the Talk box fills to near the viewport bottom (control: pre-change it sat far above)',
      'boxBottom=' + tall.boxBottom + ' innerHeight=' + tall.innerHeight + ' gap=' + tall.gapBelowBox);
    // #3497: the wide layout fills to three edges and the composer's bottom margin equals its
    // side margins. Control: on the pre-#3497 page the box sat 53px below the header, 24px
    // short of the right edge and 64px above the bottom, and the composer's bottom gap was 42
    // against 24 at the sides, so A1b and A1c red there. A1d and A1e guard what the fill could
    // break (a page scroll; the absolutely placed back link overlapping the identity block).
    const edges = (m, tag) => {
      chk(Math.abs(m.boxTop - m.headBottom) <= 1 && Math.abs(m.boxRight - m.viewW) <= 1 && Math.abs(m.boxBottom - m.innerHeight) <= 1,
        'A1b ' + tag + ': the Talk box meets the header rule, the right edge and the bottom edge',
        'boxTop=' + m.boxTop + ' headBottom=' + m.headBottom + ' boxRight=' + m.boxRight + ' viewW=' + m.viewW + ' boxBottom=' + m.boxBottom + ' innerHeight=' + m.innerHeight);
      const gl = m.composerLeft - m.boxLeft, gr = m.boxRight - m.composerRight, gb = m.boxBottom - m.composerBottom;
      chk(m.composerBottom !== null && Math.abs(gb - gl) <= 2 && Math.abs(gb - gr) <= 2,
        'A1c ' + tag + ': the composer bottom margin equals its left and right margins',
        'left=' + gl + ' right=' + gr + ' bottom=' + gb);
      chk(m.docScrollH <= m.innerHeight + 1,
        'A1d ' + tag + ': the filled page does not scroll', 'docScrollH=' + m.docScrollH + ' innerHeight=' + m.innerHeight);
      chk(m.backBottom !== null && m.identTop !== null && m.backBottom <= m.identTop,
        'A1e ' + tag + ': the back link does not overlap the identity block', 'backBottom=' + m.backBottom + ' identTop=' + m.identTop);
    };
    edges(tall, 'tall window');
    // A1m: the wide Talk view drops the #1309 scrollbar gutter (so the box can reach the window
    // edge on a Mac that shows scrollbars). A computed-style read, so it holds in any scrollbar
    // mode; A1b shows the result where the runner's scrollbars take width.
    const talkHead = await headPos();
    chk(talkHead.gutter === 'auto', 'A1m the wide Talk view drops the scrollbar gutter', JSON.stringify(talkHead));
    // A1g (checked at the Model visit below): the identity block sits at the same distance from the
    // header on Talk as on Model, so switching sections does not make it jump.
    const talkIdentFromHead = tall.identTop - tall.headBottom;
    // A1h retired with the corner build marker (#3641): there is no marker to keep clear of the box.
    // A1i: a phone-pairing card between the header and the panel is not covered by the box.
    const ask = await page.evaluate(() => {
      const a = document.getElementById('askcard'); if (!a) return null;
      const keep = a.innerHTML;
      a.hidden = false; a.textContent = 'Fixture pairing request';
      const r = a.getBoundingClientRect(), x = document.getElementById('d-talk-box').getBoundingClientRect();
      const out = { askBottom: Math.round(r.bottom), boxTop: Math.round(x.top), boxBottom: Math.round(x.bottom), innerHeight: window.innerHeight };
      a.innerHTML = keep; a.hidden = true; return out;
    });
    chk(ask !== null && ask.askBottom <= ask.boxTop && Math.abs(ask.boxBottom - ask.innerHeight) <= 1,
      'A1i a visible phone-pairing card is not covered, and the box still meets the bottom', JSON.stringify(ask));
    // A1j: the connection banner (#conn) sits ABOVE the panel since #3708 (at the top of every view,
    // it was below the panel before). It is not covered by the box, keeps a gap under the header, and
    // the box shrinks to make room: the box still meets the bottom, with no page scroll.
    const conn = await page.evaluate(() => {
      const c = document.getElementById('conn'); if (!c) return null;
      const keep = c.textContent; c.hidden = false; c.textContent = 'Fixture connection notice';
      const r = c.getBoundingClientRect(), x = document.getElementById('d-talk-box').getBoundingClientRect();
      const h = document.querySelector('.apphead').getBoundingClientRect();
      const out = { headBottom: Math.round(h.bottom), connTop: Math.round(r.top), connBottom: Math.round(r.bottom), boxTop: Math.round(x.top), boxBottom: Math.round(x.bottom), innerHeight: window.innerHeight, docScrollH: document.documentElement.scrollHeight };
      c.textContent = keep; c.hidden = true; return out;
    });
    chk(conn !== null && conn.connTop > conn.headBottom && conn.connBottom <= conn.boxTop && Math.abs(conn.boxBottom - conn.innerHeight) <= 1 && conn.docScrollH <= conn.innerHeight + 1,
      'A1j a connection notice above the panel is not covered, the box makes room and still meets the bottom, no page scroll', JSON.stringify(conn));
    // A1k: scrolling a tall identity column (#3385) never slides it under the back link.
    const scrolled = await page.evaluate(() => {
      const d = document.querySelector('#panel-detail .dleft'); const b = document.getElementById('detail-back');
      return { dleftTop: Math.round(d.getBoundingClientRect().top), backBottom: Math.round(b.getBoundingClientRect().bottom) };
    });
    chk(scrolled.dleftTop >= scrolled.backBottom,
      'A1k the identity column scroll box starts below the back link', JSON.stringify(scrolled));
    // A1l (kosmos#8303): the state most wide windows show, an agent opened from the board: no link, and the box still fills.
    const noLink = await page.evaluate(() => {
      const was = DETAIL_FROM_PROJECT;
      DETAIL_FROM_PROJECT = null; detailBackPaint(); paintMyAgents();
      const b = document.getElementById('d-talk-box').getBoundingClientRect();
      const d = document.querySelector('#panel-detail .dleft').getBoundingClientRect();
      const out = { back: getComputedStyle(document.getElementById('detail-back')).visibility === 'hidden' ? 'none' : getComputedStyle(document.getElementById('detail-back')).display, boxBottom: Math.round(b.bottom), innerHeight: window.innerHeight, docScrollH: document.scrollingElement.scrollHeight, dleftTop: Math.round(d.top), boxTop: Math.round(b.top), headBottom: Math.round(document.querySelector('.apphead').getBoundingClientRect().bottom) };
      DETAIL_FROM_PROJECT = was; detailBackPaint(); paintMyAgents();
      return out;
    });
    chk(noLink.back === 'none' && Math.abs(noLink.boxBottom - noLink.innerHeight) <= 1 && noLink.docScrollH <= noLink.innerHeight + 1 && noLink.dleftTop >= noLink.headBottom && noLink.boxTop >= noLink.headBottom,
      'A1l with no link the box still fills to the bottom and nothing sits under the header', JSON.stringify(noLink));
    // A1f: a TALLER header (a wrapped update notice, other fonts) must shrink the box, not push it
    // past the bottom. Control: a fixed-offset height would leave boxTop at the header but boxBottom
    // past innerHeight by the added 60px, and the page would scroll.
    await page.evaluate(() => { const h = document.querySelector('.apphead'); const x = document.createElement('div'); x.style.height = '60px'; h.appendChild(x); window.__tfTallNotice = x; });
    await page.waitForTimeout(150);
    const taller = await measure(page);
    edges(taller, 'taller header');
    await page.evaluate(() => { if (window.__tfTallNotice) window.__tfTallNotice.remove(); });
    await page.waitForTimeout(100);
    chk(tall.boxBottom < tall.innerHeight + 40,
      'A3 tall window: the box does not massively overshoot the viewport',
      'boxBottom=' + tall.boxBottom + ' innerHeight=' + tall.innerHeight);
    chk(tall.composerBottom !== null && tall.composerBottom > tall.innerHeight - 200 && tall.composerBottom <= tall.innerHeight + 5,
      'A4 tall window: the composer is pinned near the bottom of the window',
      'composerBottom=' + tall.composerBottom + ' innerHeight=' + tall.innerHeight);
    // A5 has two arms so it discriminates the CAP LIFT, not just "it scrolls": a thread
    // still capped at 15rem (~240px) would ALSO scroll on 40 rows, so scrollH>clientH alone
    // does not red on the pre-change page. threadClientH growing well past 240px on a tall
    // window is what the lifted cap buys (measured ~532 lifted vs <=240 capped), and it reds
    // on the pre-change page where the cap holds.
    chk(tall.threadScrollH > tall.threadClientH + 20,
      'A5a the thread scrolls INTERNALLY on a long conversation (own overflow)',
      'threadScrollH=' + tall.threadScrollH + ' threadClientH=' + tall.threadClientH);
    chk(tall.threadClientH > 240,
      'A5b the thread height grows well past the old 15rem (~240px) cap (control: capped stays <=240)',
      'threadClientH=' + tall.threadClientH);
    // A8: the flex column must not stretch the .back button to full width (its content would
    // then center). Control: pre-fix (align-items default stretch, no align-self) backWidth
    // equals panelWidth; the intrinsic button is a small fraction of the wide panel.
    chk(tall.backWidth !== null && tall.backWidth < tall.panelWidth * 0.6,
      'A8 the back button keeps its intrinsic left-aligned width (not stretched by the flex column)',
      'backWidth=' + tall.backWidth + ' panelWidth=' + tall.panelWidth);

    // --- Short window (700): fill must still hold when the edge is dragged up ---
    await page.setViewportSize({ width: 1400, height: 700 });
    await page.waitForTimeout(200);
    const short = await measure(page);
    console.log('MEASURE short(700): ' + JSON.stringify(short));
    chk(short.boxBottom > short.innerHeight - TOL,
      'A2 short window: the Talk box still fills to near the viewport bottom',
      'boxBottom=' + short.boxBottom + ' innerHeight=' + short.innerHeight + ' gap=' + short.gapBelowBox);
    edges(short, 'short window');
    // A1l: Josh's window size (0.6.91 QA, about 1000x660), where a reserved scrollbar gutter left a
    // 15px strip down the right edge (box right 985 in a 1000 window). A1b above now measures to
    // window.innerWidth, so it reds on that strip.
    await page.setViewportSize({ width: 1000, height: 660 });
    await page.waitForTimeout(200);
    edges(await measure(page), 'A1l Josh window 1000x660');

    // --- Narrow width (<=56rem): the identity block and nav stack above the Talk box, so the page
    // scrolls and the box is its own window-tall block; the header is not sticky in this view.
    // Control for A2b/A2d/A2e: with a window-tall PANEL (the #2622 fill) the box got the sliver left
    // under the nav: at 500x900, box 775-842 and composer 874-928, below the box and the window. ---
    // NARROW_MOUSE (kosmos#9783): no touch on purpose, the 56rem narrow layout; with touch the phone Talk block replaces it.
    await page.setViewportSize({ width: 500, height: 900 });
    await page.waitForTimeout(200);
    const narrowAt = (where) => page.evaluate((w) => {
      const box = document.getElementById('d-talk-box');
      if (w === 'end') box.scrollIntoView({ block: 'end' });
      else window.scrollTo(0, document.documentElement.scrollHeight);
      const b = box.getBoundingClientRect();
      const c = document.querySelector('#d-talk-box .dmbar.composerbox').getBoundingClientRect();
      const h = document.querySelector('.apphead').getBoundingClientRect();
      const out = { boxHeight: Math.round(b.height), boxTop: Math.round(b.top), boxBottom: Math.round(b.bottom),
        headBottom: Math.round(h.bottom), composerTop: Math.round(c.top), composerBottom: Math.round(c.bottom),
        innerHeight: window.innerHeight, gutter: getComputedStyle(document.documentElement).scrollbarGutter };
      window.scrollTo(0, 0);
      return out;
    }, where);
    const onScreen = (m) => m.boxTop >= Math.max(0, m.headBottom) && m.boxBottom <= m.innerHeight
      && m.composerTop >= m.boxTop && m.composerBottom <= m.boxBottom;
    const nEnd = await narrowAt('end');
    const nMax = await narrowAt('max');
    console.log('MEASURE narrow(500x900) end=' + JSON.stringify(nEnd) + ' max=' + JSON.stringify(nMax));
    chk(nEnd.boxHeight >= 320 && nEnd.boxHeight <= nEnd.innerHeight,
      'A2b narrow width: the Talk box is a usable, window-fitting height', JSON.stringify(nEnd));
    chk(onScreen(nEnd),
      'A2d narrow width: scrolled to the box, all of it (header row to composer) is on screen and uncovered', JSON.stringify(nEnd));
    chk(nEnd.gutter === 'stable', 'A1m scope: the narrow Talk view (which scrolls) keeps the scrollbar gutter', 'gutter=' + nEnd.gutter);
    chk(onScreen(nMax),
      'A2e narrow width: at the end of the page (where scrolling stops), the whole box is on screen and uncovered', JSON.stringify(nMax));
    // A2f: focusing the box (the app does, e.g. the paintTalk rescue) keeps its composer on screen.
    const nFocus = await page.evaluate(() => {
      window.scrollTo(0, 0);
      const box = document.getElementById('d-talk-box'); box.focus();
      const c = document.querySelector('#d-talk-box .dmbar.composerbox').getBoundingClientRect();
      const out = { composerBottom: Math.round(c.bottom), innerHeight: window.innerHeight };
      box.blur(); window.scrollTo(0, 0);
      return out;
    });
    chk(nFocus.composerBottom <= nFocus.innerHeight,
      'A2f narrow width: focusing the box keeps the composer on screen', JSON.stringify(nFocus));

    // --- A long THREAD in a SHORT window: the composer must stay reachable. This
    // guards a failure mode the FILL ITSELF introduces, NOT a pre-change control
    // (pre-change #d-talk-box had no constrained height, so it never overflowed and
    // the page scrolled): the fixed panel height can clip the non-thread children
    // once the thread grows, so the box's overflow-y:auto fallback must let them be
    // scrolled to. A9a first asserts the overflow was genuinely created (so A9b is
    // not vacuous), then A9b asserts the box scrolls and the composer is reachable;
    // toggling overflow-y off would red A9b, which is the within-fix control.
    // #3419: overflow used to be forced with the removed #d-qask-text/#d-qopts menu
    // box. A needs_you question is a thread bubble now, so the natural overflow
    // source is a long thread -- filled straight into #d-dmthread, measured inside
    // the poll interval so a repaint does not wipe it before the read. ---
    await page.setViewportSize({ width: 1400, height: 440 });
    await page.evaluate(() => {
      const thread = document.getElementById('d-dmthread');
      if (thread) {
        thread.innerHTML = Array.from({ length: 40 }, (_, i) =>
          '<div class="msg"><div class="msg-bd">a long enough message row number ' + i
          + ' to take a line or two of the thread box in a short window</div></div>').join('');
      }
    });
    await page.waitForTimeout(150);
    const qask = await page.evaluate(() => {
      window.scrollTo(0, 0);
      const box = document.getElementById('d-talk-box');
      const thread = document.getElementById('d-dmthread');
      const composer = document.querySelector('#d-talk-box .dmbar.composerbox');
      // #3419: the THREAD is the scroller now (it has overflow-y:auto and grows to
      // fill the flex chain), so a long thread overflows #d-dmthread, not the fixed
      // #d-talk-box. The invariant is that the thread absorbs it INTERNALLY while the
      // composer stays pinned within the box -- not that the box itself overflows.
      const threadOverflows = thread.scrollHeight > thread.clientHeight + 4;
      thread.scrollTop = thread.scrollHeight;         // scroll the thread to its foot
      const br = box.getBoundingClientRect();
      const cr = composer.getBoundingClientRect();
      return { threadOverflows, threadOverflowY: getComputedStyle(thread).overflowY, composerWithinBox: cr.bottom <= br.bottom + 4,
        docScrollH: document.documentElement.scrollHeight, innerHeight: window.innerHeight };
    });
    console.log('MEASURE thread-short(1400x440): ' + JSON.stringify(qask));
    chk(qask.threadOverflows === true,
      'A9a the long thread genuinely overflows the thread box (so A9b is not vacuous)',
      'threadOverflows=' + qask.threadOverflows + ' (thread scrollHeight > clientHeight)');
    chk(qask.threadOverflowY === 'auto' && qask.composerWithinBox,
      'A9b the thread scrolls internally so the composer stays reachable when it overflows',
      'threadOverflowY=' + qask.threadOverflowY + ' composerWithinBox=' + qask.composerWithinBox);
    // A9c: the wide Talk view drops the scrollbar gutter because the page never scrolls there
    // (A1m); a 440-tall window with an overflowing thread must still not scroll the page.
    chk(qask.docScrollH <= qask.innerHeight + 1,
      'A9c the wide Talk page does not scroll in a 440-tall window either', 'docScrollH=' + qask.docScrollH + ' innerHeight=' + qask.innerHeight);

    // Repaint the thread so the scoping guard below sees a normal talk section
    // (the injected rows are inert markup the next real poll would replace anyway).
    await page.evaluate(() => { const t = document.getElementById('d-dmthread'); if (t) t.innerHTML = ''; });

    // --- Scoping guard: a non-Talk section (Model) is NOT forced tall ---
    await page.setViewportSize({ width: 1400, height: 1100 });
    await page.click('#panel-detail .snav button[data-go="model"]');
    await page.waitForSelector('#d-sec-model:not([hidden])');
    await page.waitForTimeout(200);
    const model = await page.evaluate(() => {
      window.scrollTo(0, 0);
      const sec = document.getElementById('d-sec-model');
      const r = sec.getBoundingClientRect();
      const f = document.querySelector('#panel-detail .dleft > .dhead');   // by name: the icon rail's header is the first child now, and is not drawn here (#9499)
     
      const head = document.querySelector('.apphead').getBoundingClientRect().bottom;
      return { innerHeight: window.innerHeight, secBottom: Math.round(r.bottom), secHeight: Math.round(r.height),
        identFromHead: f ? Math.round(f.getBoundingClientRect().top - head) : null };
    });
    console.log('MEASURE model section: ' + JSON.stringify(model));
    // A1m scope: every other view keeps the #1309 gutter.
    const modelHead = await headPos();
    chk(modelHead.gutter === 'stable' && boardHead.gutter === 'stable',
      'A1m scope: the board and the Model section keep the scrollbar gutter', JSON.stringify({ boardHead, modelHead }));
    // A1n (the header does not move, measured with real scrollbars) runs in its own browser below.
    // A1o, the mechanism in any scrollbar mode: with a 15px scrollbar width, the header's right
    // padding on Model and on Talk is 24px + 15px less the width the page gives up on that view
    // (the window width less the header's box). Under the consolidated layout the same (#5379: an agent's
    // page there reserves no gutter, so its header pads by the full width, as Agents and Projects' does).
    const pad = await page.evaluate(async () => {
      const bootWidth = document.documentElement.style.getPropertyValue('--scrollbar-width');
      document.documentElement.style.setProperty('--scrollbar-width', '15px');
      const root = document.documentElement;
      const head = document.querySelector('.apphead');
      const read = () => ({ pad: parseFloat(getComputedStyle(head).paddingRight),
        given: window.innerWidth - head.getBoundingClientRect().width });
      const model = read();
      document.querySelector('#panel-detail .snav button[data-go="talk"]').click();
      await new Promise((r) => setTimeout(r, 150));
      const talk = read();
      // The consolidated layout preference keeps data-layout on html even on an agent's page, and
      // reserves no gutter anywhere, so (#5379) the Talk header pads by the full width there.
      const prevLayout = document.documentElement.getAttribute('data-layout');
      document.documentElement.setAttribute('data-layout', 'consolidated');
      const consTalk = read();
      if (prevLayout === null) document.documentElement.removeAttribute('data-layout');
      else document.documentElement.setAttribute('data-layout', prevLayout);
      // The unpadded base (the --space-8 token), read rather than written down, in the normal
      // layout: an unmeasured page carries no #3497 padding at all.
      root.removeAttribute('data-scrollbar-measured');
      const base = read().pad;
      root.setAttribute('data-scrollbar-measured', '');
      if (bootWidth) document.documentElement.style.setProperty('--scrollbar-width', bootWidth);
      else document.documentElement.style.removeProperty('--scrollbar-width');
      return { model, talk, consTalk, base };
    });
    chk(pad.base > 0 && Math.abs(pad.model.pad - (pad.base + 15 - pad.model.given)) <= 0.5 && Math.abs(pad.talk.pad - (pad.base + 15 - pad.talk.given)) <= 0.5,
      'A1o the header padding is the base + the scrollbar width (15px here) less the width given up, on Model and Talk (the page is left on Talk)', JSON.stringify(pad));
    chk(Math.abs(pad.consTalk.pad - (pad.base + 15 - pad.consTalk.given)) <= 0.5 && pad.consTalk.pad > pad.base,
      'A1o scope: with the consolidated layout chosen (no gutter anywhere), the Talk header pads by the width too (#5379), as Agents and Projects do', JSON.stringify(pad));
    // A1q: a measurement that failed leaves no data-scrollbar-measured, and then Talk keeps the #1309
    // gutter and the header is not padded, so the header cannot move. Control: the same reads with
    // the attribute present drop the gutter and pad the header.
    const unmeasured = await page.evaluate(() => {
      const root = document.documentElement;
      const bootWidth = root.style.getPropertyValue('--scrollbar-width');
      root.style.setProperty('--scrollbar-width', '15px');
      const read = () => ({ gutter: getComputedStyle(root).scrollbarGutter,
        pad: getComputedStyle(document.querySelector('.apphead')).paddingRight });
      const measured = read();
      root.removeAttribute('data-scrollbar-measured');
      const failed = read();
      root.setAttribute('data-scrollbar-measured', '');
      if (bootWidth) root.style.setProperty('--scrollbar-width', bootWidth);
      else root.style.removeProperty('--scrollbar-width');
      return { measured, failed };
    });
    chk(unmeasured.measured.gutter === 'auto' && unmeasured.failed.gutter === 'stable'
      && Math.abs(parseFloat(unmeasured.measured.pad) - parseFloat(unmeasured.failed.pad) - 15) <= 0.5,
      'A1q with no successful measurement, the Talk view keeps the gutter and the header is not padded (control: measured drops it and pads 15px)', JSON.stringify(unmeasured));
    // A1s: an engine without scrollbar-gutter never reserved the #1309 gutter, so the measurer must
    // not mark the page measured there (A1q then shows nothing is dropped or padded). Control: with
    // support reported, the same call marks it.
    const noGutter = await page.evaluate(() => {
      const root = document.documentElement;
      const realSupports = CSS.supports;
      root.removeAttribute('data-scrollbar-measured');
      CSS.supports = (p, v) => (p === 'scrollbar-gutter' ? false : realSupports.call(CSS, p, v));
      window.kosmosMeasureScrollbarWidth();
      const unsupported = root.hasAttribute('data-scrollbar-measured');
      CSS.supports = realSupports;
      window.kosmosMeasureScrollbarWidth();
      return { unsupported, supported: root.hasAttribute('data-scrollbar-measured') };
    });
    chk(noGutter.unsupported === false && noGutter.supported === true,
      'A1s without scrollbar-gutter support the page is not marked measured (control: with support it is)', JSON.stringify(noGutter));
    // A1t: an engine whose 100vw leaves out a reserved gutter would break the header padding formula,
    // so the measurer must not mark the page measured there. innerWidth is stubbed 50px wider than
    // 100vw lays out. Control: unstubbed, the same call marks it.
    const vwCheck = await page.evaluate(() => {
      const root = document.documentElement;
      const desc = Object.getOwnPropertyDescriptor(window, 'innerWidth');
      const real = window.innerWidth;
      Object.defineProperty(window, 'innerWidth', { configurable: true, get: () => real + 50 });
      window.kosmosMeasureScrollbarWidth();
      const mismatched = root.hasAttribute('data-scrollbar-measured');
      if (desc) Object.defineProperty(window, 'innerWidth', desc); else delete window.innerWidth;
      window.kosmosMeasureScrollbarWidth();
      return { mismatched, matched: root.hasAttribute('data-scrollbar-measured'), restored: window.innerWidth === real };
    });
    chk(vwCheck.mismatched === false && vwCheck.matched === true && vwCheck.restored,
      'A1t where 100vw does not match the window width the page is not marked measured (control: where it does, it is)', JSON.stringify(vwCheck));
    // A1p: the width is re-measured, not fixed at load. It proves the measurer RUNS on these
    // triggers; headless hides scrollbars, so the value it reads is 0 and the Windows 10px width
    // itself is not verified here. A resize (which a zoom or a display move
    // fires) replaces a planted wrong value with the measured one, and the Windows stamp re-measures
    // too (its scrollbar rule changes the width).
    const remeasure = await page.evaluate(async () => {
      const root = document.documentElement;
      const before = root.style.getPropertyValue('--scrollbar-width');
      root.style.setProperty('--scrollbar-width', '99px');
      window.dispatchEvent(new Event('resize'));
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const afterResize = root.style.getPropertyValue('--scrollbar-width');
      // A press inside the wide Talk view does not measure; on Model it does.
      root.style.setProperty('--scrollbar-width', '99px');
      await new Promise((r) => setTimeout(r, 1100)); // the press re-measure runs at most once a second
      window.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
      const pressInTalk = root.style.getPropertyValue('--scrollbar-width');
      document.querySelector('#panel-detail .snav button[data-go="model"]').click();
      await new Promise((r) => setTimeout(r, 1100));
      root.style.setProperty('--scrollbar-width', '99px');
      window.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
      const afterPress = root.style.getPropertyValue('--scrollbar-width');
      document.querySelector('#panel-detail .snav button[data-go="talk"]').click();
      await new Promise((r) => setTimeout(r, 150));
      root.style.setProperty('--scrollbar-width', '99px');
      window.dispatchEvent(new Event('focus'));
      const afterFocus = root.style.getPropertyValue('--scrollbar-width');
      root.style.setProperty('--scrollbar-width', '99px');
      document.dispatchEvent(new Event('visibilitychange'));
      const afterVisible = root.style.getPropertyValue('--scrollbar-width');
      // The Windows stamp: a served win32 meta, and applyPlatformCopy on a DETACHED root so no copy
      // on the page is swapped; it stamps html and must re-measure. Then everything is put back.
      root.style.setProperty('--scrollbar-width', '99px');
      const meta = document.createElement('meta'); meta.name = 'kosmos-platform'; meta.content = 'win32';
      const prevMeta = document.querySelector('meta[name="kosmos-platform"]');
      if (prevMeta) prevMeta.remove();
      document.head.appendChild(meta);
      applyPlatformCopy(document.createElement('div'));
      const afterStamp = root.style.getPropertyValue('--scrollbar-width');
      meta.remove(); if (prevMeta) document.head.appendChild(prevMeta);
      root.removeAttribute('data-kosmos-platform');
      window.kosmosMeasureScrollbarWidth();
      return { before, afterResize, pressInTalk, afterPress, afterFocus, afterVisible, afterStamp, restored: root.style.getPropertyValue('--scrollbar-width') };
    });
    const px = (v) => /^\d+px$/.test(v);
    const fresh = (v) => px(v) && v !== '99px';
    chk(fresh(remeasure.afterResize) && fresh(remeasure.afterPress) && fresh(remeasure.afterFocus) && fresh(remeasure.afterVisible) && fresh(remeasure.afterStamp)
      && remeasure.restored === remeasure.before,
      'A1p the scrollbar width is re-measured on resize, a pointer press off Talk, window focus, return to the tab and the Windows stamp (the measurer runs; the Windows width itself is unverified headless)', JSON.stringify(remeasure));
    chk(remeasure.pressInTalk === '99px',
      'A1p a pointer press inside the wide Talk view does not force a re-measure (control: the same press on Model does)', JSON.stringify(remeasure));
    chk(model.identFromHead !== null && Math.abs(model.identFromHead - talkIdentFromHead) <= 1,
      'A1g the identity block stays where it was (within 1px of Model; the 1px is the pre-existing Talk/Model line-box difference)',
      'talk=' + talkIdentFromHead + ' model=' + model.identFromHead);
    chk(model.secBottom < model.innerHeight - 200,
      'A6 scoping: a non-Talk section (Model) stays content-height, NOT stretched to the window',
      'secBottom=' + model.secBottom + ' innerHeight=' + model.innerHeight);

    // A1u: leaving the consolidated layout re-measures (the measurer skips that layout, so a
    // scrollbar change made there would otherwise stay stale). A planted value must be replaced.
    const relayout = await page.evaluate(() => {
      const root = document.documentElement;
      const prev = root.getAttribute('data-layout');
      root.setAttribute('data-layout', 'consolidated');
      root.style.setProperty('--scrollbar-width', '99px');
      applyLayout('tabs', true);
      const after = root.style.getPropertyValue('--scrollbar-width');
      if (prev === null) root.removeAttribute('data-layout'); else root.setAttribute('data-layout', prev);
      window.kosmosMeasureScrollbarWidth();
      return { after };
    });
    chk(/^\d+px$/.test(relayout.after) && relayout.after !== '99px',
      'A1u leaving the consolidated layout re-measures the scrollbar width', JSON.stringify(relayout));

    // A1v (#5399): IN the consolidated layout, a resize that changed devicePixelRatio (a zoom) re-measures, so the
    // width consolidated pads by stays current; a resize with the same ratio does not (it would force a whole-page
    // reflow for nothing). devicePixelRatio is stubbed: a headless page cannot be zoomed. A planted 99px must be
    // replaced by the zoom and kept by the plain resize (the control).
    const zoomed = await page.evaluate(async () => {
      const root = document.documentElement;
      const prev = root.getAttribute('data-layout');
      const desc = Object.getOwnPropertyDescriptor(window, 'devicePixelRatio');
      const real = window.devicePixelRatio;
      const frames = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const resizeOnce = async () => { window.dispatchEvent(new Event('resize')); await frames(); return root.style.getPropertyValue('--scrollbar-width'); };
      let plain, zoom, zoomAgain;
      try {
        root.setAttribute('data-layout', 'consolidated');
        root.style.setProperty('--scrollbar-width', '99px');
        plain = await resizeOnce();
        Object.defineProperty(window, 'devicePixelRatio', { configurable: true, get: () => real * 1.25 });
        zoom = await resizeOnce();
        root.style.setProperty('--scrollbar-width', '99px');
        zoomAgain = await resizeOnce();   // same (zoomed) ratio as the last measure: no second reflow
      } finally {
        if (desc) Object.defineProperty(window, 'devicePixelRatio', desc); else delete window.devicePixelRatio;
        if (prev === null) root.removeAttribute('data-layout'); else root.setAttribute('data-layout', prev);
        window.kosmosMeasureScrollbarWidth({ inConsolidated: true });   // back to the real ratio, whatever prev was
      }
      return { plain, zoom, zoomAgain, restored: window.devicePixelRatio === real };
    });
    chk(zoomed.plain === '99px' && zoomed.zoomAgain === '99px',
      'A1v in the consolidated layout a resize with an unchanged devicePixelRatio does not re-measure', JSON.stringify(zoomed));
    chk(/^\d+px$/.test(zoomed.zoom) && zoomed.zoom !== '99px' && zoomed.restored,
      'A1v in the consolidated layout a zoom (devicePixelRatio changed) re-measures the scrollbar width', JSON.stringify(zoomed));

    chk(errs.length === 0, 'A7 no page errors', errs.join(' | '));

    // A1n: the same promises measured with scrollbars that take width, as on a Mac that shows them,
    // in Chromium and in WebKit (the Mac app's engine). Headless Chromium hides every scrollbar
    // (--hide-scrollbars, a default flag), so this launches its own browser without it, as
    // render-win32-board-copy does, and forces a 15px classic bar. That gives elements a 15px
    // scrollbar; whether the root reserves a gutter on a page that does not scroll still follows the
    // Mac's scrollbar setting (see the precondition below). At Josh's 1000x660: the box reaches the
    // window edge (a control where the root reserves 15px: before #3497's gutter fix it stopped at
    // 985), and the header controls and tabs sit at the same x on the board, Talk and Model.
    for (const [engine, launch] of [
      ['chromium', () => chromium.launch({ headless: process.env.HEADED === '0', ignoreDefaultArgs: ['--hide-scrollbars'] })],
      ['webkit', () => webkit.launch({ headless: process.env.HEADED === '0' })],
    ]) {
      const sbBrowser = await launch();
      try {
        const sp = await sbBrowser.newPage({ viewport: { width: 1000, height: 660 } });
        const sErrs = [];
        sp.on('pageerror', (e) => sErrs.push(e.message));
        await sp.goto(URL, { waitUntil: 'networkidle' });
        if (await sp.$('#firstrun:not([hidden])')) { await sp.keyboard.press('Escape'); await sp.waitForTimeout(400); }
        await sp.addStyleTag({ content: '::-webkit-scrollbar { width: 15px; height: 15px; }' });
        await sp.evaluate(() => window.kosmosMeasureScrollbarWidth());
        // WebKit does not re-lay out the root's gutter for a scrollbar style added after load until
        // the viewport changes; a real Mac has its scrollbars from the first paint.
        await sp.setViewportSize({ width: 1000, height: 661 });
        await sp.setViewportSize({ width: 1000, height: 660 });
        await sp.waitForTimeout(100);
        await sp.waitForSelector('[data-agent="beatrix"]', { timeout: 8000 });
        const sHead = () => sp.evaluate(() => {
          const r = document.querySelector('.apphead .headright').getBoundingClientRect();
          const t = document.getElementById('tabs').getBoundingClientRect();
          return { headRight: Math.round(r.right), tabsLeft: Math.round(t.left),
            gutter: getComputedStyle(document.documentElement).scrollbarGutter,
            sbw: getComputedStyle(document.documentElement).getPropertyValue('--scrollbar-width').trim(),
            given: Math.round(window.innerWidth - document.documentElement.getBoundingClientRect().width) };
        });
        const sBoard = await sHead();
        await sp.click('[data-agent="beatrix"]');
        await sp.waitForSelector('#panel-detail:not([hidden])');
        await sp.waitForTimeout(300);
        const sTalk = await sHead();
        const sBox = await measure(sp);
        await sp.click('#panel-detail .snav button[data-go="model"]');
        await sp.waitForTimeout(300);
        const sModel = await sHead();
        // Real scrollbars: Model scrolls and gives up 15px in both engines. The measured reservation of a
        // page that does not scroll is an environment fact, not a product one: 15px where the runner's
        // viewport scrollbars are classic (a Mac set to show them, or on Automatic with a mouse
        // attached), 0 where they overlay (a Mac on Automatic with no mouse, and Playwright's WebKit
        // always). The product must hold the header still either way, which the arms below assert;
        // where it is 0 the edge arm is only a guard and says so (NOTE).
        chk(sModel.given === 15 && (sBoard.sbw === '0px' || sBoard.sbw === '15px'),
          'A1n ' + engine + ' precondition: a scrolling page gives up 15px and the measured reservation is 0 or 15px', JSON.stringify({ sBoard, sModel }));
        const edgeIsControl = sBoard.sbw === '15px';
        if (!edgeIsControl) {
          console.log('NOTE  A1n ' + engine + ': this runner reserves no gutter on a page that does not scroll (overlay scrollbars), so the edge arm below is a guard, not a control; it is a control on a Mac showing scrollbars');
        }
        chk(sBoard.gutter === 'stable' && sTalk.gutter === 'auto',
          'A1n ' + engine + ': the board keeps the #1309 gutter and Talk drops it', JSON.stringify({ sBoard, sTalk }));
        chk(Math.abs(sBox.boxRight - sBox.viewW) <= 1,
          'A1n ' + engine + ': the Talk box reaches the window edge with real scrollbars at 1000x660' + (edgeIsControl ? '' : ' (a guard on this runner, see the NOTE)'), 'boxRight=' + sBox.boxRight + ' viewW=' + sBox.viewW);
        chk(sBoard.headRight === sTalk.headRight && sTalk.headRight === sModel.headRight
          && sBoard.tabsLeft === sTalk.tabsLeft && sTalk.tabsLeft === sModel.tabsLeft,
          'A1n ' + engine + ': the header controls and tabs do not move between the board, Talk and Model', JSON.stringify({ sBoard, sTalk, sModel }));
        chk(sErrs.length === 0, 'A1n ' + engine + ': no page errors', sErrs.join(' | '));
      } finally {
        await sbBrowser.close();
      }
    }
  } finally {
    await browser.close();
    server.close();
    for (const d of ROOTS) { try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* best effort */ } }
  }

  if (fail.length) { console.log('\n' + fail.length + ' FAILED'); process.exit(1); }
  console.log('\nall Talk-box fill checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
