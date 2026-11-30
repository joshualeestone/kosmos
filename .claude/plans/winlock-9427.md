# winlock-9427: a Windows mkdir refusal on the lock is waited out, not answered "cannot access"

Card: kosmos#9427. Seen twice on the Windows runner: a child of the #1782 test exited 1 with "we could not get
exclusive access to that agent's tokens" at about 250 ms with a 5000 ms lock wait. Only filelock.js's non-EEXIST
mkdir branch gives that answer, and it gives it at once.

## Change
- engine/filelock.js: on win32, EPERM / EACCES / EBUSY from the lock's mkdir is waited out (20 ms spins), bounded by
  the caller's wait and by WIN_REFUSED_MS (1 s) of UNBROKEN refusals; a held lock (EEXIST) restarts that bound. Out
  of time after a lock was seen held answers busy; otherwise cannotAccess. cannotAccess now carries `code`.
- engine/sendertoken.js: mint's refusal says that code, as its write refusal already does.
- Every other platform and code: answered at once, as before.

## Rejected
- Retrying on every platform: EACCES on a Mac is a real refusal, and callers run on the board's thread.
- Retrying to the caller's full wait: an unwritable folder on Windows would hold the board for 2 s or more per call.
- Counting the refusal as busy in the test only: a real launch loses its mint on Windows.

## Weakest premise
That the errno is one of the three (measured below on the hosted Windows runner, or not, see there).

## Mutants (each red)
no retry, retry on every platform, no bound, ignores the caller's wait, held does not restart the bound, no busy
answer, drops EBUSY, no code, mint drops the code.
