'use strict';
/* kosmos#9737: follow-ups to the Windows stop notice (#9705). Each test names the card's item. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const sn = require('./stopnotice');

const ON = { known: true, registered: true, enabled: true };
const OFF = { known: true, registered: true, enabled: false };
const T0 = Date.parse('2026-12-02T02:18:00Z');
const DAY = 24 * 60 * 60 * 1000;
const m = (obj) => new Map(Object.entries(obj));

/* A fake board: readings fed in order, 15 s apart on its clock; `written` and `bootMs` as the real read gives them. */
function board(readings, opts) {
  const o = opts || {};
  const calls = { log: [], start: [], notify: [] };
  let i = 0; let clock = T0;
  const deps = {
    read: async (pids, written) => {
      if (o.written) for (const [n, at] of Object.entries(o.written)) written.set(n, at);
      const r = readings[Math.min(i, readings.length - 1)]; i += 1;
      return r;
    },
    disruption: async () => (o.disruption ? o.disruption() : null),
    task: async () => (o.task ? o.task() : ON),
    start: async (n) => { calls.start.push(n); return { ok: true }; },
    log: (l) => { calls.log.push(l); },
    notify: (n, id) => { calls.notify.push([n, id]); return true; },
    now: () => clock,
    bootMs: o.bootMs,
  };
  const t = sn.tracker(); const b = sn.budget();
  const run = async (n) => {
    const out = [];
    for (let k = 0; k < n; k += 1) { out.push(...await sn.tick(deps, t, b)); clock += 15 * 1000; }
    return out;
  };
  return { calls, run, t, b };
}

test('#9737 item 8: a board that starts after a supervisor died this boot notices it, starts it, and says it was found down', async () => {
  const boot = T0 - 60 * 60 * 1000;
  const f = board([m({ a: false })], { bootMs: boot, written: { a: boot + 5 * 60 * 1000 } });
  const out = await f.run(3);
  assert.deepStrictEqual(out.map((x) => x.act), ['started']);
  assert.deepStrictEqual(f.calls.start, ['a']);
  assert.match(f.calls.log[0], /^agent-stopped: a was found down when the board started \(2026-12-02T02:18:00\.000Z\) on its own .*; started it again$/);
  assert.ok(!/ stopped at /.test(f.calls.log[0]), 'a stop found at the start must not claim a stop time');
});

test('#9737 item 8 CONTROL: a record older than this boot is left to the logon start (a reboot starts nobody)', async () => {
  const boot = T0 - 60 * 1000;
  const f = board([m({ a: false })], { bootMs: boot, written: { a: boot - 1000 } });
  assert.deepStrictEqual(await f.run(6), []);
  assert.deepStrictEqual(f.calls.start, []);
  assert.deepStrictEqual(f.calls.log, []);
});

test('#9737 item 8 CONTROL: with no boot time, or no write time, nothing is judged at the first reading', async () => {
  const noBoot = board([m({ a: false })], { written: { a: T0 - 1000 } });
  assert.deepStrictEqual(await noBoot.run(6), []);
  const noWritten = board([m({ a: false })], { bootMs: T0 - DAY });
  assert.deepStrictEqual(await noWritten.run(6), []);
});

test('#9737 item 8: only the FIRST reading seeds; a name first read dead later is not a stop (it was never seen up)', async () => {
  const boot = T0 - 60 * 60 * 1000;
  const f = board([m({}), m({ a: false })], { bootMs: boot, written: { a: boot + 1000 } });
  assert.deepStrictEqual(await f.run(6), []);
  assert.deepStrictEqual(f.calls.start, []);
});

test('#9737 item 8: a found-down agent that a Kosmos change explains is not started either', async () => {
  const boot = T0 - 60 * 60 * 1000;
  const f = board([m({ a: false })], { bootMs: boot, written: { a: boot + 1000 },
    disruption: () => ({ cause: 'restart', startedAt: new Date(T0 - 1000).toISOString(), ageMs: 1000 }) });
  const out = await f.run(3);
  assert.deepStrictEqual(out.map((x) => x.act), ['deliberate']);
  assert.deepStrictEqual(f.calls.start, []);
  assert.match(f.calls.log[0], /^agent-stopped: a was found down when the board started \(.*\) because a Kosmos restart was in progress; will look again when it is over$/);
});

test('#9737 item 9: a switched-off task answers before a change on file: no "restart in progress", no second look', async () => {
  const f = board([m({ a: true }), m({ a: false }), m({ a: false })].concat(Array(20).fill(m({ a: false }))), {
    task: () => OFF,
    disruption: () => ({ cause: 'restart', startedAt: new Date(T0 - 1000).toISOString(), ageMs: 1000 }),
  });
  const out = await f.run(23);
  assert.deepStrictEqual(out.map((x) => x.act), ['deliberate'], 'looked at again after the change window');
  assert.match(f.calls.log[0], /because its task is switched off \(it was stopped or paused\); nothing to do$/);
  assert.strictEqual(f.calls.log.length, 1);
});

test('#9737 item 9: judge reads a gone task first too, and an unreadable task still defers to the change', () => {
  const d = { cause: 'restart', startedAt: new Date(T0).toISOString(), ageMs: 0 };
  assert.match(sn.judge({ disruption: d, task: { known: true, registered: false } }).why, /its task is gone/);
  assert.strictEqual(sn.judge({ disruption: d, task: { known: false, because: 'x' } }).by, 'disruption');
  assert.strictEqual(sn.judge({ disruption: d, task: ON }).by, 'disruption');
});

test('#9737 item 11: a stop waiting its turn is not said as "could not be read" while its readings are undecided', () => {
  const t = sn.tracker();
  t.retry({ name: 'a', upAt: T0, pid: 1, pidSince: T0 }, T0 + 60 * 60 * 1000);
  const said = [];
  for (let k = 0; k < sn.UNDECIDED_READINGS + 5; k += 1) said.push(...t.observe(m({ a: null }), T0 + k * 15000).undecided);
  assert.deepStrictEqual(said, []);
});

test('#9737 item 11 CONTROL: with no wait set, the same undecided readings are said once', () => {
  const t = sn.tracker();
  t.retry({ name: 'a', upAt: T0, pid: 1, pidSince: T0 }, 0);
  const said = [];
  for (let k = 0; k < sn.UNDECIDED_READINGS + 5; k += 1) said.push(...t.observe(m({ a: null }), T0 + k * 15000).undecided);
  assert.deepStrictEqual(said, ['a']);
});

test('#9737 item 14: a start dated after now (the clock stepped back) does not count toward the cap', () => {
  const b = sn.budget();
  for (let k = 0; k < sn.MAX_STARTS; k += 1) b.record('a', T0 + 60 * 60 * 1000);
  assert.strictEqual(b.count('a', T0), 0);
  assert.strictEqual(b.allowed('a', T0), true);
  // control: the same starts at now count
  for (let k = 0; k < sn.MAX_STARTS; k += 1) b.record('a', T0);
  assert.strictEqual(b.allowed('a', T0), false);
});

test('#9737 item 10: a name gone for over a day is forgotten, so its next supervisor has no known arrival', () => {
  const seenAt = (gap) => {
    const t = sn.tracker();
    t.observe(m({ a: false }), T0);
    t.observe(m({}), T0 + 1000);
    t.observe(m({}), T0 + gap);
    t.observe(m({ a: true }), T0 + gap + 1000, m({ a: 7 }));
    t.observe(m({}), T0 + gap + 2000);
    return t.observe(m({}), T0 + gap + 3000).stopped[0].pidSince;
  };
  assert.strictEqual(seenAt(DAY + 5000), null);
  assert.strictEqual(seenAt(60 * 1000), T0 + 60 * 1000, 'control: gone for a minute, its arrival is dated');
});

test('#9737 item 1: boardDeps runs the real wiring with fake modules', async () => {
  const asked = []; const remembered = []; const sent = [];
  let handOn = true;
  const deps = sn.boardDeps({
    presence: { presenceByName: (o) => { asked.push(o); return new Map(); } },
    disruption: { active: (n) => 'dis:' + n },
    job: { taskEnabledAsync: async (n) => 'task:' + n, startAsync: async (n) => 'start:' + n },
    phonenotify: { happened: (p) => { sent.push(p); return handOn; } },
    needsyouack: { remember: (n, id) => remembered.push([n, id]) },
    log: () => {},
    tickMs: 1234,
    bootMs: 5678,
  });
  const pids = new Map(); const written = new Map();
  deps.read(pids, written);
  assert.strictEqual(asked[0].detail, true);
  assert.strictEqual(asked[0].pids, pids);
  assert.strictEqual(asked[0].written, written);
  assert.strictEqual(deps.disruption('a'), 'dis:a');
  assert.strictEqual(await deps.task('a'), 'task:a');
  assert.strictEqual(await deps.start('a'), 'start:a');
  assert.strictEqual(deps.tickMs, 1234);
  assert.strictEqual(deps.bootMs, 5678);
  assert.strictEqual(deps.notify('a', 'stopnotice:a:1'), true);
  assert.deepStrictEqual(sent[0], { kind: 'needs_you', stopped: true, id: 'stopnotice:a:1', agent: 'a', session: 'a', project: null });
  assert.deepStrictEqual(remembered, [['a', 'stopnotice:a:1']]);
  handOn = false;
  assert.strictEqual(deps.notify('a', 'stopnotice:a:2'), false);
  assert.strictEqual(remembered.length, 1, 'a notice not handed on was remembered for an "opened" ack');
  assert.ok(Math.abs(deps.now() - Date.now()) < 1000);
});

test('#9737 item 8: presenceByName fills `written` with each record file\'s write time', () => {
  const presence = require('./win32presence');
  const store = require('./store');
  assert.ok(!store.ROOT.startsWith(path.join(os.homedir(), '.kosmos')), 'refusing to write into a real store');
  const file = presence.presencePath('zz9737');
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ v: presence.PRESENCE_VERSION, pid: 999999, pipe: 'x' }));
    const at = Date.parse('2026-11-30T00:00:00Z');
    fs.utimesSync(file, at / 1000, at / 1000);
    const written = new Map();
    const r = presence.presenceByName({ detail: true, written, pipeExists: () => false, isAlive: () => false });
    assert.strictEqual(r.get('zz9737'), false);
    assert.strictEqual(written.get('zz9737'), at);
  } finally { fs.rmSync(file, { force: true }); }
});

test('#9737 item 2: the line says the phone notice was sent, never that the person was told', async () => {
  const down = m({ a: false });
  const f = board([m({ a: true })].concat(Array(12).fill(down)));
  await f.run(13);
  const line = f.calls.log.find((l) => /has not come back/.test(l));
  assert.match(line, /; sent the phone notice$/);
});
