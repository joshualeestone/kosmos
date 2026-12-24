---
pre_challenge: true
method: challenge-loop
branch: standingemail-11775
diff_hash: 1a6bf51df57c0f100d3f36bd2f74cac2cc17002b694c0632d30895e8d4423243
validation: focused (new and standing tests 84/84 and the readdirSync/audit/guard meta sweep, then the touched files 65/65 after the last fixes; CI runs the full suite)
subdir_audit: passed
timestamp: 2026-12-23T19:54:41Z
iterations: 10
converged: false
---

Rebased onto main after #11777 merged (fc61b17a77): one conflict at the test hooks in engine/remote.js resolved by hand; changed lines byte-identical to the reviewed ones (280 +/- lines compared) before iterations 9 and 10.

## [CHALLENGE-LOOP] Summary

One loop reviewed both halves of kosmos#11775 together (kosmos-relay branch standingemail-11775 and kosmos branch
standingemail-11775); each blind reviewer read both diffs. This proof is written once per repo with that repo's hash.

**Iterations:** 8
**Converged:** Yes (iteration 8 returned NITs only)
**Total findings:** 30 (0 BLOCKERs, 14 WARNINGs, 2 CONVENTIONs, 14 NITs)
**Fixed:** 13 | **Deferred:** 3 | **Asked (awaiting user):** 0

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 1 CONVENTION, 4 NITs
**Self-generated:** 0
- [WARNING] engine/remote.js saveAccountEmail: replacing a different saved email races setupStart's typed email --> FIXED (fill only an empty email)
- [WARNING] engine tests injected a fetcher, so the default wiring and parse were untested --> FIXED (fake-tunnel cases in mac-standing.test.js)
- [WARNING] the forgetting arm had no test --> DEFERRED then FIXED in iteration 7
- [CONVENTION] docs/coordinator-api.md: email not documented, nor that it is outside the receipt --> FIXED
- [NIT] macs.rs doc comment said the signature names an email --> FIXED
- [NIT] parseEmail control/bidi characters --> FIXED
- [NIT] whitespace-only saved email test --> FIXED
- [NIT] saveEmail's "signed in" line is #11773's wording --> left to that branch

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 1 CONVENTION, 6 NITs
**Self-generated:** 1
- [WARNING] remote.js: the signinSession/companySetup skip was untested --> FIXED (removed: both write their own email later; a stale session would block the repair)
- [CONVENTION] remote.js local fetchStanding comment and name stale --> FIXED (renamed fetchStandingAnswer)
- [NIT] C1 and zero-width characters --> FIXED (Cc/Cf)
- [NIT] plan residual list incomplete (abandoned rename) --> FIXED
- [NIT] repeated failure line --> fixed in iteration 3
- [NIT] up to 12 h with remote access off --> FIXED (plan Timing)
- [NIT] enrolment-arm test also moved the identity --> FIXED (removes tls.crt)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 5 NITs
**Self-generated:** 0
- [WARNING] remote.js: unwritable settings printed a failure line every poll --> FIXED (save only after the standing write worked; chmod test)
- [WARNING] coordinator/tests/api.rs: one account only --> FIXED (two-account test)
- [NIT] doc: KST1 also signs mac and iat --> FIXED ("does not sign the email")
- [NIT] companyComplete comment overstated --> FIXED
- [NIT] stale fetchStanding comments --> FIXED
- [NIT] Co/Cn/Cs characters --> FIXED
- [NIT] unreadable-file arm untested --> noted in plan

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1
- [WARNING] plan test counts stale --> FIXED
- [NIT] refresh tests could pass on an early return --> FIXED (each asserts its fetcher ran)
- [NIT] failed-setup residual --> documented in plan
- [NIT] standing route outside the replay guard --> DEFERRED (relay plan Replay section)

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 1 CONVENTION, 4 NITs
**Self-generated:** 0
- [WARNING] Rust half not built yet --> DEFERRED: the kosmos-relay pre-push hook is the Mortals build and test gate; no Rust builds on this Mac
- [CONVENTION] coordinator-api.md long line and ambiguous "it" --> FIXED
- [NIT] null-email arm ran on a saved email --> FIXED
- [NIT] trailing @ accepted --> FIXED
- [NIT] forgetting arm --> fixed in iteration 7
- [NIT] old test name --> left (predates this branch)

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 5 NITs
**Self-generated:** 1
- [WARNING] plan described the failed-company-setup residual wrongly --> FIXED (plan)
- [NIT] poll timing, "no Forget has started", comment wrap, server.js comment, test header --> FIXED

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING (new), 3 NITs; 2 WARNINGs were duplicates (Rust unbuilt: DEFERRED; failed-setup residual: DEFERRED, documented, follow-up noted on the card)
**Self-generated:** 0
- [WARNING] forgetting arm untested --> FIXED (setForgettingForTests; removing the arm fails the test)
- [NIT] parseEmail comment broken mid-sentence --> FIXED
- [NIT] shared saveEmail wording --> left to #11773
- [NIT] receipt match uses `..` --> noted

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0
**Converged** -- no new actionable findings.
- [NIT] docs/attack-surface.md row did not name the email --> FIXED
- [NIT] parseEmail length bounds untested --> FIXED
- [NIT] record the Mortals gate result --> will be on the PR

### Deferred
- Rust half unbuilt on this Mac: its first build and test run is the kosmos-relay pre-push Mortals gate.
- The failed-company-setup residual (an email filled for account A survives a failed company setup for B): documented in the kosmos plan; clearing it would wipe the typed email setupComplete needs.
- The standing route stays outside the once-only replay guard: a replay needs a captured signed request and returns only that computer's own account email.

### Strengths (across all iterations)
- The email comes from the signing computer's own account; a two-account test pins it.
- Fill-only-when-empty cannot race setupStart's typed email; the save sits behind the existing forgetting/enrolled/identity guard with no await between.
- Each guard arm has a test that fails when the arm is removed (mutant-checked: save call, enrolment arm, write check, forgetting arm, default fetcher).
- Older coordinators and boards keep working in both directions.

### After the rebase onto main (kosmos half only)

#### Final validation (6j)
The meta/guard sweep (350 files, 9089 tests) failed one guard: engine.reachable.test.js, two exports reachable from
nowhere (`fetchStanding`, `setForgettingForTests`). [BLOCKER] final-validation --> FIXED (excused with checkable
reasons, e2d4b2a270), which sent the loop back for iterations 9 and 10.

#### Iteration 9
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 1 CONVENTION, 4 NITs
**Self-generated:** 1
- [WARNING] remote.js saveAccountEmail comment: its reason (setupStart writes before the code is checked) no longer
  holds on main, where #11776 stopped that on an enrolled computer --> FIXED (e4422b1a71)
- [WARNING] plan's rejection of "replace a different email" rested on that premise --> FIXED (rewritten, weakest
  premise named)
- [CONVENTION] plan header still said stacked on #11777 --> FIXED

#### Iteration 10
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 2
- [WARNING] the rewritten reason ("every other writer saves a proven email") is false: setupStart writes a typed email
  on an unenrolled computer --> FIXED by deleting the claim from the comment (kosmos#120 rule); the plan holds the
  reasoning (17c7d24a9c)
- [WARNING] the plan's uncovered case missed the commonest route (before #11773 a Forget kept the email, so A
  forgotten then signed in as B holds A's) --> FIXED (plan lists every route; follow-up card)
- [WARNING] saveEmail's failure line said "signed in" with no sign-in --> FIXED

The loop stopped after iteration 10's fixes at the fleet's review cap (Splinter, 2026-10-22, restated 10-26: past
round 8 only an open BLOCKER continues). Iterations 9 and 10 found no BLOCKER; their WARNINGs were about stated
reasons (prose), each fixed. So converged is false: no clean round was run after iteration 10's fixes.

## Rebase 2026-12-24T00:38:22Z
Rebased onto origin/main (3b6156bcc9) after #11786 merged. One conflict in server.js, resolved by hand: #11786 moved the signed-in email read into signedInEmail(); this branch's comment addition (the standing refresh fills an empty email) moved into that helper's comment. No code line of this branch changed. Focused tests 653/654 pass (1 skip), 0 fail. diff_hash restamped.
