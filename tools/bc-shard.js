#!/usr/bin/env node
'use strict';
/*
 * kosmos#11683: split the browser-checks select job's Linux list into shards, so a pull request whose diff selects
 * nearly every check still finishes inside each job's limit (one job of 353 checks ran past 143 minutes).
 *
 *   node tools/bc-shard.js <name>...      (names may also come space-separated inside one argument)
 *
 * Prints one line, `linux_shards=<JSON>`, for $GITHUB_OUTPUT: a matrix include list, one entry per shard,
 * { "shard": "<i>/<n>", "checks": "<space-separated names>" }. One shard per PER_SHARD checks (rounded up), at most
 * MAX_SHARDS; names are sorted and dealt round-robin, so neighbouring checks of one family (the many render-* checks)
 * spread across the shards instead of piling into one. Every name lands in exactly one shard. An empty list, or a name
 * that is not a check name, exits 1: browser-checks.sh reads an empty list as "run every check".
 */
const PER_SHARD = 100;
const MAX_SHARDS = 6;
const NAME = /^[A-Za-z0-9._-]+$/;

function shard(names, perShard = PER_SHARD, maxShards = MAX_SHARDS) {
  const list = [...new Set(names.filter(Boolean))].sort();
  if (!list.length) throw new Error('bc-shard: no check names (an empty list would run every check)');
  for (const n of list) if (!NAME.test(n)) throw new Error(`bc-shard: "${n}" is not a check name`);
  const count = Math.min(maxShards, Math.ceil(list.length / perShard));
  const parts = Array.from({ length: count }, () => []);
  list.forEach((n, i) => parts[i % count].push(n));
  return parts.map((checks, i) => ({ shard: `${i + 1}/${count}`, checks: checks.join(' ') }));
}

if (require.main === module) {
  try {
    const names = process.argv.slice(2).flatMap((a) => a.split(/\s+/));
    process.stdout.write('linux_shards=' + JSON.stringify(shard(names)) + '\n');
  } catch (e) {
    process.stderr.write(e.message + '\n');
    process.exit(1);
  }
}

module.exports = { PER_SHARD, MAX_SHARDS, shard };
