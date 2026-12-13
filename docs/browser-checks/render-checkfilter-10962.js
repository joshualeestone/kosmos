// Browser-check-surface: tk-act-filter tk-act-only tk-act-filter-say tkActOnlyChecks tkActFilterPaint
'use strict';
/**
 * The task page's Conversation can show only its check results (kosmos#10962).
 *
 * What this pins, and why each line can fail:
 *  - a task with no check result has no filter line (the control for everything below),
 *  - a task with check results among other lines shows "Only check results", off,
 *  - choosing it leaves only the check-result lines (an agent's report, and one reported again after the task closed)
 *    and says how many it hides; the button then says "Show everything" (its label names the action, so no pressed state),
 *  - on a touch phone the button is a 44px target, like the task page's other controls,
 *  - a rollup the person opened before filtering is open again after "Show everything",
 *  - a message that arrives while filtered is not marked seen, and "Show everything" marks it (#6947),
 *  - a redraw of the same task (as the five-second read or an action does) keeps it,
 *  - another task opens unfiltered, with no filter line when it has no check result, and coming back opens it unfiltered,
 *  - "Show everything" brings every line back,
 *  - light 1400 and dark 390, with no sideways scroll and no page errors.
 *
 * Not part of `npm test` -- it needs a browser. See README.md in this directory.
 *
 *   node docs/browser-checks/render-checkfilter-10962.js            # headed
 *   HEADED=0 node docs/browser-checks/render-checkfilter-10962.js   # headless
 */
require('./lib-sandbox-home.js'); // #3675: never read the host Mac's real accounts
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-checkfilter-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
process.env.AGENT_WORKFORCE_WORKERS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-checkfilter-workers-'));
process.env.AGENT_WORKFORCE_PROJECTS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-checkfilter-projects-'));
process.env.AGENT_WORKFORCE_LAUNCH = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-checkfilter-launch-'));
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_CONFIG_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-checkfilter-config-'));
process.env.AGENT_WORKFORCE_TMUX_BIN = '/bin/echo';
const SANDBOXES = [SANDBOX, process.env.AGENT_WORKFORCE_WORKERS, process.env.AGENT_WORKFORCE_PROJECTS,
  process.env.AGENT_WORKFORCE_LAUNCH, process.env.AGENT_WORKFORCE_CONFIG_ROOT];

const { chromium } = require('playwright');
const fleet = require('../../test-support/fleet');
const srv = require('../../server.js');
const projects = require('../../engine/projects');
const tasks = require('../../engine/tasks');
const { PHONE } = require('./lib-phone');   // kosmos#9783: a phone is narrow AND touch
const { pastFirstRun } = require('./lib-past-firstrun.js');   // kosmos#9519

const fail = [];
function chk(ok, label, extra) {
  console.log((ok ? 'PASS  ' : 'FAIL  ') + label + (extra ? '  ' + extra : ''));
  if (!ok) fail.push(label);
}

(async () => {
  fleet.install([fleet.agent('ada', { state: 'idle', displayName: 'Ada', role: 'a builder' })]);
  require('../../engine/store').writeSettings({ tasksTabShown: true });
  const server = await srv.start(0);
  const URL = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ headless: process.env.HEADED === '0' });
  const rows = (page) => page.evaluate(() => [...document.querySelectorAll('#tk-activity .tkact .tkact-what')].map((e) => e.textContent.trim()));
  const text = (page, sel) => page.evaluate((s) => { const e = document.querySelector(s); return e ? e.textContent.trim() : null; }, sel);
  const openTask = async (page, id, n) => {
    await page.evaluate(async ([pid, num]) => { if (await tskGoToProject(pid)) openTaskPage(num); }, [id, n]);
    await page.waitForFunction(() => document.querySelectorAll('#tk-activity .tkact').length > 0, null, { timeout: 8000 });
  };
  try {
    for (const [theme, width] of [['light', 1400], ['dark', 390]]) {
      const tag = `[${theme} ${width}]`;
      const p = projects.create({ name: 'Release notes ' + theme });
      projects.addAgent(p.id, 'ada', null);
      const a = tasks.create(p.id, { sentence: 'Write the release notes', who: 'ada', doneWhen: ['the tests pass', 'the notes name every fix'] });
      tasks.create(p.id, { sentence: 'Book the review', who: 'ada' });   // 2: no check result
      tasks.setCheckResult(p.id, a.number, 1, true, 'node --test, 12 of 12', { by: 'ada' });
      tasks.setCheckResult(p.id, a.number, 2, false, 'two fixes are missing', { by: 'ada' });
      tasks.say(p.id, a.number, 'Adding the two missing fixes now.', { person: true });
      // Review 4: two runs that found nothing new, one rollup row the person opens before filtering.
      tasks.setRepeat(p.id, a.number, { every: 'hour' });
      const HOUR = 3600000;
      const top = Math.floor(Date.now() / HOUR) * HOUR;   // on the hour, as render-runrollup-5643: no run is late
      tasks.recordRun(p.id, a.number, 'ada', 'two fixes found missing', top - 3 * HOUR);
      tasks.recordRun(p.id, a.number, 'ada', 'checked every fix', top - 2 * HOUR, { unchanged: true });
      tasks.recordRun(p.id, a.number, 'ada', 'checked every fix', top - HOUR);   // the same note: unchanged
      tasks.close(p.id, a.number);   // review 2: then one check reported again after closing, a check-corrected line
      tasks.setCheckResult(p.id, a.number, 2, true, 'both fixes added', { by: 'ada', closedCheck: true });
      const page = await browser.newPage({ viewport: { width, height: 1000 }, colorScheme: theme, ...(width <= 640 ? PHONE : {}) });
      const errs = [];
      page.on('pageerror', (e) => errs.push(e.message));
      const seen = [];   // review 4: the conversation marked seen (#6947), by the task's number
      page.on('request', (r) => { const m = r.method() === 'POST' && /\/task\/(\d+)\/seen$/.exec(r.url()); if (m) seen.push(Number(m[1])); });
      await page.goto(URL, { waitUntil: 'networkidle' });
      await pastFirstRun(page);

      await openTask(page, p.id, 2);
      chk(await page.isHidden('#tk-act-filter'), `${tag} CONTROL: a task with no check result has no filter line`);

      await openTask(page, p.id, a.number);
      const all = await rows(page);
      const isCheck = (r) => /(says|corrected) done-when check \d+/.test(r);
      const checkRows = all.filter(isCheck);
      chk(checkRows.length === 3 && all.length > 3 && all.some((r) => /corrected done-when check 2 .*after it closed/.test(r)), `${tag} premise: three check results (one reported again after closing) among other lines`, JSON.stringify(all));
      if (width <= 640) {
        const h = await page.evaluate(() => document.getElementById('tk-act-only').getBoundingClientRect().height);
        chk(h >= 44, `${tag} on a touch phone the button is a 44px target`, String(h));
      }
      chk(await page.isVisible('#tk-act-only') && await text(page, '#tk-act-only') === 'Only check results'
        && await page.getAttribute('#tk-act-only', 'aria-pressed') === null && await text(page, '#tk-act-filter-say') === '',
        `${tag} the filter shows, off: "Only check results" (the label names the action, no pressed state), no count`);

      const events = await page.evaluate(() => document.getElementById('tk-activity').tkEvents.length);
      chk(await page.locator('#tk-activity details.tkact-roll').count() === 1, `${tag} premise: the two quiet runs are one rollup`);
      await page.click('#tk-activity details.tkact-roll > summary');
      chk(await page.evaluate(() => document.querySelector('#tk-activity details.tkact-roll').open), `${tag} premise: the person opened the rollup`);

      await page.click('#tk-act-only');
      const only = await rows(page);
      chk(only.length === 3 && only.every(isCheck), `${tag} on: only the three check-result lines, the corrected one included`, JSON.stringify(only));
      chk(await text(page, '#tk-act-only') === 'Show everything'
        && await text(page, '#tk-act-filter-say') === 'Showing 3 check results; ' + (events - 3) + ' other lines hidden.',
        `${tag} the button says Show everything, and the count names what is hidden`, await text(page, '#tk-act-filter-say'));

      await page.evaluate((num) => paintTaskActivity(num), a.number);
      await page.waitForTimeout(300);
      chk((await rows(page)).length === 3 && await text(page, '#tk-act-only') === 'Show everything', `${tag} a redraw of the same task keeps it`);

      await openTask(page, p.id, 2);
      chk(await page.isHidden('#tk-act-filter') && !(await rows(page)).some((r) => /done-when check/.test(r)), `${tag} another task opens unfiltered, with no filter line`);

      await openTask(page, p.id, a.number);
      await page.waitForFunction(() => !document.getElementById('tk-act-filter').hidden, null, { timeout: 5000 });
      chk((await rows(page)).length === all.length && await text(page, '#tk-act-only') === 'Only check results', `${tag} coming back to the task opens it showing everything`);
      chk(!(await page.evaluate(() => document.querySelector('#tk-activity details.tkact-roll').open)), `${tag} a fresh open has the rollup closed again`);
      await page.click('#tk-activity details.tkact-roll > summary');   // opened again, then filtered again, for the arms below
      await page.click('#tk-act-only');
      chk((await rows(page)).length === 3, `${tag} premise: filtered again`);
      // Review 3 and 4: a message arriving while the filter hides lines is not marked seen; "Show everything" marks it.
      tasks.say(p.id, a.number, 'One more thing to check.', { person: true });
      seen.length = 0;
      await page.evaluate((num) => paintTaskActivity(num, { onlyIfChanged: true, quiet: true }), a.number);
      await page.waitForTimeout(400);
      chk((await rows(page)).length === 3 && !seen.includes(a.number), `${tag} a message that arrives while filtered is hidden and not marked seen`, JSON.stringify(seen));
      await page.click('#tk-act-only');
      await page.waitForFunction(() => [...document.querySelectorAll('#tk-activity .tkact')].some((r) => /One more thing to check/.test(r.textContent)), null, { timeout: 5000 });
      await page.waitForTimeout(400);
      chk(seen.includes(a.number), `${tag} "Show everything" marks the conversation seen`, JSON.stringify(seen));
      const back = await rows(page);
      chk(JSON.stringify(back.slice(0, all.length)) === JSON.stringify(all) && back.length === all.length + 1 && await text(page, '#tk-act-only') === 'Only check results',
        `${tag} Show everything brings every line back, in order, the new message last`, JSON.stringify(back));
      chk(await page.evaluate(() => { const d = document.querySelector('#tk-activity details.tkact-roll'); return !!d && d.open; }),
        `${tag} the rollup the person opened before filtering is open again`);

      const sideways = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
      chk(!sideways, `${tag} no sideways scroll`);
      chk(errs.length === 0, `${tag} no page errors`, errs.join(' | '));
      await page.close();
    }
  } finally {
    await browser.close();
    server.close();
    for (const d of SANDBOXES) fs.rmSync(d, { recursive: true, force: true });
  }
  console.log(fail.length ? `\n${fail.length} FAILED` : '\nALL PASS');
  process.exit(fail.length ? 1 : 0);
})().catch((e) => { console.error(e); for (const d of SANDBOXES) fs.rmSync(d, { recursive: true, force: true }); process.exit(1); });
