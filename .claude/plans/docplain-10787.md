# docplain-10787: Word, Excel, PowerPoint, OpenDocument and PDF files read with the plain-text option

Card: #10787 (slice 2). Slice 1 (PR #10816) gave secretmask `{ plain: true }` (plainShape) and made backupscan ask for
it; the document readers did not, so a document holding a commit link or a long slug was still left out of the backup
whole (April's 12-15 and 12-21 comments on the card).

## What
- `engine/backupoffice.js`: the part-name check (`textClean`) and the main text views ask `mask(..., PLAIN)`.
- `engine/backuppdf.js`: `readText` asks `mask(t, PLAIN)`.
- Not changed: the office blanked-value pass and the PDF `readTight` pass. Both already skip the random-run rule
  (`long_token`) entirely, which is the only rule `plain` relaxes.

## Decisions
- Same option, same scope as backupscan: every named key rule still runs first; only the random-run rule reads plain
  URL paths, slugs and commit ids as text. Rejected: a document-specific list of shapes (a second copy of plainShape).
- Not in this slice: the card's document title `PCH-500mi-Big-Opportunities-2026-06-29` still fires under plainShape
  (two marks to two words); that is a plainShape rule change, security-sensitive on its own, for a later slice.
- Weakest premise: a secret cut into pronounceable lowercase pieces with - or / between them reads as plain (the
  residual plainShape already documents for text files); documents now share it.

## Tests
- `engine/backupoffice-10780.test.js`, `engine/backuppdf-10780.test.js`: a commit link, a tree link and a long slug in
  docx, xlsx, pptx, odt and PDF are taken byte for byte, plus a dated news link and a slug the old rule refuses (measured; a
  slug of short words already passed the old rule); a slug-named part is taken and a random-run part name refused; a random run in the same place is refused (control), and a
  named key beside a plain link still refuses. Mutant: with `PLAIN = {}` both new tests fail.
