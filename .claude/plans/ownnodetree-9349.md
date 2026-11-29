# kosmos#9349 (branch ownnodetree-9349): the two follow-ups from #9278 step 3

## Item 2, built here: a Mac-runnable test for the Windows own-node tree

rt_stop_own_node_win (tools/run-tests.sh) builds the tree of this run's own node --test runners from a Windows
snapshot with an inline awk. Only a Windows-only arm ran it, and that arm never feeds a reused-pid row. The awk moves,
byte for byte (compared against main), into a pure `rt_own_node_tree <runners>` that reads the snapshot on stdin;
rt_stop_own_node_win calls it. Behaviour is unchanged.

tools.run-tests-winleak-9278.test.js gains two arms that run everywhere: a runner's child and grandchild are taken, and
not a process older than its recorded parent (a reused pid), a child of a runner the snapshot does not show, a
malformed row, or an unrelated process; and a control where the reused-pid row is made younger and is then taken.
Rules mutated out, each turning an arm red: the age rule (a parent newer than its child is no parent), at a runner
and one level below it, its boundary
(a child started at its parent's tick IS taken: <= not <), a runner missing from the snapshot, the numeric pid field,
and the numeric age-in-seconds field (column 3, which may be negative: -1 is taken). The numeric ticks check is guarded too: a runner whose own ticks are not a number would otherwise read as 0 and take
any older process holding a reused pid as its child (runner 400 in the fixture). The numeric parent check needs no arm:
a non-numeric parent can never equal a runner or a taken pid, so removing it changes no output on any row Windows can
emit (ParentProcessId is always an integer, and the query flattens line breaks; measured with mutants).
The arms also check each row's columns (pid, start ticks, command line), which the caller's second look reads. Writing the arm also showed the new function's first comment claimed
"nearest first", which the awk does not do (it takes rows in snapshot order per pass), so that claim was removed and
the arms compare pid sets. The Windows-only own-node arm cuts rt_own_node_tree too, as it cuts its other functions.

## Item 1, decided not to change: the run root `kt$$` shared by two runs

Two LIVE runs cannot share a root: the root is `$TMPDIR/kt$$`, and pids are unique among live processes (msys pids
within one Git installation, as Mac pids are). What can share it is a run that died and left orphans, and a later run
that got the same pid. The later run then stops those orphans, which are real leftovers of a run that no longer
exists, so stopping them is right; the only cost is that the later run goes red for the earlier run's leak (blame,
not a wrong stop). The narrow case left is two separate pid spaces given the same TMPDIR: two MSYS installations, or containers that
share a TMPDIR mount.
Scope: this affects only the root-based checks (leak_process_check, leak_process_stop_root); the own-node stop
changed here selects by /proc parent pid and Windows parentage, not by the root. Rejected: renaming the root (pid plus start time, or mktemp) touches every reader of `kt$$` for a case whose worst
outcome is a misattributed red. Weakest premise: that no one gives two installations one TMPDIR; would change my mind:
a seen collision between two live runs.
