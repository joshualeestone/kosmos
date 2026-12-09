# voicelinks-10605 (kosmos#10605): VoiceOver and a message's links in the iPhone chat

## Finished looks like
With VoiceOver, a chat bubble offers Reply and the reactions first, then its links: each link its own action up to
three (named by its site, numbered when there is more than one, plus the preview card's address when no link already
opens that site, as before), and past three a single "Links in this message, N" action that opens a list with each
link as its own stop. A message still sending, or failed, offers its links the same way.

## Calls made
- The link list is a sheet (MessageLinksList) holding one button per link, named as its action would be, with the full
  address as its hint, and a Done button. A list, not more actions, because VoiceOver users reach a list's rows by
  swiping, each one a stop, which is the point of the card.
- The cap is 3 (Board.linkActionsMax): a message with one or two links keeps exactly the actions it has today, so the
  common case does not gain a step.
- The choices (names, numbering, preview dedupe) moved from ChatBubble into Board.messageLinkChoices, so LogicTests
  pin them on this Mac without a simulator; the view only decides actions versus list.
- Reply and the reactions now come before the links in the actions, as the card asks.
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

## Weakest premise
Not seen on a device: Mortals has no iOS simulator, and this branch's iPhone UI run waits for its turn in the UI line.
The logic is tested on this Mac and the app sources type-check for iOS 16 and 17; that VoiceOver lists the sheet's
rows as stops is SwiftUI's List behaviour, not something this branch measures.
