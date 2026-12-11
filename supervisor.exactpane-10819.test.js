'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#10819: once an agent's session is gone, its supervisor's questions about that session's windows must get no answer,
   not another agent's. Every such question in the script is asked of a real tmux (a private server). */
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
