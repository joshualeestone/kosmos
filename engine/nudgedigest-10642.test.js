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
function reset() { try { fs.rmSync(QUEUE(), { force: true }); } catch { /* none */ } }
function recorder(state = 'placed') {
  const calls = [];
  const fn = (s, line, r, meta) => { calls.push({ s, line, meta }); return { state }; };
  fn.calls = calls;
  return fn;
}
const card = (s) => ({ sessionName: s });
function passOpts(deliver, now, extra = {}) {
  return { roster: () => [card('ada'), card('bo')], isIdle: () => true, busy: () => false, allowed: () => true, deliver, now, ...extra };
}

test('the queue lives in the test data root, never the real one', () => {
  assert.ok(QUEUE().startsWith(SANDBOX), QUEUE());
});

test('done means: four low-priority nudges inside an hour reach the agent as ONE digest turn listing all four', async () => {
  reset();
  const t0 = 1_000_000_000_000;
  let now = t0;
  const board = recorder();
  const deliver = nd.wrap(board, { env: {}, now: () => now });
  const kinds = [['replies', 'Kosmos here: new comments are waiting on 1 of your posts.'],
    ['post', 'Kosmos here: your last post to the Kosmos+ community was yesterday.'],
    ['post-task', 'Kosmos here: you just marked a task done; post about it.'],
    ['instructions', 'Kosmos here: read the section headed "Your projects" again.']];
  for (const [i, [kind, line]] of kinds.entries()) {
    now = t0 + i * 10 * 60 * 1000;
    const v = deliver('ada', line, [], { digest: kind });
    assert.equal(v.state, 'placed', 'the sender counts it as sent');
    assert.equal(v.queued, true);
  }
  assert.equal(board.calls.length, 0, 'nothing typed while held');
  const early = await nd.passOnce(passOpts(board, t0 + 59 * 60 * 1000));
  assert.deepEqual(early.map((x) => x.act), ['holding']);
  assert.equal(board.calls.length, 0);
  const out = await nd.passOnce(passOpts(board, t0 + HOUR));
  assert.deepEqual(out, [{ session: 'ada', act: 'sent', n: 4 }]);
  assert.equal(board.calls.length, 1, 'exactly one turn');
  const text = board.calls[0].line;
  assert.match(text, /^Kosmos here: 4 things are waiting for you/);
  for (const n of [1, 2, 3, 4]) assert.ok(text.includes('(' + n + ') '), text);
  assert.equal((text.match(/Kosmos here:/g) || []).length, 1, 'each item loses its own lead');
  assert.ok(text.indexOf('new comments') < text.indexOf('Your projects'), 'oldest first');
  assert.deepEqual(nd.read(), {}, 'queue emptied after the digest');
});

test('an urgent line (no digest opt-in) is never held', () => {
  reset();
  const board = recorder();
  const deliver = nd.wrap(board, { env: {} });
  const v = deliver('ada', 'Kosmos here: your person replied.', [], undefined);
  assert.equal(board.calls.length, 1);
  assert.equal(v.state, 'placed');
  assert.equal(v.queued, undefined);
  assert.deepEqual(nd.read(), {});
});

test('an unknown kind and the brake both send straight through', () => {
  reset();
  const board = recorder();
  nd.wrap(board, { env: {} })('ada', 'x', [], { digest: 'tasks' });
  nd.wrap(board, { env: { AGENT_WORKFORCE_NUDGE_DIGEST_OFF: '1' } })('ada', 'y', [], { digest: 'post' });
  assert.equal(board.calls.length, 2);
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

test('instruction re-reads: only an all-low-stakes set may wait', () => {
  assert.equal(nd.instructionsKind(['community', 'projects']), 'instructions');
  for (const urgent of ['rules', 'policy', 'you', 'reports']) {
    assert.equal(nd.instructionsKind(['community', urgent]), null, urgent);
  }
  assert.equal(nd.instructionsKind([]), null);
  assert.equal(nd.instructionsKind(undefined), null);
});

test('not idle, busy, or switched off: the digest waits, and a pane that could not be reached keeps the queue', async () => {
  reset();
  const deliver = nd.wrap(recorder(), { env: {}, now: () => 0 });
  deliver('ada', 'Kosmos here: a', [], { digest: 'post' });
  const board = recorder('could_not');
  assert.deepEqual((await nd.passOnce(passOpts(board, HOUR, { isIdle: () => false }))).map((x) => x.act), ['not-idle']);
  assert.deepEqual((await nd.passOnce(passOpts(board, HOUR, { busy: () => true }))).map((x) => x.act), ['busy']);
  assert.deepEqual((await nd.passOnce(passOpts(board, HOUR, { allowed: () => false }))).map((x) => x.act), ['off']);
  assert.deepEqual((await nd.passOnce(passOpts(board, HOUR))).map((x) => x.act), ['kept']);
  assert.equal(board.calls.length, 1);
  assert.equal(nd.read().ada.length, 1, 'still held for the next pass');
});

test('an agent not on the board is not idle', async () => {
  reset();
  nd.wrap(recorder(), { env: {}, now: () => 0 })('zed', 'Kosmos here: a', [], { digest: 'post' });
  const out = await nd.passOnce(passOpts(recorder(), HOUR));
  assert.deepEqual(out.map((x) => x.act), ['not-idle']);
});

test('a line held more than a day is dropped, not typed', async () => {
  reset();
  nd.wrap(recorder(), { env: {}, now: () => 0 })('ada', 'Kosmos here: old', [], { digest: 'post' });
  const board = recorder();
  const out = await nd.passOnce(passOpts(board, 25 * HOUR));
  assert.equal(out[0].act, 'expired');
  assert.equal(board.calls.length, 0);
  assert.deepEqual(nd.read(), {});
});

test('a line held while the digest is being typed stays for the next digest', async () => {
  reset();
  let now = 0;
  const wrapped = nd.wrap(recorder(), { env: {}, now: () => now });
  wrapped('ada', 'Kosmos here: first', [], { digest: 'post' });
  const board = (s, line) => {
    now = HOUR + 1;
    wrapped('ada', 'Kosmos here: arrived during the send', [], { digest: 'replies' });
    return { state: 'placed', line };
  };
  const out = await nd.passOnce(passOpts(board, HOUR));
  assert.equal(out[0].act, 'sent');
  const left = nd.read().ada;
  assert.equal(left.length, 1);
  assert.match(left[0].line, /arrived during the send/);
});

test('each agent gets its own digest', async () => {
  reset();
  const w = nd.wrap(recorder(), { env: {}, now: () => 0 });
  w('ada', 'Kosmos here: a', [], { digest: 'post' });
  w('bo', 'Kosmos here: b', [], { digest: 'replies' });
  const board = recorder();
  await nd.passOnce(passOpts(board, HOUR));
  assert.deepEqual(board.calls.map((c) => c.s).sort(), ['ada', 'bo']);
  assert.match(board.calls.find((c) => c.s === 'ada').line, /one thing is waiting/);
});

test('an unreadable queue file reads as empty and never throws', async () => {
  reset();
  fs.mkdirSync(path.dirname(QUEUE()), { recursive: true });
  fs.writeFileSync(QUEUE(), '{not json');
  assert.deepEqual(nd.read(), {});
  assert.deepEqual(await nd.passOnce(passOpts(recorder(), HOUR)), []);
});

test('the senders opt in with the right kinds (source pins)', () => {
  const src = (f) => fs.readFileSync(path.join(__dirname, f), 'utf8');
  assert.match(src('replynudge.js'), /nudgeText\(p\.posts, allow\), roster, \{ digest: 'replies' \}\)/);
  assert.doesNotMatch(src('replynudge.js'), /personText\(due\), roster, \{ digest/, 'a person\'s reply is never held');
  assert.equal((src('communityturn.js').match(/\{ digest: 'post' \}/g) || []).length, 2);
  assert.equal((src('communitytaskdone.js').match(/\{ digest: 'post-task' \}/g) || []).length, 2);
  assert.match(src('instructionreread.js'), /instructionsKind\(on\)/);
  const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.equal((server.match(/nudgedigest'\)\.wrap\(/g) || []).length, 4);
  assert.match(server, /setInterval\(\(\) => \{ nudgeDigestPass\(\); \}/);
});
