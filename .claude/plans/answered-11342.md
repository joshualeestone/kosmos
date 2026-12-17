# answered-11342: an answer that went but was not written still closes its buttons (kosmos#11342)

## Done when
- After an answer the computer says it delivered (or may have), that question's buttons do not come back, written down or not, on
  the board, the iPhone and Android.
- A newer question shows its own buttons. A plainly refused answer can be pressed again.

## Decided
- One change on the board, not one in each app. All three draw the buttons from a row's `options` and close them on the person's
  next row. When no row could be written, the board remembers the time and serves the rows up to it without `options`
  (dmServeRows, which both thread routes use). It also holds after a reload and on another device.
- "May have arrived" (unconfirmed) closes them too: a written row in that state does, and pressing again could send it twice.
- Kosmos's own automatic message closes nothing, as a written one closes nothing.
- Rejected: the same rule written into the page, the iPhone and Android. Three places to drift, and a reload would forget it.
- Rejected: writing the mark to disk. The disk is what just refused.
- Weakest premise: that a board restart right after is rare enough. The memory goes with it, and the buttons would come back.

## Checks
- server.unwritten-answer-11342.test.js: the real routes and the page's own rule. Red on main's code, and red for each part of the
  rule taken out in turn (automatic, refused, written, unconfirmed, another agent's, for ever).
- Not seen on a phone: the apps' rules are unchanged and read the same `options`.

## Review round 1 (blind, opus): no blocker, no warning, five nits
- Fixed: the time is kept under the name in any letter case. A test pins that the time the words went is what counts.
- So: Android has no answer buttons until PR #11341 merges; its code was read, and it draws them from the same `options`.
- Left: a question the board files late with an older time than the answer loses its buttons; it can be answered by typing.
- Left: a page that already holds the question among its loaded earlier messages keeps it until it reads them again. That needs 200
  newer messages with none from the person.
