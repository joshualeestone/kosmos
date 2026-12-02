# kosmos#9703: the cut's rerun guard reads failing files from a machine-readable report

## Problem
`tools/lib/cut-rerun-guard.sh` decides which node test files to rerun alone, and whether its list is complete, by
reading node's spec reporter TEXT: `^test at [^ ]+\.test\.js` and `^ℹ fail [0-9]+`. Wording is not an interface. It
fails closed (a red it cannot read aborts the cut), so it can stop a good cut but never pass a bad one.

## Measured before building (node v26.8.1, this Mac)
- A failing test inside a `t.test()` group: spec prints `ℹ fail 4` but only 3 `test at` lines (the group counts as a
  failure with no line of its own). So today the guard ALWAYS aborts on such a red, contention or not.
- Node's reporter events: one `test:fail` per counted failure, each with `data.file` (absolute), including the group
  and a whole-file crash. A failing `todo` test also emits `test:fail` (with `todo` set) but is not counted in
  `ℹ fail`; a skipped one emits none. For `test()` and `t.test()` alone, non-todo events = `ℹ fail` (4 = 4).
- `describe()` suites (challenge loop iteration 3): a failing suite ALSO emits a `test:fail` (`details.type` suite) that
  node's summary does not count. A suite whose body or `after` hook throws emits ONLY that suite event, and the summary
  counts 0 failed, 0 cancelled. So the report counts tests only (matching the summary) but names the file of every
  failure, suites included; the guard re-runs every named file alone, and takes the whole-gate path only when no file
  is named. A suite-body red beside a contended file is therefore re-run and aborts (tested end to end).
- `--test-reporter=spec --test-reporter-destination=stdout` beside a second reporter leaves stdout byte-identical to
  the default (timings masked), so nothing that reads the suite's stdout changes.

## Call
1. `test-support/failing-files-reporter.js`: a custom node reporter (node's documented reporter event stream, not
   text). It records every non-todo `test:fail` event's file, and writes one JSON object at the end of the stream:
   `{"complete":B,"fails":N,"files":[...absolute paths, unique],"unattributed":K,"summary":{failed,cancelled}}`
   (see the completeness and describe() sections below). A failure with no file is counted in `unattributed`. A run
   stopped by TERM or INT leaves an empty file (measured, node 26), and run-tests.sh removes any old file at start.
2. `tools/run-tests.sh`: when `KOSMOS_TEST_FAILURES_REPORT` names a file, the node --test line also gets
   `--test-reporter=spec --test-reporter-destination=stdout --test-reporter=<reporter> --test-reporter-destination=<file>`.
   The variable is read once and UNSET before anything runs, so a shell test that runs run-tests.sh itself cannot
   overwrite the cut's report. On Windows (chunked node --test) no report is written: each chunk would overwrite it,
   and a report of the last chunk alone could hide a failure in an earlier one. No dismissal is lost by that: the only
   caller that asks for a report is tools/release.sh, the Mac cut; Windows ships from its own build, which does not
   use the rerun guard.
3. `tools/release.sh` step 3: the suite runs with `KOSMOS_TEST_FAILURES_REPORT="$_suite_log.failures.json"` (inline,
   so the guard's own whole-gate rerun does not inherit it), and both files are removed when the cut goes on (on an
   abort both stay beside each other for a person to read, as the log always did).
4. `tools/lib/cut-rerun-guard.sh`: `kosmos_isolation_rerun_verdict` reads `<log>.failures.json` through node. No
   report, an incomplete one, an unreadable one, or `unattributed > 0`, or a failing file that is not a `.test.js`
   under the repo: abort (the same fail-closed rule as today). No failing file named: the whole-gate rerun as today.
   Otherwise the file-by-file rerun as today. The text parsing is removed.

## Rejected
- JUnit (`--test-reporter=junit`): also node's own, but it is XML to parse in bash and its attribute layout is
  formatting, not an interface. The event stream is the documented reporter API.
- Pinning node: a pin is the thing that gets bumped, and the bump would land as an un-dismissed red on a cut night.
- Keeping the text parse as a fallback when the report is missing: it would keep the class alive. A missing report
  aborts, which is what the text parse does on wording it cannot read.

## Weakest premise
That nothing else relies on the suite running with node's DEFAULT reporter when the variable is set. Measured above:
stdout is identical. Only the cut sets the variable.

## Completeness cross-check (challenge loop iteration 1)
The report is complete only once node's ROOT `test:summary` event (the one with no file) arrived, and the reader aborts
unless the report's failure count equals that summary's `failed + cancelled` (measured on node 26: a timed-out test is
counted cancelled and still emits a `test:fail`). So a node that counted a failure without an event naming its file
aborts the cut rather than having it dismissed. This replaces the old `test at` lines vs `ℹ fail N` comparison with
the same check on events.

## Known uncovered shape
A test registered in one .test.js by requiring ANOTHER .test.js is named by the file it was written in, so the guard
would rerun that file alone, not the one whose run it failed in. Measured: no test file in the repo requires another
(one hit, a string inside an assertion). Helper-registered tests (non-.test.js) already abort.

## Pre-existing gap this widens (kosmos#9713)
run-tests.sh runs the shell part (and the gates after it) only when node was green, so a node red the file-by-file path
dismisses ships with the shell stage never run in the cut. That has been true of every dismissable node red since
#2006. This change adds shapes to that path: a failure inside a `t.test()` group (the text parse always aborted it)
and a cancelled-only red (the text parse sent it to the whole-gate rerun, which runs the shell part). The fix belongs
to the whole dismissal path, not to the report, and changes what every dismissal costs in cut time.

## What would change my mind
A reporter error that changes node's exit status. Pre-existing and out of scope here: a node red that is contention
beside a real red from a stage run-tests.sh adds after node (the leak guards) is still dismissed by the file-by-file
path, exactly as before; carded separately.

## Measured end to end (challenge loop iteration 6)
`KOSMOS_TEST_FAILURES_REPORT=<file> bash tools/run-tests.sh --only test-support.failing-files-reporter-9703.test.js
tools.all-node-tests-considered-1934.test.js`, on a queued machine turn at 5fe1c76941: 15 of 15 pass, a stale file at
the path was removed, and the report written was `{"complete":true,"fails":0,"files":[],"unattributed":0,
"summary":{"failed":0,"cancelled":0}}`, which kosmos_failures_report_read read as `ok 0`. Not a committed test: a
test that runs run-tests.sh needs the machine turn, which a suite file cannot take; the wiring is pinned by the
source checks in the reporter test (each killed by a mutant).

## Tests
- `tools/test-cut-rerun-guard.sh`: every case now writes a report beside the log. New cases: no report -> abort;
  incomplete report -> abort; unattributed failure -> abort; a nested failure (group + child, same file) that passes
  alone -> dismissed (the case today's text parse always aborted).
- A new node test for the reporter, against real node --test runs: failing test, nested failure, whole-file crash,
  failing todo (not counted), skip (no event); and the run's stdout is identical with and without the report.
- run-tests.sh: the variable is unset before the suite (a nested run-tests cannot overwrite), and no report on Windows.
