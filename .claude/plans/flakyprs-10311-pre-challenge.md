---
pre_challenge: true
method: challenge-loop
branch: flakyprs-10311
diff_hash: 2c4b6fd165e1152fb44b689fd7111907178ad67853511f61f5129139726ec433
validation: passed (tools/test-ui-flaky-count-10311.sh 11 of 11 on /bin/bash 3.2; ios.ui-sample-shard-9582 and the tree guards 34 of 34; the shell suite's list checks green; the script run live against the repo in all three modes. No bash 5 on this Mac: CI runs it. The full suite was not run locally: one script, one shell test, one package.json entry)
subdir_audit: passed
timestamp: 2026-12-07T04:18:48Z
iterations: 2
converged: true
---

## [CHALLENGE-LOOP] Summary

kosmos#10311: the iPhone flake counter reads pull request runs. Two blind rounds (opus, sonnet), each on the whole branch.

#### Iteration 1
- No blocker, major or minor. Nine mutations tried, nine caught. The script ran correctly live.
- [NIT] The summary's "the rest had no log" was loose. Fixed (wording).
- [NIT] "main, as before" overstated: it now reads finished runs only. Fixed (comment).
- [NIT] The plan's usage line lacked the third word. Fixed.
- [NIT] The NOTE pattern counts lines, not runs. Older behaviour, left.

#### Iteration 2
- No defects found. Ship: yes.
- Checked and found sound: a failed run list ends 1 with a message; a failed per-run jobs call is counted on its own line; every other run lands in exactly one bucket.
- Checked and found sound: the gh calls inside the loop do not eat the run list (15 asked, 15 read live).
- The test's stub applies --branch, --event, --status and --limit for real and runs the script's own filters through jq.
- Accepted, said in the pull request: only a run's latest attempt is read; one branch pushed many times reads as one branch.
