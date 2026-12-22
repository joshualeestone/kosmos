---
pre_challenge: true
method: challenge-loop
branch: docplain-10787
diff_hash: 0fb9dbc0b2f4f7ce25400ebf42e7ecd4316d8749f874a1cf955dda9ecf2f7d2e
validation: focused
subdir_audit: passed
timestamp: 2026-12-22T06:43:42Z
iterations: 2
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 2
**Converged:** Yes. Neither round found a BLOCKER, WARNING or CONVENTION. Round 2 (Sonnet) found nothing new after round 1 (Opus), so the change was reviewed on two models.
**Total findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 4 NITs
**Fixed:** all 4 NITs | **Deferred:** 0 | **Asked (awaiting user):** 0

**Validation (focused, as Splinter asked on 11-30; CI runs the whole suite):**
- Every backup and secretmask test (38 files), plus all-node-tests-considered-1934, fixture-discipline, tmpscope-first-9104 and one-derivation: 1056 tests, 1056 pass, 0 fail, on the final head.
- Mutants, each restored by cp and checked with cmp:
  - `PLAIN = {}` in both readers: both new tests fail.
  - Part names alone without the option: the office test fails.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 3 NIT, all fixed (8abf395888):
- The slug case passed the old rule, so it was swapped for a dated news link and a slug that the old rule refuses (measured both ways).
- The PDF control now pins the secret reason.
- Part names are tested both ways.

Strengths noted:
- The option relaxes only the random-run rule.
- The scope equals backupscan's.
- The two passes left alone already skip that rule.

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 1 NIT, fixed after the round (26158c6efc): a named key beside a plain link still refuses a PDF. It measured that every "taken" case needs the change.

### Provenance
All findings were BRANCH. No loop fix touched code: only tests and the plan changed during the loop.

### Not in this slice
The card's document title `PCH-500mi-Big-Opportunities-2026-06-29` still fires under plainShape. Fixing it is a plainShape rule change, security-sensitive on its own, and is noted in the plan for a later slice.
