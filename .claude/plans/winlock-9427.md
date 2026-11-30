# winlock-9427: a Windows mkdir refusal on the lock is waited out, not answered "cannot access"

Card: kosmos#9427. Seen twice on the Windows runner: a child of the #1782 test exited 1 with "we could not get
exclusive access to that agent's tokens" at about 250 ms with a 5000 ms lock wait. Only filelock.js's non-EEXIST
mkdir branch gives that answer, and it gives it at once.

## Change
- engine/filelock.js: on win32, EPERM / EACCES / EBUSY from the lock's mkdir is waited out (20 ms spins), bounded by
  the caller's wait and by WIN_REFUSED_MS (500 ms) of UNBROKEN refusals; a held lock (EEXIST) restarts that bound. Out
  of time after a lock was seen held answers busy; otherwise cannotAccess. cannotAccess now carries `code`.
- engine/sendertoken.js: mint's refusal says that code, as its write refusal already does.
- Every other platform and code: answered at once, as before.

## Rejected
- Retrying on every platform: EACCES on a Mac is a real refusal, and callers run on the board's thread.
- Retrying to the caller's full wait: an unwritable folder on Windows would hold the board for 2 s or more per call.
- Counting the refusal as busy in the test only: a real launch loses its mint on Windows.

## Weakest premise
That a real PC (antivirus holding a delete) never refuses for 500 ms unbroken; the cloud runner's longest was 31 ms. Past it,
the answer is the old one, now with its code.

## Mutants (each red)
no retry, retry on every platform, no bound, ignores the caller's wait, held does not restart the bound, no busy
answer, drops EBUSY, no code, mint drops the code.

## Measured on GitHub's hosted Windows runner (node 26.13.1, run 46426577347, 2026-11-30)
12 processes taking and releasing one lock, 12000 sections a run, main's lock and this one alternating in one job.
| lock | runs | EPERM from mkdir | sections lost (cannot access) | counter |
|---|---|---|---|---|
| main | 4 | 117 | 117 | short by exactly those |
| this branch | 4 | 134 | 0 | 12000 every run |
Every non-EEXIST code was EPERM (no EACCES or EBUSY seen; they stay in the set as the same Windows refusal, unmeasured).
Longest unbroken refusal: 31 ms, against the 500 ms bound. An earlier short run (46426234497) is NOT evidence for the
fix: the branch met no EPERM in it.
The measurement ran from a throwaway branch (winlockdiag-9427-never-merge), deleted after.

## Review round 1 (opus): NITs only
- Taken: accounts.wiredefaulthooks-5612's comment says "off Windows"; the busy comment names both ways in; the 100 ms row
  counts tries instead of wall time (a loaded runner could exceed 1 s with correct code).
- Not taken: a bound under 1 s (31 ms was a clean cloud machine; antivirus can hold a delete longer, and a folder that
  always refuses is already broken: the cost is 1 s per lock call there); a monotonic clock (the lock used wall time
  before); the error code for revoke and win32sessions.rewrite (other callers, not this card).

## Review round 2 (sonnet)
- WARNING: 1 s per call on the board's thread for a folder that always refuses. Two reviewers asked, so WIN_REFUSED_MS is
  now 500 ms (16 times the longest measured run). 250 was suggested; kept at twice that for antivirus-held deletes.
- Added after it (Mona Lisa's full Windows pass, run 46425838072): engine/trust-lock-3088.test.js met the same refusal
  (3 of 12 children), and no Windows job selected it. It is in ALSO now, so this PR's own Windows run exercises it.
- Filed, not built: feedback.js and worlds.js have their own locks with the same throw (kosmos#9464).

## Review round 3 (opus)
- CONVENTION, fixed: trust-lock-3088 is pinned in windows-tests-1777's onlyByLine, so its ALSO line cannot be dropped
  unseen; the count comment is 25.
- NITs taken: the 100 ms row has no lower count (load could break it; the retry itself is held by the three code rows);
  the long row alternates refusal and held; this plan's numbers are edited in place.
- Not taken: callers that pass waitMs 0 answer the refusal at once, as before (they chose not to wait).

## Review round 4 (sonnet): nothing new (converged)
- "Busy" when the 500 ms bound runs out after a lock was seen held: round 1's point, kept. A lock stood there in this
  wait, and callers treat busy as retryable, which is the safe answer; its code is not said. Wall clock and the cost
  per call: decided in rounds 1 and 2.
