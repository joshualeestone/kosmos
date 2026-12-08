# tables-8046: Markdown tables and italics in the chat bubbles (kosmos#8046 slice H)

Read-only emulator (moto-g-play-2024-api35, API 35, port 5590, headless, no sign-in), the debug chat fixture's
`tables` show. Built at 41da491fda (on android-shell-8046 at 92c49856f6; Gradle 885/0). `run.sh <output folder>`
retakes every shot and checks each answer against the expected one (CHECKS_WRONG, a missing dump counted wrong).

| Shot | What it shows |
|---|---|
| tables.png | A narrow table between two lines of text (right-aligned and centred columns, bold and italic cells, *italic* in the text), and a five-column table too wide for the bubble, its wider column narrowed to a common level and the rest scrolled |
| tables-scrolled.png | The wide table after a sideways swipe: the bubble stays put, the table moves inside it |
| dark-tables.png | Dark mode |
| large-tables.png | Text at 1.5x: the cap and floors grow with it |

Checks, all as expected (CHECKS_WRONG 0, FATAL EXCEPTION 0): TalkBack's words for each table bubble are its rows
("Table: Draft, Pages, Ready. Draft: Short, Pages: 2, Ready: yes. ..."), on one node that starts with who and when
("Dana, 4:40 AM: ..."); no pipe or Markdown mark is read; the wide bubble stays within 78% of the screen; the same
swipe moves the wide table and not the narrow one (pixels compared inside the bubble only).

Not seen: TalkBack switched on (the words and the single stop are read from the layout dump), a real phone, a table
message still sending (its link actions are unit-tested through the link list).
