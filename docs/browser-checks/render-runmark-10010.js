'use strict';
// Browser-check-surface: s7-taskbar s7-tapp s7-tk

/**
 * kosmos#10010: the running mark under the Kosmos tile in the Windows first-run taskbar drawing (the success screen,
 * #3324) reads at a glance: at least 20x4 px and at least 3:1 against the taskbar it sits on (WCAG 1.4.11, a graphic),
 * in light and dark, chosen in Settings or by the system. It was 16x3 px at 2.62:1 in light and 2.25:1 in dark, and
 * drawn over the icon itself: `#firstrun .fc-k` (the header icon, 42px) outranked the tile's 34px rule, so the icon
 * spilled out of its tile and the mark sat on its gold. So the check also asserts the icon stays in its tile and the
 * mark sits on the taskbar below it, which is what makes the taskbar the right ground.
 *
 * The ground is computed, not assumed: the taskbar is translucent, so its colour is composited over the nearest
 * opaque ancestor (the always-white first-run card), as contrast.js does. The arithmetic is checked (black on white
 * is exactly 21), and the instrument is checked against the old mark, which must measure under 3:1 here.
 *
 * Hermetic: web/index.html over file://, no board; the page's fetches are stubbed before it loads.
 *
 *   HEADED=0 NODE_PATH="$HOME/work/pw-runtime/node_modules" node docs/browser-checks/render-runmark-10010.js
 */
const nodePath = require('node:path');
let pw;
try { pw = require('playwright'); }
catch { console.log('render-runmark-10010: playwright is not on NODE_PATH - SKIPPED, not passed.'); process.exit(0); }

const PAGE = require('node:url').pathToFileURL(nodePath.join(__dirname, '..', '..', 'web', 'index.html')).href;
const fails = [];
const say = (ok, label, extra) => { console.log((ok ? 'PASS  ' : 'FAIL  ') + label + (extra ? '  ' + extra : '')); if (!ok) fails.push(label); };

/* In the page: stamp Windows, show the success screen's taskbar, and measure the mark. `old` re-applies the
   pre-#10010 mark (16x3, the deep gold; the light-gold dark rule and the lighter dark taskbar) for the control. */
const MEASURE = ({ theme, old }) => {
  const meta = document.querySelector('meta[name="kosmos-platform"]');
  if (meta) meta.setAttribute('content', 'win32');
  if (typeof applyPlatformCopy === 'function') applyPlatformCopy(document);
  if (theme) document.documentElement.setAttribute('data-theme', theme); else document.documentElement.removeAttribute('data-theme');
  if (old) {
    const s = document.createElement('style');
    s.textContent = '.s7-tapp.s7-tk::after{width:16px!important;height:3px!important;background:#b88920!important}'
      + ':root[data-theme="dark"] .s7-tapp.s7-tk::after{background:#e3b341!important}'
      + ':root[data-theme="dark"] .s7-taskbar{background:rgba(38,38,42,.62)!important}';
    document.head.appendChild(s);
  }
  const tile = document.querySelector('.s7-taskbar .s7-tapp.s7-tk');
  if (!tile) return { error: 'no Kosmos tile in the taskbar drawing' };
  for (let n = tile; n; n = n.parentElement) {
    n.removeAttribute('hidden');
    if (getComputedStyle(n).display === 'none') n.style.display = 'block';
  }
  const parse = (c) => { const m = String(c).match(/[\d.]+/g); return m ? { r: +m[0], g: +m[1], b: +m[2], a: m.length > 3 ? +m[3] : 1 } : null; };
  const lum = (c) => { const f = [c.r, c.g, c.b].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * f[0] + 0.7152 * f[1] + 0.0722 * f[2]; };
  const over = (t, u) => ({ r: t.a * t.r + (1 - t.a) * u.r, g: t.a * t.g + (1 - t.a) * u.g, b: t.a * t.b + (1 - t.a) * u.b, a: 1 });
  const ratio = (a, b) => { const A = lum(a), B = lum(b); return (Math.max(A, B) + 0.05) / (Math.min(A, B) + 0.05); };
  // The mark hangs below the tile, over the taskbar's own padding: the taskbar is its ground.
  const stack = [];
  for (let n = tile.closest('.s7-taskbar'); n; n = n.parentElement) {
    const c = parse(getComputedStyle(n).backgroundColor);
    if (c && c.a > 0) { stack.push(c); if (c.a === 1) break; }
  }
  let ground = stack.length && stack[stack.length - 1].a === 1 ? stack.pop() : (parse(getComputedStyle(document.body).backgroundColor) || { r: 255, g: 255, b: 255, a: 1 });
  while (stack.length) ground = over(stack.pop(), ground);
  const after = getComputedStyle(tile, '::after');
  const mark = parse(after.backgroundColor);
  const box = tile.getBoundingClientRect();
  /* The ground above is the taskbar only if the mark sits on it: below the icon and inside the taskbar. The mark's
     box is worked out from its own rules (centred, `bottom` below the tile); a pseudo-element has no rect of its own. */
  const icon = tile.querySelector('.fc-k');
  const ib = icon ? icon.getBoundingClientRect() : null;
  const bar = tile.closest('.s7-taskbar').getBoundingClientRect();
  const mh = parseFloat(after.height), mw = parseFloat(after.width), below = parseFloat(after.bottom);
  const markTop = box.bottom - below - mh, markBottom = box.bottom - below;
  const geometry = {
    iconInTile: !!ib && ib.left >= box.left - 0.5 && ib.top >= box.top - 0.5 && ib.right <= box.right + 0.5 && ib.bottom <= box.bottom + 0.5,
    clearOfIcon: !!ib && markTop >= ib.bottom - 0.5,
    onTaskbar: markBottom <= bar.bottom + 0.5 && box.left + box.width / 2 - mw / 2 >= bar.left && box.left + box.width / 2 + mw / 2 <= bar.right,
    says: (ib ? 'icon ' + [ib.left, ib.top, ib.right, ib.bottom].map(Math.round).join(',') : 'no icon') + ' tile ' + [box.left, box.top, box.right, box.bottom].map(Math.round).join(',') + ' mark top ' + Math.round(markTop) + ' bottom ' + Math.round(markBottom) + ' taskbar bottom ' + Math.round(bar.bottom),
  };
  return {
    geometry,
    w: parseFloat(after.width), h: parseFloat(after.height), content: after.content, mark: after.backgroundColor,
    ground: [ground.r, ground.g, ground.b].map(Math.round), ratio: mark && mark.a === 1 ? ratio(mark, ground) : 0,
    drawn: box.width > 0 && box.height > 0,
    ctl: { bw: ratio({ r: 0, g: 0, b: 0 }, { r: 255, g: 255, b: 255 }), faint: ratio(over({ r: 0, g: 0, b: 0, a: 0.05 }, { r: 255, g: 255, b: 255 }), { r: 255, g: 255, b: 255 }) },
  };
};

(async () => {
  const browser = await pw.chromium.launch({ headless: process.env.HEADED === '0' });
  const errs = [];
  const read = async (scheme, theme, old) => {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    page.on('pageerror', (e) => errs.push(e.message));
    await page.addInitScript(() => {
      window.setInterval = () => 0;
      window.fetch = async () => new Response('{"agents":[]}', { status: 200, headers: { 'content-type': 'application/json' } });
    });
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto(PAGE);
    const r = await page.evaluate(MEASURE, { theme, old });
    await page.close();
    return r;
  };
  const cases = [['light', 'light', 'light (Settings)'], ['dark', 'dark', 'dark (Settings)'], ['light', null, 'light (the system)'], ['dark', null, 'dark (the system)'], ['dark', 'light', 'light chosen on a dark system']];
  let ctl = null;
  for (const [scheme, theme, label] of cases) {
    const r = await read(scheme, theme, false);
    if (r.error) { say(false, label + ': ' + r.error); continue; }
    ctl = r.ctl;
    say(r.drawn && r.content !== 'none', label + ': the Kosmos tile and its mark are drawn');
    say(r.geometry.iconInTile, label + ': the Kosmos icon stays inside its tile (the first-run header icon rule does not reach it)', r.geometry.says);
    say(r.geometry.clearOfIcon && r.geometry.onTaskbar, label + ': the mark sits on the taskbar, below the icon, so the taskbar is its ground', r.geometry.says);
    say(r.w >= 20 && r.h >= 4, label + ': the mark is at least 20x4 px', r.w + 'x' + r.h);
    say(r.ratio >= 3, label + ': the mark is at least 3:1 against the taskbar', r.ratio.toFixed(2) + ':1, ' + r.mark + ' on rgb(' + r.ground.join(', ') + ')');
  }
  say(!!ctl && Math.abs(ctl.bw - 21) < 1e-9, 'CONTROL: black on white measures exactly 21:1', ctl && String(ctl.bw));
  say(!!ctl && ctl.faint < 1.2, 'CONTROL: a 5% ink over white measures near 1:1, not near 21 (the alpha is composited)', ctl && ctl.faint.toFixed(2));
  for (const [scheme, theme, label] of [['light', 'light', 'light'], ['dark', 'dark', 'dark']]) {
    const r = await read(scheme, theme, true);
    say(!r.error && r.ratio < 3 && r.w === 16 && r.h === 3, 'CONTROL: the old mark measures under 3:1 in ' + label + ', so the instrument can fail', r.error || (r.ratio.toFixed(2) + ':1, ' + r.w + 'x' + r.h));
  }
  say(errs.length === 0, 'no page errors', errs.join(' | '));
  await browser.close();
  console.log(fails.length ? 'FAILED: ' + fails.length : 'ALL PASS');
  process.exit(fails.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
