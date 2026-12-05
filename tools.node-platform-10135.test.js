'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#10135: on a pull request the node test files that run anywhere go to hosted ubuntu and only the files
 * tools/node-macos-only.txt lists run on a Mac. This proves the two shares are disjoint and together are every file,
 * that a stale or doubled list entry stops the run, that main is never split, and that test.yml's fallback matrix is
 * the full Mac shape.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const cp = require('node:child_process');
const ns = require('./tools/node-shard');
const { select } = require('./tools/shell-shard');
const { matrix } = require('./tools/ci-suite-matrix');

const ROOT = __dirname;
const WF = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'test.yml'), 'utf8');

// The files run-tests.sh counts: engine/*.test.js and *.test.js at the root, as it names them (relative).
function suiteFiles() {
  const at = (dir) => fs.readdirSync(path.join(ROOT, dir)).filter((f) => f.endsWith('.test.js')).map((f) => (dir ? dir + '/' + f : f));
  return [...at('engine'), ...at('')];
}

test('the real list: every entry is a test file of the suite, named once', () => {
  const files = suiteFiles();
  const listed = ns.listedLines(fs.readFileSync(ns.MAC_ONLY_FILE, 'utf8'));
  assert.ok(listed.length > 0, 'CONTROL: the list has entries');
  assert.deepEqual(listed.filter((l) => !files.includes(l)), [], 'listed, but not a test file the suite runs');
  assert.equal(new Set(listed).size, listed.length, 'a file listed twice');
  assert.ok(listed.length < files.length / 4, 'the Mac share is most of the suite (' + listed.length + ' of ' + files.length + '): the split buys little, say so on kosmos#10135');
});

test('the two shares are disjoint and together are every file, on the real list and through the shards CI runs', () => {
  const files = suiteFiles();
  const mac = ns.forPlatform(files, 'mac');
  const linux = ns.forPlatform(files, 'linux');
  assert.deepEqual([...mac, ...linux].sort(), [...files].sort(), 'a file in neither share, or in both');
  assert.deepEqual(ns.forPlatform(files, ''), files, 'no platform: every file, which is what main and the cut run');
  const jobs = matrix('on').filter((m) => m.part === 'node');
  const ran = jobs.flatMap((m) => { const [i, n] = m.node_shard.split('/').map(Number); return select(ns.forPlatform(files, m.node_platform), i, n); });
  assert.deepEqual([...ran].sort(), [...files].sort(), 'the split matrix does not run every node file exactly once');
  const full = matrix('off').filter((m) => m.part === 'node').flatMap((m) => { const [i, n] = m.node_shard.split('/').map(Number); return select(ns.forPlatform(files, m.node_platform), i, n); });
  assert.deepEqual([...full].sort(), [...files].sort(), 'the full matrix does not run every node file exactly once');
});

test('forPlatform: absolute and relative paths, order kept, and the refusals', () => {
  const root = path.join(path.sep, 'r');
  const files = ['engine/a.test.js', path.join(root, 'b.test.js'), 'c.test.js'];
  const text = '# why\nb.test.js\n\n  engine/a.test.js  \n';
  assert.deepEqual(ns.forPlatform(files, 'mac', text, { root }), files.slice(0, 2));
  assert.deepEqual(ns.forPlatform(files, 'linux', text, { root }), ['c.test.js']);
  assert.throws(() => ns.forPlatform(files, 'windows', text, { root }), /platform must be linux or mac/);
  assert.throws(() => ns.forPlatform(files, 'mac', text + 'gone.test.js\n', { root }), /names files the suite does not have: gone\.test\.js/);
  assert.throws(() => ns.forPlatform(files, 'linux', text + 'b.test.js\n', { root }), /lists a file twice: b\.test\.js/);
  assert.deepEqual(ns.forPlatform(files.slice(1), 'mac', text, { root, whole: false }), [files[1]], 'a part of the list (whole: false) is not held to every entry');
  assert.deepEqual(ns.forPlatform(files, 'mac', '# nothing listed\n', { root }), [], 'an empty list: the Mac share is empty and the Linux one is everything');
});

test('the command line: a platform narrows the shard, a stale entry exits 2 with the reason', () => {
  const files = suiteFiles();
  const run = (args) => cp.spawnSync(process.execPath, [path.join(ROOT, 'tools', 'node-shard.js'), ...args], { input: files.join('\n') + '\n', encoding: 'utf8' });
  const mac = run(['1', '1', 'mac']);
  assert.equal(mac.status, 0, mac.stderr);
  assert.deepEqual(mac.stdout.split('\n').filter(Boolean), ns.forPlatform(files, 'mac'));
  assert.equal(run(['1', '1', 'bsd']).status, 2);
  const part = cp.spawnSync(process.execPath, [path.join(ROOT, 'tools', 'node-shard.js'), '1', '1', 'mac'], { input: files.slice(0, 5).join('\n') + '\n', encoding: 'utf8' });
  assert.equal(part.status, 2, 'a list that is not the whole suite must not pass as one');
  assert.match(part.stderr, /names files the suite does not have/);
});

test('run-tests.sh: the platform is read once, unset, refused without a node shard, and handed to the shard step', () => {
  const src = fs.readFileSync(path.join(ROOT, 'tools', 'run-tests.sh'), 'utf8');
  assert.match(src, /\n_RT_NODE_PLATFORM="\$\{KOSMOS_NODE_PLATFORM:-\}"; unset KOSMOS_NODE_PLATFORM\n/, 'a test that starts run-tests.sh must not inherit the platform');
  assert.match(src, /node "\$REPO\/tools\/node-shard\.js" "\$\{_RT_NODE_SHARD%\/\*\}" "\$\{_RT_NODE_SHARD#\*\/\}" \$\{_RT_NODE_PLATFORM:\+"\$_RT_NODE_PLATFORM"\}\)"/);
  const go = (env) => cp.spawnSync('bash', [path.join(ROOT, 'tools', 'run-tests.sh')], { encoding: 'utf8', env: { PATH: process.env.PATH, HOME: process.env.HOME, KOSMOS_NO_WAIT: '1', KOSMOS_TEST_PART_LOCAL: '1', ...env } });
  for (const env of [{ KOSMOS_NODE_PLATFORM: 'linux' }, { KOSMOS_TEST_PART: 'node', KOSMOS_NODE_PLATFORM: 'mac' }, { KOSMOS_TEST_PART: 'node', KOSMOS_NODE_SHARD: '1/3', KOSMOS_NODE_PLATFORM: 'windows' }]) {
    const r = go(env);
    assert.equal(r.status, 2, JSON.stringify(env) + ' was not refused: ' + r.stderr.slice(0, 300));
    assert.match(r.stderr, /KOSMOS_NODE_PLATFORM must be linux or mac and only with KOSMOS_NODE_SHARD/);
  }
});

test('the matrix: main and the kill switch get every node file on a Mac; the split puts only the listed files there', () => {
  for (const arg of ['off', '', undefined, 'ON', 'true']) {
    const m = matrix(arg).filter((x) => x.part === 'node');
    assert.equal(m.length, ns.NODE_SHARDS, String(arg));
    assert.ok(m.every((x) => x.node_platform === ''), 'anything but exactly `on` is the full Mac shape (' + String(arg) + ')');
  }
  const on = matrix('on').filter((x) => x.part === 'node');
  assert.deepEqual(on.filter((x) => x.node_platform === 'linux').map((x) => x.node_shard), Array.from({ length: ns.NODE_SHARDS }, (_, k) => `${k + 1}/${ns.NODE_SHARDS}`));
  assert.deepEqual(on.filter((x) => x.node_platform === 'mac').map((x) => x.node_shard), ['1/1']);
  assert.deepEqual(matrix('on').filter((x) => x.part === 'shell'), matrix('off').filter((x) => x.part === 'shell'), 'the shell jobs are the same in both shapes');
  const cli = cp.spawnSync(process.execPath, [path.join(ROOT, 'tools', 'ci-suite-matrix.js'), 'on'], { encoding: 'utf8' });
  assert.deepEqual(JSON.parse(cli.stdout), matrix('on'));
  assert.equal(cli.stdout.trim().split('\n').length, 1, 'one line: it is written to GITHUB_OUTPUT as name=value');
});

test('test.yml: the split is asked for only on a pull request with the variable on, and the fallback is the full shape', () => {
  const lit = WF.match(/\n        include: \$\{\{ fromJSON\(needs\.scope\.outputs\.suite_matrix \|\| '(\[.*\])'\) \}\}\n/);
  assert.ok(lit, 'the suite matrix is scope\'s, with a literal beside it');
  assert.deepEqual(JSON.parse(lit[1]), matrix('off'), 'the literal used when scope gave no matrix must be the full Mac shape');
  assert.match(WF, /\n          split=off\n          if \[ "\$EVENT_NAME" = pull_request \] && \[ "\$NODE_SPLIT" = on \]; then split=on; fi\n          m="\$\(node tools\/ci-suite-matrix\.js "\$split" 2>\/dev\/null\)" \|\| m=""\n/);
  assert.match(WF, /\n          NODE_SPLIT: \$\{\{ vars\.KOSMOS_CI_NODE_SPLIT \}\}\n/);
  assert.match(WF, /\n      suite_matrix: \$\{\{ steps\.decide\.outputs\.suite_matrix \}\}\n/);
  assert.match(WF, /\n    runs-on: \$\{\{ fromJSON\(matrix\.node_platform == 'linux' && '"ubuntu-latest"' \|\| matrix\.part == 'node' && needs\.scope\.outputs\.mac_runner \|\| /, 'only the Linux share leaves the Mac');
  assert.match(WF, /\n          KOSMOS_NODE_PLATFORM: \$\{\{ matrix\.node_platform \}\}/);
  // Two jobs must never share a name: node 1/3 on a Mac, node linux 1/3, node macOS.
  const name = /\$\{\{ matrix\.part \}\}\$\{\{ matrix\.node_platform == 'linux' && format\(' linux \{0\}', matrix\.node_shard\) \|\| \(matrix\.platform == 'mac' \|\| matrix\.node_platform == 'mac'\) && ' macOS' \|\| /g;
  assert.equal((WF.match(name) || []).length, 2, 'the job name and the limit step name the job the same way');
});
