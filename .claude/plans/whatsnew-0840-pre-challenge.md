---
pre_challenge: true
method: challenge-loop
branch: whatsnew-0840
diff_hash: 6926ec02302c9b880b21e57da62de5c58bbb223cb1bf03517e0fdfb83ce96c62
validation: focused (Splinter #9486, no whole suite before a PR): the seven What's New test files 86/86, whats-new-check 0.8.40 exit 0, prod-check exit 0 online; CI runs the rest
subdir_audit: not run (no CLAUDE.md in the diff)
timestamp: 2026-12-01T04:36:53Z
iterations: 2
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 2
**Converged:** Yes. Round 2 found no BLOCKER or SHOULD-FIX.
**Fixed:** two SHOULD-FIXes and two NITs. **Deferred:** one NIT. **Asked (awaiting user):** 0

**Departures from the skill:** reviewers were general-purpose subagents briefed blind, one at a time. The Self-generated line
was not measured. One commit in between held a pool the builder refused (a line naming the Mac with no tag); it was fixed
before any PR, and a reviewer started on it was stopped and replaced.

**After round 2, not reviewed by a blind agent:** one line added for #9499 once PR #9541 merged (read against its description),
rebased onto main 8f9ed3838a. whats-new-check (mac 4, windows 4), prod-check and the 86 What's New tests were run again.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
- [SHOULD-FIX] the zoom line is false for PDFs off the Mac --> FIXED: "where Kosmos draws one"
- [SHOULD-FIX] the kosmos find line overclaims --> FIXED: files on this board, by name, where you may look
- [NIT] project show: only stale summaries --> FIXED
- [NIT] --corrected: inside the edit window, marks the post --> FIXED
- [NIT] #9504 is not proven to be what was seen --> DEFERRED: the line says what the fix does

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 SHOULD-FIX, 1 NIT
- [NIT] prod-check was not run by the reviewer --> no change: run online here, exit 0
