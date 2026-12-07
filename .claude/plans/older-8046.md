# older-8046: earlier messages in the native Android chat (kosmos#8046 slice B)

Liu Kang m8525: after A (questions and permissions), B (older history), then C (Copy at least), then D.
Stacked on perms-8046 (A2, #10329), which is stacked on choices-8046 (A1, #10325): the same chat files, so B is built
on the code that lands first. Retargeted onto android-shell-8046 once A merges.

## Finished looks like

- Scrolling to the top of a chat whose Mac has more than the latest window (olderCount > 0) loads the page before it
  (`GET /api/agent/<s>/thread/older?before=<n>`, up to 200 rows), with "Loading earlier messages..." over the top,
  and the reader stays where they were as the rows land above.
- A failed page says why, with Try again, and nothing loads by itself until it is pressed; an answer that is not the
  range asked for (the conversation moved) starts the pages again once, then fails ("moved out"; Try again starts
  from the latest read).
- Messages that leave the latest window while the chat is open are kept (carryDropped) or fetched (fillGap), so
  nothing falls between the earlier pages and the latest read.
- The iPhone's rules (BoardLogic.swift's "Earlier messages" section) ported as pure steps in ChatLogic and
  unit-tested: olderRequest, readOlder, Earlier, shouldLoadEarlier, shouldAsk, startLoad, finishLoad, retryEarlier,
  resetEarlier, hasGap, gapRows, shownRows, carryDropped; the poller's load, fill and carry tested with a scripted Mac.
- Fixture screenshots (loading, failed, rows loaded) in android/evidence/older-8046; Gradle green through the queue.

## Decisions

- The reader's place is kept by an anchor step, as the iPhone's anchorItem: the first message on screen (never a day
  line, which a page ending on the same day moves) is put back at its offset with `requestScrollToItem`, asked in the
  composition that brings the rows, from the layout before them. The list's own key anchoring is not enough: at the
  top the first item is a day line (measured on the emulator: 74 px, then 13 px from the content padding; 0 px now).
  The iPhone's earlierLanding hold is for its UIKit list and is not ported.
  `requestScrollToItem` (foundation 1.7.3) moves the list at the next layout, not at once: two compositions before one
  layout both read the layout from before the first, so the step remembers its ask and the layout it came from, and a
  step that still sees that layout replaces the ask and undoes its count rather than adding to it. (An earlier version
  assumed the request remeasured at once; read from the 1.7.3 bytecode, it does not.)
  Its rule (which item is the anchor, and where it goes) is a plain function, `anchorMove`, tested in ChatAnchorTest;
  only the list calls around it are checked on the emulator alone.
  It runs on any change of the lines (a gap fill in the middle can change the key of the day line on screen), and it
  stops a fling still running when rows land above (kept: the place over the momentum; rejected: skipping it during a
  scroll, which loses the place exactly when a fast reader reaches the top).
  A page is asked for only from the screen, once the open has settled at the newest message and the top is on screen,
  read after a frame so a page that just landed (and pushed the top away) is not followed by another at once.
- Earlier pages reset when the chat is opened again (as a new ChatView on the iPhone). On Android a rotation recreates
  the chat and is such an opening (as slice A1 already treats it): the pages go and the chat opens at the newest
  message. Keeping them across a rotation would mean keeping the reader's scroll and follow state too, a change to the
  whole chat's rotation behaviour; deferred. Android has no delete of a Mac message (`ChatPoller.delete` removes only a
  phone-sent message the Mac does not hold), so the iPhone's delete reset (after a delete from this phone) does not
  apply. A conversation that gets shorter under open pages (a delete on the board or
  another phone) starts them again from the read, as a moved page does; the iPhone has no such guard. The cost: a reader deep in the
  pages loses their place (their message is gone with the pages, and the list keeps its index into the shorter lines).
  Carried rows take new ids when they leave the window (needed: a key twice is a crash), so anything a row had open
  (a permission card's Show details) closes as it slides out, and the anchor step reads that row as gone; the list's
  index keeps the place, as the rows stay at the same indexes.
  Rejected: dropping only the rows at or after the new olderCount, which is right only when the delete was in the latest
  window; a delete among the pages would leave a row twice or missing for the rest of the opening, and a read cannot tell
  the two apart. A delete on the Mac is rare (Android deletes no Mac message), so the rows are kept right over the place. Not covered: a
  delete in the pages' range that lands in the same read as a new message, or while a gap is pending (the count does
  not drop below the pages' end). Then the deleted message stays drawn and one message can fall into a hole until the
  chat is opened again or a page comes back moved. Only ids from the Mac would close it; the iPhone has the same gap.
- Carried rows take ids by their position (`carried|<pos>|`), as a page's rows do (`older|<start>|`): a read's own ids
  can repeat on another row in a later read, and a key twice in the list crashes on Android.
- The gap fill runs beside the read loop (the iPhone's fillGap is its own Task), started only by the loop's reads, so
  a Try again's or a press's read never waits on it.
- No search mode on Android yet: the iPhone's search guards are not ported.
- Out of scope: the main-only iPhone work, and the iPhone's debug sample pages and trace.

## Verified

- Gradle `:app:testDebugUnitTest :app:assembleDebug` through tools/queued-heavy.sh at fe0da66a3a (clean tree, the last
  code change; 2026-12-07 06:3x CST, after the 0.8.51 cut's suite step): TALLY 698 tests, 0 failures, 0 errors,
  0 skipped; 698 is the `@Test` count under app/src/test.
- Emulator (read-only moto-g-play-2024-api35, Android 15, port 5590, headless) in the same queued turn, at
  fe0da66a3a: opened at the newest message in light and dark; Message 401 at [393,245][677,281] before and after a
  page landed (light, dark) and after Try again (0 px); the failed line and Try again at the top, in view; every page
  to Message 1; a moved answer starts the pages again; a new message followed down with pages open; one fling of
  three swipes asks one page (`older before=400` once); large text; FATAL EXCEPTION count 0. Shots in
  android/evidence/older-8046 (28fc7d7ac6).
- Not run: a real Mac's earlier pages (the fixture's Mac is scripted; the rules are unit-tested against it).
