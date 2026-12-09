'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#10493 slice 3: the Mac app writes how its last run ended, for the board to send (slice 1).
 *
 * The app keeps app-run.json (this run, every 10 s and at a clean quit) and, once at launch, turns the run before's
 * app-run.json into app-last.json, which engine/remote-report.js appLast() reads. A run that never quit cleanly
 * left "running", which becomes "unclean".
 *
 * WHAT IS READ HERE. The Swift cannot run in the node suite, so the wiring and the shared lists are read from source.
 * The buckets and the launch rotation run from the compiled app (--kosmos-app-applast-selftest), and
 * tools/test-scan-hatch-symlink-2125b.sh (CI's Mac) diffs that table and feeds each record to the board's reader.
 *
 *   node --test native-app.applast-10493.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SRC = fs.readFileSync(path.join(__dirname, 'native-app', 'main.swift'), 'utf8');
const BOARD = fs.readFileSync(path.join(__dirname, 'engine', 'remote-report.js'), 'utf8');
const HATCH = fs.readFileSync(path.join(__dirname, 'tools', 'test-scan-hatch-symlink-2125b.sh'), 'utf8');
const { APP_LAST_FILE, APP_LAST_VALUES } = require('./engine/remote-report');

function body(sig, end) {
  const at = SRC.indexOf(sig);
  assert.notEqual(at, -1, sig + ' is gone from main.swift');
  return SRC.slice(at, SRC.indexOf(end, at) + end.length);
}
const recorder = () => body('final class AppRunRecorder {', '\n}\n');

test('kosmos#10493: the instrument is reading the app', () => {
  assert.ok(SRC.length > 40000, 'main.swift read back only ' + SRC.length + ' bytes');
  assert.ok(BOARD.includes('function appLastFrom('), 'engine/remote-report.js no longer has the reader this pins against');
});

test('kosmos#10493: the app writes the file the board reads, under the board\'s size cap', () => {
  assert.match(SRC, new RegExp('let APP_LAST_FILE = "' + APP_LAST_FILE.replace('.', '\\.') + '"'), 'the app writes a different file from the one the board reads');
  const cap = BOARD.match(/const APP_LAST_MAX_BYTES = (\d+);/);
  assert.ok(cap, 'the board no longer names its size cap');
  assert.match(SRC, new RegExp('let APP_RECORD_MAX_BYTES = ' + cap[1] + '\\b'), 'the app\'s size cap is not the board\'s');
});

test('kosmos#10493: every value list the app writes is the board\'s list, in the same order', () => {
  const lists = body('let APP_LAST_LISTS: [(String, [String])] = [', '\n]\n');
  const app = {};
  for (const m of lists.matchAll(/\("(\w+)", \[([^\]]*)\]\)/g)) app[m[1]] = [...m[2].matchAll(/"([^"]+)"/g)].map((x) => x[1]);
  const board = Object.fromEntries(Object.entries(APP_LAST_VALUES).filter(([k]) => k !== 'exit').map(([k, v]) => [k, [...v]]));
  assert.deepEqual(app, board, 'the app and the board disagree on a list');
  // CONTROL: the parse found every list (an empty parse would equal an empty board, never the real one).
  assert.equal(Object.keys(app).length, 4);
  // exit: the app writes running and clean to app-run.json, and only clean or unclean to app-last.json.
  const rot = body('func appLastFromRun(_ data: Data?) -> Data? {', '\n}\n');
  assert.match(rot, /case "running": exit = "unclean"\s+case "clean": exit = "clean"\s+default: return nil/,
    'launch no longer maps running to unclean, keeps clean, and makes nothing of any other exit');
  assert.deepEqual([...APP_LAST_VALUES.exit], ['clean', 'unclean']);
});

test('kosmos#10493: the record starts after the duplicate check, so a duplicate that quits never rotates it', () => {
  const launch = body('func applicationDidFinishLaunching(_ notification: Notification) {', '\n    }\n');
  const dedup = launch.indexOf('if shouldDeferToExistingInstance(');
  const start = launch.indexOf('startAppRunRecord()');
  assert.ok(dedup !== -1 && start !== -1, 'launch lost the duplicate check or the record start');
  assert.ok(start > launch.indexOf('NSApp.terminate(nil)', dedup), 'the record starts before a deferring duplicate quits');
  assert.ok(start < launch.indexOf('readLaunchComputerMode()'), 'the record must start before the computer mode is read, or a connect computer skips it');
  assert.equal((SRC.match(/startAppRunRecord\(\)/g) || []).length, 2, 'the record is started from more than one place');
});

test('kosmos#10493: a clean quit writes clean first, in every computer mode', () => {
  const quit = body('func applicationWillTerminate(_ notification: Notification) {', '\n    }\n');
  const q = quit.indexOf('appRun?.quit()');
  assert.ok(q !== -1, 'a quit no longer writes the record');
  assert.ok(q < quit.indexOf('guard computerMode == .run'), 'the record is written only in some computer modes');
});

test('kosmos#10493: an update\'s relaunch ends the record before the fresh copy starts, and resumes it if that fails', () => {
  // The fresh copy starts BEFORE this one quits and rotates this run's record at its launch. Ended only in
  // applicationWillTerminate, every update would read as unclean, and this run's late clean write would land on the
  // fresh run's file.
  const at = SRC.indexOf('private func relaunch(mine: String');
  assert.notEqual(at, -1, 'relaunch() is gone');
  const rel = SRC.slice(at, SRC.indexOf('\n    private func ', at + 10));
  const quit = rel.indexOf('appRun?.quit()');
  const open = rel.indexOf('NSWorkspace.shared.openApplication(at: target');
  assert.ok(quit !== -1 && open !== -1 && quit < open, 'the record is not ended before the fresh copy is opened');
  const failed = rel.indexOf('logLine("relaunch FAILED');
  assert.ok(failed !== -1 && rel.indexOf('self.appRun?.resume()', failed) !== -1, 'a failed relaunch leaves the record ended while the app runs on');
  const r = recorder();
  assert.match(r, /func resume\(\) \{\s+queue\.async \{\s+guard self\.armed, self\.ended else \{ return \}\s+self\.lock\.lock\(\); self\.abandoned = false; self\.lock\.unlock\(\)\s+self\.ended = false\s+self\.write\(exit: "running"\)/,
    'resume no longer writes running again after an ended record');
});

test('kosmos#10493: a wake is seen off main, a hidden page is not pinged, and a late clean write never lands', () => {
  const r = recorder();
  // The wake: the wall clock ran past uptime between two ticks, read on the recorder's queue, so a main thread stuck
  // after the wake cannot keep the old value.
  assert.match(r, /let slept = before\.map \{ \(wall - \$0\.wall\) - \(sent - \$0\.up\) >= APP_RUN_SLEPT \}/, 'the wake is no longer seen on the queue');
  assert.match(r, /if slept, let before \{ wakeUptime = before\.up \}/, 'a wake seen on the queue is not dated at the tick before the sleep');
  assert.ok(!/state\.wakeUptime/.test(r), 'the main thread\'s late wake note is used again, which reads the wake as more recent');
  // A wake ticks at once rather than at the timer's next tick, and a sleep before the first tick is still seen.
  assert.match(r, /func woke\(\) \{ queue\.async \{ \[weak self\] in self\?\.tick\(\) \} \}/, 'a wake no longer ticks on the record\'s queue at once');
  assert.match(SRC, /forName: NSWorkspace\.didWakeNotification, object: nil, queue: nil\) \{ _ in r\.woke\(\) \}/, 'the app no longer ticks the record at a wake');
  assert.match(r, /armed = true\s+lastTick = \(wallClock\(\), uptime\(\)\)/, 'a sleep before the first tick is not seen');
  // The page: only pinged while the window is on screen, where WebKit does not throttle it.
  assert.match(SRC, /let onScreen = self\.window\?\.isVisible == true && self\.window\?\.occlusionState\.contains\(\.visible\) == true/,
    'a hidden window\'s page is pinged, so a throttled page reads stalled');
  assert.match(r, /if state\.web == nil \{ pagePendingSince = nil \}/, 'a ping from before the window hid stays pending');
  // A quit that stopped waiting: the queued clean write must not land later (on an update, over the fresh run's file).
  assert.match(r, /if done\.wait\(timeout: \.now\(\) \+ APP_RUN_QUIT_WAIT\) == \.timedOut \{\s+lock\.lock\(\); abandoned = true; lock\.unlock\(\)/,
    'a timed-out quit no longer stops the late write');
  assert.match(r, /if abandoned \{ lock\.unlock\(\); return \}/, 'write() no longer checks for an abandoned quit');
  assert.match(r, /qos: \.userInitiated/, 'main waits on a lower-priority queue at quit');
});

test('kosmos#10493: a launch never leaves an older record standing, and a missing home starts nothing', () => {
  const r = recorder();
  assert.match(r, /if !kept \{ unlink\(last\.path\) \}/, 'a failed or empty rotation can leave the run-before-last record in place');
  assert.ok(!/removeItem/.test(r), 'the record is removed with removeItem, which also deletes a folder');
  assert.match(r, /if started \{ startTimer\(\) \}/, 'the tick starts even when there is no home to write in');
  assert.match(SRC, /guard r\.start\(\) else \{ return \}\s+appRun = r/, 'a recorder that did not start is kept');
});

test('kosmos#10493: one queue writes both files, atomically; the clean write waits and nothing writes after it', () => {
  const r = recorder();
  assert.equal((r.match(/options: \.atomic/g) || []).length, 2, 'a record file is written without the atomic option');
  assert.match(r, /func quit\(\) \{\s+timer\?\.cancel\(\)\s+timer = nil\s+let done = DispatchSemaphore\(value: 0\)\s+queue\.async \{ self\.write\(exit: "clean"\); done\.signal\(\) \}\s+if done\.wait\(timeout: \.now\(\) \+ APP_RUN_QUIT_WAIT\)/,
    'the clean write no longer runs on the write queue with a bounded wait');
  assert.match(r, /guard armed, !ended else \{ return \}\s+if exit == "clean" \{ ended = true \}/, 'a write can still land after the clean one');
  assert.equal((r.match(/write\(exit: "running"\)/g) || []).length, 3, 'running is written from somewhere other than start, the tick and resume');
  // The stall is timed from the record's own queue, so a stuck main thread is recorded while it is stuck.
  assert.match(r, /let stall = max\(worstMain, mainPendingSince\.map \{ now - \$0 \} \?\? 0\)/, 'a stall still in progress is no longer counted');
  assert.match(r, /let t = DispatchSource\.makeTimerSource\(queue: queue\)/, 'the tick no longer runs on the record\'s own queue');
  // The run before's record is read without following a link or blocking on a FIFO, and never over the cap.
  const read = body('func appRecordRead(_ url: URL) -> Data? {', '\n}\n');
  assert.match(read, /O_RDONLY \| O_NOFOLLOW \| O_NONBLOCK/);
  assert.match(read, /S_IFREG/);
});

test('kosmos#10493: the CI Mac diffs the selftest table and runs each record through the board\'s reader', () => {
  assert.ok(SRC.includes('if CommandLine.arguments.contains("--kosmos-app-applast-selftest") {'), 'the selftest hatch is gone');
  assert.ok(HATCH.includes('"$BIN" --kosmos-app-applast-selftest'), 'the CI Mac no longer runs the selftest');
  assert.ok(HATCH.includes("const { appLastFrom } = require(process.argv[1]);"), 'the CI Mac no longer feeds records to the board\'s reader');
  assert.match(HATCH, /\[ "\$_applast_actual" = "\$_applast_expected" \]/, 'the CI Mac no longer diffs the table');
  // The table runs the recorder itself in a throwaway folder (each way a run ends, as the next launch reads it) and the
  // read of the run before against a link, a FIFO and a folder; these are the lines that measure them.
  for (const line of ['recorder launch after a force quit: started=true run=running last=unclean',
    'recorder next launch: started=true run=running last=clean', 'recorder relaunch failed, resumed: run=running last=none',
    'recorder a quit after the clean one writes nothing: run=running last=none', 'recorder no home folder: started=false',
    'live main held 6 s: main=stalled-5s', 'live wall clock stepped 100 s: sinceWake=under-1m', 'read symlink -> nil', 'read fifo -> nil', 'read folder -> nil', 'read regular file -> 2 bytes']) {
    assert.ok(HATCH.includes(line), 'the CI Mac no longer expects: ' + line);
  }
});
