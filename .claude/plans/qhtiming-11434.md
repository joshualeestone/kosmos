# qhtiming-11434: quiet-hours tests start quiet hours on cue, not on a timer

Addresses kosmos#11434. Test-only; no product code changes.

## The problem

Five #11242 tests in server.quiethours-11233.test.js started quiet hours one second (START) after
quietStartingIn() moved the module's clock. Every reply made "before quiet hours" had to finish in
that second. On a loaded Windows runner they did not, so two tests failed at their fixture steps
(#11423, runs 50141333300 and 50156871926).

## The change

A new helper, quietStartingOnCue(), stands the module's clock ten minutes before the start until
the test calls begin(), then jumps it one millisecond past the start. end() ends them as before.
phonenotify reads its clock when it decides a push (it has no start timer), so begin() needs no
recheck. The five tests that used quietStartingIn(START) now call begin() at the moment they used to
wait for. The Mac-in-use holds are lengthened so they still end inside quiet hours, and the Mac test
waits for the held count by polling (until()) instead of a fixed START + 700.

quietStartingIn() stays: the badge test calls it with 0 (quiet hours already begun).

## Proof

A 1.1 s stall added after setup in the two named tests: the old file fails both with the card's
exact fixture messages; the new file passes both. The whole file passes 24 of 24 on this Mac.

## Real timers that remain, and how a lost race now reads

Two real timers still run before begin(): the gathering window (LATE_WINDOW, 3 s from an agent's
first reply) and the Mac hold (started by the server while it answers the reply). A runner slow
enough to outlast either before begin() would still fail, but each converted test now asserts,
just before begin(), that neither ran out (nothing sent early; for the silent Mac drop in the last
test, the elapsed time under the hold), so a lost race fails as a "fixture:" step, never as a
product assertion or a vacuous pass. The Mac holds are 3000 ms and 2800 ms (the second must end
before atEnd()).

## Weakest premise

That the Windows runner is never slow enough to outlast those windows across the four replies of the
last test. If it is, the fixture step will say so, and the windows can be widened.
