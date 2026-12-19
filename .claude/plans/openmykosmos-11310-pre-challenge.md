---
pre_challenge: true
method: challenge-loop
branch: openmykosmos-11310
diff_hash: 99295c32c1b9234bb784e646e6375a1e83d0285eea2e35eb976d32a0799a7fbb
validation: passed
subdir_audit: passed
timestamp: 2026-12-17T07:21:37Z
iterations: 6
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 6
**Converged:** Yes
**Total findings:** 31 (0 BLOCKERs, 9 WARNINGs, 1 CONVENTION, 21 NITs); 6 of them, two warnings and four NITs, repeat earlier ones
**Fixed:** 7 | **Deferred:** 2 | **Asked (awaiting user):** 0 (the 9 ledger rows)

Run by hand on this machine, each reader a fresh sub-agent with the skill's own prompt, reading only. The baseline pass
(6.0) was not run before the first reader: the box was held by a release. Validation ran on 59b44b4bf4 and again on the
final code, 393f4da55d: type-check, lint, the scoped pre-PR tests (547: 546 pass, 0 fail, 1 skipped), build and the subdir audit.

The loop had converged at iteration 4 (59b44b4bf4). The PR's Android CI then failed on that code, so it was reopened:
the fix (b20207a05f) came first, then iterations 5 and 6.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** Opus 5.5
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] android/phone-test-checklist.md:9 - says step 4 was seen on an emulator; only the tap was, in a test screen --> FIXED (88303a695b)
- [WARNING] android/phone-test-checklist.md:153 - step 8 still promises the removed flow after an update --> FIXED (88303a695b)
- [NIT] docs/phone-push-go-live.md:37, android/README.md:289, ShellLoadLogicTest.kt:66 (the Kelvin sign; `Board.macURL` took it), the plan (a page the old app left open) --> all FIXED (88303a695b)

#### Iteration 2
**Reviewer model:** Sonnet 5.5
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] MainActivity.kt:108 - the saved code is read on the main thread at start --> DEFERRED: one small settings read at a fresh start, beside the saved sign-in the app already reads there; a background thread adds an ordering risk for nothing a person sees
- [WARNING] OldHandoffNonceTest.kt:22 - no direct test of `forget` --> FIXED (64a22f6a14)
- [NIT] README.md:22 wording --> FIXED (64a22f6a14); two dated evidence files and the `HandoffNonce` name --> left as they are

#### Iteration 3
**Reviewer model:** Opus 5.5
**New findings:** 0 BLOCKERs, 1 WARNING, 1 CONVENTION, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] android/phone-test-checklist.md:29 - step 1 installs 0.1.3 while steps 3, 4 and 11 describe the new app --> FIXED (59b44b4bf4)
- [CONVENTION] the plan's file name has no timestamp --> FIXED (59b44b4bf4)
- [NIT] checklist:17 (three Mac pieces, one listed), ShellLoadLogicTest.kt:80 (an assertion that could not fail), AgentSessionRuleTest.kt:14 (a change to web/sw.js alone did not run it) --> all FIXED (59b44b4bf4)

#### Iteration 4
**Reviewer model:** Sonnet 5.5
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 1 NIT
**Self-generated:** 0 new
**Duplicates of prior findings:** 3
- [WARNING] OldHandoffNonceTest.kt:34 - the start test builds the real MainActivity, so run it before merge. Repeat of iteration 2's, whose direct test now stands beside it; it ran and passes
- [NIT] MainActivity.kt:108 (settings read at start; the reader says nothing needs fixing) and README.md:22 (wording) --> repeats, left
- [NIT] ShellLinkLogic.kt:33 and ShellLoad.kt:69 lowercase before `isMacHost` --> left: the reader found no way to reach it
**Converged** - no new actionable findings. Reopened after the CI failure.

#### Iteration 5
**Reviewer model:** Opus 5.5
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 1 of the above (the skip line)
- [WARNING] android/phone-test-checklist.md:62 - step 3 quotes the old web page's words as the new app's --> FIXED (393f4da55d)
- [WARNING] android/phone-test-checklist.md:128 - "skip this step" also reaches iPhone testers --> FIXED (393f4da55d): Android only
- [NIT] android.yml:34 header, OldHandoffNonceTest.kt:22 (the file name now spelled out), README.md:313 and :307 --> all FIXED (393f4da55d). Step 4 of the checklist was corrected with them: a signed-in start opens on Agents

#### Iteration 6
**Reviewer model:** Sonnet 5.5
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 new
**Duplicates of prior findings:** 3
- [WARNING] ShellLinkLogic.kt:48 - `isOurs` lowercases before the ASCII check. Iteration 4 raised it as a NIT --> DEFERRED: not reachable. Measured on JDK 21, `URI.getHost()` is null for the Kelvin sign in either label and percent-encoded, and reads the plain host (control), so `isOurs` already refuses it
- [NIT] MainActivity.kt:108 (settings read at start) and HandoffNonce.java:13 (its name) --> repeats, left
- [NIT] AgentSessionRuleTest.kt:14 reads a relative path --> left, the reader says it fails loudly; checklist:7 --> left, the note there already says the rest describes the older app
**Converged** - no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | phone-test-checklist.md:9 | BRANCH | claims a whole step was seen | FIXED | 88303a695b |
| 2 | 1 | WARNING | phone-test-checklist.md:153 | BRANCH | step 8 describes the removed flow | FIXED | 88303a695b |
| 3 | 2 | WARNING | MainActivity.kt:108 | BRANCH | settings read on the main thread | DEFERRED | one small read, as its neighbour |
| 4 | 2 | WARNING | OldHandoffNonceTest.kt:22 | BRANCH | no direct test of forget | FIXED | 64a22f6a14 |
| 5 | 3 | WARNING | phone-test-checklist.md:29 | BRANCH | step 1 names the old app | FIXED | 59b44b4bf4 |
| 6 | 3 | CONVENTION | plan file name | BRANCH | no timestamp | FIXED | 59b44b4bf4 |
| 7 | 5 | WARNING | phone-test-checklist.md:62 | BRANCH | quotes the old page's words | FIXED | 393f4da55d |
| 8 | 5 | WARNING | phone-test-checklist.md:128 | SELF | the skip also reaches iPhone testers | FIXED | 393f4da55d |
| 9 | 6 | WARNING | ShellLinkLogic.kt:48 | BRANCH | lowercases before the ASCII check | DEFERRED | not reachable, measured |

### Runs beside the readers
**The CI failure, and its fix.** Android CI failed twice on fe0b204927 (code 59b44b4bf4): 7 of 1048 tests, all Compose
screen tests that "did not get idle" in 60 seconds. `startingTheAppDropsTheOldCode` built the real MainActivity and ended
with the start's work still queued on the main looper. Reproduced here with `JAVA_TOOL_OPTIONS=-XX:ActiveProcessorCount=`
1, 2 and 4; without that test class 6 of 6 runs passed, at 1 processor. Letting the looper run cured it (4 of 4, and 4 of 4 with the
screen also closed); closing the screen alone did not. Which queued item it was is not known.

At 393f4da55d: the whole suite (1048) passed 10 of 10, three runs each at 1, 2 and 4 processors and one at all. With
`forget` removed from MainActivity the same test fails (line 47).

At 59b44b4bf4; since then only tests, documents and a CI comment changed:
- Seven deliberate breaks, in a copy: the six tests expected to fail did, and only those. Two breaks hit one test, so the empty-label rule was then broken alone: it fails at ShellLoadLogicTest.kt:80.
- Emulator (API 35, network off, nobody signed in, a test screen with stand-in answers): "Open my Kosmos" opens the stand-in board in the app, with no other app started. 0 crashes.
- Upgrade on that emulator: 0.1.3 saved its code, the new app was installed over it, the code was still there, and it was gone after the first start. An outside `kosmos-open` link opens the old app (control) and nothing in the new one.
- A page in the app that was given a code on purpose: the first tap is refused and the page asks for another; the second opens the board.
- Not seen: the main screen with a signed-in account, and a real phone.

### Strengths (across all iterations)
- The removal is complete, and one exported entry point is gone (all four)
- Rules that live code still uses kept their tests, with controls that can fail (all four)
