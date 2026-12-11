# TalkBack says who and when on a message with files (kosmos#8046, fileslabel)

Taken 2026-12-09 04:09 to 04:13 CST at 5cfc7d5175 on a read-only boot of the `moto-g-play-2024-api35` AVD
(Android 15, port 5600, no account signed in), through queued-heavy, with the debug ChatFixtureActivity.
5cfc7d5175 was on the branch before its rebase onto the shell tip 4ef8187ad7 and is no longer an ancestor; the
read was not repeated after it, and ChatFilesLabelTest checks the same placement on the rebased code. Cases:
`--es show files` (Dana's message "Here are the files." with three cards) and `--es show filesonly` (the same three
cards, no words). TalkBack 15.0, turned on with `settings put secure enabled_accessibility_services`, its focus moved
by a held touch and a right swipe sent through the emulator console (`event mouse`), as in
android/evidence/pendread-8046.

| Shot | What it shows |
|---|---|
| focus-words | `files`: a touch on "Here are the files." puts TalkBack's focus on the words bubble |
| next-after-words | One swipe right from it lands on the first card: nothing between the label and the cards is a stop |
| focus-lastcard | `files`: focus on the last card (installer.apk) |
| next-after-cards | One swipe right from it lands on "Message Dana": the "4:31 AM" line under the cards is not a stop |
| fo-focus-first | `filesonly`: focus on the first card, which carries the message's label before its own words |
| fo-next-after-cards | `filesonly`: from the last card one swipe lands on "Message Dana", as above |

`dump-files.xml` and `dump-filesonly.xml` are uiautomator dumps with TalkBack on:

- `files`: the words bubble's text node carries "Dana, 4:31 AM: Here are the files. 3 files" (no comma after the
  words' own stop), and each card only its own name and size.
- `filesonly`: no words bubble; the first card carries "Dana, 4:31 AM: 3 files. Newsletter December.pdf, PDF ·
  2.3 MB", the other two only their own.
- In both, the "4:31 AM" line under the cards has no TalkBack text.

Not measured here:

- TalkBack's speech itself. "Copy last spoken phrase" (used for pendread-8046) did not come up on this run, and
  TalkBack writes no speech to logcat. What TalkBack would say is read from the focused node's description in the
  dump. The same Text-with-description shape was heard spoken once, label only, in android/evidence/bubbleread-8046.
- The cards' Actions list (Reply, the reactions) under TalkBack. The code keeps them inside each card's cleared
  semantics, unchanged by this branch except for the description; the filemenu-8046 device read covers them.
- A not-sent message with files: the fixture has none. Its label is covered by ChatLogicTest.
- Right to left.
