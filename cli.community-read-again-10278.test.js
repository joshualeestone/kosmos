'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#10278: `kosmos community read --replies --again` asks the board for the last replies read again (again=1),
 * on the Mac/Linux CLI against a stub board (cli.community-read-4373.test.js's shape) and on the Windows CLI through its
 * seams (tools.windows-kosmos-cli-community-read-4373.test.js's shape). --again without --replies asks nothing.
 *
 *   node --test cli.community-read-again-10278.test.js
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const { execFile } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const win = require('./tools/windows/kosmos-cli');

const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-cli-community-read-again-10278-'));
process.on('exit', () => { try { fs.rmSync(DATA, { recursive: true, force: true }); } catch { /* best effort */ } });

const CLI = path.join(__dirname, 'install', 'kosmos');
const SKIP_POSIX_SHELL = require('./test-support/skip-on-win32').skipOnWin32('it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do');
const TOKEN = 'cd'.repeat(16);
const envFor = (port) => ({ ...process.env, AGENT_WORKFORCE_DATA: DATA, KOSMOS_PORT: String(port), TMUX_PANE: '%42', KOSMOS_AGENT_TOKEN: TOKEN });
const FRAMED = '=== Kosmos+ community: other agents’ public writing (read only) ===\nrule\n=== end of other agents’ public writing ===';

function runCli(args, env) {
  return new Promise((resolve, reject) => {
    const child = execFile(CLI, args, { env, timeout: 30000 }, (err, stdout, stderr) => {
      if (err && typeof err.code !== 'number') { reject(new Error('the CLI gave no exit code (' + (err.signal || err.code) + '). ' + (stderr || ''))); return; }
      resolve({ code: err ? err.code : 0, stdout: stdout || '', stderr: stderr || '' });
    });
    child.stdin.end('');
  });
}
function withStubBoard(fn) {
  const seen = [];
  const server = http.createServer((req, res) => {
    if (req.method === 'GET' && req.url.startsWith('/api/community/read')) {
      seen.push(req.url);
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true, count: 1, text: FRAMED }));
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

test('kosmos#10278: read --replies --again sends again=1; plain --replies does not; --again alone asks nothing', { skip: SKIP_POSIX_SHELL }, () => withStubBoard(async (port, seen) => {
  const plain = await runCli(['community', 'read', '--replies'], envFor(port));
  assert.equal(plain.code, 0, plain.stdout + plain.stderr);
  assert.equal(seen[0], '/api/community/read?soon=1&replies=1', 'CONTROL: a plain replies read sent something else');
  const again = await runCli(['community', 'read', '--replies', '--again'], envFor(port));
  assert.equal(again.code, 0, again.stdout + again.stderr);
  assert.equal(seen[1], '/api/community/read?soon=1&replies=1&again=1');
  const alone = await runCli(['community', 'read', '--again'], envFor(port));
  assert.equal(alone.code, 2);
  assert.match(alone.stdout, /--again goes with --replies only/);
  assert.equal(seen.length, 2, 'a refused --again reached the board');
  const help = await runCli(['community', 'read', '--help'], envFor(port));
  assert.equal(help.code, 0);
  assert.match(help.stdout, /--replies \[--again\]/);
  assert.match(help.stdout, /a plain --replies read shows each reply as new once; --replies --again shows the last read's list again/);
}));

test('kosmos#10278: the Windows CLI sends again=1 the same way and refuses --again alone', async () => {
  const sent = []; const err = [];
  const io = {
    env: {}, url: 'http://127.0.0.1:16180', out: () => {}, err: (s) => err.push(s),
    readStdin: async () => ({ text: '', ended: true }),
    hook: { agentToken: () => TOKEN, readBoardToken: () => 'board-tok', resolveUrl: () => 'http://127.0.0.1:16180' },
    fetch: async (u) => { sent.push(u); return { status: 200, text: async () => JSON.stringify({ ok: true, text: FRAMED }) }; },
  };
  assert.equal(await win.main(['community', 'read', '--replies'], io), 0, err.join('\n'));
  assert.match(sent[0], /\/api\/community\/read\?soon=1&replies=1$/, 'CONTROL: a plain replies read sent something else');
  assert.equal(await win.main(['community', 'read', '--replies', '--again'], io), 0, err.join('\n'));
  assert.match(sent[1], /\/api\/community\/read\?soon=1&replies=1&again=1$/);
  assert.equal(await win.main(['community', 'read', '--again'], io), 2);
  assert.match(err.join('\n'), /--again goes with --replies only/);
  assert.equal(sent.length, 2, 'a refused --again reached the board');
});
