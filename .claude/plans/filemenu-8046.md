# kosmos#8046 E1 follow-up: a long-press menu on the Android chat's file messages

Into `android-shell-8046` (tip 20f204ea87, after #10467). Built locally; not opened until dictation (#10460) is in (one
PR at a time, Liu Kang m8994).

## What finished looks like

- A long press on a message drawn as file cards (FilesBubble) opens the message menu: the quick reactions and Reply
  on the agent's own messages (where `answerable`), then Copy text when the message has words beyond its file names.
  A message with only files still offers the reactions and Reply, never an empty menu or a Copy of nothing.
- A long press on a card never also opens the file; a tap still opens it.
- TalkBack reaches the same actions from the cards and the words bubble.
- JVM tests pin what Copy copies and when the menu is offered; Gradle green through queued-heavy; a control turns them
  red; a device read (Raiden or Sub-Zero) of the long press and TalkBack actions.

## What the iPhone does (ios/Kosmos/ChatView.swift on origin/main, about line 2118)

The FilesBubble row carries the whole long-press sheet (`messageActions`): reactions and Reply when
`answerable(by:)`, Copy text with `text: Board.wordsShown(row.text, files:)` ("review 1: the words shown, none for files
alone"), Delete when `canDelete` (Delete is a later Android slice). One sheet for the whole row, not per card.
VoiceOver hears one summary (`filesSpoken`) with `replyActionList` as its actions.

## The Android change

1. `Chat.copyTextOfFiles(r)` (ChatLogic): `ChatFiles.wordsShown(r.text, r.files)` when not blank, else null. Who.KOSMOS
   rows are never file rows (MessageRow's branch excludes them), so it needs no who check; tested anyway.
2. `Chat.menuOffered(copy, reply, react)`: any of the three. Today `CopyMenu` gates the gesture, the actions and the
   menu on `text != null`, which would hide Reply and the reactions on a message with only files.
3. `CopyMenu`: offered on `menuOffered`; Copy text item and action only when there is text; it hands its content the
   actions as a list (`CustomAccessibilityAction`s) so a card that clears and sets its own semantics can carry them.
   The text row keeps its bubble's actions exactly as today (wrapped back into `Modifier.semantics`).
4. MessageRow's file branch: the words bubble and the cards inside one `CopyMenu` keyed on the row; the actions on the
   words bubble when there is one, and on every card (set inside each card's `clearAndSetSemantics`, so they are not
   cleared). The reaction pills stay under the cards, outside the menu's area.

## Gesture

`longPressFirst` runs on the Initial pass and, once held, consumes the rest of the press, up included, so the card's
`clickable` sees its tap cancelled (the same path that keeps a link in a bubble from opening). A tap is left alone.
Reasoned from the code; on the device-check list.

## TalkBack

Each card is one element (cleared and set) and a button that opens the file; the menu's actions are added to it as
custom actions, so "Actions available" on any card offers Reply, the reactions and Copy text. Repeating them on every
card is chosen over one element for the row, because the cards must stay separate buttons (each opens its own file).
Rejected: actions only on the first card (a person on the second card would not find them).

## Weakest part

Whether TalkBack keeps custom actions set inside `clearAndSetSemantics` together with the card's own click action, and
how it words them; reasoned, not measured, until a device read.

## Validation

JVM tests (ChatCopyTest: copyTextOfFiles, menuOffered); Gradle through `tools/queued-heavy.sh`; a control; the review
loop, stopping at 8 rounds unless a BLOCKER is open (Splinter's rule, m8812); full run-tests before the PR.
