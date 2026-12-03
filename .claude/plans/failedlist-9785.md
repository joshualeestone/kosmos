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
  The runner's LAST summary decides (a FAILED-LIST line or a passing ending); a check result after a summary is a
  newer, unfinished run. Exit 0 with one check per line; exit 1 when the last summary is a pass; exit 2 ("cannot
  read the failed list", with the reason on stderr) when there is no summary, an unfinished last run, an empty list
  or no file. Never zero for an unreadable list. Entries split with read -a: no glob expansion; CRLF tolerated.
  Sourced by release.sh; run as a script by Baron's per-cut wrapper and monitors.
  **Exit contract for outside callers:** grep's, deliberately. 0 = failures listed, 1 = nothing failed (green),
  2 = cannot read. Green is not exit 0 with an empty list, because "0 and nothing listed" is the zero answer the
  card forbids for an unreadable list; so a caller writing `if page-failed-list.sh log` gets true only when there
  are failures to name. release.sh treats 1 on a red exit as its own case: "the last summary says passed, yet it
  exited N".
- `tools/release.sh`: sources it with the other libs. The page-red abort prints the count and every failed check
  from the list, or the reader's own reason why it cannot (never a guessed cause); the runner's 🛑 refusal lines
  are now echoed too, so a gate that refused to start says so. The suite-red abort prints the failing test files from
  the failures report the suite already writes (kosmos_failures_report_read, #9703), or why it cannot. An `ok 0` report on a red suite names all three places it can be (node's own exit with no test named, a later
  stage, or a leak guard), with the
  leak guards' reading. Every arm notes that the isolation rerun decides, and the files are prefixed "failing in
  the first pass", not FAILED, so a red the rerun dismisses is not counted by a scan for FAILED.
- `.github/workflows/browser-checks-full.yml`: its label collector parsed FAILED-LIST with its own sed; it now calls
  the lib and rejoins the lines with "|", so there is one reader (CLAUDE.md convention 5). Unreadable or green leaves
  labels empty and the existing "(none captured; see the run log)" fallback says so, as before.
  `tools/test-browser-checks-workflow.sh` runs the extracted collector from the checkout, as Actions does.
- The page-red lines are prefixed "red", not FAILED, so a scan for FAIL does not count a check twice (its own FAIL
  line is echoed above them).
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
- The reader without unfinished-run tracking (a killed run after a green one read as green).
- release.sh not echoing the runner's 🛑 lines.
- The reader not treating a run's stop lines (🛑, ‼️ ...) as a newer run (green then refused read as green).

## Relies on

- The runner printing nothing at column 0 after its summary block (RUN_COMPLETED=1 is set before "ran:", so the
  did-NOT-complete banner cannot follow it). The test pins the summary lines and RUN_COMPLETED.

## Not covered

- The suite side names failing FILES (what the failures report records), not individual test names.
- The page-red output is now several lines, with "full output: <path>" on its own line. No consumer in the repo
  parsed the old one-line form; a wrapper outside it that did would need to change.
- A cut already running keeps its old release.sh; the change reaches the first cut cut from a main that holds it.
