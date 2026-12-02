---
pre_challenge: true
method: challenge-loop
branch: forcelist-9698
diff_hash: f653662f482b54d848e70f173cffe7231b34d3d03555dbccd9bf2730dd473879
validation: passed
subdir_audit: passed
timestamp: 2026-12-02T23:20:13Z
iterations: 7
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 7
**Converged:** Yes
**Total findings:** 31 (0 BLOCKERs, 14 WARNINGs, 0 CONVENTIONs, 17 NITs)
**Fixed:** 13 | **Deferred:** 18 | **Asked (awaiting user):** 0

Final validation on 6c4affa7cb: ios/LogicTests/run.sh VERDICT PASS 2951/2951 (no simulator), validation helper
PASSED (hash f653662f482b), subdir CLAUDE.md audit clean. server.listswitch-9697.test.js and
ios.fresh-install-9471.test.js 7/7 after the last change.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] ios/Kosmos/KosmosApp.swift: the DEBUG KOSMOS_SAMPLE_UIKITLIST_UNSET hook runs after the once --> DEFERRED: a pre-existing debug hook that must run last (it asks for an unset switch); the UI test does not read the note
- [NIT] ios/LogicTests/main.swift: a duplicated removePersistentDomain line --> FIXED (000ec77d9e)
- [NIT] two style nits on comment wording --> DEFERRED: wording only

#### Iteration 2
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] engine/listswitch.js: the board report's meaning of unset/on changes after the force, unrecorded --> FIXED (d834a33bf0; wording later moved to the plan, 6c4affa7cb)
- [WARNING] ios/Kosmos/KosmosApp.swift:24: a run begun before first unlock keeps off for that run --> FIXED in the plan's weakest premise (d834a33bf0)
- [NIT] ios/LogicTests/main.swift:7366: the never-set arm could not fail on its second half --> FIXED (d834a33bf0: checks the stored value and the marker)
- [NIT] plan: stale "stacked on #9710" --> FIXED (d834a33bf0)
- [NIT] plan: weakest premise should be the ruling, not the storage wipe --> FIXED (d834a33bf0)

#### Iteration 3
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 1 of the above
- [WARNING] ios/Kosmos/BoardLogic.swift:909: switch and marker are two writes --> DEFERRED: reviewer agrees the order (switch first) is the safe one; a kill re-forces on, the intended state
- [WARNING] ios/Kosmos/KosmosApp.swift:27: listSwitchChanged depends on listSwitchLaunch having written this build's note --> DEFERRED: listSwitchLaunch has no early return, it always writes the note; LogicTests walk the order
- [NIT] ios/Kosmos/BoardLogic.swift:901: "Splinter 12-02" provenance will go stale --> DEFERRED: provenance is the point
- [NIT] engine/listswitch.js:15: "never unset from build 81" overstated (SELF) --> FIXED (161555c6d9)

#### Iteration 4
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 2 of the above
- [WARNING] engine/listswitch.js:30 and comments: "build 81" is not tied to anything in code and 81 is already out (SELF) --> FIXED (77f48927b0: no build number in code)
- [WARNING] KosmosApp.swift:28: the forcing build's own report shows the value from before (SELF) --> FIXED (77f48927b0, then moved to the plan in 6c4affa7cb)
- [WARNING] plan:41: the PR description should repeat the ruling premise up top --> FIXED in the PR body
- [NIT] ios/LogicTests/main.swift:7359: key retyped as a literal --> DEFERRED: LogicTests do not compile ChatView; same pattern as the #9645 tests beside it
- [NIT] BoardLogic.swift:907: @discardableResult unneeded --> DEFERRED: harmless, the tests call it for its side effect

#### Iteration 5
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
**Duplicates of prior findings (confirmed resolved):** 3 (pre-unlock run, two writes, ruling premise)
- [WARNING] BoardLogic.swift:905: no record of which phones were overridden --> DEFERRED: the #9697 report sent at that build's first launch records value off for exactly those phones
- [NIT] LogicTests: no full-init test of a kept off after the marker --> DEFERRED: covered at function level, as the reviewer notes
- [NIT] ios.fresh-install-9471.test.js:21: text-pinned assertion is brittle --> DEFERRED: deliberate, pre-existing pattern

#### Iteration 6
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 2 NITs
**Self-generated:** 2 of the above
**Duplicates of prior findings (confirmed resolved):** 2 (key literal, PR body premise)
- [WARNING] engine/listswitch.js:30: the NOTE's added sentence leaves unset/value on misdescribed (SELF) --> FIXED (6c4affa7cb: the board note is left exactly as main has it; how to read later reports is in the plan)
- [NIT] engine/listswitch.js:15: "one build" is per phone, not global (SELF) --> FIXED (6c4affa7cb, removed with the sentence)
- [NIT] commit 6ddfa91ee7 subject says build 81 --> DEFERRED: rewriting a pushed-history subject is not worth a force push; the plan says 82

#### Iteration 7
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 0 NITs (new)
**Self-generated:** 0 of the above
**Duplicates of prior findings (confirmed resolved):** 6 (two writes, note coupling, ruling premise, debug hook, text-pinned test, pre-unlock)
**Converged** - no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | KosmosApp.swift | BRANCH | debug UNSET hook after the once | DEFERRED | must run last |
| 2 | 1 | NIT | LogicTests/main.swift | BRANCH | duplicated cleanup | FIXED | 000ec77d9e |
| 3 | 2 | WARNING | engine/listswitch.js | BRANCH | report meaning changes | FIXED | d834a33bf0, 6c4affa7cb |
| 4 | 2 | WARNING | KosmosApp.swift:24 | BRANCH | pre-unlock run keeps off | FIXED | plan, d834a33bf0 |
| 5 | 2 | NIT | LogicTests/main.swift:7366 | BRANCH | arm could not fail | FIXED | d834a33bf0 |
| 6 | 2 | NIT | plan:3 | BRANCH | stale stacking | FIXED | d834a33bf0 |
| 7 | 2 | NIT | plan:34 | BRANCH | weakest premise | FIXED | d834a33bf0 |
| 8 | 3 | WARNING | BoardLogic.swift:909 | BRANCH | two writes | DEFERRED | safe order |
| 9 | 3 | WARNING | KosmosApp.swift:27 | BRANCH | note-move coupling | DEFERRED | no early return |
| 10 | 3 | NIT | listswitch.js:15 | SELF | overstated claim | FIXED | 161555c6d9 |
| 11 | 4 | WARNING | listswitch.js:30 | SELF | build number in code | FIXED | 77f48927b0 |
| 12 | 4 | WARNING | KosmosApp.swift:28 | SELF | forcing build's report | FIXED | 77f48927b0, 6c4affa7cb |
| 13 | 4 | WARNING | plan:41 | BRANCH | premise in PR body | FIXED | PR body |
| 14 | 5 | WARNING | BoardLogic.swift:905 | BRANCH | no override record | DEFERRED | #9697 report is the record |
| 15 | 6 | WARNING | listswitch.js:30 | SELF | NOTE misdescribes unset | FIXED | 6c4affa7cb |
| 16 | 6 | NIT | commit 6ddfa91ee7 | BRANCH | subject says 81 | DEFERRED | no force push for a subject |

### NITs (non-blocking, across all iterations)
- [NIT] comment wording (iteration 1, two)
- [NIT] BoardLogic.swift:901 provenance (iteration 3)
- [NIT] LogicTests key literal (iterations 4, 6)
- [NIT] @discardableResult (iteration 4)
- [NIT] full-init kept-off test (iteration 5)
- [NIT] text-pinned init test (iterations 5, 7)
- [NIT] debug hook keeps the marker across debug runs (iteration 7)

### Strengths (across all iterations)
- The #9697 capture runs before the force, so the report says what came through the update; the note then moves to on so the next build does not read a gained on; LogicTests walk exactly that order (iterations 2-7)
- The force sits inside FreshInstall.run(), so a pre-unlock launch never stamps the marker on an empty store, and ios.fresh-install-9471.test.js pins it (iterations 2-7)
- Marker per phone, not per build: a later off is kept, with a second-launch control (iterations 3, 5, 6)
- Switch written before marker, so a crash re-forces rather than losing the change (iterations 2, 3)
