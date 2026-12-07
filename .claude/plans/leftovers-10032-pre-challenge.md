---
pre_challenge: true
method: challenge-loop
branch: leftovers-10032
diff_hash: 3a4e666b6ac7eaa778e89457d659d66ff52249e57c063486123e44ce07bdf3f5
validation: engine/remove.win32-restart-3431 46/46, engine/accountmove-6173 21/21, server.decline-imports-8039 8/8, server.trust-restart-fallback-2129 5/5, engine/create.codexlock-5434 12/12, engine/win32stop 34/34, engine/create.test.js --test-name-pattern=10032 1/1; full suite and Windows jobs via CI
subdir_audit: passed
timestamp: 2026-12-07T14:23:28Z
iterations: 6
converged: true
---

# Pre-PR review proof: leftovers-10032

**Iterations:** 6
**Converged:** Yes. Round 6 found no BLOCKER and no MAJOR; its three NITs are kept, with reasons, in .claude/plans/leftovers-10032.md.
**Stacked on:** #10039 (unsure-10029, head c3619211e1). diff_hash is over origin/main...HEAD, so it is recomputed after #10039 merges and this branch is rebased.

Rehashed 2026-12-07 04:14 CST after the rebase onto main bb80bfb0f2: the change is byte-identical to the reviewed one except the module.exports line, which now carries main's newer entries beside this branch's own (checked: the same hash over the diff with that line set aside).

## Review ledger (from .claude/plans/leftovers-10032.md, copied here so the proof holds it)

#### Iteration 1
- [WARNING] The sandbox kept its own "Nothing has changed." spelling beside the fixed sentence. Fixed.
- [WARNING] Reasons started lowercase mid-sentence. Fixed: an ordinary first word is raised.
- [NIT] The inner generator was not closed with `.return()`. Fixed.
#### Iteration 2
- [WARNING] decline-imports' answer and the "has" tail were not pinned by a test. Pinned.
- [NIT] taskkill was matched by full path; now by its base name.
#### Iteration 3
- [NIT] A name like its-bot must never be re-cased; pinned that both routes answer through the helpers.
#### Iteration 4
- [BLOCKER] The codex arm read an entry already there as a new save. Fixed: trustCodexFolder answers true or false and the arm passes `already`.
- [NIT] The before-taskkill control goes through the setLive seam. Kept, with a comment saying why (byNameAsync never rejects).
#### Iteration 5
- [WARNING] The claude arm said "already" when only the `also` key was new. Fixed: `already && !also`.
- [WARNING] "what is left of this agent..." stayed lowercase. Fixed.
- [WARNING] No behaviour test for the codex arm. Added, with a mutant that fails it.
#### Iteration 6
- No issues found at BLOCKER or MAJOR. Three [NIT]s kept with reasons in the plan.

#### Iteration (post-review change, Splinter 12-07 08:20 rule)
A change made after the review at 755bb64f2d, reviewed by one blind round (Sonnet, read-only): The rebase onto bb80bfb0f2 was resolved by hand on the one module.exports line of server.js. Reviewer: every key main had is present, the branch's two keys added, none duplicated, both point at defined functions; range-diff shows no other change than hunk headers and that line. [NIT] one export lacks its card comment. Ship: yes.
