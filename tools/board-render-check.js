#!/usr/bin/env node
'use strict';
/**
 * kosmos#9929: open a board in a REAL (headless) browser and say whether its page ran, then write the board-renders
 * record (tools/lib/board-render-record.js) for the pointer's sha. tools/board-render-auto.sh runs this on a throwaway
 * board booted from the pointer's own tarball; promote-channel.sh reads the record through board-render-verified.sh.
 *
 *   node tools/board-render-check.js --url http://127.0.0.1:<port>/ --pointer <latest-staging.json> --board <x-kosmos-board>
 *
 * The four steps (STEPS in the record spec):
 *   fresh     a new browser context, no cookie, opens --url and gets a 2xx page;
 *   rendered  the page's own script hides #boot-cover (#1553: in the HTML from the first frame, hidden only by
 *             revealBoot()), and no uncaught page error, console error or failed same-origin request fired;
 *   action    one click on the first-run's Next (#fr-next) makes the page's own script call GET /api/accounts, which
 *             answers 2xx, and the first-run leaves its first pane;
 *   control   the same address with JavaScript OFF leaves #boot-cover showing. Without it a pass above could mean the
 *             check looked at the wrong thing; with it, a pass means the page ran.
 *
 * Playwright is borrowed, never a dependency, found the way tools/browser-checks.sh finds it: $KOSMOS_PW_NODE_PATH,
 * else ${KOSMOS_PW_RUNTIME_DIR:-~/work/pw-runtime}/node_modules. Only its own launch defaults are used (they include
 * --use-mock-keychain and --password-store=basic, so no keychain dialog can reach a person, kosmos#9254); the browser
 * binary is never started directly.
 *
 * Exit: 0 the record says pass; 1 it says fail; 2 nothing was recorded (no Playwright, bad arguments, no browser, or
 * the build was not MEASURED: the page never answered, the JS-off control never loaded, or a page that ran showed no
 * first-run Next for this checker to click; see unmeasured()).
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createRequire } = require('node:module');
const record = require('./lib/board-render-record');

const COVER = '#boot-cover';
const NEXT = '#fr-next';
const FIRST_PANE = '#fr-pane-1';
const ACTION_ROUTE = '/api/accounts';

/* A request the page itself abandoned (a superseded HEAD, a navigation away) is not a failure: Chromium reports it as
   net::ERR_ABORTED, which a real person never sees. Measured on 0.8.46: HEAD /api/you/avatar is aborted on every load. */
const IGNORED_FAILURES = /net::ERR_ABORTED|NS_BINDING_ABORTED|cancelled/i;

/**
 * The judgement, apart from the browser, so it is tested without one. `obs` is what the driver saw:
 *   { pageStatus, coverHidden, errors: [string], badRequests: [string], action: { clicked, routeStatus, movedOn,
 *     why? }, control: { coverShown, why? } }
 * Returns the record's steps.
 */
function judge(obs) {
  const o = obs || {};
  const steps = [];
  const ok = Number.isInteger(o.pageStatus) && o.pageStatus >= 200 && o.pageStatus < 300;
  steps.push({ id: 'fresh', result: ok ? 'pass' : 'fail', ...(ok ? {} : { detail: 'the page answered ' + (o.pageStatus == null ? 'nothing' : 'HTTP ' + o.pageStatus) }) });
  const errs = (o.errors || []).slice(0, 3);
  const bad = (o.badRequests || []).slice(0, 3);
  const why = [];
  if (!ok) why.push('the page did not load');
  else if (o.coverHidden !== true) why.push('the page script never hid ' + COVER + ' (it did not run, or died before revealBoot)');
  if (errs.length) why.push('page errors: ' + errs.join(' | '));
  if (bad.length) why.push('failed same-origin requests: ' + bad.join(' | '));
  steps.push({ id: 'rendered', result: why.length ? 'fail' : 'pass', ...(why.length ? { detail: why.join('; ') } : {}) });
  const a = o.action || {};
  const aWhy = [];
  if (!a.clicked) aWhy.push(a.why || 'could not click ' + NEXT);
  else {
    if (!(Number.isInteger(a.routeStatus) && a.routeStatus >= 200 && a.routeStatus < 300)) aWhy.push('the page asked ' + ACTION_ROUTE + (a.routeStatus == null ? ' nothing (no request after the click)' : ' and got HTTP ' + a.routeStatus));
    if (!a.movedOn) aWhy.push('the first-run stayed on its first pane');
    const ae = (a.errors || []).slice(0, 3); const ab = (a.badRequests || []).slice(0, 3);
    if (ae.length) aWhy.push('page errors after the click: ' + ae.join(' | '));
    if (ab.length) aWhy.push('failed same-origin requests after the click: ' + ab.join(' | '));
  }
  steps.push({ id: 'action', result: aWhy.length ? 'fail' : 'pass', ...(aWhy.length ? { detail: aWhy.join('; ') } : {}) });
  const c = o.control || {};
  const cPass = c.coverShown === true;
  steps.push({ id: 'control', result: cPass ? 'pass' : 'fail', ...(cPass ? {} : { detail: c.why || 'with JavaScript off ' + COVER + ' was not showing, so the check cannot tell a running page from a static one' }) });
  return steps;
}

/**
 * Why nothing can be recorded, or null. A run that could not MEASURE the build writes no record (the gate then says
 * cannot tell, exit 2), so a slow machine or a checker older than the build's markup never leaves an unforceable FAIL
 * (review 1). What stays a measured fail: a page that loaded and did not run, or ran and then failed the action.
 */
function unmeasured(obs) {
  const o = obs || {};
  if (o.pageStatus === null || o.pageStatus === undefined) return 'the page never answered (' + ((o.errors || [])[0] || 'no response') + ')';
  const pageRan = o.coverHidden === true && !(o.errors || []).length && !(o.badRequests || []).length;
  if (pageRan && o.action && o.action.unmeasured) return o.action.unmeasured + '; this checker may not know this build\'s first-run';
  if (o.control && o.control.unmeasured) return o.control.unmeasured;
  return null;
}

function checkerSha() {
  try {
    const r = require('node:child_process').spawnSync('git', ['-C', __dirname, 'rev-parse', '--short=10', 'HEAD'], { encoding: 'utf8' });
    return r.status === 0 ? r.stdout.trim() || null : null;
  } catch { return null; }
}

function resolvePlaywright(env = process.env) {
  const cands = env.KOSMOS_PW_NODE_PATH ? [env.KOSMOS_PW_NODE_PATH]
    : [path.join(env.KOSMOS_PW_RUNTIME_DIR || path.join(env.HOME || os.homedir(), 'work', 'pw-runtime'), 'node_modules')];
  for (const c of cands) {
    if (fs.existsSync(path.join(c, 'playwright'))) return createRequire(path.join(c, 'noop.js'))('playwright');
  }
  return null;
}

async function drive(pw, url, { timeoutMs = 30000 } = {}) {
  const origin = new URL(url).origin;
  const obs = { pageStatus: null, coverHidden: false, errors: [], badRequests: [], action: {}, control: {} };
  const browser = await pw.chromium.launch({ headless: true });
  try {
    obs.browser = 'chromium ' + browser.version();
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    page.on('pageerror', (e) => obs.errors.push(String(e && e.message || e).split('\n')[0].slice(0, 200)));
    page.on('console', (m) => { if (m.type() === 'error') obs.errors.push('console: ' + m.text().split('\n')[0].slice(0, 200)); });
    page.on('requestfailed', (r) => {
      const f = (r.failure() || {}).errorText || '';
      if (r.url().startsWith(origin) && !IGNORED_FAILURES.test(f)) obs.badRequests.push(r.method() + ' ' + r.url().slice(origin.length) + ' ' + f);
    });
    page.on('response', (r) => {
      if (!r.url().startsWith(origin)) return;
      if (r.status() >= 400) obs.badRequests.push(r.request().method() + ' ' + r.url().slice(origin.length) + ' HTTP ' + r.status());
    });
    const res = await page.goto(url, { waitUntil: 'load', timeout: timeoutMs }).catch((e) => { obs.errors.push('navigation: ' + String(e.message || e).split('\n')[0]); return null; });
    obs.pageStatus = res ? res.status() : null;
    if (res) {
      /* A measured fail, not a slow machine (review 2): the page's own boot calls revealBoot() on a 3 s fallback timer
         whatever its fetches do, so a cover still up after timeoutMs (30 s) means the script never got that far. */
      obs.coverHidden = await page.waitForSelector(COVER, { state: 'hidden', timeout: timeoutMs }).then(() => true, () => false);
      /* The first-run's markup is this checker's, not the build's (review 1): a page that ran and shows no Next, or no
         first pane, is a checker that may not know this build, so it is NOT MEASURED (no record), never a fail. */
      const seen = await page.waitForSelector(NEXT, { state: 'visible', timeout: timeoutMs }).then(() => true, () => false);
      const pane1 = seen && await page.isVisible(FIRST_PANE).catch(() => false);
      if (!seen) obs.action.unmeasured = 'the first-run showed no ' + NEXT;
      else if (!pane1) obs.action.unmeasured = 'the first-run showed ' + NEXT + ' but not ' + FIRST_PANE;
      else {
        // What fired before the click belongs to `rendered`; what fires after it, to `action` (review 1).
        const e0 = obs.errors.length; const b0 = obs.badRequests.length;
        try {
          // The response the click itself causes: the wait is armed before the click, so a load-time answer that
          // landed earlier cannot be taken for it.
          const [resp] = await Promise.all([
            page.waitForResponse((r) => r.request().method() === 'GET' && r.url().startsWith(origin) && new URL(r.url()).pathname === ACTION_ROUTE, { timeout: timeoutMs }).catch(() => null),
            page.click(NEXT, { timeout: timeoutMs }),
          ]);
          obs.action.clicked = true;
          obs.action.routeStatus = resp ? resp.status() : null;
          obs.action.movedOn = await page.waitForSelector(FIRST_PANE, { state: 'hidden', timeout: 5000 }).then(() => true, () => false);
        } catch (e) {
          obs.action.clicked = false;
          obs.action.why = 'could not click ' + NEXT + ' on the first-run (' + String(e.message || e).split('\n')[0].slice(0, 160) + ')';
        }
        await page.waitForTimeout(500);
        obs.action.errors = obs.errors.splice(e0);
        obs.action.badRequests = obs.badRequests.splice(b0);
      }
    }
    await ctx.close();
    // The control: the same address, JavaScript off. The cover must still show.
    const off = await browser.newContext({ javaScriptEnabled: false });
    const p2 = await off.newPage();
    const r2 = await p2.goto(url, { waitUntil: 'load', timeout: timeoutMs }).catch(() => null);
    if (!r2) obs.control.unmeasured = 'the page did not load with JavaScript off';
    else obs.control.coverShown = await p2.isVisible(COVER).catch(() => false);
    await off.close();
  } finally {
    await browser.close().catch(() => {});
  }
  return obs;
}

function pointerFields(p) {
  const j = JSON.parse(fs.readFileSync(p, 'utf8'));
  return { version: String(j.version || ''), sha256: String(j.sha256 || '') };
}

async function main(argv) {
  const a = {};
  for (let i = 0; i < argv.length; i += 2) {
    if (!['--url', '--pointer', '--board'].includes(argv[i]) || argv[i + 1] === undefined) { console.log('board-render-check: usage: --url <board> --pointer <latest-staging.json> --board <x-kosmos-board>'); return 2; }
    a[argv[i].slice(2)] = argv[i + 1];
  }
  if (!a.url || !a.pointer || !a.board) { console.log('board-render-check: --url, --pointer and --board are all needed'); return 2; }
  let ptr;
  try { ptr = pointerFields(a.pointer); } catch (e) { console.log('board-render-check: cannot read the pointer ' + a.pointer + ': ' + e.message); return 2; }
  if (!ptr.version || !/^[0-9a-f]{64}$/.test(ptr.sha256)) { console.log('board-render-check: the pointer names no version or sha256'); return 2; }
  const pw = resolvePlaywright();
  if (!pw) { console.log('board-render-check: no Playwright found (KOSMOS_PW_NODE_PATH, or provision it: bash tools/provision-pw.sh): nothing recorded'); return 2; }
  let obs;
  try { obs = await drive(pw, a.url); } catch (e) { console.log('board-render-check: the browser could not run (' + String(e.message || e).split('\n')[0] + '): nothing recorded'); return 2; }
  const why = unmeasured(obs);
  if (why) { console.log('board-render-check: not measured, nothing recorded: ' + why); return 2; }
  const steps = judge(obs);
  const rec = { version: ptr.version, sha256: ptr.sha256, board: a.board, at: new Date().toISOString(), browser: obs.browser || null,
    checker: checkerSha(), steps, result: steps.every((s) => s.result === 'pass') ? 'pass' : 'fail' };
  const v = record.validate(rec, ptr);
  if (!v.ok) { console.log('board-render-check: refusing to write a record that does not describe this pointer (' + v.why + ')'); return 2; }
  let prior = null;
  try { prior = JSON.parse(fs.readFileSync(record.recordPath(ptr.sha256), 'utf8')); } catch { /* none */ }
  const f = record.write(rec);
  if (prior && prior.result === 'pass' && rec.result !== 'pass') console.log('board-render-check: NOTE this FAIL replaces a PASS recorded ' + prior.at + ' by checker ' + (prior.checker || 'unknown'));
  for (const s of steps) console.log('board-render-check: ' + s.id + ' ' + s.result + (s.detail ? ': ' + s.detail : ''));
  console.log('board-render-check: ' + rec.result.toUpperCase() + ' on ' + ptr.version + ', recorded at ' + f);
  return rec.result === 'pass' ? 0 : 1;
}

module.exports = { judge, unmeasured, IGNORED_FAILURES, COVER, NEXT, FIRST_PANE, ACTION_ROUTE };

if (require.main === module) main(process.argv.slice(2)).then((c) => process.exit(c), (e) => { console.log('board-render-check: ' + (e && e.message || e)); process.exit(2); });
