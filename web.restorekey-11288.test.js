'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#11288 slice 2: the "Receive a company restore" block (plusRestoreShow, plusRestoreMaybe, plusRestorePress),
 * lifted from web/index.html and run against a stand-in document and a fetch answered by hand.
 *   node --test web.restorekey-11288.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const page = require('./test-support/page');
const HTML = fs.readFileSync(path.join(__dirname, 'web/index.html'), 'utf8');
const SCRIPT = page.scriptOf(HTML);

const CODE = '3f9a 21c0 7d4e 88b1 c25a 0f6e 91b3 d7a4 0be7 c4d2 56f8 1a9e e403 7bc5 a8d2 6f13';
const KEY = { org: 'org_1', code: CODE, createdAt: +new Date(2026, 11, 16, 12) };
const OFFER = { offer: true, key: null };
const LEFT = { offer: false, key: null, error: 'For a company it is no longer in.', remove: true };

function world() {
  const els = {}, moved = [];
  const el = (id) => (els[id] ||= { id, textContent: '', hidden: false, disabled: false, attrs: {}, dataset: {}, querySelectorAll: () => [], focused: 0, on: {},
    setAttribute(k, v) { this.attrs[k] = v; }, getAttribute(k) { return this.attrs[k]; }, focus() { this.focused += 1; ctx.document.activeElement = this; }, contains: (n) => String(n.id).startsWith('plus-restore'),
    addEventListener(k, f) { this.on[k] = f; }, parentNode: { insertBefore: (box, before) => moved.push([box.id, before.id]) } });
  // Slice 6 asks its own route whether a restore is here; kept apart, so `asked` stays this block's own.
  const asked = [], arrivals = [];
  const ctx = { document: { getElementById: el, activeElement: null, body: { id: 'body' } }, Date, JSON, String, Number, Object, console,
    copyTextOrdered: async () => ctx.copies, copyKeysWord: () => 'Cmd-C', copies: true,
    fetch: (url, init) => new Promise((resolve, reject) => (url === '/api/org/restore' && !(init && init.method) ? arrivals : asked).push({ url, body: init && init.body, method: (init && init.method) || 'GET', fail: reject,
      answer: (body, status = 200) => resolve({ ok: status < 400, status, json: async () => body }) })) };
  // The block from its constant to the function after it, listeners included.
  const at = SCRIPT.indexOf('const PLUS_RESTORE = '), end = SCRIPT.indexOf('function plusOrgPaint()');
  assert.ok(at > 0 && end > at);
  // Slice 6's panel sits in the same block and is drawn with it; it words an ended restore with the page's own function.
  vm.runInNewContext(page.liftAll(SCRIPT, ['pbfLastWords']) + '\n' + SCRIPT.slice(at, end) + '\nthis.S = PLUS_RESTORE; this.A = PLUS_ARRIVE; this.maybe = plusRestoreMaybe;', ctx);
  const settle = async () => { for (let i = 0; i < 4; i++) await new Promise((r) => setImmediate(r)); };
  const $ = (id) => el('plus-restore' + id);
  const press = (id) => $(id).on.click({ currentTarget: $(id) });
  const read = async (body, where = 'org_1') => { ctx.S.at = 0; ctx.maybe(where); asked.pop().answer(body); await settle(); };
  return { ctx, $, press, asked, arrivals, settle, read, moved };
}

test('#11288: nothing shows while the route offers nothing (the switch is off, or a family)', async () => {
  const w = world();
  await w.read({ offer: false, key: null });
  assert.equal(w.$('').hidden, true);
  assert.equal(w.arrivals.length, 1);
  w.arrivals.pop().answer({ state: 'none', running: false, last: null });
  await w.settle();
  w.ctx.maybe('org_1');
  assert.equal(w.arrivals.length, 0, 'whether a restore is here is asked once a minute, not at every paint');
  w.ctx.A.at -= 61000;
  w.ctx.maybe('org_1');
  assert.equal(w.arrivals.length, 1, 'and is asked again after a minute');
});

test('#11288: an offer is one closed line until pressed, and then says what it is for', async () => {
  const w = world();
  await w.read(OFFER);
  assert.equal(w.$('').hidden, false);
  assert.deepEqual([w.$('-body').hidden, w.$('-open').attrs['aria-expanded']], [true, 'false']);
  w.press('-open');
  assert.deepEqual([w.$('-body').hidden, w.$('-open').attrs['aria-expanded']], [false, 'true']);
  assert.match(w.$('-what').textContent, /two admins approve it/);
  assert.deepEqual([w.$('-make').hidden, w.$('-copy').hidden, w.$('-remove').hidden, w.$('-coderow').hidden], [false, true, true, true]);
  w.press('-open');
  assert.equal(w.$('-body').hidden, true);
});

test('#11288: Make a code shows the whole code, and it is open by itself while one is kept', async () => {
  const w = world();
  await w.read(OFFER);
  w.press('-open');
  w.press('-make');
  assert.equal(w.$('-make').disabled, true, 'one press at a time');
  w.press('-make');
  assert.equal(w.asked.length, 1);
  const q = w.asked.pop();
  assert.deepEqual([q.method, q.body], ['POST', '{}']);
  q.answer({ ok: true, key: KEY });
  await w.settle();
  assert.equal(w.$('-code').textContent, CODE);
  assert.match(w.$('-what').textContent, /made .*16/);
  assert.deepEqual([w.$('-make').hidden, w.$('-copy').hidden, w.$('-remove').hidden, w.$('-msg').textContent], [true, false, false, '']);
  assert.equal(w.ctx.document.activeElement.id, 'plus-restore-copy', 'the keyboard goes on to Copy');
  const later = world();
  await later.read({ offer: false, key: KEY });
  assert.equal(later.$('-body').hidden, false);
});

test('#11288: removing asks first, starts on Cancel, and sends the code on the screen', async () => {
  const w = world();
  await w.read({ offer: false, key: KEY });
  w.press('-remove');
  assert.deepEqual([w.asked.length, w.$('-ask').hidden, w.$('-row').hidden, w.$('-no').focused], [0, false, true, 1]);
  w.press('-no');
  assert.deepEqual([w.$('-ask').hidden, w.$('-row').hidden, w.$('-remove').focused], [true, false, 1]);
  w.press('-yes');
  assert.equal(w.asked.length, 0, 'nothing is sent with no question up');
  w.press('-remove');
  w.press('-yes');
  const q = w.asked.pop();
  assert.deepEqual(JSON.parse(q.body), { remove: true, code: CODE });
  q.answer({ ok: true });
  await w.settle();
  assert.deepEqual([w.$('-code').textContent, w.$('-msg').textContent], ['', 'The code is removed.']);
  assert.equal(w.ctx.document.activeElement.id, 'plus-restore-open', 'the question is gone, so the keyboard goes to the block');
  w.asked.pop().answer(OFFER);
  await w.settle();
  assert.equal(w.$('-make').hidden, false, 'a new one can be made');
});

test('#11288: a code read by itself, after Try again failed, has no line beside it saying it was not', async () => {
  const w = world();
  await w.read({ offer: false, key: null, error: 'Not just now.' });
  const again = w.press('-again');
  w.asked.pop().answer({ offer: false, key: null, error: 'Not just now.' });
  await again;
  await w.read({ offer: false, key: KEY });
  assert.deepEqual([w.$('-code').textContent, w.$('-msg').textContent], [CODE, '']);
});

test('#11288: after Remove the block stays open, so Make and the keyboard are not hidden a minute later', async () => {
  const w = world();
  await w.read({ offer: false, key: KEY });
  w.press('-remove'); w.press('-yes');
  w.asked.pop().answer({ ok: true });
  await w.settle();
  for (let i = 0; i < 3; i++) await w.read(OFFER);
  assert.deepEqual([w.$('-msg').textContent, w.$('-body').hidden, w.$('-make').hidden], ['', false, false]);
});

test('#11288: a question about one code never stands over another', async () => {
  const w = world();
  await w.read({ offer: false, key: KEY });
  w.press('-remove');
  await w.read({ offer: false, key: { ...KEY, code: CODE.replace('3f9a', '0000') } });
  assert.equal(w.$('-ask').hidden, true);
  w.press('-yes');
  assert.equal(w.asked.length, 0);
});

test('#11288: a code left from a company shows on its own, with only Remove, and no question about a restore', async () => {
  const w = world();
  await w.read(LEFT, '');
  assert.deepEqual(w.moved.at(-1), ['plus-restore', 'plus-org-out'], 'the company view is hidden, so the block stands outside it');
  assert.deepEqual([w.$('').hidden, w.$('-body').hidden, w.$('-what').textContent], [false, false, LEFT.error]);
  assert.deepEqual([w.$('-make').hidden, w.$('-copy').hidden, w.$('-remove').hidden], [true, true, false]);
  w.press('-remove');
  assert.deepEqual(JSON.parse(w.asked.pop().body), { remove: true });
  const busy = world();
  await busy.read({ offer: false, key: null, error: 'Not just now.' });
  assert.deepEqual([busy.$('').hidden, busy.$('-remove').hidden, busy.$('-again').hidden], [false, true, false], 'no Remove unless the route offers it, but a way to ask again');
  const again = busy.press('-again');
  busy.asked.pop().answer({ offer: false, key: null, error: 'Not just now.' });
  await again;
  assert.equal(busy.$('-msg').textContent, 'It still could not be read.');
  busy.press('-again');
  busy.asked.pop().answer({ offer: false, key: KEY });
  await busy.settle();
  assert.deepEqual([busy.$('-code').textContent, busy.$('-again').hidden, busy.$('-msg').textContent], [CODE, true, ''], 'read now, so nothing beside the code says it was not');
  assert.equal(busy.ctx.document.activeElement.id, 'plus-restore-copy', 'the keyboard is not left on a hidden button');
});

test('#11288: an answer asked for under one company never lands in another\'s view', async () => {
  const w = world();
  await w.read(OFFER);
  assert.deepEqual(w.moved.at(-1), ['plus-restore', 'plus-org-leave-row']);
  w.press('-make');
  const late = w.asked.pop();
  w.ctx.maybe('org_2');
  const second = w.asked.pop();
  late.answer({ ok: true, key: KEY });
  await w.settle();
  assert.deepEqual([w.$('-code').textContent, w.$('-msg').textContent, w.$('').hidden], ['', '', true]);
  second.answer(OFFER);
  await w.settle();
  assert.deepEqual([w.$('').hidden, w.$('-make').disabled], [false, false], 'and the new view works');
});

test('#11288: a read from before a press says nothing over it', async () => {
  const w = world();
  await w.read(OFFER);
  w.ctx.S.at = 0;
  w.ctx.maybe('org_1');
  const old = w.asked.pop();
  w.press('-make');
  w.asked.pop().answer({ ok: true, key: KEY });
  await w.settle();
  old.answer(OFFER);
  await w.settle();
  assert.equal(w.$('-code').textContent, CODE);
});

test('#11288: a refusal is said in the route\'s words, and a Kosmos that cannot be reached says nothing was done', async () => {
  const w = world();
  await w.read(OFFER);
  w.press('-make');
  w.ctx.document.activeElement = { id: 'elsewhere' };
  w.asked.pop().answer({ ok: false, because: 'Not just now.' }, 409);
  await w.settle();
  assert.equal(w.ctx.document.activeElement.id, 'elsewhere', 'a person who moved on is not pulled back');
  assert.equal(w.$('-msg').textContent, 'Not just now.');
  w.asked.length = 0;
  w.press('-make');
  w.asked.pop().fail(new Error('down'));
  await w.settle();
  assert.equal(w.$('-msg').textContent, 'Kosmos could not be reached. Try again.');
  assert.equal(w.$('-make').disabled, false);
});

test('#11288: a press nobody answered is put right by the read that shows it happened', async () => {
  const w = world();
  await w.read(OFFER);
  w.press('-make');
  w.asked.pop().fail(new Error('lost'));
  await w.settle();
  assert.match(w.$('-msg').textContent, /could not be reached/);
  w.asked.pop().answer({ offer: false, key: KEY });
  await w.settle();
  assert.deepEqual([w.$('-code').textContent, w.$('-msg').textContent], [CODE, '']);
});

test('#11288: after a left-over code is removed the block says so, and is gone at the next minute\'s read', async () => {
  const w = world(), none = { offer: false, key: null };
  await w.read(LEFT, '');
  w.press('-remove');
  w.asked.pop().answer({ ok: true });
  await w.settle();
  w.asked.pop().answer(none);
  await w.settle();
  assert.deepEqual([w.$('').hidden, w.$('-msg').textContent], [false, 'The code is removed.']);
  await w.read(none, '');
  assert.equal(w.$('').hidden, true);
});

test('#11288: painting again with nothing new writes nothing (a selection stays, a reader stays quiet)', async () => {
  const w = world();
  await w.read({ offer: false, key: KEY });
  w.ctx.S.line = 'Copied.';
  w.ctx.maybe('org_1');
  for (const id of ['-code', '-msg', '-what']) {
    const e = w.$(id), was = e.textContent;
    Object.defineProperty(e, 'textContent', { get: () => was, set: () => assert.fail(id + ' was written again') });
  }
  w.ctx.maybe('org_1');
});

test('#11288: Copy says whether it copied', async () => {
  const w = world();
  await w.read({ offer: false, key: KEY });
  await w.press('-copy');
  assert.equal(w.$('-msg').textContent, 'Copied.');
  w.ctx.copies = false;
  await w.press('-copy');
  assert.match(w.$('-msg').textContent, /could not copy it. Select the code/);
});
