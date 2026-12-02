'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * #2955: an agent's supervisor reads through the tmux that can read the live server.
 *
 * Measured on Agent1s, 2026-10-01 13:42: the fleet's Homebrew tmux 3.6a owned the socket and Kosmos's bundled 3.5a
 * could read nothing ("server exited unexpectedly"). Each agent's launchd job carries the tmux path it was made with,
 * and plists are never rewritten, so the supervisor asks at start: if its tmux meets the version wall, the first other
 * tmux that can LIST the server wins (and goes first on PATH). The board does the same (engine/status.js tmuxRepick).
 * With no server, or any other answer, the baked path stays. Runs the shipped function, lifted out of the script.
 */
const test = require('node:test');
const SKIP_POSIX_SUPERVISOR = require('./test-support/skip-on-win32').skipOnWin32('it runs the Mac and Linux supervisor (bin/agent-supervisor.sh) functions through /bin/bash by an absolute POSIX path, with #!/bin/sh fake tmux run by their shebang line; a Windows agent runs under its own per-turn supervisor, with no tmux');   // kosmos#8378
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const nodePath = require('node:path');
const { execFileSync } = require('node:child_process');

const SUP = fs.readFileSync(nodePath.join(__dirname, 'bin', 'agent-supervisor.sh'), 'utf8');

function fn() {
  const at = SUP.indexOf('_kosmos_supervisor_tmux() {');
  assert.notEqual(at, -1, 'the supervisor\'s tmux reader moved or was renamed; re-point this test');
  const end = SUP.indexOf('\n}\n', at);
  const call = SUP.indexOf('\n_kosmos_supervisor_tmux ', end);
  const firstLook = SUP.indexOf('while "$TMUX_BIN" has-session', end);
  assert.ok(call !== -1 && call < firstLook, 'the reader is not called before the supervisor\'s first look');
  return SUP.slice(at, end + 3);
}
function sandbox() {
  const sb = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'supreader-'));
  const fake = (name, body) => { const d = nodePath.join(sb, name); fs.mkdirSync(d); const f = nodePath.join(d, 'tmux'); fs.writeFileSync(f, '#!/bin/sh\n' + body + '\n'); fs.chmodSync(f, 0o755); return f; };
  return {
    sb,
    wall: fake('wall', 'echo "server exited unexpectedly" >&2; exit 1'),
    mismatch: fake('mismatch', 'echo "protocol version mismatch (client 8, server 7)" >&2; exit 1'),
    perm: fake('perm', 'echo "error connecting to /tmp/tmux-501/default (Permission denied)" >&2; exit 1'),
    none: fake('none', 'echo "no server running on /tmp/tmux-501/default" >&2; exit 1'),
    lists: fake('lists', 'exit 0'),
  };
}
/** TMUX_BIN and PATH after the reader, from a baked tmux and a list of known places. */
function run(baked, known, own, noSocket, scriptPath, pathTmux) {
  // set -u, as the script runs (bin/agent-supervisor.sh sets it): an unbound variable in the function must fail here.
  const script = `set -u\nsay() { :; }\nSESSION=a\nTMUX_BIN=${JSON.stringify(baked)}\n${fn()}\n_kosmos_supervisor_tmux\nprintf '%s\\n%s' "$TMUX_BIN" "$PATH"`;
  // Hermetic: an empty directory first and /bin (no tmux on any runner), so `command -v tmux` finds nothing real.
  const empty = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'supreader-path-'));
  // A socket on disk, as on Agent1s: 3.5a's wall words mean the wall only with one (with none they are its serverless voice).
  const sock = nodePath.join(empty, 'sock');
  if (!noSocket) { fs.mkdirSync(nodePath.join(sock, 'tmux-' + process.getuid()), { recursive: true }); fs.writeFileSync(nodePath.join(sock, 'tmux-' + process.getuid(), 'default'), ''); }
  if (pathTmux) { fs.copyFileSync(pathTmux, nodePath.join(empty, 'tmux')); fs.chmodSync(nodePath.join(empty, 'tmux'), 0o755); }
  const env = { PATH: `${empty}:/bin:/usr/bin`, TMUX_TMPDIR: sock, KOSMOS_TMUX_KNOWN: known.join(' ') };
  if (own !== 'real') env.KOSMOS_TMUX_OWN = own || nodePath.join(empty, 'no-own-tmux');
  // $0 is the script's path, as under launchd (bash -c script NAME sets it).
  const out = execFileSync('/bin/bash', ['-c', script, scriptPath || nodePath.join(empty, 'agent-supervisor.sh')], { encoding: 'utf8', env });
  fs.rmSync(empty, { recursive: true, force: true });
  const [bin, p] = out.split('\n');
  return { bin, path: p };
}

test('#2955: at the version wall the supervisor reads through a tmux that can list the server, PATH included', { skip: SKIP_POSIX_SUPERVISOR }, () => {
  const t = sandbox();
  for (const baked of [t.wall, t.mismatch]) {
    const r = run(baked, [t.wall, t.lists]);
    assert.equal(r.bin, t.lists, 'the supervisor stayed on a tmux that cannot read the server: ' + baked);
    assert.ok(r.path.startsWith(nodePath.dirname(t.lists) + ':'), 'a bare tmux in the pane would still find the old one first');
  }
  fs.rmSync(t.sb, { recursive: true, force: true });
});
test('#2955: a working tmux, no server, or any other refusal keeps the baked path (Kosmos keeps its own tmux)', { skip: SKIP_POSIX_SUPERVISOR }, () => {
  const t = sandbox();
  assert.equal(run(t.lists, [t.wall]).bin, t.lists, 'a tmux that reads the server was replaced');
  assert.equal(run(t.none, [t.lists]).bin, t.none, 'with no server, the bundle was swapped for a system tmux (a brew upgrade could then pull it)');
  assert.equal(run(t.perm, [t.lists]).bin, t.perm, 'a permission refusal was taken as the version wall');
  assert.equal(run(t.wall, [t.mismatch, nodePath.join(t.sb, 'missing')]).bin, t.wall, 'a tmux that cannot list was taken');
  fs.rmSync(t.sb, { recursive: true, force: true });
});
test('#2955: Kosmos\'s own tmux is always a candidate, so a job baked with another follows the server back to it', { skip: SKIP_POSIX_SUPERVISOR }, () => {
  const t = sandbox();
  assert.equal(run(t.wall, [], t.lists).bin, t.lists, 'a server Kosmos\'s own tmux can read was left unread');
  fs.rmSync(t.sb, { recursive: true, force: true });
});
test('#2955: with no socket on disk, 3.5a\'s serverless words start no search (a clean Mac at every agent start)', { skip: SKIP_POSIX_SUPERVISOR }, () => {
  const t = sandbox();
  assert.equal(run(t.wall, [t.lists], null, true).bin, t.wall, 'a clean Mac searched for and switched to another tmux');
  assert.equal(run(t.mismatch, [t.lists], null, true).bin, t.lists, 'the explicit protocol-mismatch wording needs no socket check');
  fs.rmSync(t.sb, { recursive: true, force: true });
});
test('#2955: with no seam, the installed supervisor finds Kosmos\'s own tmux through the engine-path pointer', { skip: SKIP_POSIX_SUPERVISOR }, () => {
  /* The layout as installed (measured on Agent1s): the copy that runs is Application Support/Kosmos/bin/agent-
     supervisor.sh with engine-path beside it naming <KOSMOS_HOME>/app/engine; the bundle is <KOSMOS_HOME>/tmux/bin/tmux.
     No KOSMOS_TMUX_OWN: this is the derivation production uses. */
  const t = sandbox();
  const supDir = nodePath.join(t.sb, 'support', 'bin');
  const home = nodePath.join(t.sb, 'kosmos');
  fs.mkdirSync(supDir, { recursive: true });
  fs.mkdirSync(nodePath.join(home, 'app', 'engine'), { recursive: true });
  fs.mkdirSync(nodePath.join(home, 'tmux', 'bin'), { recursive: true });
  const bundled = nodePath.join(home, 'tmux', 'bin', 'tmux');
  fs.writeFileSync(bundled, '#!/bin/sh\nexit 0\n'); fs.chmodSync(bundled, 0o755);
  fs.writeFileSync(nodePath.join(supDir, 'engine-path'), nodePath.join(home, 'app', 'engine') + '\n');
  const r = run(t.wall, [], 'real', false, nodePath.join(supDir, 'agent-supervisor.sh'));
  assert.equal(r.bin, bundled, 'the installed supervisor could not find Kosmos\'s own tmux (or found it by an unnormalized path)');
  fs.rmSync(nodePath.join(supDir, 'engine-path'));
  assert.equal(run(t.wall, [], 'real', false, nodePath.join(supDir, 'agent-supervisor.sh')).bin, t.wall, 'control: with no pointer and nothing beside the script, nothing is found');
  fs.rmSync(t.sb, { recursive: true, force: true });
});
test('#2955: the pointer the supervisor reads is the engine directory (what create.js writes)', () => {
  const create = fs.readFileSync(nodePath.join(__dirname, 'engine', 'create.js'), 'utf8');
  assert.match(create, /const ptrDest = path\.join\(path\.dirname\(dest\), 'engine-path'\);[\s\S]{0,200}fs\.writeFileSync\(ptrStaging, `\$\{__dirname\}\\n`\);/,
    'engine-path no longer names the engine directory, so <it>/../../tmux/bin/tmux is not Kosmos\'s own tmux');
});
test('#2955: a baked tmux that is gone (a removed Homebrew) is replaced: by one that can read the server, else by Kosmos\'s own', { skip: SKIP_POSIX_SUPERVISOR }, () => {
  const t = sandbox();
  const gone = nodePath.join(t.sb, 'removed', 'tmux');
  assert.equal(run(gone, [t.wall, t.lists], t.none).bin, t.lists, 'a tmux that can read the server was not taken for a removed one');
  assert.equal(run(gone, [t.wall], t.none).bin, t.none, 'with no server to list, Kosmos\'s own was not taken for a removed tmux');
  assert.equal(run(gone, [t.wall], nodePath.join(t.sb, 'no-own')).bin, gone, 'control: with nothing runnable, the baked path stays');
  fs.rmSync(t.sb, { recursive: true, force: true });
});
test('#2955: the supervisor tries the board\'s order (known places, Kosmos\'s own, then its PATH tmux), so both take the same one', { skip: SKIP_POSIX_SUPERVISOR }, () => {
  const t = sandbox();
  // A PATH tmux and a known one can both read the server: the known one wins, as on the board.
  const r = run(t.wall, [t.lists], null, false, null, t.lists);
  assert.equal(r.bin, t.lists, 'the supervisor took its PATH tmux over the known place the board takes');
  assert.ok(!r.bin.includes('supreader-path-'), 'the PATH tmux won');
  fs.rmSync(t.sb, { recursive: true, force: true });
});
test('#2955: a bare tmux name is looked up on PATH, not taken for a tmux that is gone', { skip: SKIP_POSIX_SUPERVISOR }, () => {
  const t = sandbox();
  // The PATH tmux works (it says there is no server); Kosmos's own could list. Taken for missing, the name would be
  // swapped for Kosmos's own: it must stay the PATH tmux.
  const r = run('tmux', [], t.lists, false, null, t.none);
  assert.ok(r.bin.endsWith('/tmux') && r.bin.includes('supreader-path-'), 'a bare name was replaced as if missing: ' + r.bin);
  fs.rmSync(t.sb, { recursive: true, force: true });
});

/* #2955 review 14: the wall met AFTER the start (a newer tmux took the server while the agent ran) is not "gone":
   two answers of 1 retire the run's token, and the wall's 1 would retire a LIVE agent's. */
function answerFn() {
  const at = SUP.indexOf('_kosmos_session_answer() {');
  assert.notEqual(at, -1, 'the session-answer helper moved; re-point this test');
  return SUP.slice(at, SUP.indexOf('\n}\n', at) + 3);
}
function answer(body, withSocket) {
  const sb = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'supanswer-'));
  const f = nodePath.join(sb, 'tmux'); fs.writeFileSync(f, '#!/bin/sh\n' + body + '\n'); fs.chmodSync(f, 0o755);
  const sock = nodePath.join(sb, 'sock');
  if (withSocket) { fs.mkdirSync(nodePath.join(sock, 'tmux-' + process.getuid()), { recursive: true }); fs.writeFileSync(nodePath.join(sock, 'tmux-' + process.getuid(), 'default'), ''); }
  const out = execFileSync('/bin/bash', ['-c', `set -u\nTMUX_BIN=${JSON.stringify(f)}\nTARGET=a\n${answerFn()}\n_kosmos_session_answer`], { encoding: 'utf8', env: { PATH: '/bin:/usr/bin', TMUX_TMPDIR: sock } });
  fs.rmSync(sb, { recursive: true, force: true });
  return out.trim();
}
test('#2955: the end-of-run check reads the version wall as "wall", never as gone (a live agent keeps its token)', { skip: SKIP_POSIX_SUPERVISOR }, () => {
  assert.equal(answer('echo "server exited unexpectedly" >&2; exit 1', true), 'wall', 'the wall was read as the session gone');
  assert.equal(answer('echo "protocol version mismatch (client 8, server 7)" >&2; exit 1', false), 'wall');
  // Controls: a real "no such session", no server at all, and 3.5a's serverless voice with no socket are all 1.
  assert.equal(answer('echo "can\'t find session: a" >&2; exit 1', true), '1');
  assert.equal(answer('echo "no server running on /x" >&2; exit 1', true), '1');
  assert.equal(answer('echo "server exited unexpectedly" >&2; exit 1', false), '1', 'a clean Mac with no server was read as the wall');
  assert.equal(answer('exit 0', true), '0');
  // And the gone check uses it, comparing as strings (so "wall" can never pass for 1).
  assert.match(SUP, /_rc="\$\(_kosmos_session_answer\)"\nif \[ "\$_rc" = 1 \]; then\n  sleep "\$GONE_RECHECK_SECS"\n  _rc="\$\(_kosmos_session_answer\)"\n  \[ "\$_rc" = 1 \] && _gone=1/);
  // kosmos#9574: the pause is a seam for tests, and the shipped value stays 2 s; anything but digits keeps 2.
  assert.match(SUP, /case "\$\{AGENT_WORKFORCE_GONE_RECHECK_SECS:-\}" in ''\|\*\[!0-9\]\*\|\?\?\?\?\*\) GONE_RECHECK_SECS=2 ;;/,
    'the recheck pause must default to 2 s, and only one to three digits may change it');
});

