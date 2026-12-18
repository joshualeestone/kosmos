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
const GEM_GONE = path.join(HOME, '.gemini-work5');
const KEY = 'xai-' + 'Zq7'.repeat(20);   // fixture keys: never real ones
const GKEY = 'AIza' + 'Qw3'.repeat(12);
const listed = {
  provider: 'xai', providerName: 'Grok', dir: path.join(HOME, '.grok-work1'), label: 'work1', name: 'Main key',
  isDefault: false, email: null, authMode: 'apikey', keyTail: 'ab12', agents: [],
  connection: { state: 'connected', badge: 'working', because: 'xAI confirmed this key works' },
};
// Shapes as engine/signedoutaccounts.js signedOutRows builds them (connectionOf's words).
const lapsed = [
  { provider: 'xai', providerName: 'Grok', dir: GROK_GONE, label: 'work2', name: 'Research key', isDefault: false, email: null,
    authMode: null, keyTail: null, signedOut: true, unreadable: false, folderUnsure: false, sharedKey: false, usedBy: ['Ada'],
    connection: { state: 'none', badge: 'signed_out', because: 'its sign-in or key is no longer on this computer, and Ada uses it. To fix it, add the key or sign in again in Settings > AI Models.' } },
  { provider: 'google', providerName: 'Gemini', dir: path.join(HOME, '.gemini-work3'), label: 'work3', name: null, isDefault: false, email: null,
    authMode: null, keyTail: null, signedOut: false, unreadable: true, folderUnsure: false, sharedKey: false, usedBy: ['Bea'],
    connection: { state: 'unknown', badge: 'unlisted', because: 'a sign-in or key file is in its folder, but Kosmos could not read it or does not look in that folder, and Bea uses it.' } },
  { provider: 'openai', providerName: 'OpenAI', dir: path.join(HOME, '.codex-work4'), label: 'work4', name: 'Codex gone', isDefault: false, email: null,
    authMode: null, keyTail: null, signedOut: true, unreadable: false, folderUnsure: false, sharedKey: false, usedBy: ['Cal'],
    connection: { state: 'none', badge: 'signed_out', because: 'its sign-in or key is no longer on this computer, and Cal uses it. To fix it, add the key or sign in again in Settings > AI Models.' } },
  { provider: 'google', providerName: 'Gemini', dir: GEM_GONE, label: 'work5', name: 'Studio key', isDefault: false, email: null,
    authMode: null, keyTail: null, signedOut: true, unreadable: false, folderUnsure: false, sharedKey: false, usedBy: ['Dee', 'Eli'],
    connection: { state: 'none', badge: 'signed_out', because: 'its sign-in or key is no longer on this computer, and Dee, Eli use it. To fix it, add the key or sign in again in Settings > AI Models.' } },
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
        lapsed: [...g.querySelectorAll('[data-lapsed-row]')].map((x) => {
          const b = x.querySelector('[data-replace-key]');
          const lab = x.querySelector('.acct-replace label');
          return { text: x.textContent.replace(/\s+/g, ' '), hasButton: !!b, button: b ? b.textContent.trim() : null,
            expanded: b ? b.getAttribute('aria-expanded') : null, controls: b && b.getAttribute('aria-controls') ? !!document.getElementById(b.getAttribute('aria-controls')) : false,
            route: b ? b.getAttribute('data-replace-route') : null, label: lab ? lab.textContent.trim() : null };
        }),
      }));
      const ids = [...document.querySelectorAll('#set-accounts [id]')].map((x) => x.id);
      return { groups, dupIds: ids.filter((v, i) => ids.indexOf(v) !== i),
        panelHidden: [...document.querySelectorAll('[data-replace-for]')].every((p) => p.hidden) };
    });
    const grok = seen.groups.find((g) => g.name === 'Grok');
    const gem = seen.groups.find((g) => g.name === 'Gemini');
    const gl = grok && grok.lapsed[0];
    chk(grok && grok.lapsed.length === 1 && /Research key/.test(gl.text), 'the lapsed Grok account is drawn in the Grok group', grok && JSON.stringify(grok.lapsed));
    chk(grok && /Main key/.test(grok.text) && grok.count === '2 accounts', 'it sits beside the listed Grok account, and the group counts both', grok && grok.count);
    chk(gl && /Sign-in or key missing/.test(gl.text) && /Grok account/.test(gl.text) && !/API key account/.test(gl.text),
      'a lapsed Grok row says sign-in or key missing, and does not claim it was a key account (it may have been a sign-in)', gl && gl.text);
    chk(gl && (gl.text.match(/Ada uses it/g) || []).length === 1, 'the agent that uses it is named once, not twice', gl && gl.text);
    chk(gl && !/To fix it/.test(gl.text), 'it does not tell the person to go to the page they are on');
    chk(gl && gl.hasButton && gl.button === 'Add a new key' && gl.expanded === 'false' && gl.controls && gl.route === 'grok' && /New xAI key/.test(gl.label),
      'the lapsed Grok row has Add a new key (collapsed, controlling its panel), for the Grok route and an xAI key', gl && JSON.stringify(gl));
    const gk = gem && gem.lapsed.find((x) => /Studio key/.test(x.text));
    const gu = gem && gem.lapsed.find((x) => /work3/.test(x.text));
    chk(gk && /API key account/.test(gk.text) && /Key missing/.test(gk.text) && /Dee, Eli use it/.test(gk.text) && gk.route === 'gemini' && /New Google AI Studio key/.test(gk.label),
      'a lapsed Gemini key row is an API key account, its key missing, for the Gemini route and a Google AI Studio key', gk && JSON.stringify(gk));
    chk(gu && !gu.hasButton && /Could not be checked/.test(gu.text) && /Gemini account/.test(gu.text) && /^.*A sign-in or key file is in its folder/.test(gu.text),
      'an unreadable Gemini folder says it could not be checked, as a sentence, and has no button', gu && JSON.stringify(gu));
    chk(!seen.groups.some((g) => /Codex gone/.test(g.text)), 'a lapsed Codex sign-in is not drawn (keys only)');
    chk(seen.panelHidden === true, 'every key field is hidden until its button is pressed');
    chk(seen.dupIds.length === 0, 'no id is used twice in the list', JSON.stringify(seen.dupIds));

    const G = '[data-lapsed-row="grok"]';
    await page.click(G + ' [data-replace-key]');
    const open = await page.evaluate((g) => {
      const p = document.querySelector(g + ' [data-replace-for]');
      const f = p && p.querySelector('[data-replace-field]');
      return { hidden: p ? p.hidden : null, type: f ? f.type : null, focused: document.activeElement === f,
        expanded: document.querySelector(g + ' [data-replace-key]').getAttribute('aria-expanded'),
        busyEmpty: acctListBusy(document.getElementById('set-accounts')) };
    }, G);
    chk(open.hidden === false && open.type === 'password' && open.focused && open.expanded === 'true', 'Add a new key opens a focused password field', JSON.stringify(open));
    chk(open.busyEmpty === false, 'an open, empty field does not hold the list still (follow-up reads still run)');

    await page.click(G + ' [data-replace-save]');
    await page.waitForTimeout(200);
    const emptySay = await page.evaluate((g) => document.querySelector(g + ' [data-replace-msg]').textContent, G);
    chk(posts.length === 0 && /Paste the new key first/.test(emptySay), 'an empty Save sends nothing and asks for the key', emptySay);

    await page.fill(G + ' [data-replace-field]', KEY);
    const busyTyped = await page.evaluate(() => acctListBusy(document.getElementById('set-accounts')));
    chk(busyTyped === true, 'a typed key holds the list still, so a background read cannot wipe it');
    // A follow-up read while the key is typed: the row (and the typed key) must survive it.
    await page.evaluate(() => { window.__kfield = document.querySelector('[data-lapsed-row="grok"] [data-replace-field]'); acctFollowUp(1); });
    await page.waitForTimeout(7000);   // ACCT_FOLLOWUP.ms (3.5 s) plus the read: long enough for an unguarded rebuild to land
    const survived = await page.evaluate(() => window.__kfield.isConnected && window.__kfield.value.length);
    chk(survived === KEY.length, 'a background follow-up read leaves the typed key where it is', String(survived));

    // The route's real refusals are lowercase clauses with no full stop (server.js, grokaccounts).
    answer = { status: 400, contentType: 'application/json', body: JSON.stringify({ error: 'xAI did not accept this key' }) };
    await page.click(G + ' [data-replace-save]');
    await page.waitForFunction((g) => /did not accept/.test(document.querySelector(g + ' [data-replace-msg]').textContent), G, { timeout: 5000 }).catch(() => {});
    const refused = await page.evaluate((g) => ({ say: document.querySelector(g + ' [data-replace-msg]').textContent, kept: document.querySelector(g + ' [data-replace-field]').value.length,
      focused: document.activeElement === document.querySelector(g + ' [data-replace-field]') }), G);
    chk(refused.say === 'xAI did not accept this key.' && refused.kept === KEY.length && refused.focused,
      'a refusal is shown as a sentence (brand spelling kept), the key stays, and focus returns to the field', JSON.stringify(refused));
    answer = { status: 400, contentType: 'application/json', body: JSON.stringify({ error: 'that is too short to be a key' }) };
    await page.click(G + ' [data-replace-save]');
    await page.waitForFunction((g) => /too short/.test(document.querySelector(g + ' [data-replace-msg]').textContent), G, { timeout: 5000 }).catch(() => {});
    const short = await page.evaluate((g) => document.querySelector(g + ' [data-replace-msg]').textContent, G);
    chk(short === 'That is too short to be a key.', 'a lowercase refusal is capitalized and given its full stop', short);

    answer = { status: 200, contentType: 'application/json', body: JSON.stringify({ account: { dir: GROK_GONE, name: 'Research key', connection: { state: 'connected' } }, because: 'The new key is saved. Agents on this account use it from their next turn.' }) };
    const before = posts.length;
    await page.evaluate(() => { window.__kfield = document.querySelector('[data-lapsed-row="grok"] [data-replace-field]'); });
    await page.click(G + ' [data-replace-save]');
    await page.waitForFunction(() => /new key is saved/.test((document.getElementById('set-accounts-msg') || {}).textContent || ''), null, { timeout: 8000 }).catch(() => {});
    const sent = posts[before] ? JSON.parse(posts[before].body) : null;
    chk(sent && /\/api\/accounts\/grok\/key$/.test(posts[before].url) && sent.dir === GROK_GONE && sent.key === KEY && Object.keys(sent).length === 2,
      'Save sends exactly { dir, key } to the Grok key route', sent ? JSON.stringify(Object.keys(sent)) + ' ' + posts[before].url : 'no request');
    const after = await page.evaluate((k) => ({
      say: (document.getElementById('set-accounts-msg') || {}).textContent || '',
      oldField: window.__kfield.value,   // the field the key was typed in, emptied by the save itself (not by the repaint)
      inField: [...document.querySelectorAll('input')].some((i) => i.value === k),
      focusList: document.activeElement === document.getElementById('set-accounts'),
    }), KEY);
    chk(/new key is saved/.test(after.say) && !/not yet known/.test(after.say), 'the board\'s sentence is shown on the list\'s status line after the save', after.say);
    chk(after.oldField === '' && !after.inField, 'the save empties the field it was typed in, and no field holds the key', JSON.stringify({ oldField: after.oldField.length, inField: after.inField }));
    chk(after.focusList, 'focus lands on the list, not lost to the page');

    // Gemini: Enter saves, to the Gemini route, and an unconfirmed key says so.
    const GM = '[data-lapsed-row="gemini"]';
    await page.waitForFunction((g) => !!document.querySelector(g + ' [data-replace-key]'), GM, { timeout: 8000 }).catch(() => {});
    answer = { status: 200, contentType: 'application/json', body: JSON.stringify({ account: { dir: GEM_GONE, name: 'Studio key', connection: { state: 'unknown' } }, because: 'The new key is saved. Agents on this account use it from their next turn.' }) };
    const before2 = posts.length;
    await page.click(GM + ' [data-replace-key]');
    await page.fill(GM + ' [data-replace-field]', GKEY);
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => /not yet known/.test((document.getElementById('set-accounts-msg') || {}).textContent || ''), null, { timeout: 8000 }).catch(() => {});
    const sent2 = posts[before2] ? JSON.parse(posts[before2].body) : null;
    chk(posts.length === before2 + 1 && sent2 && /\/api\/accounts\/gemini\/key$/.test(posts[before2].url) && sent2.dir === GEM_GONE && sent2.key === GKEY,
      'Enter saves a Gemini key, once, to the Gemini key route', posts.length - before2 + ' ' + (posts[before2] && posts[before2].url));
    const say2 = await page.evaluate(() => (document.getElementById('set-accounts-msg') || {}).textContent || '');
    chk(/not yet known to work/.test(say2), 'a key the provider did not confirm is said to be not yet known to work', say2);

    withLapsed = false;
    await page.evaluate(() => paintAccounts());
    await page.waitForTimeout(800);
    const none = await page.evaluate(() => document.querySelectorAll('#set-accounts [data-lapsed-row], #set-accounts [data-replace-key]').length);
    const grokStill = await page.evaluate(() => [...document.querySelectorAll('#set-accounts .acct-prov-name')].some((x) => x.textContent.trim() === 'Grok'));
    chk(none === 0 && grokStill, 'CONTROL: with no lapsed accounts, no Add a new key row is drawn (the Grok group is still there)');
    chk(errs.length === 0, 'no page errors', errs.join(' | '));
  } finally {
    await browser.close();
    server.close();
  }
  console.log(fail.length ? 'FAILED: ' + fail.length : 'ALL PASS');
  process.exit(fail.length ? 1 : 0);
})().catch((e) => { console.log('FAIL  ' + (e && e.stack || e)); process.exit(1); });
