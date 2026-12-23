---
pre_challenge: true
method: challenge-loop
branch: pillname-11800
diff_hash: ae028aada20c7fc31d5bf045d1ee3581cffef9b98305230fed908758b8f71202
validation: passed
subdir_audit: passed
timestamp: 2026-12-23T23:28:37Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8
**Converged:** No. Stopped after iteration 8 under the operator's standing rule in must-follow.md: "Review loop cap is 8; only an open BLOCKER earns round 9." Iteration 8 raised no BLOCKER; its one WARNING was fixed in 131de436ba and validated.
**Total findings:** 27 actionable (1 BLOCKER, 23 WARNINGs, 0 CONVENTIONs) plus 1 initial-validation failure; NITs listed below
**Fixed:** 27 | **Deferred:** 0 | **Asked (awaiting user):** 0

Validation: the first run failed on ios.ui-classes-on-ci-9815.test.js (it pins the ios-duo DuoTabsUITests count at 2); fixed in 24f9736640. The final run on 131de436ba passed (pre-pr gate and subdir audit both 0).

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] AgentsView.swift:920 / DuoTabsUITests.swift: the Farah control could not tell "measured whole" from "never measured" --> FIXED (1db6215105: reading starts "name unmeasured")
- [WARNING] AgentsView.swift:892: on the one-line arm the fixedSize name reads whole by construction even when under the pill --> FIXED (1db6215105: overlap with the status counts as cut)
- [WARNING] DuoTabsUITests.swift:227: "Dana" may fit beside the pill without the fix, so the control could pass --> FIXED (1db6215105: XXXL run added; later the long-names run)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 3 of the above
- [WARNING] AgentsView.swift:893: two flexible children (role maxWidth infinity and a Spacer) compete --> FIXED (872c2446a2)
- [WARNING] AgentsView.swift:898: stacked arm not full width, tap target shrinks --> FIXED (872c2446a2)
- [WARNING] DuoTabsUITests.swift:224: Farah may be off screen at XXXL in a lazy List --> FIXED (872c2446a2: scrolls to her)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 3 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 4 of the above
- [BLOCKER] AgentsView.swift:890: a pill row with no role shrank to its content (pill beside the name, right side not tappable) --> FIXED (a07dd2a8f2; fix completed in b98a3c7b4f, iteration 4 re-raised it)
- [WARNING] DuoTabsUITests.swift:236: reading read before the probe settles --> FIXED (a07dd2a8f2)
- [WARNING] DuoTabsUITests.swift:217: nothing proved the XXXL argument took effect --> FIXED (a07dd2a8f2: row height check)
- [WARNING] DuoTabsUITests.swift:226: Dana could scroll away while finding Farah --> FIXED (a07dd2a8f2)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 3 of the above
- [WARNING] AgentsView.swift:889: role-less pill row: the iteration-3 fix covered only the tap area --> FIXED (b98a3c7b4f: name column takes the width)
- [WARNING] DuoTabsUITests.swift:235: Farah read before waitForExistence --> FIXED (b98a3c7b4f)
- [WARNING] DuoTabsUITests.swift:236: Dana and Farah needed on screen together after blind drags --> FIXED (b98a3c7b4f: Dana read first)

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 3 of the above
- [WARNING] AgentsView.swift:883: branching on showsPill lost the pill's crossfade on Idle to Working --> FIXED (9b39d82710: one ViewThatFits for every row)
- [WARNING] AgentsView.swift:898: both ViewThatFits arms wrote the same probe state --> FIXED (9b39d82710: per-arm readings, only an arm on screen counts)
- [WARNING] AgentsView.swift:928: overlap check failed open without the status frame --> FIXED (9b39d82710)

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 2 of the above
- [WARNING] DuoTabsUITests.swift:214: nothing showed the stacked arm is ever used --> FIXED (955bb2aa0d: reading names the arm; KOSMOS_SAMPLE_LONGNAMES run must stack)
- [WARNING] DuoTabsUITests.swift:240: nothing ever expected "name cut" --> FIXED (955bb2aa0d: Farah's long name, no pill, must read cut)

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 4 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 4 of the above
- [WARNING] plan:37: the control branch held the iteration-1 test --> FIXED (plan says rebuild from the final commit; rebuilt as c911aa3264)
- [WARNING] DuoTabsUITests.swift:255: long run accepted "name cut, stacked" --> FIXED (f0e16e2067: exact "name whole, stacked")
- [WARNING] DuoTabsUITests.swift:235: measured() did not wait for a settled value --> FIXED (f0e16e2067: same value twice 0.5 s apart)
- [WARNING] plan Proof: a red control for the wrong reason would count --> FIXED (f0e16e2067: plan names the required failure message)

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 2 NITs
**Self-generated:** 1 of the above
- [WARNING] DuoTabsUITests.swift:262: default run accepted "name whole, stacked" --> FIXED (131de436ba: exact "name whole, one line" at the default size)

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 0 | 0 | BLOCKER | ios.ui-classes-on-ci-9815.test.js:277 | BRANCH | initial-validation: pinned want=2 | FIXED | 24f9736640 |
| 1 | 1 | WARNING | AgentsView.swift:920 | BRANCH | control cannot tell unmeasured | FIXED | 1db6215105 |
| 2 | 1 | WARNING | AgentsView.swift:892 | BRANCH | fixedSize name reads whole by construction | FIXED | 1db6215105 |
| 3 | 1 | WARNING | DuoTabsUITests.swift:227 | BRANCH | short name may fit without the fix | FIXED | 1db6215105 |
| 4 | 2 | WARNING | AgentsView.swift:893 | SELF | two flexible children | FIXED | 872c2446a2 |
| 5 | 2 | WARNING | AgentsView.swift:898 | SELF | stacked arm not full width | FIXED | 872c2446a2 |
| 6 | 2 | WARNING | DuoTabsUITests.swift:224 | SELF | Farah off screen at XXXL | FIXED | 872c2446a2 |
| 7 | 3 | BLOCKER | AgentsView.swift:890 | SELF | role-less pill row shrinks | FIXED | a07dd2a8f2, b98a3c7b4f |
| 8 | 3 | WARNING | DuoTabsUITests.swift:236 | SELF | reading before probe settles | FIXED | a07dd2a8f2 |
| 9 | 3 | WARNING | DuoTabsUITests.swift:217 | SELF | XXXL not proven | FIXED | a07dd2a8f2 |
| 10 | 3 | WARNING | DuoTabsUITests.swift:226 | SELF | Dana scrolls away | FIXED | a07dd2a8f2 |
| 11 | 4 | WARNING | AgentsView.swift:889 | SELF | role-less fix covered tap only | FIXED | b98a3c7b4f |
| 12 | 4 | WARNING | DuoTabsUITests.swift:235 | SELF | Farah read before exists | FIXED | b98a3c7b4f |
| 13 | 4 | WARNING | DuoTabsUITests.swift:236 | SELF | blind drags | FIXED | b98a3c7b4f |
| 14 | 5 | WARNING | AgentsView.swift:883 | SELF | crossfade lost | FIXED | 9b39d82710 |
| 15 | 5 | WARNING | AgentsView.swift:898 | SELF | shared probe state across arms | FIXED | 9b39d82710 |
| 16 | 5 | WARNING | AgentsView.swift:928 | SELF | overlap fails open | FIXED | 9b39d82710 |
| 17 | 6 | WARNING | DuoTabsUITests.swift:214 | SELF | stacked arm never shown | FIXED | 955bb2aa0d |
| 18 | 6 | WARNING | DuoTabsUITests.swift:240 | SELF | "name cut" never expected | FIXED | 955bb2aa0d |
| 19 | 7 | WARNING | pillname-11800.md:37 | SELF | stale control branch | FIXED | f0e16e2067 |
| 20 | 7 | WARNING | DuoTabsUITests.swift:255 | SELF | long run too loose | FIXED | f0e16e2067 |
| 21 | 7 | WARNING | DuoTabsUITests.swift:235 | SELF | unsettled read | FIXED | f0e16e2067 |
| 22 | 7 | WARNING | plan Proof | BRANCH | control red for the wrong reason | FIXED | f0e16e2067 |
| 23 | 8 | WARNING | DuoTabsUITests.swift:262 | SELF | default accepted stacked | FIXED | 131de436ba |

### NITs (non-blocking, across all iterations)
- [NIT] AgentsView.swift: at accessibility sizes a wrapped name reads as cut (iteration 1; comment added)
- [NIT] AgentsView.swift: Debug VoiceOver hears the reading as the row's value (iterations 1, 3, 5; comment says so)
- [NIT] AgentsView.swift: a row switching arms changes height without the crossfade (iterations 1, 3; in the plan)
- [NIT] AgentsView.swift: onChange closures compared stale captured widths (iteration 2; fixed by observing the comparison)
- [NIT] DuoTabsUITests.swift: no assertion the list is the narrow pane (iteration 2; fixed, <= 360)
- [NIT] AgentsView.swift: the probe repeated the name's font (iteration 3; fixed, shared nameFont)
- [NIT] AgentsView.swift: FrameProbe used global frames (iteration 5; fixed, row-local coordinate space)
- [NIT] DuoTabsUITests.swift: drags assume Farah is below Dana (iterations 5, 8)
- [NIT] AgentsView.swift: stacked arm pill aligned trailing (iteration 6; fixed)
- [NIT] AgentsView.swift: the gap shrank from 32 to 8 (iteration 6; fixed, 32)
- [NIT] BoardClient.swift: LONGNAMES with SEND_WORKS or RETURN_FLIP (iteration 7; comment, and sample stored once)
- [NIT] AgentsView.swift: accessibility arm shared armShown[1] (iteration 7; fixed, arm 2)
- [NIT] DuoTabsUITests.swift: drag x assumed the window at the screen origin (iteration 7; fixed)
- [NIT] ios.ui-classes-on-ci-9815.test.js:265: the header's count-guard sentence covers DuoPanes only (iteration 7; pre-existing, left)
- [NIT] DuoTabsUITests.swift: no run reads a pill and an unread bubble together (iteration 8; left)
- [NIT] DuoTabsUITests.swift: the long run's stacking depends on the pane width (iteration 8; the hosted run's printed frame settles it)

### Strengths (across all iterations)
- showsPill is the one test for drawing the pill and choosing the layout (iterations 1 to 8)
- All probes, the reading and the sample hook are under #if DEBUG; Release keeps main's code paths apart from the layout (iterations 1, 2, 5, 7)
- The test checks its own preconditions: narrow pane, Dana Working, XXXL took effect, a per-run control, a reading that can say cut (iterations 5 to 8)
- The workflow count and its pinned Node test move together (iterations 1, 2, 4)
