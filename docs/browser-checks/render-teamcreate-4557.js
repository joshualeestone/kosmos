// Browser-check-surface: cstep-teammake tc-title tc-purpose tc-list tc-project tc-provider tc-account tc-account-row tc-note tc-tell tc-tell-say tc-go tc-hello tc-back tc-msg tc-model tc-model-row tc-model-why tc-model-field tc-model-lab cstep-team team-seeded just-made tc-short tc-short-p tc-another tc-namebox
'use strict';
/**
 * A whole prebuilt team in one go (#4557, umbrella #4554, Josh 2026-09-29 09:06), on a real board.
 *
 * What this pins, and why each line can fail:
 *  - openTeamCreate(key) lands on the team step: the team's name and purpose, one row per member with
 *    the suggested name editable, the lead FIRST, ONE button that says how many agents it makes, and a
 *    note that each one works on the person's AI plan, followed by the team's caution (#4555);
 *  - the project defaults to a new one named from the seed, and pressing the button makes it (for real,
 *    in this sandbox) before any agent;
 *  - every member is made through POST /api/agents in order, lead first, each report carrying the
 *    lead's MACHINE name as reportsTo (a renamed lead included) and the project;
 *  - a member that fails says why on its own row and offers Try again; the others still get made; Try
 *    again after renaming makes only that one, with the new name;
 *  - a lead that fails holds the others ("Waiting for the lead", nothing posted for them) until Try
 *    again on the lead releases them;
 *  - two seats with one name, or a name already taken on this computer (an agent's folder exists), are
 *    refused BEFORE anything is made, project included;
 *  - #4936: once every member runs, Kosmos says hello to each (lead first); placed rows read Said hello, a not-placed
 *    one is retried then offers Try again and the step stays with Go to your team; all placed, it goes to the
 *    agents view with the new members' cards marked. TC_AUTO_HELLO is off in arms that are not about it.
 *  - round 1: Try again during a run is made by the one run (nobody posted twice), focus stays on the
 *    person's row through repaints, progress is a polite live region, a member reads "Made, starting"
 *    until the board sees it running (then Running), "ready" only when all are, and a member renamed on
 *    Try again says its made teammates still know the old name;
 *  - round 3: Back mid-run steps away and reopening resumes the same rows (nothing made twice, one
 *    project); another team waits only while one is in flight, and replaces an idle unfinished one (round
 *    5: never a false "still making"); a step create reports as not done is said
 *    on its row;
 *  - #4719: a person whose only account is OpenAI (the list emptied first, so it is read fresh when the
 *    step opens, by the create form's read or the step's own) gets the team on OpenAI and that account,
 *    with no account menu for one account, and every member is made on it in one press; the choice is
 *    fixed once it starts; an account list slower than the step's 5 s wait still sets the default when
 *    it lands; the menus lock at the click and open again if the click is refused;
 *  - #4935: both team steps take the single create's spacing and 18rem menus (the ready-made team menu
 *    about half the column), one MODEL from the single create's list is sent for every member, the row
 *    being made shows the Kosmos spinner, the names do not move as statuses change, and the Project and
 *    Model menus look locked while the team is made;
 *  - 390 wide with no sideways scroll, chromium and webkit, no page errors.
 *
 * POST /api/agents is INTERCEPTED with a scripted outcome per name, so nothing here makes a real agent or
 * a launchd job. The seeded-team routes are the REAL ones, reading a fixture catalogue (the shape agreed
 * with #4555) injected into this same process through engine/teamseed.setCatalogue.
 *
 *   node docs/browser-checks/render-teamcreate-4557.js            # headed
 *   HEADED=0 node docs/browser-checks/render-teamcreate-4557.js   # headless
 */
require('./lib-sandbox-home.js'); // #3675: never read the host computer's real accounts
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-teamcreate-bc-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
process.env.AGENT_WORKFORCE_WORKERS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-teamcreate-bc-workers-'));
process.env.AGENT_WORKFORCE_PROJECTS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-teamcreate-bc-projects-'));
process.env.AGENT_WORKFORCE_LAUNCH = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-teamcreate-bc-launch-'));
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_CONFIG_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-teamcreate-bc-config-'));
process.env.AGENT_WORKFORCE_TMUX_BIN = '/bin/echo';
// kosmos#11111: the marketplace is on when never set. This check is about the plain Team step, so it saves the switch
// off in its own data root, where both the page's answer and the board's team list read it.
if (!require('../../engine/marketplaceswitch').setOn(false).ok) throw new Error('could not turn the marketplace off in the sandbox');
const SANDBOXES = [SANDBOX, process.env.AGENT_WORKFORCE_WORKERS, process.env.AGENT_WORKFORCE_PROJECTS,
  process.env.AGENT_WORKFORCE_LAUNCH, process.env.AGENT_WORKFORCE_CONFIG_ROOT];

const playwright = require('playwright');
const fleet = require('../../test-support/fleet');
const srv = require('../../server.js');
const projects = require('../../engine/projects');
const teamseed = require('../../engine/teamseed');
const create = require('../../engine/create');
/* kosmos#10588: the board's name check (specs with check:true) now also asks create.teamCanStart whether an agent could
   start on this computer, before the team's project is made. This sandbox has no AI account and no runner, so the real
   answer would refuse every Create; here it answers yes, as on a computer that can run agents (the creates themselves
   are intercepted). An arm that wants the refusal sets CAN_START; server.team-nothing-left-10588.test.js and
   engine/create.teamcanstart-10588.test.js prove the real answer. */
let CAN_START = null;
create.teamCanStart = async () => CAN_START || { ok: true };
const { PHONE, phoneAtIfChromium } = require('./lib-phone');   // kosmos#9783: a phone is narrow AND touch

const TEAM = {
  key: 'marketing', kind: 'business', rank: 1, label: 'Marketing Team', blurb: 'One line',
  purpose: 'Plans and runs your marketing.', caution: 'The lead briefs the rest of the team and checks their work on its own.', project: { name: 'Marketing', goal: 'Grow the business' },
  members: [
    /* #4720: as the published catalogue now is, two members name a portrait. The board serves the lead's
       (/api/catalogue/portrait answers it); the writer's cannot be had (404), so it gets the generated mark. */
    { slot: 'content', role: 'copy', title: 'Content Writer', name: 'Leo', reportsTo: 'lead', avatar: { image: 'avatars/marketing-content.webp', presentation: 'man' } },
    { slot: 'lead', role: 'marketing', title: 'Chief Marketing Officer', name: 'Maya', reportsTo: null, avatar: { image: 'avatars/marketing-lead.webp', presentation: 'woman' } },
    { slot: 'social', role: 'social', title: 'Social Media Manager', name: 'Ana', reportsTo: 'lead', avatar: { image: null, presentation: 'woman' } },
  ],
};
teamseed.setCatalogue({
  teams: () => [TEAM],
  team: (k) => (k === TEAM.key ? TEAM : null),
  memberInstructions: (k, slot, names) => 'You are **' + names[slot] + '**, the ' + slot + '.\n\nYou report to ' + names.lead + '.\n',
});

const slug = (n) => String(n).trim().toLowerCase().replace(/[\s.]+/g, '-');
const fail = [];
function chk(ok, label, extra) {
  console.log((ok ? 'PASS  ' : 'FAIL  ') + label + (extra ? '  ' + extra : ''));
  if (!ok) fail.push(label);
}

(async () => {
  fleet.install([fleet.agent('ada', { state: 'idle', displayName: 'Ada', role: 'a planner' })]);
  // Ada is already an agent on this board: her folder is what makes the name taken.
  fs.mkdirSync(create.workerDir('ada'), { recursive: true });
  const server = await srv.start(0);
  const URL = 'http://127.0.0.1:' + server.address().port;
  const clearFirstRun = async (page) => { if (await page.$('#firstrun:not([hidden])')) { await page.keyboard.press('Escape'); await page.waitForTimeout(400); } };

  try {
    for (const engineName of ['chromium', 'webkit']) {
      const browser = await playwright[engineName].launch({ headless: process.env.HEADED === '0' });
      const E = `[${engineName}]`;
      try {
        /* The create intercept: `script[name]` is the answer for the NEXT create of that name (then it
           reverts to created). Every body is recorded, in order. */
        const newPage = async (width) => {
          /* 🛑 serviceWorkers: 'block' is load-bearing. The board's service worker answers fetches in webkit
             BEFORE page.route sees them, so without it webkit's creates reached the REAL /api/agents
             (measured: every intercept arm red on webkit, the lead "Not made" by the real server). */
          const ctx = await browser.newContext({ viewport: { width, height: 1000 }, serviceWorkers: 'block', ...(width <= 640 ? PHONE : {}) });
          const page = await ctx.newPage();
          const errs = [];
          page.on('pageerror', (e) => errs.push(e.message));
          const posted = [];
          const script = {};
          const slow = {};        // name -> ms to hold its create answer (to have one in flight)
          /* name -> a create held until the arm releases it. A timed hold (slow) lets a race arm pass with
             no race on a loaded machine: the held create finishes before the arm's next click lands. */
          const gate = {};
          const holdCreate = (name) => { let release; const p = new Promise((res) => { release = res; }); gate[name] = { p, release }; return release; };
          const warnSteps = {};   // name -> a non-fatal step label create reports as not done
          const hidden = new Set();   // machine names the board must NOT see running (the unseen arm)
          const drop = {};        // name -> its create LANDS, then the connection drops (iteration 12's arm)
          const made = [];
          const specsFail = { n: 0 };   // how many of the RUN's spec reads fail (the names pre-check never does)
          const specsMangle = { slot: null, reads: 0 };   // a slot whose spec comes back under another name than was sent
          const checkHold = { p: null };   // the names pre-check held until the arm releases it (review 27)
          const stateOf = {};   // #4936 review 9: name -> the board state a member shows (default idle)
          const talkedAt = {};   // #11271: name -> the lastTalkedAt the board gives it (what "Last talked to" sorts by)
          const pictureFail = new Set();   // #4936 review 7: names whose picture upload is refused
          const pictureHold = {};   // #4936 review 23: name -> a promise its picture upload's answer waits for
          const pictures = [];             // every picture PUT: { name, type }. The members here are not real agents, so it is answered here.
          const portraitAsks = [];         // #4720: every /api/catalogue/portrait read, as "team/slot"
          const staticAsks = [];           // #4720: any read of a catalogue image path under the board (must stay empty)
          await page.route('**/api/catalogue/portrait*', async (r) => {
            const q = new globalThis.URL(r.request().url()).searchParams;
            portraitAsks.push(q.get('team') + '/' + q.get('slot'));
            if (q.get('team') === 'marketing' && q.get('slot') === 'lead') {
              // A minimal WebP container: what the board serves only after checking it (engine/catalogue.js).
              const body = Buffer.concat([Buffer.from('RIFF'), Buffer.from([16, 0, 0, 0]), Buffer.from('WEBPVP8 '), Buffer.alloc(8)]);
              return r.fulfill({ status: 200, contentType: 'image/webp', body });
            }
            /* Both ways a read can come to nothing: the route's own 404 in chromium, a read that never answers
               (the catch branch) in webkit. Either way the member gets the generated mark (review 1). */
            if (engineName === 'webkit') return r.abort('failed');
            return r.fulfill({ status: 404, json: { error: 'the Content Writer of the Marketing Team has no portrait yet' } });
          });
          await page.route('**/avatars/**', (r) => { staticAsks.push(r.request().url()); return r.fulfill({ status: 404, body: 'no' }); });
          /* #6027: this handler waits before it answers, so the answer can land after the browser closed; inside the try,
             its late rejection is caught instead of crashing the check after it passed. */
          await page.route('**/api/agent/*/avatar', async (r) => {
            try {
              if (r.request().method() !== 'PUT') return await r.continue();
              // `URL` in this file is the board's address (a string), so the agent's name is cut from the path by hand.
              const pname = decodeURIComponent(r.request().url().split('/api/agent/')[1].split('/')[0]);
              pictures.push({ name: pname, type: r.request().headers()['content-type'] || '' });
              if (pictureHold[pname]) await pictureHold[pname];
              if (pictureFail.has(pname)) return await r.fulfill({ status: 500, json: { error: 'no' } });
              return await r.fulfill({ status: 200, json: { ok: true } });
            } catch { await r.abort().catch(() => {}); }
          });
          /* #6022: a poll can be in flight when the check closes the browser; inside the try, its late rejection is caught
             (and a real failure mid-check aborts the request, so it fails fast), instead of crashing the check after it passed. */
          await page.route('**/api/teams/seeded/*/specs', async (r) => {
            try {
              const b = JSON.parse(r.request().postData() || '{}');
              if (b.check && checkHold.p) { const held = checkHold.p; checkHold.p = null; await held; }
              if (!b.check && specsFail.n > 0) { specsFail.n -= 1; return await r.fulfill({ status: 503, json: { error: 'Kosmos could not prepare the team' } }); }
              if (!b.check && specsMangle.slot) {
                specsMangle.reads += 1;
                const resp = await r.fetch();
                const j = await resp.json().catch(() => null);
                if (j && Array.isArray(j.specs)) for (const sp of j.specs) if (sp.slot === specsMangle.slot) sp.spec.name += ' x';
                return await r.fulfill({ response: resp, json: j });
              }
              return await r.continue();
            } catch { await r.abort().catch(() => {}); }
          });
          const projectTaken = { n: 0 };   // how many project creates are refused as "that folder is already a project"
          const projectPosts = [], projectTeams = [];
          await page.route('**/api/projects', async (r) => {
            if (r.request().method() !== 'POST') return r.continue();
            const b = JSON.parse(r.request().postData() || '{}');
            projectPosts.push(b.name);
            projectTeams.push(b.fromTeam);
            if (projectTaken.n > 0) { projectTaken.n -= 1; return r.fulfill({ status: 400, json: { error: 'that folder is already the project "Growth"', code: 'folder_taken' } }); }
            return r.continue();
          });
          await page.route('**/api/agents', async (r) => {
            try {
              if (r.request().method() !== 'POST') return await r.continue();
              const b = JSON.parse(r.request().postData() || '{}');
              posted.push(b);
              if (slow[b.name]) await new Promise((res) => setTimeout(res, slow[b.name]));
              if (gate[b.name]) { const g = gate[b.name]; delete gate[b.name]; await g.p; }
              const s = script[b.name];
              if (s) { delete script[b.name]; return await r.fulfill({ status: 400, json: { outcome: 'refused', because: s } }); }
              if (drop[b.name]) { delete drop[b.name]; made.push(slug(b.name)); return await r.abort('failed').catch(() => {}); }
              // Like the real create: a name that is now an agent is refused on the name field.
              if (made.includes(slug(b.name))) return await r.fulfill({ status: 400, json: { outcome: 'refused', field: 'name', because: 'there is already an agent called ' + b.name + '.' } });
              made.push(slug(b.name));
              const steps = warnSteps[b.name] ? [{ label: warnSteps[b.name], ok: false }] : [];
              return await r.fulfill({ status: 200, json: { outcome: 'created', name: slug(b.name), shownAs: b.name, steps, projects: (b.projects || []).map((id) => ({ id, added: true })) } });
            } catch { await r.abort().catch(() => {}); }
          });
          /* Round 1: the step now waits for the BOARD to see each member before it says Running (and before
             the portrait and project tell). The real /api/status passes through, with each intercepted member
             appended as a running card of ours, unless the arm hides it. */
          await page.route('**/api/status*', async (r) => {
            try {
              const resp = await r.fetch();
              const j = await resp.json().catch(() => null);
              if (!j || !Array.isArray(j.agents)) return await r.fulfill({ response: resp });
              for (const n of made) if (!hidden.has(n)) j.agents.push({ sessionName: n, name: n, displayName: n, isAgentSession: true, isNamedOurs: true, state: stateOf[n] || 'idle', lastTalkedAt: talkedAt[n] });
              // #4936 review 10: names only in stateOf are board agents too, for asking the page about a state directly.
              for (const n of Object.keys(stateOf)) if (!made.includes(n)) j.agents.push({ sessionName: n, name: n, displayName: n, isAgentSession: true, isNamedOurs: true, state: stateOf[n], lastTalkedAt: talkedAt[n] });
              return await r.fulfill({ response: resp, json: j });
            } catch { await r.abort().catch(() => {}); }
          });
          /* #4936: the step says hello to every member itself. The members here are not real agents, so the hello
             is answered here: placed, or (for a name in helloFail) not placed. Every hello is recorded, in order. */
          const hellos = [];
          const helloFail = new Set();
          const helloHold = {};   // name -> a promise its hello's answer waits for (to see the lead go first, alone)
          const helloUnsure = new Set();   // names whose hello comes back unconfirmed (it may have arrived)
          const helloStatus = {};   // name -> an HTTP status its hello is refused with (a 4xx before delivery, a 5xx)
          const helloHang = new Set();   // names whose hello the board takes and never answers
          const helloHeld = new Set();   // #4959: names whose hello the server holds on the shared quota (could_not, held:true)
          await page.route('**/api/agent/*/thread', async (r) => {
            try {
              if (r.request().method() !== 'POST') return await r.continue();
              const who = decodeURIComponent(r.request().url().split('/api/agent/')[1].split('/')[0]);
              const sentBody = JSON.parse(r.request().postData() || '{}');
              hellos.push({ who, text: sentBody.text, automatic: sentBody.automatic });   // #4959: the hello must go as automatic
              if (helloHold[who]) await helloHold[who];
              if (helloHang.has(who)) return;   // never answered: the page must give up on its own
              if (helloStatus[who]) return await r.fulfill({ status: helloStatus[who], json: { error: 'refused here' } });
              if (helloHeld.has(who)) {
                return await r.fulfill({ status: 200, json: { ok: true, recorded: false, delivery: { state: 'could_not', held: true,
                  heldUntil: new Date(Date.now() + 40 * 60e3).toISOString(), because: "held: this machine's Google account's shared Antigravity quota is out" } } });
              }
              const state = helloFail.has(who) ? 'could_not' : (helloUnsure.has(who) ? 'unconfirmed' : 'placed');
              return await r.fulfill({ status: 200, json: { ok: true, delivery: { state } } });
            } catch { await r.abort().catch(() => {}); }
          });
          await page.goto(URL, { waitUntil: 'networkidle' });
          await clearFirstRun(page);
          // #4936: off unless an arm is about it (the others settle on rows reading Running); fast retries, a long mark.
          await page.evaluate(() => { TC_AUTO_HELLO = false; TC_HELLO_GAP_MS = 50; TC_JUST_MADE_MS = 60000; });
          return { talkedAt, page, errs, posted, script, slow, hidden, warnSteps, drop, specsFail, specsMangle, projectTaken, projectPosts, projectTeams, holdCreate, checkHold, pictures, portraitAsks, staticAsks, hellos, helloHeld, helloFail, helloHold, helloUnsure, helloStatus, helloHang, pictureFail, stateOf, pictureHold };
        };
        const rows = (page) => page.evaluate(() => [...document.querySelectorAll('#tc-list li')].map((li) => ({
          slot: li.dataset.slot,
          seat: li.querySelector('.tc-seat').textContent,
          name: li.querySelector('.tc-name').value,
          editable: !li.querySelector('.tc-name').disabled,
          state: li.querySelector('.tc-state').textContent,
          why: (li.querySelector('.tc-why') || {}).textContent || '',
          retry: !!li.querySelector('.tc-retry'),
        })));
        const settle = (page, pred) => page.waitForFunction(pred, null, { timeout: 8000 }).catch(() => null);

        /* --- #4719: a person whose only plan is OpenAI makes the whole team in one press ----------- */
        {
          const { page, errs, posted } = await newPage(1280);
          const OA = { provider: 'openai', dir: '/acct/openai-only', email: 'me@example.com', isDefault: true, state: 'connected' };
          await page.route('**/api/accounts*', (r) => r.fulfill({ status: 200, json: { accounts: [OA] } }));
          // The list is emptied, so it has to be read again when the step opens (by the form or the step).
          await page.evaluate(() => { CREATE_ACCOUNTS = []; CREATE_ACCOUNTS_KNOWN = false; });
          await page.evaluate(() => openTeamCreate('marketing'));
          await settle(page, () => document.querySelectorAll('#tc-list li').length === 3);
          const pick = await page.evaluate(() => ({ provider: document.getElementById('tc-provider').value, account: document.getElementById('tc-account').value,
            rowHidden: document.getElementById('tc-account-row').hidden }));
          chk(pick.provider === 'openai' && pick.account === '/acct/openai-only', `${E} #4719 with only an OpenAI account, the team step is on OpenAI and that account`, JSON.stringify(pick));
          chk(pick.rowHidden === true, `${E} #4719 one account: no account menu (#2097)`, JSON.stringify(pick));
          // No project here: a project made in this arm would take "Marketing" from the arms below, which count names.
          await page.selectOption('#tc-project', 'none');
          await page.click('#tc-go');
          await settle(page, () => [...document.querySelectorAll('#tc-list .tc-state')].every((e) => e.textContent === 'Running'));
          const r1 = await rows(page);
          chk(posted.length === 3 && posted.every((b) => b.provider === 'openai' && b.account === '/acct/openai-only'),
            `${E} #4719 every member is made on OpenAI with that account, in one press`, JSON.stringify(posted.map((b) => [b.name, b.provider, b.account])));
          chk(r1.every((r) => r.state === 'Running'), `${E} #4719 the whole team is running`, JSON.stringify(r1.map((r) => r.state)));
          chk(await page.evaluate(() => document.getElementById('tc-provider').disabled), `${E} #4719 the choice is fixed once the team starts`);
          chk(errs.length === 0, `${E} no page errors (#4719 arm)`, errs.join(' | '));
          /* The board's /api/status poll can still be inside this check's route when the page closes: its
             fetched response is then disposed and route.fulfill throws an uncaught rejection that kills
             the whole check (CI, PR #4875, both attempts). Stop routing first, as render-login-expiry does. */
          await page.unrouteAll({ behavior: 'ignoreErrors' }).catch(() => {});
          await page.context().close();
        }

        /* --- kosmos#10588: the board's check says nothing could start here: Create makes nothing, and says why ---
           Before the fix the check said yes, the project was made, and the lead's create refused: an empty project
           for every press. */
        {
          const { page, errs, posted } = await newPage(1280);
          await page.evaluate(() => openTeamCreate('marketing'));
          await settle(page, () => document.querySelectorAll('#tc-list li').length === 3);
          await page.selectOption('#tc-project', 'new');
          const before = projects.readAll().map((p) => p.id).sort().join(',');
          const projectPosts = [];
          page.on('request', (q) => { if (q.method() === 'POST' && new globalThis.URL(q.url()).pathname === '/api/projects') projectPosts.push(q.url()); });
          CAN_START = { ok: false, because: 'there is no Claude account signed in on this computer, so an agent created on Claude could not run. Connect a Claude account in Settings, AI Models.' };
          try {
            for (let press = 1; press <= 2; press += 1) {
              await page.click('#tc-go');
              await settle(page, () => !document.getElementById('tc-msg').hidden && !document.getElementById('tc-go').disabled);
            }
          } finally { CAN_START = null; }
          const seen = await page.evaluate(() => ({ text: document.getElementById('tc-msg').textContent, go: !document.getElementById('tc-go').disabled,
            names: [...document.querySelectorAll('#tc-list .tc-name')].every((e) => !e.disabled) }));
          chk(/^There is no Claude account signed in on this computer/.test(seen.text), `${E} #10588 the refusal is said in the step, as a sentence`, JSON.stringify(seen.text));
          chk(projectPosts.length === 0 && posted.length === 0, `${E} #10588 two presses: no project asked for, no member made`, JSON.stringify({ projectPosts, posted: posted.length }));
          chk(projects.readAll().map((p) => p.id).sort().join(',') === before, `${E} #10588 the board holds no new project`);
          chk(seen.go && seen.names, `${E} #10588 Create and the names stay open, to press again once an account is connected`, JSON.stringify(seen));
          chk(errs.length === 0, `${E} no page errors (#10588 arm)`, errs.join(' | '));
          await page.unrouteAll({ behavior: 'ignoreErrors' }).catch(() => {});
          await page.context().close();
        }

        /* --- #8092: short names, for a team whose suggested names are long or hard to type ----------------
           Use short names swaps every open row; Another name swaps one and keeps the keyboard on its button; neither
           offers a name already on the board or elsewhere in the team; both go once the team starts. */
        {
          const { page, errs, posted } = await newPage(1280);
          // The board's agents as /api/status gives them: one reached as 'ava' though shown as 'Ava Bot', so only its typed name collides. #9794: both are
          // pool names that come before the lead's first free one (Emma, then Ava, then Mia), so skipping them can be seen.
          await page.evaluate(() => { window.__realStatus = window.statusFetchWithin; window.statusFetchWithin = () => Promise.resolve(new Response(JSON.stringify({ agents: [{ sessionName: 'emma', name: 'Emma' }, { sessionName: 'ava', name: 'Ava Bot' }] }), { status: 200 })); });
          await page.evaluate(() => { Math.random = () => 0; });   // the first free name, so "not Emma, not Ava" can be seen
          await page.evaluate(() => openTeamCreate('marketing'));
          await settle(page, () => document.querySelectorAll('#tc-list li').length === 3);
          await settle(page, () => TC && Array.isArray(TC.boardNames));
          await page.evaluate(() => { if (window.__realStatus) window.statusFetchWithin = window.__realStatus; });
          const before = await rows(page);
          // #9794: each row carries its portrait's presentation from /api/teams/seeded/<key>, which picks its half of the pool.
          const pres = await page.evaluate(() => TC.members.map((m) => m.presentation));
          chk(JSON.stringify(pres) === '["woman","man","woman"]', `${E} #9794 each row knows its portrait's presentation (lead, writer, social)`, JSON.stringify(pres));
          chk(await page.isVisible('#tc-short'), `${E} #8092 Use short names is offered while the names can change`);
          // The name box stays the main thing in its column: at least twice Another's width (the narrower 1.2fr column gave
          // about 100px beside a 60px Another, which fails this).
          const wide = await page.evaluate(() => { const li = document.querySelector('#tc-list li'); return { box: li.querySelector('.tc-name').getBoundingClientRect().width, another: li.querySelector('.tc-another').getBoundingClientRect().width }; });
          chk(wide.box >= 2 * wide.another, `${E} #8092 at desktop width the name box keeps room beside Another`, JSON.stringify(wide));
          // At phone width, on a row still being named: the box usable, Another inside the row, nothing scrolls sideways.
          const phoneTouchOff1 = await phoneAtIfChromium(page, { width: 390, height: 900 });   // kosmos#9783: a phone is narrow AND touch since #9608
          await page.waitForTimeout(200);
          const phone = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, vw: innerWidth, rows: [...document.querySelectorAll('#tc-list li')].map((li) => { const r = li.getBoundingClientRect(), a = li.querySelector('.tc-another').getBoundingClientRect(); return { box: li.querySelector('.tc-name').getBoundingClientRect().width, inside: a.right <= r.right + 0.5 && a.left >= r.left - 0.5 && a.width > 0 }; }) }));
          chk(phone.sw <= phone.vw && phone.rows.every((r) => r.box >= 120 && r.inside), `${E}${engineName === 'chromium' ? '' : ' [WebKit: a narrow mouse window, kosmos#9783]'} #8092 390 wide, before the start: every name box usable and its Another inside the row`, JSON.stringify(phone));
          await phoneTouchOff1();
          await page.setViewportSize({ width: 1280, height: 900 });
          await page.waitForTimeout(200);
          await page.focus('#tc-list li[data-slot="lead"] .tc-another');
          await page.keyboard.press('Enter');
          const one = await rows(page);
          const focus = await page.evaluate(() => document.activeElement && document.activeElement.matches('#tc-list li[data-slot="lead"] .tc-another') && document.activeElement.getAttribute('aria-label'));
          chk(one[0].name === 'Mia' && one.slice(1).every((r, i) => r.name === before[i + 1].name), `${E} #8092 Another name gives the lead the first short name free of the board (#9794: a woman's name for the lead's portrait; not Emma, and not Ava, which an agent is reached by) and leaves the others`, JSON.stringify({ before: before.map((r) => r.name), after: one.map((r) => r.name) }));
          chk(typeof focus === 'string' && /^Another name for the /.test(focus), `${E} #8092 and the keyboard stays on that button, which says what it does`, JSON.stringify(focus));
          await settle(page, () => /is now/.test(document.getElementById('tc-name-said').textContent));
          const said = await page.evaluate(() => ({ text: document.getElementById('tc-name-said').textContent, live: document.getElementById('tc-name-said').getAttribute('aria-live'), word: document.querySelector('#tc-list li[data-slot="lead"] .tc-another').textContent }));
          chk(said.live === 'polite' && /^The .+ is now Mia\.$/.test(said.text) && said.word === 'Another', `${E} #8092 the new name is said aloud, and the button shows a word, not only an icon`, JSON.stringify(said));
          await page.click('#tc-short');
          const all = await rows(page);
          if (process.env.KOSMOS_8092_SHOTS && engineName === 'chromium') {   // optional, for the design review
            await page.locator('#cstep-teammake').screenshot({ path: process.env.KOSMOS_8092_SHOTS + '/team-names-desktop.png' });
            const shotTouchOff = await phoneAtIfChromium(page, { width: 390, height: 900 });   // kosmos#9783: the phone shot is a phone (touch)
            await page.locator('#cstep-teammake').screenshot({ path: process.env.KOSMOS_8092_SHOTS + '/team-names-phone.png' });
            await shotTouchOff();
            await page.setViewportSize({ width: 1280, height: 900 });
          }
          const names = all.map((r) => r.name);
          chk(names.every((n) => /^[A-Za-z]{3,5}$/.test(n)) && new Set(names.map((n) => n.toLowerCase())).size === names.length && !names.some((n) => /^(emma|ava)$/i.test(n)) && await page.evaluate((ns) => ns.every((x, i) => ns.every((y, j) => i === j || !tcOneApart(x.toLowerCase(), y.toLowerCase()))), names),
            `${E} #8092 Use short names gives every row a short plain name, none twice, none one letter from another, none on the board`, JSON.stringify(names));
          chk(names[0] !== one[0].name && names.slice(1).every((n, i) => n !== before[i + 1].name), `${E} #8092 CONTROL: every row did change, the lead again too`, JSON.stringify({ before: before.map((r) => r.name), names }));
          await settle(page, () => document.getElementById('tc-name-said').textContent === 'Changed 3 names.');
          const bulkSaid = await page.evaluate(() => document.getElementById('tc-name-said').textContent);
          chk(bulkSaid === 'Changed 3 names.', `${E} #8092 Use short names says what it did`, JSON.stringify(bulkSaid));
          // Another alone, last, on a row Use short names already changed: Make must carry THIS name (the box and TC agree).
          await page.click('#tc-list li[data-slot="social"] .tc-another');
          const last = (await rows(page)).find((r) => r.slot === 'social').name;
          chk(last !== names[2], `${E} #8092 CONTROL: Another changed the last row after Use short names`, JSON.stringify({ was: names[2], now: last }));
          const shown = (await rows(page)).map((r) => r.name);
          await page.selectOption('#tc-project', 'none');
          await page.click('#tc-go');
          await settle(page, () => [...document.querySelectorAll('#tc-list .tc-state')].every((e) => e.textContent === 'Running'));
          chk(JSON.stringify(posted.map((b) => b.name)) === JSON.stringify(shown) && posted[2] && posted[2].name === last, `${E} #8092 the names made are the ones shown, Another's included`, JSON.stringify(posted.map((b) => b.name)));
          const after = await page.evaluate(() => ({ link: document.getElementById('tc-short-p').hidden, buttons: [...document.querySelectorAll('#tc-list .tc-another')].map((b) => getComputedStyle(b).display) }));
          chk(after.link && after.buttons.length === 3 && after.buttons.every((v) => v === 'none'), `${E} #8092 once the team starts, neither is offered`, JSON.stringify(after));
          chk(errs.length === 0, `${E} no page errors (#8092 arm)`, errs.join(' | '));
          await page.unrouteAll({ behavior: 'ignoreErrors' }).catch(() => {});
          await page.context().close();
        }

        /* --- #8092: the split view (consolidated layout): the rows lay out as on a phone, so the name box keeps room beside
           Another and the seat never meets it, and the box stays put when the run starts (#4935's rule). */
        {
          const { page, errs } = await newPage(1280);
          /* PR #8184 CI (twice of three runs, webkit): body.consolidated read false and the list measured 0 wide. The page's
             own paintStyles applies the board's layout when /api/style answers (applyLayout, which calls showTab again), so
             the split view is set only once that has run, and the arm waits until the split view holds before it measures. */
          await page.waitForFunction(() => typeof STYLE_TRIED !== 'undefined' && STYLE_TRIED === true, null, { timeout: 15000 }).catch(() => null);
          await page.evaluate(() => { document.documentElement.setAttribute('data-layout', 'consolidated'); showTab('agents'); });
          await settle(page, () => document.body.classList.contains('consolidated'));
          await page.evaluate(() => openTeamCreate('marketing'));
          await settle(page, () => document.querySelectorAll('#tc-list li').length === 3);
          const m = await page.evaluate(() => { const li = document.querySelector('#tc-list li'); const seat = li.querySelector('.tc-seat'), nb = li.querySelector('.tc-namebox');
            return { consolidated: document.body.classList.contains('consolidated'), box: li.querySelector('.tc-name').getBoundingClientRect().width, another: li.querySelector('.tc-another').getBoundingClientRect().width,
              seatClear: seat.getBoundingClientRect().bottom <= nb.getBoundingClientRect().top + 0.5 || seat.getBoundingClientRect().right <= nb.getBoundingClientRect().left, x: li.querySelector('.tc-name').getBoundingClientRect().left }; });
          chk(m.consolidated && m.box >= 2 * m.another && m.seatClear, `${E} #8092 in the split view the name box keeps room beside Another (at least twice its width), the seat clear of it`, JSON.stringify(m));
          await page.selectOption('#tc-project', 'none');
          await page.click('#tc-go');
          await settle(page, () => [...document.querySelectorAll('#tc-list .tc-state')].every((e) => e.textContent === 'Running'));
          const x2 = await page.evaluate(() => document.querySelector('#tc-list li .tc-name').getBoundingClientRect().left);
          chk(Math.abs(x2 - m.x) < 1, `${E} #8092 in the split view the name stays put once the run starts`, JSON.stringify({ before: m.x, after: x2 }));
          chk(errs.length === 0, `${E} no page errors (#8092 split arm)`, errs.join(' | '));
          await page.unrouteAll({ behavior: 'ignoreErrors' }).catch(() => {});
          await page.context().close();
        }

        /* --- #8092 follow-up: Use short names keeps a name the person typed; Another makes a row a suggestion again ------ */
        {
          const { page, errs } = await newPage(1280);
          await page.evaluate(() => openTeamCreate('marketing'));
          await settle(page, () => document.querySelectorAll('#tc-list li').length === 3);
          await page.fill('#tc-list li[data-slot="content"] .tc-name', 'Rosalind');
          const before = await rows(page);
          const at = (rs, slot) => rs.find((r) => r.slot === slot).name;
          await page.click('#tc-short');
          await settle(page, () => /Kept the name you typed\./.test(document.getElementById('tc-name-said').textContent));
          const after = await rows(page);
          const said = await page.evaluate(() => document.getElementById('tc-name-said').textContent);
          chk(at(after, 'content') === 'Rosalind' && at(after, 'lead') !== at(before, 'lead') && at(after, 'social') !== at(before, 'social') && said === 'Changed 2 names. Kept the name you typed.',
            `${E} #8092 Use short names keeps the name the person typed and says so`, JSON.stringify({ names: after.map((r) => r.name), said }));
          await page.click('#tc-list li[data-slot="content"] .tc-another');
          const another = at(await rows(page), 'content');
          await page.click('#tc-short');
          await settle(page, () => /Changed 3 names\./.test(document.getElementById('tc-name-said').textContent));
          const again = at(await rows(page), 'content');
          chk(again !== another, `${E} #8092 after Another the row is a suggestion again, so Use short names may change it`, JSON.stringify({ another, again }));
          // A typed name is kept (it is emptied later and then filled).
          await page.fill('#tc-list li[data-slot="lead"] .tc-name', 'Bartholomew');
          await page.click('#tc-short');
          await settle(page, () => /Kept the name you typed\./.test(document.getElementById('tc-name-said').textContent));
          chk(at(await rows(page), 'lead') === 'Bartholomew', `${E} #8092 the lead's typed name is kept`);
          // The suggestion typed back, spaces aside, is a suggestion again (the lead holds its typed name here).
          const sugg = at(await rows(page), 'content');
          await page.fill('#tc-list li[data-slot="content"] .tc-name', 'x');
          await page.fill('#tc-list li[data-slot="content"] .tc-name', ' ' + sugg + ' ');
          const typedBack = await page.evaluate(() => TC.members.find((m) => m.slot === 'content').typed);
          chk(typedBack === false, `${E} #8092 the suggestion typed back, spaces aside, is not a typed name`, JSON.stringify({ sugg, typedBack }));
          await page.fill('#tc-list li[data-slot="content"] .tc-name', sugg.toUpperCase());
          const upper = await page.evaluate(() => TC.members.find((m) => m.slot === 'content').typed);
          chk(upper === true, `${E} #8092 the suggestion in another case is their own spelling, so it is typed`, JSON.stringify({ sugg, upper }));
          // Two typed names (content, social; the lead emptied, so it is changed): the line says the plural.
          await page.fill('#tc-list li[data-slot="lead"] .tc-name', '');
          await page.fill('#tc-list li[data-slot="social"] .tc-name', 'Evangeline');
          await page.click('#tc-short');
          await settle(page, () => /Kept the 2 names you typed\./.test(document.getElementById('tc-name-said').textContent));
          const plural = await page.evaluate(() => document.getElementById('tc-name-said').textContent);
          chk(plural === 'Changed 1 name. Kept the 2 names you typed.' && at(await rows(page), 'social') === 'Evangeline', `${E} #8092 two typed names: kept, and the line says the plural`, JSON.stringify(plural));
          await page.fill('#tc-list li[data-slot="content"] .tc-name', '');
          await page.fill('#tc-list li[data-slot="social"] .tc-name', '');
          await page.fill('#tc-list li[data-slot="lead"] .tc-name', '');
          await page.click('#tc-short');
          await settle(page, () => /Changed 3 names\./.test(document.getElementById('tc-name-said').textContent) && document.querySelector('#tc-list li[data-slot="lead"] .tc-name').value !== '');
          const filled = at(await rows(page), 'lead');
          const emptiedSaid = await page.evaluate(() => document.getElementById('tc-name-said').textContent);
          chk(/^[A-Za-z]{3,5}$/.test(filled) && emptiedSaid === 'Changed 3 names.', `${E} #8092 emptied boxes (typed before) are filled by Use short names, none kept as typed`, JSON.stringify({ filled, emptiedSaid }));
          // No short name free (every one on the board): a typed row is kept, the others keep theirs, and the line says both;
          // Another on the typed row finds none and leaves it typed.
          await page.fill('#tc-list li[data-slot="content"] .tc-name', 'Rosalind');
          await page.evaluate(() => { TC.boardNames = namePoolFor(null).map((n) => n.toLowerCase()); });
          await page.click('#tc-short');
          await settle(page, () => /no other short name is free/.test(document.getElementById('tc-name-said').textContent));
          const noneSaid = await page.evaluate(() => document.getElementById('tc-name-said').textContent);
          chk(noneSaid === 'Kept the name you typed. 2 kept their names: no other short name is free.', `${E} #8092 with none free: the typed row is kept and the others keep theirs, said in one line`, JSON.stringify(noneSaid));
          await page.click('#tc-list li[data-slot="content"] .tc-another');
          await settle(page, () => document.getElementById('tc-name-said').textContent === 'No other short name is free.');
          const stillTyped = await page.evaluate(() => ({ typed: TC.members.find((m) => m.slot === 'content').typed, said: document.getElementById('tc-name-said').textContent }));
          chk(stillTyped.typed === true && stillTyped.said === 'No other short name is free.' && at(await rows(page), 'content') === 'Rosalind', `${E} #8092 Another with none free leaves a typed name typed`, JSON.stringify(stillTyped));
          chk(errs.length === 0, `${E} no page errors (#8092 typed arm)`, errs.join(' | '));
          await page.unrouteAll({ behavior: 'ignoreErrors' }).catch(() => {});
          await page.context().close();
        }

        /* --- #8092: a member that failed is renamed with Another, and Try again makes it under that name -------- */
        {
          const { page, errs, posted, script } = await newPage(1280);
          await page.evaluate(() => openTeamCreate('marketing'));
          await settle(page, () => document.querySelectorAll('#tc-list li').length === 3);
          // Not one letter from a teammate or a board agent (#9794 pool names, from the page's own functions): with Emma and Ava
          // on the board the lead's first free name is Mia (the control arm); beside a teammate "Mya" it is skipped and Emily
          // offered; with the real team back and "Mya" on the board instead, Mia is skipped again and Emily offered.
          const near = await page.evaluate(() => {
            const real = Math.random; Math.random = () => 0;
            const keep = TC.members.map((m) => m.name); const boardKeep = TC.boardNames;
            TC.boardNames = ['emma', 'ava']; TC.members[1].name = 'Qqq'; TC.members[2].name = 'Zzz';
            const control = tcShortName(TC.members[0]);
            TC.members[1].name = 'Mya';
            const got = tcShortName(TC.members[0]);
            TC.members.forEach((m, i) => { m.name = keep[i]; }); TC.boardNames = boardKeep;
            const board = (() => { TC.boardNames = ['emma', 'ava', 'mya']; const g = tcShortName(TC.members[0]); TC.boardNames = boardKeep; return g; })();
            Math.random = real;
            return { control, got, board, pair: [tcOneApart('mae', 'mai'), tcOneApart('ana', 'anil'), tcOneApart('ari', 'anir'), tcOneApart('ana', 'anna'), tcOneApart('anna', 'ana'), tcOneApart('mia', 'mai'), tcOneApart('mia', 'aim'), tcOneApart('amir', 'mira')] };
          });
          chk(near.control === 'Mia' && near.got === 'Emily' && near.board === 'Emily' && JSON.stringify(near.pair) === '[true,false,false,true,true,true,false,false]', `${E} #8092 a name one letter from a teammate's, or a board agent's, is not offered`, JSON.stringify(near));
          await page.click('#tc-short');
          const short = (await rows(page)).map((r) => r.name);
          script[short[2]] = 'that name could not be used just now';   // the last member is refused once
          await page.selectOption('#tc-project', 'none');
          await page.click('#tc-go');
          await settle(page, () => (document.querySelector('#tc-list li[data-slot="social"] .tc-retry')));
          const failed = await page.evaluate(() => { const b = document.querySelector('#tc-list li[data-slot="social"] .tc-another'); return { open: !!b && !b.disabled && getComputedStyle(b).display !== 'none', box: !document.querySelector('#tc-list li[data-slot="social"] .tc-name').disabled }; });
          chk(failed.open && failed.box, `${E} #8092 a failed member offers Another, as its name box is open`, JSON.stringify(failed));
          // A repaint while Another has focus (the watcher's, when another row changes) keeps the focus on Another.
          await page.focus('#tc-list li[data-slot="social"] .tc-another');
          await page.evaluate(() => { TC.paintedSig = null; tcPaint(); });
          chk(await page.evaluate(() => !!document.activeElement && document.activeElement.matches('#tc-list li[data-slot="social"] .tc-another')), `${E} #8092 a repaint keeps the keyboard on a failed row's Another`);
          await page.click('#tc-list li[data-slot="social"] .tc-another');
          const renamed = (await rows(page)).find((r) => r.slot === 'social').name;
          await page.click('#tc-list li[data-slot="social"] .tc-retry');
          await settle(page, () => [...document.querySelectorAll('#tc-list .tc-state')].every((e) => e.textContent === 'Running'));
          const last = posted[posted.length - 1];
          chk(renamed !== short[2] && last && last.name === renamed, `${E} #8092 Try again makes it under the name Another gave`, JSON.stringify({ was: short[2], renamed, posted: posted.map((b) => b.name) }));
          chk(errs.length === 0, `${E} no page errors (#8092 retry arm)`, errs.join(' | '));
          await page.unrouteAll({ behavior: 'ignoreErrors' }).catch(() => {});
          await page.context().close();
        }

        /* --- #5316 (Josh 11:06): the team step's Meta option says what its state is ---------------------
           A plain select shows an option's text as it is; an enabled option that still said "coming soon"
           read as disabled. Ready: offered, and its words are "Meta Muse". Switched on, not signed in:
           not offered, and its words say to sign in first. */
        for (const [muse, wantOff, wantText] of [
          [{ enabled: true, installed: true, signedIn: true }, false, 'Meta Muse'],
          [{ enabled: true, installed: true, signedIn: false }, true, 'Meta Muse \u00b7 sign in first'],
        ]) {
          const { page, errs } = await newPage(1280);
          await page.route('**/api/muse', (r) => r.fulfill({ status: 200, json: muse }));
          await page.route('**/api/accounts*', (r) => r.fulfill({ status: 200, json: { accounts: [] } }));
          await page.evaluate(() => { MUSE_CREATE = null; MUSE_CREATE_ASKING = null; });
          await page.evaluate(() => openTeamCreate('marketing'));
          await settle(page, () => document.querySelectorAll('#tc-list li').length === 3);
          await page.evaluate(() => museCreateAsk());
          const got = await page.evaluate(() => { const o = document.querySelector('#tc-provider option[value="meta"]');
            return o ? { off: o.disabled, text: o.textContent } : null; });
          chk(!!got && got.off === wantOff && got.text === wantText,
            `${E} #5316 Muse ${muse.signedIn ? 'ready' : 'not signed in'}: the team step's Meta option is ${wantOff ? 'not offered' : 'offered'} and reads "${wantText}"`, JSON.stringify(got));
          chk(errs.length === 0, `${E} no page errors (#5316 arm)`, errs.join(' | '));
          await page.unrouteAll({ behavior: 'ignoreErrors' }).catch(() => {});
          await page.context().close();
        }

        /* --- #4719: an account list slower than the 5 s wait still sets the default when it lands ---- */
        {
          const { page, errs } = await newPage(1280);
          const OA = { provider: 'openai', dir: '/acct/openai-late', email: 'me@example.com', isDefault: true, state: 'connected' };
          await page.route('**/api/accounts*', async (r) => { await new Promise((res) => setTimeout(res, 8000)); return await r.fulfill({ status: 200, json: { accounts: [OA] } }).catch(() => {}); });
          await page.evaluate(() => { CREATE_ACCOUNTS = []; CREATE_ACCOUNTS_KNOWN = false; });
          await page.evaluate(() => openTeamCreate('marketing'));
          await settle(page, () => document.querySelectorAll('#tc-list li').length === 3);
          const early = await page.evaluate(() => document.getElementById('tc-provider').value);
          await page.waitForFunction(() => document.getElementById('tc-provider').value === 'openai', null, { timeout: 10000 }).catch(() => null);
          const late = await page.evaluate(() => ({ p: document.getElementById('tc-provider').value, a: document.getElementById('tc-account').value }));
          chk(early === 'anthropic' && late.p === 'openai' && late.a === '/acct/openai-late',
            `${E} #4719 a slow account list moves the untouched team menu to OpenAI when it lands`, JSON.stringify({ early, late }));
          chk(errs.length === 0, `${E} no page errors (#4719 slow arm)`, errs.join(' | '));
          /* The board's /api/status poll can still be inside this check's route when the page closes: its
             fetched response is then disposed and route.fulfill throws an uncaught rejection that kills
             the whole check (CI, PR #4875, both attempts). Stop routing first, as render-login-expiry does. */
          await page.unrouteAll({ behavior: 'ignoreErrors' }).catch(() => {});
          await page.context().close();
        }

        /* --- the step, the happy path with one failure and its retry --------------------------- */
        {
          const { page, errs, posted, script, checkHold, pictures, portraitAsks, staticAsks, hellos, helloFail, helloHeld } = await newPage(1280);
          await page.evaluate(() => { TC_AUTO_HELLO = true; });   // #4936 is this arm's subject
          await page.evaluate(() => openTeamCreate('marketing'));
          await settle(page, () => document.querySelectorAll('#tc-list li').length === 3);
          const view = await page.evaluate(() => ({
            hello: !(document.getElementById('tc-hello') || { hidden: true }).hidden,
            shown: !document.getElementById('cstep-teammake').hidden && document.getElementById('cstep-role').hidden,
            title: document.getElementById('tc-title').textContent,
            purpose: document.getElementById('tc-purpose').textContent,
            go: document.getElementById('tc-go').textContent,
            note: document.getElementById('tc-note').textContent,
            project: document.getElementById('tc-project').value,
            projectText: document.getElementById('tc-project').selectedOptions[0].textContent,
          }));
          const r0 = await rows(page);
          chk(view.shown && view.title === 'Marketing Team' && view.purpose === 'Plans and runs your marketing.', `${E} openTeamCreate lands on the team step with the team's name and purpose`, JSON.stringify(view));
          chk(r0.map((r) => r.slot).join() === 'lead,content,social' && /leads the team/.test(r0[0].seat), `${E} one row per member, the lead first`, JSON.stringify(r0.map((r) => r.slot)));
          chk(r0.map((r) => r.name).join() === 'Maya,Leo,Ana' && r0.every((r) => r.editable), `${E} the suggested names are there and editable`, JSON.stringify(r0.map((r) => r.name)));
          chk(view.go === 'Create 3 agents' && /works on your AI plan/.test(view.note), `${E} ONE button says how many agents, and the note says they work on the person's AI plan`, view.go + ' | ' + view.note);
          chk(/works on your AI plan[^]*The lead briefs the rest of the team and checks their work on its own\.$/.test(view.note), `${E} the team's caution follows the AI plan line`, view.note);
          /* The second engine runs on the same sandbox, where the first made "Marketing": the new one must
             take the next free name rather than collide (a second Marketing team, for a person). */
          // chromium's run makes "Marketing" here and "Marketing 2" in the resume arm, so webkit's first is 3.
          const wantName = engineName === 'chromium' ? 'Marketing' : 'Marketing 3';
          chk(view.project === 'new' && view.projectText === 'A new project called ' + wantName, `${E} the project defaults to a new one named from the seed, the first free name`, view.projectText);

          await page.fill('#tc-list li[data-slot="lead"] .tc-name', 'Maya Okafor');
          script.Leo = 'an agent called Leo already exists';
          const projectsBefore = projects.readAll().length;
          /* Review 27: from the click until the run starts the names cannot be changed (they are being
             checked free, and a name typed after the check would be made unchecked). The pre-check is
             held so the arm looks while it is still out. */
          let releaseCheck; checkHold.p = new Promise((res) => { releaseCheck = res; });
          await page.click('#tc-go');
          await settle(page, () => [...document.querySelectorAll('#tc-list .tc-name')].every((i) => i.disabled));
          const locked = await rows(page);
          chk(locked.length === 3 && locked.every((r) => !r.editable) && posted.length === 0, `${E} from the click until the run starts, no name can be changed`, JSON.stringify(locked.map((r) => r.editable)) + ' posted=' + posted.length);
          releaseCheck();
          await settle(page, () => [...document.querySelectorAll('#tc-list .tc-state')].every((s) => /Running|Not made/.test(s.textContent)));
          const r1 = await rows(page);
          chk(!view.hello && await page.evaluate(() => { const b = document.getElementById('tc-hello'); return !b || b.hidden; }), `${E} no Go to your team before the team is made, nor while a member is not made`, String(view.hello));
          const made = projects.readAll().filter((p) => p.name === wantName);
          chk(projects.readAll().length === projectsBefore + 1 && made.length === 1, `${E} pressing the button made the project, for real`, String(projects.readAll().length - projectsBefore));
          const pid = made[0] && made[0].id;
          chk(posted.map((b) => b.name).join() === 'Maya Okafor,Leo,Ana', `${E} every member was posted to /api/agents, lead first`, JSON.stringify(posted.map((b) => b.name)));
          chk(posted.length === 3 && !posted[0].reportsTo && posted[1].reportsTo === 'maya-okafor' && posted[2].reportsTo === 'maya-okafor',
            `${E} each report is sent the renamed lead's machine name`, JSON.stringify(posted.map((b) => b.reportsTo)));
          chk(posted.every((b) => Array.isArray(b.projects) && b.projects[0] === pid), `${E} every member carries the new project`, JSON.stringify(posted.map((b) => b.projects)));
          chk(posted.every((b) => b.instructions === undefined && typeof b.teamInstructions === 'string' && b.teamInstructions.includes('**' + b.name + '**')),
            `${E} every member carries its team brief (layered into its role's instructions, never raw instructions), with its own name in it`);
          chk(r1[0].state === 'Running' && r1[2].state === 'Running' && !r1[0].editable, `${E} the lead and the other report are made, and a made name is no longer editable`, JSON.stringify(r1.map((r) => r.state)));
          chk(r1[1].state === 'Not made' && r1[1].why === 'An agent called Leo already exists.' && r1[1].retry && r1[1].editable,
            `${E} the failed one says why on its own row, keeps its name editable and offers Try again`, JSON.stringify(r1[1]));

          chk(hellos.length === 0, `${E} #4936 no hello while a member is not made`, JSON.stringify(hellos));
          helloFail.add('ana');   // #4936: Ana's hello will not be placed, so the step must stay and offer a retry
          await page.fill('#tc-list li[data-slot="content"] .tc-name', 'Leo Two');
          await page.click('#tc-list li[data-slot="content"] .tc-retry');
          await settle(page, () => [...document.querySelectorAll('#tc-list .tc-state')].every((s) => /^(Said hello|Could not say hello)$/.test(s.textContent)));
          const r2 = await rows(page);
          chk(posted.length === 4 && posted[3].name === 'Leo Two' && posted[3].reportsTo === 'maya-okafor' && posted[3].projects[0] === pid,
            `${E} Try again makes only that one, with its new name, the lead and the project`, JSON.stringify(posted.slice(3)));
          chk(hellos.length >= 3 && hellos[0].who === 'maya-okafor' && hellos.every((h) => h.text === 'hello' && h.automatic === true),
            `${E} #4936 once all are running, Kosmos says "hello" to each itself, the lead first`, JSON.stringify(hellos));
          chk(hellos.filter((h) => h.who === 'ana').length === 3 && hellos.filter((h) => h.who === 'leo-two').length === 1,
            `${E} #4936 a hello that is not placed is tried three times; a placed one once`, JSON.stringify(hellos.map((h) => h.who)));
          chk(r2.map((r) => r.state).join() === 'Said hello,Said hello,Could not say hello' && r2[2].retry,
            `${E} #4936 each row says whether its member was said hello to; the one that was not has Try again`, JSON.stringify(r2.map((r) => [r.state, r.retry])));
          const stay = await page.evaluate(() => ({ note: document.getElementById('tc-note').textContent, step: TC !== null && !document.getElementById('panel-create').hidden,
            go: (document.getElementById('tc-hello') || { textContent: null }).textContent, shown: !(document.getElementById('tc-hello') || { hidden: true }).hidden }));
          chk(stay.step && /1 of them may not have started: look at its row\./.test(stay.note) && stay.shown && stay.go === 'Go to your team',
            `${E} #4936 with one not started, the step stays, says so, and offers Go to your team`, JSON.stringify(stay));
          chk(/still know it as Leo\b/.test(r2[1].why), `${E} a member renamed on Try again says its made teammates still know the old name`, r2[1].why);
          chk(await page.evaluate(() => document.getElementById('tc-note').getAttribute('aria-live') === 'polite'), `${E} the step's progress line is a polite live region`);
          chk(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${E} the finished step does not scroll sideways`);
          /* Every member got a picture: this team ships no portraits for two of them, so each is the generated mark, a PNG. */
          await settle(page, () => typeof TC_UPLOADING !== 'undefined' && TC_UPLOADING === 0);
          const pic = Object.fromEntries(pictures.map((x) => [x.name, x.type]));
          chk(pictures.map((x) => x.name).sort().join() === 'ana,leo-two,maya-okafor',
            `${E} every member made got a picture, once each`, JSON.stringify(pictures));
          chk(/^image\/webp/.test(pic['maya-okafor'] || ''), `${E} #4720: the lead got the catalogue's portrait, read from /api/catalogue/portrait`, JSON.stringify(pic));
          chk(/^image\/png/.test(pic['leo-two'] || '') && /^image\/png/.test(pic.ana || ''),
            `${E} #4720: a portrait that cannot be had, and a member with none, get the generated mark`, JSON.stringify(pic));
          chk(portraitAsks.includes('marketing/lead') && portraitAsks.includes('marketing/content') && !portraitAsks.includes('marketing/social'),
            `${E} #4720: the portrait is asked by team and slot, only for members the catalogue gives one`, JSON.stringify(portraitAsks));
          chk(staticAsks.length === 0, `${E} #4720: the page never reads a catalogue image path under the board`, JSON.stringify(staticAsks));
          chk(r2.every((r) => !/not set/.test(r.state)), `${E} and no row says its picture was not set`, JSON.stringify(r2.map((r) => r.state)));
          chk(errs.length === 0, `${E} no page errors`, errs.join(' | '));
          /* #4936: Try again on Ana while it still is not placed: tried three more times, and the step still stays. */
          await page.focus('#tc-list li[data-slot="social"] .tc-retry'); await page.keyboard.press('Enter');   // review 15: a click does not focus a button on webkit
          // Review 13: the count is node's; the page condition waits for the row to settle again after its retries.
          await settle(page, () => /Could not say hello/.test((document.querySelector('#tc-list li[data-slot="social"] .tc-state') || {}).textContent || '')
            && !document.querySelector('#tc-list li[data-slot="social"] .tc-state').textContent.includes('Saying'));
          for (let i = 0; i < 40 && hellos.filter((h) => h.who === 'ana').length < 6; i++) await page.waitForTimeout(100);
          chk(hellos.filter((h) => h.who === 'ana').length === 6, `${E} #4936 a Try again that fails is tried three more times`, String(hellos.filter((h) => h.who === 'ana').length));
          chk(await page.evaluate(() => TC !== null && !document.getElementById('panel-create').hidden), `${E} #4936 a Try again that fails again keeps the step`);
          chk(await page.evaluate(() => (document.activeElement || {}).matches && document.activeElement.matches('#tc-list li[data-slot="social"] .tc-retry')),
            `${E} #4936 after a Try again fails again, focus is on the new Try again, not dropped on the row`, await page.evaluate(() => (document.activeElement || {}).outerHTML || '').then((h) => h.slice(0, 120)));
          /* #4959: Try again while the shared quota is out: the server holds the hello (could_not, held). Tried ONCE (another
             try cannot land before the reset), the row says the quota sentence and keeps Try again, and the step stays. */
          helloFail.delete('ana'); helloHeld.add('ana');
          await page.focus('#tc-list li[data-slot="social"] .tc-retry'); await page.keyboard.press('Enter');
          for (let i = 0; i < 40 && hellos.filter((h) => h.who === 'ana').length < 7; i++) await page.waitForTimeout(100);
          await settle(page, () => /Could not say hello/.test((document.querySelector('#tc-list li[data-slot="social"] .tc-state') || {}).textContent || ''));
          await page.waitForTimeout(400);   // TC_HELLO_GAP_MS is 50 here: a second try would have gone by now
          const heldRow = (await rows(page))[2];
          chk(hellos.filter((h) => h.who === 'ana').length === 7, `${E} #4959 a hello held on the shared quota is tried once, not three times`, String(hellos.filter((h) => h.who === 'ana').length));
          chk(heldRow.state === 'Could not say hello' && heldRow.retry && /shared Google quota is out until .+, so Kosmos sent nothing\./.test(heldRow.why) && !/T\d\d:\d\d:\d\d/.test(heldRow.why),
            `${E} #4959 a held hello's row says the quota is out until a local time, keeps Try again`, JSON.stringify(heldRow));
          chk(await page.evaluate(() => TC !== null && !document.getElementById('panel-create').hidden), `${E} #4959 a held hello keeps the step`);
          helloHeld.delete('ana'); helloFail.add('ana');   // the arms below expect Ana's hello refused as before
          /* Review 5: Back, then the same team again: a member not said hello to keeps the team, so it is resumed with
             its rows and Try again, not dropped for a new team. */
          await page.click('#tc-back');
          const backed = await page.evaluate(() => ({ team: TC !== null, step: !document.getElementById('cstep-teammake').hidden }));
          await page.evaluate(() => openTeamCreate('marketing'));
          const howAnother = await page.evaluate(() => { const m = document.getElementById('tc-msg'); return m.hidden ? '' : m.textContent; });
          chk(howAnother === 'You just made this Marketing Team. To make another, choose Go to your team first.', `${E} #4936 the same team picked again says how to make another`, howAnother);
          await settle(page, () => /Could not say hello/.test((document.querySelector('#tc-list li[data-slot="social"] .tc-state') || {}).textContent || ''));
          const re = await rows(page);
          chk(backed.team && !backed.step && re.map((r) => r.state).join() === 'Said hello,Said hello,Could not say hello' && re[2].retry,
            `${E} #4936 Back and the same team again resume it, the failed hello still with its Try again`, JSON.stringify({ backed, re: re.map((r) => [r.state, r.retry]) }));
          chk(await page.evaluate(() => { const s = document.querySelector('#tc-list li[data-slot="social"] .tc-state'); return s.classList.contains('failed') && !s.classList.contains('made'); }),
            `${E} #4936 a hello that failed is shown in the failure colour, not the success green`);
          /* "Go to your team": to the agents view (Josh: "take me to my agent view wherever I was and show me"), not into
             one agent's page, the new members' board cards marked, no team left to resume. */
          await page.evaluate(() => { window.openDetail = (who) => { window.__tcOpened = who; }; });
          await page.click('#tc-hello');
          await settle(page, () => document.querySelectorAll('.just-made').length >= 3);
          const went = await page.evaluate(() => ({ team: TC === null, panel: !document.getElementById('panel-create').hidden, opened: window.__tcOpened || null,
            marked: [...new Set([...document.querySelectorAll('.just-made')].map((e) => e.dataset.agent))].sort(),
            // Review 29: focus is on the card's "Open <name>" button; the card it sits in names the agent.
            focus: (((document.activeElement && document.activeElement.closest && document.activeElement.closest('[data-agent]')) || {}).dataset || {}).agent || null,
            named: !!(document.activeElement && document.activeElement.matches && document.activeElement.matches('.namego, [data-agent]')) }));
          await settle(page, () => /may not have started/.test((document.getElementById('tc-done-live') || { textContent: '' }).textContent));
          const wentSaid = await page.evaluate(() => (document.getElementById('tc-done-live') || { textContent: '' }).textContent);
          chk(wentSaid === '1 of them may not have started: look at its page. The new agents are marked on your board.',
            `${E} #4936 with a member not greeted, the screen reader is told so, never "said hello to your team"`, wentSaid);
          chk(went.team && !went.panel && !went.opened && went.marked.join() === 'ana,leo-two,maya-okafor' && went.marked.includes(went.focus) && went.named,
            `${E} #4936 Go to your team leaves the create view for the agents view, the new members' cards marked and one focused, no team left to resume`, JSON.stringify(went));
          /* Review 5: a rebuilt card loses focus; focus must come back to the new card, not stay on the page. */
          await page.evaluate(() => { const c = document.activeElement && document.activeElement.closest && document.activeElement.closest('[data-agent]'); if (c) c.__before = 1; });
          // Review 13: wait for an actual rebuild, not a fixed time; then give the mark loop its 500 ms to put focus back.
          // kosmos#8990: a poll that changes no card no longer rebuilds the grid or the list (setGridHtml, ALIST_HTML), and
          // these cards do not change, so the check makes the rebuild itself: it forgets both memos and repaints, which
          // replaces every card exactly as a poll that changed them does.
          await page.evaluate(() => { GRID_HTML = null; ALIST_HTML = null; repaintAgentOrder(); });   // eslint-disable-line no-undef
          // The repaint above is synchronous, so this wait is now only a guard; kept.rebuilt below asserts the rebuild.
          await page.waitForFunction(() => ![...document.querySelectorAll('.acard, .lrow')].some((e) => e.__before), null, { timeout: 12000 }).catch(() => null);
          await page.waitForTimeout(700);
          const kept = await page.evaluate(() => { const a = document.activeElement; const c = a && a.closest && a.closest('[data-agent]');
            return { focus: (c && c.dataset.agent) || null, body: a === document.body, rebuilt: !!c && !c.__before }; });
          chk(kept.rebuilt && !kept.body && ['ana', 'leo-two', 'maya-okafor'].includes(kept.focus), `${E} #4936 after the cards are rebuilt, focus is on a new member's card`, JSON.stringify(kept));
          /* Review 28: opening a team after that must not show the finished team's Go to your team while the new
             one loads. The load is never answered here, so this is the screen as it stands mid-load. */
          await page.route('**/api/teams/seeded/marketing', () => {});
          await page.evaluate(() => { openTeamCreate('marketing'); });
          await settle(page, () => /Loading the team/.test(document.getElementById('tc-title').textContent));
          const loading = await page.evaluate(() => ({ title: document.getElementById('tc-title').textContent, hello: !(document.getElementById('tc-hello') || { hidden: true }).hidden,
            options: document.getElementById('tc-project').options.length, tell: !(document.getElementById('tc-tell') || { disabled: true }).disabled }));
          chk(/Loading the team/.test(loading.title) && !loading.hello && loading.options === 0 && !loading.tell, `${E} while another team loads, the finished team's Go to your team, project menu and choice are not on offer`, JSON.stringify(loading));
          await page.unrouteAll({ behavior: 'ignoreErrors' }).catch(() => {});   // review 16: status reads in flight at close
          await page.close();
        }

        /* --- #4936: every hello placed: the step takes the person to the agents view on its own ------------------- */
        {
          const { page, errs, hellos, helloHold } = await newPage(1280);
          await page.evaluate(() => { TC_AUTO_HELLO = true; });
          let releaseLead; helloHold.mia = new Promise((res) => { releaseLead = res; });
          await page.evaluate(() => openTeamCreate('marketing'));
          await settle(page, () => document.querySelectorAll('#tc-list li').length === 3);
          await page.selectOption('#tc-project', 'none');
          await page.fill('#tc-list li[data-slot="lead"] .tc-name', 'Mia');
          await page.fill('#tc-list li[data-slot="content"] .tc-name', 'Lou');
          await page.fill('#tc-list li[data-slot="social"] .tc-name', 'Ari');
          await page.click('#tc-go');
          // The lead's hello is held: nobody else is said hello to until it is answered.
          for (let i = 0; i < 60 && hellos.length === 0; i++) await page.waitForTimeout(100);
          await page.waitForTimeout(600);
          chk(hellos.map((h) => h.who).join() === 'mia', `${E} #4936 while the lead's hello is unanswered, no other member is said hello to`, JSON.stringify(hellos.map((h) => h.who)));
          releaseLead();
          await settle(page, () => typeof TC !== 'undefined' && TC === null && document.querySelectorAll('.just-made').length >= 3);
          const auto = await page.evaluate(() => ({ panel: !document.getElementById('panel-create').hidden,
            marked: [...new Set([...document.querySelectorAll('.just-made')].map((e) => e.dataset.agent))].sort(),
            said: (document.getElementById('tc-done-live') || { textContent: '' }).textContent }));
          chk(hellos.length === 3 && hellos[0].who === 'mia' && hellos.slice(1).map((h) => h.who).sort().join() === 'ari,lou',
            `${E} #4936 the lead is said hello to first, then the others, once each`, JSON.stringify(hellos.map((h) => h.who)));
          chk(!auto.panel && auto.marked.join() === 'ari,lou,mia', `${E} #4936 all placed: the step leaves for the agents view on its own, the new members marked`, JSON.stringify(auto));
          await settle(page, () => /Kosmos said hello to your team\./.test((document.getElementById('tc-done-live') || { textContent: '' }).textContent));
          const said = await page.evaluate(() => { const l = document.getElementById('tc-done-live'); return l ? [l.textContent, l.getAttribute('aria-live')] : null; });
          chk(said && said[0] === 'Kosmos said hello to your team. The new agents are marked on your board.' && said[1] === 'polite',
            `${E} #4936 a screen reader is told the team started and where the members are`, JSON.stringify(said));
          chk(errs.length === 0, `${E} no page errors (#4936 all-placed arm)`, errs.join(' | '));
          await page.unrouteAll({ behavior: 'ignoreErrors' }).catch(() => {});
          await page.context().close();
        }

        /* --- #11271: a board that already fills a phone: the list re-sorts after the page lands on the new team, and the
           page follows it, unless the person has taken over -------------------------------------------------------- */
        for (const { view, theirs, old, names } of [
          { view: 'grid', theirs: false, old: 12, names: ['Kit', 'Lux', 'Moe'] },
          { view: 'grid', theirs: true, old: 12, names: ['Nia', 'Oto', 'Pam'] },
          { view: 'list', theirs: false, old: 40, names: ['Quin', 'Rex', 'Sol'] },   // what a phone through Kosmos+ shows
        ]) {
          const A = `${E} #11271 ${view}, ${theirs ? 'the person pressed a key' : 'nobody touched the page'}:`;
          const { page, errs, talkedAt, stateOf } = await newPage(390);
          for (let i = 1; i <= old; i++) { stateOf['old-' + i] = 'idle'; talkedAt['old-' + i] = new Date(Date.now() - i * 3600e3).toISOString(); }
          await page.evaluate((v) => { TC_AUTO_HELLO = true; TC_JUST_MADE_MS = 60000; layoutApply('agents', v); }, view);   // eslint-disable-line no-undef
          await page.evaluate(() => openTeamCreate('marketing'));
          await settle(page, () => document.querySelectorAll('#tc-list li').length === 3);
          await page.selectOption('#tc-project', 'none');
          await page.fill('#tc-list li[data-slot="lead"] .tc-name', names[0]);
          await page.fill('#tc-list li[data-slot="content"] .tc-name', names[1]);
          await page.fill('#tc-list li[data-slot="social"] .tc-name', names[2]);
          await page.click('#tc-go');
          // Where the new agents' cards are in the list, and whether one is wholly on the screen.
          const look = () => page.evaluate(() => {
            const cards = [...document.querySelectorAll('.acard[data-agent], .lrow[data-agent]')].filter((e) => e.offsetParent);
            const mine = cards.filter((e) => e.classList.contains('just-made'));
            return { n: cards.length, at: mine.map((e) => cards.indexOf(e)), focus: mine.some((e) => e.contains(document.activeElement)), seen: mine.some((e) => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }) };
          });
          const until = async (ok, ms) => { let l = null; for (let t = 0; t < ms; t += 100) { l = await look(); if (ok(l)) return l; await page.waitForTimeout(100); } return l; };
          const landed = await until((l) => l.at.length === 3 && l.seen, 20000);
          chk(landed.at.length === 3 && landed.at[0] >= old && landed.seen && landed.focus, `${A} it lands on the new agents, below the ${old} already there, one of them focused`, JSON.stringify(landed));
          if (theirs) await page.keyboard.press('Shift');
          for (const n of names) talkedAt[slug(n)] = new Date().toISOString();   // the board has now heard of the hellos
          const sorted = await until((l) => l.at[0] === 0, 15000);
          chk(sorted.at.join() === '0,1,2', `${A} the list then puts them first`, JSON.stringify(sorted));
          if (theirs) {
            await page.waitForTimeout(1500);
            const stayed = await look();
            chk(!stayed.seen, `${A} the page is left where they have it`, JSON.stringify(stayed));
          } else {
            const followed = await until((l) => l.seen && l.focus, 10000);
            chk(followed.seen && followed.focus, `${A} a new agent is still on the screen, and still focused`, JSON.stringify(followed));
          }
          chk(errs.length === 0, `${A} no page errors`, errs.join(' | '));
          await page.unrouteAll({ behavior: 'ignoreErrors' }).catch(() => {});
          await page.context().close();
        }

        /* --- #4936 review 5: Back while the hellos run: they finish, and the screen is NOT moved to the agents view --- */
        {
          const { page, errs, hellos, helloHold } = await newPage(1280);
          await page.evaluate(() => { TC_AUTO_HELLO = true; });
          let releaseLead; helloHold.rue = new Promise((res) => { releaseLead = res; });
          await page.evaluate(() => openTeamCreate('marketing'));
          await settle(page, () => document.querySelectorAll('#tc-list li').length === 3);
          await page.selectOption('#tc-project', 'none');
          await page.fill('#tc-list li[data-slot="lead"] .tc-name', 'Rue');
          await page.fill('#tc-list li[data-slot="content"] .tc-name', 'Tam');
          await page.fill('#tc-list li[data-slot="social"] .tc-name', 'Vic');
          await page.click('#tc-go');
          for (let i = 0; i < 60 && hellos.length === 0; i++) await page.waitForTimeout(100);
          const live = await page.evaluate(() => TC !== null && tcLive());
          await page.click('#tc-back');
          releaseLead();
          await settle(page, () => typeof TC !== 'undefined' && TC === null);
          await page.waitForTimeout(600);   // room for a wrong move to the agents view
          const stayed = await page.evaluate(() => ({ team: TC === null, panel: !document.getElementById('panel-create').hidden,
            pick: !document.getElementById('cstep-team').hidden, marked: document.querySelectorAll('.just-made').length }));
          chk(live && hellos.length === 3 && stayed.team && stayed.panel && stayed.pick && stayed.marked === 0,
            `${E} #4936 Back while the lead's hello is held: the team stays live, the hellos finish, and the person is left where they went`, JSON.stringify({ live, hellos: hellos.map((h) => h.who), stayed }));
          chk(errs.length === 0, `${E} no page errors (#4936 Back-while-greeting arm)`, errs.join(' | '));
          await page.unrouteAll({ behavior: 'ignoreErrors' }).catch(() => {});
          await page.context().close();
        }

        /* --- #4936: an UNCONFIRMED hello may have arrived: never sent again, the row says to look, the step stays --- */
        {
          const { page, errs, hellos, helloUnsure } = await newPage(1280);
          await page.evaluate(() => { TC_AUTO_HELLO = true; });
          helloUnsure.add('kit');
          await page.evaluate(() => openTeamCreate('marketing'));
          await settle(page, () => document.querySelectorAll('#tc-list li').length === 3);
          await page.selectOption('#tc-project', 'none');
          await page.fill('#tc-list li[data-slot="lead"] .tc-name', 'Bo');
          await page.fill('#tc-list li[data-slot="content"] .tc-name', 'Kit');
          await page.fill('#tc-list li[data-slot="social"] .tc-name', 'Cy');
          await page.click('#tc-go');
          await settle(page, () => [...document.querySelectorAll('#tc-list .tc-state')].every((s) => /^(Said hello|Hello not confirmed)$/.test(s.textContent)));
          await page.waitForTimeout(300);   // room for a wrong retry to show
          const u = await rows(page);
          const kept = await page.evaluate(() => TC !== null && !document.getElementById('panel-create').hidden);
          chk(hellos.filter((h) => h.who === 'kit').length === 1, `${E} #4936 an unconfirmed hello is sent once, never again (it may have arrived)`, JSON.stringify(hellos.map((h) => h.who)));
          chk(u[1].state === 'Hello not confirmed' && !u[1].retry && /Look at its page/.test(u[1].why || ''), `${E} #4936 its row says to look, with no Try again`, JSON.stringify(u[1]));
          chk(kept, `${E} #4936 with one unconfirmed, the step stays`);
          /* Review 5/6: an unconfirmed hello has no retry, so it does not keep the team: Back drops it and the same team
             picked again is a new one, not the finished one resumed. */
          await page.click('#tc-back');
          const dropped = await page.evaluate(() => TC === null);
          await page.evaluate(() => openTeamCreate('marketing'));
          await settle(page, () => document.querySelectorAll('#tc-list li').length === 3 && !document.getElementById('tc-go').hidden);
          const fresh = await rows(page);
          chk(dropped && fresh.every((r) => r.editable && r.state === ''), `${E} #4936 Back after an unconfirmed hello drops the team; the same team again starts fresh`, JSON.stringify({ dropped, fresh: fresh.map((r) => [r.state, r.editable]) }));
          chk(errs.length === 0, `${E} no page errors (#4936 unconfirmed arm)`, errs.join(' | '));
          await page.unrouteAll({ behavior: 'ignoreErrors' }).catch(() => {});
          await page.context().close();
        }

        /* --- #4936 review 23: every hello placed while a picture is still going up: the step says it is setting the
           pictures and does not leave until it lands, then leaves on its own -------------------------------------- */
        {
          const { page, errs, hellos, pictureHold } = await newPage(1280);
          await page.evaluate(() => { TC_AUTO_HELLO = true; });
          let releasePic; pictureHold.pia = new Promise((res) => { releasePic = res; });
          await page.evaluate(() => openTeamCreate('marketing'));
          await settle(page, () => document.querySelectorAll('#tc-list li').length === 3);
          await page.selectOption('#tc-project', 'none');
          await page.fill('#tc-list li[data-slot="lead"] .tc-name', 'Pia');
          await page.fill('#tc-list li[data-slot="content"] .tc-name', 'Rex');
          await page.fill('#tc-list li[data-slot="social"] .tc-name', 'Sol');
          await page.click('#tc-go');
          await settle(page, () => /Setting their pictures, then taking you to them/.test((document.getElementById('tc-note') || {}).textContent || ''));
          await page.waitForTimeout(800);   // room for a wrong leave while the picture is held
          const held = await page.evaluate(() => ({ team: TC !== null, panel: !document.getElementById('panel-create').hidden, note: document.getElementById('tc-note').textContent }));
          chk(hellos.length === 3 && held.team && held.panel && /Setting their pictures, then taking you to them…/.test(held.note),
            `${E} #4936 with a picture still going up, the step says so and does not leave yet`, JSON.stringify({ held, hellos: hellos.map((h) => h.who) }));
          releasePic();
          await settle(page, () => typeof TC !== 'undefined' && TC === null && document.querySelectorAll('.just-made').length >= 3);
          chk(await page.evaluate(() => TC === null && document.getElementById('panel-create').hidden), `${E} #4936 once the picture lands, the step leaves for the agents view on its own`);
          chk(errs.length === 0, `${E} no page errors (#4936 held-picture arm)`, errs.join(' | '));
          await page.unrouteAll({ behavior: 'ignoreErrors' }).catch(() => {});
          await page.context().close();
        }

        /* --- #4936 review 7: every hello placed but a picture failed: the step stays so its row can say so ----------- */
        {
          const { page, errs, hellos, pictureFail } = await newPage(1280);
          await page.evaluate(() => { TC_AUTO_HELLO = true; });
          pictureFail.add('lu'); pictureFail.add('jo');   // the lead's too: its row has the longest seat ("leads the team")
          await page.evaluate(() => openTeamCreate('marketing'));
          await settle(page, () => document.querySelectorAll('#tc-list li').length === 3);
          await page.selectOption('#tc-project', 'none');
          await page.fill('#tc-list li[data-slot="lead"] .tc-name', 'Jo');
          await page.fill('#tc-list li[data-slot="content"] .tc-name', 'Lu');
          await page.fill('#tc-list li[data-slot="social"] .tc-name', 'Mo');
          await page.click('#tc-go');
          // Review 13: `hellos` lives here in node, never inside the page condition (it would throw, and the wait return at once).
          await settle(page, () => typeof TC_UPLOADING !== 'undefined' && TC_UPLOADING === 0
            && [...document.querySelectorAll('#tc-list .tc-state')].every((s) => /^Said hello/.test(s.textContent)));   // review 15: every hello landed
          chk(hellos.length === 3, `${E} #4936 every member was said hello to once (picture-failed arm)`, JSON.stringify(hellos.map((h) => h.who)));
          await page.waitForTimeout(600);   // room for a wrong move to the agents view
          const pf = await page.evaluate(() => ({ team: TC !== null, panel: !document.getElementById('panel-create').hidden,
            row: (document.querySelector('#tc-list li[data-slot="content"] .tc-state') || {}).textContent || '', marked: document.querySelectorAll('.just-made').length,
            note: document.getElementById('tc-note').textContent, go: !(document.getElementById('tc-hello') || { hidden: true }).hidden }));
          chk(pf.team && pf.panel && pf.row === 'Said hello (picture not set)' && pf.marked === 0 && /2 pictures were not set: see their rows\./.test(pf.note) && pf.go,
            `${E} #4936 all hellos placed but two pictures failed: the step stays, the row and the note say so (counted), and Go to your team is offered`, JSON.stringify(pf));
          /* Review 10: on a phone the longer hello states fit: nothing scrolls sideways and the status stays inside its row. */
          const phoneTouchOff2 = await phoneAtIfChromium(page, { width: 390, height: 844 });   // kosmos#9783: a phone is narrow AND touch since #9608
          await page.waitForTimeout(200);
          const narrow = await page.evaluate(() => { const li = document.querySelector('#tc-list li[data-slot="lead"]'); const st = li.querySelector('.tc-state'); const seat = li.querySelector('.tc-seat');
            const a = st.getBoundingClientRect(), b = li.getBoundingClientRect(), c = seat.getBoundingClientRect();
            // Review 20: the boxes can sit apart while the seat's TEXT overflows its box, so the text is measured too.
            return { fits: document.documentElement.scrollWidth <= innerWidth, inside: a.right <= b.right + 1 && a.left >= b.left - 1, apart: c.right <= a.left + 1,
              seatText: seat.scrollWidth <= seat.clientWidth + 1, state: st.textContent }; });
          chk(narrow.fits && narrow.inside && narrow.apart && narrow.seatText && narrow.state === 'Said hello (picture not set)',
            `${E}${engineName === 'chromium' ? '' : ' [WebKit: a narrow mouse window, kosmos#9783]'} #4936 at phone width the lead's long hello state and its "leads the team" seat do not overlap, and nothing scrolls sideways`, JSON.stringify(narrow));
          await phoneTouchOff2();
          await page.setViewportSize({ width: 1280, height: 900 });
          await page.click('#tc-hello');
          await settle(page, () => TC === null && document.querySelectorAll('.just-made').length >= 3);
          chk(await page.evaluate(() => TC === null && document.getElementById('panel-create').hidden), `${E} #4936 and Go to your team leaves for the agents view`);
          chk(errs.length === 0, `${E} no page errors (#4936 picture-failed arm)`, errs.join(' | '));
          await page.unrouteAll({ behavior: 'ignoreErrors' }).catch(() => {});
          await page.context().close();
        }

        /* --- #4936 review 18: a member still starting reads "Waiting for it to start…", is not typed into, and is said hello
           to once it is up; meanwhile another team picked is told this one is still saying hello -------------------- */
        {
          const { page, errs, hellos, stateOf, helloHold } = await newPage(1280);
          await page.evaluate(() => { TC_AUTO_HELLO = true; TC_HELLO_GAP_MS = 600; });   // 10 waits: about 6 s of room
          // The check's catalogue knows only Marketing, so Household cannot load here: what is asserted is that the page
          // ASKED for it (and did not go to the agents view), not that it rendered.
          let householdAsked = 0;
          await page.route('**/api/teams/seeded/household*', (r) => { householdAsked += 1; return r.continue(); });
          stateOf.zed = 'unknown';
          let releaseLead; helloHold.una = new Promise((res) => { releaseLead = res; });
          await page.evaluate(() => openTeamCreate('marketing'));
          await settle(page, () => document.querySelectorAll('#tc-list li').length === 3);
          await page.selectOption('#tc-project', 'none');
          await page.fill('#tc-list li[data-slot="lead"] .tc-name', 'Una');
          await page.fill('#tc-list li[data-slot="content"] .tc-name', 'Vin');
          await page.fill('#tc-list li[data-slot="social"] .tc-name', 'Zed');
          await page.click('#tc-go');
          for (let i = 0; i < 80 && hellos.length === 0; i++) await page.waitForTimeout(100);
          // The lead's hello is held: another team picked now is told this one is still saying hello, and does not open.
          await page.evaluate(() => openTeamCreate('household'));
          const busy = await page.evaluate(() => ({ msg: document.getElementById('tc-msg').textContent, title: document.getElementById('tc-title').textContent, team: TC && TC.key }));
          chk(busy.msg === 'Kosmos is still saying hello to your Marketing Team. You can make another team once it finishes.' && busy.team === 'marketing',
            `${E} #4936 another team picked while the hellos run is told this one is still saying hello, and this one is kept`, JSON.stringify(busy));
          releaseLead();
          await settle(page, () => /^Waiting for it to start/.test((document.querySelector('#tc-list li[data-slot="social"] .tc-state') || {}).textContent || ''));
          const waiting = await rows(page);
          chk(waiting[2].state === 'Waiting for it to start…' && hellos.filter((h) => h.who === 'zed').length === 0,
            `${E} #4936 a member the board cannot read yet shows "Waiting for it to start…" and is not typed into`, JSON.stringify([waiting[2], hellos.map((h) => h.who)]));
          // Review 19/25: still unknown for 1.5 s (2.5 gaps): the review-19 loop burned all its looks back to back by now.
          await page.waitForTimeout(1500);
          const still = await rows(page);
          chk(still[2].state === 'Waiting for it to start…' && hellos.filter((h) => h.who === 'zed').length === 0,
            `${E} #4936 it is still waited for after more than three gaps, and still not typed into`, JSON.stringify([still[2], hellos.map((h) => h.who)]));
          delete stateOf.zed;   // it comes up
          // Review 23: the person asked for Household meanwhile, so once every hello is placed THAT team opens, not the
          // agents view.
          const before = householdAsked;   // picking it while Marketing was in flight loaded nothing; opening it after does
          for (let i = 0; i < 100 && householdAsked === before; i++) await page.waitForTimeout(100);
          await page.waitForTimeout(400);
          const after = await page.evaluate(() => ({ marketing: !!(TC && TC.key === 'marketing'), panel: !document.getElementById('panel-create').hidden, marked: document.querySelectorAll('.just-made').length,
            said: (document.getElementById('tc-done-live') || { textContent: '' }).textContent }));
          chk(hellos.filter((h) => h.who === 'zed').length === 1 && householdAsked > before && !after.marketing && after.panel && after.marked === 0
            && after.said === 'Kosmos said hello to your Marketing Team. It is on your board.',
            `${E} #4936 once it is up it is said hello to once, and the team asked for meanwhile opens (not the agents view)`, JSON.stringify({ after, hellos: hellos.map((h) => h.who) }));
          chk(errs.length === 0, `${E} no page errors (#4936 waiting arm)`, errs.join(' | '));
          await page.unrouteAll({ behavior: 'ignoreErrors' }).catch(() => {});
          await page.context().close();
        }

        /* --- #4936 review 9: a member asking something on its page is not typed into; a 409 (held) says the server's
           reason on the row; both offer Try again --------------------------------------------------------------- */
        {
          const { page, errs, hellos, helloStatus, stateOf } = await newPage(1280);
          await page.evaluate(() => { TC_AUTO_HELLO = true; });
          stateOf.ned = 'needs_you'; helloStatus.oz = 409;
          await page.evaluate(() => openTeamCreate('marketing'));
          await settle(page, () => document.querySelectorAll('#tc-list li').length === 3);
          await page.selectOption('#tc-project', 'none');
          await page.fill('#tc-list li[data-slot="lead"] .tc-name', 'Pam');
          await page.fill('#tc-list li[data-slot="content"] .tc-name', 'Ned');
          await page.fill('#tc-list li[data-slot="social"] .tc-name', 'Oz');
          await page.click('#tc-go');
          await settle(page, () => [...document.querySelectorAll('#tc-list .tc-state')].every((s) => /^(Said hello|Could not say hello)$/.test(s.textContent)));
          const q = await rows(page);
          const sentQ = (n) => hellos.filter((h) => h.who === n).length;
          chk(q[1].state === 'Could not say hello' && q[1].retry && /waiting on something on its page/.test(q[1].why) && sentQ('ned') === 0,
            `${E} #4936 a member asking something is not typed into: its row says why, with Try again`, JSON.stringify([q[1], sentQ('ned')]));
          chk(q[2].state === 'Could not say hello' && q[2].retry && /refused here/i.test(q[2].why) && sentQ('oz') === 3,
            `${E} #4936 a 409 is tried three times and the row says the server's reason`, JSON.stringify([q[2], sentQ('oz')]));
          /* Answered: Try again now says hello, and with every hello placed the step leaves on its own. */
          delete stateOf.ned;
          await page.click('#tc-list li[data-slot="content"] .tc-retry');
          await settle(page, () => /Said hello/.test((document.querySelector('#tc-list li[data-slot="content"] .tc-state') || {}).textContent || ''));
          chk(sentQ('ned') === 1 && await page.evaluate(() => TC !== null), `${E} #4936 Try again after the question is answered says hello once; Oz still not greeted keeps the step`, String(sentQ('ned')));
          delete helloStatus.oz;
          await page.click('#tc-list li[data-slot="social"] .tc-retry');
          await settle(page, () => typeof TC !== 'undefined' && TC === null && document.querySelectorAll('.just-made').length >= 3);
          chk(await page.evaluate(() => TC === null && document.getElementById('panel-create').hidden), `${E} #4936 a Try again that places the last hello leaves for the agents view on its own`);
          /* Review 10: every held state the page knows says its own reason; a state not held, and a board that cannot be
             read, say nothing, so the hello goes ahead. */
          // Review 27: the held states go straight into the page's shared board read, never into /api/status, so the
          // board never draws cards for these fake agents (a card for a state it was never given could throw).
          const heldSay = await page.evaluate(async () => {
            const fake = (n, state) => ({ sessionName: n, name: n, isAgentSession: true, isNamedOurs: true, state });
            const agents = [fake('h-auth', 'auth_failed'), fake('h-rate', 'rate_limited'), fake('h-stop', 'stopped'), fake('h-lost', 'connection_lost'), fake('h-unk', 'unknown'), fake('h-idle', 'idle')];
            const ask = async (n) => { TC_STATUS_READ = { at: Date.now(), p: Promise.resolve(agents) }; return tcHelloHeld(n); };
            return { auth: await ask('h-auth'), rate: await ask('h-rate'), stop: await ask('h-stop'), lost: await ask('h-lost'), unk: await ask('h-unk'), idle: await ask('h-idle'), none: await ask('nobody-here') };
          });
          const txt = (h) => (h && h.text) || '';
          chk(/sign-in failed/.test(txt(heldSay.auth)) && !heldSay.auth.transient && /at its limit/.test(txt(heldSay.rate)) && !heldSay.rate.transient
            && /is stopped/.test(txt(heldSay.stop)) && !heldSay.stop.transient && /not ready/.test(txt(heldSay.lost)) && heldSay.lost.transient
            && /not ready/.test(txt(heldSay.unk)) && heldSay.unk.transient
            && heldSay.idle === null && heldSay.none === null, `${E} #4936 each held state says why (not ready is waited out, the rest stop); an idle member and one the board does not list hold nothing`, JSON.stringify(heldSay));
          await page.route('**/api/status*', (r) => r.fulfill({ status: 500, body: 'no' }));
          chk(await page.evaluate(() => { TC_STATUS_READ = null; return tcHelloHeld('h-auth'); }) === null, `${E} #4936 a board that cannot be read holds nothing (the hello goes ahead)`);
          chk(errs.length === 0, `${E} no page errors (#4936 held-member arm)`, errs.join(' | '));
          await page.unrouteAll({ behavior: 'ignoreErrors' }).catch(() => {});
          await page.context().close();
        }

        /* --- #4936 review 6: the refusals: a 404 (before delivery) is tried 3 times and offers Try again; a 400 and a hello
           the board never answers may have arrived (a 400 is the route's catch-all), so each is sent once, never again --------------------------- */
        {
          const { page, errs, hellos, helloStatus, helloHang } = await newPage(1280);
          await page.evaluate(() => { TC_AUTO_HELLO = true; TC_HELLO_TIMEOUT_MS = 800; });
          helloHang.add('gus'); helloStatus.hal = 404; helloStatus.ivy = 400;
          await page.evaluate(() => openTeamCreate('marketing'));
          await settle(page, () => document.querySelectorAll('#tc-list li').length === 3);
          await page.selectOption('#tc-project', 'none');
          await page.fill('#tc-list li[data-slot="lead"] .tc-name', 'Gus');
          await page.fill('#tc-list li[data-slot="content"] .tc-name', 'Hal');
          await page.fill('#tc-list li[data-slot="social"] .tc-name', 'Ivy');
          await page.click('#tc-go');
          await settle(page, () => [...document.querySelectorAll('#tc-list .tc-state')].every((s) => /^(Could not say hello|Hello not confirmed)$/.test(s.textContent)));
          await page.waitForTimeout(400);   // room for a wrong resend
          const st = await rows(page);
          const sent = (n) => hellos.filter((h) => h.who === n).length;
          chk(st[0].state === 'Hello not confirmed' && !st[0].retry && sent('gus') === 1, `${E} #4936 a hello the board never answers is given up as not confirmed, sent once`, JSON.stringify([st[0], sent('gus')]));
          chk(st[1].state === 'Could not say hello' && st[1].retry && sent('hal') === 3, `${E} #4936 a 4xx refusal (before delivery) is tried three times, then offers Try again`, JSON.stringify([st[1], sent('hal')]));
          chk(st[2].state === 'Hello not confirmed' && !st[2].retry && sent('ivy') === 1, `${E} #4936 a 400 is the route's catch-all, which may follow a delivery: sent once, never again`, JSON.stringify([st[2], sent('ivy')]));
          chk(errs.length === 0, `${E} no page errors (#4936 refusals arm)`, errs.join(' | '));
          await page.unrouteAll({ behavior: 'ignoreErrors' }).catch(() => {});
          await page.context().close();
        }

        /* --- #4557 round 30: the REAL way in (New Agent > Team > pick > Create, no page.evaluate), focus, Back idle -- */
        {
          const { page, errs } = await newPage(1280);
          await page.evaluate(() => openCreate());
          await page.click('#cstep-kind [data-path="team"]');
          await settle(page, () => [...document.getElementById('team-seeded').options].some((o) => o.value === 'marketing'));
          await page.selectOption('#team-seeded', 'marketing');
          await page.click('#team-seeded-go');
          await settle(page, () => !document.getElementById('cstep-teammake').hidden && document.querySelectorAll('#tc-list li').length === 3);
          const real = await page.evaluate(() => ({
            shown: !document.getElementById('cstep-teammake').hidden, pick: !document.getElementById('cstep-team').hidden,
            focus: (document.activeElement || {}).id || '', rows: document.querySelectorAll('#tc-list li').length,
            oneBack: document.getElementById('create-back').hidden && document.getElementById('create-path-back').hidden,
          }));
          chk(real.shown && !real.pick && real.rows === 3, `${E} Create on the Team screen opens the team step for real (not a stub)`, JSON.stringify(real));
          chk(real.focus === 'tc-title', `${E} arriving on the team step puts focus on its title, not the page`, JSON.stringify(real));
          chk(real.oneBack, `${E} the team step has one back control (its own Back), not All agents beside it`, JSON.stringify(real));
          // Back while idle (nothing started): the team is dropped and the Team screen is back, with its title focused.
          await page.click('#tc-back');
          await settle(page, () => !document.getElementById('cstep-team').hidden);
          const idle = await page.evaluate(() => ({
            pick: !document.getElementById('cstep-team').hidden, gone: document.getElementById('cstep-teammake').hidden,
            focus: (document.activeElement || {}).id || '', dropped: (typeof TC === 'undefined') || TC === null,
          }));
          chk(idle.pick && idle.gone && idle.dropped && idle.focus === 'cstep-team-title', `${E} Back while idle returns to the Team screen and drops the unstarted team`, JSON.stringify(idle));
          chk(errs.length === 0, `${E} no page errors (real-path arm)`, errs.join(' | '));
          await page.close();
        }

        /* --- a lead that fails holds the others until it is made -------------------------------- */
        {
          const { page, errs, posted, script } = await newPage(1280);
          /* #4719: this arm's accounts are its own (a Claude and an OpenAI account), so the menu starts on
             Claude and the change to OpenAI below is a change. Under the runner the board's home is shared by
             every check, and an OpenAI-only list left there by another made the default OpenAI (0.7.16 cut). */
          const CL = { provider: 'anthropic', dir: '/acct/claude', email: 'me@example.com', isDefault: true, state: 'connected' };
          const OA = { provider: 'openai', dir: '/acct/openai', email: 'me@example.com', isDefault: true, state: 'connected' };
          await page.route('**/api/accounts*', (r) => r.fulfill({ status: 200, json: { accounts: [CL, OA] } }));
          await page.evaluate(() => { CREATE_ACCOUNTS = []; CREATE_ACCOUNTS_KNOWN = false; });   // read again, from the route
          await page.evaluate(() => openTeamCreate('marketing'));
          await settle(page, () => document.querySelectorAll('#tc-list li').length === 3);
          await page.selectOption('#tc-project', 'none');
          const start = await page.evaluate(() => ({ p: document.getElementById('tc-provider').value, a: document.getElementById('tc-account').value }));
          chk(start.p === 'anthropic', `${E} #4719 with a Claude account, the team step starts on Claude`, JSON.stringify(start));
          script.Maya = 'the account this agent would use is not signed in';
          await page.click('#tc-go');
          await settle(page, () => /Not made/.test((document.querySelector('#tc-list li[data-slot="lead"] .tc-state') || {}).textContent || ''));
          const r1 = await rows(page);
          chk(posted.length === 1 && posted[0].name === 'Maya', `${E} with the lead refused, nothing is posted for the others`, JSON.stringify(posted.map((b) => b.name)));
          chk(r1[1].state === 'Waiting for the lead' && r1[2].state === 'Waiting for the lead' && !r1[1].retry, `${E} the others say they are waiting for the lead`, JSON.stringify(r1.map((r) => r.state)));
          chk(posted.every((b) => !('projects' in b)), `${E} No project sends no project`);
          // #4719: nothing is made yet, so the Model menu is open again (a refused lead may be the account).
          chk(!(await page.isDisabled('#tc-provider')), `${E} #4719 with the lead refused and nothing made, the Model menu is open again`);
          await page.selectOption('#tc-provider', 'openai');   // the person changes the choice before trying again
          await page.click('#tc-list li[data-slot="lead"] .tc-retry');
          await settle(page, () => [...document.querySelectorAll('#tc-list .tc-state')].every((s) => s.textContent === 'Running'));
          const r2 = await rows(page);
          chk(posted.map((b) => b.name).join() === 'Maya,Maya,Leo,Ana' && r2.every((r) => r.state === 'Running'), `${E} Try again on the lead makes it, then the others`, JSON.stringify(posted.map((b) => b.name)));
          chk(await page.isDisabled('#tc-provider'), `${E} #4719 once the lead is made, the Model menu is fixed`);
          chk(posted.length === 4 && !('provider' in posted[0]) && posted.slice(1).every((b) => b.provider === 'openai'),
            `${E} #4719 the choice changed after the refusal is what Try again and every later member are made on`, JSON.stringify(posted.map((b) => [b.name, b.provider || ''])));
          chk(errs.length === 0, `${E} no page errors (lead arm)`, errs.join(' | '));
          await page.close();
        }

        /* --- iterations 12-13: the lead's create LANDS, then the connection drops. The names were checked
           free before the run, so the page finds that exact agent on the board, takes it as made at once, and
           makes the held reports: no Try again, no second lead. ------------------------------------------ */
        {
          const { page, errs, posted, drop } = await newPage(1280);
          await page.evaluate(() => openTeamCreate('marketing'));
          await settle(page, () => document.querySelectorAll('#tc-list li').length === 3);
          await page.selectOption('#tc-project', 'none');
          drop.Maya = true;
          await page.click('#tc-go');
          await settle(page, () => [...document.querySelectorAll('#tc-list .tc-state')].every((x) => x.textContent === 'Running'));
          const d = await rows(page);
          chk(posted.map((b) => b.name).join() === 'Maya,Leo,Ana' && d.every((r) => r.state === 'Running'),
            `${E} a lead whose create landed before the connection dropped is taken as made, and the reports follow (no second lead)`,
            JSON.stringify({ posted: posted.map((b) => b.name), states: d.map((r) => r.state) }));
          chk(errs.length === 0, `${E} no page errors (dropped-connection arm)`, errs.join(' | '));
          await page.close();
        }

        /* --- round 1 BLOCKER: Try again during a run never starts a second run ----------------------- */
        {
          const { page, errs, posted, script, holdCreate } = await newPage(1280);
          await page.evaluate(() => openTeamCreate('marketing'));
          await settle(page, () => document.querySelectorAll('#tc-list li').length === 3);
          await page.selectOption('#tc-project', 'none');
          script.Leo = 'an agent called Leo already exists';
          const releaseAna = holdCreate('Ana');   // Ana's create is held until Leo's Try again has been pressed
          await page.click('#tc-go');
          await settle(page, () => /Not made/.test((document.querySelector('#tc-list li[data-slot="content"] .tc-state') || {}).textContent || '')
            && /Making/.test((document.querySelector('#tc-list li[data-slot="social"] .tc-state') || {}).textContent || ''));
          const during = await rows(page);
          chk(during[1].state === 'Not made' && during[2].state === 'Making…',
            `${E} precondition: Leo failed while Ana is still being made`, JSON.stringify(during.map((r) => r.state)));
          // Focus survives the repaints a run makes: type a new name while Ana finishes.
          await page.fill('#tc-list li[data-slot="content"] .tc-name', 'Leo Two');
          await page.focus('#tc-list li[data-slot="content"] .tc-retry');
          await page.keyboard.press('Enter');
          // Review 25: the race is asserted, not assumed. Ana is still being made after the press.
          const racing = await rows(page);
          chk(racing[2].state === 'Making…' && posted.length === 3, `${E} Try again was pressed while Ana was still being made`, JSON.stringify({ states: racing.map((r) => r.state), posted: posted.length }));
          releaseAna();
          await settle(page, () => [...document.querySelectorAll('#tc-list .tc-state')].every((s) => s.textContent === 'Running'));
          const names = posted.map((b) => b.name);
          chk(names.join() === 'Maya,Leo,Ana,Leo Two', `${E} Try again during a run is made once, by the one run: nobody is posted twice`, JSON.stringify(names));
          chk(await page.evaluate(() => { const a = document.activeElement; return Boolean(a && a.closest && a.closest('li[data-slot="content"]')); }),
            `${E} focus stays on the row the person was using, through the repaints`, await page.evaluate(() => (document.activeElement || {}).outerHTML || 'none'));
          chk(errs.length === 0, `${E} no page errors (single-flight arm)`, errs.join(' | '));
          await page.close();
        }

        /* --- round 1: "Made" is not "running" until the board sees it -------------------------------- */
        {
          const { page, errs, hidden, hellos } = await newPage(1280);
          // #4936 review 7: hellos on, so this arm can see one go out too early (a member made but not seen running).
          await page.evaluate(() => { TC_AUTO_HELLO = true; TC_WATCH_MS = 3000; openTeamCreate('marketing'); });
          await settle(page, () => document.querySelectorAll('#tc-list li').length === 3);
          await page.selectOption('#tc-project', 'none');
          hidden.add('ana');
          await page.click('#tc-go');
          await settle(page, () => /Made, starting/.test((document.querySelector('#tc-list li[data-slot="social"] .tc-state') || {}).textContent || ''));
          const starting = await rows(page);
          chk(starting[2].state === 'Made, starting…' && !/said hello|Saying hello|running on your board/i.test(await page.textContent('#tc-note')),
            `${E} a member the board cannot see yet reads "Made, starting", and the team is not called ready`, JSON.stringify(starting.map((r) => r.state)));
          await settle(page, () => /not seen running/.test((document.querySelector('#tc-list li[data-slot="social"] .tc-state') || {}).textContent || ''));
          const after = await rows(page);
          chk(after[2].state === 'Made, not seen running yet' && after[0].state === 'Running' && !/said hello|Saying hello|running on your board/i.test(await page.textContent('#tc-note')) && hellos.length === 0,
            `${E} after the wait it says so plainly, does not claim the team is ready, and says hello to nobody (#4936)`, JSON.stringify(after.map((r) => r.state)) + ' | ' + await page.textContent('#tc-note'));
          chk(errs.length === 0, `${E} no page errors (unseen arm)`, errs.join(' | '));
          await page.unrouteAll({ behavior: 'ignoreErrors' }).catch(() => {});   // #4936: this arm now sends status reads
          await page.close();
        }

        /* --- round 3: leaving a live team keeps it; coming back resumes the same rows ------------------- */
        {
          const { page, errs, posted, script, slow } = await newPage(1280);
          await page.evaluate(() => openTeamCreate('marketing'));
          await settle(page, () => document.querySelectorAll('#tc-list li').length === 3);
          const before = projects.readAll().length;
          script.Leo = 'an agent called Leo already exists';
          slow.Ana = 1500;
          await page.click('#tc-go');
          await settle(page, () => /Making/.test((document.querySelector('#tc-list li[data-slot="social"] .tc-state') || {}).textContent || ''));
          // While a member is in flight, another team waits, and says so.
          await page.evaluate(() => openTeamCreate('household'));
          const busy = await page.evaluate(() => ({ msg: document.getElementById('tc-msg').textContent, title: document.getElementById('tc-title').textContent }));
          chk(/still making/.test(busy.msg) && busy.title === 'Marketing Team', `${E} picking another team while one is IN FLIGHT keeps this one and says why`, JSON.stringify(busy));
          // Back mid-run steps away; the run goes on.
          await page.click('#tc-back');
          // Back lands on the Team path's pick screen (#4556's cstep-team), where this step is opened from.
          const away = await page.evaluate(() => document.getElementById('cstep-teammake').hidden && !document.getElementById('cstep-team').hidden);
          await page.waitForTimeout(2200);
          await page.evaluate(() => openTeamCreate('marketing'));
          await settle(page, () => /Running/.test((document.querySelector('#tc-list li[data-slot="social"] .tc-state') || {}).textContent || ''));
          const back = await rows(page);
          chk(away && back[1].state === 'Not made' && back[1].retry && back[2].state === 'Running' && back[0].state === 'Running',
            `${E} Back mid-run returns to the Team screen, and reopening the team shows the same rows: Leo still with Try again, Ana made meanwhile`, JSON.stringify(back.map((r) => r.state)));
          chk(projects.readAll().length === before + 1 && posted.map((b) => b.name).join() === 'Maya,Leo,Ana',
            `${E} nothing was made twice: one project, each member posted once`, (projects.readAll().length - before) + ' ' + JSON.stringify(posted.map((b) => b.name)));
          // Round 5: now nothing is in flight (Leo waits on a Try again the person may never press). Another
          // team is NOT blocked by a false "still making": it replaces this idle, unfinished one.
          await page.waitForTimeout(2500);
          await page.evaluate(() => openTeamCreate('household'));
          await settle(page, () => document.getElementById('tc-title').textContent !== 'Marketing Team');
          const other = await page.evaluate(() => ({ msg: document.getElementById('tc-msg').textContent, title: document.getElementById('tc-title').textContent, note: document.getElementById('tc-note').textContent }));
          chk(!/still making/.test(other.msg) && other.title !== 'Marketing Team', `${E} an idle, unfinished team does not trap the page: another team replaces it`, JSON.stringify(other));
          chk(other.note === '', `${E} the replaced team's progress line is gone (it stayed under the next team while that one loaded, or failed to)`, JSON.stringify(other.note));
          chk(errs.length === 0, `${E} no page errors (resume arm)`, errs.join(' | '));
          await page.close();
        }

        /* --- round 3: what create reports as not done is said on the row ------------------------------ */
        {
          const { page, errs, warnSteps } = await newPage(1280);
          // #4936 review 17: with the hellos on, as in production: every hello placed must not carry the person off this row.
          await page.evaluate(() => { TC_AUTO_HELLO = true; openTeamCreate('marketing'); });
          await settle(page, () => document.querySelectorAll('#tc-list li').length === 3);
          await page.selectOption('#tc-project', 'none');
          warnSteps.Ana = 'could not add the reports-to section to its instructions';
          await page.click('#tc-go');
          await settle(page, () => [...document.querySelectorAll('#tc-list .tc-state')].every((s) => /^Said hello/.test(s.textContent)) && typeof TC_UPLOADING !== 'undefined' && TC_UPLOADING === 0);
          await page.waitForTimeout(600);   // room for a wrong move to the agents view
          const r = await rows(page);
          const note = await page.textContent('#tc-note');
          const stays = await page.evaluate(() => ({ team: TC !== null, panel: !document.getElementById('panel-create').hidden, go: !(document.getElementById('tc-hello') || { hidden: true }).hidden }));
          chk(/could not add the reports-to section/.test(r[2].why) && /something to look at/.test(note) && stays.team && stays.panel && stays.go,
            `${E} a step create reports as not done is said on its row, the note points at it, and the step stays with Go to your team though every hello was placed`, r[2].why + ' | ' + note + ' | ' + JSON.stringify(stays));
          chk(errs.length === 0, `${E} no page errors (steps arm)`, errs.join(' | '));
          await page.unrouteAll({ behavior: 'ignoreErrors' }).catch(() => {});
          await page.close();
        }

        /* --- two seats, one name: refused before anything is made --------------------------------- */
        {
          const { page, errs, posted } = await newPage(1280);
          await page.evaluate(() => openTeamCreate('marketing'));
          await settle(page, () => document.querySelectorAll('#tc-list li').length === 3);
          await page.fill('#tc-list li[data-slot="social"] .tc-name', 'maya');
          const before = projects.readAll().length;
          /* #4719: the menus lock at the click; catch that before the refusal reopens them, so the
             "open again" assertion below says something. */
          await page.evaluate(() => { window.__tcLockSeen = false; const e = document.getElementById('tc-provider');
            new MutationObserver(() => { if (e.disabled) window.__tcLockSeen = true; }).observe(e, { attributes: true, attributeFilter: ['disabled'] }); });
          await page.click('#tc-go');
          await settle(page, () => !document.getElementById('tc-msg').hidden);
          const msg = await page.textContent('#tc-msg');
          chk(/same name/.test(msg) && posted.length === 0 && projects.readAll().length === before,
            `${E} two seats with one name are refused before any project or agent is made`, msg + ' | posted ' + posted.length);
          chk(!(await page.isDisabled('#tc-go')) && !(await page.isHidden('#tc-go')), `${E} and the button is back to try again`);
          chk(await page.evaluate(() => window.__tcLockSeen === true), `${E} #4719 the Model menu locked at the click`);
          chk(!(await page.isDisabled('#tc-provider')), `${E} #4719 and the Model menu is open again (nothing was made)`);
          chk(errs.length === 0, `${E} no page errors (refusal arm)`, errs.join(' | '));
          await page.close();
        }

        /* --- a name already taken on this computer: refused before anything is made ----------------- */
        {
          const { page, errs, posted } = await newPage(1280);
          await page.evaluate(() => openTeamCreate('marketing'));
          await settle(page, () => document.querySelectorAll('#tc-list li').length === 3);
          await page.fill('#tc-list li[data-slot="content"] .tc-name', 'Ada');
          const before = projects.readAll().length;
          await page.click('#tc-go');
          await settle(page, () => !document.getElementById('tc-msg').hidden);
          const msg = await page.textContent('#tc-msg');
          chk(msg === 'There is already an agent called Ada on this computer; give the Content Writer another name. If you were making this team a moment ago, those agents are already on your board.' && posted.length === 0 && projects.readAll().length === before,
            `${E} a name already taken on this computer is refused before any project or agent is made`, msg + ' | posted ' + posted.length);
          chk(errs.length === 0, `${E} no page errors (taken arm)`, errs.join(' | '));
          await page.close();
        }

        /* --- review 22: a failed row LATER in the list, renamed and retried while an earlier retry is
           still being made, is made under the name on screen (the running pass read its spec before the
           rename). -------------------------------------------------------------------------------------- */
        {
          const { page, errs, posted, script, holdCreate } = await newPage(1280);
          await page.evaluate(() => openTeamCreate('marketing'));
          await settle(page, () => document.querySelectorAll('#tc-list li').length === 3);
          await page.selectOption('#tc-project', 'none');
          script.Leo = 'Leo could not be made';
          script.Ana = 'Ana could not be made';
          await page.click('#tc-go');
          const stateIs = (slot, re) => page.waitForFunction(([sl, src]) => new RegExp(src).test((document.querySelector('#tc-list li[data-slot="' + sl + '"] .tc-state') || {}).textContent || ''), [slot, re.source], { timeout: 8000 }).catch(() => null);
          await stateIs('content', /Not made/); await stateIs('social', /Not made/);
          const before = await rows(page);
          chk(before[1].state === 'Not made' && before[2].state === 'Not made', `${E} precondition: Leo and Ana both failed`, JSON.stringify(before.map((r) => r.state)));
          const releaseLeo = holdCreate('Leo');   // Leo's retry is held until Ana has been renamed and retried
          await page.click('#tc-list li[data-slot="content"] .tc-retry');
          await stateIs('content', /Making/);
          await page.fill('#tc-list li[data-slot="social"] .tc-name', 'Ana Two');
          await page.click('#tc-list li[data-slot="social"] .tc-retry');
          const racing = await rows(page);
          chk(racing[1].state === 'Making…' && posted.length === 4, `${E} Ana was renamed and retried while Leo's retry was still being made`, JSON.stringify({ states: racing.map((r) => r.state), posted: posted.length }));
          releaseLeo();
          await settle(page, () => [...document.querySelectorAll('#tc-list .tc-state')].every((x) => x.textContent === 'Running'));
          const names = posted.map((b) => b.name);
          const after = await rows(page);
          chk(names.join() === 'Maya,Leo,Ana,Leo,Ana Two' && after[2].name === 'Ana Two' && after.every((r) => r.state === 'Running'),
            `${E} a later row renamed and retried during a run is made under its new name, once`, JSON.stringify({ names, rows: after.map((r) => [r.name, r.state]) }));
          chk(errs.length === 0, `${E} no page errors (rename-during-run arm)`, errs.join(' | '));
          await page.close();
        }

        /* --- review 22: the run's one read of the specs fails. Every row says Not made, and ONE Try again
           takes them all (they failed as one), lead first. ---------------------------------------------- */
        {
          const { page, errs, posted, specsFail } = await newPage(1280);
          await page.evaluate(() => openTeamCreate('marketing'));
          await settle(page, () => document.querySelectorAll('#tc-list li').length === 3);
          await page.selectOption('#tc-project', 'none');
          specsFail.n = 1;
          await page.click('#tc-go');
          await settle(page, () => [...document.querySelectorAll('#tc-list .tc-state')].length === 3 && [...document.querySelectorAll('#tc-list .tc-state')].every((x) => x.textContent === 'Not made'));
          const failed = await rows(page);
          chk(failed.every((r) => r.state === 'Not made' && r.retry && /could not prepare/.test(r.why)) && posted.length === 0,
            `${E} a failed read of the specs fails every row with the reason, and nothing was made`, JSON.stringify(failed.map((r) => [r.state, r.why])));
          await page.click('#tc-list li[data-slot="lead"] .tc-retry');
          await settle(page, () => [...document.querySelectorAll('#tc-list .tc-state')].every((x) => x.textContent === 'Running'));
          const done = await rows(page);
          chk(posted.map((b) => b.name).join() === 'Maya,Leo,Ana' && done.every((r) => r.state === 'Running'),
            `${E} one Try again after a failed read makes the whole team`, JSON.stringify({ posted: posted.map((b) => b.name), rows: done.map((r) => r.state) }));
          chk(errs.length === 0, `${E} no page errors (failed-read arm)`, errs.join(' | '));
          await page.close();
        }

        /* --- review 23: the new project's folder is already a project (a renamed one keeps its folder, so
           the menu's name check cannot see it). The step takes the next name and says which one it made. --- */
        {
          const { page, errs, posted, projectTaken, projectPosts, projectTeams } = await newPage(1280);
          await page.evaluate(() => openTeamCreate('marketing'));
          await settle(page, () => document.querySelectorAll('#tc-list li').length === 3);
          const offered = await page.evaluate(() => document.querySelector('#tc-project option[value="new"]').textContent);
          projectTaken.n = 1;
          await page.click('#tc-go');
          await settle(page, () => [...document.querySelectorAll('#tc-list .tc-state')].length === 3 && [...document.querySelectorAll('#tc-list .tc-state')].every((x) => x.textContent === 'Running'));
          const shown = await page.evaluate(() => document.querySelector('#tc-project option[value="new"]').textContent);
          const last = projectPosts[projectPosts.length - 1];
          const done = await rows(page);
          chk(projectPosts.length >= 2 && offered === 'A new project called ' + projectPosts[0] && last !== projectPosts[0] && shown === 'A new project called ' + last,
            `${E} a project whose folder is taken takes the next name, and the menu says the name that was made`, JSON.stringify({ offered, projectPosts, shown }));
          chk(projectTeams.length >= 2 && projectTeams.every((k) => k === 'marketing') && posted.length === 3 && posted.every((b) => b.fromTeam === 'marketing'),
            `${E} #11188 the project and every member are sent with the team they came from`, JSON.stringify({ projectTeams, members: posted.map((b) => b.fromTeam) }));
          chk(done.every((r) => r.state === 'Running') && posted.length === 3 && posted.every((b) => Array.isArray(b.projects) && b.projects.length === 1 && b.projects[0] === posted[0].projects[0]),
            `${E} and the whole team is made on that one project`, JSON.stringify({ rows: done.map((r) => r.state), projects: posted.map((b) => b.projects) }));
          chk(errs.length === 0, `${E} no page errors (folder-taken arm)`, errs.join(' | '));
          await page.close();
        }

        /* --- review 23: a spec that comes back under another name than the row's cannot spin the run. The
           row fails with a sentence after a few reads; the rest of the team is made. -------------------- */
        {
          const { page, errs, posted, specsMangle } = await newPage(1280);
          await page.evaluate(() => openTeamCreate('marketing'));
          await settle(page, () => document.querySelectorAll('#tc-list li').length === 3);
          await page.selectOption('#tc-project', 'none');
          specsMangle.slot = 'social';
          await page.click('#tc-go');
          await settle(page, () => /Not made/.test((document.querySelector('#tc-list li[data-slot="social"] .tc-state') || {}).textContent || ''));
          const r = await rows(page);
          chk(r[2].state === 'Not made' && /could not use that name/.test(r[2].why) && r[2].retry && posted.map((b) => b.name).join() === 'Maya,Leo',
            `${E} a member whose spec never matches its row fails with a sentence, and is never posted`, JSON.stringify({ row: r[2], posted: posted.map((b) => b.name) }));
          const reads = specsMangle.reads;
          await page.waitForTimeout(1500);
          chk(reads >= 2 && reads <= 6 && specsMangle.reads === reads, `${E} and the run stops reading the specs (no spin)`, JSON.stringify({ reads, later: specsMangle.reads }));
          chk(errs.length === 0, `${E} no page errors (mismatched-spec arm)`, errs.join(' | '));
          await page.close();
        }

        /* --- review 25: a failed row renamed to an agent that ALREADY exists, whose retry then drops: the
           row must not adopt that agent (the retry's names are not checked free, only the first run's). --- */
        {
          const { page, errs, posted, script, drop } = await newPage(1280);
          await page.evaluate(() => openTeamCreate('marketing'));
          await settle(page, () => document.querySelectorAll('#tc-list li').length === 3);
          await page.selectOption('#tc-project', 'none');
          script.Leo = 'Leo could not be made';
          await page.click('#tc-go');
          await settle(page, () => /Not made/.test((document.querySelector('#tc-list li[data-slot="content"] .tc-state') || {}).textContent || '')
            && /Running/.test((document.querySelector('#tc-list li[data-slot="social"] .tc-state') || {}).textContent || ''));
          await page.fill('#tc-list li[data-slot="content"] .tc-name', 'Ada');   // Ada is an agent on this board already
          drop.Ada = true;
          await page.click('#tc-list li[data-slot="content"] .tc-retry');
          await settle(page, () => /may have been made anyway/.test((document.querySelector('#tc-list li[data-slot="content"] .tc-why') || {}).textContent || ''));
          const r = await rows(page);
          chk(posted.map((b) => b.name).join() === 'Maya,Leo,Ana,Ada' && r[1].state === 'Not made' && /may have been made anyway/.test(r[1].why) && r[1].retry,
            `${E} a row renamed to an existing agent does not adopt it when its retry drops`, JSON.stringify({ posted: posted.map((b) => b.name), row: r[1] }));
          chk(errs.length === 0, `${E} no page errors (no-adoption arm)`, errs.join(' | '));
          await page.close();
        }

        /* --- round 28: a repaint between selecting a failed row's name and typing its replacement must keep
           the selection, or the typing lands in front of the old name ("AdaLeo" was made). Forced here, so the
           arm does not depend on a repaint happening to land in that gap. ------------------------------- */
        {
          const { page, errs, script } = await newPage(1280);
          await page.evaluate(() => openTeamCreate('marketing'));
          await settle(page, () => document.querySelectorAll('#tc-list li').length === 3);
          await page.selectOption('#tc-project', 'none');
          script.Leo = 'Leo could not be made';
          await page.click('#tc-go');
          await settle(page, () => /Not made/.test((document.querySelector('#tc-list li[data-slot="content"] .tc-state') || {}).textContent || ''));
          const sel = '#tc-list li[data-slot="content"] .tc-name';
          await page.evaluate((q) => {
            const i = document.querySelector(q); i.focus(); i.select();
            TC.paintedSig = null; tcPaint();   // the repaint lands after the select, before the typing
          }, sel);
          await page.keyboard.type('Zed');
          const after = await page.evaluate((q) => {
            const i = document.querySelector(q);
            return { value: i.value, rebuilt: i !== null, focused: document.activeElement === i };
          }, sel);
          chk(after.value === 'Zed' && after.focused,
            `${E} a repaint between selecting a name and typing keeps the selection (the typing replaces it)`, JSON.stringify(after));
          chk(errs.length === 0, `${E} no page errors (selection arm)`, errs.join(' | '));
          await page.close();
        }

        /* --- review 25: the "Let Kosmos know" box on the sheet is honoured by every member's create. ---- */
        {
          const { page, errs, posted } = await newPage(1280);
          await page.evaluate(() => openTeamCreate('marketing'));
          await settle(page, () => document.querySelectorAll('#tc-list li').length === 3);
          await page.selectOption('#tc-project', 'none');
          /* Review 27: the choice is on THIS step, where the person is (the sheet's own box is on another
             step and hidden here). Ticked to start with, named, and unticking it is what the creates obey. */
          const tell = await page.evaluate(() => { const b = document.getElementById('tc-tell'); if (!b) return { missing: true }; const r = b.getBoundingClientRect();
            return { shown: r.width > 0 && r.height > 0, checked: b.checked, says: document.getElementById('tc-tell-say').textContent, named: b.labels.length === 1 }; });
          chk(tell.shown && tell.checked && tell.named && tell.says === 'Let Kosmos know these agents were created', `${E} the team step shows the Let Kosmos know choice, ticked, with a name`, JSON.stringify(tell));
          if (!tell.missing) await page.click('#tc-tell');
          chk(await page.evaluate(() => document.getElementById('create-tell').checked === false), `${E} unticking it here unticks the sheet's one box`);
          await page.click('#tc-go');
          await settle(page, () => [...document.querySelectorAll('#tc-list .tc-state')].length === 3 && [...document.querySelectorAll('#tc-list .tc-state')].every((x) => x.textContent === 'Running'));
          chk(posted.length === 3 && posted.every((b) => b.notifyCreated === false), `${E} with the box unticked, every member is made with notifyCreated false`, JSON.stringify(posted.map((b) => b.notifyCreated)));
          chk(await page.evaluate(() => { const b = document.getElementById('tc-tell'); return !!b && b.disabled; }), `${E} the choice cannot be changed once the team is being made`);
          chk(errs.length === 0, `${E} no page errors (tell-box arm)`, errs.join(' | '));
          await page.close();
        }

        /* --- #4935 (Josh, 0.7.16 test): the team steps look like Create an Agent, the whole team takes one
           MODEL, the row being made spins, the names do not move as the statuses change, and the menus look
           locked while the team is being made. ---------------------------------------------------------- */
        {
          const { page, errs, posted, holdCreate } = await newPage(1280);
          await page.evaluate(() => openTeamCreate('marketing'));
          await settle(page, () => document.querySelectorAll('#tc-list li').length === 3);
          await settle(page, () => document.getElementById('tc-model').options.length > 1 && !document.getElementById('tc-model').disabled);
          // Step 1's ready-made team menu, measured with that step shown in the same sheet (it is the step before this one).
          const one = await page.evaluate(() => {
            const team = document.getElementById('cstep-team'), make = document.getElementById('cstep-teammake');
            team.hidden = false; make.hidden = true;
            const sel = document.getElementById('team-seeded'), lab = document.querySelector('label[for="team-seeded"]');
            const out = { w: sel.getBoundingClientRect().width, col: team.getBoundingClientRect().width,
              gap: sel.getBoundingClientRect().top - lab.getBoundingClientRect().bottom };
            team.hidden = true; make.hidden = false;
            return out;
          });
          chk(one.w > 0 && one.w <= one.col * 0.6 && one.gap >= 5, `${E} #4935 the ready-made team menu is about half the column, off its label`, JSON.stringify(one));
          const look = await page.evaluate(() => {
            const box = (q) => document.querySelector(q).getBoundingClientRect();
            const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
            return {
              rem,
              project: box('#tc-project').width, provider: box('#tc-provider').width, model: box('#tc-model').width,
              labelGap: box('#tc-project').top - box('label[for="tc-project"]').bottom,
              modelLabelGap: box('#tc-provider').top - box('#tc-model-lab').bottom,
              fieldGap: box('#tc-model-lab').top - box('#tc-project').bottom,
              rungGap: box('#tc-model').top - box('#tc-provider').bottom,
              foot: getComputedStyle(document.querySelector('#cstep-teammake .sfoot')).display,
            };
          });
          chk([look.project, look.provider, look.model].every((w) => Math.abs(w - 18 * look.rem) < 1),
            `${E} #4935 Project, provider and model are the single create's 18rem`, JSON.stringify(look));
          chk(look.labelGap >= 5 && look.modelLabelGap >= 5 && look.fieldGap >= 18 && look.rungGap >= 10 && look.foot === 'flex',
            `${E} #4935 no label touches its menu and no field touches the next (the single create's spacing)`, JSON.stringify(look));
          // The model menu is the single create's Claude list, on its default; a different pick is made for every member.
          const models = await page.evaluate(() => ({ offered: [...document.getElementById('tc-model').options].map((o) => o.value),
            value: document.getElementById('tc-model').value, list: CREATE_MODELS.map((m) => m.key), def: (CREATE_MODELS.find((m) => m.default) || {}).key }));
          chk(models.list.length > 1 && JSON.stringify(models.offered) === JSON.stringify(models.list) && models.value === models.def,
            `${E} #4935 the team's Model menu offers the single create's models, on its default`, JSON.stringify(models));
          const want = models.list.find((k) => k !== models.def);
          await page.selectOption('#tc-model', want);
          await page.selectOption('#tc-project', 'none');
          const releaseLeo = holdCreate('Leo');   // Leo stays "Making…" until measured
          const xs = () => page.evaluate(() => [...document.querySelectorAll('#tc-list .tc-name')].map((i) => Math.round(i.getBoundingClientRect().left)));
          const before = await xs();
          await page.click('#tc-go');
          await settle(page, () => /Making/.test((document.querySelector('#tc-list li[data-slot="content"] .tc-state') || {}).textContent || ''));
          const during = await page.evaluate(() => {
            const st = document.querySelector('#tc-list li[data-slot="content"] .tc-state');
            const locked = ['tc-project', 'tc-provider', 'tc-model'].map((id) => { const e = document.getElementById(id); return { id, disabled: e.disabled, opacity: +getComputedStyle(e).opacity }; });
            return { text: st.textContent, spin: !!st.querySelector('.spin.spin-sweep[aria-hidden="true"]'),
              others: [...document.querySelectorAll('#tc-list .tc-state:not(.creating) .spin')].length, locked };
          });
          const mid = await xs();
          chk(during.text === 'Making…' && during.spin && during.others === 0,
            `${E} #4935 the row being made shows the Kosmos spinner beside "Making…", and only that row`, JSON.stringify(during));
          chk(during.locked.every((l) => l.disabled && l.opacity < 1), `${E} #4935 Project and Model look locked while the team is made`, JSON.stringify(during.locked));
          releaseLeo();
          await settle(page, () => [...document.querySelectorAll('#tc-list .tc-state')].every((x) => x.textContent === 'Running'));
          const after = await xs();
          chk(JSON.stringify(before) === JSON.stringify(mid) && JSON.stringify(mid) === JSON.stringify(after),
            `${E} #4935 the names stay put as each row's status changes`, JSON.stringify({ before, mid, after }));
          chk(posted.length === 3 && posted.every((b) => b.model === want), `${E} #4935 every member is made on the one model chosen`, JSON.stringify(posted.map((b) => [b.name, b.model])));
          // Review 1: the next team starts on the default, not on this team's pick (same provider and account).
          await page.evaluate(() => openTeamCreate('marketing'));
          await settle(page, () => !document.getElementById('tc-go').hidden && !document.getElementById('tc-model').disabled
            && document.getElementById('tc-model').options.length > 1);
          const next = await page.evaluate(() => document.getElementById('tc-model').value);
          chk(next === models.def, `${E} #4935 the next team opens on the default model, not the last team's pick`, JSON.stringify({ next, def: models.def, last: want }));
          chk(errs.length === 0, `${E} no page errors (#4935 arm)`, errs.join(' | '));
          await page.unrouteAll({ behavior: 'ignoreErrors' }).catch(() => {});
          await page.close();
        }

        /* --- phone width ------------------------------------------------------------------------ */
        {
          const { page, errs } = await newPage(390);
          await page.evaluate(() => openTeamCreate('marketing'));
          await settle(page, () => document.querySelectorAll('#tc-list li').length === 3);
          const fit = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, vw: innerWidth,
            inputs: [...document.querySelectorAll('#tc-list .tc-name')].every((i) => i.getBoundingClientRect().width >= 120) }));
          chk(fit.sw <= fit.vw && fit.inputs, `${E} 390 wide: no sideways scroll and every name box is usable`, JSON.stringify(fit));
          // #4935: the one-row footer wraps on a phone, so the box's words keep their width beside two buttons.
          const foot = await page.evaluate(() => {
            const f = document.querySelector('#cstep-teammake .sfoot'), say = document.getElementById('tc-tell-say');
            return { over: f.scrollWidth - f.clientWidth, say: say.getBoundingClientRect().width, right: Math.round(f.getBoundingClientRect().right), vw: innerWidth };
          });
          chk(foot.over <= 0 && foot.say >= 200 && foot.right <= foot.vw, `${E} #4935 390 wide: the footer fits and the box's words are not squeezed`, JSON.stringify(foot));
          chk(errs.length === 0, `${E} no page errors (390)`, errs.join(' | '));
          await page.close();
        }
      } finally { await browser.close(); }
    }
    /* No create may reach the real route: if one slipped past the intercept, this sandboxed server
       would have counted it. */
    const real = require('../../engine/create').createdCount();
    chk(real === 0, 'no create reached the real /api/agents (the sandboxed server counted ' + real + ')');
  } finally {
    try { server.closeAllConnections(); server.close(); } catch { /* going away */ }
    teamseed.setCatalogue(null);
    for (const d of SANDBOXES) { try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* best effort */ } }
  }
  console.log('\n' + (fail.length ? fail.length + ' FAILED' : 'ALL PASSED'));
  process.exit(fail.length ? 1 : 0);
})().catch((e) => { console.error('FAIL  render-teamcreate-4557 crashed: ' + ((e && e.stack) || e)); process.exit(1); });
