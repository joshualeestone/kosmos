'use strict';
// #9278 MEASUREMENT ONLY: a green file that leaves a process running whose command line names the run root (TMPDIR),
// which is what lib/test-leak-guard.sh leak_process_check looks for.
const test = require('node:test');
const os = require('node:os');
const { spawn } = require('node:child_process');
test('starts a detached node naming the run root that outlives the file', () => {
  const c = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 5 * 60 * 1000)', os.tmpdir()], { detached: true, stdio: 'ignore' });
  c.unref();
  console.log('MEASURED: leaked pid ' + c.pid + ' naming ' + os.tmpdir());
});
