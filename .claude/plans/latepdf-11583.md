# latepdf-11583: a PDF whose header starts past 1,024 bytes gets a second look for keys

Card: kosmos#11583. Follow-up to kosmos#10795 (plan `pdfheader-10795.md`).

## The gap

#10795 sends a file to the PDF reader when its header starts within 1,024 bytes, the limit Acrobat and Poppler use.
With more bytes before the header, the backup key check (and "Download my Kosmos", which uses the same check) reads the
file only as plain bytes. A key inside the PDF's compressed text is then never seen, and the file is stored. macOS opens
such a file, and a saved web response with long headers is one way to get one.

## The decision

When the window finds no PDF (no header there, or only text that mentions one), each versioned header after it
(`%PDF-1.x`, `%PDF-2.x`; the first 16) gets a second look from the PDF reader, **for keys only**. The reader is given
the bytes from that header on; the bytes before it are scanned as other bytes, as before. If the reader refuses with "something inside it looks like a password or key", the file is
refused. Any other answer (not a PDF, damaged, encrypted, could not be checked, clean) changes nothing: the file goes on
as plain bytes, as before.

- The 1,024-byte window stays the test of what IS a PDF (`pdfHeaderAt`, used by the compressed test, the PDF route and
  the export's off-thread choice). The new list (`laterHeaders`) never makes a file a PDF.
- So the change can only add a refusal, and only for a file the reader finds a key in.
- Every listed header is tried, not only the first. A mention of a header in text, or a clean PDF, can come before
  the one that holds a key (review 1: three earlier ones used to use up the tries).
- The search starts after a mention the window found, so a mention in the first 1,024 bytes does not turn the second
  look off (review 1).
- Reading only from the header on means a long prefix does not use up the reader's text budget before the streams, and
  the prefix is judged once, by the plain scan, never more strictly by the reader (review 1).

### Rejected

- **Keep the limit.** macOS opens these files, so "no reader shows it" is not true.
- **Widen the window to the whole file, with the reader's full verdict.** Measured once on main with a scratch
  script (a copy of the reader with the window widened, not a test): of 41 files in the repo that contain `%PDF-`, 25
  have a versioned header past byte 1,024, and none of them would be refused. But a file that embeds
  a raw PDF past the window (an uncompressed archive, a disc image) would be refused as a damaged PDF, under a reason
  that names a PDF the person never saw.
- **Decide by the .pdf name.** The scanner and the export both choose the PDF reader by bytes, whatever the file is
  called; a name rule would be the one exception.

### Weakest premise, and what would change it

- **Cost.** The second look is a PDF walk on files with a late versioned header, bounded by the reader's own caps
  (MAX_FILE, MAX_TEXT, MAX_DECODED), with up to 16 walks, each over the bytes from its header on (a latin1 copy each).
  Review 1 measured 3 walks of a 90 MB file at 22 ms. The export sends files of 1 MB and over to its worker; the backup
  calls the scanner on the board's thread for every size. A real file kind where that is slow would change this.
- **Known remaining limits:** a late PDF that the reader refuses for any other reason before it reaches the stream
  with the key is not read for keys: damaged (bytes that are not PDF syntax), an embedded file object first, or
  encrypted (review 2 measured these). Past 16 headers in one file the rest are not read. All go on as plain bytes, as
  before.
- **Accepted (review 2):** text past the window that holds PDF syntax (objects, a trailer) with a plain key in it is
  now refused, where main masked the key and took the file. It is PDF-shaped bytes holding a key, so refusing is the
  safe side; the test records it with main's answer as the control.
- **Cost, measured by review 2:** 16 crafted headers in front of 64 MB of zeros took 3.1 s against 0.9 s with none,
  on the board's thread. No real file shape found near that.
- The second look runs before the compressed-content test, so an uncompressed archive holding PDFs is now walked
  where main did not walk it; that only adds a refusal for a key.

## Files

- `engine/backuppdf.js`: `laterHeaders(buf, from)` and `LATE_TRIES`; `pdfScan(..., at)` takes the header position, checked
  to be a versioned header there; the latin1 copy is made after the header test.
- `engine/backupscan.js`: in `scanFile`, when the window finds no PDF, each later header gets the second look.
- `engine/dataexport.js`: a comment only (the off-thread choice uses the window, not the later headers).
- `engine/backuppdf-latepdf-11583.test.js`: 13 tests.

## Tests and checks

- Key PDF after 1,024, 1,025, 2,000 and 100,000 bytes refused; clean twins taken byte for byte. Control: at 1,023, the
  full reader refuses as before, and the same key as plain text is masked (so the refusals are the reader's).
- The name does not matter; a mention before the PDF; two PDFs, the first clean; a damaged late PDF taken as plain bytes
  (control: refused inside the window); a bad header position answers not a PDF.
- Review 1 cases: a mention inside the window; four mentions or four clean PDFs before the key; 5 MB of text before
  the PDF; a clean late PDF gives the same answer as its twin with the header spoiled (control: with a key it differs).
- Mutants (each makes a test fail): no second look; any refusal counts; first try only; no guard on laterHeaders' start;
  search from byte 0; no cap; only when the window found nothing; searching from the window's end after a mention; the whole buffer instead of from the header; a cap
  of 3. The checks on pdfScan's position survive their mutants: a bad position reaches a walk that finds nothing and
  answers not a PDF either way, so they are kept as cheap guards, not counted as tested.
- Existing backup tests: backuppdf, backupscan, dataexport, backupsnapshot and backupoffice test files, 334 of 334.
