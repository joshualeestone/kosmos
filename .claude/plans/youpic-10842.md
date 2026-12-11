# kosmos#10842: the person's own picture stops blinking in a direct message

Finished looks like: the person's picture beside their own messages stays put while messages arrive and the thread redraws (direct message and room), a picture changed or removed elsewhere shows in another open window without a reload by hand, and a test that fails on today's main.

Decisions:
- The board gives the picture a version (a hash of its bytes, x-picture-version) on HEAD and GET; a GET at that version may be kept for good, any other stays no-store. Rejected: the file's time and size (two same-size crops in one second on a whole-second disk share it, review 1), and the page's own counter (it restarts at 0 on every load, so a kept answer would be stale in another window).
- The page learns the version from its HEAD, and asks again every 60 seconds while visible and when the window comes back; nothing is redrawn when nothing changed.
- The iPhone app is unaffected: it asks without ?v and ignores the local cache, so it still gets no-store, and it holds the picture in memory between its 30-minute reads.
Weakest premise: not yet measured in a browser with a slow route; the server test proves the cache answers and the page test proves the address, and a browser check follows.

## Part 2 (12-11, Splinter 11:39: 0.8.60)
The slow-route look showed the blink is WebKit refetching a picture answered through the service worker (#8790) for each new image. Rather than change sw.js (it touches every page load over Kosmos+), the page fetches the person's picture once per version and every row draws a blob: copy, as agents' pictures already do (#9672). sw.js is untouched, so the old-Safari heal and installed workers are unaffected.
