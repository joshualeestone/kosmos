# musewin-9820: #9817 on Windows (a Muse agent whose conversation Meta refuses)

## Finished looks like
1. Two failed Muse turns in a row on Windows report blocked `provider api (turns_failing)`; a completed turn's idle clears it.
2. Meta's refusal of the conversation (muserun `refused: 'sealed'`) reports blocked `provider api (conversation_refused)` at the first turn and is kept (`musefront.keepRefused`), so the page offers "Start a new conversation".
3. That offer works on Windows: the board route's `setSessionAside` renames the saved conversation, and the restarted supervisor's first turn makes a new one.
4. A restart over a refused conversation reports it blocked at once, never Idle.
A test for each, with a control.

## Shape (decided)
- No new mechanism: the supervisor keeps the Mac front's count and rules (musefront.createFront, #9817 and reviews 1-5) for `runner === 'muse'` only, and reports through the Mac's own reporter (`musefront.makeReporter`, bridge event `KosmosTurnsFailing`). The idle that clears it is the existing Windows idle (kosmos-report-hook Stop, auto), which selfreport already lets clear these two kinds.
- `win32muse.runMuseTurn` passes `refused` ('sealed' | 'quota') and `personStopped` through.
- Start-up reads the saved session id WITHOUT making one (a set-aside conversation leaves none) and reports a kept refusal for it; any other record is forgotten (the Mac main()'s rule).
- A single failed turn still sends nothing of its own on Windows (unchanged, #5948); only a failing run reports.

Rejected: kosmos-report-hook's StopFailure path (it would give the kind but not the sealed reason text or the bridge's `final` carry, and the board's "Start a new conversation" keys on the bridge's exact `on`); a Windows-only reporter (a second copy of the bridge's words).

Weakest part: the default reporter spawns `node agy-report-bridge.js` from the supervisor; that path is the Mac's and is board-proofed there (bridges.board-proof-1765), but on Windows it is exercised only by #9817's bridge tests, not by a live Windows agent here. Meta's real refusal is unmeasured (no Muse sign-in until #9817's warning ships); tests use the recorded refusal words #9817's tests use.

What would change my mind: a live Windows run where the bridge's report does not land (then report in-process through kosmos-report-hook's deliver instead).

## Tests
`engine/win32codexsup.musesealed-9820.test.js` (9 tests). Against origin/main's two files: 7 fail, the 2 guard tests (quota/stop not counted, Codex untouched) pass on both.
Related + policy tests on this box: 278 tests, 261 pass, 15 skipped, 2 fail, both failing identically on untouched main: `musefront.failing-9817` "kept for its session only" asserts mode 0600 (Windows reports 0666), and `win32musesignin.test.js` hits EPERM in its temp folder on this box.
