---
pre_challenge: true
method: challenge-loop
branch: agentname-9818
diff_hash: 2876ce8555115b30a9c85c8a1426d6849fad58eeaa1836083c29a328cedcac78
validation: passed
subdir_audit: passed
timestamp: 2026-12-03T19:49:16Z
iterations: 4
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 4
**Converged:** Yes. Round 4 (Sonnet) found 0 BLOCKER, 0 WARNING, 0 CONVENTION, 3 NITs (all deferred, below).
**Total findings:** 17 (0 BLOCKERs, 6 WARNINGs, 1 CONVENTION, 10 NITs)
**Fixed:** 10 | **Deferred:** 7 | **Asked (awaiting user):** 0

### Validation
- Local wide set on c8b7dbcbd8, the final tree, clean: every cli.* and tools.windows* test plus every test touching
  remove.resolve, ?resolve=1, the restart route or cardsForResolve (249 files). 3397 tests, 3355 pass, 0 fail,
  42 skipped (Windows-only arms).
- Mortals validation: not yet run; it waits for build 82's push hold.

### Reviewers
Blind, whole diff every round, nothing pre-cleared. Rounds 1 and 3 Opus; rounds 2 and 4 Sonnet.

### Per-Iteration Breakdown

#### Iteration 1 (Opus): 3 WARNING, 1 CONVENTION, 2 NIT
- [WARNING] an unreadable card list refused every restart, even by the exact name: FIXED (goes on with the exact name)
- [WARNING] a removed agent typed with capitals was called "no agent": FIXED (resolves to the removed name; the POST says removed)
- [WARNING] remove.resolve's exact flag had no test: FIXED (engine-level test with a control)
- [CONVENTION] the board's words printed with control characters, unlike agent model: FIXED (both CLIs)
- [NIT] restart's "no agent" wording differs from agent model's: DEFERRED (restart matches between its two CLIs)
- [NIT] Windows' no-terminal refusal names the typed name: DEFERRED (nothing is sent; same order as the Mac)

#### Iteration 2 (Sonnet): 2 WARNING, 3 NIT
- [WARNING] the lookup's auth and refusal branches untested: FIXED (no token and cross-site tests with a control)
- [WARNING] a gate refusal shaped ok:false would read as the lookup's own: DEFERRED (agent model reads it the same way)
- [NIT] removed name matched caseless on Linux, unlike the POST: FIXED
- [NIT] an unsafe card name passes through as typed: DEFERRED (not a regression; the POST refuses an unsafe name)
- [NIT] prompts use the machine name, not the shown one: DEFERRED (cosmetic)

#### Iteration 3 (Opus): 1 WARNING, 3 NIT
- [WARNING] with an unreadable list a capitalised name went on as typed and brought back "not started": FIXED (only an exact own name goes on; anything else is a failed read). Not covered by a test: the fake tmux gives no seam to make the list unreadable.
- [NIT] auth ran after the name checks, unlike /model: FIXED
- [NIT] Mac printed ".." if a reason ended with a stop: FIXED
- [NIT] older-board control could not catch a rewritten name: FIXED (types "Angel", pins the POST)

#### Iteration 4 (Sonnet): 3 NIT
- [NIT] unsafe-name passthrough (as round 2): DEFERRED
- [NIT] an empty reason prints "Nothing was restarted: .": DEFERRED (this server never sends one)
- [NIT] the unreadable-list branch relies on resolve's exact flag: DEFERRED (correct; exact is tested)

### Final Ledger
DEFERRED: the 7 above, each with its reason. No BLOCKER was raised in any round.

### Strengths
- One resolver (remove.resolve) for restart, model, move and remove, so the four commands read a name the same way.
- The self-check runs on the resolved name, so resolving cannot let an agent restart itself through its display name.
- An older board keeps the old behaviour exactly (pinned by a control).

### Rebase
Rebased onto main 680a33a32f on 2026-12-03 with no conflicts. The added and removed lines are byte-identical to the reviewed
diff (compared with the +/- lines only); only context and offsets moved, so diff_hash is recomputed and no review is repeated.
