// Browser-check-surface: kplus-bar kremote dbody dleft d-talk-box d-sec-talk drail-open d-rail-fold
'use strict';

/**
 * kosmos#9608 part 2b (Josh, 2026-12-01): the agent page's icon rail stays at every desktop width. A phone is narrow
 * AND touch: a narrow window with a mouse (Josh's desktop app at about 611 px, reached over Kosmos+) keeps the desktop
 * layout, the rail and the desktop header; a touch phone at that width keeps the phone layout; a touch screen wider
 * than the phone width (an iPad) keeps the rail. Chromium and WebKit (the Mac and iOS apps' engine).
 *
 * Asserted per arm: the agent page's rail (the .dbody grid's first column is 56 px). Two more markers were tried and are
 * only recorded: in this file:// harness the body is a full-height flex column at every width and no Kosmos+ bar is
 * built (the page builds it only at a non-loopback address), so they cannot tell a phone. The Kosmos+ phone header is
 * checked over a real remote address in render-plus-bar-3837.js (P8 a touch phone, P9 a narrow window with a mouse). Touch is emulated with hasTouch, which reports
 * pointer: coarse and hover: none in both engines (measured 12-01). Red with the change reverted (recorded in the plan).
 *
 * Harness as render-agentdm-3414.js: load over file://, answer the thread poll from a fixture, call paintTalk.
 *
 *   NODE_PATH="$HOME/work/pw-runtime/node_modules" HEADED=0 node docs/browser-checks/render-railkeep-9608.js
 */
const path = require('node:path');
const { chromium, webkit } = require('playwright');

const PAGE = 'file://' + path.join(path.resolve(__dirname, '..', '..'), 'web', 'index.html');

const fail = [];
const chk = (ok, label, extra) => {
  console.log((ok ? 'PASS  ' : 'FAIL  ') + label + (extra ? '  ' + extra : ''));
  if (!ok) fail.push(label);
};

const FX = {
  messages: [{ from: 'X', at: new Date().toISOString(), text: 'hello' }],
  olderCount: 0, historyBecause: null, historyUnfilable: false,
  presence: 'on', presenceBecause: null, asking: false, question: null, questionBecause: null, options: null,
};

// [label, width, height, touch, expect]
const ARMS = [
  ['a narrow window with a mouse (611 px, Josh\'s case)', 611, 800, false, 'desktop'],
  ['a narrower window with a mouse (360 px)', 360, 700, false, 'desktop'],
  ['a phone (393 px, touch)', 393, 852, true, 'phone'],
  ['a phone at 611 px (touch)', 611, 800, true, 'phone'],
  ['an iPad in portrait (820 px, touch)', 820, 1180, true, 'desktop'],
  ['a wide window with a mouse (790 px; passes on main too, the real controls are the reverted runs in the plan)', 790, 800, false, 'desktop'],
];

(async () => {
  for (const [engineName, engine] of [['chromium', chromium], ['webkit', webkit]]) {
    const browser = await engine.launch({ headless: process.env.HEADED === '0' });
    try {
      for (const [label, width, height, touch, expect] of ARMS) {
        const page = await browser.newPage({ viewport: { width, height }, hasTouch: touch });
        const errs = [];
        page.on('pageerror', (e) => errs.push('pageerror ' + e.message));
        await page.addInitScript(() => {
          window.__fx = null;
          const enc = (o) => new Response(JSON.stringify(o), { status: 200, headers: { 'content-type': 'application/json' } });
          window.setInterval = () => 0;
          window.fetch = async (url) => {
            const u = String(url);
            if (u.includes('/thread')) return enc(window.__fx);
            if (u.includes('/api/status')) return enc({ agents: [], version: '0.0.0' });
            return enc({});
          };
        });
        await page.goto(PAGE);
        const m = await page.evaluate((f) => {
          window.__fx = f;
          CURRENT = { sessionName: 'railkeep', name: 'Ada' };
          document.getElementById('panel-detail').hidden = false;
          const fr = document.getElementById('firstrun'); if (fr) fr.hidden = true;
          document.querySelectorAll('body > *').forEach((el) => { el.inert = false; });
          paintTalk('railkeep', 'Ada');
          const talk = document.getElementById('d-sec-talk'); if (talk) talk.hidden = false;
          const dbody = document.querySelector('#panel-detail .dbody');
          const bar = document.querySelector('.kplus-bar');
          const bs = getComputedStyle(document.body);
          return {
            coarse: matchMedia('(pointer: coarse)').matches,
            // The phone Talk header (#718) draws a short name at 1.125rem (18 px); the desktop header at 1.5rem.
            namePx: (() => { const n = document.getElementById('d-name'); return n ? parseFloat(getComputedStyle(n).fontSize) : null; })(),
            firstCol: dbody ? getComputedStyle(dbody).gridTemplateColumns.split(' ')[0] : null,
            // The phone header (1692): over Kosmos+ the bar becomes the whole header, 48 px with its menu.
            bar48: !!bar && getComputedStyle(bar).display !== 'none' && Math.round(bar.getBoundingClientRect().height) === 48,
            // The phone chat shell (#718): the body is exactly the visible screen with no bottom padding.
            shell: bs.paddingBottom === '0px' && Math.abs(parseFloat(bs.height) - window.innerHeight) < 2,
            // Recorded only, to see what else moves: not asserted.
            seen: { bodyDisplay: bs.display, bodyDir: bs.flexDirection, bodyH: bs.height, padB: bs.paddingBottom, barDisp: bar ? getComputedStyle(bar).display : null, barH: bar ? Math.round(bar.getBoundingClientRect().height) : null },
          };
        }, FX);
        const at = engineName + ' ' + label;
        chk(m.coarse === touch, at + ': the pointer is what the arm emulates', JSON.stringify(m));
        if (expect === 'desktop') {
          chk(m.firstCol === '56px', at + ': the agent page keeps its icon rail (56 px column)', JSON.stringify(m));
          chk(m.namePx !== 18, at + ': not the phone Talk header (the name is not at the phone\'s 18 px)', JSON.stringify(m));
        } else {
          chk(!!m.firstCol && m.firstCol !== '56px', at + ': no icon rail', JSON.stringify(m));
          chk(m.namePx === 18, at + ': the phone Talk header (the name at 18 px)', JSON.stringify(m));
        }
        chk(errs.length === 0, at + ': no page errors', errs.join(' | '));
        await page.close();
      }
    } finally {
      await browser.close();
    }
  }
  if (fail.length) { console.log('\nFAILED: ' + fail.length + '\n - ' + fail.join('\n - ')); process.exit(1); }
  console.log('\nALL PASS');
})().catch((e) => { console.error(e); process.exit(1); });
