---
pre_challenge: true
method: challenge-loop
branch: projcreate-9761
diff_hash: fea169b4675d3d08ad00603bd8f2f852cb5d096360c385ec518cc16191408897
validation: passed (Mortals, dae46f106, hash b274d4f2c969, base f519cbde6a, 2026-12-03T06:33Z)
subdir_audit: passed (no subdirectory CLAUDE.md changed)
timestamp: 2026-12-03T14:21:31Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8 (the cap: Splinter's usage rule allows more only for a BLOCKER, and round 8 found none in this
branch's own code). Reviewer models alternated default (1, 3, 5, 7) and sonnet (2, 4, 6, 8), each blind to earlier
rounds. Rounds 5 to 8 reviewed the WHOLE diff against main, the stacked base projfind-9761 included, with nothing
pre-cleared.
**Converged:** No. Stopped at the cap. Round 8 found nothing in piece 6's own code; its WARNING was in the base and is
fixed there (projfind-9761 review 14). Its three NITs go to the follow-up card (below).
**Total findings:** BLOCKERs and WARNINGs per round below. Findings in the base's code were fixed on projfind-9761
(rounds 9 to 14 of that branch) and this branch rebased onto them.
**Fixed:** all BLOCKERs and WARNINGs | **Left for a follow-up card:** NITs (below) | **Asked:** 0

### Per-Iteration Breakdown

#### Iteration 1 (default), fixed in 7941a204fa
- [WARNING] the create note stripped only C0 controls; a remote with C1 or bidi controls reached the terminal --> FIXED.

#### Iteration 2 (sonnet), fixed in 67eb991a42 and 9ebc234e0a
- [WARNING] no end-to-end test that a project in Documents is handled by the Mac rule --> FIXED.
- [NIT] the plan did not say why the answer keeps detected --> FIXED.

#### Iteration 3 (default), fixed in 96d73f20bf
- [WARNING] the note said "did not look inside" for a folder the create had already used --> FIXED: its own place read.
- [WARNING] a remote could carry U+061C --> FIXED.

#### Iteration 4 (sonnet), fixed in 3ffcbaa5b9
- [WARNING] allowing the folder's whole protected place opened other apps' data under ~/Library --> FIXED: only
  Desktop, Documents and Downloads; ~/Library and other drives say they were not read.
- [WARNING] invisible (Cf) characters reached the note --> FIXED.

#### Iteration 5 (default), fixed in 0aabc83969 and on the base (projfind-9761 review 11)
- [WARNING] a path through links via another protected place read a folder with no .git as "remote not read" --> FIXED.
- [NIT] the plan stated a cautious choice as a macOS rule --> FIXED.
- Base: remote text, link chains, network mounts --> FIXED there.

#### Iteration 6 (sonnet), fixed on the base (projfind-9761 review 12)
- [BLOCKER] a found path could start its own line in the find answer --> FIXED there.
- [WARNING] history and walk roots on another computer were touched --> FIXED there.

#### Iteration 7 (default), fixed in c054c45f28 and on the base (projfind-9761 review 13)
- [WARNING] a project on another computer read as a git checkout --> FIXED: detect says offMachine; the note says so.
- [WARNING] off a Mac, skipped Documents was silent --> FIXED there.

#### Iteration 8 (sonnet), fixed on the base (projfind-9761 review 14)
- [WARNING] the Mac find sent the person's board token for a token-only agent --> FIXED there.

Each fix has a test, and each guard's removal was run and goes red.

### Left for a follow-up card (NITs)
- [NIT] U+2028 and U+2029 pass the note and find text (the Mac CLI prints line by line, so no line is forged there).
- [NIT] a name of only tabs answers differently on Mac (exit 1) and Windows (usage, exit 2).
- [NIT] historyDirs does not check leadsOffMachine on a config root's projects folder (the root comes from env or home).

### Rebase onto main c9f6bbdf43 (2026-12-03 08:21 CST)
A clean rebase after the 0.8.43 hold lifted: no conflicts, and `git diff --stat` against main is identical before and after
(same files, same insertions and deletions). Only the diff's index lines changed, so the hash moved from b274d4f2c969 to 051c19e4898d.
The reviewed content is unchanged; no new review round.

### Added after review (Windows CI, run 47125807527)
Windows shard 3 failed four tests in server.project-find-9761.test.js on this stack. Fixed: as projfind-9761, plus a product fix: detectForCreate asks leadsOffMachine before fs.realpathSync, which on a share or a network automount contacts that host (#7331). The test spells another computer as the host does (a UNC share on Windows, /net elsewhere) and records every stat, realpath and lstat; with the old engine it fails here on the Mac. It has a positive control.
One blind review (Sonnet) of the fixes: 0 BLOCKER, 1 WARNING, 0 CONVENTION, 3 NIT. The WARNING: the share-link test died
at its first line on Windows, so its later assertions have never run there; the Windows job on this push is the proof.
Two NITs fixed (the backslash pin, the recorder's control and host name); one kept (a second lstat walk on create).
The test file passes on the Mac (projfind 32, projcreate 40, findleft 55). diff_hash recomputed.

### Rebase onto main 35d0550406 after #9774 merged (2026-12-03 21:30 CST)
#9774 went in as a rebase merge, so this branch was moved with `git rebase --onto origin/main 8aa2fa7d49` (the old #9774 tip): its own 17 commits, no conflicts. Its added and removed lines are byte-for-byte the same as before (compared with the old base's diff). Only index lines and the base changed, so diff_hash was recomputed. The reviewed content is unchanged; no new review round.
