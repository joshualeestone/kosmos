# heldreply-11600: Android counts a held reply as a reply, as the iPhone does

Card: kosmos#11600. Follow-up to #11466 and #11475.

## The rule (decided on #11466, 2026-12-20)

When an agent has asked a question and the person's reply is held for Kosmos to send by itself, the reply counts as
given, so "Reply here or on your computer." goes away under the question. A held message shows nothing under it
(Josh's 12-18 ruling), so it reads as sent, and the line would invite a second answer that Kosmos would then deliver
too.

## The change

- `android/.../board/ChatLogic.kt` `Chat.askingNow`: a person row after the question counts when it has no note under it
  (`notSent == null`), as the iPhone's `Board.askingNow` does. Android had counted only `reached` rows, which leaves out
  a held one.
- `Row.reached` is unchanged and still means "reached the agent". After this change no screen reads it (the options
  close never did); it is kept, with its doc saying so, because the test uses it to show a held row has not reached the
  agent. Its doc no longer tells editors to read it instead of `notSent == null` (review 1).
- Comments brought in line: the `held` field, `askingNow`, and `ChatSearch.view`'s note on what askingNow skips.

## Tests

- `ChatPermissionsTest.theNewestAskSaysWhereToAnswerWhileTheAgentWaits`, the held case, flipped: a held reply makes the
  line go (control: the row has not reached the agent). A permission still waits on the computer. The same reply never
  delivered (`could_not`, "Kosmos kept it for a day and could not type it") carries "Message failed to deliver", and the
  line comes back.
- Run on this Mac through the queue: ChatPermissionsTest 18/18, ChatSearchTest 19/19, ChatLogicTest 38/38.
- Mutant: the old rule (`it.reached`) fails the held case (1 of 18 fails).
- The missed case is a second thread in the could_not state, not one row changing from held to could_not: it proves
  the rule for each state, not the change over time. The card names ChatLogicTest; the cases live in
  ChatPermissionsTest, beside the other askingNow cases.

## Weakest premise

That a held reply which is never delivered always gains a note. The Mac drops a held message a day after its hold resets
and marks it could_not, which this app reads as "Message failed to deliver". Until then the line stays away, which is
the decided cost (a held reply can read as sent for more than a day).
