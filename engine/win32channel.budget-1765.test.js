'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * #1765 item 4: the helper's connect, owner check and conversation spend ONE budget (the conversation's bound
 * plus the check's bound), so a slow check can no longer push the helper past the time say() gives it, where
 * it would be killed and read as "unsure". With nothing left before the request is written, the answer is a
 * definite no and nothing reaches the channel. Driven on every platform against a unix socket (or a named pipe
 * on Windows), with the owner answer handed in through the `checkServer` seam.
 *
 *   node --test engine/win32channel.budget-1765.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const net = require('node:net');
const path = require('node:path');

const SANDBOX = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'wb1765-')));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
const channel = require('./win32channel');

const ME = 'S-1-5-21-1111111111-2222222222-3333333333-1001';
let seq = 0;
function address() {
  seq += 1;
  return process.platform === 'win32' ? '\\\\.\\pipe\\kosmos-test-budget-' + process.pid + '-' + seq : path.join(SANDBOX, 'sock-' + seq);
}
const open = [];
test.after(() => { for (const s of open) { try { s.close(); } catch { /* gone */ } } });

/** A holder that records every byte and never answers. */
async function silent() {
  const addr = address();
  const got = [];
  const srv = net.createServer((sock) => { sock.on('error', () => {}); sock.on('data', (c) => got.push(c.toString('utf8'))); });
  await new Promise((res) => srv.listen(addr, res));
  open.push(srv);
  return { addr, got };
}
function ask(name, pipe, opts) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    channel.clientMain(name, 'hello', Object.assign({ pipe, onDone: (v) => resolve({ v, ms: Date.now() - t0 }) }, opts));
  });
}
const mine = (ms) => () => new Promise((res) => setTimeout(() => res({ owner: ME, me: ME }), ms));
/* kosmos#5727: how early a Node timer may fire when measured with Date.now. The conversation's bound is a socket timer
   (libuv), which counts from the loop's cached time, so it can end a millisecond or so before Date.now says the bound
   is up: main's run on 01-01 read 249 on the 250 ms bound. A lower bound on a measured time allows this much, and no
   more: a conversation cut short by a real fault is far shorter than this. */
const TIMER_EARLY_MS = 5;

test('a check that uses the whole budget ends in a definite no, and nothing is written', async () => {
  const h = await silent();
  const r = await ask('budget-a', h.addr, { timeoutMs: 300, checkBudgetMs: 300, checkServer: mine(650) });
  assert.equal(r.v.ok, false);
  assert.notEqual(r.v.unsure, true, 'nothing was written, so it is a definite no');
  assert.match(r.v.because, /used up the time we had, so we did not type anything/);
  assert.equal(h.got.join(''), '', 'the channel received nothing');
});

test('a slow check leaves the conversation only what is left of the budget', async () => {
  const h = await silent();
  // Budget 6000 + 6000 = 12000 ms; the check takes ~8000, so the conversation may wait only ~4000 (2500 ms over
  // the 1500 ms floor), not its own 6000 (which would end near 14000 ms, the old behaviour): about 1 s each side.
  const r = await ask('budget-b', h.addr, { timeoutMs: 6000, checkBudgetMs: 6000, checkServer: mine(8000) });
  assert.equal(r.v.ok, false);
  assert.equal(r.v.unsure, true, 'the request was written and nothing came back');
  assert.match(h.got.join(''), /"type":"say"/);
  assert.ok(r.ms < 13000, 'the helper ended within its 12000 ms budget, took ' + r.ms + ' ms');
});

test('control: a fast check leaves the conversation its whole bound', async () => {
  const h = await silent();
  const r = await ask('budget-c', h.addr, { timeoutMs: 1000, checkBudgetMs: 1000, checkServer: mine(10) });
  assert.equal(r.v.unsure, true);
  assert.ok(r.ms >= 1000 - TIMER_EARLY_MS, 'the conversation waited its full 1000 ms, took ' + r.ms + ' ms');
});

test('the budget is read from the clock seam, not the wall: a check that took "forever" by the seam is a definite no', async () => {
  const h = await silent();
  let t = 1000;
  const r = await ask('budget-d', h.addr, {
    timeoutMs: 300, checkBudgetMs: 300, now: () => t,
    checkServer: () => { t += 10000; return Promise.resolve({ owner: ME, me: ME }); },
  });
  assert.equal(r.v.ok, false);
  assert.notEqual(r.v.unsure, true);
  assert.equal(h.got.join(''), '');
});

test('a sliver of time left after the check writes nothing: a definite no, never a likely "unsure"', async () => {
  const h = await silent();
  // Budget 1000 + 1000 = 2000 ms; the check takes ~1700, leaving ~300, under the 500 ms floor.
  const r = await ask('budget-f', h.addr, { timeoutMs: 1000, checkBudgetMs: 1000, checkServer: mine(1700) });
  assert.equal(r.v.ok, false);
  assert.notEqual(r.v.unsure, true);
  assert.equal(h.got.join(''), '', 'the channel received nothing');
});

test('control: with no owner check (off Windows by default) the conversation keeps its own bound', async () => {
  const h = await silent();
  const r = await ask('budget-e', h.addr, { timeoutMs: 250, checkServer: null });
  assert.equal(r.v.unsure, true);
  assert.ok(r.ms >= 250 - TIMER_EARLY_MS && r.ms < 250 + 400, 'took ' + r.ms + ' ms');
});
