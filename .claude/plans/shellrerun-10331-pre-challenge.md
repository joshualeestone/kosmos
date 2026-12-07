---
pre_challenge: true
method: challenge-loop
branch: shellrerun-10331
diff_hash: 1e7f3459c9f0af8463d7f921177b2edd614d90d5536e500ebed51b78436792da
validation: local only (tools/test-cut-rerun-guard.sh and tools/test-leak-gates-9708.sh, both exit 0 on d1e665fa53, with tools/test-launchagent-leak-guard-3011.sh and tools/test-mktemp-template-4298.sh, rebased on main bb80bfb0f2); no cut and no suite was run; the full suite runs on the PR's CI
subdir_audit: not run (no CLAUDE.md in the diff)
timestamp: 2026-12-07T10:57:53Z
iterations: 7
converged: true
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

#### Iteration 3

Opus, blind. Ship: yes. [WARNING] armed is not looked: the #3011 check returns 0 without looking when its baseline is gone or its second mktemp fails, and #4273 skips launchd with an empty label snapshot; a leaking shell-only run still wrote a clean record. FIXED 60fbc16138: the lib says UNCHECKED on stderr (still 0), run-tests.sh remembers it, the record needs armed and looked. Seven arms; five mutations on copies, each red on its own arm. [WARNING] the grep pins are redundant: kept, they cost nothing.

#### Iteration 4

Sonnet, blind. Ship: yes. [WARNING] a #3011 folder that cannot be listed gives two empty snapshots; [WARNING] a label snapshot gone by the end skips launchd silently. FIXED e74d6ad791: both seen from run-tests.sh, two arms, each red on a copy without its line. [NIT] guards' own tools failing quietly: named beside the condition as not seen.

#### Iteration 5

Opus, blind. Ship: yes, no blocker. [WARNING] the one 2 h set of claim renewals holds the node file reruns and both shell attempts; under load they can outlast it. NOT FIXED: the verdict runs in a subshell (release.sh line 1371), so a renewer restarted there could not be stopped; said in the lib header, the plan and on the card. [NIT] fork failure under a full process table: added to the not-seen comment. Not converged: round 5 produced comment changes and one open warning.

#### Iteration 6

Opus, blind, whole branch, asked "is it safe to merge". Ship: yes. [WARNING] a red first run, then a second run that does not start, printed "no shell test ran in this cut" and pointed at KOSMOS_SUITE_RERUN_MAX=2; exit status and route were right, the words were wrong. FIXED locally at 04:56 and held until the promote, on the PM's 04:52 word: that branch is for a first run only. One arm, red on a copy without the fix on that arm alone. Strengths: no second run after a leak, never more than 2 attempts, no stale record, route names, the 18 baseline lines match. Not converged: this round changed code (one condition and wording).

#### Iteration 7

Sonnet, blind, on round 6's fix alone. Ship: yes, no blocker, no warning. Walked eight cases by hand: only the words of one case changed; exit status, number of runs and route are as before in all. [NIT] the new arm did not pin its route: added (test only, one assertion, shell_part_red), rerun green, not re-reviewed. Converged, with one limit open and stated: two shell attempts can outlast one set of claim renewals.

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
