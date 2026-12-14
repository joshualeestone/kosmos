# TalkBack reads a message on its way as its kept row will be (kosmos#8046, pending bubble read)

Taken 2026-12-08 05:47 to 05:49 CST at afbe2970f3 (the commit after it changes one KDoc) on a read-only boot of the
`moto-g-play-2024-api35` AVD (Android 15, port 5600, no account signed in), with the debug ChatFixtureActivity's
`--es show replying` thread: one phone-sent reply the Mac has taken ("Yes, the printer has it.", Taken, so shown as
sent) and one it refused ("About that old quote", Failed). TalkBack 15.0, turned on with
`settings put secure enabled_accessibility_services`, driven through the emulator console (`event mouse`) as in
android/evidence/bubbleread-8046.

| Shot | What it shows |
|---|---|
| focus-sent | A touch on "Yes, the printer has it." puts TalkBack's focus on the whole sent row (SentRow's Box, which merges the bubble) |
| spoken-sent | TalkBack's "Copy last spoken phrase" after that focus: "You, 9:18 AM: Yes, the printer has it." The words are said once, inside the label, not again after it |
| next-stop | One swipe right from it lands on the next reply line ("Original message is further back"): the "9:18 AM" line under it is not a stop |
| focus-failed | A touch on "About that old quote" focuses the failed row |
| spoken-failed | Its phrase: "You: About that old quote. Button": no time (it was not sent), and still a button (a tap tries again) |

`dump-branch.xml` is a uiautomator dump with TalkBack on: the sent bubble's text carries "You, 9:18 AM: Yes, the
printer has it.", the failed one's "You: About that old quote", and the sent row's time line carries nothing for
TalkBack.

Notes:

- The question this read settles is the plan's weakest part: the bubble is merged into SentRow's clickable Box, so
  the Box's one element holds both the label and the drawn words. TalkBack speaks the label only.
- No control build: what is read is the label itself, which the base has none of (#10443 left pending bubbles
  unlabelled).
- The failed line ("Not sent. Tap to try again."), the Mac's reason and Send as a new message are their own stops, as
  before; they were not re-read here.
- One Back key press during the run closed the fixture, which was opened again; nothing else on the device was used.
