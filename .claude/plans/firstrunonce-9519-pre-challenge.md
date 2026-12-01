---
pre_challenge: true
method: challenge-loop
branch: firstrunonce-9519
diff_hash: 7e2158202b56952ff67d1562d7097e4046c4c5f9a787448e3fc34a4ce5e44737
validation: passed
subdir_audit: passed
timestamp: 2026-12-01T05:51:45Z
iterations: 3
converged: true
---

# Pre-challenge: firstrunonce-9519 (kosmos#9519)

#### Iteration 1 and 2 (earlier, recorded in the plan and in commits 17e4ed1e3d and 0a5ee29f82)

The page now says when first run has been acted on (FIRST_RUN_ASKED), and pastFirstRun waits for it instead of a fixed look.

#### Iteration 3 (final round, blind, the four late commits and the whole branch after the rebase on main)

No bugs. Checked:
- FIRST_RUN_ASKED is set in firstRunBoot's finally block on every path (error, non-OK, non-object body, connect pick, already done), after frOpen and with revealBoot.
- the per-computer choice screen needs the app bridge and ?mode=; no converted check loads that way.
- the flag is a top-level var in a classic script, so the helper's typeof test reads it.
- every file:// check's stubbed fetch answers every address; render-projects-roadmap has none, its fetch fails and the flag is still set.
- every pastFirstRun call follows a finished goto or reload and every route install, chart-picture's control route included.
- nothing lost in the rebase: both checks #9533 brought are converted; no double require; the branch contains origin/main.
- the refusing test is not vacuous: its control shows both patterns match; LEGACY is checked both ways and sorted.

[WARNING] render-update-toast had no recorded run after its last change. The plan did record 3 of 3 late and 1 of 1 plain; RUN AGAIN on the rebased head (with #9501's text size in): plain TOAST DRIVE OK, late-ask TOAST DRIVE OK (LATE-ASKS 11).
[WARNING] the plan's counts were stale. TAKEN: 34 checks after the rebase, recorded.
[NIT] the #boot-cover hidden wait in render-update-toast adds nothing beyond the flag. LEFT: harmless, and says what the check needs.
[NIT] a near miss after a 10 s Escape timeout in lib-past-firstrun. LEFT: only on an already-failing path.

Also after the rebase: render-chart-picture-9498 converted; tools.browser-checks-firstrun-9519.test.js red before, green after; the check all good, 45 passed.
Converged at iteration 3.

Validation: tools/pre-pr.sh PASSED at 23:51 CST on 7fb2178707 (522 test files and the gates, 4235 tests, 0 failed); the one commit after it is the plan file.
