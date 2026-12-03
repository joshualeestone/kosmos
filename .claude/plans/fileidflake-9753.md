# fileidflake-9753: the id-collision arms inject their collision

Card: joshualeestone/kosmos#9753. On a Windows CI runner (run 47000273805, windows shard 4, 12-03 00:15 UTC),
engine/usage-cursor-5759.test.js's #9397 arm failed: "no colliding pair could be made on this disk: 2454 rounds of 64
files in 45013 ms, ended by the 45 s bound". The same arm had failed once before (#9397).

## Cause

test-support/colliding-ino.js finds two files whose 64-bit NTFS ids are equal as JavaScript numbers. A pair exists
only once the disk has reused file records 32 times (the sequence number passes 2^53), and other writers on a busy
runner take the freed records. So whether a pair turns up in 45 s depends on the runner, not on the code. Three test
files ran that search: the cursor arm (#9397), undo's arm (#9435), and bigint-ino.win32-7229 (#7229). Each runs in its
own process, possibly in parallel shards, competing for the same records.

## Change

- **Cursor arm (#9397):** usage.js reads every id through `projects.exactOpenedStatAsync` (looked up at call time).
  The test WRAPS it for that arm: it calls the real function (on Windows that still sets the exact id and volume on
  the real Stats object, and the arm checks that id against a BigInt stat), sets the same two values itself elsewhere,
  and then overrides only the number `ino` with a shared value (4242). A real replacement (rename over, same size, seam and mtime) then has the same number id and a
  different exact id: the Windows shape. A control asserts that the cursor read the injected stat.
- **Undo arm (#9435):** `credentialVerdict` reads the protected file's id with one `fs.statSync(f, { bigint: true })`.
  For that arm the read of the protected file returns id 2^60; the candidate's stat carries 2^60 + 1. As numbers both
  are 1152921504606846976. A control shows that the same exact id is still refused.
- Both arms now run on every platform (they were Windows-only skips elsewhere).
- **bigint-ino.win32-7229 keeps the real-disk search.** Its job is the platform fact (NTFS makes such pairs), so it
  must use a real disk. It is now the only caller.

## Found in CI (20f27ecd0a)

Removing undo.ino-9435's unused `WIN` constant (review 1) removed the file's only Windows signal, so the Windows job's
text-based selection (`speaksWindows`) silently dropped it: the run executed 435 files and not this one. Fixed by
listing it in `ALSO`. Class guard in engine/windows-tests-1777.test.js: every file the Windows time table has measured
and that still exists must still be selected (it reds and names undo.ino-9435 without the fix). The same run's one red,
engine/win32oldbuilds-5960 (EPERM renaming a held build folder), is a file this branch does not touch; it passed on
main's last seven Windows runs.

## Measured

- Mutating usage.js to compare `fst.ino` only reds the cursor arm. Mutating `sameFileId` to compare `Number()`s reds
  the undo arm. Restored, both pass. The three files: 32 pass, 9 skipped (Windows-only), 0 fail on this Mac.

## Rejected

- **Raising the 45 s bound:** the windows-tests runner gives every test 60 s, and a longer search only moves the
  failure (#8368 chose 45 s for exactly that).
- **Skipping on no pair:** the arms say "never a silent skip", for a reason. A skip would hide a broken search forever.
- **Searching once and sharing the pair across files:** each file is its own process.

## Weakest premise

The Windows branch of the cursor wrapper (the real function's exact id checked against a BigInt stat) has not run
here: this Mac takes the other branch. The Windows CI shards run it. And: that an injected stat proves what the real
collision did. It does for these two arms: both decide on (number id,
exact id), and the injection gives exactly that pair. The search's other property, that the ids came from a real
disk, is kept by bigint-ino.win32-7229. That file can still fail the same way on a starved runner. It now has the
disk to itself instead of competing with two other searches, but that improvement is reasoned, not measured: there
is no Windows box here.
