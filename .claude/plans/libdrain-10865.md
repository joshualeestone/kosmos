# kosmos#10865: drain the queue so the shared lib checkout can move on a busy machine

## Problem (measured 2026-12-31, card comment 8267707507)

`_qh_lib_check` (#5923) moves the shared lib checkout to origin/main only on a join that finds no queue marker and no
other live queued-heavy.sh. On a busy Mac (Mortals) that moment came hours after each lib merge: 4h14m (12-11),
1h52m (12-25), 3h21m (12-29). Every join in between loads the old lib, and the installed copy's self-update (#10676)
waits on the same move.

## Design: a bounded drain

1. A join that cannot move ONLY because the queue is busy (a queue marker, or another live queued-heavy.sh) records
   when it first saw this drift: `<marker dir>/qh-libdrift`, one line `<key> <epoch>`, key = the lib HEAD's blobs of
   QH_QUEUE_FILES (so the clock runs from when this stale lib first lagged, and restarts once the lib has moved).
   Written under the lib lock. Removed when the files match origin/main or the lib moved.
2. Under QUEUED_HEAVY_LIB_DRAIN_S (default 1800 s), the join goes on as today, with the age added to its line.
3. At or past the bound the join DRAINS: it registers `<marker dir>/qh-drain.<pid>` (its start time, as the label
   files record it), drops the lib lock, and waits OUTSIDE the queue (no suitewait marker, no claim), polling every
   QUEUED_HEAVY_LIB_DRAIN_POLL_S (default 15 s) by retaking the lib lock and checking again. Runs already in the
   queue finish on the lib they loaded. The "another queued-heavy.sh is live" scan skips a pid with a valid drain
   file, so drain waiters never block each other. When the queue is empty, the first poll moves the lib, and every
   drain waiter then joins on the new lib.
4. A suitewait.<pid> marker whose pid is gone (ESRCH) no longer blocks the move: a dead waiter holds no lib, and
   no lib loads while everyone drains, so nothing else would ever remove it.
5. A drain is capped at QUEUED_HEAVY_LIB_DRAIN_MAX_S (default 5400 s, 90 min; a stuck holder or a claim that never
   ends): the drain waiter that reaches it restarts the drift clock at now and joins on the old lib, and so does
   every other drain waiter at its next poll (their age is then under the bound). Said loudly.
6. Lines: the drain start line (age, why, `queued-heavy.sh --status`), a line every 10 min while draining, and the
   give-up line. `--status`'s queue line adds the count of drain waiters, and any drain waiter makes it exit 1.

## Rejected

- A lib directory per commit: two lib generations in one queue, the cause of #4977 item 1.
- Moving past markers of finished runs as the fix: on 12-11, 12-25 and 12-29 the markers were live.
- A manual, announced drain: needs a person each time, the lag this card is about.

## Weakest premise

The drain holds back runs that could have gone beside a long holder (a side-lane run beside a cut), for up to the
cap. That is why it starts only after 30 min of drift and gives up at 90 min. Drain waiters also lose their FIFO order
among themselves once released (they rejoin in the order they next poll).

## Rollout

This changes only tools/queued-heavy.sh, so the installed copy picks it up at its next join through #10676 (which
needs the lib to match main, true whenever no lib change is pending at merge time). Older copies still running are
live queued-heavy.sh processes and are waited for like any queued run.

## Tests (tools/test-queued-heavy-4977.sh, the #5923 fixture)

- busy (live pid in ps) and drift younger than the bound: not moved, line names the age, a drift file is written.
- busy and drift older than the bound: drains; the "old" run (a real process listed as queued-heavy.sh) ends; the
  drain waiter then moves the lib and runs; the drain file is gone.
- a drain waiter's own pid is not "another queued-heavy.sh" for a second drain waiter (control: the same pid with no
  drain file blocks).
- a dead suitewait.<pid> marker does not block; a live one does (existing arm mk uses a pid that does not exist: it
  now moves, so that arm moves to a live pid).
- the cap: a drain that never empties gives up, restarts the drift clock, and runs on the old lib.
- `--status` counts a drain waiter and exits 1.
- moved lib / matching files remove the drift file.

## Review round 1 (2026-12-31)

- A join refused for a reason other than a busy queue (a process inside the checkout, origin/main lacking a function,
  a failed checkout) no longer drains, and it restarts the drift clock: otherwise a drain would end in a refused move
  and the next busy join would drain again, for as long as that other reason lasted. The busy checks are now decided
  last, after every other check.
- Joins that do not drain (run-tests.sh suites, QUEUED_HEAVY_LIB runs, older copies) can keep the queue busy, so the
  cap is 90 min, not 3 h, and light runs never drain.
- A drain registration is verified after writing (an empty one would block every other drain waiter).
- The poll interval is at least 1 s.
- Residual, said in the code: a drain waiter has no label yet (--where / --withdraw do not see it) and its caller is not
  watched until it joins.

## Review round 2 (2026-12-31)

- A run that cannot wait for the queue to empty never drains: inside a turn (inherited claim cookie, or a
  queued-heavy.sh parent by program name, as tools/pre-pr.sh runs it), the announced run, KOSMOS_NO_WAIT,
  KOSMOS_IGNORE_MACHINE_CLAIM. Without this a nested run waited on its own parent's turn until the cap.
- A claim file the lib reads as none (short line, non-numeric fields, expiry passed, holder ESRCH) no longer blocks the
  move: a drain loads no lib, so nothing removed it, and an idle Mac after a reboot drained to the cap.
- A failed probe (ps, lsof) and this run's own working directory no longer restart the shared drift clock; lasting
  reasons still do.
- Light runs drain too (reverses round 1): a stream of side turns would otherwise keep the queue busy for good. The
  cap bounds what a side turn beside a long holder waits.
- Residual, not fixed: while draining the caller-gone watch (#10196) is not asked (its functions are defined after the
  lib loads), and each poll takes the lib lock for the full check.

## Review round 3 (2026-12-31)

No BLOCKER; the claim-staleness rules were checked against the lib's and only skip what the lib reads as no claim.
- The drain tests read the real parent chain, so they failed when the suite itself ran inside a queued-heavy.sh turn:
  QH_TEST_NO_ANCESTOR (reset under the real home with the other seams) in every arm, and the two parent arms start
  double-forked (launchd as grandparent), so they hold whatever runs the file.
- A claim holder is read as the lib reads it (any failed kill -0 is gone); an expiry too large for an integer no longer
  prints a test error.
- A KILLed waiter's qh-drain file is removed when its pid is gone; a signal mid-poll releases the lib lock (in the traps
  only: on the way to the load the lock must stay held).
- The parent check also matches `queued-heavy.sh --queued-args ` anywhere, for a path with a space.
- Arms for a four-field, an expired and a non-numeric machine claim.
- Left as residual: a suitewait marker whose pid was REUSED (not gone) still blocks until the cap (the lib's fuller
  check reads its command and start time); a release cut holding the queue by its cut.<pid> marker with no claim is not
  read by the lib check (as before this change); every drain poll runs the full check under the lib lock.

## Review round 4 (2026-12-31)

- BLOCKER fixed: a caller that bounds its own wait never drains: QUEUED_HEAVY_CAP_S (kosmos-relay's CI step sets 900
  under a 60 min job limit), KOSMOS_WAIT_MAX_S, and a watched caller (GitHub Actions, or QUEUED_HEAVY_NEEDS_CALLER=1).
  The drain runs before any of those clocks is read, so a CI job would have timed out waiting outside the queue, and
  the installed copy updates itself, so it would have gone live without anyone installing it.
- A failed probe while already draining polls again instead of making that run join on the old lib.
- QH_TEST_NO_ANCESTOR is in the two lists of test seams a run's command never inherits.

## Review round 5 (2026-12-31)

- A blocker that never goes away (a stream of joins that never drain, such as kosmos-relay's CI steps; a marker of a
  reused pid) made the drain come back every 30 min after each 90 min cap, for good. Now a drain that reaches its cap
  marks that lib state given up (qh-libdrift's third field), and no join drains for it again: the lib then moves at a
  quiet moment, exactly as before this change. A new lib state (another merge) or a lasting other refusal clears it.
- A half-written suitewait marker whose writer is gone no longer blocks (nothing else removes it).
- Claim fields are parsed with awk; a parse that gave no answer blocks, as the file's presence did before.
- The code's "NOT covered" note lists every kind of join that never drains.
- Callers with their own clock were swept here and in kosmos-relay: all are exempt (CI steps set QUEUED_HEAVY_CAP_S and
  run under GitHub Actions; the backup setup sets QUEUED_HEAVY_NEEDS_CALLER=1; promote gates are announced; pre-pr runs
  inside a turn).

## Review round 6 (2026-12-31)

No BLOCKER or MAJOR.
- Correction to round 5: the give-up key is the stuck lib's HEAD, which a new merge does not change. The give-up now also
  records origin/main's blobs of the queue files and is cleared when they change, so a later queue merge gets its own
  drain. Arm added.
- A claim file that could not be read (head failed) blocks, as the comment said.
- Residual, in the code: the 90 min cap is each waiter's own, so waiters that keep being stopped before it never write
  the give-up (each drain is still bounded by its own waiter's cap).
