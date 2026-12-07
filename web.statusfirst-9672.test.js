'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#9672 slice 3: the first status poll goes out before the page's start-up reads (EARLY_STATUS), and the first
 * tick() takes its answer instead of asking again. Through Kosmos+ the rail waited on that one answer, queued behind
 * about forty start-up reads: 2.9 s at 300 ms latency, 0.94 s with this (scratch-9672/tl3-*.json).
 * Driven on the page's real tick(), lifted as web.asleepnote-7416.test.js lifts it.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { scriptOf, liftAll, liftConst } = require('./test-support/page');
const { codeOnly } = require('./test-support/code-only');

const HTML = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');
const SCRIPT = scriptOf(HTML);

/* The page's tick() with the poll stubbed: every fetch is counted and refused (a 500 with a sentence), which returns
   quickly through the path that reads the answer. */
function tickWorld() {
  const env = { fetches: 0, timers: [] };
  const el = () => ({ dataset: {}, innerHTML: '', className: '', textContent: '', hidden: true, closest: () => null, querySelector: () => null });
  const refused = () => ({ ok: false, status: 500, json: async () => ({ error: 'tmux could not be read' }) });
  const ctx = vm.createContext({
    Date, Math, Number, String, Error, Promise, AbortController,
    clearTimeout() {}, setTimeout(fn) { env.timers.push(fn); return env.timers.length; },
    fetch: () => { env.fetches += 1; return Promise.resolve(refused()); },
    relaySignedOut: () => false, document: { getElementById: el }, INSTR_EPOCH: 0, setNavBadge() {},
    deviceOffline: () => false, paintOfflineNote() {}, paintRestartScreen() {}, paintReconnecting() {},
  });
  vm.runInContext('var BOARD_LOOKED = true, BOARD_MISSES = 0, LAST_STATUS_OK_AT = null, STATUS_FIRST_MISS_AT = null, BOARD_LOOK_FAILED, BOARD_NEEDS_SIGNIN, BOARD_SIGNED_OUT, BOARD_DEVICE_OFFLINE, STATUS_POLL_FAILED;\n'
    + 'var EARLY_STATUS = null;\n'
    + [liftConst(SCRIPT, 'HEARD_GAP_MS'), liftAll(SCRIPT, ['lastHeardTrusted', 'tick'])].join('\n'), ctx);
  return { ctx, env, refused };
}

test('the first tick takes the early answer and asks nothing; the next tick asks for itself', async () => {
  const w = tickWorld();
  let used = 0;
  w.ctx.EARLY_STATUS = { p: { then(res) { used += 1; res(w.refused()); } }   /* a thenable: counted only when awaited */, ac: { abort() {} }, at: 0 };
  await w.ctx.tick().catch(() => {});
  assert.equal(used, 1, 'the early answer was not read');
  assert.equal(w.env.fetches, 0, 'the first tick asked again, so the early poll saved nothing');
  assert.equal(w.ctx.EARLY_STATUS, null, 'the early answer is used once');
  await w.ctx.tick().catch(() => {});
  assert.equal(w.env.fetches, 1, 'the second tick must ask for itself');
});

test('only the FIRST tick takes it: an early answer left over is never used by a later poll', async () => {
  const w = tickWorld();
  await w.ctx.tick().catch(() => {});   // the first poll, with nothing early
  assert.equal(w.env.fetches, 1, 'CONTROL: with nothing early the first tick asks');
  let used = 0;
  w.ctx.EARLY_STATUS = { p: { then(res) { used += 1; res(w.refused()); } }   /* a thenable: counted only when awaited */, ac: null, at: 0 };
  await w.ctx.tick().catch(() => {});
  assert.equal(used, 0, 'a later poll took an old answer');
  assert.equal(w.env.fetches, 2);
});

test('the first tick\'s time limit ends the early request too', async () => {
  const w = tickWorld();
  let aborted = 0;
  let release;
  w.ctx.EARLY_STATUS = { p: new Promise((res) => { release = res; }), ac: { abort() { aborted += 1; } }, at: 0 };
  const p = w.ctx.tick().catch(() => {});
  await Promise.resolve();
  assert.ok(w.env.timers.length >= 1, 'PRE-CONTROL: the tick set no time limit, so this proves nothing');
  for (const fn of w.env.timers) fn();   // the limit is reached
  assert.equal(aborted, 1, 'the early request kept running after the poll gave up on it');
  release(w.refused());
  await p;
});

test('the page asks for status before its start-up reads, once, and the first tick() is the one that reads it', () => {
  const code = codeOnly(HTML);
  const early = code.indexOf("const asked = fetch('/api/status', ac ?");
  assert.notEqual(early, -1, 'the early status request is gone from the page');
  const roles = code.indexOf("fetch('/api/roles')");
  const worlds = code.indexOf("fetch('/api/worlds/names'");
  for (const [what, i] of [['the roles read', roles], ['the worlds read', worlds]]) {
    assert.ok(i > 0, 'PRE-CONTROL: ' + what + ' not found, so this order says nothing');
    assert.ok(early < i, 'status is asked for after ' + what + ', so it queues behind it');
  }
  assert.ok(code.indexOf('X-Kosmos-Board-Page') < early, 'asked before the fetch wrapper, so it would not carry the board-page header');
  assert.equal((code.match(/let EARLY_STATUS = /g) || []).length, 1);
});

/* The page's own early block, run with stubbed fetches: the answer waits for the bundle (or the cap), never longer. */
function earlyBlock() {
  const code = codeOnly(HTML);
  const from = code.indexOf('const AVATAR_BUNDLE_WAIT_MS = ');
  const to = code.indexOf('})();', from) + '})();'.length;
  assert.ok(from > 0 && to > from, 'the early block moved');
  return code.slice(from, to);
}
async function runEarly({ bundle }) {
  const timers = [];
  const ctx = vm.createContext({
    Promise, Date, AbortController,
    setTimeout(fn) { timers.push(fn); return timers.length; },
    fetch: () => Promise.resolve({ ok: true, tag: 'status' }),
    AVATAR_BUNDLE_READY: bundle,
  });
  vm.runInContext(earlyBlock().replace('let EARLY_STATUS', 'var EARLY_STATUS').replace('const AVATAR_BUNDLE_WAIT_MS', 'var AVATAR_BUNDLE_WAIT_MS'), ctx);
  let got = null;
  ctx.EARLY_STATUS.p.then((r) => { got = r; });
  for (let i = 0; i < 5; i += 1) await Promise.resolve();
  return { ctx, timers, got: () => got, flush: async () => { for (let i = 0; i < 5; i += 1) await Promise.resolve(); } };
}

test('the early answer is handed over only once the bundle has settled', async () => {
  let settle;
  const r = await runEarly({ bundle: new Promise((res) => { settle = res; }) });
  assert.equal(r.got(), null, 'status was handed over while the bundle was still on its way, so the first paint uses the route');
  settle();
  await r.flush();
  assert.equal(r.got() && r.got().tag, 'status');
});

test('a bundle that never settles holds the first answer only until the cap', async () => {
  const r = await runEarly({ bundle: new Promise(() => {}) });
  assert.equal(r.got(), null);
  assert.equal(r.timers.length, 1, 'PRE-CONTROL: one cap timer');
  assert.equal(r.ctx.AVATAR_BUNDLE_WAIT_MS, 1500);
  r.timers[0]();
  await r.flush();
  assert.equal(r.got() && r.got().tag, 'status', 'a stuck bundle held the board\'s first paint');
});

test('with no bundle at all (an old browser) the early answer is not held', async () => {
  const r = await runEarly({ bundle: null });
  assert.equal(r.got() && r.got().tag, 'status');
  assert.equal(r.timers.length, 0);
});

