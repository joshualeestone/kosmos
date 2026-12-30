'use strict';
/**
 * The Automation section's second control reads "Prompter", on a screen (#1843).
 *
 * 🔑 A RENAME IS EXACTLY THE CHANGE A SOURCE GREP CANNOT VOUCH FOR. The visible
 * name lives in an h3 that is painted, not templated, and the section is behind
 * a settings nav pill that has to be clicked before the box has any height.
 * "index.html says Prompter" is true of a box nobody can see; only the ELEMENT,
 * after the click, says the person reads Prompter.
 *
 * What this pins, and why each line can fail:
 *  - the automation nav pill puts #s-sec-automation on screen (height > 0),
 *  - the section's control headings read exactly the list in the headings
 *    assertion below (that assertion is the source of truth; do not keep a second
 *    copy of the array here that can drift) -- currently ["Auto-save", "Prompter",
 *    "Agent Communication", "Daily report", "Community", "Recommender", "Assigner"] in
 *    order (#3138 moved "Sounds" out to Settings > This computer; #2619 added Recommender
 *    and Assigner; #4288 added Community below Daily report) -- so a future edit that drops the rename, renames the wrong box,
 *    or changes which controls the section carries, goes red,
 *  - no visible text inside the section still reads "Heartbeat" (the old name),
 *  - the save button's accessible name is "Save prompter settings" (a screen
 *    reader says the new name too, not just a sighted reader).
 *
 * SURFACE-ONLY by design (see the box comment in web/index.html): the ids stay
 * hb-*, the route stays /api/heartbeat-setting. This check asserts the SURFACE,
 * so it must never assert on those internal names -- doing so would re-couple
 * the check to the thing the rename deliberately left alone.
 *
 * Not part of `npm test` -- it needs a browser, and this repo has no
 * dependencies. See README.md in this directory for the sandboxed recipe.
 *
 *   node docs/browser-checks/render-prompter-label-1843.js            # headed
 *   HEADED=0 node docs/browser-checks/render-prompter-label-1843.js   # headless
 */
require('./lib-sandbox-home.js'); // #3675: never read the host Mac's real accounts
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

// Sandboxed whole or the board refuses to start (#634): the four dirs and an inert tmux.
const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-prompter-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
process.env.AGENT_WORKFORCE_WORKERS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-prompter-workers-'));
process.env.AGENT_WORKFORCE_PROJECTS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-prompter-projects-'));
process.env.AGENT_WORKFORCE_LAUNCH = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-prompter-launch-'));
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_CONFIG_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-prompter-config-'));
process.env.AGENT_WORKFORCE_TMUX_BIN = '/bin/echo';

const { chromium } = require('playwright');
const fleet = require('../../test-support/fleet');
const srv = require('../../server.js');

const fail = [];
function chk(ok, label, extra) {
  console.log((ok ? 'PASS  ' : 'FAIL  ') + label + (extra ? '  ' + extra : ''));
  if (!ok) fail.push(label);
}

(async () => {
  fleet.install([fleet.agent('april', { state: 'idle', displayName: 'April', role: 'a researcher' })]);
  const server = await srv.start(0);
  const URL = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ headless: process.env.HEADED === '0' });
  try {
    // Both themes, because a rename that only lands in one token system would be
    // a light-only pass -- the pattern render-fields.js exists to defeat.
    for (const theme of ['light', 'dark']) {
      const page = await browser.newPage({ viewport: { width: 1400, height: 950 }, colorScheme: theme });
      await page.goto(URL, { waitUntil: 'networkidle' });
      if (await page.$('#firstrun:not([hidden])')) { await page.keyboard.press('Escape'); await page.waitForTimeout(400); }
      await page.evaluate(() => showTab('settings'));
      await page.waitForSelector('#panel-settings:not([hidden])');
      await page.waitForTimeout(800);
      await page.click('#s-nav button[data-go="automation"]');
      // Wait for the click to actually put the section on screen, rather than a
      // fixed sleep -- a height still 0 after this is a real failure, not a race.
      await page.waitForFunction(
        () => document.getElementById('s-sec-automation').getBoundingClientRect().height > 0,
        null, { timeout: 8000 },
      ).catch(() => {});
      // #1843: the interval <select> is server-rendered from the closed set, so it
      // is empty until paintHeartbeat's fetch lands. Wait for the options before
      // reading them, so an empty read is a real failure rather than a race.
      await page.waitForFunction(
        () => { const iv = document.getElementById('hb-interval'); return iv && iv.options && iv.options.length > 0; },
        null, { timeout: 8000 },
      ).catch(() => {});

      // #4588 ask 3: the Gemini cap select is server-rendered too; wait for its options.
      await page.waitForFunction(
        () => { const s = document.getElementById('agycap-max'); return s && s.options && s.options.length > 0; },
        null, { timeout: 8000 },
      ).catch(() => {});
      // kosmos#7406: the per-account cap select too.
      await page.waitForFunction(
        () => { const s = document.getElementById('workcap-max'); return s && s.options && s.options.length > 0; },
        null, { timeout: 8000 },
      ).catch(() => {});
      const sec = await page.evaluate(() => {
        const el = document.getElementById('s-sec-automation');
        const vis = (n) => !!(n.offsetWidth || n.offsetHeight || n.getClientRects().length);
        const headings = [...el.querySelectorAll('h3.dlab')].map((h) => h.textContent.trim());
        const promHeading = [...el.querySelectorAll('h3.dlab')].find((h) => h.textContent.trim() === 'Prompter');
        // #2054: the Prompter is now a .toggle slider (no Save button).
        const tog = el.querySelector('#hb-toggle');
        // Walk visible text nodes so a comment reading "heartbeat" cannot count.
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        let heartbeatSeen = false; let n;
        while ((n = walker.nextNode())) {
          if (n.parentElement && vis(n.parentElement) && /heartbeat/i.test(n.nodeValue)) heartbeatSeen = true;
        }
        // #2054 verbatim: the Auto-save hint must carry Josh's ruled wording
        // ("write a handoff document for its future self"), never the plainer
        // "progress to a file" phrasing he explicitly rejected. Read the RENDERED
        // hint under the Auto-save row, not the source, so a future non-verbatim
        // edit goes red.
        const ahHint = el.querySelector('#ah-row .dhint');
        const autoSaveHint = ahHint ? ahHint.textContent.trim() : '';
        // #1843: the interval choices Josh ruled -- {5,10,15,30,60}, default 15.
        // The row is visible only while the Prompter is on (on by default here), so
        // its visibility also confirms the default-ON state on screen.
        const iv = el.querySelector('#hb-interval');
        const ivRow = el.querySelector('#hb-interval-row');
        const ivOptions = iv ? [...iv.options].map((o) => o.value) : [];
        const ivOptionText = iv ? [...iv.options].map((o) => o.textContent.trim()) : [];
        const ivValue = iv ? iv.value : null;
        const ivRowVisible = !!(ivRow && vis(ivRow));
        const cap = el.querySelector('#agycap-max');
        const capRow = el.querySelector('#agycap-row');
        const wcap = el.querySelector('#workcap-max');
        const wcapRow = el.querySelector('#workcap-row');
        return {
          wcapOptionText: wcap ? [...wcap.options].map((o) => o.textContent.trim()) : [],
          wcapValue: wcap ? wcap.value : null,
          wcapRowVisible: !!(wcapRow && vis(wcapRow)),
          capOptionText: cap ? [...cap.options].map((o) => o.textContent.trim()) : [],
          capValue: cap ? cap.value : null,
          capRowVisible: !!(capRow && vis(capRow)),
          height: el.getBoundingClientRect().height,
          promVisible: !!(promHeading && vis(promHeading)),
          headings,
          promToggle: !!(tog && vis(tog)),
          promToggleAria: tog ? tog.getAttribute('aria-label') : null,
          heartbeatSeen,
          autoSaveHint,
          ivOptions,
          ivOptionText,
          ivValue,
          ivRowVisible,
        };
      });

      chk(sec.height > 0, `[${theme}] automation section is on screen after the pill click`, String(sec.height));
      // Visible, not merely present in the DOM -- this is what makes the
      // heartbeatSeen check below non-vacuous (a height-0 section would let a
      // "no visible Heartbeat" pass mean nothing).
      chk(sec.promVisible, `[${theme}] the Prompter heading is actually visible on screen`, String(sec.promVisible));
      // #2054 added Auto-save, Prompter, and the moved "Agent Communication"
      // limit (#2619 retitle, formerly "Agents talking to each other"). #2037/#2301
      // then shipped "Daily report" (opt-in, default-ON), so the Automation section now
      // has FOUR headings. The prior comment here said "Daily report is not built yet"
      // and asserted three -- stale once #2301 landed.
      // #2436 added the "Sounds" box (master new-message sound) between Prompter and
      // "Agent Communication".
      // #3138 (Josh, 6.68): "Sounds" moved out of Automation to Settings > This computer.
      // #2619 (#3549) then added two automations, Recommender and Assigner (shipped as
      // disabled "not active yet" controls until the behaviour lands), so the Automation
      // section now has SIX headings. This cut-time-only check is not on any PR gate
      // (#2518 class), so #3549's node test (web.settings-nav.test.js) was updated but
      // this sibling was not, staling it and blocking the 0.6.91 cut (#3552).
      // #4288 added the "Community" box directly below Daily report (SEVEN headings); the PR's
      // browser-checks job caught this sibling after web.settings-nav had been updated alone.
      // #4588 ask 3 added "Gemini subscription agents at once" directly below the Prompter; kosmos#7406 the per-account cap below it.
      // #5080 added "Language" directly below Community (the third time this sibling was missed: web.settings-nav.test.js
      // now asserts the two lists match).
      chk(JSON.stringify(sec.headings) === JSON.stringify(['Auto-save', 'Prompter', 'Gemini subscription agents at once', 'Agents on one account at once', 'Agent Communication', 'Daily report', 'Community', 'Language', 'Recommender', 'Assigner', 'Idle agents']),
        `[${theme}] the Automation headings read Auto-save, Prompter, Gemini subscription agents at once, Agents on one account at once, Agent Communication, Daily report, Community, Language, Recommender, Assigner, Idle agents (#2619, #4288, #4588, #5080, #7406, #8720)`, JSON.stringify(sec.headings));
      // #2054: the Prompter is a .toggle slider on screen with the visible-word aria.
      // #2632/#2771 (Josh 2026-09): the toggle copy was changed so it no longer promises
      // an undeliverable nudge -- both the visible <b> label and the slider's aria-label
      // are now "Check on your agents" (matching, a proper accessible name), not the older
      // "Ask me to check on any agent that has stopped".
      chk(sec.promToggle === true && sec.promToggleAria === 'Check on your agents',
        `[${theme}] the Prompter is a slider on screen with its accessible name`, JSON.stringify({ t: sec.promToggle, a: sec.promToggleAria }));
      chk(sec.heartbeatSeen === false,
        `[${theme}] no visible text in the section still reads Heartbeat`, String(sec.heartbeatSeen));
      // #2054 verbatim: Josh corrected "progress to a file" back to his exact
      // "handoff document for its future self" and made verbatim a standing rule.
      // Assert both arms so a re-drift in either direction goes red.
      chk(/write a handoff document for its future self/.test(sec.autoSaveHint),
        `[${theme}] the Auto-save hint carries Josh's verbatim "handoff document for its future self"`, JSON.stringify(sec.autoSaveHint));
      // kosmos#11999: Auto-save now restarts the agent with its handoff, and the hint says so, scoped to where it is true.
      chk(/On a Mac or Linux computer, a Claude agent Kosmos started is then restarted with its handoff once it has finished what it is doing\./.test(sec.autoSaveHint),
        `[${theme}] the Auto-save hint says Kosmos restarts the agent with its handoff (kosmos#11999)`, JSON.stringify(sec.autoSaveHint));
      chk(!/progress to a file/.test(sec.autoSaveHint),
        `[${theme}] the Auto-save hint does NOT use the rejected "progress to a file" wording`, JSON.stringify(sec.autoSaveHint));
      // #1843: the interval choices are exactly Josh's set, rendered as "N minutes",
      // with the default 15 selected, and the row is visible (Prompter on by default).
      chk(sec.ivRowVisible === true,
        `[${theme}] the interval row is on screen (Prompter on by default)`, String(sec.ivRowVisible));
      chk(JSON.stringify(sec.ivOptions) === JSON.stringify(['5', '10', '15', '30', '60']),
        `[${theme}] the interval choices render 5/10/15/30/60 (#1843), no 17`, JSON.stringify(sec.ivOptions));
      chk(JSON.stringify(sec.ivOptionText) === JSON.stringify(['5 minutes', '10 minutes', '15 minutes', '30 minutes', '60 minutes']),
        `[${theme}] each interval option reads "N minutes"`, JSON.stringify(sec.ivOptionText));
      chk(sec.ivValue === '15',
        `[${theme}] the default selected interval is 15 (#1843)`, String(sec.ivValue));
      // #4588 ask 3: the cap is on screen, offers No limit and 1 to 4 agents, and reads No limit by default.
      chk(sec.capRowVisible === true, `[${theme}] the Gemini cap row is on screen`, String(sec.capRowVisible));
      chk(JSON.stringify(sec.capOptionText) === JSON.stringify(['No limit', '1 agent', '2 agents', '3 agents', '4 agents']),
        `[${theme}] the cap choices read No limit, 1 agent, 2 to 4 agents`, JSON.stringify(sec.capOptionText));
      chk(sec.capValue === '0', `[${theme}] the cap reads No limit by default`, String(sec.capValue));
      // Choosing 2 on screen saves it: the board's own GET reads 2 back (then put back to no limit).
      await page.selectOption('#agycap-max', '2');
      const saved = await page.waitForFunction(
        async () => { const r = await fetch('/api/agycap-setting', { cache: 'no-store' }); const j = await r.json(); return j.maxWorking === 2; },
        null, { timeout: 8000, polling: 200 },
      ).then(() => true).catch(() => false);
      chk(saved, `[${theme}] choosing 2 agents on screen saves it (the route reads 2 back)`, String(saved));
      await page.selectOption('#agycap-max', '0');
      // The next theme reads "No limit by default", so the restore must land before it starts (review 3).
      const restored = await page.waitForFunction(
        async () => { const r = await fetch('/api/agycap-setting', { cache: 'no-store' }); const j = await r.json(); return j.maxWorking === 0; },
        null, { timeout: 8000, polling: 200 },
      ).then(() => true).catch(() => false);
      chk(restored, `[${theme}] choosing No limit again saves it (the route reads 0 back)`, String(restored));
      // kosmos#7406: the per-account cap, the same control: on screen, its own choices, No limit by default, and a save
      // through its own route that leaves the Gemini cap alone.
      chk(sec.wcapRowVisible === true, `[${theme}] the per-account cap row is on screen`, String(sec.wcapRowVisible));
      chk(JSON.stringify(sec.wcapOptionText) === JSON.stringify(['No limit', '2 agents', '4 agents', '6 agents', '8 agents', '12 agents', '16 agents']),
        `[${theme}] the per-account cap choices read No limit, 2 to 16 agents`, JSON.stringify(sec.wcapOptionText));
      chk(sec.wcapValue === '0', `[${theme}] the per-account cap reads No limit by default`, String(sec.wcapValue));
      await page.selectOption('#workcap-max', '8');
      const wsaved = await page.waitForFunction(
        async () => {
          const w = await (await fetch('/api/workcap-setting', { cache: 'no-store' })).json();
          const a = await (await fetch('/api/agycap-setting', { cache: 'no-store' })).json();
          return w.maxWorking === 8 && a.maxWorking === 0;
        },
        null, { timeout: 8000, polling: 200 },
      ).then(() => true).catch(() => false);
      chk(wsaved, `[${theme}] choosing 8 agents saves the per-account cap (its route reads 8, the Gemini cap still 0)`, String(wsaved));
      await page.selectOption('#workcap-max', '0');
      const wrestored = await page.waitForFunction(
        async () => { const r = await fetch('/api/workcap-setting', { cache: 'no-store' }); const j = await r.json(); return j.maxWorking === 0; },
        null, { timeout: 8000, polling: 200 },
      ).then(() => true).catch(() => false);
      chk(wrestored, `[${theme}] choosing No limit again saves the per-account cap (the route reads 0 back)`, String(wrestored));
    }
  } finally {
    await browser.close();
    server.close();
  }
  console.log(fail.length ? `\nFAIL: ${fail.length}` : '\nAll checks passed');
  process.exit(fail.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
