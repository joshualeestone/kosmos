# postattach-11852: reading one room post lists its attachments (kosmos#11852)

From the daily feedback of 2026-12-25 (0.8.76, mac): `kosmos room <id> --post mN` showed the post and its reply status but not its files, so the reader had to look up the delivery record to find which copies were sent.

## Change

- `server.js`, the room's text read (`?as=text&post=mN`, both CLIs): under the one post, `postFileLines` adds a `[kosmos] [mN] has N attachment(s):` line, then one line per file:
  - the file name (quoted, with control characters flattened)
  - its exact size in bytes
  - its id
  - its sha256 if the file is still in the room's store, so it can be compared with a local copy
- A file over 16 MB is not hashed here: the read is synchronous, and a cap keeps one read from holding up the board. A file no longer stored says so. Any other failure says the file could not be hashed, and the read still answers.
- Only the one-post read. A plain room read and `--since` keep one line per post, because many readers and tests rely on that shape.
- Both CLIs print the board's text as it comes, so Mac and Windows get the lines with no CLI change.

## Rejected

- **Storing a sha256 in each attachment's record at upload.** It would cover large files, but it changes the record and row shape for every message and leaves older records without one. It can be added later if the 16 MB cap bites.
- **Listing files on every room read.** That breaks the one-line-per-post shape for no gain the card asked for.

## Tests

`server.postattach-11852.test.js`:
- Two files named `report.txt` on one post: both are listed, each with its own size, id and sha256.
- A plain read lists no files (control).
- A file removed from the store is listed with "no longer stored, so not hashed".
- A post with no files gets no attachment line (control).
- Mutant: removing the lines from the post's output fails 2 of the 3 tests.

Focused sweep: 93 files that read the room text, use `rowFields`, or are guard, audit or meta tests.
