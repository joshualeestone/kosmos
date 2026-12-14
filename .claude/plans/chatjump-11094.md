# kosmos#11094: the direct conversation jumps back up while Josh reads

Josh, 2026-12-14 10:11 CST: "the conversation keeps jumping back up randomly", in his conversation with Splinter
while replies carrying 1 to 4 files each kept landing (09:41 to 10:17).

## What was measured

- Device: a Mac running the Kosmos app, not the phone. board.log shows every Splinter reply from 09:36 to 10:18 held
  back from the phone because "a Mac in use showed it", and the phone's chat-open counters were last written at 09:08.
  The Mac app is a WKWebView on the Mac's own WebKit (floor macOS 13.5).
- The served page (0.8.60, da3b52ee02) has the same scroll code as main.
- On the real page (paintTalk, setThread, dmRow with picture attachments, previews served late), in Playwright's
  WebKit 26.5 and Chromium 151: no movement with the engine's scroll anchoring on, whether idle, on a reply landing,
  on the 5 s poll, or at the newest message.
- With anchoring off (overflow-anchor: none, the case of a WebKit without scroll anchoring), a reader parked back in
  the conversation moved 2,058 px (Chromium) and 340 px (WebKit) with no input, as the pictures above them loaded.
  A picture has no height until it loads; one above the reader that loads late pushes their message down, and they
  see older messages.
- Nothing in the page held the reader through a picture load; it relied on the engine. pinToBottom re-pins only a
  reader at the newest message, and setThread's anchor restore runs only at a repaint.

## The change

`holdFloorOnResize` (attached to both conversation boxes, the agent's and the room's) now:
- records, at every scroll by a reader who is not at the newest message, the first message that STARTS in view
  (falling back to threadAnchor's row when one message fills the view);
- on a picture's load or error inside the box (capture phase), puts that message back where it was with
  restoreThreadAnchor. Where the engine already anchored, this sets the same scrollTop and nothing moves.

Rejected: holding threadAnchor's row (the one cut off at the top). Its own picture sits below its words, so holding its
words let everything visible move by the picture (measured: 343 px). threadAnchor stays as it is for repaints (#1926).
Rejected: a ResizeObserver on every row (one observer per row per repaint, and it fires on far more than pictures).

## Weakest premise

That Josh's Mac app WebKit lacks scroll anchoring. It is inferred: the page could not be made to jump with anchoring
on, and the app supports WebKits back to macOS 13.5. If his WebKit anchors, this change is harmless but is not his fix,
and the next step is a numbers-only desktop shift recorder like the iPhone's chat-shift one (#7575).

## Checks

- docs/browser-checks/render-dm-picture-hold-11094.js: anchoring off and on; fails on origin/main (104 -> 2162 px).
- web.resize-floor.test.js lifts the anchor helpers the hold now reads.
