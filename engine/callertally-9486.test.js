'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#9486: a stall names who held it. engine/slowspawn.js counts every blocking call's time by caller (quick ones
   included), and engine/loopheld.js names the top callers on its [loop-held] line. On 12-01 about 25 s of each stall
   Josh felt was calls under a second, which no line could name. */
const test = require('node:test');
const assert = require('node:assert/strict');
const s = require('./slowspawn');
const held = require('./loopheld');

function fakeCp() {
  return { execFileSync() { return 'out'; }, execSync() { return 'x'; }, spawnSync() { return { status: 0 }; } };
}
function clock(ms) { let t = 1000000; return () => { const v = t; t += ms; return v; }; }

test('#9486: callerOf skips the module that ran the command and names the first frames that asked', () => {
  assert.equal(s.callerOf('status.js:334 < status.js:315 < status.js:1722 < server.js:3415 < server.js:22320 < server.js:9 < a.js:1'),
    'server.js:3415 < server.js:22320 < server.js:9');
  assert.equal(s.callerOf('server.js:5 < server.js:6 < server.js:7 < server.js:8'), 'server.js:5 < server.js:6 < server.js:7', 'CONTROL: no reader frames, the first three');
  assert.equal(s.callerOf('status.js:1 < status.js:2'), 'status.js:2', 'a stack of reader frames only still names something');
  assert.equal(s.callerOf(''), '?');
});

test('#9486: quick calls are counted by caller (no [slow-spawn] line for them), and a drain starts the count over', () => {
  s.drainCallers();
  const cp = fakeCp();
  const lines = [];
  s.install(cp, { log: (l) => lines.push(l), now: clock(200) });   // each call appears to take 200 ms: under SLOW_MS
  const fromA = () => cp.execFileSync('tmux', []);
  const fromB = () => cp.execFileSync('tmux', []);
  fromA(); fromA(); fromA(); fromB();
  assert.equal(lines.length, 0, 'a quick call wrote a [slow-spawn] line');
  const got = s.drainCallers();
  assert.equal(got.length, 2, 'two call sites, not two callers: ' + JSON.stringify(got));
  assert.deepEqual(got.map((c) => [c.ms, c.calls]), [[600, 3], [200, 1]], 'not most time first, or a call was not counted');
  assert.match(got[0].key, /callertally-9486\.test\.js:\d+/);
  assert.notEqual(got[0].key, got[1].key);
  assert.deepEqual(s.drainCallers(), [], 'a drain did not start the count over');
});

test('#9486: past MAX_CALLERS distinct callers, the rest share one bucket, so the tally cannot grow without bound', () => {
  s.drainCallers();
  const cp = fakeCp();
  s.install(cp, { log: () => {}, now: clock(10) });
  /* Each call from its own line of a generated function, so each is a distinct caller. */
  const n = s.MAX_CALLERS + 5;
  const src = Array.from({ length: n }, () => 'cp.execFileSync("tmux", []);').join('\n');
  new Function('cp', src)(cp);   // eslint-disable-line no-new-func
  const got = s.drainCallers();
  assert.ok(got.length <= s.MAX_CALLERS + 1, `${got.length} keys`);
  const other = got.find((c) => c.key === '(other callers)');
  assert.ok(other && other.calls >= 5, 'the overflow was dropped, not counted: ' + JSON.stringify(other));
  assert.equal(got.reduce((t, c) => t + c.calls, 0), n, 'a call went uncounted');
});

function rig(callers) {
  const lines = [];
  const state = { t: 1000000, blocked: 0 };
  const w = held.watch({ log: (l) => lines.push(l), now: () => state.t, blockedMs: () => state.blocked, load: () => 0, setInterval: () => ({}), callers });
  const after = (ms) => { state.t += ms; w.tick(); };
  w.tick();
  return { lines, state, after };
}

test('#9486: a [loop-held] line names the top callers of that stall, most time first, at most three', () => {
  let queue = [];
  const { lines, state, after } = rig(() => { const q = queue; queue = []; return q; });
  queue = [
    { key: 'server.js:3415 < server.js:22320', ms: 4000, calls: 3 },
    { key: 'server.js:3415 < server.js:26442', ms: 1500, calls: 9 },
    { key: 'chat.js:414', ms: 300, calls: 1 },
    { key: 'x.js:1', ms: 100, calls: 1 },
  ];
  state.blocked = 5900;
  after(held.TICK_MS + 6000);
  assert.deepEqual(lines, ['[loop-held] 6000 ms, 5900 ms of it in blocking commands; by server.js:3415 < server.js:22320 4000 ms (3), server.js:3415 < server.js:26442 1500 ms (9), chat.js:414 300 ms (1)']);
});

test('#9486: callers are drained every tick, so a stall names only what ran inside it; none ran, nothing is added', () => {
  let queue = [{ key: 'before.js:1', ms: 900, calls: 1 }];
  let drains = 0;
  const { lines, after } = rig(() => { drains += 1; const q = queue; queue = []; return q; });
  after(held.TICK_MS);           // an on-time tick drains the earlier caller without a line
  assert.equal(lines.length, 0);
  after(held.TICK_MS + 3000);    // a stall with no blocking command in it
  assert.deepEqual(lines, ['[loop-held] 3000 ms, 0 ms of it in blocking commands'], 'a stall named a caller from before it');
  assert.ok(drains >= 3, 'CONTROL: the tally was not drained each tick');
});

test('#9486: a tally that throws costs the names, never the line', () => {
  const { lines, after } = rig(() => { throw new Error('tally'); });
  after(held.TICK_MS + 2500);
  assert.deepEqual(lines, ['[loop-held] 2500 ms, 0 ms of it in blocking commands']);
});

test('#9486 review 1: the long-gap line names its callers too (a very long stall is when the names matter most)', () => {
  const { lines, after } = rig(() => [{ key: 'server.js:1 < server.js:2', ms: 9000, calls: 4 }]);
  after(held.ASLEEP_MS + 1000);
  assert.equal(lines.length, 1);
  assert.match(lines[0], /^\[loop-held\] gap \d+ ms, a sleeping computer or a very long stall; by server\.js:1 < server\.js:2 9000 ms \(4\)$/);
});
