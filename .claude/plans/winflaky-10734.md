# winflaky-10734: three tests red once on Windows CI (kosmos#10734, #10735, #10733)

Splinter, 23:40 CST 2026-12-10: replace a wait on time by a wait on the event; where the cause is not known, make the
test print what it last saw; never only raise a limit; a real product fault gets its own card. Merged after the
0.8.57 freeze.

Finished looks like: each test no longer depends on how busy the machine is, or, where the cause is not measured,
its next failure says where the time went. No time limit raised.

## #10734 server.builtcommit-7508.test.js, slice 2 route
- Cause, measured: the Tasks route answers after at most 1.5 s (LANDED_WAIT_MS, by design) and a check still running
  lands on the next read. With every git call 0.6 s slower the test fails exactly as on CI: the read after the cache
  is cleared has no answer (the CONTROL read before it passes because the open-task read already started its check).
- Change: a read with no answer waits on the check that read started (landedcheck.checkTask with budget { left: 0 }
  joins a running check or reads a cached answer, and never starts one), then reads again; each failure says what each
  read saw.
- Not a product fault: the page shows the answer on its next read, as the route's comment says.
- A read with no answer must have taken at least 1.4 s (the route's wait; a slower machine only makes it longer).
- Checked: passes plain and with slowed git. Perturbed, each fails with its own message: a route that never sets the
  answer, a route that never starts a check (its budget set to 0), and a route that stops waiting (LANDED_WAIT_MS 0).

## #10735 engine/runners.win32-gemini-grok.test.js, Grok install
- Cause NOT measured (win32 only; cannot run here). Evidence: "timed out after 60000ms" at 73023 ms, so node's timer
  fired 13 s late: something synchronous held the event loop (the fixture compresses an 80 MB node.exe and runs
  tar.exe -czf synchronously). The shard was busy (remote.test.js took 227 s).
- Change: a timeline of fixture steps, install phases and event-loop stalls over 1 s, printed once as a MEASURED line
  (tools/windows-tests.js copies those into the CI log, on a pass too, so a slow pass shows before the next red): when
  the test ends, or when a time-out cancels it, whichever comes first. node also aborts the signal on a normal end
  (measured), which is why the line is said once. Intervals are unref'd.
- Checked: node --check; the Mac run (win32 tests skip); a scratch copy of timeline(): a pass prints one "ended" line,
  a forced time-out one "cancelled" line, each with a 1.1 s synchronous stall. The real Windows run is the PR's CI.

## #10733 server.attachment-stream-6734.test.js, upload exactly at the cap
- Cause, measured on a Mac only: the sender is the same process, so raw arrayBuffers counts chunks not yet collected.
  Mac: raw 8 to 16 MB while held after a collection is 0 to 2 MB. Windows' 49 MB is taken to be the same effect.
- Change: a reading per 8 MB sent, one when the sender ends and one when the board answers, each after a collection
  (14 readings at any speed); raw still printed; 48 MB unchanged.
- Checked: passes; a board that keeps every chunk reads 95 MB and fails; a board that reads the whole file back when
  the upload ends reads 100 MB and fails.

## Not covered, stated
- #10734: nothing asserts that the route answers within its 1.5 s (an upper bound). The old test did not either (a
  route that waited for every check got its answer and passed); a timing assertion would bring back the machine-speed
  dependence. The lower bound (it waits at all) is asserted.
- #10733: readings come at 12 points (each 8 MB sent), so a board holding a short burst over 48 MB between two
  readings would not be seen; one holding the upload is (95 MB, measured).

## Weakest premise
#10735 is diagnosis only: if the slow step is in the product's install (tar, the expand, the prove), that is a
product question and gets its own card once the timeline names it.
