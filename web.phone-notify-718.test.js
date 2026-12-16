'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * #718: the Phone notifications control in the `<script id="push-client">`
 * block of web/index.html. The block only touches external boundaries
 * (navigator.serviceWorker, fetch, the DOM), so it is tested the way
 * web.post-receipt.test.js tests the app script: eval it with those stubbed.
 * The server half (/api/phone-notify, what leaves the Mac) is
 * server.phonenotify-718.test.js.
 *
 *   node --test web.phone-notify-718.test.js
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const PAGE = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');
const open = PAGE.indexOf('<script id="push-client">');
assert.ok(open > -1, 'the push-client script block is gone');
const bodyStart = PAGE.indexOf('>', open) + 1;
const BLOCK = PAGE.slice(bodyStart, PAGE.indexOf('</script>', bodyStart));
assert.ok(/window\.kosmosPhoneNotifyToggle/.test(BLOCK), 'the extracted block is not the phone-notify client');

const flush = () => new Promise((r) => setTimeout(r, 5));

function load(opts) {
  opts = opts || {};
  const calls = { fetch: [], registered: false };
  const mk = (extra) => Object.assign({ textContent: '', hidden: true, disabled: false, href: '#', setAttribute() {} }, extra);
  const clickable = (extra) => mk(Object.assign({ _click: null, addEventListener(ev, cb) { if (ev === 'click') this._click = cb; } }, extra));
  const KINDS = ['needsYou', 'replied', 'postedMention', 'ready', 'postedRoom'];   // #6254
  const elements = {
    'phone-notify-toggle': clickable({ disabled: true, textContent: 'Turn on' }),
    'phone-notify-msg': mk(),
    'phone-notify-step': mk(),
    'phone-notify': mk({ hidden: true }),
    'phone-notify-kinds': mk({ hidden: true }),   // #6254: the sub-switch container
  };
  for (const name of KINDS) elements['pn-kind-' + name] = clickable({ textContent: '' });   // #6254: one button per kind
  for (const name of KINDS) elements['pn-kind-err-' + name] = mk({ hidden: false });   // #6254 design read: one error line per row, always rendered
  // #6254: the per-kind defaults the server resolves (postedRoom off, the rest on).
  const DEFAULT_KINDS = { needsYou: true, replied: true, postedMention: true, ready: true, postedRoom: false };
  let state = Object.assign({ available: true, on: false, connected: true, kinds: Object.assign({}, DEFAULT_KINDS) }, opts.state);
  const navigator = opts.noSW ? {} : { serviceWorker: { register() { calls.registered = true; return Promise.resolve({}); } } };
  const win = Object.assign({ console: { warn() {} } }, opts.win);   // #6488: opts.win can bring a fake setTimeout
  const domHandlers = {};
  const document = {
    getElementById(id) { return elements[id]; },
    addEventListener(ev, cb) { domHandlers[ev] = cb; },
    readyState: 'loading',
  };
  const fetchStub = function (url, init) {
    const method = (init && init.method) || 'GET';
    calls.fetch.push({ url, method, body: init && init.body ? JSON.parse(init.body) : null });
    if (opts.fetchFails) return Promise.reject(new Error('offline'));
    if (opts.putFails && method === 'PUT') return Promise.reject(new Error('offline'));   // #6254 review 3: only the PUT fails
    if (opts.putHangs && method === 'PUT') return new Promise(() => {});   // #6254 review 4: a PUT that never answers
    if (method === 'PUT') {
      if (opts.putError && !(opts.putErrorOnce && calls.fetch.filter((c) => c.method === 'PUT').length > 1)) return Promise.resolve({ ok: false, status: 400, json: () => Promise.resolve({ error: opts.putError }) });
      const put = JSON.parse(init.body);
      if (typeof put.kind === 'string') {   // #6254: a sub-switch PUT { kind, on }
        state = Object.assign({}, state, { kinds: Object.assign({}, state.kinds, { [put.kind]: put.on }) });
      } else {
        state = Object.assign({}, state, { on: put.on });
      }
    }
    return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(state) });
  };
  // eslint-disable-next-line no-new-func
  new Function('navigator', 'window', 'document', 'fetch', BLOCK)(navigator, win, document, fetchStub);
  const e = elements;
  return { win, calls, domHandlers, section: e['phone-notify'], btn: e['phone-notify-toggle'], msg: e['phone-notify-msg'], step: e['phone-notify-step'],
    kindsBox: e['phone-notify-kinds'], kindBtn: (name) => e['pn-kind-' + name], kindErr: (name) => e['pn-kind-err-' + name], state: () => state, setState: (st) => { state = Object.assign({}, state, st); } };   // #6254
}

test('load, off and connected: Turn on, no phone step shown, worker registered', async () => {
  const h = load();
  h.domHandlers.DOMContentLoaded(); await flush();
  assert.equal(h.btn.disabled, false);
  assert.equal(h.btn.textContent, 'Turn on');
  assert.equal(h.step.hidden, true);
  assert.equal(h.calls.registered, true);
  assert.deepEqual(h.calls.fetch.map((c) => c.method + ' ' + c.url), ['GET /api/phone-notify']);
});

test('not connected to Kosmos+: the button stays disabled and says why', async () => {
  const h = load({ state: { connected: false } });
  h.domHandlers.DOMContentLoaded(); await flush();
  assert.equal(h.btn.disabled, true);
  assert.match(h.msg.textContent, /turns on by itself once Kosmos\+ is on for this computer/);   // #6488
  assert.equal(await h.win.kosmosPhoneNotifyToggle(), false);
  assert.equal(h.calls.fetch.filter((c) => c.method === 'PUT').length, 0, 'a PUT went out for a Mac that is not connected');
});

test('#6488: while waiting to turn on by itself, Settings looks again (30 s, and when the page is shown)', async () => {
  const timers = [];
  const win = { setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; }, clearTimeout: () => {} };
  const h = load({ state: { connected: true, on: false }, win });
  h.domHandlers.DOMContentLoaded(); await flush();
  assert.equal(timers.length, 1, 'no second look scheduled while it waits to turn on');
  assert.equal(timers[0].ms, 30000);
  const gets = () => h.calls.fetch.filter((c) => c.method === 'GET').length;
  const before = gets();
  timers[0].fn(); await flush();
  assert.equal(gets(), before + 1, 'the second look did not fetch the setting');
  h.domHandlers.visibilitychange(); await flush();
  assert.equal(gets(), before + 2, 'coming back to the page did not look again');
  // A failed read (the board restarting) keeps looking, so the section comes back by itself.
  const tf = [];
  const hf = load({ fetchFails: true, win: { setTimeout: (fn, ms) => { tf.push(ms); return 1; }, clearTimeout: () => {} } });
  hf.domHandlers.DOMContentLoaded(); await flush();
  assert.deepEqual(tf, [30000], 'a failed read stopped the second looks');
  // Kosmos+ not on here: still looks, less often (connecting in this page turns it on with no press here).
  const tn = [];
  const hn = load({ state: { connected: false, on: false }, win: { setTimeout: (fn, ms) => { tn.push(ms); return 1; }, clearTimeout: () => {} } });
  hn.domHandlers.DOMContentLoaded(); await flush();
  assert.deepEqual(tn, [120000], 'not connected did not look again every 2 minutes');
  // On, or off by the person's choice: nothing to wait for, so no timer.
  for (const state of [{ connected: true, on: true }, { connected: true, on: false, offByChoice: true }]) {
    const t2 = [];
    const h2 = load({ state, win: { setTimeout: (fn, ms) => { t2.push(ms); return 1; }, clearTimeout: () => {} } });
    h2.domHandlers.DOMContentLoaded(); await flush();
    assert.deepEqual(t2, [], 'a look was scheduled with nothing to wait for: ' + JSON.stringify(state));
  }
});

test('#6488: the Settings words follow whether the off was the person\'s choice', async () => {
  for (const [state, want] of [
    [{ connected: false, offByChoice: true }, /^Off\. You can turn it on once Kosmos\+ is on for this computer\.$/],
    [{ connected: true, on: false, offByChoice: false }, /^Not on yet\. It turns on by itself, or press Turn on now\.$/],
    [{ connected: true, on: false, offByChoice: true }, /^Off\. Press Turn on to turn it on\.$/],
    [{ connected: true, on: true }, /^On for this computer\.$/],
    [{ connected: true, on: false, defaultBecause: 'Kosmos+ could not be reached just now. Try again in a minute.' }, /^Not on yet\. Kosmos\+ could not be reached just now\. Try again in a minute\.$/],
  ]) {
    const h = load({ state });
    h.domHandlers.DOMContentLoaded(); await flush();
    assert.match(h.msg.textContent, want, JSON.stringify(state));
  }
});

test('turning on PUTs on:true, then shows Turn off and the phone-app step', async () => {
  const h = load();
  h.domHandlers.DOMContentLoaded(); await flush();
  h.btn._click(); await flush();
  const put = h.calls.fetch.find((c) => c.method === 'PUT');
  assert.deepEqual(put.body, { on: true });
  assert.equal(h.btn.textContent, 'Turn off');
  assert.equal(h.step.hidden, false);
});

test('turning off from on PUTs on:false and hides the phone step', async () => {
  const h = load({ state: { on: true } });
  h.domHandlers.DOMContentLoaded(); await flush();
  assert.equal(h.step.hidden, false);
  await h.win.kosmosPhoneNotifyToggle();
  assert.deepEqual(h.calls.fetch.find((c) => c.method === 'PUT').body, { on: false });
  assert.equal(h.btn.textContent, 'Turn on');
  assert.equal(h.step.hidden, true);
});

test('a refused PUT shows the board\'s words and stays retryable', async () => {
  const h = load({ putError: 'Kosmos+ did not answer: down' });
  h.domHandlers.DOMContentLoaded(); await flush();
  assert.equal(await h.win.kosmosPhoneNotifyToggle(), false);
  assert.equal(h.msg.textContent, 'Kosmos+ did not answer: down');
  assert.equal(h.btn.disabled, false);
  assert.equal(h.btn.textContent, 'Turn on');
});

test('a second toggle while one is in flight is a no-op', async () => {
  const h = load();
  h.domHandlers.DOMContentLoaded(); await flush();
  const a = h.win.kosmosPhoneNotifyToggle();
  const b = h.win.kosmosPhoneNotifyToggle();
  await Promise.all([a, b]);
  assert.equal(h.calls.fetch.filter((c) => c.method === 'PUT').length, 1);
});

test('an unreadable setting disables the control and says so', async () => {
  const h = load({ fetchFails: true });
  h.domHandlers.DOMContentLoaded(); await flush();
  assert.equal(h.btn.disabled, true);
  assert.match(h.msg.textContent, /could not be read/);
});

test('on but no longer connected: says nothing is sent, and can still be turned off', async () => {
  const h = load({ state: { on: true, connected: false } });
  h.domHandlers.DOMContentLoaded(); await flush();
  assert.equal(h.btn.disabled, false);
  assert.equal(h.btn.textContent, 'Turn off');
  assert.match(h.msg.textContent, /not connected to Kosmos\+, so nothing is sent/);
  await h.win.kosmosPhoneNotifyToggle();
  assert.deepEqual(h.calls.fetch.find((c) => c.method === 'PUT').body, { on: false });
});

test('ship gate closed: the section stays hidden and nothing can be turned on', async () => {
  const h = load({ state: { available: false } });
  h.domHandlers.DOMContentLoaded(); await flush();
  assert.equal(h.section.hidden, true, 'the section showed while phone notifications are not available');
  assert.equal(await h.win.kosmosPhoneNotifyToggle(), false);
  assert.equal(h.calls.fetch.filter((c) => c.method === 'PUT').length, 0);
});

test('ship gate open: the section shows (the control for the closed arm)', async () => {
  const h = load();
  h.domHandlers.DOMContentLoaded(); await flush();
  assert.equal(h.section.hidden, false);
});

/* #6254: the per-kind sub-switches under the master. */
test('#6254: the sub-switches are hidden while off, shown and painted from kinds when on', async () => {
  const off = load();
  off.domHandlers.DOMContentLoaded(); await flush();
  assert.equal(off.kindsBox.hidden, true, 'the sub-switches showed while phone notifications are off');

  const on = load({ state: { on: true } });
  on.domHandlers.DOMContentLoaded(); await flush();
  assert.equal(on.kindsBox.hidden, false, 'the sub-switches stayed hidden with the master on');
  assert.equal(on.kindBtn('needsYou').textContent, 'On', 'needsYou defaults on');
  assert.equal(on.kindBtn('ready').textContent, 'On', 'ready defaults on');
  assert.equal(on.kindBtn('postedRoom').textContent, 'Off', 'postedRoom defaults off');
  // #6254 design read (Mona Lisa): a switch that is on is the filled gold one, an off one the outline, so the
  // word is read as its state, never as the action to press.
  assert.equal(on.kindBtn('needsYou').className, 'btn uprime', 'an on switch is not painted as the filled one');
  assert.equal(on.kindBtn('postedRoom').className, 'btn', 'an off switch is painted as the filled one');
});

test('#6254: clicking a sub-switch PUTs { kind, on } and repaints from the answer', async () => {
  const h = load({ state: { on: true } });
  h.domHandlers.DOMContentLoaded(); await flush();
  assert.equal(h.kindBtn('postedRoom').textContent, 'Off');
  h.kindBtn('postedRoom')._click(); await flush();
  const put = h.calls.fetch.find((c) => c.method === 'PUT');
  assert.deepEqual(put.body, { kind: 'postedRoom', on: true }, 'the sub-switch did not PUT its own kind turning on');
  assert.equal(h.kindBtn('postedRoom').textContent, 'On', 'the switch did not repaint on after the PUT');
  assert.equal(h.kindBtn('postedRoom').className, 'btn uprime', 'the switch did not repaint as filled after turning on');
  // CONTROL: a second click turns it back off (the PUT carries the flipped value, the paint follows).
  h.kindBtn('postedRoom')._click(); await flush();
  const puts = h.calls.fetch.filter((c) => c.method === 'PUT');
  assert.deepEqual(puts[puts.length - 1].body, { kind: 'postedRoom', on: false });
  assert.equal(h.kindBtn('postedRoom').textContent, 'Off');
  assert.equal(h.kindBtn('postedRoom').className, 'btn', 'the switch did not repaint as the outline after turning off');
});

test('#6254: a sub-switch does nothing while the master is off (no PUT)', async () => {
  const h = load();   // master off
  h.domHandlers.DOMContentLoaded(); await flush();
  assert.equal(await h.win.kosmosPhoneNotifyKindToggle('ready'), false, 'a sub-switch acted with the master off');
  assert.equal(h.calls.fetch.filter((c) => c.method === 'PUT').length, 0, 'a sub-switch PUT went out with the master off');
});

test('#6254 design read: a failed switch shows its error under its own row, and the next press clears it', async () => {
  const h = load({ state: { on: true }, putError: 'Kosmos+ did not answer: down' });
  h.domHandlers.DOMContentLoaded(); await flush();
  h.kindBtn('postedRoom')._click(); await flush();
  const err = (n) => h.kindErr(n);
  assert.equal(err('postedRoom').textContent, 'Kosmos+ did not answer: down', 'the pressed row did not show its error');
  for (const n of ['needsYou', 'replied', 'postedMention', 'ready']) assert.equal(err(n).textContent, '', n + ' showed an error it did not have');
  assert.notEqual(h.msg.textContent, 'Kosmos+ did not answer: down', 'the error still went to the master state line five rows up');
  h.kindBtn('needsYou')._click(); await flush();
  assert.equal(err('postedRoom').textContent, '', 'the next press did not clear the earlier row\'s error');
  assert.equal(err('needsYou').textContent, 'Kosmos+ did not answer: down', 'the second failure did not show under its own row');
});

test('#6254 review 2: a SUCCESSFUL press clears an earlier row error, and turning the master off and on never brings one back', async () => {
  const h = load({ state: { on: true }, putError: 'Kosmos+ did not answer: down', putErrorOnce: true });
  h.domHandlers.DOMContentLoaded(); await flush();
  h.kindBtn('postedRoom')._click(); await flush();
  assert.equal(h.kindErr('postedRoom').textContent, 'Kosmos+ did not answer: down', 'the first, failed press did not show its error');
  h.kindBtn('replied')._click(); await flush();   // succeeds
  assert.equal(h.kindErr('postedRoom').textContent, '', 'a successful press left the earlier row error showing');
  // fail again, then master off and on: the row error must not come back with the block
  const h2 = load({ state: { on: true }, putError: 'Kosmos+ did not answer: down', putErrorOnce: true });
  h2.domHandlers.DOMContentLoaded(); await flush();
  h2.kindBtn('postedRoom')._click(); await flush();
  assert.equal(h2.kindErr('postedRoom').textContent, 'Kosmos+ did not answer: down');
  h2.btn._click(); await flush();   // master off
  h2.btn._click(); await flush();   // master on
  assert.equal(h2.kindsBox.hidden, false, 'the block did not come back with the master on');
  assert.equal(h2.kindErr('postedRoom').textContent, '', 'an old row error came back with the block');
});

test('#6254 review 3: a kind press that cannot reach the board shows its error under its own row too', async () => {
  const h = load({ state: { on: true }, putFails: true });
  h.domHandlers.DOMContentLoaded(); await flush();
  h.kindBtn('ready')._click(); await flush();
  assert.equal(h.kindErr('ready').textContent, 'That did not work. Please try again.', 'an offline press did not show its error under its own row');
  assert.notEqual(h.msg.textContent, 'That did not work. Please try again.', 'an offline press still wrote to the master line');
});

test('#6254 review 4: while a kind press is in flight the master does not start, and while the master is in flight no kind press starts', async () => {
  const h = load({ state: { on: true }, putHangs: true });
  h.domHandlers.DOMContentLoaded(); await flush();
  h.kindBtn('ready')._click(); await flush();
  h.btn._click(); await flush();
  const puts = h.calls.fetch.filter((c) => c.method === 'PUT');
  assert.equal(puts.length, 1, 'the master started while a kind press was in flight: ' + JSON.stringify(puts.map((p) => p.body)));
  assert.deepEqual(puts[0].body, { kind: 'ready', on: false });
  const h2 = load({ state: { on: true }, putHangs: true });
  h2.domHandlers.DOMContentLoaded(); await flush();
  h2.btn._click(); await flush();
  h2.kindBtn('ready')._click(); await flush();
  const puts2 = h2.calls.fetch.filter((c) => c.method === 'PUT');
  assert.equal(puts2.length, 1, 'a kind press started while the master was in flight: ' + JSON.stringify(puts2.map((p) => p.body)));
  assert.deepEqual(puts2[0].body, { on: false });
});

test('#6254 review 5: a master press (even a refused one) clears an old row error', async () => {
  const h = load({ state: { on: true }, putError: 'Kosmos+ did not answer: down' });
  h.domHandlers.DOMContentLoaded(); await flush();
  h.kindBtn('postedRoom')._click(); await flush();
  assert.equal(h.kindErr('postedRoom').textContent, 'Kosmos+ did not answer: down');
  h.btn._click(); await flush();   // Turn off, refused: the block stays shown
  assert.equal(h.kindsBox.hidden, false, 'a refused Turn off hid the block');
  assert.equal(h.kindErr('postedRoom').textContent, '', 'a master press left the old row error beside its own');
});

test('#6254 review 5: the block hiding on a reload (not a press) clears an old row error', async () => {
  const h = load({ state: { on: true }, putError: 'Kosmos+ did not answer: down', putErrorOnce: true });
  h.domHandlers.DOMContentLoaded(); await flush();
  h.kindBtn('postedRoom')._click(); await flush();
  assert.equal(h.kindErr('postedRoom').textContent, 'Kosmos+ did not answer: down');
  h.setState({ on: false });
  h.domHandlers.visibilitychange(); await flush();   // back on the page: the board now says off
  assert.equal(h.kindsBox.hidden, true);
  h.setState({ on: true });
  h.domHandlers.visibilitychange(); await flush();   // and on again
  assert.equal(h.kindsBox.hidden, false);
  assert.equal(h.kindErr('postedRoom').textContent, '', 'an old row error came back after a reload hid and showed the block');
});

test('#6254 review 5: the return-to-tab reload waits while a kind press is in flight', async () => {
  const h = load({ state: { on: true }, putHangs: true });
  h.domHandlers.DOMContentLoaded(); await flush();
  h.kindBtn('ready')._click(); await flush();
  const gets = () => h.calls.fetch.filter((c) => c.method === 'GET').length;
  const before = gets();
  h.domHandlers.visibilitychange(); await flush();
  assert.equal(gets(), before, 'a reload ran over a kind press in flight');
});

test('#6254: turning the master off hides the sub-switches again', async () => {
  const h = load({ state: { on: true } });
  h.domHandlers.DOMContentLoaded(); await flush();
  assert.equal(h.kindsBox.hidden, false);
  await h.win.kosmosPhoneNotifyToggle();   // master off
  assert.equal(h.kindsBox.hidden, true, 'the sub-switches stayed shown after turning the master off');
});

test('#6254: the client exposes kosmosPhoneNotifyKindToggle()', async () => {
  const h = load();
  h.domHandlers.DOMContentLoaded(); await flush();
  assert.equal(typeof h.win.kosmosPhoneNotifyKindToggle, 'function');
});

test('#6254: the page carries the sub-switch container and one button per kind, hidden to start', () => {
  const start = PAGE.indexOf('<div id="phone-notify-kinds"');
  assert.ok(start > -1, 'the sub-switch container is gone');
  // kosmos#10618 slice 2: the switches have their own box now, which is what starts hidden (paintKinds shows both).
  const box = PAGE.lastIndexOf('<section class="dbox" id="nk-box"', start);
  assert.ok(box > -1 && PAGE.indexOf('</section>', box) > start, 'the sub-switch container is not inside its own box');
  assert.match(PAGE.slice(box, box + 60), /hidden/, 'the box holding the sub-switches is not hidden in the markup');
  for (const name of ['needsYou', 'replied', 'postedMention', 'ready', 'postedRoom']) {
    assert.match(PAGE, new RegExp('id="pn-kind-' + name + '"[^>]*data-kind="' + name + '"'), 'missing the ' + name + ' sub-switch button');
  }
  // postedRoom ships Off in the markup (its default); a default-on kind ships On.
  assert.match(PAGE, /id="pn-kind-postedRoom"[^>]*aria-pressed="false"[^>]*>Off</);
  assert.match(PAGE, /id="pn-kind-ready"[^>]*aria-pressed="true"[^>]*>On</);
});

test('the section is hidden in the page markup, before any script runs', () => {
  assert.match(PAGE, /<section class="dbox" id="phone-notify" hidden>/);
});

/* #4194: a person without the phone app must not be misled by the switch, so the section says what they need first.
   kosmos#11240: both apps are in their stores, so it says where to get them (it said "still in testing" until then). */
test('#4194, #11240: the Phone notifications section says where to get the phone app, before its switch', () => {
  const start = PAGE.indexOf('<section class="dbox" id="phone-notify"');
  const end = PAGE.indexOf('</section>', start);
  assert.ok(start > 0 && end > start, 'the Phone notifications section moved');
  const section = PAGE.slice(start, end);
  const html = (section.match(/<p class="dhint" id="phone-notify-app"[^>]*>(.*?)<\/p>/) || [])[1] || '';
  const note = html.replace(/<span class="vh">.*?<\/span>/g, '').replace(/<[^>]+>/g, '');
  assert.equal(note, 'Get the Kosmos app from the App Store or Google Play. Until it is on your phone, notifications will not reach your phone.');
  assert.doesNotMatch(section, /still in testing|test build|not in the App Store/, 'the section still says the app is not out');
  assert.match(html, /<a class="xlink" id="pn-store-ios"[^>]*>App Store/);
  assert.match(html, /<a class="xlink" id="pn-store-android"[^>]*>Google Play/);
  for (const tag of html.match(/<a [^>]*>/g)) assert.match(tag, /target="_blank" rel="noopener noreferrer"/);
  assert.ok(section.indexOf('phone-notify-app') < section.indexOf('phone-notify-toggle'), 'the note should come before the switch');
  assert.match(PAGE, /\nhtml\.kapptabs #phone-notify-app \{ display: none; \}/, 'the iPhone app must not name another store (App Review 2.3.10)');
});

test('#11240: plusStoresPaint gives both of the section\'s links their store address', () => {
  const src = (PAGE.match(/function plusStoresPaint\(\) \{[\s\S]*?\n\}/) || [])[0];
  assert.ok(src, 'plusStoresPaint is not in the page');
  const els = {};
  for (const id of ['pn-store-ios', 'pn-store-android', 'plus-store-ios', 'plus-store-android']) els[id] = { tagName: 'A', href: '' };
  new Function('document', 'WN_APP_STORE', 'PLAY_STORE', src + '\nplusStoresPaint();')({ getElementById: (id) => els[id] || null }, 'apple', 'google');
  assert.deepEqual(Object.fromEntries(Object.entries(els).map(([k, v]) => [k, v.href])),
    { 'pn-store-ios': 'apple', 'pn-store-android': 'google', 'plus-store-ios': 'apple', 'plus-store-android': 'google' });
});
