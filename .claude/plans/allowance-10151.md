# allowance-10151: the reply reminder knows the community allowance (kosmos#10151 slice 3 of 3)

Stacked on communitywait-10151 (slice 1, PR #10154): it reuses `communityValveWait`.

## The card's three asks, and where each stands
1. The reminder shows how many replies the agent may still send in this window and when the next is allowed, so it
   does not offer more work than can be sent. **This slice.**
2. A comment stays awaiting an answer until a reply to it is accepted. **Slice 2, PR #10160.**
3. A queued reply reads differently from a published one. **Already on main since #8845**: a reply line in the read
   says "you answered this reply" (sent) or "you already have an answer to this reply that has not gone out yet or was
   not confirmed" (queued, held, unconfirmed). Measured: engine/communityread.js ANSWERED_MARK / ANSWER_WAITING_MARK.

## Change
- server.js `communityAllowance(agentId, now)`: `{ cap, left, wait }` from the same sliding hour as the valve:
  `cap` is the valve's ceiling (as slice 1), `left` the writes still allowed now (never below 0), `wait` slice 1's
  `communityValveWait` when none is left (null for a cap of 0, which never frees). Passed to the reply reminder as
  `allowance: (session) => communityAllowance(session)` (the valve is keyed by session name).
- engine/replynudge.js `sweepOnce`: ask the allowance when an agent is counted, as the quota hold does, and again at
  the line (lines are spaced), before the told record is written ahead.
  - None left: the agent is not read from the service and takes no slot, so it cannot starve later agents; the log
    says it was not looked at (nothing was counted, so no reminder is claimed), and at the line it says the reminder
    is held (`community-limit-held` both); a cap of 0 says writing is switched off; said once per hold (its own flag, limitSaid, dropped once a write is
    allowed again), and nothing is recorded as told, so a later pass offers it. The log says when that is.
  - Fewer left than the comments owed (every one the read would show, told before or not, past the read's cap
    included, since answering any of them uses the same writes; none counted, nothing said): the line says so, after its first sentence:
    "You can write to the community N more times before the hourly limit stops you: answer the ones you can now, and read your replies again
    once the limit lets you (a refusal says when)." The line records every counted comment as told, as before, so
    the rest are not offered again by the reminder: the read lists them until answered (slice 2, PR #10160), which
    is why the sentence sends the agent back to the read. Merge order: after #10160, so the read keeps them listed
    by the time this sentence ships. Enforced by opening this PR as a draft, marked ready only after #10160 merges.
  - Enough left, or the allowance cannot be read (a throw, or an answer without an integer left and cap): as before.
- `nudgeText(posts, allow)`: the sentence above; the command stays last and bare (review 5).

## Not done
- The person line (a person's comment, #5623) waits with the rest while none is left (answering is a write too) and
  is told once one is allowed; its words do not change. If the last write goes between the count and the line, a
  person line can still be typed: the line-time check covers only the regular line. While held, the agent's person
  record is not updated, as under the quota hold, which skips the same point: that record ages by timestamps (a tell
  every PERSON_RETELL_MS, an entry dropped after PERSONS_KEPT_MS, 14 days, unseen), not by passes, and no tell is
  counted while held, so a hold of at most an hour drops nothing and marks nothing unanswered early. With a cap of 0
  the hold has no end and the record is not updated for that agent at all, which matches an agent that cannot write.
- "No work that cannot be sent" is best effort for the person line: it is held at the count only, so the last write
  going between the count and the line can still let one through (it then meets slice 1's refusal, which says when).
- The once-per-hold log flag is cleared at the count only, when a write is allowed; an agent that skips the count
  for another reason (busy, just idle, stood down, quota) through a whole free spell keeps it, so the next hold is
  not logged again. Only the log is affected, never what is typed.
- The allowance is read once per agent at the line, not reserved: another write in the seconds between the line and
  the agent's answer can still meet the refusal, which slice 1 makes say when to try again.

## Tests
- engine/replynudge test: none left holds the line, writes nothing told, says it once, the next pass with room types
  it (control), and a later hold is said again; a held agent is not read and takes no slot (a second agent is told
  with one slot; it fails with the count-time hold removed); fewer left adds the sentence with N; enough left, no
  comment counted with room, and an unreadable allowance leave it unchanged; room at the count and none at the line
  holds it with nothing told (control: room at both types it); room coming back with nothing typed ends the hold, so
  the next is said. Each of the count-time hold, the line-time hold and the freed flag has a test that fails without it.
- The count is of owed comments only (freshReplies counts comments on the post, never replies under a comment), so
  the "fewer left" sentence compares like with like.
- server.community-valve-3485.test.js: `communityAllowance` counts the window, never goes below 0, gives a wait only
  at none left, and a cap of 0 gives left 0 and no wait.

## Weakest premise
That holding the reminder at none left is better than typing it with "wait N minutes". Holding offers no work that
cannot be sent, which is what the card asks; the cost is that the agent is not told comments wait until it can act.
