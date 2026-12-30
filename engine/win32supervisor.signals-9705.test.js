'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#9705: a Windows supervisor never ends without a line in its own log. reh-a's ended with task result 0 and
 * nothing written; a console close (SIGHUP) or Ctrl+Break (SIGBREAK) had no handler, and SIGINT and SIGTERM stopped it
 * unsaid. main() now says each signal and its own exit, synchronously, through its persisted log.
 *
 *   node --test engine/win32supervisor.signals-9705.test.js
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
const { EventEmitter } = require('node:events');

const SANDBOX = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ws9705-')));
process.on('exit', () => { try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* best effort */ } });
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
fs.writeFileSync(process.env.AGENT_WORKFORCE_CLAUDE_CONFIG, JSON.stringify({ projects: {} }));
process.env.AGENT_WORKFORCE_CLAUDE_SETTINGS = path.join(SANDBOX, 'settings.json');

const sup = require('./win32supervisor');
const launcher = require('./win32launch');
const supLog = require('./win32supervisorlog');

/* main() with every outside effect faked; `listeners` is what it registered on the (fake) process. */
function start(name) {
  const listeners = new Map();
  const removed = [];
  const stopped = [];
  const exits = [];
  launcher.setSpawn(() => { const c = new EventEmitter(); c.pid = 4242; c.stdin = { destroyed: false, write() {}, end() { this.destroyed = true; } }; return c; });
  sup.setLiveReader(() => []);
  const cwd = path.join(SANDBOX, 'work', name);
  fs.mkdirSync(cwd, { recursive: true });
  const handle = sup.main([name, cwd, '-', '-', 'claude'], {
    watchHost: () => ({ stop() {} }),
    exitLater: (ms) => { exits.push(ms); },
    hostAlive: () => true,
    agentBrowser: () => 'b.json',
    agentPermission: () => 'p.json',
    agentChat: null,   // kosmos#10589: no chat step here
    presence: () => ({ stop() { stopped.push(name); } }),
    onProcess: (ev, fn) => { assert.ok(!listeners.has(ev), 'registered ' + ev + ' twice'); listeners.set(ev, fn); },
    offProcess: (ev, fn) => { if (listeners.get(ev) === fn) { listeners.delete(ev); removed.push(ev); } },
  });
  const logText = () => { try { return fs.readFileSync(supLog.logger(name).file, 'utf8'); } catch { return ''; } };
  const done = () => { launcher.setSpawn(null); sup.setLiveReader(null); };
  return { handle, listeners, removed, stopped, exits, logText, done };
}

test('#9705: main() listens for SIGINT, SIGTERM, SIGHUP, SIGBREAK and exit', () => {
  const s = start('sigs');
  try {
    assert.deepEqual([...s.listeners.keys()].sort(), ['SIGBREAK', 'SIGHUP', 'SIGINT', 'SIGTERM', 'exit']);
  } finally { s.handle.stop(); s.done(); }
});

for (const sig of ['SIGHUP', 'SIGBREAK', 'SIGTERM', 'SIGINT']) {
  test('#9705: ' + sig + ' writes its line to the persisted log at once, then stops the agent', () => {
    const name = 'sig-' + sig.toLowerCase();
    const s = start(name);
    try {
      const fn = s.listeners.get(sig);
      assert.equal(typeof fn, 'function', 'main() does not listen for ' + sig);
      fn();
      // Read straight after the handler returns: the line is on disk already (no await, no tick in between).
      assert.match(s.logText(), new RegExp(' ' + name + ' signal -- it was sent ' + sig + ', so its agent is being stopped\\n'));
      assert.deepEqual(s.stopped, [name], 'the signal did not stop the supervisor');
      assert.deepEqual([...s.listeners.keys()].sort(), ['SIGBREAK', 'SIGHUP', 'SIGINT', 'SIGTERM'],
        'after a stop the signal listeners must stay (a second signal would otherwise end the process at once) and exit must go');
      // a second signal while stopping is said, and asks for the same stop again without throwing
      assert.equal(s.exits.length, 1, 'the first signal did not set the exit backstop');
      assert.ok(s.exits[0] > 0, 'the exit backstop has no grace');
      s.listeners.get('SIGBREAK')();
      assert.match(s.logText(), new RegExp(' ' + name + ' signal -- it was sent SIGBREAK again while stopping\\n'));
      assert.equal(s.exits.length, 1, 'a second signal set a second exit backstop');
    } finally { try { s.handle.stop(); } catch { /* already stopped */ } s.done(); }   // a red run must not leave a supervisor holding the test open
  });
}

test('#9705: an exit no stop path saw is said with its code', () => {
  const s = start('drained');
  try {
    s.listeners.get('exit')(0);
    assert.match(s.logText(), / drained supervisor-exiting -- code 0\n/);
  } finally { s.handle.stop(); s.done(); }
});

test('#9705: a stop takes the exit line off (its own path said why) and keeps the signal listeners', () => {
  const s = start('clean');
  s.handle.stop();
  s.done();
  assert.deepEqual(s.removed, ['exit']);
  assert.deepEqual([...s.listeners.keys()].sort(), ['SIGBREAK', 'SIGHUP', 'SIGINT', 'SIGTERM']);
  assert.doesNotMatch(s.logText(), /signal --|supervisor-exiting/);
});

test('#9705: by default main() listens on the real process, and its stop takes only the exit listener back off', () => {
  const evs = ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK', 'exit'];
  const count = () => evs.map((e) => process.listenerCount(e));
  const before = count();
  const had = new Map(evs.map((e) => [e, process.listeners(e).slice()]));
  launcher.setSpawn(() => { const c = new EventEmitter(); c.pid = 4243; c.stdin = { destroyed: false, write() {}, end() { this.destroyed = true; } }; return c; });
  sup.setLiveReader(() => []);
  const cwd = path.join(SANDBOX, 'work', 'real');
  fs.mkdirSync(cwd, { recursive: true });
  const handle = sup.main(['real', cwd, '-', '-', 'claude'], {
    watchHost: () => ({ stop() {} }), exitLater: () => {}, hostAlive: () => true,
    agentBrowser: () => 'b.json', agentPermission: () => 'p.json', agentChat: null, presence: () => ({ stop() {} }),
  });
  try {
    assert.deepEqual(count(), before.map((n) => n + 1), 'main() did not add one listener per signal and one for exit');
  } finally { handle.stop(); launcher.setSpawn(null); sup.setLiveReader(null); }
  try {
    assert.deepEqual(count(), before.map((n, i) => n + (evs[i] === 'exit' ? 0 : 1)), 'after its stop the signal listeners stay and exit goes');
  } finally {
    // the test process keeps none of them: a runner's timeout SIGTERM must still end it
    for (const e of evs) for (const l of process.listeners(e)) if (!had.get(e).includes(l)) process.removeListener(e, l);
  }
});
