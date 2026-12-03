'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * #3998 review round 2: the Gemini SUBSCRIPTION row in Settings (authMode 'antigravity') has no key
 * and no account folder. While it was provider 'google' every key path on the page read it as a
 * Gemini API key: the create menu offered "Google Gemini (API key)", the account list sent with a
 * new agent listed it (an agent created with no key), the move picker offered it, and the guided
 * setup counted it as a connected Gemini key. These execute the page's own functions on it.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const nodePath = require('node:path');

const PAGE = fs.readFileSync(nodePath.join(__dirname, 'web', 'index.html'), 'utf8');
function grab(sig) {
  const at = PAGE.indexOf(sig);
  assert.notEqual(at, -1, sig + ' is gone from the page');
  return PAGE.slice(at, PAGE.indexOf('\n}', at) + 2);
}
const routeAt = PAGE.indexOf('const ACCT_KEYED_ROUTE');
// eslint-disable-next-line no-new-func
const api = new Function(PAGE.slice(routeAt, PAGE.indexOf('\n', routeAt)) + '\n' + grab('function acctProvider(') + '\n'
  + grab('function acctOfferableTarget(') + '\n' + grab('function paintKeyedProviderOptions(') + '\n'
  + grab('function acctMoveWorld(') + '\n'
  + 'return { acctProvider, paintKeyedProviderOptions, acctMoveWorld };')();

const SUB = { provider: 'antigravity', providerName: 'Gemini', dir: null, authMode: 'antigravity', email: 'j@example.com',
  connection: { state: 'connected', badge: 'signed_in_unverified' } };
// An older board (or a hand-made row) naming it 'google' must be read the same way.
const SUB_AS_GOOGLE = { ...SUB, provider: 'google' };
const KEY = { provider: 'google', dir: '/h/.gemini-work1', connection: { state: 'connected' } };
function menu() {
  return { options: ['anthropic', 'openai', 'google', 'antigravity', 'xai'].map((value) => ({ value, disabled: true, dataset: {} })) };
}
const opt = (sel, v) => sel.options.find((o) => o.value === v);

test('#3998: the subscription row is its own provider, never a Gemini key and never Claude', () => {
  assert.equal(api.acctProvider(SUB), 'antigravity');
  assert.equal(api.acctProvider(SUB_AS_GOOGLE), 'antigravity');
  assert.equal(api.acctProvider(KEY), 'google', 'CONTROL: a key row is still a Gemini key');
});

test('#3998: with only the subscription connected, "Google Gemini (API key)" stays off in the create menu', () => {
  for (const row of [SUB, SUB_AS_GOOGLE]) {
    const sel = menu();
    api.paintKeyedProviderOptions(sel, [row], true, 'anthropic');
    assert.equal(opt(sel, 'google').disabled, true, 'the API-key option was turned on by a subscription with no key');
  }
  const sel = menu();
  api.paintKeyedProviderOptions(sel, [SUB, KEY], true, 'anthropic');
  assert.equal(opt(sel, 'google').disabled, false, 'CONTROL: a real Gemini key turns it on');
});

test('#3998: the subscription row is no account to move an agent onto', () => {
  const rows = [SUB, SUB_AS_GOOGLE, KEY];
  const g = api.acctMoveWorld({ runner: 'gemini', account: { dir: '/h/.gemini-work1' } }, rows);
  assert.deepEqual(g.movable.map((x) => x.dir), ['/h/.gemini-work1'], 'a Gemini key agent was offered the subscription');
  const a = api.acctMoveWorld({ runner: 'antigravity', account: null }, rows);
  assert.deepEqual(a.movable, [], 'a subscription agent was offered an account to move to');
});

test('#3998: the row\'s Remove confirms like Disconnect: danger style, the heard name matches, leaving disarms', () => {
  const at = PAGE.indexOf("querySelectorAll('[data-agy-forget]')");
  assert.notEqual(at, -1);
  const src = PAGE.slice(at, PAGE.indexOf("querySelectorAll('[data-grok-reauth]')", at));
  assert.match(src, /classList\.toggle\('armed', on\)/);
  assert.match(src, /setAttribute\('aria-label', on \? 'Remove\? '/);
  assert.match(src, /addEventListener\('blur'/);
  assert.match(PAGE, /class="acct-reauth acct-remove" type="button" data-agy-forget="1"/, 'no .acct-remove, so .armed draws nothing');
});

/* kosmos#9796: the row's pill and Check now, the page's own code run on a row. */
function agyRow(a) {
  const at = PAGE.indexOf("if (a && a.authMode === 'antigravity') {");
  const end = PAGE.indexOf('/* #3939 slice 3c-2: Meta Muse', at);
  assert.ok(at > 0 && end > at, 'the Antigravity row moved: re-anchor this test');
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  // eslint-disable-next-line no-new-func
  return new Function('esc', 'agoWords', 'acctUsageHtml', 'a', 'list', PAGE.slice(at, end) + '\nreturn null;')(
    esc, (ms) => (Number.isFinite(ms) ? Math.floor(ms / 60000) + ' minutes ago' : ''), () => '', a, [a]);
}

test('kosmos#9796: a sign-in a real request confirmed draws green with how long ago, never the muted grey', () => {
  const html = agyRow({ ...SUB, connection: { state: 'connected', badge: 'working', observedFrom: 'check', observedAgeMs: 120000 } });
  assert.match(html, /<span class="acct-connected"[^>]*><span class="dot" aria-hidden="true"><\/span>Signed in · confirmed 2 minutes ago/);
  assert.match(html, /Antigravity answered Kosmos on this sign-in 2 minutes ago, so it is working/);
  assert.doesNotMatch(html, /acct-unknown|acct-unverified/, 'a confirmed sign-in also drew an unconfirmed pill');
  // CONTROL: the same row with no confirmation is the muted one, so the green above is the badge's doing.
  const grey = agyRow(SUB);
  assert.match(grey, /<span class="acct-unknown"/);
  assert.doesNotMatch(grey, /acct-connected/);
});

test('kosmos#9796: a check that is days old is the muted "Signed in" with when it last answered, never the amber "Not confirmed since"', () => {
  // Even if a board sent a since-when, this row does not draw it: only a check renews it, so it would nag (review 1).
  const html = agyRow({ ...SUB, connection: { state: 'connected', badge: 'signed_in_unverified', checkedAt: '2026-11-24T18:00:00.000Z', notConfirmedSince: Date.parse('2026-11-24T18:00:00.000Z') } });
  assert.match(html, /<span class="acct-unknown"/);
  assert.match(html, /Kosmos last confirmed it [^.]*2026/);
  assert.match(html, /Press Check now to ask it again/);
  assert.doesNotMatch(html, /acct-connected|acct-unverified|Not confirmed since/);
});

test('kosmos#9796: every state of the row has Check now beside Sign in again and Remove', () => {
  for (const c of [{ state: 'connected', badge: 'working', observedAgeMs: 1000 }, { state: 'connected', badge: 'signed_in_unverified' }]) {
    const html = agyRow({ ...SUB, connection: c });
    const order = ['data-agy-check="1"', 'data-agy-reauth="1"', 'data-agy-forget="1"'].map((k) => html.indexOf(k));
    assert.ok(order[0] > 0 && order[0] < order[1] && order[1] < order[2], 'the three actions, Check now first: ' + JSON.stringify(c));
    assert.match(html, /aria-label="Check the Google subscription now"/);
  }
});

/* Check now's handler, run against one button and a stubbed board. `rowAfter` is the row a repaint draws: true for a
   new button, false for no row (Antigravity gone). */
function checkNow(answer, rowAfter = true) {
  const at = PAGE.indexOf("for (const btn of box.querySelectorAll('[data-agy-check]')) {");
  const end = PAGE.indexOf("for (const btn of box.querySelectorAll('[data-agy-forget]')) {", at);
  assert.ok(at > 0 && end > at, 'the Check now handler moved: re-anchor this test');
  const mk = () => ({ disabled: false, textContent: 'Check now', title: 'the cost', isConnected: true, attrs: {}, focused: false,
    setAttribute(k, v) { this.attrs[k] = v; }, focus() { this.focused = true; }, addEventListener(ev, fn) { this.click = fn; } });
  const btn = mk(); const fresh = mk(); const addOpen = mk(); const msg = { textContent: '' };
  const calls = []; const timers = []; let painted = 0; let cancelled = 0; let current = btn;
  const fetchStub = async (url, init) => {
    calls.push([url, init && init.method]);
    if (answer === 'throw') throw new Error('offline');
    return { json: async () => answer };
  };
  const doc = { activeElement: null, body: {}, getElementById: (id) => (id === 'set-accounts-msg' ? msg : id === 'acct-add-open' ? addOpen : null) };
  // eslint-disable-next-line no-new-func
  new Function('box', 'fetch', 'paintAccounts', 'frCap', 'setTimeout', 'document', 'acctCancelSay', PAGE.slice(at, end))(
    { querySelectorAll: () => [btn], querySelector: () => current },
    fetchStub, async () => { painted += 1; btn.isConnected = false; current = rowAfter ? fresh : null; },
    (t) => t.charAt(0).toUpperCase() + t.slice(1), (fn) => { timers.push(fn); }, doc, () => { cancelled += 1; });
  return { btn, fresh, addOpen, msg, calls, timers, painted: () => painted, cancelled: () => cancelled };
}

test('kosmos#9796: Check now asks the board for one check, repaints on a yes, says so and keeps the keyboard on the row', async () => {
  const f = checkNow({ installed: true, signedIn: true });
  const done = f.btn.click();
  assert.equal(f.btn.disabled, true, 'a second press could start a second request');
  assert.match(f.btn.textContent, /^Checking/);
  assert.match(f.btn.attrs['aria-label'], /^Checking/, 'a screen reader still hears "Check now" while it is checking');
  await done;
  assert.deepEqual(f.calls, [['/api/antigravity/check', 'POST']]);
  assert.equal(f.painted(), 1, 'the row was not painted again after a yes');
  assert.equal(f.msg.textContent, 'Antigravity answered just now: the Google subscription is signed in.');
  assert.equal(f.fresh.focused, true, 'focus was left on a button the repaint removed');
});

test('kosmos#9796: Check now learning Antigravity is gone repaints too (the row must not stay green), says so, and sends focus to Add a provider', async () => {
  const f = checkNow({ installed: false, signedIn: false }, false);
  await f.btn.click();
  assert.equal(f.painted(), 1, 'a settled "not signed in" left the old row on screen');
  assert.match(f.msg.textContent, /^Antigravity is not signed in on this computer any more\./);
  assert.equal(f.addOpen.focused, true);
  assert.notEqual(f.btn.textContent, 'Could not confirm', 'a settled no was worded as "could not confirm"');
});

test('kosmos#9796: a check that could not confirm says so on the button and in the status line, repaints nothing, and comes back to Check now with its tooltip', async () => {
  for (const answer of [{ installed: true, signedIn: null, because: 'antigravity did not answer in time' }, 'throw']) {
    const f = checkNow(answer);
    await f.btn.click();
    assert.equal(f.painted(), 0, 'an unconfirmed check repainted the row: ' + JSON.stringify(answer));
    assert.equal(f.btn.textContent, 'Could not confirm');
    assert.equal(f.btn.attrs['aria-label'], 'Could not confirm (the Google subscription)');
    assert.equal(f.btn.disabled, false, 'the person cannot try again');
    assert.match(f.btn.title, /Try again, or press Sign in again\.$/);
    assert.match(f.msg.textContent, /^Kosmos could not confirm the Google subscription just now\. /);
    if (answer !== 'throw') assert.match(f.msg.textContent, /Antigravity did not answer in time\. Try again/);
    assert.equal(f.timers.length, 1);
    f.timers[0]();
    assert.equal(f.btn.textContent, 'Check now');
    assert.equal(f.btn.attrs['aria-label'], 'Check the Google subscription now');
    assert.equal(f.btn.title, 'the cost', 'the tooltip that says what a check costs did not come back');
  }
});

test('kosmos#9796: a Check now in flight holds off the list\'s follow-up reads, which would replace its button', () => {
  // eslint-disable-next-line no-new-func
  const busy = new Function(grab('function acctListBusy(').split('\n')[0] + '\nreturn acctListBusy;')();
  const asked = [];
  const box = (hit) => ({ querySelector: (sel) => { asked.push(sel); return hit ? {} : null; } });
  assert.equal(busy(box(true)), true);
  assert.equal(busy(box(false)), false, 'CONTROL: an idle list is not busy');
  assert.ok(asked[0].split(',').map((x) => x.trim()).includes('[data-agy-check]:disabled'), 'a disabled Gemini Check now is not counted as busy: ' + asked[0]);
});

/* The create form's "sign in first" hint (Josh, on the mini: told to sign in after he had). */
function signedInNow(ready, createAccounts, accounts) {
  const at = PAGE.indexOf('function agySignedInNow() {');
  assert.notEqual(at, -1, 'agySignedInNow is gone from the page');
  // eslint-disable-next-line no-new-func
  return new Function('FR_AGY_READY', 'CREATE_ACCOUNTS', 'ACCOUNTS', PAGE.slice(at, PAGE.indexOf('\n}', at) + 2) + '\nreturn agySignedInNow();')(ready, createAccounts, accounts);
}

test('kosmos#9796: a page that did not run the sign-in still knows Gemini is signed in, from the board\'s own list', () => {
  assert.equal(signedInNow(false, [], []), false, 'CONTROL: no row and no sign-in on this page reads as not signed in');
  assert.equal(signedInNow(false, [KEY], [KEY]), false, 'CONTROL: a Gemini API key is not the subscription');
  assert.equal(signedInNow(false, [SUB], []), true, 'the create form\'s own list has the row');
  assert.equal(signedInNow(false, [], [SUB]), true, 'the Settings list has the row');
  assert.equal(signedInNow(true, [], []), true, 'the page that ran the sign-in still knows');
  assert.equal(signedInNow(false, [{ ...SUB, connection: { state: 'none' } }], []), false, 'a row that is not connected does not count');
  // Both hints ask it, so neither tells a signed-in person to go and sign in.
  const asks = PAGE.match(/pv === 'antigravity' && !agySignedInNow\(\)/g) || [];
  assert.equal(asks.length, 2, 'the single create and the team create both ask the board-wide answer');
  assert.doesNotMatch(PAGE, /pv === 'antigravity' && !FR_AGY_READY/, 'a hint still reads only this page\'s own sign-in');
});
