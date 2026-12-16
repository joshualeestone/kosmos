'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#11233 slice 2: `kosmos reply` says the board's quiet-hours sentence (the answer's `quiet` key) after "Sent",
 * on every kept path, and says nothing of quiet when the board sends none. Stub board as cli.reply-pin-11115.test.js.
 *
 *   node --test cli.reply-quiet-11233.test.js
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
const DATA = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-reply-quiet-')));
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

const SENTENCE = "It is your person's quiet hours until 7am their time, so their phone is not buzzed for it now. When quiet hours end, one notification can go, for the newest answer they have not answered, or seen on a Mac.";

test('#11233: the quiet sentence follows Sent, before a pin line; none without the key', { skip: SKIP_POSIX_SHELL }, async () => {
  await withStubBoard(JSON.stringify({ kept: true, quiet: SENTENCE }), async (port) => {
    const out = await runCli(['reply', 'Done.'], envFor(port));
    assert.equal(out.code, 0, out.stdout + out.stderr);
    assert.match(out.stdout, /Sent\. It is in their conversation with you\.\n *It is your person's quiet hours until 7am their time, so their phone is not buzzed for it now\. When quiet hours end, one notification can go, for the newest answer they have not answered, or seen on a Mac\./);
  });
  await withStubBoard(JSON.stringify({ kept: true, quiet: SENTENCE, pinned: { ok: true } }), async (port) => {
    const out = await runCli(['reply', 'Ship', '--pin', 'Thursday.'], envFor(port));
    assert.match(out.stdout, /quiet hours until 7am[^\n]*\n *Pinned as the current decision/);
  });
  await withStubBoard('{"kept":true}', async (port) => {
    const out = await runCli(['reply', 'Done.'], envFor(port));
    assert.equal(out.code, 0);
    assert.doesNotMatch(out.stdout, /quiet/, 'CONTROL: no key, nothing said');
  });
  // kosmos#11242: the sentences the Windows CLI refuses too (tools.windows-kosmos-cli-reply-quiet-11233.test.js).
  for (const bad of ['{"kept":true,"quiet":"line\u007fhere"}', JSON.stringify({ kept: true, quiet: 'line\u001bhere' }), JSON.stringify({ kept: true, quiet: 'line "here"' }), JSON.stringify({ kept: true, quiet: 'line \\here' })]) {
    await withStubBoard(bad, async (port) => {
      const out = await runCli(['reply', 'Done.'], envFor(port));
      assert.equal(out.code, 0);
      assert.match(out.stdout, /Sent\./);
      assert.doesNotMatch(out.stdout, /line/, JSON.stringify(bad));
    });
  }
});
