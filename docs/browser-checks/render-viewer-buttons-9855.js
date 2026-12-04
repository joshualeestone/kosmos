// Browser-check-surface: pv-x pv-pg pv-pager
// Browser-check-functions: pvPdfPager icon
'use strict';

/**
 * kosmos#9855 (Josh, 2026-12-03 21:35): in the full-page file viewer the X in the round close button sat low. Measured
 * on his Mac screenshot: centred left to right, 2.5pt low on a 40pt circle. The cause: the button held a TYPED
 * multiplication sign (`&times;` at 26px/1), which sits where the font puts it in the line, not in the middle of the
 * box, and where that is changes with the font a computer falls back to.
 *
 * The fix uses the board's icon set (Lucide x, chevron-left, chevron-right via icon()) for the X and the PDF page
 * arrows (.pv-pg, which held typed ‹ ›), centred by a grid.
 *
 * This opens the real viewer (the real web/index.html, every /api call stubbed, as render-preview-zoom-9470 does) on a
 * three-page PDF, so the X and both page arrows are on screen, and measures each button's INK: a 2x screenshot of the
 * button, the box of its bright pixels, and that box's centre against the button's centre. Pixels, not element boxes,
 * because a typed glyph's box is not where its ink is, and the control below must be measured the same way.
 *   B1  the X's ink is centred in its circle within TOL_PX on both axes;
 *   B2  each page arrow's ink is centred in its circle within TOL_PX vertically, and within ARROW_TOL_PX across (a
 *       chevron's path is centred on the viewBox; the allowance is for anti-aliasing at the stroke's point);
 *   B3  the buttons hold no typed character: their text is empty, the label is the aria-label;
 *   B4  the X is 44px on touch and 40px with a pointer (Mona), its centre 34px from the top and right edges in both, its
 *       icon 20px in both; the phone context must report (pointer: coarse), so the 44 size is really the one measured;
 *   CONTROL: in the same page the X's icon is pushed 2px down (padding-top: 4px under the grid), and B1's own
 *       measurement must then FAIL, so a pass is not a measurement that cannot see the fault. The stand-in does not
 *       depend on any font, so the control cannot go red on a runner whose fonts differ.
 *   OLD (printed, not asserted): the X as it was on main (the typed character at 26px/1, the browser's own display and
 *       padding, 40px). Measured 2026-12-03 on this Mac: dy 2.50 in Chromium, 2.00 in WebKit, every size and scheme;
 *       Josh saw 2.5pt. It depends on the fonts present, so it is shown for the record only.
 * The scheme is not expected to matter (the stage and buttons are the same in both); both are shot because the board's
 * scheme rules are many and a future one could reach the viewer.
 * At desktop and phone sizes, light and dark. ENGINES=chromium,webkit (default both: the Mac app is a WKWebView,
 * the Windows app's engine is Chromium).
 *
 *   HEADED=0 NODE_PATH="$HOME/work/pw-runtime/node_modules" node docs/browser-checks/render-viewer-buttons-9855.js
 */
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
let pw;
try { pw = require('playwright'); } catch { console.log('SKIPPED  render-viewer-buttons-9855: playwright is not installed (set NODE_PATH)'); process.exit(0); }

const ENGINES = (process.env.ENGINES || 'chromium,webkit').split(',').map((s) => s.trim()).filter(Boolean);
if (!ENGINES.length || !ENGINES.every((e) => ['chromium', 'webkit'].includes(e))) { console.log('FAIL  render-viewer-buttons-9855: ENGINES names an unknown engine'); process.exit(1); }
const HTML = fs.readFileSync(path.join(__dirname, '..', '..', 'web', 'index.html'), 'utf8');
const PDF_ID = 'f6'.repeat(12);
const TOL_PX = 0.5;        // CSS px, the card's bound
const ARROW_TOL_PX = 0.75; // CSS px, across only, for a chevron's anti-aliased point
const SCALE = 2;
let failed = 0; let passed = 0;
const say = (ok, what, extra) => { if (ok) passed++; else failed++; console.log((ok ? 'PASS  ' : 'FAIL  ') + what + (extra ? '  ' + extra : '')); };

/* An 8-bit, non-interlaced RGB or RGBA PNG (what Playwright writes) to rows of [r, g, b]. All five row filters. */
function decode(buf) {
  const w = buf.readUInt32BE(16); const h = buf.readUInt32BE(20);
  if (buf[24] !== 8 || (buf[25] !== 2 && buf[25] !== 6) || buf[28] !== 0) throw new Error('decode: not an 8-bit non-interlaced RGB(A) PNG');
  const bpp = buf[25] === 6 ? 4 : 3;
  const idat = [];
  for (let o = 8; o < buf.length;) { const len = buf.readUInt32BE(o); const type = buf.toString('ascii', o + 4, o + 8); if (type === 'IDAT') idat.push(buf.subarray(o + 8, o + 8 + len)); o += 12 + len; }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = w * bpp; const out = Buffer.alloc(h * stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)]; const src = y * (stride + 1) + 1; const dst = y * stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? out[dst + x - bpp] : 0; const b = y ? out[dst - stride + x] : 0; const c = (x >= bpp && y) ? out[dst - stride + x - bpp] : 0;
      let v = raw[src + x];
      if (f === 1) v += a; else if (f === 2) v += b; else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) { const p = a + b - c; const pa = Math.abs(p - a); const pb = Math.abs(p - b); const pc = Math.abs(p - c); v += (pa <= pb && pa <= pc) ? a : (pb <= pc ? b : c); }
      out[dst + x] = v & 0xff;
    }
  }
  return { w, h, at: (x, y) => { const i = y * stride + x * bpp; return [out[i], out[i + 1], out[i + 2]]; } };
}

/* The ink of a white mark on the button's dark circle: the box of pixels clearly brighter than the circle, in CSS px
   from the button's centre. Only the inner 70% of the circle is read, so the circle's own edge never counts. */
async function inkOffset(pg, selector) {
  const el = await pg.$(selector);
  const r = await el.boundingBox();
  /* A clip on whole CSS pixels, two wider each side, so nothing rounds it; the button's centre is placed in the image
     from its own rect, which may sit on a fraction (the pager is centred on text). */
  const c = { x: Math.floor(r.x) - 2, y: Math.floor(r.y) - 2 };
  c.width = Math.ceil(r.x + r.width) + 2 - c.x; c.height = Math.ceil(r.y + r.height) + 2 - c.y;
  const png = await pg.screenshot({ clip: c, scale: 'device' });
  const img = decode(png);
  const k0 = img.w / c.width;
  const cx = (r.x - c.x + r.width / 2) * k0; const cy = (r.y - c.y + r.height / 2) * k0; const rad = Math.min(r.width, r.height) * k0 * 0.35;
  let bg = 255;
  for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) { if (Math.hypot(x + 0.5 - cx, y + 0.5 - cy) > rad) continue; const [R, G, B] = img.at(x, y); bg = Math.min(bg, (R + G + B) / 3); }
  const cut = bg + (255 - bg) * 0.5;
  let x0 = Infinity; let x1 = -Infinity; let y0 = Infinity; let y1 = -Infinity; let n = 0;
  for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) {
    if (Math.hypot(x + 0.5 - cx, y + 0.5 - cy) > rad) continue;
    const [R, G, B] = img.at(x, y);
    if ((R + G + B) / 3 < cut) continue;
    n++; x0 = Math.min(x0, x); x1 = Math.max(x1, x + 1); y0 = Math.min(y0, y); y1 = Math.max(y1, y + 1);
  }
  if (!n) return null;
  const k = k0;
  return { dx: ((x0 + x1) / 2 - cx) / k, dy: ((y0 + y1) / 2 - cy) / k, w: (x1 - x0) / k, h: (y1 - y0) / k };
}
const fmt = (o) => o ? `dx ${o.dx.toFixed(2)} dy ${o.dy.toFixed(2)} ink ${o.w.toFixed(1)}x${o.h.toFixed(1)}` : 'no ink found';

async function runOn(engine) {
  const browser = await pw[engine].launch({ headless: process.env.HEADED === '0' });
  try {
    for (const [label, size, touch] of [['desktop', { width: 1280, height: 800 }, false], ['phone', { width: 390, height: 844 }, true]]) {
      for (const scheme of ['light', 'dark']) {
        const ctx = await browser.newContext({ viewport: size, deviceScaleFactor: SCALE, hasTouch: touch, colorScheme: scheme });
        const pg = await ctx.newPage(); const errors = [];
        pg.on('pageerror', (e) => errors.push(String(e && e.message)));
        const blank = await ctx.newPage();
        const PNG = Buffer.from((await blank.evaluate(() => { const c = document.createElement('canvas'); c.width = 1200; c.height = 1600; const x = c.getContext('2d'); x.fillStyle = '#faf7ef'; x.fillRect(0, 0, 1200, 1600); return c.toDataURL('image/png'); })).split(',')[1], 'base64');
        await blank.close();
        await pg.route('**/*', async (route) => {
          try {
            const u = new URL(route.request().url());
            if (u.pathname === '/') return await route.fulfill({ status: 200, contentType: 'text/html', body: HTML });
            if (/^\/api\/attachment\/[0-9a-f]{24}\/preview$/.test(u.pathname)) return await route.fulfill({ status: 200, contentType: 'image/png', headers: { 'x-kosmos-pdf-pages': '3' }, body: route.request().method() === 'HEAD' ? '' : PNG });
            if (u.pathname.startsWith('/api/')) return await route.fulfill({ status: 404, contentType: 'application/json', body: '{"error":"stub"}' });
            return await route.fulfill({ status: 404, body: '' });
          } catch { /* the page went while it was being answered */ }
        });
        const tag = `${engine} ${label} ${scheme}`;
        try {
          await pg.goto('http://kosmos.test/', { waitUntil: 'domcontentloaded' });
          await pg.waitForFunction(() => typeof pjAttachmentCards === 'function' && typeof pvOpen === 'function');
          await pg.evaluate((id) => { const s = document.createElement('div'); s.hidden = true; s.innerHTML = pjAttachmentCards({ attachments: [
            { name: 'three.pdf', type: 'application/pdf', size: 1, kind: 'pdf', url: '/api/attachment/' + id, preview: '/api/attachment/' + id + '/preview' }] }); document.body.appendChild(s); pvOpen(id); }, PDF_ID);
          await pg.waitForSelector('#pv-preview .pv-pg[aria-label="Next page"]', { timeout: 15000 });
          await pg.mouse.move(2, 2); await pg.waitForTimeout(300);   // nothing hovered: a hover lightens the circle

          const x = await inkOffset(pg, '#pv-x');
          say(!!x && Math.abs(x.dx) <= TOL_PX && Math.abs(x.dy) <= TOL_PX, tag + ' B1: the X is centred in its circle', fmt(x));
          await pg.evaluate(() => { for (const b of document.querySelectorAll('#pv-preview .pv-pg')) b.disabled = false; });   // the first page's Previous is dimmed; measure both at full strength
          for (const which of ['Previous page', 'Next page']) {
            const a = await inkOffset(pg, `#pv-preview .pv-pg[aria-label="${which}"]`);
            say(!!a && Math.abs(a.dy) <= TOL_PX && Math.abs(a.dx) <= ARROW_TOL_PX, tag + ` B2: the ${which} arrow is centred in its circle`, fmt(a));
          }
          /* B4 (Mona): 44 on touch, 40 with a pointer; the centre 34px from the top and right edges either way; the icon
             the same drawn size. The phone context must really be coarse, or the 44 arm went unmeasured. */
          const box = await pg.evaluate(() => { const b = document.getElementById('pv-x'); const r = b.getBoundingClientRect(); const i = b.querySelector('svg').getBoundingClientRect(); return { coarse: matchMedia('(pointer: coarse)').matches, w: r.width, h: r.height, top: r.top + r.height / 2, right: innerWidth - (r.left + r.width / 2), icon: i.width }; });
          const want = box.coarse ? 44 : 40;
          say(box.coarse === touch && box.w === want && box.h === want && Math.abs(box.top - 34) <= 0.01 && Math.abs(box.right - 34) <= 0.01 && box.icon === 20,
            tag + ` B4: the X is ${want}px, centred 34px from the top and right, icon 20px`, JSON.stringify(box));
          const text = await pg.evaluate(() => [...document.querySelectorAll('#pv-x, #pv-preview .pv-pg')].map((b) => b.textContent.trim() + '|' + b.getAttribute('aria-label')));
          say(text.length === 3 && text.every((t) => t.startsWith('|') && t.length > 1), tag + ' B3: no typed character; each says its job by aria-label', JSON.stringify(text));

          // CONTROL: the same icon, 2px low. The same measurement must see it as off-centre.
          await pg.evaluate(() => { document.getElementById('pv-x').style.paddingTop = '4px'; });
          await pg.waitForTimeout(100);
          const low = await inkOffset(pg, '#pv-x');
          say(!!low && Math.abs(low.dy) > TOL_PX, tag + ' CONTROL: the icon 2px low measures off-centre (so B1 can fail)', fmt(low));
          // OLD: the X as it was before #9855, for the record (font-dependent, so not asserted).
          await pg.evaluate(() => { const b = document.getElementById('pv-x'); b.innerHTML = '\u00d7'; Object.assign(b.style, { display: 'revert', padding: 'revert', font: '400 26px/1 var(--font-ui)', width: '40px', height: '40px', top: '14px', right: '14px' }); });   // as on main: the browser's own display and padding, 40px at 14px
          await pg.waitForTimeout(100);
          const old = await inkOffset(pg, '#pv-x');
          console.log('INFO  ' + tag + ' OLD: the typed X as on main  ' + fmt(old));
          say(errors.length === 0, tag + ': no page errors', errors.join(' | '));
        } catch (e) {
          say(false, tag + ': the run threw', String(e && e.message));
        } finally { await ctx.close(); }
      }
    }
  } finally { await browser.close(); }
}

(async () => {
  for (const e of ENGINES) await runOn(e);
  console.log(`render-viewer-buttons-9855: ${failed ? 'FAIL' : 'OK'} (${passed} passed, ${failed} failed; ${ENGINES.join(', ')})`);
  process.exit(failed ? 1 : 0);
})();
