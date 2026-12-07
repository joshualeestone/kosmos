---
pre_challenge: true
method: challenge-loop
branch: lightcheckout-9889
diff_hash: d1031561e02b5d7b76c25a984dd22595e2e95eb824e5ddc21ab2fc718cced479
validation: passed
subdir_audit: passed
timestamp: 2026-12-07T10:23:50Z
iterations: 4
converged: true
---

## [CHALLENGE-LOOP] Summary

Blind rounds, one reviewer at a time, alternating models; the last round converged. pre-pr passed on the rebased head. The findings and what was done about each, as recorded in .claude/plans/lightcheckout-9889.md:

### Rejected
- Fewer shards: saves one job's fixed cost each, about 5% for Windows 4 to 3 plus node Linux 3 to 1.
- A shallow clone with the base fetched by hand: faster still (10 s), but four tests read pinned old commits.

### Weakest premise
The Windows checkout time on a partial clone is not measured anywhere yet; and a test that runs git with the network
closed off would fail on a fetch (none found by reading). A failed fetch is a red for the gate (the new step), for
browser-checks-pr-select-4119 (needCommit) and, since review 3, for test-light-side-4911. It is still a quiet exit in
web.change-dialog's control, which its own comment calls retired; on a pull request that file is the merge base's copy,
which the new step has already read.

### Review
- Round 1 (Opus, whole branch): no blocker, two warnings, both fixed.
  1. Arm 5 passed with the read in another job, with continue-on-error, with an emptied loop, and went vacuous when the
     scope job's filter was removed. It now judges only the suite job's own lines and is shown red seven ways.
     Found while fixing it: my first rewrite piped into grep -q and read "not a partial clone" for a file that is one
     (a vacuous pass). The reads now take their text from a variable.
  2. "The diff reads names only" was false with rename detection on. Fixed in the tool (--no-renames), not the comment.
- Round 2 (Sonnet, whole branch): no blocker, one warning, fixed.
  1. Arm 5 still passed with `set +e` or `exit 0` slipped between its four lines, and stood down when the filter was
     respelled (tree:0, quoted, a trailing comment, an expression). The step is now pinned whole, line for line, and
     any `filter:` on the suite job's checkout counts as a partial clone. Ten disarming edits and four spellings are
     red arms.
  Seen while fixing it, not changed here: with the pinned text written as a heredoc inside `$( )`, the system bash 3.2
  stopped at "unexpected EOF" and the script still EXITED 0, without its last line. A reader of this test's exit code
  alone would have called that green. The construct is gone; the test's last line is its verdict.
- The new step is stricter than the gate on purpose: with no merge base the gate stands down, the step is a red job.
- Round 3 (Opus, whole branch): no blocker, two warnings.
  1. test-light-side-4911 read a failed fetch as "this clone does not hold the commit" and skipped. It now asks whether
     the commit is here first: absent skips, here-but-unreadable FAILS. Tried on a real partial clone: fetching
     forbidden fails, fetching allowed reads (the control), an absent commit skips. The test passes here, 96 lines.
  2. A reused self-hosted folder stays partial for later branches. NOT NEW: main's shell macOS job has been a partial
     clone on those runners since lever 5 (2026-12-04), so the folder already is one. A branch with this change gets
     the new step; a branch without it is as main is today. Arm 5's stand-down line no longer says "from disk".
     Not checked: whether checkout clears the filter on a later unfiltered run.
- Round 4 (Sonnet, whole branch): CONVERGED, no blocker or warning. NITs left: on the "commit here, file unreadable"
  path the light-side test's SKIP line under the FAIL still says the clone lacks the commit; a comment in windows.yml
  wraps oddly.
- Still owed before the pull request (after #10326 is on main): rebase, pre-pr, the proof stamp.
