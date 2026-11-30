'use strict';
/* kosmos#9486: tools/pre-pr-tests.js chooses the guards, the changed tests, and the tests of each changed module. */
require('./test-support/tmpscope');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const cp = require('node:child_process');
const { guards, moduleName, choose, MAX_REQUIRERS } = require('./tools/pre-pr-tests');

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

test('#9486: moduleName is an engine, tools or test-support file with a name long enough to search by', () => {
  assert.equal(moduleName('engine/feedback.js'), 'feedback');
  assert.equal(moduleName('tools/windows/kosmos-cli.js'), 'kosmos-cli');
  for (const f of ['engine/feedback.test.js', 'server.js', 'engine/a.js', 'docs/engine/feedback.md']) assert.equal(moduleName(f), null, f);
});

test('#9486: the real list for this checkout is non-empty, and test:pre-pr runs the script', () => {
  if (cp.spawnSync('git', ['-C', __dirname, 'rev-parse', '--verify', '--quiet', 'origin/main']).status === 0) {
    const out = cp.execFileSync(process.execPath, [path.join(__dirname, 'tools', 'pre-pr-tests.js')], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).split('\n').filter(Boolean);
    assert.ok(out.length >= LIST.filter((f) => f.endsWith('.test.js')).length, String(out.length));
  }
  assert.equal(require('./package.json').scripts['test:pre-pr'], 'bash tools/pre-pr.sh');
});
