# react-8046: reactions (kosmos#8046 slice C2 part 3, audit item 4)

Builds on reply-8046 (part 2, #10461) and answers-8046 (part 1, #10388), both merged; this PR targets
android-shell-8046, rebased onto 1dabaaa090 as one commit. Order agreed with Liu Kang (m8731).

## Finished means

1. Rows carry the Mac's pills; ChatPoller.react toggles one (POST thread/react {at, emoji}), repaints that row in the
   latest read and an earlier page from the answer, one toggle per pill at a time, a refusal on the line above the box
   cleared by the next reaction that goes; unit-tested with the iPhone's cases (ChatReactTest).
2. Pills under a message (tappable only on the agent's own, plain words elsewhere), the seven quick reactions at the top
   of the long press menu, and TalkBack's React with / Remove your actions; seen on the emulator, light, dark, 1.5x.

## Decisions

- Ported from ios/Kosmos/BoardLogic.swift (ChatReaction, parseReactions, quickReactions, reactRequest, reactResult,
  withReactions) and ChatView.swift (reactTo, ReactionPills, replyActions, the sheet's quick row).
- The iPhone's long press is a sheet over a dimmed chat with the bubble lit; Android keeps its existing menu (slice C)
  and puts the quick row at its top. Rejected: building the sheet here (a design of its own, and the menu already
  works with TalkBack and large text).
- More (the board's whole list) is not here: it is the emoji picker, which Liu Kang left open for whoever frees up.
- No haptic on a reaction: the iPhone has none on it either (Haptics.* is on send, press and failure).
- The reaction state lives in ChatPoller (reacting, reactNote), as its other in-the-air sets, not in the screen: it
  outlives a rotation, and the answer lands in the poller's own scope if the chat closes. An answer that lands after the chat
  was opened again still repaints (the Mac's fresh pills), but its refusal is not said in the new opening (the iPhone
  drops the whole answer from before its chats were forgotten; repainting fresh pills is harmless).
- The fixture's pills are a layout case (counts of two, others' pills, a pill on the person's row), not the Mac's DM
  output, which is always count 1 and the person's own; its taps toggle nothing (no Mac).


## Verified

- 30d88b5b01 (rebased onto android-shell-8046 1dabaaa090, then review round 1), through tools/queued-heavy.sh: Gradle
  testDebugUnitTest + assembleDebug, TALLY 865 tests, 0 failures (ChatReactTest 17, ChatReplyTest 15, ChatPollerTest
  43 passing).
- Same run, emulator (read-only port 5590, headless): pills, the menu's quick row (one row at 1x and 1.5x, the menu one
  width), no reactions on the person's own message, checkable only on the person's own pill; dark and 1.5x; every
  check as expected (run.sh counts them: CHECKS_WRONG=0), FATAL 0; and the pill under a file message's cards
  (`--es show reactfiles`, slice E1's rows). Shots and dumps in android/evidence/react-8046. After it: comments and
  docs only.
- A message with files gets its pills (tappable on the agent's own) but no long-press menu yet, so no quick reactions
  and no React with for TalkBack there: they go with E1's file-row menu follow-up (Johnny, m8972), with Reply and Copy.
- Earlier runs (790/0 at 672fcaf972, 800/0 at 0540cb60fc, 801/0 at 1a0d4bd158) were on heads since rebased.
- Not run: a toggle on the device (no Mac in the fixture); TalkBack switched on. The bubble's TalkBack actions (Reply,
  React with / Remove your, Copy text, in that order) are not seen on a device: a layout dump does not list custom
  actions. Their labels and order come from Chat.reactActions (unit-tested); the gate (agent's messages only) is read
  from the code.
- A refused reaction takes the line above the box over whatever is there (a Try again's refusal, the wait line), as the
  iPhone's composerNote = why does; nothing brings the earlier line back.

A second race, the iPhone's too: two different emoji on one message toggled at once each get the message's whole pill
list back, so answers out of order can paint the older list over the newer until the next read (5 s).

Weakest part: a toggle racing a read: a read already in the air when the answer lands can paint the old pills back for
one read (5 s), as on the iPhone. Would change my mind: seeing it flicker on a device, which would argue for holding the
answered pills until a read newer than the answer.
