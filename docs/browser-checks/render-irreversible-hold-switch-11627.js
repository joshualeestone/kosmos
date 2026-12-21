// Browser-check-surface: ih-box ih-toggle ih-msg ih-hint ih-which ih-list irreversible-hold-setting
'use strict';

/**
 * kosmos#11627 slice 3: the hold's switch in Settings > AI policies. Through the page's own paintHoldSwitch and
 * holdSwitchClick, with a stubbed fetch, through settingsOpen and a real click:
 *   opening AI policies (settingsOpen) reads the switch: off or on paints that position; a setting the engine could
 *   not read (ok false) shows On with a sentence, and the first click saves on (it never lifts the hold); CONTROL: a failed read shows no
 *   switch and says so, so the painted arms can fail;
 *   a click PUTs the other position and paints what the answer says; a refusal leaves the position and says why;
 *   a click on a switch nobody read sends nothing;
 *   the words say what is asked and for which agents, and the list waits behind Which actions? (Baron's review).
 *
 *   NODE_PATH="$HOME/work/pw-runtime/node_modules" HEADED=0 node docs/browser-checks/render-irreversible-hold-switch-11627.js
 */

const nodePath = require('node:path');

let playwright;
try { playwright = require('playwright'); }
catch {
  console.log('render-irreversible-hold-switch-11627: playwright is not on NODE_PATH - SKIPPED, not passed.');
  process.exit(0);
}

const PAGE = 'file://' + nodePath.join(__dirname, '..', '..', 'web', 'index.html');
const ENGINES = (process.env.ENGINES || 'chromium,webkit').split(',').map((s) => s.trim()).filter(Boolean);

const fail = [];
let passes = 0;
const chk = (cond, name, detail) => { if (cond) { passes += 1; console.log('PASS  ' + name); } else { fail.push(name); console.log('FAIL  ' + name + (detail ? '  ' + detail : '')); } };

(async () => {
  for (const engine of ENGINES) {
    let browser;
    try { browser = await playwright[engine].launch({ headless: process.env.HEADED === '0' }); }
    catch (err) { console.log(`SKIPPED ${engine}: could not start (${String(err && err.message).split('\n')[0]}), not passed`); continue; }
    const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
    const errs = [];
    page.on('pageerror', (e) => { if (!/access control checks|Failed to fetch|Load failed|ERR_FILE_NOT_FOUND/.test(e.message)) errs.push(e.message); });
    await page.addInitScript(() => { window.setInterval = () => 0; });
    await page.goto(PAGE);
    const t = `[${engine}]`;

    /* read: the hold setting's GET answer (status, body) or 'throw'; put: the PUT answer, or null for no press. The section
       is opened through the page's own settingsOpen and the switch pressed with a real click, so the wiring is exercised. */
    const run = (read, put) => page.evaluate(async ({ read, put }) => {
      const fr = document.getElementById('firstrun'); if (fr) fr.hidden = true;
      const sent = [];
      let gotRead = false;
      window.fetch = async (url, opts) => {
        const u = String(url);
        const method = (opts && opts.method) || 'GET';
        sent.push({ url: u, method, body: opts && opts.body });
        if (u.indexOf('/api/irreversible-hold-setting') === -1) return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
        if (method === 'GET') {
          gotRead = true;
          if (read === 'throw') throw new TypeError('Failed to fetch');
          return new Response(JSON.stringify(read.body), { status: read.status, headers: { 'content-type': 'application/json' } });
        }
        return new Response(JSON.stringify(put.body), { status: put.status, headers: { 'content-type': 'application/json' } });
      };
      const settle = async (done) => { for (let i = 0; i < 40 && !done(); i++) await new Promise((r) => setTimeout(r, 25)); await new Promise((r) => setTimeout(r, 25)); };
      settingsOpen('policy');
      await settle(() => gotRead);
      /* The Settings screen is not open on this bare page: show the box's parents so visibility can be measured. */
      for (let el = document.getElementById('ih-box'); el && el !== document.body; el = el.parentElement) el.hidden = false;
      const tog = document.getElementById('ih-toggle');
      const state = () => ({ shown: !tog.hidden && tog.getClientRects().length > 0, checked: tog.getAttribute('aria-checked'), msg: document.getElementById('ih-msg').textContent });
      const before = state();
      if (put) { tog.click(); await settle(() => sent.some((s) => s.method === 'PUT') && !tog.disabled); }
      return { before, after: state(), sent, hint: document.getElementById('ih-hint').textContent, list: document.getElementById('ih-list').textContent, listClosed: !document.getElementById('ih-which').open };
    }, { read, put });

    let r = await run({ status: 200, body: { on: false, ok: true } }, null);
    chk(r.before.shown && r.before.checked === 'false', `${t} opening AI policies reads the switch, and off paints Off`, JSON.stringify(r.before));
    chk(/publish, send mail or make payments/.test(r.hint) && /Only Claude agents/.test(r.hint) && /main or master branch/.test(r.list) && /mailx/.test(r.list) && /Stripe/.test(r.list) && /not asked about yet/.test(r.list) && r.listClosed, `${t} the words say what and who, and the exact list waits behind Which actions?`, JSON.stringify({ hint: r.hint, closed: r.listClosed }));
    r = await run({ status: 200, body: { on: true, ok: true } }, null);
    chk(r.before.shown && r.before.checked === 'true' && r.before.msg === '', `${t} a read of on paints On`);
    r = await run({ status: 200, body: { on: true, ok: false } }, null);
    chk(r.before.shown && r.before.checked === 'true' && /could not read your choice/.test(r.before.msg), `${t} a setting that could not be read shows On (as the engine holds) and says so`, JSON.stringify(r.before));
    r = await run('throw', null);
    chk(!r.before.shown && r.before.checked === null && /could not reach Kosmos to read/.test(r.before.msg), `${t} CONTROL: a failed read shows no switch and says so`, JSON.stringify(r.before));

    r = await run({ status: 200, body: { on: false, ok: true } }, { status: 200, body: { on: true, ok: true } });
    let puts = r.sent.filter((s) => s.method === 'PUT');
    chk(puts.length === 1 && puts[0].url === '/api/irreversible-hold-setting' && JSON.parse(puts[0].body).on === true, `${t} a click PUTs the other position`, JSON.stringify(puts));
    chk(r.after.checked === 'true' && /^On\./.test(r.after.msg) && /next start/.test(r.after.msg), `${t} the answer is painted and said, with when it takes effect`, JSON.stringify(r.after));
    r = await run({ status: 200, body: { on: true, ok: false } }, { status: 200, body: { on: true, ok: true } });
    puts = r.sent.filter((s) => s.method === 'PUT');
    chk(puts.length === 1 && JSON.parse(puts[0].body).on === true && r.after.checked === 'true', `${t} on a setting that could not be read, the first click saves on, never off`, JSON.stringify({ puts, after: r.after }));
    r = await run({ status: 200, body: { on: false, ok: true } }, { status: 403, body: { error: 'only you can change this, from Settings' } });
    chk(r.after.checked === 'false' && /only you can change this/.test(r.after.msg), `${t} a refusal keeps the position and says why`, JSON.stringify(r.after));
    r = await run('throw', { status: 200, body: { on: false, ok: true } });
    chk(r.sent.filter((s) => s.method === 'PUT').length === 0, `${t} a click on a switch nobody read sends nothing`);

    chk(errs.length === 0, `${t} no page errors`, errs.join(' | '));
    await browser.close();
  }
  console.log(fail.length ? `\n${fail.length} failed, ${passes} passed` : `\n${passes}/${passes} checks passed`);
  process.exit(fail.length ? 1 : 0);
})();
