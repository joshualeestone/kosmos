// Browser-check-surface: cstep-guided s-sec-plus plusLead gs-title gs-promise gs-why gs-form gs-list gs-later gs-back gs-go gs-msg guidedSetupOpen
'use strict';
/**
 * kosmos#10405 (slice C of #10403): a workflow team asks its setup questions before it is made, on a real board.
 *
 * What this pins, and why each line can fail:
 *  - guidedSetupOpen(key, onBack) lands on the setup step: the team's name and promise, ONLY the questions asked
 *    "now" (a "later" one is never shown), a choice as a menu pre-filled with its default, an optional one marked,
 *    each help line tied to its box, and a line saying how many the lead asks later;
 *  - Continue with a required question blank stays here, says which one, and puts focus on it;
 *  - answered, Continue opens the Team step; Back there returns here with the answers kept;
 *  - making the team sends the answers with the specs (never on another call), and the board writes
 *    the team's answers file (setup-answers-payables.md) into the new project's folder with them;
 *  - a workflow team whose questions are all asked later skips the step, and Back on the Team step then goes to the
 *    marketplace, not round to a step that was never shown;
 *  - Back on the setup step calls the marketplace's own Back and makes nothing (no project, no specs);
 *  - a team with no workflow goes straight to the Team step and sends no setup;
 *  - 390 wide with no sideways scroll, chromium and webkit, no page errors.
 *
 * POST /api/agents is INTERCEPTED and refused, so nothing here makes an agent. The seeded-team routes are the
 * REAL ones, reading a fixture catalogue injected through engine/teamseed.setCatalogue.
 *
 *   node docs/browser-checks/render-guidedsetup-10405.js            # headed
 *   HEADED=0 node docs/browser-checks/render-guidedsetup-10405.js   # headless
 */
require('./lib-sandbox-home.js'); // #3675: never read the host computer's real accounts
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-guidedsetup-bc-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
process.env.AGENT_WORKFORCE_WORKERS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-guidedsetup-bc-workers-'));
process.env.AGENT_WORKFORCE_PROJECTS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-guidedsetup-bc-projects-'));
process.env.AGENT_WORKFORCE_LAUNCH = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-guidedsetup-bc-launch-'));
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_CONFIG_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-guidedsetup-bc-config-'));
process.env.AGENT_WORKFORCE_TMUX_BIN = '/bin/echo';
const SANDBOXES = [SANDBOX, process.env.AGENT_WORKFORCE_WORKERS, process.env.AGENT_WORKFORCE_PROJECTS,
  process.env.AGENT_WORKFORCE_LAUNCH, process.env.AGENT_WORKFORCE_CONFIG_ROOT];

const playwright = require('playwright');
const fleet = require('../../test-support/fleet');
const srv = require('../../server.js');
const create = require('../../engine/create');
/* kosmos#10588: the board's name check (specs with check:true) now also asks create.teamCanStart whether an agent could
   start on this computer, before the team's project is made. This sandbox has no AI account and no runner, so the real
   answer would refuse every Create; here it answers yes, as on a computer that can run agents (the creates themselves
   are intercepted). An arm that wants the refusal sets CAN_START; server.team-nothing-left-10588.test.js and
   engine/create.teamcanstart-10588.test.js prove the real answer. */
let CAN_START = null;
create.teamCanStart = async () => CAN_START || { ok: true };
const projects = require('../../engine/projects');
const teamseed = require('../../engine/teamseed');
/* kosmos#10414: a workflow team comes with Kosmos+, so this sandboxed computer is made a subscriber, through engine/remote's
   own functions, the way server.teamseed-4557.test.js does it. Without it the specs route rightly refuses every team
   here with 403 and this check would be measuring the lock, not the setup step. */
{ const remote = require('../../engine/remote'); remote.enrolled = () => true; remote.kosmosPlus = () => true; remote.read = () => ({ ok: true, standing: 'good' }); }
const { PHONE } = require('./lib-phone');   // kosmos#9783: a phone is narrow AND touch
const { pastFirstRun } = require('./lib-past-firstrun.js'); // kosmos#9519

const MEMBERS = (p) => [
  { slot: 'lead', role: 'marketing', title: 'Payables Lead', name: p + 'Rae', reportsTo: null, avatar: { image: null, presentation: 'woman' } },
  { slot: 'clerk', role: 'copy', title: 'Invoice Clerk', name: p + 'Cal', reportsTo: 'lead', avatar: { image: null, presentation: 'man' } },
];
const GUIDED = {
  key: 'payables', kind: 'business', rank: 1, label: 'Payables Team', blurb: 'b', purpose: 'Pays your bills.', project: { name: 'Payables', goal: 'Bills paid' },
  members: MEMBERS(''),
  workflow: { promise: 'Your bills matched, drafted and routed for approval.', setup: [
    { key: 'ledger', ask: 'Which accounting system do you use?', choices: ['Xero', 'QuickBooks Online', 'Other'], default: 'Xero' },
    { key: 'inbox', ask: 'Which inbox do bills arrive in?', help: 'The team reads it; it never sends from it.' },
    { key: 'volume', ask: 'About how many bills a month?', optional: true },
    { key: 'approvers', ask: 'Who approves bills over the limit?', asked: 'later' },
    { key: 'terms', ask: 'Which payment terms do you use?', asked: 'later', optional: true },
  ] },
};
const LATER = { key: 'later', kind: 'business', rank: 3, label: 'Close Team', blurb: 'b', purpose: 'Closes your month.', members: MEMBERS('L'),
  workflow: { promise: 'Your month closed.', setup: [{ key: 'close-day', ask: 'Which business day do you close on?', asked: 'later' }] } };
const PLAIN = { key: 'plain', kind: 'business', rank: 2, label: 'Plain Team', blurb: 'b', purpose: 'Does things.', members: MEMBERS('P') };
const TEAMS = [GUIDED, PLAIN, LATER];
teamseed.setCatalogue({
  teams: () => TEAMS,
  team: (k) => TEAMS.find((t) => t.key === k) || null,
  memberInstructions: (k, slot, names) => 'You are **' + names[slot] + '**, the ' + slot + '.\n',
});

const fail = [];
function chk(ok, label, extra) {
  console.log((ok ? 'PASS  ' : 'FAIL  ') + label + (extra ? '  ' + extra : ''));
  if (!ok) fail.push(label);
}

(async () => {
  fleet.install([fleet.agent('ada', { state: 'idle', displayName: 'Ada', role: 'a planner' })]);
  const server = await srv.start(0);
  const URL = 'http://127.0.0.1:' + server.address().port;
  const settle = (page, pred) => page.waitForFunction(pred, null, { timeout: 8000 }).catch(() => null);
  try {
    for (const engineName of ['chromium', 'webkit']) {
      const browser = await playwright[engineName].launch({ headless: process.env.HEADED === '0' });
      const E = `[${engineName}]`;
      try {
        const newPage = async (width) => {
          // serviceWorkers: 'block' so page.route sees every fetch in webkit (render-teamcreate-4557.js says why).
          const ctx = await browser.newContext({ viewport: { width, height: 1000 }, serviceWorkers: 'block', ...(width <= 640 ? PHONE : {}) });
          const page = await ctx.newPage();
          const errs = [];
          page.on('pageerror', (e) => errs.push(e.message));
          const specs = [];
          const projectPosts = [];
          await page.route('**/api/teams/seeded/*/specs', async (r) => {
            try { specs.push(JSON.parse(r.request().postData() || '{}')); return await r.continue(); } catch { await r.abort().catch(() => {}); }
          });
          await page.route('**/api/projects', async (r) => {
            if (r.request().method() === 'POST') projectPosts.push(JSON.parse(r.request().postData() || '{}').name);
            return r.continue();
          });
          await page.route('**/api/agents', (r) => (r.request().method() === 'POST'
            ? r.fulfill({ status: 400, json: { error: 'not in this check' } }) : r.continue()));
          await page.goto(URL, { waitUntil: 'networkidle' });
          await pastFirstRun(page);
          return { page, errs, specs, projectPosts };
        };
        const onStep = (page, id) => page.evaluate((x) => !document.getElementById(x).hidden, id);

        /* --- the step, its checks, and the hand-on to the Team step ------------------------------- */
        {
          const { page, errs, specs, projectPosts } = await newPage(1280);
          await page.evaluate(() => { window.__backs = 0; guidedSetupOpen('payables', () => { window.__backs += 1; }); });
          await settle(page, () => document.querySelectorAll('#gs-list [data-key]').length > 0);
          const seen = await page.evaluate(() => ({
            title: document.getElementById('gs-title').textContent,
            promise: document.getElementById('gs-promise').textContent,
            keys: [...document.querySelectorAll('#gs-list [data-key]')].map((e) => e.dataset.key),
            ledger: document.querySelector('[data-key="ledger"]').value,
            ledgerTag: document.querySelector('[data-key="ledger"]').tagName,
            optional: document.querySelector('label[for="' + document.querySelector('[data-key="volume"]').id + '"]').textContent,
            help: (() => { const i = document.querySelector('[data-key="inbox"]'); const h = document.getElementById(i.getAttribute('aria-describedby') || 'x'); return h ? h.textContent : null; })(),
            later: document.getElementById('gs-later').hidden ? null : document.getElementById('gs-later').textContent,
            focus: document.activeElement && document.activeElement.id,
          }));
          chk(seen.title === 'Payables Team' && /matched, drafted/.test(seen.promise), `${E} the step names the team and its promise`, JSON.stringify(seen));
          chk(JSON.stringify(seen.keys) === '["ledger","inbox","volume"]', `${E} only the questions asked now are shown, in order`, JSON.stringify(seen.keys));
          chk(seen.ledgerTag === 'SELECT' && seen.ledger === 'Xero', `${E} a choice is a menu, pre-filled with its default`, JSON.stringify(seen));
          chk(/\(optional\)/.test(seen.optional) && seen.help === 'The team reads it; it never sends from it.', `${E} the optional one is marked and the help line is tied to its box`, JSON.stringify(seen));
          chk(seen.later === 'The team\'s lead will ask you 2 more questions once the team is working, one at a time.', `${E} it says how many the lead asks later`, String(seen.later));
          chk(seen.focus === 'gs-title', `${E} the step's title takes focus on arrival`, String(seen.focus));
          const why = await page.evaluate(() => document.getElementById('gs-why').textContent);
          chk(/given to the team's lead/.test(why) && !/stay on this computer/.test(why), `${E} the step says who gets the answers (the lead), and claims nothing else`, why);

          await page.click('#gs-go');
          const blocked = await page.evaluate(() => ({ msg: document.getElementById('gs-msg').hidden ? null : document.getElementById('gs-msg').textContent,
            focus: document.activeElement && document.activeElement.dataset.key, guided: !document.getElementById('cstep-guided').hidden }));
          chk(blocked.guided && blocked.focus === 'inbox' && /Which inbox do bills arrive in\?/.test(blocked.msg || ''), `${E} a blank required answer stays here, says which, and focuses it`, JSON.stringify(blocked));

          // #11272: that line goes as soon as its question is answered, not when another is, nor on spaces alone.
          const asks = () => page.evaluate(() => !document.getElementById('gs-msg').hidden);
          await page.fill('[data-key="volume"]', '40');
          const other = await asks();
          await page.fill('[data-key="volume"]', '');
          await page.fill('[data-key="inbox"]', '   ');
          const spaces = await asks();
          await page.fill('[data-key="inbox"]', '  bills   desk  ');
          const answered = await asks();
          chk(other && spaces && !answered, `${E} #11272 the line naming an unanswered question goes when that question is answered, and not before`, JSON.stringify({ other, spaces, answered }));
          await page.click('#gs-go');
          await settle(page, () => !document.getElementById('cstep-teammake').hidden && document.querySelectorAll('#tc-list li').length === 2);
          chk(await onStep(page, 'cstep-teammake'), `${E} Continue opens the Team step for the same team`);
          chk(specs.length === 0 && projectPosts.length === 0, `${E} nothing is asked of the board yet (no specs, no project)`, JSON.stringify({ specs, projectPosts }));

          await page.click('#tc-back');
          await settle(page, () => !document.getElementById('cstep-guided').hidden && document.querySelectorAll('#gs-list [data-key]').length === 3);
          const kept = await page.evaluate(() => document.querySelector('[data-key="inbox"]').value);
          chk(kept === 'bills desk', `${E} Back on the Team step returns here with the answer kept (one line)`, JSON.stringify(kept));

          await page.click('#gs-go');
          await settle(page, () => !document.getElementById('tc-go').hidden && !document.getElementById('tc-go').disabled);
          await page.click('#tc-go');
          for (let i = 0; i < 40 && !specs.some((b) => !b.check); i++) await page.waitForTimeout(200);
          const made = specs.find((b) => !b.check);
          const check = specs.find((b) => b.check);
          chk(Boolean(made) && JSON.stringify(made.setup) === JSON.stringify({ ledger: 'Xero', inbox: 'bills desk' }), `${E} making the team sends the answers with the specs`, JSON.stringify(made && made.setup));
          chk(Boolean(check) && JSON.stringify(check.setup) === JSON.stringify(made && made.setup), `${E} the name check carries the same answers (refused early if the team changed)`, JSON.stringify(check && check.setup));
          const proj = made && made.project && projects.readAll().find((x) => x.id === made.project);
          const text = proj ? (() => { try { return fs.readFileSync(path.join(proj.folder, 'setup-answers-payables.md'), 'utf8'); } catch { return null; } })() : null;
          chk(Boolean(text) && /^- ledger: Xero$/m.test(text) && /^- inbox: bills desk$/m.test(text) && /^- approvers: $/m.test(text),
            `${E} the board wrote setup-answers-payables.md into the new project's folder`, JSON.stringify(text));
          // The answers are sent: Back now goes to the marketplace, never to questions a change could not reach.
          await page.click('#tc-back');
          await page.waitForTimeout(300);
          const backed = await page.evaluate(() => ({ backs: window.__backs, guided: !document.getElementById('cstep-guided').hidden }));
          chk(backed.backs === 1 && !backed.guided, `${E} once the team is being made, Back goes to the marketplace, not to the questions`, JSON.stringify(backed));
          // Adding the same team again while it is being made opens it where it is, not its questions again.
          await page.evaluate(() => guidedSetupOpen('payables', () => {}));
          await page.waitForTimeout(300);
          const readd = await page.evaluate(() => ({ guided: !document.getElementById('cstep-guided').hidden, team: !document.getElementById('cstep-teammake').hidden }));
          chk(!readd.guided && readd.team, `${E} adding the same team again while it is being made opens it, not its questions`, JSON.stringify(readd));
          chk(errs.length === 0, `${E} no page errors (the step)`, errs.join(' | '));
          await page.close();
        }

        /* --- Back on the step, and a team with no workflow ---------------------------------------- */
        {
          const { page, errs, specs, projectPosts } = await newPage(1280);
          await page.evaluate(() => { window.__backs = 0; guidedSetupOpen('payables', () => { window.__backs += 1; }); });
          await settle(page, () => document.querySelectorAll('#gs-list [data-key]').length > 0);
          await page.click('#gs-back');
          const backs = await page.evaluate(() => window.__backs);
          chk(backs === 1 && specs.length === 0 && projectPosts.length === 0, `${E} Back calls the marketplace's own Back and makes nothing`, JSON.stringify({ backs, specs, projectPosts }));

          await page.evaluate(() => guidedSetupOpen('plain', () => {}));
          await settle(page, () => !document.getElementById('cstep-teammake').hidden && document.querySelectorAll('#tc-list li').length === 2);
          chk(await onStep(page, 'cstep-teammake'), `${E} a team with no workflow goes straight to the Team step`);
          await settle(page, () => !document.getElementById('tc-go').hidden && !document.getElementById('tc-go').disabled);
          await page.click('#tc-go');
          for (let i = 0; i < 40 && !specs.some((b) => b.check); i++) await page.waitForTimeout(200);
          chk(specs.length > 0 && specs.every((b) => !('setup' in b)), `${E} and sends no setup`, JSON.stringify(specs.map((b) => Object.keys(b))));
          chk(errs.length === 0, `${E} no page errors (Back, plain team)`, errs.join(' | '));
          await page.close();
        }

        /* --- a failed load offers Try again, which loads it ---------------------------------------------------- */
        {
          const { page, errs } = await newPage(1280);
          let refuse = 1;
          await page.route((u) => new globalThis.URL(u).pathname === '/api/teams/seeded/payables', async (r) => {
            if (r.request().method() === 'GET' && refuse > 0) { refuse -= 1; return r.fulfill({ status: 503, json: { error: 'Kosmos could not download the teams just now' } }); }
            return r.continue();
          });
          await page.evaluate(() => guidedSetupOpen('payables', () => {}));
          await settle(page, () => document.getElementById('gs-title').textContent === 'We could not load that team');
          const failed = await page.evaluate(() => ({ title: document.getElementById('gs-title').textContent, go: document.getElementById('gs-go').textContent,
            enabled: !document.getElementById('gs-go').disabled, msg: document.getElementById('gs-msg').textContent }));
          chk(failed.go === 'Try again' && failed.enabled && /could not download/.test(failed.msg), `${E} a failed load says why and offers Try again`, JSON.stringify(failed));
          await page.click('#gs-go');
          const loaded = await settle(page, () => document.querySelectorAll('#gs-list [data-key]').length === 3);
          const go = await page.evaluate(() => document.getElementById('gs-go').textContent);
          chk(Boolean(loaded) && go === 'Continue', `${E} and Try again loads the questions, the button back to Continue`, go);
          chk(errs.length === 0, `${E} no page errors (failed load)`, errs.join(' | '));
          await page.close();
        }

        /* --- a workflow team whose questions are all asked later (its own page: the plain team above is still being
               made there, and the Team step rightly keeps a team in flight rather than open another) --------------- */
        {
          const { page, errs, specs } = await newPage(1280);
          await page.evaluate(() => { window.__backs = 0; guidedSetupOpen('later', () => { window.__backs += 1; }); });
          const landed = await settle(page, () => !document.getElementById('cstep-teammake').hidden && document.querySelectorAll('#tc-list li').length === 2
            && document.getElementById('tc-title').textContent === 'Close Team');
          chk(Boolean(landed), `${E} a team with only later questions skips the step, straight to its Team step`);
          await page.click('#tc-back');
          await page.waitForTimeout(300);
          const after = await page.evaluate(() => ({ backs: window.__backs, guided: !document.getElementById('cstep-guided').hidden, team: !document.getElementById('cstep-teammake').hidden }));
          // The stand-in for the marketplace's Back only counts; the real one reopens its detail view.
          chk(after.backs === 1 && !after.guided, `${E} and Back there calls the marketplace's Back, never round to the step`, JSON.stringify(after));
          chk(specs.length === 0, `${E} and nothing was asked of the board`, JSON.stringify(specs));
          chk(errs.length === 0, `${E} no page errors (later-only team)`, errs.join(' | '));
          await page.close();
        }

        /* --- kosmos#10414: a computer WITHOUT Kosmos+ never sees a question for a team that comes with it ---------------
               (from any way in; the stub above is turned off for this page only and back on after) */
        {
          const remote = require('../../engine/remote');
          const kept = remote.kosmosPlus;
          remote.kosmosPlus = () => false;
          try {
            const { page, errs, specs } = await newPage(1280);
            await page.evaluate(() => guidedSetupOpen('payables', () => {}));
            const landed = await settle(page, () => !document.getElementById('panel-settings').hidden && !document.getElementById('s-sec-plus').hidden);
            const seen = await page.evaluate(() => ({ questions: document.querySelectorAll('#gs-list [data-key]').length,
              guided: !document.getElementById('cstep-guided').hidden && !document.getElementById('panel-create').hidden }));
            chk(Boolean(landed) && seen.questions === 0 && !seen.guided, `${E} without Kosmos+, the setup step goes to Settings' Kosmos+ section and asks nothing`, JSON.stringify(seen));
            chk(specs.length === 0, `${E} and nothing was asked of the board`, JSON.stringify(specs));
            chk(errs.length === 0, `${E} no page errors (without Kosmos+)`, errs.join(' | '));
            await page.close();
          } finally { remote.kosmosPlus = kept; }
          /* CONTROL: the same open with Kosmos+ shows the questions, so the arm above is not passing on a page that never loads them */
          const { page } = await newPage(1280);
          await page.evaluate(() => guidedSetupOpen('payables', () => {}));
          const asked = await settle(page, () => document.querySelectorAll('#gs-list [data-key]').length === 3);
          chk(Boolean(asked), `${E} CONTROL: with Kosmos+ the same open asks its three questions`);
          await page.close();
        }

        /* --- phone width ------------------------------------------------------------------------ */
        {
          const { page, errs } = await newPage(390);
          await page.evaluate(() => guidedSetupOpen('payables', () => {}));
          await settle(page, () => document.querySelectorAll('#gs-list [data-key]').length === 3);
          const fit = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, vw: innerWidth,
            boxes: [...document.querySelectorAll('#gs-list [data-key]')].map((i) => Math.round(i.getBoundingClientRect().width)),
            foot: (() => { const f = document.querySelector('#cstep-guided .sfoot'); return f.scrollWidth - f.clientWidth; })() }));
          chk(fit.sw <= fit.vw && fit.boxes.every((w) => w >= 200) && fit.foot <= 0, `${E} 390 wide: no sideways scroll, usable boxes, the footer fits`, JSON.stringify(fit));
          chk(errs.length === 0, `${E} no page errors (390)`, errs.join(' | '));
          await page.close();
        }
      } finally { await browser.close(); }
    }
    const real = require('../../engine/create').createdCount();
    chk(real === 0, 'no create reached the real /api/agents (the sandboxed server counted ' + real + ')');
  } finally {
    try { server.closeAllConnections(); server.close(); } catch { /* going away */ }
    teamseed.setCatalogue(null);
    for (const d of SANDBOXES) { try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* best effort */ } }
  }
  console.log('\n' + (fail.length ? fail.length + ' FAILED' : 'ALL PASSED'));
  process.exit(fail.length ? 1 : 0);
})().catch((e) => { console.error('FAIL  render-guidedsetup-10405 crashed: ' + ((e && e.stack) || e)); process.exit(1); });
