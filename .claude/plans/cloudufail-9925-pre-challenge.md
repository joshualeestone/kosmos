---
pre_challenge: true
method: challenge-loop
branch: cloudufail-9925
diff_hash: 89a339f1f6d01026ca5bb2419e44c87e1bee273692e3ecf4a58aec9cf74592cf
validation: passed
subdir_audit: passed
timestamp: 2026-12-04T23:41:20Z
iterations: 6
converged: true
---

## [CHALLENGE-LOOP] Summary

Card kosmos#9925. Six blind rounds, each over the whole branch against origin/main; round 6 found no blocker or should-fix: converged. Full rounds on the card (comments 7423335130, 7423927968).

The branch: a Cloud board tells its owner the last update did not finish (web/index.html, the update slot), and engine/update.js lastAttemptView replaces a record read from install.status (or a press that failed with its own status) when the file holds a different start, so a nightly that stops with 96 or 97 shows the new night.

Validation: rebased onto origin/main 17:30 CST (99 commits, web/index.html among them). Related files after the rebase: 276 tests, 271 pass, 0 fail, 5 platform skips; render-cloud-update-failed-9925.js 32 of 32. Pre-PR selection on 5adf8e1eeb (code identical to 51721fb4c2 plus the plan file): 5376 tests, 5340 pass, 0 fail, 36 platform skips, EXIT=0 (log scratch-9884/prepr-9925-5adf8e1eeb.log).

#### Iteration 1: a BLOCKER (a separate :empty rule turned web.cert-notice-6613 red) and five fixes (no version in the headline, press-Update only with a button, an older abort marker no longer hides a failure, placement, a wiring pin). Fixed in 8cc97ff77e.
#### Iteration 2: the check never saw the note CLEAR; and a board kept its first finished record for life. Both fixed, with tests.
#### Iterations 3 and 4: start-stamp comparison replaced a press under way. Now only tagged records are replaced; no stamps compared.
#### Iteration 5: a press that failed with its own status is tagged in the exit listener.
#### Iteration 6: no blocker or should-fix. Nits left with reasons on the card.

Every engine change has a test red on the commit before it (engine/update-statusreread-9925.test.js, 7 tests).
