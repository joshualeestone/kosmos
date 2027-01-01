# bigtable-12088: a touch deep in a long message reaches it (kosmos#12088)

## Problem
With TalkBack on, a touch on a very tall chat message near its foot gave it no focus (card: the 83-row table). Measured:
not the table, the links or the label length; any message works until the touch lands about 8,000 px below the bubble's
top. TalkBack's verbose log shows the hover on the scrollable list, not the message. A plain tap (TalkBack off) on a link
there did nothing too (Chrome stays closed; on a 20-row table the same tap opens it).

## Cause
`Bubble`'s frame is `clip(shape)`; when it draws the tail, the shape's corners differ (4 dp against 18 dp). A point that deep
misses that clip's hit test, so the hover falls through to the list. Measured on throwaway emulator builds with TalkBack: the bubble
without the clip, and the same clip with four equal 18 dp corners, both take focus there (the link tap was not tried on
the equal-corner build).

## Change
- android/app/src/main/java/io/kosmos/app/chat/ChatScreen.kt: the frame is `background(color, shape)`, no `clip`. The
  content is inside the padding (14 dp across, 10 dp down), so nothing reaches the corners a clip would cut.
- Debug fixture (`ChatFixtureActivity`): `sizedtable` (`--ei rows`, `--ei words`, `--ez links`) and `tallplain`
  (`--ei lines`), the cases used to find the cause.
- android/app/src/test/java/io/kosmos/app/chat/ChatBubbleTouchTest.kt: reads `Bubble` and fails if one of the usual
  clip modifiers (clip, clipToBounds, graphicsLayer, Surface, shadow) returns to it or its background stops drawing the
  shape (measured: it fails with the clip put back). A clip a caller passes in through `actions` is not read.
- android/evidence/deeptouch-12088: run.sh (its own read-only emulator, TalkBack on, one real touch per fresh launch,
  Back touched first as the control), focusbox.py, README with the before/after table.

## Not changed
- `AgentCard` (questions, permission cards) keeps its clip: its corners are equal. The equal-corner clip was measured not
  to miss on a modified Bubble, not on `AgentCard` itself.
- Without the clip, a glyph that paints beyond its line (a stacked accent) is no longer cut at the bubble's edge, and the
  corner areas outside the rounded shape now take touches for the bubble. Both accepted: neither hides content.
- Other clips in the chat are small (pills, buttons, file cards) and cannot be that tall.

## Proof
- run.sh: before the fix, the link tap at the foot of the 83-row table stays and four TalkBack cases miss (the 20-row
  tap and the 60-line TalkBack control pass; CHECKS_RUN=7 CHECKS_WRONG=5); after, CHECKS_RUN=7 CHECKS_WRONG=0.
- Screens (TalkBack off; conversation, tables, bigtable, replies, reactions, tall): three identical, three differ in about
  100 anti-aliased corner pixels; a control pair of different screens differs in 1.2 million.
- `./gradlew :app:testDebugUnitTest --rerun-tasks`: 112 files, 1258 tests, 0 failures.

## Weakest premise
That the uneven-corner clip misses because Compose tests it as a path: measured is only that uneven corners miss and equal
ones do not. Not tried on a real phone.

## Decided in review
- The plan keeps the name bigtable-12088.md without a timestamp, as the sibling plans in .claude/plans do (round 2
  CONVENTION, kept).
- focusbox.py decodes PNG filters in pure Python and takes a few seconds a screenshot (round 1 NIT, kept: no Pillow
  needed).
- The commits were squashed into one whose subject follows `<branch> -- <message>` (round 2 CONVENTION).
