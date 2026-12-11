---
pre_challenge: true
method: challenge-loop
branch: flakes-10736
diff_hash: d2576ba6502685c8b0a0dce74e0f3aa4028143bb53ade34290570710af9633e2
validation: engine/connect.test.js 117 tests, 116 pass, 0 fail, 1 skipped (as on main); the 727 item 4 group 8/8
subdir_audit: engine/connect.test.js only (test file); no product code changed
timestamp: 2026-12-11T05:47:39Z
iterations: 1
converged: true
---

# Review of flakes-10736 (kosmos#10737; #10736 closed as already fixed)

## Iteration 1 (Sonnet, blind): 0 BLOCKERs, 0 WARNINGs
- Checked: a clock restarted at the transition still times out at every budget (expiry at 1.6B, window ends at 1.3B).
- Checked: the until() change leaves cadence and deadline as they were; the describer is optional.
- Checked: cleanup between tries matches the .part test's reset; driverTest's t.after covers the next test.
- [NIT] a retry could hide an engine that expires early. FIXED: a miss counts only after the whole budget has passed.
- [NIT] the final window is not retried. KEPT on purpose: it is the discriminating wait.
- [NIT] driverSetup() inside the retry would be more uniform. KEPT: nothing it resets is changed by this test.

## Controls (each restored, compared with cmp)
- A 900 ms stall at the first budget only: retried, passes at 4000 ms.
- The engine's clock restarting at the transition: red at the first budget (last seen: awaiting-code).
- A stall at every budget: red, naming each budget.
- The engine expiring at half the budget, past the miss branch: red ("expired before its budget").
- The original CI shape (2100 ms hold, old test): red after the 3 s awaiting-code wait, phase stuck.

## Worst case added runtime
About 14 s plus cancels if every window is missed; the normal path is unchanged at about 2 s.

## Final ledger
- [NIT] early expiry hidden by a retry --> FIXED (c033a67258)
- [NIT] final window not retried --> KEPT (discriminating wait)
- [NIT] driverSetup() in the retry --> KEPT
