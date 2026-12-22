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

/* kosmos#11715: each fake process exits once its own parent is gone, so a run cut short (after() never runs) leaves
   nothing behind. On 12-22 a killed run left three launchers and their fake "claude" children for ten hours. */
/* The parent's pid is passed in, never read at start: a parent already gone by then would make ppid 1 from the outset. */
const AGENT_SRC = 'const q=Number(process.argv[1]);setInterval(()=>{if(process.ppid!==q)process.exit(0)},300);';
function launcherSrc(argv0, env) {
  /* The child is node, not /bin/sleep: macOS will not show a system binary's environment to ps (measured), so the
     agent would read as "environment not shown" and every case would be null. */
  return `const c=require('child_process').spawn(process.execPath,['-e',${JSON.stringify(AGENT_SRC)},String(process.pid)],{argv0:${JSON.stringify(argv0)},env:${JSON.stringify(env)},stdio:'ignore'});`
    + 'process.stdout.write(String(c.pid)+"\\n");const P=Number(process.argv[1]);'
    + 'setInterval(()=>{if(process.ppid!==P){try{c.kill("SIGKILL")}catch{}process.exit(0)}},300);'
    + 'process.on("SIGTERM",()=>{c.kill("SIGKILL");process.exit(0);});';
}
/* A launcher whose one child runs as `argv0` with `env`; resolves { pane, agent } pids once the child is up. */
function launcher(argv0, env) {
  const p = spawn(process.execPath, ['-e', launcherSrc(argv0, env), String(process.pid)], { stdio: ['ignore', 'pipe', 'ignore'] });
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

const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
async function waitGone(pids) {
  const deadline = Date.now() + 10000;
  while (pids.some(alive) && Date.now() < deadline) await new Promise((r) => setTimeout(r, 100));
}
/* Dead pids leave the cleanup list, so after() cannot SIGKILL a process that has since reused one. */
function forget(pids) {
  for (const pid of pids) { const i = kids.findIndex((k) => k.pid === pid); if (i >= 0 && !alive(pid)) kids.splice(i, 1); }
}

test('kosmos#11715: a run cut short leaves no fake process: killing the launcher\'s parent ends launcher and agent', { skip }, async () => {
  /* The middle process stands in for a test run that is killed (SIGKILL), so after() never runs for it. */
  const mid = `const p=require('child_process').spawn(process.execPath,['-e',${JSON.stringify(launcherSrc('/fake/bin/claude', PATH_ONLY))},String(process.pid)],{stdio:['ignore','pipe','ignore']});`
    + 'p.stdout.on("data",(b)=>process.stdout.write(String(p.pid)+" "+b));setInterval(()=>{},1000);';
  const m = spawn(process.execPath, ['-e', mid], { stdio: ['ignore', 'pipe', 'ignore'] });
  kids.push(m);
  const [launcherPid, agentPid] = await new Promise((resolve, reject) => {
    let out = '';
    m.stdout.on('data', (b) => { out += b; const g = out.match(/^(\d+) (\d+)\n/); if (g) resolve([Number(g[1]), Number(g[2])]); });
    m.on('exit', () => reject(new Error('middle process exited early')));
  });
  kids.push({ pid: launcherPid }, { pid: agentPid });
  assert.ok(alive(launcherPid) && alive(agentPid), 'control: both are running before the parent is killed');
  const reaped = new Promise((r) => m.on('exit', r));
  m.kill('SIGKILL');
  await reaped;
  await waitGone([launcherPid, agentPid]);
  forget([m.pid, launcherPid, agentPid]);
  assert.equal(alive(launcherPid), false, 'the launcher outlived its killed parent');
  assert.equal(alive(agentPid), false, 'the fake agent outlived its killed launcher');
});

test('kosmos#11715: a launcher killed outright leaves no fake agent: the agent watches its own parent', { skip }, async () => {
  const { pane, agent } = await launcher('/fake/bin/claude', PATH_ONLY);
  assert.ok(alive(pane) && alive(agent), 'control: both are running before the launcher is killed');
  const reaped = new Promise((r) => kids.find((k) => k.pid === pane).on('exit', r));
  process.kill(pane, 'SIGKILL');
  await reaped;
  await waitGone([agent]);
  forget([pane, agent]);
  assert.equal(alive(agent), false, 'the fake agent outlived its killed launcher');
});
