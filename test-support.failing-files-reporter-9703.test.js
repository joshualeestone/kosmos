'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/*
 * kosmos#9703: test-support/failing-files-reporter.js writes which test FILES failed, from node's reporter events, so
 * the cut's rerun guard (tools/lib/cut-rerun-guard.sh) no longer reads node's spec reporter wording. These run real
 * `node --test` processes with the reporter, as tools/run-tests.sh does for the cut, and pin: what counts as a failure
 * (a failing test, a failing group, a whole-file crash; not a failing todo, not a skip), that a clean run reports 0,
 * that the suite's stdout is the same with the report as without it, and the wiring in run-tests.sh and release.sh.
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { spawnSync } = require('node:child_process');
const test = require('node:test');
const assert = require('node:assert/strict');

const ROOT = __dirname;
const REPORTER = path.join(ROOT, 'test-support', 'failing-files-reporter.js');
const READER = path.join(ROOT, 'tools', 'lib', 'failures-report-read.js');
// How the reporter is named on the command line. node import()s that value, and on Windows an absolute path
// (D:\...) is read as a URL with the scheme "d:" and refused (ERR_UNSUPPORTED_ESM_URL_SCHEME, exit 7, no report
// written), so there it is given as a file:// URL. Everywhere else it stays the plain path run-tests.sh passes.
const WIN = process.platform === 'win32';
const REPORTER_ARG = WIN ? pathToFileURL(REPORTER).href : REPORTER;

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-ffr-9703-'));
const write = (name, body) => fs.writeFileSync(path.join(dir, name), body);
const T = "const test = require('node:test'); const assert = require('node:assert');\n";
write('pass.test.js', `${T}test('passes', () => {});\n`);
write('fail.test.js', `${T}test('passes', () => {});\ntest('fails', () => { assert.equal(1, 2); });\n`);
write('nested.test.js', `${T}test('group', async (t) => { await t.test('inner', () => { throw new Error('x'); }); });\n`);
write('crash.test.js', "throw new Error('the file itself');\n");
write('slow.test.js', `${T}test('times out', { timeout: 50 }, () => new Promise((r) => setTimeout(r, 2000)));\n`);
write('describe.test.js', "const { describe, it } = require('node:test'); const assert = require('node:assert');\n" +
  "describe('suite', () => { it('fails', () => { assert.equal(1, 2); }); });\n");
write('suitebody.test.js', "const { describe } = require('node:test');\ndescribe('suite', () => { throw new Error('body'); });\n");
write('todo.test.js', `${T}test('todo fails', { todo: true }, () => { throw new Error('t'); });\n` +
  `test('skipped', { skip: true }, () => { throw new Error('s'); });\n`);

// Runs the files in `dir` as a suite; with `report` set, adds the reporter options exactly as run-tests.sh builds them.
function suite(files, report) {
  const args = ['--test'];
  if (report) {
    args.push('--test-reporter=spec', '--test-reporter-destination=stdout',
      `--test-reporter=${REPORTER_ARG}`, `--test-reporter-destination=${report}`);
  }
  // Without NODE_TEST_CONTEXT, which node sets in this file's process and which makes a nested node --test run nothing.
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  const r = spawnSync(process.execPath, [...args, ...files], { cwd: dir, env, encoding: 'utf8', timeout: 60000 });
  return { status: r.status, out: (r.stdout || '') + (r.stderr || '') };
}
const read = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const abs = (...names) => names.map((n) => fs.realpathSync(path.join(dir, n))).sort();
const real = (files) => files.map((f) => fs.realpathSync(f)).sort();

test('#9703 a failing test, a failing group with its test, a crashed file and a cancelled test are counted; a todo and a skip are not', () => {
  const report = path.join(dir, 'mixed.json');
  const r = suite(['pass.test.js', 'fail.test.js', 'nested.test.js', 'crash.test.js', 'slow.test.js', 'todo.test.js'], report);
  assert.notEqual(r.status, 0, 'the suite is red');
  const got = read(report);
  // fail.test.js 1 + nested.test.js 2 (the group and its test, as node counts them) + crash.test.js 1, and the
  // timed-out test, which node counts as cancelled, not failed, but still emits a test:fail for. A failing todo
  // is not a failure to node, and a skip never runs: counting either would make the guard rerun a file for nothing,
  // or (worse) make the count meet a total it should not.
  assert.deepEqual({ ...got, files: real(got.files) },
    { complete: true, fails: 5, files: abs('crash.test.js', 'fail.test.js', 'nested.test.js', 'slow.test.js'), unattributed: 0,
      summary: { failed: 4, cancelled: 1 } });
});

test('#9703 describe(): node counts the failing test, not its suite, so the count matches its summary', () => {
  const report = path.join(dir, 'describe.json');
  suite(['describe.test.js'], report);
  const got = read(report);
  // Measured on node 26: the suite also emits a test:fail (details.type suite) that the summary does not count.
  assert.deepEqual({ ...got, files: real(got.files) },
    { complete: true, fails: 1, files: abs('describe.test.js'), unattributed: 0, summary: { failed: 1, cancelled: 0 } });
});

test('#9703 a suite whose body throws fails no test, and its file is still named for the rerun', () => {
  const report = path.join(dir, 'suitebody.json');
  const r = suite(['suitebody.test.js', 'pass.test.js'], report);
  assert.notEqual(r.status, 0, 'the run is red');
  const got = read(report);
  // node's summary counts nothing here; without its file named, a contended file beside it would be rerun alone,
  // pass, and wave this red through.
  assert.deepEqual({ ...got, files: real(got.files) },
    { complete: true, fails: 0, files: abs('suitebody.test.js'), unattributed: 0, summary: { failed: 0, cancelled: 0 } });
});

// Measured on node 26: each shape below emits a test:fail naming its file, and the report's count equals node's own
// failed + cancelled, so the reader accepts it and names the file. A shape that broke either would abort the cut.
test('#9703 hooks, a late error, a late rejection, process.exit and SIGKILL mid-run each name their file and match node\'s count', () => {
  const H = "const { test, before, after, beforeEach } = require('node:test');\n";
  const shapes = {
    'hbefore.test.js': `${H}before(() => { throw new Error('h'); });\ntest('a', () => {});\n`,
    'hafter.test.js': `${H}test('a', () => {});\nafter(() => { throw new Error('h'); });\n`,
    'hbeach.test.js': `${H}beforeEach(() => { throw new Error('h'); });\ntest('a', () => {});\n`,
    'late.test.js': `${H}test('a', () => { setTimeout(() => { throw new Error('late'); }, 10); });\n`,
    'rej.test.js': `${H}test('a', () => { setTimeout(() => { Promise.reject(new Error('rej')); }, 10); });\n`,
    'exits.test.js': `${H}test('a', () => {});\ntest('b', () => new Promise(() => setTimeout(() => process.exit(1), 20)));\n`,
    'killed.test.js': `${H}test('a', () => {});\ntest('b', () => new Promise(() => setTimeout(() => process.kill(process.pid, 'SIGKILL'), 20)));\n`,
  };
  for (const [name, body] of Object.entries(shapes)) {
    write(name, body);
    const report = path.join(dir, `${name}.failures.json`);
    const r = suite([name], report);
    assert.notEqual(r.status, 0, `${name} is red`);
    const v = spawnSync(process.execPath, [READER, report, dir], { encoding: 'utf8' });
    assert.match(v.stdout, new RegExp(`^ok [1-9][0-9]*\\n${name.replace('.', '\\.')}\\n$`), `${name}: ${v.stdout} ${fs.readFileSync(report, 'utf8')}`);
  }
});

// A run stopped by a signal before node finished (run-tests.sh's own stop, kosmos#9159, sends TERM) must not leave a
// report the guard accepts. Measured on node 26: the file exists and is empty. Not on Windows: it has no signals
// (child.kill() ends the process at once whatever the name, and leaves the test file's own process running), and
// run-tests.sh never asks for the report there.
test('#9703 a run stopped with SIGTERM or SIGINT leaves a report the reader refuses', { skip: WIN && 'Windows has no SIGTERM or SIGINT to stop a run with' }, async () => {
  write('hang.test.js', `${T}test('quick', () => {});\ntest('hang', () => new Promise((r) => setTimeout(r, 30000)));\n`);
  const { spawn } = require('node:child_process');
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  for (const sig of ['SIGTERM', 'SIGINT']) {
    const report = path.join(dir, `stopped-${sig}.json`);
    const child = spawn(process.execPath, ['--test', '--test-reporter=spec', '--test-reporter-destination=stdout',
      `--test-reporter=${REPORTER_ARG}`, `--test-reporter-destination=${report}`, 'pass.test.js', 'hang.test.js'],
    { cwd: dir, env, stdio: 'ignore' });
    const done = new Promise((r) => child.on('exit', r));   // before the wait: a child that ends early must not hang this
    await new Promise((r) => setTimeout(r, 1500));
    child.kill(sig);   // this test's own child, by its handle
    await done;
    const v = spawnSync(process.execPath, [READER, report, dir], { encoding: 'utf8' });
    assert.match(v.stdout, /^bad /, `${sig}: the reader accepted ${fs.existsSync(report) ? fs.readFileSync(report, 'utf8') : '(no file)'}`);
  }
});

test('#9703 a green run reports 0 failures and no file (the guard then re-runs the whole gate, never a file)', () => {
  const report = path.join(dir, 'green.json');
  const r = suite(['pass.test.js', 'todo.test.js'], report);
  assert.equal(r.status, 0, r.out);
  assert.deepEqual(read(report), { complete: true, fails: 0, files: [], unattributed: 0, summary: { failed: 0, cancelled: 0 } });
});

test('#9703 the report changes nothing the suite prints or its exit status (spec stays the stdout reporter)', () => {
  const files = ['pass.test.js', 'fail.test.js', 'nested.test.js'];
  const mask = (s) => s.replace(/\d+(\.\d+)?ms/g, 'Nms').replace(/duration_ms [\d.]+/g, 'duration_ms N');   // timings only
  const plain = suite(files, null);
  const withReport = suite(files, path.join(dir, 'same.json'));
  assert.equal(withReport.status, plain.status);
  assert.equal(mask(withReport.out), mask(plain.out));
});

test('#9703 the guard\'s reader turns the real report into the files to rerun, relative to the repo', () => {
  const report = path.join(dir, 'log.failures.json');
  suite(['fail.test.js', 'nested.test.js', 'pass.test.js'], report);
  const r = spawnSync(process.execPath, [READER, report, dir], { encoding: 'utf8' });
  assert.equal(r.status, 0);
  assert.equal(r.stdout, 'ok 3\nfail.test.js\nnested.test.js\n');
});

test('#9703 run-tests.sh: the report is asked for only by name, read once and unset before anything runs, never on Windows', () => {
  const src = fs.readFileSync(path.join(ROOT, 'tools', 'run-tests.sh'), 'utf8');
  const lines = src.split('\n');
  const take = lines.findIndex((l) => l === '_RT_FAILURES_REPORT="${KOSMOS_TEST_FAILURES_REPORT:-}"');
  assert.ok(take > 0 && take < 40, 'run-tests.sh reads KOSMOS_TEST_FAILURES_REPORT near its top');
  assert.equal(lines[take + 1], 'unset KOSMOS_TEST_FAILURES_REPORT',
    'and unsets it at once, so a test that runs run-tests.sh itself cannot overwrite the cut\'s report');
  assert.ok(lines.slice(take + 2, take + 6).includes('if [ -n "$_RT_FAILURES_REPORT" ]; then rm -f "${_RT_FAILURES_REPORT:?}" "${_RT_FAILURES_REPORT:?}.gates"; fi'),
    'and removes a file already at that path, and the leak guards\' record beside it (kosmos#9708), so a run killed before node writes cannot leave an older one to be read');
  assert.match(src, /\nif \[ -n "\$_RT_FAILURES_REPORT" \] && \[ "\$_RT_WIN" != 1 \]; then\n  _rt_report_args=\(--test-reporter=spec --test-reporter-destination=stdout\n    "--test-reporter=\$REPO\/test-support\/failing-files-reporter\.js" "--test-reporter-destination=\$_RT_FAILURES_REPORT"\)\n/);
  // The #1934 guard lets this array sit before the counted files because it only holds the reporter options; one
  // assignment, and nothing appending to it, keeps a filter such as --test-name-pattern from riding in later.
  assert.deepEqual(lines.filter((l) => /_rt_report_args(\[[^\]]*\])?\+?=/.test(l)).map((l) => l.trim().split('(')[0]),
    ['_rt_report_args=', '_rt_report_args='], 'the empty start and the one reporter assignment, nothing else');
  const node = lines.find((l) => /^node --test /.test(l));
  // Before the files: node ignores a reporter named after them (measured on node 26: no report was written).
  assert.match(node, / \$\{_rt_report_args\[@\]\+"\$\{_rt_report_args\[@\]\}"\} --test-timeout="\$RT_TEST_TIMEOUT_MS" "\$\{KOSMOS_TEST_FILES\[@\]\}"/);
});

test('#9703 release.sh: both step-3 suite runs ask for the report beside their log, and the cut removes it', () => {
  const src = fs.readFileSync(path.join(ROOT, 'tools', 'release.sh'), 'utf8');
  const runs = src.split('\n').filter((l) => !/^\s*#/.test(l) && /yarn test >"\$_suite_log"/.test(l));
  assert.equal(runs.length, 2, 'the serial and the parallel suite run');
  for (const l of runs) assert.match(l, /cut_suite_env KOSMOS_TEST_FAILURES_REPORT="\$_suite_log\.failures\.json" /);
  // kosmos#9713 adds the shell part's log to the same line; more files after the report are allowed.
  assert.match(src, /\nrm -f "\$_suite_log" "\$_suite_log\.failures\.json"( "[^"\n]+")*\n/);
  // kosmos#9708: the leak guards' record beside the report is removed on the next line.
  assert.match(src, /\nrm -f "\$_suite_log\.failures\.json\.gates"   # kosmos#9708/);
});

// The reporter fed event streams directly, for the shapes a real run cannot be made to produce on demand: a stream
// that ends before node's root summary (a run cut off mid-way) must read as incomplete, and a per-FILE summary (which
// carries a file) is not the run's root summary.
async function feed(events) {
  const reporter = require(REPORTER);
  let out = '';
  for await (const chunk of reporter((async function* () { yield* events; })())) out += chunk;
  return JSON.parse(out);
}
const FAIL = { type: 'test:fail', data: { file: '/r/a.test.js', name: 'x', nesting: 0 } };
const FILE_SUMMARY = { type: 'test:summary', data: { file: '/r/a.test.js', counts: { failed: 1, cancelled: 0 } } };

test('#9703 a stream that ends before node\'s root summary is reported incomplete, even after a per-file summary', async () => {
  const got = await feed([FAIL, FILE_SUMMARY]);
  assert.equal(got.complete, false);
  assert.equal(got.summary, null);
});

test('#9703 the root summary (no file) completes the report and carries failed and cancelled', async () => {
  const got = await feed([FAIL, FILE_SUMMARY, { type: 'test:summary', data: { counts: { failed: 1, cancelled: 0, passed: 3 } } }]);
  assert.deepEqual(got, { complete: true, fails: 1, files: ['/r/a.test.js'], unattributed: 0, summary: { failed: 1, cancelled: 0 } });
});
