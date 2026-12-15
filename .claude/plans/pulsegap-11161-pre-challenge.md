---
pre_challenge: true
method: challenge-loop
branch: pulsegap-11161
diff_hash: b34e86e445448c0be174efb4c63422dd36fc1c738f5a33636b78c49149f4d54f
validation: passed
subdir_audit: passed
timestamp: 2026-12-15T10:08:26Z
iterations: 3
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 3
**Converged:** Yes
**Total findings:** 17 (0 BLOCKERs, 5 WARNINGs, 0 CONVENTIONs, 12 NITs)
**Fixed:** 3 WARNINGs | **Deferred:** 2 WARNINGs | **Asked (awaiting user):** 0

The full validation ran once, on the final code commit bda71f43e5, and passed. It was queued behind other jobs on the Mac, so the reviews ran before it, and each iteration's fix was checked with the changed browser check itself at several speeds, not with the full suite.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
- [WARNING] docs/browser-checks/render-working-pulse-3956.js:121 — The made-up snap shrinks with real time, so a stall could fail the control on an unbroken page --> FIXED (commit 223e34fc43)
- [WARNING] docs/browser-checks/render-working-pulse-3956.js:240 — PULSE_DELAYS never slowed the control --> FIXED (commit 223e34fc43)
- [NIT] docs/browser-checks/render-working-pulse-3956.js:88 — An unexplained WebKit difference of 1.50 (explained and removed in 223e34fc43: WebKit's opacity moves on between two reads in one step)
- [NIT] docs/browser-checks/render-working-pulse-3956.js:241 — A red did not say whether the jump was made (its own line since 223e34fc43)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** the fixed finding is on code iteration 1's fix wrote
- [WARNING] docs/browser-checks/render-working-pulse-3956.js:112 — The control waited for a fixed greenness of 5 --> FIXED (commit bda71f43e5): 0.8 of the swing measured in the same run
- [WARNING] docs/browser-checks/render-working-pulse-3956.js:141 — A fault that moves the card and its copy alike passes --> DEFERRED: the arm is about a rebuilt card parting from the others; a pulse that does not move fails the swing test earlier in the check. The limit is stated in the plan
- [WARNING] docs/browser-checks/render-working-pulse-3956.js:99 — The control proves the instrument sees a jump, not that a missing pin is caught --> DEFERRED: the rebuild arm is what catches a missing pin. With the pin switched off it failed in both browsers, measured again on the final code

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 7 NITs
**Self-generated:** not classified, NITs only
**Converged** — no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | render-working-pulse-3956.js:121 | BRANCH | Control depends on real time | FIXED | 223e34fc43 |
| 2 | 1 | WARNING | render-working-pulse-3956.js:240 | BRANCH | Control never slowed | FIXED | 223e34fc43 |
| 3 | 2 | WARNING | render-working-pulse-3956.js:112 | SELF | Fixed greenness of 5 | FIXED | bda71f43e5 |
| 4 | 2 | WARNING | render-working-pulse-3956.js:141 | BRANCH | Common fault not seen | DEFERRED | Stated limit; swing test covers a still pulse |
| 5 | 2 | WARNING | render-working-pulse-3956.js:99 | BRANCH | Control is not the real regression | DEFERRED | Rebuild arm fails with the pin off |

### NITs (non-blocking, open)
- [NIT] "a stall cannot shrink it" is too strong for WebKit inside one step (iteration 3)
- [NIT] If the copy never gets green enough, the jump is made anyway and the red does not say why (iteration 3)
- [NIT] The control's card lookup is not null-checked (iteration 3)
- [NIT] The green target is a swing compared with an absolute reading; equal only while the light surface reads 0 (iteration 3)
- [NIT] The control accepts 390 ms where the text says 400 (iteration 3)
- [NIT] The README row keeps the old wording and adds the new at its end (iteration 3)
- [NIT] A page that restarts every pulse together on each rebuild would not be seen (iteration 3)
- [NIT] The copy keeps the card's ids and data attributes while it is on the page (iteration 2)
- [NIT] With no frames read, the message would print -1.00 (iteration 2)
- [NIT] The plan mentions its own review history (iteration 2)

### Strengths (across all iterations)
- Judging the card against a never-rebuilt copy removes the dependence on frame gaps without raising the limit
- The control and preconditions can each fail, and a red now names the gap
