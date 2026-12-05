'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * #570 (7b): ending a Windows agent's session -- the `tmux kill-session` analog.
 *
 * 🛑 WHAT THIS GUARDS IS A REPORT, NOT A KILL. The dangerous outcome here is not
 * "the kill failed"; it is a kill that failed being REPORTED as a removal, so the
 * board stops showing an agent that is still running and still writing. Every
 * assertion below is ultimately about which way an uncertain answer falls, and
 * they all fall the same way: unknown is not success.
 *
 * ⚠️ THE LOOK-AGAIN IS THE POINT. `taskkill` answering ok is not evidence the
 * process has gone, exactly as `kill-session`'s exit status is not on the Mac.
 * Both platforms had to learn this separately; the Mac learnt it in #2019.
 *
 *   node --test engine/win32stop.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const nodePath = require('node:path');

// Sandbox the data root BEFORE the store is first read, so the ownership record
// this file writes to is never the operator's own.
const SANDBOX = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'win32stop-570-'));
process.env.AGENT_WORKFORCE_DATA = nodePath.join(SANDBOX, 'data');

const win32stop = require('./win32stop');
const win32sessions = require('./win32sessions');

const SID = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';

/** A live-read reply keyed the way win32live returns it. */
function live(map) { return () => (map === null ? null : new Map(Object.entries(map))); }

/** Record taskkill argv instead of running it. */
function recordingKill(reply) {
  const calls = [];
  win32stop.setRunner((args) => { calls.push(args.join(' ')); return reply || { ok: true, out: '' }; });
  return calls;
}

function reset() { win32stop.setRunner(null); win32stop.setAlive(null); win32stop.setLive(null); win32stop.setPark(null); win32stop.setOwnPids(null); win32stop.setNote(null); }
test.afterEach(reset);
test.after(reset);

test('#570 it kills the TREE by pid, and confirms the process is gone', () => {
  win32stop.setLive(live({ pigeonpete: { sessionId: SID, pid: 4242, status: 'busy' } }));
  const kills = recordingKill();
  win32stop.setAlive(() => false); // the look-again: gone

  const r = win32stop.end('pigeonpete');
  assert.equal(r.ok, true);
  assert.deepEqual(kills, ['/PID 4242 /T /F'],
    '/T because killing a parent on Windows leaves its children running -- ending a pane does not');
});

/* kosmos#7451: a board on the Windows box vanished seconds after an agent's task was ended: its host was gone. The pid
   comes from the list of running agents, Windows reuses pids, and /T ends the tree, so a stale entry must never end
   this board or the process hosting it. */
for (const [who, own] of [['the board itself', (b) => [b, 77]], ['its host', (b) => [77, b]]]) {
  test('kosmos#7451: a stale entry naming ' + who + ' is refused, with no taskkill, on every way in', () => {
    const notes = [];
    win32stop.setNote((t) => notes.push(t));
    win32stop.setOwnPids(() => own(4242));
    win32stop.setLive(live({ pigeonpete: { sessionId: SID, pid: 4242, status: 'busy' } }));
    const kills = recordingKill();
    win32stop.setAlive(() => false);
    const ended = win32stop.end('pigeonpete');
    assert.equal(ended.ok, false);
    assert.equal(ended.ownPid, true);
    assert.match(ended.because, /^Kosmos found the wrong program listed for it and did not close anything; if this keeps happening, restart Kosmos by opening it from the Start menu, or by signing out of Windows and signing back in$/);
    const session = win32stop.endSession(SID, { waitMs: 0 });
    assert.equal(session.ownPid, true);
    const steps = win32stop.endSteps('pigeonpete');
    const first = steps.next();
    assert.equal(first.done, true, 'a taskkill was yielded for the board\'s own pid');
    assert.equal(first.value.ownPid, true);
    assert.deepEqual(kills, [], 'taskkill ran against the board or its host');
    assert.equal(notes.length, 3);
    for (const n of notes) assert.match(n, /^stop refused: pid 4242 \(session aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee\) is this process or the one that started it/);
  });
}
test('kosmos#7451: by default the pids refused are this process and the one that started it', () => {
  win32stop.setNote(() => {});
  for (const pid of [process.pid, process.ppid]) {
    win32stop.setLive(live({ pigeonpete: { sessionId: SID, pid, status: 'busy' } }));
    const kills = recordingKill();
    win32stop.setAlive(() => false);
    assert.equal(win32stop.end('pigeonpete').ownPid, true, 'pid ' + pid + ' was not refused');
    assert.deepEqual(kills, []);
  }
});
test('kosmos#7451: the async stop notes a real end, and not a dry run', () => {
  const notes = [];
  win32stop.setNote((t) => notes.push(t));
  win32stop.setOwnPids(() => [1, 2]);
  win32stop.setLive(live({ pigeonpete: { sessionId: SID, pid: 4242, status: 'busy' } }));
  win32stop.setAlive(() => false);
  const real = win32stop.endSteps('pigeonpete');
  const step = real.next();
  assert.deepEqual(step.value.exec.slice(0, 2), ['taskkill.exe', ['/PID', '4242', '/T', '/F']]);
  assert.equal(real.next({ ok: true, stdout: '' }).value.ok, true);
  assert.deepEqual(notes, ['stop: pid 4242 (session ' + SID + '), taskkill /T ended it; afterwards gone']);
  notes.length = 0;
  win32stop.setAlive(() => true);
  const dry = win32stop.endSteps('pigeonpete');
  dry.next();
  dry.next({ ok: true, stdout: '', dryRun: true });
  assert.deepEqual(notes, [], 'a dry run was noted as an end');
  // The async path's words: "not found" for our pid in the error text, and a failure that is not that.
  win32stop.setAlive(() => false);
  const gone = win32stop.endSteps('pigeonpete');
  gone.next();
  gone.next({ ok: false, code: 1, stdout: '', stderr: 'ERROR: The process "4242" not found.' });
  win32stop.setAlive(() => true);
  const failed = win32stop.endSteps('pigeonpete');
  failed.next();
  failed.next({ ok: false, code: 1, stdout: '', stderr: 'ERROR: Access is denied.' });
  assert.deepEqual(notes, [
    'stop: pid 4242 (session ' + SID + '), taskkill /T no such process; afterwards gone',
    'stop: pid 4242 (session ' + SID + '), taskkill /T failed; afterwards not gone, we could not close it (ERROR: Access is denied.)',
  ]);
  // The same /T kill as the sync path's: ours ended (stdout), a child already gone (stderr). Both streams are read.
  notes.length = 0;
  win32stop.setAlive(() => false);
  const mixed = win32stop.endSteps('pigeonpete');
  mixed.next();
  mixed.next({ ok: false, code: 128, stdout: 'SUCCESS: The process with PID 4242 (child process of PID 9) has been terminated.', stderr: 'ERROR: The process with PID 5151 (child process of PID 4242) could not be terminated.\r\nReason: There is no running instance of the task.' });
  assert.deepEqual(notes, ['stop: pid 4242 (session ' + SID + '), taskkill /T ended it; afterwards gone']);
});
test('kosmos#7451: a dry run ends nothing, so it notes nothing', () => {
  const notes = [];
  win32stop.setNote((t) => notes.push(t));
  win32stop.setOwnPids(() => [1, 2]);
  win32stop.setLive(live({ pigeonpete: { sessionId: SID, pid: 4242, status: 'busy' } }));
  win32stop.setRunner(() => ({ ok: true, out: '', dryRun: true }));
  win32stop.setAlive(() => true);
  win32stop.end('pigeonpete');
  assert.deepEqual(notes, []);
});
test('kosmos#7451: every end is noted with its pid and session, and whether it went', () => {
  const notes = [];
  win32stop.setNote((t) => notes.push(t));
  win32stop.setOwnPids(() => [1, 2]);
  win32stop.setLive(live({ pigeonpete: { sessionId: SID, pid: 4242, status: 'busy' } }));
  recordingKill();
  win32stop.setAlive(() => false);
  assert.equal(win32stop.end('pigeonpete').ok, true);
  win32stop.setAlive(() => true);
  assert.equal(win32stop.end('pigeonpete').ok, false);
  assert.deepEqual(notes, [
    'stop: pid 4242 (session ' + SID + '), taskkill /T ended it; afterwards gone',
    'stop: pid 4242 (session ' + SID + '), taskkill /T ended it; afterwards not gone, it is still running after we asked it to close',
  ]);
  // A pid that no longer exists (the stale-pid sign) is said as such, never as "ended it".
  notes.length = 0;
  win32stop.setRunner(() => ({ ok: false, code: 128, out: 'ERROR: The process "4242" not found.' }));
  win32stop.setAlive(() => false);
  win32stop.end('pigeonpete');
  assert.deepEqual(notes, ['stop: pid 4242 (session ' + SID + '), taskkill /T no such process; afterwards gone']);
  // The other stale-pid shape taskkill prints for our own pid, behind execFileSync's own "Command failed" prefix.
  notes.length = 0;
  win32stop.setRunner(() => ({ ok: false, code: 1, out: 'Command failed: taskkill.exe /PID 4242 /T /F\nERROR: The process with PID 4242 (child process of PID 9) could not be terminated.\r\nReason: There is no running instance of the task.' }));
  win32stop.end('pigeonpete');
  assert.deepEqual(notes, ['stop: pid 4242 (session ' + SID + '), taskkill /T no such process; afterwards gone']);
  // A real end whose /T found a child already gone: SUCCESS for ours, so "ended it", never the stale-pid sign.
  notes.length = 0;
  win32stop.setRunner(() => ({ ok: false, code: 128, out: 'SUCCESS: The process with PID 4242 (child process of PID 9) has been terminated.' }));   // execFileSync keeps stdout
  win32stop.end('pigeonpete');
  assert.match(notes[0], /taskkill \/T ended it; afterwards gone$/);
  // A child's SUCCESS beside our own failure: a failure (kosmos#9373 keeps both streams, so ours is in the reply).
  notes.length = 0;
  win32stop.setRunner(() => ({ ok: false, code: 1, out: win32stop.failedOutput({ stdout: 'SUCCESS: The process with PID 5151 (child process of PID 4242) has been terminated.', stderr: 'ERROR: The process with PID 4242 (child process of PID 9) could not be terminated.\r\nReason: Access is denied.' }) }));
  win32stop.end('pigeonpete');
  assert.match(notes[0], /taskkill \/T failed; afterwards not gone, we could not close it/);
});
test('#570 THE LOOK-AGAIN: taskkill said ok, the process is still there, so this is NOT a success', () => {
  win32stop.setLive(live({ pigeonpete: { sessionId: SID, pid: 4242, status: 'busy' } }));
  recordingKill({ ok: true, out: 'SUCCESS: Sent termination signal' });
  win32stop.setAlive(() => true); // still alive despite a cheerful exit status

  const r = win32stop.end('pigeonpete');
  assert.equal(r.ok, false, 'the kill\'s own answer is not evidence -- this is what stops a removal over a live agent');
  assert.match(r.because, /still running/);
});

test('#570 a FAILED live read refuses: unknown is not "nothing was running"', () => {
  win32stop.setLive(live(null));
  const kills = recordingKill();

  const r = win32stop.end('pigeonpete');
  assert.equal(r.ok, false, 'we could not look, so we cannot say the session is gone');
  assert.match(r.because, /could not check/);
  assert.deepEqual(kills, [], 'and nothing was killed off a look that never happened');
});

test('#570 nothing owned under that name is the END STATE WE WANTED, not a failure', () => {
  win32stop.setLive(live({}));
  const kills = recordingKill();

  const r = win32stop.end('pigeonpete');
  assert.equal(r.ok, true, 'already gone is success -- the posture win32job.end and launchd exit 3 take');
  assert.equal(r.already, true);
  assert.deepEqual(kills, []);
});

test('#570 a live session with NO USABLE PID is an unknown, not a miss', () => {
  /* The false-zero one layer down: something owned IS running under this name and
     we have no way to end it. Answering "nothing to stop" would let the caller
     report the agent stopped. */
  win32stop.setLive(live({ pigeonpete: { sessionId: SID, pid: undefined, status: 'busy' } }));
  const kills = recordingKill();

  const r = win32stop.end('pigeonpete');
  assert.equal(r.ok, false);
  // kosmos#10029: the list WAS read and it is running, so it is not "could not check" (that is an unread list).
  assert.equal(r.noPid, true);
  assert.match(r.because, /^it is running, but we could not find which program it is$/);
  assert.deepEqual(kills, [], 'and we do not shell a kill at "undefined"');
});

test('#570 taskkill 128 / "not found" reads as already gone, not as a failure', () => {
  win32stop.setLive(live({ pigeonpete: { sessionId: SID, pid: 4242, status: 'idle' } }));
  recordingKill({ ok: false, code: 128, out: 'ERROR: The process "4242" not found.' });
  win32stop.setAlive(() => false);

  assert.equal(win32stop.end('pigeonpete').ok, true,
    'the process died between the look and the kill -- the end state either way');
});

test('#570 a real kill failure is reported with what Windows said', () => {
  win32stop.setLive(live({ pigeonpete: { sessionId: SID, pid: 4242, status: 'idle' } }));
  recordingKill({ ok: false, code: 1, out: 'ERROR: Access is denied.\r\n' });
  win32stop.setAlive(() => true);

  const r = win32stop.end('pigeonpete');
  assert.equal(r.ok, false);
  assert.match(r.because, /Access is denied/, 'the operator gets the actual reason, not a generic one');
});

test('#570 a successful end FORGETS the session, so a restart cannot mint a duplicate name', () => {
  /* The record is a file; unlike the Mac's tmux option it does not die with the
     session. Restart ends one session and lets the supervisor start another under
     the SAME name -- so without this, two sessionIds carry one name and the join
     picks between them silently. */
  win32sessions.record(SID, { name: 'pigeonpete', runner: 'claude' });
  assert.equal(win32sessions.isOurs(SID), true, 'precondition: the record holds it');

  win32stop.setLive(live({ pigeonpete: { sessionId: SID, pid: 4242, status: 'busy' } }));
  recordingKill();
  win32stop.setAlive(() => false);

  assert.equal(win32stop.end('pigeonpete').ok, true);
  assert.equal(win32sessions.isOurs(SID), false,
    'the ownership claim must not outlive the process it described');
});

test('#570 a FAILED end leaves the record alone -- we did not end that session', () => {
  const other = 'bbbbbbbb-bbbb-cccc-dddd-eeeeeeeeeeee';
  win32sessions.record(other, { name: 'raph', runner: 'claude' });

  win32stop.setLive(live({ raph: { sessionId: other, pid: 77, status: 'busy' } }));
  recordingKill();
  win32stop.setAlive(() => true); // it survived

  assert.equal(win32stop.end('raph').ok, false);
  assert.equal(win32sessions.isOurs(other), true,
    'forgetting a session that is still running would drop it off the board while it runs');
});

test('#570 the liveness rule: ONLY ESRCH means gone -- EPERM and anything else mean alive', () => {
  /* 🛑 THIS TEST USED TO BE PLATFORM-DEPENDENT, WHICH IS THIS LANE'S OWN DEFECT
     ABOUT PLATFORMS, COMMITTED IN A TEST ABOUT PLATFORMS. It asserted the rule
     through a real pid, picked by measuring Windows:

         Windows 11:  pid 2 -> ESRCH,  pid 4 -> EPERM (System, alive, not ours)

     and then went red on the fleet's Macs, where pid 4 answers ESRCH. A guard
     about platform behaviour that only holds on one platform is not a guard.

     🔑 The rule is about the ERROR CODE, so it is asserted on the error code, via
     the pure function the default look-again now decides with. This runs the same
     on every platform, which is the whole discipline this branch is built on. */
  assert.equal(win32stop.aliveFromError({ code: 'ESRCH' }), false,
    'ESRCH is the one code that means the process is gone');
  assert.equal(win32stop.aliveFromError({ code: 'EPERM' }), true,
    'EPERM means it is very much there and not ours to signal -- reading it as gone would report a kill that never happened');
  assert.equal(win32stop.aliveFromError({ code: 'EINVAL' }), true, 'anything we cannot interpret is still alive');
  assert.equal(win32stop.aliveFromError(undefined), true, 'and so is a throw with no code at all');
});

test('#570 the default look-again, exercised for real on whatever platform this is', () => {
  /* The pure rule above says what the mapping is; this says the default actually
     uses it. Both facts hold on every platform: this process is alive, and a pid
     far above any real one is not. */
  win32stop.setLive(() => new Map([['self', { sessionId: SID, pid: process.pid, status: 'busy' }]]));
  recordingKill();
  win32stop.setOwnPids(() => []);   // kosmos#7451: this process stands in for a live agent here, not for the board
  const r = win32stop.end('self');
  assert.equal(r.ok, false, 'we are running, so the look-again must not call us gone');
  assert.match(r.because, /still running/);

  win32stop.setLive(() => new Map([['ghost', { sessionId: SID, pid: 999999, status: 'idle' }]]));
  recordingKill();
  assert.equal(win32stop.end('ghost').ok, true, 'a pid nothing owns reads as gone');
});

/* ── endSession: the rollback's question is not the removal's ──────────────── */

test('#570 endSession WAITS for a session that has not registered yet', () => {
  /* The defect this exists for: a win32 agent takes ~5s to register, and a
     create rollback can run inside that window. A single look would see nothing,
     conclude there was nothing to stop, and walk away from a live agent. */
  let looks = 0;
  win32stop.setLive(() => {
    looks += 1;
    // Not there for the first two looks, then it registers.
    if (looks < 3) return new Map();
    return new Map([['pigeonpete', { sessionId: SID, pid: 4242, status: 'idle' }]]);
  });
  const kills = recordingKill();
  win32stop.setAlive(() => false);
  const napped = [];
  win32stop.setPark((ms) => napped.push(ms));

  const r = win32stop.endSession(SID, { waitMs: 5000, stepMs: 500 });
  assert.equal(r.ok, true, 'it waited, saw it appear, and ended it');
  assert.deepEqual(kills, ['/PID 4242 /T /F']);
  assert.equal(looks, 3, 'it kept looking rather than trusting the first empty answer');
  assert.deepEqual(napped, [500, 500], 'and it parked between looks instead of spinning');
});

test('#570 endSession that never sees the session reports FAILURE, not "already gone"', () => {
  /* ⚠️ The whole point. `end(name)` answers an OPEN question, so an empty look is
     a legitimate "nothing is running". This answers a CLOSED one -- we started
     this session -- so never seeing it is a thing we could not do, and the caller
     must be able to say so. */
  win32stop.setLive(() => new Map());
  const kills = recordingKill();
  win32stop.setPark(() => {});

  const r = win32stop.endSession(SID, { waitMs: 20, stepMs: 10 });
  assert.equal(r.ok, false, 'silence is not success here');
  assert.match(r.because, /never appeared/);
  assert.deepEqual(kills, [], 'and nothing was killed on a guess');
});

test('#570 endSession matches on the session ID, never on the name', () => {
  /* A rollback deletes the worker folder, so acting on the wrong session is
     unrecoverable. Two live agents, and only the id says which one we started. */
  const other = 'cccccccc-bbbb-cccc-dddd-eeeeeeeeeeee';
  win32stop.setLive(() => new Map([
    ['someone-else', { sessionId: other, pid: 111, status: 'busy' }],
    ['ours', { sessionId: SID, pid: 222, status: 'idle' }],
  ]));
  const kills = recordingKill();
  win32stop.setAlive(() => false);

  assert.equal(win32stop.endSession(SID, { waitMs: 0 }).ok, true);
  assert.deepEqual(kills, ['/PID 222 /T /F'], 'it ended OUR session, not the one next to it');
});

test('#570 endSession forgets the record too, so no row outlives the deleted folder', () => {
  const sid = 'dddddddd-bbbb-cccc-dddd-eeeeeeeeeeee';
  win32sessions.record(sid, { name: 'rolled-back', runner: 'claude' });
  win32stop.setLive(() => new Map([['rolled-back', { sessionId: sid, pid: 4242, status: 'idle' }]]));
  recordingKill();
  win32stop.setAlive(() => false);

  assert.equal(win32stop.endSession(sid, { waitMs: 0 }).ok, true);
  assert.equal(win32sessions.isOurs(sid), false,
    'a rollback that left the record would leave a board row for a folder it deleted');
});

/* kosmos#9373: a failed taskkill keeps both streams, so the sync path reads the same reply as the async one. */
test('kosmos#9373: a failed taskkill keeps both streams, stderr first, and the message only when both are empty', () => {
  const ours = 'ERROR: The process with PID 4242 (child process of PID 9) could not be terminated.\r\nReason: There is no running instance of the task.';
  const child = 'SUCCESS: The process with PID 5151 (child process of PID 4242) has been terminated.';
  assert.equal(win32stop.failedOutput({ stderr: ours, stdout: child, message: 'Command failed' }), ours + '\n' + child);
  assert.equal(win32stop.failedOutput({ stderr: '', stdout: child, message: 'Command failed' }), child);
  assert.equal(win32stop.failedOutput({ stderr: Buffer.from(ours), stdout: '  ', message: 'Command failed' }), ours);
  assert.equal(win32stop.failedOutput({ message: 'Command failed: taskkill.exe' }), 'Command failed: taskkill.exe');
  assert.equal(win32stop.failedOutput(null), '');
});
test('kosmos#9373: the sync path then notes our stale pid the way the async path does', () => {
  const notes = [];
  win32stop.setNote((t) => notes.push(t));
  win32stop.setOwnPids(() => [1, 2]);
  win32stop.setLive(live({ pigeonpete: { sessionId: SID, pid: 4242, status: 'busy' } }));
  win32stop.setAlive(() => false);
  const e = { status: 1, message: 'Command failed', stdout: 'SUCCESS: The process with PID 5151 (child process of PID 4242) has been terminated.',
    stderr: 'ERROR: The process with PID 4242 (child process of PID 9) could not be terminated.\r\nReason: There is no running instance of the task.' };
  win32stop.setRunner(() => ({ ok: false, out: win32stop.failedOutput(e), code: e.status }));
  const r = win32stop.end('pigeonpete');
  assert.equal(r.ok, true);
  assert.deepEqual(notes, ['stop: pid 4242 (session ' + SID + '), taskkill /T no such process; afterwards gone']);
});
test('kosmos#9373: a child gone mid-kill is not read as ours gone; our own error is the reason given', () => {
  win32stop.setNote(() => {});
  win32stop.setOwnPids(() => [1, 2]);
  win32stop.setLive(live({ pigeonpete: { sessionId: SID, pid: 4242, status: 'busy' } }));
  win32stop.setAlive(() => true);
  const e = { status: 1, message: 'Command failed', stdout: '',
    stderr: 'ERROR: The process with PID 4242 (child process of PID 9) could not be terminated.\r\nReason: Access is denied.\r\nERROR: The process with PID 5151 (child process of PID 4242) could not be terminated.\r\nReason: There is no running instance of the task.' };
  win32stop.setRunner(() => ({ ok: false, out: win32stop.failedOutput(e), code: e.status }));
  const r = win32stop.end('pigeonpete');
  assert.equal(r.ok, false);
  assert.match(r.because, /^we could not close it \(ERROR: The process with PID 4242/, 'a child\'s line was read as ours gone: ' + r.because);
});
test('kosmos#9373: ours ended while a child had already left (exit 1): both paths look again and read it as gone', () => {
  win32stop.setNote(() => {});
  win32stop.setOwnPids(() => [1, 2]);
  win32stop.setLive(live({ pigeonpete: { sessionId: SID, pid: 4242, status: 'busy' } }));
  win32stop.setAlive(() => false);
  const stdout = 'SUCCESS: The process with PID 4242 (child process of PID 9) has been terminated.';
  const stderr = 'ERROR: The process with PID 5151 (child process of PID 4242) could not be terminated.\r\nReason: There is no running instance of the task.';
  win32stop.setRunner(() => ({ ok: false, out: win32stop.failedOutput({ stdout, stderr, message: 'Command failed' }), code: 1 }));
  assert.equal(win32stop.end('pigeonpete').ok, true, 'the sync path refused a stop that happened');
  const steps = win32stop.endSteps('pigeonpete');
  steps.next();
  assert.equal(steps.next({ ok: false, code: 1, stdout, stderr }).value.ok, true, 'the async path refused a stop that happened');
});
test('kosmos#9373: a "not found" that names no pid, with no 128, is not read as ours gone (the under-claiming direction)', () => {
  win32stop.setNote(() => {});
  win32stop.setOwnPids(() => [1, 2]);
  win32stop.setLive(live({ pigeonpete: { sessionId: SID, pid: 4242, status: 'busy' } }));
  win32stop.setAlive(() => false);
  // A made-up reply (taskkill names the pid); it pins the rule: no pid and no 128 is not read as gone.
  win32stop.setRunner(() => ({ ok: false, code: 1, out: 'ERROR: The process not found.' }));
  const r = win32stop.end('pigeonpete');
  assert.equal(r.ok, false);
  assert.match(r.because, /^we could not close it \(ERROR: The process not found\.\)$/);
});
test('kosmos#9373: ours ended but a child could not be (access denied): a failure, quoting the child\'s reason', () => {
  win32stop.setNote(() => {});
  win32stop.setOwnPids(() => [1, 2]);
  win32stop.setLive(live({ pigeonpete: { sessionId: SID, pid: 4242, status: 'busy' } }));
  win32stop.setAlive(() => false);
  const stdout = 'SUCCESS: The process with PID 4242 (child process of PID 9) has been terminated.';
  const stderr = 'ERROR: The process with PID 5151 (child process of PID 4242) could not be terminated.\r\nReason: Access is denied.';
  win32stop.setRunner(() => ({ ok: false, out: win32stop.failedOutput({ stdout, stderr }), code: 1 }));
  const r = win32stop.end('pigeonpete');
  assert.equal(r.ok, false, 'a tree kill that left a live child read as a clean stop');
  assert.equal(r.because, 'we could not close it (ERROR: The process with PID 5151 (child process of PID 4242) could not be terminated. Reason: Access is denied.)');
  const steps = win32stop.endSteps('pigeonpete');
  steps.next();
  assert.equal(steps.next({ ok: false, code: 1, stdout, stderr }).value.ok, false, 'the async path read it as a clean stop');
});
test('kosmos#9373: the reason quoted is OUR pid\'s error with its Reason line, even when a child\'s line comes first', () => {
  win32stop.setNote(() => {});
  win32stop.setOwnPids(() => [1, 2]);
  win32stop.setLive(live({ pigeonpete: { sessionId: SID, pid: 4242, status: 'busy' } }));
  win32stop.setAlive(() => true);
  const stderr = 'ERROR: The process with PID 5151 (child process of PID 4242) could not be terminated.\r\nReason: There is no running instance of the task.\r\nERROR: The process with PID 4242 (child process of PID 9) could not be terminated.\r\nReason: Access is denied.';
  win32stop.setRunner(() => ({ ok: false, out: win32stop.failedOutput({ stderr }), code: 1 }));
  assert.equal(win32stop.end('pigeonpete').because, 'we could not close it (ERROR: The process with PID 4242 (child process of PID 9) could not be terminated. Reason: Access is denied.)');
});
test('kosmos#9373: an exit 128 that also shows a child still alive is a failure, not gone', () => {
  win32stop.setNote(() => {});
  win32stop.setOwnPids(() => [1, 2]);
  win32stop.setLive(live({ pigeonpete: { sessionId: SID, pid: 4242, status: 'busy' } }));
  win32stop.setAlive(() => false);
  win32stop.setRunner(() => ({ ok: false, code: 128, out: 'ERROR: The process with PID 5151 (child process of PID 4242) could not be terminated.\r\nReason: Access is denied.' }));
  assert.equal(win32stop.end('pigeonpete').ok, false);
});
test('kosmos#9373: the reason quoted is the line that made it a failure, not a benign one before it', () => {
  win32stop.setNote(() => {});
  win32stop.setOwnPids(() => [1, 2]);
  win32stop.setLive(live({ pigeonpete: { sessionId: SID, pid: 4242, status: 'busy' } }));
  win32stop.setAlive(() => true);
  const stderr = 'ERROR: The process with PID 4242 (child process of PID 9) could not be terminated.\r\nReason: There is no running instance of the task.\r\nERROR: The process with PID 6161 (child process of PID 4242) could not be terminated.\r\nReason: Access is denied.';
  win32stop.setRunner(() => ({ ok: false, out: win32stop.failedOutput({ stderr }), code: 1 }));
  assert.equal(win32stop.end('pigeonpete').because, 'we could not close it (ERROR: The process with PID 6161 (child process of PID 4242) could not be terminated. Reason: Access is denied.)');
});
test('kosmos#9373: our SUCCESS cut off a long reply, with children of ours ended and nothing failed: the look-again decides', () => {
  win32stop.setNote(() => {});
  win32stop.setOwnPids(() => [1, 2]);
  win32stop.setLive(live({ pigeonpete: { sessionId: SID, pid: 4242, status: 'busy' } }));
  win32stop.setAlive(() => false);
  const stdout = Array.from({ length: 30 }, (_, i) => 'SUCCESS: The process with PID ' + (7000 + i) + ' (child process of PID 4242) has been terminated.').join('\r\n').slice(0, 2000);
  const steps = win32stop.endSteps('pigeonpete');
  steps.next();
  const stderr = 'ERROR: The process with PID 7031 (child process of PID 4242) could not be terminated.\r\nReason: There is no running instance of the task.';
  assert.equal(steps.next({ ok: false, code: 1, stdout, stderr }).value.ok, true, 'a cut-off reply refused a stop that worked');
  // A timeout (no exit code) with the same partial reply did not finish: a failure, whatever our pid's look-again says.
  const timedOut = win32stop.endSteps('pigeonpete');
  timedOut.next();
  assert.equal(timedOut.next({ ok: false, code: null, stdout, stderr: '' }).value.ok, false, 'a timed-out taskkill read as a clean stop');
});
test('kosmos#9373: a lone SUCCESS for a child of ours (exit 1) means our tree was being ended: the look-again decides', () => {
  /* #7451 first read this reply as a failure. Since kosmos#9373 it means our tree was being ended (the async runner can
     cut our own SUCCESS off), so the look-again on our pid decides, in both directions. */
  const notes = [];
  win32stop.setNote((t) => notes.push(t));
  win32stop.setOwnPids(() => [1, 2]);
  win32stop.setLive(live({ pigeonpete: { sessionId: SID, pid: 4242, status: 'busy' } }));
  win32stop.setRunner(() => ({ ok: false, code: 1, out: 'SUCCESS: The process with PID 5151 (child process of PID 4242) has been terminated.' }));
  win32stop.setAlive(() => false);
  assert.equal(win32stop.end('pigeonpete').ok, true);
  win32stop.setAlive(() => true);
  assert.equal(win32stop.end('pigeonpete').ok, false);
  assert.deepEqual(notes, [
    'stop: pid 4242 (session ' + SID + '), taskkill /T ended it; afterwards gone',
    'stop: pid 4242 (session ' + SID + '), taskkill /T ended it; afterwards not gone, it is still running after we asked it to close',
  ]);
});
test('kosmos#9373: a stream cut right after a child\'s "could not be terminated" (no Reason left) is a failure', () => {
  win32stop.setNote(() => {});
  win32stop.setOwnPids(() => [1, 2]);
  win32stop.setLive(live({ pigeonpete: { sessionId: SID, pid: 4242, status: 'busy' } }));
  win32stop.setAlive(() => false);
  const steps = win32stop.endSteps('pigeonpete');
  steps.next();
  const r = steps.next({ ok: false, code: 1, stdout: 'SUCCESS: The process with PID 5151 (child process of PID 4242) has been terminated.',
    stderr: 'ERROR: The process with PID 6161 (child process of PID 4242) could not be terminated.' }).value;
  assert.equal(r.ok, false, 'a cut stream hid a child that could not be ended');
});
test('kosmos#9373: the real run() keeps both streams of a failed taskkill (the live gate opened for this test only)', () => {
  const liveExec = require('./live-execution');
  const cp = require('node:child_process');
  const real = cp.execFileSync;
  const notes = [];
  win32stop.setNote((t) => notes.push(t));
  win32stop.setOwnPids(() => [1, 2]);
  win32stop.setLive(live({ pigeonpete: { sessionId: SID, pid: 4242, status: 'busy' } }));
  win32stop.setAlive(() => false);
  const calls = [];
  cp.execFileSync = (file, args) => {
    calls.push([file, args]);
    const e = new Error('Command failed: taskkill.exe /PID 4242 /T /F');
    e.status = 1;
    e.stdout = 'SUCCESS: The process with PID 5151 (child process of PID 4242) has been terminated.';
    e.stderr = 'ERROR: The process with PID 4242 (child process of PID 9) could not be terminated.\r\nReason: There is no running instance of the task.';
    throw e;
  };
  liveExec.allowLiveExecution();
  try {
    assert.equal(win32stop.end('pigeonpete').ok, true);
    assert.deepEqual(calls, [['taskkill.exe', ['/PID', '4242', '/T', '/F']]]);
    assert.deepEqual(notes, ['stop: pid 4242 (session ' + SID + '), taskkill /T no such process; afterwards gone']);
  } finally { cp.execFileSync = real; liveExec.resetForTests(); }
});

