'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/*
 * kosmos#12018: win32supervisor.main() opens the agent's channel on \\.\pipe\kosmos-agent-<key>. On a Mac or Linux
 * that name is a relative socket path, so a test that runs main() puts a socket file in its cwd while it listens, and
 * win32boardwatch.test.js (run at the same time from the repo root) reads it as a leaked folder (run 52849547586).
 * Every test file that runs main() therefore moves its cwd to a temp folder of its own at load.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');

const SKIP = require('../test-support/skip-on-win32').skipOnWin32('on Windows the pipe name is a real named pipe, not a file in the cwd');

// A test file that requires the supervisor (from engine/ or the repo root, with or without .js) and calls a main(...)
// with arguments: sup.main([...]), sup.main(argv, ...), or a destructured main(...).
const runsMain = (src) => /require\(['"](?:\.\/|\.\/engine\/)win32supervisor(?:\.js)?['"]\)/.test(src) && /(?:\.|\b)main\(\s*(?!\))/.test(src);
const ROOT = path.join(__dirname, '..');
const testFiles = () => [
  ...fs.readdirSync(__dirname).filter((f) => f.endsWith('.test.js')).map((f) => path.join('engine', f)),
  ...fs.readdirSync(ROOT).filter((f) => f.endsWith('.test.js')),
].filter((rel) => rel !== path.join('engine', path.basename(__filename)));

test('kosmos#12018: every test file that runs win32supervisor.main() moves its cwd off the repo root first', () => {
  const callers = testFiles().filter((rel) => runsMain(fs.readFileSync(path.join(ROOT, rel), 'utf8')));
  assert.ok(callers.length >= 5, 'fewer than five callers of main() found; the pattern no longer finds them: ' + callers.join(', '));
  // At load, so before any test runs main(): a chdir at the start of a line, not the indented one in test.after that moves back.
  const bare = callers.filter((rel) => !/^process\.chdir\(/m.test(fs.readFileSync(path.join(ROOT, rel), 'utf8')));
  assert.deepEqual(bare, [], 'these run main() from the repo root, where its channel socket would land');
});

test('CONTROL: on this host a listen on the channel\'s pipe name makes a file in the cwd until it closes', { skip: SKIP }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pipecwd-12018-'));
  const orig = process.cwd();
  process.chdir(dir);
  try {
    const srv = net.createServer();
    await new Promise((res) => srv.listen('\\\\.\\pipe\\kosmos-agent-control12018', res));
    assert.equal(fs.readdirSync(dir).filter((n) => n.startsWith('\\')).length, 1, 'no socket in the cwd: the guard above protects nothing here');
    await new Promise((res) => srv.close(res));
    assert.deepEqual(fs.readdirSync(dir).filter((n) => n.startsWith('\\')), []);
  } finally { process.chdir(orig); }
});
