'use strict';
/**
 * kosmos#10135: the `suite` job's matrix in .github/workflows/test.yml, as data, so the choice between the two shapes
 * is made in one tested place.
 *
 *   node tools/ci-suite-matrix.js [on|off] [skip|run] [on|off]   prints the matrix's `include` list as one line of JSON
 *
 * off (and anything that is not exactly `on`): every node file on a Mac in NODE_SHARDS jobs, as before this card. A push
 *   to main always gets this, so nothing reaches a release without a full Mac run (the cut runs the suite itself too).
 * on: a pull request's shape while the repo variable KOSMOS_CI_NODE_SPLIT is `on`. The node files that run anywhere go
 *   to hosted ubuntu in NODE_SHARDS jobs (node_platform linux), and only the files tools/node-macos-only.txt lists run
 *   on a Mac, in one job (node_platform mac). The shell entries are the same in both shapes (#6791).
 *
 * kosmos#9889: a second argument of exactly `skip` leaves out the macOS shell job, in either shape. The scope job passes
 *   it only for a pull request whose every changed file tools/ci-no-mac-shell.sh clears (files the macOS shell job
 *   was measured not to open). Anything else keeps the job.
 *
 * kosmos#9889: a third argument of exactly `on` runs the Linux shell commands as ONE job, SHELL_AT_ONCE shards at once,
 *   in place of the two Linux shell jobs, in either shape and with or without the macOS shell job. Anything else is the
 *   two jobs. The scope job passes it when the repo variable KOSMOS_CI_SHELL_AT_ONCE is exactly `on`.
 *
 * test.yml carries the `off` list again as a literal, twice: matrix('off') and matrix('off', 'run', 'on'), picked by
 * scope's shell_at_once output. A literal is what every run that is not split and keeps its macOS shell job uses: the
 * scope job asks this file only for the `on` shape or a shape without the macOS shell job, and writes no matrix
 * otherwise or when it failed. tools.node-platform-10135.test.js pins both literals to this file.
 */
const { NODE_SHARDS } = require('./node-shard');

const SHELL = [
  { part: 'shell', shard: '1/2', platform: 'linux' },
  { part: 'shell', shard: '2/2', platform: 'linux' },
  { part: 'shell', shard: '1/1', platform: 'mac' },
];

function nodeEntries(platform) {
  const rows = [];
  for (let i = 1; i <= NODE_SHARDS; i += 1) rows.push({ part: 'node', shard: '', node_shard: `${i}/${NODE_SHARDS}`, node_platform: platform });
  return rows;
}

// kosmos#9889: the Linux share of test:shell as ONE job that runs it as SHELL_AT_ONCE shards at once
// (KOSMOS_SHELL_PARALLEL, tools/lib/shell-parallel.sh), in place of the two jobs that each run one command at a time.
const SHELL_AT_ONCE = 4;
const SHELL_ONE_JOB = [
  { part: 'shell', shard: '', platform: 'linux', parallel: String(SHELL_AT_ONCE) },
  { part: 'shell', shard: '1/1', platform: 'mac' },
];

// The two shell switches compose: `skip` leaves out the macOS job from whichever Linux shape `on` chose.
function matrix(split, macShell, shellAtOnce) {
  const linuxShape = shellAtOnce === 'on' ? SHELL_ONE_JOB : SHELL;
  const shell = macShell === 'skip' ? linuxShape.filter((x) => x.platform !== 'mac') : linuxShape;
  if (split !== 'on') return [...nodeEntries(''), ...shell];
  return [...nodeEntries('linux'), { part: 'node', shard: '', node_shard: '1/1', node_platform: 'mac' }, ...shell];
}

module.exports = { matrix, SHELL_AT_ONCE };

if (require.main === module) process.stdout.write(JSON.stringify(matrix(process.argv[2], process.argv[3], process.argv[4])) + '\n');
