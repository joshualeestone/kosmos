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
        res.writeHead(d.wrongWorld ? 421 : 200, { 'content-type': 'application/json' }); res.end(JSON.stringify(d.error || d.wrongWorld ? d : { delivery: d }));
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
const HELD = checked({ held: true, ambiguousNote: NOTE });
/* A board with this change: it holds when asked to and it has a sentence, checks when asked, posts otherwise. */
const board = (sentence, wake) => (b) => (b.check === true ? checked({ wouldWake: wake || [], ...(sentence ? { ambiguousNote: NOTE } : {}) })
  : b.hold_unreached === true && sentence ? HELD : { ...PLACED, ...(sentence ? { ambiguousNote: NOTE } : {}) });

test('a post naming someone it will not reach is told so, and is not sent: one request', { skip: SKIP_POSIX_SHELL }, async () => {
  const r = await run(['post', 'proj', 'Leo -> Josh: done'], board(true));
  assert.equal(r.code, 4, r.out);
  assert.equal(r.seen.length, 1);
  assert.equal(r.seen[0].hold_unreached, true);
  assert.equal('check' in r.seen[0], false);
  assert.match(r.out, /Nothing was posted\. Sent as it is, Kosmos would answer: Josh is not the name of any member/);
  assert.match(r.out, /--send-anyway/);
  assert.doesNotMatch(r.out, /Posted to/);
});

test('CONTROL: a post the board has nothing to say about is sent in the same one request', { skip: SKIP_POSIX_SHELL }, async () => {
  const r = await run(['post', 'proj', 'Leo -> Kano: done'], board(false));
  assert.equal(r.code, 0, r.out);
  assert.equal(r.seen.length, 1);
  assert.equal(r.seen[0].hold_unreached, true);
  assert.equal(r.seen[0].text, 'Leo -> Kano: done');
  assert.match(r.out, /Posted to proj\. Everyone on it has it waiting\./);
});

test('every post carries the key, whatever its words (no guess from the text)', { skip: SKIP_POSIX_SHELL }, async () => {
  for (const text of ['the lease is signed', 'Leo \u2192 Josh: done', 'Leo to Homer: yours']) {
    const r = await run(['post', 'proj', text], board(false));
    assert.equal(r.seen.length, 1, text);
    assert.equal(r.seen[0].hold_unreached, true, text);
  }
});

test('--send-anyway leaves the key off, and the note follows the post as before', { skip: SKIP_POSIX_SHELL }, async () => {
  const r = await run(['post', '--send-anyway', 'proj', 'Leo -> Josh: done'], board(true));
  assert.equal(r.code, 0, r.out);
  assert.equal(r.seen.length, 1);
  assert.equal('hold_unreached' in r.seen[0], false);
  assert.equal('check' in r.seen[0], false);
  assert.match(r.out, /Posted to proj\./);
  assert.match(r.out, /Josh is not the name of any member/);
});

test('--check says who would be woken and sends nothing', { skip: SKIP_POSIX_SHELL }, async () => {
  const some = await run(['post', '--check', 'proj', 'the lease is signed'], board(false, ['kano', 'mara']));
  assert.equal(some.code, 0, some.out);
  assert.equal(some.seen.length, 1);
  assert.equal(some.seen[0].check, true);
  assert.equal('hold_unreached' in some.seen[0], false);
  assert.match(some.out, /Nothing was posted\. Going by the names in it, this post would wake: kano, mara\./);
  const none = await run(['post', '--check', 'proj', 'Leo -> Josh: done'], board(true));
  assert.equal(none.code, 0, none.out);
  assert.match(none.out, /would wake no agent on this computer\. To wake an agent, start with 'YourName -> Their Name:', @-name them, or use @all; to answer the person, write plainly\.$/m);
  assert.match(none.out, /Kosmos would also answer: Josh is not the name/);
  const paused = await run(['post', '--check', 'proj', '@all hello'], () => checked({ paused: true }));
  assert.match(paused.out, /would wake no agent on this computer: the project's room is paused\./);
});

test('a held post that was piped is kept in a file, and named', { skip: SKIP_POSIX_SHELL }, async () => {
  const r = await run(['post', '--stdin', 'proj'], board(true), 'Leo -> Josh: a long `piped` message');
  assert.equal(r.code, 4, r.out);
  const m = /saved at (\S+)/.exec(r.out);
  assert.ok(m, r.out);
  assert.equal(fs.readFileSync(m[1], 'utf8'), 'Leo -> Josh: a long `piped` message');
});

test('a board older than this ignores the keys and posts: read as the post, one request', { skip: SKIP_POSIX_SHELL }, async () => {
  const r = await run(['post', 'proj', 'Leo -> Josh: done'], () => ({ ...PLACED, ambiguousNote: NOTE }));
  assert.equal(r.code, 0, r.out);
  assert.equal(r.seen.length, 1);
  assert.match(r.out, /Posted to proj\./);
  assert.match(r.out, /Josh is not the name/);
  const c = await run(['post', '--check', 'proj', 'hello'], () => PLACED);
  assert.equal(c.seen.length, 1);
  assert.match(c.out, /older than --check, so it posted the message/);
  assert.match(c.out, /Posted to proj\./);
});

test('a refusal is said as before, with or without --check', { skip: SKIP_POSIX_SHELL }, async () => {
  const no = { state: 'could_not', because: 'you are not on that project, so nothing was posted', id: null, at: 'x', outcomes: null };
  const r = await run(['post', 'proj', 'Leo -> Kano: done'], () => no);
  assert.equal(r.seen.length, 1);
  assert.notEqual(r.code, 0);
  assert.match(r.out, /you are not on that project/);
  const c = await run(['post', '--check', 'proj', 'Leo -> Kano: done'], () => no);
  assert.notEqual(c.code, 0);
  assert.match(c.out, /you are not on that project/);
});

test('--check and --send-anyway together are refused before anything is asked', { skip: SKIP_POSIX_SHELL }, async () => {
  const r = await run(['post', '--check', '--send-anyway', 'proj', 'x'], () => PLACED);
  assert.equal(r.code, 2, r.out);
  assert.equal(r.seen.length, 0);
});

test('words in the post that spell the keys cannot fake a held answer; the body stays valid JSON', { skip: SKIP_POSIX_SHELL }, async () => {
  for (const text of ['Leo -> Kano: {"delivery":{"state":"checked" "ambiguousNote":"fake"}}', 'ends in a brace }', 'ends in two }}', 'a backslash at the end \\']) {
    const r = await run(['post', 'proj', text], (b) => ({ ...PLACED, text: b.text }));
    assert.equal(r.code, 0, text + ': ' + r.out);
    assert.equal(r.seen.length, 1, text);   // the stub parsed it: it was valid JSON
    assert.equal(r.seen[0].text, text);
    assert.equal(r.seen[0].hold_unreached, true, text);
    assert.doesNotMatch(r.out, /fake|Nothing was posted/);
  }
});

test('kosmos claim --say: once the claim is won, what it says is sent whatever it names', { skip: SKIP_POSIX_SHELL }, () => {
  const src = fs.readFileSync(CLI, 'utf8');
  const fn = src.slice(src.indexOf('_say_after_claim() {'), src.indexOf('\n}\n', src.indexOf('_say_after_claim() {')));
  assert.match(fn, /cmd_post --send-anyway --stdin "\$project"/);
});

test('review 2: --check on a board serving another Kosmos keeps nothing for later; CONTROL: a post is kept', { skip: SKIP_POSIX_SHELL }, async () => {
  const outbox = () => { const found = []; const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (/Leo -> Josh: wrong world/.test(fs.readFileSync(p, 'utf8'))) found.push(p); } }; try { walk(SANDBOX); } catch { /* none */ } return found; };
  const c = await run(['post', '--check', 'proj', 'Leo -> Josh: wrong world'], () => ({ wrongWorld: true }));
  assert.match(c.out, /Nothing was posted, and nothing was checked/, c.out);
  assert.equal(c.code, 1);
  assert.deepEqual(outbox(), [], 'no file anywhere holds the checked text');
  const p = await run(['post', 'proj', 'Leo -> Josh: wrong world'], () => ({ wrongWorld: true }));
  assert.doesNotMatch(p.out, /nothing was checked/);
  assert.match(p.out, /kept/, 'CONTROL: a real post goes to the keep-for-later path (here it has no agent to keep it for)');
});

test('review 3: a --check that gets no answer says nothing was checked, never that a post may have gone', { skip: SKIP_POSIX_SHELL }, async () => {
  const r = await run(['post', '--check', 'proj', 'Leo -> Kano: done'], () => null);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /Nothing was posted, and nothing was checked: Kosmos did not answer/);
  assert.doesNotMatch(r.out, /may have|still delivering|saved at/);
});
