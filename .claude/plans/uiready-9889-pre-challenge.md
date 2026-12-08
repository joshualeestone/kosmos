---
pre_challenge: true
method: challenge-loop
branch: uiready-9889
diff_hash: 903a6da7acb46b9517b77671c1c9625b2ec3240a266fb131950505a19a245392
validation: passed (the four workflow tests: uilabel 65, uiready 51, treeskip 72, route 19, all ok; pre-pr passed on the first commit of the label half, 64 test files and the gates; 60 mutants of the label half, each red, bar one unbounded loop that hangs and is said in the plan. The full suite was not run locally: two workflow files, two shell tests and one package.json line, and CI runs the rest)
subdir_audit: passed
timestamp: 2026-12-08T14:54:52Z
iterations: 15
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

**The label half (PigeonPete, on top of the four iterations above):** putting ui-ready on starts the UI jobs on the head with no push. Seven more blind rounds, one reviewer at a time, Sonnet and Opus alternating, each on the whole change after 7bfa7f59d6.

#### Iteration 5
- [WARNING] Before route has ended the UI build is listed queued whether or not it will run; "queued" was read as "the UI jobs are there". Fixed: nothing is read from the UI build until route has ended.
- [WARNING] A run started again joins ios.yml's group and could cancel a newer push's run. Fixed: the head is asked before the stop and again before the start.
- [WARNING] The concurrency group sat on the workflow, where any label could push a waiting ui-ready run out. Fixed: the group is on the job.
- [NIT] A helper shadowed a shell builtin; the messages did not cover a label already on. Fixed.

#### Iteration 6
- [WARNING] Just after route ends the UI build may still be listed queued. Fixed: it is asked about again before "queued" is believed.
- [WARNING] The arm for a run id that is not a number did not reach that guard. Fixed; the mutant that deletes the guard is red.
- [NIT] "started" promised more than the job knew; a head's run not listed yet was an instant red. Fixed.

#### Iteration 7
- [WARNING] The settle reads shared the wait's count, so a route ending on the last allowed read skipped them. Fixed: a loop and a count of their own, with an arm.
- [NIT] The summary file was not cleared between arms. Fixed.

#### Iteration 8
- [WARNING] A run started again hours later could go all green yet read no key, and then wrote nothing over the head's red "UI NOT TESTED": only a push could clear it. Fixed in the record step: a green whose words are no key.
- [NIT] A closed pull request could be started; a finished run listing a job still going was believed. Fixed.

#### Iteration 9
- [WARNING] A run started again keeps the workflow file it began with, so it can skip the UI jobs again while the label job said "started". Fixed: the job looks after the start; skipped again is red and says to push.
- [WARNING] The settle wait was only a time bound. Fixed: route's own notice is read from its job's annotations.
- [NIT] A stopped attempt's red stayed on an all-green head with no key. Fixed.

#### Iteration 10
- [WARNING] After the start, one read of a queued UI build with no notice ended green as "taken". Fixed: a job that has not begun is never called taken.
- [NIT] An older attempt's jobs could be read as the new one's; a stopped re-run told the builder to push; the label read was bound to case. Fixed.

#### Iteration 11
- No blocker, no warning. CONVERGED.
- [NIT] GitHub slow past 30 seconds AND the notice unreadable reads "nothing to start (queued)"; the red status stays on the head. Accepted.
- [NIT] A pull request opened with the label on can get a red "no ios run yet" if its run is not listed in 30 seconds. Accepted.
- [STRENGTH] Every loop bounded; every failed read ends red or with no verdict, never with a start; no path records a key for a head whose UI jobs did not run.

### Final Ledger
- [BLOCKER] none in any round.
- [WARNING] ten across iterations 5 to 10, all fixed, each with a test arm and a mutant that goes red.
- [NIT] accepted and written in the plan: two pull requests on one head share the newest run; two ui-ready events seconds apart can leave the second red; one failed jobs read is a red job.
- [STRENGTH] NOT measured, and said so in the plan: that the job's token may start another workflow's run again, and that route's notice is readable from its job's annotations. The whole-path test on a real pull request is owed before the variable goes on.


### After the promote: rebased onto main (2026-12-07 22:40 CST)

22 commits replayed onto main, no merge commit. One conflict, twice, in `package.json`: the one-line
`test:shell` list, where main added five parts and this branch adds two. Resolved by rule: main's line with
this branch's two parts appended (`bash tools/test-ci-ios-uiready-9889.sh`, `bash tools/test-ci-ios-uilabel-9889.sh`).
Measured: with `package.json` set aside, the branch's diff against its base has the same sha256 before and
after the rebase; main did not change either iPhone workflow file in between; the three shell tests pass.

Review of the resolution (Sonnet 5.5, blind, one round): no blocker or warning. It measured the same five
things independently: the non-package diff is identical before and after, the `test:shell` value is main's
plus exactly the two parts, main moved none of the files the two tests read, no duplicate part, no merge commit.

#### Iteration 13 (sonnet, the one commit after the rebase)
- CI's shell job was red: the new workflow file lacked the top-level install-ping address every workflow carries (#6742). Added; all 14 workflow guards run, none red.
- CONVERGED: no blocker or warning. [NIT] a blank line after the block, as ios.yml has. Accepted.

### Rebased onto main again, one conflict resolved by hand (2026-12-08 06:43 CST)

The head a34d03d6d5 went all green (24 checks) and could not merge: main had added an entry to package.json's one long
`test:shell` line, which two commits of this branch each end with an entry of their own. Resolved by a script at
each of the two stops: main's line, plus the branch's entry after the neighbour the branch had put it after.
Measured: outside package.json the branch's diff against main has the same hash before and after; the line is main's
351 entries in main's order plus exactly `bash tools/test-ci-ios-uiready-9889.sh` and
`bash tools/test-ci-ios-uilabel-9889.sh`; every other key of package.json equals main's. Both of those tests pass
on the rebased head.

#### Iteration 14 (sonnet, blind, the rebase and its one hand resolution)
No issues found. Measured by the reviewer: the diff outside package.json is identical before and after (same hash);
package.json parses, its list is main's in main's order plus the two entries, none twice, every other key equal to
main's; no conflict marker in any changed file; the 26 commits match the 26 before, subject by subject and patch id
by patch id outside package.json; both named test files exist and are executable; no test pins the list's count,
order or last entry.
- [STRENGTH] the resolution adds nothing but the branch's own two entries to main's line.

### Iteration 15 (sonnet, blind, the second rebase's hand resolution, 2026-12-08 08:54 CST)

Main moved the `test:shell` line of package.json again after head 81bafb0d79 was green, and the pool's probe could not
rebase it. Rebased onto main 1ce51fc0d9; package.json stopped twice and was resolved by the same script as iteration 14.

- [STRENGTH] package.json differs from main by one line: `test:shell` is main's 352 entries, same order, no duplicate, plus this branch's two. Every other key is identical to main's.
- [STRENGTH] The JSON parses and every `bash tools/*.sh` entry names a file that exists at HEAD.
- [STRENGTH] Outside package.json and this proof, the branch's diff hashes the same before and after the rebase.
- [STRENGTH] No file under ios/ changes; ios.yml and ios-ui-label.yml are the same blobs as on 81bafb0d79; no merge commit.
- [NIT] The reviewer did not read this proof file (out of its scope).

No blocker or warning. Both of the branch's shell tests pass on the rebased head.
