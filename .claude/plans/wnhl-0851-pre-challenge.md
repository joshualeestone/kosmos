---
pre_challenge: true
method: challenge-loop
branch: wnhl-0851
diff_hash: e3fc4449cd1386a6156a2e643b2966d824abbb9955af3f45e53d61f555f66024
validation: passed
subdir_audit: passed
timestamp: 2026-12-06T20:27:12Z
iterations: 3
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 3
**Converged:** Yes (iteration 3 returned no BLOCKER, WARNING or CONVENTION)
**Total findings:** 3 actionable (0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs), plus NITs
**Fixed:** 2 | **Deferred:** 1 | **Asked (awaiting user):** 0

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
- [WARNING] release/whats-new-pool.json (Gemini item) - "and where to choose a different one" is not true on Windows (web/index.html draws no such button when agyOnWindows()), and the item shows on both platforms --> FIXED (commit 41b5ca9): the clause is gone
- [NIT] release/whats-new-pool.json (update item) - the hour's wait was described as if wholly new --> FIXED (commit 41b5ca9)
- [NIT] release/whats-new-pool.json (window item) - the 24-hour change is not in web/ or engine/; it is the relay tunnel (kosmos#10200), and the public 0.8.50 note states it

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
- [WARNING] release/whats-new-pool.json (window item) - nothing in this repository backs the 24-hour claim (reasoned; the reviewer could not fetch the notes) --> DEFERRED: measured afterwards, the public 0.8.50 note at installkosmos.com/versions says it word for word, and the change is kosmos-relay peerrenew-10200
- [WARNING] release/whats-new-pool.json (update item) - "the update screen says so" has no positive message in the page (reasoned) --> FIXED (commit 1d75311): the line now says what the 0.8.47 note's second half says, a good update is no longer shown as failed
- [NIT] the Gemini row falls back to "Google subscription" when no address can be read
- [NIT] the plan's "stamped 0 notes" writes nothing to the pool; a stamp of nothing is correct

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
**Converged** - no new actionable findings.
- [NIT] release/whats-new-pool.json (update item) - "not seconds" was the Mac's old behaviour only --> FIXED after convergence (commit e5fdf2a), then validated again
- [NIT] "The Gemini row" is a layout word
- [NIT] `notes 0.8.51` files the five under 0.8.51 though they shipped earlier; that is what `since` means, and the plan rejected the alternative
- [NIT] two commits have a blank line between Browser-check and Co-Authored-By; the gate greps the message body and passes (the last commit has none)

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | release/whats-new-pool.json Gemini item | BRANCH | untrue on Windows | FIXED | 41b5ca9 |
| 2 | 2 | WARNING | release/whats-new-pool.json window item | BRANCH | 24-hour claim not in this repository | DEFERRED | public 0.8.50 note, measured |
| 3 | 2 | WARNING | release/whats-new-pool.json update item | BRANCH | no positive message in the page | FIXED | 1d75311 |

### Outstanding questions (ASKED, still unresolved when the run ended)
None.

### NITs (non-blocking, across all iterations)
- [NIT] the Gemini row shows "Google subscription" when no address can be read (iteration 2)
- [NIT] "The Gemini row" is a layout word (iteration 3)
- [NIT] agents are told these five changed in 0.8.51 (iteration 3)

### Strengths (across all iterations)
- [STRENGTH] Three reviewers each rebuilt the list from a copy of the pool with `build 0.8.51 --offline`: byte-identical to web/whats-new.json, pool copy unchanged.
- [STRENGTH] `whats-new-check.js 0.8.51` passes for mac and for windows (5 and 5); the control, 0.8.52, refuses with rc 3.
- [STRENGTH] `prod-check` on this pool is rc 0 (prod and Windows prod serve 0.8.50); main's pool, the control, is rc 3.
- [STRENGTH] The only pool changes besides the five items are lastProd and lastProdWin; no existing item changed.
- [STRENGTH] Every line was matched against the public release notes for 0.8.47 to 0.8.50 and, where the feature is in web/ or engine/, against the code on both platforms.
- [STRENGTH] Validation on the final rebased tree: yarn test:pre-pr rc 0; subdir audit rc 0.
