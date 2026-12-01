'use strict';

/**
 * kosmos#2831 (Josh, 0.6.57 live review, 2026-09-11): "if i restart an agent from here, it
 * should show the animated K to circle, send an auto hello, and tell the user to say hello to
 * wake the agent."
 *
 * The auto-hello already fires (#2686, covered by render-autohello-2686.js) and the branded K
 * loader already plays during a MODEL/PROVIDER change (#2692, covered by
 * render-model-restart-interstitial.js). This check covers the DELTA: the explicit
 * restart-from-here path (the rst-go confirm) now ALSO plays the loader -- the same
 * RESTART_BUSY_HTML interstitial, held on the RESTART_HOLD_MS floor -- before it hands off to
 * the existing auto-hello receipt.
 *
 * #7896 (Josh 11-06 12:17, "anywhere we had the K Loader I want it to be the Orb"): the mark in
 * that interstitial is now the turning KOSMOS orb (chgBusyHtml's kOrbWaitHtml('chg-restart-k',
 * '', 88)), which KORB draws into its own canvas.korb; rst-go no longer calls startKLoader. The
 * file keeps its name for history.
 *
 * WHAT SOURCE CANNOT SEE, and why this needs a browser: that clicking the REAL rst-go handler
 * (1) mounts the orb in rst-modal and its canvas.korb has ink and is turning, (2) hides the confirm
 * content while it holds, (3) HOLDS for the floor on success then tears the orb down (canvas
 * detached, so KORB lets it go) and resolves the receipt to the placed line WITH the say-hello
 * nudge, and (4) on a REFUSED restart does NOT hold -- the failure line shows at once and the
 * confirm controls come back. window.__kosmosRestartHoldMs shortens the prod hold so the check is
 * fast; a source control asserts the interstitial is wired on this path and the hold is the shared
 * floor.
 *
 * Per docs/browser-checks/README.md (#1769): a committed headless check runs from ANY session, no
 * MCP, no operator. It loads the page over file:// and answers every route from a window.fetch stub.
 *
 *   NODE_PATH="$HOME/work/pw-runtime/node_modules" HEADED=0 \
 *     node docs/browser-checks/render-restart-kloader-2831.js
 *
 * NODE_PATH is not optional: require resolves from THIS file's directory.
 */

const nodePath = require('node:path');
const { pastFirstRun } = require('./lib-past-firstrun.js'); // kosmos#9519
const fs = require('node:fs');
let playwright;
try { playwright = require('playwright'); }
catch { console.log('render-restart-kloader-2831: playwright is not on NODE_PATH - SKIPPED, not passed.'); process.exit(0); }

const PAGE_PATH = nodePath.join(__dirname, '..', '..', 'web', 'index.html');
const PAGE = 'file://' + PAGE_PATH;
const HEADED = process.env.HEADED !== '0';

const problems = [];
function check(name, pass, detail) {
  if (!pass) problems.push(name + (detail ? '  ' + detail : ''));
  console.log((pass ? 'PASS' : 'FAIL') + '  ' + name + (detail ? '  ' + detail : ''));
}

// The fetch stub. Answers the three routes this flow touches (restart, status poll, thread) and a
// benign default for everything else. `__restartOutcome` lets an arm make the restart REFUSE.
function initStub() {
  window.__posted = [];
  window.setInterval = () => 0;   // stop the page's own polling racing the hand-driven steps
  window.__statusSinceRestart = 0;
  window.__readyAfterCalls = 1;   // gap-then-ready, so the auto-hello sends and reports "placed"
  window.__restartOutcome = 'restarted';   // an arm sets 'refused' to exercise the failure path
  window.__threadResp = { recorded: true, delivery: { state: 'placed' } };
  const enc = (o, status) => new Response(JSON.stringify(o), {
    status: status || 200, headers: { 'content-type': 'application/json' },
  });
  window.fetch = async (url, opts) => {
    const u = String(url);
    const method = (opts && opts.method ? String(opts.method) : 'GET').toUpperCase();
    window.__posted.push({ url: u, method, body: opts && typeof opts.body === 'string' ? opts.body : null });
    if (/\/api\/agent\/[^/]+\/restart$/.test(u) && method === 'POST') {
      window.__statusSinceRestart = 0;
      /* kosmos#8724: 'offer' is a window linked by hand with no launch job: refused with canWriteJob until the press
         sends { writeJob: true }, which restarts it. */
      if (window.__restartOutcome === 'offer') {
        let b = null;
        try { b = JSON.parse(opts && opts.body ? opts.body : 'null'); } catch { b = null; }
        if (b && b.writeJob === true && window.__setupFails) {
          return enc({ outcome: 'refused', steps: [], because: 'Kosmos could not set April up to start on its own (launchd said no), so it was not restarted.' }, 400);
        }
        if (b && b.writeJob === true) return enc({ outcome: 'restarted', steps: [], jobWritten: true });
        return enc({ outcome: 'refused', steps: [], cannotStart: true, noJob: true, canWriteJob: true,
          because: 'Nothing is set up to start April again, so Kosmos cannot restart it yet. Kosmos can set April up to start on its own, then restart it.' }, 400);
      }
      if (window.__restartOutcome === 'refused') {
        return enc({ outcome: 'refused', because: 'It was not started by Kosmos, so we cannot start it again.',
          steps: [{ label: 'close its window', ok: false }] }, 400);
      }
      return enc({ outcome: 'restarted', steps: [] });
    }
    if (/\/api\/agent\/[^/]+\/thread$/.test(u) && method === 'POST') return enc(window.__threadResp);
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
  // Source controls: the interstitial is wired on the rst-go path (RESTART_BUSY_HTML mounted; since
  // #7896 KORB draws its orb, so nothing drives startKLoader here), and it holds on the SHARED floor RESTART_HOLD_MS -- the
  // same constant the model/provider interstitial uses, so the two cannot drift.
  const src = fs.readFileSync(PAGE_PATH, 'utf8');
  const rstGo = src.slice(src.indexOf("getElementById('rst-go').addEventListener"));
  const rstGoBody = rstGo.slice(0, rstGo.indexOf('\n});'));
  check('#2831/#7896: the rst-go handler mounts the interstitial markup (RESTART_BUSY_HTML) and no longer drives startKLoader (KORB draws the orb)',
    /rst-msg'\)\.innerHTML = RESTART_BUSY_HTML/.test(rstGoBody) && !/startKLoader\(/.test(rstGoBody));
  check('#7896: RESTART_BUSY_HTML is the orb interstitial (chgBusyHtml with kOrbWaitHtml chg-restart-k)',
    /const RESTART_BUSY_HTML = chgBusyHtml\('Restarting the agent'\);/.test(src)
      && /const chgBusyHtml = \(line\) => '<span class="chg-restart">'\s*\+ kOrbWaitHtml\('chg-restart-k', '', 88\)/.test(src));
  check('#2831: the rst-go hold reads the SHARED RESTART_HOLD_MS floor (via the __kosmosRestartHoldMs test seam), not a bare literal',
    /window\.__kosmosRestartHoldMs/.test(rstGoBody) && /RESTART_HOLD_MS/.test(rstGoBody));

  let browser;
  try { browser = await playwright.chromium.launch({ headless: !HEADED }); }
  catch (err) {
    console.error('FAIL  render-restart-kloader-2831: could not start a browser'
      + (HEADED ? ' (headed; try HEADED=0).' : '.'));
    console.error('  ' + (err && err.message ? err.message.split('\n')[0] : err));
    process.exit(1);
  }
  const page = await browser.newPage({ viewport: { width: 1100, height: 900 } });
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    if (/ERR_FILE_NOT_FOUND/.test(m.text())) return;   // file:// cannot serve avatars
    pageErrors.push('console: ' + m.text());
  });

  // Pin reduced-motion OFF so KORB turns the orb (under reduce it draws it once and holds it still).
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.addInitScript(initStub);
  await page.goto(PAGE);
  await pastFirstRun(page);

  await page.evaluate(() => {
    RESTART_READY_WINDOW_MS = 800;
    RESTART_READY_POLL_MS = 60;
    LAST = [{ sessionName: 'april', name: 'April', displayName: 'April', role: 'a researcher' }];
    CURRENT = { sessionName: 'april', name: 'April' };
    // A restart button + its stale-notice sibling, exactly the shape noteFor() reads.
    document.querySelectorAll('body > [inert]').forEach((el) => el.removeAttribute('inert'));
    const host = document.createElement('div'); host.id = '__ah';
    host.innerHTML = '<div class="row"><button type="button" data-restart-agent="april">Restart</button>'
      + '<span class="instr-restart-note"></span></div>';
    document.body.appendChild(host);
  });

  const PLACED = 'Restarted, and said hello to wake them. Say hello when you want to talk to them.';

  // #7896: the orb KORB draws in the rst-modal interstitial. ink = pixels with alpha over 20 (a laid-out
  // blank canvas has none); sum hashes the alpha plane so two samples differ only if the orb turned.
  const ORB_CV = '#rst-modal #rst-msg .chg-restart-k.orb-wait > canvas.korb';
  const orbSample = () => page.evaluate((sel) => {
    const kcv = document.querySelector(sel);
    if (!kcv || !kcv.width) return { ink: 0, sum: -1 };
    try {
      const d = kcv.getContext('2d').getImageData(0, 0, kcv.width, kcv.height).data;
      let ink = 0; let sum = 0;
      for (let i = 3; i < d.length; i += 4) { if (d[i] > 20) ink += 1; sum = (sum + d[i] * (i + 1)) % 1000000007; }
      return { ink, sum };
    } catch { return { ink: 0, sum: -1 }; }
  }, ORB_CV);
  // Drawn and turning: two samples 150 ms (about four KORB frames) apart.
  const loaderPaints = async () => {
    const a = await orbSample(); await page.waitForTimeout(150); const b = await orbSample();
    return a.ink > 200 && b.ink > 200 && a.sum !== b.sum;
  };

  // ---- Arm 1: SUCCESS. The loader shows + paints + hides the confirm content while it holds,
  //             then tears down and the receipt reaches the placed line with the say-hello nudge.
  await page.evaluate(() => {
    window.__posted = [];
    window.__restartOutcome = 'restarted';
    // readyAfter=2 (not 1): tick()'s own status call consumes the first poll, so the
    // readiness wait must see a SECOND restarting poll before recovery, or its #2019
    // sawUnready guard never observes the gap and falls to the manual line. Same value
    // render-autohello-2686's success arm uses, for the same reason.
    window.__readyAfterCalls = 2; window.__statusSinceRestart = 0;
    // 800ms hold: comfortably longer than the box's worst-case click latency, so the
    // interstitial reliably outlives the observe step below even under heavy contention.
    // (A tight hold raced: page.click itself can resolve late enough on a loaded box that
    // the hold elapses before the capture, false-redding a correct handler.)
    window.__kosmosRestartHoldMs = 800;
    document.querySelector('#__ah .instr-restart-note').textContent = '';
    openRestartModal(document.querySelector('#__ah [data-restart-agent]'), 'april');
  });
  await page.click('#rst-go');
  // Race-free: wait for the interstitial to actually appear rather than a fixed sleep, then a
  // short beat so KORB has drawn a frame before loaderPaints() reads pixels.
  await page.waitForFunction(
    (sel) => !document.getElementById('rst-modal').hidden && !!document.querySelector(sel),
    ORB_CV, { timeout: 3000 },
  ).catch(() => {});
  await page.waitForTimeout(120);
  const busy = await page.evaluate((sel) => ({
    modalOpen: document.getElementById('rst-modal').hidden === false,
    hasCanvas: !!document.querySelector(sel) && !document.querySelector('#rst-msg canvas.chg-restart-k'),
    restartingText: /Restarting the agent/i.test(document.getElementById('rst-msg').innerHTML),
    keepHidden: document.getElementById('rst-keep').hidden === true,
    goHidden: document.getElementById('rst-go').hidden === true,
    smallHidden: document.getElementById('rst-small').hidden === true,
    costHidden: document.getElementById('rst-cost').hidden === true,
    noReceiptYet: (document.querySelector('#__ah .instr-restart-note').textContent || '') === '',
  }), ORB_CV);
  const busyPaints = await loaderPaints();
  // Hold a reference to the live canvas to prove the success teardown detaches it.
  await page.evaluate((sel) => { window.__kcv = document.querySelector(sel); }, ORB_CV);
  const stillHeld = await page.evaluate(() => {
    // still inside the hold: interstitial up, receipt not written yet
    return /Restarting the agent/i.test(document.getElementById('rst-msg').innerHTML)
      && (document.querySelector('#__ah .instr-restart-note').textContent || '') === '';
  });
  await page.waitForFunction(() => {
    const t = (document.querySelector('#__ah .instr-restart-note') || {}).textContent || '';
    return t && !/Waking them/.test(t);
  }, { timeout: 4000 }).catch(() => {});
  const done = await page.evaluate(() => ({
    note: (document.querySelector('#__ah .instr-restart-note') || {}).textContent || '',
    modalHidden: document.getElementById('rst-modal').hidden === true,
    hadCanvas: !!window.__kcv,
    canvasDetached: !!(window.__kcv && !window.__kcv.isConnected),
    threadCalls: window.__posted.filter((p) => /\/api\/agent\/[^/]+\/thread$/.test(p.url) && p.method === 'POST').length,
  }));

  check('SUCCESS: the KOSMOS orb mounts in the restart dialog (no K canvas) and its canvas.korb has ink and is turning while it holds',
    busy.hasCanvas && busyPaints && busy.restartingText, JSON.stringify(busy) + ' paints=' + busyPaints);
  check('SUCCESS: the confirm content (Restart/Leave-running buttons, the two sentences) is HIDDEN behind the interstitial',
    busy.keepHidden && busy.goHidden && busy.smallHidden && busy.costHidden, JSON.stringify(busy));
  check('SUCCESS: nothing is claimed while the loader holds (no receipt yet)', busy.noReceiptYet && stillHeld,
    'noReceiptYet=' + busy.noReceiptYet + ' stillHeld=' + stillHeld);
  check('SUCCESS: exactly one auto-hello is sent after the restart (the #2686 behavior is preserved)',
    done.threadCalls === 1, 'calls=' + done.threadCalls);
  check('SUCCESS: the receipt reaches the placed line WITH the say-hello nudge (#2831)', done.note === PLACED, JSON.stringify(done.note));
  check('SUCCESS: the modal closes and the orb canvas is DETACHED afterwards (KORB lets it go, no leak)',
    done.modalHidden && !!done.hadCanvas && done.canvasDetached, JSON.stringify(done));

  // ---- Arm 1b: DISMISSAL IS BLOCKED WHILE THE INTERSTITIAL HOLDS (#2831 W1). The restart is
  //             already POSTed, so Escape and a backdrop click must NOT close the modal -- "leave
  //             it running" is no longer available. A long hold gives a comfortable window to try
  //             both, then the restart is allowed to complete normally.
  await page.evaluate(() => {
    window.__posted = [];
    window.__restartOutcome = 'restarted';
    window.__readyAfterCalls = 2; window.__statusSinceRestart = 0;
    window.__kosmosRestartHoldMs = 900;   // comfortable window to attempt a dismissal mid-hold
    document.querySelector('#__ah .instr-restart-note').textContent = '';
    openRestartModal(document.querySelector('#__ah [data-restart-agent]'), 'april');
  });
  await page.click('#rst-go');
  await page.waitForTimeout(120);           // inside the 900ms hold, interstitial up
  await page.keyboard.press('Escape');      // must be a no-op while RST_BUSY
  await page.evaluate(() => {                // backdrop click must be a no-op too
    const m = document.getElementById('rst-modal');
    m.dispatchEvent(new MouseEvent('click', { bubbles: true }));   // e.target === #rst-modal
  });
  await page.waitForTimeout(60);
  const duringDismiss = await page.evaluate(() => {
    // #2831 W3-followup: during the interstitial both confirm buttons are hidden, so the
    // Tab-trap has no reachable control. The modal has no `inert` background, so the handler
    // must preventDefault on Tab or the browser moves focus to the board behind the dialog.
    // A synthetic cancelable Tab keydown lets us read defaultPrevented deterministically (a
    // real page.keyboard.press would depend on document tab order); before the fix the empty
    // return left it false and focus escaped.
    const ev = new KeyboardEvent('keydown', { key: 'Tab', cancelable: true, bubbles: true });
    document.dispatchEvent(ev);
    return {
      modalOpen: document.getElementById('rst-modal').hidden === false,
      loaderStillUp: /Restarting the agent/i.test(document.getElementById('rst-msg').innerHTML),
      busyFlag: (typeof RST_BUSY !== 'undefined') ? RST_BUSY : null,
      tabContained: ev.defaultPrevented === true,
    };
  });
  // Then let it finish and confirm it still resolves normally (the guard did not wedge it shut).
  await page.waitForFunction(() => {
    const t = (document.querySelector('#__ah .instr-restart-note') || {}).textContent || '';
    return t && !/Waking them/.test(t);
  }, { timeout: 4000 }).catch(() => {});
  const afterDismiss = await page.evaluate(() => ({
    modalHidden: document.getElementById('rst-modal').hidden === true,
    busyFlag: (typeof RST_BUSY !== 'undefined') ? RST_BUSY : null,
    note: (document.querySelector('#__ah .instr-restart-note') || {}).textContent || '',
  }));
  check('DISMISS-BLOCKED: Escape and a backdrop click during the hold do NOT close the modal (the restart is committed)',
    duringDismiss.modalOpen && duringDismiss.loaderStillUp && duringDismiss.busyFlag === true, JSON.stringify(duringDismiss));
  check('DISMISS-BLOCKED: Tab is contained during the interstitial (preventDefault) rather than escaping to the board behind the aria-modal',
    duringDismiss.tabContained === true, JSON.stringify(duringDismiss));
  check('DISMISS-BLOCKED: after the restart resolves the modal closes and the busy flag is cleared (the guard did not wedge it shut)',
    afterDismiss.modalHidden && afterDismiss.busyFlag === false && afterDismiss.note === PLACED, JSON.stringify(afterDismiss));

  // ---- Arm 2: REFUSED. No hold on failure -- the failure line shows at once even with a LONG
  //             hold set, the confirm controls come back, and no orb (or K canvas) is left mounted.
  await page.evaluate(() => {
    window.__posted = [];
    window.__restartOutcome = 'refused';
    window.__kosmosRestartHoldMs = 5000;   // if the failure path (wrongly) held, this arm would time out
    document.querySelector('#__ah .instr-restart-note').textContent = '';
    openRestartModal(document.querySelector('#__ah [data-restart-agent]'), 'april');
  });
  const clickAt = Date.now();
  await page.click('#rst-go');
  await page.waitForFunction(() => /cannot start it again/i.test(document.getElementById('rst-msg').textContent || ''),
    { timeout: 3000 }).catch(() => {});
  const failMs = Date.now() - clickAt;
  const refused = await page.evaluate(() => ({
    failLine: /cannot start it again/i.test(document.getElementById('rst-msg').textContent || ''),
    noCanvas: !document.querySelector('#rst-msg .chg-restart-k') && !document.querySelector('#rst-msg canvas.korb'),
    goBack: document.getElementById('rst-go').hidden === false && document.getElementById('rst-go').disabled === false,
    modalStillOpen: document.getElementById('rst-modal').hidden === false,
    note: (document.querySelector('#__ah .instr-restart-note') || {}).textContent || '',
  }));
  check('REFUSED: the failure line shows WELL under the 5000ms hold -- a failure does not hold the loader',
    refused.failLine && failMs < 3000, 'failLine=' + refused.failLine + ' ms=' + failMs);
  check('REFUSED: the loader is torn down and the confirm controls are restored so the person can retry',
    refused.noCanvas && refused.goBack && refused.modalStillOpen, JSON.stringify(refused));
  check('REFUSED: no false auto-hello receipt is written for a restart that did not take', refused.note === '', JSON.stringify(refused.note));
  const refusedGoText = await page.evaluate(() => document.getElementById('rst-go').textContent);   // kosmos#8724's control

  // ---- Arm 3 (kosmos#8724): a window linked by hand with no launch job. The refusal offers to set it up; the button
  //             then says "Set up and restart", and its next press sends writeJob and restarts. A plain refusal
  //             (arm 2) never relabels it, and a fresh open takes the offer back.
  await page.evaluate(() => {
    window.__posted = [];
    window.__restartOutcome = 'offer';
    window.__kosmosRestartHoldMs = 50;
    document.querySelector('#__ah .instr-restart-note').textContent = '';
    openRestartModal(document.querySelector('#__ah [data-restart-agent]'), 'april');
  });
  await page.click('#rst-go');
  await page.waitForFunction(() => /Nothing is set up to start April/.test(document.getElementById('rst-msg').textContent || ''), { timeout: 3000 }).catch(() => {});
  const offered = await page.evaluate(() => ({
    line: document.getElementById('rst-msg').textContent || '',
    go: document.getElementById('rst-go').textContent,
    goUsable: document.getElementById('rst-go').hidden === false && document.getElementById('rst-go').disabled === false,
    handoffHidden: document.getElementById('rst-handoff-go').hidden === true,
    bodies: window.__posted.filter((x) => /\/restart$/.test(x.url)).map((x) => x.body),
  }));
  check('#8724 OFFER: the refusal says nothing is set up to start it and that Kosmos can set it up, then restart it',
    /Nothing is set up to start April/.test(offered.line) && /set April up to start on its own, then restart it/.test(offered.line), JSON.stringify(offered));
  check('#8724 OFFER: the hand-off button steps aside (it would send a plain restart)', offered.handoffHidden, JSON.stringify(offered));
  check('#8724 OFFER: the button now says what its next press does, and is usable',
    offered.go === 'Set up and restart' && offered.goUsable, JSON.stringify(offered));
  check('#8724 OFFER: the first press did not ask for a job (no writeJob without the offer)',
    offered.bodies.length === 1 && !/writeJob/.test(String(offered.bodies[0] || '')), JSON.stringify(offered.bodies));
  await page.click('#rst-go');
  await page.waitForFunction(() => document.getElementById('rst-modal').hidden === true, { timeout: 4000 }).catch(() => {});
  const setUp = await page.evaluate(() => ({
    bodies: window.__posted.filter((x) => /\/restart$/.test(x.url)).map((x) => x.body),
    closed: document.getElementById('rst-modal').hidden === true,
  }));
  check('#8724 SET UP: the second press sends { writeJob: true } and the restart goes through',
    setUp.bodies.length === 2 && JSON.parse(setUp.bodies[1] || '{}').writeJob === true && setUp.closed, JSON.stringify(setUp));
  await page.evaluate(() => { openRestartModal(document.querySelector('#__ah [data-restart-agent]'), 'april'); });
  const reopened = await page.evaluate(() => ({ go: document.getElementById('rst-go').textContent, flag: typeof RST_WRITE_JOB !== 'undefined' ? RST_WRITE_JOB : null }));
  check('#8724 REOPEN: a fresh open is a plain Restart again (the offer does not carry over)',
    /^Restart /.test(reopened.go) && reopened.flag === false, JSON.stringify(reopened));
  // A set-up that fails: the next refusal withdraws the offer, and the button is plain Restart again, label and press.
  await page.evaluate(() => { window.__setupFails = true; window.__posted = []; });
  await page.click('#rst-go');   // plain press on the reopened dialog: the offer again
  await page.waitForFunction(() => document.getElementById('rst-go').textContent === 'Set up and restart', { timeout: 3000 }).catch(() => {});
  await page.click('#rst-go');   // Set up and restart, which fails
  await page.waitForFunction(() => /launchd said no/.test(document.getElementById('rst-msg').textContent || ''), { timeout: 3000 }).catch(() => {});
  const failedSetup = await page.evaluate(() => ({
    line: document.getElementById('rst-msg').textContent || '',
    go: document.getElementById('rst-go').textContent,
    flag: typeof RST_WRITE_JOB !== 'undefined' ? RST_WRITE_JOB : null,
    bodies: window.__posted.filter((x) => /\/restart$/.test(x.url)).map((x) => x.body),
  }));
  check('#8724 FAILED SET-UP: the reason shows, and the button is plain Restart again (label and press agree)',
    /launchd said no/.test(failedSetup.line) && /^Restart /.test(failedSetup.go) && failedSetup.flag === false
      && failedSetup.bodies.length === 2 && JSON.parse(failedSetup.bodies[1] || '{}').writeJob === true, JSON.stringify(failedSetup));
  await page.evaluate(() => { window.__setupFails = false; document.getElementById('rst-keep').click(); });
  check('#8724 CONTROL: the plain refusal in arm 2 left the button as Restart (only canWriteJob relabels it)',
    refusedGoText !== 'Set up and restart' && /^Restart /.test(refusedGoText), refusedGoText);

  if (pageErrors.length) check('no page/console errors during the run', false, pageErrors.join(' | '));
  else check('no page/console errors during the run', true);

  await browser.close();
  if (problems.length) {
    console.error('render-restart-kloader-2831: ' + problems.length + ' problem(s)');
    for (const p of problems) console.error('  FAIL  ' + p);
    process.exit(1);
  }
  console.log('render-restart-kloader-2831: the explicit restart-from-here (rst-go) path plays the restart interstitial with the turning KOSMOS orb (RESTART_BUSY_HTML, drawn by KORB, #7896) held on the shared RESTART_HOLD_MS floor with the confirm content hidden, then tears it down and lands the #2686 auto-hello receipt on the placed line WITH the say-hello nudge; a refused restart does not hold, shows the failure line, and restores the controls.');
})().catch((err) => {
  console.error('FAIL  render-restart-kloader-2831: the check itself threw: '
    + (err && err.message ? err.message.split('\n')[0] : err));
  process.exit(1);
});
