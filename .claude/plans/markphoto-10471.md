# markphoto-10471: mark part of a waiting photo on the iPhone (kosmos#10471, kosmos#10452 slice 3)

## Why
A feedback report: a photo arrived with a one-line question and the agent had to guess which part of the screen in it
the person meant. Slice 1 (a smaller copy, #10456) and slice 2 (a caption, #10470) are on main.

## The call
- A waiting picture's preview (AttachedPreview, opened by tapping it on the composer) gets one more action, "Mark the
  part you mean". It opens a full-screen view: the picture with a drawing layer over it (PencilKit, a red pen, finger or
  pencil), Clear, Cancel and Attach.
- Attach makes a JPEG of the picture with the marks drawn in, at the preview copy's size (at most 1600 px on its
  longest side, already made for the composer), and adds it to the composer as a new file named "<stem> marked.jpg".
  The original stays attached and unchanged.
- The marked copy's caption (the #10470 caption, which reaches the agent with its file) says what it is and names the
  original: `Marked to show the part the question is about; the unmarked photo is IMG_2.jpg.` So the agent's note
  names the marked copy and the original, with no engine change.
- Chats and rooms both.

## Rejected
- Replacing the original with the marked copy: the card wants both, and the original can hold detail the marks cover.
- Marking at the original's full resolution: the composer only keeps a 1600 px copy; the agent gets the full original
  anyway (and slice 1's smaller copy of it).
- A new engine rule that recognises "marked" names: the caption already reaches the agent, so a name rule would be a
  second copy of the same fact.
- Shapes or tags (a circle tool, a text label): a free pen draws a circle, an arrow or a word; one tool, no menu.

## Weakest premise
That the marks land where they were drawn. The canvas is laid exactly over the fitted picture and the marks are scaled
by the picture's width over the canvas's; a rotation scales the marks with it (review 1). Not measured on a device here: the card's "measured in the app" is a
device check (needs-device once merged).

## Review 1 (opus)
- The cover follows the app's text size (.appTextSize, ios.textsize-sheets-9832 pins it).
- The caption is set as the marked copy lands on the composer (attach's new `caption`), so a Send right after
  cannot carry it without one.
- Not offered at the ten-file limit (the drawing would be lost), nor on a file that is itself a marked copy (its
  caption would call it the unmarked photo), nor with VoiceOver on (the pen needs a drawn stroke; the caption field
  above says the same in words).
- The cover closes first and the preview after it (onDismiss), never both in one update.
- A rotation scales the marks with the picture (drawing.transformed); the canvas is never inset.
- Left: the marked copy is drawn on the main thread at Attach (a picture of at most 1600 px; a short pause).

## Review 2 (sonnet)
- A second marked copy of the same picture is numbered ("IMG_2 marked 2.jpg"), and is known as marked too.
- Attach says so when the copy cannot be made, rather than doing nothing.
- Hidden with VoiceOver on, decided: the pen needs a drawn stroke, and the caption field is the way to say the
  same in words. Switch Control still sees it (not measured whether it can draw a stroke; Cancel always works).

## Review 3 (opus)
- The action is an icon beside the picture's name, not a row of its own, so the picture keeps its room at large
  text sizes.
- The add is taken when the pen opens, so reaching the file limit while drawing is said on the composer (the
  attach's own refusal line), not lost without a word.
- Names handed out on the screen count for numbering, so a second copy is numbered while the first uploads.
- The failure line sits above the bottom bar, where it can wrap.
- A long original name is shortened in its middle in the caption, keeping its start and extension.
- Tested: the caption given with a pick lands with the file (mutation: dropping that line reds this check alone).
- Not done: a UI test that draws and attaches (no simulator on this Mac); the device check covers it.

## Review 4 (sonnet)
- isMarkedName no longer indexes an empty word list (a file named ".jpg" stopped the app when its preview opened);
  tested with ".jpg", " .jpg", "" and "2.jpg". A person's own "x marked.jpg" is not offered the pen, by design.
- The names on their way up leave the list when their add ends, so removing a marked copy and marking again does
  not number the next one.
- The marked copy is never over 1600 px on its longest side, whatever picture it is given.

## Review 5 (opus)
- Attach works once: a second tap while the cover closes cannot add a second copy.
- The size and mark scale are worked out in Board.markGeometry and tested (4000x3000 on a 400 pt canvas gives
  1600x1200 at scale 4; a small picture keeps its size; an empty canvas or picture gives none).
- One rule for when the pen is offered, Board.offersMark, used by chats and rooms and tested.
- A long name is shortened on whole characters.

## Tests
- LogicTests (run.sh): markedName and markedCaption (stem kept, extension replaced by .jpg, a name with no extension,
  the caption kept under the Mac's limit with a long original name).
- The app compiles for the simulator (xcodebuild -target Kosmos, iphonesimulator).
