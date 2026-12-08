# more-8046: More in the reactions menu (kosmos#8046 audit item 8)

Read-only emulator (moto-g-play-2024-api35, API 35, port 5590, headless, no sign-in), the debug chat fixture
(`--es show reactions`), the app built at 087b6913b1 (Gradle 876/0). `run.sh <output folder>` retakes every shot and
prints each check with its expected answer. The fixture does not apply a reaction; it logs what each one sends, and the
script counts those lines.

| Shot | What it shows |
|---|---|
| menu.png | The long-press menu: the quick row (the person's 👍 marked), More last (a face with a plus, "More reactions"), Reply, Copy text |
| more.png | More's sheet: "Reactions" and Done over the board's 80, the person's 👍 marked ("Remove your 👍"), the rest "React with" |
| after-done.png | Done: the sheet closed, the chat as it was |
| after-pick.png | A pick (😀): the sheet closed; one reaction sent |
| after-double-tap.png | Two quick taps on one emoji: the sheet closed; one reaction sent |
| after-pick-back.png | A pick (😎) then Back at once: the sheet closed; the pick's one reaction still sent |
| keyboard-more.png | More opened while typing: the keyboard lowered first (mInputShown true before, false with the sheet open) |
| dark-more.png | Dark mode, the sheet open |
| large-menu.png, large-more.png | Text at 1.5x: More still in the menu; the sheet's emoji keep one size |

Counted from the fixture's log: a pick sends one reaction; two quick taps on one emoji send one (not on and off); a pick
then Back sends one. FATAL EXCEPTION in logcat: 0.

One run in two (the full run at 087b6913b1) found no message to long-press at the pick-then-Back step, though it still
counted one reaction; the step was then not testing what it says. The check after the double tap (the sheet gone) was
added for it, and the rerun (out7, same build) passed every step. Not explained beyond that.

A tap in the box closing the panel, and search opening over it, are run in emoji-8046.

Read from the code, not run: More opened over an open emoji panel (the panel stays, its place in the box kept); Reply chosen with the panel open (the box takes focus, which closes it); two picks in one
frame; the sheet staying open when its message leaves the screen (it is held by the chat, not the row).

Not seen: TalkBack switched on (its "More reactions" action is read from the code; custom actions do not appear in
layout dumps), a real phone. The double tap and the pick then Back ran with animations 10 times slower, so the second
tap landed while the sheet was still sliding; each still sent one reaction.
