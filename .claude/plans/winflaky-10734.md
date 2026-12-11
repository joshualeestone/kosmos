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
- Change: a read with no answer waits on the check itself (landedcheck.checkTask shares a running check or returns
  its cached answer), then reads again; each failure says what each read saw.
- Not a product fault: the page shows the answer on its next read, as the route's comment says.
- Checked: passes plain and with slowed git; a route that never sets the answer still fails, with the new message.

## #10735 engine/runners.win32-gemini-grok.test.js, Grok install
- Cause NOT measured (win32 only; cannot run here). Evidence: "timed out after 60000ms" at 73023 ms, so node's timer
  fired 13 s late: something synchronous held the event loop (the fixture compresses an 80 MB node.exe and runs
  tar.exe -czf synchronously). The shard was busy (remote.test.js took 227 s).
- Change: a timeline of fixture steps, install phases and event-loop stalls over 1 s. A time-out shows only node's own
  words in the failing-tests section (measured: neither stderr nor t.diagnostic reaches it), so the next test fails
  only when the Grok test was cancelled, with the timeline as its message. Intervals are unref'd.
- Checked: node --check; the Mac run (win32 tests skip); a scratch copy of timeline() with a forced time-out and a
  1.5 s synchronous step prints both. The real Windows run is the PR's Windows CI.

## #10733 server.attachment-stream-6734.test.js, upload exactly at the cap
- Cause, measured: the sender is the same process, so raw arrayBuffers counts chunks not yet collected. Mac: raw 8 to
  16 MB while held after a collection is 0 to 2 MB.
- Change: a reading per 8 MB sent, collection first (12 readings at any speed); raw still printed; 48 MB unchanged.
- Checked: three passes; a board that keeps every chunk reads 95 MB and fails.

## Weakest premise
#10735 is diagnosis only: if the slow step is in the product's install (tar, the expand, the prove), that is a
product question and gets its own card once the timeline names it.
