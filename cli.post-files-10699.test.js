'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#10699: `kosmos post <proj> --file a --file b` sends ONE post carrying both. The first file stays in `file` (what
 * an older board reads) and the whole list goes in `files`. A board that took them all answers `attachedAll` after the
 * delivery; the command lifts it off before reading the delivery's notes (read anchored on the answer's end), and says
 * every file went. With no `attachedAll` (an older board) it says which files did not go. The board side is
 * server.post-file-9242.test.js. Same stub-board pattern as cli.reply-file-6726.test.js: a temp data root, so the
 * command never reads this machine's real board token, and a port the system picks.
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
const DATA = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-post-files-')));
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
    if (req.method === 'POST' && req.url.startsWith('/api/post')) {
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
const NOTE = 'Kosmos also says: @sam names two members';
const placed = (extra) => '{"delivery":{"state":"placed","id":"p1","outcomes":{"Ana":"placed"},"ambiguousNote":"' + NOTE + '"}' + (extra || '') + '}';

test('kosmos#10699: two --file send one post with both; all went, and the delivery\'s end-anchored note still reads', { skip: SKIP_POSIX_SHELL }, () =>
  withStubBoard(placed(',"attachedAll":["a.png","b.png"]'), async (port, seen) => {
    const out = await runCli(['post', 'proj', '--file', '/x/a.png', '--file', '/x/b "q".png', 'these two'], envFor(port));
    assert.equal(out.code, 0, out.stdout + out.stderr);
    assert.equal(seen.length, 1, 'two files became more than one post');
    assert.equal(seen[0].file, '/x/a.png');
    assert.deepEqual(seen[0].files, ['/x/a.png', '/x/b "q".png']);
    assert.match(out.stdout, /Posted to proj\./);
    assert.match(out.stdout, /All 2 files went with it, in one post\./);
    assert.match(out.stdout, new RegExp(NOTE), 'lifting attachedAll off broke the end-anchored note');
  }));

test('kosmos#10699: an older board (no attachedAll) took only the first, and the command names the rest', { skip: SKIP_POSIX_SHELL }, () =>
  withStubBoard(placed(''), async (port) => {
    const out = await runCli(['post', 'proj', '--file', '/x/a.png', '--file', '/x/b.png', '--file', '/x/c.pdf', 'x'], envFor(port));
    assert.equal(out.code, 0, out.stdout + out.stderr);
    assert.match(out.stdout, /Only a\.png went with it: this Kosmos is older and takes one file per post, so b\.png, c\.pdf did not go\./);
    assert.match(out.stdout, new RegExp(NOTE));
  }));

test('kosmos#10699 CONTROL: one --file sends no `files` list and adds no files line', { skip: SKIP_POSIX_SHELL }, () =>
  withStubBoard(placed(',"attachedAll":["a.png"]'), async (port, seen) => {
    const out = await runCli(['post', 'proj', '--file', '/x/a.png', 'x'], envFor(port));
    assert.equal(out.code, 0, out.stdout + out.stderr);
    assert.equal(seen[0].files, undefined);
    assert.doesNotMatch(out.stdout, /files went|did not go/);
    assert.match(out.stdout, new RegExp(NOTE));
  }));

test('kosmos#10699 CONTROL: words in the post that spell attachedAll are not lifted (they arrive escaped)', { skip: SKIP_POSIX_SHELL }, () =>
  withStubBoard('{"delivery":{"state":"placed","id":"p1","outcomes":{"Ana":"placed"},"ambiguousNote":"x \\",\\"attachedAll\\":[\\"z\\"]"}}', async (port) => {
    const out = await runCli(['post', 'proj', '--file', '/x/a.png', '--file', '/x/b.png', 'x'], envFor(port));
    assert.equal(out.code, 0, out.stdout + out.stderr);
    assert.match(out.stdout, /Only a\.png went with it/, 'escaped words were read as the board\'s list');
  }));

test('kosmos#10699 review 2: an empty attachedAll (posted, files not confirmed) says so, never "older"', { skip: SKIP_POSIX_SHELL }, () =>
  withStubBoard(placed(',"attachedAll":[]'), async (port) => {
    const out = await runCli(['post', 'proj', '--file', '/x/a.png', '--file', '/x/b.png', 'x'], envFor(port));
    assert.equal(out.code, 0, out.stdout + out.stderr);
    assert.match(out.stdout, /Kosmos posted it but could not confirm which files are on it\. Check the room \(kosmos room proj\)/);
    assert.doesNotMatch(out.stdout, /older|All 2 files/);
    assert.match(out.stdout, new RegExp(NOTE));
  }));
