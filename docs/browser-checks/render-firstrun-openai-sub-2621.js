'use strict';

/**
 * kosmos#2621 (Josh, 2026-09-09): the first-run INSTALL flow offers the same
 * "Sign in with ChatGPT" subscription choice Settings does, not API-key-only.
 *
 * 🛑 WHY A BROWSER, AND WHY THIS IS THE #1720 GUARD FOR THE CHANGE. Before this,
 * the first-run OpenAI step revealed the key form directly (frOpenaiShowKey); a
 * render check that verified the key form renders would pass while the whole
 * subscription OPTION was missing -- a parity gap is invisible to a "does it
 * render" check. This drives the real first-run flow and asserts the OPTION is
 * present and both branches work: the picker offers Sign-in-with-ChatGPT AND an
 * API key; choosing the key reveals #fr-openai-flow; choosing the subscription
 * reveals #fr-openai-sub-step; and a stubbed subscription start -> connected
 * paints the SAME gold box the key path uses, reading "ChatGPT is connected" (kosmos#10831:
 * a ChatGPT sign-in names ChatGPT, a key names OpenAI) (a subscription carries no keyTail, so "This computer is signed in." with no
 * key suffix), with the connect button flipped and the flow cleared.
 *
 * Hermetic: loads web/index.html over file://, no board. Reds on origin/main,
 * where first-run has no #fr-openai-pick / #fr-openai-sub-step at all.
 *
 * Run:
 *   NODE_PATH="$HOME/work/pw-runtime/node_modules" node docs/browser-checks/render-firstrun-openai-sub-2621.js
 *
 * ⚠️ HEADED by default, matching its neighbours. HEADED=0 on a machine with no
 * console session; the verdicts are the same (computed DOM, not pixels).
 */

const nodePath = require('node:path');

let chromium;
try { ({ chromium } = require('playwright')); }
catch {
  console.log('render-firstrun-openai-sub-2621: playwright is not on NODE_PATH - SKIPPED, not passed.');
  process.exit(0);
}

const PAGE = nodePath.join(__dirname, '..', '..', 'web', 'index.html');

(async () => {
  let browser;
  try { browser = await chromium.launch({ headless: process.env.HEADED === '0' }); }
  catch (err) {
    console.error('FAIL  render-firstrun-openai-sub-2621: could not start a browser'
      + (process.env.HEADED === '0' ? '.' : ' (headed; try HEADED=0).'));
    console.error('  ' + (err && err.message ? err.message.split('\n')[0] : err));
    process.exit(1);
  }
  const page = await browser.newPage({ viewport: { width: 900, height: 1000 } });
  await page.goto('file://' + PAGE);

  const r = await page.evaluate(async () => {
    const vis = (id) => { const e = document.getElementById(id); return !!e && !e.hidden; };
    const out = {};
    document.getElementById('firstrun').hidden = false;
    // The OpenAI connect step is fr-pane-5; the real flow only reaches this picker on
    // step 5, and the sub poll's step-guard reads FR_STEP, which only frGo() sets (it
    // is a lexical `let`). frGo(5) navigates there (its cold-read paints degrade
    // harmlessly under file://'s failing fetch); the picker is then revealed as the
    // runner-present hand-off does.
    if (typeof frGo !== 'function' || typeof frOpenaiShowPick !== 'function') return { error: 'frGo / frOpenaiShowPick missing (first-run picker was not ported)' };
    frGo(5);
    frOpenaiShowPick();
    out.pickShown = vis('fr-openai-pick');
    out.hasSubBtn = !!document.getElementById('fr-openai-pick-sub');
    out.hasKeyBtn = !!document.getElementById('fr-openai-pick-key');
    // Key branch.
    document.getElementById('fr-openai-pick-key').click();
    out.keyRevealed = vis('fr-openai-flow');
    out.subHiddenOnKey = !vis('fr-openai-sub-step');
    // Subscription branch. #3335 (Josh 0.6.83): the subscription option opens the sign-in
    // IMMEDIATELY -- there is no intermediate step whose only job is to make the person press
    // "Sign in" a second time. So the fetch stub is installed FIRST, then a SINGLE pick-sub
    // click both reveals the (status-only) sub-step AND POSTs subscription/start; the manual
    // sub-go button is hidden on this path (frOpenaiSubStart re-shows it only on a start error).
    frOpenaiShowPick();
    const seen = { start: false, reauthDirSent: undefined };
    window.fetch = (u, opts) => {
      const url = String(u);
      if (url.indexOf('/api/accounts/openai/subscription/start') !== -1) {
        seen.start = true;
        try { seen.reauthDirSent = JSON.parse(opts.body).reauthDir; } catch { /* body shape */ }
        return Promise.resolve({ ok: true, json: async () => ({ sessionId: 's1', authUrl: 'https://openai.example/signin', mode: 'browser' }) });
      }
      if (url.indexOf('/api/accounts/openai/subscription/status') !== -1) {
        return Promise.resolve({ ok: true, status: 200, json: async () => ({ state: 'connected', account: { email: 'you@example.com' } }) });
      }
      if (url.indexOf('/api/accounts') !== -1) {
        return Promise.resolve({ ok: true, json: async () => ({ accounts: [{ provider: 'openai', authMode: 'chatgpt', email: 'you@example.com', dir: '/h/.codex', isDefault: true, connection: { state: 'connected', because: 'ok' } }] }) });
      }
      return Promise.resolve({ ok: true, json: async () => ({}) });
    };
    document.getElementById('fr-openai-pick-sub').click();
    out.subRevealed = vis('fr-openai-sub-step');
    out.keyHiddenOnSub = !vis('fr-openai-flow');
    // #3335: the manual "Sign in" button (fr-openai-sub-go) exists but is now HIDDEN -- the
    // immediate-open path means the person never presses it. (It re-shows only on a start error.)
    out.subGoHidden = (() => { const g = document.getElementById('fr-openai-sub-go'); return !!g && g.hidden; })();
    // #3335: the start POST fires from the pick-sub click itself (frOpenaiSubStart runs
    // synchronously up to the stubbed fetch), no second press.
    out.startCalled = seen.start;
    // First-run is a fresh add: it must NOT send a reauthDir.
    out.reauthDirOmitted = seen.reauthDirSent === undefined;
    return out;
  });

  if (r.error) { await browser.close(); console.error('render-firstrun-openai-sub-2621: 1 problem(s)'); console.error('  FAIL  ' + r.error); process.exit(1); }

  // Give the poll (1200ms) + the connected paint time to run.
  await page.waitForTimeout(2100);
  const after = await page.evaluate(() => {
    const vis = (id) => { const e = document.getElementById(id); return !!e && !e.hidden; };
    const msg = document.getElementById('fr-openai-msg');
    const btn = document.getElementById('fr-openai-connect');
    return {
      goldBox: !!msg && msg.className === 'fr-connbox',
      says: msg ? (msg.textContent || '').replace(/\s+/g, ' ').trim() : '',
      connectFlipped: btn ? (btn.textContent || '').includes('Connected') : false,
      subCleared: !vis('fr-openai-sub-step'),
      pickCleared: !vis('fr-openai-pick'),
      /* #4082: focus was on the sign-in step (pressing the picker moves it there), which hides on connect: it lands on the connected box, not the page. */
      focusOnBox: !!msg && document.activeElement === msg,
      focusedIs: document.activeElement ? (document.activeElement.id || document.activeElement.tagName) : null,
    };
  });

  // ABANDONMENT arms: a sub sign-in started on step 5, then left running by any of the
  // three abandon paths -- navigating away from step 5, switching to the key branch, or
  // switching to another provider -- must STOP the poll, clear the session, and NOT paint
  // a connected box into the pane the person moved to. Drive a fresh page with a
  // NON-terminal status stub so the poll keeps running until the abort fires.
  const abandonScenario = async (abandonFn) => {
    const p2 = await browser.newPage({ viewport: { width: 900, height: 1000 } });
    await p2.goto('file://' + PAGE);
    const started = await p2.evaluate(async () => {
      document.getElementById('firstrun').hidden = false;
      if (typeof frGo !== 'function') return { error: 'frGo is not defined' };
      frGo(5);
      frOpenaiShowPick();
      // #3335: stub BEFORE the pick-sub click -- that click now starts the sign-in immediately
      // (no separate sub-go press), so the stub must already be in place to catch the start POST.
      window.fetch = (u) => {
        const url = String(u);
        if (url.indexOf('/subscription/start') !== -1) return Promise.resolve({ ok: true, json: async () => ({ sessionId: 's9', authUrl: 'https://openai.example/s', mode: 'browser' }) });
        // NON-terminal contract state (acctOpenaiSubView: done=false), so the poll keeps
        // going and only the abort path can stop it.
        if (url.indexOf('/subscription/status') !== -1) return Promise.resolve({ ok: true, status: 200, json: async () => ({ state: 'awaiting-browser' }) });
        return Promise.resolve({ ok: true, json: async () => ({}) });
      };
      document.getElementById('fr-openai-pick-sub').click();   // #3335: this alone starts the poll
      return { ok: true };
    });
    if (started && started.error) { await p2.close(); return started; }
    await p2.waitForTimeout(300);                 // let one poll tick arm while on step 5
    await p2.evaluate(abandonFn);                  // the abandon action
    await p2.waitForTimeout(1600);                // one+ poll interval (1200ms)
    const out = await p2.evaluate(() => {
      const msg = document.getElementById('fr-openai-msg');
      return {
        pollStopped: typeof ACCT_OPENAI_SUB_POLL === 'undefined' || ACCT_OPENAI_SUB_POLL === null,
        sessionCleared: typeof ACCT_OPENAI_SUB_SESSION === 'undefined' || ACCT_OPENAI_SUB_SESSION === null,
        paintedConnected: !!msg && msg.className === 'fr-connbox',
      };
    });
    await p2.close();
    return out;
  };
  const navAway = await abandonScenario(() => { frGo(6); });                       // leave step 5
  const branchSwitch = await abandonScenario(() => { frOpenaiChoose('key'); });    // sub -> key
  const providerSwitch = await abandonScenario(() => { frCollapseProviders('claude'); }); // switch provider
  await browser.close();

  const problems = [];
  const checkAbandon = (name, res) => {
    if (res.error) { problems.push(name + ' arm setup failed: ' + res.error); return; }
    if (!res.pollStopped) problems.push('the sub poll kept running after ' + name + ' (leaked poll)');
    if (!res.sessionCleared) problems.push('the sub session was not cleared after ' + name);
    if (res.paintedConnected) problems.push('a connected box was painted into the abandoned pane after ' + name);
  };
  checkAbandon('navigating away from step 5 (#2621-iter2)', navAway);
  checkAbandon('switching to the key branch (#2621-iter4 WARNING)', branchSwitch);
  checkAbandon('switching provider away from OpenAI (#2621-iter4 BLOCKER)', providerSwitch);
  if (!r.pickShown) problems.push('the first-run picker (#fr-openai-pick) did not show at the runner-present hand-off');
  if (!r.hasSubBtn) problems.push('no "Sign in with Subscription" option (#fr-openai-pick-sub) in the install flow -- the #2621 gap');
  if (!r.hasKeyBtn) problems.push('no "Use an API key" option (#fr-openai-pick-key) in the picker');
  if (!(r.keyRevealed && r.subHiddenOnKey)) problems.push('"Use an API key" did not reveal only the key form');
  if (!(r.subRevealed && r.keyHiddenOnSub && r.subGoHidden)) problems.push('#3335: "Sign in with Subscription" did not open the sign-in immediately (want: sub-step status shown, key form hidden, manual sub-go button hidden)');
  if (!r.startCalled) problems.push('the subscription Sign-in did not POST subscription/start');
  if (!r.reauthDirOmitted) problems.push('first-run sent a reauthDir on a fresh add (must be a new account, never a reauth)');
  if (!after.goldBox) problems.push('a connected subscription did not paint the gold #fr-openai-msg box');
  if (!/ChatGPT is connected/.test(after.says)) problems.push('the connected box did not read "ChatGPT is connected": ' + JSON.stringify(after.says));
  if (/OpenAI is connected/.test(after.says)) problems.push('kosmos#10831: a ChatGPT sign-in was called an OpenAI key connection: ' + JSON.stringify(after.says));
  if (/API key ending/.test(after.says)) problems.push('a subscription connect wrongly showed an "API key ending" suffix: ' + JSON.stringify(after.says));
  if (!after.connectFlipped) problems.push('the Connect button did not flip to Connected after a subscription connect');
  if (!after.focusOnBox) problems.push('#4082: after the subscription connected, keyboard focus was not on the connected box (it is on ' + JSON.stringify(after.focusedIs) + ')');
  if (!(after.subCleared && after.pickCleared)) problems.push('the connected paint left the picker or sub-step visible over the gold box');

  console.log('  ' + JSON.stringify({ ...r, ...after }));
  if (problems.length) {
    console.error(`render-firstrun-openai-sub-2621: ${problems.length} problem(s)`);
    for (const p of problems) console.error('  FAIL  ' + p);
    process.exit(1);
  }
  console.log('render-firstrun-openai-sub-2621: the install flow offers Sign-in-with-ChatGPT vs API key; both branches reveal correctly; a subscription connect paints the gold connected box (no key suffix) and clears the flow.');
})();
