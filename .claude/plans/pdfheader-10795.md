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

A header found further in, on a file with no PDF object before its first non-PDF syntax (text that mentions a header),
is "not a PDF" and goes on as other bytes, masked as text. Once an object was read, the file is a damaged PDF and is
refused (review 1: a MacBinary resource fork after %%EOF). The compressed test stays at byte 0 (review 1: widening it
made the export copy a note mentioning a header and /FlateDecode unmasked). The prefix is read after the walk, so a
note with a key before a header mention is masked, not refused whole.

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
- The sweep for files carrying a header further in (stopped at 11:04 for the merge pool) ran at 14:10 CST over
  ~/work, Documents, Downloads and Desktop: 3,415,979 files read, 2 with a header after byte 0 (one .swift, one .py
  source file mentioning it), both stored, as a text mention should be. No real PDF on this Mac has a later header.

## Review round 1 (Opus)
Two BLOCKER-class finds, both in this change: the wider compressed test made the export copy such notes unmasked, and
the fallback on "damaged" stored a MacBinary PDF with a resource fork and a key not deflated. FIXED: compressed test at
byte 0 again; fall back only on "not a PDF" (no object read). MINORs: prefix read after the walk; a PDF whose page text
mentions a header is taken again (the byte-0 test); the export test is a behaviour test (isPdfBytes exported). Four
mutants, all killed.

## Review round 2 (Sonnet): converged
No BLOCKER, no MAJOR. Keys in deflated streams behind PJL, MacBinary, BOM, HTTP and mail prefixes are all refused (the
base stored four of them); clean twins taken. "notPdf" is reachable only with no object read; the prefix read cannot
be skipped; export path consistent. MINORs, all in the safe direction and recorded below: PJL end-of-job trailer, a
long random token in a mail prefix, and more PDF-syntax lines in notes. NIT: pdfHeaderAt is called twice (cheap: it
reads 1,032 bytes).

## Known limits and costs
- A header further in followed by deflate data and no PDF object at all is read as other bytes (hand-built; main does
  the same).
- A note quoting PDF syntax lines (`xref`, `trailer`, `startxref`, `N G obj`, a shell heredoc writing a PDF) after a
  header mention is refused as damaged (safe direction; files with the header at byte 0 already behave this way).
- Bytes after %%EOF make a PDF damaged: a MacBinary resource fork, and a PJL end-of-job trailer (`ESC%-12345X@PJL EOJ`)
  on a printer job, so a clean PDF saved with one is refused (safe direction).
- A prefix holding a long random token (a mail Message-ID, a DKIM signature) refuses the file under every rule, as the
  base does under another reason.

## Weakest premise
That the 1,024-byte window and the versioned form cover what ordinary programs write. Poppler and Acrobat use 1,024;
every real header seen is `%PDF-1.x` or `%PDF-2.0`.
