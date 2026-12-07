'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#9838 slice 2a (review 2): a Cloud box whose folder outside the home is there but would not be used stops the
   join with the reason, instead of writing its identity into the home a later slice encrypts. Runs setup.sh's own
   kosmos-cloud-join block under /bin/sh with set -eu, as install.cloud-join-4903.test.js does, with stand-ins. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const SKIP_POSIX_SETUP = require('./test-support/skip-on-win32').skipOnWin32('it runs install/setup.sh lines through a POSIX shell');

const SETUP = fs.readFileSync(path.join(__dirname, 'install', 'setup.sh'), 'utf8');
const BLOCK = (() => {
  const m = SETUP.match(/\n# BEGIN kosmos-cloud-join[^\n]*\n([\s\S]*?)\n# END kosmos-cloud-join\n/);
  return m ? m[1] : null;
})();

/* problem: what the stand-in cloudProblem() says; null: no tunnelstate.js (an older engine); 'throws': the check
   fails; 'silent': node prints nothing. The stand-in refuses a base that is not store.ROOT, so a wrong argument shows. */
function join(problem) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-joinstate9838-'));
  const home = path.join(root, 'kosmos'); const bin = path.join(root, 'fakebin'); const state = path.join(root, 'state');
  for (const d of [path.join(home, 'runtime', 'bin'), path.join(home, 'app', 'engine'), path.join(home, 'app', 'bin'), bin]) fs.mkdirSync(d, { recursive: true });
  fs.symlinkSync(process.execPath, path.join(home, 'runtime', 'bin', 'node'));
  const eng = path.join(home, 'app', 'engine');
  fs.writeFileSync(path.join(eng, 'remote.js'), `exports.stateDir = () => ${JSON.stringify(state)};\nexports.coordinator = () => 'https://coordinator.example';\nexports.setupEnv = () => null;\nexports.setOn = () => ({ ok: true });\n`);
  fs.writeFileSync(path.join(eng, 'store.js'), `exports.ROOT = ${JSON.stringify(path.join(root, 'data'))};\n`);
  const data = path.join(root, 'data');
  if (problem === 'throws') fs.writeFileSync(path.join(eng, 'tunnelstate.js'), 'exports.cloudProblem = () => { throw new Error("cannot read it"); };\n');
  else if (problem === 'silent') fs.writeFileSync(path.join(eng, 'tunnelstate.js'), 'exports.cloudProblem = () => { process.exit(0); };\n');
  else if (problem !== null) fs.writeFileSync(path.join(eng, 'tunnelstate.js'), `exports.cloudProblem = (base) => base === ${JSON.stringify(data)} ? ${JSON.stringify(problem)} : 'wrong base ' + base;\n`);
  const asked = path.join(root, 'tunnel-asked');
  fs.writeFileSync(path.join(home, 'app', 'bin', 'kosmos-tunnel'), `#!/bin/sh\n: > ${JSON.stringify(asked)}\nexit 2\n`, { mode: 0o755 });
  fs.writeFileSync(path.join(bin, 'uname'), '#!/bin/sh\nprintf "%s\\n" Linux\n', { mode: 0o755 });
  const script = `set -eu\ninfo() { printf '%s\\n' "$*"; }\n${BLOCK}\nrc=0; _kosmos_cloud_join || rc=$?; echo "rc=$rc"\n`;
  const r = spawnSync('/bin/sh', ['-c', script], { encoding: 'utf8', timeout: 60000,
    env: { PATH: `${bin}:/usr/bin:/bin`, HOME: root, KOSMOS_HOME: home, KOSMOS_CLOUD: '1', KOSMOS_PROVISIONING_TOKEN: 'tok_' + 'A'.repeat(39), KOSMOS_CLOUD_JOIN_RETRY_SECS: '0' } });
  return { out: r.stdout + r.stderr, rc: (r.stdout.match(/rc=(\d+)\s*$/) || [])[1], asked: fs.existsSync(asked) };
}

test('#9838 the join stops with the reason, and never asks the tunnel, when the folder would not be used', { skip: SKIP_POSIX_SETUP }, () => {
  assert.ok(BLOCK, 'no kosmos-cloud-join block in setup.sh');
  const { out, rc, asked } = join('/var/lib/kosmos-tunnel is there but is not a folder of this user with mode 700, so x');
  assert.equal(rc, '1', out);
  assert.match(out, /This cloud machine did not join: \/var\/lib\/kosmos-tunnel is there but/);
  assert.equal(asked, false, 'the tunnel was asked to join anyway');
});

test('#9838 a check that fails, or says nothing, stops the join too (review 3: never fail open)', { skip: SKIP_POSIX_SETUP }, () => {
  const thrown = join('throws');
  assert.equal(thrown.rc, '1', thrown.out);
  assert.match(thrown.out, /did not join: the check of its remote-access folder failed \(cannot read it\)/);
  assert.equal(thrown.asked, false);
  const silent = join('silent');
  assert.equal(silent.rc, '1', silent.out);
  assert.match(silent.out, /did not join: the check of its remote-access folder said nothing/);
  assert.equal(silent.asked, false);
});

test('#9838 CONTROL: nothing to say, or an older engine without the rule, and the join goes on to the tunnel', { skip: SKIP_POSIX_SETUP }, () => {
  for (const problem of ['', null]) {
    const { out, asked } = join(problem);
    assert.doesNotMatch(out, /did not join/, String(problem));
    assert.equal(asked, true, 'the join did not reach the tunnel: ' + out);
  }
});
