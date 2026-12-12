---
pre_challenge: true
method: challenge-loop
branch: signinhint-10937
diff_hash: 83bd141cbbfa08adec03fd31b309e96bd281c212d1d31d58d35d1362674dfb27
validation: passed
subdir_audit: passed
timestamp: 2026-12-12T23:49:13Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8
**Converged:** No. Stopped at the 8-round cap (Splinter's standing usage rule, 2026-10-22: review loops cap at 8 rounds, past 8 only with a BLOCKER, leftovers to a follow-up card). Round 8 raised no BLOCKER; its two WARNINGs and NITs are on kosmos#10946.
**Total findings:** 30 actionable (1 BLOCKER, 25 WARNINGs, 4 CONVENTION-level comment fixes counted with NITs below) plus NITs
**Fixed:** 26 | **Deferred:** 4 (reasons below) | **Carried to kosmos#10946:** 2 WARNINGs, 2 NITs | **Asked:** 0

Validation: `validation_log_run_or_skip` PASSED at hash 83bd141cbbfa (pre-pr: 75 test files and the gates, 0 failed); iOS LogicTests 3208/3208 and signup 121/121 at every round; ios.ui-classes-on-ci-9815 5/5. The iPhone UI tests run only on CI's hosted Macs (no simulator on this Mac).

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 2 WARNINGs, 5 NITs
**Self-generated:** 0 of the above
- [BLOCKER] TextSetupUITests.swift:32 - `staticTexts.containing(...)` never matches a static text's own label --> FIXED (8b5184724e): `.matching`
- [WARNING] SignInView.swift:679 - the scroll ran only on a focus change, which can stay true across the step change --> FIXED (8b5184724e): also on the step change
- [WARNING] LogicTests/main.swift:6205 - the logic check tested a join the view did not use --> FIXED (8b5184724e): one shared lead constant with its space
- [NIT] pad read before it settled; 0.4 s guess; fixed-sign-in label; stale comments; plan line --> partly FIXED (settle, comments), rest carried

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] SignInView.swift:1127 - unused `newHere` view --> FIXED (9ab2c04dd2)
- [WARNING] SignInView.swift:681 - no scroll after an error grows the column --> FIXED (9ab2c04dd2)
- [WARNING] SignInView.swift:706 - the step checked only when scheduled --> FIXED (9ab2c04dd2): re-checked when the timer fires
- [NIT] stale doc comment; fixed-sign-in label (stated in plan); test messages --> FIXED

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 5 NITs
**Self-generated:** 0 of the above
- [WARNING] TextSetupUITests.swift:45 - above-the-pad check cannot see a button scrolled off the top --> FIXED (bb6f17874a): isHittable and top edge
- [WARNING] TextSetupUITests.swift:44 - a skipped pad check read as a pass --> FIXED (bb6f17874a), then made a failure in iteration 5
- [NIT] in-card check vs spam line --> FIXED; shapes and radius differences --> stated in plan for the look review

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 3 NITs
**Self-generated:** 1 of the above (the top-edge check written in iteration 3)
- [WARNING] TextSetupUITests.swift:56 - top edge was the window, which content never passes --> FIXED (4e053a3339): the Back bar's bottom
- [WARNING] TextSetupUITests.swift:46 - no test could fail if the scroll were removed --> FIXED (4e053a3339): a large-text UI test; ui-sample.sh TextSetupUITests 7 -> 8
- [WARNING] SignInView.swift:1060 - the view's sentence only half checked --> FIXED (4e053a3339): prefix and suffix asserted
- [NIT] Reduce Motion; width check of the pair --> FIXED

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 5 WARNINGs, 5 NITs
**Self-generated:** 2 of the above (the 3 s pad waits from iterations 3 and 4)
- [WARNING] TextSetupUITests.swift:337, :298 - a slow pad passed silently --> FIXED (aae24a7221): 20 s wait, then XCTFail
- [WARNING] SignInView.swift:89 - a fixed delay, not the pad --> FIXED (aae24a7221): also on the space shrinking
- [WARNING] SignInView.swift:70 - at accessibility sizes the card scrolls above --> DEFERRED: accepted trade-off, stated in plan (buttons finish the sign-in; VoiceOver reads the card first)
- [WARNING] SignInView.swift:117 - Sign in did not fill the row's height --> FIXED (aae24a7221): primary(fill:)
- [NIT] Back existence; comment placement; VoiceOver comment --> FIXED; label weights and history comments --> DEFERRED, stated in plan

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 4 WARNINGs, 4 NITs
**Self-generated:** 1 of the above (the height trigger from iteration 5)
- [WARNING] SignInView.swift:695 - the scroll could fight the person's own scrolling --> FIXED (3d7902829a): height trigger only when it shrank
- [WARNING] TextSetupUITests.swift:84 - the large-text test could pass if the column fit --> FIXED (3d7902829a): asserts the overflow first
- [WARNING] TextSetupUITests.swift:116 - a press during the scroll --> FIXED (3d7902829a): settle before the press
- [WARNING] SignInView.swift:752 - the company link under the pad --> FIXED (3d7902829a): above the row
- [NIT] half-step indent around ScrollViewReader --> DEFERRED: reindenting the whole body would bury the change in the diff

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 5 NITs
**Self-generated:** 1 of the above (the height trigger from iteration 6)
- [WARNING] SignInView.swift:688 - landscape: a rotation read as the pad, and the bottom anchor hides the boxes --> FIXED (6bccb61a31): width must match; no scroll under 300 pt
- [NIT] company link shape; SignUp.sendAgain constant; the pair read at rest; comments --> FIXED (6bccb61a31)

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 3 NITs
**Self-generated:** 0 counted (both cite iteration-7 lines; not acted on, so not classified)
- [WARNING] SignInView.swift:725 - the row lands flush with the pad edge --> CARRIED to kosmos#10946 (cap)
- [WARNING] SignInView.swift:729 - the landscape guard reads the height when the timer fires --> CARRIED to kosmos#10946 (cap)
- [NIT] codeSentWords tests a helper, not the view's join --> CARRIED to kosmos#10946
- [NIT] iOS 17 onChange deprecation --> no action (file's existing form, iOS 16 target)
- [NIT] the default-text test depends on the CI device fit --> CARRIED to kosmos#10946

### Outstanding questions (ASKED)
None.

### NITs (non-blocking, across all iterations)
- Send again uses the pill's subheadline beside Sign in's body text (iteration 5; Mona's look review accepted the pill style)
- History comments still say "New to Kosmos?" where they quote 12-02 (iterations 2 to 6)
- Only this step's Sign in has the 12 pt radius (iteration 3; for the look review)

### Strengths (across all iterations)
- The sentence is built from constants around the address, and the logic test masks two addresses to prove it reads the same for every address (kosmos#2664) (every iteration)
- The fresh sign-in step keeps its own unchanged case (iterations 1 to 8)
- Every new button is disabled while busy; VoiceOver reads Sign in first inside the row (iterations 3 to 8)
