'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#11865 step 2: tools/lib/sign-node.sh signs the runtime node with identifier node, hardened runtime and
 * native-app/node.entitlements, and checks it still runs. tools/build-kosmos-bundle.sh calls it when KOSMOS_SIGN_NODE_OURS=1,
 * or (step 3) when the switch is unset or empty and the build signs with our own Developer ID; =0 never calls it.
 *
 * Signs ad-hoc ("-"), never with the release key, so no keychain is asked for anything. A copy of a standalone node
 * (the installed Kosmos runtime, or the node running this test) stands in for Node's download.
 *
 *   node --test tools.sign-node-11865.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

// A standalone node, as the cut ships (nodejs.org's, one file): a launcher that loads a separate libnode (Homebrew's)
// stops running once copied, which would answer a different question. The installed Kosmos runtime, else this node.
const standalone = (f) => fs.existsSync(f) && !/libnode/.test(spawnSync('/usr/bin/otool', ['-L', f], { encoding: 'utf8' }).stdout || 'libnode');
const SOURCE = process.platform !== 'darwin' ? null
  : [path.join(os.homedir(), '.local', 'share', 'kosmos', 'runtime', 'bin', 'node'), process.execPath].find(standalone) || null;
const MAC = process.platform !== 'darwin' ? 'macOS codesign' : true;
const it = (name, fn) => test(name, { skip: MAC === true ? false : MAC }, fn);
const REPO = __dirname;
// kosmos#11892: the switch arm and the node_desc_ok arm below skip on Windows.
const BASH = require('./test-support/skip-on-win32').skipOnWin32('it runs tools/build-kosmos-bundle.sh and tools/lib/sign-node.sh, the Mac bundle build, through /bin/bash by an absolute POSIX path; bundles are built and signed only on a Mac');
const ENT = path.join(REPO, 'native-app', 'node.entitlements');
const BUILD = fs.readFileSync(path.join(REPO, 'tools', 'build-kosmos-bundle.sh'), 'utf8');

let tmp;
test.before(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-signnode-11865-')); });
// This file is on the macOS-only list so these run there: on a Mac with no standalone node, fail rather than skip.
it('a standalone node to test with is on this Mac (the installed Kosmos runtime, or a nodejs.org node running this test)', () => {
  assert.ok(SOURCE, 'none found, so every arm below would test nothing: install Kosmos here, or run the test under a nodejs.org node (a Homebrew node loads a separate libnode)');
});
test.after(() => { fs.rmSync(tmp, { recursive: true, force: true }); });

function copyNode() {
  // Not named node, so the identifier comes from sign_node_ours's -i node and not from the file's name.
  const dst = path.join(fs.mkdtempSync(path.join(tmp, 'n-')), 'runtime-bin');
  fs.copyFileSync(SOURCE, dst);
  fs.chmodSync(dst, 0o755);
  return dst;
}
function sign(node, ent = ENT) {
  const script = '. "$1/tools/lib/codesign-retry.sh"; . "$1/tools/lib/sign-node.sh"; sign_node_ours "$2" - "$3"';
  const r = spawnSync('/bin/bash', ['-c', script, 'bash', REPO, node, ent], { encoding: 'utf8', env: { ...process.env, KOSMOS_CODESIGN_TS_DELAYS: '' } });
  return { code: r.status, out: r.stdout + r.stderr };
}
const desc = (f) => spawnSync('/usr/bin/codesign', ['-dv', f], { encoding: 'utf8' }).stderr;
const ents = (f) => spawnSync('/usr/bin/codesign', ['-d', '--entitlements', '-', '--xml', f], { encoding: 'utf8' }).stdout;
const HOT = 'let s = 0; for (let i = 0; i < 5e7; i++) s += i % 7; process.exit(s > 0 ? 0 : 1)';

it('signs node with identifier node, hardened runtime, allow-jit and disable-library-validation, and it runs', () => {
  const node = copyNode();
  const r = sign(node);
  assert.equal(r.code, 0, r.out);
  const d = desc(node);
  assert.match(d, /^Identifier=node$/m);
  assert.match(d, /flags=0x[0-9a-f]+\([a-z,]*runtime[a-z,]*\)/);
  const e = ents(node);
  assert.match(e, /com\.apple\.security\.cs\.allow-jit/);
  assert.match(e, /com\.apple\.security\.cs\.disable-library-validation/);
  assert.equal((e.match(/<key>/g) || []).length, 2, 'more than the two: ' + e);
  assert.equal(spawnSync(node, ['-e', HOT]).status, 0);
});

it('CONTROL: the same node with hardened runtime and no entitlements does not run, so the entitlements are what make it run', () => {
  const node = copyNode();
  assert.equal(spawnSync('/usr/bin/codesign', ['--force', '--options', 'runtime', '-s', '-', '-i', 'node', node]).status, 0);
  assert.notEqual(spawnSync(node, ['-e', HOT]).status, 0);
});

it('refuses, naming why, a node signed without allow-jit (empty entitlements)', () => {
  const node = copyNode();
  const empty = path.join(tmp, 'empty.entitlements');
  fs.writeFileSync(empty, '<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0"><dict/></plist>\n');
  const r = sign(node, empty);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /does not carry allow-jit/);
});

it('refuses a node signed by any team but KOSMOS_SIGN_TEAM_ID (a named identity that signed ad-hoc stands in)', () => {
  const node = copyNode();
  // The seam swaps the named identity for ad-hoc, so the signature carries no team, as a wrong team would not match.
  const seam = path.join(path.dirname(node), 'cs-adhoc');
  fs.writeFileSync(seam, '#!/bin/bash\na=(); while [ $# -gt 0 ]; do case "$1" in -s) a+=(-s -); shift 2 ;; --timestamp) a+=(--timestamp=none); shift ;; *) a+=("$1"); shift ;; esac; done; exec /usr/bin/codesign "${a[@]}"\n');
  fs.chmodSync(seam, 0o755);
  const script = '. "$1/tools/lib/codesign-retry.sh"; . "$1/tools/lib/sign-node.sh"; sign_node_ours "$2" "Developer ID Application: Someone (AAAAAAAAAA)" "$3"';
  const r = spawnSync('/bin/bash', ['-c', script, 'bash', REPO, node, ENT], { encoding: 'utf8', env: { ...process.env, KOSMOS_CODESIGN_TS_DELAYS: '', KOSMOS_CODESIGN_CMD: seam, KOSMOS_SIGN_TEAM_ID: 'BBBBBBBBBB' } });
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stderr, /team is not BBBBBBBBBB/);
});

const PLIST = (keys) => '<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0"><dict>' + keys.map((k) => `<key>com.apple.security.cs.${k}</key><true/>`).join('') + '</dict></plist>\n';
it('refuses a node signed with more than allow-jit and disable-library-validation', () => {
  const node = copyNode();
  const wide = path.join(tmp, 'wide.entitlements');
  fs.writeFileSync(wide, PLIST(['allow-jit', 'disable-library-validation', 'allow-unsigned-executable-memory']));
  const r = sign(node, wide);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /carries more than allow-jit and disable-library-validation/);
});
it('refuses a node signed with allow-jit alone, which loads no native module of another team', () => {
  const node = copyNode();
  const jit = path.join(tmp, 'jit.entitlements');
  fs.writeFileSync(jit, PLIST(['allow-jit']));
  const r = sign(node, jit);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /does not carry disable-library-validation/);
});
/* kosmos#11865 review 8, measured: under hardened runtime, library validation refuses a native module that is not of the
   node's team. A node signed with our entitlements loads one (dlopen succeeds and the module, which registers nothing,
   is then reported as not self-registering); the control, allow-jit alone, is refused by its code signature. Needs a C
   compiler, so it skips where there is none. */
const CC = ['/usr/bin/cc'].find((c) => fs.existsSync(c) && spawnSync(c, ['--version'], { env: { ...process.env, DEVELOPER_DIR: '/Library/Developer/CommandLineTools' } }).status === 0);
test('a node signed with our entitlements loads a native module of another team, and one with allow-jit alone does not', { skip: BASH || (CC ? false : 'no C compiler here') }, () => {
  const dir = fs.mkdtempSync(path.join(tmp, 'addon-'));
  fs.writeFileSync(path.join(dir, 'a.c'), 'int kosmos_probe(void) { return 42; }\n');
  const built = spawnSync(CC, ['-bundle', '-undefined', 'dynamic_lookup', '-o', path.join(dir, 'a.node'), path.join(dir, 'a.c')], { env: { ...process.env, DEVELOPER_DIR: '/Library/Developer/CommandLineTools' }, encoding: 'utf8' });
  assert.equal(built.status, 0, built.stderr);
  const load = (ent) => {
    const node = copyNode();
    assert.equal(spawnSync('/usr/bin/codesign', ['--force', '--options', 'runtime', '-i', 'node', '--entitlements', ent, '-s', '-', node]).status, 0);
    const r = spawnSync(node, ['-e', 'try { process.dlopen({ exports: {} }, process.argv[1]) } catch (e) { console.log(e.message) }', path.join(dir, 'a.node')], { encoding: 'utf8' });
    return r.stdout + r.stderr;
  };
  const jit = path.join(tmp, 'jit-only.entitlements');
  fs.writeFileSync(jit, PLIST(['allow-jit']));
  assert.match(load(ENT), /did not self-register/, 'our node did not get past dlopen');
  const refused = load(jit);
  assert.doesNotMatch(refused, /did not self-register/, 'CONTROL: allow-jit alone loaded the module');
  assert.match(refused, /code signature|not valid for use in process|different Team IDs/);
});

it('refuses a symlink and a missing entitlements file without signing anything', () => {
  const node = copyNode();
  const before = fs.readFileSync(node);
  const link = path.join(path.dirname(node), 'link');
  fs.symlinkSync(node, link);
  const l = sign(link), e = sign(node, path.join(tmp, 'nope.entitlements'));
  assert.equal(l.code, 1, l.out);
  assert.match(l.out, /is not a file/);
  assert.equal(e.code, 1, e.out);
  assert.match(e.out, /no entitlements at/);
  assert.doesNotMatch(l.out + e.out, /replacing existing signature/, 'codesign ran');
  assert.ok(fs.readFileSync(node).equals(before), 'the node was re-signed anyway');
});

test('the bundle build calls sign_node_ours once, inside the switch, before the runtime is first run, and notarises it only then', () => {
  const at = BUILD.indexOf('case "$_node_switch" in');
  assert.notEqual(at, -1, 'the switch is gone from tools/build-kosmos-bundle.sh');
  const block = BUILD.slice(at, BUILD.indexOf('\nesac\n', at));
  assert.match(block, /sign_node_ours "\$STAGE\/runtime\/bin\/node" "\$_codesign_id" "\$REPO\/native-app\/node\.entitlements" \|\| \{/);
  assert.equal((BUILD.match(/sign_node_ours /g) || []).length, 1, 'sign_node_ours is called outside the switch');
  assert.ok(BUILD.indexOf('chmod +x "$STAGE/runtime/bin/node"') < at && at < BUILD.indexOf('"$STAGE/runtime/bin/node" --version >/dev/null'), 'signed before the runtime is first proven to run');
  assert.match(BUILD, /notarize_binaries [^\n]*\$\{_node_ours:\+"\$_node_ours"\}/);
});

/* The switch itself, lifted from the build and run under bash with sign_node_ours stubbed, against a tree that does
   or does not carry step 1. */
function runSwitch(value, withStep1, id = 'Developer ID Application: T (BBBBBBBBBB)', appDefault) {
  // From the build's own _node_ours="" line through esac, so the lifted part starts as the build does.
  const at = BUILD.indexOf('_node_ours=""\n_node_sha=""\n_node_switch="${KOSMOS_SIGN_NODE_OURS:-}"\n');
  assert.notEqual(at, -1, 'the switch no longer follows _node_ours="" and _node_sha=""');
  const block = BUILD.slice(at, BUILD.indexOf('\nesac\n', at) + 6);
  const repo = fs.mkdtempSync(path.join(tmp, 'repo-'));
  fs.mkdirSync(path.join(repo, 'install'));
  // Step 1, with step 3's swap back: node_ours_req takes its team from node_swap_team, which offers Node's team.
  const swap = 'node_swap_team() {\n  elif [ "$1" != HX7739G8FX ]; then printf \'%s\\n\' HX7739G8FX\n}\n';
  const noswap = 'update_signer_ok() {\n  alt="$(node_ours_req "$dest" "$req")" || alt=""\n}\nnode_ours_req() {\n}\n';
  const step1 = 'update_signer_ok() {\n  alt="$(node_ours_req "$dest" "$req")" || alt=""\n}\nnode_ours_req() {\n  to="$(node_swap_team "$ours" "$theirs")" || return 1\n}\n' + swap;
  const line = (names) => `      <key>BBBBBBBBBB</key><array>${names.map((n) => `<string>${n}</string>`).join('')}</array>\n`;
  const policy = (names) => `    <key>AllowProcesses</key><dict>\n${line(names)}    </dict>\n`;
  fs.writeFileSync(path.join(repo, 'install', 'setup.sh'), {
    true: step1 + policy(['com.chaoskosmos.kosmos', 'node']),
    noswap: noswap + policy(['com.chaoskosmos.kosmos', 'node']),
    swapuncalled: 'update_signer_ok() {\n}\nnode_ours_req() {\n  to="$(node_swap_team "$ours" "$theirs")" || return 1\n}\n' + swap + policy(['com.chaoskosmos.kosmos', 'node']),
    false: 'update_signer_ok() {\n}\n' + policy(['com.chaoskosmos.kosmos', 'node']),
    uncalled: 'update_signer_ok() {\n}\nnode_ours_req() {\n}\n' + policy(['com.chaoskosmos.kosmos', 'node']),
    nopolicy: step1 + policy(['com.chaoskosmos.kosmos']),
    outside: 'update_signer_ok() {\n}\nnode_ours_req() {\n  alt="$(node_ours_req "$dest" "$req")" || alt=""\n}\n' + policy(['com.chaoskosmos.kosmos', 'node']),
    elsewhere: step1 + policy(['com.chaoskosmos.kosmos']) + line(['com.chaoskosmos.kosmos', 'node']),
  }[String(withStep1)]);
  const stage = fs.mkdtempSync(path.join(tmp, 'stage-'));
  fs.mkdirSync(path.join(stage, 'runtime', 'bin'), { recursive: true });
  fs.writeFileSync(path.join(stage, 'runtime', 'bin', 'node'), 'n');
  // The real sign-node.sh (node_sign_auto, node_swap_back_ok), then sign_node_ours stubbed over it.
  const script = ['set -euo pipefail', `. '${REPO}/tools/lib/sign-node.sh'`, 'sign_node_ours() { echo "SIGNED $1"; }', `_codesign_id='${id}'`, block, 'echo "OURS=$_node_ours"'].join('\n');
  const env = { ...process.env, REPO: repo, STAGE: stage, KOSMOS_SIGN_TEAM_ID: 'BBBBBBBBBB' };
  if (value === undefined) delete env.KOSMOS_SIGN_NODE_OURS; else env.KOSMOS_SIGN_NODE_OURS = value;
  if (appDefault === undefined) delete env.KOSMOS_SIGN_APP_DEFAULT; else env.KOSMOS_SIGN_APP_DEFAULT = appDefault;
  const r = spawnSync('/bin/bash', ['-c', `REPO="$REPO"; STAGE="$STAGE"\n${script}`], { encoding: 'utf8', env });
  return { code: r.status, out: r.stdout + r.stderr };
}
test('the switch: unset signs with a Developer ID and not ad-hoc (step 3); 0 signs nothing; 1 signs only with a Developer ID in a tree carrying step 1; any other value stops the build', { skip: BASH }, () => {
  // 0 signs nothing, with any identity; unset with an ad-hoc identity signs nothing either. (Not every local build is
  // ad-hoc: one with the default Developer ID, on a Mac holding it, signs node.)
  for (const [v, id] of [['0', 'Developer ID Application: T (BBBBBBBBBB)'], [undefined, '-'], ['', '-'], ['0', '-'], ['0', 'Apple Development: X (CCCCCCCCCC)']]) {
    const r = runSwitch(v, true, id);
    assert.equal(r.code, 0, `${v}/${id}: ${r.out}`);
    assert.doesNotMatch(r.out, /SIGNED/);
    assert.match(r.out, /^OURS=$/m);
  }
  // Unset with any identity it cannot recognise as ours stops the build and asks for 0 or 1: our certificate by
  // SHA-1 hash, another team, our team's non Developer ID certificate.
  for (const id of ['0123456789ABCDEF0123456789ABCDEF01234567', 'Apple Development: X (CCCCCCCCCC)', 'X', 'Apple Development: X (BBBBBBBBBB)']) {
    for (const v of [undefined, '']) {
      const r = runSwitch(v, true, id);
      assert.equal(r.code, 1, `${v}/${id}: ${r.out}`);
      assert.doesNotMatch(r.out, /SIGNED/);
      assert.ok(r.out.includes(`KOSMOS_SIGN_NODE_OURS is unset or empty and "${id}" is not recognisably Kosmos's Developer ID (BBBBBBBBBB): set KOSMOS_SIGN_NODE_OURS=1 if it is ours, or 0`), `${id}: ${r.out}`);
    }
  }
  // Unset with a Developer ID takes the on path, guards included (kosmos#11865 step 3).
  const auto = runSwitch(undefined, true);
  assert.equal(auto.code, 0, auto.out);
  assert.match(auto.out, /SIGNED .*runtime\/bin\/node/);
  const autoEmpty = runSwitch('', true);
  assert.equal(autoEmpty.code, 0, autoEmpty.out);
  assert.match(autoEmpty.out, /SIGNED .*runtime\/bin\/node/, 'an empty switch is unset, not 0');
  assert.match(autoEmpty.out, /^OURS=.*runtime\/bin\/node$/m);
  assert.match(auto.out, /^OURS=.*runtime\/bin\/node$/m);
  const autoNoStep1 = runSwitch(undefined, false);
  assert.equal(autoNoStep1.code, 1, autoNoStep1.out);
  assert.match(autoNoStep1.out, /has no node_ours_req/);
  assert.doesNotMatch(autoNoStep1.out, /SIGNED/);
  const on = runSwitch('1', true);
  assert.equal(on.code, 0, on.out);
  assert.match(on.out, /SIGNED .*runtime\/bin\/node/);
  assert.match(on.out, /^OURS=.*runtime\/bin\/node$/m);
  const noStep1 = runSwitch('1', false);
  assert.equal(noStep1.code, 1, noStep1.out);
  assert.match(noStep1.out, /has no node_ours_req/);
  assert.doesNotMatch(noStep1.out, /SIGNED/);
  const uncalled = runSwitch('1', 'uncalled');
  assert.equal(uncalled.code, 1, uncalled.out);
  assert.match(uncalled.out, /does not call it/);
  const nopolicy = runSwitch('1', 'nopolicy');
  assert.equal(nopolicy.code, 1, nopolicy.out);
  assert.match(nopolicy.out, /does not name node under BBBBBBBBBB/);
  const outside = runSwitch('1', 'outside'), elsewhere = runSwitch('1', 'elsewhere');
  assert.equal(outside.code, 1, outside.out); assert.match(outside.out, /does not call it/);
  assert.equal(elsewhere.code, 1, elsewhere.out); assert.match(elsewhere.out, /does not name node under/);
  assert.doesNotMatch(uncalled.out + nopolicy.out + outside.out + elsewhere.out, /SIGNED/);
  // The default identity alone turns it on, even when its text names no team (the first case arm on its own).
  const byDefault = runSwitch(undefined, true, 'Our Cert', 'Our Cert');
  assert.equal(byDefault.code, 0, byDefault.out);
  assert.match(byDefault.out, /SIGNED .*runtime\/bin\/node/);
  // CONTROL: the same identity without it as the default is not recognised.
  const notDefault = runSwitch(undefined, true, 'Our Cert');
  assert.equal(notDefault.code, 1, notDefault.out);
  assert.doesNotMatch(notDefault.out, /SIGNED/);
  // An explicit 0 says so in the cut log; auto staying off for ad-hoc does not.
  assert.match(runSwitch('0', true).out, /^==> keeping Node's signature on the runtime node \(KOSMOS_SIGN_NODE_OURS=0\)$/m);
  assert.doesNotMatch(runSwitch(undefined, true, '-').out, /keeping Node's signature/);
  // An explicit 0 with an unrecognised identity builds, keeping Node's signature.
  const hashOff = runSwitch('0', true, '0123456789ABCDEF0123456789ABCDEF01234567');
  assert.equal(hashOff.code, 0, hashOff.out);
  assert.doesNotMatch(hashOff.out, /SIGNED/);
  // The same guards hold with the switch unset (the step 3 default), and name the default and the =0 way out.
  for (const [tree, why] of [['uncalled', /does not call it/], ['nopolicy', /does not name node under BBBBBBBBBB/], ['outside', /does not call it/], ['elsewhere', /does not name node under/]]) {
    const r = runSwitch(undefined, tree);
    assert.equal(r.code, 1, `${tree}: ${r.out}`);
    assert.match(r.out, why);
    assert.match(r.out, /KOSMOS_SIGN_NODE_OURS is unset/);
    // =0 is offered only where it is a way out: a tree without step 1 has no swap back either, so =0 would stop too.
    if (/does not call it/.test(String(why))) assert.doesNotMatch(r.out, /KOSMOS_SIGN_NODE_OURS=0/);
    else assert.match(r.out, /KOSMOS_SIGN_NODE_OURS=0 keeps Node's signature/);
    assert.doesNotMatch(r.out, /SIGNED/);
  }
  assert.match(noStep1.out, /^KOSMOS_SIGN_NODE_OURS=1, but/m, 'an explicit 1 is named as such');
  // Step 3: a Developer ID build, on or off, refuses a setup.sh that does not offer Node's team back; ad-hoc does not ask.
  for (const v of [undefined, '1', '0']) {
    const r = runSwitch(v, 'noswap');
    assert.equal(r.code, 1, `${v}: ${r.out}`);
    assert.match(r.out, /does not offer Node's team back to an install already on our node/);
    assert.doesNotMatch(r.out, /SIGNED/);
  }
  // The swap back counts only while update_signer_ok asks node_ours_req (review 8).
  const uncalledSwap = runSwitch('0', 'swapuncalled');
  assert.equal(uncalledSwap.code, 1, uncalledSwap.out);
  assert.match(uncalledSwap.out, /does not offer Node's team back/);
  assert.equal(runSwitch('0', 'noswap', '-').code, 0, 'an ad-hoc =0 build asked for the swap back');
  assert.equal(runSwitch(undefined, 'noswap', '-').code, 0, 'an ad-hoc unset build asked for the swap back');
  const adhoc = runSwitch('1', true, '-');
  assert.equal(adhoc.code, 1, adhoc.out);
  assert.match(adhoc.out, /needs a Developer ID/);
  assert.doesNotMatch(adhoc.out, /SIGNED/);
  for (const v of ['yes', 'true', 'on', '2']) {
    const r = runSwitch(v, true);
    assert.equal(r.code, 1, `${v}: ${r.out}`);
    assert.match(r.out, /must be 0 or 1/);
  }
});
test('the real install/setup.sh offers Node\'s team back (node_swap_back_ok), and a copy without node_swap_team does not', { skip: BASH }, () => {
  const setup = fs.readFileSync(path.join(REPO, 'install', 'setup.sh'), 'utf8');
  const ok = (text) => {
    const f = path.join(fs.mkdtempSync(path.join(tmp, 'swapback-')), 'setup.sh');
    fs.writeFileSync(f, text);
    return spawnSync('/bin/bash', ['-c', '. "$1/tools/lib/sign-node.sh"; node_swap_back_ok "$2"', 'bash', REPO, f]).status;
  };
  assert.equal(ok(setup), 0, 'the real setup.sh fails node_swap_back_ok');
  const cut = setup.replace(/\nnode_swap_team\(\) \{\n[\s\S]*?\n\}\n/, '\n');
  assert.notEqual(cut, setup, 'CONTROL: the test did not remove node_swap_team');
  assert.equal(ok(cut), 1, 'a setup.sh without node_swap_team passes');
});
test('when node is signed, the build holds it to its post-signing sha after notarisation', () => {
  assert.match(BUILD, /_node_sha="\$\(shasum -a 256 "\$_node_ours"/);
  assert.match(BUILD, /\[ -z "\$_node_ours" \] \|\| \[ "\$\(shasum -a 256 "\$_node_ours" \| awk '\{print \$1\}'\)" = "\$_node_sha" \]/);
  assert.ok(BUILD.indexOf('notarize_binaries "$STAGE/app/bin/kosmos-app"') < BUILD.indexOf('[ -z "$_node_ours" ] ||'), 'checked after notarising');
});

/* node_desc_ok on canned codesign -dv text: the accept side of the team check, which an ad-hoc signature cannot reach. */
function descOk(desc, team) {
  const r = spawnSync('/bin/bash', ['-c', '. "$1/tools/lib/sign-node.sh"; node_desc_ok "$2" "$3"', 'bash', REPO, desc, team], { encoding: 'utf8' });
  return { code: r.status, err: r.stderr };
}
const DESC = (id, flags, team, auth = `Developer ID Application: Someone (${team})`, ts = 'Timestamp=Dec 26, 2026 at 1:00:00 PM') =>
  `Executable=/x/node\nIdentifier=${id}\nFormat=Mach-O thin (arm64)\nCodeDirectory v=20500 size=1 flags=${flags} hashes=1+7 location=embedded\nAuthority=${auth}\nAuthority=Developer ID Certification Authority\nAuthority=Apple Root CA\n${ts}\nTeamIdentifier=${team}\n`;
test('node_desc_ok: accepts our team on a timestamped Developer ID with runtime; refuses another team or certificate, no timestamp, another identifier, no runtime', { skip: BASH }, () => {
  assert.equal(descOk(DESC('node', '0x10000(runtime)', 'BBBBBBBBBB'), 'BBBBBBBBBB').code, 0);
  assert.equal(descOk(DESC('node', '0x10002(adhoc,runtime)', 'not set'), '').code, 0, 'ad-hoc: no team asked');
  const other = descOk(DESC('node', '0x10000(runtime)', 'CCCCCCCCCC'), 'BBBBBBBBBB');
  assert.equal(other.code, 1); assert.match(other.err, /team is not BBBBBBBBBB/);
  const prefix = descOk(DESC('node', '0x10000(runtime)', 'BBBBBBBBBBX'), 'BBBBBBBBBB');
  assert.equal(prefix.code, 1, 'a team that only starts with ours');
  const id = descOk(DESC('node-55', '0x10000(runtime)', 'BBBBBBBBBB'), 'BBBBBBBBBB');
  assert.equal(id.code, 1); assert.match(id.err, /identifier is not node/);
  const dev = descOk(DESC('node', '0x10000(runtime)', 'BBBBBBBBBB', 'Apple Development: Someone (BBBBBBBBBB)'), 'BBBBBBBBBB');
  assert.equal(dev.code, 1); assert.match(dev.err, /not a Developer ID Application/);
  const nots = descOk(DESC('node', '0x10000(runtime)', 'BBBBBBBBBB', undefined, 'Signed Time=Dec 26, 2026'), 'BBBBBBBBBB');
  assert.equal(nots.code, 1); assert.match(nots.err, /no secure timestamp/);
  const split = descOk(DESC('node', '0x10000(runtime)', 'BBBBBBBBBB', 'Developer ID Application: Someone\nAuthority=Other (BBBBBBBBBB)'), 'BBBBBBBBBB');
  assert.equal(split.code, 1, 'the team must be on the Developer ID Application line itself');
  const rt = descOk(DESC('node', '0x0(none)', 'BBBBBBBBBB'), 'BBBBBBBBBB');
  assert.equal(rt.code, 1); assert.match(rt.err, /no hardened runtime/);
});
