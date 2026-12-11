# pngtext-10784: read a PNG's compressed text before backing it up (kosmos#10784)

## Problem

A PNG can carry text in a `zTXt` chunk, or in an `iTXt` chunk with its compression flag set. Both are deflated, so
`binaryClean` in `engine/backupscan.js`, which reads printable runs of the raw bytes, never sees that text. A key there
was taken whole (Renet's finding while attacking #10780). Plain `tEXt` and uncompressed `iTXt` were already read.

## Change

- `pngTexts(bytes)`: for a file with the PNG signature, walk the chunks; inflate each `zTXt`, compressed `iTXt` and `iCCP` colour
  profile, with an output budget across the file of 100 times its size, at least 1 MB and at most 4 MB.
- It returns null for a file that is not a PNG.
- It returns false, and the file is refused, in any of these cases:
  - a chunk will not inflate;
  - a chunk names a compression method other than 0;
  - the text is past the cap;
  - a `zTXt`, `iTXt` or `iCCP` type appears in bytes the walk did not read: after `IEND`, or past a length that
    runs off the end of the file;
  - any chunk, IDAT included, holds another PNG.
- `binaryClean` reads the profile's printable runs (with and without NULs, since its descriptions can be UTF-16) as
  it reads the picture's own bytes. It reads the inflated text as one more view, under the same media rules as the picture's other text: the
  random-run rule set aside, and an `xmpDM:key` attribute name dropped.

## What it does not do

Inflated text is read under the picture's media rules, so the random-run rule (`long_token`) is set aside for it, exactly as for plain tEXt on main today. A key that only that rule finds (some Azure and SendGrid key shapes) is taken from compressed text as it is from plain text. Counting it here would refuse every PNG whose XMP carries ordinary document ids. Closing it for both chunk kinds is a separate change to the media rule, not part of reading compressed text.

A file that has bytes after IEND, or past a length the walk cannot follow, is refused if those bytes contain the letters `zTXt` or `iTXt`, even when they are not a chunk (an appended archive, or a trailer that names them). That is deliberate: the walk did not read those bytes, so it cannot call them clean. None of the 2,413 measured PNGs was refused this way.

Other formats with deflated metadata were not measured. `IDAT`, the pixels, is not inflated: it is image data, and
reading it as text would find noise. The 4-byte chunk checksums are not checked: a chunk with a bad checksum is still
read, which only reads more.

## Measured

- 2,413 distinct PNGs on this Mac, from the desktop, documents, downloads, pictures, system and application folders.
  All were taken before the change and all are taken after it.
- 725 of them have one of the chunk types in their bytes: 664 uncompressed `iTXt` (XMP) and 2 `zTXt`, with no
  compressed `iTXt`.

## Tests

`engine/backupscan-10784.test.js`:
- a key in `zTXt` or in compressed `iTXt` is refused, and clean text is taken;
- compressed XMP is read: its ids and an `xmpDM:key` value are taken, and a key in it is refused;
- unreadable deflate data or a bad method byte is refused;
- the budget is exact at its 4 MB ceiling and its 1 MB floor, scales between them, and applies across chunks;
- chunks after `IEND` or past a broken length are refused, and clean trailing bytes are taken;
- a file with no PNG signature is read as before.

- the iCCP profile is read, UTF-16 descriptions too, and another PNG inside a chunk is refused.

Every line added in each round has a mutant that a test kills: 8 at first, then 4, 2, 1 and 6 in the review rounds.

## Review round 1

- The inflated text was read in one form only. It is now also read with every non-printable byte deleted, so a key in UTF-16, or one split by a NUL or a control byte, is refused as it already was in plain tEXt. Deleting those bytes is safe here, because this is text, not image noise. A separate view with only NULs removed was tried and dropped: the deleted-bytes view already covers it, and a mutant showed that view was never needed.
- A zTXt or compressed iTXt holding a second deflate stream after the first was read only up to the end of the first. Any bytes left over now refuse the file.
- An iTXt compression flag other than 0 or 1 is refused.
- The check for the masking placeholder in the inflated text mirrors the one on the raw bytes. A mutant shows the masker already refuses that input, so it is defence in depth.
- A test now covers a length that runs past the end of the file but is under the 2 GB limit.

## Review round 2

- No code change. The case where bytes after IEND merely contain the letters zTXt or iTXt was raised, and was kept as a deliberate refusal. It is written under "What it does not do".

## Review round 3

- A PNG whose chunks would pass for UTF-16 text (a crafted chunk in its first 8 KB) was decoded as UTF-16, so its deflated text was never read. A file with the PNG signature is now always read as a PNG. A test builds such a file: it was taken before this change and is refused now.
- The random-run rule is set aside for inflated text, as it is for plain tEXt. This is now listed under "What it does not do".
- The file's header comment now names the PNG exception to "deflated bytes cannot be read".

## Review round 4

- scanFile now decides "this is a PNG" from the 8-byte signature alone, so the text is inflated once, in binaryClean, not twice.
- The placeholder check compares strings, so 4 MB of text is not copied into a buffer first.

## Review round 5

- The text budget was 4 MB per file whatever its size, so a 4 KB picture could make the scan read about 1,000 times more text than it has bytes. The budget is now 100 times the file's size, at least 1 MB and at most 4 MB, as for the PDF reader's decoding.
- Empty text chunks add nothing to the text that is read, so 20,000 of them stay quick.
- A shared `isPng` check replaces two copies of the signature test.

## Review round 6

- The iCCP colour profile is deflated too, and its descriptions are free text, so a key there was never read. It is now inflated within the same budget, and its printable runs are read, with and without NULs.
- A chunk other than IDAT that holds another PNG (with text chunks of its own) is refused.
- The plan's line "as it already was in plain tEXt" is backed by the round 1 test, which refuses each variant (UTF-16, NUL-split, control-split) in plain tEXt as well as in zTXt.
- The mutant count is now given per round.
- Not changed: the three timed tests allow 3 s for work that takes about 0.3 s here.
- Measured on the 493 distinct PNGs here that carry an iCCP profile: one Apple system picture writes its profile as raw deflate with no zlib header, and was refused. Raw deflate is now tried when the zlib form fails, under the same budget and leftover-bytes rule; data neither form reads is still refused. All 493 are taken.

## Review round 7

- The raw-deflate form was tried only after the zlib form threw, which cost time per chunk: 246,723 empty chunks took 4.3 s. The form is now chosen from the 2-byte zlib header, so 40,000 such chunks are taken in well under the test's 2 s.
- A whole PNG inside IDAT was exempt from the embedded-PNG refusal. Now it is not: in deflated pixel data the 8-byte signature turns up only by chance.
- ImageMagick and exiftool write EXIF, XMP and IPTC as "Raw profile type" text with a hex body, which was scanned as hex digits. That body is now decoded and read as the colour profile is, in zTXt, iTXt and plain tEXt.
- Known limit: the profile views are read as the picture's own bytes are (printable runs, with and without NULs). There is no view with control bytes deleted, so a key split by one control byte inside a profile description is not found.
- 7 mutants, all killed. The 493 profile-bearing PNGs are all taken.

## Review round 8

- BLOCKER, in round 7's own code: the regex that read a "Raw profile type" body backtracked quadratically on a body of spaces (400,000 spaces took 65 s), so one small file could stall the scan. The body is now split by hand, every step linear, and the same file is taken in well under a second. Checks on the length line and on the hex digits were dropped: they only narrowed what gets decoded, and decoding stops at the first byte that is not hex anyway.
- The plan's refusal list now says any chunk, IDAT included; the doc comment names the hex decoding.
- The 493 profile-bearing PNGs are all taken.

## Review round 9 (the last: past round 8 only an open BLOCKER continues, and this round found none)

- A PNG inside inflated text, an inflated profile or a hex-decoded raw profile was not caught by the embedded-PNG check, which looked only at raw chunk bytes. That decoded output is now checked too.
- The masking-placeholder check now also covers the profile, as it does the raw bytes and the text.
- Each chunk's text is converted to a string once.
- Known limits, recorded and not changed:
  - A raw profile is decoded only in the layout ImageMagick and exiftool write (a name line, a length line, then hex). Other layouts are read as plain text, as on main.
  - A PNG embedded at an offset inside another binary file (an .icns, for example) is read by the generic binary rules, not this reader.
  - A raw-deflate stream whose first two bytes happen to pass the zlib header test is read as zlib, fails, and refuses the file. That is a possible false refusal, in the safe direction.
  - The three timed tests allow 1.5 to 3 s for work that takes well under that here.
- These fixes came after the last blind review. Each has a test that fails on the old code, and its mutants are killed (3 of 3).

## Measured after round 9 (2026-12-11, at fb2176028a)

- All 2,413 distinct PNGs on this Mac are taken, on main and on this branch; 725 of them carry zTXt or iTXt bytes. No file changed result.
- The focused set (34 backup, scan, export and restore test files plus backupscan-10784) passes 956 of 956. Both browser gates return 0.
- The loop did not converge. It stopped at round 9 because past round 8 only an open BLOCKER continues. Round 9's fixes are tested and their mutants are killed, but no blind reviewer has read them, so the proof says converged: false.

## After Renet's attack (Splinter's ruling, 2026-12-11 08:06)

The bar, in Splinter's words: backup protects a person from their own slip, not from somebody hiding a key on purpose.

- Fixed, the one real leak: a key with no named shape (one only the random-run rule finds) in a PNG's text was taken, because the image exemption set that rule aside for every view of a picture. Text taken out of a PNG is text, so the text views (zTXt, iTXt, and now plain tEXt and uncompressed iTXt too) count every rule a .txt file gets, long_token included. Plain text counts against the same budget as inflated text.
- Fixed, cheap: bytes after IEND that merely name a chunk type ("chunks: iTXt tEXt") refused the file. After IEND only a chunk header refuses it now: the type after a 4-byte length whose first byte is 0. Where the walk broke off before IEND, any mention still refuses, as before.
- Known limits, deliberate hiding only (none of these is written by a tool by accident): a key deflated into a private chunk, eXIf, an extra IDAT or an APNG frame; a zlib or gzip blob after IEND that carries no chunk header; a deflated stream inside a tEXt body.
- Left, rare and named: a zTXt with bytes after its zlib stream, and the PNG signature inside an IDAT (about 1 in 2^64 per position), are refused. A refused picture is named to the person by the left-out list that #10780's office slice adds; until that slice lands, main names no left-out file at all.
- Tests: two new tests fail on the old code; with a budget test, 24 of 24 pass. 8 of 8 mutants killed. Renet's attack file: case 5 (the leak) refused, H3 taken, case 7 still refused.
- Measured on the 2,413 distinct PNGs on this Mac: 2,412 taken, 1 refused that was taken before. It is a LibreOffice gallery background whose Source field is a web address ending in a long hyphenated slug, which long_token reads as a key (the same line in a .txt file is masked by the same rule; #10787's rules fire on it too). An app's own resource, not a person's picture, and it is named as left out.

## Final review (Sonnet, one blind round of everything since round 8's fix, Splinter's "exactly one")

No BLOCKER, no MAJOR. Four MINORs and a NIT:
- Fixed after the review: a key in a text chunk's keyword or an iTXt translated keyword reached only the raw bytes, where the random-run rule is set aside. Both are read as text now. They are bytes the file holds, so they are not counted against the inflate budget. A test fails on the code before it; 5 of 5 mutants killed.
- Known limit, after IEND: an uncompressed tEXt chunk placed after IEND is not read as text. It is the same after-IEND hiding ruled out above, and a key with a named shape is still found in the raw bytes.
- Known limit, eXIf: raw EXIF in a PNG keeps the image exemption for the random-run rule, as a .jpg's EXIF does on main. A key with a named shape is still refused. What would change this: main reading a JPEG's EXIF text under every rule, which this would then share.
- Known cost: an Adobe-style XMP packet with a base64 thumbnail in plain iTXt now refuses the picture (the base64 reads as a random run). None of the 2,413 real PNGs here has one; the one refusal is the LibreOffice background above.
- NIT, left: a tEXt chunk with no NUL is not read as text (hand-built only; the raw bytes are still read).
- Final measurement (keyword fix in): 2,412 of 2,413 real PNGs taken, the one refusal unchanged (the LibreOffice background). Focused set 960 of 960, both browser gates 0.
