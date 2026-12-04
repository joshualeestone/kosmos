'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#9810 piece 2: `kosmos reply --status` asks the board whether the last reply reached the person, the same on
 * the Mac and Windows CLIs, sends nothing else, and refuses anything after it. Harness from cli.inbox-unanswered-7155.
 *
 *   node --test cli.reply-status-9810.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const { execFile } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');

// #4796: a data root of its own, so the CLI never reads this computer's board token and sends it to the stub.
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-cli-reply-status-9810-'));
process.on('exit', () => { try { fs.rmSync(DATA, { recursive: true, force: true }); } catch { /* best effort */ } });

const CLI = path.join(__dirname, 'install', 'kosmos');
const TOKEN = 'ab'.repeat(16);
const envFor = (port) => ({ ...process.env, AGENT_WORKFORCE_DATA: DATA, KOSMOS_PORT: String(port), TMUX_PANE: '%7', KOSMOS_AGENT_TOKEN: TOKEN });
const TEXT = 'Not sent: the person\'s message of 2026-12-01T11:00:00.000Z (2 days ago) has no reply from you after it.\n';

function runCli(args, env) {
  return new Promise((resolve, reject) => {
    const child = execFile(CLI, args, { env, timeout: 30000 }, (err, stdout, stderr) => {
      if (err && typeof err.code !== 'number') { reject(new Error('no exit code (' + (err.signal || err.code) + '). ' + (stderr || ''))); return; }
      resolve({ code: err ? err.code : 0, stdout: stdout || '', stderr: stderr || '' });
    });
    child.stdin.end('');
  });
}

function withStubBoard(fn, reply = { status: 200, text: TEXT }) {
  const seen = [];
  const server = http.createServer((req, res) => {
    if (req.method === 'GET' && req.url.startsWith('/api/inbox')) {
      seen.push({ url: req.url, headers: req.headers });
      res.writeHead(reply.status, { 'content-type': 'text/plain; charset=utf-8' });
      res.end(reply.text);
      return;
    }
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end('<title>Kosmos</title>Agent Workforce');
  });
  return new Promise((resolve, reject) => {
    server.listen(0, '127.0.0.1', async () => {
      let failure = null;
      try { await fn(server.address().port, seen); } catch (e) { failure = e; }
      server.close(() => (failure ? reject(failure) : resolve()));
    });
  });
}
const win = require('./tools/windows/kosmos-cli');
const realHook = require('./engine/kosmos-report-hook');
const SKIP_POSIX_SHELL = require('./test-support/skip-on-win32').skipOnWin32('it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do');   // kosmos#8378
const hookStub = { resolveUrl: () => 'http://127.0.0.1:1', readBoardToken: () => 'BOARD9810', agentToken: realHook.agentToken };
async function runWin(argv, status = 200, body = TEXT) {
  const calls = []; const err = []; const out = [];
  const code = await win.main(argv, {
    env: { KOSMOS_AGENT_TOKEN: TOKEN }, hook: hookStub, out: (s) => out.push(s), err: (s) => err.push(s),
    fetch: async (url) => { calls.push(url.replace('http://127.0.0.1:1', '')); return { status, text: async () => body }; },
  });
  return { code, calls, err: err.join('\n'), out: out.join('\n') };
}

test('kosmos#9810: reply --status asks the board for the status and prints it, the same on the Mac and Windows CLIs', () => withStubBoard(async (port, seen) => {
  if (!SKIP_POSIX_SHELL) {
    const out = await runCli(['reply', '--status'], envFor(port));
    assert.equal(out.code, 0, out.stdout + out.stderr);
    assert.equal(seen.length, 1);
    assert.equal(seen[0].url, '/api/inbox?as=text&status=1&from_pane=%257');
    assert.equal(seen[0].headers['x-kosmos-agent-token'], TOKEN);
    assert.equal(out.stdout, TEXT);
  }
  const w = await runWin(['reply', '--status']);
  assert.equal(w.code, 0, w.err);
  assert.deepEqual(w.calls, ['/api/inbox?as=text&status=1&from_pane=']);
  assert.equal(w.out, TEXT.replace(/\n$/, ''));
}));

test('kosmos#9810: reply --status with anything after it sends nothing, on both CLIs', () => withStubBoard(async (port, seen) => {
  for (const extra of [['hello'], ['--stdin']]) {
    if (!SKIP_POSIX_SHELL) {
      const out = await runCli(['reply', '--status', ...extra], envFor(port));
      assert.equal(out.code, 2, extra.join(' '));
      assert.match(out.stdout + out.stderr, /kosmos reply --status takes nothing else, so nothing was sent\./);
    }
    const w = await runWin(['reply', '--status', ...extra]);
    assert.equal(w.code, 2);
    assert.equal(w.calls.length, 0);
  }
  assert.equal(seen.length, 0, 'no request reached the board');
}));

test('kosmos#9810: a refused status exits 1 on both CLIs', () => withStubBoard(async (port) => {
  if (!SKIP_POSIX_SHELL) {
    const out = await runCli(['reply', '--status'], envFor(port));
    assert.equal(out.code, 1, out.stdout + out.stderr);
  }
  const w = await runWin(['reply', '--status'], 403, 'this board only shows an agent its messages with its own agent token\n');
  assert.equal(w.code, 1);
}, { status: 403, text: 'this board only shows an agent its messages with its own agent token\n' }));

test('kosmos#9810 round 5: an older board answers --status with the inbox; both CLIs say so and exit 1', () => withStubBoard(async (port) => {
  if (!SKIP_POSIX_SHELL) {
    const out = await runCli(['reply', '--status'], envFor(port));
    assert.equal(out.code, 1, out.stdout + out.stderr);
    assert.match(out.stdout + out.stderr, /This Kosmos is older than kosmos reply --status/);
    assert.doesNotMatch(out.stdout, /the person: Please check/, 'the inbox is not printed as if it were the status');
  }
  const w = await runWin(['reply', '--status'], 200, '2026-09-30 21:00:20Z the person: Please check the invoice\n');
  assert.equal(w.code, 1);
  assert.match(w.err, /This Kosmos is older than kosmos reply --status/);
}, { status: 200, text: '2026-09-30 21:00:20Z the person: Please check the invoice\n' }));

test('kosmos#9810 round 5: a bare reply names --status on Windows as on the Mac', async () => {
  const w = await runWin(['reply']);
  assert.equal(w.code, 2);
  assert.ok(w.err.includes(win.USAGE_REPLY_STATUS), w.err);
});
