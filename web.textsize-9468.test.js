'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/* kosmos#9468: Settings > Text Size. The steps are written in three places (the engine, the section's script and the head
   script that runs before any of it), the page's own text follows the root size, and Save is what moves it. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const textsize = require('./engine/textsize');
const { scriptOf, lift } = require('./test-support/page');
const PAGE = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');
const SCRIPT = scriptOf(PAGE);
const STEPS = JSON.parse(SCRIPT.match(/const TSZ_STEPS = (\[[^\]]*\]);/)[1]);

test('#9468 engine: only a step is a size; anything else stored reads as the default', () => {
  for (const s of textsize.STEPS) { assert.equal(textsize.valid(s), true); assert.equal(textsize.settingFrom({ textSize: s }), s); }
  for (const bad of [undefined, null, 0, 99, '125', 150, NaN, [125], {}]) {
    assert.equal(textsize.valid(bad), false, String(bad));
    assert.equal(textsize.settingFrom({ textSize: bad }), 100, String(bad));
  }
  assert.equal(textsize.settingFrom(null), 100);
});

test('#9468: the page, its head script and the engine offer the same steps', () => {
  assert.deepEqual(STEPS, [...textsize.STEPS]);
  const boot = PAGE.match(/<script id="theme-boot">([\s\S]*?)<\/script>/)[1];
  const first = boot.slice(0, boot.indexOf('})();') + 5);   // the part that runs at once, before the first paint
  assert.match(first, /kosmos-text-size/);
  const run = (stored) => {
    let set = null;
    const el = { setAttribute() {}, getAttribute: () => null, style: { setProperty: (k, v) => { set = [k, v]; } } };
    vm.runInNewContext(first, { tellAppTheme() {}, localStorage: { getItem: (k) => (k === 'kosmos-text-size' ? stored : null) }, document: { documentElement: el }, window: {}, Number, String });
    return set;
  };
  for (const s of textsize.STEPS) {
    assert.deepEqual(run(String(s)), s === textsize.DEFAULT ? null : ['--text-scale', String(s / 100)], 'before the first paint: ' + s);
  }
  for (const bad of [null, '', '99', '1e9', 'x', '12.5']) assert.equal(run(bad), null, 'ignored: ' + bad);
});

test('#9468: the root follows the scale, and the tokens the body text uses are rem', () => {
  assert.match(PAGE, /\nhtml \{ font-size: calc\(100% \* var\(--text-scale, 1\)\); \}/);
  const tokens = [...PAGE.matchAll(/--text-(title-1|title-3|body|callout|subhead|caption): ([^;]+);/g)];
  assert.equal(tokens.length, 6);
  for (const [, name, v] of tokens) assert.match(v, /^[\d.]+rem\/[\d.]+rem$/, name);
  const fixed = PAGE.split('\n').filter((l) => /font-size: ?16px/.test(l)).map((l) => l.trim().slice(0, 24));
  assert.deepEqual(fixed.filter((l) => /input|select|textarea|cinput|search|mirror/i.test(l)), [], 'a phone field is max(16px, 1rem): never under 16px, and it still grows');
  assert.ok(fixed.length <= 2, 'only the two close glyphs stay 16px: ' + fixed.join(' | '));
});

/* The section, run: a page with the elements it names, and a board that answers what it is told to. */
function section(board) {
  const els = {};
  const el = (id) => (els[id] = els[id] || { id, disabled: undefined, hidden: undefined, textContent: '', style: { vars: {}, setProperty(k, v) { this.vars[k] = v; } }, focus() {} });
  const root = { vars: {}, setProperty(k, v) { this.vars[k] = v; }, removeProperty(k) { delete this.vars[k]; } };
  const store = {};
  const sent = [];
  const ctx = {
    document: { getElementById: el, documentElement: { style: root } },
    localStorage: { setItem: (k, v) => { store[k] = v; }, removeItem: (k) => { delete store[k]; } },
    fetch: async (url, opt) => { sent.push(opt && opt.method === 'POST' ? JSON.parse(opt.body) : 'GET'); return board(opt); },
    JSON, Error, String,
  };
  const names = ['applyTextSize', 'drawTextSize', 'readTextSize', 'paintTextSize', 'stepTextSize', 'saveTextSize'];
  vm.runInNewContext(SCRIPT.match(/const TSZ_STEPS = [^\n]+\nlet TSZ_SAVED[^\n]+/)[0] + '\n' + names.map((n) => lift(SCRIPT, n)).join('\n')
    + '\nthis.api = { paint: paintTextSize, step: stepTextSize, save: saveTextSize };', ctx);
  return { ...ctx.api, els, root: root.vars, store, sent };
}
const answer = (ok, body) => ({ ok, json: async () => body });

test('#9468: the steps move the preview and nothing else until Save, and Save keeps what the board stored', async () => {
  const s = section((opt) => answer(true, { textSize: opt && opt.method === 'POST' ? JSON.parse(opt.body).textSize : 100 }));
  await s.paint();
  assert.deepEqual([s.els['tsz-val'].textContent, s.els['tsz-save'].disabled, s.els['tsz-reset'].hidden], ['Default', true, true]);
  s.step(1);
  assert.equal(s.els['tsz-prev'].style.vars['--tsz'], '1.125');
  assert.deepEqual([s.root, s.store, s.sent], [{}, {}, ['GET']], 'the page has not moved and nothing was sent');
  assert.deepEqual([s.els['tsz-val'].textContent, s.els['tsz-save'].disabled, s.els['tsz-reset'].hidden], ['112.5%', false, false]);
  await s.save();
  assert.deepEqual(s.sent, ['GET', { textSize: 112.5 }]);
  assert.deepEqual([s.root, s.store], [{ '--text-scale': '1.125' }, { 'kosmos-text-size': '112.5' }]);
  assert.deepEqual([s.els['tsz-msg'].textContent, s.els['tsz-save'].disabled], ['Saved.', true]);
  s.step(1); s.step(1); s.step(1);
  assert.deepEqual([s.els['tsz-val'].textContent, s.els['tsz-up'].disabled], ['137.5%', true], 'it stops at the largest');
  for (let i = 0; i < 9; i++) s.step(-1);
  assert.deepEqual([s.els['tsz-val'].textContent, s.els['tsz-down'].disabled], ['87.5%', true], 'and at the smallest');
});

test('#9468: back to the default takes the scale and the kept copy away', async () => {
  const s = section((opt) => answer(true, { textSize: opt && opt.method === 'POST' ? JSON.parse(opt.body).textSize : 125 }));
  await s.paint();
  assert.deepEqual([s.root, s.store], [{ '--text-scale': '1.25' }, { 'kosmos-text-size': '125' }]);
  s.step(-1); s.step(-1);
  await s.save();
  assert.deepEqual([s.root, s.store], [{}, {}]);
});

test('#9468: a refused save says why and moves nothing; a board that cannot say leaves the controls off', async () => {
  const s = section((opt) => (opt && opt.method === 'POST' ? answer(false, { because: 'that is not a text size we offer' }) : answer(true, { textSize: 100 })));
  await s.paint();
  s.step(1);
  await s.save();
  assert.deepEqual([s.els['tsz-msg'].textContent, s.root, s.els['tsz-save'].disabled], ['that is not a text size we offer', {}, false]);
  for (const board of [() => answer(false, {}), () => answer(true, {}), () => { throw new TypeError('network'); }]) {
    const off = section(board);
    await off.paint();
    assert.deepEqual([off.els['tsz-up'].disabled, off.els['tsz-down'].disabled, off.els['tsz-save'].disabled, off.els['tsz-val'].textContent], [true, true, true, '']);
    assert.equal(off.els['tsz-msg'].textContent, 'We could not read this setting just now.');
  }
});
