---
pre_challenge: true
method: challenge-loop
branch: ccdcache-9486
diff_hash: af072ac89f41a13f329be0b3f7b0df405a8b45915e6044aa1360c856c19268aa
validation: passed
subdir_audit: passed
timestamp: 2026-12-06T11:13:34Z
iterations: 3
converged: true
---

## [CHALLENGE-LOOP] Summary

Card kosmos#9486 slice 13: plugin reach reads each session's Claude folder from a kept answer, read again off the
board's thread. Three blind rounds; round 3 found no bug.

#### Iteration 1: 1 SHOULD, fixed in f5d92daa3c
- [SHOULD] a whole-map replace let the status route and a project overview wipe each other's answers: merged per name,
  each name with its own read time, forgotten when not read for 120 s.

#### Iteration 2: 1 SHOULD (fixed another way), 1 NIT kept, in 80d562e5be
- [SHOULD] one tmux hiccup blanked every answer for 30 s. Suggested: keep the old folder over a null. Rejected (unsafe
  direction: null also means a possibly inherited server value). Done instead: a fresh null is kept undated, so the
  next call reads again; a hiccup blanks one poll, as before this change.
- [NIT] a name asked during another caller's read waits for its caller's next call: kept (at most one poll).

#### Iteration 3: no bug

#### Controls run by the author (each turned a test red)
- unread answered as the default '' (3 fail) · no one-read-at-a-time (1) · never re-read when old (1)
- a failed read wiping the kept answers (1) · the blocking reader back in attachPluginReach (1)
- the async driver dropping the batch retry (1) · replace instead of merge (1) · never forget (1)
- a fresh unknown dated like a folder (1)

#### After CI (12-05): engine.reachable.test.js (#265) refused a test-only export on Windows shard 3; excused by name with its reason, the sibling pattern. The guard passes locally (8/8); the CI red was its control.

### Addendum: rebased onto main c5c00705bb (12-05 21:0x CST)
One conflict, in engine.reachable.test.js EXCUSED: #10076 added _pasteForTest beside this branch's sessionClaudeDirs. Both kept. No product code changed. engine.reachable, sessionccd-6095 and server.sessiondirs-cache-9486: 30 tests, 0 failed. diff_hash recomputed.

### Rebase onto main (12-06 05:1x CST)
One conflict, in server.js's module.exports line: main added `_communityValveWaitForTest` (#10151) where this branch adds `_sessionDirsForTest` (#9486 slice 13). Resolved as the union, both entries kept; no other line changed. After it, the branch's three test files and server.community-valve-3485.test.js pass (33/33). The hash was 1157fec359705166 and is now af072ac89f41a13f.
