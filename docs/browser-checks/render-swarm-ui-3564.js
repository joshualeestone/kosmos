// Browser-check-surface: orgmap create-kind nak-swarm cstep-kind create-swarm create-swarm-max create-swarm-cap create-swarm-cap-sub create-swarm-warn d-swarm d-swarm-panel d-swarm-stop d-nav-swarm d-sec-swarm d-swarm-states swcard d-swarm-confirm d-swarm-keep d-swarm-tolimit d-swarm-none d-swarm-max d-swarm-cap d-swarm-cap-sub d-swarm-why swmini swc
'use strict';

/**
 * Agent Swarms, the UI (#3564; the engine is Renet's). Built as the approved mock (chaoskosmos-site
 * design/agent-swarms.html, c8284df) against the contract on #3564.
 *
 * The board is real, and the engine is on main. Its side is answered here in the engine's own shapes (the
 * /api/status `swarms` flag and each row's `swarm` field, and the swarm routes' answers, as engine/swarm.js
 * gives them) so each state can be set exactly. Every "shows only when" arm has a control that shows it from the same state.
 *
 *   NODE_PATH=~/work/pw-runtime/node_modules HEADED=0 node docs/browser-checks/render-swarm-ui-3564.js [shots-dir]
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
require('./lib-sandbox-home.js'); // #3675: never read the host Mac's real accounts

const ROOTS = [];
const mkroot = (tag) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-swui-' + tag)); ROOTS.push(d); return d; };
const SANDBOX = mkroot('');
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
process.env.AGENT_WORKFORCE_WORKERS = mkroot('workers-');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_CONFIG_ROOT = mkroot('config-');
process.env.AGENT_WORKFORCE_LAUNCH = mkroot('launch-');
process.env.AGENT_WORKFORCE_PROJECTS = mkroot('projects-');
process.env.AGENT_WORKFORCE_TMUX_BIN = '/bin/echo';

const { chromium } = require('playwright');
const { closeQuietly } = require('./lib-close-quietly.js');   // #6022: a poll in flight at close must not crash the check
const fleet = require('../../test-support/fleet');
const srv = require('../../server.js');
const tipsStore = require('../../engine/tips');
const { phoneAt } = require('./lib-phone');   // kosmos#9783: a phone is narrow AND touch

const SHOTS = process.argv[2] || null;
const fail = [];
let pass = 0;
function chk(ok, label, extra) {
  if (ok) { pass++; console.log('PASS  ' + label + (extra ? '  ' + extra : '')); }
  else { fail.push(label); console.log('FAIL  ' + label + (extra ? '  --  ' + extra : '')); }
}
const waitFor = (page, fn, arg, ms = 6000) => page.waitForFunction(fn, arg, { timeout: ms }).then(() => true, () => false);

(async () => {
  fleet.install([
    fleet.agent('rex', { state: 'working', displayName: 'Rex', role: 'Writer' }),
    fleet.agent('crew', { state: 'working', displayName: 'Research crew' }),
    fleet.agent('crew2', { state: 'idle', displayName: 'Second crew' }),
  ]);
  fs.writeFileSync(tipsStore.FILE(), JSON.stringify({ seen: [], off: true }));
  const server = await srv.start(0);
  const BASE = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ headless: process.env.HEADED === '0' });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 860 } });
    const errs = [];
    page.on('pageerror', (e) => errs.push(e.message));
    /* #4433: which state card is chosen, read in the page. */
    await page.addInitScript(() => { window.cardChecked = (st) => { const c = document.querySelector('#d-swarm-states .swcard[data-st="' + st + '"]'); return !!c && c.getAttribute('aria-checked') === 'true'; }; });
    /* #4433: the swarm's controls are in the Swarm Settings view; open it (a click needs them on screen). */
    /* #4433: the Paused card's accessible description, from Chromium's own accessibility tree (not the attribute). */
    const pausedDescription = async () => {
      const cdp = await page.context().newCDPSession(page);
      try {
        const { nodes } = await cdp.send('Accessibility.getFullAXTree');
        const n = nodes.find((x) => x.role && x.role.value === 'radio' && x.name && x.name.value === 'Paused');
        return n ? String((n.description && n.description.value) || '') : null;
      } finally { await cdp.detach(); }
    };
    const openSwarm = async () => {
      await waitFor(page, () => !document.getElementById('d-nav-swarm').hidden, null, 8000);
      await page.click('#d-nav-swarm');
      await waitFor(page, () => !document.getElementById('d-sec-swarm').hidden, null, 4000);
    };
    /* #4433: does picking Stopped ask (without sending anything)? Answers Keep it running either way. */
    const stopAsks = async () => {
      const n = sent.length;
      await page.click('#d-swarm-states .swcard[data-st="stopped"]');
      await page.waitForTimeout(250);
      const asked = await page.evaluate(() => !document.getElementById('d-swarm-confirm').hidden);
      if (asked) await page.click('#d-swarm-keep');
      return asked && sent.length === n;
    };

    /* The engine, as the contract says. `engineOn` flips the flag; `crewSwarm` is the crew's card field. */
    let engineOn = false;
    let holdStatus = false;
    let statusAnswered = 0;
    let crewState = null;
    let crewNoSwarm = false;   // S28: the crew's row without its swarm field
    let putFail = null;   // S26: an answer that refuses the change   // S23: the crew's board state (null = as the fleet says)   // S11: no poll may land while it checks the merge
    let orgBranch = false;
    let crewSwarm = { maxHelpers: 5, activeHelpers: 3, tokensToday: 2461380, dailyTokenLimit: 6000000, active: true, pausedBecause: null, helperTokenRatio: null, metered: true };
    /* #6022: a poll can be in flight when the check closes the browser; inside the try, its late rejection is caught
       (and a real failure mid-check aborts the request, so it fails fast), instead of crashing the check after it passed. */
    await page.route('**/api/status', async (route) => {
      try {
        while (holdStatus) await new Promise((res) => setTimeout(res, 100));
        const r = await route.fetch();
        const j = await r.json();
        if (engineOn) {
          j.swarms = true;
          for (const a of j.agents || []) { if (a.sessionName === 'crew' && crewState) a.state = crewState; }
          /* S40 (#4040): a branch, hub > crew (a swarm) > rex > crew2 (a two-helper swarm, the least round cluster,
             at the end of it). */
          if (orgBranch) for (const a of j.agents || []) {
            if (a.sessionName === 'rex') a.profile = { ...(a.profile || {}), reportsTo: 'crew' };
            if (a.sessionName === 'crew2') a.profile = { ...(a.profile || {}), reportsTo: 'rex' };
          }
          if (crewNoSwarm) { for (const a of j.agents || []) if (a.sessionName === 'crew') { delete a.swarm; a.__noSwarm = true; } }
          for (const a of j.agents || []) if (!a.__noSwarm) a.swarm = a.sessionName === 'crew' ? { ...crewSwarm }
            : a.sessionName === 'crew2' ? { maxHelpers: orgBranch ? 2 : 4, activeHelpers: 1, tokensToday: 1000, dailyTokenLimit: 2000000, active: true, pausedBecause: null, helperTokenRatio: null, metered: true } : null;
        } else {
          /* The engine is on main now and always answers; "without the engine" is a board from before it, which
             sends neither the flag nor the field. */
          delete j.swarms;
          for (const a of j.agents || []) delete a.swarm;
        }
        statusAnswered += 1;   // S41: a poll that lands is counted, so a comparison can prove none landed during it
        await route.fulfill({ response: r, json: j });
      } catch { await route.abort().catch(() => {}); }
    });
    const sent = [];
    let stopAnswer = null;
    let slowPut = 0;
    let putTold = null;   // S18: the engine's `told` on a PUT (null = omitted)   // ms: an answer that arrives after the person has moved to another swarm (S16)   // null = the engine stops it; an object = the engine's answer as given
    /* The engine's REAL answer shapes (origin/swarm-engine-3564): PUT and stop return { ok, swarm: settings }
       where settings carry maxHelpers / dailyTokenLimit / active / pausedBecause but NOT activeHelpers,
       tokensToday or helperTokenRatio; stop adds { stopped, because }. */
    const settingsOf = (x) => ({ maxHelpers: x.maxHelpers, dailyTokenLimit: x.dailyTokenLimit, active: x.active, pausedBecause: x.pausedBecause,
      pausedAt: x.active === false ? new Date().toISOString() : null, pausedAtLimit: x.pausedBecause === 'limit', limitOverrideDay: null });   // engine/swarm.js settingsOf
    /* #6027: this handler waits before it answers, so the answer can land after the browser closed; inside the try,
       its late rejection is caught instead of crashing the check after it passed. */
    await page.route('**/api/agent/crew/swarm**', async (route) => {
      try {
        const q = route.request();
        const body = JSON.parse(q.postData() || '{}');
        sent.push({ method: q.method(), url: new URL(q.url()).pathname, body });
        if (slowPut) await new Promise((res) => setTimeout(res, slowPut));
        if (q.method() === 'PUT' && putFail) return await route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify(putFail) });
        if (q.method() === 'PUT') {
          crewSwarm = { ...crewSwarm, ...body };
          /* As applyPatch: a person's pause is 'person', and back to Active clears it. */
          if (body.active === false) crewSwarm.pausedBecause = 'person';
          if (body.active === true) crewSwarm.pausedBecause = null;
        }
        if (q.url().endsWith('/stop')) {
          if (stopAnswer) return await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(stopAnswer) });
          crewSwarm = { ...crewSwarm, active: false, pausedBecause: 'stopped' };
          return await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, stopped: true, because: null, swarm: settingsOf(crewSwarm) }) });
        }
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, swarm: settingsOf(crewSwarm), ...(putTold ? { told: putTold } : {}) }) });
      } catch { await route.abort().catch(() => {}); }
    });
    /* S33/S34 (#3946 items 9, 10): while `calibrated` is on, the default Claude account's weekly allowance reads as
       one million tokens a point. The board's own answer is kept; a sandbox with no default Claude row gets one. */
    let calibrated = false;
    await page.route('**/api/accounts', async (route) => {
      try {
        if (route.request().method() !== 'GET') return await route.continue();
        const res = await route.fetch();
        let body = null;
        try { body = await res.json(); } catch { body = null; }
        if (!calibrated || !body || !Array.isArray(body.accounts)) return await route.fulfill({ response: res });
        let hit = false;
        body.accounts = body.accounts.map((a) => (a && a.provider === 'anthropic' && a.isDefault ? (hit = true, { ...a, weeklyTokensPerPoint: 1000000 }) : a));
        if (!hit) body.accounts.push({ provider: 'anthropic', providerName: 'Anthropic / Claude', isDefault: true, dir: '/nonexistent/.claude', label: 'main',
          memoryShared: true, connection: { state: 'connected', badge: 'connected' }, weeklyTokensPerPoint: 1000000 });
        return await route.fulfill({ response: res, json: body });
      } catch { await route.abort().catch(() => {}); }
    });
    let createBody = null;
    await page.route('**/api/agents', async (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      createBody = JSON.parse(route.request().postData() || '{}');
      route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: 'check stops here' }) });
    });
    const boot = async () => {
      await page.goto(BASE, { waitUntil: 'networkidle' });
      if (await page.$('#firstrun:not([hidden])')) { await page.keyboard.press('Escape'); await page.waitForTimeout(200); }
      await page.evaluate(() => { applyLayout('tabs', true); showTab('agents'); });
    };
    /* #4556: the kind comes from New Agent's first screen now (Single or Swarm). This sets the path the way
       chooseCreatePath does, without its async role load, and goes straight to step 2. */
    const openForm = async (path = 'single') => page.evaluate((p) => {
      openCreate(); PICKED = 'own';
      CREATE_PATH = p;
      document.querySelector('input[name="create-kind"][value="' + (p === 'swarm' ? 'swarm' : 'agent') + '"]').checked = true;
      cstep('name');
      document.getElementById('create-name').value = 'Research crew';
      document.getElementById('create-label').value = 'Researcher';   // 'own' needs a role before it sends
      swarmCreatePaint();
    }, path);

    // S1: no engine. New agent offers no Swarm choice and no card is a cluster (control: S2).
    await boot();
    chk(await waitFor(page, () => LAST_AT > 0, null, 8000), 'S1 precondition: the board has answered at least once');
    await openForm();
    const s1 = await page.evaluate(() => ({ kind: document.getElementById('create-kind').hidden, swarmChoice: !document.getElementById('nak-swarm').hidden, clusters: document.querySelectorAll('.swc').length, flag: SWARMS_ON }));
    chk(s1.kind === true && s1.swarmChoice === false && s1.flag === false, 'S1 without the engine, New agent offers no Swarm choice (first screen or step 2)', JSON.stringify(s1));
    await page.evaluate(() => showTab('agents'));
    await page.waitForTimeout(300);
    chk(await page.evaluate(() => !document.querySelector('#grid .agauge clipPath[id^="swc-"]')), 'S1 and no card is drawn as a cluster');

    // S2: the engine is in. The choice shows; choosing Swarm shows its settings, holds the provider on Claude,
    // and the button says Make this swarm.
    engineOn = true;
    await boot();
    chk(await waitFor(page, () => SWARMS_ON === true, null, 8000), 'S2 precondition: the board says the engine can run a swarm');
    await openForm();
    /* #4556: no Agent / Swarm selector on step 2 any more. The first screen offers Swarm; the Single path's step 2
       shows neither card, and the Swarm path's shows the Swarm card alone, as its preview. */
    chk(await page.evaluate(() => !document.getElementById('nak-swarm').hidden && document.getElementById('create-kind').hidden && document.getElementById('create-swarm').hidden),
      'S2 the first screen offers Swarm; the Single path shows no Agent / Swarm selector and no swarm settings');
    await openForm('swarm');
    chk(await page.evaluate(() => { const box = document.getElementById('create-kind'); const agent = box.querySelector('input[value="agent"]').closest('label');
      return !box.hidden && agent.hidden && getComputedStyle(agent).display === 'none'; }),
      'S2 the Swarm path shows the Swarm card alone (its preview), never the Agent card');
    const s2 = await page.evaluate(() => {
      const sel = document.getElementById('create-provider');
      const others = [...sel.options].filter((o) => o.value !== 'anthropic');
      return { settings: !document.getElementById('create-swarm').hidden, modelField: document.getElementById('create-model-field').hidden,
        go: document.getElementById('create-go').textContent, circles: document.querySelectorAll('#create-kind-swarm-face .swd').length,
        provider: sel.value, othersGreyed: others.length > 0 && others.every((o) => o.disabled && o.dataset.off === 'Swarms run on Claude for now'),
        badge: !!document.querySelector('#create-kind-swarm-face .swb'), runsOnLine: !!document.querySelector('#create-swarm .swfixed'),
        instr: document.getElementById('create-instr-hint').textContent, maxLabel: document.querySelector('label[for="create-swarm-max"]').textContent };
    });
    // #3946 items 1, 5, 6, 12: no "0/N" on the tile; the normal model picker with every non-Claude provider greyed
    // and saying why (not hidden); "Maximum helpers"; the instructions line speaks of the team.
    chk(s2.settings && s2.modelField === false && s2.go === 'Make this swarm' && s2.circles === 3 && s2.provider === 'anthropic' && s2.othersGreyed
      && !s2.badge && !s2.runsOnLine && s2.maxLabel === 'Maximum helpers' && s2.instr === 'Describe what these agents do and how they should work. You can edit this later.',
    'S2 Swarm: its settings, the model picker with only Claude open, no count badge, Maximum helpers, the team instructions line, Make this swarm (#3946)', JSON.stringify(s2));
    // S2b (#3946 item 2): the tiles show the identity mark as the name is typed, and are empty with no name (the
    // Agent tile used to show "S", from the word Swarm).
    const tiles = () => page.evaluate(() => ({ agentImg: getComputedStyle(document.getElementById('create-kind-agent-face')).backgroundImage,
      agentText: document.getElementById('create-kind-agent-face').textContent,
      swarmImgs: [...document.querySelectorAll('#create-kind-swarm-face .swd')].map((d) => { const im = d.querySelector('image'); return im ? im.getAttribute('href') : ''; }) }));
    await page.fill('#create-name', '');
    await page.dispatchEvent('#create-name', 'input');
    const empty2 = await tiles();
    await page.fill('#create-name', 'Nadia');
    await page.dispatchEvent('#create-name', 'input');
    await page.waitForTimeout(100);
    const named2 = await tiles();
    const mark2 = await page.evaluate(() => document.getElementById('genav').toDataURL('image/png'));
    chk(empty2.agentImg === 'none' && empty2.agentText === '' && empty2.swarmImgs.every((x) => !x || !/data:/.test(x)),
      'S2b with no name the tiles are empty, like the identity ring (no stand-in letter)', JSON.stringify(empty2).slice(0, 300));
    chk(named2.agentImg.includes(mark2.slice(0, 60)) && named2.swarmImgs.length === 3 && named2.swarmImgs.every((x) => x.includes(mark2.slice(0, 60))),
      'S2b typing a name puts the identity mark on the Agent tile and every Swarm circle', JSON.stringify({ a: named2.agentImg.slice(0, 60), n: named2.swarmImgs.length }));
    // S2c (#3946 review round 2): the form opened AGAIN starts empty. openCreate clears the name without an input
    // event and used to leave the last agent's mark on both tiles.
    await openForm('swarm');
    const again2 = await tiles();
    chk(again2.agentImg === 'none' && again2.swarmImgs.every((x) => !x || !/data:/.test(x)),
      'S2c a reopened form shows empty tiles, not the last agent\'s mark', JSON.stringify({ a: again2.agentImg.slice(0, 60), s: again2.swarmImgs.map((x) => String(x).slice(0, 30)) }));
    await page.fill('#create-name', 'Nadia');
    await page.dispatchEvent('#create-name', 'input');
    if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await (await page.$('#cstep-name')).screenshot({ path: path.join(SHOTS, 'create.png') }); }

    // S3: the slider moves the value and the warning (helpers plus the lead); the limit shows unrounded.
    await page.fill('#create-swarm-max', '9');
    await page.dispatchEvent('#create-swarm-max', 'input');
    await page.fill('#create-swarm-cap', '9');
    await page.dispatchEvent('#create-swarm-cap', 'input');
    const s3 = await page.evaluate(() => ({ v: document.getElementById('create-swarm-max-v').textContent, warn: document.querySelector('#create-swarm-warn span:last-child').textContent,
      explain: document.getElementById('create-swarm-explain').textContent,
      cap: document.getElementById('create-swarm-cap-v').textContent, circles: document.querySelectorAll('#create-kind-swarm-face .swd').length }));
    // #3946 items 3, 7, 8: one circle per helper past the old seven; Josh's words with the slider's numbers.
    chk(s3.v === '9' && s3.warn === 'With all 9 helpers active, the swarm can use roughly 10 times as many tokens as a single agent.'
      && s3.explain === 'The lead agent brings in up to 9 helpers when parts of a task can be done at the same time. Otherwise, it works alone.'
      && s3.cap === '9,000,000' && s3.circles === 9, 'S3 the slider moves the value, Josh\'s explainer and warning (its numbers), and the cluster past seven (#3946)', JSON.stringify(s3));
    // S3c CONTROL for S33: on an account whose allowance cannot be read as tokens, the limit is in tokens under Josh's
    // heading, with no allowance subtext and no percentage.
    chk(await page.evaluate(() => document.getElementById('create-swarm-cap-sub').hidden
      && document.querySelector('label[for="create-swarm-cap"]').textContent === 'Daily usage limit'
      && !/%/.test(document.getElementById('create-swarm-cap-v').textContent)),
    'S3c uncalibrated: "Daily usage limit" in tokens, no allowance words and no percentage (#3946)');
    // S3b (#3946 item 4): every circle whole at every count, 2 to 10: inside its box and clear of every other circle.
    const whole = await page.evaluate(() => {
      const bad = [];
      for (let n = 2; n <= 10; n += 1) {
        const host = document.createElement('div');
        // Every helper working, so each circle carries its gold ring: the ring must stay inside the circle too.
        host.innerHTML = swarmCluster({ name: 'Nadia', swarm: { maxHelpers: n, activeHelpers: n } }, 44, {});
        document.body.appendChild(host);
        const box = host.querySelector('.swc').getBoundingClientRect();
        // The drawn extent of each circle INCLUDING its lit ring and edge strokes (the <g>'s box).
        const cs = [...host.querySelectorAll('.swd')].map((d) => { const r = d.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, r: r.width / 2, b: r }; });
        if (cs.length !== n) bad.push(n + ': ' + cs.length + ' circles');
        for (const c of cs) if (c.b.left < box.left - 0.5 || c.b.top < box.top - 0.5 || c.b.right > box.right + 0.5 || c.b.bottom > box.bottom + 0.5) bad.push(n + ': a circle leaves the box');
        for (let i = 0; i < cs.length; i += 1) for (let j = i + 1; j < cs.length; j += 1) {
          if (Math.hypot(cs[i].x - cs[j].x, cs[i].y - cs[j].y) < cs[i].r + cs[j].r - 0.25) bad.push(n + ': circles ' + i + ' and ' + j + ' overlap');
        }
        host.remove();
      }
      return bad;
    });
    chk(whole.length === 0, 'S3b every count from 2 to 10 draws whole circles: none overlaps another or leaves the box (#3946)', JSON.stringify(whole.slice(0, 5)));

    // S4: the create request carries the contract fields, Claude as provider, and the picker model and account (#3946).
    const formPick = await page.evaluate(() => ({ model: document.getElementById('create-model').value, account: document.getElementById('create-account').value }));
    await page.evaluate(() => document.getElementById('create-go').click());
    chk(await waitFor(page, () => true, null, 100) && await (async () => { for (let i = 0; i < 20 && !createBody; i++) await page.waitForTimeout(150); return !!createBody; })()
      && createBody.kind === 'swarm' && createBody.maxHelpers === 9 && createBody.dailyTokenLimit === 9000000 && createBody.provider === 'anthropic'
      /* #3946 review: the picker's model and account travel as an Agent's do: sent when chosen, absent when empty. */
      && (formPick.model ? createBody.model === formPick.model : !('model' in createBody))
      && (formPick.account ? createBody.account === formPick.account : !('account' in createBody)),
      'S4 Make this swarm sends kind, maxHelpers, dailyTokenLimit, Claude as its provider, and the picker\'s model and account as an Agent would (#3946)', JSON.stringify({ createBody, formPick }));
    // S4b CONTROL: back to Agent, the request carries none of them.
    createBody = null;
    await openForm();
    await page.evaluate(() => document.getElementById('create-go').click());
    for (let i = 0; i < 20 && !createBody; i++) await page.waitForTimeout(150);
    chk(!!createBody && !('kind' in createBody) && !('maxHelpers' in createBody) && await page.evaluate(() => document.getElementById('create-model-field').hidden === false),
      'S4b a plain Agent sends no swarm fields and shows the model picker', JSON.stringify(createBody));
    // S4c CONTROL (#3946): back on Agent, the providers the swarm greyed are theirs again (OpenAI selectable).
    chk(await page.evaluate(() => { const o = [...document.getElementById('create-provider').options].find((x) => x.value === 'openai');
      return !!o && !o.disabled && o.dataset.off !== 'Swarms run on Claude for now' && o.dataset.swarmGated === undefined; }),
      'S4c a plain Agent gets OpenAI back: the swarm greying is undone');
    // S33 (#3946 items 9, 10): on a calibrated account the limit is a % of the weekly allowance: Josh's subtext, a
    // low default (3%), and the request carries the % and the tokens it is worth today.
    calibrated = true;
    await page.evaluate(() => loadCreateExtras());
    await openForm('swarm');
    const s33 = await waitFor(page, () => !document.getElementById('create-swarm-cap-sub').hidden, null, 8000)
      && await page.evaluate(() => ({ v: document.getElementById('create-swarm-cap-v').textContent,
        aria: document.getElementById('create-swarm-cap').getAttribute('aria-valuetext'),
        sub: document.getElementById('create-swarm-cap-sub').textContent }));
    chk(!!s33 && s33.v === '3%' && s33.aria === '3% of your weekly allowance'
      && s33.sub === 'Choose how much of your weekly allowance this swarm can use in one day.',
    'S33 calibrated: the limit is a % of the weekly allowance, 3% by default, with Josh\'s words (#3946)', JSON.stringify(s33));
    // S33b (#3946 review): the account list changes under the slider without a repaint (it can be refilled with no
    // change event). Create sends nothing, shows the slider in the unit it now has, and says why; S33 below is the
    // control, the same button with the unit in step.
    const s33saved = await page.evaluate(() => { const k = CREATE_ACCOUNTS.map((x) => x.weeklyTokensPerPoint); CREATE_ACCOUNTS.forEach((x) => { x.weeklyTokensPerPoint = null; }); return k; });
    createBody = null;
    await page.evaluate(() => document.getElementById('create-go').click());
    await page.waitForTimeout(800);
    const s33b = await page.evaluate(() => ({ mode: document.getElementById('create-swarm-cap').dataset.mode, msg: document.getElementById('create-msg').textContent }));
    chk(!createBody && s33b.mode === 'tok' && /changed with the account/.test(s33b.msg),
      'S33b the unit changed under the slider: nothing is sent, the slider shows tokens, and the page says why (#3946)', JSON.stringify({ s33b, createBody }));
    await page.evaluate((k) => { CREATE_ACCOUNTS.forEach((x, i) => { x.weeklyTokensPerPoint = k[i]; }); swarmCreatePaint(); }, s33saved);
    await waitFor(page, () => document.getElementById('create-swarm-cap').dataset.mode === 'pct', null, 8000);
    await page.fill('#create-swarm-cap', '5');
    await page.dispatchEvent('#create-swarm-cap', 'input');
    createBody = null;
    await page.evaluate(() => document.getElementById('create-go').click());
    for (let i = 0; i < 20 && !createBody; i++) await page.waitForTimeout(150);
    chk(!!createBody && createBody.dailyAllowancePct === 5 && createBody.dailyTokenLimit === 5000000,
      'S33 the request carries dailyAllowancePct 5 and the 5,000,000 tokens it is worth (#3946)', JSON.stringify(createBody));
    calibrated = false;

    // S5: the board card. The crew is its cluster (min(max, 7) circles, the badge working/most, the Swarm line);
    // Rex stays a plain face (the control).
    await page.evaluate(() => showTab('agents'));
    chk(await waitFor(page, () => !!document.querySelector('#grid [data-agent="crew"] clipPath[id^="swc-"]'), null, 8000), 'S5 precondition: the crew card is drawn as a cluster');
    const s5 = await page.evaluate(() => {
      const c = document.querySelector('#grid [data-agent="crew"]'), r = document.querySelector('#grid [data-agent="rex"]');
      return { circles: c.querySelectorAll('clipPath[id^="swc-"]').length, badge: [...c.querySelectorAll('.agauge text')].map((t) => t.textContent).join(' '),
        meta: c.querySelector('.ameta') && c.querySelector('.ameta').textContent, rexCluster: !!r.querySelector('clipPath[id^="swc-"]') };
    });
    // #3946 item 15: no "3/5" count on the card any more; the lit circles and the Swarm line say it.
    chk(s5.circles === 5 && s5.badge === '' && s5.meta === 'Swarm · 3 of 5 helpers working' && !s5.rexCluster, 'S5 the swarm card: five circles, no count badge, and its Swarm line; Rex stays a plain face (#3946)', JSON.stringify(s5));
    if (SHOTS) await (await page.$('#grid')).screenshot({ path: path.join(SHOTS, 'board.png') });
    // S31 (#3946 item 15): ONE swarm avatar on all three views. The list row and the org chart node draw the same
    // circles as the grid card (one per helper, the same picture source in each), with no count badge and nothing
    // clipping them. The list used to show one faded bubble and the org chart a single face.
    const drawn = (sel) => page.evaluate((sel) => {
      const host = document.querySelector(sel);
      if (!host) return null;
      const gs = [...host.querySelectorAll('.swd')];
      const src = gs.map((g) => { const im = g.querySelector('image'); if (im) return 'img:' + im.getAttribute('href'); const c = g.querySelector('circle'); return 'tint:' + (c ? c.style.fill : ''); });
      let clip = false;
      const box = host.querySelector('.swc, svg') && (host.querySelector('.swc') || host).getBoundingClientRect();
      for (let el = host.querySelector('.swc'); el && el !== host.parentElement; el = el.parentElement) {
        const cs = getComputedStyle(el);
        if (cs.overflow !== 'visible' && el !== host.querySelector('.swc')) {
          const r = el.getBoundingClientRect();
          if (box && (box.width > r.width + 1 || box.height > r.height + 1)) clip = true;
          if (cs.borderRadius && cs.borderRadius !== '0px' && el.contains(host.querySelector('.swc'))) clip = true;
        }
      }
      return { circles: gs.length, src: [...new Set(src)], badge: !!host.querySelector('.swb') || /\d\/\d/.test([...host.querySelectorAll('svg text')].map((t) => t.textContent).join(' ')), clip };
    }, sel);
    const gridDraw = await drawn('#grid [data-agent="crew"]');
    await page.click('[data-scope="agents"] .vt[data-layout="list"]');
    await page.waitForTimeout(500);
    const listDraw = await drawn('[data-agent="crew"].lrow .lav, .lrow[data-agent="crew"] .lav');
    await page.click('[data-scope="agents"] .vt[data-layout="org"]');
    await page.waitForTimeout(800);
    const orgDraw = await drawn('.onode[data-agent="crew"] .face');
    await page.click('[data-scope="agents"] .vt[data-layout="grid"]');
    await page.waitForTimeout(400);
    const same = (x) => x && x.circles === 5 && !x.badge && !x.clip && gridDraw && JSON.stringify(x.src) === JSON.stringify(gridDraw.src);
    chk(same(listDraw), 'S31 the list row draws the swarm as the grid does: five circles, the same picture, no badge, not clipped (#3946)', JSON.stringify({ gridDraw, listDraw }));
    chk(same(orgDraw), 'S31 the org chart node draws the swarm as the grid does: five circles, the same picture, no badge, not clipped (#3946)', JSON.stringify({ gridDraw, orgDraw }));

    // S40 (#4040, Josh: the connecting line "goes above agent clusters avatars"): no wire reaches into any node's
    // picture. A cluster has no opaque disc behind it, so z-order cannot hide a wire there (the page's wires are
    // already under the nodes, which is why elementFromPoint cannot see this); the wire has to stop at the edge.
    // Measured on a branch: a swarm under the hub, an agent under it, and a swarm at the end of the branch.
    orgBranch = true;
    await page.click('[data-scope="agents"] .vt[data-layout="org"]');
    /* Every agent has a wire to the hub before the branch arrives (reportsTo rides the next /api/status poll), so
       wait until the branch is DRAWN: rex's wire starts nearer crew than the hub, and crew2's nearer rex. */
    chk(await waitFor(page, () => {
      const map = document.getElementById('orgmap');
      const svg = map && map.querySelector('svg');
      const w = (n) => map.querySelector('line[data-for="' + n + '"]');
      const c = (sel) => { const e = map.querySelector(sel); if (!e) return null; const b = e.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; };
      if (!svg || !w('rex') || !w('crew2')) return false;
      const r = svg.getBoundingClientRect(), vb = svg.viewBox.baseVal, k = vb && vb.width ? r.width / vb.width : 1;
      const start = (l) => ({ x: r.left + Number(l.getAttribute('x1')) * k, y: r.top + Number(l.getAttribute('y1')) * k });
      const hub = c('.hub'), crew = c('.onode[data-agent="crew"]'), rex = c('.onode[data-agent="rex"]');
      if (!hub || !crew || !rex) return false;
      const d = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
      return d(start(w('rex')), crew) < d(start(w('rex')), hub) && d(start(w('crew2')), rex) < d(start(w('crew2')), hub);
    }, null, 20000), 'S40 precondition: the branch is drawn (rex wired from crew, crew2 from rex), not the flat ring');
    await page.waitForTimeout(1500);   // let the layout settle; the read below is one frame either way
    /* Measured against what is DRAWN: every circle of every cluster, and every agent's disc. A wire may not come
       within a drawn circle (a pixel of antialiasing allowed). */
    const s40 = await page.evaluate(() => {
      const map = document.getElementById('orgmap');
      const svg = map.querySelector('svg');
      const r = svg.getBoundingClientRect(), vb = svg.viewBox.baseVal, k = vb && vb.width ? r.width / vb.width : 1;
      const at = (x, y) => ({ x: r.left + Number(x) * k, y: r.top + Number(y) * k });
      const round = (e) => { const b = e.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2, r: Math.min(b.width, b.height) / 2 }; };
      const drawn = [];
      for (const n of map.querySelectorAll('.onode')) {
        const circles = [...n.querySelectorAll('.face > .swc .swd')];
        if (circles.length) for (const g of circles) drawn.push({ who: n.dataset.agent + ' circle', ...round(g) });
        else drawn.push({ who: n.dataset.agent + ' disc', ...round(n.querySelector('.face')) });
      }
      const wires = [...map.querySelectorAll('line[data-for]')].filter((l) => l.getAttribute('visibility') !== 'hidden')
        .map((l) => ({ who: l.dataset.for, a: at(l.getAttribute('x1'), l.getAttribute('y1')), b: at(l.getAttribute('x2'), l.getAttribute('y2')) }));
      const dist = (p, a, b) => { const dx = b.x - a.x, dy = b.y - a.y, L2 = dx * dx + dy * dy;
        const t = L2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L2)) : 0;
        return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy)); };
      /* Every cluster circle, and the discs at the wire's own two ends: an unrelated agent's opaque disc hides a
         wire passing under it, which is not what #4040 is about. */
      const ends = (w) => [w.who, ({ rex: 'crew', crew2: 'rex' })[w.who]];
      const into = [];
      for (const w of wires) for (const c of drawn) {
        if (c.who.endsWith(' disc') && !ends(w).includes(c.who.split(' ')[0])) continue;
        const d = dist(c, w.a, w.b); if (d < c.r - 1) into.push(w.who + ' into ' + c.who + ' ' + d.toFixed(1) + '<' + c.r.toFixed(1));
      }
      /* And both ends reach their pictures: a wire ending well short of its node reads as detached. The child
         end is the wire's own node; the parent end is the branch's (rex under crew, crew2 under rex). */
      const parentOf = { rex: 'crew', crew2: 'rex' };
      const short = (who, p) => { const own = drawn.filter((c) => c.who.startsWith(who + ' '));
        return Math.min(...own.map((c) => Math.hypot(c.x - p.x, c.y - p.y) - c.r)); };
      const gap = [];
      for (const w of wires) {
        const near = short(w.who, w.b);
        if (!(near < 6)) gap.push(w.who + ' ends ' + near.toFixed(1) + 'px short of ' + w.who);
        if (parentOf[w.who]) { const far = short(parentOf[w.who], w.a); if (!(far < 6)) gap.push(w.who + ' starts ' + far.toFixed(1) + 'px short of ' + parentOf[w.who]); }
      }
      return { wires: wires.map((w) => w.who), clusters: [...new Set(drawn.filter((c) => c.who.endsWith('circle')).map((c) => c.who.split(' ')[0]))], into, gap };
    });
    chk(s40.clusters.includes('crew') && s40.clusters.includes('crew2') && ['crew', 'rex', 'crew2'].every((w) => s40.wires.includes(w)),
      'S40 precondition: two clusters on the chart, and a wire to each of crew, rex and crew2', JSON.stringify(s40));
    chk(s40.into.length === 0, 'S40 no wire runs into a drawn circle or disc: each stops at the node\'s edge (#4040)', JSON.stringify(s40.into));
    chk(s40.gap.length === 0, 'S40 and each wire still reaches both its nodes: neither end is more than 6px short of its picture', JSON.stringify(s40.gap));
    orgBranch = false;
    await page.click('[data-scope="agents"] .vt[data-layout="grid"]');
    /* The reset rides the next /api/status poll: wait until it has landed (crew2 back to four circles) so no later
       arm reads S40's branch or its two-helper crew2. */
    chk(await waitFor(page, () => document.querySelectorAll('#grid [data-agent="crew2"] .swd').length === 4, null, 20000),
      'S40 teardown: the next poll has put crew2 back to four helpers', await page.evaluate(() => document.querySelectorAll('#grid [data-agent="crew2"] .swd').length));
    // S41 (#4052, Josh: hovering other agents on the org chart makes the cluster icons "jiggle and shift about maybe 1
    // or 2 pixels"): hovering any agent moves no cluster's box (the hovered one included), and no pixel of a cluster it
    // is not on (its face: swarmLayout scales the circles inside the node's box). The pixels are the point: a box that
    // does not move can still be drawn a pixel over (a re-rasterized layer), which a getBoundingClientRect guard
    // alone cannot see. Pixels are DECODED and compared, not the PNG bytes (two encodings of identical pixels
    // differ), and a difference of 2/255 or less is ignored as rendering noise; the shift this guards measured 9.
    // (A hovered cluster's own pixels change by design: it goes from half to full strength.)
    await page.click('[data-scope="agents"] .vt[data-layout="org"]');
    await page.mouse.move(2, 2);
    const clusters = ['crew', 'crew2'];
    /* The cluster element itself, not the face around it: the face is border-box, so a border or padding planted on
       hover leaves its box alone and squeezes the cluster inside it. */
    const boxes = () => page.evaluate((cs) => cs.map((c) => { const f = document.querySelector('.onode[data-agent="' + c + '"] .face > .swc');
      if (!f) return c + ':none'; const b = f.getBoundingClientRect(); return c + ':' + [b.x, b.y, b.width, b.height].map((v) => +v.toFixed(3)).join(','); }).join(' '), clusters);
    let settled = false;
    for (let i = 0; i < 40 && !settled; i += 1) { const a = await boxes(); await page.waitForTimeout(500); settled = a === await boxes(); }
    chk(settled, 'S41 precondition: the org chart has settled (the clusters stopped moving on their own)');
    const drawnAsClusters = await page.evaluate((cs) => cs.every((c) => document.querySelectorAll('.onode[data-agent="' + c + '"] .face > .swc .swd').length >= 2), clusters);
    chk(drawnAsClusters, 'S41 precondition: crew and crew2 are drawn as clusters, so the comparison below is of clusters');
    if (settled && drawnAsClusters) {
      /* No status poll lands while comparing: a poll can repaint the chart (new pictures), which would read as a shift
         that no hover caused. Held here, released below. */
      holdStatus = true;
      try {
        await page.waitForTimeout(600);
        /* A poll already past the hold when it was set can still land; the count and the scroll offsets (the boxes are
           viewport-relative, and a screenshot or hover can scroll) are read now and again after the comparison. */
        const answeredAt = statusAnswered;
        const scrollOf = () => page.evaluate(() => { const m = document.getElementById('orgmap'); const w = m && m.parentElement;
          return [window.scrollX, window.scrollY, w ? w.scrollLeft : 0, w ? w.scrollTop : 0].join(','); });
        const scrollAt = await scrollOf();
        const compared = [];
        /* Anything the hovered node paints within 1px of the compared face counts as lying over it: at exactly
           touching, a sub-pixel difference would otherwise decide the gate from run to run. */
        const COVER_SLACK = 1;
        const shot = (c) => page.locator('.onode[data-agent="' + c + '"] .face').screenshot();
        /* The largest per-channel difference between two captures, decoded in the page (a size change counts as 255). */
        const NOISE = 2;
        const worst = (a, b) => page.evaluate(async ([x, y]) => {
          const load = (s) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = 'data:image/png;base64,' + s; });
          const A = await load(x), B = await load(y);
          if (A.width !== B.width || A.height !== B.height) return 255;
          const cv = document.createElement('canvas'); cv.width = A.width; cv.height = A.height; const g = cv.getContext('2d');
          g.drawImage(A, 0, 0); const da = g.getImageData(0, 0, A.width, A.height).data;
          g.clearRect(0, 0, A.width, A.height); g.drawImage(B, 0, 0); const db = g.getImageData(0, 0, A.width, A.height).data;
          let m = 0;
          for (let i = 0; i < da.length; i += 1) if (i % 4 !== 3) m = Math.max(m, Math.abs(da[i] - db[i]));
          return m;
        }, [a.toString('base64'), b.toString('base64')]);
        const base = {};
        for (const c of clusters) base[c] = await shot(c);
        const baseBoxes = await boxes();
        await page.waitForTimeout(400);
        const again = [];
        for (const c of clusters) again.push(await worst(base[c], await shot(c)));
        chk(again.every((d) => d <= NOISE), 'S41 CONTROL: two captures of each untouched cluster match, so a difference below means something moved', JSON.stringify(again));
        const moved = [];
        for (const who of ['rex', 'crew', 'crew2']) {
          await page.hover('.onode[data-agent="' + who + '"]');
          await page.waitForTimeout(400);   // the hover's .12s transitions have finished
          const nowBoxes = await boxes();
          if (nowBoxes !== baseBoxes) moved.push('hovering ' + who + ': a cluster\'s box moved ' + nowBoxes);
          for (const c of clusters) {
            if (c === who) continue;
            /* The hovered node is raised (z-index 2): anything it paints (callout, ring, badges) lying over the compared
               area is not a shift. Its painted extent is the union of it and every element inside it. */
            const covered = await page.evaluate(([w, c2, m]) => {
              const n = document.querySelector('.onode[data-agent="' + w + '"]'), f = document.querySelector('.onode[data-agent="' + c2 + '"] .face');
              if (!n || !f) return false;
              const b = f.getBoundingClientRect();
              /* What an element paints can reach past its box: a box-shadow (the working glow is about 21px) and an
                 outline. Each box grows by that reach before the overlap test, so a glow over a neighbour is cover.
                 Only those two are modelled (a box that grows, from a border or a scale, already shows in the rects); paint
                 that spills past a box some other way, such as a filter drop-shadow, must be added here, or S41 will read it
                 as a shift. */
              const reach = (e) => { const cs = getComputedStyle(e); let r = 0;
                if (cs.boxShadow && cs.boxShadow !== 'none') for (const sh of cs.boxShadow.split(/,(?![^(]*\))/)) {
                  const px = (sh.match(/-?[\d.]+px/g) || []).map(parseFloat);
                  r = Math.max(r, Math.abs(px[0] || 0) + Math.abs(px[1] || 0) + (px[2] || 0) + Math.max(0, px[3] || 0));
                }
                if (cs.outlineStyle !== 'none') r = Math.max(r, (parseFloat(cs.outlineWidth) || 0) + Math.max(0, parseFloat(cs.outlineOffset) || 0));
                return r; };
              return [n, ...n.querySelectorAll('*')].some((e) => { const a = e.getBoundingClientRect(), g = reach(e) + m;
                return a.width > 0 && a.height > 0 && a.left - g < b.right && b.left < a.right + g && a.top - g < b.bottom && b.top < a.bottom + g; });
            }, [who, c, COVER_SLACK]);
            if (!covered) {
              compared.push(who + '>' + c);
              const d = await worst(base[c], await shot(c)); if (d > NOISE) moved.push('hovering ' + who + ': ' + c + '\'s pixels moved by up to ' + d + '/255');
            }
          }
          await page.mouse.move(2, 2);
          await page.waitForTimeout(400);
        }
        const scrollEnd = await scrollOf(), answeredEnd = statusAnswered;
        chk(answeredEnd === answeredAt && scrollEnd === scrollAt,
          'S41 precondition: no status poll landed and nothing scrolled during the comparison', JSON.stringify({ answeredAt, answeredEnd, scrollAt, scrollEnd }));
        chk(compared.includes('crew2>crew'), 'S41 precondition: the pair the jiggle was reproduced on (hovering crew2, crew) was compared, not skipped as covered', JSON.stringify(compared));
        chk(moved.length === 0, 'S41 hovering an agent moves no cluster\'s box, nor a pixel of a cluster it is not on (#4052)', JSON.stringify(moved));
      } finally { holdStatus = false; }   // released even if a hover or capture throws
    }
    await page.click('[data-scope="agents"] .vt[data-layout="grid"]');
    await page.waitForTimeout(400);

    // S6: the swarm's page shows its panel; Rex's page does not (the control).
    await page.evaluate(() => document.querySelector('#grid [data-agent="rex"]').click());
    await page.waitForTimeout(600);
    chk(await page.evaluate(() => document.getElementById('d-swarm-panel').hidden === true && document.getElementById('d-swarm').hidden === true), 'S6 CONTROL: an ordinary agent\'s page has no swarm panel');
    chk(await page.evaluate(() => document.getElementById('d-nav-swarm').hidden === true && getComputedStyle(document.getElementById('d-nav-swarm')).display === 'none'), 'S42 CONTROL: an ordinary agent has no Swarm Settings box (#4433)');
    chk(await page.evaluate(() => !document.getElementById('d-provider').closest('.frow').hidden), 'S19 CONTROL: an ordinary agent\'s page offers the provider switch');
    await page.evaluate(() => showTab('agents'));
    await page.waitForTimeout(300);
    await page.evaluate(() => document.querySelector('#grid [data-agent="crew"]').click());
    chk(await waitFor(page, () => !document.getElementById('d-swarm-panel').hidden), 'S6 the swarm\'s page shows its controls');
    // S42 (#4433, #3946 item 14): the controls are out of the header, behind a Swarm Settings box under the four-pack
    // that says the state in colour and in words.
    const s42 = await page.evaluate(() => { const b = document.getElementById('d-nav-swarm'); const pack = document.querySelector('#d-nav .dnav-pack');
      return { shown: !b.hidden && b.getBoundingClientRect().height > 0, below: !!pack && b.getBoundingClientRect().top >= pack.getBoundingClientRect().bottom,
        word: document.getElementById('d-nav-swarm-word').textContent, st: b.dataset.st, inHeader: !!document.querySelector('.dhead #d-swarm-panel, .dhead .swcard'),
        viewHidden: document.getElementById('d-sec-swarm').hidden }; });
    chk(s42.shown && s42.below && s42.word === 'Active' && s42.st === 'active' && !s42.inHeader && s42.viewHidden,
      'S42 a swarm has a Swarm Settings box below the four-pack saying Active, and no swarm control in the header', JSON.stringify(s42));
    /* Review round 5: the accessible NAME, as a screen reader computes it, not the text of one span (a .snav rule hid the
       first version's spoken copy while this span still read "Active"). */
    chk(await page.getByRole('button', { name: /^Swarm Settings\s*Active$/ }).count() === 1, 'S42 a screen reader hears the state: the box is named "Swarm Settings Active"',
      await page.evaluate(() => document.getElementById('d-nav-swarm').textContent.replace(/\s+/g, ' ').trim()));
    await openSwarm();
    // S30 (#3946, now #4433): three state cards, each saying what it does, as one radio group; Active is chosen.
    const s30 = await page.evaluate(() => ({ group: document.getElementById('d-swarm-states').getAttribute('role'),
      cards: [...document.querySelectorAll('#d-swarm-states .swcard')].map((c) => [c.getAttribute('role'), c.dataset.st, c.getAttribute('aria-checked'), c.tabIndex, c.textContent.replace(/\s+/g, ' ').trim()]),
      maxLabel: document.querySelector('label[for="d-swarm-max"]').textContent }));
    chk(s30.group === 'radiogroup' && s30.cards.length === 3 && s30.cards.every((c) => c[0] === 'radio')
      && s30.cards[0][1] === 'active' && s30.cards[0][2] === 'true' && s30.cards[0][3] === 0 && s30.cards[1][3] === -1
      && /Takes work\. Brings in helpers/.test(s30.cards[0][4]) && /Takes nothing new\. Anything already in progress finishes\./.test(s30.cards[1][4])
      && /unfinished work is dropped\. It stays stopped until you set it to Active\./.test(s30.cards[2][4]) && s30.maxLabel === 'Maximum helpers',
      'S30 three state cards in a radio group say what each does; Active is chosen and the one tab stop (#4433)', JSON.stringify(s30));
    chk(await page.evaluate(() => document.getElementById('d-provider').closest('.frow').hidden), 'S19 a swarm\'s page offers no provider switch (it runs on Claude only)');
    const s6 = await page.evaluate(() => ({ active: cardChecked('active'), today: document.getElementById('d-swarm-today').textContent,
      limit: document.getElementById('d-swarm-limit').textContent, bar: document.getElementById('d-swarm-bar').style.width, max: document.getElementById('d-swarm-max').value,
      confirm: document.getElementById('d-swarm-confirm').hidden, head: document.querySelectorAll('#d-swarm .swd').length }));
    chk(s6.active && s6.today === '2,461,380 tokens' && s6.limit === 'of 6,000,000 limit' && /^41(\.0)?%$/.test(s6.bar) && s6.max === '5' && s6.confirm && s6.head === 5,
      'S6 Active, Today in full with its bar, Most helpers at 5, no stop question open, the header cluster', JSON.stringify(s6));
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'page.png') });

    // S7: the controls send the contract's requests.
    sent.length = 0;
    await page.click('#d-swarm-states .swcard[data-st="paused"]');
    await waitFor(page, () => true, null, 50);
    for (let i = 0; i < 20 && !sent.length; i++) await page.waitForTimeout(100);
    chk(sent[0] && sent[0].method === 'PUT' && sent[0].url === '/api/agent/crew/swarm' && sent[0].body.active === false, 'S7 Paused sends PUT /api/agent/crew/swarm { active: false }', JSON.stringify(sent[0]));
    await page.click('#d-swarm-states .swcard[data-st="active"]');
    for (let i = 0; i < 20 && sent.length < 2; i++) await page.waitForTimeout(100);
    chk(sent[1] && sent[1].body.active === true, 'S7 Active sends PUT { active: true }', JSON.stringify(sent[1]));
    // S43 (#4433): the arrow keys MOVE between the cards and pick nothing (a native radio would pick, and a pick applies
    // at once); Space picks. CONTROL: the Space press does send, so the silence before it is the keys, not a dead page.
    await waitFor(page, () => SWARM_BUSY === null && cardChecked('active'), null, 6000);
    const before43 = sent.length;
    await page.focus('#d-swarm-states .swcard[data-st="active"]');
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(400);
    const s43 = await page.evaluate(() => ({ focus: document.activeElement && document.activeElement.dataset.st, active: cardChecked('active') }));
    chk(s43.focus === 'paused' && s43.active && sent.length === before43, 'S43 an arrow key moves to Paused and sends nothing', JSON.stringify({ s43, sent: sent.slice(before43) }));
    await page.keyboard.press(' ');
    for (let i = 0; i < 20 && sent.length === before43; i++) await page.waitForTimeout(100);
    chk(sent.length === before43 + 1 && sent[before43].body.active === false, 'S43 CONTROL: Space picks Paused and sends it', JSON.stringify(sent.slice(before43)));
    chk(await waitFor(page, () => document.getElementById('d-nav-swarm-word').textContent === 'Paused' && document.getElementById('d-nav-swarm').dataset.st === 'paused', null, 8000),
      'S43 the Swarm Settings box now says Paused', await page.evaluate(() => document.getElementById('d-nav-swarm-word').textContent));
    await page.click('#d-swarm-states .swcard[data-st="active"]');
    await waitFor(page, () => SWARM_BUSY === null && cardChecked('active') && document.getElementById('d-nav-swarm-word').textContent === 'Active', null, 8000);
    /* fill() fires its own change, so the requests are found by what they are, not by position. */
    const find = (pred) => sent.find(pred);
    await page.fill('#d-swarm-max', '8');
    for (let i = 0; i < 20 && !find((q) => q.method === 'PUT' && q.body.maxHelpers === 8); i++) await page.waitForTimeout(100);
    chk(!!find((q) => q.method === 'PUT' && q.url === '/api/agent/crew/swarm' && q.body.maxHelpers === 8), 'S7 Most helpers sends PUT { maxHelpers: 8 }', JSON.stringify(sent));
    // S11: the engine answers a change with its SETTINGS only; Today and the lit circles must not blank.
    // Polls are held, so only the merge can keep today's numbers on screen.
    holdStatus = true;
    await page.fill('#d-swarm-max', '6');
    for (let i = 0; i < 20 && !find((q) => q.body.maxHelpers === 6); i++) await page.waitForTimeout(100);
    await page.waitForTimeout(300);
    const s11 = await page.evaluate(() => ({ today: document.getElementById('d-swarm-today').textContent, lit: document.querySelectorAll('#d-swarm .swd.on').length }));
    holdStatus = false;
    chk(s11.today === '2,461,380 tokens' && s11.lit === 3, 'S11 after a change, Today and the working circles keep today\'s numbers', JSON.stringify(s11));
    // S13: the daily limit can be raised on the page (the create form's hint promises it).
    await page.fill('#d-swarm-cap', '12');
    for (let i = 0; i < 20 && !find((q) => q.body.dailyTokenLimit === 12000000); i++) await page.waitForTimeout(100);
    chk(!!find((q) => q.method === 'PUT' && q.body.dailyTokenLimit === 12000000), 'S13 the page raises the daily limit: PUT { dailyTokenLimit: 12000000 }', JSON.stringify(sent.slice(-2)));
    // S13b: a limit that is not a whole million shows exactly, and the slider says its value in words.
    crewSwarm = { ...crewSwarm, dailyTokenLimit: 2500000 };
    await page.evaluate(() => document.getElementById('d-swarm-cap').blur());
    chk(await waitFor(page, () => document.getElementById('d-swarm-cap-v').textContent === '2,500,000 tokens', null, 8000)
      && await page.evaluate(() => document.getElementById('d-swarm-cap').getAttribute('aria-valuetext') === '2,500,000 tokens a day'),
      'S13b a 2,500,000 limit shows as 2,500,000 tokens, and the slider is spoken in tokens', await page.evaluate(() => document.getElementById('d-swarm-cap-v').textContent));
    crewSwarm = { ...crewSwarm, dailyTokenLimit: 6000000 };
    // S34 (#3946): on a calibrated account the swarm's page shows its limit as a % of the weekly allowance, with
    // Josh's subtext, and a change sends the % (the engine turns it into tokens). S13 above is the tokens control.
    crewSwarm = { ...crewSwarm, dailyTokenLimit: 4000000, dailyAllowancePct: 4, allowanceCalibrated: true, tokensPerPoint: 1000000 };
    await page.evaluate(() => document.getElementById('d-swarm-cap').blur());
    chk(await waitFor(page, () => document.getElementById('d-swarm-cap-v').textContent === '4%' && !document.getElementById('d-swarm-cap-sub').hidden, null, 8000)
      && await page.evaluate(() => document.getElementById('d-swarm-cap').getAttribute('aria-valuetext') === '4% of your weekly allowance'),
    'S34 calibrated: the page shows 4% of the weekly allowance with Josh\'s subtext', await page.evaluate(() => document.getElementById('d-swarm-cap-v').textContent));
    await page.fill('#d-swarm-cap', '7');
    for (let i = 0; i < 20 && !find((q) => q.body.dailyAllowancePct === 7); i++) await page.waitForTimeout(100);
    chk(!!find((q) => q.method === 'PUT' && q.body.dailyAllowancePct === 7 && !('dailyTokenLimit' in q.body)),
      'S34 moving it sends PUT { dailyAllowancePct: 7 } and no token number', JSON.stringify(sent.slice(-2)));
    // S34b: a limit set in tokens on a calibrated account shows "about" the % it is worth, never a % as if chosen.
    crewSwarm = { ...crewSwarm, dailyTokenLimit: 3000000, dailyAllowancePct: null, allowanceCalibrated: true, tokensPerPoint: 1000000 };
    await page.evaluate(() => document.getElementById('d-swarm-cap').blur());
    chk(await waitFor(page, () => document.getElementById('d-swarm-cap-v').textContent === 'about 3%', null, 8000),
      'S34b a token limit worth 3% shows as about 3%', await page.evaluate(() => document.getElementById('d-swarm-cap-v').textContent));
    // S34c: worth more than the slider's 20%, it stays in tokens rather than claiming 20%.
    crewSwarm = { ...crewSwarm, dailyTokenLimit: 50000000 };
    chk(await waitFor(page, () => document.getElementById('d-swarm-cap-v').textContent === '50,000,000 tokens'
      && document.getElementById('d-swarm-cap').dataset.mode === 'tok' && document.getElementById('d-swarm-cap-sub').hidden, null, 8000),
      'S34c a token limit worth 50% stays in tokens, with no allowance words', await page.evaluate(() => document.getElementById('d-swarm-cap-v').textContent));
    // S34d: the account becomes calibrated while the person holds the token slider: the mode does not change under
    // them, so their token choice is not sent as a %. CONTROL: once they let go, it does change.
    crewSwarm = { ...crewSwarm, dailyTokenLimit: 6000000, allowanceCalibrated: false, tokensPerPoint: null };
    await waitFor(page, () => document.getElementById('d-swarm-cap-v').textContent === '6,000,000 tokens', null, 8000);
    await page.focus('#d-swarm-cap');
    crewSwarm = { ...crewSwarm, allowanceCalibrated: true, tokensPerPoint: 1000000 };
    chk(await waitFor(page, () => !!SWARM_ROW && SWARM_ROW.swarm.allowanceCalibrated === true, null, 15000), 'S34d precondition: the page has the calibrated row');
    chk(await page.evaluate(() => document.getElementById('d-swarm-cap').dataset.mode === 'tok'),
      'S34d the mode stays tokens while the slider is held', await page.evaluate(() => document.getElementById('d-swarm-cap').dataset.mode));
    await page.evaluate(() => document.getElementById('d-swarm-cap').blur());
    chk(await waitFor(page, () => document.getElementById('d-swarm-cap').dataset.mode === 'pct' && document.getElementById('d-swarm-cap-v').textContent === 'about 6%', null, 8000),
      'S34d CONTROL: let go, it becomes about 6%', await page.evaluate(() => document.getElementById('d-swarm-cap-v').textContent));
    crewSwarm = { ...crewSwarm, dailyTokenLimit: 6000000, dailyAllowancePct: null, allowanceCalibrated: false, tokensPerPoint: null };
    await page.evaluate(() => document.getElementById('d-swarm-cap').blur());
    await waitFor(page, () => document.getElementById('d-swarm-cap-v').textContent === '6,000,000 tokens', null, 8000);
    // S17: today's tokens could not be read in full (metered false): the page says so, with no bar, rather than a
    // low number that reads as plenty left. CONTROL: metered true shows the number again.
    crewSwarm = { ...crewSwarm, metered: false, tokensToday: 1200, helperTokenRatio: 2.3 };
    chk(await waitFor(page, () => /Could not measure/.test(document.getElementById('d-swarm-today').textContent) && document.getElementById('d-swarm-bar').parentElement.hidden, null, 8000),
      'S17 tokens not read in full: it says it could not measure, and hides the bar', await page.evaluate(() => document.getElementById('d-swarm-today').textContent));
    chk(await page.evaluate(() => !/Today it has used/.test(document.getElementById('d-swarm-warn').textContent)),
      'S17 and the warning claims no measured ratio from the same partial read', await page.evaluate(() => document.getElementById('d-swarm-warn').textContent));
    const s17 = await page.evaluate(() => ({ limit: document.getElementById('d-swarm-limit').textContent, hint: document.getElementById('d-swarm-hint').hidden }));
    chk(s17.limit === 'Limit 6,000,000 a day' && s17.hint, 'S17 the limit stands alone and the page does not promise to pause at it', JSON.stringify(s17));
    await page.evaluate(() => { const r = document.getElementById('d-swarm-max'); r.value = '6'; r.dispatchEvent(new Event('input', { bubbles: true })); });
    chk(await page.evaluate(() => !/Today it has used/.test(document.getElementById('d-swarm-warn').textContent)), 'S17 moving the slider (its own path) claims no measured ratio either',
      await page.evaluate(() => document.getElementById('d-swarm-warn').textContent));
    crewSwarm = { ...crewSwarm, active: false, pausedBecause: 'limit', activeHelpers: 0 };
    chk(await waitFor(page, () => !!SWARM_ROW && SWARM_ROW.swarm.pausedBecause === 'limit' && Number(SWARM_ROW.swarm.activeHelpers) === 0, null, 15000), 'S17 precondition: the page has the limit-paused, no-helper, unmeasured row');
    chk(await stopAsks(), 'S17 paused at the limit (a partial read): picking Stopped asks, as it does from any Paused');
    // S20: unmeasured, the card claims no helper count: no lit circle, no badge, "Up to N helpers".
    await page.evaluate(() => showTab('agents'));
    chk(await waitFor(page, () => { const c = document.querySelector('#grid [data-agent="crew"]'); return !!c && /Up to \d+ helpers|Paused/.test(c.textContent); }, null, 8000), 'S20 precondition: the crew card repainted');
    crewSwarm = { ...crewSwarm, active: true, pausedBecause: null };
    const s20 = await (async () => { await waitFor(page, () => { const c = document.querySelector('#grid [data-agent="crew"]'); return !!c && /Up to \d+ helpers/.test(c.textContent); }, null, 8000);
      return page.evaluate(() => { const c = document.querySelector('#grid [data-agent="crew"]'); return { words: /Swarm · Up to \d+ helpers/.test(c.textContent), lit: c.querySelectorAll('.swd.on, circle[stroke-width="1.3"]').length, badge: /\d\/\d/.test((c.querySelector('.swb') || {}).textContent || '') || /\d\/\d/.test([...c.querySelectorAll('svg text')].map((t) => t.textContent).join(' ')) }; }); })();
    chk(s20.words && s20.lit === 0 && !s20.badge, 'S20 unmeasured, the card says "Up to N helpers", lights no circle and shows no count', JSON.stringify(s20));
    await page.evaluate(() => document.querySelector('#grid [data-agent="crew"]').click());
    await waitFor(page, () => !document.getElementById('d-swarm-panel').hidden && CURRENT.sessionName === 'crew');
    await openSwarm();
    crewSwarm = { ...crewSwarm, active: true, pausedBecause: null, activeHelpers: 3 };
    crewSwarm = { ...crewSwarm, metered: true, tokensToday: 2461380 };
    chk(await waitFor(page, () => document.getElementById('d-swarm-today').textContent === '2,461,380 tokens' && !document.getElementById('d-swarm-bar').parentElement.hidden, null, 8000),
      'S17 CONTROL: measured again, the number and the bar are back', await page.evaluate(() => document.getElementById('d-swarm-today').textContent));
    chk(await waitFor(page, () => /Today it has used about <b>2\.3 times/.test(document.getElementById('d-swarm-warn').innerHTML), null, 8000),
      'S17 CONTROL: and measured, the warning gives the ratio', await page.evaluate(() => document.getElementById('d-swarm-warn').textContent));
    chk(await page.evaluate(() => document.getElementById('d-swarm-limit').textContent === 'of 6,000,000 limit' && !document.getElementById('d-swarm-hint').hidden), 'S17 CONTROL: measured, the limit line and the promise are back');
    // S18: the new number is saved but the lead could not be told: the page says so rather than show it as running.
    putTold = { state: 'could_not', because: 'its instructions could not be updated' };
    await page.fill('#d-swarm-max', '7');
    chk(await waitFor(page, () => /Saved, but it is still working to its old number: its instructions could not be updated\. Move the slider to try again/.test(document.getElementById('d-swarm-msg').textContent), null, 6000),
      'S18 saved but not told: it says so', await page.evaluate(() => document.getElementById('d-swarm-msg').textContent));
    putTold = { state: 'told' };
    const before18 = sent.length;
    await page.fill('#d-swarm-max', '5');
    /* Wait for the ANSWER, not the clear at send time, so a wrong message on the told path would show. */
    chk(await waitFor(page, () => SWARM_BUSY === null, null, 6000) && sent.slice(before18).some((q) => q.body.maxHelpers === 5)
      && await page.evaluate(() => document.getElementById('d-swarm-msg').textContent === ''), 'S18 CONTROL: told, and after the answer, no message', await page.evaluate(() => document.getElementById('d-swarm-msg').textContent));
    // S26: a refused change puts the slider back to the saved number, focus or not.
    putFail = { ok: false, error: 'that is not a number of helpers we can use' };
    await page.fill('#d-swarm-max', '9');
    chk(await waitFor(page, () => /not a number of helpers/.test(document.getElementById('d-swarm-msg').textContent), null, 6000)
      && await page.evaluate(() => document.getElementById('d-swarm-max').value === String(SWARM_ROW.swarm.maxHelpers) && document.getElementById('d-swarm-max').value !== '9'),
      'S26 a refused change says why and the slider goes back to the saved number', await page.evaluate(() => document.getElementById('d-swarm-max').value));
    putFail = null;
    // S25: a measured cost past the "up to about" bound drops the bound rather than contradict it.
    crewSwarm = { ...crewSwarm, helperTokenRatio: 16 };
    chk(await waitFor(page, () => /16 times<\/b> the tokens of one agent, because its helpers/.test(document.getElementById('d-swarm-warn').innerHTML) && !/can use up to about/.test(document.getElementById('d-swarm-warn').textContent), null, 15000),
      'S25 measured past the bound: no "can use up to about" beside it', await page.evaluate(() => document.getElementById('d-swarm-warn').textContent));
    crewSwarm = { ...crewSwarm, helperTokenRatio: null };
    // S27: more helpers working than the maximum (lowered, or the lead went over): the real count, not capped.
    crewSwarm = { ...crewSwarm, activeHelpers: 7 };
    await page.evaluate(() => showTab('agents'));
    chk(await waitFor(page, () => { const c = document.querySelector('#grid [data-agent="crew"]'); return !!c && /7 helpers working \(most \d+\)/.test(c.textContent); }, null, 15000), 'S27 the card says the real count, with the maximum',
      await page.evaluate(() => (document.querySelector('#grid [data-agent="crew"]') || {}).textContent));
    await page.evaluate(() => document.querySelector('#grid [data-agent="crew"]').click());
    chk(await waitFor(page, () => { const c = document.querySelector('#d-swarm .swc[role="img"]'); return !!c && /Swarm, 7 helpers working, most \d+/.test(c.getAttribute('aria-label')); }, null, 8000),
      'S27 and the page\'s cluster says so to a screen reader (not "7 of 5")', await page.evaluate(() => (document.querySelector('#d-swarm .swc') || {}).getAttribute && document.querySelector('#d-swarm .swc').getAttribute('aria-label')));
    crewSwarm = { ...crewSwarm, activeHelpers: 3 };
    await waitFor(page, () => !document.getElementById('d-swarm-panel').hidden && CURRENT.sessionName === 'crew');
    await openSwarm();
    // S28: the page header follows the field: dropped, the cluster goes; back, it returns.
    crewNoSwarm = true;
    chk(await waitFor(page, () => document.getElementById('d-swarm').hidden && document.getElementById('d-swarm-panel').hidden, null, 15000), 'S28 the swarm field gone: the header cluster and panel go');
    chk(await page.evaluate(() => document.getElementById('d-nav-swarm').hidden && !document.getElementById('d-sec-swarm').hidden && !document.getElementById('d-swarm-none').hidden),
      'S28 and the box goes, while the open view stays put and says why (the poll never moves the reader)');
    crewNoSwarm = false;
    chk(await waitFor(page, () => !document.getElementById('d-swarm').hidden && !document.getElementById('d-swarm-panel').hidden, null, 15000), 'S28 CONTROL: back, they return');
    chk(await page.evaluate(() => !document.getElementById('d-nav-swarm').hidden && document.getElementById('d-swarm-none').hidden), 'S28 CONTROL: and the box with them');
    putTold = null;
    crewSwarm = { ...crewSwarm, helperTokenRatio: null };
    // S44 (#4433): Stopped asks first, because dropping unfinished work cannot be undone. Keep it running sends nothing.
    const before44 = sent.length;
    await page.click('#d-swarm-states .swcard[data-st="stopped"]');
    await page.waitForTimeout(400);
    const s44 = await page.evaluate(() => ({ shown: !document.getElementById('d-swarm-confirm').hidden, q: document.getElementById('d-swarm-confirm-q').textContent,
      focus: document.activeElement && document.activeElement.id, active: cardChecked('active') }));
    chk(s44.shown && s44.q === 'Stop now? Unfinished work is dropped.' && s44.focus === 'd-swarm-keep' && s44.active && sent.length === before44,
      'S44 picking Stopped asks first, focuses Keep it running (the safe answer), and sends nothing yet', JSON.stringify({ s44, sent: sent.slice(before44) }));
    /* Mona's review (#4433): the stop question never stands beside an unrelated error line. S26 refused a change
       earlier in this run, so a message that outlived the person's next move would be here. */
    chk(await page.evaluate(() => document.getElementById('d-swarm-msg').textContent === ''), 'S44 the stop question shows no leftover error line',
      await page.evaluate(() => document.getElementById('d-swarm-msg').textContent));
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'swarm-settings-stop-ask.png') });
    await page.click('#d-swarm-keep');
    await page.waitForTimeout(300);
    chk(await page.evaluate(() => document.getElementById('d-swarm-confirm').hidden && document.activeElement && document.activeElement.dataset.st === 'active') && sent.length === before44,
      'S44 Keep it running closes the question, sends nothing, and returns to the chosen card');
    await page.click('#d-swarm-states .swcard[data-st="stopped"]');
    await page.keyboard.press('Escape');
    chk(await page.evaluate(() => document.getElementById('d-swarm-confirm').hidden) && sent.length === before44, 'S44 Escape keeps it running too');
    // S44 (review round 1): a HELD Enter on the Stopped card asks once and never answers the question itself.
    await page.focus('#d-swarm-states .swcard[data-st="stopped"]');
    await page.keyboard.down('Enter'); await page.keyboard.down('Enter'); await page.keyboard.down('Enter'); await page.keyboard.up('Enter');
    await page.waitForTimeout(400);
    /* The repeats land on the focused answer, Keep it running, which is why that is the one focused: the question
       closes unanswered by a stop. With Stop now focused (the round-1 version) the repeat POSTed swarm/stop. */
    const held = await page.evaluate(() => ({ shown: !document.getElementById('d-swarm-confirm').hidden, active: cardChecked('active'),
      onCard: !!(document.activeElement && document.activeElement.closest && document.activeElement.closest('#d-swarm-states')) }));
    chk(!held.shown && held.active && held.onCard && sent.length === before44, 'S44 a held Enter on Stopped stops nothing: its repeats answer Keep it running', JSON.stringify({ held, sent: sent.slice(before44) }));
    await page.click('#d-swarm-states .swcard[data-st="stopped"]');
    await page.click('#d-swarm-stop');
    for (let i = 0; i < 20 && !find((q) => q.method === 'POST'); i++) await page.waitForTimeout(100);
    chk(!!find((q) => q.method === 'POST' && q.url === '/api/agent/crew/swarm/stop'), 'S7 Stop now sends POST /api/agent/crew/swarm/stop', JSON.stringify(sent));
    chk(await waitFor(page, () => /^Stopped\..*work not handed back was dropped\.$/.test(document.getElementById('d-swarm-msg').textContent), null, 6000),
      'S7 the done message says unfinished work was dropped', await page.evaluate(() => document.getElementById('d-swarm-msg').textContent));
    const hint7 = await page.evaluate(() => { const g = document.getElementById('d-swarm-confirm'); const id = g.getAttribute('aria-labelledby'); const h = id && document.getElementById(id); return h ? h.textContent : null; });
    chk(!!hint7 && /Unfinished work is dropped/.test(hint7), 'S7 the stop question is the group\'s name, so a screen reader hears what Stop now drops', JSON.stringify(hint7));
    // S12: Paused stops NEW helpers only, so Stop now stays usable while one is still working. Set up so the helper
    // count is the ONLY thing keeping it: stopped, the lead idle, a full count. CONTROL: the same with none greys it.
    crewState = 'idle';
    crewSwarm = { ...crewSwarm, active: false, pausedBecause: 'stopped', metered: true, activeHelpers: 2 };
    chk(await waitFor(page, () => cardChecked('stopped') && !!SWARM_ROW && SWARM_ROW.state === 'idle' && SWARM_STOP_SPENT === false
      && /still finishing/.test(document.getElementById('d-swarm-why').textContent), null, 15000),   // the lead's state rides the status poll, as in S24
      'S12 stopped with an idle lead but two helpers still working: it says so, and a stop is still on offer',
      JSON.stringify(await page.evaluate(() => ({ stopped: cardChecked('stopped'), state: SWARM_ROW && SWARM_ROW.state, sw: SWARM_ROW && SWARM_ROW.swarm, spent: SWARM_STOP_SPENT }))));
    await page.click('#d-swarm-states .swcard[data-st="stopped"]');
    chk(await waitFor(page, () => !document.getElementById('d-swarm-confirm').hidden, null, 3000), 'S12 and picking Stopped again asks to stop it now');
    await page.click('#d-swarm-keep');
    crewSwarm = { ...crewSwarm, activeHelpers: 0 };
    chk(await waitFor(page, () => SWARM_STOP_SPENT === true && document.getElementById('d-swarm-why').hidden, null, 8000), 'S12 CONTROL: the same with no helper working, nothing is left to stop');
    await page.click('#d-swarm-states .swcard[data-st="stopped"]');
    await page.waitForTimeout(300);
    chk(await page.evaluate(() => document.getElementById('d-swarm-confirm').hidden && /already stopped, with nothing left running/.test(document.getElementById('d-swarm-msg').textContent)),
      'S12 CONTROL: and picking Stopped again asks nothing, and says why', await page.evaluate(() => document.getElementById('d-swarm-msg').textContent));
    // S45 (#4433, review round 3): a partial read with no helper counted: a stop is not known to be used up, so picking
    // Stopped again still asks, but nothing is claimed to be running (no evidence). The old rule printed "still finishing".
    crewSwarm = { ...crewSwarm, metered: false, activeHelpers: 0 };
    chk(await waitFor(page, () => SWARM_STOP_SPENT === false && !!SWARM_ROW && SWARM_ROW.swarm.metered === false && SWARM_ROW.state === 'idle', null, 8000)
      && await page.evaluate(() => document.getElementById('d-swarm-why').hidden), 'S45 stopped, a partial read, the lead idle: nothing is claimed to be still running',
      await page.evaluate(() => document.getElementById('d-swarm-why').textContent));
    chk(await stopAsks(), 'S45 and picking Stopped again still asks (a stop is not known to be used up)');
    crewSwarm = { ...crewSwarm, metered: true, activeHelpers: 2 };
    crewState = null;
    await waitFor(page, () => SWARM_STOP_SPENT === false, null, 8000);
    // S14: a stop that did not take says the engine's reason, not "Stopped".
    stopAnswer = { ok: true, stopped: false, because: 'we could not reach the lead just now' };
    await page.click('#d-swarm-states .swcard[data-st="stopped"]');
    await page.click('#d-swarm-stop');
    chk(await waitFor(page, () => /could not reach the lead/i.test(document.getElementById('d-swarm-msg').textContent)), 'S14 a stop that did not take says why, never Stopped', await page.evaluate(() => document.getElementById('d-swarm-msg').textContent));
    stopAnswer = null;
    crewSwarm = { ...crewSwarm, active: true, pausedBecause: null, activeHelpers: 3 };
    await waitFor(page, () => cardChecked('active'), null, 8000);

    // S16: a change still in flight when the person opens ANOTHER swarm: when its answer lands, the second
    // swarm's page keeps its own settings and no message from the first appears on it.
    slowPut = 2000;
    await page.click('#d-swarm-states .swcard[data-st="stopped"]');
    await page.click('#d-swarm-stop');   // its answer writes a message ("Stopped..."), which must not land on crew2
    await page.evaluate(() => { showTab('agents'); });
    await page.waitForTimeout(200);
    await page.evaluate(() => document.querySelector('#grid [data-agent="crew2"]').click());
    /* #4433 (review round 4): crew's stop is still in flight, and crew2's own controls must still work (a hung request for
       one swarm once froze every swarm's cards). crew2's answer carries no settings, so its page keeps its own row. */
    const crew2Sent = [];
    await page.route('**/api/agent/crew2/swarm**', async (route) => {
      crew2Sent.push({ method: route.request().method(), body: JSON.parse(route.request().postData() || '{}') });
      route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' });
    });
    await openSwarm();
    const crewBusy = await page.evaluate(() => SWARM_BUSY === 'crew');
    await page.click('#d-swarm-states .swcard[data-st="paused"]');
    for (let i = 0; i < 15 && !crew2Sent.length; i++) await page.waitForTimeout(100);
    chk(crewBusy && crew2Sent.length === 1 && crew2Sent[0].method === 'PUT' && crew2Sent[0].body.active === false,
      'S16 with crew\'s stop still in flight, a pick on crew2 goes through: one swarm\'s request never freezes another\'s controls', JSON.stringify({ crewBusy, crew2Sent }));
    await page.waitForTimeout(3000);   // past the slow answer
    const s16 = await page.evaluate(() => ({ who: CURRENT && CURRENT.sessionName, on: cardChecked('active'),
      max: document.getElementById('d-swarm-max').value, msg: document.getElementById('d-swarm-msg').textContent, today: document.getElementById('d-swarm-today').textContent }));
    chk(s16.who === 'crew2' && s16.on && s16.max === '4' && s16.msg === '' && s16.today === '1,000 tokens',
      'S16 an answer for one swarm that lands on another\'s page changes nothing there', JSON.stringify(s16));
    slowPut = 0;
    crewSwarm = { ...crewSwarm, active: true, pausedBecause: null };
    await page.evaluate(() => { showTab('agents'); });
    await page.waitForTimeout(300);
    await page.evaluate(() => document.querySelector('#grid [data-agent="crew"]').click());
    await waitFor(page, () => !document.getElementById('d-swarm-panel').hidden && CURRENT.sessionName === 'crew');
    await openSwarm();

    // S8: a swarm paused at its limit says why and cannot be stopped again (from the board's own answer).
    crewState = 'idle';   // the lead's turn has ended; only then is there nothing left to stop
    crewSwarm = { ...crewSwarm, active: false, pausedBecause: 'limit', activeHelpers: 0 };   // the engine interrupts the lead at the limit, ending its helpers
    chk(await waitFor(page, () => !document.getElementById('d-swarm-l-limit').hidden && /today's limit and resumes tomorrow/.test(document.getElementById('d-swarm-l-limit').textContent)
      && cardChecked('paused') && !document.getElementById('d-swarm-tolimit').hidden
      && document.getElementById('d-nav-swarm-word').textContent === 'Paused (limit)', null, 15000),
      'S8 paused at the limit with an idle lead: Paused is chosen and says it resumes tomorrow, with the way to the limit; the box says Paused (limit)');
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'swarm-settings-limit.png') });
    chk(await page.getByRole('button', { name: /^Swarm Settings\s*Paused \(limit\)$/ }).count() === 1, 'S8 and a screen reader hears "Swarm Settings Paused (limit)"');
    const d8 = await pausedDescription();
    chk(d8 !== null && /today's limit and resumes tomorrow/.test(d8), 'S8 the Paused card\'s spoken description includes the limit line', JSON.stringify(d8));
    chk(await stopAsks(), 'S8 from a limit pause, picking Stopped still asks: it is a real change (a stop does not resume tomorrow)');
    /* Mona's question: from a limit pause, can Active really be picked? Yes: the engine overrides the limit for the
       rest of today (engine/swarm.js applyPatch sets limitOverrideDay), so the pick is sent and holds. */
    const beforeActive = sent.length;
    await page.click('#d-swarm-states .swcard[data-st="active"]');
    for (let i = 0; i < 20 && sent.length === beforeActive; i++) await page.waitForTimeout(100);
    chk(sent.slice(beforeActive).some((q) => q.method === 'PUT' && q.body.active === true) && await waitFor(page, () => cardChecked('active'), null, 8000),
      'S8 from a limit pause, Active can be picked: it is sent and the card holds', JSON.stringify(sent.slice(beforeActive)));
    crewSwarm = { ...crewSwarm, active: false, pausedBecause: 'limit', activeHelpers: 0 };
    await waitFor(page, () => SWARM_BUSY === null && cardChecked('paused') && !document.getElementById('d-swarm-tolimit').hidden, null, 15000);
    await page.click('#d-swarm-tolimit');
    chk(await page.evaluate(() => document.activeElement && document.activeElement.id === 'd-swarm-cap'), 'S8 Change today\'s limit takes the person to the limit');
    // S24: the same pause with the lead still working (its interrupt failed): Stop now stays, the only interrupt.
    crewState = 'working';
    chk(await waitFor(page, () => !!SWARM_ROW && SWARM_ROW.state === 'working', null, 15000) && await stopAsks(), 'S24 paused at the limit with the lead still working: picking Stopped asks');
    crewState = null;
    // S23: no helpers and a lead that is neither working nor idle (rate limited): the swarm line claims no "Idle".
    // CONTROL: the same row idle says "Idle, working alone".
    crewSwarm = { ...crewSwarm, active: true, pausedBecause: null, activeHelpers: 0, metered: true };
    crewState = 'rate_limited';
    await page.evaluate(() => showTab('agents'));
    chk(await waitFor(page, () => { const c = document.querySelector('#grid [data-agent="crew"]'); return !!c && /Swarm · No helpers working/.test(c.textContent); }, null, 15000),
      'S23 a rate-limited lead with no helpers: "No helpers working", never "Idle"', await page.evaluate(() => (document.querySelector('#grid [data-agent="crew"]') || {}).textContent));
    crewState = 'idle';
    chk(await waitFor(page, () => { const c = document.querySelector('#grid [data-agent="crew"]'); return !!c && /Swarm · Idle, working alone/.test(c.textContent); }, null, 15000), 'S23 CONTROL: idle, it says "Idle, working alone"');
    crewState = null;
    crewSwarm = { ...crewSwarm, activeHelpers: 3 };
    await page.evaluate(() => document.querySelector('#grid [data-agent="crew"]').click());
    await waitFor(page, () => !document.getElementById('d-swarm-panel').hidden && CURRENT.sessionName === 'crew');
    await openSwarm();
    // S21: paused by the person with no helper counted, the lead's turn still runs: Stop now (its only interrupt) stays.
    crewSwarm = { ...crewSwarm, active: false, pausedBecause: 'person', activeHelpers: 0 };
    chk(await waitFor(page, () => !!SWARM_ROW && SWARM_ROW.swarm.pausedBecause === 'person' && Number(SWARM_ROW.swarm.activeHelpers) === 0, null, 15000), 'S21 precondition: the person-paused, no-helper row');
    const d21 = await pausedDescription();
    chk(d21 !== null && /Takes nothing new/.test(d21) && !/today's limit/.test(d21), 'S21 paused by the person: the Paused card\'s spoken description has no limit line (review round 7)', JSON.stringify(d21));
    chk(await page.evaluate(() => cardChecked('paused') && document.getElementById('d-swarm-l-limit').hidden) && await stopAsks(),
      'S21 paused by the person: no limit line, and picking Stopped asks (the lead\'s turn still runs); CONTROL: S8 at the limit');
    // S22: switched back on over today's limit: the engine will not pause it again today, so the page does not promise to.
    crewSwarm = { ...crewSwarm, active: true, pausedBecause: null, activeHelpers: 1, tokensToday: 6100000 };
    chk(await waitFor(page, () => document.getElementById('d-swarm-hint').textContent === 'Over today\'s limit.', null, 15000), 'S22 over the limit while Active: the hint says so, and promises no pause it may not make',
      await page.evaluate(() => document.getElementById('d-swarm-hint').textContent));
    crewSwarm = { ...crewSwarm, tokensToday: 2461380 };
    chk(await waitFor(page, () => /^Pauses itself at the limit/.test(document.getElementById('d-swarm-hint').textContent), null, 15000), 'S22 CONTROL: under the limit, the usual promise');
    crewSwarm = { ...crewSwarm, active: true, pausedBecause: null, activeHelpers: 3 };

    // S9: a project's Members: the swarm has its cluster and an On / Off; Off sends the contract's PUT.
    await page.route('**/api/project/pj1/swarm/crew', async (route) => { sent.push({ method: route.request().method(), url: new URL(route.request().url()).pathname, body: JSON.parse(route.request().postData() || '{}') }); route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' }); });
    await page.evaluate(() => showTab('projects'));
    await page.evaluate(() => {
      const p = { id: 'pj1', name: 'Newsletter', swarmOff: [], agents: [
        { name: 'Research crew', sessionName: 'crew', present: true, state: 'working' },
        { name: 'Rex', sessionName: 'rex', present: true, state: 'working', role: 'Writer' }] };
      PROJECTS = [p]; PJ_CURRENT = 'pj1';
      document.getElementById('pj-one-agents').innerHTML = p.agents.map((m) => pjMember(m, true, true, true)).join('');
    });
    const s9 = await page.evaluate(() => ({ crew: !!document.querySelector('#pj-one-agents [data-agent="crew"] .swmini'), crewCluster: !!document.querySelector('#pj-one-agents [data-agent="crew"] .swc'),
      rex: !!document.querySelector('#pj-one-agents [data-agent="rex"] .swmini'), onPressed: document.querySelector('#pj-one-agents [data-agent="crew"] .swmini [data-swarm-on="1"]') && document.querySelector('#pj-one-agents [data-agent="crew"] .swmini [data-swarm-on="1"]').getAttribute('aria-pressed') }));
    chk(s9.crew && s9.crewCluster && !s9.rex && s9.onPressed === 'true', 'S9 in Members the swarm has its cluster and On / Off (On); Rex has neither', JSON.stringify(s9));
    const before9 = sent.length;
    /* The Projects view repaints from the server's own list (which has no pj1) and clears PJ_CURRENT, so the
       fixture project is re-established in the same turn as the press. */
    await page.evaluate(() => { PJ_CURRENT = 'pj1'; document.querySelector('#pj-one-agents [data-agent="crew"] .swmini [data-swarm-on="0"]').click(); });
    for (let i = 0; i < 20 && sent.length === before9; i++) await page.waitForTimeout(100);
    const last = sent[sent.length - 1];
    /* kosmos#12012: the page marks Off only once its PUT has been answered and read, and `sent` fills when the request
       arrives, so the pressed state is waited for, not read once (a single read lost that race twice on 12-31's run). */
    const offShown = await waitFor(page, () => {
      const b = document.querySelector('#pj-one-agents [data-agent="crew"] .swmini [data-swarm-on="0"]');
      return !!b && b.getAttribute('aria-pressed') === 'true';
    }, null, 5000);
    chk(last && last.method === 'PUT' && last.url === '/api/project/pj1/swarm/crew' && last.body.on === false && offShown,
      'S9 Off sends PUT /api/project/pj1/swarm/crew { on: false } and shows Off', JSON.stringify({ last, offShown }));
    chk(await page.evaluate(() => URL_TAB === 'projects' && !(CURRENT && CURRENT.sessionName === 'crew' && URL_TAB === 'detail')), 'S9 and pressing Off stays on the project (it does not open the swarm\'s page)', await page.evaluate(() => URL_TAB));

    // S15: dark. The cluster and the panel draw in the dark theme too (#3946: there is no count badge any more).
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.evaluate(() => { showTab('agents'); });
    await page.waitForTimeout(1700);
    const s15 = await page.evaluate(() => ({ dark: matchMedia('(prefers-color-scheme: dark)').matches, clusters: document.querySelectorAll('#grid clipPath[id^="swc-"]').length,
      edge: (() => { const e = document.querySelector('#grid [data-agent="crew"] .swd circle[fill="none"]'); return e ? getComputedStyle(e).stroke : null; })(),
      bg: getComputedStyle(document.body).getPropertyValue('--k-bg').trim(),
      badge: !!document.querySelector('#grid [data-agent="crew"] .agauge rect') }));
    chk(s15.dark && s15.clusters >= 5 && !!s15.edge && s15.edge !== 'none' && !s15.badge, 'S15 in dark the swarm card still draws its cluster, each circle edged in the page colour, and no badge', JSON.stringify(s15));
    if (SHOTS) await (await page.$('#grid')).screenshot({ path: path.join(SHOTS, 'board-dark.png') });
    /* #4433: the Swarm Settings view for design review (Mona asked for light and dark, desktop and phone). Shots only. */
    if (SHOTS) {
      await page.evaluate(() => document.querySelector('#grid [data-agent="crew"]').click());
      await openSwarm();
      await page.waitForTimeout(400);
      await page.screenshot({ path: path.join(SHOTS, 'swarm-settings-dark.png') });
      const phoneTouchOff = await phoneAt(page, { width: 390, height: 844 });   // kosmos#9783: a phone is narrow AND touch since #9608
      await page.waitForTimeout(500);
      await page.screenshot({ path: path.join(SHOTS, 'swarm-settings-phone-dark.png') });
      /* The view itself at phone width (Mona's review): the cards stack. */
      await page.evaluate(() => { const s = document.getElementById('d-sec-swarm'); if (s) s.scrollIntoView({ block: 'start' }); });
      await page.waitForTimeout(300);
      await page.screenshot({ path: path.join(SHOTS, 'swarm-settings-phone-view-dark.png') });
      await page.emulateMedia({ colorScheme: 'light' });
      await page.waitForTimeout(300);
      await page.screenshot({ path: path.join(SHOTS, 'swarm-settings-phone.png') });
      await phoneTouchOff();
      await page.setViewportSize({ width: 1280, height: 860 });
    }
    await page.emulateMedia({ colorScheme: 'light' });

    chk(errs.length === 0, 'S10 no page errors', errs.join(' | '));
  } finally {
    await closeQuietly(browser);
    server.close();
    for (const d of ROOTS) { try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* best effort */ } }
  }
  if (fail.length) { console.log('\n' + fail.length + ' FAILED'); for (const f of fail) console.error('  FAIL  ' + f); process.exit(1); }
  console.log('\nall swarm-ui checks passed (' + pass + ')');
})().catch((e) => { console.error(e); process.exit(1); });
