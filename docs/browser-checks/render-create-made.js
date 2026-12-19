// Browser-check-surface: made-mark cstep-made
/**
 * The last step of Create an agent: what a person sees while it is being made,
 * and what they are handed when it is.
 *
 * 🔑 IT DRIVES THE REAL CREATE BUTTON, which is the only way to reach this
 * screen, so the server MUST be in dry run. See the README.
 *
 * ⚠️ AND IT ANSWERS `/api/status` ITSELF FOR THE SUCCESS RUN. A dry-run
 * creation writes nothing and starts nothing, so the board can never see the
 * agent and the flow would always take its timed-out branch. The invitation is
 * shown only when the board HAS seen it running, which is the behaviour most
 * worth pinning, so the roster is answered with an agent it can see. Everything
 * else on the page is the real thing.
 *
 * 🛑 THE ONE ASSERTION THAT IS ABOUT TRUTH RATHER THAN LAYOUT: the mark
 * completes into a tick on the success branch and NOT on the timed-out one. A
 * mark that finished on a timer would be a check that cannot fail, which is the
 * shape this whole screen exists to refuse.
 *
 * Run: see the README in this directory.
 */
'use strict';

const { marketplaceOff } = require('./lib-marketplace-off.js');   // kosmos#11111: this check is about the plain choice
const { chromium } = require('playwright');

const BASE = process.argv[2] || 'http://127.0.0.1:4399';

/* 🛑 IT REFUSES TO RUN WITHOUT A DELIBERATE ACT, because it presses the real
   Create button and the server has no way to tell a caller it is in dry run.
   Against an ordinary board this would spawn a session and install a launch job
   for an agent nobody asked for. A flag is not proof -- nothing here can prove
   it -- but it is the difference between a mistake and a decision. */
if (process.argv[3] !== '--yes-dry-run') {
  console.error('render-create-made.js presses Create for real.');
  console.error('Start the server with AGENT_WORKFORCE_DRY_RUN=1 and every root sandboxed,');
  console.error('then re-run with: node docs/browser-checks/render-create-made.js <base> --yes-dry-run');
  process.exit(2);
}

const results = [];
function check(name, pass, detail) {
  results.push({ name, pass: Boolean(pass), detail });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`);
}

/* The roster answer that makes the board able to see the new agent. */
const SEEN = `(() => {
  const real = window.fetch;
  window.fetch = async (u, o) => {
    const res = await real(u, o);
    if (String(u).startsWith('/api/status')) {
      const j = await res.clone().json().catch(() => null);
      if (j) {
        j.agents = (j.agents || []).concat([{ sessionName: 'anna', name: 'Anna',
          isAgentSession: true, isNamedOurs: true, state: 'idle' }]);
        return new Response(JSON.stringify(j), { status: 200,
          headers: { 'content-type': 'application/json' } });
      }
    }
    return res;
  };
})()`;

/* A canvas that has had something drawn on it, and roughly what colour. Reading
   pixels is the only way to tell a finished mark from a working one: both are
   the same element with the same size at the same place. */
const INK = `(() => {
  /* #7896 (Josh 11-06 12:29): the KOSMOS orb shows while the agent is made (its canvas.korb), and a clean finish
     turns the same canvas's dots into the green tick (KORB.finish). #made-mark is only its holder now. */
  const cv = document.querySelector('#cstep-made #made-mark .made-orb canvas.korb');
  /* #1948: guard a 0-sized canvas -- getImageData throws IndexSizeError on width/height
     of 0, which inside a waitForFunction rejects the wait and inside an evaluate escapes
     to the outer catch as a raw stack. Treat "no canvas / not sized yet" as no ink. */
  if (!cv || !cv.width || !cv.height) return { n: 0 };
  const g = cv.getContext('2d');
  const d = g.getImageData(0, 0, cv.width, cv.height).data;
  let n = 0; let r = 0; let gg = 0; let b = 0;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 40) continue;
    n += 1; r += d[i]; gg += d[i + 1]; b += d[i + 2];
  }
  return n ? { n, r: r / n, g: gg / n, b: b / n } : { n: 0 };
})()`;

async function makeAnna(page, { seen }) {
  await page.goto(BASE + '/?tab=create', { waitUntil: 'load' });
  await page.click('#cstep-kind [data-path="single"]');   // #4556: New Agent opens on the three-way choice; Single leads to the role screen
  await page.waitForSelector('#pick-pm:not([hidden])', { timeout: 8000 });
  if (seen) await page.evaluate(SEEN);
  await page.evaluate(() => {
    document.getElementById('pick-pm').click();
    document.getElementById('role-next').click();
  });
  await page.waitForTimeout(300);
  await page.fill('#create-name', 'Anna');
  await page.click('#create-go');
}

(async () => {
  const browser = await chromium.launch({ headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 1000 } });
  const page = await ctx.newPage();
  await marketplaceOff(page);
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.message)));

  /* ---- while it is being made ------------------------------------------ */
  await makeAnna(page, { seen: true });
  /* #1934: SYNC on the making animation actually starting, not a fixed sleep. The
     old `waitForTimeout(500)` was a bet that at 500ms the rows would be arriving;
     on a fast or loaded machine it landed BEFORE they rendered (0 rows, heading
     still "Making it", 0 mark ink) and the mid-state assertions raced red. That is
     the THIRD retune of this one sleep (4.2s in #913, 500ms in #1166), so this
     removes the fixed-sleep pattern rather than retuning it again.
     🔑 THE SYNC IS NOT THE ASSERTION. We wait only for "a progress row exists",
     then assert the INDEPENDENT properties that must hold while it is being made:
     the heading names the agent ("Making Anna", not the generic "Making it" -- the
     exact substitution bug this flake was masking), the mark is drawing, and a row
     is still working so we caught it mid-flight rather than after it settled. None
     of those is implied by "a row exists", so each can still fail. */
  /* SYNC on BOTH a progress row AND the mark having drawn (>200 ink), because they
     are INDEPENDENT animations: the create-go handler calls startMadeMark (the orb)
     just before revealMade paces in the rows, but the mark draws on the next rAF
     frame while the first row can paint synchronously -- so a row can exist with the
     mark still at 0. Syncing on the row alone would let "the mark is drawing" race
     red, the very flake class this fixes. Waiting for both makes the mid-state
     genuinely underway before we sample, and it moves the mark-drawing CHECK into
     the sync: if the mark never draws, this times out and the catch emits a FAIL,
     so a dead mark still reds -- it is no longer a separate raced assertion below.
     20000ms, matching the never-seen arm: this arm presses the same real Create
     button in the same sandbox and incurs the SAME #1916 ~7s probe latency (making
     draws at ~8s); 8000ms sat on that boundary and would time out under load. On
     timeout, emit a labelled FAIL rather than throwing a raw stack (the file's own
     made-hello wait models this). */
  try {
    await page.waitForFunction((inkSrc) => {
      const s = document.getElementById('cstep-made');
      if (!s || s.hidden || s.querySelectorAll('.tick').length === 0) return false;
      return eval(inkSrc).n > 200; // the mark has visibly drawn, not just started
    }, INK, { timeout: 20000 });
  } catch {
    check('the making starts and its mark is drawing within 20s, so the mid-state assertions mean something',
      false, 'no progress row appeared, or the mark never drew -- the screen never entered the mid-making state');
  }

  const early = await page.evaluate((inkSrc) => {
    const step = document.getElementById('cstep-made');
    const cs = getComputedStyle(step);
    const rows = Array.from(step.querySelectorAll('.tick'));
    const box = step.getBoundingClientRect();
    return {
      onScreen: !step.hidden && box.width > 0,
      /* No card: the page ground shows through and no border is drawn. */
      bordered: parseFloat(cs.borderTopWidth) > 0 || cs.boxShadow !== 'none',
      centred: Math.abs((box.left + box.right) / 2 - window.innerWidth / 2) < 24,
      head: document.getElementById('made-head').textContent,
      rows: rows.length,
      working: rows.filter((r) => r.classList.contains('working')).length,
      markInk: eval(inkSrc).n,
      helloHidden: document.getElementById('made-hello').hidden,
      /* The background-item explanation is gone from the page entirely. */
      bg: Boolean(document.getElementById('made-bg')),
    };
  }, INK);

  check('the last step is on screen and centred', early.onScreen && early.centred);
  check('it is not in a card any more', !early.bordered);
  check('it is headed with the name being made', /making anna/i.test(early.head), JSON.stringify(early.head));
  /* The mark-is-drawing check is NOT re-asserted here: `markInk > 200` is now the wait
     condition above, so asserting it would be a tautology. A mark that never draws is
     caught instead by that sync timing out into the labelled FAIL. `markInk` is still
     reported in the detail below for diagnosis. */
  /* NOT `rows > 0` -- that is now the wait condition above, so asserting it would be
     a tautology (a check that cannot fail). `working > 0` is independent: a row can
     exist and already be done. It holds because we synced to the animation's START,
     where the first row is still working; it fails if the making was caught after it
     settled or if the rows never enter a working state. */
  check('a row is still working, so the making was caught mid-flight (not after it settled)',
    early.working > 0, `${early.working} of ${early.rows} still working`);
  check('the invitation is NOT offered while it is still being made', early.helloHidden);
  check('the background-item explanation is gone', !early.bg);

  /* ---- and when the board can see it ------------------------------------ */
  /* 🛑 WAIT FOR THE SCREEN TO SETTLE, NOT FOR 4.2 SECONDS (#913). This was a
     fixed sleep, which is a bet that the making finishes in that time. Under
     load it does not, every assertion below then reads a screen that is still
     working, and the runner's retry passes on a quieter second attempt -- the
     exact "fails once, passes on retry" this card was opened about. The screen
     was never the racy half; the check was.
     ⭐ THE SETTLED CONDITION IS THE FILE'S OWN: the assertion four lines above
     says the invitation is NOT offered while it is still being made, so the
     invitation appearing IS completion. No new concept, just waited for.
     ⚠️ AND IT FAILS LOUDLY IF IT NEVER SETTLES rather than falling through to
     assert on a half-built screen, which would report the timeout as whichever
     assertion happened to notice first.
     🛑 THE SLEEP IN THE "never sees it" ARM BELOW MUST STAY A SLEEP. That one
     asserts a NEGATIVE, and you cannot wait for nothing to happen: replacing
     it would make the file's own control vacuous. The two sleeps look
     identical and only one of them may be touched. */
  /* 🛑 TWO CONDITIONS, AND MY FIRST VERSION ONLY WAITED FOR THE FIRST. Waiting
     for the invitation alone made "the mark has turned into a green tick" fail:
     the invitation appears BEFORE the mark finishes animating, and the 4.2s
     sleep had been covering both. Caught by running the unmodified check
     through the same harness: 18 pass / 0 fail against my 17 / 1.
     ⚠️ AND THE MARK IS NOT WAITED FOR BY COLOUR, DELIBERATELY. Waiting for it
     to be green and then asserting it is green cannot fail: it would time out
     instead, and a timeout is not a verdict about the product. So the wait is
     for the drawing to STOP CHANGING, and the assertion below still decides
     whether what it settled on is a green tick. */
  try {
    await page.waitForFunction(
      () => { const h = document.getElementById('made-hello'); return h && !h.hidden; },
      null, { timeout: 20000 });
  } catch {
    check('the making screen offered the invitation within 20s, so the assertions below mean something',
      false, 'it never appeared; everything after this would be reading a screen still being made');
  }
  {
    // The mark is a canvas/animation: settled means two identical samples.
    const sample = () => page.evaluate((src) => JSON.stringify(eval(src)), INK);
    let prev = await sample();
    for (let i = 0; i < 40; i++) {
      await page.waitForTimeout(150);
      const now = await sample();
      if (now === prev) break;
      prev = now;
    }
  }
  const done = await page.evaluate((inkSrc) => {
    const step = document.getElementById('cstep-made');
    const rows = Array.from(step.querySelectorAll('.tick'));
    const go = document.getElementById('made-hello-go');
    return {
      head: document.getElementById('made-head').textContent,
      labels: rows.map((r) => r.textContent.replace(/^[^a-z]*/i, '')),
      working: rows.filter((r) => r.classList.contains('working')).length,
      hello: document.getElementById('made-hello').hidden
        ? null : document.getElementById('made-hello-say').textContent,
      btn: go.textContent,
      goesTo: go.dataset.agent,
      /* 4bf7d95 removed the See-it-under-Agents button outright (the two
         endings that are not success got true offers); the assertion is
         now that no such button exists, not that a hidden one is hidden. */
      noDoneButton: !document.getElementById('made-done'),
      ink: eval(inkSrc),
    };
  }, INK);

  check('every row has resolved', done.working === 0);
  /* 🔑 FIVE ROWS, AND THE COUNT IS THE ASSERTION. Josh asked for the project
     rows and the board-watch row to go; a check that only looked at the five it
     wanted would pass with a sixth sitting underneath them. */
  check('five rows, and only five', done.labels.length === 5, done.labels.join(' | '));
  check('none of them is about a project or about the board watching',
    !done.labels.some((l) => /project|board/i.test(l)), done.labels.join(' | '));
  check('the heading becomes the agent running', /anna is running/i.test(done.head),
    JSON.stringify(done.head));
  /* 🛑 THE COPY REVERSED ON 2026-08-22 AND THIS CHECK IS THE RECORD OF WHY. It
     asserted the invitation did NOT say "activate": an agent is running from the
     moment it is made and has simply never been given anything to do, so the
     word describes a switch that is not there. Mona Lisa ruled it, I built it,
     and Josh overruled us both with the only evidence anybody had -- ten agents
     of his own: "Unless I go say hello to them, they don't start."
     ⚠️ SO THE ASSERTION IS INVERTED RATHER THAN DELETED. If the mechanism is ever
     pinned down and the word turns out to be wrong after all, this line is where
     the argument is kept. */
  /* #858 (Josh, 2026-08-25 10:28): "Let's put 'hello' in quotation marks
     so it's like 'Say "hello" to your agent to activate it on Kosmos'." */
  check('the invitation asks for the hello, in his words, "hello" quoted as he asked',
    done.hello && /say .hello. to your agent to activate it on kosmos/i.test(done.hello),
    JSON.stringify(done.hello));
  check('the button names the agent, with the capital he asked for',
    done.btn === 'Say Hello to Anna' && done.goesTo === 'anna', JSON.stringify(done.btn));
  /* One button on the success path: no "See it under Agents" sending somebody
     back to a list to find the agent they just made. */
  check('the only way on is straight to the agent: no See-it-under-Agents button exists', done.noDoneButton === true,
    `a made-done element is on the page again`);
  /* The mark completed: same dots, now green. */
  check('the mark has turned into a green tick',
    done.ink.n > 200 && done.ink.g > done.ink.r + 20 && done.ink.g > done.ink.b + 20,
    `r${Math.round(done.ink.r)} g${Math.round(done.ink.g)} b${Math.round(done.ink.b)} over ${done.ink.n}px`);

  /* ---- and when the board never sees it --------------------------------- */
  /* 🛑 THE CONTROL FOR THE LINE ABOVE. Without it, a mark that completed on a
     timer would pass every assertion in this file. Dry run creates nothing, so
     leaving the roster alone is exactly the "it never came up" case. */
  await makeAnna(page, { seen: false });
  /* #1934: SYNC on the making STARTING before the settle-sleep. #1916 added a real
     `claude -p` liveness probe at create; against a not-live account (the sandbox
     case) it blocks the create response for ~7s before failing open and proceeding,
     so a bare 4200ms from create-go now lands BEFORE the making even starts (measured:
     mark 0 ink at 6s, drawing at 8s) and the mark reads 0 for a reason that is timing,
     not rendering. Waiting for the mark to BEGIN drawing is a POSITIVE sync that
     absorbs that variable latency -- it does not violate the rule below, because the
     rule protects the SETTLE-SLEEP (the negative assertions), which stays, now
     anchored after the sync so it measures the settled state rather than the probe. */
  try {
    await page.waitForFunction(() => {
      const s = document.getElementById('cstep-made');
      const cv = document.querySelector('#cstep-made #made-mark .made-orb canvas.korb');   // #7896: the orb, which becomes the tick
      if (!s || s.hidden || !cv || !cv.width || !cv.height) return false; // width/height: getImageData throws on a 0-sized canvas
      const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
      for (let i = 3; i < d.length; i += 4) if (d[i] >= 40) return true; // any opaque pixel
      return false;
    }, { timeout: 20000 });
  } catch {
    check('the never-seen making starts within 20s, so the control below means something',
      false, 'the mark never began drawing; the control cannot judge a mark that never appeared');
  }
  /* 🛑 THIS SLEEP STAYS (see the rule above the seen-arm). The assertions below are
     NEGATIVES -- no greeting is offered, the mark never completes into a tick -- and
     you cannot wait for something that will never happen. The sleep gives the board
     every chance to appear and complete the mark; that it does neither is the point. */
  await page.waitForTimeout(4200);
  const never = await page.evaluate((inkSrc) => ({
    hello: document.getElementById('made-hello').hidden,
    ink: eval(inkSrc),
  }), INK);
  check('an agent the board never sees is not offered a greeting', never.hello);
  /* The load-bearing half is `!green`: the mark keeps SPINNING (n>0, it was drawing
     at the sync and never stops without a board confirmation) but never COMPLETES
     into the green tick. `n>0` guards against reading a NaN colour off an empty
     canvas rather than the amber spinner the control is about. */
  check('and its mark does NOT complete into a tick',
    never.ink.n > 0 && !(never.ink.g > never.ink.r + 20),
    `r${Math.round(never.ink.r)} g${Math.round(never.ink.g)} b${Math.round(never.ink.b)}`);

  check('no page errors', errors.length === 0, errors.join(' | ').slice(0, 160));
  await browser.close();

  const failed = results.filter((r) => !r.pass);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  if (failed.length) { failed.forEach((f) => console.log('  FAIL  ' + f.name + '  ' + (f.detail || ''))); process.exit(1); }
})().catch((e) => { console.error(e); process.exit(1); });
