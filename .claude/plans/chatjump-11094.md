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

`holdFloorOnResize` now keeps the reader's place in the direct conversation:
- the place is the first message that STARTS in view, held by where its words start (falling back to threadAnchor's
  row when one message fills the view);
- it is read at a scroll that moved the box, at the end of every repaint (setThread, paintThreadInto), and when a
  scroll event says the reader just left the floor and no place has been read yet;
- a scroll event that finds the box where the hold last read or put it does not re-read it: that is the hold's own
  restore arriving late, and a picture can take its height before its load event (1 red run in 4 under load before);
- on the load or error of any picture in the box (capture phase), the held message is put back if it is off its place
  by a pixel or more, and nothing is written when it is not (a write mid-scroll can stop a trackpad's momentum).
  Rejected: acting only on pictures above the held message. Measured: the held row moved 1,029 px with the only
  event after it a picture BELOW it loading, so something above can take its height with no load event of its own.
- a picture's load that finds the box moved since the hold last read or put it (the reader is scrolling and their
  scroll event has not run) reads the new place instead of putting back the old one.
- the place is read with one bounding-rect read per scroll (the rows share an offsetParent), and a box with no rows
  returns at once.
Scope: rows stamped data-mid are held, which is both the direct conversation (dmRow) and a project room (pjRoomRow
stamps data-mid too, #3743), since paintRoom attaches the same hold and paintThreadInto re-reads the place. Measured with
the check's room arms, anchoring off: on origin/main the post moved from 178 px to 3,631 px; on this branch it stays.
(I first wrote that room rows carry only data-post and filed kosmos#11096 for the room; that was wrong: data-post is on
the reaction strip inside a row.)

Rejected: holding threadAnchor's row (the one cut off at the top). Its own picture sits below its words, so holding its
words let everything visible move by the picture (measured: 343 px). threadAnchor stays as it is for repaints (#1926).
Rejected: a ResizeObserver on every row (one observer per row per repaint, and it fires on far more than pictures).

## Weakest premise

That Josh's Mac app WebKit lacks scroll anchoring. It is inferred: the page could not be made to jump with anchoring
on, and the app supports WebKits back to macOS 13.5. If his WebKit anchors, this change is harmless but is not his fix,
and the next step is a numbers-only desktop shift recorder like the iPhone's chat-shift one (#7575).

## Checks

- docs/browser-checks/render-dm-picture-hold-11094.js: anchoring off and on; fails on origin/main (the message moved
  from 104 px to 2,162 px, 2,058 px).
- web.picture-hold-11094.test.js: each rule broken on its own (picture above, below or inside, not a picture, reader at
  the floor, a repaint reading the place before the scroll event); five mutants each caught (no hold, no write guard, no floor re-read, no mid-scroll
  re-read, no re-read after paintThreadInto's restore).
- web.resize-floor.test.js lifts the anchor helpers the hold now reads.

## After the first CI run (2026-12-14 afternoon)

- CI red on Linux: a picture took its height after its load event, and no later event came, so the held message ended
  345 px off. The hold now also watches each picture's size (one ResizeObserver per box, pointed at the pictures right
  after each write). Only a CHANGE in a picture's height counts: the report every picture gets when watching starts
  ran the hold at each repaint and broke render-dm-earlier-5841 (#6086).
- A box shown again after being hidden reads the reader's place when it gets its height back.
- The browser check runs every arm at 400 and 450 px (450 reproduces the Linux failure on a Mac), in Chromium and, from
  its own run_one line, WebKit (400 px only). WebKit on origin/main moved the message 679 px and the room post 856 px.

## Known limits, deferred in review

- readerAnchor walks the rows from the top on each scroll that moves the box: a few hundred offsetTop reads on clean
  layout. A binary search was not worth the risk.
- A programmatic jump (scrollIntoView) followed in the same frame by a picture growing, before the scroll event: the
  hold reads the new place and does not restore the old one, so that one picture can move the reader, as on main.
