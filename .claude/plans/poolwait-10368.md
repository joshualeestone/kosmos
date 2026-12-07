# poolwait-10368: a whole local suite refuses while the merge pool has heads waiting (kosmos#10368)

Plan (April). Building ask 1, because ask 2 would not have helped either time (nobody was queued ahead; the probe waited behind a HOLDER).

**The call:** a whole-suite run on this Mac (`tools/run-tests.sh` with no `--only` and no part, which is also what `yarn test` and the validation helper's `VALIDATION_LOG_FULL=1` run) refuses while the merge pool has heads waiting. It checks at its start and again right after its queue wait ends (either wait path), so a suite already waiting when the pool fills steps aside instead of holding the machine for 50 minutes. The refusal names the pool, the head count, `yarn test:pre-pr` / `--only` as what to run instead, and that CI runs the whole suite on every pull request.

**How the pool says it is waiting:** one marker file the pool writes, `<marker dir>/merge-pool-waiting` (the same dir as the suite waiters, `~/.cache/kosmos-run-markers`): line 1 the epoch it was written, line 2 the pool process's pid, line 3 the number of heads waiting. A suite treats it as live only when the pid is alive and the write is at most 300 seconds old (five of the writer's 60 s rewrites), so a pool that died or stopped never blocks anyone. The writer is the merge pool's own tooling, outside this repo (Baron's; live since 09:40, rewritten every 60 s, deleted when the pool ends).

**Not refused:** the genuine main canary (#5272: absolute path, HEAD on origin/main; a run that only names itself canary is asked), `--only`, a CI part or shard, a run with no marker present, a release cut's own suite (it holds a claim labelled release, KOSMOS_RELEASE_CUT_PID names a live tools/release.sh, or tools/release.sh is an ancestor, so a cut whose claim did not land is not aborted), and anyone who sets `KOSMOS_FULL_SUITE_DESPITE_POOL=1` (it says so on stderr). An ordinary queued-heavy turn holds a claim too and IS asked.

**How a cut is recognised** (review round 3): tools/release.sh exports `KOSMOS_RELEASE_CUT_PID=$$` to everything it starts, and that pid counts while its process still runs tools/release.sh, so a recycled pid or a child that outlived its cut does not. This is decided where the cut starts, instead of guessed from ps text, which three review rounds each found a new gap in. The command-line reading below stays only as the fallback for a cut whose release.sh predates the export.

**How a cut is recognised by its command line** (review rounds 1 and 2): the command runs tools/release.sh as its script, directly or through bash/sh/zsh/dash after their options, optionally behind caffeinate, nice, nohup, time, env or taskpolicy. Every documented launch is `bash tools/release.sh` or `/bin/bash tools/release.sh` (an inline `VAR=x` prefix is not in ps). Weakest premise: a wrapper outside that list is missed, and then only the claim label can say it is a cut.

**Rejected:** reading Baron's pool.spec directly (a repo tool depending on one agent's private folder); refusing every local full suite always (the canary and a real need would have no way through); a probe class (ask 2: it changes the order among waiters, and both stalls had no waiter ahead).

**Weakest premise:** that no gate needs a whole local suite (Splinter 09:31 says none found). If one does, the override is its way through, and the refusal says so.

**Would change my mind:** Baron preferring a different signal, or a named gate that needs the whole suite.

## Built

- tools/lib/pool-wait.sh: reads <marker dir>/merge-pool-waiting (epoch, pid, heads); live only while the pid is alive, the write is at most 300 s old (follow-up slice; was 900) and the count is above 0; refuses with what to run instead; KOSMOS_FULL_SUITE_DESPITE_POOL=1 overrides; a release cut's claim is never refused; a queued-heavy turn's claim is.
- tools/run-tests.sh: asks at its start and again right after either wait, for whole suites only (kosmos_pool_wait_applies: not --only, CI parts, the genuine canary, or suites inside tests); exits 2 on refusal; fail-open if the lib does not load.
- tools.pool-wait-10368.test.js: each refusal case with its control, the claim labels through the real cut-guard.sh, which runs are asked, and the wiring in run-tests.sh.
- package.json test:shell: bash -n tools/lib/pool-wait.sh.
- CI jobs (GITHUB_ACTIONS=true) are never asked. Known residual: the genuine canary is still a whole suite that goes first in the queue.
- CLAUDE.md Test section names the refusal and the override.
