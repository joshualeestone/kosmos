'use strict';
require('../test-support/tmpscope'); // required first in every suite file (#9104)
/* kosmos#8048: status.paneAccountRead, the account a pane's Claude is on, read from real processes. The pane's own
   process is a launcher (a stand-in node process), and the agent is its CHILD, as a person's launcher leaves it; a
   fake tmux names the launcher as the pane. Nothing here reads the operator's own fleet. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const skip = require('../test-support/skip-on-win32').skipOnWin32('it reads real processes with ps, and Windows has no pane');
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'paneacct-8048-'));
const PID_FILE = path.join(DIR, 'panepid');
const TMUX = path.join(DIR, 'tmux');
fs.writeFileSync(TMUX, '#!/bin/sh\n[ "$1" = display-message ] || exit 0\n[ -f "$PANE_PID_FILE" ] || exit 1\ncat "$PANE_PID_FILE"\n');
fs.chmodSync(TMUX, 0o755);
const kids = [];
test.after(() => { for (const k of kids) { try { process.kill(k.pid, 'SIGKILL'); } catch { /* gone */ } } fs.rmSync(DIR, { recursive: true, force: true }); });

/* A launcher whose one child runs as `argv0` with `env`; resolves { pane, agent } pids once the child is up. */
function launcher(argv0, env) {
  /* The child is node, not /bin/sleep: macOS will not show a system binary's environment to ps (measured), so the
     agent would read as "environment not shown" and every case would be null. */
  const src = `const c=require('child_process').spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{argv0:${JSON.stringify(argv0)},env:${JSON.stringify(env)},stdio:'ignore'});`
    + 'process.stdout.write(String(c.pid)+"\\n");setInterval(()=>{},1000);process.on("SIGTERM",()=>{c.kill("SIGKILL");process.exit(0);});';
  const p = spawn(process.execPath, ['-e', src], { stdio: ['ignore', 'pipe', 'ignore'] });
  kids.push(p);
  return new Promise((resolve, reject) => {
    let out = '';
    p.stdout.on('data', (b) => { out += b; const m = out.match(/^(\d+)\n/); if (m) { kids.push({ pid: Number(m[1]) }); resolve({ pane: p.pid, agent: Number(m[1]) }); } });
    p.on('exit', () => reject(new Error('launcher exited')));
  });
}
function asPane(pid) {
  process.env.AGENT_WORKFORCE_TMUX_BIN = TMUX;
  process.env.PANE_PID_FILE = PID_FILE;
  if (pid == null) fs.rmSync(PID_FILE, { force: true }); else fs.writeFileSync(PID_FILE, String(pid) + '\n');
}
const status = require('./status');
const PATH_ONLY = { PATH: '/usr/bin:/bin' };

test('the Claude under a launcher is found and its own account is read, not the pane\'s', { skip }, async () => {
  const acct = path.join(DIR, 'acct-f');
  const { pane, agent } = await launcher('/fake/bin/claude', { ...PATH_ONLY, CLAUDE_CONFIG_DIR: acct });
  asPane(pane);
  const got = await status.paneAccountRead('ada:0.0');
  assert.deepEqual(got, { pid: String(agent), ccd: acct });
  assert.notEqual(Number(got.pid), pane, 'the pane\'s own process was taken for the agent');
});

test('no CLAUDE_CONFIG_DIR is the default account (ccd undefined), not "none"', { skip }, async () => {
  const { pane, agent } = await launcher('/fake/bin/claude', PATH_ONLY);
  asPane(pane);
  assert.deepEqual(await status.paneAccountRead('ada:0.0'), { pid: String(agent), ccd: undefined });
});

test('an agent that is not Claude is read as on no Claude login', { skip }, async () => {
  const { pane } = await launcher('/fake/bin/codex', PATH_ONLY);
  asPane(pane);
  assert.deepEqual(await status.paneAccountRead('ada:0.0'), { none: true });
});

test('a failed look is null, never "none": no agent under the pane yet, a pane gone, tmux refusing', { skip }, async () => {
  const { pane } = await launcher('/bin/sleep', PATH_ONLY);
  asPane(pane);
  assert.equal(await status.paneAccountRead('ada:0.0'), null, 'nothing agent-shaped under the pane');
  const gone = spawn(process.execPath, ['-e', '0']);
  await new Promise((r) => gone.on('exit', r));
  asPane(gone.pid);
  assert.equal(await status.paneAccountRead('ada:0.0'), null, 'a pane whose process is gone');
  asPane(null);
  assert.equal(await status.paneAccountRead('ada:0.0'), null, 'tmux could not answer');
});

test('review 3: none only when another credential outranks the login; a login it cannot settle is null', { skip }, async () => {
  const k = await launcher('/fake/bin/claude', { ...PATH_ONLY, ANTHROPIC_API_KEY: 'sk-test-not-a-key' });
  asPane(k.pane);
  assert.deepEqual(await status.paneAccountRead('ada:0.0'), { none: true }, 'an agent on an API key');
  const e = await launcher('/fake/bin/claude', { ...PATH_ONLY, CLAUDE_CONFIG_DIR: '' });
  asPane(e.pane);
  assert.equal(await status.paneAccountRead('ada:0.0'), null, 'an empty CLAUDE_CONFIG_DIR settles nothing');
});

test('on Windows there is no pane to read: the agent is on no Claude login, as before this card', { skip: process.platform !== 'win32' && 'it is the Windows arm' }, async () => {
  assert.deepEqual(await status.paneAccountRead('ada:0.0'), { none: true });
});
