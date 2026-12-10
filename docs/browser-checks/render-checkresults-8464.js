// Browser-check-surface: tk-donewhen tk-donewhen-row tsk-checks tk-movedhere tk-builtnotes tk-builtnotes-row tk-checkfile
'use strict';
/**
 * #8464 item 2: what agents report about a task's done-when checks (kosmos task check), on the screen.
 *
 * What this pins, and why each line can fail:
 *  - a task's page lists its checks (it never did before), each with what an agent says about it, by the agent's
 *    name: "Ada says met: ...", "Ada says not met: ...", or "Not reported yet",
 *  - an agent's words reach the page as text: a report carrying markup paints as those characters, not as an element,
 *  - a task with no checks shows no "Done when" row at all,
 *  - the Tasks row of a task with reports says "1 of 3 checks reported met, 1 reported not met"; a task with checks
 *    and no reports says nothing about them,
 *  - #8668: a 400-character report shows whole; an unmet check moved to another task says "Moved to task 5" with a
 *    link that opens it, and task 5 (which has no checks of its own) lists "Check 1 of task 4, reported not met there: ..."
 *    with a link back,
 *  - #9803: a check reported met before its delivered file was replaced counts apart on the row ("0 of 1 check reported
 *    met, 1 reported before a file was replaced") and its page line says so,
 *  - kosmos#10697: a met check that carries a file shows it as a file card under the report, which opens the full-page
 *    preview on a click and downloads the stored bytes; a check without a file shows no card; a task built twice lists
 *    the earlier mark's note under "Earlier built notes" (the current one only in the state line); a task built once
 *    has no such row,
 *  - light and dark, 1400 and 390 wide, with no sideways scroll and no page errors.
 *
 * Not part of `npm test` -- it needs a browser. See README.md in this directory.
 *
 *   node docs/browser-checks/render-checkresults-8464.js            # headed
 *   HEADED=0 node docs/browser-checks/render-checkresults-8464.js   # headless
 */
require('./lib-sandbox-home.js'); // #3675: never read the host Mac's real accounts
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-checkres-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
process.env.AGENT_WORKFORCE_WORKERS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-checkres-workers-'));
process.env.AGENT_WORKFORCE_PROJECTS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-checkres-projects-'));
process.env.AGENT_WORKFORCE_LAUNCH = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-checkres-launch-'));
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_CONFIG_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-checkres-config-'));
process.env.AGENT_WORKFORCE_TMUX_BIN = '/bin/echo';
const SANDBOXES = [SANDBOX, process.env.AGENT_WORKFORCE_WORKERS, process.env.AGENT_WORKFORCE_PROJECTS,
  process.env.AGENT_WORKFORCE_LAUNCH, process.env.AGENT_WORKFORCE_CONFIG_ROOT];

let chromium;
try { ({ chromium } = require('playwright')); }
catch {
  console.log('render-checkresults-8464: playwright is not on NODE_PATH - SKIPPED, not passed.');
  process.exit(0);
}
const fleet = require('../../test-support/fleet');
const srv = require('../../server.js');
const projects = require('../../engine/projects');
const tasks = require('../../engine/tasks');
const { PHONE } = require('./lib-phone');   // kosmos#9783: a phone is narrow AND touch

const SHOTS = process.argv[2] || null;
const fail = [];
function chk(ok, label, extra) {
  console.log((ok ? 'PASS  ' : 'FAIL  ') + label + (extra ? '  ' + extra : ''));
  if (!ok) fail.push(label);
}

(async () => {
  fleet.install([fleet.agent('ada', { state: 'idle', displayName: 'Ada', role: 'a builder' })]);
  const proj = projects.create({ name: 'Release notes' });
  projects.addAgent(proj.id, 'ada', null);
  const made = { via: 'process', by: 'ada' };
  tasks.create(proj.id, { sentence: 'Write the notes', who: 'ada', made,                                       // 1
    doneWhen: ['the notes build', 'they are on the page', 'the person has read them'] });
  tasks.setCheckResult(proj.id, 1, 1, true, 'yarn docs built with no warnings', { by: 'ada' });
  tasks.setCheckResult(proj.id, 1, 2, false, 'the page shows <b>old</b> notes still', { by: 'ada' });
  tasks.create(proj.id, { sentence: 'Checks, none reported', who: 'ada', made, doneWhen: ['it ships'] });   // 2
  tasks.create(proj.id, { sentence: 'No checks at all', who: 'ada', made });                                // 3
  // #8668: a long unmet report whose part moved to task 5.
  tasks.create(proj.id, { sentence: 'Ship on every platform', who: 'ada', made, doneWhen: ['it works on Windows'] });   // 4
  tasks.create(proj.id, { sentence: 'Windows follow-up', who: 'ada', made });                                // 5
  const LONG = 'no Windows box here; ' + 'checked the Mac build, the Linux build and the served pointer by hand. '.repeat(6);
  tasks.setCheckResult(proj.id, 4, 1, false, LONG.trim(), { by: 'ada', movedTo: 5 });
  // kosmos#9803: a check reported met against a delivered file that a later mark then replaced (engine setBuilt stamps it).
  tasks.create(proj.id, { sentence: 'Draft the report', who: 'ada', made, doneWhen: ['it reads well'] });   // 6
  tasks.setCheckResult(proj.id, 6, 1, true, 'read it through', { by: 'ada' });
  const built = (fp, note) => tasks.setBuilt(proj.id, 6, { by: 'ada', files: [{ name: 'report.md', fingerprint: 'sha256:' + fp.repeat(64) }], ...(note ? { note } : {}) });
  for (const [fp, note] of [['a', ''], ['b', 'redone']]) { const r = built(fp, note); if (!r.ok) throw new Error('fixture: setBuilt refused: ' + r.because); }
  // kosmos#10697: a task built twice, and a met check carrying a stored image (a 1x1 PNG), as the check route keeps one.
  tasks.create(proj.id, { sentence: 'Fix the phone layout', who: 'ada', made, doneWhen: ['it fits a phone', 'it reads well'] });   // 7
  const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  const rec = require('../../engine/attachments').save('project', proj.id, { name: 'phone <fit>.png', type: 'image/png', bytes: PNG, by: 'agent' });
  tasks.setCheckResult(proj.id, 7, 1, true, 'opened it at 390 wide', { by: 'ada', file: { id: rec.id, name: rec.name, type: rec.type, size: rec.size, kind: rec.kind } });
  tasks.setCheckResult(proj.id, 7, 2, true, 'read it aloud', { by: 'ada' });
  for (const note of ['first pass: the header wraps', 'second pass: the header fits']) {
    const r = tasks.setBuilt(proj.id, 7, { by: 'ada', note });
    if (!r.ok) throw new Error('fixture: setBuilt refused: ' + r.because);
  }
  require('../../engine/store').writeSettings({ tasksTabShown: true });

  const server = await srv.start(0);
  const URL = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ headless: process.env.HEADED === '0' });
  const clearFirstRun = async (page) => { if (await page.$('#firstrun:not([hidden])')) { await page.keyboard.press('Escape'); await page.waitForTimeout(400); } };
  const openTask = async (page, n) => {
    await page.evaluate(async ([id, num]) => { await loadProjects(); showTab('projects'); openProject(id); openTaskPage(num); }, [proj.id, n]);
    await page.waitForFunction((num) => TK_OPEN === num, n, { timeout: 8000 });
  };
  try {
    for (const [theme, width] of [['light', 1400], ['dark', 1400], ['light', 390]]) {
      const tag = `[${theme} ${width}]`;
      const page = await browser.newPage({ viewport: { width, height: 1000 }, colorScheme: theme, ...(width <= 640 ? PHONE : {}) });
      const errs = [];
      page.on('pageerror', (e) => errs.push(e.message));
      await page.goto(URL, { waitUntil: 'networkidle' });
      await clearFirstRun(page);

      /* The Tasks row. */
      await page.evaluate(() => showTab('tasks'));
      await page.waitForFunction(() => document.querySelectorAll('#tsk-groups .tsk-row').length >= 3, null, { timeout: 8000 });
      const rows = await page.evaluate(() => [...document.querySelectorAll('#tsk-groups .tsk-row')].map((r) => ({
        n: Number(r.querySelector('.n').textContent.slice(1)),
        checks: [...r.querySelectorAll('.tsk-checks')].map((e) => e.textContent),
      })));
      const row = (n) => rows.find((r) => r.n === n) || { checks: ['(no row)'] };
      chk(JSON.stringify(row(1).checks) === JSON.stringify(['1 of 3 checks reported met, 1 reported not met']), `${tag} the row counts the reports`, JSON.stringify(row(1).checks));
      chk(row(2).checks.length === 0 && rows.some((r) => r.n === 2), `${tag} a row with checks but no reports says nothing of them`, JSON.stringify(row(2).checks));
      // kosmos#9803: a report made before its file was replaced is counted apart, never as met.
      chk(JSON.stringify(row(6).checks) === JSON.stringify(['0 of 1 check reported met, 1 reported before a file was replaced']), `${tag} the row counts a report made before its file was replaced apart (#9803)`, JSON.stringify(row(6).checks));
      if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, `checkresults-tasks-${theme}-${width}.png`), fullPage: true }); }

      /* The task's own page. */
      await openTask(page, 1);
      await page.waitForFunction(() => !document.getElementById('tk-donewhen-row').hidden, null, { timeout: 8000 }).catch(() => {});
      const one = await page.evaluate(() => {
        const rowEl = document.getElementById('tk-donewhen-row');
        const list = document.getElementById('tk-donewhen');
        const box = rowEl.getBoundingClientRect();
        return {
          hidden: rowEl.hidden, visible: box.height > 0, label: document.getElementById('tk-donewhen-label').textContent,
          items: [...list.querySelectorAll(':scope > li')].map((li) => ({ check: li.firstChild ? li.firstChild.textContent : '', says: (li.querySelector('.why') || {}).textContent || '' })),
          markup: list.querySelectorAll('b').length,
          right: box.right, vw: window.innerWidth,
        };
      });
      chk(!one.hidden && one.visible && one.label === 'Done when', `${tag} the task page shows its checks, under Done when`, one.label);
      chk(JSON.stringify(one.items) === JSON.stringify([
        { check: 'the notes build', says: 'Ada says met: yarn docs built with no warnings' },
        { check: 'they are on the page', says: 'Ada says not met: the page shows <b>old</b> notes still' },
        { check: 'the person has read them', says: 'Not reported yet' },
      ]), `${tag} each check with what the agent says, by name`, JSON.stringify(one.items));
      chk(one.markup === 0, `${tag} an agent's words paint as text, never as markup`, String(one.markup));
      chk(one.right <= one.vw + 1, `${tag} the checks stay inside the window`, one.right + ' > ' + one.vw);
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `checkresults-task-${theme}-${width}.png`), fullPage: true });

      /* kosmos#9803: the task page says the report came before the file was replaced. */
      await openTask(page, 6);
      await page.waitForFunction(() => !document.getElementById('tk-donewhen-row').hidden, null, { timeout: 8000 }).catch(() => {});
      const six = await page.evaluate(() => [...document.querySelectorAll('#tk-donewhen > li')].map((li) => (li.querySelector('.why') || {}).textContent || ''));
      chk(JSON.stringify(six) === JSON.stringify(['Ada says met: read it through (reported before report.md was replaced, so not counted until it is reported again)']),
        `${tag} the task page says the report came before the file was replaced (#9803)`, JSON.stringify(six));

      /* kosmos#10697: the check's file, and the earlier built note. Task 6, still open here (a check reported without a
         file, built twice but only the second mark with a note), is the control: no card and no earlier-notes row. */
      const noCard = await page.evaluate(() => ({ cards: document.querySelectorAll('#tk-donewhen .tk-checkfile').length,
        notesHidden: document.getElementById('tk-builtnotes-row').hidden }));
      chk(noCard.cards === 0 && noCard.notesHidden === true, `${tag} a check without a file shows no card, and a task with one built note has no earlier notes (#10697)`, JSON.stringify(noCard));
      await openTask(page, 7);
      await page.waitForFunction(() => !document.getElementById('tk-builtnotes-row').hidden, null, { timeout: 8000 }).catch(() => {});
      const seven = await page.evaluate(() => {
        const lis = [...document.querySelectorAll('#tk-donewhen > li')];
        const card = lis[0] && lis[0].querySelector('.tk-checkfile a.att');
        const box = card ? card.getBoundingClientRect() : null;
        return {
          says: lis.map((li) => (li.querySelector('.why') || {}).textContent || ''),
          cards: lis.map((li) => li.querySelectorAll('.tk-checkfile a.att').length),
          href: card ? card.getAttribute('href') : null, download: card ? card.getAttribute('download') : null,
          name: card ? (card.querySelector('.att-name') || {}).textContent : null, shown: !!box && box.height > 0 && box.width > 0,
          right: box ? box.right : 0, vw: window.innerWidth,
          notesHidden: document.getElementById('tk-builtnotes-row').hidden,
          notes: [...document.querySelectorAll('#tk-builtnotes > li')].map((li) => li.textContent),
          state: document.getElementById('tk-state').textContent,
        };
      });
      chk(JSON.stringify(seven.says) === JSON.stringify(['Ada says met: opened it at 390 wide', 'Ada says met: read it aloud']), `${tag} task 7's reports read as before (#10697)`, JSON.stringify(seven.says));
      chk(JSON.stringify(seven.cards) === JSON.stringify([1, 0]), `${tag} only the check with a file shows a card (#10697)`, JSON.stringify(seven.cards));
      chk(/^\/api\/attachment\/[0-9a-f]{24}$/.test(String(seven.href)) && seven.download === 'phone <fit>.png' && seven.name === 'phone <fit>.png' && seven.shown,
        `${tag} the card names the file, as text, and links its stored copy (#10697)`, JSON.stringify([seven.href, seven.download, seven.name, seven.shown]));
      chk(seven.right <= seven.vw + 1, `${tag} the card stays inside the window (#10697)`, seven.right + ' > ' + seven.vw);
      const dl = seven.href ? await page.evaluate(async (u) => { const r = await fetch(u); return { status: r.status, size: (await r.arrayBuffer()).byteLength }; }, seven.href) : null;
      chk(dl && dl.status === 200 && dl.size === 70, `${tag} the card's link serves the stored bytes (#10697)`, JSON.stringify(dl));
      chk(seven.notesHidden === false && seven.notes.length === 1 && /^.+, by Ada/.test(seven.notes[0]) && seven.notes[0].endsWith('first pass: the header wraps'),
        `${tag} the earlier built note is listed, with who wrote it (#10697)`, JSON.stringify(seven.notes));
      chk(seven.state.endsWith(': second pass: the header fits') && !seven.notes.join(' ').includes('second pass'),
        `${tag} the current note is in the state line only, never twice (#10697)`, JSON.stringify(seven.state));
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `checkresults-builtnotes-${theme}-${width}.png`), fullPage: true });
      if (seven.href) {
        await page.click('#tk-donewhen .tk-checkfile a.att');
        const pv = await page.waitForSelector('#pv-preview', { timeout: 8000 }).then(() => true).catch(() => false);
        chk(pv, `${tag} a click on the check's file opens the full-page preview, as a message's file does (#10697)`);
        if (pv) { await page.keyboard.press('Escape'); await page.waitForSelector('#pv-preview', { state: 'detached', timeout: 8000 }).catch(() => {}); }
      }

      /* #8668: the moved-to link on the reporting task, and its list on the task it went to. */
      await openTask(page, 4);
      await page.waitForFunction(() => !document.getElementById('tk-donewhen-row').hidden, null, { timeout: 8000 }).catch(() => {});
      const src = await page.evaluate(() => {
        const why = document.querySelector('#tk-donewhen > li .why');
        const b = why && why.querySelector('button.linkish');
        return { says: why ? why.textContent : '', link: b ? b.dataset.sub : null, linkText: b ? b.textContent : null,
          /* What could cut the words: a height cap, hidden overflow or a line clamp on the line or the list around it. */
          clipped: why ? [why, why.closest('li'), why.closest('ol')].filter(Boolean).map((el) => getComputedStyle(el))
            .filter((cs) => cs.maxHeight !== 'none' || cs.overflowY === 'hidden' || cs.textOverflow === 'ellipsis'
              || (cs.webkitLineClamp && cs.webkitLineClamp !== 'none')).length : 'no line',
          hereHidden: document.getElementById('tk-movedhere').hidden };
      });
      const LONGT = 'no Windows box here; ' + 'checked the Mac build, the Linux build and the served pointer by hand. '.repeat(6);
      chk(LONGT.trim().length >= 400, `${tag} the fixture's report is at least 400 characters`, String(LONGT.trim().length));
      chk(src.says === 'Ada says not met: ' + LONGT.trim() + ' Moved to task 5', `${tag} the long report shows whole, then where it moved`, src.says.slice(-60));
      chk(src.clipped === 0, `${tag} nothing on the line or its list can cut the long report (no height cap, hidden overflow or clamp)`, String(src.clipped));
      chk(src.link === '5' && src.linkText === 'task 5', `${tag} the moved-to words are a link to task 5`, JSON.stringify([src.link, src.linkText]));
      chk(src.hereHidden === true, `${tag} the reporting task lists nothing moved here`);
      await page.click('#tk-donewhen > li .why button.linkish');
      await page.waitForFunction(() => TK_OPEN === 5, null, { timeout: 8000 }).catch(() => {});
      const dst = await page.evaluate(() => ({ open: TK_OPEN, row: document.getElementById('tk-donewhen-row').hidden,
        head: document.getElementById('tk-movedhere-head').hidden,
        label: document.getElementById('tk-donewhen-label').textContent, ownHidden: document.getElementById('tk-donewhen').hidden,
        items: [...document.querySelectorAll('#tk-movedhere > li')].map((li) => li.textContent),
        link: (document.querySelector('#tk-movedhere > li button.linkish') || {}).dataset || {},
        own: document.querySelectorAll('#tk-donewhen > li').length }));
      chk(dst.open === 5, `${tag} the link opens task 5`, String(dst.open));
      chk(dst.row === false && dst.label === 'Moved here from other tasks' && dst.head === true && dst.ownHidden === true,
        `${tag} task 5, with no checks of its own, shows the moved-here list under its own label (never an empty Done when)`, JSON.stringify([dst.row, dst.label, dst.head, dst.ownHidden]));
      chk(JSON.stringify(dst.items) === JSON.stringify(['Check 1 of task 4, reported not met there: it works on Windows']) && dst.link.sub === '4' && dst.own === 0,
        `${tag} it names the check and links back to task 4`, JSON.stringify(dst));
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `checkresults-movedhere-${theme}-${width}.png`), fullPage: true });

      await openTask(page, 3);
      const none = await page.evaluate(() => ({ label: document.getElementById('tk-donewhen-label').textContent, hidden: document.getElementById('tk-donewhen-row').hidden, items: document.querySelectorAll('#tk-donewhen > li').length, here: document.getElementById('tk-movedhere').hidden }));
      chk(none.hidden === true && none.here === true, `${tag} a task with no checks has no Done when row (control: the list above did paint)`, JSON.stringify(none));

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
