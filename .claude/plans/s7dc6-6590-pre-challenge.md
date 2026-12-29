---
pre_challenge: true
method: challenge-loop
branch: s7dc6-6590
diff_hash: b9438a48c98baaa1bb103c14ab5fd0eff685569194f3581bf6433c970a1d2048
validation: passed
subdir_audit: passed
timestamp: 2026-12-29T21:08:15Z
iterations: 7
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 6 (after the 12-07 rebase onto origin/main 7e3e77c52d; the 10-24 run's one iteration is in s7dc6-6590.md)
**Converged:** Yes (iteration 5 found no BLOCKER, WARNING or CONVENTION; 6j then failed once on the raw-write ratchet,
the fix was reviewed in iteration 6, which raised only duplicates of settled findings, and 6j passed)
**Total findings:** 38 (1 BLOCKER, 16 WARNINGs, 0 CONVENTIONs, 21 NITs), plus 1 synthetic final-validation BLOCKER
**Fixed:** 17 | **Deferred:** 6 | **Asked (awaiting user):** 0

**NOT TO MERGE WITH AN ORDINARY BATCH.** This part writes the marker that switches c1 to c4 on, one way for the
person's computer. Merge conditions 1 to 8 in s7dc6-6590.md: among them Josh's word (ask 43), an iPhone app with #9111
released and adopted, and a staging switch-on of a real Kosmos Cloud machine and a plain Mac shown reachable after.

Final validation (6j): the full pre-PR sequence in a queued-heavy turn ending 12:14 CST, type-check, lint-fix,
test:pre-pr (1326 pass, 0 fail) and build, PASSED at hash 369e4cd1954c; subdir audit clean. Its first run (12:06)
failed one test, the raw-write ratchet (engine/rawwrites-8718.test.js), fixed in 7694a3bf22.

Mutant checks run by hand on this branch, each guard removed and its test seen red, then restored: vouchState,
selfAllowing, vouchAllowingId, busy() (via a register in flight), the cloud latch's any-entry rule, the cloud check
swapped back to isCloudMachine, the ensure() call moved above `if (child)`. A first busy() test using a Forget stayed
green under its mutant (a Forget turns the switch off first) and was replaced.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 6 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [BLOCKER] engine/remote.js writeBoardV2IfReady - the marker could be written on a Kosmos cloud machine --> FIXED (3ebba1e727): never where the cloud latch is, any platform
- [WARNING] engine/remote.js - the marker usually landed mid-way through a first sign-in's automatic Allow --> FIXED (3ebba1e727)
- [WARNING] engine/remote.js - KOSMOS_BOARD_V2 is set by nothing an installed Kosmos runs --> FIXED (3ebba1e727): the comment says it holds back only a board started by hand
- [WARNING] .claude/plans/s7dc6-6590.md - iPhones before #9111 not in the merge conditions --> FIXED (3ebba1e727): merge condition 6
- [WARNING] engine/remote-boardv2-6590.test.js - no test for the busy() arm --> FIXED (00244cc22b): a register held in flight
- [WARNING] engine/remote-boardv2-6590.test.js - the default-capabilities test passes for another reason --> DEFERRED: its comment now gives the real reason; the narrowing is tested in server.capask-8728.test.js
- [WARNING] engine/remote.js:1224 - the capability question ran every 15 s tick --> FIXED (3ebba1e727): only while this board's tunnel runs and the marker is absent
- [NIT] mutant count wording, the no-other-writer scan's file list, read().on vs cloudKeepsOn --> FIXED / settled

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 4 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above (the cloud check's comment overstated the fail-closed rule)
- [WARNING] engine/remote.js onCloudMachine - an unreadable or non-file latch read as not cloud --> FIXED (ed79167e29): only ENOENT counts as not cloud
- [WARNING] engine/remote.js - the latch alone; is it there before the first start? --> DEFERRED: checked, install/setup.sh _kosmos_cloud_join writes it before the board first starts; merge condition 7 measures it
- [WARNING] engine/remote-boardv2-6590.test.js - selfAllowing not pinned --> FIXED (ed79167e29)
- [WARNING] engine/remote.js - a sign-in's code and phone steps (signinSession) not refused --> DEFERRED: an abandoned sign-in would hold the marker back with no word; reason at the check
- [NIT] "every tick", "now" in the log line, a fixed-width ensure() pin --> FIXED (ed79167e29)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 1 of the above (the signinSession comment written in iteration 2)
- [WARNING] engine/remote.js - two comments said a register empties the folder --> FIXED (3bf5498bc2): only a Forget or a half-identity clear does
- [WARNING] engine/remote.js - a headless self-hosted Linux board gets the marker with no way to type codes named --> DEFERRED to merge condition 8 (Josh with ask 43, or the release note)
- [WARNING] engine/remote.js - an old-rule automatic Allow still out after its window --> FIXED (3bf5498bc2): vouchAllowingId refused, with a test
- [NIT] the ensure() pin allowed the call above `if (child)`, a reachability entry, a managed computer, the plan's Scope --> FIXED (3bf5498bc2)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 7 NITs
**Self-generated:** 0 of the above
- [WARNING] engine/remote-boardv2-6590.test.js - ensure() pinned by source text, not driven --> DEFERRED: driving it needs a spawned tunnel child; both mutants of the call turn the pin red
- [WARNING] engine/remote.js - an opt-out, not an opt-in --> DEFERRED: by design, the release is the switch-on, held by merge conditions 5 to 8
- [NIT] "only the off switch undoes" vs a Forget, the log line's missing 7-day re-allow, the plan's stale busy() line --> FIXED (86c98e7f5c); four others left

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [NIT] the c-branch comment still said "only a later step writes" --> FIXED (4e5cd2ba84)
- [NIT] the plan's Tests line omitted three guard tests --> FIXED (4e5cd2ba84)
- [NIT] the caps comment understates when a new connector is seen; the catch's message after a successful rename --> left
**Converged** - no new BLOCKER, WARNING or CONVENTION. 6j then ran.

#### Final validation (6j, first run)
- [BLOCKER] final-validation: engine/rawwrites-8718.test.js failed (engine/remote.js: 0 -> 1 raw writes) --> FIXED (7694a3bf22): the ratchet counts the marker, an empty file written to a wx temp and renamed; securewrite would sweep temps in the tunnel's own state folder

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
**Duplicates of prior findings (confirmed resolved or deferred):** 2 (the latch-only cloud guard, iteration 2; the opt-out, iteration 4)
**Converged** - no new actionable findings; 6j then passed.

#### Iteration 7 (after the 12-29 rebase onto main, a blind round on the hand resolution)
**Reviewer model:** sonnet
**Scope:** the two hand-resolved conflicts, engine/remote.js resetForTests (main's resets kept, boardV2Failure = null added) and engine/rawwrites-8718.test.js (both ratchet rows kept)
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 0 NITs
**Self-generated:** 0 of the above
**Converged** - no new actionable findings; validation then passed on 072799bf1f (1495 tests, 1479 pass, 0 fail, rc 0).

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | BLOCKER | engine/remote.js writeBoardV2IfReady | BRANCH | marker on a cloud machine | FIXED | 3ebba1e727 |
| 2 | 1 | WARNING | engine/remote.js | BRANCH | marker during a first sign-in's automatic Allow | FIXED | 3ebba1e727 |
| 3 | 1 | WARNING | engine/remote.js | BRANCH | KOSMOS_BOARD_V2 holds back only a hand-started board | FIXED | 3ebba1e727 |
| 4 | 1 | WARNING | .claude/plans/s7dc6-6590.md | BRANCH | iPhones before #9111 | FIXED | 3ebba1e727 |
| 5 | 1 | WARNING | engine/remote-boardv2-6590.test.js | BRANCH | busy() arm untested | FIXED | 00244cc22b |
| 6 | 1 | WARNING | engine/remote-boardv2-6590.test.js | BRANCH | default-capabilities test reason | DEFERRED | comment corrected; tested elsewhere |
| 7 | 1 | WARNING | engine/remote.js:1224 | BRANCH | capability question every tick | FIXED | 3ebba1e727 |
| 8 | 2 | WARNING | engine/remote.js onCloudMachine | SELF | unreadable latch read as not cloud | FIXED | ed79167e29 |
| 9 | 2 | WARNING | engine/remote.js | BRANCH | latch present before first start? | DEFERRED | installer order checked; condition 7 |
| 10 | 2 | WARNING | engine/remote-boardv2-6590.test.js | BRANCH | selfAllowing unpinned | FIXED | ed79167e29 |
| 11 | 2 | WARNING | engine/remote.js | BRANCH | signinSession not refused | DEFERRED | would hold the marker back silently |
| 12 | 3 | WARNING | engine/remote.js | SELF | comments said a register empties the folder | FIXED | 3bf5498bc2 |
| 13 | 3 | WARNING | engine/remote.js | BRANCH | headless Linux board and managed computer | DEFERRED | merge condition 8 |
| 14 | 3 | WARNING | engine/remote.js | BRANCH | old-rule Allow still out | FIXED | 3bf5498bc2 |
| 15 | 4 | WARNING | engine/remote-boardv2-6590.test.js | BRANCH | ensure() pinned by text | DEFERRED | mutants red; driving needs a tunnel child |
| 16 | 4 | WARNING | engine/remote.js | BRANCH | opt-out, not opt-in | DEFERRED | release is the switch-on; merge conditions |
| 17 | 6j | BLOCKER | engine/rawwrites-8718.test.js | BRANCH | raw-write ratchet | FIXED | 7694a3bf22 |

### NITs (non-blocking, across all iterations)
- the writer's long comment sits above BOARD_V2_CAPABILITY, not the function (iterations 4, 6)
- `if (!boardV2())` before the call repeats the function's own check; it is what the pin reads (iteration 4)
- the three-line marker-name count is by line, and would break on a comment naming the constant (iteration 4)
- the caps comment says a new connector is seen at the next start; it is the next tunnel start (iteration 5)
- the catch logs "could not write yet" for a throw after a successful rename; the next tick sees the marker (iteration 5)
- "Seven mutants red" stays in the 10-24 sections; the 12-07 list is separate (iteration 6)

### Strengths (across all iterations)
- the checks and the write are one synchronous block, so no sign-in, register or Forget can start between them
- the cloud check fails toward cloud: anything at the latch name, any platform, only ENOENT counts as not cloud
- the write is whole and owner-only (wx temp, rename, 0600), leaves no temp on failure, and says a lasting failure once
- every refusal test has a positive control in the same state, and each guard was seen red when removed
