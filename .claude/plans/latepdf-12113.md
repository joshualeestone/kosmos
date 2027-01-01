# latepdf-12113: a late PDF the reader could not check all of is refused (kosmos#12113)

## Problem
A file whose PDF header starts more than 1,024 bytes in gets the kosmos#11583 second look from the PDF reader
(engine/backuppdf.js). On main only a key (WHY.secret) refused the file; every other answer sent it on to the plain-bytes
scan, which cannot read inside the PDF's compressed streams. So a real PDF whose text the reader could not read back
(WHY.fontText), or whose part could not be fully checked (WHY.unchecked), was stored with a key inside it.

## Change
engine/backupscan.js, the late-PDF loop in scanFile: a reader skip refuses the file unless it is WHY.notPdf. The reader
is given the bytes from one byte BEFORE the header (at 1), so it answers notPdf when it read no object (a mention) and
damaged once it read one; review 1 measured that damaged let a key through when any bytes followed a real PDF. The whole
buffer is not passed because the reader reads the prefix as text (a 5 MB prefix would answer tooBig, #11583 review 1).

Refused now, past the window: fontText, unchecked, tooBig, encrypted, embedded (and secret, as before).
- tooBig: the reader's whole-file cap (100 MB) refuses before it parses, but every scanFile caller is bounded below it
  (backupsnapshot MAX_FILE 64 MB, which dataexport uses too), so on these paths tooBig comes from inside a parsed PDF.
- kosmos#12108 (Angel, runsplit-12108) refuses one cause in the same loop (a run over its 4 MiB cap); its throw comes back
  from pdfScan as WHY.unchecked, which this rule refuses too. Agreed with Angel: whoever merges second keeps both returns.

## Tests
engine/backupscan-latepdf-12113.test.js: fontText late refused with a key and clean (control: the reader says fontText;
at byte 0 it is refused); unchecked late refused; the key case unchanged and a readable clean late PDF still taken byte
for byte; a header mention past the window still stored (control: the reader answers notPdf).
Red-capable: with main's condition restored the first two refusal tests fail; with the round 1 line (reader given the
buffer from the header, at 0) the tail test fails; with the xref/trailer answers put back to damaged the review 2 mention
test fails.

## Not done
- encrypted and embedded late PDFs are refused by the rule but have no fixture here.

## Review 1 change
- damaged now refuses past the window too; the #11583 test that pinned damaged going on is rewritten to assert the refusal.
- Not covered by a fixture: a reader bug (a thrown error answers unchecked, which refuses).

## Review 2 change
- engine/backuppdf.js: after a late header and before any object, an xref or trailer line that does not parse answers
  notPdf, like any other non-PDF syntax there (it answered damaged, so prose such as "trailer is the last part" was
  refused). After an object it is still damaged. Tests for both sides, with a byte-0 control.

## Review 3 change
- A damaged answer past the window is reported as WHY.lateDamaged ("it holds a PDF that is damaged or has more data
  after it..."), not WHY.damaged, because the file is not itself a PDF and "it is damaged" read wrong on a notes file.
  Added to backuppdf WHY and to web/index.html PB_WHY_PLAIN (the #10780 test keeps the two lists equal). Inside the
  window the answer is still WHY.damaged, as on main.
- A test pins the notes-file case (a markdown note quoting a whole PDF object past the window is refused, with the
  lateDamaged reason).

## Review 4 change
- The review 2 xref/trailer loosening applied inside the window too (pdfHeaderAt 1 to 1023), where main answered
  damaged; a bad xref line there let a key in a later stream through. It now applies only on the second look (`at`
  given); inside the window it is damaged again. Test pins the in-window refusal with a key, with a late control.

## Rebase onto kosmos#12108 (Angel, merged 05:41) and review 6
- The late-PDF loop keeps both returns: Angel's `stopped` check (a binaryClean throw refuses with "could not be checked")
  is read first, then this card's rule. The branch was squashed to one commit and rebased onto main 520936d208.
- Review 6: a compressed container holding a stored late PDF (a zip) got the late-PDF reason before the compressed check
  and lost its `verdict: 'compressed'` (so it was no longer cached as skipped). Now any refusal but a key leaves the
  loop and the compressed answer below decides. Test with a key control.

## Known limits (kept, not fixed here)
- Text that holds a whole PDF object (a markdown example, a source template) past the window is refused (lateDamaged).
  That is the fail-closed side of the review 1 rule.
- Any uncompressed container holding a real PDF with other bytes after it (tar, mbox, a database blob) is left out
  whole as damaged, for the same reason.
- One junk line (or, past the window, a bad xref or trailer line) between a late header and its first object makes the
  reader answer notPdf, so such a PDF goes to the plain-bytes scan (the #10795 mention rule; no normal producer writes
  it). Past the window this is still tighter than main, where the second look refused only a key.
- Past LATE_TRIES (16) headers the rest are not read (older than this change).
