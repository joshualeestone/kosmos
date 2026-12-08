# TalkBack reads a bubble as one sentence (kosmos#8046, TalkBack bubble read)

Taken 2026-12-07 21:31 to 21:38 CST at 5dd92cf55a on a read-only boot of the `moto-g-play-2024-api35` AVD (Android 15, port 5600, no account signed in), with the debug ChatFixtureActivity's conversation (`--es show conversation`). TalkBack 15.0 (Android Accessibility Suite, on the Play Store image) was turned on with `settings put secure enabled_accessibility_services`. The control is the same fixture built from android-shell-8046 at 382b6ac892 (this branch's change absent), on the same boot.

TalkBack was driven through the emulator console (`event mouse`), which TalkBack sees as a finger: `adb shell input` taps and swipes, and Alt plus arrow keys, did not move its focus on this image. The focus position in each shot was read from TalkBack's green focus box.

| Shot | What it shows |
|---|---|
| focus-bubble | A touch on "The sources are at https://example.com/notes." puts TalkBack's focus on the whole bubble |
| spoken-phrase | TalkBack's own "Copy last spoken phrase" after that focus: the system clipboard preview reads "Dana, 3:14 AM: The sources are at https: 2 Slashexamp..." (who, when, then the words, once; "2 Slash" is TalkBack's own reading of the address) |
| next-stop | One swipe right from the bubble lands on the next message ("Great. Cut the intro to two lines."): the "3:14 AM" line under it is not a stop, so the time is not heard twice |
| base-next-stop | The control: on the build without this change, the same swipe lands on the "3:14 AM" line first |
| talkback-menu | TalkBack's menu on the focused bubble offers Actions and Links |
| actions-copy-text | Actions holds Copy text (CopyMenu's custom action stays on the bubble) |
| links | Links holds https://example.com/notes (the link is still reachable on its own) |

`dump-branch.xml` and `dump-base.xml` are uiautomator dumps of the two builds with TalkBack on. Lined up by position, they differ only in this change: each bubble's TextView gains its label ("You, 11:02 AM: ...", "Dana, 3:14 AM: ..."), each time line under a run is still drawn but carries no text for TalkBack, and every clickable and focusable flag is as before. (The base dump also holds the search button from #10392, which this branch was not yet rebased onto when the dumps were taken.)

Notes:

- On neither build is the link its own swipe stop: Compose 1.7 offers a link inside text through TalkBack's Links menu, not as a separate item in the swipe order. This change neither adds nor removes that.
- A message inside a run says its own time ("You, 4:02 AM: Great. Cut the intro to two lines."), though only the run's last message draws a time line (4:30 AM), as the iPhone does.
- The pending bubble ("Can you also check the invoice dates?") has no label yet: out of scope here, a named follow-up.
- Two plain taps on the link (one before TalkBack took touches, one while a TalkBack dialog closed) opened example.com in Chrome on the emulator. example.com is a public documentation domain, nothing was signed in, and those shots are not kept.
- Taken before the branch was rebased onto android-shell-8046 at 818e29cd41 (Reply, reactions, the emoji picker and More). The rebase put the shell's reaction actions on the same CopyMenu call and its reaction pills between the bubble and the time line; the label, the cleared time line and the node they sit on are the same lines as at 5dd92cf55a. The read was not retaken after the rebase.
