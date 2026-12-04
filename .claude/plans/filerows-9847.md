# filerows-9847: how a file row writes its size, its date and its fingerprint (kosmos#9847)

From Mona Lisa's design review of kosmos#9843 (fleetbuilders m9323). Renet handed the card over (m9333).

## Change
- `pjSize`: under 1 KB, "N bytes" ("1 byte" for one), not "N B". KB and MB unchanged. One function, so every size on the
  page changes with it (attachments, the Files card, previews).
- `fileDay` (new): a file row's date with the month as a word ("Dec 3"), and the year only when it is not this year
  ("Dec 3, 2025"), the form the rest of the board uses. Used by `agentFileRow`, `agentDirRow` and `pjDocMeta`.
- The fingerprint (#6761) leaves the visible small line of the Files screen row and the Documents view row. It stays on
  the row's hover text (the whole value) and its spoken description (the short form), and a new line under the file's
  name in the preview's bar shows the short form for every kind of preview, so a phone, with no hover, still sees it
  (review 1 found the phone had none; review 2 found a first attempt, in the fallback card's meta, showed only when the
  preview failed). `kosmos fingerprint` prints any file's, and /documents and /files carry it for agents.

## Decision on the fingerprint
#6761 put a short sha256 "beside every file in Files lists" so a revised file handed over is not mistaken for an earlier
one. That need is an agent's or a careful person's, comparing two files; the CLI and the hover meet it. In the visible
line it was twelve hex characters nobody running a business can use, the longest thing in the line, and it filled in a
moment after the Documents view opened, so one row read two ways. Rejected: keeping it visible but shorter (still hex);
moving it to a file-details panel (there is no such panel for a row today; the hover is the row's details).
Known limits: a file the preview does not open (.docx, .pptx, .zip, .heic, a PDF on a Windows board) downloads on a
tap, so on a phone its fingerprint is not shown anywhere on the page; an agent, `kosmos fingerprint`, or the hover on a
computer is the way to it. Weighed against keeping hex in every row for everyone, decided for the row; a details view
for such files would close it and is not this card's. A preview opened in the seconds before the Documents view's fill lands shows no fingerprint (the row
showed none either); a screen reader hears it through aria-description alone, whose support is uneven in older Safari.
Weakest premise: that nobody compares fingerprints by eye in the list. What would change it: a person or agent asking
for it back in the row.

## Not changed
- Other dates on the page (task dates, chat times) already name their month or are out of this card's rows.
- The 12px small-line size in the Documents view is #9846's (Renet), which joins this line by hand if it lands second.
- Two phone rows that already differed from the board before this card, left for their own card: the board's narrow agent
  Files panel shows the size only (the date on hover, #6497) where the phone's agent page shows both, and the board's
  folder rows show a date where the phone's show none.
- The phone follows the board's size, order and fileDay; only the calendar differs, where a phone is set to a non-Gregorian
  calendar (an era year).

## Done when
A Documents row and a Files screen row show no hex in their small line, with the whole value still on hover; a size
under 1 KB reads "N bytes"; a date names its month. Tests: web.filerows-9847.test.js, web.fingerprints-6761.test.js,
each mutation-checked.

## Mona's design review (12-03 20:52)
- Kept: no fingerprint on a phone for a file the preview does not open; a details sheet is the place if it is asked for.
- Both lists write the date first, then the size (the lists sort by date): the Documents view was size first.
- A file from another year already shows its year (fileDay), pinned in web.filerows-9847.test.js.
- The agent's Files screen small line is 12px (--text-callout) in the same muted ink, the size #9846 gives the
  Documents view; the narrow panel and the project rail keep the caption size (size only, narrow columns).
- A shot of the preview's bar with the fingerprint line: the files-preview-fp-9847 screen in mobile-shots.js.
