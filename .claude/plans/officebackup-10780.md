# officebackup-10780: office files in backups, and naming what is left out (kosmos#10780)

Asked by Splinter 12-11 04:20 after Mona Lisa's whole restore (#10517): Word, Excel, PowerPoint and most PDFs never
reach a backup, and nothing says so. Order: (0) secret-inside refusal test first, (1) look inside office files,
(2) name what is left out at backup and restore, (3) the room shows "not in the backup" instead of a dead button.
PDF is its own second slice right after this one (Splinter 04:22); backup is not switched on before it.

## 1. Office files (engine/backupoffice.js, wired in engine/backupscan.js scanFile)
- docx, xlsx, pptx, odt, ods, odp leave COMPRESSED_NAME; scanFile sends them to officeScan. Every other zip, epub,
  pages and numbers stays refused.
- Strict in-memory zip read; fail closed. No zip64, encryption, comments, other methods, multi-disk, duplicate or
  unsafe names. Records tile the file end to end (no unscanned gap). Local header matches its directory record.
  Each part inflates to exactly its stated size from exactly its stored bytes, and matches its CRC.
- Limits checked from the directory before inflating: 100 MB file, 5000 entries, 64 MB a part, 64 MB total (the
  backup's own cap on one file) and at most 100 times the file (1 MB floor), ratio 200:1 for any part over 1 MB, and
  4 MB of text parts in all (one text file's cap). Header fields that carry no content must hold what zip tools write.
- Type check: [Content_Types].xml for OOXML; a stored mimetype naming the matching OpenDocument type.
- Embedded objects are never opened (embeddings, OLE, macros, ActiveX, any part holding compressed bytes): refused.
  Excel's printerSettings*.bin is binary-checked. A part named like a credential file is refused by name.
- Text: a part whose bytes are UTF-8 with no NUL, or UTF-16, whatever its name (a part named as text that is
  neither is refused). Scanned by secretmask in three views: as written (namespace values blanked), the same with
  character references decoded, and as plain text (inline tags removed so split runs join, other element ends become
  line breaks). Generated labels are blanked only in their own parts. Text holding the masking placeholder is
  refused. Other parts: backupscan's binaryClean. Names and extra fields are scanned too. Anything that fires refuses
  the file. Never rewritten. (The review notes below record how each rule got here; these numbers are current.)
- Measured on 1,289 distinct real office files on this Mac: 1,267 taken (98%); 14 refused as holding something
  key-shaped, 7 for embedded objects, 1 not an office file. Before the namespace and generated-label blanking,
  98 of 205 docx were refused on long_token noise.

## Residuals, stated
- A key typed as a bookmark name, inside the Application element, or inside an xmlns value is not read.
- Mutant on the local-offset check survives: the position walk refuses the same gap via the signature read.
- Over-refusal: a long random-looking run in ordinary text (a link with an id in it) refuses the whole file,
  where a text file would be redacted. Safe direction.
- Review 1: compressed bytes inside a part (zip, gzip, zlib, xz, zstd, 7z, bzip2, a deflated PDF: backupscan's
  compressed()) are refused as embedded. Text parts are capped like text files (4 MB each, 16 MB in all), and all parts
  together may unpack to at most 100 times the file (1 MB floor). Real-file counts unchanged by this.
- Review 2: a folder entry may hold no bytes (or only an empty deflate stream). The text budget is now 4 MB for the
  whole file (one text file's cap) and 128 MB unpacked in all, real-file counts again unchanged. The download
  (dataexport) scans every office file in its worker. The backup run scans in process, yielding between files, as it
  does for a 4 MB text file.
- Review 3: text or a part name holding the masking placeholder (four bullets, also as character references) is
  refused, as backupscan refuses a text file holding it. An OLE container named .docx/.xlsx/.pptx and an OpenDocument
  file whose manifest has encryption-data read "password protected". All parts together now unpack to at most 64 MB,
  the backup's own cap on one file. Real-file counts unchanged.
- Residuals: a key in an attribute written as character references (other than the bullets) is read only as
  written. The fixed header fields (times, attributes, about 20 bytes a part) are not scanned. The download no longer
  counts office files on a Files page among #10157's waived files, so they are not the first dropped to fit. The
  iPhone room gets `gone` with `preview: null` but still draws its ordinary card (not built here).
- Review 4: the plain-text view also joins across deleted text, field codes, hyperlinks, content controls, moves,
  ODF links and DrawingML fields. The generated labels are blanked only in their own parts (bookmark names in word/,
  the app name in docProps/app.xml, the generator in meta.xml). Real-file counts unchanged. Parts named .html, .js and
  the like inside a package are checked as binary (printable runs), as the backup checks a binary file.
- Review 5: each part name goes through backupscan's name rules (less the compressed-name rule), so a part named
  .pgpass, id_ed25519 or .env is refused as that file would be. Header fields that carry no content must hold what
  zip tools write (versions, attributes), and a local header must repeat its record's version, time and date. Scanning
  those bytes as one binary was tried and refused a real file (times read as a token), so it is validation instead.
  Residual: a DOS time and date (4 bytes a part) is free; only a crafted file could carry text there.
- Review 7: UTF-16 parts (Word's customXml) are decoded and scanned; a NUL never reaches a text view; only the flag
  bits zip tools write are allowed. The office tests now use the real binaryClean.
- Review 6: a part is read as text by its bytes (UTF-8, no NUL), not only by its name, and such parts count against
  the 4 MB text budget. Text parts get a third view, as written with character references decoded, so an attribute's
  value is read decoded. This replaces the review 4 note that .html and .js parts were checked as binary. A key split
  by a non-inline element between two halves is joined only for the inline names listed (crafted files only).

## 2. Everything still left out is named, with its reason in plain words
- Backup panel (web/index.html pbWhyWords): an office reason (backupoffice.WHY) is already plain words and is shown
  as is (PB_WHY_PLAIN; engine/backupoffice-10780.test.js holds the list equal to WHY). A PDF is left out under its
  own reason (backupscan.PDF_WHY), shown as "a PDF: Kosmos does not back up PDFs yet". Zip and other compressed
  files now read "a zip or other compressed file: Kosmos cannot check inside it for passwords and keys".
- Restore: personalrestore detailsOf carries `leftOut` (path and why from the backup's manifest.skipped, first 200),
  personalrestorejob sanitizes it like `failed` and drops it for a remote session (counts only). The page lists
  "path: plain reason" under "N files were not in this backup (...)" in #pb-files-leftout, like #pb-files-failed;
  with no names it keeps the count sentence it always said.

## 3. A room says the file is gone instead of a button that leads nowhere
- attachments.withPresence(field, projectId): one or two stats in that project's own store folder. File there:
  unchanged. Record there, file not (a restore whose backup refused the file): `gone: 'backup'`. Neither:
  `gone: 'removed'`. Never throws; anything odd comes back as it came.
- server.js room route (JSON arm) runs it on each post's attachment(s). The card (pjAttachmentCard) for a gone
  file is a span, not a link, with "This file was not in the backup" or "This file is no longer here", and is not
  put in PV_ATTS, so no preview, Open in Finder or Download is offered for it.
- Not covered in this slice: DM attachments, task files and the iPhone room. They draw from the same field, so
  marking them is the same call at their routes; named here, not built.

## Weakest premise, parts 2 and 3
That a missing file whose record.json survived means "left out of the backup". The other way to get that state
(the file deleted by hand while the record stays) also gets "not in the backup", which is wrong words for a rare
case and never a dead button.

## Weakest premise
That 98% on one Mac's files is representative; the files here lean to xlsx from one source.

## After the review: Renet's attack (a492ac9fbf, kosmos#10780 issuecomment-7618783202)
Four ways in, each a crafted file: a key in docProps/app.xml <Application>, in a Word bookmark name, in an
OpenDocument meta:generator, or as a namespace value. All four were blanked before the scan. Fix (Renet's, Splinter
05:22): keep the blanking, and read what was blanked, as written and decoded, against every key shape except
long_token (the random-run rule those values set off). One test per way in, each red on the old code; the 1,289 real
files read as before. The fifth (a key in a PNG's compressed text) is older than this branch: kosmos#10784.
Renet's second try (3ed9cef9c5) found two more, both crafted: a secret only long_token knows, in those four fields;
and a key split between a bookmark name and its text, or over two names. Final rule (Splinter 05:27): blank only the
exact values apps write that read as random, measured on the 1,289 real files: Word's X + 39 hex bookmark names (97),
LibreOffice's 40 hex build hash after LibreOffice_project/, and namespace addresses on the standard schema hosts. All
else in those fields is ordinary text under every rule. A bookmark name is read inline in the plain view, and a run of
names is read again closed by a line break. One test each, red on 3ed9cef9c5; real files read as before.
Limit, stated on the card: what is left needs a file built by hand (a key shaped like Word's own id, or hidden in a
standard schema address), placed in the person's own backup, which their own key encrypts.
