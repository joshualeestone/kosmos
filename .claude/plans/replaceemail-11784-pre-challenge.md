---
pre_challenge: true
method: challenge-loop
branch: replaceemail-11784
diff_hash: 22413730524d301cd00acd62943c0a20de9d8c94fa07eb9e198398d0ecc621cb
validation: focused (16 touched and neighbouring test files 204/204, then the readdirSync/audit/guard meta sweep, 350 files, 9089 tests, 0 fail; CI runs the full suite)
subdir_audit: passed
timestamp: 2026-12-23T20:16:12Z
iterations: 5
converged: true
---

## [CHALLENGE-LOOP] Summary

Stacked on standingemail-11775 (PR #11783). Reviewers were told to review only the commits above c67ae4d060; the
hash above covers origin/main...HEAD, so it includes #11783's commits and is restamped after #11783 merges and this
branch is rebased.

**Iterations:** 5
**Converged:** Yes (iteration 5 found NITs only)
**Total findings:** 21 (0 BLOCKERs, 7 WARNINGs, 0 CONVENTIONs, 14 NITs)
**Fixed:** 7 WARNINGs and 12 NITs | **Deferred:** 0 | **Asked (awaiting user):** 0

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0
- [WARNING] server.js:17125 - /api/org/adminkey comment still said the refresh only fills an empty email --> FIXED (82c13448e2)
- [NIT] engine/remote.js:3888 - Unicode toLowerCase folds addresses the coordinator holds apart (Kelvin sign) --> FIXED, ASCII-only fold as the coordinator and adminkey.js
- [NIT] test - no-email answer tested only with an empty saved email --> FIXED
- [NIT] test - guard tests seed an empty saved email --> FIXED

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0
- [WARNING] server.js:17159 - an admin key already kept under the wrong email is not corrected --> FIXED in the plan's Not changed; follow-up kosmos#11786
- [NIT] plan - mutant count said 1 (measured 2) and tests unlisted --> FIXED (b943e677d7)
- [NIT] engine/remote.js:2383 - companyComplete comment said fill only --> FIXED
- [NIT] server.js:17125 - long line --> FIXED

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1
- [WARNING] plan:36 - weakest premise worried about an account changing its email, which the coordinator never does --> FIXED (03d4aee966; measured: no statement sets accounts.email)
- [NIT] engine/remote.js:3889 - fold duplicated from adminkey.js --> not changed (both named in the comment; a shared helper is a larger change)
- [NIT] engine/remote.js:2380 - long line --> FIXED
- [NIT] test:134 - three guard cases in one test --> FIXED, split

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1
- [WARNING] plan:36 - called the answer's email signed; the receipt does not cover it --> FIXED (8f260475e0)
- [NIT] plan:33 - setup-open sentence covered only an enrolled start --> FIXED
- [NIT] engine/remote.js:3884 - correction delay unstated --> FIXED in the plan
- [NIT] standingemail-11775.md:21 - old plan still says never replaced --> FIXED, pointer added

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0
**Converged** - no new actionable findings.
- [NIT] plan:37 - "within a minute" holds only while a board is open --> FIXED (7b83f8dd3c)
- [NIT] plan:43 - trust rests on TLS to the configured coordinator, not the request signature --> FIXED
- [NIT] engine/remote.js:2380 - 159-char line --> FIXED
- [NIT] plan:31 - file the kept-key follow-up before merge --> FIXED, kosmos#11786

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | server.js:17125 | BRANCH | adminkey comment said fill only | FIXED | 82c13448e2 |
| 2 | 2 | WARNING | server.js:17159 | BRANCH | kept key under wrong email not corrected | FIXED | b943e677d7, kosmos#11786 |
| 3 | 3 | WARNING | plan:36 | SELF | premise about an account changing email | FIXED | 03d4aee966 |
| 4 | 4 | WARNING | plan:36 | SELF | answer's email called signed | FIXED | 8f260475e0 |

### Strengths (across all iterations)
- The race argument holds against coordinator source: every registration mints util::new_id(), no UPDATE macs sets account_id, no statement sets accounts.email (iterations 1 to 5)
- The fold matches the coordinator's normalize_email and adminkey.js, so an equal address never writes (iterations 2 to 5)
- Tests can fail: fill-only fails 2, full Unicode lowercase fails 1, every guard case starts from a different saved email, and the helper asserts the fetch ran (iterations 1 to 5)

## Rebase 2026-12-24T04:18:49Z
Rebased onto origin/main (d0c8513d02) after #11783 (the kosmos#11775 base) merged, off the old stacked base c67ae4d060. Conflicts only in one server.js comment: #11786 moved the signed-in email read into signedInEmail(), so this branch's comment addition (the standing refresh replaces an email naming another account) moved into that helper's comment. No code line of this branch changed. Focused tests 786/787 pass (1 skip), 0 fail. diff_hash restamped.
Rebase review (opus, 1 round): no blocker; 1 WARNING (plan did not restate the #11786 interaction) and plan NITs fixed in the plan only; code NITs (save trimmed, reuse adminIdOf) left: no code line changed by the rebase. diff_hash restamped.
