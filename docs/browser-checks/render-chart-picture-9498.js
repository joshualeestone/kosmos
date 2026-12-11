/* kosmos#9498: a picture that fails while the board is starting comes right by itself, wherever it is drawn.
 *
 * The report: after a restart, the org chart showed broken-image marks for the person at its centre and for two agents,
 * and they stayed. The #8990 retry covered only agents' pictures in the grid, the list and My Agents.
 *
 * In chromium and webkit, on a board with two agents (beta drawn as a swarm mark, a cluster of SVG <image>s) and the
 * person's own picture: the page opens on the org chart while every picture request answers 500; after the failures the
 * route answers again. Every picture in the chart, and the person's in the header menu and the rail, must load within
 * RECOVER_MS, on the SAME elements (nothing rebuilt), the <img>s at the address their painter wrote.
 *
 * Control, in this file, in both browsers: the same page with the retry's scope as it was before #9498 (agents only,
 * three containers). Every picture in the chart must still be broken after RECOVER_MS, and the grid's and list's must
 * have come right, so the control page did retry.
 *
 * Run: NODE_PATH=$HOME/work/pw-runtime/node_modules node docs/browser-checks/render-chart-picture-9498.js
 * Self-contained: a throwaway board (sandboxed data, fake tmux) on a free port, killed at the end.
 */
// Browser-check-surface: AVATAR_RETRY_ROUTE AVATAR_RETRY_FIRST_MS avatarRetrySoon avatarAskAgain youPicUrl youFaceHtml paintOrg swarmCircles
require('./lib-sandbox-home.js'); // #3675: never read the host Mac's real accounts
const { spawn, execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const { chromium, webkit, firefox } = require('playwright');
const { pastFirstRun } = require('./lib-past-firstrun.js'); // kosmos#9519

/* A 16x16 PNG of one colour, as render-avatar-steady-8990.js builds it. */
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
const RECOVER_MS = 25000;   // the tries are at about 5 and 15 s after the first failure
const PIC = /\/api\/(?:agent\/[^/]+|you)\/avatar(\?|$)/;
/* The retry's scope as it was before #9498. Both spellings must be found, or the control would test nothing. */
const NARROW = [
  ['const AVATAR_RETRY_ROUTE = /^\\/api\\/(?:agent\\/[^/]+|you)\\/avatar(\\?|$)/;', 'const AVATAR_RETRY_ROUTE = /^\\/api\\/agent\\/[^/]+\\/avatar(\\?|$)/;'],
  ['  const base = avatarRetryBase(e.target);\n  if (!base) return;', "  const base = avatarRetryBase(e.target);\n  if (!base || !e.target.closest('#grid, #alist, #my-agents-list')) return;"],
];

let failures = 0, ran = 0;
const say = (n, cond, note) => {
  ran++;
  if (cond) console.log('PASS  ' + n + (note ? '  ' + note : ''));
  else { failures++; console.log('FAIL  ' + n + '  --  ' + (note || 'assertion failed')); }
};

/* In the page, before anything runs: each picture element's last outcome, read from its own load and error events. An SVG
   <image> has no .complete and Chromium fires no load event for one, so `shown` for it is read in the runner: the answer
   its present address got. */
function watch() {
  window.__pic = new WeakMap();
  const note = (what) => (e) => { const t = e.target; if (t && t.tagName && /^(img|image)$/i.test(t.tagName)) window.__pic.set(t, what); };
  document.addEventListener('load', note('loaded'), true);
  document.addEventListener('error', note('failed'), true);
  window.__pics = () => {
    const out = {};
    const at = (where, sel) => { const els = [...document.querySelectorAll(sel)].filter((n) => /\/avatar(\?|$)/.test(n.getAttribute('src') || n.getAttribute('href') || ''));
      out[where] = els.map((n) => ({ was: window.__pic.get(n) || 'none', url: n.getAttribute('src') || n.getAttribute('href'),
        img: n.tagName === 'IMG', shown: n.tagName === 'IMG' ? n.naturalWidth > 0 : null })); return els; };
    const els = [...at('person', '#orgmap .hub img'), ...at('agent', '#orgmap .onode[data-agent="alpha"] .face img'),
      ...at('swarm', '#orgmap .onode[data-agent="beta"] .face image'), ...at('headerMenu', '#userpop-face img'), ...at('rail', '#rail-me-face img')];
    at('grid', '#grid image'); at('list', '#alist img, #alist image');
    return { out, els };
  };
}

async function run(engine, name, control, BASE) {
  const label = name + (control ? ' (control, the old scope): ' : ': ');
  const b = await engine.launch();
  /* serviceWorkers: 'block': page.route() does not see a request a service worker answers (as render-avatar-steady-8990). */
  const ctx = await b.newContext({ viewport: { width: 1400, height: 900 }, serviceWorkers: 'block' });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => say(label + 'no page error', false, e.message));
  try {
    let down = true; let refused = 0; let missing = 0; let served = 0; const answered = new Map();
    await p.addInitScript(watch);
    p.on('response', (r) => { const u = new URL(r.url()); if (PIC.test(u.pathname)) answered.set(u.pathname + u.search, r.status()); });
    const pics = async () => {
      const { out } = await p.evaluate(() => ({ out: window.__pics().out }));
      for (const v of Object.values(out)) for (const x of v) if (!x.img) x.shown = /[?&]retry=/.test(x.url || '') && answered.get(x.url) === 200;   // at a new address: an <img> gets a 200 at the old one
      return out;
    };
    /* kosmos#9672 slice 2: the page draws every agent picture it can from ONE /api/avatars answer (blob: addresses), and
       this check is about pictures that FAIL on the per-agent route, so the bundle is answered 404 here: the page's own
       fallback, where every picture takes the route. The bundle path is render-avatar-bundle-9672.js. */
    await p.route('**/api/avatars', (r) => r.fulfill({ status: 404, contentType: 'application/json', body: '{"error":"off in this check"}' }));
    await p.route((u) => PIC.test(u.pathname), (r) => {
      if (down && r.request().method() === 'GET') { refused++; return r.fulfill({ status: 500, body: '' }); }
      return r.continue();
    });
    await p.route('**/api/status*', async (r) => {   // beta is drawn as a swarm
      try {
        const res = await r.fetch(); const j = await res.json();
        j.swarms = true;
        for (const a of j.agents || []) if (a.sessionName === 'beta') a.swarm = { maxHelpers: 3, activeHelpers: 0, active: true, metered: true };
        await r.fulfill({ response: res, json: j });
      } catch { await r.abort().catch(() => {}); }
    });
    if (control) await p.route(BASE + '/', async (r) => {
      try {
        const res = await r.fetch(); let html = await res.text(); served++;
        for (const [from, to] of NARROW) { if (html.split(from).length !== 2) missing++; html = html.replace(from, () => to); }
        await r.fulfill({ response: res, body: html });
      } catch { await r.abort().catch(() => {}); }
    });
    await p.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
    await p.waitForTimeout(1500);
    await pastFirstRun(p);   // kosmos#9519: not one look, which a late first-run answer beats
    await p.click('[data-scope="agents"] .vt[data-layout="org"]');
    if (control) say(label + 'the retry was narrowed in the served page', served > 0 && missing === 0, served + ' pages served, ' + missing + ' spellings not found');
    let broken = null;
    for (let i = 0; i < 40; i++) {
      await p.waitForTimeout(250);
      broken = await pics();
      if (['person', 'agent', 'swarm', 'headerMenu', 'rail', 'grid', 'list'].every((k) => broken[k].length && broken[k].every((x) => x.was === 'failed'))) break;
    }
    const counts = Object.fromEntries(Object.entries(broken).map(([k, v]) => [k, v.length]));
    say(label + 'fixture: every picture is drawn and failed (person, agent, swarm mark, header menu, rail, grid, list)',
      ['person', 'agent', 'swarm', 'headerMenu', 'rail', 'grid', 'list'].every((k) => broken[k].length && broken[k].every((x) => x.was === 'failed')), JSON.stringify(broken));
    await p.evaluate(() => { window.__before = window.__pics().els; window.__urls = window.__before.map((n) => n.getAttribute('src')); });
    down = false;
    let now = null;
    const t0 = Date.now();
    while (Date.now() - t0 < RECOVER_MS) {
      await p.waitForTimeout(500);
      now = await pics();
      if (!control && Object.values(now).every((v) => v.every((x) => x.shown))) break;
    }
    if (control) {
      say(label + 'the chart\'s pictures and the person\'s are still broken', ['person', 'agent', 'swarm', 'headerMenu', 'rail'].every((k) => now[k].length && now[k].every((x) => !x.shown)), JSON.stringify(now));
      say(label + 'the grid\'s and the list\'s came right, so that page did retry', ['grid', 'list'].every((k) => now[k].length > 0 && now[k].every((x) => x.shown)), JSON.stringify([now.grid, now.list]));
    } else {
      for (const k of ['person', 'agent', 'swarm', 'headerMenu', 'rail', 'grid', 'list']) {
        say(label + k + ': the picture came right by itself', now[k].length === counts[k] && now[k].every((x) => x.shown), JSON.stringify(now[k]));
      }
      const kept = await p.evaluate(() => {
        const after = window.__pics().els;
        return { same: after.length === window.__before.length && after.every((n, i) => n === window.__before[i]),
          imgUrls: after.every((n, i) => n.tagName !== 'IMG' || n.getAttribute('src') === window.__urls[i]) };
      });
      const svg = [...new Set(now.swarm.map((x) => x.url))];
      say(label + 'the swarm mark\'s pictures share one address', svg.length === 1, JSON.stringify(svg));
      say(label + 'on the same elements: nothing was rebuilt', kept.same, JSON.stringify(kept));
      say(label + 'every <img> keeps the address its painter wrote', kept.imgUrls, JSON.stringify(kept));
      const calm = refused; let asked = 0;
      p.on('request', (r) => { if (PIC.test(new URL(r.url()).pathname) && r.method() === 'GET') asked++; });
      await p.waitForTimeout(12000);
      say(label + 'once they have loaded, no picture is asked for again', asked === 0 && refused === calm, asked + ' requests in 12 s');
    }
  } catch (e) {
    say(label + 'the check ran to the end', false, String(e && e.stack || e));
  } finally { await b.close(); }
}

(async () => {
  const roots = {};
  for (const k of ['DATA', 'WORKERS', 'LAUNCH', 'PROJECTS']) roots[k] = fs.mkdtempSync(path.join(os.tmpdir(), 'cp9498-' + k.toLowerCase() + '-'));
  const fleet = require(path.join(REPO, 'test-support', 'fleet'));
  const panes = roots.DATA + '/fake-panes';
  const sessions = roots.DATA + '/fake-sessions';
  fs.writeFileSync(panes, ['alpha', 'beta'].map((n) => fleet.line({ session: n + '-discord', claim: n, title: '✳ idle' })).join('\n'));
  fs.writeFileSync(sessions, 'alpha-discord\nbeta-discord\n');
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
  try {
    for (let i = 0; i < 50; i++) { try { if ((await fetch(BASE + '/api/status')).ok) break; } catch { /* not up yet */ } await new Promise((r) => setTimeout(r, 200)); }
    const put = await fetch(BASE + '/api/you/avatar', { method: 'PUT', headers: { 'content-type': 'image/png' }, body: solidPng(20, 180, 20) });
    say('fixture: the person\'s picture was saved', put.ok, String(put.status));
    await run(chromium, 'chromium', false, BASE);
    await run(webkit, 'webkit', false, BASE);
    // Firefox too, where Playwright's is installed (CI installs chromium and webkit): how an <img> given its own address
    // again loads is where browsers differ (WebKit, measured 2026-11-30).
    if (fs.existsSync(firefox.executablePath())) await run(firefox, 'firefox', false, BASE);
    else console.log('NOTE  Firefox is not installed here, so it was not run');
    await run(chromium, 'chromium', true, BASE);
    await run(webkit, 'webkit', true, BASE);
  } finally {
    srv.kill();
    for (const k of Object.keys(roots)) { try { fs.rmSync(roots[k], { recursive: true, force: true }); } catch { /* left for the OS */ } }
  }
  console.log(failures ? 'FAILED: ' + failures + ' of ' + ran : 'all good: ' + ran + ' passed');
  process.exit(failures ? 1 : 0);
})();
