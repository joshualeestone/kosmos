'use strict';
// #9278 MEASUREMENT ONLY: a file blocked in a sync call, which nothing inside node can stop.
const test = require('node:test');
test('blocks its event loop for 10 minutes', () => {
  const sab = new Int32Array(new SharedArrayBuffer(4));
  Atomics.wait(sab, 0, 0, 10 * 60 * 1000);
});
