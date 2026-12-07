'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#9838 slice 2a: on a Kosmos Cloud box the tunnel's identity is in /var/lib/kosmos-tunnel, outside the home, so
   the uninstall's retire (#793) must sign with THAT key, or the box's address stays held. These run setup.sh's own
   lines (cut from the shipped file, with its bounded wait, kosmos#8388) under /bin/sh with set -eu, against a
   stand-in engine/remote.js. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const SKIP_POSIX_SETUP = require('./test-support/skip-on-win32').skipOnWin32('it runs install/setup.sh lines through a POSIX shell');

const SETUP = fs.readFileSync(path.join(__dirname, 'install', 'setup.sh'), 'utf8');
const LINES = (() => {
  const from = SETUP.indexOf('      _remote_state="$_support/remote"\n');
  const to = SETUP.indexOf('      _tunnel="$KOSMOS_HOME/app/bin/kosmos-tunnel"\n', from);
  return from > -1 && to > from ? SETUP.slice(from, to) : null;
})();
const WAIT = (() => {
  const m = SETUP.match(/\n(_kosmos_wait_bounded\(\) \{\n[\s\S]*?\n\}\n)/);
  return m ? m[1] : null;
})();

/* answer: what the stand-in remote.stateDir() gives, or 'throws' / 'hangs'. before: shell lines run first. */
function run(answer, before = '', osName = 'Linux', cloudThere = true) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-retire9838-'));
  const home = path.join(root, 'kosmos');
  fs.mkdirSync(path.join(home, 'runtime', 'bin'), { recursive: true });
  fs.mkdirSync(path.join(home, 'app', 'engine'), { recursive: true });
  fs.symlinkSync(process.execPath, path.join(home, 'runtime', 'bin', 'node'));
  /* The note reads the folder's path from tunnelstate.js's own `const CLOUD_DIR = '...';` line (one copy, review 7):
     here a temp folder, there or not as asked. The node ask compares against the export, the real path. */
  const cloudDir = path.join(root, 'var-lib-kosmos-tunnel');
  if (cloudThere) fs.mkdirSync(cloudDir);
  if (answer !== 'oldengine') fs.writeFileSync(path.join(home, 'app', 'engine', 'tunnelstate.js'), `const CLOUD_DIR = '${cloudDir}';\nexports.CLOUD_DIR = "/var/lib/kosmos-tunnel";\n`);
  fs.writeFileSync(path.join(home, 'app', 'engine', 'remote.js'),
    answer === 'noisy' ? 'console.log("/elsewhere/remote"); exports.stateDir = () => "/var/lib/kosmos-tunnel";\n'
      : answer === 'throws' ? 'throw new Error("no engine");\n'
      // Blocks 60 s, THEN gives the Cloud folder: an unbounded wait shows as both the time and the answer.
      : answer === 'hangs' ? 'exports.stateDir = () => { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 60000); return "/var/lib/kosmos-tunnel"; };\n'
        : `exports.stateDir = () => ${JSON.stringify(answer)};\n`);
  const support = path.join(root, 'support');
  const bin = path.join(root, 'fakebin'); fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, 'uname'), `#!/bin/sh\nprintf '%s\\n' ${osName}\n`, { mode: 0o755 });
  const script = `set -eu\ninfo() { printf 'INFO %s\\n' "$*"; }\n${WAIT}${before}_support=${JSON.stringify(support)}\n${LINES}printf 'STATE=%s\\n' "$_remote_state"\n`;
  const t0 = Date.now();
  const r = spawnSync('/bin/sh', ['-c', script], { encoding: 'utf8', timeout: 90000,
    env: { PATH: `${bin}:/usr/bin:/bin`, KOSMOS_HOME: home, KOSMOS_UNINSTALL_NODE_SECONDS: '1', TMPDIR: root } });
  return { r, took: Date.now() - t0, state: (r.stdout.match(/^STATE=(.*)$/m) || [])[1], support, said: /^INFO note: could not check whether this computer keeps its Plus key/m.test(r.stdout) };
}

test('#9838 the cut lines are there, before the retire', () => {
  assert.ok(LINES, 'the lines that choose the state folder moved; this test must follow them');
  assert.ok(WAIT, 'setup.sh no longer has _kosmos_wait_bounded');
  assert.ok(SETUP.indexOf(LINES) < SETUP.indexOf('"$_tunnel" retire --state-dir "$_remote_state"'));
});

test('#9838 a Cloud box retires with the identity outside the home', { skip: SKIP_POSIX_SETUP }, () => {
  const { r, state, said } = run('/var/lib/kosmos-tunnel');
  assert.equal(r.status, 0, r.stderr);
  assert.equal(state, '/var/lib/kosmos-tunnel');
  assert.equal(said, false, 'asked and answered: nothing to say');
});

test('#9838 a line the engine prints while it loads does not read as the answer, and the tagged one still does', { skip: SKIP_POSIX_SETUP }, () => {
  const { r, state } = run('noisy');
  assert.equal(r.status, 0, r.stderr);
  assert.equal(state, '/var/lib/kosmos-tunnel');
});

test('#9838 anything else keeps the folder the uninstall always used', { skip: SKIP_POSIX_SETUP }, () => {
  for (const answer of ['/elsewhere/remote', '/var/lib/kosmos-tunnel/x', '']) {
    const { r, state, support, said } = run(answer);
    assert.equal(r.status, 0, answer + ': ' + r.stderr);
    assert.equal(state, path.join(support, 'remote'), JSON.stringify(answer));
    assert.equal(said, false, JSON.stringify(answer) + ': asked, and not a Cloud box: nothing to say');
  }
  const failed = run('throws');
  assert.equal(failed.state, path.join(failed.support, 'remote'));
  assert.equal(failed.said, true, 'the engine could not be asked and the usual folder has no key: said (review 3)');
  assert.equal(run('throws', '', 'Darwin').said, false, 'a Mac has nothing outside to miss: not said (review 4)');
  assert.equal(run('throws', '', 'Linux', false).said, false, 'Linux with no folder outside: nothing outside to miss, not said (review 7)');
  const mac = run('/var/lib/kosmos-tunnel', '', 'Darwin');
  assert.equal(mac.state, path.join(mac.support, 'remote'), 'a Mac does not ask the engine at all (review 6)');
  const old = run('oldengine');
  assert.equal(old.r.status, 0, old.r.stderr);
  assert.equal(old.state, path.join(old.support, 'remote'));
  assert.equal(old.said, false, 'an engine with no tunnelstate.js never wrote outside the home: not said (review 5)');
});

test('#9838 a node that never answers is stopped at the limit, and the usual folder kept', { skip: SKIP_POSIX_SETUP }, () => {
  const { r, state, support, took, said } = run('hangs');
  assert.equal(r.status, 0, r.stderr);
  assert.ok(took < 10000, 'waited ' + took + ' ms on a node that never answers (limit 1 s)');
  assert.equal(state, path.join(support, 'remote'));
  assert.equal(said, true, 'stopped: said');
});

test('#9838 not asked at all after an earlier node step was stopped', { skip: SKIP_POSIX_SETUP }, () => {
  for (const flag of ['_unwire_stopped', '_gw_stopped']) {
    const { r, state, support, said } = run('/var/lib/kosmos-tunnel', `${flag}=yes\n`);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(state, path.join(support, 'remote'), flag);
    assert.equal(said, true, flag + ': not asked: said');
  }
  assert.equal(run('/var/lib/kosmos-tunnel', '_other_flag=yes\n').state, '/var/lib/kosmos-tunnel', 'CONTROL: another flag, asked');
});

test('the shipped tunnelstate.js has the line the note reads its folder from (review 7)', () => {
  const real = fs.readFileSync(path.join(__dirname, 'engine', 'tunnelstate.js'), 'utf8');
  const m = real.match(/^const CLOUD_DIR = '(\/[^']*)';$/m);
  assert.ok(m, 'setup.sh reads the folder from this line; it moved');
  assert.equal(m[1], require('./engine/tunnelstate').CLOUD_DIR);
});

/* The removal after a retire: the Cloud folder is emptied through a link, never only the link taken (review 7). */
const REMOVE = (() => {
  const from = SETUP.indexOf('        if [ -n "${_remote_cloud:-}" ]; then\n          # The Cloud folder is emptied');
  const to = SETUP.indexOf('\n        fi\n', from);
  return from > -1 && to > from ? SETUP.slice(from, to + '\n        fi\n'.length) : null;
})();

test('the Cloud folder is emptied through a link after a retire; the home folder is removed as before (review 7)', { skip: SKIP_POSIX_SETUP }, () => {
  assert.ok(REMOVE, 'the removal lines moved; this test must follow them');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-remove9838-'));
  const target = path.join(root, 'target'); fs.mkdirSync(target);
  for (const f of ['mac_key', 'tls.key', '.hidden']) fs.writeFileSync(path.join(target, f), 'x');
  fs.mkdirSync(path.join(target, 'sub')); fs.writeFileSync(path.join(target, 'sub', 'f'), 'x');
  const link = path.join(root, 'kosmos-tunnel'); fs.symlinkSync(target, link);
  const sh = (vars) => spawnSync('/bin/sh', ['-c', `set -eu\n${vars}${REMOVE}`], { encoding: 'utf8', env: { PATH: '/usr/bin:/bin' } });
  let r = sh(`_remote_cloud=${JSON.stringify(link)}\n_remote_state=${JSON.stringify(link)}\n`);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(fs.readdirSync(target), [], 'every file in the folder the link names is gone, the hidden one too');
  assert.ok(fs.lstatSync(link).isSymbolicLink(), 'the link itself is left (it is root\'s to remove)');
  const homeState = path.join(root, 'remote'); fs.mkdirSync(homeState); fs.writeFileSync(path.join(homeState, 'mac_key'), 'x');
  r = sh(`_remote_cloud=\n_remote_state=${JSON.stringify(homeState)}\n`);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(fs.existsSync(homeState), false, 'CONTROL: the home folder is removed whole, as before');
});
