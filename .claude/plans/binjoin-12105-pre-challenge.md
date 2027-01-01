---
pre_challenge: true
method: challenge-loop
branch: binjoin-12105
diff_hash: f55c355e8016d263987ef772600035cb441a5e3ab2e034dbcd24ade2178b1e2a
validation: passed
subdir_audit: passed
timestamp: 2027-01-01T10:12:14Z
iterations: 5
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 5 (re-opened after the first convergence, see iteration 5)
**Converged:** Yes
**Total findings:** 8 (0 BLOCKERs, 8 WARNINGs, 0 CONVENTIONs, 16 NITs)
**Fixed:** 7 | **Deferred:** 1 | **Asked (awaiting user):** 0

Baseline validation (6.0) passed before iteration 1; validation passed after every fix commit and on the final HEAD.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] engine/backupscan.js:500 — a UTF-16 key split by one control character (control byte next to NULs) was caught by main's delete-everything view and missed by the lone-byte view --> FIXED (c63386f658: joined view also taken from the NUL-removed bytes; UTF-16 test arm)
- [WARNING] engine/backupscan.js:500 — the new view passed nearly the whole file (high bytes included) to mask(), unmeasured on large or NUL-heavy files --> FIXED (c63386f658: only printable runs of 8 or more passed on; 32 MiB random and 64 MiB NUL-heavy measured)
- [NIT] test:43 — controls always had a space beside the key (flush arm added in c63386f658)
- [NIT] test:41 — no key split in two places (split-twice arm added in c63386f658)
- [NIT] plan:21 — measurement rows used different sample sizes

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
- [WARNING] engine/backupscan.js:499 — a key split by one invisible UTF-8 character (ZWSP, joiners, word joiner, BOM, soft hyphen, NBSP: 2 or 3 bytes) was caught on main and missed here --> FIXED (08fe932d6d: those sequences join like a lone byte; seven-character test)
- [NIT] test:50 — the sk-ant- arm's 46-character remainder fired long_token alone, so the arm could not fail under its mutant --> also fixed in 08fe932d6d (split after prefix and in body, precondition that no piece fires)
- [NIT] engine/backupscan.js:500 — NUL-removed joined view duplicated the first when no NUL --> also fixed in 08fe932d6d

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above (the residual comment, written in 08fe932d6d)
- [WARNING] engine/backupscan.js:499 — the "Residual, stated" comment was too narrow (any non-ASCII UTF-8 character now splits a key unseen) and partly wrong about UTF-16 --> FIXED (3776766967: claim DELETED from the code per 6e; residuals restated in the plan and each measured against main's code)
- [NIT] engine/backupscan.js:505 — timing on a text-heavy NUL store unmeasured. Measuring it found a real regression: the joined bytes form one run and match(/[...]{8,}/g) overflows the regex stack from 8 MiB, so the file was refused as unchecked while main stores it. --> FIXED (3776766967: runs taken with split; 8 MiB store test, fails under the match form)
- [NIT] plan:50 — Tests section described the replaced arm --> fixed in 3776766967
- [NIT] engine/backupscan.test.js:460 — pre-existing #5535 arm cannot fail without the joined view (outside this diff; the new sk-ant- arm guards it)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 5 NITs
**Self-generated:** 0 of the above
**Converged** — no new actionable findings.
- [NIT] engine/backupscan.js:499 — comment says "tens of MiB" where the overflow starts at 8 MiB
- [NIT] engine/backupscan.js:500 — split materialises short pieces; possible heap cost at 64 MiB. Measured after the round: 64 MiB random peaks at 1.5 GB RSS on this branch vs 2.6 GB on main; a fragmented ab\x01\x01 shape peaks at 4.5 GB on both (pre-existing). Not a defect.
- [NIT] plan:23 — first-version figures not all re-measured after rounds 2 and 3 (2 and 8 MiB were)
- [NIT] plan:72 — name SQLite overflow pointers and LevelDB block headers as the realistic two-byte split
- [NIT] engine/backupscan.js:498 — name the plan file in the comment

#### Re-open after iteration 4 (self-found, while building kosmos#12108)
- [WARNING] engine/backupscan-randombin-12105.test.js:50 — the round-2 sk-ant- arm still did not depend on the joined view: its three pieces of 8 or more reach the plain runs view joined by newlines and secretmask's split_secret finds the key. Measured: refused with the joined views removed. --> FIXED (d648875b70: 7-character pieces fenced by two NULs; measured refused with the joined views, stored without). This also corrects iteration 2's ledger entry 4, which was marked fixed on a test that still could not fail.

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] engine/backupscan.js:501 — split may exhaust the dataexport scan worker's 1024 MB heap on a 64 MiB random file --> DEFERRED: measured with --max-old-space-size=1024 on a 64 MiB seeded random file: completes, 1112 MB peak RSS (main 1920 MB, which refuses the file anyway). Not a defect at the cap.
- [NIT] engine/backupscan.js:500 — comment says "tens of MiB"; measured from 8 MiB (also iteration 4)
- [NIT] test:52 — the 7-character arm's precondition checks the fragment, not the inserted region in the NUL-removed view (the arm was measured stored without the joined views)
- [NIT] test:81 — "one 8 MiB run" is true of the NUL-removed joined view only
**Converged** — no new actionable findings after deduplication and the measured deferral.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | engine/backupscan.js:500 | BRANCH | UTF-16 key split by one control character missed | FIXED | c63386f658 |
| 2 | 1 | WARNING | engine/backupscan.js:500 | BRANCH | whole file passed to mask(), unmeasured | FIXED | c63386f658 |
| 3 | 2 | WARNING | engine/backupscan.js:499 | BRANCH | invisible UTF-8 character split missed | FIXED | 08fe932d6d |
| 4 | 2 | WARNING | test:50 | BRANCH | sk-ant- arm could not fail (raised as NIT, fixed as a test defect) | FIXED | 08fe932d6d |
| 5 | 3 | WARNING | engine/backupscan.js:499 | SELF | residual comment narrow and partly wrong | FIXED | 3776766967 (deleted) |
| 6 | 3 | WARNING | engine/backupscan.js:500 | BRANCH | regex stack overflow on one 8 MiB run refuses text stores (found while measuring a NIT) | FIXED | 3776766967 |
| 7 | 4+ | WARNING | test:50 | SELF | sk-ant- arm refused by plain runs view too (split_secret) | FIXED | d648875b70 |
| 8 | 5 | WARNING | engine/backupscan.js:501 | BRANCH | split memory in the 1 GB scan worker | DEFERRED | measured: completes under the cap, less than main |

### NITs (non-blocking, across all iterations)
- Iteration 1: plan measurement rows used different sample sizes.
- Iteration 3: pre-existing #5535 arm in backupscan.test.js cannot fail without the joined view.
- Iteration 4: "tens of MiB" wording; split memory (measured, not a defect); plan figures from the first version; name the realistic two-byte split; name the plan file in the comment.

### Strengths (across all iterations)
- The joined views are added beside the raw-run views, never in place of one, so the only losses are against main's delete-everything view, and those are listed and measured (iteration 1).
- Lookarounds are evaluated on the original string, so alternating splits join fully, and the pattern is linear (iterations 1, 3, 4).
- Tests check both arms with preconditions and seeded fixtures, and each mechanism has an arm that fails under its mutant (iterations 1 to 4).
- Plan records the rejected direction with its measured reason, the weakest premise and the residuals (iterations 1, 2).
