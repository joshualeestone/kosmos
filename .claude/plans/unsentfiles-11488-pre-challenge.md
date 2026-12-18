---
pre_challenge: true
method: challenge-loop
branch: unsentfiles-11488
diff_hash: b19e1b2907fba132a9d030fbae5132c6d03537d8793e7d78f50c39d796459324
validation: focused, local, on main 0cc4a81617 (tools/pre-pr.sh PASSED on bb62cc332c: 99 test files and the gates, 1536 tests, 0 fail; attachments.unsent-11488.test.js 12/12; server.attachment-stream-6734, engine/attachments and server.attachment-marks-10471 44/44; eight of nine mutants fail the new tests, and the ninth is redundant). After CI found server.orgenroll-5531's start() pin pushed past its 4000-character window, the block moved below the org lines (commit 7a4c14bd22); that test and this card's pass, 55/55. The full suite runs on the PR's CI.
subdir_audit: not run (no CLAUDE.md in the diff)
timestamp: 2026-12-18T20:44:22Z
iterations: 2
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 2
**Converged:** yes. Round 2 found no blocker or major issue.
**Total actionable findings:** 0 BLOCKER, 1 MAJOR, 4 MINOR, 4 NIT
**Fixed:** 1 MAJOR, 4 MINOR, 4 NIT | **Left, with reasons:** 0 | **Asked:** 0

Measured read-only on a real board before building: 11 of 786 files older than a day are named nowhere (17.9 MB). All 11 are person uploads in agent direct chats whose chats exist. A wide scan of the store (all but attachments, agent homes, downloads, previews) named exactly what the holder scan named.

Mutants, each failing the new tests:
- no marks;
- no limitqueue holder;
- a non-overlapping id scan;
- failing open;
- no record-age check;
- no file-age check;
- no touch on lookup;
- no swept-file refusal.

One mutant survives, and it is redundant: a non-date folder name in the purge is also stopped by `Date.parse` giving NaN.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus

It traced every place that writes a message's files and found none outside NAME_HOLDERS. Fixed:
- **MAJOR:** a send waits for delivery before its row names the file, so the sweep could move a week-old file mid-send. `resolveForMessage` now sets the folder's time to now.
- **MINOR:** a send of a swept file now says why and asks for it again (SWEPT_UNSENT), and only to its own conversation.
- **MINOR:** the warning comment claimed a guard that did not exist. A test now counts the rowField/rowFields call sites.
- **MINOR:** the marked-copy test had no control; it has one now. The spill-folder case is kept and not counted as coverage.
- **NIT:** the sweep logs one line when a holder cannot be read.
- **NIT:** the tests use one clock.

#### Iteration 2
**Reviewer model:** sonnet

Converged. It found no side effects of the mtime touch: sweepOrphans, filepreview, pdfpages and attachsmall read other times. Every route that names a stored file either goes through `resolveForMessage` or saves a new file. Fixed:
- **MINOR:** `record.json` is touched too, in case a folder's time cannot be set (Windows).
- **NIT:** the call-site count now covers every folder under engine/, and its comment says it is a tripwire.
- **NIT:** the swept-file refusal now has a project-scope case.
