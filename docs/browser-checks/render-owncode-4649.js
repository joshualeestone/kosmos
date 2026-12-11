// Browser-check-surface: pjs-own-field pjs-own-add pjs-own-again pjs-own-code pjs-own-copy pjs-own-msg pjs-own-row pj-join-owner
'use strict';
/**
 * kosmos#4649 (weekend goal #4647): "Add your other computer" in a project's settings.
 *
 * What this pins, and why each line can fail:
 *  - the field is a shared-room control: HIDDEN until federation is live for a Kosmos Plus member
 *    (the same data-fed-ui gate as the invite panel), SHOWN once it is;
 *  - pressing it makes a real code through the real POST /api/federation/own-code, the code names
 *    THIS project's room (the engine parses it back to the project's owner link), and the link is
 *    marked shared with the person's other computers;
 *  - a code shown for one project never shows in another project's settings;
 *  - on the joining computer, Verify shows the code as shared by "Your other computer", never as
 *    a Kosmos+ address (an own code's owner_handle is not a name to append .kosmosplus.com to);
 *  - kosmos#4699: a code made on a computer that is not on this account is refused, and the page says
 *    so in words ("not on this Kosmos+ account"), on a join screen that was offering a project a
 *    moment before: the sentence is visible, and that project is no longer offered;
 *  - 390 wide with no sideways scroll, chromium and webkit, no page errors.
 *
 *   HEADED=0 node docs/browser-checks/render-owncode-4649.js
 */
require('./lib-sandbox-home.js'); // #3675: never read the host computer's real accounts
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-owncode-bc-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
process.env.AGENT_WORKFORCE_WORKERS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-owncode-bc-workers-'));
process.env.AGENT_WORKFORCE_PROJECTS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-owncode-bc-projects-'));
process.env.AGENT_WORKFORCE_LAUNCH = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-owncode-bc-launch-'));
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_CONFIG_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-owncode-bc-config-'));
process.env.AGENT_WORKFORCE_TMUX_BIN = '/bin/echo';
const SANDBOXES = [SANDBOX, process.env.AGENT_WORKFORCE_WORKERS, process.env.AGENT_WORKFORCE_PROJECTS,
  process.env.AGENT_WORKFORCE_LAUNCH, process.env.AGENT_WORKFORCE_CONFIG_ROOT];

const { chromium, webkit } = require('playwright');
const fleet = require('../../test-support/fleet');
const srv = require('../../server.js');
const projects = require('../../engine/projects');
const federation = require('../../engine/federation');
const remote = require('../../engine/remote');
const { PHONE } = require('./lib-phone');   // kosmos#9783: a phone is narrow AND touch
remote.kosmosPlus = () => true;   // the own-code route needs Kosmos Plus; the page gate is stubbed the same way below
remote.address = () => 'study.kosmos.test';   // kosmos#4699: a code names the computer that made it, so the route needs this one's address
remote.COORDINATOR = () => 'https://login.kosmos.test';   // the account's computers are trusted only under the coordinator's domain
// kosmos#4699: Verify checks a code's maker against this account's computers. The coordinator's
// answer is stubbed: this account has "study" (this board) and "laptop".
remote.macRequest = async (method, route) => (route === '/v1/mac/account-computers'
  ? { ok: true, data: { computers: [{ name: 'study', address: 'study.kosmos.test', this: true }, { name: 'laptop', address: 'laptop.kosmos.test', this: false }] } }
  : { ok: false, because: 'unexpected route ' + route });

const fail = [];
function chk(ok, label, extra) {
  console.log((ok ? 'PASS  ' : 'FAIL  ') + label + (extra ? '  ' + extra : ''));
  if (!ok) fail.push(label);
}

(async () => {
  fleet.install([fleet.agent('ada', { state: 'idle', displayName: 'Ada', role: 'a planner' })]);
  const server = await srv.start(0);
  const URL = 'http://127.0.0.1:' + server.address().port;
  try {
    for (const [engineName, engine] of [['chromium', chromium], ['webkit', webkit]]) {
      const browser = await engine.launch({ headless: process.env.HEADED === '0' });
      try {
        for (const [live, width] of [[false, 1280], [true, 1280], [true, 390]]) {
          const E = `[${engineName} ${live ? 'live' : 'not live'} ${width}]`;
          const a = projects.create({ name: 'Four Computers ' + engineName + width + live });
          const b = projects.create({ name: 'Another ' + engineName + width + live });
          const ctx = await browser.newContext({ viewport: { width, height: 1000 }, serviceWorkers: 'block', ...(width <= 640 ? PHONE : {}) });
          const page = await ctx.newPage();
          const errs = [];
          page.on('pageerror', (e) => errs.push(e.message));
          // The gate reads federationLive and kosmos_plus off the status poll.
          /* #6022: a poll can be in flight when the check closes the browser; inside the try, its late rejection is caught
             (and a real failure mid-check aborts the request, so it fails fast), instead of crashing the check after it passed. */
          await page.route('**/api/status*', async (r) => {
            try {
              const resp = await r.fetch();
              const j = await resp.json().catch(() => null);
              if (!j) return await r.fulfill({ response: resp });
              j.federationLive = live; j.kosmos_plus = live;
              return await r.fulfill({ response: resp, json: j });
            } catch { await r.abort().catch(() => {}); }
          });
          await page.goto(URL, { waitUntil: 'networkidle' });
          if (await page.$('#firstrun:not([hidden])')) { await page.keyboard.press('Escape'); await page.waitForTimeout(400); }
          const open = async (id) => {
            await page.evaluate(async (pid) => { await loadProjects(); showTab('projects'); openProject(pid); }, id);
            await page.click('#pj-settings-link');
            await page.waitForSelector('#pj-settings-view:not([hidden])', { timeout: 8000 });
          };
          await page.waitForFunction((want) => document.documentElement.getAttribute('data-fed-ui') === want, live ? 'show' : 'hidden', { timeout: 8000 }).catch(() => null);
          await open(a.id);
          const shown = await page.isVisible('#pjs-own-add');
          if (!live) {
            chk(!shown, `${E} hidden while federation is not live (the shared-room gate)`);
            chk(errs.length === 0, `${E} no page errors`, errs.join(' | '));
            await ctx.close();
            continue;
          }
          chk(shown, `${E} shown once federation is live for a member`);
          await page.click('#pjs-own-add');
          await page.waitForFunction(() => document.getElementById('pjs-own-code').value !== '', null, { timeout: 8000 }).catch(() => null);
          const got = await page.evaluate(() => ({ code: document.getElementById('pjs-own-code').value, row: !document.getElementById('pjs-own-row').hidden, msg: document.getElementById('pjs-own-msg').textContent }));
          const parsed = federation.parseOwnCode(got.code);
          const link = federation.linkFor(a.id);
          chk(parsed && link && parsed.ref === link.ref && parsed.name === a.name && parsed.from === 'study', `${E} the code names THIS project's room and the computer that made it`, JSON.stringify({ parsed, link }));
          chk(link && link.role === 'owner' && link.selfShared === true, `${E} the project is marked shared with the person's other computers`, JSON.stringify(link));
          // #4649 joinwords review: the WHOLE instruction, so a message naming a control that does not exist (the old
          // "open Projects, Join a project" with no such button) cannot pass; and each named label must be on the page.
          chk(got.row && got.msg === 'On your other computer, open Projects, press + Add Project, choose Join a project, and paste this code.', `${E} the code and how to use it are shown`, got.msg);
          const labels = await page.evaluate(() => ({ add: /\+\s*Add Project/.test((document.getElementById('pj-new') || {}).textContent || ''), join: ((document.querySelector('label.pj-mode-opt:has(#pj-mode-join)') || {}).textContent || '').trim() }));
          chk(labels.add && labels.join === 'Join a project', `${E} the instruction's two labels are the page's own (+ Add Project, Join a project)`, JSON.stringify(labels));
          await open(b.id);
          const other = await page.evaluate(() => ({ code: document.getElementById('pjs-own-code').value, row: !document.getElementById('pjs-own-row').hidden }));
          chk(other.code === '' && !other.row, `${E} another project's settings do not show the first one's code`, JSON.stringify(other));
          // kosmos-relay#998: a project shared before own rooms were sealed makes no code into its old room; the line says
          // so and offers Share it again, which makes a code for a NEW, sealed room. Only the owner's side offers it.
          const c = projects.create({ name: 'Shared Before ' + engineName + width });
          federation.recordLink(c.id, { role: 'owner', ref: 'bc-before-' + engineName + width, selfShared: true });
          await open(c.id);
          await page.click('#pjs-own-add');
          await page.waitForFunction(() => /shared before sealing/.test(document.getElementById('pjs-own-msg').textContent), null, { timeout: 8000 }).catch(() => null);
          const before = await page.evaluate(() => ({ msg: document.getElementById('pjs-own-msg').textContent, again: !document.getElementById('pjs-own-again').hidden, code: document.getElementById('pjs-own-code').value }));
          chk(before.again && before.code === '' && /shared before sealing.*Share it again to seal it/.test(before.msg), `${E} a project shared before sealing says so, makes no code, and offers Share it again`, JSON.stringify(before));
          await page.click('#pjs-own-again');
          await page.waitForFunction(() => document.getElementById('pjs-own-code').value !== '', null, { timeout: 8000 }).catch(() => null);
          const after = await page.evaluate(() => ({ code: document.getElementById('pjs-own-code').value, again: !document.getElementById('pjs-own-again').hidden }));
          const anew = federation.parseOwnCode(after.code);
          chk(anew && anew.sealed === true && anew.ref !== 'bc-before-' + engineName + width && !after.again, `${E} Share it again gives a sealed code for a new room and the button goes`, JSON.stringify({ anew, after }));
          await open(b.id);
          chk(await page.evaluate(() => document.getElementById('pjs-own-again').hidden), `${E} another project's settings do not offer Share it again`);
          // The joining side: an own code for a room NOT on this board (this board's own code would
          // be refused as already here), verified through the real /api/federation/verify. Version 2, a sealed room's code,
          // the only kind a current board makes or joins by (kosmos-relay#998).
          const ownCodeFrom = (from) => federation.OWN_PREFIX + Buffer.from(JSON.stringify({ v: 2, ref: 'bc-' + from + '-' + engineName + width, name: 'From the ' + from, from, sealed: true }), 'utf8').toString('base64url');
          // An accepted code FIRST, so the refusal after it is measured on a screen that is showing a
          // project to join: the refusal has something to take away.
          const foreign = ownCodeFrom('laptop');
          const owner = await page.evaluate(async (c) => {
            openAddProject();
            pjSetAddMode('join');
            document.getElementById('pj-join-code').value = c;
            await pjVerifyCode();
            return { owner: document.getElementById('pj-join-owner').textContent, err: document.getElementById('pj-join-err').textContent,
              offered: !document.getElementById('pj-join-result').hidden };
          }, foreign);
          chk(owner.owner === 'Your other computer' && owner.offered, `${E} Verify of an own code says it is shared by your other computer, with no .kosmosplus.com`, JSON.stringify(owner));
          // kosmos#4699: a code made on a computer that is NOT on this account is refused, in words.
          // On the JOIN SCREEN itself, open: the sentence must be visible there and fit the width, and
          // the project the screen was offering a moment ago is no longer offered.
          const stranger = await page.evaluate(async (c) => {
            document.getElementById('pj-join-code').value = c;
            await pjVerifyCode();
            const e = document.getElementById('pj-join-err');
            const r = e.getBoundingClientRect();
            return { offered: !document.getElementById('pj-join-result').hidden, err: e.textContent,
              shown: r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden',
              wide: document.documentElement.scrollWidth > innerWidth };
          }, ownCodeFrom('elsewhere'));
          chk(/not on this Kosmos\+ account/.test(stranger.err) && !stranger.offered, `${E} a code from a computer that is not on this account is refused, says so, and offers no project to join`, JSON.stringify(stranger));
          chk(stranger.shown && !stranger.wide, `${E} the refusal is visible on the open join screen and does not push the page sideways`, JSON.stringify(stranger));
          const wide = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
          chk(!wide, `${E} no sideways scroll`);
          chk(errs.length === 0, `${E} no page errors`, errs.join(' | '));
          await ctx.close();
        }
      } finally { await browser.close(); }
    }
  } finally {
    server.close();
    for (const d of SANDBOXES) { try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* best effort */ } }
  }
  console.log(fail.length ? `\nFAIL: ${fail.length}` : '\nAll checks passed');
  process.exit(fail.length ? 1 : 0);
})().catch((e) => { console.error('FAIL  render-owncode-4649 crashed: ' + ((e && e.stack) || e)); process.exit(1); });
