'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/* kosmos#10529: a board with no agents wrote tmux's "no server running" to its log every two seconds (43 MB in 13 days).
   execFileSync with no `stdio` also writes the child's stderr to the board's own stderr, which is the board's log; the
   board's polls asked tmux that way. Measured on a throwaway board with no agents and a tmux that answers as a real one
   does with no server: 23 such lines in 40 seconds, from permgrow's sweep (chat.tmux) and status's look (shDetail).

   Here the board's own code runs in a child process against that tmux, and the child's stderr is read. No real tmux is
   touched: AGENT_WORKFORCE_TMUX_BIN names a fake in this file's temp folder. */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { skipOnWin32 } = require('../test-support/skip-on-win32');
// kosmos#9689: the nightly windows-rest run on main read both arms red (the fake tmux never ran).
const NO_TMUX = skipOnWin32('it runs a fake tmux that is a shell script, by its shebang line, which Windows cannot do; and a Windows board finds no tmux when it asks (Kosmos neither ships nor uses tmux there), so tmux\'s "no server running" cannot reach its log');

const ENGINE = __dirname;
const NO_SERVER = 'no server running on /private/tmp/tmux-501/default';

/* A tmux with no server: it records each call and says what the real one says, on stderr, exiting 1. */
function fakeTmux() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tmuxquiet-'));
  const bin = path.join(dir, 'tmux');
  const calls = path.join(dir, 'calls.log');
  fs.writeFileSync(bin, `#!/bin/sh\necho "$*" >> "${calls}"\necho "${NO_SERVER}" >&2\nexit 1\n`, { mode: 0o755 });
  return { dir, bin, calls };
}

/* Runs `code` in a child with the board's engine and the fake tmux; returns its stderr, its answer and the calls made. */
function inChild(code) {
  const t = fakeTmux();
  const env = { PATH: process.env.PATH, HOME: t.dir, AGENT_WORKFORCE_TMUX_BIN: t.bin, AGENT_WORKFORCE_DATA: path.join(t.dir, 'data'),
    AGENT_WORKFORCE_WORKERS: path.join(t.dir, 'workers'), AGENT_WORKFORCE_LAUNCH: path.join(t.dir, 'launch'),
    AGENT_WORKFORCE_PROJECTS: path.join(t.dir, 'projects'), AGENT_WORKFORCE_CLAUDE_BIN: '/nonexistent/claude' };
  const r = spawnSync(process.execPath, ['-e', `const E=${JSON.stringify(ENGINE)};const out=(()=>{${code}})();process.stdout.write(JSON.stringify(out===undefined?null:out));`],
    { env, encoding: 'utf8', timeout: 60000 });
  const calls = fs.existsSync(t.calls) ? fs.readFileSync(t.calls, 'utf8').split('\n').filter(Boolean) : [];
  let answer = null;
  try { answer = JSON.parse(r.stdout); } catch { answer = r.stdout; }
  return { stderr: r.stderr || '', answer, calls, status: r.status };
}

test('the board\'s polls ask tmux with no server and write nothing of its answer to the board\'s log', { skip: NO_TMUX }, () => {
  const got = inChild(`
    const status = require(E + '/status'), permgrow = require(E + '/permgrow'), messages = require(E + '/messages');
    status.tmuxPanes();
    permgrow.sweepOnce({ roster: () => [], memory: permgrow.newMemory() });
    messages.paneSession('%1');
    messages.paneClaim('%1');
    require(E + '/sessionccd').globalClaudeDir();
    require(E + '/runningas')._sh(process.env.AGENT_WORKFORCE_TMUX_BIN, ['list-panes', '-a']);   // its own 'tmux' is the real one: never here
    return { said: status.tmuxSaidNoServer(require(E + '/chat').tmuxCall(['list-panes', '-a'])) };`);
  assert.equal(got.status, 0, got.stderr);
  // The premise: each poll really asked the fake tmux (a fix that stopped asking would pass the next line for nothing).
  // status's own look, beside the two list-panes calls below it (runningas, and the closing chat.tmuxCall).
  assert.ok(got.calls.filter((c) => c.startsWith('list-panes')).length >= 3, 'status never asked: ' + JSON.stringify(got.calls));
  assert.ok(got.calls.some((c) => c.startsWith('show-environment')), 'sessionccd never asked: ' + JSON.stringify(got.calls));
  assert.ok(got.calls.some((c) => c.startsWith('list-windows')), 'permgrow never asked: ' + JSON.stringify(got.calls));
  assert.ok(got.calls.filter((c) => c.startsWith('display-message')).length >= 2, 'messages never asked: ' + JSON.stringify(got.calls));
  assert.equal(got.stderr.includes('no server running'), false, 'tmux\'s answer reached the board\'s log:\n' + got.stderr);
  // What the callers read is unchanged: the answer still carries tmux's words, so "no server" is still recognised.
  assert.deepEqual(got.answer, { said: true });
});

test('control: the same tmux asked the old way does reach the log, so the check above can see it', { skip: NO_TMUX }, () => {
  const got = inChild(`
    try { require('node:child_process').execFileSync(process.env.AGENT_WORKFORCE_TMUX_BIN, ['list-panes', '-a'], { encoding: 'utf8', timeout: 5000 }); } catch {}
    return null;`);
  assert.equal(got.calls.length, 1);
  assert.ok(got.stderr.includes('no server running'), 'the instrument cannot see an echoed line: ' + JSON.stringify(got.stderr));
});
