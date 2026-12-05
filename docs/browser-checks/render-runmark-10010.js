'use strict';
// Browser-check-surface: s7-taskbar s7-tapp s7-tk

/**
 * kosmos#10010: the running mark under the Kosmos tile in the Windows first-run taskbar drawing (the success screen,
 * #3324) reads at a glance: at least 20x4 px and at least 3:1 against what is painted around it (WCAG 1.4.11, a
 * graphic), in light and dark, chosen in Settings or by the system. Its colour and ground alone measured 1.87:1 in light
 * and 2.47:1 in dark (the old-drawing control below), and it was drawn over the icon itself: `#firstrun .fc-k` (the header icon, 42px) outranked the tile's 34px rule,
 * so the icon spilled out of its tile and the mark sat on its gold.
 *
 * 🔑 THE GROUND IS READ OFF THE SCREEN, NOT WORKED OUT FROM CSS. The mark hangs under the tile, inside the tile's drop
 * shadow; the first version of this check composited the taskbar's background colour, never saw the shadow, and
 * reported 3.52:1 for a mark painted at about 2.5:1 (blind review 1). Now: the mark's own painted colour is read at its
 * centre, then the mark is hidden and every pixel of its box and of the one-pixel ring around it is read (review 2:
 * the row just above it sat in the tile's shadow), and the WORST ratio counts.
 *
 * Controls: the arithmetic (black on white is exactly 21); the pixel reader sees a shadow (on the old drawing the
 * ground it reads under the mark is darker than the taskbar's own colour); and the old drawing fails this check.
 *
 * Hermetic: web/index.html over file://, no board; the page's fetches are stubbed before it loads.
 *
 *   HEADED=0 NODE_PATH="$HOME/work/pw-runtime/node_modules" node docs/browser-checks/render-runmark-10010.js
 */
const nodePath = require('node:path');
const zlib = require('node:zlib');
let pw;
try { pw = require('playwright'); }
catch { console.log('render-runmark-10010: playwright is not on NODE_PATH - SKIPPED, not passed.'); process.exit(0); }

const PAGE = require('node:url').pathToFileURL(nodePath.join(__dirname, '..', '..', 'web', 'index.html')).href;
const fails = [];
const say = (ok, label, extra) => { console.log((ok ? 'PASS  ' : 'FAIL  ') + label + (extra ? '  ' + extra : '')); if (!ok) fails.push(label); };

const lum = (c) => { const f = c.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * f[0] + 0.7152 * f[1] + 0.0722 * f[2]; };
const ratio = (a, b) => { const A = lum(a), B = lum(b); return (Math.max(A, B) + 0.05) / (Math.min(A, B) + 0.05); };

/* One screen pixel, as the engine composited it (render-help-tips-3574's reader): a 1x1 PNG row is its filter byte
   then the pixel, and every PNG filter decodes a lone pixel to its raw bytes, so no decoder is needed. */
const pixel = async (page, x, y) => {
  const buf = await page.screenshot({ clip: { x, y, width: 1, height: 1 } });
  if (buf[24] !== 8 || (buf[25] !== 2 && buf[25] !== 6) || buf[28] !== 0) throw new Error('pixel: not an 8-bit, non-interlaced RGB(A) PNG');
  const idat = [];
  for (let o = 8; o < buf.length;) { const len = buf.readUInt32BE(o), type = buf.toString('ascii', o + 4, o + 8); if (type === 'IDAT') idat.push(buf.subarray(o + 8, o + 8 + len)); o += 12 + len; }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  return [raw[1], raw[2], raw[3]];
};

/* In the page: stamp Windows, show the success screen's taskbar, put the tile in view, and say where the mark is.
   `old` puts back the pre-#10010 drawing (the mark 16x3 in the deep gold, the light-gold dark rule, the lighter dark
   taskbar, the tile's heavier shadow and the 42px icon) for the control. */
const SETUP = ({ theme, old, shadowOnly }) => {
  const meta = document.querySelector('meta[name="kosmos-platform"]');
  if (meta) meta.setAttribute('content', 'win32');
  if (typeof applyPlatformCopy === 'function') applyPlatformCopy(document);
  if (theme) document.documentElement.setAttribute('data-theme', theme); else document.documentElement.removeAttribute('data-theme');
  if (old) {
    const s = document.createElement('style');
    s.textContent = '.s7-tapp.s7-tk::after{width:16px!important;height:3px!important;background:#b88920!important}'
      + ':root[data-theme="dark"] .s7-tapp.s7-tk::after{background:#e3b341!important}'
      + ':root[data-theme="dark"] .s7-taskbar{background:rgba(38,38,42,.62)!important}'
      + '.s7-tapp.s7-tk{box-shadow:0 3px 10px rgba(0,0,0,.28)!important}'
      + '.s7-tapp.s7-tk::after{bottom:-6px!important}';
    // Not the 42px icon: this control is about the mark's colour and ground; the icon arm above catches the icon.
    document.head.appendChild(s);
  }
  if (shadowOnly) {   // today's drawing with one old piece put back: the heavier tile shadow, or (review 3) the 42px icon
    const s = document.createElement('style');
    s.textContent = shadowOnly === 'icon'
      ? '#firstrun .s7-tapp.s7-tk .fc-k{width:42px!important;height:42px!important;flex:0 0 42px!important}'
      : '.s7-tapp.s7-tk{box-shadow:0 3px 10px rgba(0,0,0,.28)!important}';
    document.head.appendChild(s);
  }
  const tile = document.querySelector('.s7-taskbar .s7-tapp.s7-tk');
  if (!tile) return { error: 'no Kosmos tile in the taskbar drawing' };
  for (let n = tile; n; n = n.parentElement) {
    n.removeAttribute('hidden');
    if (getComputedStyle(n).display === 'none') n.style.display = 'block';
  }
  tile.scrollIntoView({ block: 'center', inline: 'center' });
  const box = tile.getBoundingClientRect();
  const after = getComputedStyle(tile, '::after');
  const w = parseFloat(after.width), h = parseFloat(after.height), below = parseFloat(after.bottom);
  const mark = { left: box.left + box.width / 2 - w / 2, top: box.bottom - below - h, width: w, height: h };
  const icon = tile.querySelector('.fc-k');
  const ib = icon ? icon.getBoundingClientRect() : null;
  const bar = tile.closest('.s7-taskbar');
  const bb = bar.getBoundingClientRect();
  const parse = (c) => { const m = String(c).match(/[\d.]+/g); return m ? { r: +m[0], g: +m[1], b: +m[2], a: m.length > 3 ? +m[3] : 1 } : null; };
  const over = (t, u) => ({ r: t.a * t.r + (1 - t.a) * u.r, g: t.a * t.g + (1 - t.a) * u.g, b: t.a * t.b + (1 - t.a) * u.b, a: 1 });
  // The taskbar's own colour (its background over the first opaque ancestor), for the shadow control only.
  const stack = [];
  for (let n = bar; n; n = n.parentElement) { const c = parse(getComputedStyle(n).backgroundColor); if (c && c.a > 0) { stack.push(c); if (c.a === 1) break; } }
  let flat = stack.length && stack[stack.length - 1].a === 1 ? stack.pop() : { r: 255, g: 255, b: 255, a: 1 };
  while (stack.length) flat = over(stack.pop(), flat);
  return {
    w, h, content: after.content, mark,
    drawn: box.width > 0 && box.height > 0,
    flat: [flat.r, flat.g, flat.b].map(Math.round),
    iconInTile: !!ib && ib.left >= box.left - 0.5 && ib.top >= box.top - 0.5 && ib.right <= box.right + 0.5 && ib.bottom <= box.bottom + 0.5,
    clearOfIcon: !!ib && mark.top >= ib.bottom - 0.5,
    onTaskbar: mark.top + h <= bb.bottom + 0.5 && mark.left >= bb.left && mark.left + w <= bb.right,
    says: (ib ? 'icon ' + [ib.left, ib.top, ib.right, ib.bottom].map(Math.round).join(',') : 'no icon') + ' tile ' + [box.left, box.top, box.right, box.bottom].map(Math.round).join(',') + ' mark ' + [mark.left, mark.top, mark.left + w, mark.top + h].map(Math.round).join(','),
  };
};

(async () => {
  const browser = await pw.chromium.launch({ headless: process.env.HEADED === '0' });
  const errs = [];
  /* The mark's painted colour at its centre, then (the mark hidden) every pixel of its box: the worst ratio. */
  const read = async (scheme, theme, old, shadowOnly) => {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    page.on('pageerror', (e) => errs.push(e.message));
    await page.addInitScript(() => {
      window.setInterval = () => 0;
      window.fetch = async () => new Response('{"agents":[]}', { status: 200, headers: { 'content-type': 'application/json' } });
    });
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto(PAGE);
    const r = await page.evaluate(SETUP, { theme, old, shadowOnly });
    if (r.error) { await page.close(); return r; }
    const m = r.mark;
    const cx = Math.floor(m.left + m.width / 2), cy = Math.floor(m.top + m.height / 2);
    r.markPx = await pixel(page, cx, cy);
    await page.evaluate(() => { const s = document.createElement('style'); s.textContent = '.s7-tapp.s7-tk::after{visibility:hidden!important}'; document.head.appendChild(s); });
    /* Every pixel the mark covers (edges rounded, so a 97%-covered row counts) and the one-pixel ring around it: what
       is painted beside the mark is its ground as much as what is under it (WCAG 1.4.11, adjacent colours). */
    let worst = Infinity, at = null, darkest = null;
    for (let y = Math.round(m.top) - 1; y <= Math.round(m.top + m.height); y++) {
      for (let x = Math.round(m.left) - 1; x <= Math.round(m.left + m.width); x++) {
        const g = await pixel(page, x, y);
        const k = ratio(r.markPx, g);
        if (k < worst) { worst = k; at = g; }
        if (!darkest || lum(g) < lum(darkest)) darkest = g;
      }
    }
    r.ratio = worst; r.ground = at; r.darkest = darkest;
    await page.close();
    return r;
  };
  const cases = [['light', 'light', 'light (Settings)'], ['dark', 'dark', 'dark (Settings)'], ['light', null, 'light (the system)'], ['dark', null, 'dark (the system)'], ['dark', 'light', 'light chosen on a dark system'], ['light', 'dark', 'dark chosen on a light system']];
  for (const [scheme, theme, label] of cases) {
    const r = await read(scheme, theme, false);
    if (r.error) { say(false, label + ': ' + r.error); continue; }
    say(r.drawn && r.content !== 'none', label + ': the Kosmos tile and its mark are drawn');
    say(r.iconInTile, label + ': the Kosmos icon stays inside its tile (the first-run header icon rule does not reach it)', r.says);
    say(r.clearOfIcon && r.onTaskbar, label + ': the mark sits on the taskbar, below the icon', r.says);
    say(r.w >= 20 && r.h >= 4, label + ': the mark is at least 20x4 px', r.w + 'x' + r.h);
    say(r.ratio >= 3, label + ': the mark is at least 3:1 against every pixel painted under it and in the ring around it', r.ratio.toFixed(2) + ':1 worst, rgb(' + r.markPx.join(', ') + ') on rgb(' + (r.ground || []).join(', ') + ')');
  }
  say(Math.abs(ratio([0, 0, 0], [255, 255, 255]) - 21) < 1e-9, 'CONTROL: black on white measures exactly 21:1');
  const oldLight = await read('light', 'light', true);
  /* The icon stays in its tile here, so what the reader finds darker than the taskbar can only be the shadow. */
  const heavy = await read('light', 'light', false, true);
  say(!heavy.error && heavy.clearOfIcon && lum(heavy.darkest) < lum(heavy.flat) - 0.03 && heavy.ratio < 3,
    'CONTROL: the pixel reader sees a shadow: with only the old tile shadow put back, the ground under the mark reads darker than the taskbar\'s own colour and the mark fails',
    heavy.error || ('read rgb(' + heavy.darkest.join(', ') + '), taskbar rgb(' + heavy.flat.join(', ') + '), ' + heavy.ratio.toFixed(2) + ':1'));
  const bigIcon = await read('light', 'light', false, 'icon');   // review 3: the icon arm can fail
  say(!bigIcon.error && bigIcon.iconInTile === false, 'CONTROL: with the old 42px icon put back alone, the icon arm fails', bigIcon.error || bigIcon.says);
  for (const [scheme, theme, label, r0] of [['light', 'light', 'light', oldLight], ['dark', 'dark', 'dark', null]]) {
    const r = r0 || await read(scheme, theme, true);
    say(!r.error && r.ratio < 3 && r.w === 16 && r.h === 3, 'CONTROL: the old drawing measures under 3:1 in ' + label + ', so the check can fail', r.error || (r.ratio.toFixed(2) + ':1, ' + r.w + 'x' + r.h));
  }
  say(errs.length === 0, 'no page errors', errs.join(' | '));
  await browser.close();
  console.log(fails.length ? 'FAILED: ' + fails.length : 'ALL PASS');
  process.exit(fails.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
