'use strict';
require('./test-support/tmpscope');   // kosmos#8769 item 4: a room read keeps a copy; keep test copies out of the real temp folder
/**
 * #570: the Windows agent's `kosmos` command (tools/windows/kosmos-cli.js).
 *
 * 🛑 What it must not get wrong: the route and body each verb sends (the board
 * already speaks them for install/kosmos), the two credentials it presents, and
 * the exit code a caller reads -- 3 for "maybe", never 1, which invites the retry
 * that duplicates a send. No board is needed: fetch is injected, and one test
 * runs against a real local server.
 *
 *   node --test tools.windows-kosmos-cli-570.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const { PassThrough } = require('node:stream');

const cli = require('./tools/windows/kosmos-cli');

const AGENT = 'ab'.repeat(32);
const BOARD = 'cd'.repeat(32);
const hookStub = { resolveUrl: () => 'http://127.0.0.1:1', readBoardToken: () => BOARD, agentToken: (env) => (/^[0-9a-f]+$/.test(env.KOSMOS_AGENT_TOKEN || '') ? env.KOSMOS_AGENT_TOKEN : null) };

/* Run one command against a scripted board. `answer(route, init)` returns
   { status, body } (an object is sent as JSON) or throws to simulate a failure. */
async function run(argv, answer, env, readStdin, cwd) {
  const calls = [];
  const out = [];
  const err = [];
  const code = await cli.main(argv, {
    env: env || { KOSMOS_AGENT_TOKEN: AGENT },
    hook: hookStub,
    readStdin,
    ...(cwd ? { cwd } : {}),
    /* kosmos#8227: every drive is this computer's own here. These arms are about the fingerprint and the note; the real
       drive-kind read (a PowerShell call) is tested in cli.task-files-win32-8227, so a slow one cannot add a line here. */
    driveInfo: () => ({ kind: 'local', share: null }),
    out: (s) => out.push(s),
    err: (s) => err.push(s),
    fetch: async (url, init) => {
      const route = url.replace('http://127.0.0.1:1', '');
      calls.push({ route, method: init.method, headers: init.headers, body: init.body === undefined ? undefined : JSON.parse(init.body) });
      const a = answer ? answer(route, init) : { status: 200, body: {} };
      const text = typeof a.body === 'string' ? a.body : JSON.stringify(a.body);
      return { status: a.status || 200, text: async () => text };
    },
  });
  return { code, calls, out: out.join('\n'), err: err.join('\n') };
}
const refusedWith = (e) => () => { throw e; };

// ── the answer that did not exist: reply ────────────────────────────────────

test('reply: POST /api/reply with the text, the agent token AND the board token; kept -> exit 0', async () => {
  const r = await run(['reply', 'OSPREY'], () => ({ body: { kept: true } }));
  assert.equal(r.code, 0);
  assert.equal(r.calls.length, 1);
  assert.equal(r.calls[0].route, '/api/reply');
  assert.deepEqual(r.calls[0].body, { text: 'OSPREY', from_pane: '' });
  assert.equal(r.calls[0].headers['x-kosmos-agent-token'], AGENT, 'no agent token: a Windows agent has no pane, so the board cannot tell who it is');
  assert.equal(r.calls[0].headers['x-kosmos-board-token'], BOARD, 'no board token: a Windows board enforces and would 403');
  assert.match(r.out, /Sent\. It is in their conversation with you/);
});

test('reply: words arrive as one message, and an empty reply is a usage error that sends nothing', async () => {
  const r = await run(['reply', 'two', 'words']);
  assert.equal(r.calls[0].body.text, 'two words');
  const e = await run(['reply']);
  assert.equal(e.code, 2);
  assert.equal(e.calls.length, 0);
});

test('a junk KOSMOS_AGENT_TOKEN is not presented (it would take the token arm and be refused there)', async () => {
  const r = await run(['reply', 'x'], () => ({ body: { kept: true } }), { KOSMOS_AGENT_TOKEN: 'not-hex!' });
  assert.equal(r.calls[0].headers['x-kosmos-agent-token'], undefined);
});

// ── msg: the three delivery states and their exit codes ─────────────────────

test('msg: placed -> 0, unconfirmed -> 3 (never 1), could_not -> 1 with the board\'s own sentence', async () => {
  const placed = await run(['msg', 'mara', 'hello', 'there'], () => ({ body: { delivery: { state: 'placed' } } }));
  assert.equal(placed.code, 0);
  assert.deepEqual(placed.calls[0].body, { to: 'mara', text: 'hello there', from_pane: '' });
  assert.equal(placed.calls[0].route, '/api/msg');
  const maybe = await run(['msg', 'mara', 'hi'], () => ({ body: { delivery: { state: 'unconfirmed', because: 'typed, Enter not confirmed.' } } }));
  assert.equal(maybe.code, 3, 'an unconfirmed send must be exit 3: exit 1 invites the duplicate a retry sends');
  const no = await run(['msg', 'mara', 'hi'], () => ({ body: { delivery: { state: 'could_not', because: 'mara is not running.' } } }));
  assert.equal(no.code, 1);
  assert.equal(no.err, 'Not delivered: mara is not running.', 'the board\'s sentence, once, with one period');
});

test('#2909: msg --stdin sends the piped text as written; refusals send nothing; a declined one is kept', async () => {
  const placed = () => ({ body: { delivery: { state: 'placed' } } });
  const r = await run(['msg', '--stdin', 'mara'], placed, undefined, async () => ({ text: 'run `x` and $y\n', ended: true }));
  assert.equal(r.code, 0, r.err);
  assert.deepEqual(r.calls[0].body, { to: 'mara', text: 'run `x` and $y', from_pane: '' });
  const mixed = await run(['msg', '--stdin', 'mara', 'also'], placed, undefined, async () => ({ text: 'x', ended: true }));
  assert.equal(mixed.code, 2); assert.equal(mixed.calls.length, 0);
  /* kosmos#8769: a lone --stdin after the agent is the flag; beside other words it is still refused (#2909). */
  const trailing = await run(['msg', 'mara', '--stdin'], placed, undefined, async () => ({ text: 'late flag msg\n', ended: true }));
  assert.equal(trailing.code, 0, trailing.err); assert.deepEqual(trailing.calls[0].body, { to: 'mara', text: 'late flag msg', from_pane: '' });
  for (const args of [['msg', 'mara', '--stdin', 'also'], ['msg', 'mara', 'also', '--stdin']]) {
    const beside = await run(args, placed, undefined, async () => { throw new Error('stdin read for --stdin beside words'); });
    assert.equal(beside.code, 2, args.join(' ')); assert.equal(beside.calls.length, 0);
  }
  const empty = await run(['msg', '--stdin', 'mara'], placed, undefined, async () => ({ text: '', ended: false }));
  assert.equal(empty.code, 2); assert.match(empty.err, /nothing was piped in: kosmos msg --stdin <agent>/);
  const declined = await run(['msg', '--stdin', 'mara'], () => ({ body: { delivery: { state: 'could_not', because: 'mara is not running.' } } }), undefined, async () => ({ text: 'keep this msg', ended: true }));
  assert.equal(declined.code, 1);
  const saved = declined.err.match(/saved at (\S+)/);
  assert.ok(saved, declined.err);
  assert.equal(fs.readFileSync(saved[1], 'utf8'), 'keep this msg');
  fs.rmSync(path.dirname(saved[1]), { recursive: true });
  const noAgent = await run(['msg', '--stdin'], placed, undefined, async () => { throw new Error('stdin read with no agent'); });
  assert.equal(noAgent.code, 2, 'no agent refuses before reading stdin');
  assert.equal(noAgent.calls.length, 0);
  assert.match(noAgent.err, /Usage: kosmos msg \[--no-reply\] \[--in-reply-to <id>\] \[--stdin\]/);
  const huge = await run(['msg', '--stdin', 'mara'], placed, undefined, async () => ({ text: '"'.repeat(3.5 * 1024 * 1024), ended: true }));
  assert.equal(huge.code, 2, 'an encoded msg body over the board limit is refused before sending');
  assert.equal(huge.calls.length, 0);
  assert.match(huge.err, /too large to send to the board/);
  const hugeSaved = huge.err.match(/saved at (\S+)/);
  assert.ok(hugeSaved, 'and the piped message is kept');
  fs.rmSync(path.dirname(hugeSaved[1]), { recursive: true });
  const tabs = await run(['msg', '--stdin', 'mara'], placed, undefined, async () => ({ text: 'a\tb\r\nc\r\n', ended: true }));
  assert.equal(tabs.calls[0].body.text, 'a\tb\r\nc', 'Windows msg keeps inner tabs/CRs (the documented asymmetry with bash, which flattens them)');
  const ww = await run(['msg', '--stdin', 'mara'], () => ({ status: 421, body: { wrongWorld: true } }), undefined, async () => ({ text: 'w'.repeat(200 * 1024), ended: true }));
  assert.equal(ww.code, 1, 'the outbox cannot keep it here');
  const wwSaved = ww.err.match(/saved at (\S+)/);
  assert.ok(wwSaved, 'a wrong-world piped msg the outbox refused is kept');
  fs.rmSync(path.dirname(wwSaved[1]), { recursive: true });
  const control = await run(['msg', 'mara', 'plain'], placed, undefined, async () => { throw new Error('stdin read without --stdin'); });
  assert.equal(control.code, 0, 'CONTROL: without --stdin, stdin is never read');
});

test('an unreachable board is exit 1 with the url; a TIMEOUT is exit 3, because the board may already have acted', async () => {
  const down = await run(['msg', 'mara', 'hi'], refusedWith(Object.assign(new Error('ECONNREFUSED'), { name: 'TypeError' })), { KOSMOS_AGENT_TOKEN: AGENT, KOSMOS_RETRY_PAUSE_MS: '0' });   // #6970: no 1 s pause
  assert.equal(down.code, 1);
  assert.match(down.err, /did not send that and nothing was sent/);   // kosmos#6970: a refusal is a passing problem, not "is it running?"
  assert.doesNotMatch(down.err, /Is it running/);
  const slow = await run(['msg', 'mara', 'hi'], refusedWith(Object.assign(new Error('timeout'), { name: 'TimeoutError' })));
  assert.equal(slow.code, 3);
});

test('a refusal ({error}) is exit 1 with the board\'s words', async () => {
  const r = await run(['msg', 'mara', 'hi'], () => ({ status: 403, body: { error: 'this board belongs to the account that started it' } }));
  assert.equal(r.code, 1);
  assert.match(r.err, /refused that request: this board belongs/);
});

// ── post, react, report, whoami, room, task ─────────────────────────────────

test('post: /api/post with the project and text; an --attach attempt is refused before anything is sent (kosmos#9242: --file is the flag now)', async () => {
  const r = await run(['post', 'proj-1', 'room', 'news'], () => ({ body: { delivery: { state: 'placed' } } }));
  assert.equal(r.code, 0);
  assert.deepEqual(r.calls[0].body, { project: 'proj-1', text: 'room news', from_pane: '', hold_unreached: true });
  const f = await run(['post', 'proj-1', '--attach=notes.md']);
  assert.equal(f.code, 2);
  assert.equal(f.calls.length, 0);
  // kosmos#9242: --file is sent to the board, which decides which files may go (tools.windows-kosmos-cli-post-file-9242).
  const withFile = await run(['post', 'proj-1', '--file=' + (process.platform === 'win32' ? 'C:\\x\\notes.md' : '/x/notes.md')], () => ({ body: { delivery: { state: 'placed' } } }));
  assert.equal(withFile.calls.length, 1, withFile.err);
  assert.ok(typeof withFile.calls[0].body.file === 'string' && withFile.calls[0].body.file.endsWith('notes.md'));
});

test('#2908: post --no-reply sends reply_expected:false; without it no field; a non-leading flag is text', async () => {
  const yes = await run(['post', '--no-reply', 'proj-1', 'thanks, got it'], () => ({ body: { delivery: { state: 'placed' } } }));
  assert.equal(yes.code, 0);
  assert.deepEqual(yes.calls[0].body, { project: 'proj-1', text: 'thanks, got it', from_pane: '', hold_unreached: true, reply_expected: false },
    '--no-reply must consume the flag and put reply_expected:false on the body');
  const no = await run(['post', 'proj-1', 'a plain message'], () => ({ body: { delivery: { state: 'placed' } } }));
  assert.equal(no.code, 0);
  assert.equal(Object.prototype.hasOwnProperty.call(no.calls[0].body, 'reply_expected'), false,
    'an ordinary post must omit reply_expected entirely (omitted = current behavior)');
  const mid = await run(['post', 'proj-1', 'please --no-reply on that'], () => ({ body: { delivery: { state: 'placed' } } }));
  assert.equal(Object.prototype.hasOwnProperty.call(mid.calls[0].body, 'reply_expected'), false,
    'a non-leading --no-reply is message text, not the flag (parity with install/kosmos)');
  assert.match(mid.calls[0].body.text, /--no-reply/, 'the token stays in the text when not leading');
});

test('#3224: post --in-reply-to binds the reply; parity with install/kosmos (flag pair, = form, both orders, leading-only)', async () => {
  const ok = () => ({ body: { delivery: { state: 'placed' } } });
  const a = await run(['post', '--in-reply-to', 'm12', 'proj-1', 'the answer'], ok);
  assert.equal(a.code, 0);
  assert.deepEqual(a.calls[0].body, { project: 'proj-1', text: 'the answer', from_pane: '', hold_unreached: true, in_reply_to: 'm12' },
    '--in-reply-to must consume the flag pair and put in_reply_to on the body (the parity the Windows CLI must keep)');
  const eq = await run(['post', '--in-reply-to=m7', 'proj-1', 'hi'], ok);
  assert.equal(eq.calls[0].body.in_reply_to, 'm7', 'the = form must set in_reply_to');
  const both = await run(['post', '--in-reply-to', 'm3', '--no-reply', 'proj-1', 'ack'], ok);
  assert.equal(both.calls[0].body.in_reply_to, 'm3', 'both leading flags must combine in either order');
  assert.equal(both.calls[0].body.reply_expected, false, '--no-reply must still take effect alongside --in-reply-to');
  const none = await run(['post', 'proj-1', 'a plain post'], ok);
  assert.equal(Object.prototype.hasOwnProperty.call(none.calls[0].body, 'in_reply_to'), false,
    'an ordinary post must omit in_reply_to entirely');
  const mid = await run(['post', 'proj-1', 'please --in-reply-to that thread'], ok);
  assert.equal(Object.prototype.hasOwnProperty.call(mid.calls[0].body, 'in_reply_to'), false,
    'a non-leading --in-reply-to is message text, not the flag (parity with install/kosmos)');
  const empty = await run(['post', '--in-reply-to=', 'proj-1', 'answer'], ok);
  assert.equal(empty.code, 2, 'an empty --in-reply-to= must error, not silently post unbound (parity with install/kosmos)');
  assert.equal(empty.calls.length, 0, 'nothing must be posted when the citation id is empty');
  const emptySpace = await run(['post', '--in-reply-to', '', 'proj-1', 'answer'], ok);
  assert.equal(emptySpace.code, 2, 'an empty --in-reply-to "" (space form) must error too, not silently post unbound (parity with install/kosmos)');
  assert.equal(emptySpace.calls.length, 0, 'nothing must be posted when the citation id is empty');
  const flagAsId = await run(['post', '--in-reply-to', '--no-reply', 'proj-1', 'answer'], ok);
  assert.equal(flagAsId.code, 2, '--in-reply-to --no-reply (id missing) must error, not swallow --no-reply as the citation (parity with install/kosmos)');
  assert.equal(flagAsId.calls.length, 0, 'nothing must be posted when the citation id is a flag token');
  // ENVELOPE ROUND-TRIP (parity with install/kosmos): the emitted order (flag BEFORE project) binds;
  // the trailing order `post <project> --in-reply-to <id>` must NOT bind (leading-only) -- the seam a
  // flag-after-project envelope would silently post unbound through.
  const boundRT = await run(['post', '--in-reply-to', 'm5', 'proj-1', 'the answer'], ok);
  assert.equal(boundRT.calls[0].body.in_reply_to, 'm5', 'the emitted (leading) order must bind in_reply_to');
  const trailing = await run(['post', 'proj-1', '--in-reply-to', 'm5', 'the answer'], ok);
  /* kosmos#4889: until then the trailing flag+id posted as message text, unbound and silently. Now refused. */
  assert.equal(trailing.code, 2, 'a flag AFTER the project must NOT bind (leading-only) and, since #4889, must not post');
  assert.equal(trailing.calls.length, 0, 'nothing must be posted for a trailing --in-reply-to');
});

test('#2710 parity: a post refused for any reason hands the text back (not only a which-room hold)', async () => {
  const refused = () => ({ body: { delivery: { state: 'could_not', because: 'the room is paused until the person comes back' } } });
  const r = await run(['post', 'proj-1', 'a long substantive update'], refused);
  assert.equal(r.code, 1);
  assert.match(r.err, /Not posted: the room is paused/);
  assert.match(r.err, /here it is to keep and re-post when the room is ready/, 'the generic refusal must say how to keep it (install/kosmos wording)');
  assert.match(r.err, /a long substantive update/, 'the text is handed back');
  const held = await run(['post', 'proj-1', 'x'], () => ({ body: { delivery: { state: 'could_not', code: 'which_room', because: 'q' } } }));
  assert.match(held.err, /here it is to send again/, 'a which-room hold keeps its own wording');
});

test('#6420 parity: a held room\'s refusal says when the limit lifts', async () => {
  const r = await run(['post', 'proj-1', 'x'], () => ({ body: { delivery: { state: 'could_not', code: 'room_held', because: 'held', clearsInMinutes: 17 } } }));
  assert.match(r.err, /or reopened it, or in about 17 minutes, when the limit on agent posts here lifts\./);
  assert.doesNotMatch(r.err, /about an hour/);
  const one = await run(['post', 'proj-1', 'x'], () => ({ body: { delivery: { state: 'could_not', code: 'room_held', because: 'held', clearsInMinutes: 1 } } }));
  assert.match(one.err, /or in about a minute, when the limit on agent posts here lifts\./);
  for (const bad of [0, '17', 2.5, null, 60, 75]) {   // not 1 to 59 whole minutes: the old words, about an hour
    const r2 = await run(['post', 'proj-1', 'x'], () => ({ body: { delivery: { state: 'could_not', code: 'room_held', because: 'held', clearsInMinutes: bad } } }));
    assert.match(r2.err, /or in about an hour\./, 'clearsInMinutes ' + JSON.stringify(bad) + ' was said as a time');
  }
});

test('#6608 parity: an owner-named refusal names the owner; without one the old words stay', async () => {
  const r = await run(['post', 'proj-1', 'agreed'], () => ({ body: { delivery: { state: 'could_not', code: 'ack_only', because: 'x', owner: 'Mara' } } }));
  assert.equal(r.code, 1);
  assert.match(r.err, /Not posted: that post named Mara to take it, so Kosmos did not pass on an agreement-only reply from anyone else\. Nothing was sent\./);
  assert.doesNotMatch(r.err, /already said/);
  const plain = await run(['post', 'proj-1', 'agreed'], () => ({ body: { delivery: { state: 'could_not', code: 'ack_only', because: 'x' } } }));
  assert.match(plain.err, /Not posted: this only agreed with what was already said/, 'CONTROL: the plain ack refusal lost its words');
});

test('#4934 parity: a loop-guard refusal (code room_held) says nothing was kept and not to send it another way', async () => {
  const r = await run(['post', 'proj-1', 'a long substantive update'], () => ({ body: { delivery: { state: 'could_not', code: 'room_held', because: 'This conversation went back and forth for a while without landing, so Kosmos stopped it and asked everyone to bring you in.' } } }));
  assert.equal(r.code, 1);
  assert.match(r.err, /Not posted: this room went back and forth without landing, so Kosmos has paused it until your person steps in\. Nothing was sent to anyone, and Kosmos does not keep it or send it later\./);
  assert.match(r.err, /Do not send it another way, such as a direct message: post it here again once your person has posted in the room or reopened it, or in about an hour\./);
  assert.doesNotMatch(r.err, /bring you in/);
  assert.match(r.err, /Here it is to keep:\n *a long substantive update/);
});

test('#6920 / #6925 parity: a room_held refusal offers the one closing summary only when the board says it will take it', async () => {
  const held = (extra) => () => ({ body: { delivery: { state: 'could_not', code: 'room_held', because: 'x', ...extra } } });
  const offered = await run(['post', 'proj-1', 'a long substantive update'], held({ closingEligible: true }));
  assert.match(offered.err, /The one exception: a summary that settles the thread can go through now, once: 400 characters or more\./);
  const used = await run(['post', 'proj-1', 'a long substantive update'], held({ closingUsed: true }));
  assert.doesNotMatch(used.err, /The one exception: a summary/, 'a member that used its closing post was offered it again');
  // The number the CLI says is the board's own minimum (engine/messages.js CLOSING_POST_MIN), read from the source.
  const min = (require('fs').readFileSync(require('path').join(__dirname, 'engine', 'messages.js'), 'utf8').match(/^const CLOSING_POST_MIN = (\d+);/m) || [])[1];
  assert.ok(min, 'CLOSING_POST_MIN not found in engine/messages.js');
  assert.ok(offered.err.includes(min + ' characters or more'), 'the CLI offers a different length than the board requires (' + min + ')');
  assert.ok(offered.err.indexOf('Do not send it another way') < offered.err.indexOf('The one exception'),
    'the exception was said before the wait, so the two read as opposite instructions');
  assert.match(used.err, /Not posted: this room went back and forth/, 'CONTROL: the refusal itself is still said');
  // #6925: an older board sends neither flag and cannot honour a summary, so nothing is offered.
  const older = await run(['post', 'proj-1', 'a long substantive update'], held({}));
  assert.doesNotMatch(older.err, /The one exception: a summary/, 'offered a summary the board did not say it would take');
});

test('#6925 parity: after a cut-reply retry the refusal does not offer the summary (the first try may have been it)', async () => {
  let n = 0;
  const cutThenHeld = () => {
    n += 1;
    if (n === 1) { const e = new Error('socket hang up'); e.code = 'ECONNRESET'; throw e; }
    return { body: { delivery: { state: 'could_not', code: 'room_held', because: 'x', closingEligible: true } } };
  };
  const r = await run(['post', 'proj-1', 'a long summary'], cutThenHeld, { KOSMOS_AGENT_TOKEN: AGENT, KOSMOS_RETRY_PAUSE_MS: '0' });
  assert.equal(n, 2, 'the cut reply was not asked once more');
  assert.match(r.err, /Not posted this time: this room went back and forth/, 'CONTROL: the retried refusal wording');
  assert.doesNotMatch(r.err, /The one exception: a summary/, 'offered the summary after a retry whose first try may have been it');
});

test('#6925 parity: a post that went through a held room as the one summary says so; an ordinary post does not', async () => {
  const landed = await run(['post', 'proj-1', 'a long summary'], () => ({ body: { delivery: { state: 'placed', closing: true } } }));
  assert.equal(landed.code, 0);
  assert.match(landed.out, /This went through as your one summary while the room is held; anything more is not posted until the hold lifts\./);
  const plain = await run(['post', 'proj-1', 'a post'], () => ({ body: { delivery: { state: 'placed' } } }));
  assert.doesNotMatch(plain.out, /your one summary/, 'an ordinary post was called the one summary');
  const named = await run(['post', 'proj-1', 'a post'], () => ({ body: { delivery: { state: 'placed', outcomes: { closing: 'placed' } } } }));
  assert.doesNotMatch(named.out, /your one summary/, 'an agent named closing made an ordinary post the one summary');
  const unconf = await run(['post', 'proj-1', 'a long summary'], () => ({ body: { delivery: { state: 'unconfirmed', closing: true } } }));
  assert.match(unconf.err, /This went through as your one summary while the room is held/, 'an unconfirmed summary was not called the one summary');
});

test('#3224: post --new sends new_post:true (not held to ask which room); without it no field; combines with the other leading flags; non-leading is text', async () => {
  const ok = () => ({ body: { delivery: { state: 'placed' } } });
  const a = await run(['post', '--new', 'proj-1', 'a new post'], ok);
  assert.equal(a.code, 0);
  assert.deepEqual(a.calls[0].body, { project: 'proj-1', text: 'a new post', from_pane: '', hold_unreached: true, new_post: true },
    '--new must consume the flag and put new_post:true on the body (parity with install/kosmos)');
  const none = await run(['post', 'proj-1', 'a plain post'], ok);
  assert.equal(Object.prototype.hasOwnProperty.call(none.calls[0].body, 'new_post'), false, 'an ordinary post must omit new_post');
  const both = await run(['post', '--no-reply', '--new', 'proj-1', 'ack'], ok);
  assert.equal(both.calls[0].body.new_post, true);
  assert.equal(both.calls[0].body.reply_expected, false);
  const mid = await run(['post', 'proj-1', 'this is --new stuff'], ok);
  assert.equal(Object.prototype.hasOwnProperty.call(mid.calls[0].body, 'new_post'), false, 'a non-leading --new is message text');
  const held = await run(['post', 'proj-1', 'meant for beta'], () => ({ body: { delivery: { state: 'could_not', code: 'which_room', because: 'you have an unanswered question from the person in Beta (m45)' } } }));
  assert.equal(held.code, 1);
  assert.match(held.err + held.out, /here it is to send again/, 'a which-room hold hands the text back (parity with install/kosmos)');
  assert.match(held.err + held.out, /meant for beta/);
  const combo = await run(['post', '--in-reply-to', 'm5', '--new', 'proj-1', 'x'], ok);
  assert.equal(combo.code, 2, '--new with --in-reply-to is refused (parity with install/kosmos)');
  assert.equal(combo.calls.length, 0);
});

test('#2909: post --stdin sends the piped text verbatim (backticks, $, newlines), either flag order; refusals send nothing', async () => {
  const placed = () => ({ body: { delivery: { state: 'placed' } } });
  const msg = 'Run `kosmos room p` then check $HOME\n\n- one\n- two';
  const r = await run(['post', '--stdin', 'proj-1'], placed, undefined, async () => ({ text: msg + '\n', ended: true }));
  assert.equal(r.code, 0, r.err);
  assert.deepEqual(r.calls[0].body, { project: 'proj-1', text: msg, from_pane: '', hold_unreached: true }, 'the piped text, trailing newline trimmed, nothing else touched');
  const both = await run(['post', '--stdin', '--no-reply', 'proj-1'], placed, undefined, async () => ({ text: 'ack', ended: true }));
  assert.deepEqual(both.calls[0].body, { project: 'proj-1', text: 'ack', from_pane: '', hold_unreached: true, reply_expected: false }, '--stdin and --no-reply combine in either order');
  const mixed = await run(['post', '--stdin', 'proj-1', 'also', 'args'], placed, undefined, async () => ({ text: 'x', ended: true }));
  assert.equal(mixed.code, 2);
  assert.equal(mixed.calls.length, 0, 'args alongside --stdin is ambiguous and must send nothing');
  const empty = await run(['post', '--stdin', 'proj-1'], placed, undefined, async () => ({ text: '', ended: false }));
  assert.equal(empty.code, 2);
  assert.equal(empty.calls.length, 0, 'nothing piped in must send nothing');
  assert.match(empty.err, /nothing was piped in/);
  assert.match(empty.err, /in PowerShell, text piped into kosmos does not reach it: pass the text as one single-quoted here-string/, 'kosmos.ps1 never forwards piped input, so the refusal must say so');
  assert.doesNotMatch(empty.err, /pass the text as an argument/, '#5946: a plain argument breaks on an apostrophe in PowerShell');
  const crlf = await run(['post', '--stdin', 'proj-1'], placed, undefined, async () => ({ text: 'line one\r\nline two\r\n', ended: true }));
  assert.equal(crlf.calls[0].body.text, 'line one\r\nline two', 'a CRLF file loses its trailing line ending, not just the \\n');
  const esc = await run(['post', '--stdin', 'proj-1'], placed, undefined, async () => ({ text: '\u001b[31mred\u001b[0m\tdone\u0007\n', ended: true }));
  assert.equal(esc.calls[0].body.text, '[31mred[0m\tdone', 'ESC/BEL dropped and tab kept, matching install/kosmos');
  const ctl = await run(['post', '--stdin', 'proj-1'], placed, undefined, async () => ({ text: '\u001b\u0007\n', ended: true }));
  assert.equal(ctl.code, 2, 'control-only input is nothing piped in');
  assert.equal(ctl.calls.length, 0);
  const huge = await run(['post', '--stdin', 'proj-1'], placed, undefined, async () => ({ text: '"'.repeat(3.5 * 1024 * 1024), ended: true }));
  assert.equal(huge.code, 2, 'quotes escape to twice their size; the encoded body is over the board limit');
  assert.equal(huge.calls.length, 0);
  assert.match(huge.err, /too large to send to the board/);
  const hugeSaved = huge.err.match(/saved at (\S+)/);
  assert.ok(hugeSaved, 'a refused piped message must be kept in a file');
  assert.equal(fs.readFileSync(hugeSaved[1], 'utf8'), '"'.repeat(3.5 * 1024 * 1024));
  fs.rmSync(path.dirname(hugeSaved[1]), { recursive: true });
  const refused = await run(['post', '--stdin', 'proj-1'], () => ({ status: 403, body: { error: 'no such room' } }), undefined, async () => ({ text: 'keep me', ended: true }));
  assert.equal(refused.code, 1);
  const refusedSaved = refused.err.match(/saved at (\S+)/);
  assert.ok(refusedSaved, 'a board refusal after the read keeps the piped message too');
  assert.equal(fs.readFileSync(refusedSaved[1], 'utf8'), 'keep me');
  if (process.platform !== 'win32') assert.equal(fs.statSync(refusedSaved[1]).mode & 0o777, 0o600, 'the saved copy is private');
  fs.rmSync(path.dirname(refusedSaved[1]), { recursive: true });
  const declined = await run(['post', '--stdin', 'proj-1'], () => ({ body: { delivery: { state: 'could_not', because: 'there is no project by that name.' } } }), undefined, async () => ({ text: 'declined body', ended: true }));
  assert.equal(declined.code, 1);
  const declinedSaved = declined.err.match(/saved at (\S+)/);
  assert.ok(declinedSaved, 'a declined delivery keeps the piped message too');
  assert.equal(fs.readFileSync(declinedSaved[1], 'utf8'), 'declined body');
  fs.rmSync(path.dirname(declinedSaved[1]), { recursive: true });
  const big = 'w'.repeat(200 * 1024);
  const ww = await run(['post', '--stdin', 'proj-1'], () => ({ status: 421, body: { wrongWorld: true } }), undefined, async () => ({ text: big, ended: true }));
  assert.equal(ww.code, 1, 'the outbox cannot keep it here (no sender for this token, or over its cap): ' + ww.err.slice(0, 200));
  const wwSaved = ww.err.match(/saved at (\S+)/);
  assert.ok(wwSaved, 'the outbox refusal keeps the piped message in a file');
  assert.equal(fs.readFileSync(wwSaved[1], 'utf8'), big);
  fs.rmSync(path.dirname(wwSaved[1]), { recursive: true });
  const boomErr = [];
  const boom = await cli.main(['post', '--stdin', 'proj-1'], {
    env: { KOSMOS_AGENT_TOKEN: AGENT }, hook: hookStub, out: () => {}, err: (x) => boomErr.push(x),
    readStdin: async () => ({ text: 'outbox broke', ended: true }),
    outbox: { keepFromClient: () => { throw new Error('engine missing'); }, WRONG_WORLD_SENTENCES: {} },
    fetch: async () => ({ status: 421, text: async () => JSON.stringify({ wrongWorld: true }) }),
  });
  assert.equal(boom, 1, 'an outbox that throws is a failure, not a crash');
  const boomSaved = boomErr.join('\n').match(/saved at (\S+)/);
  assert.ok(boomSaved, 'the piped message is kept even when the outbox throws: ' + boomErr.join(' | '));
  assert.equal(fs.readFileSync(boomSaved[1], 'utf8'), 'outbox broke');
  fs.rmSync(path.dirname(boomSaved[1]), { recursive: true });
  const argRefused = await run(['post', 'proj-1', 'typed'], () => ({ status: 403, body: { error: 'no such room' } }));
  assert.doesNotMatch(argRefused.err, /saved at/, 'argument-mode text is still on the command line; nothing is saved');
  /* kosmos#8769: a lone --stdin after the project is the flag; beside other words it is still refused (#2909). */
  const trailing = await run(['post', 'proj-1', '--stdin'], placed, undefined, async () => ({ text: 'late flag post\n', ended: true }));
  assert.equal(trailing.code, 0, trailing.err);
  assert.equal(trailing.calls[0].body.text, 'late flag post');
  assert.equal(trailing.calls[0].body.project, 'proj-1', 'posted to the project named before the flag');
  for (const args of [['post', 'proj-1', '--stdin', 'typed'], ['post', 'proj-1', 'typed', '--stdin']]) {
    const beside = await run(args, placed, undefined, async () => { throw new Error('stdin read for --stdin beside words'); });
    assert.equal(beside.code, 2, args.join(' ')); assert.equal(beside.calls.length, 0);
  }
  const t0 = Date.now();
  const runs = await run(['post', '--stdin', 'proj-1'], placed, undefined, async () => ({ text: '\n'.repeat(200000) + 'x\n', ended: true }));
  assert.equal(runs.calls[0].body.text, '\n'.repeat(200000) + 'x', 'inner newline runs are kept, the trailing one trimmed');
  assert.ok(Date.now() - t0 < 5000, 'trimming stays linear on a long inner run of newlines');
  const noProject = await run(['post', '--stdin'], placed, undefined, async () => { throw new Error('stdin read with no project'); });
  assert.equal(noProject.code, 2, 'no project refuses before reading stdin');
  assert.equal(noProject.calls.length, 0);
  const cut = await run(['post', '--stdin', 'proj-1'], placed, undefined, async () => ({ text: 'half a mess', ended: false }));
  assert.equal(cut.code, 2);
  assert.equal(cut.calls.length, 0, 'a pipe that went quiet without ending may be cut short and must not be posted');
  const irt = await run(['post', '--in-reply-to', 'm9', '--stdin', 'proj-1'], placed, undefined, async () => ({ text: 'the `answer`\n', ended: true }));
  assert.deepEqual(irt.calls[0].body, { project: 'proj-1', text: 'the `answer`', from_pane: '', hold_unreached: true, in_reply_to: 'm9' }, '--stdin combines with --in-reply-to (#3224)');
  const control = await run(['post', 'proj-1', 'plain', 'words'], placed, undefined, async () => { throw new Error('stdin read without --stdin'); });
  assert.equal(control.code, 0, 'CONTROL: without --stdin the args are the message and stdin is never read');
  assert.equal(control.calls[0].body.text, 'plain words');
});

test('#2909: post --stdin through the REAL readStandardInput (BOM, chunks, end) composes with the post trim', async () => {
  const pipe = new PassThrough();
  setTimeout(() => { pipe.write('\ufeffline one\r\n'); pipe.write('\u001b[1mtwo\u001b[0m\r\n'); pipe.end('\r\n'); }, 10);
  const r = await run(['post', '--stdin', 'proj-1'], () => ({ body: { delivery: { state: 'placed' } } }), undefined, (ms) => cli.readStandardInput(pipe, ms));
  assert.equal(r.code, 0, r.err);
  assert.equal(r.calls[0].body.text, 'line one\r\n[1mtwo[0m', 'reader strips the BOM, post drops ESC and the trailing CR/LF run');
});

test('#2909: readStandardInput stops at an optional byte cap and reports overflow; post refuses it', async () => {
  const pipe = new PassThrough();
  setTimeout(() => { pipe.write('a'.repeat(10)); pipe.write('b'.repeat(10)); }, 5);
  assert.deepEqual(await cli.readStandardInput(pipe, SHORT_QUIET_MS * 3, 15), { text: '', ended: false, overflow: true });
  const under = new PassThrough();
  setTimeout(() => { under.end('small'); }, 5);
  assert.deepEqual(await cli.readStandardInput(under, SHORT_QUIET_MS * 3, 15), { text: 'small', ended: true }, 'under the cap is unchanged');
  const r = await run(['post', '--stdin', 'proj-1'], () => ({ body: { delivery: { state: 'placed' } } }), undefined, async (ms, max) => {
    assert.equal(max, 6 * 1024 * 1024, 'post passes the board limit as the read cap');
    return { text: '', ended: false, overflow: true };
  });
  assert.equal(r.code, 2);
  assert.equal(r.calls.length, 0);
  assert.match(r.err, /over the 6 MB the board accepts/);
  assert.doesNotMatch(r.err, /saved at/);
});

test('react: /api/react with project, post id and emoji, and the agent hears WHICH way the toggle went', async () => {
  const r = await run(['react', 'proj-1', 'm3', '🔥'], () => ({ body: { ok: true, op: 'add' } }));
  assert.equal(r.code, 0);
  assert.deepEqual(r.calls[0].body, { project: 'proj-1', of: 'm3', emoji: '🔥', from_pane: '' });
  assert.equal(r.out, 'Reacted 🔥 to that post.');
  const off = await run(['react', 'proj-1', 'm3', '🔥'], () => ({ body: { ok: true, op: 'remove' } }));
  assert.equal(off.out, 'Took your 🔥 back off that post.', 'a second react takes it back, and the agent must be told');
  const no = await run(['react', 'proj-1', 'm9', '🔥'], () => ({ body: { ok: false, because: 'there is no post m9.' } }));
  assert.equal(no.code, 1);
  assert.equal(no.err, 'Not reacted: there is no post m9.');
});

test('report: the flags become fields; a blocked report with nothing to act on is refused locally (#2001)', async () => {
  const r = await run(['report', 'blocked', '--on', 'the deploy', '--owner', 'baron', 'waiting'], () => ({ body: { recorded: true } }));
  assert.equal(r.code, 0);
  assert.deepEqual(r.calls[0].body, { state: 'blocked', text: 'waiting', on: 'the deploy', owner: 'baron', until: '', project: '', auto: false, held: false, from_pane: '' });   // #7915: held always sent
  const empty = await run(['report', 'needs_you']);
  assert.equal(empty.code, 2);
  assert.equal(empty.calls.length, 0);
  const show = await run(['report', 'show'], () => ({ body: 'You are idle.\n' }));
  assert.equal(show.calls[0].route, '/api/report?as=text&from_pane=');
  assert.equal(show.out, 'You are idle.');
});

test('whoami prints the BOARD\'s sentence, verbatim', async () => {
  const r = await run(['whoami'], () => ({ body: { because: 'You are leo, on the default account.' } }));
  assert.equal(r.out, 'You are leo, on the default account.');
  assert.equal(r.calls[0].headers['x-kosmos-agent-token'], AGENT);
});

test('room and task sanitize the project id the way install/kosmos does; the reads (#4491 slice 4) and task add (slice 5) present the agent token', async () => {
  const room = await run(['room', 'proj/../x y'], () => ({ body: 'room text\n' }));
  assert.equal(room.calls[0].route, '/api/project/proj..xy/room?as=text');
  assert.equal(room.calls[0].headers['x-kosmos-agent-token'], AGENT, 'the room read answers to the agent\'s own token since #4491 slice 4');
  const list = await run(['task', 'list', 'p1'], () => ({ body: { tasks: [{ number: 1, sentence: 'ship it', isClosed: false, whoNames: ['leo'] }] } }));
  assert.equal(list.calls[0].route, '/api/tasks?project=p1&order=state');
  assert.equal(list.out, '[1] ship it (leo)');
  const add = await run(['task', 'add', 'p1', 'write docs', 'more', 'detail'], () => ({ body: { task: {} } }));
  assert.deepEqual(add.calls[0].body, { sentence: 'write docs', detail: 'more detail', from_pane: '' });
  assert.equal(add.calls[0].headers['x-kosmos-agent-token'], AGENT, 'task add names its caller from the agent token since #4491 slice 5');
  const close = await run(['task', 'close', 'p1', 'two']);
  assert.equal(close.code, 2, 'a non-number task is a usage error, sent nowhere');
  assert.equal(close.calls.length, 0);
});

test('project create: POST /api/projects with name+folder, the BOARD token and the agent token (#4491 slice 5b); id -> 0; error -> 1; missing args -> 2', async () => {
  const okBody = { project: { id: 'my-project' }, told: [], id: 'my-project', agentsUnreadable: false };
  const ok = await run(['project', 'create', 'My Project', '/tmp/mp', 'a demo'], () => ({ body: okBody }));
  assert.equal(ok.code, 0);
  assert.equal(ok.calls[0].route, '/api/projects');
  assert.equal(ok.calls[0].method, 'POST');
  assert.deepEqual(ok.calls[0].body, { name: 'My Project', folder: '/tmp/mp', from_pane: '', description: 'a demo' });
  assert.equal(ok.calls[0].headers['x-kosmos-agent-token'], AGENT, 'the create route names the maker from the agent token since #4491 slice 5b');
  assert.equal(ok.calls[0].headers['x-kosmos-board-token'], BOARD, 'an enforcing board would 403 without the board token');
  assert.equal(ok.out, 'Created project "My Project" (id: my-project). It\'s on your board now.');

  // description omitted when not given
  const nod = await run(['project', 'create', 'Nodesc', '/tmp/nd'], () => ({ body: okBody }));
  assert.equal(Object.prototype.hasOwnProperty.call(nod.calls[0].body, 'description'), false,
    'description must be absent from the body when the caller did not pass one');

  // the load-bearing control: a refused create exits non-zero with the board's reason
  const rate = await run(['project', 'create', 'Rate', '/tmp/r'],
    () => ({ status: 429, body: { error: 'agents have made 12 projects in the last hour, so Kosmos is pausing agent-made projects' } }));
  assert.equal(rate.code, 1);
  assert.match(rate.err, /did not create that project/);
  assert.match(rate.err, /pausing agent-made projects/);

  // missing folder is a usage error, sent nowhere
  const bad = await run(['project', 'create', 'OnlyName']);
  assert.equal(bad.code, 2);
  assert.equal(bad.calls.length, 0);
});

test('no verb, or an unknown one, is a usage error', async () => {
  assert.equal((await run([])).code, 2);
  assert.equal((await run(['start'])).code, 2, 'the board is Kosmos.exe; this command has no start');
});

test('#6330: task built prints the board\'s sentence about who was told; an older board sends none and nothing is claimed', async () => {
  const older = await run(['task', 'built', 'proj/1', '4', 'merged'], () => ({ body: { task: { number: 4 }, changed: true } }));
  assert.equal(older.code, 0);
  // kosmos#8934 review 8: these stub boards do not say they keep --waiting (no waitingKnown), so no line names it.
  assert.equal(older.out, 'Marked task 4 on proj/1 built, waiting to be released or checked. Closing it clears the mark.');
  const said = await run(['task', 'built', 'proj/1', '4', 'merged'], () => ({ body: { task: { number: 4 }, changed: true, delivered: [], summary: 'Told zed.' } }));
  assert.equal(said.out, 'Marked task 4 on proj/1 built, waiting to be released or checked. Closing it clears the mark. Told zed.');
});

test('#6330 slice 2: task built --file sends the file\'s sha256 and keeps the path out of the note; a missing file, --file with no path, and --file with --clear never reach the board', async () => {
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'aw-builtsha-win-'));
  try {
    const file = path.join(dir, 'deliverable.txt');
    fs.writeFileSync(file, 'the delivered thing\n');
    const want = 'sha256:' + require('node:crypto').createHash('sha256').update('the delivered thing\n').digest('hex');
    const ok = await run(['task', 'built', 'proj/1', '4', 'merged', '--file', file], () => ({ body: { task: { number: 4 }, changed: true } }));
    assert.equal(ok.code, 0, ok.err);
    assert.equal(ok.calls[0].body.fingerprint, want);
    assert.equal(ok.calls[0].body.note, 'merged', 'the path leaked into the note');
    const none = await run(['task', 'built', 'proj/1', '4', 'merged'], () => ({ body: { task: { number: 4 }, changed: true } }));
    assert.equal('fingerprint' in none.calls[0].body, false, 'CONTROL: a mark without --file sent a fingerprint');
    // #6761: the fingerprint sent is printed, whole, under the mark's sentence; a mark without --file prints none.
    assert.equal(ok.out, 'Marked task 4 on proj/1 built, waiting to be released or checked. Closing it clears the mark.\nFingerprint sent: ' + want + ' for ' + file);
    assert.doesNotMatch(none.out, /Fingerprint sent/);
    for (const [argv, said] of [[['--file', path.join(dir, 'missing')], /cannot read that file/], [['--file'], /--file needs the path/], [['--file', ''], /cannot read that file/], [['--clear', '--file', file], /takes no file/]]) {
      const r = await run(['task', 'built', 'proj/1', '4', ...argv]);
      assert.equal(r.code, 2, argv.join(' ') + ': ' + r.err);
      assert.match(r.err, said, 'refused for another reason');
      assert.equal(r.calls.length, 0, argv.join(' ') + ' reached the board');
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('#6330 slice 2: task list prints a built task\'s fingerprint and who sent it; an unbuilt task or a bad value prints none', async () => {
  const fp = 'sha256:' + 'a'.repeat(64);
  const r = await run(['task', 'list', 'proj'], () => ({ body: { tasks: [
    { number: 1, sentence: 'Ship it', builtAt: '2026-10-17T00:00:00Z', builtFingerprint: fp, builtFingerprintBy: 'mona' },
    { number: 2, sentence: 'Not built', builtFingerprint: fp },
    { number: 3, sentence: 'Odd value', builtAt: '2026-10-17T00:00:00Z', builtFingerprint: 'sha256:xyz' },
  ] } }));
  assert.equal(r.code, 0, r.err);
  const lines = r.out.split('\n').filter((l) => l.includes('fingerprint'));
  assert.deepEqual(lines, ['    fingerprint ' + fp + ', sent by mona'], r.out);
});

// ── win32-cli-verbs: task message, room reopen, feedback, --help ────────────

test('task message: POST .../task/<n>/message with the Mac\'s body AND the agent token; ok -> 0; refusal -> 1; timeout -> 3', async () => {
  const ok = await run(['task', 'message', 'proj/1', '4', 'looks', 'good'], () => ({ body: { ok: true, delivered: [] } }));
  assert.equal(ok.code, 0);
  assert.equal(ok.calls[0].route, '/api/project/proj1/task/4/message');
  assert.equal(ok.calls[0].method, 'POST');
  assert.deepEqual(ok.calls[0].body, { text: 'looks good', from_pane: '' });
  assert.equal(ok.calls[0].headers['x-kosmos-agent-token'], AGENT, 'without the token the board cannot name a Windows sender or leave it off the notified list');
  assert.equal(ok.out, 'Message recorded on task 4 of proj/1.', '#4540: an older board sends no summary, so nothing is claimed');
  const said = await run(['task', 'message', 'proj/1', '4', 'looks', 'good'], () => ({ body: { ok: true, delivered: [], summary: 'Told mona. Not told: zed is not on this project any more, so it was not told.' } }));
  assert.equal(said.out, 'Message recorded on task 4 of proj/1. Told mona. Not told: zed is not on this project any more, so it was not told.');
  const no = await run(['task', 'message', 'p1', '4', 'x'], () => ({ status: 404, body: { error: 'there is no task by that number.' } }));
  assert.equal(no.code, 1);
  assert.equal(no.err, 'Kosmos refused that message: there is no task by that number.');
  const slow = await run(['task', 'message', 'p1', '4', 'x'], refusedWith(Object.assign(new Error('t'), { name: 'TimeoutError' })));
  assert.equal(slow.code, 3, 'the board may already have recorded and delivered it; 1 invites the duplicate');
  const odd = await run(['task', 'message', 'p1', '4', 'x'], () => ({ body: '<html>' }));
  assert.equal(odd.code, 1, 'an answer that is not the board\'s {ok:true} must not read as done');
});

test('task message: a missing part or a non-number task is a usage error that sends nothing', async () => {
  for (const argv of [['task', 'message'], ['task', 'message', 'p1'], ['task', 'message', 'p1', '4'], ['task', 'message', 'p1', 'four', 'hi']]) {
    const r = await run(argv);
    assert.equal(r.code, 2, argv.join(' '));
    assert.equal(r.calls.length, 0, argv.join(' '));
  }
});

test('an unknown task subcommand lists all twenty, as install/kosmos does', async () => {
  const r = await run(['task', 'reassign', 'p1']);
  assert.equal(r.code, 2);
  // kosmos#9068: the nearest subcommand follows the list (reassign is two edits from assign).
  assert.equal(r.err, 'Unknown: kosmos task reassign. Try: list | add | assign | close | reopen | message | activity | show | files | built | review | done-when | check | hold | unhold | repeat | ran | told | wake | edit\n  Did you mean: kosmos task assign');   // edit: kosmos#8664; wake: #8669; check: #8464; reopen: #6157; assign: #4914; repeat, ran: #4787; show: kosmos#8202; files: kosmos#8214; told: #5836; activity: #5874
});

test('#11898 Windows: an event hold that is the person own gets no tip to add a date (only they can change it)', async () => {
  const t = await run(['task', 'hold', 'p1', '3', '--until-event', 'the PR merges'], () => ({ body: { task: { number: 3, onHold: true, onHoldByPerson: true } } }));
  assert.equal(t.code, 0, t.err);
  assert.match(t.out, /It waits for: the PR merges\. Kosmos cannot see that happen, so take it off hold when it does\./);
  assert.doesNotMatch(t.out, /hold it again with both/);
});

test('#10951 Windows task hold --until-event sends the event as words and says nobody is told; the list says it', async () => {
  const ev = 'relay "PR" 969 merges \\ $HOME';
  const t = await run(['task', 'hold', 'p1', '3', '--until-event', ev], () => ({ body: { task: { number: 3, onHold: true } } }));
  assert.equal(t.code, 0, t.err);
  assert.deepEqual(t.calls[0].body, { onHold: true, until: { event: ev } });
  assert.match(t.out, /It waits for: relay "PR" 969 merges/);
  assert.match(t.out, /Kosmos cannot see that happen, so take it off hold when it does/);
  assert.match(t.out, /hold it again with both, so the event is kept: kosmos task hold p1 3 --until-event "<what it waits for>" --until <a date, or a time with its zone>\. Kosmos then asks its owner again at that time, and the task page says when that time has passed\./);   // kosmos#11898
  for (const args of [['--until-event'], ['--until-event', ''], ['--until-event', 'x', '--until-task', '5']]) {
    const r = await run(['task', 'hold', 'p1', '3', ...args]);
    assert.equal(r.code, 2, args.join(' ') + ': ' + r.err);
    assert.equal(r.calls.length, 0, args.join(' ') + ' was sent');
  }
  const list = await run(['task', 'list', 'p1'], () => ({ body: { tasks: [
    { number: 1, sentence: 'held for an event', onHold: true, onHoldUntil: { event: 'the PR merges' } },
  ] } }));
  assert.match(list.out, /\[on hold for the PR merges\] held for an event/);
});

test('#10958 Windows task hold: --until beside --until-event is the event\'s date to ask again, in any order; the list says both', async () => {
  const stored = { event: 'the PR merges', at: '2026-12-20T00:00:00.000Z' };
  const ok = () => ({ body: { task: { number: 3, onHold: true, onHoldUntil: stored } } });
  const t = await run(['task', 'hold', 'p1', '3', '--until-event', 'the PR merges', '--until', '2026-12-20'], ok);
  assert.equal(t.code, 0, t.err);
  assert.deepEqual(t.calls[0].body, { onHold: true, until: { event: 'the PR merges', at: '2026-12-20' } });
  assert.doesNotMatch(t.out, /hold it again with both/, 'kosmos#11898: a hold that has its date was told to add one');
  assert.match(t.out, /It waits for: the PR merges\. Kosmos cannot see that happen, so take it off hold when it does; Kosmos asks its owner again at 2026-12-20T00:00:00\.000Z\./);
  const b = await run(['task', 'hold', 'p1', '3', '--until', '2026-12-20', '--for-you', '--until-event', 'the PR merges', '--because', 'price first'], () => ({ body: { task: { number: 3, onHold: true, onHoldUntil: stored, onHoldForPerson: true } } }));
  assert.equal(b.code, 0, b.err);
  assert.deepEqual(b.calls[0].body, { onHold: true, until: { event: 'the PR merges', at: '2026-12-20' }, because: 'price first', forPerson: true });
  const v = await run(['task', 'hold', 'p1', '3', '--until-event', 'the PR merges', '--because', '--until'], ok);
  assert.equal(v.code, 0, v.err);
  assert.deepEqual(v.calls[0].body, { onHold: true, until: { event: 'the PR merges' }, because: '--until' });
  for (const args of [['--until-event', 'x', '--until'], ['--until-event', 'x', '--until', 'next week'], ['--until-event', 'x', '--until', '2026-12-20', '--until-task', '5'], ['--until-event', 'x', '--until', '2026-12-20', '--until', '2026-12-21']]) {
    const r = await run(['task', 'hold', 'p1', '3', ...args]);
    assert.equal(r.code, 2, args.join(' ') + ': ' + r.err);
    assert.equal(r.calls.length, 0, args.join(' ') + ' was sent');
  }
  const list = await run(['task', 'list', 'p1'], () => ({ body: { tasks: [
    { number: 1, sentence: 'an event with a date', onHold: true, onHoldUntil: stored },
  ] } }));
  assert.match(list.out, /\[on hold for the PR merges, to be asked about again at 2026-12-20T00:00:00\.000Z\] an event with a date/);
});

test('#7180 Windows task hold --until-task / --until send the condition; bad values are sent nowhere; the list says what a hold waits for', async () => {
  const t = await run(['task', 'hold', 'p1', '3', '--until-task', '5'], () => ({ body: { task: { number: 3, onHold: true } } }));
  assert.equal(t.code, 0, t.err);
  assert.deepEqual(t.calls[0].body, { onHold: true, until: { task: 5 } });
  assert.match(t.out, /It waits for task 5 to be closed/);
  const at = await run(['task', 'hold', 'p1', '3', '--until', '2026-11-02'], () => ({ body: { task: { number: 3, onHold: true, onHoldUntil: { at: '2026-11-02T00:00:00.000Z' } } } }));
  assert.equal(at.code, 0, at.err);
  assert.deepEqual(at.calls[0].body, { onHold: true, until: { at: '2026-11-02' } });
  assert.match(at.out, /It waits until 2026-11-02T00:00:00\.000Z/, 'the typed date, not the stored time, was said back');
  const lower = await run(['task', 'hold', 'p1', '3', '--until', '2026-11-02t09:00z'], () => ({ body: { task: { number: 3, onHold: true } } }));
  assert.equal(lower.code, 0, 'a lower-case t and z, which the board takes, were refused: ' + lower.err);
  const noValue = await run(['task', 'hold', 'p1', '3', '--until-task']);
  assert.match(noValue.err, /--until-task needs a value/);
  const stray = await run(['task', 'hold', 'p1', '3', 'now']);
  assert.match(stray.err, /takes no more words than its usage shows/);
  assert.equal(noValue.calls.length + stray.calls.length, 0, 'a wrong shape was sent');
  for (const args of [['--until-task', 'five'], ['--until-task', '05'], ['--until', 'friday'], ['--until-task', '5', '--until', '2026-11-02'], ['--until-task']]) {
    const r = await run(['task', 'hold', 'p1', '3', ...args]);
    assert.equal(r.code, 2, args.join(' ') + ': ' + r.err);
    assert.equal(r.calls.length, 0, args.join(' ') + ' was sent');
  }
  const list = await run(['task', 'list', 'p1'], () => ({ body: { tasks: [
    { number: 1, sentence: 'held for a task', onHold: true, onHoldUntil: { task: 5 } },
    { number: 2, sentence: 'held for a time', onHold: true, onHoldUntil: { at: '2026-11-02T09:00:00.000Z' } },
    { number: 3, sentence: 'a bare hold', onHold: true },
  ] } }));
  assert.match(list.out, /\[1\] \[on hold until task 5 is closed\] held for a task/);
  assert.match(list.out, /\[2\] \[on hold until 2026-11-02T09:00:00\.000Z\] held for a time/);
  assert.match(list.out, /\[3\] \[on hold\] a bare hold/, 'CONTROL: a bare hold');
});

test('#7788 Windows task hold --for-you sends forPerson anywhere after the number, and says so; never on unhold', async () => {
  const a = await run(['task', 'hold', 'p1', '3', '--for-you', '--because', 'needs your yes'], () => ({ body: { task: { number: 3, onHold: true, onHoldForPerson: true } } }));
  assert.equal(a.code, 0, a.err);
  assert.deepEqual(a.calls[0].body, { onHold: true, because: 'needs your yes', forPerson: true });
  assert.match(a.out, /waiting on your person/);
  const b = await run(['task', 'hold', 'p1', '3', '--until-task', '5', '--for-you'], () => ({ body: { task: { number: 3, onHold: true, onHoldForPerson: true } } }));
  assert.equal(b.code, 0, b.err);
  assert.deepEqual(b.calls[0].body, { onHold: true, until: { task: 5 }, forPerson: true });
  const c = await run(['task', 'hold', 'p1', '3'], () => ({ body: { task: { number: 3, onHold: true } } }));
  assert.doesNotMatch(c.out, /waiting on your person/, 'control: no flag, no line');
  const off = await run(['task', 'unhold', 'p1', '3', '--for-you']);
  assert.equal(off.code, 2, 'unhold takes no --for-you');
  assert.equal(off.calls.length, 0);
});

test('#8395 Windows task hold --suggest: sent with --for-you anywhere after the number, said when kept; refused alone; an older board exits 1', async () => {
  const kept = (route, init) => {
    const sent = JSON.parse(init.body);
    return { body: { task: { number: 3, onHold: true, onHoldForPerson: true, ...(typeof sent.suggest === 'string' ? { onHoldSuggest: sent.suggest } : {}) } } };
  };
  const a = await run(['task', 'hold', 'p1', '3', '--suggest', 'the lower one', '--for-you', '--because', 'which price'], kept);
  assert.equal(a.code, 0, a.err);
  assert.deepEqual(a.calls[0].body, { onHold: true, because: 'which price', forPerson: true, suggest: 'the lower one' });
  assert.match(a.out, /Suggested answer, as shown beside it: the lower one/);
  // --suggest as the value of --because is the reason, not the option, as install/kosmos.
  const v = await run(['task', 'hold', 'p1', '3', '--for-you', '--because', '--suggest'], kept);
  assert.equal(v.code, 0, v.err);
  assert.deepEqual(v.calls[0].body, { onHold: true, because: '--suggest', forPerson: true });
  const alone = await run(['task', 'hold', 'p1', '3', '--suggest', 'yes']);
  assert.equal(alone.code, 2, 'a suggestion with no --for-you was not refused');
  assert.match(alone.err, /--suggest goes with --for-you/);
  assert.equal(alone.calls.length, 0);
  const empty = await run(['task', 'hold', 'p1', '3', '--for-you', '--suggest']);
  assert.equal(empty.code, 2);
  assert.match(empty.err, /--suggest needs a few words/);
  assert.equal(empty.calls.length, 0);
  const older = await run(['task', 'hold', 'p1', '3', '--for-you', '--suggest', 'yes'], () => ({ body: { task: { number: 3, onHold: true, onHoldForPerson: true } } }));
  assert.equal(older.code, 1, 'a suggestion the board did not keep exited 0');
  assert.match(older.out, /older than --suggest, so the suggested answer was not kept/);
});

test('#4771 task hold / unhold: POST .../task/<n>/hold with {onHold} and the board token; a non-number is a usage error sent nowhere', async () => {
  const on = await run(['task', 'hold', 'p1', '3'], () => ({ body: { task: { number: 3, onHold: true } } }));
  assert.equal(on.code, 0, on.err);
  assert.equal(on.calls[0].route, '/api/project/p1/task/3/hold');
  assert.deepEqual(on.calls[0].body, { onHold: true });
  assert.match(on.out, /Put task 3 on p1 on hold/);
  assert.match(on.out, /hand it out\. A wake set on it still tells its agent\./);   // kosmos#11562
  const off = await run(['task', 'unhold', 'p1', '3'], () => ({ body: { task: { number: 3 } } }));
  assert.equal(off.code, 0, off.err);
  assert.deepEqual(off.calls[0].body, { onHold: false });
  assert.match(off.out, /Took task 3 on p1 off hold/);
  const bad = await run(['task', 'hold', 'p1', 'two']);
  assert.equal(bad.code, 2);
  assert.equal(bad.calls.length, 0);
  const refused = await run(['task', 'hold', 'p1', '9'], () => ({ status: 404, body: { error: 'there is no task by that number on this project' } }));
  assert.equal(refused.code, 1);
  assert.match(refused.err, /no task by that number/);
  // The list marks held work, from the task's own hold or its paused project; a plain task is the control.
  const list = await run(['task', 'list', 'p1', '--all'], () => ({ body: { tasks: [   // kosmos#11181: --all, so the finished row [4] is listed
    { number: 1, sentence: 'held itself', onHold: true },
    { number: 2, sentence: 'in a paused project', projectPaused: true },
    { number: 3, sentence: 'real work' },
    { number: 4, sentence: 'finished while held', onHold: true, isClosed: true },
  ] } }));
  assert.equal(list.code, 0, list.err);
  const lines = list.out.split('\n');
  assert.ok(lines.includes('[1] [on hold] held itself'), list.out);
  assert.ok(lines.includes('[2] [project paused] in a paused project')   /* kosmos#10625: the pause, not a hold of its own */, list.out);
  assert.ok(lines.includes('[3] real work'), 'control: a task not held is marked: ' + list.out);
  assert.ok(lines.includes('[4] [done] finished while held'), list.out);
  // Help: --clear stays under task built, where it belongs.
  const help = await run(['task']);
  const h = help.err.split('\n');
  const at = h.findIndex((l) => /kosmos task built /.test(l));
  assert.ok(at >= 0 && /--clear/.test(h[at + 1]), help.err);
});

/* kosmos#7153: a scheduled job writes a Kosmos notice into a room: the text from stdin and its source, board token only. */
test('notice: POST .../notice with the text and source, no agent token; 2xx -> 0, 404 -> 1, a board refusal (400) -> 2 with the board\'s words, usage -> 2', async () => {
  const piped = (text) => async () => ({ text, ended: true });
  const ok = await run(['notice', '--from', 'builder alarm', '--stdin', 'fleetjosh'], () => ({ body: { ok: true, project: 'fleetjosh' } }), {}, piped('Splinter is unreachable.\n'));
  assert.equal(ok.code, 0, ok.err);
  assert.equal(ok.calls.length, 1);
  assert.equal(ok.calls[0].route, '/api/project/fleetjosh/notice');
  assert.equal(ok.calls[0].method, 'POST');
  assert.deepEqual(ok.calls[0].body, { text: 'Splinter is unreachable.', source: 'builder alarm' });
  assert.equal(ok.calls[0].headers['x-kosmos-agent-token'], undefined, 'a notice must not ride an agent token');
  assert.equal(ok.calls[0].headers['x-kosmos-board-token'], BOARD, 'the notice route is board-token gated, so the board token must travel');
  assert.match(ok.out, /Written to fleetjosh as a Kosmos notice from builder alarm\./);
  // A write goes only to the project named: a name the slug would change is refused, not posted to another room.
  const retarget = await run(['notice', '--from', 'builder alarm', '--stdin', 'fleet josh'], () => ({ body: { ok: true } }), {}, piped('hi'));
  assert.equal(retarget.code, 1);
  assert.equal(retarget.calls.length, 0, 'a name the slug would change was posted to another room');
  const rk = retarget.err.match(/saved at (\S+)/);
  assert.ok(rk, 'a wrong project in the job\'s setup lost the text');
  fs.rmSync(path.dirname(rk[1]), { recursive: true, force: true });
  // An agent session is told to use kosmos post (a tripwire, not a lock).
  const asAgent = await run(['notice', '--from', 'builder alarm', '--stdin', 'p1'], () => ({ body: { ok: true } }), { KOSMOS_AGENT_TOKEN: AGENT }, piped('hi'));
  assert.equal(asAgent.code, 2);
  assert.equal(asAgent.calls.length, 0);
  assert.match(asAgent.err, /not an agent session\. To speak in a room, use kosmos post\./);
  const ak = asAgent.err.match(/saved at (\S+)/);
  assert.ok(ak, 'an agent-session refusal lost the text');
  fs.rmSync(path.dirname(ak[1]), { recursive: true, force: true });
  // A cut answer may have been written: "may", kept, exit 3 (never 1: a job that retries on 1 would write it twice).
  const cut = await run(['notice', '--from', 'builder alarm', '--stdin', 'p1'], refusedWith(Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' })), {}, piped('cut'));
  assert.equal(cut.code, 3, cut.err);
  const ck = cut.err.match(/may not have been sent; a copy is saved at (\S+)/);
  assert.ok(ck, 'a cut answer was not kept as "may": ' + cut.err);
  fs.rmSync(path.dirname(ck[1]), { recursive: true, force: true });
  const missing = await run(['notice', '--from', 'builder alarm', '--stdin', 'nope'], () => ({ status: 404, body: { error: 'there is no project by that name, so there is no room to post into' } }), {}, piped('hi'));
  assert.equal(missing.code, 1);
  assert.equal(missing.err.split('\n')[0], 'There is no project called "nope", so there is no room to write into.');
  const old = await run(['notice', '--from', 'builder alarm', '--stdin', 'nope'], () => ({ status: 404, body: { error: 'not found' } }), {}, piped('hi'));
  assert.equal(old.code, 1);
  assert.equal(old.err.split('\n')[0], 'This board does not know kosmos notice yet: update Kosmos, then try again.');
  const refused = await run(['notice', '--from', 'builder alarm', '--stdin', 'p1'], () => ({ status: 400, body: { error: 'a notice needs words, at most 4000 characters' } }), {}, piped('hi'));
  assert.equal(refused.code, 2, 'a notice the board refused must exit 2 (a retry sends the same refusal)');
  assert.equal(refused.err.split('\n')[0], 'The notice was not written: a notice needs words, at most 4000 characters.');
  // A failed notice is kept, as on the Mac: an alarm may have no other copy.
  const kept = refused.err.match(/saved at (\S+)/);
  assert.ok(kept, 'a refused notice was not kept: ' + refused.err);
  assert.equal(fs.readFileSync(kept[1], 'utf8'), 'hi');
  fs.rmSync(path.dirname(kept[1]), { recursive: true, force: true });
  for (const r of [missing, old]) { const k = r.err.match(/saved at (\S+)/); assert.ok(k, 'a 404 notice was not kept'); fs.rmSync(path.dirname(k[1]), { recursive: true, force: true }); }
  // Board down (not connected): kept, "was not sent", exit 1. A cut answer: kept as "may", exit 3 (it may have been written).
  const down = await run(['notice', '--from', 'builder alarm', '--stdin', 'p1'], refusedWith(Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' })), {}, piped('down'));
  assert.equal(down.code, 1, down.err);
  const dk = down.err.match(/was not sent; it is saved at (\S+)/);
  assert.ok(dk, 'a notice to a board that is down was not kept: ' + down.err);
  assert.equal(fs.readFileSync(dk[1], 'utf8'), 'down');
  fs.rmSync(path.dirname(dk[1]), { recursive: true, force: true });
  for (const argv of [['notice', '--stdin', 'p1'], ['notice', '--from', 'x', 'p1'], ['notice', '--from', 'a: b', '--stdin', 'p1']]) {
    const u = await run(argv, () => ({ body: { ok: true } }), {}, piped('hi'));
    assert.equal(u.code, 2, argv.join(' '));
    assert.equal(u.calls.length, 0, argv.join(' ') + ' reached the board');
    for (const m of u.err.matchAll(/saved at (\S+)/g)) fs.rmSync(path.dirname(m[1]), { recursive: true, force: true });
  }
});

test('room reopen: POST .../room/reopen with no body and no agent token; 2xx -> 0, 404 -> 1, other -> 1 with the board\'s because', async () => {
  const ok = await run(['room', 'reopen', 'proj 1'], () => ({ body: { ok: true } }));
  assert.equal(ok.code, 0);
  assert.equal(ok.calls[0].route, '/api/project/proj1/room/reopen');
  assert.equal(ok.calls[0].method, 'POST');
  assert.equal(ok.calls[0].body, undefined);
  assert.equal(ok.calls[0].headers['x-kosmos-agent-token'], undefined);
  const missing = await run(['room', 'reopen', 'nope'], () => ({ status: 404, body: { ok: false, because: 'there is no project by that name' } }));
  assert.equal(missing.code, 1);
  assert.equal(missing.err, 'There is no project called "nope", so there is no room to reopen.');
  const bad = await run(['room', 'reopen', 'p1'], () => ({ status: 400, body: { ok: false, because: 'that project id contains characters we cannot read' } }));
  assert.equal(bad.code, 1);
  assert.equal(bad.err, 'We could not reopen that room: that project id contains characters we cannot read');
  const bare = await run(['room', 'reopen']);
  assert.equal(bare.code, 2);
  assert.equal(bare.calls.length, 0, 'a bare reopen must not read a room called "reopen"');
});

test('feedback verbs call the engine and send nothing to the board', async () => {
  const written = [];
  const engine = {
    feedback: { write: (b) => { written.push(b); return { ok: true }; }, today: () => '2026-09-12', showArgs: (a) => (a.length ? require('./engine/feedback').showArgs(a) : { date: '2026-09-12', all: false }), showText: (d) => (d === '2026-09-12' ? 'today\'s note\n' : 'words from the engine for ' + d + '\n'), list: () => ['2026-09-12', '2026-09-11'] },
    feedbackpull: { pull: async () => ({ ok: false, because: 'the collected-feedback token is not filed yet' }) },
  };
  const go = async (argv, stdin) => {
    const out = []; const err = []; const calls = [];
    const code = await cli.main(argv, { env: {}, hook: hookStub, engine, readStdin: () => ({ text: stdin || '', ended: true }), out: (s) => out.push(s), err: (s) => err.push(s), fetch: async () => { calls.push(1); throw new Error('feedback reached the network'); } });
    return { code, out: out.join('\n'), err: err.join('\n'), calls };
  };
  assert.equal((await go(['feedback', 'write', 'two', 'words'])).code, 0);
  assert.equal((await go(['feedback', 'write'], 'from stdin')).code, 0);
  assert.deepEqual(written, ['two words', 'from stdin']);
  assert.equal((await go(['feedback', 'write'], '   ')).code, 2);
  assert.equal((await go(['feedback', 'show'])).out, 'today\'s note');
  const none = await go(['feedback', 'show', '2026-01-01']);   // kosmos#8260: no report yet is an answer, exit 0
  assert.equal(none.code, 0);
  assert.equal(none.out, 'words from the engine for 2026-01-01');   // kosmos#8462: an answer, so stdout
  assert.equal(none.err, '');
  assert.equal((await go(['feedback', 'show', 'junk'])).code, 2);
  // kosmos#8353: an impossible date is a bad date (exit 2, the CLI's own words), never "no report yet".
  const bad = await go(['feedback', 'show', '2026-13-45']);
  assert.equal(bad.code, 2);
  assert.equal(bad.err, 'that date must be a real day, as YYYY-MM-DD');
  assert.equal((await go(['feedback', 'list'])).out, '2026-09-12\n2026-09-11');
  const pull = await go(['feedback', 'pull']);
  assert.equal(pull.code, 1);
  assert.match(pull.err, /not filed yet/);
  assert.equal((await go(['feedback', 'pull', '--dir'])).code, 2);
  assert.equal((await go(['feedback'])).code, 2);
});

test('#1674: `kosmos reply --help` prints the usage and SENDS NOTHING (it used to send "--help" to the person)', async () => {
  for (const argv of [['reply', '--help'], ['reply', '-h'], ['reply', 'real words', '--help'], ['msg', 'mara', '--help'], ['report', '--help'], ['whoami', '-h']]) {
    const r = await run(argv, () => { throw new Error('--help sent a request'); });
    assert.equal(r.calls.length, 0, argv.join(' '));
    assert.equal(r.code, 0, argv.join(' '));
    assert.equal(r.out, cli.helpFor(argv[0]));   // #6726: the other verbs' real text; reply's is pinned in tools.windows-kosmos-cli-reply-file-6726 (helpFor here is routing)
  }
  const mention = await run(['reply', 'use --help next time'], () => ({ body: { kept: true } }));
  assert.equal(mention.calls.length, 1, 'a message that only MENTIONS --help must still be sent');
});

test('kosmos --help, -h and help print the verb list, exit 0, and send nothing', async () => {
  for (const argv of [['--help'], ['-h'], ['help'], ['start', '--help']]) {
    const r = await run(argv);
    assert.equal(r.code, 0, argv.join(' '));
    assert.equal(r.calls.length, 0);
    assert.match(r.out, /^Usage: kosmos <msg\|/);
  }
});

// ── review round 2: stdin is used only when it ENDED ─────────────────────────
// Driven through the real reader (readStandardInput) on an in-memory pipe, with
// a short quiet limit so the tests are fast.

const SHORT_QUIET_MS = 80;
function feedbackRun(argv, readStdin, engine) {
  const out = []; const err = []; const written = [];
  const eng = Object.assign({ feedback: { write: (b) => { written.push(b); return { ok: true }; }, reportsForTriage: () => ({ ok: true, reports: [], notes: [] }) } }, engine || {});
  return cli.main(argv, { env: {}, hook: hookStub, engine: eng, readStdin, out: (s) => out.push(s), err: (s) => err.push(s), fetch: async () => { throw new Error('feedback reached the network'); } })
    .then((code) => ({ code, out: out.join('\n'), err: err.join('\n'), written }));
}

test('round 2: readStandardInput says whether the input ENDED; a partial write that never ends is ended:false', async () => {
  const pipe = new PassThrough();
  pipe.write('PART1 ');
  assert.deepEqual(await cli.readStandardInput(pipe, SHORT_QUIET_MS), { text: 'PART1 ', ended: false });
});

test('round 2: a first chunk that arrives late, before the end, is read whole and ended', async () => {
  const pipe = new PassThrough();
  setTimeout(() => { pipe.write('late '); pipe.end('and whole'); }, SHORT_QUIET_MS / 2);
  assert.deepEqual(await cli.readStandardInput(pipe, SHORT_QUIET_MS * 3), { text: 'late and whole', ended: true });
});

test('round 2: feedback write REFUSES a piped report that stopped without ending: exit 2, nothing saved', async () => {
  const pipe = new PassThrough();
  pipe.write('PART1 ');   // PART2 never comes, and the pipe never ends
  const r = await feedbackRun(['feedback', 'write'], () => cli.readStandardInput(pipe, SHORT_QUIET_MS));
  assert.equal(r.code, 2);
  assert.deepEqual(r.written, [], 'half a report was saved');
  assert.match(r.err, /^Nothing was saved: .*Save it in a file instead and give its path: kosmos feedback write --body-file <file>/);
});

test('round 2: feedback write saves a piped report that ENDED, a late second part included', async () => {
  const pipe = new PassThrough();
  pipe.write('PART1 ');
  setTimeout(() => pipe.end('PART2'), SHORT_QUIET_MS / 2);
  const r = await feedbackRun(['feedback', 'write'], () => cli.readStandardInput(pipe, SHORT_QUIET_MS * 3));
  assert.equal(r.code, 0, r.err);
  assert.deepEqual(r.written, ['PART1 PART2']);
});

test('round 2: triage --cards - uses a card that arrives late, before the end, and it still matches its report', async () => {
  const pipe = new PassThrough();
  setTimeout(() => pipe.end('The dock icon is easy to lose among other applications\n'), SHORT_QUIET_MS / 2);
  const reports = [{ date: '2026-09-01', body: '- The dock icon is easy to lose among other apps.\n' }];
  const r = await feedbackRun(['feedback', 'triage', '--cards', '-'], () => cli.readStandardInput(pipe, SHORT_QUIET_MS * 3), { feedback: { reportsForTriage: () => ({ ok: true, reports, notes: [] }) } });
  assert.equal(r.code, 0, r.err);
  const carded = r.out.split('\n## ').find((s) => /^Likely already carded/.test(s)) || '';
  assert.match(carded, /dock icon/i, 'the late card did not match: ' + r.out);
});

test('round 2: triage --cards - with a list that never ends exits 2 and prints NO digest', async () => {
  const pipe = new PassThrough();
  pipe.write('The dock icon is easy to lose\n');   // and the pipe never ends
  const r = await feedbackRun(['feedback', 'triage', '--cards', '-'], () => cli.readStandardInput(pipe, SHORT_QUIET_MS));
  assert.equal(r.code, 2);
  assert.equal(r.out, '', 'a digest from part of a card list was printed');
  assert.match(r.err, /^Nothing was triaged: /);
});

test('round 2: the feedback usage states both stdin limits, with the numbers the code uses', () => {
  assert.ok(cli.USAGE.feedback.includes('stops for ' + (cli.STDIN_QUIET_LIMIT_MS / 1000) + ' s without ending'), cli.USAGE.feedback);
  assert.ok(cli.USAGE.feedback.includes('up to ' + (cli.CARDS_STDIN_QUIET_LIMIT_MS / 1000) + ' s of silence'), cli.USAGE.feedback);
});

// ── one derivation: the routes are install/kosmos's routes ──────────────────

test('every route this sends is one install/kosmos sends', () => {
  const bash = fs.readFileSync(path.join(__dirname, 'install', 'kosmos'), 'utf8');
  for (const route of ['/api/msg', '/api/reply', '/api/post', '/api/react', '/api/report', '/api/whoami', '/api/tasks?project=', '/room?as=text', '/tasks', '/close', '/message', '/room/reopen']) {
    assert.ok(bash.includes(route), 'install/kosmos no longer uses ' + route + '; the Windows CLI is speaking a route the board may have dropped');
  }
});

// ── the real hook, and a real board ─────────────────────────────────────────

test('the default wiring finds the engine and its hook in a source checkout', () => {
  const dir = cli.engineDir(path.join(__dirname, 'tools', 'windows'));
  assert.ok(fs.existsSync(path.join(dir, 'kosmos-report-hook.js')), 'engineDir did not find the engine from tools/windows');
  const hook = require(path.join(dir, 'kosmos-report-hook.js'));
  assert.equal(hook.agentToken({ KOSMOS_AGENT_TOKEN: 'zz' }), null);
  assert.match(hook.resolveUrl({ KOSMOS_PORT: '17001' }, -1), /:17001$/);
});

test('against a real local server: the request is well-formed on the wire', async () => {
  let seen = null;
  const srv = http.createServer((req, res) => {
    let b = '';
    req.on('data', (d) => { b += d; });
    req.on('end', () => { seen = { url: req.url, headers: req.headers, body: JSON.parse(b) }; res.end(JSON.stringify({ kept: true })); });
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  try {
    const code = await cli.main(['reply', 'over the wire'], {
      env: { KOSMOS_AGENT_TOKEN: AGENT }, hook: hookStub, url: 'http://127.0.0.1:' + srv.address().port, out: () => {}, err: () => {},
    });
    assert.equal(code, 0);
    assert.equal(seen.url, '/api/reply');
    assert.equal(seen.headers['x-kosmos-agent-token'], AGENT);
    assert.equal(seen.body.text, 'over the wire');
  } finally { await new Promise((r) => srv.close(r)); }
});

// ── the arguments kosmos.ps1 hands over in a temp file ─────────────────────

test('argvFrom: kosmos.ps1\'s JSON file is read ONLY behind its flag, exactly, and a bare number becomes text', () => {
  const file = JSON.stringify(['reply', 'line one\nline two', 'She said "go & echo X" ok', '100%PATH%', 3]);
  assert.deepEqual(cli.argvFrom([cli.ARGV_FILE_FLAG, 'f.json'], () => file), ['reply', 'line one\nline two', 'She said "go & echo X" ok', '100%PATH%', '3']);
  assert.deepEqual(cli.argvFrom([cli.ARGV_FILE_FLAG, 'f.json'], () => '\uFEFF' + file)[0], 'reply', 'a BOM broke the read');
  assert.deepEqual(cli.argvFrom(['reply', 'hi'], () => { throw new Error('read a file it was not given'); }), ['reply', 'hi']);
});

test('argvFrom: a PowerShell list or table is REFUSED, never stringified into different words', () => {
  assert.throws(() => cli.argvFrom([cli.ARGV_FILE_FLAG, 'f'], () => JSON.stringify(['msg', 'foo', { a: 1 }])), /list or table, not text/);
  assert.throws(() => cli.argvFrom([cli.ARGV_FILE_FLAG, 'f'], () => JSON.stringify(['msg', 'foo', ['a', 'b']])), /list or table/);
  assert.throws(() => cli.argvFrom([cli.ARGV_FILE_FLAG, 'f'], () => 'not json'), /could not read the arguments/);
});

test('main reads kosmos.ps1\'s file, and refuses a mangled argument with exit 2 before sending anything', async () => {
  const calls = [];
  const ok = await cli.main([cli.ARGV_FILE_FLAG, 'x'], { env: { KOSMOS_AGENT_TOKEN: AGENT }, hook: hookStub, out: () => {}, err: () => {}, readFile: () => JSON.stringify(['reply', 'two\nlines']), fetch: async (u, init) => { calls.push(JSON.parse(init.body)); return { status: 200, text: async () => '{"kept":true}' }; } });
  assert.equal(ok, 0);
  assert.equal(calls[0].text, 'two\nlines', 'the multi-line answer was cut, which is the defect the .ps1 shim exists to end');
  const errs = [];
  const bad = await cli.main([cli.ARGV_FILE_FLAG, 'x'], { env: {}, hook: hookStub, out: () => {}, err: (s) => errs.push(s), readFile: () => JSON.stringify(['reply', { a: 1 }]), fetch: async () => { throw new Error('sent a mangled message'); } });
  assert.equal(bad, 2);
  assert.match(errs.join(' '), /Put that part in quotes/);
});

test('#3878: Windows feedback pull prints the shared summary through the engine seam, could-not-be-read line included', async () => {
  const realFp = require('./engine/feedbackpull');
  const engine = { feedbackpull: {
    pull: async () => ({ ok: true, written: 1, skipped: 2, unreadable: 2, lastGetError: 'blob GET HTTP 403', total: 3, dir: 'C:/fb' }),
    summaryLines: realFp.summaryLines,
    nextLine: realFp.nextLine,
  } };
  const out = []; const err = [];
  const code = await cli.main(['feedback', 'pull'], { env: {}, hook: hookStub, engine, out: (s) => out.push(s), err: (s) => err.push(s),
    fetch: async () => { throw new Error('feedback reached the network'); } });
  assert.equal(code, 0, err.join('\n'));
  assert.deepEqual(out.slice(0, 2), ['pulled 1 report(s) (2 skipped) to C:/fb', '2 reports could not be read (last error: blob GET HTTP 403)']);
});

test('#3878: a Windows feedback pull whose engine module cannot load says so plainly', async () => {
  const out = []; const err = [];
  const engine = new Proxy({}, { get: (t, name) => { if (name === 'feedbackpull') throw new Error('Cannot find module /x/engine/feedbackpull.js'); return undefined; } });
  const code = await cli.main(['feedback', 'pull'], { env: {}, hook: hookStub, engine, out: (s) => out.push(s), err: (s) => err.push(s),
    fetch: async () => { throw new Error('feedback reached the network'); } });
  assert.equal(code, 1);
  assert.equal(err.join('\n'), 'could not pull the collected feedback');
});

test('#6849: task built --file and kosmos fingerprint give a PDF the fingerprint without its own dates', async () => {
  const fileprint = require('./engine/fileprint');
  const fix = path.join(__dirname, 'test-support', 'fileprint-6849');
  const a = path.join(fix, 'chrome-a.pdf'), b = path.join(fix, 'chrome-b.pdf');
  const want = fileprint.fingerprint(a);
  const plain = (p) => 'sha256:' + require('node:crypto').createHash('sha256').update(fs.readFileSync(p)).digest('hex');
  assert.ok(want !== plain(a) && plain(a) !== plain(b), 'CONTROL: the fixtures no longer drift, so this test cannot tell the two apart');
  const ok = await run(['task', 'built', 'proj/1', '4', 'delivered', '--file', b], () => ({ body: { task: { number: 4 }, changed: true } }));
  assert.equal(ok.code, 0, ok.err);
  assert.equal(ok.calls[0].body.fingerprint, want, 'the second render was sent another fingerprint than the first');
  const printed = await run(['fingerprint', a]);
  assert.equal(printed.code, 0, printed.err);
  assert.equal(printed.out, want);
  assert.equal(printed.calls.length, 0, 'fingerprint reached the board');
  const bare = await run(['fingerprint']);
  assert.equal(bare.code, 2);
  assert.match(bare.err, /Usage: kosmos fingerprint <file>/);
  const missing = await run(['fingerprint', path.join(fix, 'nope.pdf')]);
  assert.equal(missing.code, 2);
  assert.match(missing.err, /missing \(no such file\)/);
  // #7213, as the Mac: an approval's plain sha256 is compared with the plain bytes, and the answer names the kind.
  assert.match(want, /^pdf-normalized:/, 'a PDF fingerprint must not be labelled sha256:');
  const same = await run(['fingerprint', a, plain(a).slice('sha256:'.length)]);
  assert.equal(same.code, 0, same.err);
  assert.match(same.out, /matches the plain sha256/);
  const diff = await run(['fingerprint', b, plain(a)]);
  assert.equal(diff.code, 1, diff.err);
  assert.match(diff.out, /differs from the plain sha256/);
  const kind = await run(['fingerprint', b, want]);
  assert.equal(kind.code, 0, kind.err);
  assert.match(kind.out, /matches the PDF fingerprint/);
  assert.equal((await run(['fingerprint', a, plain(a), 'extra'])).code, 2);
});

test('#7788 Windows task hold --for-you: a board that ignores it (older) holds it, says it is not on the list, and exits 1', async () => {
  const a = await run(['task', 'hold', 'p1', '3', '--for-you'], () => ({ body: { task: { number: 3, onHold: true } } }));
  assert.equal(a.code, 1, a.err);
  assert.match(a.out, /older than --for-you, so it is on hold but not on the list/);
  assert.doesNotMatch(a.out, /It is on the list of what is waiting on your person/, 'claimed a mark the board did not record');
  const ok = await run(['task', 'hold', 'p1', '3', '--for-you'], () => ({ body: { task: { number: 3, onHold: true, onHoldForPerson: true } } }));
  assert.equal(ok.code, 0, 'CONTROL: a board that records the mark exits 0');
  assert.match(ok.out, /It is on the list of what is waiting on your person/);
});

test('#7788 review 2 Windows: --for-you as the value of --because is the reason, not the switch', async () => {
  const a = await run(['task', 'hold', 'p1', '3', '--because', '--for-you'], () => ({ body: { task: { number: 3, onHold: true } } }));
  assert.equal(a.code, 0, a.err);
  assert.deepEqual(a.calls[0].body, { onHold: true, because: '--for-you' });
  const b = await run(['task', 'hold', 'p1', '3', '--because', 'legal', '--for-you'], () => ({ body: { task: { number: 3, onHold: true, onHoldForPerson: true } } }));
  assert.deepEqual(b.calls[0].body, { onHold: true, because: 'legal', forPerson: true }, 'CONTROL: the switch after a reason');
});

test('#7797 review 1 Windows: --not-for-you says the task stays on hold, never that it put it on hold; a refusal exits 1', async () => {
  const a = await run(['task', 'hold', 'p1', '3', '--not-for-you'], () => ({ body: { task: { number: 3, onHold: true }, forPersonCleared: true } }));
  assert.equal(a.code, 0, a.err);
  assert.match(a.out, /Task 3 on p1 stays on hold\./);
  assert.doesNotMatch(a.out, /Put task 3/);
  const b = await run(['task', 'hold', 'p1', '3', '--not-for-you'], () => ({ body: { task: { number: 3, onHold: true }, forPersonCleared: false } }));
  assert.match(b.out, /stays on hold as it was\. It was not on the list/);
  assert.doesNotMatch(b.out, /no longer on the list/);
  const c = await run(['task', 'hold', 'p1', '3', '--not-for-you'], () => ({ status: 409, body: { error: 'this task is not on hold, so there is no mark to take off' } }));
  assert.equal(c.code, 1);
  assert.match(c.err, /not on hold, so there is no mark to take off/);
  const d = await run(['task', 'hold', 'p1', '3'], () => ({ body: { task: { number: 3, onHold: true } } }));
  assert.match(d.out, /Put task 3 on p1 on hold/, 'CONTROL: an ordinary hold');
});

test('#7797 Windows task hold --not-for-you sends forPerson false and says it left the list; both refused; an older board exits 1', async () => {
  const a = await run(['task', 'hold', 'p1', '3', '--not-for-you'], () => ({ body: { task: { number: 3, onHold: true }, forPersonCleared: true } }));
  assert.equal(a.code, 0, a.err);
  assert.deepEqual(a.calls[0].body, { onHold: true, forPerson: false });
  assert.match(a.out, /no longer on the list of what is waiting on your person/);
  // Review 4, as the Mac test: a board that does not say whether the mark came off.
  const unsaid = await run(['task', 'hold', 'p1', '3', '--not-for-you'], () => ({ body: { task: { number: 3, onHold: true } } }));
  assert.equal(unsaid.code, 0, unsaid.err);
  assert.match(unsaid.out, /It is not on the list of what is waiting on your person\./);
  assert.doesNotMatch(unsaid.out, /no longer on the list/);
  const both = await run(['task', 'hold', 'p1', '3', '--for-you', '--not-for-you']);
  assert.equal(both.code, 2);
  const old = await run(['task', 'hold', 'p1', '3', '--not-for-you'], () => ({ body: { task: { number: 3, onHold: true, onHoldForPerson: true } } }));
  assert.equal(old.code, 1);
  assert.match(old.out, /older than --not-for-you, so it still waits on your person/);
});

/* #7886 item 3: the Windows CLI's msg takes --in-reply-to as install/kosmos does. */
test('#7886: Windows msg --in-reply-to sends in_reply_to, before or after --stdin; a missing id refuses', async () => {
  const placed = () => ({ body: { delivery: { state: 'placed' } } });
  const plain = await run(['msg', '--in-reply-to', 'm1', 'leo', 'on', 'it'], placed);
  assert.equal(plain.code, 0, plain.err);
  assert.deepEqual(plain.calls[0].body, { to: 'leo', text: 'on it', from_pane: '', in_reply_to: 'm1' });
  const before = await run(['msg', '--in-reply-to', 'm2', '--stdin', 'leo'], placed, undefined, async () => ({ text: 'piped', ended: true }));
  assert.equal(before.code, 0, before.err);
  assert.equal(before.calls[0].body.in_reply_to, 'm2');
  const after = await run(['msg', '--stdin', '--in-reply-to=m3', 'leo'], placed, undefined, async () => ({ text: 'piped', ended: true }));
  assert.equal(after.code, 0, after.err);
  assert.equal(after.calls[0].body.in_reply_to, 'm3');
  const none = await run(['msg', 'leo', 'hello'], placed);
  assert.equal('in_reply_to' in none.calls[0].body, false);
  const bare = await run(['msg', '--in-reply-to', '--stdin', 'leo'], placed, undefined, async () => { throw new Error('stdin read after a refused flag'); });
  assert.equal(bare.code, 2); assert.equal(bare.calls.length, 0);
  assert.match(bare.err, /--in-reply-to needs a message id/);
  const eqFlag = await run(['msg', '--in-reply-to=--stdin', 'leo', 'hi'], placed);
  assert.equal(eqFlag.code, 2); assert.equal(eqFlag.calls.length, 0);
});

/* #7893: the Windows CLI's msg takes --no-reply as install/kosmos does. */
test('#7893: Windows msg --no-reply sends reply_expected:false; without it the field is absent', async () => {
  const placed = () => ({ body: { delivery: { state: 'placed' } } });
  const fyi = await run(['msg', '--no-reply', 'leo', 'deployed'], placed);
  assert.equal(fyi.code, 0, fyi.err);
  assert.deepEqual(fyi.calls[0].body, { to: 'leo', text: 'deployed', from_pane: '', reply_expected: false });
  const mixed = await run(['msg', '--in-reply-to', 'm4', '--stdin', '--no-reply', 'leo'], placed, undefined, async () => ({ text: 'thanks', ended: true }));
  assert.equal(mixed.code, 0, mixed.err);
  assert.equal(mixed.calls[0].body.reply_expected, false);
  assert.equal(mixed.calls[0].body.in_reply_to, 'm4');
  const plain = await run(['msg', 'leo', 'a question'], placed);
  assert.equal('reply_expected' in plain.calls[0].body, false);
});

/* #7893 round 3, as install/kosmos. */
test('#7893: Windows msg tells a leading flag typed after the agent where it goes, and sends nothing', async () => {
  const placed = () => ({ body: { delivery: { state: 'placed' } } });
  for (const args of [['msg', 'leo', 'deployed', '--no-reply'], ['msg', 'leo', '--in-reply-to', 'm4', 'ok'], ['msg', 'leo', '--in-reply-to=m4', 'ok']]) {
    const r = await run(args, placed);
    assert.equal(r.code, 2, args.join(' '));
    assert.equal(r.calls.length, 0);
    assert.match(r.err, /^--(no-reply|in-reply-to) must come before the agent name: kosmos msg \[--no-reply\]/, args.join(' ') + ': ' + r.err);
  }
  const piped = await run(['msg', '--stdin', 'leo', '--no-reply'], placed, undefined, async () => ({ text: 'x', ended: true }));
  assert.equal(piped.code, 2); assert.equal(piped.calls.length, 0);
  assert.match(piped.err, /--no-reply must come before the agent name/);
  assert.doesNotMatch(piped.err, /put -- before it/, 'with --stdin the words after the agent are never text, so no -- tip');
  const lateBoth = await run(['msg', 'leo', 'hi', '--no-reply', '--stdin'], placed);
  assert.equal(lateBoth.code, 2); assert.equal(lateBoth.calls.length, 0);
  assert.match(lateBoth.err, /--no-reply must come before the agent name/, 'the same sentence as install/kosmos');
  assert.doesNotMatch(lateBoth.err, /put -- before it/, 'a late --stdin too: the tip would only lead to the --stdin refusal');
  // Round 4: after the #4889 -- escape the words are the message, and are sent as written.
  const escaped = await run(['msg', 'leo', '--', '--in-reply-to', 'm4', 'answers', 'it'], placed);
  assert.equal(escaped.code, 0, escaped.err);
  assert.deepEqual(escaped.calls[0].body, { to: 'leo', text: '--in-reply-to m4 answers it', from_pane: '' });
  // Round 4 NIT: an option in the agent's place is refused as an option first, as install/kosmos does.
  const bogus = await run(['msg', '--bogus', '--no-reply', 'hi'], placed);
  assert.equal(bogus.code, 2);
  assert.doesNotMatch(bogus.err, /must come before the agent name/);
  assert.match(bogus.err, /--bogus is not an option/);
});

// kosmos#8769 item 4, as install/kosmos cmd_room: a busy board's room read shows the last copy held, with its age.
test('kosmos#8769 item 4: room on a busy board shows the kept copy (exit 1); none kept refuses; a filtered read keeps none', async () => {
  const home = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'kosmos-win-roombusy-8769-'));
  try {
    fs.mkdirSync(path.join(home, 'app'));   // an installed layout: copies are kept only there
    const env = { KOSMOS_AGENT_TOKEN: AGENT, KOSMOS_HOME: home };
    const busy = () => { const e = new Error('timed out'); e.name = 'TimeoutError'; throw e; };
    const none = await run(['room', 'proj-1'], busy, env);
    assert.equal(none.code, 1);
    assert.match(none.err, /no earlier copy of this room to show/);
    assert.doesNotMatch(none.out + none.err, /NOT the room now/);
    const good = await run(['room', 'proj-1'], () => ({ body: 'm1 leo: first look\n' }), env);
    assert.equal(good.code, 0, good.err);
    const dir = path.join(home, 'state', 'room-copies');
    assert.equal(fs.readdirSync(dir).filter((f) => f.endsWith('.busy-since')).length, 0, 'a good read ends the failing spell');
    const held = await run(['room', 'proj-1'], busy, env);
    assert.equal(held.code, 1);
    assert.match(held.err, /this is NOT the room now: it is the last copy this computer read, 0 minute\(s\) ago/);
    assert.match(held.err, /has not answered a read of this room here since \d\d:\d\d/);
    assert.match(held.err, /first look/);
    assert.ok(held.err.indexOf('NOT the room now') < held.err.indexOf('first look'), 'warning first, on the same stream as the copy');
    assert.equal(held.out, '', 'Baron\'s #8776 follow-up 2: nothing on stdout, so a script reading only stdout cannot take the copy for the room');
    assert.equal(fs.readdirSync(dir).filter((f) => f.endsWith('.busy-since')).length, 1, 'presence first: the busy read left its mark');
    const other = await run(['room', 'proj-1'], busy, { KOSMOS_AGENT_TOKEN: 'feedbeef', KOSMOS_HOME: home });
    assert.doesNotMatch(other.out + other.err, /first look/, 'another reader is not shown this reader\'s copy');
    const copies = fs.readdirSync(dir).filter((f) => f.endsWith('.txt'));
    assert.equal(copies.length, 1);
    assert.ok(!fs.readFileSync(path.join(dir, copies[0]), 'utf8').includes(AGENT), 'no token kept');
    /* The 30-minute rule, as the Mac's: an old last failure starts a new spell; a recent one keeps it (control). */
    for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.busy-since'))) fs.rmSync(path.join(dir, f));   // the other reader's too
    await run(['room', 'proj-1'], busy, env);   // this reader's mark only
    const mark = path.join(dir, fs.readdirSync(dir).find((f) => f.endsWith('.busy-since')));
    const old = Math.floor(Date.now() / 1000) - 7200;
    fs.writeFileSync(mark, old + ' ' + (old + 60));
    await run(['room', 'proj-1'], busy, env);
    assert.ok(Number(fs.readFileSync(mark, 'utf8').split(' ')[0]) > old + 3600, 'an old spell is not carried on');
    fs.writeFileSync(mark, (old + 7000) + ' ' + Math.floor(Date.now() / 1000));
    await run(['room', 'proj-1'], busy, env);
    assert.equal(Number(fs.readFileSync(mark, 'utf8').split(' ')[0]), old + 7000, 'CONTROL: a recent last failure keeps the spell');
    /* The age in hours, and the 7-day prune on the next good read. */
    const copyFile = path.join(dir, copies[0]);
    const threeH = (Date.now() - 3 * 3600000) / 1000; fs.utimesSync(copyFile, threeH, threeH);
    assert.match((await run(['room', 'proj-1'], busy, env)).err, /last copy this computer read, 3 hour\(s\) ago/);
    const stale = path.join(dir, 'stale-from-a-deleted-room.txt'); fs.writeFileSync(stale, 'x');
    const eightD = (Date.now() - 7.5 * 86400000) / 1000; fs.utimesSync(stale, eightD, eightD);   // 7.5 days, as the Mac test
    await run(['room', 'proj-1'], () => ({ body: 'm1 leo: fresh\n' }), env);
    assert.ok(!fs.existsSync(stale), 'a copy not refreshed for 7 days is pruned');
    assert.ok(fs.existsSync(copyFile), 'CONTROL: the fresh copy stays');
    const filtered = await run(['room', 'proj-1', '-n', '5'], busy, env);
    assert.equal(filtered.code, 1);
    assert.doesNotMatch(filtered.out + filtered.err, /NOT the room now|first look/, 'a filtered read is not answered with the plain copy');
    /* Baron's #8776 follow-up 3: a 5xx keeps the copy (control); a 403 drops it, so a later busy read shows none. */
    await run(['room', 'proj-1'], () => ({ status: 503, body: { error: 'busy' } }), env);
    assert.ok(fs.existsSync(copyFile), 'CONTROL: a 5xx is the board, not the reader: the copy stays');
    for (const status of [403, 401, 404]) {
      await run(['room', 'proj-1'], () => ({ body: 'm1 leo: kept again\n' }), env);
      assert.ok(fs.existsSync(copyFile), 'presence first: a copy is held before the refusal');
      const refused = await run(['room', 'proj-1', '-n', '5'], () => ({ status, body: { error: 'not allowed' } }), env);
      assert.equal(refused.code, 1);
      assert.ok(!fs.existsSync(copyFile), status + ' (a filtered read too) drops the kept copy');
      const after = await run(['room', 'proj-1'], busy, env);
      assert.doesNotMatch(after.out + after.err, /kept again|NOT the room now/, status + ': a later busy read shows no copy');
    }
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});

test('kosmos#9803 item 2: post --stdin <project> --in-reply-to <id> binds (as install/kosmos); a late flag beside a word does not', async () => {
  const placed = () => ({ body: { delivery: { state: 'placed' } } });
  const a = await run(['post', '--stdin', 'proj-1', '--in-reply-to', 'm12'], placed, undefined, async () => ({ text: 'the answer', ended: true }));
  assert.equal(a.code, 0, a.err);
  assert.equal(a.calls[0].body.in_reply_to, 'm12');
  assert.equal(a.calls[0].body.text, 'the answer');
  const b = await run(['post', 'proj-1', '--stdin', '--no-reply', '--in-reply-to=m13'], placed, undefined, async () => ({ text: 'second', ended: true }));
  assert.equal(b.code, 0, b.err);
  assert.equal(b.calls[0].body.in_reply_to, 'm13');
  assert.equal(b.calls[0].body.reply_expected, false);
  const mixed = await run(['post', '--stdin', 'proj-1', '--in-reply-to', 'm12', 'extra'], placed, undefined, async () => ({ text: 'x', ended: true }));
  assert.equal(mixed.code, 2, 'CONTROL: a word beside the late flag is refused as before');
  assert.equal(mixed.calls.length, 0);
});

test('kosmos#9803 item 3: triage --cards - with an empty pipe that ends says so plainly and prints no digest (as install/kosmos)', async () => {
  for (const text of ['', '\n  \n']) {
    const pipe = new PassThrough();
    pipe.end(text);
    const r = await feedbackRun(['feedback', 'triage', '--cards', '-'], () => cli.readStandardInput(pipe, SHORT_QUIET_MS * 3), { feedback: { reportsForTriage: () => ({ ok: true, reports: [], notes: [] }) } });
    assert.equal(r.code, 2, JSON.stringify(text));
    assert.equal(r.out, '');
    assert.match(r.err, /^Nothing was triaged: the card list piped in was empty, so every item would show as new\. Leave out --cards, or pass the titles in a file: --cards <file>/);
  }
});

test('kosmos#9803 review 1: triage with an empty cards FILE is refused plainly (as install/kosmos)', async () => {
  const f = path.join(fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'cards-9803-')), 'cards.txt');
  fs.writeFileSync(f, '  \n');
  const r = await feedbackRun(['feedback', 'triage', '--cards', f], () => ({ text: '', ended: true }), { feedback: { reportsForTriage: () => ({ ok: true, reports: [], notes: [] }) } });
  assert.equal(r.code, 2);
  assert.equal(r.out, '');
  assert.match(r.err, /^Nothing was triaged: the cards file .* is empty, so every item would show as new/);
});

// kosmos#10592: `kosmos task review`, as install/kosmos: one POST with the outcome, the note (the other words), each
// option once, a file's fingerprint; refused before anything is sent when the words are wrong.
test('kosmos#10592 Windows task review sends the outcome, note, scope, version and a file fingerprint, and says the task is unchanged', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-review10592-'));
  const file = path.join(dir, 'report.txt');
  fs.writeFileSync(file, 'hello\n');
  const r = await run(['task', 'review', 'p1', '3', 'changes', 'the', 'totals are off', '--scope', 'the export step', '--version', 'abc1234', '--file', file],
    () => ({ body: { ok: true, number: 3, outcome: 'changes', state: 'built' } }));
  assert.equal(r.code, 0, r.err);
  assert.equal(r.calls.length, 1);
  assert.equal(r.calls[0].route, '/api/project/p1/task/3/review');
  assert.deepEqual(r.calls[0].body, { outcome: 'changes', from_pane: '', note: 'the totals are off', scope: 'the export step', version: 'abc1234',
    fingerprint: 'sha256:5891b5b522d5df086d0ff0b110fbd9d21bb4fc7163af34d08286a2e846f6be03' });
  assert.match(r.out, /Recorded your review of task 3 on p1: changes asked\. The task is as it was: your review did not mark it built or change its checks/);
  assert.match(r.out, /Kosmos told nobody\. To tell whoever holds it, run: kosmos task message p1 3/);
  const bare = await run(['task', 'review', 'p1', '3', 'approved'], () => ({ body: { ok: true, number: 3 } }));
  assert.equal(bare.code, 0, bare.err);
  assert.deepEqual(bare.calls[0].body, { outcome: 'approved', from_pane: '' }, 'CONTROL: no option, no field');
  const dashed = await run(['task', 'review', 'p1', '3', 'finding', '--', '--scope', 'is a word here'], () => ({ body: { ok: true, number: 3 } }));
  assert.deepEqual(dashed.calls[0].body, { outcome: 'finding', from_pane: '', note: '--scope is a word here' }, 'after --, an option is words');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('kosmos#10592 Windows task review refuses wrong words before sending, and says the board\'s refusal', async () => {
  for (const [argv, want] of [
    [['task', 'review', 'p1', '3'], /^Usage: kosmos task review/],
    [['task', 'review', 'p1', 'x', 'approved'], /task number must be a number/],
    [['task', 'review', 'p1', '3', 'ok'], /Say approved, changes or finding/],
    [['task', 'review', 'p1', '3', 'approved', '--scope'], /--scope needs what you reviewed/],
    [['task', 'review', 'p1', '3', 'approved', '--scope', 'a', '--scope', 'b'], /Say --scope once/],
    [['task', 'review', 'p1', '3', 'approved', '--scope', '--version'], /--scope needs a value, and --version is an option/],
    [['task', 'review', 'p1', '3', 'approved', '--bogus'], /--bogus is not an option of kosmos task review/],
    [['task', 'review', 'p1', '3', 'approved', '--file', path.join(os.tmpdir(), 'no-such-10592')], /cannot find that file/],
  ]) {
    const r = await run(argv, () => { throw new Error('nothing should be sent'); });
    assert.equal(r.code, 2, argv.join(' ') + ': ' + r.err);
    assert.equal(r.calls.length, 0, argv.join(' '));
    assert.match(r.err, want, argv.join(' '));
  }
  const refused = await run(['task', 'review', 'p1', '3', 'approved'], () => ({ status: 403, body: { error: 'that agent is not on this project, so it cannot review its tasks.' } }));
  assert.equal(refused.code, 1);
  assert.match(refused.err, /^Kosmos did not record that review: that agent is not on this project, so it cannot review its tasks\.$/m);
});

test('kosmos#10592 Windows task review reads a relative --file from the CLI\'s folder, as task built does', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-review10592-rel-'));
  fs.writeFileSync(path.join(dir, 'report.txt'), 'hello\n');
  const r = await run(['task', 'review', 'p1', '3', 'approved', '--file', 'report.txt'], () => ({ body: { ok: true, number: 3 } }), undefined, undefined, () => dir);
  assert.equal(r.code, 0, r.err);
  assert.equal(r.calls[0].body.fingerprint, 'sha256:5891b5b522d5df086d0ff0b110fbd9d21bb4fc7163af34d08286a2e846f6be03');
  const other = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-review10592-none-'));
  const missing = await run(['task', 'review', 'p1', '3', 'approved', '--file', 'report.txt'], () => { throw new Error('nothing should be sent'); }, undefined, undefined, () => other);
  assert.equal(missing.code, 2, 'CONTROL: from a folder without it, the same name is not found');
  fs.rmSync(dir, { recursive: true, force: true });
  fs.rmSync(other, { recursive: true, force: true });
});

test('#11745: task built --file and task review --file of a path Git Bash stripped of its backslashes say so; others do not', async () => {
  const HINT = /The path has no folder separators: in Git Bash a backslash is removed before kosmos sees it, so write the path with forward slashes \(C:\/Users\/\.\.\.\) or in single quotes\./;
  const mangled = 'C:Usersmenosuchfile11745.txt';
  const built = await run(['task', 'built', 'proj/1', '4', 'merged', '--file', mangled]);
  assert.equal(built.code, 2, built.err);
  assert.match(built.err, /cannot read that file: C:Usersmenosuchfile11745\.txt\. Name the delivered file\. /);
  assert.match(built.err, HINT);
  assert.equal(built.calls.length, 0);
  const review = await run(['task', 'review', 'p1', '3', 'approved', '--file', mangled], () => { throw new Error('nothing should be sent'); });
  assert.equal(review.code, 2, review.err);
  assert.match(review.err, /cannot find that file: C:Usersmenosuchfile11745\.txt\. Name the file you reviewed\. /);
  assert.match(review.err, HINT);
  assert.equal(review.calls.length, 0);
  // Controls: a missing file that is not that shape keeps today's words, with no hint.
  const missing = path.join(os.tmpdir(), 'no-such-11745');
  const b2 = await run(['task', 'built', 'proj/1', '4', 'merged', '--file', missing]);
  assert.equal(b2.code, 2, b2.err);
  assert.match(b2.err, /cannot read that file/);
  assert.doesNotMatch(b2.err, /no folder separators/);
  const r2 = await run(['task', 'review', 'p1', '3', 'approved', '--file', missing], () => { throw new Error('nothing should be sent'); });
  assert.equal(r2.code, 2, r2.err);
  assert.match(r2.err, /cannot find that file/);
  assert.doesNotMatch(r2.err, /no folder separators/);
});

test('#11745: kosmos fingerprint and agent instructions-add --from of a path Git Bash stripped of its backslashes say so; others do not', async () => {
  const HINT = /The path has no folder separators: in Git Bash a backslash is removed before kosmos sees it/;
  const fp = await run(['fingerprint', 'C:Usersmenosuch11745.pdf']);
  assert.equal(fp.code, 2, fp.err);
  assert.match(fp.err, HINT);
  const fp2 = await run(['fingerprint', 'C:Usersmenosuch11745.pdf', 'sha256:' + 'a'.repeat(64)]);
  assert.equal(fp2.code, 2, fp2.err);
  assert.match(fp2.err, HINT);
  const ia = await run(['agent', 'instructions-add', 'Some Agent', '--from', 'C:Usersmenosuch11745.md'], () => { throw new Error('nothing should be sent'); });
  assert.equal(ia.code, 2, ia.err);
  assert.match(ia.err, /We could not read C:Usersmenosuch11745\.md\. Write the addition to a file first\. /);
  assert.match(ia.err, HINT);
  assert.match(fp.err, /^C:Usersmenosuch11745\.pdf: missing \(no such file\)\. The path has no folder separators/m, 'the hint follows a full stop');
  // A mangled first path with a malformed value: the value is what is wrong, so no hint.
  const badHash = await run(['fingerprint', 'C:Usersmenosuch11745.pdf', 'notahash']);
  assert.equal(badHash.code, 2, badHash.err);
  assert.match(badHash.err, /not a sha256 or a fingerprint/);
  assert.doesNotMatch(badHash.err, /no folder separators/);
  // Controls: the same refusals for a missing path of another shape carry no hint, and keep today's exact words.
  const missing = path.join(os.tmpdir(), 'no-such-11745.md');
  const fpc = await run(['fingerprint', missing]);
  assert.equal(fpc.code, 2, fpc.err);
  assert.equal(fpc.err.trim(), missing + ': missing (no such file)');
  const iac = await run(['agent', 'instructions-add', 'Some Agent', '--from', missing], () => { throw new Error('nothing should be sent'); });
  assert.equal(iac.code, 2, iac.err);
  assert.match(iac.err, /We could not read/);
  assert.doesNotMatch(iac.err, /no folder separators/);
});

test('#11745: triage --cards of a missing path Git Bash stripped of its backslashes says so; another missing path keeps today\'s exact words', async () => {
  const hooks = { feedback: { reportsForTriage: () => ({ ok: true, reports: [], notes: [] }) } };
  const r = await feedbackRun(['feedback', 'triage', '--cards', 'C:Usersmenosuch11745cards.txt'], () => ({ text: '', ended: true }), hooks);
  assert.equal(r.code, 2, r.err);
  assert.match(r.err, /could not read cards file: C:Usersmenosuch11745cards\.txt\. The path has no folder separators: in Git Bash/);
  const missing = path.join(os.tmpdir(), 'no-such-11745-cards.txt');
  const c = await feedbackRun(['feedback', 'triage', '--cards', missing], () => ({ text: '', ended: true }), hooks);
  assert.equal(c.code, 2, c.err);
  assert.equal(c.err.trim(), 'could not read cards file: ' + missing);
});
