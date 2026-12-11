---
pre_challenge: true
method: challenge-loop
branch: roomspending-10064
diff_hash: b6ea33783cf00282e3a5bbd5350a89b88ddfba282f268a4215e7e4164a6817dc
validation: passed
subdir_audit: passed
timestamp: 2026-12-07T01:03:43Z
iterations: 7
converged: true
---

## [CHALLENGE-LOOP] Summary

kosmos#10064 piece 2: a room's posts on their way and the ones that did not go, as the person's own faded bubbles
(the iPhone's RoomStore.pending). The branch targets android-shell-8046; reviewers diffed against
origin/android-shell-8046. The hash above is the gate's own, against origin/main.

**Iterations:** 7
**Converged:** Yes (iteration 7: no BLOCKER, WARNING or CONVENTION; no ASKED finding open)
**Total findings:** 1 BLOCKER, 13 WARNINGs, 0 CONVENTIONs, 27 NITs
**Fixed:** 1 BLOCKER, 8 WARNINGs, 13 NITs | **Deferred:** 5 WARNINGs (each read and found to match the iPhone and
the board, or not reachable), 14 NITs | **Asked:** 0

Gradle through the heavy queue (JDK 21), testDebugUnitTest and assembleDebug, judged by exit code and fresh XML
against the source @Test count (all .kt and .java test files):
- d0ac2c5edb, before the rebase onto the shell after #10267: exit 0, 550 tests, 0 failures (source 550).
- e8fb3efd0b, rebased: exit 0, 568, 0 failures (source 568).
- 506bf01b5c (iteration 1 fixes): exit 0, 575, 0 failures.
- 564bc2d0dc (iteration 2): exit 0, 575. 846d309bed (iteration 3): exit 0, 576. 155754d3db (iteration 4): exit 0, 576.
- ecad33323c (iterations 5 and 6, the final head): exit 0, 580 tests, 0 failures (source 580). The run's label
  reads e1b5ec9d24 because it was queued then; ecad33323c was committed at 18:31:55 CST, the run took its turn at
  18:46:35 with a clean tree, so it built ecad33323c.
Every fix ran in at most one review round before its first build, and each first build was green; no fix was
forced by a build. Validation (6j) at ecad33323c: pre-pr 497 tests, 496 pass, 0 fail, 1 skipped; validation PASSED
for hash b6ea33783cf0; subdir audit rc 0.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 5 NITs
- [WARNING] RoomsLogic.kt settles -- a kept post was left out of row matching, so a later same-words post on its
  way could be taken as shown by the kept post's row and dropped silently --> FIXED (506bf01b5c: kept posts take
  part and hold their row; test aSecondPostWithTheSameWordsIsNotTakenAsShownByTheKeptOne)
- [WARNING] RoomsScreen.kt Post -- Post worked before the room's first read, so an older same-words row could settle
  a new post --> FIXED (506bf01b5c: Rooms.canPost waits for the first read, as the iPhone; tested)
- [WARNING] RoomsPollerTest -- the shown-before-its-answer and cancellation paths had no test --> FIXED (506bf01b5c:
  four tests through the shownBeforeItsAnswer helper and a cancellation test)
- [NIT] bubbles hidden while the room loads --> DEFERRED (named in the plan: kept, back with the room)
- [NIT] discard matches the hand-back by words, not id --> DEFERRED (named in the plan)
- [NIT] settles KDoc --> FIXED. [NIT] the bubble's line colour --> FIXED (the warning red, as the iPhone's
  dangerWord). [NIT] Delete's spoken name --> FIXED

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 1 (the Post gate, from iteration 1's fix)
- [WARNING] RoomsPoller.kt settle -- rows matched oldest first could pair wrongly --> DEFERRED (read: one post is in
  the air at a time, so the scenario as given cannot occur; reasoning written into the KDoc, 564bc2d0dc)
- [WARNING] RoomsScreen.kt -- Post is off while the first read keeps failing --> DEFERRED (deliberate, the iPhone's
  rule; the screen shows the dots or the cannot-read line; named in the PR)
- [NIT] test answers deque could be order-fragile --> FIXED (564bc2d0dc). Three NITs left (string-compared state,
  scroll by count, the box line after Delete)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 4 NITs
- [WARNING] RoomsPoller.kt runRoom -- a failed read kept the old rows and still settled, so a kept post's bubble
  vanished while the room could not be read --> FIXED (846d309bed: only a read that showed the room settles; test
  aKeptPostStaysThroughAReadThatFailed)
- [NIT] scroll keyed on the count --> FIXED (by new bubble id). [NIT] Delete name --> FIXED. [NIT] KDoc wording -->
  FIXED. [NIT] Post-disabled explanation --> DEFERRED (duplicate of iteration 2)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
- [WARNING] the refused or not-confirmed sentence shows under the bubble and above the box, and Delete leaves the
  box line --> DEFERRED (read ios/Kosmos/ProjectsView.swift post(): the iPhone sets notes the same way and its
  discard leaves it; a change for both phones, named in the plan and PR)
- [WARNING] Delete does not take back words already in the box --> DEFERRED (the iPhone's discard does the same;
  they are the person's draft by then)
- [NIT] settle KDoc too long --> FIXED (155754d3db, as a list). [NIT] re-added order --> FIXED (comment). [NIT]
  string-compared state --> DEFERRED (duplicate)

#### Iteration 5
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
- [BLOCKER] RoomsPoller.kt settle -- a kept post held its row for one read only; on a later read a not-confirmed
  same-words post took that row and was dropped with its words --> FIXED (e1b5ec9d24: settledPosts returns the row
  each post took; a row a post leaves holding joins every remaining post's before; test
  theKeptPostsRowNeverSettlesTheLaterOneOnAnyLaterRead)
- [WARNING] the could-not-tell line cleared while another post was still not confirmed --> FIXED (e1b5ec9d24; test
  theCouldNotTellLineStaysWhileAnotherPostIsStillNotConfirmed)
- [WARNING] the 401-grace and ended arms of the read check untested --> FIXED (e1b5ec9d24; two tests)
- [NIT] Delete's spoken name length --> FIXED (80 characters). [NIT] a shadowed name --> FIXED. [NIT] anchoring
  with a bubble at the foot --> FIXED (comment)

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 1 (iteration 5's claim rule was undone by the Unsure branch)
- [WARNING] RoomsPoller.kt submit -- the not-confirmed answer wrote back the entry taken at the press, losing rows
  a read had added to its before meanwhile --> FIXED (ecad33323c: the live entry)
- [WARNING] no test for that order --> FIXED (ecad33323c: the second-post test reads once more after the answer)
- [NIT] read-then-write StateFlow updates --> DEFERRED (all on the main dispatcher; checked in RoomsHost; noted in
  the plan). [NIT] "Sending…" under a kept bubble --> DEFERRED (iPhone parity; noted in the plan)

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 8 NITs
**Converged** -- no new actionable findings.
- [NIT] settle KDoc: "an older post's row is the older one" does not hold for a not-confirmed post that never went
  and a later kept post with the same words (oldest-first matching, as the iPhone)
- [NIT] a kept post that left before its row showed: a later not-confirmed same-words post could take that row
- [NIT] the side-effect loop's filter relies on a post with a line never being kept
- [NIT] string-compared not-confirmed state (duplicate)
- [NIT] a refused post brought back keeps its id, so the list does not scroll to it
- [NIT] the nobody-on-this-project line hides while a bubble stands
- [NIT] no test for leaving and reopening a room keeping the bubbles, nor for pending after a computer change
- [NIT] discard accepts an id with no line

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | RoomsLogic.kt settles | original | kept post not holding its row | FIXED | 506bf01b5c |
| 2 | 1 | WARNING | RoomsScreen.kt Post | original | Post before the first read | FIXED | 506bf01b5c |
| 3 | 1 | WARNING | RoomsPollerTest | original | shown-first paths untested | FIXED | 506bf01b5c |
| 4 | 2 | WARNING | RoomsPoller.kt settle | original | oldest-first pairing | DEFERRED | not reachable as given; KDoc |
| 5 | 2 | WARNING | RoomsScreen.kt Post | self (2) | Post off while reads fail | DEFERRED | iPhone rule; PR |
| 6 | 3 | WARNING | RoomsPoller.kt runRoom | original | failed read settled | FIXED | 846d309bed |
| 7 | 4 | WARNING | RoomsPoller.kt submit | original | sentence shown twice | DEFERRED | iPhone parity; PR |
| 8 | 4 | WARNING | RoomsPoller.kt discard | original | Delete leaves box words | DEFERRED | iPhone parity; PR |
| 9 | 5 | BLOCKER | RoomsPoller.kt settle | original | kept row taken later | FIXED | e1b5ec9d24 |
| 10 | 5 | WARNING | RoomsPoller.kt settle | original | could-not-tell line cleared early | FIXED | e1b5ec9d24 |
| 11 | 5 | WARNING | RoomsPollerTest | original | two read-check arms untested | FIXED | e1b5ec9d24 |
| 12 | 6 | WARNING | RoomsPoller.kt submit | self (5) | stale entry undid the claim | FIXED | ecad33323c |
| 13 | 6 | WARNING | RoomsPollerTest | self (5) | that order untested | FIXED | ecad33323c |

### NITs (non-blocking, across all iterations)
- Fixed: settles KDoc, bubble line colour, Delete's spoken name (twice), test deque, settle KDoc as a list, re-added
  order comment, scroll by bubble id, a shadowed name, anchoring comment, the box-line KDoc reasoning
- Left, named in the plan or PR: bubbles hidden while loading; discard by words; string-compared state; "Sending…"
  under a kept bubble; read-then-write updates on the main thread; and iteration 7's eight NITs above

### Strengths (across all iterations)
- keptAt by read number: a read already on its way never drops a kept bubble (iterations 1, 3, 5, 7)
- settledPosts matches each post to a row of its own, and a taken row is never another's later (iterations 5, 6, 7)
- Only a read that showed the room settles; each of its three arms is tested (iterations 5, 6, 7)
- Deterministic tests: gated reads, awaitCancellation sleep, every wait under withTimeout (iterations 2, 4, 7)
