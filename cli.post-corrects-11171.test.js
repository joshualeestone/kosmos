'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#11171: `kosmos post --corrects <id>` on both command lines, and the line after a send that says how to correct
 * it. One table of cases, run through install/kosmos (the Mac and Linux CLI) and tools/windows/kosmos-cli.js against the
 * same answers, so the two cannot drift. The board's half is server.post-corrects-11171.test.js.
 *
 *   node --test cli.post-corrects-11171.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { execFile } = require('node:child_process');
const win = require('./tools/windows/kosmos-cli');

const CLI = path.join(__dirname, 'install', 'kosmos');
const SKIP_POSIX_SHELL = require('./test-support/skip-on-win32').skipOnWin32('it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang; the same cases run through the Windows CLI in this file');
const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'corrects-cli-11171-'));
test.after(() => { try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* best effort */ } });

/* Each runner answers every send with `answer` and returns the exit code, all that was printed, and the bodies sent. */
function mac(args, answer, stdin) {
  const seen = [];
  const server = http.createServer((req, res) => {
    if (req.method === 'POST' && /^\/api\/(post|msg)/.test(req.url)) {
      let raw = '';
      req.on('data', (c) => { raw += c; });
      req.on('end', () => {
        seen.push(JSON.parse(raw));
        res.writeHead(answer.wrongWorld ? 421 : 200, { 'content-type': 'application/json' });
        res.end(JSON.stringify(answer));
      });
      return;
    }
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end('<title>Kosmos</title>Agent Workforce');
  });
  return new Promise((resolve, reject) => {
    server.listen(0, '127.0.0.1', () => {
      const env = { ...process.env, AGENT_WORKFORCE_DATA: path.join(SANDBOX, 'data'), KOSMOS_PORT: String(server.address().port), TMUX_PANE: '%42', TMPDIR: SANDBOX };
      delete env.KOSMOS_AGENT_TOKEN; delete env.KOSMOS_AGENT_SESSION;
      const child = execFile(CLI, args, { env, timeout: 30000 }, (err, stdout, stderr) => {
        server.close(() => {
          if (err && typeof err.code !== 'number') { reject(new Error('the CLI gave no exit code (' + (err.signal || err.code) + ')')); return; }
          resolve({ code: err ? err.code : 0, out: (stdout || '') + (stderr || ''), seen });
        });
      });
      child.stdin.end(stdin === undefined ? '' : stdin);
    });
  });
}
const AGENT = 'ab'.repeat(32);
async function windows(args, answer, stdin) {
  const out = []; const seen = [];
  const code = await win.main(args, {
    env: { KOSMOS_AGENT_TOKEN: AGENT },
    hook: { resolveUrl: () => 'http://127.0.0.1:1', readBoardToken: () => 'cd'.repeat(32), agentToken: () => AGENT },
    out: (s) => out.push(s), err: (s) => out.push(s), keepFromClient: () => 0,
    readStdin: async () => ({ text: stdin || '', ended: true }),
    fetch: async (url, init) => {
      seen.push(JSON.parse(init.body));
      return { status: answer.wrongWorld ? 421 : 200, text: async () => JSON.stringify(answer) };
    },
  });
  return { code, out: out.join('\n'), seen };
}

const sent = (extra) => ({ delivery: { state: 'placed', because: null, id: 'm15', at: 'x', outcomes: { kano: 'placed' }, from: 'leo', text: 'it says "id":"m99" and "corrects":"m12"', ...extra } });

for (const [name, run, skip] of [['install/kosmos', mac, SKIP_POSIX_SHELL], ['the Windows CLI', windows, false]]) {
  test(`#11171 ${name}: --corrects is sent, and the answer says the earlier post is marked`, { skip }, async () => {
    for (const args of [['post', '--corrects', 'm12', 'proj', 'new words'], ['post', '--corrects=m12', 'proj', 'new words']]) {
      const r = await run(args, sent({ corrects: 'm12' }));
      assert.equal(r.code, 0, r.out);
      assert.equal(r.seen.length, 1);
      assert.equal(r.seen[0].corrects, 'm12');
      assert.equal(r.seen[0].text, 'new words');
      assert.match(r.out, /It corrects m12: the room now shows m12 as replaced\./);
      assert.match(r.out, /Its id is m15: kosmos post --corrects m15 proj <new words> replaces it\./);
    }
  });

  test(`#11171 ${name}: an older board's answer is said as the ordinary post it was`, { skip }, async () => {
    const r = await run(['post', '--corrects', 'm12', 'proj', 'new words'], sent());
    assert.match(r.out, /It went as an ordinary post: this Kosmos is older than --corrects, so m12 is not marked\./);
    assert.doesNotMatch(r.out, /shows m12 as replaced/);
  });

  test(`#11171 ${name}: a post without --corrects sends no such key, and is told how to correct itself`, { skip }, async () => {
    const r = await run(['post', 'proj', 'words'], sent());
    assert.equal('corrects' in r.seen[0], false);
    assert.doesNotMatch(r.out, /m12|ordinary post/);
    assert.match(r.out, /Its id is m15: kosmos post --corrects m15 proj <new words> replaces it\./);
  });

  test(`#11171 ${name}: the id line is last, after the notes, for a post not everyone confirmed too, and absent for one the room has no record of`, { skip }, async () => {
    const note = await run(['post', 'proj', 'words'], sent({ ambiguousNote: 'A note about a name.' }));
    assert.match(note.out, /A note about a name\.\n *Its id is m15: [^\n]*\n?$/);
    const some = await run(['post', 'proj', 'words'], { delivery: { state: 'unconfirmed', because: 'one pane did not answer', id: 'm15', at: 'x', outcomes: { kano: 'unconfirmed' } } });
    assert.equal(some.code, 3);
    assert.match(some.out, /Its id is m15: [^\n]*\n?$/);
    const lost = await run(['post', 'proj', 'words'], { delivery: { state: 'unconfirmed', because: 'it reached the room but could not be recorded', unrecorded: true, id: 'm15', at: 'x', outcomes: { kano: 'placed' } } });
    assert.equal(lost.code, 3);
    assert.doesNotMatch(lost.out, /Its id is/);
  });

  test(`#11171 ${name}: with the words on stdin the flag is read before the project and after it`, { skip }, async () => {
    for (const args of [['post', '--corrects', 'm12', '--stdin', 'proj'], ['post', 'proj', '--stdin', '--corrects', 'm12'], ['post', 'proj', '--corrects=m12', '--stdin']]) {
      const r = await run(args, sent({ corrects: 'm12' }), 'from a pipe\n');
      assert.equal(r.code, 0, args.join(' ') + ': ' + r.out);
      assert.equal(r.seen[0].corrects, 'm12', args.join(' '));
      assert.match(r.seen[0].text, /from a pipe/);
    }
  });

  test(`#11171 ${name}: no id, a bad id, or an answer beside it sends nothing`, { skip }, async () => {
    for (const args of [['post', '--corrects'], ['post', '--corrects='], ['post', '--corrects', 'banana', 'proj', 'x'], ['post', '--corrects', '--no-reply', 'proj', 'x'],
      ['post', '--corrects', 'm1"2', 'proj', 'x']]) {
      const r = await run(args, sent());
      assert.equal(r.code, 2, args.join(' ') + ': ' + r.out);
      assert.equal(r.seen.length, 0, args.join(' '));
      assert.match(r.out, /--corrects needs the id of a post of yours, like m12/);
    }
    const both = await run(['post', '--in-reply-to', 'm3', '--corrects', 'm12', 'proj', 'x'], sent());
    assert.equal(both.code, 2);
    assert.equal(both.seen.length, 0);
    assert.match(both.out, /cannot also answer one: drop --in-reply-to/);
    const late = await run(['post', '--in-reply-to', 'm3', 'proj', '--stdin', '--corrects', 'm12'], sent(), 'x\n');
    assert.equal(late.code, 2, late.out);
    assert.equal(late.seen.length, 0);
  });

  test(`#11171 ${name}: a correction is not kept for later when the board serves another Kosmos`, { skip }, async () => {
    const r = await run(['post', '--corrects', 'm12', 'proj', 'x'], { wrongWorld: true });
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /a correction is not kept to send later/);
  });

  test(`#11171 ${name}: a direct message says how to correct it too`, { skip }, async () => {
    const r = await run(['msg', 'kano', 'hello'], { delivery: { state: 'placed', because: null, id: 'm21', at: 'x' } });
    assert.match(r.out, /Its id is m21: kosmos msg --status m21 says later whether they answered or read it; kosmos msg --corrects m21 <new words> replaces it\./);
  });
}
