---
pre_challenge: true
method: challenge-loop
branch: restartline-10843
diff_hash: ca68daad025d8ac3233e8ffb0589d8b1f12f58f07cc4884c4c1a02a92fc64410
validation: focused (one line of data removed: the 19 test files that read the pool, the notes or the restart line, and the real functions run on the real pool; the whole suite runs in CI)
subdir_audit: passed
timestamp: 2026-12-11T17:22:46Z
iterations: 1
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 1
**Converged:** Yes

#### Iteration 1 (sonnet, blind)
No blocker.
- [WARNING] .claude/plans/restartline-10843.md - the plan counted two older marked notes, there are three --> FIXED
- [NIT] it works only if merged before the 0.8.59 cut --> known, that is the order

It checked that the mark lives only in the pool, that the Mac, Linux and Windows builds each write their notes from it, that the board reads its notes on every request, and that nothing writes a mark back.

**Converged** - no new actionable findings.

### Verified
The real notesFor and lineFor on the real pool, with an agent running since before 0.8.57. On main the line shows on 0.8.58, on 0.8.59 after 0.8.58 and on 0.8.59 straight from 0.8.50. On this branch it shows in none of the three.
