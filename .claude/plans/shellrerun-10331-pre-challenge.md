---
pre_challenge: true
method: challenge-loop
branch: shellrerun-10331
diff_hash: dd9aa1a51da2a85f3383616e87c29c5b5802f0688586ae77372c903b5c2412ff
validation: local only (tools/test-cut-rerun-guard.sh and tools/test-leak-gates-9708.sh, both exit 0 on 4407dea9d7, rebased on main bb80bfb0f2); no cut and no suite was run; the full suite runs on the PR's CI
subdir_audit: not run (no CLAUDE.md in the diff)
timestamp: 2026-12-07T10:28:00Z
iterations: 2
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 2
**Converged:** No. Round 2 found one WARNING, fixed in 4407dea9d7 with its own arms, and that fix has not had a round of its own. Stopped there because pushes close at 05:15 for the 0.8.51 promote (the PM's rule tonight), not because a round came back empty. No BLOCKER was raised in either round.
**Total actionable findings:** 0 BLOCKERs, 4 WARNINGs
**Fixed:** 4 WARNINGs | **Named as residuals:** 1 NIT | **Asked:** 0

Round 1 ran before the rebase onto bb80bfb0f2 (old head 3fcb380a69); round 2 ran on the rebased head 134fde0ee9. One reviewer at a time.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, NITs
**Self-generated:** 1 (18 checks in tools/test-cut-rerun-guard.sh piped into a reader that stops early, under pipefail; rewritten, and their lines removed from the pipefail baseline)
- [WARNING] tools/lib/cut-rerun-guard.sh kosmos_shell_part_rerun_verdict - raising the default to two runs also retried a shell part that never started, which can be a whole queue wait each time --> FIXED (01daea5544): that retry is opt-in again, with KOSMOS_SUITE_RERUN_MAX=2
- [WARNING] tools/lib/cut-rerun-guard.sh kosmos_isolation_rerun_route - the new route name was given to a green that followed a run that never started --> FIXED (01daea5544): only a red with clean leak guards, then green
- [WARNING] tools/lib/cut-rerun-guard.sh - a budget that cannot be read told the cutter "once" --> FIXED (01daea5544)
- [STRENGTH] the reviewer could build no sequence in which a first run that leaked gets a second run, and none that hangs

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 1 NIT
**Self-generated:** 1 (the header of the function still said a guard that could not be armed reds nothing; corrected with the fix)
- [WARNING] tools/run-tests.sh:1407 - a shell-only run wrote "checked" even when a leak guard could not be armed (no snapshot file, or no per-run temp root), so a run that leaked could read as clean and get its second run --> FIXED (4407dea9d7): in a shell-only run the record is written only when both guards were armed; with a node report the #9708 meaning is unchanged; two arms and a control, the two red on a copy without the condition
- [NIT] tools/test-cut-rerun-guard.sh - the run-tests.sh condition is pinned by a search of its source text, which would still pass if the line were dead; the behaviour is covered through the lifted block in tools/test-leak-gates-9708.sh --> RESIDUAL, named here
- [STRENGTH] stale or foreign records: each attempt has its own path, removed before the run, at the runner's start and after every read
- [STRENGTH] at most 2 attempts; a green on attempt 2 still needs exit 0 and the shell-shard proof line; a leak in the second run turns the exit red

### Final Ledger

| finding | round | severity | status |
|---|---|---|---|
| a run that never started was retried by default | 1 | WARNING | fixed 01daea5544 |
| route name on the wrong path | 1 | WARNING | fixed 01daea5544 |
| unreadable budget said "once" | 1 | WARNING | fixed 01daea5544 |
| "checked" from a run whose guards were not armed | 2 | WARNING | fixed 4407dea9d7, not re-reviewed |
| condition pinned by source text | 2 | NIT | residual |

### Outstanding questions

None for a person.

### Not measured

A real shell-only run writing the record, and a real cut taking this path. If the record were not written in a real run, every red would read as "cannot be ruled out" and stop the cut as today: the safe direction, but the change would then do nothing.
