---
pre_challenge: true
method: challenge-loop
branch: holdforever-9901
diff_hash: 68a88f2405d6e8608e62be578f435af2c8b8924fbb6261bd85decabc0dc112f0
validation: passed
subdir_audit: passed
timestamp: 2026-12-07T16:50:52Z
iterations: 4
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 4
**Converged:** Yes
**Total findings:** 26 (0 BLOCKERs, 7 WARNINGs, 1 CONVENTION, 18 NITs)
**Fixed:** 13 | **Deferred:** 2 | **Asked (awaiting user):** 0

kosmos#9901: on a Mac with no input for two hours and the new app on disk for two hours, a plain `hold` from the page
becomes the window's one Restart question instead of a wait for ever; the relaunch log line repeats hourly while it waits.
Checks each round: `--kosmos-app-stale-selftest` built with swiftc (119 PASS, 0 FAIL at the end), a negative control
built with the old `case .hold: return .wait` fails the ask row, and the four related JS test files 18 of 18. Both
browser-check gates rc 0 (a `Browser-check:` trailer: the only web/ change is a comment). Final validation (6j) passed
in a queued-heavy turn ending 10:50 CST: 4475 pass, 0 fail, subdir audit clean.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] native-app/main.swift:7015 - the two-hour bound timed the update (freshFor), not the absence; a person leaving at the two-hour mark was asked at once --> FIXED (706d613e74): the rule needs two hours of no input on the Mac (systemIdleSeconds) as well
- [WARNING] native-app/main.swift:7015 - reading aloud and hands-free conversation also answer a plain hold with no input --> DEFERRED: accepted and written in the plan (two hours with no key or mouse is rare; Not Now ends it)
- [WARNING] web/index.html:26988 - the page comment still said a hold means nothing would be lost --> FIXED (706d613e74)
- [NIT] PageSays.hold doc comment hard to parse and wrong --> FIXED (706d613e74)
- [NIT] a weakened CONTROL row's wording --> FIXED (706d613e74)
- [NIT] relaunchLogDue's backwards-clock arm untested --> FIXED (706d613e74), later removed (iteration 3)
- [NIT] systemUptime excludes sleep --> FIXED (706d613e74): stated in the plan

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 1 of the above
- [WARNING] native-app/main.swift:7196 - idle read twice (attended and idleFor) --> FIXED (b854a3126d): read once, attended derived from it
- [WARNING] native-app/main.swift:7276 - idleFor defaulted to 0, so a caller dropping it would pass every selftest row --> FIXED (b854a3126d): no default; every selftest call names it
- [NIT] lastRelaunchLog doc comment --> FIXED (b854a3126d)
- [NIT] the hold log wording incomplete --> FIXED (b854a3126d)
- [NIT] !attended redundant --> FIXED in iteration 3
- [NIT] after Not Now a hold waits as before --> FIXED (b854a3126d): stated in the plan

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 1 CONVENTION, 5 NITs
**Self-generated:** 1 of the above
- [CONVENTION] native-app/main.swift:10025 - an existing row still said a hold never asks --> FIXED (0b2b1b60cc)
- [WARNING] native-app/main.swift:7012 - `!attended` could never matter, and its CONTROL row tested an impossible state --> FIXED (0b2b1b60cc): term dropped, row replaced by input a minute ago
- [WARNING] native-app/main.swift:7279 - a blocking modal on a locked Mac stops the hourly line --> DEFERRED: accepted in the plan; the last line reads "next: ask the person", which tells it apart from a stopped loop
- [NIT] backwards-clock arm unreachable --> FIXED (0b2b1b60cc): removed with its row
- [NIT] a self-contradicting control message --> FIXED (0b2b1b60cc)
- [NIT] askToRestart and relaunchButtons comments omit the new caller --> FIXED (0b2b1b60cc)
- [NIT] the plan overstated the single idle read (macBusy reads again) --> FIXED (0b2b1b60cc): the plan says the decision reads once
- [NIT] a JS assertion message said a hold is never cut short --> FIXED (0b2b1b60cc)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [NIT] the wordsWaiting coupling at the askPerson call is implicit
- [NIT] no JS source-pattern test pins the hold rule (the Swift selftest runs in the bundle build)
- [NIT] the plan's counts could not be re-measured by the reviewer
**Converged** - no new BLOCKER, WARNING or CONVENTION.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | native-app/main.swift:7015 | BRANCH | bound timed the update, not the absence | FIXED | 706d613e74 |
| 2 | 1 | WARNING | native-app/main.swift:7015 | BRANCH | read-aloud also answers a plain hold | DEFERRED | accepted in the plan |
| 3 | 1 | WARNING | web/index.html:26988 | BRANCH | page comment said nothing would be lost | FIXED | 706d613e74 |
| 4 | 2 | WARNING | native-app/main.swift:7196 | SELF | idle read twice | FIXED | b854a3126d |
| 5 | 2 | WARNING | native-app/main.swift:7276 | BRANCH | idleFor default hid the wiring | FIXED | b854a3126d |
| 6 | 3 | CONVENTION | native-app/main.swift:10025 | BRANCH | row said a hold never asks | FIXED | 0b2b1b60cc |
| 7 | 3 | WARNING | native-app/main.swift:7012 | SELF | redundant attended term, impossible row | FIXED | 0b2b1b60cc |
| 8 | 3 | WARNING | native-app/main.swift:7279 | BRANCH | modal on a locked Mac stops the hourly line | DEFERRED | accepted in the plan |

### NITs (non-blocking, across all iterations)
- the wordsWaiting coupling at the askPerson call is implicit (iteration 4)
- no JS source-pattern test pins the hold rule; the Swift selftest runs in tools/build-kosmos-bundle.sh (iteration 4)

### Strengths (across all iterations)
- relaunchStep and relaunchLogDue stay pure, with boundary controls one second short on each condition
- the new path reuses askToRestart: asked at most once, held under the app's own dialogs, words-may-be-lost wording
- idleFor is required, so no caller can leave the absence unmeasured
- the hourly line tells a loop still asking from one that stopped, the premise the plan names as weakest
