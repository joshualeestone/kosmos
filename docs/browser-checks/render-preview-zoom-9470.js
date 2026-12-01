// Browser-check-surface: pv-stage pv-media pv-zoomable pv-zoommax pv-zoomed pv-zoomlvl pv-pager pv-pg pv-x
'use strict';

/**
 * kosmos#9470: the file preview's zoom. The real web/index.html with every /api call answered by a stub, as
 * render-file-preview-4930 does; an image and a three-page PDF are opened and zoomed with a real mouse:
 *   Z1  the cursor is zoom-in, and a click zooms 2, 4, 8 about the point clicked (the picture's point under the pointer stays
 *       there), the cursor zoom-out at 8x, and the next click whole again;
 *   Z2  a drag pans and is not a click; a wheel pans; neither shows past the picture's edge;
 *   Z3  Escape, the X and a click on the dark go back to whole first and close on the second;
 *   Z4  a page flip opens the new page whole; the arrows still flip;
 *   Z5  + - 0 step, step back and reset; the chip says the level and is empty when whole;
 *   Z6  touch: a double tap steps, one tap does not, two fingers pinch, a swipe on a zoomed page pans and does not flip;
 *   Z7  the X and the action stay on top and take the click while zoomed; a text preview has no zoom.
 *   Z11 a PDF page asks for its larger picture once, on the first zoom, and it takes the page's place without moving; a flip
 *       shows the plain page and asks again only when that page is zoomed; a refused one leaves the page as it was; a picture
 *       file never asks.
 * ENGINES=chromium,webkit adds WebKit. SHOTS=<dir> writes 1x, 2x and 8x pictures.
 *
 *   ENGINES=chromium,webkit HEADED=0 NODE_PATH="$HOME/work/pw-runtime/node_modules" node docs/browser-checks/render-preview-zoom-9470.js
 */
const fs = require('node:fs');
const path = require('node:path');
const pw = require('playwright');

const ENGINES = (process.env.ENGINES || 'chromium').split(',').map((s) => s.trim()).filter(Boolean);
if (!ENGINES.length || !ENGINES.every((e) => ['chromium', 'webkit'].includes(e))) { console.log('FAIL  render-preview-zoom-9470: ENGINES names an unknown engine'); process.exit(1); }
const HTML = fs.readFileSync(path.join(__dirname, '..', '..', 'web', 'index.html'), 'utf8');
const IMG_ID = 'a1'.repeat(12); const PDF_ID = 'b2'.repeat(12); const TXT_ID = 'c3'.repeat(12); const P2_ID = 'd4'.repeat(12); const P3_ID = 'e5'.repeat(12);   // PDFs of their own, so no larger picture is in the browser's cache
const PDFS = [PDF_ID, P2_ID, P3_ID];
let failed = 0; let passed = 0;
const say = (ok, what, extra) => { if (ok) passed++; else failed++; console.log((ok ? 'PASS  ' : 'FAIL  ') + what + (extra ? '  ' + extra : '')); };

async function picture(pg, k = 1) {   // 2400 x 1600 (times k), gridded and numbered so a shot shows where it is
  const url = await pg.evaluate((k) => { const c = document.createElement('canvas'); c.width = 2400 * k; c.height = 1600 * k; const x = c.getContext('2d'); x.scale(k, k); x.fillStyle = '#faf7ef'; x.fillRect(0, 0, 2400, 1600); x.font = '34px sans-serif'; for (let i = 0; i < 24; i++) for (let j = 0; j < 16; j++) { x.strokeStyle = '#c9b98a'; x.strokeRect(i * 100, j * 100, 100, 100); x.fillStyle = '#3a3527'; x.fillText(i + ',' + j, i * 100 + 18, j * 100 + 62); } return c.toDataURL('image/png'); }, k);
  return Buffer.from(url.split(',')[1], 'base64');
}
async function runOn(engine) {
  const browser = await pw[engine].launch({ headless: process.env.HEADED === '0' });
  try {
    for (const [label, opts] of [['desktop', { viewport: { width: 1280, height: 800 } }], ['phone', { viewport: { width: 390, height: 844 }, hasTouch: true }]]) {
      const ctx = await browser.newContext(opts); const pg = await ctx.newPage(); const errors = [];
      pg.on('pageerror', (e) => errors.push(String(e && e.message)));
      const blank = await ctx.newPage(); const PNG = await picture(blank); const BIG = await picture(blank, 2); await blank.close();
      let missing = '';
      const zoomAsks = []; let refuse = false; let shape = null; const SQUARE = await pg.evaluate(() => { const c = document.createElement('canvas'); c.width = c.height = 4800; c.getContext('2d').fillRect(0, 0, 9, 9); return c.toDataURL('image/png').split(',')[1]; }).then((b) => Buffer.from(b, 'base64'));
      const SMALL = await (async () => { const q = await ctx.newPage(); const b = await picture(q, 0.4); await q.close(); return b; })();
      await pg.route('**/*', async (route) => {
        try {
        const u = new URL(route.request().url());
        if (u.pathname === '/') return await route.fulfill({ status: 200, contentType: 'text/html', body: HTML });
        if (u.searchParams.has('zoom')) { zoomAsks.push(u.pathname.split('/')[3].slice(0, 2) + u.search); await new Promise((ok) => setTimeout(ok, 150)); return refuse ? await route.fulfill({ status: 404, body: '' }) : await route.fulfill({ status: 200, contentType: 'image/png', body: shape || BIG }); }
        if (missing && route.request().method() === 'GET' && u.pathname.includes(PDF_ID) && !u.searchParams.has('zoom') && (u.searchParams.get('page') || '1') === missing) return await route.fulfill({ status: 404, body: '' });
        if (/^\/api\/attachment\/[0-9a-f]{24}\/preview$/.test(u.pathname)) return await route.fulfill({ status: 200, contentType: 'image/png', headers: PDFS.some((d) => u.pathname.includes(d)) ? { 'x-kosmos-pdf-pages': '3' } : {}, body: route.request().method() === 'HEAD' ? '' : PDFS.some((d) => u.pathname.includes(d)) ? SMALL : PNG });
        if (u.pathname.startsWith('/api/')) return await route.fulfill({ status: 404, contentType: 'application/json', body: '{"error":"stub"}' });
        return await route.fulfill({ status: 404, body: '' });
        } catch { /* the page went while it was being answered (#6022) */ }
      });
      await pg.goto('http://kosmos.test/', { waitUntil: 'domcontentloaded' });
      await pg.waitForFunction(() => typeof pjAttachmentCard === 'function' && typeof pvZoomable === 'function');
      await pg.evaluate(({ IMG_ID, PDF_ID, TXT_ID, P2_ID, P3_ID }) => { const s = document.createElement('div'); s.hidden = true; s.innerHTML = pjAttachmentCards({ attachments: [
        { name: 'photo.png', type: 'image/png', size: 1, kind: 'image', url: '/api/attachment/' + IMG_ID, preview: '/api/attachment/' + IMG_ID + '/preview' },
        { name: 'three.pdf', type: 'application/pdf', size: 1, kind: 'pdf', url: '/api/attachment/' + PDF_ID, preview: '/api/attachment/' + PDF_ID + '/preview' },
        { name: 'sharp.pdf', type: 'application/pdf', size: 1, kind: 'pdf', url: '/api/attachment/' + P2_ID, preview: '/api/attachment/' + P2_ID + '/preview' },
        { name: 'tall.pdf', type: 'application/pdf', size: 1, kind: 'pdf', url: '/api/attachment/' + P3_ID, preview: '/api/attachment/' + P3_ID + '/preview' },
        { name: 'notes.md', type: 'text/markdown', size: 1, kind: 'text', url: '/api/attachment/' + TXT_ID, preview: 'words' }] }); document.body.appendChild(s); }, { IMG_ID, PDF_ID, TXT_ID, P2_ID, P3_ID });
      const tag = engine + ' ' + label;
      const open = async (id) => { await pg.evaluate((id) => { pvClose(); pvOpen(id); }, id); if (id !== TXT_ID) await pg.waitForFunction(() => { const i = document.querySelector('#pv-preview img.pv-media'); return i && i.complete && i.naturalWidth > 0; }); await pg.waitForTimeout(120); };
      const st = () => pg.evaluate(() => { const mx = (i) => { const t = getComputedStyle(i).transform; return t === 'none' ? 1 : new DOMMatrix(t).a; }; const b = document.getElementById('pv-preview'); if (!b) return { open: false }; const i = b.querySelector('img.pv-media'); if (!i) return { open: true, img: false, zoom: !!b.pvZoom, chip: document.getElementById('pv-zoomlvl').textContent }; const r = i.getBoundingClientRect(); const s = document.getElementById('pv-stage').getBoundingClientRect(); return { open: true, z: b.pvZoom.level(), scale: mx(i), said: document.getElementById('pv-zoomsaid').textContent, cursor: getComputedStyle(i).cursor, chip: document.getElementById('pv-zoomlvl').textContent, r: [r.left, r.top, r.width, r.height], s: [s.left, s.top, s.width, s.height], note: (b.querySelector('.pv-note') || {}).textContent }; });
      const settle = () => pg.waitForTimeout(260);
      const frac = (m, x, y) => [(x - m.r[0]) / m.r[2], (y - m.r[1]) / m.r[3]];
      const near = (a, b, t) => Math.abs(a - b) <= t;
      const covers = (m) => m.r[0] <= m.s[0] + 1 && m.r[0] + m.r[2] >= m.s[0] + m.s[2] - 1 && m.r[1] <= m.s[1] + 1 && m.r[1] + m.r[3] >= m.s[1] + m.s[3] - 1;

      await pg.waitForTimeout(400); const loadErrors = errors.slice();
      await open(IMG_ID);
      let m = await st(); const w1 = m.r[2];
      say(m.z === 1 && m.cursor === 'zoom-in' && m.chip === '', tag + ' Z1: whole, the zoom-in cursor, no chip', JSON.stringify(m));
      if (process.env.SHOTS) await pg.screenshot({ path: path.join(process.env.SHOTS, `zoom-${engine}-${label}-1x.png`) });
      if (label === 'desktop') {
        const x = m.r[0] + m.r[2] * 0.6; const y = m.r[1] + m.r[3] * 0.55;
        let lastW = w1;
        for (const want of [2, 4, 8]) {
          const before = frac(await st(), x, y);
          await pg.mouse.click(x, y); await settle(); m = await st(); const after = frac(m, x, y);
          const ratio = m.r[2] / lastW; lastW = m.r[2];
          say(m.z === want && near(m.scale, want, 0.02) && (want === 2 ? m.r[2] > w1 * 1.5 : near(ratio, 2, 0.02)) && m.said === 'Zoom ' + want + 'x' && near(before[0], after[0], 0.012) && near(before[1], after[1], 0.012) && m.chip === 'Zoom ' + want + 'x' && m.cursor === (want === 8 ? 'zoom-out' : 'zoom-in'),
            tag + ' Z1: a click zooms to ' + want + 'x about the point clicked', JSON.stringify({ z: m.z, before, after, cursor: m.cursor, chip: m.chip }));
          if (process.env.SHOTS && want !== 4) await pg.screenshot({ path: path.join(process.env.SHOTS, `zoom-${engine}-${label}-${want}x.png`) });
        }
        const at8 = await st();
        await pg.mouse.move(x, y); await pg.mouse.down(); await pg.mouse.move(x - 120, y - 80, { steps: 6 }); await pg.mouse.up(); await settle(); m = await st();
        say(m.z === 8 && near(m.r[0], at8.r[0] - 120, 3) && near(m.r[1], at8.r[1] - 80, 3), tag + ' Z2: a drag pans by the drag and is not a click', JSON.stringify({ from: at8.r, to: m.r, z: m.z }));
        await pg.mouse.wheel(40, 60); await settle(); const wh = await st();
        say(wh.z === 8 && wh.r[1] < m.r[1] - 30, tag + ' Z2: the wheel pans', JSON.stringify({ from: m.r, to: wh.r }));
        await pg.mouse.move(x, y); await pg.mouse.down(); await pg.mouse.move(x + 600, y + 200, { steps: 4 }); await pg.mouse.up();
        for (let i = 0; i < 12; i++) { await pg.mouse.move(x, y); await pg.mouse.wheel(-4000, -4000); } await settle(); m = await st();   // back over the picture first: the drag ended off the window
        say(m.z === 8 && covers(m) && near(m.r[0], m.s[0], 2) && near(m.r[1], m.s[1], 2), tag + ' Z2: panning stops at the picture\'s edge', JSON.stringify(m));
        const onTop = await pg.evaluate(() => ['pv-x', 'pv-do'].map((id) => { const e = document.getElementById(id); const r = e.getBoundingClientRect(); const h = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!(h && e.contains(h)); }));
        say(onTop.every(Boolean), tag + ' Z7: the X and the action take the click while zoomed', JSON.stringify(onTop));
        const xbg = await pg.evaluate(() => getComputedStyle(document.getElementById('pv-x')).backgroundColor.match(/[\d.]+/g).map(Number));
        say(xbg[0] + xbg[1] + xbg[2] < 90 && (xbg[3] === undefined || xbg[3] >= 0.6), tag + ' Z7: the X is on its own dark while zoomed, so it shows over a light picture', JSON.stringify(xbg));
        await pg.mouse.move(x, y); await pg.mouse.down(); await pg.mouse.move(8, 780, { steps: 5 }); await pg.mouse.up(); await settle(); m = await st();
        say(m.open && m.z === 8, tag + ' Z2: a drag let go on the dark neither closes nor steps', JSON.stringify({ open: m.open, z: m.z }));
        for (let i = 0; i < 12; i++) { await pg.mouse.move(x, y); await pg.mouse.wheel(4000, 4000); } await settle(); m = await st();
        say(near(m.r[0] + m.r[2], m.s[0] + m.s[2], 2) && near(m.r[1] + m.r[3], m.s[1] + m.s[3], 2), tag + ' Z2: panning stops at the far edge too', JSON.stringify(m));
        await pg.setViewportSize({ width: 1000, height: 640 }); await pg.waitForTimeout(300); m = await st();
        say(m.z === 8 && covers(m), tag + ' Z8: a smaller window keeps the zoom and is fitted again', JSON.stringify(m));
        await pg.setViewportSize({ width: 1280, height: 800 }); await pg.waitForTimeout(300);
        await pg.mouse.click(x, y); await settle(); m = await st();
        say(m.z === 1 && near(m.r[2], w1, 1) && m.cursor === 'zoom-in' && m.chip === '' && m.said === 'The whole picture', tag + ' Z1: the click after 8x is whole again', JSON.stringify(m));
        for (const [how, act] of [['Escape', () => pg.keyboard.press('Escape')], ['the X', () => pg.click('#pv-x')], ['a click on the dark', () => pg.mouse.click(6, 790)], ['a click on the bar\'s dark', () => pg.mouse.click(1270, 740)]]) {
          await open(IMG_ID); await pg.mouse.click(x, y); await settle(); const z = (await st()).z; await act(); await settle(); const one = await st(); await act(); await settle(); const two = await st();
          say(z === 2 && one.open && one.z === 1 && !two.open, tag + ' Z3: ' + how + ' goes back to whole, then closes', JSON.stringify({ z, one: one.z, stillOpen: two.open }));
        }
        await open(IMG_ID); const ks = []; for (const k of ['+', '=', '-', '0', '-']) { await pg.keyboard.press(k); await settle(); ks.push((await st()).z); }
        say(JSON.stringify(ks) === '[2,4,2,1,1]', tag + ' Z5: + = - 0 step, step back and reset', JSON.stringify(ks));
        await open(PDF_ID); await pg.waitForSelector('.pv-pager'); m = await st(); await pg.mouse.click(m.r[0] + 50, m.r[1] + 50); await settle(); const z2 = (await st()).z; await pg.click('.pv-pg[aria-label="Next page"]'); await settle(); m = await st();
        say(z2 === 2 && m.z === 1 && m.note === 'Page 2 of 3', tag + ' Z4: the arrow flips while zoomed and the new page is whole', JSON.stringify({ z2, z: m.z, note: m.note }));
        {
          const pic = () => pg.evaluate(() => { const i = document.querySelector('#pv-preview img.pv-media'); const r = i.getBoundingClientRect(); return { src: i.getAttribute('src'), nw: i.naturalWidth, mw: i.style.maxWidth, r: [r.left, r.top, r.width, r.height].map((v) => Math.round(v)) }; });
          say(zoomAsks.every((q) => !q.startsWith('a1')), tag + ' Z11: a picture file never asks for a larger one', JSON.stringify(zoomAsks));
          await open(P2_ID); await pg.waitForSelector('.pv-pager'); zoomAsks.length = 0; const p0 = await pic();
          await pg.mouse.click(640, 300); await settle(); const before = await st(); await pg.waitForFunction(() => document.querySelector('#pv-preview img.pv-media').naturalWidth === 4800); const p1 = await pic(); const after = await st();
          say(JSON.stringify(zoomAsks) === '["d4?zoom=1"]' && after.z === 2 && near(before.r[0], after.r[0], 1) && near(before.r[1], after.r[1], 1) && near(before.r[2], after.r[2], 1), tag + ' Z11: the larger picture takes the page\'s place without moving', JSON.stringify({ zoomAsks, before: before.r, after: after.r, mw: p1.mw }));
          await pg.mouse.click(640, 300); await settle(); await pg.keyboard.press('Escape'); await settle(); const whole = await pic();
          say(zoomAsks.length === 1 && whole.r.every((v, i) => Math.abs(v - p0.r[i]) <= 1), tag + ' Z11: whole again it is as large as the page was, and nothing is asked twice', JSON.stringify({ was: p0.r, now: whole.r, asks: zoomAsks.length }));
          await pg.click('.pv-pg[aria-label="Next page"]'); await pg.waitForTimeout(500); const flip = await pic();
          say(/page=2$/.test(flip.src) && flip.nw === 960 && flip.mw === '' && zoomAsks.length === 1, tag + ' Z11: a flip shows the plain page and asks for nothing', JSON.stringify({ flip, zoomAsks }));
          // A tall window, where a page is shown at its own size: the pin is what keeps the larger one from growing.
          await pg.setViewportSize({ width: 1280, height: 2600 }); await open(P3_ID); await pg.waitForSelector('.pv-pager'); const small = await pic(); const act = () => pg.evaluate(() => Math.round(document.getElementById('pv-do').getBoundingClientRect().top)); const act0 = await act();
          await pg.keyboard.press('+'); await pg.waitForFunction(() => document.querySelector('#pv-preview img.pv-media').naturalWidth > 2400); await pg.keyboard.press('0'); await pg.waitForFunction(() => document.querySelector('#pv-preview img.pv-media').getAnimations().length === 0); await settle(); const big = await pic(); const tf = await pg.evaluate(() => getComputedStyle(document.querySelector('#pv-preview img.pv-media')).transform); const act1 = await act();
          say(big.r.every((v, i) => Math.abs(v - small.r[i]) <= 1) && Math.abs(act1 - act0) <= 1, tag + ' Z11: in a tall window the larger picture is no larger on screen, and the action stays put', JSON.stringify({ was: small.r, now: big.r, mw: big.mw, tf, act0, act1 }));
          await pg.setViewportSize({ width: 1280, height: 800 }); await open(P2_ID); await pg.waitForSelector('.pv-pager'); await pg.click('.pv-pg[aria-label="Next page"]'); await pg.waitForTimeout(500); zoomAsks.length = 1;
          shape = SQUARE; await pg.keyboard.press('+'); await pg.waitForTimeout(600); const odd = await pic(); shape = null;
          say(zoomAsks.length === 2 && odd.nw === flip.nw, tag + ' Z11: a larger picture of another shape is not swapped in', JSON.stringify(odd));
          await open(P2_ID); await pg.waitForSelector('.pv-pager'); await pg.keyboard.press('ArrowRight'); await pg.keyboard.press('ArrowRight'); await pg.waitForTimeout(500); zoomAsks.length = 1;
          refuse = true; await pg.mouse.click(640, 300); await pg.waitForTimeout(600); const no = await pic(); const nz = await st(); refuse = false;
          say(zoomAsks[1] === 'd4?page=3&zoom=1' && nz.open && nz.z === 2 && no.nw === 960 && /page=3$/.test(no.src), tag + ' Z11: a refused larger picture leaves the page, zoomed', JSON.stringify({ no, z: nz.z, zoomAsks }));
        }
        await open(IMG_ID); await pg.mouse.click(x, y); await settle(); await pg.evaluate(() => { const i = document.querySelector('#pv-preview img.pv-media'); for (const [t, b] of [['pointerdown', 1], ['pointermove', 1], ['pointermove', 0]]) i.dispatchEvent(new PointerEvent(t, { pointerId: 77, pointerType: 'mouse', isPrimary: true, button: 0, buttons: b, clientX: 600, clientY: 400, bubbles: true })); });
        const lost = await st(); await pg.evaluate(() => { const i = document.querySelector('#pv-preview img.pv-media'); i.dispatchEvent(new PointerEvent('pointermove', { pointerId: 77, pointerType: 'mouse', isPrimary: true, buttons: 0, clientX: 300, clientY: 300, bubbles: true })); }); m = await st();
        say(lost.z === 2 && near(lost.r[0], m.r[0], 1), tag + ' Z2: a lost release does not keep panning', JSON.stringify({ from: lost.r[0], to: m.r[0] }));
        await open(IMG_ID); await pg.evaluate(() => { const i = document.querySelector('#pv-preview img.pv-media'); const r = i.getBoundingClientRect(); for (const d of [-80, 76]) i.dispatchEvent(new WheelEvent('wheel', { ctrlKey: true, deltaY: d, clientX: r.left + 50, clientY: r.top + 50, bubbles: true, cancelable: true })); }); const mid = await st(); await pg.waitForTimeout(600); m = await st();
        say(mid.z > 1 && mid.z < 1.05 && m.z === 1, tag + ' Z9: a ctrl+wheel pinch let go near whole is whole', JSON.stringify({ mid: mid.z, after: m.z }));
        await pg.evaluate(() => { const s = document.createElement('div'); s.setAttribute('data-zcard', ''); s.style.cssText = 'position:fixed;left:8px;top:8px;width:300px;z-index:55;background:#fff'; s.appendChild(document.querySelector('a.att.att-image').cloneNode(true)); document.body.appendChild(s); pvClose(); });
        await pg.waitForFunction(() => { const i = document.querySelector('[data-zcard] img'); return i && i.complete && i.naturalWidth > 0; });
        // Zoomed after the picture is laid out and before the opening animation's own frame: that frame must leave the zoom alone.
        const early = await pg.evaluate(() => new Promise((done) => { const raf = window.requestAnimationFrame; const held = []; window.requestAnimationFrame = (f) => { held.push(f); return 1; };
          pvOpen('a1'.repeat(12), document.querySelector('[data-zcard] a.att')); const i = document.querySelector('#pv-preview img.pv-media');
          const go = () => { document.getElementById('pv-preview').pvZoom.key(1); const z = document.getElementById('pv-preview').pvZoom.level(); window.requestAnimationFrame = raf; setTimeout(() => { for (const f of held) f(performance.now()); done({ z, held: held.length }); }, 50); };
          if (i.complete && i.naturalWidth) setTimeout(go, 0); else i.addEventListener('load', () => setTimeout(go, 0), { once: true }); }));
        await pg.waitForTimeout(500); m = await st();
        say(early.z === 2 && early.held > 0 && m.z === 2 && near(m.scale, 2, 0.02), tag + ' Z10: the opening animation leaves a zoom made before it alone', JSON.stringify({ early, z: m.z, scale: m.scale }));
        await pg.evaluate(() => document.querySelector('[data-zcard]').remove());
        // A page that cannot be drawn does not zoom; the next one that can, does; a first page that cannot leaves the card.
        missing = '3'; await open(PDF_ID); await pg.waitForSelector('.pv-pager'); await pg.keyboard.press('ArrowRight'); await pg.keyboard.press('ArrowRight'); await pg.waitForFunction(() => /could not draw page 3/.test((document.querySelector('#pv-preview .pv-note') || {}).textContent || '')); await pg.keyboard.press('+'); await settle(); const gone = await st(); await pg.keyboard.press('ArrowLeft'); await pg.waitForFunction(() => { const i = document.querySelector('#pv-preview img.pv-media'); return /page=2$/.test(i.getAttribute('src')) && i.complete && !i.style.opacity; }); await pg.keyboard.press('+'); await settle(); m = await st();
        say(gone.z === 1 && gone.cursor !== 'zoom-in' && m.z === 2, tag + ' Z12: a page that could not be drawn does not zoom, and the next one does', JSON.stringify({ gone: gone.z, cursor: gone.cursor, next: m.z }));
        missing = ''; await pg.evaluate(() => { pvClose(); pvOpen('b2'.repeat(12)); const i = document.querySelector('#pv-preview img.pv-media'); i.dispatchEvent(new Event('error')); }); await settle(); const card = await pg.evaluate(() => ({ card: !!document.querySelector('#pv-preview .pv-file'), zoom: !!document.getElementById('pv-preview').pvZoom })); await pg.keyboard.press('Escape'); await settle();
        say(card.card && !card.zoom && !(await st()).open, tag + ' Z12: a first page that cannot be drawn is the file\'s card, with no zoom, and Escape closes it', JSON.stringify(card));
        await open(TXT_ID); m = await st(); say(m.open && m.img === false && m.zoom === false && m.chip === '', tag + ' Z7: a text preview has no zoom', JSON.stringify(m));
      } else {
        const touch = (seq) => pg.evaluate((seq) => { const i = document.querySelector('#pv-preview img.pv-media'); for (const [type, id, x, y] of seq) i.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: 'touch', isPrimary: id === 1, clientX: x, clientY: y, button: 0, bubbles: true, cancelable: true })); }, seq);
        const x = m.r[0] + m.r[2] / 2; const y = m.r[1] + m.r[3] / 2;
        await pg.touchscreen.tap(x, y); await pg.waitForTimeout(450); say((await st()).z === 1, tag + ' Z6: one tap does not zoom');
        await pg.touchscreen.tap(x, y); await pg.touchscreen.tap(x, y); await settle(); m = await st(); say(m.z === 2 && m.chip === 'Zoom 2x', tag + ' Z6: a double tap steps to 2x', JSON.stringify(m));
        if (process.env.SHOTS) await pg.screenshot({ path: path.join(process.env.SHOTS, `zoom-${engine}-${label}-2x.png`) });
        await open(IMG_ID); await touch([['pointerdown', 1, x - 30, y], ['pointerdown', 2, x + 30, y], ['pointermove', 1, x - 90, y], ['pointermove', 2, x + 90, y], ['pointerup', 1, x - 90, y], ['pointerup', 2, x + 90, y]]); await settle(); m = await st();
        say(m.open && near(m.z, 3, 0.05), tag + ' Z6: two fingers spread to three times as far zoom to 3x', JSON.stringify({ z: m.z }));
        {
          const on = (sel, seq) => pg.evaluate(({ sel, seq }) => { for (const [type, id, x, y, img] of seq) (img ? document.querySelector('#pv-preview img.pv-media') : document.querySelector(sel)).dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: 'touch', isPrimary: id === 1, clientX: x, clientY: y, button: 0, bubbles: true, cancelable: true })); }, { sel, seq });
          await open(IMG_ID); await on('#pv-stage', [['pointerdown', 1, x, y, true], ['pointerdown', 2, x, y + 200, false], ['pointermove', 2, x, y + 500, false], ['pointerup', 2, x, y + 500, false], ['pointerup', 1, x, y, true]]); await settle(); m = await st();
          say(m.z > 2.3 && m.z < 2.7, tag + ' Z6: a pinch with one finger beside the picture zooms', JSON.stringify({ z: m.z }));
          await open(IMG_ID); await touch([['pointerdown', 1, x - 100, y], ['pointerdown', 2, x + 100, y], ['pointermove', 2, x + 106, y], ['pointerup', 1, x - 100, y], ['pointerup', 2, x + 106, y]]); await settle(); m = await st();
          say(m.z === 1 && m.chip === '', tag + ' Z6: a pinch let go at about 1.03 is whole', JSON.stringify({ z: m.z, chip: m.chip }));
          const dark = await pg.evaluate(() => { const s = document.getElementById('pv-stage').getBoundingClientRect(); return [s.left + 4, s.top + 10]; });
          await open(IMG_ID); await pg.touchscreen.tap(x, y); await pg.touchscreen.tap(x, y); await settle(); const zd = (await st()).z; await pg.touchscreen.tap(6, 740); await settle(); const one = await st(); await pg.touchscreen.tap(dark[0], dark[1]); await settle();
          say(zd === 2 && one.open && one.z === 1 && !(await st()).open, tag + ' Z3: on a phone a tap on the dark goes back to whole, then closes', JSON.stringify({ zd, one: one.z }));
        }
        await open(PDF_ID); await pg.waitForSelector('.pv-pager'); m = await st(); const cx = m.r[0] + m.r[2] / 2; const cy = m.r[1] + m.r[3] / 2;
        await touch([['pointerdown', 1, cx, cy], ['pointermove', 1, cx - 90, cy], ['pointerup', 1, cx - 90, cy]]); await settle(); m = await st(); say(m.note === 'Page 2 of 3' && m.z === 1, tag + ' Z6 control: a swipe on a whole page still flips', JSON.stringify(m.note));
        await pg.waitForTimeout(300); await touch([['pointerdown', 1, cx, cy], ['pointerup', 1, cx, cy], ['pointerdown', 1, cx, cy], ['pointerup', 1, cx, cy]]); await settle(); const zb = await st();
        await touch([['pointerdown', 1, cx, cy], ['pointermove', 1, cx - 60, cy], ['pointerup', 1, cx - 60, cy]]); await settle(); m = await st();
        say(zb.z === 2 && m.z === 2 && m.note === 'Page 2 of 3' && m.r[0] < zb.r[0] - 20, tag + ' Z6: a swipe on a zoomed page pans and does not flip', JSON.stringify({ z: m.z, note: m.note, from: zb.r[0], to: m.r[0] }));
      }
      const before = new Set(loadErrors); const mine = errors.filter((e) => !before.has(e)); say(mine.length === 0, tag + ': no page errors the page did not already have before the first preview', JSON.stringify(mine));
      await ctx.close();
    }
  } finally { await browser.close(); }
}
(async () => { for (const e of ENGINES) await runOn(e); console.log(failed ? `\n${failed} failed, ${passed} passed` : `\nall passed (${passed})`); process.exit(failed ? 1 : 0); })().catch((e) => { console.log('FAIL  ' + (e && e.stack)); process.exit(1); });
