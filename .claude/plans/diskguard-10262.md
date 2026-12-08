# diskguard-10262: the heavy queue refuses to start on a nearly full disk (kosmos#10262)

On 2026-12-06 the fleet Mac's disk ran out at 15:47 CST. Two pre-pr runs that started with about 13 GB and 6 GB free
were read as code results; one died on mkstemp and named an unrelated test as red. The writer is not yet named (the
card has the timeline and what was ruled out); this is the guard, not the cause.

## Finished looks like
A heavy run (pre-pr, a suite, a browser check, a cut step) started through tools/queued-heavy.sh on a Mac with less
than 20 GB free is refused at once with exit 7 and a line saying it is the disk, how much is free, and how to skip
the check, before it marks a queue place or claims the machine. GitHub-hosted runners are not checked.

## Change
- tools/queued-heavy.sh: the check right after the usage line (after --withdraw, so a withdraw works on a full disk).
  Measures the volume TMPDIR is on, falling back to /tmp. KOSMOS_DISK_MIN_GB: default 20, 0 off, at most 4 digits,
  decimal. Skipped only when RUNNER_ENVIRONMENT=github-hosted (self-hosted runners share a fleet Mac's disk). An
  unreadable df warns and goes on. The args-file errors at the top now say a full disk is the likely cause.
- tools/test-queued-heavy-diskmin-10262.sh (17 checks), registered in package.json test:shell.
- tools/promote-channel.sh: its list of the queue's own exit codes names 7.
- tools/run-tests.sh exports KOSMOS_DISK_MIN_GB=0 (beside QUEUED_HEAVY_ANNOUNCE=0), so a queued-heavy.sh that a
  suite test starts does not check the host disk; this test sets the floor for each case itself (post-rebase review 1).
- tools/pre-pr.sh exports the same in its own turn, for the shell tests it runs directly (post-rebase review 5). A run started inside another turn
  is checked too: only the lib can tell a live claim cookie from a leaked one (post-rebase review 7).
  A test run by hand outside both still checks, and its refusal names the disk.

## Rejected
- Skipping under any CI: self-hosted relay CI on a fleet Mac shares its disk (review 1).
- Failing closed when df cannot be read: one measuring fault would stop every agent's run.
- Deleting caches or scratch to make room: nothing shared is deleted, and room does not explain the writer.

## Proven
17 checks: refusal, its words and override, the run named by its label, the command not run, a floor-0 control that reaches the lib load
instead, the GitHub-hosted skip, a self-hosted runner checked, a run with an inherited claim cookie still checked, a removed TMPDIR measured at /tmp, bad floors, 08 read as decimal, and an unreadable df.
Perturbed red: the comparison disabled (3 refusal checks), the decimal read removed (the 08 check). Sandboxed: its
own HOME, marker dir and a missing lib, so it never touches the shared queue.

## Not covered
On a truly full disk the args file fails first (exit 3), before this check; its message now names the disk.
The disk is measured when a run joins, not when its turn comes: a run that waits long in the queue can start below
the floor if others fill the disk meanwhile. A second check at the turn would need to release the claim it just took
(post-rebase review 7; not done here).
A parent run that fills the disk itself gets refused at its next nested queued-heavy.sh step, with a REFUSED line naming
the disk.
The installed copy agents run (~/.cache/claude-handoffs/queued-heavy.sh) is separate and needs installing after merge.

## Weakest premise
That refusing is better than waiting. A run refused at 19 GB must be started again by hand; a queue that waited for
space would need someone to free it, and nobody is told. Refusal at least says why.
