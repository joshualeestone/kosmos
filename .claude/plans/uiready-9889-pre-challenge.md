---
pre_challenge: true
method: challenge-loop
branch: uiready-9889
diff_hash: 5826cf0880759b662051c2551a90e8e22a19df10c995b6fd2f42842c314f34f5
validation: passed (the three workflow tests: uiready 31, treeskip 72, route 19, all ok; test-ios-logic-onone-9213 and ios.hopgame-9091 green; the tree guards 28 of 28; the shell suite's list checks green. The full suite was not run locally: the change is one workflow file, two shell tests and one package.json line, and CI runs the rest)
subdir_audit: passed
timestamp: 2026-12-07T04:08:54Z
iterations: 4
converged: true
---

## [CHALLENGE-LOOP] Summary

kosmos#9889 fix 5, the middle form, shipped off. Three blind rounds (opus, sonnet, opus), each on the whole branch.

#### Iteration 1
- [MAJOR] "First run" counted a run the next push had cancelled, so open-then-push lost the early UI test. Fixed: only a run that finished green or red counts.
- [MAJOR] A head pushed without the label stays PENDING and outside merge watchers wait on it. Not in this change: recorded as a precondition for switching on.
- [MINOR] A pull request closed and opened again lost its green record. Fixed: a head keeps its own green record of the same key.
- [MINOR] The test did not pin the address the count asks. Fixed.
- [NIT] A fork with the same branch name could be counted. Accepted.

#### Iteration 2
- No blocker, no major. 24 mutations, 21 caught; the 3 not caught change no behaviour.
- [NIT] The page size was unpinned. Fixed.
- [MINOR] After a red first verdict the fixing push needs the label. By design; now said in the workflow comment.
- [MINOR] A pending written over a red record on the same head. Accepted: main tests either way.

#### Iteration 3
- No blocker, no major. Ship: yes.
- [MINOR] A comment above the record job still said success or failure only. Fixed (comment only).
- [NIT] The keep case's comment was narrower than the code. Fixed (comment only).

#### Iteration 4
- After round 3 the skipped head's status changed from pending to a red with its own words (Splinter's reader question: 156 watcher scripts wait on a pending status; all read a red as not mergeable). Whole branch read again (sonnet).
- No blocker, major, minor or nit. Three mutations of the new status tried on a scratch copy, three caught. Ship: yes.
