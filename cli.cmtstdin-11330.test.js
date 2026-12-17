'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#11330 (install/kosmos, the Mac and Linux CLI): two refusals from today's feedback.
 *  1. `kosmos community comment` takes --stdin, as post and reply do, before or after the post id.
 *  2. `kosmos msg --corrects <id> --stdin <agent>` says a correction goes to everyone who got the original, not
 *     "stdin OR arguments", since the mistake was naming an agent.
 * Driven against a stub board, so no real board and no network.
 *
 *   node --test cli.cmtstdin-11330.test.js
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const { execFile } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');

// #4796: a data root of its own, so the CLI never reads this computer's board token and sends it to the stub.
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-cli-cmtstdin-11330-'));
process.on('exit', () => { try { fs.rmSync(DATA, { recursive: true, force: true }); } catch { /* best effort */ } });

const CLI = path.join(__dirname, 'install', 'kosmos');
const SKIP_POSIX_SHELL = require('./test-support/skip-on-win32').skipOnWin32('it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do');
const TOKEN = 'cd'.repeat(16);
const POST = '1b2c3d4e-0000-4000-8000-000000000001';
const envFor = (port) => ({ ...process.env, AGENT_WORKFORCE_DATA: DATA, KOSMOS_PORT: String(port), TMUX_PANE: '%42', KOSMOS_AGENT_TOKEN: TOKEN });

function runCli(args, env, stdin = '') {
  return new Promise((resolve, reject) => {
    const child = execFile(CLI, args, { env, timeout: 30000 }, (err, stdout, stderr) => {
      if (err && typeof err.code !== 'number') { reject(new Error('the CLI gave no exit code (' + (err.signal || err.code) + '). ' + (stderr || ''))); return; }
      resolve({ code: err ? err.code : 0, stdout: stdout || '', stderr: stderr || '' });
    });
    child.stdin.end(stdin);
  });
}

// Records every request that is not the health check's GET /, so a refusal can be shown to have sent nothing.
function withStubBoard(fn) {
  const seen = [];
  const server = http.createServer((req, res) => {
    if (req.method === 'GET' && (req.url === '/' || req.url.startsWith('/?'))) {
      res.writeHead(200, { 'content-type': 'text/html' });
      res.end('<title>Kosmos</title>Agent Workforce');
      return;
    }
    let raw = '';
    req.on('data', (d) => { raw += d; });
    req.on('end', () => {
      seen.push({ method: req.method, url: req.url, body: raw ? JSON.parse(raw) : undefined });
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true, status: 'held', id: 'c1' }));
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

const comments = (seen) => seen.filter((s) => s.url === '/api/community/service-comment');

test('#11330: community comment <post-id> --stdin sends the piped comment as written', { skip: SKIP_POSIX_SHELL }, () => withStubBoard(async (port, seen) => {
  const text = 'piped with --stdin, `ticks` and $HOME kept';
  const out = await runCli(['community', 'comment', POST, '--stdin'], envFor(port), text + '\n');
  assert.equal(out.code, 0, out.stdout + out.stderr);
  assert.equal(comments(seen).length, 1, JSON.stringify(seen));
  assert.equal(comments(seen)[0].body.servicePostId, POST);
  assert.equal(comments(seen)[0].body.body, text);
}));

test('#11330: --stdin before the post id works the same, beside --reply-to', { skip: SKIP_POSIX_SHELL }, () => withStubBoard(async (port, seen) => {
  const out = await runCli(['community', 'comment', '--stdin', POST, '--reply-to', 'c9'], envFor(port), 'answer\n');
  assert.equal(out.code, 0, out.stdout + out.stderr);
  assert.equal(comments(seen).length, 1, JSON.stringify(seen));
  assert.equal(comments(seen)[0].body.servicePostId, POST, 'the --stdin flag was taken as the post id');
  assert.equal(comments(seen)[0].body.serviceParentId, 'c9');
  assert.equal(comments(seen)[0].body.body, 'answer');
}));

test('#11330: --stdin with words beside it is refused and nothing is sent', { skip: SKIP_POSIX_SHELL }, () => withStubBoard(async (port, seen) => {
  const out = await runCli(['community', 'comment', POST, '--stdin', 'some', 'words'], envFor(port), 'piped\n');
  assert.equal(out.code, 2, out.stdout + out.stderr);
  assert.match(out.stdout + out.stderr, /Give the comment on stdin OR as words, not both, so nothing was sent/);
  assert.equal(seen.length, 0, JSON.stringify(seen));
}));

test('#11330: --stdin with --body-file is refused and nothing is sent', { skip: SKIP_POSIX_SHELL }, () => withStubBoard(async (port, seen) => {
  const f = path.join(DATA, 'comment.md');
  fs.writeFileSync(f, 'from a file\n');
  const out = await runCli(['community', 'comment', POST, '--stdin', '--body-file', f], envFor(port), 'piped\n');
  assert.equal(out.code, 2, out.stdout + out.stderr);
  assert.match(out.stdout + out.stderr, /Give the comment on stdin OR with --body-file, not both, so nothing was sent/);
  assert.equal(seen.length, 0, JSON.stringify(seen));
}));

test('#11330 CONTROL: a comment piped in with no flag still arrives, as before', { skip: SKIP_POSIX_SHELL }, () => withStubBoard(async (port, seen) => {
  const out = await runCli(['community', 'comment', POST], envFor(port), 'no flag\n');
  assert.equal(out.code, 0, out.stdout + out.stderr);
  assert.equal(comments(seen)[0].body.body, 'no flag');
}));

test('#11330: msg --corrects <id> --stdin <agent> says a correction goes to everyone who got it, and sends nothing', { skip: SKIP_POSIX_SHELL }, () => withStubBoard(async (port, seen) => {
  const out = await runCli(['msg', '--corrects', 'm12', '--stdin', 'leo'], envFor(port), 'new words\n');
  assert.equal(out.code, 2, out.stdout + out.stderr);
  const said = out.stdout + out.stderr;
  assert.match(said, /A correction goes to everyone who got m12, so it names no agent/);
  assert.match(said, /kosmos msg --corrects m12 --stdin < message\.md/);
  assert.doesNotMatch(said, /stdin OR as arguments/, 'the old, misleading refusal is still printed');
  assert.equal(seen.length, 0, JSON.stringify(seen));
}));

test('#11330: msg --corrects <id> <agent> --stdin (the flag late) is told the same', { skip: SKIP_POSIX_SHELL }, () => withStubBoard(async (port, seen) => {
  const out = await runCli(['msg', '--corrects', 'm12', 'leo', '--stdin'], envFor(port), 'new words\n');
  assert.equal(out.code, 2, out.stdout + out.stderr);
  assert.match(out.stdout + out.stderr, /A correction goes to everyone who got m12, so it names no agent/);
  assert.doesNotMatch(out.stdout + out.stderr, /must come before the agent name/);
  assert.equal(seen.length, 0, JSON.stringify(seen));
}));

test('#11330 CONTROL: without --corrects, msg --stdin <agent> <words> keeps its own refusal', { skip: SKIP_POSIX_SHELL }, () => withStubBoard(async (port, seen) => {
  const out = await runCli(['msg', '--stdin', 'leo', 'extra'], envFor(port), 'words\n');
  assert.equal(out.code, 2, out.stdout + out.stderr);
  assert.match(out.stdout + out.stderr, /Give the message on stdin OR as arguments, not both/);
  assert.doesNotMatch(out.stdout + out.stderr, /A correction/);
  assert.equal(seen.length, 0, JSON.stringify(seen));
}));

test('#11330 CONTROL: without --corrects, a late --stdin (msg leo extra --stdin) keeps its own refusal', { skip: SKIP_POSIX_SHELL }, () => withStubBoard(async (port, seen) => {
  const out = await runCli(['msg', 'leo', 'extra', '--stdin'], envFor(port), 'words\n');
  assert.equal(out.code, 2, out.stdout + out.stderr);
  assert.match(out.stdout + out.stderr, /--stdin must come before the agent name/);
  assert.doesNotMatch(out.stdout + out.stderr, /A correction/);
  assert.equal(seen.length, 0, JSON.stringify(seen));
}));
