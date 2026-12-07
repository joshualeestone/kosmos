# ownerfiles-10274: pin that a file's mode never hides it from a Files list

Card: kosmos#10274 (claimed:icecreamkitty, Splinter 18:11 CST 2026-12-06).

## What was measured (main 79ad71d82b)
`projects.listFiles`, behind the project Files list and an agent's Files, lists a 600 file and a 000 file beside a 644
control; the list is built from the dirent and `stat`, which needs no read permission on the file. Neither route
(`/api/project/<id>/documents`, the agent Files route) filters by mode (read from server.js on main; the tests here
exercise `listFiles` only). The report's cause does not reproduce. The
measurement and the call are on the card.

## The change
One test file, engine/projects.listfiles-modes-10274.test.js, three tests:
1. a project lists an owner-only file, top level and in a subfolder, beside a 644 control; its mode is left at 600;
2. a mode 000 file is listed with its size after its hash has really been tried and failed (settle 0, wait for the
   queue; a 644 control in the same folder gets its sha256, so the hash ran); its mode is left at 000;
3. an agent Files folder (flat, fingerprints) lists an owner-only file.
Skipped on Windows (POSIX modes not enforced there). Every test skips there, so the file is named in tools/windows-tests.js
ALL_SKIP_OK (unlike projects.test.js, where only some tests skip and the file is counted, not judged).

## Rejected
- A product change: nothing hides by mode, so there is nothing to change.
- A "N files not shown, and why" line under the list: the silent-omission rules that exist (links, scratch names, skip
  dirs, flat agent Files) are not yet shown to be this report's cause. Waiting on the report's category from Pete.

## Validation
- The file: 3 pass, 0 fail.
- Perturbation in a copy (never the worktree): hiding unreadable files (`accessSync R_OK`) reds test 2 only; also
  hiding owner-only files reds all three. Review round 1 (Sonnet) found test 2 never ran the hash (5 s settle); it
  now does, and a row dropped when its hash fails reds it. Round 2 (Opus): the Windows job would judge the file red
  (all skipped, not in ALL_SKIP_OK), now listed; the test records that the locked file's hash was tried; the second
  list's re-queued hash is drained before the mode is restored. Round 3 (Sonnet): test 2 skips under root (root reads
  a 000 file, so nothing there could go red); the second drain is asserted.
