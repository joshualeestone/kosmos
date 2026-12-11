# tables-8046: Markdown tables and italics in the chat bubbles (kosmos#8046 slice H)

Read-only emulator (moto-g-play-2024-api35, API 35, port 5590, headless, no sign-in), the debug chat fixture's
`tables`, `tablesending`, `bigtable` and `linkssheet` shows. Built at fc23bf2d2f (tablelinks-8046, on
android-shell-8046 at ce388fdc72, the waypill change; Gradle 918/0, ChatTableLinksTest's 5 among them). `run.sh <output folder>` retakes every shot and checks each answer against the expected one
(CHECKS_WRONG, a missing dump counted wrong).

| Shot | What it shows |
|---|---|
| tables.png | A narrow table between two lines of text (right-aligned and centred columns, bold and italic cells, *italic* in the text), and a five-column table too wide for the bubble, its wider column narrowed to a common level and the rest scrolled |
| tables-scrolled.png | The wide table after a sideways swipe: the bubble stays put, the table moves inside it |
| dark-tables.png | Dark mode |
| large-tables.png | Text at 1.5x: the cap and floors grow with it |
| tablesending.png | A table message still sending (faded, under the failed one) |
| bigtable.png | The last of six maximum-size tables (10,000 characters each, about sixty links each), scrolled to its end |
| linkssheet.png | tablelinks-8046: that table's links in their sheet, each its own stop ("Open link 1 to x.example", ...), under "Links" and Done |

Checks, all as expected (CHECKS_WRONG 0, FATAL EXCEPTION 0):
- TalkBack's words for each table bubble are its rows ("Table: Draft, Pages, Ready. Draft: Short, Pages: 2, Ready:
  yes. ..."), on one node that starts with who and when ("Dana, 4:40 AM: ..."); no pipe or Markdown mark is read.
- The wide bubble stays within 78% of the screen; the same swipe moves the wide table and not the narrow one (pixels
  compared inside the bubble only).
- A table message still sending is one stop: its words are on the long-pressable row (on Compose's stand-in child of
  exactly the row's bounds, which TalkBack reads as the row's), and its words start with who ("You: ...", or
  "You, 4:02 AM: ..." once it has failed), as the sending label does for a plain message.
- Six maximum-size tables add 14 ms to the first draw over the two small tables (733 against 719 ms, fastest of three
  launches each; the check allows them to add at most 500 ms). Scrolling through them and back: 557 frames, 50th
  percentile 22 ms, 90th 34 ms. They hold about sixty links each, more than Android's 31 custom actions for one
  element (the run at 123d5fce3b crashed at exactly 32): since tablelinks-8046 they are one action, "Links in this
  message", whatever their number.
- tablelinks-8046: the links sheet lists the table's links, each its own stop ("Open link 1 to x.example", "Open link
  2 to x.example"), and Done closes it (no link stop left after the tap).

The italics check reads only that the marks are gone from the words; that they are drawn slanted is in the shots.

Not seen: TalkBack switched on (the words and the single stop are read from the layout dump), a real phone, custom
actions (a layout dump does not list them). The fixture's linkssheet show draws the sheet itself, so the device run
shows how it looks and reads, not that the bubble's action opens it: that path, the action on the one stop of a sent
and of a sending table message, the sheet it opens and the link a tap opens, is tested in ChatTableLinksTest
(Robolectric, the chat's own semantics tree).
