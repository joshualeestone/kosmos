---
pre_challenge: true
method: challenge-loop
branch: roomsneeds-10064
diff_hash: 2076ecccd6243a08eaddc5b64a350c4f9855a0c957e8474691dcc1fe7fea6cef
validation: passed
subdir_audit: passed
timestamp: 2026-12-07T01:58:16Z
iterations: 12
converged: true
---

## [CHALLENGE-LOOP] Summary

kosmos#10064 piece 3a: the room's needs-you notice (who needs the person on this project, Answer or Open to that
agent's chat, Dismiss), a port of the iPhone's needs notice. The branch targets android-shell-8046; reviewers diffed
against origin/android-shell-8046 (iterations 1 to 6 against the stacked roomspending-10064 base, before #10295
merged). The hash above is the gate's own, against origin/main.

**Iterations:** 12
**Converged:** Yes (iteration 12: no BLOCKER, WARNING or CONVENTION; no ASKED finding open)
**Total findings:** 0 BLOCKERs, 20 WARNINGs, 3 CONVENTIONs, 53 NITs
**Fixed:** 17 WARNINGs, 2 CONVENTIONs, 25 NITs | **Deferred:** 3 WARNINGs (one parity with the iPhone, two read
and found not reachable), 1 CONVENTION, 28 NITs | **Asked:** 0

Gradle through the heavy queue (JDK 21), testDebugUnitTest and assembleDebug, judged by exit code and fresh XML
against the source @Test count (all .kt and .java test files):
- 28a4d90230 (first build): exit 0, 588 tests, 0 failures (source 588).
- 19472c435e (iteration 1 fixes): compile error, a test helper with one bracket too many; no tests ran. Fixed in
  96997e0bcb: exit 0, 591, 0 failures. Iteration 2 had already reviewed 19472c435e uncompiled; the bracket fix got
  iteration 3 as its blind round (m8026).
- 30a630e522 (iteration 2): exit 0, 592. 3df079017f (iteration 3): exit 0, 593. d047a51f9c (iteration 4): exit 0, 593.
- d3355ac01b (iteration 5): exit 1, 593 of 594: the new test caught the fix dropping the clear on another row's
  success. Fixed in b4de6506e7: exit 0, 594, 0 failures; iteration 6 reviewed it.
- ce43d4f199 (iteration 6, rebased onto android-shell-8046 at 8814d92986 after #10295 merged): exit 0, 595.
- ff7cfc768a (iteration 7): exit 0, 596. 799841d1f6 (iteration 8): exit 0, 596. 0b04060876 (iteration 9): exit 0, 597.
  2c903966e1 (iteration 10): exit 0, 598.
- 02aba88827 (iteration 11, the final head, reviewed by iteration 12): exit 0, 600 tests, 0 failures (source 600).
From iteration 2 on, every fix was built before the round that reviewed it, except iteration 4's KDoc-only commit,
built alongside iteration 5. Validation (6j) at 02aba88827: pre-pr 497 tests, 496 pass, 0 fail, 1 skipped;
validation PASSED for hash 2076ecccd624; subdir audit rc 0.

Not device-checked, stated plainly: TalkBack's reading of the two spoken lines (the dismissed sentence and the
failure line). Several rounds turned on Compose live-region behaviour, which no unit test here can observe.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 4 WARNINGs, 1 CONVENTION, 5 NITs
- [WARNING] MainActivity.kt onOpenAgent -- an agent the Agents list lacks opened an empty native chat --> FIXED
  (19472c435e: false when tabState.feed.agents lacks the session; the room opens its board page, as the iPhone)
- [WARNING] RoomsPoller.kt readListOnce -- a list read that left before the dismiss could land after it and bring
  the row back --> FIXED (every list read numbered, older ones dropped, the iPhone's listApplied; test
  aListReadThatLeftBeforeTheDismissNeverBringsTheRowBack)
- [WARNING] RoomsScreen.kt -- the dismissed sentence was lost when its row was the last and the notice left first
  --> FIXED (kept by the room, not the notice; the host's visit guard)
- [WARNING] RoomsScreen.kt -- announceForAccessibility is deprecated at API 36 and may be ignored --> FIXED (a
  polite live region, as the app's other spoken lines)
- [CONVENTION] the only announceForAccessibility call in the app --> FIXED (same change)
- [NIT] needsNotice KDoc claimed the status card's names are used --> FIXED
- [NIT] the chat opens on the Agents tab, not over the room --> DEFERRED (named in the plan)
- [NIT] Try again's spoken label --> FIXED. [NIT] plan signature drift --> FIXED. [NIT] computer change between the
  POST and the read, and no session, untested --> FIXED (two tests)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 5 NITs
**Self-generated:** 2 (both from iteration 1's fixes)
- [WARNING] RoomsPoller.kt readListOnce -- a dismiss read a newer failed read overtook still counted as landed, so
  "Dismissed" was said with the row on screen --> FIXED (30a630e522: landed only when applied; test
  aDismissReadThatANewerReadOvertookIsNotTakenAsLanded)
- [WARNING] RoomsScreen.kt -- a second dismiss within four seconds set the same string and was not said --> FIXED
  (the sentence numbered)
- [NIT] a failure drawn twice --> FIXED (said once, by the failure line). [NIT] the race test could false-pass on
  yields --> FIXED (waits on a signal)
- [NIT] the onOpenAgent rule untested --> DEFERRED (its inputs are AgentsLogic's; named in the plan, offered for 3b)
- [NIT] 2xx where the iPhone checks 200 --> DEFERRED (listAfterRead already uses 2xx; no practical effect)
- [NIT] the band's clear on re-entry is broad --> DEFERRED (errs to clearing)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 6 NITs
- [WARNING] RoomsPoller.kt -- a retry that failed again set an equal value and was neither drawn nor said -->
  FIXED (3df079017f: the line goes when the dismiss starts; test aRetryThatFailsAgainIsAFreshFailure)
- [NIT] an old failure line can flash on return --> DEFERRED here, FIXED in iteration 8
- [NIT] the dismissing set reset on re-entry --> DEFERRED here, FIXED in iteration 6
- [NIT] a second read after a computer change --> FIXED (test counts the reads)
- [NIT] mutableIntStateOf --> FIXED. [NIT] KDoc wrap --> FIXED. [NIT] the visit guard untested --> DEFERRED (named)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 1 CONVENTION, 4 NITs
- [WARNING] RoomsPoller.kt -- a dismiss the Mac took whose reads both missed says nothing --> DEFERRED (read: the
  iPhone's dismissNeeds is the same, and the next list read drops the row; a third sentence is a wording call for
  both apps; named in the plan and the PR)
- [CONVENTION] the onOpenAgent predicate in a lambda --> DEFERRED (same as iteration 2's NIT; AgentsLogic is
  Sub-Zero's; offered for 3b)
- [NIT] the dismiss request's KDoc null cases --> FIXED (d047a51f9c)
- [NIT] a late answer from an older visit clears the line --> DEFERRED (the iPhone's visible guard has that shape)
- [NIT] the body parsed twice --> DEFERRED (harmless). [NIT] no spoken "dismissing" state --> DEFERRED

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 6 NITs
- [WARNING] RoomsScreen.kt -- both spoken lines were nodes inserted from nothing, which Compose does not reliably
  announce --> FIXED (d3355ac01b, b4de6506e7: SpokenLine stays composed, empty it takes no room, and its words
  change; the same sentence goes blank for a frame first)
- [NIT] a dismiss cleared another row's failure line while out --> FIXED (only its own row's; test
  dismissingAnotherRowLeavesTheFailedRowsLineUntilItsAnswer, which also caught the first build's slip)
- [NIT] the spoken Try again label differs from the iPhone --> DEFERRED (named). [NIT] the Agents list can be old
  --> DEFERRED (named). [NIT] Compose guards untested --> DEFERRED (named). [NIT] the pair is hard to read -->
  FIXED in iteration 9 (Rooms.NeedsFailed). [NIT] 2xx --> DEFERRED (as iteration 2)

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
- [WARNING] RoomsScreen.kt -- leaving the tab rebuilt the room and forgot a dismiss was out, so a second POST could
  go --> FIXED (5c270f1a56: the poller keeps dismisses out per project and row; a tab switch is a new visit; test
  aRowsDismissGoesOnceAtATimeWhateverTheScreenRemembers)
- [WARNING] MainActivity.kt -- the board fallback could load over a page the Agents tab has open --> DEFERRED (read:
  only the tab bar moves the app to Projects and its press closes that page; pushOpened off the Agents tab does not
  set it; written into the plan)
- [NIT] a failure line shows while its row is folded --> DEFERRED (the iPhone's too)
- [NIT] SpokenLine among the constants --> FIXED in iteration 8. [NIT] process references in comments --> FIXED for
  SpokenLine in iteration 8. [NIT] a dismiss's failed read counts toward the list's failures --> DEFERRED

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
- [WARNING] RoomsScreen.kt -- a second row failing while the first row's line showed kept the same words and was
  not said --> FIXED (ff7cfc768a: blank for a frame when the failure changes)
- [WARNING] RoomsScreen.kt -- Dismiss looked tappable while its dismiss was out --> FIXED (dimmed, as Post)
- [NIT] dismissNeeds KDoc null cases --> FIXED. [NIT] a cancelled dismiss untested --> FIXED (test
  aDismissCancelledOnItsWayStopsWaiting). [NIT] a session listed twice --> DEFERRED (the iPhone's too)

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 1 CONVENTION, 3 NITs
- [WARNING] RoomsScreen.kt -- the band's clear ran after the frame that drew an old failure, so a rebuilt room could
  say it --> FIXED (799841d1f6: the host clears failure lines when the room stops or starts being shown)
- [WARNING] RoomsHost.kt -- a dismiss's own list read could flip `shown` and move the visit --> DEFERRED (read:
  Rooms.listShown turns false only when the session ends; a read that misses keeps the list; in the plan)
- [CONVENTION] SpokenLine placement and its review reference --> FIXED
- [NIT] failure line padding --> FIXED. [NIT] Show / Hide state description --> DEFERRED. [NIT] member order in the
  poller --> DEFERRED

#### Iteration 9
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 5 NITs
- [WARNING] RoomsPoller.kt -- a retry with no session cleared and set the line without suspending, so nothing
  changed --> FIXED (0b04060876: each failure numbered, Rooms.NeedsFailed; test
  aRetryThatFailsAgainWithoutWaitingIsStillANewFailure)
- [WARNING] RoomsScreen.kt -- an unrelated read changing another row's key wiped the failure line unheard -->
  FIXED (cleared only when the failed row itself changed or went)
- [NIT] dismisses kept across a computer change --> FIXED. [NIT] band bottom padding --> FIXED in iteration 11.
  [NIT] plan wrap --> FIXED. [NIT] the rebuilt band's captured value --> DEFERRED (covered by the clear on leave).
  [NIT] a test row's reason not in needsWhy --> DEFERRED

#### Iteration 10
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
- [WARNING] RoomsPoller.kt -- an old computer's late finally could remove the new computer's dismiss for the same
  pair --> FIXED (2c903966e1: removed only on the same computer; test
  anOldComputersLateAnswerLeavesTheNewComputersDismissWaiting)
- [WARNING] RoomsScreen.kt and the plan -- said another row's change never wipes the line, while another row's
  success clears it --> FIXED (the words say what clears it; behaviour kept, as the iPhone)
- [NIT] orphaned KDoc --> FIXED. [NIT] double parse, row stacking, lambda predicate --> DEFERRED (as earlier)

#### Iteration 11
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 4 NITs
- [WARNING] RoomsScreen.kt -- a failure line outlived its notice and came back when the agent returned with a new
  question --> FIXED (02aba88827: Rooms.failuresStillShown on every applied list read; tests
  aFailureLineGoesOnceItsAgentNoLongerNeedsThePerson and aFailureLineStaysWhileItsAgentStillNeedsThePersonThere)
- [NIT] plan and KDoc describe the old pair --> FIXED. [NIT] band padding --> FIXED. [NIT] 2xx --> DEFERRED. [NIT]
  the open band is not scrollable --> DEFERRED (the iPhone's too)

#### Iteration 12
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 4 NITs
- [NIT] a failure line stays while its Try again is folded --> DEFERRED (the line is right; the fold is the person's)
- [NIT] the band's key rule partly overlaps the poller's prune --> DEFERRED
- [NIT] the zero-height spoken lines want a device check first --> DEFERRED (named in the plan)
- [NIT] the notice is not grouped for TalkBack --> DEFERRED (the iPhone's is not either)
