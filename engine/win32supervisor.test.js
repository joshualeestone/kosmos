'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * #570 keep-alive: the Windows analog of launchd's KeepAlive + ThrottleInterval.
 *
 * Every arm runs on any platform: the runner reader and the launcher are both
 * seams, and the loop's clock is injected, so a test drives hours of supervision
 * in milliseconds without spawning anything.
 *
 * The semantics being mirrored are the Mac's, not invented here (Splinter's
 * 2026-09-07 lifecycle write-up): respawn on any exit, a crash-loop bounded by a
 * throttle, adopt an existing healthy session rather than replacing it, and
 * never kill a session we do not own.
 *
 *   node --test engine/win32supervisor.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
// kosmos#12018: main() opens the agent's channel, \\.\pipe\kosmos-agent-<key>. On a Mac or Linux that name is a
// relative socket path, so the socket file appears in the cwd for as long as it listens. A cwd of this file's own keeps
// it out of the repo root, where win32boardwatch.test.js, run at the same time, reads any new backslash name as a leak.
// The same pattern as engine/win32anchor.test.js.
const ORIG_CWD_12018 = process.cwd();
const PIPE_CWD_12018 = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-win32-pipecwd-'));
process.chdir(PIPE_CWD_12018);
test.after(() => {
  try { process.chdir(ORIG_CWD_12018); } catch { /* the process is ending anyway */ }
  try { fs.rmSync(PIPE_CWD_12018, { recursive: true, force: true }); } catch { /* best effort */ }
});

const SANDBOX = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'win32sup-570-')));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
fs.writeFileSync(process.env.AGENT_WORKFORCE_CLAUDE_CONFIG, JSON.stringify({ projects: {} }));
/* #5039: a Claude launch writes the default account's settings.json; keep it in the sandbox. */
process.env.AGENT_WORKFORCE_CLAUDE_SETTINGS = path.join(SANDBOX, 'settings.json');

const sup = require('./win32supervisor');
const launcher = require('./win32launch');
const win32sessions = require('./win32sessions');

test.after(() => {
  sup.setLiveReader(null);
  launcher.setSpawn(null);
  try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* best effort */ }
});

function workdir(name) {
  const d = path.join(SANDBOX, 'work', name);
  fs.mkdirSync(d, { recursive: true });
  return fs.realpathSync(d);
}

/** A launcher that records and never spawns, and a matching ownership record. */
function fakeLauncher() {
  const started = [];
  launcher.setSpawn(() => ({ pid: 1, unref() {} }));
  return started;
}

test('#570 an UNREADABLE runner is not a dead agent -- it waits, it does not launch', () => {
  /* 🛑 THE ARM THAT MATTERS MOST. `claude agents --json` failing is a transient
     condition, not evidence of absence. Treating null as death respawns a healthy
     agent, and then there are two under one name -- the exact collision
     adopt-not-replace exists to prevent, arriving through the back door. */
  fakeLauncher();
  sup.setLiveReader(() => null);
  const r = sup.ensureRunning({ name: 'unreadable', cwd: workdir('unreadable') });
  assert.equal(r.action, 'waiting');
  assert.match(r.because, /could not ask/);
});

test('#570 it ADOPTS a live agent of ours instead of starting a second one', () => {
  fakeLauncher();
  const cwd = workdir('adoptme');
  // Start one for real (through the seamed launcher), then let the supervisor see it.
  const first = launcher.launch({ name: 'adoptme', runner: 'claude', cwd, platform: 'win32' });
  assert.equal(first.ok, true, first.because || '');
  sup.setLiveReader(() => [{ sessionId: first.sessionId, kind: 'interactive', name: 'cwd-derived' }]);

  const r = sup.ensureRunning({ name: 'adoptme', cwd, platform: 'win32' });
  assert.equal(r.action, 'adopted', 'a healthy agent must not be replaced');
  assert.equal(r.sessionId, first.sessionId);
});

test('#570 a live session that is NOT ours is not adopted and not killed', () => {
  /* A same-named foreign session makes the Mac supervisor WAIT rather than kill.
     Here the record is what decides ownership: an unrecorded session is somebody
     else's, so it is neither adopted nor removed -- we simply start our own. */
  fakeLauncher();
  const cwd = workdir('foreign');
  sup.setLiveReader(() => [{ sessionId: '11111111-2222-4333-8444-555555555555', kind: 'interactive', name: 'foreign' }]);
  const before = Object.keys(win32sessions.read()).length;
  const r = sup.ensureRunning({ name: 'foreign', cwd, platform: 'win32' });
  assert.equal(r.action, 'started', 'an unrecorded session is not ours to adopt');
  assert.equal(Object.keys(win32sessions.read()).length, before + 1,
    'and the foreign row was not touched -- exactly one new record');
});

test('#570 with nothing live, it STARTS one', () => {
  fakeLauncher();
  sup.setLiveReader(() => []);
  const r = sup.ensureRunning({ name: 'starter', cwd: workdir('starter'), platform: 'win32' });
  assert.equal(r.action, 'started');
  assert.ok(r.sessionId);
});

test('#570 a refused launch is reported as refused, not retried into a spin', () => {
  launcher.setSpawn(() => { const e = new Error('no'); e.code = 'ENOENT'; throw e; });
  sup.setLiveReader(() => []);
  const r = sup.ensureRunning({ name: 'refuser', cwd: workdir('refuser'), platform: 'win32' });
  assert.equal(r.action, 'refused');
  assert.match(String(r.because), /could not start it/);
});

test('#570 isAlive answers THREE things, and null is not false', () => {
  sup.setLiveReader(() => null);
  assert.equal(sup.isAlive('abc'), null, 'unreadable is null, never false');
  sup.setLiveReader(() => []);
  assert.equal(sup.isAlive('abc'), false, 'provably absent is false');
  sup.setLiveReader(() => [{ sessionId: 'abc' }]);
  assert.equal(sup.isAlive('abc'), true);
});

test('#570 THE RESTART CHAIN: an agent that dies is replaced, and the loop keeps watching', async () => {
  fakeLauncher();
  const cwd = workdir('restart');
  let live = [];
  sup.setLiveReader(() => live);

  const events = [];
  let ticks = 0;
  const handle = sup.supervise(
    { name: 'restart', cwd, platform: 'win32' },
    {
      throttleMs: 0, pollMs: 0,
      sleep: async () => { if (++ticks > 6) handle.stop(); },
      onEvent: (e) => {
        events.push(e.action);
        // The agent "dies" right after it is first started.
        if (e.action === 'started' && live.length === 0) live = [{ sessionId: e.sessionId }];
        else if (e.action === 'adopted') live = [];   // it dies
      },
    }
  );
  await handle.done;

  assert.ok(events.includes('started'), 'it started one');
  assert.ok(events.filter((a) => a === 'started').length >= 2,
    'and after the death it started another -- the KeepAlive chain, in code');
});

test('#570 THE THROTTLE bounds a crash loop instead of spinning', async () => {
  /* launchd caps a respawn at ThrottleInterval=30s so a crashing job limps rather
     than pegging the machine. Without this, an agent that dies instantly is
     restarted as fast as the loop runs. */
  fakeLauncher();
  const cwd = workdir('crashloop');
  sup.setLiveReader(() => []);            // nothing ever stays alive
  const events = [];
  let now = 0;
  let ticks = 0;
  const handle = sup.supervise(
    { name: 'crashloop', cwd, platform: 'win32' },
    {
      throttleMs: 30000, pollMs: 1000,
      now: () => now,
      sleep: async (ms) => { now += ms; if (++ticks > 12) handle.stop(); },
      onEvent: (e) => events.push(e.action),
    }
  );
  await handle.done;

  const starts = events.filter((a) => a === 'started').length;
  assert.ok(starts <= 2, 'a crash loop must LIMP: at most one start per throttle window, got ' + starts);
  assert.ok(events.includes('throttled'), 'and it says so rather than silently idling');
});

/* ── the streaming supervisor (7c-1, live since 7c-2) ──────────────────────── */

const { EventEmitter } = require('node:events');

/**
 * 🛑 EVERY STREAMING ARM STATES WHO IS ALREADY RUNNING, and the ones that are not
 * about that question state NOBODY. Since 7c-2 `superviseStreaming` asks before it
 * starts anything -- it is the live path now, so an unguarded start is how a
 * second agent lands in one agent's folder. An arm that left this to the default
 * would either shell the real `claude agents --json` on whatever box runs the
 * suite, or inherit whatever the previous test happened to set on the module. Both
 * are a suite describing a machine nobody chose.
 */
const NOBODY_LIVE = () => [];

/** A stand-in for a piped agent: records what was written, can be made to die. */
function fakeChild() {
  const c = new EventEmitter();
  c.written = [];
  c.stdin = { destroyed: false, write: (s) => c.written.push(s), end() { this.destroyed = true; } };
  c.die = (code) => c.emit('exit', code === undefined ? 0 : code);
  return c;
}

test('#570 7c it starts once, and every LATER start is a resume of the same id', () => {
  /* 🔑 The property the whole design rests on. A start that minted a fresh id per
     restart would file a second ownership row for one agent -- the duplicate-name
     hazard win32live documents, arriving through the routine restart path. */
  const asked = [];
  const kids = [];
  const h = sup.superviseStreaming({ name: 'a', cwd: 'C:\w' }, {
    liveReader: NOBODY_LIVE,
    throttleMs: 0,
    now: () => 0,
    setTimer: (fn) => fn(),
    launch: (spec) => {
      asked.push(spec.resumeSessionId || null);
      const c = fakeChild(); kids.push(c);
      return { ok: true, sessionId: 'session-1', resumed: Boolean(spec.resumeSessionId), child: c };
    },
  });

  assert.deepEqual(asked, [null], 'the first start is a birth');
  kids[0].die(1);
  assert.deepEqual(asked, [null, 'session-1'], 'and the death brings it back as a RESUME');
  h.stop();
});

test('#570 7c a death is known from the child, not from a poll', () => {
  /* `supervise()` must ask `claude agents --json` because a detached agent's
     death is invisible otherwise. This child is OURS: exit fires at once, so the
     runner is never asked on the happy path. */
  const events = [];
  let launches = 0;
  const kids = [];
  const h = sup.superviseStreaming({ name: 'a', cwd: 'C:\w' }, {
    liveReader: NOBODY_LIVE,
    throttleMs: 0, now: () => 0, setTimer: (fn) => fn(),
    onEvent: (e) => events.push(e.action),
    launch: () => { launches += 1; const c = fakeChild(); kids.push(c); return { ok: true, sessionId: 's', resumed: launches > 1, child: c }; },
  });
  kids[0].die(0);
  assert.deepEqual(events, ['started', 'died', 'resumed']);
  assert.equal(launches, 2);
  h.stop();
});

test('#570 7c exit and close cannot both count as one death', () => {
  /* Both events arrive for one exit. Acting on both would double-count the death
     and burn the throttle budget twice as fast as the crash is happening. */
  let launches = 0;
  const kids = [];
  const h = sup.superviseStreaming({ name: 'a', cwd: 'C:\w' }, {
    liveReader: NOBODY_LIVE,
    throttleMs: 0, now: () => 0, setTimer: (fn) => fn(),
    launch: () => { launches += 1; const c = fakeChild(); kids.push(c); return { ok: true, sessionId: 's', child: c }; },
  });
  kids[0].emit('exit', 1);
  kids[0].emit('exit', 1);        // a second signal for the SAME death
  assert.equal(launches, 2, 'one death, one restart');
  h.stop();
});

test('#570 7c THE THROTTLE bounds a crash loop instead of spinning', () => {
  const waits = [];
  let t = 0;
  const kids = [];
  const h = sup.superviseStreaming({ name: 'a', cwd: 'C:\w' }, {
    liveReader: NOBODY_LIVE,
    throttleMs: 30000,
    now: () => t,
    setTimer: (fn, ms) => { waits.push(ms); t += ms; fn(); },
    launch: () => { const c = fakeChild(); kids.push(c); return { ok: true, sessionId: 's', child: c }; },
  });
  kids[0].die(1);                       // dies instantly
  assert.deepEqual(waits, [30000], 'the restart waits the throttle out rather than spinning');
  kids[1].die(1);
  assert.deepEqual(waits, [30000, 30000], 'and keeps limping, once per death');
  h.stop();
});

test('#570 7c send() writes ONE json line, and refuses honestly when nothing is up', () => {
  const kids = [];
  const h = sup.superviseStreaming({ name: 'a', cwd: 'C:\w' }, {
    liveReader: NOBODY_LIVE,
    throttleMs: 0, now: () => 0, setTimer: () => {},   // no restart, so the death sticks
    launch: () => { const c = fakeChild(); kids.push(c); return { ok: true, sessionId: 's', child: c }; },
  });

  assert.deepEqual(h.send('hello'), { ok: true });
  assert.equal(kids[0].written.length, 1);
  assert.deepEqual(JSON.parse(kids[0].written[0]), {
    type: 'user', message: { role: 'user', content: [{ type: 'text', text: 'hello' }] },
  });

  kids[0].die(0);
  const r = h.send('anyone there?');
  assert.equal(r.ok, false, 'a delivery with nothing to deliver to must not read as sent');
  assert.match(r.because, /not running/);
  h.stop();
});

/** A piped agent with stdout and stderr, whose stdin answers the flush callback. */
function streamingChild(pid) {
  const c = fakeChild();
  c.pid = pid;
  c.stdout = new EventEmitter();
  c.stderr = new EventEmitter();
  c.stdin.write = (s, cb) => { c.written.push(s); if (typeof cb === 'function') cb(null); };
  return c;
}

/** A stream sink that records every call in order. */
function streamSink() {
  const calls = [];
  return {
    calls,
    started: (pid, sid) => calls.push(['started', pid, sid]),
    event: (e) => calls.push(['event', e && e.type]),
    wrote: () => calls.push(['wrote']),
    stopped: () => calls.push(['stopped']),
    rekey: (sid) => calls.push(['rekey', sid]),
  };
}

/* #2669: a /clear rotates the session id; the supervisor must follow it. */
function clearingSupervisor(name, opts) {
  const kids = [];
  const events = [];
  const sink = streamSink();
  const oldId = require('node:crypto').randomUUID();
  win32sessions.record(oldId, { name, runner: 'claude' });
  const h = sup.superviseStreaming({ name, cwd: 'C:\w', runner: 'claude' }, Object.assign({
    liveReader: NOBODY_LIVE,
    throttleMs: 0, now: () => 0, setTimer: () => {},
    stream: sink,
    onEvent: (e) => events.push(e),
    launch: () => { const c = streamingChild(7000 + kids.length); kids.push(c); return { ok: true, sessionId: oldId, child: c }; },
  }, opts));
  const say = (i, obj) => kids[i].stdout.emit('data', Buffer.from(JSON.stringify(obj) + '\n'));
  return { h, kids, events, sink, oldId, say };
}

/* #2720: a fresh start prunes the agent's rows for sessions that have ended. */
function freshStartSupervisor(name, opts) {
  const kids = [];
  const events = [];
  const newId = require('node:crypto').randomUUID();
  win32sessions.record(newId, { name, runner: 'claude' });   // what prepareSession writes for the birth
  const h = sup.superviseStreaming({ name, cwd: 'C:\w', runner: 'claude' }, Object.assign({
    liveReader: NOBODY_LIVE,
    throttleMs: 0, now: () => 0, setTimer: () => {},
    onEvent: (e) => events.push(e),
    launch: () => { const c = streamingChild(7200 + kids.length); kids.push(c); return { ok: true, sessionId: newId, resumed: false, child: c }; },
  }, opts));
  return { h, kids, events, newId };
}

test('#2720 a FRESH start forgets the agent\'s ended sessions, keeps the new one, and never touches another agent', () => {
  const ended = [require('node:crypto').randomUUID(), require('node:crypto').randomUUID()];
  for (const id of ended) win32sessions.record(id, { name: 'prune-1', runner: 'claude' });
  const someoneElse = require('node:crypto').randomUUID();
  win32sessions.record(someoneElse, { name: 'prune-other', runner: 'claude' });
  const t = freshStartSupervisor('prune-1');
  const rec = win32sessions.read();
  assert.ok(ended.every((id) => !rec[id]), 'the ended sessions are forgotten');
  assert.ok(rec[t.newId], 'the session just started stays');
  assert.ok(rec[someoneElse], 'another agent\'s row is untouched');
  const said = t.events.find((e) => e.action === 'pruned');
  assert.ok(said && /forgot 2 ended sessions/.test(said.because), 'and the task log says how many');
  t.h.stop();
  win32sessions.forget(someoneElse);
});

test('#2720 a RESUME prunes nothing: it adds no row', () => {
  const t = resumingSupervisor('prune-2');           // its first start is fresh, and prunes then
  const lateRow = require('node:crypto').randomUUID();
  win32sessions.record(lateRow, { name: 'prune-2', runner: 'claude' });
  t.kids[0].die(1);                                    // the crash comes back as a resume
  assert.deepEqual(t.asked, [null, t.firstId]);
  assert.equal(win32sessions.isOurs(lateRow), true, 'a resume leaves every row alone');
  t.h.stop();
});

test('#2720 a prune that fails or throws is SAID, and the start still stands', () => {
  for (const pruneName of [
    () => ({ ok: false, because: 'the record is busy' }),
    () => { throw Object.assign(new Error('x'), { code: 'EIO' }); },
  ]) {
    const t = freshStartSupervisor('prune-3', {
      sessions: { record: () => ({ ok: true }), forget: () => ({ ok: true }), read: () => ({}), pruneName },
    });
    assert.ok(t.events.some((e) => e.action === 'started'), 'the agent started');
    const said = t.events.find((e) => e.action === 'prune-failed');
    assert.ok(said && /record is busy|EIO/.test(said.because), 'and the failed prune is on the task log');
    assert.equal(t.kids.length, 1, 'nothing was undone or retried because of it');
    t.h.stop();
  }
});

/* #2726: a resume of a session that has no saved conversation. The shape is the
   one measured on the box (Claude Code 2.1.268). */
const NO_CONVERSATION = (id) => ({
  type: 'result', subtype: 'error_during_execution', is_error: true, num_turns: 0, session_id: id,
  errors: ['No conversation found with session ID: ' + id],
});

function resumingSupervisor(name, opts) {
  const kids = [];
  const events = [];
  const asked = [];
  const firstId = require('node:crypto').randomUUID();
  win32sessions.record(firstId, { name, runner: 'claude' });
  const h = sup.superviseStreaming({ name, cwd: 'C:\w', runner: 'claude' }, Object.assign({
    liveReader: NOBODY_LIVE,
    throttleMs: 0, now: () => 0, setTimer: (fn) => fn(),
    onEvent: (e) => events.push(e),
    launch: (spec) => {
      asked.push(spec.resumeSessionId || null);
      const c = streamingChild(7100 + kids.length); kids.push(c);
      const sessionId = spec.resumeSessionId || (kids.length === 1 ? firstId : require('node:crypto').randomUUID());
      return { ok: true, sessionId, resumed: Boolean(spec.resumeSessionId), child: c };
    },
  }, opts));
  const say = (i, obj) => kids[i].stdout.emit('data', Buffer.from(JSON.stringify(obj) + '\n'));
  return { h, kids, events, asked, firstId, say };
}

test('#2726 a resume with NO saved conversation starts fresh instead of resuming forever', () => {
  const t = resumingSupervisor('nores-1');
  t.kids[0].die(1);                                   // a crash before any turn: back as a resume
  assert.deepEqual(t.asked, [null, t.firstId], 'the first return is a resume of the same id');
  t.say(1, NO_CONVERSATION(t.firstId));               // claude: there is nothing to resume
  t.kids[1].die(1);
  assert.deepEqual(t.asked, [null, t.firstId, null], 'the next start is a birth, not the same resume again');
  assert.equal(win32sessions.isOurs(t.firstId), false, 'the row that nothing can resume is forgotten');
  const said = t.events.find((e) => e.action === 'resume-impossible');
  assert.ok(said && said.sessionId === t.firstId && /no saved conversation/.test(said.because), 'and the task log says why');
  const i = t.events.indexOf(said);
  assert.equal(t.events[i - 1].action, 'died', 'the death is logged first');
  assert.equal(t.events[i - 1].sessionId, t.firstId, 'and still names the session that died');
  t.h.stop();
});

test('#2726 only claude\'s structured error counts: a non-error result, or errors that are not a list, change nothing and never throw', () => {
  /* A future claude could word the same fact differently. Neither shape may
     abandon a conversation, and a non-list `errors` must not throw inside the
     stdout handler (review round 2). */
  const t = resumingSupervisor('nores-6');
  t.kids[0].die(1);
  t.say(1, { type: 'result', is_error: false, errors: ['No conversation found with session ID: ' + t.firstId] });
  t.say(1, { type: 'result', is_error: true, errors: 'No conversation found with session ID: ' + t.firstId });
  t.kids[1].die(1);
  assert.deepEqual(t.asked, [null, t.firstId, t.firstId], 'neither shape abandons the conversation');
  assert.ok(!t.events.some((e) => e.action === 'resume-impossible'));
  t.h.stop();
});

test('#2726 a stop during a failed resume decides no next start, and keeps the row', () => {
  /* Only a stop makes a dying resumed child not the current one: `stop()` clears
     `child` first. A stopped supervisor is not restarting anything, so it must not
     forget the row or say it is starting fresh (review round 1). */
  const t = resumingSupervisor('nores-5');
  t.kids[0].die(1);
  t.say(1, NO_CONVERSATION(t.firstId));
  t.h.stop();
  t.kids[1].die(1);
  assert.ok(!t.events.some((e) => e.action === 'resume-impossible'), 'nothing is started, fresh or otherwise');
  assert.equal(win32sessions.isOurs(t.firstId), true, 'and the row stays');
});

test('#2726 a resume that dies for ANY other reason still resumes the same conversation', () => {
  const t = resumingSupervisor('nores-2');
  t.kids[0].die(1);
  t.say(1, { type: 'result', subtype: 'error_during_execution', is_error: true, errors: ['API Error: 529 overloaded'] });
  t.kids[1].die(1);
  assert.deepEqual(t.asked, [null, t.firstId, t.firstId], 'a real conversation is never abandoned over another error');
  assert.equal(win32sessions.isOurs(t.firstId), true, 'and its row stays');
  assert.ok(!t.events.some((e) => e.action === 'resume-impossible'));
  t.h.stop();
});

test('#2726 only a RESUMED run can say there is nothing to resume', () => {
  const t = resumingSupervisor('nores-3');
  t.say(0, NO_CONVERSATION(t.firstId));               // a fresh start never keys on it
  t.kids[0].die(1);
  assert.deepEqual(t.asked, [null, t.firstId], 'the crash still comes back as a resume');
  assert.ok(!t.events.some((e) => e.action === 'resume-impossible'));
  t.h.stop();
});

test('#2726 a dead id whose row cannot be forgotten is SAID, and the agent still starts fresh', () => {
  const t = resumingSupervisor('nores-4', {
    sessions: { record: () => ({ ok: true }), forget: () => ({ ok: false, because: 'the record is busy' }), read: () => ({}) },
  });
  t.kids[0].die(1);
  t.say(1, NO_CONVERSATION(t.firstId));
  t.kids[1].die(1);
  assert.deepEqual(t.asked, [null, t.firstId, null]);
  assert.ok(t.events.some((e) => e.action === 'forget-failed' && /record is busy/.test(e.because)));
  t.h.stop();
});

test('#2669 an init with a NEW session id moves ownership, the resume id, and the state file', () => {
  const t = clearingSupervisor('clr-1');
  const newId = require('node:crypto').randomUUID();
  t.say(0, { type: 'system', subtype: 'init', session_id: newId });
  const rec = win32sessions.read();
  assert.equal(rec[newId] && rec[newId].name, 'clr-1', 'the new id is recorded under the same name');
  assert.equal(rec[t.oldId], undefined, 'and the old one is forgotten');
  assert.equal(t.h.sessionId, newId, 'a crash relaunch now resumes the conversation AFTER the clear');
  assert.ok(t.sink.calls.some((c) => c[0] === 'rekey' && c[1] === newId), 'the state file follows');
  assert.ok(t.events.some((e) => e.action === 'rekeyed' && e.from === t.oldId && e.sessionId === newId
    && e.because.includes(t.oldId) && e.because.includes(newId)), 'the task log line names both ids');
  const iRekey = t.sink.calls.findIndex((c) => c[0] === 'rekey');
  const iInit = t.sink.calls.findIndex((c) => c[0] === 'event' && c[1] === 'system');
  assert.ok(iRekey >= 0 && iRekey < iInit, 'the state file follows BEFORE the turn\'s events are published');
  t.h.stop();
});

test('#2669 a failed record is RETRIED until it lands -- it cannot heal on its own', () => {
  let attempts = 0;
  const timers = [];
  const forgotten = [];
  const t = clearingSupervisor('clr-4', {
    setTimer: (fn) => timers.push(fn),
    sessions: {
      record: () => { attempts += 1; return attempts === 1 ? { ok: false, because: 'the record is busy' } : { ok: true }; },
      forget: (id) => { forgotten.push(id); return { ok: true }; },
      read: () => ({}),
    },
  });
  const newId = require('node:crypto').randomUUID();
  t.say(0, { type: 'system', subtype: 'init', session_id: newId });
  assert.equal(t.h.sessionId, t.oldId, 'nothing moves on the failure');
  const failed = t.events.find((e) => e.action === 'rekey-failed');
  assert.ok(failed && failed.because.includes(newId) && /keep trying/.test(failed.because));
  assert.equal(timers.length, 1, 'a retry is armed');
  timers[0]();
  assert.equal(t.h.sessionId, newId, 'the retry lands the new id');
  assert.deepEqual(forgotten, [t.oldId], 'and only then is the old one forgotten');
  assert.ok(t.events.some((e) => e.action === 'rekeyed'));
  t.h.stop();
});

test('#2669 the retry stops when the child is replaced, and gives up after its attempts', () => {
  let attempts = 0;
  const timers = [];
  const failing = { record: () => { attempts += 1; return { ok: false, because: 'broken' }; }, forget: () => ({ ok: true }), read: () => ({}) };
  const t = clearingSupervisor('clr-5', { setTimer: (fn) => timers.push(fn), sessions: failing });
  t.say(0, { type: 'system', subtype: 'init', session_id: require('node:crypto').randomUUID() });
  t.kids[0].die(1);                         // replaced: the relaunch timer is armed after the retry
  const before = attempts;
  timers[0]();                              // the rekey retry, for a child that is gone
  assert.equal(attempts, before, 'a replaced child\'s rekey is not retried');
  t.h.stop();

  let n = 0;
  const q = [];
  const u = clearingSupervisor('clr-6', { setTimer: (fn) => q.push(fn), sessions: { record: () => { n += 1; return { ok: false, because: 'broken' }; }, forget: () => ({ ok: true }), read: () => ({}) } });
  u.say(0, { type: 'system', subtype: 'init', session_id: require('node:crypto').randomUUID() });
  while (q.length) q.shift()();
  assert.equal(n, 30, 'bounded: REKEY_ATTEMPTS tries, then it stops');
  const said = u.events.filter((e) => e.action === 'rekey-failed');
  assert.equal(said.length, 2, 'the log says it once when it starts trying and once when it stops, not thirty times');
  assert.match(said[1].because, /stopped trying/);
  u.h.stop();
});

test('#2669 a NEWER id supersedes a pending retry: the older one is never recorded after it', () => {
  /* Two /clears in a row: B's record fails, then C arrives before B's retry fires.
     Retrying B would record it after C and move the resume id back to the wrong
     conversation (review round 3: the `pendingRekey === id` guard was unpinned). */
  const recorded = [];
  const timers = [];
  const t = clearingSupervisor('clr-8', {
    setTimer: (fn) => timers.push(fn),
    sessions: { record: (id) => { recorded.push(id); return { ok: false, because: 'the record is busy' }; }, forget: () => ({ ok: true }), read: () => ({}) },
  });
  const B = require('node:crypto').randomUUID();
  const C = require('node:crypto').randomUUID();
  t.say(0, { type: 'system', subtype: 'init', session_id: B });
  t.say(0, { type: 'system', subtype: 'init', session_id: C });
  const before = recorded.length;
  timers[0]();                              // B's retry fires after C took over
  assert.ok(!recorded.slice(before).includes(B), 'the superseded id is not retried');
  timers[1]();                              // C's own retry still runs
  assert.ok(recorded.slice(before).includes(C), 'the newest id keeps trying');
  t.h.stop();
});

test('#2669 a second init for an id already being retried starts no second chain, and never forgets the live row', () => {
  /* A message queued behind the /clear produces a second init for the same new id
     while its record is still failing (review round 5). */
  let attempts = 0;
  const timers = [];
  const forgotten = [];
  const t = clearingSupervisor('clr-10', {
    setTimer: (fn) => timers.push(fn),
    sessions: {
      record: () => { attempts += 1; return attempts <= 2 ? { ok: false, because: 'the record is busy' } : { ok: true }; },
      forget: (id) => { forgotten.push(id); return { ok: true }; },
      read: () => ({}),
    },
  });
  const B = require('node:crypto').randomUUID();
  t.say(0, { type: 'system', subtype: 'init', session_id: B });
  t.say(0, { type: 'system', subtype: 'init', session_id: B });
  assert.equal(attempts, 1, 'the second init did not start an attempt of its own');
  assert.equal(t.events.filter((e) => e.action === 'rekey-failed').length, 1, 'and the log says it once');
  while (timers.length) timers.shift()();
  assert.equal(t.h.sessionId, B, 'the one chain lands the new id');
  assert.deepEqual(forgotten, [t.oldId], 'only the OLD id is forgotten, never the live one');
  t.h.stop();
});

test('#2669 after a retry chain gives up, a later init for the same id tries again', () => {
  let n = 0;
  const q = [];
  const t = clearingSupervisor('clr-11', {
    setTimer: (fn) => q.push(fn),
    sessions: { record: () => { n += 1; return { ok: false, because: 'broken' }; }, forget: () => ({ ok: true }), read: () => ({}) },
  });
  const B = require('node:crypto').randomUUID();
  t.say(0, { type: 'system', subtype: 'init', session_id: B });
  while (q.length) q.shift()();
  assert.equal(n, 30, 'the chain used its attempts');
  t.say(0, { type: 'system', subtype: 'init', session_id: B });
  assert.equal(n, 31, 'a chain that gave up does not block a fresh try');
  t.h.stop();
});

test('#2669 once a NEWER id lands, the older pending retry never runs again', () => {
  /* B's record fails and a retry is armed; C then records at once. If the success
     did not clear the pending id, B's late retry would pass every guard, record B,
     move the resume id back, and forget C's live row (review round 7). */
  const B = require('node:crypto').randomUUID();
  const C = require('node:crypto').randomUUID();
  let bMayLand = false;
  const timers = [];
  const forgotten = [];
  const t = clearingSupervisor('clr-13', {
    setTimer: (fn) => timers.push(fn),
    sessions: {
      record: (id) => (id === B && !bMayLand ? { ok: false, because: 'the record is busy' } : { ok: true }),
      forget: (id) => { forgotten.push(id); return { ok: true }; },
      read: () => ({}),
    },
  });
  t.say(0, { type: 'system', subtype: 'init', session_id: B });   // fails: a retry is armed for B
  t.say(0, { type: 'system', subtype: 'init', session_id: C });   // lands at once
  bMayLand = true;                                                  // B would succeed now, if retried
  while (timers.length) timers.shift()();
  assert.equal(t.h.sessionId, C, 'the resume id stays on the newest session');
  assert.ok(!forgotten.includes(C), 'and the live row is never forgotten');
  t.h.stop();
});

test('#2669 a relaunched child is never blocked by a retry its dead predecessor left pending', () => {
  let attempts = 0;
  const timers = [];
  const t = clearingSupervisor('clr-12', {
    setTimer: (fn) => timers.push(fn),
    sessions: { record: () => { attempts += 1; return { ok: false, because: 'the record is busy' }; }, forget: () => ({ ok: true }), read: () => ({}) },
  });
  const B = require('node:crypto').randomUUID();
  t.say(0, { type: 'system', subtype: 'init', session_id: B });   // fails: a chain for B, owned by child 0
  t.kids[0].die(1);                                                 // crash: a relaunch is scheduled
  while (t.kids.length < 2 && timers.length) timers.shift()();      // the dead child's retry no-ops; the relaunch runs
  assert.equal(t.kids.length, 2, 'the agent was relaunched');
  const before = attempts;
  t.say(1, { type: 'system', subtype: 'init', session_id: B });    // the new child announces B
  assert.equal(attempts, before + 1, 'the new child tries to record it; a stale pending flag does not swallow it');
  t.h.stop();
});

test('#2669 a pending rekey retry writes nothing once the loop is stopped', () => {
  let attempts = 0;
  const timers = [];
  const t = clearingSupervisor('clr-9', {
    setTimer: (fn) => timers.push(fn),
    sessions: { record: () => { attempts += 1; return { ok: false, because: 'the record is busy' }; }, forget: () => ({ ok: true }), read: () => ({}) },
  });
  t.say(0, { type: 'system', subtype: 'init', session_id: require('node:crypto').randomUUID() });
  const before = attempts;
  t.h.stop();
  timers[0]();                              // the retry armed before the stop fires late
  assert.equal(attempts, before, 'no ownership write after the supervisor was told to stop');
});

test('#2669 a record that THROWS is a failed record, not a dead supervisor', () => {
  /* The call runs inside the stdout handler, so a throw that escaped would take the
     agent's supervisor down with it (review round 10). */
  const timers = [];
  const t = clearingSupervisor('clr-14', {
    setTimer: (fn) => timers.push(fn),
    sessions: { record: () => { throw Object.assign(new Error('disk said no'), { code: 'EIO' }); }, forget: () => ({ ok: true }), read: () => ({}) },
  });
  const newId = require('node:crypto').randomUUID();
  t.say(0, { type: 'system', subtype: 'init', session_id: newId });
  assert.equal(t.h.sessionId, t.oldId, 'nothing moves');
  const failed = t.events.find((e) => e.action === 'rekey-failed');
  assert.ok(failed && /EIO/.test(failed.because), 'the failure is said, with its code');
  assert.equal(timers.length, 1, 'and it is retried like any failed record');
  t.h.stop();
});

test('#2669 a forget that THROWS is said with its code, and the rekey still stands', () => {
  const t = clearingSupervisor('clr-15', {
    sessions: { record: () => ({ ok: true }), forget: () => { throw Object.assign(new Error('busy'), { code: 'EBUSY' }); }, read: () => ({}) },
  });
  const newId = require('node:crypto').randomUUID();
  t.say(0, { type: 'system', subtype: 'init', session_id: newId });
  assert.equal(t.h.sessionId, newId, 'the rekey stands');
  const said = t.events.find((e) => e.action === 'forget-failed');
  assert.ok(said && said.sessionId === t.oldId && /EBUSY/.test(said.because));
  t.h.stop();
});

test('#2669 a forget that fails is SAID: the old id still answers to this name', () => {
  const t = clearingSupervisor('clr-7', {
    sessions: { record: () => ({ ok: true }), forget: () => ({ ok: false, because: 'the record is busy' }), read: () => ({}) },
  });
  const newId = require('node:crypto').randomUUID();
  t.say(0, { type: 'system', subtype: 'init', session_id: newId });
  assert.equal(t.h.sessionId, newId, 'the rekey itself stands');
  const said = t.events.find((e) => e.action === 'forget-failed');
  assert.ok(said && said.sessionId === t.oldId && /record is busy/.test(said.because));
  t.h.stop();
});

test('#2669 the same id, a hook event carrying a new id, or a replaced child\'s line changes nothing', () => {
  const t = clearingSupervisor('clr-2', { setTimer: (fn) => fn() });
  const newId = require('node:crypto').randomUUID();
  t.say(0, { type: 'system', subtype: 'init', session_id: t.oldId });           // the normal first turn
  t.say(0, { type: 'system', subtype: 'hook_started', session_id: newId });     // config-dependent: not the gate
  assert.equal(t.h.sessionId, t.oldId);
  assert.ok(!t.sink.calls.some((c) => c[0] === 'rekey'));
  t.kids[0].die(1);                                                              // relaunch: kids[1] is current
  t.say(0, { type: 'system', subtype: 'init', session_id: newId });             // a late line from the dead one
  assert.equal(t.h.sessionId, t.oldId, 'a replaced child cannot move the id');
  t.h.stop();
});

test('#2669 a record that FAILS leaves everything on the old id, and says so', () => {
  const forgotten = [];
  const t = clearingSupervisor('clr-3', {
    sessions: { record: () => ({ ok: false, because: 'the store is busy' }), forget: (id) => forgotten.push(id), read: () => ({}) },
  });
  const newId = require('node:crypto').randomUUID();
  t.say(0, { type: 'system', subtype: 'init', session_id: newId });
  assert.equal(t.h.sessionId, t.oldId, 'the resume id is not stranded on an unrecorded session');
  assert.deepEqual(forgotten, [], 'the old row is kept, so the agent stays visible');
  assert.ok(!t.sink.calls.some((c) => c[0] === 'rekey'));
  assert.ok(t.events.some((e) => e.action === 'rekey-failed' && /store is busy/.test(e.because)));
  t.h.stop();
});

test('#570 7c-5 the supervisor publishes its agent: the start, every stream event, a flushed write, the death', () => {
  const kids = [];
  const sink = streamSink();
  const h = sup.superviseStreaming({ name: 'a', cwd: 'C:\w' }, {
    liveReader: NOBODY_LIVE,
    throttleMs: 0, now: () => 0, setTimer: () => {},
    stream: sink,
    launch: () => { const c = streamingChild(4100); kids.push(c); return { ok: true, sessionId: 'sid-s', child: c }; },
  });
  // A line split across two chunks is still one event.
  kids[0].stdout.emit('data', Buffer.from('{"type":"system","subtype":"init"}\n{"type":"assi'));
  kids[0].stdout.emit('data', Buffer.from('stant"}\n{"type":"result"}\n'));
  h.send('hello', () => {});
  kids[0].die(0);
  assert.deepEqual(sink.calls, [
    ['started', 4100, 'sid-s'],
    ['event', 'system'], ['event', 'assistant'], ['event', 'result'],
    ['wrote'],
    ['stopped'],
  ]);
  h.stop();
});

test('#570 7c-5 a REPLACED child\'s late output says nothing about the one that replaced it', () => {
  const kids = [];
  const sink = streamSink();
  const h = sup.superviseStreaming({ name: 'a', cwd: 'C:\w' }, {
    liveReader: NOBODY_LIVE,
    throttleMs: 0, now: () => 0, setTimer: (fn) => fn(),
    stream: sink,
    launch: () => { const c = streamingChild(5000 + kids.length); kids.push(c); return { ok: true, sessionId: 'sid-r', child: c }; },
  });
  kids[0].die(1);                        // restarts at once: kids[1] is the agent now
  assert.deepEqual(sink.calls.slice(-1), [['started', 5001, 'sid-r']]);
  sink.calls.length = 0;
  kids[0].stdout.emit('data', Buffer.from('{"type":"assistant"}\n'));   // a late line from the dead one
  assert.deepEqual(sink.calls, [], 'the old process said nothing about the new one');
  h.stop();
});

test('#570 7c-5 a clean STOP clears the state, and the agent\'s later exit does not clear it twice', () => {
  /* stop() drops `child` before the agent exits, so the death handler's
     current-child guard skips it; without the clear in stop() a turn cut off by
     the stop would stay WORKING on disk. */
  const kids = [];
  const sink = streamSink();
  const h = sup.superviseStreaming({ name: 'a', cwd: 'C:\w' }, {
    liveReader: NOBODY_LIVE,
    throttleMs: 0, now: () => 0, setTimer: () => {},
    stream: sink,
    launch: () => { const c = streamingChild(7); kids.push(c); return { ok: true, sessionId: 's', child: c }; },
  });
  h.send('hello', () => {});
  sink.calls.length = 0;
  h.stop();
  assert.deepEqual(sink.calls, [['stopped']], 'the stop clears');
  kids[0].stdout.emit('data', Buffer.from('{"type":"result"}\n'));   // its last line, during shutdown
  kids[0].die(0);                                                     // then its exit
  assert.deepEqual(sink.calls, [['stopped']], 'nothing after the stop publishes or clears again');
});

test('#570 7c-5 a flush that lands after its child was REPLACED does not mark the new agent busy', () => {
  /* Found in review round 2, reproduced: a write to C1 is still flushing when C1
     dies and the restart brings up C2 (idle). C1's late flush said "a message
     reached it" about a process that is gone, and published idle C2 as WORKING
     with nothing to correct it until C2's next event. */
  const kids = [];
  const sink = streamSink();
  let pendingFlush = null;
  const h = sup.superviseStreaming({ name: 'a', cwd: 'C:\w' }, {
    liveReader: NOBODY_LIVE,
    throttleMs: 0, now: () => 0, setTimer: (fn) => fn(),
    stream: sink,
    launch: () => { const c = streamingChild(6000 + kids.length); kids.push(c); return { ok: true, sessionId: 'sid-late', child: c }; },
  });
  kids[0].stdin.write = (s, cb) => { pendingFlush = cb; };   // the flush has not landed yet
  let answered = null;
  h.send('hello', (r) => { answered = r; });
  kids[0].die(1);                                            // C1 dies; C2 comes up at once
  assert.deepEqual(sink.calls.slice(-1), [['started', 6001, 'sid-late']]);
  sink.calls.length = 0;
  pendingFlush(null);                                        // C1's flush lands now
  assert.deepEqual(sink.calls, [], 'news about the dead process is not news about the new one');
  assert.deepEqual(answered, { ok: true }, 'the sender is still told its bytes left: delivery is a separate question');
  h.stop();
});

test('#570 headless: a supervisor whose task was ended never starts the agent again', () => {
  /* Remove runs /End (killing the host) and then kills the agent. The supervisor
     outlives its host by up to a second, sees its agent die, and used to relaunch
     it: a removed agent briefly back, owned by nobody. mayStart is asked right
     before every launch. */
  const kids = [];
  const events = [];
  let hostAlive = true;
  const h = sup.superviseStreaming({ name: 'a', cwd: 'C:\w' }, {
    liveReader: NOBODY_LIVE,
    throttleMs: 0, now: () => 0, setTimer: (fn) => fn(),
    mayStart: () => hostAlive,
    onEvent: (e) => events.push(e.action),
    launch: () => { const c = streamingChild(1); kids.push(c); return { ok: true, sessionId: 's', child: c }; },
  });
  assert.equal(kids.length, 1, 'a live host starts its agent');
  hostAlive = false;                 // /End killed the host
  kids[0].die(1);                    // then the remove killed the agent
  assert.equal(kids.length, 1, 'no relaunch for a task that was ended');
  assert.ok(events.includes('not-starting'), 'and it says so on the task log');
  h.stop();
});

test('#9236 a task ended DURING the running-agents lookup does not launch, and a live one still does', () => {
  /* The lookup (`claude agents --json`) can take up to 15 s and a board restart ends the task inside it. Homer measured
     the old supervisor's `--resume` beside the new one in 2 of 15 restarts. The host is killed from inside the lookup
     here, so only a check made AFTER it can see that. The control keeps the host alive and must launch. */
  for (const killDuringLookup of [true, false]) {
    const kids = [];
    const events = [];
    let hostAlive = true;
    let lookups = 0;
    const h = sup.superviseStreaming({ name: 'r', cwd: 'C:\\w' }, {
      liveReader: () => { lookups += 1; if (killDuringLookup && lookups === 2) hostAlive = false; return []; },
      throttleMs: 0, now: () => 0, setTimer: (fn) => fn(),
      mayStart: () => hostAlive,
      onEvent: (e) => events.push(e.action),
      launch: () => { const c = streamingChild(1 + kids.length); kids.push(c); return { ok: true, sessionId: 's', child: c }; },
    });
    assert.equal(kids.length, 1, 'the first start launches');
    events.length = 0;
    kids[0].die(1);                  // a crash: the restart's lookup is the second one
    assert.equal(lookups, 2, 'the restart did look');
    if (killDuringLookup) {
      assert.equal(kids.length, 1, 'no launch for a task ended during the lookup');
      assert.ok(events.includes('not-starting'), 'and it says so on the task log');
    } else {
      assert.equal(kids.length, 2, 'control: a live task relaunches after the same lookup');
      assert.ok(!events.includes('not-starting'));
    }
    h.stop();
  }
});

test('#9236 a supervisor whose task was ended refuses a send, and types nothing', () => {
  const kids = [];
  const written = [];
  let hostAlive = true;
  const h = sup.superviseStreaming({ name: 's', cwd: 'C:\\w' }, {
    liveReader: NOBODY_LIVE,
    throttleMs: 0, now: () => 0, setTimer: (fn) => fn(),
    mayStart: () => hostAlive,
    launch: () => { const c = streamingChild(1); kids.push(c); return { ok: true, sessionId: 's', child: c }; },
  });
  kids[0].stdin.write = (line, cb) => { written.push(line); if (cb) cb(null); };
  assert.deepEqual(h.send('one'), { ok: true }, 'control: a live task takes the message');
  assert.equal(written.length, 1);
  hostAlive = false;
  let answered = null;
  const r = h.send('two', (x) => { answered = x; });
  assert.equal(r.ok, false);
  assert.ok(!r.unsure, 'nothing was written, so it is a definite no');
  assert.match(r.because, /task was ended/);
  assert.deepEqual(answered, r, 'the callback gets the same answer');
  assert.equal(written.length, 1, 'and nothing reached the agent');
  h.stop();
});

test('#570 every finished run retires ITS OWN token: a crash, a relaunch, then a stop', () => {
  /* Each launch mints a credential for that run (a resume included). Without
     retiring the dead run's, every crash-restart left one more live token behind
     for the agent. The death handler retires by the run's own instance, and a
     clean stop ends the child through that same path. */
  const kids = [];
  const retired = [];
  let n = 0;
  const h = sup.superviseStreaming({ name: 'tok', cwd: 'C:\w' }, {
    liveReader: NOBODY_LIVE,
    throttleMs: 0, now: () => 0, setTimer: (fn) => fn(),
    retireRun: (name, instance) => retired.push(name + '/' + instance),
    launch: () => { n += 1; const c = fakeChild(); kids.push(c); return { ok: true, sessionId: 's', child: c, instance: 'inst-' + n }; },
  });
  assert.deepEqual(retired, [], 'a live run keeps its token');
  kids[0].die(1);                                 // crash: relaunches as inst-2
  assert.deepEqual(retired, ['tok/inst-1'], 'the crashed run\'s token is retired');
  h.stop();
  kids[1].die(0);                                 // the stop's exit arrives
  assert.deepEqual(retired, ['tok/inst-1', 'tok/inst-2'], 'and the stopped run\'s too, exactly once each');
});

test('#570 a token that cannot be retired is SAID on the task log, not swallowed', () => {
  for (const retireRun of [
    () => ({ ok: false, because: 'the token store is busy' }),
    () => { throw Object.assign(new Error('busy'), { code: 'EBUSY' }); },
  ]) {
    const kids = [];
    const events = [];
    const h = sup.superviseStreaming({ name: 'stuck', cwd: 'C:\w' }, {
      liveReader: NOBODY_LIVE,
      throttleMs: 0, now: () => 0, setTimer: () => {},
      onEvent: (e) => events.push(e),
      retireRun,
      launch: () => { const c = fakeChild(); kids.push(c); return { ok: true, sessionId: 's', child: c, instance: 'inst-1' }; },
    });
    kids[0].die(1);
    const said = events.find((e) => e.action === 'token-not-retired');
    assert.ok(said, 'the failure reaches the task log');
    assert.match(said.because, /store is busy|EBUSY/);
    h.stop();
  }
});

test('#570 a run that got NO token says so when it starts, since the board will refuse its reports', () => {
  const events = [];
  const h = sup.superviseStreaming({ name: 'tokenless', cwd: 'C:\w' }, {
    liveReader: NOBODY_LIVE,
    throttleMs: 0, now: () => 0, setTimer: () => {},
    onEvent: (e) => events.push(e),
    launch: () => ({ ok: true, sessionId: 's', child: fakeChild(), tokenBecause: 'the token store is busy' }),
  });
  const started = events.find((e) => e.action === 'started');
  assert.match(started.because, /no reporting token: the token store is busy/);
  h.stop();
});

test('#570 a RESUMED run that got no token says so too -- the crash-restart is the case this branch fixes', () => {
  const events = [];
  const kids = [];
  let n = 0;
  const h = sup.superviseStreaming({ name: 'tokenless-2', cwd: 'C:\w' }, {
    liveReader: NOBODY_LIVE,
    throttleMs: 0, now: () => 0, setTimer: (fn) => fn(),
    onEvent: (e) => events.push(e),
    launch: (spec) => {
      n += 1; const c = fakeChild(); kids.push(c);
      return { ok: true, sessionId: 's', child: c, resumed: Boolean(spec.resumeSessionId),
        tokenBecause: n === 1 ? null : 'the token store is busy' };
    },
  });
  assert.ok(!('because' in events.find((e) => e.action === 'started')), 'a run WITH a token says nothing extra');
  kids[0].die(1);                                   // crash: comes back as a resume, with no token
  const resumed = events.find((e) => e.action === 'resumed');
  assert.ok(resumed, 'the crash came back as a resume');
  assert.match(resumed.because, /no reporting token: the token store is busy/);
  h.stop();
});

test('#570 the supervisor\'s REAL retire (nothing injected) takes the dead run\'s token out of the store', () => {
  /* Every other test injects `retireRun`; `main()` injects nothing, so production
     runs the default. This pins that default against the real (sandboxed) token
     store (review round 5: replacing it with a no-op stayed green). */
  const sendertoken = require('./sendertoken');
  const minted = sendertoken.mint('realretire');
  assert.equal(minted.ok, true, minted.because);
  const kids = [];
  const h = sup.superviseStreaming({ name: 'realretire', cwd: 'C:\w' }, {
    liveReader: NOBODY_LIVE,
    throttleMs: 0, now: () => 0, setTimer: () => {},
    launch: () => { const c = fakeChild(); kids.push(c); return { ok: true, sessionId: 's', child: c, instance: minted.instance }; },
  });
  assert.ok(sendertoken.live('realretire').includes(minted.instance), 'the token is live while its run is');
  h.stop();
  kids[0].die(0);
  assert.ok(!sendertoken.live('realretire').includes(minted.instance), 'and gone from the store once the run ends');
});

test('#570 a run that was launched with no token retires nothing', () => {
  const kids = [];
  const retired = [];
  const h = sup.superviseStreaming({ name: 'bare', cwd: 'C:\w' }, {
    liveReader: NOBODY_LIVE,
    throttleMs: 0, now: () => 0, setTimer: () => {},
    retireRun: (name, instance) => retired.push(instance),
    launch: () => { const c = fakeChild(); kids.push(c); return { ok: true, sessionId: 's', child: c }; },
  });
  kids[0].die(1);
  assert.deepEqual(retired, []);
  h.stop();
});

test('#570 7c-5 a failed write does not mark the agent busy', () => {
  const kids = [];
  const sink = streamSink();
  const h = sup.superviseStreaming({ name: 'a', cwd: 'C:\w' }, {
    liveReader: NOBODY_LIVE,
    throttleMs: 0, now: () => 0, setTimer: () => {},
    stream: sink,
    launch: () => { const c = streamingChild(1); kids.push(c); return { ok: true, sessionId: 's', child: c }; },
  });
  kids[0].stdin.write = (s, cb) => cb(Object.assign(new Error('pipe broke'), { code: 'EPIPE' }));
  h.send('hello', () => {});
  assert.ok(!sink.calls.some((c) => c[0] === 'wrote'), 'only a flushed write is a message the agent has');
  h.stop();
});

test('#570 7c-5 stderr is drained, and a death carries its tail to the task log', () => {
  const kids = [];
  const events = [];
  const h = sup.superviseStreaming({ name: 'a', cwd: 'C:\w' }, {
    liveReader: NOBODY_LIVE,
    throttleMs: 0, now: () => 0, setTimer: () => {},
    onEvent: (e) => events.push(e),
    launch: () => { const c = streamingChild(1); kids.push(c); return { ok: true, sessionId: 's', child: c }; },
  });
  kids[0].stderr.emit('data', Buffer.from('boom:\n  the api key\n'));
  kids[0].stderr.emit('data', Buffer.from(' was rejected\n'));
  kids[0].die(1);
  const died = events.find((e) => e.action === 'died');
  assert.equal(died.because, 'it said: boom: the api key was rejected');

  kids.length = 0;
  events.length = 0;
  const quiet = sup.superviseStreaming({ name: 'b', cwd: 'C:\w' }, {
    liveReader: NOBODY_LIVE,
    throttleMs: 0, now: () => 0, setTimer: () => {},
    onEvent: (e) => events.push(e),
    launch: () => { const c = streamingChild(2); kids.push(c); return { ok: true, sessionId: 's2', child: c }; },
  });
  kids[0].die(0);
  assert.equal(events.find((e) => e.action === 'died').because, undefined, 'a silent death invents no sentence');
  h.stop();
  quiet.stop();
});

/* kosmos#8967: three deaths on the Windows box logged only "homer died": the exit code
   was on the event but never on the line, and claude in stream-json mode reports a fatal
   error on stdout, which the stderr-only reason could not see. */
function diedWith(feed) {
  const kids = [];
  const events = [];
  const h = sup.superviseStreaming({ name: 'a', cwd: 'C:\\w' }, {
    liveReader: NOBODY_LIVE,
    throttleMs: 0, now: () => 0, setTimer: () => {},
    onEvent: (e) => events.push(e),
    launch: () => { const c = streamingChild(1); kids.push(c); return { ok: true, sessionId: 's', child: c }; },
  });
  feed(kids[0]);
  h.stop();
  return events.find((e) => e.action === 'died');
}

test('#8967 a death keeps its exit code and its signal on the event', () => {
  const coded = diedWith((c) => c.emit('exit', 3221225477, null));
  assert.equal(coded.code, 3221225477);
  assert.equal(coded.signal, null);
  const signalled = diedWith((c) => c.emit('exit', null, 'SIGTERM'));
  assert.equal(signalled.code, null);
  assert.equal(signalled.signal, 'SIGTERM');
});

test('#8967 an error result on stdout rides on the death; a successful reply never does', () => {
  const errored = diedWith((c) => {
    c.stdout.emit('data', Buffer.from(JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: 'the agent said a private thing' }) + '\n'));
    c.stdout.emit('data', Buffer.from(JSON.stringify({ type: 'result', subtype: 'error_during_execution', is_error: true, result: 'usage limit\nreached' }) + '\n'));
    c.die(1);
  });
  assert.equal(errored.because, 'its stdout said: error_during_execution: usage limit reached');

  const clean = diedWith((c) => {
    c.stdout.emit('data', Buffer.from(JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: 'the agent said a private thing' }) + '\n'));
    c.die(0);
  });
  assert.equal(clean.because, undefined, 'a successful result is the agent\'s reply, not a reason');

  const both = diedWith((c) => {
    c.stderr.emit('data', Buffer.from('boom\n'));
    c.stdout.emit('data', Buffer.from('Error: not logged in\n'));
    c.die(1);
  });
  assert.equal(both.because, 'it said: boom; its stdout said: a line that was not an event: Error: not logged in');

  const stale = diedWith((c) => {
    c.stdout.emit('data', Buffer.from(JSON.stringify({ type: 'result', subtype: 'error_max_turns', is_error: true }) + '\n'));
    c.stdout.emit('data', Buffer.from(JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: 'later turn fine' }) + '\n'));
    c.die(1);
  });
  assert.equal(stale.because, undefined, 'an error turn followed by a good one does not ride on a later, unrelated death');

  const newTurn = diedWith((c) => {
    c.stdout.emit('data', Buffer.from(JSON.stringify({ type: 'result', subtype: 'error_max_turns', is_error: true }) + '\n'));
    c.stdout.emit('data', Buffer.from(JSON.stringify({ type: 'system', subtype: 'init', session_id: 's' }) + '\n'));
    c.die(1);
  });
  assert.equal(newTurn.because, undefined, 'a crash mid-way through a NEW turn does not carry the last turn\'s error');
});

/* A child whose stdout behaves like a real pipe: open until 'end'. On Windows the last
   stdout line came AFTER 'exit' in 40 of 40 runs, so this is the order that matters. */
function pipedChild(pid) {
  const c = streamingChild(pid);
  c.stdout.readableEnded = false;
  c.stdout.end = () => { c.stdout.readableEnded = true; c.stdout.emit('end'); };
  return c;
}

test('#8967 the death waits for stdout to end, so an error printed just before exit is on the line', () => {
  const kids = [];
  const events = [];
  const h = sup.superviseStreaming({ name: 'a', cwd: 'C:\\w' }, {
    liveReader: NOBODY_LIVE,
    throttleMs: 0, now: () => 0, setTimer: () => {},
    onEvent: (e) => events.push(e),
    launch: () => { const c = pipedChild(1); kids.push(c); return { ok: true, sessionId: 's', child: c }; },
  });
  const c = kids[0];
  c.emit('exit', 1, null);
  assert.equal(events.filter((e) => e.action === 'died').length, 0, 'not yet: stdout is still open');
  c.stdout.emit('data', Buffer.from(JSON.stringify({ type: 'result', subtype: 'error_during_execution', is_error: true, result: 'limit' }) + '\n'));
  c.emit('exit', 1, null);   // a second exit during the wait counts nothing
  c.stdout.end();
  const died = events.filter((e) => e.action === 'died');
  assert.equal(died.length, 1);
  assert.equal(died[0].code, 1);
  assert.equal(died[0].because, 'its stdout said: error_during_execution: limit');
  h.stop();
});

test('#8967 a send while a dead child drains is a definite no, not an unsure', () => {
  const kids = [];
  const h = sup.superviseStreaming({ name: 'a', cwd: 'C:\\w' }, {
    liveReader: NOBODY_LIVE,
    throttleMs: 0, now: () => 0, setTimer: () => {},
    launch: () => { const c = pipedChild(1); kids.push(c); return { ok: true, sessionId: 's', child: c }; },
  });
  const c = kids[0];
  assert.equal(h.send('before').ok, true, 'control: a live child takes the write');
  c.emit('exit', 1, null);
  let answered = null;
  const r = h.send('during the drain', (x) => { answered = x; });
  assert.equal(r.ok, false);
  assert.equal(r.unsure, undefined, 'it cannot have arrived, so it is not unsure');
  assert.match(r.because, /not running/);
  assert.deepEqual(answered, r);
  assert.equal(c.written.length, 1, 'nothing more was written to the dead child');
  c.stdout.end();
  h.stop();
});

test('#8967 a stdout that never ends holds the death for the drain time, then logs it', async () => {
  const kids = [];
  const events = [];
  const h = sup.superviseStreaming({ name: 'a', cwd: 'C:\\w' }, {
    liveReader: NOBODY_LIVE,
    throttleMs: 0, now: () => 0, setTimer: () => {},
    stdoutDrainMs: 60,
    onEvent: (e) => events.push(Object.assign({ at: Date.now() }, e)),
    launch: () => { const c = pipedChild(1); kids.push(c); return { ok: true, sessionId: 's', child: c }; },
  });
  const t0 = Date.now();
  kids[0].emit('exit', 7, null);
  assert.equal(events.filter((e) => e.action === 'died').length, 0, 'held while stdout is open');
  await new Promise((r) => setTimeout(r, 200));
  const died = events.filter((e) => e.action === 'died');
  assert.equal(died.length, 1, 'the death is still logged when a grandchild keeps the pipe open');
  assert.equal(died[0].code, 7);
  assert.ok(died[0].at - t0 >= 50, 'logged after the drain wait, not at once');
  assert.ok(died[0].at - t0 < 1000, 'and bounded by the drain time, not by stdout');
  h.stop();
});

test('#8967 everything about the process is settled at exit; only the died line waits for stdout', () => {
  const kids = [];
  const events = [];
  const sink = streamSink();
  const h = sup.superviseStreaming({ name: 'a', cwd: 'C:\\w' }, {
    liveReader: NOBODY_LIVE,
    throttleMs: 0, now: () => 0, setTimer: () => {},
    stream: sink,
    onEvent: (e) => events.push(e),
    launch: () => { const c = pipedChild(1); kids.push(c); return { ok: true, sessionId: 's', child: c }; },
  });
  const c = kids[0];
  /* A write handed to the pipe before exit, whose flush lands during the drain. */
  let flush = null;
  c.stdin.write = (s, cb) => { c.written.push(s); flush = cb; };
  h.send('just before the end', () => {});
  c.emit('exit', 1, null);
  assert.equal(h.current(), null, 'the dead child is not current during the drain');
  assert.ok(sink.calls.some((x) => x[0] === 'stopped'), 'its state is stopped at exit, not after the drain');
  flush(null);
  assert.equal(sink.calls.some((x) => x[0] === 'wrote'), false, 'a flush landing on a dead child is not news about a live one');
  assert.equal(events.filter((e) => e.action === 'died').length, 0, 'the line itself waits for stdout');
  c.stdout.end();
  assert.equal(events.filter((e) => e.action === 'died').length, 1);
  h.stop();
});

test('#8967 a stdout that errors and only closes (no end) still releases the death', () => {
  const kids = [];
  const events = [];
  const h = sup.superviseStreaming({ name: 'a', cwd: 'C:\\w' }, {
    liveReader: NOBODY_LIVE,
    throttleMs: 0, now: () => 0, setTimer: () => {},
    onEvent: (e) => events.push(e),
    launch: () => { const c = pipedChild(1); kids.push(c); return { ok: true, sessionId: 's', child: c }; },
  });
  const c = kids[0];
  c.emit('exit', 3, null);
  assert.equal(events.filter((e) => e.action === 'died').length, 0);
  c.stdout.emit('close');
  const died = events.filter((e) => e.action === 'died');
  assert.equal(died.length, 1, 'close alone ends the wait');
  assert.equal(died[0].code, 3);
  c.stdout.end();   // a late end counts nothing twice
  assert.equal(events.filter((e) => e.action === 'died').length, 1);
  h.stop();
});

test('#8967 a stdout already closed is not waited on', () => {
  const kids = [];
  const events = [];
  const h = sup.superviseStreaming({ name: 'a', cwd: 'C:\\w' }, {
    liveReader: NOBODY_LIVE,
    throttleMs: 0, now: () => 0, setTimer: () => {},
    onEvent: (e) => events.push(e),
    launch: () => { const c = pipedChild(1); kids.push(c); return { ok: true, sessionId: 's', child: c }; },
  });
  kids[0].stdout.closed = true;
  kids[0].emit('exit', 4, null);
  assert.equal(events.filter((e) => e.action === 'died').length, 1);
  h.stop();
});

test('#8967 a stdout already destroyed is not waited on', () => {
  const kids = [];
  const events = [];
  const h = sup.superviseStreaming({ name: 'a', cwd: 'C:\\w' }, {
    liveReader: NOBODY_LIVE,
    throttleMs: 0, now: () => 0, setTimer: () => {},
    onEvent: (e) => events.push(e),
    launch: () => { const c = pipedChild(1); kids.push(c); return { ok: true, sessionId: 's', child: c }; },
  });
  kids[0].stdout.destroyed = true;   // closed without ending: 'close' has already gone by
  kids[0].emit('exit', 2, null);
  assert.equal(events.filter((e) => e.action === 'died').length, 1, 'logged at once, no pointless wait');
  h.stop();
});

test('#8967 a line read while an exited child drains feeds the reason and publishes nothing', () => {
  const kids = [];
  const events = [];
  const sink = streamSink();
  const h = sup.superviseStreaming({ name: 'a', cwd: 'C:\\w' }, {
    liveReader: NOBODY_LIVE,
    throttleMs: 0, now: () => 0, setTimer: () => {},
    stream: sink,
    onEvent: (e) => events.push(e),
    launch: () => { const c = pipedChild(1); kids.push(c); return { ok: true, sessionId: 's', child: c }; },
  });
  const c = kids[0];
  c.emit('exit', 1, null);
  const before = sink.calls.length;
  /* A late init and a late "no conversation" result: before #8967 'exit' dropped both. */
  c.stdout.emit('data', Buffer.from(JSON.stringify({ type: 'system', subtype: 'init', session_id: 'other' }) + '\n'));
  c.stdout.emit('data', Buffer.from(JSON.stringify({ type: 'result', subtype: 'error_during_execution', is_error: true, errors: ['No conversation found with session ID s'] }) + '\n'));
  assert.equal(sink.calls.slice(before).filter((x) => x[0] === 'event').length, 0, 'no state published for a dead child');
  c.stdout.end();
  const died = events.find((e) => e.action === 'died');
  assert.equal(died.because, 'its stdout said: error_during_execution: No conversation found with session ID s');
  assert.equal(died.sessionId, 's', 'no rekey to the late init\'s id');
  assert.equal(events.some((e) => e.action === 'rekeyed' || e.action === 'resume-impossible'), false, 'the loop\'s own behaviour is unchanged');
  h.stop();
});

test('#8967 stdoutError reads only errors, and clips them', () => {
  assert.equal(sup.stdoutError({ type: 'assistant', message: {} }, '{}'), '');
  assert.equal(sup.stdoutError({ type: 'result', subtype: 'success', is_error: false, result: 'hi' }, ''), '');
  assert.equal(sup.stdoutError({ type: 'result', subtype: 'error_max_turns' }, ''), 'error_max_turns');
  assert.equal(sup.stdoutError({ type: 'result', is_error: true, result: 'x' }, ''), 'error: x');
  assert.equal(sup.stdoutError(null, '   '), '');
  assert.equal(sup.stdoutError(null, 'y'.repeat(1000)).length, 'a line that was not an event: '.length + 300);
  assert.equal(sup.stdoutError(123, '123'), 'a line that was not an event: 123', 'JSON that is not an object is not an event either');
  /* Clipped on whole characters: a cut that lands inside an emoji keeps it whole. */
  const emoji = sup.stdoutError(null, 'x'.repeat(299) + '\u{1F600}' + 'tail');
  assert.equal(emoji, 'a line that was not an event: ' + 'x'.repeat(299) + '\u{1F600}');
  assert.equal(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/.test(emoji), false, 'no lone high surrogate');
  /* Bounded work on a huge line (lineReader passes up to 16 MB): cut before collapsing,
     with the result the same as clipping the whole line. */
  const huge = ('ab  '.repeat(4 * 1024 * 1024) + '!').slice(0, -1);   // flattened before the clock starts
  huge.charCodeAt(huge.length - 1);
  const t0 = process.hrtime.bigint();
  const big = sup.stdoutError(null, huge);
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  assert.equal(big, 'a line that was not an event: ' + 'ab '.repeat(100));   // 300 characters of the collapsed line
  assert.ok(ms < 50, 'a 16 MB line is clipped in bounded time (took ' + ms.toFixed(1) + ' ms)');
  /* The shape claude's error results actually carry: the message in `errors`, as
     saysNothingToResume reads it. */
  assert.equal(sup.stdoutError({ type: 'result', subtype: 'error_during_execution', is_error: true, errors: ['No conversation found with session ID x', 7, ' '] }, ''),
    'error_during_execution: No conversation found with session ID x');
  assert.equal(sup.stdoutError({ type: 'result', subtype: 'error_during_execution', is_error: true, errors: ['a', 'b'], result: 'ignored' }, ''),
    'error_during_execution: a | b', 'errors wins over result');
});

test('#8967 endsLastError: a result or a new turn ends the last error; nothing else does', () => {
  assert.equal(sup.endsLastError({ type: 'result', subtype: 'success' }), true);
  assert.equal(sup.endsLastError({ type: 'system', subtype: 'init' }), true);
  assert.equal(sup.endsLastError({ type: 'system', subtype: 'other' }), false);
  assert.equal(sup.endsLastError({ type: 'assistant' }), false);
  assert.equal(sup.endsLastError(null), false);
  assert.equal(sup.endsLastError(7), false);
});

test('#8967 an API failure reported as subtype success with is_error is labelled an error, not "success"', () => {
  assert.equal(sup.stdoutError({ type: 'result', subtype: 'success', is_error: true, result: 'Claude AI usage limit reached' }, ''),
    'error (success): Claude AI usage limit reached');
});

test('#8967 a non-event line after an error result does not replace it; a later error result does', () => {
  const kept = diedWith((c) => {
    c.stdout.emit('data', Buffer.from(JSON.stringify({ type: 'result', subtype: 'error_during_execution', is_error: true, errors: ['the real cause'] }) + '\n'));
    c.stdout.emit('data', Buffer.from('a shutdown notice\n'));
    c.die(1);
  });
  assert.equal(kept.because, 'its stdout said: error_during_execution: the real cause');

  const newer = diedWith((c) => {
    c.stdout.emit('data', Buffer.from('a startup notice\n'));
    c.stdout.emit('data', Buffer.from(JSON.stringify({ type: 'result', subtype: 'error_max_turns', is_error: true }) + '\n'));
    c.die(1);
  });
  assert.equal(newer.because, 'its stdout said: error_max_turns', 'an error result replaces an earlier non-event line');
});

test('#8967 a drain that times out leaves nothing listening on the dead stdout', async () => {
  const kids = [];
  const h = sup.superviseStreaming({ name: 'a', cwd: 'C:\\w' }, {
    liveReader: NOBODY_LIVE,
    throttleMs: 0, now: () => 0, setTimer: () => {},
    stdoutDrainMs: 20,
    launch: () => { const c = pipedChild(1); kids.push(c); return { ok: true, sessionId: 's', child: c }; },
  });
  const out = kids[0].stdout;
  const endBefore = out.listenerCount('end');
  const closeBefore = out.listenerCount('close');
  kids[0].emit('exit', 1, null);
  assert.equal(out.listenerCount('end'), endBefore + 1, 'control: the drain does listen while it waits');
  await new Promise((r) => setTimeout(r, 120));
  assert.equal(out.listenerCount('end'), endBefore);
  assert.equal(out.listenerCount('close'), closeBefore);
  h.stop();
});

test('#8967 an error result with only whitespace for text leaves no stray colon', () => {
  assert.equal(sup.stdoutError({ type: 'result', subtype: 'error_during_execution', is_error: true, result: '   ' }, ''), 'error_during_execution');
});

test('#8967 the task-log line: a died line carries its exit, every other line is as before', () => {
  const at = '2026-11-24T00:00:00.000Z';
  assert.equal(sup.taskLogLine(at, 'homer', { action: 'died', code: 3221225477, signal: null }),
    at + ' homer died (exit code 3221225477 = 0xC0000005)');
  assert.equal(sup.taskLogLine(at, 'homer', { action: 'died', code: 1, signal: null, because: 'it said: x' }),
    at + ' homer died (exit code 1) -- it said: x');
  assert.equal(sup.taskLogLine(at, 'homer', { action: 'died', code: null, signal: 'SIGKILL' }), at + ' homer died (signal SIGKILL)');
  assert.equal(sup.taskLogLine(at, 'homer', { action: 'died', code: null, signal: null }), at + ' homer died');
  assert.equal(sup.taskLogLine(at, 'homer', { action: 'resumed', code: 7 }), at + ' homer resumed', 'only a death shows a code');
  assert.equal(sup.taskLogLine(at, 'homer', { action: 'waiting', because: 'b' }), at + ' homer waiting -- b');
  assert.equal(sup.exitWords(-1, null), ' (exit code -1 = 0xFFFFFFFF)');
});

test('#570 7c-4 a write that fails AFTER it was handed to the pipe is unsure, never a definite no', () => {
  /* Baron's bar (Mac delivery owner, 2026-09-10): a write that buffered and then
     errored may already have put bytes in front of the agent, so it must read as
     unconfirmed, not could_not. A write that THROWS never left this process, and
     only that one is a safe-to-resend no. */
  const kids = [];
  const h = sup.superviseStreaming({ name: 'a', cwd: 'C:\w' }, {
    liveReader: NOBODY_LIVE,
    throttleMs: 0, now: () => 0, setTimer: () => {},
    launch: () => { const c = fakeChild(); kids.push(c); return { ok: true, sessionId: 's', child: c }; },
  });

  kids[0].stdin.write = (s, cb) => cb(Object.assign(new Error('pipe broke'), { code: 'EPIPE' }));
  let got = null;
  h.send('hello', (r) => { got = r; });
  assert.equal(got.ok, false);
  assert.equal(got.unsure, true, 'the bytes may be in front of the agent');
  assert.match(got.because, /EPIPE.*cannot tell whether it arrived/);

  kids[0].stdin.write = () => { throw Object.assign(new Error('bad argument'), { code: 'ERR_INVALID_ARG_TYPE' }); };
  got = null;
  h.send('again', (r) => { got = r; });
  assert.equal(got.ok, false);
  assert.ok(!got.unsure, 'a write that threw put nothing on the pipe, so re-sending is safe');
  h.stop();
});

test('#570 7c a REFUSED launch is reported and retried, not swallowed into a started agent', () => {
  const events = [];
  let n = 0;
  const kids = [];
  const h = sup.superviseStreaming({ name: 'a', cwd: 'C:\w' }, {
    liveReader: NOBODY_LIVE,
    throttleMs: 0, now: () => 0, setTimer: (fn) => { if (n < 2) fn(); },
    onEvent: (e) => events.push(e.action),
    launch: () => {
      n += 1;
      if (n === 1) return { ok: false, because: 'we could not vouch for its folder first' };
      const c = fakeChild(); kids.push(c); return { ok: true, sessionId: 's', child: c };
    },
  });
  assert.deepEqual(events, ['refused', 'started']);
  h.stop();
});

/* ── 7c-2: the streaming supervisor becomes the LIVE path ───────────────────── */

test('#570 7c-2 THE TASK SUPERVISES THE STREAMING AGENT -- the detached one cannot be talked to', () => {
  /* 🛑 THE WHOLE POINT OF THE SLICE, PINNED AT THE ENTRY POINT. `main()` is what
     the anchored boot shim calls, so whichever loop it names is the one every
     Windows agent on the fleet gets. It named `supervise()`, which watches a
     DETACHED agent -- nobody holds that agent's stdin, which is precisely why a
     Windows agent could not be messaged. Asserted behaviourally rather than by
     reading the source: this drives main() and checks that what came up is a child
     whose pipes we hold. */
  const spawned = [];
  launcher.setSpawn((bin, argv) => {
    const c = fakeChild();
    c.pid = 4242;
    c.spawnargs = argv;
    spawned.push({ bin, argv, child: c });
    return c;
  });
  sup.setLiveReader(() => []);
  const cwd = workdir('entry');
  /* The host watch is injected: the real one would watch this test runner's
     parent, and its exit would end the whole suite. */
  const watches = [];
  const exits = [];
  let hostChecks = 0;
  const browserAsks = [];
  const procListeners = [];
  const handle = sup.main(['entry', cwd, '-', '-', 'claude'], {
    watchHost: (opts) => { const w = { opts, stopped: false, stop() { this.stopped = true; } }; watches.push(w); return w; },
    exitLater: (ms) => exits.push(ms),
    hostAlive: () => { hostChecks += 1; return true; },
    agentBrowserModule: { launchConfig: (o) => { browserAsks.push(o); return 'browser-config.json'; } },   // kosmos#8928: main()'s own default, faked one level down
    agentPermission: () => 'perm.json',   // #5406
    agentChat: null,   // kosmos#10589: no chat step here (win32launch.chat-10589.test.js holds it)
    presence: () => ({ stop() {} }),   // kosmos#8415: no real presence pipe from this test
    onProcess: (ev, fn) => procListeners.push([ev, fn]),   // kosmos#9737 item 13: never on this test runner's own process
  });
  assert.ok(procListeners.some(([ev]) => ev === 'exit'), 'main() listens for its own exit through the seam');
  /* 🛑 CLEANUP RUNS HOWEVER THE ASSERTIONS GO. main() opens the agent's pipe
     server, and a failed assertion that skipped handle.stop() left it listening,
     so the test process never exited: a hang where a red belonged. Found by this
     file's own control run for the 7c-5 assertion below. */
  try {
    /* 7c-5: main() is the ONE production wiring of the state publisher. Without it
       every Windows card reads UNKNOWN while every other test stays green, so the
       file main()'s agent gets is checked here, before the stop clears it. */
    assert.equal(require('./win32streamstate').stateFor('entry', { sessionId: handle.sessionId, pid: 4242 }), 'idle',
      'main() publishes its agent\'s state from the moment it starts');

    assert.equal(spawned.length, 1, 'main() started exactly one agent');
    assert.ok(spawned[0].argv.includes('--input-format'), 'and it is a STREAMING session');
    assert.ok(spawned[0].argv.includes('stream-json'));
    /* The agent's own browser (engine/agentbrowser.js) is wired in main() and only there. */
    assert.equal(spawned[0].argv[spawned[0].argv.indexOf('--settings') + 1], 'perm.json',
      '#5406: main() wires the permission settings into the launch');
    assert.equal(spawned[0].argv[spawned[0].argv.indexOf('--mcp-config') + 1], 'browser-config.json',
      'main() hands a claude agent its browser config');
    assert.deepEqual(browserAsks, [{ agent: 'entry', orphans: { live: false } }], 'kosmos#8928: main() asks for the browser config by the agent\'s name');
    assert.equal(typeof handle.send, 'function', 'so the supervisor can be told things');
    /* ⚠️ THE LOAD-BEARING NEGATIVE. The detached launch goes through `cmd /c start`;
       if main() ever goes back to it, this is the line that says so. */
    assert.ok(!/cmd\.exe$/i.test(spawned[0].bin), 'a `cmd /c start` here is the detached launch coming back');

    /* #570 headless: main() watches its host, and when the host is gone (what
       `/End` does to a headless task) it stops its agent and leaves. */
    assert.equal(watches.length, 1, 'main() arms exactly one host watch');
    assert.ok(hostChecks >= 1, 'main() asks whether its host is alive before it starts an agent');
    assert.equal(spawned[0].child.stdin.destroyed, false);
    watches[0].opts.onGone(1234);
    assert.equal(spawned[0].child.stdin.destroyed, true, 'the host going stops the agent (its stdin is closed)');
    assert.equal(exits.length, 1, 'and the supervisor leaves after a grace period');
    assert.equal(watches[0].stopped, true, 'the watch is stopped with everything else');
  } finally {
    handle.stop();
    launcher.setSpawn(null);
    sup.setLiveReader(null);
  }
});

test('#570 7c-2 a session it does NOT hold, under its own name, is left alone', () => {
  /* 🛑 THE HOLE 7c-2 WOULD OTHERWISE HAVE OPENED. `supervise()` asks
     `ourLiveSession` before every launch, for the one reason that matters: two
     agents under one name, editing one folder. This loop had no such check while
     nothing in production started it -- and `win32job.start()` (Restore, and
     create's own start) runs the task NOW, so a detached agent still running from
     the old launch path would have got a second one put beside it. */
  win32sessions.record('foreign-1', { name: 'twinned', runner: 'claude' });
  const events = [];
  let launches = 0;
  const h = sup.superviseStreaming({ name: 'twinned', cwd: 'C:\w' }, {
    throttleMs: 0, now: () => 0, setTimer: () => {},
    liveReader: () => [{ sessionId: 'foreign-1', pid: 9, kind: 'interactive' }],
    onEvent: (e) => events.push(e),
    launch: () => { launches += 1; return { ok: true, sessionId: 's', child: fakeChild() }; },
  });

  assert.equal(launches, 0, 'a second agent under one name is the collision this exists to prevent');
  assert.equal(events[0].action, 'waiting');
  assert.match(events[0].because, /already running under this name/);
  /* ⚠️ AND IT WAITS RATHER THAN KILLING -- `ourLiveSession`'s own ruling. Killing
     would let a stale supervisor take out a live agent. */
  assert.ok(!events.some((e) => e.action === 'refused'), 'waiting is not a refusal; it resolves itself');
  h.stop();
});

test('#570 7c-2 an UNREADABLE runner does not start a second agent either', () => {
  /* The same branch `ensureRunning` calls the most important one in the file: a
     runner we could not ask is not an agent that is absent. Starting here is how a
     transient failure becomes the duplicate the guard exists to prevent. */
  let launches = 0;
  const events = [];
  const h = sup.superviseStreaming({ name: 'unasked', cwd: 'C:\w' }, {
    throttleMs: 0, now: () => 0, setTimer: () => {},
    liveReader: () => null,
    onEvent: (e) => events.push(e),
    launch: () => { launches += 1; return { ok: true, sessionId: 's', child: fakeChild() }; },
  });
  assert.equal(launches, 0);
  assert.match(events[0].because, /could not ask/);
  h.stop();
});

test('#570 7c-2 it does not RESUME a session that is still listed as running', () => {
  /* ⚠️ THE SUBTLER HALF. `--resume` on an id that still has a process on it is two
     processes on one conversation. After a death the roster can be a moment stale,
     so the honest answer is to wait a poll rather than resume on top of ourselves. */
  win32sessions.record('mine-1', { name: 'stale', runner: 'claude' });
  let live = [];
  const events = [];
  const kids = [];
  const timers = [];
  const h = sup.superviseStreaming({ name: 'stale', cwd: 'C:\w' }, {
    throttleMs: 0, now: () => 0,
    setTimer: (fn) => timers.push(fn),
    liveReader: () => live,
    onEvent: (e) => events.push(e),
    launch: () => { const c = fakeChild(); kids.push(c); return { ok: true, sessionId: 'mine-1', child: c }; },
  });
  assert.equal(kids.length, 1, 'nothing was live, so it started');
  live = [{ sessionId: 'mine-1', pid: 5 }];       // the roster now lists our own id
  kids[0].die(1);
  timers.shift()();                                // the restart the death scheduled
  assert.equal(kids.length, 1, 'it must not resume an id the runner still calls running');
  assert.match(events[events.length - 1].because, /on top of itself/);

  /* THE CONTROL. A guard that never clears is a fleet that never comes back. */
  live = [];
  timers.shift()();
  assert.equal(kids.length, 2, 'and the moment the id is gone it resumes');
  h.stop();
});

test('#570 7c-2 waiting does not burn the throttle a crash never earned', () => {
  /* The throttle bounds RESTARTS. A name held by somebody else for an hour is not
     a crash loop, so the first start once it frees up must be immediate. */
  let live = [{ sessionId: 'other', pid: 1 }];
  win32sessions.record('other', { name: 'patient', runner: 'claude' });
  const waits = [];
  const kids = [];
  const timers = [];
  const h = sup.superviseStreaming({ name: 'patient', cwd: 'C:\w' }, {
    throttleMs: 30000, pollMs: 5000, now: () => 0,
    setTimer: (fn, ms) => { waits.push(ms); timers.push(fn); },
    liveReader: () => live,
    launch: () => { const c = fakeChild(); kids.push(c); return { ok: true, sessionId: 's', child: c }; },
  });
  assert.deepEqual(waits, [5000], 'it re-asks at the POLL interval, not the throttle');
  live = [];
  timers.shift()();
  assert.equal(kids.length, 1, 'and starts at once rather than serving a penalty');
  h.stop();
});

/* ── #2281: the started-but-never-registered diagnostic ─────────────────────── */

/* A fake ownership record that lets a /clear rekey succeed, so the id can rotate
   under a live child the way #2669 measured. */
function fakeSessions() {
  return {
    read: () => ({}),
    record: () => ({ ok: true }),
    forget: () => ({ ok: true }),
    pruneName: () => ({ ok: true, removed: 0 }),
    rowIsUnder: () => false,
  };
}

test('#2281 an untrusted folder that never registers is called out as a probable trust prompt', () => {
  /* The strong wording rests on a POSITIVE signal: trustCheck says the folder is
     NOT recorded trusted in the config the agent reads. The lone .key only enriches. */
  const events = [];
  const regTimers = [];
  let checkedCwd = null;
  const h = sup.superviseStreaming({ name: 'a', cwd: 'C:\\w', configDir: 'C:\\cfg' }, {
    liveReader: () => [],                          // nobody registered
    throttleMs: 0, now: () => 0, setTimer: () => {},
    registrationTimer: (fn) => { regTimers.push(fn); return regTimers.length; },
    trustCheck: (cwd) => { checkedCwd = cwd; return false; },   // folder NOT trusted
    trustWait: () => true,                         // lone .key corroborates
    onEvent: (e) => events.push(e),
    launch: () => ({ ok: true, sessionId: 'sess-1', child: streamingChild(4242) }),
  });

  assert.equal(regTimers.length, 1, 'the start armed exactly one registration check');
  regTimers[0]();
  const unreg = events.filter((e) => e.action === 'unregistered');
  assert.equal(unreg.length, 1, 'one diagnostic, not a flood');
  assert.equal(unreg[0].sessionId, 'sess-1');
  assert.match(unreg[0].because, /not recorded as trusted/);
  assert.match(unreg[0].because, /workspace-trust prompt no one can see/);
  assert.match(unreg[0].because, /written no registration record/);
  assert.equal(checkedCwd, 'C:\\w', 'it asked about the agent working directory');
  h.stop();
});

test('#2281 a TRUSTED folder that has not registered gets the hedged wording, never a trust claim', () => {
  /* Findings 1+3: a slow-but-healthy start looks identical to a trust hang from
     the timer alone. When the folder IS trusted, the strong claim would be false,
     so only the hedged wording is allowed. */
  const events = [];
  const regTimers = [];
  const h = sup.superviseStreaming({ name: 'a', cwd: 'C:\\w' }, {
    liveReader: () => [],
    throttleMs: 0, now: () => 0, setTimer: () => {},
    registrationTimer: (fn) => { regTimers.push(fn); return regTimers.length; },
    trustCheck: () => true,                        // folder IS trusted
    trustWait: () => true,                         // even with a lone .key, no trust claim
    onEvent: (e) => events.push(e),
    launch: () => ({ ok: true, sessionId: 'sess-1', child: streamingChild(4242) }),
  });
  regTimers[0]();
  const unreg = events.filter((e) => e.action === 'unregistered');
  assert.equal(unreg.length, 1, 'it still says the agent has not registered');
  assert.doesNotMatch(unreg[0].because, /not recorded as trusted/);
  assert.doesNotMatch(unreg[0].because, /workspace-trust prompt/);
  assert.match(unreg[0].because, /may be starting slowly/);
  h.stop();
});

test('#2281 an UNKNOWABLE trust state also gets the hedged wording, not a trust claim', () => {
  /* trustCheck returns null when the config could not be read; the strong claim is
     well-founded only on an explicit false, so null hedges. */
  const events = [];
  const regTimers = [];
  const h = sup.superviseStreaming({ name: 'a', cwd: 'C:\\w' }, {
    liveReader: () => [],
    throttleMs: 0, now: () => 0, setTimer: () => {},
    registrationTimer: (fn) => { regTimers.push(fn); return regTimers.length; },
    trustCheck: () => null,                         // we could not tell
    trustWait: () => true,
    onEvent: (e) => events.push(e),
    launch: () => ({ ok: true, sessionId: 'sess-1', child: streamingChild(4242) }),
  });
  regTimers[0]();
  const unreg = events.filter((e) => e.action === 'unregistered');
  assert.equal(unreg.length, 1);
  assert.doesNotMatch(unreg[0].because, /not recorded as trusted/);
  assert.match(unreg[0].because, /may be starting slowly/);
  h.stop();
});

test('#2281 a /clear that rotated the session id does NOT trigger the diagnostic (Finding 2)', () => {
  /* #2669: a /clear rotates the live agent session id under the same child.
     handle.sessionId follows it; the captured start id does not. The check must be
     against the CURRENT id, or a healthy working agent reads as unregistered. */
  const events = [];
  const regTimers = [];
  const kid = streamingChild(4242);
  const h = sup.superviseStreaming({ name: 'a', cwd: 'C:\\w' }, {
    liveReader: () => [{ sessionId: 'sess-2', pid: 4242 }],   // the runner lists the ROTATED id
    throttleMs: 0, now: () => 0, setTimer: () => {},
    registrationTimer: (fn) => { regTimers.push(fn); return regTimers.length; },
    trustCheck: () => false,                       // even if the folder looked untrusted...
    trustWait: () => true,
    sessions: fakeSessions(),
    onEvent: (e) => events.push(e),
    launch: () => ({ ok: true, sessionId: 'sess-1', child: kid }),
  });
  // the agent processes a message and /clears: system/init carries the new id
  kid.stdout.emit('data', JSON.stringify({ type: 'system', subtype: 'init', session_id: 'sess-2' }) + '\n');
  regTimers[0]();                                    // ...the grace elapses
  assert.equal(events.filter((e) => e.action === 'unregistered').length, 0,
    'the rotated id IS listed, so the working agent is not called stuck');
  assert.ok(events.some((e) => e.action === 'rekeyed'), 'and the rotation was actually applied');
  h.stop();
});

test('#2281 a stopped agent fires no diagnostic -- the check is guarded on the live child', () => {
  const events = [];
  const regTimers = [];
  const h = sup.superviseStreaming({ name: 'a', cwd: 'C:\\w' }, {
    liveReader: () => [],
    throttleMs: 0, now: () => 0, setTimer: () => {},
    registrationTimer: (fn) => { regTimers.push(fn); return regTimers.length; },
    trustCheck: () => false, trustWait: () => true,
    onEvent: (e) => events.push(e),
    launch: () => ({ ok: true, sessionId: 'sess-1', child: streamingChild(4242) }),
  });
  h.stop();                                          // the agent is gone before the grace fires
  regTimers[0]();
  assert.equal(events.filter((e) => e.action === 'unregistered').length, 0, 'a run that ended does not get diagnosed');
});

test('#2281 an unreadable runner at check time makes NO claim (false-zero rule)', () => {
  const events = [];
  const regTimers = [];
  let calls = 0;
  const h = sup.superviseStreaming({ name: 'a', cwd: 'C:\\w' }, {
    liveReader: () => (calls++ === 0 ? [] : null),   // live at start, unreadable at the check
    throttleMs: 0, now: () => 0, setTimer: () => {},
    registrationTimer: (fn) => { regTimers.push(fn); return regTimers.length; },
    trustCheck: () => false, trustWait: () => true,
    onEvent: (e) => events.push(e),
    launch: () => ({ ok: true, sessionId: 'sess-1', child: streamingChild(4242) }),
  });
  regTimers[0]();
  assert.equal(events.filter((e) => e.action === 'unregistered').length, 0, 'no runner read, no claim');
  h.stop();
});

test('#2281 a registered agent (current id listed) fires no diagnostic', () => {
  const events = [];
  const regTimers = [];
  const h = sup.superviseStreaming({ name: 'a', cwd: 'C:\\w' }, {
    liveReader: () => [{ sessionId: 'sess-1', pid: 4242 }],
    throttleMs: 0, now: () => 0, setTimer: () => {},
    registrationTimer: (fn) => { regTimers.push(fn); return regTimers.length; },
    trustCheck: () => false, trustWait: () => true,
    onEvent: (e) => events.push(e),
    launch: () => ({ ok: true, sessionId: 'sess-1', child: streamingChild(4242) }),
  });
  regTimers[0]();
  assert.equal(events.filter((e) => e.action === 'unregistered').length, 0, 'a healthy agent is not called stuck');
  h.stop();
});

test('#2281 a re-arm retires the prior pending registration timer (crash loop)', () => {
  /* Without clearing, a crash loop would pile up one 90s timer per restart. */
  const cleared = [];
  let seq = 0;
  const kids = [];
  const timers = [];
  const h = sup.superviseStreaming({ name: 'a', cwd: 'C:\\w' }, {
    liveReader: () => [],
    throttleMs: 0, now: () => 0, setTimer: (fn) => timers.push(fn),   // hold restarts
    registrationTimer: (fn) => { seq += 1; return seq; },             // hand back a distinct handle
    registrationClear: (t) => cleared.push(t),
    trustCheck: () => true, trustWait: () => false,
    onEvent: () => {},
    launch: () => { const c = streamingChild(7000 + kids.length); kids.push(c); return { ok: true, sessionId: 's' + kids.length, child: c }; },
  });
  kids[0].die(1);            // crash -> schedule() -> a restart timer is queued
  timers.shift()();          // run the restart: startOnce arms a SECOND registration timer
  assert.deepEqual(cleared, [1], 'arming the restart cleared the first start pending timer');
  h.stop();
});

/* kosmos#8928: the default browser asks launchConfig by the agent's own name. */
test('#8928 the default browser config is asked for by the agent\'s name; CONTROL: another name is passed as is', () => {
  const seen = [];
  const fake = { launchConfig: (o) => { seen.push(o); return 'x.json'; } };
  assert.equal(sup.browserFor({ name: 'mona-lisa' }, fake)(), 'x.json');
  assert.equal(sup.browserFor({ name: 'pigeonpete' }, fake)(), 'x.json');
  assert.deepEqual(seen, [{ agent: 'mona-lisa', orphans: { live: false } }, { agent: 'pigeonpete', orphans: { live: false } }]);
  /* kosmos#8928 slice 2: only the real entry (main called with endOrphans) may end orphaned servers. */
  sup.browserFor({ name: 'x' }, fake, true)();
  assert.deepEqual(seen[2], { agent: 'x', orphans: { live: true } });
  /* Off on Windows until measured there (see endOrphansFor): a real start (no deps) does not end anything yet; only an
     explicit endOrphans does. */
  assert.equal(sup.endOrphansFor(undefined), false, 'the Windows sweep is on before it was measured on Windows');
  assert.equal(sup.endOrphansFor({}), false);
  assert.equal(sup.endOrphansFor({ endOrphans: true }), true, 'CONTROL: the explicit switch still turns it on');
  assert.match(require('./win32anchor').BOOT_JS, /require\(entry\)\.main\(args\);/, 'the boot shim calls main(args) with no deps');
});

