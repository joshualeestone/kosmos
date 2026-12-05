'use strict';
require('../test-support/tmpscope'); // kosmos#4273: this file's temp dirs, removed when it exits
/* kosmos#9976, the Windows twin of #9950: just before Claude edits a file, the Windows report hook asks the board to
 * keep a copy with as=hook, and when the board answers with the PreToolUse JSON (another agent on the project wrote the
 * file minutes ago) the hook prints it, as the Mac hook does. The body is read for at most KEEP_BODY_MS and
 * KEEP_BODY_BYTES, then cancelled, so a body that never finishes still does not hold the run (#8014). "win32" in this
 * file's name puts it on the real Windows runner (tools/windows-tests.js), where #8014's crash was seen.
 *   node --test engine/kosmos-report-hook.win32-samefile-9976.test.js */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');
const boardproof = require('./boardproof');
const hook = require('./kosmos-report-hook');

const HOOK = path.join(__dirname, 'kosmos-report-hook.js');
const AGENT = 'c9c9c9c9c9c9c9c9';
const NOTICE = JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse',
  additionalContext: 'Kosmos: another agent, kitty, wrote "a.md" in this project 3 minutes ago, and you are writing it now.' } });
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'rhk9976-'));
const EDIT = { hook_event_name: 'PreToolUse', tool_name: 'Edit', tool_input: { file_path: path.join(TMP, 'a.md'), old_string: 'a', new_string: 'b' }, cwd: TMP, session_id: 's' };

test('keepHookLine passes on one PreToolUse hook JSON line and nothing else', () => {
  assert.equal(hook.keepHookLine(NOTICE), NOTICE);
  assert.equal(hook.keepHookLine(NOTICE + '\n'), NOTICE, 'one trailing newline is the line\'s end');
  for (const t of ['', '{"kept":true,"recorded":true}', '{"hookSpecificOutput":{"hookEventName":"UserPromptSubmit","additionalContext":"x"}}',
    NOTICE + '\n' + NOTICE, NOTICE.replace('"PreToolUse"', '"PreToolUse"\r'), ' ' + NOTICE, NOTICE.slice(0, -1), null, undefined]) {
    assert.equal(hook.keepHookLine(t), '', 'passed on: ' + JSON.stringify(t));
  }
});

let n = 0;
async function runMain(answer) {
  const calls = []; const out = [];
  const fetchImpl = async (url, init) => {
    calls.push(url);
    if (url.includes('/api/undo/keep')) return answer();
    return new Response('{"recorded":true}', { status: 200 });
  };
  const code = await hook.main({
    input: JSON.stringify(EDIT), env: { KOSMOS_AGENT_TOKEN: AGENT }, url: 'http://127.0.0.1:16180', boardToken: 'BT',
    fetchImpl, throttleDir: path.join(TMP, 't' + (n++)), ppid: 4242, now: () => 1000, stdout: (s) => out.push(s),
    platform: 'win32',
  });
  return { code, calls, out: out.join('') };
}

test('the keep call asks as the hook, and the board\'s notice is printed alone, on its own line', async () => {
  const r = await runMain(() => new Response(NOTICE, { status: 200 }));
  assert.equal(r.code, 0);
  assert.ok(r.calls.some((u) => u.endsWith('/api/undo/keep?as=hook')), 'keep not asked as the hook: ' + r.calls.join(' '));
  // Claude Code reads a hook's stdout as ONE JSON document: the same run also sends its report (a fresh throttle), and
  // the notice must still be all that is printed, so a PreToolUse printer added later fails here.
  assert.ok(r.calls.some((u) => !u.includes('/api/undo/keep') && !u.includes('/api/board-proof')), 'no report sent in this run, so it does not pin the one-line rule: ' + r.calls.join(' '));
  assert.equal(r.out, NOTICE + '\n');
});

test('nothing is printed for an empty answer, an older board\'s JSON, a refusal, or a body too long to be the notice', async () => {
  const cases = {
    empty: () => new Response('', { status: 200 }),
    olderBoard: () => new Response('{"kept":false,"recorded":true}', { status: 200 }),
    refused: () => new Response(NOTICE, { status: 403 }),
    tooLong: () => new Response(NOTICE.replace('now.', 'now.' + 'x'.repeat(5000)), { status: 200 }),
    twoLines: () => new Response(NOTICE + '\n' + NOTICE, { status: 200 }),
    threw: () => { throw new Error('ECONNREFUSED'); },
  };
  for (const [name, answer] of Object.entries(cases)) {
    const r = await runMain(answer);
    assert.equal(r.code, 0, name);
    assert.ok(r.calls.some((u) => u.endsWith('/api/undo/keep?as=hook')), name + ': the keep call was never made, so this case tests nothing');
    assert.equal(r.out, '', name + ' printed: ' + r.out);
  }
});

// --- The hook as Claude Code runs it: a real child process against a board on loopback (#8014's shape). ---

function fakeBoard(keepAnswer) {
  const seen = []; const at = [];
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://127.0.0.1');
    seen.push(req.url); at.push(Date.now());
    req.resume();
    req.on('end', () => {
      if (u.pathname === boardproof.PROOF_PATH) {
        const a = boardproof.answer(Object.fromEntries(u.searchParams), () => [AGENT], req.socket.localPort, req.socket.localAddress);
        res.writeHead(a.status, { 'content-type': 'application/json' }); res.end(JSON.stringify(a.body)); return;
      }
      if (u.pathname === '/api/undo/keep') { keepAnswer(res); return; }
      res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"recorded":true}');
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port, seen, at })));
}

function runHook(port, evt) {
  const tmp = fs.mkdtempSync(path.join(TMP, 'run-'));
  const env = { ...process.env, KOSMOS_PORT: String(port), KOSMOS_AGENT_TOKEN: AGENT, KOSMOS_AGENT_TOKEN_ONLY: '1', TEMP: tmp, TMP: tmp, TMPDIR: tmp };
  const child = spawn(process.execPath, [HOOK], { env, stdio: ['pipe', 'pipe', 'pipe'] });
  let out = ''; let err = '';
  child.stdout.on('data', (d) => { out += d; });
  child.stderr.on('data', (d) => { err += d; });
  child.stdin.end(JSON.stringify(evt));
  return new Promise((resolve) => child.on('close', (code) => resolve({ code, out, err, closedAt: Date.now() })));
}

// How long the hook took between the board seeing the keep call and its next request (or its close): a hook that
// waited on the keep answer's body would sit here until the call's abort timer. Same bound as #8014's test (#8968).
const TAIL_MS = 1950;
function afterKeep(b, r) {
  const i = b.seen.findIndex((u) => u.startsWith('/api/undo/keep'));
  assert.ok(i >= 0, 'the edit never asked for a copy: ' + b.seen.join(' '));
  return (i + 1 < b.at.length ? b.at[i + 1] : r.closedAt) - b.at[i];
}

test('a real run prints the board\'s notice whole and exits 0 on its own', async () => {
  const b = await fakeBoard((res) => { res.writeHead(200, { 'content-type': 'text/plain' }); res.end(NOTICE); });
  try {
    const r = await runHook(b.port, EDIT);
    assert.equal(r.code, 0, 'exit ' + r.code + ': ' + r.err);
    assert.ok(b.seen.includes('/api/undo/keep?as=hook'), 'keep not asked as the hook: ' + b.seen.join(' '));
    assert.equal(r.out, NOTICE + '\n');
    assert.ok(r.closedAt - b.at[b.at.length - 1] < TAIL_MS, 'the run waited for the 2 s backstop');
  } finally { b.server.closeAllConnections(); b.server.close(); }
});

test('a notice whose body comes a moment after its headers is still printed whole', async () => {
  // The happy path must not depend on the body arriving in the same tick as the headers.
  const b = await fakeBoard((res) => {
    res.writeHead(200, { 'content-type': 'text/plain' }); res.write(NOTICE.slice(0, 40));
    setTimeout(() => res.end(NOTICE.slice(40)), 100);
  });
  try {
    const r = await runHook(b.port, EDIT);
    assert.equal(r.code, 0, 'exit ' + r.code + ': ' + r.err);
    assert.equal(r.out, NOTICE + '\n');
  } finally { b.server.closeAllConnections(); b.server.close(); }
});

test('a notice whose body never finishes prints nothing and holds the edit for the body bound only', async () => {
  // Headers and most of the line, then nothing: a half line must never reach Claude Code.
  const b = await fakeBoard((res) => { res.writeHead(200, { 'content-type': 'text/plain' }); res.write(NOTICE.slice(0, 60)); });
  try {
    const r = await runHook(b.port, EDIT);
    assert.equal(r.code, 0, 'exit ' + r.code + ': ' + r.err);
    assert.equal(r.out, '', 'a half line was printed');
    const waited = afterKeep(b, r);
    assert.ok(waited >= hook.KEEP_BODY_MS - 50, 'gave up on the body before its bound (' + waited + ' ms): the arm measures nothing');
    assert.ok(waited < TAIL_MS, 'the hook waited on the unfinished body (' + waited + ' ms)');
    assert.ok(r.closedAt - b.at[b.at.length - 1] < TAIL_MS, 'the unfinished body held the run');
  } finally { b.server.closeAllConnections(); b.server.close(); }
});
