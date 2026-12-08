# photocaption-10470: a caption on an attached photo reaches the agent with that file (kosmos#10470)

Slice 2 of kosmos#10452 (from a feedback report: a photo arrived with a one-line question and the agent had to guess
which photo, or which part, was meant).

## What is built

**The Mac (engine/attachments.js).** A send may carry `captions: { <attachment id>: words }`.
- `cleanCaption`: one line, at most `MAX_CAPTION` (200) characters. Control and invisible direction characters become a
  space (the note is typed into a terminal, and chat.js refuses a trailer with a control character). Square brackets
  become round and a double quote single, so a caption can close neither the note's bracket nor its own quotation.
- `resolveForMessage` puts the cleaned caption on a COPY of the file's record for this message. The stored record is
  not changed. A caption for an id the message does not carry is ignored; an own-property check keeps inherited names out.
- `wireNote` says it last inside that file's bracket: `; the person's caption for this file: "..."`.
- `rowField` keeps `caption` on the message's row beside its file.
- All three routes that resolve attachments already hand the whole request body to `resolveForMessage`, so none changed.

**The iPhone.** `Board.Attached` gains `caption`. The sheet a waiting picture opens (`AttachedPreview`) gains one
field, "Add a caption", between the picture and Remove, in both a direct conversation and a room. What is typed is
kept on the waiting file as it is typed (`BoardClient.caption`). `Board.sendRequest` and `Board.roomPostRequest` send
`captions` only for files the message carries that have one.

## Decisions, and what would change them

1. **The field goes in the picture's sheet.** In November the sheet was scoped to Remove only ("skip caption or edit
   etc", kosmos#7944). This card asks for the caption that was skipped then, from a later feedback report. Weakest
   premise: that the earlier scoping was about that card's size, not a standing no. It is one field in one view;
   moving or removing it is a small commit.
2. **Captions are for pictures only on the phone** (only a picture has a sheet). The Mac accepts one for any file.
3. **The person's own bubble does not show the caption yet.** The row keeps it, so a later slice can draw it.
4. **The web board's composer sends none.** Out of this card ("on an iPhone").
5. **No route-level test.** A room post in a test project reaches nobody and is not recorded, so a route test needs
   pane fixtures; the link it would prove (the route hands the body to the resolver) is code this branch does not touch.

## Evidence

- `node --test engine/attachcaption-10470.test.js`: 7 of 7. The six other attachment test files: 193 more, all pass.
- `ios/LogicTests/run.sh` 3103/3103 and `run-room.sh` 1288/1288 on this Mac (the UIKit-free logic).
- **Not measured:** the sheet's field, drawn and typed into. No Xcode build is run on the fleet Mac; CI compiles the
  app, and no UI test types into the field. "Measured in the app" (the card's done-when) is owed at the next release.
