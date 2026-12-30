---
pre_challenge: true
method: challenge-loop
branch: restorereach-11288
diff_hash: ac868ef32482d5c2fdb72cfeeedd024b6e50ed55c773a18dea949962d226ab1d
validation: pre-pr full run on 5c6e7f9fe4 PASSED (76 test files and the gates, validation_log hash ac868ef32482); audits (engine.reachable, fixture-discipline, no-brand-refs-1881, no-name-refs-3071, tmpscope-first-9104) 38/0; browser-check surface gate rc=0; restore tests (restorerun-5536, companyrestore-11288, personalrestore-7404, personalrestorejob-7404) 69/0
subdir_audit: not run (no CLAUDE.md in the diff)
timestamp: 2026-12-30T05:47:18Z
iterations: 3
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 3, alternating opus and sonnet, each blind and reading the whole branch.
**Converged:** Yes. Round 3 returned NITs and STRENGTHs only (no BLOCKER, WARNING or CONVENTION); its NITs are recorded below as fixed in the plan or as follow-ups.

### Per-Iteration Breakdown
#### Iteration 1
**Reviewer model:** opus. Reviewed 0030cf0b7f.
- [WARNING] "Ask your company's admin" was a false remedy: an enrolment is dated when it happens (devkeyhist keyAt, from <= t), so no admin can make an older backup restorable, and a revoked key is never listed again. FIXED at 47d77b0aeb: the sentence names hello@installkosmos.com. Red: the old words fail 2 tests.
- [NIT] no test reached NOT_LISTED by the not-listed path. FIXED: the 11288 table gains "a key enrolled only after the backup" (onlyEntries). Red: that case with its enrolment moved before the backup fails 1.
- [NIT] "list of computers" is not a product term. FIXED: "your company's list".
- [NIT] clock skew between granted_at and an enrol's time. FOLLOW-UP (plan).
- [NIT] personalrestore ". An empty Kosmos" after a full stop. FOLLOW-UP, unreachable (prove runs first).

#### Iteration 2
**Reviewer model:** sonnet. Reviewed 47d77b0aeb.
- [WARNING] a backup whose computer was off the list while another of the member's computers was on it got the internal line "the backup's manifest does not open under this member's device key for that time". FIXED at 85bf563e20: NOT_MATCHED, a hedged plain sentence true for every cause that reaches it (another listed computer, a wrong member key, a changed signed context). Red: the previous commit fails 3 tests.
- [NIT] a comment overstated what the operator backfill can do. FIXED (comment and plan weakest premise).
- [NIT] "when the backup was made" is judged at granted_at, up to 8 days later. FIXED: "saved"; revoked-in-between noted as a follow-up.
- [NIT] pins matched mid-sentence only. FIXED: whole-sentence anchored regexes.

#### Iteration 3
**Reviewer model:** opus. Reviewed 85bf563e20. 0 warnings, 4 NITs.
- [NIT] the plan's source for "your company's list" is not checkable on main. FIXED (plan, 5c6e7f9fe4): it is the #7116 screens in open PRs #11978 and #11979.
- [NIT] the exports are unused by the tests. FIXED (plan): the literal pins are deliberate.
- [NIT] NOT_MATCHED is not pinned at the company-restore level. FOLLOW-UP (plan).
- [NIT] the made/saved distinction in the revoked case. FOLLOW-UP (plan).
