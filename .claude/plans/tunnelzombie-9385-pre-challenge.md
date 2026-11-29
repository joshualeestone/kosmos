---
pre_challenge: true
method: challenge-loop
branch: tunnelzombie-9385
diff_hash: 93af5a9b8b69bdd539d57fed9ff94b3ae846873065f332445d945c2951937686
validation: passed
subdir_audit: passed
timestamp: 2026-11-29T18:20:30Z
iterations: 5
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 5
**Converged:** Yes. Round 4 returned no BLOCKER, WARNING or CONVENTION. A fix forced by the full validation came after that (a shell guard refused a bare `sleep 300 &` control), so round 5 reviewed again and also returned NITs only.
**Validation:** full local suite PASSED on head e0b6fae08d (node: 32169 tests, 0 failing; shell shards green; validation-log hash 93af5a9b8b69, the hash above). Run 1 was red on the shell guard (fixed). Run 2 was red on one test in a file this branch does not touch (tools.site-deploy-kick-6266; it passes 22/22 alone, filed as kosmos#9406). Run 3 passed.
**Total findings (BLOCKER/WARNING/CONVENTION):** 0 BLOCKERs, 4 WARNINGs, 1 CONVENTION. **Fixed:** 5 | **Deferred:** 0 | **Asked:** 0

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0
- [WARNING] tools/test-tunnel-handshake-gate.sh — the zombie stand-in (sleep 30) could exit before its rows end under load --> FIXED (300 s, killed, cleared, covered by the EXIT trap) 092ef876c5
- [NIT] tools/tunnel-handshake-gate.sh — the scan's block comment predated the zombie skip and the re-read (taken)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0
- [WARNING] tools/test-tunnel-handshake-gate.sh — the first scan's zombie skip had no row (a revert to bare kill -0 stayed green) --> FIXED (a pair for the first scan; mutant now red) 0069318fed
- [NIT] tools/tunnel-handshake-gate.sh — `sleep 0.1` on a sleep without fractions (taken: falls back to sleep 1)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 1 CONVENTION, 3 NITs
**Self-generated:** 1 (the plan's change summary went stale)
- [WARNING] tools/tunnel-handshake-gate.sh — the card's own race (alive at the first look, a zombie by the read) had no row --> FIXED (stat S once then Z; it pins the post-loop continue; mutant red) 42c1e91db6
- [WARNING] tools/test-tunnel-handshake-gate.sh — the post-loop continue was unguarded --> FIXED (same row) 42c1e91db6
- [CONVENTION] .claude/plans/tunnelzombie-9385.md — change summary disagreed with the row count --> FIXED 42c1e91db6

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs
**Converged.**

#### Iteration 5 (after the validation-forced fix e0b6fae08d)
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 4 NITs
**Converged.**

### Mutants run (each red unless noted)
main's gate (4 red), no zombie skip in the second scan (1), no zombie skip in the first scan (1), no re-read (1), never count an unreadable pid (3), no post-loop continue (1). No in-loop early break: stays green by design (it only ends the re-reads early).

### Outstanding questions (ASKED)
- none

### NITs (not taken)
- `*Z*` would read Linux procps `Zl` as gone; the gate is macOS-only (said in the comment).
- "pid" before a list of pids, and nested parentheses in the refusal (cosmetic; the matched text is unchanged).
- the Stale3 stand-in is the 30 s `standin`; its rows take about 2 s.

### Strengths
- Every skip is fail-closed: a stat ps cannot read is not Z, and a pid still unreadable after three reads counts.
- The refusal names each pid's reason, so the next red says which path held the gate.
