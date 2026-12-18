'use strict';
/**
 * kosmos#11389 slice 2b: Settings > AI Models draws a Gemini or Grok account an agent uses whose key or sign-in is gone
 * (the board's `unlistedAccounts`, #5948) in its provider's group, with an Add a new key button that puts a new key on
 * THAT account (POST /api/accounts/{gemini,grok}/key { dir, key }).
 *
 * A real board in a sandbox. GET /api/accounts is answered by the check: one listed Grok key account, and lapsed rows
 * BUILT BY THE ENGINE'S OWN signedOutRows (engine/signedoutaccounts.js) from stub jobs, so the words and fields are the
 * board's, not a copy: a Grok folder whose key is gone, a Gemini folder Kosmos could not read, a Codex sign-in, a Gemini
 * key folder, and a Grok folder this computer's shared xAI key stands in for. The key POST is answered by the check,
 * which records what the page sent. It asserts what a person sees:
 *   - each lapsed row sits in its provider's group and says what is wrong in the board's own reason, naming who uses
 *     it once; a Grok row does not claim it was a key account (it may have been a sign-in);
 *   - rows Kosmos could not be sure about say why on a visible line; only a folder Kosmos could look in has a button;
 *     a Codex sign-in is not drawn (keys only);
 *   - the key field is hidden until pressed and is a password field; an empty Save sends nothing;
 *   - refusals (the route's real lowercase clauses) are sentences, keep the key and return focus; a refusal that lands
 *     after the row was repainted is said on the list's status line;
 *   - an open, empty panel survives a background read (still open, focus still in its own field); a typed key holds
 *     the list still;
 *   - a save sends exactly { dir, key }, the field it was typed in is emptied and no field holds the key;
 *     Enter saves a Gemini key once; an unconfirmed key says so.
 * Control: with no lapsed accounts no Add a new key row is drawn, so the assertions above can fail.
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
/* The tmux variable points at /bin/echo, so a pane source must be installed or the board's reads fall to the parser's
   refusal (engine/status.tmux-bin.test.js). This check needs no agents: an empty fleet. */
const fleet = require('../../test-support/fleet');
fleet.install([]);
const srv = require('../../server.js');
const { signedOutRows } = require('../../engine/signedoutaccounts');

const fail = [];
function chk(ok, label, extra) {
  console.log((ok ? 'PASS  ' : 'FAIL  ') + label + (extra ? '  ' + extra : ''));
  if (!ok) fail.push(label);
}

const HOME = path.resolve(os.tmpdir(), 'aw-acct11389-home');
const D = (b) => path.join(HOME, b);
const GROK_GONE = D('.grok-work2');
const GEM_GONE = D('.gemini-work5');
const GROK_SHARED = D('.grok-work6');
const GROK_FOLDER_GONE = D('.grok-work7');
const GROK_SHARED_GONE = D('.grok-work8');
const GEM_UNSURE = D('.gemini-work9');
const KEY = 'xai-' + 'Zq7'.repeat(20);   // fixture keys: never real ones
const GKEY = 'AIza' + 'Qw3'.repeat(12);
const listed = {
  provider: 'xai', providerName: 'Grok', dir: D('.grok-work1'), label: 'work1', name: 'Main key',
  isDefault: false, email: null, authMode: 'apikey', keyTail: 'ab12', agents: [],
  connection: { state: 'connected', badge: 'working', because: 'xAI confirmed this key works' },
};
/* The engine builds the rows. Stub jobs say which folder each agent uses; `exists` says which credential files are
   there (only the unreadable Gemini folder's key file); the shared key is asked of a second call alone, so it stands
   in for the one Grok folder that call is about. */
const JOBS = {
  ada: { configDir: GROK_GONE, runner: 'grok' }, bea: { configDir: D('.gemini-work3'), runner: 'gemini' },
  cal: { configDir: D('.codex-work4'), runner: 'codex' }, dee: { configDir: GEM_GONE, runner: 'gemini' },
  eli: { configDir: GEM_GONE, runner: 'gemini' }, fay: { configDir: GROK_SHARED, runner: 'grok' },
  gus: { configDir: GROK_FOLDER_GONE, runner: 'grok' }, hal: { configDir: GROK_SHARED_GONE, runner: 'grok' },
  kim: { configDir: GEM_UNSURE, runner: 'gemini' },
};
const NAMES = { ada: 'Ada', bea: 'Bea', cal: 'Cal', dee: 'Dee', eli: 'Eli', fay: 'Fay', gus: 'Gus', hal: 'Hal', kim: 'Kim' };
const folderThere = (d) => d !== GROK_FOLDER_GONE && d !== GROK_SHARED_GONE;   // every folder is there but two
const cards = (ns) => ns.map((n) => ({ sessionName: n, name: NAMES[n] }));
const readJob = (n) => JOBS[n] || null;
const readName = (p, d) => ({ [GROK_GONE]: 'Research key', [GEM_GONE]: 'Studio key', [D('.codex-work4')]: 'Codex gone', [GROK_SHARED]: 'Shared one', [GROK_FOLDER_GONE]: 'Gone folder', [GROK_SHARED_GONE]: 'Shared gone', [GEM_UNSURE]: 'Unsure key' })[d] || null;
const lapsed = signedOutRows(cards(['ada', 'bea', 'cal', 'dee', 'eli', 'gus']), { xai: [listed] }, readJob, readName,
  (f) => f === path.join(D('.gemini-work3'), '.kosmos-gemini-apikey'), () => null, () => false, folderThere)
  .concat(signedOutRows(cards(['fay', 'hal']), { xai: [listed] }, readJob, readName, () => false, () => null, (v) => v === 'XAI_API_KEY', folderThere))
  // A Gemini folder whose key is gone, while this computer's shared Gemini key could not be read (sharedKeyUnsure).
  .concat(signedOutRows(cards(['kim']), {}, readJob, readName, () => false, () => null, () => { throw new Error('EACCES'); }, folderThere));
const fixed = new Set();   // folders whose key was saved: the board no longer lists them as lapsed

(async () => {
  const shapes = lapsed.map((r) => r.provider + ':' + r.connection.badge + ':' + (r.unreadable ? 'unreadable' : r.sharedKey ? 'shared' : 'gone'));
  chk(lapsed.length === 8 && lapsed.every((r) => typeof r.connection.reason === 'string') && lapsed.filter((r) => r.folderGone).length === 2 && lapsed.filter((r) => r.sharedKeyUnsure).length === 1,
    'setup: the engine built the eight lapsed rows, each with its bare reason, two whose folder is gone, one whose shared key could not be read', JSON.stringify(shapes));
  const server = await srv.start(0);
  const URL = 'http://127.0.0.1:' + server.address().port;
  const r = await fetch(URL + '/api/first-run/complete', { method: 'POST' });
  if (!r.ok) { console.log('FAIL  could not complete first run on the board'); process.exit(1); }
  const browser = await chromium.launch({ headless: process.env.HEADED !== '1' });
  let withLapsed = true;
  const posts = [];
  let answer = null;
  let hold = null;   // when set, the key POST waits for it (a refusal that lands after a repaint)
  try {
    const page = await browser.newPage();
    const errs = [];
    page.on('pageerror', (e) => errs.push(e.message));
    await page.route('**/api/accounts**', async (route) => {
      // In a try: a page closing mid-request (teardown) must not crash the check (#6022).
      try {
        const req = route.request();
        const u = req.url();
        if (/\/api\/accounts\/(grok|gemini)\/key$/.test(u) && req.method() === 'POST') {
          posts.push({ url: u, body: req.postData() });
          if (hold) await hold;
          // 'drop': the answer never comes back (the connection is cut).
          if (answer === 'drop') await route.abort().catch(() => {});
          else await route.fulfill(answer);
          return;
        }
        if (/\/api\/accounts(\?|$)/.test(u) && req.method() === 'GET') {
          await route.fulfill({ status: 200, contentType: 'application/json',
            body: JSON.stringify({ accounts: [listed], unlistedAccounts: withLapsed ? lapsed.filter((x) => !fixed.has(x.dir)) : [], unlistedComplete: true }) });
          return;
        }
        await route.continue();
      } catch { /* the page went away; nothing left to answer */ }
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
          const line = [...x.children].find((c) => c.matches('p.dhint'));
          return { text: x.textContent.replace(/\s+/g, ' '), hasButton: !!b, button: b ? b.textContent.trim() : null,
            pill: (x.querySelector('.acct-none, .acct-unknown') || {}).textContent || '', line: line ? line.textContent : null,
            pillRed: !!x.querySelector('.acct-none'),
            tag: ((x.querySelector('.acct-tag') || {}).textContent || '').trim(),
            save: x.querySelector('[data-replace-save]') ? { cls: x.querySelector('[data-replace-save]').className, tagName: x.querySelector('[data-replace-save]').tagName } : null,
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
    const gl = grok && grok.lapsed.find((x) => /Research key/.test(x.text));
    const gs = grok && grok.lapsed.find((x) => /Shared one/.test(x.text));
    const gg = grok && grok.lapsed.find((x) => /Gone folder/.test(x.text));
    const gsg = grok && grok.lapsed.find((x) => /Shared gone/.test(x.text));
    chk(grok && grok.lapsed.length === 4 && gl && gs && gg && gsg, 'the four lapsed Grok accounts are drawn in the Grok group', grok && JSON.stringify(grok.lapsed.map((x) => x.text)));
    // Mona's design read of #11463, under Josh's 12-17 ruling (nothing extra unless vital):
    chk(grok && /Main key/.test(grok.text) && grok.count === '2 accounts, 3 need attention',
      'a shared key that keeps an account working counts it as working, not as needing attention', grok && grok.count);
    chk(gs && /Shared key in use/.test(gs.pill) && !gs.pillRed && !gs.line && !gs.hasButton && gs.tag === 'Fay uses it.',
      'a working shared-key account shows only its name, who uses it and a grey pill: no line, no button', gs && JSON.stringify(gs));
    chk(gsg && /Needs adding again/.test(gsg.pill) && gsg.pillRed && gsg.line === 'Its folder is gone. A shared key keeps it working for now.' && !gsg.hasButton,
      'a folder that is gone behind a shared key needs adding again, in one line, with no button (never a red "in use")', gsg && JSON.stringify(gsg));
    chk(gg && !gg.hasButton && /Needs adding again/.test(gg.pill) && gg.pillRed && gg.line === 'Its folder is no longer on this computer, so it needs adding again.',
      'a lapsed account whose folder is gone has no button (the route would refuse it) and says it needs adding again', gg && JSON.stringify(gg));
    chk(gl && /Sign-in or key missing/.test(gl.pill) && gl.pillRed && gl.tag === 'Ada uses it.' && !/account/.test(gl.tag),
      'a lapsed Grok row says sign-in or key missing; its subtitle is who uses it, no account kind', gl && JSON.stringify(gl));
    chk(gl && /Its sign-in or key is no longer on this computer\./.test(gl.text), 'it gives the board\'s own reason, as a sentence (for a screen reader)', gl && gl.text);
    chk(gl && (gl.text.match(/Ada uses it/g) || []).length === 1, 'the agent that uses it is named once, not twice', gl && gl.text);
    chk(gl && !/To fix it/.test(gl.text), 'it does not tell the person to go to the page they are on');
    chk(gl && gl.hasButton && gl.button === 'Add a new key' && gl.expanded === 'false' && gl.controls && gl.route === 'grok' && /New xAI key/.test(gl.label),
      'the lapsed Grok row has Add a new key (collapsed, controlling its panel), for the Grok route and an xAI key', gl && JSON.stringify(gl));
    chk(gl && gl.save && gl.save.tagName === 'BUTTON' && /\bbtn\b/.test(gl.save.cls) && /\buprime\b/.test(gl.save.cls) && !/acct-reauth/.test(gl.save.cls),
      'Save key is the page\'s primary button (it commits the form), not a link', gl && JSON.stringify(gl.save));
    const gk = gem && gem.lapsed.find((x) => /Studio key/.test(x.text));
    const gu = gem && gem.lapsed.find((x) => /work3/.test(x.text));
    chk(gem && gem.count === '1 account, 2 need attention', 'a folder Kosmos could not look in (nothing to press) is not counted as needing attention', gem && gem.count);
    const gn = gem && gem.lapsed.find((x) => /Unsure key/.test(x.text));
    chk(gn && /^Key missing$/.test(gn.pill.trim()) && gn.pillRed && gn.line && /could not read this computer's shared Gemini key/.test(gn.line) && gn.hasButton,
      'a missing key Kosmos is unsure about (shared key unreadable) is red "Key missing", says why in one line, and can take a key', gn && JSON.stringify(gn));
    chk(gk && /Its key is no longer on this computer\./.test(gk.text), 'a Gemini row\'s reason says key, not sign-in (a Gemini folder only holds a key)', gk && gk.text);
    chk(gk && /Key missing/.test(gk.pill) && gk.tag === 'Dee and Eli use it.' && gk.route === 'gemini' && /New Google AI Studio key/.test(gk.label),
      'a lapsed Gemini key row: key missing, "Dee and Eli use it.", the Gemini route and a Google AI Studio key', gk && JSON.stringify(gk));
    chk(gu && !gu.hasButton && /Could not be checked/.test(gu.pill) && !gu.pillRed && !gu.line && gu.tag === 'Bea uses it.',
      'a folder Kosmos could not read says only "Could not be checked" (no second line saying the same), with nothing to press', gu && JSON.stringify(gu));
    chk(!seen.groups.some((g) => /Codex gone/.test(g.text)), 'a lapsed Codex sign-in is not drawn (keys only)');
    chk(seen.panelHidden === true, 'every key field is hidden until its button is pressed');
    chk(seen.dupIds.length === 0, 'no id is used twice in the list', JSON.stringify(seen.dupIds));

    // An open, EMPTY panel through a background read: still open, focus still in its own field.
    const GM = '[data-lapsed-row="gemini"]';
    await page.click(GM + ' [data-replace-key]');
    const busyEmpty = await page.evaluate(() => acctListBusy(document.getElementById('set-accounts')));
    chk(busyEmpty === false, 'an open, empty field does not hold the list still (follow-up reads still run)');
    await page.evaluate(() => { window.__gfield = document.querySelector('[data-lapsed-row="gemini"] [data-replace-field]'); acctFollowUp(1); });
    await page.waitForTimeout(7000);   // ACCT_FOLLOWUP.ms (3.5 s) plus the read
    const kept = await page.evaluate((dir) => {
      const f = [...document.querySelectorAll('[data-replace-field]')].find((x) => x.getAttribute('data-replace-field') === dir);
      return { rebuilt: !window.__gfield.isConnected, open: !!f && !f.closest('.acct-replace').hidden, focused: document.activeElement === f };
    }, GEM_GONE);
    chk(kept.rebuilt && kept.open && kept.focused, 'a background read that rebuilds the list keeps an open panel open, with focus in that row\'s field', JSON.stringify(kept));
    await page.click(GM + ' [data-replace-key]');   // close it again

    const GR = '[data-lapsed-row="grok"]:has([aria-label*="Research key"])';   // the Research key row
    await page.click(GR + ' [data-replace-key]');
    const open = await page.evaluate((g) => {
      const p = document.querySelector(g + ' [data-replace-for]');
      const f = p && p.querySelector('[data-replace-field]');
      return { hidden: p ? p.hidden : null, type: f ? f.type : null, focused: document.activeElement === f,
        expanded: document.querySelector(g + ' [data-replace-key]').getAttribute('aria-expanded') };
    }, GR);
    chk(open.hidden === false && open.type === 'password' && open.focused && open.expanded === 'true', 'Add a new key opens a focused password field', JSON.stringify(open));

    await page.click(GR + ' [data-replace-save]');
    await page.waitForTimeout(200);
    const emptySay = await page.evaluate((g) => document.querySelector(g + ' [data-replace-msg]').textContent, GR);
    chk(posts.length === 0 && /Paste the new key first/.test(emptySay), 'an empty Save sends nothing and asks for the key', emptySay);

    await page.fill(GR + ' [data-replace-field]', KEY);
    const busyTyped = await page.evaluate(() => acctListBusy(document.getElementById('set-accounts')));
    chk(busyTyped === true, 'a typed key holds the list still, so a background read cannot wipe it');
    await page.evaluate((g) => { window.__kfield = document.querySelector(g + ' [data-replace-field]'); acctFollowUp(1); }, GR);
    await page.waitForTimeout(7000);
    const survived = await page.evaluate(() => window.__kfield.isConnected && window.__kfield.value.length);
    chk(survived === KEY.length, 'a background follow-up read leaves the typed key where it is', String(survived));

    // The route's real refusals are lowercase clauses with no full stop (server.js, grokaccounts).
    answer = { status: 400, contentType: 'application/json', body: JSON.stringify({ error: 'xAI did not accept this key' }) };
    await page.click(GR + ' [data-replace-save]');
    await page.waitForFunction((g) => /did not accept/.test(document.querySelector(g + ' [data-replace-msg]').textContent), GR, { timeout: 5000 }).catch(() => {});
    const refused = await page.evaluate((g) => ({ say: document.querySelector(g + ' [data-replace-msg]').textContent, kept: document.querySelector(g + ' [data-replace-field]').value.length,
      focused: document.activeElement === document.querySelector(g + ' [data-replace-field]') }), GR);
    chk(refused.say === 'xAI did not accept this key.' && refused.kept === KEY.length && refused.focused,
      'a refusal is shown as a sentence (brand spelling kept), the key stays, and focus returns to the field', JSON.stringify(refused));
    answer = 'drop';
    await page.click(GR + ' [data-replace-save]');
    await page.waitForFunction((g) => /could not tell/.test(document.querySelector(g + ' [data-replace-msg]').textContent), GR, { timeout: 5000 }).catch(() => {});
    const dropped = await page.evaluate((g) => document.querySelector(g + ' [data-replace-msg]').textContent, GR);
    chk(/^We could not tell whether the key was saved/.test(dropped) && !/fetch|Load failed|nothing was changed/i.test(dropped),
      'an answer that never comes back says it cannot tell, never the browser\'s words or "nothing was changed"', dropped);
    answer = { status: 400, contentType: 'application/json', body: JSON.stringify({ error: 'that is too short to be a key' }) };
    await page.click(GR + ' [data-replace-save]');
    await page.waitForFunction((g) => /too short/.test(document.querySelector(g + ' [data-replace-msg]').textContent), GR, { timeout: 5000 }).catch(() => {});
    const short = await page.evaluate((g) => document.querySelector(g + ' [data-replace-msg]').textContent, GR);
    chk(short === 'That is too short to be a key.', 'a lowercase refusal is capitalized and given its full stop', short);

    // A refusal that lands after the person's own repaint replaced the row: said on the list's status line.
    let release;
    hold = new Promise((res) => { release = res; });
    answer = { status: 409, contentType: 'application/json', body: JSON.stringify({ error: 'the key on that account changed while this one was being checked, so nothing was changed' }) };
    const beforeHeld = posts.length;
    await page.click(GR + ' [data-replace-save]');
    const t0 = Date.now();
    while (posts.length === beforeHeld && Date.now() - t0 < 5000) await new Promise((res) => setTimeout(res, 50));
    // The toggle while the save is out does nothing (its answer needs the panel).
    const toggled = await page.evaluate((g) => { const b = document.querySelector(g + ' [data-replace-key]'); b.click(); const p = document.querySelector(g + ' [data-replace-for]'); return { hidden: p.hidden, value: p.querySelector('[data-replace-field]').value.length }; }, GR);
    chk(toggled.hidden === false && toggled.value === KEY.length, 'Add a new key does nothing while a save is out (the panel and its key stay)', JSON.stringify(toggled));
    await page.evaluate(() => { paintAccounts(); });   // a repaint the person started (not a follow-up): the row is replaced
    await page.waitForTimeout(1500);
    // While that save is still out, the redrawn row is closed, so its fresh Save cannot send the key a second time.
    const midSave = await page.evaluate((g) => { const p = document.querySelector(g + ' [data-replace-for]'); return p ? p.hidden : null; }, GR);
    chk(midSave === true, 'a repaint while a save is out draws that row closed, so a second Save cannot send the key again', String(midSave));
    release(); hold = null;
    await page.waitForFunction(() => /changed while this one/.test((document.getElementById('set-accounts-msg') || {}).textContent || ''), null, { timeout: 8000 }).catch(() => {});
    const moved = await page.evaluate(() => (document.getElementById('set-accounts-msg') || {}).textContent || '');
    chk(/^The key on that account changed while this one was being checked/.test(moved), 'a refusal for a row that was repainted meanwhile is said on the list\'s status line', moved);

    answer = { status: 200, contentType: 'application/json', body: JSON.stringify({ account: { dir: GROK_GONE, name: 'Research key', connection: { state: 'connected' } }, because: 'The new key is saved. Agents on this account use it from their next turn.' }) };
    await page.waitForFunction((g) => !!document.querySelector(g + ' [data-replace-key]'), GR, { timeout: 8000 }).catch(() => {});
    if (await page.evaluate((g) => document.querySelector(g + ' [data-replace-for]').hidden, GR)) await page.click(GR + ' [data-replace-key]');
    await page.fill(GR + ' [data-replace-field]', KEY);
    const before = posts.length;
    fixed.add(GROK_GONE);   // from here the board lists that folder as fixed
    await page.evaluate((g) => { window.__kfield = document.querySelector(g + ' [data-replace-field]'); }, GR);
    await page.click(GR + ' [data-replace-save]');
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
    chk(after.oldField === '' && !after.inField, 'the save empties the field it was typed in, and no field holds the key',
      JSON.stringify({ oldField: after.oldField.length, inField: after.inField }));
    chk(after.focusList, 'focus lands on the list, not lost to the page');
    const goneRow = await page.evaluate((g) => !!document.querySelector(g), GR);
    chk(!goneRow, 'a fixed account leaves the lapsed rows once the board stops listing it');

    // Escape closes a panel and drops its key; it reopens empty.
    await page.waitForFunction((g) => !!document.querySelector(g + ' [data-replace-key]'), GM, { timeout: 8000 }).catch(() => {});
    if (await page.evaluate((g) => document.querySelector(g + ' [data-replace-for]').hidden, GM)) await page.click(GM + ' [data-replace-key]');
    await page.fill(GM + ' [data-replace-field]', GKEY);
    await page.keyboard.press('Escape');
    const esc1 = await page.evaluate((g) => ({ hidden: document.querySelector(g + ' [data-replace-for]').hidden, focusBtn: document.activeElement === document.querySelector(g + ' [data-replace-key]') }), GM);
    await page.click(GM + ' [data-replace-key]');
    const esc2 = await page.evaluate((g) => document.querySelector(g + ' [data-replace-field]').value, GM);
    chk(esc1.hidden && esc1.focusBtn && esc2 === '', 'Escape closes the panel, returns to its button, and the panel reopens with no key in it', JSON.stringify({ esc1, reopenedWith: esc2.length }));

    // Gemini: Enter saves, to the Gemini route, once, and an unconfirmed key says so.
    await page.waitForFunction((g) => !!document.querySelector(g + ' [data-replace-key]'), GM, { timeout: 8000 }).catch(() => {});
    answer = { status: 200, contentType: 'application/json', body: JSON.stringify({ account: { dir: GEM_GONE, name: 'Studio key', connection: { state: 'unknown' } }, because: 'The new key is saved. Agents on this account use it from their next turn.' }) };
    const before2 = posts.length;
    if (await page.evaluate((g) => document.querySelector(g + ' [data-replace-for]').hidden, GM)) await page.click(GM + ' [data-replace-key]');
    await page.fill(GM + ' [data-replace-field]', GKEY);
    // Held, and while it is out the person moves to a field elsewhere on the page: the answer must not pull them back.
    let release2;
    hold = new Promise((res) => { release2 = res; });
    await page.keyboard.press('Enter');
    const t2 = Date.now();
    while (posts.length === before2 && Date.now() - t2 < 5000) await new Promise((res) => setTimeout(res, 50));
    await page.evaluate(() => { const i = document.createElement('input'); i.id = '__elsewhere'; document.body.appendChild(i); i.focus(); });
    release2(); hold = null;
    await page.waitForFunction(() => /not yet known/.test((document.getElementById('set-accounts-msg') || {}).textContent || ''), null, { timeout: 8000 }).catch(() => {});
    const sent2 = posts[before2] ? JSON.parse(posts[before2].body) : null;
    chk(posts.length === before2 + 1 && sent2 && /\/api\/accounts\/gemini\/key$/.test(posts[before2].url) && sent2.dir === GEM_GONE && sent2.key === GKEY,
      'Enter saves a Gemini key, once, to the Gemini key route', posts.length - before2 + ' ' + (posts[before2] && posts[before2].url));
    const say2 = await page.evaluate(() => (document.getElementById('set-accounts-msg') || {}).textContent || '');
    chk(/not yet known to work/.test(say2), 'a key the provider did not confirm is said to be not yet known to work', say2);
    const stayed = await page.evaluate(() => { const ok = document.activeElement && document.activeElement.id === '__elsewhere'; document.getElementById('__elsewhere').remove(); return ok; });
    chk(stayed, 'a person who moved elsewhere while the save was out keeps their place (focus is not pulled back to the list)');
    const closedAfter = await page.evaluate((g) => { const p = document.querySelector(g + ' [data-replace-for]'); return p ? p.hidden : null; }, GM);
    chk(closedAfter === true, 'after a save the row, if still drawn, is drawn with its panel closed', String(closedAfter));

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
