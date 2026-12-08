// Browser-check-surface: fedinv-modal fedinv-label fedinv-make fedinv-msg fedinv-code stepup-code stepup-code-in stepup-code-go stepUpAwareLimit STEPUP_CODE_ROUNDS FEDINV_MAKE_LIMIT_MS FED_ACT_LIMIT_MS fedActPost
// Browser-check-functions: fedInviteMake fedActPost askStepUpCode afterStepUpCode stepUpAwareLimit
'use strict';
/**
 * kosmos#9852 (the inviter's side, walked from another computer): the time a person spends typing the code is not
 * counted against a sheet's own time limit. The code is asked for INSIDE the request the sheet waits on, so a texted
 * code that took longer than the limit made the invite sheet say "Kosmos did not hear back in time" over an invite
 * that had been made, and never show its code. HERMETIC (file://, fetch stubbed before the page's own wrapper).
 *
 *   S1  Make is refused for the code (remote_step_up, stepUpHere), the code dialog comes up, the person takes longer
 *       than the sheet's limit to type it, and the invite sent again succeeds: the sheet shows the code, not the
 *       timed-out sentence.
 *   S2  The dialog comes and goes INSIDE the limit, and the invite sent again answers after the limit would have run
 *       out: the sheet still shows the code (the limit starts again once a dialog has come and gone).
 *   S3  The same for Remove's helper (fedActPost): a code typed slowly is not a timeout.
 *   S4  A limit that BEGINS while a code dialog is already open (Remove pressed while the invite's dialog is up, so
 *       its refusal joins that dialog): the request sent again answers after the first limit, and still is no timeout.
 *   S5  After a dialog, the limit still fires: a request sent again that answers after the restarted limit shows the
 *       timed-out sentence (so S1 to S4 are not passing because a dialog switches the limit off).
 *   S6  The request sent again ends at its own minute (a TimeoutError): the sheet says the timed-out sentence, a code
 *       may have been made, never "could not reach".
 *   S7  The same for Remove's helper (fedActPost): a TimeoutError on the request sent again is the timed-out case.
 *   CONTROL  With no code asked, a board that answers after the limit is still given up on: the sheet says the
 *       timed-out sentence. So the limit is not simply switched off.
 *
 *   NODE_PATH="$HOME/work/pw-runtime/node_modules" HEADED=0 node docs/browser-checks/render-stepupwait-9852.js
 */
const path = require('node:path');
const { pastFirstRun } = require('./lib-past-firstrun.js');
let chromium;
try { ({ chromium } = require('playwright')); }
catch { console.log('render-stepupwait-9852: playwright not on NODE_PATH - SKIPPED, not passed.'); process.exit(0); }

const PAGE = 'file://' + path.join(path.resolve(__dirname, '..', '..'), 'web', 'index.html');
const fail = [];
const chk = (label, ok, extra) => {
  console.log((ok ? 'PASS  ' : 'FAIL  ') + label + (extra ? '  ' + extra : ''));
  if (!ok) fail.push(label);
};
const FED = { sourceChannel: 'prod', federationLive: true, kosmos_plus: true };
const HERE = { code: 'remote_step_up', stepUpHere: true, error: 'You are using Kosmos from another computer, so this needs the code from your authenticator app, or a text. Press it again and enter the code. If nothing asks for one, reload the page.' };
const TIMED_OUT = /did not hear back in time/;

/* cfg.ask: refuse the first write for the code; cfg.lateMs: how long the answer that succeeds takes. */
function initStub(cfg) {
  window.__sent = { invite: 0, remove: 0, start: 0, verify: 0 };
  const enc = (status, o, url) => {
    const r = new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json' } });
    // A real board's reply carries its own address; the code dialog is offered only for a same-origin reply.
    if (url) Object.defineProperty(r, 'url', { value: new URL(url, location.href).href });
    return r;
  };
  const later = (ms, v) => new Promise((done) => setTimeout(() => done(v), ms));
  const project = { id: 'k', name: 'Spring launch', parent: null, archived: false, description: '', agents: [], summary: {}, unread: 0 };
  window.fetch = async (url, opts) => {
    const u = String(url);
    const method = String((opts && opts.method) || 'GET').toUpperCase();
    if (u.includes('/api/remote/step-up/start')) { window.__sent.start++; return enc(200, { second: 'sms', sentTo: 'the phone ending 09', expires_in: 600 }, u); }
    if (u.includes('/api/remote/step-up/verify')) { window.__sent.verify++; return enc(200, { ok: true }, u); }
    for (const what of ['invite', 'remove']) {
      if (u.includes('/api/federation/' + what)) {
        const n = ++window.__sent[what];
        if (cfg.ask && n === 1) return enc(403, cfg.here, '/api/federation/' + what);
        if (cfg.timeoutAgain) throw new DOMException('The operation timed out.', 'TimeoutError');
        const ok = what === 'invite' ? { code: 'KOSMOS-ABCD-1234', expires_at: Math.floor(Date.now() / 1000) + 7 * 86400 } : { ok: true };
        return later(cfg.lateMs, enc(200, ok, '/api/federation/' + what));
      }
    }
    if (u.includes('/api/federation/members')) return enc(200, { owner: true, sealed: false, invites: [], checked_at: 1791115200 });
    if (/\/api\/projects(\?|$)/.test(u) && method === 'GET') return enc(200, { ok: true, projects: [project] });
    if (/\/api\/project\/[^/]+\/room(\?|$)/.test(u)) return enc(200, { ok: true, rows: [], olderCount: 0, olderCursor: null });
    if (/\/api\/accounts(\?|$)/.test(u)) return enc(200, { accounts: [] });
    if (u.includes('/api/history')) return enc(200, { readable: false });
    return enc(200, Object.assign({ ok: true, agents: [] }, cfg.fed));
  };
}

async function newPage(browser, cfg) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await ctx.addInitScript(() => { try { localStorage.setItem('kosmos.switcherTipSeen', '1'); } catch {} });
  await ctx.addInitScript(initStub, Object.assign({ fed: FED, here: HERE }, cfg));
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await page.goto(PAGE);
  await pastFirstRun(page);
  await page.evaluate(() => { const fr = document.getElementById('firstrun'); if (fr) fr.hidden = true; showTab('projects'); });
  await page.waitForFunction(() => typeof PJ_LOADED_ONCE !== 'undefined' && PJ_LOADED_ONCE && typeof pjById === 'function' && !!pjById('k'), null, { timeout: 8000 })
    .catch(() => console.log('NOTE  the projects read had not landed in 8 s'));
  return { ctx, page, errs };
}

async function openSheet(page, limitMs) {
  await page.evaluate(({ fed, limitMs }) => {
    document.querySelectorAll('body > [inert]').forEach((el) => el.removeAttribute('inert'));
    fedGateStamp(fed);
    showTab('projects');
    openProject('k');
    fedInviteOpen(null);
    FEDINV_MAKE_LIMIT_MS = limitMs;
  }, { fed: FED, limitMs });
  await page.waitForFunction(() => !document.getElementById('fedinv-modal').hidden, null, { timeout: 5000 }).catch(() => {});
  await page.fill('#fedinv-label', 'Dana');
  await page.click('#fedinv-make');   // a real press: the code dialog is offered only right after one
}

async function typeCode(page, waitMs) {
  const up = await page.waitForSelector('#stepup-code-in:not([disabled])', { timeout: 5000 }).then(() => true).catch(() => false);
  if (!up) return false;
  await page.waitForTimeout(waitMs);
  await page.fill('#stepup-code-in', '123456');
  await page.click('#stepup-code-go');
  return true;
}

const sheet = (page) => page.evaluate(() => ({
  code: document.getElementById('fedinv-code').value,
  msg: document.getElementById('fedinv-msg').textContent,
  done: !document.getElementById('fedinv-done').hidden,
  sent: window.__sent,
}));

(async () => {
  let browser;
  try { browser = await chromium.launch({ headless: process.env.HEADED === '0' }); }
  catch (err) { console.error('FAIL  render-stepupwait-9852: could not start a browser. ' + (err && err.message ? err.message.split('\n')[0] : err)); process.exit(1); }
  try {
    // S1: the code takes longer than the sheet's limit.
    {
      const { ctx, page, errs } = await newPage(browser, { ask: true, lateMs: 50 });
      await openSheet(page, 400);
      const asked = await typeCode(page, 1000);
      await page.waitForFunction(() => !document.getElementById('fedinv-done').hidden || /did not hear back/.test(document.getElementById('fedinv-msg').textContent), null, { timeout: 5000 }).catch(() => {});
      const r = await sheet(page);
      chk('S1 the code dialog came up for the refused Make', asked, JSON.stringify(r.sent));
      chk('S1 a code typed after the limit: the invite sent again is shown with its code', r.done && r.code === 'KOSMOS-ABCD-1234' && r.sent.invite === 2, JSON.stringify(r));
      chk('S1 no timed-out sentence over an invite that was made', !TIMED_OUT.test(r.msg), JSON.stringify(r.msg));
      chk('S1 no page error', errs.length === 0, errs.join(' | '));
      await ctx.close();
    }
    // S2: the dialog comes and goes inside the limit; the answer lands after the first limit would have run out.
    {
      const { ctx, page, errs } = await newPage(browser, { ask: true, lateMs: 900 });
      await openSheet(page, 700);
      const asked = await typeCode(page, 50);
      await page.waitForFunction(() => !document.getElementById('fedinv-done').hidden || /did not hear back/.test(document.getElementById('fedinv-msg').textContent), null, { timeout: 5000 }).catch(() => {});
      const r = await sheet(page);
      chk('S2 a quick code, an answer after the first limit: the code is shown, no timed-out sentence',
        asked && r.done && r.code === 'KOSMOS-ABCD-1234' && !TIMED_OUT.test(r.msg), JSON.stringify(r));
      chk('S2 no page error', errs.length === 0, errs.join(' | '));
      await ctx.close();
    }
    // S3: Remove's helper, the same way.
    {
      const { ctx, page, errs } = await newPage(browser, { ask: true, lateMs: 50 });
      await page.mouse.click(640, 40);   // a person's press, as Remove is
      const out = page.evaluate(async () => {
        FED_ACT_LIMIT_MS = 400;
        try {
          const { res, body } = await fedActPost((signal) => fetch('/api/federation/remove', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ project: 'k', edge_id: 'e1' }), signal }));
          return { status: res.status, body };
        } catch (e) { return { threw: e.name }; }
      });
      const asked = await typeCode(page, 1000);
      const r = await out;
      chk('S3 Remove with a code typed after the limit: it went through, no timeout', asked && r.status === 200 && r.body && r.body.ok === true, JSON.stringify(r));
      chk('S3 no page error', errs.length === 0, errs.join(' | '));
      await ctx.close();
    }
    // S4: the limit begins while a dialog is already open.
    {
      const { ctx, page, errs } = await newPage(browser, { ask: true, lateMs: 300 });
      await openSheet(page, 60000);
      const up = await page.waitForSelector('#stepup-code-in:not([disabled])', { timeout: 5000 }).then(() => true).catch(() => false);
      const out = page.evaluate(async () => {
        FED_ACT_LIMIT_MS = 400;
        try {
          const { res, body } = await fedActPost((signal) => fetch('/api/federation/remove', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ project: 'k', edge_id: 'e1' }), signal }));
          return { status: res.status, body };
        } catch (e) { return { threw: e.name }; }
      });
      await page.waitForTimeout(250);
      await page.fill('#stepup-code-in', '123456');
      await page.click('#stepup-code-go');
      const r = await out;
      const sent = await page.evaluate(() => window.__sent);
      chk('S4 a limit begun while the dialog was open: the Remove sent again answers after the first limit, no timeout',
        up && r.status === 200 && r.body && r.body.ok === true && sent.remove === 2, JSON.stringify({ r, sent }));
      chk('S4 no page error', errs.length === 0, errs.join(' | '));
      await ctx.close();
    }
    // S5: after a dialog, the limit still fires.
    {
      const { ctx, page } = await newPage(browser, { ask: true, lateMs: 1500 });
      await openSheet(page, 400);
      const asked = await typeCode(page, 50);
      await page.waitForFunction(() => !document.getElementById('fedinv-done').hidden || /did not hear back/.test(document.getElementById('fedinv-msg').textContent), null, { timeout: 6000 }).catch(() => {});
      const r = await sheet(page);
      chk('S5 after a dialog, an answer later than the restarted limit is still given up on (the timed-out sentence)',
        asked && !r.done && TIMED_OUT.test(r.msg) && r.sent.invite === 2, JSON.stringify(r));
      await ctx.close();
    }
    // S6: the request sent again ends at its own minute.
    {
      const { ctx, page } = await newPage(browser, { ask: true, lateMs: 50, timeoutAgain: true });
      await openSheet(page, 400);
      const asked = await typeCode(page, 50);
      await page.waitForFunction(() => document.getElementById('fedinv-msg').textContent && !/Making/.test(document.getElementById('fedinv-msg').textContent), null, { timeout: 5000 }).catch(() => {});
      const r = await sheet(page);
      chk('S6 the request sent again timed out on its own: the sheet says a code may have been made, not "could not reach"',
        asked && TIMED_OUT.test(r.msg), JSON.stringify(r));
      await ctx.close();
    }
    // S7: fedActPost, the request sent again ends at its own minute.
    {
      const { ctx, page } = await newPage(browser, { ask: true, lateMs: 50, timeoutAgain: true });
      await page.mouse.click(640, 40);
      const out = page.evaluate(async () => {
        try {
          const { res } = await fedActPost((signal) => fetch('/api/federation/remove', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ project: 'k', edge_id: 'e1' }), signal }));
          return { status: res.status };
        } catch (e) { return { threw: e.name }; }
      });
      const asked = await typeCode(page, 50);
      const r = await out;
      chk('S7 Remove whose request sent again timed out on its own is given up on as timed out (AbortError), not unreachable', asked && r.threw === 'AbortError', JSON.stringify(r));
      await ctx.close();
    }
    // CONTROL: no code asked, and the board answers after the limit: still given up on.
    {
      const { ctx, page } = await newPage(browser, { ask: false, lateMs: 1200 });
      await openSheet(page, 400);
      await page.waitForFunction(() => /did not hear back/.test(document.getElementById('fedinv-msg').textContent), null, { timeout: 5000 }).catch(() => {});
      const r = await sheet(page);
      chk('CONTROL with no code asked, a slow board is still given up on (the timed-out sentence)', TIMED_OUT.test(r.msg) && r.sent.start === 0, JSON.stringify(r));
      await ctx.close();
    }
  } finally {
    await browser.close().catch(() => {});
  }
  console.log(fail.length ? 'render-stepupwait-9852: ' + fail.length + ' FAILED' : 'render-stepupwait-9852: ALL PASS');
  process.exit(fail.length ? 1 : 0);
})();
