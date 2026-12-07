# shellrerun-10331: a shell-part red after a dismissed node red gets one second run

Card: kosmos#10331. Asked by the PM on 2026-12-07, from a first read by Baron Draxum of `tools/lib/cut-rerun-guard.sh`.

## Problem

A cut has a way through each of two known false reds, but not through both in one cut.

- Node red under the cut's own load: the failing files run again alone, and a pass dismisses the red (kosmos#2006).
- Shell red when node was green: the whole suite runs once more.
- Both in one cut: after the node red is dismissed, the shell part runs for the first time in that cut (kosmos#9713). A red there stopped the cut at once. That pair costs a whole redo, about 2 h 20 min, in the cut that was already slow.

## Decision

The shell part in that position gets one second run by default. A leak never does.

1. `tools/lib/cut-rerun-guard.sh`, `kosmos_shell_part_rerun_verdict`: always 2 runs at most. `KOSMOS_SUITE_RERUN_MAX` of 1 is raised to 2; more than 2 is held to 2, as before. Each run gets its own failures-report path. After a red run the leak record beside it is read with `kosmos_red_gates_read`: `clean` allows the second run; a red guard, or a record that is missing or cut short, ends it there with the cut aborted.
2. A run that never reached a shell test is tried again only when 2 or more was asked for, as before (review round 1): each such try can be a whole queue wait.
3. `tools/run-tests.sh`: a shell-only run writes the leak record (`<report>.gates`) when `KOSMOS_TEST_FAILURES_REPORT` is set and both leak guards were armed and looked in that run (review rounds 2 and 3: a run that could not arm a guard, or whose check returned without looking, cannot say "no leak", so it writes none and the cut stops). `tools/lib/launchagent-leak-guard.sh` now says on stderr when its check returns without looking; it still returns 0 there, so nothing else changes. Before, it was written only beside node's report; that path is unchanged.
4. `kosmos_isolation_rerun_route`: a new route name, `files_then_shell_second_run`, for the record of cuts.
5. `tools/release.sh`: wording of the two lines that describe this stretch. No logic change.

## Rejected

- Running the whole suite again instead of the shell part: it runs node again with its file parallelism, the contention the file-by-file path exists to remove.
- More than one extra run: one run took 49 minutes on 12-02 and the cut's claim renewals for this stretch last about two hours.
- Telling a leak from a plain red by searching the run's output for the guards' words: a search for words is a proxy. The suite already writes a record of its leak guards.

## Tests

- `tools/test-cut-rerun-guard.sh`: the arm that pinned "no budget means one attempt" now pins the second run; new arms for clean, red guard, missing record, cut-short record, never started, and the route name.
- `tools/test-leak-gates-9708.sh`: a shell-only run writes the record.
- 12 mutations on copies, each red.
- Also in this branch: 18 `printf | grep -q` reads in `tools/test-cut-rerun-guard.sh` that went red under load with pipefail, on main's copy too, are rewritten, and their 18 lines leave `test-support/pipefail-baseline-8195.txt`.

## Not measured

A real cut taking this path. The tests drive the function with a stub command; no cut was run for this work.

## Weakest premise

That two runs of the shell part fit inside the renewals when the machine is loaded enough to cause the red in the first place. 49 minutes was measured once, on a quieter night. Review round 5 made it concrete: the one 2 h set of renewals also holds the node file reruns, so two slow attempts can outlast it and the machine claim can lapse during the second. Not fixed in this branch (restarting the renewer between attempts needs a change in `tools/release.sh`); said in the lib's header and on the card.

## What would change the call

A measured shell part of more than an hour under cut load: then the second run needs its own renewals, or the default goes back to one.
