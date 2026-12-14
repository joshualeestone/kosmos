'use strict';
require('../test-support/tmpscope');   // kosmos#4273: every temp folder this file makes is removed when it exits
/* kosmos#9561: the Windows hold keeper on its own, with a fake kept store, board and timers. The whole-supervisor
 * contract stays engine/win32codexsup.signedout-5948.test.js; these pin the transitions, and the three items #5948's
 * round 8 left for this refactor.
 *   node --test engine/win32holdkeeper.test.js */
const test = require('node:test');
const assert = require('node:assert/strict');
const hk = require('./win32holdkeeper');

const flush = async () => { for (let i = 0; i < 6; i++) await new Promise((r) => setImmediate(r)); };

/* A keeper with everything it touches faked. `load` is what the kept file reads as; the board answers `boardAnswer`
   and `standing`. Timers never run on their own: `fire(t)` runs one. */
function rig(opts = {}) {
  const queue = opts.queue || [];
  const said = [];
  const throwOn = opts.throwOn || null;
  const saved = [];
  const reports = [];
  const timers = new Set();
  const cleared = [];
  let load = opts.load || { ok: true, parts: [], kind: null, owed: false };
  let turning = false;
  let isRunning = true;
  const held = [];   // slowBoard: board writes waiting to be answered, in order
  let pumps = 0;
  let onPump = null;
  const kept = {
    load: () => load,
    save: (name, parts, kind, owed) => { saved.push({ parts: parts.slice(), kind, owed }); return { ok: true }; },
    clear: () => ({ ok: true }),
    setAside: (name, parts) => ({ ok: true, file: 'aside-' + parts.length + '.json' }),
  };
  const board = {
    report: (r) => { reports.push(r); const answer = opts.boardAnswer || { ok: true };
      return opts.slowBoard ? new Promise((done) => held.push(() => done(answer))) : Promise.resolve(answer); },
    standing: async () => (Object.hasOwn(opts, 'standing') ? opts.standing : { found: true, state: 'blocked', on: hk.SIGNED_OUT_ON }),
  };
  const keeper = hk.createHoldKeeper({
    name: 'gem', runner: 'gemini', keeps: opts.keeps !== false, kept, board, queue,
    say: (action, because) => { said.push({ action, because }); if (action === throwOn) throw new Error('log threw'); },
    isRunning: () => isRunning, isTurning: () => turning, pump: () => { pumps += 1; if (onPump) onPump(); },
    setTimeout: (fn, ms, tag) => { const t = { fn, ms, tag }; timers.add(t); return t; },
    clearTimeout: (t) => { if (timers.delete(t)) cleared.push(t); },
  });
  return {
    keeper, queue, said, saved, reports, timers, cleared,
    setLoad: (k) => { load = k; },
    setTurning: (v) => { turning = v; },
    setRunning: (v) => { isRunning = v; },
    answerNext: () => held.shift()(),
    pumps: () => pumps,
    onPump: (fn) => { onPump = fn; },
    fire: (t) => { timers.delete(t); t.fn(); },
    only: () => { assert.equal(timers.size, 1, 'exactly one timer is armed'); return [...timers][0]; },
  };
}

test('kosmos#9561: a held turn keeps its batch, tells the board once, and holds the queue until the retry timer fires', async () => {
  const r = rig({ queue: ['later'] });
  assert.equal(r.keeper.state(), 'released');
  assert.equal(r.keeper.mayRun(), true, 'CONTROL: released, a turn may run');
  r.keeper.beginTurn(['m1']);
  r.keeper.turnHeld('signedOut', ['m1'], { because: 'not signed in' });
  await flush();
  assert.equal(r.keeper.state(), 'held');
  assert.deepEqual(r.queue, ['m1', 'later'], 'the batch went back at the front');
  assert.deepEqual(r.saved.at(-1), { parts: ['m1', 'later'], kind: 'signedOut', owed: true }, 'kept on disk, a clear owed');
  assert.equal(r.reports.length, 1);
  assert.deepEqual([r.reports[0].state, r.reports[0].on, r.reports[0].text], ['blocked', hk.SIGNED_OUT_ON, 'not signed in']);
  assert.equal(r.keeper.mayRun(), false, 'held: no turn until the retry');
  const t = r.only();
  assert.equal(t.ms, hk.RETRY_MS, 'signed out retries on its own interval');
  /* The supervisor's pump asks mayRun inside the timer's pump call; a due retry not used there is dropped again. */
  let ran = null;
  r.onPump(() => { ran = r.keeper.mayRun(); });
  r.fire(t);
  assert.equal(r.pumps(), 1, 'the retry pumps');
  assert.equal(ran, true, 'and that pump may run the retry');
});

test('kosmos#9561: the same reason again is the same spell (no second line); the other reason is a new spell on its own interval', async () => {
  const r = rig();
  r.keeper.beginTurn(['a']);
  r.keeper.turnHeld('signedOut', ['a'], null);
  await flush();
  r.keeper.beginTurn(r.queue.splice(0));
  r.keeper.turnHeld('signedOut', ['a'], null);
  await flush();
  assert.equal(r.reports.length, 1, 'one line per spell');
  assert.equal(r.keeper.snapshot().spell, 1);
  const before = r.only();
  r.keeper.beginTurn(r.queue.splice(0));
  r.keeper.turnHeld('quota', ['a'], null);
  await flush();
  assert.equal(r.keeper.snapshot().spell, 2, 'a new spell');
  assert.equal(r.reports.length, 2, 'with its own line');
  assert.equal(r.reports[1].on, hk.RATE_LIMIT_ON);
  assert.ok(r.cleared.includes(before), 'the old spell\'s timer was cancelled');
  assert.equal(r.only().ms, hk.QUOTA_RETRY_MS);
});

test('kosmos#9561: a retry that gets through ends the spell, clears the line, and drains what is still waiting', async () => {
  const r = rig({ queue: [] });
  r.keeper.beginTurn(['a']);
  r.keeper.turnHeld('signedOut', ['a'], null);
  await flush();
  r.queue.push('b');
  const parts = r.queue.splice(0, 1);
  const turn = r.keeper.beginTurn(parts);
  assert.equal(turn.wasRetry, true);
  assert.deepEqual(r.keeper.snapshot().inFlight, ['a'], 'a retry\'s messages stay kept while it runs');
  r.keeper.landed();
  r.keeper.turnPassed(false, null);
  assert.equal(r.keeper.state(), 'clearing', 'the clear is on its way: no turn starts');
  assert.equal(r.keeper.mayRun(), false);
  await flush();
  assert.equal(r.keeper.state(), 'draining', 'b is still waiting its turn, on record');
  assert.deepEqual([r.reports[1].state, r.reports[1].auto], ['idle', false], 'a non-auto idle over the held line');
  assert.equal(r.keeper.snapshot().clearOwed, false);
  r.queue.splice(0);
  r.keeper.beginTurn(['b']);
  r.keeper.landed();
  r.keeper.turnPassed(false, null);
  assert.equal(r.keeper.state(), 'released', 'the drain is over');
});

test('kosmos#9561: a retry failing for another reason is kept for two more tries, then set aside and the spell ends', async () => {
  const r = rig();
  r.keeper.beginTurn(['a']);
  r.keeper.turnHeld('signedOut', ['a'], null);
  await flush();
  for (let i = 1; i < hk.RETRY_STRIKES; i++) {
    const t = r.keeper.beginTurn(r.queue.splice(0));
    r.keeper.landed();
    assert.equal(r.keeper.retryFailed(['a'], { ok: false, error: 'net' }, t.wasRetry), true, 'strike ' + i + ' kept');
    assert.deepEqual(r.queue, ['a']);
  }
  const t = r.keeper.beginTurn(r.queue.splice(0));
  r.keeper.landed();
  assert.equal(r.keeper.retryFailed(['a'], { ok: false }, t.wasRetry), false, 'the last strike is not kept');
  assert.equal(r.keeper.setAsideLast(['a']), 'aside-1.json');
  r.keeper.turnPassed(true, 'aside-1.json');
  await flush();
  assert.equal(r.keeper.state(), 'released');
  assert.match(r.reports.at(-1).text, /could not be delivered.*aside-1\.json/);
  assert.equal(r.keeper.retryFailed(['x'], { ok: false }, false), false, 'CONTROL: an ordinary failed turn is never a strike');
});

test('kosmos#9561: a runner that does not keep (codex, agy, muse) is never held and keeps nothing', () => {
  const r = rig({ keeps: false });
  r.keeper.restore();
  const t = r.keeper.beginTurn(['a']);
  assert.deepEqual(t, { wasRetry: false, quota: false });
  r.keeper.landed();
  r.keeper.turnPassed(false, null);
  assert.equal(r.keeper.full(), null);
  assert.equal(r.keeper.keepSent(), null);
  assert.equal(r.saved.length, 0);
  assert.equal(r.keeper.state(), 'released');
});

/* Round 8 item 1: a late re-read did not cancel a retry timer still armed from a failed start-up clear. */
test('kosmos#9561 item 1: a late read that starts a hold cancels a retry timer left from the failed start-up clear', async () => {
  const r = rig({ load: { ok: false, because: 'busy' }, standing: null });
  r.keeper.restore();
  await flush();
  /* Two timers: the reload, and the retry of the clear the board did not answer. */
  assert.equal(r.timers.size, 2);
  r.setLoad({ ok: true, parts: ['old'], kind: 'quota', owed: true });
  /* Which of the two is the reload: firing the retry instead would only try the clear again. */
  const reloadT = [...r.timers].find((t) => t.tag === 'reload');
  const retryT = [...r.timers].find((t) => t !== reloadT);
  r.fire(reloadT);
  assert.equal(r.keeper.state(), 'held');
  assert.deepEqual(r.queue, ['old']);
  assert.ok(r.cleared.includes(retryT), 'the stale retry timer was cancelled (the spell\'s own retry is due now)');
  assert.equal(r.keeper.snapshot().retryArmed, false);
  assert.equal(r.keeper.mayRun(), true, 'the restored hold retries at once');
});

/* Round 8 item 2: a turn running at re-read that came back held was put back AHEAD of the older restored messages. */
test('kosmos#9561 item 2: a batch that goes back while a late read restored older messages goes in after them', async () => {
  const r = rig({ load: { ok: false, because: 'busy' }, standing: { found: false } });
  r.keeper.restore();
  await flush();
  const reloadT = [...r.timers].find((t) => t.tag === 'reload');
  r.keeper.beginTurn(['cur']);   // the supervisor took 'cur' off the queue for this turn
  r.setTurning(true);
  r.setLoad({ ok: true, parts: ['old1', 'old2'], kind: 'signedOut', owed: true });
  r.fire(reloadT);
  assert.deepEqual(r.queue, ['old1', 'old2'], 'taken now, while the turn runs');
  assert.equal(r.keeper.state(), 'held', 'the hold\'s switch waits for the turn (pendingHold)');
  r.setTurning(false);
  r.keeper.turnHeld('signedOut', ['cur'], null);
  assert.deepEqual(r.queue, ['old1', 'old2', 'cur'], 'oldest first');
  assert.deepEqual(r.saved.at(-1).parts, ['old1', 'old2', 'cur'], 'and in the kept file');
  /* CONTROL: with nothing read late, a held batch goes back at the very front. */
  r.queue.push('newer');
  const parts = r.queue.splice(0, 3);
  r.keeper.beginTurn(parts);
  r.keeper.turnHeld('signedOut', parts, null);
  assert.deepEqual(r.queue, ['old1', 'old2', 'cur', 'newer']);
});

test('kosmos#9561 review 5: while a retry runs, the kept file lists a late read first, then the retry\'s batch, then the rest', async () => {
  const r = rig({ load: { ok: false, because: 'busy' }, standing: { found: false } });
  r.keeper.restore();
  await flush();
  const reloadT = [...r.timers].find((t) => t.tag === 'reload');
  r.keeper.beginTurn(['cur']);
  r.keeper.turnHeld('signedOut', ['cur'], null);
  await flush();
  r.queue.push('later');
  const parts = r.queue.splice(0, 1);
  assert.equal(r.keeper.beginTurn(parts).wasRetry, true, 'the retry is running');
  assert.deepEqual(r.keeper.snapshot().inFlight, ['cur']);
  r.setTurning(true);
  r.setLoad({ ok: true, parts: ['old'], kind: 'signedOut', owed: true });
  r.fire(reloadT);
  assert.deepEqual(r.queue, ['old', 'later'], 'read late, at the front of the queue');
  assert.deepEqual(r.saved.at(-1).parts, ['old', 'cur', 'later'], 'oldest first on disk while the retry runs');
});

/* Round 8 item 3, kept on purpose: the cap refuses new sends; a joined read is never cut to fit it. */
test('kosmos#9561 item 3: a late read that joins a full hold keeps every message; only the next send is refused', async () => {
  const many = Array.from({ length: hk.MAX_KEPT }, (_, i) => 'n' + i);
  const r = rig({ queue: many.slice(1) });
  r.keeper.restore();
  r.keeper.beginTurn([many[0]]);
  r.keeper.turnHeld('signedOut', [many[0]], null);
  assert.match(r.keeper.full(), /100 messages waiting/, 'the cap refuses a new send');
  assert.equal(r.queue.length, hk.MAX_KEPT);
  const r2 = rig({ queue: many.slice(), load: { ok: false, because: 'busy' }, standing: { found: false } });
  r2.keeper.restore();
  await flush();
  const reloadT = [...r2.timers].find((t) => t.tag === 'reload');
  r2.setLoad({ ok: true, parts: ['o1', 'o2', 'o3'], kind: 'signedOut', owed: true });
  r2.fire(reloadT);
  assert.equal(r2.queue.length, hk.MAX_KEPT + 3, 'nothing an earlier run kept was dropped to fit the cap');
  assert.deepEqual(r2.queue.slice(0, 3), ['o1', 'o2', 'o3']);
  assert.match(r2.keeper.full(), /did not take more/);
});

test('kosmos#9561: a message sent while held is kept on disk; one that cannot be kept is refused back', () => {
  const r = rig();
  r.keeper.beginTurn(['a']);
  r.keeper.turnHeld('signedOut', ['a'], null);
  r.queue.push('sent');
  assert.equal(r.keeper.keepSent(), null);
  assert.deepEqual(r.saved.at(-1).parts, ['a', 'sent']);
  const r2 = rig({ load: { ok: false, because: 'busy' } });
  r2.keeper.restore();
  r2.keeper.beginTurn(['a']);
  r2.keeper.turnHeld('signedOut', ['a'], null);
  r2.queue.push('sent');
  assert.match(r2.keeper.keepSent(), /could not keep the message/);
  assert.deepEqual(r2.queue, ['a'], 'taken back off the queue');
});

test('kosmos#9561: stop ends the timers and says where the kept messages went', () => {
  const r = rig();
  r.keeper.beginTurn(['a']);
  r.keeper.turnHeld('signedOut', ['a'], null);
  assert.equal(r.timers.size, 1);
  r.keeper.stop();
  assert.equal(r.timers.size, 0);
  assert.equal(r.said.at(-1).action, 'kept-for-next-start');
  assert.match(r.said.at(-1).because, /^1 message kept while signed out/);
});

/* Review 1: the supervisor's catch puts a held batch back unless its flag says the batch is no longer its own. A strike
   must clear that flag BEFORE anything it does can throw, or a throwing log would put the batch back twice. */
test('kosmos#9561 review 1: a strike clears the supervisor\'s put-back flag before it puts the batch back or says anything', async () => {
  const r = rig({ throwOn: 'turn-failed' });
  r.keeper.beginTurn(['a']);
  r.keeper.turnHeld('signedOut', ['a'], null);
  await flush();
  const t = r.keeper.beginTurn(r.queue.splice(0));
  r.keeper.landed();
  let mayPutBack = true;
  let queueWhenCleared = null;
  assert.throws(() => r.keeper.retryFailed(['a'], { ok: false }, t.wasRetry, () => { mayPutBack = false; queueWhenCleared = r.queue.slice(); }), /log threw/);
  assert.equal(mayPutBack, false, 'cleared');
  assert.deepEqual(queueWhenCleared, [], 'before the batch went back');
  /* The supervisor's catch then runs turnThrew with the flag: nothing goes back a second time. */
  assert.equal(r.keeper.turnThrew(['a'], mayPutBack), false);
  assert.deepEqual(r.queue, ['a'], 'the batch is on the queue once');
});

/* Review 2: three paths the contract suite does not reach (each was removed on its own and nothing failed). */
test('kosmos#9561 review 2: a blocked line that lands after a NEW spell began is followed by the new spell\'s own line', async () => {
  const r = rig({ slowBoard: true });
  r.keeper.beginTurn(['a']);
  r.keeper.turnHeld('signedOut', ['a'], null);
  await flush();
  assert.equal(r.reports.length, 1, 'the signed-out line is on its way');
  r.keeper.beginTurn(r.queue.splice(0));
  r.keeper.turnHeld('quota', ['a'], null);   // a new spell while the first line is still on its way
  await flush();
  assert.equal(r.reports.length, 1, 'one line at a time');
  r.answerNext();
  await flush();
  assert.equal(r.reports.length, 2, 'the late line is followed by one for the spell that is now under way');
  assert.equal(r.reports[1].on, hk.RATE_LIMIT_ON);
});

test('kosmos#9561 review 2: a clear that finds the agent\'s own report on its card writes nothing and owes nothing more', async () => {
  const r = rig({ standing: { found: true, state: 'needs_you' } });
  r.keeper.beginTurn(['a']);
  r.keeper.turnHeld('signedOut', ['a'], null);
  await flush();
  r.keeper.beginTurn(r.queue.splice(0));
  r.keeper.landed();
  r.keeper.turnPassed(false, null);
  await flush();
  assert.equal(r.reports.length, 1, 'no idle over the agent\'s own report');
  assert.equal(r.keeper.snapshot().clearOwed, false, 'the clear is settled');
  assert.equal(r.said.at(-1).action, 'released');
  assert.equal(r.keeper.snapshot().retryArmed, false, 'and nothing is left to try again');
});

test('kosmos#9561 review 2: a retry answered just before the stop leaves nothing held in the kept file', async () => {
  const r = rig();
  r.keeper.beginTurn(['a']);
  r.keeper.turnHeld('signedOut', ['a'], null);
  await flush();
  r.keeper.beginTurn(r.queue.splice(0));
  r.setRunning(false);
  r.keeper.stop();
  const before = r.saved.length;
  r.keeper.answeredAfterStop({ ok: true });
  assert.equal(r.saved.length, before + 1, 'written once more, after the stop');
  assert.deepEqual(r.saved.at(-1), { parts: [], kind: null, owed: true }, 'no messages, no hold, the clear still owed');
  /* CONTROL: a retry that did not get through after the stop changes nothing. */
  const r2 = rig();
  r2.keeper.beginTurn(['a']);
  r2.keeper.turnHeld('signedOut', ['a'], null);
  r2.keeper.beginTurn(r2.queue.splice(0));
  r2.setRunning(false);
  const n = r2.saved.length;
  r2.keeper.answeredAfterStop({ ok: false });
  assert.equal(r2.saved.length, n);
});

/* Review 3: item 1's other arm. A hold read late while an ORDINARY turn ran is switched on when that turn ends
   (beforePump). If the turn threw, nothing else has cleared the retry timer left from the failed start-up clear. */
test('kosmos#9561 item 1 (the deferred switch): a hold read during a turn that then threw cancels the stale retry timer when it switches on', async () => {
  const r = rig({ load: { ok: false, because: 'busy' }, standing: null });
  r.keeper.restore();
  await flush();
  const reloadT = [...r.timers].find((t) => t.tag === 'reload');
  const retryT = [...r.timers].find((t) => t.tag === 'retry');
  assert.ok(reloadT && retryT, 'the reload, and the retry of the clear the board did not answer');
  r.keeper.beginTurn(['cur']);
  r.setTurning(true);
  r.setLoad({ ok: true, parts: ['old'], kind: 'signedOut', owed: true });
  r.fire(reloadT);
  r.setTurning(false);
  assert.equal(r.keeper.turnThrew(['cur'], true), false, 'an ordinary turn that threw is not put back');
  assert.equal(r.timers.has(retryT), true, 'CONTROL: the stale timer is still armed before the switch');
  assert.equal(r.keeper.beforePump(), false);
  assert.ok(r.cleared.includes(retryT), 'cancelled as the hold switched on');
  assert.equal(r.keeper.state(), 'held');
  assert.equal(r.keeper.mayRun(), true, 'the restored hold retries at once');
});
