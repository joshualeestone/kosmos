# placeholder-0880 (kosmos#11964)

## Why
The 0.8.80 cut served on staging and then exited 1 at step 9e, the outside audit of the served artifact: a comment in
engine/handoffscan.js (shipped since 0.8.79) spelled a placeholder as one token that the audit's sk-ant- pattern counts.
No key was involved.

## What
1. The comment describes the placeholder in words; no code change.
2. engine/shippedcreds-11964.test.js reads the audit's PAT from tools/kosmos-artifact-check.sh (not a copy) and runs it
   over the files that ship (see the test's own list), with a control that the pattern fires,
   so such a string reds a PR, not a cut. Mutation control: with the old comment back, the test fails.

## Not done, decided
- No re-cut of 0.8.80: prod 0.8.79 already carries the same comment; a bump costs a full cut for a comment.
- The shipped-file list follows tools/build-kosmos-bundle.sh by hand (round 2: package.json, bin/, every text file in
  web/, the two install/ files, the service key set, and the whole What's New pool as a superset of the release
  notes), with named entries asserted. It is not parsed from the build, so a new copy line there is not covered until
  this list learns it; round 4: a test now reds when a cp line of the build names a repo path the list does not sweep (round 5: every source on the line; loop and sourced-lib copies are not read), and every
  alternative of the pattern has a JS sample. Weakest premise: the list is still hand-kept, now with a check.
- Listed in tools/pre-pr-guards.txt, since it sweeps the repo and requires no module a branch would touch.
