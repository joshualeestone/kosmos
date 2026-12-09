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
   the Android chat's final shape (kosmos#10608, tablelinks-8046). Where it is offered: ChatBubble and PendingBubble
   (sending or failed); a message with files, on its first card (its words are hidden from VoiceOver there; it
   draws no preview card, so none is offered); a room post, one action for the whole post (text, tables and card, replacing the card's own action),
   its tables adding none (`messageLinksOwnedAbove`). Anywhere with no host (the task page's detail), each link stays
   its own action as on main, so no link is left unreachable. The link opens once the sheet has gone.
3. LogicTests: the names (host and port), numbering across links and card, order, the card rule, a room table's
   names, the words, a 60-link table.

## Known differences from Android, stated

- Android offers the action only on a message with a table: its other bubbles expose each link as a stop already. On
  the iPhone every bubble is one VoiceOver element, so every message with a link gets the action.
- The iPhone's list includes the link preview card's address (kosmos#7864), unless a message link already opens that
  site; Android's links sheet lists the message's own links.

- A task's detail keeps main's action per link: it is not a message, and two tables there would be two same-named
  Links actions; not in this card's scope.

- One link now takes two steps (the action, then the link in the sheet), where it was one action: the Android rule,
  one shape everywhere.
- In views that keep a table as its own element (a question's bubble, a room post still sending) the table's action is
  named "Links in this message" but lists that table's links; the text's links stay reachable as the text's own.
- Not tested by a UI test: that a hosted cell gets the Links action and not the per-link fallback. Mortals has no iOS
  simulator to write and run one against; the A11yActionsUITests sample (ChatList.sampleA11yActions) could carry it
  with a sample action name, as a follow-up once a simulator run is possible.

- The list is built from the message's whole text, as the chat bubble's per-link actions were on main; a room post
  draws with room: true, whose fence rules differ, so a link inside a room fence could be listed though not drawn as
  a link. Not changed: the address is still the person's to open, and the chat bubble has always done the same.
- An address typed hard against a table pipe ("|https://a.example|") is read differently from the whole text than
  from its cell: the whole-text reading (main's chat bubble reading, used for the list) does not give "a.example"
  (measured: a LogicTests check of it failed at 1ee9950e6b and was taken out). Not changed here: it is main's chat
  reading, and a fix belongs to Board.messageLinks for every caller.
- Link names now carry a port when the address has one ("x.example:8443"), as the sheet shows it; main's said the
  bare host.

## Rejected

- Keeping one action per link and only moving Reply first: a 60-link message still has 60 actions to swipe past.
- A confirmationDialog (tried first): one button per link, but no room for the full address, and unlike Android's sheet.
- Keeping a lone link as its own Open action: one rule on both platforms, as Android has it; one extra step for one link.

## Weakest premise

That VoiceOver reads the sheet's list of up to 60 buttons with each its own stop, named by its label, and that a tap
while the sheet closes still opens the link. Not heard on
a device: Mortals has no iOS simulator, so only the logic tests and CI's build run here.
