'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#11009: `kosmos asks` asks GET /api/asks for the agent's own open questions to its person, with its token and
 * pane, in the text form, and prints the board's words. It takes no arguments. Driven against a stub board.
 *
 *   node --test cli.asks-11009.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const { execFile } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');

const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-cli-asks-11009-'));
process.on('exit', () => { try { fs.rmSync(DATA, { recursive: true, force: true }); } catch { /* best effort */ } });

const CLI = path.join(__dirname, 'install', 'kosmos');
const SKIP_POSIX_SHELL = require('./test-support/skip-on-win32').skipOnWin32('it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do');   // kosmos#8378
const TOKEN = 'cd'.repeat(16);
const envFor = (port) => ({ ...process.env, AGENT_WORKFORCE_DATA: DATA, KOSMOS_PORT: String(port), TMUX_PANE: '%7', KOSMOS_AGENT_TOKEN: TOKEN });
const LIST = 'Waiting on your person, oldest first (1):\n- waiting 3 hours: your needs_you report, "May I merge?" (a later report of yours, or a restart, ends it)\n';

function runCli(args, env) {
  return new Promise((resolve, reject) => {
    const t0 = Date.now();
    const child = execFile(CLI, args, { env, timeout: 30000 }, (err, stdout, stderr) => {
      if (err && typeof err.code !== 'number') { reject(new Error('no exit code (' + (err.signal || err.code) + '). ' + (stderr || ''))); return; }
      resolve({ code: err ? err.code : 0, stdout: stdout || '', stderr: stderr || '', ms: Date.now() - t0 });
    });
    child.stdin.end('');
  });
}

function withStubBoard(fn, reply) {
  const seen = [];
  const server = http.createServer((req, res) => {
    if (req.url.startsWith('/api/asks')) {
      seen.push({ method: req.method, url: req.url, headers: req.headers });
      const r = typeof reply === 'function' ? reply(req) : reply;
      if (r.hang) return;   // never answers
      res.writeHead(r.status, { 'content-type': 'text/plain; charset=utf-8' });
      res.end(r.text);
      return;
    }
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end('<title>Kosmos</title>Agent Workforce');
  });
  return new Promise((resolve, reject) => {
    server.listen(0, '127.0.0.1', async () => {
      let failure = null;
      try { await fn(server.address().port, seen); } catch (e) { failure = e; }
      server.closeAllConnections();
      server.close(() => (failure ? reject(failure) : resolve()));
    });
  });
}

test('kosmos asks: a GET with the agent token and the pane, as=text, and the board\'s words printed', { skip: SKIP_POSIX_SHELL }, () => withStubBoard(async (port, seen) => {
  const out = await runCli(['asks'], envFor(port));
  assert.equal(out.code, 0, out.stdout + out.stderr);
  assert.equal(seen.length, 1);
  assert.equal(seen[0].method, 'GET');
  assert.match(seen[0].url, /^\/api\/asks\?as=text&from_pane=%257$/);
  assert.equal(seen[0].headers['x-kosmos-agent-token'], TOKEN);
  assert.equal(out.stdout, LIST);
}, { status: 200, text: LIST }));

test('kosmos asks: a refusal prints the board\'s words and exits 1', { skip: SKIP_POSIX_SHELL }, () => withStubBoard(async (port) => {
  const out = await runCli(['asks'], envFor(port));
  assert.equal(out.code, 1);
  assert.match(out.stdout, /^refused for the test/);
}, { status: 403, text: 'refused for the test\n' }));

test('kosmos asks: an argument is refused and nothing is sent; --help prints the usage and sends nothing', { skip: SKIP_POSIX_SHELL }, () => withStubBoard(async (port, seen) => {
  const bad = await runCli(['asks', '--all'], envFor(port));
  assert.equal(bad.code, 2);
  assert.match(bad.stdout + bad.stderr, /kosmos asks takes no arguments/);
  const help = await runCli(['asks', '--help'], envFor(port));
  assert.equal(help.code, 0);
  assert.match(help.stdout, /^Usage: kosmos asks /);
  assert.equal(seen.length, 0, 'a refused argument or --help reached the board');
  const list = await runCli(['--help'], envFor(port));
  assert.match(list.stdout, /kosmos asks +your open questions to your person/, 'kosmos --help does not list it');
}, { status: 200, text: LIST }));
