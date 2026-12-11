// Browser-check-surface: ra-wrap ra-row ra-modal raStart restoredHtml
'use strict';

/**
 * kosmos#10783: in a Kosmos made by a restore, the Agents page lists the agents that came back as stopped, one button
 * each. Pressing it shows what came with the backup and runs then; only "Accept and start" sends the start, with the
 * mark of what was shown. A refusal is said in the window; a changed list is shown again before a second press; once
 * started the agent leaves the list, and with none left the section goes. Chromium and WebKit, light and dark, at 1280
 * and 320 px. The board's answers are this check's own: engine/restoredagents-10783.test.js covers those.
 *
 *   NODE_PATH="$HOME/work/pw-runtime/node_modules" HEADED=0 node docs/browser-checks/render-restored-agents-10783.js
 */
require('./lib-sandbox-home.js'); // #3675: never read the host Mac's real accounts
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const mk = (n) => fs.mkdtempSync(path.join(os.tmpdir(), 'aw-restored-' + n + '-'));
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

const fail = [];
function chk(ok, label, extra) {
  console.log((ok ? 'PASS  ' : 'FAIL  ') + label + (extra ? '  ' + extra : ''));
  if (!ok) fail.push(label);
}

(async () => {
  fleet.install([fleet.agent('ada', { state: 'idle', displayName: 'Ada' })]);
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
          const one = { key: 'nora', label: 'Nora <b>', because: null, providers: [{ id: 'anthropic', name: 'Claude' }], sign: 's1',
            runs: ['.mcp.json: tools it connects to when it starts', '.git/config sets core.ignorecase', '.git/config sets core.precomposeunicode', 'its instructions (CLAUDE.md) load x sets core.ignorecase'] };
          const two = { key: 'omar', label: 'Omar', because: null, providers: [{ id: 'openai', name: 'OpenAI' }, { id: 'xai', name: 'Grok', unchecked: true }], sign: 's2', runs: [] };
          let agents = [one, two], answers = [];
          const asked = [];
          let shared = ['a.txt', 'b.txt', 'c.txt', 'd.txt', 'CLAUDE.md'].map((label) => ({ label, runs: [] }));
          await page.route((u) => u.pathname === '/api/restored-agents', (route) => route.fulfill({ json: { restored: true, agents, shared, more: false, because: null } }));
          await page.route((u) => u.pathname === '/api/restored-agents/start', (route) => { asked.push(route.request().postDataJSON()); return route.fulfill({ json: answers.shift() }); });
          await page.goto(URL, { waitUntil: 'load' });
          await page.waitForFunction(() => typeof showTab === 'function');
          await pastFirstRun(page);
          await page.evaluate(() => showTab('agents'));
          await page.waitForSelector('.ra-row', { state: 'visible', timeout: 10000 });
          const rows = () => page.evaluate(() => [...document.querySelectorAll('.ra-row')].filter((r) => r.getClientRects().length).map((r) => r.innerText.replace(/\s+/g, ' ').trim()));
          chk(JSON.stringify(await rows()) === JSON.stringify(['Nora <b> Stopped Start', 'Omar Stopped Start']), tag + 'each agent that came back is listed as stopped, with one button', JSON.stringify(await rows()));
          const fits = () => page.evaluate(() => {
            const lum = (c) => { const [r, g, b] = c.match(/[\d.]+/g).map((n) => { const v = n / 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; };
            const ground = (el) => { for (let e = el; e; e = e.parentElement) { const c = getComputedStyle(e).backgroundColor; if (!/, 0\)$|transparent/.test(c)) return c; } return 'rgb(255, 255, 255)'; };
            const modal = document.getElementById('ra-modal'), root = modal && !modal.hidden ? modal : document.querySelector('.ra-wrap');
            const shown = [...root.querySelectorAll('h2, p, span, li, button')].filter((e) => e.getClientRects().length && e.textContent.trim());
            const ratio = Math.min(...shown.map((e) => { const x = lum(getComputedStyle(e).color), y = lum(ground(e)); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); }));
            const out = shown.filter((e) => { const r = e.getBoundingClientRect(); return r.left < -1 || r.right > window.innerWidth + 1; }).length;
            return { ratio: Math.round(ratio * 10) / 10, out, low: Math.min(...[...root.querySelectorAll('button')].map((e) => e.getBoundingClientRect().height)), wide: document.documentElement.scrollWidth - window.innerWidth };
          });
          let f = await fits();
          chk(f.ratio >= 4.5 && !f.out && f.wide <= 1 && f.low >= 44, tag + 'the list can be read, fits, and its buttons are big enough', JSON.stringify(f));
          if (process.env.SHOT) await page.screenshot({ path: path.join(process.env.SHOT, `list-${engineName}-${theme}-${width}.png`) });

          await page.click('[data-ra-start="nora"]');
          await page.waitForSelector('#ra-modal', { state: 'visible' });
          const box = () => page.evaluate(() => ({ title: document.getElementById('ra-modal-title').textContent, runs: [...document.querySelectorAll('#ra-runs li')].map((l) => l.textContent), go: document.getElementById('ra-go').textContent,
            on: !document.getElementById('ra-on-row').hidden, say: document.getElementById('ra-msg').textContent, focus: document.activeElement.id }));
          let w = await box();
          chk(w.title === 'Start Nora <b>?' && w.go === 'Accept and start' && w.runs.length === 5 && w.runs[2] === 'CLAUDE.md: instructions every agent here may follow' && w.runs[4] === 'Files every agent here can read (4): a.txt, b.txt, c.txt and 1 more' && /load x sets core/.test(w.runs[1]) && /tools it connects to/.test(w.runs[0]) && /spells file names \(2\)/.test(w.runs[3]) && !w.on && w.focus === 'ra-cancel' && !asked.length,
            tag + 'the window names what runs, the two disk settings in one line, and nothing is sent yet', JSON.stringify(w));
          shared = [];
          f = await fits();
          chk(f.ratio >= 4.5 && !f.out && f.wide <= 1, tag + 'the window can be read and fits', JSON.stringify(f));
          const stops = [];
          for (let i = 0; i < 4; i++) { await page.keyboard.press('Tab'); stops.push(await page.evaluate(() => document.activeElement.id)); }
          chk(stops.join(' ') === 'ra-go ra-cancel ra-go ra-cancel', tag + 'Tab stays in the window', stops.join(' '));
          if (process.env.SHOT) await page.screenshot({ path: path.join(process.env.SHOT, `ask-${engineName}-${theme}-${width}.png`) });
          await page.keyboard.press('Escape');
          chk(await page.evaluate(() => document.getElementById('ra-modal').hidden && document.activeElement.dataset.raStart === 'nora') && !asked.length, tag + 'Esc closes it, starts nothing and goes back to the button');

          const twice = await page.evaluate(() => { const was = LAST; LAST = [{ sessionName: 'nora' }]; const h = restoredHtml(); LAST = was; return [/data-ra-start="nora"/.test(h), /data-ra-start="omar"/.test(h), /data-ra-start="nora"/.test(restoredHtml())].join(' '); });
          chk(twice === 'false true true', tag + 'one started in another window is not called stopped here', twice);
          const failed = await page.evaluate(() => { const was = RA; RA = { restored: true, agents: [], shared: [], more: true, because: 'the restored agents could not be listed' }; const h = restoredHtml(); RA = was; return /data-ra-again/.test(h); });
          chk(failed, tag + 'a list that failed offers Try again');
          const unsure = await page.evaluate(() => { const was = RA; RA = { restored: true, agents: [], shared: [], unsure: true }; const h = boardEmpty(); RA = was; return [/could not be checked just now/.test(h), /data-ra-again/.test(h), /No agents yet/.test(h)].join(' '); });
          chk(unsure === 'true true false', tag + 'when agents could not be checked the page says so, with Try again', unsure);
          /* The board is drawn again by every poll; with no agent running the list is the whole page. */
          const kept = await page.evaluate(async () => {
            const was = LAST; LAST = [];
            const out = [];
            for (const id of ['grid', 'alist']) {
              repaintAgentOrder();
              const b = document.querySelector('#' + id + ' [data-ra-start="nora"]');
              if (!b) { out.push(id + ': no button'); continue; }
              repaintAgentOrder(); repaintAgentOrder();
              out.push(id + ': ' + (b.isConnected ? 'kept' : 'replaced'));
            }
            LAST = was; repaintAgentOrder();
            return out.join(', ');
          });
          chk(kept === 'grid: kept, alist: kept', tag + 'a Start button held or focused is not replaced by the next poll', kept);

          answers = [{ ok: false, because: 'another job starts it too, press Start anyway', otherJob: true }, { ok: false, because: 'This Claude sign-in has expired', signin: true }, { ok: false, because: 'What runs has changed since you looked', changed: true }, { ok: true, name: 'nora', started: true }];
          await page.click('[data-ra-start="nora"]');
          const press = async () => { const n = asked.length; await page.click('#ra-go'); await page.waitForFunction(() => !/^Starting/.test(document.getElementById('ra-msg').textContent), null, { timeout: 8000 }); return asked.length === n + 1; };
          await press();
          w = await box();
          chk(w.go === 'Start anyway' && !('anyway' in asked[0]), tag + 'a second job that starts it is said, and starting anyway is its own press', JSON.stringify(w.go));
          await press();
          w = await box();
          chk(asked[1].anyway === true, tag + 'and that press says so');
          asked.shift();
          chk(w.say === 'This Claude sign-in has expired.' && asked[0].accepted === 's1' && asked[0].provider === 'anthropic', tag + 'a refusal is said in the window', JSON.stringify([w.say, asked[0]]));
          agents = [{ ...one, sign: 's1b', runs: ['.claude: its Claude settings'] }, two];
          await press();
          await page.waitForFunction(() => document.querySelectorAll('#ra-runs li').length === 1, null, { timeout: 8000 }).catch(() => {});
          w = await box();
          chk(w.runs.length === 1 && /its Claude settings/.test(w.runs[0]) && /has changed/.test(w.say), tag + 'what changed is shown before a second press', JSON.stringify(w));
          agents = [two];
          await page.click('#ra-go');
          await page.waitForFunction(() => document.getElementById('ra-modal').hidden, null, { timeout: 8000 }).catch(() => {});
          chk(asked.length === 3 && asked[2].accepted === 's1b' && JSON.stringify(await rows()) === JSON.stringify(['Omar Stopped Start']), tag + 'once started it leaves the list, and the other stays stopped', JSON.stringify(await rows()));

          await page.click('[data-ra-start="omar"]');
          w = await box();
          await page.click('#ra-go');
          const held = await box();
          chk(w.on && w.go === 'Start' && !w.runs.length && held.say === 'Choose what it runs on first.' && asked.length === 3, tag + 'with two AI providers signed in the person chooses, and nothing is sent before that', JSON.stringify(held));
          agents = []; answers = [{ ok: true, name: 'omar', started: true }];
          await page.selectOption('#ra-on', 'xai');
          const warned = await page.evaluate(() => { const e = document.getElementById('ra-unchecked'); return e.hidden ? '' : e.textContent; });
          await page.selectOption('#ra-on', 'openai');
          chk(/cannot always check a Grok sign-in/.test(warned) && await page.evaluate(() => document.getElementById('ra-unchecked').hidden), tag + 'a sign-in Kosmos cannot check is said before the start', warned);
          await page.click('#ra-go');
          await page.waitForFunction(() => !document.querySelector('.ra-wrap'), null, { timeout: 8000 }).catch(() => {});
          chk(asked.length === 4 && asked[3].provider === 'openai' && await page.evaluate(() => !document.querySelector('.ra-wrap')), tag + 'with all of them started the section goes');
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
})().catch((e) => { console.error('FAIL  render-restored-agents-10783: ' + (e && e.stack ? e.stack : e)); process.exit(1); });
