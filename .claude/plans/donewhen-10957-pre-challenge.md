---
pre_challenge: true
method: challenge-loop
branch: donewhen-10957
diff_hash: 98a313f6d5a9c14394a28646411ee5d36c9a60c28cd05b85fb8a538760baf422
validation: passed
subdir_audit: passed
timestamp: 2026-12-13T00:25:35Z
iterations: 1
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 1
**Converged:** Yes
**Total findings:** 3 (0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs)
**Fixed:** 0 | **Deferred:** 0 | **Asked (awaiting user):** 0

Validation (pre-pr, through the heavy queue): 6105 tests, 6091 pass, 0 fail, 14 skipped; subdir audit clean. Initial validation (6.0) and the final gate (6j) are the same run on the same commit (6941db6c2e), since no code changed after it.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above (no loop commit existed)
**Converged** - no new actionable findings.
- [NIT] install/kosmos:9468 - the shell CLI lifts replacedListed with sed and does not decode JSON escapes, so a backslash in a check prints doubled where the Windows CLI prints it once. Inherited from the existing refusal path, which does the same.
- [NIT] engine/tasks.js:2399 - checksListed wraps each check in single quotes without escaping one inside, so a check containing "'; 2. '" reads as two. Same as the existing #8828 refusal listing.
- [NIT] engine/tasks.donewhen-replaced-10957.test.js:81-84 - the one-check-change arm cannot fail (setDoneWhenCheck never fills the report); it documents the path rather than guarding it.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| - | - | - | - | - | No BLOCKER, WARNING or CONVENTION findings | - | - |

### Outstanding questions (ASKED, still unresolved when the run ended)
- None.

### NITs (non-blocking, across all iterations)
- [NIT] install/kosmos:9468 - backslash shown doubled by the shell CLI (iteration 1)
- [NIT] engine/tasks.js:2399 - a quote inside a check can make the listing read as two checks (iteration 1)
- [NIT] engine/tasks.donewhen-replaced-10957.test.js:81-84 - one-check arm documents rather than guards (iteration 1)

### Strengths (across all iterations)
- replaced and dropped are recorded only where true: a first list, the same list, a clear and a one-check change record nothing; projects.mutate calls its callback once, so no stale closure value (iteration 1)
- person-owned checks are refused (403) before they are read, so an agent never gets them listed back (iteration 1)
- untrusted check text is escaped or flattened on every surface: the page escapes at its call site, taskchat flattens control characters, the Windows CLI strips them (iteration 1)
- the three activity-phrase copies agree word for word and each is tested against the real function (iteration 1)
- both CLIs parse a non-replacement answer correctly, and an escaped key inside a check cannot match the sed (iteration 1)
