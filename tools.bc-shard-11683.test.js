'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
// kosmos#11683: tools/bc-shard.js splits the browser-checks Linux list into shards for the workflow matrix.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { shard, PER_SHARD, MAX_SHARDS } = require('./tools/bc-shard.js');

const names = (n) => Array.from({ length: n }, (_, i) => `render-check-${String(i).padStart(3, '0')}`);
const all = (parts) => parts.flatMap((p) => p.checks.split(' '));

test('a list of PER_SHARD or fewer stays one shard, and one more makes two', () => {
  assert.equal(shard(names(1)).length, 1);
  assert.equal(shard(names(PER_SHARD)).length, 1);
  assert.equal(shard(names(PER_SHARD + 1)).length, 2);
  assert.deepEqual(shard(names(3)).map((p) => p.shard), ['1/1']);
});

test('353 checks (the #11653 case) make four shards of at most PER_SHARD, every check in exactly one', () => {
  const list = names(353);
  const parts = shard(list);
  assert.deepEqual(parts.map((p) => p.shard), ['1/4', '2/4', '3/4', '4/4']);
  for (const p of parts) assert.ok(p.checks.split(' ').length <= PER_SHARD, p.shard);
  const got = all(parts);
  assert.equal(got.length, list.length);
  assert.deepEqual([...got].sort(), [...list].sort());
});

test('the shards are dealt round-robin in sorted order, so their sizes differ by at most one', () => {
  const parts = shard(names(353));
  const sizes = parts.map((p) => p.checks.split(' ').length);
  assert.ok(Math.max(...sizes) - Math.min(...sizes) <= 1, String(sizes));
  // Neighbours land in different shards (one family does not pile into one job).
  assert.ok(parts[0].checks.startsWith('render-check-000 render-check-004'), parts[0].checks.slice(0, 40));
  assert.ok(parts[1].checks.startsWith('render-check-001 '), parts[1].checks.slice(0, 40));
});

test('never more than MAX_SHARDS shards, however long the list', () => {
  const parts = shard(names(PER_SHARD * (MAX_SHARDS + 3)));
  assert.equal(parts.length, MAX_SHARDS);
  assert.equal(all(parts).length, PER_SHARD * (MAX_SHARDS + 3));
});

test('duplicates are kept once, and an empty list or a bad name is refused', () => {
  assert.equal(all(shard(['b', 'a', 'a', '', 'b'])).join(' '), 'a b');
  assert.throws(() => shard([]), /empty list would run every check/);
  assert.throws(() => shard(['', '']), /empty list would run every check/);
  assert.throws(() => shard(['ok', 'not ok']), /is not a check name/);
});

test('the command prints one linux_shards= line of JSON, and exits 1 on an empty list', () => {
  const cli = path.join(__dirname, 'tools', 'bc-shard.js');
  const run = (...args) => spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8' });
  const ok = run('render-b render-a', 'render-c');
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(ok.stdout, /^linux_shards=\[.*\]\n$/);
  assert.deepEqual(JSON.parse(ok.stdout.slice('linux_shards='.length)), [{ shard: '1/1', checks: 'render-a render-b render-c' }]);
  const empty = run('');
  assert.equal(empty.status, 1);
  assert.equal(empty.stdout, '');
});
