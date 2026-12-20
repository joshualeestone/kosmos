# heldquiet-android-11466: Android shows nothing under a message Kosmos is holding to send by itself

Card: kosmos#11466 (Josh, 2026-12-18 07:41 CST). Android half only (Liu Kang m10964); iPhone and the board page are
PigeonPete's (their branch is `heldquiet-11466`; this one is named apart so the two never collide).

## Done when

1. A person's message whose delivery state is `held` is drawn on Android as any sent message: no "Waiting to send" and
   no reason text under it, whether read from the conversation (`Chat.parseRows`) or from the answer to the send
   (`Chat.sendResult`, which now answers `Kept`, as `placed` does).
2. `unconfirmed`, `could_not` (failed) and refused keep their notes, unchanged.
3. A held message that is never delivered: the Mac turns its row into `could_not` with "Kosmos kept it for a day and
   could not type it" (`engine/limitqueue.js` onDropped, DROP_AFTER_MS 24 hours; INPUT_DROP_AFTER_MS 2 hours applies to
   `kosmos msg` holds, not a person's message). Android draws that as any failure. Nothing to add on Android: measured.
   The day counts from the hold's `reset` (the usage reset for an out-of-usage hold; when it was sent for a box or
   sign-in hold, whose reset is its own time), not from the send, so a message held for usage looks sent until a day
   after the reset. That is the cost of the ruling, named here and on the card.
4. An agent's open question keeps its "Reply here or on your computer" line while the person's reply after it is held:
   `Row.held` is carried, and `Chat.askingNow` does not count a held reply as one that went.
5. Tests: ChatLogicTest (parse and send answer, every held kind), ChatHeldQuietTest (drawn screen: held has no note),
   ChatPermissionsTest (a held reply leaves the question asking). The held assertions fail with the old "Waiting to send"
   put back; the not-confirmed and dropped-message screens are controls that pass either way.

## Decisions

- Every `held` row goes quiet, including one held for a sign-in (`heldFor: signin`). Ruled by Splinter at 07:55 on the
  card (posted by PigeonPete; Liu Kang m10970): option (a), quiet like every other hold, because Josh said the person
  never needs to know and the agent's own card already says it is signed out, which is where the person acts. Rejected
  there: a note only for the sign-in hold. The iPhone and the board are built the same way.
- A held row the Mac marked `stuck` (engine/limitqueue.js onStuck: it could not be typed, a menu up or no window) is
  quiet too. It is still `held`, the old Android code never read `stuck` either, and it still ends as `could_not` after
  the day if it never goes. The iPhone and the board should settle the same rule; said on the card.
- A held send is answered `Kept` (shown as sent and settled by its `at` when the read holds the row), not
  `KeptUndelivered` with an empty note: no new state, and the row read later carries no note either.
- The `retryable`/`retrying` fields are not read for a held row: it has no failure line to retry from.
- Android and the iPhone differ on one point. On main the iPhone's `Board.askingNow` counts any person row with no note
  as a reply that went, so a held reply there removes "Reply here or on your computer." under the question. Android
  keeps the line (item 4): the agent has not got the answer yet. Raised on kosmos#11466 so one rule is settled for both;
  until then the difference is known, not an accident.
- Within Android the two "did the person answer" checks differ on purpose: `askingNow` keeps "Reply here" under a
  question while the reply is held (`Row.reached`), but an agent's offered answer buttons close on any reply, held or
  failed, as the board's dmOpenOptionsAt does. Changing the buttons is a board decision, not this card's.
