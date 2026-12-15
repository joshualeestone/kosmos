'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * #4653 on Windows: `kosmos post` prints the board's ambiguousNote after its verdict, like install/kosmos,
 * so a Windows agent whose @-word named two members is told it reached neither.
 *
 *   node --test tools.windows-kosmos-cli-ambig-4653.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const cli = require('./tools/windows/kosmos-cli');
const { withoutPostId } = require('./test-support/post-id-line');   // kosmos#11171

const AGENT = 'ab'.repeat(32);
const hookStub = { resolveUrl: () => 'http://127.0.0.1:1', readBoardToken: () => 'cd'.repeat(32), agentToken: () => AGENT };
const NOTE = '@Sub-Zero could mean Sub Zero (@frost) or Sub-Zero (@subzero), so it reached neither as a request. To ask one of them, use the exact name, like @frost.';

async function post(delivery) {
  const out = []; const err = [];
  const code = await cli.main(['post', 'proj', '@Sub-Zero look'], {
    env: { KOSMOS_AGENT_TOKEN: AGENT }, hook: hookStub,
    out: (s) => out.push(s), err: (s) => err.push(s),
    fetch: async () => ({ status: 200, text: async () => JSON.stringify({ delivery }) }),
  });
  return { code, out: withoutPostId(out), err: withoutPostId(err) };
}

test('#4653: a placed post prints the verdict, then the note, and exits 0', async () => {
  const r = await post({ state: 'placed', id: 'm1', outcomes: { a: 'placed' }, ambiguousNote: NOTE });   // kosmos#8569: {} is a post that reached nobody
  assert.equal(r.code, 0);
  assert.deepEqual(r.out, ['Posted to proj. Everyone on it has it waiting.', NOTE]);
});

test('#4653: an unconfirmed post says it too and keeps exit 3', async () => {
  const r = await post({ state: 'unconfirmed', because: 'one pane did not answer', id: 'm1', outcomes: {}, ambiguousNote: NOTE });
  assert.equal(r.code, 3);
  assert.equal(r.err[r.err.length - 1], NOTE);
});

test('#4653 control: no note, or an empty or non-string one, prints only the verdict', async () => {
  for (const extra of [{}, { ambiguousNote: '' }, { ambiguousNote: { x: 1 } }]) {
    const r = await post({ state: 'placed', id: 'm1', outcomes: { a: 'placed' }, ...extra });
    assert.equal(r.code, 0);
    assert.deepEqual(r.out, ['Posted to proj. Everyone on it has it waiting.'], JSON.stringify(extra));
  }
});

test('kosmos#7246 slice 2: a post that left members quiet says so and how to address one; a because is printed', async () => {
  const r = await post({ state: 'placed', outcomes: { mara: 'placed', april: 'quiet' } });
  assert.equal(r.out[0], 'Posted to proj. It reached only the members it addresses; the others can read it in the room. To wake an agent, start with \'YourName -> Their Name:\', @-name them, or use @all; to answer the person, write plainly.');
  const paused = await post({ state: 'placed', outcomes: { mara: 'quiet' }, because: 'your post is in the room, but it woke no one' });
  assert.deepEqual(paused.out, ['Posted to proj.', 'Note: your post is in the room, but it woke no one.'], 'round 4: a paused post DID address them; no advice to address');
  const all = await post({ state: 'placed', outcomes: { mara: 'placed', april: 'placed' } });
  assert.deepEqual(all.out, ['Posted to proj. Everyone on it has it waiting.'], 'CONTROL: nobody quiet, the old sentence');
});

test('kosmos#7246 round 5: a post that woke no agent says so (kosmos#9938: and that the person can still read it), and a folded retry of a quiet post never says everyone has it', async () => {
  const none = await post({ state: 'placed', outcomes: { mara: 'quiet', april: 'quiet' } });
  assert.equal(none.out[0], 'Posted to proj. It woke no agent on this computer: it addresses no member. The person can still read it in the room. To wake an agent, start with \'YourName -> Their Name:\', @-name them, or use @all; to answer the person, write plainly.');
  const dup = await post({ state: 'placed', outcomes: { mara: 'placed', april: 'quiet' }, duplicate: true });
  assert.match(dup.out[0], /It reached only the members it addresses/);
  const dupAll = await post({ state: 'placed', outcomes: { mara: 'placed' }, duplicate: true });
  assert.match(dupAll.out[0], /it was not posted twice/, 'CONTROL: a folded post that reached everyone keeps its sentence');
});

test('kosmos#7414: an unconfirmed post names who is not confirmed and who was not reached, and says nothing is lost', async () => {
  const r = await post({ state: 'unconfirmed', because: null, id: 'm1', outcomes: { mara: 'placed', april: 'unconfirmed', leo: 'could_not', kit: 'unconfirmed' }, text: 'x' });
  assert.equal(r.code, 3);
  assert.deepEqual(r.err, [
    'Posted, but not everyone is confirmed.',
    'Kosmos may have typed it in, but could not confirm it, for: april, kit. It may well have arrived.',
    'Not reached: leo. Kosmos could not deliver it to them, so they will see it only when they read the room (kosmos room proj).',
    'To reach them sooner, message them directly (it goes to each alone): kosmos msg leo "..."',
    "If that fails too, its answer says why; if they are not running, ask the person to start them.",
    "Nothing is lost: the post is in the room for every member, so each of them can read it there. Do not re-post: anyone who has it could get it twice.",
  ]);
  assert.deepEqual(r.out, [], 'the Windows CLI printed to stdout');
  // A folded retry carries a reason too, and it IS in the room.
  const fold = await post({ state: 'unconfirmed', because: "this was sent a moment ago and was not confirmed then", id: 'm1', outcomes: { mara: 'unconfirmed' }, duplicate: true, text: 'x' });
  assert.equal(fold.err.at(-1), "Nothing is lost: the post is in the room for every member, so each of them can read it there. Do not re-post: anyone who has it could get it twice.");
  // A twin can answer with no outcomes at all: no name lists, and still nothing lost.
  for (const outcomes of [null, {}]) {
    const t = await post({ state: 'unconfirmed', because: null, id: 'm1', outcomes, text: 'x' });
    assert.deepEqual(t.err, ['Posted, but not everyone is confirmed.', "Nothing is lost: the post is in the room for every member, so each of them can read it there. Do not re-post: anyone who has it could get it twice."], JSON.stringify(outcomes));
  }
  // A reason with the mark false is read as in the room.
  const f = await post({ state: 'unconfirmed', because: 'x', id: 'm1', outcomes: {}, unrecorded: false, text: 'y' });
  assert.equal(f.err.at(-1), "Nothing is lost: the post is in the room for every member, so each of them can read it there. Do not re-post: anyone who has it could get it twice.");
});

test('kosmos#7414: a post the room could not record says it is not in the room and names everyone not surely reached', async () => {
  const r = await post({ state: 'unconfirmed', because: 'it reached the room but could not be recorded', unrecorded: true, id: 'm1', outcomes: { mara: 'placed', april: 'unconfirmed', leo: 'could_not', kit: 'held', bo: 'quiet' }, text: 'x' });
  assert.equal(r.code, 3);
  assert.deepEqual(r.err, [
    'Posted, but the room could not record it, so it is not in the room.',
    'Not surely reached: leo, april, kit, bo. They may have no copy anywhere.',
    'Do not re-post to fix this: a repeat sent soon after is usually skipped, and a later one is typed again to every member who has it. Message them directly instead (it goes to each alone): kosmos msg leo "..."',
    "If that fails too, its answer says why; if they are not running, ask the person to start them.",
  ]);
  // Every member placed: nobody is named, and it never says anyone lacks a copy.
  const all = await post({ state: 'unconfirmed', because: 'it reached the room but could not be recorded', unrecorded: true, id: 'm1', outcomes: { mara: 'placed' }, text: 'x' });
  assert.deepEqual(all.err, ['Posted, but the room could not record it, so it is not in the room.', 'Every member it was typed to has it. Do not re-post: a repeat sent soon after is usually skipped, and a later one would reach them twice.']);
  // Documentation more than a control: the board escapes a post's quotes, so its text can never hold the mark.
  const spoof = await post({ state: 'unconfirmed', because: 'x', id: 'm1', outcomes: {}, text: '","unrecorded":true' });
  assert.equal(spoof.err.at(-1), "Nothing is lost: the post is in the room for every member, so each of them can read it there. Do not re-post: anyone who has it could get it twice.");
});

/* kosmos#8566 parity with install/kosmos: the sentence for a header name no member has follows the woke-no-one verdict. */
const UNMATCHED = 'Josh is not the name of any member of this project, so this post woke no one by it (the person still sees every post here). Members you can address: @kano, Sub-Zero (@subzero), @mara. If it is someone outside Kosmos, no room reaches them: for a task that waits on them, use kosmos task hold henderson-lease <task-number> --for-you --because \'<what you need>\'. The person who runs this computer is never a member of a room: to reach them, use kosmos reply.';   // kosmos#8699, kosmos#9871: as the engine sends it with no About-you name saved
test('kosmos#8566: a post addressed to a name no member has prints the verdict, then that sentence', async () => {
  const r = await post({ state: 'placed', id: 'm1', outcomes: { kano: 'quiet', subzero: 'quiet', mara: 'quiet' }, ambiguousNote: UNMATCHED });
  assert.equal(r.code, 0);
  assert.equal(r.out.length, 2, r.out.join('\n'));
  assert.match(r.out[0], /^Posted to proj\. It woke no agent on this computer: it addresses no member\. The person can still read it in the room\. To wake an agent/);
  assert.equal(r.out[1], UNMATCHED);
});

test('kosmos#8569: a post that reached nobody (every other member switched off here) never says everyone has it', async () => {
  const none = await post({ state: 'placed', id: 'm1', outcomes: {} });
  assert.deepEqual(none.out, ['Posted to proj. It woke no agent on this computer: no other member of this project is switched on here (or none is on this computer). The person can still read it in the room. To reach a switched-off member anyway, name them: start with \'YourName -> Their Name:\' or @-name them (@all does not reach them).']);
  const dup = await post({ state: 'placed', id: 'm1', outcomes: {}, duplicate: true });
  assert.deepEqual(dup.out, none.out, 'a folded retry of a post that reached nobody says the same, never everyone');
  const paused = await post({ state: 'placed', id: 'm1', outcomes: {}, because: 'the room is paused' });
  assert.deepEqual(paused.out, ['Posted to proj.', 'Note: the room is paused.'], 'the board said why; its Note says the rest');
  const old = await post({ state: 'placed', id: 'm1' });
  assert.deepEqual(old.out, ['Posted to proj. Everyone on it has it waiting.'], 'CONTROL: an older board that sends no outcomes keeps the old verdict');
});

/* kosmos#11043, as install/kosmos: the wake count is printed after the verdict and before the ambiguous-mention note. */
test('kosmos#11043: a placed or unconfirmed post prints the wake count, before the note; none without it', async () => {
  const WAKE = 'Agents\' posts here have woken one another 20 of 40 times in the last hour. At 40, the next agent post here starts an hour\'s pause on agents waking each other (your person\'s post in the room ends it)';
  const r = await post({ state: 'placed', id: 'm1', outcomes: { a: 'placed' }, wakeNote: WAKE, ambiguousNote: NOTE });
  assert.equal(r.code, 0);
  assert.deepEqual(r.out, ['Posted to proj. Everyone on it has it waiting.', WAKE + '.', NOTE]);
  const u = await post({ state: 'unconfirmed', because: null, id: 'm1', outcomes: {}, wakeNote: WAKE });
  assert.equal(u.code, 3);
  assert.equal(u.err[u.err.length - 1], WAKE + '.');
  for (const extra of [{}, { wakeNote: '' }, { wakeNote: { x: 1 } }]) {
    const c = await post({ state: 'placed', id: 'm1', outcomes: { a: 'placed' }, ...extra });
    assert.deepEqual(c.out, ['Posted to proj. Everyone on it has it waiting.'], 'CONTROL ' + JSON.stringify(extra));
  }
});
