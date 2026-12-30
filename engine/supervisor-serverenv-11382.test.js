'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/*
 * kosmos#11382: after a reboot, launchd starts every agent's supervisor at once, so an agent, not the board, usually
 * starts the tmux server. tmux copies the environment of the client that starts it into the server's global one, and
 * the supervisor's #3417 block pins every later default-account Claude pane to that global CLAUDE_CONFIG_DIR. A
 * per-account agent that started the server would put every default-account agent on its own account. The supervisor's
 * tmux_new_session runs new-session without the four account variables; this file starts from NO server, on a private
 * socket, and reads what the server and the panes really got.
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
const FNS = grab('pane_path_of_env') + grab('tmux_new_session');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'serverenv-'));
// The private server's socket, named by path in EVERY tmux call (-S), and TMUX unset for every call, so no call here
// can reach the machine's own server (kosmos#9898).
const SOCK = path.join(SANDBOX, 't.sock');
assert.ok(SOCK.length < 100, `the socket path is too long for a Unix socket: ${SOCK}`);
const CLEAN = { PATH: '/usr/bin:/bin', HOME: SANDBOX };
const priv = (args) => spawnSync(realTmux, ['-S', SOCK, '-f', '/dev/null', ...args], { encoding: 'utf8', timeout: 10000, env: CLEAN });
const { killServerAt } = require('../test-support/tmux-kill');
const serverGone = () => {
  const r = priv(['list-sessions']);
  return r.status !== 0 && /no server running|No such file or directory|Connection refused/.test(r.stderr || '');
};
const killPriv = () => {
  try { killServerAt(realTmux, SOCK, { env: CLEAN, stdio: 'ignore', timeout: 10000 }); } catch (e) { if (/refusing/.test(e.message)) throw e; }
  const until = Date.now() + 5000;
  while (!serverGone()) {
    if (Date.now() > until) assert.fail('the private tmux server is still there 5 s after it was ended');
    spawnSync('/bin/sleep', ['0.1']);
  }
};
const TMUX = path.join(SANDBOX, 'tmux');
fs.writeFileSync(TMUX, `#!/bin/sh\nunset TMUX TMUX_PANE\nexec ${realTmux} -S '${SOCK}' -f /dev/null "$@"\n`, { mode: 0o755 });

// A per-account agent's supervisor environment, as its plist sets it (one account variable per runner).
const ACCOUNT = { CLAUDE_CONFIG_DIR: '/acct-b/claude', CODEX_HOME: '/acct-b/codex', GEMINI_CLI_HOME: '/acct-b/gemini', GROK_HOME: '/acct-b/grok' };
const VARS = Object.keys(ACCOUNT);

/* Starts session <name> with <how> (a bash fragment that calls new-session with "$@") from an environment holding <env>,
   with PANE_ENV <paneEnv>; the pane writes its four account variables (each its value, or "unset"), one per line, to a
   file, which is returned. kosmos#12001: it writes a temp file and renames it, so the file only ever appears whole: a
   shell's printf may write it in more than one piece, and a read between them returned two lines of four. */
let n = 0;
function start(how, env, paneEnv) {
  const name = `s${++n}`;
  const out = path.join(SANDBOX, `${name}.out`);
  const arr = paneEnv.map((a) => `'${a.replace(/'/g, `'\\''`)}'`).join(' ');
  const script = `set -u\n${FNS}\nTMUX_BIN=${JSON.stringify(TMUX)}\nPANE_ENV=(${arr})\n${how} -d -s ${name} \${PANE_ENV[@]+"\${PANE_ENV[@]}"} /bin/sh -c 'printf "%s\\n%s\\n%s\\n%s" "\${CLAUDE_CONFIG_DIR-unset}" "\${CODEX_HOME-unset}" "\${GEMINI_CLI_HOME-unset}" "\${GROK_HOME-unset}" > "$1.tmp" && mv "$1.tmp" "$1"; sleep 30' x ${JSON.stringify(out)}\n`;
  execFileSync('/bin/bash', ['-c', script], { encoding: 'utf8', env: { ...CLEAN, ...env } });
  const until = Date.now() + 5000;
  while (Date.now() < until) {
    try { const s = fs.readFileSync(out, 'utf8'); if (s) return s; } catch { /* not yet */ }
    spawnSync('/bin/sleep', ['0.1']);
  }
  return assert.fail(`the pane ${name} never wrote its CLAUDE_CONFIG_DIR`);
}
// The server's global value of each account variable: its value, or null when the server does not hold it.
const serverGlobal = () => Object.fromEntries(VARS.map((v) => {
  const r = priv(['show-environment', '-g', v]);
  const m = (r.stdout || '').match(new RegExp(`^${v}=(.*)$`, 'm'));
  return [v, m ? m[1] : null];
}));

test.beforeEach(() => { if (realTmux && !SKIP) killPriv(); });
test.after(() => { if (realTmux) killPriv(); });

test('tmux_new_session runs new-session without the four account variables', () => {
  const fn = grab('tmux_new_session');
  assert.ok(fn, 'tmux_new_session is gone from the supervisor');
  for (const v of VARS) assert.match(fn, new RegExp(`unset [^\\n]*\\b${v}\\b`), `${v} is not unset before new-session`);
});

test('CONTROL: on this tmux, a plain new-session that starts the server gives it the client\'s account variables', { skip: SKIP }, () => {
  start('"$TMUX_BIN" new-session', ACCOUNT, []);
  assert.deepEqual(serverGlobal(), ACCOUNT, 'this tmux did not copy the client environment; the test below proves nothing here');
});

test('kosmos#11382: a per-account agent that starts the server does not give it its account', { skip: SKIP }, () => {
  // The forwarding loop hands each runner's account to its pane by -e; all four here, so a pane that lost any one shows.
  const own = start('tmux_new_session', ACCOUNT, VARS.flatMap((v) => ['-e', `${v}=${ACCOUNT[v]}`]));
  assert.equal(own, VARS.map((v) => ACCOUNT[v]).join('\n'), 'the agent\'s own pane lost an account variable');
  assert.deepEqual(serverGlobal(), Object.fromEntries(VARS.map((v) => [v, null])), 'an account variable reached the server\'s global environment');
  // A default-account agent started next (no -e, the supervisor's case when its plist names no account) reads none.
  assert.equal(start('tmux_new_session', {}, []), 'unset\nunset\nunset\nunset', 'a default-account pane inherited another agent\'s account');
});

test('on a running server tmux_new_session changes nothing the board set: its global value stays', { skip: SKIP }, () => {
  // The board started the server under an account (the #3417 case, deliberate on some machines): that global stays.
  start('"$TMUX_BIN" new-session', { CLAUDE_CONFIG_DIR: '/board-acct' }, []);
  assert.equal(start('tmux_new_session', ACCOUNT, ['-e', `CLAUDE_CONFIG_DIR=${ACCOUNT.CLAUDE_CONFIG_DIR}`]).split('\n')[0], ACCOUNT.CLAUDE_CONFIG_DIR);
  assert.equal(serverGlobal().CLAUDE_CONFIG_DIR, '/board-acct', 'the board\'s global value changed');
});
