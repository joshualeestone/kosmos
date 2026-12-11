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
- A guard test, reading this file's own lines: `child_process` is named only by the two imports at the top, the
  module is used only on spawnBounded's call line, the ruby parse's options line carries the bound, and the bound acts
  (a bash child writes, then sleeps past a 3 s bound: the test fails with the message and that stderr; a child that
  exits returns its status). Each arm proven by mutation: a raw cp.spawnSync, `const { spawnSync: x } = cp`,
  `cp['spawnSync']`, `require('child_process')`, a double-quoted require, the ruby bound removed, the stderr dropped,
  the ETIMEDOUT branch disabled. It reads text, so a way in that never names the module or `cp` (eval, a helper in
  another file) is out of its reach.
- A caller's `timeout: 0` or `undefined` cannot turn the bound off: the helper sets it after the caller's options.
- The bound holds when a grandchild keeps the output pipes open (measured: `bash -c 'sleep 4 & wait'`,
  `bash -c '(sleep 4 >&2) & wait'` and `bash -c 'sleep 4'` under a 0.3 s bound each return ETIMEDOUT in about 300 ms),
  so the shell-wrapped calls are covered, not only direct node children. A grandchild can outlive the test.

## Weakest premise
The cause of the idle child is not proven (stdin looked open, suggesting the input never reached EOF). This change
bounds the cost of any such hang; it does not explain it. If it recurs, the new failure message names the call.

## Not done
- Why node-shard.js waited.
- Other files' unbounded spawnSync calls.
