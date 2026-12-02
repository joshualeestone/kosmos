#!/usr/bin/env node
'use strict';
/**
 * kosmos#9562: rebuild tools/windows-test-times.json, the seconds each Windows test file took, which
 * tools/windows-tests.js uses to split its shards by time instead of by name.
 *
 * It reads the logs of the four "windows shard" jobs (the script prints `PASS <s>s <file>` per file) and writes the
 * median per file over every log given. Save the logs of a few green runs first, for example:
 *
 *   gh run view --repo joshualeestone/kosmos --job <job id> --log > shard.log
 *   node tools/windows-test-times.js shard1.log shard2.log ...
 *
 * A stale table costs minutes, never a file: a file it does not list still runs (tools/windows-tests.js puts it on
 * the lightest shard and names it), and every file runs exactly once whatever the table says.
 */
const fs = require('node:fs');
const path = require('node:path');

const OUT = path.join(__dirname, 'windows-test-times.json');
const LINE = /\b(?:PASS|FAIL) (\d+)s (\S+\.test\.js)\b/;

function median(xs) {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/* Every file's seconds across the given log texts, as { file: median seconds }, keys sorted. */
function timesFromLogs(texts) {
  const seen = new Map();
  for (const text of texts) {
    for (const line of text.split(/\r?\n/)) {
      const m = line.match(LINE);
      if (!m) continue;
      if (!seen.has(m[2])) seen.set(m[2], []);
      seen.get(m[2]).push(Number(m[1]));
    }
  }
  return Object.fromEntries([...seen.keys()].sort().map((f) => [f, median(seen.get(f))]));
}

function main(argv) {
  if (argv.length === 0 || argv.includes('--help') || argv.includes('-h')) {
    console.log('usage: node tools/windows-test-times.js <windows shard job log>...  (rewrites tools/windows-test-times.json)');
    return argv.length === 0 ? 1 : 0;
  }
  const seconds = timesFromLogs(argv.map((f) => fs.readFileSync(f, 'utf8')));
  const n = Object.keys(seconds).length;
  if (n === 0) { console.log('windows-test-times: no "PASS <s>s <file>" lines in those logs; table left as it was'); return 1; }
  fs.writeFileSync(OUT, JSON.stringify({ about: 'kosmos#9562: median seconds per file on the Windows runner; rebuild with tools/windows-test-times.js', seconds }, null, 1) + '\n');
  console.log(`windows-test-times: ${n} files from ${argv.length} logs written to ${path.relative(process.cwd(), OUT)}`);
  return 0;
}

module.exports = { timesFromLogs, median };
if (require.main === module) process.exitCode = main(process.argv.slice(2));
