'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
// kosmos#9448: the fd trace names the child, sees a standard descriptor that moved, and adds nothing to an ordinary run.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const fdTrace = require('./test-support/fd-trace');

const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-fd-trace-9448-'));
process.on('exit', () => { try { fs.rmSync(DIR, { recursive: true, force: true }); } catch { /* best effort */ } });
function go(script) {
  const { NODE_OPTIONS, ...clean } = process.env;
  const t = fdTrace.traced(clean, DIR);
  const r = spawnSync(process.execPath, ['-e', script], { env: t.env, input: 'hello', encoding: 'utf8', timeout: 20000 });
  return { ...r, file: t.file, trace: fs.existsSync(t.file) ? fs.readFileSync(t.file, 'utf8') : '' };
}
const READ = "process.stdin.on('data', () => {}).on('end', () => { process.stdin.destroy(); process.stdout.write('answer', () => process.exit(0)); });";

test('#9448: a traced child is named, records fds 0 to 2 at each step, and answers as it did', () => {
  const r = go(READ);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, 'answer');
  assert.equal(r.stderr, '', 'the trace reached stderr');
  assert.match(r.trace, /^fd-trace \d+ of \d+ start "process\.stdin\.on/m);
  for (const step of ['before destroy of fd 0', 'after destroy of fd 0', 'process.exit', 'exit']) {
    assert.match(r.trace, new RegExp('^fd-trace \\d+ of \\d+ ' + step.replace('.', '\\.') + ' \\| 0:\\S+ 1:\\S+ 2:\\S+$', 'm'), step + ': ' + r.trace);
  }
});

test('#9448 CONTROL: a child that closes fd 0 is seen to have moved it, and one that does not is not', { skip: process.platform === 'win32' ? 'fd 0 is closed by number, a POSIX case' : false }, () => {
  const moved = go("require('fs').closeSync(0); process.exit(0);");
  assert.match(moved.trace, /start .*\| 0:(?!EBADF)/, moved.trace);
  assert.match(moved.trace, /process\.exit \| 0:EBADF /, moved.trace);
  assert.doesNotMatch(go('process.exit(0);').trace, /0:EBADF/);
  // The trace's own file is already open above fd 2, so the freed number stays free through a traced step.
  const kept = go("const fs = require('fs'); fs.closeSync(0); const s = new (require('stream').Readable)(); s.on('error', () => {}); s.fd = 0; s.destroy(); process.exitCode = fs.openSync(process.execPath, 'r') === 0 ? 0 : 9;");
  assert.match(kept.trace, /before destroy of fd 0 \| 0:EBADF /, 'premise: no traced step while fd 0 was free: ' + kept.trace);
  assert.equal(kept.status, 0, 'the trace held the freed fd 0: ' + kept.trace + kept.stderr);
});

test('#9448: the trace is read back only for the uv__close abort', () => {
  const r = go('process.exit(0);');
  assert.equal(fdTrace.report(r.file, 'Nothing was posted: the piped post could not be read.'), '');
  const out = fdTrace.report(r.file, 'Assertion failed: (fd > STDERR_FILENO), function uv__close, file core.c, line 646.');
  assert.match(out, /kosmos#9448 fd trace/);
  assert.match(out, /fd-trace \d+ of \d+ start/);
  assert.match(fdTrace.report(r.file + '.gone', 'Assertion failed: (fd > STDERR_FILENO)'), /none \(ENOENT\)/);
});
