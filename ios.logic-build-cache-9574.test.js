'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#9574: tools/ios-logic-build-cache.sh, which every ios/LogicTests/run*.sh sources, reuses a built logic-test
   binary only while everything it is made from is unchanged. Driven with a stand-in for xcrun on PATH, which counts
   the builds it is asked for, so this runs without Xcode. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const HELPER = path.join(__dirname, 'tools', 'ios-logic-build-cache.sh');
const LOGIC = path.join(__dirname, 'ios', 'LogicTests');
const NO_BASH = process.platform === 'win32' && 'the helper is bash for the Mac build; Windows never builds the iOS suites';

function rig() {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'logic-cache-'));
  const bin = path.join(d, 'bin');
  fs.mkdirSync(bin);
  // The stand-in: `swiftc --version` prints FAKE_VER; a build appends to builds.log and writes a binary naming its count.
  fs.writeFileSync(path.join(bin, 'xcrun'), [
    '#!/bin/bash',
    'echo "$*" >> "$RIG/calls.log"',
    'if [ "$1" = swiftc ] && [ "$2" = --version ]; then echo "Apple Swift version ${FAKE_VER:-6.0}"; exit 0; fi',
    'if [ "$1" = --show-sdk-path ]; then echo "${FAKE_SDK:-/sdk/MacOSX15.sdk}"; exit 0; fi',
    'if [ "$1" != swiftc ]; then exit 0; fi',
    '[ -n "${FAKE_FAIL:-}" ] && exit 1',
    'shift; out=""; prev=""; for a in "$@"; do [ "$prev" = -o ] && out="$a"; prev="$a"; done',
    'echo built >> "$RIG/builds.log"; n=$(wc -l < "$RIG/builds.log" | tr -d " ")',
    'printf "#!/bin/sh\\necho build %s\\n" "$n" > "$out"; chmod +x "$out"',
  ].join('\n'));
  fs.chmodSync(path.join(bin, 'xcrun'), 0o755);
  fs.mkdirSync(path.join(d, 'src'));
  fs.writeFileSync(path.join(d, 'src', 'A.swift'), 'let a = 1\n');
  fs.writeFileSync(path.join(d, 'src', 'main.swift'), 'print(a)\n');
  return d;
}
const builds = (d) => { try { return fs.readFileSync(path.join(d, 'builds.log'), 'utf8').split('\n').filter(Boolean).length; } catch { return 0; } };
/* One `xcrun swiftc -Onone -o <out> <srcdir>/A.swift <srcdir>/main.swift`, as a runner writes it, through the helper. */
function build(d, o = {}) {
  const out = path.join(d, 'out-' + Math.random().toString(36).slice(2));
  const src = o.src || path.join(d, 'src');
  const flag = o.flag || '-Onone';
  const r = spawnSync('bash', ['-c', '. "$1"; xcrun swiftc ' + flag + ' -o "$2" "$3/A.swift" "$3/main.swift"', 'x', HELPER, out, src], {
    encoding: 'utf8',
    env: { PATH: path.join(d, 'bin') + ':' + process.env.PATH, RIG: d, KOSMOS_SWIFT_CACHE: o.cache || path.join(d, 'cache'), ...(o.env || {}) },
  });
  const ran = fs.existsSync(out) ? spawnSync(out, { encoding: 'utf8' }).stdout.trim() : null;
  return { status: r.status, ran, stderr: r.stderr };
}

test('kosmos#9574: the same inputs build once; the second gets the kept binary', { skip: NO_BASH }, () => {
  const d = rig();
  const a = build(d);
  const b = build(d);
  assert.equal(a.status, 0, a.stderr);
  assert.equal(b.status, 0, b.stderr);
  assert.equal(builds(d), 1, 'built twice for the same inputs');
  assert.equal(b.ran, 'build 1', 'the second run did not get the kept binary');
});

test('kosmos#9574: a changed source, flag or compiler rebuilds, and so does the same source in another checkout', { skip: NO_BASH }, () => {
  const d = rig();
  build(d);
  fs.appendFileSync(path.join(d, 'src', 'A.swift'), 'let b = 2\n');
  assert.equal(build(d).ran, 'build 2', 'a changed source reused the old binary');
  assert.equal(build(d, { flag: '-Onone -g' }).ran, 'build 3', 'a changed flag reused the old binary');
  assert.equal(build(d, { env: { FAKE_VER: '6.1' } }).ran, 'build 4', 'a new compiler reused the old binary');
  assert.equal(build(d, { env: { FAKE_VER: '6.1', FAKE_SDK: '/other/MacOSX15.sdk' } }).ran, 'build 5', 'another SDK reused the old binary');
  const moved = path.join(d, 'moved');
  fs.cpSync(path.join(d, 'src'), moved, { recursive: true });
  // Review 1 (BLOCKER): suites compile their own path in (#filePath) and read web/ from it, so a binary from another
  // checkout would read THAT checkout. The same sources in another folder must build their own.
  assert.equal(build(d, { src: moved }).ran, 'build 6', 'a binary built in another checkout was reused (it reads that checkout\'s files)');
  assert.equal(build(d, { src: moved }).ran, 'build 6', 'CONTROL: the moved checkout reuses its own build');
  assert.equal(builds(d), 6);
});

test('kosmos#9574: KOSMOS_SWIFT_CACHE=off builds every time, and a failed build keeps nothing', { skip: NO_BASH }, () => {
  const d = rig();
  build(d, { cache: 'off' });
  build(d, { cache: 'off' });
  assert.equal(builds(d), 2, 'off still reused a build');
  const f = rig();
  assert.notEqual(build(f, { env: { FAKE_FAIL: '1' } }).status, 0, 'a failed build reported success');
  assert.equal(build(f).ran, 'build 1', 'a failed build left something to reuse');
  assert.equal(fs.readdirSync(path.join(f, 'cache')).filter((n) => !n.startsWith('.')).length, 1);
});

test('kosmos#9574: any other xcrun call goes straight through', { skip: NO_BASH }, () => {
  const d = rig();
  const r = spawnSync('bash', ['-c', '. "$1"; xcrun --find swiftc', 'x', HELPER], { encoding: 'utf8', env: { PATH: path.join(d, 'bin') + ':' + process.env.PATH, RIG: d } });
  assert.equal(r.status, 0, r.stderr);
  assert.match(fs.readFileSync(path.join(d, 'calls.log'), 'utf8'), /^--find swiftc$/m);
  assert.equal(builds(d), 0);
});

test('kosmos#9574: every logic-test runner sources the helper before it builds, and the helper is outside what check-logic-onone reads', () => {
  const runners = fs.readdirSync(LOGIC).filter((f) => /^run.*\.sh$/.test(f));
  // kosmos#9730: not a fixed floor (deleting a runner on purpose broke one), but the same set CI runs: a moved folder finds
  // none of the runners the workflow names, and a runner deleted on purpose has to leave the workflow too.
  const ci = [...new Set([...fs.readFileSync(path.join(__dirname, '.github', 'workflows', 'ios.yml'), 'utf8')
    .matchAll(/LogicTests\/(run[a-z0-9-]*\.sh)/g)].map((m) => m[1]))].sort();
  assert.ok(ci.length > 0, 'the iOS workflow names no logic-test runner; its path or its form moved');
  assert.deepEqual([...runners].sort(), ci, 'the runners in ios/LogicTests are not the ones the iOS workflow runs; a moved folder looks like this');
  for (const f of runners) {
    const src = fs.readFileSync(path.join(LOGIC, f), 'utf8');
    const at = src.indexOf('. "$here/../../tools/ios-logic-build-cache.sh"');
    const build = src.indexOf('xcrun swiftc');
    assert.ok(at > 0 && build > at, f + ' builds without the cache helper sourced first');
  }
  assert.ok(!HELPER.includes(path.join('ios', 'LogicTests')) && !HELPER.includes(path.join('ios', 'tools')));
});
