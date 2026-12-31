// Browser-check-surface: conn-acct conn-acct-list conn-acct-at conn-acct-refresh ca-foot cf-acts s-sec-connect
'use strict';
/**
 * kosmos#12022: Settings > Connections shows "From your Claude account": the connectors in the person's own Claude
 * account, as `claude mcp list` last reported them, read from GET /api/connections/account (the saved list only).
 *
 * Asserted in light and dark, at a desktop and a phone width, with two accounts saved (one read, one not):
 *   - the box is shown after "What your agents found", with one heading per account and one row per connector: the
 *     name and its state in words;
 *   - an account whose answer could not be read says "Could not read", never "None";
 *   - "Checked <when>" and the Refresh button sit in the foot; rows fit the width, nothing scrolls sideways;
 *   - the state words keep 4.5:1 against the page; a name that holds markup is shown as text;
 *   - Refresh POSTs to /api/connections/account/refresh and paints what it answers.
 * A failed Refresh says "Could not check" and keeps the list and its age. One account shows no heading. CONTROLS: with
 * no Claude account the box stays hidden, and a box already shown hides
 * again when the answer says so; so "shown" is the data's doing.
 *
 * file://, like render-conn-found-8519.js; the board's answer is stood in for by wrapping fetch for these routes.
 *   NODE_PATH="$HOME/work/pw-runtime/node_modules" HEADED=0 node docs/browser-checks/render-conn-acct-12022.js
 */
const path = require('node:path');
const pw = require('playwright');

const PAGE = 'file://' + (process.env.KOSMOS_PAGE || path.join(path.resolve(__dirname, '..', '..'), 'web', 'index.html'));
const fail = [];
let ran = 0;
const chk = (ok, label, extra) => { ran += 1; console.log((ok ? 'PASS  ' : 'FAIL  ') + label + (extra ? '  ' + extra : '')); if (!ok) fail.push(label); };

function parse(c) {
  const s = String(c);
  const cm = s.match(/color\(srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+))?\)/);
  if (cm) return { r: +cm[1] * 255, g: +cm[2] * 255, b: +cm[3] * 255, a: cm[4] === undefined ? 1 : +cm[4] };
  const m = s.match(/rgba?\(([^)]+)\)/); if (!m) return null;
  const p = m[1].split(',').map((x) => parseFloat(x)); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
}
function lum({ r, g, b }) { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); }
function over(top, under) { const a = top.a; return { r: top.r * a + under.r * (1 - a), g: top.g * a + under.g * (1 - a), b: top.b * a + under.b * (1 - a), a: 1 }; }
function contrast(a, b) { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); }

const NOW = Date.now();
const TWO = { hasAccount: true, at: NOW - 2 * 3600e3, accounts: [
  { label: null, isDefault: true, ok: true, rows: [
    { name: 'Claude Docs', state: 'on' },
    { name: 'Google Drive for a very long workspace name that keeps going', state: 'needs-sign-in' },
    { name: '<b>x</b><img src=x onerror=window.__pwned=1>', state: 'off' }] },
  { label: 'work', isDefault: false, ok: false, rows: [] },
] };
const ONE = { hasAccount: true, at: NOW - 60e3, accounts: [{ label: null, isDefault: true, ok: true, rows: [{ name: 'Ramp', state: 'on' }] }] };
const NONE = { hasAccount: false, at: null, accounts: [] };

async function open(browser, w, h, theme, answer, refreshAnswer) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, colorScheme: theme });
  await ctx.addInitScript(([a, r]) => {
    const real = window.fetch.bind(window);
    window.__caAnswer = a;
    window.__caPosts = 0;
    const json = (v) => Promise.resolve(new Response(JSON.stringify(v), { status: 200, headers: { 'content-type': 'application/json' } }));
    window.fetch = (u, o) => {
      const s = String(u);
      if (s.includes('/api/connections/account/refresh')) { if (o && o.method === 'POST') window.__caPosts += 1; return r === 'fail' ? Promise.reject(new Error('down')) : json(r === 'unchecked' ? { ...window.__caAnswer, checked: false } : r); }
      if (s.includes('/api/connections/account')) { const v = window.__caAnswer; return window.__caGetHold ? window.__caGetHold.then(() => json(v)) : json(v); }
      return real(u, o);
    };
  }, [answer, refreshAnswer || answer]);
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await page.goto(PAGE);
  await page.evaluate(() => {
    const fr = document.getElementById('firstrun'); if (fr) fr.hidden = true;
    document.querySelectorAll('body > *').forEach((el) => { el.inert = false; });
    showTab('settings');
    settingsOpen('connect');
  });
  await page.waitForTimeout(400);
  return { ctx, page, errs };
}

(async () => {
  const browser = await pw.chromium.launch({ headless: process.env.HEADED === '0' });
  try {
    for (const [w, h] of [[1280, 900], [390, 844]]) {
      for (const theme of ['light', 'dark']) {
        const t = `[${w}x${h} ${theme}]`;
        const { ctx, page, errs } = await open(browser, w, h, theme, TWO, ONE);
        const m = await page.evaluate(() => {
          const box = document.getElementById('conn-acct');
          if (!box) return { missing: true };
          const found = document.getElementById('conn-found');
          const lis = [...box.querySelectorAll('.cf-acts li')];
          let under = null;
          for (let a = box; a; a = a.parentElement) {
            const b = getComputedStyle(a).backgroundColor;
            if (b && !/rgba\([^)]*,\s*0\)$/.test(b) && !/\/\s*0\)$/.test(b) && b !== 'transparent') { under = b; break; }
          }
          const words = box.querySelector('.cf-words:not(.cf-ok)');
          const ok = box.querySelector('.cf-words.cf-ok');
          return { missing: false, shown: !box.hidden && box.getBoundingClientRect().height > 0,
            afterFound: !!found && !!(found.compareDocumentPosition(box) & Node.DOCUMENT_POSITION_FOLLOWING),
            heads: [...box.querySelectorAll('h4.con-group')].map((x) => x.textContent),
            rows: lis.map((l) => [...l.children].map((c) => c.textContent).join(' | ')),
            at: document.getElementById('conn-acct-at').textContent,
            btn: (document.getElementById('conn-acct-refresh') || {}).textContent,
            overflow: lis.filter((l) => { const R = l.getBoundingClientRect(); return R.right > innerWidth + 0.5 || l.scrollWidth > l.clientWidth + 1; }).length,
            footFits: (() => { const f = box.querySelector('.ca-foot'); return !!f && f.getBoundingClientRect().right <= innerWidth + 0.5; })(),
            pageScroll: document.documentElement.scrollWidth > innerWidth + 1,
            markup: !!box.querySelector('.cf-acts b, .cf-acts img'), pwned: window.__pwned === 1,
            under, words: words && getComputedStyle(words).color, ok: ok && getComputedStyle(ok).color };
        });
        chk(!m.missing && m.shown, `${t} the box is shown when a Claude account exists`, JSON.stringify({ missing: m.missing, shown: m.shown }));
        if (m.missing) { await ctx.close(); continue; }
        chk(m.afterFound, `${t} it sits after "What your agents found"`);
        chk(JSON.stringify(m.heads) === '["Main account","work"]', `${t} one heading per account`, JSON.stringify(m.heads));
        chk(JSON.stringify(m.rows) === JSON.stringify(['Claude Docs | On', 'Google Drive for a very long workspace name that keeps going | Needs sign-in',
          '<b>x</b><img src=x onerror=window.__pwned=1> | Off', 'Could not read']), `${t} a row per connector, its state in words; an unread account says so`, JSON.stringify(m.rows));
        chk(m.at === 'Checked 2 hours ago' && m.btn === 'Refresh', `${t} the foot says when it was checked, with Refresh`, JSON.stringify([m.at, m.btn]));
        chk(m.overflow === 0 && m.footFits && !m.pageScroll, `${t} every row fits, nothing scrolls sideways`, JSON.stringify({ overflow: m.overflow, footFits: m.footFits, pageScroll: m.pageScroll }));
        chk(!m.markup && !m.pwned, `${t} markup in a name is shown as text`);
        const under = parse(m.under);
        for (const [k, c] of [['state words', m.words], ['On word', m.ok]]) {
          const ink = parse(c);
          if (ink && under) { const x = contrast(over(ink, under), under); chk(x >= 4.5, `${t} the ${k} keep 4.5:1 (${x.toFixed(2)}:1)`); }
          else chk(false, `${t} ${k} colours readable`, JSON.stringify({ c, under: m.under }));
        }
        if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, `conn-acct-${w}-${theme}.png`), fullPage: true });
        if (w === 1280 && theme === 'light') {
          await page.click('#conn-acct-refresh');
          await page.waitForTimeout(300);
          const after = await page.evaluate(() => ({ posts: window.__caPosts, heads: document.querySelectorAll('#conn-acct h4.con-group').length,
            rows: [...document.querySelectorAll('#conn-acct .cf-acts li')].map((l) => l.textContent), at: document.getElementById('conn-acct-at').textContent,
            enabled: !document.getElementById('conn-acct-refresh').disabled }));
          chk(after.posts === 1 && after.heads === 0 && JSON.stringify(after.rows) === '["RampOn"]' && after.at === 'Checked 1 minute ago' && after.enabled,
            `${t} Refresh posts once and paints its answer; one account shows no heading`, JSON.stringify(after));
        }
        chk(errs.length === 0, `${t} no page errors`, errs.join(' | '));
        await ctx.close();
      }
    }
    {
      const { ctx, page, errs } = await open(browser, 1280, 900, 'light', TWO, 'fail');
      await page.click('#conn-acct-refresh');
      await page.waitForTimeout(300);
      const f = await page.evaluate(() => ({ at: document.getElementById('conn-acct-at').textContent, rows: document.querySelectorAll('#conn-acct .cf-acts li').length,
        enabled: !document.getElementById('conn-acct-refresh').disabled }));
      chk(f.at === 'Could not check. Checked 2 hours ago' && f.rows === 4 && f.enabled, 'a failed Refresh says Could not check, keeps the list and its age', JSON.stringify(f));
      chk(errs.length === 0, 'no page errors (failed Refresh)', errs.join(' | '));
      await ctx.close();
    }
    {
      const { ctx, page, errs } = await open(browser, 1280, 900, 'light', TWO, 'unchecked');
      await page.click('#conn-acct-refresh');
      await page.waitForTimeout(300);
      const f = await page.evaluate(() => ({ at: document.getElementById('conn-acct-at').textContent, rows: document.querySelectorAll('#conn-acct .cf-acts li').length }));
      chk(f.at === 'Could not check. Checked 2 hours ago' && f.rows === 4, 'a Refresh answered checked:false says Could not check over the saved list', JSON.stringify(f));
      chk(errs.length === 0, 'no page errors (unchecked Refresh)', errs.join(' | '));
      await ctx.close();
    }
    {
      const { ctx, page, errs } = await open(browser, 1280, 900, 'light', { hasAccount: true, at: NOW - 600e3, accounts: [] });
      const e = await page.evaluate(() => ({ at: document.getElementById('conn-acct-at').textContent, rows: document.querySelectorAll('#conn-acct .cf-acts li').length }));
      chk(e.at === '' && e.rows === 0, 'a saved read with no account in it shows no "Checked" time', JSON.stringify(e));
      chk(errs.length === 0, 'no page errors (empty read)', errs.join(' | '));
      await ctx.close();
    }
    {
      // A tab-open GET is asked for, then a Refresh paints ONE; the GET's answer (TWO) arrives late and must not replace it.
      const { ctx, page, errs } = await open(browser, 1280, 900, 'light', TWO, ONE);
      await page.evaluate(() => { window.__caGetHold = new Promise((r) => { window.__caRelease = r; }); window.__caLate = paintConnAcct(); });
      await page.click('#conn-acct-refresh');
      await page.waitForTimeout(300);
      await page.evaluate(async () => { window.__caRelease(); window.__caGetHold = null; await window.__caLate; });
      const g = await page.evaluate(() => ({ rows: [...document.querySelectorAll('#conn-acct .cf-acts li')].map((l) => l.textContent), at: document.getElementById('conn-acct-at').textContent }));
      chk(JSON.stringify(g.rows) === '["RampOn"]' && g.at === 'Checked 1 minute ago', 'a tab-open answer asked for before a Refresh does not replace the Refresh list', JSON.stringify(g));
      // The clock was set back: a later opening answers a newer list stamped earlier than the one on screen; it is painted.
      await page.evaluate(async (a) => { window.__caAnswer = a; await paintConnAcct(); }, { ...TWO, at: NOW - 10 * 3600e3 });
      const n = await page.evaluate(() => document.querySelectorAll('#conn-acct .cf-acts li').length);
      chk(n === 4, 'a later opening is painted even when its time is earlier than the list on screen', String(n));
      chk(errs.length === 0, 'no page errors (late answer)', errs.join(' | '));
      await ctx.close();
    }
    {
      // The clock was set back: a Refresh answer stamped before the list on screen is still painted.
      const { ctx, page, errs } = await open(browser, 1280, 900, 'light', { ...ONE, at: NOW + 3600e3 }, { ...TWO, hasAccount: true });
      await page.click('#conn-acct-refresh');
      await page.waitForTimeout(300);
      const c = await page.evaluate(() => document.querySelectorAll('#conn-acct .cf-acts li').length);
      chk(c === 4, 'a Refresh answer older than the list on screen (clock set back) is still painted', String(c));
      chk(errs.length === 0, 'no page errors (clock set back)', errs.join(' | '));
      await ctx.close();
    }
    {
      // The last Claude account went while the tab was open: the Refresh answer hides the box.
      const { ctx, page, errs } = await open(browser, 1280, 900, 'light', TWO, { ...NONE, checked: false });
      await page.click('#conn-acct-refresh');
      await page.waitForTimeout(300);
      const hid = await page.evaluate(() => document.getElementById('conn-acct').hidden);
      chk(hid, 'a Refresh answering no Claude account hides the box');
      chk(errs.length === 0, 'no page errors (account gone)', errs.join(' | '));
      await ctx.close();
    }
    {
      // Two accounts with no label get headings that tell them apart.
      const r = (n) => ({ label: null, isDefault: false, ok: true, rows: [{ name: n, state: 'on' }] });
      const { ctx, page, errs } = await open(browser, 1280, 900, 'light', { hasAccount: true, at: NOW - 60e3, accounts: [{ ...r('A'), isDefault: true }, r('B'), r('C')] });
      const h = await page.evaluate(() => [...document.querySelectorAll('#conn-acct h4')].map((e) => e.textContent));
      chk(JSON.stringify(h) === '["Main account","Account 2","Account 3"]', 'unlabeled accounts get distinct headings', JSON.stringify(h));
      chk(errs.length === 0, 'no page errors (unlabeled)', errs.join(' | '));
      await ctx.close();
    }
    {
      const { ctx, page, errs } = await open(browser, 1280, 900, 'light', NONE);
      const hidden = await page.evaluate(() => document.getElementById('conn-acct').hidden);
      chk(hidden, 'CONTROL: no Claude account, the box stays hidden');
      chk(errs.length === 0, 'CONTROL: no page errors', errs.join(' | '));
      await ctx.close();
    }
    {
      const { ctx, page, errs } = await open(browser, 1280, 900, 'light', TWO);
      const shownFirst = await page.evaluate(() => !document.getElementById('conn-acct').hidden);
      await page.evaluate(async (a) => { window.__caAnswer = a; await paintConnAcct(); }, NONE);
      const hidden = await page.evaluate(() => document.getElementById('conn-acct').hidden);
      chk(shownFirst && hidden, 'CONTROL: a shown box hides again when no account remains', JSON.stringify({ shownFirst, hidden }));
      chk(errs.length === 0, 'CONTROL: no page errors (repaint)', errs.join(' | '));
      await ctx.close();
    }
  } finally { await browser.close(); }
  console.log(fail.length ? `\n${fail.length} of ${ran} FAILED` : `\nall ${ran} passed`);
  process.exit(fail.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
