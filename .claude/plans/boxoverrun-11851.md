# boxoverrun-11851: who-has-the-box says a release cut is running instead of free (kosmos#11851)

## Finished looks like
While a marked release cut is running and no release claim is live (its reservation ran out, the queue handed the box to an ordinary turn, or none was taken), `tools/who-has-the-box.sh` (kosmos_machine_claim_status) says "a release cut is running (pid N)." instead of "no release holds the machine right now." Two cases still read free, by design: the cut's own steps (they carry its cookie), and a caller that cannot read the process table (a sandbox with ps denied; the marker is then kept but not counted). With no live cut it reads exactly as before. Nothing that refuses changes.

## The call
The status line reads the cut's own run marker (`kosmos_mark_run cut`, written by tools/release.sh and tools/release-step8-rerun.sh) through the existing `_kosmos_marker_other_live cut`, the same check `kosmos_refuse_if_cut_live` uses. That marker lives as long as the cut, is checked against the marking process's stored command line (so a reused pid does not count), and nothing in the queue overwrites it. When no release claim is live, the status says the cut is running (under an ordinary queued turn's line, as a second line). The wording claims no reason, because there are several: an expired claim, an overwritten one, the moments before release.sh claims and after it gives the claim back in its EXIT trap, and a step-8 rerun, which marks itself as a cut but never claims.

## Rejected
- Keeping an expired claim on disk while its holder lives (the card's suggested mechanism, and this branch's first two rounds). Review round 2 showed the kept line is overwritten the moment the queue gives the box to another turn, after which the status read free again while the cut ran; and an old wrapper's "release (not a cut)" label read as a release. The run marker has neither problem, and claim handling stays exactly as on main (expired claims are swept, point 3 of the cut-guard header).
- Treating an expired live-holder claim as active: every gate would refuse behind a hung cut.
- "reserved for a release" in the new line: queued-heavy.sh `_qh_cut_holds` matches that phrase; the queue's behaviour stays as it was (it reads the cut's process itself).

## Who is affected
- The status reads the marker without deleting it (`_kosmos_marker_other_live cut keep`): who-has-the-box.sh is run from anywhere, sandboxes included, where a denied `ps` or `kill -0` would otherwise delete a live cut's only marker. The refusing gates keep their deleting read.
- heavy-gate.sh compares the status with the free line, so a running cut with no reservation now reads held. For release.sh this adds no new wait (heavy-gate's own process check already matches it). For tools/release-step8-rerun.sh it is new: heavy-gate's process match does not name that script, so a heavy one-off now waits for a step-8 rerun to end. That is deliberate (a rerun builds and uploads, which is what heavy-gate keeps others off).
- A hung step-8 rerun now holds heavy-gate busy until it ends, with no time limit, the same as a hung release.sh already does through heavy-gate's process check. To clear it, end the rerun (or remove its `cut.<pid>` marker in the run-markers folder). The refusing gates are unchanged.
- `heavy-gate --except-cwd` skips only processes; like a live release claim, the cut line is not skipped for the caller's own worktree. A cut's own steps are excluded by its cookie instead.
- tools.heavy-gate-3805.test.js reads the real status in every default suite and accepts only known wordings; the new wording is added there, with a made arm (a private marker folder and a stand-in cut) so the two cannot drift.
- No claim-file reader changes: the claim code is untouched.

## Weakest premise
That every cut marks itself. release.sh and release-step8-rerun.sh do; a cut started some other way without kosmos_mark_run would still read free with no reservation, as today.

## Tests
tools/test-machine-claim-1962.sh: a stand-in cut process with a run marker in kosmos_mark_run's shape. With its reservation expired the claim is still swept, and the status names the cut as running with no reservation, with its pid, is not the free line, avoids "reserved for a release", and matches who-has-the-box.sh. With an ordinary queued turn holding the box, both are said. A live release claim reads as before. Controls that must read free: a dead process's marker (which the status also leaves in place), a marker whose stored command differs (reused pid), the cut's own steps asking with its cookie, and no marker. To check the guard can fail, run the file against origin/main's tools/lib/cut-guard.sh: the arms for the new line fail there.
