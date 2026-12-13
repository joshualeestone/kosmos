// Browser-check-surface: tk-activity tkActRowsHtml paintTaskActivity TK_OPEN tkActPhrase
'use strict';
/**
 * A repeating task's run that names a file in the project's folder as its proof, on the task's page (kosmos#10979).
 *
 * What this pins, and why each line can fail:
 *  - F1 a run recorded through the REAL route (POST .../ran with `file`, the board reading the file's time itself; sent as
 *    the screen sends it, so it is the person's run, "You ran it") shows
 *    "named <name> (changed <time>, since the run before)" in the task's history,
 *  - F2 a first run whose file last changed before its task was set to repeat shows "last changed <time>, not since it was set to repeat",
 *  - F3 a CONTROL task whose runs name no file has no file words,
 *  - F4 light 1400 and dark 390, a long file name wraps (no sideways scroll), and no page errors. Screenshots go to
 *    $SHOTS when it is set.
 *
 * Not part of `npm test` -- it needs a browser. See README.md in this directory.
 *
 *   node docs/browser-checks/render-runfile-10979.js            # headed
 *   HEADED=0 node docs/browser-checks/render-runfile-10979.js   # headless
 */
require('./lib-sandbox-home.js'); // #3675: never read the host Mac's real accounts
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-runfile-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
process.env.AGENT_WORKFORCE_WORKERS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-runfile-workers-'));
process.env.AGENT_WORKFORCE_PROJECTS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-runfile-projects-'));
process.env.AGENT_WORKFORCE_LAUNCH = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-runfile-launch-'));
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_CONFIG_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-runfile-config-'));
process.env.AGENT_WORKFORCE_TMUX_BIN = '/bin/echo';
const SANDBOXES = [SANDBOX, process.env.AGENT_WORKFORCE_WORKERS, process.env.AGENT_WORKFORCE_PROJECTS,
  process.env.AGENT_WORKFORCE_LAUNCH, process.env.AGENT_WORKFORCE_CONFIG_ROOT];

const { chromium } = require('playwright');
const { pastFirstRun } = require('./lib-past-firstrun.js'); // kosmos#9519
const fleet = require('../../test-support/fleet');
const srv = require('../../server.js');
const projects = require('../../engine/projects');
const tasks = require('../../engine/tasks');

const fail = [];
function chk(ok, label, extra) {
  console.log((ok ? 'PASS  ' : 'FAIL  ') + label + (extra ? '  ' + extra : ''));
  if (!ok) fail.push(label);
}

(async () => {
  fleet.install([fleet.agent('ada', { state: 'idle', displayName: 'Ada', role: 'a reporter' })]);
  const proj = projects.create({ name: 'Weekly report' });
  projects.addAgent(proj.id, 'ada', null);
  const folder = projects.readAll().find((x) => x.id === proj.id).folder;
  const HOUR = 3600000;
  const top = Math.floor(Date.now() / HOUR) * HOUR;
  // One unbroken word (no hyphen, dot or slash to break at before the end), so F4 can only pass by wrapping anywhere.
  const NAME = 'exports/' + 'weeklysalesreportforthewholeteam'.repeat(3) + '.csv';
  // 1: the task under test. A run naming a file last changed before it (F2), a run naming nothing, then (below, through
  // the real route) a run naming a file written just now (F1).
  tasks.create(proj.id, { sentence: 'Export the weekly report', who: 'ada' });
  tasks.setRepeat(proj.id, 1, { every: 'hour' });
  // The repeat is dated before the first run below, as a real one is: a first run earlier than its own start has no
  // window at all, so F2's "not since it was set to repeat" would not be a real verdict.
  projects.mutate(proj.id, (p) => ({ ...p, tasks: (p.tasks || []).map((t) => (t.number === 1 ? { ...t, repeatSetAt: new Date(top - 10 * HOUR).toISOString() } : t)) }));
  tasks.recordRun(proj.id, 1, 'ada', 'old export', top - 3 * HOUR, { file: { name: 'old.csv', mtimeMs: top - 30 * HOUR } });
  tasks.recordRun(proj.id, 1, 'ada', 'skipped the export', top - 2 * HOUR);
  // 2: the CONTROL, its runs name no file.
  tasks.create(proj.id, { sentence: 'Export the stock list', who: 'ada' });
  tasks.setRepeat(proj.id, 2, { every: 'hour' });
  tasks.recordRun(proj.id, 2, 'ada', 'stock exported', top - 2 * HOUR);
  tasks.recordRun(proj.id, 2, 'ada', 'stock exported again', top - HOUR);
  require('../../engine/store').writeSettings({ tasksTabShown: true });

  const server = await srv.start(0);
  const URL = 'http://127.0.0.1:' + server.address().port;
  fs.mkdirSync(path.join(folder, 'exports'));
  fs.writeFileSync(path.join(folder, NAME), 'a,b\n');
  const viaRoute = await fetch(URL + '/api/project/' + encodeURIComponent(proj.id) + '/task/1/ran', {
    method: 'POST', headers: { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' },
    body: JSON.stringify({ note: 'exported', file: path.join(folder, NAME) }),
  });
  const routeJson = await viaRoute.json().catch(() => null);
  chk(viaRoute.status === 200 && routeJson && routeJson.task && routeJson.task.lastRunFile && routeJson.task.lastRunFile.inRun === true,
    'F1 CONTROL: the route recorded the run with its file, in the run', JSON.stringify(routeJson && routeJson.task && routeJson.task.lastRunFile));

  const browser = await chromium.launch({ headless: process.env.HEADED === '0' });
  const openTask = async (page, n) => {
    await page.evaluate(async ([pid, num]) => { if (await tskGoToProject(pid)) openTaskPage(num); }, [proj.id, n]);
    await page.waitForFunction(() => { const h = document.getElementById('tk-activity'); return h && h.children.length > 0 && !/^\s*$/.test(h.textContent); }, null, { timeout: 6000 }).catch(() => {});
    await page.waitForTimeout(200);
  };
  const rowsOf = (page) => page.evaluate(() => [...document.querySelectorAll('#tk-activity .tkact')].map((r) => r.textContent.replace(/\s+/g, ' ').trim()));
  const shots = process.env.SHOTS || '';
  try {
    for (const [theme, width] of [['light', 1400], ['dark', 390]]) {
      const tag = `[${theme} ${width}]`;
      const page = await browser.newPage({ viewport: { width, height: 1000 }, colorScheme: theme });
      const errs = [];
      page.on('pageerror', (e) => errs.push(e.message));
      await page.goto(URL, { waitUntil: 'networkidle' });
      await pastFirstRun(page);

      await openTask(page, 1);
      const rows = await rowsOf(page);
      const esc = NAME.replace(/[.]/g, '\\.');
      chk(rows.some((r) => new RegExp('You ran it.*, named ' + esc + ' \\(changed .+, since the run before\\): exported').test(r)),
        `${tag} F1 the route's run says its file changed during the run`, JSON.stringify(rows));
      chk(rows.some((r) => /Ada ran it.*, named old\.csv \(last changed .+, not since it was set to repeat\): old export/.test(r)),
        `${tag} F2 a file last changed before the run says so`, JSON.stringify(rows));
      chk(rows.filter((r) => /, named /.test(r)).length === 2, `${tag} F2 only the two runs that named a file say "named"`, JSON.stringify(rows));
      if (shots) await page.screenshot({ path: path.join(shots, `runfile-${theme}-${width}.png`), fullPage: false });
      const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      chk(wide <= 0, `${tag} F4 a long file name wraps: no sideways scroll`, String(wide));
      if (width < 600) {
        // CONTROL: with wrapping turned off on the activity text, the same name does push the page sideways, so F4 can fail.
        const off = await page.evaluate(() => {
          const st = document.createElement('style'); st.id = 'f4ctl';
          st.textContent = '.tkact .tkact-what{overflow-wrap:normal!important;word-break:normal!important}';
          document.head.appendChild(st);
          const w = document.documentElement.scrollWidth - innerWidth; st.remove(); return w;
        });
        chk(off > 0, `${tag} F4 CONTROL: with wrapping off the name overflows`, String(off));
      }

      await openTask(page, 2);
      const control = await rowsOf(page);
      chk(control.length >= 2 && control.every((r) => !/, named |since the run before|since the task was made|since it was set to repeat/.test(r)), `${tag} F3 the control task's runs name no file`, JSON.stringify(control));
      chk(errs.length === 0, `${tag} F4 no page errors`, JSON.stringify(errs));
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
