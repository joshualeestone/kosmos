---
pre_challenge: true
method: challenge-loop
branch: manifestretry-8738
diff_hash: 3bd23f6079f818ab672a656c3bd891274eb3d740ce019c3f82acb4c31f676303
validation: passed (yarn test:pre-pr on 02ebf67983 at 16:06 CST: 65 guards, 87 test files, 1137 tests, 0 failures; the code is unchanged since, only the plan). Perturbations each turned their tests red (sender save, snapshot resend, receiving, 412, give-up restart, sweep, lost answer, 5xx, spacing, MAX_SOFT, unreadable file, retryAt cap, resend-only skip).
subdir_audit: passed
timestamp: 2026-12-09T22:20:58Z
iterations: 8
converged: true
---

## [CHALLENGE-LOOP] Summary

kosmos#8738: the leaving computer keeps a hand-over manifest whose upload was lost after its grant and sends the same
bytes again. It needs kosmos-relay regrant-8738 served first (the coordinator re-grants in `receiving`). Eight blind
rounds alternating Opus and Sonnet (Splinter's cap); the last found no BLOCKER and no WARNING. Every finding is in
.claude/plans/manifestretry-8738.md under "Review N".

### Final Ledger

#### Iteration 1 (Opus)
- [BLOCKER] the successor's first read moves packed to receiving, and the re-grant was packed-only --> FIXED (relay regrant-8738; the sender sends in receiving, first at the next tick)
- [WARNING] a resend after a PUT that did land got 412 --> FIXED, httpStatus, 412 is landed
- [WARNING] otherBucket returned a resend with no bucket --> FIXED
- [WARNING] the manifest was read every tick --> FIXED
#### Iteration 2 (Sonnet)
- [WARNING] three sends could fall past the receiver's hour --> FIXED
- [NIT] a restart sent at once --> FIXED
#### Iteration 3 (Opus)
- [WARNING] no sweep with no company --> FIXED
- [WARNING] a lost grant answer was not kept --> FIXED
#### Iteration 4 (Sonnet)
- [WARNING] a lost answer skipped the retryLater wait and ceiling --> FIXED
- [WARNING] a manifest kept from an earlier try could be sent after a later grant --> FIXED
#### Iteration 5 (Opus)
- [WARNING] network failures counted toward MAX_RESEND --> FIXED, MAX_SOFT for retryLater
- [WARNING] a gateway 5xx after the grant was not kept --> FIXED
- [WARNING] the no-company sweep ran while merely unreadable --> FIXED, week-old kept manifests only
#### Iteration 6 (Sonnet)
- [WARNING] an unreadable kept manifest was dropped silently --> FIXED, counted as a failed send
#### Iteration 7 (Opus)
- [WARNING] a 5xx keep waited RETRY_MS for its first send --> FIXED, within SOFT_RETRY_MS
- [NIT] a pack final stopped a kept manifest --> FIXED
#### Iteration 8 (Sonnet)
- No issues found at BLOCKER or WARNING.
- [NIT] generic give-up sentence on a final code --> LEFT
- [NIT] the 192 MiB read blocks the tick --> LEFT
