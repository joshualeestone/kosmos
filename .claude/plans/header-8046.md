# header-8046: the chat header's status line and the "is working" line (kosmos#8046 slice D)

Liu Kang m8682: D is items 5 and 6 of the #8046 audit (comment 7470672658), both read from data the Agents list already has.
Stacked on rotate-8046 (#10357), the newest of my stack.

## Finished means

1. Under the agent's name the chat header shows the same status word the iPhone's DM header shows (Board.toneWord), in
   its tone's colour (asked amber, needs-you red, otherwise grey, semibold when it asks for the person); when the chat has
   stopped answering (three failed reads) the plain status word in grey, as the iPhone's "lost". An agent gone from the
   list shows the name only. Unit-tested as rules (Agents.toneWord, Agents.chatHeader).
2. While the agent is working (and the chat is answering), "<dots> <name> is working" shows at the foot of the
   conversation, over room the list always keeps, so its coming and going moves no message; the capsule sits above it.
   TalkBack hears the words. Seen on the emulator in light and dark, working and not, at large text.
3. Gradle tests and build pass through the queue; challenge loop converges.

## Decisions

- **Star and profile left out of D** (audit item 6's other half). Android has no stars read (AgentsLogic lists them as
  not ported) and no profile page, so neither is "data the list already has". Rejected: a star that cannot know its state.
  Would change my mind: Liu Kang or Josh saying D includes them; then they are a slice of their own (stars read + save).
- **The working line is a strip over the list's foot, not a list row.** The iPhone's current list (uikitList) draws it as
  WorkingStrip, a zero-height frame at the foot drawn upward over reserved room. A new LazyColumn row would change the
  last index that B's and the rotation's scroll rules read (atEnd, lastShown, toTheEnd, the saved place). Weakest part:
  a reader scrolled up sees the line over the messages behind it (as on the iPhone, with a fade under it).
- **Dots: SweepDots, small, still under reduced animation.** Josh's ruling: the app's dots are the only animated dots.
- **An agent gone from the list shows its name only.** The iPhone falls back to the agent as tapped and keeps its last word;
  Android's chat has only the live row, and a word kept from before would be a stale claim. Rejected: carrying the tapped
  row into the chat. Would change my mind: a gone agent's chat staying open long enough for the word to matter.
- **The working line's dots are SweepLogic's dots drawn in Compose (SweepRing)**, not the SweepDots view: an interop view
  is hit-tested and keeps a drag that starts on it, and the strip floats over the list. Same dots, same rule (Josh's).
- Colours: the iPhone's askedWord and dangerWord pairs (AgentsView.swift Palette), added to ChatPalette.

## Not in scope

The iPhone's dots hiding while the end-pull's dots show (Android has no end pull). Johnny's E1 (chatfiles-8046) touches
ChatHost's params too; told him which lines.

## Verified

- Gradle `:app:testDebugUnitTest :app:assembleDebug` through tools/queued-heavy.sh at 30272b0ae0 (the last code change,
  2026-12-07 08:4x CST): TALLY 735 tests, 0 failures, 0 errors, 0 skipped.
- Emulator, same queued turn (read-only Android 15 AVD, port 5590): every status word in light and dark, the lost chat,
  no row, the working line only while working, the newest message unmoved by the line, a tall newest message followed
  above the line with no capsule, the capsule above the line, large text; FATAL 0. android/evidence/header-8046.
- Not run: TalkBack switched on, a drag starting on the dots, Reduce Motion.
