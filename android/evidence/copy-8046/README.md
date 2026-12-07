# Copy text on a kept message (kosmos#8046 slice C)

Taken 2026-12-07 at challenge 3 (the commit after 96b530d6eb; see the commit log) on a read-only boot of the `moto-g-play-2024-api35` AVD (Android 15; port 5590), with the debug ChatFixtureActivity's conversation (`--es show conversation`, the default), now drawn under the app's own text size (AppTextSize) as MainActivity draws. Each menu was opened with a long press (`input swipe` held 900 ms).

| Shot | What it shows |
|---|---|
| light-agent-menu, dark-agent-menu | A long press on Dana's message: a menu with Copy text, in the chat's own colours, set off by an edge |
| light-copied, dark-copied | After Copy text: the system's clipboard preview reads "On it. I will send a first draft tomorrow morning." |
| light-mine-menu, dark-mine-menu | The same menu on the person's own kept message |
| light-link-menu, light-link-copied | A long press on the link in "The sources are at https://example.com/notes." opens the menu, and the link does not open (the focused window was the menu's, then the chat's). A plain tap on the same place opened Chrome (logged in the run) |
| light-held | The finger still down on Dana's message (`input motionevent DOWN`, 1.2 s, no UP yet): the menu is already up |
| light-tapped | A plain tap on a message opens nothing (the run's screen dump has no Copy text) |
| light-kosmos-pressed | A long press on a Kosmos line ("Dana started") opens nothing (likewise: the run's screen dump, not kept here, had no Copy text) |
| large-agent-menu, large-copied | Font scale 1.5: the menu's text scales with the chat's, and the clipboard preview ("**Draft ready.** It is in F..."; the text as the Mac holds it, Markdown marks included, as the iPhone copies it) |

The fixture draws every screen at the device's saved Kosmos text-size step (AppTextSize), so a reshoot on another device can differ by it.

Not driven on the device: TalkBack. Copy text is a custom action added to the bubble's own text element, which is otherwise as before this slice (nothing merged or cleared), so its links are exposed as they were: reasoned from the code, not measured. uiautomator shows the bubble as one TextView either way, so it cannot tell; the build has no Compose UI test support to assert it, and TalkBack was not driven on the emulator.
