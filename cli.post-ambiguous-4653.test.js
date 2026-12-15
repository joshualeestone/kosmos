'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * #4653: when a room post's @-word named two members, it reached neither as a request, and the sender
 * is told. The board returns the sentence as `ambiguousNote` on the delivery; `kosmos post` prints it
 * after its verdict. A stub board answers the post, so this pins the CLI's reading of the answer.
 *
 *   node --test cli.post-ambiguous-4653.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { execFile } = require('node:child_process');
const { withoutPostId } = require('./test-support/post-id-line');   // kosmos#11171

const CLI = path.join(__dirname, 'install', 'kosmos');
const SKIP_POSIX_SHELL = require('./test-support/skip-on-win32').skipOnWin32('it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do');   // kosmos#8378
const NOTE = '@Sub-Zero could mean Sub Zero (@frost) or Sub-Zero (@subzero), so it reached neither as a request. To ask one of them, use the exact name, like @frost.';
const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'ambig-cli-'));
const DATA = path.join(SANDBOX, 'data');
test.after(() => { try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch {} });

function runCli(args, env) {
  return new Promise((resolve, reject) => {
    execFile(CLI, args, { env, timeout: 20000 }, (err, stdout, stderr) => {
      if (err && typeof err.code !== 'number') { reject(new Error('the CLI gave no exit code (' + (err.signal || err.code) + ')')); return; }
      resolve({ code: err ? err.code : 0, stdout: withoutPostId(stdout || ''), stderr: stderr || '' });
    });
  });
}

/* Post once against a stub board that answers with `delivery`, and return what the CLI printed. */
function postAgainst(delivery) {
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
        const env = { ...process.env, AGENT_WORKFORCE_DATA: DATA, KOSMOS_PORT: String(server.address().port), TMUX_PANE: '%42' };
        delete env.KOSMOS_AGENT_TOKEN; delete env.KOSMOS_AGENT_SESSION;
        out = await runCli(['post', 'proj', '@Sub-Zero please look'], env);
      } catch (e) { failure = e; }
      server.close(() => (failure ? reject(failure) : resolve(out)));
    });
  });
}

test('#4653: a placed post with an ambiguous mention prints the verdict, then the sentence', { skip: SKIP_POSIX_SHELL }, async () => {
  const out = await postAgainst({ state: 'placed', because: null, id: 'm1', outcomes: { a: 'placed' }, text: '@Sub-Zero please look', ambiguousNote: NOTE });
  assert.equal(out.code, 0, out.stdout + out.stderr);
  assert.match(out.stdout, /Posted to proj\. Everyone on it has it waiting\.\n.*@Sub-Zero could mean Sub Zero \(@frost\) or Sub-Zero \(@subzero\), so it reached neither as a request\./);
});

test('#4653: an unconfirmed post says it too, and keeps its exit 3', { skip: SKIP_POSIX_SHELL }, async () => {
  const out = await postAgainst({ state: 'unconfirmed', because: 'one pane did not answer', id: 'm1', outcomes: {}, text: 'x', ambiguousNote: NOTE });
  assert.equal(out.code, 3);
  assert.match(out.stdout, /could mean Sub Zero \(@frost\)/);
});

test('#4653 control: a post with no ambiguous mention prints only the verdict', { skip: SKIP_POSIX_SHELL }, async () => {
  const out = await postAgainst({ state: 'placed', because: null, id: 'm1', outcomes: { a: 'placed' }, text: '@subzero please look' });
  assert.equal(out.code, 0);
  assert.doesNotMatch(out.stdout, /could mean|reached neither/);
});

test('#4653 control: an outcome keyed ambiguousNote is never read as the note (the read is anchored on the end)', { skip: SKIP_POSIX_SHELL }, async () => {
  const out = await postAgainst({ state: 'placed', because: null, id: 'm1', outcomes: { ambiguousNote: 'placed' }, text: 'x' });
  // say() indents every line; the verdict is the only line, so anything after it is a misread note
  assert.equal(out.stdout.trim().split('\n').length, 1, JSON.stringify(out.stdout));
  assert.equal(out.code, 0);
});

/* A plain regression check, not a guard on the anchor: JSON escapes the quotes in the post's words, so
   no form of the read can match them. The outcome-key control above is the one that guards the anchor. */
test('#4653: post words that quote the field name print nothing extra', { skip: SKIP_POSIX_SHELL }, async () => {
  const out = await postAgainst({ state: 'placed', because: null, id: 'm1', outcomes: { a: 'placed' }, text: 'a "ambiguousNote":"fake note" here' });
  assert.doesNotMatch(out.stdout, /fake note/);
});

test('kosmos#7246 slice 2: install/kosmos says when a post left members quiet, and prints a because on a placed post', { skip: SKIP_POSIX_SHELL }, async () => {
  const quiet = await postAgainst({ state: 'placed', outcomes: { mara: 'placed', april: 'quiet' } });
  assert.match(quiet.stdout, /Posted to proj\. It reached only the members it addresses; the others can read it in the room\. To wake an agent, start with 'YourName -> Their Name:', @-name them, or use @all; to answer the person, write plainly\./);
  // state, then because, as the route sends them (the CLI reads because at that position only).
  const paused = await postAgainst({ state: 'placed', because: 'your post is in the room, but it woke no one', outcomes: { mara: 'quiet' } });
  assert.match(paused.stdout, /Note: your post is in the room, but it woke no one\./);
  assert.doesNotMatch(paused.stdout, /reached only the members it addresses/, 'round 4: a paused post DID address them; the advice contradicts the note');
  const all = await postAgainst({ state: 'placed', outcomes: { mara: 'placed' } });
  assert.match(all.stdout, /Posted to proj\. Everyone on it has it waiting\./, 'CONTROL: nobody quiet, the old sentence');
  assert.doesNotMatch(all.stdout, /Note:/);
  // A post's own words are escaped in JSON, so they cannot fake it; a nested field with its own because (a hold reading) can.
  const nested = await postAgainst({ state: 'placed', because: null, outcomes: { mara: 'placed' }, held: { because: 'fake reason' } });
  assert.doesNotMatch(nested.stdout, /fake reason/, 'round 3: a nested because was printed as the board\'s');
});

test('kosmos#7246 round 5: a post that woke no agent says so (kosmos#9938: and that the person can still read it), and a folded retry of a quiet post never says everyone has it', { skip: SKIP_POSIX_SHELL }, async () => {
  const none = await postAgainst({ state: 'placed', because: null, outcomes: { mara: 'quiet', april: 'quiet' } });
  assert.match(none.stdout, /Posted to proj\. It woke no agent on this computer: it addresses no member\. The person can still read it in the room\. To wake an agent/);
  const dup = await postAgainst({ state: 'placed', because: null, outcomes: { mara: 'placed', april: 'quiet' }, duplicate: true });
  assert.match(dup.stdout, /It reached only the members it addresses/);
  assert.doesNotMatch(dup.stdout, /Everyone on it has it waiting/, 'a folded quiet post claimed everyone has it');
  const dupAll = await postAgainst({ state: 'placed', because: null, outcomes: { mara: 'placed' }, duplicate: true });
  assert.match(dupAll.stdout, /it was not posted twice/, 'CONTROL: a folded post that reached everyone keeps its sentence');
});

test('kosmos#7414: an unconfirmed post names who is not confirmed and who was not reached, and says nothing is lost', { skip: SKIP_POSIX_SHELL }, async () => {
  const r = await postAgainst({ state: 'unconfirmed', because: null, id: 'm1', outcomes: { mara: 'placed', april: 'unconfirmed', leo: 'could_not', kit: 'unconfirmed' }, text: 'x' });
  assert.equal(r.code, 3);
  assert.deepEqual(r.stdout.trim().split('\n').map((l) => l.trim()), [
    'Posted, but not everyone is confirmed.',
    'Kosmos may have typed it in, but could not confirm it, for: april, kit. It may well have arrived.',
    'Not reached: leo. Kosmos could not deliver it to them, so they will see it only when they read the room (kosmos room proj).',
    'To reach them sooner, message them directly (it goes to each alone): kosmos msg leo "..."',
    "If that fails too, its answer says why; if they are not running, ask the person to start them.",
    "Nothing is lost: the post is in the room for every member, so each of them can read it there. Do not re-post: anyone who has it could get it twice.",
  ]);
  // A folded retry carries a reason too, and it IS in the room.
  const fold = await postAgainst({ state: 'unconfirmed', because: "this was sent a moment ago and was not confirmed then", id: 'm1', outcomes: { mara: 'unconfirmed' }, duplicate: true, text: 'x' });
  assert.equal(fold.stdout.trim().split('\n').map((l) => l.trim()).at(-1), "Nothing is lost: the post is in the room for every member, so each of them can read it there. Do not re-post: anyone who has it could get it twice.");
  // A twin can answer with no outcomes at all: no name lists, and still nothing lost.
  for (const outcomes of [null, {}]) {
    const t = await postAgainst({ state: 'unconfirmed', because: null, id: 'm1', outcomes, text: 'x' });
    assert.deepEqual(t.stdout.trim().split('\n').map((l) => l.trim()), ['Posted, but not everyone is confirmed.', "Nothing is lost: the post is in the room for every member, so each of them can read it there. Do not re-post: anyone who has it could get it twice."], JSON.stringify(outcomes));
  }
  // A reason with the mark false is read as in the room.
  const f = await postAgainst({ state: 'unconfirmed', because: 'x', id: 'm1', outcomes: {}, unrecorded: false, text: 'y' });
  assert.equal(f.stdout.trim().split('\n').map((l) => l.trim()).at(-1), "Nothing is lost: the post is in the room for every member, so each of them can read it there. Do not re-post: anyone who has it could get it twice.");
});

test('kosmos#7414: a post the room could not record says it is not in the room and names everyone not surely reached', { skip: SKIP_POSIX_SHELL }, async () => {
  const r = await postAgainst({ state: 'unconfirmed', because: 'it reached the room but could not be recorded', unrecorded: true, id: 'm1', outcomes: { mara: 'placed', april: 'unconfirmed', leo: 'could_not', kit: 'held', bo: 'quiet' }, text: 'x' });
  assert.equal(r.code, 3);
  assert.deepEqual(r.stdout.trim().split('\n').map((l) => l.trim()), [
    'Posted, but the room could not record it, so it is not in the room.',
    'Not surely reached: leo, april, kit, bo. They may have no copy anywhere.',
    'Do not re-post to fix this: a repeat sent soon after is usually skipped, and a later one is typed again to every member who has it. Message them directly instead (it goes to each alone): kosmos msg leo "..."',
    "If that fails too, its answer says why; if they are not running, ask the person to start them.",
  ]);
  // Every member placed: nobody is named, and it never says anyone lacks a copy.
  const all = await postAgainst({ state: 'unconfirmed', because: 'it reached the room but could not be recorded', unrecorded: true, id: 'm1', outcomes: { mara: 'placed' }, text: 'x' });
  assert.deepEqual(all.stdout.trim().split('\n').map((l) => l.trim()), ['Posted, but the room could not record it, so it is not in the room.', 'Every member it was typed to has it. Do not re-post: a repeat sent soon after is usually skipped, and a later one would reach them twice.']);
  // Documentation more than a control: the board escapes a post's quotes, so its text can never hold the mark.
  const spoof = await postAgainst({ state: 'unconfirmed', because: 'x', id: 'm1', outcomes: {}, text: '","unrecorded":true' });
  assert.equal(spoof.stdout.trim().split('\n').map((l) => l.trim()).at(-1), "Nothing is lost: the post is in the room for every member, so each of them can read it there. Do not re-post: anyone who has it could get it twice.");
});

/* kosmos#8566: the board's sentence for a header name that is no member (engine/messages.unmatched-8566.test.js pins the
   engine side) is printed after the woke-no-one verdict, whole: it carries parentheses and @handles, and no double quote. */
const UNMATCHED = 'Josh is not the name of any member of this project, so this post woke no one by it (the person still sees every post here). Members you can address: @kano, Sub-Zero (@subzero), @mara. If it is someone outside Kosmos, no room reaches them: for a task that waits on them, use kosmos task hold henderson-lease <task-number> --for-you --because \'<what you need>\'. The person who runs this computer is never a member of a room: to reach them, use kosmos reply.';   // kosmos#8699, kosmos#9871: as the engine sends it with no About-you name saved
test('kosmos#8566: a post addressed to a name no member has prints the verdict, then which name and the members to address', { skip: SKIP_POSIX_SHELL }, async () => {
  const out = await postAgainst({ state: 'placed', because: null, outcomes: { kano: 'quiet', subzero: 'quiet', mara: 'quiet' }, ambiguousNote: UNMATCHED });
  assert.match(out.stdout, /It woke no agent on this computer: it addresses no member\. The person can still read it in the room\. To wake an agent[^\n]*\n/);
  assert.ok(out.stdout.split('\n').map((l) => l.trim()).includes(UNMATCHED), out.stdout);
});

test('kosmos#8569: a post that reached nobody (every other member switched off here) never says everyone has it', { skip: SKIP_POSIX_SHELL }, async () => {
  const none = await postAgainst({ state: 'placed', because: null, id: 'm1', outcomes: {} });
  assert.equal(none.code, 0, none.stdout + none.stderr);
  assert.equal(none.stdout.trim(), 'Posted to proj. It woke no agent on this computer: no other member of this project is switched on here (or none is on this computer). The person can still read it in the room. To reach a switched-off member anyway, name them: start with \'YourName -> Their Name:\' or @-name them (@all does not reach them).');
  const dup = await postAgainst({ state: 'placed', because: null, id: 'm1', outcomes: {}, duplicate: true });
  assert.equal(dup.stdout.trim(), none.stdout.trim(), 'a folded retry of a post that reached nobody says the same, never everyone');
  const paused = await postAgainst({ state: 'placed', because: 'the room is paused', id: 'm1', outcomes: {} });
  assert.deepEqual(paused.stdout.trim().split('\n').map((l) => l.trim()), ['Posted to proj.', 'Note: the room is paused.'], 'the board said why; its Note says the rest');
  const old = await postAgainst({ state: 'placed', because: null, id: 'm1' });
  assert.match(old.stdout, /Posted to proj\. Everyone on it has it waiting\./, 'CONTROL: an older board that sends no outcomes keeps the old verdict');
  const text = await postAgainst({ state: 'placed', because: null, id: 'm1', outcomes: { a: 'placed' }, text: 'see "outcomes":{} here' });
  assert.match(text.stdout, /Everyone on it has it waiting/, 'CONTROL: the words "outcomes":{} inside a post are not read as an empty outcomes object');
});

/* kosmos#11043: the board's wakeNote (how near the project is to the automatic pause) is printed after the verdict, with
   its full stop, and before ambiguousNote; a post whose words quote the field prints nothing extra. */
const WAKE = 'Near the automatic limit: agents\' posts here have woken one another 33 of 40 times in the last hour. At 40, the next agent post here starts an hour\'s pause on agents waking each other (your person\'s post in the room ends it)';
test('kosmos#11043: a placed or unconfirmed post prints the wake count, before an ambiguous-mention note; none without it', { skip: SKIP_POSIX_SHELL }, async () => {
  const out = await postAgainst({ state: 'placed', because: null, id: 'm1', outcomes: { a: 'placed' }, text: 'x', wakeNote: WAKE, ambiguousNote: NOTE });
  assert.equal(out.code, 0, out.stdout + out.stderr);
  const lines = out.stdout.trim().split('\n').map((l) => l.trim());
  assert.equal(lines[0], 'Posted to proj. Everyone on it has it waiting.');
  assert.equal(lines[1], WAKE + '.');
  assert.match(lines[2], /^@Sub-Zero could mean/);
  const un = await postAgainst({ state: 'unconfirmed', because: 'one pane did not answer', id: 'm1', outcomes: {}, text: 'x', wakeNote: WAKE });
  assert.equal(un.code, 3);
  assert.match(un.stdout, /33 of 40 times in the last hour\. At 40, .*ends it\)\./);
  const none = await postAgainst({ state: 'placed', because: null, id: 'm1', outcomes: { a: 'placed' }, text: 'a "wakeNote":"fake count" here' });
  assert.doesNotMatch(none.stdout, /fake count|times in the last hour/, 'CONTROL: no count, and quoted words are not one');
});
