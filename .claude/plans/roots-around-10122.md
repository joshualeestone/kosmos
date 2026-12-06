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
company D:\Scratch, a TMPDIR under the home) still reads as the sandbox's own, and so does a sandbox folder AT /tmp/user/<uid> with a TMPDIR strictly inside
it. That is a limit of any rule that judges
only the environment, stated on the card and in the code comment.

## Tests
- New test (runs on every host, in-process with explicit platforms): linux pam arm, win32 C:\Temp and
  C:\Windows\Temp arms, a SystemRoot on another drive; controls (a temp folder inside the sandbox's own data folder)
  on linux and win32 stay clear.
- Mutants, each red: no /tmp/user; no C:\Temp; no system Temp; SystemRoot ignored.
- Whole file: 62 tests, 55 pass, 7 Windows skips, 0 fail (this Mac).
- Overlap: #10123 (roots-tmpdir-9942) also appends a test to the same file; the second to merge takes both.

## Review rounds

### Round 1 (Sonnet, blind): no BLOCKER (one false safe found), one WARNING, NITs
- False safe (accepted, measured by the reviewer): SystemRoot "\Windows" (rooted, no drive) passed path.win32.isAbsolute,
  so the system Temp became "\Windows\Temp", matched nothing, and the C:\Windows fallback was skipped. Now
  C:\Windows\Temp is always fixed, and SystemRoot's or windir's Temp is added only for a drive path. A test runs
  SystemRoot E:\Win, "\Windows", "Windows", empty and unset.
- WARNING (accepted): a SystemRoot on another drive dropped C:\Windows\Temp. Fixed by the same change.
- NIT (accepted): the limit text names a sandbox folder AT /tmp/user/<uid> with a TMPDIR inside it.
- NIT (accepted): the SystemRoot shapes are now asserted.
- The reviewer measured no false alarm for ordinary sandboxes (/tmp/ci/x, /tmp/user/1000/sb, C:\Temp\x\d).
- Mutants: round 1's SystemRoot rule and a list without the constant C:\Windows\Temp each turn the test red (both
  first on the E:\Win arm; the "\Windows" arm under the round-1 rule was measured by the reviewer, not re-run by me).

### Round 2 (Opus, blind, whole branch, last round): no BLOCKER, no WARNING, three NITs; CONVERGED
- The reviewer ran the test body against origin/main, each removal mutant and the rejected design (every caller temp
  flagged): each fails, the last on the CONTROL. No false safe or CI false alarm found (D:\a\_temp, /tmp/ci, inside
  each anchor).
- NIT (accepted, applied after the round): a company Temp on a non-C system drive: SystemDrive's Temp joins the list
  (drive form only); an assertion with SystemDrive D:, and its removal mutant is red.
- NIT (accepted, applied after the round): controls INSIDE the new anchors (/tmp/user/1000/sb, C:\Temp\x,
  C:\Windows\Temp\x) stay the sandbox's own.
- NIT (filed, not here): \\?\C:\Temp and \\localhost\C$\Temp read as own for every anchor (relation() maps neither);
  pre-existing and not widened by this branch.
