---
pre_challenge: true
method: challenge-loop
branch: robolectricidle-11726
diff_hash: a0be507378ab03c3d0894ebc25385a768801b43afdce1805bcae6bb7170e9c9f
validation: passed
subdir_audit: passed
timestamp: 2026-12-22T20:08:36Z
iterations: 8
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8
**Converged:** Yes (iteration 8 returned no new BLOCKER, WARNING or CONVENTION after deduplication)
**Total findings:** 31 (0 BLOCKERs, 20 WARNINGs, 1 CONVENTION, 10 NITs acted on or recorded)
**Fixed:** 16 | **Deferred:** 5 | **Asked (awaiting user):** 0

Origin column: every finding is recorded BRANCH. The 6c-bis blame lookup was not run per finding, so no finding was
treated as SELF and no prose claim was deleted on that basis; BRANCH is the fail-safe value.

Final validation (6j) on acea4d0126: validation-log PASSED (stack typescript, hash a0be507378ab), subdir audit rc 0.
Focused Android tests after the last fix: MainActivityLeavesNoWorkTest 2/2, MainActivityTestsGoOfflineTest 2/2,
OldHandoffNonceTest 3/3. Full `:app:testDebugUnitTest --rerun` at fb01e09b07: 1182 tests, 0 failures.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 4 WARNINGs, 1 CONVENTION, 2 NITs
**Self-generated:** 0 (ITER_COMMITS empty)
- [WARNING] MainActivityLeavesNoWorkTest.kt:41 - guard depends on network timing --> FIXED (35928a3ce7: count review-door asks)
- [WARNING] MainActivityLeavesNoWorkTest.kt:41 - thread scan sees other classes' threads --> FIXED (35928a3ce7: snapshot before the test)
- [WARNING] MainActivityLeavesNoWorkTest.kt:56 - nothing makes future MainActivity tests turn the switch on --> FIXED (35928a3ce7: SignInOfflineRule and a source check)
- [WARNING] NativeSignInScreen.kt:413 - uncancellable request still an app issue --> DEFERRED: out of scope, filed as #11731
- [CONVENTION] MainActivityLeavesNoWorkTest.kt:44 - b_ depends on a_ running first, undocumented --> FIXED (35928a3ce7)
- [NIT] NativeSignInScreen.kt:837 - "runs to its timeout" overstates --> FIXED (35928a3ce7)
- [NIT] test-only global in production; a seam would be cleaner --> recorded

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 4 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 recorded (lookup not run; BRANCH)
- [WARNING] MainActivityTestsGoOfflineTest.kt:14 - source check misses other launch shapes --> FIXED (93e40f3d6f)
- [WARNING] MainActivityTestsGoOfflineTest.kt:23 - a mention of the rule counts as registered --> FIXED (93e40f3d6f)
- [WARNING] MainActivityLeavesNoWorkTest.kt:38 - thread check can misfire on pooled threads --> FIXED (93e40f3d6f: narrowed to sign-in code)
- [WARNING] MainActivityLeavesNoWorkTest.kt:51 - test name claims more than it checks --> FIXED (93e40f3d6f)
- [NIT] b_ can pass by luck --> FIXED (comment says a_ is the guard)
- [NIT] fully qualified AtomicInteger --> FIXED
- [NIT] OldHandoffNonceTest create-only assumption unstated --> FIXED (it registers the rule)
- [NIT] plan gives no rerun commands --> FIXED

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 recorded (lookup not run; BRANCH)
- [WARNING] MainActivityTestsGoOfflineTest.kt:21 - `<MainActivity>` type-parameter launches not matched --> FIXED (9ad3521f48)
- [WARNING] MainActivityLeavesNoWorkTest.kt:44 - ask count can pass if the email step is never reached --> FIXED (9ad3521f48: reviewDoorSkips must rise)
- [WARNING] NativeSignInScreen.kt:837 - a test drawing NativeSignInScreen directly escapes the check --> FIXED (9ad3521f48)
- [NIT] @VisibleForTesting --> recorded: the app does not depend on androidx.annotation
- [NIT] commented-out rule counts as registered --> FIXED
- [NIT] SignInOfflineRule says "resumes" --> FIXED

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 recorded (lookup not run; BRANCH)
**Duplicates of prior findings (confirmed resolved):** 1 (b_ cannot fail reliably, documented in iteration 2)
- [WARNING] NativeSignInScreen.kt:415 - skip counter counts re-entries --> DEFERRED: the assertion only needs it to rise
- [WARNING] MainActivityLeavesNoWorkTest.kt:49 - thread snapshot is racy and adds nothing over the ask count --> FIXED (ab3eb0ff33: removed)
- [WARNING] MainActivityTestsGoOfflineTest.kt:20 - textual check limits (helpers, variables, block comments) --> DEFERRED: false failures are the safe direction; the escapes are named in the plan's weakest premise
- [NIT] working directory assumption --> recorded (guarded by an isDirectory assertion)
- [NIT] dense one-line if --> FIXED
- [NIT] OldHandoffNonceTest comment wording --> FIXED

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 recorded (lookup not run; BRANCH)
- [WARNING] MainActivityTestsGoOfflineTest.kt:21 - BoardApp() draws the sign-in screen and escapes the check --> FIXED (1976573c54, 05ba643ecd)
- [NIT] block-comment lines not ignored --> FIXED
- [NIT] assertTrue(!x) --> FIXED (assertFalse)
- [NIT] test switch in production --> recorded (same as iteration 1)
- [NIT] "cannot be cancelled" imprecise --> FIXED

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 recorded (lookup not run; BRANCH)
**Duplicates of prior findings:** 3 (production switch: deferred seam; email-step check fails loudly: deferred as not an issue; textual limits: iteration 4 deferral)
- [WARNING] MainActivityTestsGoOfflineTest.kt:36 - only src/test/java scanned --> FIXED (fb01e09b07: all of src/test, Kotlin and Java)
- [NIT] "13 later tests" goes stale --> FIXED
- [NIT] no final full-suite note --> FIXED (b654275ea5)
- [CONVENTION, recorded as NIT] trailing comment width in OldHandoffNonceTest --> recorded: the file has no line-width convention

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 5 NITs
**Self-generated:** 0 recorded (lookup not run; BRANCH)
- [WARNING] NativeSignInScreen.kt:415 - names and KDoc promise "offline" but only the review-door ask is skipped --> FIXED (acea4d0126)
- [WARNING] MainActivityLeavesNoWorkTest.kt:44 - default-on under Robolectric would not depend on opt-in --> DEFERRED: the app would detect its own test environment; reasoning in the plan's Rejected list
- [NIT] bare @Rule accepted though JUnit rejects it --> FIXED
- [NIT] typed declaration and RuleChain rejected --> recorded (safe direction)
- [NIT] SignInOfflineRule KDoc omits BoardApp --> FIXED
- [NIT] long KDoc line --> FIXED
- [NIT] production KDoc is history --> FIXED (now says what the code does)

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0
**Duplicates of prior findings:** 2 (b_ cannot fail reliably; test switch in production)
- [NIT] code() misses unstarred block-comment lines --> recorded
- [NIT] Java files are scanned but the regex is Kotlin-only (fails loudly) --> recorded
- [NIT] rule order unspecified --> recorded (no dependency between the two rules)
**Converged** - no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | MainActivityLeavesNoWorkTest.kt:41 | BRANCH | guard depends on network | FIXED | 35928a3ce7 |
| 2 | 1 | WARNING | MainActivityLeavesNoWorkTest.kt:41 | BRANCH | other classes' threads | FIXED | 35928a3ce7 |
| 3 | 1 | WARNING | MainActivityLeavesNoWorkTest.kt:56 | BRANCH | nothing enforces the switch | FIXED | 35928a3ce7 |
| 4 | 1 | WARNING | NativeSignInScreen.kt:413 | BRANCH | uncancellable request | DEFERRED | #11731 |
| 5 | 1 | CONVENTION | MainActivityLeavesNoWorkTest.kt:44 | BRANCH | order undocumented | FIXED | 35928a3ce7 |
| 6 | 2 | WARNING | MainActivityTestsGoOfflineTest.kt:14 | BRANCH | launch shapes missed | FIXED | 93e40f3d6f |
| 7 | 2 | WARNING | MainActivityTestsGoOfflineTest.kt:23 | BRANCH | mention counts as registered | FIXED | 93e40f3d6f |
| 8 | 2 | WARNING | MainActivityLeavesNoWorkTest.kt:38 | BRANCH | pooled-thread false alarm | FIXED | 93e40f3d6f |
| 9 | 2 | WARNING | MainActivityLeavesNoWorkTest.kt:51 | BRANCH | name claims too much | FIXED | 93e40f3d6f |
| 10 | 3 | WARNING | MainActivityTestsGoOfflineTest.kt:21 | BRANCH | `<MainActivity>` missed | FIXED | 9ad3521f48 |
| 11 | 3 | WARNING | MainActivityLeavesNoWorkTest.kt:44 | BRANCH | step may never be reached | FIXED | 9ad3521f48 |
| 12 | 3 | WARNING | NativeSignInScreen.kt:837 | BRANCH | direct screen use escapes | FIXED | 9ad3521f48 |
| 13 | 4 | WARNING | NativeSignInScreen.kt:415 | BRANCH | skip counter re-entries | DEFERRED | assertion needs only a rise |
| 14 | 4 | WARNING | MainActivityLeavesNoWorkTest.kt:49 | BRANCH | racy thread snapshot | FIXED | ab3eb0ff33 |
| 15 | 4 | WARNING | MainActivityTestsGoOfflineTest.kt:20 | BRANCH | textual limits | DEFERRED | safe direction; named in plan |
| 16 | 5 | WARNING | MainActivityTestsGoOfflineTest.kt:21 | BRANCH | BoardApp escapes | FIXED | 1976573c54 |
| 17 | 6 | WARNING | MainActivityTestsGoOfflineTest.kt:36 | BRANCH | only src/test/java scanned | FIXED | fb01e09b07 |
| 18 | 6 | WARNING | MainActivityLeavesNoWorkTest.kt:40 | BRANCH | reached-check fails loudly if moved | DEFERRED | not an issue: loud failure |
| 19 | 7 | WARNING | NativeSignInScreen.kt:415 | BRANCH | names overpromise | FIXED | acea4d0126 |
| 20 | 7 | WARNING | MainActivityLeavesNoWorkTest.kt:44 | BRANCH | default-on suggestion | DEFERRED | plan, Rejected |

### Outstanding questions (ASKED, still unresolved when the run ended)
- None.

### NITs (non-blocking, across all iterations)
- [NIT] test-only switch in production; a seam would be cleaner (iterations 1, 5, 7; seam rejected in the plan)
- [NIT] @VisibleForTesting: androidx.annotation is not a dependency (iteration 3)
- [NIT] working directory assumption, guarded by an assertion (iteration 4)
- [NIT] typed declaration and RuleChain rejected, safe direction (iteration 7)
- [NIT] unstarred block-comment lines, Java regex, rule order (iteration 8)

### Strengths (across all iterations)
- Root cause measured before any change; the plan records rejected options and its weakest premise (all iterations)
- The guard asserts counts, not timing, and requires the email step to be reached (iterations 3 to 8)
- The source check pins its own matchers with positive and negative cases and asserts it finds known files (iterations 5 to 8)
- The production change does nothing when the switch is off beyond a counter (iterations 3, 7)
