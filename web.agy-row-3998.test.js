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
function agyRow(a, onWindows) {
  const at = PAGE.indexOf("if (a && a.authMode === 'antigravity') {");
  const end = PAGE.indexOf('/* #3939 slice 3c-2: Meta Muse', at);
  assert.ok(at > 0 && end > at, 'the Antigravity row moved: re-anchor this test');
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  // eslint-disable-next-line no-new-func
  return new Function('esc', 'agoWords', 'acctUsageHtml', 'agyOnWindows', 'a', 'list', PAGE.slice(at, end) + '\nreturn null;')(
    esc, (ms) => (Number.isFinite(ms) ? Math.floor(ms / 60000) + ' minutes ago' : ''), () => '', () => onWindows === true, a, [a]);
}

test('kosmos#9796: a sign-in a real request confirmed draws green with how long ago, never the muted grey', () => {
  const html = agyRow({ ...SUB, connection: { state: 'connected', badge: 'working', observedFrom: 'check', observedAgeMs: 120000 } });
  assert.match(html, /<span class="acct-connected"[^>]*><span class="dot" aria-hidden="true"><\/span>Signed in · confirmed 2 minutes ago/);
  assert.match(html, /Antigravity answered Kosmos on this sign-in 2 minutes ago, so it was working then/);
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

test('kosmos#9796 review 3: after a check that could not confirm, the grey row says that first, not "signed in the last time Kosmos checked"', () => {
  const html = agyRow({ ...SUB, connection: { state: 'connected', badge: 'signed_in_unverified', checkedAt: '2026-12-01T18:00:00.000Z', lastCheckUnconfirmedAt: '2026-12-03T14:00:00.000Z' } });
  assert.match(html, /<span class="acct-unknown" title="The last check, [^"]*2026[^"]*, could not confirm this sign-in\. Kosmos last confirmed it [^"]*\. Press Check now/);
  assert.doesNotMatch(html, /was signed in to Google the last time Kosmos checked/);
  // CONTROL: without that note the old sentence stands.
  assert.match(agyRow({ ...SUB, connection: { state: 'connected', badge: 'signed_in_unverified', checkedAt: '2026-12-01T18:00:00.000Z' } }), /was signed in to Google the last time Kosmos checked/);
});

test('kosmos#9796: every state of the row has Check now beside Sign in again and Remove', () => {
  for (const c of [{ state: 'connected', badge: 'working', observedAgeMs: 1000 }, { state: 'connected', badge: 'signed_in_unverified' }]) {
    const html = agyRow({ ...SUB, connection: c });
    const order = ['data-agy-check="1"', 'data-agy-reauth="1"', 'data-agy-forget="1"'].map((k) => html.indexOf(k));
    assert.ok(order[0] > 0 && order[0] < order[1] && order[1] < order[2], 'the three actions, Check now first: ' + JSON.stringify(c));
    assert.match(html, /aria-label="Check now \(the Google subscription\)"/);
  }
});

/* Check now's handler, run against one button and a stubbed board. `rowAfter` is what a repaint draws: true for a
   new button, false for no row (Antigravity gone). Focus starts on the page body, as it is once the pressed button
   is disabled or replaced; `focusElsewhere` puts it on something else the person moved to meanwhile. */
function checkNow(answer, rowAfter = true, focusElsewhere = false, pressDuringPaint = false, alreadyOut = false) {
  const at = PAGE.indexOf("for (const btn of box.querySelectorAll('[data-agy-check]')) {");
  const end = PAGE.indexOf("for (const btn of box.querySelectorAll('[data-agy-forget]')) {", at);
  assert.ok(at > 0 && end > at, 'the Check now handler moved: re-anchor this test');
  const mk = () => ({ disabled: false, textContent: 'Check now', title: 'the cost', isConnected: true, attrs: {}, focused: false,
    setAttribute(k, v) { this.attrs[k] = v; }, focus() { this.focused = true; }, addEventListener(ev, fn) { this.click = fn; } });
  const btn = mk(); const fresh = mk(); const addOpen = mk(); const msg = { textContent: '' };
  const ready = {}; const calls = []; const timers = []; let painted = 0; let current = btn; const paintOpts = []; const disabledAtPaint = [];
  const fetchStub = async (url, init) => {
    calls.push([url, init && init.method]);
    if (answer === 'throw') throw new Error('offline');
    return { json: async () => answer };
  };
  const body = {};
  const doc = { activeElement: focusElsewhere ? { isConnected: true } : body, body, getElementById: (id) => (id === 'set-accounts-msg' ? msg : id === 'acct-add-open' ? addOpen : null) };
  // eslint-disable-next-line no-new-func
  new Function('box', 'fetch', 'paintAccounts', 'frCap', 'setTimeout', 'document', 'acctCancelSay', 'ready', 'out', 'let FR_AGY_READY = true; let ACCT_AGY_CHECKING = out; ready.get = () => FR_AGY_READY; ready.checking = () => ACCT_AGY_CHECKING;\n' + PAGE.slice(at, end))(
    { querySelectorAll: () => [btn], querySelector: () => current },
    fetchStub, async (opts) => {
      if (pressDuringPaint) btn.click();   // a press while the repaint is out (the button is enabled for it)
      painted += 1; paintOpts.push(opts); disabledAtPaint.push(btn.disabled);
      if (rowAfter === 'same') return;                       // the in-place repaint waited, or its read failed: the old row stays
      btn.isConnected = false; current = rowAfter ? fresh : null;
    },
    (t) => t.charAt(0).toUpperCase() + t.slice(1), (fn) => { timers.push(fn); }, doc, () => {}, ready, alreadyOut);
  return { btn, fresh, addOpen, msg, calls, timers, painted: () => painted, paintOpts, disabledAtPaint, ready: () => ready.get(), checking: () => ready.checking() };
}

test('kosmos#9796: Check now asks the board for one check, repaints on a yes, says so and puts dropped focus on the row\'s new button', async () => {
  const f = checkNow({ installed: true, signedIn: true });
  const done = f.btn.click();
  assert.equal(f.btn.disabled, true, 'a second press could start a second request');
  assert.match(f.btn.textContent, /^Checking/);
  assert.match(f.btn.attrs['aria-label'], /^Checking/, 'a screen reader still hears "Check now" while it is checking');
  assert.equal(f.msg.textContent, 'Checking the Google subscription with Antigravity. This can take up to a minute.', 'the start of the check is not announced');
  await done;
  assert.deepEqual(f.calls, [['/api/antigravity/check', 'POST']]);
  assert.match(PAGE, /fetch\('\/api\/antigravity\/check', \{ method: 'POST', signal: AbortSignal\.timeout\(75000\) \}\)/, 'the wait for the check has no end, so a held request leaves Check now dead');
  assert.match(PAGE, /await fetch\('\/api\/antigravity\/forget', \{ method: 'POST' \}\); \} catch \{[^}]*\}\n\s+FR_AGY_READY = false;/, 'Remove leaves the page calling the sign-in ready');
  assert.equal(f.painted(), 1, 'the row was not painted again after a yes');
  // Review 4: the in-place repaint (no "Checking..." over the whole list), and the button enabled before it, since
  // an in-place repaint waits while the list is busy and a disabled Check now is what makes it busy.
  assert.deepEqual(f.paintOpts, [{ followUp: 1 }]);
  assert.deepEqual(f.disabledAtPaint, [false], 'the repaint was asked for while this button still held the list busy');
  assert.equal(f.msg.textContent, 'Antigravity answered just now: the Google subscription is signed in.');
  assert.equal(f.fresh.focused, true, 'focus was left on a button the repaint removed');
  assert.equal(f.ready(), true, 'a yes cleared the page\'s own signed-in note');
  // Focus the person moved elsewhere meanwhile is theirs: it is not taken back.
  const g = checkNow({ installed: true, signedIn: true }, true, true);
  await g.btn.click();
  assert.equal(g.fresh.focused, false, 'focus was pulled away from where the person had moved it');
});

test('kosmos#9796: Check now learning Antigravity is no longer on this computer repaints, says THAT (not "signed out"), and sends focus to Add a provider', async () => {
  const f = checkNow({ installed: false, signedIn: false }, false);
  await f.btn.click();
  assert.equal(f.painted(), 1, 'a settled "not here" left the old row on screen');
  assert.match(f.msg.textContent, /^Antigravity is not on this computer any more, so Kosmos no longer lists the Google subscription\./);
  assert.doesNotMatch(f.msg.textContent, /not signed in/, 'an uninstall was worded as a sign-out');
  assert.equal(f.addOpen.focused, true);
  // Review 5: "not offered here" (switched off) is not a removal, and is not worded as one.
  const off = checkNow({ installed: false, signedIn: false, offered: false, because: 'Gemini on a Google subscription is switched off on this computer' }, false);
  await off.btn.click();
  assert.equal(off.msg.textContent, 'Kosmos did not check: Gemini on a Google subscription is switched off on this computer.');
});

test('kosmos#9796 review 2: a check that could not confirm repaints too (the board took the green away), and says so on the NEW button and in the status line', async () => {
  for (const answer of [{ installed: true, signedIn: null, because: 'antigravity did not answer in time' }, 'throw']) {
    const f = checkNow(answer);
    await f.btn.click();
    assert.equal(f.painted(), 1, 'the old, possibly green, row was left beside "Could not confirm": ' + JSON.stringify(answer));
    assert.equal(f.ready(), answer === 'throw' ? true : false, 'a check that could not confirm leaves the page calling it ready (review 5); a request that never reached the board is no evidence (review 6)');
    assert.equal(f.fresh.textContent, 'Could not confirm', 'the result was written on the replaced button only');
    assert.equal(f.fresh.attrs['aria-label'], 'Could not confirm (the Google subscription)');
    assert.equal(f.fresh.disabled, false, 'the person cannot try again');
    assert.equal(f.fresh.focused, true, 'focus the disabled button dropped was not put back');
    assert.match(f.fresh.title, /Try again, or press Sign in again\.$/);
    assert.match(f.msg.textContent, /^Kosmos could not confirm the Google subscription just now\. /);
    if (answer !== 'throw') assert.match(f.msg.textContent, /Antigravity did not answer in time\. Try again/);
    assert.equal(f.timers.length, 1);
    f.timers[0]();
    assert.equal(f.fresh.textContent, 'Check now');
    assert.equal(f.fresh.attrs['aria-label'], 'Check now (the Google subscription)');
    assert.equal(f.fresh.title, 'the cost', 'the tooltip that says what a check costs did not come back');
  }
});

test('kosmos#9796 review 4: when the repaint leaves the old row (it waited, or its read failed) the pressed button gets its words back; with no row at all the status line alone speaks', async () => {
  const same = checkNow({ installed: true, signedIn: true }, 'same');
  await same.btn.click();
  assert.equal(same.btn.textContent, 'Check now', 'the button was left saying "Checking" for good');
  assert.equal(same.btn.disabled, false);
  assert.equal(same.btn.focused, true);
  const sameFail = checkNow({ installed: true, signedIn: null }, 'same');
  await sameFail.btn.click();
  assert.equal(sameFail.btn.textContent, 'Could not confirm');
  // A second press while the first is still out is refused, even though the button is enabled for the repaint.
  const twice = checkNow({ installed: true, signedIn: true }, 'same');
  const first = twice.btn.click(); const second = twice.btn.click();
  await first; await second;
  assert.equal(twice.calls.length, 1, 'two presses sent two requests');
  const during = checkNow({ installed: true, signedIn: true }, 'same', false, true);
  await during.btn.click();
  assert.equal(during.calls.length, 1, 'a press while the repaint was out sent a second request');
  assert.equal(during.painted(), 1);
  assert.equal(during.checking(), false, 'the page was left saying a check is out');
  // Review 8: the repaint's wait is bounded, so a held account read cannot leave every Check now dead.
  assert.match(PAGE, /const limit = new Promise\(\(done\) => \{ AbortSignal\.timeout\(15000\)\.addEventListener\('abort', done\); \}\);\n\s+try \{ await Promise\.race\(\[paintAccounts\(\{ followUp: 1 \}\), limit\]\); \}/);
  // Review 6: a button REBUILT while the check is out (another repaint) shows it and refuses a press.
  const rebuilt = checkNow({ installed: true, signedIn: true }, 'same', false, false, true);
  assert.equal(rebuilt.btn.disabled, true, 'a rebuilt button could start a second check');
  assert.match(rebuilt.btn.textContent, /^Checking/);
  rebuilt.btn.disabled = false;   // even if something enabled it
  await rebuilt.btn.click();
  assert.equal(rebuilt.calls.length, 0);
  // No row on screen afterwards (another repaint is under way): nothing to write on, so only the status line says it.
  const gone = checkNow({ installed: true, signedIn: null }, false);
  await gone.btn.click();
  assert.match(gone.msg.textContent, /^Kosmos could not confirm the Google subscription just now\. /);
  assert.equal(gone.timers.length, 0, 'a restore was scheduled for a button that is not there');
  assert.equal(gone.fresh.textContent, 'Check now');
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
function signedInNow(ready, createAccounts, accounts, list, confirmedOnly) {
  const at = PAGE.indexOf('function agySignedInNow(list, confirmedOnly) {');
  assert.notEqual(at, -1, 'agySignedInNow is gone from the page');
  // eslint-disable-next-line no-new-func
  return new Function('FR_AGY_READY', 'CREATE_ACCOUNTS', 'ACCOUNTS', 'LIST', 'STRICT', PAGE.slice(at, PAGE.indexOf('\n}', at) + 2) + '\nreturn agySignedInNow(LIST, STRICT);')(ready, createAccounts, accounts, list, confirmedOnly);
}

test('kosmos#9796: a page that did not run the sign-in still knows Gemini is signed in, from the board\'s own list', () => {
  assert.equal(signedInNow(false, [], []), false, 'CONTROL: no row and no sign-in on this page reads as not signed in');
  assert.equal(signedInNow(false, [KEY], [KEY]), false, 'CONTROL: a Gemini API key is not the subscription');
  assert.equal(signedInNow(false, [SUB], []), true, 'the create form\'s own list has the row');
  assert.equal(signedInNow(false, [], [SUB]), true, 'the Settings list has the row');
  assert.equal(signedInNow(true, [], []), true, 'the page that ran the sign-in still knows');
  assert.equal(signedInNow(false, [{ ...SUB, connection: { state: 'none' } }], []), false, 'a row that is not connected does not count');
  // Review 4: a row whose last check could not confirm it is not "signed in", so the hint comes back.
  assert.equal(signedInNow(false, [{ ...SUB, connection: { state: 'connected', badge: 'signed_in_unverified', lastCheckUnconfirmedAt: '2026-12-03T14:00:00.000Z' } }], []), false);
  // First run answers with a gold "is ready" box, so it asks for a row Kosmos has seen answer (green), nothing less.
  const green = { ...SUB, connection: { state: 'connected', badge: 'working' } };
  assert.equal(signedInNow(false, [], [], [SUB], true), false, 'first run called an unconfirmed row ready');
  assert.equal(signedInNow(false, [], [], [green], true), true);
  assert.equal(signedInNow(true, [], [], [], true), true, 'the page that just ran the sign-in is ready');
  // Review 2: first run asks it with the list it just read, so a reloaded first run still shows Gemini connected.
  assert.equal(signedInNow(false, [], [], [SUB]), true, 'a list the caller hands over is not asked');
  assert.match(PAGE, /const agyReady = provider === 'google' && agySignedInNow\(list, true\);/);
  assert.match(PAGE, /const anyKeyed = agySignedInNow\(list, true\) \|\| /);
  // Both hints ask it, so neither tells a signed-in person to go and sign in.
  const asks = PAGE.match(/pv === 'antigravity' && !agySignedInNow\(\)/g) || [];
  assert.equal(asks.length, 2, 'the single create and the team create both ask the board-wide answer');
  assert.doesNotMatch(PAGE, /pv === 'antigravity' && !FR_AGY_READY/, 'a hint still reads only this page\'s own sign-in');
});

/* Make a Gemini agent (the connected card's next step), the page's own function against stubs. */
function makeAgent({ keptAgoMs, formProvider, optionDisabled = false, installedSince = false }) {
  const src = grab('function acctMakeAgentOn(');
  const calls = []; const stored = {};
  const first = { focused: false, focus() { this.focused = true; } };
  const prov = { value: formProvider, options: [{ value: 'xai', disabled: false }, { value: 'antigravity', disabled: optionDisabled }] };
  const doc = { getElementById: (id) => (id === 'create-provider' ? prov : null), querySelector: (sel) => (sel === '#cstep-kind .nak-btn' ? first : null) };
  const now = 1000000000;
  // eslint-disable-next-line no-new-func
  new Function('localStorage', 'CREATE_PREF_KEYS', 'closeAcctAdd', 'createEnter', 'applyCreateProviderUI', 'document', 'CREATE_KEPT', 'CREATE_KEPT_MS', 'CREATE_PROVIDER_TOUCHED', 'Date', 'paintAgyOption',
    src + '\nacctMakeAgentOn("antigravity");')(
    { setItem: (k, v) => { stored[k] = v; } }, { provider: 'kosmos.create.provider' }, () => calls.push('close'), () => calls.push('enter:' + prov.value),
    () => calls.push('applyUI'), doc, keptAgoMs == null ? 0 : now - keptAgoMs, 30 * 60 * 1000, false, { now: () => now },
    (sel) => { if (installedSince) sel.options[1].disabled = false; });   // the page's own refresh of the menu entry
  return { calls, stored, prov, first };
}

test('kosmos#9796: Make a Gemini agent records the provider, closes the dialog and opens a new form with focus on its first choice', () => {
  const f = makeAgent({ keptAgoMs: null, formProvider: 'anthropic' });
  assert.equal(f.stored['kosmos.create.provider'], 'antigravity');
  assert.deepEqual(f.calls, ['close', 'enter:anthropic'], 'a new form is not switched by hand: it opens on the recorded provider itself');
  assert.equal(f.first.focused, true, 'focus was left on a Settings button the form hides');
});

test('kosmos#9796 review 2: a form the person left to come and sign in comes back on Gemini, whatever provider it was left on', () => {
  const f = makeAgent({ keptAgoMs: 60000, formProvider: 'xai' });
  assert.deepEqual(f.calls, ['close', 'applyUI', 'enter:antigravity'], 'the kept form came back on the provider it was left on');
  assert.equal(f.first.focused, false, 'a kept form keeps its own focus (its name field)');
  // Already on Gemini: nothing to switch. Not offered in the menu: left alone, never set to a disabled option.
  assert.deepEqual(makeAgent({ keptAgoMs: 60000, formProvider: 'antigravity' }).calls, ['close', 'enter:antigravity']);
  assert.deepEqual(makeAgent({ keptAgoMs: 60000, formProvider: 'xai', optionDisabled: true }).calls, ['close', 'enter:xai']);
  // Review 7: an entry painted off before Antigravity was installed in this same visit is brought up to date first.
  assert.deepEqual(makeAgent({ keptAgoMs: 60000, formProvider: 'xai', optionDisabled: true, installedSince: true }).calls, ['close', 'applyUI', 'enter:antigravity'],
    'the form came back on the other provider under a button that said Gemini');
  // CONTROL: a form kept too long ago is not a kept form.
  assert.deepEqual(makeAgent({ keptAgoMs: 31 * 60 * 1000, formProvider: 'xai' }).calls, ['close', 'enter:xai']);
});

/* kosmos#9809: Use a different account on the row. Antigravity signs out at once and asks nothing, so the row asks. */
test('kosmos#9809: the row offers Use a different account, with its warning written out (hidden until armed) and naming the account', () => {
  const html = agyRow({ ...SUB, email: 'someone@example.com' });
  assert.match(html, /<button class="acct-reauth acct-remove" type="button" data-agy-switch="1" aria-label="Use a different Google account"[^>]*>Use a different account<\/button>/);
  /* Review 2: empty at rest, its words kept beside it and written in when armed, so a screen reader hears them. */
  assert.match(html, /<p class="dhint" data-agy-switch-say="1" role="status" hidden data-words="This signs Antigravity out of someone@example\.com on this computer straight away\. Gemini agents here stop working until you finish signing in with the other account\. Press Sign out and switch\? to go on\."><\/p>/);
  /* Review 2: not on Windows, whose sign-in has no sign-out step (the button would say it signs out and then report the same account). */
  const win = agyRow({ ...SUB, email: 'someone@example.com' }, true);
  assert.doesNotMatch(win, /data-agy-switch="1"/, 'Windows draws a button that cannot do what it says');
  assert.match(win, /data-agy-reauth="1"/, 'CONTROL: the Windows row still has Sign in again');
  assert.ok(html.indexOf('data-agy-reauth') < html.indexOf('data-agy-switch') && html.indexOf('data-agy-switch') < html.indexOf('data-agy-forget'), 'it sits between Sign in again and Remove');
  // With no address readable the words still say what is signed out.
  const bare = agyRow({ ...SUB, email: null });
  assert.match(bare, /This signs Antigravity out of its Google account on this computer straight away/);
  assert.doesNotMatch(bare, /out of null|out of undefined/);
});

test('kosmos#9809: the first press only arms and shows the warning; the second starts the switch; leaving disarms', () => {
  const at = PAGE.indexOf("querySelectorAll('[data-agy-switch]')");
  assert.notEqual(at, -1);
  const from = PAGE.lastIndexOf('for (const btn of', at);
  const src = PAGE.slice(from, PAGE.indexOf("for (const btn of box.querySelectorAll('[data-grok-reauth]')", at));
  const made = [];
  const WORDS = 'This signs Antigravity out of someone@example.com on this computer straight away.';
  const say = { hidden: true, textContent: '', dataset: { words: WORDS } };
  const btn = { dataset: {}, textContent: 'Use a different account', disabled: false, listeners: {}, attrs: {}, classes: new Set(),
    classList: { toggle(c, on) { if (on) btn.classes.add(c); else btn.classes.delete(c); } },
    setAttribute(k, v) { btn.attrs[k] = v; }, addEventListener(t, fn) { btn.listeners[t] = fn; },
    closest: () => ({ querySelector: () => say }) };
  const ARM_MS = Number((/const AGY_SWITCH_ARM_MS = (\d+);/.exec(PAGE) || [])[1]);
  assert.ok(ARM_MS >= 500, 'the gap between the two presses is under half a second (a double-click is about that)');
  const clock = { t: 5000000 };
  // eslint-disable-next-line no-new-func
  new Function('box', 'acctGeminiSignInAgain', 'document', 'AGY_SWITCH_ARM_MS', 'Date', src)(
    { querySelectorAll: () => [btn] }, (sw) => { made.push(sw); return Promise.resolve(); }, { getElementById: () => null }, ARM_MS, { now: () => clock.t });
  assert.doesNotMatch(src, /FR_AGY_READY/, 'the row clears the page\'s note before anything has started (review 1); the driver does it once the board answered');
  btn.listeners.click({ detail: 1 });
  assert.deepEqual(made, [], 'one press signed out');
  assert.equal(btn.textContent, 'Sign out and switch?');
  assert.equal(btn.attrs['aria-label'], 'Sign out and switch? Use a different Google account', 'the heard name does not start with the words shown');
  assert.ok(btn.classes.has('armed'));
  assert.equal(say.hidden, false, 'the warning stayed hidden while armed');
  assert.equal(say.textContent, WORDS, 'the warning\'s words were not written in when armed');
  btn.listeners.blur();
  assert.equal(btn.textContent, 'Use a different account', 'leaving the button did not disarm it');
  assert.equal(say.hidden, true);
  assert.equal(say.textContent, '', 'the warning kept its words at rest');
  btn.listeners.click({ detail: 1 });
  assert.deepEqual(made, [], 'a press after disarming signed out');
  // Review 1: a double-click, or a held key, is ONE gesture. The second press counts only after the warning has been up a moment.
  clock.t += ARM_MS - 1;
  btn.listeners.click({ detail: 1 });
  assert.deepEqual(made, [], 'a second press inside the gap signed out (a double-click would)');
  assert.equal(btn.textContent, 'Sign out and switch?', 'the ignored press disarmed the button or hid the warning');
  assert.equal(say.hidden, false);
  let prevented = 0;
  btn.listeners.keydown({ repeat: true, key: 'Enter', preventDefault: () => { prevented += 1; } });
  btn.listeners.keydown({ repeat: true, key: ' ', preventDefault: () => { prevented += 1; } });
  btn.listeners.keydown({ repeat: false, key: 'Enter', preventDefault: () => { prevented += 1; } });
  btn.listeners.keydown({ repeat: true, key: 'Tab', preventDefault: () => { prevented += 1; } });
  assert.equal(prevented, 2, 'a held Enter or Space must not press the button again; a first press and other keys are left alone');
  /* Review 2: time alone decides. Someone clicking steadily has a rising click count, and must still get through. */
  clock.t += ARM_MS;
  btn.listeners.click({ detail: 4 });
  assert.deepEqual(made, [true], 'the second press did not start the switch');
  assert.equal(btn.textContent, 'Use a different account');
});

test('kosmos#9809 review 1: the page forgets its own "signed in here" note only once the board started the switch, and the flag is set only for a start that runs', () => {
  const post = PAGE.indexOf("this.post('/api/antigravity/signin/switch')");
  assert.notEqual(post, -1);
  const after = PAGE.slice(post, post + 700);
  assert.match(after, /if \(switching && started && started\.ok\) FR_AGY_READY = false;/, 'the note is cleared before the board answered, or never');
  const fn = PAGE.slice(PAGE.indexOf('async function acctGeminiSignInAgain('), PAGE.indexOf('async function acctGeminiSignInAgain(') + 2600);
  assert.match(fn, /if \(!ACCT_AGY_SUB\.busy\) ACCT_AGY_SUB\.switching = switchAccount === true;\s*ACCT_AGY_SUB\.start\(\);/, 'a busy driver keeps a switch flag its start() never used');
  assert.doesNotMatch(fn.replace(/if \(!ACCT_AGY_SUB\.busy\) ACCT_AGY_SUB\.switching = [^;]+;/, ''), /\.switching\s*=/, 'the flag is set a second way');
  // The list behind the dialog is painted again once the sign-out is over.
  const follow = PAGE.slice(PAGE.indexOf('async follow(mine) {'), PAGE.indexOf('async follow(mine) {') + 1800);
  assert.match(follow, /if \(this\.wasSigningOut && state && state !== 'signing-out'\) \{\s*this\.wasSigningOut = false;\s*if \(typeof paintAccounts === 'function'\)/);
});
