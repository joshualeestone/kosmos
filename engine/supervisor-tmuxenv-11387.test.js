'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/*
 * kosmos#11387: an agent's supervisor that starts the tmux server must not leave its own variables (board port, tokens,
 * provider keys) in the server's global environment, where every later pane reads them. The real tmux_new_session runs
 * against a real tmux on a private socket, starting from NO server. Every value here is made up, and a pane reports only
 * the names this file asks about.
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
const grab = (name) => {
  const m = SUP.match(new RegExp(`\\n${name}\\(\\) \\{\\n[\\s\\S]*?\\n\\}\\n`));
  assert.ok(m, `${name} is gone from the supervisor`);
  return m[0];
};
const FNS = grab('pane_path_of_env') + grab('tmux_new_session');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'tmuxenv-'));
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

// What one agent's supervisor can hold and no other agent may get. The last is a name nobody has listed anywhere.
const OWN = {
  KOSMOS_PORT: '4999', GH_TOKEN: 'canary-gh', CLOUDFLARE_API_TOKEN: 'canary-cf', ANTHROPIC_API_KEY: 'canary-anthropic',
  OPENAI_API_KEY: 'canary-openai', GEMINI_API_KEY: 'canary-gemini', XAI_API_KEY: 'canary-xai',
  AGENT_WORKFORCE_DATA: '/other/board', KOSMOS_AGENT_TOKEN: 'canary-agent', CLAUDE_CONFIG_DIR: '/acct-b/claude',
  A_VARIABLE_NOBODY_LISTED: 'canary-new',
};
// What is the same for every agent on this computer. tmux keeps these, with their values.
const SHARED = {
  SSH_AUTH_SOCK: '/agent/sock', LANG: 'en_US.UTF-8', LC_PAPER: 'en_GB.UTF-8', LD_LIBRARY_PATH: '/opt/tmux/lib', TZ: 'America/Chicago', SHELL: '/bin/sh',
  XDG_RUNTIME_DIR: '/run/user/501', DBUS_SESSION_BUS_ADDRESS: 'unix:path=/run/user/501/bus',
  HTTPS_PROXY: 'http://proxy.example:3128', NODE_EXTRA_CA_CERTS: '/etc/company ca.pem', AWS_CA_BUNDLE: '/etc/company.pem',
};

// What each pane runs: it writes the variables named in its arguments, as JSON, then waits.
const REPORT = path.join(SANDBOX, 'report.js');
fs.writeFileSync(REPORT, `const fs = require('node:fs'); const [out, ...names] = process.argv.slice(2);
fs.writeFileSync(out + '.tmp', JSON.stringify(Object.fromEntries(names.filter((k) => k in process.env).map((k) => [k, process.env[k]]))));
fs.renameSync(out + '.tmp', out); setTimeout(() => {}, 30000);\n`);

let n = 0;
/* Starts a session with <how> (a bash fragment that calls new-session with "$@") from the variables <vars>, with
   PANE_ENV <paneEnv>; returns those of <ask> that its pane has. <before> is bash run first. */
function start(how, vars, ask, { paneEnv = [], before = '' } = {}) {
  const name = `s${++n}`;
  const out = path.join(SANDBOX, `${name}.json`);
  const q = (a) => `'${a.replace(/'/g, `'\\''`)}'`;
  const script = ['set -u', before, FNS, `TMUX_BIN=${q(TMUX)}`, `PANE_ENV=(${paneEnv.map(q).join(' ')})`,
    `${how} -d -s ${name} \${PANE_ENV[@]+"\${PANE_ENV[@]}"} ${[process.execPath, REPORT, out, ...ask].map(q).join(' ')}`].join('\n');
  execFileSync('/bin/bash', ['-c', script], { encoding: 'utf8', env: { ...CLEAN, ...vars } });
  const until = Date.now() + 10000;
  while (Date.now() < until) {
    if (fs.existsSync(out)) return JSON.parse(fs.readFileSync(out, 'utf8'));
    spawnSync('/bin/sleep', ['0.1']);
  }
  return assert.fail(`the pane ${name} never wrote its variables`);
}
// The server's global values, of the names asked about.
const serverGlobal = (ask) => Object.fromEntries((priv(['show-environment', '-g']).stdout || '').split('\n')
  .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]).filter(([k]) => ask.includes(k)));

test.beforeEach(() => { if (realTmux && !SKIP) killPriv(); });
test.after(() => { if (realTmux && !SKIP) killPriv(); });

test('CONTROL: on this tmux, a plain new-session that starts the server gives it every variable the client had', { skip: SKIP }, () => {
  const all = { ...OWN, ...SHARED };
  start('"$TMUX_BIN" new-session', all, []);
  for (const [k, v] of Object.entries(all)) assert.equal(serverGlobal([k])[k], v, `this tmux did not copy ${k}; the tests below prove nothing here`);
});

test('kosmos#11387: an agent that starts the server leaves none of its own variables there, nor in the next agent\'s pane', { skip: SKIP }, () => {
  const own = start('tmux_new_session', { ...OWN, ...SHARED }, ['KOSMOS_PORT'], { paneEnv: ['-e', 'KOSMOS_PORT=4999'] });
  assert.equal(own.KOSMOS_PORT, '4999', 'the agent\'s own pane lost what its supervisor hands it');
  assert.deepEqual(serverGlobal(Object.keys(OWN)), {}, 'one agent\'s variables reached the server\'s global environment');
  const kept = serverGlobal(Object.keys(SHARED));
  for (const [k, v] of Object.entries(SHARED)) assert.equal(kept[k], v, `${k} is the same for every agent and was lost`);
  const next = start('tmux_new_session', {}, [...Object.keys(OWN), 'LANG']);
  assert.deepEqual(next, { LANG: SHARED.LANG }, 'the next agent\'s pane inherited another agent\'s variables');
});

test('on a running server a pane still gets the names tmux takes from every client, such as the ssh agent', { skip: SKIP }, () => {
  start('"$TMUX_BIN" new-session', { SSH_AUTH_SOCK: '/board/sock' }, []);
  // tmux 3.7's names are added to this tmux's own list, so an older tmux is tested with them too.
  priv(['set-option', '-ga', 'update-environment', 'WAYLAND_DISPLAY XDG_CURRENT_DESKTOP XDG_SESSION_DESKTOP XDG_SESSION_TYPE']);
  // The names are this tmux's own list, read from it, so a tmux that takes another one is seen here.
  const names = priv(['show-options', '-gv', 'update-environment']).stdout.split(/\s+/).filter((s) => /^[A-Z][A-Z0-9_]*$/.test(s));
  assert.ok(names.includes('SSH_AUTH_SOCK') && names.includes('XDG_SESSION_DESKTOP'), `could not read update-environment: ${names}`);
  const vars = Object.fromEntries(names.map((k) => [k, `client-${k}`]));
  assert.deepEqual(start('tmux_new_session', vars, names), vars);
});

test('a bash without compgen still drops the four account variables (#11382), and only those', { skip: SKIP }, () => {
  const acct = { CLAUDE_CONFIG_DIR: '/b/claude', CODEX_HOME: '/b/codex', GEMINI_CLI_HOME: '/b/gemini', GROK_HOME: '/b/grok' };
  start('tmux_new_session', { ...acct, ...SHARED, GH_TOKEN: 'canary-gh' }, [], { before: 'enable -n compgen' });
  assert.deepEqual(serverGlobal([...Object.keys(acct), 'GH_TOKEN']), { GH_TOKEN: 'canary-gh' });
});

test('a provider setting that is dropped is named in the log, without its value, and nothing is said when there is none', { skip: SKIP }, () => {
  const script = ['set -u', FNS, 'PANE_ENV=()', 'SESSION=ada', 'TMUX_BIN=/usr/bin/true', 'tmux_new_session x'].join('\n');
  const run = (vars) => spawnSync('/bin/bash', ['-c', script], { encoding: 'utf8', env: { ...CLEAN, ...vars } });
  const r = run({ ANTHROPIC_API_KEY: 'canary-1', AWS_PROFILE: 'canary-2', CLAUDE_CODE_USE_BEDROCK: 'canary-3', GEMINI_API_KEY: 'canary-4',
    CLAUDE_CODE_OAUTH_TOKEN: 'canary-5', GOOGLE_APPLICATION_CREDENTIALS: 'canary-6', CLOUD_ML_REGION: 'canary-7', OPENAI_BASE_URL: 'canary-8', GH_TOKEN: 'canary-9', SESSION: 'exported', KOSMOS_PORT: '4999', ...SHARED });
  assert.equal(r.status, 0, r.stderr);
  const names = (/ada: this job's own value of these was not passed on:(.*)\n$/.exec(r.stderr) || [])[1] || '';
  assert.deepEqual(names.trim().split(' ').sort(), ['ANTHROPIC_API_KEY', 'AWS_PROFILE', 'CLAUDE_CODE_OAUTH_TOKEN', 'CLAUDE_CODE_USE_BEDROCK',
    'CLOUD_ML_REGION', 'GEMINI_API_KEY', 'GH_TOKEN', 'GOOGLE_APPLICATION_CREDENTIALS', 'OPENAI_BASE_URL'], r.stderr);
  assert.doesNotMatch(r.stdout + r.stderr, /canary/, 'a value reached the log');
  assert.equal(r.stdout, '', 'stdout is the pane id a caller reads');
  assert.equal(run({ KOSMOS_PORT: '4999', ...SHARED }).stderr, '');
});

test('the supervisor still drops the two tokens by name before the launch, for a bash without compgen (#3769)', { skip: SKIP }, () => {
  assert.match(SUP, /\n *unset CLOUDFLARE_API_TOKEN GH_TOKEN\n/);
});

test('the supervisor\'s own variables are unchanged after the call, and tmux\'s exit code comes back', { skip: SKIP }, () => {
  const seven = path.join(SANDBOX, 'exits-7');
  fs.writeFileSync(seven, '#!/bin/sh\nexit 7\n', { mode: 0o755 });
  const script = ['set -eu', FNS, 'PANE_ENV=()', `TMUX_BIN='${seven}'`, 'rc=0; tmux_new_session x || rc=$?', 'printf "%s %s" "$rc" "$KOSMOS_PORT"'].join('\n');
  assert.equal(execFileSync('/bin/bash', ['-c', script], { encoding: 'utf8', env: { ...CLEAN, ...OWN, _tmux: 'x', _name: 'x', _pp: 'x', _v: 'x', _lost: 'x' } }), '7 4999');
});
