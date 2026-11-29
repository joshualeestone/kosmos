'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#8378 group 5: test-support/faketmux-win.js, the Windows stand-in for fake tmux's reads, and its board-child
 * preload. Pinned here, on every host:
 *   - off Windows it does nothing, so macOS and Linux tests still run the script;
 *   - asked to act as Windows, it answers what test-support/fake-tmux.sh answers, from the same files and defaults;
 *   - server.js still wires the two factories the preload replaces (win32roster.make, win32capture.make), so a rename
 *     there cannot make the preload silently stop applying in a board child.
 *   - test-support/jobfixture.js childArgs names its own preload (jobfixture-preload.js, kosmos#9262) on Windows only;
 *     that the preload's text calls useJobStore is checked, not that it runs.
 *   - kosmos#9262: fakeTmuxCall answers each of engine/chat's tmux calls as fake-tmux.sh does (compared against the
 *     script itself, so this one skips on Windows, which cannot run it), and serveChatOnWindows installs chat's runner
 *     only on Windows.
 *   - test-support/jobfixture.js jobPathAt sets AGENT_WORKFORCE_LAUNCH (and clears AGENT_WORKFORCE_SYSTEMD_DIR) for one
 *     call and puts both back.
 *
 *   node --test server.faketmux-win-8378.test.js
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-faketmux-win-8378-'));
const PANES = path.join(SANDBOX, 'panes.txt');
const SCREEN = path.join(SANDBOX, 'screen.txt');
// fake tmux, so a pane-session question that falls through (a broken stand-in) never asks this Mac's real tmux
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
const win = require('./test-support/faketmux-win');

test('off Windows it does nothing: no seam installed, and a board child keeps its argv (this helper and jobfixture)', () => {
  assert.equal(win.serveOnWindows('darwin'), false);
  assert.equal(win.serveOnWindows('linux'), false);
  assert.deepEqual(win.current(), { source: null, capture: null }, 'a seam was installed off Windows');
  assert.deepEqual(win.childArgs('darwin'), []);
  assert.deepEqual(win.childArgs('linux'), []);
  const args = win.childArgs('win32');
  assert.equal(args[0], '--require');
  assert.ok(fs.existsSync(args[1]), 'the preload the Windows argv names does not exist: ' + args[1]);
  // kosmos#9262: the same for jobfixture's preload, which installs its stand-in Task Scheduler in a board child
  const job = require('./test-support/jobfixture');
  assert.deepEqual(job.childArgs('darwin'), []);
  assert.deepEqual(job.childArgs('linux'), []);
  const jobArgs = job.childArgs('win32');
  assert.equal(jobArgs[0], '--require');
  assert.ok(fs.existsSync(jobArgs[1]), 'the preload the Windows argv names does not exist: ' + jobArgs[1]);
  assert.match(fs.readFileSync(jobArgs[1], 'utf8'), /\.useJobStore\(\)/, 'the preload no longer installs the stand-in');
});

test('jobfixture.jobPathAt sets the launch folder for the call only, and puts back what was there (or its absence)', () => {
  const job = require('./test-support/jobfixture');
  const had = process.env.AGENT_WORKFORCE_LAUNCH;
  const hadSd = process.env.AGENT_WORKFORCE_SYSTEMD_DIR;
  try {
    delete process.env.AGENT_WORKFORCE_LAUNCH;
    assert.ok(job.jobPathAt(SANDBOX, 'pin').startsWith(SANDBOX), 'jobPathAt did not use the folder it was given');
    assert.equal(process.env.AGENT_WORKFORCE_LAUNCH, undefined, 'jobPathAt left the launch folder set');
    process.env.AGENT_WORKFORCE_LAUNCH = '/before';
    job.jobPathAt(SANDBOX, 'pin');
    assert.equal(process.env.AGENT_WORKFORCE_LAUNCH, '/before', 'jobPathAt did not put the earlier launch folder back');
    // the in-sandbox check below can only fail on Linux, the one platform whose jobPath reads this; the restore holds on all
    process.env.AGENT_WORKFORCE_SYSTEMD_DIR = '/elsewhere';
    assert.ok(job.jobPathAt(SANDBOX, 'pin').startsWith(SANDBOX), 'a systemd folder set in this process moved the job out of the sandbox');
    assert.equal(process.env.AGENT_WORKFORCE_SYSTEMD_DIR, '/elsewhere', 'jobPathAt did not put the systemd folder back');
  } finally {
    if (had === undefined) delete process.env.AGENT_WORKFORCE_LAUNCH; else process.env.AGENT_WORKFORCE_LAUNCH = had;
    if (hadSd === undefined) delete process.env.AGENT_WORKFORCE_SYSTEMD_DIR; else process.env.AGENT_WORKFORCE_SYSTEMD_DIR = hadSd;
  }
});

test('asked to act as Windows, it answers what fake-tmux.sh answers, from the same files and defaults', () => {
  const status = require('./engine/status');
  const messages = require('./engine/messages');
  const was = { panes: process.env.AGENT_WORKFORCE_FAKE_PANES, screen: process.env.AGENT_WORKFORCE_FAKE_SCREEN };
  try {
    delete process.env.AGENT_WORKFORCE_FAKE_PANES;
    delete process.env.AGENT_WORKFORCE_FAKE_SCREEN;
    // Spies on the two engine seams (round 4: without them, deleting either install call passed): the helper must hand
    // engine/status exactly the reads current() reports.
    const real = { src: status.setPaneSource, cap: status.setPaneCapture };
    const got = {};
    status.setPaneSource = (fn) => { got.src = fn; return real.src(fn); };
    status.setPaneCapture = (fn) => { got.cap = fn; return real.cap(fn); };
    try { assert.equal(win.serveOnWindows('win32'), true); } finally { status.setPaneSource = real.src; status.setPaneCapture = real.cap; }
    const { source, capture } = win.current();
    assert.ok(typeof source === 'function' && got.src === source, 'the pane list was not installed in engine/status');
    assert.ok(typeof capture === 'function' && got.cap === capture, 'the screen was not installed in engine/status');
    assert.equal(source(), '', 'with no panes file the board is empty, as the script says');
    assert.equal(capture('x:0.0'), '', 'with no screen file the screen is empty');
    fs.writeFileSync(PANES, 'line one\nline two\n');
    fs.writeFileSync(SCREEN, 'a screen');
    process.env.AGENT_WORKFORCE_FAKE_PANES = PANES;
    process.env.AGENT_WORKFORCE_FAKE_SCREEN = SCREEN;
    assert.equal(source(), 'line one\nline two\n');
    fs.writeFileSync(PANES, 'rewritten\n');
    assert.equal(source(), 'rewritten\n', 'the panes file is read on every call, as the script reads it');
    assert.equal(capture('any:0.0'), 'a screen');
    process.env.AGENT_WORKFORCE_FAKE_PANES = path.join(SANDBOX, 'missing.txt');
    assert.equal(source(), '', 'a missing file reads as an empty board, never a failure');
    // The script answers display-message #{session_name} with fixture-discord for any pane.
    assert.deepEqual(messages.paneSession('%9'), { ok: true, session: 'fixture-discord' }, 'the pane-session question is not answered as the script answers it');
  } finally {
    status.setPaneSource(null);
    status.setPaneCapture(null);
    messages.setRunner(null);
    win.reset();   // round 4: the helper's own state too, so a later fleet.restore() in this process returns to none
    if (was.panes === undefined) delete process.env.AGENT_WORKFORCE_FAKE_PANES; else process.env.AGENT_WORKFORCE_FAKE_PANES = was.panes;
    if (was.screen === undefined) delete process.env.AGENT_WORKFORCE_FAKE_SCREEN; else process.env.AGENT_WORKFORCE_FAKE_SCREEN = was.screen;
  }
});

test('server.js still wires the two factories the board-child preload replaces', () => {
  const src = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
  assert.match(src, /setPaneSource\(require\('\.\/engine\/win32roster'\)\.make\(\)\)/, 'the Windows roster is no longer wired as win32roster.make(): test-support/faketmux-win-preload.js would stop applying');
  assert.match(src, /setPaneCapture\(require\('\.\/engine\/win32capture'\)\.make\(/, 'the Windows capture is no longer wired as win32capture.make(...): test-support/faketmux-win-preload.js would stop applying');
});

test('in a board child, installForChild has win32roster.make and win32capture.make hand back the same reads', () => {
  const status = require('./engine/status');
  const messages = require('./engine/messages');
  const roster = require('./engine/win32roster');
  const cap = require('./engine/win32capture');
  const was = { make: roster.make, capMake: cap.make };
  try {
    assert.equal(win.installForChild('darwin'), false, 'it acted off Windows');
    assert.equal(roster.make, was.make, 'win32roster.make was replaced off Windows');
    assert.equal(cap.make, was.capMake, 'win32capture.make was replaced off Windows');
    assert.equal(win.installForChild('win32'), true);
    const { source, capture } = win.current();
    assert.equal(roster.make(), source, 'the board child would wire its own Windows roster, not the fixture');
    assert.equal(cap.make({ lastState: null }), capture, 'the board child would wire its own Windows capture, not the fixture');
    const preload = fs.readFileSync(path.join(__dirname, 'test-support', 'faketmux-win-preload.js'), 'utf8');
    assert.match(preload, /require\('\.\/faketmux-win'\)\.installForChild\(\)/, 'the preload no longer runs installForChild');
  } finally {
    roster.make = was.make;
    cap.make = was.capMake;
    status.setPaneSource(null);
    status.setPaneCapture(null);
    messages.setRunner(null);
    win.reset();
  }
});

test('reset() forgets what the helper installed', () => {
  const status = require('./engine/status');
  const messages = require('./engine/messages');
  try {
    assert.equal(win.serveOnWindows('win32'), true);
    assert.equal(typeof win.current().source, 'function', 'CONTROL: something was installed to forget');
    win.reset();
    assert.deepEqual(win.current(), { source: null, capture: null }, 'reset kept the helper state');
  } finally {
    status.setPaneSource(null);
    status.setPaneCapture(null);
    messages.setRunner(null);
    win.reset();
  }
});

test('fleet.restore() returns to the stand-in once it is installed, and to none after reset()', () => {
  const status = require('./engine/status');
  const messages = require('./engine/messages');
  const fleet = require('./test-support/fleet');
  const real = status.setPaneSource;
  const realCap = status.setPaneCapture;
  const seen = [];
  const seenCap = [];
  try {
    assert.equal(win.serveOnWindows('win32'), true);
    const { source, capture } = win.current();
    status.setPaneSource = (fn) => { seen.push(fn); return real(fn); };
    status.setPaneCapture = (fn) => { seenCap.push(fn); return realCap(fn); };
    fleet.restore();
    assert.equal(seen.pop(), source, 'fleet.restore() dropped the stand-in pane list (on Windows the board would read a tmux it cannot run)');
    assert.equal(seenCap.pop(), capture, 'fleet.restore() dropped the stand-in screen (round 6: the capture half was unpinned)');
    win.reset();
    fleet.restore();
    assert.equal(seen.pop(), null, 'CONTROL: with nothing installed, fleet.restore() still puts back none, as before');
    assert.equal(seenCap.pop(), null, 'CONTROL: and no screen');
  } finally {
    status.setPaneSource = real;
    status.setPaneCapture = realCap;
    status.setPaneSource(null);
    status.setPaneCapture(null);
    messages.setRunner(null);
    win.reset();
  }
});

/* kosmos#9262: fakeTmuxCall is fake-tmux.sh's answers in process, for chat's runner seam on Windows. Pinned against the
   SCRIPT itself (run here, where it can run), so the two cannot drift apart: each call chat makes before and during a
   send, with the fixture files present and absent. */
test('fakeTmuxCall answers each of chat\'s calls as fake-tmux.sh does, from the same files and defaults', { skip: require('./test-support/skip-on-win32').skipOnWin32('it runs test-support/fake-tmux.sh by its shebang line to compare against, which Windows cannot do; the comparison holds wherever the script runs') }, () => {
  const { execFileSync } = require('node:child_process');
  const script = path.join(__dirname, 'test-support', 'fake-tmux.sh');
  const calls = [
    ['capture-pane', '-p', '-t', '%1'],
    ['display-message', '-p', '-t', '%1', '#{session_name}'],
    ['display-message', '-p', '-t', '%1', '#{pane_current_command}\t#{@claim}\t#{pane_in_mode}'],
    ['list-panes', '-a', '-F', '#{pane_id}'],
    ['-u', 'list-panes', '-a', '-F', '#{pane_id}\t#{session_name}\t#{pane_current_path}'],
    ['list-sessions', '-F', '#{session_name}'],
    ['send-keys', '-t', '%1', '-l', 'hello there'],
    ['set-buffer', '-b', 'kosmos', 'a line'],
    ['paste-buffer', '-b', 'kosmos', '-t', '%1'],
    ['delete-buffer', '-b', 'kosmos'],
  ];
  const vars = ['AGENT_WORKFORCE_FAKE_PANES', 'AGENT_WORKFORCE_FAKE_SCREEN', 'AGENT_WORKFORCE_FAKE_SESSIONS', 'AGENT_WORKFORCE_FAKE_PANE_FOLDERS'];
  const saved = vars.map((k) => process.env[k]);
  try {
    for (const mode of ['present', 'unset', 'missing']) {   // a file; no variable; a variable naming no file
      for (const k of vars) {
        if (mode === 'unset') { delete process.env[k]; continue; }
        const f = path.join(SANDBOX, k.toLowerCase() + (mode === 'missing' ? '-not-there' : '') + '.txt');
        if (mode === 'present') fs.writeFileSync(f, 'from ' + k + '\n');
        process.env[k] = f;
      }
      for (const a of calls) {
        const want = execFileSync(script, a, { encoding: 'utf8', env: process.env });
        const got = win.fakeTmuxCall(a);
        assert.deepEqual(got, { ran: true, spawnFailed: false, status: 0, out: want, err: '' },
          'fixtures ' + mode + ', ' + JSON.stringify(a));
      }
    }
  } finally {
    vars.forEach((k, i) => { if (saved[i] === undefined) delete process.env[k]; else process.env[k] = saved[i]; });
  }
});

test('serveChatOnWindows installs chat\'s runner only on Windows, and it is fakeTmuxCall', () => {
  const chat = require('./engine/chat');
  assert.equal(win.serveChatOnWindows('darwin'), false);
  assert.equal(win.serveChatOnWindows('linux'), false);
  /* A tmux that cannot be run tells "no runner installed" (the call tries to run it and cannot start it) from "the
     runner answered" (it never runs a program), which the script's own answers could not, being the same. */
  const bin = process.env.AGENT_WORKFORCE_TMUX_BIN;
  process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(SANDBOX, 'no-such-tmux');
  fs.writeFileSync(SCREEN, 'a screen for chat\n');
  const before = process.env.AGENT_WORKFORCE_FAKE_SCREEN;
  process.env.AGENT_WORKFORCE_FAKE_SCREEN = SCREEN;
  try {
    const off = chat.tmuxCall(['capture-pane', '-p', '-t', '%1']);
    assert.equal(off.ran, false, 'CONTROL: off Windows no runner was installed: ' + JSON.stringify(off));
    assert.equal(win.serveChatOnWindows('win32'), true);
    assert.deepEqual(chat.tmuxCall(['capture-pane', '-p', '-t', '%1']), win.fakeTmuxCall(['capture-pane', '-p', '-t', '%1']));
    assert.equal(chat.tmuxCall(['capture-pane', '-p', '-t', '%1']).out, 'a screen for chat\n');
  } finally {
    chat.setRunner(null);   // re-arms chat's dry-run for the rest of this process, so a test added below cannot send
    process.env.AGENT_WORKFORCE_TMUX_BIN = bin;
    if (before === undefined) delete process.env.AGENT_WORKFORCE_FAKE_SCREEN; else process.env.AGENT_WORKFORCE_FAKE_SCREEN = before;
  }
});
