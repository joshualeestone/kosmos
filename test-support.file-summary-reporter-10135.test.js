'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#10135: test-support/file-summary-reporter.js writes each test file's passed, failed and skipped counts and its
 * time. It is the instrument tools/node-macos-only.txt is built from, so a miscount here sorts a file into the wrong
 * list: this drives it with made-up events and with a real `node --test` run.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const cp = require('node:child_process');
const reporter = require('./test-support/file-summary-reporter');

const ROOT = __dirname;

async function report(events) {
  let out = '';
  for await (const chunk of reporter((async function* () { yield* events; })())) out += chunk;
  return JSON.parse(out);
}
const ev = (type, data) => ({ type, data });

test('a test counts once, as passed, failed or skipped, under its own file', async () => {
  const r = await report([
    ev('test:pass', { file: '/r/a.test.js', name: 'ok' }),
    ev('test:pass', { file: '/r/a.test.js', name: 'opt skip', skip: true }),
    ev('test:pass', { file: '/r/a.test.js', name: 't.skip with a reason', skip: 'needs a Mac' }),
    ev('test:pass', { file: '/r/a.test.js', name: 'an empty reason is still a skip', skip: '' }),
    ev('test:pass', { file: '/r/a.test.js', name: 'skip false is a pass', skip: false }),
    ev('test:fail', { file: '/r/a.test.js', name: 'red' }),
    ev('test:fail', { file: '/r/a.test.js', name: 'a failing todo is not a failure', todo: true }),
    ev('test:pass', { file: '/r/b.test.js', name: 'ok' }),
    ev('test:summary', { file: '/r/a.test.js', duration_ms: 12.6 }),
    ev('test:summary', { file: '/r/b.test.js', duration_ms: 3 }),
    ev('test:summary', { duration_ms: 20 }),
  ]);
  assert.deepEqual(r, { complete: true, files: {
    '/r/a.test.js': { passed: 2, failed: 1, skipped: 3, ms: 13 },
    '/r/b.test.js': { passed: 1, failed: 0, skipped: 0, ms: 3 },
  }, unattributed: 0 });
});

test('a describe is not counted, unless it is skipped: then it is one skip', async () => {
  const r = await report([
    ev('test:pass', { file: '/r/a.test.js', name: 'inside' }),
    ev('test:pass', { file: '/r/a.test.js', name: 'the suite', details: { type: 'suite' } }),
    ev('test:fail', { file: '/r/a.test.js', name: 'a red suite is its tests\' reds, not its own', details: { type: 'suite' } }),
    ev('test:pass', { file: '/r/a.test.js', name: 'a skipped suite', details: { type: 'suite' }, skip: true }),
  ]);
  assert.deepEqual(r.files['/r/a.test.js'], { passed: 1, failed: 0, skipped: 1, ms: null });
});

test('a stream with no root summary is incomplete; an event naming no file is counted apart', async () => {
  const cut = await report([ev('test:pass', { file: '/r/a.test.js' }), ev('test:summary', { file: '/r/a.test.js', duration_ms: 1 })]);
  assert.equal(cut.complete, false, 'a per-file summary is not the end of the run');
  const r = await report([ev('test:pass', { name: 'nowhere' }), ev('test:fail', { file: '' }), ev('test:diagnostic', { file: '/r/a.test.js' }), ev('test:summary', {})]);
  assert.deepEqual(r, { complete: true, files: {}, unattributed: 2 });
  assert.deepEqual(await report([]), { complete: false, files: {}, unattributed: 0 });
});

test('a real node --test run: two files, every kind of result, read back per file', () => {
  // The real path: node names a file by it in one event and as given in another when the temp folder is a link (a Mac's is).
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'fsr-10135-')));
  const a = path.join(dir, 'a.test.js');
  const b = path.join(dir, 'b.test.js');
  fs.writeFileSync(a, [
    "const { test, describe } = require('node:test');",
    "test('ok', () => {});",
    "test('red', () => { throw new Error('x'); });",
    "test('opt', { skip: true }, () => {});",
    "test('ctx', (t) => { t.skip('needs a Mac'); });",
    "describe('group', () => { test('in', () => {}); });",
    '',
  ].join('\n'));
  fs.writeFileSync(b, [
    "const { test, describe } = require('node:test');",
    "test('ok', () => {});",
    "describe('skipped group', { skip: true }, () => { test('one', () => {}); test('two', () => {}); });",
    '',
  ].join('\n'));
  const out = path.join(dir, 'summary.json');
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;   // this file runs under node --test itself; the child is its own run
  // kosmos#9689: the reporter goes as a file: address. node loads a reporter by import, and on Windows an import of a
  // bare drive path (d:\...) is refused (ERR_UNSUPPORTED_ESM_URL_SCHEME, windows-rest run of 12-07).
  const r = cp.spawnSync(process.execPath, ['--test', '--test-reporter=' + require('node:url').pathToFileURL(path.join(ROOT, 'test-support', 'file-summary-reporter.js')).href, '--test-reporter-destination=' + out, a, b], { encoding: 'utf8', env });
  assert.equal(r.status, 1, 'CONTROL: the run is red (one test throws): ' + r.stderr);
  const got = JSON.parse(fs.readFileSync(out, 'utf8'));
  assert.equal(got.complete, true);
  assert.equal(got.unattributed, 0);
  const row = (f) => { const x = got.files[fs.realpathSync(f)] || got.files[f]; assert.ok(x, 'no row for ' + f + ' in ' + Object.keys(got.files)); return { passed: x.passed, failed: x.failed, skipped: x.skipped, timed: Number.isFinite(x.ms) }; };
  assert.deepEqual(row(a), { passed: 2, failed: 1, skipped: 2, timed: true });
  assert.deepEqual(row(b), { passed: 1, failed: 0, skipped: 1, timed: true }, 'a skipped describe is one skip, whatever it holds');
});

test('run-tests.sh: the summary is asked for by name, has its own argument list, and never on Windows', () => {
  const src = fs.readFileSync(path.join(ROOT, 'tools', 'run-tests.sh'), 'utf8');
  const lines = src.split('\n');
  const take = lines.indexOf('_RT_FILE_SUMMARY="${KOSMOS_TEST_FILE_SUMMARY:-}"');
  assert.ok(take > 0, 'run-tests.sh reads KOSMOS_TEST_FILE_SUMMARY');
  assert.ok(lines.slice(take + 1, take + 5).includes('unset KOSMOS_TEST_FILE_SUMMARY'), 'and unsets it at once: a test that starts run-tests.sh itself would remove the file this run is writing');
  assert.match(src, /\nif \[ -n "\$_RT_FILE_SUMMARY" \] && \[ "\$_RT_WIN" != 1 \]; then\n  rm -f "\$\{_RT_FILE_SUMMARY:\?\}"\n/);
  const node = src.split('\n').find((l) => /^node --test /.test(l));
  // Before the files (node ignores a reporter named after them), and before the failing-files list, whose place
  // test-support.failing-files-reporter-9703.test.js pins.
  assert.match(node, / \$\{_rt_summary_args\[@\]\+"\$\{_rt_summary_args\[@\]\}"\} \$\{_rt_report_args\[@\]\+"\$\{_rt_report_args\[@\]\}"\} --test-timeout=/);
  // Spec is named by exactly one of the two lists, so the suite is printed once whichever reports are asked for.
  const block = src.slice(src.indexOf('_rt_summary_args=()'), src.indexOf('\nfi\nfi\n', src.indexOf('_rt_summary_args=()')));
  assert.match(block, /if \[ "\$\{#_rt_report_args\[@\]\}" -gt 0 \]; then\n    _rt_summary_args=\("--test-reporter=\$REPO\/test-support\/file-summary-reporter\.js"/);
  assert.match(block, /else\n    _rt_summary_args=\(--test-reporter=spec --test-reporter-destination=stdout\n/);
  // The #1934 guard lets this list sit before the counted files because it holds reporter options only: three
  // assignments (the empty start and the two shapes), nothing appending, every word a --test-reporter option.
  const sets = src.split('\n').filter((l) => /_rt_summary_args(\[[^\]]*\])?\+?=/.test(l)).map((l) => l.trim());
  assert.equal(sets.length, 3, sets.join(' | '));
  assert.ok(sets.every((l) => /^_rt_summary_args=\(/.test(l)), 'something appends to the list');
  const words = block.match(/_rt_summary_args=\(([^)]*)\)/g).join(' ').match(/--[a-z-]+/g);
  assert.ok(words.length >= 6 && words.every((w) => w === '--test-reporter' || w === '--test-reporter-destination'), words.join(' '));
  const wf = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'linux.yml'), 'utf8');
  assert.match(wf, /KOSMOS_TEST_FILE_SUMMARY="\$RUNNER_TEMP\/node-file-summary\.json" tools\/run-tests\.sh/);
  assert.match(wf, /if: always\(\)\n        uses: actions\/upload-artifact@v4\n        with:\n          name: node-file-summary-linux-/, 'kept on a red run too: the reds are half of what it is for');
});
