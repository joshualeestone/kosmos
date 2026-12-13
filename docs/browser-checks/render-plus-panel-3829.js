// Browser-check-surface: plus-forget-cloud cwnote-slot sknote-slot plus-cw-ack plus-cw-line plus-sk-line plus-cw-row plus-cw-switch plus-cw-label plus-flow plus-pill plus-chip plus-qr plus-store-ios plus-store-android plus-account plus-switch askcard ask-rows plus-devlist plus-copy plusCopyViaExec copyTextViaExec
'use strict';
/**
 * #3829 (Josh, 2026-09-25 16:54: the connected Kosmos+ panel and the device approval are "terribly
 * worded and designed"; his 17:19 shots: "the phone is showing the code" for a Windows browser, and a
 * list row named just "device"; Mona Lisa's sketch on the card). Four states, each asserted and shot:
 *   off         -> the pill says Off, Turn on is the one primary action, no address chip;
 *   connected   -> a green Connected pill, the box with Josh's sentence and Copy (#4744, no Open), one plain line,
 *                  the #4080 switch (it was Pause, before that Turn off), and View account pointing at the web account;
 *   one request -> a compact card: the device, when, one device-neutral sentence, then the code LARGE in
 *                  code (one large line since #4637) directly above Allow / Not me (#3952); no Not now, no Deny; the request is NOT repeated in the devices list;
 *   two requests-> one stale (older than an hour, faded) and one unnamed ("Unknown device").
 *   waiting     -> #4640: a second computer waiting for its other computer's Allow: a neutral "Waiting to be allowed"
 *                  pill and the coordinator's sentence, never "refused", HTTP or a path (control: an ordinary refusal).
 * #3978: with one request, Allow (on Kosmos Plus) and the notice's Review (elsewhere) keep keyboard focus
 * and stay the same nodes through two real 5-second polls; the rows were rebuilt on every poll.
 *
 *   HEADED=0 node docs/browser-checks/render-plus-panel-3829.js [shotsDir]
 */
require('./lib-sandbox-home.js');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-pluspanel-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
process.env.AGENT_WORKFORCE_WORKERS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-pluspanel-workers-'));
process.env.AGENT_WORKFORCE_PROJECTS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-pluspanel-projects-'));
process.env.AGENT_WORKFORCE_LAUNCH = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-pluspanel-launch-'));
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_CONFIG_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-pluspanel-config-'));
process.env.AGENT_WORKFORCE_TMUX_BIN = '/bin/echo';

let chromium;
try { ({ chromium } = require('playwright')); }
catch { console.log('render-plus-panel-3829: playwright not on NODE_PATH - SKIPPED, not passed.'); process.exit(0); }
const fleet = require('../../test-support/fleet');
const srv = require('../../server.js');
const { phoneAt } = require('./lib-phone');   // kosmos#9783: a phone is narrow AND touch

const SHOTS = process.argv[2] || null;
const fail = [];
function chk(ok, label, extra) {
  console.log((ok ? 'PASS  ' : 'FAIL  ') + label + (extra ? '  ' + extra : ''));
  if (!ok) fail.push(label);
}
const ADDR = 'josh0925-150pm.kosmosplus.com';
const now = () => Math.floor(Date.now() / 1000);
const STATES = {
  off: { remote: { configured: true, on: false, ok: true, enrolled: true, email: 'you@example.com', status: { state: 'off' } }, pending: [] },
  down: { remote: { configured: true, on: true, ok: true, enrolled: true, email: 'you@example.com', status: { state: 'off', because: 'no relay address is set yet' } }, pending: [] },
  connected: { remote: { configured: true, on: true, ok: true, enrolled: true, email: 'you@example.com', status: { state: 'up', address: ADDR } }, pending: [] },
  /* #4640: a second computer waiting for its other computer's Allow (engine state waiting-allow, whose because is the
     coordinator's sentence alone), and its CONTROL: an ordinary refusal from the same coordinator, which still reads as a
     restart with the whole line, so the check below can see "refused" and "HTTP" when they are there. */
  waiting: { remote: { configured: true, on: true, ok: true, enrolled: true, email: 'you@example.com', status: { state: 'waiting-allow', because: 'this computer is not allowed yet; allow it from your other computer first. If that computer is gone, retire it from your account page, then retire this computer and set it up again' } }, pending: [] },
  refused: { remote: { configured: true, on: true, ok: true, enrolled: true, email: 'you@example.com', status: { state: 'restarting', because: 'Kosmos+ refused this Mac: standing lapsed (HTTP 403 on /v1/mac/relay-ticket, code standing_lapsed)' } }, pending: [] },
  one: { remote: { configured: true, on: true, ok: true, enrolled: true, email: 'you@example.com', status: { state: 'up', address: ADDR } },
    pending: [{ device_id: 'd-win', name: 'Windows browser', code: 'VR-D6', first_seen: now() - 120 }] },
  two: { remote: { configured: true, on: true, ok: true, enrolled: true, email: 'you@example.com', status: { state: 'up', address: ADDR } },
    pending: [{ device_id: 'd-old', name: 'iPhone', code: 'W6-M4', first_seen: now() - 3 * 3600 }, { device_id: 'd-anon', code: 'K2-PQ', first_seen: now() - 60 }] },
};

(async () => {
  fleet.install([fleet.agent('april', { state: 'idle', displayName: 'April', role: 'a researcher' })]);
  const server = await srv.start(0);
  const BASE = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ headless: process.env.HEADED === '0' });
  try {
    for (const key of Object.keys(STATES)) {
      const st = STATES[key];
      const page = await browser.newPage({ viewport: { width: 1400, height: 950 } });
      const errs = [];
      page.on('pageerror', (e) => errs.push(e.message));
      const json = (o) => ({ status: 200, contentType: 'application/json', body: JSON.stringify(o) });
      await page.route('**/api/remote', (route, req) => route.fulfill(json(req.method() === 'GET' ? st.remote : { ok: true })));
      await page.route('**/api/remote/pending', (route) => route.fulfill(json({ devices: st.pending, email: 'you@example.com', self_device_id: 'd-self' })));
      await page.route('**/api/remote/devices**', (route) => route.fulfill(json({ on: st.remote.on, allowed: [{ device_id: 'd-mac', name: 'Mac browser', allowed_at: now() - 86400, last_seen: now() - 600, allowed_on: null }, { device_id: 'd-noname', allowed_at: now() - 7200 }, { device_id: 'd-other', name: 'iPhone', allowed_at: now() - 3600, last_seen: 0, allowed_on: 'windowsbox' }, { device_id: 'd-from', name: 'Pixel', allowed_at: now() - 1800, last_seen: 0, allowed_on: null, allowed_from: 'MacBook <b>' }, { device_id: 'd-self', allowed_at: now() - 3600 }], pending: st.pending, self_device_id: 'd-self' })));
      await page.goto(BASE, { waitUntil: 'networkidle' });
      if (await page.$('#firstrun:not([hidden])')) { await page.keyboard.press('Escape'); await page.waitForTimeout(400); }
      await page.evaluate(() => showTab('settings'));
      await page.click('#s-nav button[data-go="plus"]');
      await page.waitForSelector('#plus-flow', { state: 'visible', timeout: 5000 });
      await page.evaluate(() => { if (typeof pollAsk === 'function') return pollAsk(); });
      await page.waitForTimeout(700);
      const v = await page.evaluate(() => {
        const vis = (id) => { const e = document.getElementById(id); return !!(e && !e.hidden && e.getBoundingClientRect().height > 0); };
        const sw = document.getElementById('plus-switch');
        const card = document.getElementById('askcard');
        return {
          pill: document.getElementById('plus-pill').textContent.trim(), pillState: document.getElementById('plus-pill').getAttribute('data-state'),
          chip: vis('plus-chip'), chipSay: (document.getElementById('plus-chip-say') || {}).textContent || '',
          sectionText: (document.getElementById('plus-flow').innerText || '').replace(/\s+/g, ' '),
          swOn: sw.getAttribute('aria-checked'), swShown: !sw.hidden, swIsToggle: sw.classList.contains('toggle') && sw.getAttribute('role') === 'switch',
          logo: (() => { const c = document.getElementById('plus-logo'); if (!c || !c.width) return { drawn: false };
            const px = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < px.length; i += 4) if (px[i] > 0) n += 1;
            return { drawn: n > 200, label: c.getAttribute('aria-label'), h: Math.round(c.getBoundingClientRect().height) }; })(),
          copyLabel: (document.getElementById('plus-copy') || {}).textContent || '', noOpen: !document.getElementById('plus-open'),
          /* #4744: the WHOLE line's extent (first rect's left to last rect's right; the sentence is text plus a <b>, so one
             rect is only a piece) against the box, and the text must end before Copy begins. */
          fit: (() => { const e = document.getElementById('plus-chip-say'), c = document.getElementById('plus-copy'); if (!e || !c) return null;
            const r = document.createRange(); r.selectNodeContents(e); const rs = [...r.getClientRects()].filter((x) => x.width > 0);
            if (!rs.length) return null; const left = Math.min(...rs.map((x) => x.left)), right = Math.max(...rs.map((x) => x.right));
            return { lines: (rs.some((x) => Math.abs(x.top - rs[0].top) > 4) ? 2 : 1), spare: Math.round(e.getBoundingClientRect().right - right), clear: Math.round(c.getBoundingClientRect().left - right),
              sameRow: Math.abs((rs[0].top + rs[0].height / 2) - (c.getBoundingClientRect().top + c.getBoundingClientRect().height / 2)) < 12, font: getComputedStyle(e).fontSize, width: Math.round(right - left) }; })(),
          bold: (document.querySelector('#plus-chip-say b') || {}).textContent || '', account: document.getElementById('plus-account').getAttribute('href'),
          status: document.getElementById('plus-status').textContent.trim(),
          cardShown: vis('plus-asks'), cardText: (document.getElementById('plus-asks').innerText || '').replace(/\s+/g, ' '),
          reqs: document.querySelectorAll('#plus-ask-rows .askreq').length, stale: document.querySelectorAll('#plus-ask-rows .askreq.stale').length, topCardShown: vis('askcard'), inPanel: vis('plus-asks'), panelW: document.getElementById('plus-asks').getBoundingClientRect().width, flowW: document.getElementById('plus-flow').getBoundingClientRect().width, asksAbove: document.getElementById('plus-asks').getBoundingClientRect().bottom <= document.getElementById('plus-flow').getBoundingClientRect().top + 1,
          /* #4637: the code is one large line (Mona Lisa's outline), not boxes; what #3952 protects is kept: read out a character at a time, tall, inside its card, directly above Allow, and readable against the navy. */
          codes: [...document.querySelectorAll('#plus-ask-rows .askcodebig')].map((e) => ({ t: e.textContent, label: e.getAttribute('aria-label'), cells: e.querySelectorAll('.devcode-cell').length, nextIsActs: !!(e.nextElementSibling && e.nextElementSibling.classList.contains('acts')),   /* Mona 09-26: nothing between the code and Allow */ h: e.getBoundingClientRect().height, inside: e.getBoundingClientRect().right <= e.closest('.askreq').getBoundingClientRect().right,
            /* #3952 round 2: the code must read against what is actually behind it (a white fill on the navy skin gave
               light on light). The code's ink against the first opaque background at or behind it. */
            contrast: (() => {
              const c = e;
              const rgb = (v) => (v.match(/[\d.]+/g) || []).map(Number);
              const lum = ([r, g, b]) => { const f = (x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
              // Composite every translucent fill from the box outward over the first opaque ground (a background
              // colour, or the Kosmos+ gradient's first stop): a 60% white fill on navy is what made this unreadable.
              let n = c; let bg = null; const layers = [];
              while (n && n.nodeType === 1) {
                const cs = getComputedStyle(n);
                const v = rgb(cs.backgroundColor);
                if (v.length >= 3) {
                  const al = v.length >= 4 ? v[3] : 1;
                  if (al >= 0.95) { bg = v.slice(0, 3); break; }
                  if (al > 0) layers.push([v[0], v[1], v[2], al]);
                }
                const g = (cs.backgroundImage || '').match(/rgba?\(([^)]+)\)/);
                if (g) { const gv = g[1].split(',').map(Number); bg = gv.slice(0, 3); break; }
                n = n.parentElement;
              }
              if (!bg) return { ratio: 0, ink: '', bg: 'none found', at: 'none' };
              for (let i = layers.length - 1; i >= 0; i--) { const [r, g2, b2, al] = layers[i]; bg = [r * al + bg[0] * (1 - al), g2 * al + bg[1] * (1 - al), b2 * al + bg[2] * (1 - al)]; }
              const ink = rgb(getComputedStyle(c).color);
              const a = lum(ink), b = lum(bg);
              return { ratio: Math.round(((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)) * 10) / 10, ink: ink.join(','), bg: bg.map(Math.round).join(','), at: n ? (n.id || n.className || n.tagName) : 'none' };
            })() })),   // #3952: the code in the shared boxes
          listPending: document.querySelectorAll('#plus-devlist [data-ask]').length, listNames: [...document.querySelectorAll('#plus-devlist .devname')].map((e) => e.textContent.trim()),
          listMetas: [...document.querySelectorAll('#plus-devlist .devrow')].map((r) => [r.querySelector('[data-dev="remove"]').dataset.id, r.querySelector('.devmeta').textContent.trim()]),
          leftBar: [...document.querySelectorAll('#plus-ask-rows .askreq')].every((c) => getComputedStyle(c).borderLeftWidth === getComputedStyle(c).borderTopWidth),
        };
      });
      const t = `[${key}]`;
      if (key === 'down') {
        // Review: switched on but not running is NOT "Connecting" (the engine's sentence says why).
        chk(v.pill === 'Not connected' && v.pillState === 'down', `${t} on but not running reads "Not connected", not "Connecting"`, v.pill);
        chk(/No relay address is set yet/i.test(v.status) && !v.chip, `${t} the engine's reason is the line, and no address chip`, v.status);
      } else if (key === 'waiting') {
        // #4640: a wait, not a fault: a neutral pill (not red, not "Connecting") and the coordinator's sentence alone.
        const pillBg = await page.evaluate(() => getComputedStyle(document.getElementById('plus-pill')).backgroundColor);
        const offBg = await page.evaluate(() => { const p = document.getElementById('plus-pill'); const was = p.getAttribute('data-state'); p.setAttribute('data-state', 'off'); const bg = getComputedStyle(p).backgroundColor; p.setAttribute('data-state', was); return bg; });
        chk(v.pill === 'Waiting to be allowed' && v.pillState === 'waiting' && pillBg === offBg, `${t} #4640: a second computer waiting for its Allow reads "Waiting to be allowed" on a neutral pill`, JSON.stringify({ pill: v.pill, state: v.pillState, pillBg, offBg }));
        chk(/^This computer is not allowed yet; allow it from your other computer first\./.test(v.status) && !/refused|HTTP|\/v1\//i.test(v.status) && !v.chip,
          `${t} #4640: the line is the coordinator's sentence, with no "refused", no HTTP and no path`, v.status);
      } else if (key === 'refused') {
        // CONTROL for the arm above: the same instrument sees "refused" and "HTTP" when the engine sends them.
        chk(v.pill === 'Connecting' && v.pillState === 'connecting' && /refused/i.test(v.status) && /HTTP/.test(v.status),
          `${t} #4640 CONTROL: an ordinary refusal still reads Connecting with its whole line, so the waiting arm's absence check can fail`, JSON.stringify({ pill: v.pill, status: v.status }));
      } else if (key === 'off') {
        chk(v.pill === 'Off' && v.pillState === 'off', `${t} the pill says Off`, JSON.stringify(v));
        chk(v.swIsToggle && v.swShown && v.swOn === 'false', `${t} #4080: the switch shows, off`, JSON.stringify({ on: v.swOn, shown: v.swShown, toggle: v.swIsToggle }));
        chk(!v.chip, `${t} no address chip while off`);
      } else {
        chk(v.pill === 'Connected' && v.pillState === 'up', `${t} a green Connected pill`, v.pill);
        /* #4080 (Josh's design, 22:22): the machine's address is not on the pane; the switch is on; the Kosmos+ logo
           replaces the old label. (The box's words and button are #4744's, below.) */
        /* #4744 (Josh, 2026-09-30): the box says where OTHER devices reach this computer, the address bold, with Copy (no
           Open), all on one line. This page is 1400 wide; the desktop app's narrowest window (640) is measured separately. */
        chk(v.chip && v.chipSay.trim() === 'Access this computer from other devices at login.kosmosplus.com' && v.bold === 'login.kosmosplus.com'
          && v.copyLabel.trim() === 'Copy' && v.noOpen, `${t} #4744: the box says where other devices reach this computer, the address bold, with Copy and no Open`,
          JSON.stringify({ chip: v.chip, say: v.chipSay, bold: v.bold, copy: v.copyLabel, noOpen: v.noOpen }));
        chk(v.fit && v.fit.lines === 1 && v.fit.sameRow && v.fit.spare >= 10 && v.fit.clear >= 18 && parseFloat(v.fit.font) >= 12, `${t} #4744: the sentence is one line at 12px or more, ends 10px+ inside its box and before Copy, on Copy's row`, JSON.stringify(v.fit));
        if (key === 'connected') { // #4744: at 640 and 600 wide (the Windows launcher's 640 window, less its frame and scrollbar) it is still one line.
          const vp = page.viewportSize();
          for (const wide of [640, 600, 560, 520, 360]) {
            // kosmos#9783: 640 to 520 are the desktop app's narrow windows (a mouse); 360 is a phone, so narrow AND touch.
            let wideTouchOff = null;
            if (wide === 360) {
              wideTouchOff = await phoneAt(page, { width: wide, height: vp.height });
            } else {
              await page.setViewportSize({ width: wide, height: vp.height });
            }
            await page.waitForTimeout(250);
            const n = await page.evaluate(() => {
              const e = document.getElementById('plus-chip-say'), c = document.getElementById('plus-copy');
              const r = document.createRange(); r.selectNodeContents(e); const rs = [...r.getClientRects()].filter((x) => x.width > 0);
              const right = Math.max(...rs.map((x) => x.right));
              const chip = document.getElementById('plus-chip').getBoundingClientRect();
              // #4744 (review 9): the box reaches 12px into the panel's padding, so it must stay inside the panel too.
              const pane = document.getElementById('s-sec-plus').getBoundingClientRect();
              return { inScreen: chip.left >= 0 && chip.right <= innerWidth + 0.5, inPane: chip.left >= pane.left - 0.5 && chip.right <= pane.right + 0.5, shown: e.getBoundingClientRect().height > 0, lines: (rs.some((x) => Math.abs(x.top - rs[0].top) > 4) ? 2 : 1), font: getComputedStyle(e).fontSize,
                spare: Math.round(e.getBoundingClientRect().right - right), clear: Math.round(c.getBoundingClientRect().left - right) };
            });
            if (wide >= 600) chk(n.shown && n.inScreen && n.inPane && n.lines === 1 && n.spare >= 10 && n.clear >= 18 && parseFloat(n.font) >= 12, `${t} #4744: at ${wide} wide the sentence is one line at 12px or more, 10px+ inside its box and before Copy`, JSON.stringify(n));
            // A phone: it may wrap (the address may break), but nothing runs past its box or under Copy.
            else chk(n.shown && n.inScreen && n.inPane && n.lines >= 2 && parseFloat(n.font) >= 12 && n.spare >= 0 && n.clear >= 0, `${t} #4744: at ${wide} wide (narrower than the one-line box) the box stays on screen and inside its panel, and the sentence wraps inside it, clear of Copy`, JSON.stringify(n));
            if (wideTouchOff) await wideTouchOff();
          }
          await page.setViewportSize(vp); await page.waitForTimeout(250);
        }
        if (key === 'connected') { // #4744: Copy puts the full https address on the clipboard (so it pastes as a link) and says Copied.
          await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
          // A sentinel first, so the read-back proves THIS press wrote the address (the clipboard outlives a page).
          await page.evaluate(async () => { await navigator.clipboard.writeText('sentinel-4744'); });
          await page.click('#plus-copy');
          await page.waitForTimeout(150);
          const cp = await page.evaluate(async () => {
            let clip = null; try { clip = await navigator.clipboard.readText(); } catch { clip = null; }
            const e = document.getElementById('plus-chip-say'), c = document.getElementById('plus-copy');
            const r = document.createRange(); r.selectNodeContents(e); const rs = [...r.getClientRects()].filter((x) => x.width > 0);
            const right = Math.max(...rs.map((x) => x.right));
            return { clip, label: c.textContent, said: document.getElementById('plus-copy-status').textContent,
              lines: (rs.some((x) => Math.abs(x.top - rs[0].top) > 4) ? 2 : 1), clear: Math.round(c.getBoundingClientRect().left - right) };
          });
          chk(cp.lines === 1 && cp.clear >= 18, `${t} #4744: pressing Copy ("Copied") does not push the sentence off its line`, JSON.stringify({ lines: cp.lines, clear: cp.clear }));
          chk(cp.label === 'Copied' && /copied/i.test(cp.said) && cp.clip === 'https://login.kosmosplus.com/',
            `${t} #4744: Copy copies https://login.kosmosplus.com/ and says Copied (button and screen reader)`, JSON.stringify(cp));
          await page.waitForFunction(() => document.getElementById('plus-copy').textContent === 'Copy', null, { timeout: 5000 }).catch(() => {});
          const back = await page.evaluate(() => document.getElementById('plus-copy').textContent);
          chk(back === 'Copy', `${t} #4744: the button reads Copy again after 2 seconds`, back);
          // The safety valve: a font much wider than the sizing allows (a stand-in for an unmeasured Windows font) must
          // wrap the sentence rather than run it under Copy; back to normal, it is one line again.
          const wide = await page.evaluate(async () => {
            const e = document.getElementById('plus-chip-say'), c = document.getElementById('plus-copy');
            const measure = () => { const r = document.createRange(); r.selectNodeContents(e); const rs = [...r.getClientRects()].filter((x) => x.width > 0);
              return { lines: rs.some((x) => Math.abs(x.top - rs[0].top) > 4) ? 2 : 1, clear: Math.round(c.getBoundingClientRect().left - Math.max(...rs.map((x) => x.right))) }; };
            // Through the ResizeObserver, not a direct call: widen the letters, then nudge the box's width so the observer fires.
            const chip = document.getElementById('plus-chip'); const w0 = chip.style.width;
            const settle = () => new Promise((r) => setTimeout(r, 150));
            e.style.letterSpacing = '.18em'; chip.style.width = (chip.getBoundingClientRect().width - 2) + 'px'; await settle();
            const wideOut = { ...measure(), wrapped: e.classList.contains('plus-chip-wrap') };
            e.style.letterSpacing = ''; chip.style.width = w0; await settle();
            return { wide: wideOut, normal: { ...measure(), wrapped: e.classList.contains('plus-chip-wrap') } };
          });
          chk(wide.wide.wrapped && wide.wide.clear >= 0 && !wide.normal.wrapped && wide.normal.lines === 1,
            `${t} #4744: a font too wide for the sizing wraps the sentence instead of running under Copy; normal text is one line again`, JSON.stringify(wide));
          // The failure path: both copy routes refuse. The address is selected, the line under the box says so (and
          // survives a repaint), and the button keeps its label and its width.
          const fail = await page.evaluate(async () => {
            const keep = { exec: document.execCommand, write: navigator.clipboard.writeText };
            document.execCommand = () => false;
            navigator.clipboard.writeText = () => Promise.reject(new Error('refused'));
            const c = document.getElementById('plus-copy'); const w0 = c.getBoundingClientRect().width;
            c.click(); await new Promise((r) => setTimeout(r, 120));
            const note1 = document.getElementById('plus-status').textContent;
            await paintPlus(); await new Promise((r) => setTimeout(r, 120));
            const out = { sel: String(window.getSelection()), note1, note2: document.getElementById('plus-status').textContent,
              label: c.textContent, widthSame: Math.abs(c.getBoundingClientRect().width - w0) < 1 };
            document.execCommand = keep.exec; navigator.clipboard.writeText = keep.write;
            c.click(); await new Promise((r) => setTimeout(r, 120));
            out.afterSuccess = document.getElementById('plus-status').textContent;
            return out;
          });
          chk(fail.sel === 'login.kosmosplus.com' && /could not copy it/.test(fail.note1) && /could not copy it/.test(fail.note2) && fail.label === 'Copy' && fail.widthSame && fail.afterSuccess === '',
            `${t} #4744: when copying is refused the address is selected and the note stays through a repaint; a later Copy clears it`, JSON.stringify(fail));
        }
        if (key === 'connected') {
          /* #5787 (Josh, 2026-10-10 14:07/14:15): the box is the connect block. The line art, a "Scan to connect" code on
             white, and the two stores; at a phone width the code sits above the stores and nothing runs sideways.
             kosmos#10934 (Josh 12-12 17:12, both apps out): each store is its own badge, Apple's and Google's artwork,
             loaded, a link to its listing, its visible badge 40 px high, with no "Coming soon" anywhere. */
          const CX = () => {
            const box = (el) => el.getBoundingClientRect();
            const art = document.querySelector('#plus-chip .plus-cx-art'), qr = document.querySelector('#plus-qr .plus-qr-box');
            const stores = [...document.querySelectorAll('#plus-chip .plus-store')].map((st) => {
              const s = box(st), img = st.querySelector('img');
              return { id: st.id, tag: st.tagName, href: st.getAttribute('href'), rel: st.getAttribute('rel'), target: st.getAttribute('target'),
                alt: img ? img.getAttribute('alt') : '', src: img ? img.getAttribute('src') : '', loaded: !!(img && img.complete && img.naturalWidth > 0),
                h: Math.round(s.height), w: Math.round(s.width),
                art: img ? Math.round((img.getBoundingClientRect().height - (st.classList.contains('plus-store-play') ? 20 : 0)) * 10) / 10 : 0 };
            });
            const q = qr ? box(qr) : null, cap = document.querySelector('#plus-qr figcaption'), sr = stores.length ? document.getElementById(stores[0].id).getBoundingClientRect() : null;
            return { art: !!(art && box(art).height > 20), qr: q ? { w: Math.round(q.width), h: Math.round(q.height), bg: getComputedStyle(qr).backgroundColor, label: (qr.querySelector('svg') || {}).getAttribute && qr.querySelector('svg').getAttribute('aria-label') } : null,
              cap: cap ? cap.textContent.trim() : '', stores, soon: /coming soon/i.test(document.getElementById('plus-chip').textContent),
              say: (document.querySelector('#plus-chip .plus-apps-say') || {}).textContent || '', qrAbove: !!(q && sr) && q.bottom <= sr.top + 1, qrBeside: !!(q && sr) && q.right <= sr.left + 1,
              wide: document.documentElement.scrollWidth > innerWidth };
          };
          const okBlock = (c, phone) => c.art && c.qr && c.qr.w === c.qr.h && c.qr.w >= 104 && c.qr.bg === 'rgb(255, 255, 255)' && /login\.kosmosplus\.com/.test(c.qr.label || '')
            && c.cap === 'Scan to connect' && c.stores.length === 2 && !c.soon && /apps for iPhone and Android are out/.test(c.say)
            && c.stores.every((x) => x.tag === 'A' && x.rel === 'noopener noreferrer' && x.target === '_blank' && x.loaded && Math.abs(x.h - 44) <= 1 && Math.abs(x.art - 40) <= 0.5)
            && c.stores[0].href === 'https://apps.apple.com/us/app/kosmos-ai-agent-manager/id6824041543' && c.stores[0].alt === 'Download on the App Store' && c.stores[0].src === '/icons/app-store-black.svg'
            && c.stores[1].href === 'https://play.google.com/store/apps/details?id=io.kosmos.app' && c.stores[1].alt === 'Get it on Google Play' && c.stores[1].src === '/icons/google-play-badge.png'
            && !c.wide && (phone ? c.qrAbove : c.qrBeside);
          const cxWide = await page.evaluate(CX);
          chk(okBlock(cxWide, false), `${t} #5787: the connect block: line art, a white "Scan to connect" code for login.kosmosplus.com beside the App Store and Google Play badges (each store's artwork, loaded, its artwork 40 px in a 44 px tap target, a link to its listing; no "Coming soon")`, JSON.stringify(cxWide));
          const vp0 = page.viewportSize();
          const phoneTouchOff = await phoneAt(page, { width: 390, height: vp0.height });   // kosmos#9783: a phone is narrow AND touch since #9608
          await page.waitForTimeout(300);
          const cxPhone = await page.evaluate(CX);
          chk(okBlock(cxPhone, true), `${t} #5787 at 390 wide: the code above the stores, both badges whole, no sideways scroll`, JSON.stringify(cxPhone));
          await phoneTouchOff();
          await page.setViewportSize(vp0); await page.waitForTimeout(300);
          /* kosmos#10934 review 1: inside the iPhone app (html.kapptabs) the stores are not offered (Apple's rules keep another
             platform's artwork out of an iOS app, and its own badge would lead to the app the person is in).
             CONTROL: the same pane without the mark shows them, read just above and again after the mark is removed. */
          const inApp = await page.evaluate(() => {
            const shown = () => { const el = document.querySelector('#plus-chip .plus-apps'); return !!el && getComputedStyle(el).display !== 'none' && el.getBoundingClientRect().height > 0; };
            document.documentElement.classList.add('kapptabs'); const marked = shown();
            document.documentElement.classList.remove('kapptabs'); return { marked, after: shown() };
          });
          chk(!inApp.marked && inApp.after, `${t} kosmos#10934: inside the iPhone app the stores are not offered (CONTROL: shown again without the mark)`, JSON.stringify(inApp));
        }
        chk(!v.sectionText.includes(ADDR) && v.status === '', `${t} #4080: the machine's address is not on the pane, and no line repeats the box`, JSON.stringify({ status: v.status }));
        chk(v.swIsToggle && v.swShown && v.swOn === 'true', `${t} #4080: the switch shows, on`, JSON.stringify({ on: v.swOn, shown: v.swShown, toggle: v.swIsToggle }));
        chk(v.logo.drawn && v.logo.label === 'Kosmos+' && v.logo.h >= 18 && v.logo.h <= 26, `${t} #4080: the Kosmos+ logo is drawn, labelled, about 22px tall`, JSON.stringify(v.logo));
        chk(!/Use Kosmos from anywhere/.test(v.sectionText) && !/Each one asked here first/.test(v.sectionText) && !/I lost my phone/.test(v.sectionText) && !/\bPause\b|Turn off/.test(v.sectionText),
          `${t} #4080: gone from the pane: Use Kosmos from anywhere, the devices line, the lost-phone essay, Pause/Turn off`, v.sectionText.slice(0, 300));
        chk(v.account === 'https://login.kosmosplus.com/account', `${t} View account opens the account view (#5403)`, v.account);
        if (key === 'connected') {
          /* 0.7.03 walk (Josh's 22:22 mock): the empty status line and device message take no room while connected, so
             "Devices that can reach this computer" sits close under the sign-in box and the bottom row follows the list. */
          const gap = await page.evaluate(() => { const r = (el) => el.getBoundingClientRect(); const rows = [...document.querySelectorAll('#plus-devlist > *')].filter((e) => r(e).height > 0);
            return { top: Math.round(r(document.querySelector('#plus-devices .setname')).top - r(document.getElementById('plus-chip')).bottom),
              /* #5531: the company section sits between the list and the foot; measure the foot from it when it shows, and it from the list.
                 #5791: "Lost your phone?" now closes the devices block, so the list ends at it when it shows. */
              org: (() => { const o = document.getElementById('plus-org'); const l = document.getElementById('plus-lost-open'); const end = l && r(l).height > 0 ? r(l) : rows.length ? r(rows[rows.length - 1]) : null;
                return o && r(o).height > 0 && end ? Math.round(r(o).top - end.bottom) : null; })(),
              bottom: rows.length ? Math.round(r(document.getElementById('plus-forget')).top - (() => { const o = document.getElementById('plus-org'); const l = document.getElementById('plus-lost-open');
                return o && r(o).height > 0 ? r(o) : l && r(l).height > 0 ? r(l) : r(rows[rows.length - 1]); })().bottom) : null }; });
          chk(gap.top <= 20 && gap.bottom !== null && gap.bottom <= 22 && (gap.org === null || gap.org <= 22), `${t} the pane keeps the mock's spacing: no empty gap above the devices or below the list`, JSON.stringify(gap));
          /* #4080: the bottom row: Remove this computer (red) at left, View account at right. #5791 (Josh 10-10): "Lost your
             phone?" left that row; it sits in "Devices that can reach this computer", under the list, where a lost device is
             looked for. */
          const foot = await page.evaluate(() => {
            const r = (id) => { const e = document.getElementById(id); if (!e || e.closest('[hidden]')) return null; const b = e.getBoundingClientRect(); return { x: Math.round(b.left), y: Math.round(b.top), bottom: Math.round(b.bottom), text: e.textContent.trim(), color: getComputedStyle(e).color }; };
            const rows = [...document.querySelectorAll('#plus-devlist > *')].filter((e) => e.getBoundingClientRect().height > 0);
            const lostEl = document.getElementById('plus-lost-open');
            return { remove: r('plus-forget-go'), lost: r('plus-lost-open'), account: r('plus-account'), inDevices: !!(lostEl && lostEl.closest('#plus-devices')), inFoot: !!(lostEl && lostEl.closest('#plus-forget')),
              listBottom: rows.length ? Math.round(rows[rows.length - 1].getBoundingClientRect().bottom) : null };
          });
          const red = (c) => { const m = (c || '').match(/\d+/g) || []; return m.length >= 3 && Number(m[0]) > Number(m[1]) + 60 && Number(m[0]) > Number(m[2]) + 60; };
          chk(foot.remove && foot.account && foot.remove.text === 'Remove this computer' && foot.account.text === 'View account'
            && Math.abs(foot.remove.y - foot.account.y) <= 6 && foot.remove.x < foot.account.x && red(foot.remove.color),
            `${t} #4080: the bottom row reads Remove this computer (red) at left, then View account at right`, JSON.stringify(foot));
          /* #6402: the company block is ruled off from the devices block, so Lost your phone? does not head it. */
          const rule = await page.evaluate(() => { const o = document.getElementById('plus-org'); const l = document.getElementById('plus-lost-open');
            if (!o || o.getBoundingClientRect().height === 0) return { shown: false };
            const cs = getComputedStyle(o);
            return { shown: true, width: cs.borderTopWidth, style: cs.borderTopStyle, below: !l || l.getBoundingClientRect().bottom <= o.getBoundingClientRect().top };
          });
          chk(rule.shown && (rule.width === '1px' && rule.style === 'solid' && rule.below), `${t} #6402: the company block is ruled off under Lost your phone? (control: the block shows on a connected pane)`, JSON.stringify(rule));
          chk(foot.lost && foot.lost.text === 'Lost your phone?' && foot.inDevices && !foot.inFoot && foot.listBottom !== null && foot.lost.y >= foot.listBottom && foot.lost.bottom <= foot.remove.y,
            `${t} #5791: Lost your phone? sits under the device list, off the bottom row`, JSON.stringify(foot));
          /* "Lost your phone?" opens the reset in a dialog, focus on Close; Escape closes it and focus comes back. */
          await page.click('#plus-lost-open');
          await page.waitForTimeout(150);
          const dlg = await page.evaluate(() => ({ open: !document.getElementById('plus-lost-modal').hidden, focus: document.activeElement && document.activeElement.id,
            reset: !!document.querySelector('#plus-lost-modal #plus-second-reset'), always: /always asks for a second code/.test(document.getElementById('plus-lost-say').textContent) }));
          chk(dlg.open && dlg.focus === 'plus-lost-close' && dlg.reset && dlg.always, `${t} #4080: Lost your phone? opens a dialog with the reset, focus on Close`, JSON.stringify(dlg));
          /* Review round 3: it must be an OVERLAY covering the window, not a block in the page (the section's child
             rule once made it position:relative). */
          const cover = await page.evaluate(() => { const b = document.getElementById('plus-lost-modal'); const r = b.getBoundingClientRect(); const cs = getComputedStyle(b);
            return { pos: cs.position, x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), vw: innerWidth, vh: innerHeight }; });
          chk(cover.pos === 'fixed' && cover.x === 0 && cover.y === 0 && Math.abs(cover.w - cover.vw) <= 20 && Math.abs(cover.h - cover.vh) <= 2,
            `${t} #4080: the dialog is a fixed overlay covering the window`, JSON.stringify(cover));
          await page.keyboard.press('Escape');
          await page.waitForTimeout(150);
          const shut = await page.evaluate(() => ({ open: !document.getElementById('plus-lost-modal').hidden, focus: document.activeElement && document.activeElement.id }));
          chk(!shut.open && shut.focus === 'plus-lost-open', `${t} #4080: Escape closes it and focus returns to the link`, JSON.stringify(shut));
          /* Review round 1: Escape must work with focus fallen to <body> (the reset disables itself mid-request), and
             Tab must stay inside the dialog (aria-modal). */
          await page.click('#plus-lost-open');
          await page.waitForTimeout(100);
          await page.keyboard.press('Tab');   // Close -> Reset
          await page.keyboard.press('Tab');   // Reset -> wraps to Close
          const wrapped = await page.evaluate(() => document.activeElement && document.activeElement.id);
          await page.evaluate(() => { if (document.activeElement) document.activeElement.blur(); });
          await page.keyboard.press('Escape');
          await page.waitForTimeout(100);
          const bodyEsc = await page.evaluate(() => document.getElementById('plus-lost-modal').hidden);
          chk(wrapped === 'plus-lost-close' && bodyEsc, `${t} #4080: Tab stays inside the dialog, and Escape closes it even with focus on the page`, JSON.stringify({ wrapped, closed: bodyEsc }));
          /* Review round 2: a reset that finishes while the dialog is closed keeps its answer for the next open. */
          /* #6027: this handler waits before it answers, so the answer can land after the browser closed; inside the try,
             its late rejection is caught instead of crashing the check after it passed. */
          await page.route('**/api/remote/second-reset', async (route) => {
            try {
              await new Promise((r) => setTimeout(r, 700));
              // #6611: the engine passes on what the coordinator cleared; a real reset of an enrolled factor says which.
              await route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true,"had":"totp"}' });
            } catch { await route.abort().catch(() => {}); }
          });
          await page.click('#plus-lost-open');
          await page.click('#plus-second-reset');   // arms
          await page.click('#plus-second-reset');   // confirms: the request is out
          await page.keyboard.press('Escape');      // closed while it runs
          await page.waitForTimeout(1200);          // it answers while closed
          await page.click('#plus-lost-open');
          await page.waitForTimeout(150);
          const seen = await page.evaluate(() => { const m = document.getElementById('plus-second-msg'); return { shown: !m.hidden, text: m.textContent }; });
          chk(seen.shown && /second step is off/i.test(seen.text), `${t} #4080: a reset that answered while the dialog was closed is shown on the next open`, JSON.stringify(seen));
          // kosmos#6611: the rendered done message also says every phone and browser signs in again (since kosmos#6605).
          chk(/Every phone and browser will need to sign in again/.test(seen.text), `${t} #6611: the reset's done message says every phone and browser signs in again`, JSON.stringify(seen));
          await page.keyboard.press('Escape');
          if (SHOTS) { await page.setViewportSize({ width: 1400, height: 1000 }); await page.evaluate(() => window.scrollTo(0, 0)); await page.waitForTimeout(200); await page.screenshot({ path: path.join(SHOTS, '4080-connected.png') }); await page.setViewportSize({ width: 1400, height: 950 }); }
          /* The switch pauses: pressing it sends on:false (the route stub answers ok and the next paint re-reads). */
          const put = new Promise((res) => page.on('request', (rq) => { if (/\/api\/remote$/.test(rq.url()) && rq.method() === 'PUT') res(rq.postData()); }));
          await page.click('#plus-switch');
          const body = await Promise.race([put, new Promise((r) => setTimeout(() => r(null), 3000))]);
          chk(body && JSON.parse(body).on === false, `${t} #4080: pressing the switch pauses (PUT on:false)`, String(body));
        }
      }
      if (key === 'off' || key === 'connected' || key === 'down' || key === 'waiting' || key === 'refused') chk(!v.cardShown, `${t} CONTROL: no request, no card`);
      if (key === 'one') {
        chk(v.cardShown && v.reqs === 1, `${t} one request is one card`, String(v.reqs));
        chk(/Windows browser/.test(v.cardText) && !/phone/i.test(v.cardText), `${t} a Windows browser is never called a phone`, v.cardText);
        chk(/Allow only if this code is showing on the device in your hand\./.test(v.cardText) && /\bAllow\b/.test(v.cardText) && /\bNot me\b/.test(v.cardText) && !/Not now|\bDeny\b/.test(v.cardText), `${t} one sentence, Allow / Not me (#4637), no Not now or Deny`, v.cardText);
        chk(v.codes.length === 1 && v.codes[0].t === 'VR-D6' && v.codes[0].label === 'V R, D 6' && v.codes[0].cells === 0 && v.codes[0].h >= 30 && v.codes[0].inside && v.codes[0].nextIsActs && v.codes[0].contrast.ratio >= 4.5, `${t} the code is shown large, once, read out a character at a time, inside its card, directly above Allow (#3952, #4637)`, JSON.stringify(v.codes));
        chk(v.listPending === 0, `${t} the request is not repeated in the devices list`, String(v.listPending));
        chk(v.leftBar, `${t} no solid left bar on the card (#3692)`);
        // #3829 addendum (Josh 20:00): on Kosmos Plus the requests sit directly ABOVE the panel at its width; no top banner.
        chk(v.inPanel && !v.topCardShown && v.asksAbove && Math.abs(v.panelW - v.flowW) <= 2, `${t} the request sits above the panel at the panel's width, not as a top banner`, JSON.stringify({ inPanel: v.inPanel, top: v.topCardShown, above: v.asksAbove, w: [v.panelW, v.flowW] }));
        // Elsewhere: one compact notice at the top that links to Kosmos Plus.
        await page.evaluate(() => showTab('agents'));
        await page.waitForTimeout(300);
        const other = await page.evaluate(() => ({ shown: !document.getElementById('askcard').hidden, text: document.getElementById('askcard').innerText.replace(/\s+/g, ' ').trim(), cards: document.querySelectorAll('#askcard .askreq').length, link: !!document.querySelector('#askcard [data-ask="open"]') }));
        chk(other.shown && other.cards === 0 && other.link && /wants to connect to your Kosmos/.test(other.text), `${t} on another view, only a compact notice with a link`, JSON.stringify(other));
        await page.click('#askcard [data-ask="open"]');
        await page.waitForTimeout(400);
        chk(await page.evaluate(() => !document.getElementById('plus-asks').hidden && document.getElementById('askcard').hidden), `${t} the notice's link opens Kosmos Plus with the request above the panel`);
      }
      if (key === 'one') {
        /* #3978: the rows were rebuilt on every 5-second poll, so focus on Allow was lost. Focus it from
           the keyboard, mark the node, sit through two REAL polls (setInterval 5000, not a direct call),
           and it must be the same node, still focused, with its time still filled in. */
        await page.evaluate(() => { const b = document.querySelector('#plus-ask-rows [data-ask="allow"]'); if (b) { b.focus(); b.__k3978 = 1; } });
        await page.waitForTimeout(10600);
        const f = await page.evaluate(() => {
          const b = document.querySelector('#plus-ask-rows [data-ask="allow"]');
          const a = document.activeElement;
          const ago = document.querySelector('#plus-ask-rows .askwho [data-ask-ago]');
          return { same: !!(b && b.__k3978 === 1), focused: !!(a && a.__k3978 === 1), ago: ago ? ago.textContent : null };
        });
        chk(f.same && f.focused, `${t} #3978: two polls later Allow is the same button and still has keyboard focus`, JSON.stringify(f));
        // The request is two minutes old when the script starts; a slow machine can make it three by now.
        chk(/^\d+ minutes? ago$/.test(f.ago || ''), `${t} #3978: the request's time is filled in place`, JSON.stringify(f));
        /* A REAL change still rewrites the row: the request crosses the hour and fades. Focus must come
           back to its Allow (a new node now, found by what it does and for whom). Aged in the stub the
           route serves, then put back, so the screenshot below is the two-minute-old request. */
        const firstSeen = st.pending[0].first_seen;
        st.pending[0].first_seen = now() - 2 * 3600;
        await page.waitForFunction(() => !!document.querySelector('#plus-ask-rows .askreq.stale'), null, { timeout: 12000 }).catch(() => {});
        const h = await page.evaluate(() => {
          const a = document.activeElement;
          return { stale: !!document.querySelector('#plus-ask-rows .askreq.stale'), allow: !!(a && a.dataset && a.dataset.ask === 'allow' && a.dataset.id === 'd-win'), fresh: !!(a && a.__k3978 !== 1) };
        });
        chk(h.stale && h.allow && h.fresh, `${t} #3978: a request that fades past the hour is rewritten, and focus comes back to its Allow`, JSON.stringify(h));
        st.pending[0].first_seen = firstSeen;
        await page.waitForFunction(() => !document.querySelector('#plus-ask-rows .askreq.stale'), null, { timeout: 12000 }).catch(() => {});
        // The compact notice on another view has the same rebuild; its Review button keeps focus too.
        // #6315: the Review pressed above put this set of requests away, so the notice is brought back first.
        await page.evaluate(() => { try { localStorage.removeItem('kosmos.asknote.dismissed'); } catch (e) {} ASK.noteDismissed = []; });
        await page.evaluate(() => showTab('agents'));
        await page.waitForTimeout(300);
        await page.evaluate(() => { const b = document.querySelector('#askcard [data-ask="open"]'); if (b) { b.focus(); b.__k3978 = 2; } });
        await page.waitForTimeout(10600);
        const g = await page.evaluate(() => { const a = document.activeElement; const b = document.querySelector('#askcard [data-ask="open"]'); return { same: !!(b && b.__k3978 === 2), focused: !!(a && a.__k3978 === 2) }; });
        chk(g.same && g.focused, `${t} #3978: two polls later the notice's Review is the same button and still has keyboard focus`, JSON.stringify(g));
        await page.evaluate(() => { showTab('settings'); });
        await page.click('#s-nav button[data-go="plus"]');
        await page.waitForSelector('#plus-flow', { state: 'visible', timeout: 5000 });
      }
      if (key === 'two') {
        chk(v.reqs === 2 && v.stale === 1, `${t} two cards, the one older than an hour faded`, JSON.stringify({ reqs: v.reqs, stale: v.stale }));
        chk(/Unknown device/.test(v.cardText) && !/\bdevice\b[^s]*\bis asking/.test(v.cardText), `${t} an unnamed request reads "Unknown device"`, v.cardText);
      }
      /* #4794 (part C): a device another of the person's computers allowed names that computer; one this computer
         allowed (allowed_on null) and one from a tunnel without part C (no field) read exactly as before. */
      { const m = Object.fromEntries(v.listMetas);
        chk(/^allowed on windowsbox · let in /.test(m['d-other'] || '') && ['d-mac', 'd-noname'].every((id) => typeof m[id] === 'string' && !/allowed on/.test(m[id])),
          `${t} #4794: a device allowed on another computer says "allowed on windowsbox"; ones allowed here do not`, JSON.stringify(v.listMetas)); }
      /* kosmos#9667: a device allowed from a remote session names the device it was allowed from, as text (the name is the
         device's own, so markup in it is shown, never run); the others do not say it. */
      { const m = Object.fromEntries(v.listMetas);
        chk(/^allowed from MacBook <b> · let in /.test(m['d-from'] || '') && ['d-mac', 'd-noname', 'd-other'].every((id) => typeof m[id] === 'string' && !/allowed from/.test(m[id])),
          `${t} #9667: a device allowed from a remote session says "allowed from MacBook"; the others do not`, JSON.stringify(v.listMetas)); }
      chk(!v.listNames.some((n) => n === 'device') && v.listNames.includes('Unknown device'), `${t} an unnamed devices-list row reads "Unknown device", never just "device"`, JSON.stringify(v.listNames));
      /* #4610 (Josh's ruling 2026-09-29 13:00) reverses ICK's #3829 relabel: this computer's own sign-in is granted by the
         board and never sent to the page, so no row is ever called "This computer (Kosmos app)" here. */
      chk(!v.listNames.includes('This computer (Kosmos app)'), `${t} #4610: no row is relabelled as this computer (the board grants it and never sends it)`, JSON.stringify(v.listNames));
      if (SHOTS) { await page.setViewportSize({ width: 1400, height: 1300 }); await page.evaluate(() => window.scrollTo(0, 0)); await page.waitForTimeout(200); await page.screenshot({ path: path.join(SHOTS, `3829-${key}.png`) }); }
      /* kosmos#9667: Allow sends the code its sheet showed (shown_code), which a remote session's Allow must match. Last,
         after the screenshot, because the press changes the sheet. The route above answers it; nothing is allowed. */
      if (key === 'one') {
        const sent = page.waitForRequest((rq) => /\/api\/remote\/devices\/allow$/.test(rq.url()) && rq.method() === 'POST', { timeout: 5000 }).catch(() => null);
        await page.click('#plus-ask-rows [data-ask="allow"]');
        const rq = await sent;
        const body = rq ? JSON.parse(rq.postData() || '{}') : null;
        chk(!!body && body.device_id === st.pending[0].device_id && body.shown_code === st.pending[0].code,
          `${t} #9667: Allow sends the code the sheet showed`, JSON.stringify(body));
      }
      chk(errs.length === 0, `${t} no page errors`, errs.join(' | '));
      await page.close();
    }
    /* kosmos#6602: the certificate check's line and switch on a connected pane. A finding is said in the warning
       colour (and still said with the check off), a clear check says nothing (the control), and the switch sends
       the opposite of what it showed to its own route. */
    for (const mode of ['foreign', 'clear', 'off-foreign']) {
      const t = `[cert check ${mode}]`;
      const puts = [];
      const cw = mode === 'clear' ? { on: true, state: 'clear', foreign: 0, earlier: 0, beforeRecord: 0, lost: false, lostAt: null, key: null, checkedAt: now(), failing: false }
        : { on: mode !== 'off-foreign', state: 'foreign', foreign: 1, earlier: 0, beforeRecord: 0, lost: false, lostAt: null, key: '0123456789abcdef', checkedAt: now(), failing: false };
      const page = await browser.newPage({ viewport: { width: 1400, height: 950 } });
      const errs = []; page.on('pageerror', (e) => errs.push(e.message));
      const json = (o) => ({ status: 200, contentType: 'application/json', body: JSON.stringify(o) });
      await page.route('**/api/remote', (route, req) => route.fulfill(json(req.method() === 'GET' ? { ...STATES.connected.remote, certWatch: cw } : { ok: true })));
      await page.route('**/api/remote/cert-watch', (route, req) => { puts.push(req.postData() || ''); return route.fulfill(json({ certWatch: cw })); });
      await page.route('**/api/remote/pending', (route) => route.fulfill(json({ devices: [], email: 'you@example.com', self_device_id: 'd-self' })));
      await page.route('**/api/remote/devices**', (route) => route.fulfill(json({ on: true, allowed: [], pending: [], self_device_id: 'd-self' })));
      await page.goto(BASE, { waitUntil: 'networkidle' });
      if (await page.$('#firstrun:not([hidden])')) { await page.keyboard.press('Escape'); await page.waitForTimeout(400); }
      /* kosmos#6613: away from Kosmos+, a finding is raised in the floating stack (first slot), as a fixed warning;
         a clear check raises nothing (the control). Review opens Kosmos+ and puts that finding away. */
      await page.evaluate(() => typeof pollCwNote === 'function' && pollCwNote());
      await page.waitForTimeout(400);
      const note = await page.evaluate(() => { const c = document.querySelector('#cwnote-slot .utoast'); const r = c && c.getBoundingClientRect();
        return { shown: !!(c && r.height > 0), text: c ? c.innerText.replace(/\s+/g, ' ') : '', first: document.getElementById('topnotes').firstElementChild.id }; });
      /* (the else branch below also checks Review's focus lands on the pane's line) */
      chk(note.first === 'cwnote-slot', `${t} #6613: the notice's slot is first in the floating stack`, note.first);
      if (mode === 'clear') {
        chk(!note.shown, `${t} #6613 CONTROL: a clear check raises no notice`, JSON.stringify(note));
        const slotDisplay = await page.evaluate(() => getComputedStyle(document.getElementById('cwnote-slot')).display);
        chk(slotDisplay === 'none', `${t} #6613: the empty slot takes no room (no extra gap in the stack)`, slotDisplay);
      }
      else {
        chk(note.shown && /^Warning: a certificate was issued for this computer's address that this computer did not ask for\./.test(note.text),
          `${t} #6613: away from Kosmos+, the finding is raised as a fixed warning`, JSON.stringify(note));
        await page.click('#cwnote-slot [data-cw="open"]');
        await page.waitForSelector('#plus-flow', { state: 'visible', timeout: 5000 });
        const after = await page.evaluate(() => ({ gone: !document.querySelector('#cwnote-slot .utoast'),
          stored: (localStorage.getItem('kosmos.cwnote.dismissed') || '') }));
        chk(after.gone && /^[0-9a-f]{16}$/.test(after.stored), `${t} #6613: Review opens Kosmos+ and puts that finding away`, JSON.stringify(after));
        await page.waitForTimeout(300);
        const focusOn = await page.evaluate(() => (document.activeElement || {}).id || '');
        chk(focusOn === 'plus-cw-line', `${t} #6613: after Review, keyboard focus is on the pane's line, not lost`, focusOn);
      }
      if (mode === 'clear') {
        await page.evaluate(() => showTab('settings'));
        await page.click('#s-nav button[data-go="plus"]');
      }
      await page.waitForSelector('#plus-flow', { state: 'visible', timeout: 5000 });
      await page.waitForTimeout(500);
      const c = await page.evaluate(() => {
        const line = document.getElementById('plus-cw-line'), row = document.getElementById('plus-cw-row'), sw = document.getElementById('plus-cw-switch');
        return { text: line.textContent, inTree: !line.hidden && !line.closest('[hidden]') && getComputedStyle(line).display !== 'none', state: line.getAttribute('data-state'),
          colour: getComputedStyle(line).color, plain: getComputedStyle(document.getElementById('plus-cw-label')).color,
          rowShown: !!(row && !row.hidden && row.getBoundingClientRect().height > 0), swOn: sw.getAttribute('aria-checked'), swShown: !sw.hidden,
          label: (document.getElementById('plus-cw-label') || {}).textContent || '' };
      });
      chk(c.inTree, `${t} the line stays in the page (a live region, so its first text is announced)`, JSON.stringify(c));
      chk(c.rowShown && c.swShown && /this sends the address to Cert Spotter/.test(c.label), `${t} the switch row shows, and its label says what is sent where`, JSON.stringify(c));
      if (mode === 'clear') {
        chk(c.text === '', `${t} CONTROL: a clear check says nothing`, c.text);
        chk(c.swOn === 'true', `${t} the switch shows on`, c.swOn);
      } else {
        chk(/did not ask for/.test(c.text) && c.state === 'foreign' && c.colour !== c.plain, `${t} a finding is said, in the warning colour`, JSON.stringify(c));
        chk(mode === 'off-foreign' ? (/The check is off\.$/.test(c.text) && c.swOn === 'false') : (!/The check is off/.test(c.text) && c.swOn === 'true'),
          `${t} the switch and the line agree about on or off`, JSON.stringify(c));
        await page.click('#plus-cw-switch');
        await page.waitForTimeout(400);
        chk(puts.length === 1 && JSON.parse(puts[0]).on === (mode === 'off-foreign'), `${t} the switch asks its own route for the opposite of what it showed`, JSON.stringify(puts));
      }
      chk(errs.length === 0, `${t} no page errors`, errs.join(' | '));
      await page.close();
    }
    /* kosmos#6587 (S-7a slice 2a): the service key line on a connected pane. A mismatch is said in the warning colour,
       a listed key says nothing (the control), and the line stays in the page either way (a live region). */
    for (const mode of ['mismatch', 'listed']) {
      const t = `[service keys ${mode}]`;
      const page = await browser.newPage({ viewport: { width: 1400, height: 950 } });
      const errs = []; page.on('pageerror', (e) => errs.push(e.message));
      const json = (o) => ({ status: 200, contentType: 'application/json', body: JSON.stringify(o) });
      await page.route('**/api/remote', (route, req) => route.fulfill(json(req.method() === 'GET' ? { ...STATES.connected.remote, serviceKeys: { state: mode } } : { ok: true })));
      await page.route('**/api/remote/pending', (route) => route.fulfill(json({ devices: [], email: 'you@example.com', self_device_id: 'd-self' })));
      await page.route('**/api/remote/devices**', (route) => route.fulfill(json({ on: true, allowed: [], pending: [], self_device_id: 'd-self' })));
      await page.goto(BASE, { waitUntil: 'networkidle' });
      if (await page.$('#firstrun:not([hidden])')) { await page.keyboard.press('Escape'); await page.waitForTimeout(400); }
      /* kosmos#6587 slice 2b: away from Kosmos+, a mismatch is raised in the floating stack (after the certificate slot); a
         listed key raises nothing. Review opens Kosmos+ and puts keyboard focus on the pane's line. */
      await page.evaluate(() => typeof pollCwNote === 'function' && pollCwNote());
      await page.waitForTimeout(400);
      const note = await page.evaluate(() => { const c = document.querySelector('#sknote-slot .utoast'); const r = c && c.getBoundingClientRect();
        const ids = [...document.getElementById('topnotes').children].map((n) => n.id);
        return { shown: !!(c && r.height > 0), text: c ? c.innerText.replace(/\s+/g, ' ') : '', after: ids.indexOf('sknote-slot') === ids.indexOf('cwnote-slot') + 1 }; });
      chk(note.after, `${t} 2b: the notice's slot follows the certificate slot in the floating stack`, JSON.stringify(note));
      if (mode === 'listed') {
        chk(!note.shown, `${t} 2b CONTROL: a listed key raises no notice`, JSON.stringify(note));
      } else {
        chk(note.shown && /^Warning: the key this computer trusts for the Kosmos\+ service is not on the signed list/.test(note.text),
          `${t} 2b: away from Kosmos+, the mismatch is raised as a fixed warning`, JSON.stringify(note));
        await page.click('#sknote-slot [data-sk="open"]');
        await page.waitForSelector('#plus-flow', { state: 'visible', timeout: 5000 });
        await page.waitForTimeout(300);
        const after = await page.evaluate(() => ({ gone: !document.querySelector('#sknote-slot .utoast'), focus: (document.activeElement || {}).id || '',
          away: sessionStorage.getItem('kosmos.sknote.away') }));
        chk(after.gone && after.focus === 'plus-sk-line' && after.away === '1', `${t} 2b: Review opens Kosmos+, puts the notice away, and focus is on the pane's line`, JSON.stringify(after));
      }
      await page.evaluate(() => showTab('settings'));
      await page.click('#s-nav button[data-go="plus"]');
      await page.waitForSelector('#plus-flow', { state: 'visible', timeout: 5000 });
      await page.waitForTimeout(500);
      const s = await page.evaluate(() => {
        const line = document.getElementById('plus-sk-line');
        return { text: line.textContent, state: line.getAttribute('data-state'), colour: getComputedStyle(line).color,
          plain: getComputedStyle(document.getElementById('plus-cw-label')).color, height: line.getBoundingClientRect().height,
          inTree: !line.hidden && !line.closest('[hidden]') && getComputedStyle(line).display !== 'none' };
      });
      chk(s.inTree, `${t} the line stays in the page (a live region)`, JSON.stringify(s));
      if (mode === 'listed') chk(s.text === '' && s.height === 0, `${t} CONTROL: a listed key says nothing and takes no room`, JSON.stringify(s));
      else chk(/^Warning: the key this computer trusts for the Kosmos\+ service is not on the signed list/.test(s.text) && s.state === 'mismatch'
        && s.colour !== s.plain && s.height > 0, `${t} a mismatch is said, in the warning colour`, JSON.stringify(s));
      chk(errs.length === 0, `${t} no page errors`, errs.join(' | '));
      await page.close();
    }
    /* kosmos#6613: Got it for a lost report. Shown with the lost sentence, it posts the marker it was shown; the answer
       (nothing lost now) hides it, the pane says Noted. and focus is on the check's switch. Control: the clear pane above
       shows no Got it. */
    {
      const t = '[cert check lost]';
      let lost = true; const acks = [];
      const at = now() - 600;
      const cwNow = () => ({ on: true, state: lost ? 'unknown' : 'clear', foreign: 0, earlier: 0, beforeRecord: 0, lost, lostAt: lost ? at : null, key: null, checkedAt: now(), failing: false });
      const page = await browser.newPage({ viewport: { width: 1400, height: 950 } });
      const errs = []; page.on('pageerror', (e) => errs.push(e.message));
      const json = (o) => ({ status: 200, contentType: 'application/json', body: JSON.stringify(o) });
      await page.route('**/api/remote', (route, req) => route.fulfill(json(req.method() === 'GET' ? { ...STATES.connected.remote, certWatch: cwNow() } : { ok: true })));
      await page.route('**/api/remote/cert-watch/ack-lost', (route, req) => { acks.push(req.postData() || ''); lost = false; return route.fulfill(json({ certWatch: cwNow() })); });
      await page.route('**/api/remote/pending', (route) => route.fulfill(json({ devices: [], email: 'you@example.com', self_device_id: 'd-self' })));
      await page.route('**/api/remote/devices**', (route) => route.fulfill(json({ on: true, allowed: [], pending: [], self_device_id: 'd-self' })));
      await page.goto(BASE, { waitUntil: 'networkidle' });
      if (await page.$('#firstrun:not([hidden])')) { await page.keyboard.press('Escape'); await page.waitForTimeout(400); }
      await page.evaluate(() => showTab('settings'));
      await page.click('#s-nav button[data-go="plus"]');
      await page.waitForSelector('#plus-flow', { state: 'visible', timeout: 5000 });
      await page.waitForTimeout(500);
      const before = await page.evaluate(() => ({ line: document.getElementById('plus-cw-line').textContent, ack: !document.getElementById('plus-cw-ack').hidden }));
      chk(before.ack && /could not be read/.test(before.line), `${t} the lost sentence shows with Got it`, JSON.stringify(before));
      await page.click('#plus-cw-ack');
      await page.waitForTimeout(600);
      const after = await page.evaluate(() => ({ ack: !document.getElementById('plus-cw-ack').hidden, line: document.getElementById('plus-cw-line').textContent,
        focus: (document.activeElement || {}).id || '', msg: (document.getElementById('plus-msg') || {}).textContent || '' }));
      chk(acks.length === 1 && JSON.parse(acks[0]).at === at, `${t} Got it posts the marker it was shown`, JSON.stringify(acks));
      chk(!after.ack && after.line === '' && after.focus === 'plus-cw-switch' && /Noted/.test(after.msg), `${t} then it goes, the pane says Noted., and focus is on the switch`, JSON.stringify(after));
      chk(errs.length === 0, `${t} no page errors`, errs.join(' | '));
      await page.close();
    }
    /* #4079: Disconnect this computer. Three outcomes of the engine's /api/remote/forget, each on a connected
       pane: the account was told (the pane goes back to not connected and says it is done), the account could
       not be told (the same, saying the address may still show on the account), and the engine failed (the
       pane stays connected and says so). The confirm is checked to survive the 5-second repaint and to cancel.
       kosmos#6389, 'kept': Kosmos+ could not be reached, so nothing was removed. The pane stays connected, says not
       removed yet with both ways on, and Remove from this computer only sends { anyway: true }. */
    const UNTOLD = 'this computer is forgotten here, but your Kosmos+ account could not be updated (the coordinator did not answer); its address may still show on your account page until you remove it there';
    const KEPT = 'this computer is not removed yet, because your Kosmos+ account could not be reached or did not answer (Kosmos+ unreachable for /v1/mac/retire: connection refused)';
    for (const mode of ['told', 'untold', 'fails', 'kept']) {
      const t = `[disconnect ${mode}]`;
      let enrolled = true; let forgets = 0; const bodies = []; let onNow = true; let keptNow = '';
      const page = await browser.newPage({ viewport: { width: 1400, height: 950 } });
      const errs = []; page.on('pageerror', (e) => errs.push(e.message));
      const json = (o, status) => ({ status: status || 200, contentType: 'application/json', body: JSON.stringify(o) });
      const base = STATES.connected.remote;
      await page.route('**/api/remote', (route, req) => route.fulfill(json(req.method() === 'GET' ? (enrolled ? { ...base, on: onNow, forgetKept: keptNow } : { configured: true, on: false, ok: true, enrolled: false, status: { state: 'off' } }) : { ok: true })));
      await page.route('**/api/remote/pending', (route) => route.fulfill(json({ devices: [], email: 'you@example.com', self_device_id: 'd-self' })));
      await page.route('**/api/remote/devices**', (route) => route.fulfill(json({ on: true, allowed: [], pending: [], self_device_id: 'd-self' })));
      await page.route('**/api/remote/forget', (route, req) => {
        forgets += 1;
        bodies.push(req.postData() || '');
        // The engine switches Plus off before it answers kept, so the next read says off.
        if (mode === 'kept' && !/"anyway":true/.test(req.postData() || '')) { onNow = false; keptNow = KEPT; return route.fulfill(json({ ok: false, kept: true, retired: false, address: ADDR, because: KEPT })); }
        if (mode === 'fails') return route.fulfill(json({ error: 'we could not forget this computer: the tunnel program did not start' }, 500));
        enrolled = false;
        return route.fulfill(json(mode === 'told' ? { ok: true, retired: true, address: ADDR, because: null } : { ok: true, retired: false, address: ADDR, because: UNTOLD }));
      });
      await page.goto(BASE, { waitUntil: 'networkidle' });
      if (await page.$('#firstrun:not([hidden])')) { await page.keyboard.press('Escape'); await page.waitForTimeout(400); }
      await page.evaluate(() => showTab('settings'));
      await page.click('#s-nav button[data-go="plus"]');
      await page.waitForSelector('#plus-flow', { state: 'visible', timeout: 5000 });
      const vis = (sel) => page.evaluate((s) => { const e = document.querySelector(s); return !!(e && !e.closest('[hidden]') && e.getBoundingClientRect().height > 0); }, sel);
      chk(await vis('#plus-forget-go'), `${t} a connected computer shows Remove this computer`);
      chk(!(await vis('#plus-forget-cloud')), `${t} CONTROL (kosmos#7277): not a cloud machine, so no cloud sentence`);
      chk(!(await vis('#plus-forget-ask')), `${t} the confirm is closed to begin with`);
      await page.click('#plus-forget-go');
      await page.waitForTimeout(5600);   // one 5-second repaint of the pane
      chk(await vis('#plus-forget-ask') && await vis('#plus-forget-yes') && !(await vis('#plus-forget-go')), `${t} the confirm opens and is still open after the 5-second repaint`);
      const sure = await page.textContent('#plus-forget-sure');
      chk(/leaves your Kosmos\+ account/.test(sure) && !/\bfreed?\b|free again/i.test(sure) && /connect it again later by signing in/.test(sure), `${t} the confirm says what happens and how to come back`, sure);
      const focusOn = await page.evaluate(() => document.activeElement && document.activeElement.id);
      chk(focusOn === 'plus-forget-no', `${t} opening the confirm puts focus on Cancel, not on Remove`, String(focusOn));
      await page.click('#plus-forget-no');
      chk(!(await vis('#plus-forget-ask')) && await vis('#plus-forget-go') && forgets === 0, `${t} Cancel closes it and nothing was sent`, 'forgets=' + forgets);
      await page.click('#plus-forget-go');
      await page.click('#plus-forget-yes');
      await page.waitForTimeout(700);
      const after = await page.evaluate(() => ({ state1: !document.getElementById('plus-state1').hidden, flow: !document.getElementById('plus-flow').hidden,
        forgot: (document.getElementById('plus-forgot-msg') || {}).textContent || '', forgotShown: !document.getElementById('plus-forgot-msg').hidden,
        inPane: (document.getElementById('plus-forget-msg') || {}).textContent || '' }));
      chk(forgets === 1, `${t} Disconnect sends one request`, 'forgets=' + forgets);   // kept sends its second below
      if (mode === 'told') chk(after.state1 && !after.flow && after.forgotShown && /^This computer is removed from Kosmos\+,/.test(after.forgot) && !/\bfreed?\b/i.test(after.forgot), `${t} the pane goes back to not connected and says it is done`, JSON.stringify(after));
      if (mode === 'untold') chk(after.state1 && !after.flow && after.forgotShown && /could not be updated/.test(after.forgot) && /may still show on your account page/.test(after.forgot) && !/is removed from Kosmos\+/.test(after.forgot), `${t} it says the account could not be told and the address may still show, never "done"`, JSON.stringify(after));
      if (mode === 'fails') chk(!after.state1 && after.flow && /^Removing it did not finish: the tunnel program did not start\. Try again in a moment\.$/.test(after.inPane), `${t} a failed disconnect keeps the connected pane and says it did not finish, in one clean sentence`, JSON.stringify(after));
      if (mode === 'kept') {
        const kept = await page.evaluate(() => ({ text: (document.getElementById('plus-forget-kept-msg') || {}).textContent || '',
          focus: document.activeElement && document.activeElement.id }));
        chk(!after.state1 && after.flow && !after.forgotShown && await vis('#plus-forget-kept') && await vis('#plus-forget-retry') && await vis('#plus-forget-anyway'),
          `${t} nothing was removed: the pane stays connected and offers Try again and Remove from this computer only`, JSON.stringify({ after, kept }));
        chk(/^This computer is not removed yet, because your Kosmos\+ account could not be reached or did not answer \(/.test(kept.text) && /Remote access is paused\./.test(kept.text)
          && /cannot sign in again under that name/.test(kept.text) && !/\.\./.test(kept.text) && !/may still show/.test(kept.text), `${t} it says not removed yet, paused, and what removing it here only would cost`, kept.text);
        chk(kept.focus === 'plus-forget-retry', `${t} focus goes to Try again, not to the destructive choice`, String(kept.focus));
        chk(bodies[0] === '', `${t} the first Remove is a plain one`, JSON.stringify(bodies));
        if (SHOTS) await page.screenshot({ path: path.join(SHOTS, '6389-kept.png') });
        await page.waitForTimeout(5600);   // the 5-second repaint must not take the choice away
        chk(await vis('#plus-forget-kept'), `${t} the choice survives the 5-second repaint`);
        /* A reload (or another tab) still says it: the engine keeps the reason. */
        await page.reload({ waitUntil: 'networkidle' });
        if (await page.$('#firstrun:not([hidden])')) { await page.keyboard.press('Escape'); await page.waitForTimeout(400); }
        await page.evaluate(() => showTab('settings'));
        await page.click('#s-nav button[data-go="plus"]');
        await page.waitForSelector('#plus-flow', { state: 'visible', timeout: 5000 });
        await page.waitForTimeout(700);
        chk(await vis('#plus-forget-kept') && /^This computer is not removed yet/.test(await page.textContent('#plus-forget-kept-msg')),
          `${t} after a reload the pane still says not removed yet`);
        /* Control: switched back on (another tab, say), "Remote access is paused" is no longer true, so the note goes.
           Then Remove again, kept again, to reach the anyway choice. */
        onNow = true; keptNow = '';
        await page.waitForTimeout(5600);
        chk(!(await vis('#plus-forget-kept')), `${t} switched back on, the not-removed-yet note goes at the next repaint`);
        await page.click('#plus-forget-go');
        await page.click('#plus-forget-yes');
        await page.waitForTimeout(700);
        chk(forgets === 2 && await vis('#plus-forget-kept'), `${t} a second plain Remove is kept again`, 'forgets=' + forgets);
        await page.click('#plus-forget-anyway');
        await page.waitForTimeout(700);
        const gone = await page.evaluate(() => ({ state1: !document.getElementById('plus-state1').hidden,
          forgot: (document.getElementById('plus-forgot-msg') || {}).textContent || '', kept: !document.getElementById('plus-forget-kept').hidden }));
        chk(forgets === 3 && /"anyway":true/.test(bodies[2] || '') && !/anyway/.test(bodies[1] || ''), `${t} Remove from this computer only sends anyway`, JSON.stringify(bodies));
        chk(gone.state1 && !gone.kept && /may still show on your account page/.test(gone.forgot), `${t} after it, the pane is not connected and says the address may still show`, JSON.stringify(gone));
      }

      if (SHOTS && mode !== 'fails') { await page.screenshot({ path: path.join(SHOTS, `4079-after-${mode}.png`) }); }
      chk(errs.length === 0, `${t} no page errors`, errs.join(' | '));
      await page.close();
    }
    /* kosmos#7277 (option (a) on the card): on a Kosmos cloud machine Kosmos+ is the only way in, so Remove this computer
       would leave the person no way back. The row offers no Remove and says why beside View account, and the real
       route refuses. CONTROL: every pane above is not a cloud machine and offers Remove. */
    {
      const t = '[cloud machine]';
      const cm = require('../../engine/cloudmachine');
      const real = cm.isCloudMachine;
      cm.isCloudMachine = () => true;
      try {
        const page = await browser.newPage({ viewport: { width: 1400, height: 950 } });
        const errs = []; page.on('pageerror', (e) => errs.push(e.message));
        const json = (o) => ({ status: 200, contentType: 'application/json', body: JSON.stringify(o) });
        const base = STATES.connected.remote;
        // GET only: the PUT below must reach the real route (it is the refusal under test).
        await page.route('**/api/remote', (route, req) => (req.method() === 'GET' ? route.fulfill(json({ ...base, on: true })) : route.continue()));
        await page.route('**/api/remote/pending', (route) => route.fulfill(json({ devices: [], email: 'you@example.com', self_device_id: 'd-self' })));
        await page.route('**/api/remote/devices**', (route) => route.fulfill(json({ on: true, allowed: [], pending: [], self_device_id: 'd-self' })));
        await page.goto(BASE, { waitUntil: 'networkidle' });
        if (await page.$('#firstrun:not([hidden])')) { await page.keyboard.press('Escape'); await page.waitForTimeout(400); }
        await page.evaluate(() => showTab('settings'));
        await page.click('#s-nav button[data-go="plus"]');
        await page.waitForSelector('#plus-flow', { state: 'visible', timeout: 5000 });
        await page.waitForTimeout(700);
        const vis = (sel) => page.evaluate((s) => { const e = document.querySelector(s); return !!(e && !e.closest('[hidden]') && e.getBoundingClientRect().height > 0); }, sel);
        chk(await page.evaluate(() => onCloudMachine()), `${t} premise: the page knows it is a cloud machine`);
        chk(!(await vis('#plus-forget-go')), `${t} no Remove this computer`);
        const why = await page.textContent('#plus-forget-cloud');
        chk(await vis('#plus-forget-cloud') && /Kosmos cloud machine/.test(why) && /no way back/.test(why) && /cancel it from your account/.test(why),
          `${t} the row says why, and where to stop using it`, why);
        chk(await vis('#plus-account'), `${t} View account is beside it`);
        chk(!(await vis('#plus-switch')) && await vis('#plus-pill'), `${t} the on switch is not offered (switching off would lock them out); the pill still shows`);
        await page.waitForTimeout(5600);   // a 5-second repaint keeps it so
        chk(!(await vis('#plus-forget-go')) && await vis('#plus-forget-cloud'), `${t} still so after the 5-second repaint`);
        if (SHOTS) await page.screenshot({ path: path.join(SHOTS, '7277-cloud.png') });
        const got = await page.evaluate(async () => { const r = await fetch('/api/remote/forget', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }); return { s: r.status, b: await r.json().catch(() => null) }; });
        chk(got.s === 409 && got.b && got.b.cloud === true && /no way back/.test(got.b.error), `${t} the real route refuses too`, JSON.stringify(got));
        const off = await page.evaluate(async () => { const r = await fetch('/api/remote', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ on: false }) }); return { s: r.status, b: await r.json().catch(() => null) }; });
        chk(off.s === 409 && off.b && off.b.cloud === true, `${t} and switching remote access off is refused`, JSON.stringify(off));
        chk(errs.length === 0, `${t} no page errors`, errs.join(' | '));
        await page.close();
      } finally { cm.isCloudMachine = real; }
    }
  } finally {
    await browser.close();
    server.close();
    fleet.restore();
  }
  if (fail.length) { console.error('render-plus-panel-3829: ' + fail.length + ' check(s) failed'); process.exit(1); }
  console.log('render-plus-panel-3829: the connected panel and the request cards read and look as designed.');
})().catch((err) => {
  console.error('FAIL  render-plus-panel-3829: the check itself threw: ' + (err && err.message ? err.message.split('\n')[0] : err));
  process.exit(1);
});
