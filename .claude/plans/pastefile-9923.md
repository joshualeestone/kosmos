# pastefile-9923: hold a pasted phone file address (kosmos#9923)

## Problem
A person pasted a document from Messages into a Kosmos chat on an iPhone. The agent got a bare
`file:///var/mobile/Library/SMS/Attachments/...` address as text and no file.

## Measured (card comment 7425146507)
A probe app on an iOS 27 simulator: when the clipboard holds a file's address (`public.file-url`),
system Paste into a SwiftUI `TextField(axis: .vertical)` or a `UITextView` inserts the address as
text and drops the file. Both iPhone composers use that field.

## Change (this branch)
- `Board.holdsPhoneFileAddress`: true for `file://` (scheme in any case, path exact) + optional
  `/private` + `/var/mobile/` or `/var/containers/`. Mac paths (`file:///Users/...`,
  `/private/var/folders/`) are not held.
- `dmSendBlocked` and `roomPostBlocked` return `Board.phoneFileLine` for such text on the first Send,
  so the composer note says why (existing `sendOrSayWhy` path) and nothing is sent.
- Send again on the same words sends them (`warned`, from `Board.phoneFileWarned`): words that only
  quote such an address, such as a crash report, can still go. Each composer keeps the words the line
  was shown for (`phoneWarned`), apart from its other held reasons; an edit or a send clears it, so
  the next Send of changed or new words is held again. Words that come back into the box after a
  failed send count as an edit and are held once more: one extra press, in the safe direction, kept on
  purpose rather than carrying the warning across a send.
  A quick double tap on Send is a first Send and a second Send, so it sends the address without the
  person having read the line. Accepted: what goes is what went before this change (a useless address,
  not a lost message), and a time gate would make a deliberate second press sometimes do nothing.
  In a room, adding a file to a box that has words takes the line off screen (as the room does for
  every new file) without clearing the warning: the person did what the line asked, so the next Post
  goes.
- The view wiring (setting and clearing `phoneWarned`) has no unit test: `LogicTests` covers the
  UIKit-free code only. The decision itself is the pure, tested `phoneFileWarned` / `warned:`.
- Not held: `file://localhost/...`, the single-slash `file:/var/mobile/...`, percent-encoded slashes,
  and a bare `/var/mobile/...` path with no scheme (rare; words about the folder must still go).
- The line points at the + menu's Files, which both composers already offer.

## Not in this branch (later pieces on the card)
- Taking the file itself on paste (needs a composer paste hook).
- The board page in a phone browser (`web/index.html`), and a share target.

## Tests
`ios/LogicTests/main.swift`: held cases, the second-Send cases, `phoneFileWarned`, and controls.
