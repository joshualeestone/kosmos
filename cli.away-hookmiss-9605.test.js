'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#9605: `kosmos away --hook` (the Mac hook's startup greeting) exits 3 when the board gave no 200, but only when
 * the hook asks for it (KOSMOS_AWAY_MISS_EXIT=1); without it every miss still exits 0, as before. KOSMOS_AWAY_AGAIN=1
 * is the hook's later ask: as=hook without at=startup. Variables, not flags, so a CLI that predates them ignores them.
 *
 *   node --test cli.away-hookmiss-9605.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const { execFile } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');

const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-cli-away-9605-'));
process.on('exit', () => { try { fs.rmSync(DATA, { recursive: true, force: true }); } catch { /* best effort */ } });

const CLI = path.join(__dirname, 'install', 'kosmos');
const TOKEN = 'cd'.repeat(16);
const SKIP_POSIX_SHELL = require('./test-support/skip-on-win32').skipOnWin32('it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do');
const JSONLINE = JSON.stringify({ hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: 'Kosmos: waiting on this agent now: x' } });

function runCli(port, extra) {
  const env = { ...process.env, AGENT_WORKFORCE_DATA: DATA, KOSMOS_PORT: String(port), TMUX_PANE: '%9', KOSMOS_AGENT_TOKEN: TOKEN, ...extra };
  return new Promise((resolve, reject) => {
    const child = execFile(CLI, ['away', '--hook'], { env, timeout: 30000 }, (err, stdout) => {
      if (err && typeof err.code !== 'number') { reject(err); return; }
      resolve({ code: err ? err.code : 0, stdout: stdout || '' });
    });
    child.stdin.end('');
  });
}

function withBoard(reply, fn) {
  const seen = [];
  const server = http.createServer((req, res) => {
    if (req.url.startsWith('/api/away')) {
      seen.push(req.url);
      res.writeHead(reply.status, { 'content-type': 'application/json' });
      res.end(reply.body);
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

test('#9605: with KOSMOS_AWAY_MISS_EXIT a 200 exits 0 (with or without JSON) and a 5xx exits 3, a 4xx exits 3 for an agent and 0 with no token', { skip: SKIP_POSIX_SHELL }, async () => {
  await withBoard({ status: 200, body: JSONLINE }, async (port) => {
    const r = await runCli(port, { KOSMOS_AWAY_MISS_EXIT: '1' });
    assert.equal(r.code, 0);
    assert.equal(r.stdout, JSONLINE + '\n');
  });
  await withBoard({ status: 200, body: '' }, async (port) => {
    assert.equal((await runCli(port, { KOSMOS_AWAY_MISS_EXIT: '1' })).code, 0, 'nothing to say is an answer');
  });
  await withBoard({ status: 503, body: '{"ok":false}' }, async (port) => {
    const r = await runCli(port, { KOSMOS_AWAY_MISS_EXIT: '1' });
    assert.equal(r.code, 3);
    assert.equal(r.stdout, '');
    // CONTROL: without the variable the same miss exits 0, as every caller before #9605 expects.
    assert.equal((await runCli(port, {})).code, 0);
  });
  await withBoard({ status: 403, body: '{"ok":false}' }, async (port) => {
    // Review 7: to an agent (a token), a 403 can be a board just up that does not list its pane yet: a miss.
    assert.equal((await runCli(port, { KOSMOS_AWAY_MISS_EXIT: '1' })).code, 3, 'an agent\'s 403 is a miss');
    // To the person's own session (no token), a refusal stays a refusal: an answer, not a miss.
    assert.equal((await runCli(port, { KOSMOS_AWAY_MISS_EXIT: '1', KOSMOS_AGENT_TOKEN: '' })).code, 0, 'a 403 with no token is an answer');
  });
});

test('#9605: no board at all is a miss (exit 3) only when asked for', { skip: SKIP_POSIX_SHELL }, async () => {
  const s = http.createServer(); await new Promise((r) => s.listen(0, '127.0.0.1', r));
  const port = s.address().port; await new Promise((r) => s.close(r));   // a port nothing listens on
  assert.equal((await runCli(port, { KOSMOS_AWAY_MISS_EXIT: '1' })).code, 3);
  assert.equal((await runCli(port, {})).code, 0);
});

test('#9605: KOSMOS_AWAY_AGAIN asks as=hook without at=startup; without it the startup ask is unchanged', { skip: SKIP_POSIX_SHELL }, async () => {
  await withBoard({ status: 200, body: JSONLINE }, async (port, seen) => {
    await runCli(port, { KOSMOS_AWAY_AGAIN: '1' });
    await runCli(port, {});
    assert.equal(seen.length, 2, seen.join(', '));
    assert.match(seen[0], /^\/api\/away\?as=hook&from_pane=/);
    assert.match(seen[1], /^\/api\/away\?as=hook&at=startup&from_pane=/);
  });
});

test('#9605: KOSMOS_AWAY_AGAIN does not change a --wait-only ask (the resume and /clear reminder)', { skip: SKIP_POSIX_SHELL }, async () => {
  await withBoard({ status: 200, body: '' }, async (port, seen) => {
    await new Promise((resolve, reject) => {
      const env = { ...process.env, AGENT_WORKFORCE_DATA: DATA, KOSMOS_PORT: String(port), TMUX_PANE: '%9', KOSMOS_AGENT_TOKEN: TOKEN, KOSMOS_AWAY_AGAIN: '1' };
      const child = execFile(CLI, ['away', '--hook', '--wait-only'], { env, timeout: 30000 }, (err) => { if (err && typeof err.code !== 'number') { reject(err); return; } resolve(); });
      child.stdin.end('');
    });
    assert.equal(seen.length, 1);
    assert.match(seen[0], /^\/api\/away\?as=waithook&from_pane=/);
  });
});

test('#9605: a board that answers after the 1 s cap is a miss (exit 3) only when asked for', { skip: SKIP_POSIX_SHELL }, async () => {
  const server = http.createServer((req, res) => {
    if (req.url.startsWith('/api/away')) { setTimeout(() => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSONLINE); }, 4000); return; }
    res.writeHead(200, { 'content-type': 'text/html' }); res.end('<title>Kosmos</title>Agent Workforce');
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  try {
    const t0 = Date.now();
    const r = await runCli(port, { KOSMOS_AWAY_MISS_EXIT: '1' });
    assert.equal(r.code, 3, 'a read cut at the cap is a miss');
    assert.equal(r.stdout, '');
    assert.ok(Date.now() - t0 < 3500, 'it did not wait for the late answer (1 s cap plus the CLI start; the board answers at 4 s)');
    assert.equal((await runCli(port, {})).code, 0, 'CONTROL: without the variable the same late board exits 0');
  } finally { server.closeAllConnections && server.closeAllConnections(); await new Promise((r) => server.close(r)); }
});
