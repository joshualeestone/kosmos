---
pre_challenge: true
method: challenge-loop
branch: macaway-9605
diff_hash: b988d6c625d8c6062ee427e2fa3b9c5dfc205fef9b5d253a2729a42520ae2618
validation: focused
subdir_audit: passed
timestamp: 2026-12-01T19:36:29Z
iterations: 8
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8
**Converged:** Yes: round 8 (the last under Splinter's 8-round cap) found no BLOCKER and no WARNING; its nits are fixed or accepted below.
**Fixed:** every WARNING from rounds 1 to 7 (listed per round). Exact per-round counts of nits for rounds 1 to 7 were not kept; the fixes are named from each round's commit.

Validation is focused (Splinter 11-30, no whole-suite local run), on head b5377168d9 rebased onto main d2d49d001b (the 0.8.41 pin), at normal priority: 258 files that read install/kosmos or the report hook, plus the 4 server.away tests, the new tests and the tmpscope guard (3939 tests, 0 failed, 9 skipped); then yarn test:pre-pr (503 tests, 0 failed, 1 skipped). The head did not move during either run. Mutants: each guard removed once and a test failed (recorded per round in the commits).

### Per-Iteration Breakdown

#### Iteration 1
- [WARNING] install/kosmos-report-hook.sh - the retried summary claimed this prompt's message was among the unanswered --> FIXED (7eda86a2f2)
- [WARNING] tests - --wait-only and KOSMOS_AWAY_AGAIN, and the splice on the board's real hookJson, were unpinned --> FIXED (7eda86a2f2)

#### Iteration 2
- [WARNING] install/kosmos-report-hook.sh - the retry's cost against the 15 s entry cap, the spent-before-ask try, and concurrent prompts were unstated --> FIXED (7243b1df6f, two concurrent asks accepted, not locked)

#### Iteration 3
- [WARNING] server.js - a later as=hook ask reminded a wait reported after this session's started as if older --> FIXED (aa8b234d86; the Windows startup test is the control, the new test fails with the check removed)

#### Iteration 4
- [WARNING] install/kosmos-report-hook.sh - with no TMUX_PANE every session shared one mark --> FIXED (14b97154b9, marked only with a pane of its own; pinned)

#### Iteration 5
- [WARNING] install/kosmos - a 4xx was a miss for the person's own session --> FIXED (7b656429dd, revised in iteration 7)
- [WARNING] install/kosmos-report-hook.sh - the mark was dropped at /clear though the greeting was never seen --> FIXED (7b656429dd, kept across /clear and SessionEnd; a newer startup or a resume drops it)

#### Iteration 6
- [WARNING] plan / server.js - the no-pane case and the oldest-first history the loop relies on were unstated --> FIXED (ee550271a7)

#### Iteration 7
- [WARNING] install/kosmos - for an agent a 4xx can be a board just up that does not list its pane yet --> FIXED (e27e0c7428, a miss for an agent, an answer with no token; a late board tested as a miss with its control)

#### Iteration 8
No BLOCKER, no WARNING.
- [NIT] a damaged "08" try count stopped the hook (bash octal) --> FIXED (bfe3666313, base 10, measured on bash 3.2)
- [NIT] a CLI test title said the opposite of its body --> FIXED (bfe3666313)
- [NIT] a 2.4 s timing bound could flake on a slow runner --> FIXED (bfe3666313, board at 4 s, bound 3.5 s)
- [NIT] after a /clear a wait can be reminded twice --> ACCEPTED (plan)
- [NIT] the retry's "as of now" is exact for open work and the wait only --> ACCEPTED (it keeps #9601's sentence word for word)
- [NIT] any exit other than 3 counts as answered --> ACCEPTED (a crashed CLI ends the retry)

After the PR opened, CI's windows shard 3 read the new CLI test (every test skips on Windows) as a new red; it is listed in tools/windows-tests.js ALL_SKIP_OK with its own skip reason (engine/windows-tests-1777.test.js 30/30, tools.pwsh-cache-9024.test.js 11/11).
After the loop, test:pre-pr found the #3628 exit-code guard did not read a ternary check in one test; rewritten in the guard's form (95fac7302e).

### Strengths
- [STRENGTH] The switches are variables, not flags, so a CLI that predates them ignores them and keeps exiting 0.
- [STRENGTH] The try is counted before the ask, so a killed hook still spends it; at most 2 asks of 3 s each.
- [STRENGTH] Every keep/drop event for the mark is pinned in a table test whose arms can go red.

### Disclosures
- That the 1 s cap is ever reached on a Mac is reasoned, not measured: restarting the live board to measure a cold start was not done on purpose.
