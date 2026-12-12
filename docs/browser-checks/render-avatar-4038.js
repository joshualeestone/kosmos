'use strict';
// Browser-check-surface: pictureLanded pictureSaid picsaved d-file-btn d-file d-img d-msg d-untied d-withdrawn cropmodal crop-go avatarKey detail-av you-face you-file-btn you-msg detailGo

/**
 * #4038 (Josh, 2026-09-26: "Change picture for an agent doesn't seem to be working"). A sandboxed board:
 *  - a tied agent (April): "Change picture" opens the picker; a chosen PNG (solid red) is saved ("April's new picture is saved.") and REACHES
 *    the picture on her page and on her card on the board (read by pixel colour, not by src, so a stale image fails);
 *    choosing the same file again saves again (the input is cleared each time);
 *  - an untied agent (a stranger's pane): the button is disabled, the reason is on the page, and no picker opens.
 *  - back on a tied agent the button is live and names no reason (aria-describedby is set only while disabled);
 *  - April leaves the board while her page is open: disabled, naming #d-withdrawn; she returns: live, no stale reason.
 *  - kosmos#10933: a saved picture is confirmed by the picture itself, read back from the board (a blob of the bytes it
 *    gives back, equal to those sent), beside "April's new picture is saved." / "Your new picture is saved."; "Saving the
 *    picture..." while it is in flight; a refused save says why and what to do, shows no picture and keeps the old one; a
 *    picture read back as other bytes is never confirmed.
 *  - kosmos#10932 (at this check's desktop size; phone size, by tap in Chromium and WebKit, was measured by hand on
 *    the branch): a click on the PICTURE changes it as the button does: on April's page opened on its conversation it
 *    opens the picker with the page left where it is, shows her Profile section once a picture is chosen, and the
 *    picture saved that way reaches her page; your own picture in Settings opens your picker and saves. On a withdrawn
 *    or untied agent it opens nothing (those two arms guard only a later handler that skips the button: a disabled
 *    button opens nothing on main too).
 *
 * Run: NODE_PATH=~/work/pw-runtime/node_modules HEADED=0 node docs/browser-checks/render-avatar-4038.js [shotsDir]
 */
require('./lib-sandbox-home.js');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-avatar4038-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
process.env.AGENT_WORKFORCE_WORKERS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-avatar4038-workers-'));
process.env.AGENT_WORKFORCE_PROJECTS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-avatar4038-projects-'));
process.env.AGENT_WORKFORCE_LAUNCH = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-avatar4038-launch-'));
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_CONFIG_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-avatar4038-config-'));
process.env.AGENT_WORKFORCE_TMUX_BIN = '/bin/echo';

const { chromium } = require('playwright');
const fleet = require('../../test-support/fleet');
const srv = require('../../server.js');

const fail = [];
function chk(ok, label, extra) {
  console.log((ok ? 'PASS  ' : 'FAIL  ') + label + (extra ? '  ' + extra : ''));
  if (!ok) fail.push(label);
}

/* A 16x16 PNG of one colour, built here so the check carries no binary fixture. */
function solidPng(r, g, b) {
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
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(w * 3).map((_, i) => [r, g, b][i % 3])]);
  const raw = Buffer.concat(Array.from({ length: h }, () => row));
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

(async () => {
  fleet.install([
    fleet.agent('april', { state: 'idle', displayName: 'April', role: 'a researcher' }),
    fleet.stranger('outsider'),
  ]);
  const red = path.join(SANDBOX, 'red.png');
  fs.writeFileSync(red, solidPng(220, 20, 20));
  const SHOTS = process.argv[2] || null;
  const server = await srv.start(0);
  const URL = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ headless: process.env.HEADED === '0' });
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(URL, { waitUntil: 'networkidle' });
  if (await page.$('#firstrun:not([hidden])')) { await page.keyboard.press('Escape'); await page.waitForTimeout(400); }
  await page.waitForSelector('[data-agent="april"]', { timeout: 8000 });

  /* The colour at the centre of an <img>, read through a canvas: what the person SEES, not what src says. */
  const colourOf = (sel) => page.evaluate((s) => {
    const img = document.querySelector(s);
    if (!img || !img.complete || !img.naturalWidth) return null;
    const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
    const x = c.getContext('2d'); x.drawImage(img, 0, 0);
    const d = x.getImageData(Math.floor(c.width / 2), Math.floor(c.height / 2), 1, 1).data;
    return [d[0], d[1], d[2]];
  }, sel);
  const isRed = (c) => !!c && c[0] > 180 && c[1] < 80 && c[2] < 80;

  await page.evaluate(() => openDetail('april', 'profile'));
  await page.waitForSelector('#d-file-btn', { state: 'visible', timeout: 5000 });
  chk(!(await colourOf('#d-img')) || !isRed(await colourOf('#d-img')), 'CONTROL: April\'s page picture is not red before the upload');
  for (const round of ['first', 'same file again']) {
    const [chooser] = await Promise.all([page.waitForEvent('filechooser', { timeout: 4000 }), page.click('#d-file-btn')]);
    await chooser.setFiles(red);
    // kosmos#6722: a chosen picture opens the picture editor first, and is saved only by its Save. Without this press the
    // check waited for a "Saved." that the page no longer writes before Save (it timed out on PR #6869's run).
    const editor = await page.waitForSelector('#cropmodal:not([hidden])', { timeout: 5000 }).then(() => true, () => false);
    chk(editor, `(${round}) the picture editor opens for the chosen picture`);
    if (editor) await page.click('#crop-go');
    await page.waitForFunction(() => /new picture is saved|not saved|could not read/.test(document.getElementById('d-msg').textContent), null, { timeout: 8000 }).catch(() => {});
    const msg = await page.evaluate(() => document.getElementById('d-msg').textContent);
    chk(msg === 'April\u2019s new picture is saved.', `(${round}) the chosen picture is saved, and the page says so (#10933)`, JSON.stringify(msg));
    await page.evaluate(() => { document.getElementById('d-msg').textContent = ''; });
  }
  await page.waitForTimeout(800);
  const pageColour = await colourOf('#d-img');
  chk(isRed(pageColour), 'the new picture reaches April\'s page', JSON.stringify(pageColour));
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'avatar-page.png') });
  await page.evaluate(() => showTab && showTab('agents'));
  await page.waitForTimeout(6000);   // a board poll repaints the cards
  const cardColour = await colourOf('[data-agent="april"] img');
  chk(isRed(cardColour), 'the new picture reaches April\'s card on the board', JSON.stringify(cardColour));
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'avatar-board.png') });

  await page.evaluate(() => openDetail('outsider', 'profile'));
  await page.waitForTimeout(1200);
  const untied = await page.evaluate(() => ({ btn: document.getElementById('d-file-btn').disabled, why: !document.getElementById('d-untied').hidden && document.getElementById('d-untied').textContent }));
  chk(untied.btn === true, 'on an untied agent Change picture is disabled, not a silent no-op', JSON.stringify(untied));
  chk(!!untied.why && /not change its picture/.test(untied.why), 'and the page says why', JSON.stringify(untied.why));
  let opened = false;
  await Promise.all([page.waitForEvent('filechooser', { timeout: 1500 }).then(() => { opened = true; }).catch(() => {}),
    page.click('#d-file-btn', { force: true, timeout: 1500 }).catch(() => {})]);
  chk(!opened, 'and no picker opens for it (not a regression guard: main opened none either, silently)');
  const untiedDesc = await page.evaluate(() => document.getElementById('d-file-btn').getAttribute('aria-describedby'));
  chk(untiedDesc === 'd-untied', 'the disabled button names the sentence that says why', JSON.stringify(untiedDesc));
  await page.evaluate(() => openDetail('april', 'profile'));
  await page.waitForTimeout(1200);
  const back = await page.evaluate(() => ({ btn: document.getElementById('d-file-btn').disabled, desc: document.getElementById('d-file-btn').getAttribute('aria-describedby') }));
  chk(back.btn === false && back.desc === null, 'back on a tied agent the button is live and names no stale reason', JSON.stringify(back));

  /* kosmos#9672: the agent page picture is now asked for by version (?v=) and the browser may keep it, so a DIFFERENT
     picture must still reach the page (the red rounds above cannot tell a refreshed picture from a stale one), and so
     must one whose save-time poll failed: tick swallows the failure, and the page redraws the picture on a later poll. */
  const isBlue = (c) => !!c && c[2] > 180 && c[0] < 80 && c[1] < 80;
  const isGreen = (c) => !!c && c[1] > 180 && c[0] < 80 && c[2] < 80;
  const blue = path.join(SANDBOX, 'blue.png'); fs.writeFileSync(blue, solidPng(20, 20, 220));
  const green = path.join(SANDBOX, 'green.png'); fs.writeFileSync(green, solidPng(20, 200, 20));
  const pickAndSave = async (file) => {
    const [ch] = await Promise.all([page.waitForEvent('filechooser', { timeout: 4000 }), page.click('#d-file-btn')]);
    await ch.setFiles(file);
    if (await page.waitForSelector('#cropmodal:not([hidden])', { timeout: 5000 }).then(() => true, () => false)) await page.click('#crop-go');
    await page.waitForFunction(() => /new picture is saved|not saved|could not read/.test(document.getElementById('d-msg').textContent), null, { timeout: 8000 }).catch(() => {});
    const m = await page.evaluate(() => document.getElementById('d-msg').textContent);
    await page.evaluate(() => { document.getElementById('d-msg').textContent = ''; });
    return m;
  };
  chk(isRed(await colourOf('#d-img')), 'CONTROL (#9672): April\'s page shows the red picture before the blue one');
  const redSrc = await page.evaluate(() => document.getElementById('d-img').getAttribute('src'));
  chk(await pickAndSave(blue) === 'April\u2019s new picture is saved.', '(#9672) a different picture is saved');
  /* The confirmation is read back from the picture's own address, not from the save's poll, so wait for the ADDRESS to change and that picture to load. */
  await page.waitForFunction((old) => { const i = document.getElementById('d-img'); return i.getAttribute('src') !== old && i.complete && i.naturalWidth > 0; }, redSrc, { timeout: 8000 }).catch(() => {});
  const blueColour = await colourOf('#d-img');
  chk(isBlue(blueColour), '(#9672) a different picture reaches April\'s page', JSON.stringify(blueColour));
  const pageSrc = await page.evaluate(() => document.getElementById('d-img').getAttribute('src'));
  chk(/\/avatar\?v=\d+$/.test(pageSrc || ''), '(#9672) the page picture is asked for by version, not a fresh ?t=', JSON.stringify(pageSrc));
  /* What the change is for: the browser KEPT that answer, so a reopen costs no request (a remote board pays a tunnel
     round trip for each). only-if-cached answers from the HTTP cache or fails; a no-store answer is never in it. */
  const cachedOnly = (u) => page.evaluate(async (x) => { try { const r = await fetch(x, { cache: 'only-if-cached', mode: 'same-origin' }); return r.status; } catch (e) { return 'not cached: ' + e.message; } }, u);
  const kept = await cachedOnly(pageSrc);
  /* A time that is a whole second is never kept, by design (a disk that records only seconds; server.js), about one
     save in a thousand: then the expected answer is "not cached", so the check does not go red on correct code. */
  const wholeSecond = Number((/[?&]v=(\d+)/.exec(pageSrc || '') || [])[1]) % 1000 === 0;
  chk(wholeSecond ? kept !== 200 : kept === 200, '(#9672) the browser kept the page picture (a fetch that may only use the cache gets it)'
    + (wholeSecond ? ' [whole-second time this run: expected NOT kept]' : ''), JSON.stringify(kept));
  /* CONTROL: the bare address, answered no-store, actually fetched by the browser, and then not in the cache. */
  const bareUrl = pageSrc.replace(/\?v=\d+$/, '');
  await page.evaluate(async (x) => { await (await fetch(x)).arrayBuffer(); }, bareUrl);
  const bare = await cachedOnly(bareUrl);
  chk(bare !== 200, 'CONTROL (#9672): the same picture fetched at its unversioned (no-store) address is not kept', JSON.stringify(bare));
  /* Every status poll from the page fails while __fail9672 is set (window.fetch, so a service worker cannot hide it). */
  await page.evaluate(() => {
    window.__fail9672 = true;
    const real = window.fetch;
    window.fetch = function (u, o) {
      if (window.__fail9672 && /\/api\/status(\?|$)/.test(String(u && u.url ? u.url : u))) return Promise.reject(new TypeError('kosmos#9672 check: this poll fails'));
      return real.call(this, u, o);
    };
  });
  chk(await pickAndSave(green) === 'April\u2019s new picture is saved.', '(#9672) a picture saved while every poll fails is still confirmed (#10933: read back from its own address)');
  await page.waitForTimeout(1500);
  chk(isBlue(await colourOf('#d-img')), 'CONTROL (#9672): with the save\'s own poll failed, the page still shows the old (blue) picture');
  await page.evaluate(() => { window.__fail9672 = false; });
  let greenColour = null;
  for (let i = 0; i < 30 && !isGreen(greenColour); i++) { await page.waitForTimeout(500); greenColour = await colourOf('#d-img'); }
  chk(isGreen(greenColour), '(#9672) once polls answer again, the new picture reaches April\'s page without reopening it', JSON.stringify(greenColour));

  /* kosmos#10933: a saved picture is confirmed by the picture itself, read back from the board, and only once it has
     landed. The PUT is held for a moment so the in-between words can be read. */
  const pickOnly = async (file) => {
    const [ch] = await Promise.all([page.waitForEvent('filechooser', { timeout: 4000 }), page.click('#d-file-btn')]);
    await ch.setFiles(file);
    if (await page.waitForSelector('#cropmodal:not([hidden])', { timeout: 5000 }).then(() => true, () => false)) await page.click('#crop-go');
  };
  const agentAvatar = '**/api/agent/april/avatar*';
  await page.route(agentAvatar, async (route) => {
    try {   // #6022: the answer inside a try, so a page closing first cannot crash the check
      if (route.request().method() === 'PUT') await new Promise((r) => setTimeout(r, 1500));
      await route.continue();
    } catch { await route.abort().catch(() => {}); }
  });
  await pickOnly(red);
  await page.waitForTimeout(500);
  const during = await page.evaluate(() => ({ t: document.getElementById('d-msg').textContent, img: !!document.querySelector('#d-msg img') }));
  chk(during.t === 'Saving the picture\u2026' && !during.img, '(#10933) while the save is in flight it says so, with no picture yet', JSON.stringify(during));
  await page.waitForFunction(() => /new picture is saved|not saved|could not read/.test(document.getElementById('d-msg').textContent), null, { timeout: 8000 }).catch(() => {});
  chk(await page.evaluate(() => document.getElementById('d-msg').textContent) === 'April\u2019s new picture is saved.', '(#10933) then it says April\'s new picture is saved');
  const rowColour = await colourOf('#d-msg .picsaved img');
  chk(isRed(rowColour), '(#10933) beside the words, the new picture itself (red), as the board gives it back', JSON.stringify(rowColour));
  chk(await page.evaluate(() => { const i = document.querySelector('#d-msg .picsaved img'); return !!i && /^blob:/.test(i.getAttribute('src') || ''); }),
    '(#10933) the picture shown is a blob of bytes, not an address the page could have kept (that they are the bytes read back: the arm below)');
  await page.unroute(agentAvatar);
  /* Read back wrong: the board answers the picture's address with other bytes (the earlier green). The save went
     through, but nothing confirms it, so the page says so and shows no picture. */
  /* window.fetch, as the #9672 arm does: the page's service worker answers its picture GETs, which a route never sees. */
  const greenB64 = fs.readFileSync(green).toString('base64');
  await page.evaluate((b64) => {
    const real = window.__realFetch10933 = window.fetch;
    window.fetch = function (u, o) {
      if (/\/api\/agent\/april\/avatar$/.test(String(u && u.url ? u.url : u)) && (!o || !o.method || o.method === 'GET')) {
        const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
        return Promise.resolve(new Response(bin, { status: 200, headers: { 'content-type': 'image/png' } }));
      }
      return real.call(this, u, o);
    };
  }, greenB64);
  await page.evaluate(() => { document.getElementById('d-msg').textContent = ''; });   // not the last arm's words
  await pickOnly(blue);
  await page.waitForFunction(() => /new picture is saved|not saved|could not read/.test(document.getElementById('d-msg').textContent), null, { timeout: 8000 }).catch(() => {});
  const mism = await page.evaluate(() => ({ t: document.getElementById('d-msg').textContent, img: !!document.querySelector('#d-msg img') }));
  chk(mism.t === 'The picture was sent, but Kosmos could not read it back to show you. If it does not appear, choose it again.' && !mism.img,
    '(#10933) a picture read back as something else is never confirmed', JSON.stringify(mism));
  await page.evaluate(() => { window.fetch = window.__realFetch10933; });
  /* Refused: plain words with the next step, no picture, and the old picture stays. */
  const beforeRefused = await page.evaluate(() => document.getElementById('d-img').getAttribute('src'));
  await page.route(agentAvatar, (route) => route.request().method() === 'PUT'
    ? route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: 'that has to be a PNG, JPEG, WebP or GIF' }) })
    : route.continue());
  await pickOnly(green);
  await page.waitForFunction(() => /not saved/.test(document.getElementById('d-msg').textContent), null, { timeout: 8000 }).catch(() => {});
  const refusedA = await page.evaluate(() => ({ t: document.getElementById('d-msg').textContent, img: !!document.querySelector('#d-msg img') }));
  chk(refusedA.t === 'The picture was not saved: that has to be a PNG, JPEG, WebP or GIF. Choose it again to try once more.' && !refusedA.img,
    '(#10933) a refused save says so plainly, with the next step, and shows no picture', JSON.stringify(refusedA));
  await page.waitForTimeout(800);
  chk(await page.evaluate(() => document.getElementById('d-img').getAttribute('src')) === beforeRefused, '(#10933) and April\'s page keeps the picture it had');
  await page.unroute(agentAvatar);
  /* A dropped connection says so in plain words, not the engine's "Failed to fetch" / "Load failed". */
  await page.route(agentAvatar, (route) => route.request().method() === 'PUT' ? route.abort('connectionreset') : route.continue());
  await page.evaluate(() => { document.getElementById('d-msg').textContent = ''; });
  await pickOnly(green);
  await page.waitForFunction(() => /not saved/.test(document.getElementById('d-msg').textContent), null, { timeout: 8000 }).catch(() => {});
  chk(await page.evaluate(() => document.getElementById('d-msg').textContent) === 'The picture was not saved: the connection to your computer dropped. Choose it again to try once more.',
    '(#10933) a dropped connection is said in plain words', JSON.stringify(await page.evaluate(() => document.getElementById('d-msg').textContent)));
  await page.unroute(agentAvatar);
  /* Two saves in a row, the first one slower: the later save's confirmation stands. */
  let puts = 0;
  await page.route(agentAvatar, async (route) => {
    try {   // #6022: the answer inside a try, so a page closing first cannot crash the check
      if (route.request().method() === 'PUT' && ++puts === 1) await new Promise((r) => setTimeout(r, 3000));
      await route.continue();
    } catch { await route.abort().catch(() => {}); }
  });
  await page.evaluate(() => { document.getElementById('d-msg').textContent = ''; });
  await pickOnly(red);
  await page.waitForTimeout(300);
  await pickOnly(blue);
  await page.waitForFunction(() => /new picture is saved|not saved|could not read/.test(document.getElementById('d-msg').textContent), null, { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(500);   // a late answer from the first save would land in this time
  const twoSaves = await page.evaluate(() => document.getElementById('d-msg').textContent);
  const lastRow = await colourOf('#d-msg .picsaved img');
  chk(twoSaves === 'April\u2019s new picture is saved.' && isBlue(lastRow), '(#10933) of two saves in a row, the later one\'s confirmation stands', JSON.stringify([twoSaves, lastRow]));
  await page.unroute(agentAvatar);
  /* And the board ends on that picture: the later save is sent only after the earlier one is answered (review 2:
     without the queue the slow red upload landed last, so the board kept red while the line confirmed blue). */
  const boardHas = await page.evaluate(async () => {
    const b = await (await fetch('/api/agent/april/avatar?probe=' + Date.now(), { cache: 'no-store' })).blob();
    const i = new Image(); i.src = URL.createObjectURL(b); await i.decode();
    const c = document.createElement('canvas'); c.width = i.naturalWidth; c.height = i.naturalHeight;
    const x = c.getContext('2d'); x.drawImage(i, 0, 0);
    const d = x.getImageData(Math.floor(c.width / 2), Math.floor(c.height / 2), 1, 1).data;
    return [d[0], d[1], d[2]];
  });
  chk(isBlue(boardHas), '(#10933) and the board ends on the picture confirmed (blue), not the slower earlier one', JSON.stringify(boardHas));
  /* A removal pressed while a save is still out: it waits for that save, so the board ends with no picture and the
     line says the picture was removed (review 3: without the queue the removal reached the board first and the save
     put a picture back under "Picture removed."). */
  await page.route(agentAvatar, async (route) => {
    try {   // #6022: the answer inside a try, so a page closing first cannot crash the check
      if (route.request().method() === 'PUT') await new Promise((r) => setTimeout(r, 2000));
      await route.continue();
    } catch { await route.abort().catch(() => {}); }
  });
  await pickOnly(green);
  await page.waitForTimeout(300);
  await page.click('#d-remove');
  await page.waitForFunction(() => /removed/.test(document.getElementById('d-msg').textContent), null, { timeout: 10000 }).catch(() => {});
  await page.waitForTimeout(3000);   // past the held upload, so the board is read after both have reached it
  const afterRemove = await page.evaluate(async () => ({
    said: document.getElementById('d-msg').textContent,
    board: (await fetch('/api/agent/april/avatar?probe=' + Date.now(), { cache: 'no-store' })).status,
  }));
  chk(afterRemove.said === 'Picture removed.' && afterRemove.board === 404,
    '(#10933) a removal pressed during a save waits for it: the board ends with no picture, and the line says so', JSON.stringify(afterRemove));
  await page.unroute(agentAvatar);
  await page.evaluate(() => { document.getElementById('d-msg').textContent = ''; });

  /* Withdrawn, driven live: April leaves the board while her page is open, then comes back. */
  /* kosmos#10932: whether a click on the agent's picture opens a picker (forced, so a disabled look cannot hide it). */
  const faceOpens = async () => {
    let opened = false;
    await Promise.all([page.waitForEvent('filechooser', { timeout: 1500 }).then(() => { opened = true; }).catch(() => {}),
      page.click('#panel-detail .detail-av', { force: true, timeout: 1500 }).catch(() => {})]);
    return opened;
  };
  const btnState = () => page.evaluate(() => ({ btn: document.getElementById('d-file-btn').disabled,
    desc: document.getElementById('d-file-btn').getAttribute('aria-describedby'), shown: !document.getElementById('d-withdrawn').hidden }));
  fleet.install([fleet.stranger('outsider')]);
  await page.waitForFunction(() => !document.getElementById('d-withdrawn').hidden, null, { timeout: 15000 }).catch(() => {});
  const gone = await btnState();
  chk(gone.shown && gone.btn === true && gone.desc === 'd-withdrawn', 'a withdrawn agent\'s button is disabled and names the withdrawn sentence', JSON.stringify(gone));
  chk(!(await faceOpens()), '(#10932) a click on a withdrawn agent\'s picture opens no picker');
  fleet.install([fleet.agent('april', { state: 'idle', displayName: 'April', role: 'a researcher' }), fleet.stranger('outsider')]);
  await page.waitForFunction(() => document.getElementById('d-withdrawn').hidden, null, { timeout: 15000 }).catch(() => {});
  const returned = await btnState();
  chk(!returned.shown && returned.btn === false && returned.desc === null, 'when she is back the button is live and names no stale reason', JSON.stringify(returned));
  /* kosmos#10932: the picture itself. Opened on her conversation (not Profile, where the button is), a click on her
     face shows the Profile section and opens the picker; the picture chosen that way is saved and reaches her page. */
  const isYellow = (c) => !!c && c[0] > 180 && c[1] > 180 && c[2] < 80;
  const yellow = path.join(SANDBOX, 'yellow.png'); fs.writeFileSync(yellow, solidPng(230, 220, 20));
  await page.evaluate(() => openDetail('april', 'talk'));
  await page.waitForTimeout(1200);
  chk(await page.evaluate(() => detailSection('profile').hidden), 'CONTROL (#10932): April\'s page is opened on a section other than Profile');
  const beforeSrc = await page.evaluate(() => document.getElementById('d-img').getAttribute('src'));
  let faceChooser = null;
  await Promise.all([page.waitForEvent('filechooser', { timeout: 4000 }).then((c) => { faceChooser = c; }).catch(() => {}),
    page.click('#panel-detail .detail-av', { timeout: 3000 }).catch(() => {})]);
  chk(!!faceChooser, '(#10932) a click on April\'s picture opens the picker');
  chk(!!faceChooser && await page.evaluate(() => detailSection('profile').hidden && !detailSection('talk').hidden),
    '(#10932) the picker is open and the page stays on her conversation');
  if (faceChooser) {
    await faceChooser.setFiles(yellow);
    await page.waitForFunction(() => !detailSection('profile').hidden, null, { timeout: 4000 }).catch(() => {});
    chk(await page.evaluate(() => !detailSection('profile').hidden), '(#10932) once a picture is chosen her Profile section shows, where its message lands');
    if (await page.waitForSelector('#cropmodal:not([hidden])', { timeout: 5000 }).then(() => true, () => false)) await page.click('#crop-go');
    await page.waitForFunction(() => /new picture is saved|not saved|could not read/.test(document.getElementById('d-msg').textContent), null, { timeout: 8000 }).catch(() => {});
    chk(await page.evaluate(() => document.getElementById('d-msg').textContent) === 'April\u2019s new picture is saved.', '(#10932) the picture chosen from a click on the face is saved');
    await page.waitForFunction((old) => { const i = document.getElementById('d-img'); return i.getAttribute('src') !== old && i.complete && i.naturalWidth > 0; }, beforeSrc, { timeout: 8000 }).catch(() => {});
    const y = await colourOf('#d-img');
    chk(isYellow(y), '(#10932) and reaches April\'s page', JSON.stringify(y));
  }
  await page.evaluate(() => openDetail('outsider', 'talk'));
  await page.waitForTimeout(1200);
  chk(await page.evaluate(() => document.getElementById('d-file-btn').disabled), 'CONTROL (#10932): the untied agent\'s button is disabled');
  chk(!(await faceOpens()), '(#10932) a click on an untied agent\'s picture opens no picker');
  /* Your own picture, in Settings. */
  await page.evaluate(() => showTab('settings'));
  await page.waitForTimeout(1000);
  await page.evaluate(() => document.getElementById('you-face').scrollIntoView({ block: 'center' }));
  let youChooser = null;
  await Promise.all([page.waitForEvent('filechooser', { timeout: 4000 }).then((c) => { youChooser = c; }).catch(() => {}),
    page.click('#you-face', { timeout: 3000 }).catch(() => {})]);
  chk(!!youChooser, '(#10932) a click on your own picture in Settings opens your picker');
  if (youChooser) {
    await youChooser.setFiles(yellow);
    if (await page.waitForSelector('#cropmodal:not([hidden])', { timeout: 5000 }).then(() => true, () => false)) await page.click('#crop-go');
    await page.waitForFunction(() => /new picture is saved|not saved|could not read/.test(document.getElementById('you-msg').textContent), null, { timeout: 8000 }).catch(() => {});
    chk(await page.evaluate(() => document.getElementById('you-msg').textContent) === 'Your new picture is saved.', '(#10932) your picture chosen from a click on it is saved');
    /* kosmos#10933: the confirmation shows the picture itself, as the board gives it back (yellow), in view. */
    const youRowColour = await colourOf('#you-msg .picsaved img');
    chk(isYellow(youRowColour), '(#10933) your confirmation shows your new picture itself', JSON.stringify(youRowColour));
    chk(await page.evaluate(() => { const r = document.getElementById('you-msg').getBoundingClientRect(); return r.height > 0 && r.top >= 0 && r.bottom <= innerHeight; }),
      '(#10933) and it is in view (at this desktop size; phone size measured by hand)');
    /* A refused save says so plainly, with the next step, and shows no picture. */
    await page.route('**/api/you/avatar', (route) => route.request().method() === 'PUT'
      ? route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: 'that picture is larger than 5MB' }) })
      : route.continue());
    const [refCh] = await Promise.all([page.waitForEvent('filechooser', { timeout: 4000 }), page.click('#you-file-btn')]);
    await refCh.setFiles(red);
    if (await page.waitForSelector('#cropmodal:not([hidden])', { timeout: 5000 }).then(() => true, () => false)) await page.click('#crop-go');
    await page.waitForFunction(() => /not saved/.test(document.getElementById('you-msg').textContent), null, { timeout: 8000 }).catch(() => {});
    const refused = await page.evaluate(() => ({ t: document.getElementById('you-msg').textContent, img: !!document.querySelector('#you-msg img') }));
    chk(refused.t === 'The picture was not saved: that picture is larger than 5MB. Choose it again to try once more.' && !refused.img,
      '(#10933) a refused save of your picture says so, with the next step, and shows no picture', JSON.stringify(refused));
    await page.unroute('**/api/you/avatar');
  }
  chk(errors.length === 0, 'no page errors', JSON.stringify(errors.slice(0, 2)));

  await browser.close();
  server.close();
  console.log(fail.length ? `FAILED: ${fail.length}` : 'All checks passed');
  process.exit(fail.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
