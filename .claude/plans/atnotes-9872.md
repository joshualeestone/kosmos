# atnotes-9872: the #9872 and #9874 slices, rebuilt on main

## Why this branch exists
The slices commalist-9872, residuals-9874 and noteid-9874 converged in review on 12-04 (7, 8 and 5 rounds; their plans
are beside this one) but never got a pull request: PR #9877 carried only the #9871 slice. Both cards were then marked
served on probes that #9871 added (corrected on the cards 12-06). This branch cherry-picks the three slices onto main
(no conflicts) and reviews them on the main they now meet.

## Rounds on the rebuilt branch
- Round 10 (opus, whole branch): main had moved; measured both ways against main. Kept from it: weak openers
  (so, ok, okay, a bare short phrase and a comma) need a request word (AT_ASK_STRICT), and a run ending the post after
  one is not enough. Its other additions (a run ending a post with ? or !, after thanks, after a dash) were tried in
  rounds 10 and 11 and reverted in round 12.
- Round 11 (sonnet): round 10's additions told code and prose. Narrowed.
- Round 12 (opus): the narrowed rules still told code; the deciding pairs ("lgtm @Marla @Quist" and
  "LGTM @Transactional @Cacheable") stand in the same place. Reverted to the 12-04 design; the test pins both members
  of each pair as silent.
- Round 13 (sonnet, last, whole branch): no BLOCKER. Two WARNINGs, both the 12-04 design's named trade-offs, kept:
  1. A one-line post opening with a run and then a lower-case word speaks ("@Transactional @Cacheable are great"):
     it stands where "@Marla @Quist review this" does, the commonest two-person address.
  2. A run that does not start a clause is silent even before ? or a comma ("Any update @Marla @Quist?"): the plan's
     stated direction, since placement cannot tell it from code.
  One NIT (atRuns runs twice on a count mismatch, linear) left.

## Weakest premise
That silence is the better failure for a two-name run in mid-sentence. If posters miss the note often in practice,
the fix is a different signal (a name roster, not placement), not another placement rule.
