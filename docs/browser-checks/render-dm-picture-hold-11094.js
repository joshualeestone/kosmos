// Browser-check-surface: d-dmthread pj-room
'use strict';

/**
 * kosmos#11094 (Josh, 2026-12-14 10:11: "the conversation keeps jumping back up randomly", in his conversation with
 * Splinter while replies carrying 1 to 4 files each kept landing): a picture has no height until it loads, so a
 * picture ABOVE the reader that loads late pushes the message they are on down the screen and they see older
 * messages. An engine with scroll anchoring holds them by itself; a WebKit without it does not (the Mac app runs on
 * the Mac's own WebKit, back to macOS 13.5), and nothing in the page held them. This asserts, on the REAL rendered
 * direct conversation (paintTalk), with the picture previews served late by a local server:
 *   - with the engine's anchoring OFF (overflow-anchor: none, the WebKit-without-anchoring case), a reader parked
 *     back in the conversation stays on the message they were on while the pictures above it load
 *     (CONTROL: those pictures did load, and grew the conversation by more than a screen);
 *   - the same with anchoring ON (the page's hold does not fight the engine's);
 *   - a reply with pictures landing then does not move them either;
 *   - a reader at the newest message is still at the newest message once a reply's pictures have loaded;
 *   - the same when the second picture takes its height before the scroll event of the pin for the first has run (made
 *     to happen on purpose; by chance it failed once in the 0.8.68 cut), when content above the view grows too, and when
 *     a repaint lands in between; a reader who scrolls up then is not taken to the newest message;
 *   - a project room (#pj-room, real pjRoomRow rows painted by paintThreadInto) holds a reader back in it the same way,
 *     through the pictures loading and a post with pictures landing (room rows carry data-mid too, #3743);
 *   - a reader who opens the room's archive before its pictures load is at its newest message once they have, also when the
 *     archive arrived while the room was hidden;
 *   - the room's own poll (loadRoom) bringing a post as content grows leaves a reader at the newest post.
 * Measured before the fix with this file's own arms: with anchoring off the message moved 2,058 px (Chromium).
 *
 * The page is served over http (not file://) so the pictures' /api/attachment/... addresses reach the server, which
 * answers each after DELAY ms with a 900x600 PNG. Every other fetch is answered from fixtures in the page.
 *
 *   NODE_PATH="$HOME/work/pw-runtime/node_modules" HEADED=0 node docs/browser-checks/render-dm-picture-hold-11094.js
 */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const pw = require('playwright');

/* Chromium always; WebKit when asked (tools/browser-checks.sh runs ENGINES=chromium,webkit), because the Mac app this
   card is about runs on WebKit. WebKit runs the 400 px arms only: the 450 px step reproduces the Linux Chromium failure,
   and in WebKit the room's lazy pictures above the post at 450 px do not grow by a screen, so its control fails there. */
const ALL_ENGINES = ['chromium', 'webkit'];
const ENGINES = (process.env.ENGINES || 'chromium').split(',').map((e) => e.trim()).filter((e) => ALL_ENGINES.includes(e));

const WEB = path.join(path.resolve(__dirname, '..', '..'), 'web');
const DELAY = 400;

const fail = [];
const chk = (ok, label, extra) => {
  console.log((ok ? 'PASS  ' : 'FAIL  ') + label + (extra ? '  ' + extra : ''));
  if (!ok) fail.push(label);
};

/* A plain 900x600 PNG, made here so the check needs no picture file. */
function png(w, h) {
  const crcT = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
  const crc = (b) => { let c = -1; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
  const chunk = (t, d) => { const len = Buffer.alloc(4); len.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) { const o = y * (w * 3 + 1) + 1 + x * 3; raw[o] = 0x55; raw[o + 1] = 0x88; raw[o + 2] = 0xaa; }
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const PNG = png(900, 600);

const srv = http.createServer((req, res) => {
  const u = req.url.split('?')[0];
  if (u.startsWith('/api/attachment/')) {
    setTimeout(() => { res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'no-store' }); res.end(PNG); }, DELAY);
    return;
  }
  const f = path.join(WEB, u === '/' ? 'index.html' : u);
  if (!f.startsWith(WEB + path.sep) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': f.endsWith('.html') ? 'text/html' : 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});

(async () => {
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + srv.address().port + '/';
  if (!ENGINES.length) { console.error('FAIL  no known engine in ENGINES=' + process.env.ENGINES); process.exit(1); }
  for (const engine of ENGINES) {
  const browser = await pw[engine].launch({ headless: process.env.HEADED === '0', args: engine === 'chromium' ? ['--use-mock-keychain', '--password-store=basic'] : [] });
  try {
    /* Each arm at two reading steps. Where the reader stops decides which message they are on and which pictures sit
       above it, and a step that held on this Mac lost the place on Linux CI (#11094: 400 px, the held message 345 px
       off after the reply). 450 px reproduces that here, so both platforms check it. */
    const arms = [[false, 400], [true, 400], [false, 450], [true, 450]].filter(([, step]) => engine === 'chromium' || step === 400);
    for (const [anchoring, step] of arms) {
      const tag = '(' + engine + ', engine anchoring ' + (anchoring ? 'on' : 'off') + ', back ' + step + ' px a step)';
      const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
      const errs = [];
      page.on('pageerror', (e) => errs.push('pageerror ' + e.message));
      await page.addInitScript(() => {
        // Every 3rd message carries pictures (1 to 3), the rest are words only.
        const msg = (i, files) => ({ id: 'M' + i, from: i % 2 ? 'Splinter' : undefined, at: new Date(Date.UTC(2026, 11, 14, 15, 0, 0) + i * 20000).toISOString(),
          text: 'msg-' + i + '! ' + 'words '.repeat(30),
          attachments: Array.from({ length: files }, (_, k) => { const id = String(i * 10 + k).padStart(24, '0'); return { url: '/api/attachment/' + id, preview: '/api/attachment/' + id + '/preview', name: 'shot-' + i + '-' + k + '.png', type: 'image/png', kind: 'image', size: 200000 }; }) });
        window.__msg = msg;
        window.__all = Array.from({ length: 60 }, (_, i) => msg(i, i % 3 === 0 ? 1 + (i / 3) % 3 : 0));
        const enc = (o) => new Response(JSON.stringify(o), { status: 200, headers: { 'content-type': 'application/json' } });
        window.setInterval = () => 0;
        window.fetch = async (url) => {
          const u = String(url);
          if (/\/api\/agent\/[^/]+\/thread\/older/.test(u)) return enc({ messages: [], olderCount: 0 });
          if (/\/api\/agent\/[^/]+\/thread/.test(u)) return enc({ messages: window.__all.slice(), olderCount: 0, historyBecause: null, historyUnfilable: false, presence: 'on', presenceBecause: null, asking: false, question: null, questionBecause: null, options: null });
          if (u.includes('/api/status')) return enc({ agents: [], version: '0.0.0' });
          return enc({});
        };
      });
      await page.goto(base);
      await page.evaluate(() => {
        document.getElementById('panel-detail').hidden = false;
        const fr = document.getElementById('firstrun'); if (fr) fr.hidden = true;
        document.querySelectorAll('body > *').forEach((el) => { el.inert = false; });
      });
      await page.addStyleTag({ content: '#d-dmthread { height: 500px !important; max-height: 500px !important; min-height: 0 !important; flex: none !important; }'
        + (anchoring ? '' : ' #d-dmthread, #d-dmthread * { overflow-anchor: none !important; }') });
      const poll = () => page.evaluate(() => { CURRENT = { sessionName: 'claudebot', name: 'Splinter' }; return paintTalk('claudebot', 'Splinter'); });
      // Where a message sits in the box, and what the pictures above it have done.
      const look = (mid) => page.evaluate((m) => {
        const t = document.getElementById('d-dmthread');
        const r = t.querySelector('[data-mid="' + m + '"]');
        const boxTop = t.getBoundingClientRect().top;
        let loadedAbove = 0, heightAbove = 0;
        t.querySelectorAll('.att-pic img').forEach((im) => { const b = im.getBoundingClientRect(); if (b.top < (r ? r.getBoundingClientRect().top : 0)) { if (im.complete && im.naturalHeight) loadedAbove += 1; heightAbove += b.height; } });
        return { at: r ? Math.round(r.getBoundingClientRect().top - boxTop) : null, loadedAbove, heightAbove: Math.round(heightAbove), gap: Math.round(t.scrollHeight - t.scrollTop - t.clientHeight), view: t.clientHeight };
      }, mid);

      // Opened at the newest message; no picture has had time to load.
      await poll(); await page.waitForTimeout(50);
      // The reader scrolls back to M31, 100 px under the top, before the pictures above it come in.
      await page.evaluate(() => { const t = document.getElementById('d-dmthread'); const r = t.querySelector('[data-mid="M31"]');
        t.scrollTop += r.getBoundingClientRect().top - t.getBoundingClientRect().top - 100; t.dispatchEvent(new Event('scroll')); });
      const before = await look('M31');
      // They scroll on up, the way a person reads back, a screen at a time, then stop.
      for (let k = 0; k < 3; k += 1) {
        await page.evaluate((st) => { const t = document.getElementById('d-dmthread'); t.scrollTop -= st; t.dispatchEvent(new Event('scroll')); }, step);
        await page.waitForTimeout(60);
      }
      const parkedOn = await page.evaluate(() => { const t = document.getElementById('d-dmthread'); const tb = t.getBoundingClientRect().top;
        const r = [...t.querySelectorAll('[data-mid]')].find((x) => x.getBoundingClientRect().top - tb >= 0); return r.getAttribute('data-mid'); });
      const parked = await look(parkedOn);
      await page.waitForTimeout(DELAY * 4);
      // kosmos#12098: and then until the pictures above have loaded (at most 10 s more). On WebKit's first page in a fresh Linux
      // job the first picture requests start 2.8 to 4.3 s into the page, against 0.8 to 1.4 s on later pages (measured on hosted
      // ubuntu, bcmeasure-12098), so the fixed wait read them as never loaded.
      let after = await look(parkedOn);
      for (const t0 = Date.now(); after.loadedAbove < 2 && Date.now() - t0 < 10000; after = await look(parkedOn)) await page.waitForTimeout(100);
      chk(before.at === 100 && before.loadedAbove === 0, 'CONTROL ' + tag + ': parked back in the conversation before any picture above had loaded', JSON.stringify(before));
      chk(after.loadedAbove >= 2 && after.heightAbove > parked.view, 'CONTROL ' + tag + ': the pictures above the reader then loaded and grew by more than a screen', JSON.stringify([parked, after]));
      chk(after.at !== null && Math.abs(after.at - parked.at) <= 2, '#11094 ' + tag + ': the message the reader was on (' + parkedOn + ') stayed where they had it as the pictures above it loaded', JSON.stringify([parked.at, after.at]));

      // A reply with three pictures lands (the 5 s poll repaints) while they read back.
      await page.evaluate(() => { const i = window.__all.length; window.__all.push(window.__msg(i, 3)); });
      await poll(); await page.waitForTimeout(DELAY * 3);
      const afterReply = await look(parkedOn);
      chk(afterReply.at !== null && Math.abs(afterReply.at - parked.at) <= 2, '#11094 ' + tag + ': a reply with pictures landing did not move them either', JSON.stringify([parked.at, afterReply.at]));

      // At the newest message, a reply with three pictures lands: they end at the newest message, its pictures shown.
      await page.evaluate(() => { const t = document.getElementById('d-dmthread'); pinToBottom(t); });
      await page.waitForTimeout(DELAY * 3);
      await page.evaluate(() => { const i = window.__all.length; window.__all.push(window.__msg(i, 3)); });
      await poll(); await page.waitForTimeout(DELAY * 3);
      const floor = await page.evaluate(() => { const t = document.getElementById('d-dmthread'); const imgs = [...t.querySelectorAll('[data-mid="M' + (window.__all.length - 1) + '"] .att-pic img')];
        return { gap: Math.round(t.scrollHeight - t.scrollTop - t.clientHeight), shown: imgs.filter((im) => im.complete && im.naturalHeight).length }; });
      chk(floor.gap <= 4 && floor.shown === 3, '#11094 ' + tag + ': a reader at the newest message stays at it once the reply\'s pictures load', JSON.stringify(floor));

      /* The moment the arm above met by chance in the 0.8.68 cut: in one task, content grows, the page pins, and content
         grows again, so the pin's scroll event finds a gap nobody scrolled. `above`: a row above the view grows too (with
         the engine's anchoring on, that moves the scroll number). `repaint`: a repaint lands before the event. `up`: the
         reader scrolls up in that moment, by that many px. `settled`: the pin's scroll event has run before the second growth. */
      const raced = (id, opts) => page.evaluate(async ([boxId, o]) => {
        const t = document.getElementById(boxId); pinToBottom(t);
        await new Promise((r) => setTimeout(r, 200));
        const add = (row) => { const d = document.createElement('div'); d.className = 'grown'; d.style.width = '1px'; row.appendChild(d); return d; };
        const rows = [...t.querySelectorAll('[data-mid]')]; const top = t.getBoundingClientRect().top;
        // At the top of its row, so the words above the new height stay put and the engine's anchoring has nothing to follow.
        rows[rows.length - 1].style.alignItems = 'flex-start';
        const last = add(rows[rows.length - 1]);
        const over = o.above ? add(rows.filter((r) => r.getBoundingClientRect().bottom < top - 400).pop()) : null;
        const sizes = [t.scrollHeight];
        last.style.height = '1500px'; if (over) over.style.height = '1500px';
        pinToBottom(t); sizes.push(t.scrollHeight);
        if (o.settled) await new Promise((r) => setTimeout(r, 200));
        if (o.up) t.scrollTop -= o.up;
        last.style.height = '1843px'; if (over) over.style.height = '1843px';
        sizes.push(t.scrollHeight);
        if (o.repaint) { if (boxId === 'pj-room') paintThreadInto(t, t.innerHTML + '<!-- again -->', true, false, false); else setThread(t, t.innerHTML + '<p hidden>again</p>', t.__lastCount); }
        await new Promise((r) => setTimeout(r, o.wait));
        const out = { gap: Math.round(t.scrollHeight - t.scrollTop - t.clientHeight), grew: sizes[2] - sizes[1] };
        t.querySelectorAll('.grown').forEach((d) => { d.parentElement.style.alignItems = ''; d.remove(); }); pinToBottom(t);
        return out;
      }, [id, Object.assign({ wait: DELAY * 3 }, opts)]);
      const race = async (id, where) => {
        for (const [o, what] of [[{}, 'content growing'], [{ above: true }, 'content growing above the view and at the end'], [{ repaint: true }, 'content growing and a repaint'], [{ repaint: true, settled: true }, 'content growing and a repaint']]) {
          const r = await raced(id, o);
          chk(r.grew === (o.above ? 686 : 343) && r.gap <= 4, '#11094 ' + tag + ': ' + where + what + (o.settled ? ' before the page has followed it' : ' before the last pin\'s scroll event') + ' does not leave the reader above the newest message', JSON.stringify(r));
        }
        for (const o of [{ up: 120 }, { up: 120, above: true }, { up: 120, repaint: true, settled: true }]) {
          const r = await raced(id, o);
          // Left where they are, or held by the engine on what they were reading; never nearer the end than they scrolled.
          chk(r.gap >= 120, 'CONTROL ' + tag + ': ' + where + 'a reader who scrolls up at that moment is not taken to the newest message' + (o.above ? ', content growing above too' : o.repaint ? ', with a repaint' : ''), JSON.stringify(r));
        }
      };
      await race('d-dmthread', '');

      // The same in a project room: real room rows, painted as paintRoom paints them.
      await page.addStyleTag({ content: '#pj-room { display: block !important; height: 500px !important; max-height: 500px !important; min-height: 0 !important; overflow-y: auto !important; flex: none !important; }'
        + (anchoring ? '' : ' #pj-room, #pj-room * { overflow-anchor: none !important; }') });
      const paintR = (first) => page.evaluate((f) => {
        const box = document.getElementById('pj-room');
        for (let el = box; el && el !== document.body; el = el.parentElement) { el.hidden = false; if (getComputedStyle(el).display === 'none') el.style.display = 'block'; }
        const p = { id: 'fleetbuilders', name: 'Fleet Builders', members: [] };
        holdFloorOnResize(box);
        paintThreadInto(box, window.__room.map((m) => pjRoomRow(m, p)).join(''), true, f, false);
      }, first);
      const lookR = (mid) => page.evaluate((m) => {
        const t = document.getElementById('pj-room');
        const r = t.querySelector('[data-mid="' + m + '"]');
        let loadedAbove = 0, heightAbove = 0;
        t.querySelectorAll('.att-pic img').forEach((im) => { const b = im.getBoundingClientRect(); if (b.top < (r ? r.getBoundingClientRect().top : 0)) { if (im.complete && im.naturalHeight) loadedAbove += 1; heightAbove += b.height; } });
        return { at: r ? Math.round(r.getBoundingClientRect().top - t.getBoundingClientRect().top) : null, loadedAbove, heightAbove: Math.round(heightAbove), view: t.clientHeight };
      }, mid);
      await page.evaluate(() => { window.__room = Array.from({ length: 60 }, (_, i) => window.__msg(100 + i, i % 3 === 0 ? 1 + (i / 3) % 3 : 0)); });
      await paintR(true); await page.waitForTimeout(50);
      await page.evaluate(() => { const t = document.getElementById('pj-room'); t.scrollTop = t.scrollHeight; t.dispatchEvent(new Event('scroll')); });
      await page.waitForTimeout(50);
      for (let k = 0; k < 4; k += 1) {
        await page.evaluate((st) => { const t = document.getElementById('pj-room'); t.scrollTop -= st; t.dispatchEvent(new Event('scroll')); }, step);
        await page.waitForTimeout(60);
      }
      const roomOn = await page.evaluate(() => { const t = document.getElementById('pj-room'); const tb = t.getBoundingClientRect().top;
        const r = [...t.querySelectorAll('[data-mid]')].find((x) => x.getBoundingClientRect().top - tb >= 0); return r && r.getAttribute('data-mid'); });
      const roomParked = await lookR(roomOn);
      await page.waitForTimeout(DELAY * 4);
      const roomAfter = await lookR(roomOn);
      chk(roomParked.loadedAbove === 0 && roomAfter.loadedAbove >= 2 && roomAfter.heightAbove > roomParked.view, 'CONTROL ' + tag + ': in the room, the pictures above the reader loaded after they parked and grew by more than a screen', JSON.stringify([roomParked, roomAfter]));
      chk(roomAfter.at !== null && Math.abs(roomAfter.at - roomParked.at) <= 2, '#11094 ' + tag + ': in the room, the post the reader was on (' + roomOn + ') stayed where they had it as the pictures above it loaded', JSON.stringify([roomParked.at, roomAfter.at]));
      await page.evaluate(() => { window.__room.push(window.__msg(100 + window.__room.length, 3)); });
      await paintR(false); await page.waitForTimeout(DELAY * 3);
      const roomReply = await lookR(roomOn);
      chk(roomReply.at !== null && Math.abs(roomReply.at - roomParked.at) <= 2, '#11094 ' + tag + ': in the room, a post with pictures landing did not move them either', JSON.stringify([roomParked.at, roomReply.at]));
      await race('pj-room', 'in the room, ');

      // The room's archive, painted into the same box: opened by a reader who was back in the room, its pictures late.
      await page.evaluate(() => { const t = document.getElementById('pj-room'); t.scrollTop -= 600; });
      await page.waitForTimeout(100);
      const archOpen = await page.evaluate(async () => {
        window.pjById = () => ({ id: 'p-arch', name: 'Archive', members: [] }); PJ_CURRENT = 'p-arch';
        const rows = Array.from({ length: 20 }, (_, i) => window.__msg(300 + i, i > 16 ? 3 : 0));
        window.pjWinRead = async () => ({ ok: true, rows, unanswered: [], olderCount: 0, olderCursor: null, archivedCount: 20, archiveMarker: null });
        await pjArchOpen(false);
        const t = document.getElementById('pj-room'); window.__archH = t.scrollHeight;
        return { showing: pjArchShowing(), loaded: [...t.querySelectorAll('.att-pic img')].filter((im) => im.complete && im.naturalHeight).length };
      });
      await page.waitForTimeout(DELAY * 4);
      const arch = await page.evaluate(() => { const t = document.getElementById('pj-room'); const imgs = [...t.querySelectorAll('.att-pic img')];
        return { gap: Math.round(t.scrollHeight - t.scrollTop - t.clientHeight), grew: t.scrollHeight - window.__archH, shown: imgs.filter((im) => im.complete && im.naturalHeight).length, pictures: imgs.length }; });
      chk(archOpen.showing && archOpen.loaded === 0 && arch.pictures === 9 && arch.grew > 500, 'CONTROL ' + tag + ': the archive opened before its pictures loaded, and they then grew it by more than a screen', JSON.stringify([archOpen, arch]));
      chk(arch.gap <= 4, '#11094 ' + tag + ': a reader who opens the archive is at its newest message once its pictures load', JSON.stringify(arch));

      // The same, opened and left for the Work view before it arrived: painted into a box nobody can see, then shown. From
      // near the top; and from further down, where the browser's own clamp puts them at the end of the shorter archive and
      // its pictures then load in two steps (WebKit, anchoring on, held a message below the first one in view).
      for (const [n, from] of [[400, 'near the top'], [500, 'further down']]) {
        await page.evaluate((top) => { const t = document.getElementById('pj-room'); t.scrollTop = top ? 300 : t.scrollTop - 600; }, n === 400);
        await page.waitForTimeout(100);
        const away = await page.evaluate(async (n) => {
          const t = document.getElementById('pj-room'); const back = t.__wasOnFloor === false;
          const rows = Array.from({ length: 20 }, (_, i) => window.__msg(n + i, i > 16 ? 3 : 0));
          window.pjWinRead = async () => { t.style.setProperty('display', 'none', 'important'); return { ok: true, rows, unanswered: [], olderCount: 0, olderCursor: null, archivedCount: 20, archiveMarker: null }; };
          await pjArchOpen(false);
          return { back, hidden: t.clientHeight === 0, painted: t.innerHTML.includes(String(n)) };
        }, n);
        await page.waitForTimeout(100);
        await page.evaluate(() => { document.getElementById('pj-room').style.removeProperty('display'); });
        await page.waitForTimeout(DELAY * 4);
        const shown = await page.evaluate(() => { const t = document.getElementById('pj-room'); const imgs = [...t.querySelectorAll('.att-pic img')];
          return { gap: Math.round(t.scrollHeight - t.scrollTop - t.clientHeight), scrolls: t.scrollHeight > t.clientHeight + 500, shown: imgs.filter((im) => im.complete && im.naturalHeight).length, pictures: imgs.length }; });
        chk(away.back && away.hidden && away.painted && shown.scrolls && shown.pictures === 9, 'CONTROL ' + tag + ': a reader back in the conversation, and the archive arrived while the room was hidden, read from ' + from, JSON.stringify([away, shown]));
        chk(shown.gap <= 4, '#11094 ' + tag + ': an archive that arrived while the room was hidden is at its newest message when shown, read from ' + from, JSON.stringify(shown));
      }

      // The room's own poll (loadRoom), which asks by itself whether the reader is at the newest post: a post arrives and
      // content grows just before its paint. CONTROL: the reader scrolled up in that moment.
      for (const up of [0, 200]) {
        const polled = await page.evaluate(async ([by, wait]) => {
          if (pjArchShowing()) pjArchClose(true);
          const t = document.getElementById('pj-room');
          window.__live = window.__live || Array.from({ length: 30 }, (_, i) => Object.assign(window.__msg(600 + i, 0), { kind: 'post', key: 'k' + i }));
          window.pjWinRead = async () => ({ ok: true, rows: window.__live.slice(), unanswered: [], olderCount: 0, olderCursor: null, archivedCount: 0, archiveMarker: null });
          await loadRoom(); pinToBottom(t);
          await new Promise((r) => setTimeout(r, wait));
          const n = window.__live.length; window.__live.push(Object.assign(window.__msg(600 + n, 0), { kind: 'post', key: 'k' + n }));
          const merge = window.pjWinMerge; let grew = 0;
          window.pjWinMerge = (...a) => {
            const h = t.scrollHeight; const row = [...t.querySelectorAll('[data-mid]')].pop(); const d = document.createElement('div');
            row.style.alignItems = 'flex-start'; d.style.cssText = 'height:343px;width:1px'; row.appendChild(d); grew = t.scrollHeight - h;
            if (by) t.scrollTop -= by;
            return merge(...a);
          };
          await loadRoom(); window.pjWinMerge = merge;
          await new Promise((r) => setTimeout(r, wait));
          return { grew, landed: !!t.querySelector('[data-mid="M' + (600 + n) + '"]'), gap: Math.round(t.scrollHeight - t.scrollTop - t.clientHeight), following: t.__wasOnFloor };
        }, [up, 200]);
        const set = polled.grew > 100 && polled.landed;
        if (up) chk(set && polled.gap >= up && polled.following === false, 'CONTROL ' + tag + ': in the room, a reader who scrolls up as a poll lands is not taken to the newest post', JSON.stringify(polled));
        else chk(set && polled.gap <= 4 && polled.following === true, '#11094 ' + tag + ': in the room, content growing as a poll brings a post leaves the reader at the newest post', JSON.stringify(polled));
      }
      chk(errs.length === 0, 'no page errors ' + tag, JSON.stringify(errs));
      await page.close();
    }
  } finally {
    await browser.close();
  }
  }
  srv.close();
  if (fail.length) { console.log('FAIL: ' + fail.length); process.exit(1); }
  console.log('All checks passed');
})().catch((e) => { console.error(e); srv.close(); process.exit(2); });
