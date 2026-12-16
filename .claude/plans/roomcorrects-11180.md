# roomcorrects-11180: a corrected post is marked in the iPhone and Android rooms

Card: kosmos#11180. Server side: kosmos#11171 (PR #11184), whose room rows carry `corrects` on the later post and
`replacedBy` on the earlier one, and whose room page draws the marks this card brings to the phones.

## What the phones do (the page's words)

- Earlier post (`replacedBy`): "Replaced by a later message" above its own words, which stay. A jump to the later post
  when that post is loaded here (VoiceOver and TalkBack hear "Replaced by a later message. Go to it"), the words
  alone when it is not.
- Later post (`corrects`): "Corrects:" and the earlier post's gist (pjReplyGist) as a jump ("<gist>, the earlier
  message this corrects. Go to it"); "Corrects an earlier message" alone when the earlier post is not loaded.
- An id is used only when it is a message id (`m` + digits) and not the post's own; anything else is no mark.
- Copy (iPhone) and the post's spoken sentence (Android, Rooms.spoken) take the post's own words only.

## Files

- ios/Kosmos/BoardRoom.swift: RoomRow.corrects / replacedBy, parsed with correctionId; the words.
- ios/Kosmos/RoomView.swift: the room hands the bubble the loaded targets; RoomBubble.correctionMarks above the words;
  each jump an accessibility action; the do-nothing default double-tap when a mark is a button.
- ios/Kosmos/ProjectsView.swift: KOSMOS_SAMPLE_CORRECTS=1 sample (Debug sample room only).
- ios/LogicTests/room/main.swift: parse, words, page words, wiring.
- ios/KosmosUITests/RoomCorrectsUITests.swift (+ ios/tools/ui-sample.sh): both marks and a plain-room control.
- android/.../board/RoomsLogic.kt: Row.corrects / replacedBy, correctionId, words, gist, targets.
- android/.../rooms/RoomsScreen.kt: CorrectionMarks above the bubble; the jump scrolls the room list.
- android/.../RoomsLogicTest.kt: parse, words, spoken words unchanged, page words.

## Weakest premise

The page's aria-label words are copied, and each phone's test reads web/index.html, so a wording change there fails
here. If the page's mark markup moves to another shape, those checks fail rather than pass silently.

## Done

Both phones show both marks, light and dark, seen in screenshots (iPhone sample room; Android emulator).

## Review 1 (Opus): what changed and what did not

- Fixed (MAJOR): a post whose only jump is a mark kept the do-nothing double-tap but lost "Open <name>'s chat" for
  VoiceOver; the action is offered again (as kosmos#9424 review 3 did for Also answers), and the suite checks it.
- Fixed: the iPhone pin strip marks a replaced pinned post ("Replaced by a later message:", italic), as the board's
  strip does; both phones draw Corrects before Replaced, the page's order; Android's jump place is Rooms.jumpIndex,
  tested with posts on their way; Android's page-words check fails when the page is not found, and checks the Corrects
  string; Android cuts a long gist with an ellipsis; the iPhone's unlinked Replaced line uses the linked one's colour;
  a Copy check that could not fail was dropped.
- Not changed: Android's jump scrolls without a flash or a TalkBack announcement. Android's room has no reply jump or
  flash to reuse yet; a flash there is its own piece of work, not this card's. Rejected moving RoomCorrectsUITests to
  the other CI half: ui-sample.sh's newest note (kosmos#10582) has 1/2 as the lighter half.

## Review 2 (Sonnet): no BLOCKER, no MAJOR

- Fixed: the UI test's plain-room control matches the marks' whole phrases, not the bare word "Corrects"; the scroll
  for the second design shot asserts the earlier posts are in view before keeping it.
- Kept: Android's jump without a flash (as recorded under review 1); the iPhone's correction action names carry no
  gist, which the post's combined label already reads (cosmetic).

## CI (PR #11203)

- The UI test's scroll for a second design shot timed out on CI's UIKit-list arm ("Failed to swipe down ... Timed out
  while evaluating UI query", 405 s on each of two tries), which also pushed the first run's ui 1/2 half past its
  75-minute limit. The scroll and both design shots are out of the CI test; the label checks, which passed on CI,
  stay. The card's screenshots were taken by hand (6, light and dark, both phones).
- The Android build failed twice on Maven Central 429 Too Many Requests (no Gradle cache in that workflow); not this change.
