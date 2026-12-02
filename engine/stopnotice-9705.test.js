'use strict';
/* kosmos#9705: a Windows agent whose supervisor ends on its own is noticed, said, and started again, bounded. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const sn = require('./stopnotice');

const ON = { known: true, registered: true, enabled: true };
const m = (obj) => new Map(Object.entries(obj));

/* A fake board: readings fed in order, every call recorded. */
function board(readings, opts) {
  const o = opts || {};
  const calls = { log: [], start: [], notify: [], task: [], disruption: [] };
  let i = 0; let clock = o.clock || Date.parse('2026-12-02T02:18:00Z');
  const deps = {
    read: () => { const r = readings[Math.min(i, readings.length - 1)]; i += 1; if (r === 'throw') throw new Error('no read'); return r; },
    disruption: (n) => { calls.disruption.push(n); return o.disruption ? o.disruption(n) : null; },
    task: (n) => { calls.task.push(n); return o.task ? o.task(n) : ON; },
    start: (n) => { calls.start.push(n); return o.start ? o.start(n) : { ok: true }; },
    log: (l) => calls.log.push(l),
    notify: (n, id) => calls.notify.push([n, id]),
    now: () => clock,
  };
  const t = sn.tracker(); const b = sn.budget();
  const run = (n) => { const out = []; for (let k = 0; k < (n || 1); k += 1) out.push(...sn.tick(deps, t, b)); return out; };
  return { deps, calls, run, advance: (ms) => { clock += ms; }, t, b };
}

test('#9705: an agent up, then gone on two readings, is said and started again, once', () => {
  const down = m({ 'reh-a': false });
  const f = board([m({ 'reh-a': true }), down, down, down, down, down, down]);
  const out = f.run(7);   // six readings down: told and started once, never again while it stays down
  assert.deepStrictEqual(out, [{ name: 'reh-a', act: 'started' }]);
  assert.deepStrictEqual(f.calls.start, ['reh-a']);
  assert.strictEqual(f.calls.log.length, 1);
  assert.match(f.calls.log[0], /^agent-stopped: reh-a stopped at 2026-12-02T02:18:00\.000Z on its own .*; started it again$/);
});

test('#9705: a record that simply goes missing (no record at all) counts as gone too', () => {
  const f = board([m({ 'reh-a': true }), new Map(), new Map()]);
  assert.deepStrictEqual(f.run(3), [{ name: 'reh-a', act: 'started' }]);
});

test('#9705: one reading down then up again is not a stop', () => {
  const f = board([m({ a: true }), m({ a: false }), m({ a: true }), m({ a: false }), m({ a: true })]);
  assert.deepStrictEqual(f.run(5), []);
  assert.deepStrictEqual(f.calls.start, []);
  assert.deepStrictEqual(f.calls.log, []);
});

test('#9705: a name never seen up is never a stop (an agent that was already down when the board started)', () => {
  const f = board([m({ a: false }), m({ a: false }), m({ a: false })]);
  assert.deepStrictEqual(f.run(3), []);
  assert.deepStrictEqual(f.calls.task, []);
});

test('#9705: a failed read is skipped, never counted toward a stop', () => {
  const f = board([m({ a: true }), 'throw', 'throw', m({ a: false })]);
  assert.deepStrictEqual(f.run(4), []);
  const g = board([m({ a: true }), 'not a map', m({ a: false })]);
  assert.deepStrictEqual(g.run(3), []);
});

test('#9705: a Kosmos restart in progress is deliberate: logged with why, not started', () => {
  const f = board([m({ a: true }), m({ a: false }), m({ a: false })], { disruption: () => ({ cause: 'model', ageMs: 5000 }) });
  assert.deepStrictEqual(f.run(3), [{ name: 'a', act: 'deliberate' }]);
  assert.deepStrictEqual(f.calls.start, []);
  assert.match(f.calls.log[0], /because a Kosmos model was in progress; nothing to do$/);
});

test('#9705: a switched-off task and a removed task are deliberate', () => {
  const off = board([m({ a: true }), m({ a: false }), m({ a: false })], { task: () => ({ known: true, registered: true, enabled: false }) });
  assert.deepStrictEqual(off.run(3), [{ name: 'a', act: 'deliberate' }]);
  assert.match(off.calls.log[0], /its task is switched off/);
  const gone = board([m({ a: true }), m({ a: false }), m({ a: false })], { task: () => ({ known: true, registered: false }) });
  assert.deepStrictEqual(gone.run(3), [{ name: 'a', act: 'deliberate' }]);
  assert.match(gone.calls.log[0], /its task is gone/);
  assert.deepStrictEqual([...off.calls.start, ...gone.calls.start], []);
});

test('#9705: a task we could not read: say we could not tell, start nothing', () => {
  const f = board([m({ a: true }), m({ a: false }), m({ a: false })], { task: () => ({ known: false, because: 'schtasks timed out' }) });
  assert.deepStrictEqual(f.run(3), [{ name: 'a', act: 'unknown' }]);
  assert.deepStrictEqual(f.calls.start, []);
  assert.match(f.calls.log[0], /we could not read its task \(schtasks timed out\), so we did not start it again$/);
  const t = board([m({ a: true }), m({ a: false }), m({ a: false })], { task: () => { throw new Error('boom'); } });
  assert.deepStrictEqual(t.run(3), [{ name: 'a', act: 'unknown' }]);
});

test('#9705: a start that fails is logged with its reason and still counted', () => {
  const f = board([m({ a: true }), m({ a: false }), m({ a: false })], { start: () => ({ ok: false, because: 'access denied' }) });
  assert.deepStrictEqual(f.run(3), [{ name: 'a', act: 'start-failed' }]);
  assert.match(f.calls.log[0], /tried to start it again and could not: access denied$/);
  assert.strictEqual(f.b.count('a', f.deps.now()), 1);
});

test('#9705: the fourth stop inside the window is not started again; the person is told once per episode', () => {
  const cycle = [m({ a: true }), m({ a: false }), m({ a: false })];
  const f = board([].concat(cycle, cycle, cycle, cycle));
  const acts = [];
  for (let k = 0; k < 4; k += 1) { acts.push(...f.run(3)); f.advance(60 * 1000); }
  assert.deepStrictEqual(acts.map((x) => x.act), ['started', 'started', 'started', 'capped']);
  assert.deepStrictEqual(f.calls.start, ['a', 'a', 'a']);
  assert.strictEqual(f.calls.notify.length, 1);
  assert.strictEqual(f.calls.notify[0][0], 'a');
  assert.strictEqual(f.calls.notify[0][1], 'stopnotice:a:' + Date.parse('2026-12-02T02:18:00Z'));
  assert.match(f.calls.log[3], /not starting it again: it was started again 3 times in the last 30 min and keeps stopping; told the person$/);
});

test('#9705: starts older than the window no longer count', () => {
  const cycle = [m({ a: true }), m({ a: false }), m({ a: false })];
  const f = board([].concat(cycle, cycle, cycle, cycle));
  const acts = [];
  for (let k = 0; k < 4; k += 1) { acts.push(...f.run(3)); f.advance(11 * 60 * 1000); }
  assert.deepStrictEqual(acts.map((x) => x.act), ['started', 'started', 'started', 'started']);
});

test('#9705: two agents are judged apart: only the one that stopped is started', () => {
  const f = board([m({ a: true, b: true }), m({ a: false, b: true }), m({ a: false, b: true })]);
  assert.deepStrictEqual(f.run(3), [{ name: 'a', act: 'started' }]);
  assert.deepStrictEqual(f.calls.start, ['a']);
});

test('#9705: a log or notify that throws never stops the tick', () => {
  const f = board([m({ a: true, b: true }), m({ a: false, b: false }), m({ a: false, b: false })]);
  f.deps.log = () => { throw new Error('disk full'); };
  assert.deepStrictEqual(f.run(3).map((x) => x.name), ['a', 'b']);
});

test('#9705: the board wires the tick on Windows only, from presence, with the real start', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const at = src.indexOf("require('./engine/stopnotice')");
  assert.ok(at > 0, 'server.js does not load engine/stopnotice');
  const block = src.slice(src.lastIndexOf("if (process.platform === 'win32') {", at), src.indexOf('resolve(server);', at));
  assert.match(block, /read: \(\) => require\('\.\/engine\/win32presence'\)\.presenceByName\(\)/);
  assert.match(block, /disruption: \(name\) => require\('\.\/engine\/disruption'\)\.active\(name\)/);
  assert.match(block, /task: \(name\) => require\('\.\/engine\/win32job'\)\.taskEnabled\(name\)/);
  assert.match(block, /start: \(name\) => require\('\.\/engine\/win32job'\)\.start\(name\)/);
  assert.match(block, /stopnotice\.tick\(stopDeps, stopTracker, stopBudget\)/);
  assert.match(block, /stopTick\.unref\(\)/);
  assert.match(src, /const STOP_NOTICE_TICK_MS = 15 \* 1000;/);
});
