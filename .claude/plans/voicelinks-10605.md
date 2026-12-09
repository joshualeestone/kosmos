# voicelinks-10605 (kosmos#10605): VoiceOver and a message's links in the iPhone chat

## Finished looks like
With VoiceOver, a chat bubble offers its links first, then Reply and the reactions: each link its own action up to
three (named by its site, numbered when there is more than one, plus the preview card's address when no link already
opens that site, as before), and past three a single "Links in this message, N" action that opens a list with each
link as its own stop. A message still sending, or failed, offers its links the same way, after Delete (its first action, kept first: the thing most often wanted on a failed send).

## Calls made
- The link list is a sheet (MessageLinksList) holding one button per link, named as its action would be, with the full
  address as its hint, and a Done button. A list, not more actions, because VoiceOver users reach a list's rows by
  swiping, each one a stop, which is the point of the card.
- The list belongs to the chat (MessageLinksHost, beside messageActionsHost), not the row: a row can be rebuilt or leave
  the lazy list while the list is open (a reply arriving scrolls the chat; a sending bubble becomes the sent one), and a
  sheet held by the row would close under the person. Rows reach it through the environment value openMessageLinks,
  carried into the UIKit list's hosted cells by hand as openMessageActions is. Its sheet hangs from a background view,
  so it never shares a view with the actions sheet; the keyboard goes first, as the actions sheet's does (#7530); and
  the picked link opens once the sheet has gone. Where no chat
  hosts it (none does today: the text-size sample bubble is hidden from VoiceOver), each link stays its own
  action, as a guard.
- A row in the list is named by its number, the link's own words and its site ("7. #1234, github.com"), so links to one
  site (a table of issues) can be told apart; a link written as its bare address keeps the action's name. The actions
  themselves (up to three) keep exactly today's names.
- The cap is 3 (Board.linkActionsMax): a message with one or two links keeps exactly the actions it has today, so the
  common case does not gain a step.
- The choices (names, numbering, preview dedupe) moved from ChatBubble into Board.messageLinkChoices, so LogicTests
  pin them on this Mac without a simulator; Board.linkActionsAsList decides actions versus list, so the boundary (3 and 4, the card counting) is tested too.
- The links stay first in the actions, as before this change (rejected: Reply first for every bubble, which pushed a
  single link behind eight or more actions). Past three links they are one list action, so Reply is second, not 61st.
- A link written as its bare address is named in the list by its site and path ("7. github.com/org/repo/issues/1234",
  the middle of a long path shortened), so a table of bare addresses on one site still differs row to row.
- The wiring no Board test can see (the chat's links host, the value carried into hosted cells, both bubbles' actions)
  is checked against the source in LogicTests/room, as #9619 checks its table wiring.
- A pending bubble's links come from the words shown (no preview: a pending send has none yet).

## Rejected
- A deep "rotor" of links (accessibilityCustomContent or a custom rotor): it is not reachable from the actions menu
  the card's users are already in, and SwiftUI's rotor API needs the links as separate elements, which the one-element
  bubble (#7014) deliberately is not.
- Changing the table view's per-link actions (ChatView, the table cell): they are dropped inside a bubble already, as
  that code's comment says, so the bubble's actions are the only ones that matter here.

## Not this card
Room posts (RoomView) offer only their preview card's link as an action, not the links in a post's text. Same class,
different surface: said on the card, not built here.

## Not measured by a test, and why
XCUITest has no public way to list or perform an element's custom accessibility actions (no UI test in this repo does),
so three things are reasoned, not measured: that SwiftUI lists the actions in modifier order (the links, then Reply
and the reactions: the same rule that put the links first before), where VoiceOver's focus lands after the list
closes (a picked link leaves the app; Done or a swipe returns to the chat), and that the chat's list opens from a hosted cell
(the environment line in ChatList.swift). If that line were dropped, a bubble falls back to one action per link, the
old behaviour, not to none. All three are for a VoiceOver check on a device once this is in a build (ready-to-test).

## Weakest premise
Not seen on a device: Mortals has no iOS simulator, and this branch's iPhone UI run waits for its turn in the UI line.
The logic is tested on this Mac and the app sources type-check for iOS 16 and 17; that VoiceOver lists the sheet's
rows as stops is SwiftUI's List behaviour, not something this branch measures.
