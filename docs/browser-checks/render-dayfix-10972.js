// Browser-check-surface: tk-title-fix tk-title-fix-why tk-title-fix-row tk-repeat-line tk-repeat-msg tkPaintRepeat repeatTitleFix tkRepeatDirty expect_sentence tk-editform
'use strict';
/**
 * A repeating task whose title names another weekday, fixed in one step on the task's page (kosmos#10972).
 *
 * What this pins, and why each line can fail:
 *  - F1 "Monday report" repeating on Fridays: the clash is said on its own line, out of the repeat line and directly
 *    above a button offering "Change the title to “Friday report”"; it is a real button the keyboard reaches,
 *  - F2 pressing it changes the title (the page's head reads "Friday report"), says "Title changed", and the clash and the
 *    button are gone; the task's activity records the edit; the keyboard's place moves to the "Title changed" line,
 *  - F6 a title changed elsewhere since the page painted: pressing the stale button changes nothing (the newer words
 *    stand) and says so,
 *  - F7 choosing another day in the repeat controls, unsaved, hides the button, and so does a half-made change (the time
 *    cleared); the stored rule back shows it,
 *  - F8 the title's own edit form open hides the button; Cancel shows it again,
 *  - F9 a title with a long unbroken run wraps inside the button, which stays inside the window,
 *  - F3 CONTROL "Tuesday and Thursday sync" on Fridays: the clash is said, but there is no button (no single safe edit),
 *  - F4 CONTROL "Friday report" on Fridays: no clash and no button,
 *  - F5 light 1400 and dark 390, no sideways scroll and no page errors. Screenshots go to $SHOTS when it is set.
 *
 * Not part of `npm test` -- it needs a browser. See README.md in this directory.
 *
 *   node docs/browser-checks/render-dayfix-10972.js            # headed
 *   HEADED=0 node docs/browser-checks/render-dayfix-10972.js   # headless
 */
require('./lib-sandbox-home.js'); // #3675: never read the host Mac's real accounts
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-dayfix-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
process.env.AGENT_WORKFORCE_WORKERS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-dayfix-workers-'));
process.env.AGENT_WORKFORCE_PROJECTS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-dayfix-projects-'));
process.env.AGENT_WORKFORCE_LAUNCH = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-dayfix-launch-'));
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_CONFIG_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-dayfix-config-'));
process.env.AGENT_WORKFORCE_TMUX_BIN = '/bin/echo';
const SANDBOXES = [SANDBOX, process.env.AGENT_WORKFORCE_WORKERS, process.env.AGENT_WORKFORCE_PROJECTS,
  process.env.AGENT_WORKFORCE_LAUNCH, process.env.AGENT_WORKFORCE_CONFIG_ROOT];

const { chromium } = require('playwright');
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
  fleet.install([fleet.agent('ada', { state: 'idle', displayName: 'Ada', role: 'a writer' })]);
  const FRI = { every: 'week', day: 5, at: '09:00' };
  const looks = async (page) => page.evaluate(() => {
    const line = document.getElementById('tk-repeat-line');
    const row = document.getElementById('tk-title-fix-row');
    const btn = document.getElementById('tk-title-fix');
    const r = btn.getBoundingClientRect();
    const why = document.getElementById('tk-title-fix-why');
    const wr = why.getBoundingClientRect(); const lr = line.getBoundingClientRect();
    return { title: document.getElementById('tk-title').textContent.trim(), line: line && !line.hidden ? line.textContent : '',
      shown: !row.hidden && r.width > 0 && r.height > 0, text: btn.textContent, msg: document.getElementById('tk-repeat-msg').textContent,
      why: !why.hidden && wr.height > 0 ? why.textContent : '',
      // design review: the clash on its own line, under the repeat line and directly above the button
      order: !why.hidden && !row.hidden ? lr.bottom <= wr.top + 1 && wr.bottom <= r.top + 1 && r.top - wr.bottom < 16 : null };
  });
  require('../../engine/store').writeSettings({ tasksTabShown: true });

  const server = await srv.start(0);
  const URL = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ headless: process.env.HEADED === '0' });
  const clearFirstRun = async (page) => { if (await page.$('#firstrun:not([hidden])')) { await page.keyboard.press('Escape'); await page.waitForTimeout(400); } };
  const shots = process.env.SHOTS || '';
  try {
    for (const [theme, width] of [['light', 1400], ['dark', 390]]) {
      const tag = `[${theme} ${width}]`;
      // A project of its own for each pass, so the first pass's fix does not change the second's starting state.
      const pj = projects.create({ name: 'Weekly reports ' + theme });
      projects.addAgent(pj.id, 'ada', null);
      tasks.create(pj.id, { sentence: 'Monday report', who: 'ada' });
      tasks.setRepeat(pj.id, 1, FRI);
      tasks.create(pj.id, { sentence: 'Tuesday and Thursday sync', who: 'ada' });
      tasks.setRepeat(pj.id, 2, FRI);
      tasks.create(pj.id, { sentence: 'Friday report', who: 'ada' });
      tasks.setRepeat(pj.id, 3, FRI);
      tasks.create(pj.id, { sentence: 'Monday digest', who: 'ada' });
      tasks.setRepeat(pj.id, 4, FRI);
      // F9: a long unbroken run (an address pasted into a title) in the button.
      tasks.create(pj.id, { sentence: 'Monday ' + 'reportsweeklyfeedlink'.repeat(8), who: 'ada' });
      tasks.setRepeat(pj.id, 5, FRI);
      const openTask = async (page, n) => {
        await page.evaluate(async ([pid, num]) => { if (await tskGoToProject(pid)) openTaskPage(num); }, [pj.id, n]);
        await page.waitForFunction((num) => typeof TK_OPEN !== 'undefined' && TK_OPEN === num && !document.getElementById('tk-repeat-line').hidden, n, { timeout: 6000 }).catch(() => {});
        await page.waitForTimeout(200);
      };
      const page = await browser.newPage({ viewport: { width, height: 1000 }, colorScheme: theme });
      const errs = [];
      page.on('pageerror', (e) => errs.push(e.message));
      await page.goto(URL, { waitUntil: 'networkidle' });
      await clearFirstRun(page);

      await openTask(page, 1);
      const before = await looks(page);
      chk(before.why === 'The title says Monday, but it repeats on Fridays.' && !/The title says/.test(before.line) && before.shown && before.text === 'Change the title to “Friday report”',
        `${tag} F1 the clash is said on its own line, not in the repeat line, and the button offers the fixed title`, JSON.stringify(before));
      chk(before.order === true, `${tag} F1 the clash line sits under the repeat line and directly above the button`, JSON.stringify(before));
      const focusable = await page.evaluate(() => { const b = document.getElementById('tk-title-fix'); b.focus(); return document.activeElement === b && b.tagName === 'BUTTON' && !b.disabled; });
      chk(focusable, `${tag} F1 it is a button the keyboard reaches`);
      const wide1 = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      chk(wide1 <= 0, `${tag} F5 no sideways scroll with the button shown`, String(wide1));
      if (shots) await page.screenshot({ path: path.join(shots, `dayfix-${theme}-${width}-before.png`), fullPage: false });
      await page.keyboard.press('Enter');
      await page.waitForFunction(() => document.getElementById('tk-title').textContent.trim() === 'Friday report', null, { timeout: 6000 }).catch(() => {});
      await page.waitForTimeout(300);
      const after = await looks(page);
      chk(after.title === 'Friday report' && !/The title says/.test(after.line) && !after.why && !after.shown && after.msg === 'Title changed',
        `${tag} F2 the title is changed, the clash and the button are gone, and it says so`, JSON.stringify(after));
      const stored = projects.get(pj.id).tasks.find((t) => t.number === 1).sentence;
      chk(stored === 'Friday report', `${tag} F2 the board holds the new title`, stored);
      const act = await page.evaluate(() => document.getElementById('tk-activity').textContent);
      chk(/Friday report/.test(act), `${tag} F2 the task's activity records the edit`, act.slice(0, 200));
      const focusOn = await page.evaluate(() => document.activeElement && document.activeElement.id);
      chk(focusOn === 'tk-repeat-msg', `${tag} F2 the keyboard's place moves to the words that say it changed`, String(focusOn));
      if (shots) await page.screenshot({ path: path.join(shots, `dayfix-${theme}-${width}-after.png`), fullPage: false });

      // F7: an unsaved day in the repeat controls hides the button; the stored day back shows it.
      await openTask(page, 4);
      const shown4 = (await looks(page)).shown;
      await page.selectOption('#tk-repeat-day', 'tue');
      await page.waitForTimeout(150);
      const dirtyLook = await looks(page);
      const dirty = dirtyLook.shown;
      chk(/The title says Monday/.test(dirtyLook.why), `${tag} F7 while the button waits, the clash is still said`, JSON.stringify(dirtyLook));
      // Review 7: a half-made change (the time cleared, which leaves Save disabled) still hides the button.
      await page.fill('#tk-repeat-at', '');
      await page.dispatchEvent('#tk-repeat-at', 'input');
      await page.dispatchEvent('#tk-repeat-at', 'change');
      await page.waitForTimeout(150);
      const half = await page.evaluate(() => ({ shown: !document.getElementById('tk-title-fix-row').hidden, save: document.getElementById('tk-repeat-save').disabled }));
      chk(!half.shown && half.save, `${tag} F7 a half-made change (the time cleared, Save off) still hides the button`, JSON.stringify(half));
      await page.fill('#tk-repeat-at', '09:00');
      await page.dispatchEvent('#tk-repeat-at', 'input');
      await page.dispatchEvent('#tk-repeat-at', 'change');
      await page.selectOption('#tk-repeat-day', 'fri');
      await page.waitForTimeout(150);
      const back = (await looks(page)).shown;
      chk(shown4 && !dirty && back, `${tag} F7 an unsaved day hides the button, the stored day shows it again`, JSON.stringify({ shown4, dirty, back }));
      // F8: the title being edited by hand hides the button (neither overwrites the other); Cancel shows it again.
      await page.click('#tk-edit');
      await page.waitForTimeout(150);
      const editing = (await looks(page)).shown;
      await page.click('#tk-edit-cancel');
      await page.waitForTimeout(150);
      const after8 = (await looks(page)).shown;
      chk(!editing && after8, `${tag} F8 the title's edit form open hides the button; closed, it is back`, JSON.stringify({ editing, after8 }));
      // F6: the title changes elsewhere (an agent's edit) after the page painted; the stale button changes nothing.
      tasks.setText(pj.id, 4, { sentence: 'Monday digest (Q4)' }, { by: null });
      await page.click('#tk-title-fix');
      await page.waitForFunction(() => /the title changed since/.test(document.getElementById('tk-repeat-msg').textContent), null, { timeout: 6000 }).catch(() => {});
      const stale = await looks(page);
      const kept = projects.get(pj.id).tasks.find((t) => t.number === 4).sentence;
      chk(kept === 'Monday digest (Q4)' && /the title changed since/.test(stale.msg), `${tag} F6 a stale fix changes nothing and says so; the newer words stand`, JSON.stringify({ kept, stale }));
      chk(stale.shown && stale.text === 'Change the title to \u201cFriday digest (Q4)\u201d', `${tag} F6 the button now offers the fix for the newer words`, JSON.stringify(stale));

      await openTask(page, 5);
      const long = await looks(page);
      /* The button alone: the page's title heading (#tk-title) overflows with such a title on main too, a separate card
         (kosmos#10981), so the page's scroll width would judge that, not this button. */
      const wide5 = await page.evaluate(() => { const el = document.getElementById('tk-title-fix'); const b = el.getBoundingClientRect(); const box = document.getElementById('tk-repeat-row').closest('section, .card, div').getBoundingClientRect(); return { own: el.scrollWidth - el.clientWidth, btnRight: Math.round(b.right), boxRight: Math.round(box.right), vw: innerWidth }; });
      chk(long.shown && wide5.own <= 0 && wide5.btnRight <= wide5.vw, `${tag} F9 a long unbroken title wraps inside the button (no overflow of its own, inside the window)`, JSON.stringify(wide5));

      await openTask(page, 2);
      const two = await looks(page);
      chk(/The title says Tuesday and Thursday, but it repeats on Fridays\./.test(two.line) && !two.why && !two.shown,
        `${tag} F3 CONTROL two days named: the clash, but no button`, JSON.stringify(two));
      await openTask(page, 3);
      const ok = await looks(page);
      chk(!/The title says/.test(ok.line) && !ok.shown && /Repeats every Friday/.test(ok.line), `${tag} F4 CONTROL the rule's own day: no clash, no button`, JSON.stringify(ok));

      const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      chk(wide <= 0, `${tag} F5 no sideways scroll`, String(wide));
      chk(errs.length === 0, `${tag} F5 no page errors`, JSON.stringify(errs));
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
