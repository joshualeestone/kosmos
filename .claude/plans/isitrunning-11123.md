# isitrunning-11123: no verb on either computer asks "Is it running?" after a cut or a reset

Cards: kosmos#11123 (Windows verbs) and kosmos#11122 (Mac post's exit code), one PR at Splinter's ask (2026-12-14 18:15): "no verb on either computer says 'Is it running?' after a cut or a reset". Stacked on `wincut-11119` (PR #11127), which fixed `kosmos reply`; rebased onto main once #11120 and #11127 merge.

## Windows: one case in ctx.unreachable, for every verb
`tools/windows/kosmos-cli.js`. Every verb that cannot get an answer ends in `ctx.unreachable(what)`, which already reads how the last call failed (not proven, timed out, refused). A failure after connecting (call() reports `notConnected: false`: a reset, a body cut off, or a failure it cannot place before connecting) had no case of its own and fell through to "We could not reach Kosmos to ... Is it running at ...?".
- call() records `lastNotConnected`.
- unreachable() has a case for it, after the not-proven and timeout cases: "Kosmos did not finish answering, so we could not <what>." A read adds "Try again in a minute." and exits 1 (it changed nothing). A write adds "It may still have happened: check before doing it again." and exits 3, the Windows CLI's code for a maybe.
- `task close` of several tasks keeps its own words for a lost close, which are install/kosmos's (cli.task-close-many-7412 holds the two to one sentence). A cut there now exits 3, as a single close does; a timeout keeps exit 1, as a single close's timeout does.
- A verb whose timeout says "running it again is safe" passes `{ safeAgain: true }`, so a cut says the same (twelve call sites: task changes, mark, project pause and mark, reply-channel, role, record, record set, report check).
- `claim`: a cut is a maybe that says to run the same command again (it says whose the post is), as its timeout does. `msg --status` is a read, so its cut says try again and exits 1.
- In a many-task close, a close that may have happened is exit 3 even beside a refused one.
- The final "Is it running?" is left for a failure that never connected and was not refused (ENOTFOUND and the other connect-phase codes).

## Mac
`install/kosmos`, cmd_post (#11122): after the one retry, a cut answer again (curl 18, 52, 56) exits 3 with a maybe copy, as cmd_reply does since #11119; anything else not sent exits 1. The Mac never asked "Is it running?" after those codes: `say_unreached` already gives them the busy wording.

## Tests
- `tools.windows-kosmos-cli-busy-4466.test.js`: a reset on a read (room: exit 1, try again), on two writes (report, react: exit 3, check first), and on the second of three task closes (exit 3, the rest not tried; the same close timed out stays exit 1). None says "Is it running".
- Its CONTROL and `tools.windows-kosmos-cli-community-4330.test.js`'s "unreachable" arm used a bare fetch failure with no cause as the stand-in for a board that is off. The new unreachable() case makes that shape a maybe (it cannot be told from a cut, as #11119 decided for reply), so both stand-ins carry ENOTFOUND, a board never reached, and still assert "Is it running". The CONTROL's name says so.
- `cli.task-close-many-7412.test.js` and nine other files that drive a cut through both CLIs pass unchanged.
- `cli.busy-health-4466.test.js`: post cut twice, and cut then refused, now assert exit 3 (they asserted only "not 0").
- Round 2's arms: reply-channel cut (exit 3, rerun is safe), claim cut (exit 3, run it again), msg --status cut (exit 1, try again), a cut close beside a refused one (exit 3).
- Mutants: the unreachable() case removed fails three Windows arms; the close loop's cut case removed fails its arm; Mac post back at exit 1 fails two tests; each round-2 fix removed fails its arm.

## Not in this PR (kosmos#11125)
- The Mac's other write verbs (report, react, a task message with no send id, and more) exit 1 after a cut with the busy "may still have happened" words; their Windows twins now exit 3. A deliberate split until the Mac side is done.
- A cut in a many-task close exits 3 on Windows and 1 on the Mac, with the same words.
- A Windows write that TIMES OUT through ctx.unreachable says "It may still have happened" and exits 1 (pinned by the #4466 report test); a cut write exits 3.
- On the Mac, curl 8, 55 and 92 still reach say_unreached's last case. Widening the list was tried and reverted in review: msg and notice decide those codes on their own, and that needs one decision for every verb.

## Weakest premise
That `notConnected: false` means the request may have gone. call() sets it true for every refused, not-proven, redirected and connect-phase shape; anything else (including an error with no cause code) reads as a cut, which on a write is a maybe. That errs toward "check first, do not send it again".
