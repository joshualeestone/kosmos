'use strict';
/**
 * kosmos#10135: the `suite` job's matrix in .github/workflows/test.yml, as data, so the choice between the two shapes
 * is made in one tested place.
 *
 *   node tools/ci-suite-matrix.js [on|off] [skip]   prints the matrix's `include` list as one line of JSON
 *
 * off (and anything that is not exactly `on`): every node file on a Mac in NODE_SHARDS jobs, as before this card. A push
 *   to main always gets this, so nothing reaches a release without a full Mac run (the cut runs the suite itself too).
 * on: a pull request's shape while the repo variable KOSMOS_CI_NODE_SPLIT is `on`. The node files that run anywhere go
 *   to hosted ubuntu in NODE_SHARDS jobs (node_platform linux), and only the files tools/node-macos-only.txt lists run
 *   on a Mac, in one job (node_platform mac). The shell entries are the same in both shapes (#6791).
 *
 * kosmos#9889: a second argument of exactly `skip` leaves out the macOS shell job, in either shape. The scope job passes
 *   it only for a pull request whose every changed file tools/ci-no-mac-shell.sh names (plan, list and data files that
 *   no macOS shell test reads). Anything else keeps the job.
 *
 * test.yml carries the `off` list again as a literal, and that literal is what every run that is not split uses: the
 * scope job asks this file only for the `on` shape or a shape without the macOS shell job, and writes nothing otherwise
 * or when it failed. tools.node-platform-10135.test.js pins that literal to matrix('off').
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

function matrix(split, macShell) {
  const shell = macShell === 'skip' ? SHELL.filter((x) => x.platform !== 'mac') : SHELL;
  if (split !== 'on') return [...nodeEntries(''), ...shell];
  return [...nodeEntries('linux'), { part: 'node', shard: '', node_shard: '1/1', node_platform: 'mac' }, ...shell];
}

module.exports = { matrix };

if (require.main === module) process.stdout.write(JSON.stringify(matrix(process.argv[2], process.argv[3])) + '\n');
