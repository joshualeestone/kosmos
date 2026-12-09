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
2. ChatView.swift and ComposerExtras.swift: one VoiceOver action named `Board.linksActionName` ("Links in this message")
   on any message with a link (`MessageLinksSheet.action`), which asks the chat's or room's one `MessageLinksHost`
   (`.openMessageLinks`, carried into the UIKit list's cells as the actions sheet's is) to show `MessageLinksSheet`:
   heading `Board.linksTitle` ("Links") and Done, each link its own button stop named "Open link 3 to x.example" with
   its full address as the value, showing host and address; a tap closes the sheet and opens the link. The keyboard
   goes first. ChatBubble, PendingBubble (sending or failed) and MessageTableView (a room post's table) use it. This is
   the Android chat's final shape (kosmos#10608, tablelinks-8046). The task page hosts it too (a table in a task's
   detail); anywhere with no host, each link stays its own action as before, so no link is left unreachable.
3. LogicTests: the names (host and port), numbering across links and card, order, the card rule, a room table's
   names, the words, a 60-link table.

## Known differences from Android, stated

- Android offers the action only on a message with a table: its other bubbles expose each link as a stop already. On
  the iPhone every bubble is one VoiceOver element, so every message with a link gets the action.
- The iPhone's list includes the link preview card's address (kosmos#7864), unless a message link already opens that
  site; Android's links sheet lists the message's own links.

## Rejected

- Keeping one action per link and only moving Reply first: a 60-link message still has 60 actions to swipe past.
- A confirmationDialog (tried first): one button per link, but no room for the full address, and unlike Android's sheet.
- Keeping a lone link as its own Open action: one rule on both platforms, as Android has it; one extra step for one link.

## Weakest premise

That VoiceOver reads the sheet's list of up to 60 buttons with each its own stop, named by its label, and that a tap
while the sheet closes still opens the link. Not heard on
a device: Mortals has no iOS simulator, so only the logic tests and CI's build run here.
