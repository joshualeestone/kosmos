---
pre_challenge: true
method: challenge-loop
branch: tbjobs-10839
diff_hash: 85653bb6f15104b7d8600a90fc2233a9ea0d0298a71650140f2fb53662e2db38
validation: passed
subdir_audit: passed
timestamp: 2026-12-15T05:29:54Z
iterations: 21
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 16 review rounds, then 4 fresh blind readers (20 passes): one before the rebase, and one on the rebased diff, which Liu Kang asked for (m9777).
**Converged:** No. The 8-round cap was reached (Splinter's rule, relayed by Liu Kang m9716/m9734); this loop ran to 16, past it. Round 16 was the first with no new finding. Per the cap rule, a fresh blind reader (opus) then read the final diff, and its WARNING was fixed (96030c83e4, now 641f8c187e). The branch was then held for the Mac and Windows rule with Angel, agreed on #10839 (comments 7639241115 and 7639255147), and rebased onto current main. A second fresh blind reader (sonnet) read the rebased diff, and its WARNING was fixed (dc815e23c5).
**Reviewer models:** alternating opus (odd rounds) and sonnet (even rounds). The final readers were opus (before the rebase) and sonnet (after it).
**Finding counts:** rounds 1-10 are recorded below by the fixes made (their commits); exact per-round counts were not kept through a context handoff, so none are claimed. Rounds 11-16 and the final reader are itemised.
**Validation:** passed on this diff after the rebase (pre-pr: 568 tests, 567 pass, 0 fail, 1 skipped). Live run on dc815e23c5: 54 of 54 checks, including the 3 real-launchd checks. Before and after lists of the account's launchd jobs (Liu Kang m9779): all 10 com.kosmos jobs identical, the test label in neither list; the only difference is two com.apple.mdworker.shared jobs that exited on their own. Negative controls: the lib at 518092c57a fails 2 checks (the socket-reuse arm and arm 1b), the lib at 641f8c187e fails 1 (arm 1b).

### Per-Iteration Breakdown

The commit ids in iterations 1 to 16 and the first final reader are from before the rebase (tag backup/scorpion/tbjobs-10839-prerebase). `git range-diff` showed all 18 patches identical after the rebase.

#### Iteration 1
**Reviewer model:** opus
**Self-generated:** not measured
- Fixed (finding categories not kept for this round): owner start time not timezone-proof; a dead run's processes not stopped before its bootouts; gate header wrong; no order arms in the test --> FIXED (commit ee33a7a984)

#### Iteration 2
**Reviewer model:** sonnet
**Self-generated:** not measured
- Fixed (finding categories not kept for this round): plus-signin-fresh.js comment still said the board cannot arm launchd; header arm did not read all of tools/; sweep did not escalate to KILL; test seams unnamed --> FIXED (commit 3dbb4affcf)

#### Iteration 3
**Reviewer model:** opus
**Self-generated:** not measured
- Fixed (finding categories not kept for this round): test not wired into test:shell; off-Mac arm read all calls; gone-file rule too wide; gui domain not listed; sweep ran after the work folder existed; leftover folder not named --> FIXED (commit d3cc5d6b30)

#### Iteration 4
**Reviewer model:** sonnet
**Self-generated:** not measured
- Fixed (finding categories not kept for this round): a live run's job could be unloaded when only its file was gone; socket name not shape-checked; seam note missed TB_SWEEP_MATCH --> FIXED (commit c612243adf)

#### Iteration 5
**Reviewer model:** opus
**Self-generated:** not measured
- Fixed (finding categories not kept for this round): a dead run's folder with its job file gone was not fully stopped; tb_stop did not check the label is its own folder's hash; comments vs TMPDIR rule; test did not assert its arm count --> FIXED (commit ab3afe7ac0)

#### Iteration 6
**Reviewer model:** sonnet
**Self-generated:** not measured
- Fixed (finding categories not kept for this round): a killed run with no job loaded was never stopped; an empty domain read was silent --> FIXED (commit ef9062ecb7)

#### Iteration 7
**Reviewer model:** opus
**Self-generated:** not measured
- Fixed (finding categories not kept for this round): a kept folder read as a killed run; a record with no start time could read a live run as dead; other users' folders could be swept --> FIXED (commit 8ff9a36452)

#### Iteration 8
**Reviewer model:** sonnet
**Self-generated:** not measured
- Fixed (finding categories not kept for this round): no syntax checks in test:shell; tb.swept end-of-run assumption unwritten; fixture left a .bak --> FIXED (commit 2f05a2d670)

#### Iteration 9
**Reviewer model:** opus
**Self-generated:** not measured
- Fixed (finding categories not kept for this round): a kept or other user's folder not left on every sweep path; header arm had no positive control; ownerless gone-file exception unstated --> FIXED (commit c6a50e69d7)

#### Iteration 10
**Reviewer model:** sonnet
**Self-generated:** not measured
- Fixed (finding categories not kept for this round): tb_stop marked swept even when a job stayed loaded; no ps answer for a live pid read dead; duplicated list helpers --> FIXED (commit 5db2e5b2ee)

#### Iteration 11
**Reviewer model:** opus
**Self-generated:** not measured
- Findings (W = WARNING, N = NIT): W a dead run whose job would not unload was marked swept (never retried); W kill scope of a dead folder; N TMPDIR root read per job; N ownerless comment --> FIXED (commit 10dbc42c66)

#### Iteration 12
**Reviewer model:** sonnet
**Self-generated:** not measured
- Findings (W = WARNING, N = NIT): W bare labels (engine fallback) out of reach, unstated; W gone-file before owner record (judged unreachable, DEFERRED) --> FIXED (commit edebc9cca5)

#### Iteration 13
**Reviewer model:** opus
**Self-generated:** not measured
- Findings (W = WARNING, N = NIT): W owner record written in place (half-read race); W tb_stop missed its own hash's loaded jobs with no file; N sweep silent during long waits; N shared test TMPDIR (DEFERRED); N *.?????? width (DEFERRED: tb.owner also required) --> FIXED (commit b7d40430dc)

#### Iteration 14
**Reviewer model:** sonnet
**Self-generated:** not measured
- Findings (W = WARNING, N = NIT): W swept-marker write could fail a set -e caller; N start time one-second grain (stated in plan); N say/die contract (DEFERRED: documented) --> FIXED (commit 86f08ecdcb)

#### Iteration 15
**Reviewer model:** opus
**Self-generated:** not measured
- Findings (W = WARNING, N = NIT): W a dead folder marked swept before its own hash's loaded jobs were unloaded; N job with no path skipped silently; N labels with hyphens; N arm 1 helper untracked; N TMPDIR reach in header --> FIXED (commit 52768d135b)

#### Iteration 16
**Reviewer model:** sonnet
**New findings:** 0 (four findings, all duplicates of resolved or deferred ledger entries: kill scope = it11, tb.swept end-of-run = it8, *.?????? = it13, arm count deliberate)
**Self-generated:** 0

#### Final fresh reader (post-cap)
**Reviewer model:** opus
- [WARNING] tools/lib/throwaway-board.sh: a dead run's tmux socket name ends in its pid; a newer run reusing that pid has the same name and its server could be stopped --> FIXED (96030c83e4): left and said when the pid is alive, test arm added
- [NIT] tools/lib/throwaway-board.sh: swept-marker write printed an error before its redirect applied --> FIXED (96030c83e4)
- [NIT] tools/test-throwaway-board-launchd-10839.sh: header said every arm drives the fake launchctl --> FIXED (96030c83e4)
- [NIT] a kept gate board restarted by hand is swept by the next run --> DEFERRED: named in the plan's weakest part

### Deferred (with reasons)
- [WARNING] gone job file before the owner record exists (it12): unreachable, a live run's job files exist while its folder is new
- [NIT] test arms share one TMPDIR (it13): counts are fixed per arm today
- [NIT] *.?????? folder width (it13): a tb.owner record is also required
- [NIT] say/die defined by callers (it14): the lib header documents it

### Strengths (across iterations)
- [STRENGTH] only exact +launch-<8 hex> labels are touched, the hash re-derived as the engine does; real boards, named worlds and com.kosmos.board are never reached
- [STRENGTH] every unclear liveness case reads as alive; folders not this user's or marked swept are left
- [STRENGTH] fake launchctl with decoys and order probes, a positive control, an asserted arm count, and an opt-in live arm confined to one exact label

#### Second fresh reader (after the rebase, Liu Kang m9777)
**Reviewer model:** sonnet
- [WARNING] a stop that cannot read the job list still marked its folder swept, so a fileless loaded job would never be retried --> FIXED (dc815e23c5), new arm 1b, negative control red
- [WARNING] bare-labelled jobs are never unloaded --> KNOWN LIMIT, named in the plan and the PR: they cannot be told from a real agent's
- [WARNING] the gone-file rule for a folder with no owner record --> NOT AN ISSUE: a live board keeps its job file, so a job whose file is gone has no live board; this is the plan's recorded decision
- [NIT] case pattern depth, process match on command line, the seam variable, trap order --> deferred: each is covered by a later check or is test-only

#### Third fresh reader (CI fix after the PR opened, Liu Kang m9804)
**Reviewer model:** opus. It read only commit 1f1ba97485.
CI's sleep-control guard (#6710) refused `sleep 1 & wait $!` in the test's fake supervisor (shell shard 1/2 on PR #10893). 1f1ba97485 replaces it with perl's select, which keeps the same interruptible wait.
- [NIT] each running stand-in starts a perl process every second --> NOT AN ISSUE: the old sleep did the same, and the killed sh pid is unchanged
- [NIT] the live arm's `sh -c 'sleep 600'` owner stand-in passes the guard through its sh -c blind spot --> DEFERRED: it runs only in the opt-in live arm, never in CI. Pattern kills are banned on the box, and changing it would void the recorded live run.
Re-checked after the fix:
- guard test green;
- the #10839 test green, 51 of 51 (live arm skipped, and it does not use the supervisor stand-in, so the live result on dc815e23c5 stands);
- validation clean on this diff (pre-pr: 567 pass, 0 fail, 1 skipped).

#### Second rebase (Liu Kang m9811)
- Why: the PR conflicted with main in package.json's test:shell line.
- Base: rebased onto ce2d0ec0ff.
- package.json: keeps main's two new entries and this branch's three, with main's order unchanged.
- range-diff: 20 commits `=`. The 2 that touch that line differ only there.
- Other files: their diff is identical to before the rebase.
- Validation: clean again on this diff (567 pass, 0 fail, 1 skipped).
- Reader: none, per m9811, since this is a package.json line merge.
- Commit ids above this section are from before the rebase.

#### Third rebase (Liu Kang m9922)
- Why: the PR conflicted with main again, in package.json's test:shell line only.
- Base: rebased onto 0092b1bb1e. Head before it: 798a6a01fe (tag tbjobs-10839-pre-rebase3).
- package.json: keeps all of main's commands in order and adds this branch's three once each.
- range-diff: 21 of 23 commits `=`. The other 2 (iterations 3 and 8) touch that line.
- Other files: byte-identical to before the rebase.
- Validation: clean through queued-heavy (pre-pr: 578 tests, 577 pass, 0 fail, 1 skipped). The #10839 test: 51 of 51, live arm skipped.
- The live launchd arm was not run again: the lib is byte-identical to the one in the recorded 54 of 54 run.

#### Fourth fresh reader (the resolution and the total diff, Liu Kang m9922)
**Reviewer model:** opus
- The resolution: no findings.
- [WARNING] tools/lib/throwaway-board.sh: loaded state is read straight after each bootout, but launchd can keep a job listed for seconds while its supervisor shuts down (engine/remove.js #4964 measured 4.5 s). A clean stop can then warn "still loaded" falsely and not mark a kept (KEEP=1) folder swept, so a board restarted there by hand would be stopped by the next run. --> DEFERRED to #10839 under the review cap: it is not from the rebase and not a blocker (the bootout is still sent). Reasoned from the engine's measurement, not reproduced.

#### Fourth rebase (Liu Kang m9962)
- Why: kosmos#11140 merged and changed `tools/lib/throwaway-board.sh` (tb_boot links the agents' store to the board's).
- Base: rebased onto 27c63da4ab. Head before it: ed0c3a6a86.
- The only text conflict was the header comment; both sides' lines are kept. range-diff: 22 of 24 commits `=`; the other 2 differ only in that comment's context.
- The #10839 test with the live launchd arm: 54 of 54. The #11140 test: 6 of 6. The account's com.kosmos jobs are the same before and after.
- Run by hand on a throwaway board (0.8.61 tarball, this helper, a stand-in `claude`) with one real agent made on it, so a linked store:
  - tb_stop unloaded the agent's launchd job and left no process of the folder running; tb_remove removed the folder.
  - After kill -9 of the run, the next tb_init stopped its board, unloaded its job and marked the folder swept, with its store files still there.
  - Removing a tree that holds the link, while the board ran, left the board's store as it was and the board answering.
- The same runs reproduced the deferred warning below on a real agent: tb_stop said "still loaded after bootout" in 3 of 3 stops, about a job that was gone 3 s later. It is kosmos#11155, built and stacked on this branch.
- Validation: clean on this diff through queued-heavy.

#### Fifth fresh reader (the fourth rebase and how the two changes meet, Liu Kang m9962)
**Reviewer model:** sonnet
- The resolution, the link and the unload, sweep and removal paths, and the total diff: no findings.
- [NIT] the proof was stamped for the third rebase --> FIXED: this stamp.
