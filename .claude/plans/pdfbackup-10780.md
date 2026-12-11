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
