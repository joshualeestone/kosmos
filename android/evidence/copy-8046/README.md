# Copy text on a kept message (kosmos#8046 slice C)

Taken 2026-12-07 at a56d684840 on a read-only boot of the `moto-g-play-2024-api35` AVD (Android 15; port 5590), with the debug ChatFixtureActivity's conversation (`--es show conversation`, the default). Each menu was opened with a long press (`input swipe` held 900 ms on the bubble).

| Shot | What it shows |
|---|---|
| light-agent-menu, dark-agent-menu | A long press on Dana's message: a menu with Copy text, in the chat's own colours |
| light-copied, dark-copied | After Copy text: the system's clipboard preview reads "On it. I will send a first draft tomorrow morning." |
| light-mine-menu, dark-mine-menu | The same menu on the person's own kept message |
| light-tapped | A plain tap on a message opens nothing |
| light-kosmos-pressed | A long press on a Kosmos line ("Dana started") opens nothing |
| large-agent-menu, large-copied | Font scale 1.5: the menu and the clipboard preview ("**Draft ready.** It is in F..."; the text as the Mac holds it, Markdown marks included, as the iPhone copies it) |
