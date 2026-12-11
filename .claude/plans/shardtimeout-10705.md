# kosmos#10705: tools.shell-shard-4317 can hang a full suite (spawnSync with no timeout)

## What happened
2026-12-10 18:10 to 18:28 CST, in a pre-pr validation on this Mac: the #9526 test's `node tools/node-shard.js 3 3`
child sat idle (0% CPU, stdin still open) for 18 minutes. The runner's `--test-timeout=600000` cannot end it: a
spawnSync blocks the event loop, so the timer never runs. The run held the machine's queued turn for everyone behind it.

## The change (one file: tools.shell-shard-4317.test.js)
- `spawnBounded(cmd, args, opts)`: spawnSync with `timeout: SPAWN_MS` (60 s) unless a call passes its own; a child that
  outlives it fails the test at once with "<cmd> <args> did not finish within Ns and was stopped (kosmos#10705)".
- Every spawn in the file goes through it (the shell-shard CLI calls, the node-shard runs, the run-tests.sh shard
  block, the 70% warning script, the two run-tests.sh tests, which keep their own 30 s and 120 s). The ruby parse
  (execFileSync) gets the same bound; a timeout there reads as "ruby cannot parse test.yml", which skips off CI and
  fails on CI, as any ruby problem does.
- The failure message keeps the child's last 400 characters of stderr (what it printed before it hung) and shortens
  each argument to its first line.
- A guard test: child_process is required only by the two imports at the top, `cp` is used only inside spawnBounded,
  the ruby parse is bounded, and the bound acts (a 5 s child under a 0.3 s bound fails with the message and its
  stderr; a child that exits returns its status). Each arm proven by mutation: a raw cp.spawnSync put back, the old
  destructured `{ spawnSync }` import put back, a stray cp.execSync, the ETIMEDOUT branch disabled, the stderr dropped.

## Decisions
- 60 s per child: each one takes well under a second (the #9526 test alone runs in about 1 s); 60 s leaves room
  for a loaded machine and still frees the queue 17 minutes sooner than the hang did.
- Scope is this file, as the card asks. Other test files call spawnSync without a timeout; a repo-wide guard is a
  bigger change and would need its own card.

- The bound holds when a grandchild keeps the output pipes open (measured: `bash -c 'sleep 4 & wait'`,
  `bash -c '(sleep 4 >&2) & wait'` and `bash -c 'sleep 4'` under a 0.3 s bound each return ETIMEDOUT in about 300 ms),
  so the shell-wrapped calls are covered, not only direct node children. A grandchild can outlive the test.

## Weakest premise
The cause of the idle child is not proven (stdin looked open, suggesting the input never reached EOF). This change
bounds the cost of any such hang; it does not explain it. If it recurs, the new failure message names the call.

## Not done
- Why node-shard.js waited.
- Other files' unbounded spawnSync calls.
