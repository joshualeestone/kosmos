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

// The footprint is a macOS child process: every test but its own stands in "not macOS", so it reads null at once.
test.beforeEach(() => selfmemory.setFootprintForTests({ platform: 'linux' }));
test.afterEach(() => { selfmemory.setUsageForTests(null); selfmemory.setFootprintForTests(); });

test('#10380: read() gives the five numbers in whole MiB', () => {
  selfmemory.setUsageForTests(() => ({ rss: 5500 * MIB + 10, heapTotal: 300 * MIB, heapUsed: 260.6 * MIB, external: 4800 * MIB, arrayBuffers: 4700 * MIB }));
  assert.deepEqual(selfmemory.read(), { rss: 5500, heapUsed: 261, heapTotal: 300, external: 4800, arrayBuffers: 4700, footprint: null });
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
  assert.deepEqual(selfmemory.read(), { rss: null, heapUsed: 1, heapTotal: null, external: null, arrayBuffers: 2, footprint: null });
  assert.match(selfmemory.line(), /^board memory: \? MiB resident \(compressed pages not counted\); JavaScript heap 1 of \? MiB; outside the heap \? MiB, of it buffers 2 MiB$/);
});

test('#10380: the log line names where the memory sits', () => {
  const s = selfmemory.line({ rss: 5500, heapUsed: 261, heapTotal: 300, external: 4800, arrayBuffers: 4700 });
  assert.equal(s, 'board memory: 5500 MiB resident (compressed pages not counted); JavaScript heap 261 of 300 MiB; outside the heap 4800 MiB, of it buffers 4700 MiB');
  assert.ok(!s.includes(String.fromCharCode(0x2014)), 'no em dash in a line a person may read');
});

/* Review 1: on 12-07 rss read 0.4 GiB while macOS's footprint was 5.4 GiB (compressed pages), so the board reads its
   footprint too. These stand in the footprint tool; the last one asks the real one, on a Mac only. */
test('#10380 review 1: footprint is read in the background, kept, and asked again only after a minute', () => {
  const asked = [];
  selfmemory.setFootprintForTests({ platform: 'darwin', run: (done) => asked.push(done) });
  selfmemory.setUsageForTests(() => ({ rss: 400 * MIB, heapTotal: 300 * MIB, heapUsed: 260 * MIB, external: 20 * MIB, arrayBuffers: 10 * MIB }));
  assert.equal(selfmemory.read().footprint, null, 'nothing known before the first answer: read() does not wait');
  assert.equal(asked.length, 1, 'one read started');
  assert.equal(selfmemory.read().footprint, null);
  assert.equal(asked.length, 1, 'no second read while one is out');
  asked[0]('node [1]: 64-bit    Footprint: 5.4 GB (16384 bytes per page)\n    phys_footprint: 5.4 GB\n    phys_footprint_peak: 6 GB\n');
  const m = selfmemory.read();
  assert.equal(m.footprint, 5530, '5.4 GB as whole MiB');
  assert.equal(m.rss, 400, 'rss still its own number');
  assert.equal(asked.length, 1, 'kept for a minute: no new read');
  assert.equal(selfmemory.FOOTPRINT_EVERY_MS, 60000);
  assert.equal(selfmemory.line(m), 'board memory: 400 MiB resident (compressed pages not counted); JavaScript heap 260 of 300 MiB; outside the heap 20 MiB, of it buffers 10 MiB; footprint 5530 MiB (what Activity Monitor shows, compressed pages counted)');
});

test('#10380 review 1: a footprint that cannot be read is null, never a stale number', () => {
  const asked = [];
  selfmemory.setFootprintForTests({ platform: 'darwin', run: (done) => asked.push(done) });
  selfmemory.read();
  asked[0]('phys_footprint: 900 MB');
  assert.equal(selfmemory.read().footprint, 900);
  selfmemory.setFootprintForTests({ platform: 'darwin', run: (done) => done(null) });   // the tool failed
  assert.equal(selfmemory.read().footprint, null);
  selfmemory.setFootprintForTests({ platform: 'darwin', run: () => { throw new Error('no tool'); } });
  assert.equal(selfmemory.read().footprint, null, 'a throw is caught');
  assert.equal(selfmemory.parseFootprint('no such line'), null);
  assert.equal(selfmemory.parseFootprint('phys_footprint: 900 KB'), 1);
});

/* Both arms run, so no runner skips it (tools.node-platform-10135.test.js names this file as read): on a Mac the real
   tool answers for this process; anywhere else read() starts nothing and the footprint stays null. */
test('#10380 review 1: the real footprint: a number on a Mac, null elsewhere', async () => {
  selfmemory.setFootprintForTests();   // the real tool and the real platform
  selfmemory.read();
  if (process.platform === 'darwin') {
    let m;
    await until(() => { m = selfmemory.read(); return Number.isInteger(m.footprint); });
    assert.ok(m.footprint > 0, 'a running process has a footprint: ' + m.footprint);
  } else {
    assert.equal(selfmemory.read().footprint, null, 'off a Mac there is no footprint, and nothing is started');
  }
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
