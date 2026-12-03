---
pre_challenge: true
method: challenge-loop
branch: feedback-9829
diff_hash: 0dfe640ee073a05741977745ff0383cb0fd8e3457730ec7c8060d60d0a0281c0
validation: passed
subdir_audit: passed
timestamp: 2026-12-03T22:46:23Z
iterations: 7
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 7, reviewer models alternating (Opus rounds 1, 3, 5, 7; Sonnet rounds 2, 4, 6), each blind and whole-branch.
**Converged:** Yes. Round 7 (Opus, whole branch, nothing pre-cleared) found 0 BLOCKER, 0 WARNING, 0 CONVENTION, 3 NIT.
**Total findings:** 26 (2 BLOCKERs, 6 WARNINGs, 2 CONVENTIONs, 16 NITs)
**Fixed:** 22 | **Deferred:** 2 | **Kept as decided (reason recorded):** 2 | **Asked (awaiting user):** 0

### Validation
- The repo's own pre-PR selection (tools/pre-pr-tests.js, run from the worktree) on bdfcffd1de, the final tree: 129 test
  files, 1319 tests, 1310 pass, 0 fail, 9 skipped; the six shell guards it names all exit 0 (run after
  review 5; install/kosmos changed since only by a perturbation, restored with its mode intact, git diff --summary empty).
- Wider: every cli.* and tools.windows-* test plus the agent-list server tests, 2358 tests, 0 fail (after review 3).
- Mutation checks (each red, then restored): takeLook without its partial check; takeLook without the re-insert before
  set; the route ignoring look=1; a shared person bucket; either CLI dropping the recovered argument.
- Controls against main's code: didyoumean (5 of 7 fail), awaydigest (3 of 7), post usage (all 3), clilists recovered
  (2 of 3), the route arm (fails).

### Iteration 1 (Opus): 1 BLOCKER, 2 WARNING, 1 NIT
- [CHALLENGE] BLOCKER engine/releasenotes.js: shownIn is when What's New advertised an item, up to 80 versions after it
  shipped. FIXED by reverting item 5 part 1 entirely; item 5 redesigned on the card (stamp the shipped version at the cut).
- [CHALLENGE] WARNING engine/releasenotes.js: the pending rule moved items between builds. FIXED by the same revert.
- [CHALLENGE] WARNING engine/awaydigest.js: the sentence said kosmos report show lists reports since the session; it
  shows one. FIXED: "kosmos report show shows your latest one."
- [CHALLENGE] NIT engine/didyoumean.js header said one suggestion. FIXED.

### Iteration 2 (Sonnet): 3 WARNING, 3 NIT
- [CHALLENGE] WARNING server.js: kosmos agent model read the route and spent the caller's look. FIXED: only look=1 reads
  or records, sent only by kosmos agent list on both CLIs.
- [CHALLENGE] WARNING server.js: token-less callers shared one "person" bucket. FIXED: no agent token, no last look.
- [CHALLENGE] WARNING engine/clilists.js: a row still reading Can't tell but not marked cantTell, or a shared name, read
  as recovered. FIXED in recoveredSince.
- [CHALLENGE] NIT two entries per agent by token shape. FIXED: keyed by store key, name only for twins.
- [CHALLENGE] NIT a look whose answer never arrives is spent. KEPT, written in the plan's weakest premise.
- [CHALLENGE] NIT the CLI wiring test is a source regex. FIXED in iteration 6 by runtime arms.

### Iteration 3 (Opus): 1 WARNING, 1 CONVENTION, 2 NIT
- [CHALLENGE] WARNING engine/awaydigest-9829.test.js pinned a sentence for an input that always has a window. FIXED.
- [CHALLENGE] CONVENTION server.js: cantTellLastLook split #7992's comment from its function. FIXED (moved).
- [CHALLENGE] NIT no test of the partial case or the cap. FIXED: pure clilists.takeLook, both tested and mutation-proven.
- [CHALLENGE] NIT the Windows usage arm did not check the exit code. FIXED.

### Iteration 4 (Sonnet): 3 NIT
- [CHALLENGE] NIT away at startup with a skewed clock. FIXED: noWindowText takes startup and says only it cannot tell.
- [CHALLENGE] NIT a start past Date's range would throw in isoSecond. FIXED.
- [CHALLENGE] NIT the #8948 test title. FIXED.

### Iteration 5 (Opus): 1 BLOCKER, 2 NIT
- [CHALLENGE] BLOCKER the two new engine tests never required test-support/tmpscope (pre-PR guard red). FIXED.
- [CHALLENGE] NIT two comments overstated the code. FIXED.

### Iteration 6 (Sonnet): 1 CONVENTION, 3 NIT
- [CHALLENGE] CONVENTION the CLI wiring was pinned only by regex. FIXED: runtime arms on both CLIs, mutation-proven.
- [CHALLENGE] NIT the away test comment said two starts always give a window. FIXED ("in order").
- [CHALLENGE] NIT the third away sentence with a skewed clock. KEPT: needs a clock out of order and changes only which
  "cannot tell" sentence prints.
- [CHALLENGE] NIT the session-start time prints in UTC. KEPT: the reader is an agent and the away texts print UTC.

### Iteration 7 (Opus, final, whole branch): 3 NIT
- [CHALLENGE] NIT agentLines printed recovered beside a partial list, and the Mac stub pinned that. FIXED after the round
  in bdfcffd1de (unit arm added; pre-PR selection rerun clean on that tree).
- [CHALLENGE] NIT a backwards clock makes the third away sentence inexact. DEFERRED (same class as iteration 6's kept NIT).
- [CHALLENGE] NIT a removed agent's name reused by a session that is not ours could read as recovered. DEFERRED: needs a
  removed agent plus a same-named foreign session; fix is to carry the ours flag to recoveredSince.
