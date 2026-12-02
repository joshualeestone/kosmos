# nodeshard-9526: the node part of the suite in three CI jobs (kosmos#9526)

**Problem.** `suite (node)` is one job: cut at 45 min on a hosted Mac (twice on 2026-11-30), and red on timing on the old
mini, which is out of memory (#9494). Every merge waits on it.

**Change.** `KOSMOS_NODE_SHARD=i/n` with `KOSMOS_TEST_PART=node` runs shard i of n of the files run-tests.sh globs, chosen
by tools/node-shard.js (shell-shard.js's rule: sha256 of the path mod n). test.yml runs NODE_SHARDS (3) of them.
tools.shell-shard-4317.test.js proves on the real list that every file is in exactly one, pins the matrix to NODE_SHARDS,
and runs the refusals. release.sh refuses the variable as it does the shell one. Routing (KOSMOS_CI_RUNNER) is unchanged.

**Rejected.** node's own --test-shard (by index: one new file moves every later file, and the runner's chunked Windows
call would shard each chunk). Two shards (about 30 min each at the 70% warning). A longer timeout (a hang then holds a
Mac longer, and the wait stays). Skipping main's run when its tree was already tested: true for 15 of 55 merges, and main
pushes are about a fifth of runs, so it saves about 5%.

**Weakest premise.** That hosted Macs have the slots: a run holds four (three node, one shell) of about five.
