# relaylimits-11914: the relay hold's claim refusal lasts 30 minutes, and a wait on a relay in flight is capped (kosmos#11914)

## Finished looks like

Two follow-ups to #11910 (PR #11915, merged):
- A message citing a room post to the agent who claimed it more than 30 minutes ago goes through. It is a
  follow-up, not a duplicate relay. Before, it was refused for as long as the claim stood, and a kept copy was
  dropped for good.
- A relay waiting for another one being typed to the same agent about the same post waits at most 8 seconds in
  all, then is refused with words saying so. The sender gets an answer before the CLI's 15-second timeout, and
  no duplicate is typed.

## Changes

- engine/messages.js: the holder case in `relayAlreadyReached` applies only while `now - claim.at` is within
  `CLAIM_ASKED_MINUTES`. `RELAY_WAIT_MAX_MS` (8 s): the wait in `sendWithDelivery` is raced against a deadline
  that is carried across each ask again (a 4th argument, passed only internally). At the deadline the relay is
  refused, and the in-flight refusal adds "send yours again in a minute: it goes only if theirs did not arrive".
  That refusal is not `relayHeld`.
- engine/claimguide.js: "claimed it in the last 30 minutes", and "yours waits up to 8 seconds for theirs first".
- engine/relayfold-11910.test.js: tests for both, with controls.

## Decisions

- Claim age, not a guide rule telling senders to drop `--in-reply-to` for holder follow-ups. The rule would put
  the burden on every sender and would still drop kept copies.
- At the wait limit, refuse rather than send. Review round 2 found that `chat.deliverAsync` types one delivery
  at a time per pane. A delivery still unsettled therefore holds the recipient's pane, and a relay sent then is
  typed right after it, unchecked, which is the duplicate. A stall rule from round 1 was removed for that reason.
- 8 s, not 20 s: under the CLI's 15-second answer timeout (review round 1).

## Weakest premise

A refused relay whose first relay later fails reaches the owner only if a sender resends. The refusal says to,
and the first relay's own sender is told its delivery failed. Nothing resends on its own.
