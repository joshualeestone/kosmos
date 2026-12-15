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
const { withoutPostId } = require('./test-support/post-id-line');   // kosmos#11171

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
  return { code, out: withoutPostId(out), err: withoutPostId(err), seen };
}
const HELD = checked({ held: true, ambiguousNote: NOTE });
const board = (sentence, wake) => (b) => (b.check === true ? checked({ wouldWake: wake || [], ...(sentence ? { ambiguousNote: NOTE } : {}) })
  : b.hold_unreached === true && sentence ? HELD : { ...PLACED, ...(sentence ? { ambiguousNote: NOTE } : {}) });

test('a post naming someone it will not reach is told so, and is not sent: one request', async () => {
  const r = await run(['post', 'proj', 'Leo -> Josh: done'], board(true));
  assert.equal(r.code, 4);
  assert.equal(r.seen.length, 1);
  assert.equal(r.seen[0].hold_unreached, true);
  assert.deepEqual(r.err, ['Nothing was posted. Sent as it is, Kosmos would answer: ' + NOTE,
    'Correct it and post again, or post it as it is with --send-anyway (before the project id).']);
  assert.deepEqual(r.out, []);
});

test('CONTROL: nothing to say about it: sent in the same one request; every post carries the key', async () => {
  for (const text of ['Leo -> Kano: done', 'the lease is signed', 'Leo \u2192 Josh: done']) {
    const r = await run(['post', 'proj', text], board(false));
    assert.equal(r.code, 0, text);
    assert.equal(r.seen.length, 1, text);
    assert.equal(r.seen[0].hold_unreached, true, text);
    assert.deepEqual(r.out, ['Posted to proj. Everyone on it has it waiting.']);
  }
});

test('--send-anyway leaves the key off, and the note follows the post', async () => {
  const a = await run(['post', '--send-anyway', 'proj', 'Leo -> Josh: done'], board(true));
  assert.equal(a.code, 0);
  assert.equal(a.seen.length, 1);
  assert.equal('hold_unreached' in a.seen[0], false);
  assert.equal('check' in a.seen[0], false);
  assert.deepEqual(a.out, ['Posted to proj. Everyone on it has it waiting.', NOTE]);
});

test('--check says who would be woken and sends nothing', async () => {
  const some = await run(['post', '--check', 'proj', 'the lease is signed'], board(false, ['kano', 'mara']));
  assert.equal(some.code, 0);
  assert.equal(some.seen.length, 1);
  assert.equal(some.seen[0].check, true);
  assert.equal('hold_unreached' in some.seen[0], false);
  assert.deepEqual(some.out, ['Nothing was posted. Going by the names in it, this post would wake: kano, mara.']);
  const none = await run(['post', '--check', 'proj', 'Leo -> Josh: done'], board(true));
  assert.deepEqual(none.out, ['Nothing was posted. Going by the names in it, this post would wake no agent on this computer. To wake an agent, start with \'YourName -> Their Name:\', @-name them, or use @all; to answer the person, write plainly.',
    'Kosmos would also answer: ' + NOTE]);
  const paused = await run(['post', '--check', 'proj', '@all hello'], () => checked({ paused: true }));
  assert.deepEqual(paused.out, ['Nothing was posted. This post would wake no agent on this computer: the project\'s room is paused.']);
});

test('a board older than this ignores the keys and posts: read as the post', async () => {
  const r = await run(['post', 'proj', 'Leo -> Josh: done'], () => ({ ...PLACED, ambiguousNote: NOTE }));
  assert.equal(r.code, 0);
  assert.equal(r.seen.length, 1);
  assert.deepEqual(r.out, ['Posted to proj. Everyone on it has it waiting.', NOTE]);
  const c = await run(['post', '--check', 'proj', 'hello'], () => PLACED);
  assert.equal(c.seen.length, 1);
  assert.deepEqual(c.out, ['This Kosmos is older than --check, so it posted the message. What it said:', 'Posted to proj. Everyone on it has it waiting.']);
});

test('both flags together are refused before anything is asked', async () => {
  const both = await run(['post', '--check', '--send-anyway', 'proj', 'x'], () => PLACED);
  assert.equal(both.code, 2);
  assert.equal(both.seen.length, 0);
});

test('kosmos claim --say sends what it says with --send-anyway', () => {
  const src = require('node:fs').readFileSync(require.resolve('./tools/windows/kosmos-cli'), 'utf8');
  assert.match(src, /verbPost\(c, \['--send-anyway', '--stdin', project\]\)/);
});

test('review 2: --check on a board serving another Kosmos keeps nothing for later', async () => {
  const kept = []; const out = []; const err = [];
  const code = await cli.main(['post', '--check', 'proj', 'Leo -> Josh: done'], {
    env: { KOSMOS_AGENT_TOKEN: AGENT }, hook: hookStub, out: (s) => out.push(s), err: (s) => err.push(s),
    keepFromClient: (...a) => { kept.push(a); return 0; },
    fetch: async () => ({ status: 421, text: async () => JSON.stringify({ wrongWorld: true }) }),
  });
  assert.equal(code, 1, out.join('|') + err.join('|'));
  assert.deepEqual(kept, []);
  assert.match(err.join('\n'), /Nothing was posted, and nothing was checked/);
});

test('review 3: a --check that gets no answer says nothing was checked', async () => {
  const r = await run(['post', '--check', 'proj', 'Leo -> Kano: done'], () => null);
  assert.equal(r.code, 1);
  assert.match(r.err.join('\n'), /Nothing was posted, and nothing was checked: Kosmos did not answer/);
  assert.doesNotMatch(r.out.concat(r.err).join('\n'), /may have|still delivering/);
});
