# grokfixture-10735: the Grok install test times the install, not its fixture

Card: kosmos#10735 (Windows CI: the Grok install test timed out once at 60 s; it usually takes about 4).

## Measured (2026-12-12)

The timeline added by #10744 is printed on every Windows run. Twelve green Windows runs of main:

- the fixture (to "hashed"): 1591 to 2481 ms on eleven runs, 18156 ms on run 49022465613; on that run writing the
  42 MB brotli file took 13.5 s and tar.exe 3.8 s (event loop held 21436 ms)
- from "hashed" to "settled" (the download copy and the install): 1734 to 2698 ms on the eleven, 5310 ms on the
  slow one

So on a slow runner most of the time goes to the test's own fixture (writing a brotli copy of node.exe, about
42 MB, then tar.exe), not to the install the test is about; the copy and the install slowed too, but stayed near
5 s. Both reds on the card predate the timeline: the
first report's 73 s (run 48366908781), and the 60 s time-out on PR #10475 (run 48794150816, whose base, checked,
does not contain #10744). They print no timeline, so they are taken to be the same effect, not measured.

Also measured (node 26, locally): --test-timeout applies to a before hook, and a hook's own timeout option
replaces it (CI's Windows job pins node 26; v26.15.0 in its log); a top-level before registered after some tests still runs before the first test.

## The call

Build the Grok fixture in a Windows-only test.before with a 10-minute budget, with tar.exe run asynchronously
and boxed at two minutes. The test's 60 s then times only the download copy and the install. The setup prints its own MEASURED line
(and opens the test's line, on its own clock). An error in the hook is kept, and the Grok test fails at once
naming it; the hook running out of its own budget would still fail the whole file, as any timed-out hook does.

Rejected: raising the test's own limit (the card: a longer limit alone is not the fix unless the measurement
says so; here the measurement says the slow part is setup, so setup gets the budget, not the install).
Rejected: a smaller stand-in exe (prove runs it with --version, and node.exe is the only one on hand).

Weakest premise: that a slow fixture step is runner load (disk or scanning a new 42 MB file), not something
that would also slow a real install. The install's own phases stayed at about 2 s on the slow run, which
supports it.

Also: the test's download stand-in copies with fs.promises.copyFile instead of a synchronous read and write, so the
42 MB copy no longer holds the event loop (it stays inside the test's time; 5.3 s on the slow run).

Not changed: the Gemini tests keep the synchronous winFixture (their fixture is a few bytes).

## Tests

Windows only, so it runs on the PR's Windows shards. On a Mac the file passes with the win32 tests skipped.
