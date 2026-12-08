---
pre_challenge: true
method: challenge-loop
branch: renewrerun-10344
diff_hash: aa866a03c488bff37dfa223301a99eaa5bd3806343b231a5c857490f5747f81f
validation: local only (test-cut-claim-renew-5134, test-cut-rerun-guard, test-leak-gates-9708: all pass on the rebased tree, on this Mac)
subdir_audit: not run (no CLAUDE.md in the diff)
timestamp: 2026-12-08T21:16:10Z
iterations: 2
converged: true
---

## [CHALLENGE-LOOP] Summary
Two blind rounds. Round 1 (on the first push, 12-07) found a renewal number too long for the shell's arithmetic would
give none; fixed, with a test (arm 9e). Round 2 (12-08, Sonnet, after the rebase past #10343) found no BLOCKER or MAJOR
and proved three mutations red; its MINOR (plain decimals) and NIT (an unsourced figure) were taken. Details on the plan.

#### Iteration 1
A long renewal number read as zero renewals; fixed (4d08ce4a17), with arm 9e.

#### Iteration 2 (Sonnet)
Ready; one MINOR and one NIT, both taken. Three mutations red (arms 9c, 9d, 9e).
What the round checked, each with its evidence:
- The call site: one call to _cut_renew_restart_if_ours (tools/release.sh around 1484), before
  kosmos_isolation_rerun_verdict, which runs the node reruns and both shell attempts; so the allowance covers them.
- The scoping: the KOSMOS_CUT_RENEW_MAX prefix applies to that one _cut_renew_start call, and the renewer stays a
  child of the cut's own shell, so step() and cut_record_done can still stop it.
- The arithmetic: empty, non-digit and five-or-more-digit values fall back; 10# reads leading zeros as decimal; the
  raise keeps it at or above a step's number. A step number of 0 gives 0, as a plain step does (no regression).
- The figures: 600 s per renewal and a 30 min claim give 2 h 30 for 12 and 4 h 30 for 24, as the comment says.
- Mutations, in a scratchpad copy: no raise reds 9d (1 fail), no long-number guard reds 9e (1), no prefix reds 9c (2).

**Not measured:** a real cut whose rerun stretch outlives 2 h 30. The tests stand in a fake claim and a fake clock.
