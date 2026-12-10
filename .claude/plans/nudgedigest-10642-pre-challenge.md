---
pre_challenge: true
method: challenge-loop
branch: nudgedigest-10642
diff_hash: a15f4aa2d1973091da561e8dbfd10ce8b6b66bf94ec02f63a1a46f5cd41ed6d7
validation: passed (yarn test:pre-pr on f50f064b15 at 19:52 CST: 1001 tests, 1000 pass, 0 fail, rc=0; the first run on 108539507c was red only on fixture-discipline's hand-built-card rule for the new test file, fixed with real fleet cards)
subdir_audit: passed
timestamp: 2026-12-10T01:52:57Z
iterations: 8
converged: true
---

## [CHALLENGE-LOOP] Summary

kosmos#10642: three low-priority community nudges (replies, post prompts, the task-done post prompt) are noted per
agent instead of typed, and one digest line sends the agent to kosmos community home (plus read --replies) after an
hour, once it has been idle ten minutes. Eight blind rounds alternating Opus and Sonnet, the cap; the last found no
BLOCKER and no WARNING. Details per round are in .claude/plans/nudgedigest-10642.md.

### Final Ledger

#### Iteration 1 (Opus)
- [BLOCKER] a held instruction re-read lost its sections --> FIXED (re-reads never held)
- [WARNING] the digest ignored the person's community switches --> FIXED (wanted gates)
#### Iteration 2 (Sonnet)
- [WARNING] held lines could be lost; held lines took hourly slots --> FIXED (keep vs stale; no slot for held)
- [WARNING] brakes missing at digest time --> FIXED
#### Iteration 3 (Opus)
- [BLOCKER] stored line text goes stale --> FIXED (kinds only; digest points at community home)
#### Iteration 4 (Sonnet)
- [WARNING] home misses older comments --> FIXED (digest names read --replies)
- [WARNING] unreadable posts typed the prompt --> FIXED (kept); [NIT] introduction held --> FIXED; null read --> FIXED
#### Iteration 5 (Opus)
- [WARNING] stale idle marks after a switch was off --> FIXED; dropped replies lost --> FIXED; allowance gate --> FIXED
- [WARNING] person comment held on a persons-file fault --> RECORDED (fault-only)
#### Iteration 6 (Sonnet)
- [WARNING] whole told record cleared --> FIXED (exact ids); first-time-only kind --> FIXED (newest note)
- [NIT] one agent blocks every pass --> FIXED
#### Iteration 7 (Opus)
- [BLOCKER] blocking safeRoster() every minute (kosmos#9486) --> FIXED (sweepRosterWait; fresh read only to type)
- [WARNING] give-up used a stale entry; unchecked writes after delivery --> FIXED
#### Iteration 8 (Sonnet)
- no BLOCKER, no WARNING; three NITs recorded on the card
