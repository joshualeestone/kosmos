'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * #3568: Gemini on a Google subscription (value 'antigravity', Google's Antigravity CLI) on the page.
 * The option is gated on agy being installed (not on an account: it signs in inside the agent's own
 * window), it is named as Gemini by subscription wherever a person picked it, and choosing it never
 * sends a Claude account or a Claude model.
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
function selectBody(id) {
  const m = PAGE.match(new RegExp('<select[^>]*id="' + id + '"[^>]*>([\\s\\S]*?)</select>'));
  assert.ok(m, '#' + id + ' is gone from the page');
  return m[1];
}

test('#3568: the create and switch menus offer Gemini on a Google subscription, right after Gemini, off until checked', () => {
  for (const id of ['d-provider', 'create-provider']) {
    const body = selectBody(id);
    const agy = body.match(/<option value="antigravity"[^>]*>([^<]*)<\/option>/);
    assert.ok(agy, id + ' has no Gemini-by-subscription option');
    assert.match(agy[1], /Gemini \(Google subscription\)/);
    assert.match(agy[0], /\bdisabled\b/, 'it must start off until agy is checked');
    assert.ok(body.indexOf('value="google"') < body.indexOf('value="antigravity"'), 'it should sit after Gemini');
  }
  // CONTROL: Add a provider keeps Gemini's key path and does not list antigravity (its sign-in is the Gemini row's).
  assert.doesNotMatch(selectBody('acct-provider-pick'), /value="antigravity"/);
});

// eslint-disable-next-line no-new-func
const agy = new Function('document', 'fetch', 'CURRENT', `
  let AGY_INSTALLED = null; let AGY_OFFERED = null; let AGY_ASKING = null;
  ${grab('function paintAgyOption(')}
  const set = (v) => { AGY_INSTALLED = v; };
  const offer = (v) => { AGY_OFFERED = v; };
  return { paintAgyOption, set, offer };
`);

function menu() {
  const opts = ['anthropic', 'google', 'antigravity'].map((value) => ({ value, disabled: true, dataset: {} }));
  return { options: opts, opt: (v) => opts.find((o) => o.value === v) };
}

test('#3568: the option turns on only when agy is installed, and says why when it is off', () => {
  const api = agy(null, null, null);
  const m = menu();
  api.paintAgyOption(m, '');
  assert.equal(m.opt('antigravity').disabled, true, 'unknown must stay off');
  assert.equal(m.opt('antigravity').dataset.off, 'Checking Antigravity');
  api.set(false);
  api.paintAgyOption(m, '');
  assert.equal(m.opt('antigravity').disabled, true);
  assert.equal(m.opt('antigravity').dataset.off, 'Set up in Settings, AI Models');
  api.set(true);
  api.paintAgyOption(m, '');
  assert.equal(m.opt('antigravity').disabled, false, 'installed must turn it on');
  assert.equal(m.opt('antigravity').dataset.off, undefined);
  // The provider an agent is ON stays selectable so the menu can show it, installed or not.
  api.set(false);
  api.paintAgyOption(m, 'antigravity');
  assert.equal(m.opt('antigravity').disabled, false);
  // CONTROL: it touches only its own option.
  assert.equal(m.opt('google').disabled, true);
  // Not offered here (not a Mac, or switched off): off even when installed, and says so.
  api.set(true); api.offer(false);
  api.paintAgyOption(m, '');
  assert.equal(m.opt('antigravity').disabled, true, 'an unoffered option was enabled');
  assert.equal(m.opt('antigravity').dataset.off, 'Not on this computer');
});

test('#3568: an Antigravity agent is on antigravity, and the switch words name Gemini by subscription', () => {
  const at = PAGE.indexOf('const providerOf = (a) =>');
  const end = PAGE.indexOf("'anthropic');", at);
  assert.ok(end > at && end - at < 700, 'providerOf moved or changed shape; re-anchor');   // #7206: one more arm (DeepSeek)
  const src = PAGE.slice(at, end + "'anthropic');".length);
  // eslint-disable-next-line no-new-func
  const f = new Function(src + '\n' + grab('function switchKeyedWord(') + '\nreturn { providerOf, switchKeyedWord };')();
  assert.equal(f.providerOf({ runner: 'antigravity' }), 'antigravity');
  assert.equal(f.providerOf({ runner: 'claude' }), 'anthropic', 'CONTROL');
  assert.equal(f.switchKeyedWord('antigravity'), 'Gemini (Google subscription)');
  assert.equal(f.switchKeyedWord('google'), 'Gemini', 'CONTROL');
});

test('#3568: creating on Gemini by subscription sends no account: the account row is emptied and hidden', () => {
  const asel = { innerHTML: '<option value="/h/.claude">me@x</option>', value: '/h/.claude' };
  const arow = { hidden: false };
  const provSel = { value: 'antigravity', options: [] };
  const document = { getElementById: (id) => (id === 'create-account' ? asel : id === 'create-account-row' ? arow : id === 'create-provider' ? provSel : null) };
  let claudeListed = false;
  // eslint-disable-next-line no-new-func
  const fill = new Function('document', 'CREATE_ACCOUNTS', 'CREATE_ACCOUNTS_KNOWN', 'CREATE_ACCOUNTS_FAILED', `
    function paintKeyedProviderOptions() {} function paintAgyOption() {} function agyAsk() {}
    function paintMuseOption() {} function museCreateAsk() {}   // #3939 3c-3b: tested in web.muse-create-3939
    function acctProvider() { return 'anthropic'; }
    ${grab('function fillCreateAccounts(')}
    return fillCreateAccounts;
  `)(document, new Proxy([], { get(t, k) { if (k === 'filter') claudeListed = true; return t[k]; } }), true, false);
  fill();
  assert.equal(asel.value, '', 'a Claude account would be sent for an Antigravity agent');
  assert.equal(arow.hidden, true);
  assert.equal(claudeListed, false, 'it must not even list Claude accounts');
});

test('#3568: the switch dialog and the "reactivate" sentence name Gemini by subscription, never Anthropic or Claude', () => {
  assert.match(PAGE, /const toAgy = sel\.value === 'antigravity';/);
  assert.match(PAGE, /const label = toOpenai \? 'OpenAI' : \(toOther \|\| toAgy\) \? switchKeyedWord\(sel\.value\) : 'Anthropic';/);
  assert.match(PAGE, /: toAgy\s*\n\s*\? 'Its ' \+ fromWord \+ ' model and account choices do not cross: Gemini picks its own model, and it runs on your Google subscription through Antigravity\. If Antigravity is not signed in yet, sign in first: in Settings, AI Models, choose Add a provider, then Google Gemini\.'/);
});

test('#3568: after a switch, the dialog says "Restarted on Gemini (Google subscription)", never Anthropic (review round 1)', () => {
  const line = PAGE.match(/\n\s*(const provName = want === 'openai' \? [^\n]*;)/);
  assert.ok(line, 'changeProviderNow\'s provName line moved; re-anchor');
  const r = PAGE.indexOf('const ACCT_KEYED_ROUTE');
  // eslint-disable-next-line no-new-func
  const provNameFor = new Function('want', PAGE.slice(r, PAGE.indexOf('\n', r)) + '\n'
    + grab('function keyOnlyProvider(') + '\n' + grab('function vendorPicksModel(') + '\n' + grab('function switchKeyedWord(') + '\n' + line[1] + '\nreturn provName;');
  assert.equal(provNameFor('antigravity'), 'Gemini (Google subscription)');
  assert.equal(provNameFor('google'), 'Gemini', 'CONTROL');
  assert.equal(provNameFor('anthropic'), 'Anthropic', 'CONTROL');
});

test('#3568: Gemini by subscription sorts beside Gemini (review round 1: it sank below the coming-soon rows)', () => {
  const at = PAGE.indexOf('const PROVIDER_ORDER = ');
  const order = JSON.parse(PAGE.slice(PAGE.indexOf('[', at), PAGE.indexOf(']', at) + 1).replace(/'/g, '"'));
  assert.equal(order.indexOf('antigravity'), order.indexOf('google') + 1);
});

/* Review round 3: the headline flow itself, "Sign in with Subscription" on the Gemini row. The page's
   FR_AGY_SUB runs as written, against a stand-in page and scripted route answers. */
function agyFlow(answers, { frStep = 5, paintFails = false, accounts = [] } = {}) {
  const at = PAGE.indexOf('let FR_AGY_READY = false;');
  const end = PAGE.indexOf('const KEYED_SUB_START', at);
  assert.ok(at > 0 && end > at, 'FR_AGY_SUB moved; re-anchor');
  const els = {};
  const el = (id) => (els[id] || (els[id] = { id, textContent: '', hidden: true, href: '', value: '', attrs: {},
    listeners: {}, addEventListener(type, fn) { this.listeners[type] = fn; }, setAttribute(k, v) { this.attrs[k] = v; },
    hasAttribute(k) { return k in this.attrs; }, focus() { doc.activeElement = this; this.textAtFocus = this.textContent; } }));
  const posts = [];
  const doc = { getElementById: (id) => el(id), body: { id: 'body' }, activeElement: null };
  const bodies = [];
  const fetchStub = async (path, opts) => {
    posts.push(path);
    if (opts && opts.body) bodies.push([path, opts.body]);
    // #3998: one address is both read (GET) and started (POST), so an answer can name its method.
    const method = (opts && opts.method) || 'GET';
    const queue = answers[method + ' ' + path] || answers[path] || [];
    const a = queue.length > 1 ? queue.shift() : queue[0];
    if (a === 'throw') throw new Error('offline');
    return { json: async () => a };
  };
  let painted = 0;
  // eslint-disable-next-line no-new-func
  const successes = [];
  const nexts = []; const collapses = [];
  const api = new Function('document', 'fetch', 'paintAgyOption', 'frPaintKeyed', 'setTimeout', 'acctShowSuccess', 'frCheckRow', 'paintAccounts',
    'FR_STEP', 'frActions', 'frGo', 'frStepAfter', 'frKeyedCollapse', 'ACCOUNTS', `
    let AGY_INSTALLED = null; let AGY_OFFERED = null;
    ${PAGE.slice(at, end)}
    return { FR_AGY_SUB, ACCT_AGY_SUB, ready: () => FR_AGY_READY, offered: () => AGY_OFFERED };
  `)(doc, fetchStub, () => {}, () => { painted += 1; return paintFails ? Promise.reject(new Error('accounts read failed')) : undefined; }, (fn) => setImmediate(fn),
    (label, box, make) => successes.push([label, box, make]), (o) => 'BOX:' + o.title + '|' + o.detail, async () => {},
    frStep, (primary) => nexts.push(primary && primary.label), () => {}, (n) => n + 1,
    (which, keep) => { collapses.push([which, keep, doc.activeElement && doc.activeElement.id]); el('fr-gemini-sub-step').hidden = true; }, accounts);
  const view = () => ({ text: el('fr-gemini-sub-code').textContent, button: el('fr-gemini-sub-go').hidden ? '' : el('fr-gemini-sub-go').textContent,
    stop: !el('fr-gemini-sub-cancel-row').hidden });
  const settle = async (pred, n = 200) => { for (let i = 0; i < n && !pred(); i++) await new Promise((r) => setImmediate(r)); };
  return { ...api, view, posts, bodies, el, settle, successes, painted: () => painted, active: () => doc.activeElement, nexts, collapses, focusBody: () => { doc.activeElement = doc.body; } };
}

test('#3998: Sign in with Subscription walks not installed -> Install -> Sign in (hidden) -> paste the code -> Ready, with no Terminal', async () => {
  const f = agyFlow({
    '/api/antigravity/check': [{ installed: false, signedIn: false }],
    '/api/antigravity/install': [{ ok: true, installed: true }],
    'POST /api/antigravity/signin': [{ ok: true, id: 'a1b2c3d4e5f60718', state: 'starting' }],
    'GET /api/antigravity/signin': [{ id: 'a1b2c3d4e5f60718', state: 'starting' }, { id: 'a1b2c3d4e5f60718', state: 'code', url: 'https://accounts.google.com/o/oauth2/auth?x=1' },
      { id: 'a1b2c3d4e5f60718', state: 'code', url: 'https://accounts.google.com/o/oauth2/auth?x=1' }, { id: 'a1b2c3d4e5f60718', state: 'setup', step: 'terms' }, { id: 'a1b2c3d4e5f60718', state: 'done' }],
    '/api/antigravity/signin/code': [{ ok: true, state: 'checking' }],
  });
  await f.FR_AGY_SUB.start();
  assert.match(f.view().text, /not on this computer yet/);
  assert.equal(f.view().button, 'Install Antigravity');
  assert.equal(f.view().stop, true, 'Stop is offered during the step');
  await f.FR_AGY_SUB.start();   // Install
  assert.match(f.view().text, /Antigravity is installed\. Now sign in/);
  assert.equal(f.view().button, 'Sign in with Google');
  assert.deepEqual(f.posts, ['/api/antigravity/check', '/api/antigravity/install'], 'a fresh install must not spend a check');
  await f.FR_AGY_SUB.start();   // Sign in with Google: the hidden sign-in starts
  assert.ok(!f.posts.includes('/api/antigravity/open'), 'the old Terminal route was used');
  await f.settle(() => !f.el('fr-gemini-sub-paste-row').hidden);
  assert.match(f.view().text, /copy the code Google shows and paste it below/);
  assert.equal(f.el('fr-gemini-sub-page').attrs.href, 'https://accounts.google.com/o/oauth2/auth?x=1', 'no way back to Google\'s page');
  f.el('fr-gemini-sub-paste').value = '4/0AXlqoi78ZmW2ZEDHmXTxfTTbEqk1iq3YSD1LPLn9DJBTH8v-TZgGLs9n';
  await f.FR_AGY_SUB.sendCode();
  assert.deepEqual(f.bodies.find(([p]) => p === '/api/antigravity/signin/code'), ['/api/antigravity/signin/code', JSON.stringify({ code: '4/0AXlqoi78ZmW2ZEDHmXTxfTTbEqk1iq3YSD1LPLn9DJBTH8v-TZgGLs9n', id: 'a1b2c3d4e5f60718' })],
    'the code did not name the sign-in it is for (another tab\'s sign-in could take it)');
  await f.settle(() => f.ready());
  assert.match(f.view().text, /^Ready\./);
  assert.equal(f.view().button, '');
  assert.equal(f.view().stop, false, 'no Stop once it is ready');
  assert.equal(f.painted(), 1, 'the row must be repainted as connected');
});

/* #4082: the step hides on Ready; focus that was inside it (the paste box's Continue) must not fall to the page. */
function agyToReady(opts) {
  return agyFlow({
    '/api/antigravity/check': [{ installed: true, signedIn: false }],
    'POST /api/antigravity/signin': [{ ok: true, id: 'a1b2c3d4e5f60718', state: 'starting' }],
    'GET /api/antigravity/signin': [{ id: 'a1b2c3d4e5f60718', state: 'code', url: 'https://accounts.google.com/o/oauth2/auth?x=1' },
      { id: 'a1b2c3d4e5f60718', state: 'code', url: 'https://accounts.google.com/o/oauth2/auth?x=1' }, { id: 'a1b2c3d4e5f60718', state: 'done' }],
    '/api/antigravity/signin/code': [{ ok: true, state: 'checking' }],
  }, opts);
}
async function agyWalk(f, focusId) {
  const step = f.el('fr-gemini-sub-step');
  step.contains = (x) => !!x && typeof x.id === 'string' && x.id.startsWith('fr-gemini-sub-');
  await f.FR_AGY_SUB.start();   // installed, not signed in: Sign in with Google
  await f.FR_AGY_SUB.start();   // the hidden sign-in starts
  await f.settle(() => !f.el('fr-gemini-sub-paste-row').hidden);
  f.el('fr-gemini-sub-paste').value = '4/0AXlqoi78ZmW2ZEDHmXTxfTTbEqk1iq3YSD1LPLn9DJBTH8v-TZgGLs9n';
  if (focusId === 'body') f.focusBody(); else f.el(focusId).focus();
  await f.FR_AGY_SUB.sendCode();
  await f.settle(() => f.ready());
  for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));   // onReady awaits the repaint
}
test('#4082: on Ready, focus that was in the step lands on Gemini\'s connected box, not the page', async () => {
  const f = agyToReady();
  await agyWalk(f, 'fr-gemini-sub-paste-go');
  const box = f.el('fr-gemini-msg');
  assert.equal(f.active(), box, 'focus was left on a control in the hidden step: ' + (f.active() && f.active().id));
  assert.equal(box.attrs.tabindex, '-1', 'the box is not focusable');
  assert.match(box.textContent, /Gemini/, 'focus landed on an empty box (the repaint stand-in paints nothing here)');
});
test('#4082: focus already on the page (the step\'s Stop hid) also lands on the box; the step collapses first, keeping the box', async () => {
  const f = agyToReady();
  await agyWalk(f, 'body');
  assert.equal(f.active(), f.el('fr-gemini-msg'), 'focus stayed on the page');
  assert.deepEqual(f.collapses[0], ['google', true, 'body'], 'the finished step was not collapsed (keeping the box) before focus moved: ' + JSON.stringify(f.collapses));
  assert.equal(f.el('fr-gemini-sub-step').hidden, true);
});
for (const id of ['fr-alt', 'fr-gemini-connect']) {
  test(`#4082: focus on ${id} (hidden or disabled by Ready) also lands on the box`, async () => {
    const f = agyToReady();
    await agyWalk(f, id);
    assert.equal(f.active(), f.el('fr-gemini-msg'));
  });
}
test('#4082: Gemini focuses the box first, then writes the sentence (Grok\'s order)', async () => {
  const f = agyToReady();
  await agyWalk(f, 'fr-gemini-sub-paste-go');
  assert.notEqual(f.el('fr-gemini-msg').textAtFocus, 'Google Gemini (Google subscription) is ready.', 'the sentence was written before focus moved');
  assert.equal(f.el('fr-gemini-msg').textContent, 'Google Gemini (Google subscription) is ready.');
});
test('#4082: a failed repaint leaves Gemini\'s box saying the result, with focus on it', async () => {
  const f = agyToReady({ paintFails: true });
  await agyWalk(f, 'fr-gemini-sub-paste-go');
  assert.equal(f.active(), f.el('fr-gemini-msg'));
  assert.equal(f.el('fr-gemini-msg').textContent, 'Google Gemini (Google subscription) is ready.');
});
test('#4082: off the model step (first run moved on), focus is not moved, and Next is not offered', async () => {
  const f = agyToReady({ frStep: 6 });
  await agyWalk(f, 'fr-gemini-sub-paste-go');
  assert.equal(f.active(), f.el('fr-gemini-sub-paste-go'), 'focus was moved although first run is not on this step');
  assert.deepEqual(f.nexts, []);
});
test('#4082 CONTROL: on the model step, Ready offers Next (the harness reaches the real branch)', async () => {
  const f = agyToReady();
  await agyWalk(f, 'fr-gemini-sub-paste-go');
  assert.deepEqual(f.nexts, ['Next']);
});
test('#4082 CONTROL: a person who has moved on keeps their place', async () => {
  const f = agyToReady();
  await agyWalk(f, 'fr-grok-connect');
  assert.equal(f.active(), f.el('fr-grok-connect'), 'focus was taken from outside the step');
});

test('#3998: Settings ends a signed-in Gemini subscription on the gold connected box, like GPT and Grok', async () => {
  const f = agyFlow({ '/api/antigravity/check': [{ installed: true, signedIn: true }] });
  await f.ACCT_AGY_SUB.start();
  assert.equal(f.successes.length, 1, 'no success shown');
  /* kosmos#9809 (Josh, 12-03: he was never asked for an account and took that for a failure): a yes on the row's
     first check means the computer was signed in before he pressed anything, and the box says so. */
  assert.equal(f.successes[0][1], 'BOX:Gemini is connected|This computer was already signed in to Antigravity, so Google did not ask you to sign in. Antigravity answered Kosmos just now, so it is working. To use another Google account, close this and press Use a different account on its row.');
  // With the address the board's row names, it says which account.
  const named = agyFlow({ '/api/antigravity/check': [{ installed: true, signedIn: true }] }, { accounts: [{ authMode: 'subscription', email: 'other@example.com' }, { authMode: 'antigravity', email: 'someone@example.com' }] });
  await named.ACCT_AGY_SUB.start();
  assert.equal(named.successes[0][1], 'BOX:Gemini is connected|This computer was already signed in to Antigravity as someone@example.com, so Google did not ask you to sign in. Antigravity answered Kosmos just now, so it is working. To use another Google account, close this and press Use a different account on its row.');
  // CONTROL: a yes that took a second check (the person did something in between) is not "already".
  const later = agyFlow({ '/api/antigravity/check': [{ installed: true, signedIn: null, because: 'may need signing in' }, { installed: true, signedIn: true }] }, { accounts: [{ authMode: 'antigravity', email: 'someone@example.com' }] });
  await later.ACCT_AGY_SUB.start();
  assert.equal(later.successes.length, 0, 'CONTROL: the first check did not say yes');
  later.ACCT_AGY_SUB.next = 'check';
  await later.ACCT_AGY_SUB.start();
  assert.equal(later.successes[0][1], 'BOX:Gemini is connected|Signed in as someone@example.com, through Antigravity on this computer. Antigravity answered Kosmos just now, so it is working.');
  // kosmos#9796: the card is not a dead end; it offers the agent this sign-in was for.
  assert.equal(f.successes[0][2] && f.successes[0][2].label, 'Make a Gemini agent');
  assert.equal(typeof f.successes[0][2].go, 'function');
});

test('kosmos#9796: the check after a sign-in says what it is and how long it can take, and shows it is moving', async () => {
  const f = agyFlow({ '/api/antigravity/check': [{ installed: true, signedIn: true }] });
  const spin = f.el('fr-gemini-sub-spin');
  // The step's own say: a step Kosmos is working through turns the progress mark on, any other line turns it off.
  f.FR_AGY_SUB.say('working', '', false, false, true);
  assert.equal(spin.hidden, false, 'a busy step shows no progress');
  f.FR_AGY_SUB.say('Paste the code', '', false);
  assert.equal(spin.hidden, true, 'a step waiting on the person still shows progress');
  assert.doesNotMatch(PAGE, /Checking Antigravity on this computer…|Checking with Antigravity…/, 'the old bare "Checking" words are still on the page');
  // And a whole sign-in that ends ready leaves no progress mark turning.
  f.FR_AGY_SUB.say('working', '', false, false, true);
  await f.FR_AGY_SUB.start();
  assert.equal(spin.hidden, true, 'the progress mark is still turning after the step is ready');
  // Both places the step is drawn carry the mark.
  for (const id of ['acct-gemini-sub-spin', 'fr-gemini-sub-spin']) assert.match(PAGE, new RegExp('<p class="dhint" id="' + id + '" hidden[^>]*><span class="spin spin-sweep"'));
});

test('kosmos#9796: the FIRST check does not claim to confirm a sign-in (none has happened yet); it says what it is looking for', async () => {
  const f = agyFlow({ '/api/antigravity/check': [{ installed: false, signedIn: false }] });
  const said = [];
  const realSay = f.FR_AGY_SUB.say;
  f.FR_AGY_SUB.say = function (text, button, about, done, busy) { said.push([text, !!busy]); return realSay.call(this, text, button, about, done, busy); };
  await f.FR_AGY_SUB.start();
  assert.deepEqual(said[0], ['Checking whether Antigravity is installed and signed in on this computer. This can take up to a minute, and there is nothing to do until it answers.', true]);
  assert.ok(!said.some(([t]) => /^Confirming the sign-in/.test(t)), 'a check before any sign-in said it was confirming one');
  assert.equal(f.el('fr-gemini-sub-spin').hidden, true, 'the progress mark is still turning on a step that waits for the person');
});

test('kosmos#9796: while Antigravity confirms a finished sign-in, the step says what the check is and how long, with the progress mark', async () => {
  const f = agyFlow({
    '/api/antigravity/check': [{ installed: true, signedIn: null }],
    'POST /api/antigravity/signin': [{ ok: true, id: 'feedc0de00000002' }],
    'GET /api/antigravity/signin': [{ id: 'feedc0de00000002', state: 'checking' }],
    '/api/antigravity/signin/stop': [{ ok: true }],
  });
  await f.FR_AGY_SUB.start();          // the first check: installed, not confirmed, so the button is Sign in with Google
  await f.FR_AGY_SUB.start();          // the press: the sign-in starts and is followed
  await f.settle(() => /^Confirming the sign-in/.test(f.view().text));
  assert.equal(f.view().text, 'Confirming the sign-in: Kosmos is asking Antigravity one short question. This can take up to a minute, and there is nothing to do until it answers.');
  assert.equal(f.el('fr-gemini-sub-spin').hidden, false, 'the confirming step shows no progress');
  assert.equal(f.view().stop, true, 'Stop is offered while it confirms');
  // Leaving the step leaves no progress mark behind for a later error line to sit beside.
  f.FR_AGY_SUB.leave();
  assert.equal(f.el('fr-gemini-sub-spin').hidden, true, 'a left step still shows progress');
});

test('#3998: a failed or stuck hidden sign-in says why, offers the window only when stuck, and leaving stops it', async () => {
  const f = agyFlow({
    '/api/antigravity/check': [{ installed: true, signedIn: null }],
    'POST /api/antigravity/signin': [{ ok: true, id: 'feedc0de00000001' }],
    'GET /api/antigravity/signin': [{ id: 'feedc0de00000001', state: 'stuck', because: 'Kosmos could not find the Done button on Antigravity\'s terms' }],
    '/api/antigravity/signin/stop': [{ ok: true }],
  });
  await f.FR_AGY_SUB.start();
  assert.equal(f.view().button, 'Sign in with Google');
  await f.FR_AGY_SUB.start();
  await f.settle(() => !f.el('fr-gemini-sub-show-row').hidden);
  f.FR_AGY_SUB.leave();   // first, so a failed assertion below never leaves the follow loop running
  assert.match(f.view().text, /^Kosmos could not find the Done button on Antigravity's terms\. Show the sign-in window/);
  assert.ok(f.posts.includes('/api/antigravity/signin/stop'), 'leaving the step left the hidden sign-in running');
  assert.deepEqual(f.bodies.find(([p]) => p === '/api/antigravity/signin/stop'), ['/api/antigravity/signin/stop', JSON.stringify({ id: 'feedc0de00000001' })],
    'Stop did not name its own sign-in, so it could end another tab\'s');
  const g = agyFlow({ '/api/antigravity/check': [{ installed: true, signedIn: null }], 'POST /api/antigravity/signin': [{ ok: true }],
    'GET /api/antigravity/signin': [{ state: 'failed', because: 'Antigravity closed before the sign-in finished' }] });
  await g.FR_AGY_SUB.start(); await g.FR_AGY_SUB.start();
  await g.settle(() => /closed before/.test(g.view().text));
  assert.match(g.view().text, /^Antigravity closed before the sign-in finished/);
  assert.equal(g.view().button, 'Sign in with Google', 'a failed sign-in offers it again');
  assert.equal(g.el('fr-gemini-sub-show-row').hidden, true);
});

test('#3568: Stop partway: the late answer writes nothing and a new press starts clean', async () => {
  let release;
  const f = agyFlow({ '/api/antigravity/check': [{ installed: false, signedIn: false }] });
  const pending = new Promise((r) => { release = r; });
  const g = agyFlow({ '/api/antigravity/check': [{ installed: true, signedIn: true }] });
  // Drive g with a check that answers only after Stop.
  const at = g.FR_AGY_SUB;
  const origPost = at.post.bind(at);
  at.post = async (p) => { await pending; return origPost(p); };
  const run = at.start();
  at.leave();                     // Stop
  release();
  await run;
  assert.notEqual(g.view().text.slice(0, 6), 'Ready.', 'a stopped check wrote into the closed step');
  assert.equal(g.ready(), false);
  // CONTROL: the ordinary flow still reaches its first answer.
  await f.FR_AGY_SUB.start();
  assert.match(f.view().text, /not on this computer yet/);
});

test('#3568: where it is not offered (not a Mac, or switched off) the step says so and offers nothing to press', async () => {
  const f = agyFlow({ '/api/antigravity/check': [{ installed: false, signedIn: false, offered: false }] });
  await f.FR_AGY_SUB.start();
  assert.match(f.view().text, /not available on this computer\. Press Stop this sign-in to use an API key instead/);
  assert.equal(f.view().button, '');
  assert.equal(f.offered(), false);
});

test('#3568: one predicate says which providers pick their own model (review round 4: three sites were missed one by one)', () => {
  const r = PAGE.indexOf('const ACCT_KEYED_ROUTE');
  // eslint-disable-next-line no-new-func
  const f = new Function(PAGE.slice(r, PAGE.indexOf('\n', r)) + '\n' + grab('function keyOnlyProvider(') + '\n'
    + grab('function vendorPicksModel(') + '\nreturn vendorPicksModel;')();
  for (const p of ['google', 'xai', 'antigravity', 'meta', 'alibaba']) assert.equal(f(p), true, p);   // meta: #3939 3c-3b; alibaba: #5977, the Qwen account names the model
  for (const p of ['anthropic', 'openai', '']) assert.equal(f(p), false, 'CONTROL ' + p);
  // No site still spells the pair by hand: the only copy is the helper's own body.
  assert.equal((PAGE.match(/keyOnlyProvider\([^)]*\) \|\| [a-zA-Z.]+ === 'antigravity'/g) || []).length, 1);
  // The saved create pick restores for Gemini by subscription while it is offered and installed.
  assert.match(PAGE, /\|\| \(pref\.provider === 'antigravity' && AGY_OFFERED !== false && AGY_INSTALLED === true\)/);
  // The create form's recovery and the switch's pre-refusal cover it, with its own words.
  // #3939 3c-3b: the recovery is one function now (createPickGone), shared with the Meta Muse read.
  assert.match(PAGE, /if \(!\(cur && cur\.disabled && vendorPicksModel\(cur\.value\)\)\) return;/);
  assert.match(PAGE, /if \(vendorPicksModel\(want\) && wantOpt && wantOpt\.disabled\)/);
  assert.equal((PAGE.match(/Gemini \(Google subscription\) is not set up on this computer/g) || []).length, 2);
});

test('#3568: agyAsk returns the read it starts, so the Gemini row waits for "offered?" before its choice (review round 6)', async () => {
  let release;
  const held = new Promise((r) => { release = r; });
  // eslint-disable-next-line no-new-func
  const f = new Function('document', 'fetch', 'CURRENT', 'providerOf', `
    let AGY_INSTALLED = null; let AGY_OFFERED = null; let AGY_ASKING = null;
    function paintAgyOption() {}
    ${grab('function agyAsk(')}
    return { agyAsk, offered: () => AGY_OFFERED };
  `)({ getElementById: () => null }, () => held.then(() => ({ ok: true, json: async () => ({ installed: false, enabled: true, supported: false }) })), null, () => '');
  const p = f.agyAsk();
  assert.ok(p && typeof p.then === 'function', 'agyAsk must return the promise of the read it started');
  let settled = false;
  p.then(() => { settled = true; });
  await Promise.resolve(); await Promise.resolve();
  assert.equal(settled, false, 'the await ended before the read did');
  release();
  await p;
  assert.equal(f.offered(), false, 'after the wait, "not offered" is known');
});

test('#3568: an Antigravity agent\'s page says there is no account to move it to, never a key or a Settings path (review round 7)', async () => {
  const els = { 'd-account': { innerHTML: 'x', disabled: false }, 'd-account-go': { disabled: false }, 'd-account-msg': { textContent: '' } };
  let fetched = 0;
  // eslint-disable-next-line no-new-func
  const paint = new Function('document', 'fetch', 'ACCOUNTS', 'ACCOUNTS_UNREADABLE', `
    ${grab('async function paintAccountPicker(')}
    return paintAccountPicker;
  `)({ getElementById: (id) => els[id] }, () => { fetched += 1; return new Promise(() => {}); }, [], false);
  await paint(require('./test-support/fleet').agent('gem', { runner: 'antigravity' }));   // a real card, not a hand-built one
  assert.equal(els['d-account-msg'].textContent, 'It runs on your Google subscription through Antigravity, so there is no account to move it to.');
  assert.equal(els['d-account'].disabled, true);
  assert.equal(els['d-account-go'].disabled, true);
  assert.equal(fetched, 0, 'it must not read accounts for an agent that has none');
});

test('#3568: an install whose answer never came says it may still be installing, not that it failed (review round 7)', async () => {
  const f = agyFlow({ '/api/antigravity/check': [{ installed: false, signedIn: false }], '/api/antigravity/install': ['throw'] });
  await f.FR_AGY_SUB.start();
  await f.FR_AGY_SUB.start();   // Install, whose request drops
  assert.match(f.view().text, /may still be installing/);
  assert.doesNotMatch(f.view().text, /could not install/);
  assert.equal(f.view().button, 'Check again');
});

test('#3568: a saved Gemini-by-subscription create pick waits for the installed read before it is judged (review round 8)', () => {
  const at = PAGE.indexOf('      const pref = readCreatePrefs();');
  const next = PAGE.slice(at, at + 900);
  /* kosmos#8051 item 2: a reopened form (stale gen) still returns, and a provider picked during the read still wins,
     now after putting a kept form's account and model back (createKeptRestore never sets the provider). */
  assert.match(next, /if \(pref && pref\.provider === 'antigravity'\) \{\s*await agyAsk\(\);[\s\S]{0,160}if \(gen !== EXTRAS_GEN\) return;[\s\S]{0,400}if \(CREATE_PROVIDER_TOUCHED\) \{ if \(kept\) createKeptRestore\(kept\); return; \}/);
  assert.ok(PAGE.lastIndexOf('async function loadCreateExtras', at) > PAGE.lastIndexOf('\nfunction ', at), 'the restore must sit inside the async loadCreateExtras');
});

test('#3998: a sign-in another tab started since is not this step\'s to follow', async () => {
  const f = agyFlow({
    '/api/antigravity/check': [{ installed: true, signedIn: null }],
    'POST /api/antigravity/signin': [{ ok: true, id: 'aaaaaaaaaaaaaaaa' }],
    'GET /api/antigravity/signin': [{ id: 'bbbbbbbbbbbbbbbb', state: 'code', url: 'https://accounts.google.com/o/oauth2/auth?x=2' }],
  });
  await f.FR_AGY_SUB.start(); await f.FR_AGY_SUB.start();
  await f.settle(() => /somewhere else/.test(f.view().text));
  assert.match(f.view().text, /^A sign-in started somewhere else, so this one stopped\./);
  assert.equal(f.el('fr-gemini-sub-paste-row').hidden, true, 'this step offered to paste a code into another tab\'s sign-in');
  assert.equal(f.view().button, 'Sign in with Google');
});

test('#3998 round 4: leaving while the sign-in is still starting stops the sign-in that press began', async () => {
  const f = agyFlow({
    '/api/antigravity/check': [{ installed: true, signedIn: null }],
    'POST /api/antigravity/signin': [{ ok: true, id: 'c0ffee0000000001' }],
    '/api/antigravity/signin/stop': [{ ok: true }],
  });
  await f.FR_AGY_SUB.start();   // Check: not signed in, offers Sign in with Google
  const pending = f.FR_AGY_SUB.start();   // the start request is in flight...
  f.FR_AGY_SUB.leave();          // ...and the person closes the step
  await pending;
  await f.settle(() => f.posts.includes('/api/antigravity/signin/stop'));
  assert.deepEqual(f.bodies.find(([p]) => p === '/api/antigravity/signin/stop'), ['/api/antigravity/signin/stop', JSON.stringify({ id: 'c0ffee0000000001' })],
    'the sign-in started as the step closed kept running out of sight');
});

test('#3998 round 4: the status line is rewritten only when its words change (a live region re-reads every write)', () => {
  const at = PAGE.indexOf('function agySubDriver(');
  const src = PAGE.slice(at, PAGE.indexOf('\n}', at));
  assert.match(src, /if \(code\.textContent !== text\) code\.textContent = text;/);
});

test('#3998 round 5: a code that came back refused puts the cursor in the paste box again', async () => {
  const f = agyFlow({
    '/api/antigravity/check': [{ installed: true, signedIn: null }],
    'POST /api/antigravity/signin': [{ ok: true, id: 'abad1dea00000001' }],
    'GET /api/antigravity/signin': [{ id: 'abad1dea00000001', state: 'code', url: 'https://accounts.google.com/o/oauth2/auth?x=1' },
      { id: 'abad1dea00000001', state: 'checking' },
      { id: 'abad1dea00000001', state: 'code', url: 'https://accounts.google.com/o/oauth2/auth?x=1', because: 'Antigravity did not take that code. Copy the newest code from Google\'s page and paste it again.' }],
  });
  await f.FR_AGY_SUB.start(); await f.FR_AGY_SUB.start();
  await f.settle(() => !f.el('fr-gemini-sub-paste-row').hidden);
  const box = f.el('fr-gemini-sub-paste');
  let focuses = 0; box.focus = () => { focuses += 1; };
  await f.settle(() => /did not take that code/.test(f.view().text), 400);
  f.FR_AGY_SUB.leave();
  assert.match(f.view().text, /did not take that code/, 'CONTROL: the refusal was shown');
  assert.ok(focuses >= 1, 'the cursor was left where it was after the code came back refused');
});

test('#3998 round 6: the paste box is focused once, not on every poll (Tab must be able to leave it)', async () => {
  const code = { id: 'f0cus0000000001', state: 'code', url: 'https://accounts.google.com/o/oauth2/auth?x=1' };
  const f = agyFlow({
    '/api/antigravity/check': [{ installed: true, signedIn: null }],
    'POST /api/antigravity/signin': [{ ok: true, id: 'f0cus0000000001' }],
    'GET /api/antigravity/signin': [code, code, code, code, code, code],
  });
  let focuses = 0;
  f.el('fr-gemini-sub-paste').focus = () => { focuses += 1; };
  await f.FR_AGY_SUB.start(); await f.FR_AGY_SUB.start();
  await f.settle(() => f.posts.filter((p) => p === '/api/antigravity/signin').length >= 6, 600);
  f.FR_AGY_SUB.leave();
  assert.ok(f.posts.filter((p) => p === '/api/antigravity/signin').length >= 5, 'CONTROL: several polls ran');
  assert.equal(focuses, 1, 'the box took focus back ' + focuses + ' times');
});

test('#3998 round 6: why a pasted code was refused stays on screen until the person types again', async () => {
  const code = { id: 'c0de00000000001', state: 'code', url: 'https://accounts.google.com/o/oauth2/auth?x=1' };
  const f = agyFlow({
    '/api/antigravity/check': [{ installed: true, signedIn: null }],
    'POST /api/antigravity/signin': [{ ok: true, id: 'c0de00000000001' }],
    'GET /api/antigravity/signin': [code, code, code, code],
    '/api/antigravity/signin/code': [{ ok: false, error: 'that does not look like the code from Google\'s page' }],
  });
  await f.FR_AGY_SUB.start(); await f.FR_AGY_SUB.start();
  await f.settle(() => !f.el('fr-gemini-sub-paste-row').hidden);
  f.el('fr-gemini-sub-paste').value = 'nope';
  await f.FR_AGY_SUB.sendCode();
  const polls = f.posts.length;
  await f.settle(() => f.posts.length >= polls + 2, 400);
  const text = f.view().text;
  f.FR_AGY_SUB.leave();
  assert.match(text, /^That does not look like the code/, 'the next poll wrote over the refusal: ' + text);
});

test('#3998 round 6: once the window is shown, the panel says to finish there and offers no second window', async () => {
  const f = agyFlow({
    '/api/antigravity/check': [{ installed: true, signedIn: null }],
    'POST /api/antigravity/signin': [{ ok: true, id: '5h0wn0000000001' }],
    'GET /api/antigravity/signin': [{ id: '5h0wn0000000001', state: 'stuck', shown: true, because: 'x' }],
  });
  await f.FR_AGY_SUB.start(); await f.FR_AGY_SUB.start();
  await f.settle(() => /window is open/.test(f.view().text));
  f.FR_AGY_SUB.leave();
  assert.match(f.view().text, /^The sign-in window is open\. Finish it there/);
  assert.equal(f.el('fr-gemini-sub-show-row').hidden, true, 'a second Show would open another window');
});

test('#3998 round 8: hiding the paste row with focus in it moves focus to Stop, not behind the dialog', () => {
  const f = agyFlow({ '/api/antigravity/check': [{ installed: true, signedIn: null }] });
  const row = f.el('fr-gemini-sub-paste-row');
  const box = f.el('fr-gemini-sub-paste');
  row.hidden = false; row.contains = (x) => x === box;
  f.el('fr-gemini-sub-cancel-row').hidden = false;
  let moved = null;
  f.el('fr-gemini-sub-cancel').focus = () => { moved = 'cancel'; };
  box.focus();   // the flow's own document now has focus in the paste box
  f.FR_AGY_SUB.rows(false, false);
  assert.equal(row.hidden, true);
  assert.equal(moved, 'cancel', 'focus was left in a hidden row');
});

test('#3998 round 11: Sign in again waits for the availability read, and refuses where the subscription is not offered', async () => {
  const at = PAGE.indexOf('async function acctGeminiSignInAgain(');
  assert.notEqual(at, -1);
  const src = PAGE.slice(at, PAGE.indexOf('\n}\n', at) + 2);
  const run = async (offered, askAnswers, dialogOpen = true) => {
    const els = { 'acct-add-modal': { hidden: !dialogOpen } };
    const el = (id) => (els[id] || (els[id] = { id, hidden: true, textContent: '', attrs: {}, setAttribute(k, v) { this.attrs[k] = v; }, hasAttribute(k) { return k in this.attrs; }, focus() {} }));
    const state = { AGY_OFFERED: null, started: 0 };
    const sub = { next: 'check', start: () => { state.started += 1; } };
    // eslint-disable-next-line no-new-func
    const fn = new Function('document', 'openAcctAdd', 'acctPick', 'agyAsk', 'ACCT_AGY_SUB', 'setTimeout', 'state',
      'let AGY_OFFERED = null;\n' + src.replace(/AGY_OFFERED/g, 'state.AGY_OFFERED') + '\nreturn acctGeminiSignInAgain();');
    await fn({ getElementById: el }, () => {}, () => {}, () => (askAnswers ? Promise.resolve().then(() => { state.AGY_OFFERED = offered; }) : new Promise(() => {})),
      sub, (f) => setImmediate(f), state);
    return { state, els };
  };
  const yes = await run(true, true);
  assert.equal(yes.state.started, 1, 'an offered subscription was not signed in again');
  const no = await run(false, true);
  assert.equal(no.state.started, 0, 'Sign in again started where the subscription is not offered');
  assert.match(no.els['acct-gemini-sub-code'].textContent, /not available on this computer/);
  const silent = await run(null, false);
  assert.equal(silent.state.started, 0, 'Sign in again started before the availability read answered');
  const closed = await run(true, true, false);
  assert.equal(closed.state.started, 0, 'Sign in again started a hidden sign-in after the dialog was closed (round 12)');
});

test('#3998 round 26: leaving the step does not stop a sign-in whose window the person has open', async () => {
  const f = agyFlow({
    '/api/antigravity/check': [{ installed: true, signedIn: null }],
    'POST /api/antigravity/signin': [{ ok: true, id: 'feedc0de00000002' }],
    'GET /api/antigravity/signin': [{ id: 'feedc0de00000002', state: 'stuck', shown: true, because: 'x' }],
    '/api/antigravity/signin/stop': [{ ok: true }],
  });
  await f.FR_AGY_SUB.start();
  await f.FR_AGY_SUB.start();
  await f.settle(() => /window is open/.test(f.view().text));
  f.FR_AGY_SUB.leave();
  assert.equal(f.posts.includes('/api/antigravity/signin/stop'), false, 'closing the dialog cut off the window the person is finishing it in');
});

test('#3998 round 28: Stop this sign-in stops it even with its window open', async () => {
  const f = agyFlow({
    '/api/antigravity/check': [{ installed: true, signedIn: null }],
    'POST /api/antigravity/signin': [{ ok: true, id: 'feedc0de00000003' }],
    'GET /api/antigravity/signin': [{ id: 'feedc0de00000003', state: 'stuck', shown: true, because: 'x' }],
    '/api/antigravity/signin/stop': [{ ok: true }],
  });
  await f.FR_AGY_SUB.start();
  await f.FR_AGY_SUB.start();
  await f.settle(() => /window is open/.test(f.view().text));
  f.FR_AGY_SUB.stop();
  assert.ok(f.posts.includes('/api/antigravity/signin/stop'), 'Stop this sign-in left the sign-in running because its window was open');
  const page = require('node:fs').readFileSync(require('node:path').join(__dirname, 'web', 'index.html'), 'utf8');
  assert.match(page, /getElementById\('fr-gemini-sub-cancel'\)[\s\S]{0,200}FR_AGY_SUB\.stop\(\)/, 'the first-run Stop button does not stop');
  assert.match(page, /getElementById\('acct-gemini-sub-cancel'\)[\s\S]{0,120}ACCT_AGY_SUB\.stop\(\)/, 'the Settings Stop button does not stop');
});

test('#4960: the terms are asked in Kosmos\'s panel: the links, the box as Antigravity has it, and the person\'s answer is sent', async () => {
  const TERMS_ST = { id: 'a1b2c3d4e5f60718', state: 'terms', step: 'terms', terms: { dataUse: true, termsUrl: 'https://antigravity.google/terms', privacyUrl: 'https://policies.google.com/privacy' } };
  const f = agyFlow({
    '/api/antigravity/check': [{ installed: true, signedIn: false }],
    'POST /api/antigravity/signin': [{ ok: true, id: 'a1b2c3d4e5f60718', state: 'starting' }],
    'GET /api/antigravity/signin': [TERMS_ST],
    '/api/antigravity/signin/agree': [{ ok: true, state: 'setup' }],
    '/api/antigravity/signin/stop': [{ ok: true }],
  });
  try {
    await f.FR_AGY_SUB.start();
    await f.FR_AGY_SUB.start();   // Sign in with Google
    await f.settle(() => !f.el('fr-gemini-sub-terms-row').hidden);
    assert.equal(f.el('fr-gemini-sub-terms-row').hidden, false, 'the terms were not shown to the person');
    assert.equal(f.view().text, 'Almost done. One last step from Google:', 'the status line repeats the row below it');
    assert.equal(f.el('fr-gemini-sub-terms-tos').attrs.href, 'https://antigravity.google/terms');
    assert.equal(f.el('fr-gemini-sub-terms-privacy').attrs.href, 'https://policies.google.com/privacy');
    assert.equal(f.el('fr-gemini-sub-terms-share').checked, true, 'the box did not start as Antigravity has it');
    assert.equal(f.active(), f.el('fr-gemini-sub-terms-intro'), 'focus did not go to the terms\' first words (on Agree, one Enter accepts them unread)');
    f.el('fr-gemini-sub-terms-share').checked = false;   // the person unticks it
    const before = f.posts.length;
    await f.settle(() => f.posts.length > before + 3);
    assert.equal(f.el('fr-gemini-sub-terms-share').checked, false, 'a poll ticked the box again over the person\'s answer');
    await f.el('fr-gemini-sub-terms-go').listeners.click();   // the button, as the person presses it
    assert.deepEqual(f.bodies.find(([p]) => p === '/api/antigravity/signin/agree'), ['/api/antigravity/signin/agree', JSON.stringify({ id: 'a1b2c3d4e5f60718', dataUse: false })],
      'the answer did not carry the person\'s choice, or the sign-in it is for');
    // round 2: the board still answers 'terms' to polls that left before the answer landed: the row stays hidden.
    const after = f.posts.length;
    await f.settle(() => f.posts.length > after + 3);
    assert.equal(f.el('fr-gemini-sub-terms-row').hidden, true, 'a late poll asked the terms again after the person answered');
    assert.doesNotMatch(PAGE, /Kosmos leaves Google's optional data sharing off/, 'the panel still says Kosmos leaves data sharing off (Antigravity ticks it; the person decides)');
  } finally { f.FR_AGY_SUB.leave(); }
});

test('#4960: both places that sign Gemini in carry the terms row', () => {
  for (const pre of ['acct-gemini-sub-', 'fr-gemini-sub-']) {
    for (const part of ['terms-row', 'terms-intro', 'terms-tos', 'terms-privacy', 'terms-share', 'terms-go']) assert.match(PAGE, new RegExp('id="' + pre + part + '"'), pre + part + ' is missing');
    assert.match(PAGE, new RegExp('<label[^>]*for="' + pre + 'terms-share"'), pre + 'terms-share has no label');
  }
});

test('#4960 round 3: a link Kosmos would not open is plain words, without "(opens in your browser)"', async () => {
  const f = agyFlow({
    '/api/antigravity/check': [{ installed: true, signedIn: false }],
    'POST /api/antigravity/signin': [{ ok: true, id: 'a1b2c3d4e5f60718', state: 'starting' }],
    'GET /api/antigravity/signin': [{ id: 'a1b2c3d4e5f60718', state: 'terms', terms: { dataUse: true, termsUrl: null, privacyUrl: 'https://policies.google.com/privacy' } }],
    '/api/antigravity/signin/stop': [{ ok: true }],
  });
  const vh = { hidden: false };
  f.el('fr-gemini-sub-terms-tos').attrs.href = '#';
  f.el('fr-gemini-sub-terms-tos').removeAttribute = function (k) { delete this.attrs[k]; };
  f.el('fr-gemini-sub-terms-tos').querySelector = () => vh;
  try {
    await f.FR_AGY_SUB.start();
    await f.FR_AGY_SUB.start();
    await f.settle(() => !f.el('fr-gemini-sub-terms-row').hidden);
    assert.equal('href' in f.el('fr-gemini-sub-terms-tos').attrs, false, 'a link Kosmos refused still has an address');
    assert.equal(vh.hidden, true, '"(opens in your browser)" stayed on words that open nothing');
    assert.equal(f.el('fr-gemini-sub-terms-privacy').attrs.href, 'https://policies.google.com/privacy', 'CONTROL: the accepted link is set');
  } finally { f.FR_AGY_SUB.leave(); }
});

/* kosmos#9809: Use a different account. Antigravity signs out the moment it is told to and asks nothing (measured
   12-03 on an isolated copy), so the page asks first and the step then starts at the switch address, once. */
test('kosmos#9809: a step told to switch starts at the switch address once, says it is signing out, and a later press is the plain sign-in', async () => {
  const f = agyFlow({
    'POST /api/antigravity/signin/switch': [{ ok: true, id: 'a1b2c3d4e5f60718', state: 'starting', switching: true }],
    'POST /api/antigravity/signin': [{ ok: true, id: 'b1b2c3d4e5f60718', state: 'starting' }],
    'GET /api/antigravity/signin': [{ id: 'a1b2c3d4e5f60718', state: 'signing-out', switching: true }, { id: 'a1b2c3d4e5f60718', state: 'signing-out', switching: true },
      { id: 'a1b2c3d4e5f60718', state: 'failed', because: 'the sign-in was not finished, so Kosmos stopped it' }],
  });
  const d = f.ACCT_AGY_SUB;
  d.next = 'open'; d.switching = true;
  const say = () => f.el('acct-gemini-sub-code').textContent;
  let sawSigningOut = false, spinWhileSigningOut = null;
  const started = d.start();
  await started;
  await f.settle(() => { if (/^Signing Antigravity out of its Google account/.test(say())) { sawSigningOut = true; spinWhileSigningOut = f.el('acct-gemini-sub-spin').hidden === false; } return /stopped it/.test(say()); });
  assert.deepEqual(f.posts.filter((x) => /signin(\/switch)?$/.test(x) && x !== '/api/antigravity/signin').concat(f.posts.filter((x) => x === '/api/antigravity/signin/switch').length), ['/api/antigravity/signin/switch', 1], 'the switch address was not asked exactly once');
  assert.equal(sawSigningOut, true, 'the step never said Antigravity was being signed out');
  assert.equal(spinWhileSigningOut, true, 'signing out showed no progress mark (there is nothing for the person to press)');
  assert.equal(f.el('acct-gemini-sub-paste-row').hidden, true, 'the code box showed while signing out');
  assert.equal(d.switching, false, 'the switch outlived its one start');
  // The next press from this step (Sign in with Google after a stop) is the plain sign-in: nothing is signed out twice.
  const before = f.posts.length;
  d.next = 'open';
  await d.start();
  const after = f.posts.slice(before).filter((x) => /\/api\/antigravity\/signin(\/switch)?$/.test(x));
  assert.ok(!f.posts.slice(before).includes('/api/antigravity/signin/switch'), 'a second press signed out again');
  assert.ok(after.includes('/api/antigravity/signin'), 'CONTROL: the second press started a plain sign-in');
  d.leave();
});

test('kosmos#9809 review 4: Sign in again on a signed-in Antigravity ends on the "already signed in" box; one that went through Google does not', async () => {
  const run = async (done) => {
    const f = agyFlow({
      'POST /api/antigravity/signin': [{ ok: true, id: 'a1b2c3d4e5f60718', state: 'starting' }],
      'GET /api/antigravity/signin': [{ id: 'a1b2c3d4e5f60718', state: 'starting' }, done],
    }, { accounts: [{ authMode: 'antigravity', email: 'someone@example.com' }] });
    const d = f.ACCT_AGY_SUB;
    d.next = 'open';
    await d.start();
    await f.settle(() => f.successes.length > 0);
    return f.successes[0][1];
  };
  assert.match(await run({ id: 'a1b2c3d4e5f60718', state: 'done', already: true }), /^BOX:Gemini is connected\|This computer was already signed in to Antigravity as someone@example\.com, so Google did not ask you to sign in\./);
  assert.match(await run({ id: 'a1b2c3d4e5f60718', state: 'done' }), /^BOX:Gemini is connected\|Signed in as someone@example\.com, through Antigravity on this computer\./, 'CONTROL: a sign-in that went through Google is not "already"');
});

test('kosmos#9809: leaving the step drops a switch that never started, and a plain step never asks the switch address', async () => {
  const f = agyFlow({ 'POST /api/antigravity/signin': [{ ok: true, id: 'b1b2c3d4e5f60718', state: 'starting' }], 'GET /api/antigravity/signin': [{ id: 'b1b2c3d4e5f60718', state: 'stopped' }] });
  const d = f.ACCT_AGY_SUB;
  d.switching = true;
  d.leave();
  assert.equal(d.switching, false, 'a closed dialog kept the switch for the next sign-in');
  d.next = 'open';
  await d.start();
  assert.ok(!f.posts.includes('/api/antigravity/signin/switch'), 'a plain sign-in signed Antigravity out');
  assert.ok(f.posts.includes('/api/antigravity/signin'), 'CONTROL: the plain sign-in started');
  d.leave();
});

test('kosmos#9809: Sign in again passes no switch; only Use a different account does', () => {
  assert.match(PAGE, /ACCT_AGY_SUB\.switching = switchAccount === true;/);
  assert.match(PAGE, /btn\.addEventListener\('click', \(\) => \{ acctGeminiSignInAgain\(\)\.catch/, 'Sign in again passes an argument now');
  assert.match(PAGE, /acctGeminiSignInAgain\(true\)\.catch/);
});

test('kosmos#9809: first run\'s Gemini box names the account the board\'s row names, and says where another account is chosen', () => {
  const at = PAGE.indexOf('function frAgyReadyDetail(account) {');
  assert.notEqual(at, -1);
  // eslint-disable-next-line no-new-func
  const lift = (onWindows) => new Function('agyOnWindows', PAGE.slice(at, PAGE.indexOf('const ACCT_AGY_SUB = agySubDriver(', at)) + '\nreturn { frAgyReadyDetail, agyConnectedDetail };')(() => onWindows);
  const detail = lift(false).frAgyReadyDetail;
  /* Review 3: Windows has no Use a different account, so neither box points at it there. */
  const win = lift(true);
  assert.equal(win.frAgyReadyDetail('someone@example.com'), 'This computer is signed in to Antigravity as someone@example.com.');
  assert.doesNotMatch(win.agyConnectedDetail('someone@example.com', true), /Use a different account|another Google account/, 'Windows is pointed at a button it does not draw');
  assert.match(win.agyConnectedDetail('someone@example.com', true), /already signed in to Antigravity as someone@example\.com/, 'CONTROL: the rest of the sentence is still said on Windows');
  assert.match(lift(false).agyConnectedDetail('someone@example.com', true), /press Use a different account on its row\.$/, 'CONTROL: elsewhere it does point at the row');
  assert.equal(detail('someone@example.com'), 'This computer is signed in to Antigravity as someone@example.com. To use another Google account, go to Settings, AI Models after setup.');
  assert.equal(detail(''), 'This computer is signed in to Antigravity with your Google account.', 'with no address readable it names none');
  // The box reads the address from the list the paint already holds: the subscription row's, never another row's.
  assert.match(PAGE, /const agyAs = \(list\.find\(\(x\) => x && x\.authMode === 'antigravity' && x\.email\) \|\| \{\}\)\.email \|\| '';\s*\n\s*line\.innerHTML = frCheckRow\(\{ state: 'ok', title: 'Google Gemini \(Google subscription\) is ready',\s*\n\s*detail: frAgyReadyDetail\(agyAs\) \}\);/);
});
