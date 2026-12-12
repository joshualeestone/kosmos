// Browser-check-surface: pjWaitingTag msg-closing pj-room pj-room-say pjHeldSayCheck
'use strict';

/**
 * kosmos#10782: the person's post to an agent with a question open is kept and told when it closes. Until then the room
 * says so under the post, and says it when it never reached the agent. Through the page's own room, in Chromium and
 * WebKit, light and dark, at 1280 and 320 px: the line is there, readable, inside its bubble, and gone once told.
 *
 *   NODE_PATH="$HOME/work/pw-runtime/node_modules" HEADED=0 node docs/browser-checks/render-kept-post-10782.js
 */
require('./lib-sandbox-home.js'); // #3675: never read the host Mac's real accounts
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const mk = (n) => fs.mkdtempSync(path.join(os.tmpdir(), 'aw-keptpost-' + n + '-'));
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

const fail = [];
function chk(ok, label, extra) {
  console.log((ok ? 'PASS  ' : 'FAIL  ') + label + (extra ? '  ' + extra : ''));
  if (!ok) fail.push(label);
}

(async () => {
  fleet.install([fleet.agent('ada', { state: 'needs_you', displayName: 'Ada <b>' }), fleet.agent('bea', { state: 'idle', displayName: 'Bea' })]);
  const p = projects.create({ name: 'Bakery' });
  projects.addAgent(p.id, 'ada', null); projects.addAgent(p.id, 'bea', null);
  const server = await srv.start(0);
  const URL = 'http://127.0.0.1:' + server.address().port;
  try {
    for (const [engineName, engine] of [['chromium', chromium], ['webkit', webkit]]) {
      const browser = await engine.launch({ headless: process.env.HEADED === '0' });
      try {
        for (const theme of ['light', 'dark']) for (const width of [1280, 320]) {
          const tag = `[${engineName} ${theme} ${width}] `;
          const page = await (await browser.newContext({ viewport: { width, height: 900 }, colorScheme: theme, serviceWorkers: 'block' })).newPage();
          const errs = [];
          page.on('pageerror', (e) => errs.push(e.message));
          /* The room as the board answers it, with the two fields this change adds. */
          let kept = { waiting: ['ada', 'bea'], missed: ['bea'] };
          await page.route((u) => /\/api\/project\/[^/]+\/room$/.test(u.pathname), async (route) => {
            /* kosmos#10827: the person's post, answered as the board answers one kept for an agent with a question open,
               so the page's own send path (pjPostSend) is what starts watching the line. */
            if (route.request().method() === 'POST') {
              return route.fulfill({ json: { delivery: { state: 'placed', id: 'm1', at: new Date().toISOString(), outcomes: { ada: 'held' }, noteIsHeld: true } } });
            }
            if (route.request().method() !== 'GET') return route.continue();
            try {
              const res = await route.fetch();
              const j = await res.json();
              const at = new Date().toISOString();
              const post = { id: 'm1', kind: 'post', operator: true, from: 'you', project: p.id, text: 'The flour is late.', at, outcomes: { ada: 'held' } };
              j.rows = [{ ...post, ...kept }];
              await route.fulfill({ response: res, json: j });
            } catch { /* a read cut off by the page closing (#6022) */ }
          });
          await page.goto(URL, { waitUntil: 'load' });
          await page.waitForFunction(() => typeof openProject === 'function');
          await pastFirstRun(page);
          await page.evaluate(async (pid) => { showTab('projects'); await pjReload(); await openProject(pid); }, p.id);
          await page.waitForSelector('#pj-room .msg.you .msg-closing', { state: 'visible', timeout: 10000 });
          const got = await page.evaluate(() => {
            const row = document.querySelector('#pj-room .msg.you'), bd = row.querySelector('.msg-bd').getBoundingClientRect();
            const lum = (c) => { const [r, g, b] = c.match(/[\d.]+/g).map((n) => { const v = n / 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; };
            const ground = (el) => { for (let e = el; e; e = e.parentElement) { const c = getComputedStyle(e).backgroundColor; if (!/, 0\)$|transparent/.test(c)) return c; } return 'rgb(255, 255, 255)'; };
            return [...row.querySelectorAll('.msg-closing')].map((e) => {
              const r = e.getBoundingClientRect(), a = lum(getComputedStyle(e).color), b = lum(ground(e));
              return { text: e.textContent, inside: r.left >= bd.left - 1 && r.right <= bd.right + 1 && r.bottom <= bd.bottom + 1 && r.height > 8, ratio: Math.round((Math.max(a, b) + .05) / (Math.min(a, b) + .05) * 10) / 10, bold: !!e.querySelector('b') };
            });
          });
          chk(got.length === 3 && /^Waiting: Ada <b> needs an answer from you first, then gets this\.$/.test(got[0].text) && got[1].text === 'Waiting to reach Bea.'
            && /^This did not reach Bea within a day\. Post it again if it still matters\.$/.test(got[2].text), tag + 'the room says who waits, and who it never reached', JSON.stringify(got.map((g) => g.text)));
          chk(got.every((g) => g.inside && !g.bold), tag + 'each line sits inside its bubble, with the name as written');
          chk(got.every((g) => g.ratio >= 4.5), tag + 'and can be read', got.map((g) => g.ratio).join(' '));
          chk(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), tag + 'nothing runs off the side');
          if (process.env.SHOT) await page.screenshot({ path: path.join(process.env.SHOT, `${engineName}-${theme}-${width}.png`) });
          /* kosmos#10827: the line the post's answer left in the room's status region ("Ada has not got it yet") is taken
             back by the room's own 5-second read once the post is given, with no read forced here. */
          await page.fill('#pj-post', 'The flour is late.');
          await page.click('#pj-post-go');
          const said = await page.waitForFunction(() => /has not got it yet/.test(document.getElementById('pj-room-say').textContent), null, { timeout: 8000 })
            .then(() => page.evaluate(() => document.getElementById('pj-room-say').textContent), () => '');
          chk(/Ada <b> has not got it yet/.test(said), tag + 'setup: posting through the box says Ada has not got it yet', JSON.stringify(said));
          kept = { given: ['ada'] };   // told: the /room route lists it as given (kosmos#10827)
          const t0 = Date.now();
          /* Two room reads (5 s apart) and some: a read is skipped while the post's own send is still finishing
             (PJ_POSTING), which on a cold first WebKit page measured past 8 s once. */
          const now = await page.waitForFunction(() => document.getElementById('pj-room-say').textContent === 'Ada <b> has it now.', null, { timeout: 12000 })
            .then(() => true, () => false);
          chk(now, tag + 'within two room reads of the post being given, the line says Ada has it now', (Date.now() - t0) + ' ms, '
            + JSON.stringify(await page.evaluate(() => ({ says: document.getElementById('pj-room-say').textContent, posting: PJ_POSTING, watching: PJ_HELD_SAY, last: PJ_ROOM_SAY_LAST }))));
          await page.evaluate(async () => { await loadRoom(); });
          await page.waitForFunction(() => !document.querySelector('#pj-room .msg.you .msg-closing') && document.querySelector('#pj-room .msg.you'), null, { timeout: 8000 }).catch(() => {});
          chk(await page.evaluate(() => !!document.querySelector('#pj-room .msg.you') && !document.querySelector('#pj-room .msg.you .msg-closing')), tag + 'once told, the line goes and the post stays');
          chk(errs.length === 0, tag + 'no page errors', errs.join(' | '));
          await page.context().close();
        }
      } finally { await browser.close(); }
    }
  } finally {
    await new Promise((r) => server.close(r));
    for (const d of SANDBOXES) fs.rmSync(d, { recursive: true, force: true });
  }
  console.log(fail.length ? `\n${fail.length} FAILED` : '\nall passed');
  process.exit(fail.length ? 1 : 0);
})().catch((e) => { console.error('FAIL  render-kept-post-10782: ' + (e && e.stack ? e.stack : e)); process.exit(1); });
