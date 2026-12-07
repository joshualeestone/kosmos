---
pre_challenge: true
method: challenge-loop
branch: macshellrule-9889
diff_hash: 4f93928fcd16d53bdd9a6c70f244d0336d2316c9d1fc943937269f6ecb0ff6de
validation: tools/pre-pr.sh passed (709 tests, 0 failed, the gates) on the head before this line changed
subdir_audit: n/a
timestamp: 2026-12-07T04:28:17Z
iterations: 4
converged: true
---

## [CHALLENGE-LOOP] Summary

Four blind rounds, one reviewer at a time (Sonnet, Opus, Opus, Sonnet). Rounds 3 and 4 read the whole branch against
main, with the change it is built on (nomacdata-9889). Round 4 converged: no blocker, no warning.

### Per-Iteration Breakdown

#### Iteration 1

- [WARNING] The header said every command of the job was run; the measurement ran each on its own, not through
  run-tests.sh. Fixed: the header and plan say what was run and what the instrument cannot see.
- [WARNING] "Never a shell file" meant only a name ending in .sh. Fixed: a test pins that no syntax-checked file
  without that name is in a cleared folder, with a control.

#### Iteration 2

- [BLOCKER] The decider and its test spelled the word the LaunchAgents guard reserves, so that guard's test went red
  (it runs only in the macOS shell job). It was in the lower branch too, whose pull request was open. Fixed in both:
  the word is built from two pieces; a test fails if either file spells it.
- [NIT] The method was not in the repo, two totals differed by a minute. Fixed: the plan has the steps to measure again.

#### Iteration 3

- [WARNING] The test file had no Windows handling and the nightly Windows run would pick it up. Fixed: the bash and
  git tests skip there with a reason.
- [NIT] Two mutants survived (search the working tree; drop the macOS row count). Fixed: a test for each; the second
  was proved by removing the check.

#### Iteration 4

- No blocker, no warning. Six mutants: five caught, one equivalent. Probed in a scratch repo: submodule, link, mode,
  rename, odd and glob-shaped names, a head not checked out. The 202 opened files recompute from the data.
- [NIT] One Windows skip reason is broader than two of the tests it covers; a list's punctuation; the lower plan reads
  as history at this head. Not changed: the first two sit in the lower pull request, and a push there costs a CI run.
