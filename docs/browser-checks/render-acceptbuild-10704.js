// Browser-check-surface: tk-accept tk-note tkstate
'use strict';
/**
 * kosmos#10704: on a task's page, the person accepts a built repeating task's build and its runs go on.
 *
 * What this pins, and why each line can fail:
 *  - a built repeating task shows "Accept the build" beside "Mark as done", inside the window and matched to it in height;
 *    controls: a built ONE-OFF task and a repeating task that is NOT built show no Accept;
 *  - the note under the head says marking a repeating task done ends its runs; control: a one-off task's note does not;
 *  - pressing Accept sends { accept: true } once; the task leaves Built (no mark stored) and keeps its rule and its commit;
 *    the button hides, the message says it keeps repeating, and the activity says "You accepted the build; it keeps
 *    repeating"; "Mark as done" is still there;
 *  - under a long title both buttons stay inside the window, one line each (the phone wraps them);
 *  - after Accept, focus goes to the top of the page (the button it was on is hidden);
 *  - a repeating task nobody holds shows the runs note on its own;
 *  - light and dark, each at 1400 and 390 wide, with no sideways scroll and no page errors.
 *
 * Not part of `npm test` -- it needs a browser. See README.md in this directory.
 *
 *   node docs/browser-checks/render-acceptbuild-10704.js            # headed
 *   HEADED=0 node docs/browser-checks/render-acceptbuild-10704.js   # headless
 */
require('./lib-sandbox-home.js'); // #3675: never read the host Mac's real accounts
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-acceptbuild-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
process.env.AGENT_WORKFORCE_WORKERS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-acceptbuild-workers-'));
process.env.AGENT_WORKFORCE_PROJECTS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-acceptbuild-projects-'));
process.env.AGENT_WORKFORCE_LAUNCH = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-acceptbuild-launch-'));
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_CONFIG_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-acceptbuild-config-'));
process.env.AGENT_WORKFORCE_TMUX_BIN = '/bin/echo';
process.env.AGENT_WORKFORCE_TASK_MSG_CAP = '0';
const SANDBOXES = [SANDBOX, process.env.AGENT_WORKFORCE_WORKERS, process.env.AGENT_WORKFORCE_PROJECTS,
  process.env.AGENT_WORKFORCE_LAUNCH, process.env.AGENT_WORKFORCE_CONFIG_ROOT];

let chromium;
try { ({ chromium } = require('playwright')); }
catch {
  console.log('render-acceptbuild-10704: playwright is not on NODE_PATH - SKIPPED, not passed.');
  process.exit(0);
}
const fleet = require('../../test-support/fleet');
const srv = require('../../server.js');
const projects = require('../../engine/projects');
const tasks = require('../../engine/tasks');
const { PHONE } = require('./lib-phone');   // kosmos#9783: a phone is narrow AND touch
const { pastFirstRun } = require('./lib-past-firstrun.js');   // kosmos#9519

const SHOTS = process.argv[2] || null;
const fail = [];
function chk(ok, label, extra) {
  console.log((ok ? 'PASS  ' : 'FAIL  ') + label + (extra ? '  ' + extra : ''));
  if (!ok) fail.push(label);
}

(async () => {
  fleet.install([fleet.agent('ada', { state: 'idle', displayName: 'Ada', role: 'a builder' })]);
  const proj = projects.create({ name: 'Listings sync' });
  projects.addAgent(proj.id, 'ada', null);
  const made = { via: 'process', by: 'ada' };
  require('../../engine/store').writeSettings({ tasksTabShown: true });
  const COMMIT = 'b'.repeat(40);
  /* A task held by ada: made to repeat when `repeat`, marked built by ada when `built`, with a landed commit. */
  const make = (sentence, { repeat, built, who = 'ada' }) => {
    const n = tasks.create(proj.id, { sentence, ...(who ? { who } : {}), made }).number;
    if (repeat) tasks.setRepeat(proj.id, n, { every: 'day', at: '08:00' });
    if (built) {
      tasks.setBuilt(proj.id, n, { by: 'ada', note: 'the importer is built' });
      projects.mutate(proj.id, (x) => ({ ...x, tasks: x.tasks.map((t) => (t.number === n
        ? { ...t, landedCommit: COMMIT, landedRepo: '/tmp/r.git', landedOnRemote: true, landedBy: 'ada', landedAt: new Date().toISOString() } : t)) }));
    }
    return n;
  };

  const server = await srv.start(0);
  const URL = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ headless: process.env.HEADED === '0' });
  const openTask = async (page, n) => {
    await page.evaluate(async ([id, num]) => { await loadProjects(); showTab('projects'); openProject(id); openTaskPage(num); }, [proj.id, n]);
    await page.waitForFunction((num) => TK_OPEN === num, n, { timeout: 8000 });
  };
  const stored = (n) => tasks.byNumber(projects.readAll().find((p) => p.id === proj.id), n);
  const shown = (page, id) => page.evaluate((x) => { const e = document.getElementById(x); return !!e && !e.hidden && e.getClientRects().length > 0; }, id);
  try {
    for (const [theme, width] of [['light', 1400], ['dark', 1400], ['light', 390], ['dark', 390]]) {
      const tag = `[${theme} ${width}]`;
      const job = make('Build the importer, then sync daily', { repeat: true, built: true });
      const oneOff = make('Build the exporter', { repeat: false, built: true });
      const notYet = make('Sync the prices daily', { repeat: true, built: false });
      const nobody = make('Check the feed daily', { repeat: true, built: false, who: null });
      const longJob = make('Build the importer for every supplier catalogue, reconcile the stock counts against the warehouse ledger, then sync the whole listing set daily before the shop opens', { repeat: true, built: true });
      const page = await browser.newPage({ viewport: { width, height: 1000 }, colorScheme: theme, ...(width <= 640 ? PHONE : {}) });
      const errs = [];
      page.on('pageerror', (e) => errs.push(e.message));
      const posts = [];
      page.on('request', (r) => { if (r.method() === 'POST' && /\/task\/\d+\/built$/.test(r.url())) posts.push(r.postData()); });
      await page.goto(URL, { waitUntil: 'networkidle' });
      await pastFirstRun(page);

      /* The controls: a built one-off and an unbuilt repeating task show no Accept. */
      await openTask(page, oneOff);
      chk(!(await shown(page, 'tk-accept')) && await shown(page, 'tk-done'), `${tag} CONTROL: a built one-off task shows Mark as done and no Accept`);
      chk(!/ends its runs/.test(await page.textContent('#tk-note')), `${tag} CONTROL: a one-off task's note says nothing about runs`, await page.textContent('#tk-note'));
      await openTask(page, notYet);
      chk(!(await shown(page, 'tk-accept')), `${tag} CONTROL: a repeating task that is not built shows no Accept`);
      chk(/It repeats, so marking it done also ends its runs\./.test(await page.textContent('#tk-note')) && await shown(page, 'tk-note'),
        `${tag} a repeating task's note says marking it done ends its runs`, await page.textContent('#tk-note'));
      await openTask(page, nobody);
      chk((await page.textContent('#tk-note')).trim() === 'It repeats, so marking it done also ends its runs.' && await shown(page, 'tk-note'),
        `${tag} a repeating task nobody holds shows the runs note on its own`, await page.textContent('#tk-note'));

      /* A built repeating task: Accept beside Mark as done. */
      await openTask(page, job);
      const geo = await page.evaluate(() => { const a = document.getElementById('tk-accept'); const d = document.getElementById('tk-done');
        const ra = a.getBoundingClientRect(); const rd = d.getBoundingClientRect();
        return { text: a.textContent, hidden: a.hidden, ah: Math.round(ra.height), dh: Math.round(rd.height), inside: ra.right <= window.innerWidth + 1 && ra.left >= -1 && ra.height > 0,
          same: a.parentElement === d.parentElement }; });
      chk(!geo.hidden && geo.text === 'Accept the build' && geo.inside && geo.same && Math.abs(geo.ah - geo.dh) <= 1,
        `${tag} a built repeating task shows Accept the build beside Mark as done, inside the window, the same height`, JSON.stringify(geo));
      chk(/ends its runs/.test(await page.textContent('#tk-note')), `${tag} and its note says Mark as done ends its runs`);
      chk(!(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)), `${tag} no sideways scroll with both buttons shown`);
      if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, `acceptbuild-before-${theme}-${width}.png`), fullPage: true }); }

      /* A long title squeezes the head row: both buttons stay inside the window on one line each, with no sideways scroll. */
      await openTask(page, longJob);
      const tight = await page.evaluate(() => ['tk-accept', 'tk-done'].map((id) => { const b = document.getElementById(id); const r = b.getBoundingClientRect();
        const line = parseFloat(getComputedStyle(b).lineHeight) || 20;
        return { id, left: Math.round(r.left), right: Math.round(r.right), oneLine: b.scrollHeight <= line * 1.6 + parseFloat(getComputedStyle(b).paddingTop) + parseFloat(getComputedStyle(b).paddingBottom),
          inside: r.left >= -1 && r.right <= window.innerWidth + 1 }; }));
      chk(tight.every((x) => x.inside && x.oneLine) && !(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)),
        `${tag} under a long title both buttons stay inside the window, one line each, no sideways scroll`, JSON.stringify(tight));
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `acceptbuild-longtitle-${theme}-${width}.png`), fullPage: true });
      await openTask(page, job);

      /* Accept. */
      const before = posts.length;
      await page.click('#tk-accept');
      await page.waitForFunction(() => /keeps repeating/.test(document.getElementById('tk-msg').textContent), null, { timeout: 8000 }).catch(() => {});
      chk(posts.length === before + 1 && JSON.stringify(JSON.parse(posts[posts.length - 1] || '{}')) === JSON.stringify({ accept: true }),
        `${tag} Accept sent { accept: true } once`, JSON.stringify(posts.slice(before)));
      const t = stored(job);
      chk(!('builtAt' in t) && t.repeat && t.repeat.every === 'day' && t.landedCommit === COMMIT && !t.closedAt,
        `${tag} the task left Built and kept its rule and its commit, still open`, JSON.stringify({ built: t.builtAt, repeat: t.repeat, commit: !!t.landedCommit, closed: t.closedAt }));
      await page.waitForFunction(() => document.getElementById('tk-accept').hidden, null, { timeout: 8000 }).catch(() => {});
      chk(!(await shown(page, 'tk-accept')) && await shown(page, 'tk-done') && await page.textContent('#tk-done') === 'Mark as done',
        `${tag} after it, Accept is gone and Mark as done is still there`);
      chk(await page.evaluate(() => document.activeElement && document.activeElement.id) === 'tk-back',
        `${tag} focus went to the top of the page`, await page.evaluate(() => document.activeElement && (document.activeElement.id || document.activeElement.tagName)));
      chk(/^Build accepted\. Task \d+ keeps repeating\.$/.test(await page.textContent('#tk-msg')), `${tag} the message says it keeps repeating`, await page.textContent('#tk-msg'));
      await page.waitForFunction(() => /accepted the build/.test(document.getElementById('tk-activity').textContent), null, { timeout: 8000 }).catch(() => {});
      chk(/You accepted the build; it keeps repeating/.test(await page.textContent('#tk-activity')), `${tag} the activity says you accepted the build`,
        (await page.textContent('#tk-activity')).slice(-160));
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `acceptbuild-after-${theme}-${width}.png`), fullPage: true });

      const bad = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
      chk(!bad, `${tag} no sideways scroll`);
      chk(errs.length === 0, `${tag} no page errors`, errs.join(' | '));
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
