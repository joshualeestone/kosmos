# attachpaste-9923: a copied file pasted into a chat goes in as a file (kosmos#9923, piece 4)

## The card's done-when
1. A file brought into a chat from another app on the phone arrives as an attachment the agent can open, by every route
   the system offers.
2. A route that cannot carry the file tells the person before sending, and no local address is sent as if it were the file.
3. A message whose only content is an unreachable `file://` address is not shown as a delivered file.

Pieces 1 and 3 (merged) hold a bare local address on the first Send, in the app and on the board's page (done-when 2, 3).

## Measured (piece 2, card comment 12-05 03:14)
On iOS 27, a PDF copied in Files puts its own bytes on the pasteboard (`com.apple.DocumentManager.FINode.File`,
`com.adobe.pdf`), no words and no address, and Kosmos's message box then offers no Paste at all. Kosmos has no share
extension and no drop target; the composer is a SwiftUI TextField. So paste carries no file today.

## This slice
- `PastedFile` (ComposerLogic.swift): which pasted type to read (a file's own bytes: never an address or a type the phone
  does not know; and an item offering words in any form, plain, rich or a web archive as Safari and Mail copy them, is
  words, unless Files marked it as a copied file), whether the pasteboard holds a file (types only, which never asks "Allow Paste"), the name
  (the copying app's, with the type's extension; else "Pasted <time>"), and the line when nothing could be read.
- The + tray's bottom row shows iOS's own `PasteButton` while the pasteboard holds a file or a picture, and not at the
  file limit. It is the person's own paste, so iOS never asks to allow it.
- ChatView and RoomView add what it gives as a new pick, `.pasted(load:)` (BoardClient): the item's file is copied under
  its name into a folder of its own, then goes the way a file picked in Files goes (`prepareUpload(from:)`, which checks
  the size before copying again), one at a time, stopped by the x, counted toward ten. A load that fails says
  "We could not read what was copied", never "photo".

## Calls
- **PasteButton in the tray, not a paste caught in the text box.** A SwiftUI TextField has no paste hook, and with only a
  file on the pasteboard the box offers no Paste at all (measured). Reading the pasteboard from our own button asks
  "Allow Paste" every time. Rejected: replacing the composer with a UITextView to catch paste (large, and it touches
  every composer behaviour pinned so far).
- **A file copy (`loadFileRepresentation`), not bytes in memory.** Files supplies a copied file lazily, and it can be
  gigabytes; read whole, the app could be ended before the 100 MB refusal shows (review 1). Rejected: `.photo(load:)`.
- **Shown only while a file is copied.** An always-there Paste would be dimmed nearly always.
- **Drag and drop: not in this slice.** A file dragged onto the box is taken by the text field itself; whether it inserts a
  `file://` line can only be measured with two apps on a real iPhone. Pieces 1 and 3 hold that line on Send meanwhile.
  A share extension is its own card (a new target, signing and review).

## Weakest premise
That a picture copied in Photos offers no words beside it: an item with both is read as words (Safari's copied text
carries a web archive, so "data beside words" has to be words). Not measured: the probe's Photos menu had no Copy.

That Messages puts a copied attachment's bytes on the pasteboard as Files does. If it puts only its path (text), this
Paste never shows for it and the hold (pieces 1, 3) is the answer for that route.

## Tests
- LogicTests/composer: the read type (a Files PDF past Files' private type, a picture; CONTROLS: words, a file:// address,
  a web address, HTML, the private type alone, nothing), the names. A mutant that drops the text rule fails 3.
- PasteFileUITests (sample chat and room, 3 checks): a PDF on the pasteboard, Paste in the tray, the file waiting, no
  "Allow Paste" (looked for on SpringBoard only, so the chip is the real evidence); the chip matched by its .pdf, not
  the name iOS gives the item; CONTROL: words copied as Safari copies them (with a web archive) offer no Paste. Added to
  ui-sample.sh.
- LogicTests/composer `PastedFile.plan` (what one paste adds, the limit, a picture next to words), and LogicTests/main:
  the `.pasted` pick through `BoardClient.attach`, and `Board.loadPasted`/`removeUnsent` with real `NSItemProvider`s
  (a `../escape.pdf` name kept in its folder, over 100 MB refused, the uploads root never removed).

Measured on a hosted runner (CI run 47512217390, head ee7789af6d, before the rebase): all three PasteFileUITests
checks passed, about 21 s each, and the lazy 2/2 job holding them took 52 min against its 75-min limit. Main has since
added classes to 2/2, so this PR's own run is the current figure; move the class to 1/2 (lazyfirst) if 2/2 comes near
its limit.

## Known, not covered here
- A file whose type the phone does not know (an unknown extension) shows no Paste: such a file goes in through Files.
- A file over 100 MB is refused with the limit's words before Kosmos copies it; iOS has already written its own copy
  for the handler by then (loadFileRepresentation), which it removes. The items of one paste are read at once, so a
  paste of several large files needs room for all of them in tmp for a moment (review 6). Rejected: reading them one at
  a time (each after the one before has gone up), which risks a pasteboard that has moved on (review 3).
- A text file copied in Files counts as a file only while the providers PasteButton hands over still carry Files'
  mark. If iOS drops that unknown type from them, Paste shows and its tap says the copy is words. Not measured: the
  UI test pastes a PDF (review 8).
- "Allow Paste" is looked for on SpringBoard, which may not be where iOS draws it; the chip appearing is what shows
  the paste went through without a question (review 8).
- A pasted file is copied twice (iOS's copy moved into its folder, then prepareUpload's copy), after the size check.
- Anything that conforms to text (plain text, but also JSON, a contact, SVG) copied outside Files is words: no Paste,
  and the box takes it (review 7).
- Only as many items are read as a message has room for (ten, less every file the screen already counts: a room
  counts its posts still going up too); the rest get the limit's words. One pure decision, `PastedFile.plan`, for the
  chat and the room (review 5), tested in LogicTests/composer: what is read, and the line (none, some could not be
  added, the limit's words, words go in the box, could not read).
- Whether Paste shows is read from the pasteboard's types, which are the first copied item's: a copy that starts with
  words and then has a file shows no Paste.
- From xxLarge text Paste is its icon alone (`.labelStyle(.iconOnly)`); whether iOS's paste control
  honours that, and that the row then fits, is not measured (AttachMenuUITests' largest-text check has nothing copied).
