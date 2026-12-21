'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#11611: the page tells the board when it showed a for-you hold's question (holdShownSweep), from the marks the
   three places that draw it carry (holdShownKey, holdShownAttr). Lifted from the page and run against a small fake
   document: what is marked, what counts as shown, and that each question is sent once.

     node --test web.hold-shown-11611.test.js
*/
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { scriptOf, liftAll } = require('./test-support/page');

const PAGE = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');
const SCRIPT = scriptOf(PAGE);

function load() {
  const posts = [];
  const els = [];
  const document = {
    visibilityState: 'visible',
    focused: true,
    hasFocus() { return this.focused; },
    querySelectorAll: (sel) => { assert.equal(sel, '[data-hold-shown]'); return els.filter((e) => e.attrs['data-hold-shown'] !== undefined); },
  };
  const ctx = {
    document,
    HOLD_SHOWN_TRIES: new Map(),
    fetch: (url, opts) => { posts.push({ url, method: opts && opts.method, body: opts && opts.body ? JSON.parse(opts.body) : null }); return Promise.resolve(ctx.answer || { status: 200, text: () => Promise.resolve('{}') }); },
  };
  vm.runInNewContext(/\nconst HOLD_SHOWN_AGAIN_MS = [^\n]+\n/.exec(SCRIPT)[0] + liftAll(SCRIPT, ['esc', 'holdShownKey', 'holdShownAttr', 'holdShownSweep']) + '\nthis.f = { holdShownKey, holdShownAttr, holdShownSweep };', ctx);
  const el = (task, q, boxes = 1) => { const e = { attrs: { 'data-hold-shown': task, 'data-hold-q': q }, getAttribute: (k) => (k in e.attrs ? e.attrs[k] : null), getClientRects: () => ({ length: boxes }) }; els.push(e); return e; };
  return { ...ctx.f, ctx, document, posts, el, els };
}
const held = (extra) => ({ number: 4, onHold: true, onHoldForPerson: true, onHoldBecause: 'which price?', ...extra });
const tick = () => new Promise((r) => setImmediate(r));

test('holdShownKey: only a for-you hold, on a known project, not yet shown', () => {
  const { holdShownKey } = load();
  assert.deepEqual({ ...holdShownKey('p1', held()) }, { task: 'p1#4', question: 'which price?' });
  assert.equal(holdShownKey('p1', held({ onHoldShownAt: '2026-12-20T10:00:00.000Z' })), null, 'already recorded');
  assert.equal(holdShownKey('p1', held({ onHoldForPerson: false })), null, 'an ordinary hold');
  assert.equal(holdShownKey('p1', held({ onHoldByPerson: true })), null, 'the person\'s own hold');
  assert.equal(holdShownKey('p1', held({ onHold: false })), null, 'not held');
  assert.equal(holdShownKey('p1', held({ isClosed: true })), null, 'closed (a list row)');
  assert.equal(holdShownKey('p1', held({ closedAt: '2026-12-20T10:00:00.000Z' })), null, 'closed (a project task)');
  assert.equal(holdShownKey('p1', held({ progress: { closed: true } })), null, 'closed (all its parts done)');
  assert.equal(holdShownKey('', held()), null, 'no project');
  assert.equal(holdShownKey('p1', held({ number: 0 })), null, 'no number');
});

test('holdShownAttr: the two attributes, escaped, or nothing', () => {
  const { holdShownAttr } = load();
  assert.equal(holdShownAttr('p"1', held({ onHoldBecause: 'a <b> & "c"' })), ' data-hold-shown="p&quot;1#4" data-hold-q="a &lt;b&gt; &amp; &quot;c&quot;"');
  assert.equal(holdShownAttr('p1', held({ onHoldShownAt: '2026-12-20T10:00:00.000Z' })), '');
});

test('the sweep sends one POST per question on screen, and not again on the next sweep', async () => {
  const { holdShownSweep, posts, el } = load();
  el('p 1#4', 'which price?');
  assert.equal(holdShownSweep(), 1);
  await tick();
  assert.deepEqual(posts, [{ url: '/api/project/p%201/task/4/hold-shown', method: 'POST', body: { question: 'which price?' } }]);
  assert.equal(holdShownSweep(), 0, 'sent once');
  assert.equal(holdShownSweep(Date.now() + 59000), 0, 'not again within the minute');
  assert.equal(posts.length, 1);
});

test('the same words still marked a minute after the board answered (a new hold, same question) are sent again', async () => {
  const { holdShownSweep, posts, el } = load();
  el('p1#4', 'which price?');
  const t0 = Date.now();
  holdShownSweep(t0); await tick();
  assert.equal(holdShownSweep(t0 + 61000), 1);
  await tick();
  assert.equal(posts.length, 2);
});

test('a POST still in flight is not sent twice', () => {
  const { holdShownSweep, posts, el, ctx } = load();
  ctx.answer = new Promise(() => {});   // never answers
  ctx.fetch = (url, opts) => { posts.push({ url }); return ctx.answer; };
  el('p1#4', 'q');
  assert.equal(holdShownSweep(), 1);
  assert.equal(holdShownSweep(Date.now() + 120000), 0);
});

test('the sweep sends nothing from a hidden tab, an unfocused window, or for an element with no layout box; it does once shown', async () => {
  const { holdShownSweep, posts, el, document } = load();
  const e = el('p1#4', 'q', 0);
  assert.equal(holdShownSweep(), 0, 'not laid out');
  e.getClientRects = () => ({ length: 1 });
  document.visibilityState = 'hidden';
  assert.equal(holdShownSweep(), 0, 'a background tab');
  document.visibilityState = 'visible';
  document.focused = false;
  assert.equal(holdShownSweep(), 0, 'visible, but another window has the focus');
  document.focused = true;
  assert.equal(holdShownSweep(), 1, 'shown now');
  await tick();
  assert.equal(posts.length, 1);
});

test('a new question on the same task is sent again', async () => {
  const { holdShownSweep, posts, el, els } = load();
  el('p1#4', 'which price?');
  holdShownSweep(); await tick();
  els[0].attrs['data-hold-q'] = 'which supplier?';
  assert.equal(holdShownSweep(), 1);
  await tick();
  assert.equal(posts.length, 2);
});

test('a server error or a lost request is tried once more, then left', async () => {
  const { holdShownSweep, posts, el, ctx } = load();
  ctx.answer = { status: 503, text: () => Promise.resolve('') };
  el('p1#4', 'q');
  assert.equal(holdShownSweep(), 1); await tick();
  assert.equal(holdShownSweep(), 1, 'the retry'); await tick();
  assert.equal(holdShownSweep(), 0, 'then left');
  assert.equal(posts.length, 2);
  // Any 4xx but 409 (403 not taken as the screen, 400, 401, 404 an older board) is a failure too: tried once more, then left.
  for (const status of [403, 400, 401, 404]) {
    const c = load();
    c.ctx.answer = { status, text: () => Promise.resolve('') };
    c.el('p1#6', 'q');
    c.holdShownSweep(); await tick();
    assert.equal(c.holdShownSweep(), 1, status + ': the retry'); await tick();
    assert.equal(c.holdShownSweep(Date.now() + 120000), 0, status + ': then left, even after the minute');
  }
  // A refusal (409: no longer waiting on the person) is an answer: not sent again within the minute.
  const b = load();
  b.ctx.answer = { status: 409, text: () => Promise.resolve('') };
  b.el('p1#5', 'q');
  b.holdShownSweep(); await tick();
  assert.equal(b.holdShownSweep(), 0);
});

test('the three places that draw the question carry the marks, and the sweep is armed', () => {
  assert.match(SCRIPT, /'<span class="tkcard-from tkcard-for-you"' \+ \(typeof holdShownAttr === 'function' \? holdShownAttr\(p && p\.id, t\) : ''\)/, 'the column card');
  assert.match(SCRIPT, /'<div class="why tsk-for-you"' \+ \(typeof holdShownAttr === 'function' \? holdShownAttr\(t\.projectId, t\) : ''\)/, 'the Tasks row');
  // On the task page the marks go on the line that draws the question, in the step that fills it, and only with a question.
  assert.match(SCRIPT, /line\.hidden = !html;\n(?:  \/\*[^]*?\*\/\n)?  const shownRow = line;\n  const shownKey = held && why && typeof holdShownKey === 'function' \? holdShownKey\(p && p\.id, t\) : null;\n  if \(shownRow && shownRow\.dataset\) \{\n    if \(shownKey\) \{ shownRow\.dataset\.holdShown = shownKey\.task; shownRow\.dataset\.holdQ = shownKey\.question; \}/, 'the task page');
  assert.doesNotMatch(SCRIPT, /getElementById\('tk-hold-why-row'\)\.dataset|shownRow = document\.getElementById\('tk-hold-why-row'\)/, 'not the editable reason row');
  assert.match(SCRIPT, /\nsetInterval\(holdShownSweep, 5000\);\n/);
  assert.match(SCRIPT, /addEventListener\('visibilitychange', \(\) => \{ if \(!document\.hidden\) holdShownSweep\(\); \}\)/);
  assert.match(SCRIPT, /\nwindow\.addEventListener\('focus', \(\) => holdShownSweep\(\)\);\n/);
});
