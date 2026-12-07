# renewrerun-10344: the rerun stretch gets renewals sized for what it can hold

Card: kosmos#10344. Found by review round 5 on the pull request for kosmos#10331.

## Problem

After a dismissed node red, `tools/release.sh` restarts the machine-claim renewer once (`_cut_renew_restart_if_ours`, kosmos#9713) with a step's number of renewals: 12 of 600 s, then the 30 minute claim, 2 h 30 min in all. That stretch holds the node file reruns and up to two runs of the shell part (49 min each, measured once on a quiet night). Under load it can run past the renewals. The cut then carries on with the machine unclaimed, and a queued job may start beside it.

## Decision

`_cut_renew_restart_if_ours` starts its renewer with `KOSMOS_CUT_RERUN_RENEW_MAX` renewals, default 24 (4 h, then the claim), or the step's own number when that is larger. One changed line of behaviour, in the cut's own shell, so the renewer is still stopped at the next step and at exit.

## Rejected

- Restarting the renewer between the two shell attempts: the rerun runs in a command substitution, and a renewer started there could not be stopped by `release.sh`.
- Having the cut check its own claim and stop when it lapses: a larger change to every step, and it turns a slow cut into a failed one.
- Raising the number for every step: a hung step anywhere would then hold the machine longer.

## Cost

A hang anywhere from the restart to the next step (the rerun, then the short verdict handling) frees the machine after about 4 h 30 min, not 2 h 30 min.

## Left for after kosmos#10331 lands

`tools/lib/cut-rerun-guard.sh` still says the renewals for this stretch last "about 2 h", in two comments and one printed line, as the reason the shell part is held to 2 runs. With this change that is 4 h. The pull request for kosmos#10331 rewrites those same lines, so they are corrected in this branch after a rebase on it, not twice. The hold to 2 runs stays on purpose: it is what the 4 h is sized for.

## Tests

`tools/test-cut-claim-renew-5134.sh`: the restart renews past the step's limit; control, it stops after its own; a restart number below the step's is raised to it. Two mutations on a copy, each red on its own arm.

## Not measured

A real cut in this stretch, and how long two shell attempts take under cut load.

## Weakest premise

That 4 h is enough. It is 49 min times two with room for a machine running at less than half speed, plus the node reruns; nobody has timed it under load.

## What would change the call

A measured rerun stretch over 4 h: then the cut should check its own claim.
