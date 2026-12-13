# grokfixture-10735: the Grok install test times the install, not its fixture

Card: kosmos#10735 (Windows CI: the Grok install test timed out once at 60 s; it usually takes about 4).

## Measured (2026-12-12)

The timeline added by #10744 is printed on every Windows run. Twelve green Windows runs of main:

- end of tar.exe -czf (fixture): 1546 to 2407 ms on eleven runs, 18080 ms on run 49022465613 (event loop held 21436 ms there)
- install settled after the fixture: 1.4 to 2.2 s on all twelve, including the slow one

So on a slow runner the time goes to the test's own fixture (a brotli copy of node.exe, about 42 MB, then a
synchronous tar.exe), not to the install the test is about. The 73 s red (run 48794150816) tested a main from
before #10744, so it has no timeline; it is taken to be the same effect, not measured.

Also measured (node 26, locally): --test-timeout applies to a before hook, and a hook's own timeout option
replaces it; a top-level before registered after some tests still runs before the first test.

## The call

Build the Grok fixture in a Windows-only test.before with a 10-minute budget, with tar.exe run asynchronously.
The test's 60 s then times only the install, and its timeline line starts with the setup steps. If the
fixture was not built, the test fails at once naming the setup steps.

Rejected: raising the test's own limit (the card: a longer limit alone is not the fix unless the measurement
says so; here the measurement says the slow part is setup, so setup gets the budget, not the install).
Rejected: a smaller stand-in exe (prove runs it with --version, and node.exe is the only one on hand).

Weakest premise: that a slow fixture step is runner load (disk or scanning a new 42 MB file), not something
that would also slow a real install. The install's own phases stayed at about 2 s on the slow run, which
supports it.

Not changed: the Gemini tests keep the synchronous winFixture (their fixture is a few bytes).

## Tests

Windows only, so it runs on the PR's Windows shards. On a Mac the file passes with the win32 tests skipped.
