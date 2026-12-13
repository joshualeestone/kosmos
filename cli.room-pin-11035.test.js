'use strict';
/**
 * kosmos#11035 slice 1: `kosmos room pin <project-id> <post-id> [--kind <word>]` and `kosmos room unpin <project-id>
 * [<word>]`, the Mac and Linux CLI (install/kosmos). The server half is server.room-pins-11035.test.js; the Windows
 * twin is in tools.windows-kosmos-cli-token-only-4491.test.js's matrix.
 *
 * Harness as cli.agent-teams-11022.test.js: an in-process stub answering the CLI's own health check, and ASYNC child
 * processes (a synchronous one blocks the stub's event loop). The stub also keeps each request's body.
 */
require('./test-support/tmpscope');   // #4273: first, so every temp dir this file makes is contained and removed
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { scaleBudget } = require('./test-support/eventually');   // #5727 Group C: scale the CLI kill budget by host load (floor 1 so CI is byte-identical)
/* #4796: the CLI reads the board token from the data root. A fresh one here, so the live board's token never
   travels to this test's stub board. */
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-cli-room-pin-11035-'));
process.on('exit', () => { try { fs.rmSync(DATA, { recursive: true, force: true }); } catch { /* best effort */ } });
// The CLI reads board.token from store.ROOT under this data root; ask store where that is rather than assume it.
process.env.AGENT_WORKFORCE_DATA = DATA;
const ROOT = require('./engine/store').ROOT;
fs.mkdirSync(ROOT, { recursive: true });
fs.writeFileSync(path.join(ROOT, 'board.token'), 'board-tok-11035\n', { mode: 0o600 });

const CLI = path.join(__dirname, 'install', 'kosmos');
const SKIP_POSIX_SHELL = require('./test-support/skip-on-win32').skipOnWin32('it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do');   // kosmos#8378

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

function cli(port, args, extraEnv = {}) {
  return new Promise((resolve, reject) => {
    const env = { ...process.env, AGENT_WORKFORCE_DATA: DATA, KOSMOS_PORT: String(port) };
    // The CLI asks whether an agent runs it (its token, its session, or its pane's tmux claim): never the runner's own.
    for (const v of ['KOSMOS_AGENT_TOKEN', 'KOSMOS_AGENT_TOKEN_ONLY', 'KOSMOS_AGENT_SESSION', 'TMUX', 'TMUX_PANE']) delete env[v];
    Object.assign(env, extraEnv);    // ...unless an arm sets one on purpose
    const child = spawn(CLI, args, { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { out += d; });
    const killMs = scaleBudget(20000);
    const t = setTimeout(() => child.kill('SIGKILL'), killMs);
    child.on('close', (code, sig) => {
      clearTimeout(t);
      const r = { code, out };
      /* #3628: a killed CLI has no exit code; it must fail the test, never read as one. */
      if (typeof r.code !== 'number') { reject(new Error('the CLI gave no exit code (' + sig + '): killed by the ' + killMs + 'ms kill budget (#5727 scales it by host load). ' + out)); return; }
      resolve(r);
    });
  });
}


const PIN = 'POST /api/project/fleet/room/pin';
const UNPIN = 'POST /api/project/fleet/room/unpin';
const TOKEN = 'a'.repeat(64);
const sent = (seen, key) => seen.filter((s) => s.method + ' ' + s.url === key).map((s) => JSON.parse(s.body));

test('#11035: room pin sends the post and kind with the agent token and says it is shown first', { skip: SKIP_POSIX_SHELL }, () => withStub({
  [PIN]: { json: { ok: true, pin: { kind: 'merge-hold', id: 'm42', by: 'kitty', setAt: '2026-12-13T00:00:00.000Z' } } },
}, async (port, seen) => {
  const r = await cli(port, ['room', 'pin', 'fleet', '[m42]', '--kind', 'merge-hold'], { KOSMOS_AGENT_TOKEN: TOKEN });
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /Pinned m42 in fleet as merge-hold\. kosmos room fleet shows it first\./);
  assert.doesNotMatch(r.out, /It replaces/);
  const [b] = sent(seen, PIN);
  assert.equal(b.post, 'm42');
  assert.equal(b.kind, 'merge-hold');
  const req = seen.find((s) => s.method + ' ' + s.url === PIN);
  assert.equal(req.headers['x-kosmos-agent-token'], TOKEN);
}));

test('#11035: with no --kind the pin is status; a replaced pin is named', { skip: SKIP_POSIX_SHELL }, () => withStub({
  [PIN]: { json: { ok: true, pin: { kind: 'status', id: 'm9', by: '', setAt: 'x' }, replaced: { kind: 'status', id: 'm3', by: 'x', setAt: 'y' } } },   // the board's own shape (roompins.setPin): kind first
}, async (port, seen) => {
  const r = await cli(port, ['room', 'pin', 'fleet', 'm9']);
  assert.equal(r.code, 0, r.out);
  assert.equal(sent(seen, PIN)[0].kind, 'status');
  assert.match(r.out, /It replaces m3, which was pinned as status\./);
}));

test('#11035: room unpin says whether anything was pinned', { skip: SKIP_POSIX_SHELL }, async () => {
  await withStub({ [UNPIN]: { json: { ok: true, cleared: true } } }, async (port, seen) => {
    const r = await cli(port, ['room', 'unpin', 'fleet', 'merge-hold']);
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /Unpinned merge-hold in fleet\./);
    assert.equal(sent(seen, UNPIN)[0].kind, 'merge-hold');
  });
  await withStub({ [UNPIN]: { json: { ok: true, cleared: false } } }, async (port, seen) => {
    const r = await cli(port, ['room', 'unpin', 'fleet']);
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /Nothing was pinned as status in fleet, so nothing changed\./);
    assert.equal(sent(seen, UNPIN)[0].kind, 'status');
  });
});

test('#11035: the board\'s refusal is said in its own words', { skip: SKIP_POSIX_SHELL }, () => withStub({
  [PIN]: { status: 404, json: { error: 'post m5 is not in this room' } },
}, async (port) => {
  const r = await cli(port, ['room', 'pin', 'fleet', 'm5']);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /Kosmos did not pin that post: post m5 is not in this room\./);
}));

test('#11035: bad words are refused before anything is sent', { skip: SKIP_POSIX_SHELL }, () => withStub({}, async (port, seen) => {
  for (const args of [
    ['room', 'pin', 'fleet'],                          // no post
    ['room', 'pin', 'fleet', 'b12'],                   // not a post id
    ['room', 'pin', 'fleet', 'm5', '--kind', 'Big'],   // not a kind word
    ['room', 'pin', 'fleet', 'm5', 'm6'],              // a word too many
    ['room', 'unpin', 'fleet', '--kind', 'x'],         // --kind is pin's
    ['room', 'unpin'],                                 // no project
  ]) {
    const r = await cli(port, args);
    assert.equal(r.code, 2, args.join(' ') + ': ' + r.out);
  }
  assert.equal(seen.filter((s) => s.method === 'POST').length, 0);
}));

test('#11035: with Kosmos not running it says the post cannot be pinned', { skip: SKIP_POSIX_SHELL }, async () => {
  const port = await new Promise((resolve) => { const s = http.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); }); });
  const r = await cli(port, ['room', 'unpin', 'fleet']);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /the post cannot be unpinned/);
});

const POST = 'POST /api/post';
test('#11035: post --pin sends the word and says it was pinned; a failed pin says how to pin it', { skip: SKIP_POSIX_SHELL }, async () => {
  await withStub({ [POST]: { json: { delivery: { state: 'placed', id: 'm77' }, pinned: { kind: 'merge-hold', replaced: 'm3' } } } }, async (port, seen) => {
    const r = await cli(port, ['post', '--pin', 'merge-hold', 'fleet', 'MERGE HOLD: kosmos']);
    assert.equal(r.code, 0, r.out);
    assert.equal(sent(seen, POST)[0].pin, 'merge-hold');
    assert.match(r.out, /Posted to fleet\./);
    assert.match(r.out, /Pinned as merge-hold: kosmos room fleet shows it first\. It replaces m3\./);
  });
  await withStub({ [POST]: { json: { delivery: { state: 'placed', id: 'm78' }, pinned: { kind: 'status', because: 'this room already has 5 pins; unpin one first' } } } }, async (port) => {
    const r = await cli(port, ['post', '--pin=status', 'fleet', 'hello']);
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /Posted to fleet\./);
    assert.match(r.out, /It was not pinned: this room already has 5 pins; unpin one first\. kosmos room pin fleet <post-id> --kind status pins it\./);
  });
  // CONTROL: no --pin sends no pin field and says nothing about pins.
  await withStub({ [POST]: { json: { delivery: { state: 'placed', id: 'm79' } } } }, async (port, seen) => {
    const r = await cli(port, ['post', 'fleet', 'hello']);
    assert.equal(r.code, 0, r.out);
    assert.equal(Object.prototype.hasOwnProperty.call(sent(seen, POST)[0], 'pin'), false);
    assert.doesNotMatch(r.out, /[Pp]inned/);
  });
});

test('#11035 review 1: a board older than --pin posts it unpinned, and the CLI says so; --pin does not take a flag as its word', { skip: SKIP_POSIX_SHELL }, async () => {
  await withStub({ [POST]: { json: { delivery: { state: 'placed', id: 'm80' } } } }, async (port) => {
    const r = await cli(port, ['post', '--pin', 'merge-hold', 'fleet', 'hello']);
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /Posted to fleet\./);
    assert.match(r.out, /It was not pinned: this Kosmos is older than --pin\. Update Kosmos, then kosmos room pin fleet <post-id> --kind merge-hold\./);
  });
  await withStub({}, async (port, seen) => {
    const r = await cli(port, ['post', '--pin', '--stdin', 'fleet']);
    assert.equal(r.code, 2, r.out);
    assert.match(r.out, /--pin takes a word, like merge-hold\./);
    assert.equal(seen.filter((s) => s.method === 'POST').length, 0);
  });
});

test('#11035 review 3: a --pin post is not kept for later when the board serves another Kosmos (it would be replayed unpinned)', { skip: SKIP_POSIX_SHELL }, async () => {
  await withStub({ [POST]: { status: 421, json: { wrongWorld: true } } }, async (port) => {
    const r = await cli(port, ['post', '--pin', 'merge-hold', 'fleet', 'MERGE HOLD']);
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /Nothing was posted: this board is serving another Kosmos, and a post with --pin is not kept to send later\./);
    assert.doesNotMatch(r.out, /Send it again once your Kosmos is open/);   // the outbox was never reached
  });
  // Control: the same answer without --pin is kept (the outbox path is reached at all).
  await withStub({ [POST]: { status: 421, json: { wrongWorld: true } } }, async (port) => {
    const r = await cli(port, ['post', 'fleet', 'MERGE HOLD']);
    assert.doesNotMatch(r.out, /a post with --pin is not kept/);
    assert.match(r.out, /Send it again once your Kosmos is open/);   // the outbox path answered
  });
});
