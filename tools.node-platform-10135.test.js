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
/* kosmos#10173: every child this file starts has a time limit. One run on a loaded Mac found tools/node-shard.js still
   running 16 minutes after it was started, holding the whole merge probe; it normally ends in milliseconds. With a
   limit the child is killed and its test fails within 60 s with a reason, instead of holding the run. Not scaled by
   KOSMOS_TEST_TIME_SCALE: each of these children does milliseconds of work, so 60 s is already a wide margin. */
const LIMIT = { timeout: 60000, killSignal: 'SIGKILL' };
// What a child that did not end as expected said: its spawn error, how it ended, and its stderr.
const said = (r) => [r.error ? r.error.message : '', 'status ' + r.status + ', signal ' + r.signal, r.stderr || ''].filter(Boolean).join('; ');
/* kosmos#10173: tools/node-shard.js reads its file list on stdin until it ends. Handed as `input`, that stdin is a
   unix socket whose end arrives only when this process has written it all and closed it; the one hang (16 minutes, the
   child at 0 percent CPU on fd 0, a socket) came while a full suite held the Mac, and 500 runs here without that load
   never hung. So the list goes in a file and the child's stdin IS that file: a regular file always has an end, and no
   socket is involved. */
const shardRun = (args, list) => {
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'platform-10135-list-'));
  const f = path.join(dir, 'list.txt');
  fs.writeFileSync(f, list.join('\n') + '\n');
  const fd = fs.openSync(f, 'r');
  try {
    return cp.spawnSync(process.execPath, [path.join(ROOT, 'tools', 'node-shard.js'), ...args], { stdio: [fd, 'pipe', 'pipe'], encoding: 'utf8', ...LIMIT });
  } finally { fs.closeSync(fd); fs.rmSync(dir, { recursive: true, force: true }); }
};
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

test('no unlisted file has a test that returns early off a Mac (it would be green on ubuntu and test nothing)', () => {
  const EARLY = /if \(process\.platform (?:!== 'darwin'|=== 'linux')[^)]*\)\s*\{?\s*return\s*;/;
  const WIN_OR_LINUX = /if \([^)]*process\.platform === 'linux'[^)]*\)\s*\{?\s*return\s*;/;
  assert.match("  if (process.platform !== 'darwin') return;   // offered on a Mac only", EARLY, 'CONTROL: the shape is matched');
  assert.match("  if (process.platform === 'win32' || process.platform === 'linux') return;", WIN_OR_LINUX, 'CONTROL: beside a Windows return');
  assert.doesNotMatch("  if (process.platform !== 'win32') return 'bash';", EARLY);
  const listed = new Set(ns.listedLines(fs.readFileSync(ns.MAC_ONLY_FILE, 'utf8')));
  const has = (f) => { const t = fs.readFileSync(path.join(ROOT, f), 'utf8'); return EARLY.test(t) || WIN_OR_LINUX.test(t); };
  assert.ok(has('engine/agystatus.test.js') && listed.has('engine/agystatus.test.js'), 'CONTROL: a listed file of this shape is found');
  assert.deepEqual(suiteFiles().filter((f) => f !== 'tools.node-platform-10135.test.js' && !listed.has(f) && has(f)), [], 'list these in tools/node-macos-only.txt, or make the test a skip');
});

test('no unlisted file has a test that is skipped off a Mac (green on ubuntu, and it tests nothing there)', () => {
  // The shapes the listed files use today. A new one written another way is seen only by a measurement (the list's header).
  const SKIP = /skip:\s*(?:process\.platform\s*!==\s*'darwin'|!\s*\(\s*process\.platform\s*===\s*'darwin'|!\s*(?:isMac|IS_MAC|MAC)\b|MAC === true \?)/;
  for (const s of ["{ skip: process.platform !== 'darwin' && 'the Mac branch' }", '{ skip: !isMac }', "{ skip: !(process.platform === 'darwin' && fs.existsSync('/usr/bin/x')) }", '{ skip: MAC === true ? false : MAC }']) assert.match(s, SKIP, 'CONTROL: ' + s);
  for (const s of ['{ skip: LINUX_ONLY }', "{ skip: process.platform !== 'linux' }", "{ skip: skipOnWin32('x') }"]) assert.doesNotMatch(s, SKIP, 'CONTROL: ' + s);
  const listed = new Set(ns.listedLines(fs.readFileSync(ns.MAC_ONLY_FILE, 'utf8')));
  const has = (f) => SKIP.test(fs.readFileSync(path.join(ROOT, f), 'utf8'));
  assert.ok([...listed].filter(has).length >= 10, 'CONTROL: listed files of this shape are found');
  assert.deepEqual(suiteFiles().filter((f) => f !== 'tools.node-platform-10135.test.js' && !listed.has(f) && has(f)), [], 'list these in tools/node-macos-only.txt');
});

test('every unlisted file that asks whether it is on a Mac is named here, with why ubuntu runs all of it', () => {
  // Neither guard above, nor the skip counts the list was measured by, can see an assertion inside
  // `if (process.platform === 'darwin') { ... }` or a return some lines into such a block. So a test file that asks the
  // question at all is either listed, or named here once somebody has read it.
  const ASKS = /(?:process\.platform|os\.platform\(\))\s*[!=]==\s*'darwin'/;
  const READ = {
    'cli.open-linux-6361.test.js': 'picks how to start a terminal on each platform; the Linux arm is the one under test',
    'engine/create.switchmem-7410.test.js': 'says which disks ignore letter case; both answers are asserted',
    'engine/loginexpiry-file-9097.test.js': 'folds letter case in a comparison helper; nothing is left out',
    'engine/selfmemory-10380.test.js': 'reads the real footprint tool on a Mac and asserts it stays null elsewhere; both arms run',
    'install.uninstall-gemini-8362.test.js': 'skips off macOS and Linux only',
    'install.uninstall-geminihooks-8364.test.js': 'skips off macOS and Linux only',
    'install.uninstall-unwire-5998.test.js': 'skips off macOS and Linux only',
    'tools.cut-step1h-10086.test.js': 'one test, the ^C one, is for the Mac that cuts; the rest, its TERM twin included, run on both',
    'server.test.js': 'a helper reads the model from the job on Linux and from the plan on a Mac; every test runs on both',
  };
  const listed = new Set(ns.listedLines(fs.readFileSync(ns.MAC_ONLY_FILE, 'utf8')));
  const code = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8').split('\n').filter((l) => !/^\s*(?:\/\/|\*)/.test(l)).join('\n');
  const asks = suiteFiles().filter((f) => f !== 'tools.node-platform-10135.test.js' && ASKS.test(code(f)));
  assert.ok(asks.filter((f) => listed.has(f)).length >= 10, 'CONTROL: listed files that ask are found');
  assert.deepEqual(asks.filter((f) => !listed.has(f) && !READ[f]), [], 'read each: list it in tools/node-macos-only.txt if any part runs only on a Mac, else name it in READ with why');
  assert.deepEqual(Object.keys(READ).filter((f) => listed.has(f) || !asks.includes(f)), [], 'named in READ, but listed or no longer asking: take it out');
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
  const run = (args) => shardRun(args, files);
  const mac = run(['1', '1', 'mac']);
  assert.equal(mac.status, 0, said(mac));
  assert.deepEqual(mac.stdout.split('\n').filter(Boolean), ns.forPlatform(files, 'mac'));
  const bsd = run(['1', '1', 'bsd']);
  assert.equal(bsd.status, 2, said(bsd));
  const part = shardRun(['1', '1', 'mac'], files.slice(0, 5));
  assert.equal(part.status, 2, 'a list that is not the whole suite must not pass as one: ' + said(part));
  assert.match(part.stderr, /names files the suite does not have/);
});

test('run-tests.sh: the platform is read once, unset, refused without a node shard, and handed to the shard step', (t) => {
  const src = fs.readFileSync(path.join(ROOT, 'tools', 'run-tests.sh'), 'utf8');
  assert.match(src, /\n_RT_NODE_PLATFORM="\$\{KOSMOS_NODE_PLATFORM:-\}"; unset KOSMOS_NODE_PLATFORM\n/, 'a test that starts run-tests.sh must not inherit the platform');
  assert.match(src, /node "\$REPO\/tools\/node-shard\.js" "\$\{_RT_NODE_SHARD%\/\*\}" "\$\{_RT_NODE_SHARD#\*\/\}" \$\{_RT_NODE_PLATFORM:\+"\$_RT_NODE_PLATFORM"\}\)"/);
  // A stub node and yarn that exit 97, first on the PATH (as tools.shell-shard-4317.test.js does): a missing refusal
  // would fail at once with 97, never start a real shard of the suite from inside this test.
  const stub = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'platform-10135-stub-'));
  t.after(() => fs.rmSync(stub, { recursive: true, force: true }));
  const realNode = process.execPath.replace(/\\/g, '/');
  fs.writeFileSync(path.join(stub, 'node'), `#!/bin/sh\ncase "$1" in -e) exec "${realNode}" "$@" ;; esac\nexit 97\n`, { mode: 0o755 });
  fs.writeFileSync(path.join(stub, 'yarn'), '#!/bin/sh\nexit 97\n', { mode: 0o755 });
  const go = (env) => cp.spawnSync('bash', [path.join(ROOT, 'tools', 'run-tests.sh')], { encoding: 'utf8', env: { PATH: stub + path.delimiter + process.env.PATH, HOME: process.env.HOME, KOSMOS_NO_WAIT: '1', KOSMOS_TEST_PART_LOCAL: '1', ...env }, ...LIMIT });
  for (const env of [{ KOSMOS_NODE_PLATFORM: 'linux' }, { KOSMOS_TEST_PART: 'node', KOSMOS_NODE_PLATFORM: 'mac' }, { KOSMOS_TEST_PART: 'node', KOSMOS_NODE_SHARD: '1/3', KOSMOS_NODE_PLATFORM: 'windows' }]) {
    const r = go(env);
    assert.equal(r.status, 2, JSON.stringify(env) + ' was not refused: ' + said(r).slice(0, 300));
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
  // kosmos#9889: with the shell switch on (the THIRD argument), each shape has ONE Linux shell job (no shard, four at
  // once) and the same Mac one; with the macOS shell job left out too, only that one Linux job.
  const ONE = { part: 'shell', shard: '', platform: 'linux', parallel: String(require('./tools/ci-suite-matrix').SHELL_AT_ONCE) };
  for (const split of ['on', 'off']) {
    assert.deepEqual(matrix(split, 'run', 'on').filter((x) => x.part === 'shell'), [ONE, { part: 'shell', shard: '1/1', platform: 'mac' }], split);
    assert.deepEqual(matrix(split, 'skip', 'on').filter((x) => x.part === 'shell'), [ONE], split + ', macOS shell job left out');
    assert.deepEqual(matrix(split, 'run', 'on').filter((x) => x.part === 'node'), matrix(split).filter((x) => x.part === 'node'), 'the node jobs do not move');
  }
  for (const v of [undefined, '', 'off', 'ON', true, 1]) assert.deepEqual(matrix('on', 'run', v), matrix('on'), 'anything but exactly `on` is the two shell jobs (' + String(v) + ')');
  const cli = cp.spawnSync(process.execPath, [path.join(ROOT, 'tools', 'ci-suite-matrix.js'), 'on'], { encoding: 'utf8', ...LIMIT });
  assert.equal(cli.status, 0, said(cli));
  const cli3 = cp.spawnSync(process.execPath, [path.join(ROOT, 'tools', 'ci-suite-matrix.js'), 'off', 'skip', 'on'], { encoding: 'utf8', ...LIMIT });
  assert.deepEqual(JSON.parse(cli3.stdout), matrix('off', 'skip', 'on'), 'the command line passes the third argument');
  assert.deepEqual(JSON.parse(cli.stdout), matrix('on'));
  assert.equal(cli.stdout.trim().split('\n').length, 1, 'one line: it is written to GITHUB_OUTPUT as name=value');
});

test('test.yml: the split is asked for only on a pull request with the variable on, and the fallback is the full shape', () => {
  // kosmos#9889: two literals. The first is used only when scope said shell_at_once is `on`; the LAST is the full shape.
  const lit = WF.match(/\n        include: \$\{\{ fromJSON\(needs\.scope\.outputs\.suite_matrix \|\| needs\.scope\.outputs\.shell_at_once == 'on' && '(\[[^']*\])' \|\| '(\[[^']*\])'\) \}\}\n/);
  assert.ok(lit, 'the suite matrix is scope\'s, with two literals beside it');
  assert.deepEqual(JSON.parse(lit[2]), matrix('off'), 'the literal used when scope gave no matrix must be the full Mac shape');
  assert.deepEqual(JSON.parse(lit[1]), matrix('off', 'run', 'on'), 'the literal used when scope said only shell_at_once must be the full Mac shape with the one Linux shell job');
  assert.match(WF, /\n          split=off\n          if \[ "\$EVENT_NAME" = pull_request \] && \[ "\$NODE_SPLIT" = on \]; then split=on; fi\n/);
  assert.match(WF, /\n          shell=off\n          if \[ "\$SHELL_AT_ONCE" = on \]; then shell=on; echo "shell_at_once=on" >> "\$GITHUB_OUTPUT"; fi\n/);
  assert.match(WF, /\n          m=""\n          if \[ "\$split" = on \] \|\| \[ "\$macshell" = skip \]; then m="\$\(node tools\/ci-suite-matrix\.js "\$split" "\$macshell" "\$shell" 2>\/dev\/null\)" \|\| m=""; fi\n/);
  // The lines that decide and write the matrix, run for real: split only for a pull request with the variable on, a
  // matrix of more than one line or of another shape is not written, and nothing written is the full Mac shape.
  const from = WF.indexOf('\n          split=off\n');
  const block = WF.slice(from, WF.indexOf('\n          esac\n', from) + 16).split('\n').map((l) => l.replace(/^ {10}/, '')).join('\n');
  const decide = (env, fake) => {
    const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'matrix-10135-'));
    try {
      const out = path.join(dir, 'out');
      fs.writeFileSync(out, '');
      fs.mkdirSync(path.join(dir, 'tools'));
      fs.writeFileSync(path.join(dir, 'tools', 'ci-suite-matrix.js'), fake === undefined ? fs.readFileSync(path.join(ROOT, 'tools', 'ci-suite-matrix.js'), 'utf8').replace("require('./node-shard')", `require(${JSON.stringify(path.join(ROOT, 'tools', 'node-shard.js'))})`) : fake);
      const r = cp.spawnSync('bash', ['-e', '-c', block], { cwd: dir, encoding: 'utf8', env: { PATH: process.env.PATH, GITHUB_OUTPUT: out, ...env }, ...LIMIT });
      assert.equal(r.status, 0, said(r));
      const m = fs.readFileSync(out, 'utf8').match(/^suite_matrix=(.*)$/m);
      return { written: fs.readFileSync(out, 'utf8'), matrix: m ? JSON.parse(m[1]) : null, said: r.stdout };
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  };
  assert.deepEqual(decide({ EVENT_NAME: 'pull_request', NODE_SPLIT: 'on' }).matrix, matrix('on'));
  for (const env of [{ EVENT_NAME: 'push', NODE_SPLIT: 'on' }, { EVENT_NAME: 'pull_request', NODE_SPLIT: '' }, { EVENT_NAME: 'pull_request', NODE_SPLIT: 'ON' }, { EVENT_NAME: 'pull_request' }, { EVENT_NAME: 'workflow_dispatch', NODE_SPLIT: 'on' }]) {
    const r = decide(env);
    assert.equal(r.written, '', JSON.stringify(env) + ' must write no matrix, so the suite job uses its own full Mac copy: ' + r.written);
    assert.match(r.said, /node split: off, no matrix written, so the suite takes its full Mac shape/);
  }
  // kosmos#9889: the one Linux shell job, on a push and a pull request alike, and only for exactly `on`.
  const both = decide({ EVENT_NAME: 'pull_request', NODE_SPLIT: 'on', SHELL_AT_ONCE: 'on' });
  assert.deepEqual(both.matrix, matrix('on', 'run', 'on'));
  assert.match(both.written, /^shell_at_once=on\nsuite_matrix=\[.*\]\n$/, both.written);
  assert.match(both.said, /shell at once: on /);
  for (const env of [{ EVENT_NAME: 'push', SHELL_AT_ONCE: 'on' }, { EVENT_NAME: 'pull_request', SHELL_AT_ONCE: 'on' }, { EVENT_NAME: 'push', NODE_SPLIT: 'on', SHELL_AT_ONCE: 'on' }]) {
    assert.equal(decide(env).written, 'shell_at_once=on\n', JSON.stringify(env) + ' writes the shell switch alone: the suite job then takes its own one-job literal');
  }
  for (const v of ['', 'off', 'ON', 'On', '1', 'true', ' on']) {
    const r = decide({ EVENT_NAME: 'pull_request', NODE_SPLIT: 'on', SHELL_AT_ONCE: v });
    assert.ok(!/shell_at_once/.test(r.written), JSON.stringify(v) + ' is the off switch: ' + r.written);
    assert.deepEqual(r.matrix, matrix('on'), JSON.stringify(v));
    assert.match(r.said, /shell at once: off /);
  }
  // A generator whose shell rows are not the shape that was asked for is not written, each way.
  const two = `console.log(${JSON.stringify(JSON.stringify(matrix('on')))})`, one = `console.log(${JSON.stringify(JSON.stringify(matrix('on', 'run', 'on')))})`;
  assert.ok(!/suite_matrix/.test(decide({ EVENT_NAME: 'pull_request', NODE_SPLIT: 'on', SHELL_AT_ONCE: 'on' }, two).written), 'three shell rows when one job was asked for');
  assert.ok(!/suite_matrix/.test(decide({ EVENT_NAME: 'pull_request', NODE_SPLIT: 'on' }, one).written), 'two shell rows when the two jobs were asked for');
  assert.match(WF, /\n          SHELL_AT_ONCE: \$\{\{ vars\.KOSMOS_CI_SHELL_AT_ONCE \}\}\n/);
  assert.match(WF, /\n      shell_at_once: \$\{\{ steps\.decide\.outputs\.shell_at_once \}\}\n/);
  assert.match(WF, /\n          KOSMOS_SHELL_PARALLEL: \$\{\{ matrix\.parallel \}\}\n/);
  // A generator that prints a valid list with no split node rows (a regression in it) is not written either.
  for (const fake of ["console.log(JSON.stringify([{part:'node',node_shard:'1/3',node_platform:''}]))", "console.log(JSON.stringify([{part:'node',node_shard:'1/3',node_platform:'linux'}]))", "console.log(JSON.stringify([{part:'shell',shard:'1/2'}]))"]) {
    assert.equal(decide({ EVENT_NAME: 'pull_request', NODE_SPLIT: 'on' }, fake).written, '', fake);
  }
  for (const fake of ["console.log('[1]\\nextra=[2]')", "console.log('{}')", 'process.exit(3)', "console.log('[1]'); process.exit(1)"]) {
    const r = decide({ EVENT_NAME: 'pull_request', NODE_SPLIT: 'on' }, fake);
    assert.equal(r.written, '', fake + ' was written to the outputs: ' + r.written);
    assert.match(r.said, /node split: on, no matrix written, so the suite takes its full Mac shape/);
  }
  assert.match(WF, /\n          NODE_SPLIT: \$\{\{ vars\.KOSMOS_CI_NODE_SPLIT \}\}\n/);
  assert.match(WF, /\n      suite_matrix: \$\{\{ steps\.decide\.outputs\.suite_matrix \}\}\n/);
  assert.match(WF, /\n    runs-on: \$\{\{ fromJSON\(matrix\.node_platform == 'linux' && '"ubuntu-latest"' \|\| matrix\.part == 'node' && needs\.scope\.outputs\.mac_runner \|\| /, 'only the Linux share leaves the Mac');
  assert.match(WF, /\n          KOSMOS_NODE_PLATFORM: \$\{\{ matrix\.node_platform \}\}/);
  // Two jobs must never share a name: node 1/3 on a Mac, node linux 1/3, node macOS.
  const name = /\$\{\{ matrix\.part \}\}\$\{\{ matrix\.parallel && format\(' linux, \{0\} at once', matrix\.parallel\) \|\| matrix\.node_platform == 'linux' && format\(' linux \{0\}', matrix\.node_shard\) \|\| \(matrix\.platform == 'mac' \|\| matrix\.node_platform == 'mac'\) && ' macOS' \|\| /g;
  assert.equal((WF.match(name) || []).length, 2, 'the job name and the limit step name the job the same way');
});
