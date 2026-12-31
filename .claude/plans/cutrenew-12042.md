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
2. tools/queued-heavy.sh: _qh_clear (an ordinary TAKE) also asks _qh_cut_fresh (review 1 reworked it). It reads the
   cut from its marker only (_kosmos_marker_other_live: pid alive running the recorded command, cookie not this run's)
   and holds only while the marker was touched within the cut's claim length (KOSMOS_MACHINE_CLAIM_MINUTES) plus
   KOSMOS_CUT_FRESH_MARGIN_MIN (default 60). release.sh touches the marker at each step(), each renewal and each poll
   of the prepush wait (_cut_marker_touch). Review 2: with no margin, claim and marker went stale together, so the
   card's own case (a step that outruns its renewals) was not covered. With it, a step up to an hour past its renewals
   is covered, and a hung cut frees the queue at most 90 minutes after its last renewal. KOSMOS_IGNORE_MACHINE_CLAIM
   passes it, as the claim's refusal says. A test with a private marker dir never sees a real cut. A run started inside the cut's environment
   carries KOSMOS_RUN_COOKIE_CUT and is not held; no cut path reaches the queue today (run-tests.sh has its own wait),
   so that is defence.

3. tools/release-step8-rerun.sh (review 3): it marks itself a cut and never claims, so with (2) it would have held the
   queue for 90 minutes from its start and then let go mid-run. Its step() now touches its marker as release.sh's does.

## Tests
- tools/test-cut-claim-renew-5134.sh arm 11: renewals counted, not timed (review 1: a timed window passed with 12 on
  a loaded box). Unset gives 18; a rerun with KOSMOS_CUT_RERUN_RENEW_MAX=5 gives the step's 18 plus its re-claim;
  control: 12 set gives 12. Arm 12: step() and a renewal touch the marker; touching never creates one.
- tools/test-qh-cut-lapse-12042.sh (new, in test:shell): a renewing cut with no claim holds an ordinary run and leaves
  no claim; the cut's own cookie goes; another cookie is held; the bound (arm 4, below); a recycled pid does not hold; no marker goes even with release.sh named live
  (control, and the cut-night property); a waiter starts after the cut ends.
- tools/test-prepush-wait-6756.sh lifts _qh_clear alone, so it stubs _qh_cut_fresh like the other refusers; arm 2c
  now also checks that a renewing poll touches the cut's marker.
- Queue test arm 4 (review 2): with a one-minute claim and a one-minute margin, a marker 90 s old (past the claim)
  holds, 150 s old does not. Arm 1b: KOSMOS_IGNORE_MACHINE_CLAIM=1 runs anyway.

## Rejected
- The card's option 2, renewing while release.sh lives: a hung step would hold the box until a person kills the
  cut, which #5134's cap exists to prevent. Round 1 of review found my first queue check had the same cost (it asked
  kosmos_refuse_if_cut_live, whose name arm has no bound); hence the marker freshness.
- Honouring KOSMOS_HARNESS_IGNORE_CUT in the queue: the guard's message named it, but the queue now prints its own
  line with no override, since the hold is bounded.
- Exempting any run that merely has KOSMOS_RUN_COOKIE_CUT set: a stale export would bypass the check. The cookie must
  match a live marker.

## Weakest premise
That a live cut always has a marker. kosmos_mark_run writes it before the cut claims anything, but it is best effort
(a full disk or an unwritable dir leaves none). With no marker and a lapsed claim the queue would not wait: the
defect as it was, not a new one. The renewal number rests on step 3+3b's length; if it grows past 3 h 30 min, the
margin covers one more hour, and past that the defect returns for that cut. The 60 minute margin is a judgement: a
hung cut costs the queue up to 90 minutes, against an hour of cover for a slow step.
A reasoned corner (review 4, not reproduced): if a cut holds no claim when its own step 3 suite starts, that suite
queues, and a queued-heavy waiter ahead of it is held by the cut's marker; each waits on the other until the marker
ages out (90 minutes, inside the suite's 105 minute wait bound), so it clears itself.
