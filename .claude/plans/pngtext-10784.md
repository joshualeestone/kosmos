# pngtext-10784: read a PNG's compressed text before backing it up (kosmos#10784)

## Problem

A PNG can carry text in a `zTXt` chunk, or in an `iTXt` chunk with its compression flag set. Both are deflated, so
`binaryClean` in `engine/backupscan.js`, which reads printable runs of the raw bytes, never sees that text. A key there
was taken whole (Renet's finding while attacking #10780). Plain `tEXt` and uncompressed `iTXt` were already read.

## Change

- `pngTexts(bytes)`: for a file with the PNG signature, walk the chunks; inflate each `zTXt` and compressed `iTXt`
  with an output cap of 4 MB across the file (the bound a text file gets on the board's thread).
- It returns null for a file that is not a PNG.
- It returns false, and the file is refused, in any of these cases:
  - a chunk will not inflate;
  - a chunk names a compression method other than 0;
  - the text is past the cap;
  - a `zTXt` or `iTXt` type appears in bytes the walk did not read: after `IEND`, or past a length that runs off the
    end of the file.
- `binaryClean` reads the inflated text as one more view, under the same media rules as the picture's other text: the
  random-run rule set aside, and an `xmpDM:key` attribute name dropped.

## What it does not do

Other formats with deflated metadata were not measured, and other deflated PNG chunks were left as they are:
- `iCCP` holds a colour profile, which is binary;
- `IDAT` holds the pixels.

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
- the 4 MB bound is exact, and it applies across chunks;
- chunks after `IEND` or past a broken length are refused, and clean trailing bytes are taken;
- a file with no PNG signature is read as before.

8 of 8 mutants are killed.
