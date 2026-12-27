'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#11912: the page tells the board it is on the person's screen (boardOpenSweep): only on a visible tab with the
   focus, at most once a minute, and it gives up after three failures in a row. It draws nothing. Lifted from the page
   and run against a small fake document, as web.hold-shown-11611.test.js does.

     node --test web.board-open-11912.test.js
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
  const document = { visibilityState: 'visible', focused: true, hasFocus() { return this.focused; } };
  const ctx = {
    document,
    fetch: (url, opts) => { posts.push({ url, method: opts && opts.method }); return Promise.resolve(ctx.answer || { status: 200, text: () => Promise.resolve('{}') }); },
  };
  const consts = /\nconst BOARD_OPEN = [^\n]+\n/.exec(SCRIPT)[0] + /\nconst BOARD_OPEN_AGAIN_MS = [^\n]+\n/.exec(SCRIPT)[0];
  vm.runInNewContext(consts + liftAll(SCRIPT, ['boardOpenSweep']) + '\nthis.f = { boardOpenSweep, BOARD_OPEN };', ctx);
  return { ...ctx.f, ctx, document, posts };
}
const tick = () => new Promise((r) => setImmediate(r));
const T0 = 1_000_000;

test('sends only on a visible tab with the focus', async () => {
  const { boardOpenSweep, document, posts } = load();
  document.visibilityState = 'hidden';
  assert.equal(boardOpenSweep(T0), false);
  document.visibilityState = 'visible';
  document.focused = false;
  assert.equal(boardOpenSweep(T0), false, 'a window behind another app');
  assert.equal(posts.length, 0);
  document.focused = true;
  assert.equal(boardOpenSweep(T0), true, 'control: visible and focused sends');
  await tick();
  assert.deepEqual(posts, [{ url: '/api/board-open', method: 'POST' }]);
});

test('at most once a minute while the board stays open', async () => {
  const { boardOpenSweep, posts } = load();
  boardOpenSweep(T0);
  await tick();
  assert.equal(boardOpenSweep(T0 + 5000), false);
  assert.equal(boardOpenSweep(T0 + 59 * 1000), false);
  assert.equal(boardOpenSweep(T0 + 60 * 1000), true, 'a minute later');
  await tick();
  assert.equal(posts.length, 2);
});

test('a failure waits its minute too, and three in a row stop the timer', async () => {
  const { boardOpenSweep, ctx, posts, BOARD_OPEN } = load();
  ctx.answer = { status: 403, text: () => Promise.resolve('{}') };
  for (let i = 0; i < 3; i++) {
    assert.equal(boardOpenSweep(T0 + i * 60 * 1000), true, 'try ' + (i + 1));
    await tick(); await tick();
    assert.equal(boardOpenSweep(T0 + i * 60 * 1000 + 1000), false, 'not again within the minute');
  }
  assert.equal(BOARD_OPEN.fails, 3);
  ctx.answer = null;
  assert.equal(boardOpenSweep(T0 + 10 * 60 * 1000), false, 'the timer has given up');
  assert.equal(posts.length, 3);
  BOARD_OPEN.fails = 0;   // what the tab coming back and the focus listener do (pinned in the wiring test)
  assert.equal(boardOpenSweep(T0 + 11 * 60 * 1000), true, 'sends again once the tab comes back');
});

test('a success after a failure clears the count', async () => {
  const { boardOpenSweep, ctx, BOARD_OPEN } = load();
  ctx.answer = { status: 500, text: () => Promise.resolve('{}') };
  boardOpenSweep(T0);
  await tick(); await tick();
  assert.equal(BOARD_OPEN.fails, 1);
  ctx.answer = null;
  boardOpenSweep(T0 + 60 * 1000);
  await tick(); await tick();
  assert.equal(BOARD_OPEN.fails, 0);
});

test('wired: every five seconds, on the tab coming back and on focus (each clearing the failures), and once at load; it draws nothing', () => {
  assert.match(SCRIPT, /\nsetInterval\(boardOpenSweep, 5000\);\n/);
  assert.match(SCRIPT, /addEventListener\('visibilitychange', \(\) => \{ if \(!document\.hidden\) \{ BOARD_OPEN\.fails = 0; boardOpenSweep\(\); \} \}\)/);
  assert.match(SCRIPT, /\nwindow\.addEventListener\('focus', \(\) => \{ BOARD_OPEN\.fails = 0; boardOpenSweep\(\); \}\);\n/);
  assert.match(SCRIPT, /\nboardOpenSweep\(\);\n/);
  // Agent-facing only (the 12-17 simplification ruling): the page never reads the time back.
  assert.doesNotMatch(SCRIPT, /personBoardOpenAt/);
  assert.equal(SCRIPT.split('/api/board-open').length - 1, 1, 'the one POST in boardOpenSweep, and no read of it');
});
