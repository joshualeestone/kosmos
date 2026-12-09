# voicelinks-10605: iPhone chat, a message's links reachable with VoiceOver in one action, sending and failed rows too

## Why

kosmos#10605 (measured from source on main 2665604a41): a chat bubble offers one "Open link N to host" VoiceOver
action per link, so a message with a 60-link table has 60 actions and Reply under them all; a message still sending or
failed offers no link at all. The Android chat (kosmos#8046, tablelinks) answers this with one "Links in this message"
action that lists them. Liu Kang (m9342): mine, local only, no PR into main until the Android queue is through and he
says so; match the Android final shape and wording.

## What changes (ios/ only)

1. `Board.LinkChoice`, `Board.messageLinkChoices(text, preview:)` (BoardLogic.swift): the list the bubble already built
   inline (message links numbered when more than one, named by host; then the preview card's address unless a message
   link already opens that site), moved where LogicTests can pin it. `Board.linksActionName`.
2. ChatView.swift: `messageLinkActions` (one link: its own Open action as today; more than one: one action named
   `Board.linksActionName`) and `messageLinksList` (a confirmationDialog with one button per link, each a VoiceOver stop).
   ChatBubble uses both; PendingBubble (sending or failed) gets the same, from its words.
3. LogicTests: the names, numbering, order, the card rule, a 60-link table.

## Open until Sub-Zero's Android PR (after the 0.8.55 cut)

- Whether one link keeps its own Open action or also goes through the list; the exact list title and item words.

## Rejected

- Keeping one action per link and only moving Reply first: a 60-link message still has 60 actions to swipe past.
- A custom sheet view: confirmationDialog already gives one button per item and a cancel, with no new screen to test.

## Weakest premise

That VoiceOver reads a confirmationDialog with up to 60 buttons as a scrollable list with each its own stop. Not heard on
a device: Mortals has no iOS simulator, so only the logic tests and CI's build run here.
