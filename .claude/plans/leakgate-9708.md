# leakgate-9708: the cut's rerun guard never dismisses a red leak guard

Card: kosmos#9708 (found by the challenge loop on #9703). Branch: leakgate-9708 (from origin/main).

## The problem

`tools/run-tests.sh` runs two leak guards after node, whatever node's verdict: #3011 (a real LaunchAgent plist
created or changed) and #4273 (a launchd job, process or new temp family left behind). Each folds into the exit
only as `[ "$NODE_STATUS" -eq 0 ] && NODE_STATUS=1`. When node is red from contention and a leak guard is
genuinely red in the same run, the exit is node's, the cut's isolation rerun (`tools/lib/cut-rerun-guard.sh`)
re-runs only the node files, they pass alone, and the cut proceeds with the leak waved through.

## The call

- **run-tests.sh** keeps a list of the red leak guards and, once both have run, writes it beside the cut's
  failures report as `<report>.gates`: a first line `checked`, then one `red <gate> <what>` line per red guard.
  It is written only when node wrote its report (the guard reads the two together), and removed with the report
  at the start of a run, so an old record is never read as this run's; release.sh removes it with the report
  when step 3 ends. `checked` means the guards that were armed ran: a guard this run could not arm (no
  LaunchAgents snapshot, or a TMPDIR that is not the run's own) reds nothing, here or in the exit, as before. The
  exit code is unchanged.
- **cut-rerun-guard.sh** gets `kosmos_red_gates_read <log>`: `clean`, `red <gates>`, or `unchecked <reason>` (no
  record, no `checked` first line, an empty record, or a line it does not understand). `kosmos_isolation_rerun_verdict`
  reads it right after the failures report and aborts on anything but `clean`, before any rerun, on both the
  file-by-file path and the fail-0 whole-suite path.

Rejected:
- **Re-running the leak guards in the rerun.** A leak is state left on the machine, not load; a rerun proves
  nothing (the card's own rejection).
- **Folding a leak into a distinct exit code.** release.sh and the CI read `yarn test`'s exit as pass or fail; a new
  code would need every reader changed, and the cut would still need the record to tell a leak from node's red.
- **Treating a missing record as clean.** A run cut off after node wrote its report and before the guards ran would
  then read as leak-free. Unchecked aborts, the safe direction, as a missing failures report already does.

## Tests

- `tools/test-leak-gates-9708.sh` (new, in `test:shell`): cuts run-tests.sh's leak-guard block out of the file
  itself (from `_rt_red_gates=""` to the #1720 section), runs it with both guards stubbed, and reads the record.
  Arms: both green (record is `checked`); node red with #3011 red (exit stays node's, record names #3011); node red
  with #4273 red; both red with node green; no failures report (no record). It also hands a red record to the
  cut's reader. A control asserts the cut-out block holds both guards and the record.
- `tools/test-cut-rerun-guard.sh`: the reader's six shapes, then the verdict: the same node red that is dismissed
  with a clean record (the control) aborts beside a red #3011 with nothing re-run; a fail-0 red beside a red #4273
  aborts before the whole-suite rerun (whose command would go green); a red with no record aborts. Its fixtures,
  including the end-to-end ones built with the real reporter, now write a clean record as run-tests.sh does.
- **Mutations, each measured red on its own arm:** dropping either record line, dropping `checked`, letting a red
  gate fall through in the verdict, and skipping the `checked` check in the reader.

## Not covered

- **Weakest premise (the card's):** that a leak-guard red is never itself caused by contention. A test killed
  mid-teardown by the per-file watchdog could leave a LaunchAgent or a process. If that shape appears, the right
  answer is a rerun of the whole gate on it, not a dismissal; today it aborts, the safe direction.
- **Accepted: the fail-0 path now aborts where it used to re-run.** With node green and only a leak guard red,
  the cut used to re-run the whole gate, which re-ran both guards: a leak that did not come back was dismissed.
  Now any red guard aborts. That includes the reds run-tests.sh's own #3011 message names as not a test's leak:
  an agent created on the board during the suite, or another checkout's suite running at the same time. A cut
  aborted that way is re-cut. If it starts costing cuts, the record line can carry the kind of leak (a plist whose
  working folder is not a temp folder) so the reader can tell the cases apart; today it cannot, so it aborts.
- **Windows** writes no failures report, so the guard already aborts there; no record is written either.
- The block test stubs the two guard functions; their own behaviour is covered by their existing tests.
