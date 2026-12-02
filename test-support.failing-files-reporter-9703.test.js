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
const { spawnSync } = require('node:child_process');
const test = require('node:test');
const assert = require('node:assert/strict');

const ROOT = __dirname;
const REPORTER = path.join(ROOT, 'test-support', 'failing-files-reporter.js');
const READER = path.join(ROOT, 'tools', 'lib', 'failures-report-read.js');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-ffr-9703-'));
const write = (name, body) => fs.writeFileSync(path.join(dir, name), body);
const T = "const test = require('node:test'); const assert = require('node:assert');\n";
write('pass.test.js', `${T}test('passes', () => {});\n`);
write('fail.test.js', `${T}test('passes', () => {});\ntest('fails', () => { assert.equal(1, 2); });\n`);
write('nested.test.js', `${T}test('group', async (t) => { await t.test('inner', () => { throw new Error('x'); }); });\n`);
write('crash.test.js', "throw new Error('the file itself');\n");
write('todo.test.js', `${T}test('todo fails', { todo: true }, () => { throw new Error('t'); });\n` +
  `test('skipped', { skip: true }, () => { throw new Error('s'); });\n`);

// Runs the files in `dir` as a suite; with `report` set, adds the reporter options exactly as run-tests.sh builds them.
function suite(files, report) {
  const args = ['--test'];
  if (report) {
    args.push('--test-reporter=spec', '--test-reporter-destination=stdout',
      `--test-reporter=${REPORTER}`, `--test-reporter-destination=${report}`);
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

test('#9703 a failing test, a failing group with its test, and a crashed file are counted; a todo and a skip are not', () => {
  const report = path.join(dir, 'mixed.json');
  const r = suite(['pass.test.js', 'fail.test.js', 'nested.test.js', 'crash.test.js', 'todo.test.js'], report);
  assert.notEqual(r.status, 0, 'the suite is red');
  const got = read(report);
  // fail.test.js 1 + nested.test.js 2 (the group and its test, as node counts them) + crash.test.js 1. A failing todo
  // is not a failure to node, and a skip never runs: counting either would make the guard rerun a file for nothing,
  // or (worse) make the count meet a total it should not.
  assert.deepEqual({ ...got, files: real(got.files) },
    { complete: true, fails: 4, files: abs('crash.test.js', 'fail.test.js', 'nested.test.js'), unattributed: 0 });
});

test('#9703 a green run reports 0 failures and no file (the guard then re-runs the whole gate, never a file)', () => {
  const report = path.join(dir, 'green.json');
  const r = suite(['pass.test.js', 'todo.test.js'], report);
  assert.equal(r.status, 0, r.out);
  assert.deepEqual(read(report), { complete: true, fails: 0, files: [], unattributed: 0 });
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
  assert.match(src, /\nif \[ -n "\$_RT_FAILURES_REPORT" \] && \[ "\$_RT_WIN" != 1 \]; then\n  _rt_report_args=\(--test-reporter=spec --test-reporter-destination=stdout\n    "--test-reporter=\$REPO\/test-support\/failing-files-reporter\.js" "--test-reporter-destination=\$_RT_FAILURES_REPORT"\)\n/);
  const node = lines.find((l) => /^node --test /.test(l));
  // Before the files: node ignores a reporter named after them (measured on node 26: no report was written).
  assert.match(node, / \$\{_rt_report_args\[@\]\+"\$\{_rt_report_args\[@\]\}"\} --test-timeout="\$RT_TEST_TIMEOUT_MS" "\$\{KOSMOS_TEST_FILES\[@\]\}"/);
});

test('#9703 release.sh: both step-3 suite runs ask for the report beside their log, and the cut removes it', () => {
  const src = fs.readFileSync(path.join(ROOT, 'tools', 'release.sh'), 'utf8');
  const runs = src.split('\n').filter((l) => !/^\s*#/.test(l) && /yarn test >"\$_suite_log"/.test(l));
  assert.equal(runs.length, 2, 'the serial and the parallel suite run');
  for (const l of runs) assert.match(l, /cut_suite_env KOSMOS_TEST_FAILURES_REPORT="\$_suite_log\.failures\.json" /);
  assert.match(src, /\nrm -f "\$_suite_log" "\$_suite_log\.failures\.json"\n/);
});
