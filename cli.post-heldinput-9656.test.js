'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#9656: a room post that a member's own input box held (unsent text in it) said "Everyone on it has it
 * waiting", so the sender never learned one copy waits on that box. The board now names such members in `heldInput`
 * (a list of names), and both CLIs name them at once. A stub board answers the post, so this pins the CLIs' reading.
 *
 *   node --test cli.post-heldinput-9656.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { execFile } = require('node:child_process');

const CLI = path.join(__dirname, 'install', 'kosmos');
const WIN_CLI = path.join(__dirname, 'tools', 'windows', 'kosmos-cli.js');
const SKIP_POSIX_SHELL = require('./test-support/skip-on-win32').skipOnWin32('it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do');
const { withoutAgentIdentity } = require('./test-support/agent-env');   // never run the CLI as the agent running the test
const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'heldinput-cli-'));
const DATA = path.join(SANDBOX, 'data');
test.after(() => { try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch {} });

function run(file, args, env) {
  return new Promise((resolve, reject) => {
    const [cmd, argv] = file === CLI ? [CLI, args] : [process.execPath, [WIN_CLI, ...args]];
    execFile(cmd, argv, { env, timeout: 20000 }, (err, stdout, stderr) => {
      if (err && typeof err.code !== 'number') { reject(new Error('the CLI gave no exit code (' + (err.signal || err.code) + ')')); return; }
      resolve({ code: err ? err.code : 0, stdout: stdout || '', stderr: stderr || '' });
    });
  });
}

/* Post once against a stub board that answers with `delivery`, and return what the CLI printed. */
function postAgainst(file, delivery) {
  const server = http.createServer((req, res) => {
    if (req.method === 'POST' && req.url.startsWith('/api/post')) {
      req.resume();
      req.on('end', () => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ delivery })); });
      return;
    }
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end('<title>Kosmos</title>Agent Workforce');
  });
  return new Promise((resolve, reject) => {
    server.listen(0, '127.0.0.1', async () => {
      let out = null; let failure = null;
      try {
        const env = { ...withoutAgentIdentity(process.env), AGENT_WORKFORCE_DATA: DATA, KOSMOS_PORT: String(server.address().port), TMUX_PANE: '%42' };
        out = await run(file, ['post', 'proj', '@all an update'], env);
      } catch (e) { failure = e; }
      server.close(() => (failure ? reject(failure) : resolve(out)));
    });
  });
}

const HELD_LINE = /Held for casey, kit: their input boxes hold text not yet sent, so the post is not typed there yet; it is in the room meanwhile\. Do not re-post\./;
const HELD_ONE = /Held for casey: its input box holds text not yet sent, so the post is not typed there yet; it is in the room meanwhile\. Do not re-post\./;

for (const [label, file] of [['bash', CLI], ['Windows', WIN_CLI]]) {
  const skip = file === CLI && SKIP_POSIX_SHELL;
  test(`kosmos#9656: ${label} kosmos post names the members whose input box held it`, { skip }, async () => {
    const out = await postAgainst(file, { state: 'placed', because: null, id: 'm1', outcomes: { mara: 'placed', casey: 'held', kit: 'held' }, heldInput: ['casey', 'kit'], text: 'x' });
    assert.equal(out.code, 0, out.stdout + out.stderr);
    assert.match(out.stdout, /Posted to proj\. Everyone else on it has it waiting\./);
    assert.match(out.stdout, HELD_LINE);
  });
  test(`kosmos#9656: ${label} one held member is named in the singular`, { skip }, async () => {
    const out = await postAgainst(file, { state: 'placed', because: null, id: 'm1', outcomes: { mara: 'placed', casey: 'held' }, heldInput: ['casey'], text: 'x' });
    assert.equal(out.code, 0, out.stdout + out.stderr);
    assert.match(out.stdout, HELD_ONE);
  });
  test(`kosmos#9656: ${label} an unconfirmed post names them too, and keeps its exit 3`, { skip }, async () => {
    const out = await postAgainst(file, { state: 'unconfirmed', because: null, id: 'm1', outcomes: { mara: 'unconfirmed', casey: 'held', kit: 'held' }, heldInput: ['casey', 'kit'], text: 'x' });
    assert.equal(out.code, 3, out.stdout + out.stderr);
    assert.match(out.stdout + out.stderr, HELD_LINE);
  });
  test(`kosmos#9656 CONTROL: ${label} a post held for another reason (a usage limit), or none, names nobody`, { skip }, async () => {
    const limit = await postAgainst(file, { state: 'placed', because: null, id: 'm1', outcomes: { mara: 'placed', casey: 'held' }, heldUntil: { casey: '2026-12-01T23:00:00.000Z' }, text: 'x' });
    assert.equal(limit.code, 0);
    assert.doesNotMatch(limit.stdout + limit.stderr, /input box/);
    const plain = await postAgainst(file, { state: 'placed', because: null, id: 'm1', outcomes: { mara: 'placed' }, text: 'x' });
    assert.doesNotMatch(plain.stdout + plain.stderr, /Held for/);
    assert.match(plain.stdout, /Everyone on it has it waiting\./, 'nobody held: the old sentence');
    const empty = await postAgainst(file, { state: 'placed', because: null, id: 'm1', outcomes: { mara: 'placed' }, heldInput: [], text: 'x' });
    assert.match(empty.stdout, /Everyone on it has it waiting\./, 'an empty list names nobody');
    assert.doesNotMatch(empty.stdout + empty.stderr, /Held for|Everyone else/);
  });
  test(`kosmos#9656: ${label} post words that spell the field print nothing extra`, { skip }, async () => {
    const out = await postAgainst(file, { state: 'placed', because: null, id: 'm1', outcomes: { mara: 'placed' }, text: 'a "heldInput":["fake"] here' });
    assert.doesNotMatch(out.stdout + out.stderr, /Held for|Everyone else/);
  });
}
