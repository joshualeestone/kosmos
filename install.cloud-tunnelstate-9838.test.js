'use strict';
/*
 * kosmos#9838 slice 2a: on a Kosmos Cloud box, setup.sh keeps the tunnel's identity outside the kosmos user's home
 * when cloud-init made the folder for it. These tests run setup.sh's own _kosmos_cloud_tunnel_state (cut from the
 * shipped file's kosmos-cloud-join block) under /bin/sh with set -eu, as setup.sh runs, against a stand-in
 * engine/remote.js that reads AGENT_WORKFORCE_TUNNEL_STATE as the real one does, and a uname that answers Linux.
 *
 *   node --test install.cloud-tunnelstate-9838.test.js
 */
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits
const { test } = require('node:test');
const SKIP_POSIX_SETUP = require('./test-support/skip-on-win32').skipOnWin32('it runs install/setup.sh, the macOS and Linux installer, through a POSIX shell, and checks mode 700');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const SETUP = fs.readFileSync(path.join(__dirname, 'install', 'setup.sh'), 'utf8');
const BLOCK = (() => {
  const m = SETUP.match(/\n# BEGIN kosmos-cloud-join[^\n]*\n([\s\S]*?)\n# END kosmos-cloud-join\n/);
  return m ? m[1] : null;
})();

function box({ osName = 'Linux' } = {}) {
  const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'aw-ts9838-'));
  const home = path.join(root, 'kosmos');
  const def = path.join(root, 'data', 'remote');
  const bin = path.join(root, 'fakebin');
  const target = path.join(root, 'var-lib-kosmos-tunnel');
  for (const d of [path.join(home, 'runtime', 'bin'), path.join(home, 'app', 'engine'), bin]) fs.mkdirSync(d, { recursive: true });
  fs.symlinkSync(process.execPath, path.join(home, 'runtime', 'bin', 'node'));
  fs.writeFileSync(path.join(home, 'app', 'engine', 'remote.js'),
    `exports.stateDir = () => process.env.AGENT_WORKFORCE_TUNNEL_STATE || ${JSON.stringify(def)};\n`);
  fs.writeFileSync(path.join(bin, 'uname'), `#!/bin/sh\nprintf '%s\\n' ${osName}\n`, { mode: 0o755 });
  return { root, home, def, bin, target };
}
function run(b, extraEnv = {}) {
  // Prints the variable after the call, and what remote.stateDir() then says, which is what the join reads.
  const script = `set -eu\ninfo() { printf 'INFO %s\\n' "$*"; }\n${BLOCK}\n_kosmos_cloud_tunnel_state ${JSON.stringify(b.target)}\n`
    + `printf 'VAR=%s\\n' "\${AGENT_WORKFORCE_TUNNEL_STATE:-}"\n`
    + `printf 'DIR=%s\\n' "$("$KOSMOS_HOME/runtime/bin/node" -e 'process.stdout.write(require(process.argv[1]).stateDir())' "$KOSMOS_HOME/app/engine/remote.js")"\n`;
  const r = spawnSync('/bin/sh', ['-c', script], {
    encoding: 'utf8',
    env: { PATH: `${b.bin}:/usr/bin:/bin`, HOME: b.root, KOSMOS_HOME: b.home, KOSMOS_CLOUD: '1', ...extraEnv },
  });
  const get = (k) => ((r.stdout.match(new RegExp('^' + k + '=(.*)$', 'm')) || [])[1]);
  return { r, out: r.stdout + r.stderr, v: get('VAR'), dir: get('DIR') };
}
function goodTarget(b) { fs.mkdirSync(b.target); fs.chmodSync(b.target, 0o700); }

test('#9838 the tunnel-state step is inside the cut block and runs before the join', () => {
  assert.ok(BLOCK && BLOCK.includes('_kosmos_cloud_tunnel_state()'), 'the function is not in the kosmos-cloud-join block');
  const call = SETUP.indexOf('_kosmos_cloud_tunnel_state /var/lib/kosmos-tunnel');
  const join = SETUP.indexOf('_kosmos_cloud_join || die');
  const board = SETUP.indexOf('lb.installBoard(');
  assert.ok(call > 0 && call < join && join < board, 'order: tunnel state, then the join, then the board unit');
});

test('#9838 a fresh Cloud box with the folder (its user, 700) keeps the state there: the join reads it', { skip: SKIP_POSIX_SETUP }, () => {
  const b = box(); goodTarget(b);
  const { r, out, v, dir } = run(b);
  assert.equal(r.status, 0, out);
  assert.equal(v, b.target, out);
  assert.equal(dir, b.target, 'remote.stateDir() must name the folder, so the join writes the identity there');
  assert.match(out, /outside the home/);
});

test('#9838 CONTROL: no folder, nothing changes and nothing is said', { skip: SKIP_POSIX_SETUP }, () => {
  const b = box();
  const { r, out, v, dir } = run(b);
  assert.equal(r.status, 0, out);
  assert.equal(v, ''); assert.equal(dir, b.def);
  assert.doesNotMatch(out, /INFO/);
});

test('#9838 not a Cloud box, not Linux, or the variable already set: left alone', { skip: SKIP_POSIX_SETUP }, () => {
  const b = box(); goodTarget(b);
  assert.equal(run(b, { KOSMOS_CLOUD: '' }).v, '');
  const mac = box({ osName: 'Darwin' }); goodTarget(mac);
  assert.equal(run(mac).v, '');
  const set = run(b, { AGENT_WORKFORCE_TUNNEL_STATE: '/somewhere/else' });
  assert.equal(set.v, '/somewhere/else', 'a value the installer was given is never replaced');
});

test('#9838 refused, today\'s layout kept and the reason said: mode 750, a file, a link to a good folder', { skip: SKIP_POSIX_SETUP }, () => {
  const loose = box(); goodTarget(loose); fs.chmodSync(loose.target, 0o750);
  const file = box(); fs.writeFileSync(file.target, ''); fs.chmodSync(file.target, 0o700);
  const link = box(); const real = path.join(link.root, 'real'); fs.mkdirSync(real); fs.chmodSync(real, 0o700); fs.symlinkSync(real, link.target);
  for (const [b, why] of [[loose, /its mode is 750, not 700/], [file, /not a plain folder/], [link, /not a plain folder/]]) {
    const { r, out, v, dir } = run(b);
    assert.equal(r.status, 0, out);
    assert.equal(v, '', out); assert.equal(dir, b.def);
    assert.match(out, why);
    assert.match(out, /keeps its remote-access files in its home/);
  }
});

test('#9838 a box that already has an identity in the home keeps it there (no second identity)', { skip: SKIP_POSIX_SETUP }, () => {
  const b = box(); goodTarget(b);
  fs.mkdirSync(b.def, { recursive: true }); fs.writeFileSync(path.join(b.def, 'mac_id'), 'mac-1\n');
  const { r, out, v, dir } = run(b);
  assert.equal(r.status, 0, out);
  assert.equal(v, ''); assert.equal(dir, b.def);
  assert.match(out, /already has remote-access files/);
  // CONTROL: the same box with an EMPTY default folder (made by an earlier step, nothing in it) moves.
  fs.rmSync(path.join(b.def, 'mac_id'));
  assert.equal(run(b).v, b.target);
});
