# tornwhy-9450: the torn-read test says what each bad read was (kosmos#9450, slice 1)

## The card
Seen once on the hosted Windows runner (PR #9439, run 46326263935, windows shard 4): engine/commitments.test.js "a
reader never observes a torn record while writers are racing" failed with "reader observed 1 torn records out of 1874
reads", and nothing more. Not known: whether that was a real torn read on NTFS, or the test counting something else
as torn. Ask: make the next red say what the torn read contained and how the write was done, then fix the writer or
the test's definition of torn.

## What the test counts as torn (read from source)
Any read that is UNKNOWN for a reason other than "never reported", or a list that is not 150 long. UNKNOWN covers
four different things in engine/commitments.js parseRecord: the stat failed ("could not be examined"), the open failed
("exists but could not be opened"), the bytes did not parse ("could not be read"), or the shape was wrong. Only the
last two are a torn record. The writer is store.saveFlushed (securewrite atomicOnly: a unique temp, flushed, renamed).

## Finished looks like (this slice)
A red names, per kind of bad read: the read's own reason (so a failed open or stat is told apart from bytes that did
not parse), or the short list's length; how many reads were of that kind; the platform; and the record file's size and
first 24 bytes read again at once (or why it could not be read), with the codes of a stat and an open tried again at
once (review 1: parseRecord keeps no code, and EPERM, EBUSY and EACCES want different fixes), and an intact record's size
at the end. A green prints as before, and reads nothing extra.

## Decisions
- Diagnostics only; the definition of torn is NOT changed. My guess is that on Windows a reader can fail to OPEN while a
  rename replaces the file (a sharing violation), which is a transient unknown, not a torn record. But nothing recorded
  which kind the one red was, and changing the definition on a guess could hide a real torn write. Slice 2 decides from
  the next red: fix the test's definition if it is an open or stat failure, or the writer if the bytes were partial.
- The file's bytes are re-read after the bad read, so they may already be the next write's; the message says "just
  after" for that reason.
- Weakest premise: that the next Windows red comes soon enough to matter. It was seen once in many runs.

## Tests
Perturbed: with the writer made a plain fs.writeFileSync (no temp, no rename), the test goes red with "reader observed
49 torn records out of 1313 reads on darwin: unknown: its record could not be read (x49; the file: 68208 bytes just
after, starting ...)". Restored: engine/commitments.test.js 65/65.
