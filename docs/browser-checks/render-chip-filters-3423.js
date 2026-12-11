// Browser-check-surface: st-attn-tile data-attn BOARD_FILTERS board-issue-why
'use strict';
/**
 * #6180 (Josh, 2026-10-14): the "No project" chip and filter are GONE ("people dont have to assign an agent to a
 * project"); this check now pins their absence (no tile, no data-noproj anywhere, no noproj filter) and keeps the
 * Issue filter it always covered. Its #3423 origin is noted below.
 *
 * #3423 (Josh, 0.6.88 live test): the Agents top chip "Issue" is a clickable filter toggle, the same pattern as the
 * "Messages" tile. (Its "No project" sibling, #1898's needs-you-no-project drill-down, was removed by #6180.)
 *
 * Markers are keyed on the SERVER state to match the tile counts exactly:
 *   data-attn   = needs the person: needs_you, needs_trust, or a connection Kosmos gave up
 *                 reconnecting (engine/status.js needsPerson; == c.needsYou, the "Issue" count)
 *   data-noproj  = never drawn since #6180 (asserted absent everywhere)
 *
 * Asserts (real page + real render + real handlers):
 *   1. a needs_you agent's grid card carries data-attn and no data-noproj; an idle agent's carries neither;
 *      and the board has no "No project" tile (#6180).
 *   2. card() on a needs_you agent with or without a project emits data-attn and never data-noproj.
 *   2b. needs_trust (#3718, Mona Lisa 2026-09-25): a needs_trust card wears the red
 *      visual attn class AND carries data-attn (the Issue filter means "needs the
 *      person", matching c.needsYou), but not data-noproj.
 *   2c/2d. the SAME predicate lives inline in all three render families; lrow()
 *      (#alist) and onode() (#orgview) are pinned too, so a drift in any one copy
 *      fails here rather than shipping a silent list/org count-filter mismatch.
 *   2e. the QUESTION divergence (mirror of 2b): an agent-reported needs_you question
 *      renders the calm .question visual but still carries data-attn (it is in
 *      c.needsYou), so a refactor keying data-attn on the visual attn set fails here.
 *   3. setBoardFilter is mutually exclusive: exactly one body.filter-* class + one
 *      tile aria-pressed=true at a time; null clears all.
 *   4. the CSS actually hides non-matching grid cards while a filter is on, and the
 *      exit restores them.
 *   5. clicking the Issue tile toggles the filter (aria-pressed + body class).
 *   6. kosmos#10747: while the Issue filter is on (and only then) one block above the agents says why each is listed,
 *      in the grid, the list and the org chart, at desktop and phone widths; a name opens that agent; a poll keeps the
 *      keyboard focus on a name; no tile carries the sentence.
 *
 *   HEADED=0 node docs/browser-checks/render-chip-filters-3423.js
 *   NODE_PATH=~/work/pw-runtime/node_modules HEADED=0 node docs/browser-checks/render-chip-filters-3423.js
 */
require('./lib-sandbox-home.js'); // #3675: never read the host Mac's real accounts
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-cf-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
process.env.AGENT_WORKFORCE_WORKERS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-cf-workers-'));
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_CONFIG_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-cf-config-'));
process.env.AGENT_WORKFORCE_LAUNCH = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-cf-launch-'));
process.env.AGENT_WORKFORCE_PROJECTS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-cf-projects-'));
process.env.AGENT_WORKFORCE_TMUX_BIN = '/bin/echo';

const { chromium } = require('playwright');
const fleet = require('../../test-support/fleet');
const create = require('../../engine/create');
const srv = require('../../server.js');
const { needsPerson } = require('../../engine/status'); // #3410/#3718: the engine's Issue rule, compared below

const OUT = process.env.SHOT_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'cf-shots-'));
const fail = [];
function chk(ok, label, extra) {
  console.log((ok ? 'PASS  ' : 'FAIL  ') + label + (extra ? '  ' + extra : ''));
  if (!ok) fail.push(label);
}

(async () => {
  fleet.install([
    fleet.agent('nyx', { state: 'needs_you', displayName: 'Nyx', role: 'Analyst' }),
    fleet.agent('bea', { state: 'idle', displayName: 'Bea', role: 'Bookkeeper' }),
  ]);
  fs.writeFileSync(create.plistPath('nyx'),
    create.plistFor('nyx', '/bin/echo', '/opt/homebrew/bin/tmux', 'claude-sonnet-5'), 'utf8');

  const server = await srv.start(0);
  const URL = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ headless: process.env.HEADED === '0' });
  try {
    const page = await browser.newPage({ viewport: { width: 1400, height: 950 } });
    const errs = [];
    page.on('pageerror', (e) => errs.push(e.message));
    await page.goto(URL, { waitUntil: 'networkidle' });
    if (await page.$('#firstrun:not([hidden])')) { await page.keyboard.press('Escape'); await page.waitForTimeout(400); }
    await page.waitForSelector('#grid .acard[data-agent="nyx"]', { timeout: 8000 });

    // 1. Markers on the real-rendered grid cards.
    const markers = await page.evaluate(() => {
      const nyx = document.querySelector('#grid .acard[data-agent="nyx"]');
      const bea = document.querySelector('#grid .acard[data-agent="bea"]');
      return {
        nyxAttn: nyx ? nyx.hasAttribute('data-attn') : null,
        nyxNoproj: nyx ? nyx.hasAttribute('data-noproj') : null,
        beaAttn: bea ? bea.hasAttribute('data-attn') : null,
        beaNoproj: bea ? bea.hasAttribute('data-noproj') : null,
      };
    });
    chk(markers.nyxAttn === true && markers.nyxNoproj === false,
      '#6180: a needs_you (no project) agent card carries data-attn and no longer any data-noproj', JSON.stringify(markers));
    chk(markers.beaAttn === false && markers.beaNoproj === false,
      'an idle agent card carries NEITHER marker', JSON.stringify(markers));
    /* #6180 (Josh, 10-14: "people dont have to assign an agent to a project"): the No project tile is gone. */
    const tileGone = await page.evaluate(() => ({
      tile: !!document.getElementById('st-attn-noproj-tile'),
      count: !!document.getElementById('st-attn-noproj'),
      chipWords: [...document.querySelectorAll('.stat .slab')].some((s) => /no project/i.test(s.textContent)),
    }));
    chk(!tileGone.tile && !tileGone.count && !tileGone.chipWords, '#6180: the Agents board has no "No project" chip', JSON.stringify(tileGone));

    // 2. The attn-vs-noproj distinction, via the real card() on a clone WITH a project.
    const distinction = await page.evaluate(() => {
      const real = LAST.find((a) => a.sessionName === 'nyx');
      const withProject = card({ ...real, stateProject: 'proj-1' });
      const noProject = card({ ...real, stateProject: null });
      return {
        withProject_attn: /\bdata-attn\b/.test(withProject),
        withProject_noproj: /\bdata-noproj\b/.test(withProject),
        noProject_noproj: /\bdata-noproj\b/.test(noProject),
      };
    });
    chk(distinction.withProject_attn === true && distinction.withProject_noproj === false,
      'a needs_you agent WITH a project gets data-attn but NOT data-noproj', JSON.stringify(distinction));
    chk(distinction.noProject_noproj === false,
      '#6180: and a needs_you agent with NO project is not marked for having none', JSON.stringify(distinction));

    // 2b. #3718 (Mona Lisa, 2026-09-25): a needs_trust card wears the red .attn visual
    // and IS marked data-attn, because the Issue tile c.needsYou now counts it too
    // (engine/status.js countAgents). It is not data-noproj (that stays needs_you only).
    const trust = await page.evaluate(() => {
      const html = card({ sessionName: 'trusty', running: false, state: 'needs_trust',
        needsTrust: true, name: 'Trusty', because: 'Waiting at a workspace-trust prompt.' });
      return {
        hasVisualAttn: /\bclass="acard attn\b/.test(html) && /\bneedstrust\b/.test(html),
        hasDataAttn: /\bdata-attn\b/.test(html),
        hasDataNoproj: /\bdata-noproj\b/.test(html),
      };
    });
    chk(trust.hasVisualAttn === true,
      'a needs_trust card still wears the red visual attn/needstrust class', JSON.stringify(trust));
    chk(trust.hasDataAttn === true && trust.hasDataNoproj === false,
      'a needs_trust card is in the Issue filter (data-attn, matching c.needsYou) but not data-noproj', JSON.stringify(trust));

    // 2c. #alist family: lrow() carries the SAME inline predicate as card(). Pin it
    // directly so a drift in the list-row copy (repo convention #5, two derivations
    // of one fact) fails here rather than shipping a silent list-view count/filter
    // mismatch. Real lrow() on real LAST records, same three cases as card().
    const lrowMarks = await page.evaluate(() => {
      const real = LAST.find((a) => a.sessionName === 'nyx');
      const withProject = lrow({ ...real, stateProject: 'proj-1' });
      const noProject = lrow({ ...real, stateProject: null });
      const idle = lrow(LAST.find((a) => a.sessionName === 'bea'));
      return {
        wp_attn: /\bdata-attn\b/.test(withProject), wp_noproj: /\bdata-noproj\b/.test(withProject),
        np_attn: /\bdata-attn\b/.test(noProject), np_noproj: /\bdata-noproj\b/.test(noProject),
        idle_attn: /\bdata-attn\b/.test(idle), idle_noproj: /\bdata-noproj\b/.test(idle),
      };
    });
    chk(lrowMarks.wp_attn === true && lrowMarks.wp_noproj === false
        && lrowMarks.np_attn === true && lrowMarks.np_noproj === false
        && lrowMarks.idle_attn === false && lrowMarks.idle_noproj === false,
      'lrow() (#alist) marks match card(): data-attn on needs_you, never data-noproj (#6180), neither when idle', JSON.stringify(lrowMarks));

    // 2d. #orgview family: onode markup is built inline in paintOrg (not a callable
    // fn), so render the org view and read the REAL DOM. Same drift guard for the
    // third copy of the predicate. paintOrg early-returns on a hidden #orgview and
    // writes the nodes into #orgmap, so un-hide first.
    const onodeMarks = await page.evaluate(() => {
      const wrap = document.getElementById('orgview');
      wrap.hidden = false;
      paintOrg();
      const nyx = document.querySelector('#orgmap .onode[data-agent="nyx"]');
      const bea = document.querySelector('#orgmap .onode[data-agent="bea"]');
      return {
        nyxFound: !!nyx, beaFound: !!bea,
        nyxAttn: nyx ? nyx.hasAttribute('data-attn') : null,
        nyxNoproj: nyx ? nyx.hasAttribute('data-noproj') : null,
        beaAttn: bea ? bea.hasAttribute('data-attn') : null,
        beaNoproj: bea ? bea.hasAttribute('data-noproj') : null,
      };
    });
    chk(onodeMarks.nyxFound === true && onodeMarks.nyxAttn === true && onodeMarks.nyxNoproj === false
        && onodeMarks.beaFound === true && onodeMarks.beaAttn === false && onodeMarks.beaNoproj === false,
      'onode() (#orgview) marks match: the needs_you node gets data-attn and never data-noproj (#6180), the idle node neither', JSON.stringify(onodeMarks));

    // 2e. the QUESTION divergence (the one case where the red look and the Issue filter
    // differ, now that 2b's needs_trust is in both): a needs_you agent whose question
    // was reported BY THE AGENT (stateReportedBy:'agent') renders the CALM .question
    // visual (cardStOf calms it), NOT the red .attn. But it IS still in c.needsYou, so
    // it MUST carry data-attn. Pins the other direction: a refactor keying data-attn on
    // the visual cardStOf.st==='attn' would silently drop agent-questions from the Issue
    // filter (a count/filter mismatch) and fail here. classList (not a substring test)
    // so the marker "data-attn" does not itself satisfy a visual-attn check.
    const q = await page.evaluate(() => {
      const real = LAST.find((a) => a.sessionName === 'nyx');
      const div = document.createElement('div');
      div.innerHTML = card({ ...real, stateReportedBy: 'agent' });
      const el = div.firstElementChild;
      return {
        dataAttn: el.hasAttribute('data-attn'),
        visualQuestion: el.classList.contains('question'),
        visualAttn: el.classList.contains('attn'),
      };
    });
    chk(q.dataAttn === true && q.visualQuestion === true && q.visualAttn === false,
      'an agent-reported needs_you question gets data-attn (matches c.needsYou) but the calm question visual, not attn', JSON.stringify(q));

    // 2f. #3410/#3718: every render copy of the Issue rule agrees with the engine's needsPerson,
    // for the cases the rule grew: needs_trust (the offline trust-wait row) and a connection
    // Kosmos gave up (versus one still reconnecting). card() and lrow() are called directly; the
    // org node is read from a real paintOrg with LAST swapped for the case, then restored.
    const CASES = [
      { key: 'needs_trust', patch: { state: 'needs_trust', running: false, needsTrust: true } },
      { key: 'gave_up', patch: { state: 'connection_lost', reconnect: { phase: 'gave_up', tries: 3 } } },
      { key: 'waiting', patch: { state: 'connection_lost', reconnect: { phase: 'waiting', tries: 0 } } },
      { key: 'idle', patch: { state: 'idle' } },
    ];
    for (const c of CASES) {
      const got = await page.evaluate((patch) => {
        const real = LAST.find((a) => a.sessionName === 'nyx');
        const row = Object.assign({}, real, patch);
        const has = (html) => { const d = document.createElement('div'); d.innerHTML = html; return d.firstElementChild.hasAttribute('data-attn'); };
        const saved = LAST;
        let org = null;
        try {
          LAST = saved.map((a) => (a.sessionName === 'nyx' ? row : a));
          document.getElementById('orgview').hidden = false;
          paintOrg();
          const n = document.querySelector('#orgmap .onode[data-agent="nyx"]');
          org = n ? n.hasAttribute('data-attn') : null;
        } finally { LAST = saved; }
        return { card: has(card(row)), lrow: has(lrow(row)), org };
      }, c.patch);
      const want = needsPerson(c.patch);
      chk(got.card === want && got.lrow === want && got.org === want,
        `2f ${c.key}: card, list row and org node all ${want ? 'are' : 'are not'} in the Issue filter, as needsPerson says`, JSON.stringify(got));
    }

    // 3. setBoardFilter mutual exclusivity + aria-pressed.
    const excl = await page.evaluate(() => {
      const snap = () => ({
        cls: ['filter-msgs', 'filter-attn', 'filter-noproj'].filter((c) => document.body.classList.contains(c)),
        pressed: ['st-dm-tile', 'st-attn-tile', 'st-attn-noproj-tile']
          .filter((id) => { const t = document.getElementById(id); return t && t.getAttribute('aria-pressed') === 'true'; }),
      });
      setBoardFilter('attn'); const a = snap();
      setBoardFilter('msgs'); const b = snap();
      setBoardFilter(null); const c = snap();
      return { a, b, c, keys: Object.keys(BOARD_FILTERS).sort() };
    });
    chk(excl.a.cls.join() === 'filter-attn' && excl.a.pressed.join() === 'st-attn-tile',
      'setBoardFilter(attn): exactly filter-attn + st-attn-tile pressed', JSON.stringify(excl.a));
    chk(excl.b.cls.join() === 'filter-msgs' && excl.b.pressed.join() === 'st-dm-tile',
      'setBoardFilter(msgs): switches cleanly (mutual exclusivity, no leftover attn)', JSON.stringify(excl.b));
    chk(excl.keys.join() === 'attn,msgs', '#6180: the board filters are Messages and Issue; there is no noproj filter', JSON.stringify(excl.keys));
    chk(excl.c.cls.length === 0 && excl.c.pressed.length === 0,
      'setBoardFilter(null): clears every filter class and aria-pressed', JSON.stringify(excl.c));

    // 4. The CSS actually hides non-matching grid cards; exit restores.
    const vis = (sel) => page.evaluate((s) => {
      const el = document.querySelector(s);
      return el ? getComputedStyle(el).display : '(gone)';
    }, sel);
    await page.evaluate(() => setBoardFilter('attn'));
    const nyxOnAttn = await vis('#grid .acard[data-agent="nyx"]');
    const beaOnAttn = await vis('#grid .acard[data-agent="bea"]');
    chk(nyxOnAttn !== 'none' && beaOnAttn === 'none',
      'filter-attn hides the non-attn (idle) grid card, keeps the needs_you one', `nyx=${nyxOnAttn} bea=${beaOnAttn}`);
    await page.evaluate(() => { const e = document.querySelector('.board-msgfilter-exit'); if (e) e.click(); });
    const beaAfterExit = await vis('#grid .acard[data-agent="bea"]');
    chk(beaAfterExit !== 'none', 'the exit affordance restores all cards', `bea=${beaAfterExit}`);

    // 5. Clicking the Issue tile toggles the filter.
    const clickToggle = await page.evaluate(() => {
      const tile = document.getElementById('st-attn-tile');
      tile.click();
      const on = document.body.classList.contains('filter-attn') && tile.getAttribute('aria-pressed') === 'true';
      tile.click();
      const off = !document.body.classList.contains('filter-attn') && tile.getAttribute('aria-pressed') === 'false';
      return { on, off };
    });
    chk(clickToggle.on && clickToggle.off, 'clicking the Issue tile toggles the filter on then off', JSON.stringify(clickToggle));

    // 6. kosmos#10747: the block that says why.
    const WHY = 'Waiting for you';
    const block = () => page.evaluate((why) => {
      const b = document.getElementById('board-issue-why'), r = b.getBoundingClientRect();
      const shown = r.height > 0;
      const first = [...document.querySelectorAll('#grid .acard, #alist .lrow, #orgview .onode')].filter((e) => e.getClientRects().length)
        .map((e) => e.getBoundingClientRect().top);
      return { shown, bar: document.getElementById('boardbar').getBoundingClientRect().height, live: getComputedStyle(b).display !== 'none' && getComputedStyle(b).visibility === 'visible', text: shown ? b.innerText : '', names: [...b.querySelectorAll('[data-biw]')].map((x) => x.dataset.biw),
        onTile: [...document.querySelectorAll('#grid .acard, #alist .lrow, #orgview .onode')].some((e) => e.getClientRects().length && e.innerText.includes(why)),
        above: shown && first.length > 0 && r.bottom <= Math.min(...first) + 1,
        fits: r.left >= 0 && r.right <= document.documentElement.clientWidth + 1 && document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1 };
    }, WHY);
    const before = await block();
    const bare = await page.evaluate(() => {
      const b = document.getElementById('board-issue-why'), bar = document.getElementById('boardbar');
      b.style.display = 'none'; const h = bar.getBoundingClientRect().height; b.style.display = ''; return h;
    });
    chk(!before.shown && before.live && before.bar === bare, '6a: with the filter off the block takes no room, and stays in the page so a screen reader hears it fill', JSON.stringify({ ...before, bare }));
    for (const layout of ['grid', 'list', 'org']) {
      await page.click('.viewtoggle[data-scope="agents"] .vt[data-layout="' + layout + '"]');
      await page.click('#st-attn-tile');
      const on = await block();
      chk(on.shown && on.names.join() === 'nyx' && on.text.includes('Nyx') && on.text.includes(WHY) && on.above && on.fits && !on.onTile,
        '6b: ' + layout + ': the Issue filter says why, above the agents, and not on a tile', JSON.stringify(on));
      await page.evaluate(() => setBoardFilter('msgs'));
      chk(!(await block()).shown, '6c: ' + layout + ': the Messages filter does not show it');
      await page.evaluate(() => setBoardFilter(null));
    }
    await page.click('.viewtoggle[data-scope="agents"] .vt[data-layout="grid"]');
    await page.evaluate(() => setBoardFilter('attn'));
    // The page's own poll brings bea in: nothing here repaints the block.
    await page.evaluate(() => document.querySelector('[data-biw="nyx"]').focus());
    const stall = async (route) => {
      try {
        const r = await route.fetch(), j = await r.json();
        for (const a of j.agents) if (a.sessionName === 'bea') a.deliveryStall = { since: 1 };
        j.counts.needsYou += 1;
        await route.fulfill({ response: r, json: j });
      } catch { /* the page went away */ }
    };
    await page.route('**/api/status*', stall);
    await page.waitForSelector('[data-biw="bea"]', { timeout: 30000 }).catch(() => {});
    const kept = await page.evaluate(() => ({ at: document.activeElement && document.activeElement.dataset.biw, names: [...document.querySelectorAll('[data-biw]')].map((b) => b.dataset.biw) }));
    chk(kept.at === 'nyx' && kept.names.sort().join() === 'bea,nyx', '6d: a poll that adds an agent lists it and keeps the focus on the name', JSON.stringify(kept));
    const cleared = await page.evaluate(() => {
      const tile = document.getElementById('st-attn-tile'), rows = LAST;
      document.querySelector('[data-biw="nyx"]').focus();
      LAST = rows.map((a) => ({ ...a, state: 'idle', deliveryStall: null })); tile.hidden = true; setBoardFilter(null);
      const at = document.activeElement, out = { layout: at && at.dataset.layout, shown: document.getElementById('board-issue-why').childElementCount > 0 };
      LAST = rows; tile.hidden = false; setBoardFilter('attn');
      return out;
    });
    chk(cleared.layout === 'grid' && !cleared.shown, '6d: when the last issue clears, the keyboard stays on the page, on the view button', JSON.stringify(cleared));
    await page.screenshot({ path: path.join(OUT, 'issue-why-desktop.png') }).catch(() => {});
    await page.setViewportSize({ width: 390, height: 844 });
    const phone = await block();
    chk(phone.shown && phone.above && phone.fits, '6e: at phone width it is above the agents and nothing runs off the side', JSON.stringify(phone));
    await page.screenshot({ path: path.join(OUT, 'issue-why-phone.png') }).catch(() => {});
    await page.setViewportSize({ width: 1400, height: 950 });
    await page.unroute('**/api/status*', stall);
    await page.click('[data-biw="nyx"]');
    const opened = await page.evaluate(() => ({ cur: CURRENT && CURRENT.sessionName, detail: !document.getElementById('panel-detail').hidden }));
    chk(opened.cur === 'nyx' && opened.detail, '6f: pressing a name opens that agent', JSON.stringify(opened));

    chk(errs.length === 0, 'no page errors', errs.join(' | '));
    await page.screenshot({ path: path.join(OUT, 'chip-filters.png'), clip: { x: 0, y: 0, width: 900, height: 120 } }).catch(() => {});
  } finally {
    await browser.close();
  }
  console.log(fail.length ? '\nFAILED: ' + fail.join(', ') : '\nall good');
  process.exit(fail.length ? 1 : 0);
})();
