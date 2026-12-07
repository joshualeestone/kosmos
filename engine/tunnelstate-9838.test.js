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

test('a fresh Cloud box (folder made, nothing anywhere yet) takes the folder outside the home', { skip: SKIP_POSIX }, () => {
  const b = box();
  assert.equal(linux(b), b.cloudDir);
  fs.mkdirSync(b.homeDir, { recursive: true });
  assert.equal(linux(b), b.cloudDir, 'an EMPTY home folder (made by an earlier step) still counts as nothing there');
});

test('once the identity is outside, it is found there by every process, whatever is in the home later', { skip: SKIP_POSIX }, () => {
  const b = box();
  fs.writeFileSync(path.join(b.cloudDir, 'mac_id'), 'mac-1\n');
  assert.equal(linux(b), b.cloudDir);
  fs.mkdirSync(b.homeDir, { recursive: true }); fs.writeFileSync(path.join(b.homeDir, 'stray'), '');
  assert.equal(linux(b), b.cloudDir, 'something written in the home folder does not move the identity back');
});

test('a box that took its identity in the home (an older release first) keeps it there: no second identity', { skip: SKIP_POSIX }, () => {
  const b = box();
  fs.mkdirSync(b.homeDir, { recursive: true }); fs.writeFileSync(path.join(b.homeDir, 'mac_id'), 'mac-1\n');
  assert.equal(linux(b), b.homeDir);
});

test('CONTROL: no folder (every box but a new Cloud one), the home as always', { skip: SKIP_POSIX }, () => {
  const b = box(); fs.rmdirSync(b.cloudDir);
  assert.equal(linux(b), b.homeDir);
});

test('never on a Mac or Windows, a second Kosmos or a sandbox (data root override), or when the variable is set', { skip: SKIP_POSIX }, () => {
  const b = box();
  assert.equal(linux(b, { platform: 'darwin' }), b.homeDir);
  assert.equal(linux(b, { platform: 'win32' }), b.homeDir);
  assert.equal(linux(b, { dataOverride: '/x/data' }), b.homeDir);
  assert.equal(linux(b, { envState: '/given' }), '/given');
  assert.equal(linux(b), b.cloudDir, 'CONTROL: the same box with none of those takes the folder');
});

test('refused, the home kept: a looser mode, a file, a link to a good folder, another owner', { skip: SKIP_POSIX }, () => {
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
