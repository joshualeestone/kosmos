// Browser-check-surface: set-accounts acct-add-in acct-claude-warn d-account d-account-msg d-reauth
'use strict';
/**
 * kosmos#11422: an agent's Claude account is signed out on this computer. The agent's "Sign in again" opens AI Models,
 * and the account is there: its name, "Signed out", which agents need it, Sign in again and the move. The sign-in box
 * says Kosmos cannot check that it is the same account, and the agent's account menu says "(signed out)".
 *
 * Hermetic: a sandboxed board with made-up accounts; the sign-in and move requests are caught, so no Claude runs.
 * CONTROLS: the account signed in again has an ordinary row, and one no agent uses has none.
 *
 * SHOTS=<folder> saves the row and the box in light and dark, at desktop size and on a touch phone.
 *
 *   NODE_PATH=~/work/pw-runtime/node_modules HEADED=0 node docs/browser-checks/render-claudeback-11422.js
 */
require('./lib-sandbox-home.js'); // never read the host Mac's real accounts
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const HOME = process.env.AGENT_WORKFORCE_HOME;
const tmp = (n) => fs.mkdtempSync(path.join(os.tmpdir(), 'aw-back11422-' + n + '-'));
process.env.AGENT_WORKFORCE_DATA = tmp('data');
process.env.AGENT_WORKFORCE_WORKERS = tmp('workers');
process.env.AGENT_WORKFORCE_PROJECTS = tmp('projects');
process.env.AGENT_WORKFORCE_LAUNCH = tmp('launch');
process.env.AGENT_WORKFORCE_CONFIG_ROOT = tmp('config');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(HOME, '.claude.json');
process.env.AGENT_WORKFORCE_TMUX_BIN = '/bin/echo';
process.env.AGENT_WORKFORCE_RELEASE_BASE = 'http://127.0.0.1:9/dist'; // never the real update server

const account = (name, who) => {
  const dir = path.join(HOME, name);
  fs.mkdirSync(dir, { recursive: true });
  if (!fs.existsSync(path.join(dir, 'projects'))) fs.symlinkSync(path.join(HOME, '.claude', 'projects'), path.join(dir, 'projects'));
  fs.writeFileSync(path.join(dir, '.claude.json'), JSON.stringify({ hasCompletedOnboarding: true, ...(who ? { oauthAccount: { emailAddress: who } } : {}) }));
  return dir;
};
fs.mkdirSync(path.join(HOME, '.claude', 'projects'), { recursive: true });
fs.writeFileSync(path.join(HOME, '.claude.json'), JSON.stringify({ oauthAccount: { emailAddress: 'main@example.com' } }));
const GONE = account('.claude-work1', null);
const UNUSED = account('.claude-work2', null);

const { chromium } = require('playwright');
const fleet = require('../../test-support/fleet');
const jobfix = require('../../test-support/jobfixture');
const srv = require('../../server.js');

const SHOTS = process.env.SHOTS || '';
const fail = [];
function chk(ok, label, extra) {
  console.log((ok ? 'PASS  ' : 'FAIL  ') + label + (extra ? '  ' + extra : ''));
  if (!ok) fail.push(label);
}
const useAccount = (name, dir) => {
  fs.mkdirSync(path.dirname(jobfix.jobPath(name)), { recursive: true });
  fs.writeFileSync(jobfix.jobPath(name), jobfix.jobFor(name, '/mock/claude', '/bin/tmux', null, dir, 'claude'));
};

(async () => {
  const names = [['ada', 'Ada', 'auth_failed'], ['ida', 'Ida', 'idle'], ['bea', 'Bea', 'idle']];
  fleet.install(names.map(([n, d, state]) => fleet.agent(n, { state, displayName: d, role: 'Researcher' })));
  useAccount('ada', GONE);
  const server = await srv.start(0);
  const URL = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ headless: process.env.HEADED !== '1' });
  const errors = [];
  try {
    await fetch(URL + '/api/first-run/complete', { method: 'POST' });
    const open = async (opts = {}) => {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 950 }, serviceWorkers: 'block', ...opts });
      const p = await ctx.newPage();
      p.on('pageerror', (e) => errors.push(String(e.message)));
      const sent = [];
      for (const route of ['**/api/connect/start', '**/api/agents/account']) {
        await p.route(route, (r) => { sent.push([r.request().url().replace(URL, ''), r.request().postDataJSON()]); return r.fulfill({ status: 400, json: { error: 'stopped by the check', because: 'stopped by the check' } }); });
      }
      /* The accounts as the board gives them, with the one thing it cannot know here: that the main account can take a
         move (its live sign-in check needs a real Claude). */
      await p.route('**/api/accounts*', async (r) => {
        try {
          const got = await r.fetch(); const body = await got.json();
          for (const a of body.accounts || []) if (a.isDefault) a.bulkTargetable = true;
          await r.fulfill({ response: got, json: body });
        } catch { /* the page closed with the request still out (kosmos#6022) */ }
      });
      await p.goto(URL);
      await p.waitForSelector('#grid .acard', { state: 'attached' });
      return { ctx, p, sent };
    };
    const row = (p, dir) => p.locator('#set-accounts .acct-box[data-acct-dir="' + dir + '"]');
    const words = async (l) => (await l.innerText()).replace(/\s+/g, ' ').trim();
    const toAccounts = async (p) => { await p.evaluate(() => { showTab('settings'); settingsOpen('accounts'); }); await p.waitForSelector('#set-accounts .acct-box'); };

    const { ctx, p, sent } = await open();
    await p.evaluate(() => openDetail('ada'));
    await p.click('#d-reauth');
    await p.waitForSelector('#set-accounts .acct-box');
    const r = row(p, GONE);
    chk(await r.count() === 1, 'the agent\'s Sign in again leads to a screen where its account is');
    const said = await words(r);
    chk(/^work1 Signed out Ada uses this account and cannot work until you sign in again\./.test(said), 'the row says what is wrong and who needs it', said);
    chk(!/usage/i.test(said), 'the row says nothing about usage', said);
    chk(await row(p, UNUSED).count() === 0, 'CONTROL: a signed-out account no agent uses has no row');
    const btn = r.getByRole('button', { name: 'Sign in again to work1' });
    chk(await btn.isVisible(), 'Sign in again is on the row');
    await r.locator('select').selectOption({ label: 'main@example.com' });
    await r.locator('[data-acct-move]').click();
    await p.waitForFunction(() => { const b = document.querySelector('#set-accounts [data-acct-move]'); return b && !/Moving/.test(b.textContent) && !ACCT_MOVE.get(b.dataset.acctMove)?.moving; });   // the list is redrawn when a move ends
    chk(sent.some(([u, b]) => u === '/api/agents/account' && b.names.join() === 'ada' && b.dir.endsWith('/.claude')), 'Move sends its agent to the account picked', JSON.stringify(sent));
    await btn.click();
    const box = await words(p.locator('#acct-add-dialog'));
    chk(box.includes('Sign in with the same account as before. Kosmos cannot check this for you: Ada will run on whichever account you sign in with.'), 'the box says Kosmos cannot check the account', box.slice(0, 300));
    chk(await words(p.locator('#acct-add-t')) === 'Sign in again: work1', 'the box is titled with the account', box.slice(0, 80));
    chk(box.includes('Ada carries on with the next message it gets. No restart needed.'), 'the box says the agent carries on without a restart', box.slice(0, 300));
    chk(!/this account in your browser|as this account/.test(box), 'the box does not claim to know the account', box.slice(0, 300));
    await p.click('#acct-add');
    await p.click('#acct-add-confirm-go');   // this board has no Claude Code, so the box asks before fetching it
    for (let i = 0; i < 50 && !sent.some(([u]) => u === '/api/connect/start'); i++) await p.waitForTimeout(100);
    const start = sent.find(([u]) => u === '/api/connect/start');
    chk(!!start && start[1].accountDir === GONE && start[1].reauth === true && !start[1].another, 'the sign-in is asked for in the account\'s own folder', JSON.stringify(start));
    await p.evaluate(() => { closeAcctAdd(); openAcctReauth('/x', 'a@example.com'); });
    chk(/as a@example\.com/.test(await words(p.locator('#acct-add-dialog'))), 'CONTROL: an account that is known is still named in the box');
    chk(await words(p.locator('#acct-add-t')) === 'Sign in again' && !/No restart needed/.test(await words(p.locator('#acct-add-dialog'))), 'CONTROL: its title and words are the ordinary ones');
    await p.evaluate(() => { closeAcctAdd(); showTab('agents'); openDetail('ada'); });
    await p.waitForFunction(() => /signed out/.test((document.querySelector('#d-account option') || {}).textContent || ''), null, { timeout: 10000 }).catch(() => {});
    chk(await p.evaluate(() => document.querySelector('#d-account option').textContent) === 'work1 (signed out)', 'the agent\'s account menu names it', await p.evaluate(() => document.querySelector('#d-account option').textContent));
    chk(await p.evaluate(() => [...document.querySelectorAll('#d-provider-account option, #d-account option:not(:first-child)')].every((o) => !/work1/.test(o.textContent))), 'no menu offers it as a place to move to');
    const why = await words(p.locator('#d-account-msg'));
    chk(/^The account this agent runs on is signed out, so it cannot run\. Sign it in again from Settings, AI Models(\.|, or pick a signed-in account above and press Move\.)$/.test(why), 'the agent page names Sign in again first', why);
    if (SHOTS) { await p.getByRole('button', { name: 'AI Settings' }).first().click().catch(() => {}); await p.waitForTimeout(400); await p.evaluate(() => document.getElementById('d-account-msg').scrollIntoView({ block: 'center' })); await p.screenshot({ path: path.join(SHOTS, 'agentpage-desktop-light.png') }); }
    await ctx.close();

    useAccount('ida', GONE); useAccount('bea', GONE);
    for (const [size, device] of [['desktop', { viewport: { width: 1280, height: 950 } }], ['phone', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }]]) {
      for (const colorScheme of ['light', 'dark']) {
        const v = await open({ ...device, colorScheme });
        await toAccounts(v.p);
        const g = row(v.p, GONE);
        const t = await words(g);
        chk(/Ada and 2 other agents use this account and cannot work until you sign in again\./.test(t), size + ' ' + colorScheme + ': more agents are counted', t.slice(0, 160));
        chk(await v.p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), size + ' ' + colorScheme + ': nothing runs off the side');
        const head = await words(g.locator('xpath=ancestor::section[1]').locator('.acct-prov-count'));
        chk(head === '1 account, 1 needs attention', size + ' ' + colorScheme + ': the group heading counts it as needing attention, not as an account', head);
        if (SHOTS) { await g.scrollIntoViewIfNeeded(); await v.p.screenshot({ path: path.join(SHOTS, 'row-' + size + '-' + colorScheme + '.png') }); }
        await g.locator('[data-reauth]').click();
        const dialog = v.p.locator('#acct-add-dialog');
        const inBox = await words(dialog);
        chk(/Ada and 2 other agents will run on whichever account you sign in with\. They carry on with the next message they get\. No restart needed\./.test(inBox), size + ' ' + colorScheme + ': the box counts them too', inBox.slice(0, 300));
        if (SHOTS) await dialog.screenshot({ path: path.join(SHOTS, 'box-' + size + '-' + colorScheme + '.png') });
        if (size === 'phone') {   // a finger needs 44 px
          const tall = async () => dialog.evaluate((d) => [...d.querySelectorAll('button')].filter((b) => b.offsetParent).map((b) => [b.id || b.className, Math.round(b.getBoundingClientRect().height * 10) / 10]));
          const first = await tall();
          await v.p.click('#acct-add');
          await v.p.waitForSelector('#acct-add-confirm-go', { state: 'visible' });
          const asked = await tall();
          const small = [...first, ...asked].filter(([, h]) => h < 44);
          chk(first.length > 0 && asked.length > 0 && small.length === 0, colorScheme + ': every button in the box is 44 px high for a finger', JSON.stringify({ first, asked }));
        }
        await v.ctx.close();
      }
    }

    /* The setup guide on the same account is not counted, as everywhere the page counts agents. */
    const g = await open();
    const counted = await g.p.evaluate((dir) => {
      const was = LAST; LAST = [{ sessionName: 'guide', isGuide: true }, { sessionName: 'ada' }];
      const of = (usedBy, sessions) => acctUsersWords(acctSignedOutClaude({ unlistedAccounts: [{ provider: 'anthropic', signedOut: true, dir, usedBy, sessions }] })[0]);
      try { return [of(['Guide', 'Ada'], ['guide', 'ada']), of(['Guide'], ['guide'])]; } finally { LAST = was; }
    }, GONE);
    chk(counted[0] === 'Ada' && counted[1] === 'Guide', 'the setup guide is not counted beside an agent, and is named when it is alone', counted.join(' | '));
    await g.ctx.close();

    account('.claude-work1', 'second@example.com');
    const back = await open();
    await toAccounts(back.p);
    const t = await words(row(back.p, GONE));
    chk(/^second@example\.com/.test(t) && !/until you sign in again/.test(t), 'CONTROL: signed in again, it is an ordinary row', t.slice(0, 120));
    const head = await words(row(back.p, GONE).locator('xpath=ancestor::section[1]').locator('.acct-prov-count'));
    chk(head === '2 accounts', 'CONTROL: signed in again, the heading counts it as an account', head);
    chk(errors.length === 0, 'no page errors', errors.join(' | '));
  } finally { await browser.close(); }
  console.log(fail.length ? 'FAILED ' + fail.length : 'ALL PASS');
  process.exit(fail.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
