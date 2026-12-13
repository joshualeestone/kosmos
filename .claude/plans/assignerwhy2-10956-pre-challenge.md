---
pre_challenge: true
method: challenge-loop
branch: assignerwhy2-10956
diff_hash: c0e9725eebfcba8121bb57486951ac816bd3251982968dc52fc4f87ae46597fa
validation: focused (engine/assignerwhy-10956.test.js 4/4, 15 related files 200/200, 5 mutants caught); tools/pre-pr.sh 618 files red only on the browser-check gate and tools.shell-shard-4317 (which runs that gate), both closed by the Browser-check trailer; CI runs the whole suite
subdir_audit: not run (no CLAUDE.md in the diff)
timestamp: 2026-12-13T06:52:59Z
iterations: 5
converged: true
---

## [CHALLENGE-LOOP] Summary

Branch assignerwhy2-10956 at 90fd370975, kosmos#10956 (follow-ups from the #10949 review of the Assigner's pick reason).
Five blind rounds, alternating Opus and Sonnet, each with no context but the diff, the card and the plan.

#### Iteration 1 (Opus)
One MINOR, two NITs, all fixed. Both count claims checked and found to hold.
#### Iteration 2 (Sonnet)
Three MINORs and a NIT, all fixed.
#### Iteration 3 (Opus)
One MINOR and two NITs: fixed, one stated as a known gap in the test.
#### Iteration 4 (Sonnet)
Two MINORs and a NIT, all fixed.
#### Iteration 5 (Opus)
Two NITs, both applied. [BLOCKER] count over all rounds: 0. No issues found that need a fix before merge.

### Final Ledger

| Round | Severity | Finding | Fixed by |
|---|---|---|---|
| 1 Opus | MINOR | the made-literal guard matched one spelling only | a reader for every via 'assigner' object, brace-balanced |
| 1 | NIT | kept-* words could read "from null" for a non-string from | they test the resolved name; test |
| 1 | NIT | whoMayGet read Date.now(), pick the step's clock | whoMayGet takes now from whyPicked |
| 1 | (checked) | asked-to-draft and hour-wide cap claims | both hold |
| 2 Sonnet | MINOR | the clock comment overstated (willMove reads its own) | comment narrowed |
| 2 | MINOR | the brace reader ignored comments | comments blanked first; limits stated |
| 2 | MINOR | the guard saw only server.js and engine/ | every tracked non-test .js; holder list pinned |
| 2 | NIT | the page copy only string-checked | run through test-support/page |
| 3 Opus | MINOR | a '/*' in a string could hide a give while ">= 3" passed | exact count per file and in all |
| 3 | NIT | why matched inside a string value | why only as a key |
| 3 | NIT | a comment right after a quote is not blanked | stated as a known gap |
| 4 Sonnet | MINOR | the cap test assumed a cap of 1 | fills the log to MAX_PER_AGENT_PER_HOUR |
| 4 | MINOR | guard messages did not say what to update | they say to check, then update |
| 4 | NIT | git ls-files threw with no hint | fails with "needs a git checkout" |
| 5 Opus | NIT | plan item 3 said server.js only | plan reworded |
| 5 | NIT | toAssign half of couldStill redundant at cap 1 | kept for a higher cap, comment says so |
