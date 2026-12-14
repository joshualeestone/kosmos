# kosmos#8046 slice B: earlier messages in the native chat

Retaken 2026-12-07 06:36 CST at fe0da66a3a (challenge 17, the converged code) on a read-only boot of the `moto-g-play-2024-api35` AVD (Android 15; port 5590, never
kosmos718), through tools/queued-heavy.sh, from the debug-only `ChatFixtureActivity --es show earlier`: a real
ChatPoller against a fake Mac (no sign-in, no real Mac) whose conversation is 430 messages numbered from the oldest,
the latest 30 read as the window (a real Mac reads 200; 30 puts the top a few swipes away) and earlier pages served 200 at a time after a delay. Scrolled by swipes, stopped as
soon as the top showed. No crash in the log across the run.

| Shot | What it shows |
|---|---|
| light-opened | the chat opened at the newest message (Message 430), with nothing loaded above it (in light and dark the layout dump shows Message 429 on screen) |
| light-loading, dark-loading | at the top (Message 401, the window's first): "Loading earlier messages..." over it |
| light-landed, dark-landed | the page landed above (Message 400 now above): Message 401 at the same place, [393,245][677,281] before and after in the screen's own layout dump |
| light-start | scrolled back to Message 1: every page loaded, nothing more asked |
| light-failed | the first page refused by the Mac (`--ei fail 1`): its words and Try again at the top, in view |
| light-retrying, light-retried | Try again pressed: loading, then the page landed with Message 401 kept in place |
| light-moved-after | the first page answered as not the range asked for (`--ei moved 1`): the pages started again after the next read and loaded on |
| light-grow-end, light-grow-after | `--el grow 8000`, a message from Dana every 8 s, with an earlier page loaded and the reader back at the end: Message 432 newest, then 435 followed down |
| large-loading, large-failed | font scale 1.5 |

Not a shot: one fast fling of three swipes to the top asked for exactly one earlier page (the fixture logs each ask:
`older before=400` once), not a second one after the first landed.

Two defects were found from these shots and fixed before the last run: the reader's message moved up 74 px as a page
landed (the anchor was put at the top when a day line sat above it), then 13 px (the list's top padding counted
twice); and a failed page's line came in just above the screen. The last run (fe0da66a3a) measured 0 px in all three landings again: Message 401 at [393,245][677,281] before and after in light, dark and after Try again.

Not shown: a real Mac's earlier pages. The rules and the poller's loads, fills and carries are unit-tested in
`ChatEarlierTest` against a scripted Mac.
