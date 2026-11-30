'use strict';
/* kosmos#9486: tools/pre-pr-tests.js chooses the guards, the changed tests, and the tests of each changed module. */
require('./test-support/tmpscope');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const cp = require('node:child_process');
const { shellTests, guards, moduleName, choose, MAX_REQUIRERS } = require('./tools/pre-pr-tests');

const LIST = guards(fs.readFileSync(path.join(__dirname, 'tools', 'pre-pr-guards.txt'), 'utf8'));

test('#9486: every guard on the list exists (a renamed guard would silently stop running before PRs)', () => {
  assert.ok(LIST.length >= 30, 'CONTROL: the list was read: ' + LIST.length);
  assert.deepEqual(LIST.filter((f) => !fs.existsSync(path.join(__dirname, f))), []);
  assert.equal(new Set(LIST).size, LIST.length, 'a guard is listed twice');
});

test('#9486: the guards, the changed tests and a changed module\'s tests are chosen; another module\'s are not', () => {
  const text = { 'guard.test.js': '', 'cli.feedback-show.test.js': '', 'engine/feedbackless.test.js': '', 'engine/x.test.js': "require('./feedback')", 'engine/y.test.js': "require('./other')", 'z.test.js': '' };
  const r = choose({ changed: ['engine/feedback.js', 'z.test.js', 'gone.test.js', 'server.js'], tests: Object.keys(text), guardList: ['guard.test.js', 'tools/a.sh'], read: (f) => text[f] });
  assert.deepEqual(r.files, ['cli.feedback-show.test.js', 'engine/x.test.js', 'guard.test.js', 'z.test.js']);
});

test('#9486: a module more than the limit of tests require is left to CI, and the notes say so', () => {
  const tests = Array.from({ length: MAX_REQUIRERS + 1 }, (_, i) => 't' + i + '.test.js');
  const r = choose({ changed: ['engine/store.js'], tests: [...tests, 'engine/store.test.js'], guardList: [], read: () => "require('./engine/store')" });
  assert.deepEqual(r.files, ['engine/store.test.js']);
  assert.match(r.notes.join('\n'), /engine\/store\.js: 1 tests by name; 42 more require it and are left to CI/);
  const few = choose({ changed: ['engine/store.js'], tests: tests.slice(0, MAX_REQUIRERS), guardList: [], read: () => "require('./engine/store')" });
  assert.equal(few.files.length, MAX_REQUIRERS, 'CONTROL: at the limit they run');
});

test('#9486: a web/ change runs the page tests that start nothing, not the slow ones; no web/ change runs none', () => {
  const text = { 'web.a.test.js': '', 'web.org-lanes.test.js': '', 'web.boots.test.js': "require('node:child_process')", 'engine/web.test.js': '' };
  const go = (changed) => choose({ changed, tests: Object.keys(text), guardList: [], read: (f) => text[f] }).files;
  assert.deepEqual(go(['web/index.html']), ['web.a.test.js']);
  assert.deepEqual(go(['server.js']), []);
});

test('#9486: a hyphenated module finds its tests by name; a file with no rule is said to be left to CI', () => {
  const tests = ['tools.run-tests-only.test.js', 'tools.run-testsuite.test.js', 'engine/kosmos-report-hook.test.js'];
  const r = choose({ changed: ['tools/run-tests.sh', 'engine/kosmos-report-hook.js', 'server.js', 'install/kosmos', 'a.md'], tests, guardList: [], read: () => '' });
  assert.deepEqual(r.files, ['engine/kosmos-report-hook.test.js', 'tools.run-tests-only.test.js']);
  assert.deepEqual(r.notes.filter((n) => /left to CI/.test(n)), ['server.js: left to CI', 'install/kosmos: left to CI']);
});

test('#9486: a short module name is matched by require only, and a path.join require counts', () => {
  const text = { 'web.pty.test.js': '', 'a.test.js': "require('./engine/pty')", 'b.test.js': "require(path.join(__dirname, 'engine', 'pty.js'))", 'c.test.js': "require('./engine/emptypty')" };
  assert.deepEqual(choose({ changed: ['engine/pty.js'], tests: Object.keys(text), guardList: [], read: (f) => text[f] }).files, ['a.test.js', 'b.test.js']);
});

test('#9486: shellTests is the shell guards and the changed shell tests that test:shell runs', () => {
  assert.deepEqual(shellTests(['tools/test-a.sh', 'tools/test-b.sh', 'tools/c.sh'], ['g.test.js', 'tools/test-g.sh'], 'bash -n tools/test-a.sh && bash tools/test-a.sh && bash tools/test-bb.sh'), ['tools/test-g.sh', 'tools/test-a.sh']);
});

/* The runner itself, on a throwaway repo of stubs: what each red does to its exit code. */
test('#9486: pre-pr.sh passes only when the tests, the shell guards, the parse and both gates pass', { skip: process.platform === 'win32' && 'a bash script' }, () => {
  const run = (over) => {
    const root = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'prepr-9486-'));
    const put = (f, text) => { fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); fs.writeFileSync(path.join(root, f), text); };
    const files = {
      'tools/pre-pr-tests.js': "console.log({ '--shell': 'tools/g.sh\\ntools/h.sh', '--parse': 'tools/p.sh' }[process.argv[2]] || 'a.test.js')",
      'tools/run-tests.sh': 'echo "RAN $*"', 'tools/g.sh': 'cat >/dev/null', 'tools/h.sh': 'echo', 'tools/p.sh': 'echo',
      'tools/queued-heavy.sh': 'echo "QUEUED $1"; shift; exec "$@"',
      'tools/lib/browser-check-gate.sh': 'kosmos_browser_check_gate() { true; }', 'tools/lib/browser-check-surface-gate.sh': 'kosmos_browser_check_surface_gate() { true; }', ...over };
    for (const [f, t] of Object.entries(files)) put(f, t + '\n');
    fs.copyFileSync(path.join(__dirname, 'tools', 'pre-pr.sh'), path.join(root, 'tools', 'pre-pr.sh'));
    const r = cp.spawnSync('bash', [path.join(root, 'tools', 'pre-pr.sh')], { encoding: 'utf8', timeout: 60000, env: { ...process.env, KOSMOS_MACHINE_CLAIM_COOKIE: over.cookie || '' } });
    if (typeof r.status !== 'number') throw new Error('no exit code: ' + r.stderr);
    return { code: r.status, out: r.stdout + r.stderr };
  };
  const ok = run({});
  assert.equal(ok.code, 0, ok.out);
  assert.match(ok.out, /QUEUED pre-pr/);
  assert.match(ok.out, /RAN --only a\.test\.js/);
  assert.match(ok.out, /pre-pr: PASSED$/m);
  const left = run({ 'tools/pre-pr-tests.js': "console.error('pre-pr: server.js: left to CI'); console.log(process.argv[2] ? '' : 'a.test.js')" });
  assert.equal(left.code, 0, left.out);
  assert.match(left.out, /PASSED, with 1 changed files not fully covered here and left to CI/);
  const inTurn = run({ cookie: 'x' });
  assert.doesNotMatch(inTurn.out, /QUEUED/, 'inside a turn it does not queue again');
  assert.match(inTurn.out, /RAN --only a\.test\.js[\s\S]*PASSED/);
  for (const [f, text] of [['tools/run-tests.sh', 'exit 1'], ['tools/g.sh', 'exit 1'], ['tools/h.sh', 'exit 1'], ['tools/p.sh', 'if'], ['tools/lib/browser-check-gate.sh', 'kosmos_browser_check_gate() { false; }'], ['tools/lib/browser-check-surface-gate.sh', 'kosmos_browser_check_surface_gate() { false; }']]) {
    const r = run({ [f]: text });
    assert.equal(r.code, 1, f + ': ' + r.out);
    assert.doesNotMatch(r.out, /PASSED/, f);
  }
  assert.equal(run({ 'tools/pre-pr-tests.js': '' }).code, 2, 'no test chosen');
  assert.equal(run({ 'tools/pre-pr-tests.js': 'process.exit(3)' }).code, 2, 'the chooser failed');
});

test('#9486: moduleName is an engine, tools or test-support file with a name long enough to search by', () => {
  assert.equal(moduleName('engine/feedback.js'), 'feedback');
  assert.equal(moduleName('tools/windows/kosmos-cli.js'), 'kosmos-cli');
  for (const f of ['engine/feedback.test.js', 'server.js', 'docs/engine/feedback.md']) assert.equal(moduleName(f), null, f);
});

test('#9486: the real list for this checkout is non-empty, and test:pre-pr runs the script', () => {
  if (cp.spawnSync('git', ['-C', __dirname, 'rev-parse', '--verify', '--quiet', 'origin/main']).status === 0) {
    const out = cp.execFileSync(process.execPath, [path.join(__dirname, 'tools', 'pre-pr-tests.js')], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).split('\n').filter(Boolean);
    assert.ok(out.length >= LIST.filter((f) => f.endsWith('.test.js')).length, String(out.length));
  }
  assert.equal(require('./package.json').scripts['test:pre-pr'], 'bash tools/pre-pr.sh');
});
