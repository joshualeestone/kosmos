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

- The reader's place is kept by the list's own keys (a LazyColumn keeps its first visible item by key when rows are
  added above), not by an anchor step: the iPhone's anchorItem / earlierLanding hold exist for SwiftUI's list.
  A page is asked for only from the screen, once the open has settled at the newest message and the top is on screen,
  read after a frame so a page that just landed (and pushed the top away) is not followed by another at once.
- Earlier pages reset when the chat is opened again (as a new ChatView epoch on the iPhone). Android has no delete of a
  Mac message, so the iPhone's delete reset does not apply.
- No search mode on Android yet: the iPhone's search guards are not ported.
- Out of scope: the main-only iPhone work, and the iPhone's debug sample pages and trace.
