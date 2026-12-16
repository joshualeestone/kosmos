---
pre_challenge: true
method: challenge-loop
branch: swipe-11267
diff_hash: a9d1ff8269d285f6f1645f435469e341de2ea068efb3c8e035783b1e74c04778
validation: passed
subdir_audit: passed
timestamp: 2026-12-16T17:58:15Z
iterations: 2
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 2
**Converged:** Yes. Round 2 raised no BLOCKER; its two WARNINGs and one NIT were fixed in b370e13170 and run green on a hosted Mac.
**Base reviewed against:** origin/main at review time; rebased clean onto 8a5a87848d (main's iOS changes touch none of these files; no line of this branch changed).
**Fixed:** round 1's four code WARNINGs, the test WARNING, three NITs; round 2's two WARNINGs and one NIT | **Accepted:** two, below | **Asked:** 0

### Validation

No Xcode on the fleet Mac while Josh uses Kosmos (Splinter 12-16), so every compile and run was on GitHub's hosted Mac
(macos-latest, iPhone 17e simulator, iOS 26.5) through a throwaway branch workflow, now removed:
every ios/LogicTests runner passed (0 failed), and `WebFileUITests.testAMessagesFilesSwipeInOneViewer` and
`DesignShotsUITests.testAMessagesFilesSwiped` passed. Runs: 49833557201 (red: no title on iOS 26), 49841742108 (red:
close label, light check), 49844891279 (green, pictures on the card), 49854056854 (green, round 1 fixes),
49860344745 (green, round 2 fixes, b370e13170). The pull request's own iOS workflow runs the full UI suites.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
- [WARNING] close() dismissed Quick Look itself, so a share sheet over it closed and the viewer stayed --> FIXED: dismissed from its presenter
- [WARNING] a present UIKit refused left isOpen true for good --> FIXED: present completion, and a nil controller on the tick, finish
- [WARNING] cleanup depended on the opening view's object --> FIXED: FilesPreviewController holds the viewer and reports when it is gone
- [WARNING] tests did not prove once-only, same place, late draw --> FIXED for once-only and same place; ACCEPTED for the late draw (the pictures show it; an assertion needs a debug marker)
- [WARNING] the title drops the file's name --> ACCEPTED: Josh asked for "3 of 6"; the name is in Quick Look's list
- [WARNING] a late dismiss could end a newer viewer --> FIXED: end(id) checks the controller
- [NIT] timer paused while dragging --> FIXED: common mode
- [NIT] comments named a test that does not exist --> FIXED
- [NIT] Swift 6 Sendable of the item --> not done: the app is in Swift 5 mode
- [NIT] the not-opened note without file protection --> FIXED

#### Iteration 2
**Reviewer model:** sonnet
- [WARNING] the once-only assertions could race the 0.25 s label tick --> FIXED: waited for, up to 3 s
- [WARNING] closed while sliding in could leave an unowned viewer --> FIXED: the present completion dismisses it
- [NIT] a same-file reopen inside an old fetch's last instant could remove its file --> not done: needs the exact window, one file, reopened again works
- [NIT] the card's frame read while the list settled --> FIXED: read once two reads agree
