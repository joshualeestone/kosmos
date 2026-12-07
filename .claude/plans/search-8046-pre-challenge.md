---
pre_challenge: true
method: challenge-loop
branch: search-8046
diff_hash: d6a8263b06c90b02d75af9e5b2c25f2315cb294ab6aa2eebe3fd7a7106f23717
validation: passed
subdir_audit: passed
timestamp: 2026-12-07T22:10:42Z
iterations: 16
converged: false
---

## [CHALLENGE-LOOP] Summary

**Two loops.** The first (6 iterations, below) converged on the branch before C2 part 1. After the rebase onto it,
new code (reply lines while searching) was reviewed in a second loop of 10 iterations, which ran past Splinter's
8-round cap with no BLOCKER open, so **converged: false** is recorded for the branch (see "Second loop").

Final validation (6j) after the rebase onto origin/android-shell-8046 4bc705b232 (#10388 merged; my patch
byte-identical before and after the rebase), on head 39e1fb8cf8: Gradle `:app:testDebugUnitTest` through queued-heavy rc 0,
57 suites, 787 tests, 0 failures, 0 errors (ChatSearchTest included); `validation_log_run_or_skip` PASSED,
hash=d6a8263b06c9 (the diff_hash above), SCOPED pre-pr 497 tests, 496 pass, 0 fail, 1 skipped; subdir audit exit 0.
Device check of the reply lines on a read-only AVD on 5600, no account signed in (evidence README, shots 15 to 18).

**Iterations:** 6 (models alternated: 1 opus, 2 sonnet, 3 opus, 4 sonnet, 5 opus, 6 sonnet)
**Converged:** Yes (iteration 6: no NEW finding after deduplication; no ASKED finding)
**Total findings:** 30 (0 BLOCKERs, 12 WARNINGs, 2 CONVENTIONs, 16 NITs)
**Fixed:** 7 actionable (plus 6 NITs taken) | **Deferred:** 6 actionable | **Asked (awaiting user):** 0

Scope: the PR base is the side branch android-shell-8046; reviewers diffed against origin/android-shell-8046. The
diff_hash above is taken against origin/main, the gate's default branch (as on every android-shell-8046 PR).

Rebase: after the loop, the branch was rebased from 96b4de158e onto origin/android-shell-8046 3bb6dddbbf (#10373,
slice F, merged; it touches ChatHost and push files, none of this branch's). No conflict; `git range-diff` shows every
commit's patch identical (`=`). Rerun on the rebased code head cf8b98d727 through queued-heavy: Gradle rc 0, 56 suites,
775 tests, 0 failures, 0 errors (ChatSearchTest included); `validation_log_run_or_skip` PASSED, hash=91419c8f35d1 (the
diff_hash above; it moved only because the base did), SCOPED pre-pr 497 tests, 496 pass, 0 fail, 1 skipped; subdir
audit exit 0. The figures under "Final validation" below are from before the rebase.

Final validation (6j), on head 0d65d3b6e6:
- Gradle `:app:testDebugUnitTest` through queued-heavy: rc 0, 55 suites, 767 tests, 0 failures, 0 errors;
  ChatSearchTest ran (14 tests).
- `validation_log_run_or_skip` PASSED for stack=typescript hash=b2283325bc3d (the diff_hash above). Its pre-pr is
  SCOPED (kosmos#9486): 497 tests, 496 pass, 0 fail, 1 skipped. CI is the full run.
- Subdir CLAUDE.md audit exit 0.
- Device check (android/evidence/search-8046/README.md): read-only AVD on 5600, no account signed in, on a10a9f181d
  (the code; later commits add only evidence and this file).

### Per-Iteration Breakdown

#### Iteration 1 (opus)

- [WARNING] ChatScreen.kt onSend: sentWhileSearching set before Chat.submit decided, so a too-long, held or failed send showed the line --> FIXED (ChatSearch.sending inside submit's send; test theSentLineOnlyForAMessageThatWent over the real Chat.submit)
- [WARNING] ChatSearch.kt view: a newer reported ask dropped by the words took the live ask's buttons away --> FIXED (guards split: buttons follow the live ask, the asking line separately; test aNewerReportedAskDroppedKeepsTheLiveAsksButtonsButNotTheAskingLine)
- [NIT] ChatSearchTest deny-only assertion could not fail --> FIXED (fixture plus naive control, aDenyOnlyNoNeverMovesToAnOlderAsk)
- [NIT] ChatSearch.kt: a person's answer filtered out drew "answer here" under an answered question --> FIXED (asking needs every person row after the ask; test aPersonsAnswerDroppedTakesTheAskingLineAway)
- [NIT] ChatScreen.kt: view recomputed on each composer keystroke --> FIXED (remembered)
- [NIT] TopBar: magnifier shown with no thread --> FIXED (hidden until a conversation is read)
- [NIT] ChatSearch.kt: a failed send hidden while searching --> DEFERRED: iPhone parity, named in the plan

#### Iteration 2 (sonnet)

- [WARNING] ChatScreen.kt key(...): remount could restore a stale saved place --> DEFERRED: measured on device (evidence shots 08, 10 land at the newest message)
- [WARNING] ChatSearch.sending: a cancelled coroutine keeps the flag --> DEFERRED: the send runs on ChatPollers.scope and completes, so the line is true
- [WARNING] NoMatch drawn over an empty Conversation --> DEFERRED: no rows drawn, the live region announces
- [NIT] ChatSearchBar had holder style --> DEFERRED (style)
- [NIT] ChatScreen.kt BackHandler import order --> FIXED in iteration 4
- [NIT] ChatSearch consts camelCase --> DEFERRED: matches Chat.maxMessage and Chat.tooLongLine

#### Iteration 3 (opus)

- [WARNING] ChatSearch.kt view: an ask on an earlier page made live once pages fold into the rows (old permission drew "Answer it on your computer") --> FIXED (buttons and the asking line only where the latest read alone would draw them; tests anOldPermissionOnAnEarlierPageTakesNoAskingLineOrButtons, theLatestReadsOwnAskStaysLiveWithAnEarlierPageOpen, with naive controls)
- [NIT] nothingMatches filtered again on each recomposition --> FIXED (reads the remembered view)
- [NIT] keepsLast stricter than askingNow on a not-sent reply --> FIXED (documented as deliberate)
- [NIT] close cross a font glyph --> FIXED (drawn)
- [NIT] no Compose UI test for Back order and remount --> DEFERRED: measured on device (shots 05, 08, 10)

#### Iteration 4 (sonnet)

- [WARNING] ChatScreen.kt: the bar and its BackHandler outlive a cleared thread --> FIXED (search put away when the thread clears)
- [WARNING] key remount --> DUPLICATE of iteration 2
- [CONVENTION] ChatScreen.kt BackHandler import out of order --> FIXED
- [NIT] had flag after rotation --> DEFERRED (harmless)
- [NIT] earlier failed line hidden while the row is open --> DEFERRED (deliberate, tested)
- [NIT] no Compose wiring test --> DUPLICATE of iteration 3

#### Iteration 5 (opus)

- [WARNING] ChatScreen.kt: editing the words could raise a false "New messages" capsule or pull to the end --> FIXED (list keyed on ChatSearch.needle; measured, shot 09)
- [NIT] keepsLast hard to read --> FIXED (named parts)
- [NIT] comment said box, meant composer --> FIXED
- [NIT] TalkBack label said twice --> DEFERRED (the Back button's house pattern)

#### Iteration 6 (sonnet)

- [WARNING] key remount --> DUPLICATE of iteration 2
- [WARNING] earlier reset and answers-8046 reply heads --> DUPLICATE (the plan's own follow-up)
- [NIT] remember reruns on each poll --> confirmation, no change
- [NIT] empty field closes on the keyboard's Search --> confirmation, the documented rule
- [STRENGTH] plan present and matching the diff; no NEW finding after deduplication: CONVERGED

### Final Ledger


| # | Iter | Sev | Where | Finding | Status |
|---|---|---|---|---|---|
| 1 | 1 | WARNING | ChatScreen onSend | sent line set before submit decided | FIXED |
| 2 | 1 | WARNING | ChatSearch.view | newer reported ask dropped took live buttons | FIXED |
| 3 | 1 | NIT | ChatSearchTest | deny-only assertion could not fail | FIXED |
| 4 | 1 | NIT | ChatSearch.view | dropped reply drew answer here | FIXED |
| 5 | 1 | NIT | ChatScreen | view recomputed per keystroke | FIXED |
| 6 | 1 | NIT | TopBar | magnifier with no thread | FIXED |
| 7 | 1 | NIT | ChatSearch.view | failed send hidden while searching | DEFERRED (iPhone parity, in plan) |
| 8 | 2 | WARNING | ChatScreen key | remount stale place | DEFERRED (measured on device) |
| 9 | 2 | WARNING | ChatSearch.sending | cancelled send keeps flag | DEFERRED (send completes on poller scope) |
| 10 | 2 | WARNING | NoMatch | drawn over empty list | DEFERRED (no rows, live region) |
| 11 | 2 | NIT | ChatSearchBar | had holder style | DEFERRED |
| 12 | 2 | NIT | ChatScreen imports | order | DEFERRED, later FIXED (#16) |
| 13 | 2 | NIT | ChatSearch consts | camelCase | DEFERRED (house style) |
| 14 | 3 | WARNING | ChatSearch.view | earlier-page ask made live | FIXED |
| 15 | 3 | NIT | ChatScreen | nothingMatches refilters; cross glyph; rule comment | FIXED |
| 16 | 4 | WARNING | ChatScreen | bar outlives cleared thread | FIXED |
| 17 | 4 | CONVENTION | ChatScreen | BackHandler import order | FIXED |
| 18 | 5 | WARNING | ChatScreen key | false capsule on edit | FIXED |
| 19 | 5 | NIT | ChatSearch / ChatScreen | guard readability, comment | FIXED |
| 20 | 5 | NIT | ChatSearchBar | TalkBack label twice | DEFERRED (house pattern) |
| 21 | 6 | - | - | duplicates of 8 and the plan's answers-8046 follow-up | DUPLICATE |

## Second loop (after the rebase onto C2 part 1, #10388)

The rebase onto answers-8046 added code (reply lines while searching, `ChatSearch.Loaded`), so the branch was reviewed
again from scratch: 10 iterations, opus and sonnet alternating, reviewers diffing against origin/answers-8046.
**converged: false under Splinter's cap** (a challenge loop ends at 8 rounds unless a BLOCKER is still open; Liu Kang
m8850): rounds 9 and 10 ran past the cap with no BLOCKER open. As a fact, round 10 returned no NEW finding after
deduplication.

### Per-Iteration Breakdown (second loop)

#### Iteration 1 (opus)

- [CONVENTION] branch named trial-search-on-answers, so plan and proof lookup failed --> FIXED (work moved to search-8046)
- [CONVENTION] plan stale (Conversation untouched, reply lines "left to the rebase") --> FIXED
- [WARNING] key(needle) rebuilds Conversation per keystroke --> DEFERRED: lazy list lays out visible rows; button state lives in the poller's state
- [WARNING] sending: a cancelled or thrown send left the line set --> FIXED (try/finally; tests for throw and cancel)
- [NIT] evidence README predates reply lines --> FIXED (named; later shot, 15 and 16)
- [NIT] `reported` reused to take buttons away --> FIXED (comment)
- [NIT] had holder style --> DEFERRED (style)

#### Iteration 2 (sonnet)

- [WARNING] compiles? (reviewer did not build) --> confirmed by Gradle 787/0
- [WARNING] noThread could drop a search on a transient null --> DEFERRED: the poller outlives the screen, no null across a rotation
- [WARNING] reply lines not device-checked --> FIXED (shots 15, 16)
- [NIT] the two earlier-page guards unnamed --> FIXED (comment)
- [NIT] smart cast on state.thread --> FIXED (local)
- [NIT] restored empty row not focused after rotation --> DEFERRED (documented rule)

#### Iteration 3 (opus)

- [WARNING] Try again on an older failed message when the newest is filtered out --> FIXED (Loaded.newestMineAt, test with naive control)
- [NIT] restart comment --> FIXED
- [NIT] placeholder read twice by TalkBack --> FIXED (clearAndSetSemantics)
- [NIT] README names a pre-rebase sha --> FIXED (worded)
- [NIT] sent line reset on a trailing space --> DEFERRED (harmless)

#### Iteration 4 (sonnet)

- [WARNING] device evidence predates the rebase --> DUPLICATE of iteration 2
- [NIT] underOriginal computed while searching --> DEFERRED (cheap)
- [NIT] test imports and blank lines --> FIXED
- [CONVENTION] filter rule shared with the iPhone only by comment --> DEFERRED (cross-platform vectors are out of this card)

#### Iteration 5 (opus)

- [WARNING] sending's comment and plan overstated the code --> FIXED (prose matches the tested behaviour; rotation case accepted in plan)
- [WARNING] olderLeft derived twice --> FIXED (ChatSearch.olderLeft, one rule for both views)
- [WARNING] no Compose wiring test --> DUPLICATE (device shots)
- [CONVENTION] commit subjects not `<branch> -- <message>` --> FIXED (reworded, tree unchanged)
- [CONVENTION] plan name without timestamp --> DEFERRED: side-branch plans are `<branch>.md` (haptics-8046.md merged), the gate finds them by branch
- [NIT] earlier fields reset while searching --> FIXED (comment)

#### Iteration 6 (sonnet)

- [WARNING] key remount, restart drop, hidden failed sends --> DUPLICATES
- [NIT] 44 dp targets --> DEFERRED (the Back button's house size)
- [NIT] which Back handler wins --> FIXED (comment)

#### Iteration 7 (opus)

- [WARNING] blank screen when searching hides the only sends --> FIXED (nothingMatches counts sends; test)
- [NIT] view re-run on each poll --> DEFERRED: remembering on part of the state would hand Conversation stale fields
- [NIT] device re-shoot, focus after rotation, README sha, mixed prefixes --> DUPLICATES / FIXED by the reword

#### Iteration 8 (sonnet)

- [WARNING] overlapping sends clear each other's line --> DEFERRED: the worst case is a missing line, the accepted safer failure
- [NIT] test row helper malformed time for long ids --> FIXED
- [NIT] focus-close, key remount, screenshots --> DUPLICATES / intended

#### Iteration 9 (opus, past the cap)

- [NIT] earlier-page effect called the load it captured --> FIXED (rememberUpdatedState)
- [NIT] refusal before the first full read clears the search --> FIXED (comment)
- [NIT] search state not keyed on the session --> FIXED (rememberSaveable(session))
- [NIT] field label once words are typed --> DEFERRED (the composer does the same)

#### Iteration 10 (sonnet, past the cap)

- [WARNING] key remount, `reported` reuse, rotation line --> DUPLICATES
- [NIT] README sha, restart wording --> DUPLICATES
- [STRENGTH] no NEW finding after deduplication
