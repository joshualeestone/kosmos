// Browser-check-surface: acct-code acct-flow acct-flow-spin acct-flow-say acct-cancel acct-add
'use strict';
/**
 * kosmos#11265 (Josh 12-16), two things in the "Sign in again" box that Refresh login opens:
 *   1. While Claude finishes the sign-in, "Finishing..." has the board's spinner beside it, painted (a real box) and
 *      only on that step: not while the box waits on the person for a code.
 *   2. Every Sign in again starts with an empty code field. Josh refreshed one account, then a second, and the second
 *      box opened holding the first sign-in's code. The field is emptied when the box opens, when it closes, when a
 *      sign-in is stopped and when a sign-in ends.
 *
 * Hermetic: boots its own sandboxed board and stubs the sign-in routes (start, the poll, cancel) with page.route, so no
 * Claude sign-in runs. The box is opened through openAcctReauth, the function Refresh login calls, with made-up
 * addresses. Each "empty" arm first asserts the field really held the code (the control), so none passes vacuously;
 * without the fix the empty-field arms read the old code.
 *
 * SHOTS=<folder> saves a picture of the box on the Finishing step and on the second account's code step.
 *
 *   NODE_PATH=~/work/pw-runtime/node_modules HEADED=0 node docs/browser-checks/render-signin-again-11265.js
 */
require('./lib-sandbox-home.js'); // never read the host Mac's real accounts
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-signin11265-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
process.env.AGENT_WORKFORCE_WORKERS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-signin11265-workers-'));
process.env.AGENT_WORKFORCE_PROJECTS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-signin11265-projects-'));
process.env.AGENT_WORKFORCE_LAUNCH = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-signin11265-launch-'));
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_CONFIG_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-signin11265-config-'));
process.env.AGENT_WORKFORCE_TMUX_BIN = '/bin/echo';
process.env.AGENT_WORKFORCE_RELEASE_BASE = 'http://127.0.0.1:9/dist'; // never the real update server

const { chromium } = require('playwright');
const fleet = require('../../test-support/fleet');
const srv = require('../../server.js');

const SHOTS = process.env.SHOTS || '';
const HOLD_SETTLE_MS = 1500;   // after holding polls: lets a poll answered just before the hold reach the page before Stop
const fail = [];
function chk(ok, label, extra) {
  console.log((ok ? 'PASS  ' : 'FAIL  ') + label + (extra ? '  ' + extra : ''));
  if (!ok) fail.push(label);
}

(async () => {
  fleet.install([]);
  const server = await srv.start(0);
  const URL = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ headless: process.env.HEADED !== '1' });
  try {
    const r = await fetch(URL + '/api/first-run/complete', { method: 'POST' });
    chk(r.ok, 'first run is completed on the sandboxed board');
    const p = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
    const errors = [];
    p.on('pageerror', (e) => errors.push(String(e.message)));

    /* The engine the page talks to, stubbed: `phase` is what the next poll reads; a start moves it to `startsInto`
       when the request arrives, as the real engine does. */
    let phase = 'idle';
    let startsInto = 'idle';
    let cancelEnds = true;      // false: the stop is accepted but the next polls still read the live step
    let cancelFails = false;    // true: the stop request never reaches Kosmos
    let cancelRefused = false;  // true: another Kosmos window owns the sign-in, so the engine answers with its live phase
    let cancelErrors = false;   // true: the engine stops the sign-in but answers 500 (it failed tidying up)
    let pollsHeld = false;      // true: polls answer 503, which the page treats as a missed poll (no verdict)
    let staleNext = null;       // set to a function: the next poll's answer is held, with the phase it read, until released
    await p.route('**/api/connect/start', (route) => { phase = startsInto; route.fulfill({ json: { ok: true } }); });
    await p.route('**/api/connect/cancel', (route) => {
      if (cancelFails) return route.abort();
      if (cancelRefused) return route.fulfill({ json: { phase } });
      if (cancelErrors) { phase = 'idle'; return route.fulfill({ status: 500, json: { error: 'could not tidy up' } }); }
      if (cancelEnds) phase = 'idle';
      return route.fulfill({ json: { phase: 'idle' } });   // the engine's own answer to a stop
    });
    await p.route(/\/api\/connect(\?.*)?$/, (route) => {
      if (staleNext) { const take = staleNext; staleNext = null; return take(route, phase); }
      return pollsHeld
        ? route.fulfill({ status: 503, json: { error: 'held by the check' } })
        : route.fulfill({ json: { phase } });
    });
    await p.route('**/api/first-run', async (route) => {
      try {
        const res = await route.fetch();
        const body = await res.json().catch(() => ({}));
        await route.fulfill({ json: Object.assign({}, body, { connect: Object.assign({}, body.connect || {}, { willInstall: false }) }) });
      } catch { await route.abort().catch(() => {}); }
    });

    await p.goto(URL + '/?tab=settings', { waitUntil: 'load' });
    await p.waitForTimeout(500);
    await p.evaluate(() => { try { settingsGo('accounts'); } catch (e) { const s = document.querySelector('[data-go="accounts"]'); if (s) s.click(); } });
    await p.waitForTimeout(500);

    // Counts the poll bodies the page reads (arms 3a4 and 3a6 wait on it). It stays for the rest of the run and
    // returns what the page's own json() returns.
    await p.evaluate(() => {
      window.__aw11265reads = 0;
      const json = Response.prototype.json;
      Response.prototype.json = function () {
        const isPoll = /\/api\/connect(\?.*)?$/.test(this.url) && this.ok;
        return json.call(this).then((v) => { if (isPoll) window.__aw11265reads += 1; return v; });
      };
    });
    const codeVal = () => p.inputValue('#acct-code');
    const spinState = () => p.evaluate(() => {
      const s = document.getElementById('acct-flow-spin');
      const b = s && s.getBoundingClientRect();
      return { hidden: !s || s.hidden, w: b ? Math.round(b.width) : 0, h: b ? Math.round(b.height) : 0,
        sweeps: !!(s && s.classList.contains('spin-sweep')), say: document.getElementById('acct-flow-say').textContent };
    });
    async function openFor(dir, email) {
      await p.evaluate(([d, e]) => openAcctReauth(d, e), [dir, email]);
      await p.waitForTimeout(300);
    }
    async function startToCode() {
      phase = 'idle'; startsInto = 'signin-awaiting-code';
      if (await p.isVisible('#acct-claude-pick-sub').catch(() => false)) { await p.click('#acct-claude-pick-sub'); await p.waitForTimeout(200); }
      await p.click('#acct-add');
      return p.waitForSelector('#acct-code', { state: 'visible', timeout: 15000 }).then(() => true, () => false);
    }
    const flowGone = () => p.waitForFunction(() => document.getElementById('acct-flow').hidden, null, { timeout: 15000 }).then(() => true, () => false);
    const shot = async (name) => { if (SHOTS) await p.locator('#acct-add-dialog').screenshot({ path: path.join(SHOTS, name) }); };

    // Arm 1: the first account. Its code goes in, then Claude finishes: the spinner shows only on that step.
    await openFor('/sandbox/accounts/ada', 'ada@example.com');
    chk(await p.textContent('#acct-add-t') === 'Sign in again', 'arm 1: the box opened as Sign in again');
    chk(await startToCode(), 'arm 1: the code field shows while the sign-in waits for a code');
    const s0 = await spinState();
    chk(await p.locator('#acct-flow-spin').count() === 1, 'arm 1 control: the spinner is in the box');
    chk(s0.hidden, 'arm 1: no spinner while the box waits on the person for a code', JSON.stringify(s0));
    await p.fill('#acct-code', '123456');
    chk(await codeVal() === '123456', 'arm 1 control: the field holds the code');
    phase = 'signin-completing';
    const spun = await p.waitForFunction(() => { const s = document.getElementById('acct-flow-spin'); return s && !s.hidden; }, null, { timeout: 15000 }).then(() => true, () => false);
    const s1 = await spinState();
    chk(spun && s1.w > 0 && s1.h > 0 && s1.sweeps, 'arm 1: on Finishing the board spinner shows, painted', JSON.stringify(s1));
    chk(/Finishing/.test(s1.say), 'arm 1: beside the Finishing line', JSON.stringify(s1.say));
    const moving = await p.evaluate(() => { const i = document.querySelector('#acct-flow-spin i'); return i ? getComputedStyle(i, '::before').animationName : null; });
    chk(!!moving && moving !== 'none', 'arm 1: and it is animated (it moves)', JSON.stringify(moving));
    await shot('11265-finishing.png');
    phase = 'connected';
    chk(await flowGone(), 'arm 1: the connected poll puts the sign-in panel away');
    chk((await spinState()).hidden, 'arm 1: and the spinner goes with it');
    chk(await codeVal() === '', 'arm 1: the ended sign-in leaves no code behind', JSON.stringify(await codeVal()));
    await p.click('#acct-success-close').catch(() => {});
    await p.waitForTimeout(300);

    // Arm 2: Josh's case. A code goes in for one account, then Sign in again opens for a second account.
    await openFor('/sandbox/accounts/ada', 'ada@example.com');
    chk(await startToCode(), 'arm 2: another sign-in for the first account reaches the code step');
    await p.fill('#acct-code', '654321');
    chk(await codeVal() === '654321', 'arm 2 control: the field holds the first account\'s code');
    await p.click('#acct-add-close');
    await p.waitForTimeout(300);
    chk(await codeVal() === '', 'arm 2: closing the box empties the code field', JSON.stringify(await codeVal()));
    phase = 'idle';
    chk(await flowGone(), 'arm 2: the first sign-in ends (the poll reads idle)');
    const sayBefore = await p.textContent('#acct-flow-say');
    chk(sayBefore.length > 0, 'arm 2 control: the first sign-in\'s line is still in the hidden panel', JSON.stringify(sayBefore));
    await openFor('/sandbox/accounts/bea', 'bea@example.com');
    chk(/bea@example\.com/.test(await p.textContent('#acct-add-in')), 'arm 2: the box is for the second account');
    chk(await p.textContent('#acct-flow-say') === '', 'arm 2: opening it clears the first sign-in\'s line', JSON.stringify(await p.textContent('#acct-flow-say')));
    chk(await codeVal() === '', 'arm 2: the second account\'s box opens with an empty code field', JSON.stringify(await codeVal()));
    chk(await startToCode(), 'arm 2: the second account reaches its own code step');
    chk(await codeVal() === '', 'arm 2: and its code field is empty there', JSON.stringify(await codeVal()));
    await shot('11265-second-account.png');

    // Arm 3a: a Stop that never reaches Kosmos leaves the sign-in waiting, and keeps the person's code.
    await p.fill('#acct-code', '888888');
    cancelFails = true;
    await p.click('#acct-cancel');
    const failSaid = await p.waitForFunction(() => /could not reach Kosmos to stop it/.test(document.getElementById('acct-add-note').textContent), null, { timeout: 15000 }).then(() => true, () => false);
    chk(failSaid, 'arm 3a: a Stop that fails says the sign-in is still waiting');
    await p.waitForTimeout(1500);   // past the next poll, which repaints the still-live code step
    chk(await p.isVisible('#acct-code'), 'arm 3a: the code step is still showing');
    chk(await codeVal() === '888888', 'arm 3a: and the code is still in the field', JSON.stringify(await codeVal()));
    cancelFails = false;

    // Arm 3a2: the engine refuses (another Kosmos window owns the sign-in, so it answers with the live phase): that is
    // said, not "Stopped", and the code stays.
    cancelRefused = true;
    await p.click('#acct-cancel');
    const refusedSaid = await p.waitForFunction(() => /another Kosmos window/.test(document.getElementById('acct-add-note').textContent), null, { timeout: 15000 }).then(() => true, () => false);
    chk(refusedSaid, 'arm 3a2: a refused Stop says where the sign-in is running', JSON.stringify(await p.textContent('#acct-add-note')));
    chk(!/^Stopped/.test(await p.textContent('#acct-add-note')), 'arm 3a2: and does not say Stopped');
    chk(await codeVal() === '888888', 'arm 3a2: and the code is still in the field', JSON.stringify(await codeVal()));
    cancelRefused = false;

    // Arm 3a3: the engine stops the sign-in but answers with an error. The box claims nothing it cannot know (not
    // "still waiting"), and the poll then shows the sign-in has ended, which empties the field.
    // kosmos#11265: polls are held from just before Stop until the error answer's words have been read. Otherwise a poll
    // that reads the ended sign-in first rightly turns the line into Stopped before it is read (the 0.8.67 re-cut red),
    // and a poll answered before the hold with the live step, landing after Stop, can clear the line (the settle wait).
    // Arm 3a4 covers the page's own guard against such a pre-Stop answer; this hold keeps 3a3 about the error answer alone.
    cancelErrors = true;
    pollsHeld = true;
    await p.waitForTimeout(HOLD_SETTLE_MS);
    await p.click('#acct-cancel');
    const unsureSaid = await p.waitForFunction(() => /could not confirm/.test(document.getElementById('acct-add-note').textContent), null, { timeout: 15000 }).then(() => true, () => false);
    chk(unsureSaid, 'arm 3a3: an error answer says Kosmos could not confirm it', JSON.stringify(await p.textContent('#acct-add-note')));
    chk(!/still waiting/.test(await p.textContent('#acct-add-note')), 'arm 3a3: and does not say the sign-in is still waiting');
    pollsHeld = false;
    chk(await flowGone(), 'arm 3a3: the next poll shows the sign-in ended');
    chk(await codeVal() === '', 'arm 3a3: and the ended sign-in empties the field', JSON.stringify(await codeVal()));
    const settled = await p.waitForFunction(() => /^Stopped/.test(document.getElementById('acct-add-note').textContent), null, { timeout: 15000 }).then(() => true, () => false);
    chk(settled, 'arm 3a3: and once the poll shows it ended, the note says Stopped', JSON.stringify(await p.textContent('#acct-add-note')));
    cancelErrors = false;

    // Arm 3a4: a poll answered with the live step BEFORE the Stop is read only after the error answer. The page must
    // drop it: read as current, it cleared the could-not-confirm line, and the ended poll after it then had no line to
    // turn into Stopped, so the note went blank (the 12-18 "empty note" failures). The order is forced here, not raced.
    chk(await startToCode(), 'arm 3a4 setup: a new sign-in reaches the code step');
    await p.fill('#acct-code', '555555');
    let releaseStale = null;
    const captured = new Promise((ok) => {
      staleNext = (route, readPhase) => { releaseStale = () => route.fulfill({ json: { phase: readPhase } }); ok(readPhase); };
    });
    const staleRead = await Promise.race([captured, new Promise((ok) => setTimeout(() => ok(null), 5000))]);
    staleNext = null;
    chk(staleRead === 'signin-awaiting-code', 'arm 3a4 control: a poll read the live code step before Stop', JSON.stringify(staleRead));
    pollsHeld = true;
    await p.waitForTimeout(HOLD_SETTLE_MS);
    cancelErrors = true;
    await p.click('#acct-cancel');
    const unsure4 = await p.waitForFunction(() => /could not confirm/.test(document.getElementById('acct-add-note').textContent), null, { timeout: 15000 }).then(() => true, () => false);
    chk(unsure4, 'arm 3a4: the error answer says Kosmos could not confirm it', JSON.stringify(await p.textContent('#acct-add-note')));
    // Count the bodies the page reads, so the next line is read after the held answer was handed to the page's poll
    // (which decides on it in the same turn), not after a guessed wait.
    const readsBefore = await p.evaluate(() => {
      return window.__aw11265reads;
    });
    if (releaseStale) await releaseStale();
    const staleRead4 = await p.waitForFunction((n) => window.__aw11265reads > n, readsBefore, { timeout: 15000 }).then(() => true, () => false);
    chk(staleRead4, 'arm 3a4 control: the page read the held pre-Stop answer');
    await p.evaluate(() => new Promise((ok) => setTimeout(ok, 0)));
    chk(/could not confirm/.test(await p.textContent('#acct-add-note')), 'arm 3a4: the pre-Stop answer does not clear that line', JSON.stringify(await p.textContent('#acct-add-note')));
    pollsHeld = false;
    const settled4 = await p.waitForFunction(() => /^Stopped/.test(document.getElementById('acct-add-note').textContent), null, { timeout: 15000 }).then(() => true, () => false);
    chk(settled4, 'arm 3a4: and the ended poll then says Stopped', JSON.stringify(await p.textContent('#acct-add-note')));
    chk(await codeVal() === '', 'arm 3a4: and the field is empty', JSON.stringify(await codeVal()));
    cancelErrors = false;

    // Arm 3a5: after a Stop the guard keeps a late connected answer. A sign-in that finished in the same moment the
    // person pressed Stop answers connected, and that answer still lands: Connected, not a blank or a false Stopped.
    // The stub answers the Stop with idle first and only then lets the held connected answer in: the order in which
    // the person would see it when the sign-in finished as the Stop landed.
    chk(await startToCode(), 'arm 3a5 setup: a new sign-in reaches the code step');
    let releaseDone = null;
    const captured5 = new Promise((ok) => {
      staleNext = (route) => { releaseDone = () => route.fulfill({ json: { phase: 'connected' } }); ok(true); };
    });
    const held5 = await Promise.race([captured5, new Promise((ok) => setTimeout(() => ok(false), 5000))]);
    staleNext = null;
    chk(held5, 'arm 3a5 control: a poll was held before Stop');
    pollsHeld = true;
    await p.waitForTimeout(HOLD_SETTLE_MS);
    await p.click('#acct-cancel');
    const stopped5 = await p.waitForFunction(() => /^Stopped/.test(document.getElementById('acct-add-note').textContent), null, { timeout: 15000 }).then(() => true, () => false);
    chk(stopped5, 'arm 3a5 control: the Stop was answered first', JSON.stringify(await p.textContent('#acct-add-note')));
    const read5 = p.waitForResponse((res) => /\/api\/connect(\?.*)?$/.test(res.url()) && res.status() === 200, { timeout: 15000 }).then(() => true, () => false);
    if (releaseDone) await releaseDone();
    chk(await read5, 'arm 3a5 control: the held answer reached the page');
    const connected5 = await p.waitForFunction(() => /Connected/.test(document.getElementById('acct-add-note').textContent), null, { timeout: 15000 }).then(() => true, () => false);
    chk(connected5, 'arm 3a5: a pre-Stop connected answer still says Connected', JSON.stringify(await p.textContent('#acct-add-note')));
    await p.click('#acct-success-close', { timeout: 2000 }).catch(() => {});
    await p.waitForTimeout(300);
    pollsHeld = false;
    await openFor('/sandbox/accounts/bea', 'bea@example.com');

    // Arm 3a6 (kosmos#11529): Stop is refused (another Kosmos window owns the live sign-in), and an idle answer asked
    // for before the Stop comes back after it. The live sign-in keeps its panel and its poll.
    chk(await startToCode(), 'arm 3a6 setup: a new sign-in reaches the code step');
    let releaseIdle = null;
    const captured6 = new Promise((ok) => {
      staleNext = (route) => { releaseIdle = () => route.fulfill({ json: { phase: 'idle' } }); ok(true); };
    });
    const held6 = await Promise.race([captured6, new Promise((ok) => setTimeout(() => ok(false), 5000))]);
    staleNext = null;
    chk(held6, 'arm 3a6 control: a poll was held before Stop');
    pollsHeld = true;
    await p.waitForTimeout(HOLD_SETTLE_MS);
    cancelRefused = true;
    await p.click('#acct-cancel');
    const refused6 = await p.waitForFunction(() => /another Kosmos window/.test(document.getElementById('acct-add-note').textContent), null, { timeout: 15000 }).then(() => true, () => false);
    chk(refused6, 'arm 3a6 control: the Stop was refused', JSON.stringify(await p.textContent('#acct-add-note')));
    const reads6 = await p.evaluate(() => window.__aw11265reads);
    if (releaseIdle) await releaseIdle();
    const read6 = await p.waitForFunction((n) => window.__aw11265reads > n, reads6, { timeout: 15000 }).then(() => true, () => false);
    chk(read6, 'arm 3a6 control: the page read the held idle answer');
    await p.evaluate(() => new Promise((ok) => setTimeout(ok, 0)));
    chk(await p.isVisible('#acct-code'), 'arm 3a6: the live sign-in keeps its code step');
    chk(!(await p.evaluate(() => document.getElementById('acct-flow').hidden)), 'arm 3a6: and its panel');
    cancelRefused = false;
    pollsHeld = false;
    await p.waitForTimeout(HOLD_SETTLE_MS);
    phase = 'idle';
    chk(await flowGone(), 'arm 3a6: the live sign-in is still polled (a later idle answer ends it)');
    chk(await startToCode(), 'arm 3b setup: a new sign-in reaches the code step');

    // Arm 3b: Stop this sign-in empties the field itself, as soon as the stop is accepted. The polls still read the live
    // code step here, so the ended branch (which also empties it) cannot be what passes this arm.
    await p.fill('#acct-code', '777777');
    chk(await codeVal() === '777777', 'arm 3b control: the field holds a code');
    cancelEnds = false;
    const stopped = p.waitForResponse((res) => res.url().includes('/api/connect/cancel'), { timeout: 15000 }).then(() => true, () => false);
    await p.click('#acct-cancel');
    chk(await stopped, 'arm 3b: the stop was answered');
    await p.waitForTimeout(300);
    chk(await p.isVisible('#acct-flow'), 'arm 3b: the sign-in panel has not been put away yet');
    chk(await codeVal() === '', 'arm 3b: Stop itself empties the code field', JSON.stringify(await codeVal()));
    cancelEnds = true;
    phase = 'idle';
    chk(await flowGone(), 'arm 3b: once the engine reads idle, the panel goes');

    // Arm 4: Sign in again opens while the field holds a leftover code (put there directly, as any leftover would be).
    await p.click('#acct-add-close');
    await p.waitForTimeout(300);
    await p.evaluate(() => { document.getElementById('acct-code').value = '424242'; });
    chk(await codeVal() === '424242', 'arm 4 control: the field holds a leftover code');
    await openFor('/sandbox/accounts/cy', 'cy@example.com');
    chk(await codeVal() === '', 'arm 4: opening Sign in again empties a leftover code', JSON.stringify(await codeVal()));

    // Arm 5: every other way into the box empties a leftover code too: Add a provider, and the OpenAI and Grok
    // Sign in again.
    for (const [label, open] of [
      ['Add a provider', () => openAcctAdd()],
      ['OpenAI Sign in again', () => openAcctReauthOpenai('/sandbox/accounts/openai-ada', 'ada@example.com')],
      ['Grok Sign in again', () => openAcctReauthGrok('/sandbox/accounts/grok-ada', 'ada@example.com')],
    ]) {
      await p.click('#acct-add-close');
      await p.waitForTimeout(200);
      await p.evaluate(() => { document.getElementById('acct-code').value = '515151'; });
      chk(await codeVal() === '515151', 'arm 5 control (' + label + '): the field holds a leftover code');
      await p.evaluate(open);
      await p.waitForTimeout(300);
      chk(!(await p.isHidden('#acct-add-modal')), 'arm 5 (' + label + '): the box opened');
      chk(await codeVal() === '', 'arm 5 (' + label + '): and the leftover code is gone', JSON.stringify(await codeVal()));
    }

    // Arm 6: the plan's decision, pinned. Closing and reopening the box while a sign-in is still on its code step
    // empties a typed code (a code is for one sign-in, and the box cannot tell an accident from a goodbye), but the
    // live step's words stay, since the poll repaints them only when the step changes.
    await p.click('#acct-add-close');
    await p.waitForTimeout(200);
    await openFor('/sandbox/accounts/ada', 'ada@example.com');
    chk(await startToCode(), 'arm 6 setup: a sign-in is live on its code step');
    await p.fill('#acct-code', '626262');
    chk(await codeVal() === '626262', 'arm 6 control: the person typed a code');
    const liveSay = await p.textContent('#acct-flow-say');
    chk(liveSay.length > 0, 'arm 6 control: the live step has words', JSON.stringify(liveSay));
    await p.click('#acct-add-close');
    await p.waitForTimeout(200);
    await openFor('/sandbox/accounts/ada', 'ada@example.com');
    await p.waitForTimeout(1500);   // past a poll: it must not repaint the field
    chk(await codeVal() === '', 'arm 6: reopening on a live sign-in empties the typed code (the plan decision)', JSON.stringify(await codeVal()));
    chk(await p.textContent('#acct-flow-say') === liveSay, 'arm 6: and the live step keeps its words', JSON.stringify(await p.textContent('#acct-flow-say')));
    const focused = await p.evaluate(() => document.activeElement && document.activeElement.id);
    chk(focused === 'acct-code', 'arm 6: and focus is on the code field, not the disabled Start', JSON.stringify(focused));

    chk(errors.length === 0, 'no page errors', errors.join(' | '));
  } finally {
    await browser.close();
    server.close();
    for (const d of [SANDBOX, process.env.AGENT_WORKFORCE_WORKERS, process.env.AGENT_WORKFORCE_PROJECTS, process.env.AGENT_WORKFORCE_LAUNCH, process.env.AGENT_WORKFORCE_CONFIG_ROOT]) {
      try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* best effort */ }
    }
  }
  console.log(fail.length ? `render-signin-again-11265: ${fail.length} FAILED` : 'render-signin-again-11265: 0 FAILED');
  process.exit(fail.length ? 1 : 0);
})().catch((e) => { console.error('FAIL  render-signin-again-11265: ' + (e && e.stack || e)); process.exit(2); });
