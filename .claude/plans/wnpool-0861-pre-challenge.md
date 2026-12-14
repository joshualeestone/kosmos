---
pre_challenge: true
method: challenge-loop
branch: wnpool-0861
diff_hash: a95ab891ea2bc51c81ce470a018f43490ca834c4ef102a92e9f7d2b33e6863cf
validation: passed
subdir_audit: passed
timestamp: 2026-12-14T10:13:04Z
iterations: 5
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 5 (3 before the rebase onto main 28a9e7408a, 2 after it)
**Converged:** Yes
**Total findings:** 18 (0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 16 NITs)
**Fixed:** 9 (both WARNINGs and seven NITs on wording) | **Deferred:** 0 actionable | **Asked (awaiting user):** 0

Full validation (yarn test:pre-pr through validation-log, queued) on the converged head 4300991a09: PASSED, 4936 tests, 4930 pass, 0 fail; tree guards 1997 pass, 0 fail. Validation hash a95ab891ea2b matches this proof's diff_hash.

Between iterations 3 and 4 the branch was rebased onto main 28a9e7408a (clean, no conflict) and one note changed: the hold note names --until, a date to ask again, from #11002, merged after the first proof. That change, and everything else on the branch, was reviewed again in iterations 4 and 5.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [NIT] release/whats-new-pool.json (Remove your main Claude account) - "stays removed" is stronger than #10961 --> FIXED (7483d071b9 before the rebase)
- [NIT] release/whats-new-pool.json (The phone apps) - first line naming Android --> resolved by Splinter 02:39 (name it only if the Play listing is live); read live 12-14 02:42, recorded on #11086
- [NIT] notes all use the list icon --> no change

#### Iteration 2
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
- [WARNING] web/whats-new.json:6 - the pin line implied five pins from the menu; the menu pins kind status and a same-kind pin replaces the last --> FIXED (7c567aea10 before the rebase)
- [NIT] account line "until you sign in again" too loose --> FIXED: "again in Kosmos"
- [NIT] room-warning note shows only from half the limit --> FIXED

#### Iteration 3
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [NIT] Show it also restores the account --> no change (plan records it)
- [NIT] the room count is per project --> no change
- [NIT] 0.8.60 note stamped shipped while pending --> no change: the build tool's rule

#### Iteration 4 (after the rebase and the #11002 note)
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] web/whats-new.json:12 - the store badges sit in #plus-chip, hidden unless Kosmos+ is connected (web/index.html, chip.hidden = !up) --> FIXED (4300991a09): "Once this computer is connected to Kosmos+, ..."
- [NIT] the remind note promised the exact minute; it waits for the time and for idle --> FIXED
- [NIT] "beside any posts agents pinned": a menu pin replaces an agent's status pin --> FIXED: "beside other posts agents pinned"
- [NIT] plan said the CLI note gives the five-pin limit; it did not --> FIXED: the note says up to five, one per kind

#### Iteration 5
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
**Converged** - no new actionable findings.
- [NIT] the Unpin Undo lasts about eight seconds --> no change: "can be undone" is true
- [NIT] an API-key Claude row has no Remove --> no change: the line names the first (signed-in) account
- [NIT] "Settings, Kosmos+ links" reads oddly --> no change: it names the place as the app does
- [NIT] prod and Play reads cannot be re-checked from the branch --> no change: recorded on #11086 with the control

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 2 | WARNING | web/whats-new.json:6 | BRANCH | Pin line implied five pins from the menu | FIXED | 7c567aea10 (pre-rebase) |
| 2 | 4 | WARNING | web/whats-new.json:12 | BRANCH | Phone-apps line true only once Kosmos+ is connected | FIXED | 4300991a09 |

### NITs (non-blocking, across all iterations)
- Sixteen, listed per iteration above; seven fixed.

### Strengths (across all iterations)
- Every cited PR is merged after the 0.8.60 freeze and in HEAD, checked by ancestry (iterations 2, 4)
- The 0.8.60 promote is recorded by the build tool from what prod serves, with per-platform shipped stamps (iterations 2 to 5)
- Claims were checked against the code a person sees, including when it is hidden (iterations 4, 5)
- iPhone-only changes, #11021 included, are kept out of the pool and listed apart (all iterations)
- whats-new-check passes, mac 4 and windows 4; no em dashes; no outside names (all iterations)
