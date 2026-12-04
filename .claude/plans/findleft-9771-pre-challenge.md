---
pre_challenge: true
method: challenge-loop
branch: findleft-9771
diff_hash: 8c2162a0d8cf46180907235bf88238da4382542bc968130354bf3748d237ba2d
validation: pending (related tests queued on 154f40966d; the full Mortals validation follows on the pushed head)
subdir_audit: passed (no subdirectory CLAUDE.md changed)
timestamp: 2026-12-04T07:43:22Z
iterations: 8
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8. Reviewer models alternated default (1, 3, 5, 7) and sonnet (2, 4, 6, 8), each blind to earlier
rounds. Rounds 6 to 8 reviewed the whole diff against projcreate-9761 with nothing pre-cleared; round 8 also loaded
the old and new engines side by side on real folder shapes.
**Converged:** Yes. Round 8 found no BLOCKER, WARNING or CONVENTION; its NITs are kept (below).
**Fixed:** every BLOCKER, WARNING and CONVENTION | **Kept:** NITs listed below | **Asked:** 0
**Stacking:** this branch sits on projcreate-9761, which sits on projfind-9761. The diff hash covers origin/main...HEAD,
so it includes both bases. It is to merge right after them, as one set.

### Per-Iteration Breakdown

- Round 1 (default): [BLOCKER] PowerShell ends a quoted string at a curly quote, so a Windows folder name could close
  the suggested line's quote and run the rest --> FIXED in the base (projfind-9761 780035df97). [WARNING] Mac history
  read: privacy check before the off-machine check --> FIXED. 2 NITs fixed.
- Round 2 (sonnet): [WARNING] the remote-ranking test passed on the name alone --> FIXED (mutant red). NITs: 1 fixed,
  1 kept.
- Round 3 (default): [WARNING] gitOf and detect still ran the privacy check before the off-machine check --> FIXED.
  NITs: 1 fixed, 1 kept.
- Round 4 (sonnet): [WARNING] configFile's commondir return, same order --> FIXED. [NIT] create wording --> fixed.
  [CONVENTION] plan wording --> fixed.
- Round 5 (default): [BLOCKER] the reordering moved the hole: each of the two link walks lstat'ed what only the other
  refused --> FIXED with ONE walk (walkLink) asking both questions before each lstat. [WARNING] a config or commondir
  on another computer was worded as a macOS prompt --> FIXED. 1 NIT fixed, 1 kept.
- Round 6 (sonnet): [BLOCKER] path.resolve folded sub/.. in a link's text without asking whether sub is a link -->
  FIXED: resolveWalk walks raw components; placeOf uses it. [WARNING] a loop read as another computer --> FIXED.
  [WARNING] a refuse with no stopAt was asked late --> FIXED (refuserFor exported, leadsProtected not). 1 NIT fixed.
- Round 7 (default): [WARNING] /.nofollow and /.resolve reach any folder under a spelling no prefix matches -->
  FIXED. [WARNING] Windows splitting tested only through dead code --> FIXED (rawParts with path.win32). 2
  CONVENTIONs fixed. NITs: NFC, readlink failure and Windows link texts fixed; 2 kept.
- Round 8 (sonnet): no BLOCKER, WARNING or CONVENTION. 3 NITs, kept.

### Kept NITs (no change)
- [NIT] placeOf words every 'stop' (an unreadable link, an alias root) as a macOS prompt. It fails safe.
- [NIT] gitOf with a non-function refuse loses stopAt. No caller does this; find and create pass refuserFor.
- [NIT] a dir spelled /a/l/.. keys by /b but reads /a. No caller passes such a spelling.
- [NIT] detectForCreate's realpath runs before a walk. It is the base's code, on a folder the person already chose.
- [NIT] a non-ASCII blank in a Mac CLI name gets the board's message rather than usage.
- [NIT] gitOf is read twice per shown candidate. It is harmless.
- [NIT] the Linux /net history test leans on its spy; the darwin tests are the real guard.

### Measured
Every fix has a mutant run that goes red (listed in the plan's ledger). The test file passes 55/55. Windows-only
branches (drive-relative and root-relative link text) are reasoned, not run: they need a Windows host.

### Rebase onto main c9f6bbdf43 (2026-12-03 08:21 CST)
A clean rebase after the 0.8.43 hold lifted: no conflicts, and `git diff --stat` against main is identical before and after
(same files, same insertions and deletions). Only the diff's index lines changed, so the hash moved from b73d7d938ea6 to 3395bf9801b2.
The reviewed content is unchanged; no new review round.

### Added after review (Windows CI, run 47125807527)
Windows shard 3 failed four tests in server.project-find-9761.test.js on this stack. Fixed: the projfind-9761 and projcreate-9761 fixes below it, rebased in; one conflict (review 3's offMachine field beside the typed .git link) kept both sides.
One blind review (Sonnet) of the fixes: 0 BLOCKER, 1 WARNING, 0 CONVENTION, 3 NIT. The WARNING: the share-link test died
at its first line on Windows, so its later assertions have never run there; the Windows job on this push is the proof.
Two NITs fixed (the backslash pin, the recorder's control and host name); one kept (a second lstat walk on create).
The test file passes on the Mac (projfind 32, projcreate 40, findleft 55). diff_hash recomputed.
