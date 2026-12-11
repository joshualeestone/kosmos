/* kosmos#9672 slice 2: the rail's pictures come from ONE request, in a real browser.
 *
 * Through Kosmos+ every request is a tunnel round trip, and on a cold load the 22 rail pictures of Josh's board queued
 * in waves behind the start-up reads. The page now asks /api/avatars once, before those reads, and draws each picture
 * from it (a blob: address) when status reports the same version; anything else takes the per-agent route as before.
 *
 * Arms, each in its own browser context:
 *   1. COLD: a context with an empty cache draws both rail pictures from blob: addresses, both decode, ONE /api/avatars
 *      request was made, and no per-agent picture request at all.
 *   2. RELOAD: the same context reloaded asks /api/avatars again with If-None-Match, and no body crosses the wire (the
 *      server's 304; the cold arm's body size is the control that the measure can see bytes).
 *   3. A NEW PICTURE: alpha's picture is replaced; the next poll carries its new version, which the bundle does not hold,
 *      so the rail draws alpha from the route at the new version (and it decodes), while beta stays on the bundle.
 *   1b. (slice 3) in the cold load, /api/status goes out before /api/roles, and no second one before it answers: the
 *       first tick takes that answer rather than asking again.
 *   4. CONTROL: with /api/avatars answered 404, the rail draws from the route and asks for each picture, so arm 1's
 *      "no per-agent request" can fail (the page's fallback, and the shape of every board before this change).
 *
 * Run: NODE_PATH=$HOME/work/pw-runtime/node_modules node docs/browser-checks/render-avatar-bundle-9672.js
 * Self-contained: a throwaway board (sandboxed data, fake tmux) on a free port, killed at the end.
 */
// Browser-check-surface: avatarSrc avatarSwapToBundle AVATAR_BUNDLE avatarFileKey EARLY_STATUS
require('./lib-sandbox-home.js'); // #3675: never read the host Mac's real accounts
const { pastFirstRun } = require('./lib-past-firstrun.js'); // kosmos#9519
const { spawn, execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const { chromium } = require('playwright');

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

const REPO = path.resolve(__dirname, '..', '..');
const PORT = Number(execFileSync(process.execPath,
  ['-e', "const s=require('node:net').createServer();s.listen(0,'127.0.0.1',()=>{console.log(s.address().port);s.close();});"]).toString().trim());

let failures = 0, ran = 0;
const say = (n, cond, note) => {
  ran++;
  if (cond) console.log('PASS  ' + n + (note ? '  ' + note : ''));
  else { failures++; console.log('FAIL  ' + n + '  --  ' + (note || 'assertion failed')); }
};
const ROUTE = /\/api\/agent\/[^/]+\/avatar(\?|$)/;

(async () => {
  const roots = {};
  for (const k of ['DATA', 'WORKERS', 'LAUNCH', 'PROJECTS']) roots[k] = fs.mkdtempSync(path.join(os.tmpdir(), 'av9672-' + k.toLowerCase() + '-'));
  const fleet = require(path.join(REPO, 'test-support', 'fleet'));
  const panes = roots.DATA + '/fake-panes';
  const sessions = roots.DATA + '/fake-sessions';
  fs.writeFileSync(panes, ['alpha', 'beta'].map((n) => fleet.line({ session: n + '-discord', claim: n, title: '✳ idle' })).join('\n'));
  fs.writeFileSync(sessions, ['alpha', 'beta'].map((n) => n + '-discord\n').join(''));
  process.env.AGENT_WORKFORCE_DATA = roots.DATA;
  const store = require(path.join(REPO, 'engine', 'store'));
  /* A whole-second picture time is left out of the bundle (the single route's rule), so each fixture picture is saved
     until its time has milliseconds. */
  const save = (n, png) => {
    for (let i = 0; i < 50; i++) {
      store.saveAvatar(n, 'image/png', png);
      if (store.avatarVersion(n) % 1000 !== 0) return;
      const until = Date.now() + 2; while (Date.now() < until) { /* another millisecond */ }
    }
    throw new Error('this disk records only whole seconds, so no picture can go in the bundle');
  };
  save('alpha', solidPng(220, 20, 20));
  save('beta', solidPng(20, 20, 220));
  const srv = spawn(process.execPath, ['server.js'], { cwd: REPO, stdio: 'ignore', env: { ...process.env, PORT: String(PORT),
    AGENT_WORKFORCE_RELEASE_BASE: 'http://127.0.0.1:9/dist',
    AGENT_WORKFORCE_DATA: roots.DATA, AGENT_WORKFORCE_WORKERS: roots.WORKERS, AGENT_WORKFORCE_LAUNCH: roots.LAUNCH,
    AGENT_WORKFORCE_PROJECTS: roots.PROJECTS, AGENT_WORKFORCE_TMUX_BIN: path.join(REPO, 'test-support', 'fake-tmux.sh'),
    AGENT_WORKFORCE_FAKE_PANES: panes, AGENT_WORKFORCE_FAKE_SESSIONS: sessions } });
  const BASE = 'http://127.0.0.1:' + PORT;
  for (let i = 0; i < 50; i++) { try { if ((await fetch(BASE + '/api/status')).ok) break; } catch { /* not up yet */ } await new Promise((r) => setTimeout(r, 200)); }

  const b = await chromium.launch();
  /* serviceWorkers: 'block', as sibling checks do: web/sw.js answers /api/ pictures itself, out of page.route()'s sight. */
  const fresh = async () => {
    const ctx = await b.newContext({ viewport: { width: 1400, height: 900 }, serviceWorkers: 'block' });
    const p = await ctx.newPage();
    /* The tunnel's round trip (300 ms, as measured 12-01). The claim is about Kosmos+, where the first status poll
       queues behind about forty start-up reads and the bundle is one round trip. On a bare local board status answers
       in milliseconds and can overtake the bundle (1 of 3 runs red without this), which is not the case this
       slice is for. */
    const cdp = await ctx.newCDPSession(p);
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 300, downloadThroughput: -1, uploadThroughput: -1 });
    p.on('pageerror', (e) => say('no page error', false, e.message));
    const log = { route: [], bundle: [], order: [], t0: Date.now() };
    p.on('request', (r) => {
      if (r.method() !== 'GET') return;
      const u = r.url().replace(BASE, '');
      if (/^\/api\/(status|roles)(\?|$)/.test(u)) log.order.push([u.split('?')[0], Date.now() - log.t0]);   // kosmos#9672 slice 3
      if (ROUTE.test(r.url())) log.route.push(r.url().replace(BASE, ''));
      /* allHeaders(), not headers(): the If-None-Match a cache revalidation adds is set below the page, and only the raw
         headers carry it. A revalidated answer reaches the page as 200 from cache, so the body bytes that crossed the
         wire (sizes()) are what says whether the pictures were sent again. */
      if (/\/api\/avatars$/.test(r.url())) {
        const e = { inm: null, status: null, wire: null, req: r }; log.bundle.push(e);
        r.allHeaders().then((h) => { e.inm = h['if-none-match'] || null; }).catch(() => {});
      }
    });
    p.on('response', (res) => { if (/\/api\/status(\?|$)/.test(res.url()) && log.firstStatusAnswered == null) log.firstStatusAnswered = Date.now() - log.t0; });
    p.on('requestfinished', (r) => {
      const e = log.bundle.find((x) => x.req === r); if (!e) return;
      r.response().then((res) => { e.status = res && res.status(); return r.sizes(); }).then((z) => { e.wire = z.responseBodySize; }).catch(() => {});
    });
    return { ctx, p, log };
  };
  const rail = (p) => p.evaluate(() => [...document.querySelectorAll('#alist .lrow[data-agent]')].map((row) => {
    const i = row.querySelector('img');
    return { agent: row.getAttribute('data-agent'), src: i ? i.getAttribute('src') : null, ok: !!(i && i.complete && i.naturalWidth > 0) };
  }).filter((x) => x.agent === 'alpha' || x.agent === 'beta'));
  const until = async (p, test, ms = 40000) => { const t0 = Date.now(); let r = null; while (Date.now() - t0 < ms) { r = await rail(p); if (test(r)) return r; await p.waitForTimeout(250); } return r; };

  try {
    /* Setup, not measured: past the first run, in a throwaway context. */
    { const s = await fresh(); await s.p.goto(BASE + '/', { waitUntil: 'networkidle' }); await pastFirstRun(s.p); await s.ctx.close(); }

    // 1. COLD
    const a = await fresh();
    await a.p.goto(BASE + '/', { waitUntil: 'commit' });
    const cold = await until(a.p, (r) => r.length === 2 && r.every((x) => x.ok));
    say('cold: both rail pictures are drawn and decode', cold.length === 2 && cold.every((x) => x.ok), JSON.stringify(cold));
    say('cold: both are drawn from the bundle (blob: addresses)', cold.length === 2 && cold.every((x) => /^blob:/.test(x.src || '')), JSON.stringify(cold.map((x) => (x.src || '').slice(0, 40))));
    await a.p.waitForTimeout(2000);   // late requests land in the log
    say('cold: one request brought them', a.log.bundle.length === 1 && a.log.bundle[0].status === 200, JSON.stringify(a.log.bundle.map((x) => [x.inm, x.status, x.wire])));
    a.log.cold = a.log.bundle.length ? a.log.bundle[0].wire : null;   // the control for the reload arm: the bytes CAN cross
    say('cold: no per-agent picture was asked for', a.log.route.length === 0, JSON.stringify(a.log.route));
    /* kosmos#9672 slice 3: the first status poll goes out before the start-up reads, and the first tick takes it rather
       than asking again (the next poll is 5 s after the first tick). */
    const st = a.log.order.filter((x) => x[0] === '/api/status'); const ro = a.log.order.find((x) => x[0] === '/api/roles');
    say('cold: status is asked for before the start-up reads (roles)', st.length > 0 && !!ro && a.log.order.indexOf(st[0]) < a.log.order.indexOf(ro), JSON.stringify(a.log.order.slice(0, 6)));
    /* SCOPE: this sees a second status request sent BEFORE the first answer (the first tick asking beside the early one).
       A tick that read the early answer and then asked again sends after it, and this arm does not see that (measured:
       that mutant passed here); web.statusfirst-9672.test.js does, on the page's own tick() (the first tick makes no
       request). Later requests are other start-up code: main has one at the end of the start-up reads too. */
    const fa = a.log.firstStatusAnswered;
    say('cold: the first tick does not ask again before that answer', fa != null && st.filter((x) => x[1] < fa).length === 1, JSON.stringify({ st: st.slice(0, 3), firstAnswered: fa }));

    // 2. RELOAD
    a.log.bundle.length = 0; a.log.route.length = 0;
    await a.p.reload({ waitUntil: 'commit' });
    const warm = await until(a.p, (r) => r.length === 2 && r.every((x) => x.ok && /^blob:/.test(x.src || '')));
    await a.p.waitForTimeout(1500);
    say('reload: drawn from the bundle again', warm.length === 2 && warm.every((x) => x.ok && /^blob:/.test(x.src || '')), JSON.stringify(warm.map((x) => (x.src || '').slice(0, 30))));
    const coldWire = a.log.cold;
    say('reload: the bundle is revalidated (If-None-Match) and no picture bytes come again',
      a.log.bundle.length === 1 && !!a.log.bundle[0].inm && a.log.bundle[0].wire === 0 && coldWire > 0,
      JSON.stringify({ reload: a.log.bundle.map((x) => [x.inm, x.status, x.wire]), coldWire }));

    // 3. A NEW PICTURE
    const put = await a.p.evaluate(async (bytes) => (await fetch('/api/agent/alpha/avatar', { method: 'PUT', headers: { 'content-type': 'image/png' }, body: new Uint8Array(bytes) })).status,
      [...solidPng(20, 200, 20)]);
    const after = await until(a.p, (r) => r.some((x) => x.agent === 'alpha' && ROUTE.test(x.src || '') && x.ok));
    const al = after.find((x) => x.agent === 'alpha') || {}; const be = after.find((x) => x.agent === 'beta') || {};
    say('a new picture: alpha is drawn from the route at its new version, and decodes', put === 200 && ROUTE.test(al.src || '') && al.ok, JSON.stringify({ put, al }));
    say('a new picture: beta stays on the bundle', /^blob:/.test(be.src || ''), JSON.stringify(be));
    await a.ctx.close();

    // 4. CONTROL
    const c = await fresh();
    await c.p.route('**/api/avatars', (r) => r.fulfill({ status: 404, contentType: 'application/json', body: '{"error":"off"}' }));
    await c.p.goto(BASE + '/', { waitUntil: 'commit' });
    const off = await until(c.p, (r) => r.length === 2 && r.every((x) => x.ok));
    await c.p.waitForTimeout(1500);
    say('control: with no bundle the rail draws from the route', off.length === 2 && off.every((x) => x.ok && ROUTE.test(x.src || '')), JSON.stringify(off));
    say('control: and asks for each picture, so arm 1 can fail', c.log.route.length >= 2, JSON.stringify(c.log.route));
    await c.ctx.close();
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
