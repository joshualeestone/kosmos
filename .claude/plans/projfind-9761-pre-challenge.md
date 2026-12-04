---
pre_challenge: true
method: challenge-loop
branch: projfind-9761
diff_hash: 5d1c315e694eb553c8c8c9a96ca5dcc832dfd15f91ceab270d81c3352a179fd9
validation: passed (Mortals, a134437d9, hash 617d2112b82e, base f519cbde6a, 2026-12-03T06:04Z)
subdir_audit: passed (no subdirectory CLAUDE.md changed)
timestamp: 2026-12-03T14:21:30Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8 own rounds (the cap: Splinter's usage rule allows more only for a BLOCKER). Reviewer models alternated
default (1, 3, 5, 7) and sonnet (2, 4, 6, 8), each blind to earlier rounds.
**Converged:** No. Stopped at the cap. After it, the stacked branch projcreate-9761 (piece 6) reviewed the WHOLE diff,
this branch included, and found real defects in this code; those were fixed here as rounds 9 to 13 (below). Rounds 12 and 15
were BLOCKERs. Rounds 9 to 11 and 14 were WARNINGs in the #7331 class (the board contacting another computer because a file
names it), applied as security fixes rather than left for later. Rounds 13 to 15 were applied without a new round.
**Fixed:** all BLOCKERs and WARNINGs | **Left for a follow-up card:** four NITs (below) | **Asked:** 0

### Per-Iteration Breakdown

#### Iteration 1 (default), fixed in 4ffa9d3e0e
- [BLOCKER] a token-only caller saw every folder on the computer --> FIXED: narrowed on every source.
- [WARNING] a link could lead into a macOS-prompted place --> FIXED: links checked; rules bumped to v64.

#### Iteration 2 (sonnet), fixed in 38a42c0c60
- [WARNING] links resolved as a whole path could pass a protected place --> FIXED: one component at a time.
- [WARNING] every walked folder was fully read --> FIXED: score before reading.

#### Iteration 3 (default), fixed in 06ae6f67fa
- [WARNING] paths inside a folder were checked by spelling, not where they lead --> FIXED.
- [WARNING] a folder reached by a link and its real path were two entries --> FIXED: one per real folder.
- [WARNING] a token-only caller saw Kosmos's own folders --> FIXED.

#### Iteration 4 (sonnet), fixed in eb6797e246
- [WARNING] the commondir config file itself was not asked about --> FIXED.
- [CONVENTION] the Mac did-you-mean list and the Windows subcommand pin lacked find --> FIXED.
- [WARNING] Mac-only symlink tests would fail on Windows --> FIXED: skipped there.

#### Iteration 5 (default), fixed in b451102ddf
- [WARNING] a root was never a candidate (~/moonbeam) --> FIXED.
- [WARNING] git config values were not read as git reads them (quoting, comments) --> FIXED.
- [WARNING] a token-only caller saw other projects --> FIXED; AppData skipped on Windows.

#### Iteration 6 (sonnet), fixed in 0e1462deaf
- [NIT] each Claude history folder unguarded; remote section case; a comment --> FIXED.

#### Iteration 7 (default), fixed in b7b4149052
- [BLOCKER] find never worked on Windows (a drive root split as C:\C:) --> FIXED: rootAndParts.
- [WARNING] the Mac data-volume spelling of protected places was not protected --> FIXED.

#### Iteration 8 (sonnet), fixed in e1129b728e
- [WARNING] a remote could carry a query or a space --> FIXED.
- [WARNING] the Windows command line was unsafe for $ and backtick --> FIXED.
- [WARNING] folder ids could collide (32-bit ino) --> FIXED: bigint.
- [WARNING] a linked transcript was followed --> FIXED: lstat.

#### After the cap: found by piece 6's whole-branch reviews
- Round 9, daf51c005c: [WARNING] a gitdir or commondir naming a share was followed --> FIXED.
- Round 10, a488c6951e: [WARNING] a link to a share was followed; a remote carried invisible characters --> FIXED.
- Round 11, 08efc70737: [WARNING] a chain of links or a gitdir through a link reached a share; /net automounts; a
  remote that is a local path could carry a sentence --> FIXED.
- Round 12, 90e887cfed: [BLOCKER] a found path could start its own line in the answer --> FIXED; [WARNING] history
  and walk roots on another computer were touched --> FIXED.
- Round 13, c499d6c023: [WARNING] a share project read as a git checkout; [WARNING] off a Mac, skipped Documents was
  silent --> FIXED (Documents\GitHub walked on Windows).
- Round 14 (piece 6's round 8, its last): [WARNING] on a Mac, project find sent the person's board token for a
  token-only agent, so the route walked everything --> FIXED: agent_board_token, pinned in cli.agent-token-verbs-4491.
- Round 15 (#9771's review 1, the leftovers branch built on this one): [BLOCKER] PowerShell ends a quote at a curly
  quote, so a Windows folder name could close the suggested line's quote and run what follows --> FIXED: such a name
  gets no ready line; every other name is single-quoted.

Each fix has a test, and each guard's removal was run and goes red, except where noted in its commit (layers that
back each other up go red only together).

### Left for a follow-up card (NITs)
- [NIT] a suggested name starting with '-' (kosmos#9771).
- [NIT] every match is fully detected before the cap of shown candidates.
- [NIT] the route's empty-token refusal has no test of its own.
- [NIT] a relative history cwd is skipped without a test.

### Rebase onto main c9f6bbdf43 (2026-12-03 08:21 CST)
A clean rebase after the 0.8.43 hold lifted: no conflicts, and `git diff --stat` against main is identical before and after
(same files, same insertions and deletions). Only the diff's index lines changed, so the hash moved from 617d2112b82e to ed6ee93c2f4f.
The reviewed content is unchanged; no new review round.

### Added after review (Windows CI, run 47125807527)
Windows shard 3 failed four tests in server.project-find-9761.test.js on this stack. Fixed: protectedDirs joins the Mac list with path.posix (the host join wrote backslashes on Windows), pinned free of backslashes with a control; every link to a share in the test names its type (untyped, Node on Windows stats the target to pick file or folder, which contacted the share and threw UNKNOWN); the route test asserts the whole create line quoted for the host (PowerShell single quotes on Windows).
One blind review (Sonnet) of the fixes: 0 BLOCKER, 1 WARNING, 0 CONVENTION, 3 NIT. The WARNING: the share-link test died
at its first line on Windows, so its later assertions have never run there; the Windows job on this push is the proof.
Two NITs fixed (the backslash pin, the recorder's control and host name); one kept (a second lstat walk on create).
The test file passes on the Mac (projfind 32, projcreate 40, findleft 55). diff_hash recomputed.
