# waypill-8046: the Android way-through pill opens the agent's chat on the board (kosmos#8046)

## Why

Liu Kang's #8046 audit (comment 7519292371, slice 3): on the iPhone a way-through row for a file the phone cannot draw,
or for unsent words, is a pill that opens this agent's chat on the computer's board (ChatView.swift WayThroughRow, given
`openOnBoard` only when the row is not asked). On Android the same row was plain centred text and a tap did nothing,
although the chat already had `onOpenBoard` wired (AgentsHost.kt, `poller.chatHandedBack`), used only by the failure
screen. Liu Kang assigned this slice (m9070): a button through the existing onOpenBoard, a TalkBack role and spoken
label in the iPhone's words, unit tests for the tap and the label. Kept local until he calls it (order: filemenu,
pendread, tables, dictation, then this).

## What changes (android/ only)

1. `Chat.wayShown`, `Chat.wayThroughOpensBoard`, `Chat.wayThroughSpoken`, `Chat.wayThroughNameAt`,
   `Chat.opensElsewhereMark` (ChatLogic.kt): which rows are buttons (a file, unsent words), what TalkBack says (the
   iPhone's wayWords, verbatim), where the agent's name is marked, and the arrow drawn for "opens elsewhere".
2. ChatScreen.kt MessageRow: such a row is the iPhone's pill (card fill, the iPhone's light-only hairline edge
   `pillStroke`, words aligned to the start, the name semibold in the asked colour, then the arrow), clickable with the
   Button role, TalkBack's name set once with `clearAndSetSemantics` after the click, tap area at least 48dp while the
   drawn pill keeps its own height. Questions and permissions stay plain text with no action (kosmos#8952).
3. `onOpenBoard` is a required parameter of Conversation and MessageRow, so a missing hookup does not compile.
4. ChatWayThroughTest: the rule, the iPhone's words, the name range, the palette edge, and a source scan of the wiring.

## Rejected

- Drawing question and permission rows as pills too (the iPhone does): wider than the assigned slice; stays with audit
  item 3.3 for later.
- A Robolectric Compose UI test for the click: the suite has no Compose test rule; adding the dependency is wider than
  this slice. The wiring is checked by source scan, and two mutations (name dropped, click emptied) turned it red.
- An icon resource for the board mark: the arrow character needs no asset and is kept out of TalkBack's name.

## Weakest premise

That TalkBack reads the clearAndSetSemantics node once as "<words>, Button". It follows Compose's semantics merge rules
and three reviewers agreed, but it was not heard on a device: no emulator ran for this slice.
