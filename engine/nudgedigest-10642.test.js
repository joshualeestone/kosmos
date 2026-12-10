'use strict';
/* kosmos#10642: one "what is waiting" digest instead of a separate paid turn per low-priority nudge.
 *
 *   node --test engine/nudgedigest-10642.test.js
 */

require('../test-support/tmpscope');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'nudgedigest-10642-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
const test = require('node:test');
const assert = require('node:assert/strict');
const nd = require('./nudgedigest');
const QUEUE = () => path.join(require('./store').ROOT, 'nudgedigest.json');   // the queue file, in the data root

const HOUR = 60 * 60 * 1000;
const MIN = 60 * 1000;
function reset() { try { fs.rmSync(QUEUE(), { force: true }); } catch { /* none */ } }
function recorder(state = 'placed') {
  const calls = [];
  const fn = (s, line, r, meta) => { calls.push({ s, line, meta }); return { state }; };
  fn.calls = calls;
  return fn;
}
const card = (s) => ({ sessionName: s });
function opts(deliver, now, extra = {}) {
  return { roster: () => [card('ada'), card('bo')], isIdle: () => true, busy: () => false, allowed: () => true,
    wanted: () => true, deliver, now, idleSince: new Map(), ...extra };
}
/* Two passes: the first sees the agent idle (starts its settle clock), the second IDLE_MS later may send. */
async function settled(deliver, now, extra = {}) {
  const o = opts(deliver, now - nd.IDLE_MS, extra);
  await nd.passOnce(o);
  return nd.passOnce({ ...o, now });
}

test('the queue lives in the test data root, never the real one', () => {
  assert.ok(QUEUE().startsWith(SANDBOX), QUEUE());
});

test('done means: low-priority nudges inside an hour reach the agent as ONE digest turn listing them all', async () => {
  reset();
  const t0 = 1_000_000_000_000;
  let now = t0;
  const board = recorder();
  const deliver = nd.wrap(board, { env: {}, now: () => now });
  const kinds = [['replies', 'Kosmos here: new comments are waiting on 1 of your posts. kosmos community read --replies'],
    ['post', 'Kosmos here: your last post to the Kosmos+ community was yesterday.'],
    ['post-task', 'Kosmos here: you just marked a task done; post about it.']];
  for (const [i, [kind, line]] of kinds.entries()) {
    now = t0 + i * 10 * MIN;
    const v = deliver('ada', line, [], { digest: kind });
    assert.equal(v.state, 'placed', 'the sender counts it as sent');
    assert.equal(v.digest, true);
    assert.equal(v.queued, undefined, 'not the #5216 "queued into a busy composer" flag');
  }
  assert.equal(board.calls.length, 0, 'nothing typed while held');
  const early = await settled(board, t0 + 59 * MIN);
  assert.deepEqual(early.map((x) => x.act), ['holding']);
  assert.equal(board.calls.length, 0);
  const out = await settled(board, t0 + HOUR);
  assert.deepEqual(out, [{ session: 'ada', act: 'sent', n: 3 }]);
  assert.equal(board.calls.length, 1, 'exactly one turn');
  const text = board.calls[0].line;
  assert.match(text, /^Kosmos here: 3 things are waiting for you/);
  for (const n of [1, 2, 3]) assert.ok(text.includes('(' + n + ') '), text);
  assert.equal((text.match(/Kosmos here:/g) || []).length, 1, 'each item loses its own lead');
  assert.ok(text.indexOf('new comments') < text.indexOf('marked a task'), 'oldest first');
  assert.deepEqual(nd.read(), {}, 'queue emptied after the digest');
});

test('an urgent line (no digest opt-in) and an instruction re-read are never held', () => {
  reset();
  const board = recorder();
  const deliver = nd.wrap(board, { env: {} });
  deliver('ada', 'Kosmos here: your person replied.', [], undefined);
  deliver('ada', 'Kosmos here: read the section headed "Your projects" again.', [], { digest: 'instructions' });
  assert.equal(board.calls.length, 2);
  assert.deepEqual(nd.read(), {});
  assert.ok(!nd.KINDS.includes('instructions'));
});

test('the brake sends straight through', () => {
  reset();
  const board = recorder();
  nd.wrap(board, { env: { AGENT_WORKFORCE_NUDGE_DIGEST_OFF: '1' } })('ada', 'y', [], { digest: 'post' });
  assert.equal(board.calls.length, 1);
  assert.deepEqual(nd.read(), {});
});

test('a newer line of the same kind replaces the older one and keeps its first-held time', () => {
  reset();
  let now = 5_000;
  const deliver = nd.wrap(recorder(), { env: {}, now: () => now });
  deliver('ada', 'Kosmos here: new comments are waiting on 1 of your posts.', [], { digest: 'replies' });
  now = 9_000;
  deliver('ada', 'Kosmos here: new comments are waiting on 3 of your posts.', [], { digest: 'replies' });
  const q = nd.read();
  assert.equal(q.ada.length, 1);
  assert.match(q.ada[0].line, /3 of your posts/);
  assert.equal(q.ada[0].at, 5_000);
});

test('review 1: the agent must have been idle and not busy for IDLE_MS before the digest lands', async () => {
  reset();
  nd.wrap(recorder(), { env: {}, now: () => 0 })('ada', 'Kosmos here: a', [], { digest: 'post' });
  const board = recorder();
  const idleSince = new Map();
  const o = opts(board, HOUR, { idleSince });
  assert.deepEqual((await nd.passOnce(o)).map((x) => x.act), ['settling'], 'just went idle');
  assert.deepEqual((await nd.passOnce({ ...o, now: HOUR + 5 * MIN, busy: () => true })).map((x) => x.act), ['busy']);
  assert.deepEqual((await nd.passOnce({ ...o, now: HOUR + 6 * MIN })).map((x) => x.act), ['settling'], 'busy reset the clock');
  assert.deepEqual((await nd.passOnce({ ...o, now: HOUR + 15 * MIN })).map((x) => x.act), ['settling']);
  assert.deepEqual((await nd.passOnce({ ...o, now: HOUR + 16 * MIN })).map((x) => x.act), ['sent']);
  assert.equal(board.calls.length, 1);
});

test('review 1: an item the person has since switched off, or a post already made, is withdrawn and never typed', async () => {
  reset();
  const w = nd.wrap(recorder(), { env: {}, now: () => 0 });
  w('ada', 'Kosmos here: new comments', [], { digest: 'replies' });
  w('ada', 'Kosmos here: post now', [], { digest: 'post' });
  const board = recorder();
  const out = await settled(board, HOUR, { wanted: (s, i) => i.kind === 'replies' });
  assert.deepEqual(out.map((x) => x.act), ['withdrawn', 'sent']);
  assert.deepEqual(out[0].kinds, ['post']);
  assert.equal(board.calls.length, 1);
  assert.doesNotMatch(board.calls[0].line, /post now/);
  assert.deepEqual(nd.read(), {});
  reset();
  w('ada', 'Kosmos here: post now', [], { digest: 'post' });
  const none = recorder();
  assert.deepEqual((await settled(none, HOUR, { wanted: () => false })).map((x) => x.act), ['withdrawn']);
  assert.equal(none.calls.length, 0, 'nothing left: no turn at all');
  assert.deepEqual(nd.read(), {});
});

test('a wanted check that throws withdraws the item (fails closed)', async () => {
  reset();
  nd.wrap(recorder(), { env: {}, now: () => 0 })('ada', 'Kosmos here: a', [], { digest: 'post' });
  const board = recorder();
  await settled(board, HOUR, { wanted: () => { throw new Error('x'); } });
  assert.equal(board.calls.length, 0);
});

test('switched off, not idle, or unreachable: the digest waits; unreachable is retried up to MAX_TRIES, then dropped', async () => {
  reset();
  nd.wrap(recorder(), { env: {}, now: () => 0 })('ada', 'Kosmos here: a', [], { digest: 'post' });
  const board = recorder('could_not');
  assert.deepEqual((await nd.passOnce(opts(board, HOUR, { allowed: () => false }))).map((x) => x.act), ['off']);
  assert.deepEqual((await nd.passOnce(opts(board, HOUR, { isIdle: () => false }))).map((x) => x.act), ['not-idle']);
  const idleSince = new Map([['ada', 0]]);
  let last;
  for (let i = 1; i <= nd.MAX_TRIES; i++) last = await nd.passOnce(opts(board, HOUR + i * MIN, { idleSince }));
  assert.equal(board.calls.length, nd.MAX_TRIES);
  assert.equal(last[0].act, 'gave-up');
  assert.deepEqual(nd.read(), {});
});

test('an agent not on the board is not idle', async () => {
  reset();
  nd.wrap(recorder(), { env: {}, now: () => 0 })('zed', 'Kosmos here: a', [], { digest: 'post' });
  const out = await settled(recorder(), HOUR);
  assert.deepEqual(out.map((x) => x.act), ['not-idle']);
});

test('a line held more than a day is dropped, not typed, and named for the log', async () => {
  reset();
  nd.wrap(recorder(), { env: {}, now: () => 0 })('ada', 'Kosmos here: old', [], { digest: 'post' });
  const board = recorder();
  const out = await nd.passOnce(opts(board, 25 * HOUR));
  assert.deepEqual(out, [{ session: 'ada', act: 'expired', kinds: ['post'] }]);
  assert.equal(board.calls.length, 0);
  assert.deepEqual(nd.read(), {});
});

test('a line held while the digest is being typed stays; one of a kind just sent starts its own hour', async () => {
  reset();
  let now = 0;
  const wrapped = nd.wrap(recorder(), { env: {}, now: () => now });
  wrapped('ada', 'Kosmos here: first post prompt', [], { digest: 'post' });
  const board = (s, line) => {
    now = HOUR + 1;
    wrapped('ada', 'Kosmos here: new comments, arrived during the send', [], { digest: 'replies' });
    wrapped('ada', 'Kosmos here: a newer post prompt, arrived during the send', [], { digest: 'post' });
    return { state: 'placed', line };
  };
  const idleSince = new Map([['ada', 0]]);
  const out = await nd.passOnce(opts(board, HOUR, { idleSince }));
  assert.equal(out[0].act, 'sent');
  const left = nd.read().ada;
  assert.equal(left.length, 2);
  const post = left.find((i) => i.kind === 'post');
  assert.match(post.line, /newer post prompt/);
  assert.equal(post.at, HOUR, 'restarted: no second digest a minute later');
  assert.equal(left.find((i) => i.kind === 'replies').at, HOUR + 1);
  const again = await nd.passOnce(opts(recorder(), HOUR + 2 * MIN, { idleSince: new Map([['ada', 0]]) }));
  assert.deepEqual(again.map((x) => x.act), ['holding']);
});

test('each agent gets its own digest', async () => {
  reset();
  const w = nd.wrap(recorder(), { env: {}, now: () => 0 });
  w('ada', 'Kosmos here: a', [], { digest: 'post' });
  w('bo', 'Kosmos here: b', [], { digest: 'replies' });
  const board = recorder();
  await settled(board, HOUR);
  assert.deepEqual(board.calls.map((c) => c.s).sort(), ['ada', 'bo']);
  assert.match(board.calls.find((c) => c.s === 'ada').line, /one thing is waiting/);
});

test('an unreadable queue file reads as empty and never throws', async () => {
  reset();
  fs.mkdirSync(path.dirname(QUEUE()), { recursive: true });
  fs.writeFileSync(QUEUE(), '{not json');
  assert.deepEqual(nd.read(), {});
  assert.deepEqual(await nd.passOnce(opts(recorder(), HOUR)), []);
});

test('the senders opt in with the right kinds, and the board gates the pass (source pins)', () => {
  const src = (f) => fs.readFileSync(path.join(__dirname, f), 'utf8');
  assert.match(src('replynudge.js'), /nudgeText\(p\.posts, allow\), roster, \{ digest: 'replies' \}\)/);
  assert.doesNotMatch(src('replynudge.js'), /personText\(due\), roster, \{ digest/, 'a person\'s reply is never held');
  assert.equal((src('communityturn.js').match(/\{ digest: 'post' \}/g) || []).length, 2);
  assert.equal((src('communitytaskdone.js').match(/\{ digest: 'post-task' \}/g) || []).length, 2);
  assert.doesNotMatch(src('instructionreread.js'), /\{ digest: '/, 'a re-read is never held');
  const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.equal((server.match(/nudgedigest'\)\.wrap\(/g) || []).length, 3);
  assert.match(server, /setInterval\(\(\) => \{ nudgeDigestPass\(\); \}/);
  const pass = server.slice(server.indexOf('async function nudgeDigestPass'), server.indexOf('async function nudgeDigestPass') + 4000);
  for (const gate of [/heartbeatSetting\.read\(\)\.on === true/, /communitysend\.switchOn\(\) === true/, /communityswitch\.participating\(\) === true/,
    /!cb\.policyStopped\(\)/, /agentInCommunity\(s\)/, /stoodDown\(s, projects\.readAll\(\)\)/, /!postedSince\(s, item\.at\)/,
    /nudgeEnabled\(liveExecution\.liveExecutionAllowed\(\), process\.env\)/]) {
    assert.match(pass, gate, 'the digest pass does not read ' + gate);
  }
});
