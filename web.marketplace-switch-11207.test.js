'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#11207: the marketplace switch in Settings > Advanced, from the real functions in web/index.html.
 * No answer draws no switch; a damaged saved choice draws Off and says how to repair it; a readable one draws itself.
 * That pressing it changes what New Agent opens is docs/browser-checks/render-marketplace-10403.js.
 *   node --test web.marketplace-switch-11207.test.js */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const page = require('./test-support/page');

const RAW = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');
const SCRIPT = page.scriptOf(RAW);
const LIFTED = ['paintSwitch', 'marketSettingPaint', 'refreshMarketSetting', 'marketSettingClick'].map((n) => page.lift(SCRIPT, n)).join('\n');

/** The page's own functions over a fake document; `answer(init)` is what the board says to each request. */
function harness(answer) {
  const classes = new Set();
  const tog = {
    hidden: false, attrs: { 'aria-checked': 'false' },   // starts painted, so "no answer" must actively strip it
    classList: { toggle(c, on) { if (on) classes.add(c); else classes.delete(c); }, remove(c) { classes.delete(c); } },
    setAttribute(k, v) { this.attrs[k] = String(v); },
    getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; },
    removeAttribute(k) { delete this.attrs[k]; },
  };
  const msg = { textContent: '' };
  const sent = [];
  const fetchStub = async (url, init) => {
    sent.push([(init && init.method) || 'GET', url, init && init.body]);
    const a = await answer(init || {});
    return { ok: a.status === undefined, json: async () => a.body };
  };
  const doc = { getElementById: (id) => ({ 'mkt-toggle': tog, 'mkt-msg': msg }[id] || null) };
  // eslint-disable-next-line no-new-func
  const P = new Function('document', 'fetch', 'let MARKET_SET_EPOCH = 0; let MARKET_SET_SAVING = false; let MARKET_SEEN = true; let SEEDED_STALE = false;\n' + LIFTED
    + '\nreturn { marketSettingPaint, refreshMarketSetting, marketSettingClick, seen: () => ({ seen: MARKET_SEEN, stale: SEEDED_STALE }) };')(doc, fetchStub);
  return { P, sent, look: () => ({ hidden: tog.hidden, checked: tog.getAttribute('aria-checked'), msg: msg.textContent }) };
}

test('#11207: it sits in Settings > Advanced, hidden until read, and its words name no default', () => {
  const adv = RAW.slice(RAW.indexOf('id="s-sec-advanced"'));
  const row = adv.slice(adv.indexOf('id="mkt-row"'), adv.indexOf('id="mkt-msg"'));
  assert.match(row, /<button class="toggle" id="mkt-toggle" role="switch" aria-label="Open the marketplace when I press New Agent" hidden>/);
  assert.doesNotMatch(row, /by default/i);
  assert.match(row, /With this off, New Agent asks what you want to create, and lists fewer of them\./);   // what engine/catalogue.js holds back
});

test('#11207: a readable setting draws its position and says nothing', () => {
  for (const on of [true, false]) {
    const h = harness();
    h.P.marketSettingPaint({ on, ok: true });
    assert.deepEqual(h.look(), { hidden: false, checked: String(on), msg: '' });
  }
});

test('#11207: a damaged saved choice draws Off and says how to repair it', () => {
  const h = harness();
  h.P.marketSettingPaint({ on: false, ok: false });
  const s = h.look();
  assert.equal(s.hidden, false);
  assert.equal(s.checked, 'false');
  assert.match(s.msg, /the marketplace is off\. Turn it on to set it again\./);
});

test('#11207: no answer, or one this page does not know, draws no switch', () => {
  for (const a of [null, undefined, {}, { error: 'x' }, { on: true }, { on: true, ok: false }, { on: 'yes', ok: true }]) {
    const h = harness();
    h.P.marketSettingPaint(a);
    const s = h.look();
    assert.equal(s.hidden, true, JSON.stringify(a));
    assert.equal(s.checked, null);
    assert.match(s.msg, /could not read this setting/);
  }
});

test('#11207: a press saves the other position to the setting the terminal command writes', async () => {
  const h = harness((init) => ({ body: { on: JSON.parse(init.body).on, ok: true } }));
  await h.P.marketSettingClick();
  assert.deepEqual(h.look(), { hidden: false, checked: 'true', msg: '' });
  await h.P.marketSettingClick();
  assert.deepEqual(h.look(), { hidden: false, checked: 'false', msg: '' });
  assert.deepEqual(h.sent, [['PUT', '/api/marketplace-setting', '{"on":true}'], ['PUT', '/api/marketplace-setting', '{"on":false}']]);
});

test('#11207: New Agent remembers what the switch last drew, and no answer changes nothing', async () => {
  const h = harness((init) => ({ body: { on: JSON.parse(init.body).on, ok: true } }));
  h.P.marketSettingPaint({ on: true, ok: true });
  assert.deepEqual(h.P.seen(), { seen: true, stale: false });   // CONTROL: the same answer marks nothing stale
  await h.P.marketSettingClick();
  assert.deepEqual(h.P.seen(), { seen: false, stale: true });   // turned off here, so a lost read later must not open it
  h.P.marketSettingPaint(null);
  assert.equal(h.P.seen().seen, false);
  const no = harness(() => ({ status: 400, body: { error: 'x' } }));
  await no.P.marketSettingClick();
  assert.deepEqual(no.P.seen(), { seen: true, stale: false });   // a refused save is not remembered
});

test('#11207: a refused save leaves the switch where it was and says so', async () => {
  const h = harness(() => ({ status: 400, body: { error: 'x' } }));
  await h.P.marketSettingClick();
  assert.deepEqual(h.look(), { hidden: false, checked: 'false', msg: 'We could not save that setting.' });
});

test('#11207: no answer at all to a save or a read says so, and the next press still saves', async () => {
  let up = false;
  const h = harness((init) => { if (!up) throw new TypeError('Failed to fetch'); return { body: { on: JSON.parse(init.body).on, ok: true } }; });
  await h.P.marketSettingClick();
  assert.deepEqual(h.look(), { hidden: false, checked: 'false', msg: 'We could not save that setting.' });
  up = true;
  await h.P.marketSettingClick();
  assert.deepEqual(h.look(), { hidden: false, checked: 'true', msg: '' });
  up = false;
  await h.P.refreshMarketSetting();
  assert.equal(h.look().hidden, true);
});

test('#11207: a save whose answer cannot be read asks the board where the setting is', async () => {
  let saved = false;
  const h = harness((init) => {
    if (init.method === 'PUT') { saved = true; return { body: null }; }
    return { body: { on: saved, ok: true } };
  });
  await h.P.marketSettingClick();
  assert.deepEqual(h.look(), { hidden: false, checked: 'true', msg: '' });
});

test('#11207: a read that lands during a save does not leave the old position drawn', async () => {
  let saved = false;
  let release;
  const held = new Promise((r) => { release = r; });
  const h = harness(async (init) => {
    if (init.method === 'PUT') { await held; saved = true; }
    return { body: { on: saved, ok: true } };
  });
  const press = h.P.marketSettingClick();
  await h.P.refreshMarketSetting();
  assert.equal(h.look().checked, 'false');   // CONTROL: the overtaking read saw the board before the save
  release();
  await press;
  await new Promise((r) => setImmediate(r));
  assert.equal(h.look().checked, 'true');
});

test('#11207: a refused save that a read overtook still says it was not saved', async () => {
  let release;
  const held = new Promise((r) => { release = r; });
  const h = harness(async (init) => {
    if (init.method === 'PUT') { await held; return { status: 400, body: { error: 'x' } }; }
    return { body: { on: false, ok: true } };
  });
  const press = h.P.marketSettingClick();
  await h.P.refreshMarketSetting();
  release();
  await press;
  assert.deepEqual(h.look(), { hidden: false, checked: 'false', msg: 'We could not save that setting.' });
});
