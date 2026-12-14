# kosmos#8046 E1 follow-up: a long-press menu on the Android chat's file messages

Into `android-shell-8046`. Built on 20f204ea87 (after #10467), then carried onto 465aa69bf5 (after Kano's #10443 and
Sub-Zero's #10481) when Liu Kang called it (m9042). It no longer waits for dictation (#10460, parked on Josh; m9016).

## Carried onto 465aa69bf5

The tip changed CopyMenu (Kano's More: a sheet of the board's 80 reactions, opened from the quick row or a TalkBack
action; the bubble's spoken label) and the file branch (Sub-Zero's reply line above it). The review rounds' commits
did not replay through that, so the final change was ported once onto the tip:
- More goes with the reactions everywhere: last in the menu's quick row (QuickReactions' onMore) and as the action
  after the reactions, on the words and on every card.
- The bubble's spoken label (who, when, the words) is kept on a text message, with the menu's actions beside it.
- The reply line stays above the file message and outside the menu's area, as it is on a text message.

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

Known difference, kept: the iPhone hides Copy text only when the words are empty; Android also offers none for words of
only spaces and new lines, as its own `copyText` already does (review 1 N2).

Out of scope, noticed in review 1: the iPhone draws the reply line (ReplyHeadLine) above a FilesBubble row; Android's
file branch draws none. That is the reply slice's; told to Sub-Zero.

## The Android change

1. `Chat.copyTextOfFiles(r)` (ChatLogic): `ChatFiles.wordsShown(r.text, r.files)` when not blank, else null. Who.KOSMOS
   rows are never file rows (MessageRow's branch excludes them), so it needs no who check; tested anyway.
2. `Chat.menuItems(copy, reply, react)`: the items in the sheet's order (reactions, Reply, Copy text), each only where
   it applies, and `Chat.actionOrder` for TalkBack's order (Reply, reactions, Copy text); CopyMenu builds both the menu
   and the actions from them, so the JVM tests pin what is offered (review 1 W1). Before, `CopyMenu` gated the gesture,
   the actions and the menu on `text != null`, which would hide Reply and the reactions on a message with only files.
3. `CopyMenu`: offered when `menuItems` is not empty; Copy text item and action only when there is text; it hands its content the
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
custom actions, so "Actions available" on any card offers the reactions, then Reply (`Chat.cardItems`, the
iPhone's replyActionList order for a FilesBubble row). Copy text is only on the words
bubble, where its text is (filemenu review 2: on every card it read as copying the card). Repeating them on every
card is chosen over one element for the row, because the cards must stay separate buttons (each opens its own file).
Rejected: actions only on the first card (a person on the second card would not find them).

## Device-check list

- A long press on a card opens the menu and the file does not open; a tap opens the file.
- Where the menu appears on a message with several cards: at the finger, anchored to a zero-size point there (review 2
  W1; review 3 replaced an offset that flipped the menu above the whole message near the screen's bottom), in a
  left-to-right and a right-to-left layout, and near the bottom of the screen, where it flips to end at the finger. Not
  testable on the JVM (it is the menu's own placement).
- TalkBack on a card: Open, then Actions offers Reply and each reaction (no Copy text); on the words, Copy text too; on
  a card that takes no tap (a web page), the actions are still there.
- A message of only files from the agent: the menu has the reactions and Reply, no Copy text.
- The card's pressed look while the menu is open and the finger stays still (review 5: reasoned, it may stay until the
  finger lifts; no click fires).

## What the JVM tests cannot see

The wiring in the composables (CopyMenu building from `menuItems`, the cards carrying the actions, the long press
cancelling a card's tap) has no test: the app has no Compose UI test library, and adding one is a new dependency.
Those are on the device-check list.

## Weakest part

Whether TalkBack keeps custom actions set inside `clearAndSetSemantics` together with the card's own click action, and
how it words them; reasoned, not measured, until a device read.

## Validation

JVM tests (ChatCopyTest: copyTextOfFiles, menuItems, actionOrder); Gradle through `tools/queued-heavy.sh`; a control; the review
loop, stopping at 8 rounds unless a BLOCKER is open (Splinter's rule, m8812); full run-tests before the PR.

## Device check (Raiden, at cd494e557b)

Debug build on an API 35 emulator, no sign-in, no audio, through `tools/queued-heavy.sh`.

- Long press on a card: **pass.** The menu opens at the finger: its left edge follows the finger and is held at the screen's right edge, and its top is at the finger. Releasing opens nothing; a plain tap still opens the PDF viewer.
- Near the bottom: **pass.** The menu flips to end at the finger, not above the message.
- Agent file message with words: **pass.** It shows the quick reactions, Reply and Copy text. The web page card (no tap) also opens the menu.
- Pressed look: **measured.** The card stays pressed while the finger is held still under the open menu, and goes back on release with the menu still open. Kept: no click fires, and a link in a bubble behaves the same.
- Not done:
  - TalkBack's Actions list: a UI dump does not show custom actions, and adb under TalkBack was unreliable on that image.
  - Right to left: the developer setting did not take on the read-only image.
  - A message of only files: no fixture had one. Added since as `--es show filesonly` (debug only).

## After the port (review 7)

- A message of files with nothing to offer (the person's own, files alone) still takes a hold on a card, so it never
  opens the file; it opens no menu either (the iPhone's sheet always takes the long press).
- One TalkBack order within a file message: the words above the cards read the cards' order (the reactions, More,
  Reply) then Copy text (`Chat.filesWordsOrder`). A text message keeps Reply first.
- Noted, as it was before: a blank or whitespace-only agent message that can be answered now offers the reactions and
  Reply (no Copy text), as the iPhone's bubble sheet does.
- Device-check list: a hold on a card of the person's own files-only message opens nothing.

