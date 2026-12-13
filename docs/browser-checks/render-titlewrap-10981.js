// Browser-check-surface: pjtitle tk-title pj-one-name openTaskPage
'use strict';
/**
 * A long unbroken title on the task page, and a long unbroken project name on the project page (kosmos#10981).
 *
 * What this pins, and why each line can fail:
 *  - W1 a task titled "Monday " plus one 168-character word: the heading wraps it, its content fits its box, and the
 *    page does not scroll sideways,
 *  - W2 CONTROL a project named with one long word (57 characters; names stop at 60): its heading already had its
 *    own rule (one line with an ellipsis on a computer, clamped to two lines on a phone), and the new rule leaves that as it was:
 *    no sideways scroll, inside the window,
 *  - W3 CONTROL an ordinary title that wraps (at 390) breaks only at spaces: no line starts inside a word (only the
 *    390 arm must wrap it; at 1400 it may fit one line, depending on the font),
 *  - W4 light 1400 and dark 390, no page errors,
 *  - W5 the wrapped task heading's line spacing is at least 1.15 times its text size (on main before the #10981
 *    follow-up: 20 px under 22 px text, 0.91, lines set tight).
 * W1 needs three lines or more: on main the word already drops to a second line at the space, and overflows there.
 * Chromium only, default layout and look (overflow-wrap: anywhere is used widely in the page already).
 * On main W1 scrolls the page sideways (332 px at 1400 wide, 1342 px at 390, measured for #10981).
 *
 * Not part of `npm test` -- it needs a browser. See README.md in this directory.
 *
 *   HEADED=0 node docs/browser-checks/render-titlewrap-10981.js
 */
require('./lib-sandbox-home.js'); // #3675: never read the host Mac's real accounts
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-titlewrap-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
process.env.AGENT_WORKFORCE_WORKERS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-titlewrap-workers-'));
process.env.AGENT_WORKFORCE_PROJECTS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-titlewrap-projects-'));
process.env.AGENT_WORKFORCE_LAUNCH = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-titlewrap-launch-'));
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_CONFIG_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-titlewrap-config-'));
process.env.AGENT_WORKFORCE_TMUX_BIN = '/bin/echo';
const SANDBOXES = [SANDBOX, process.env.AGENT_WORKFORCE_WORKERS, process.env.AGENT_WORKFORCE_PROJECTS,
  process.env.AGENT_WORKFORCE_LAUNCH, process.env.AGENT_WORKFORCE_CONFIG_ROOT];

const { chromium } = require('playwright');
const { pastFirstRun } = require('./lib-past-firstrun.js');   // kosmos#9519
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
  const LONG = 'reportsweeklyfeedlink'.repeat(8);
  const pj = projects.create({ name: 'Weekly reports' });
  projects.addAgent(pj.id, 'ada', null);
  tasks.create(pj.id, { sentence: 'Monday ' + LONG, who: 'ada' });
  tasks.create(pj.id, { sentence: 'Send the weekly report to the whole team before Friday', who: 'ada' });
  const pj2 = projects.create({ name: 'Catalogue' + 'springsummerautumnwinter'.repeat(2) });
  projects.addAgent(pj2.id, 'ada', null);
  require('../../engine/store').writeSettings({ tasksTabShown: true });

  const server = await srv.start(0);
  const URL = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ headless: process.env.HEADED === '0' });
  const heading = (page, id) => page.evaluate((hid) => {
    const h = document.getElementById(hid);
    const r = h.getBoundingClientRect();
    const lines = Math.round(r.height / parseFloat(getComputedStyle(h).lineHeight || '0') || 0);
    const cs = getComputedStyle(h);
    return { text: h.textContent.trim().slice(0, 20), own: h.scrollWidth - h.clientWidth, right: Math.round(r.right), lines,
      lh: parseFloat(cs.lineHeight) || 0, fs: parseFloat(cs.fontSize) || 0,
      page: document.documentElement.scrollWidth - innerWidth, vw: innerWidth };
  }, id);
  const shots = process.env.SHOTS || '';
  try {
    for (const [theme, width] of [['light', 1400], ['dark', 390]]) {
      const tag = `[${theme} ${width}]`;
      const page = await browser.newPage({ viewport: { width, height: 1000 }, colorScheme: theme });
      const errs = [];
      page.on('pageerror', (e) => errs.push(e.message));
      await page.goto(URL, { waitUntil: 'networkidle' });
      await pastFirstRun(page);

      await page.evaluate(async (pid) => { if (await tskGoToProject(pid)) openTaskPage(1); }, pj.id);
      await page.waitForFunction(() => typeof TK_OPEN !== 'undefined' && TK_OPEN === 1 && /reportsweekly/.test(document.getElementById('tk-title').textContent), null, { timeout: 6000 }).catch(() => {});
      await page.waitForTimeout(200);
      const t1 = await heading(page, 'tk-title');
      chk(/^Monday report/.test(t1.text) && t1.lines >= 3 && t1.own <= 0 && t1.right <= t1.vw && t1.page <= 0, `${tag} W1 a long unbroken task title wraps in its heading; no sideways scroll`, JSON.stringify(t1));
      // W5 (the #10981 follow-up): the wrapped lines do not sit tight. The heading's line spacing is at least 1.15 times
      // its text size, as #3438 gave the project name (on main: 20 px under 22 px text, 0.91).
      chk(t1.lines >= 3 && t1.fs > 0 && t1.lh >= 1.15 * t1.fs, `${tag} W5 the wrapped task heading's line spacing is at least 1.15 times its text size`, JSON.stringify({ lh: t1.lh, fs: t1.fs, ratio: +(t1.lh / t1.fs).toFixed(2) }));
      if (shots) await page.screenshot({ path: path.join(shots, `titlewrap-${theme}-${width}-task.png`), fullPage: false });

      await page.evaluate(async (pid) => { if (await tskGoToProject(pid)) openTaskPage(2); }, pj.id);
      await page.waitForFunction(() => TK_OPEN === 2 && document.getElementById('tk-title').textContent.trim() === 'Send the weekly report to the whole team before Friday', null, { timeout: 6000 }).catch(() => {});
      await page.waitForTimeout(200);
      const t2 = await heading(page, 'tk-title');
      // Where each character lands: a line that starts with a letter whose neighbour before it is a letter too is a
      // word broken in two.
      const cut = await page.evaluate(() => {
        const h = document.getElementById('tk-title');
        const w = document.createTreeWalker(h, NodeFilter.SHOW_TEXT);
        let tops = [], text = '';
        for (let n = w.nextNode(); n; n = w.nextNode()) {
          for (let i = 0; i < n.data.length; i++) {
            const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + 1);
            const b = r.getClientRects()[0]; tops.push(b ? Math.round(b.top) : null); text += n.data[i];
          }
        }
        // Compared with the last character that had a box: the space at a line's end may have none in some builds, and
        // a break there must still count (as a clean one).
        let broken = 0, breaks = 0, last = -1;
        for (let i = 0; i < text.length; i++) {
          if (tops[i] === null) continue;
          if (last >= 0 && tops[i] > tops[last]) {
            breaks++;
            if (i === last + 1 && /\S/.test(text[i]) && /\S/.test(text[last])) broken++;
          }
          last = i;
        }
        return { breaks, broken };
      });
      const wantsWrap = width < 1000;
      chk(t2.text.startsWith('Send the weekly') && cut.broken === 0 && (!wantsWrap || cut.breaks >= 1) && t2.own <= 0, `${tag} W3 CONTROL an ordinary title ${wantsWrap ? 'wraps, but ' : ''}breaks no word`, JSON.stringify({ ...t2, ...cut }));

      await page.evaluate(async (pid) => { await tskGoToProject(pid); }, pj2.id);
      await page.waitForFunction(() => /springsummer/.test((document.getElementById('pj-one-name') || {}).textContent || ''), null, { timeout: 6000 }).catch(() => {});
      await page.waitForTimeout(200);
      const p1 = await heading(page, 'pj-one-name');
      const ell = await page.evaluate(() => getComputedStyle(document.getElementById('pj-one-name')).textOverflow);
      const asBefore = width >= 1000 ? ell === 'ellipsis' && p1.lines === 1 && p1.own > 0 : p1.own <= 0 && p1.lines >= 1 && p1.lines <= 2;  // own > 0: really cut (263 px at 1400)
      chk(/^Catalogue/.test(p1.text) && asBefore && p1.right <= p1.vw && p1.page <= 0, `${tag} W2 CONTROL a long project name keeps its own rule (an ellipsis on a computer, clamped on a phone); no sideways scroll`, JSON.stringify({ ...p1, ell }));

      chk(errs.length === 0, `${tag} W4 no page errors`, JSON.stringify(errs));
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
