# musewin-9820: #9817 on Windows (a Muse agent whose conversation Meta refuses)

**Posture:** production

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

## Review round 1 (blind)
- W1 (fixed): a restart with no kept refusal sent nothing, so after "Start a new conversation" the card stayed blocked (the Mac main() sends idle at every start). Now museStartup sends an automatic idle when, and only when, the agent's standing report is one of the Muse front's two automatic blocks (selfreport.isMuseFrontBlock, now exported); every other start is unchanged, so no other Windows Muse start gains a report. Tests: the set-aside restart says idle over a conversation_refused block; a turns_failing block left standing is cleared; controls: nothing standing -> nothing sent; a block the agent filed itself -> nothing sent. Both fail against round 0.
- W2 (fixed): musefront.makeReporter spawned the bridge without windowsHide; now set (no effect off Windows). Test through its spawn seam; fails against round 0.
- NIT (fixed): a throw after a turn's count in .then made .catch count it again; guarded with museCounted.
- NIT (tests added): a thrown turn, a stop during a failing run, a queued message holding the report back, the held DM answer riding on the failing report, "new conversation" through the restarted supervisor itself.
- NIT (accepted, as on the Mac): the failing report is a separate process and the next idle in-process, so a very late failing report could land after a quick recovery's idle. The Mac has the same race between two spawned reports.

## Review round 2 (blind)
- W (fixed): a completed turn whose idle was held back by a queued message, then one failure or a stop with nothing queued, left a Muse block standing (the Mac's idle after a sub-failing turn ends it), still offering a button the board then refuses. Now a Muse turn ending short of a failing run, with nothing queued and no held answer, sends the idle when a Muse-front block stands (idleOverMuseBlock, also used at start-up). Test with control (no block standing -> nothing); fails against round 1.
- NIT (fixed): a start-up read error other than ENOENT (a passing lock) was read as "set aside"; now it leaves the card and the record alone (as musefront.refusedNow). Test via an EISDIR read; fails against round 1.
- NIT (fixed): the quota/stop guard test now sits between two failures, so it proves neither is counted nor resets the count.
Related + policy tests: 356, 338 pass, 16 skipped, the same 2 failing as on untouched main.

## Review round 3 (blind)
- W (fixed): a completed turn forgot the kept refusal only when this run's memory knew of it; after a start-up that could not read the saved conversation (round 2's rule), a stale refusal outlived a working turn. Now forgotten on every completed turn, as the Mac's forget(). Test; fails against round 2.
- NIT (fixed): a throw between a completed turn's result and its count made .catch count it as a thrown (failed) turn; the turn is now marked counted as soon as its result arrives.
- NIT (accepted, the Mac main()'s own rule): an unreadable refusal RECORD at start-up reads as none, so it is forgotten and an idle may go over a conversation_refused block; the next turn re-seals at once.

## Review round 4 (blind): converged, nothing above NIT
- NIT (noted): on Windows the supervisor kills a turn only in stop(), which returns before counting, so the personStopped arm cannot arise here today; its tests pin the Mac rule for when a person-initiated stop reaches a Windows Muse turn.
- NIT (accepted, the round-1 race): if the next turn's pump() threw synchronously after a counted turn, the catch path could send an idle just after that turn's failing report.
