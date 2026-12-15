'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#11115 slice 2: `kosmos reply --pin "the decision"` sends pin: true with the words (the board pins the kept
 * reply: server.reply-pin-11115.test.js) and says whether it was pinned, read off the answer's last key. An older board
 * answers no pinned key, and the command says it was not pinned. Same stub-board pattern as
 * cli.reply-options-10699.test.js: a temp data root, so the command never reads this machine's board token.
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
const DATA = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-reply-pin-')));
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

test('#11115 slice 2: --pin (any position before --) sends pin: true with the words, and says it was pinned', { skip: SKIP_POSIX_SHELL }, () =>
  withStubBoard('{"kept":true,"pinned":{"ok":true}}', async (port, seen) => {
    const out = await runCli(['reply', 'Ship', '--pin', 'Thursday.'], envFor(port));
    assert.equal(out.code, 0, out.stdout + out.stderr);
    assert.equal(seen.length, 1);
    assert.equal(seen[0].text, 'Ship Thursday.');
    assert.equal(seen[0].pin, true);
    assert.match(out.stdout, /Sent\. It is in their conversation with you\./);
    assert.match(out.stdout, /Pinned as the current decision, above your conversation with them\./);
  }));

test('#11115 slice 2: a pin that replaced one says so; a refused pin says why and the reply still went', { skip: SKIP_POSIX_SHELL }, async () => {
  await withStubBoard('{"kept":true,"pinned":{"ok":true,"replaced":true}}', async (port) => {
    const out = await runCli(['reply', '--pin', 'New call.'], envFor(port));
    assert.equal(out.code, 0, out.stdout);
    assert.match(out.stdout, /Pinned as the current decision, in place of the one pinned before\./);
  });
  await withStubBoard('{"kept":true,"pinned":{"ok":false,"because":"we could not write the pin down on this computer"}}', async (port) => {
    const out = await runCli(['reply', '--pin', 'Kept anyway.'], envFor(port));
    assert.equal(out.code, 0, out.stdout);
    assert.match(out.stdout, /Sent\. It is in their conversation with you\./);
    assert.match(out.stdout, /It was not pinned: we could not write the pin down on this computer\. The reply itself was sent\./);
    assert.doesNotMatch(out.stdout, /That was not kept/, 'the pin\'s because was read as the reply\'s');
  });
});

test('#11115 slice 2: an older board (no pinned key) is said, and the reply still went', { skip: SKIP_POSIX_SHELL }, () =>
  withStubBoard('{"kept":true}', async (port) => {
    const out = await runCli(['reply', '--pin', 'Q.'], envFor(port));
    assert.equal(out.code, 0, out.stdout);
    assert.match(out.stdout, /It was not pinned: this Kosmos is older than --pin\. Update Kosmos to pin replies\./);
    assert.doesNotMatch(out.stdout, /pin it from your conversation/, 'an old board may have no page pin either');
  }));

test('#11115 slice 2: --pin twice or with a word is refused before the network; past -- it is words', { skip: SKIP_POSIX_SHELL }, () =>
  withStubBoard('{"kept":true}', async (port, seen) => {
    const twice = await runCli(['reply', '--pin', '--pin', 'Q.'], envFor(port));
    assert.equal(twice.code, 2, twice.stdout);
    assert.match(twice.stdout, /Give --pin once, so nothing was sent\./);
    const word = await runCli(['reply', '--pin=merge-hold', 'Q.'], envFor(port));
    assert.equal(word.code, 2, word.stdout);
    assert.match(word.stdout, /--pin takes no word in a reply/);
    assert.equal(seen.length, 0, 'a refused --pin reached the board');
    const words = await runCli(['reply', '--', 'use', '--pin'], envFor(port));
    assert.equal(words.code, 0, words.stdout);
    assert.equal(seen[0].pin, undefined);
    assert.equal(seen[0].text, 'use --pin');
  }));

test('#11115 slice 2: with --option too, the answers and the pin both go and both are said', { skip: SKIP_POSIX_SHELL }, () =>
  withStubBoard('{"kept":true,"optionsKept":2,"pinned":{"ok":true}}', async (port, seen) => {
    const out = await runCli(['reply', '--pin', '--option', 'Yes', '--option', 'No', 'Ship it?'], envFor(port));
    assert.equal(out.code, 0, out.stdout);
    assert.deepEqual(seen[0].options, ['Yes', 'No']);
    assert.equal(seen[0].pin, true);
    assert.match(out.stdout, /Sent, with 2 answers to tap\./);
    assert.match(out.stdout, /Pinned as the current decision/);
  }));

test('#11115 slice 2: a reply with --pin is not kept for later when another Kosmos is open', { skip: SKIP_POSIX_SHELL }, () =>
  withStubBoard('{"wrongWorld":true}', async (port) => {
    const out = await runCli(['reply', '--pin', 'Q.'], envFor(port));
    assert.equal(out.code, 1, out.stdout);
    assert.match(out.stdout, /a reply with --pin is not kept for later/);
  }));

test('#11115 slice 2 CONTROL: a reply without --pin sends no pin and says nothing of one; the usage names --pin', { skip: SKIP_POSIX_SHELL }, () =>
  withStubBoard('{"kept":true}', async (port, seen) => {
    const out = await runCli(['reply', 'plain'], envFor(port));
    assert.equal(out.code, 0, out.stdout);
    assert.equal('pin' in seen[0], false);
    assert.doesNotMatch(out.stdout, /pinned/i);
    const usage = await runCli(['reply'], envFor(port));
    assert.match(usage.stdout, /\[--pin\]/);
  }));

test('#11115 slice 2 review 5: --file --pin x.txt is refused (the path is the next word), with no request', { skip: SKIP_POSIX_SHELL }, () =>
  withStubBoard('{"kept":true,"pinned":{"ok":true}}', async (port, seen) => {
    const out = await runCli(['reply', '--file', '--pin', 'x.txt', 'Words.'], envFor(port));
    assert.equal(out.code, 2, out.stdout);
    assert.match(out.stderr + out.stdout, /--file needs/);
    assert.equal(seen.length, 0);
  }));
