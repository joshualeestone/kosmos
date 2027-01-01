---
pre_challenge: true
method: challenge-loop
branch: linkport-12083
diff_hash: e868ee54f27a6cfb3cfbaf2227e0beacb8502f31b2f56a23caec7502cf8de14c
validation: passed
subdir_audit: passed
timestamp: 2027-01-01T08:54:44Z
iterations: 3
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 3
**Converged:** Yes
**Total findings:** 7 (0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 7 NITs)
**Fixed:** 0 | **Deferred:** 0 | **Asked (awaiting user):** 0 (2 NITs taken in d23683cddc)

Built stacked on linkwords-12082; after #12084 merged (e9073749b1) it was rebased onto main (clean), the checks re-run (iPhone logic 3524/3524, Android unit 1260/0, the port mutant fails 2, validation passed) and a third blind round run on the rebased diff. The diff hash is against origin/main.

Before review: iPhone logic suite 3523/3523, Android full unit suite 1259/1259, validation passed; a mutant (linkHost drops the port again) failed 2 Android tests.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
- [NIT] test-support/linkwords-12082-cases.json:77 - user info, IPv6 and zero-padded ports were pinned on Android only --> taken (d23683cddc: shared user-info case; iPhone IPv6 and :0080 check)
- [NIT] .claude/plans/linkport-12083.md:27 - "site line" named the preview card's siteLine, which is untouched --> taken (d23683cddc)
After the NIT commit: iPhone 3524/3524, Android link tests pass, validation passed (2d2caa0f1df8).

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
**Converged** - no new actionable findings.
- [NIT] ChatMarkdown.kt:249 - `[x.example](https://x.example:8443/a)` now reads its words (the host with the port is the address), as the iPhone does; not pinned by a case --> left
- [NIT] ChatMarkdown.kt:225 - percent-encoded or non-ASCII hosts may differ from Foundation's url.host (unchanged from before) --> left
- [NIT] ios/LogicTests/main.swift:1668 - the #12083 check sits inside the #12082 shared-case block --> left

#### Iteration 3 (after the rebase onto main)
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
**Converged** - no new actionable findings.
- [NIT] ChatMarkdown.kt:245 - the port change alters linkWords for words that are the host without the port (same as iteration 2's NIT) --> left
- [NIT] LinkPreview.kt:70 - a percent-encoded host reads encoded on Android (pre-existing, not a different site) --> left

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| - | - | - | - | - | no BLOCKER, WARNING or CONVENTION findings | - | - |

### Outstanding questions (ASKED, still unresolved when the run ended)
- none

### NITs (non-blocking, across all iterations)
- [NIT] shared cases pinned only the port (iteration 1, taken)
- [NIT] plan named the wrong site line (iteration 1, taken)
- [NIT] a port link whose words are the bare host now reads its words, unpinned (iteration 2)
- [NIT] percent-encoded or non-ASCII hosts may differ from the iPhone (iteration 2)
- [NIT] placement of the iPhone check (iteration 2)
- [NIT] percent-encoded host spelling differs between the phones (iteration 3)

### Strengths (across all iterations)
- One rule on Android for the site a link opens (LinkPreview.hostOf), already written to match the iPhone (iterations 1, 2)
- User info is dropped, so a good.example@evil.example address is named by the host it opens (iterations 1, 2)
- The tests fail under the old path on Android, and the iPhone check pins the same inputs (iterations 1, 2)
- No evidence script or test depended on the dropped port (iterations 1, 2)
