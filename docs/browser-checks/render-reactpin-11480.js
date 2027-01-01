// Browser-check-surface: d-dmthread pj-room rxns
'use strict';

/**
 * kosmos#11480 (Josh, 2026-12-18 11:59, on the Mac app: "when you posted that message, then I hit the fire. It popped
 * up but it was hidden behind the black bar area and so was your avatar. I couldn't see that I hit the reaction to
 * it."): a reaction added to the newest message grows that row in place. The floor hold (holdFloorOnResize) re-pinned
 * only when the BOX changed size, and a row growing inside it changes no box size, so the reaction row and the avatar
 * under it went below the box, behind the composer. This asserts, on the real rendered direct conversation (paintTalk)
 * and a real project room (pjRoomRow rows in #pj-room):
 *   - a reader at the newest message who reacts to it (the real dmRxnToggle, answered by the react route's shape) still
 *     sees the whole newest row, its reaction pill inside the box (CONTROL: the row did grow by the pill);
 *   - the same in a room (repaintReactions, which rxnToggle calls with the route's answer);
 *   - a reader back in the conversation is not moved when the newest row grows (CONTROL against an over-eager pin);
 *   - with the engine's own scroll anchoring off (the Mac's WebKit back to 13.5 has none), a row growing ABOVE a reader
 *     back in the conversation does not move the message they are on (review 1: the hold for a scrolled-back reader).
 *
 *   NODE_PATH="$HOME/work/pw-runtime/node_modules" HEADED=0 node docs/browser-checks/render-reactpin-11480.js
 */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const pw = require('playwright');

const ALL_ENGINES = ['chromium', 'webkit'];
const ENGINES = (process.env.ENGINES || 'chromium').split(',').map((e) => e.trim()).filter((e) => ALL_ENGINES.includes(e));
const WEB = path.join(path.resolve(__dirname, '..', '..'), 'web');

const fail = [];
const chk = (ok, label, extra) => {
  console.log((ok ? 'PASS  ' : 'FAIL  ') + label + (extra ? '  ' + extra : ''));
  if (!ok) fail.push(label);
};

const srv = http.createServer((req, res) => {
  const u = req.url.split('?')[0];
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
    const tag = '(' + engine + ')';
    try {
      // The window in Josh's report: about 1200 by 830.
      const page = await browser.newPage({ viewport: { width: 1200, height: 830 } });
      /* kosmos#12074: every wait ends on two animation frames. Measured on hosted Linux (bcmeasure-12074 runs 53060058888 and
         53060666759): a fresh headless WebKit runs no rendering update for a while unless a frame is asked for, so the
         per-row size observer had not yet recorded a row's height when the row grew, and never scrolled (the first launch
         in a job failed 10 of 10). A 1 s wait alone still failed 4 of 5; two frames passed 20 of 20. A frame only lets the
         page run what it already would; a page with no floor hold for a growing row still leaves it under the composer. */
      const pause = async (ms) => { await page.waitForTimeout(ms); await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))); };
      const errs = [];
      page.on('pageerror', (e) => errs.push('pageerror ' + e.message));
      await page.addInitScript(() => {
        const msg = (i) => ({ id: 'M' + i, from: i % 2 ? 'Splinter' : undefined, operator: i % 2 ? undefined : true,
          at: new Date(Date.UTC(2026, 11, 18, 17, 0, 0) + i * 20000).toISOString(), text: 'msg-' + i + ' ' + 'words '.repeat(20), reactions: [] });
        window.__msg = msg;
        // The newest message is the agent's, as in the report.
        window.__all = Array.from({ length: 40 }, (_, i) => msg(i));
        window.__reacted = 0;
        const enc = (o) => new Response(JSON.stringify(o), { status: 200, headers: { 'content-type': 'application/json' } });
        window.setInterval = () => 0;
        window.fetch = async (url) => {
          const u = String(url);
          if (/\/thread\/react/.test(u)) { window.__reacted += 1; return enc({ ok: true, reactions: [{ emoji: '🔥', who: ['you'] }] }); }
          if (/\/api\/agent\/[^/]+\/thread\/older/.test(u)) return enc({ messages: [], olderCount: 0 });
          if (/\/api\/agent\/[^/]+\/thread/.test(u)) return enc({ messages: window.__all.slice(), olderCount: 0, historyBecause: null, historyUnfilable: false, presence: 'on', presenceBecause: null, asking: false, question: null });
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
      await page.addStyleTag({ content: '#d-dmthread { height: 500px !important; max-height: 500px !important; min-height: 0 !important; flex: none !important; }' });
      await page.evaluate(() => { CURRENT = { sessionName: 'claudebot', name: 'Splinter' }; return paintTalk('claudebot', 'Splinter'); });
      await pause(100);

      // How the newest row sits in a box: its bottom against the box's bottom, and its reaction pill.
      const newest = (id) => page.evaluate((boxId) => {
        const t = document.getElementById(boxId);
        const rows = t.querySelectorAll('[data-mid]');
        const r = rows[rows.length - 1];
        const tb = t.getBoundingClientRect();
        const rb = r.getBoundingClientRect();
        // The 🔥 reaction pill itself, not the quick-react bar's 🔥 (review 1: that one is there before any reaction).
        const pill = r.querySelector('.rxns button.rxn[data-emoji="🔥"]');
        const pb = pill ? pill.getBoundingClientRect() : null;
        return { mid: r.getAttribute('data-mid'), height: Math.round(rb.height), below: Math.round(rb.bottom - tb.bottom),
          pillBelow: pb ? Math.round(pb.bottom - tb.bottom) : null, pill: !!pill,
          gap: Math.round(t.scrollHeight - t.scrollTop - t.clientHeight), top: Math.round(t.scrollTop) };
      }, id);

      // --- The direct conversation: at the newest message, react to it through the real toggle.
      const dmBefore = await newest('d-dmthread');
      await page.evaluate(() => { const t = document.getElementById('d-dmthread'); const rows = t.querySelectorAll('[data-mid]');
        return dmRxnToggle('claudebot', rows[rows.length - 1].querySelector('.rxns'), '🔥'); });
      await pause(150);
      const dmAfter = await newest('d-dmthread');
      chk(dmBefore.gap <= 4 && dmBefore.below <= 1 && !dmBefore.pill, 'CONTROL ' + tag + ': opened at the newest message, the whole row in view', JSON.stringify(dmBefore));
      chk(dmAfter.pill && dmAfter.height > dmBefore.height + 10 && dmAfter.mid === dmBefore.mid, 'CONTROL ' + tag + ': the reaction landed on the newest row and grew it', JSON.stringify([dmBefore.height, dmAfter]));
      chk(dmAfter.below <= 1 && dmAfter.pillBelow !== null && dmAfter.pillBelow <= 0 && dmAfter.gap <= 4,
        '#11480 ' + tag + ': after reacting, the newest message and its reaction are fully in view, not under the composer', JSON.stringify(dmAfter));

      // --- A reader back in the conversation is not moved when the newest row grows.
      await page.evaluate(() => { const t = document.getElementById('d-dmthread'); t.scrollTop = 300; t.dispatchEvent(new Event('scroll')); });
      await pause(80);
      const backBefore = await newest('d-dmthread');
      await page.evaluate(() => { const t = document.getElementById('d-dmthread'); const rows = t.querySelectorAll('[data-mid]');
        repaintReactions(rows[rows.length - 1].querySelector('.rxns'), [{ emoji: '🔥', who: ['you'] }, { emoji: '👍', who: ['you'] }, { emoji: '🎉', who: ['you'] }, { emoji: '❤️', who: ['you'] }]); });
      await pause(150);
      const backAfter = await newest('d-dmthread');
      chk(Math.abs(backAfter.top - backBefore.top) <= 1 && backAfter.gap > 100, '#11480 ' + tag + ': a reader back in the conversation stays where they were when the newest row grows', JSON.stringify([backBefore.top, backAfter.top, backAfter.gap]));

      // --- With the engine's anchoring off, a row growing ABOVE a reader back in the conversation does not move them.
      await page.addStyleTag({ content: '#d-dmthread, #d-dmthread * { overflow-anchor: none !important; }' });
      await page.evaluate(() => { const t = document.getElementById('d-dmthread'); t.scrollTop = 1500; t.dispatchEvent(new Event('scroll')); });
      await pause(80);
      const held = await page.evaluate(() => {
        const t = document.getElementById('d-dmthread'); const tb = t.getBoundingClientRect().top;
        const rows = [...t.querySelectorAll('[data-mid]')];
        // The reader is on the first message that starts in view (the one the hold keeps); the row above it is cut off at
        // the top of the view and grows at its bottom, between its words and the message the reader is on.
        const i = rows.findIndex((x) => x.getBoundingClientRect().top - tb >= 0);
        return { on: rows[i].getAttribute('data-mid'), above: rows[i - 1].getAttribute('data-mid'), at: Math.round(rows[i].getBoundingClientRect().top - tb),
          aboveTop: Math.round(rows[i - 1].getBoundingClientRect().top - tb) };
      });
      const grow = await page.evaluate((h) => {
        const t = document.getElementById('d-dmthread');
        const a = t.querySelector('[data-mid="' + h.above + '"]'); const before = a.offsetHeight;
        repaintReactions(a.querySelector('.rxns'), ['🔥', '👍', '🎉', '❤️', '😂', '🙏', '👀', '✅'].map((emoji) => ({ emoji, who: ['you'] })));
        return { before, after: a.offsetHeight };
      }, held);
      await pause(150);
      const heldAfter = await page.evaluate((h) => { const t = document.getElementById('d-dmthread');
        return Math.round(t.querySelector('[data-mid="' + h.on + '"]').getBoundingClientRect().top - t.getBoundingClientRect().top); }, held);
      chk(held.aboveTop < 0 && grow.after > grow.before + 10, 'CONTROL ' + tag + ': the row above the reader, cut off at the top of the view, grew (anchoring off)', JSON.stringify([held, grow]));
      chk(Math.abs(heldAfter - held.at) <= 2, '#11480 ' + tag + ': a row growing above a reader back in the conversation leaves the message they are on (' + held.on + ') where it was', JSON.stringify([held.at, heldAfter]));

      // --- A project room: real room rows, painted as paintRoom paints them; the newest post gets a reaction.
      await page.addStyleTag({ content: '#pj-room { display: block !important; height: 500px !important; max-height: 500px !important; min-height: 0 !important; overflow-y: auto !important; flex: none !important; }' });
      await page.evaluate(() => {
        const box = document.getElementById('pj-room');
        for (let el = box; el && el !== document.body; el = el.parentElement) { el.hidden = false; if (getComputedStyle(el).display === 'none') el.style.display = 'block'; }
        const p = { id: 'fleetbuilders', name: 'Fleet Builders', members: [] };
        holdFloorOnResize(box);
        const posts = Array.from({ length: 40 }, (_, i) => window.__msg(100 + i));
        paintThreadInto(box, posts.map((m) => pjRoomRow(m, p)).join(''), true, true, false);
      });
      await pause(100);
      const roomBefore = await newest('pj-room');
      await page.evaluate(() => { const t = document.getElementById('pj-room'); const rows = t.querySelectorAll('[data-mid]');
        repaintReactions(rows[rows.length - 1].querySelector('.rxns'), [{ emoji: '🔥', who: ['you'] }]); });
      await pause(150);
      const roomAfter = await newest('pj-room');
      chk(roomBefore.gap <= 4 && !roomBefore.pill && roomAfter.pill && roomAfter.height > roomBefore.height + 10, 'CONTROL ' + tag + ': in the room, at the newest post, the reaction grew it', JSON.stringify([roomBefore, roomAfter.height]));
      chk(roomAfter.below <= 1 && roomAfter.pillBelow !== null && roomAfter.pillBelow <= 0 && roomAfter.gap <= 4,
        '#11480 ' + tag + ': in the room, the newest post and its reaction are fully in view after reacting', JSON.stringify(roomAfter));
      chk(errs.length === 0, 'no page errors ' + tag, JSON.stringify(errs));
      await page.close();
    } finally {
      await browser.close();
    }
  }
  srv.close();
  if (fail.length) { console.log('FAIL: ' + fail.length); process.exit(1); }
  console.log('All checks passed');
})().catch((e) => { console.error(e); srv.close(); process.exit(2); });
