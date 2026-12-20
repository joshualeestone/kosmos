# heldreply-android-11466: on Android a held reply counts as a reply, as on the iPhone

Card: kosmos#11466. Follow-up to #11475 (merged as 7b3eaf96b1), routed by Liu Kang (m11266).

## The ruling

PigeonPete, 2026-12-20 11:22 CST, on the card: a held reply counts as a reply. Josh's 12-18 ruling makes a message
Kosmos holds to send by itself show nothing under it, so it reads as sent. With the reply reading as sent, "Reply here
or on your computer." under the question invites a second answer, and Kosmos would deliver both once the agent is
free. The iPhone's Board.askingNow already counts any person row with no note; Android now does the same.

## Done when

1. `Chat.askingNow` counts a person row with no note (held included) as a reply after a question, so the asking line
   goes. A permission is unchanged: typed words never answer one.
2. A held reply that the Mac later gives up on (engine/limitqueue.js onDropped: the row becomes `could_not`, "Kosmos
   kept it for a day and could not type it") is a failed row with a note, so the line comes back. Pinned by
   `ChatPermissionsTest.aHeldReplyCountsUntilItIsMissed`.
3. The held assertion fails with the #11475 rule put back (`reached`, which excluded held rows).

## Decisions

- `Row.held` and `Row.reached` are removed. `askingNow` was their only reader; with a held row counted as a reply,
  "did it go" for the asking line is "no note under it", which `notSent == null` already says. Keeping a flag nothing
  reads would invite the next reader to think something depends on it.
- The answer buttons (`openOffer`) are unchanged: they already closed on any person row, held or failed, as the
  board's dmOpenOptionsAt does.
- ChatSearch's guard on the asking line (every person row after the ask must be kept) is unchanged and stays on the
  safe side of the new rule as it was of the old.
