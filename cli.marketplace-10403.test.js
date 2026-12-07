'use strict';
/**
 * kosmos#10403 slice B: `kosmos marketplace on|off|status`, the person's switch (PUT/GET /api/marketplace-setting,
 * board token, never an agent token).
 *
 * Harness as cli.connections-4451.test.js: an in-process stub answering the CLI's own health check with a page
 * containing "Kosmos", and ASYNC child processes (a synchronous one blocks the stub's event loop).
 */
require('./test-support/tmpscope');   // #4273: first, so every temp dir this file makes is contained and removed
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { scaleBudget } = require('./test-support/eventually');   // #5727 Group C: scale the CLI kill budget by host load (floor 1 so CI is byte-identical)
/* #4796: the CLI reads the board token from the data root. A fresh one here, so the live board's token never
   travels to this test's stub board. */
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-cli-marketplace-10403-'));
process.on('exit', () => { try { fs.rmSync(DATA, { recursive: true, force: true }); } catch { /* best effort */ } });
// The CLI reads board.token from store.ROOT under this data root; ask store where that is rather than assume it.
process.env.AGENT_WORKFORCE_DATA = DATA;
const ROOT = require('./engine/store').ROOT;
fs.mkdirSync(ROOT, { recursive: true });
fs.writeFileSync(path.join(ROOT, 'board.token'), 'board-tok-10403\n', { mode: 0o600 });

const CLI = path.join(__dirname, 'install', 'kosmos');
const SKIP_POSIX_SHELL = require('./test-support/skip-on-win32').skipOnWin32('it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do');   // kosmos#8378

function withStub(answers, fn) {
  const seen = [];
  const server = http.createServer((req, res) => {
    req.on('data', () => {});
    req.on('end', () => {
      seen.push({ method: req.method, url: req.url, headers: req.headers });
      const a = answers[req.method + ' ' + req.url];
      if (a && typeof a.raw === 'string') { res.writeHead(a.status || 200, { 'content-type': 'text/html' }); return res.end(a.raw); }
      if (a) { res.writeHead(a.status || 200, { 'content-type': 'application/json' }); return res.end(JSON.stringify(a.json)); }
      res.writeHead(200, { 'content-type': 'text/html' });
      res.end('<title>Kosmos</title>Agent Workforce');
    });
  });
  return new Promise((resolve, reject) => {
    server.listen(0, '127.0.0.1', async () => {
      let failure = null;
      try { await fn(server.address().port, seen); } catch (e) { failure = e; }
      server.close(() => (failure ? reject(failure) : resolve()));
    });
  });
}

function cli(port, args, extraEnv = {}) {
  return new Promise((resolve, reject) => {
    const env = { ...process.env, AGENT_WORKFORCE_DATA: DATA, KOSMOS_PORT: String(port) };
    delete env.KOSMOS_AGENT_TOKEN;   // the caller's own agent token never reaches this test's stub
    Object.assign(env, extraEnv);    // ...unless an arm sets one on purpose
    const child = spawn(CLI, args, { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { out += d; });
    const killMs = scaleBudget(20000);
    const t = setTimeout(() => child.kill('SIGKILL'), killMs);
    child.on('close', (code, sig) => {
      clearTimeout(t);
      const r = { code, out };
      /* #3628: a killed CLI has no exit code; it must fail the test, never read as one. */
      if (typeof r.code !== 'number') { reject(new Error('the CLI gave no exit code (' + sig + '): killed by the ' + killMs + 'ms kill budget (#5727 scales it by host load). ' + out)); return; }
      resolve(r);
    });
  });
}


const ROUTE = '/api/marketplace-setting';

test('#10403: on and off PUT the setting with the board token and say what changed', { skip: SKIP_POSIX_SHELL }, () => withStub({ ['PUT ' + ROUTE]: { json: { on: true, ok: true } } }, async (port, seen) => {
  // An agent's session carries KOSMOS_AGENT_TOKEN; the person's setting must still go with the board token only.
  const r = await cli(port, ['marketplace', 'on'], { KOSMOS_AGENT_TOKEN: 'agent-tok-10403' });
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /The marketplace is on/);
  const q = seen.find((x) => x.method === 'PUT' && x.url === ROUTE);
  assert.ok(q, 'no PUT reached the route');
  assert.equal(q.headers['x-kosmos-board-token'], 'board-tok-10403', 'the board token did not reach the route');
  assert.equal(q.headers['x-kosmos-agent-token'], undefined, 'an agent token went with the person\'s setting');
  assert.ok(!JSON.stringify(q.headers).includes('agent-tok-10403'), 'the agent token travelled in some header');
}));

test('#10403: status reads it; an unreadable setting, a refusal and an old board each say so and exit 1', { skip: SKIP_POSIX_SHELL }, async () => {
  await withStub({ ['GET ' + ROUTE]: { json: { on: false, ok: true } } }, async (port) => {
    const r = await cli(port, ['marketplace', 'status']);
    assert.equal(r.code, 0, r.out); assert.match(r.out, /The marketplace is off/);
  });
  await withStub({ ['GET ' + ROUTE]: { json: { on: false, ok: false } } }, async (port) => {
    const r = await cli(port, ['marketplace', 'status']);
    assert.equal(r.code, 1, r.out); assert.match(r.out, /cannot read the marketplace setting/);
  });
  await withStub({ ['PUT ' + ROUTE]: { status: 403, json: { error: "this setting is the person's, not an agent's" } } }, async (port) => {
    const r = await cli(port, ['marketplace', 'off']);
    assert.equal(r.code, 1, r.out); assert.match(r.out, /did not change it: this setting is the person's/);
  });
  await withStub({}, async (port) => {   // a board without the route answers with its page
    const r = await cli(port, ['marketplace', 'on']);
    assert.equal(r.code, 1, r.out); assert.match(r.out, /older than kosmos marketplace/);
  });
});

test('#10403: anything but on, off or status is a usage line and exit 2, with nothing sent', { skip: SKIP_POSIX_SHELL }, () => withStub({}, async (port, seen) => {
  for (const args of [['marketplace'], ['marketplace', 'yes'], ['marketplace', 'on', 'now']]) {
    const r = await cli(port, args);
    assert.equal(r.code, 2, args.join(' ') + ': ' + r.out);
    assert.match(r.out, /Usage: kosmos marketplace on\|off\|status/);
  }
  assert.equal(seen.filter((x) => x.url === ROUTE).length, 0);
}));
