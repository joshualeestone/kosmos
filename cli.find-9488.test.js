'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#9488: `kosmos find` on both CLIs, against a stub board: what is sent, what is shown, the exit codes. */
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { execFile } = require('node:child_process');

const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-cli-find-9488-'));   // #4796: never this computer's board token
const MAC = path.join(__dirname, 'install', 'kosmos');
const WIN = path.join(__dirname, 'tools', 'windows', 'kosmos-cli.js');
const SKIP_MAC = require('./test-support/skip-on-win32').skipOnWin32('it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do');
const TOKEN = 'ab'.repeat(16);
const TEXT = '1 file matches “job search”:\n  r.docx  in the project Job Search, changed 2026-11-02\n';
const runMac = (args, port) => new Promise((resolve, reject) => {
  const env = { ...process.env, AGENT_WORKFORCE_DATA: DATA, KOSMOS_PORT: String(port), KOSMOS_AGENT_TOKEN: TOKEN, TMUX_PANE: '%7' };
  const child = execFile(MAC, args, { env, timeout: 30000 }, (err, stdout, stderr) => {
    if (err && typeof err.code !== 'number') { reject(new Error('no exit code (' + (err.signal || err.code) + ') ' + stderr)); return; }
    resolve({ code: err ? err.code : 0, stdout, stderr });
  });
  child.stdin.end('');
});
/* The Windows CLI asks a board to prove itself before it sends a token, so it is driven through its own main(), as the
   inbox test does. */
async function runWin(args, port) {
  const out = []; const err = [];
  const code = await require(WIN).main(args, {
    env: { KOSMOS_AGENT_TOKEN: TOKEN }, out: (s) => out.push(s + '\n'), err: (s) => err.push(s + '\n'),
    hook: { resolveUrl: () => 'http://127.0.0.1:' + port, readBoardToken: () => 'BOARD9488', agentToken: require('./engine/kosmos-report-hook').agentToken },
    fetch: (u, init) => fetch(u, init),
  });
  return { code, stdout: out.join(''), stderr: err.join('') };
}
async function withBoard(reply, fn) {
  const seen = [];
  const server = http.createServer((req, res) => {
    if (req.url.startsWith('/api/find')) { seen.push(req); res.writeHead(reply.status, { 'content-type': reply.type || 'text/plain; charset=utf-8' }); res.end(reply.text); return; }
    res.writeHead(200, { 'content-type': 'text/html' }); res.end('<title>Kosmos</title>Agent Workforce');
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try { await fn(server.address().port, seen); } finally { server.closeAllConnections(); await new Promise((r) => server.close(r)); }
}

for (const [name, run, skip] of [['Mac', runMac, SKIP_MAC], ['Windows', runWin, false]]) {
  test(`kosmos#9488 ${name}: the words go whole and encoded, with the agent's token, and the board's text is shown`, { skip }, () => withBoard({ status: 200, text: TEXT }, async (port, seen) => {
    const r = await run(['find', 'job', 'search & $(x) +1 "é"'], port);
    assert.equal(r.code, 0, r.stdout + r.stderr);
    assert.equal(seen.length, 1);
    const u = new URL(seen[0].url, 'http://x');
    assert.equal(u.pathname, '/api/find');
    assert.equal(u.searchParams.get('q'), 'job search & $(x) +1 "é"');
    assert.equal(u.searchParams.get('as'), 'text');
    assert.equal(seen[0].headers['x-kosmos-agent-token'], TOKEN);
    assert.equal(r.stdout, TEXT);
  }));
  test(`kosmos#9488 ${name}: no words, or --help, is the usage and asks the board nothing`, { skip }, () => withBoard({ status: 200, text: TEXT }, async (port, seen) => {
    for (const [args, code] of [[['find'], 2], [['find', '  '], 2], [['find', '--help'], 0], [['find', 'a', '-h'], 0]]) {
      const r = await run(args, port);
      assert.equal(r.code, code, JSON.stringify(args));
      assert.match(r.stdout + r.stderr, /Usage: kosmos find "<words>"/);
    }
    assert.equal(seen.length, 0);
  }));
  test(`kosmos#9488 ${name}: a refusal is its sentence and a failure, never raw JSON`, { skip }, async () => {
    for (const reply of [{ status: 503, text: 'Kosmos could not read its list of projects just now.\n' }, { status: 403, type: 'application/json', text: '{"error":"only an agent here can"}' }]) {
      await withBoard(reply, async (port) => {
        const r = await run(['find', 'x'], port);
        assert.equal(r.code, 1);
        assert.match(r.stdout + r.stderr, reply.status === 503 ? /could not read its list of projects/ : /only an agent here can/);
        assert.ok(!(r.stdout + r.stderr).includes('{'), r.stdout + r.stderr);
      });
    }
  });
}
