'use strict';
/**
 * kosmos#10049, the plain-browser half: the board page opened on this computer cannot make the browser load anything
 * from ANOTHER port on this computer over plain http (such a load carries the board's cookie, which is per host, not
 * per port). On a REAL sandboxed board, with a second listener on another port that records every request it gets:
 *   P1  the page's own first load (one idle agent: the shell, its icons and inline script and style) breaks no part of
 *       the policy;
 *   P2  an image, a stylesheet, a script, a frame, an audio element, an object and a form post, each aimed at the other
 *       port, never reach it, and the browser reports a violation for each; a prefetch (governed by default-src) never
 *       reaches it either (Chromium; WebKit makes no prefetch here);
 *   P3  control: the board's own icon, loaded the same way, still loads;
 *   P4  control on the instrument: the same loads on a copy of the page served WITHOUT the policy DO reach the other
 *       port, so P2's silence is the policy and not a listener that hears nothing;
 *   and no page errors. Chromium and WebKit.
 * It measures the policy the SERVER sends: both contexts block the service worker, so the worker's own copy of the
 * policy (put back on a page served from its cache) is covered by web.sw-connect-8909.test.js and the string-equality
 * test in server.board-page-connect-8909.test.js, not here.
 *
 *   HEADED=0 NODE_PATH="$HOME/work/pw-runtime/node_modules" node docs/browser-checks/render-pageports-10049.js
 */
require('./lib-sandbox-home.js'); // #3675: never read the host computer's real accounts
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-pageports-bc-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
process.env.AGENT_WORKFORCE_WORKERS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-pageports-bc-workers-'));
process.env.AGENT_WORKFORCE_PROJECTS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-pageports-bc-projects-'));
process.env.AGENT_WORKFORCE_LAUNCH = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-pageports-bc-launch-'));
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_CONFIG_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-pageports-bc-config-'));
process.env.AGENT_WORKFORCE_TMUX_BIN = '/bin/echo';
const SANDBOXES = [SANDBOX, process.env.AGENT_WORKFORCE_WORKERS, process.env.AGENT_WORKFORCE_PROJECTS,
  process.env.AGENT_WORKFORCE_LAUNCH, process.env.AGENT_WORKFORCE_CONFIG_ROOT];

const playwright = require('playwright');
const fleet = require('../../test-support/fleet');
const srv = require('../../server.js');

const fail = [];
function chk(ok, label, extra) {
  console.log((ok ? 'PASS  ' : 'FAIL  ') + label + (extra ? '  ' + extra : ''));
  if (!ok) fail.push(label);
}

/* The loads a page could aim at another port, each tagged with a path so the listener can say which arrived. */
function aim({ other, tag }) {
  const at = (kind) => other + '/' + tag + '-' + kind;
  const add = (el) => { document.body.append(el); return el; };
  const img = add(document.createElement('img')); img.src = at('img');
  const css = add(document.createElement('link')); css.rel = 'stylesheet'; css.href = at('style');
  const js = add(document.createElement('script')); js.src = at('script');
  const fr = add(document.createElement('iframe')); fr.src = at('frame');
  const au = add(document.createElement('audio')); au.src = at('audio'); au.preload = 'auto';
  const ob = add(document.createElement('object')); ob.data = at('object');
  const sink = add(document.createElement('iframe')); sink.name = tag + '-sink';
  const f = add(document.createElement('form')); f.method = 'post'; f.action = at('form'); f.target = sink.name;
  try { f.submit(); } catch { /* a refused post may throw in some engines */ }
  const pf = add(document.createElement('link')); pf.rel = 'prefetch'; pf.href = at('prefetch');
}
const KINDS = ['img', 'style', 'script', 'frame', 'audio', 'object', 'form'];
/* A refused frame or object is reported by its origin only (no path), so each load is named by its directive. */
const DIRECTIVE = { img: 'img-src', style: 'style-src', script: 'script-src', frame: 'frame-src', audio: 'media-src', object: 'object-src', form: 'form-action' };
/* Waits until every kind in `want` has reached the listener under `tag`, or `ms` has passed. */
async function heardAll(heard, tag, want, ms) {
  const t = Date.now();
  while (Date.now() - t < ms && !want.every((k) => heard.includes(tag + '-' + k))) await new Promise((r) => setTimeout(r, 100));
}
/* A load only default-src governs. WebKit makes no prefetch here, so P4 asks for it in Chromium only. */
const FALLBACK_KINDS = ['prefetch'];

(async () => {
  fleet.install([fleet.agent('ava', { state: 'idle', displayName: 'Ava', role: 'a writer' })]);
  const server = await srv.start(0);
  const URL = 'http://127.0.0.1:' + server.address().port;
  const heard = [];
  const other = http.createServer((req, res) => { heard.push(req.url.slice(1)); res.writeHead(200, { 'content-type': 'text/plain' }); res.end(''); });
  await new Promise((r) => other.listen(0, '127.0.0.1', r));
  const OTHER = 'http://127.0.0.1:' + other.address().port;
  try {
    for (const engineName of ['chromium', 'webkit']) {
      const E = `[${engineName}]`;
      /* Measured (this check, 12-06): without these, headless Chromium refused six of the seven control loads in P4
         itself, policy off (ERR_BLOCKED_BY_LOCAL_NETWORK_ACCESS_CHECKS), so P4 could not show the listener hearing. They
         are off in both P2 and P4, so P2 measures the board's policy alone. */
      const args = engineName === 'chromium' ? ['--disable-features=LocalNetworkAccessChecks,PrivateNetworkAccessChecks,BlockInsecurePrivateNetworkRequests'] : [];
      const browser = await playwright[engineName].launch({ headless: process.env.HEADED === '0', args });
      try {
        const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' });
        const page = await ctx.newPage();
        const errs = [];
        page.on('pageerror', (e) => errs.push(e.message));
        await page.addInitScript(() => {
          window.__violations = [];
          document.addEventListener('securitypolicyviolation', (e) => window.__violations.push(e.effectiveDirective + ' ' + e.blockedURI));
        });
        await page.goto(URL + '/', { waitUntil: 'load' });
        await page.waitForFunction(() => typeof avatarSrc === 'function');
        await page.waitForTimeout(1500);
        const own = await page.evaluate(() => window.__violations.slice());
        chk(own.length === 0, `${E} P1 the page's own load breaks no part of the policy`, JSON.stringify(own));

        heard.length = 0;
        await page.evaluate(aim, { other: OTHER, tag: 'p2' });
        /* Until the browser has reported a refusal for every kind (or 8 s, as long as P4 allows to hear), then a moment
           more for any load that went out anyway. */
        await page.waitForFunction(({ kinds, dir, other }) => kinds.every((k) => window.__violations.some((v) => v.startsWith(dir[k]) && v.includes(other))),
          { kinds: KINDS, dir: DIRECTIVE, other: OTHER }, { timeout: 8000 }).catch(() => {});
        /* Chromium makes the prefetch (P4 shows it), so its refusal is waited for, with the same 8 s, and asserted below. */
        const pfRefused = () => page.evaluate((other) => window.__violations.some((v) => v.startsWith('default-src') && v.includes(other + '/p2-prefetch')), OTHER);
        if (engineName === 'chromium') await page.waitForFunction((other) => window.__violations.some((v) => v.startsWith('default-src') && v.includes(other + '/p2-prefetch')), OTHER, { timeout: 8000 }).catch(() => {});
        await page.waitForTimeout(1000);
        const got = heard.filter((u) => u.startsWith('p2-'));
        chk(got.length === 0, `${E} P2 nothing the page loads reaches another port on this computer`, JSON.stringify(got));
        const seen = await page.evaluate(() => window.__violations.slice());
        const named = KINDS.filter((k) => seen.some((v) => v.startsWith(DIRECTIVE[k]) && v.includes(OTHER)));
        chk(named.length === KINDS.length, `${E} P2 the browser reports the refused loads (${named.length} of ${KINDS.length})`, JSON.stringify(seen));
        if (engineName === 'chromium') chk(await pfRefused(), `${E} P2 the prefetch is refused by default-src`, JSON.stringify(seen.filter((v) => v.startsWith('default-src'))));

        const ownIcon = await page.evaluate(() => new Promise((res) => {
          const i = new Image(); i.onload = () => res(i.naturalWidth > 0); i.onerror = () => res(false); i.src = '/icons/kosmos-16.png?bc=' + Date.now();
        }));
        chk(ownIcon, `${E} P3 control: the board's own icon still loads`);
        await ctx.close();

        /* P4: the same page with the policy taken off its reply, so the listener's silence in P2 means something. */
        const ctx2 = await browser.newContext({ serviceWorkers: 'block' });
        const page2 = await ctx2.newPage();
        page2.on('pageerror', (e) => errs.push(e.message));
        const out2 = [];
        page2.on('console', (m) => out2.push(m.type() + ': ' + m.text()));
        page2.on('requestfailed', (r) => out2.push('failed ' + r.url() + ' ' + (r.failure() || {}).errorText));
        await page2.route(URL + '/', async (route) => {
          /* #6022: inside a try, so a route still pending when the context closes cannot crash the check. */
          try {
            const r = await route.fetch();
            const headers = { ...r.headers() }; delete headers['content-security-policy'];
            await route.fulfill({ response: r, headers });
          } catch { /* the page went away */ }
        });
        await page2.goto(URL + '/', { waitUntil: 'load' });
        heard.length = 0;
        await page2.evaluate(aim, { other: OTHER, tag: 'p4' });
        await heardAll(heard, 'p4', KINDS, 8000);
        await page2.waitForTimeout(500);   // the fallback kinds, which not every engine makes
        const ctl = KINDS.filter((k) => heard.includes('p4-' + k));
        const ctlExtra = FALLBACK_KINDS.filter((k) => heard.includes('p4-' + k));
        if (engineName === 'chromium') chk(ctlExtra.length > 0, `${E} P4 control: without the policy the prefetch reaches the other port`, JSON.stringify(ctlExtra));
        chk(ctl.length === KINDS.length, `${E} P4 control: without the policy the same loads DO reach the other port`, JSON.stringify(ctl) + ' ' + JSON.stringify(out2.filter((l) => /p4-|127\.0\.0\.1:/.test(l)).slice(0, 12)));
        await ctx2.close();
        chk(errs.length === 0, `${E} no page errors`, errs.join(' | '));
      } finally { await browser.close(); }
    }
  } finally {
    try { server.closeAllConnections(); server.close(); } catch { /* going away */ }
    try { other.closeAllConnections(); other.close(); } catch { /* going away */ }
    for (const d of SANDBOXES) { try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* best effort */ } }
  }
  console.log('\n' + (fail.length ? fail.length + ' FAILED' : 'ALL PASSED'));
  process.exit(fail.length ? 1 : 0);
})().catch((e) => { console.error('FAIL  render-pageports-10049 crashed: ' + ((e && e.stack) || e)); process.exit(1); });
