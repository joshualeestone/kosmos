'use strict';
// #9278 MEASUREMENT ONLY: a green file that leaves a process running after it ends (the leak guard should go red).
const test = require('node:test');
const { spawn } = require('node:child_process');
test('starts a detached node that outlives the file', () => {
  const c = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 5 * 60 * 1000)'], { detached: true, stdio: 'ignore' });
  c.unref();
});
