// Browser-check-surface: qh-box qh-row qh-toggle qh-hours qh-from qh-to qh-note
'use strict';
/**
 * kosmos#11233 slice 2: Settings > Notifications > Quiet hours. HERMETIC: the real page from file://, with fetch
 * answered in the page. What a node test cannot see: that the switch draws only once the board's setting is read, a
 * click saves 10 PM to 7 AM and shows the hour pickers from the board's answer, a picker change saves the new hours,
 * a start equal to the end is refused without a save, a second click saves off and hides the pickers, and a failed
 * read leaves no switch but a sentence.
 *
 * Run:
 *   NODE_PATH="$HOME/work/pw-runtime/node_modules" node docs/browser-checks/render-quiethours-11233.js
 *   (HEADED by default; HEADED=0 on a console-less machine.)
 */
const path = require('node:path');

let chromium;
try { ({ chromium } = require('playwright')); }
catch { console.log('render-quiethours-11233: playwright not on NODE_PATH - SKIPPED, not passed.'); process.exit(0); }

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
    window.__stored = null;
    window.__tz = null;
    const enc = (o, status) => new Response(JSON.stringify(o), { status: status || 200, headers: { 'content-type': 'application/json' } });
    window.setInterval = () => 0;
    window.fetch = async (url, opts) => {
      const u = String(url);
      if (/\/api\/settings(\?|$)/.test(u)) {
        if (opts && opts.method === 'POST') {
          const body = JSON.parse(opts.body);
          window.__posts.push(body);
          if ('quietHours' in body) window.__stored = body.quietHours;
          if ('timezone' in body) window.__tz = body.timezone;
          return enc({ ok: true, timezone: window.__tz, quietHours: window.__stored });
        }
        return ok ? enc({ timezone: window.__tz, quietHours: window.__stored }) : enc({ error: 'no' }, 500);
      }
      return enc({});
    };
  }, readOk);
  await page.goto(PAGE);
  return { page, errs, q: (fn, arg) => page.evaluate(fn, arg) };
}
const settle = () => new Promise((r) => setTimeout(r, 200));
const look = () => {
  const t = document.getElementById('qh-toggle');
  const b = t.getBoundingClientRect();
  const hours = document.getElementById('qh-hours');
  const h = hours.getBoundingClientRect();
  return { hidden: t.hidden, drawn: b.width > 0 && b.height > 0, aria: t.getAttribute('aria-checked'), on: t.classList.contains('on'),
    hours: !hours.hidden && h.width > 0 && h.height > 0, from: document.getElementById('qh-from').value, to: document.getElementById('qh-to').value,
    options: document.getElementById('qh-from').options.length, msg: document.getElementById('qh-note').textContent, posts: window.__posts.slice() };
};
const reveal = () => {
  const sec = document.getElementById('s-sec-notify');
  for (let n = sec; n; n = n.parentElement) { if (n.hidden) n.hidden = false; if (getComputedStyle(n).display === 'none') n.style.display = 'block'; }
};

(async () => {
  let browser;
  try { browser = await chromium.launch({ headless: process.env.HEADED === '0' }); }
  catch (err) {
    console.error('FAIL  render-quiethours-11233: could not start a browser' + (process.env.HEADED === '0' ? '.' : ' (headed; try HEADED=0).'));
    process.exit(1);
  }
  const L = `(${look})()`;
  const { page, errs, q } = await openPage(browser, true);
  await q(() => { if (typeof frClose === 'function') frClose(); });
  await q(reveal);
  const before = await q(L);
  chk(before.hidden && before.aria === null && !before.hours, 'before the setting is read the switch is hidden and claims no position', JSON.stringify(before));
  await q(() => paintQuietHours()); await q(settle);
  const a = await q(L);
  chk(!a.hidden && a.drawn && a.aria === 'false' && !a.on && !a.hours, 'read from the board: Off (the default), no hour pickers', JSON.stringify(a));
  const copy = await q(() => ({ label: document.querySelector('#qh-row b').textContent, name: document.getElementById('qh-toggle').getAttribute('aria-label') }));
  chk(copy.name.includes(copy.label), 'the accessible name contains the visible label (WCAG 2.5.3)', JSON.stringify(copy));
  await q(() => document.getElementById('qh-toggle').click()); await q(settle);
  const b = await q(L);
  chk(b.aria === 'true' && b.on && b.hours && b.from === '22' && b.to === '7' && b.options === 24
    && b.posts.length === 1 && JSON.stringify(b.posts[0].quietHours) === '{"from":22,"to":7}', 'a click saves 10 PM to 7 AM and shows the pickers from the board\'s answer', JSON.stringify(b));
  chk(typeof b.posts[0].timezone === 'string' && b.posts[0].timezone.length > 0, 'with no time zone saved, the first save saves this browser\'s, so the hours are the person\'s own', JSON.stringify(b.posts[0]));
  await q(() => { const s = document.getElementById('qh-to'); s.value = '6'; s.dispatchEvent(new Event('change')); }); await q(settle);
  const c = await q(L);
  chk(c.posts.length === 2 && JSON.stringify(c.posts[1]) === '{"quietHours":{"from":22,"to":6}}' && c.to === '6', 'a picker change saves the new hours', JSON.stringify(c));
  await q(() => { const s = document.getElementById('qh-to'); s.value = '22'; s.dispatchEvent(new Event('change')); }); await q(settle);
  const d = await q(L);
  chk(d.posts.length === 2 && /differ/.test(d.msg) && d.from === '22' && d.to === '6', 'a start equal to the end is refused with a sentence, nothing is saved, and the pickers show the saved hours again', JSON.stringify(d));
  await q(() => document.getElementById('qh-toggle').click()); await q(settle);
  const e = await q(L);
  chk(e.aria === 'false' && !e.on && !e.hours && JSON.stringify(e.posts[2]) === '{"quietHours":null}', 'a second click saves Off and hides the pickers', JSON.stringify(e));
  await q(() => document.getElementById('qh-toggle').click()); await q(settle);
  const g = await q(L);
  chk(g.aria === 'true' && g.hours && JSON.stringify(g.posts[3]) === '{"quietHours":{"from":22,"to":6}}' && g.to === '6',
    'on again brings back the hours set before (10 PM to 6 AM), not the 10 PM to 7 AM default', JSON.stringify(g));
  chk(errs.length === 0, 'no page errors', errs.join(' | '));
  await page.close();

  // CONTROL: a board that cannot answer: no switch, a sentence, never a false Off.
  const n = await openPage(browser, false);
  await n.q(() => { if (typeof frClose === 'function') frClose(); });
  await n.q(reveal);
  await n.q(() => paintQuietHours()); await n.q(settle);
  const f = await n.q(L);
  chk(f.hidden && f.aria === null && !f.hours && /could not read/.test(f.msg), 'control: a failed read leaves no switch and says so', JSON.stringify(f));
  chk(n.errs.length === 0, 'no page errors (failed read)', n.errs.join(' | '));
  await browser.close();
  if (fail.length) { for (const x of fail) console.error('  FAIL  ' + x); process.exit(1); }
  console.log('render-quiethours-11233: all passed');
})().catch((err) => { console.error('FAIL  render-quiethours-11233: the check itself threw: ' + (err && err.stack || err)); process.exit(1); });
