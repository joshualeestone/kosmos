---
pre_challenge: true
method: challenge-loop
branch: winlag-gapalarm
diff_hash: 67ddf7a5d3733d44a1c6a3527dbae6522b0715f9c459fe4a6e952e51e37bb7fb
validation: passed
subdir_audit: passed
timestamp: 2026-12-31T11:41:31Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8, then one fresh blind reader
**Converged:** No. Stopped at the fleet's standing cap of 8 review rounds (Liu Kang m9732, m9833: at most 8 rounds, then one fresh blind reader, then the PR; only an open BLOCKER extends). Every round found at least one WARNING; no round found a BLOCKER.
**Total findings:** 0 BLOCKERs, 17 WARNINGs, 3 CONVENTIONs, many NITs
**Fixed:** 13 | **Deferred:** 7 | **Asked (awaiting user):** 0

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] tools/gap-alarm.js windowsLag: a version bumped on main but never cut on the Mac counted as a version behind --> FIXED (a16d0e093c)
- [NIT] windowsLine said "level with prod" when Windows was ahead --> FIXED (a16d0e093c)
- [NIT] unknown cut time printed as a measured 0 h --> FIXED (a16d0e093c)
- [NIT] SEAMS doc line over 200 characters --> FIXED (a16d0e093c)
- [NIT] maxBuffer without a reason --> FIXED (a16d0e093c)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] windowsLag: unbounded serial manifest reads --> FIXED (50df2e7224, WIN_PROBES = 10)
- [WARNING] windowsLag: one failed intermediate manifest read made all of Windows could-not-tell --> FIXED (50df2e7224, counted as published)
- [WARNING] a Windows read that keeps failing never alarms --> DEFERRED here as the plan's named weakest part; reversed and FIXED in iteration 3
- [NIT] versionList merge-commit assumption undocumented --> FIXED (50df2e7224)
- [NIT] manifest name rebuilt by hand --> FIXED (50df2e7224, comment)
- [NIT] plan's validation text stale --> FIXED (50df2e7224)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 1 CONVENTION, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] a failing Windows read can go dark (re-raised, now from two models) --> FIXED (389889f498, reason windows-unknown after 24 h, state winUnknownSince)
- [WARNING] hours understated when an earlier manifest read failed, with no hint --> FIXED (389889f498); later superseded when the hours stopped coming from manifests
- [CONVENTION] header doc named only two pointers --> FIXED (389889f498)
- [NIT] pruned manifests read as never cut --> FIXED (389889f498, comment)
- [NIT] hours computed twice in verdict --> FIXED (389889f498)
- [NIT] win:{why} seam undocumented --> FIXED (389889f498)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 1 of the above (the noState gap sits in iteration 3's windows-unknown code)
- [WARNING] with no state file, windows-unknown can never fire, undocumented --> FIXED (f2730d499a, comment)
- [WARNING] a stale fetch makes the run could-not-tell --> DEFERRED: same as the Mac side, by design
- [NIT] readWinVersion does not validate the version format --> no change: a bad value reads as not in history
- [NIT] up to 2 min of reads per run --> no change: hourly job

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] pruned or renamed older manifests give a confident "1 version behind" --> FIXED (f99115426f, the message names how many versions had no Mac manifest)
- [NIT] Windows limits named when Windows was not measured --> FIXED (f99115426f)
- [NIT] negative hours on clock skew --> FIXED (f99115426f)
- [NIT] git 2.31 first-parent diff dependency --> no change (box runs 2.54)
- [NIT] a flaky read restarts the windows-unknown clock --> FIXED (f99115426f, plan line)

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above (the re-post on a new reason sits in iteration 3's code)
- [WARNING] windows-unknown joining a standing alarm re-posts at once --> DEFERRED: the alarm posts whenever its reasons change, by design (header)
- [WARNING] the windows-unknown clock survives a Mac-side outage --> DEFERRED: it fires only if Windows still fails when measured again
- [WARNING] a CDN outage inflates the count with no hint --> FIXED (4c59d0174b, the message names how many were counted unread)
- [NIT] package.json format dependency --> FIXED (4c59d0174b, comment)
- [NIT] WIN_UNKNOWN_S declared far from use --> FIXED (4c59d0174b)
- [NIT] manifest name hard-coded --> already commented

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] built.at is the STAGING cut; a build that soaked in staging alarms at once on promote --> FIXED (e835b4bf22, hours also wait for when the alarm first saw Windows behind, state winBehind)
- [NIT] windows-unknown decided outside verdict() --> DEFERRED: main() owns state; kept beside unknownSince
- [NIT] windowsLine is one long expression --> DEFERRED (style)
- [NIT] versionList could be cached --> DEFERRED (0.5 s today)

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above (the ratchet sits in iteration 7's clock)
- [WARNING] Windows moving forward while still behind restarted the clock (a ratcheting lag never alarms) --> FIXED (8a5258c42d)
- [WARNING] --check never shows windows-unknown, undocumented in usage --> FIXED (8a5258c42d)
- [NIT] pin the empty-version-list outcome in a test --> DEFERRED
- [NIT] windowsLine as named parts --> DEFERRED (style)
- [NIT] review-number references in comments --> no change: the file's existing convention

#### Fresh blind reader (after the cap)
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 2 of the above (iterations 7 and 8's clock)
- [WARNING] the later-of-two-clocks rule lets a newly cut build pull the hours back down, so the ratchet still never alarms --> FIXED (3031810186, hours run from first seen behind only; the review 8 test now uses a cut later than the first sighting and fails on the old rule)
- [WARNING] "at least" and "since X was cut" wording described a clock that no longer decided anything --> FIXED (3031810186, atLeast removed, "seen behind for N h, first lacking X")
- [WARNING] with no state, a one-version lag can never alarm, unsaid --> FIXED (3031810186, comment and the once-a-day noState post)
- [NIT] "--check reads no state" comment wrong --> FIXED (3031810186)
- [NIT] lastIndexOf on a re-bumped version --> FIXED (3031810186, comment)
- [NIT] winBehind.version never read --> no change: kept for whoever reads the state file
Fixed with the test file (33/33) and the full suite, without a further review round.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | tools/gap-alarm.js windowsLag | BRANCH | never-cut bump counted | FIXED | a16d0e093c |
| 2 | 2 | WARNING | tools/gap-alarm.js windowsLag | BRANCH | unbounded manifest reads | FIXED | 50df2e7224 |
| 3 | 2 | WARNING | tools/gap-alarm.js windowsLag | BRANCH | one failed read silences Windows | FIXED | 50df2e7224 |
| 4 | 2 | WARNING | tools/gap-alarm.js main | BRANCH | failing Windows read never alarms | FIXED | 389889f498 |
| 5 | 3 | WARNING | tools/gap-alarm.js windowsLine | BRANCH | understated hours unmarked | FIXED | 389889f498 |
| 6 | 3 | CONVENTION | tools/gap-alarm.js header | BRANCH | header names two pointers | FIXED | 389889f498 |
| 7 | 4 | WARNING | tools/gap-alarm.js main | SELF | noState gap undocumented | FIXED | f2730d499a |
| 8 | 4 | WARNING | tools/gap-alarm.js gather | BRANCH | stale fetch could-not-tell | DEFERRED | same as Mac side |
| 9 | 5 | WARNING | tools/gap-alarm.js windowsLag | BRANCH | pruned manifests undercount silently | FIXED | f99115426f |
| 10 | 6 | WARNING | tools/gap-alarm.js main | SELF | new reason re-posts at once | DEFERRED | by design |
| 11 | 6 | WARNING | tools/gap-alarm.js main | BRANCH | winUnknownSince across Mac outage | DEFERRED | fires only on a fresh failure |
| 12 | 6 | WARNING | tools/gap-alarm.js windowsLine | BRANCH | inflated count unmarked | FIXED | 4c59d0174b |
| 13 | 7 | WARNING | tools/gap-alarm.js gather | BRANCH | staging cut time used as prod time | FIXED | e835b4bf22 |
| 14 | 8 | WARNING | tools/gap-alarm.js gather | SELF | ratchet resets the clock | FIXED | 8a5258c42d |
| 15 | 8 | WARNING | tools/gap-alarm.js header | BRANCH | --check limits undocumented | FIXED | 8a5258c42d |
| 16 | R | WARNING | tools/gap-alarm.js gather | SELF | max() of clocks defeats the ratchet fix | FIXED | 3031810186 |
| 17 | R | WARNING | tools/gap-alarm.js windowsLine | SELF | wording describes the wrong clock | FIXED | 3031810186 |
| 18 | R | WARNING | tools/gap-alarm.js gather | BRANCH | noState one-version lag unsaid | FIXED | 3031810186 |

### Outstanding questions (ASKED, still unresolved when the run ended)
- None.

### NITs (non-blocking, across all iterations)
- windowsLine could be built from named parts (iterations 7, 8)
- windows-unknown could be decided by a pure helper beside verdict() (iteration 7)
- versionList could be cached by origin/main sha (iteration 7)
- a test pinning the empty-version-list outcome (iteration 8)

### Strengths (across all iterations)
- A Windows read failure never makes the Mac verdict could-not-tell, tested with a real 404 (every round)
- Versions counted from main's package.json history plus published Mac manifests, not arithmetic (every round)
- Every uncertain input leans toward alarming, and the message says how many versions were unread or had no manifest (iterations 6 to 8)
- Vertical tests: pure verdict and message, a throwaway git history, the pointers seam, a local HTTP server, and the state-file cycle for windows-unknown and winBehind (iterations 4 to 8)
