// Browser-check-surface: d-doctrine-add
'use strict';
/**
 * #1841: the view-agent-detail header redesign, on a screen (Josh, 2026-09-02).
 *
 * `node --test` cannot see any of this: the five parts are all DOM outcomes of
 * the real painters, and web/index.html has no unit coverage at all. This drives
 * the real page and the real painters and reads the real DOM.
 *
 * The five parts:
 *   1. The working-rules prompt moved OFF the header and ONTO the Instructions
 *      tab, for BOTH doctrine cases (made-before-rules -> #d-doctrine-note, and
 *      the Kosmos-made reports-to case -> #d-instr-reports), each with an
 *      "Add Instructions & Restart" button, and the Instructions tab dot lights.
 *   2. The hand-edited stale case keeps a redesigned HEADER card: short,
 *      "[name] needs to be restarted", a [Restart] button (never "Restart it"),
 *      one short idle line.
 *   3. (#3043 -> #3271) The reported self-quote is dropped from the task line beside
 *      the bubble. #3043 relocated it to a #d-why explanation note under the name;
 *      #3271 (Josh 2026-09-18) REMOVED that note, so no reason line renders in the
 *      header at all. Part 3 below asserts, via real openDetail, that #d-why does not
 *      exist (while the #d-task engine-state sentence is kept).
 *   4. The role in #d-meta is bold; the model is not.
 *   5. No "it" for an agent in the restart copy: the header card and the idle
 *      line say the name / "them", asserted in Part 2 below.
 *
 * ⚠️ WHY IT DRIVES THE PAINTERS DIRECTLY for parts 1 and 2. The stale and
 * doctrine states are produced by the engine from real instruction files and
 * timestamps, which the fixture cannot arrange without a whole doctrine/staleness
 * apparatus. `renderStale` and the doctrine DOM are the exact code that changed,
 * so the check loads the real page, sets `CURRENT` (which renderStale reads for
 * the open agent, exactly as production does), calls the real painter with the
 * state object the engine emits, and asserts the real DOM. Parts 3 and 4 run
 * through the real `openDetail` on a real fixture card.
 *
 *   node docs/browser-checks/render-detail-header-1841.js            # headed
 *   HEADED=0 node docs/browser-checks/render-detail-header-1841.js   # headless
 *   NODE_PATH=~/work/pw-runtime/node_modules HEADED=0 node docs/browser-checks/render-detail-header-1841.js
 */
require('./lib-sandbox-home.js'); // #3675: never read the host Mac's real accounts
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-dh-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
process.env.AGENT_WORKFORCE_WORKERS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-dh-workers-'));
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_CONFIG_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-dh-config-'));
process.env.AGENT_WORKFORCE_LAUNCH = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-dh-launch-'));
process.env.AGENT_WORKFORCE_PROJECTS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-dh-projects-'));
process.env.AGENT_WORKFORCE_TMUX_BIN = '/bin/echo';

const { chromium } = require('playwright');
const fleet = require('../../test-support/fleet');
const create = require('../../engine/create');
const srv = require('../../server.js');

const OUT = process.env.SHOT_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'dh-shots-'));
const fail = [];
function chk(ok, label, extra) {
  console.log((ok ? 'PASS  ' : 'FAIL  ') + label + (extra ? '  ' + extra : ''));
  if (!ok) fail.push(label);
}

(async () => {
  fleet.install([
    fleet.agent('beatrix', { state: 'idle', displayName: 'Beatrix', role: 'Collections Coordinator' }),
  ]);
  // A plist so the agent has a recorded model, and #d-meta carries a model
  // segment to prove the bold is on the role ONLY.
  fs.writeFileSync(create.plistPath('beatrix'),
    create.plistFor('beatrix', '/bin/echo', '/opt/homebrew/bin/tmux', 'claude-sonnet-5'), 'utf8');

  const server = await srv.start(0);
  const URL = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ headless: process.env.HEADED === '0' });
  try {
    const page = await browser.newPage({ viewport: { width: 1400, height: 950 } });
    const errs = [];
    page.on('pageerror', (e) => errs.push(e.message));
    await page.goto(URL, { waitUntil: 'networkidle' });
    if (await page.$('#firstrun:not([hidden])')) { await page.keyboard.press('Escape'); await page.waitForTimeout(400); }
    // The Escape can race the overlay (seen: #firstrun still took the click); close it for sure before clicking.
    await page.evaluate(() => { const fr = document.getElementById('firstrun'); if (fr && !fr.hidden && typeof frClose === 'function') frClose(); });
    await page.waitForSelector('[data-agent="beatrix"]', { timeout: 8000 });
    await page.click('[data-agent="beatrix"]');
    await page.waitForSelector('#panel-detail:not([hidden])');
    await page.waitForTimeout(300);

    // ── Part 1 structure: the doctrine prompt is on the Instructions tab, not
    // the header, and reads as "Add Instructions & Restart". ────────────────
    const struct = await page.evaluate(() => {
      const note = document.getElementById('d-doctrine-note');
      const reports = document.getElementById('d-instr-reports');
      const inInstr = (el) => !!(el && el.closest('#d-sec-instr'));
      const inHeader = (el) => !!(el && el.closest('.dhead'));
      return {
        noteInInstr: inInstr(note), noteInHeader: inHeader(note),
        reportsInInstr: inInstr(reports),
        addLabel: (document.getElementById('d-doctrine-add') || {}).textContent,
        reportsLabel: (document.getElementById('d-instr-reports-go') || {}).textContent,
      };
    });
    chk(struct.noteInInstr && !struct.noteInHeader, 'Part 1: the doctrine prompt lives on the Instructions tab, not the header', JSON.stringify(struct));
    chk(struct.reportsInInstr, 'Part 1: the reports-to section lives on the Instructions tab', JSON.stringify(struct));
    chk(struct.addLabel === 'Add Instructions & Restart', 'Part 1: the doctrine button reads "Add Instructions & Restart"', struct.addLabel);
    chk(struct.reportsLabel === 'Add Instructions & Restart', 'Part 1: the reports button reads "Add Instructions & Restart"', struct.reportsLabel);

    // ── Part 4 (#3385, Josh 2026-09-21): #d-meta is now the TITLE ONLY. The provider, account
    // and model segments (#2833) were dropped to simplify the page when the header moved into the
    // left column ("remove the provider account and model information ... to simplify this page").
    // So #d-meta reads as a plain title line under the name: no <b>, no middot, no model. ───────
    const meta = await page.evaluate(() => {
      const el = document.getElementById('d-meta');
      return { html: el.innerHTML, text: el.textContent, boldCount: el.querySelectorAll('b').length, hidden: el.hidden };
    });
    chk(meta.text.includes('Collections Coordinator'), 'Part 4 (#3385): #d-meta carries the title', JSON.stringify(meta));
    chk(meta.hidden === false, 'Part 4 (#3385): #d-meta is shown when it has a title (not hidden)', JSON.stringify(meta));
    chk(meta.boldCount === 0 && !/·/.test(meta.html), 'Part 4 (#3385): no bold segment and no middot subtitle', JSON.stringify(meta));
    chk(!/Claude Sonnet 5/i.test(meta.html) && !/Anthropic|OpenAI/.test(meta.html),
      'Part 4 (#3385): the provider and model are gone from the header', meta.html);

    // ── Part 4, the role-less arm: an agent with no role AND a real (non-derived) name leaves
    // #d-meta with nothing to show, so it renders EMPTY *and hidden* -- an empty-but-shown element
    // would still take a flex slot and double the name->badge gap in the column (#3385 iter-9).
    // Driven through the real openDetail on a role-less clone. ────────────────────────────────
    const roleless = await page.evaluate(() => {
      const real = LAST[0];
      const sn = real.sessionName;
      LAST[0] = { ...real, role: '', profile: null, nameDerived: true };
      openDetail(sn);
      const el = document.getElementById('d-meta');
      const out = { html: el.innerHTML, hidden: el.hidden };
      LAST[0] = real;
      openDetail(sn); // restore
      return out;
    });
    chk(roleless.html === '' && !/Collections Coordinator/.test(roleless.html), 'Part 4 (#3385): a role-less named agent shows no title (empty #d-meta)', JSON.stringify(roleless));
    chk(roleless.hidden === true, 'Part 4 (#3385): an empty #d-meta is hidden so it does not double the name->badge gap', JSON.stringify(roleless));

    // ── Part 5 (#3385): fitDetailName shrinks the name to fit the left column, and it must fire
    // on a COLD open (a board click straight into detail), not only a warm re-open. The identity
    // column has a real clientWidth only once #panel-detail is shown, so the fit MUST run AFTER
    // showTab reveals the panel (BLOCKER-1); if it ran before, clientWidth would be 0 on the cold
    // path and --dname-size would stay 1.5rem. We reproduce the cold condition by returning to the
    // board (showTab('agents') -> #panel-detail display:none) before each open, exactly as a fresh
    // board click sees it. The earlier version opened while the panel was ALREADY visible, which
    // MASKED the cold-open no-op (it passed with the bug present). ──────────────────────────────
    const shrink = await page.evaluate(() => {
      const el = document.getElementById('d-name');
      const real = LAST[0];
      // Short name, cold: keeps the base 1.5rem.
      showTab('agents');
      openDetail(real.sessionName);
      const short = el.style.getPropertyValue('--dname-size').trim();
      // #3415: the name element keeps `overflow: hidden` for the width ellipsis, so a line-box
      // shorter than the glyphs clips the descenders off the bottom. scrollHeight > clientHeight
      // is that clip.
      const shortClipped = el.scrollHeight > el.clientHeight;
      // Long name, cold: must shrink below the base. This is the exact path BLOCKER-1 broke
      // (fit before the reveal -> clientWidth 0 -> no shrink).
      showTab('agents');
      LAST[0] = { ...real, name: 'Maximilian Alexander Thornbury-Whitfield the Third' };
      openDetail(real.sessionName);
      const long = el.style.getPropertyValue('--dname-size').trim();
      const longClipped = el.scrollHeight > el.clientHeight;
      // #3385 follow-up: past the 0.55rem floor the ellipsis is the designed fallback (this 51-letter
      // name reaches it in the 220px column), so it may be cut only AT the floor.
      const longCut = el.scrollWidth > el.clientWidth + 1;
      // And a long name that fits above the floor FITS WHOLE: measured before the fix, this 40-letter
      // one was cut with an ellipsis at 10.7px (one proportional step undershot, the font drawing small
      // text relatively wider).
      showTab('agents');
      LAST[0] = { ...real, name: 'Maximiliana Montgomery-Featherstonehaugh' };
      openDetail(real.sessionName);
      const mid = el.style.getPropertyValue('--dname-size').trim();
      const midCut = el.scrollWidth > el.clientWidth + 1;
      LAST[0] = real; openDetail(real.sessionName);   // restore (panel back on detail, Beatrix)
      return { short, long, shortClipped, longClipped, longCut, mid, midCut };
    });
    chk(shrink.midCut === false && parseFloat(shrink.mid) > 0.55 && (shrink.longCut === false || shrink.long === '0.550rem'),
      'Part 5 (#3385 follow-up): a long name that can fit above the floor fits whole (no ellipsis); only a name past the floor is cut', JSON.stringify(shrink));
    /* #3385 follow-up: on a phone the Talk view draws the name at a fixed 1.125rem, which overrode the
       fit, so a long name was cut at 18px. It shrinks there too now, and a short one keeps 18px. */
    // kosmos#9608 2b: a phone is narrow AND touch, so this part opens its own touch page at 412 px (a 412 px window with a
    // mouse keeps the desktop layout and the rail, not the phone Talk header).
    const pp = await browser.newPage({ viewport: { width: 412, height: 900 }, hasTouch: true });
    pp.on('pageerror', (e) => errs.push(e.message));
    await pp.goto(URL, { waitUntil: 'networkidle' });
    await pp.evaluate(() => { const fr = document.getElementById('firstrun'); if (fr && !fr.hidden && typeof frClose === 'function') frClose(); });
    await pp.waitForSelector('[data-agent="beatrix"]', { timeout: 8000 });
    await pp.click('[data-agent="beatrix"]');
    await pp.waitForSelector('#panel-detail:not([hidden])');
    await pp.waitForTimeout(300);
    const phone = await pp.evaluate(async () => {
      const el = document.getElementById('d-name');
      const real = LAST[0];
      showTab('agents');
      LAST[0] = { ...real, name: 'Maximilian Alexander Thornbury-Whitfield the Third' };
      openDetail(real.sessionName);
      const talk = !document.getElementById('d-sec-talk').hidden;
      const longPx = parseFloat(getComputedStyle(el).fontSize);
      const longCut = el.scrollWidth > el.clientWidth + 1;
      // Round 2: a section change re-fits the name for THAT section (the phone draws it at different sizes
      // in Talk and Profile), so it is whole in Profile, and whole again back in Talk.
      const frames = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const talkVar = el.style.getPropertyValue('--dname-size').trim();
      detailGo('profile'); await frames();
      const profVar = el.style.getPropertyValue('--dname-size').trim();
      const profCut = el.scrollWidth > el.clientWidth + 1;
      detailGo('talk'); await frames();
      const backCut = el.scrollWidth > el.clientWidth + 1;
      const backVar = el.style.getPropertyValue('--dname-size').trim();
      showTab('agents');
      LAST[0] = real; openDetail(real.sessionName);
      const shortPx = parseFloat(getComputedStyle(el).fontSize);
      return { talk, longPx, longCut, shortPx, talkVar, profVar, profCut, backCut, backVar };
    });
    await pp.close();
    await page.waitForTimeout(300);
    chk(phone.talk && phone.longCut === false && phone.longPx < 18 && phone.shortPx === 18,
      'Part 5 (#3385 follow-up): on a phone Talk view a long name shrinks to fit (no ellipsis) and a short one keeps the compact 18px', JSON.stringify(phone));
    chk(phone.profCut === false && phone.profVar !== phone.talkVar && phone.backCut === false && phone.backVar === phone.talkVar,
      'Part 5 (#3385 follow-up, round 2): changing section re-fits the name for that section (whole in Profile at its own size, whole again back in Talk)', JSON.stringify(phone));
    chk(shrink.short === '1.5rem', 'Part 5 (#3385): a short name keeps the base 1.5rem size on a cold open', shrink.short);
    chk(parseFloat(shrink.long) > 0 && parseFloat(shrink.long) < 1.5, 'Part 5 (#3385): a long name shrinks below the base size on a COLD open (fit runs after the panel is shown)', shrink.long);
    chk(shrink.shortClipped === false && shrink.longClipped === false,
      'Part 5 (#3415, Josh 2026-09-22): the identity name is not clipped at the bottom (line-height fits the glyphs, not the inherited ~16px length)', JSON.stringify(shrink));

    // ── Part 3 (#3043 -> #3271, Josh 2026-09-18): the agent's self-reported quote does not
    // print beside the bubble (#d-task), AND there is NO reason line under the name. #3043 had
    // relocated the reason to a #d-why note below the name; #3271 REMOVED that note entirely
    // (Josh, with a screenshot: "we don't want a status line up there ... nothing up there
    // around what their status is getting reported"). So for a REPORTED state #d-task is empty
    // and #d-why does not exist; a reported + rate_limited agent still keeps the engine sentence
    // in #d-task. Driven through the real openDetail on a real card. ────────────────
    const dup = await page.evaluate(() => {
      // The only fixture card; take its real sessionName rather than guessing.
      const real = LAST[0];
      const sn = real.sessionName;
      const read = () => {
        const task = document.getElementById('d-task');
        return {
          whyExists: !!document.getElementById('d-why'),
          taskHidden: task.hidden, taskText: task.textContent,
        };
      };
      // Reported idle: the quote is GONE from the task line, and there is NO #d-why note.
      LAST[0] = { ...real, stateReported: true, because: 'finished responding' };
      openDetail(sn);
      const reported = read();
      // Reported AND rate_limited: the detail header keeps the engine sentence beside the bubble (#6118 removed
      // the noQuote opt-out; the detail bubble already took this unquoted path).
      LAST[0] = { ...real, stateReported: true, because: 'finished the analysis',
                  state: 'rate_limited', stateConfidence: 'scraped' };
      openDetail(sn);
      const reportedLimited = read();
      LAST[0] = real;
      return { sn, reported, reportedLimited };
    });
    chk(dup.reported.taskHidden === true && dup.reported.taskText === '',
      'Part 3 (#3043): the reported quote is dropped from the task line beside the bubble', JSON.stringify(dup.reported));
    chk(dup.reported.whyExists === false,
      'Part 3 (#3271): NO #d-why reason line under the agent name (Josh 2026-09-18: no status line up there)', JSON.stringify(dup.reported));
    chk(dup.reportedLimited.taskHidden === false && /usage limit/i.test(dup.reportedLimited.taskText),
      'Part 3 (#3043): a reported + rate_limited agent keeps the engine sentence beside the bubble', JSON.stringify(dup.reportedLimited));

    // ── Part 2: the hand-edited stale case is the redesigned HEADER card. ────
    const handEdited = await page.evaluate(() => {
      CURRENT = { name: 'Beatrix', sessionName: 'beatrix-discord' };
      renderStale({ state: 'stale' });
      detailDots();
      const el = document.getElementById('d-instr-stale');
      const btn = el.querySelector('.instr-restart');
      const note = el.querySelector('.instr-restart-note');
      const dot = document.querySelector('#d-nav button[data-go="profile"]');
      return {
        staleHidden: el.hidden, staleHtml: el.innerHTML,
        reportsHidden: document.getElementById('d-instr-reports').hidden,
        btnText: btn ? btn.textContent : null,
        btnAgent: btn ? btn.getAttribute('data-restart-agent') : null,
        noteText: note ? note.textContent : null,
        dot: !!(dot && dot.hasAttribute('data-dot')),
      };
    });
    chk(!handEdited.staleHidden && /Beatrix needs to be restarted/.test(handEdited.staleHtml),
      'Part 2: the header card says "[name] needs to be restarted"', handEdited.staleHtml);
    chk(handEdited.btnText === 'Restart', 'Part 2: the button says "Restart", never "Restart it"', JSON.stringify(handEdited.btnText));
    chk(handEdited.btnAgent === 'beatrix-discord', 'Part 2: the button carries the restart target', handEdited.btnAgent);
    chk(/Restarting re-reads the changes and wakes Beatrix/.test(handEdited.noteText || ''), 'Part 2: the restart note names the agent it will wake (autohello #2686 auto-sends the hello, so the old "say hello to wake them" line is gone)', handEdited.noteText);
    chk(!/\bit\b/i.test(handEdited.staleHtml.replace(/<[^>]*>/g, '')), 'Part 2: no "it" for the agent anywhere in the header card', handEdited.staleHtml);
    chk(handEdited.reportsHidden === true, 'Part 2: the reports section is hidden for the hand-edited case', String(handEdited.reportsHidden));
    chk(handEdited.dot === true, 'Part 2: the Instructions tab dot is lit for the header restart card', String(handEdited.dot));

    // ── Part 1b: the Kosmos-made stale case (reports-to) is the Instructions
    // tab section, and the header card clears. ──────────────────────────────
    const kosmos = await page.evaluate(() => {
      CURRENT = { name: 'Beatrix', sessionName: 'beatrix-discord' };
      // Isolate the reports-to case: loadDoctrine shows the doctrine prompt for
      // this rules-less fixture agent, and the doctrine prompt supersedes reports
      // (pinned separately in the precedence check below), so hide it here.
      document.getElementById('d-doctrine-note').hidden = true;
      renderStale({ state: 'stale', wroteBy: { who: 'kosmos', because: 'Kosmos set it to report to Ruth' } });
      detailDots();
      const reports = document.getElementById('d-instr-reports');
      const btn = document.getElementById('d-instr-reports-go');
      const dot = document.querySelector('#d-nav button[data-go="profile"]');
      return {
        reportsHidden: reports.hidden,
        reportsHtml: document.getElementById('d-instr-reports-text').innerHTML,
        staleHidden: document.getElementById('d-instr-stale').hidden,
        btnAgent: btn ? btn.getAttribute('data-restart-agent') : null,
        dot: !!(dot && dot.hasAttribute('data-dot')),
      };
    });
    chk(!kosmos.reportsHidden && /These are updated working rules to help <b>Beatrix<\/b> be more efficient\./.test(kosmos.reportsHtml),
      'Part 1b: the reports-to case reads on the Instructions tab', kosmos.reportsHtml);
    chk(kosmos.staleHidden === true, 'Part 1b: the header restart card clears for the reports-to case', String(kosmos.staleHidden));
    chk(kosmos.btnAgent === 'beatrix-discord', 'Part 1b: the reports button carries the restart target', kosmos.btnAgent);
    chk(kosmos.dot === true, 'Part 1b: the Instructions tab dot is lit for the reports-to case', String(kosmos.dot));

    // ── current: both surfaces clear. ───────────────────────────────────────
    const cleared = await page.evaluate(() => {
      CURRENT = { name: 'Beatrix', sessionName: 'beatrix-discord' };
      renderStale({ state: 'current' });
      return {
        staleHidden: document.getElementById('d-instr-stale').hidden,
        reportsHidden: document.getElementById('d-instr-reports').hidden,
      };
    });
    chk(cleared.staleHidden && cleared.reportsHidden, 'current: both the header card and the reports section are hidden', JSON.stringify(cleared));

    // ── Precedence: when BOTH the doctrine prompt and a Kosmos-made reports-to
    // state are live, the doctrine prompt wins and the reports section stays
    // hidden -- two near-identical "updated working rules" rows would read as a
    // bug. Doctrine adds the missing rules block AND restarts, subsuming the
    // restart-only reports prompt. ────────────────────────────────────────────
    const precedence = await page.evaluate(() => {
      CURRENT = { name: 'Beatrix', sessionName: 'beatrix-discord' };
      // The doctrine prompt is showing (as loadDoctrine would leave it).
      document.getElementById('d-doctrine-note').hidden = false;
      document.getElementById('d-instr-reports').hidden = true;
      // A Kosmos-made stale arrives on the poll: it must NOT re-show reports.
      renderStale({ state: 'stale', wroteBy: { who: 'kosmos', because: 'Kosmos set it to report to Ruth' } });
      const out = {
        doctrineShown: !document.getElementById('d-doctrine-note').hidden,
        reportsHidden: document.getElementById('d-instr-reports').hidden,
        staleHidden: document.getElementById('d-instr-stale').hidden,
      };
      document.getElementById('d-doctrine-note').hidden = true; // reset
      return out;
    });
    chk(precedence.doctrineShown && precedence.reportsHidden && precedence.staleHidden,
      'Precedence: the doctrine prompt supersedes the reports-to prompt when both fire', JSON.stringify(precedence));

    // ── Part 1a dot: showing the doctrine prompt lights the Instructions dot. ─
    const doctrineDot = await page.evaluate(() => {
      document.getElementById('d-instr-stale').hidden = true;
      document.getElementById('d-instr-reports').hidden = true;
      const note = document.getElementById('d-doctrine-note');
      note.hidden = false;
      detailDots();
      const dot = document.querySelector('#d-nav button[data-go="profile"]');
      const lit = !!(dot && dot.hasAttribute('data-dot'));
      note.hidden = true; detailDots();
      const off = !!(dot && dot.hasAttribute('data-dot'));
      return { lit, off };
    });
    chk(doctrineDot.lit === true, 'Part 1a: showing the doctrine prompt lights the Instructions tab dot', String(doctrineDot.lit));
    chk(doctrineDot.off === false, 'CONTROL: with nothing needing you, the Instructions dot is off', String(doctrineDot.off));

    await page.click('#d-nav button[data-go="profile"]');
    await page.waitForTimeout(200);
    await page.screenshot({ path: path.join(OUT, 'detail-header-1841.png'), fullPage: false });

    /* ── #4406: the Instructions box while it loads, when the load fails, and the kept previous version ──
       The page's side, with its requests answered here: this sandbox's stand-in agent is not one the server
       treats as known, so its real route answers 404 (the route itself is tested in server.test.js, "#4406: GET instructions/previous"). */
    /* The sandbox cannot tie its stand-in agent (isNamedOurs reads false, so openDetail never loads its box and
       Try again refuses it, as for any untied agent). The card is marked tied here, the state a real agent's
       Instructions tab is in; the untied case is its own arm below. */
    const SN = await page.evaluate(() => { CURRENT.isNamedOurs = true; return CURRENT.sessionName; });   // the session name the page loads by
    /* The board's own poll must agree, or its 5 s tick reads the stand-in as not ours and takes the editor away
       mid-arm (measured: the arms went red depending on where a tick landed). */
    const CARD = await page.evaluate(() => JSON.parse(JSON.stringify(CURRENT)));
    let pollSaysNotEditable = false;   // flipped by one arm below to feed the poll's editable===false branch
    /* #6022: a poll can be in flight when the check closes the browser; inside the try, its late rejection is caught
       (and a real failure mid-check aborts the request, so it fails fast), instead of crashing the check after it passed. */
    await page.route('**/api/status*', async (route) => {
      try {
        const r = await route.fetch(); let j = null;
        try { j = await r.json(); } catch { return await route.fulfill({ response: r }); }
        /* Tied, and no instructions summary for the poll to act on: the real one reads the stand-in's missing file
           as not editable and would take the editor away. And present: the sandbox board drops the stand-in between
           ticks, which reads to the page as "this agent is no longer under Agents". A real tied agent is neither. */
        if (j && Array.isArray(j.agents)) {
          const at = j.agents.findIndex((a) => a && a.sessionName === SN);
          const card = { ...(at >= 0 ? j.agents[at] : CARD), isNamedOurs: true };
          delete card.instructions;
          if (pollSaysNotEditable) card.instructions = { editable: false };
          if (at >= 0) j.agents[at] = card; else j.agents.push(card);
        }
        return await route.fulfill({ response: r, json: j });
      } catch { await route.abort().catch(() => {}); }
    });
    const INSTR_URL = '**/api/agent/' + SN + '/instructions?*';
    const PREV_URL = '**/api/agent/' + SN + '/instructions/previous?*';
    const MINE = { exists: true, editable: true, text: '# Beatrix\n\nYou coordinate collections for the team.\n', version: 'v1', hasPrevious: true, staleness: null };
    const answer = (rt, body, status) => rt.fulfill({ status: status || 200, contentType: 'application/json', body: JSON.stringify(body) });
    const held = [];
    await page.route(INSTR_URL, async (route) => {   // #6027: held, so its answer can land after close; caught, not a crash
      try { await new Promise((r) => { held.push(r); }); await answer(route, MINE); } catch { await route.abort().catch(() => {}); }
    });
    const release = () => { while (held.length) held.shift()(); };
    await page.evaluate(() => { loadInstructions(CURRENT.sessionName); });
    await page.waitForTimeout(150);
    const loading = await page.evaluate(() => {
      const box = document.getElementById('d-instr');
      return { line: !document.getElementById('d-instr-loading').hidden, spin: !!document.querySelector('#d-instr-loading .spin'),
        live: document.getElementById('d-instr-loading').getAttribute('role') === 'status',
        ph: box.placeholder, value: box.value, boxOff: box.disabled, saveOff: document.getElementById('d-instr-save').disabled };
    });
    await page.locator('#d-sec-instr').screenshot({ path: path.join(OUT, 'instr-loading-4406.png') });
    chk(loading.line && loading.spin && loading.live && loading.ph === 'Loading instructions\u2026' && loading.value === '' && loading.boxOff && loading.saveOff,
      '#4406: while the box loads it says so with the loading mark, and neither the box nor Save can be used', JSON.stringify(loading));
    // Still so after the board's 5 s poll has run (it re-offers the card's writes on every tick).
    await page.waitForTimeout(6000);
    const stillLoading = await page.evaluate(() => ({ line: !document.getElementById('d-instr-loading').hidden,
      boxOff: document.getElementById('d-instr').disabled, saveOff: document.getElementById('d-instr-save').disabled }));
    chk(stillLoading.line && stillLoading.boxOff && stillLoading.saveOff, '#4406: and a poll tick during the load does not turn the box or Save on', JSON.stringify(stillLoading));
    release(); await page.waitForTimeout(300); await page.unroute(INSTR_URL);
    const landed = await page.evaluate(() => ({ line: !document.getElementById('d-instr-loading').hidden, ph: document.getElementById('d-instr').placeholder,
      value: document.getElementById('d-instr').value, saveOff: document.getElementById('d-instr-save').disabled }));
    chk(!landed.line && landed.ph === '' && landed.value === MINE.text && !landed.saveOff, 'CONTROL: once the load lands the text shows, the loading line goes and Save is usable', JSON.stringify(landed));
    // A load that fails says so and offers Try again, which loads again.
    await page.route(INSTR_URL, (route) => answer(route, { error: 'x' }, 500));
    await page.evaluate(() => { loadInstructions(CURRENT.sessionName); }); await page.waitForTimeout(300);
    const failed = await page.evaluate(() => ({ line: !document.getElementById('d-instr-loading').hidden, retry: !document.getElementById('d-instr-retry-row').hidden,
      msg: document.getElementById('d-instr-msg').textContent, saveOff: document.getElementById('d-instr-save').disabled }));
    chk(!failed.line && failed.retry && /could not be loaded/.test(failed.msg) && failed.saveOff, '#4406: a failed load says so, offers Try again, and Save stays off', JSON.stringify(failed));
    await page.waitForTimeout(6000);
    const stillFailed = await page.evaluate(() => ({ boxOff: document.getElementById('d-instr').disabled, saveOff: document.getElementById('d-instr-save').disabled }));
    chk(stillFailed.boxOff && stillFailed.saveOff, '#4406: and a poll tick after a failed load does not turn the box or Save on', JSON.stringify(stillFailed));
    await page.unroute(INSTR_URL);
    await page.route(INSTR_URL, (route) => answer(route, MINE));
    await page.focus('#d-instr-retry'); await page.keyboard.press('Enter'); await page.waitForTimeout(400);
    const retried = await page.evaluate(() => ({ retry: !document.getElementById('d-instr-retry-row').hidden, value: document.getElementById('d-instr').value, saveOff: document.getElementById('d-instr-save').disabled,
      focus: document.activeElement && (document.activeElement.id || document.activeElement.tagName) }));
    chk(!retried.retry && retried.value === MINE.text && !retried.saveOff, '#4406: Try again loads the instructions and the retry goes away', JSON.stringify(retried));
    chk(retried.focus === 'd-instr', '#4406: and focus lands in the box once it loads, not on the page or an emptied line', String(retried.focus));
    // The kept previous version goes back in the box, and nothing is written until Save.
    const PREV = '# Beatrix before\n\nThe words from before the last change.\n';
    await page.route(PREV_URL, (route) => answer(route, { exists: true, text: PREV, because: null }));
    const puts = [];
    const onWrite = (r) => { if (r.method() !== 'GET' && r.method() !== 'HEAD' && /\/instructions(\/|$|\?)/.test(r.url())) puts.push(r.method() + ' ' + r.url()); };
    page.on('request', onWrite);
    chk(await page.evaluate(() => !document.getElementById('d-instr-prev').hidden), '#4406: with a previous version kept, the tab offers to put it back');
    // CONTROL: nothing kept, nothing offered.
    await page.unroute(INSTR_URL);
    await page.route(INSTR_URL, (route) => answer(route, { ...MINE, hasPrevious: false }));
    await page.evaluate(() => { loadInstructions(CURRENT.sessionName); }); await page.waitForTimeout(300);
    chk(await page.evaluate(() => document.getElementById('d-instr-prev').hidden), 'CONTROL: with nothing kept, the tab offers nothing');
    await page.unroute(INSTR_URL);
    await page.route(INSTR_URL, (route) => answer(route, MINE));
    await page.evaluate(() => { loadInstructions(CURRENT.sessionName); }); await page.waitForTimeout(300);
    // Unsaved typing is never replaced: the button says so and leaves the box alone.
    await page.evaluate(() => { document.getElementById('d-instr').value = 'something typed and not saved yet, by the person'; });
    await page.click('#d-instr-prev-load'); await page.waitForTimeout(300);
    const kept = await page.evaluate(() => ({ value: document.getElementById('d-instr').value, msg: document.getElementById('d-instr-msg').textContent }));
    chk(kept.value === 'something typed and not saved yet, by the person' && /changes that are not saved/.test(kept.msg), '#4406: unsaved typing in the box is never replaced by the previous version', JSON.stringify(kept));
    await page.evaluate((t) => { document.getElementById('d-instr').value = t; }, MINE.text);
    // Typing while the previous version is being read is kept too (the guard is asked again after the wait).
    await page.unroute(PREV_URL);
    const heldPrev = [];
    await page.route(PREV_URL, async (route) => {   // #6027
      try { await new Promise((r) => { heldPrev.push(r); }); await answer(route, { exists: true, text: PREV, because: null }); } catch { await route.abort().catch(() => {}); }
    });
    await page.click('#d-instr-prev-load'); await page.waitForTimeout(150);
    await page.evaluate(() => { document.getElementById('d-instr').value = 'typed while it was being read'; });
    while (heldPrev.length) heldPrev.shift()();
    await page.waitForTimeout(300);
    const during = await page.evaluate(() => ({ value: document.getElementById('d-instr').value, msg: document.getElementById('d-instr-msg').textContent }));
    chk(during.value === 'typed while it was being read' && /changes that are not saved/.test(during.msg), '#4406: typing while the previous version is being read is not replaced either', JSON.stringify(during));
    await page.unroute(PREV_URL);
    await page.route(PREV_URL, (route) => answer(route, { exists: true, text: PREV, because: null }));
    await page.evaluate((t) => { document.getElementById('d-instr').value = t; }, MINE.text);
    await page.click('#d-instr-prev-load'); await page.waitForTimeout(300);
    const restored = await page.evaluate(() => ({ value: document.getElementById('d-instr').value, msg: document.getElementById('d-instr-msg').textContent, saveOff: document.getElementById('d-instr-save').disabled }));
    await page.locator('#d-sec-instr').screenshot({ path: path.join(OUT, 'instr-previous-4406.png') });
    chk(restored.value === PREV && /kept previous version\. Nothing is saved until you press Save/.test(restored.msg) && !restored.saveOff,
      '#4406: the button puts the previous version in the box, says nothing is saved yet, and Save can keep it', JSON.stringify(restored));
    chk(puts.length === 0, '#4406: and nothing was written (no request but reads)', JSON.stringify(puts));
    page.off('request', onWrite);
    // Save then keeps it: it sends the restored text with the version this box loaded (the version check).
    let sent = null;
    await page.route('**/api/agent/' + SN + '/instructions', (route) => {
      if (route.request().method() !== 'PUT') return route.continue();
      sent = JSON.parse(route.request().postData() || '{}');
      return answer(route, { ...MINE, text: sent.text, version: 'v2', keptPrevious: true });
    });
    chk(await page.evaluate(() => !document.getElementById('d-instr-save').disabled), '#4406: Save is usable after the restore', '');
    await page.click('#d-instr-save', { timeout: 5000 }); await page.waitForTimeout(400);
    chk(!!sent && sent.text === PREV && sent.version === 'v1', '#4406: Save sends the restored text with the loaded version', JSON.stringify(sent));
    await page.unroute('**/api/agent/' + SN + '/instructions');
    await page.unroute(INSTR_URL); await page.unroute(PREV_URL);
    // The poll finding the file no longer editable withdraws the editor and the restore link with it.
    await page.route(INSTR_URL, (route) => answer(route, MINE));
    await page.evaluate(() => { loadInstructions(CURRENT.sessionName); }); await page.waitForTimeout(300);
    chk(await page.evaluate(() => !document.getElementById('d-instr-prev').hidden), 'CONTROL: before the poll says so, the restore is offered');
    pollSaysNotEditable = true; await page.waitForTimeout(6000); pollSaysNotEditable = false;
    const gone = await page.evaluate(() => ({ prev: !document.getElementById('d-instr-prev').hidden, boxOff: document.getElementById('d-instr').disabled, saveOff: document.getElementById('d-instr-save').disabled }));
    chk(!gone.prev && gone.boxOff && gone.saveOff, '#4406: a poll finding the file not editable takes the restore away with the editor', JSON.stringify(gone));
    await page.unroute(INSTR_URL);
    // Last, because they take the card's writes away.
    // A failed load that lands after an untied card opened leaves that card no Try again (the catch's own check).
    const heldFail = [];
    await page.route(INSTR_URL, async (route) => {   // #6027
      try { await new Promise((r) => { heldFail.push(r); }); await answer(route, { error: 'x' }, 500); } catch { await route.abort().catch(() => {}); }
    });
    await page.evaluate(() => { loadInstructions(CURRENT.sessionName); }); await page.waitForTimeout(150);
    await page.evaluate(() => { CURRENT = { ...CURRENT, sessionName: 'someone-untied', isNamedOurs: false }; setWritesOffered(CURRENT, false); });
    while (heldFail.length) heldFail.shift()();
    await page.waitForTimeout(300);
    const raced = await page.evaluate(() => ({ retry: !document.getElementById('d-instr-retry-row').hidden, line: !document.getElementById('d-instr-loading').hidden, ph: document.getElementById('d-instr').placeholder }));
    chk(!raced.retry && !raced.line && raced.ph === '', '#4406: a failed load that lands after an untied card opened leaves it no Try again and no loading line', JSON.stringify(raced));
    // Try again on an untied card asks for nothing (openDetail never loads an untied card).
    const asked = [];
    const onAsk = (r) => { if (/\/instructions\?/.test(r.url())) asked.push(r.url()); };
    page.on('request', onAsk);
    await page.evaluate(() => { document.getElementById('d-instr-retry-row').hidden = false; document.getElementById('d-instr-retry').click(); });
    await page.waitForTimeout(300);
    chk(asked.length === 0, '#4406: Try again on an untied card sends no load', String(asked.length));
    page.off('request', onAsk);
    await page.evaluate(() => { document.getElementById('d-instr-retry-row').hidden = true; });
    await page.unroute(INSTR_URL); await page.unroute('**/api/status*');

    chk(errs.length === 0, 'no page errors', errs.join(' | '));
    await page.close();
  } finally {
    await browser.close();
    server.close();
    fleet.restore();
  }
  console.log('shots: ' + OUT);
  if (fail.length) { console.error('FAILURES: ' + fail.length); process.exit(1); }
})();
