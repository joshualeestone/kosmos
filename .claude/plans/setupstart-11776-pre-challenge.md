---
pre_challenge: true
method: challenge-loop
branch: setupstart-11776
diff_hash: 13817b9ff17e9a238a0d87d5726699196729fa9183a0cc70d18bc4efb2d44330
validation: local (engine/remote.test.js, server.test.js and the six other files that call setupStart: 779 tests, 777 pass, 2 skipped, 0 fail on 18bf91f9a4; remote.test.js + server.test.js 638 tests, 0 fail on 78c4815968); yarn test:pre-pr run before the PR; the full suite runs on the PR's CI
subdir_audit: not run (no CLAUDE.md in the diff)
timestamp: 2026-12-23T17:57:00Z
iterations: 5
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 5 (blind reviewers, Opus and Sonnet alternating, one at a time)
**Converged:** Yes. Rounds 4 and 5 raised no BLOCKER; round 5's one SHOULD-FIX (a test timing risk) and its NITs are fixed in 78c4815968.
**Total actionable findings:** 1 BLOCKER, 8 WARNINGs (SHOULD-FIX), several NITs
**Fixed:** 1 BLOCKER, 7 WARNINGs | **Named as residuals / carried to the card:** 1 WARNING (in-app sign-in saves no email: #11773's fix, PR #11777)

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
- [BLOCKER] the refusal compared against the saved email, but a computer signed in from the app keeps none (#11773 unmerged), so B's email was still saved --> FIXED (26b1c12f2d): on a set-up computer a start saves nothing and holds the email; setupComplete saves it after a real enrolment
- [WARNING] an unreadable settings file passed the guard and was repaired with B's email --> FIXED (26b1c12f2d)
- [WARNING] check-then-await-then-write: a sign-in finishing during the start's wait --> FIXED (26b1c12f2d): enrolled() asked again after the wait
- [NIT] the email was saved untrimmed --> FIXED (26b1c12f2d)

#### Iteration 2
**Reviewer model:** sonnet
- [WARNING] a start returning while a register was still out saved its email, and the register's success saved nothing --> FIXED (945d85d2c1): every real enrolment saves the email it used; busy() after the wait holds
- [WARNING] the refusal used a saved email a Forget keeps, so the real owner was refused --> FIXED (945d85d2c1): no refusal; the issue's other option
- [NIT] Forget kept a held email; a failed second start dropped the first; stale server.js comment --> FIXED (945d85d2c1)

#### Iteration 3
**Reviewer model:** opus
- [WARNING] a Sign out during a rename's register left the old account's email beside the new identity --> FIXED (a81f6238be): a cancelled register that left a new identity saves its email
- [WARNING] fresh computer, B's email setup, then an in-app sign-in as A keeps B's email --> NOT HERE (same as main): #11773's fix, PR #11777, saves the sign-in's own email
- [NIT] a start overlapping a Forget re-held its email --> FIXED (a81f6238be): signinEpoch read before the wait; Sign out drops a held email

#### Iteration 4
**Reviewer model:** sonnet
- [WARNING] the review-3 paths were untested --> FIXED (18bf91f9a4): a slow-setup test, Sign out mid-register, fails with the clause removed
- [NIT] a Forget during the register could save an email for an identity about to be retired --> FIXED (18bf91f9a4): no save while forgetting
- [NIT] a start cut by a Forget reported success --> FIXED (18bf91f9a4)

#### Iteration 5
**Reviewer model:** opus
- [WARNING] the slow test's 200 ms timer could let the register finish uncancelled on a slow box --> FIXED (78c4815968): waits for busy(), 3 s register
- [NIT] the cut-short start said "sign-in" on a setup page --> FIXED (78c4815968)
- [NIT] comments on when a start holds, and why forgetting is the right flag --> FIXED (78c4815968)

### Final Ledger
Mutants run: removing the no-save branch, the post-enrolment save, the Forget clear, the Sign out clear and the cancelled-register clause each turn a #11776 test red.
