---
pre_challenge: true
method: challenge-loop
branch: diagswitch-9833
diff_hash: 876dab4e5c897662d82364cc2ea6788a958305b79217ebb2b7b5041c25cd07a9
validation: passed
subdir_audit: passed
timestamp: 2026-12-04T17:21:46Z
iterations: 6
converged: true
---

## [CHALLENGE-LOOP] Summary

**What this proof covers:** train 1 of build 84, the whole of pull request #9845's branch as pushed: the diagnostic switch (kosmos#9833), the open chat keeping its page (kosmos#8055, was #9883), Angel's close record (kosmos#8055, was chatdroprec-8055), and the tests for kosmos#9856 and kosmos#9863 item 2. The plan's last section says what each is.
**Iterations:** 6 blind reviews of the combined branch, one at a time, opus and sonnet alternating (opus 1, 3, 5; sonnet 2, 4, 6). Each part had its own loop before the fold: #9845 eight rounds (below), #9883 eight rounds stopped at the cap (`chatdrop-8055-pre-challenge.md`, in this branch), the tests five rounds (below).
**Converged:** Yes. Round 6 read the tree that was then committed unchanged (730437ddf9) and raised no BLOCKER, WARNING or CONVENTION finding, two NITs deferred. No round of the combined review raised a BLOCKER.
**Final validation:** validation helper PASSED on df18851001, the head this proof is written for (rc 0, 2026-12-04 11:07 CST), subdir audit rc 0. All 30 iPhone logic suites passed on that tree (the main one 3075 of 3075) and build-for-testing passed (11:01 CST). It had also passed on d9c6d69b63, the tree before the last commit (09:21 CST).
**One commit after the converged review, said plainly:** df18851001 (kosmos#9811) changes one Debug hook in `ChatList.swift`, the one the focus test `testAFocusRightAfterAJumpToTheNewestIsNotFollowed` drives: it makes its jump again when its focus would land later than 0.9 s after it, and reports the delay. That hunk was not read by the six rounds above. It was read by a separate blind review (opus) on branch gotoid-9644, where it was written; that review found one WARNING in it (the layout pass and the report were timed from before a retry), fixed before it came here, and found that it cannot hide a real failure of the one-second rule. No app behaviour outside the Debug hook changes.
**UI tests:** every sample-board UI class ran on this Mac, one simulator, on the tree at d9c6d69b63 (all of this branch but the commit above), 2026-12-04 09:35 to 10:56 CST. Lazy list: 121 tests, 0 failures, 1 skipped. UIKit list: 85 tests, 0 failures, 3 skipped (the three KeyboardSlideUITests the runner leaves out on that list; my script ran the whole class and they skipped themselves). ChatCloseSeenUITests 3 of 3 on both. The last commit, on the head itself (df18851001): A11yFocusUITests on the UIKit list, 14 tests, 0 failures (11:14 CST); the changed test reported "focus 310 ms after the jump, 0 jumps again, moved 0". The retry path (a focus later than 0.9 s) did not fire on this Mac, so it is unexercised: its first evidence will be a hosted run.
**Against main:** 54 commits behind main at the time of writing, none of them in a file this branch changes in a conflicting way (merge-tree clean on d475385836).
**Not verified:** anything on a real phone. Two panes at a give-up. A chat open from Today or Tasks at a give-up (the page swap alone, as before). VoiceOver or Switch Control on. The checks the combined review added to the retry counts were not broken on purpose.
**Not found:** the cause of the chat drop of 2026-12-03 16:31 (build 81). The simulator could not reproduce a page swap closing a chat; kosmos#8055 closes on use, not on this merge.
**Kept against a finding, with the reason:** the Settings footer wording (iterations 3 and 5); a give-up closing in code on the Agents tab only (iteration 4); a give-up standing until live, Try again, forgotten chats or a chat coming on screen (iterations 4 and 5).

### Per-Iteration Breakdown

#### Iteration 1
Reviewer model: opus
Read: on 8e51c2f2ec
- [WARNING] BoardLogic: a back press soon after a return wrote a note saying both "probably not" and "looks like" a press on back. FIXED: the cause gives no verdict; the touch words do.
- [WARNING] TouchNoter sees only a touch beginning; the words claimed more in both directions. FIXED in the words (began, the number given, "may be"); the recognizer is unchanged on purpose (it fails at once, the safest behaviour in a Release build).
- [WARNING] assistive input makes no touch. FIXED: the note says so when VoiceOver or Switch Control is on.
- [WARNING] ChatCloseSeenUITests raced the 3 s window and the 1 s close. FIXED: Debug switch KOSMOS_SAMPLE_CLOSE_SOON; composer check skipped under SCREENCLOSE.
- [WARNING] the app's own close after the tries ran out read as a press on back and wrote nothing. FIXED: ChatClose.gaveUp writes a line.
- [NIT] "another computer" could be the same computer at a new address. FIXED.
- [NIT] touchesBegan did not call super. FIXED.
- [NIT] no continueAfterFailure = false. FIXED.
#### Iteration 2
Reviewer model: sonnet
Read: on 1955019710
- [WARNING] the give-up note said "refused 5 times in a row" from a constant; the count runs across held states. FIXED: the client's count, "after trying N times; the last answer was a refusal".
- [WARNING] in two panes the give-up closes nothing, so a person's later close read as the app's. FIXED: one column only.
- [WARNING] "no touch was seen" also true with no watcher installed. FIXED: TouchNoter.watching; "touches were not being watched".
- [WARNING] back-press test pinned "under 1 s". FIXED.
- [NIT] reopen fall-through unpinned. FIXED. (Deriving both from one function: not done, kept as Angel wrote it.)
- [NIT] `var seconds` unused-mutation warning in Release. FIXED.
- [NIT] the cause still said the screen closed it. FIXED: "the chat closed".
- [NIT] assistive wording stated as fact. FIXED: "may not".
#### Iteration 3
Reviewer model: opus
Read: on e5cb65c9cc (UI build passed on this head, 07:49)
- [WARNING] the give-up never closed the chat in code; the page swap does not reliably pop it, and the close inferred later in linkClosed could be the person's. FIXED: AgentsView closes it in code when releasesHeldPage turns true (one column), with the gaveUp line; the inference is removed from linkClosed.
- [WARNING] one retry count shared by every held state: a first refusal after an outage gave up at once. FIXED: the count restarts when the kind (refusal or not) changes; logic case added (twenty 503 tries, then 403: a try, not a give-up).
- [WARNING] Settings footer says a note shows "when the app closes a chat by itself", and a note also shows for any close within 3 s of a return. DEFENDED: settled in #9845's own review (the footer and the 3 s rule both predate this train), and the note is the app's best reading that it closed the chat; the touch words now say when that reading is doubtful. Weakest point: the footer is slightly stronger than the code. Changing Settings copy is a wording call I would rather Josh sees on the phone first.
- [CONVENTION] TouchNoter duplicated PresenceProbe.InputRecognizer. FIXED: the list page uses PresenceProbe (with a new onWatching callback); TouchNoter and its probe are deleted.
- [NIT] misplaced #9833 comment. FIXED. [NIT] "closes quietly" comments. FIXED. [NIT] watching defaulted to true. FIXED (required). [NIT] keptHost nil called "different". FIXED. [NIT] "closed: the chat closed". FIXED (the cause starts with the time). [NIT] "the third" test. FIXED.
- [NIT] sampleClosedFired compiled in Release (dead state). DEFERRED: #9845's settled part, harmless. [NIT] macHeld("") says "keeps trying" while the loop does not. DEFERRED: #8055's settled part, an empty reason is not sent by any board today. [NIT] the showDiagnosticsKey check only compares key names. DEFERRED: #9845's settled part. [NIT] connection words like "sign in again" read oddly after "the connection was:". DEFERRED: wording, settled in #8055.
- [NIT] the sign-out wait (signedOutCheck) is Release behaviour nobody listed. TO DO in the pull request text.
#### Iteration 4
Reviewer model: sonnet
Read: on the working tree after round 3's fixes
- [WARNING] the touch watcher sat on the list page, which leaves the window while a chat is pushed: likely dead in one column. FIXED: it is set around the list and the open chat (the tab's root). To be settled by ChatCloseSeenUITests on the simulator.
- [WARNING] a stale give-up survives a change of kind. PARTLY: with two counts the give-up and its number are now consistent (the refusal's own five were used). KEPT: a give-up stands until live or Try again, as before this train; documented on the property.
- [WARNING] alternating refusal and outage reset the count for ever. FIXED: two counts, neither reset by the other; logic checks added.
- [WARNING] a give-up closes in code on Agents only; Today and Tasks get the page swap alone. DEFENDED: that is #8055's settled behaviour for those tabs; said plainly in the code and in the pull request's not-verified list.
- [NIT] stale-count moment before the next step. FIXED by the two counts (the count that applies is read from the phase). [NIT] false comment on gaveUp. FIXED. [NIT] gaveUp and the connection word say the same thing twice. DEFERRED (wording). [NIT] tests for refusal then outage. FIXED. [NIT] one global Bool for watching. KEPT: only the Agents tab passes onWatching.
#### Iteration 5
Reviewer model: opus
Read: on 5c2e9ef478
- [WARNING] a give-up and the counts were cleared only by live and Try again: another computer got no tries, and a chat opened later could be closed for an earlier chat's give-up. FIXED: heldStartOver() on Try again, when the chats are forgotten, and when a chat comes on screen.
- [WARNING] nothing tested the Agents tab's own give-up close. FIXED: KOSMOS_SAMPLE_RETURN_FLIP=refused and ChatCloseSeenUITests.testARefusalOutOfTriesClosesTheChatAndSaysSo (class count 3). Two panes not covered, said in the test.
- [WARNING] reset checks covered only the refusal count; releasesHeldPage never read outside a refusal. FIXED: checks added.
- [NIT] stale comment in linkClosed. FIXED. [NIT] ChatTouch doc. FIXED. [NIT] keepsPageUnderOpen doc. FIXED. [NIT] "one pace". FIXED (one count).
- [NIT] every open chat wakes every 2 s. DEFERRED: #8055's settled loop (review 7 chose one loop on purpose). [NIT] Settings footer. DEFENDED as in iteration 3. [NIT] sampleClosedFired in Release. DEFERRED as in iteration 3.
#### Iteration 6
Reviewer model: sonnet
Read: on the working tree after round 5's fixes (the tree that gets committed, unchanged)
- 0 BLOCKER, 0 WARNING, 0 CONVENTION. CONVERGED.
- [NIT] the "asks nothing" message is stronger than its check (the check is sound). DEFERRED: no change after the converging read.
- [NIT] ChatTouch.watching is one Bool; a late detach could leave it false with a recognizer attached (ordering not confirmed). DEFERRED: the note would then say touches were not being watched, which understates and does not mislead.

## The parts' own loops, for the record

### The tests for kosmos#9856 and kosmos#9863 item 2 (five rounds before the fold; the ledger kept the first four, the fifth is commit 12eb42e3e9 and its message)
(ledger file heading) chattests-9856 review ledger
##### Iteration 1 (opus), on d85bdd7e9d
- [WARNING] ios/LogicTests/main.swift 503 case: `asked` taken and thrown away; nothing checked that a step past the limit sends no request. FIXED: the check now includes the request count; `_ = asked` removed.
- [NIT] WarmReturnChatUITests first connect: only the current mark value was read, not the sticky swapped mark. FIXED: asserts `sample-page-swapped` absent. Passes on the simulator (06:45).
- [NIT] WarmReturnChatUITests plain return: did not read the marks. FIXED: `pageKept: true`. A guard only: a plain return has no page swap to switch off.
##### Iteration 2 (sonnet), on 850a857c04
- [WARNING] ios/LogicTests/main.swift: "nothing more is asked" waited 200 yields, which does not prove a stray try never ran. FIXED: the phase is read at once after the step (a try sets it to starting); the count stays as a second guard. Not mutation-checked.
- [NIT] WarmReturnChatUITests header said the flip proves a swap closes a chat. FIXED: reworded.
- [NIT] ios/tools/ui-sample.sh comment listed three of the four mark-reading tests. FIXED.
- [NIT] ContentView marks: make them take no touches. FIXED on the two new marks (the older mark is left as it is).
##### Iteration 3 (opus), on 9504982777
- [WARNING] main.swift live reset: `!heldGaveUp` could not fail (already cleared by Try again). FIXED: uses up the tries, gives up, restarts plainly (start() resets nothing), then the board answers; asserts the give-up is cleared.
- [WARNING] main.swift "a further step after giving up": read only the counters. FIXED: phase read at once and the request count.
- [CONVENTION] plan heading "said in the test file" untrue for two bullets. FIXED: the test header now says both.
- [CONVENTION] plan said three tests read the marks (four do) and called the first connect a return test. FIXED.
- [NIT] `!releasesHeldPage` right after Try again could not fail. FIXED: moved after the refusal settles.
- [NIT] 503 loop never checked each try asks. FIXED: counted per try; starting state checked.
- [NIT] in two panes the swapped mark turns true in a correct state. KEPT, documented on the property and in the plan: one column only; no two-pane test reads it.
##### Iteration 4 (sonnet), on 4a7abac00b
- [WARNING] main.swift live reset could not tell "reset on live" from "reset on any restart". FIXED: the counters are checked right after start(), before the board answers.
- [NIT] unfinished comment on that line. FIXED.
- [NIT] per-try loops could pass on a leftover request if a try ever asked twice. FIXED: exactly one ask a try, both cases.
- [NIT] a vacuous settle in the use-up loop. FIXED: replaced by a yield.
- [NIT] a repeated down() wait. FIXED: folded into the loop.
- [NIT] history claim in a test comment. FIXED: names the earlier rule.


### Part 1: the diagnostic switch alone (kosmos#9833), eight rounds, as this file read before the train
### Its summary as written on 2026-12-03

**Iterations:** 8 blind reviews, one at a time, opus and sonnet alternating (opus 1, 3, 5, 7; sonnet 2, 4, 6, 8).
**Converged:** No. Round 8 still raised two WARNINGs. Both were answered (one fixed, one kept and written down), and no ninth review read those answers. The loop stopped at the standing cap of 8 rounds (Splinter 2026-10-22: past 8 only while a BLOCKER is open). No round raised a BLOCKER.
**Final validation:** validation helper PASSED on 731a22ba00 (rc 0, 2026-12-03 17:41 CST), subdir audit rc 0. All 30 iPhone logic suites passed on the round-8 tree (17:29), the runner's own tests 28 of 28, and build-for-testing passed (17:32).
**UI tests:** DiagnosticSwitchUITests ran on one simulator from that tree's build: Executed 3 tests, with 0 failures (17:38 CST), each on its first try.
**Not verified:** that the value survives an app UPDATE (it rests on the value living in the phone's defaults; a restart is tested). VoiceOver by ear. The card at the largest text sizes.
**Decided by the owners, not a finding:** the chat's blank banner with Send what happened stays outside the switch (card comment, Splinter 2026-12-03 16:46).

### Its rounds

##### Part 1 round 1
Reviewer model: opus
- [WARNING] the chat's Send what happened banner still shows with the switch off. Kept, as a named exception in the plan: the card puts Send what happened itself outside the switch.
- [WARNING] nothing tested the default the app uses; each view hard-coded false. Fixed: Board.showDiagnosticsDefault, used by both, pinned by the logic test.
- [WARNING] the launch argument YES may not reach a Bool AppStorage. Fixed: a property-list boolean.
- [WARNING] no test taps the switch in Settings. Open: written in the plan as a known gap.
- [WARNING] list rows showed through the gaps around the note. Fixed: the page ground behind the padded card.
- [NIT] the off arm's word check could pass with the note showing. Fixed: it looks for the sentence by label.
- [NIT] an unused scroll id. Removed.
- [NIT] the sample note returns after a tab switch in Debug. Kept: Debug only.
##### Part 1 round 2
Reviewer model: sonnet
- [WARNING] the chat's blank banner sentence shows with the switch off. Kept: decided on the card (Splinter 12-03 16:46), written in the plan with what would change it.
- [WARNING] with the switch off the note was stored and only hidden, so a later switch-on could draw an old one. Fixed: logged, never kept.
- [WARNING] no test taps the Settings switch. Open: in the plan as a known gap.
- [NIT] the VoiceOver announcement left out the word Diagnostic. Fixed.
- [NIT] the bare Dismiss label was fragile for the test. Fixed: its own identifier.
- [NIT] a truly fresh install is not exercised end to end. Kept: in the plan.
##### Part 1 round 3
Reviewer model: opus
- [WARNING] neither UI test went through noteClosed, so its switch guard was untested. Fixed: the Debug hook now calls noteClosed as the tab first appears.
- [WARNING] Board.showsDiagnostics was called only by tests and disagreed with AppStorage on a text value. Fixed: removed; the logic test pins the default constant, the UI tests the behaviour.
- [NIT] no announcement when a new note replaces one showing. Fixed.
- [NIT] the Dismiss label was unclear out of context. Fixed: Dismiss diagnostic note.
- [NIT] the after-Dismiss read could be flaky mid-animation. Fixed: waits for it to go.
- [NIT] the announcement can be cut short by the screen change; no height limit at the largest text. Kept: both as before this branch.
- [NIT] the page-did-not-load screen shows the system's error. Kept: a screen the person must act on.
##### Part 1 round 4
Reviewer model: sonnet
- [WARNING] a tab that appears and leaves during launch would make the sample note, clear it, and never make it again. Fixed: fired half a second in, only while the tab shows, and marked done only then.
- [NIT] a nested DEBUG block, and the hook sat between a comment and its code. Fixed.
- [NIT] the hook depends on chatClosedSoonAfterReturn. Fixed: said in its comment.
- [NIT] sampleClosedDone could sit beside sampleOpened. Kept where it is, by its own comment.
##### Part 1 round 5
Reviewer model: opus
- [WARNING] the footer also described the blank-chat banner, which is not behind the switch. Fixed: it names the Agents tab closing a chat.
- [WARNING] the off test passed if the sample close never fired. Fixed: a Debug marker, asserted first.
- [WARNING] the never-set and tap-the-switch gaps had a cheap fix. Fixed: a third UI test forgets the stored value, reads the switch off, turns it on in Settings and sees a note, turns it off and sees none.
- [WARNING] two plan lines were out of date, and two contradicted the banner exception. Fixed.
- [WARNING] the own-key check missed openChatKeptKey. Fixed.
- [NIT] the section sat under the board's mark; a variable named word held a sentence; a misplaced quote in the plan. Fixed.
- [NIT] the logic block splits two related checks; VoiceOver can drop the announcement during the close. Kept.
##### Part 1 round 6
Reviewer model: sonnet
- [WARNING] after the swipes to the switch, iOS 26 collapses the tab bar, so the tap on Agents could fail for a harness reason. Fixed: swipes down until the tab is there, as the sibling test does.
- [NIT] the header said no arm leaves anything behind. Fixed: it says what the third test leaves on a midway failure.
- [NIT] the runner's comment named two checks. Fixed.
- [NIT] two stacked comments in Settings. Merged.
- [NIT] a note could stay in state when the switch turns off with the tab alive. Fixed: cleared on turning off.
##### Part 1 round 7
Reviewer model: opus
- [WARNING] the switch was enforced twice (keeping the note, drawing it) and no test could tell the two apart. Fixed: only noteClosed enforces it; the drawing has no second condition.
- [WARNING] the plan said the value survives quitting and an update, and no test restarted. Fixed: the third test restarts the app and sees the next note; the update is named as not tested.
- [NIT] a comment named iPad panes on an iPhone-only app. Fixed.
- [NIT] the section sat under the board's mark; the runner's comment left out the last step. Fixed.
- [NIT] the fired marker compiles into Release where nothing sets it; no height limit at the largest text; no tearDown; the own-key check compares names. Kept.
##### Part 1 round 8
Reviewer model: sonnet
- [WARNING] a close found later (recorded while the tab was away) is shown if the switch is on when it is found, which the plan denied. Kept as built and now said in the plan and the comment: it is shown as Found at, to a person who has the switch on.
- [WARNING] the third test turns the real switch and had no tearDown. Fixed: one launch that forgets the stored value after every test.
- [NIT] the new stored value sat between a comment and the property it describes. Fixed.
- [NIT] the fired marker compiles into Release; the board mark heads the diagnostics block. Kept.

### What stayed open in part 1
- [NIT] the sample-closed-fired marker and its state compile into Release, where nothing sets them. Kept.
- [NIT] the note has no height limit at the largest accessibility text sizes. Kept, as before this branch.
- [NIT] VoiceOver can drop the announcement when the note appears during the close. Kept, as before this branch.
- [WARNING] round 8: a close found later follows the switch as it is when found. Kept as built, said in the plan and the code.
