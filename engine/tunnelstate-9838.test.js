'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#9838 slice 2a: where the tunnel's state lives (engine/tunnelstate.js), and that remote.js and orgpolicy.js
 * ask that one rule.
 *
 *   node --test engine/tunnelstate-9838.test.js
 */
const test = require('node:test');
{
  const sbx = require('node:fs').mkdtempSync(require('node:path').join(require('node:os').tmpdir(), 'aw-tunnelstate9838-'));
  process.env.AGENT_WORKFORCE_DATA = require('node:path').join(sbx, 'data');
  process.env.AGENT_WORKFORCE_WORKERS = require('node:path').join(sbx, 'workers');
  process.on('exit', () => { try { require('node:fs').rmSync(sbx, { recursive: true, force: true }); } catch { /* temp */ } });
}
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const tunnelstate = require('./tunnelstate');
const { skipOnWin32 } = require('../test-support/skip-on-win32');   // kosmos#8378
const SKIP_POSIX = skipOnWin32('mode 700 and owners are POSIX; the rule is Linux only');

const uid = typeof process.getuid === 'function' ? process.getuid() : undefined;
function box() {
  const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'aw-ts9838-'));
  const homeDir = path.join(root, 'data', 'remote');
  const cloudDir = path.join(root, 'var-lib-kosmos-tunnel');
  fs.mkdirSync(cloudDir); fs.chmodSync(cloudDir, 0o700);
  return { root, homeDir, cloudDir };
}
const linux = (b, extra = {}) => tunnelstate.pick({ envState: undefined, dataOverride: undefined, platform: 'linux', homeDir: b.homeDir, cloudDir: b.cloudDir, uid, ...extra });

test('a fresh Cloud box (folder made, no identity anywhere yet) takes the folder outside the home', { skip: SKIP_POSIX }, () => {
  tunnelstate.forgetForTests();
  const b = box();
  assert.equal(linux(b), b.cloudDir);
  fs.mkdirSync(b.homeDir, { recursive: true }); fs.writeFileSync(path.join(b.homeDir, 'signin-device.key'), '');
  assert.equal(linux(b), b.cloudDir, 'a file in the home that is not an identity decides nothing (review 2)');
});

test('once the folder outside holds an identity it is the answer, even if its mode later reads wrong', { skip: SKIP_POSIX }, () => {
  assert.ok(tunnelstate.stateFiles().includes('hosted') && tunnelstate.stateFiles().includes('service-keys.floor'), 'the latch and the trust floor count');
  for (const f of tunnelstate.stateFiles()) {
    tunnelstate.forgetForTests();
    const b = box();
    fs.writeFileSync(path.join(b.cloudDir, f), '');
    assert.equal(linux(b), b.cloudDir, f);
    tunnelstate.forgetForTests();
    fs.chmodSync(b.cloudDir, 0o750);
    assert.equal(linux(b), b.cloudDir, f + ', then mode 750: no fall back to an empty home and a second identity');
    tunnelstate.forgetForTests();
    assert.equal(linux(b, { uid: uid + 1 }), b.homeDir, f + ', seen by another uid: its own home (review 5)');
    fs.chmodSync(b.cloudDir, 0o700);
  }
});

test('the answer is kept for the process once the folder outside held an identity (a clear between reads)', { skip: SKIP_POSIX }, () => {
  tunnelstate.forgetForTests();
  const b = box();
  fs.writeFileSync(path.join(b.cloudDir, 'mac_key'), '');
  assert.equal(linux(b), b.cloudDir);
  fs.rmSync(path.join(b.cloudDir, 'mac_key')); fs.chmodSync(b.cloudDir, 0o750);
  fs.mkdirSync(b.homeDir, { recursive: true }); fs.writeFileSync(path.join(b.homeDir, 'mac_key'), '');
  assert.equal(linux(b), b.cloudDir, 'kept');
  tunnelstate.forgetForTests();
  assert.equal(linux(b), b.homeDir, 'CONTROL: a new process reads the disk again');
});

test('a folder outside that cannot be read keeps the answer outside, and is not kept for the process (review 3)', { skip: SKIP_POSIX || (uid === 0 ? 'root reads a mode 000 folder' : false) }, () => {
  tunnelstate.forgetForTests();
  const b = box();
  fs.writeFileSync(path.join(b.cloudDir, 'mac_key'), '');
  fs.chmodSync(b.cloudDir, 0o000);
  try {
    assert.equal(linux(b), b.cloudDir, 'unreadable is not empty: no fall back to the home and a second identity');
    fs.mkdirSync(b.homeDir, { recursive: true }); fs.writeFileSync(path.join(b.homeDir, 'mac_id'), '');
    assert.equal(linux(b), b.cloudDir, 'even with an identity in the home');
  } finally { fs.chmodSync(b.cloudDir, 0o700); }
  fs.rmSync(path.join(b.cloudDir, 'mac_key'));
  assert.equal(linux(b), b.homeDir, 'CONTROL: readable again and empty, the home identity decides (nothing was kept)');
});

test('an identity in the home outranks a latch or floor outside; an identity outside outranks the home (review 4)', { skip: SKIP_POSIX }, () => {
  tunnelstate.forgetForTests();
  const b = box();
  fs.mkdirSync(b.homeDir, { recursive: true }); fs.writeFileSync(path.join(b.homeDir, 'mac_id'), '');
  for (const f of ['hosted', 'service-keys.floor', 'coordinator_pubkey']) fs.writeFileSync(path.join(b.cloudDir, f), '');
  assert.equal(linux(b), b.homeDir, 'the identity decides first');
  tunnelstate.forgetForTests();
  fs.writeFileSync(path.join(b.cloudDir, 'mac_key'), '');
  assert.equal(linux(b), b.cloudDir, 'CONTROL: an identity outside wins');
});

test('a link to a folder that holds state counts as that folder; an empty link is refused (rule 4)', { skip: SKIP_POSIX }, () => {
  tunnelstate.forgetForTests();
  const b = box(); const real = path.join(b.root, 'real'); fs.mkdirSync(real); fs.chmodSync(real, 0o700);
  fs.rmdirSync(b.cloudDir); fs.symlinkSync(real, b.cloudDir);
  assert.equal(linux(b), b.homeDir, 'empty: refused');
  fs.writeFileSync(path.join(real, 'mac_key'), '');
  assert.equal(linux(b), b.cloudDir, 'holding state: kept, so it is never left for a second identity');
  tunnelstate.forgetForTests();
  const d = box(); fs.rmdirSync(d.cloudDir); fs.symlinkSync(path.join(d.root, 'gone'), d.cloudDir);
  assert.equal(linux(d), d.homeDir, 'a dangling link is no folder (review 6)');
  // The owner is read through the link (review 6). Two real owners need root, so the target's owner is stood in for:
  // a link of this user to another user's folder holding state is the other user's, so this process keeps its home.
  tunnelstate.forgetForTests();
  const realStat = fs.statSync; const linkPath = b.cloudDir;
  fs.statSync = function (p, ...rest) { const s = realStat.call(fs, p, ...rest); if (String(p) === linkPath) { const o = Object.create(Object.getPrototypeOf(s)); Object.assign(o, s, { uid: uid + 1 }); return o; } return s; };
  try { assert.equal(linux(b), b.homeDir, 'the target is another user\'s: the home'); } finally { fs.statSync = realStat; }
  tunnelstate.forgetForTests();
  assert.equal(linux(b), b.cloudDir, 'CONTROL: the target is this user\'s: the folder');
});

test('another user, root included, keeps its own home; the owner gets the folder (review 5)', { skip: SKIP_POSIX }, () => {
  tunnelstate.forgetForTests();
  const b = box(); fs.writeFileSync(path.join(b.cloudDir, 'mac_key'), '');
  assert.equal(tunnelstate.pick({ platform: 'linux', homeDir: b.homeDir, cloudDir: b.cloudDir, uid: uid + 1 }), b.homeDir, 'another uid');
  if (uid !== 0) assert.equal(tunnelstate.pick({ platform: 'linux', homeDir: b.homeDir, cloudDir: b.cloudDir, uid: 0 }), b.homeDir, 'root');
  assert.equal(linux(b), b.cloudDir, 'CONTROL: the owner');
});

test('a home that cannot be read is held, not left for an empty folder outside (review 5)', { skip: SKIP_POSIX || (uid === 0 ? 'root reads a mode 000 folder' : false) }, () => {
  tunnelstate.forgetForTests();
  const b = box(); fs.mkdirSync(b.homeDir, { recursive: true }); fs.writeFileSync(path.join(b.homeDir, 'mac_id'), '');
  fs.chmodSync(b.homeDir, 0o000);
  try { assert.equal(linux(b), b.homeDir, 'unreadable home: stays the answer'); } finally { fs.chmodSync(b.homeDir, 0o700); }
  fs.rmSync(path.join(b.homeDir, 'mac_id'));
  assert.equal(linux(b), b.cloudDir, 'CONTROL: readable and empty, the folder outside');
});

test('the join names the home folder when it is the one that cannot be read (review 7)', { skip: SKIP_POSIX || (uid === 0 ? 'root reads a mode 000 folder' : false) }, () => {
  tunnelstate.forgetForTests();
  const b = box(); fs.mkdirSync(b.homeDir, { recursive: true }); fs.chmodSync(b.homeDir, 0o000);
  try {
    const said = tunnelstate.cloudProblem('/unused', { platform: 'linux', homeDir: b.homeDir, cloudDir: b.cloudDir, uid });
    assert.equal(said, b.homeDir + ' cannot be read, so this computer cannot tell whether it joined before');
  } finally { fs.chmodSync(b.homeDir, 0o700); }
});

test('the rule-4 answer (nothing anywhere) is not kept for the process (review 5)', { skip: SKIP_POSIX }, () => {
  tunnelstate.forgetForTests();
  const b = box();
  assert.equal(linux(b), b.cloudDir, 'empty and usable: outside');
  fs.chmodSync(b.cloudDir, 0o750);
  fs.mkdirSync(b.homeDir, { recursive: true }); fs.writeFileSync(path.join(b.homeDir, 'mac_id'), '');
  assert.equal(linux(b), b.homeDir, 'the same process follows the disk: nothing was kept');
});

test('the trust floor pins its folder like the identity does (review 3)', { skip: SKIP_POSIX }, () => {
  tunnelstate.forgetForTests();
  const b = box();
  fs.mkdirSync(b.homeDir, { recursive: true }); fs.writeFileSync(path.join(b.homeDir, 'service-keys.floor'), '3\n');
  assert.equal(linux(b), b.homeDir, 'a home holding only the floor (a Remove cleared the rest) stays the answer');
});

test('a box that joined in the home (an older release first) keeps it there: no second identity', { skip: SKIP_POSIX }, () => {
  tunnelstate.forgetForTests();
  const b = box();
  fs.mkdirSync(b.homeDir, { recursive: true }); fs.writeFileSync(path.join(b.homeDir, 'mac_id'), 'mac-1\n');
  assert.equal(linux(b), b.homeDir);
  fs.writeFileSync(path.join(b.cloudDir, 'stray.txt'), '');
  assert.equal(linux(b), b.homeDir, 'a stray file outside does not move it (review 2)');
});

test('CONTROL: no folder (every box but a new Cloud one), the home as always', { skip: SKIP_POSIX }, () => {
  tunnelstate.forgetForTests();
  const b = box(); fs.rmdirSync(b.cloudDir);
  assert.equal(linux(b), b.homeDir);
});

test('never on a Mac or Windows, a second Kosmos or a sandbox (data root override), or when the variable is set', { skip: SKIP_POSIX }, () => {
  tunnelstate.forgetForTests();
  const b = box(); fs.writeFileSync(path.join(b.cloudDir, 'mac_key'), '');
  assert.equal(linux(b, { platform: 'darwin' }), b.homeDir);
  assert.equal(linux(b, { platform: 'win32' }), b.homeDir);
  assert.equal(linux(b, { dataOverride: '/x/data' }), b.homeDir);
  assert.equal(linux(b, { envState: '/given' }), '/given');
  assert.equal(linux(b), b.cloudDir, 'CONTROL: the same box with none of those takes the folder');
  assert.equal(linux(b, { platform: 'darwin' }), b.homeDir, 'and the kept answer does not leak past those checks');
});

test('with no identity anywhere, refused and the home kept: a looser mode, a file, a link to a good folder, another owner', { skip: SKIP_POSIX }, () => {
  tunnelstate.forgetForTests();
  const loose = box(); fs.chmodSync(loose.cloudDir, 0o750);
  assert.equal(linux(loose), loose.homeDir, '750');
  const wider = box(); fs.chmodSync(wider.cloudDir, 0o701);
  assert.equal(linux(wider), wider.homeDir, '701');
  const file = box(); fs.rmdirSync(file.cloudDir); fs.writeFileSync(file.cloudDir, ''); fs.chmodSync(file.cloudDir, 0o700);
  assert.equal(linux(file), file.homeDir, 'a file');
  const link = box(); const real = path.join(link.root, 'real'); fs.mkdirSync(real); fs.chmodSync(real, 0o700);
  fs.rmdirSync(link.cloudDir); fs.symlinkSync(real, link.cloudDir);
  assert.equal(linux(link), link.homeDir, 'a link');
  assert.equal(linux({ ...link, cloudDir: real }), real, 'CONTROL: the link\'s target itself is a good folder');
  const other = box();
  assert.equal(linux(other, { uid: uid + 1 }), other.homeDir, 'another owner');
});

test('cloudProblem: said when the folder is there and would not be used, so the join stops; quiet otherwise', { skip: SKIP_POSIX }, () => {
  tunnelstate.forgetForTests();
  const inputs = (b, extra = {}) => ({ envState: undefined, dataOverride: undefined, platform: 'linux', homeDir: b.homeDir, cloudDir: b.cloudDir, uid, ...extra });
  const loose = box(); fs.chmodSync(loose.cloudDir, 0o750);
  assert.match(tunnelstate.cloudProblem('/unused', inputs(loose)), /is there but is not a folder of this user with mode 700/);
  const other = box();
  assert.match(tunnelstate.cloudProblem('/unused', inputs(other, { uid: uid + 1 })), /is there but/);
  assert.equal(tunnelstate.cloudProblem('/unused', inputs(box())), '', 'a good folder: nothing to say');
  const gone = box(); fs.rmdirSync(gone.cloudDir);
  assert.equal(tunnelstate.cloudProblem('/unused', inputs(gone)), '', 'no folder: not a Cloud box of this kind');
  const joined = box(); fs.chmodSync(joined.cloudDir, 0o750);
  fs.mkdirSync(joined.homeDir, { recursive: true }); fs.writeFileSync(path.join(joined.homeDir, 'mac_id'), '');
  assert.equal(tunnelstate.cloudProblem('/unused', inputs(joined)), '', 'joined in the home before: kept there on purpose');
  assert.equal(tunnelstate.cloudProblem('/unused', inputs(loose, { platform: 'darwin' })), '', 'not Linux');
  if (uid !== 0) {
    const shut = box(); fs.chmodSync(shut.cloudDir, 0o000);
    try {
      assert.match(tunnelstate.cloudProblem('/unused', inputs(shut)), /its files cannot be read/, 'unreadable: said (review 4)');
    } finally { fs.chmodSync(shut.cloudDir, 0o700); }
    const filled = box(); fs.writeFileSync(path.join(filled.cloudDir, 'mac_key'), ''); fs.chmodSync(filled.cloudDir, 0o750);
    tunnelstate.forgetForTests();
    assert.equal(tunnelstate.cloudProblem('/unused', inputs(filled)), '', 'holding this box\'s state (a rerun): fine, even at 750');
  }
});

test('stateDir() is pick() with this process\'s values: here the data root is overridden, so the home folder', () => {
  const was = process.env.AGENT_WORKFORCE_TUNNEL_STATE;
  try {
    delete process.env.AGENT_WORKFORCE_TUNNEL_STATE;
    assert.equal(tunnelstate.stateDir('/some/base'), path.join('/some/base', 'remote'));
    process.env.AGENT_WORKFORCE_TUNNEL_STATE = '/given/state';
    assert.equal(tunnelstate.stateDir('/some/base'), '/given/state');
  } finally { if (was === undefined) delete process.env.AGENT_WORKFORCE_TUNNEL_STATE; else process.env.AGENT_WORKFORCE_TUNNEL_STATE = was; }
  assert.equal(tunnelstate.CLOUD_DIR, '/var/lib/kosmos-tunnel', 'the folder the coordinator\'s cloud-init makes');
});

test('realInputs maps this process: the two variables, the platform, the uid and the folder (review 7)', () => {
  const keep = { s: process.env.AGENT_WORKFORCE_TUNNEL_STATE, d: process.env.AGENT_WORKFORCE_DATA };
  try {
    process.env.AGENT_WORKFORCE_TUNNEL_STATE = '/given/state'; process.env.AGENT_WORKFORCE_DATA = '/given/data';
    const i = tunnelstate.realInputs('/b');
    assert.deepEqual(i, { envState: '/given/state', dataOverride: '/given/data', platform: process.platform,
      homeDir: path.join('/b', 'remote'), cloudDir: tunnelstate.CLOUD_DIR,
      uid: typeof process.getuid === 'function' ? process.getuid() : undefined });
    if (typeof process.getuid === 'function') assert.equal(typeof i.uid, 'number', 'the uid is read, so the owner check runs');
  } finally {
    for (const [k, v] of [['AGENT_WORKFORCE_TUNNEL_STATE', keep.s], ['AGENT_WORKFORCE_DATA', keep.d]]) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
});

test('remote.js and orgpolicy.js ask the one rule, at call time, with their data root', () => {
  const store = require('./store');
  const remote = require('./remote');
  const orgpolicy = require('./orgpolicy');
  const real = tunnelstate.stateDir;
  const asked = [];
  try {
    tunnelstate.stateDir = (base) => { asked.push(base); return '/from/the/rule'; };
    assert.equal(remote.stateDir(), '/from/the/rule');
    assert.ok(asked.includes(store.ROOT), 'remote.js passes the data root');
    asked.length = 0;
    assert.equal(orgpolicy.BUNDLE(), path.join('/from/the/rule', 'org_policy.kst'), 'orgpolicy.js keeps its bundle where the rule says');
    assert.deepEqual(asked, [store.ROOT], 'orgpolicy.js passes the data root');
  } finally { tunnelstate.stateDir = real; }
  assert.equal(remote.stateDir(), path.join(store.ROOT, 'remote'), 'CONTROL: the real rule, under the test data root');
  assert.equal(orgpolicy.BUNDLE(), path.join(store.ROOT, 'remote', 'org_policy.kst'), 'CONTROL: the same for orgpolicy.js');
});
