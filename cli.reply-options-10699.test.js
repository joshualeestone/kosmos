'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#10699 part 2: `kosmos reply --option "Yes" --option "No" "the question"` sends the answers as `options` with the
 * words (the board keeps them: server.reply-options-10699.test.js). A board that kept them answers `optionsKept`; an older
 * one ignores `options`, and the command then says the person sees the question without buttons. Same stub-board pattern
 * as cli.reply-file-6726.test.js: a temp data root, so the command never reads this machine's board token.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');

const CLI = path.join(__dirname, 'install', 'kosmos');
const SKIP_POSIX_SHELL = require('./test-support/skip-on-win32').skipOnWin32('it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do');
const DATA = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-reply-options-')));
const HOME = path.join(DATA, 'home');
fs.mkdirSync(HOME);
test.after(() => fs.rmSync(DATA, { recursive: true, force: true }));

function runCli(args, env) {
  return new Promise((resolve, reject) => {
    const child = execFile(CLI, args, { env: env, cwd: DATA, timeout: 20000 }, (err, stdout, stderr) => {   // written out: the #4796 guard reads `env:`
      if (err && typeof err.code !== 'number') { reject(new Error('the CLI gave no exit code (' + (err.signal || err.code) + '). ' + (stderr || ''))); return; }
      resolve({ code: err ? err.code : 0, stdout: stdout || '', stderr: stderr || '' });
    });
    child.stdin.end('');
  });
}

function withStubBoard(reply, fn) {
  const seen = [];
  const server = http.createServer((req, res) => {
    if (req.method === 'POST' && req.url.startsWith('/api/reply')) {
      const chunks = [];
      req.on('data', (d) => chunks.push(d));
      req.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8');
        let body = null;
        try { body = JSON.parse(raw); } catch { body = { _unparsable: raw }; }
        seen.push(body);
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(reply);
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

const envFor = (port) => ({ PATH: process.env.PATH, HOME, TMPDIR: DATA, KOSMOS_PORT: String(port), TMUX_PANE: '%42', AGENT_WORKFORCE_DATA: DATA, KOSMOS_HOME: HOME });

test('kosmos#10699: --option (both spellings, any position before --) sends the answers with the words, escaped', { skip: SKIP_POSIX_SHELL }, () =>
  withStubBoard('{"kept":true,"optionsKept":3}', async (port, seen) => {
    const out = await runCli(['reply', '--option', 'Yes', 'Ship', 'it?', '--option=Not "yet"', '--option', 'a\\b'], envFor(port));
    assert.equal(out.code, 0, out.stdout + out.stderr);
    assert.equal(seen.length, 1);
    assert.equal(seen[0].text, 'Ship it?');
    assert.deepEqual(seen[0].options, ['Yes', 'Not "yet"', 'a\\b']);
    assert.match(out.stdout, /Sent, with 3 answers to tap\. It is in their conversation with you\./);
  }));

test('kosmos#10699: an older board (no optionsKept) is said, and the reply still went', { skip: SKIP_POSIX_SHELL }, () =>
  withStubBoard('{"kept":true}', async (port) => {
    const out = await runCli(['reply', '--option', 'Yes', '--option', 'No', 'Q?'], envFor(port));
    assert.equal(out.code, 0, out.stdout + out.stderr);
    assert.match(out.stdout, /This Kosmos is older and shows no answer buttons/);
    assert.match(out.stdout, /Sent\. It is in their conversation with you\./);
  }));

test('kosmos#10699: --option with no words is refused before the network; past -- it is words', { skip: SKIP_POSIX_SHELL }, () =>
  withStubBoard('{"kept":true}', async (port, seen) => {
    for (const args of [['reply', 'Q?', '--option'], ['reply', '--option=', 'Q?'], ['reply', '--option', '--stdin']]) {
      const r = await runCli(args, envFor(port));
      assert.equal(r.code, 2, args.join(' ') + ': ' + r.stdout);
      assert.match(r.stdout, /--option needs the answer's words/);
    }
    assert.equal(seen.length, 0, 'a refused --option reached the board');
    const words = await runCli(['reply', '--', 'use', '--option', 'Yes'], envFor(port));
    assert.equal(words.code, 0, words.stdout);
    assert.equal(seen[0].options, undefined);
    assert.equal(seen[0].text, 'use --option Yes');
  }));

test('kosmos#10699: the board\'s refusal of the answers is said, and the command fails', { skip: SKIP_POSIX_SHELL }, () =>
  withStubBoard('{"error":"a reply offers at most 6 answers"}', async (port) => {
    const out = await runCli(['reply', '--option', 'a', '--option', 'b', 'Q?'], envFor(port));
    assert.equal(out.code, 1);
    assert.match(out.stdout, /Kosmos refused that: a reply offers at most 6 answers\./);
  }));

test('kosmos#10699 CONTROL: a reply without --option sends no options and reads as before; the usage names --option', { skip: SKIP_POSIX_SHELL }, () =>
  withStubBoard('{"kept":true}', async (port, seen) => {
    const out = await runCli(['reply', 'plain'], envFor(port));
    assert.equal(out.code, 0, out.stdout);
    assert.equal('options' in seen[0], false);
    assert.match(out.stdout, /^ *Sent\. It is in their conversation with you\./m);
    const usage = await runCli(['reply'], envFor(port));
    assert.match(usage.stdout, /kosmos reply --option <answer>/);
  }));

test('kosmos#10699: more than 6 --option is refused before the network', { skip: SKIP_POSIX_SHELL }, () =>
  withStubBoard('{"kept":true}', async (port, seen) => {
    const args = ['reply'];
    for (let i = 1; i <= 7; i++) args.push('--option', 'a' + i);
    const r = await runCli(args.concat('Q?'), envFor(port));
    assert.equal(r.code, 2, r.stdout);
    assert.match(r.stdout, /More than 6 answers, so nothing was sent/);
    assert.equal(seen.length, 0);
  }));

test('kosmos#10699: an answer with a control character is refused before the network; a tab is folded, not refused', { skip: SKIP_POSIX_SHELL }, () =>
  withStubBoard('{"kept":true,"optionsKept":2}', async (port, seen) => {
    const bad = await runCli(['reply', '--option', 'a\u0001b', '--option', 'No', 'Q?'], envFor(port));
    assert.equal(bad.code, 2, bad.stdout);
    assert.match(bad.stdout, /An answer has a control character in it, so nothing was sent/);
    assert.equal(seen.length, 0);
    const tab = await runCli(['reply', '--option', 'a\tb', '--option', 'No', 'Q?'], envFor(port));
    assert.equal(tab.code, 0, tab.stdout);
    assert.deepEqual(seen[0].options, ['a b', 'No']);
  }));
