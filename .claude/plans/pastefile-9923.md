# pastefile-9923: hold a pasted phone file address (kosmos#9923)

## Problem
A person pasted a document from Messages into a Kosmos chat on an iPhone. The agent got a bare
`file:///var/mobile/Library/SMS/Attachments/...` address as text and no file.

## Measured (card comment 7425146507)
A probe app on an iOS 27 simulator: when the clipboard holds a file's address (`public.file-url`),
system Paste into a SwiftUI `TextField(axis: .vertical)` or a `UITextView` inserts the address as
text and drops the file. Both iPhone composers use that field.

## Change (this branch)
- `Board.holdsPhoneFileAddress`: true for `file://` + optional `/private` + `/var/mobile/` or
  `/var/containers/`, any case. Mac paths (`file:///Users/...`, `/private/var/folders/`) are not held.
- `dmSendBlocked` and `roomPostBlocked` return `Board.phoneFileLine` for such text, so Send shows the
  reason in the composer note (existing `sendOrSayWhy` path) and nothing is sent.
- The line points at the + menu's Files, which both composers already offer.

## Not in this branch (later pieces on the card)
- Taking the file itself on paste (needs a composer paste hook).
- The board page in a phone browser (`web/index.html`), and a share target.

## Tests
`ios/LogicTests/main.swift`: five held cases, three controls. Mutant (regex broken) fails five.
