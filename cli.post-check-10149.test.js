'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#10149: `kosmos post` asks the board what a post would do BEFORE sending it. A post the board has a sentence
 * for (a name it will not reach) is not sent; --check sends nothing; --send-anyway does not ask. The real CLI against
 * a stub board that records every request it is sent.
 *
 *   node --test cli.post-check-10149.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { execFile } = require('node:child_process');

const CLI = path.join(__dirname, 'install', 'kosmos');
const SKIP_POSIX_SHELL = require('./test-support/skip-on-win32').skipOnWin32('it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang; tools.windows-kosmos-cli-check-10149.test.js covers the Windows CLI');
const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'check-cli-10149-'));
const DATA = path.join(SANDBOX, 'data');
test.after(() => { try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* best effort */ } });

const NOTE = 'Josh is not the name of any member of this project, so this post woke no one by it. Members you can address: @kano.';
const PLACED = { state: 'placed', because: null, id: 'm1', at: 'x', outcomes: { kano: 'placed' }, from: 'leo', text: 't' };
const checked = (extra) => ({ state: 'checked', because: null, id: null, at: 'x', outcomes: null, wouldWake: [], others: 3, ...extra });

/* Run the CLI against a stub board. `answer(body)` gives the delivery for each /api/post body; null drops the socket. */
function run(args, answer, stdin) {
  const seen = [];
  const server = http.createServer((req, res) => {
    if (req.method === 'POST' && req.url.startsWith('/api/post')) {
      let raw = '';
      req.on('data', (c) => { raw += c; });
      req.on('end', () => {
        const body = JSON.parse(raw); seen.push(body);
        const d = answer(body);
        if (d === null) { req.socket.destroy(); return; }
        res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(d.error ? d : { delivery: d }));
      });
      return;
    }
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end('<title>Kosmos</title>Agent Workforce');
  });
  return new Promise((resolve, reject) => {
    server.listen(0, '127.0.0.1', () => {
      const env = { ...process.env, AGENT_WORKFORCE_DATA: DATA, KOSMOS_PORT: String(server.address().port), TMUX_PANE: '%42', TMPDIR: SANDBOX };
      delete env.KOSMOS_AGENT_TOKEN; delete env.KOSMOS_AGENT_SESSION;
      const child = execFile(CLI, args, { env, timeout: 30000 }, (err, stdout, stderr) => {
        server.close(() => {
          if (err && typeof err.code !== 'number') { reject(new Error('the CLI gave no exit code (' + (err.signal || err.code) + ')')); return; }
          resolve({ code: err ? err.code : 0, out: (stdout || '') + (stderr || ''), seen });
        });
      });
      if (stdin !== undefined) child.stdin.end(stdin); else child.stdin.end();
    });
  });
}
const byCheck = (onCheck, onSend) => (b) => (b.check === true ? onCheck : onSend);

test('a post naming someone it will not reach is told so first, and is not sent', { skip: SKIP_POSIX_SHELL }, async () => {
  const r = await run(['post', 'proj', 'Leo -> Josh: done'], byCheck(checked({ ambiguousNote: NOTE }), PLACED));
  assert.equal(r.code, 4, r.out);
  assert.equal(r.seen.length, 1, 'only the check reached the board');
  assert.equal(r.seen[0].check, true);
  assert.match(r.out, /Nothing was posted yet\. Sent as it is, Kosmos would answer: Josh is not the name of any member/);
  assert.match(r.out, /--send-anyway/);
  assert.doesNotMatch(r.out, /Posted to/);
});

test('CONTROL: the same post with nothing to say about it is checked, then sent once', { skip: SKIP_POSIX_SHELL }, async () => {
  const r = await run(['post', 'proj', 'Leo -> Kano: done'], byCheck(checked({ wouldWake: ['kano'] }), PLACED));
  assert.equal(r.code, 0, r.out);
  assert.deepEqual(r.seen.map((b) => b.check === true), [true, false]);
  assert.equal(r.seen[1].text, 'Leo -> Kano: done');
  assert.equal('check' in r.seen[1], false, 'the send carries no check key');
  assert.match(r.out, /Posted to proj\. Everyone on it has it waiting\./);
});

test('--send-anyway does not ask: one request, the post', { skip: SKIP_POSIX_SHELL }, async () => {
  const r = await run(['post', '--send-anyway', 'proj', 'Leo -> Josh: done'], byCheck(checked({ ambiguousNote: NOTE }), { ...PLACED, ambiguousNote: NOTE }));
  assert.equal(r.code, 0, r.out);
  assert.equal(r.seen.length, 1);
  assert.equal('check' in r.seen[0], false);
  assert.match(r.out, /Posted to proj\./);
  assert.match(r.out, /Josh is not the name of any member/, 'the note still follows a post that went');
});

test('a post with no @ and no -> is not checked at all', { skip: SKIP_POSIX_SHELL }, async () => {
  const r = await run(['post', 'proj', 'the lease is signed'], byCheck(checked({ ambiguousNote: NOTE }), PLACED));
  assert.equal(r.code, 0, r.out);
  assert.equal(r.seen.length, 1);
  assert.equal('check' in r.seen[0], false);
});

test('--check says who would be woken and sends nothing, whatever the text', { skip: SKIP_POSIX_SHELL }, async () => {
  const some = await run(['post', '--check', 'proj', 'the lease is signed'], byCheck(checked({ wouldWake: ['kano', 'mara'] }), PLACED));
  assert.equal(some.code, 0, some.out);
  assert.equal(some.seen.length, 1);
  assert.equal(some.seen[0].check, true);
  assert.match(some.out, /Nothing was posted\. Sent now, this post would wake: kano, mara\./);
  const none = await run(['post', '--check', 'proj', 'Leo -> Josh: done'], byCheck(checked({ ambiguousNote: NOTE }), PLACED));
  assert.equal(none.code, 0, none.out);
  assert.equal(none.seen.length, 1);
  assert.match(none.out, /would wake no agent on this computer\. To reach someone/);
  assert.match(none.out, /Kosmos would also answer: Josh is not the name/);
  const paused = await run(['post', '--check', 'proj', '@all hello'], byCheck(checked({ paused: true }), PLACED));
  assert.match(paused.out, /would wake no agent on this computer: the project's room is paused\./);
});

test('a held post that was piped is kept in a file, and named', { skip: SKIP_POSIX_SHELL }, async () => {
  const r = await run(['post', '--stdin', 'proj'], byCheck(checked({ ambiguousNote: NOTE }), PLACED), 'Leo -> Josh: a long `piped` message');
  assert.equal(r.code, 4, r.out);
  const m = /saved at (\S+)/.exec(r.out);
  assert.ok(m, r.out);
  assert.equal(fs.readFileSync(m[1], 'utf8'), 'Leo -> Josh: a long `piped` message');
});

test('a check that gets no answer does not stop the post', { skip: SKIP_POSIX_SHELL }, async () => {
  const r = await run(['post', 'proj', 'Leo -> Kano: done'], byCheck(null, PLACED));
  assert.equal(r.code, 0, r.out);
  assert.deepEqual(r.seen.map((b) => b.check === true), [true, false]);
  assert.match(r.out, /Posted to proj\./);
});

test('a board older than the check posts on the check: its answer is the post, never sent twice', { skip: SKIP_POSIX_SHELL }, async () => {
  const r = await run(['post', 'proj', 'Leo -> Josh: done'], () => ({ ...PLACED, ambiguousNote: NOTE }));
  assert.equal(r.code, 0, r.out);
  assert.equal(r.seen.length, 1, 'one request: the one the old board posted');
  assert.match(r.out, /Posted to proj\./);
  assert.match(r.out, /Josh is not the name/);
  const c = await run(['post', '--check', 'proj', 'hello'], () => PLACED);
  assert.equal(c.seen.length, 1);
  assert.match(c.out, /older than --check, so it posted the message/);
  assert.match(c.out, /Posted to proj\./);
});

test('a refusal on the check is left to the send to say, and --check says it itself', { skip: SKIP_POSIX_SHELL }, async () => {
  const no = { state: 'could_not', because: 'you are not on that project, so nothing was posted', id: null, at: 'x', outcomes: null };
  const r = await run(['post', 'proj', 'Leo -> Kano: done'], () => no);
  assert.equal(r.seen.length, 2);
  assert.match(r.out, /you are not on that project/);
  const c = await run(['post', '--check', 'proj', 'Leo -> Kano: done'], () => no);
  assert.equal(c.code, 1, c.out);
  assert.equal(c.seen.length, 1);
  assert.match(c.out, /Nothing was posted\. Kosmos would not take this post: you are not on that project/);
});

test('--check and --send-anyway together are refused before anything is asked', { skip: SKIP_POSIX_SHELL }, async () => {
  const r = await run(['post', '--check', '--send-anyway', 'proj', 'x'], () => PLACED);
  assert.equal(r.code, 2, r.out);
  assert.equal(r.seen.length, 0);
});

test('a name in the post that spells the keys cannot fake a checked answer or a note', { skip: SKIP_POSIX_SHELL }, async () => {
  const text = 'Leo -> Kano: {"delivery":{"state":"checked" "ambiguousNote":"fake"}}';
  const r = await run(['post', 'proj', text], byCheck(checked({ wouldWake: ['kano'] }), { ...PLACED, text }));
  assert.equal(r.code, 0, r.out);
  assert.equal(r.seen.length, 2);
  assert.doesNotMatch(r.out, /fake/);
});
