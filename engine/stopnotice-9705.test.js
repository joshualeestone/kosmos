'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#9705: a Windows agent whose supervisor ends on its own is noticed, said, and started again, bounded. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'sn9705-')));
process.on('exit', () => { try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* best effort */ } });
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');

const sn = require('./stopnotice');
const presence = require('./win32presence');

const ON = { known: true, registered: true, enabled: true };
const OFF = { known: true, registered: true, enabled: false };
const T0 = Date.parse('2026-12-02T02:18:00Z');
const m = (obj) => new Map(Object.entries(obj));

/* A fake board: readings fed in order (15 s apart on its clock), every call recorded. */
function board(readings, opts) {
  const o = opts || {};
  const calls = { log: [], start: [], startAt: [], notify: [], task: [], taskAt: [], notifyAt: [], disruption: [] };
  let i = 0; let clock = T0;
  const deps = {
    read: async (pids, written) => {
      if (o.written && written instanceof Map) for (const [n, at] of Object.entries(o.written)) written.set(n, at);   // kosmos#9737
      let r = readings[Math.min(i, readings.length - 1)]; i += 1;
      if (r === 'throw') throw new Error('no read');
      if (Array.isArray(r)) { for (const [n, pid] of Object.entries(r[1])) pids.set(n, pid); r = r[0]; }   // [reading, { name: pid }]
      return r;
    },
    disruption: async (n) => { calls.disruption.push(n); return o.disruption ? o.disruption(n, clock) : null; },
    task: async (n) => { calls.task.push(n); calls.taskAt.push(clock); return o.task ? o.task(n) : ON; },
    start: async (n) => { calls.start.push(n); calls.startAt.push(clock); return o.start ? o.start(n) : { ok: true }; },
    log: (l) => { calls.log.push(l); },
    notify: (n, id) => { calls.notify.push([n, id]); calls.notifyAt.push(clock); if (o.notify) return o.notify(n, id); return o.told === undefined ? true : o.told; },
    now: () => clock,
    bootMs: o.bootMs,
  };
  const t = sn.tracker(); const b = sn.budget();
  const run = async (n) => {
    const out = [];
    for (let k = 0; k < (n || 1); k += 1) { out.push(...await sn.tick(deps, t, b)); clock += 15 * 1000; }
    return out;
  };
  return { deps, calls, run, advance: (ms) => { clock += ms; }, t, b, now: () => clock };
}

test('#9705: an agent up, then gone on two readings, is said and started again, once', async () => {
  const down = m({ 'reh-a': false });
  const f = board([m({ 'reh-a': true }), down, down, down, down, down]);
  const out = await f.run(6);   // gone for five readings, still inside the comeback window: told and started once
  assert.deepStrictEqual(out, [{ name: 'reh-a', act: 'started' }]);
  assert.deepStrictEqual(f.calls.start, ['reh-a']);
  assert.strictEqual(f.calls.log.length, 1);
  assert.match(f.calls.log[0], /^agent-stopped: reh-a stopped at 2026-12-02T02:18:15\.000Z on its own .*; started it again$/);
});

test('#9705: a record file that is really gone (left out of the map) counts as down', async () => {
  const f = board([m({ 'reh-a': true }), new Map(), new Map()]);
  assert.deepStrictEqual(await f.run(3), [{ name: 'reh-a', act: 'started' }]);
});

test('#9705: an undecided record (null) never counts toward a stop, and does not clear one either', async () => {
  const f = board([m({ a: true }), m({ a: null }), m({ a: null }), m({ a: null }), m({ a: null })]);
  assert.deepStrictEqual(await f.run(5), []);
  assert.deepStrictEqual(f.calls.task, []);
  // down, undecided, down: two downs make the stop (the null in between neither counts nor resets)
  const g = board([m({ a: true }), m({ a: false }), m({ a: null }), m({ a: false })]);
  assert.deepStrictEqual(await g.run(4), [{ name: 'a', act: 'started' }]);
});

test('#9705: one reading down then up again is not a stop', async () => {
  const f = board([m({ a: true }), m({ a: false }), m({ a: true }), m({ a: false }), m({ a: true })]);
  assert.deepStrictEqual(await f.run(5), []);
  assert.deepStrictEqual(f.calls.start, []);
  assert.deepStrictEqual(f.calls.log, []);
});

test('#9705: a dead record at the board\'s first reading is never a stop: after a reboot, the logon start owns it (round 8)', async () => {
  const f = board([m({ a: false }), m({ a: false }), m({ a: false }), m({ a: false })]);
  assert.deepStrictEqual(await f.run(4), []);
  assert.deepStrictEqual(f.calls.task, []);
  assert.deepStrictEqual(f.calls.start, []);
});

test('#9705: a dead record first seen at a LATER reading, never up, is not a stop (only the first reading is)', async () => {
  const f = board([m({}), m({ a: false }), m({ a: false }), m({ a: false })]);
  assert.deepStrictEqual(await f.run(4), []);
  assert.deepStrictEqual(f.calls.task, []);
});

test('#9705: a failed read is skipped, never counted toward a stop', async () => {
  const f = board([m({ a: true }), 'throw', 'throw', m({ a: false })]);
  assert.deepStrictEqual(await f.run(4), []);
  const g = board([m({ a: true }), 'not a map', m({ a: false })]);
  assert.deepStrictEqual(await g.run(3), []);
});

test('#9705: a Kosmos change in progress is deliberate: logged in words, not started', async () => {
  const f = board([m({ a: true }), m({ a: false }), m({ a: false })], { disruption: () => ({ cause: 'model', startedAt: new Date(T0 + 5000).toISOString() }) });
  assert.deepStrictEqual(await f.run(3), [{ name: 'a', act: 'deliberate' }]);
  assert.deepStrictEqual(f.calls.start, []);
  assert.match(f.calls.log[0], /because a Kosmos model change was in progress; will look again when it is over$/);
});

test('#9705: a change the agent came back from (a NEW supervisor, first seen after it began) does not excuse a later stop', async () => {
  // the change began at T0+20s; supervisor 100 was up before it, 200 is first seen at T0+45s, then it stops on its own
  const began = () => ({ cause: 'restart', startedAt: new Date(T0 + 20 * 1000).toISOString() });
  const old = [m({ a: true }), { a: 100 }]; const neu = [m({ a: true }), { a: 200 }]; const down = m({ a: false });
  const f = board([old, old, old, neu, neu, down, down], { disruption: began });
  assert.deepStrictEqual(await f.run(7), [{ name: 'a', act: 'started' }]);
});

test('#9705: the OLD supervisor still up after a change began is not a return: its death is the change\'s own', async () => {
  // supervisor 100 is still read up at T0+30s and T0+45s (it takes a while to die), long after the change began at T0+5s
  const began = () => ({ cause: 'restart', startedAt: new Date(T0 + 5 * 1000).toISOString() });
  const old = [m({ a: true }), { a: 100 }]; const down = m({ a: false });
  const f = board([old, old, old, old, down, down], { disruption: began });
  assert.deepStrictEqual(await f.run(6), [{ name: 'a', act: 'deliberate' }]);
  assert.deepStrictEqual(f.calls.start, []);
});

test('#9705: with no pid known, or a record with no readable start, a change on file is taken as current', async () => {
  const up = m({ a: true }); const down = m({ a: false });
  const nopid = board([up, up, up, up, up, down, down], { disruption: () => ({ cause: 'restart', startedAt: new Date(T0).toISOString() }) });
  assert.deepStrictEqual(await nopid.run(7), [{ name: 'a', act: 'deliberate' }]);
  const neu = [m({ a: true }), { a: 200 }];
  const nostart = board([neu, neu, neu, down, down], { disruption: () => ({ cause: 'restart' }) });
  assert.deepStrictEqual(await nostart.run(5), [{ name: 'a', act: 'deliberate' }]);
});

test('#9705: a switched-off task and a removed task are deliberate', async () => {
  const off = board([m({ a: true }), m({ a: false }), m({ a: false })], { task: () => ({ known: true, registered: true, enabled: false }) });
  assert.deepStrictEqual(await off.run(3), [{ name: 'a', act: 'deliberate' }]);
  assert.match(off.calls.log[0], /its task is switched off/);
  const gone = board([m({ a: true }), m({ a: false }), m({ a: false })], { task: () => ({ known: true, registered: false }) });
  assert.deepStrictEqual(await gone.run(3), [{ name: 'a', act: 'deliberate' }]);
  assert.match(gone.calls.log[0], /its task is gone/);
  assert.deepStrictEqual([...off.calls.start, ...gone.calls.start], []);
});

test('#9705: a task we could not read: say we could not tell, start nothing', async () => {
  const f = board([m({ a: true }), m({ a: false }), m({ a: false })], { task: () => ({ known: false, because: 'schtasks timed out' }) });
  assert.deepStrictEqual(await f.run(3), [{ name: 'a', act: 'unknown' }]);
  assert.deepStrictEqual(f.calls.start, []);
  assert.match(f.calls.log[0], /we could not read its task \(schtasks timed out\), so we did not start it again; will try again at the next look$/);
  const t = board([m({ a: true }), m({ a: false }), m({ a: false })], { task: () => { throw new Error('boom'); } });
  assert.deepStrictEqual(await t.run(3), [{ name: 'a', act: 'unknown' }]);
});

test('#9705: a start that fails is logged with its reason and not counted toward "keeps stopping"', async () => {
  const f = board([m({ a: true }), m({ a: false }), m({ a: false })], { start: () => ({ ok: false, because: 'access denied' }) });
  assert.deepStrictEqual(await f.run(3), [{ name: 'a', act: 'start-failed' }]);
  assert.match(f.calls.log[0], /tried to start it again and could not: access denied; will try again at the next look$/);
  assert.strictEqual(f.b.count('a', f.now()), 0, 'a start that did not go in counted toward "keeps stopping"');
});

test('#9705: a start that brings nothing back is said and told once, after the comeback window', async () => {
  const down = m({ a: false });
  const f = board([m({ a: true }), down, down].concat(Array(10).fill(down)));
  const out = await f.run(13);   // 90 s after the start is 6 readings
  assert.deepStrictEqual(out.map((x) => x.act), ['started', 'not-back']);
  assert.strictEqual(f.calls.notify.length, 1);
  assert.match(f.calls.notify[0][1], /^stopnoticeback:a:/);   // one lower-case word before the colon: phonenotify's idKind
  assert.match(f.calls.log[1], /^agent-stopped: a was started again and has not come back after 90 s; sent the phone notice$/);
  // and one that comes back in time is not
  const g = board([m({ a: true }), down, down, down, m({ a: true })].concat(Array(8).fill(m({ a: true }))));
  assert.deepStrictEqual((await g.run(13)).map((x) => x.act), ['started']);
  assert.deepStrictEqual(g.calls.notify, []);
});

test('#9705: the fourth stop inside the window is not started again; the person is told', async () => {
  const cycle = [m({ a: true }), m({ a: false }), m({ a: false })];
  const f = board([].concat(cycle, cycle, cycle, cycle));
  const acts = [];
  for (let k = 0; k < 4; k += 1) acts.push(...await f.run(3));
  assert.deepStrictEqual(acts.map((x) => x.act), ['started', 'started', 'started', 'capped']);
  assert.deepStrictEqual(f.calls.start, ['a', 'a', 'a']);
  assert.strictEqual(f.calls.notify.length, 1);
  assert.match(f.calls.notify[0][1], new RegExp('^stopnotice:a:' + (T0 + 30 * 1000) + ':\\d+$'));   // one id per capped stop
  assert.match(f.calls.log[3], /not starting it again: it was started again 3 times in the last 30 min and keeps stopping; sent the phone notice$/);
});

test('#9705: when the phone could not be told, the line says so rather than "sent the phone notice"', async () => {
  const cycle = [m({ a: true }), m({ a: false }), m({ a: false })];
  const f = board([].concat(cycle, cycle, cycle, cycle), { told: false });
  for (let k = 0; k < 4; k += 1) await f.run(3);
  assert.match(f.calls.log[3], /the phone notice was not sent \(phone notices are off or not set up, or one for this agent went in the last 5 min\)$/);
});

test('#9705: starts older than the window no longer count', async () => {
  const cycle = [m({ a: true }), m({ a: false }), m({ a: false })];
  const f = board([].concat(cycle, cycle, cycle, cycle));
  const acts = [];
  for (let k = 0; k < 4; k += 1) { acts.push(...await f.run(3)); f.advance(11 * 60 * 1000); }
  assert.deepStrictEqual(acts.map((x) => x.act), ['started', 'started', 'started', 'started']);
});

test('#9705: two agents are judged apart: only the one that stopped is started', async () => {
  const f = board([m({ a: true, b: true }), m({ a: false, b: true }), m({ a: false, b: true })]);
  assert.deepStrictEqual(await f.run(3), [{ name: 'a', act: 'started' }]);
  assert.deepStrictEqual(f.calls.start, ['a']);
});

test('#9705: a log or notify that throws never stops the tick', async () => {
  const f = board([m({ a: true, b: true }), m({ a: false, b: false }), m({ a: false, b: false })]);
  f.deps.log = () => { throw new Error('disk full'); };
  assert.deepStrictEqual((await f.run(3)).map((x) => x.name), ['a', 'b']);
});

/* The real reader the board uses, with its pipe and pid seams. */
function writeRecord(name, pid, pipe) {
  const dir = path.join(require('./store').ROOT, 'win32-state');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, name + presence.PRESENCE_EXT), JSON.stringify({ v: presence.PRESENCE_VERSION, pid, pipe }));
}
const PIPE = process.platform === 'win32' ? '\\\\.\\pipe\\kosmos-sup-abc123' : '/tmp/kosmos-sup-abc123';

test('#9705: presenceByName({ detail }) says up, dead and undecided apart, and leaves out only a gone record', () => {
  const dir = path.join(require('./store').ROOT, 'win32-state');
  fs.rmSync(dir, { recursive: true, force: true });
  writeRecord('up', 101, PIPE);
  writeRecord('dead', 102, PIPE);
  writeRecord('busy', 103, PIPE);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'torn' + presence.PRESENCE_EXT), '{"v":1,"pid":');
  const seams = { pipeExists: () => false, isAlive: (pid) => pid !== 102 };
  const up = { pipeExists: (p) => p === PIPE, isAlive: () => true };
  const r = presence.presenceByName(Object.assign({ detail: true }, seams));
  assert.strictEqual(r.get('dead'), false);
  assert.strictEqual(r.get('busy'), null, 'a pipe that looks gone with its pid alive must read undecided, not gone');
  assert.strictEqual(r.get('torn'), null, 'a record file that is there but unreadable must read undecided, not gone');
  assert.strictEqual(r.has('never'), false);
  assert.strictEqual(presence.presenceByName(Object.assign({ detail: true }, up)).get('up'), true);
  // without detail, the other readers' answer is unchanged: undecided and torn are left out
  const plain = presence.presenceByName(seams);
  assert.strictEqual(plain.has('busy'), false);
  assert.strictEqual(plain.has('torn'), false);
  assert.strictEqual(plain.get('dead'), false);
});

test('#9705: presenceByName({ detail }) throws on a folder it cannot list, and reads a missing folder as empty', () => {
  const dir = path.join(require('./store').ROOT, 'win32-state');
  fs.rmSync(dir, { recursive: true, force: true });
  assert.deepStrictEqual([...presence.presenceByName({ detail: true })], []);
  fs.mkdirSync(path.dirname(dir), { recursive: true });
  fs.writeFileSync(dir, 'not a folder');   // ENOTDIR: there, and cannot be listed
  try {
    assert.throws(() => presence.presenceByName({ detail: true }), /ENOTDIR/);
    assert.deepStrictEqual([...presence.presenceByName()], [], 'without detail the other readers still get an empty map');
  } finally { fs.rmSync(dir, { force: true }); }
});

test('#9705: the board wires the tick on Windows only, from stopnotice.boardDeps (kosmos#9737: the deps run in stopfollow-9737.test.js)', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const at = src.indexOf("const stopnotice = require('./engine/stopnotice');");
  assert.ok(at > 0, 'server.js does not load engine/stopnotice');
  const winAt = src.lastIndexOf("if (process.platform === 'win32') {", at);
  const tryAt = src.lastIndexOf('try {', at);
  assert.ok(winAt > 0 && tryAt > winAt, 'the stop notice is not inside a Windows-only block, in its own try');
  const between = src.slice(winAt + "if (process.platform === 'win32') {".length, tryAt).replace(/\/\*[\s\S]*?\*\//g, '');
  assert.strictEqual(between.trim(), '', 'something runs in the Windows block before the stop notice\'s try: ' + between.trim());
  assert.ok(!/[;}]/.test(src.slice(tryAt + 'try {'.length, at).replace(/\/\*[\s\S]*?\*\//g, '')),
    'the stop notice is not the first thing in its try (it must never block the board starting)');
  const block = src.slice(at, src.indexOf('resolve(server);', at));
  assert.match(block, /const stopDeps = stopnotice\.boardDeps\(\{/);
  assert.match(block, /presence: require\('\.\/engine\/win32presence'\)/);
  assert.match(block, /job: require\('\.\/engine\/win32job'\)/);
  assert.match(block, /disruption: require\('\.\/engine\/disruption'\)/);
  assert.match(block, /needsyouack: require\('\.\/engine\/needsyouack'\)/);
  assert.match(block, /^\s+phonenotify,$/m);
  assert.match(block, /log: \(line\) => process\.stdout\.write\(line \+ '\\n'\)/);
  assert.match(block, /agent-stopped: the stop notice could not start/);
  assert.match(block, /tickMs: STOP_NOTICE_TICK_MS,/);
  assert.match(block, /bootMs,/);
  assert.match(block, /\}, STOP_NOTICE_TICK_MS\);/);
  assert.match(block, /if \(stopTickRunning\) return;/);
  assert.match(block, /stopnotice\.tick\(stopDeps, stopTracker, stopBudget\)/);
  assert.match(block, /stopTick\.unref\(\)/);
  assert.match(src, /const STOP_NOTICE_TICK_MS = 15 \* 1000;/);
});

test('#9705: the async task forms read and start the same task the sync forms do', async () => {
  const job = require('./win32job');
  const seen = [];
  job.setRunner((args) => {
    seen.push(args);
    if (args[0] === '/Query') return { ok: true, out: '<?xml version="1.0"?><Task><Settings><Enabled>false</Enabled></Settings></Task>' };
    return { ok: true, out: 'SUCCESS' };
  });
  try {
    assert.deepStrictEqual(await job.taskEnabledAsync('reh-a'), job.taskEnabled('reh-a'));
    assert.deepStrictEqual(await job.startAsync('reh-a'), job.start('reh-a'));
    const queries = seen.filter((a) => a[0] === '/Query'); const runs = seen.filter((a) => a[0] === '/Run');
    assert.strictEqual(queries.length, 2); assert.deepStrictEqual(queries[0], queries[1]);
    assert.strictEqual(runs.length, 2); assert.deepStrictEqual(runs[0], runs[1]);
    assert.strictEqual((await job.taskEnabledAsync('reh-a')).enabled, false);
  } finally { job.setRunner(null); }
});

test('#9705: in a sandboxed board, startAsync refuses a task it did not create exactly as start does', async () => {
  const job = require('./win32job');
  const runs = [];
  job.setRunner((args) => {
    if (args[0] === '/Run') runs.push(args);
    if (args[0] === '/Query') return { ok: true, out: '<?xml version="1.0"?><Task><Settings><Enabled>true</Enabled></Settings><Actions><Exec><Command>C:\\someone-else\\boot.cmd</Command></Exec></Actions></Task>' };
    return { ok: true, out: 'SUCCESS' };
  });
  job.setSandboxGuard(true);
  try {
    const sync = job.start('reh-a');
    assert.strictEqual(sync.refused, 'sandbox', 'the fixture did not make the sync start refuse: ' + JSON.stringify(sync));
    const asyncAnswer = await job.startAsync('reh-a');
    assert.deepStrictEqual(asyncAnswer, sync);
    assert.deepStrictEqual(runs, [], 'a refused start still ran the task');
  } finally { job.setSandboxGuard(false); job.setRunner(null); }
});

test('#9705: one task read that fails is tried again at the next reading, and a readable task then starts it', async () => {
  let reads = 0;
  const down = m({ a: false });
  const f = board([m({ a: true }), down, down, down, down], { task: () => (++reads === 1 ? { known: false, because: 'schtasks timed out' } : ON) });
  assert.deepStrictEqual((await f.run(5)).map((x) => x.act), ['unknown', 'started']);
  assert.deepStrictEqual(f.calls.start, ['a']);
  // tried again at the VERY NEXT reading (02:18:45), not after another two; the line keeps the stop's first time
  assert.deepStrictEqual(f.calls.startAt, [T0 + 45 * 1000]);
  assert.match(f.calls.log[1], /stopped at 2026-12-02T02:18:15\.000Z on its own/);   // the first reading that found it down
});

test('#9705: a task that can never be read is tried with growing waits, then said with what happened, and told', async () => {
  const down = m({ a: false });
  const f = board([m({ a: true })].concat(Array(45).fill(down)), { task: () => ({ known: false, because: 'access denied' }) });
  const out = await f.run(46);
  assert.deepStrictEqual(out.map((x) => x.act), ['unknown', 'unknown', 'unknown', 'unknown', 'unknown-gave-up']);
  // judged at 30 s, then the next look (45 s), then 1, 2 and 5 min after each
  const times = f.calls.log.map((l) => /stopped at (\S+)/.exec(l)[1]);
  assert.deepStrictEqual(new Set(times).size, 1, 'one stop must keep one time across its tries: ' + times);
  assert.match(f.calls.log[0], /; will try again at the next look$/);
  assert.match(f.calls.log[1], /; will try again in 1 min$/);
  assert.match(f.calls.log[2], /; will try again in 2 min$/);
  assert.match(f.calls.log[3], /; will try again in 5 min$/);
  // and it really waits: judged at 30 s, 45 s (next look), then 60, 120 and 300 s after each try
  assert.deepStrictEqual(f.calls.taskAt.map((t) => (t - T0) / 1000), [30, 45, 105, 225, 525]);
  assert.match(f.calls.log[4], /; gave up after 5 tries \(5 times its task could not be read\); sent the phone notice$/);
  assert.strictEqual(f.calls.notify.length, 1);
  assert.strictEqual(f.calls.notify[0][1], 'stopnoticegaveup:a:' + (T0 + 15 * 1000));
  assert.deepStrictEqual(f.calls.start, []);
});

test('#9705: a start that keeps failing is tried with growing waits, never reported as "started again", then told', async () => {
  const down = m({ a: false });
  const f = board([m({ a: true })].concat(Array(45).fill(down)), { start: () => ({ ok: false, because: 'access denied' }) });
  const acts = (await f.run(46)).map((x) => x.act);
  assert.deepStrictEqual(acts, ['start-failed', 'start-failed', 'start-failed', 'start-failed', 'start-gave-up']);
  assert.strictEqual(f.calls.start.length, 5);
  assert.strictEqual(f.calls.notify.length, 1);
  assert.match(f.calls.log[4], /; gave up after 5 tries \(5 starts failed\); sent the phone notice$/);
  assert.ok(!f.calls.log.some((l) => /keeps stopping/.test(l)), 'a start that never went in was reported as "keeps stopping"');
});

test('#9705: three unreadable looks, then a readable task: it is started, not "capped" (round 3)', async () => {
  let reads = 0;
  const down = m({ a: false });
  const f = board([m({ a: true })].concat(Array(30).fill(down)), { task: () => (++reads <= 3 ? { known: false, because: 'busy' } : ON) });
  const acts = (await f.run(31)).map((x) => x.act);
  assert.deepStrictEqual(acts.slice(0, 4), ['unknown', 'unknown', 'unknown', 'started']);
  assert.deepStrictEqual(f.calls.start, ['a']);
  assert.ok(!f.calls.log.some((l) => /keeps stopping|gave up/.test(l)));
});

test('#9705: presenceByName fills `pids` for the names it reads up, and only those', () => {
  const dir = path.join(require('./store').ROOT, 'win32-state');
  fs.rmSync(dir, { recursive: true, force: true });
  writeRecord('up', 301, PIPE);
  writeRecord('dead', 302, PIPE);
  const pids = new Map();
  const r = presence.presenceByName({ detail: true, pids, pipeExists: (p) => p === PIPE, isAlive: (pid) => pid !== 302 });
  assert.strictEqual(r.get('up'), true);
  assert.strictEqual(r.get('dead'), false);
  assert.deepStrictEqual([...pids], [['up', 301]]);
});

test('#9705: the change window stopnotice assumes is disruption\'s own', () => {
  assert.strictEqual(sn.DISRUPTION_WINDOW_MS, require('./disruption').WINDOW_MS);
});

test('#9705: a stop excused by a change is looked at again when the change is over, and started if still down on its own', async () => {
  // the change began at T0 (ageMs grows with the clock); the agent stops at T0+30s and the change stays on file 180 s
  let clockNow = () => T0;
  const dis = () => { const age = clockNow() - T0; return age < 180 * 1000 ? { cause: 'restart', startedAt: new Date(T0).toISOString(), ageMs: age } : null; };
  const down = m({ a: false });
  const f = board([m({ a: true })].concat(Array(14).fill(down)), { disruption: dis });
  clockNow = f.now;
  const out = await f.run(15);
  assert.deepStrictEqual(out.map((x) => x.act), ['deliberate', 'started']);
  assert.match(f.calls.log[0], /; will look again when it is over$/);
  assert.match(f.calls.log[1], / on its own \(the Kosmos change on file then is over, and it is still down\); started it again$/);
  assert.ok(f.calls.startAt[0] >= T0 + 180 * 1000, 'started while the change was still on file: ' + (f.calls.startAt[0] - T0));
  assert.ok(f.calls.startAt[0] <= T0 + 200 * 1000, 'looked again late: ' + (f.calls.startAt[0] - T0));
});

test('#9705: a change that brings the agent back drops the second look', async () => {
  const dis = () => ({ cause: 'restart', startedAt: new Date(T0).toISOString(), ageMs: 0 });
  const down = m({ a: false }); const up = m({ a: true });
  const f = board([up, down, down].concat(Array(20).fill(up)), { disruption: dis });
  assert.deepStrictEqual((await f.run(23)).map((x) => x.act), ['deliberate']);
  assert.deepStrictEqual(f.calls.start, []);
});

test('#9705: a change on file at every look is looked at RECHECKS times, then the person is told (never "nothing to do")', async () => {
  const dis = () => ({ cause: 'restart', startedAt: new Date(T0).toISOString(), ageMs: 0 });
  const down = m({ a: false });
  const f = board([m({ a: true })].concat(Array(80).fill(down)), { disruption: dis });
  const out = await f.run(81);
  assert.deepStrictEqual(out.map((x) => x.act), Array(sn.RECHECKS).fill('deliberate').concat('changes-gave-up'));
  assert.match(f.calls.log[sn.RECHECKS], /; it is still down after 4 looks with a Kosmos change on file each time; not started; sent the phone notice$/);
  assert.ok(!f.calls.log.some((l) => /nothing to do/.test(l)));
  assert.strictEqual(f.calls.notify.length, 1);
  assert.match(f.calls.notify[0][1], /^stopnoticechanges:a:/);
  assert.deepStrictEqual(f.calls.start, []);
});

test('#9705: a supervisor already up at the board\'s first reading never counts as having come back (board came up mid-change)', async () => {
  // the change began BEFORE the board's first reading; supervisor 100 is the old one, read up from the first reading
  const dis = () => ({ cause: 'restart', startedAt: new Date(T0 - 60 * 1000).toISOString(), ageMs: 60 * 1000 });
  const old = [m({ a: true }), { a: 100 }]; const down = m({ a: false });
  const f = board([old, old, down, down], { disruption: dis });
  assert.deepStrictEqual((await f.run(4)).map((x) => x.act), ['deliberate']);
  assert.deepStrictEqual(f.calls.start, []);
});

test('#9705: a presence that cannot be decided for 5 min is said once, and nothing is started', async () => {
  const und = m({ a: null });
  const f = board([m({ a: true })].concat(Array(45).fill(und)));
  const out = await f.run(46);
  assert.deepStrictEqual(out, [{ name: 'a', act: 'undecided' }]);
  assert.strictEqual(f.calls.log.length, 1);
  assert.match(f.calls.log[0], /^agent-stopped: a could not be read for 20 readings in a row \(about 5 min\) \(its record is unreadable, or its process is alive with no pipe\); not started; sent the phone notice$/);
  assert.strictEqual(f.calls.notify.length, 1);
  assert.match(f.calls.notify[0][1], /^stopnoticeundecided:a:/);
  // it happened at the 20th undecided reading
  assert.deepStrictEqual(f.calls.start, []);
});

test('#9705: an undecided presence whose task is switched off is said, and nobody is told', async () => {
  const f = board([m({ a: true })].concat(Array(25).fill(m({ a: null }))), { task: () => OFF });
  assert.deepStrictEqual(await f.run(26), [{ name: 'a', act: 'undecided-deliberate' }]);
  assert.match(f.calls.log[0], /and its task is switched off; nothing to do$/);
  assert.deepStrictEqual(f.calls.notify, []);
});

test('#9705: the undecided line counts by the board\'s own tick length', async () => {
  const f = board([m({ a: true })].concat(Array(25).fill(m({ a: null }))));
  f.deps.tickMs = 60 * 1000;
  await f.run(26);
  assert.match(f.calls.log[0], /20 readings in a row \(about 20 min\)/);
});

test('#9705: a person\'s stop right after our start is theirs: said, nobody told (round 5)', async () => {
  let off = false;
  const down = m({ a: false });
  const f = board([m({ a: true })].concat(Array(12).fill(down)), { task: () => (off ? OFF : ON), start: () => { off = true; return { ok: true }; } });
  const acts = (await f.run(13)).map((x) => x.act);
  assert.deepStrictEqual(acts, ['started', 'not-back-deliberate']);
  assert.match(f.calls.log[1], /^agent-stopped: a was started again and is not back, because its task is switched off \(it was stopped or paused\); nothing to do$/);
  assert.deepStrictEqual(f.calls.notify, []);
});

test('#9705: undecided readings after a start hold the comeback deadline (a busy pipe is not "not back")', async () => {
  const und = m({ a: null });
  const f = board([m({ a: true }), m({ a: false }), m({ a: false })].concat(Array(10).fill(und), [m({ a: true })]));
  assert.deepStrictEqual((await f.run(14)).map((x) => x.act), ['started']);
  assert.deepStrictEqual(f.calls.notify, []);
});

test('#9705: undecided readings after a start hold the deadline only UNDECIDED_READINGS in a row, then it is not back', async () => {
  const f = board([m({ a: true }), m({ a: false }), m({ a: false })].concat(Array(30).fill(m({ a: null }))));
  const acts = (await f.run(33)).map((x) => x.act);
  assert.deepStrictEqual(acts, ['started', 'not-back']);
});

test('#9705: a board that comes up mid-change, first reading UNDECIDED, then the old supervisor up: not a return (round 5)', async () => {
  const dis = () => ({ cause: 'restart', startedAt: new Date(T0 - 60 * 1000).toISOString(), ageMs: 60 * 1000 });
  const old = [m({ a: true }), { a: 100 }]; const down = m({ a: false });
  const f = board([m({ a: null }), old, old, down, down], { disruption: dis });
  assert.deepStrictEqual((await f.run(5)).map((x) => x.act), ['deliberate']);
  assert.deepStrictEqual(f.calls.start, []);
});

test('#9705: a supervisor first seen at the very moment the change began is not after it: deliberate', async () => {
  /* gone at T0, supervisor 200 first read up at T0+15, then it stops. Since round 7 its arrival is dated at the last down
     reading (T0), so the change begins at T0 exactly: pidSince === began, the boundary (kosmos#9737 item 10). */
  const dis = () => ({ cause: 'restart', startedAt: new Date(T0).toISOString(), ageMs: 0 });
  const neu = [m({ a: true }), { a: 200 }]; const down = m({ a: false });
  const f = board([m({ a: false }), neu, neu, down, down], { disruption: dis });
  const out = await f.run(5);
  assert.deepStrictEqual(out.map((x) => x.act), ['deliberate']);
});

test('#9705: a slow start does not eat the comeback window: the 90 s runs from when the start returned', async () => {
  const down = m({ a: false });
  const f = board([m({ a: true })].concat(Array(12).fill(down)), { start: () => { f.advance(60 * 1000); return { ok: true }; } });
  const out = await f.run(13);
  const backAt = f.calls.startAt[0] + 60 * 1000;   // when the start returned
  assert.deepStrictEqual(out.map((x) => x.act), ['started', 'not-back']);
  const notBackLine = f.calls.log.findIndex((l) => /has not come back/.test(l));
  assert.ok(notBackLine >= 0);
  assert.ok(f.calls.notifyAt[0] - backAt >= 90 * 1000, 'not-back said ' + (f.calls.notifyAt[0] - backAt) + ' ms after the start returned');
});

test('#9705: a throwing phone notice never stops the tick, and the line says the notice was not sent', async () => {
  const down = m({ a: false });
  const f = board([m({ a: true })].concat(Array(12).fill(down)), { notify: () => { throw new Error('no phone'); } });
  const acts = (await f.run(13)).map((x) => x.act);
  assert.deepStrictEqual(acts, ['started', 'not-back']);
  assert.match(f.calls.log[1], /the phone notice was not sent/);
});

test('#9705: a record removed cleanly, then a new supervisor: its arrival is seen, so it has come back from the change', async () => {
  // supervisor 100 up; its record goes (a clean stop removes it) under a change that never ends; supervisor 200 arrives
  // after the change began, then dies on its own: it is started at once, not excused
  const dis = () => ({ cause: 'restart', startedAt: new Date(T0 + 20 * 1000).toISOString(), ageMs: 0 });
  const old = [m({ a: true }), { a: 100 }]; const gone = m({}); const neu = [m({ a: true }), { a: 200 }]; const down = m({ a: false });
  const f = board([old, old, gone, gone, neu, neu, down, down], { disruption: dis });
  assert.deepStrictEqual((await f.run(8)).map((x) => x.act), ['deliberate', 'started']);
});

test('#9705: an arrival is seen after a stop left no retry entry (its task was off, then turned back on)', async () => {
  // gone at 15 and 30 s with the task off (deliberate, nothing kept); the task is on again and supervisor 200 arrives at
  // 60 s, after a change that began at 40 s; it dies on its own: it came back from that change, so it is started
  const dis = (n, clock) => (clock >= T0 + 40 * 1000 ? { cause: 'restart', startedAt: new Date(T0 + 40 * 1000).toISOString(), ageMs: 0 } : null);
  const old = [m({ a: true }), { a: 100 }]; const gone = m({}); const neu = [m({ a: true }), { a: 200 }]; const down = m({ a: false });
  let clockAt = () => T0;
  const f = board([old, gone, gone, gone, neu, down, down], { disruption: dis, task: () => (clockAt() < T0 + 50 * 1000 ? OFF : ON) });
  clockAt = f.now;
  assert.deepStrictEqual((await f.run(7)).map((x) => x.act), ['deliberate', 'started']);
});

test('#9705: an arrival is seen after a dead record the board never saw up', async () => {
  // a change begins at -5 s; the board's first reading (0 s) finds the record dead; supervisor 200 arrives (read at 15 s,
  // so no earlier than 0 s, after the change began) and dies on its own
  const dis = () => ({ cause: 'restart', startedAt: new Date(T0 - 5 * 1000).toISOString(), ageMs: 0 });
  const neu = [m({ a: true }), { a: 200 }]; const down = m({ a: false });
  const f = board([m({ a: false }), neu, neu, down, down], { disruption: dis });
  assert.deepStrictEqual((await f.run(5)).map((x) => x.act), ['started']);
});

test('#9705: a change that begins after our start is looked at again when it is over, and started if still down', async () => {
  // started at 30 s; a change is on file from 60 s to 240 s; it never comes back; once the change is over it is started again
  let at = () => T0;
  const dis = () => (at() >= T0 + 60 * 1000 && at() < T0 + 240 * 1000
    ? { cause: 'model', startedAt: new Date(T0 + 60 * 1000).toISOString(), ageMs: at() - (T0 + 60 * 1000) } : null);
  const f = board([m({ a: true })].concat(Array(30).fill(m({ a: false }))), { disruption: dis });
  at = f.now;
  const acts = (await f.run(31)).map((x) => x.act);
  assert.deepStrictEqual(acts.slice(0, 3), ['started', 'not-back-deliberate', 'started']);
  assert.match(f.calls.log[1], /is not back, because a Kosmos model change was in progress; will look again when it is over$/);
  assert.match(f.calls.log[2], /^agent-stopped: a stopped at 2026-12-02T02:18:15\.000Z /, 'the second look lost the stop\'s own time');
  assert.ok(f.calls.startAt[1] >= T0 + 240 * 1000, 'started again while the change was on file');
});

test('#9705: a down reading breaks an undecided run: "in a row" is true', async () => {
  const und = m({ a: null });
  // up, 10 undecided, then one dead reading and back up (a blip), then 10 more undecided: never 20 in a row
  const f = board([m({ a: true })].concat(Array(10).fill(und), [m({ a: false })], Array(10).fill(und), [m({ a: true })]));
  const out = await f.run(23);
  assert.deepStrictEqual(out, []);
});

test('#9705: a supervisor read up a tick after a change began arrived no later than the reading before: not a return (round 7)', async () => {
  // started at 30 s (found down at 15 and 30); a person's restart begins at 40 s; the new supervisor is first read at 45 s,
  // but it may have arrived at 31 s; the restart then ends it: not started while the restart is on file
  const dis = (n, clock) => (clock >= T0 + 40 * 1000 ? { cause: 'restart', startedAt: new Date(T0 + 40 * 1000).toISOString(), ageMs: 0 } : null);
  const neu = [m({ a: true }), { a: 200 }]; const down = m({ a: false });
  const f = board([m({ a: true }), down, down, neu, down, down], { disruption: dis });
  assert.deepStrictEqual((await f.run(6)).map((x) => x.act), ['started', 'deliberate']);
  assert.deepStrictEqual(f.calls.start, ['a']);
});

test('#9705: not back after a change it had already come back from: not excused, the person is told, at the first deadline (round 7)', async () => {
  // a restart began at 20 s; supervisor 200 arrives (read at 45 s, found gone at 30 s) and dies; started at 75 s; nothing comes back
  const dis = () => ({ cause: 'restart', startedAt: new Date(T0 + 20 * 1000).toISOString(), ageMs: 0 });
  const old = [m({ a: true }), { a: 100 }]; const gone = m({}); const neu = [m({ a: true }), { a: 200 }]; const down = m({ a: false });
  const f = board([old, old, gone, neu, down].concat(Array(12).fill(down)), { disruption: dis });
  const out = (await f.run(17)).map((x) => x.act);
  assert.ok(out.includes('not-back'), 'not-back excused by a change before our start: ' + out);
  assert.ok(!out.includes('not-back-deliberate'));
});

test('#9705: the not-back line gives the real time since the start, not the 90 s it assumes', async () => {
  const f = board([m({ a: true }), m({ a: false }), m({ a: false })].concat(Array(10).fill(m({ a: null })), Array(5).fill(m({ a: false }))));
  await f.run(18);
  const line = f.calls.log.find((l) => /has not come back/.test(l));
  assert.match(line, /has not come back after 165 s;/);
});

test('#9705: a failed change is said as failed', () => {
  const v = sn.judge({ disruption: { cause: 'model', failed: true, startedAt: new Date(T0).toISOString(), ageMs: 0 }, task: ON, pidSince: null });
  assert.strictEqual(v.why, 'a Kosmos model change that failed was in progress');
});

test('#9705: a stop after a change it had come back from says so', async () => {
  const dis = () => ({ cause: 'restart', startedAt: new Date(T0 + 20 * 1000).toISOString(), ageMs: 0 });
  const old = [m({ a: true }), { a: 100 }]; const gone = m({}); const neu = [m({ a: true }), { a: 200 }]; const down = m({ a: false });
  const f = board([old, old, gone, neu, down, down], { disruption: dis });
  await f.run(6);
  assert.match(f.calls.log[f.calls.log.length - 1], / on its own \(the Kosmos change on file had already brought it back\); started it again$/);
});

test('#9705: looks that keep failing are said once, and a good look resets the count', async () => {
  const f = board(Array(25).fill('throw').concat([m({}), 'throw']));
  const out = await f.run(27);
  assert.deepStrictEqual(out, [{ name: null, act: 'look-failed' }]);
  // 15 failed, one good, 15 failed: never 20 in a row, never said
  const g = board(Array(15).fill('throw').concat([m({})], Array(15).fill('throw')));
  assert.deepStrictEqual(await g.run(31), []);
  assert.match(f.calls.log[0], /^agent-stopped: could not read the agents' presence for 20 readings in a row \(no read\); no stop can be noticed until it can$/);
});

test('#9705: a stop notice keeps its own phone window: it and the agent\'s own needs-you never swallow each other', () => {
  const pn = require('./phonenotify');
  const own = pn.routeFor({ kind: 'needs_you', session: 'a' });
  const stop = pn.routeFor({ kind: 'needs_you', stopped: true, session: 'a' });
  const stall = pn.routeFor({ kind: 'needs_you', stall: true, session: 'a' });
  assert.strictEqual(own.cls, 'needs_you');
  assert.strictEqual(stop.cls, 'needs_you_stopped');
  assert.strictEqual(stall.cls, 'needs_you_stall');
  assert.strictEqual(stop.key, own.key);
  // and the flag is board-side only: the payload sent to the phone carries no `stopped`
  assert.ok(!('stopped' in pn.payload('n', { kind: 'needs_you', stopped: true, id: 'x', agent: 'a', session: 'a' })));
});

