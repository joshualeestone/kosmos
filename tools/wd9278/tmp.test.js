'use strict';
// #9278 MEASUREMENT ONLY: where os.tmpdir() points under run-tests.sh, and a temp folder left behind on purpose.
const test = require('node:test');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
test('reports os.tmpdir and leaves a folder of a new family', () => {
  console.log('MEASURED: os.tmpdir=' + os.tmpdir() + ' TMPDIR=' + process.env.TMPDIR + ' TEMP=' + process.env.TEMP);
  fs.mkdirSync(fs.mkdtempSync(path.join(os.tmpdir(), 'wdnewfamily9278-')) + '/x', { recursive: true });
});
