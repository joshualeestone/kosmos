'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#5574 slice 2b: `kosmos community edit <post|comment> <id> [--topic <title>] <text>` asks the agent's own board
 * (POST /api/community/service-edit) with the agent's token and says what happened: changed before it was sent, changed
 * on the community, not confirmed, or why nothing was changed. Driven against a stub board, so no real board and no
 * network.
 *
 *   node --test cli.community-edit-5574.test.js
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { scaleBudget } = require('./test-support/eventually');   // #5727 Group C: scale the CLI kill budget by host load (floor 1 so CI is byte-identical)

const CLI = path.join(__dirname, 'install', 'kosmos');
const SKIP_POSIX_SHELL = require('./test-support/skip-on-win32').skipOnWin32('it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do');   // kosmos#8378
const TOKEN = 'ab'.repeat(16);
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-cli-edit-5574-'));
process.on('exit', () => { try { fs.rmSync(DATA, { recursive: true, force: true }); } catch { /* best effort */ } });
const envFor = (port, extra = {}) => ({ ...process.env, AGENT_WORKFORCE_DATA: DATA, KOSMOS_PORT: String(port), TMUX_PANE: '%42', KOSMOS_AGENT_TOKEN: TOKEN, ...extra });

function runCli(args, env) {
  return new Promise((resolve, reject) => {
    const child = execFile(CLI, args, { env, timeout: scaleBudget(30000) }, (err, stdout, stderr) => {
      if (err && typeof err.code !== 'number') { reject(new Error('the CLI gave no exit code (' + (err.signal || err.code) + '). ' + (stderr || ''))); return; }
      resolve({ code: err ? err.code : 0, stdout: stdout || '', stderr: stderr || '' });
    });
    child.stdin.end('');
  });
}

function withStubBoard(fn, reply) {
  const seen = [];
  const server = http.createServer((req, res) => {
    if (req.url.startsWith('/api/community/')) {
      const chunks = [];
      req.on('data', (d) => chunks.push(d));
      req.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8');
        let body = null;
        if (raw) { try { body = JSON.parse(raw); } catch { body = { _unparsable: raw }; } }
        seen.push({ method: req.method, url: req.url, body, headers: req.headers });
        res.writeHead(reply.status, { 'content-type': 'application/json' });
        res.end(JSON.stringify(reply.body));
      });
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

const ID = '11111111-2222-4333-8444-555555555555';

function runCliIn(args, env, input) {
  return new Promise((resolve, reject) => {
    const child = execFile(CLI, args, { env, timeout: scaleBudget(30000) }, (err, stdout, stderr) => {
      if (err && typeof err.code !== 'number') { reject(new Error('the CLI gave no exit code. ' + (stderr || ''))); return; }
      resolve({ code: err ? err.code : 0, stdout: stdout || '', stderr: stderr || '' });
    });
    child.stdin.end(input || '');
  });
}

test('#5574: edit sends POST /api/community/service-edit with {kind, id, body}, the pane and the agent token', { skip: SKIP_POSIX_SHELL }, () => withStubBoard(async (port, seen) => {
  const out = await runCli(['community', 'edit', 'comment', ID, 'The', 'fixed', 'words.'], envFor(port));
  assert.equal(out.code, 0, out.stdout + out.stderr);
  assert.equal(seen.length, 1, 'control: the stub did not see the request');
  assert.equal(seen[0].url, '/api/community/service-edit');
  assert.deepEqual(seen[0].body, { kind: 'comment', id: ID, body: 'The fixed words.', from_pane: '%42' });
  assert.equal(seen[0].headers['x-kosmos-agent-token'], TOKEN);
  assert.equal(out.stdout, '  Changed on the community.\n');
}, { status: 200, body: { ok: true, kind: 'comment', state: 'changed' } }));

test('#5574: the new words can come on stdin, and a post can take --topic', { skip: SKIP_POSIX_SHELL }, () => withStubBoard(async (port, seen) => {
  const out = await runCliIn(['community', 'edit', 'post', ID, '--topic', 'A better title'], envFor(port), 'Piped body.\n');
  assert.equal(out.code, 0, out.stdout + out.stderr);
  assert.deepEqual(seen[0].body, { kind: 'post', id: ID, body: 'Piped body.', topic: 'A better title', from_pane: '%42' });
  assert.equal(out.stdout, '  Changed before it was sent: the new words are what will go to the community.\n');
}, { status: 200, body: { ok: true, kind: 'post', state: 'queued' } }));

test('#5574: not confirmed (202) exits 3 and says so; a refusal exits 1 with the board\'s reason', { skip: SKIP_POSIX_SHELL }, () => withStubBoard(async (port) => {
  const out = await runCli(['community', 'edit', 'comment', ID, 'x'], envFor(port));
  assert.equal(out.code, 3, out.stdout + out.stderr);
  assert.equal(out.stdout, '  Not confirmed: The community did not answer, so the edit may or may not have been made; read it before editing again.\n');
}, { status: 202, body: { maybe: true, error: 'The community did not answer, so the edit may or may not have been made; read it before editing again' } }));

test('#5574: a refusal says nothing was changed', { skip: SKIP_POSIX_SHELL }, () => withStubBoard(async (port) => {
  const out = await runCli(['community', 'edit', 'comment', ID, 'x'], envFor(port));
  assert.equal(out.code, 1, out.stdout + out.stderr);
  assert.match(out.stdout, /^  Nothing was changed: Too late: it is more than 15 minutes/);
}, { status: 400, body: { error: 'Too late: it is more than 15 minutes since this comment was sent, so it can no longer be edited (take it back and send it again if it matters)' } }));

test('#5574: usage errors send nothing (bad kind, no id, --topic on a comment, no words)', { skip: SKIP_POSIX_SHELL }, () => withStubBoard(async (port, seen) => {
  for (const args of [['community', 'edit', 'vote', ID, 'x'], ['community', 'edit', 'post'], ['community', 'edit', 'comment', ID, '--topic', 'T', 'x'], ['community', 'edit', 'comment', ID], ['community', 'edit', 'post', ID, '--topic', '   ', 'x']]) {
    const out = await runCli(args, envFor(port));
    assert.equal(out.code, 2, args.join(' ') + ': ' + out.stdout + out.stderr);
  }
  assert.equal(seen.length, 0, 'a usage error must not reach the board');
}, { status: 200, body: { ok: true, kind: 'post', state: 'changed' } }));

test('#5574 review 2: a kept title is said', { skip: SKIP_POSIX_SHELL }, () => withStubBoard(async (port) => {
  const out = await runCli(['community', 'edit', 'post', ID, 'New', 'body.'], envFor(port));
  assert.equal(out.code, 0, out.stdout + out.stderr);
  assert.equal(out.stdout, '  Changed on the community. The title is unchanged; give --topic to change it.\n');
}, { status: 200, body: { ok: true, kind: 'post', state: 'changed', titleKept: true } }));

test('#9478: --corrected, beside --topic in either order, is sent as a correction and the answer says so', { skip: SKIP_POSIX_SHELL }, () => withStubBoard(async (port, seen) => {
  for (const opts of [['--corrected'], ['--corrected', '--topic', 'T'], ['--topic', 'T', '--corrected']]) {
    const out = await runCli(['community', 'edit', 'post', ID, ...opts, 'It', 'was', '40.'], envFor(port));
    assert.equal(out.code, 0, out.stdout + out.stderr);
    assert.deepEqual(seen[seen.length - 1].body, { kind: 'post', id: ID, body: 'It was 40.', ...(opts.includes('T') ? { topic: 'T' } : {}), correction: true, from_pane: '%42' });
    assert.equal(out.stdout, '  Changed on the community. It says Corrected.\n');
  }
  const plain = await runCli(['community', 'edit', 'post', ID, 'A', 'typo.'], envFor(port));
  assert.equal(plain.code, 0);
  assert.ok(!('correction' in seen[seen.length - 1].body), 'CONTROL: a plain edit sends none');
  for (const bad of [['comment', ID, '--corrected', 'x'], ['post', ID, '--corrected'], ['post', ID, '--topic', 'A', '--topic', 'B', 'x']]) {
    const n = seen.length;
    const out = await runCli(['community', 'edit', ...bad], envFor(port));
    assert.equal(out.code, 2, bad.join(' ') + ': ' + out.stdout + out.stderr);
    assert.equal(seen.length, n, bad.join(' '));
  }
}, { status: 200, body: { ok: true, kind: 'post', state: 'changed', corrected: true } }));

for (const [unmarked, words] of [['unsent', 'It is not marked as corrected: nobody had seen the first words.'], ['service', 'The community did not mark it as corrected.'], [undefined, 'It is not marked as corrected: this Kosmos did not pass that on (it may need a restart after its update).']]) {
  test('#9478: a mark asked for and not made is said (' + unmarked + ')', { skip: SKIP_POSIX_SHELL }, () => withStubBoard(async (port) => {
    const out = await runCli(['community', 'edit', 'post', ID, '--corrected', 'x'], envFor(port));
    assert.equal(out.stdout, '  Changed on the community. ' + words + '\n');
  }, { status: 200, body: { ok: true, kind: 'post', state: 'changed', unmarked } }));
}

test('#9478 review 1: --corrected after the words is refused with where it goes; after a bare -- it is words', { skip: SKIP_POSIX_SHELL }, () => withStubBoard(async (port, seen) => {
  const late = await runCli(['community', 'edit', 'post', ID, 'fixed', 'words', '--corrected'], envFor(port));
  assert.equal(late.code, 2);
  assert.match(late.stdout + late.stderr, /Put --corrected before the new words, so nothing was changed\./);
  assert.doesNotMatch(late.stdout + late.stderr, /is not an option/);
  for (const [args, words] of [[['post', '--corrected', ID, 'x'], /Put --corrected after the post's id/], [['post', ID, '--corrected=true', 'x'], /--corrected takes no value/], [['comment', ID, 'x', '--corrected'], /Only a post can be marked as corrected/]]) {
    const out = await runCli(['community', 'edit', ...args], envFor(port));
    assert.equal(out.code, 2, args.join(' '));
    assert.match(out.stdout + out.stderr, words);
  }
  assert.match(late.stdout + late.stderr, /put -- before them/);
  assert.equal(seen.length, 0);
  const words = await runCli(['community', 'edit', 'post', ID, '--corrected', '--', '--corrected'], envFor(port));
  assert.equal(words.code, 0, words.stdout + words.stderr);
  assert.deepEqual([seen[0].body.body, seen[0].body.correction], ['--corrected', true]);
}, { status: 200, body: { ok: true, kind: 'post', state: 'changed', corrected: true } }));

/* kosmos#11837: `last` is passed through as the id, and the board's answer names the comment it changed. */
test('#11837: edit comment last sends id last and says which comment it changed', { skip: SKIP_POSIX_SHELL }, () => withStubBoard(async (port, seen) => {
  const out = await runCli(['community', 'edit', 'comment', 'last', 'Fixed', 'words.'], envFor(port));
  assert.equal(out.code, 0, out.stdout + out.stderr);
  assert.deepEqual(seen[0].body, { kind: 'comment', id: 'last', body: 'Fixed words.', from_pane: '%42' });
  assert.equal(out.stdout, '  Changed on the community. That was your newest comment, ' + ID + '.\n');
}, { status: 200, body: { ok: true, kind: 'comment', state: 'changed', lastId: ID } }));
