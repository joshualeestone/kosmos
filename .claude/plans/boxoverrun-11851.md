# boxoverrun-11851: who-has-the-box says "overran, still running" instead of free (kosmos#11851)

## Finished looks like
`tools/who-has-the-box.sh` (kosmos_machine_claim_status) reports a RELEASE's machine claim whose expiry has passed while its holder still runs release.sh (or the queued-heavy.sh turn running the cut) as overrunning, naming the label, pid and the time it ran out, never "no release holds the machine right now." Everything else reads as before: a dead holder, a holder that is not running release.sh or queued-heavy.sh, an ordinary queued turn's expired claim, and an overrun past the bound all read free and are swept. Nothing that refuses changes: an expired claim still refuses no gate (cut-guard.sh header, point 3: a hung cut frees the fleet).

## The call, and what was rejected
- Chosen: `_kosmos_machine_claim_active` keeps its meaning (expired is not active). An expired claim is kept on disk only when its label is not an ordinary queued turn's and the holder pid's command line names release.sh or queued-heavy.sh; `_kosmos_machine_claim_overrun` reads it and only the status line uses it.
- Rejected: treating an expired live-holder claim as ACTIVE. Every gate would then refuse behind a hung cut until the pid dies, which point 3 exists to prevent.
- Rejected (review round 1): keeping ANY expired claim with a live pid. queued-heavy.sh stops renewing an ordinary turn after about two hours on purpose so a hung command lapses; keeping that claim would have made heavy-gate.sh read busy for hours while the queue itself hands the box on. Ordinary queued turns are swept at expiry as before.
- Rejected: liveness by `kill -0` alone. A reused pid, or a shell that called kosmos_claim_machine by hand, would read as an overrunning release. The holder's command line must name release.sh or queued-heavy.sh.
- Rejected: "reserved for a release" in the overrun line. queued-heavy.sh `_qh_cut_holds` matches that phrase; the overrun line avoids it so the queue behaves as before (it reads the cut's own process for that).
- Bound: a kept claim is swept once it is KOSMOS_CLAIM_OVERRUN_MAX_S (default 21600) past expiry.

## Who reads the claim file, and what changes for each
- heavy-gate.sh compares the status to the free line: an overrunning release now reads held. heavy-gate already refused a live release.sh by its process check, so this adds no new wait, only the clearer line.
- queued-heavy.sh line 526 (the lib self-update) holds while the file exists: it now also holds while a release overruns, which is while that release is still running.
- ci-runner-claim-pause.sh checks expiry itself: unchanged.
- kosmos_release_machine removes by cookie: unchanged.
- release.sh, pool-wait.sh, the queue's own checks and the rest call `_kosmos_machine_claim_active`: same answers as before.

## Weakest premise
That a command line naming release.sh or queued-heavy.sh means that process is the cut holding the claim. A queued-heavy.sh wrapper holding a release label is a cut run through a queued turn; a different queued-heavy.sh reusing the pid within the bound would read as an overrun, a narrow case.

## Tests
tools/test-machine-claim-1962.sh: a stand-in holder whose command names release.sh holds an expired release claim; it must be kept, named as overran with its pid, not read as free, not say "reserved for a release", and who-has-the-box.sh must print the same line. Four controls, each one change from that claim, must read free and be swept: a dead holder, a live holder not running release.sh, an ordinary queued turn's label, and an overrun past the bound. To check the guard can fail: run the same test file against origin/main's tools/lib/cut-guard.sh; the kept and overran arms fail there.
