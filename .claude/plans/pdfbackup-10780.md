# pdfbackup-10780: PDFs in the backup (the second slice of kosmos#10780)

Splinter 04:22: PDF as its own second slice, right after the office slice. Backup is not switched on before it.
For the font remainder: a PDF whose text the scan cannot read is left out AND named.
Stacked on officebackup-10780 (it reuses WHY, PDF_WHY, the restore's left-out list, the page's reason words).

## Today
backupscan.compressed() returns true for any %PDF- file containing /FlateDecode, so nearly every PDF is left out as
PDF_WHY. Survey of 610 distinct PDFs on this Mac (counts only): 575 use Flate, 132 ASCII85, 90 DCT; all 610 use only
Flate/DCT/JPX/ASCII85/ASCIIHex; 210 object streams, 213 xref streams, 123 predictors; 144 Identity-H fonts, every one
with a ToUnicode map in the file; 47 Type3 fonts; 1 encrypted; 8 incremental updates; 6 over 20 MB.

## Plan (engine/backuppdf.js, wired where scanFile meets %PDF-)
1. Read in memory, fail closed. Limits: 100 MB file, object count, each decoded stream 64 MB, all decoded 64 MB and at
   most 100 times the file, ratio cap per stream. Anything not understood refuses the file.
2. Every byte is seen: the bytes outside stream bodies are scanned as text; each stream body is scanned after
   decoding (Flate with PNG/TIFF predictors, ASCII85, ASCIIHex, RunLength). DCT/JPX image bodies get the binary check.
   LZW, CCITT, JBIG2, Crypt or an unknown filter: refused (a compression Kosmos cannot read).
3. /Encrypt: refused as password protected. /EmbeddedFile: refused as holding another file.
4. Strings (literal with escapes, hex, UTF-16BE with a BOM) are decoded and scanned, so metadata, link targets and
   form values are read as text.
5. Page text: text-showing operators (Tj, TJ, ', ") are decoded through the font: ToUnicode when present, else a
   standard or Differences encoding for simple fonts. A font with no way to read its text (Type3 or a composite font
   without ToUnicode) refuses the file under its own reason: "its text is drawn in a way Kosmos cannot read".
   Text is joined per text object so a key split across operators is read whole.
6. Object streams are decoded and their objects parsed the same way.
7. Take the file byte for byte, or refuse with a reason a person can read; the reasons join WHY and the page list.

## Tests first
A PDF holding a key refuses: in page text (plain, split across Tj/TJ, through a ToUnicode CMap, hex strings), in
metadata, in a link, in an object stream, behind a predictor, in an ASCII85 stream, in an incremental update. Each with a
clean control that is taken byte for byte. Then the refusal reasons (encrypted, unreadable font, unknown filter,
embedded file, limits). Then the real-file measurement.

## Weakest premise
That page text read through ToUnicode is what a person sees. A crafted ToUnicode map can say anything; the glyphs drawn
can differ. For accidental secrets (a key pasted into a document) the map is the font's own and true.

## Measured on the 610 distinct real PDFs on this Mac (counts only)

First draft: 409 taken, 183 secret. Two causes, both measured with a debug copy that named the rule and the place:
- 78 from samples read as ordinary binaries: decoded image pixels, ICC colour profiles (ICCBased and output intents),
  xref stream offsets, and a C2PA manifest. Deleting their unprintable bytes stitched noise into random runs. They are
  now read as image data is (printable runs, the random-run rule set aside), never as text.
- App-written names and thumbnails: WeasyPrint's image names (/i + 32 hex + a digit, no space after a reference's R)
  are blanked; an XMP thumbnail is decoded and checked as a JPEG, blanked only when it is one.
Now: 489 taken, 103 secret, 7 fontText, 6 tooBig, 4 damaged, 1 encrypted; 23 s for all 610, none over 3 s.
The 103 are main's own rules on real text (URLs holding commit hashes, slugs, cookies, site-verification tokens, a
public key); about 60 are copies of one book whose citation URL fires the random-run rule. A plain .txt with the same
line is refused on main too, so this slice keeps PDFs consistent with text and the masker gets its own card.
Weakest premise: an Image-typed stream is trusted to hold pixels. A key written there as printable text is still read
by every rule except the random-run one; a hand-built PDF is the only way to put one there.

## Review round 1 (Opus): what changed

- Interpreting content is budgeted like decoding, and page text is counted as it grows: pages sharing one large content stream were read once per page (a 60 KB file took 32 s). Now refused as too big in under a second.
- Object stream entries are parsed only inside their own slice, so one large value cannot be parsed once per entry (1.6 KB had used 1.17 GB).
- Content the page walk does not reach is read: forms and tiling patterns with their own fonts, any other stream that shows text through each set of fonts the document gives the names it uses, refused when no set has them. 27 of the 610 real PDFs hold such content (old page contents left behind by a writer); they read as before.
- A later definition in the file wins, object stream or not, and the root named last in the file is the one walked.
- Runs on one baseline are joined (with a space for every rule, and without one in a copy the named key rules read, since the random-run rule fires on a label glued to a number).
- A file specification with /EF is refused at any depth; a name with #xx escapes is read decoded too; the font map lookup is a binary search over pieces owned by the first range in the file; a PDF under another name goes to the worker by its bytes.
- Real files: 610 PDFs, 481 taken (was 489), 109 key-like (was 103), 7 unreadable, 2 embedded (new: files attached in annotations). The 6 newly refused files are text the old walk never reached, refused by today's random-run rule on a magazine URL; #10787 takes them. Office files read exactly as before.

## Review round 2 (Sonnet): what changed

- Every stream definition is decoded and read, an older one an update replaced too; references read the definition that wins, and the sets of streams (drawn, font programs, samples) hold definitions, not object numbers. Before, a key in a replaced stream was never read.
- An indirect /Length is read from the last definition of that object, found by one pass over the object headers instead of one whole-file search per stream.
- The PDF reader masks at most 4 MB of text, the bound a text file gets in backupsnapshot: the backup scans on the board's thread, where masking 14 MB took 2.5 s and 1.5 GB. Office files already had this bound.
- Real files: 610 PDFs, 481 taken, 108 key-like, 7 too big (one more, over 4 MB of text), the rest as before. Office files read exactly as before.

## Review round 3

- Content no page draws was skipped as "shows no text" when its first shown string came more than 4,000 characters after its BT, so a key drawn through a font's encoding was never read. Whether such content shows text is now two token tests with no window (a BT token, and a show operator token), each one linear pass.
- That window also cost about 15 s on 3,000,000 BT tokens in a 109 KB file, on the board's thread. The token tests take about 20 ms.
- ASCII85 wrote into a plain array and checked the stream limit only at the end, so a deflate stage over runs of z reached 1 GB and could exhaust the heap. It now writes into a Buffer and refuses as too big the moment it passes the limit.
- Inline image data goes through the image check, as an image stream does, instead of being read as text.
- 610 PDFs: unchanged from round 2 (481 taken, 108 key-like, 7 unreadable text, 7 too big, 4 damaged, 2 holding a file, 1 password), none over 3 s.

## Review round 4 (no code change)

Two warnings, both left as they are, with the reasons:

- A stream that calls itself an image, a cross-reference stream, a colour profile or a C2PA manifest gets the image check, which runs every named key rule but not the random-run rule. The label is the file's own, so a stream could claim it. This is the rule an image file already gets: a PNG's pixels are read the same way. The backup exists to catch keys left in files by accident, and no writer labels text as an image (none of the 610 real files does). What would change this: a real file whose text stream carries such a label.
- The room route stats each attachment to mark a file the backup left out. Measured: 5,000 attachments take about 7 ms when the files are there, and 36 ms when every one is missing (a stat and a record read each). That is small beside the route's other per-row work, so there is no cache. What would change this: a room page that times out with that many files.

Known limits, as in a text file: a label on one line with its value on the next is not joined (the text rule does the same), and a record whose file was deleted by hand reads as left out of a backup.

#10787's plain rule, measured on this branch: 496 of the 610 taken (481 without it). 8 files move from key-like to too big: their first check no longer fires, and their text is past the 4 MB bound, so they are refused either way.

## Review round 5

- Content no page draws was matched to the fonts by comparing every stream with every page's font map, so a file of many pages that each repeat one map took quadratic time (4,000 pages: 3.8 s; 6,000: about 9 s). The distinct maps are now built once, indexed by font name, looked through from a stream's rarest name, and remembered per set of names, with a work budget across the file past which it is refused as too big. 16,000 pages take 0.4 s.
- RunLength wrote into a plain array and checked only the stream limit, after the run; a deflate stage over it reached 1.3 GB. It now writes into a Buffer, bounded while it decodes by the stream limit or the remaining budget of the file; ASCII85 takes that budget too. RunLength now has tests (a key under it, a clean control, exact output, the bound).
- WeasyPrint's image names are blanked only in PDF syntax (the skeleton and decoded streams), never in strings or page text. No input showed a difference, since secretmask does not read hex as random; it narrows the exception to where it was measured.
- The joined line gets the placeholder check readText has. Equivalent today (that input is already refused), kept as defence in depth.
- Not taken: a PDF whose header is not at byte 0 skips the reader. That is so on main too, so it is a separate card. An /ActualText string inside content is read only as raw bytes, which needs a hand-built file to matter.
- 610 PDFs: unchanged (481 taken).

## Review round 6

- An inline image that names a filter (/F or /Filter in its own dictionary) had its compressed bytes checked as pixels, so a key deflated into one was taken. The filter is now decoded as an image stream's is, and the pixels get the image check; decode parameters, or a filter key with no readable value, are refused as damaged.
- Left as it is: a room file whose record is missing while the file is there is not marked gone, so its link answers not found. That was so before this branch (the record is what a download reads), and checking the record for every attachment would double the room route's common-case cost. What would change this: a restore that writes files without their records.
- 610 PDFs: unchanged (481 taken).

## Review round 7

- A stream holding a compressed file (gzip, zip, zlib and the rest) or another PDF with deflated streams was read only for printable runs, so a key inside it was taken. The PDF reader now gets the top-level scanner's compressed-file check and refuses such a stream as holding another file, the same as the file would be refused on its own. It runs on the bytes read as text (content, fonts, the bytes after a deflate stream), not on image samples, whose pixels can begin with any bytes.
- The inline-image decoding from round 6 reached only content that is interpreted. Content no page draws and that shows no text now has its inline images found and decoded too. An image with no ID or EI ends that search and is not refused, since its bytes are still read as they are.
- Checked and left: the reviewer's case where a retried inflate is named damaged instead of too big cannot happen. A cut stream past the budget fails as too big on the first try (measured: 80 MB of output cut short gives the too-big error on both tries).
- Known limit, added: a form with no resources of its own is read once, through the fonts of the first page that draws it. Only a hand-built file can draw it elsewhere under fonts with the same names and different maps.
- 610 PDFs after round 7 (measured 07:34): unchanged (481 taken, 108 key-like, 7 unreadable text, 7 too big, 4 damaged, 2 holding a file, 1 password), none over 3 s, so the new compressed-file check refuses no real PDF. The focused set passes 1011/1011, and both browser gates return 0.
- Found and left for its own card (kosmos#10795): a PDF whose header does not start the file is not sent to this reader at all. The same is true on main. Its fix touches four header checks, so it lands after this slice rather than widening it before the last review round.

## Review round 8 (Sonnet; it found a BLOCKER, so the loop goes on past 8)

- BLOCKER: content no page draws was judged "shows no text" when its BT touched a delimiter (BT/F1), or when it set a font and showed text with no BT at all, so a key in hex there was taken. A token now ends at any PDF delimiter, not only white space, and a show plus either BT or Tf sends the stream through the fonts. A show with no font set at all is refused as unreadable text.
- Two slow paths, each a few seconds from a 2 KB file: the font map's begin/end blocks were matched by a regex that scanned to the end once per unmatched begin, and a range array with no closing bracket did the same. Blocks are now found with indexOf and ranges by one walk over the hex strings and brackets. Separately, each shown string rebuilt the code lengths and each glyph searched every codespace range; the ranges are now sorted and merged once per map and searched by halves. A range with an empty end matches no code, as before.
- Bytes after a deflate stream's data were read for keys, but raw deflate, brotli or hex there were taken. Anything but white space there now refuses the file as damaged.
- Left as it is: an XMP thumbnail that decodes to bytes starting like a JPEG is checked as a JPEG, so the random-run rule is set aside for it, as main does for a .jpg file. A key with a known shape (a prefix such as ghp_ or AKIA) is still refused there. What would change this: main tightening its JPEG rule, which this reader would then share.
- Tests: four new or changed tests fail on round 7's code (two of them by taking 3.6 s and 6.6 s against a 1.5 s bound) and pass here in 0.3 s. 10 of 10 mutants killed.

## Review round 9 (Opus): four BLOCKERs, one class

All four were ways the reader's idea of the page text could differ from a viewer's. Each was shown with poppler printing the key the reader took.
- A font or show operator with the wrong number of operands (a viewer takes the last ones, this reader the first) now refuses the file as damaged.
- The font is part of the graphics state: q saves it, Q restores it, and gs sets it from an ExtGState's /Font. An unmatched Q keeps it.
- An inline image whose data holds an EI token (where some viewers end the image) now refuses the file.
- Strings handed to other operators (alt text and ActualText in BDC) are read decoded, as strings outside content are.
- An embedded Type 1 font with no /Encoding uses its own built-in encoding (old LaTeX output), so its text is read only through a ToUnicode map and is unreadable without one. None of the 481 taken PDFs here has such a font (pdffonts: 0 files with an embedded Type 1 font and no ToUnicode), so this costs nothing here.
- Tests: five new tests fail on round 8's code; 9 of 9 mutants killed. 610 PDFs: same counts as round 8 and no file changed result (a per-file comparison that does report a crafted file's move).

### Reading side compared with poppler (Splinter's ask)

For the 481 PDFs the reader takes, poppler's pdftotext words of six or more letters were looked for in the reader's text with white space removed. 376 files match. In the other 105, 372 words are missing; 367 are hyphenated compounds poppler prints without the hyphen (the reader keeps it), and the other 5 split into pieces each present in the reader's text (words poppler joins in its reading order). No misread letter. Controls: the reviewer's crafted files, where the reader read the wrong font, show as unexplained.

## The bar from here (Splinter, 08:06)

Backup protects a person from their own slip. A BLOCKER is a key that gets through in a PDF an ordinary program can write (Word, Pages, Chrome, LaTeX, Acrobat including saved changes and older page versions, scanners, Kosmos's own PDF maker). A file that has to be built by hand to fool the reader is a known limit, listed here and on the card.

### Known limits (hand-built files only)

1. A PDF whose header is not at byte 0 is not read by this reader (kosmos#10795, to be fixed after this slice).
2. An xref that points at an older definition of an object than the last one in the file: the reader walks the last definition, a viewer the one the xref names. Acrobat's saved changes add the new definition last and point at it, which is what the reader walks.
3. A form with no resources of its own drawn under fonts with the same names and different maps (read through the first page's fonts).
4. A ToUnicode map that says something other than the glyphs drawn. For an ordinary file the map is the font's own.
5. A stream typed as an image that holds text: read under every rule but the random-run one.
6. An XMP thumbnail whose bytes begin like a JPEG gets the JPEG allowance a .jpg file gets on main; a key with a known prefix is still refused there.
7. A string in an inline image's dictionary is read only as it is written, not decoded.

## Review round 10 (Sonnet), the last under Splinter's bar

The brief carried Splinter's sentence and Known limits 1 to 7. No crash, no slow file (60k xref entries in 78 ms).

- **BLOCKER, fixed:** saved changes keep an older page's content after its page object is replaced. Text no page draws was read only through the font maps of the pages the walk reached, so when the new page reused a font name (`/F1`) for a different font, the old text came out as other letters and a key in it was stored. Acrobat's saved changes are on the bar's list. That the name reuse happens in real Acrobat output is reasoned by the reviewer, not measured; it is fixed anyway, because the fix only adds readings. Now every font map written anywhere in the file, an older page version's and one inside an object stream included, is tried. A test (plain object and object stream) fails on round 9's code; 4 of 4 mutants killed.
- **Known costs (false refusals, the safe direction; each refused PDF is named to the person):**
  - a PDF carrying a C2PA Content Credentials attachment is refused as holding another file (seen on files from a document maker on this Mac);
  - a small PDF with a large flat image can pass the decode limit (100 times the file, 1 MB floor) and is refused as too big;
  - long contract addresses, hyphenated slugs and some URLs fire the random-run rule, as they do in a .txt file; the masker card #10787 is where that class is handled;
  - images in CCITT, JBIG2 or LZW, and fonts with a built-in encoding and no ToUnicode map, are refused as unreadable.
- **Left, as for text files:** a label on one line and its value on the next is not paired (the same-line rule of the masker).
- **NIT, left:** one repeated EmbeddedFile check is dead code after the decoded check.

Round 10 is the last round: its one BLOCKER is fixed, and Splinter's ruling ends the loop there.
- 610 PDFs after the fix: same counts, no file changed result against round 9, no file over 3 s.

### After the round 10 fix: Renet's read and Splinter's rule

Renet read only the round 10 fix and found the same class again: a saved change that writes the same font object number
again (pypdf's incremental save does) was read through the newest version only, so a key in older text was stored.
Splinter's rule, taken as given: if anything the text reading rests on (a font, its encoding, its ToUnicode map or
descriptor, a descendant font, a page's resources or font dictionary object) is defined more than once with different
content, the file is refused by name as text Kosmos cannot read back. No picking a version. A test covers a font, a
map, a resources object and a font dictionary object written again, and the same object written again unchanged
(taken); it fails on the round 10 code; 7 of 7 mutants killed. Cost on the 610: no file changed result (same counts,
none over 3 s), against Splinter's bar of about 2 percent.
Renet read those lines once. Her three points, all taken: a descendant-font array written again, and a /Differences
array written again, are now part of what the rule compares; and definitions are compared only for the objects the rule
covers, not hashed for every stream (the 610 run went from 28.6 s to 24.8 s). A test covers both arrays; it fails on the
code before; 5 of 5 mutants killed. 610: no file changed result.
