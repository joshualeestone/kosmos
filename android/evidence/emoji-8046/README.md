# emoji-8046: the emoji button and panel (kosmos#8046 audit item 8)

Read-only emulator (moto-g-play-2024-api35, API 35, port 5590, headless, no sign-in), the debug chat fixture, the app
built at 087b6913b1 (with More, on the reactions; Gradle 876/0). `run.sh <output folder>` retakes every shot and prints each check.

| Shot | What it shows |
|---|---|
| closed.png | The face inside the box, the one line centred beside it |
| open.png | The panel in the keyboard's place (keyboard down: mInputShown=false), the keyboard symbol in the face's place |
| picked.png | Two picks (😀 then 😄) at the end of the words |
| typing.png | The keyboard symbol tapped: panel gone, keyboard back (mInputShown=true), "ok" typed after the picks |
| tapped-box.png | The panel open, then a tap in the box: panel gone, the face back, keyboard up (mInputShown=true) |
| search-open.png | The panel open, then the magnifier: search takes the keyboard and the panel goes |
| back.png | After a pick at a moved cursor (🤗 before "ok") and a pick over a selection ("ok" replaced by 😎), Back pressed: the panel closed, the chat still open |
| dark-open.png | Dark mode, panel open |
| large-open.png | Text at 1.5x: the messages grow, the emoji keep one size, eight to a row |
| rotated.png | Landscape, panel open: the grid held to 40% of the screen's height, the conversation above it |
| rotated-3button.png | Landscape with the 3-button bar on the side: the box, the keyboard symbol and the send arrow keep clear of it |

The box's words after each step, as printed by run.sh (the fixture's draft is "Thanks, that looks right"):

- two picks: `Thanks, that looks right😀😄`
- typed: `Thanks, that looks right😀😄ok`
- cursor moved left twice, pick: `Thanks, that looks right😀😄🤗ok`
- "ok" selected, pick: `Thanks, that looks right😀😄🤗😎`

FATAL EXCEPTION in logcat: 0.

Not seen: TalkBack switched on (the labels are read from the layout dump), a real phone, a right-to-left language.
