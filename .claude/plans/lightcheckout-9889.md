# kosmos#9889: every suite job and the Windows shards check out as a partial clone

(Nine hosted shard jobs a head are the saving; the node macOS job changes too, on our own runners, where the
checkout already took 1 to 10 s.)

## Measured (2026-12-07, successful pull request jobs from 22:00 CST; steps from a random 14 jobs of each kind)
| job kind | whole job (median s) | checkout | tests |
|---|---|---|---|
| Windows shard (4 a head) | 1,017 | 162 | 836 |
| Linux shell shard (2) | 1,438 | 110 | 1,303 |
| node Linux shard (3) | 600 | 126 | 450 |
| already partial: scope (Linux) | | 40 | |
| already partial: shell macOS (hosted) | | 55 | |

The nine jobs' checkouts are 20.8 of a head's 143 pool minutes (14.5%). At about 40 s on Linux, and an unmeasured
Windows figure, the saving is estimated at 9% of a head. The pull request's own run is the measurement.

## Why they were heavy (read before changing a line)
- Windows (bafafac5c8, #4280): full history so the script can diff file NAMES against the pull request's base. Names
  need commits and trees, not contents, ONCE rename detection is off: review 1 measured that a plain --name-only diff
  fetched a base copy of a renamed file. The tool's diff now passes --no-renames. No test the Windows job selects reads a past file's contents (the four node
  tests below are not in its selection).
- node and Linux shell (lever 5 of this card, 906e534888): left full because browser-checks-pr-select-4119 was
  expected to fetch "a dozen or more" past copies of the 7.2 MB web/index.html, and so that the surface gate (#2518)
  read the merge base from disk in the jobs that decide the pull request.

## What reads past contents (65 candidate files read; 59 use only a temporary repo or HEAD)
| reader | what | job |
|---|---|---|
| browser-checks-pr-select-4119.test.js | web/index.html at 4 pinned commits (diffs and shows) | node |
| web.change-dialog.test.js | web/index.html at origin/main | node |
| tools.whats-new-pool-sync-5713 and -win-8924 | three small files at one pinned commit | node |
| tools/test-light-side-4911.sh | one small file at two pinned commits | shell |
| the surface gate in run-tests.sh | web/index.html at the merge base | every part |

Measured on a real partial clone from this Mac: clone and checkout 39 s; all of 4119's reads 4 s; the rest 3 s.
So the reason lever 5 gave is real but small: about 7 s, against about 80 s saved a job.

## Change
- test.yml: every suite job `filter: blob:none` (the expression that gave it only to shell macOS is gone).
- test.yml: a new step reads the merge base's web/index.html before the suite. The surface gate stands down when it
  cannot read that copy, so on a partial clone a failed fetch would have been a quiet pass; now it is a red job.
  This also closes the same hole lever 5 opened on the shell macOS job.
- windows.yml: `filter: blob:none`.
- tools/test-ci-gate-armed-2518.sh arm 5: a partial-clone suite job must have that read, on a live line, above the
  suite step. Shown red ten ways (see Review).
- fetch-depth stays 0 everywhere. A SHALLOW clone would be wrong: browser-checks-pr-select-4119 fails first
  (needCommit), and the whats-new and light-side tests would skip.

## Run here (one at a time; nothing heavy tonight)
All 6 node test files and 10 of the 11 shell tests that read either workflow pass. Not run: test-ci-runner-setup-4601
(about 4 minutes of waits), left for pre-pr.

## For the pull request's run to show
- Checkout seconds of the nine jobs, before and after.
- browser-checks-pr-select-4119 ran and passed (the first to fail without history), in whichever node shard has it.
- The new step printed "read web/index.html at <sha>" in every suite job.

## Rejected
- Fewer shards: saves one job's fixed cost each, about 5% for Windows 4 to 3 plus node Linux 3 to 1.
- A shallow clone with the base fetched by hand: faster still (10 s), but four tests read pinned old commits.

## Weakest premise
The Windows checkout time on a partial clone is not measured anywhere yet; and a test that runs git with the network
closed off would fail on a fetch (none found by reading). A failed fetch is a red for the gate (the new step), for
browser-checks-pr-select-4119 (needCommit) and, since review 3, for test-light-side-4911. It is still a quiet exit in
web.change-dialog's control, which its own comment calls retired; on a pull request that file is the merge base's copy,
which the new step has already read.

## Review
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
