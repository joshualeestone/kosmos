'use strict';
/**
 * The never-recorded state, on a screen (#149/#150, 2026-08-23).
 *
 * `node --test` proves the wording exists in the markup and the flag gates it.
 * It cannot prove the sentence actually lands on the card and the panel, that
 * the picker is refused BEFORE a click, that the explainer names the way in,
 * or the regression the review caught: one agent's refusal sentence standing
 * on another agent's panel after a switch. This can.
 *
 * ⚠️ THE SERVER RUNS IN THIS PROCESS WITH A FIXTURE FLEET, and every state
 * root is a temp dir, INCLUDING the launch dir: the recorded-agent control
 * writes a job file into the sandboxed AGENT_WORKFORCE_LAUNCH, never the real
 * ~/Library/LaunchAgents. The check clicks nav pills and reads text: no Save,
 * no Restart, no Remove, no model change.
 *
 * 🔑 THE CONTROL IS AN AGENT WITH A LAUNCH FILE beside one without: if both
 * wore the sentence, the check would be reading the fixture, not the flag.
 *
 *   node docs/browser-checks/render-made-before.js            # headed
 *   HEADED=0 node docs/browser-checks/render-made-before.js   # headless
 *   SHOT_DIR=... to keep the screenshots somewhere.
 */
require('./lib-sandbox-home.js'); // #3675: never read the host Mac's real accounts
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-mb-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
process.env.AGENT_WORKFORCE_WORKERS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-mb-workers-'));
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_CONFIG_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-mb-config-'));
process.env.AGENT_WORKFORCE_LAUNCH = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-mb-launch-'));
/* The projects root too, or /api/projects reads the operator's real
   ~/Kosmos/Projects into the fixture board and the screenshots. */
process.env.AGENT_WORKFORCE_PROJECTS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-mb-projects-'));
process.env.AGENT_WORKFORCE_TMUX_BIN = '/bin/echo';

const { chromium } = require('playwright');
const fleet = require('../../test-support/fleet');
const create = require('../../engine/create');
const jobfixture = require('../../test-support/jobfixture'); // kosmos#9889: the job file this platform reads (a plist on a Mac, a systemd unit on Linux)
const srv = require('../../server.js');

const OUT = process.env.SHOT_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'mb-shots-'));
const fail = [];
function chk(ok, label, extra) {
  console.log((ok ? 'PASS  ' : 'FAIL  ') + label + (extra ? '  ' + extra : ''));
  if (!ok) fail.push(label);
}

(async () => {
  fleet.install([
    fleet.agent('rick', { state: 'idle', displayName: 'Rick', role: 'a researcher' }),
    fleet.agent('bob', { state: 'idle', displayName: 'Bob', role: 'a bookkeeper' }),
  ]);
  /* The control: Bob has a launch file in the SANDBOXED launch dir. */
  fs.writeFileSync(jobfixture.jobPath('bob'),
    jobfixture.jobFor('bob', '/bin/echo', process.env.AGENT_WORKFORCE_TMUX_BIN, 'claude-opus-5'), 'utf8');
  /* And the STOPPED half: a profile with no pane and no job file makes a
     stopped known row, the state the review found dead behind a pctOf
     throw. Everything it writes is under the sandboxed data root. */
  require('../../engine/store').writeProfile('gone', { displayName: 'Gone' });
  // The offline rows require the worker FOLDER to exist (survey's k.folder
  // gate); a profile alone is not an agent the board will show.
  fs.mkdirSync(create.workerDir('gone'), { recursive: true });

  const server = await srv.start(0);
  const URL = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ headless: process.env.HEADED === '0' });
  try {
    const page = await browser.newPage({ viewport: { width: 1400, height: 950 } });
    const errs = [];
    page.on('pageerror', (e) => errs.push(e.message));
    await page.goto(URL, { waitUntil: 'networkidle' });
    if (await page.$('#firstrun:not([hidden])')) { await page.keyboard.press('Escape'); await page.waitForTimeout(400); }
    await page.waitForSelector('[data-agent="rick"]', { timeout: 8000 });

    // The card: Rick wears the sentence, Bob does not.
    const cards = await page.evaluate(() => {
      const shown = (el) => (el && el.getBoundingClientRect().height > 0 ? el.innerText : ''); // rendered text (#687)
      return {
        rick: shown(document.querySelector('[data-agent="rick"] .amodel')),
        bob: shown(document.querySelector('[data-agent="bob"] .amodel')),
      };
    });
    chk(cards.rick === 'Made before Kosmos recorded this', 'the no-job-file card wears the sentence', cards.rick);
    chk(cards.bob !== 'Made before Kosmos recorded this', 'CONTROL: the with-job-file card does not', cards.bob);
    /* The sentence is 2.5x the old label; a text-equality pin cannot see an
       ellipsis or an overflowed row, so measure the fit where it renders. */
    const fit = await page.evaluate(() => {
      const el = document.querySelector('[data-agent="rick"] .amodel');
      return { over: el.scrollWidth > el.clientWidth + 1, w: el.clientWidth, sw: el.scrollWidth };
    });
    chk(!fit.over, 'the longer sentence fits the card without overflowing', JSON.stringify(fit));

    // #6516: the Agents LIST does not repeat the sentence in Rick's model cell (it keeps it for a screen reader); Bob's
    // cell still shows his model (CONTROL). The card above still wears it.
    await page.click('[data-scope="agents"] .vt[data-layout="list"]');
    await page.waitForSelector('.lrow[data-agent="rick"]', { timeout: 8000 });
    const lists = await page.evaluate(() => {
      const cell = (who) => document.querySelector('.lrow[data-agent="' + who + '"] .lmodel');
      const r = cell('rick'); const b = cell('bob');
      // .vh clips its text rather than removing its box, so innerText still returns it: what is SHOWN is the cell's text
      // with its .vh spans removed, and the one .vh span must be the 1px box .vh makes (review 1).
      const shown = (el) => { if (!el) return null; const c = el.cloneNode(true); c.querySelectorAll('.vh').forEach((v) => v.remove()); return c.textContent.trim(); };
      const vh = r && r.querySelector('.vh');
      const box = vh ? vh.getBoundingClientRect() : null;
      return { rickShown: shown(r), rickText: r ? r.textContent.trim() : null, rickVhOnly: !!(r && r.children.length === 1 && vh),
        rickVhBox: box ? [Math.round(box.width), Math.round(box.height)] : null, rickVhDisplay: vh ? getComputedStyle(vh).display : null, bobShown: shown(b) };
    });
    chk(lists.rickShown === '' && lists.rickVhOnly && !!lists.rickVhBox && lists.rickVhBox[0] === 1 && lists.rickVhBox[1] === 1 && lists.rickVhDisplay !== 'none',
      '#6516 the list cell shows nothing for a never-recorded agent (its only child is the 1x1 .vh span, not display:none, which would hide it from a screen reader too)', JSON.stringify(lists));
    chk(lists.rickText === 'Made before Kosmos recorded this', '#6516 and keeps the ruled sentence for a screen reader', JSON.stringify(lists));
    chk(!!lists.bobShown && lists.bobShown !== 'Made before Kosmos recorded this', '#6516 CONTROL: a recorded agent\'s list cell still shows its model', JSON.stringify(lists));
    await page.click('[data-scope="agents"] .vt[data-layout="grid"]');
    await page.waitForSelector('[data-agent="rick"] .amodel', { timeout: 8000 });

    // Rick's panel: explainer visible with the way in, picker refused pre-click.
    await page.click('[data-agent="rick"]');
    await page.waitForSelector('#panel-detail:not([hidden])');
    await page.click('#d-nav button[data-go="model"]');
    await page.waitForTimeout(400);
    const rick = await page.evaluate(() => {
      const shown = (el) => (el && el.getBoundingClientRect().height > 0 ? el.innerText : ''); // rendered text (#687)
      return {
        whyText: shown(document.getElementById('d-runson-why')),
        whyH: document.getElementById('d-runson-why').getBoundingClientRect().height,
        msg: document.getElementById('d-model-msg').textContent,   // #5491: the text itself, not what shows (a hidden block shows nothing either way)
        modelBlock: (() => { const st = document.getElementById('d-model-row').closest('.mstep'); return !st.hidden && st.getClientRects().length > 0; })(),
        restartHint: (() => { const h = document.getElementById('d-model-restart-hint'); return h ? h.getClientRects().length > 0 : null; })(),
        said: (document.getElementById('d-sec-model') || document.body).innerText.split('from Found agents in Settings').length - 1,
      };
    });
    chk(rick.whyH > 0 && /To bring it in/.test(rick.whyText), 'the explainer is on screen and names the way in', rick.whyText);
    /* #5491: the model block said the state and the way in again under the explainer; for a never-recorded agent it is
       not shown, so the card says it once. Bob below is the control: his block is shown. */
    chk(rick.modelBlock === false && rick.msg === '', '#5491 the model block is not shown for a never-recorded agent (no second telling)', JSON.stringify({ block: rick.modelBlock, msg: rick.msg }));
    chk(rick.said === 1, '#5491 the Runs on card says the way in once', String(rick.said));
    chk(rick.restartHint === false, '#5491 nor a line about changing a model it cannot change', String(rick.restartHint));
    await page.screenshot({ path: path.join(OUT, 'made-before-rick.png'), fullPage: false });

    // The regression the review caught: switch to Bob, nothing lingers.
    await page.click('.tab[data-tab="agents"]');
    await page.waitForTimeout(300);
    await page.click('[data-agent="bob"]');
    await page.waitForSelector('#panel-detail:not([hidden])');
    await page.click('#d-nav button[data-go="model"]');
    await page.waitForTimeout(400);
    const bob = await page.evaluate(() => ({
      whyH: document.getElementById('d-runson-why').getBoundingClientRect().height,
      // A control for absence: DOM text is the stricter read, hidden text included.
      msg: document.getElementById('d-model-msg').textContent,
      disabled: document.getElementById('d-model').disabled,
      modelBlock: (() => { const st = document.getElementById('d-model-row').closest('.mstep'); return !st.hidden && st.getClientRects().length > 0; })(),
        restartHint: (() => { const h = document.getElementById('d-model-restart-hint'); return h ? h.getClientRects().length > 0 : null; })(),
    }));
    chk(bob.whyH === 0, 'CONTROL: the explainer is off Bob’s screen', String(bob.whyH));
    chk(bob.msg === '', 'CONTROL: Rick’s refusal did not linger on Bob’s panel', bob.msg);
    chk(bob.disabled === false, 'CONTROL: the with-job-file picker is usable');
    chk(bob.modelBlock === true, 'CONTROL #5491: a recorded agent still shows its model block (it came back after Rick)', String(bob.modelBlock));
    chk(bob.restartHint === true, 'CONTROL #5491: and its line about changing the model', String(bob.restartHint));
    await page.screenshot({ path: path.join(OUT, 'made-before-bob-control.png'), fullPage: false });

    // The stopped never-recorded agent: the panel OPENS (this used to throw
    // in pctOf before anything painted), the explainer wears the stopped
    // wording (no instruction to stop an agent that is not running), and the
    // memory box says never recorded.
    await page.click('.tab[data-tab="agents"]');
    await page.waitForTimeout(300);
    await page.waitForSelector('[data-agent="gone"]', { timeout: 8000 });
    await page.click('[data-agent="gone"]');
    await page.waitForSelector('#panel-detail:not([hidden])');
    await page.click('#d-nav button[data-go="model"]');
    await page.waitForTimeout(400);
    const gone = await page.evaluate(() => {
      const shown = (el) => (el && el.getBoundingClientRect().height > 0 ? el.innerText : ''); // rendered text (#687)
      return {
        why: shown(document.getElementById('d-runson-why')),
        msg: document.getElementById('d-model-msg').textContent,   // #5491: the text itself, not what shows (a hidden block shows nothing either way)
        modelBlock: (() => { const st = document.getElementById('d-model-row').closest('.mstep'); return !st.hidden && st.getClientRects().length > 0; })(),
        restartHint: (() => { const h = document.getElementById('d-model-restart-hint'); return h ? h.getClientRects().length > 0 : null; })(),
      };
    });
    chk(/To bring it in: add it from Found agents/.test(gone.why) && !/stop it/.test(gone.why),
      'the stopped explainer names the way in without telling anyone to stop a stopped agent', gone.why);
    chk(gone.modelBlock === false && gone.msg === '', '#5491 the stopped never-recorded agent shows no model block either', JSON.stringify({ block: gone.modelBlock, msg: gone.msg }));
    chk(gone.restartHint === false, '#5491 nor the line about changing its model', String(gone.restartHint));
    await page.click('#d-nav button[data-go="model"]');   // #2916: Memory now folded under the Model and Memory pill
    await page.waitForTimeout(300);
    const mem = await page.evaluate(() => { const el = document.getElementById('d-memory'); return el.getBoundingClientRect().height > 0 ? el.innerText : ''; });
    chk(/memory was never recorded/.test(mem), 'the stopped memory box says never recorded', mem.slice(0, 120));
    await page.screenshot({ path: path.join(OUT, 'made-before-gone-stopped.png'), fullPage: false });

    chk(errs.length === 0, 'no page errors', errs.join(' | '));
    await page.close();
  } finally {
    await browser.close();
    server.close();
    fleet.restore();
  }
  console.log('shots: ' + OUT);
  if (fail.length) { console.error('FAILURES: ' + fail.length); process.exit(1); }
})();
