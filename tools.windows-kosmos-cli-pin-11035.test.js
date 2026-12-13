'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#11035 on Windows: `kosmos post --pin <word>` and `kosmos room pin|unpin`, as install/kosmos does
 * (cli.room-pin-11035.test.js).
 *
 *   node --test tools.windows-kosmos-cli-pin-11035.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const cli = require('./tools/windows/kosmos-cli');

const AGENT = 'ab'.repeat(32);
const hookStub = { resolveUrl: () => 'http://127.0.0.1:1', readBoardToken: () => 'cd'.repeat(32), agentToken: () => AGENT };

async function run(args, answer, status = 200) {
  const out = []; const err = []; const seen = []; const kept = [];
  const code = await cli.main(args, {
    env: { KOSMOS_AGENT_TOKEN: AGENT }, hook: hookStub,
    out: (s) => out.push(s), err: (s) => err.push(s),
    keepFromClient: (...a) => { kept.push(a); return 0; },
    fetch: async (url, init) => {
      seen.push({ url, body: JSON.parse(init.body) });
      return { status, text: async () => JSON.stringify(answer) };
    },
  });
  return { code, out: out.join('\n'), err: err.join('\n'), seen, kept };
}
const PLACED = { state: 'placed', id: 'm7', outcomes: {} };

test('post --pin sends the word and says the post is pinned, naming a replaced pin', async () => {
  const r = await run(['post', '--pin', 'merge-hold', 'fleet', 'MERGE HOLD'],
    { delivery: PLACED, pinned: { kind: 'merge-hold', replaced: 'm3' } });   // /api/post answers the replaced post's id (server.js pinOut)
  assert.equal(r.code, 0, r.out + r.err);
  assert.equal(r.seen[0].body.pin, 'merge-hold');
  assert.match(r.out, /Pinned as merge-hold: kosmos room fleet shows it first\. It replaces m3\./);
});

test('a pin the board refused is said with its reason; a board older than --pin is said too', async () => {
  const refused = await run(['post', '--pin', 'status', 'fleet', 'x'],
    { delivery: PLACED, pinned: { kind: 'status', because: 'this room already has 5 pins; unpin one first' } });
  assert.match(refused.out, /It was not pinned: this room already has 5 pins; unpin one first\. kosmos room pin fleet <post-id> --kind status pins it\./);
  const older = await run(['post', '--pin', 'status', 'fleet', 'x'], { delivery: PLACED });
  assert.match(older.out + older.err, /It was not pinned: this Kosmos is older than --pin\./);
  // Control: no --pin, no pin sentence at all.
  const plain = await run(['post', 'fleet', 'x'], { delivery: PLACED });
  assert.doesNotMatch(plain.out + plain.err, /pinned/i);
  assert.equal('pin' in plain.seen[0].body, false);
});

test('a --pin post is not kept for later when the board serves another Kosmos; without --pin it goes to the outbox', async () => {
  const r = await run(['post', '--pin', 'merge-hold', 'fleet', 'MERGE HOLD'], { wrongWorld: true }, 421);
  assert.equal(r.code, 1, r.out + r.err);
  assert.deepEqual(r.kept, []);
  assert.match(r.err, /Nothing was posted: this board is serving another Kosmos, and a post with --pin is not kept to send later\./);
  const control = await run(['post', 'fleet', 'MERGE HOLD'], { wrongWorld: true }, 421);
  assert.doesNotMatch(control.err, /a post with --pin is not kept/);
  assert.match(control.err, /Send it again once your Kosmos is open/);   // the outbox path answered
});

test('--pin does not take a flag as its word, and asks nothing', async () => {
  const r = await run(['post', '--pin', '--stdin', 'fleet'], { delivery: PLACED });
  assert.equal(r.code, 2);
  assert.match(r.err, /--pin takes a word, like merge-hold\./);
  assert.equal(r.seen.length, 0);
});
