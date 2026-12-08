# photocaption-10470: a caption on an attached photo reaches the agent with that file (kosmos#10470)

Slice 2 of kosmos#10452 (from a feedback report: a photo arrived with a one-line question and the agent had to guess
which photo, or which part, was meant).

## What is built

**The Mac (engine/attachments.js).** A send may carry `captions: { <attachment id>: words }`.
- `cleanCaption`: one line, at most `MAX_CAPTION` (200) code points. What a person cannot see becomes a space: every
  control, format, unassigned and private-use character, every lone half of a pair, and a list of blank letters and
  selectors (tag characters can spell hidden words). The joiner, the non-joiner and the emoji selector are kept only
  after something seen. Square brackets become round and a double quote single, so a caption can close neither the
  note's bracket nor its own quotation. A caption of only spaces and those three is no caption (one of only combining
  marks is still told: it has nothing to stand on, but it is not hidden text). Only the first 2,000 code units of what
  was sent are looked at.
- `resolveForMessage` puts the cleaned caption on a COPY of the file's record for this message. The stored record is
  not changed. A caption for an id the message does not carry is ignored; an own-property check keeps inherited names out.
- `wireNote` says it last inside that file's bracket: `; the person's caption for this file: "..."`.
- `rowField` keeps `caption` on the message's row beside its file, and `chat.js` keeps it when it writes a direct
  conversation's row (review 2: its fixed field list dropped it; a room's row passes the fields through).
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

6. **A message that did not go brings its captions back with its files, though a returned file has no picture and so
   no sheet to see or change the caption in** (review 2). Kept: the caption is the person's own words for that file
   and the retry is the same message. Weakest premise: that they would not want to change it; removing the file is
   then the only way. Drawing the caption on the chip and the bubble is the follow-up slice (decision 3).
7. **A Mac older than this branch ignores `captions`**, so a newer phone's caption is not told there, and the sheet's
   line says it is sent with the picture. Both halves ship in this one branch; a Mac behind the phone is the only gap.
8. **Known small losses, accepted:** the flags of England, Scotland and Wales (spelled with tag characters) come out
   as a plain flag; the cut at 200 code points can end inside an emoji; the phone counts before the Mac normalizes,
   so a rare caption is cut a little again on the Mac; a character newer than the Mac's Unicode tables is a space.

## Reviews

- Round 1 (Sonnet): 0 blockers, 2 warnings, 6 nits. Fixed: hidden characters and lone halves, the phone's count, the
  press check by id, client tests.
- Round 2 (Opus, whole branch): 0 blockers, 5 warnings, 7 nits. Fixed: the direct row keeps the caption, joiners only
  where they join, a send-and-retry test on the phone, stale comments. Decided and written above: 6, 7, 8.
- Round 3 (Sonnet, whole branch): 0 blockers, 1 warning, 3 nits. Its sweep of every code point in four positions
  (4,456,448 inputs) found no control, bracket, quote, lone half or over-long result. Fixed: the raw cut (a pattern
  ran 49 seconds on 200,000 joiners), a joiner at a word's end is kept (Malayalam), two comments.
- Round 4 (Opus, whole branch): 0 blockers, 0 warnings, 3 nits. Converged; no code changed after it. Its probes:
  4 MB of any repeated character or pair cleans in about a millisecond; the code point sweep and 300,000 random
  hostile strings gave no forbidden output. The three nits, left as they are and written here so nobody rediscovers
  them: (1) only a run of the SAME joiner is collapsed, so a mixed run of the three survives after one seen
  character (collapsing any run would break emoji that are a selector then a joiner); the comment's "kept only
  after something seen" is true, its "never says what the person did not see" overstates by that much. It cannot
  spell words, close the bracket or carry a control. (2) chat.js cuts at a literal 200 where attachments.js has
  MAX_CAPTION; raise both together. (3) the test's time bound cannot be the line that fails; the equality above it is.

## Evidence

- `node --test engine/attachcaption-10470.test.js`: 8 of 8. The other attachment test files pass with it.
- `ios/LogicTests/run.sh` and `run-room.sh` pass on this Mac (the UIKit-free logic); the counts are in the proof.
- **Not measured:** the sheet's field, drawn and typed into. No Xcode build is run on the fleet Mac; CI compiles the
  app, and no UI test types into the field. "Measured in the app" (the card's done-when) is owed at the next release.
