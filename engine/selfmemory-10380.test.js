'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/* kosmos#10380: the board says how much memory it holds, and where (heap or outside it). */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const selfmemory = require('./selfmemory');

const MIB = 1024 * 1024;

/* Waits until cond() holds, or fails after 10 s (never a fixed sleep, so a busy machine slows it, never fails it). */
async function until(cond, ms = 10000) {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) assert.fail('timed out waiting');
    await new Promise((r) => setTimeout(r, 5));
  }
}

test.afterEach(() => selfmemory.setUsageForTests(null));

test('#10380: read() gives the five numbers in whole MiB', () => {
  selfmemory.setUsageForTests(() => ({ rss: 5500 * MIB + 10, heapTotal: 300 * MIB, heapUsed: 260.6 * MIB, external: 4800 * MIB, arrayBuffers: 4700 * MIB }));
  assert.deepEqual(selfmemory.read(), { rss: 5500, heapUsed: 261, heapTotal: 300, external: 4800, arrayBuffers: 4700 });
});

test('#10380: read() on this process is real and consistent', () => {
  const m = selfmemory.read();
  for (const k of ['rss', 'heapUsed', 'heapTotal', 'external', 'arrayBuffers']) assert.ok(Number.isInteger(m[k]) && m[k] >= 0, k + ' is ' + m[k]);
  assert.ok(m.rss > 0, 'a running process holds some memory');
  assert.ok(m.heapUsed <= m.heapTotal, 'used heap within the heap');
});

test('#10380: read() never throws, and says null when the runtime cannot answer', () => {
  selfmemory.setUsageForTests(() => { throw new Error('no'); });
  assert.equal(selfmemory.read(), null);
  assert.equal(selfmemory.line(), 'board memory: could not be read');
  selfmemory.setUsageForTests(() => ({ rss: -1, heapTotal: NaN, heapUsed: 1 * MIB, external: undefined, arrayBuffers: 2 * MIB }));
  assert.deepEqual(selfmemory.read(), { rss: null, heapUsed: 1, heapTotal: null, external: null, arrayBuffers: 2 });
  assert.match(selfmemory.line(), /^board memory: \? MiB resident \(compressed pages not counted\); JavaScript heap 1 of \? MiB; outside the heap \? MiB, of it buffers 2 MiB$/);
});

test('#10380: the log line names where the memory sits', () => {
  const s = selfmemory.line({ rss: 5500, heapUsed: 261, heapTotal: 300, external: 4800, arrayBuffers: 4700 });
  assert.equal(s, 'board memory: 5500 MiB resident (compressed pages not counted); JavaScript heap 261 of 300 MiB; outside the heap 4800 MiB, of it buffers 4700 MiB');
  assert.ok(!s.includes(String.fromCharCode(0x2014)), 'no em dash in a line a person may read');
});

test('#10380: startHourly writes once at once, then on every tick, and stops', async () => {
  selfmemory.setUsageForTests(() => ({ rss: 10 * MIB, heapTotal: 4 * MIB, heapUsed: 3 * MIB, external: 1 * MIB, arrayBuffers: 0 }));
  const got = [];
  const stop = selfmemory.startHourly({ write: (s) => got.push(s), every: 5 });
  assert.equal(got.length, 1, 'one line at start');
  await until(() => got.length >= 3);   // a loaded runner can starve timers: wait for the ticks, with a generous bound
  stop();
  const n = got.length;
  assert.ok(n >= 3, 'a line per tick, got ' + n);
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(got.length, n, 'nothing after stop');
  assert.ok(got.every((s) => s === 'board memory: 10 MiB resident (compressed pages not counted); JavaScript heap 3 of 4 MiB; outside the heap 1 MiB, of it buffers 0 MiB'));
  assert.equal(selfmemory.HOUR_MS, 3600000, 'the real interval is an hour');
});

test('#10380: a write that throws does not stop the series', async () => {
  let calls = 0;
  const stop = selfmemory.startHourly({ write: () => { calls++; throw new Error('log gone'); }, every: 5 });
  await until(() => calls >= 2);
  stop();
  assert.ok(calls >= 2, 'kept ticking after a failed write, calls ' + calls);
});

test('#10380: the server wires both: the status answer and the hourly line, and not the sibling answer', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.match(src, /boardMemory: require\('\.\/engine\/selfmemory'\)\.read\(\),/, 'the status answer carries boardMemory');
  assert.match(src, /require\('\.\/engine\/selfmemory'\)\.startHourly\(\)/, 'the board starts the hourly line');
  const sib = src.slice(src.indexOf('function statusForSibling('), src.indexOf('\n}\n', src.indexOf('function statusForSibling(')));
  assert.ok(sib.length > 200 && !/boardMemory/.test(sib), 'another computer\'s answer does not carry it');
});
