# postattach-11852: reading one room post lists its attachments (kosmos#11852)

From the daily feedback of 2026-12-25 (0.8.76, mac): `kosmos room <id> --post mN` showed the post and its reply status but not its files, so the reader had to look up the delivery record to find which copies were sent.

## Change

- `server.js`, the room's text read (`?as=text&post=mN`, both CLIs): under the one post, `postFileLines` adds a `[kosmos] [mN] has N attachment(s):` line, then one line per file. Each line gives:
  - the file name, quoted and flattened onto one line (C0 and C1 controls and line separators made spaces; every format character removed except the two joiners, U+200C and U+200D, which emoji and some scripts need)
  - the size the post recorded, in bytes
  - the id
  - the file's sha256, so it can be compared with a local copy
- The sha256 is given only when the file is a plain file in this room's own store. The file is looked up only in this room's folder (`attachments.storedIn`), never by searching the whole store, so one read stays cheap and a file held elsewhere is never hashed. A file not found there is listed as not found, whether it was removed or never belonged to this room.
- The file is opened once, with `O_NOFOLLOW` where the platform has it and `O_NONBLOCK`, then checked with `fstat` and read through the same descriptor, at most the size it was charged. A link in the file's own place, anything that is not a plain file, and any file that could not be opened or read are listed as "could not be hashed". Not covered: a link higher up (the owner or id folder); only Kosmos writes the store.
- A name is cut to 160 characters on its line.
- One read hashes at most 16 MB in all, because the read is synchronous. A file past that is listed without a hash.
- If the stored copy's size no longer matches what the post recorded, the line says so, whether or not it was hashed.
- A file the post marks as cut short says it did not arrive whole (kosmos#9016).
- The hash is of the stored file. An agent may have been handed a smaller copy of a large picture, and that copy hashes differently.
- Only the one-post read. A plain room read and `--since` keep one line per post, because many readers and tests rely on that shape.
- Both CLIs print the board's text as it comes, so Mac and Windows get the lines with no CLI change.

## Rejected

- **Storing a sha256 in each attachment's record at upload.** It would cover large files, but it changes the record and row shape for every message and leaves older records without one. It can be added later if the 16 MB cap bites.
- **Listing files on every room read.** That breaks the one-line-per-post shape for no gain the card asked for.

## Tests

`server.postattach-11852.test.js`:
- Two files named `report.txt` on one post: both are listed, each with its own size, id and sha256. A plain read and a `--since` read list no files (controls).
- A file removed from the store is listed but not hashed.
- A file held by another room is listed but not hashed.
- Two 9 MB files: the first is hashed, the second is past the 16 MB limit and is not hashed. Sizes show commas.
- A row with only the older single `attachment` field is still listed.
- A folder in a stored file's place is not hashed.
- A stored copy whose size changed says so.
- Control and format characters in a name (zero-width space, bidi override, a tag character) are flattened, and a cut-short file says so. Joiners in an emoji name are kept.
- A link in a stored file's place is not hashed; a long name is cut to 160 characters.
- A post with no files gets no attachment line (control).

Mutants, each run against its own test:
- Removing the lines from the post's output fails 2 of the 3 original tests.
- Removing the own-room check fails its test.
- Not spending the shared limit fails its test.
- Listing files on `--since` reads too fails the `--since` control.
- Removing the format-character strip fails its test.
- Dropping `O_NOFOLLOW` fails the link test (skipped on Windows, where a symlink needs extra rights).

The plain-file check has no mutant of its own: a folder also fails the read, which is caught and gives the same line. The check is there for a FIFO, which would block the read, and a test of that would hang the suite when the check is missing.

Focused sweep: 93 files that read the room text, use `rowFields`, or are guard, audit or meta tests.
