'use strict';
/**
 * kosmos#11389 slice 2: `kosmos accounts key <gemini|grok> "<account>" --stdin` in install/kosmos, the Mac and Linux
 * CLI. The Windows half is tools.windows-kosmos-cli-accountkey-11389.test.js, held to the same words (both read
 * engine/accountkey.js).
 *
 * Harness as cli.accounts-5359.test.js: an in-process stub answering the CLI's own health check, and ASYNC child
 * processes (a synchronous one blocks the stub's event loop). The key goes in on the child's stdin, as a person pipes it.
 */
require('./test-support/tmpscope');   // #4273: first, so every temp dir this file makes is contained and removed
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { scaleBudget } = require('./test-support/eventually');
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-cli-accountkey-11389-'));
process.on('exit', () => { try { fs.rmSync(DATA, { recursive: true, force: true }); } catch { /* best effort */ } });
process.env.AGENT_WORKFORCE_DATA = DATA;
const ROOT = require('./engine/store').ROOT;
fs.mkdirSync(ROOT, { recursive: true });
fs.writeFileSync(path.join(ROOT, 'board.token'), 'board-tok-11389\n', { mode: 0o600 });

const CLI = path.join(__dirname, 'install', 'kosmos');
const SKIP_POSIX_SHELL = require('./test-support/skip-on-win32').skipOnWin32('it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do');

const KEY = 'xai-secret-key-11389-do-not-print';
const BOARD = { accounts: [{ provider: 'xai', providerName: 'xAI Grok', dir: '/h/.grok-work', name: 'Work key', authMode: 'apikey' }],
  unlistedAccounts: [{ provider: 'xai', providerName: 'xAI Grok', dir: '/h/.grok-t5948', name: 't5948 test', authMode: null }] };

function withStub(answers, fn) {
  const seen = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (d) => { body += d; });
    req.on('end', () => {
      seen.push({ method: req.method, url: req.url, headers: req.headers, body });
      const a = answers[req.method + ' ' + req.url];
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

/* stdin: a string is written and the pipe closed (a person's `< key.txt`); null leaves no pipe ('ignore'). */
function cli(port, args, { stdin = KEY, env: extraEnv = {} } = {}) {
  return new Promise((resolve, reject) => {
    const env = { ...process.env, AGENT_WORKFORCE_DATA: DATA, KOSMOS_PORT: String(port), ...extraEnv };
    if (!('KOSMOS_AGENT_TOKEN' in extraEnv)) delete env.KOSMOS_AGENT_TOKEN;
    if (!('KOSMOS_AGENT_SESSION' in extraEnv)) delete env.KOSMOS_AGENT_SESSION;
    delete env.TMUX_PANE;   // an agent pane's claim would mark the run as an agent's
    const child = spawn(CLI, args, { env, stdio: [stdin === null ? 'ignore' : 'pipe', 'pipe', 'pipe'] });
    if (stdin !== null) {
      child.stdin.on('error', () => {});   // the CLI may stop reading early (a key too long), which is an EPIPE here
      child.stdin.end(stdin);
    }
    let out = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { out += d; });
    const killMs = scaleBudget(20000);
    const t = setTimeout(() => child.kill('SIGKILL'), killMs);
    child.on('close', (code, sig) => {
      clearTimeout(t);
      const r = { code, out };
      if (typeof r.code !== 'number') { reject(new Error('the CLI gave no exit code (' + sig + '): killed by the ' + killMs + 'ms kill budget. ' + out)); return; }
      resolve(r);
    });
  });
}

const SAVED = { because: 'The new key is saved. Agents on this account use it from their next turn.' };

test('kosmos#11389: a lapsed account, named as kosmos accounts prints it, gets the key from stdin; board token; key never printed', { skip: SKIP_POSIX_SHELL }, () => withStub(
  { 'GET /api/accounts': { json: BOARD }, 'POST /api/accounts/grok/key': { json: SAVED } }, async (port, seen) => {
    const r = await cli(port, ['accounts', 'key', 'grok', 't5948 test', '--stdin']);
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /The new key is saved/);
    assert.ok(!r.out.includes('secret-key'), 'the key was printed');
    const put = seen.find((x) => x.method === 'POST');
    assert.ok(put, 'CONTROL: the POST was not made');
    assert.equal(put.url, '/api/accounts/grok/key');
    assert.deepEqual(JSON.parse(put.body), { dir: '/h/.grok-t5948', key: KEY });
    assert.equal(put.headers['x-kosmos-board-token'], 'board-tok-11389');
  }));

test('kosmos#11389: an agent is refused before anything is sent (a key is the person\'s)', { skip: SKIP_POSIX_SHELL }, () => withStub(
  { 'GET /api/accounts': { json: BOARD } }, async (port, seen) => {
    const r = await cli(port, ['accounts', 'key', 'grok', 'Work key', '--stdin'], { env: { KOSMOS_AGENT_SESSION: 'someagent' } });
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /your person's to put on an account, not an agent's/);
    assert.equal(seen.filter((x) => x.url.startsWith('/api/accounts')).length, 0, 'an agent\'s request reached the board');
  }));

test('kosmos#11389: no --stdin, a key as an argument, an unknown option: the usage, nothing sent at all', { skip: SKIP_POSIX_SHELL }, () => withStub(
  { 'GET /api/accounts': { json: BOARD } }, async (port, seen) => {
    const cases = [
      [['accounts', 'key', 'grok', 'Work key'], {}, /Usage: kosmos accounts key/],
      [['accounts', 'key', 'grok', 'Work key', KEY, '--stdin'], {}, /Usage: kosmos accounts key/],
      [['accounts', 'key', 'grok', '--key', 'x', '--stdin'], {}, /Usage: kosmos accounts key/],
    ];
    for (const [argv, opts, want] of cases) {
      const r = await cli(port, argv, opts);
      assert.equal(r.code, 2, argv.join(' ') + ': ' + r.out);
      assert.match(r.out, want, argv.join(' '));
      assert.ok(!r.out.includes('secret-key'), 'the key was printed: ' + argv.join(' '));
    }
    assert.equal(seen.filter((x) => x.url.startsWith('/api/accounts')).length, 0, 'a refused command reached the accounts routes');
  }));

/* The account is looked up first (both CLIs), so an empty or over-long key is found after one GET, and no POST goes. */
test('kosmos#11389: an empty key, or one too long to be a key: refused after the lookup, no key sent, no key file left', { skip: SKIP_POSIX_SHELL }, () => withStub(
  { 'GET /api/accounts': { json: BOARD } }, async (port, seen) => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ak-tmp-11389-'));
    for (const [stdin, want] of [['  \n', /No key came on standard input/], ['x'.repeat(5000), /too long to be a key/]]) {
      const r = await cli(port, ['accounts', 'key', 'grok', 'Work key', '--stdin'], { stdin, env: { TMPDIR: tmp } });
      assert.equal(r.code, 2, r.out);
      assert.match(r.out, want);
    }
    assert.equal(seen.filter((x) => x.method === 'POST').length, 0, 'a refused key was sent');
    assert.deepEqual(fs.readdirSync(tmp).filter((f) => f.startsWith('kosmos-accountkey')), [], 'a key file was left in the temp folder');
  }));

test('kosmos#11389: after a key is sent, no file holding it is left in the temp folder', { skip: SKIP_POSIX_SHELL }, () => withStub(
  { 'GET /api/accounts': { json: BOARD }, 'POST /api/accounts/grok/key': { json: SAVED } }, async (port, seen) => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ak-tmp-11389-'));
    const r = await cli(port, ['accounts', 'key', 'grok', 'Work key', '--stdin'], { env: { TMPDIR: tmp } });
    assert.equal(r.code, 0, r.out);
    assert.ok(seen.some((x) => x.method === 'POST'), 'CONTROL: the key was sent');
    assert.deepEqual(fs.readdirSync(tmp).filter((f) => f.startsWith('kosmos-accountkey')), [], 'the key\'s file was left behind');
  }));

test('kosmos#11389: a name the board does not have, and a key the provider refuses, change nothing and say why', { skip: SKIP_POSIX_SHELL }, async () => {
  await withStub({ 'GET /api/accounts': { json: BOARD } }, async (port, seen) => {
    const r = await cli(port, ['accounts', 'key', 'grok', 'Nope', '--stdin']);
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /no Grok account called "Nope"/);
    assert.equal(seen.filter((x) => x.method === 'POST').length, 0);
  });
  await withStub({ 'GET /api/accounts': { json: BOARD }, 'POST /api/accounts/grok/key': { status: 400, json: { error: 'xAI did not accept this key.' } } }, async (port) => {
    const r = await cli(port, ['accounts', 'key', 'grok', 'Work key', '--stdin']);
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /The key was not changed: xAI did not accept this key\./);
  });
});

test('kosmos#11389: --help names the key subcommand (CONTROL: plain accounts --help still prints its own line)', { skip: SKIP_POSIX_SHELL }, () => withStub({}, async (port) => {
  const r = await cli(port, ['accounts', '--help'], { stdin: null });
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /^Usage: kosmos accounts   \(/m);
  assert.match(r.out, /kosmos accounts key <gemini\|grok> "<account>" --stdin/);
}));
