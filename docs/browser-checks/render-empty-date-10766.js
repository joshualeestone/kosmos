// Browser-check-surface: tk-due tk-hold-at dt-box dt-empty msg-av youInitial
'use strict';

/**
 * kosmos#10766: WebKit (the Mac app, Safari) draws an EMPTY date field as today's date, so a task page showed every task
 * with no due date as due today. An empty one now reads "No date" until it is focused, and says so to a screen reader.
 * kosmos#10767: the person's own messages carry their initial when they gave a name and no photo, as the header does,
 * instead of an empty black circle.
 *
 * Runs in Chromium and WebKit, light and dark: the first defect is drawn by one engine only, so the date is judged by
 * what is PAINTED (the field's own text must not be), not by the field's value, which was empty all along.
 * CONTROL: the same read with .dt-empty taken off the field must see its text painted, or the read proves nothing.
 *
 *   NODE_PATH="$HOME/work/pw-runtime/node_modules" HEADED=0 node docs/browser-checks/render-empty-date-10766.js
 */
require('./lib-sandbox-home.js'); // #3675: never read the host Mac's real accounts
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const mk = (n) => fs.mkdtempSync(path.join(os.tmpdir(), 'aw-emptydate-' + n + '-'));
const SANDBOX = mk('data');
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
process.env.AGENT_WORKFORCE_WORKERS = mk('workers');
process.env.AGENT_WORKFORCE_PROJECTS = mk('projects');
process.env.AGENT_WORKFORCE_LAUNCH = mk('launch');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_CONFIG_ROOT = mk('config');
process.env.AGENT_WORKFORCE_TMUX_BIN = '/bin/echo';
const SANDBOXES = [SANDBOX, process.env.AGENT_WORKFORCE_WORKERS, process.env.AGENT_WORKFORCE_PROJECTS,
  process.env.AGENT_WORKFORCE_LAUNCH, process.env.AGENT_WORKFORCE_CONFIG_ROOT];

const { chromium, webkit } = require('playwright');
const { pastFirstRun } = require('./lib-past-firstrun.js');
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
  fleet.install([fleet.agent('ada', { state: 'idle', displayName: 'Ada', role: 'a planner' })]);
  const p = projects.create({ name: 'Bakery' });
  projects.addAgent(p.id, 'ada', null);
  tasks.create(p.id, { sentence: 'Write the price list', who: 'ada' });
  const server = await srv.start(0);
  const URL = 'http://127.0.0.1:' + server.address().port;
  try {
    for (const [engineName, engine] of [['chromium', chromium], ['webkit', webkit]]) {
      const browser = await engine.launch({ headless: process.env.HEADED === '0' });
      try {
        for (const theme of ['light', 'dark']) {
          const tag = `[${engineName} ${theme}] `;
          const page = await (await browser.newContext({ viewport: { width: 1360, height: 1000 }, colorScheme: theme })).newPage();
          const errs = [];
          page.on('pageerror', (e) => errs.push(e.message));
          await page.goto(URL, { waitUntil: 'load' });
          await page.waitForFunction(() => typeof tskGoToProject === 'function');
          await pastFirstRun(page);
          await page.evaluate(async (pid) => { if (await tskGoToProject(pid)) openTaskPage(1); }, p.id);
          await page.waitForSelector('#pj-task-view:not([hidden]) #tk-due', { state: 'visible', timeout: 8000 });

          /* How much the field's own text paints: the darkest-to-lightest spread inside the box, left of the words
             "No date" and clear of the border. Blank ground is flat; a date or mm/dd/yyyy there is not. */
          const ink = async (sel) => {
            const b = await page.locator(sel).boundingBox();
            const words = await page.evaluate((s) => {
              const box = document.querySelector(s).parentElement, on = getComputedStyle(box, '::after').content;
              if (!on || on === 'none' || on === 'normal') return 0;
              const c = document.createElement('canvas').getContext('2d'); c.font = getComputedStyle(box).font;
              return c.measureText(box.dataset.none).width + 12;
            }, sel);
            const clip = { x: b.x + 4, y: b.y + 4, width: Math.max(8, b.width - 8 - words), height: b.height - 8 };
            const png = (await page.screenshot({ clip })).toString('base64');
            return page.evaluate(async (d) => {
              const i = new Image(); i.src = 'data:image/png;base64,' + d; await i.decode();
              const c = document.createElement('canvas'); c.width = i.width; c.height = i.height;
              const x = c.getContext('2d'); x.drawImage(i, 0, 0);
              const a = x.getImageData(0, 0, c.width, c.height).data; let lo = 255, hi = 0;
              for (let k = 0; k < a.length; k += 4) { const v = (a[k] + a[k + 1] + a[k + 2]) / 3; if (v < lo) lo = v; if (v > hi) hi = v; }
              return Math.round(hi - lo);
            }, png);
          };
          const state = (sel) => page.evaluate((s) => {
            const el = document.querySelector(s);
            return { value: el.value, label: el.getAttribute('aria-label'), words: getComputedStyle(el.parentElement, '::after').content };
          }, sel);

          /* Linux's WebKit (CI) has no date field of its own: it draws a narrow plain text box, narrower than the words, so
             what is painted there and how wide it is says nothing about the Mac's, the one at issue. Its words and its
             names are still checked; the paint and the width only where the engine draws a real date field. */
          const draws = engineName === 'chromium' || process.platform === 'darwin';
          if (!draws) console.log('SKIP  ' + tag + 'what the empty fields paint and how wide they are: this WebKit draws no date field');
          let s = await state('#tk-due');
          chk(s.value === '' && s.words === '"No date"' && /no date$/.test(s.label), tag + 'a task with no due date says "No date"', JSON.stringify(s));
          const blank = await ink('#tk-due');
          if (draws) chk(blank < 12, tag + 'and the field paints no date of its own', 'spread ' + blank);
          const control = await page.evaluate(() => { document.getElementById('tk-due').classList.remove('dt-empty'); return true; }) && await ink('#tk-due');
          if (draws) chk(control > 60, tag + 'CONTROL: without .dt-empty the same read sees the field\'s own text', 'spread ' + control);
          await page.evaluate(() => dtEmptyPaint(document.getElementById('tk-due')));

          await page.focus('#tk-due');
          s = await state('#tk-due');
          chk(s.words === 'none' || s.words === 'normal', tag + 'focused, the words make way for the browser\'s own field', s.words);
          /* A date picked is saved and drawn as a date; cleared, the words come back. */
          const saved = page.waitForResponse((r) => /\/task\/1\/due$/.test(r.url()));
          await page.fill('#tk-due', '2031-05-06');
          await saved;
          await page.evaluate(() => document.activeElement.blur());
          s = await state('#tk-due');
          chk(s.value === '2031-05-06' && (s.words === 'none' || s.words === 'normal') && !/no date/.test(s.label), tag + 'a set date shows as a date', JSON.stringify(s));
          const set = await ink('#tk-due');
          chk(set > 60, tag + 'and is painted', 'spread ' + set);
          const ink2 = await page.evaluate(() => { const d = document.getElementById('tk-due'); return [getComputedStyle(d).color, getComputedStyle(d.closest('.tmeta')).color]; });
          chk(ink2[0] === ink2[1], tag + 'in its row\'s full text colour, not the quiet label\'s', ink2.join(' / '));
          tasks.setDue(p.id, 1, '');
          await page.evaluate(async () => { await pjReload(); });
          await page.waitForFunction(() => document.getElementById('tk-due').value === '', null, { timeout: 8000 });
          s = await state('#tk-due');
          chk(s.words === '"No date"' && /no date$/.test(s.label), tag + 'cleared, it says "No date" again', JSON.stringify(s));

          /* Half typed: it stays through the page's own repaint of this task, and is never called "No date". */
          if (engineName === 'chromium') {
            await page.focus('#tk-due');
            await page.keyboard.type('0506');
            await page.evaluate(async () => { document.activeElement.blur(); await pjReload(); });
            s = await state('#tk-due');
            chk(s.words === '"Not finished"' && /not finished$/.test(s.label), tag + 'a half-typed due date reads "Not finished", after a repaint too', JSON.stringify(s));
            await page.evaluate(() => { const d = document.getElementById('tk-due'); d.value = ''; dtEmptyPaint(d); });
          }

          /* The hold's date and time, the page's only other optional date: empty until somebody picks one. */
          await page.click('#tk-hold');
          await page.waitForSelector('#tk-hold-for-row:not([hidden])', { timeout: 8000 });
          await page.selectOption('#tk-hold-for', 'at');
          await page.waitForSelector('#tk-hold-at', { state: 'visible' });
          s = await state('#tk-hold-at');
          chk(s.value === '' && s.words === '"No date yet"' && /no date yet$/.test(s.label), tag + 'a hold with no time picked says "No date yet"', JSON.stringify(s));
          const h = await ink('#tk-hold-at');
          if (draws) chk(h < 12, tag + 'and paints no time of its own', 'spread ' + h);
          /* A date half filled in: the words say so, never "No date", and never a time the engine made up. */
          if (engineName === 'chromium') {
            await page.focus('#tk-hold-at');
            await page.keyboard.type('05062031');
            await page.evaluate(() => document.activeElement.blur());
            s = await state('#tk-hold-at');
            chk(s.value === '' && s.words === '"Not finished"' && /not finished$/.test(s.label), tag + 'a date with no time reads "Not finished"', JSON.stringify(s));
          }
          /* On the narrowest phone, the field stays inside its row. */
          await page.setViewportSize({ width: 320, height: 800 });
          const fit = await page.evaluate(() => { const f = document.getElementById('tk-hold-at').getBoundingClientRect(), w = document.getElementById('tk-hold-for-when').getBoundingClientRect(); return [Math.round(f.left), Math.round(f.right), Math.round(w.left), Math.round(w.right)]; });
          chk(fit[0] >= fit[2] - 1 && fit[1] <= fit[3] + 1 && (!draws || fit[1] - fit[0] > 60), tag + 'at 320px the hold\'s field stays inside its row', fit.join(' '));
          await page.setViewportSize({ width: 1360, height: 1000 });
          await page.selectOption('#tk-hold-for', '');
          const gone = await page.evaluate(() => getComputedStyle(document.getElementById('tk-hold-at').parentElement, '::after').content);
          const boxed = await page.evaluate(() => document.getElementById('tk-hold-at').parentElement.getClientRects().length);
          chk((gone === 'none' || gone === 'normal') && boxed === 0, tag + 'and the words and their box go when the field is hidden', gone + ' ' + boxed);
          tasks.setOnHold(p.id, 1, false, { viaScreen: true });

          /* kosmos#10767, through the page's own row makers: the room and a direct message, sent and still sending. */
          const faces = await page.evaluate((pid) => {
            const was = [YOU_NAME, YOU_PIC];
            const host = document.createElement('div'); document.body.appendChild(host);
            const at = new Date().toISOString();
            const draw = () => {
              host.innerHTML = [pjRoomRow({ id: 'm1', kind: 'post', operator: true, from: 'you', text: 'hi', at }, PROJECTS.find((x) => x.id === pid), false),
                pjRoomPendingRow({ text: 'hi', at: Date.now() }, PROJECTS.find((x) => x.id === pid)),
                dmRow({ id: 'm2', text: 'hi', at }, 'Ada'), dmPendingRow({ text: 'hi', at: Date.now() }, 'Ada')].join('');
              return [...host.querySelectorAll('.msg-av')].map((e) => {
                const lum = (c) => { const [r, g, b] = c.match(/[\d.]+/g).map((n) => { const v = n / 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; };
                const cs = getComputedStyle(e), m = cs.backgroundColor.match(/[\d.]+/g).map(Number), al = m.length > 3 ? m[3] : 1;
                const ground = getComputedStyle(document.body).backgroundColor.match(/[\d.]+/g).map(Number);
                const bg = 'rgb(' + [0, 1, 2].map((i) => m[i] * al + ground[i] * (1 - al)).join(',') + ')';
                const a = lum(cs.color), b = lum(bg);
                return { t: e.textContent, mine: e.classList.contains('mine'), img: !!e.querySelector('img'), ratio: Math.round((Math.max(a, b) + .05) / (Math.min(a, b) + .05) * 10) / 10 };
              });
            };
            YOU_PIC = false; YOU_NAME = 'Sam Baker'; const named = draw(), want = initials('Sam Baker');
            YOU_NAME = ''; const unnamed = draw();
            YOU_NAME = 'Sam Baker'; YOU_PIC = true; const photo = draw();
            [YOU_NAME, YOU_PIC] = was; host.remove();
            return { named, unnamed, photo, want };
          }, p.id);
          chk(faces.named.length === 4 && faces.named.every((f) => f.mine && f.t === faces.want && f.ratio >= 4.5), tag + 'a name and no photo: your initial, readable, on all four rows', JSON.stringify(faces.named));
          chk(faces.unnamed.length === 4 && faces.unnamed.every((f) => f.mine && f.t === ''), tag + 'no name: the plain disc, no invented letter', JSON.stringify(faces.unnamed));
          chk(faces.photo.length === 4 && faces.photo.every((f) => f.img && f.t === ''), tag + 'a photo: the photo alone', JSON.stringify(faces.photo));
          chk(errs.length === 0, tag + 'no page errors', errs.join(' | ').slice(0, 300));
          await page.context().close();
        }
      } finally { await browser.close(); }
    }
  } finally {
    server.close();
    for (const d of SANDBOXES) fs.rmSync(d, { recursive: true, force: true });
  }
  console.log(fail.length ? `\n${fail.length} FAILED` : '\nall passed');
  process.exit(fail.length ? 1 : 0);
})().catch((e) => { console.error('FAIL  render-empty-date-10766: ' + (e && e.stack ? e.stack : e)); process.exit(1); });
