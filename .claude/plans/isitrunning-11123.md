# isitrunning-11123: no verb on either computer asks "Is it running?" after a cut or a reset

Cards: kosmos#11123 (Windows verbs) and kosmos#11122 (Mac post's exit code), one PR at Splinter's ask (2026-12-14 18:15): "no verb on either computer says 'Is it running?' after a cut or a reset". Stacked on `wincut-11119` (PR #11127), which fixed `kosmos reply`; rebased onto main once #11120 and #11127 merge.

## Windows: one change in ctx.unreachable, for every verb
`tools/windows/kosmos-cli.js`. Every verb that cannot get an answer ends in `ctx.unreachable(what)`, which already reads how the last call failed (not proven, timed out, refused). A failure after connecting (call() reports `notConnected: false`: a reset, a body cut off, or a failure it cannot place before connecting) had no case of its own and fell through to "We could not reach Kosmos to ... Is it running at ...?".
- call() now records `lastNotConnected` (true when the call was answered or never connected).
- unreachable() has a case for it, after the not-proven and timeout cases: "Kosmos did not finish answering, so we could not <what>." A read adds "Try again in a minute." and exits 1 (it changed nothing). A write adds "It may still have happened: check before doing it again." and exits 3 (a maybe).
- reply's and post's piped copy after unreachable() uses the maybe wording when that case applied (`ctx.lastCut()`).
- The final "Is it running?" is left for a failure that never connected and was not refused (ENOTFOUND and the other connect-phase codes): the board was not reached.

## Mac
`install/kosmos`.
- `say_unreached` gives the busy wording (and on a write "It may still have happened") for 8, 18, 28, 52, 55, 56 and 92: the curl codes that can come after the request went, as cmd_community's comment send already lists them. Before, 8, 55 and 92 fell to "Is it running?".
- cmd_post (#11122) and cmd_reply: those codes exit 3 with a maybe copy; anything else not sent exits 1.

## Tests
- `tools.windows-kosmos-cli-busy-4466.test.js`: a reset on a read (room: exit 1, try again) and on two writes (report, react: exit 3, check first), none saying "Is it running".
- Its CONTROL and `tools.windows-kosmos-cli-community-4330.test.js`'s "unreachable" arm used a bare fetch failure with no cause as the stand-in for a board that is off. That shape is now a maybe (#11119 decided it: it cannot be told from a cut), so both stand-ins carry ENOTFOUND, a board never reached, and still assert "Is it running".
- `cli.busy-health-4466.test.js`: post cut twice, and cut then refused, now assert exit 3 (they asserted only "not 0"); `say_unreached` for each of the seven codes on a write, with 6 as the control that still asks.
- Mutants: the unreachable() case removed fails three Windows arms; post back at exit 1 fails two Mac tests; say_unreached back to the old codes fails the seven-code test.

## Not in this PR (on #11125)
- A write that TIMES OUT through ctx.unreachable says "It may still have happened" and exits 1 (pinned by the #4466 report test). Left as is: it is a timeout, not a cut, and changing it moves a pinned exit code on many verbs.
- On the Mac, other write verbs that call `say_unreached ... write` and then exit 1 for any code (a task message with no send id, for one) still exit 1 after a cut, with the maybe wording.

## Weakest premise
That `notConnected: false` means the request may have gone. call() sets it true for every refused, not-proven, redirected and connect-phase shape; anything else (including an error with no cause code) reads as a cut, which on a write is a maybe. That errs toward "check first, do not send it again".
