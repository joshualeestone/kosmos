# waitknob-9574: a test setting for the board-up wait's tries (kosmos#9574)

**Measured (alone on the mini, spec reporter):** cli.sandbox-4636's `#4655 CONTROL` 39.3 s -> 5.7 s, `#4655 only a Mac
is refused` 19.8 s -> 2.8 s. The file runs 36 tests, 35 pass, 1 skipped (the full-accept-queue test, skipped for this
machine both before and after). cli.busy-health-4466 60/60 and tools/test-start-waits-for-starting-board-6586.sh pass.

**The change.** `_await_board_up` in install/kosmos reads KOSMOS_BOARD_UP_TRIES (digits only, clamped to 3..30;
default 30). The two tests above ask only whether a start LAUNCHED, and their stub never passes the health check, so
they set it to 3. A pin test checks the digits-only case, the floor, the ceiling, the loop's use of the clamped count,
and that nothing else reads it. Three mutants (floor 1, loop back to 30, digits check dropped) each turn the pin red.

**Why the floor is 3.** The sandbox stop needs two unreachable readings in a row; a floor of 3 keeps that path reachable.

**Rejected.** Fewer tries for everyone; a stub that passes the health check (another path); `_await_recorded_board`
(no measured slow test waits there); the Windows CLI (the sandbox tests are Mac-only, and no parity test pins these
names); busy-health's 25.8 s and 31.7 s tests (their subject is a timeout).

**Weakest premise.** That nothing after the wait matters to the two tests' asserts; they read only the launch line and
the absence of the refusal words, and they pass.
