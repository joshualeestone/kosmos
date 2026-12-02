---
pre_challenge: true
method: challenge-loop
branch: iossignup-9615
diff_hash: 176f2ef41c6a79d0727b9fae7210125c3f5ee3cb11e18977d8496cb20750e8c7
validation: passed
subdir_audit: passed
timestamp: 2026-12-02T20:26:24Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8 blind reviews, opus and sonnet alternating (rounds 1 to 8). Stopped at the fleet's 8-round cap (usage rule, 10-22), not at convergence: round 8 still had new actionable findings, which were fixed after it.
**Converged:** No, stopped at the 8-round cap
**Total findings:** 0 BLOCKERs, 22 WARNINGs, 2 CONVENTIONs, 20+ NITs
**Fixed:** 17 WARNINGs, 2 CONVENTIONs, 14 NITs | **Deferred:** 5 WARNINGs (decided or known, see below) | **Asked (awaiting user):** 0
**Final validation:** head 0b41d1affe, pre-pr VALIDATION rc=0 AUDIT rc=0, tree clean. Also on 82250d54f3/0b41d1affe: 31/31 logic suites, the build, TextSetup UI 4/4 (SignInUITests skips without a live account).

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs
- [WARNING] SignUpLogic.swift - a resend with a moved Terms version kept the tick --> FIXED (b2216d62fb): Agreement.started unticks and returns the moved sentence; tests plus a mutant
- [WARNING] SignInView.swift - the terms box vanished when ticked after a move --> FIXED (b2216d62fb): askedAgain keeps it shown

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 3 NITs
- [WARNING] SignInView.swift:430 - the moved sentence wiped on a resend by the code field's change --> FIXED (2df85f5f14, reworked in rounds 3 to 6)
- [WARNING] SignUpLogic.swift:445 - an older Kosmos+ naming none, then a newer one on a resend, did not ask again --> FIXED (2df85f5f14): mutant control fails the test
- [WARNING] signup/main.swift - no model-level test of the resend and refusal sequences --> DEFERRED: said in the plan and PR; one UI test added in round 7
- [NIT] backToSignIn kept agreement and companyURL --> FIXED; [NIT] next() doc --> FIXED; [NIT] VoiceOver read the sentence twice --> FIXED

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 4 NITs
- [WARNING] SignInView.swift:430 - keeping typed digits on every resend --> FIXED (184cc9d0b5), superseded in round 5
- [WARNING] SignInView.swift:853 - Terms and Privacy open in Safari --> DEFERRED, decided: measured both pages, no price or purchase; written in the plan with its weakest premise
- [WARNING] SignInView.swift:843 - the box could change while a request was out --> FIXED (184cc9d0b5): disabled while busy
- [NIT] SignUp.agree pinned nothing shown --> FIXED: the view's literal sentence is checked; [NIT] no typo and spam hint --> FIXED (SignUp.noCode); [NIT] UI web-view negative --> kept; [NIT] stale relay clone --> FIXED round 6

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 3 NITs
- [WARNING] model sequences untested --> resend rule extracted and tested (b26dad1452), superseded in round 5
- [WARNING] SignInView.swift:422 - company path drops the moved sentence --> FIXED: comment names it (that path never sends the tick)
- [WARNING] SignInView.swift:477 - restart() kept the agreement --> FIXED (b26dad1452)
- [NIT] "from the App Store" in the update sentence --> FIXED; [NIT] error placement on the sign-up step --> kept; [NIT] built-in fallback compare --> kept, consistent

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 3 NITs
- [WARNING] SignInView.swift:143 - kept digits are a code Kosmos+ already retired (db.rs create_code) --> FIXED (2ce2b35731): a resend always clears them
- [WARNING] model order untested --> DEFERRED (as round 2)
- [WARNING] SignInView.swift:141 - company sign-in link missing on the sign-up code step --> FIXED (2ce2b35731)
- [NIT] unreachable test dropped --> FIXED; [NIT] stale relay --> FIXED round 6; [NIT] em dash check covers only constants --> kept

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 2 NITs, 1 CONVENTION
- [WARNING] SignInView.swift:887 - the shared code field kept sign-in's error after a backspace --> FIXED (faee58ec9d): clearCodeKeepingError and a flag set only on a real change
- [WARNING] model sequences untested --> DEFERRED (as round 2)
- [WARNING] company path asks for the terms twice --> DEFERRED, decided in the plan (the app learns the company only after the tick)
- [NIT] termsMoved wording on a resend --> FIXED (termsMovedResend); [CONVENTION] relay compare missed signup_start's terms_version --> FIXED, and reads origin/main

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 3 NITs, 1 CONVENTION
- [WARNING] model sequences untested --> FIXED in part (e2d1f95fc8): a UI test of the moved sentence and the first keystroke
- [NIT] flag could outlive its clear --> FIXED: spares only the empty value; [NIT] exact TERMS_VERSION compare --> FIXED: a note; the refusal's terms_version is pinned
- [NIT] company refusal lands on the email step --> kept, as on sign-in, in the plan; [CONVENTION] plan's first section --> FIXED

#### Iteration 8 (the last of eight; reads the whole branch)
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 4 WARNINGs, 4 NITs
- [WARNING] SignInView.swift:135 - a resend after a move refused for an unticked box --> FIXED (82250d54f3): start carries no terms
- [WARNING] model sequences untested --> DEFERRED (as round 2; the PR says so)
- [WARNING] company double ask --> DEFERRED (round 6 decision; slice 2 follow-up)
- [WARNING] relay compare is a source substring, local only --> DEFERRED: CI skips it with a NOTE, said in the PR
- [NIT] startSignUp kept companyURL --> FIXED; [NIT] agree doc --> FIXED; [NIT] UI message --> FIXED; [NIT] VoiceOver two elements --> kept

#### After iteration 8
The run on 82250d54f3 found the new UI test failing before it checked anything (XCUITest refuses a subscript over 128 characters); fixed in 0b41d1affe by matching the label with a predicate, and the UI tests passed 4/4 on it.

### Final Ledger

| # | Iter | Category | File | Description | Status |
|---|------|----------|------|-------------|--------|
| 1 | 1 | WARNING | SignUpLogic.swift | resend kept the tick after a move | FIXED |
| 2 | 1 | WARNING | SignInView.swift | box vanished when ticked | FIXED |
| 3 | 2 | WARNING | SignInView.swift | moved sentence wiped on resend | FIXED |
| 4 | 2 | WARNING | SignUpLogic.swift | none-then-named resend | FIXED |
| 5 | 2 | WARNING | signup/main.swift | model sequences untested | DEFERRED (one UI test added) |
| 6 | 3 | WARNING | SignInView.swift | links open Safari | DEFERRED (decided, measured) |
| 7 | 3 | WARNING | SignInView.swift | box changeable while busy | FIXED |
| 8 | 4 | WARNING | SignInView.swift | restart kept the agreement | FIXED |
| 9 | 4 | WARNING | SignInView.swift | company path's unsaid move | FIXED (named) |
| 10 | 5 | WARNING | SignInView.swift | kept digits were a retired code | FIXED |
| 11 | 5 | WARNING | SignInView.swift | no company link on sign-up code step | FIXED |
| 12 | 6 | WARNING | SignInView.swift | shared field kept sign-in's error | FIXED |
| 13 | 6 | WARNING | SignInView.swift | company double ask | DEFERRED (decided) |
| 14 | 8 | WARNING | SignInView.swift | resend refused after a move | FIXED |
| 15 | 8 | WARNING | signup/main.swift | relay compare local only | DEFERRED (said) |

### Strengths (across all iterations)
- Request shapes match the coordinator: the proof is signed for the signup door with a sign-in-door control; a terms refusal keeps the code live, so re-sending it after the tick works (rounds 2, 5, 6, 7, 8)
- A wrong code stays on the sign-up code step, never sign-in's (control in the tests)
- Concurrency follows the existing attempt and busy pattern throughout

### Rebase onto main 2a10f99c01 (#9690 merged), 12-02
Only the sample-screen comment conflicted in SignInView.swift (resolved as before). The ios/ files of this change are byte-identical to the trial on #9690 that passed 31/31 logic, the build and TextSetup UI 4/4. diff_hash recomputed.
