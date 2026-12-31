# roomfiles-12071: kosmos room says which files a post carries (kosmos#12071)

## Finished looks like
In `kosmos room <project>` (and a `--since` read), a post that carries files shows on its own line which files, for example `[m5] rex (with 2 files: a.md, b.pdf) -> the room: ...`. A post without files shows nothing extra. `--post` is unchanged: it already lists every file in full (#11852). Both CLIs get it, because the board renders the room text (`?as=text`).

## Change
- server.js `postFilesNote(m)`, beside `postFileLines`: the same files the one-post read lists (a valid 24-hex id), at most 3 names, each cut to 40 characters, then "and N more". A name loses control and format characters, square brackets, guillemets, angle brackets and arrow characters, and keeps a parenthesis only in a pair it closes itself (so "report (2).pdf" is shown as it is). The filter is shared with `postFileLines` as `postFilesShown`.
- The room text line builder adds it with the post's other notes (answering, corrects, replaced by) when `readPost === null`.

## Decided
- The note goes before the arrow, not at the end of the line as the card proposed. The words come last and are the author's, so a note after them could be typed by anyone and read as Kosmos's. Before the arrow it sits where only Kosmos writes. The same reasoning is why a name cannot carry brackets, an unpaired parenthesis or an arrow. Review round 1 found a one-pass "->" strip let "->>" rebuild an arrow, so every ">" goes; round 2 found stripping all parentheses renamed ordinary files, so pairs stay.
- The count uses the same id filter as `--post`, so the two reads agree on how many files a post has.

## Weakest premise
That nothing reads the room line by its shape. A grep of engine, tools and install found no parser of `who ... -> ...`, and every test that reads room text passes (37 files, 660 tests). Something outside the repo that splits on the first " -> " would still work, because a name can no longer contain one.

## Verify
- server.roomfiles-12071.test.js: one and two files; no files (control); `--post` unchanged; `--since` carries the note; five files; an older single-attachment row; a name faking the arrow, a doubled arrow, look-alike arrows, a crossed parenthesis; paired, stray and cut parentheses; a line separator; a nameless file; a long name.
- Every test reading room?as=text; the repo lints; the validation helper.
