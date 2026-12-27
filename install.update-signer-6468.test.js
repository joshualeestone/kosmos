'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * #6468 ask 1: install/setup.sh's update_signer_ok refuses a downloaded update whose signed parts are not signed like
 * the installed ones, before anything in the new build runs.
 *
 * The real function is lifted out of setup.sh and run under /bin/sh. The "installed" parts are copies of Apple's own
 * /bin/ls and /bin/cat, whose designated requirements (identifier + anchor apple) stand in for a Developer ID one:
 * no keychain or certificate is needed, and a copy keeps its signature. The forged parts are ad-hoc re-signed copies,
 * which is what a tarball built without the release key looks like.
 *
 * LIMIT: Apple's binaries are signed "anchor apple", so these arms exercise the identifier clause of a requirement,
 * never the team clause a Developer ID requirement carries. The arms marked REAL INSTALL use this Mac's own signed
 * Kosmos (Developer ID, team and identifier) and skip where there is none, which includes CI.
 *
 *   node --test install.update-signer-6468.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync, execFileSync } = require('node:child_process');

const MAC = process.platform === 'darwin' || 'macOS codesign';
const it = (name, fn) => test(name, { skip: MAC === true ? false : MAC }, fn);
const SETUP = fs.readFileSync(path.join(__dirname, 'install', 'setup.sh'), 'utf8');
function fnSource(name) {
  const at = SETUP.indexOf('\n' + name + '() {\n');
  assert.notEqual(at, -1, name + ' is gone from install/setup.sh');
  const end = SETUP.indexOf('\n}\n', at);
  return SETUP.slice(at + 1, end + 3);
}

let tmpRoot;
test.before(() => { tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-signer-6468-')); });
test.after(() => { fs.rmSync(tmpRoot, { recursive: true, force: true }); });

/** A tree with runtime/bin/node and app/bin/kosmos-tunnel copied from `node` and `tunnel` (paths), ad-hoc re-signed when asked. */
function tree(node, tunnel, { adhoc = [] } = {}) {
  const root = fs.mkdtempSync(path.join(tmpRoot, 't-'));
  const parts = { 'runtime/bin/node': node, 'app/bin/kosmos-tunnel': tunnel };
  for (const [rel, src] of Object.entries(parts)) {
    if (!src) continue;
    const dst = path.join(root, rel);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(src, dst);
    fs.chmodSync(dst, 0o755);
    if (adhoc.includes(rel)) execFileSync('/usr/bin/codesign', ['--force', '-s', '-', dst], { stdio: 'ignore' });
  }
  return root;
}

function check(stage, dest) {
  const script = ['set -eu', '(set -o pipefail) 2>/dev/null && set -o pipefail', 'info() { printf "%s\\n" "$*"; }', fnSource('update_signer_ok'),
    fnSource('node_ours_req'), fnSource('node_swap_team'), fnSource('node_req_team'), 'update_signer_ok "$1" "$2"'].join('\n');
  const r = spawnSync('/bin/sh', ['-c', script, 'sh', stage, dest], { encoding: 'utf8' });
  return { code: r.status, out: r.stdout + r.stderr };
}

it('control: an update signed like the installed build is accepted', () => {
  const dest = tree('/bin/ls', '/bin/cat');
  const r = check(tree('/bin/ls', '/bin/cat'), dest);
  assert.equal(r.code, 0, r.out);
});

it('a re-signed runtime is refused, and named', () => {
  const dest = tree('/bin/ls', '/bin/cat');
  const r = check(tree('/bin/ls', '/bin/cat', { adhoc: ['runtime/bin/node'] }), dest);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /runtime\/bin\/node is not signed by the same developer/);
});

it('a part signed by someone else (a different identifier) is refused', () => {
  const dest = tree('/bin/ls', '/bin/cat');
  const r = check(tree('/bin/ls', '/bin/ls'), dest);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /kosmos-tunnel is not signed by the same developer/);
});

it('an unsigned part is refused', () => {
  const dest = tree('/bin/ls', '/bin/cat');
  const stage = tree('/bin/ls', '/bin/cat');
  fs.writeFileSync(path.join(stage, 'app/bin/kosmos-tunnel'), '#!/bin/sh\n', { mode: 0o755 });
  const r = check(stage, dest);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /kosmos-tunnel is not signed by the same developer/);
});

it('a symlink in place of a part is refused', () => {
  const dest = tree('/bin/ls', '/bin/cat');
  const stage = tree('/bin/ls', null);
  fs.mkdirSync(path.join(stage, 'app/bin'), { recursive: true });
  fs.symlinkSync('/bin/cat', path.join(stage, 'app/bin/kosmos-tunnel'));
  const r = check(stage, dest);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /kosmos-tunnel is not signed by the same developer/);
});

it('an ad-hoc (local build) install is not held to a signer, and says so', () => {
  const dest = tree('/bin/ls', '/bin/cat', { adhoc: ['runtime/bin/node', 'app/bin/kosmos-tunnel'] });
  const r = check(tree('/bin/cat', '/bin/ls', { adhoc: ['runtime/bin/node'] }), dest);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /not signed for release \(local build or older: runtime\/bin\/node app\/bin\/kosmos-tunnel\)/);
  assert.equal(r.out.split('\n').filter(Boolean).length, 1, 'one line, not one per part');
});

it('a symlinked folder on a part\'s path is refused, though codesign would pass the files behind it', () => {
  const dest = tree('/bin/ls', '/bin/cat');
  const stage = fs.mkdtempSync(path.join(tmpRoot, 't-'));
  fs.mkdirSync(path.join(stage, 'app'));
  fs.symlinkSync(path.join(dest, 'runtime'), path.join(stage, 'runtime'));
  fs.symlinkSync(path.join(dest, 'app', 'bin'), path.join(stage, 'app', 'bin'));
  const r = check(stage, dest);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /runtime is a link/);
});

// REAL INSTALL: the .app branch (--deep) and the team clause, against this Mac's own Developer ID Kosmos.
const REAL = path.join(os.homedir(), '.local', 'share', 'kosmos', 'app', 'Kosmos.app');
const realSigned = MAC === true && fs.existsSync(REAL)
  && /TeamIdentifier=[A-Z0-9]{10}/.test(spawnSync('/usr/bin/codesign', ['-dv', REAL], { encoding: 'utf8' }).stderr);
const real = (name, fn) => test(name, { skip: realSigned ? false : 'no Developer ID signed Kosmos installed here' }, fn);
function realTree() {
  const root = fs.mkdtempSync(path.join(tmpRoot, 'real-'));
  fs.mkdirSync(path.join(root, 'app'));
  execFileSync('/usr/bin/ditto', [REAL, path.join(root, 'app', 'Kosmos.app')]);
  execFileSync('/bin/chmod', ['-R', 'u+w', root]);
  return root;
}
real('REAL INSTALL: a copy of the signed Kosmos.app is accepted (the --deep branch)', () => {
  const r = check(realTree(), realTree());
  assert.equal(r.code, 0, r.out);
});
real('REAL INSTALL: a file changed inside the signed Kosmos.app is refused', () => {
  const stage = realTree();
  fs.appendFileSync(path.join(stage, 'app', 'Kosmos.app', 'Contents', 'Info.plist'), '\n');
  const r = check(stage, realTree());
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /Kosmos\.app is not signed by the same developer/);
});
real('REAL INSTALL: the same app re-signed ad-hoc (no release key) is refused', () => {
  const stage = realTree();
  execFileSync('/usr/bin/codesign', ['--force', '--deep', '-s', '-', path.join(stage, 'app', 'Kosmos.app')], { stdio: 'ignore' });
  const r = check(stage, realTree());
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /Kosmos\.app is not signed by the same developer/);
  assert.doesNotMatch(r.out, /reinstall|uninstall/, 'a refusal must not point at the way around it');
});

it('an unsigned (local) installed part is not held to a signer, and is named', () => {
  const dest = tree('/bin/ls', '/bin/cat');
  fs.writeFileSync(path.join(dest, 'app/bin/kosmos-tunnel'), '#!/bin/sh\n', { mode: 0o755 });
  const r = check(tree('/bin/ls', '/bin/ls'), dest);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /not signed for release \(local build or older: app\/bin\/kosmos-tunnel\)/);
});

it('a symlinked installed part is named as not held, not skipped silently', () => {
  const dest = tree('/bin/ls', null);
  fs.mkdirSync(path.join(dest, 'app/bin'), { recursive: true });
  fs.symlinkSync('/bin/cat', path.join(dest, 'app/bin/kosmos-tunnel'));
  const r = check(tree('/bin/ls', '/bin/cat'), dest);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /not signed for release \(local build or older: app\/bin\/kosmos-tunnel\)/);
});

it('an install whose PATH contains the word adhoc is still held to its signer', () => {
  const dest = tree('/bin/ls', '/bin/cat');
  const odd = path.join(tmpRoot, 'x(adhoc,adhoc');
  fs.renameSync(dest, odd);
  const r = check(tree('/bin/ls', '/bin/cat', { adhoc: ['runtime/bin/node'] }), odd);
  assert.equal(r.code, 1, r.out);
});

it('the installer calls it before the new runtime is first run, on the downloaded path only', () => {
  const call = SETUP.indexOf('! update_signer_ok "$stage" "$dest"');
  assert.notEqual(call, -1, 'install_kosmos no longer calls update_signer_ok');
  const fn = SETUP.indexOf('\ninstall_kosmos() {\n');
  const probe = SETUP.indexOf('if ! "$stage/runtime/bin/node" --version', fn);
  assert.ok(fn < call && call < probe, 'the check must sit inside install_kosmos, before the runtime probe');
  assert.match(SETUP.slice(call - 120, call), /"\$from_network" = yes/);
});

/* kosmos#7116 (review 2 of sebundle-7116): kosmos-se, the Secure Enclave admin signer, is held to the installed signer
   too (it signs admin approvals). Placed beside the tree's two parts by hand, so tree() stays as it is. */
function withSe(root, src) {
  const dst = path.join(root, 'app/bin/kosmos-se');
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.copyFileSync(src, dst);
  fs.chmodSync(dst, 0o755);
  return root;
}
it('#7116: an installed kosmos-se holds the update\'s copy to its signer; one signed by someone else is refused', () => {
  const dest = withSe(tree('/bin/ls', '/bin/cat'), '/bin/cat');
  // CONTROL: the update's kosmos-se signed like the installed one.
  assert.equal(check(withSe(tree('/bin/ls', '/bin/cat'), '/bin/cat'), dest).code, 0);
  const r = check(withSe(tree('/bin/ls', '/bin/cat'), '/bin/ls'), dest);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /kosmos-se is not signed by the same developer/);
  // An install from before kosmos-se shipped has none, so the first update carrying it is not held (the signed manifest covers its bytes).
  assert.equal(check(withSe(tree('/bin/ls', '/bin/cat'), '/bin/ls'), tree('/bin/ls', '/bin/cat')).code, 0);
});

/* kosmos#10228 slice 2c: kosmos-kc, the keychain lock check, is held to the installed signer the same way. */
function withKc(root, src) {
  const dst = path.join(root, 'app/bin/kosmos-kc');
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.copyFileSync(src, dst);
  fs.chmodSync(dst, 0o755);
  return root;
}
it('#10228: an installed kosmos-kc holds the update\'s copy to its signer; one signed by someone else is refused', () => {
  const dest = withKc(tree('/bin/ls', '/bin/cat'), '/bin/cat');
  // CONTROL: the update's kosmos-kc signed like the installed one.
  assert.equal(check(withKc(tree('/bin/ls', '/bin/cat'), '/bin/cat'), dest).code, 0);
  const r = check(withKc(tree('/bin/ls', '/bin/cat'), '/bin/ls'), dest);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /kosmos-kc is not signed by the same developer/);
  // An install from before kosmos-kc shipped has none, so the first update carrying it is not held.
  assert.equal(check(withKc(tree('/bin/ls', '/bin/cat'), '/bin/ls'), tree('/bin/ls', '/bin/cat')).code, 0);
});

/* kosmos#11865: runtime/bin/node may move between Node's team and ours, so it is also accepted against
   node_ours_req: the installed node's requirement with only its team swapped (node_swap_team picks which).
   The REAL INSTALL arms need a signed Kosmos on this computer and prove the swapped requirement's form against a part
   we already sign (kosmos-tunnel, with the identifier changed to its own), that Node's own node and an ad-hoc one fail
   it, and that Node's node passes the requirement offered back. node_swap_team's arms below need no install. */
function swapTeam(app, node) {
  const r = spawnSync('/bin/sh', ['-c', ['set -eu', fnSource('node_swap_team'), 'node_swap_team "$1" "$2"'].join('\n'), 'sh', app, node], { encoding: 'utf8' });
  return { code: r.status, out: r.stdout.trim() };
}
it('#11865: node_swap_team moves Node\'s node to the app\'s team, our node back to Node\'s, and offers nothing when both are Node\'s', () => {
  assert.deepEqual(swapTeam('AAAAAAAAAA', 'HX7739G8FX'), { code: 0, out: 'AAAAAAAAAA' });
  assert.deepEqual(swapTeam('AAAAAAAAAA', 'AAAAAAAAAA'), { code: 0, out: 'HX7739G8FX' });
  assert.deepEqual(swapTeam('HX7739G8FX', 'HX7739G8FX'), { code: 1, out: '' });
  // A node of a third team on an install of ours is offered our team, never Node's.
  assert.deepEqual(swapTeam('AAAAAAAAAA', 'CCCCCCCCCC'), { code: 0, out: 'AAAAAAAAAA' });
});
it('#11865: Node\'s team is offered back to node exactly while the app\'s update policy still names it for node', () => {
  const offered = /HX7739G8FX/.test(fnSource('node_swap_team'));
  const allowed = /<key>HX7739G8FX<\/key><array><string>node<\/string><\/array>/.test(SETUP);
  assert.equal(offered, allowed, 'node_swap_team and NSUpdateSecurityPolicy disagree about Node\'s team: drop or keep both');
});
function oursReq(dest, req) {
  const script = ['set -eu', fnSource('node_ours_req'), fnSource('node_swap_team'), fnSource('node_req_team'), 'node_ours_req "$1" "$2"'].join('\n');
  const r = spawnSync('/bin/sh', ['-c', script, 'sh', dest, req], { encoding: 'utf8' });
  return { code: r.status, out: r.stdout.trim() };
}
// Node's own release requirement, team HX7739G8FX as Node.js signs it today; if Node changes team, update it here.
const NODE_REQ = 'identifier node and anchor apple generic and certificate 1[field.1.2.840.113635.100.6.2.6] /* exists */ and certificate leaf[field.1.2.840.113635.100.6.1.13] /* exists */ and certificate leaf[subject.OU] = HX7739G8FX';
function adhocApp() {
  const root = fs.mkdtempSync(path.join(tmpRoot, 'adhoc-app-'));
  const app = path.join(root, 'app', 'Kosmos.app', 'Contents', 'MacOS');
  fs.mkdirSync(app, { recursive: true });
  fs.copyFileSync('/bin/ls', path.join(app, 'Kosmos'));
  fs.writeFileSync(path.join(root, 'app', 'Kosmos.app', 'Contents', 'Info.plist'),
    '<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict><key>CFBundleExecutable</key><string>Kosmos</string><key>CFBundleIdentifier</key><string>test.kosmos</string></dict></plist>');
  execFileSync('/usr/bin/codesign', ['--force', '--deep', '-s', '-', path.join(root, 'app', 'Kosmos.app')], { stdio: 'ignore' });
  return root;
}
it('#11865: an ad-hoc installed Kosmos.app has no team, so node gets no second requirement', () => {
  const r = oursReq(adhocApp(), NODE_REQ);
  assert.equal(r.code, 1, r.out);
  assert.equal(r.out, '');
});
it('#11865: no installed Kosmos.app, no second requirement', () => {
  const r = oursReq(tree('/bin/ls', '/bin/cat'), NODE_REQ);
  assert.equal(r.code, 1);
  assert.equal(r.out, '');
});
const REAL_TEAM = realSigned ? (/TeamIdentifier=([A-Z0-9]{10})/.exec(spawnSync('/usr/bin/codesign', ['-dv', REAL], { encoding: 'utf8' }).stderr) || [])[1] || '' : '';
real('REAL INSTALL #11865: the second requirement is the node one with only the team swapped, quoted', () => {
  const r = oursReq(realTree(), NODE_REQ);
  assert.equal(r.code, 0, r.out);
  assert.equal(r.out, NODE_REQ.replace('= HX7739G8FX', `= "${REAL_TEAM}"`));
});
real('REAL INSTALL #11865: no second requirement when it is not for node or has two team clauses', () => {
  const dest = realTree();
  assert.equal(oursReq(dest, NODE_REQ.replace('identifier node', 'identifier nodex')).out, '');
  assert.equal(oursReq(dest, NODE_REQ.replace('anchor apple generic', 'certificate leaf[subject.OU] = HX7739G8FX and anchor apple generic')).out, '');
  // CONTROL: the same call with the real inputs does build one.
  assert.notEqual(oursReq(dest, NODE_REQ).out, '');
});
real('REAL INSTALL #11865 step 3: an installed node of our team is offered Node\'s team, so a release with Node\'s node still installs', () => {
  const r = oursReq(realTree(), NODE_REQ.replace('HX7739G8FX', REAL_TEAM));
  assert.equal(r.code, 0, r.out);
  assert.equal(r.out, NODE_REQ.replace('= HX7739G8FX', '= "HX7739G8FX"'));
});
const REAL_TUNNEL = path.join(os.homedir(), '.local', 'share', 'kosmos', 'app', 'bin', 'kosmos-tunnel');
const REAL_NODE = path.join(os.homedir(), '.local', 'share', 'kosmos', 'runtime', 'bin', 'node');
const realParts = (name, fn) => test(name, { skip: realSigned && fs.existsSync(REAL_TUNNEL) && fs.existsSync(REAL_NODE) ? false : 'no signed Kosmos with its tunnel and runtime here' }, fn);
const verifies = (file, req) => spawnSync('/usr/bin/codesign', ['--verify', '--strict', `-R=${req}`, file]).status === 0;
// The installed runtime node is Node's own until this computer installs a release whose node we signed (step 3), and
// ours after. The arms that need a sample of Node's node, or of ours, run only when the installed one is that.
const REAL_NODE_TEAM = fs.existsSync(REAL_NODE) ? (/^TeamIdentifier=([A-Z0-9]{10})$/m.exec(spawnSync('/usr/bin/codesign', ['-dv', REAL_NODE], { encoding: 'utf8' }).stderr) || [])[1] || '' : '';
const nodeOf = (team, name, fn) => test(name, { skip: realSigned && fs.existsSync(REAL_TUNNEL) && REAL_NODE_TEAM === team ? false : `the installed runtime node here is not ${team === 'HX7739G8FX' ? 'Node\'s own' : 'ours'} (team ${REAL_NODE_TEAM || 'none'})` }, fn);
// A sample of Node's own node that does not change when this computer installs our node: the installed one while it
// is still Node's, else the node running this test if Node signed it, else bin/node from a cached Node download.
const teamOf = (file) => (/^TeamIdentifier=([A-Z0-9]{10})$/m.exec(spawnSync('/usr/bin/codesign', ['-dv', file], { encoding: 'utf8' }).stderr) || [])[1] || '';
const NODE_SAMPLE = (() => {
  if (!realSigned || !fs.existsSync(REAL_TUNNEL)) return '';
  if (REAL_NODE_TEAM === 'HX7739G8FX') return REAL_NODE;
  if (process.platform === 'darwin' && teamOf(process.execPath) === 'HX7739G8FX') return process.execPath;
  const cache = path.join(os.homedir(), '.cache', 'kosmos-node-runtime');
  const tgz = fs.existsSync(cache) ? fs.readdirSync(cache).filter((f) => /^node-v[\d.]+-darwin-arm64\.tar\.gz$/.test(f)).sort().pop() : '';
  if (!tgz) return '';
  const out = fs.mkdtempSync(path.join(tmpRoot, 'node-sample-'));
  const inner = `${tgz.replace(/\.tar\.gz$/, '')}/bin/node`;
  if (spawnSync('/usr/bin/tar', ['-xzf', path.join(cache, tgz), '-C', out, inner]).status !== 0) return '';
  const f = path.join(out, inner);
  return teamOf(f) === 'HX7739G8FX' ? f : '';
})();
const nodeSample = (name, fn) => test(name, { skip: realSigned && fs.existsSync(REAL_TUNNEL) && NODE_SAMPLE ? false : 'no signed Kosmos here, or no sample of Node\'s own node' }, fn);
nodeOf(REAL_TEAM || '-', 'REAL INSTALL #11865: our own installed node satisfies the requirement swapped to our team, and not the one offered back', () => {
  const alt = oursReq(realTree(), NODE_REQ).out;
  assert.ok(verifies(REAL_NODE, alt), 'our node fails the requirement swapped to our team');
  assert.ok(!verifies(REAL_NODE, NODE_REQ), 'our node passes Node\'s own requirement');
});
/* The whole path a release with Node's node depends on, once an install is on ours: our node installed, Node's node staged, through
   update_signer_ok. It needs a node of our team installed here, so it runs only once this computer has installed a
   release whose node we signed; the control is the same pair with node_swap_team's way back removed. */
test('REAL INSTALL #11865 step 3: an install on our node accepts Node\'s node, and refuses it without the way back', {
  skip: !(realSigned && fs.existsSync(REAL_TUNNEL) && REAL_NODE_TEAM && REAL_NODE_TEAM === REAL_TEAM) ? 'the installed runtime node here is not ours'
    : NODE_SAMPLE ? false : 'no sample of Node\'s own node here (no Node-signed node installed, running or in the download cache)',
}, () => {
  const withNode = (file) => {
    const root = realTree();
    fs.mkdirSync(path.join(root, 'runtime', 'bin'), { recursive: true });
    fs.copyFileSync(file, path.join(root, 'runtime', 'bin', 'node'));
    return root;
  };
  const stage = withNode(NODE_SAMPLE), dest = withNode(REAL_NODE);
  const r = check(stage, dest);
  assert.equal(r.code, 0, r.out);
  const oneWay = fnSource('node_swap_team').replace(/\n  elif [^\n]*/, '');
  assert.notEqual(oneWay, fnSource('node_swap_team'), 'CONTROL: the way back was not removed');
  const script = ['set -eu', 'info() { printf "%s\\n" "$*"; }', fnSource('update_signer_ok'), fnSource('node_ours_req'), oneWay,
    fnSource('node_req_team'), 'update_signer_ok "$1" "$2"'].join('\n');
  const c = spawnSync('/bin/sh', ['-c', script, 'sh', stage, dest], { encoding: 'utf8' });
  assert.equal(c.status, 1, c.stdout + c.stderr);
  assert.match(c.stdout, /runtime\/bin\/node is not signed by the same developer/);
});
nodeSample('REAL INSTALL #11865: a part we sign satisfies the swapped requirement, and Node\'s own node does not', () => {
  const alt = oursReq(realTree(), NODE_REQ).out;
  assert.ok(alt, 'no second requirement was built');
  assert.ok(verifies(REAL_TUNNEL, alt.replace('identifier node', 'identifier "kosmos-tunnel"')), 'our own signed tunnel fails the swapped requirement');
  assert.ok(!verifies(NODE_SAMPLE, alt), 'Node\'s node passes the requirement meant for ours');
  assert.ok(verifies(NODE_SAMPLE, NODE_REQ), 'CONTROL failed: Node\'s node does not satisfy its own requirement');
});
nodeSample('REAL INSTALL #11865 step 3: Node\'s own node satisfies the requirement offered back to an install of our node, and an ad-hoc one does not', () => {
  const back = oursReq(realTree(), NODE_REQ.replace('HX7739G8FX', REAL_TEAM)).out;
  assert.ok(back, 'no requirement was offered back');
  assert.ok(verifies(NODE_SAMPLE, back), 'Node\'s own node fails the requirement offered back');
  const adhoc = path.join(fs.mkdtempSync(path.join(tmpRoot, 'adhoc-node-')), 'node');
  fs.copyFileSync(NODE_SAMPLE, adhoc);
  execFileSync('/usr/bin/codesign', ['--force', '-s', '-', adhoc], { stdio: 'ignore' });
  assert.ok(!verifies(adhoc, back), 'an ad-hoc node passes the requirement offered back');
});
realParts('REAL INSTALL #11865: with the second requirement in reach, the installed node is still accepted and an ad-hoc one refused', () => {
  const withNode = (root, adhoc) => {
    const dst = path.join(root, 'runtime', 'bin', 'node');
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(REAL_NODE, dst);
    if (adhoc) execFileSync('/usr/bin/codesign', ['--force', '-s', '-', dst], { stdio: 'ignore' });
    return root;
  };
  const dest = withNode(realTree(), false);
  assert.equal(check(withNode(realTree(), false), dest).code, 0, 'CONTROL: the same installed node is refused');
  const r = check(withNode(realTree(), true), dest);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /runtime\/bin\/node is not signed by the same developer/);
});

/* kosmos#11865 review 1: the plumbing inside update_signer_ok, decided by the second requirement alone. node_ours_req
   is replaced by a stub that records what it was given and prints a requirement of the test's choosing, so these
   arms run on any Mac, with or without a signed Kosmos. */
function checkStub(stage, dest, printed) {
  const log = path.join(fs.mkdtempSync(path.join(tmpRoot, 'stub-')), 'args');
  const stub = 'node_ours_req() { printf "%s|%s\\n" "$1" "$2" >> "$STUB_LOG"; [ -n "$STUB_REQ" ] || return 1; printf "%s\\n" "$STUB_REQ"; }';
  const script = ['set -eu', '(set -o pipefail) 2>/dev/null && set -o pipefail', 'info() { printf "%s\\n" "$*"; }', fnSource('update_signer_ok'), stub, 'update_signer_ok "$1" "$2"'].join('\n');
  const r = spawnSync('/bin/sh', ['-c', script, 'sh', stage, dest], { encoding: 'utf8', env: { ...process.env, STUB_LOG: log, STUB_REQ: printed } });
  return { code: r.status, out: r.stdout + r.stderr, args: fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n') : [] };
}
const CAT_REQ = 'identifier "com.apple.cat" and anchor apple';
it('#11865: a node that fails the installed requirement is accepted when it satisfies the second one', () => {
  const dest = tree('/bin/ls', '/bin/cat');
  const r = checkStub(tree('/bin/cat', '/bin/cat'), dest, CAT_REQ);
  assert.equal(r.code, 0, r.out);
  assert.equal(r.args.length, 1, 'asked once, for node only');
  assert.match(r.args[0], new RegExp('^' + dest.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\|identifier "com\\.apple\\.ls" and anchor apple$'), r.args[0]);
});
it('#11865: with no second requirement, the same node is refused', () => {
  const r = checkStub(tree('/bin/cat', '/bin/cat'), tree('/bin/ls', '/bin/cat'), '');
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /runtime\/bin\/node is not signed by the same developer/);
});
it('#11865: a node that satisfies neither requirement is refused', () => {
  const r = checkStub(tree('/bin/cat', '/bin/cat', { adhoc: ['runtime/bin/node'] }), tree('/bin/ls', '/bin/cat'), CAT_REQ);
  assert.equal(r.code, 1, r.out);
});
it('#11865: no other part is offered the second requirement', () => {
  const r = checkStub(tree('/bin/ls', '/bin/ls'), tree('/bin/ls', '/bin/cat'), 'identifier "com.apple.ls" and anchor apple');
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /kosmos-tunnel is not signed by the same developer/);
  assert.equal(r.args.length, 0, 'the tunnel asked node_ours_req');
});
it('#11865: a node that already passes the installed requirement never asks for the second', () => {
  const r = checkStub(tree('/bin/ls', '/bin/cat'), tree('/bin/ls', '/bin/cat'), CAT_REQ);
  assert.equal(r.code, 0, r.out);
  assert.equal(r.args.length, 0);
});
it('#11865: a symlinked node is refused even when its target satisfies the second requirement', () => {
  const stage = tree(null, '/bin/cat');
  fs.mkdirSync(path.join(stage, 'runtime/bin'), { recursive: true });
  fs.symlinkSync('/bin/cat', path.join(stage, 'runtime/bin/node'));
  const r = checkStub(stage, tree('/bin/ls', '/bin/cat'), CAT_REQ);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /runtime\/bin\/node is not signed by the same developer/);
  // CONTROL: the same target as a real file is accepted through the second requirement.
  assert.equal(checkStub(tree('/bin/cat', '/bin/cat'), tree('/bin/ls', '/bin/cat'), CAT_REQ).code, 0);
});
