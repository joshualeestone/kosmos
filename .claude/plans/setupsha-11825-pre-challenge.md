---
pre_challenge: true
method: challenge-loop
branch: setupsha-11825
diff_hash: 8f56b88a4c9b9e55f03707fe1ed1b0a96ec06b13d4c1feb847fad05eecebdd2f
validation: passed
subdir_audit: passed
timestamp: 2026-12-24T17:29:15Z
iterations: 4
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 4
**Converged:** Yes (iteration 4 found no BLOCKER, WARNING or CONVENTION)
**Total findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 9 NITs
**Fixed:** 3 | **Deferred:** 0 | **Asked (awaiting user):** 0

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0
- [WARNING] tools/win-staging-verify.js:454 - "recording installer=pass needs it" is narrower than the tool, which refuses any installer answer without the sha --> FIXED (20591cba5d: "recording the installer answer needs it")
- [NIT] tools/windows/RELEASING.md:201 - said the checklist prints the sha beside the run id, and missed the none case --> FIXED (20591cba5d)
- [NIT] plan says RELEASING.md says the same

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 1 NIT
**Self-generated:** 1 (the RELEASING.md line written in iteration 1)
- [WARNING] tools/windows/RELEASING.md:201 - "note the run's id ... (none when no installer was staged)" is false when nothing ran --> FIXED (7743899123: scoped to "When the installer ran"; the none case named from the printed record command)
- [NIT] "the record refuses" is loose, the script refuses before a record exists --> FIXED (7743899123)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 (the RELEASING.md sentence written in iteration 2)
- [WARNING] tools/windows/RELEASING.md:202 - the sentence parses two ways --> FIXED (a1139a08f8: "unless it is given --for-setup-sha with that sha (or with none, ...)")
- [NIT] docs/staging-channel.md:466 says only "keep the run's id"
- [NIT] no assertion that the none-staged and failed-V1 branches omit the new line
- [NIT] the printed record command already carried the flag, so the fix helps only a hand-built command (the plan's own weakest premise)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0
**Converged** - no new actionable findings.
- [NIT] plan says "one line", it is two sentences
- [NIT] docs/staging-channel.md:466 again
- [NIT] pre-existing: on a failed V1 the record command still offers --attest installer

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | tools/win-staging-verify.js:454 | BRANCH | installer=pass narrower than the refusal | FIXED | 20591cba5d |
| 2 | 2 | WARNING | tools/windows/RELEASING.md:201 | SELF | run id noted when nothing ran | FIXED | 7743899123 |
| 3 | 3 | WARNING | tools/windows/RELEASING.md:202 | SELF | sentence parses two ways | FIXED | a1139a08f8 |

### NITs (non-blocking, across all iterations)
- docs/staging-channel.md:466 says only "keep the run's id" (iterations 3, 4)
- no negative assertion for the none-staged and failed-V1 branches (iteration 3)
- the printed record command already carried --for-setup-sha, so this helps a hand-built command (iteration 3)
- pre-existing: a failed-V1 record command still offers --attest installer (iteration 4)

### Strengths (across all iterations)
- The new checklist line prints only where an installer passed V1, so it can never name "none" or a failed installer
- The sha it names is the one main() compares --for-setup-sha against, and the one the workflow checks before running
- The test pins the new wording with the real staged sha; the old text cannot match, and a mutant run with the old line fails it
- The refusal that binds an installer answer to its sha (kosmos#7890) is kept, not relaxed
