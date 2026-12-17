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

## Weakest premise

That the Windows failures were only this race. If the runner is slow enough to outrun LATE_WINDOW
(3 s) between replies, a test could still fail; that would show as a product assertion, not a
fixture step.
