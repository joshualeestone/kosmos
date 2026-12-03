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
  assert.match(PAGE, /\.tsz-b \{[^}]*font-size: calc\(var\(--msg-text-size\) \/ var\(--text-scale, 1\) \* var\(--tsz\)\)/, 'the preview draws the choice, whatever is saved');
  // kosmos#9831: the preview and a real message read one size and one line height, so Settings cannot show another.
  assert.match(PAGE, /\.tsz-b \{[^}]*line-height: calc\(var\(--msg-text-leading\) \/ var\(--text-scale, 1\) \* var\(--tsz\)\)/);
  assert.match(PAGE, /#d-dmthread \.msg-bd \{[^}]*font-size: var\(--msg-text-size\); line-height: var\(--msg-text-leading\);/);
  assert.doesNotMatch(PAGE, /\.tsz-b \{[^}]*(?:font-size|line-height): (?:calc\()?[\d.]/, 'the preview has no size of its own');
  assert.match(PAGE, /\nhtml \{ font-size: calc\(100% \* var\(--text-scale, 1\)\); \}/);
  const tokens = [...PAGE.matchAll(/--text-(title-1|title-3|body|callout|subhead|caption): ([^;]+);/g)];
  assert.equal(tokens.length, 6);
  const px = (v) => v.split('/').map((x) => (/rem$/.test(x) ? parseFloat(x) * 16 + 'px' : 'not rem')).join('/');
  assert.deepEqual(Object.fromEntries(tokens.map(([, name, v]) => [name, px(v)])), { 'title-1': '22px/26px', 'title-3': '15px/20px', body: '13px/16px',
    callout: '12px/15px', subhead: '11px/14px', caption: '10px/13px' }, 'at the default the tokens are the sizes they were');
  const fixed = PAGE.split('\n').filter((l) => /font-size: ?16px/.test(l)).map((l) => l.trim());
  assert.deepEqual(fixed.filter((l) => /input|select|textarea|cinput|search|mirror/i.test(l)), [], 'a phone field is max(16px, 1rem): never under 16px, and it still grows');
  assert.ok(fixed.length <= 2, 'only the two close glyphs stay 16px: ' + fixed.map((l) => l.slice(0, 40)).join(' | '));
});

/* The section, run: a page with the elements it names, and a board that answers what it is told to. */
function section(board) {
  const els = {};
  const el = (id) => (els[id] = els[id] || { id, disabled: undefined, hidden: undefined, textContent: '', style: { vars: {}, setProperty(k, v) { this.vars[k] = v; } }, focus() { focused = id; } });
  const root = { vars: {}, setProperty(k, v) { this.vars[k] = v; }, removeProperty(k) { delete this.vars[k]; } };
  const store = {};
  const sent = [];
  let focused = '';
  const ctx = {
    document: { getElementById: el, documentElement: { style: root } },
    localStorage: { setItem: (k, v) => { store[k] = v; }, removeItem: (k) => { delete store[k]; } },
    fetch: async (url, opt) => { sent.push(opt && opt.method === 'POST' ? JSON.parse(opt.body) : 'GET'); return board(opt); },
    JSON, Error, String,
  };
  const names = ['applyTextSize', 'drawTextSize', 'readTextSize', 'paintTextSize', 'stepTextSize', 'saveTextSize'];
  vm.runInNewContext(SCRIPT.match(/const TSZ_STEPS = [^\n]+\nlet TSZ_SAVED[^\n]+/)[0] + '\n' + names.map((n) => lift(SCRIPT, n)).join('\n')
    + '\nthis.api = { paint: paintTextSize, step: stepTextSize, save: saveTextSize };', ctx);
  return { ...ctx.api, els, root: root.vars, store, sent, focused: () => focused };
}
const answer = (ok, body) => ({ ok, json: async () => body });

test('#9468: the steps move the preview and nothing else until Save, and Save keeps what the board stored', async () => {
  const s = section((opt) => answer(true, { textSize: opt && opt.method === 'POST' ? JSON.parse(opt.body).textSize : 100 }));
  await s.paint();
  assert.deepEqual([s.els['tsz-val'].textContent, s.els['tsz-save'].disabled, s.els['tsz-reset'].hidden], ['100% (default)', true, true]);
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
  assert.equal(s.focused(), 'tsz-save', 'a refused save gives the focus back to Save');
  for (const board of [() => answer(false, {}), () => { throw new TypeError('network'); }]) {
    const off = section(board);
    await off.paint();
    assert.deepEqual([off.els['tsz-up'].disabled, off.els['tsz-down'].disabled, off.els['tsz-save'].disabled, off.els['tsz-val'].textContent], [true, true, true, '']);
    assert.equal(off.els['tsz-msg'].textContent, 'We could not read this setting just now.');
  }
});

test('#9468: an older board (it answers, with no text size) takes the kept copy away and says why the controls are off', async () => {
  const s = section(() => answer(true, { timezone: 'America/Chicago' }));
  s.root['--text-scale'] = '1.375'; s.store['kosmos-text-size'] = '137.5';   // kept from another computer's board
  await s.paint();
  assert.deepEqual([s.root, s.store], [{}, {}]);
  assert.deepEqual([s.els['tsz-up'].disabled, s.els['tsz-save'].disabled], [true, true]);
  assert.equal(s.els['tsz-msg'].textContent, 'This computer needs a newer Kosmos to change the text size.');
});

test('#9468: Reset is off while a save is on its way', async () => {
  let land;
  const s = section((opt) => (opt && opt.method === 'POST' ? new Promise((r) => { land = () => r(answer(true, { textSize: 112.5 })); }) : answer(true, { textSize: 100 })));
  await s.paint();
  s.step(1);
  assert.equal(s.els['tsz-reset'].disabled, false);
  const saving = s.save();
  assert.deepEqual([s.els['tsz-reset'].disabled, s.els['tsz-up'].disabled, s.els['tsz-save'].disabled], [true, true, true]);
  land();
  await saving;
  assert.equal(s.els['tsz-reset'].disabled, false);
});

test('#9468: the section is painted when it opens, the page reads the size when it loads, and every control is on the page', () => {
  assert.match(SCRIPT, /if \(sec === 'text'\) paintTextSize\(\);/);
  assert.match(SCRIPT, /\nreadTextSize\(\)\.then\(\(size\) => \{ if \(bootTextSize === TSZ_EPOCH\) applyTextSize\(size === null \? 100 : size\); \}\)/);
  for (const id of ['tsz-prev', 'tsz-down', 'tsz-val', 'tsz-up', 'tsz-save', 'tsz-reset', 'tsz-msg']) assert.equal(PAGE.split('id="' + id + '"').length, 2, id);
});

test('#9468: opening the section again while a save is on its way neither reads nor loses the save', async () => {
  let land;
  const s = section((opt) => (opt && opt.method === 'POST' ? new Promise((r) => { land = () => r(answer(true, { textSize: 125 })); }) : answer(true, { textSize: 100 })));
  await s.paint();
  s.step(1); s.step(1);
  const saving = s.save();
  await s.paint();
  assert.deepEqual(s.sent, ['GET', { textSize: 125 }], 'no read that could answer with the old size');
  land();
  await saving;
  assert.deepEqual([s.els['tsz-val'].textContent, s.els['tsz-msg'].textContent, s.root], ['125%', 'Saved.', { '--text-scale': '1.25' }]);
});

test('#9468: a control that goes off while it has the focus hands it on', async () => {
  const s = section((opt) => answer(true, { textSize: opt && opt.method === 'POST' ? JSON.parse(opt.body).textSize : 100 }));
  await s.paint();
  s.step(1); s.step(1);
  assert.equal(s.focused(), '', 'CONTROL: a step with room left keeps its focus');
  s.step(1);
  assert.equal(s.focused(), 'tsz-down', 'at the largest, + is off');
  await s.save();
  assert.equal(s.focused(), 'tsz-down', 'after a save, Save is off');
  s.step(-1);
  await s.save();
  assert.equal(s.focused(), 'tsz-up');
});

test('#9468: a wrapped name has room, only where the line box is the page\'s own 1rem', () => {
  const rules = PAGE.split('\n').filter((l) => /margin-block: calc\(\(1rem - /.test(l));
  assert.equal(rules.length, 3, rules.map((l) => l.slice(0, 60)).join(' | '));
  assert.match(PAGE, /\.aname \{ font-size: 1\.125rem;[^}]*line-height: 1\.2; margin-block: calc\(\(1rem - 1\.2em\) \/ 2\); \}/);
  assert.match(PAGE, /\.pn-b > b \{[^}]*line-height: 1\.3; margin-block: calc\(\(1rem - 1\.3em\) \/ 2\); \}/);
  assert.match(PAGE, /\nhtml:not\(\.kremote\) #alist \.lname \.namego \{ line-height: 1\.2;/, 'not the My Agents column, and not the phone app\'s list');
  assert.match(PAGE, /\.thread \{[^}]*min-height: min\(26rem, max\(416px, 52vh\)\)/, 'the composer stays in the window at the largest size');
});
