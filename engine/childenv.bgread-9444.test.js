'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#9444: an open waits for the registry read at most personEnvReadMs, and the read itself runs on in the
   background and fills the cache. Before, the read was killed at the wait limit, so a computer whose PowerShell always
   starts slower than that never got its registry environment. The PowerShell read is stood in for by a fake with a
   chosen delay, so this runs on every platform. */
const test = require('node:test');
const assert = require('node:assert/strict');
const childenv = require('./childenv');

const MARK = 'KOSMOS_9444_FROM_REGISTRY';
const REG = { sys: [{ n: MARK, v: 'yes', t: 'String' }], user: [], vol: [] };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const has = (env) => Object.keys(env).some((k) => k === MARK);

function fakeRead(delayMs, result = REG) {
  const f = async () => { f.calls++; await sleep(delayMs); if (result instanceof Error) throw result; return result; };
  f.calls = 0;
  return f;
}

test.afterEach(() => {
  childenv.setPersonEnvRegistryReadForTests(null);
  childenv.setPersonEnvReadTimeoutForTests(8000);
});

test('#9444: a read slower than the wait still fills the cache, and the next open has the registry', async () => {
  const read = fakeRead(300);
  childenv.setPersonEnvRegistryReadForTests(read);
  childenv.setPersonEnvReadTimeoutForTests(50);
  const first = await childenv.winPersonEnvAsync({ ...process.env });
  assert.equal(has(first), false, 'the first open stopped waiting and used the list');
  await sleep(400);   // the read ends in the background
  const second = await childenv.winPersonEnvAsync({ ...process.env });
  assert.equal(has(second), true, 'the read that outlived the wait was kept, so this open has the registry');
  assert.equal(read.calls, 1, 'one read, not one per open');
});

test('#9444: opens while a read is running share it (no second PowerShell)', async () => {
  const read = fakeRead(300);
  childenv.setPersonEnvRegistryReadForTests(read);
  childenv.setPersonEnvReadTimeoutForTests(50);
  await Promise.all([childenv.winPersonEnvAsync({ ...process.env }), childenv.winPersonEnvAsync({ ...process.env })]);
  await childenv.winPersonEnvAsync({ ...process.env });
  assert.equal(read.calls, 1);
});

test('#9444: a read faster than the wait is used at once, without waiting out the limit', async () => {
  childenv.setPersonEnvRegistryReadForTests(fakeRead(10));
  childenv.setPersonEnvReadTimeoutForTests(5000);
  const t0 = Date.now();
  const env = await childenv.winPersonEnvAsync({ ...process.env });
  assert.equal(has(env), true);
  assert.ok(Date.now() - t0 < 2500, 'the open waited out the limit instead of the read: ' + (Date.now() - t0) + ' ms');
});

test('#9444: a read that fails gives the list and never rejects', async () => {
  childenv.setPersonEnvRegistryReadForTests(fakeRead(10, new Error('powershell broke')));
  childenv.setPersonEnvReadTimeoutForTests(1000);
  const env = await childenv.winPersonEnvAsync({ ...process.env });
  assert.equal(has(env), false);
});

test('#9444 review 1: once one open has waited the limit on a read, the next open does not wait on it again', async () => {
  const read = fakeRead(400);
  childenv.setPersonEnvRegistryReadForTests(read);
  childenv.setPersonEnvReadTimeoutForTests(100);
  await childenv.winPersonEnvAsync({ ...process.env });   // waits the 100 ms, then the list
  const t0 = Date.now();
  const second = await childenv.winPersonEnvAsync({ ...process.env });
  assert.ok(Date.now() - t0 < 80, 'the second open waited on the same read again: ' + (Date.now() - t0) + ' ms');
  assert.equal(has(second), false);
  assert.equal(read.calls, 1);
  assert.match(String((childenv.lastPersonEnvReadForTests() || {}).why), /still running after 100 ms/);
});

test('#9444 review 1: a read slower than the wait that then fails is remembered as failed (no new read at once)', async () => {
  const read = fakeRead(200, new Error('powershell broke late'));
  childenv.setPersonEnvRegistryReadForTests(read);
  childenv.setPersonEnvReadTimeoutForTests(50);
  await childenv.winPersonEnvAsync({ ...process.env });
  await sleep(300);
  const env = await childenv.winPersonEnvAsync({ ...process.env });
  assert.equal(has(env), false);
  assert.equal(read.calls, 1, 'a failed read is cached for a minute, so no second PowerShell starts');
});
