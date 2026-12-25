# boxoverrun-11851: who-has-the-box says "overran, still running" instead of free (kosmos#11851)

## Finished looks like
`tools/who-has-the-box.sh` (kosmos_machine_claim_status) reports a machine claim whose expiry has passed while its holder pid is still alive as overrunning, naming the label, pid and the time it ran out, never "no release holds the machine right now." A claim whose holder is dead still reads free and is swept. Nothing that refuses changes: an expired claim still refuses no gate (cut-guard.sh header, point 3: a hung cut frees the fleet).

## The call, and what was rejected
- Chosen: `_kosmos_machine_claim_active` keeps its meaning (expired is not active), but no longer deletes an expired claim whose holder is alive. A new `_kosmos_machine_claim_overrun` reads it; only the status line uses it.
- Rejected: treating an expired live-holder claim as ACTIVE. That would make every gate refuse behind a hung cut until the pid dies, which is exactly what point 3 exists to prevent.
- Rejected: changing the status wording for a release to "reserved for a release". queued-heavy.sh `_qh_cut_holds` matches that phrase; the overrun line avoids it so the queue behaves as before (it reads the cut's process for that).
- Bound: an overrun claim is swept anyway once it is KOSMOS_CLAIM_OVERRUN_MAX_S (default 21600, 6 hours) past expiry, so a pid the OS reused for an unrelated process cannot read as busy for ever.

## Who reads the claim file, and what changes for each
- heavy-gate.sh compares the status to the free line: an overrun now reads held, so a heavy run waits. It already refused a live release.sh by process; the new case it catches is an overrunning queued turn, which is still running, so held is right.
- queued-heavy.sh line 526 (lib self-update) holds while the file exists: an overrun now holds it too, until the holder ends or the bound passes. Conservative.
- ci-runner-claim-pause.sh checks expiry itself: unchanged.
- kosmos_release_machine removes by cookie: unchanged.
- release.sh, pool-wait.sh and the rest call `_kosmos_machine_claim_active`: same answers as before.

## Weakest premise
That a live pid named in an expired claim is still the holder. Pid reuse within 6 hours would show a false "overran" (no refusal, only heavy-gate waits). The bound limits it; a check of the pid's command line was not added.

## Tests
tools/test-machine-claim-1962.sh: the expiry arm now asserts an expired live-holder claim is kept and named as overran (and is not the free line, and does not say "reserved for a release"), who-has-the-box.sh prints the same line, with a dead-holder control that reads free and is swept, and a past-the-bound arm. Run against origin/main's cut-guard.sh the new arms fail (the card's bug); with the change, 43 of 43 pass.
