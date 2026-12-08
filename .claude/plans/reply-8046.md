# reply-8046: Reply and the strip (kosmos#8046 slice C2 part 2, audit item 4)

Builds on answers-8046 (part 1, the line over a reply, merged as #10388); this branch's PR targets android-shell-8046,
rebased onto it after #10392 (search) and #10396 (files) landed. Order agreed with Liu Kang (m8731): header, then Reply with the
strip, then reactions, one PR each.

## Finished means

1. Reply is offered (long press menu and a TalkBack action) on exactly the iPhone's rows (ChatRow.answerable), and
   choosing it shows "Replying to <agent>: <gist>" over the box with an x, focusing the box; unit-tested
   (ChatReplyTest) and seen on the emulator, light, dark, 1.5x, kept across a rotation.
2. The send carries reply_to (and a retry the same), the pending bubble keeps it and draws its line (left out where the
   kept row's would be, pendingRepliesUnderOriginal), and a send that does not go restores the words and the strip.
3. A reply the Mac refuses for good (its two refusals, replyRefusedForGood) offers Send as a new message, which sends
   the same words with no reply_to (the reply dropped only as it goes); the reason drops the board's "Press x".

## Decisions

- Ported from ios/Kosmos/ChatView.swift (replyStrip, replyingLine, startReply, send's answering, PendingBubble's head
  and dropReply), BoardLogic.swift (answerable, sendRequest reply_to, replyRefusedForGood, withoutStripInstruction,
  pendingRepliesUnderOriginal) and BoardClient.swift (retry dropReply, retryWithoutReply).
- The reply being written is kept as the original's `at` in rememberSaveable (keyed on the session), not the row:
  Android rebuilds the activity on a rotation, and a row is not saveable. Cost: the strip goes, and the reply is
  forgotten, if that message is no longer shown (an earlier page closed); the iPhone keeps the row it holds. Rejected: holding the row in the poller
  (it outlives the screen, so a reply would survive closing the chat, which the iPhone's does not).
- TalkBack: choosing Reply announces the line (View.announceForAccessibility, as the iPhone posts an announcement;
  deprecated from API 36 but working, and a live region on a node that has only just appeared is not announced in ui
  1.7.3, read from its accessibility delegate), for a change to another message too (no live region as well, which
  would say it twice); and the box carries it as its state description (the board's aria-describedby, the iPhone's hint).
- The box is asked for focus two frames after Reply, not in the menu item's tap: the long-press menu's own window holds
  focus until it closes, and a keyboard asked for then may not show.
- The strip around a send is Chat.sendAnswering (tested), so its order against Chat.submit is pinned.
- The reply being written is saved under a key naming the session and the opening (chatOpening, as #10334's saved
  list place: inputs alone are not saved, so a restore would return the old value), so a restored process with no
  draft does not show a strip over an empty box.
- onSend gains the reply's `at` (its two callers, ChatHost and the debug fixture, changed); onSendAsNew is new and
  optional, so other callers are unchanged. The fixture now passes session "dana", so its agent rows offer Reply.
- Not here: reactions (part 3). Reply on the agent's messages that carry files: the iPhone offers it (answerable
  counts them), but on Android such a row is drawn as file cards (slice E1, FilesBubble) with no long-press menu at
  all, so it goes with E1's own follow-up that gives those rows Copy (chatfiles-8046's plan), one menu for both. Also
  an agent message whose text is blank: no menu (CopyMenu builds one only with text to copy), so no Reply either; the
  Mac keeps no such row today that is not a file row. Way-through rows (questions, permissions) are not answerable.


## Verified

- c9b4dd5e11 (rebased onto android-shell-8046 669d401b90, then review round 1), through tools/queued-heavy.sh: Gradle
  testDebugUnitTest + assembleDebug, TALLY 847 tests, 0 failures (ChatReplyTest 15, ChatReplyHeadTest 8,
  ChatPollerTest 43 passing). Later commits change comments and docs only.
- Same run, emulator (read-only port 5590, headless): every check in android/evidence/reply-8046/run.sh as expected,
  FATAL 0; shots and dumps in android/evidence/reply-8046. The run before (78f503296c, 846 tests, 0 failures) once
  drew no strip after the first Reply; six fresh-install first Replies and run.sh (now checking its own expected
  answers, CHECKS_WRONG=0) at 172503b5e8 did not reproduce it. The README says what is and is not known about that.
- Not run: TalkBack switched on; a send through a real Mac.

Weakest part: the announce and the box's state description are not heard with TalkBack on, only read from the
layout dump. Would change my mind: TalkBack reading the state description over the typed words in a way that hides
them, which would argue for a hint-like custom action instead.
