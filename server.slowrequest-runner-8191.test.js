'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#8191: a board a test boots writes "[slow request] ..." to its stdout once a request takes KOSMOS_SLOW_REQUEST_MS
 * (#6721, 5 s by default). Many tests read a board child's whole stdout as one JSON answer, so on a busy runner that line
 * landed in front of the JSON and the parse failed (run 42362867313: forget-claude-1659 and forget-openai-1372).
 * tools/run-tests.sh now sets the limit to one day for every test. Test 2 is the control (a small limit puts the line in
 * front of the JSON); test 3 sends a request slower than the 5 s default under the runner's value.
 *
 *   node --test server.slowrequest-runner-8191.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const nodePath = require('node:path');
const { execFileSync } = require('node:child_process');

const REPO = __dirname;

function runnerLimit() {
  const src = fs.readFileSync(nodePath.join(REPO, 'tools', 'run-tests.sh'), 'utf8');
  const m = src.match(/^export KOSMOS_SLOW_REQUEST_MS=(\d+)\s*$/m);
  return m ? Number(m[1]) : null;
}

/* Boots the real server in a child, sends one request whose body arrives delayMs late, and returns the child's whole
   stdout, the shape the affected tests read. */
function boardStdout(limit, delayMs) {
  const sb = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'aw-slowrunner-8191-'));
  const bin = nodePath.join(sb, 'bin');
  fs.mkdirSync(bin, { recursive: true });
  fs.writeFileSync(nodePath.join(bin, 'tmux'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  const script = `
    const http = require('node:http');
    const app = require(${JSON.stringify(nodePath.join(REPO, 'server.js'))});
    const srv = app.server || app;
    srv.listen(0, '127.0.0.1', () => {
      const body = '{}';   // no dir: the route reads the body and answers 400, touching no account
      const t0 = Date.now();
      const req = http.request({
        host: '127.0.0.1', port: srv.address().port,
        path: '/api/accounts/claude', method: 'DELETE',
        headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) },
      }, (res) => {
        let s = ''; res.on('data', (d) => { s += d; }); res.on('end', () => {
          setTimeout(() => {
            process.stdout.write(JSON.stringify({ code: res.statusCode, ms: Date.now() - t0 }));
            srv.close(); process.exit(0);
          }, 20);
        });
      });
      req.on('error', (e) => { process.stdout.write(JSON.stringify({ code: null, error: String(e.message) })); process.exit(0); });
      req.flushHeaders();
      /* kosmos#5727: the body's delay starts when the BOARD has seen the request, not when this client wrote it. Both
         share this one event loop: when it is busy for longer than the delay, the timer is already due, the board
         reads headers and body together and rightly measures a fast request, and the control goes red (reproduced). The board's
         own handler was added first, so its clock is running when this fires. */
      srv.once('request', () => setTimeout(() => req.end(body), ${Number(delayMs)}));
    });
  `;
  try {
    return execFileSync(process.execPath, ['-e', script], {
      encoding: 'utf8',
      timeout: 60000,
      env: {
        ...process.env,
        KOSMOS_SLOW_REQUEST_MS: String(limit),
        PATH: `${bin}:${process.env.PATH}`,
        AGENT_WORKFORCE_DRY_RUN: '1',
        AGENT_WORKFORCE_HOME: nodePath.join(sb, 'home'),
        AGENT_WORKFORCE_DATA: nodePath.join(sb, 'data'),
        AGENT_WORKFORCE_WORKERS: nodePath.join(sb, 'workers'),
        AGENT_WORKFORCE_LAUNCH: nodePath.join(sb, 'launch'),
        AGENT_WORKFORCE_PROJECTS: nodePath.join(sb, 'projects'),
        AGENT_WORKFORCE_TMUX_BIN: nodePath.join(bin, 'tmux'),
      },
    });
  } finally {
    fs.rmSync(sb, { recursive: true, force: true });
  }
}

test('#8191: tools/run-tests.sh sets KOSMOS_SLOW_REQUEST_MS to at least an hour', () => {
  const limit = runnerLimit();
  assert.ok(limit !== null, 'tools/run-tests.sh no longer exports KOSMOS_SLOW_REQUEST_MS');
  assert.ok(limit >= 3600000, `the runner's limit is ${limit} ms, short enough for a slow test request to log`);
});

test('#8191 control: with a small limit, the slow-request line lands in front of the JSON and breaks the parse', () => {
  const out = boardStdout(10, 60);
  assert.match(out, /^\[slow request\] DELETE \/api\/accounts\/claude took /, 'the control wrote no slow-request line');
  assert.throws(() => JSON.parse(out), SyntaxError);
});

test("#8191: with the runner's limit, a request slower than the 5 s default leaves the child's stdout as one JSON answer", () => {
  const limit = runnerLimit();
  assert.ok(limit !== null, 'tools/run-tests.sh no longer exports KOSMOS_SLOW_REQUEST_MS');
  const out = boardStdout(limit, 5300);
  assert.doesNotMatch(out, /slow request/);
  const parsed = JSON.parse(out);
  assert.equal(parsed.code, 400, 'the empty body did not get the 400 the route gives a body with no dir: ' + out);
  assert.ok(parsed.ms >= 5000, `the answer came after ${parsed.ms} ms, before the body was sent: the request was not slow, so this test proves nothing`);
});

/* Tests 1 and 3 read the value from the script text. This one checks that it reaches a test process: KOSMOS_TEST_RUN
   is set only by tools/run-tests.sh, so a file run by hand (which gets no export, see the plan) has nothing to check. */
test('#8191: a test run by tools/run-tests.sh sees the runner limit in its own environment', (t) => {
  if (!process.env.KOSMOS_TEST_RUN) { t.skip('not run by tools/run-tests.sh'); return; }
  assert.equal(process.env.KOSMOS_SLOW_REQUEST_MS, String(runnerLimit()),
    'tools/run-tests.sh did not hand this test its KOSMOS_SLOW_REQUEST_MS');
});
