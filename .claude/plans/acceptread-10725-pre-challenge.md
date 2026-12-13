---
pre_challenge: true
method: challenge-loop
branch: acceptread-10725
diff_hash: dbabb56b15c2d5db9c3b21c51af331e219d55d72b85cde072f744eb06961fe6a
validation: "cli.task-check-8464 13/13, engine/acceptread-10725 7/7, builtmark-9176 8/8, web.acceptbuild-10704 5/5, web.donewhen-replaced-9803 4/4; 35 repo-wide lints pass. Controls: product files at origin/main fail every new test; each CLI alone at main fails the count test; the review-2 line removed fails exactly its test."
subdir_audit: "engine (tasklist, tasks, projects), install/kosmos, tools/windows/kosmos-cli.js, cli.task-check-8464.test.js"
timestamp: 2026-12-13T22:44:34Z
iterations: 2
converged: true
---

# Challenge loop: acceptread-10725 (kosmos#10725 part 1)

## Iteration 1 (Opus, blind)
[BLOCKER] A task title could forge the new holder mark: its first wording ("build accepted") used no markwords word, so a title copying it printed unquoted. **Fixed:** the mark starts with "built"; a test pins that the printed mark uses a mark word and that a copying title is quoted.
[WARNING] "do not build it again" could reach a holder of a part added after the accept, or a reopened task. **Fixed:** the words are gone (the mark says only that the person accepted the last build and the runs go on); a close deletes the repeat rule, so a reopened task cannot show it.
[WARNING] No test ran a real accept into the holder's block. **Fixed:** an engine round-trip test (acceptBuilt, then the stored task), with the built mark before it as control.
[NIT] Inline require in accepted(). Kept, as held() beside it does the same work.

## Iteration 2 (Sonnet, blind)
[BLOCKER] none.
[WARNING] An old accept could revive under a repeat rule set again later (close or rule removal deletes repeat, not the stamp). **Fixed:** the holder reads an accept only when the current rule was set before it (repeatSetAt); test with control, and the fix's line removed fails exactly that test.
[WARNING] Another withoutBuilt caller might leave an old accept. Checked: tasks.js 2037 is the close path (after), where repeat goes too. No change.
[NIT] The rule exists in four copies (engine, tasklist, two CLIs). Kept: the CLIs inline it as they inline the replaced-file rule, so an older engine beside a newer CLI cannot break the list; tasklist is compared with the engine by test, the CLIs by the shared fixture.

## Weakest premise
A rule edited after the accept (repeatSetAt moves) hides the accepted mark from then on, so the holder reads the task as plain repeating work. That fails toward the old behaviour (no mark), never toward a false instruction.

## After the PR opened
CI: cli.task-listmarks-render-9203 (a lint not in my local list) wanted a fixture setting buildAcceptedAt, which both list printers now read. Added one; main's copy of that test fails on this branch, the new one passes.
