---
pre_challenge: true
method: challenge-loop
branch: builtunseen-11206
diff_hash: 4b456c701fff0583e0159375d4a946cd8c2f9a0ec2e82198393b9cd738d21028
validation: passed
subdir_audit: passed
timestamp: 2026-12-16T01:09:12Z
iterations: 5
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 5
**Converged:** Yes. Rounds 4 and 5 raised no BLOCKER and no WARNING.
**Fixed:** every WARNING of rounds 1 to 3 | **Accepted:** the NITs of rounds 4 and 5 | **Asked:** 0

### Validation

Wide run at beb2628f1e, 1182 test files: 15050 tests, 14852 passed, 193 skipped, 5 failed; the iPhone task page runner also failed. None was a product fault: three older tests pinned words or source this branch changes (four failures), and a new iPhone test did not compile (the fifth, and the runner). Fixed in 2f0a068474, which changes test files only. Re-run there: the three older files and engine/builtunseen-11206.test.js 63/63, ios.board-parity-7084.test.js 25/25, run-taskpage.sh 1361/1361. The whole wide run was not repeated after that commit.

Planted faults: 33 tried across the rounds, 32 caught at first; the other was a missing test, added, and it is caught now.

Not tested: the minute timer in server.js itself, and its Prompter gate. They are copies of the hold-stale timer's lines.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
- [WARNING] an agent marked under its key was missed, or asked to review its own work --> FIXED (704c32cc5e)
- [WARNING] a line whose mark could not be saved was sent again when the list changed --> FIXED (704c32cc5e)
- [WARNING] agents of a test project got the line --> FIXED (704c32cc5e)
- [NIT] "other agents are on it" said when nobody was --> FIXED (704c32cc5e)
- [NIT] work closed as delivered could become never run --> FIXED (704c32cc5e)
- [NIT] the task tree rebuilt for every task --> FIXED (704c32cc5e)
- [NIT] missing tests --> FIXED (704c32cc5e), but for the timer

#### Iteration 2
**Reviewer model:** sonnet
- [WARNING] the list command did not show a reviewer's task --> FIXED (b8edba011d, and again in round 3)
- [NIT] closing as delivered twice was an error --> FIXED (b8edba011d)
- [NIT] a built subtask was no evidence --> FIXED (b8edba011d)

#### Iteration 3
**Reviewer model:** opus
- [WARNING] a second mark might never be told on a board that did not restart --> FIXED (beb2628f1e)
- [WARNING] the reviewer's list command still left its task out --> FIXED (beb2628f1e)
- [WARNING] replaced, then --not-run, recorded delivered work as never run --> FIXED (beb2628f1e)
- [WARNING] a second replacement did the same --> FIXED (beb2628f1e)
- [NIT] a whitespace-only line --> FIXED (beb2628f1e)

#### Iteration 4
**Reviewer model:** sonnet
- [NIT] the try count restarts if the oldest task leaves the list between tries --> ACCEPTED: bounded by the number of tasks
- [NIT] the Set of sent lines only grows --> ACCEPTED: one short entry per line sent
- [NIT] two reasons passed straight to tasks.close drop one --> ACCEPTED: the server and both commands refuse it first

#### Iteration 5
**Reviewer model:** sonnet
Scope: 2f0a068474 only, the test edits after the wide run.
- [NIT] the plain list's bare built tag, for a task the person has seen, is not pinned in full through the command --> ACCEPTED: the engine test and a "not seen" check on the command cover it
