---
pre_challenge: true
method: challenge-loop
branch: limitfooter-5036
diff_hash: a9ad84afb3533e49fbc58f96974398b3bab75019240f3f8b7b0e555b01803f70
validation: passed (yarn test:pre-pr on dab766d7a5 at 17:42 CST: 155 test files and the gates, rc=0; the first run on 2a3c9676dc was red only on the #9104 tmpscope guard for the new test file, fixed in dab766d7a5. Also 84 limit-related test files, 2178 tests, 0 fail, on 9003174). Perturbations each turned their tests red.
subdir_audit: passed
timestamp: 2026-12-09T23:59:35Z
iterations: 4
converged: true
---

## [CHALLENGE-LOOP] Summary

kosmos#5036: Claude Code's auto-continue row now sits where #5029's gate wanted a ✻ turn footer, so a capped agent read
idle unless the bottom notice carried "/usage-credits" (a team or credits account's does not). Staged with the real
Claude Code 2.1.341 binary against a fake API; the fix also reads the four real 11-30 fleet captures as rate_limited.
Four blind rounds alternating Opus and Sonnet; the last found no BLOCKER and no WARNING. Details per round are in
.claude/plans/limitfooter-5036.md.

### Final Ledger

#### Iteration 1 (Opus)
- [BLOCKER] limitreported-8877 red: its screen now reads rate_limited and the #8877 rescue looked only at blocked --> FIXED (limitReported on the rate_limited return; stoppedAtLimit accepts rate_limited)
- [WARNING] ⏺ prose could forge the footer --> FIXED (AUTO_CONTINUE_ROW matched to its end)
- [WARNING] a resumed auto-continue limit read rate_limited while working --> FIXED (a finished-turn footer or live spinner below ends it)
- [NIT] noteLimitRows same-clock redraw --> DOCUMENTED
#### Iteration 2 (Sonnet)
- [NIT] "Waiting for background agents" ended a limit --> FIXED
- [NIT] row wrap on a narrow pane --> NOT APPLICABLE (capture uses -J)
#### Iteration 3 (Opus)
- [WARNING] ● dot off macOS --> FIXED
- [NIT] false /usage-credits comment; 6:02 vs 6:04; reset width 30 --> FIXED
- [NIT] real captures as fixtures --> DECLINED (another agent's screens; reviewer ran them, all pass)
#### Iteration 4 (Sonnet)
- no BLOCKER, no WARNING; three NITs are the named limitations
