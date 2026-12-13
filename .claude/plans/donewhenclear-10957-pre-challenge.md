---
pre_challenge: true
method: challenge-loop
branch: donewhenclear-10957
diff_hash: 2539a01334ea351cdc0c14bb71b0cd9a5f4d92c8794f52f44ff69dab373458f2
validation: focused (engine/donewhen-clear-10957.test.js 8/8, 49 related files 769/769, run-taskpage.sh 1267/1267, 6 mutants caught); tools/pre-pr.sh 697 files red only on the browser-check gate and tools.shell-shard-4317 (which runs that gate), both closed by the Browser-check trailer; CI runs the whole suite
subdir_audit: not run (no CLAUDE.md in the diff)
timestamp: 2026-12-13T09:54:34Z
iterations: 3
converged: true
---

## [CHALLENGE-LOOP] Summary

Branch donewhenclear-10957 at 21c622f150, the kosmos#10957 follow-up: done-when --clear names the checks it took off.
Three blind rounds (Opus, Sonnet, Opus), each given only the diff, the card and the plan.

#### Iteration 1 (Opus)
One MINOR and two NITs. The MINOR and one NIT were fixed (two tests, a whole-sentence assertion). The other NIT, a gap already on main, was decided in the plan.
#### Iteration 2 (Sonnet)
One MINOR and two NITs, fixed (shared phrase fixtures; the plan's wording).
#### Iteration 3 (Opus)
One NIT, fixed (a comment). [BLOCKER] count over all rounds: 0. No issues found that need a fix before merge.

### Final Ledger

| Round | Severity | Finding | Fixed by |
|---|---|---|---|
| 1 Opus | MINOR | no test for a clear by the person, or an agent's refused clear | two tests |
| 1 | NIT | the agent words test checked only the quoted part | whole sentence |
| 1 | NIT | Mac line keeps JSON control escapes as text (also on main) | decided, plan |
| 2 Sonnet | MINOR | shared phrase fixtures had no cleared row with a list | three rows |
| 2 | NIT | plan's CLI test count loose | reworded |
| 3 Opus | NIT | server report comment named only a replacing list | comment |
