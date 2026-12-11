# answers-8046: the line over a reply (kosmos#8046 slice C2 part 1, audit item 4)

Base: android-shell-8046 at f29c9d6564. Order agreed with Liu Kang (m8731): this header first, then Reply with the
strip, then reactions, one PR each.

## Finished means

1. A kept message with replyTo shows the iPhone's line over its bubble: "<who>: <gist>", "Original message is further
   back" or "Original message unavailable", by the iPhone's rules (Board.replyHead, replyGist, replyWords, dropSelfName),
   unit-tested with the iPhone's own cases (ChatReplyHeadTest).
2. A reply right under its original, or chained under another hidden reply to it, has no line on screen
   (repliesUnderOriginal), and TalkBack still hears "Answers <who>: <gist>." before the bubble.
3. Seen on the emulator (fixture --es show replies): each case, light and dark, 1.5x text; a chat with no replies draws
   no line; no crash. Evidence in android/evidence/answers-8046.

## Decisions

- Ported from ios/Kosmos/BoardLogic.swift (replyHead, replyGist, replyWords, dropSelfName, repliesUnderOriginal) and
  ChatView.swift (ReplyHeadLine, headFor, hiddenHeads), into Chat. Rows read: the rows shown (earlier pages included);
  olderLeft: the earlier pages' `before` once open, else the read's olderCount (headFor).
- TalkBack: the iPhone puts the words in the bubble's own label (one stop). Android's bubble text carries its links'
  entries and the Copy text action (slice C), which a replaced label would lose, so the line is its own stop before the
  bubble; a hidden line is a 1 dp line that only speaks (as #10364's label). Rejected: a contentDescription on the bubble
  (TalkBack reads it instead of the text and its links).
- Gist fallback: the iPhone names the first file; Android's rows keep no file names until slice E (Johnny), so a message
  with files and no words reads "a file". Rejected: "a message" for it (less true).
- Not here: the line on a pending (phone-sent) reply and pendingRepliesUnderOriginal (Android cannot send a reply until
  part 2), heads on file and way-through rows (Android draws those as one line), search (Android has none).
- ChatScreen gains `session` (default: the list row's, so other callers are unchanged), passed from ChatHost's poller,
  so an agent that has left the list still has its session name dropped from a gist (the iPhone always has it).
- The lines are worked out once per change of what they read, as a map by row id beside headsHidden (ChatView's
  hiddenHeads), not per row on every composition.
- The trailing-space trim before the ellipsis is trimEnd(isWhitespace), not a \\s regex: \\s is ASCII on the JVM the
  tests run on and Unicode on the phone (ICU), so a regex would pass the tests and differ on the device.

Weakest part: two TalkBack stops where the iPhone has one; not heard with TalkBack on. Would change my mind: a TalkBack
user finding the separate stop confusing, which would argue for folding it into the bubble once links are actions.

## Verified

- Gradle `:app:testDebugUnitTest :app:assembleDebug` through tools/queued-heavy.sh at cb53334438 (the last code change,
  2026-12-07 10:48 CST): TALLY 746 tests, 0 failures, 0 errors, 0 skipped; ChatReplyHeadTest 8, all passing.
- Emulator, same queued turn: each case in the replies fixture, light, dark and 1.5x; the hidden lines as 2 px speaking
  nodes before their replies; no line in a chat without replies; FATAL 0. android/evidence/answers-8046.
- Rebased onto android-shell-8046 at 96b4de158e (#10369 haptics merged), the patch unchanged line for line; Gradle
  rerun at d5ce292b47: TALLY 761 tests, 0 failures (the 15 more are #10369's), ChatReplyHeadTest 8 passing.
- Rebased again onto android-shell-8046 at 3bb6dddbbf (#10373, push on a chat's screen, merged), the patch unchanged
  line for line; Gradle rerun at 700ba1b5b5: TALLY 769 tests, 0 failures, ChatReplyHeadTest 8 passing.
- Not run: TalkBack switched on, a right-to-left language.
