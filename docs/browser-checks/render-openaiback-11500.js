// Browser-check-surface: set-accounts acct-add-t acct-add-in
'use strict';
/**
 * kosmos#11500: an agent's OpenAI account was signed out on this computer (`codex logout`). AI Models now has its row,
 * as a Claude one has since #11422: its name, "Signed out", which agents need it, Sign in again and the move. Sign in
 * again opens the ChatGPT sign-in for that same folder, says Kosmos cannot check it is the same account, and makes no
 * claim about a restart (not measured for Codex).
 *
 * Hermetic: a sandboxed board with made-up accounts; the runner is reported present and the sign-in request is caught,
 * so no Codex runs. CONTROLS: the account signed in again has an ordinary row, and one no agent uses has none.
 *
 *   NODE_PATH=~/work/pw-runtime/node_modules HEADED=0 node docs/browser-checks/render-openaiback-11500.js
 */
require('./lib-sandbox-home.js'); // never read the host Mac's real accounts
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const HOME = process.env.AGENT_WORKFORCE_HOME;
const tmp = (n) => fs.mkdtempSync(path.join(os.tmpdir(), 'aw-back11500-' + n + '-'));
process.env.AGENT_WORKFORCE_DATA = tmp('data');
process.env.AGENT_WORKFORCE_WORKERS = tmp('workers');
process.env.AGENT_WORKFORCE_PROJECTS = tmp('projects');
process.env.AGENT_WORKFORCE_LAUNCH = tmp('launch');
process.env.AGENT_WORKFORCE_CONFIG_ROOT = tmp('config');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(HOME, '.claude.json');
process.env.AGENT_WORKFORCE_TMUX_BIN = '/bin/echo';
process.env.AGENT_WORKFORCE_RELEASE_BASE = 'http://127.0.0.1:9/dist'; // never the real update server

const idToken = (email) => {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  return `${b64({ alg: 'none' })}.${b64({ email })}.`;
};
/** An OpenAI folder as `codex logout` leaves it, or signed in as `who`. */
const account = (name, who) => {
  const dir = path.join(HOME, name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'config.toml'), 'model = "gpt-5"\n');
  if (who) fs.writeFileSync(path.join(dir, 'auth.json'), JSON.stringify({ auth_mode: 'chatgpt', tokens: { id_token: idToken(who) } }));
  return dir;
};
fs.writeFileSync(path.join(HOME, '.claude.json'), JSON.stringify({ oauthAccount: { emailAddress: 'main@example.com' } }));
const GONE = account('.codex-work1', null);
const UNUSED = account('.codex-work2', null);
account('.codex-ok', 'ok@example.com');

const { chromium } = require('playwright');
const fleet = require('../../test-support/fleet');
const jobfix = require('../../test-support/jobfixture');
const srv = require('../../server.js');

const fail = [];
function chk(ok, label, extra) {
  console.log((ok ? 'PASS  ' : 'FAIL  ') + label + (extra ? '  ' + extra : ''));
  if (!ok) fail.push(label);
}
const useAccount = (name, dir) => {
  fs.mkdirSync(path.dirname(jobfix.jobPath(name)), { recursive: true });
  fs.writeFileSync(jobfix.jobPath(name), jobfix.jobFor(name, '/mock/codex', '/bin/tmux', null, dir, 'codex'));
};

(async () => {
  fleet.install([fleet.agent('ada', { state: 'auth_failed', displayName: 'Ada', role: 'Researcher' }),
    fleet.agent('ida', { state: 'idle', displayName: 'Ida', role: 'Researcher' })]);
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
      await p.route('**/api/accounts/openai/subscription/start', (r) => { sent.push(r.request().postDataJSON()); return r.fulfill({ status: 400, json: { error: 'stopped by the check' } }); });
      /* The one thing this board cannot know: that Codex is installed. */
      await p.route('**/api/runners', async (r) => {
        try {
          const got = await r.fetch(); const body = await got.json();
          body.runners = body.runners || {}; body.runners.openai = { ...(body.runners.openai || {}), present: true };
          await r.fulfill({ response: got, json: body });
        } catch { /* the page closed with the request still out */ }
      });
      await p.goto(URL);
      await p.waitForSelector('#grid .acard', { state: 'attached' });
      return { ctx, p, sent };
    };
    const row = (p, dir) => p.locator('#set-accounts .acct-box[data-acct-dir="' + dir + '"]');
    const words = async (l) => (await l.innerText()).replace(/\s+/g, ' ').trim();
    const toAccounts = async (p) => { await p.evaluate(() => { showTab('settings'); settingsOpen('accounts'); }); await p.waitForSelector('#set-accounts .acct-box'); };

    for (const colorScheme of ['light', 'dark']) {
      const { ctx, p, sent } = await open({ colorScheme });
      await toAccounts(p);
      const r = row(p, GONE);
      chk(await r.count() === 1, colorScheme + ': AI Models has a row for the signed-out OpenAI account');
      const ada = await p.evaluate(() => LAST.find((x) => x.sessionName === 'ada').name);   // as the board names it
      const said = await words(r);
      chk(said.startsWith('work1 Signed out ' + ada + ' uses this account and cannot work until you sign in again. Sign in again'), colorScheme + ': the row says what is wrong and who needs it', said);
      chk(await row(p, UNUSED).count() === 0, colorScheme + ': CONTROL: a signed-out account no agent uses has no row');
      const head = await words(r.locator('xpath=ancestor::section[1]').locator('.acct-prov-count'));
      chk(head === '1 account, 1 needs attention', colorScheme + ': the OpenAI heading counts it as needing attention, as Claude, Gemini and Grok do', head);
      chk(await r.locator('[data-acct-move]').count() === 0 && !/usage/i.test(said), colorScheme + ': no move and no usage words: AI Models moves no OpenAI account\'s agents (each agent\'s own page does)', said);
      const btn = r.getByRole('button', { name: 'Sign in again to work1' });
      chk(await btn.isVisible(), colorScheme + ': Sign in again is on the row');
      await btn.click();
      for (let i = 0; i < 50 && !sent.length; i++) await p.waitForTimeout(100);
      chk(sent.length === 1 && sent[0].reauthDir === GONE, colorScheme + ': the ChatGPT sign-in is asked for in the account\'s own folder', JSON.stringify(sent));
      const box = await words(p.locator('#acct-add-dialog'));
      chk(await words(p.locator('#acct-add-t')) === 'Sign in again: work1', colorScheme + ': the box is titled with the account', box.slice(0, 80));
      chk(box.includes('Sign in with the same account as before. Kosmos cannot check this for you: ' + ada + ' will run on whichever account you sign in with.'), colorScheme + ': the box says Kosmos cannot check the account', box.slice(0, 300));
      chk(!/No restart needed|carries on with the next message/.test(box), colorScheme + ': the box makes no claim about a restart', box.slice(0, 300));
      chk(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), colorScheme + ': nothing runs off the side');
      await ctx.close();
    }

    useAccount('ida', GONE);
    const two = await open({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    await toAccounts(two.p);
    const t2 = await words(row(two.p, GONE));
    const ada2 = await two.p.evaluate(() => LAST.find((x) => x.sessionName === 'ada').name);
    chk(t2.includes(ada2 + ' and 1 other agent use this account and cannot work until you sign in again.'), 'phone: two agents are counted', t2.slice(0, 160));
    chk(await two.p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'phone: nothing runs off the side');
    /* The fleet fixture's cards run Claude (a codex card never reports, so the fixture refuses it): the card is told it
       runs Codex here, which is what the agent page reads to show OpenAI accounts. */
    const runner = await two.p.evaluate(() => { const c = LAST.find((x) => x.sessionName === 'ada'); c.runner = 'codex'; return c.runner; });
    await two.p.evaluate(() => { showTab('agents'); openDetail('ada'); });
    await two.p.waitForFunction(() => ((document.querySelector('#d-account-msg') || {}).textContent || '').length > 0, null, { timeout: 10000 }).catch(() => {});
    const why = await words(two.p.locator('#d-account-msg'));
    chk(runner === 'codex' && why === 'The account this agent runs on is signed out, so it cannot run. Sign it in again from Settings, AI Models.',
      'the agent page says its OpenAI account is signed out and where to sign in again, not that it could not read the accounts', runner + ' | ' + why);
    await two.ctx.close();

    account('.codex-work1', 'second@example.com');
    const back = await open();
    await toAccounts(back.p);
    const t = await words(row(back.p, GONE));
    chk(!/until you sign in again/.test(t) && /second@example\.com/.test(t), 'CONTROL: signed in again, it is an ordinary row', t.slice(0, 120));
    const head = await words(row(back.p, GONE).locator('xpath=ancestor::section[1]').locator('.acct-prov-count'));
    chk(head === '2 accounts', 'CONTROL: signed in again, the heading counts it as an account', head);
    chk(errors.length === 0, 'no page errors', errors.join(' | '));
  } finally { await browser.close(); }
  console.log(fail.length ? 'FAILED ' + fail.length : 'ALL PASS');
  process.exit(fail.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
