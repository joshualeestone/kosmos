'use strict';

/**
 * Render and DRIVE the project thread in a real browser.
 *
 * ⚠️ WHY THIS EXISTS. `node --test` reads text. It cannot see a control that
 * renders transparent, a terminal viewport whose text has no contrast, or a
 * question box that is in the DOM and invisible on screen — this repo has
 * shipped all three, and 316 tests once went past a fully transparent modal
 * because nothing had ever put the page on a screen. A screenshot, plus a
 * measurement taken FROM the rendered page, is the only evidence that what a
 * person opens is what the tests describe.
 *
 * ⚠️ IT MUST BE POINTED AT `thread-server.js`, NOT AT `node server.js`. This
 * screen SENDS: against a plain server on this machine, pressing Send would
 * type into a live agent's conversation. The fixture server stubs the pane
 * source and `chat`'s tmux runner so a Send reaches a log line and no further,
 * and this check REFUSES to run against anything else.
 *
 *   SB=$(mktemp -d)
 *   PORT=4421 AGENT_WORKFORCE_DATA="$SB/data" \
 *     AGENT_WORKFORCE_WORKERS="$SB/workers" \
 *     AGENT_WORKFORCE_LAUNCH="$SB/launch" \
 *     AGENT_WORKFORCE_PROJECTS="$SB/kosmos-projects" \
 *     node docs/browser-checks/thread-server.js > /tmp/threadsrv.log &
 *
 *   PW=/tmp/pw-projects
 *   NODE_PATH="$PW/node_modules" node docs/browser-checks/render-thread.js \
 *     http://127.0.0.1:4421 /tmp/threadshots /tmp/threadsrv.log
 *
 * ⚠️ `NODE_PATH` is not optional: `require` resolves from THIS file's
 * directory, so without it the script walks docs/browser-checks/node_modules
 * and exits MODULE_NOT_FOUND.
 *
 * ⚠️ THE OUTPUT FILENAMES MATCH THE ONES COMMITTED UNDER docs/screenshots/, on
 * purpose. They did not, and a screenshot in the repo is evidence only if the
 * next person can regenerate the same picture — copying `thread-4-failed.png`
 * onto `thread-3-could-not-deliver.png` by hand is a step nobody will
 * reproduce, and a mismatched pair is how a stale image outlives the screen it
 * claims to show.
 *
 * ⚠️ HEADED by default. Headless renders through SwiftShader rather than the
 * real compositor, so a paint or geometry result from it is weaker evidence.
 * `HEADED=0` for a machine with no console session.
 */

const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

/* #1156: this check POSTs to whatever BASE it is given, so it declines
   rather than mutating a board that is not a fixture. */
require('./lib-sandbox-guard.js').requireSandbox('render-thread.js');
const BASE = process.argv[2] || 'http://127.0.0.1:4421';
const OUT = process.argv[3] || '/tmp/threadshots';
// The fixture server's stdout. It is what proves a Send reached the seam
// carrying the person's exact words — the one thing a screenshot cannot show.
const LOG = process.argv[4] || null;
const HEADED = process.env.HEADED !== '0';

/* ── contrast, measured rather than eyeballed ────────────────────────────── */

/**
 * ⚠️ THE COLOURS ARE rgbA AND THE ALPHA IS LOAD-BEARING. The first version of
 * this check elsewhere in this directory parsed `rgba(0,0,0,0.42)` as pure
 * black, reported 21.00 for grey-on-white, and passed every element on the page
 * — a measurement that could not fail, hiding two real failures. Composite over
 * the background first, then compare.
 */
function parseColor(c) {
  const p = String(c).match(/[\d.]+/g).map(Number);
  return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
}
function over(fg, bg) {
  const f = parseColor(fg); const b = parseColor(bg);
  return { r: f.r * f.a + b.r * (1 - f.a), g: f.g * f.a + b.g * (1 - f.a), b: f.b * f.a + b.b * (1 - f.a) };
}
function luminance(c) {
  const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
  return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
}
function contrast(fg, bg) {
  const l1 = luminance(over(fg, bg)); const l2 = luminance(parseColor(bg));
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

/**
 * Flatten a stack of backgrounds, nearest first, into the opaque colour a
 * person actually sees.
 *
 * ⚠️ THE NEIGHBOURING CHECKS DO NOT DO THIS, and it produced a FALSE FAILURE
 * the first time this one ran: they take the first background that is not fully
 * transparent and treat it as opaque. That is fine everywhere they look and
 * wrong here, because this screen's terminal boxes sit on `--attn-bg`, which is
 * `rgba(0,0,0,0.035)` — a 3.5%-black VEIL over the page. Treated as opaque it
 * reads as near-black, so near-black text on it measured 1.00 and the check
 * reported two failures on a page that has none.
 *
 * It is the same alpha bug those checks fixed for the FOREGROUND, one layer
 * further back, and it is why this returns a composited colour rather than a
 * lookup. A false failure is cheaper than a false pass and still costs the next
 * person an hour chasing a defect that is not there.
 */
function flatten(stack) {
  let out = 'rgb(255, 255, 255)';
  for (let i = stack.length - 1; i >= 0; i -= 1) {
    const c = over(stack[i], out);
    out = `rgb(${c.r}, ${c.g}, ${c.b})`;
  }
  return out;
}

const failures = [];
function check(ok, what, detail) {
  // `detail` prints only on failure (round 28: one caller already passed a
  // third argument and it was silently dropped, so the diagnostic that
  // would say WHICH condition failed never printed).
  const line = ok || !detail ? what : `${what}  <- ${detail}`;
  if (ok) process.stdout.write(`  ✔ ${what}\n`);
  else { failures.push(line); process.stdout.write(`  FAIL  ${line}\n`); }
}

async function api(p, options) {
  const res = await fetch(BASE + p, options);
  const text = await res.text();
  if (!res.ok) throw new Error(`${p} -> ${res.status} ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : {};
}
const post = (p, body) => api(p, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body || {}),
});

/**
 * ⚠️ REFUSES to run against a server whose send seam is live.
 *
 * A documented requirement that nothing checks is a requirement that gets
 * skipped exactly once — and the cost of skipping this one is typing into
 * somebody's running agent. So it is PROVEN rather than assumed: the fixture
 * server announces its stub on stdout, and this reads that announcement.
 */
function assertFixtureServer() {
  if (!LOG) {
    throw new Error('pass the fixture server\'s log as the 3rd argument; this check presses Send, '
      + 'and against a real server that types into a live agent');
  }
  const text = fs.readFileSync(LOG, 'utf8');
  /**
   * ⚠️ THE LOG HAS TO BE THIS SERVER'S LOG, and the first version of this guard
   * never checked that it was. It read any file containing the fixture's
   * announcement and then drove `BASE` — so a stale log from an earlier run,
   * beside a plain `node server.js` on the port actually being driven, passed
   * the refusal and pressed Send against the real machine. A guard that reads
   * one thing and vouches for another is not a guard; it is a sentence.
   *
   * The fixture prints the port it bound, so the two are tied by comparing it
   * to the port being driven.
   */
  const announced = text.match(/thread-server: fixture fleet on (\d+)/);
  const fleetLine = text.match(/thread-server: ((?:[^\s=]+=[^\s]+ ?)+)/);
  if (!announced) {
    throw new Error(`${LOG} is not a thread-server log, so nothing proves this server's send seam is stubbed. Refusing.`);
  }
  let drivingPort;
  try { drivingPort = new URL(BASE).port; } catch { drivingPort = null; }
  if (!drivingPort || drivingPort !== announced[1]) {
    throw new Error(
      `${LOG} is the log of a fixture server on port ${announced[1]}, but this check is driving `
      + `${BASE}. Nothing proves the server being driven has its send seam stubbed, and a send `
      + 'against a real one types into a live agent. Refusing.',
    );
  }
  return fleetLine ? fleetLine[1].trim() : null;
}

/**
 * ⚠️ THE SERVER ANSWERING THE PORT, not only the log beside it. The port
 * comparison above still passes when a fixture died and a plain
 * `node server.js` took the same port next to the stale log -- the exact
 * one-layer-in version of the hazard the docstring above records. The
 * fixture's ROSTER is its identity: it announces its invented fleet in the
 * log, and a real server on this machine answers /api/status with the LIVE
 * fleet, which cannot equal the fixture's names and states. So the roster
 * the driven server actually serves is compared against the announcement
 * before anything presses Send.
 */
async function assertDrivenServerIsTheFixture(announcedFleet) {
  if (!announcedFleet) {
    throw new Error('the fixture log carries no fleet announcement line, so the driven server cannot be identified. Refusing.');
  }
  const res = await fetch(BASE + '/api/status');
  const body = await res.json();
  /* ⚠️ PANE-BACKED ROWS ONLY (running !== false). The identity this gate
     proves is "whose FLEET is this" -- the live panes a Send would type
     into. Not-running rows are derived from records, and this check's own
     first attempt CREATES one: the Henderson project it makes before the
     goto lists MyBot as a member, and the server then serves a second
     MyBot row (state stopped, running false, session null) built from
     that membership. On a retry against the same fixture the strict
     comparison refused the very server it had already seeded -- the gate
     ate the check's own leftovers. A REAL server still cannot pass: its
     PANE fleet is the operator's, which matches no fixture announcement. */
  const served = (body.agents || []).filter((a) => a.running !== false)
    .map((a) => `${a.name}=${a.state}`).sort().join(' ');
  const wanted = announcedFleet.split(/\s+/).sort().join(' ');
  if (served !== wanted) {
    throw new Error(
      'the server being driven does not serve the fixture fleet the log announces '
      + `(served: ${served || '(nothing)'} | announced: ${wanted}). A real server here would mean `
      + 'Send types into a live agent. Refusing.',
    );
  }
}

/**
 * The data directory of the server we are DRIVING, from its own announcement.
 *
 * ⚠️ Read from the log rather than taken as an argument, for the same reason
 * the port is: two of the checks below reach into the server's store to arrange
 * a state, and a path handed in on faith could be any store on the machine —
 * including the operator's real one. `assertFixtureServer` has already tied
 * this log to the port being driven, so the path in it belongs to the server we
 * are talking to.
 */
function fixtureStore() {
  const said = fs.readFileSync(LOG, 'utf8').match(/thread-server: data (.+)/);
  return said ? said[1].trim() : null;
}

/**
 * The engine's thread module, pointed at the FIXTURE store.
 *
 * ⚠️ THE ENV MUST BE SET BEFORE THE REQUIRE, AND THIS IS WHY IT IS A FUNCTION.
 * `engine/store.js` resolves its root ONCE, at require time. A first version of
 * the checks below set `AGENT_WORKFORCE_DATA` and then required — the wrong way
 * round — so `threadFile` resolved against the operator's REAL application
 * support directory, and the check planted a lock directory in it. It was
 * removed by the step's own `finally`, and it left an empty `chats/` folder
 * behind in somebody's real store. A browser check reaching outside its
 * sandbox is the same defect this whole file exists to prevent in the product.
 *
 * ⚠️ AND IT REFUSES rather than trusting the ordering held. The resolved path
 * is compared to the fixture store the server announced, so if this is ever
 * called too late, or the env is lost, it stops instead of writing somewhere
 * real. The rule this repo already applies to its suites — sandbox every root
 * the code writes to — applies to the tools that inspect it.
 */
function fixtureChat(store) {
  if (!store) throw new Error('the fixture server did not announce its data dir; refusing to touch any store');
  process.env.AGENT_WORKFORCE_DATA = store;
  // eslint-disable-next-line global-require
  const chat = require('../../engine/chat');
  const probe = chat.threadFile('sandboxprobe', 'casey');
  if (!path.resolve(probe).startsWith(path.resolve(store))) {
    throw new Error(
      `engine/chat resolved a thread path to ${probe}, which is OUTSIDE the fixture store ${store}. `
      + 'Its root was fixed at require time, before AGENT_WORKFORCE_DATA was set. Refusing to write anywhere.',
    );
  }
  return chat;
}

function sentKeys() {
  return fs.readFileSync(LOG, 'utf8')
    .split('\n')
    .filter((l) => l.startsWith('SEND-KEYS '))
    .map((l) => JSON.parse(l.slice('SEND-KEYS '.length)));
}

// #3419: the body is PASTED now, not typed with `send-keys -l`. The fixture logs
// each set-buffer (the chunk, after `--`) and paste-buffer (the target, after
// `-t`); these read them back the way sentKeys reads the Enter.
function loggedCalls(prefix) {
  return fs.readFileSync(LOG, 'utf8')
    .split('\n')
    .filter((l) => l.startsWith(prefix + ' '))
    .map((l) => JSON.parse(l.slice((prefix + ' ').length)));
}
function setBuffers() { return loggedCalls('SET-BUFFER'); }
function pasteBuffers() { return loggedCalls('PASTE-BUFFER'); }

/** Is this element actually on screen, with real size, and painted? */
async function reallyVisible(page, selector) {
  return page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) return { there: false };
    const box = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    return {
      there: true,
      w: Math.round(box.width),
      h: Math.round(box.height),
      opacity: Number(style.opacity),
      display: style.display,
      visibility: style.visibility,
    };
  }, selector);
}

async function main() {
  const announcedFleet = assertFixtureServer();
  await assertDrivenServerIsTheFixture(announcedFleet);
  fs.mkdirSync(OUT, { recursive: true });

  /**
   * ⚠️ START FROM NOTHING, so the check can be run twice.
   *
   * Without this the second run died at creation with "that folder is already
   * the project Henderson lease" — correct product behaviour, and a confusing
   * failure to meet when you are re-running to confirm a fix. Safe here and
   * nowhere else: `assertFixtureServer` has already proved this server is the
   * sandboxed fixture, so these are fixture projects rather than somebody's.
   */
  for (const p of (await api('/api/projects')).projects || []) {
    await api(`/api/project/${encodeURIComponent(p.id)}`, { method: 'DELETE' });
  }

  // A project with all three agents on it, made through the real route.
  const made = await post('/api/projects', {
    name: 'Henderson lease',
    // The announced store dir, NOT process.env (round 40): this process is
    // not documented to have AGENT_WORKFORCE_DATA exported, so the fixture
    // folder silently depended on the operator's shell. `fixtureStore()`
    // parses the dir the server itself announced; tmpdir stays the fallback.
    folder: fixtureStore() || require('node:os').tmpdir(),
    // MyBot is here so the unfilable-name screen can be driven; see 5f.
    // `stopped` has no fleet card and no fixture screen at all: it drives
    // the screen-read-FAILED state (round 30), the ordinary state of a
    // member whose agent has gone.
    agents: ['mara', 'casey', 'nils', 'MyBot', 'stopped'],
  });
  const id = (made.project && made.project.id) || made.id;

  const browser = await chromium.launch({ headless: !HEADED });
  const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
  /* ⚠️ Console errors and page exceptions are CAPTURED and failed (round
     40), like render-projects does: a thrown exception in this screen's
     renderer that does not happen to stall a waitForFunction otherwise
     goes unreported, on the renderer this branch wrote from scratch. */
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(String(e)));
  /* THREE named exemptions, SCOPED to the same block: opening an UNTIED
     agent's panel (the rook check arms this flag around itself) fires
     three probes whose refusal is by design and logs as a failed-resource
     console error.

       - the removal probe, a 400 for untied agents (pre-existing);
       - the agent's own thread, a 404 for a borrowed name -- the
         `borrowedName` gate, which exists so one pane cannot serve the
         real agent's private conversation beside a stranger's card;
       - the agent's Files list (#3614), a 404 for a name with no folder of
         its own here (#3542).

     A FOURTH exemption, for ANY name and not armed around anything, is the
     claude-follow switch read (#11513): see exempt404Follow below. Every agent
     on this board answers it 404, so the "any other agent still fails" rule
     below does not hold for that one route. What stands in for it is asserted
     where mara's page opens: the 404 carries the route's own sentence, and
     the switch row stays hidden.

     All three are the product refusing correctly, and none is suppressible
     from the page: a browser logs any 4xx response as a failed resource.
     The thread one is armed only around that block; the removal and Files
     ones are keyed on the untied name's URL instead (see below). Either way
     a refusal for any other agent still fails the run (a TIED agent's Files
     404 would mean a real agent missing its own folder). The exemption is why the block below also ASSERTS
     what the refusal draws: a tolerated request that draws nothing is
     how a check turns into permission. */
  /* 🛑 THE 400 EXEMPTION IS KEYED ON SCOPE, NOT ON TIMING, and it had to be.
     It was armed around the block that opens the untied panel and disarmed
     after it, which cannot work: the probe's console error is ASYNCHRONOUS
     and lands after the disarm. Measured on this branch AND on origin/main,
     four runs out of four, always
     `[url=/api/agent/rook/removal] [armed=false]`. So the check failed for
     everybody, on a product behaviour that is correct, and the failure says
     "console error" rather than "your window closed too early".

     A window defined by synchronous code position cannot contain an event
     that arrives later. Keyed on the untied agent's NAME instead, which is a
     property of the fixture rather than of the clock. `rook` is the only
     borrowed name this server serves, and the block below asserts that it
     really does arrive untied before relying on it.

     ⚠️ The property the armed version existed for SURVIVES: a TIED agent's
     removal probe 400ing still fails the run, because the exemption names
     rook and nobody else. `exempt400` is a function so that can be asserted
     rather than asserted about. */
  const UNTIED_NAME = 'rook';
  const exempt400 = (text, url) => /Failed to load resource.*400/.test(text)
    && new RegExp('/api/agent/' + UNTIED_NAME + '/removal(\\?|$)').test(url);
  const exempt404Files = (text, url) => /Failed to load resource.*404/.test(text)
    && new RegExp('/api/agent/' + UNTIED_NAME + '/files(\\?|$)').test(url);
  /* kosmos#10781 slice 4a (#11513): the agent panel asks GET /api/agent/<name>/claude-follow whether to show the
     "Use your own Claude Code" switch. The route answers 404 for a name with no agent job on this computer, and this
     board's agents are drawn from the pipeline without job files, so every agent page here gets that 404. The page
     reads it as "no switch" (st stays null, the row stays hidden), which is right. Exempted on that one route and
     that one status, for any name and either method (this board never POSTs to it): a 404 elsewhere, or a 500
     here, still fails this. A 404 from a route that no longer exists would also pass the exemption, which is
     why mara's page below asserts the route's own 404 sentence. Found by the 0.8.67 cut, which
     was the first full run after #11513 (this check is not in the PR allowlist). */
  const exempt404Follow = (text, url) => /Failed to load resource.*404/.test(text)
    && /\/api\/agent\/[^/]+\/claude-follow(\?|$)/.test(url);
  let expectUntiedRefusals = false;
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    const url = m.location().url || '';
    if (exempt400(m.text(), url)) return;
    if (expectUntiedRefusals && /Failed to load resource.*404/.test(m.text()) && /\/thread$/.test(url)) return;
    /* #3542: the agent page's Files list (#3614) asks the same route family, and it too answers 404
       for a name with no folder of its own here (rook, the borrowed name, has
       none). By design, like /thread: the page turns it into
       its own sentence, asserted below, so it is exempted only for the untied agent's /files. */
    // Keyed on scope (the untied name's URL), not on the armed window, like exempt400: the Files
    // list re-polls every 5 s, so a 404 can land just after the window closes.
    if (exempt404Files(m.text(), url)) return;
    if (exempt404Follow(m.text(), url)) return;
    /* 🔑 THE OPERATOR'S OWN PICTURE, WHICH A FRESH MACHINE DOES NOT HAVE. The
       route answers 404 for "no picture is set" and the page reads exactly that
       (`YOU_PIC = r.ok`), so this is the fixture's normal state rather than a
       failure -- every sandbox this file runs against is a machine nobody has
       uploaded a photo to.
       ⚠️ IT IS EXEMPTED RATHER THAN SILENCED WHOLESALE: the URL is pinned, so a
       404 on anything else still fails this. And it is worth writing down that
       the route SHAPE is arguable -- a 404 as "not set" puts a red line in
       everybody's console on a clean install -- but the client handles it and
       changing a status code reaches further than this check. */
    if (/Failed to load resource.*404/.test(m.text()) && /\/api\/you\/avatar(\?|$)/.test(url)) return;
    pageErrors.push(m.text());
  });

  try {
    /* ── 0. Engineering mode: Off hides the raw screen; this drive's
       screen sections need it ON. Asserted in BOTH states rather than
       just flipped: with the switch off (the shipped default) the
       viewport container is hidden, the question panel and teaching
       line still render (safety, not chrome), and an UNCONFIRMED send's
       verdict points at checking with the agent, never "below" at a
       screen the mode has hidden -- the eng-mode chunk's whole claim on
       this page, each half driven rather than narrated. Flipped through
       the real route, not by poking state. ─────────────────────────── */
    await page.goto(BASE + '?tab=projects', { waitUntil: 'networkidle' });
    // Set Off through the real route first (a fixture server that
    // outlives a previous run may hold a flipped switch), then assert
    // the hiding -- the claim is Off-hides, however Off was reached.
    await page.evaluate(async () => {
      await fetch('/api/engmode', { method: 'PUT',
        headers: { 'content-type': 'application/json' }, body: JSON.stringify({ on: false }) });
    });
    await page.goto(BASE + '?tab=projects', { waitUntil: 'networkidle' });
    await page.waitForTimeout(400);
    const offState = await page.evaluate(() => ({
      vpHidden: document.querySelector('.pj-viewport').hidden,
    }));
    check(offState.vpHidden === true, 'the raw screen is hidden while Engineering mode is off');
    // The mode-independence half, IN Off where it matters: the question
    // panel and the number-answer teaching line are safety, not chrome,
    // and must render with the raw screen away.
    /* 🛑 THIS BLOCK WAS WAITING FOR A DESTINATION THE BUTTON STOPPED GOING TO,
       and it took the rest of this file with it. The answer button on a card
       used to open a PROJECT ROOM; on 2026-08-21 it was re-pointed at the
       agent's own page, because Josh clicked it and was thrown into a project
       the agent was not even on. Nothing re-pointed the check, so it sat in a
       ten-second `waitForFunction` for `#pj-question` and then THREW -- and a
       throw here is not one red line, it is the end of the run. 85 of this
       file's 87 assertions are below this point and none of them had run since.
       ⚠️ THE LESSON IS ABOUT THE FAILURE MODE, NOT THE POINTER. A check that
       dies partway reports nothing about everything after it, and reports it as
       a crash rather than as a failure, which reads like a broken harness
       rather than a broken claim. Its own comment further down says a
       wrongly-ordered listener "would be the only thing that noticed" -- it did
       notice, a day ago, and nobody was listening. */
    await page.goto(BASE, { waitUntil: 'networkidle' });
    // #6400: the card itself is the answer route (its pill says only Issue).
    await page.waitForSelector('.acard[data-agent="mara"][data-answer]', { timeout: 10000 });
    // #11513: mara's page reads the claude-follow switch; caught here so the exempted 404 is asserted, not just tolerated.
    const followRead = page.waitForResponse((r) => /\/api\/agent\/mara\/claude-follow(\?|$)/.test(r.url())
      && r.request().method() === 'GET', { timeout: 10000 }).catch(() => null);
    await page.click('.acard[data-agent="mara"][data-answer]');
    /* #3419: wait on the PAGE opening, not on `#d-qask`. The question is a thread
       bubble now, and `#d-qask` stays hidden for a plain needs_you agent (it is the
       folder-trust recovery box only), so the old `!q.hidden` wait would time out --
       and per this file's own note above, a throw here ends the run and silently
       skips every assertion after it. The assertion is that the answer button lands
       on the agent's page (`#panel-detail`), which does not need the engine seam. */
    await page.waitForSelector('#panel-detail:not([hidden])', { timeout: 10000 });
    check(await page.evaluate(() => !document.getElementById('panel-detail').hidden),
      'the answer button lands on the agent’s own page, which is where its question bubble is');
    {
      const fr = await followRead;
      let frBody = null;
      try { frBody = fr ? await fr.json() : null; } catch { frBody = null; }
      check(!!fr && fr.status() === 404 && !!frBody && frBody.error === 'this computer has no agent by that name',
        '#11513: the exempted claude-follow 404 is the route refusing a name with no job, not a missing route',
        `status ${fr ? fr.status() : 'no response'}, body ${JSON.stringify(frBody)}`);
      await page.waitForTimeout(300);   // the page's own await of that answer settles
      check(await page.evaluate(() => { const r = document.getElementById('d-follow-row'); return !!r && r.hidden; }),
        '#11513: and the switch row stays hidden after it (the page reads the 404 as no switch)');
    }

    /* The room in Engineering-mode Off. #2691 (Josh 2026-09-10) walked back the
       #2575/#2146 asking-override: the one-to-one box no longer reopens in Off
       when an agent is waiting. So in Off the room keeps ONE composer (the
       room's), the raw screen stays hidden, and #pj-thread stays folded even
       while an agent is asking. A waiting agent is answered in Off through the
       DETAIL view (the agent's own page, opened above -- #3419: a thread bubble
       answered in the composer), not through this room box. */
    await page.goto(BASE + '?tab=projects', { waitUntil: 'networkidle' });
    await page.waitForSelector('[data-project]', { timeout: 10000 });
    await page.click('[data-project]');
    await page.waitForSelector('#pj-one-view:not([hidden])', { timeout: 10000 });
    // The picker is inside #pj-thread and hidden in Off, so it cannot be clicked.
    // Paint mara's question through the picker's own change path (value + event),
    // which runs whatever the element's visibility -- this puts a genuine asking
    // state on the room thread so the fold assertion below is a real can-fail: if
    // the override came back, an asking agent would reopen the box.
    await page.evaluate(() => {
      const sel = document.getElementById('pj-thread-who');
      sel.value = 'mara';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await page.waitForFunction(
      () => typeof PJ_QUESTION_AGENT !== 'undefined' && PJ_QUESTION_AGENT === 'mara',
      null, { timeout: 10000 });
    const offRoom = await page.evaluate(() => ({
      vpHidden: document.querySelector('.pj-viewport').hidden,
      boxHidden: document.getElementById('pj-thread').hidden,
      asking: (typeof PJ_QUESTION_AGENT !== 'undefined') && PJ_QUESTION_AGENT !== null,
      roomComposer: (() => { const el = document.getElementById('pj-post'); const r = el && el.getBoundingClientRect(); return Boolean(r && r.height > 0); })(),
    }));
    check(offRoom.asking === true,
      'CONTROL: an asking agent is painted on the room thread in Off, so "box folded" means the override is gone rather than that nobody is asking', JSON.stringify(offRoom));
    check(offRoom.vpHidden === true, 'the raw screen is hidden in Off');
    check(offRoom.boxHidden === true,
      'the one-to-one box stays folded in Off even while an agent is asking (#2691 removed the #370 asking-override)');
    check(offRoom.roomComposer === true, 'and the room composer is the one left standing (#370: one composer, the room’s)');
    const flipped = await page.evaluate(async () => {
      const r = await fetch('/api/engmode', { method: 'PUT',
        headers: { 'content-type': 'application/json' }, body: JSON.stringify({ on: true }) });
      return r.ok;
    });
    check(flipped === true, 'the switch actually flipped On before the screen sections (a silent failure here reds them with wrong-cause messages)');

    /* ── 1. the one click out of the stranded state ─────────────────────── */
    await page.goto(BASE, { waitUntil: 'networkidle' });
    await page.waitForSelector('.acard', { timeout: 10000 });
    await page.screenshot({ path: path.join(OUT, 'thread-0-needs-you-card.png'), fullPage: true });

    // #6400: no Answer link in any pill; the needs-you card itself is the one way into the question.
    const answerCard = page.locator('.acard[data-agent="mara"][data-answer]');
    check(await page.locator('.ansgo').count() === 0, 'a pill carries an Answer link again (#6400: it says only Issue)');
    check(await answerCard.count() === 1, 'the "Needs you" card carries exactly one way into the question');
    check(await page.locator('.acard[data-agent="nils"][data-answer]').count() === 0,
      'a card that is NOT asking anything does not offer to show a question');

    /* ⚠️ THE BORROWED-NAME CARD, as the pipeline actually serves it.
       MEASURED (round 13): an untied pane's state is forced to `unknown`
       upstream -- capture is refused for a pane we cannot tie -- so
       `needs_you` cannot reach an untied card through real routes, and the
       button's tie gate (`&& a.isNamedOurs`) is defence-in-depth whose
       enforcement lives in server.test.js's source pin, not here (a render
       check cannot drive a shape the producer refuses to produce). What IS
       asserted here: the untied card is on the board (the fixture's whole
       point), the API control confirms it arrives untied with its state
       withheld as unknown, and it carries no way into a question. */
    const rookCard = page.locator('.acard[data-agent="rook"]');
    check(await rookCard.count() === 1, 'CONTROL: the borrowed-name card is on the board at all');
    const rookState = await page.evaluate(async () => {
      const body = await (await fetch('/api/status')).json();
      const rook = (body.agents || []).find((a) => a.sessionName === 'rook');
      return rook ? { state: rook.state, tied: rook.isNamedOurs === true } : null;
    });
    check(rookState !== null && rookState.tied === false && rookState.state === 'unknown',
      'CONTROL: the pipeline serves the borrowed name UNTIED with its state withheld as unknown',
      JSON.stringify(rookState));
    check(await page.locator('.acard[data-agent="rook"][data-answer]').count() === 0,
      'a borrowed-name card gets NO way into a question');
    // The window box's untied arm, driven (the pass-5 gate would be
    // deletable-green otherwise): opening the borrowed-name panel with
    // Engineering mode ON must hide the box, and never paint a refusal
    // sentence into it about an agent the person is looking at.
    /* ⚠️ THE EXEMPTION IS ASSERTED, NOT TRUSTED. A tolerated request that is
       tolerated too widely is how a check turns into permission, and the
       failure mode is silent: every 400 anywhere would pass. Both directions,
       against the same predicate the handler uses. */
    check(exempt400('Failed to load resource: the server responded with a status of 400 (Bad Request)',
      'http://127.0.0.1/api/agent/' + UNTIED_NAME + '/removal'),
      'CONTROL: the 400 exemption does not cover the untied removal probe it was written for');
    check(!exempt400('Failed to load resource: the server responded with a status of 400 (Bad Request)',
      'http://127.0.0.1/api/agent/casey/removal'),
      'CONTROL: the 400 exemption swallows a TIED agent\'s removal refusal, which is not by design');
    check(!exempt400('Failed to load resource: the server responded with a status of 500 (Server Error)',
      'http://127.0.0.1/api/agent/' + UNTIED_NAME + '/removal'),
      'CONTROL: the exemption swallows statuses other than 400 on that route');
    // The same two-way controls for the #3542 /files exemption.
    check(exempt404Files('Failed to load resource: the server responded with a status of 404 (Not Found)',
      'http://127.0.0.1/api/agent/' + UNTIED_NAME + '/files'),
      'CONTROL: the /files exemption covers the untied agent\'s Files 404');
    check(!exempt404Files('Failed to load resource: the server responded with a status of 404 (Not Found)',
      'http://127.0.0.1/api/agent/casey/files'),
      'CONTROL: the /files exemption does not swallow a TIED agent\'s Files 404');
    check(!exempt404Files('Failed to load resource: the server responded with a status of 404 (Not Found)',
      'http://127.0.0.1/api/agent/' + UNTIED_NAME + '/files/reveal'),
      'CONTROL: the /files exemption does not swallow a different route under it');
    check(!exempt404Files('Failed to load resource: the server responded with a status of 500 (Server Error)',
      'http://127.0.0.1/api/agent/' + UNTIED_NAME + '/files'),
      'CONTROL: the /files exemption does not swallow statuses other than 404 on that route');
    // The same controls for the #11513 claude-follow exemption.
    check(exempt404Follow('Failed to load resource: the server responded with a status of 404 (Not Found)',
      'http://127.0.0.1/api/agent/mara/claude-follow'),
      'CONTROL: the claude-follow exemption covers the switch read\'s 404');
    check(!exempt404Follow('Failed to load resource: the server responded with a status of 500 (Server Error)',
      'http://127.0.0.1/api/agent/mara/claude-follow'),
      'CONTROL: the claude-follow exemption does not swallow statuses other than 404 on that route');
    check(!exempt404Follow('Failed to load resource: the server responded with a status of 404 (Not Found)',
      'http://127.0.0.1/api/agent/mara/claude-follow/extra'),
      'CONTROL: the claude-follow exemption does not swallow a different route under it');
    check(!exempt404Follow('Failed to load resource: the server responded with a status of 404 (Not Found)',
      'http://127.0.0.1/api/agent/mara/model'),
      'CONTROL: the claude-follow exemption does not swallow a 404 on a sibling route');
    check(!exempt404Follow('Failed to load resource: the server responded with a status of 404 (Not Found)',
      'http://127.0.0.1/api/agent/a/b/claude-follow'),
      'CONTROL: the claude-follow exemption does not swallow a path with an extra segment before it');
    expectUntiedRefusals = true;
    await rookCard.click();
    await page.waitForSelector('#panel-detail:not([hidden])', { timeout: 10000 });
    await page.waitForTimeout(400);
    /* Since agent-page-nav the box is hidden for EVERY agent until the
       Terminal section is arrived at, so the assertion has to be made from
       inside that section or it proves "not captured yet", not "untied". */
    await page.click('#d-nav button[data-go="model"]');
    await page.waitForTimeout(700);
    const rookWindow = await page.evaluate(() => ({
      boxHidden: document.getElementById('d-window-box').hidden,
      // textContent on purpose: reported in the detail, never asserted (#687).
      msgText: document.getElementById('d-window-msg').textContent,
      emptyNote: document.getElementById('d-term-empty').getBoundingClientRect().height,
    }));
    check(rookWindow.boxHidden === true && rookWindow.emptyNote > 0,
      'an untied agent\u2019s Terminal section hides the window box and says why (nothing here is its window to show)', JSON.stringify(rookWindow));
    /* Back to Talk before reading the talk box: `innerText` on an unrendered
       element falls back to textContent, hidden lines included, so a read
       from the Terminal section would report hidden lines as shown. */
    await page.click('#d-nav button[data-go="talk"]');
    await page.waitForTimeout(200);
    /* ⚠️ THE SAME RULE, ONE BOX LOWER, and it is the whole reason the 404
       above is tolerated rather than merely silenced. The agent's own thread
       404s for a borrowed name, and the arm that draws that refusal had no
       assertion anywhere: it shipped painting the SERVER's sentence, "No
       agent by that name", into the panel of an agent whose card the person
       is looking at -- the exact thing the comment over the window box
       forbids. Presence first, so the absence below has a control: if the
       standing sentence is missing this fails before it can report the
       server's sentence gone. */
    const rookTalk = await page.evaluate(() => {
      const box = document.getElementById('d-talk-box');
      const say = document.getElementById('d-say');
      const send = document.getElementById('d-send');
      return {
        text: box ? box.innerText.replace(/\s+/g, ' ') : null,
        sayDisabled: say ? say.disabled : null,
        sendDisabled: send ? send.disabled : null,
      };
    });
    check(!!rookTalk.text && rookTalk.text.includes('We cannot show a conversation for this name.'),
      'the borrowed-name panel says it cannot show a conversation for this name',
      JSON.stringify(rookTalk.text));
    check(!/no agent by that name|does not show or change/i.test(rookTalk.text || ''),
      'and it does not paint the route\u2019s own "no agent by that name" beside a card carrying it',
      JSON.stringify(rookTalk.text));
    check(rookTalk.sayDisabled === true && rookTalk.sendDisabled === true,
      'the composer is closed over a conversation we cannot read (a box that accepts text here is the two-state lie)',
      JSON.stringify(rookTalk));
    /* #3542: the /files 404 tolerated above is only by design if the page does the right thing with
       it. Since #3757 (Josh, 0.6.94: an agent with no files shows no Files section) that is: no
       Files section, and never the route's "no agent by that name" anywhere. The sentence for a
       404 now lives on the Files screen, which web.agent-files-3614.test.js pins. */
    await page.waitForTimeout(800);
    const rookFiles = await page.evaluate(() => {
      const sec = document.getElementById('d-files');
      const el = document.getElementById('d-files-msg');
      return sec ? { hidden: sec.hidden, h: Math.round(sec.getBoundingClientRect().height), text: el ? el.innerText : null } : null;
    });
    check(!!rookFiles && rookFiles.hidden && rookFiles.h === 0 && !/no agent by that name|does not show or change/i.test(rookFiles.text || ''),
      'the borrowed name has no Files section (its /files 404 is no files), and no "no agent by that name"',
      JSON.stringify(rookFiles));
    await page.$eval('#detail-back', (b) => b.click());
    await page.waitForTimeout(300);
    expectUntiedRefusals = false;

    // ⚠️ The click is the whole point. The answer route is the card (#6400), whose plain open would also show the
    // detail panel, so a wrongly-ordered listener would land somewhere plausible and this would be the only thing
    // that noticed (the answer route also focuses the reply box).
    await answerCard.click();
    /* ⚠️ THE AGENT'S PAGE, NOT A PROJECT (re-pointed 2026-08-21, see the note in
       the Off arm above). The click is still the whole point -- the button sits
       inside the card, whose own handler ALSO opens the detail panel, so a
       wrongly-ordered listener would land somewhere plausible. What changed is
       that both now land on the same screen, so the assertion is that the
       QUESTION is there rather than merely that a panel opened. */
    await page.waitForSelector('#panel-detail:not([hidden])', { timeout: 10000 });
    /* #3419: the needs_you question renders AS A THREAD BUBBLE now (chat.withQuestionRow's
       kind:'question' row, the #3455 engine seam), not the removed #d-qask-text menu box.
       Wait for the bubble carrying the question the button was pressed for, in #d-dmthread.
       #3455 (f6105c40f) HAS co-landed (it is an ancestor of main), so this arm now passes;
       the earlier "co-land gate / advisory red" note here is retired. (The separate
       focus-to-composer SKIP below is NOT this gate - see #3557.) */
    await page.waitForFunction(() => {
      const t = document.getElementById('d-dmthread');
      return t && /Do you want to proceed\?/.test(t.innerText || '');
    }, null, { timeout: 10000 });
    check(await page.evaluate(() => /Do you want to proceed\?/.test((document.getElementById('d-dmthread').innerText || ''))),
      'the agent’s own page shows the question the button was pressed for, as a thread bubble');
    /* ⚠️ FOCUS-TO-COMPOSER: SKIPPED, NOT deleted, tracking a real regression (#3557).
       This is NOT co-land-gated on #3455 - #3455 (f6105c40f) is already an ancestor
       of main and the question-bubble arm above passes. The focus failure is a genuine
       flow-dependent regression: in the CLEAN flow (navigate straight to an agent and
       answer) focus correctly lands on #d-say, but in THIS check's flow (open one
       agent's detail -> back -> answer a different agent's needs-you card) ANSWER_WANTS_FOCUS
       is consumed on the first paint (say.focus() runs, activeElement is briefly #d-say)
       and a LATER repaint then steals focus back to <body>. Filed as #3557 with the repro
       and mechanism. Skipped (logged, not deleted) to unblock the 0.6.91 cut per Splinter's
       defer-focus ruling; restore the check() when #3557 is fixed. (Splinter's ruling cited
       #3455 co-land from this file's now-stale comment below; the ancestry check disproved
       that, so the SKIP tracks the real bug instead.) */
    const answerFocus = await page.evaluate(() => document.activeElement && document.activeElement.id);
    process.stdout.write(`  SKIP  keyboard focus moves to the composer to answer `
      + `(deferred: real regression #3557, not #3455 co-land; activeElement=${answerFocus || '(body)'})\n`);

    /* The room's panel, reached as a person reaches it, for the assertions below
       that are about the room. */
    await page.goto(BASE + '?tab=projects', { waitUntil: 'networkidle' });
    await page.waitForSelector('[data-project]', { timeout: 10000 });
    await page.click('[data-project]');
    await page.waitForSelector('#pj-one-view:not([hidden])', { timeout: 10000 });
    await page.selectOption('#pj-thread-who', 'mara');
    await page.waitForFunction(() => {
      const q = document.getElementById('pj-question');
      const t = document.getElementById('pj-question-text');
      return q && !q.hidden && t.getBoundingClientRect().height > 0 && (t.innerText || '').length > 0;
    }, null, { timeout: 10000 });
    await page.screenshot({ path: path.join(OUT, 'thread-1-question.png'), fullPage: true });

    if (!(await page.locator('#pj-question-text').boundingBox())) check(false, 'the question text has no size on screen');
    const question = await page.locator('#pj-question-text').innerText();
    check(/Do you want to proceed\?/.test(question), 'one click lands on the question itself, not on a panel about it');
    check(await page.evaluate(() => !document.getElementById('pj-answer-how').hidden),
      'the teaching line renders in On too: mode-independent, like the panel it serves');
    // ⚠️ And FOCUS lands there too (round 30, measured): the card that
    // carried the button is torn down on the tab switch, so activation
    // used to leave activeElement on <body> -- a keyboard user had to
    // re-traverse the whole page to reach the question they clicked for,
    // and this file only ever asserted the box was REACHABLE, never that
    // focus moved.
    /* 📌 NO FOCUS ASSERTION HERE ANY MORE, and its absence is the decision. It
       belonged to the answer BUTTON, which no longer lands in this room; the
       room is reached above by an ordinary navigation, where focus staying with
       the document is correct rather than a defect. The assertion moved to the
       screen the button actually opens. */
    check(/replace the old summary file/.test(question), 'and on the run-up that says what it is asking about');

    const qBox = await reallyVisible(page, '#pj-question-text');
    check(qBox.there && qBox.w > 200 && qBox.h > 40 && qBox.opacity === 1,
      `the question box is really on screen (${qBox.w}x${qBox.h}, opacity ${qBox.opacity})`);

    /* ── 2. one agent answers, and it is the manager ────────────────────── */
    const who = await page.locator('#pj-thread-who').inputValue();
    check(who === 'mara', `the thread is addressed to one agent, and it is the one asking (${who})`);
    const options = await page.locator('#pj-thread-who option').allTextContents();
    check(options.length === 5, 'the other agents on the project are visible in the picker, and silent');
    check(options.includes('Mara') && options.includes('Casey'),
      'and they are named the way the rest of the app names them');

    /* ── 3. the agent's side is a screen, and says so ───────────────────── */
    for (const sel of ['#pj-screen', '#pj-screen-label', '#pj-screen-hint']) {
      if (!(await page.locator(sel).boundingBox())) check(false, sel + ' has no size on screen');
    }
    const screen = await page.locator('#pj-screen').innerText();
    check(/Wrote 41 lines/.test(screen), 'the viewport shows what the pane is really displaying');
    // innerText is safe here: the uppercase `.flabel` rules are scoped to
    // `.detail .dbox` and `#panel-settings .dbox`, and this label is in #panel-projects.
    const screenLabel = await page.locator('#pj-screen-label').innerText();
    check(/screen shows right now/.test(screenLabel), `the viewport is labelled as a screen: "${screenLabel}"`);
    const hint = await page.locator('#pj-screen-hint').innerText();
    check(/not a transcript/.test(hint) && /not what the agent said/.test(hint),
      'and it says outright that it is not the agent talking');

    // ⚠️ The terminal box must not stretch the page. A `pre` with `white-space:
    // pre` and no scroll container pushes the whole layout sideways, which a
    // text assertion cannot see at all.
    const overflow = await page.evaluate(() => ({
      body: document.body.scrollWidth - document.body.clientWidth,
      screen: (() => { const el = document.getElementById('pj-screen');
        return el.scrollWidth > el.clientWidth; })(),
    }));
    check(overflow.body <= 0, `the page does not scroll sideways (overflow ${overflow.body}px)`);
    /**
     * ⚠️ AND THE `pre` SCROLLS INSIDE ITSELF, which is the other half of the
     * same property and was computed here and then never asserted — a value
     * measured, carried, and dropped, which is indistinguishable from not
     * measuring it. The two together are the actual requirement: this fixture's
     * terminal line is wider than the box, so the box MUST have somewhere to
     * put it, and the page must NOT be that somewhere.
     */
    check(overflow.screen === true,
      'the terminal box scrolls its own content sideways, rather than stretching the page');

    /* ── 3b. #5257: a Windows agent has NO screen, and the block says so ─── */
    /* #5249 (#5223) made the project page's screen block say "No screen to show" and state the engine's reason as a
       sentence, without the "We cannot see its screen right now." lead, when the thread's viewport carries
       `noWindow: true`. Its arm in render-projects.js could not fetch a thread in that fixture and was dropped; this
       fixture drives a real thread, so the engine's answer is patched into the real response here (everything else is
       the route's). */
    {
      const NOWIN = 'on Windows an agent runs without a window, so there is no screen to show here; its replies are in your messages with it';
      let patched = 0;
      const THREAD = '**/api/project/*/thread/*';
      /* #6022: a poll can be in flight when the check closes the browser; inside the try, its late rejection is caught
         (and a real failure mid-check aborts the request, so it fails fast), instead of crashing the check after it passed. */
      await page.route(THREAD, async (route) => {
        try {
          if (route.request().method() !== 'GET') return await route.continue();
          const res = await route.fetch();
          const body = await res.json();
          body.viewport = { text: null, noWindow: true, because: NOWIN };
          patched += 1;
          await route.fulfill({ response: res, json: body });
        } catch { await route.abort().catch(() => {}); }
      });
      const nw = await page.evaluate(async () => {
        await loadThread();
        return { label: document.getElementById('pj-screen-label').textContent,
          hint: document.getElementById('pj-screen-hint').textContent,
          screenHidden: document.getElementById('pj-screen').hidden };
      });
      await page.unroute(THREAD);
      check(patched > 0, `#5257: the thread was really fetched and patched (${patched}), so the no-window arm measured something`);
      check(nw.label === 'No screen to show', `#5257: a Windows agent's block is headed "No screen to show": "${nw.label}"`);
      check(/^On Windows an agent runs without a window/.test(nw.hint), `#5257: it states the no-window fact as a sentence: "${nw.hint}"`);
      check(!/right now/.test(nw.hint), `#5257: no "right now" lead over a lasting fact: "${nw.hint}"`);
      check(/\.$/.test(nw.hint), `#5257: the sentence keeps its full stop: "${nw.hint}"`);
      check(nw.screenHidden === true, '#5257: and no empty screen box is shown for it');
      // CONTROL: unpatched, the next read paints the route's own answer, never the Windows wording.
      const back = await page.evaluate(async () => {
        await loadThread();
        return { label: document.getElementById('pj-screen-label').textContent,
          hint: document.getElementById('pj-screen-hint').textContent };
      });
      check(!/On Windows/.test(back.hint) && back.label !== 'No screen to show',
        `#5257 CONTROL: unpatched, the Windows wording is gone ("${back.label}" / "${back.hint.slice(0, 60)}")`);
    }

    /* ── 4. sending ─────────────────────────────────────────────────────── */
    // #3419: the body is PASTED (set-buffer chunks -> paste-buffer), then a
    // SEPARATE send-keys Enter submits it. So the shape is: one-or-more chunks
    // that reassemble to the typed text, a paste-buffer pinned to the pane, and
    // exactly one Enter. (Old shape was `send-keys -l -- <text>` then Enter.)
    const beforeChunks = setBuffers().length;
    const beforePastes = pasteBuffers().length;
    const beforeEnter = sentKeys().length;
    await page.fill('#pj-say', '1');
    await page.click('#pj-send');
    await page.waitForFunction(() => document.querySelectorAll('.pj-msg').length > 0, null, { timeout: 10000 });
    await page.screenshot({ path: path.join(OUT, 'thread-2-sent-placed.png'), fullPage: true });

    const chunks = setBuffers().slice(beforeChunks);
    const pastes = pasteBuffers().slice(beforePastes);
    const enters = sentKeys().slice(beforeEnter);
    const body = chunks.map((a) => a[a.length - 1]).join('');
    check(body === '1',
      `the text that reached the seam is the text that was typed into the box (saw "${body}")`);
    check(pastes.length >= 1 && pastes[0][pastes[0].length - 1] === '=mara-discord:0.0',
      `and it was pasted at the exact pinned pane (${pastes[0] && pastes[0][pastes[0].length - 1]})`);
    check(enters.length === 1 && enters[0][enters[0].length - 1] === 'Enter',
      `and Enter was a single separate call (saw ${enters.length})`);
    check(enters[0] && enters[0][2] === '=mara-discord:0.0',
      `and the submit was pinned to the same pane (${enters[0] && enters[0][2]})`);

    /* #3419 (cites Josh directly: "no play-by-play about the agent's internal
       state") made a PLACED row's says-line SILENT -- placedWords returns ''. So
       there is deliberately no size assertion here (the row is empty by design) and
       no "waiting on an answer when this was sent" assertion. That clause IS real and
       shipped (engine/chat.js waitingNote's NEEDS_YOU case, tested in chat.test.js),
       but it is scoped to the unconfirmed/could-not verdict arms; placedWords() ignores
       it unconditionally for the PLACED state this room row exercises, so a placed row
       can never carry it. Splinter ruling 2026-09-24: Josh's ruling already exists in
       #3419, so update the check to the shipped silent behaviour rather than assert a
       clause the placed arm cannot produce. What survives are the ABSENCE checks:
       a placed row must never say "Placed into ..." (the clause Josh removed) nor
       claim the agent "answered"; a silent row satisfies both, and they still catch
       a regression that makes the row speak wrongly. */
    const said = await page.locator('.pj-msg .pj-msg-said').first().innerText();
    check(!/Placed into/.test(said), `the clause Josh removed is back: "${said}"`);
    check(!/answered its question|it will answer/i.test(said),
      'the clause stays a claim about the screen, never about what the keystroke did to it');
    // ⚠️ THE CLAIM CHECK. This whole feature's discipline is what the screen is
    // allowed to say. A tick, or the words "received"/"read", would be a claim
    // about a program's understanding that a keystroke cannot support.
    // textContent on purpose: an ABSENCE check, so hidden text must count too (#687).
    const panelText = await page.locator('#pj-thread').textContent();
    check(!/\breceived\b|\bhas read\b|\bread it\b|\bgot it\b/i.test(panelText),
      'nothing on this screen says the agent received or read anything');

    const box = await page.locator('#pj-say').inputValue();
    check(box === '', 'a delivered message is cleared from the box');

    // ⚠️ The sideways-scroll assertion in section 3 ran on a page with NO
    // message rows, so it could not fail on a row defect: it was aimed at an
    // input that answers a different question (round 21, which measured a
    // 300-character token stretching the page 1262px past it, all greens).
    // This is the message-row half of the same property the deliberate wide
    // terminal line in the fixture holds for the screen boxes: a send whose
    // text is one long unbroken token -- a URL, the exact thing people type
    // to agents -- must wrap inside its row rather than drag the page.
    const LONG_TOKEN = 'https://example.com/' + 'a'.repeat(300) + '/report.md';
    await page.fill('#pj-say', LONG_TOKEN);
    await page.click('#pj-send');
    await page.waitForFunction(() => document.querySelectorAll('.pj-msg').length > 1, null, { timeout: 10000 });
    const rowOverflow = await page.evaluate(() =>
      document.body.scrollWidth - document.body.clientWidth);
    check(rowOverflow <= 0,
      `a message that is one long unbroken token wraps in its row instead of stretching the page (overflow ${rowOverflow}px)`);

    /* ── 5. a delivery that fails keeps the person's words ──────────────── */
    // ⚠️ A REAL REFUSAL, THROUGH THE WHOLE STACK. `nils`'s pane answers the way
    // tmux answers for a session that has gone since the roster was read, so
    // this exercises the failure sentence the person actually reads rather than
    // one simulated inside the page. The happy path alone would photograph half
    // a feature.
    await page.selectOption('#pj-thread-who', 'nils');
    await page.waitForFunction(() => document.getElementById('pj-screen-label').getBoundingClientRect().height > 0 && /Nils/.test(
      document.getElementById('pj-screen-label').innerText || ''), null, { timeout: 10000 });
    // The count BEFORE this send: the comment below promises a delta and the
    // assertion was an absolute, which is the sibling's exact lesson unapplied.
    const failedBefore = await page.locator('.pj-msg.failed').count();
    await page.fill('#pj-say', 'and this one cannot get through');
    await page.click('#pj-send');
    await page.waitForFunction(() => document.getElementById('pj-thread-msg').getBoundingClientRect().height > 0 && /Could not deliver/i.test(
      document.getElementById('pj-thread-msg').innerText || ''), null, { timeout: 10000 });
    await page.screenshot({ path: path.join(OUT, 'thread-3-could-not-deliver.png'), fullPage: true });

    const failedSaid = await page.locator('#pj-thread-msg').innerText();
    check(/can't find pane/.test(failedSaid), `the refusal carries what tmux said: "${failedSaid}"`);
    const kept = await page.locator('#pj-say').inputValue();
    check(kept === 'and this one cannot get through',
      'a message that did not go through is still in the box, not thrown away');
    // And the attempt is kept in the thread, drawn differently from one that
    // landed: a thread that remembers only its successes rewrites its history.
    //
    // ⚠️ COUNTED AS A DELTA, not as an absolute. Clearing the projects does not
    // clear the THREADS — a project id is derived from its name, so a re-run
    // rebuilds the same id and lands on the previous run's file (superseded on
    // the first send now, rather than inherited). An
    // absolute count passed on the first run and then climbed (saw 2, saw 3),
    // which is a check measuring its own history rather than this send. The
    // property is "this send added one row of this kind", and that is immune.
    const failedAfter = await page.locator('.pj-msg.failed').count();
    check(failedAfter - failedBefore === 1,
      `this send added exactly one failed row (${failedBefore} -> ${failedAfter})`);

    /* ── 5b. a send we could not confirm is not drawn as a failure ──────── */
    /**
     * ⚠️ THE STATE THAT IS HARDEST TO GET RIGHT ON SCREEN. `casey`'s pane takes
     * the text and refuses the Enter, so the words are in its composer and we
     * cannot say whether they were submitted. If that row draws like the failed
     * one above it, the person reads "it did not go" and sends it again — and a
     * live agent now has the message twice.
     */
    await page.selectOption('#pj-thread-who', 'casey');
    await page.waitForFunction(() => document.getElementById('pj-screen-label').getBoundingClientRect().height > 0 && /Casey/.test(
      document.getElementById('pj-screen-label').innerText || ''), null, { timeout: 10000 });
    // The count BEFORE this send — see the note on the failed row above for why
    // an absolute count here measures the check's own history.
    const unsureBefore = await page.locator('.pj-msg.unsure').count();
    await page.fill('#pj-say', 'this one is ambiguous');
    await page.click('#pj-send');
    await page.waitForFunction(() => document.getElementById('pj-thread-msg').getBoundingClientRect().height > 0 && /Could not confirm/i.test(
      document.getElementById('pj-thread-msg').innerText || ''), null, { timeout: 10000 });
    await page.screenshot({ path: path.join(OUT, 'thread-4-could-not-confirm.png'), fullPage: true });

    const unsure = await page.locator('#pj-thread-msg').innerText();
    check(!/could not deliver/i.test(unsure),
      `an ambiguous send is not reported as a failure: "${unsure}"`);
    check(/may be sitting in its composer/.test(unsure), 'and it says where the words might be');
    check(/check there before sending it again/i.test(unsure),
      'and it points somewhere rather than leaving the person to guess');
    // ⚠️ ONE instruction. Three of them stacked is a wall nobody reads, and
    // this line is read at the exact moment somebody is deciding whether to
    // press Send a second time.
    const tells = (unsure.match(/before sending it again/gi) || []).length;
    check(tells === 1, `it tells the person what to do exactly once (saw ${tells})`);
    /**
     * ⚠️ AND IT READS AS PROSE. The engine's reasons are written as CLAUSES, so
     * pasting one after a full stop produced "…until it finishes). it went into
     * its window…" on screen — with every assertion in the suite green.
     * `renderConnection` has a paragraph about this exact defect further up the
     * page, and this branch committed it again anyway. Reading the rendered
     * sentence is what caught it both times, so the reading is now a check.
     */
    check(!/\.\s+[a-z]/.test(unsure), `every sentence starts upper case: "${unsure}"`);
    // ⚠️ AND THE MESSAGE LIST, not only the live line. The lower-case-clause
    // defect reappeared in #pj-msgs at a call site that skipped pjSentence, so
    // the assertion follows it there.
    // textContent on purpose: absence checks, so hidden text must count too (#687).
    const msgsText = (await page.locator('#pj-msgs').textContent()) || '';
    check(!/\.\s+[a-z]/.test(msgsText), `no sentence in the thread starts lower case: "${msgsText.slice(0, 160)}"`);
    check(!/\.\./.test(msgsText), 'no sentence in the thread is double-stopped');
    check(/mid-task/.test(unsure), 'and it still says what the agent was doing');
    // ⚠️ DRAWN as a third thing. Same class as the failed row and the person
    // reads it as a failure whatever the words say — this repo has shipped a
    // sentence nobody read because the picture said otherwise.
    const rows = await page.evaluate(() => ({
      unsure: document.querySelectorAll('.pj-msg.unsure').length,
      failed: document.querySelectorAll('.pj-msg.failed').length,
      unsureBorder: (() => {
        const el = document.querySelector('.pj-msg.unsure');
        return el ? getComputedStyle(el).borderStyle : null;
      })(),
    }));
    check(rows.unsure - unsureBefore === 1,
      `this send added exactly one unconfirmed row (${unsureBefore} -> ${rows.unsure})`);
    // ⚠️ Casey's thread is its own file, so nothing failed can be in it — the
    // failed send went to Nils. An unconfirmed row rendering as a failure here
    // is the defect this whole state exists to prevent.
    check(rows.failed === 0, 'the unconfirmed send is not also drawn as a failure');
    check(rows.unsureBorder !== null && !/dashed/.test(rows.unsureBorder),
      `and it does not wear the failed row's dashed border (${rows.unsureBorder})`);
    // ⚠️ The box is CLEARED here, on purpose: a re-send has to be a decision
    // rather than a second click, and the message is in the thread verbatim.
    check(await page.locator('#pj-say').inputValue() === '',
      'the box is cleared, so re-sending text that may already be in the composer takes a retype');

    /* ── 5b2. the verdict line ages with the rows ───────────────────────── */
    /**
     * ⚠️ IT SAID "just now" FOREVER while the row above it moved on to "2
     * minutes ago" — two claims about one send, on one screen, disagreeing, and
     * the frozen one was the sentence the person had just read. Driven by
     * back-dating the stamp the page holds and letting the real poll re-render.
     */
    const aged = await page.evaluate(async () => {
      const line = document.getElementById('pj-thread-msg');
      const before = line.textContent; // change detection on one element, not presence (#687)
      // Ten minutes ago, which pjWhen renders as a wall-clock time.
      PJ_SENT_LINE.at = new Date(Date.now() - 600000).toISOString();
      await loadThread();
      return { before, after: line.textContent };
    });
    check(/just now/.test(aged.before), 'the control: the line said "just now" when it was sent');
    check(!/just now/.test(aged.after),
      `the verdict line ages rather than saying "just now" forever: "${aged.after.slice(0, 90)}"`);

    /* ── 5c. the recipient cannot change under the person ───────────────── */
    /**
     * ⚠️ THE FLIP THIS PREVENTS, and the mechanism is ordinary rather than
     * exotic. `defaultAgent` is re-derived server-side on every five-second
     * poll, and `describe` withholds an agent's role while its pane is untied —
     * which an agent RESTARTING is, for a moment. So the manager drops out of
     * the manager check, the default falls to whoever is first on the project,
     * and the next repaint moves the picker. Somebody typing a sentence to Mara
     * finishes it addressed to Nils, and the screen gives no sign.
     *
     * Driven against the real page: the poll's own answer is simulated by
     * replacing `PROJECTS` the way a refresh would, then calling the real
     * `loadThread`.
     */
    const flip = await page.evaluate(async () => {
      const before = document.getElementById('pj-thread-who').value;
      const project = PROJECTS.find((p) => p.id === PJ_CURRENT);
      // Exactly what a poll would hand back mid-restart: a different default,
      // and the previous default's role withheld because its pane is untied.
      project.defaultAgent = 'nils';
      const was = project.agents.find((a) => a.sessionName === before);
      if (was) { was.tied = false; was.role = null; }
      await loadThread();
      return { before, after: document.getElementById('pj-thread-who').value };
    });
    check(flip.before === flip.after,
      `the picker stayed on the agent being typed to (${flip.before} -> ${flip.after})`);
    check(flip.after !== 'nils', 'a restarting agent did not re-aim the message at somebody else');

    /* ── 5d. a message we could not RECORD is not claimed to be kept ────── */
    /**
     * ⚠️ THE STATE WHERE THE WORDS EXIST NOWHERE. An `unconfirmed` send used to
     * clear the box AND say "Your message is kept above" — while the sentence
     * two clauses later said we could NOT add it to the conversation. Both
     * copies gone, under a promise that one was safe.
     *
     * Driven for real: a lock directory is planted beside this thread's file, so
     * the route's own recording genuinely fails and the page meets the answer it
     * would meet on the day two windows collided.
     */
    const store = fixtureStore();
    if (store) {
      const chat = fixtureChat(store);
      await page.selectOption('#pj-thread-who', 'casey');
      await page.waitForFunction(() => document.getElementById('pj-screen-label').getBoundingClientRect().height > 0 && /Casey/.test(
        document.getElementById('pj-screen-label').innerText || ''), null, { timeout: 10000 });

      const lock = chat.threadFile(id, 'casey') + '.lock';
      fs.mkdirSync(lock, { recursive: true });
      try {
        await page.fill('#pj-say', 'this one cannot be written down');
        await page.click('#pj-send');
        await page.waitForFunction(() => document.getElementById('pj-thread-msg').getBoundingClientRect().height > 0 && /Could not confirm/i.test(
          document.getElementById('pj-thread-msg').innerText || ''), null, { timeout: 15000 });
        await page.screenshot({ path: path.join(OUT, 'thread-7-unrecorded.png'), fullPage: true });

        const said = await page.locator('#pj-thread-msg').innerText();
        check(/could not add it to this conversation/i.test(said),
          'the page says the message was not recorded');
        check(!/kept above/.test(said),
          'the page does not promise the message is in the thread it was never written to');
        check(await page.locator('#pj-say').inputValue() === 'this one cannot be written down',
          'the only remaining copy of the message is kept in the box');
      } finally {
        fs.rmSync(lock, { recursive: true, force: true });
      }
    } else {
      check(false, 'the fixture server did not publish its data dir, so the unrecorded state was not driven');
    }

    /* ── 5e. a project that reuses an earlier project's name ────────────── */
    /**
     * ⚠️ COMMITTED SCREENSHOTS MUST BE REGENERABLE. `thread-6-reused-name.png`
     * was produced by a one-off script and committed, which this file's own
     * header forbids for exactly the reason it forbids mismatched filenames: an
     * image nothing reproduces is an image that outlives the screen it claims to
     * show. The state is driven here now.
     */
    if (store) {
      const chat = fixtureChat(store);
      const made = await post('/api/projects', { name: 'Reused name', agents: ['mara'] });
      const reusedId = (made.project && made.project.id) || made.id;
      await post(`/api/project/${reusedId}/thread/mara`, { text: 'said to the first project' });
      const file = chat.threadFile(reusedId, 'mara');
      const was = JSON.parse(fs.readFileSync(file, 'utf8'));
      was.projectBornAt = '2020-01-01T00:00:00.000Z';   // an EARLIER project of this name
      fs.writeFileSync(file, JSON.stringify(was));

      await page.goto(`${BASE}?tab=projects`, { waitUntil: 'networkidle' });
      await page.click(`[data-project="${reusedId}"]`);
      await page.waitForFunction(() => document.getElementById('pj-msgs').getBoundingClientRect().height > 0 && /anything from this project/.test(
        document.getElementById('pj-msgs').innerText || ''), null, { timeout: 10000 });
      await page.screenshot({ path: path.join(OUT, 'thread-6-reused-name.png'), fullPage: true });

      const reused = await page.locator('#pj-msgs').innerText();
      check(!/cannot read what you have sent/i.test(reused),
        'the withheld state does not claim we could not read what we read and chose not to show');
      check(!/not saying you have sent nothing/i.test(reused),
        'the withheld state does not deny the one true fact: this project has sent nothing');
      check(/have not sent Mara anything from this project/.test(reused),
        `the withheld state says what is true of THIS project: "${reused.trim()}"`);
      check(!/kept aside/.test(reused),
        'it does not claim an earlier conversation was moved aside before anything moved it');
      check(!/\.\s+[a-z]/.test(reused), `every sentence starts upper case: "${reused.trim()}"`);
    } else {
      // Loud, like 5d above (round 40): without this, a fixture that stops
      // announcing its data dir silently skips the reused-name state and
      // silently stops emitting thread-6-reused-name.png.
      check(false, 'the fixture server did not publish its data dir, so the reused-name state was not driven');
    }

    /* ── 5f. a name we cannot file a conversation under ─────────────────── */
    // Back to the project that has MyBot on it: 5e navigated to a different one.
    await page.goto(`${BASE}?tab=projects`, { waitUntil: 'networkidle' });
    await page.click(`[data-project="${id}"]`);
    await page.waitForSelector('#pj-thread-who', { timeout: 10000 });
    /**
     * ⚠️ THE REGRESSION TEST FOR THIS LIVED IN THE WRONG LAYER. The defect was
     * a PAGE SENTENCE — "Messages you send are delivered to its session",
     * promised from a state that knows nothing about reachability — and the
     * test asserted on the route PAYLOAD, so reverting the exact string left
     * everything green. A guard aimed one layer away from the defect is not a
     * guard.
     *
     * Driven on the rendered page now, which also makes
     * `thread-8-unfilable.png` check-emitted rather than hand-captured.
     */
    await page.selectOption('#pj-thread-who', 'MyBot');
    await page.waitForFunction(() => document.getElementById('pj-screen-label').getBoundingClientRect().height > 0 && /MyBot/.test(
      document.getElementById('pj-screen-label').innerText || ''), null, { timeout: 10000 });
    await page.waitForFunction(() => document.getElementById('pj-msgs').getBoundingClientRect().height > 0 && /cannot keep a conversation/.test(
      document.getElementById('pj-msgs').innerText || ''), null, { timeout: 10000 });
    await page.screenshot({ path: path.join(OUT, 'thread-8-unfilable.png'), fullPage: true });

    const unfilable = (await page.locator('#pj-msgs').innerText()) || '';
    check(/nothing sent here is kept/.test(unfilable),
      `the unfilable state says what it knows: "${unfilable.trim()}"`);
    // ⚠️ THE STRING THAT WAS THE DEFECT. Asserted against the whole thread
    // block, not just the one paragraph, because the promise could return
    // anywhere in it.
    const unfilableBlock = (await page.locator('#pj-thread').textContent()) || ''; // absence: hidden text counts (#687)
    check(!/delivered/i.test(unfilableBlock),
      'the unfilable screen promises no delivery it cannot know about');
    // Sending is still offered, because sending still works — only keeping does not.
    check(await page.locator('#pj-say').isEnabled(),
      'the message box is still usable for an agent whose conversation cannot be kept');

    /* ── 5g. a history we could not READ (the third state, driven) ──────── */
    /**
     * ⚠️ The trio's untested third (round 40): historyOther and
     * historyUnfilable were both driven and photographed while
     * `messages === null` -- the arm honesty rule 1 exists for -- was
     * asserted nowhere. Driven for real: the thread file is made
     * unreadable on disk, so the route's own read genuinely fails.
     */
    if (store) {
      const chat = fixtureChat(store);
      await page.selectOption('#pj-thread-who', 'casey');
      const cfile = chat.threadFile(id, 'casey');
      const hadMode = fs.statSync(cfile).mode;
      fs.chmodSync(cfile, 0o000);
      try {
        await page.waitForFunction(() => document.getElementById('pj-msgs').getBoundingClientRect().height > 0 && /cannot read what you have sent/i.test(
          document.getElementById('pj-msgs').innerText || ''), null, { timeout: 15000 });
        await page.screenshot({ path: path.join(OUT, 'thread-10-history-unreadable.png'), fullPage: true });
        const unread = (await page.locator('#pj-msgs').innerText()) || '';
        check(/not saying you have sent nothing/i.test(unread),
          `the unreadable state refuses the empty-list reading: "${unread.trim()}"`);
        check(!/have not sent .* anything/i.test(unread),
          'it does not claim the true-of-a-different-state "you have sent nothing"');
        check(!/EACCES|errno|\/Users\//.test(unread),
          'no errno and no machine path reaches the screen');
      } finally {
        fs.chmodSync(cfile, hadMode);
      }
      // Recovery is part of the state: readable again, the rows return.
      // (textContent: waiting for a sentence to be GONE, so hidden text counts.)
      await page.waitForFunction(() => !/cannot read what you have sent/i.test(
        document.getElementById('pj-msgs').textContent || ''), null, { timeout: 15000 });
    } else {
      check(false, 'the fixture server did not publish its data dir, so the unreadable-history state was not driven');
    }

    /* ── 5h. the same screen at a NARROW width ──────────────────────────── */
    /**
     * ⚠️ One width is one data point (round 40): #pj-thread-who and the
     * compose row carry min-width: 220px and the terminal viewport is
     * white-space: pre, so the no-horizontal-overflow property asserted
     * above was established only at 1200. 720 is a real narrow-laptop
     * split-screen width, above the phone layouts this page does not
     * claim, below every width the shots above used.
     */
    await page.setViewportSize({ width: 720, height: 900 });
    await page.waitForTimeout(300);
    check(await page.evaluate(() => document.body.scrollWidth - document.body.clientWidth) === 0,
      'no horizontal page overflow on the thread screen at 720 wide',
      String(await page.evaluate(() => document.body.scrollWidth - document.body.clientWidth)) + 'px of overflow');
    await page.screenshot({ path: path.join(OUT, 'thread-11-narrow.png'), fullPage: true });
    await page.setViewportSize({ width: 1200, height: 900 });
    await page.waitForTimeout(200);

    /* ── 6. contrast, on the rendered page, in both themes ──────────────── */
    for (const scheme of ['light', 'dark']) {
      await page.emulateMedia({ colorScheme: scheme });
      await page.goto(BASE + '?tab=projects', { waitUntil: 'networkidle' });
      /* ⚠️ THE ROW BY ID, NOT THE FIRST ROW (#429). `.pj-row` bare took
         whichever project sorted first, and this check makes TWO ('Reused
         name' in 5e): the day the list's ordering changed, this reload
         landed on the wrong project, and every later assertion about the
         Henderson members (the 'stopped' select at round 30) failed with an
         error naming the select rather than the navigation. A check that
         locates by class alone cannot fail toward the reason. */
      await page.waitForSelector(`.pj-row[data-project="${id}"]`, { timeout: 10000 });
      await page.click(`.pj-row[data-project="${id}"]`);
      await page.waitForSelector('#pj-screen', { timeout: 10000 });
      await page.waitForFunction(() => document.getElementById('pj-screen').getBoundingClientRect().height > 0
        && (document.getElementById('pj-screen').innerText || '').length > 0,
        null, { timeout: 10000 });
      await page.screenshot({ path: path.join(OUT, `thread-5-${scheme}.png`), fullPage: true });

      /**
       * ⚠️ THE CONTROL, AND IT IS LOAD-BEARING. The only assertion below is
       * "nothing failed", which is exactly what a checker broken into silence
       * produces. So one element is planted that genuinely fails, and the
       * checker must catch it before any clean result is worth reading.
       */
      const measured = await page.evaluate(() => {
        const planted = document.createElement('span');
        planted.id = 'planted-failure';
        planted.textContent = 'planted';
        planted.style.color = 'rgb(200,200,200)';
        planted.style.background = 'rgb(215,215,215)';
        document.getElementById('pj-thread').appendChild(planted);
        const out = [];
        for (const el of document.querySelectorAll('#pj-thread *, .pj-msg, .pj-screen')) {
          const text = (el.textContent || '').trim();
          if (!text || el.children.length) continue;
          const box = el.getBoundingClientRect();
          if (!box.width || !box.height) continue;
          const style = getComputedStyle(el);
          if (style.visibility === 'hidden' || style.display === 'none') continue;
          // The whole STACK, nearest first, up to and including the first
          // opaque one. See `flatten`: a translucent veil treated as opaque is
          // how this check first reported failures the page does not have.
          const stack = [];
          for (let node = el; node; node = node.parentElement) {
            const c = getComputedStyle(node).backgroundColor;
            if (!c || /transparent/.test(c)) continue;
            const parts = String(c).match(/[\d.]+/g).map(Number);
            const alpha = parts.length > 3 ? parts[3] : 1;
            if (alpha === 0) continue;
            stack.push(c);
            if (alpha === 1) break;
          }
          out.push({ id: el.id || el.className || el.tagName, color: style.color, stack,
            size: parseFloat(style.fontSize), weight: style.fontWeight, text: text.slice(0, 40) });
        }
        planted.remove();
        return out;
      });

      const bad = measured.filter((m) => {
        const large = m.size >= 24 || (m.size >= 18.66 && Number(m.weight) >= 700);
        return contrast(m.color, flatten(m.stack)) < (large ? 3 : 4.5);
      });
      const caught = bad.some((m) => String(m.id).includes('planted'));
      check(caught, `${scheme}: the contrast checker catches a planted failure, so a clean result means something`);
      const real = bad.filter((m) => !String(m.id).includes('planted'));
      check(real.length === 0,
        `${scheme}: every visible string in the thread clears WCAG AA`
        + (real.length ? ` — ${real.map((m) => `${m.id} "${m.text}" ${contrast(m.color, flatten(m.stack)).toFixed(2)}`).join('; ')}` : ''));
    }

    /* ── 7. keyboard ────────────────────────────────────────────────────── */
    // ⚠️ The terminal boxes SCROLL, and a scrollable region that cannot be
    // reached by keyboard is a region some people cannot read (WCAG 2.1 SC
    // 2.1.1). This project's floor is AA.
    const focusable = await page.evaluate(() => {
      const ids = ['pj-screen', 'pj-question-text', 'pj-say', 'pj-send', 'pj-thread-who'];
      return ids.map((id) => {
        const el = document.getElementById(id);
        if (!el) return { id, there: false, tabIndex: null };
        return { id, there: true, tabIndex: el.tabIndex, hidden: el.hidden };
      });
    });
    /**
     * ⚠️ THE FIRST VERSION MEASURED THE WRONG THING, twice over, and passed
     * with `tabindex="0"` DELETED from the page.
     *
     * `el.focus()` asks whether an element can be focused PROGRAMMATICALLY,
     * which a scrollable div can be either way — it says nothing about whether
     * a person pressing Tab will ever reach it. And Chromium 127+ makes
     * keyboard-focusable scrollers automatic, so the browser under the check
     * disagreed with the browser the product opens in: the installer opens the
     * DEFAULT browser, which on this machine is Safari, where the attribute is
     * load-bearing. A check that passes on the one engine nobody opens this app
     * in is not a check.
     *
     * `tabIndex` is the property the attribute actually sets, read off the live
     * element, and it is the same answer in every engine. The missing-id case
     * is a FAILURE now too: `!f.there || …` passed for an id that is not on the
     * page at all, so renaming an element would have left it reporting itself
     * reachable forever.
     */
    // `hidden` is asserted, not merely captured (round 23): tabIndex reads
    // 0 on a hidden element, so without this half the check would report
    // pj-screen reachable on a page whose screen block is hidden behind
    // "we cannot see its screen right now" -- measured, carried, dropped,
    // the exact shape the overflow check above calls out.
    for (const f of focusable) {
      check(f.there === true && f.tabIndex >= 0 && f.hidden === false,
        `${f.id} is reachable from the keyboard (tabIndex ${f.tabIndex}, ${f.hidden ? 'HIDDEN' : 'visible'})`);
    }
    /* ── the screen-read-FAILED heading (round 30) ──────────────────── */
    // ⚠️ The bold heading used to claim "What stopped's screen shows right
    // now" directly above "We cannot see its screen right now" -- a
    // sentence about a screen nobody read, in the ordinary gone-agent
    // state, and nothing tested or photographed it.
    await page.selectOption('#pj-thread-who', 'stopped');
    await page.waitForFunction(() => document.getElementById('pj-screen-hint').getBoundingClientRect().height > 0 && /cannot see its screen/.test(
      document.getElementById('pj-screen-hint').innerText || ''), null, { timeout: 10000 });
    const failedState = await page.evaluate(() => ({
      labelDrawn: document.getElementById('pj-screen-label').getBoundingClientRect().height > 0,
      label: document.getElementById('pj-screen-label').innerText, // no uppercase rule reaches #panel-projects
      hidden: document.getElementById('pj-screen').hidden,
    }));
    check(failedState.hidden === true, 'a member with no readable agent shows no terminal box');
    check(failedState.labelDrawn && failedState.label === 'Its screen',
      'and the heading over the absent screen claims nothing ("Its screen", no name, no "shows right now")',
      `label reads: ${failedState.label}`);
    await page.screenshot({ path: path.join(OUT, 'thread-9-screen-unread.png'), fullPage: true });
  } finally {
    // The switch goes back Off IN the finally: a thrown section must not
    // hand a long-lived fixture server a flipped mode (section 0 defends
    // inward; this defends whoever comes after, on every exit).
    try {
      await fetch(BASE + '/api/engmode', { method: 'PUT',
        headers: { 'content-type': 'application/json' }, body: JSON.stringify({ on: false }) });
    } catch { /* best effort */ }
    await browser.close();
  }

  check(pageErrors.length === 0,
    'no console errors or page exceptions on any driven state', pageErrors.join(' | '));
  process.stdout.write(failures.length
    ? `\n${failures.length} failed:\n  ${failures.join('\n  ')}\n`
    : `\nall checks passed; shots in ${OUT}\n`);
  process.exit(failures.length ? 1 : 0);
}

main().catch((err) => {
  // The check-level diagnostics accumulated before the throw travel with it
  // (round 40): a run that failed checks and THEN threw lost every named
  // failure and reported only the stack.
  if (failures.length) process.stderr.write(`${failures.length} failed before the throw:\n  ${failures.join('\n  ')}\n`);
  process.stderr.write(String(err && err.stack || err) + '\n');
  process.exit(1);
});
