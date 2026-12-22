---
pre_challenge: true
method: challenge-loop
branch: duotop-11677
diff_hash: c51e63feb6e31acb69bd47dd42cb950262de1b1fb083c2c3377f6122d10ce798
validation: passed
subdir_audit: passed
timestamp: 2026-12-22T21:15:38Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8
**Converged:** No. Stopped at the usage rule's cap (Splinter, 10-22 and 10-26: "stop at 8 unless a BLOCKER is open").
Round 8 raised no BLOCKER; its three WARNINGs are deferred in the plan, so nothing unreviewed lands after the last round.
**Total findings:** 57 (1 BLOCKER, 31 WARNINGs, 0 CONVENTIONs, 25 NITs)
**Fixed:** 24 | **Deferred:** 8 | **Asked (awaiting user):** 0

Validation (validation_log_run_or_skip plus the subdir audit) passed before iteration 1 and after every iteration's
commit: 554 tests, 0 failures, audit rc 0 each time; last on 492adc4420. Nothing on this computer can build iOS, so
the Swift was built by CI's ios-duo workflow on a throwaway probe branch (duotop-11677-probe). Mutation run 51166515412
(the strip test without its regular-height check, phone arm only) is RED as required: the phone turned (window 874 by
402), the strip layout showed (DuoTabsUITests.swift:170) and Add agent sat mid-bar at x 450 (DuoTabsUITests.swift:179).

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 4 WARNINGs, 0 CONVENTIONs, 2 NITs
- [BLOCKER] AgentsView.swift TabStripReader: a phone held sideways (compact width, safe area narrows the page) read as the strip --> FIXED (e1326dbd28): regular height required
- [WARNING] AgentsView.swift: measured the key window, not the view's own --> FIXED (e1326dbd28): WindowWidthReader
- [WARNING] AgentsView.swift: the screen heading was lost to VoiceOver in strip mode --> FIXED (e1326dbd28): ScreenHeading background
- [WARNING] AgentsView.swift: first frame may draw the old layout --> DEFERRED: unmeasured; the check needs a layout first
- [WARNING] DuoTabsUITests.swift: Agents only, and not "right of the picker" --> FIXED (e1326dbd28)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 5 WARNINGs, 0 CONVENTIONs, 3 NITs
- [WARNING] fixed 44-pt capsule height ignores large type --> FIXED (90e95d4993): minHeight
- [WARNING] interactive glass competes with the inner controls --> FIXED (90e95d4993): plain glass
- [WARNING] inBar reads frames before the bar settles --> FIXED (90e95d4993): settle wait
- [WARNING] Tasks screen not exercised --> FIXED (90e95d4993)
- [WARNING] empty capsule when Tasks has no actions --> DEFERRED: TasksView always passes newTask (TasksView.swift:48)
Also in 90e95d4993, asked by Splinter: the sideways-iPhone CI arm.

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 4 WARNINGs, 0 CONVENTIONs, 4 NITs
- [WARNING] buttons in one principal item lose their 44-pt targets --> FIXED (d64d5f2a77): kosmosBarTarget, strip only
- [WARNING] plan contradicted the build (two-condition rule, sideways out of scope) --> FIXED (d64d5f2a77)
- [WARNING] test header said sideways is never checked --> FIXED (d64d5f2a77)
- [WARNING] phone heading check cannot tell the layouts apart --> FIXED (d64d5f2a77): comment and message say what it guards

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 5 WARNINGs, 0 CONVENTIONs, 4 NITs
- [WARNING] inBar read the bar once, before the wait --> FIXED (45ec5a6b16)
- [WARNING] phone pick could take an unexpected model, sorted by name --> FIXED (45ec5a6b16): allow-list, by number
- [WARNING] mutation evidence missing --> FIXED: run 51166515412 red, cited above
- [WARNING] long computer name or large type in a centred item --> DEFERRED: recorded as a known limit in the plan
- [WARNING] Tasks bar skipped when its tab is absent --> DEFERRED: the run prints a UI-NOTE line

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 4 WARNINGs, 0 CONVENTIONs, 3 NITs
- [WARNING] 44-pt target outside the Menu does not grow its tap area --> FIXED (96c1d24420): inside the labels
- [WARNING] stale captured size class on iOS 16 could re-open the landscape bug --> FIXED (96c1d24420)
- [WARNING] ios-duo.yml paths missed ProjectsView and TasksView --> FIXED (96c1d24420)
- [WARNING] kosmos-bar-strip absence had no positive arm --> FIXED (96c1d24420): asserted present on 27.2, absent on 27.0

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 2 NITs
- [WARNING] return tap to Agents unguarded --> FIXED (7f12e61417)
- [WARNING] geometry closures still passed captured size classes --> FIXED (7f12e61417): size classes kept in state
- [WARNING] pre-iOS 26 branch untested --> FIXED (7f12e61417): commented as the compile fallback

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 4 NITs
- [WARNING] tab taps by firstMatch could hit a page's own button --> FIXED (cb4ec17d2d): tab() helper
- [WARNING] tab trip ran before the list checks --> FIXED (cb4ec17d2d): moved last
- [WARNING] phone arm pays a second 27.2 build --> DEFERRED (a call): its own red line and shots; reversible

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 3 NITs
- [WARNING] picker read without a wait after a tab switch --> DEFERRED: last round; the CI run shows whether it flakes
- [WARNING] Add agent read without a wait after the turn --> DEFERRED: same; the mutation run found it in place
- [WARNING] long-name limit has no CI arm --> DEFERRED: already recorded (iteration 4)

### Strengths noted across rounds
- [STRENGTH] One shared KosmosBarHeading for Agents, Projects and Tasks; outside strip mode the old toolbar exactly.
- [STRENGTH] Three-condition detection on the view's own window; phones, iPads and two panes keep their bars.
- [STRENGTH] Arms check each other: strip identifier present on 27.2, absent on 27.0 and on the phone; the phone arm fails if it does not turn.
