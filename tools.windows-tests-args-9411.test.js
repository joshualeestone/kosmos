'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#9411: `node tools/windows-tests.js --help` on a Mac started the whole Windows file list (854 files) outside
 * the machine queue, beside other agents' validations: main() read no arguments. Now an argument is refused with the
 * usage, and off Windows the list runs only when WINDOWS_TESTS_HERE=1 asks. The CI form (no argument, on win32) is the
 * control: it must still run. The decision is the pure refusal(); three child runs check how main() asks it (the
 * argument, the platform and the env). Every child carries an invalid WINDOWS_TESTS_SHARD, so a run that is not refused
 * stops at the shard check before selecting a file: this file never starts the list wherever it runs.
 *
 *   node --test tools.windows-tests-args-9411.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const cp = require('node:child_process');
const path = require('node:path');
const wt = require('./tools/windows-tests');

test('#9411: an argument is refused with the usage, on every platform', () => {
  for (const platform of ['darwin', 'linux', 'win32']) {
    for (const argv of [['--help'], ['-h'], ['engine/foo.test.js']]) {
      const r = wt.refusal(argv, { WINDOWS_TESTS_HERE: '1' }, platform);   // the opt-in never lets an argument through
      assert.ok(r, platform + ' ' + argv.join(' ') + ' was not refused');
      assert.equal(r.code, 2);
      assert.ok(r.text.startsWith(wt.USAGE), 'the refusal does not lead with the usage: ' + r.text);
    }
  }
});

test('#9411: off Windows, no argument is refused unless WINDOWS_TESTS_HERE=1, and the refusal names the queue', () => {
  for (const platform of ['darwin', 'linux']) {
    const r = wt.refusal([], {}, platform);
    assert.ok(r && r.code === 2, platform + ' ran the whole list with no opt-in');
    assert.match(r.text, /queued-heavy\.sh/);
    assert.match(r.text, /WINDOWS_TESTS_HERE=1/);
    assert.equal(wt.refusal([], { WINDOWS_TESTS_HERE: '1' }, platform), null, platform + ' refused an explicit opt-in');
    assert.ok(wt.refusal([], { WINDOWS_TESTS_HERE: 'yes' }, platform), 'only "1" opts in');
  }
});

test('#9411 control: the CI form (no argument, on win32) is not refused, with or without the opt-in', () => {
  assert.equal(wt.refusal([], {}, 'win32'), null);
  assert.equal(wt.refusal([], { WINDOWS_TESTS_SHARD: '1/3' }, 'win32'), null);
});

test('#9411: main() asks refusal() with the real arguments: --help exits 2 at once with the usage, having run nothing', () => {
  const started = Date.now();
  const r = cp.spawnSync(process.execPath, [path.join(__dirname, 'tools', 'windows-tests.js'), '--help'], {
    /* An invalid shard: if main() ever stopped asking refusal(), the run would stop at the shard check (exit 1) before
       selecting a file, so this test can never start the Windows list itself. */
    encoding: 'utf8', timeout: 30000, env: { ...process.env, WINDOWS_TESTS_SHARD: 'not-a-shard' },
  });
  assert.equal(r.status, 2, 'exit ' + r.status + ': ' + String(r.stdout).slice(0, 300));
  assert.ok(String(r.stdout).startsWith(wt.USAGE), 'no usage: ' + String(r.stdout).slice(0, 300));
  assert.doesNotMatch(String(r.stdout), /windows-tests: \d+ files/, 'it selected files before refusing');
  assert.ok(Date.now() - started < 20000, 'it took ' + (Date.now() - started) + ' ms, as if it ran something');
});

test('#9411: main() hands refusal() the real platform and env: no argument off Windows exits 2 naming the queue', () => {
  /* The invalid shard keeps this child from ever selecting a file: refused off Windows (exit 2), and on the Windows
     runner, where no argument is the CI form, stopped at the shard check (exit 1). A main() that passed refusal() a
     fixed 'win32' would reach the shard check here too, so off Windows it would exit 1 and fail this. (An empty env is
     refused here as well; the next test holds the env.) */
  const e = { ...process.env, WINDOWS_TESTS_SHARD: 'not-a-shard' };
  delete e.WINDOWS_TESTS_HERE;
  const r = cp.spawnSync(process.execPath, [path.join(__dirname, 'tools', 'windows-tests.js')], { encoding: 'utf8', timeout: 30000, env: e });
  const out = String(r.stdout);
  assert.doesNotMatch(out, /windows-tests: \d+ files/, 'it selected files');
  if (process.platform === 'win32') {
    assert.equal(r.status, 1, 'on win32 the CI form should reach the shard check: ' + out.slice(0, 300));
    assert.match(out, /WINDOWS_TESTS_SHARD is "not-a-shard"/);
  } else {
    assert.equal(r.status, 2, 'off Windows no argument should be refused (main() asked with the real platform and env): ' + out.slice(0, 300));
    assert.match(out, /queued-heavy\.sh/);
  }
});

test('#9411: main() hands refusal() the real env: with WINDOWS_TESTS_HERE=1 no argument is let through, on every platform', () => {
  /* The opt-in lets the run through to the shard check, which the invalid shard stops (exit 1) before any file is
     selected. A main() that passed refusal() an empty env would refuse it off Windows (exit 2) and fail this. */
  const e = { ...process.env, WINDOWS_TESTS_SHARD: 'not-a-shard', WINDOWS_TESTS_HERE: '1' };
  const r = cp.spawnSync(process.execPath, [path.join(__dirname, 'tools', 'windows-tests.js')], { encoding: 'utf8', timeout: 30000, env: e });
  const out = String(r.stdout);
  assert.equal(r.status, 1, 'the opt-in did not reach the shard check: ' + out.slice(0, 300));
  assert.match(out, /WINDOWS_TESTS_SHARD is "not-a-shard"/);
  assert.doesNotMatch(out, /windows-tests: \d+ files/, 'it selected files');
});
