'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * test-support/board-child.js (#3607): the escalation paths the boot tests
 * never reach, because a real board honours SIGTERM. Lives at the root because
 * tools/run-tests.sh globs `engine/*.test.js *.test.js` (#1934).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { skipOnWin32 } = require('./test-support/skip-on-win32');   // kosmos#8378
const { spawn } = require('node:child_process');
const { EventEmitter } = require('node:events');
const { stopBoard, runUntilBanner, whyNoBanner, BANNER_TIMEOUT_MS } = require('./test-support/board-child');

const node = (script) => spawn(process.execPath, ['-e', script], { stdio: ['ignore', 'pipe', 'pipe'] });
const started = (child) => new Promise((r) => child.stdout.once('data', r));

test('a child that already exited resolves dead at once', async () => {
  const child = node('0');
  await new Promise((r) => child.once('exit', r));
  const t = Date.now();
  assert.equal(await stopBoard(child), true);
  assert.ok(Date.now() - t < 200, 'waited on a child that was already gone');
});

test('a child that honours SIGTERM is dead when stopBoard resolves', async () => {
  const child = node("process.stdout.write('up'); setInterval(() => {}, 1000)");
  await started(child);
  assert.equal(await stopBoard(child), true);
  assert.equal(child.signalCode, 'SIGTERM');
});

test('a child that ignores SIGTERM is SIGKILLed after the grace period', { skip: skipOnWin32('it needs a child that ignores SIGTERM, and Windows has no signals: any kill ends the child at once') }, async () => {
  /* Leaves on its own after 3s, so a missing escalation fails below instead of
     hanging the suite. */
  const child = node("process.on('SIGTERM', () => {}); process.stdout.write('up'); setTimeout(() => process.exit(0), 3000)");
  await started(child);
  const t = Date.now();
  assert.equal(await stopBoard(child, { graceMs: 300, giveUpMs: 5000 }), true);
  const took = Date.now() - t;
  assert.equal(child.signalCode, 'SIGKILL', 'it was not SIGKILLed');
  assert.ok(took >= 290 && took < 2000, `escalation took ${took}ms, expected just past the 300ms grace`);
});

test('a child that never reports an exit gives up and says it is NOT dead', async () => {
  /* A stand-in whose kill() does nothing, so within giveUpMs only the give-up
     can end the wait. */
  const child = Object.assign(new EventEmitter(), { pid: -1, exitCode: null, signalCode: null, kill() {} });
  /* A late 'exit' at 1.5s, so a missing give-up fails below instead of hanging. */
  const late = setTimeout(() => child.emit('exit'), 1500);
  const logged = [];
  const realError = console.error;
  console.error = (m) => logged.push(m);
  const t = Date.now();
  let dead;
  try { dead = await stopBoard(child, { graceMs: 50, giveUpMs: 300 }); } finally { console.error = realError; }
  const took = Date.now() - t;
  clearTimeout(late);
  assert.equal(dead, false);
  assert.match(logged.join('\n'), /did not report an exit within 300ms/, 'the give-up was silent');
  assert.ok(took >= 290 && took < 1000, `gave up after ${took}ms, expected about 300ms`);
});

test('a grandchild holding the pipes does not hold stopBoard open', async () => {
  const child = node("require('child_process').spawn('sleep', ['3'], { stdio: 'inherit' }); process.stdout.write('up'); setInterval(() => {}, 1000)");
  await started(child);
  const t = Date.now();
  assert.equal(await stopBoard(child, { giveUpMs: 2500 }), true);
  assert.ok(Date.now() - t < 2000, 'waited on the grandchild, not the board');
});

test('runUntilBanner returns early, with the output, when the board dies before its banner', async () => {
  const child = node("process.stderr.write('cannot start'); process.exit(3)");
  const t = Date.now();
  const r = await runUntilBanner(child, { timeoutMs: 5000 });
  assert.ok(Date.now() - t < 2000, 'sat out the banner timeout for a board that had already died');
  assert.equal(r.dead, true);
  assert.match(r.err, /cannot start/);
});

// kosmos#10365: the result says how the wait ended, and whyNoBanner turns that into a failure that says why.
test('runUntilBanner says how the wait ended: exit (with its code), timeout, or banner', async () => {
  const died = await runUntilBanner(node("process.stderr.write('cannot start'); process.exit(3)"), { timeoutMs: 5000 });
  assert.equal(died.ended, 'exit');
  assert.equal(died.code, 3);
  const msg = whyNoBanner(died, 'the board must start');
  assert.match(msg, /^the board must start: the board exited before its start line \(code 3\)/);
  assert.match(msg, /stderr: cannot start/);

  const t = Date.now();
  const slow = await runUntilBanner(node("process.stdout.write('reporting hooks: left alone\\n'); setInterval(() => {}, 1000)"), { timeoutMs: 400 });
  assert.ok(Date.now() - t >= 390, 'gave up before its timeout');
  assert.equal(slow.ended, 'timeout');
  assert.ok(slow.waitedMs >= 390 && slow.waitedMs < 2000, `waited ${slow.waitedMs} ms`);
  assert.equal(slow.dead, true);
  assert.match(whyNoBanner(slow), /^no start line after \d+ ms \(the limit, \d+ ms here\); stderr: \(nothing\); stdout: reporting hooks: left alone$/);

  const up = await runUntilBanner(node("process.stdout.write('Kosmos on http://127.0.0.1:1\\n'); setInterval(() => {}, 1000)"), { timeoutMs: 5000 });
  assert.equal(up.ended, 'banner');
  assert.equal(up.dead, true);
});

test('the banner wait is longer on Windows, and the same as before elsewhere', () => {
  assert.equal(BANNER_TIMEOUT_MS, process.platform === 'win32' ? 30000 : 8000);
});
