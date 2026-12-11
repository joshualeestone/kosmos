# pdfheader-10795: a PDF whose header starts a little way in is read as a PDF (kosmos#10795)

## Problem
Four places decide "this is a PDF" only when `%PDF-` is the first five bytes: backupscan's compressed test and PDF
route, dataexport's `isPdfBytes`, and backuppdf's own check. PDF readers accept a header up to 1,024 bytes in (a
MacBinary or mail wrapper, a byte-order mark, saved web headers). Such a file is a working PDF, but it never reached the
PDF reader, so a key in a compressed stream was not seen and the file was stored. Same on main and on #10780.

## Call
One exported helper, `pdfHeaderAt(buf)` in engine/backuppdf.js, used at all four sites:
- 0 when the file starts with `%PDF-` (as before, any version text);
- further in, only a versioned header (`%PDF-1.x`, `%PDF-2.x`) whose start is before byte 1,024;
- otherwise -1.
The reader starts its walk at the header and reads the bytes before it as any other bytes (every rule).
The card asked for xref offsets to be shifted by the header position: not needed, the reader walks objects and never
follows an xref offset (it only checks their syntax).

A header found further in on a file the reader cannot walk (damaged, or no objects: text that mentions a header) goes
on as other bytes, where the compressed test still refuses any `/FlateDecode` after a header. So a note mentioning
"%PDF-1.7" is scanned as text, not refused as a broken PDF; a broken PDF with deflated data is still refused.

Rejected: any `%PDF-` within 1,024 bytes (source code and notes that name the header would route to the PDF reader and
be refused as damaged); falling back at byte 0 too (a damaged PDF at byte 0 is refused today, kept).

## Tests
engine/backuppdf-10795.test.js: the helper's edges (0, 128, 1023 accepted, 1024 not, an unversioned mention not); a key
in a compressed stream after 5, BOM, 128 NUL and 1000 bytes of prefix is refused, each with a clean twin taken byte for
byte, CONTROL at byte 0; a key in the prefix; a text mention stored and a broken later-header file refused; the export's
header test. Six mutants (no later header, walk from 0, prefix unread, no fallback, compressed test at 0 only, boundary)
all killed.

## Measured
- 610 real PDFs (all with the header at byte 0): unchanged, 481 taken, 108 secret, 7 fontText, 7 tooBig, 4 damaged,
  2 embedded, 1 encrypted; 26.7 s, none slow.
- The sweep for non-PDF files carrying a header further in was stopped at 11:04 to give the heavy slot to the 0.8.59
  merge pool (Splinter 11:04); it runs again after 13:30.

## Weakest premise
That the 1,024-byte window and the versioned form cover what ordinary programs write. Poppler and Acrobat use 1,024;
every real header seen is `%PDF-1.x` or `%PDF-2.0`.
