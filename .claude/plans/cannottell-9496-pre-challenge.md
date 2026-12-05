---
pre_challenge: true
method: challenge-loop
branch: cannottell-9496
diff_hash: 56b7d0682fa3556262b05b83090ce70f33d298ce8d50607caa3ca83c8c4755dc
validation: passed
subdir_audit: passed
timestamp: 2026-12-05T12:23:49Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8 blind reviews, one at a time. Stopped at the 8-round cap.
**Converged:** No. Round 8 raised one MAJOR and two MINORs (all fixed after it; no ninth reviewer has read those fixes). No round raised a BLOCKER.
**Final validation:** validation helper PASSED on 8d19b10fad, the head rebased onto main 0a749fb6f0 (rc 0; 1111 tests in its last block, 0 fail), subdir audit rc 0. It also passed before the rebase, on 407aa9fe81.
**Controls on the round 8 fixes:** the server test fails with the old window test (1 where 4 is right) and with a reading that says every agent still runs (4 where 1 is right).
**Not verified:** a real Codex board on this build; a Windows board.
**Weakest premise:** that "not a Claude runner, and not on Windows" means "reports no turn ends". True of every bridge today.

### Per-Iteration Breakdown

#### Iteration 1
[MAJOR] the bash reader's private exit codes collided with node's own. FIXED (40 and 41).
[MINOR] wording and test gaps. FIXED.

#### Iteration 2
[MAJOR] a provider block read as "Cannot tell". FIXED, then replaced in round 3.

#### Iteration 3
[MAJOR] a healthy agent under a usage-limit stop read "a provider failure stopped it". FIXED: that reading removed.

#### Iteration 4
[MAJOR] a hung Claude agent with a cut history read "Cannot tell". FIXED: the rule inverted to an allowlist.

#### Iteration 5
[MAJOR] deciding by history shape fails for a Mac Codex agent past 64 KB, and an unreadable history read as none. FIXED: decided by the roster card's runner; engine/msgstatus.js back to main's.

#### Iteration 6
[MAJOR] a healthy Gemini or Grok agent still read "No answer". FIXED.
[MINOR] Windows runners do report turn ends. FIXED: read like Claude agents.

#### Iteration 7
[MAJOR] a failed turn Kosmos holds as a block read "Cannot tell". FIXED (waitStanding).
[MINOR] a window that died in the wait; a stale start mark; the Windows arm untested. FIXED.
[NIT] an unknown row with no words. FIXED.

#### Iteration 8
[MAJOR] a scrolled-back window was told "no longer a running agent". FIXED (isAgentSession).
[MINOR] a partial roster read ended an agent; the server's own reading untested. FIXED.
[NIT] two sentences. FIXED.
