'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#9562: tools/windows-test-times.js turns "windows shard" job logs into tools/windows-test-times.json, the
 * seconds per file that tools/windows-tests.js splits its shards by.
 *
 *   node --test tools.windows-test-times-9562.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const t = require('./tools/windows-test-times');

test('kosmos#9562: the median of each file over every log, read from the PASS and FAIL lines only', () => {
  const log1 = [
    'windows shard 1\tthe Windows tests\t2026-12-01T04:45:51.3Z PASS 310s engine/remote.test.js [248 tests, 6 skipped]',
    'windows shard 1\tthe Windows tests\t2026-12-01T04:45:52.1Z FAIL 12s engine/a.test.js (1 failing)',
    'windows shard 1\tthe Windows tests\t2026-12-01T04:45:53.0Z     MEASURED: stopped after 36611 ms with a 30 s limit',
    'windows-tests: 220 files (shard 1 of 4; 879 selected in all), node v26.0.0, win32',
    'NOT RUN engine/late.test.js',
  ].join('\r\n');
  const log2 = 'PASS 300s engine/remote.test.js\nPASS 20s engine/a.test.js\nPASS 0s b.test.js\n';
  const log3 = 'PASS 400s engine/remote.test.js\n';
  assert.deepEqual(t.timesFromLogs([log1, log2, log3]), { 'b.test.js': 0, 'engine/a.test.js': 16, 'engine/remote.test.js': 310 });
  assert.deepEqual(t.timesFromLogs(['nothing here']), {});
  assert.equal(t.median([5, 1, 3]), 3);
  assert.equal(t.median([4, 1, 3, 2]), 2.5);
});

test('kosmos#9562: with no logs named it prints its usage and writes nothing', () => {
  const r = spawnSync(process.execPath, [path.join(__dirname, 'tools', 'windows-test-times.js')], { encoding: 'utf8' });
  assert.equal(r.status, 1);
  assert.match(r.stdout, /^usage: node tools\/windows-test-times\.js/);
});

test('kosmos#9562: the committed table is the shape tools/windows-tests.js reads', () => {
  const table = require('./tools/windows-test-times.json');
  const entries = Object.entries(table.seconds);
  assert.ok(entries.length > 500, `only ${entries.length} files in the table`);
  for (const [f, s] of entries) {
    assert.match(f, /\.test\.js$/, `${f} is not a test file`);
    assert.ok(Number.isFinite(s) && s >= 0, `${f} has ${s} seconds`);
  }
});
