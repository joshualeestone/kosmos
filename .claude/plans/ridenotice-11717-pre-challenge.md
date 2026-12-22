---
pre_challenge: true
method: challenge-loop
branch: ridenotice-11717
diff_hash: e592d50c2016ca2a6f23ed77e25d1f91981ce655cdd72fd00714c17a89475e42
validation: passed
subdir_audit: passed
timestamp: 2026-12-22T17:58:39Z
iterations: 8
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8
**Converged:** Yes. Round 8 raised one WARNING, deferred as by design per the plan's weakest premise (see below). Round 8 is also the usage cap Splinter set (8 rounds unless a BLOCKER is open); no BLOCKER was raised in any round.
**Total findings:** 15 actionable (0 BLOCKERs, 14 WARNINGs, 1 CONVENTION), plus NITs
**Fixed:** 10 | **Deferred:** 5 | **Asked (awaiting user):** 0

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] engine/instructionreread.js passOnce - the pass acts on its start-of-pass copy of the debts after awaits; a ride can end or replace a debt meanwhile (deleted changes file, lost re-owed debt, second notice) --> FIXED (cede9139ad: re-read each debt, mergeCleared matches n and at)
- [WARNING] engine/instructionreread.js rideTold - a ride ended its debt on UNCONFIRMED --> FIXED in cede9139ad (PLACED only), later REVERSED in round 5 (see iteration 5)
- [WARNING] server.js / plan - comment claimed a ride passes every check the pass does (it skips idle and allowed) --> FIXED (cede9139ad: comment and plan say what is shared and what is not)
- [NIT] passOnce doc header missing rideMs and 'riding'; lineFor comment; conditional throw test; movedNote:false naming --> all addressed in cede9139ad / 443255ab19

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] engine/instructionreread.js sending - a mark never expires if a line never settles --> FIXED (443255ab19: 15-minute stale bound, a late settle clears only its own mark)
- [WARNING] plan - repeated notices on UNCONFIRMED lines not named --> FIXED (443255ab19, plan weakest premise)
- [NIT] redundant guard in deliver commented; long comment line; movedNote naming

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 1 CONVENTION, 4 NITs
**Self-generated:** 1 of the above (the CONVENTION: a comment this loop wrote called the map a Set)
- [WARNING] rideTold - an UNCONFIRMED ride restored its changes file though the line likely reached the agent --> FIXED (3761149936)
- [WARNING] server.js owed hook - project records read per line on a room fan-out --> FIXED (3761149936: 5-second cache, as the moved-part hook)
- [CONVENTION] instructionreread.js sending comment and plan said Set --> FIXED (3761149936)
- [NIT] pass ending a debt whose notice is riding; held remainder identity; test isolation; worded answers --> first three FIXED in 3761149936; worded answers left as the moved note already does

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
- [WARNING] plan - the 15-minute bound also covers the pass's own line --> FIXED (de659e92d8, plan)
- [WARNING] composeNotice drops a changes file when a section is held --> DEFERRED: the pass on main does the same (main's line 1153); the new line names the sections in words; written in the plan
- [WARNING] server.js - two debt-file reads per line --> FIXED (de659e92d8: one read, an agent owed nothing returns at once)

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] passOnce - the pass released an agent's mark before writing its ended debt; a ride in between told it again and removed the changes file --> FIXED (96e91e7344: marks held until the final write)
- [WARNING] rideTold - keeping the debt on UNCONFIRMED wrote a new numbered copy of the changes on every later line --> FIXED (96e91e7344: UNCONFIRMED read as the pass reads it; reverses round 1's change, with the loss case named in the plan)
- [NIT] redundant read ternary --> FIXED (96e91e7344)
- Validation at this point was red on engine.reachable.test.js (a test-only export with no excuse) --> FIXED (96e91e7344, excused with a reason)

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
- [WARNING] rideTold - unreadable debts file after a landed ride gives a repeat --> DEFERRED: the pass on main returns the same way after its own notice; named in the plan (ac52c52ac1)
- [WARNING] chat.js deliverAsync - notice prepared for a card not ours --> DEFERRED: not an issue, deliverAsync refuses a card that is not ours at its top (chat.js line 4127) before rereadNoteFor
- [NIT] long comment line --> FIXED (ac52c52ac1)

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above (rideTold's header, written by this loop in round 1, still said PLACED only)
- [WARNING] rideTold header contradicted its body --> FIXED (3ccb1ccb02: the claim deleted, the body says it)
- [WARNING] a held section keeps its first-owe time, so it may be typed by the pass rather than ride --> DEFERRED: follows "counted from the first owe"; named in the plan with the change to make if measured
- [NIT] two n conventions for a kept section --> FIXED (3ccb1ccb02, comment beside the pass's keep)

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
- [WARNING] chat.js typedWithReread - a throw counted as UNCONFIRMED ends the debt though it may come before the paste --> DEFERRED: the pass makes the same call for its own line for the reason its comment gives (a throw can come after the paste); the plan's weakest premise names the lost-notice case
- [NIT] per-line debt-file read; movedNote option name --> left as is (one small read; the option's scope is commented)

**Converged** - no new actionable findings after round 8's deferral.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | engine/instructionreread.js passOnce | BRANCH | pass acts on a stale copy after awaits | FIXED | cede9139ad |
| 2 | 1 | WARNING | engine/instructionreread.js rideTold | BRANCH | UNCONFIRMED verdict of a ride | FIXED | cede9139ad, then 96e91e7344 |
| 3 | 1 | WARNING | server.js readers comment | BRANCH | comment overclaimed shared checks | FIXED | cede9139ad |
| 4 | 2 | WARNING | engine/instructionreread.js sending | BRANCH | marks never expire | FIXED | 443255ab19 |
| 5 | 2 | WARNING | plan | BRANCH | repeats not named | FIXED | 443255ab19 |
| 6 | 3 | WARNING | engine/instructionreread.js rideTold | BRANCH | UNCONFIRMED restore of the changes file | FIXED | 3761149936 |
| 7 | 3 | WARNING | server.js owed hook | BRANCH | project records read per line | FIXED | 3761149936 |
| 8 | 3 | CONVENTION | engine/instructionreread.js sending comment | SELF | said Set, is a Map | FIXED | 3761149936 |
| 9 | 4 | WARNING | plan | BRANCH | pass-side 15-minute bound | FIXED | de659e92d8 |
| 10 | 4 | WARNING | engine/instructionreread.js composeNotice | BRANCH | held section drops changes file | DEFERRED | same as main's pass |
| 11 | 4 | WARNING | server.js owed hook | BRANCH | two reads per line | FIXED | de659e92d8 |
| 12 | 5 | WARNING | engine/instructionreread.js passOnce | BRANCH | marks released before the write | FIXED | 96e91e7344 |
| 13 | 5 | WARNING | engine/instructionreread.js rideTold | BRANCH | duplicate changes entries | FIXED | 96e91e7344 |
| 14 | 6 | WARNING | engine/instructionreread.js rideTold | BRANCH | unreadable file after landing | DEFERRED | same as main's pass |
| 15 | 6 | WARNING | engine/chat.js deliverAsync | BRANCH | card not ours | DEFERRED | refused at line 4127 |
| 16 | 7 | WARNING | engine/instructionreread.js rideTold header | SELF | header contradicted body | FIXED | 3ccb1ccb02 |
| 17 | 7 | WARNING | engine/instructionreread.js keep | BRANCH | held section's wait from first owe | DEFERRED | plan |
| 18 | 8 | WARNING | engine/chat.js typedWithReread | BRANCH | throw counted as UNCONFIRMED | DEFERRED | as the pass, plan |

### NITs (non-blocking, across all iterations)
- movedNote:false now also holds back the instructions notice; the option keeps its name, with a comment (iterations 1, 2, 4, 8)
- one small synchronous debt-file read per typed line (iterations 4, 7, 8)
- deliverAsync resolves the card when queued, not at its turn (iteration 7; the moved note has the same gap)
- the notice rides a worded provider answer, as the moved note already does (iteration 3)

### Strengths (across all iterations)
- passOnce split into gateDebt / composeNotice / noticeKept / noticeLanded with no change in behaviour; the 151 existing re-read tests pass unchanged (every round)
- every way a ride is not typed hands it back and restores its own changes entry (rounds 1 to 8)
- tests drive the real chat.deliver and deliverAsync through scripted tmux, with controls (rounds 1, 3, 8)
- each fix has a mutation shown to turn its test red (rounds 1 to 5)
