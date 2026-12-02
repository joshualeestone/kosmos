'use strict';
/**
 * kosmos#9526: split the node part of the suite across parallel CI jobs. It is one job that takes more than 45 minutes on
 * a hosted Mac (cut twice on 2026-11-30), as test:shell was before tools/shell-shard.js (#4317).
 *
 * WHICH SHARD: shell-shard.js's rule, the file path's sha256 mod the shard count. A new test file lands in a shard with
 * no list to edit, and a file's shard does not depend on the others. The union is the whole list by construction, and
 * tools.shell-shard-4317.test.js proves it on the real one.
 *
 *   node tools/node-shard.js <i> <n>   reads file paths, one a line, on stdin; prints shard i of n, in the same order
 */
const fs = require('node:fs');
const { select, parseShard } = require('./shell-shard');

// How many node jobs test.yml runs.
const NODE_SHARDS = 3;

function main(argv) {
  const [i, n] = parseShard(argv[0], argv[1]);
  const files = fs.readFileSync(0, 'utf8').split('\n').filter(Boolean);
  for (const f of select(files, i, n)) console.log(f);
  return 0;
}

module.exports = { NODE_SHARDS };

if (require.main === module) {
  try { process.exitCode = main(process.argv.slice(2)); } catch (e) { console.error(e.message); process.exitCode = 2; }
}
