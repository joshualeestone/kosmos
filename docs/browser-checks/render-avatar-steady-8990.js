/* kosmos#8990: a poll that changes nothing rebuilds no avatar, in a real browser.
 *
 * The report: agent avatars "seem to reload continuously" in a project room.
 *
 * ⚠️ SCOPE: this proves the IDLE case (two idle agents, nothing on the board changing). The grid and the list are each
 * one write, so when any card or row changes (a working agent's memory reading or task line) the whole container is
 * still rewritten and every avatar in it fetched again. That case is kosmos#9004. Measured on main 87918b0c75 with a
 * project room open: every status poll rewrote the board's card grid (#grid, painted even while hidden behind the
 * room) and the agents rail (#alist) with innerHTML, so each member's avatar node was destroyed and rebuilt every
 * poll, and agent avatars were served no-store, so each rebuild fetched the picture again (32 rebuilds and 16 fetches
 * in 40 s for two agents). The fix writes each of the two only when its markup changed (setGridHtml, ALIST_HTML).
 *
 * Four arms, run in the order 1, 3, 4, 2 (arm 2 ends a session), because a guard that skips writes can fail in either
 * direction:
 *   1. STEADY: over the polls of a 16 s window (at least two are required) with nothing changing, no avatar node is added or removed in #grid or #alist
 *      and no avatar is fetched. The arm also asserts that the polls RAN (status responses counted), or "nothing was
 *      rebuilt" would be true of a page that never polled.
 *   2. A REAL CHANGE STILL PAINTS: one agent's session ends, and within a few polls both the grid and the rail stop
 *      showing it as running. A memo that never wrote again would pass arm 1 and fail here.
 *   3. A NEW PICTURE IS DRAWN (run before arm 2): an uploaded avatar replaces the avatar element in the grid and the
 *      rail. The avatar URLs carry the picture's version (?v=), so a new picture is a change of markup (#2698's rule).
 *   4. A FAILED PICTURE IS ASKED FOR AGAIN, BY ITSELF: with alpha's avatar answering 500, the address is asked for twice
 *      within 28 s, at about 5 and 15 s (one request a try however many places draw it, kosmos#9498; the next would be
 *      at 35 s), and beta's avatar nodes are not replaced meanwhile. Answering again, the grid and the rail both load.
 *
 * Run: NODE_PATH=$HOME/work/pw-runtime/node_modules node docs/browser-checks/render-avatar-steady-8990.js
 * Self-contained: a throwaway board (sandboxed data, fake tmux) on a free port, killed at the end.
 * Since kosmos#9672 slice 2 the page's one-request picture bundle is answered 404 here, so every picture takes the
 * per-agent route this check is about (the page's fallback); the bundle has its own check, render-avatar-bundle-9672.js.
 */
// Browser-check-surface: setGridHtml ALIST_HTML paintAgentListNow repaintAgentOrder AVATAR_RETRY_FIRST_MS AVATAR_RETRY_MAX_MS avatarRetrySoon
require('./lib-sandbox-home.js'); // #3675: never read the host Mac's real accounts
const { pastFirstRun } = require('./lib-past-firstrun.js'); // kosmos#9519
const { spawn, execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const { chromium } = require('playwright');

/* A 16x16 PNG of one colour (as render-avatar-4038.js builds it): a picture a browser can decode, so no avatar on this
   board fails to load unless an arm makes it. */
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

const REPO = path.resolve(__dirname, '..', '..');
const PORT = Number(execFileSync(process.execPath,
  ['-e', "const s=require('node:net').createServer();s.listen(0,'127.0.0.1',()=>{console.log(s.address().port);s.close();});"]).toString().trim());

let failures = 0, ran = 0;
const say = (n, cond, note) => {
  ran++;
  if (cond) console.log('PASS  ' + n + (note ? '  ' + note : ''));
  else { failures++; console.log('FAIL  ' + n + '  --  ' + (note || 'assertion failed')); }
};

(async () => {
  const roots = {};
  for (const k of ['DATA', 'WORKERS', 'LAUNCH', 'PROJECTS']) roots[k] = fs.mkdtempSync(path.join(os.tmpdir(), 'av8990-' + k.toLowerCase() + '-'));
  const fleet = require(path.join(REPO, 'test-support', 'fleet'));
  const panes = roots.DATA + '/fake-panes';
  const sessions = roots.DATA + '/fake-sessions';
  const setFleet = (names) => {
    fs.writeFileSync(panes, names.map((n) => fleet.line({ session: n + '-discord', claim: n, title: '✳ idle' })).join('\n'));
    fs.writeFileSync(sessions, names.map((n) => n + '-discord\n').join(''));
  };
  setFleet(['alpha', 'beta']);
  process.env.AGENT_WORKFORCE_DATA = roots.DATA;
  const store = require(path.join(REPO, 'engine', 'store'));
  store.saveAvatar('alpha', 'image/png', solidPng(220, 20, 20));
  store.saveAvatar('beta', 'image/png', solidPng(20, 20, 220));
  const srv = spawn(process.execPath, ['server.js'], { cwd: REPO, stdio: 'ignore', env: { ...process.env, PORT: String(PORT),
    AGENT_WORKFORCE_RELEASE_BASE: 'http://127.0.0.1:9/dist',
    AGENT_WORKFORCE_DATA: roots.DATA, AGENT_WORKFORCE_WORKERS: roots.WORKERS, AGENT_WORKFORCE_LAUNCH: roots.LAUNCH,
    AGENT_WORKFORCE_PROJECTS: roots.PROJECTS, AGENT_WORKFORCE_TMUX_BIN: path.join(REPO, 'test-support', 'fake-tmux.sh'),
    AGENT_WORKFORCE_FAKE_PANES: panes, AGENT_WORKFORCE_FAKE_SESSIONS: sessions } });
  const BASE = 'http://127.0.0.1:' + PORT;
  for (let i = 0; i < 50; i++) { try { if ((await fetch(BASE + '/api/status')).ok) break; } catch { /* not up yet */ } await new Promise((r) => setTimeout(r, 200)); }

  const b = await chromium.launch();
  /* serviceWorkers: 'block', as sibling checks do: the page registers web/sw.js, which answers /api/ pictures itself, and
     page.route() does not see a request a service worker handles, so arm 4's forced 500 would never apply. */
  const ctx = await b.newContext({ viewport: { width: 1400, height: 900 }, serviceWorkers: 'block' });
  const p = await ctx.newPage();
  /* kosmos#9672 slice 2: the page now draws every picture it can from ONE answer, /api/avatars (blob: addresses), and
     uses the per-agent route only for a picture that answer does not hold. Everything this check proves is about that
     route (steady repaints, a new version, a failed picture asked for again), so the bundle is answered 404 here, which
     is the page's own fallback. The bundle path is docs/browser-checks/render-avatar-bundle-9672.js. */
  await p.route('**/api/avatars', (r) => r.fulfill({ status: 404, contentType: 'application/json', body: '{"error":"off in this check"}' }));
  p.on('pageerror', (e) => say('no page error', false, e.message));
  try {
    await p.goto(BASE + '/', { waitUntil: 'networkidle' });
    await pastFirstRun(p);
    const id = await p.evaluate(async () => {
      const r = await fetch('/api/projects', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Avatar Check' }) });
      const pid = (await r.json()).project.id;
      for (const a of ['alpha', 'beta']) await fetch('/api/project/' + pid + '/agent/' + a, { method: 'POST', headers: { 'content-type': 'application/json' } });
      return pid;
    });
    await p.goto(BASE + '/?project=' + id, { waitUntil: 'networkidle' });
    await p.waitForTimeout(6000);   // the first polls settle the board before anything is counted

    const avatarFetches = []; const statusPolls = [];
    p.on('response', (r) => {
      const u = r.url();
      if (/\/api\/agent\/[^/]+\/avatar(\?|$)/.test(u)) avatarFetches.push(u.replace(BASE, ''));
      if (/\/api\/status(\?|$)/.test(u) && r.ok()) statusPolls.push(Date.now());   // a refused poll paints nothing
    });
    const start = await p.evaluate(() => {
      const isAv = (n) => n && n.nodeType === 1 && (n.nodeName === 'IMG' || n.nodeName.toLowerCase() === 'image')
        && /\/api\/agent\/[^/]+\/avatar(\?|$)/.test(n.getAttribute('src') || n.getAttribute('href') || '');
      window.__av8990 = { grid: 0, alist: 0 };
      const where = (n) => (n.closest && n.closest('#grid') ? 'grid' : n.closest && n.closest('#alist') ? 'alist' : null);
      const count = (n, target) => {
        if (!n || n.nodeType !== 1) return;
        const all = (isAv(n) ? [n] : []).concat([...(n.querySelectorAll ? n.querySelectorAll('img, image') : [])].filter(isAv));
        for (const a of all) { const w = where(a) || where(target); if (w) window.__av8990[w]++; }
      };
      new MutationObserver((ms) => { for (const m of ms) { m.addedNodes.forEach((n) => count(n, m.target)); m.removedNodes.forEach((n) => count(n, m.target)); } })
        .observe(document.body, { childList: true, subtree: true });
      const has = (sel) => [...document.querySelectorAll(sel + ' img, ' + sel + ' image')].filter(isAv).length;
      return { grid: has('#grid'), alist: has('#alist') };
    });
    say('fixture: both avatars are drawn in the grid and in the rail', start.grid === 2 && start.alist === 2, JSON.stringify(start));
    const decoded = await p.evaluate(() => [...document.querySelectorAll('#alist img')].filter((i) => /\/avatar(\?|$)/.test(i.getAttribute('src') || ''))
      .map((i) => i.complete && i.naturalWidth > 0));
    say('fixture: the avatars decode (a picture that fails would be retried and fetched again)', decoded.length === 2 && decoded.every(Boolean), JSON.stringify(decoded));

    // Arm 1: steady.
    await p.waitForTimeout(16000);
    const steady = await p.evaluate(() => ({ ...window.__av8990 }));
    say('the board polled during the steady window (else arm 1 proves nothing)', statusPolls.length >= 2, statusPolls.length + ' status responses');
    say('steady: no avatar node rebuilt in the grid', steady.grid === 0, steady.grid + ' added or removed');
    say('steady: no avatar node rebuilt in the rail', steady.alist === 0, steady.alist + ' added or removed');
    say('steady: no avatar fetched again', avatarFetches.length === 0, avatarFetches.length + ' fetches ' + avatarFetches.slice(0, 4).join(' '));

    // Arm 3 (run before arm 2, which ends beta's session): a NEW picture for alpha reaches the grid and the rail. The
    // avatar URL must change with the picture's version, or the memo sees identical markup and keeps the old picture.
    await p.evaluate(() => {
      const isAv = (n) => /\/api\/agent\/alpha\/avatar(\?|$)/.test(n.getAttribute('src') || n.getAttribute('href') || '');
      window.__oldAlpha = [...document.querySelectorAll('#grid image, #grid img, #alist img')].filter(isAv);
      window.__oldV = window.__oldAlpha.map((n) => (/[?&]v=(\d+)/.exec(n.getAttribute('src') || n.getAttribute('href') || '') || [])[1]);
    });
    const put = await p.evaluate(async (bytes) => {
      const r = await fetch('/api/agent/alpha/avatar', { method: 'PUT', headers: { 'content-type': 'image/png' }, body: new Uint8Array(bytes) });
      return r.status;
    }, [...solidPng(20, 200, 20)]);
    let pic = null;
    for (let i = 0; i < 40 && !(pic && pic.grid && pic.alist); i++) {
      await p.waitForTimeout(500);
      pic = await p.evaluate(() => {
        const isAv = (n) => /\/api\/agent\/alpha\/avatar(\?|$)/.test(n.getAttribute('src') || n.getAttribute('href') || '');
        // Replaced AND carrying a new version: an unrelated change elsewhere in the container also replaces alpha's node,
        // and only a different v= says the new picture itself changed the markup.
        const v = (n) => (/[?&]v=(\d+)/.exec(n.getAttribute('src') || n.getAttribute('href') || '') || [])[1];
        const fresh = (sel) => { const now = [...document.querySelectorAll(sel)].filter(isAv); return now.length > 0 && now.every((n) => !window.__oldAlpha.includes(n) && v(n) && !window.__oldV.includes(v(n))); };
        return { grid: fresh('#grid image, #grid img'), alist: fresh('#alist img'), old: window.__oldAlpha.length, oldV: window.__oldV };
      });
    }
    say('fixture: the new picture was saved (and alpha was drawn in both places before)', put >= 200 && put < 300 && pic && pic.old === 2, 'PUT ' + put + ' ' + JSON.stringify(pic));
    say('a new picture is drawn in the grid (its avatar element is replaced, with a new v=)', !!(pic && pic.grid), JSON.stringify(pic));
    say('a new picture is drawn in the rail (its avatar element is replaced, with a new v=)', !!(pic && pic.alist), JSON.stringify(pic));

    // Arm 4: a picture that FAILS to load is asked for again. Every alpha avatar GET now answers 500, and a new picture
    // changes alpha's markup, so the grid and the rail are rebuilt once (beta's picture with them, legitimately) and
    // alpha's new avatars load and fail. From two seconds after that rebuild, only the page's retry asks for alpha's
    // picture, so those requests are counted. Beta's avatar nodes are captured then too: a retry that rebuilt the
    // container would replace them.
    const retried = [];
    const onReq = (r) => { if (r.method() === 'GET' && /\/api\/agent\/alpha\/avatar\?[^#]*retry=/.test(r.url())) retried.push(Date.now()); };
    await p.route('**/api/agent/alpha/avatar*', (r) => (r.request().method() === 'GET' ? r.fulfill({ status: 500, body: '' }) : r.continue()));
    p.on('request', onReq);
    await p.evaluate(() => { window.__preAlpha = [...document.querySelectorAll('#grid image, #alist img')].filter((n) => /\/api\/agent\/alpha\/avatar/.test(n.getAttribute('src') || n.getAttribute('href') || '')); });
    const put2 = await p.evaluate(async (bytes) => (await fetch('/api/agent/alpha/avatar', { method: 'PUT', headers: { 'content-type': 'image/png' },
      body: new Uint8Array(bytes) })).status, [...solidPng(200, 200, 20)]);
    // Wait for the rebuild that the new version causes (alpha's avatar URL changes), then capture beta's nodes.
    let rebuiltFor = false;
    for (let i = 0; i < 30 && !rebuiltFor; i++) {
      await p.waitForTimeout(500);
      rebuiltFor = await p.evaluate(() => [...document.querySelectorAll('#grid image, #alist img')]
        .filter((n) => /\/api\/agent\/alpha\/avatar/.test(n.getAttribute('src') || n.getAttribute('href') || '')).length === 2
        && ![...document.querySelectorAll('#grid image, #alist img')].some((n) => window.__preAlpha.includes(n)));
    }
    const t0 = Date.now();
    await p.evaluate(() => { window.__beta = [...document.querySelectorAll('#grid image, #alist img')].filter((n) => /\/api\/agent\/beta\/avatar/.test(n.getAttribute('src') || n.getAttribute('href') || '')); });
    await p.waitForTimeout(28000);   // the tries are at about 5 and 15 s after the failure, so 28 s leaves the second room
    // for a loaded machine and still ends before the third (35 s)
    p.off('request', onReq);
    const betaKept = await p.evaluate(() => ({ n: window.__beta.length, kept: window.__beta.every((x) => x.isConnected) }));
    const late = retried.filter((t) => t >= t0 + 2000).map((t) => Math.round((t - t0) / 1000));
    say('fixture: the new picture was saved and drawn, and beta was captured in both places', put2 >= 200 && put2 < 300 && rebuiltFor && betaKept.n === 2, 'PUT ' + put2 + ' ' + JSON.stringify(betaKept));
    say('a failed avatar is asked for again, by itself, twice in 28 s and not a third time: one request a try for all its elements', late.length === 2, 'at ' + JSON.stringify(late) + ' s');
    say('the retry does not rebuild the container: beta\'s avatar nodes are the same ones', betaKept.kept, JSON.stringify(betaKept));
    const answered = new Map();   // Chromium fires no load event for an SVG <image>: the answer its address got is read
    p.on('response', (r) => { const u = new URL(r.url()); answered.set(u.pathname + u.search, r.status()); });
    await p.unroute('**/api/agent/alpha/avatar*');
    let both = null;
    for (let i = 0; i < 60 && !(both && both.grid && both.alist); i++) {
      await p.waitForTimeout(500);
      both = await p.evaluate(() => {
        const at = (sel) => [...document.querySelectorAll(sel)].find((x) => /\/api\/agent\/alpha\/avatar/.test(x.getAttribute('src') || x.getAttribute('href') || ''));
        const g = at('#grid image'); const l = at('#alist img');
        return { gridUrl: g && g.getAttribute('href'), alist: !!l && l.naturalWidth > 0 };
      });
      both.grid = /[?&]retry=/.test(both.gridUrl || '') && answered.get(both.gridUrl) === 200;   // at a new address: the rail's got a 200 at the old one
    }
    say('once the picture answers, the grid\'s and the rail\'s both load', !!(both && both.grid && both.alist), JSON.stringify(both));

    // Arm 2: a real change still paints both. First, beta is drawn as running in both, so the arm can fail.
    const running = await p.evaluate(() => {
      const on = (sel) => { const el = document.querySelector(sel + '[data-agent="beta"]'); return !!el && !el.classList.contains('notrunning'); };
      return { grid: on('#grid .acard'), alist: on('#alist .lrow') };
    });
    say('before the change, beta is drawn as running in the grid and the rail', running.grid && running.alist, JSON.stringify(running));
    setFleet(['alpha']);
    let seen = null;
    for (let i = 0; i < 40 && !(seen && seen.grid && seen.alist); i++) {
      await p.waitForTimeout(500);
      seen = await p.evaluate(() => {
        const gone = (sel) => { const el = document.querySelector(sel + '[data-agent="beta"]'); return !el || el.classList.contains('notrunning'); };
        return { grid: gone('#grid .acard'), alist: gone('#alist .lrow') };
      });
    }
    say('a change still paints: the grid stops showing beta as running', !!(seen && seen.grid), JSON.stringify(seen));
    say('a change still paints: the rail stops showing beta as running', !!(seen && seen.alist), JSON.stringify(seen));
  } catch (e) {
    say('the check ran to the end', false, String(e && e.stack || e));
  } finally {
    await b.close();
    srv.kill();
    for (const k of Object.keys(roots)) { try { fs.rmSync(roots[k], { recursive: true, force: true }); } catch { /* left for the OS */ } }
  }
  console.log(failures ? 'FAILED: ' + failures + ' of ' + ran : 'all good: ' + ran + ' passed');
  process.exit(failures ? 1 : 0);
})();
