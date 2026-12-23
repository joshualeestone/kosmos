'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#8988: a Mac Claude agent's death is recorded, so its card can say "Restarted at <time>: <why>".
 *
 * Runs the SHIPPED bin/agent-supervisor.sh against a REAL tmux, on a private socket inside this test's own folder (never
 * the person's server: a two-line wrapper adds `-S <socket> -f /dev/null`), with a fake runner that exits when told.
 *
 *   CRASH     the runner exits 7: the pane-died hook writes "<epoch> status 7" and closes the pane, which ends the
 *             session (it has no other pane), the supervisor exits as it does today, and after the relaunch engine/macrestart.js reads "exit code 7".
 *   STOP      a deliberate kill-session records nothing (the death file is unchanged).
 *   SIGNAL    the runner is ended by SIGTERM: "signal term", read as "(signal SIGTERM)".
 *   SPLIT     a pane a person split off ending neither ends the agent nor is recorded.
 *   LIVE      the agent dies with its hook intact while a split pane is live and active: its own exit is recorded, and
 *             the supervisor ends what the split leaves.
 *   MODE      after a crash, a client attaching to another session finds its pane in no mode (a failed hook command
 *             would open over it, and a pane in view-mode hears no Enter). Its control hook does exactly that.
 *   RACE      the same, with the pane closed by someone else while its hook is still running.
 *   SPACE     a data folder with a space in it, as the default one has.
 *   HASH      a data folder with a # in it gets no hook (run-shell reads # as a format): nothing is kept or recorded.
 *   NOLANG    a launch without a UTF-8 locale cannot read the session's id: it says so, records nothing, keeps nothing.
 *   GROUP     a session a person grouped with the agent's is not left holding its dead pane.
 *   WAIT      the hook is gone (unset by the test): the supervisor's own wait loop finds the dead pane, records it
 *             and ends the session.
 *   STARTUP   a session of ours whose pane is dead (kept by remain-on-exit, no hook) is not adopted as alive: a launch
 *             records it and replaces it with a live one.
 *   ADOPT     an adopted session of ours (no armed pane) whose pane dies kept is ended, not watched forever.
 *   RETURN    the supervisor is gone and the agent's kept pane is dead beside a live pane a person split off: the next
 *             launch reads the agent's own pane as dead, records it, and starts a fresh agent.
 *   Every supervisor's stderr is kept and must carry no "command not found".
 *
 *   node --test supervisor.macrestart-8988.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { killServerAt } = require('./test-support/tmux-kill');
const SKIP_POSIX_SHELL = require('./test-support/skip-on-win32').skipOnWin32('it runs the supervisor (bin/agent-supervisor.sh) and a real tmux through /bin/bash');

const REPO = __dirname;
const SHIPPED = process.env.SUPERVISOR_UNDER_TEST || path.join(REPO, 'bin', 'agent-supervisor.sh');
const REAL_TMUX = (() => {
  for (const p of ['/opt/homebrew/bin/tmux', '/usr/local/bin/tmux', '/usr/bin/tmux']) if (fs.existsSync(p)) return p;
  const r = spawnSync('/bin/sh', ['-c', 'command -v tmux'], { encoding: 'utf8' });
  return r.status === 0 && r.stdout.trim() ? r.stdout.trim() : null;
})();
const SKIP = SKIP_POSIX_SHELL || (REAL_TMUX ? false : 'no tmux on this machine');
const NAME = 'macrestart8988';

function fixture(tag = '', { lang = 'en_US.UTF-8' } = {}) {
  /* A short root: a tmux socket path must fit in sun_path (104 bytes on macOS). */
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'mr-' + tag)));
  for (const dir of ['bin', 'data', 'work', 'shim', 'home', 'ctl']) fs.mkdirSync(path.join(root, dir), { recursive: true });
  fs.symlinkSync(SHIPPED, path.join(root, 'bin', 'agent-supervisor.sh'));
  fs.symlinkSync(path.join(REPO, 'engine'), path.join(root, 'engine'));
  const sock = path.join(root, 's');   // also where a MODE client attaches
  const tmux = path.join(root, 'tmux.sh');
  fs.writeFileSync(tmux, `#!/bin/bash\nexec ${JSON.stringify(REAL_TMUX)} -S ${JSON.stringify(sock)} -f /dev/null "$@"\n`, { mode: 0o755 });
  const ctl = path.join(root, 'ctl');
  /* The runner waits for ctl/go, then does what ctl/how says: "exit N" or "term". */
  const runner = path.join(root, 'runner.sh');
  fs.writeFileSync(runner, [
    '#!/bin/bash',
    '[ "${1:-}" = --version ] && { echo "2.1.282 (Claude Code)"; exit 0; }',
    `while [ ! -f ${JSON.stringify(path.join(ctl, 'go'))} ]; do /bin/sleep 0.05; done`,
    `rm -f ${JSON.stringify(path.join(ctl, 'go'))}`,
    `how="$(cat ${JSON.stringify(path.join(ctl, 'how'))} 2>/dev/null)"`,
    'case "$how" in term) kill -TERM $$; /bin/sleep 5 ;; exit*) exit "${how#exit }" ;; *) exit 0 ;; esac',
  ].join('\n') + '\n', { mode: 0o755 });
  fs.writeFileSync(path.join(root, 'shim', 'sleep'), '#!/bin/bash\n/bin/sleep 0.1\n', { mode: 0o755 });
  const env = {
    PATH: path.join(root, 'shim') + ':' + process.env.PATH,
    HOME: path.join(root, 'home'),
    TMUX_TMPDIR: root,
    AGENT_WORKFORCE_HOME: root,
    AGENT_WORKFORCE_DATA: path.join(root, 'data'),
    AGENT_WORKFORCE_CLAUDE_CONFIG: path.join(root, 'home', '.claude.json'),
    CLAUDE_CONFIG_DIR: path.join(root, 'home', '.claude'),
    KOSMOS_AGENT_BROWSER: 'off',
    /* As every agent's plist sets it (engine/create.js). Without a UTF-8 locale tmux prints a tab in -F output as "_",
       so the supervisor's session_id_exact finds no session and the hook is never set. */
    ...(lang ? { LANG: lang } : {}),
  };
  const args = [path.join(root, 'bin', 'agent-supervisor.sh'), NAME, path.join(root, 'work'), runner, tmux, '', '', 'claude'];
  const kids = [];
  let err = '';
  const start = () => {
    const c = spawn('/bin/bash', args, { env, stdio: ['ignore', 'ignore', 'pipe'] });
    c.stderr.on('data', (d) => { err += d; });
    kids.push(c);
    return c;
  };
  const noisy = () => /command not found|syntax error|unbound variable/i.test(err) ? err : '';
  /* Bounded: a supervisor left watching a dead pane would otherwise hang this file instead of failing it. */
  const ends = (child, ms = 20000) => new Promise((resolve, reject) => {
    if (child.exitCode !== null || child.signalCode !== null) return resolve({ code: child.exitCode });
    const t = setTimeout(() => reject(new Error('the supervisor did not exit within ' + ms + ' ms (is it watching a dead pane?)')), ms);
    child.on('exit', (code) => { clearTimeout(t); resolve({ code }); });
  });
  const tx = (...a) => spawnSync(tmux, a, { encoding: 'utf8', env });
  const alive = () => tx('has-session', '-t', '=' + NAME).status === 0;
  const paneDead = () => (tx('list-panes', '-s', '-t', '=' + NAME, '-F', '#{pane_dead}').stdout || '').trim();
  const until = async (fn, what) => {
    for (let i = 0; i < 400; i++) { if (fn()) return; await new Promise((r) => setTimeout(r, 50)); }
    assert.fail('timed out waiting for ' + what);
  };
  /* The supervisor sets its hook just after the session exists; an arm that ends the runner first would race it. */
  /* The hook is on the agent's own pane (its id is the session's @kosmos_agent_pane). */
  const agentPane = () => (tx('show-options', '-t', NAME, '-v', '@kosmos_agent_pane').stdout || '').trim();
  const hooked = () => { const p = agentPane(); return /^%\d+$/.test(p) && /pane-died/.test(tx('show-hooks', '-p', '-t', p).stdout || ''); };
  const diedPath = path.join(root, 'data', 'Kosmos', 'runs', NAME + '.died');
  const died = () => (fs.existsSync(diedPath) ? fs.readFileSync(diedPath, 'utf8') : null);
  const tell = (how) => { fs.writeFileSync(path.join(ctl, 'how'), how); fs.writeFileSync(path.join(ctl, 'go'), ''); };
  /* engine/macrestart.js in a child with this data root, so this file never fixes store.ROOT on the real store. */
  const card = () => {
    const r = spawnSync(process.execPath, ['-e', `process.stdout.write(JSON.stringify(require(${JSON.stringify(path.join(REPO, 'engine', 'macrestart.js'))}).restartedFor(${JSON.stringify(NAME)})))`],
      { encoding: 'utf8', env: { ...process.env, AGENT_WORKFORCE_DATA: env.AGENT_WORKFORCE_DATA } });
    assert.equal(r.status, 0, r.stderr);
    return JSON.parse(r.stdout);
  };
  const cleanup = () => {
    for (const c of kids) if (c.exitCode === null && c.signalCode === null) c.kill('SIGKILL');   // first: a supervisor not yet at its new-session could start a server afterwards
    try { killServerAt(REAL_TMUX, sock, { env, stdio: 'ignore' }); } catch { /* no server, or already gone */ }
    try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* best effort */ }
  };
  const stderrText = () => err;
  return { root, tmux, sock, stderrText, start, ends, tx, alive, paneDead, agentPane, hooked, until, died, tell, card, noisy, cleanup };
}

test('#8988 CRASH and STOP: an exit is recorded by the hook and read on the card after the relaunch; a stop records nothing', { skip: SKIP }, async () => {
  const f = fixture();
  try {
    const one = f.start();
    await f.until(f.alive, 'the first session');
    await f.until(f.hooked, 'its pane-died hook');
    assert.equal(f.died(), null, 'CONTROL: nothing recorded before any death');
    assert.equal(f.card(), null, 'CONTROL: no restart line before any death');
    f.tell('exit 7');
    await f.ends(one);
    assert.equal(f.alive(), false, 'the hook closed the pane, so the session ended and the supervisor exited as it does today');
    assert.match(String(f.died()), /^\d{9,11} status 7\n$/);
    const two = f.start();   // launchd's restart
    await f.until(f.alive, 'the relaunched session');
    await f.until(() => f.card() !== null, 'the restart line');
    assert.equal(f.card().why, 'Claude stopped unexpectedly (exit code 7).');
    const before = f.died();
    f.tx('kill-session', '-t', '=' + NAME);   // a deliberate stop
    await f.ends(two);
    assert.equal(f.died(), before, 'a stop is not a death: nothing new recorded');
    assert.equal(f.noisy(), '', 'the supervisor printed a shell error');
  } finally { f.cleanup(); }
});

test('#8988 SIGNAL: a process ended by a signal is recorded by name', { skip: SKIP }, async () => {
  const f = fixture();
  try {
    const one = f.start();
    await f.until(f.alive, 'the session');
    await f.until(f.hooked, 'its pane-died hook');
    f.tell('term');
    await f.ends(one);
    assert.match(String(f.died()), /^\d{9,11} signal (term|15)\n$/i);
    assert.equal(f.noisy(), '', 'the supervisor printed a shell error');
  } finally { f.cleanup(); }
});

test('#8988 WAIT: with the hook gone, the supervisor itself records a dead pane and ends the session', { skip: SKIP }, async () => {
  const f = fixture();
  try {
    const one = f.start();
    /* The hook is set just after the session exists: wait for it, or the unset can land first and the hook fires. */
    await f.until(f.hooked, 'the supervisor to set its pane-died hook');
    const unset = f.tx('set-hook', '-u', '-p', '-t', f.agentPane(), 'pane-died');
    assert.equal(unset.status, 0, unset.stderr);
    assert.equal(f.hooked(), false, 'the hook is gone, so only the supervisor can record this death');
    f.tell('exit 3');
    await f.ends(one);
    assert.equal(f.alive(), false, 'a dead pane never holds the agent stopped');
    assert.match(String(f.died()), /^\d{9,11} status 3\n$/);
    assert.equal(f.noisy(), '', 'the supervisor printed a shell error');
  } finally { f.cleanup(); }
});

test('#8988 SPLIT: a pane a person splits off the agent\'s window ending neither ends the agent nor is recorded', { skip: SKIP }, async () => {
  const f = fixture();
  try {
    const one = f.start();
    await f.until(f.alive, 'the session');
    await f.until(f.hooked, 'its pane-died hook');
    const split = f.tx('split-window', '-t', f.agentPane(), '/bin/sleep 0.3; exit 3');
    assert.equal(split.status, 0, split.stderr);
    await f.until(() => (f.tx('list-panes', '-s', '-t', '=' + NAME, '-F', '#{pane_id}').stdout || '').trim().split('\n').length === 1, 'the split pane to end and go');
    await new Promise((r) => setTimeout(r, 500));   // the supervisor's wait loop turns every 0.1 s here
    assert.equal(f.alive(), true, 'the agent is still running');
    assert.equal(f.died(), null, 'nothing recorded for a pane that was not the agent');
    f.tell('exit 7');   // CONTROL: the agent's own death is still recorded
    await f.ends(one);
    assert.match(String(f.died()), /^\d{9,11} status 7\n$/);
    assert.equal(f.noisy(), '', 'the supervisor printed a shell error');
  } finally { f.cleanup(); }
});

test('#8988 STARTUP: a dead session of ours is recorded and replaced, never adopted as alive', { skip: SKIP }, async () => {
  const f = fixture();
  try {
    const made = f.tx('new-session', '-d', '-s', NAME, '/bin/sleep 0.4; exit 9');
    assert.equal(made.status, 0, made.stderr);
    f.tx('set-option', '-w', '-t', '=' + NAME + ':', 'remain-on-exit', 'on');
    const mark = f.tx('set-option', '-t', NAME, '@kosmos_agent', NAME);   // ours, as the supervisor marks it (and reads it, by plain name)
    assert.equal(mark.status, 0, mark.stderr);
    await f.until(() => f.paneDead() === '1', 'the planted pane to die');
    const one = f.start();
    await f.until(() => f.paneDead() === '0', 'a live replacement');
    assert.match(String(f.died()), /^\d{9,11} status 9\n$/);
    f.tell('exit 0');
    await f.ends(one);
    assert.equal(f.noisy(), '', 'the supervisor printed a shell error');
  } finally { f.cleanup(); }
});

test('#8988 ADOPT: an adopted session of ours with no armed pane, whose every pane dies kept, is ended by the wait loop', { skip: SKIP }, async () => {
  const f = fixture();
  try {
    /* An older launch, or a runner this does not arm: a session of ours kept by a person's own remain-on-exit. */
    /* A process the startup allowlist reads as an agent (node), alive long enough to be adopted. */
    const node = `${JSON.stringify(process.execPath)} -e "setTimeout(() => process.exit(9), 1500)"`;
    assert.equal(f.tx('new-session', '-d', '-s', NAME, node).status, 0);
    f.tx('set-option', '-w', '-t', '=' + NAME + ':', 'remain-on-exit', 'on');
    const mark = f.tx('set-option', '-t', NAME, '@kosmos_agent', NAME);
    assert.equal(mark.status, 0, mark.stderr);
    const one = f.start();   // it adopts the live session
    await f.until(() => f.paneDead() === '1', 'the pane to die, kept');
    await f.ends(one);
    assert.equal(f.alive(), false, 'a kept dead session is ended, not watched forever');
    assert.equal(f.noisy(), '', 'the supervisor printed a shell error');
  } finally { f.cleanup(); }
});

test('#8988 RETURN: a dead agent pane beside a live split pane is recorded and replaced by the next launch', { skip: SKIP }, async () => {
  const f = fixture();
  try {
    const one = f.start();
    await f.until(f.alive, 'the session');
    await f.until(f.hooked, 'its pane-died hook');
    const split = f.tx('split-window', '-t', f.agentPane(), '/bin/sleep 60');
    assert.equal(split.status, 0, split.stderr);
    assert.equal(f.tx('set-hook', '-u', '-p', '-t', f.agentPane(), 'pane-died').status, 0);
    const pane = f.agentPane();
    one.kill('SIGKILL');   // the supervisor is gone (a killed job), so nothing is watching
    await f.ends(one);
    f.tell('exit 5');
    await f.until(() => (f.tx('list-panes', '-s', '-t', '=' + NAME, '-F', '#{pane_id} #{pane_dead}').stdout || '').includes(pane + ' 1'), 'the agent pane to die, kept');
    assert.equal(f.died(), null, 'CONTROL: nothing has recorded it yet');
    const two = f.start();
    /* Pane ids restart with a fresh server, so the id cannot tell the new pane from the old: the record can. */
    await f.until(() => f.died() !== null && f.hooked() && f.paneDead() === '0', 'a fresh agent');
    assert.match(String(f.died()), /^\d{9,11} status 5\n$/, 'the agent pane\'s exit, not the split pane\'s');
    f.tell('exit 0');
    await f.ends(two);
    assert.equal(f.noisy(), '', 'the supervisor printed a shell error');
  } finally { f.cleanup(); }
});

test('#8988 GROUP: a session a person grouped with the agent\'s does not keep the dead pane', { skip: SKIP }, async () => {
  const f = fixture();
  try {
    const one = f.start();
    await f.until(f.alive, 'the session');
    await f.until(f.hooked, 'its pane-died hook');
    assert.equal(f.tx('new-session', '-d', '-s', 'viewer', '-t', '=' + NAME).status, 0);
    f.tell('exit 6');
    await f.ends(one);
    assert.match(String(f.died()), /^\d{9,11} status 6\n$/);
    const left = (f.tx('list-panes', '-a', '-F', '#{session_name} #{pane_dead}').stdout || '').split('\n').filter((l) => / 1$/.test(l));
    assert.deepEqual(left, [], 'no dead pane is left in the grouped session');
    assert.equal(f.noisy(), '', 'the supervisor printed a shell error');
  } finally { f.cleanup(); }
});

test('#8988 HASH: a data folder with a # in it gets no hook, so nothing is kept dead or recorded', { skip: SKIP }, async () => {
  const f = fixture('#');
  try {
    const one = f.start();
    await f.until(f.alive, 'the session');
    await f.until(() => f.tx('show-options', '-t', NAME, '-v', '@kosmos_runner').stdout.trim() === 'claude', 'the launch to be past arming');
    assert.equal(f.agentPane(), '', 'no pane id was recorded: the hook was never armed');
    f.tell('exit 4');
    await f.ends(one);
    assert.equal(f.alive(), false, 'the session ended as it does today');
    assert.equal(f.died(), null, 'nothing recorded, nothing kept');
    assert.equal(f.noisy(), '', 'the supervisor printed a shell error');
  } finally { f.cleanup(); }
});

test('#8988 NOLANG: a launch that cannot read the session\'s id says so, and arms nothing', { skip: SKIP }, async () => {
  const f = fixture('', { lang: '' });
  try {
    const one = f.start();
    await f.until(f.alive, 'the session');
    await f.until(() => /how it stops will not be recorded/.test(f.stderrText()), 'the line that says so');
    assert.equal(f.agentPane(), '', 'no pane was armed');
    f.tell('exit 4');
    await f.ends(one);
    assert.equal(f.died(), null, 'nothing recorded, nothing kept');
    assert.equal(f.noisy(), '', 'the supervisor printed a shell error');
  } finally { f.cleanup(); }
});

test('#8988 LIVE: the agent dies with its hook intact and a live, active split pane', { skip: SKIP }, async () => {
  const f = fixture();
  try {
    const one = f.start();
    await f.until(f.alive, 'the session');
    await f.until(f.hooked, 'its pane-died hook');
    assert.equal(f.tx('split-window', '-t', f.agentPane(), '/bin/sleep 60; exit 2').status, 0);   // the split is now the active pane
    f.tell('exit 7');
    await f.ends(one);
    assert.match(String(f.died()), /^\d{9,11} status 7\n$/, 'the agent\'s exit, not the active pane\'s');
    assert.equal(f.alive(), false, 'the supervisor ended what was left');
    assert.equal(f.noisy(), '', 'the supervisor printed a shell error');
  } finally { f.cleanup(); }
});

/* A client attached to a session through a pty (script(1), macOS's argument order), and the mode its pane is in. With
   `untilInMode`, the read waits up to 10 s for the pane to enter a mode (the CONTROL, which expects one, kosmos#11013);
   without it, the read is made 800 ms after the attach, because an arm that expects no mode has no signal to wait on. */
async function modeOfAttached(f, session, untilInMode = false) {
  /* A real pipe for stdin, held open: node's own stdio is a socket, which script(1) refuses, and a closed one ends the
     client at once. Its own process group, so the whole pipeline ends with it. */
  const clientEnv = { ...process.env, TERM: 'xterm-256color' };
  for (const k of ['TMUX', 'TMUX_PANE']) delete clientEnv[k];   // a runner inside tmux would be refused ("nested with care")
  const client = spawn('/bin/bash', ['-c', '/bin/sleep 60 | /usr/bin/script -q /dev/null "$1" attach-session -t "$2" >/dev/null 2>&1', 'x', f.tmux, session],
    { stdio: 'ignore', detached: true, env: clientEnv });
  try {
    await f.until(() => (f.tx('list-clients', '-t', session, '-F', '#{client_name}').stdout || '').trim() !== '', 'a client to attach to ' + session);
    const mode = () => (f.tx('list-panes', '-t', session, '-F', '#{pane_in_mode} #{pane_mode}').stdout || '').trim();
    if (untilInMode) {
      for (let i = 0; i < 200 && !/^1/.test(mode()); i++) await new Promise((r) => setTimeout(r, 50));
      return mode();
    }
    await new Promise((r) => setTimeout(r, 800));   // the queued error, if any, is shown on attach
    return mode();
  } finally { try { process.kill(-client.pid, 'SIGKILL'); } catch { /* already gone */ } }
}
const SKIP_MODE = SKIP || (process.platform !== 'darwin' && 'script(1) takes different arguments here');
const fresh = (f, name) => assert.equal(f.tx('new-session', '-d', '-s', name, '/bin/sleep 120').status, 0);

/* kosmos#11796: on GitHub's macos-latest (CI with KOSMOS_CI_RUNNER off, or a fork's pull request) MODE's CONTROL arm
   reads no mode after a failing hook, so neither arm's '0' means anything there: MODE skips, and RACE, which has no
   control of its own and only reads that '0' through the same modeOfAttached, skips too. Unset (our own computers) or
   self-hosted (the fleet runners) runs both. */
const SKIP_MODE_CONTROL = SKIP_MODE || (process.env.RUNNER_ENVIRONMENT === 'github-hosted'
  && 'the CONTROL arm cannot see a failing hook command on a GitHub-hosted Mac (kosmos#11796)');
const SKIP_RACE_HOSTED = SKIP_MODE || (process.env.RUNNER_ENVIRONMENT === 'github-hosted'
  && 'the pane-mode read this test relies on shows nothing on a GitHub-hosted Mac, per #8988 MODE\'s CONTROL (kosmos#11796)');
test('#8988 MODE: a crash leaves no tmux error to open over another agent\'s pane', { skip: SKIP_MODE_CONTROL }, async () => {
  const f = fixture();
  try {
    const one = f.start();
    await f.until(f.alive, 'the session');
    await f.until(f.hooked, 'its pane-died hook');
    /* CONTROL first: a hook with a command that fails does open over the next pane someone attaches to. */
    fresh(f, 'control');
    /* kosmos#11013: the control pane dies when told, not on a timer. It used to run `sleep 0.3; exit 1`, and on a slow
       runner the 0.3 s could run out before the id, remain-on-exit and hook calls below: dead before its id was read
       (cp '', so the wait below could never pass), or before its hook was set (no error queued, so the CONTROL reads
       '0'). */
    const ctl = f.tx('new-session', '-d', '-s', 'ctl', "/bin/sh -c 'read -r _; exit 1'");
    assert.equal(ctl.status, 0, ctl.stderr);
    const cp = (f.tx('list-panes', '-t', 'ctl', '-F', '#{pane_id}').stdout || '').trim();
    assert.match(cp, /^%\d+$/, 'the control pane has an id');
    assert.equal(f.tx('set-option', '-p', '-t', cp, 'remain-on-exit', 'on').status, 0, 'remain-on-exit on the control pane');
    assert.equal(f.tx('set-hook', '-p', '-t', cp, 'pane-died', 'run-shell true ; kill-session -t nosuchsession').status, 0, 'the control hook');
    assert.equal(f.tx('send-keys', '-t', cp, 'Enter').status, 0, 'the control pane told to exit');
    await f.until(() => (f.tx('list-panes', '-a', '-F', '#{pane_id} #{pane_dead}').stdout || '').includes(cp + ' 1') || !(f.tx('list-panes', '-a', '-F', '#{pane_id}').stdout || '').includes(cp), 'the control pane to die');
    assert.match(await modeOfAttached(f, 'control', true), /^1/, 'CONTROL: the arm can see a failing hook command');
    fresh(f, 'keep');
    f.tell('exit 8');
    await f.ends(one);
    assert.equal(await modeOfAttached(f, 'keep'), '0', 'a pane a person attaches to is in no mode');
  } finally { f.cleanup(); }
});

test('#8988 RACE: the agent\'s pane is closed while its hook is still running', { skip: SKIP_RACE_HOSTED }, async () => {
  const f = fixture();
  let reader = null;
  try {
    const one = f.start();
    await f.until(f.alive, 'the session');
    await f.until(f.hooked, 'its pane-died hook');
    fresh(f, 'keep');
    /* The hook writes its record to a pipe nobody reads yet, so its run-shell waits mid-run with the pane dead. The
       supervisor is held still (it would end the pane at once, which is the other arms' case). */
    assert.equal(spawnSync('/usr/bin/mkfifo', [path.join(f.root, 'data', 'Kosmos', 'runs', NAME + '.died')]).status, 0);
    one.kill('SIGSTOP');
    f.tell('exit 8');
    await f.until(() => f.paneDead() === '1', 'the agent pane to die, kept');
    await new Promise((r) => setTimeout(r, 300));   // its hook is waiting on the pipe
    assert.equal(f.tx('kill-pane', '-t', f.agentPane()).status, 0, 'closed by someone else, mid-hook');
    reader = spawn('/bin/cat', [path.join(f.root, 'data', 'Kosmos', 'runs', NAME + '.died')], { stdio: 'ignore' });   // the hook goes on
    await new Promise((r) => setTimeout(r, 800));
    assert.equal(await modeOfAttached(f, 'keep'), '0', 'the hook left no error behind');
    one.kill('SIGCONT');
  } finally {
    if (reader) reader.kill('SIGKILL');
    f.cleanup();
  }
});

test('#8988 SPACE: a data folder with a space, as the default one has', { skip: SKIP }, async () => {
  const f = fixture(' sp ace ');
  try {
    const one = f.start();
    await f.until(f.alive, 'the session');
    await f.until(f.hooked, 'its pane-died hook');
    f.tell('exit 7');
    await f.ends(one);
    assert.match(String(f.died()), /^\d{9,11} status 7\n$/);
  } finally { f.cleanup(); }
});
