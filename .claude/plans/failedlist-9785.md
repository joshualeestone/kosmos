# failedlist-9785: the cut log names every failed page check and test file (kosmos#9785)

## Why

The 0.8.43 cut 2 failed four page checks. Its log said only "the page checks are red (exit 1); full output: <a temp
file on Mortals>". The cutter counted failures by searching that file for "failed twice" (capped by head) and found
two: only some failure paths print that phrase (a board that did not boot, a seed copy, an allowlist miss add to the
runner's list without it). The fix covered two, and the next cut would have stopped on the other two about two hours
later.

## What changes

- `tools/lib/page-failed-list.sh` (new): `kosmos_page_failed_list <log>` reads tools/browser-checks.sh's
  `FAILED-LIST:  a|b|c` line (the machine form, #2518; entries can hold spaces, so `FAILED:` cannot be split).
  Exit 0 with one check per line; exit 1 when the output says every check passed; exit 2 ("cannot read the failed
  list") when a red run has no such line, an empty one, or no file. Never zero for an unreadable list. The last line
  wins when a log holds two runs. Sourced by release.sh; run as a script by Baron's per-cut wrapper and monitors.
- `tools/release.sh`: sources it with the other libs. The page-red abort prints the count and every failed check
  from the list, or says which checks failed cannot be read. The suite-red abort prints the failing test files from
  the failures report the suite already writes (kosmos_failures_report_read, #9703), or why it cannot.
- `tools/test-page-failed-list-9785.sh` (new, in test:shell): four failures of which two print "failed twice" read
  as four; the same output without FAILED-LIST (FAILED: kept) reads as "cannot read", with nothing listed; a run cut
  short, an empty list, a missing file; both green endings; two lists; sourced use; and a pin on the producer line
  in browser-checks.sh, so a format change reds beside the reader.
- `tools/test-cut-parallel-region.sh`: the page stub prints FAILED-LIST when asked; new arms, in serial and parallel
  mode, assert the real region's abort names every listed check (one that printed no FAIL line too), says it
  cannot read a missing list, and names the suite's failing files or why they cannot be read.

## Agreed in Fleet Builders

Baron (m9025): one copy in kosmos tools/lib; his wrapper calls $REPO/tools/lib/page-failed-list.sh. He merges it
only when no cut or promote is running, checked against Angel's #9779 (also release.sh). Nothing pushes until
0.8.43 serves.

## Mutations proven red

- The reader ignoring the FAILED-LIST line (6 arms red).
- The reader falling back to counting "failed twice" when the line is missing (4 arms red).

## Not covered

- The suite side names failing FILES (what the failures report records), not individual test names.
- A cut already running keeps its old release.sh; the change reaches the first cut cut from a main that holds it.
