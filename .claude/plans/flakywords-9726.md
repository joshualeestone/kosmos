# flakywords-9726: the FLAKY line keeps a failure's whole message (kosmos#9726)

**Problem.** PR #11599 put an event log at the end of the A11yScrollUITests failure message. A test that fails and passes
on its retry leaves only the `FLAKY` line that ios/tools/ui-sample.sh prints, and that line was cut at 200 characters,
before the events. Every one of the four A11yScroll failures between 2026-12-19 17:42 and 2026-12-20 13:00 CST was of
that kind, so the log would never have reached anyone.

**Change.** The cut moves from 200 to 2000 characters. The longest message the app can write is under 1,500.

**Not changed.**
- The red-run path: it already prints the whole message.
- `UI-NOTE` lines keep their 200: they are many, and the FLAKY line carries what a failure needs.
- ios/tools/ui-flaky-count.sh reads only the test's name from the line.

**Test.** tools/test-ui-flaky-words-9726.sh lifts `flaky_report` from the script and runs it on a message as long as the
app can make. It fails on main's script (UI_SAMPLE points it at another copy) and passes here.
