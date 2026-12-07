'use strict';

/**
 * kosmos#2716: the model-switch / provider-switch dialogs auto-send the wake `hello`
 * after they restart the agent, and confirm it in the changeDialog message (chg-msg),
 * reusing #2686's autoHelloAfterRestart. This drives the wiring helper
 * autoHelloOnSwitchRestart, which is the piece #2716 adds.
 *
 * ⚠️ WHY A BROWSER. The helper writes to a live DOM element (chg-msg) only when the
 * dialog is still open and still the same agent, and it rides #2686's async
 * readiness+delivery state machine. A source test cannot see whether the guarded write
 * lands, is suppressed on a closed dialog / switched agent, or falls to the manual line
 * on a non-placed delivery.
 *
 *   NODE_PATH=~/work/pw-runtime/node_modules HEADED=0 \
 *     node docs/browser-checks/render-autohello-switch-2716.js
 *
 * ⚠️ NODE_PATH is not optional: require resolves from THIS file's directory.
 *
 * Model: render-autohello-2686.js (the same count-based fetch stub, file://).
 */

const playwright = require('playwright');
const { pastFirstRun } = require('./lib-past-firstrun.js'); // kosmos#9519
const path = require('node:path');

const PAGE = 'file://' + path.join(path.resolve(__dirname, '..', '..'), 'web', 'index.html');
const HEADED = process.env.HEADED !== '0';

const results = [];
function check(name, pass, detail) {
  results.push({ name, pass: Boolean(pass) });
  console.log((pass ? 'PASS  ' : 'FAIL  ') + name + (detail ? '  ' + detail : ''));
}

function initStub() {
  window.__posted = [];
  window.setInterval = () => 0;
  // Readiness is COUNT-based (see render-autohello-2686.js): the agent reports the
  // #2019 'restarting' gap until it has answered more than __readyAfterCalls polls,
  // then 'idle'. Infinity = never ready.
  window.__readyAfterCalls = Number.POSITIVE_INFINITY;
  window.__statusSinceRestart = 0;
  window.__threadResp = { recorded: true, delivery: { state: 'placed' } };
  const enc = (o, status) => new Response(JSON.stringify(o), {
    status: status || 200, headers: { 'content-type': 'application/json' },
  });
  window.fetch = async (url, opts) => {
    const u = String(url);
    const method = (opts && opts.method ? String(opts.method) : 'GET').toUpperCase();
    window.__posted.push({ url: u, method, body: (opts && opts.body) || null });
    if (/\/api\/agent\/[^/]+\/thread$/.test(u) && method === 'POST') return enc(window.__threadResp);
    // The real model-switch and provider-switch flows (arms 11, 11b) POST here first.
    if (/\/api\/agent\/[^/]+\/model$/.test(u) && method === 'POST') {
      window.__statusSinceRestart = 0;
      // kosmos#9948: arm 11d sets __modelReached (and its sentence) for a switch whose new session stopped at a question.
      return enc({ outcome: window.__modelOutcome || 'changed', because: window.__modelBecause || 'Changed and restarting on the new model.',
        ...(window.__modelReached ? { reached: window.__modelReached } : {}) });
    }
    if (/\/api\/agent\/[^/]+\/provider$/.test(u) && method === 'POST') {
      window.__statusSinceRestart = 0;
      // #5145: the route names the account it landed on; arm 11b2 sets it, arm 11b leaves it unset (the control).
      return enc({ outcome: 'changed', provider: 'openai', accountDir: window.__provAccountDir || null, because: 'OpenAI it is. It is starting again now.' });
    }
    if (/\/api\/status(\?|$)/.test(u)) {
      window.__statusSinceRestart += 1;
      const ready = window.__statusSinceRestart > window.__readyAfterCalls;
      return enc({ agents: [{
        sessionName: 'april', name: 'April', displayName: 'April',
        isAgentSession: true, isNamedOurs: true, state: ready ? 'idle' : 'restarting',
      }] });
    }
    return enc({ agents: [] });
  };
}

(async () => {
  let browser;
  try { browser = await playwright.chromium.launch({ headless: !HEADED }); }
  catch (err) {
    console.error('FAIL  render-autohello-switch-2716: could not start a browser'
      + (HEADED ? ' (headed; try HEADED=0).' : '.'));
    console.error('  ' + (err && err.message ? err.message.split('\n')[0] : err));
    process.exit(1);
  }
  const page = await browser.newPage({ viewport: { width: 1100, height: 900 } });
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    if (/ERR_FILE_NOT_FOUND/.test(m.text())) return;
    pageErrors.push('console: ' + m.text());
  });

  await page.addInitScript(initStub);
  await page.goto(PAGE);
  await pastFirstRun(page);

  await page.evaluate(() => {
    RESTART_READY_WINDOW_MS = 800;
    RESTART_READY_POLL_MS = 60;
    CURRENT = { sessionName: 'april', name: 'April' };
  });

  // #4008: the finished line is "Ready: X is on Y." (these direct calls pass no onWhat, so Y is the provider).
  const SAID = 'Ready: April is on OpenAI.';
  const MANUAL = 'April is on OpenAI. Send them a message to wake them.';
  // What the dialog paints while the hello is pending; the helper resolves it.
  const WAITING = 'Restarted on OpenAI. Waking them…';

  // Drive the helper against the real chg-msg element. Optional `mutate` runs mid-wait
  // (close the modal / switch agents) to exercise the guards.
  // `seed` is chg-msg's content when the helper starts: the waiting line by default (the
  // floor already painted), or the interstitial caption for the early-report arms, where
  // `mutate` later paints the waiting line the way changeDialog's floor render would.
  // `hold` is the __kosmosRestartHoldMs seam the helper's bound reads (300ms by default),
  // so no arm's retries outlive the arm.
  async function run({ readyAfter, threadResp, mutate, mutateArg, seed, settleMs, hold }) {
    await page.evaluate(({ n, tr, sd, hd }) => {
      window.__kosmosRestartHoldMs = hd;
      window.__posted = [];
      window.__readyAfterCalls = n === 'inf' ? Number.POSITIVE_INFINITY : n;
      window.__statusSinceRestart = 0;
      if (tr) window.__threadResp = tr; else window.__threadResp = { recorded: true, delivery: { state: 'placed' } };
      CURRENT = { sessionName: 'april', name: 'April' };
      // A minimal open changeDialog: the modal (not hidden) and its message element,
      // seeded with the waiting line the real `say` would have rendered.
      const back = document.getElementById('chg-modal');
      const msg = document.getElementById('chg-msg');
      back.hidden = false;
      msg.textContent = sd || 'Restarted on OpenAI. Waking them…';
      // #4008: a fresh dialog's Done is plain (changeDialog resets the gold on every open). #4963: and while
      // the agent is waking it is not shown at all (changeDialog's waking render hides it).
      const kp = document.getElementById('chg-keep'); kp.hidden = true; kp.classList.remove('uprime');
      // The call site builds the manual and waiting lines once and passes both in.
      autoHelloOnSwitchRestart('april', 'April', 'OpenAI', 'April is on OpenAI. Send them a message to wake them.', 'Restarted on OpenAI. Waking them…');
    }, { n: readyAfter, tr: threadResp, sd: seed, hd: hold || 300 });
    if (mutate) await page.evaluate(mutate, mutateArg);
    // Wait until either a thread POST fired or the readiness window elapsed and the
    // message settled (not still the seeded manual line for the success arm).
    await page.waitForTimeout(settleMs || 1000);
    return page.evaluate(() => ({
      msg: document.getElementById('chg-msg').textContent,
      gold: document.getElementById('chg-keep').classList.contains('uprime'),
      shown: !document.getElementById('chg-keep').hidden,
      check: !!document.querySelector('#chg-msg svg.wake-done'),
      threadCalls: window.__posted.filter((p) => /\/api\/agent\/[^/]+\/thread$/.test(p.url) && p.method === 'POST').length,
    }));
  }

  // ---- Arm 1: success -> chg-msg becomes the confirmation, one hello ----
  const s1 = await run({ readyAfter: 2 });
  check('success: exactly one wake hello is sent', s1.threadCalls === 1, 'calls=' + s1.threadCalls);
  check('success: chg-msg becomes the reactivated+said-hello confirmation', s1.msg === SAID, JSON.stringify(s1.msg));

  // ---- Arm 2: unconfirmed delivery -> manual line, never a false confirmation ----
  const s2 = await run({ readyAfter: 2, threadResp: { recorded: true, delivery: { state: 'unconfirmed', because: 'x' } } });
  check('unconfirmed: the hello WAS posted (helper ran, not a silent no-op)', s2.threadCalls === 1, 'calls=' + s2.threadCalls);
  check('unconfirmed: chg-msg resolves to the manual reactivate line (no false confirmation)', s2.msg === MANUAL, JSON.stringify(s2.msg));
  // #4008 (round 2): the wait is over either way, so Done turns gold; only the placed hello earns the check.
  check('#4008 a hello that did not land still finishes the dialog (Done gold) but shows NO check', s2.gold && !s2.check, JSON.stringify({ gold: s2.gold, check: s2.check }));
  check('#4008 CONTROL: a placed hello finishes with Done gold AND the check', s1.gold && s1.check, JSON.stringify({ gold: s1.gold, check: s1.check }));
  // #4963: the button the waking render hid appears when the wait ends, whichever way it ends.
  check('#4963 the finished dialog shows its Done (hidden while waking), placed or not', s1.shown && s2.shown, JSON.stringify({ placed: s1.shown, unconfirmed: s2.shown }));

  // ---- Arm 3: stays restarting (timeout) -> manual line ----
  const s3 = await run({ readyAfter: 'inf' });
  check('timeout: NO hello, chg-msg resolves to the manual line', s3.threadCalls === 0 && s3.msg === MANUAL, 'calls=' + s3.threadCalls + ' msg=' + JSON.stringify(s3.msg));

  // ---- Arm 4: the dialog is CLOSED mid-wait -> the write is suppressed ----
  const s4 = await run({ readyAfter: 2, mutate: () => { document.getElementById('chg-modal').hidden = true; } });
  check('closed dialog: the hello fired but the confirmation is NOT written into a closed modal',
    s4.threadCalls === 1 && s4.msg === WAITING, 'calls=' + s4.threadCalls + ' msg=' + JSON.stringify(s4.msg));
  check('#4963 CONTROL: a dialog closed mid-wait gets no button back', s4.shown === false, JSON.stringify({ closed: s4.shown }));
  // #4963: a wake that reports after changeDialog's fallback has rewritten the line still finishes the dialog.
  const s4b = await run({ readyAfter: 2, seed: 'Restarted on OpenAI. Send them a message to wake them.' });
  check('#4963 a late report still finishes a dialog whose fallback already fired (Done gold, the ready line)',
    s4b.msg === SAID && s4b.gold && s4b.shown, JSON.stringify({ msg: s4b.msg, gold: s4b.gold, shown: s4b.shown }));

  // ---- Arm 5: the person SWITCHED agents mid-wait -> the write is suppressed ----
  const s5 = await run({ readyAfter: 2, mutate: () => { CURRENT = { sessionName: 'other', name: 'Other' }; } });
  check('switched agent: the hello fired but the confirmation does NOT land in another agent\'s dialog',
    s5.threadCalls === 1 && s5.msg === WAITING, 'calls=' + s5.threadCalls + ' msg=' + JSON.stringify(s5.msg));

  // ---- Arm 6: Done-then-REOPEN a different dialog for the same agent mid-wait ----
  // The open+agent guards both pass (a changeDialog IS open for this agent), so only the
  // content check (chg-msg still shows the exact waiting line this helper rendered) stops
  // the resolution from clobbering the reopened dialog's own message. Simulate the reopen
  // by changing chg-msg to a different action's content mid-wait; the confirmation must
  // NOT overwrite it.
  const REOPENED = 'Setting up Anthropic';   // e.g. an account-move / provider interstitial caption
  const s6 = await run({ readyAfter: 2, mutate: () => { document.getElementById('chg-msg').textContent = 'Setting up Anthropic'; } });
  check('reopened dialog: the confirmation does NOT clobber a different dialog shown for the same agent',
    s6.threadCalls === 1 && s6.msg === REOPENED, 'calls=' + s6.threadCalls + ' msg=' + JSON.stringify(s6.msg));

  // ---- Arms 7-9: the report arrives BEFORE the floor paints the waiting line ----
  // changeDialog holds its render until RESTART_HOLD_MS (4400ms since #2692) while the
  // readiness wait can accept after two polls (4000ms in production), so the confirmation
  // can come first. A first version stood down when chg-msg did not yet show its line,
  // and the confirmation was lost. The helper now waits for the line.
  const BUSY = 'Restarting April';   // the interstitial is up; the waiting line is not painted yet
  // 7: the floor paints after the report -> the confirmation still lands.
  const s7 = await run({ readyAfter: 2, seed: BUSY, settleMs: 1200,
    mutate: () => { setTimeout(() => { document.getElementById('chg-msg').textContent = 'Restarted on OpenAI. Waking them…'; }, 700); } });
  check('early report: the confirmation lands once the floor paints the waiting line',
    s7.threadCalls === 1 && s7.msg === SAID, 'calls=' + s7.threadCalls + ' msg=' + JSON.stringify(s7.msg));
  // 8: the dialog closes before the floor paints -> nothing is written, the wait stops.
  const s8 = await run({ readyAfter: 2, seed: BUSY, settleMs: 1200,
    mutate: () => { setTimeout(() => {
      document.getElementById('chg-modal').hidden = true;
      document.getElementById('chg-msg').textContent = 'Restarted on OpenAI. Waking them…';
    }, 700); } });
  check('early report, dialog closed before the paint: nothing is written into it',
    s8.threadCalls === 1 && s8.msg === WAITING, 'calls=' + s8.threadCalls + ' msg=' + JSON.stringify(s8.msg));
  // 9: the waiting line never appears within the bound (the hold + 1s) -> the wait
  // gives up; a line painted after that is left alone. Proves the wait is bounded.
  // The helper reads the same hold seam changeDialog does, so a short test hold keeps this
  // arm fast while still proving the bound (production: RESTART_HOLD_MS + 1s = 5.4s).
  const bound = 600 + 1000;
  // The paint lands 1.5s after the bound, so a report delayed by a loaded machine still
  // has its deadline well before the paint.
  const s9 = await run({ readyAfter: 2, seed: BUSY, hold: 600, settleMs: bound + 2500, mutateArg: bound + 1500,
    mutate: (ms) => { setTimeout(() => { document.getElementById('chg-msg').textContent = 'Restarted on OpenAI. Waking them…'; }, ms); } });
  check('early report, line never painted within the bound: the wait gives up (bounded, no late write)',
    s9.threadCalls === 1 && s9.msg === WAITING, 'bound=' + bound + 'ms calls=' + s9.threadCalls + ' msg=' + JSON.stringify(s9.msg));

  // ---- Arm 9b: the margin past the hold is load-bearing ----
  // The wait runs to hold + 1s from the report. Paint 500ms after the hold (measured from
  // when the report fired), inside the margin: the confirmation must still land, so a
  // bound of the bare hold (the margin dropped) reds here.
  const s9b = await page.evaluate(async () => {
    const sleep = (ms) => new Promise((res) => setTimeout(res, ms));
    const back = document.getElementById('chg-modal');
    const msg = document.getElementById('chg-msg');
    const MAN = 'April is on OpenAI. Send them a message to wake them.';
    const WAIT = 'Restarted on OpenAI. Waking them…';
    window.__kosmosRestartHoldMs = 300;
    window.__posted = [];
    window.__threadResp = { recorded: true, delivery: { state: 'placed' } };
    window.__statusSinceRestart = 0;
    window.__readyAfterCalls = 2;
    CURRENT = { sessionName: 'april', name: 'April' };
    back.hidden = false; msg.textContent = 'Restarting April';
    autoHelloOnSwitchRestart('april', 'April', 'OpenAI', MAN, WAIT);
    const t0 = Date.now();
    while (!window.__posted.some((x) => /\/thread$/.test(x.url)) && Date.now() - t0 < 3000) await sleep(5);
    await sleep(300 + 500);                     // hold + 500ms after the report: inside hold + 1s
    msg.textContent = WAIT;
    await sleep(400);
    window.__kosmosRestartHoldMs = undefined;
    return { msg: msg.textContent };
  });
  check('early report: a paint inside the one-second margin past the hold still gets the confirmation',
    s9b.msg === SAID, JSON.stringify(s9b.msg));

  // ---- Arm 10: a STALE report from an earlier restart of the same agent ----
  // Two switches of one agent to the same provider paint the identical waiting line. The
  // first restart's report, still waiting for that line, must not write "said hello" into
  // the second dialog: its hello went to a session the second switch replaced.
  const s10 = await page.evaluate(async () => {
    const sleep = (ms) => new Promise((res) => setTimeout(res, ms));
    const back = document.getElementById('chg-modal');
    const msg = document.getElementById('chg-msg');
    const MAN = 'April is on OpenAI. Send them a message to wake them.';
    const WAIT = 'Restarted on OpenAI. Waking them…';
    window.__posted = [];
    window.__threadResp = { recorded: true, delivery: { state: 'placed' } };
    window.__statusSinceRestart = 0;
    window.__readyAfterCalls = 2;
    window.__kosmosRestartHoldMs = 300;
    CURRENT = { sessionName: 'april', name: 'April' };
    back.hidden = false; msg.textContent = 'Restarting April';
    autoHelloOnSwitchRestart('april', 'April', 'OpenAI', MAN, WAIT);          // restart A
    await sleep(400);                                                    // A's hello placed; A waits for the line
    const aPosted = window.__posted.filter((x) => /\/thread$/.test(x.url)).length;
    window.__readyAfterCalls = Number.POSITIVE_INFINITY;                 // B never comes back
    autoHelloOnSwitchRestart('april', 'April', 'OpenAI', MAN, WAIT);          // restart B, same agent, same line
    await sleep(200);
    msg.textContent = WAIT;                                              // B's dialog paints the same waiting line
    await sleep(1400);                                                   // past B's readiness window
    window.__kosmosRestartHoldMs = undefined;
    return { aPosted, msg: msg.textContent };
  });
  check('stale report: an earlier restart\'s confirmation does NOT land in the next dialog for the same agent',
    s10.aPosted === 1 && s10.msg === MANUAL, 'aPosted=' + s10.aPosted + ' msg=' + JSON.stringify(s10.msg));

  // ---- Arm 11: the REAL model-switch path, with the real hold longer than two polls ----
  // Arms 7-9 paint the line by hand. This one clicks #d-model-go and lets changeDialog
  // hold its render (__kosmosRestartHoldMs, 1500ms: generous so a throttled runner still
  // sees the report first) past the readiness accept (2 x 60ms poll), the
  // production relationship (4400ms hold vs 2 x 2000ms), so the report comes first for real.
  const s11 = await page.evaluate(async () => {
    const sleep = (ms) => new Promise((res) => setTimeout(res, ms));
    const back = document.getElementById('chg-modal');
    const msg = document.getElementById('chg-msg');
    back.hidden = true; msg.textContent = '';
    window.__posted = [];
    window.__threadResp = { recorded: true, delivery: { state: 'placed' } };
    window.__statusSinceRestart = 0;
    window.__readyAfterCalls = 2;
    window.__kosmosRestartHoldMs = 1500;
    CURRENT = { sessionName: 'april', name: 'April', displayName: 'April', runner: 'claude', isNamedOurs: true };
    const sel = document.getElementById('d-model');
    sel.innerHTML = '<option value="opus5">Claude Opus 5</option>';
    sel.value = 'opus5';
    // #4008: Runs on as the agent's page painted it before the switch (openDetail's shape).
    document.getElementById('d-runson').innerHTML = 'Right now: <b>Claude Sonnet 5</b> (hello@example.com)';
    const dgo = document.getElementById('d-model-go');
    dgo.disabled = false;
    dgo.click();
    document.getElementById('chg-go').click();
    let helloAt = null;
    const t0 = Date.now();
    while (Date.now() - t0 < 3500) {
      if (helloAt === null && window.__posted.some((x) => /\/thread$/.test(x.url))) helloAt = Date.now() - t0;
      await sleep(20);
    }
    const keep = document.getElementById('chg-keep');
    // #4008: the finished dialog: the title is no longer the question, Done is the gold button with the
    // focus, and the line leads with a check.
    const out = { helloAt, msg: msg.textContent, threads: window.__posted.filter((x) => /\/thread$/.test(x.url)).length,
      title: document.getElementById('chg-title').textContent, gold: keep.classList.contains('uprime'), focused: document.activeElement === keep,
      check: !!msg.querySelector('svg.wake-done'), keepText: keep.textContent,
      runsOn: document.getElementById('d-runson').textContent };
    window.__kosmosRestartHoldMs = undefined;
    keep.click();
    return out;
  });
  check('real model switch: the hello is placed BEFORE the held render (the race actually occurs)',
    s11.helloAt !== null && s11.helloAt < 1500, 'helloAt=' + s11.helloAt + 'ms, hold=1500ms');
  check('real model switch: the dialog still ends on the confirmation',
    s11.threads === 1 && s11.msg === 'Ready: April is on Claude Opus 5.', 'threads=' + s11.threads + ' msg=' + JSON.stringify(s11.msg));
  check('#4008 real model switch: the finished dialog titles what happened, leads with a check, and Done is the gold button with the focus',
    s11.title === 'Changed to Claude Opus 5' && s11.check && s11.gold && s11.focused && s11.keepText === 'Done', JSON.stringify(s11));
  check('#4008 real model switch: Runs on behind the dialog reads the new model (the account kept), not the old session\'s',
    s11.runsOn === 'Right now: Claude Opus 5 (hello@example.com)', JSON.stringify(s11.runsOn));

  // ---- Arm 11b: the REAL provider-switch path, same timing relationship ----
  // changeProviderNow has its own call site and an extra awaited accounts refresh, so it
  // is driven end to end too rather than inferred from the model path.
  const s11b = await page.evaluate(async () => {
    const sleep = (ms) => new Promise((res) => setTimeout(res, ms));
    const back = document.getElementById('chg-modal');
    const msg = document.getElementById('chg-msg');
    back.hidden = true; msg.textContent = '';
    window.__posted = [];
    window.__threadResp = { recorded: true, delivery: { state: 'placed' } };
    window.__statusSinceRestart = 0;
    window.__readyAfterCalls = 2;
    window.__kosmosRestartHoldMs = 1500;
    CURRENT = { sessionName: 'april', name: 'April', displayName: 'April', runner: 'claude', isNamedOurs: true };
    const psel = document.getElementById('d-provider');
    psel.innerHTML = '<option value="openai">OpenAI</option>';
    psel.value = 'openai';
    // #4008: Runs on as the agent's page painted it before the switch.
    document.getElementById('d-runson').innerHTML = 'Right now: <b>Claude Sonnet 5</b> (hello@example.com)';
    const pgo = document.getElementById('d-provider-go');
    pgo.disabled = false;
    pgo.click();
    document.getElementById('chg-go').click();
    let helloAt = null;
    const t0 = Date.now();
    while (Date.now() - t0 < 3500) {
      if (helloAt === null && window.__posted.some((x) => /\/thread$/.test(x.url))) helloAt = Date.now() - t0;
      await sleep(20);
    }
    const keep = document.getElementById('chg-keep');
    const out = { helloAt, msg: msg.textContent, threads: window.__posted.filter((x) => /\/thread$/.test(x.url)).length,
      title: document.getElementById('chg-title').textContent, gold: keep.classList.contains('uprime'), check: !!msg.querySelector('svg.wake-done'),
      runsOn: document.getElementById('d-runson').textContent };
    window.__kosmosRestartHoldMs = undefined;
    keep.click();
    return out;
  });
  check('real provider switch: the hello is placed BEFORE the held render (the race actually occurs)',
    s11b.helloAt !== null && s11b.helloAt < 1500, 'helloAt=' + s11b.helloAt + 'ms, hold=1500ms');
  check('real provider switch: the dialog still ends on the confirmation',
    s11b.threads === 1 && s11b.msg === 'Ready: April is on OpenAI.', 'threads=' + s11b.threads + ' msg=' + JSON.stringify(s11b.msg));
  check('#4008 real provider switch: the finished dialog is titled "Switched to OpenAI", with a check and a gold Done',
    s11b.title === 'Switched to OpenAI' && s11b.check && s11b.gold, JSON.stringify(s11b));
  /* #5091 review 5 (122d46e94): the bracket follows the NEW account. This fixture's bracket is the agent's CLAUDE
     account, and an agent switched to OpenAI no longer runs on it, so keeping it under "OpenAI Codex" said something
     false; that commit fixed its own check (render-switch-claude-5091) and missed this sibling, which aborted the
     0.7.21 cut. With no OpenAI account picked (no picker in this fixture), the line names the provider and no account. */
  check('#4008 real provider switch: Runs on names the provider it moved to, and not the old Claude model or the Claude account',
    s11b.runsOn === 'Right now: OpenAI Codex' && !/hello@example\.com|Sonnet/.test(s11b.runsOn), JSON.stringify(s11b.runsOn));

  // ---- Arm 11b2 (#5145): the route names the account it landed on, and Right now names it ----
  const s11b2 = await page.evaluate(async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const back = document.getElementById('chg-modal');
    const msg = document.getElementById('chg-msg');
    back.hidden = true; msg.textContent = '';
    window.__posted = [];
    window.__threadResp = { recorded: true, delivery: { state: 'placed' } };
    window.__statusSinceRestart = 0;
    window.__readyAfterCalls = 2;
    window.__provAccountDir = '/accts/openai-work';
    ACCOUNTS = [{ dir: '/accts/openai-work', provider: 'openai', email: 'work@example.com', isDefault: true }];
    CURRENT = { sessionName: 'april', name: 'April', displayName: 'April', runner: 'claude', isNamedOurs: true };
    const psel = document.getElementById('d-provider');
    psel.innerHTML = '<option value="openai">OpenAI</option>';
    psel.value = 'openai';
    document.getElementById('d-runson').innerHTML = 'Right now: <b>Claude Sonnet 5</b> (hello@example.com)';
    const pgo = document.getElementById('d-provider-go');
    pgo.disabled = false;
    pgo.click();
    document.getElementById('chg-go').click();
    const t0 = Date.now();
    let runsOn = '';
    // Wait out the whole switch as arm 11b does (its wake hello included), or the hello lands in the next arm.
    while (Date.now() - t0 < 3500) {
      if (/OpenAI Codex/.test(document.getElementById('d-runson').textContent) && window.__posted.some((x) => /\/thread$/.test(x.url))) break;
      await sleep(20);
    }
    await sleep(300);
    runsOn = document.getElementById('d-runson').textContent;
    const out = { runsOn, account: CURRENT && CURRENT.account ? CURRENT.account.dir : null };
    window.__provAccountDir = undefined;
    const keep = document.getElementById('chg-keep'); if (keep) keep.click();
    return out;
  });
  check('#5145 real provider switch with no account sent: Right now names the account the route landed on',
    s11b2.runsOn === 'Right now: OpenAI Codex (work@example.com)', JSON.stringify(s11b2));
  check('#5145 the agent is recorded on the landed account (not left with none)',
    s11b2.account === '/accts/openai-work', JSON.stringify(s11b2));

  // ---- Arm 11b3 (#5145 review 1): the route names an account that is NOT a listed row (an unlisted landed dir, standing in for the Gemini/Grok computed default); the page must not record it (it would read as an account that is gone) ----
  const s11b3 = await page.evaluate(async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const back = document.getElementById('chg-modal');
    const msg = document.getElementById('chg-msg');
    back.hidden = true; msg.textContent = '';
    window.__posted = [];
    window.__threadResp = { recorded: true, delivery: { state: 'placed' } };
    window.__statusSinceRestart = 0;
    window.__readyAfterCalls = 2;
    window.__provAccountDir = '/accts/openai-work';
    ACCOUNTS = [];
    CURRENT = { sessionName: 'april', name: 'April', displayName: 'April', runner: 'claude', isNamedOurs: true };
    const psel = document.getElementById('d-provider');
    psel.innerHTML = '<option value="openai">OpenAI</option>';
    psel.value = 'openai';
    document.getElementById('d-runson').innerHTML = 'Right now: <b>Claude Sonnet 5</b> (hello@example.com)';
    const pgo = document.getElementById('d-provider-go');
    pgo.disabled = false;
    pgo.click();
    document.getElementById('chg-go').click();
    const t0 = Date.now();
    let runsOn = '';
    // Wait out the whole switch as arm 11b does (its wake hello included), or the hello lands in the next arm.
    while (Date.now() - t0 < 3500) {
      if (/OpenAI Codex/.test(document.getElementById('d-runson').textContent) && window.__posted.some((x) => /\/thread$/.test(x.url))) break;
      await sleep(20);
    }
    await sleep(300);
    runsOn = document.getElementById('d-runson').textContent;
    const out = { runsOn, account: CURRENT && CURRENT.account ? CURRENT.account.dir : null };
    window.__provAccountDir = undefined;
    const keep = document.getElementById('chg-keep'); if (keep) keep.click();
    return out;
  });
  check('#5145 review 1: a landed account that is not a listed row leaves no bracket (no false "gone" account)',
    s11b3.runsOn === 'Right now: OpenAI Codex', JSON.stringify(s11b3));
  check('#5145 review 1: and the agent is NOT recorded on that unlisted dir',
    s11b3.account === null, JSON.stringify(s11b3));

  // ---- Arm 11c: a real switch that does NOT restart sends no hello ----
  const s11c = await page.evaluate(async () => {
    const sleep = (ms) => new Promise((res) => setTimeout(res, ms));
    const back = document.getElementById('chg-modal');
    const msg = document.getElementById('chg-msg');
    back.hidden = true; msg.textContent = '';
    window.__posted = [];
    window.__statusSinceRestart = 0;
    window.__readyAfterCalls = 2;
    window.__modelOutcome = 'partial';
    window.__kosmosRestartHoldMs = 300;
    CURRENT = { sessionName: 'april', name: 'April', displayName: 'April', runner: 'claude', isNamedOurs: true };
    const sel = document.getElementById('d-model');
    sel.innerHTML = '<option value="opus5">Claude Opus 5</option>';
    sel.value = 'opus5';
    const dgo = document.getElementById('d-model-go');
    dgo.disabled = false;
    dgo.click();
    document.getElementById('chg-go').click();
    await sleep(1500);
    const out = { threads: window.__posted.filter((x) => /\/thread$/.test(x.url)).length, msg: msg.textContent };
    window.__modelOutcome = undefined;
    window.__kosmosRestartHoldMs = undefined;
    document.getElementById('chg-keep').click();
    return out;
  });
  check('real model switch that does not restart: no hello is sent and no confirmation is shown',
    s11c.threads === 0 && !/Reactivated/.test(s11c.msg), 'threads=' + s11c.threads + ' msg=' + JSON.stringify(s11c.msg));

  // ---- Arm 11d (kosmos#9948): a real model switch whose new session stopped at a startup question ----
  // The route answers reached:'dialog' with its own sentence. The page must send no hello (it would answer the
  // question), show the engine's sentence with Close at once, and have asked for the watch (watch:true).
  const s11d = await page.evaluate(async () => {
    const sleep = (ms) => new Promise((res) => setTimeout(res, ms));
    const back = document.getElementById('chg-modal');
    const msg = document.getElementById('chg-msg');
    back.hidden = true; msg.textContent = '';
    window.__posted = [];
    window.__statusSinceRestart = 0;
    window.__readyAfterCalls = 2;
    window.__modelReached = 'dialog';
    window.__modelBecause = 'Claude Opus 5 it is. It started again, but it stopped before its prompt: it is asking a question.';
    window.__kosmosRestartHoldMs = 300;
    CURRENT = { sessionName: 'april', name: 'April', displayName: 'April', runner: 'claude', isNamedOurs: true };
    const sel = document.getElementById('d-model');
    sel.innerHTML = '<option value="opus5">Claude Opus 5</option>';
    sel.value = 'opus5';
    const dgo = document.getElementById('d-model-go');
    dgo.disabled = false;
    dgo.click();
    document.getElementById('chg-go').click();
    await sleep(1500);
    const keep = document.getElementById('chg-keep');
    const sent = window.__posted.find((x) => /\/model$/.test(x.url) && x.method === 'POST');
    const out = { threads: window.__posted.filter((x) => /\/thread$/.test(x.url)).length, msg: msg.textContent,
      keepText: keep.textContent, keepHidden: keep.hidden, watch: sent ? JSON.parse(sent.body || '{}').watch : null };
    window.__modelReached = undefined; window.__modelBecause = undefined;
    window.__kosmosRestartHoldMs = undefined;
    keep.click();
    return out;
  });
  check('kosmos#9948 real model switch stopped at a question: no hello, the engine\'s sentence, Close at once, and the watch was asked for',
    s11d.threads === 0 && /stopped before its prompt/.test(s11d.msg) && s11d.keepText === 'Close' && s11d.keepHidden === false && s11d.watch === true,
    JSON.stringify(s11d));

  // ---- Arm 12 (#5150): a key account is named in the bracket when the agent is opened through openDetail ----
  // /api/status now hands a Gemini or Grok agent its own provider's row (server.test.js #5150), keyTail included.
  // A DEFAULT Grok key account reads its key, and so does a NAMED Gemini one (key before the slug, as the Move
  // dropdown); CONTROL: a slug with no key (a Claude folder) still reads its slug.
  const s12 = await page.evaluate(() => {
    const out = {};
    const prev = CURRENT && CURRENT.sessionName;
    const base = LAST.find((x) => x.sessionName === 'april') || {};
    const add = (sessionName, runner, account) => { const a = Object.assign({}, base, { sessionName, name: sessionName, displayName: sessionName, runner, isNamedOurs: true, account }); LAST.push(a); return a; };
    const made = [];
    try {
      made.push(add('grokdef', 'grok', { dir: '/h/.grok', name: null, email: null, label: null, keyTail: '4f2a' }));
      made.push(add('gemnamed', 'gemini', { dir: '/h/.gemini-b', name: null, email: null, label: 'b', keyTail: '9999' }));
      made.push(add('clslug', 'claude', { dir: '/h/.claude-work2', name: null, email: null, label: 'work2', keyTail: null }));
      openDetail('grokdef');
      out.grok = document.getElementById('d-runson').textContent;
      openDetail('gemnamed');
      out.gem = document.getElementById('d-runson').textContent;
      openDetail('clslug');
      out.slug = document.getElementById('d-runson').textContent;
    } catch (e) { out.err = String(e && e.message || e); }
    for (const a of made) LAST.splice(LAST.indexOf(a), 1);
    const back = (prev && LAST.some((x) => x.sessionName === prev)) ? prev : (LAST[0] && LAST[0].sessionName);
    if (back) openDetail(back);   // leave the page on a real agent, never on a removed one
    return out;
  });
  check('#5150 opened through openDetail: a default Grok key reads "(API key ending 4f2a)", a named Gemini key "(API key ending 9999)"; control: a keyless slug reads "(work2)"',
    !s12.err && /\(API key ending 4f2a\)$/.test(s12.grok || '') && /\(API key ending 9999\)$/.test(s12.gem || '') && /\(work2\)$/.test(s12.slug || ''),
    JSON.stringify(s12));

  if (pageErrors.length) check('no page/console errors during the run', false, pageErrors.join(' | '));
  else check('no page/console errors during the run', true);

  await browser.close();
  const failed = results.filter((r) => !r.pass);
  console.log('\n' + (failed.length ? 'FAIL  ' + failed.length + ' of ' + results.length + ' checks failed'
    : 'PASS  all ' + results.length + ' checks passed'));
  process.exit(failed.length ? 1 : 0);
})().catch((err) => {
  console.error('FAIL  render-autohello-switch-2716: the check itself threw: '
    + (err && err.message ? err.message.split('\n')[0] : err));
  process.exit(1);
});
