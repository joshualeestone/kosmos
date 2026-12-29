# placeholder-0880 (kosmos#11964)

## Why
The 0.8.80 cut served on staging and then exited 1 at step 9e, the outside audit of the served artifact: a comment in
engine/handoffscan.js (shipped since 0.8.79) spelled a placeholder as one token that the audit's sk-ant- pattern counts.
No key was involved.

## What
1. The comment describes the placeholder in words; no code change.
2. engine/shippedcreds-11964.test.js reads the audit's PAT from tools/kosmos-artifact-check.sh (not a copy) and runs it
   over the files that ship (server.js, non-test engine/*.js, web/, install/), with a control that the pattern fires,
   so such a string reds a PR, not a cut. Mutation control: with the old comment back, the test fails.

## Not done, decided
- No re-cut of 0.8.80: prod 0.8.79 already carries the same comment; a bump costs a full cut for a comment.
- The shipped-file list is an approximation of the build's copy list, not read from the build; a file the build ships
  from elsewhere is not covered. Weakest premise.
