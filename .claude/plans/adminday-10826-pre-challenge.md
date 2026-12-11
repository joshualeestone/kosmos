---
pre_challenge: true
method: challenge-loop
branch: adminday-10826
diff_hash: 456ce9a179a490cdcfeeb424c5bba75da2fce3bbc084af910bb69a7d87c9ebe1
validation: passed
subdir_audit: passed
timestamp: 2026-12-11T18:19:34Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8 (Splinter's review cap), plus ONE fresh blind post-cap reviewer as Liu ruled (m9658)
**Converged:** No. Stopped at the 8-round cap set by Splinter (via Liu m9421/m9658), not by a Stop Surface ID:
iteration 8 still raised one new WARNING, which was accepted and recorded in the plan (the 3 s restore window).
No BLOCKER was open at the cap.
**Fixed:** every BLOCKER and WARNING raised, except the accepted/deferred items listed below | **Asked:** 0

Note on counts: the exact per-iteration finding counts were not kept across a context summary during this run.
What each iteration changed is recorded in its own commit (listed below) and the reasoning in
.claude/plans/adminday-10826.md, so the record here is by commit rather than by a reconstructed tally.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
- [WARNING] server.js /api/policy: provider list must go to the screen only, as /api/org does --> FIXED (f909312f14)
- [WARNING] browser check for items 4 and 5 missing, with a no-list control --> FIXED (f909312f14)
- [CONVENTION] plan must name every role the admin gate leaves out --> FIXED (f909312f14)

#### Iteration 2
**Reviewer model:** sonnet
- [WARNING] plan: a saved provider is a default, and one read per open --> FIXED (12bd231633)

#### Iteration 3
**Reviewer model:** opus
- [BLOCKER] web/index.html New agent read /api/org, whose GET spends the one-time stopped and leave-refused notes --> FIXED (1261ed440b: reads /api/policy; server test pins a policy read spends none, with an /api/org control)
- [WARNING] late-enabled providers are not waited for by the default move --> DEFERRED: known gap, recorded in the plan

#### Iteration 4
**Reviewer model:** sonnet
- [WARNING] plan: a record with no role; a kept form --> FIXED (ba5ebc96e1)

#### Iteration 5
**Reviewer model:** opus
- [WARNING] a member's computer with a stuck admin key was promised a new key --> FIXED (d4185a9284: member wordings, make line hidden)

#### Iteration 6
**Reviewer model:** sonnet
- [WARNING] a kept form's restore could run before the policy read --> FIXED (698d261d73: read bounded before restore)

#### Iteration 7
**Reviewer model:** opus
- [WARNING] member flag lost across a set-aside's read (state null) --> FIXED (abe0a6470e)
- [WARNING] deliberate pick not pinned by running the move; browser check launch outside try --> FIXED (abe0a6470e)

#### Iteration 8
**Reviewer model:** sonnet
- [WARNING] restore waits up to the 3 s policy bound --> DEFERRED: accepted, recorded in the plan (5dfba76472)

#### Post-cap fresh blind reviewer (Liu m9658)
**Reviewer model:** opus. Reviewed HEAD 51a6467c74 (covering b00c95b0b0 and 51a6467c74).
- [WARNING] browser check drove the board by calling page functions, not by clicking --> FIXED (1681653d45)
- [WARNING] a policy read slower than 3 s leaves the default unmoved --> DEFERRED: known gap, recorded in the plan (1681653d45)
- [CONVENTION] plan did not say why this branch pins item 6's hourly refresh --> FIXED (1681653d45)
- [NIT] default-move account test ignores usability filters (web/index.html)
- [NIT] lead sentence order when both a company policy and a provider rule exist
- [NIT] createPolicyNote(null) runs after an await
- [NIT] item 6 guard is a source-text regex
Later commit 7c71aa1b64 is browser-check harness only (the check now answers the roles list); no product code.

### Validation
Browser check render-adminday-10826 on 7c71aa1b64: all passed (A1, A2 and the no-list control), through the queue.
Final validation on 7c71aa1b64: pre-pr PASSED what it runs (scoped: 572 test files and the gates, 4770 tests,
0 fail); CI runs the rest. Subdir CLAUDE.md audit: passed.

### Strengths
- [STRENGTH] orgAllowedProviders() extraction keeps /api/org byte-for-byte; the 8938 pin was moved to the helper.
- [STRENGTH] every member-case server test is paired with an admin control on the same machine.
- [STRENGTH] the read-choice is backed by a test with a real premise control (policy read spends 0 notes, org read 1).
