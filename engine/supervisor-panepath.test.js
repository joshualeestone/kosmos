'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/*
 * A pane's PATH, read from a REAL pane. tmux 3.5a and 3.6a give a new session the PATH of the client that makes it,
 * after the -e values, so a `-e PATH=` alone never reaches the pane. The supervisor's tmux_new_session runs
 * new-session with the PATH it means the pane to have. A test of the supervisor's text cannot see this, so each test
 * here starts a pane on a private tmux server and reads what the pane itself got.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');

const realTmux = ['/opt/homebrew/bin/tmux', '/usr/local/bin/tmux', '/usr/bin/tmux'].find((t) => { try { fs.accessSync(t, fs.constants.X_OK); return true; } catch { return false; } });
const SKIP = require('../test-support/skip-on-win32').skipOnWin32('it runs the supervisor\'s bash functions and a real tmux, which Windows does not have')
  || (!realTmux && 'no tmux in /opt/homebrew/bin, /usr/local/bin or /usr/bin');

const SUP = fs.readFileSync(path.join(__dirname, '..', 'bin', 'agent-supervisor.sh'), 'utf8');
const grab = (name) => (SUP.match(new RegExp(`\\n${name}\\(\\) \\{\\n[\\s\\S]*?\\n\\}\\n`)) || [''])[0];
const FNS = grab('pane_path_of_env') + grab('tmux_new_session') + grab('_phys_dir') + (SUP.match(/\n_path_left_out\(\) \{[^\n]*\}\n/) || [''])[0] + grab('abs_path_only');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'panepath-'));
// The private server's socket, named by path in EVERY tmux call (-S), and TMUX unset for every call: a named socket
// never falls back to the server a set TMUX names (kosmos#9898), and no call here can reach the fleet's server.
const SOCK = path.join(SANDBOX, 't.sock');
const CLEAN = { PATH: '/usr/bin:/bin', HOME: SANDBOX };   // no TMUX, no TMUX_PANE
// Direct calls: the real tmux, this socket, a clean environment.
const priv = (args, env) => spawnSync(realTmux, ['-S', SOCK, '-f', '/dev/null', ...args], { encoding: 'utf8', timeout: 10000, env: env || CLEAN });
// Ends the private server by its socket with the repo's one sanctioned kill (kosmos#6857), which refuses the
// machine's own server at run time. Its refusal is fatal; "no server running" (nothing to end) is not.
const { killServerAt } = require('../test-support/tmux-kill');
// kosmos#11244: kill-server returns once it has asked, and the server exits a moment later. A new-session in that
// window can reach the exiting server and fail (the nightly run's keeper got status 1), so wait until tmux says nothing
// is there: the socket is gone, or nothing listens on it. Any other answer, an error included, may still be the server.
const serverGone = () => {
  const r = priv(['list-sessions']);
  return r.status !== 0 && /no server running|No such file or directory|Connection refused/.test(r.stderr || '');
};
const killPriv = () => {
  try { killServerAt(realTmux, SOCK, { env: CLEAN, stdio: 'ignore', timeout: 10000 }); } catch (e) { if (/refusing/.test(e.message)) throw e; }
  const until = Date.now() + 5000;
  while (!serverGone()) {
    if (Date.now() > until) assert.fail(`the private tmux server is still there 5 s after it was ended: ${(priv(['list-sessions']).stderr || '').trim()}`);
    spawnSync('/bin/sleep', ['0.1']);
  }
};
// The supervisor's TMUX_BIN, pointed at a private server so no real session is ever touched.
const TMUX = path.join(SANDBOX, 'tmux');
assert.ok(SOCK.length < 100, `the socket path is too long for a Unix socket: ${SOCK}`);
fs.writeFileSync(TMUX, `#!/bin/sh\nunset TMUX TMUX_PANE\nexec ${realTmux} -S '${SOCK}' -f /dev/null "$@"\n`, { mode: 0o755 });
const CLIENT_PATH = '/usr/bin:/bin:/client-only';

// Starts a pane with <how> (a bash fragment that calls new-session with "$@") and PANE_ENV, and returns its PATH.
let n = 0;
function paneReads(how, paneEnv) {
  const name = `p${++n}`;
  const out = path.join(SANDBOX, `${name}.out`);
  const arr = paneEnv.map((a) => `'${a.replace(/'/g, `'\\''`)}'`).join(' ');
  const script = `set -u\n${FNS}\nTMUX_BIN=${JSON.stringify(TMUX)}\nPANE_ENV=(${arr})\n${how} -d -s ${name} \${PANE_ENV[@]+"\${PANE_ENV[@]}"} /bin/sh -c 'printf %s "$PATH" > "$1"' x ${JSON.stringify(out)}\n`;
  // A bare environment with no TMUX, so the client is outside any session, as the supervisor's launchd job is.
  execFileSync('/bin/bash', ['-c', script], { encoding: 'utf8', env: { PATH: CLIENT_PATH, HOME: SANDBOX } });
  const until = Date.now() + 5000;
  while (Date.now() < until) {
    try { const s = fs.readFileSync(out, 'utf8'); if (s) return s; } catch { /* not yet */ }
    spawnSync('/bin/sleep', ['0.1']);
  }
  assert.fail(`the pane ${name} never wrote its PATH`);
}

// One long-lived session holds the private server open, so a test never meets a server that is shutting down after the
// previous pane exited. The running-server test ends it, so it covers only the tests before that one; the running-server
// and fresh-server tests make their own server, and a test added after them starts from none.
test.before(() => { if (realTmux && !SKIP) priv(['new-session', '-d', '-s', 'hold', '/bin/sleep', '600']); });
test.after(() => { if (realTmux) killPriv(); });

test('the supervisor defines both functions and makes every pane through tmux_new_session', () => {
  assert.ok(grab('pane_path_of_env') && grab('tmux_new_session'), 'pane_path_of_env or tmux_new_session is not defined');
  const code = SUP.split('\n').filter((l) => !/^\s*#/.test(l));
  const direct = code.filter((l) => /\bnew-session\b/.test(l) && !/\btmux_new_session\b/.test(l));
  assert.equal(direct.length, 1, `new-session is called directly outside tmux_new_session: ${direct.join(' | ')}`);
  // A pane made any other way gets the client's PATH the same way, and none goes through tmux_new_session.
  const others = code.filter((l) => /\b(new-window|split-window|respawn-pane|respawn-window)\b/.test(l));
  assert.deepEqual(others, [], `a pane made outside new-session: ${others.join(' | ')}`);
  assert.ok(code.filter((l) => /\btmux_new_session -d /.test(l)).length >= 2, 'the launch pane and the Antigravity pane are not both made through tmux_new_session');
});

test('CONTROL: on this tmux, -e PATH= alone does not reach the pane, so the test can tell the two apart', { skip: SKIP }, () => {
  const got = paneReads('"$TMUX_BIN" new-session', ['-e', 'PATH=/given:/usr/bin:/bin']);
  assert.notEqual(got, '/given:/usr/bin:/bin', 'this tmux honours -e PATH; the test below proves nothing here');
  assert.equal(got, CLIENT_PATH, 'the pane did not get the client PATH either');
});

test('a pane made by tmux_new_session gets the PATH its PANE_ENV names', { skip: SKIP }, () => {
  assert.equal(paneReads('tmux_new_session', ['-e', 'KOSMOS_X=1', '-e', 'PATH=/given:/usr/bin:/bin']), '/given:/usr/bin:/bin');
});

test('the last -e PATH= wins, as tmux would read a repeated -e', { skip: SKIP }, () => {
  assert.equal(paneReads('tmux_new_session', ['-e', 'PATH=/first:/usr/bin', '-e', 'PATH=/second:/usr/bin:/bin']), '/second:/usr/bin:/bin');
});

test('with no -e PATH=, the pane keeps the PATH it got before', { skip: SKIP }, () => {
  assert.equal(paneReads('tmux_new_session', ['-e', 'KOSMOS_X=1']), CLIENT_PATH);
  assert.equal(paneReads('tmux_new_session', []), CLIENT_PATH, 'an empty PANE_ENV under set -u failed or changed the PATH');
});

test('the supervisor\'s own PATH is unchanged after making a pane', { skip: SKIP }, () => {
  const out = path.join(SANDBOX, 'after.out');
  const script = `set -u\n${FNS}\nTMUX_BIN=${JSON.stringify(TMUX)}\nPANE_ENV=(-e PATH=/given)\ntmux_new_session -d -s after /bin/sleep 1 || exit 9\nprintf %s "$PATH" > ${JSON.stringify(out)}\n`;
  execFileSync('/bin/bash', ['-c', script], { env: { PATH: CLIENT_PATH, HOME: SANDBOX } });
  assert.equal(fs.readFileSync(out, 'utf8'), CLIENT_PATH);
});

test('the codex, gemini and grok arm hands its pane this job\'s PATH plus node; claude\'s is untouched', { skip: SKIP }, () => {
  const m = SUP.match(/\n  if \[ -n "\$\{NODE_BIN:-\}" \] && \{ \[ "\$RUNNER" = codex \] \|\| \[ "\$RUNNER" = gemini \] \|\| \[ "\$RUNNER" = grok \]; \}; then\n[\s\S]*?\n  fi\n/);
  assert.ok(m, 'the codex/gemini/grok node arm is gone from the supervisor');
  const run = (runner) => execFileSync('/bin/bash', ['-c', `set -u\n${FNS}\nPANE_ENV=()\nRUNNER=${runner}\nNODE_BIN=/k/runtime/bin/node\n${m[0]}\npane_path_of_env`],
    { encoding: 'utf8', env: { PATH: '/job/bin::rel:/usr/bin:/bin', HOME: SANDBOX } });
  for (const r of ['codex', 'gemini', 'grok']) assert.equal(run(r), '/job/bin:/usr/bin:/bin:/k/runtime/bin', `${r}: not this job's absolute PATH plus node`);
  assert.equal(run('claude'), '', 'CONTROL: a claude pane was given a PATH by the node arm');
});

test('on a tmux server that is already running (started with another PATH), the pane still gets the PATH PANE_ENV names', { skip: SKIP }, () => {
  // Every pane above exits at once, so each of those tests may start a fresh server. In production the server is
  // usually running already: hold one open with a different PATH, then make the pane.
  killPriv();   // a fresh private server, started by the keeper below
  const keeper = priv(['new-session', '-d', '-s', 'keeper', '/bin/sleep', '30'], { PATH: '/server-only:/usr/bin:/bin', HOME: SANDBOX });
  assert.equal(keeper.status, 0, `fixture: the keeper did not start (status ${keeper.status}): ${(keeper.stderr || '').trim() || String(keeper.error || '')}`);
  try {
    assert.equal(priv(['show-environment', '-g', 'PATH']).stdout.trim(), 'PATH=/server-only:/usr/bin:/bin', 'fixture: the keeper did not start the server with its PATH');
    assert.equal(paneReads('tmux_new_session', ['-e', 'PATH=/given:/usr/bin:/bin']), '/given:/usr/bin:/bin');
    assert.equal(paneReads('tmux_new_session', []), CLIENT_PATH, 'with no -e PATH= the pane did not keep the client PATH on a running server');
  } finally {
    priv(['kill-session', '-t', '=keeper']);
  }
});

test('on a fresh tmux server (this new-session starts it), the pane gets the PATH PANE_ENV names', { skip: SKIP }, () => {
  killPriv();
  assert.notEqual(priv(['list-sessions']).status, 0, 'fixture: the private server is still running');
  assert.equal(paneReads('tmux_new_session', ['-e', 'PATH=/fresh:/usr/bin:/bin']), '/fresh:/usr/bin:/bin');
});

// kosmos#10231 met this change: a claude pane also needs the tool folder (~/.bun/bin), and under the token-only guard its
// PATH is the cleaned list handed over by tmux_new_session. The supervisor's own three lines are run here, taken from
// its text, and the PATH is read from a real pane.
test('a guarded claude pane really gets the tool folder, once, last, and only absolute entries', { skip: SKIP }, () => {
  const own = SUP.match(/\nif \[ "\$RUNNER" = claude \]; then (PATH="\$\(with_tool_dirs "\$PATH"\)"; export PATH); fi\n/);
  const guard = SUP.match(/\n\s+(_guard_path="\$PATH")\n\s+(_guard_path="\$\(abs_path_only "\$\(with_tool_dirs "\$_guard_path"\)" "\$WORKDIR"\)")\n/);
  assert.ok(own && guard, 'the supervisor no longer builds the guarded pane PATH with the lines this test runs');
  const home = fs.mkdtempSync(path.join(SANDBOX, 'home-')); const bun = path.join(home, '.bun', 'bin'); fs.mkdirSync(bun, { recursive: true });
  const work = fs.mkdtempSync(path.join(SANDBOX, 'work-'));
  const reads = (lines, clientPath) => {
    const name = `g${++n}`; const out = path.join(SANDBOX, `${name}.out`);
    const script = `set -u\n${FNS}${grab('with_tool_dirs')}\nTMUX_BIN=${JSON.stringify(TMUX)}\nWORKDIR=${JSON.stringify(work)}\nPANE_ENV=()\n${lines.join('\n')}\n`
      + `tmux_new_session -d -s ${name} \${PANE_ENV[@]+"\${PANE_ENV[@]}"} /bin/sh -c 'printf %s "$PATH" > "$1"' x ${JSON.stringify(out)}\n`;
    execFileSync('/bin/bash', ['-c', script], { encoding: 'utf8', env: { PATH: clientPath, HOME: home } });
    const until = Date.now() + 5000;
    while (Date.now() < until) { try { const t = fs.readFileSync(out, 'utf8'); if (t) return t; } catch { /* not yet */ } spawnSync('/bin/sleep', ['0.1']); }
    assert.fail(`the pane ${name} never wrote its PATH`);
  };
  const DIRTY = '/usr/bin::rel/bin:/bin:.';   // an empty entry, a relative one and "."
  const hand = 'PANE_ENV+=(-e "PATH=$_guard_path")';
  const got = reads([own[1], guard[1], guard[2], hand], DIRTY).split(':');
  assert.deepEqual(got, ['/usr/bin', '/bin', bun], 'the person\'s folders first, the tool folder last and once, nothing empty or relative');
  // Unguarded: no -e PATH=, so the pane inherits this job's PATH, tool folder included (and its other entries as they were).
  assert.equal(reads([own[1]], DIRTY), DIRTY + ':' + bun);
  // CONTROL: without the supervisor's own with_tool_dirs line and the one inside the guard's, the folder is not there.
  assert.deepEqual(reads([guard[1], guard[2].replace('$(with_tool_dirs "$_guard_path")', '$_guard_path'), hand], DIRTY).split(':'), ['/usr/bin', '/bin']);
  // CONTROL: handed over by -e alone (plain new-session), the cleaned list never reaches the pane.
  const plain = reads([own[1], guard[1], guard[2], hand, 'tmux_new_session() { "$TMUX_BIN" new-session "$@"; }'], DIRTY);
  assert.equal(plain, DIRTY + ':' + bun);
});
