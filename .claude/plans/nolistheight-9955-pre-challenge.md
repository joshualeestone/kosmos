---
pre_challenge: true
method: challenge-loop
branch: nolistheight-9955
diff_hash: 1323fd59771d4afba762fdda533f5082dd5fe279661088435f793dc11084e9f1
validation: passed
subdir_audit: passed
timestamp: 2026-12-05T21:36:11Z
iterations: 16
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 16 (blind reviewers alternating Opus and Sonnet)
**Converged:** Yes. Iteration 16 found no new behaviour defect: its two warnings were edges already recorded in the
plan (a chat created with the keyboard already up; a look given up when the app leaves), the rest wording, fixed.
**Fixed:** every BLOCKER and WARNING raised, except the recorded edges below. **Asked (awaiting user):** 0
**Final validation:** passed on 7939154a47 (587 tests, 0 failed); subdir audit passed. The first run found two room
suite pins (ios/LogicTests/room/main.swift, kosmos#7420) quoting the old keyboard-down line and settled look; the
pins now quote the new text and also hold the #9955 skip (7939154a47). iOS logic tests 3099/3099; the app compiles
(Xcode 27). Nothing iOS runs on this Mac: CI draws the UI.

Model per iteration: 11 to 16 recorded (odd Opus, even Sonnet); 1 to 10 followed the same alternation (reasoned from
the loop's rule, the record of those ten is the commits below).

### Per-Iteration Breakdown

#### Iteration 1
- [BLOCKER] keyed on height alone would silence a genuine collapse --> FIXED (1a60f61dda): keyed on the keyboard too
- [WARNING] the blank ring still showed for a squeezed list, chats and rooms --> FIXED (1a60f61dda)
- [WARNING] a skipped check was never run again --> FIXED (1a60f61dda): it runs when the squeeze ends
#### Iteration 2
- [WARNING] the keyboard going down (the usual first event) did not end the squeeze --> FIXED (212c0cab85)
- [WARNING] the keyboard value survived a will-hide while off screen --> FIXED (212c0cab85)
- [CONVENTION] Board.squeezeEnded untested --> FIXED (212c0cab85)
#### Iteration 3
- [WARNING] the room's keyboard-hold look and the chat's keyboard-settled look rebuilt a squeezed list --> FIXED (a65fc4bb89)
- [WARNING] the room read the keyboard differently from the chat --> FIXED (a65fc4bb89)
#### Iteration 4
- [WARNING] the room never looked again after a squeeze --> FIXED (4e37785785)
- [CONVENTION] the plan did not say what a chat created with the keyboard up reads --> FIXED (4e37785785), recorded edge
#### Iteration 5
- [WARNING] the settled look's delayed arms and diagCapture's later-blank arm acted on a squeezed list --> FIXED (81ee719f92)
#### Iteration 6
- [WARNING] the room's squeeze ended by one route only --> FIXED (cae4bab710)
#### Iteration 7
- [WARNING] the per-build blank count counted a squeeze --> FIXED (b5374c7d25), ChatOpenCount tested
- [WARNING] a hardware keyboard's off-screen frame read as keyboard up --> FIXED (b5374c7d25): Board.keyboardCover
#### Iteration 8
- [WARNING] the look after a squeeze fired before the list had height --> FIXED (469fd2cd60): up to three looks, 1.8 s
#### Iteration 9
- [WARNING] a will-show covering nothing did not end a squeeze; the room's look ignored app phase --> FIXED (e4bd659329)
#### Iteration 10
- [WARNING] the chat's look after a squeeze ran with the app in the background --> FIXED (1ca7f74448)
#### Iteration 11
**Reviewer model:** opus
- [WARNING] the deferred blank-clock case had no test --> FIXED (8401349b89), later replaced (iteration 12)
- [WARNING] an off-screen chat can hold another tab's keyboard --> recorded edge (plan), errs toward skipping
- [CONVENTION] the plan's Decision named four sites, the code a dozen --> FIXED (8401349b89)
#### Iteration 12
**Reviewer model:** sonnet
- [WARNING] the blank clock restarted for a blank that began before the squeeze --> FIXED (a4b5b60518): squeezeStarted
- [WARNING] a list still without height after 1.8 s is checked as a fault: said in the comment --> FIXED (a4b5b60518)
#### Iteration 13
**Reviewer model:** opus
- [WARNING] rows leaving in the layout pass before the squeeze report counted --> FIXED (852dc0e458): 1 s allowance, control
- [WARNING] a close during the squeeze dropped a blank already running --> FIXED (852dc0e458): ChatOpenCount judges it
- [WARNING] reset cleared the squeeze for a showing that opens squeezed --> FIXED (852dc0e458)
#### Iteration 14
**Reviewer model:** sonnet
- [WARNING] a list's first size (onAppear) skipped the squeeze handling --> FIXED (40e889bdf2)
- [WARNING] a check scheduled before the keyboard went down acted on the not-yet-laid-out list --> FIXED (40e889bdf2): squeezeHeld, 1.5 s
- [WARNING] chat created with the keyboard up; stale off-screen keyboard --> duplicates of recorded edges
#### Iteration 15
**Reviewer model:** opus
- [WARNING] the room's new look could rebuild a room whose end shows a send in progress --> FIXED (dc28709c4c)
- [WARNING] a keyboard up before the list is measured reads as a squeeze --> recorded edge (harmless: one extra look)
- [NIT] the grace test did not derive from the look timing; no boundary test --> FIXED (dc28709c4c)
#### Iteration 16
**Reviewer model:** sonnet
- [WARNING] x2 duplicates of recorded edges; [WARNING] handover to the detector undocumented --> comment (0a1ace6809)
- [NIT] a duplicated trailing comment; a garbled rule comment --> FIXED (0a1ace6809)

### Recorded edges (in the plan, not fixed)
- A chat created with the keyboard already up reads no keyboard: checked as before this change.
- An off-screen chat can hold a keyboard raised elsewhere until will-hide: errs toward skipping, only with no height.
- A look after a squeeze given up because the app left is not rescheduled; the ring still shows a real blank.
- The SwiftUI call sites have no unit test; the logic tests pin the rules.

## Rebase 2026-12-05T21:36:11Z
Squashed onto origin/main 2e5b441e17 for the merge pool; conflicts in BoardLogic.swift (main removed the list switch) and RoomView.swift (both checks kept, squeeze first). Logic tests main 3110/3110, room 1284/1284. diff_hash recomputed.
