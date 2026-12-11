'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#10819: once an agent's session is gone, its supervisor's questions about that session's windows must get no answer,
   not another agent's. Every such question in the script is asked of a real tmux (a private server). The same for the board's
   reads of a pane in engine/status.js. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { killServerAt } = require('./test-support/tmux-kill');

const TMUX = ['/opt/homebrew/bin/tmux', '/usr/local/bin/tmux', '/usr/bin/tmux'].find((p) => fs.existsSync(p));
const SRC = fs.readFileSync(path.join(__dirname, 'bin', 'agent-supervisor.sh'), 'utf8');

test('the supervisor never takes another session\'s windows for its own', { skip: !TMUX ? 'no tmux here' : false }, () => {
  const dir = fs.mkdtempSync(path.join(fs.realpathSync(process.platform === 'darwin' ? '/tmp' : os.tmpdir()), 'kxp-'));
  const sock = path.join(dir, 's');
  const env = { ...process.env };
  delete env.TMUX;
  const t = (...a) => spawnSync(TMUX, ['-S', sock, '-f', '/dev/null', ...a], { encoding: 'utf8', env });
  try {
    assert.equal(t('new-session', '-d', '-s', 'samantha', 'sleep 120').status, 0);
    assert.equal(t('new-session', '-d', '-s', 'bob', '-n', 'eve', 'sleep 120').status, 0);
    const prefix = /^TARGET="([^"]*)\$SESSION"$/m.exec(SRC);
    assert.ok(prefix, 'TARGET is no longer set as this test reads it');
    const asked = [...SRC.matchAll(/list-panes (?:-s )?-t "([^"]*)"/g)].map((m) => m[1]);
    assert.ok(asked.length >= 6 && asked.every((a) => a.startsWith('$TARGET')), 'CONTROL: the questions were found: ' + asked);
    const ask = (form, name) => t('list-panes', '-s', '-t', form.replace('$TARGET', prefix[1] + name), '-F', '#{session_name}');
    for (const form of new Set(asked)) {
      for (const gone of ['sam', 'eve']) assert.notEqual(ask(form, gone).status, 0, `${form} for ${gone} answered: ${ask(form, gone).stdout}`);
      assert.equal(ask(form, 'samantha').stdout.trim(), 'samantha', 'its own session must answer');
    }
    assert.equal(ask('$TARGET', 'sam').stdout.trim(), 'samantha', 'CONTROL: without the colon tmux answers for another one');
  } finally {
    try { killServerAt(TMUX, sock, { env, stdio: 'ignore' }); } catch { /* none there */ }
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('the board never reads another session\'s screen or process for one that is gone', { skip: !TMUX ? 'no tmux here' : false }, async () => {
  const src = fs.readFileSync(path.join(__dirname, 'engine', 'status.js'), 'utf8');
  const reads = [...src.matchAll(/\['(?:capture-pane|display-message)'[^\]\n]*'-t', ([^,\]]+)/g)].map((m) => m[1]);
  assert.ok(reads.length >= 10, 'CONTROL: the reads were found: ' + reads.length);
  assert.deepEqual(reads.filter((r) => !r.startsWith('exactTarget(target')), []);
  const dir = fs.mkdtempSync(path.join(fs.realpathSync(process.platform === 'darwin' ? '/tmp' : os.tmpdir()), 'kxp-'));
  const sock = path.join(dir, 's');
  const bin = path.join(dir, 'tmux');
  fs.writeFileSync(bin, `#!/bin/sh\nunset TMUX\nexec '${TMUX}' -S '${sock}' -f /dev/null "$@"\n`, { mode: 0o755 });
  const was = process.env.AGENT_WORKFORCE_TMUX_BIN;
  process.env.AGENT_WORKFORCE_TMUX_BIN = bin;
  try {
    const t = (...a) => spawnSync(bin, a, { encoding: 'utf8' });
    assert.equal(t('new-session', '-d', '-s', 'samantha', 'echo hers; sleep 120').status, 0);
    const pid = t('display-message', '-p', '-t', 'sam:0.0', '#{pane_pid}').stdout.trim();
    assert.match(pid, /^\d+$/, 'CONTROL: without the = tmux answers with samantha');
    const status = require('./engine/status');
    for (let i = 0; i < 50 && !/hers/.test(status.captureAnsi('samantha:0.0') || ''); i += 1) await new Promise((r) => setTimeout(r, 50));
    assert.match(status.captureAnsi('samantha:0.0'), /hers/);
    assert.deepEqual([status.panePid('samantha:0.0'), status.panePid('=samantha:0.0'), await status.panePidAsync('samantha:0.0')], [pid, pid, pid]);
    assert.deepEqual([status.panePid('sam:0.0'), await status.panePidAsync('sam:0.0')], ['', '']);
    assert.ok(!/hers/.test(status.captureAnsi('sam:0.0') || ''));
    assert.ok(!/hers/.test(await status.captureAnsiAsync('sam:0.0') || ''));
  } finally {
    if (was === undefined) delete process.env.AGENT_WORKFORCE_TMUX_BIN; else process.env.AGENT_WORKFORCE_TMUX_BIN = was;
    try { killServerAt(TMUX, sock, { stdio: 'ignore' }); } catch { /* none there */ }
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
