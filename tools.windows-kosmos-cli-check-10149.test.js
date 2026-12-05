'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#10149 on Windows: `kosmos post` asks the board what a post would do before sending it, as install/kosmos
 * does (cli.post-check-10149.test.js). The card came from a Windows agent's report.
 *
 *   node --test tools.windows-kosmos-cli-check-10149.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const cli = require('./tools/windows/kosmos-cli');

const AGENT = 'ab'.repeat(32);
const hookStub = { resolveUrl: () => 'http://127.0.0.1:1', readBoardToken: () => 'cd'.repeat(32), agentToken: () => AGENT };
const NOTE = 'Josh is not the name of any member of this project, so this post woke no one by it. Members you can address: @kano.';
const PLACED = { state: 'placed', id: 'm1', outcomes: { kano: 'placed' } };
const checked = (extra) => ({ state: 'checked', because: null, id: null, outcomes: null, wouldWake: [], others: 3, ...extra });

async function run(args, answer) {
  const out = []; const err = []; const seen = [];
  const code = await cli.main(args, {
    env: { KOSMOS_AGENT_TOKEN: AGENT }, hook: hookStub,
    out: (s) => out.push(s), err: (s) => err.push(s),
    fetch: async (url, init) => {
      const body = JSON.parse(init.body); seen.push(body);
      const d = answer(body);
      if (d === null) throw new Error('socket hang up');
      return { status: 200, text: async () => JSON.stringify({ delivery: d }) };
    },
  });
  return { code, out, err, seen };
}
const byCheck = (onCheck, onSend) => (b) => (b.check === true ? onCheck : onSend);

test('a post naming someone it will not reach is told so first, and is not sent', async () => {
  const r = await run(['post', 'proj', 'Leo -> Josh: done'], byCheck(checked({ ambiguousNote: NOTE }), PLACED));
  assert.equal(r.code, 4);
  assert.equal(r.seen.length, 1);
  assert.equal(r.seen[0].check, true);
  assert.deepEqual(r.err, ['Nothing was posted yet. Sent as it is, Kosmos would answer: ' + NOTE,
    'Correct it and post again, or post it as it is with --send-anyway (before the project id).']);
  assert.deepEqual(r.out, []);
});

test('CONTROL: nothing to say about it: checked, then sent once, with no check key', async () => {
  const r = await run(['post', 'proj', 'Leo -> Kano: done'], byCheck(checked({ wouldWake: ['kano'] }), PLACED));
  assert.equal(r.code, 0);
  assert.deepEqual(r.seen.map((b) => b.check === true), [true, false]);
  assert.equal('check' in r.seen[1], false);
  assert.deepEqual(r.out, ['Posted to proj. Everyone on it has it waiting.']);
});

test('--send-anyway does not ask; a post with no @ and no -> is not checked', async () => {
  const a = await run(['post', '--send-anyway', 'proj', 'Leo -> Josh: done'], byCheck(checked({ ambiguousNote: NOTE }), { ...PLACED, ambiguousNote: NOTE }));
  assert.equal(a.code, 0);
  assert.equal(a.seen.length, 1);
  assert.equal('check' in a.seen[0], false);
  assert.deepEqual(a.out, ['Posted to proj. Everyone on it has it waiting.', NOTE]);
  const plain = await run(['post', 'proj', 'the lease is signed'], byCheck(checked({ ambiguousNote: NOTE }), PLACED));
  assert.equal(plain.seen.length, 1);
  assert.equal('check' in plain.seen[0], false);
});

test('--check says who would be woken and sends nothing', async () => {
  const some = await run(['post', '--check', 'proj', 'the lease is signed'], byCheck(checked({ wouldWake: ['kano', 'mara'] }), PLACED));
  assert.equal(some.code, 0);
  assert.equal(some.seen.length, 1);
  assert.deepEqual(some.out, ['Nothing was posted. Sent now, this post would wake: kano, mara.']);
  const none = await run(['post', '--check', 'proj', 'Leo -> Josh: done'], byCheck(checked({ ambiguousNote: NOTE }), PLACED));
  assert.deepEqual(none.out, ['Nothing was posted. Sent now, this post would wake no agent on this computer. To reach someone, start with \'YourName -> Their Name:\', @-name them, or use @all.',
    'Kosmos would also answer: ' + NOTE]);
  const paused = await run(['post', '--check', 'proj', '@all hello'], byCheck(checked({ paused: true }), PLACED));
  assert.deepEqual(paused.out, ['Nothing was posted. Sent now, this post would wake no agent on this computer: the project\'s room is paused.']);
});

test('a check that gets no answer does not stop the post', async () => {
  const r = await run(['post', 'proj', 'Leo -> Kano: done'], byCheck(null, PLACED));
  assert.equal(r.code, 0);
  assert.deepEqual(r.seen.map((b) => b.check === true), [true, false]);
});

test('a board older than the check posts on the check: one request, read as the post', async () => {
  const r = await run(['post', 'proj', 'Leo -> Josh: done'], () => ({ ...PLACED, ambiguousNote: NOTE }));
  assert.equal(r.code, 0);
  assert.equal(r.seen.length, 1);
  assert.deepEqual(r.out, ['Posted to proj. Everyone on it has it waiting.', NOTE]);
  const c = await run(['post', '--check', 'proj', 'hello'], () => PLACED);
  assert.equal(c.seen.length, 1);
  assert.deepEqual(c.out, ['This Kosmos is older than --check, so it posted the message. What it said:', 'Posted to proj. Everyone on it has it waiting.']);
});

test('a refusal on the check is left to the send; --check says it itself; both flags together are refused', async () => {
  const no = { state: 'could_not', because: 'you are not on that project, so nothing was posted', id: null, outcomes: null };
  const r = await run(['post', 'proj', 'Leo -> Kano: done'], () => no);
  assert.equal(r.seen.length, 2);
  const c = await run(['post', '--check', 'proj', 'Leo -> Kano: done'], () => no);
  assert.equal(c.code, 1);
  assert.equal(c.seen.length, 1);
  assert.deepEqual(c.err, ['Nothing was posted. Kosmos would not take this post: you are not on that project, so nothing was posted.']);
  const both = await run(['post', '--check', '--send-anyway', 'proj', 'x'], () => PLACED);
  assert.equal(both.code, 2);
  assert.equal(both.seen.length, 0);
});
