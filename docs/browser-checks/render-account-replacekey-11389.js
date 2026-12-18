'use strict';
/**
 * kosmos#11389 slice 2b: Settings > AI Models draws a Gemini or Grok account whose key is gone (the board's
 * `unlistedAccounts`, #5948) in its provider's group, with a Replace key button that puts a new key on THAT
 * account (POST /api/accounts/{gemini,grok}/key { dir, key }).
 *
 * A real board in a sandbox; GET /api/accounts is answered from a fixture (one listed Grok key account, and three
 * lapsed ones: a Grok key account, a Gemini folder Kosmos could not read, a Codex sign-in) and the key POST is
 * answered by the check, which records what the page sent. It asserts what a person sees:
 *   - the lapsed Grok account sits in the Grok group beside the listed one, says its key is missing, and names the
 *     agent that uses it; the group counts both;
 *   - only that row has Replace key: the unreadable Gemini folder says it could not be checked and has no button,
 *     and the Codex sign-in is not drawn (this slice replaces keys only);
 *   - the key field is hidden until Replace key, and is a password field;
 *   - an empty Save sends nothing and asks for the key;
 *   - a refused key shows the board's sentence and keeps the field;
 *   - a saved key sends exactly { dir, key }, shows the board's sentence, empties the field, and the key is never in
 *     the page's text.
 * Control: the same page with no lapsed accounts draws no Replace key row, so the assertions above can fail.
 *
 *   NODE_PATH=~/work/pw-runtime/node_modules HEADED=0 node docs/browser-checks/render-account-replacekey-11389.js
 */
require('./lib-sandbox-home.js'); // #3675: never read the host's real accounts
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-acct11389-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
process.env.AGENT_WORKFORCE_WORKERS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-acct11389-workers-'));
process.env.AGENT_WORKFORCE_PROJECTS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-acct11389-projects-'));
process.env.AGENT_WORKFORCE_LAUNCH = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-acct11389-launch-'));
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_CONFIG_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-acct11389-config-'));
process.env.AGENT_WORKFORCE_TMUX_BIN = '/bin/echo';

let chromium;
try { ({ chromium } = require('playwright')); } catch {
  console.log('SKIPPED, not passed: playwright is not installed here');
  process.exit(0);
}
const srv = require('../../server.js');

const fail = [];
function chk(ok, label, extra) {
  console.log((ok ? 'PASS  ' : 'FAIL  ') + label + (extra ? '  ' + extra : ''));
  if (!ok) fail.push(label);
}

const HOME = path.join(os.tmpdir(), 'aw-acct11389-home');
const GROK_GONE = path.join(HOME, '.grok-work2');
const KEY = 'xai-' + 'Zq7'.repeat(20);   // a fixture key: never a real one
const listed = {
  provider: 'xai', providerName: 'Grok', dir: path.join(HOME, '.grok-work1'), label: 'work1', name: 'Main key',
  isDefault: false, email: null, authMode: 'apikey', keyTail: 'ab12', agents: [],
  connection: { state: 'connected', badge: 'working', because: 'xAI confirmed this key works' },
};
const lapsed = [
  { provider: 'xai', providerName: 'Grok', dir: GROK_GONE, label: 'work2', name: 'Research key', isDefault: false, email: null,
    authMode: null, keyTail: null, signedOut: true, unreadable: false, folderUnsure: false, sharedKey: false, usedBy: ['Ada'],
    connection: { state: 'none', badge: 'signed_out', because: 'its sign-in or key is no longer on this computer, and Ada uses it. To fix it, add the key or sign in again in Settings > AI Models.' } },
  { provider: 'google', providerName: 'Gemini', dir: path.join(HOME, '.gemini-work3'), label: 'work3', name: null, isDefault: false, email: null,
    authMode: null, keyTail: null, signedOut: false, unreadable: true, folderUnsure: false, sharedKey: false, usedBy: ['Bea'],
    connection: { state: 'unknown', badge: 'unlisted', because: 'a sign-in or key file is in its folder, but Kosmos could not read it or does not look in that folder, and Bea uses it.' } },
  { provider: 'openai', providerName: 'OpenAI', dir: path.join(HOME, '.codex-work4'), label: 'work4', name: 'Codex gone', isDefault: false, email: null,
    authMode: null, keyTail: null, signedOut: true, unreadable: false, folderUnsure: false, sharedKey: false, usedBy: ['Cal'],
    connection: { state: 'none', badge: 'signed_out', because: 'its sign-in or key is no longer on this computer, and Cal uses it.' } },
];

(async () => {
  const server = await srv.start(0);
  const URL = 'http://127.0.0.1:' + server.address().port;
  const r = await fetch(URL + '/api/first-run/complete', { method: 'POST' });
  if (!r.ok) { console.log('FAIL  could not complete first run on the board'); process.exit(1); }
  const browser = await chromium.launch({ headless: process.env.HEADED !== '1' });
  let withLapsed = true;
  const posts = [];
  let answer = null;
  try {
    const page = await browser.newPage();
    const errs = [];
    page.on('pageerror', (e) => errs.push(e.message));
    await page.route('**/api/accounts**', async (route) => {
      const req = route.request();
      const u = req.url();
      if (/\/api\/accounts\/(grok|gemini)\/key$/.test(u) && req.method() === 'POST') {
        posts.push({ url: u, body: req.postData() });
        await route.fulfill(answer);
        return;
      }
      if (/\/api\/accounts(\?|$)/.test(u) && req.method() === 'GET') {
        await route.fulfill({ status: 200, contentType: 'application/json',
          body: JSON.stringify({ accounts: [listed], unlistedAccounts: withLapsed ? lapsed : [], unlistedComplete: true }) });
        return;
      }
      await route.continue();
    });
    await page.goto(URL + '/?tab=settings', { waitUntil: 'load' });
    await page.waitForTimeout(500);
    if (await page.evaluate(() => document.getElementById('panel-settings').hidden)) {
      await page.evaluate(() => { document.getElementById('panel-settings').hidden = false; });
      console.log('NOTE  settings panel opened by hand; the URL route did not open it');
    }
    await page.evaluate(() => { try { settingsGo('accounts'); } catch (e) { const b = document.querySelector('[data-go="accounts"]'); if (b) b.click(); } });
    // The list is checked live by the board first, so it can take a few seconds to draw.
    await page.waitForFunction(() => !!document.querySelector('#set-accounts [data-lapsed-row]'), null, { timeout: 20000 });

    const seen = await page.evaluate(() => {
      const groups = [...document.querySelectorAll('#set-accounts .acct-prov')].map((g) => ({
        name: g.querySelector('.acct-prov-name').textContent.trim(),
        count: g.querySelector('.acct-prov-count').textContent.trim(),
        text: g.textContent.replace(/\s+/g, ' '),
        lapsed: [...g.querySelectorAll('[data-lapsed-row]')].map((x) => ({ text: x.textContent.replace(/\s+/g, ' '), hasButton: !!x.querySelector('[data-replace-key]') })),
      }));
      return { groups, panelHidden: (() => { const p = document.querySelector('[data-replace-for]'); return p ? p.hidden : null; })() };
    });
    const grok = seen.groups.find((g) => g.name === 'Grok');
    const gem = seen.groups.find((g) => g.name === 'Gemini');
    chk(grok && grok.lapsed.length === 1 && /Research key/.test(grok.lapsed[0].text), 'the lapsed Grok account is drawn in the Grok group', grok && JSON.stringify(grok.lapsed));
    chk(grok && /Main key/.test(grok.text) && grok.count === '2 accounts', 'it sits beside the listed Grok account, and the group counts both', grok && grok.count);
    chk(grok && grok.lapsed[0] && /Key missing/.test(grok.lapsed[0].text) && /Ada uses it/.test(grok.lapsed[0].text), 'it says its key is missing and names the agent that uses it');
    chk(grok && grok.lapsed[0] && !/To fix it/.test(grok.lapsed[0].text), 'it does not tell the person to go to the page they are on');
    chk(grok && grok.lapsed[0] && grok.lapsed[0].hasButton, 'the lapsed Grok account has Replace key');
    chk(gem && gem.lapsed.length === 1 && !gem.lapsed[0].hasButton && /Could not be checked/.test(gem.lapsed[0].text), 'an unreadable Gemini folder says it could not be checked and has no Replace key', gem && JSON.stringify(gem.lapsed));
    chk(!seen.groups.some((g) => /Codex gone/.test(g.text)), 'a lapsed Codex sign-in is not drawn (keys only)');
    chk(seen.panelHidden === true, 'the key field is hidden until Replace key');

    await page.click('[data-replace-key]');
    const open = await page.evaluate(() => {
      const p = document.querySelector('[data-replace-for]');
      const f = p && p.querySelector('[data-replace-field]');
      return { hidden: p ? p.hidden : null, type: f ? f.type : null, focused: document.activeElement === f };
    });
    chk(open.hidden === false && open.type === 'password', 'Replace key opens a password field', JSON.stringify(open));

    await page.click('[data-replace-save]');
    await page.waitForTimeout(200);
    const emptySay = await page.evaluate(() => document.querySelector('[data-replace-msg]').textContent);
    chk(posts.length === 0 && /Paste the new key first/.test(emptySay), 'an empty Save sends nothing and asks for the key', emptySay);

    answer = { status: 400, contentType: 'application/json', body: JSON.stringify({ error: 'xAI did not accept that key, so nothing was changed' }) };
    await page.fill('[data-replace-field]', KEY);
    await page.click('[data-replace-save]');
    await page.waitForFunction(() => /did not accept/.test(document.querySelector('[data-replace-msg]').textContent), null, { timeout: 5000 }).catch(() => {});
    const refused = await page.evaluate(() => ({ say: document.querySelector('[data-replace-msg]').textContent, kept: document.querySelector('[data-replace-field]').value.length }));
    chk(/did not accept that key/.test(refused.say) && refused.kept === KEY.length, 'a refused key shows the board\'s sentence and keeps the field', JSON.stringify(refused));

    answer = { status: 200, contentType: 'application/json', body: JSON.stringify({ account: { dir: GROK_GONE, name: 'Research key', connection: { state: 'connected' } }, because: 'The new key is saved. Agents on this account use it from their next turn.' }) };
    const before = posts.length;
    await page.click('[data-replace-save]');
    await page.waitForFunction(() => /new key is saved/.test((document.getElementById('set-accounts-msg') || {}).textContent || ''), null, { timeout: 8000 }).catch(() => {});
    const sent = posts[before] ? JSON.parse(posts[before].body) : null;
    chk(sent && /\/api\/accounts\/grok\/key$/.test(posts[before].url) && sent.dir === GROK_GONE && sent.key === KEY && Object.keys(sent).length === 2,
      'Save sends exactly { dir, key } to the Grok key route', sent ? JSON.stringify(Object.keys(sent)) + ' ' + posts[before].url : 'no request');
    const after = await page.evaluate((k) => ({
      say: (document.getElementById('set-accounts-msg') || {}).textContent || '',
      inText: document.body.innerText.includes(k),
      inField: [...document.querySelectorAll('input')].some((i) => i.value === k),
    }), KEY);
    chk(/new key is saved/.test(after.say) && !/not yet known/.test(after.say), 'the board\'s sentence is shown after the save', after.say);
    chk(!after.inText && !after.inField, 'the key is not left in the page or any field');

    withLapsed = false;
    await page.evaluate(() => paintAccounts());
    await page.waitForTimeout(800);
    const none = await page.evaluate(() => document.querySelectorAll('#set-accounts [data-lapsed-row], #set-accounts [data-replace-key]').length);
    const grokStill = await page.evaluate(() => [...document.querySelectorAll('#set-accounts .acct-prov-name')].some((x) => x.textContent.trim() === 'Grok'));
    chk(none === 0 && grokStill, 'CONTROL: with no lapsed accounts, no Replace key row is drawn (the Grok group is still there)');
    chk(errs.length === 0, 'no page errors', errs.join(' | '));
  } finally {
    await browser.close();
    server.close();
  }
  console.log(fail.length ? 'FAILED: ' + fail.length : 'ALL PASS');
  process.exit(fail.length ? 1 : 0);
})().catch((e) => { console.log('FAIL  ' + (e && e.stack || e)); process.exit(1); });
