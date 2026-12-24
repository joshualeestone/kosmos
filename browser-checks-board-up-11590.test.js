'use strict';
/**
 * kosmos#11590: docs/browser-checks/lib-board-up.js waits for a board by asking it, and no check goes back to sleeping
 * a fixed time after it starts one. The boards here are small node servers, so no browser is needed.
 *
 *   node --test browser-checks-board-up-11590.test.js
 */
require('./test-support/tmpscope');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');
const { spawn } = require('node:child_process');
const { boardUp } = require('./docs/browser-checks/lib-board-up.js');

const CHECKS = path.join(__dirname, 'docs', 'browser-checks');
const freePort = () => new Promise((done) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => done(port)); }); });
const board = (code) => spawn(process.execPath, ['-e', code], { stdio: 'ignore' });
const ended = (srv) => new Promise((done) => { if (srv.exitCode !== null || srv.signalCode !== null) done(); else srv.once('exit', done); });

test('a board slower than the old 1200 ms sleep is waited for, through refusals and a 503', async () => {
  /* kosmos#11815: the port is free when picked and bound only at 1500 ms; another test in the shard can take it between.
     A stranger's 200 is not taken (the board names itself, and only its own answer counts); a stranger still holding the
     port at 1500 ms makes the board exit 7, and the test starts again on another port. */
  for (let attempt = 1; ; attempt += 1) {
    const port = await freePort();
    const me = `board-${process.pid}-${Date.now()}-${Math.random()}`;
    const srv = board(`const from = Date.now(); setTimeout(() => require('node:http').createServer((q, r) => { r.statusCode = q.url !== '/api/status' ? 404 : Date.now() - from < 2000 ? 503 : 200; r.end(JSON.stringify({ board: ${JSON.stringify(me)} })); }).on('error', () => process.exit(7)).listen(${port}, '127.0.0.1'), 1500)`);
    const from = Date.now();
    try {
      await boardUp(srv, port, { isMine: (body) => body.includes(me) });
    } catch (e) {
      srv.kill(); await ended(srv);
      if (attempt < 3 && /stopped before it answered \(exit 7,/.test(e.message)) continue;   // the port was taken: try another
      throw e;
    }
    try {
      assert.ok(Date.now() - from >= 1500, 'it returned before the board could have answered');
      assert.equal((await fetch(`http://127.0.0.1:${port}/api/status`)).status, 200);
      assert.equal(srv.exitCode, null, 'a board that answered was stopped');
    } finally { srv.kill(); await ended(srv); }
    return;
  }
});

test('a stranger that answers 200 on the port while the board is starting is not taken for it', async () => {
  const stranger = require('node:http').createServer((q, r) => r.end('{"board":"someone-else"}'));
  await new Promise((done) => stranger.listen(0, '127.0.0.1', done));   // takes its own port: nothing needs it sooner
  const { port } = stranger.address();
  const srv = board('setInterval(() => {}, 1000)');   // alive, never binds: only the stranger answers
  const srv2 = board('setInterval(() => {}, 1000)');
  let asked = 0;
  stranger.on('request', () => { asked++; });
  try {
    await assert.rejects(boardUp(srv, port, { withinMs: 1500, isMine: (body) => body.includes('"board":"mine"') }),
      /did not answer within 1500 ms \(something else answered 200 on its port\)/);
    assert.ok(asked >= 2, `control: the stranger was asked and kept being asked (${asked})`);
    // Control, the case this test guards: with no isMine the stranger's 200 is taken (the race #11815 saw on CI).
    await boardUp(srv2, port, { withinMs: 1500 });
  } finally {
    // Whatever boardUp did, no board outlives the test (a board left running keeps the test process alive).
    for (const b of [srv, srv2]) { b.kill(); await ended(b); }
    stranger.close();
  }
});

test('a stranger that answers slowly is still named when the deadline cuts the last ask short', async () => {
  // Each ask waits 350 ms for the stranger, so the deadline lands mid-ask; that ask's timeout must not hide the reason.
  const stranger = require('node:http').createServer((q, r) => setTimeout(() => r.end('{}'), 350));
  await new Promise((done) => stranger.listen(0, '127.0.0.1', done));
  const srv = board('setInterval(() => {}, 1000)');
  try {
    await assert.rejects(boardUp(srv, stranger.address().port, { withinMs: 1000, isMine: () => false }),
      /did not answer within 1000 ms \(something else answered 200 on its port\)/);
  } finally { srv.kill(); await ended(srv); stranger.close(); }
});

test('a board that ends before it answers is said at once, not at the deadline', async () => {
  const srv = board('process.exit(3)');
  const from = Date.now();
  await assert.rejects(boardUp(srv, await freePort()), /stopped before it answered \(exit 3, signal null\)/);
  assert.ok(Date.now() - from < 30000, 'it waited for the deadline');
});

test('an answer that arrives after the board has ended is not taken: another process holds the port', async () => {
  const port = await freePort();
  const srv = board('setTimeout(() => process.exit(1), 300)');
  const gone = ended(srv);
  let asked = 0;
  const other = require('node:http').createServer((q, r) => { asked++; gone.then(() => r.end('{}')); });   // answers 200, once the board is gone
  await new Promise((done) => other.listen(port, '127.0.0.1', done));
  try { await assert.rejects(boardUp(srv, port), /stopped before it answered \(exit 1/); } finally { other.close(); }
  assert.equal(asked, 1, 'control: the other process was asked, and it answered');
});

test('a board that ends while an ask hangs is said then, not when the ask gives up', async () => {
  const port = await freePort();
  const other = net.createServer(() => {});   // takes the connection, never answers
  await new Promise((done) => other.listen(port, '127.0.0.1', done));
  other.unref();
  const srv = board('setTimeout(() => process.exit(1), 300)');
  const from = Date.now();
  await assert.rejects(boardUp(srv, port, { withinMs: 60000, askMs: 60000 }), /stopped before it answered \(exit 1/);
  assert.ok(Date.now() - from < 30000, 'it waited for the ask');
  other.close();
});

test('a board that stalls on one ask is asked again', async () => {
  const port = await freePort();
  const srv = board(`let n = 0; require('node:http').createServer((q, r) => { if (++n > 1) r.end('{}'); }).listen(${port}, '127.0.0.1')`);
  const from = Date.now();
  try { await boardUp(srv, port, { withinMs: 60000, askMs: 500 }); assert.ok(Date.now() - from < 30000, 'it was not asked again'); } finally { srv.kill(); await ended(srv); }
});

test('a board that never answers fails at the deadline, says why, and is stopped', async () => {
  const srv = board('setInterval(() => {}, 1000)');
  await assert.rejects(boardUp(srv, await freePort(), { withinMs: 400 }), /did not answer within 400 ms \((ECONNREFUSED|TimeoutError)\)/);
  await ended(srv);
  assert.equal(srv.signalCode, process.platform === 'win32' ? srv.signalCode : 'SIGTERM');
});

test('a board that cannot be started is said in words', async () => {
  const port = await freePort();   // first: the failure is told on the next tick, and a check calls boardUp in the same one
  const srv = spawn(path.join(CHECKS, 'no-such-program'), [], { stdio: 'ignore' });
  await assert.rejects(boardUp(srv, port), /could not be started: .*ENOENT/);
});

/* A fixed wait as a statement of its own, of a second or more, in the 25 lines after a check starts server.js. A poll's
   short pause between asks is not one. */
const SLEEP = /^\s*await new Promise\(\(?(\w+)\)? => setTimeout\(\1, ?(\d[\d_]*)\)\);/;
function bootSleeps(src) {
  const lines = src.split('\n');
  const out = [];
  lines.forEach((line, i) => {
    if (!/\bspawn\(/.test(line) || !/server\.js/.test(lines.slice(i, i + 3).join('\n'))) return;
    lines.slice(i + 1, i + 26).forEach((l, k) => { const m = SLEEP.exec(l); if (m && Number(m[2].replace(/_/g, '')) >= 1000) out.push(i + k + 2); });
  });
  return out;
}
test('no check sleeps a fixed time after it starts its board', () => {
  const was = "const srv = spawn('node', ['server.js'], {\n  stdio: 'ignore',\n});\nawait new Promise((r) => setTimeout(r, 1200));\n";
  assert.deepEqual(bootSleeps(was), [4], 'control: the old shape is seen');
  assert.deepEqual(bootSleeps(was.replace('1200', '200')), [], 'control: a poll\'s pause is not one');
  const files = fs.readdirSync(CHECKS).filter((f) => f.endsWith('.js'));
  const using = files.filter((f) => /await boardUp\(/.test(fs.readFileSync(path.join(CHECKS, f), 'utf8')));
  assert.ok(using.length >= 20, `only ${using.length} checks wait with boardUp`);
  const bad = files.flatMap((f) => bootSleeps(fs.readFileSync(path.join(CHECKS, f), 'utf8')).map((n) => `${f}:${n}`));
  assert.deepEqual(bad, [], 'use boardUp(srv, PORT) from docs/browser-checks/lib-board-up.js');
});
