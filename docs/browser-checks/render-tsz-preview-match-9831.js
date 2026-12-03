// Browser-check-surface: tsz-prev tsz-b d-dmthread msg-bd
'use strict';

/**
 * kosmos#9831 (Josh, 2026-12-03): the Settings text size preview showed bigger text than a real message at
 * "100% (default)" (measured: preview 15px on 21.75px lines, a direct message 13px on 18px). This reads, at every
 * step of the control, the computed font size and line height of
 *   - the words of a real direct message, painted by the page's own paintTalk (#d-dmthread .msg-bd), and
 *   - the preview bubble (.tsz-b),
 * and fails on any difference. Two cases per step: the step SAVED (the whole page is at it), and the step only
 * PICKED in the preview while 100% is saved (the preview must already draw what saving would give).
 *
 * Control, run by hand when this was written: with the preview's old rule put back
 * (font-size .9375rem, line-height 1.45) every step fails.
 *
 * Hermetic (file://), the harness of render-agentdm-3414.js.
 *
 *   NODE_PATH="$HOME/work/pw-runtime/node_modules" HEADED=0 node docs/browser-checks/render-tsz-preview-match-9831.js
 */
const path = require('node:path');
const { chromium } = require('playwright');

const PAGE = 'file://' + path.join(path.resolve(__dirname, '..', '..'), 'web', 'index.html');

const fail = [];
const chk = (ok, label, extra) => {
  console.log((ok ? 'PASS  ' : 'FAIL  ') + label + (extra ? '  ' + extra : ''));
  if (!ok) fail.push(label);
};

const now = () => new Date().toISOString();
const FX = {
  messages: [
    { from: 'April', at: now(), text: 'ready when you are.' },
    { at: now(), text: 'what account are you on?', delivery: { state: 'placed', paneState: 'idle', paneNote: 'it was sitting at its prompt' } },
  ],
  olderCount: 0, historyBecause: null, historyUnfilable: false,
  presence: 'on', presenceBecause: null, asking: false, question: null, questionBecause: null, options: null,
};
const STEPS = [87.5, 100, 112.5, 125, 137.5];

(async () => {
  const browser = await chromium.launch({ headless: process.env.HEADED === '0' });
  try {
    for (const width of [1280, 393]) {
      const page = await browser.newPage({ viewport: { width, height: 852 } });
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
      await page.evaluate((f) => {
        window.__fx = f;
        CURRENT = { sessionName: 'april', name: 'April' };
        document.getElementById('panel-detail').hidden = false;
        const fr = document.getElementById('firstrun'); if (fr) fr.hidden = true;
        document.querySelectorAll('body > *').forEach((el) => { el.inert = false; });
      }, FX);
      await page.evaluate(() => paintTalk('april', 'April'));
      await page.waitForSelector('#d-dmthread .msg-bd', { timeout: 5000 });

      const steps = await page.evaluate(() => TSZ_STEPS.slice());
      chk(JSON.stringify(steps) === JSON.stringify(STEPS), width + 'px: the control has the five steps this check reads', JSON.stringify(steps));

      const read = (saved, pick) => page.evaluate(([s, p]) => {
        applyTextSize(s);
        TSZ_SAVED = s; TSZ_PICK = p;
        drawTextSize();
        const of = (el) => { const c = getComputedStyle(el); return { size: parseFloat(c.fontSize), leading: parseFloat(c.lineHeight) }; };
        const out = { msg: of(document.querySelector('#d-dmthread .msg-bd')), prev: [...document.querySelectorAll('#tsz-prev .tsz-b')].map(of) };
        applyTextSize(100);
        return out;
      }, [saved, pick]);
      const same = (a, b) => Math.abs(a.size - b.size) < 0.01 && Math.abs(a.leading - b.leading) < 0.01;
      const say = (o) => o.size + 'px on ' + o.leading + 'px';

      const base = await read(100, 100);
      chk(base.prev.length === 2, width + 'px: the preview has its two bubbles', String(base.prev.length));
      chk(base.msg.size > 0 && base.msg.leading > 0, width + 'px: a real message was painted and measured', say(base.msg));

      const seen = new Set();
      for (const step of STEPS) {
        const saved = await read(step, step);
        seen.add(saved.msg.size);
        chk(saved.prev.every((b) => same(b, saved.msg)), width + 'px, ' + step + '% saved: the preview is the size of a real message',
          'message ' + say(saved.msg) + ', preview ' + saved.prev.map(say).join(' and '));
        const picked = await read(100, step);
        chk(picked.prev.every((b) => same(b, saved.msg)), width + 'px, ' + step + '% picked while 100% is saved: the preview already shows what saving gives',
          'message when saved ' + say(saved.msg) + ', preview ' + picked.prev.map(say).join(' and '));
      }
      // CONTROL: the steps really change the real message, so "equal" above is not five readings of one size.
      chk(seen.size === STEPS.length, width + 'px: CONTROL: each step gives the real message a different size', [...seen].join(', '));
      chk(errs.length === 0, width + 'px: no page errors', errs.join(' | '));
      await page.close();
    }
  } finally {
    await browser.close();
  }
  if (fail.length) { console.log('\n' + fail.length + ' FAILED'); process.exit(1); }
  console.log('\nrender-tsz-preview-match-9831: all checks passed');
})().catch((e) => { console.error(e); process.exit(2); });
