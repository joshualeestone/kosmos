# Copy text on a kept message (kosmos#8046 slice C)

Taken 2026-12-07 at challenge 1 (the commit after c1b43f4f70; see the commit log) on a read-only boot of the `moto-g-play-2024-api35` AVD (Android 15; port 5590), with the debug ChatFixtureActivity's conversation (`--es show conversation`, the default), now drawn under the app's own text size (AppTextSize) as MainActivity draws. Each menu was opened with a long press (`input swipe` held 900 ms).

| Shot | What it shows |
|---|---|
| light-agent-menu, dark-agent-menu | A long press on Dana's message: a menu with Copy text, in the chat's own colours, set off by an edge |
| light-copied, dark-copied | After Copy text: the system's clipboard preview reads "On it. I will send a first draft tomorrow morning." |
| light-mine-menu, dark-mine-menu | The same menu on the person's own kept message |
| light-link-menu, light-link-copied | A long press on the link in "The sources are at https://example.com/notes." opens the menu, and the link does not open (the focused window was the menu's, then the chat's). A plain tap on the same place opened Chrome (logged in the run) |
| light-tapped | A plain tap on a message opens nothing |
| light-kosmos-pressed | A long press on a Kosmos line ("Dana started") opens nothing |
| large-agent-menu, large-copied | Font scale 1.5: the menu's text scales with the chat's, and the clipboard preview ("**Draft ready.** It is in F..."; the text as the Mac holds it, Markdown marks included, as the iPhone copies it) |

Not driven on the device: TalkBack. The bubble is one merged element with Copy text as a custom action and More as its long-press action, set as the phone-sent bubble's; the build has no Compose UI test support to assert it, and TalkBack was not driven on the emulator.
