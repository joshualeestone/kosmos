// Browser-check-surface: tk-activity tkActPhrase paintTaskActivity openTaskPage
'use strict';
/**
 * A review recorded on a task shows in its history as a review (kosmos#10592).
 *
 * What this pins, and why each line can fail:
 *  - R1 a task another agent reviewed says, in its activity, who reviewed it, the outcome, what was reviewed and which
 *    version, and the reviewer's note ("Leo reviewed it: changes asked (the export step, <sha>): the totals are off"),
 *  - R2 the builder's own mark is still there beside it (the review did not replace or clear it),
 *  - R3 a CONTROL task with only a built mark shows no review line, and opening it after the reviewed one clears it,
 *  - R4 light 1400 and dark 390, no sideways scroll with a whole 40-character commit in the line, and no page errors.
 *    Screenshots go to $SHOTS when it is set.
 *
 * Not part of `npm test` -- it needs a browser. See README.md in this directory.
 *
 *   node docs/browser-checks/render-taskreview-10592.js            # headed
 *   HEADED=0 node docs/browser-checks/render-taskreview-10592.js   # headless
 */
require('./lib-sandbox-home.js'); // #3675: never read the host Mac's real accounts
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-trev-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
process.env.AGENT_WORKFORCE_WORKERS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-trev-workers-'));
process.env.AGENT_WORKFORCE_PROJECTS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-trev-projects-'));
process.env.AGENT_WORKFORCE_LAUNCH = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-trev-launch-'));
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_CONFIG_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-trev-config-'));
process.env.AGENT_WORKFORCE_TMUX_BIN = '/bin/echo';
const SANDBOXES = [SANDBOX, process.env.AGENT_WORKFORCE_WORKERS, process.env.AGENT_WORKFORCE_PROJECTS,
  process.env.AGENT_WORKFORCE_LAUNCH, process.env.AGENT_WORKFORCE_CONFIG_ROOT];

const { chromium } = require('playwright');
const fleet = require('../../test-support/fleet');
const srv = require('../../server.js');
const projects = require('../../engine/projects');
const tasks = require('../../engine/tasks');
const taskchat = require('../../engine/taskchat');

const fail = [];
function chk(ok, label, extra) {
  console.log((ok ? 'PASS  ' : 'FAIL  ') + label + (extra ? '  ' + extra : ''));
  if (!ok) fail.push(label);
}

const SHA = '0123456789abcdef0123456789abcdef01234567';
(async () => {
  fleet.install([fleet.agent('mara', { state: 'idle', displayName: 'Mara' }), fleet.agent('leo', { state: 'idle', displayName: 'Leo' })]);
  const proj = projects.create({ name: 'Copy desk' });
  projects.addAgent(proj.id, 'mara', null);
  projects.addAgent(proj.id, 'leo', null);
  tasks.create(proj.id, { sentence: 'Write the export copy', who: 'mara' });
  tasks.setBuilt(proj.id, 1, { by: 'mara', note: 'first draft' });
  tasks.review(proj.id, 1, { by: 'leo', outcome: 'changes', scope: 'the export step', version: SHA, note: 'the totals are off' });
  tasks.create(proj.id, { sentence: 'Write the import copy', who: 'mara' });   // 2: the CONTROL, built and never reviewed
  tasks.setBuilt(proj.id, 2, { by: 'mara', note: 'second draft' });
  require('../../engine/store').writeSettings({ tasksTabShown: true });

  const server = await srv.start(0);
  const URL = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ headless: process.env.HEADED === '0' });
  const clearFirstRun = async (page) => { if (await page.$('#firstrun:not([hidden])')) { await page.keyboard.press('Escape'); await page.waitForTimeout(400); } };
  const openTask = async (page, n, want) => {
    await page.evaluate(async ([pid, num]) => { if (await tskGoToProject(pid)) openTaskPage(num); }, [proj.id, n]);
    await page.waitForFunction((w) => { const h = document.getElementById('tk-activity'); return h && new RegExp(w).test(h.textContent); }, want, { timeout: 6000 }).catch(() => {});
    await page.waitForTimeout(300);
    return (await page.evaluate(() => (document.getElementById('tk-activity') || {}).textContent || '')).replace(/\s+/g, ' ');
  };
  const shots = process.env.SHOTS || '';
  try {
    for (const [theme, width] of [['light', 1400], ['dark', 390]]) {
      const tag = `[${theme} ${width}]`;
      const page = await browser.newPage({ viewport: { width, height: 1000 }, colorScheme: theme });
      const errs = [];
      page.on('pageerror', (e) => errs.push(e.message));
      await page.goto(URL, { waitUntil: 'networkidle' });
      await clearFirstRun(page);

      const one = await openTask(page, 1, 'reviewed it');
      chk(new RegExp('(Leo|leo) reviewed it: changes asked \\(the export step, ' + SHA + '\\): the totals are off').test(one),
        `${tag} R1 the review shows with its reviewer, outcome, scope, version and note`, one);
      chk(/(Mara|mara) marked it built: first draft/.test(one), `${tag} R2 the builder's mark is still there beside it`, one);
      const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      chk(wide <= 0, `${tag} R4 no sideways scroll with a whole commit in the line`, String(wide));
      if (shots) await page.screenshot({ path: path.join(shots, `taskreview-${theme}-${width}.png`), fullPage: false });

      const two = await openTask(page, 2, 'second draft');
      chk(/marked it built: second draft/.test(two) && !/reviewed it/.test(two),
        `${tag} R3 a task nobody reviewed shows no review line, and the last task's line is gone`, two);
      chk(errs.length === 0, `${tag} R4 no page errors`, JSON.stringify(errs));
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
