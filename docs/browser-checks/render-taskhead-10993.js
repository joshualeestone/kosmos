// Browser-check-surface: pjhead tkstate tk-title tk-done tk-accept openTaskPage
'use strict';
/**
 * A task page's head on a phone: the title gets the page's width, and the state buttons go under it (kosmos#10993).
 *
 * What this pins, and why each line can fail:
 *  - H1 at 390 wide, a long title: its heading is at least 300 px wide (on main about 155 px, with "Mark as done"
 *    holding the other half of the row), and "Mark as done" sits below the whole title block, at its left edge,
 *  - H2 at 390 wide, a built repeating task (two buttons, "Accept the build" too): both buttons are below the title
 *    block, inside the window, from the title's left edge, one under the other and as wide as each other (no ragged edge); on
 *    main the pair sat right, beside it,
 *  - H2b at 390 wide, the long-title task again on the same page after the built one: one button, back in a flex row
 *    (has-accept taken off), still under the title at its left,
 *  - H3 CONTROL at 1400 wide, the same long title: "Mark as done" stays beside the title, to its right and level
 *    with its top, so a computer's head is as before,
 *  - H4 CONTROL the project page's own head (also .pjhead) at 390 keeps its row: the rule is the task page's only,
 *  - H5 no sideways scroll and no page errors, light and dark.
 * On main H1 and H2 fail (the button beside the title); H3 and H4 pass either way, and are there to fail if the new
 * rule spreads to a computer or to the project page.
 * Chromium only, default layout and look.
 *
 * Not part of `npm test` -- it needs a browser. See README.md in this directory.
 *
 *   HEADED=0 node docs/browser-checks/render-taskhead-10993.js [shots-dir]
 */
require('./lib-sandbox-home.js'); // #3675: never read the host Mac's real accounts
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-taskhead-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
process.env.AGENT_WORKFORCE_WORKERS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-taskhead-workers-'));
process.env.AGENT_WORKFORCE_PROJECTS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-taskhead-projects-'));
process.env.AGENT_WORKFORCE_LAUNCH = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-taskhead-launch-'));
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_CONFIG_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-taskhead-config-'));
process.env.AGENT_WORKFORCE_TMUX_BIN = '/bin/echo';
const SANDBOXES = [SANDBOX, process.env.AGENT_WORKFORCE_WORKERS, process.env.AGENT_WORKFORCE_PROJECTS,
  process.env.AGENT_WORKFORCE_LAUNCH, process.env.AGENT_WORKFORCE_CONFIG_ROOT];

const { chromium } = require('playwright');
const { PHONE } = require('./lib-phone');   // kosmos#9783: a phone is narrow AND touch
const { pastFirstRun } = require('./lib-past-firstrun.js');   // kosmos#9519
const fleet = require('../../test-support/fleet');
const srv = require('../../server.js');
const projects = require('../../engine/projects');
const tasks = require('../../engine/tasks');

const SHOTS = process.argv[2] || null;
const fail = [];
function chk(ok, label, extra) {
  console.log((ok ? 'PASS  ' : 'FAIL  ') + label + (extra ? '  ' + extra : ''));
  if (!ok) fail.push(label);
}

(async () => {
  fleet.install([fleet.agent('ada', { state: 'idle', displayName: 'Ada', role: 'a writer' })]);
  const pj = projects.create({ name: 'Spring catalogue' });
  projects.addAgent(pj.id, 'ada', null);
  const longTitle = tasks.create(pj.id, { sentence: 'Send the spring catalogue proofs to the printer and confirm the delivery date with them before Friday', who: 'ada' }).number;
  const built = tasks.create(pj.id, { sentence: 'Build the importer for every supplier catalogue, then sync the listings daily', who: 'ada', made: { via: 'process', by: 'ada' } }).number;
  tasks.setRepeat(pj.id, built, { every: 'day', at: '08:00' });
  tasks.setBuilt(pj.id, built, { by: 'ada', note: 'the importer is built' });
  require('../../engine/store').writeSettings({ tasksTabShown: true });

  const server = await srv.start(0);
  const URL = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ headless: process.env.HEADED === '0' });
  const openTask = async (page, n) => {
    await page.evaluate(async ([id, num]) => { if (await tskGoToProject(id)) openTaskPage(num); }, [pj.id, n]);
    await page.waitForFunction((num) => typeof TK_OPEN !== 'undefined' && TK_OPEN === num, n, { timeout: 8000 }).catch(() => {});
    await page.waitForTimeout(200);
  };
  /* The head's boxes: the title block (number, title, edit link) and each shown state button. */
  const head = (page) => page.evaluate(() => {
    const box = (e) => { const r = e.getBoundingClientRect(); return { l: Math.round(r.left), r: Math.round(r.right), t: Math.round(r.top), b: Math.round(r.bottom), w: Math.round(r.width) }; };
    const shown = (e) => !!e && !e.hidden && e.getClientRects().length > 0;
    return { block: box(document.querySelector('#pj-task-view > .pjhead > .pjtitle')), title: box(document.getElementById('tk-title')),
      done: box(document.getElementById('tk-done')), accept: shown(document.getElementById('tk-accept')) ? box(document.getElementById('tk-accept')) : null,
      side: document.documentElement.scrollWidth - innerWidth, vw: innerWidth };
  });
  try {
    for (const [theme, width] of [['light', 390], ['dark', 390], ['light', 1400]]) {
      const tag = `[${theme} ${width}]`;
      const page = await browser.newPage({ viewport: { width, height: 900 }, colorScheme: theme, ...(width <= 640 ? PHONE : {}) });
      const errs = [];
      page.on('pageerror', (e) => errs.push(e.message));
      await page.goto(URL, { waitUntil: 'networkidle' });
      await pastFirstRun(page);

      await openTask(page, longTitle);
      const h = await head(page);
      if (width < 640) {
        chk(h.title.w >= 300 && h.done.t >= h.block.b && Math.abs(h.done.l - h.block.l) <= 2 && h.done.r <= h.vw && h.side <= 0,
          `${tag} H1 a long title takes the page's width, and Mark as done sits under it, at its left`, JSON.stringify(h));
      } else {
        chk(h.done.l >= h.block.r && h.done.t < h.title.b && h.side <= 0,
          `${tag} H3 CONTROL on a computer Mark as done stays beside the title, level with it`, JSON.stringify(h));
      }
      if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, `taskhead-${theme}-${width}.png`) }); }

      await openTask(page, built);
      const b = await head(page);
      if (width < 640) {
        chk(!!b.accept && b.done.t >= b.block.b && b.accept.t >= b.block.b && Math.abs(Math.min(b.done.l, b.accept.l) - b.block.l) <= 2
          && Math.max(b.done.r, b.accept.r) <= b.vw && b.side <= 0 && Math.abs(b.done.w - b.accept.w) <= 1 && b.accept.t >= b.done.b,
          `${tag} H2 with Accept the build too, both buttons sit under the title, inside the window, from its left`, JSON.stringify(b));
        if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `taskhead-built-${theme}-${width}.png`) });

        /* H2b (review 2): back to a one-button task on the same page: has-accept comes off and the grid with it. */
        await openTask(page, longTitle);
        const back = { ...(await head(page)), ...(await page.evaluate(() => { const st = document.querySelector('#pj-task-view .tkstate');
          return { two: st.classList.contains('has-accept'), display: getComputedStyle(st).display }; })) };
        chk(!back.accept && !back.two && back.display === 'flex' && back.done.t >= back.block.b && Math.abs(back.done.l - back.block.l) <= 2,
          `${tag} H2b a one-button task opened after it is back to one button in a row, under the title at its left`, JSON.stringify(back));

        /* H4: the project page's head keeps its row (the new rule is scoped to the task page). */
        await page.evaluate(async (id) => { await tskGoToProject(id); }, pj.id);
        await page.waitForFunction(() => /Spring catalogue/.test((document.getElementById('pj-one-name') || {}).textContent || ''), null, { timeout: 6000 }).catch(() => {});
        const pv = await page.evaluate(() => { const v = document.getElementById('pj-one-view');
          return { shown: !!v && !v.hidden && v.getClientRects().length > 0, wraps: [...document.querySelectorAll('#pj-one-view .pjhead')].map((x) => getComputedStyle(x).flexWrap) }; });
        chk(pv.shown && pv.wraps.length > 0 && pv.wraps.every((x) => x === 'nowrap'), `${tag} H4 CONTROL the project page's head is not changed (does not wrap)`, JSON.stringify(pv));
      }
      chk(errs.length === 0, `${tag} H5 no page errors`, JSON.stringify(errs));
      await page.close();
    }
  } finally {
    await browser.close();
    server.close();
    for (const d of SANDBOXES) { try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* best effort */ } }
  }
  console.log(fail.length ? `\nFAIL: ${fail.length}` : '\nAll checks passed');
  process.exit(fail.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
