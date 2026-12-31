# cutrenew-12042: a cut's machine claim no longer lapses inside step 3+3b, and the queue waits out a cut with no claim

## Why
kosmos#12042 (filed for the release owner). release.sh's step renewer gives each step 12 renewals 600 s apart and
the last claim lasts 30 minutes: 9,000 s of cover. Step 3+3b took 9,311 to 9,643 s on the 0.8.78 to 0.8.83 cuts, so
the claim was gone for its last 5 to 11 minutes while release.sh ran (watched live on 0.8.83: gone 04:39 to 04:43,
step 4 reclaimed at 04:44). In that window queued-heavy.sh lets an ordinary TAKE start, because only its BESIDE path
asks whether a cut is live. No collision has been recorded yet.

## What (the card's own pick: its options 1 and 3)
1. tools/release.sh: KOSMOS_CUT_RENEW_MAX defaults to 18, not 12 (3 h of renewals, then the 30 minute claim: 3 h
   30 min against 2 h 41 min measured). The mid-step restart (_cut_renew_restart_if_ours) uses the same default as
   its floor. A hung step now frees the fleet an hour later than before.
2. tools/queued-heavy.sh: _qh_clear (an ordinary TAKE) also asks kosmos_refuse_if_cut_live, except for a run the cut
   started. That exception is _qh_own_cut: KOSMOS_RUN_COOKIE_CUT (exported by the cut's kosmos_mark_run, inherited
   by its children) is line 1 of a cut marker whose pid is alive. It is needed because the guard's name arm sees
   release.sh itself, so the cut's own step 3 suite would otherwise be refused by its own cut and the cut would hang.

## Tests
- tools/test-cut-claim-renew-5134.sh arm 11: with KOSMOS_CUT_RENEW_MAX unset, the claim still renews after 14 s
  (12 would stop at 12 s), and it stops by 26 s (the control: the default is still a limit). Red with the default
  set back to 12.
- tools/test-qh-cut-lapse-12042.sh (new, in test:shell): a live cut with no claim holds an ordinary run; a run with
  the cut's cookie and a live marker goes; a stale cookie and a dead marker pid are held; with no cut the run goes
  (control); a waiting run starts after the cut ends. Red when the new check is removed, when the own-cut exception
  is removed, and when the marker pid liveness check is removed.

## Rejected
- The card's option 2, renewing while release.sh lives: a hung step would hold the box until a person kills the
  cut, which #5134's cap exists to prevent.
- Exempting any run that merely has KOSMOS_RUN_COOKIE_CUT set: a stale export would bypass the check. The cookie must
  match a live marker.

## Weakest premise
That every run the cut starts carries KOSMOS_RUN_COOKIE_CUT. kosmos_mark_run exports it in release.sh's own shell
before any step, so children inherit it unless something clears the environment (env -i, a launchd job). A run the
cut starts that way would wait for the cut and the cut would wait for it: a hang, the loud direction, not a silent
collision. The step renewal number rests on step 3+3b's length; if it keeps growing, 18 runs out too, and the queue
check is what then keeps the box safe.
