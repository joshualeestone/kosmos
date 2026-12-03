'use strict';
// Browser-check-scope: page  (kosmos#8728: the second step asked where a remote action was refused)
// Browser-check-surface: stepup-code

/*
 * kosmos#8728: a write refused with remote_step_up and stepUpHere opens the code dialog; a right code repeats the SAME
 * request by itself. The page is a real board; the refusal and the two code routes are answered in the browser (the board is
 * local here, so it would never refuse). The press is a real one, on the account dialog's own Sign in again button.
 *   ASKED    the dialog opens over the account dialog, says what it wants, and its field has the focus and is on top.
 *   WRONG    a wrong code keeps it open and says what came back; nothing is repeated.
 *   RIGHT    a right code closes it and sends the same request again, once, with the same body; the account dialog goes on.
 *   ESCAPE   closes the code dialog only; the account dialog stays, with the refusal's words, which never say sign out.
 *   SPENT    a finished challenge offers a new code, which asks again with `again`.
 *   TEXT     a text-message step says where it was sent and offers a new one.
 *   FIRSTRUN over the first-run cover (the rest of the page inert) the field can be typed in.
 *   NO PRESS a refused write the page made by itself opens nothing.
 *   PHONE    at 375 px it fits inside the screen.
 *   CONTROL  the same 403 without stepUpHere opens nothing.
 *
 *   KOSMOS_URL=http://127.0.0.1:17372 NODE_PATH=~/work/pw-runtime/node_modules node docs/browser-checks/render-stepuphere-8728.js
 */

const { chromium } = require('playwright');
const { touchOn } = require('./lib-phone');   // kosmos#9783: a phone is narrow AND touch

const BASE = (process.env.KOSMOS_URL || 'http://127.0.0.1:16180').replace(/\/+$/, '');
const fail = [];
const say = (ok, label, extra) => { console.log((ok ? 'PASS  ' : 'FAIL  ') + label + (extra ? '  ' + extra : '')); if (!ok) fail.push(label); };
const WORDS = 'From another computer this needs your second step. (check 8728)';

(async () => {
  const browser = await chromium.launch({ headless: process.env.HEADED === '0' || !process.env.HEADED });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    let raised = false, here = true, startRefuse = false, startHold = null, startGo = null, startAnswer = { ok: true, second: 'totp', sentTo: null };
    const starts = [], codes = [], calls = [];
    const json = (route, status, body) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    await page.route('**/api/connect/start', (route) => {
      calls.push(route.request().postData());
      return raised ? json(route, 200, { phase: 'signin-launching' }) : json(route, 403, { code: 'remote_step_up', error: WORDS, ...(here ? { stepUpHere: true } : {}) });
    });
    await page.route('**/api/first-run', async (route) => {
      try { return route.request().method() === 'GET' ? await json(route, 200, { seen: true, connect: { willInstall: false } }) : await route.continue(); } catch { /* the page went away */ }
    });
    await page.route('**/api/remote/step-up/start', async (route) => {
      try {
        if (startHold) await startHold;
        starts.push(JSON.parse(route.request().postData()));
        return startRefuse ? await json(route, 400, { error: 'Too many codes were asked for.', over: false }) : await json(route, 200, startAnswer);
      } catch { /* the page went away */ }
    });
    await page.route('**/api/remote/step-up/verify', (route) => {
      const code = JSON.parse(route.request().postData()).code; codes.push(code);
      if (code === '111111') return json(route, 400, { error: 'That code is not right; 4 tries left.', over: false });
      if (code === '222222') return json(route, 400, { error: 'too many wrong codes; ask for a new one', over: true });
      raised = true;
      return json(route, 200, { ok: true });
    });
    await page.goto(BASE + '/', { waitUntil: 'load' });
    await page.waitForTimeout(1500);
    const box = page.locator('#stepup-code');
    const openAcct = async () => {
      raised = false; calls.length = 0; starts.length = 0; codes.length = 0;
      await page.evaluate(() => { if (!document.getElementById('firstrun').hidden) frClose(); openAcctReauth('/tmp/check-8728', 'her@example.com'); document.getElementById('acct-add').disabled = false; });   // eslint-disable-line no-undef
      await page.locator('#acct-add').click();
    };
    const closeAcct = () => page.evaluate(() => { closeAcctAdd(); });   // eslint-disable-line no-undef

    here = false;
    await openAcct();
    await page.waitForTimeout(600);
    say(calls.length === 1 && !(await box.isVisible()), 'control: a refusal without stepUpHere opens no code dialog', JSON.stringify(calls.length));
    await closeAcct();
    here = true;

    await openAcct();
    await box.waitFor({ state: 'visible', timeout: 4000 }).catch(() => {});
    say(await box.isVisible(), 'asked: the code dialog opens');
    await page.waitForFunction(() => document.activeElement && document.activeElement.id === 'stepup-code-in', null, { timeout: 3000 }).catch(() => {});
    say(await page.evaluate(() => document.activeElement && document.activeElement.id) === 'stepup-code-in', 'asked: the field has the focus');
    say(await page.evaluate(() => getComputedStyle(document.getElementById('stepup-code-msg')).display !== 'none'), 'asked: the empty alert is rendered, so a wrong code is announced');
    say(/authenticator app/.test(await page.locator('#stepup-code-say').textContent()), 'asked: it names the authenticator app');
    const top = await page.evaluate(() => { const b = document.getElementById('stepup-code-in').getBoundingClientRect(); const e = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2); return e && e.id; });
    say(top === 'stepup-code-in', 'asked: the field is the topmost thing where it is drawn, over the account dialog', String(top));
    say(await page.evaluate(() => !document.getElementById('acct-add-modal').hidden), 'asked: the account dialog is still behind it');
    const shot = async (name) => { if (process.env.SHOT_8728) await page.screenshot({ path: process.env.SHOT_8728 + name + '.png' }); };
    await shot('-light');
    await page.emulateMedia({ colorScheme: 'dark' }); await shot('-dark'); await page.emulateMedia({ colorScheme: 'light' });
    const look = await page.evaluate(() => { const c = getComputedStyle(document.getElementById('stepup-code-in')); const k = getComputedStyle(document.documentElement).getPropertyValue('--k-ink').trim();
      const p = document.createElement('i'); p.style.color = k; document.body.appendChild(p); const ink = getComputedStyle(p).color; p.remove(); return { w: c.outlineWidth, c: c.outlineColor, ink }; });
    const ground = await page.evaluate(() => { const bg = (id) => getComputedStyle(document.getElementById(id)).backgroundColor; return [bg('stepup-code-in'), document.getElementById('stepup-code-in').getBoundingClientRect().height]; });
    say(ground[1] >= 30, 'look: the field is a Kosmos field, not a bare one', JSON.stringify(ground));
    say(look.w === '2px' && look.c === look.ink, 'look: the focused field wears the ink ring', JSON.stringify(look));

    await page.locator('#stepup-code-in').fill('111111');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => /4 tries left/.test(document.getElementById('stepup-code-msg').textContent), null, { timeout: 3000 }).catch(() => {});
    await shot('-wrong');
    say(/4 tries left/.test(await page.locator('#stepup-code-msg').textContent()) && await box.isVisible() && calls.length === 1, 'wrong: it says so, stays open, and repeats nothing', String(calls.length));
    await page.locator('#stepup-code-in').fill('123456');
    await page.locator('#stepup-code-go').click();
    await box.waitFor({ state: 'hidden', timeout: 3000 }).catch(() => {});
    await page.waitForTimeout(500);
    say(!(await box.isVisible()) && calls.length === 2 && calls[0] === calls[1], 'right: it closes and the same request goes once more, unchanged', JSON.stringify(calls));
    say(/"reauth":true/.test(calls[1] || ''), 'right: the repeated request is the account\'s own sign-in');
    say(await page.evaluate(() => !document.getElementById('acct-flow').hidden), 'right: the sign-in goes on in the account dialog');
    say(await page.evaluate(() => document.getElementById('stepup-code')) === null, 'right: the dialog, and the code in it, are gone from the page');
    await closeAcct();

    await openAcct();
    await box.waitFor({ state: 'visible', timeout: 4000 }).catch(() => {});
    await page.keyboard.press('Escape');
    await box.waitFor({ state: 'hidden', timeout: 3000 }).catch(() => {});
    await page.waitForTimeout(300);
    const note = await page.locator('#acct-add-note').textContent();
    say(!(await box.isVisible()) && await page.evaluate(() => !document.getElementById('acct-add-modal').hidden), 'escape: closes the code dialog only');
    say(note === WORDS && calls.length === 1, 'escape: the account dialog says the refusal and nothing was repeated', note);
    await closeAcct();

    await openAcct();
    await box.waitFor({ state: 'visible', timeout: 4000 }).catch(() => {});
    await page.locator('#stepup-code-in').fill('222222');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => !document.getElementById('stepup-code-again').hidden, null, { timeout: 3000 }).catch(() => {});
    say(await page.locator('#stepup-code-again').isVisible() && await page.locator('#stepup-code-in').isDisabled(), 'spent: a finished challenge offers a new code');
    await page.locator('#stepup-code-again').click();
    await page.waitForFunction(() => { const i = document.getElementById('stepup-code-in'); return i && !i.disabled; }, null, { timeout: 3000 }).catch(() => {});
    say(starts.length === 2 && starts[1].again === true && await page.locator('#stepup-code-in').isEnabled(), 'spent: the new one is asked for', JSON.stringify(starts));
    await page.locator('#stepup-code-no').click();
    await closeAcct();

    startAnswer = { ok: true, second: 'sms', sentTo: '••• 4567' };
    await openAcct();
    await box.waitFor({ state: 'visible', timeout: 4000 }).catch(() => {});
    await page.waitForFunction(() => /4567/.test(document.getElementById('stepup-code-say').textContent), null, { timeout: 3000 }).catch(() => {});
    say(/texted to .*4567/.test(await page.locator('#stepup-code-say').textContent()) && await page.locator('#stepup-code-again').isVisible(), 'text: it says where the text went and offers a new one');
    await shot('-text');
    const phoneTouchOff = await touchOn(page);   // kosmos#9783: a phone is narrow AND touch since #9608
    await page.setViewportSize({ width: 375, height: 700 });
    await shot('-phone');
    const tall = await page.evaluate(() => ['in', 'go', 'again', 'no'].map((id) => document.getElementById('stepup-code-' + id).getBoundingClientRect().height));
    say(tall.every((h) => h >= 44) && await page.evaluate(() => getComputedStyle(document.getElementById('stepup-code-in')).fontSize) === '16px', 'phone: 44px targets and a 16px field', JSON.stringify(tall));
    const b = await box.boundingBox();
    say(!!b && b.x >= 8 && b.x + b.width <= 367 && b.y >= 0 && b.y + b.height <= 700, 'phone: it fits inside the screen', JSON.stringify(b));
    await phoneTouchOff();
    await page.setViewportSize({ width: 1280, height: 800 });
    // A refused new code leaves the one already texted usable.
    startRefuse = true;
    await page.locator('#stepup-code-again').click();
    await page.waitForFunction(() => /asked for/.test(document.getElementById('stepup-code-msg').textContent), null, { timeout: 3000 }).catch(() => {});
    say(await page.locator('#stepup-code-in').isEnabled() && await page.locator('#stepup-code-go').isEnabled() && /4567/.test(await page.locator('#stepup-code-say').textContent()), 'text: a new one that is refused leaves the first usable, and says so');
    startRefuse = false;
    await page.locator('#stepup-code-no').click();
    await closeAcct();

    // FIRST RUN: the cover makes everything else on the page inert. The press is the keyboard's, on a button put there.
    startAnswer = { ok: true, second: 'totp', sentTo: null };
    await page.evaluate(() => {
      frOpen();   // eslint-disable-line no-undef
      const t = document.createElement('button');
      t.className = 'check-8728'; t.textContent = 'press';
      t.onclick = () => { fetch('/api/connect/start', { method: 'POST', body: '{}' }); };
      document.getElementById('firstrun').appendChild(t);
      t.focus();
    });
    // First run focuses its own heading a moment after it opens, so the press waits until the button really has the focus.
    await page.waitForTimeout(500);
    await page.evaluate(() => document.querySelector('.check-8728').focus());
    say(await page.evaluate(() => document.activeElement.className) === 'check-8728', 'first run: precondition, the pressed button has the focus');
    await page.keyboard.press('Enter');
    await box.waitFor({ state: 'visible', timeout: 4000 }).catch(() => {});
    await page.waitForFunction(() => { const i = document.getElementById('stepup-code-in'); return i && !i.disabled; }, null, { timeout: 3000 }).catch(() => {});
    await page.keyboard.type('98');
    say(await page.evaluate(() => (document.getElementById('stepup-code-in') || {}).value) === '98', 'first run: the field takes what is typed, over the cover', await page.evaluate(() => document.activeElement && document.activeElement.id));
    await page.keyboard.press('Escape');
    await page.evaluate(() => { document.querySelector('.check-8728').remove(); frClose(); });   // eslint-disable-line no-undef

    // ASKING: Escape while the code is still being asked for (the field is off, so nothing inside has the focus) closes the
    // code dialog only. And after Not now a batch is not asked again for its next write.
    startHold = new Promise((go) => { startGo = go; });
    await openAcct();
    await box.waitFor({ state: 'visible', timeout: 4000 }).catch(() => {});
    await page.waitForTimeout(200);
    const lost = await page.evaluate(() => document.getElementById('stepup-code-in').disabled);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
    say(lost && !(await box.isVisible()) && await page.evaluate(() => !document.getElementById('acct-add-modal').hidden), 'asking: Escape closes the code dialog only', String(lost));
    startGo(); startHold = null;
    const next = page.evaluate(() => Promise.race([fetch('/api/connect/start', { method: 'POST', body: '{}' }).then((x) => x.status), new Promise((x) => setTimeout(() => x('asked'), 1500))]));
    say(await next === 403, 'asking: after Not now the next write of a batch is not asked for', String(await next));
    await closeAcct();

    // A browser that fails to open it once answers the refusal, and asks again at the next press.
    await page.evaluate(() => { const real = HTMLDialogElement.prototype.showModal; HTMLDialogElement.prototype.showModal = function () { HTMLDialogElement.prototype.showModal = real; throw new Error('check 8728'); }; });
    await openAcct();
    await page.waitForTimeout(600);
    say(calls.length === 1 && await box.count() === 0, 'failed open: the refusal stands and nothing is left on the page', String(calls.length));
    await closeAcct();
    await openAcct();
    await box.waitFor({ state: 'visible', timeout: 4000 }).catch(() => {});
    say(await box.isVisible(), 'failed open: the next press asks again');
    await page.locator('#stepup-code-no').click();
    await closeAcct();
    // Not over the update screen.
    await page.evaluate(() => { const d = document.createElement('div'); d.className = 'upd-back'; d.style.pointerEvents = 'none'; document.body.appendChild(d); });
    await page.evaluate(() => { openAcctReauth('/tmp/check-8728', 'her@example.com'); document.getElementById('acct-add').disabled = false; });   // eslint-disable-line no-undef
    await page.locator('#acct-add').click({ force: true });
    await page.waitForTimeout(600);
    say(await box.count() === 0, 'under the update screen: it does not open');
    await page.evaluate(() => document.querySelector('.upd-back').remove());
    await closeAcct();

    // NO PRESS: a new page nobody has touched; the write is the page's own.
    const quiet = await browser.newPage();
    await quiet.route('**/api/connect/start', (route) => json(route, 403, { code: 'remote_step_up', error: WORDS, stepUpHere: true }));
    // Made by a timer set before the page's own script: Playwright's evaluate itself counts as a press.
    await quiet.addInitScript(() => { setTimeout(() => {
      window.check8728Active = navigator.userActivation && navigator.userActivation.isActive;
      fetch('/api/connect/start', { method: 'POST', body: '{}' }).then((r) => { window.check8728 = r.status; });
    }, 1500); });
    await quiet.goto(BASE + '/', { waitUntil: 'load' });
    await quiet.waitForTimeout(4000);
    const [status, active] = await quiet.evaluate(() => [window.check8728 || 'waiting', window.check8728Active]);
    say(active === false, 'no press: precondition, nothing was pressed', String(active));
    say(status === 403 && !(await quiet.locator('#stepup-code').isVisible()), 'no press: a write the page made by itself opens nothing and gets its refusal', String(status));
  } catch (e) { say(false, 'the check ran to its end', String((e && e.message) || e).split('\n')[0]); } finally { await browser.close(); }
  console.log(fail.length ? 'FAIL render-stepuphere-8728 (' + fail.length + ')' : 'PASS render-stepuphere-8728');
  process.exit(fail.length ? 1 : 0);
})();
