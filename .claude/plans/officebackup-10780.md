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
- Limits checked from the directory before inflating: 100 MB file, 5000 entries, 64 MB a part, 256 MB total,
  ratio 200:1 for any part over 1 MB.
- Type check: [Content_Types].xml for OOXML; a stored mimetype naming the matching OpenDocument type.
- Embedded objects are never opened (embeddings, OLE, macros, ActiveX, any part that is a zip by its bytes):
  refused. Excel's printerSettings*.bin is binary-checked.
- Text parts: UTF-8 only, scanned by secretmask twice: as written (namespace values blanked) and as plain text
  (inline tags removed so split runs join, other element ends become line breaks, entities decoded). Generated
  labels are blanked in both views: bookmark names, Application / meta:generator. Other parts: backupscan's
  binaryClean. Names and extra fields are scanned too. Anything that fires refuses the file. Never rewritten.
- Measured on 1,289 distinct real office files on this Mac: 1,267 taken (98%); 14 refused as holding something
  key-shaped, 7 for embedded objects, 1 not an office file. Before the namespace and generated-label blanking,
  98 of 205 docx were refused on long_token noise.

## Residuals, stated
- A key typed as a bookmark name, inside the Application element, or inside an xmlns value is not read.
- Mutant on the local-offset check survives: the position walk refuses the same gap via the signature read.
- Over-refusal: a long random-looking run in ordinary text (a link with an id in it) refuses the whole file,
  where a text file would be redacted. Safe direction.

## 2 and 3: see below (added as built)

## Weakest premise
That 98% on one Mac's files is representative; the files here lean to xlsx from one source.
