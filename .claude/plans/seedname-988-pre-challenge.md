---
pre_challenge: true
method: challenge-loop
branch: seedname-988
diff_hash: f7cec2aee4e0a31cb6fb0b403601ba105aba9bb11c7c04adeedf86f36fe4e1c7
validation: passed
subdir_audit: passed
timestamp: 2026-12-11T08:01:45Z
iterations: 4
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 4
**Converged:** Yes
**Total findings:** 21 (0 BLOCKERs, 7 WARNINGs, 0 CONVENTIONs, 14 NITs)
**Fixed:** 6 | **Deferred:** 1 | **Asked (awaiting user):** 0

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 5 NITs
**Self-generated:** 0 of the above
- [WARNING] tools/plus-signin-fresh.js:269 — a leftover registration of a seed's one name made every later build of that seed a FAIL that refuses the promote --> FIXED (1f05e3c431): setup (exit 2, nothing recorded) for "already in use by a computer on this account" on a throwaway name; owned-address control stays FAIL
- [WARNING] tools/plus-signin-auto.sh:27 — --seeds-only reads this computer's ledger --> FIXED (1f05e3c431): usage says run it on the gate's computer
- [NIT] plus-signin-auto.sh:96 — "seed for this run" printed in --seeds-only --> FIXED
- [NIT] plus-signin-auto.sh:92 — no counts on the all-used-up path --> FIXED
- [NIT] plus-signin-auto-9018.test.js — used-up test asserted only the board log --> FIXED
- [NIT] plus-seed-ledger.js:64 — status duplicated pick's counting --> FIXED (shared usesOf)
- [NIT] plus-signin-auto.sh:59 — --seeds-only ignores run flags (left)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above (the cited line is code; the finding was a missing guard, not a wrong claim)
- [WARNING] tools/plus-signin-fresh.js:280 — the setup answer depends on this run's forget passing, unstated and unguarded --> FIXED (96d52f6283): test arm with a kept forget expects FAIL; mutant dropping the condition goes red
- [NIT] two ledger reads in --seeds-only (left); run flags ignored (left); unused build argument (left)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 1 of the above (the comment's "busiest week" count, written in this branch)
- [WARNING] tools/plus-signin-fresh.js:328 — match read only "a computer"; the coordinator has said "a Mac" (kosmos#4645) --> FIXED (e06e00cea3): both wordings, test arm, mutant red
- [WARNING] plan — merge conditions only in the plan --> FIXED: the PR is opened as a draft naming both conditions
- [WARNING] tools/plus-signin-auto.sh:94 — --seeds-only cannot see a still-held name --> FIXED: stated in the usage with what the run then does
- [NIT] fresh.js:165 — "busiest week" claim --> FIXED: now says what was measured
- [NIT] plan — TIGHT reasoning --> FIXED: the plan corrects it
- [NIT] explainStranded comment (left); unused build argument (left)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] tools/plus-signin-fresh.js:280 — confirm the wording against the real coordinator --> DEFERRED: verified at kosmos-relay origin/main signin.rs:1235 and :3014 and crates/tunnel/src/words.rs REFUSED_PREFIX; not pinnable from this repo
- [NIT] && chain vs if; usage block order; two ledger reads; unused argument (all left)
**Converged** — no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | tools/plus-signin-fresh.js:269 | BRANCH | leftover name makes every later build FAIL | FIXED | 1f05e3c431 |
| 2 | 1 | WARNING | tools/plus-signin-auto.sh:27 | BRANCH | --seeds-only is per machine | FIXED | 1f05e3c431 |
| 3 | 2 | WARNING | tools/plus-signin-fresh.js:280 | BRANCH | setup answer needs a clean forget | FIXED | 96d52f6283 |
| 4 | 3 | WARNING | tools/plus-signin-fresh.js:328 | BRANCH | "a Mac" wording not matched | FIXED | e06e00cea3 |
| 5 | 3 | WARNING | .claude/plans/seedname-988.md:3 | BRANCH | merge conditions only in the plan | FIXED | PR opened as draft |
| 6 | 3 | WARNING | tools/plus-signin-auto.sh:94 | BRANCH | --seeds-only cannot see a held name | FIXED | e06e00cea3 |
| 7 | 4 | WARNING | tools/plus-signin-fresh.js:280 | BRANCH | wording not checked against the coordinator | DEFERRED | verified in kosmos-relay |

### Outstanding questions (ASKED, still unresolved when the run ended)
- none

### NITs (non-blocking, across all iterations)
- --seeds-only ignores --pointer and the other run flags (iterations 1, 2)
- --seeds-only reads the ledger twice (iterations 2, 4)
- throwawayName keeps an unused build argument (iterations 2, 3, 4)
- a comment on explainStranded's rewrite (iteration 3)
- an && chain where an if reads better; the usage block's place (iteration 4)

### Strengths (across all iterations)
- One name per seed makes the ledger's per-seed count exactly Let's Encrypt's per-name limit
- --seeds-only is tested to start no board, read no mailbox, download nothing, and change no ledger or record
- Each new branch has a control that can fail, and each fix was proven by a mutant going red
- No stale reference to the old kseed-<sha8>-<seed6> format outside historical plans
