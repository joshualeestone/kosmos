---
pre_challenge: true
method: challenge-loop
branch: rotate-8046
diff_hash: 69671ee8b86d5b4b87c83ac4c2c8a98af1503c4c0eda8082528da54d50bbdc0b
validation: passed
subdir_audit: passed
timestamp: 2026-12-07T15:23:21Z
iterations: 13
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 13, stacked on older-8046 (#10347, slice B), itself on perms-8046 (#10329).
**Converged:** Yes. Round 13 (opus) found no BLOCKER, WARNING or CONVENTION; its four NITs are deferred below with reasons.
**Diff reviewed:** `git diff older-8046...HEAD` (this branch's own change). The hash above is the hook's
`origin/main...HEAD` form, which also carries the branches below it.
**Final validation:** 805a0550cf (the last code change, on older-8046's converged code), Gradle testDebugUnitTest +
assembleDebug through tools/queued-heavy.sh: 702 tests, 0 failures, 0 errors, 0 skipped. Emulator checks in the same
turn on a read-only Android 15 AVD (port 5590): pages and place kept across a rotation, a page in the air lands once, the
newest followed, a message arriving across it raises the capsule, no crash. Rebased since with the stack (own patch
byte-identical); then the evidence folder, the plan's Verified section and this proof only.
**Rebased 2026-12-07** onto android-shell-8046 at 98e202975a (#10347 and #10356 merged). Conflicts in android/README.md
(C's Copy text bullet kept beside rotate's two rewritten bullets) and ChatFixtureActivity.kt (both imports kept); every
line rotate adds or removes is identical to c15a38a4fa (Raiden reviewed), only hunk offsets moved. Re-run at ca3452f33e
through tools/queued-heavy.sh: Gradle 734 tests, 0 failures; the rotation checks (place kept, a page in the air asked
once, the end followed, the capsule) as before, FATAL 0. The hash moved with the base.
**Reviewer models:** opus (odd rounds), sonnet (even rounds).

### Per-Iteration Breakdown

#### Iteration 1 (opus)
- [WARNING] a bare saved marker could be consumed by another chat's opening after a refused restore: FIXED (the poller's own opening id saved and compared).
- [WARNING] the capsule cleared on the first composition after a restore (an empty layout reads as at the end): FIXED.
- [WARNING] the place restored by index only, so a page landing in the rotation moves the reader: FIXED (first message's key saved too).
- [WARNING] the fixture cancelled a page in the air on rotation, unlike the app: FIXED (kept scope).
- [NIT] hedged claim about the signed-out hand-back; a test assertion that could not fail: FIXED.

#### Iteration 2 (sonnet)
- [WARNING] merging the two capsule clears lost the strict test's own change: FIXED (two collectors).
- [WARNING] a reader at the newest message restored by the top message only: FIXED (at-the-end saved, followed back).
- [WARNING] a message arriving in the rotation never offered: FIXED (newest shown saved; capsule).
- [WARNING] a leftover value for the same chat: stated, then fixed in round 3.

#### Iteration 3 (opus)
- [WARNING] a refused restore of the same chat kept everything reopen() clears: FIXED (the Agents host reopens it).
- [WARNING] the restore's capsule rule differed from the follow-down's: FIXED. [WARNING] plan checks incomplete: FIXED.

#### Iteration 4 (sonnet)
- [WARNING] a save before any layout lost the place: FIXED (held values kept). [WARNING] the loose clear on the first layout after a restore: FIXED.

#### Iteration 5 (opus)
- [WARNING] the skip depended on effect timing: FIXED (three-state reading). [WARNING] the restore ask not repeated before the first layout: FIXED.
- [WARNING] a chat accepted but closed before it was drawn kept a matching leftover: FIXED (reopen whenever a chat stops being the open one).

#### Iteration 6 (sonnet)
- [WARNING] the reopen rule untested: FIXED (chatLeft, tested). [WARNING] a poller made only to reopen it: FIXED (ChatPollers.existing).
- [WARNING] a chat under another tab still resets on rotation: DEFERRED as out of scope, stated (as before this change; the card is the chat on screen).

#### Iteration 7 (opus)
- [WARNING] a reader one line short of the end got neither follow nor capsule: FIXED (the loose test saved).

#### Iteration 8 (sonnet)
- [WARNING] the arriving-message rule untested: FIXED (cameMeanwhile, tested). [WARNING] a saved chat dropped at a sign-in not reopened: FIXED.

#### Iteration 9 (opus)
- [WARNING] a reader followed back still got a capsule that could stick: FIXED.

#### Iteration 10 (sonnet)
- [WARNING] README did not say a reader one line short is followed back: FIXED. Two repeats of the untested Compose wiring: DEFERRED (covered by the emulator run, which passed).

#### Iteration 11 (opus)
- [WARNING] a capsule raised by the restore cleared by the first layout: FIXED. [WARNING] effects keyed on the first opening only: FIXED (keyed on it).

#### Iteration 12 (sonnet)
- [WARNING] the saved place as a positional array: FIXED (named classes). A repeat of the emulator-coverage point: the arriving-message case added to the run.

#### Iteration 13 (opus)
- [NIT] a pixel offset lands on another line of a tall message after reflow: DEFERRED (the right message is kept; the list's own state has the same limit).
- [NIT] an unsettled send as the anchor changes key in the rotation: DEFERRED (needs that send and a page landing in the same rotation).
- [NIT] a capsule kept while one line short in the new shape: DEFERRED (the strict test still clears it at the end).
- [NIT] the fixture's static scope outlives a finished activity: DEFERRED (debug-only).
