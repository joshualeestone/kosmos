---
pre_challenge: true
method: challenge-loop
branch: winsignpin-10233
diff_hash: d8f5b4f58c5ae8285ee67c4e4ad9d6e0a81ebbc431d07e212e65e6b70c8a7c0f
validation: passed
subdir_audit: passed
timestamp: 2026-12-06T18:35:47Z
iterations: 6
converged: true
---

## [CHALLENGE-LOOP] Summary

Card kosmos#10233: the Windows signing command accepts a pinned release's version commit.
Six blind rounds, one reviewer at a time; round 6 said the change converges, with one wording nit, fixed.

#### Iteration 1: 1 BLOCKER + others, fixed
- [BLOCKER] the changed-file list was trimmed, so a file named only with spaces was not seen. Also a mode change, a
  nested version key, and a parsed diff that obeyed the signer's git settings. The diff parsing was replaced by one raw
  tree record plus a comparison of the two blobs.

#### Iteration 2: 2 SHOULD, fixed
- a moved submodule pointer hidden by an ignore setting; blobs decoded as text made different invalid bytes read alike.
  Also closed: replace refs, a 64 MB read limit, no backslash in the version value.

#### Iteration 3: 1 BLOCKER + 2 SHOULD, fixed
- [BLOCKER] replace refs were off for the check but on for the archive that reads the commit's files. One environment
  for every git call. Grafts refused. The RELEASING.md sentence about the tag was untrue as written; corrected.

#### Iteration 4: no blocker; 3 SHOULD needing control of the signing Mac
- commit-graph cache switched off, GIT_CONFIG variables dropped. The archive still follows attributes: NOT fixed, and
  the comment now states the limit (no defence against someone who can write .git or the signer's environment).

#### Iteration 5: 1 SHOULD, fixed
- a carriage return was refused only at the end of the version line. Spaces and tabs only now.

#### Iteration 6: converges; 1 NIT (comment wording), fixed with a test row

#### Controls run by the author (each turned a test red)
- 29 mutants across four runs (logs winsignpin-10233-mutants{4,5,6,7}.log; 16, 4, 5, 4), each run with an unmutated
  control at rc=0. Two survived in the first run: one got a test and was killed in the second; the other was a
  redundant check, since removed. The last three runs had no survivor. The real 0.8.50 commit returns null by the version-commit arm.
- test file: 158 pass. yarn test:pre-pr: rc=0 at 12:34 CST on 98ee7552f7; the two commits after it change one comment,
  one test row and these plan files.

#### After CI (12-06): Windows shard 1 red on the fixture only (a file named one space cannot exist on a Windows disk).
The two fixture commits are built in the index now; test file 158 pass; no product change, so no new review round.
Second Windows red (13:25): git for Windows refuses that path in the index as well. Both commits are tree objects now
(mktree, commit-tree). Whether mktree accepts the name on Windows is NOT measured here; CI is the test.
