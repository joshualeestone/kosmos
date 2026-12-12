// Browser-check-surface: msg-av youPicUrl keepYouPic refreshYou YOU_PIC_BLOB YOU_PIC_V
'use strict';

/**
 * kosmos#10842: the person's own picture beside their messages went empty and came back each time a conversation
 * redrew. Every redraw built a new <img>, and the picture was answered no-store (and, in WebKit, through the service
 * worker), so each one was downloaded again. The page now fetches the picture ONCE per version and every row draws it
 * from a blob: address, which never reaches the network.
 *
 * Arms, in Chromium and WebKit (WebKit is the engine the blink was measured in):
 *   1. KEPT: after the page loads, the picture's version is known and a blob: copy of it is held, from ONE download
 *      (beside at most one first paint from the board route, which by design never waits for the download).
 *   2. STEADY: three redraws of direct-message and room rows (sent and still sending) draw every own picture from
 *      that blob: address, each decodes, and not one more download of the picture is made.
 *   3. UNCHANGED: the page's minute check, with nothing changed, downloads nothing and keeps the same copy.
 *   4. A NEW PICTURE: changed elsewhere (a PUT this page did not make), the next check holds a new copy, from one
 *      download at the new version, and the rows draw the new copy.
 *   5. CONTROL: with the download refused (500), the rows draw from the board's route, so arm 2's blob: read can fail.
 *
 * SCOPE: service workers are blocked, so this proves the rows draw from one held copy (the mechanism), not WebKit's
 * service-worker refetch itself (the cause, measured by hand with the picture route slowed; see the change's plan).
 *
 *   NODE_PATH="$HOME/work/pw-runtime/node_modules" HEADED=0 node docs/browser-checks/render-youpic-10842.js
 */
require('./lib-sandbox-home.js'); // #3675: never read the host Mac's real accounts
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');

const mk = (n) => fs.mkdtempSync(path.join(os.tmpdir(), 'aw-youpic-' + n + '-'));
const SANDBOX = mk('data');
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
process.env.AGENT_WORKFORCE_WORKERS = mk('workers');
process.env.AGENT_WORKFORCE_PROJECTS = mk('projects');
process.env.AGENT_WORKFORCE_LAUNCH = mk('launch');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_CONFIG_ROOT = mk('config');
process.env.AGENT_WORKFORCE_TMUX_BIN = '/bin/echo';
const SANDBOXES = [SANDBOX, process.env.AGENT_WORKFORCE_WORKERS, process.env.AGENT_WORKFORCE_PROJECTS,
  process.env.AGENT_WORKFORCE_LAUNCH, process.env.AGENT_WORKFORCE_CONFIG_ROOT];

const { chromium, webkit } = require('playwright');
const { pastFirstRun } = require('./lib-past-firstrun.js');
const fleet = require('../../test-support/fleet');
const srv = require('../../server.js');
const projects = require('../../engine/projects');

/* A 16x16 PNG of one colour (render-avatar-4038.js's builder): a picture a browser can decode. */
function solidPng(r, g, bl) {
  const w = 16; const h = 16;
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (buf) => { let c = 0xffffffff; for (const x of buf) c = crcTable[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const c = Buffer.alloc(4); c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(w * 3).map((_, i) => [r, g, bl][i % 3])]);
  const raw = Buffer.concat(Array.from({ length: h }, () => row));
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

const fail = [];
function chk(ok, label, extra) {
  console.log((ok ? 'PASS  ' : 'FAIL  ') + label + (extra ? '  ' + extra : ''));
  if (!ok) fail.push(label);
}

const ROUTE = /\/api\/you\/avatar(\?|$)/;

(async () => {
  fleet.install([fleet.agent('ada', { state: 'idle', displayName: 'Ada', role: 'a planner' })]);
  const p = projects.create({ name: 'Bakery' });
  projects.addAgent(p.id, 'ada', null);
  const server = await srv.start(0);
  const URL = 'http://127.0.0.1:' + server.address().port;
  const putPic = async (png) => (await fetch(URL + '/api/you/avatar', { method: 'PUT', headers: { 'content-type': 'image/png' }, body: png })).status;
  try {
    for (const [engineName, engine] of [['chromium', chromium], ['webkit', webkit]]) {
      const browser = await engine.launch({ headless: process.env.HEADED === '0' });
      try {
        const tag = `[${engineName}] `;
        chk(await putPic(solidPng(220, 20, 20)) === 200, tag + 'setup: the person has a picture');
        /* serviceWorkers 'block', as sibling checks do: web/sw.js answers /api/ pictures itself, out of the page's
           request log; the claim here is about the page's own downloads. */
        const open = async (refuse) => {
          const ctx = await browser.newContext({ viewport: { width: 1360, height: 1000 }, serviceWorkers: 'block' });
          const page = await ctx.newPage();
          const log = { gets: [], heads: 0, errs: [] };
          page.on('pageerror', (e) => log.errs.push(e.message));
          page.on('request', (r) => {
            if (!ROUTE.test(r.url())) return;
            if (r.method() === 'HEAD') log.heads += 1;
            else if (r.method() === 'GET') log.gets.push(r.resourceType() + ' ' + r.url().replace(URL, ''));
          });
          if (refuse) await page.route(ROUTE, (r) => (r.request().method() === 'GET' ? r.fulfill({ status: 500, body: 'off' }) : r.continue()));
          await page.goto(URL, { waitUntil: 'load' });
          await page.waitForFunction(() => typeof dmRow === 'function' && typeof refreshYou === 'function');
          await pastFirstRun(page);
          return { ctx, page, log };
        };
        const held = (page) => page.evaluate(() => ({ v: YOU_PIC_V, blob: YOU_PIC_BLOB && YOU_PIC_BLOB.v === YOU_PIC_V ? YOU_PIC_BLOB.url : null }));
        const waitHeld = async (page, notUrl, ms = 15000) => {
          const t0 = Date.now(); let h = null;
          while (Date.now() - t0 < ms) { h = await held(page); if (h.blob && h.blob !== notUrl) return h; await page.waitForTimeout(200); }
          return h;
        };
        /* The page's own row makers, redrawn `times` times into one host, as a conversation redraw does. Returns each own
           picture's address and whether it decoded. */
        const draw = (page, times) => page.evaluate(async ({ pid, times }) => {
          const host = document.createElement('div'); document.body.appendChild(host);
          const pj = PROJECTS.find((x) => x.id === pid);
          const at = new Date().toISOString();
          let out = [];
          for (let i = 0; i < times; i++) {
            host.innerHTML = [dmRow({ id: 'm' + i, text: 'hi ' + i, at }, 'Ada'), dmPendingRow({ text: 'sending ' + i, at: Date.now() }, 'Ada'),
              pjRoomRow({ id: 'r' + i, kind: 'post', operator: true, from: 'you', text: 'room ' + i, at }, pj, false),
              pjRoomPendingRow({ text: 'room sending ' + i, at: Date.now() }, pj)].join('');
            const imgs = [...host.querySelectorAll('.msg-av img')];
            await Promise.all(imgs.map((im) => (im.complete ? null : new Promise((r) => { im.onload = r; im.onerror = r; setTimeout(r, 3000); }))));
            out = imgs.map((im) => ({ src: im.getAttribute('src'), ok: im.complete && im.naturalWidth > 0 }));
          }
          host.remove();
          return out;
        }, { pid: p.id, times });

        // 1. KEPT
        const a = await open(false);
        const h1 = await waitHeld(a.page, null);
        await a.page.waitForTimeout(800);   // a late second download lands in the log
        chk(!!h1.blob && h1.v !== '0' && /^blob:/.test(h1.blob), tag + 'kept: the version is known and a blob: copy of it is held', JSON.stringify(h1));
        /* By design (review 4 of the change): the page paints at once from the board route, never behind the download, so
           image requests at the version (the header, the rail, a row: as many as paint before the copy lands, no-store, so
           not merged) are expected; the claim is ONE copy download (a fetch), and nothing at any other version. */
        const once = (gets, v) => gets.filter((u) => u === 'fetch /api/you/avatar?v=' + v).length === 1 && gets.every((u) => u.endsWith('v=' + v));
        chk(once(a.log.gets, h1.v), tag + 'kept: from ONE copy download at that version', JSON.stringify(a.log.gets));

        // 2. STEADY
        const before = a.log.gets.length;
        const rows = await draw(a.page, 3);
        await a.page.waitForTimeout(800);
        chk(rows.length === 4 && rows.every((x) => x.src === h1.blob), tag + 'steady: every own picture (direct message and room, sent and sending) is the held copy', JSON.stringify(rows.map((x) => (x.src || '').slice(0, 40))));
        chk(rows.length === 4 && rows.every((x) => x.ok), tag + 'steady: each one decodes', JSON.stringify(rows));
        chk(a.log.gets.length === before, tag + 'steady: three redraws asked the board for nothing (with the src read above, the redraws never left the copy)', JSON.stringify(a.log.gets.slice(before)));

        // 3. UNCHANGED
        const b0 = a.log.gets.length, hd0 = a.log.heads;
        await a.page.evaluate(() => refreshYou(true));
        await a.page.waitForTimeout(800);
        const h3 = await held(a.page);
        chk(a.log.heads > hd0, tag + 'unchanged: the minute check did ask the board (a HEAD)', String(a.log.heads - hd0));
        chk(a.log.gets.length === b0 && h3.blob === h1.blob, tag + 'unchanged: the minute check downloads nothing and keeps the same copy', JSON.stringify({ gets: a.log.gets.slice(b0), h3 }));

        // 4. A NEW PICTURE (changed elsewhere: this page did not make the PUT)
        chk(await putPic(solidPng(20, 200, 20)) === 200, tag + 'setup: the picture is changed elsewhere');
        const b4 = a.log.gets.length;
        await a.page.evaluate(() => refreshYou(true));
        const h4 = await waitHeld(a.page, h1.blob);
        await a.page.waitForTimeout(800);
        chk(!!h4.blob && h4.blob !== h1.blob && h4.v !== h1.v, tag + 'a new picture: a new copy is held at a new version', JSON.stringify({ h1, h4 }));
        const got4 = a.log.gets.slice(b4);
        chk(once(got4, h4.v), tag + 'a new picture: from one copy download at the new version', JSON.stringify(got4));
        const rows4 = await draw(a.page, 1);
        chk(rows4.length === 4 && rows4.every((x) => x.src === h4.blob && x.ok), tag + 'a new picture: the rows draw the new copy', JSON.stringify(rows4.map((x) => (x.src || '').slice(0, 40))));
        chk(a.log.errs.length === 0, tag + 'no page errors', a.log.errs.join(' | ').slice(0, 300));
        await a.ctx.close();

        // 5. CONTROL
        const c = await open(true);
        // The page's HEAD and its refused download: keepYouPic records the failure, so wait for that, not a fixed time.
        await c.page.waitForFunction(() => !!(keepYouPic.failed && keepYouPic.failed.v === YOU_PIC_V), null, { timeout: 15000 }).catch(() => {});
        const hc = await held(c.page);
        const rowsc = await draw(c.page, 1);
        chk(hc.v !== '0' && !hc.blob, tag + 'control: with the download refused, no copy is held', JSON.stringify(hc));
        chk(rowsc.length === 4 && rowsc.every((x) => ROUTE.test(x.src || '') && !/^blob:/.test(x.src || '')), tag + 'control: the rows draw from the board route, so the steady read can fail', JSON.stringify(rowsc.map((x) => x.src)));
        await c.ctx.close();
      } finally { await browser.close(); }
    }
  } finally {
    server.close();
    for (const d of SANDBOXES) fs.rmSync(d, { recursive: true, force: true });
  }
  console.log(fail.length ? `\n${fail.length} FAILED` : '\nall passed');
  process.exit(fail.length ? 1 : 0);
})().catch((e) => { console.error('FAIL  render-youpic-10842: ' + (e && e.stack ? e.stack : e)); process.exit(1); });
