# roots-around-10122: known per-user and system temp folders are refused as sandbox folders (#10122)

## Problem (found by #9942 round 4's blind reviewer; measured on main, in-process for linux and win32)
realAnchors drops a caller temp folder (TMPDIR; TEMP/TMP on Windows) strictly inside a SANDBOX_VARS folder from the
real temp folders: meant for a tester who points TMPDIR into the sandbox. A sandbox folder set AROUND a temp folder
the shell already had looks the same, so that real temp folder read as not shared, a false safe:
- linux pam_tmpdir: DATA=/tmp/user, TMPDIR=/tmp/user/1000: no tmpdir row, DATA not flagged.
- win32: DATA=C:\Temp with TEMP=C:\Temp\me, and DATA=C:\Windows\Temp with TEMP inside: the same.

## Decision
From the environment alone the two cases cannot be told apart (#9942 round 2 met the same wall for a moved HOME), so
the known places such a temp folder lives join the fixed temp folders: /tmp/user on Linux; C:\Temp and
%SystemRoot%\Temp on Windows. A sandbox folder at or around a fixed temp folder is refused (inProductTemp), so it is
not the sandbox's own and the temp folder inside it stays real.

Rejected:
- Flagging every caller temp folder: it breaks the TMPDIR row's advice (inside a sandbox folder), which #10123 just
  made precise, and every correct sandbox would read shared.
- Judging by contents (kosmos-* entries, other users' files): a reused sandbox holds kosmos-* entries too.

## Weakest premise / stated limit
That the named places cover the real cases. A sandbox folder set around a person's temp folder somewhere else (a
company D:\Scratch, a TMPDIR under the home) still reads as the sandbox's own. That is a limit of any rule that judges
only the environment, stated on the card and in the code comment.

## Tests
- New test (runs on every host, in-process with explicit platforms): linux pam arm, win32 C:\Temp and
  C:\Windows\Temp arms, a SystemRoot on another drive; controls (a temp folder inside the sandbox's own data folder)
  on linux and win32 stay clear.
- Mutants, each red: no /tmp/user; no C:\Temp; no system Temp; SystemRoot ignored.
- Whole file: 62 tests, 55 pass, 7 Windows skips, 0 fail (this Mac).
- Overlap: #10123 (roots-tmpdir-9942) also appends a test to the same file; the second to merge takes both.

## Review rounds
