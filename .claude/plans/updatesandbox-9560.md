# updatesandbox-9560: a board updates an install only when that install's board.pid names it

Card: kosmos#9560 (found building #9559). Splinter claimed it for me 23:0x CST 11-30. Was stacked on restartsandbox-9559 (#9567); rebased onto main 9dd442cb7e at 03:5x CST 12-01 after #9567 merged.

## Finished looks like
- `engine/update.js` `installIsThisBoards()`: on Mac and Linux, the install the update would run setup.sh against (`installedHomeAsInstalled()`, passed to the installer as `$9`) must have a board.pid naming this process. Otherwise the press is refused (`selfInstallRefusal` returns `OTHER_BOARD_NO_UPDATE`, which `beginInstall` throws before the spawn) and the automatic path does not start (`autoInstallWouldStart`).
- A person's own board updating itself passes by design: its install's board.pid names it.
- Shipped shape on the card (settled at review round 5; rounds 1 and 2 below are superseded): for another board's install, or one with no board.pid, there is no [Update] button and no Linux command. `manualOffer` returns `{ version, held: <sentence> }`, the card says "Version X is out." plus the sentence beside Check for Update, and the toast shows a no-action chip. The automatic path writes one board-log line per board life when this alone holds it back. iOS: #9577.

## Decided
- The same direct question as #9559 (would this act change something that is not this process's own?), through `boardPidIn`, which this branch extracts from #9559's `pidNamedFor` in engine/boardrestart.js so both read board.pid the same way, not a copy.
- The real lookup only: a test that injects an install root through setInstalledRoot is asking for that root (117 existing test calls rely on that). `setInstallOwnerCheckForTests(true)` turns the check on for an injected root; excused as a seam in engine.reachable.test.js.
- win32 is not read here: its bundle and schtasks are #9557's (Homer's lane).
- No install beside the code (a source checkout): this gate passes and the existing gates refuse, as before.

## Weakest premise
The same as #9559's: every way a person's installed board is started writes its own pid to board.pid (both install/kosmos start paths do; measured on this Mac 23:12 CST, after a real restart).

## Measured (before the challenge loop)
- engine/update-owner-9560.test.js (8 tests at round 3):
  - automatic: another board's install, or no board.pid, is never updated; CONTROL: its own board updates it.
  - The press on darwin and linux is refused with the sentence; CONTROL: its own board may press.
  - The real wiring stops at this refusal before the spawn gate; CONTROL: its own board reaches LIVE_EXECUTION_REFUSED.
  - Injected roots are left alone by default.
- Mutants, red, restored: press gate dropped (3 fail); auto gate dropped (1 fail).
- The 25 test files that inject an install root, plus this file and #9559's: 671 tests, all pass (engine.reachable after its seam excuse: 8/8).
- Not yet: challenge loop, yarn test:pre-pr.

## Review round 1 (2026-11-30 23:3x)
- The refusal no longer points at "the install line": on this card's scenario that line installs into the person's install, the thing the gate protects. It now says to update from the board that owns the install.
- Round 1 hid the [Update] button and the Linux command for another board's install. Round 2 showed hiding the button makes the card say "Up to date" with a newer build out (a definite false answer), so the button stays and its press gives the sentence; only the Linux command line is hidden, since running it would update the other install. Tests: the Linux command is absent, the offer is present, the press gives the sentence; removing either line reds a test.
- setInstalledRoot has no production caller (git grep, 11-30), so the owner check is always on outside tests.
- Not tested, deliberately: the win32 skip (win32 has its own lane, #9557) and the no-home arm (with no install beside the code, installedRoot is null and the other gates refuse first, so no test can tell this arm from them).

## Review round 3
- No readable board.pid now gets its own sentence ("cannot confirm that this board is the one that runs it"): a person's own board can lose its board.pid (setup.sh names that case), and "belongs to a different board" would be false there.
- The automatic path checks ownership last and writes one board-log line per board life when that check alone holds a ready install back, so an auto-update that stops on this gate is visible.
- Deferred: a reused pid (the person's board died leaving a stale board.pid, and a sandbox board later gets that pid). Very unlikely; install/kosmos's kosmos_start_token (pid plus start time) is the tightening if it is ever needed.

## Review round 4
- The no-board.pid sentence names the next step: restarting Kosmos records board.pid (install/kosmos PIDFILE, written by both start paths), then update again. The card keeps the offer in this case, so the person sees the version and gets that sentence on the press, not silence.
- autoInstallWouldStart stays a pure question (refresh asks it about the pause); the one-time line is written from maybeAutoInstall through autoLog, the board-log writer #8421 already uses.

## Review round 5: the card, settled
- Rounds 1, 2 and 5 found each of the two simple shapes false: no offer reads "Up to date" with a newer build out; the [Update] offer opens a confirm saying Kosmos closes while it updates, then refuses. So the case is a third shape, a manual offer with no action: { version, held: <selfInstallRefusal's sentence> }. The card says "Version X is out." plus the sentence, the button stands down; the toast shows the existing no-action chip. Rejected: changing the confirm's body for this case (the toast would still say "An update is available [Update]").
- The no-board.pid sentence now says "Starting Kosmos from this install records that, and that board can then update it", which holds from the person's own board and from a sandbox board alike.
- Weakest premise: a person's own board that lost its board.pid also loses the Linux command line (it gets the held line instead). Rare (both start paths write board.pid), and the sentence names the way back.

## Review round 6
- The held card arm keeps the Check for Update button (act check), so keyboard focus is not dropped to the page; it installs nothing.
- The held toast chip has its own words, local and remote: "A newer version is out, see Settings, Updates" (no "Install"). Its key names held, so the chip repaints when the same version stops being held.
- iOS: UpdatesLogic.swift does not read the held shape and can fall to "Up to date". Filed as #9577 (claimed by me), kept out of this PR: a phone viewing a sandbox board or a pid-less board is rare, and the Swift side needs its own LogicTests runners.
- Deferred: the sentence's "from here" read over Kosmos+. "This board" still names the board the phone is viewing, so it stays true remotely.

## Review round 7
- The no-board.pid sentence names no remedy. Two remedies were tried and both were false somewhere: "Restarting Kosmos records it" (kosmos start returns early when a healthy board answers, so it writes nothing), and "Quitting and opening it again" (kosmos stop finds the board only through board.pid, install/kosmos running_pid, so it may not stop a board with none). The sentence now says only what is known: no board is recorded as running the install, so this board leaves it alone. Weakest premise: a person's own board in that state has no in-app way back; how it lost its board.pid is the real bug, and this card does not cause it.
- Kept, deliberately: Linux does not show the terminal command for the no-board.pid case. On the card's own scenario (a sandbox board while the person's board is stopped, so no board.pid) that command, shown on the sandbox's card, would update the person's install.
- manualOffer reads the owner once and picks the sentence from that answer (ownerRefusal), so a board.pid changing between two reads cannot give a held offer with no sentence.

## Review round 8 (last, by the 8-round usage rule; no BLOCKER open)
- Fixed: installOffer's docblock names the owner gate; the no-board.pid sentence says "this board" so "it" is not ambiguous; the shipped card shape is stated under Finished looks like.
- Not acted on, recorded: a person's own running board that loses its board.pid has no in-app update (the weakest premise above). No concrete trigger was found; how a live board loses board.pid would be its own bug, and no card is filed for it on speculation.
