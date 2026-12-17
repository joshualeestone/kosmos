// Browser-check-surface: tk-activity tkActRowsHtml paintTaskActivity pjAttachmentCards tkact-files pv-preview tkact-what
'use strict';
/**
 * A picture an agent sends with `kosmos task message --file`, in the task's conversation on its page (kosmos#11297).
 *
 * What this pins, and why each line can fail:
 *  - G1 a message with words and a picture, recorded through the REAL route (POST .../message with `files`, under the
 *    agent's own token, from its Files folder) shows its words and, under them, the picture's card with a thumbnail
 *    that actually loaded (naturalWidth > 0, so the preview route served an image),
 *  - G2 a message of only a file shows the card, never the file's name a second time as words (the page names no agent
 *    writer of a task message today: the row keeps it as `by`, the phrase reads `who`, the same on main),
 *  - G3 a click on the card opens the full-page preview (#pv-preview), as a room post's file does,
 *  - G4 a CONTROL message with no file has no files line,
 *  - G5 light 1400 and dark 390: no sideways scroll, and no page errors. Screenshots go to $SHOTS when it is set.
 *  - G6 (kosmos#11358) a message sent with a line break draws as two lines: its words keep the break and the line is at
 *    least two of its own line heights tall, while the one-line CONTROL message (G4) is one line tall.
 *
 * Not part of `npm test` -- it needs a browser. See README.md in this directory.
 *
 *   node docs/browser-checks/render-taskmsgfile-11297.js            # headed
 *   HEADED=0 node docs/browser-checks/render-taskmsgfile-11297.js   # headless
 */
require('./lib-sandbox-home.js'); // #3675: never read the host Mac's real accounts
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-taskmsgfile-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
process.env.AGENT_WORKFORCE_WORKERS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-taskmsgfile-workers-'));
process.env.AGENT_WORKFORCE_PROJECTS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-taskmsgfile-projects-'));
process.env.AGENT_WORKFORCE_LAUNCH = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-taskmsgfile-launch-'));
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_CONFIG_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-taskmsgfile-config-'));
process.env.AGENT_WORKFORCE_TMUX_BIN = '/bin/echo';
const SANDBOXES = [SANDBOX, process.env.AGENT_WORKFORCE_WORKERS, process.env.AGENT_WORKFORCE_PROJECTS,
  process.env.AGENT_WORKFORCE_LAUNCH, process.env.AGENT_WORKFORCE_CONFIG_ROOT];

const { chromium } = require('playwright');
const { pastFirstRun } = require('./lib-past-firstrun.js'); // kosmos#9519
const fleet = require('../../test-support/fleet');
const srv = require('../../server.js');
const projects = require('../../engine/projects');
const tasks = require('../../engine/tasks');
const dmfiles = require('../../engine/dmfiles');
const sendertoken = require('../../engine/sendertoken');

const fail = [];
function chk(ok, label, extra) {
  console.log((ok ? 'PASS  ' : 'FAIL  ') + label + (extra ? '  ' + extra : ''));
  if (!ok) fail.push(label);
}

// A real 4x4 PNG (red), so the thumbnail is an image a browser can decode.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAAEklEQVR4nGP4z8AARwzEcQAA/eA/wW6P3eIAAAAASUVORK5CYII=', 'base64');

(async () => {
  fleet.install([fleet.agent('ada', { state: 'idle', displayName: 'Ada', role: 'a builder' })]);
  const proj = projects.create({ name: 'Hinge fix' });
  projects.addAgent(proj.id, 'ada', null);
  tasks.create(proj.id, { sentence: 'Fix the cracked hinge', who: 'ada' });   // 1: words and a picture, then a file alone
  tasks.create(proj.id, { sentence: 'Order the screws', who: 'ada' });       // 2: the CONTROL, words only
  require('../../engine/store').writeSettings({ tasksTabShown: true });
  const FILES = dmfiles.filesDir('ada');
  fs.mkdirSync(FILES, { recursive: true });
  fs.writeFileSync(path.join(FILES, 'hinge.png'), PNG);
  fs.writeFileSync(path.join(FILES, 'after.png'), PNG);
  const TOKEN = sendertoken.mint('ada').token;

  const server = await srv.start(0);
  const URL = 'http://127.0.0.1:' + server.address().port;
  const say = (n, body) => fetch(URL + '/api/project/' + encodeURIComponent(proj.id) + '/task/' + n + '/message', {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-kosmos-agent-token': TOKEN },
    body: JSON.stringify({ from_pane: '', ...body }),
  }).then(async (r) => ({ status: r.status, json: await r.json().catch(() => null) }));
  const first = await say(1, { text: 'the cracked hinge', files: [path.join(FILES, 'hinge.png')] });
  chk(first.status === 200 && first.json && Array.isArray(first.json.attached), 'G1 CONTROL: the route recorded the message with its file', JSON.stringify(first));
  const second = await say(1, { text: '', files: [path.join(FILES, 'after.png')] });
  chk(second.status === 200, 'G2 CONTROL: the route recorded a message of only a file', JSON.stringify(second));
  const plain = await say(2, { text: 'two boxes of screws' });
  chk(plain.status === 200, 'G4 CONTROL: the route recorded the words-only message', JSON.stringify(plain));
  const twoLines = await say(2, { text: 'first the screws\nthen the hinge' });
  chk(twoLines.status === 200, 'G6 CONTROL: the route recorded the two-line message', JSON.stringify(twoLines));

  const browser = await chromium.launch({ headless: process.env.HEADED === '0' });
  const openTask = async (page, n) => {
    await page.evaluate(async ([pid, num]) => { if (await tskGoToProject(pid)) openTaskPage(num); }, [proj.id, n]);
    await page.waitForFunction(() => { const h = document.getElementById('tk-activity'); return h && h.children.length > 0 && !/^\s*$/.test(h.textContent); }, null, { timeout: 6000 }).catch(() => {});
    await page.waitForTimeout(300);
  };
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
      await page.waitForFunction(() => [...document.querySelectorAll('#tk-activity .tkact-files img')].every((i) => i.complete), null, { timeout: 6000 }).catch(() => {});
      const rows = await page.evaluate(() => [...document.querySelectorAll('#tk-activity .tkact')].map((r) => ({
        words: (r.querySelector('.tkact-what') || {}).textContent || '',
        cards: [...r.querySelectorAll('.tkact-files a.att')].map((a) => ({ name: (a.querySelector('.att-name') || {}).textContent, img: a.querySelector('img') ? a.querySelector('img').naturalWidth : -1 })),
      })));
      const withPic = rows.find((r) => r.words === 'the cracked hinge');
      chk(!!withPic && withPic.cards.length === 1 && withPic.cards[0].name === 'hinge.png' && withPic.cards[0].img > 0,
        `${tag} G1 the words, and the picture's card with a thumbnail that loaded`, JSON.stringify(rows));
      const onlyFile = rows.find((r) => r.cards.length && r.cards[0].name === 'after.png');
      chk(!!onlyFile && onlyFile.words === '' && onlyFile.cards[0].img > 0, `${tag} G2 a file alone: the card, the name not said twice as words`, JSON.stringify(onlyFile));
      if (shots) await page.screenshot({ path: path.join(shots, `taskmsgfile-${theme}-${width}.png`), fullPage: false });
      const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      chk(wide <= 0, `${tag} G5 no sideways scroll`, String(wide));

      await page.click('#tk-activity .tkact-files a.att');
      const opened = await page.waitForSelector('#pv-preview', { timeout: 4000 }).then(() => true).catch(() => false);
      chk(opened, `${tag} G3 a click on the card opens the full-page preview`);
      if (shots && opened) await page.screenshot({ path: path.join(shots, `taskmsgfile-preview-${theme}-${width}.png`), fullPage: false });
      await page.keyboard.press('Escape');

      await openTask(page, 2);
      const control = await page.evaluate(() => ({ rows: [...document.querySelectorAll('#tk-activity .tkact-what')].map((r) => r.textContent), files: document.querySelectorAll('#tk-activity .tkact-files').length }));
      chk(control.rows.includes('two boxes of screws') && control.files === 0, `${tag} G4 a message with no file has no files line`, JSON.stringify(control));
      const lines = await page.evaluate(() => [...document.querySelectorAll('#tk-activity .tkact-what')].map((el) => {
        const lh = parseFloat(getComputedStyle(el).lineHeight) || parseFloat(getComputedStyle(el).fontSize) * 1.2;
        return { text: el.innerText, lines: Math.round(el.getBoundingClientRect().height / lh) };
      }));
      const two = lines.find((l) => l.text.startsWith('first the screws'));
      const one = lines.find((l) => l.text === 'two boxes of screws');
      chk(!!two && two.text === 'first the screws\nthen the hinge' && two.lines >= 2 && !!one && one.lines === 1,
        `${tag} G6 a line break draws as a second line; the one-line control stays one line`, JSON.stringify({ two, one }));
      chk(errs.length === 0, `${tag} G5 no page errors`, JSON.stringify(errs));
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
