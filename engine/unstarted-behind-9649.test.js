'use strict';
require('../test-support/tmpscope');   // #4273: this file's temp dirs are removed when it exits

/**
 * kosmos#9649 half 2: a reply-only turn was reported as never started and paged the person (Homer, 12-01 18:11 UTC).
 *
 * Homer's transcript (read on the box by Splinter) showed two shapes of a message written while a turn is open:
 *   1. queued: Claude Code dequeues it 33 ms after that turn ends and it runs as its own turn (18:03:03 -> 18:03:04.987);
 *   2. folded: Claude Code takes it into the running turn (a queue `remove`, no turn of its own: 18:01:00, 18:01:44).
 * A folded message the reader did not see taken stayed ready, took the credit for the NEXT message's turn (oldest first),
 * and that message was then reported as never started. Now a message written behind a turn is never reported; it is
 * credited, in write order, only to a turn opening within QUEUE_TAKE_MS of the result with no message written since,
 * and is otherwise taken to have been folded into that turn.
 *
 *   node --test engine/unstarted-behind-9649.test.js
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aw-unstarted-behind-9649-')));
const mk = (n) => { const d = path.join(SANDBOX, n); fs.mkdirSync(d, { recursive: true }); return d; };
process.env.AGENT_WORKFORCE_HOME = mk('home');
process.env.AGENT_WORKFORCE_DATA = mk('data');
process.env.AGENT_WORKFORCE_WORKERS = mk('workers');
process.env.AGENT_WORKFORCE_PROJECTS = mk('projects');

const test = require('node:test');
const assert = require('node:assert/strict');
const store = require('./store');
const ss = require('./win32streamstate');
const { assertSandboxedDataRoot } = require('../test-support/data-root-sandbox');

assertSandboxedDataRoot(SANDBOX, [store.ROOT]);

const init = { type: 'system', subtype: 'init' };
const reply = { type: 'assistant', message: { content: [{ type: 'text', text: 'ok' }] } };
const result = { type: 'result', is_error: false };

/** The real publisher on a clock the test moves; every deadline it arms is kept, and each fires at its own time. */
function rig(startIso) {
  const clock = { t: Date.parse(startIso) };
  const timers = [];
  const told = [];
  let last = null;
  const pub = ss.publisher('homer', {
    write: (rec) => { last = rec; return { ok: true }; }, clear: () => {},
    setTimer: (fn, ms) => { timers.push({ fn, at: clock.t + ms }); return null; },
    now: () => clock.t, onUnstarted: (u) => told.push(u),
  });
  /** Move to `iso`, firing every deadline that falls due on the way, in order. */
  const to = (iso) => {
    const target = Date.parse(iso);
    for (;;) {
      timers.sort((a, b) => a.at - b.at);
      const next = timers[0];
      if (!next || next.at > target) break;
      timers.shift();
      clock.t = next.at;
      next.fn();
    }
    clock.t = target;
  };
  pub.started(4242, 'sid-1');
  return { pub, to, told, last: () => last };
}

/** Homer, 12-01 17:58 to 18:11 UTC, as the transcript shows it; `folds` says whether the 18:01 folds are seen as joins. */
function homer(r) {
  const { pub, to } = r;
  to('2026-12-01T17:58:55.702Z'); pub.wrote();
  to('2026-12-01T17:58:55.758Z'); pub.event(init); pub.event(reply);
  to('2026-12-01T17:59:56.419Z'); pub.event(result);
  to('2026-12-01T18:00:59.715Z'); pub.wrote();
  to('2026-12-01T18:00:59.746Z'); pub.event(init); pub.event(reply);
  to('2026-12-01T18:01:00.143Z'); pub.wrote();        // folded into the running turn (queue `remove` 18:01:06)
  to('2026-12-01T18:01:44.332Z'); pub.wrote();        // folded too (queue `remove` 18:01:47); no tool boundary seen
  to('2026-12-01T18:02:03.091Z'); pub.event(result);
  to('2026-12-01T18:03:02.733Z'); pub.wrote();
  to('2026-12-01T18:03:02.771Z'); pub.event(init); pub.event(reply);
  to('2026-12-01T18:03:03.138Z'); pub.wrote();        // queued behind the open turn
  to('2026-12-01T18:03:04.954Z'); pub.event(result);
  to('2026-12-01T18:03:04.987Z'); pub.event(init);    // dequeued 33 ms later: its own turn
  pub.event(reply);
  to('2026-12-01T18:05:18.472Z'); pub.event(result);
  to('2026-12-01T18:06:06.589Z'); pub.wrote();        // the 18:06 message
  to('2026-12-01T18:06:06.618Z'); pub.event(init);
  to('2026-12-01T18:06:08.103Z'); pub.event(reply);
  to('2026-12-01T18:06:08.594Z'); pub.event(result);
  to('2026-12-01T18:20:00.000Z');                     // well past every deadline
}

test('#9649: Homer 17:58 to 18:11, with two messages folded where the reader saw no join: nothing is reported', () => {
  const r = rig('2026-12-01T17:58:00Z');
  homer(r);
  assert.deepEqual(r.told, [], 'no "taken in and never started" (before: count 1 at 18:11:08.594, the page)');
  assert.equal(r.last().unstarted, undefined);
});

test('#9649 shape 1: a message queued behind a turn runs as the next turn, 33 ms after it, and is credited; so is the one after', () => {
  const r = rig('2026-12-01T18:03:00Z');
  const { pub, to } = r;
  pub.wrote(); pub.event(init);
  to('2026-12-01T18:03:01.000Z'); pub.wrote();        // behind
  to('2026-12-01T18:03:02.000Z'); pub.event(result);
  to('2026-12-01T18:03:02.033Z'); pub.event(init); pub.event(reply);
  to('2026-12-01T18:04:00.000Z'); pub.event(result);
  to('2026-12-01T18:05:00.000Z'); pub.wrote(); pub.event(init); pub.event(reply);
  to('2026-12-01T18:05:02.000Z'); pub.event(result);
  to('2026-12-01T18:20:00.000Z');
  assert.deepEqual(r.told, []);
  // Review 2: credited, not just dropped: a process that dies 5 s into the queued message's turn loses that message.
  const q = rig('2026-12-01T18:03:00Z');
  q.pub.wrote(); q.pub.event(init);
  q.to('2026-12-01T18:03:01.000Z'); q.pub.wrote();
  q.to('2026-12-01T18:03:02.000Z'); q.pub.event(result);
  q.to('2026-12-01T18:03:02.033Z'); q.pub.event(init);
  q.to('2026-12-01T18:03:07.000Z'); q.pub.stopped(); q.pub.started(5151, 'sid-1');
  assert.equal(q.last().unstarted && q.last().unstarted.count, 1, 'the queued message started its turn and died with it');
});

test('#9649 review 2: a fresh message written just after a result takes its own turn, even with a folded one behind', () => {
  const r = rig('2026-12-01T18:00:00Z');
  const { pub, to } = r;
  pub.wrote(); pub.event(init);
  to('2026-12-01T18:00:01.000Z'); pub.wrote();                            // folded into the running turn
  to('2026-12-01T18:00:02.000Z'); pub.event(reply); pub.event(result);
  to('2026-12-01T18:00:02.300Z'); pub.wrote();                            // X, 300 ms later, into the idle agent
  to('2026-12-01T18:00:02.330Z'); pub.event(init); pub.event(reply);      // X's turn, 330 ms after the result
  to('2026-12-01T18:00:04.000Z'); pub.event(result);
  to('2026-12-01T18:20:00.000Z');
  assert.deepEqual(r.told, [], 'X is not reported as never started');
});

test('#9649 review 3: two messages queued into an idle agent, then one folded unseen: the second queued turn is the second message\'s', () => {
  const r = rig('2026-12-01T18:00:00Z');
  const { pub, to } = r;
  pub.wrote(); pub.wrote();                                               // m1, m2 back to back into the idle agent
  to('2026-12-01T18:00:00.030Z'); pub.event(init);                        // T1: m1
  to('2026-12-01T18:00:01.000Z'); pub.wrote();                            // m3, folded into T1 where the reader saw no join
  to('2026-12-01T18:00:02.000Z'); pub.event(reply); pub.event(result);
  to('2026-12-01T18:00:02.040Z'); pub.event(init); pub.event(reply);      // T2: m2 (write order), not m3
  to('2026-12-01T18:00:04.000Z'); pub.event(result);
  to('2026-12-01T18:20:00.000Z');
  assert.deepEqual(r.told, [], 'm2 ran in T2 and is not reported; m3 was folded and is never reported');
});

test('#9649 review 3: a queued message whose turn opens 1.5 s after the result (a slow box) and then dies is still lost', () => {
  const r = rig('2026-12-01T18:00:00Z');
  const { pub, to } = r;
  pub.wrote(); pub.event(init);
  to('2026-12-01T18:00:01.000Z'); pub.wrote();                            // queued behind
  to('2026-12-01T18:00:02.000Z'); pub.event(result);
  to('2026-12-01T18:00:03.500Z'); pub.event(init);                        // its turn, 1.5 s late
  to('2026-12-01T18:00:04.100Z'); pub.stopped(); pub.started(5151, 'sid-1');
  assert.equal(r.last().unstarted && r.last().unstarted.count, 1, 'died 0.6 s into its turn: lost');
});

test('#9649 review 3: a fresh write in the same millisecond as the result is fresh', () => {
  const r = rig('2026-12-01T18:00:00Z');
  const { pub, to } = r;
  pub.wrote(); pub.event(init);
  to('2026-12-01T18:00:01.000Z'); pub.wrote();                            // folded into the turn
  to('2026-12-01T18:00:02.000Z'); pub.event(reply); pub.event(result); pub.wrote();   // X at the result's own millisecond
  to('2026-12-01T18:00:02.030Z'); pub.event(init); pub.event(reply);
  to('2026-12-01T18:00:04.000Z'); pub.event(result);
  to('2026-12-01T18:20:00.000Z');
  assert.deepEqual(r.told, [], 'X took its own turn; nothing reported');
});

test('#9649 shape 2: messages folded into a running turn are never reported, and do not take the next message\'s turn', () => {
  const r = rig('2026-12-01T18:00:00Z');
  const { pub, to } = r;
  pub.wrote(); pub.event(init);
  to('2026-12-01T18:00:01.000Z'); pub.wrote();
  to('2026-12-01T18:00:30.000Z'); pub.wrote();
  to('2026-12-01T18:01:00.000Z'); pub.event(reply); pub.event(result);   // both folded: no turn of their own
  to('2026-12-01T18:03:00.000Z'); pub.wrote();                            // a new message, 2 minutes later
  to('2026-12-01T18:03:00.030Z'); pub.event(init); pub.event(reply);
  to('2026-12-01T18:03:02.000Z'); pub.event(result);
  to('2026-12-01T18:20:00.000Z');
  assert.deepEqual(r.told, [], 'neither the folded ones nor the new one is reported');
});

test('#9649 CONTROL: a message written into an idle agent whose turn never opens is still reported', () => {
  const r = rig('2026-12-01T18:00:00Z');
  const { pub, to } = r;
  pub.wrote(); pub.event(init); pub.event(reply);
  to('2026-12-01T18:00:05.000Z'); pub.event(result);
  to('2026-12-01T18:01:00.000Z'); pub.wrote();        // into the idle agent; no turn ever opens
  to('2026-12-01T18:20:00.000Z');
  assert.equal(r.told.length, 1);
  assert.equal(r.told[0].count, 1);
});

test('#9649: a process that dies within QUEUE_TAKE_MS of a turn ending loses the message queued behind it; one dying later does not', () => {
  for (const [after, lost] of [[300, true], [3000, false], [15000, false]]) {
    const r = rig('2026-12-01T18:00:00Z');
    const { pub, to } = r;
    pub.wrote(); pub.event(init);
    to('2026-12-01T18:00:01.000Z'); pub.wrote();      // behind
    to('2026-12-01T18:00:02.000Z'); pub.event(result);
    r.to(new Date(Date.parse('2026-12-01T18:00:02.000Z') + after).toISOString());
    pub.stopped(); pub.started(5151, 'sid-1');
    const u = r.last().unstarted;
    if (lost) assert.equal(u && u.count, 1, 'died ' + after + ' ms after the turn: the queued message was lost with it');
    else assert.equal(u, undefined, 'died ' + after + ' ms after the turn: the message behind it had been folded and ran');
  }
});

test('#9649 review 4: a clock stepped back between a result and the next write does not hide that write', () => {
  const r = rig('2026-12-01T18:00:00Z');
  const { pub, to } = r;
  pub.wrote(); pub.event(init);
  to('2026-12-01T18:00:01.000Z'); pub.wrote();                            // folded into the turn
  to('2026-12-01T18:00:02.000Z'); pub.event(reply); pub.event(result);
  to('2026-12-01T18:00:01.500Z');                                         // Windows time sync steps the clock back 0.5 s
  pub.wrote();                                                            // X, stamped before the result by the clock
  to('2026-12-01T18:00:01.530Z'); pub.event(init); pub.event(reply);      // X's turn
  to('2026-12-01T18:00:03.000Z'); pub.event(result);
  to('2026-12-01T18:20:00.000Z');
  assert.deepEqual(r.told, [], 'X ran and is not reported');
});

test('#9649 review 4: a folded message is not credited to a wake-up turn long after, so a stop then reports nothing', () => {
  const r = rig('2026-12-01T18:00:00Z');
  const { pub, to } = r;
  pub.wrote(); pub.event(init);
  to('2026-12-01T18:00:01.000Z'); pub.wrote();                            // folded
  to('2026-12-01T18:00:02.000Z'); pub.event(reply); pub.event(result);
  to('2026-12-01T18:01:02.000Z'); pub.event(init);                        // a wake-up turn a minute later, no message
  to('2026-12-01T18:01:07.000Z'); pub.stopped(); pub.started(5151, 'sid-1');
  assert.equal(r.last().unstarted, undefined, 'the folded message ran; nothing is lost');
});

test('#9649 review 4: at the deadline, only the fresh message that never started is reported, not a folded one with it', () => {
  const r = rig('2026-12-01T18:00:00Z');
  const { pub, to } = r;
  pub.wrote(); pub.event(init);
  to('2026-12-01T18:00:01.000Z'); pub.wrote();                            // folded
  to('2026-12-01T18:00:02.000Z'); pub.event(reply); pub.event(result);
  to('2026-12-01T18:00:05.000Z'); pub.wrote();                            // X, into the idle agent; no turn ever opens
  to('2026-12-01T18:20:00.000Z');
  assert.equal(r.told.length, 1);
  assert.deepEqual({ since: r.told[0].since, count: r.told[0].count }, { since: '2026-12-01T18:00:05.000Z', count: 1 });
});

test('#9649 review 5: QUEUE_TAKE_MS is the line: a turn 1.9 s after the result is the queued message\'s, 2.1 s is not', () => {
  for (const [lag, lost] of [[1900, true], [2100, false]]) {
    const r = rig('2026-12-01T18:00:00Z');
    const { pub, to } = r;
    pub.wrote(); pub.event(init);
    to('2026-12-01T18:00:01.000Z'); pub.wrote();                          // behind
    to('2026-12-01T18:00:02.000Z'); pub.event(result);
    r.to(new Date(Date.parse('2026-12-01T18:00:02.000Z') + lag).toISOString()); pub.event(init);
    r.to(new Date(Date.parse('2026-12-01T18:00:02.000Z') + lag + 3000).toISOString()); pub.stopped(); pub.started(5151, 'sid-1');
    const u = r.last().unstarted;
    if (lost) assert.equal(u && u.count, 1, lag + ' ms: credited to that turn, died with it');
    else assert.equal(u, undefined, lag + ' ms: a later turn is not its; it was folded and ran');
  }
});

test('#9649 review 5: two queued behind a turn, the process dies in the first one\'s turn: the second is still counted', () => {
  for (const [into, count] of [[5000, 2], [60000, 1]]) {
    const r = rig('2026-12-01T18:00:00Z');
    const { pub, to } = r;
    pub.wrote(); pub.event(init);
    to('2026-12-01T18:00:01.000Z'); pub.wrote();                          // m2, behind T1
    to('2026-12-01T18:00:01.500Z'); pub.wrote();                          // m3, behind T1
    to('2026-12-01T18:00:02.000Z'); pub.event(result);
    to('2026-12-01T18:00:02.040Z'); pub.event(init);                      // T2: m2
    r.to(new Date(Date.parse('2026-12-01T18:00:02.040Z') + into).toISOString()); pub.stopped(); pub.started(5151, 'sid-1');
    const u = r.last().unstarted;
    assert.equal(u && u.count, count, 'died ' + into + ' ms into T2: m3 never ran' + (count === 2 ? ', and m2 died with it' : ''));
  }
});

test('#9649 review 6: two written back to back and one during the first turn; death in the second\'s turn counts both left', () => {
  const r = rig('2026-12-01T18:00:00Z');
  const { pub, to } = r;
  pub.wrote(); pub.wrote();                                               // m1, m2 into the idle agent
  to('2026-12-01T18:00:00.030Z'); pub.event(init);                        // T1: m1
  to('2026-12-01T18:00:01.000Z'); pub.wrote();                            // m3, during T1
  to('2026-12-01T18:00:02.000Z'); pub.event(reply); pub.event(result);
  to('2026-12-01T18:00:02.040Z'); pub.event(init);                        // T2: m2
  to('2026-12-01T18:00:07.040Z'); pub.stopped(); pub.started(5151, 'sid-1');
  assert.equal(r.last().unstarted && r.last().unstarted.count, 2, 'm2 died in its turn, m3 was queued behind it');
});

test('#9649 review 6: two written back to back, the second folded unseen into the first\'s turn: a later message is not reported', () => {
  const r = rig('2026-12-01T18:00:00Z');
  const { pub, to } = r;
  pub.wrote(); pub.wrote();                                               // m1, m2 into the idle agent
  to('2026-12-01T18:00:00.030Z'); pub.event(init);                        // T1: m1 (m2 folded into it, unseen)
  to('2026-12-01T18:00:05.000Z'); pub.event(reply); pub.event(result);
  to('2026-12-01T18:01:05.000Z'); pub.wrote();                            // X, a minute later
  to('2026-12-01T18:01:05.030Z'); pub.event(init); pub.event(reply);
  to('2026-12-01T18:01:07.000Z'); pub.event(result);
  to('2026-12-01T18:20:00.000Z');
  assert.deepEqual(r.told, [], 'X ran and is not reported; m2 was folded and is not reported');
});

test('#9649 review 7: a stray result with no turn open does not make a fresh message look written before it', () => {
  const r = rig('2026-12-01T18:00:00Z');
  const { pub, to } = r;
  pub.wrote(); pub.event(init);
  to('2026-12-01T18:00:01.000Z'); pub.wrote();                            // B, behind the turn
  to('2026-12-01T18:00:02.000Z'); pub.event(result);
  to('2026-12-01T18:00:02.100Z'); pub.wrote();                            // F, fresh, into the idle agent
  to('2026-12-01T18:00:02.150Z'); pub.event(result);                      // a stray main result, no turn open
  to('2026-12-01T18:00:02.200Z'); pub.event(init);                        // F's turn (B was folded)
  to('2026-12-01T18:00:05.200Z'); pub.stopped(); pub.started(5151, 'sid-1');
  assert.equal(r.last().unstarted && r.last().unstarted.count, 1, 'F died in its own turn; B was folded and is not counted');
});
