'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * #6946: the Windows twin of `kosmos claim` (tools/windows/kosmos-cli.js verbClaim), against a scripted board, as
 * tools.windows-kosmos-cli-570.test.js tests the other verbs. Same words and exit codes as install/kosmos cmd_claim
 * (cli.claim-6946.test.js).
 *
 *   node --test tools.windows-kosmos-cli-claim-6946.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { PassThrough } = require('node:stream');

const cli = require('./tools/windows/kosmos-cli');

const AGENT = 'ab'.repeat(32);
const BOARD = 'cd'.repeat(32);
const hookStub = { resolveUrl: () => 'http://127.0.0.1:1', readBoardToken: () => BOARD, agentToken: (env) => (/^[0-9a-f]+$/.test(env.KOSMOS_AGENT_TOKEN || '') ? env.KOSMOS_AGENT_TOKEN : null) };

/* Run one command against a scripted board. `answer(route, init)` returns
   { status, body } (an object is sent as JSON) or throws to simulate a failure. */
async function run(argv, answer, env, readStdin) {
  const calls = [];
  const out = [];
  const err = [];
  const code = await cli.main(argv, {
    env: env || { KOSMOS_AGENT_TOKEN: AGENT },
    hook: hookStub,
    readStdin,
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

test('claim: /api/react with claim, never an emoji, and the agent token; each answer in words', async () => {
  const r = await run(['claim', 'proj-1', 'm3'], () => ({ body: { ok: true, op: 'add', emoji: '\u{1F64B}' } }));
  assert.equal(r.code, 0);
  assert.equal(r.calls[0].route, '/api/react');
  assert.deepEqual(r.calls[0].body, { project: 'proj-1', of: 'm3', claim: 'claim', from_pane: '' });
  assert.equal(r.calls[0].headers['x-kosmos-agent-token'], AGENT);
  assert.equal(r.out, 'Claimed: that post is yours, and the room shows it. Say in the room what you are doing with it.');
  const again = await run(['claim', 'proj-1', 'm3'], () => ({ body: { ok: true, op: 'already' } }));
  assert.equal(again.code, 0);
  assert.equal(again.out, 'That post is already yours.');
});

test('claim --release: sent as release in either position; given back, or nothing to give back, both exit 0', async () => {
  for (const argv of [['claim', 'proj-1', 'm3', '--release'], ['claim', '--release', 'proj-1', 'm3']]) {
    const r = await run(argv, () => ({ body: { ok: true, op: 'remove' } }));
    assert.deepEqual(r.calls[0].body, { project: 'proj-1', of: 'm3', claim: 'release', from_pane: '' }, argv.join(' '));
    assert.equal(r.out, 'Gave that post back: it is no longer claimed by you.');
    assert.equal(r.code, 0);
  }
  const none = await run(['claim', 'proj-1', 'm3', '--release'], () => ({ body: { ok: true, op: 'none' } }));
  assert.equal(none.code, 0, 'a retried release that already landed must not read as a failure');
  assert.equal(none.out, 'That post is not claimed by you, so there was nothing to give back.');
  const held = await run(['claim', 'proj-1', 'm3', '--release'], () => ({ body: { ok: true, op: 'none', claimedBy: 'ann' } }));
  assert.equal(held.out, 'That post is not claimed by you, so there was nothing to give back. ann holds it.');
});

test('claim: a post somebody else holds exits 4 naming them (kosmos#10421); a refused release says it was not given back', async () => {
  const because = 'ann claimed that post 3 minutes ago, so do not post that you are taking it: read the room, and ask ann if you can help';
  const no = await run(['claim', 'proj-1', 'm3'], () => ({ body: { ok: false, claimedBy: 'ann', because } }));
  assert.equal(no.code, 4);
  const asked = await run(['claim', 'proj-1', 'm3'], () => ({ body: { ok: false, askedOf: ['ann'], because: 'that post asks ann' } }));
  assert.equal(asked.code, 4, 'a post that asks someone else first is taken, not broken');
  const off = await run(['claim', 'proj-1', 'm3'], () => ({ body: { ok: false, because: 'you are not on that project, so this room is not yours to react in' } }));
  assert.equal(off.code, 1, 'CONTROL: a real refusal still exits 1');
  const relHeld = await run(['claim', 'proj-1', 'm3', '--release'], () => ({ body: { ok: false, claimedBy: 'ann', because: 'you are not on that project' } }));
  assert.equal(relHeld.code, 1, 'a refused release is a failure, whatever the body names');
  const statHeld = await run(['claim', 'proj-1', 'm3', '--status'], () => ({ body: { ok: false, claimedBy: 'ann', because: 'there is no post by that id in this room' } }));
  assert.equal(statHeld.code, 1, 'a --status that could not check is a failure, whatever the body names');
  assert.equal(no.err, 'Not claimed: ' + because + '.');
  const rel = await run(['claim', 'proj-1', 'm3', '--release'], () => ({ body: { ok: false, because: 'you are not on that project, so this room is not yours to react in' } }));
  assert.equal(rel.code, 1);
  assert.equal(rel.err, 'Not given back: you are not on that project, so this room is not yours to react in.');
});

test('claim: an answer with no ok field is not read as a refusal, and a missing post id is a usage error that sends nothing', async () => {
  const odd = await run(['claim', 'proj-1', 'm3'], () => ({ body: { something: 'else' } }));
  assert.equal(odd.code, 1);
  assert.match(odd.err, /we cannot tell whether the claim changed/);
  const e = await run(['claim', 'proj-1']);
  assert.equal(e.code, 2);
  assert.equal(e.calls.length, 0);
});

test('claim: a timeout says running it again is safe (a claim never toggles) and exits 3', async () => {
  const slow = await run(['claim', 'proj-1', 'm3'], refusedWith(Object.assign(new Error('timeout'), { name: 'TimeoutError' })));
  assert.equal(slow.code, 3);
  assert.equal(slow.err, 'Kosmos was slow to answer and we stopped waiting. Run the same command again: it is safe, and it says whether the claim is yours.');
});

test('#6952: kosmos react with a raised hand says it made a claim; control: another emoji says reacted', async () => {
  const hand = await run(['react', 'proj-1', '530', '\u{1F64B}\u{1F3FD}'], () => ({ body: { ok: true, op: 'add', emoji: '\u{1F64B}', of: 'm530' } }));
  assert.equal(hand.code, 0);
  assert.equal(hand.out, 'Claimed: a raised hand is a claim, so that post is yours and the room shows it. Say in the room what you are doing with it; kosmos claim proj-1 m530 --release gives it back.', 'the claim sentence drifted, or names the post as typed rather than the board\'s id');
  const off = await run(['react', 'proj-1', 'm530', '\u{1F64B}'], () => ({ body: { ok: true, op: 'remove', emoji: '\u{1F64B}', of: 'm530', released: true } }));
  assert.equal(off.out, 'Gave that post back: your raised hand is off it, so it is no longer claimed by you.');
  // An old pill that was never the claim: no give-back sentence.
  const stray = await run(['react', 'proj-1', 'm530', '\u{1F64B}'], () => ({ body: { ok: true, op: 'remove', emoji: '\u{1F64B}', of: 'm530' } }));
  assert.equal(stray.out, 'Took your \u{1F64B} back off that post.');
  const fire = await run(['react', 'proj-1', 'm3', '\u{1F525}'], () => ({ body: { ok: true, op: 'add', emoji: '\u{1F525}', of: 'm3' } }));
  assert.equal(fire.out, 'Reacted \u{1F525} to that post.');
});

test('kosmos#8721: --status sends status and says who holds the post, whether yours, or nobody; a timeout claims nothing', async () => {
  const other = await run(['claim', 'proj-1', 'm3', '--status'], () => ({ body: { ok: true, op: 'status', of: 'm3', mine: false, claimedBy: 'ann', claimedAge: '3 minutes ago' } }));
  assert.equal(other.code, 0);
  assert.equal(other.calls[0].body.claim, 'status');
  assert.equal(other.out, 'ann holds that post (claimed 3 minutes ago). Nothing was claimed.');
  const mine = await run(['claim', 'proj-1', 'm3', '--status'], () => ({ body: { ok: true, op: 'status', of: 'm3', mine: true, claimedBy: 'bob', claimedAge: 'just now' } }));
  assert.equal(mine.out, 'That post is yours (claimed just now). Nothing was changed.');
  const none = await run(['claim', 'proj-1', 'm3', '--status'], () => ({ body: { ok: true, op: 'status', of: 'm3', mine: false } }));
  assert.equal(none.out, 'Nobody holds that post. Nothing was claimed.');
  const asked = await run(['claim', 'proj-1', 'm3', '--status'], () => ({ body: { ok: true, op: 'status', of: 'm3', mine: false, askedOf: ['ann'], askedWho: 'ann', askedMinutes: 12 } }));
  assert.equal(asked.out, "Nobody holds that post, but it asks ann first, for up to 12 more minutes, so anyone else's claim is refused for now. Nothing was claimed.");
  const two = await run(['claim', 'proj-1', 'm3', '--status'], () => ({ body: { ok: true, op: 'status', of: 'm3', mine: false, askedOf: ['ann', 'cy'], askedWho: 'ann or cy', askedMinutes: 1 } }));
  assert.equal(two.out, "Nobody holds that post, but it asks ann or cy first, for up to 1 more minute, so anyone else's claim is refused for now. Nothing was claimed.");
  const odd = await run(['claim', 'proj-1', 'm3', '--status'], () => ({ body: { something: 'else' } }));
  assert.equal(odd.code, 1);
  assert.match(odd.err, /we could not tell who holds that post/);
  const no = await run(['claim', 'proj-1', 'm9', '--status'], () => ({ body: { ok: false, because: 'there is no post by that id in this room' } }));
  assert.equal(no.code, 1);
  assert.equal(no.err, 'Could not check: there is no post by that id in this room.');
  const slow = await run(['claim', 'proj-1', 'm3', '--status'], refusedWith(Object.assign(new Error('timeout'), { name: 'TimeoutError' })));
  assert.equal(slow.code, 1);
  assert.match(slow.err, /could not tell who holds that post\. Nothing was claimed/);
  // A redirect is refused unfollowed; for a status check (a read) the line does not say to check before doing it again.
  const moved = await run(['claim', 'proj-1', 'm3', '--status'], () => ({ status: 302, body: '' }));
  assert.equal(moved.code, 1);
  assert.match(moved.err, /We could not tell who holds that post\.$/);
  assert.doesNotMatch(moved.err, /check before doing it again/);
  const movedClaim = await run(['claim', 'proj-1', 'm3'], () => ({ status: 302, body: '' }));
  assert.match(movedClaim.err, /check before doing it again/, 'CONTROL: a claim (a write) does say it');
  const both = await run(['claim', 'proj-1', 'm3', '--status', '--release']);
  assert.equal(both.code, 2);
  assert.equal(both.calls.length, 0);
});

/* kosmos#9937, as cli.claimsay-9937.test.js: claim --say posts what will be said only once the claim is won. */
const SAID = 'Taking this one: the invoice export, by tonight.';
const stdinOf = (text) => async () => ({ text, ended: true });
const claimThen = (claimBody) => (route) => (route === '/api/react' ? { body: claimBody } : { body: { delivery: { state: 'placed', outcomes: { ann: 'woken' } } } });

test('kosmos#9937: claim --say, won: claimed first, then posted word for word', async () => {
  const r = await run(['claim', 'proj-1', 'm3', '--say'], claimThen({ ok: true, op: 'add', emoji: '\u{1F64B}' }), undefined, stdinOf(SAID + '\n'));
  assert.equal(r.code, 0, r.err);
  assert.deepEqual(r.calls.map((c) => c.route), ['/api/react', '/api/post']);
  assert.equal(r.calls[1].body.project, 'proj-1');
  assert.equal(r.calls[1].body.text, SAID);
  assert.match(r.out, /^Claimed: that post is yours, and the room shows it\.\nPosted to proj-1\./);
});

test('kosmos#9937: claim --say, refused: nothing posted, said so, exit 4 (taken, kosmos#10421)', async () => {
  const r = await run(['claim', 'proj-1', 'm3', '--say'], claimThen({ ok: false, claimedBy: 'ann', because: 'ann claimed that post 3 minutes ago' }), undefined, stdinOf(SAID));
  assert.equal(r.code, 4);
  assert.deepEqual(r.calls.map((c) => c.route), ['/api/react']);
  assert.equal(r.err, 'Not claimed: ann claimed that post 3 minutes ago. Nothing was posted.');
});

test('kosmos#9937: claim --say, already yours: posts the words after the post id (the PowerShell form)', async () => {
  const r = await run(['claim', 'proj-1', 'm3', '--say', 'still', 'on', 'it'], claimThen({ ok: true, op: 'already' }), undefined, stdinOf('never read'));
  assert.equal(r.code, 0, r.err);
  assert.deepEqual(r.calls.map((c) => c.route), ['/api/react', '/api/post']);
  assert.equal(r.calls[1].body.text, 'still on it');
});

test('kosmos#9937: claim --say with nothing to say, or --release or --status before --say, sends nothing', async () => {
  for (const [argv, input, code] of [[['claim', 'p', 'm3', '--say'], '', 2], [['claim', 'p', 'm3', '--say'], ' \n', 2], [['claim', 'p', 'm3', '--say', ''], 'never read', 2], [['claim', 'p', 'm3', '--say', ' ', ' '], 'never read', 2], [['claim', 'p', 'm3', '--release', '--say'], SAID, 2], [['claim', 'p', 'm3', '--status', '--say'], SAID, 2]]) {
    const r = await run(argv, claimThen({ ok: true, op: 'add' }), undefined, stdinOf(input));
    assert.equal(r.code, code, argv.join(' ') + ' ' + JSON.stringify(input));
    assert.equal(r.calls.length, 0, argv.join(' '));
  }
});

test('kosmos#9937 CONTROL: a plain claim posts nothing and reads no stdin', async () => {
  let read = 0;
  const r = await run(['claim', 'proj-1', 'm3'], claimThen({ ok: true, op: 'add', emoji: '\u{1F64B}' }), undefined, async () => { read += 1; return { text: SAID, ended: true }; });
  assert.equal(r.code, 0);
  assert.deepEqual(r.calls.map((c) => c.route), ['/api/react']);
  assert.equal(read, 0);
});

test('kosmos#9937 round 1: words that are only control characters are refused before the claim', async () => {
  const r = await run(['claim', 'p', 'm3', '--say', '\x01\x7f'], claimThen({ ok: true, op: 'add' }), undefined, stdinOf('never read'));
  assert.equal(r.code, 2);
  assert.equal(r.calls.length, 0);
});

test('kosmos#9937 round 1: every word after --say is the message, flags included', async () => {
  const r = await run(['claim', 'p', 'm3', '--say', '--release', 'is', 'not', 'it;', '--status', 'neither', '--say'], claimThen({ ok: true, op: 'add' }), undefined, stdinOf('never read'));
  assert.equal(r.code, 0, r.err);
  assert.deepEqual(r.calls.map((c) => c.route), ['/api/react', '/api/post']);
  assert.equal(r.calls[0].body.claim, 'claim');
  assert.equal(r.calls[1].body.text, '--release is not it; --status neither --say');
});

test('kosmos#9937 round 1: a post refused after the claim was won says the claim is still held (CONTROL: a post that went through does not)', async () => {
  const refused = (route) => (route === '/api/react' ? { body: { ok: true, op: 'add' } } : { status: 400, body: { error: 'that room is closed' } });
  const r = await run(['claim', 'p', 'm3', '--say'], refused, undefined, stdinOf(SAID));
  assert.notEqual(r.code, 0);
  assert.deepEqual(r.calls.map((c) => c.route), ['/api/react', '/api/post']);
  assert.match(r.err, /The claim is still yours, and that post may or may not be in the room: run kosmos room before saying anything again \(kosmos claim p m3 --release gives the claim back\)\./);
  const ok = await run(['claim', 'p', 'm3', '--say'], claimThen({ ok: true, op: 'add' }), undefined, stdinOf(SAID));
  assert.equal(ok.code, 0);
  assert.doesNotMatch(ok.err + ok.out, /still yours/);
});

test('kosmos#9937 round 1: an answer that is not a claim answer posts nothing under --say', async () => {
  const r = await run(['claim', 'p', 'm3', '--say'], claimThen({ ok: true, op: 'remove' }), undefined, stdinOf(SAID));
  assert.equal(r.code, 1);
  assert.match(r.err, /Nothing was posted\./);
  assert.deepEqual(r.calls.map((c) => c.route), ['/api/react']);
});

test('kosmos#9937 round 2: a post that may have arrived (exit 3) says to look first, never to say it again', async () => {
  const unc = (route) => (route === '/api/react' ? { body: { ok: true, op: 'add' } } : { body: { delivery: { state: 'unconfirmed', because: null, id: 'm1', outcomes: { ann: 'unconfirmed' } } } });
  const r = await run(['claim', 'p', 'm3', '--say'], unc, undefined, stdinOf(SAID));
  assert.equal(r.code, 3, r.err);
  assert.match(r.err, /The claim is still yours, and that post may or may not be in the room: run kosmos room before saying anything again \(kosmos claim p m3 --release gives the claim back\)\./);
  assert.doesNotMatch(r.err + r.out, /say in the room what you are doing|say it again/);
});

test('kosmos#9937 round 2: words before --say past the post id are refused, as for a plain claim', async () => {
  for (const argv of [['claim', 'p', 'm3', '--no-reply', '--say', 'taking it'], ['claim', 'p', 'm3', 'extra', '--say', 'taking it'], ['claim', 'p', '--say', 'm3', 'taking it']]) {
    const r = await run(argv, claimThen({ ok: true, op: 'add' }), undefined, stdinOf('never read'));
    assert.equal(r.code, 2, argv.join(' '));
    assert.equal(r.calls.length, 0, argv.join(' '));
  }
});

test('kosmos#9937 round 4: nothing on stdin, or a PowerShell pipe, is refused in the claim\'s own words (no --stdin flag named)', async () => {
  const blank = await run(['claim', 'p', 'm3', '--say'], claimThen({ ok: true, op: 'add' }), undefined, stdinOf(' \n'));
  assert.equal(blank.code, 2);
  assert.match(blank.err, /none was given, so nothing was claimed: .*\(or as the words after --say\)\./);
  assert.doesNotMatch(blank.err, /--stdin/);
  // a PowerShell pipe, the way the wrapper marks it (its arguments in a file, the pipe flag after)
  const err = []; const calls = [];
  const code = await cli.main([cli.ARGV_FILE_FLAG, 'x', '--kosmos-ps-pipeline'], { env: { KOSMOS_AGENT_TOKEN: AGENT }, hook: hookStub, out: () => {}, err: (s) => err.push(s),
    readFile: () => JSON.stringify(['claim', 'p', 'm3', '--say']), readStdin: stdinOf(SAID), fetch: async (u) => { calls.push(u); return { status: 200, text: async () => '{}' }; } });
  assert.equal(code, 2, err.join('\n'));
  assert.equal(calls.length, 0);
  assert.equal(err.join('\n'), 'Nothing was claimed: text piped into kosmos in PowerShell does not reach it. Give what you will say as the words after --say instead (one quoted string, or a here-string).');
  assert.doesNotMatch(err.join('\n'), /--stdin/);
});

test('kosmos#9937 round 5: the shared reader still refuses blank input to kosmos post in its own words', async () => {
  const r = await run(['post', '--stdin', 'p'], claimThen({ ok: true, op: 'add' }), undefined, stdinOf(' \n'));
  assert.equal(r.code, 2);
  assert.equal(r.calls.length, 0);
  assert.match(r.err, /^--stdin reads the message from a pipe or file, and nothing was piped in: kosmos post /, r.err);
  assert.doesNotMatch(r.err, /--say|nothing was claimed/);
});

test('kosmos#9937 round 6: an error, an unreadable answer or an unreachable board posts nothing and says so', async () => {
  for (const [label, answer] of [['error', claimThen({ error: 'that project is archived' })], ['unreadable', claimThen({ weird: 1 })],
    ['unreachable', () => { throw new Error('connect ECONNREFUSED'); }]]) {
    const r = await run(['claim', 'p', 'm3', '--say', 'taking', 'it'], answer, undefined, stdinOf('never read'));
    assert.notEqual(r.code, 0, label);
    assert.deepEqual(r.calls.map((c) => c.route).filter((x) => x === '/api/post'), [], label + ': posted');
    assert.match(r.err, /Nothing was posted\./, label + ': ' + r.err);
  }
});
