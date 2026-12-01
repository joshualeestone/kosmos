# iosheld-9577: the iPhone update card shows a held manual offer instead of Up to date

Card: kosmos#9577, filed from #9560's review round 6 (2026-11-30). Claimed by Renet Tilley 2026-12-01 00:0x CST.

## Finished looks like
- `ios/Kosmos/UpdatesLogic.swift` reads `updateManual.held` (and a check answer's `manual.held`) into `State.manualHeld`.
- `card()` has an arm after the download arm (the page puts its held arm before download; one offer never carries both, since the board sends `held` only off win32 and `download` only on it): "Version X is out. " plus the board's sentence, with Check for Update and nothing that installs. That is the web card's held arm (#9560), so a phone and the board's own page say the same thing.
- Before this, a held offer fell through to the look arms and could read "Up to date" with a newer build out.

## Decided
- Based on main, not on #9560's branch: the phone only reads an optional field, so it builds and ships alone. Until #9560 merges, no board sends `held` and the arm is never reached.
- The sentence comes from the board (`held`), not from the phone's Words, because the board decides which of its two sentences applies.
- "is out." is written inline, not as a Words entry: the "words are the board page's own" check would pin it to web/index.html, and the page's held arm is on #9560's branch, not on main yet.

## Weakest premise
That #9560 ships the `{ version, held }` shape as it is now. If its review changes the field name, this arm goes quiet again (it falls to the look arms, as before), so nothing breaks; it just stops helping.

## Measured
- ios/LogicTests/run-updates.sh (the only runner that compiles UpdatesLogic.swift): PASS 124/124, through queued-heavy, 00:32 CST.
- Mutant (the held arm disabled, a copy given to run-updates.sh): FAIL 1 of 124, "a held offer says the version and why", 00:55 CST.

## Review (challenge loop, 1 round, converged: NITs only)
- Fixed: the arm-order sentence above, which claimed the page's order.
- Not done, recorded: no case runs a held offer through `checked()` (the Check answer); it shares `manual()` with `state()`, which the held case covers.
- Noted: while a Check runs, a held card keeps its line rather than "Checking.", as the command and download arms do and as the page's held arm does.
