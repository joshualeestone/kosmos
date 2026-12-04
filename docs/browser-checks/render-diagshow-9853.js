// Browser-check-surface: diagshow-row diagshow-toggle diagshow-note
'use strict';
/**
 * kosmos#9853: Settings > Diagnostics > Show diagnostic messages (Josh's ruling on #9833: off by default, kept through
 * updates). HERMETIC: the real page from file://, with fetch answered in the page. What the node tests
 * (server.diagshow-9853.test.js, server.lostreports-roster-9539.test.js, web.stateread-5949.test.js) cannot see: that the
 * switch draws with a real size only once the board's setting is read, that a click flips what is drawn from the board's
 * answer, that the page's own stateReason then says #9539's line and not before, and that a failed read leaves no
 * switch, a sentence and no line.
 *
 * Run:
 *   NODE_PATH="$HOME/work/pw-runtime/node_modules" node docs/browser-checks/render-diagshow-9853.js
 *   (HEADED by default; HEADED=0 on a console-less machine. SHOT_DIR=<dir> saves the row.)
 */
const path = require('node:path');

let chromium;
try { ({ chromium } = require('playwright')); }
catch { console.log('render-diagshow-9853: playwright not on NODE_PATH - SKIPPED, not passed.'); process.exit(0); }

const PAGE = 'file://' + path.join(path.resolve(__dirname, '..', '..'), 'web', 'index.html');
const fail = [];
const chk = (ok, label, extra) => {
  console.log((ok ? 'PASS  ' : 'FAIL  ') + label + (extra ? '  ' + extra : ''));
  if (!ok) fail.push(label);
};

async function openPage(browser, readOk) {
  const page = await browser.newPage({ viewport: { width: 1100, height: 900 } });
  const errs = [];
  page.on('pageerror', (e) => errs.push('pageerror ' + e.message));
  await page.addInitScript((ok) => {
    window.__posts = [];
    window.__readOk = ok;
    window.__stored = false;
    const enc = (o, status) => new Response(JSON.stringify(o), { status: status || 200, headers: { 'content-type': 'application/json' } });
    window.setInterval = () => 0;
    window.fetch = async (url, opts) => {
      const u = String(url);
      if (/\/api\/settings(\?|$)/.test(u)) {
        if (opts && opts.method === 'POST') {
          const body = JSON.parse(opts.body);
          window.__posts.push(body);
          if ('showDiagnostics' in body) window.__stored = body.showDiagnostics;
          return enc({ ok: true, showDiagnostics: window.__stored });
        }
        return window.__readOk ? enc({ timezone: null, showDiagnostics: window.__stored }) : enc({ error: 'no' }, 500);
      }
      return enc({});
    };
  }, readOk);
  await page.goto(PAGE);
  return { page, errs, q: (fn, arg) => page.evaluate(fn, arg) };
}
const settle = () => new Promise((r) => setTimeout(r, 300));
const look = () => {
  const t = document.getElementById('diagshow-toggle');
  const b = t.getBoundingClientRect();
  const lostReports = { count: 3, last: new Date(Date.now() - 60e3).toISOString() };
  return { hidden: t.hidden, drawn: b.width > 0 && b.height > 0, aria: t.getAttribute('aria-checked'), on: t.classList.contains('on'),
    msg: document.getElementById('diagshow-note').textContent, posts: window.__posts.slice(),
    line: String(stateReason({ name: 'Ev', state: 'idle', lostReports })) };
};
const reveal = () => {
  const row = document.getElementById('diagshow-row');
  for (let n = row; n; n = n.parentElement) { if (n.hidden) n.hidden = false; if (getComputedStyle(n).display === 'none') n.style.display = 'block'; }
};

(async () => {
  let browser;
  try { browser = await chromium.launch({ headless: process.env.HEADED === '0' }); }
  catch (err) {
    console.error('FAIL  render-diagshow-9853: could not start a browser' + (process.env.HEADED === '0' ? '.' : ' (headed; try HEADED=0).'));
    process.exit(1);
  }
  const shots = process.env.SHOT_DIR;
  const L = `(${look})()`;
  const { page, errs, q } = await openPage(browser, true);
  await q(() => { if (typeof frClose === 'function') frClose(); });
  await q(reveal); await q(settle);
  const a = await q(L);
  chk(!a.hidden && a.drawn && a.aria === 'false' && !a.on, 'read from the board: the switch draws Off (never set)', JSON.stringify(a));
  chk(!/did not arrive/.test(a.line), 'off: the card has no lost-reports line', a.line);
  const copy = await q(() => ({ label: document.querySelector('#diagshow-row b').textContent, name: document.getElementById('diagshow-toggle').getAttribute('aria-label') }));
  chk(copy.name.includes(copy.label), 'the accessible name contains the visible label (WCAG 2.5.3)', JSON.stringify(copy));
  if (shots) await page.locator('#diagshow-row').screenshot({ path: path.join(shots, 'settings-diagshow-off-9853.png') });
  await q(() => document.getElementById('diagshow-toggle').click()); await q(settle);
  const b = await q(L);
  chk(b.aria === 'true' && b.on && JSON.stringify(b.posts) === '[{"showDiagnostics":true}]', 'a click saves On and draws what the board stored', JSON.stringify(b));
  chk(/did not arrive/.test(b.line), 'on: the card says the lost-reports line', b.line);
  if (shots) await page.locator('#diagshow-row').screenshot({ path: path.join(shots, 'settings-diagshow-on-9853.png') });
  await q(() => document.getElementById('diagshow-toggle').click()); await q(settle);
  const c = await q(L);
  chk(c.aria === 'false' && !c.on && c.posts.length === 2 && !/did not arrive/.test(c.line), 'a second click saves Off and the line goes', JSON.stringify(c));
  chk(errs.length === 0, 'no page errors', errs.join(' | '));
  await page.close();

  // CONTROL: a board that cannot answer: no switch, a sentence, and the line stays off.
  const n = await openPage(browser, false);
  await n.q(() => { if (typeof frClose === 'function') frClose(); });
  await n.q(reveal); await n.q(settle);
  const d = await n.q(L);
  chk(d.hidden && d.aria === null && /could not read/.test(d.msg) && !/did not arrive/.test(d.line), 'control: a failed read leaves no switch, says so, and shows no line', JSON.stringify(d));
  // Settings opened again once the board answers: the switch comes back with what the board holds (review round 1).
  await n.q(() => { window.__stored = true; window.__readOk = true; return paintDiagShow(); }); await n.q(settle);
  const e = await n.q(L);
  chk(!e.hidden && e.aria === 'true' && e.on && e.msg === '' && /did not arrive/.test(e.line), 'opening Settings again re-reads: the switch returns On and the line shows', JSON.stringify(e));
  chk(n.errs.length === 0, 'no page errors (failed read)', n.errs.join(' | '));
  await browser.close();
  if (fail.length) { for (const x of fail) console.error('  FAIL  ' + x); process.exit(1); }
  console.log('render-diagshow-9853: all passed');
})().catch((err) => { console.error('FAIL  render-diagshow-9853: the check itself threw: ' + (err && err.stack || err)); process.exit(1); });
