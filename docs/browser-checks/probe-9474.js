'use strict';
// kosmos#9474 one-off reproduction (never merged). Reuses render-dm-sendjump-4639's harness: the real page over file://, fetch stubbed.
require('./lib-sandbox-home.js');
const path = require('node:path'); const fs = require('node:fs'); const pw = require('playwright');
const PAGE = 'file://' + path.join(path.resolve(__dirname, '..', '..'), 'web', process.env.PAGEFILE || 'index.html');
const SH = process.env.SHOTS || '/tmp/shots'; fs.mkdirSync(SH, { recursive: true });
const LONG = Array.from({ length: 14 }, (_, i) => 'Line ' + (i + 1) + ' of a longer message, with enough words on it to wrap once in a narrow window and fill a wide one.').join('\n');
const T0 = Date.parse('2026-09-29T14:00:00Z'); const at = (i) => new Date(T0 + i * 60000).toISOString();
let n = 0; let bad = 0;
async function one(engine, vp, layout, how, slow) {
  const b = await pw[engine].launch(); const page = await b.newPage({ viewport: { width: vp[0], height: vp[1] }, hasTouch: vp[0] < 500, deviceScaleFactor: 2 });
  const tag = [engine, vp.join('x'), layout, how, slow ? 'slow' : 'quick'].join(' ');
  try {
    await page.addInitScript(() => { window.setInterval = () => 0; const enc = (o) => new Response(JSON.stringify(o), { status: 200, headers: { 'content-type': 'application/json' } });
      window.fetch = async (url, init) => { const u = String(url); if (u.includes('/thread') && init && init.method === 'POST') { const body = JSON.parse(init.body || '{}'); if (window.__slowPost) await new Promise((r) => setTimeout(r, window.__slowPost)); window.__fx = { messages: window.__fx.messages.concat([{ at: new Date().toISOString(), text: body.text, delivery: { state: 'placed', paneState: 'idle' } }]) }; return enc({ delivery: { state: 'placed', at: new Date().toISOString() }, recorded: true }); } if (u.includes('/thread')) return enc(window.__fx); return enc({}); }; });
    await page.goto(PAGE);
    const rows = []; for (let i = 1; i <= 40; i++) rows.push(i % 3 ? { from: 'april', at: at(i), text: 'Agent message ' + i + ', long enough to take a line or two in the thread on screen.' } : { at: at(i), text: 'My message ' + i, delivery: { state: 'placed', paneState: 'idle' } });
    await page.evaluate(({ msgs, layout }) => { window.__pin = false; window.__fx = { messages: msgs, olderCount: 0 }; for (const k of Object.keys(TALK_PENDING)) delete TALK_PENDING[k]; if (layout === 'consolidated') { try { applyLayout('consolidated', true); } catch (e) { window.__lay = String(e); } }
      CURRENT = { sessionName: 'april', name: 'April' }; LAST = [{ sessionName: 'april', name: 'April', state: 'idle' }]; document.getElementById('panel-detail').hidden = false; const fr = document.getElementById('firstrun'); if (fr) fr.hidden = true; document.querySelectorAll('body > *').forEach((el) => { el.inert = false; }); }, { msgs: rows, layout });
    await page.evaluate(() => paintTalk('april', 'April')); await page.waitForTimeout(250);
    const shot = (w) => page.screenshot({ path: path.join(SH, tag.replace(/\W+/g, '-') + '-' + w + '.png') });
    const read = () => page.evaluate(() => { const el = document.getElementById('d-dmthread'); const bz = document.getElementById('d-busy'); const own = [...el.querySelectorAll('.msg.you')].pop(); const t = el.getBoundingClientRect(); const z = bz.getBoundingClientRect(); const o = own ? own.getBoundingClientRect() : null; const box = document.getElementById('d-talk-box'); const say = document.getElementById('d-say').getBoundingClientRect(); const cb = own ? (own.querySelector('.msg-bd') || own) : null;
      return { busy: !bz.hidden, gap: Math.round(el.scrollHeight - el.scrollTop - el.clientHeight), client: el.clientHeight, floor: el.__wasOnFloor, ownHidden: o ? Math.round(o.bottom - Math.min(t.bottom, bz.hidden ? 1e9 : z.top)) : null, overlapBusyThread: bz.hidden ? null : Math.round(t.bottom - z.top), box: [box.scrollHeight, box.clientHeight, Math.round(box.scrollTop)], page: [document.documentElement.scrollHeight, innerHeight, Math.round(scrollY)], busyTop: Math.round(z.top), sayTop: Math.round(say.top), sayBottom: Math.round(say.bottom) }; });
    const work = (on) => page.evaluate((on) => paintBusy(on ? { sessionName: 'april', name: 'April', state: 'working' } : { sessionName: 'april', name: 'April', state: 'idle' }, 'April'), on);
    if (slow) await page.evaluate(() => { window.__slowPost = 900; });
    const before = await read();
    await page.fill('#d-say', LONG); await page.waitForTimeout(150); const typed = await read();
    if (how === 'sameframe' || how === 'reading' || how === 'justabove') {
      if (how === 'reading') { await page.evaluate(() => { const el = document.getElementById('d-dmthread'); el.scrollTop = Math.floor(el.scrollHeight * 0.35); }); await page.waitForTimeout(150); }
      if (how === 'justabove') { await page.evaluate(() => { const el = document.getElementById('d-dmthread'); el.scrollTop = el.scrollHeight - el.clientHeight - 120; }); await page.waitForTimeout(150); }
      const was = await read();
      await page.evaluate(async (own) => { window.__fx = { messages: window.__fx.messages.concat([{ at: new Date().toISOString(), text: own, delivery: { state: 'placed', paneState: 'idle' } }]) }; await paintTalk('april', 'April'); if (window.__pin) pinToBottom(document.getElementById('d-dmthread')); paintBusy({ sessionName: 'april', name: 'April', state: 'working' }, 'April'); }, LONG);
      await page.waitForTimeout(500); const w = await read(); await shot(how); const wrong = how === 'justabove' ? w.gap < 100 : how === 'reading' ? Math.abs(w.gap - was.gap) < 200 ? false : w.gap < 50 : (w.ownHidden > 2 || w.gap > 4); n++; if (wrong) bad++;
      console.log((wrong ? 'REPRO ' : 'fine  ') + tag + ' ' + JSON.stringify({ was: was.gap, floor: w.floor, gap: w.gap, own: w.ownHidden })); return;
    }
    if (how === 'enter') { await page.focus('#d-say'); await page.keyboard.press('Enter'); } else await page.click('#d-send');
    const early = how === 'during'; if (early) { await page.waitForTimeout(80); await work(true); }
    await page.waitForTimeout(slow ? 1500 : 500); const sent = await read(); await shot('sent');
    if (!early) { await work(true); await page.waitForTimeout(400); }
    const working = await read(); await shot('working');
    await work(false); await page.waitForTimeout(300); const off = await read(); await work(true); await page.waitForTimeout(300); const again = await read();
    const wrong = [working, again].some((r) => r.ownHidden > 2 || r.overlapBusyThread > 1) || working.gap > 4; n++; if (wrong) bad++;
    console.log((wrong ? 'REPRO ' : 'fine  ') + tag + ' ' + JSON.stringify(wrong ? { before, typed, sent, working, off, again } : { gap: working.gap, own: working.ownHidden, box: working.box, page: working.page }));
  } catch (e) { console.log('ERR   ' + tag + ' ' + String(e && e.message).slice(0, 200)); } finally { await b.close(); }
}
(async () => {
  for (const engine of ['chromium', 'webkit']) for (const vp of [[1440, 900], [1200, 620], [880, 700], [390, 844]]) for (const how of ['sameframe', 'reading', 'justabove']) for (const k of [0, 1, 2, 3]) await one(engine, vp, 'tabs', how, k === 2);
  console.log('cases ' + n + ' reproduced ' + bad);
})();
