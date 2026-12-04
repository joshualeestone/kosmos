# tornread-9450: a Windows sharing refusal is not a torn commitments record (kosmos#9450)

## Finished looks like
A read of an agent's commitments record on Windows that is refused for a moment while a writer renames over it
reads the record, instead of reporting the agent "unknown" for that poll; engine/commitments.test.js's racing test
stops counting that moment as a torn record (to be confirmed by the Windows CI shards over time; it cannot be
forced locally, and the racing test itself is unchanged). A refusal that lasts is still reported, as before.

## Evidence
12-02, PR #9721, run 46956897754: "reader observed 1 torn records out of 73085 reads on win32: unknown: its record
exists but could not be opened (x1; the file: stat ok, open ok ...)". A failed open, not half-written bytes. The writer
is write-then-rename (store.saveFlushed); on Windows an open at the rename instant is refused (EPERM/EBUSY/EACCES).

## Decision
Fix the reader, not the test's meaning of torn. Rejected: redefining torn in the test, because the product had the
same flicker (a holding agent reads unknown for one poll, which the restart dialog treats as "could not read").
Weakest premise: that the refusal is always shorter than 15 ms; if a scanner holds the file longer the read is still
unknown (honest, and no data lost: add() treats it as not absent).

## Steps
1. engine/commitments.js: the lstat and the read go through retrying() with one shared budget per record, win32 only, 2 retries 5 then 10 ms (15 ms at most per record) (Atomics.wait, sync like the reader), only
   on EPERM/EBUSY/EACCES; setReadForTests seam.
2. engine/commitments-winread-9450.test.js: ridden-out refusal per code, last try, still refused, other code not
   retried, not win32 read once, add() keeps a refused record.
2b. (From review.) The default read opens the record once, with O_NONBLOCK and O_NOFOLLOW (0 on Windows), and checks
   fstat on that handle (a regular file, under the size cap) before reading, so a file, folder, pipe or symlink renamed
   in after the lstat is refused, not read: NOT_FILE and TOO_LARGE sentinels name the reason. Tests: oversized
   (retried and not), folder, FIFO, symlink. EACCES stays retried: Node reports some Windows sharing refusals (a file
   pending delete) as EACCES, and the cost of a lasting denial is stated in the comment.
3. Controls: with no retries the win32 refusal tests fail; a fresh budget for the read fails the shared-budget test; the lstat without the retry fails the two lstat tests.
