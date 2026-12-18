'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#10841: the uninstall stops the agents Kosmos started, and the session it runs in LAST.
 *
 * Before: the ownership read was `show-options -t "=name"`, which tmux refuses ("no such session"), so it was always
 * empty and no session was ever stopped. Every agent kept running after Kosmos was removed.
 *
 * Every case runs the WHOLE shipped uninstall (install/setup.sh --uninstall) in a sandbox, against a REAL tmux on a
 * private socket in this test's own folder, named with -S and with TMUX unset. The sandbox's tmux is a wrapper that
 * REFUSES any call without -S, so a run that lost its socket fails here instead of reaching the person's server.
 *
 *   FROM TERMINAL   an owned session is stopped (by its job, and by the sweep with no job); a session whose name only
 *                   begins the same stays; a foreign one stays; a session with an agent's name but no mark stays and
 *                   is named at the end; the count is said.
 *   FROM INSIDE     an uninstall run inside an owned session finishes completely, then that session is stopped, last.
 *   SANDBOX         without the private socket a sandboxed uninstall asks tmux nothing and stops nothing.
 *
 *   node --test install.uninstall-stopagents-10841.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { killServerAt } = require('./test-support/tmux-kill');
const SKIP_POSIX_SHELL = require('./test-support/skip-on-win32').skipOnWin32('it runs the uninstall and a real tmux through /bin/bash');

const SETUP = process.env.SETUP_UNDER_TEST || path.join(__dirname, 'install', 'setup.sh');
const REAL_TMUX = (() => {
  for (const p of ['/opt/homebrew/bin/tmux', '/usr/local/bin/tmux', '/usr/bin/tmux']) if (fs.existsSync(p)) return p;
  const r = spawnSync('/bin/sh', ['-c', 'command -v tmux'], { encoding: 'utf8' });
  return r.status === 0 && r.stdout.trim() ? r.stdout.trim() : null;
})();
const SKIP = SKIP_POSIX_SHELL || (REAL_TMUX ? false : 'no tmux on this machine');
/* kosmos#10929: what a fixture session runs once it has nothing else to do. A hard kill (SIGKILL; tools/run-tests.sh
   sends one to a file that outlives its TERM) skips every t.after, so a session left running a cat kept its private
   server up with nothing to end it. HOLD checks every second and ends once this test process is gone; then its
   session closes, and tmux exits with its last session. TEST_ALIVE is the same check, for the loops that wait before
   the uninstall starts. Run under /bin/sh, never the person's own shell. THE HOLD PIN, below, holds every new-session
   here to HOLD. */
const TEST_ALIVE = `kill -0 ${process.pid} 2>/dev/null`;
const HOLD = `while ${TEST_ALIVE}; do sleep 1; done`;

/* A sandboxed install, the shape install.uninstall-litter-1547.test.js uses, with agent jobs for `jobs`. Its tmux is
   a wrapper: `guard` passes a call only when it names a socket (-S), `refuse` records any call and fails it. */
function sandbox(t, jobs, tmuxMode) {
  /* A short root: a tmux socket path must fit in sun_path (104 bytes on macOS). */
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'us-')));
  const sock = path.join(root, 's');
  const home = path.join(root, 'kh');
  const dataParent = path.join(root, 'data');
  const launch = path.join(root, 'launch');
  const tmp = path.join(root, 'tmp');
  const calls = path.join(root, 'tmux-calls');
  for (const d of [path.join(home, 'app'), path.join(home, 'tmux', 'bin'), path.join(dataParent, 'AgentWorkforce'), launch, tmp]) {
    fs.mkdirSync(d, { recursive: true });
  }
  /* failkill: as guard, but a stop of "stuck" fails and leaves it, and a stop of "vanish" ends it and still fails
     (a session that ended between the ownership read and the stop). */
  /* mismatch: a tmux the agents' server will not talk to (another tmux started it). */
  /* The uninstall stops by session id; these wrappers decide by the session's name, read from the real server. */
  const named = `n=''\ncase " $* " in *" kill-session "*) for a; do last=$a; done; n=$('${REAL_TMUX}' -S '${sock}' display-message -p -t "$last" '#{session_name}' 2>/dev/null) ;; esac\n`;
  /* flaky: the first stop of "flaky" fails and leaves it; a second would succeed. */
  const flag = path.join(root, 'flaky-once');
  const wrapper = tmuxMode === 'flaky'
    ? `#!/bin/sh\ncase " $* " in *" -S "*) ;; *) echo "$*" >> '${calls}'; exit 97 ;; esac\n`
      + named + `case "$n" in flaky) [ -e '${flag}' ] || { : > '${flag}'; exit 1; } ;; esac\n`
      + `exec '${REAL_TMUX}' "$@"\n`
    : tmuxMode === 'mismatch'
    ? `#!/bin/sh\ncase " $* " in *" -S "*) ;; *) echo "$*" >> '${calls}'; exit 97 ;; esac\n`
      + `echo "protocol version mismatch (client 8, server 9)" >&2\nexit 1\n`
    : tmuxMode === 'failkill'
    ? `#!/bin/sh\ncase " $* " in *" -S "*) ;; *) echo "$*" >> '${calls}'; exit 97 ;; esac\n`
      + named + `case "$n" in stuck) exit 1 ;; vanish) '${REAL_TMUX}' "$@"; exit 1 ;; esac\n`
      + `exec '${REAL_TMUX}' "$@"\n`
    : tmuxMode === 'guard'
    ? `#!/bin/sh\ncase " $* " in *" -S "*) exec '${REAL_TMUX}' "$@" ;; esac\necho "$*" >> '${calls}'\nexit 97\n`
    : `#!/bin/sh\necho "$*" >> '${calls}'\nexit 97\n`;
  fs.writeFileSync(path.join(home, 'tmux', 'bin', 'tmux'), wrapper, { mode: 0o755 });
  /* The evidence the uninstall needs before it deletes KOSMOS_HOME (a VERSION beside app/ or tmux/). */
  fs.writeFileSync(path.join(home, 'VERSION'), '0.0.0-test\n');
  const supervisor = path.join(dataParent, 'AgentWorkforce', 'bin', 'agent-supervisor.sh');
  for (const name of jobs) {
    fs.writeFileSync(path.join(launch, `com.kosmos.agent.${name}.plist`),
      `<plist><dict><key>ProgramArguments</key><array><string>${supervisor}</string></array></dict></plist>\n`);
  }
  const env = { ...process.env };
  delete env.TMUX; delete env.TMUX_PANE; delete env.KOSMOS_UNINSTALL_TMUX_SOCKET;
  Object.assign(env, {
    KOSMOS_HOME: home,
    AGENT_WORKFORCE_DATA: dataParent,
    AGENT_WORKFORCE_LAUNCH: launch,
    KOSMOS_APP_DIR: path.join(root, 'apps'),
    KOSMOS_SYS_APP_DIR: path.join(root, 'sysapps'),
    TMPDIR: tmp,
  });
  const tx = (...a) => spawnSync(REAL_TMUX, ['-S', sock, ...a], { encoding: 'utf8', env });
  t.after(() => { killServerAt(REAL_TMUX, sock); });
  const start = (name, mark) => {
    assert.equal(tx('-f', '/dev/null', 'new-session', '-d', '-s', name, '/bin/sh', '-c', HOLD).status, 0, `${name} did not start`);
    if (mark) assert.equal(tx('set-option', '-t', `=${name}:`, '@kosmos_agent', mark).status, 0, `${name} was not marked`);
  };
  const sessions = () => (tx('list-sessions', '-F', '#{session_name}').stdout || '').split('\n').filter(Boolean).sort();
  const tmuxCalls = () => (fs.existsSync(calls) ? fs.readFileSync(calls, 'utf8') : '');
  return { root, sock, home, tmp, env, tx, start, sessions, tmuxCalls };
}

test('FROM TERMINAL: owned sessions stop; a prefix neighbour, a foreign session and an unmarked one stay', { skip: SKIP }, (t) => {
  const sb = sandbox(t, ['sam', 'ann', 'notes'], 'guard');
  sb.start('sam', 'sam');            // a job, and its own session, marked: stopped by the job loop
  sb.start('zed', 'zed');            // marked, no job left (#156): stopped by the sweep
  sb.start('samantha', null);        // only BEGINS like sam, and is not ours
  sb.start('annabel', null);         // begins like ann, whose own session is gone
  sb.start('samwise', 'sam');        // carries a mark, but one naming ANOTHER session
  sb.start('notes', null);           // shares an agent job's name, carries no mark
  assert.deepEqual(sb.sessions(), ['annabel', 'notes', 'sam', 'samantha', 'samwise', 'zed'], 'control: the sessions did not all start');

  const r = spawnSync('/bin/bash', [SETUP, '--uninstall'], {
    encoding: 'utf8', env: { ...sb.env, KOSMOS_UNINSTALL_TMUX_SOCKET: sb.sock },
  });
  const out = (r.stdout || '') + (r.stderr || '');
  assert.equal(r.status, 0, `the uninstall failed: ${out}`);
  assert.deepEqual(sb.sessions(), ['annabel', 'notes', 'samantha', 'samwise'],
    `the wrong sessions were stopped: ${out}`);
  assert.match(out, /any running Kosmos agents on this account will be stopped, a second install.s or a test copy.s too/, 'it did not say before it started that agents would be stopped');
  assert.match(out, /stopped 2 running agents/, `the count is wrong or missing: ${out}`);
  assert.match(out, /left notes running/, 'the session with an agent\'s name but no mark was not named');
  assert.doesNotMatch(out, /left (samantha|annabel|samwise) running/, 'a session that is not an agent\'s was named as one');
  assert.equal(sb.tmuxCalls(), '', `a tmux call went out without the private socket: ${sb.tmuxCalls()}`);
  assert.ok(!fs.existsSync(sb.home), 'the Kosmos folder was not removed');
});

test('FROM INSIDE: an uninstall run inside an owned session finishes, then stops that session last', { skip: SKIP }, (t) => {
  const sb = sandbox(t, ['inside'], 'guard');
  sb.start('zed', 'zed');
  sb.start('bystander', null);
  const log = path.join(sb.root, 'inside.out');
  const q = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;
  /* The pane runs the uninstall itself, with the socket named; tmux sets TMUX and TMUX_PANE in it. */
  const cmd = `KOSMOS_UNINSTALL_TMUX_SOCKET=${q(sb.sock)} /bin/bash ${q(SETUP)} --uninstall > ${q(log)} 2>&1; echo "RC=$?" >> ${q(log)}; ${HOLD}`;
  assert.equal(sb.tx('new-session', '-d', '-s', 'inside', '/bin/sh', '-c',
    `while [ "$(${q(REAL_TMUX)} -S ${q(sb.sock)} show-options -t =inside: -v @kosmos_agent 2>/dev/null)" != inside ]; do ${TEST_ALIVE} || exit; sleep 0.1; done; ${cmd}`).status, 0,
    'the inside session did not start');
  assert.equal(sb.tx('set-option', '-t', '=inside:', '@kosmos_agent', 'inside').status, 0, 'inside was not marked');

  let gone = false;
  for (let i = 0; i < 900 && !gone; i++) {
    gone = sb.tx('has-session', '-t', '=inside').status !== 0;
    if (!gone) spawnSync('/bin/sleep', ['0.1']);
  }
  const out = fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '(no output)';
  assert.ok(gone, `the session the uninstall ran in was not stopped: ${out}`);
  assert.match(out, /stopping inside, the session this ran in, now/, `it did not reach its last step: ${out}`);
  assert.match(out, /stopped 1 running agent\n/, `the count must be of stops that happened (zed), not the one still to come: ${out}`);
  assert.deepEqual(sb.sessions(), ['bystander'], `the wrong sessions were stopped: ${out}`);
  assert.ok(!fs.existsSync(sb.home), `the Kosmos folder was not removed, so it did not finish: ${out}`);
  /* The tmux copy used for the last call is removed by that call. */
  let left = [];
  for (let i = 0; i < 50; i++) {
    left = fs.readdirSync(sb.tmp);
    if (!left.length) break;
    spawnSync('/bin/sleep', ['0.1']);
  }
  assert.deepEqual(left, [], 'the tmux copy for the last stop was left behind');
  assert.equal(sb.tmuxCalls(), '', `a tmux call went out without the private socket: ${sb.tmuxCalls()}`);
});

test('FROM INSIDE, CANNOT TELL: a stale TMUX_PANE stops the uninstall before it removes anything', { skip: SKIP }, (t) => {
  const sb = sandbox(t, ['zed'], 'guard');
  sb.start('zed', 'zed');
  const r = spawnSync('/bin/bash', [SETUP, '--uninstall'], {
    encoding: 'utf8',
    env: { ...sb.env, KOSMOS_UNINSTALL_TMUX_SOCKET: sb.sock, TMUX: `${sb.sock},1,0`, TMUX_PANE: '%99' },
  });
  const out = (r.stdout || '') + (r.stderr || '');
  assert.notEqual(r.status, 0, `it carried on without knowing its own session: ${out}`);
  assert.match(out, /cannot tell which session/, out);
  assert.ok(fs.existsSync(path.join(sb.home, 'app')), 'it removed files before refusing');
  assert.deepEqual(sb.sessions(), ['zed'], 'it stopped a session before refusing');
});

test('SAME SERVER, OTHER SPELLING: the agents\' server is recognised by its pid, so a stale pane still refuses', { skip: SKIP }, (t) => {
  /* The socket path in $TMUX spelled differently from what the server reports (a symlinked folder, say): if that
     read as "not inside", the sweep would end this run's own session halfway through the removal. */
  const sb = sandbox(t, ['zed'], 'guard');
  sb.start('zed', 'zed');
  const pid = sb.tx('list-sessions', '-F', '#{pid}').stdout.split('\n')[0].trim();
  assert.match(pid, /^\d+$/, 'control: the server pid was not read');
  const r = spawnSync('/bin/bash', [SETUP, '--uninstall'], {
    encoding: 'utf8',
    env: { ...sb.env, KOSMOS_UNINSTALL_TMUX_SOCKET: sb.sock, TMUX: `${sb.root}/other-spelling,${pid},0`, TMUX_PANE: '%99' },
  });
  const out = (r.stdout || '') + (r.stderr || '');
  assert.notEqual(r.status, 0, `the agents' server was not recognised by its pid: ${out}`);
  assert.match(out, /cannot tell which session/, out);
  assert.deepEqual(sb.sessions(), ['zed'], 'it stopped a session before refusing');
});

test('ANOTHER SERVER: a run inside a tmux server the agents are not on runs as from Terminal', { skip: SKIP }, (t) => {
  /* $TMUX names a different server, with a pane id that means nothing on the agents' server: no refusal, no self. */
  const sb = sandbox(t, ['zed'], 'guard');
  sb.start('zed', 'zed');
  sb.start('bystander', null);
  const r = spawnSync('/bin/bash', [SETUP, '--uninstall'], {
    encoding: 'utf8',
    env: { ...sb.env, KOSMOS_UNINSTALL_TMUX_SOCKET: sb.sock, TMUX: `${sb.root}/someone-elses-socket,1,0`, TMUX_PANE: '%0' },
  });
  const out = (r.stdout || '') + (r.stderr || '');
  assert.equal(r.status, 0, `it refused or failed inside another server: ${out}`);
  assert.doesNotMatch(out, /cannot tell which session/, out);
  assert.deepEqual(sb.sessions(), ['bystander'], `the agent on the agents' server was not stopped: ${out}`);
  assert.match(out, /stopped 1 running agent\n/, out);
});

test('A FAILED STOP: one still there is named as left; one gone anyway counts as stopped', { skip: SKIP }, (t) => {
  const sb = sandbox(t, ['stuck', 'vanish'], 'failkill');
  sb.start('stuck', 'stuck');
  sb.start('vanish', 'vanish');
  const r = spawnSync('/bin/bash', [SETUP, '--uninstall'], {
    encoding: 'utf8', env: { ...sb.env, KOSMOS_UNINSTALL_TMUX_SOCKET: sb.sock },
  });
  const out = (r.stdout || '') + (r.stderr || '');
  assert.equal(r.status, 0, out);
  assert.deepEqual(sb.sessions(), ['stuck'], `control: the stub did not fail the stops as set up: ${out}`);
  assert.equal((out.match(/left stuck running/g) || []).length, 1, `the session still there was not named once as left: ${out}`);
  assert.doesNotMatch(out, /left vanish running/, `a session that is gone was named as left: ${out}`);
  assert.match(out, /stopped 1 running agent\n/, `the one gone anyway was not counted as stopped: ${out}`);
  assert.doesNotMatch(out, /found no running Kosmos agents/, `it said it found none while naming one left: ${out}`);
});

test('A FAILED STOP, THE ONLY ONE: it is named as left, and the run does not also say it found none', { skip: SKIP }, (t) => {
  const sb = sandbox(t, ['stuck'], 'failkill');
  sb.start('stuck', 'stuck');
  const r = spawnSync('/bin/bash', [SETUP, '--uninstall'], {
    encoding: 'utf8', env: { ...sb.env, KOSMOS_UNINSTALL_TMUX_SOCKET: sb.sock },
  });
  const out = (r.stdout || '') + (r.stderr || '');
  assert.equal(r.status, 0, out);
  assert.match(out, /left stuck running/, out);
  assert.doesNotMatch(out, /found no running Kosmos agents/, `it said it found none while naming one left: ${out}`);
});

test('THE COPY RUNS ALONE: the tmux bundle build refuses any library path outside the bundle or the system', () => {
  /* The last stop runs a copy of the bundled tmux after KOSMOS_HOME is removed; that only works because every library
     it loads is found relative to the copy. The build is what guarantees it, so pin the build's refusal. */
  const build = fs.readFileSync(path.join(__dirname, 'tools', 'build-tmux-bundle.sh'), 'utf8');
  assert.match(build, /repoint "\$OUT\/bin\/tmux" "@executable_path\/\.\.\/lib"/, 'tmux no longer loads its libraries from beside itself');
  assert.match(build, /grep -vE '\^\/usr\/lib\/\|\^\/System\/\|\^@executable_path\/\|\^@loader_path\/' \| grep -q \./, 'the build no longer refuses an absolute library path');
});

test('NOT ANSWERED: a tmux the agents\' server will not talk to stops nothing and says so, not that it found none', { skip: SKIP }, (t) => {
  const sb = sandbox(t, ['sam'], 'mismatch');
  sb.start('sam', 'sam');
  const r = spawnSync('/bin/bash', [SETUP, '--uninstall'], {
    encoding: 'utf8', env: { ...sb.env, KOSMOS_UNINSTALL_TMUX_SOCKET: sb.sock },
  });
  const out = (r.stdout || '') + (r.stderr || '');
  assert.equal(r.status, 0, out);
  assert.match(out, /the tmux server they run on did not answer this tmux/, out);
  assert.doesNotMatch(out, /found no running Kosmos agents|will be stopped|stopped \d+ running agent/, out);
  assert.deepEqual(sb.sessions(), ['sam'], out);
});

test('THE REAL SERVER, NAMED: a socket setting that is the account\'s default server is refused before anything is removed', { skip: SKIP }, (t) => {
  /* The "default" server here is a private one: TMUX_TMPDIR points at the test's own folder, so a broken refusal can
     only reach the test's own server. */
  const sb = sandbox(t, ['sam'], 'guard');
  /* Its own short folder, not one under the sandbox: inside the full suite TMPDIR is nested (run root, then tmpscope's
     kts-), and "<sandbox>/t/tmux-<uid>/default" ran past the ~104-character socket path limit, so the server could not
     start (measured: red in the queued suite, green alone). /private/tmp keeps it short; removed after. */
  const tmpdir = fs.realpathSync(fs.mkdtempSync('/tmp/us-'));
  const uid = String(process.getuid());
  fs.mkdirSync(path.join(tmpdir, `tmux-${uid}`), { recursive: true, mode: 0o700 });
  const def = path.join(tmpdir, `tmux-${uid}`, 'default');
  const up = spawnSync(REAL_TMUX, ['-S', def, '-f', '/dev/null', 'new-session', '-d', '-s', 'sam', '/bin/sh', '-c', HOLD], { encoding: 'utf8', env: sb.env });
  assert.equal(up.status, 0, `the stand-in server did not start (${def.length} characters): ${up.stderr}`);
  spawnSync(REAL_TMUX, ['-S', def, 'set-option', '-t', '=sam:', '@kosmos_agent', 'sam'], { env: sb.env });
  t.after(() => killServerAt(REAL_TMUX, def));
  /* After the server is stopped: with its socket gone first, it could not be reached to stop. Hooks run in order. */
  t.after(() => fs.rmSync(tmpdir, { recursive: true, force: true }));
  const r = spawnSync('/bin/bash', [SETUP, '--uninstall'], {
    encoding: 'utf8', env: { ...sb.env, TMUX_TMPDIR: tmpdir, KOSMOS_UNINSTALL_TMUX_SOCKET: def.replace(/\/default$/, '/./default') },
  });
  const out = (r.stdout || '') + (r.stderr || '');
  assert.notEqual(r.status, 0, out);
  assert.match(out, /names this account's own tmux server/, out);
  assert.ok(fs.existsSync(sb.home), `something was removed: ${out}`);
  assert.equal(spawnSync(REAL_TMUX, ['-S', def, 'has-session', '-t', '=sam'], { env: sb.env }).status, 0, `sam was stopped: ${out}`);
});

test('A FAILED STOP IS NOT TRIED TWICE: an agent the job loop left is not stopped by the sweep and then called left', { skip: SKIP }, (t) => {
  const sb = sandbox(t, ['flaky'], 'flaky');
  sb.start('flaky', 'flaky');
  sb.start('bystander', null);
  const r = spawnSync('/bin/bash', [SETUP, '--uninstall'], {
    encoding: 'utf8', env: { ...sb.env, KOSMOS_UNINSTALL_TMUX_SOCKET: sb.sock },
  });
  const out = (r.stdout || '') + (r.stderr || '');
  assert.equal(r.status, 0, out);
  assert.match(out, /left flaky running/, out);
  assert.doesNotMatch(out, /stopped 1 running agent/, `a session named as left was also counted as stopped: ${out}`);
  assert.deepEqual(sb.sessions(), ['bystander', 'flaky'], out);
});

test('ANOTHER INSTALL\'S JOB: its session is left to that install, not stopped by the sweep as job-less', { skip: SKIP }, (t) => {
  /* launchd keeps another install's job alive, so stopping its session would only be undone at once, and count. */
  const sb = sandbox(t, ['sam'], 'guard');
  fs.writeFileSync(path.join(sb.env.AGENT_WORKFORCE_LAUNCH, 'com.kosmos.agent.other.plist'),
    '<plist><dict><key>ProgramArguments</key><array><string>/elsewhere/AgentWorkforce/bin/agent-supervisor.sh</string></array></dict></plist>\n');
  sb.start('sam', 'sam');
  sb.start('other', 'other');
  const r = spawnSync('/bin/bash', [SETUP, '--uninstall'], {
    encoding: 'utf8', env: { ...sb.env, KOSMOS_UNINSTALL_TMUX_SOCKET: sb.sock },
  });
  const out = (r.stdout || '') + (r.stderr || '');
  assert.equal(r.status, 0, out);
  assert.match(out, /leaving the background job for other/, `control: the other install's job was not recognised: ${out}`);
  assert.doesNotMatch(out, /stopping other/, `another install's agent was stopped: ${out}`);
  assert.match(out, /stopped 1 running agent\n/, out);
  assert.deepEqual(sb.sessions(), ['other'], out);
});

test('INSIDE AN UNMARKED SESSION WITH AN AGENT\'S NAME: it is named as left, and the run finishes', { skip: SKIP }, (t) => {
  /* Not an agent (no mark), so not stopped, and not passed over in silence either. */
  const sb = sandbox(t, ['sam'], 'guard');
  sb.start('zed', 'zed');
  sb.start('bystander', null);
  const log = path.join(sb.root, 'sam.out');
  const done = path.join(sb.root, 'sam.done');
  const q = (x) => `'${String(x).replace(/'/g, `'\\''`)}'`;
  assert.equal(sb.tx('new-session', '-d', '-s', 'sam', '/bin/sh', '-c',
    `KOSMOS_UNINSTALL_TMUX_SOCKET=${q(sb.sock)} /bin/bash ${q(SETUP)} --uninstall > ${q(log)} 2>&1; : > ${q(done)}; ${HOLD}`).status, 0,
    'the session did not start');
  for (let i = 0; i < 900 && !fs.existsSync(done); i++) spawnSync('/bin/sleep', ['0.1']);
  const out = fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '(no output)';
  assert.ok(fs.existsSync(done), `the uninstall did not finish: ${out}`);
  assert.equal((out.match(/left sam running/g) || []).length, 1, `the run's own unmarked session was not named once as left: ${out}`);
  assert.doesNotMatch(out, /the session this ran in/, out);
  assert.deepEqual(sb.sessions(), ['bystander', 'sam'], out);
});

test('A MARK ON A WINDOW ONLY: the session itself is not marked, so it is not stopped and is named as left', { skip: SKIP }, (t) => {
  /* A '#{@kosmos_agent}' format would answer the window's value; the supervisor's mark is the session's. */
  const sb = sandbox(t, ['win'], 'guard');
  sb.start('win', null);
  assert.equal(sb.tx('set-option', '-w', '-t', '=win:', '@kosmos_agent', 'win').status, 0, 'control: the window mark was not set');
  sb.start('bystander', null);
  const r = spawnSync('/bin/bash', [SETUP, '--uninstall'], {
    encoding: 'utf8', env: { ...sb.env, KOSMOS_UNINSTALL_TMUX_SOCKET: sb.sock },
  });
  const out = (r.stdout || '') + (r.stderr || '');
  assert.equal(r.status, 0, out);
  assert.match(out, /left win running/, out);
  assert.deepEqual(sb.sessions(), ['bystander', 'win'], out);
});

test('SANDBOX: without a named private socket nothing is asked of tmux and nothing is stopped', { skip: SKIP }, (t) => {
  const sb = sandbox(t, ['zed'], 'refuse');
  sb.start('zed', 'zed');
  const r = spawnSync('/bin/bash', [SETUP, '--uninstall'], { encoding: 'utf8', env: sb.env });
  const out = (r.stdout || '') + (r.stderr || '');
  assert.equal(r.status, 0, `the uninstall failed: ${out}`);
  assert.equal(sb.tmuxCalls(), '', `a sandboxed uninstall called tmux: ${sb.tmuxCalls()}`);
  assert.deepEqual(sb.sessions(), ['zed'], 'a sandboxed uninstall stopped a session');
  assert.doesNotMatch(out, /will be stopped|stopped \d+ running agent/, 'a sandboxed uninstall said it stops agents');
  // kosmos#11447: Linux takes the same sandbox arm as macOS now; it no longer has an arm of its own.
  assert.match(out, /running agents are not stopped in a sandbox/, `a sandboxed uninstall did not say it stops nothing: ${out}`);
  assert.doesNotMatch(out, /not stopped on Linux/, `the Linux-only refusal is back: ${out}`);
  assert.doesNotMatch(out, /tmux is no longer in/, `with its tmux in place it said the tmux was gone: ${out}`);
});

test('A SECOND INSTALL: outside the default folder nothing is stopped, on macOS and Linux alike (SOURCE pin)', () => {
  /* Not run end to end: a run with no sandbox variable acts on the real launchd domain. The gate is held by its text:
     with no private socket, a kill needs no sandbox signal AND KOSMOS_HOME to be the default folder, because the mark
     cannot tell one install's agent from another's of the same name on the one shared server. */
  const sh = fs.readFileSync(SETUP, 'utf8');
  const at = sh.indexOf('    if [ -n "${KOSMOS_UNINSTALL_TMUX_SOCKET:-}" ]; then');
  const gate = sh.slice(at, sh.indexOf('\n  fi\n', at));
  assert.ok(at > -1, 'the kill gate is gone');
  assert.equal((gate.match(/_kt_kill=yes/g) || []).length, 2, 'a new way to switch the kill on was added; check it here');
  assert.match(gate, /if \[ -n "\$\{KOSMOS_UNINSTALL_TMUX_SOCKET:-\}" \]; then\n[\s\S]*?names this account's own tmux server[\s\S]*?done\n\s+info "using the tmux server at [^\n]*\n\s+_kt_kill=yes/, 'the private-socket arm changed, or no longer says it is in use');
  /* kosmos#11447: Linux is no longer skipped (its agents' units are removed first, #10846). The real home is read
     per platform: dscl on macOS, getent by uid elsewhere; no answer still means nothing is stopped (the arm below). */
  assert.doesNotMatch(gate, /not stopped on Linux/, 'the Linux-only refusal is back');
  assert.match(gate, /if \[ "\$\(uname -s\)" = Darwin \]; then\n\s+_kt_real_home="\$\(dscl [^\n]*\n\s+else\n(\s+#[^\n]*\n)*\s+_kt_real_home="\$\(getent passwd "\$\(id -u\)" 2>\/dev\/null \| cut -d: -f6\)" \|\| _kt_real_home=""\n\s+fi/, 'the real home is not read per platform');
  /* And the units go before the sessions, or a stopped Linux agent would come back in 10 seconds. */
  assert.ok(sh.indexOf('_kosmos_linux_remove_agent_units "') > -1 && sh.indexOf('_kosmos_linux_remove_agent_units "') < sh.indexOf(`_slist="$(_kt list-sessions -F '#{session_name}'`), 'the Linux units are no longer removed before the session sweep');
  assert.match(gate, /if \[ -z "\$_kt_real_home" \]; then\n\s+info "running agents are not stopped: this account's home folder could not be read[^\n]*\n\s+elif \[ "\$KOSMOS_HOME" = "\$_kt_default_home" \]; then\n\s+_kt_kill=yes/, 'outside the default folder of the real home, or with it unknown, the kill is switched on');
  assert.equal((sh.match(/_kt_kill=yes/g) || []).length, 2, '_kt_kill is switched on somewhere other than this gate');
});

test('LINUX UNITS LEFT: a unit for another install, or one that could not be stopped, keeps its session from the sweep (kosmos#11447, SOURCE pin)', () => {
  /* Not run end to end here: the unit step runs only on Linux. Its two "leave it" branches must put the session on
     _kt_other, as the plist loop does for another install's job, or the sweep stops a session whose unit
     (Restart=always) starts it again in 10 seconds, and counts it stopped. Proven on a real Linux user manager by the
     #11447 probe; this pins the two lines. */
  const sh = fs.readFileSync(SETUP, 'utf8');
  const at = sh.indexOf('_kosmos_linux_remove_agent_units() {');
  const fn = sh.slice(at, sh.indexOf('\n}\n', at));
  assert.ok(at > -1, 'the Linux unit step is gone');
  assert.match(fn, /_au_session="\$\(_kosmos_unit_session_name "\$_name"\)"/, 'the session name is no longer read back from the unit name');
  assert.match(fn, /info "leaving the background service for \$_name[^\n]*\n(\s+#[^\n]*\n)*\s+_kt_other="\$\{_kt_other:-\}\$_au_session\n"\n\s+continue/, 'another install\'s unit no longer leaves its session');
  assert.match(fn, /info "could not stop the background service for \$_name[^\n]*\n(\s+#[^\n]*\n)*\s+_kt_other="\$\{_kt_other:-\}\$_au_session\n"\n\s+continue/, 'a kept unit no longer leaves its session');
  assert.match(sh, /case "\n\$_kt_left\$_kt_other" in \*"\n\$_sname\n"\*\) continue ;; esac/, 'the sweep no longer skips the sessions on _kt_other');
  // A Linux agent's session is stopped by the sweep after its unit was removed: the line must not say it had no job.
  assert.match(sh, /\$\{_kt_unitgone:-\}" in\n\s+\*"\n\$_sname\n"\*\) info "stopping \$_sname \(a session marked as a Kosmos agent, whose background service was removed above\)"/, 'the sweep no longer says a Linux agent\'s service was removed');
});

test('LINUX UNIT NAMES: a unit name reads back to its exact session name under /bin/sh and dash (kosmos#11447 review 2)', { skip: SKIP_POSIX_SHELL }, () => {
  /* Executed, not pinned: the decode is cut out of setup.sh and run in every POSIX shell this machine has, on names
     linuxjob itself writes. dash is what /bin/sh is on Debian and Ubuntu, and its printf %b does not read \x. */
  const sh = fs.readFileSync(SETUP, 'utf8');
  const at = sh.indexOf('_kosmos_unit_session_name() {');
  assert.ok(at > -1, 'the unit-name decode is gone');
  const fn = sh.slice(at, sh.indexOf('\n}\n', at) + 3);
  const linuxjob = require('./engine/linuxjob');
  const li = require('./engine/launchidentity');
  const cases = [['plain', undefined], ['ada', 'w2'], ['100%', undefined], ['a\\b', undefined], ['has space', 'w3'],
    ['caf\u00e9', undefined], ['p%s%d', 'w%x']];
  const shells = ['/bin/sh'];
  for (const d of ['/bin/dash', '/usr/bin/dash']) if (fs.existsSync(d)) { shells.push(d); break; }
  // dash is the shell this test exists for. Every CI host that runs this test has it (macOS ships /bin/dash, Ubuntu's
  // /bin/sh is dash), so in CI it must be tried; elsewhere a host with no dash says so rather than passing quietly.
  if (shells.length < 2) console.log('# LINUX UNIT NAMES: no dash on this host; only /bin/sh was tried');
  if (process.env.GITHUB_ACTIONS === 'true') assert.equal(shells.length, 2, 'CI has no dash, so the shell this test exists for was not tried');
  for (const shell of shells) {
    for (const [name, world] of cases) {
      const unit = linuxjob.unitName(name, world);
      const esc = unit.slice('kosmos-agent-'.length, -'.service'.length);
      const r = spawnSync(shell, ['-c', fn + '\n_kosmos_unit_session_name "$1"', 'x', esc], { encoding: 'utf8' });
      assert.equal(r.status, 0, `${shell} failed on ${esc}: ${r.stderr}`);
      assert.equal(r.stdout, li.launchKey(name, world), `${shell} read ${esc} back wrong`);
    }
    // Not well-formed: kept as written, and a good escape after a bad one is still read.
    const r = spawnSync(shell, ['-c', fn + '\n_kosmos_unit_session_name "$1"', 'x', 'a\\xzzb\\x41'], { encoding: 'utf8' });
    assert.equal(r.stdout, 'a\\xzzbA', `${shell} mangled a name that is not all escapes`);
  }
  /* The decode returns the launch key exactly, and tmux would rename a session holding "." or ":" (to "_"), which
     escapeUnitNamePart leaves as written. So the match holds only while no agent name or world id can hold either.
     Read from the rules themselves, so a later widening fails here and not on someone's Linux uninstall. */
  const rule = (file, name) => {
    const m = fs.readFileSync(path.join(__dirname, 'engine', file), 'utf8').match(new RegExp('^const ' + name + ' = (/.+/);$', 'm'));
    assert.ok(m, `premise: ${name} is in engine/${file}`);
    return new Function('return ' + m[1])();
  };
  for (const [file, name, ok] of [['create.js', 'NAME_RE', 'ab'], ['worlds.js', 'CLEAN_ID', 'w2']]) {
    const re = rule(file, name);
    assert.ok(re.test(ok), `premise: ${name} accepts a plain ${ok}`);
    for (const bad of ['a.b', 'a:b']) assert.ok(!re.test(bad), `${name} now accepts ${bad}: tmux renames that session, so a left unit's session is not matched`);
  }
});

test('TMUX SCRUBBED: run inside its own session with TMUX and TMUX_PANE both removed, it still stops that session last', { skip: SKIP }, (t) => {
  /* sudo, env -i or a wrapper can drop both variables; read as "outside", the job loop would end this run's own
     session halfway through. The session is found by the run's own process ancestry. */
  const sb = sandbox(t, ['me'], 'guard');
  sb.start('zed', 'zed');
  sb.start('bystander', null);
  const log = path.join(sb.root, 'me.out');
  const q = (x) => `'${String(x).replace(/'/g, `'\\''`)}'`;
  const cmd = `env -u TMUX -u TMUX_PANE KOSMOS_UNINSTALL_TMUX_SOCKET=${q(sb.sock)} /bin/bash ${q(SETUP)} --uninstall > ${q(log)} 2>&1; ${HOLD}`;
  assert.equal(sb.tx('new-session', '-d', '-s', 'me', '/bin/sh', '-c',
    `while [ "$(${q(REAL_TMUX)} -S ${q(sb.sock)} show-options -t =me: -v @kosmos_agent 2>/dev/null)" != me ]; do ${TEST_ALIVE} || exit; sleep 0.1; done; ${cmd}`).status, 0,
    'the session did not start');
  assert.equal(sb.tx('set-option', '-t', '=me:', '@kosmos_agent', 'me').status, 0, 'me was not marked');
  let gone = false;
  for (let i = 0; i < 900 && !gone; i++) {
    gone = sb.tx('has-session', '-t', '=me').status !== 0;
    if (!gone) spawnSync('/bin/sleep', ['0.1']);
  }
  const out = fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '(no output)';
  assert.ok(gone, `its own session was not stopped: ${out}`);
  assert.match(out, /stopping me, the session this ran in, now/, `it did not keep its own session for last: ${out}`);
  assert.ok(!fs.existsSync(sb.home), `the uninstall did not finish: ${out}`);
  assert.deepEqual(sb.sessions(), ['bystander'], out);
});

test('A PANE ID IN TMUX_PANE ALONE: a TMUX_PANE the agents\' server also uses does not make that session "this run"', { skip: SKIP }, (t) => {
  /* Pane ids repeat across servers: %0 here is zed's first pane. A run from outside carrying TMUX_PANE=%0 is not in
     zed, so zed is stopped by the job loop like any other agent, not saved for "last". */
  const sb = sandbox(t, ['zed'], 'guard');
  sb.start('zed', 'zed');
  sb.start('bystander', null);
  const pane = sb.tx('list-panes', '-t', '=zed:', '-F', '#{pane_id}').stdout.trim();
  const r = spawnSync('/bin/bash', [SETUP, '--uninstall'], {
    encoding: 'utf8', env: { ...sb.env, KOSMOS_UNINSTALL_TMUX_SOCKET: sb.sock, TMUX_PANE: pane },
  });
  const out = (r.stdout || '') + (r.stderr || '');
  assert.equal(r.status, 0, out);
  assert.doesNotMatch(out, /the session this ran in/, `another server's pane id was taken for this run: ${out}`);
  assert.match(out, /stopped 1 running agent\n/, out);
  assert.deepEqual(sb.sessions(), ['bystander'], out);
});

test('A NAME WITH A SPACE: a left session is named whole, once', { skip: SKIP }, (t) => {
  const sb = sandbox(t, ['my notes'], 'guard');
  sb.start('my notes', null);
  const r = spawnSync('/bin/bash', [SETUP, '--uninstall'], {
    encoding: 'utf8', env: { ...sb.env, KOSMOS_UNINSTALL_TMUX_SOCKET: sb.sock },
  });
  const out = (r.stdout || '') + (r.stderr || '');
  assert.equal(r.status, 0, out);
  assert.equal((out.match(/left my notes running/g) || []).length, 1, `the left session was not named whole, once: ${out}`);
  assert.doesNotMatch(out, /left (my|notes) running/, out);
  assert.deepEqual(sb.sessions(), ['my notes'], 'an unmarked session was stopped');
});

test('THE GATE, RUN: the kill is on only outside a sandbox, in the default folder, on a Mac and on Linux alike (kosmos#11447)', { skip: SKIP_POSIX_SHELL }, () => {
  /* The gate block itself, run with a stub uname and a stub tmux file, never a real one (no call is made: the block
     only reads variables and files). */
  const sh = fs.readFileSync(SETUP, 'utf8');
  const from = sh.indexOf('  _kt_bin=""; _kt_kill=no;');
  const to = sh.indexOf('  if [ "$_kt_kill" = yes ]; then', from);
  assert.ok(from > -1 && to > from, 'the gate block moved; re-anchor this test');
  const region = sh.slice(from, to);
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gate-')));
  const bin = path.join(root, 'bin');
  fs.mkdirSync(bin);
  const run = (os_, home, khome, extra = {}, realHome = home) => {
    fs.writeFileSync(path.join(bin, 'uname'), `#!/bin/sh\necho ${os_}\n`, { mode: 0o755 });
    /* The account's real home comes from the user database; the stub answers with this test's home. */
    fs.writeFileSync(path.join(bin, 'dscl'), `#!/bin/sh\necho "NFSHomeDirectory: ${realHome}"\n`, { mode: 0o755 });
    /* Linux reads it from getent passwd <uid>; the stub answers only for this uid, and with nothing when realHome is empty. */
    fs.writeFileSync(path.join(bin, 'getent'), realHome === '' ? '#!/bin/sh\nexit 2\n'
      : `#!/bin/sh\n[ "$1" = passwd ] && [ "$2" = "$(id -u)" ] || exit 2\necho "u:x:$2:20::${realHome}:/bin/sh"\n`, { mode: 0o755 });
    fs.mkdirSync(path.join(khome, 'tmux', 'bin'), { recursive: true });
    fs.writeFileSync(path.join(khome, 'tmux', 'bin', 'tmux'), '#!/bin/sh\nexit 97\n', { mode: 0o755 });
    const env = { PATH: `${bin}:/usr/bin:/bin`, HOME: home, KOSMOS_HOME: khome, ...extra };
    const script = 'set -eu\ninfo() { printf "%s\\n" "$*"; }\n' + region + '\necho "KILL=$_kt_kill"';
    return spawnSync('/bin/bash', ['-c', script], { encoding: 'utf8', env }).stdout;
  };
  const home = path.join(root, 'h');
  const def = path.join(home, '.local', 'share', 'kosmos');
  assert.match(run('Darwin', home, def), /KILL=yes/, 'a Mac, default folder, no sandbox: the kill must be on (KILL=yes), or no agent is ever stopped');
  assert.match(run('Linux', home, def), /KILL=yes/, 'Linux, default folder, no sandbox: the kill must be on (KILL=yes), or no agent is ever stopped (kosmos#11447)');
  assert.match(run('Linux', home, path.join(root, 'other')), /KILL=no/, 'Linux, a second install\'s folder: the kill is on');
  assert.match(run('Linux', home, def, { AGENT_WORKFORCE_LAUNCH: path.join(root, 'l') }), /KILL=no/, 'Linux, a sandbox: the kill is on');
  assert.match(run('Linux', home, def, {}, path.join(root, 'real')), /KILL=no/, 'Linux, a HOME-only sandbox: the kill is on');
  const noGetent = run('Linux', home, def, {}, '');
  assert.match(noGetent, /KILL=no/, 'Linux, with no real home known, the kill is on');
  assert.match(noGetent, /home folder could not be read/, 'Linux, with no real home known, the reason given is not the true one');
  assert.match(run('Darwin', home, path.join(root, 'other')), /KILL=no/, 'a second install\'s folder: the kill is on');
  assert.match(run('Darwin', home, def, { AGENT_WORKFORCE_LAUNCH: path.join(root, 'l') }), /KILL=no/, 'a sandbox: the kill is on');
  assert.match(run('Darwin', home, def, { KOSMOS_APP_DIR: path.join(root, 'a') }), /KILL=no/, 'a sandbox by app folder: the kill is on');
  /* A walk sandboxed by HOME alone: its KOSMOS_HOME is its own HOME's default, but the tmux server is the real one. */
  assert.match(run('Darwin', home, def, {}, path.join(root, 'real')), /KILL=no/, 'a HOME-only sandbox: the kill is on, and would stop real agents');
  /* No answer from the user database: no kill. The stub is rewritten inside run(), so this case gets its own. */
  /* A home that ends in a slash is still the real home: its default folder compares equal once normalised. */
  assert.match(run('Darwin', home, def, {}, home + '/'), /KILL=yes/, 'a trailing slash on the real home turned the kill off');
  const noDscl = run('Darwin', home, def, {}, '');
  assert.match(noDscl, /KILL=no/, 'with no real home known, the kill is on');
  assert.match(noDscl, /home folder could not be read/, 'with no real home known, the reason given is not the true one');
});

test('TMUX GONE: with Kosmos\'s tmux already removed (a re-run after a cut run), it says agents are not stopped', { skip: SKIP }, (t) => {
  const sb = sandbox(t, ['zed'], 'guard');
  sb.start('zed', 'zed');
  fs.rmSync(path.join(sb.home, 'tmux'), { recursive: true, force: true });
  const r = spawnSync('/bin/bash', [SETUP, '--uninstall'], {
    encoding: 'utf8', env: { ...sb.env, KOSMOS_UNINSTALL_TMUX_SOCKET: sb.sock },
  });
  const out = (r.stdout || '') + (r.stderr || '');
  assert.equal(r.status, 0, out);
  assert.deepEqual(sb.sessions(), ['zed'], out);
  assert.match(out, /running agents are not stopped: Kosmos's tmux is no longer in /, `the run was silent about stopping nothing: ${out}`);
  assert.doesNotMatch(out, /will be stopped|stopped \d+ running agent/, out);
});

test('ONLY ANOTHER INSTALL\'S AGENT: the run does not also say it found no running agents', { skip: SKIP }, (t) => {
  const sb = sandbox(t, [], 'guard');
  fs.writeFileSync(path.join(sb.env.AGENT_WORKFORCE_LAUNCH, 'com.kosmos.agent.other.plist'),
    '<plist><dict><key>ProgramArguments</key><array><string>/elsewhere/AgentWorkforce/bin/agent-supervisor.sh</string></array></dict></plist>\n');
  sb.start('other', 'other');
  const r = spawnSync('/bin/bash', [SETUP, '--uninstall'], {
    encoding: 'utf8', env: { ...sb.env, KOSMOS_UNINSTALL_TMUX_SOCKET: sb.sock },
  });
  const out = (r.stdout || '') + (r.stderr || '');
  assert.equal(r.status, 0, out);
  assert.match(out, /leaving the background job for other/, `control: the other install's job was not recognised: ${out}`);
  assert.doesNotMatch(out, /found no running Kosmos agents/, `it said it found none beside the agent it left: ${out}`);
  assert.deepEqual(sb.sessions(), ['other'], out);
});

/* kosmos#10929: a fixture session must end with this test process, so a hard kill leaves no server behind. That was
   measured by hand (a SIGKILL left one server before HOLD, none after); this pin holds the file to the shape that was
   measured, by its text: every new-session starts /bin/sh on a command that reaches HOLD, and none runs a cat, a long
   sleep or a tail -f. A command written as ${cmd} is read from the nearest `const cmd =` line above the call, inside the same test. It cannot
   see a session started some other way (a helper in another file, an argument list built at run time, a command held
   in a name other than cmd). */
test('THE HOLD PIN: every new-session here starts /bin/sh on a command that reaches HOLD, and none runs a command that may not end', () => {
  const src = fs.readFileSync(__filename, 'utf8');
  assert.doesNotMatch(src, /exec\s+cat\b/, 'a fixture session runs a cat that outlives a killed test (#10929)');
  const starts = [...src.matchAll(/['"`]new-session['"`]/g)].map((m) => m.index);
  assert.ok(starts.length >= 5, `control: found only ${starts.length} new-session calls`);
  starts.forEach((i, k) => {
    const next = k + 1 < starts.length ? starts[k + 1] : src.length;
    const end = src.indexOf('.status', i);
    assert.ok(end !== -1 && end < next, `a new-session call with no .status before the next one, so its command cannot be read: ${src.slice(i, i + 200)}`);
    let site = src.slice(i, end);
    if (site.includes('${cmd}')) {
      const d = src.lastIndexOf('const cmd = ', i);
      const testStart = src.lastIndexOf('\ntest(', i);
      assert.ok(d !== -1 && d > testStart, `a new-session runs \${cmd} with no const cmd above it in the same test: ${site}`);
      const def = src.slice(d, src.indexOf('\n', d));
      assert.match(def, /\$\{HOLD\}`;$/, `a fixture session's cmd does not end on HOLD: ${def}`);
      site += '\n' + def;
    }
    assert.match(site, /'\/bin\/sh', '-c'/, `a fixture session runs in the person's own shell, not /bin/sh: ${site}`);
    assert.match(site, /\bHOLD\b/, `a fixture session does not end with the test process: ${site}`);
    assert.doesNotMatch(site, /\bcat\b|\bsleep\s+\d{3,}|\btail\s+-f\b/, `a fixture session's text names a command that may not end (a cat, a long sleep or a tail -f): ${site}`);
  });
});
