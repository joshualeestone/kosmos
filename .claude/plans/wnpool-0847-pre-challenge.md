---
pre_challenge: true
method: challenge-loop
branch: wnpool-0847
diff_hash: 8b8f1b482c2a449255bcfbb9d3e7e92664e6e2742560609230ec454a176a9d4e
validation: passed
subdir_audit: passed
timestamp: 2026-12-04T18:23:02Z
iterations: 1
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 1
**Converged:** Yes
**Total findings:** 2 (0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 2 NITs)
**Fixed:** 0 | **Deferred:** 0 | **Asked (awaiting user):** 0

Final validation: `yarn test:pre-pr` on the branch at 58c574e800 (base origin/main ea3d8012c2), through the machine
queue, with TMPDIR's trailing slash removed: 664 tests, 663 pass, 0 fail, 0 cancelled, 1 skipped, rc 0. The branch
was then rebased onto origin/main e89819289a (now a05fae717a); the rebase touched neither file of the change, and
`node tools/whats-new-pool.js prod-check` exits 0 on the rebased branch. The pre-PR run was not repeated after the
rebase: the merge pool runs it again on the merge with current main before merging. The change is one data file and
its plan; no code changed.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** default (the session model)
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above (nothing had committed from this loop)
**Converged**: no new actionable findings.
- [NIT] .claude/plans/wnpool-0847.md line 10: "on origin/main ea3d8012c2" was the base when the commands ran; main has
  moved since. True as history; none of the newer commits touches the pool, the tool or web/whats-new.json, and the
  reviewer's replay from the newer tip gave the same bytes --> left
- [NIT] .claude/plans/wnpool-0847.md lines 13 to 19 shorten the tool's output with "..."; nothing in the shortening
  misleads --> left

What the reviewer verified, by content:
- Replayed the plan's two commands (`shown 0.8.46 --promoted --from-history --ref=56adba3d...`, rc 0, then
  `build 0.8.47` to a scratch file, rc 3) on a scratch copy of the base pool: the result is byte-identical to the
  committed pool (cmp rc 0). After `shown` alone it differs (cmp rc 1), so both commands are needed.
- 360 entries before and after, same order; only three differ, and only in status, shownIn and shipped; no title,
  line, icon, rank or since changed. At the top level only lastProd and lastProdWin changed; stampsFloor is unchanged.
- web/whats-new.json at 56adba3d is version 0.8.46 with exactly three titles, and exactly those three carry shownIn
  0.8.46; no other entry carries a 0.8.46 shipped stamp.
- prod-check exits 3 on a copy of the base pool and 0 in the worktree.
- The 132 entries still pending are all notesOnly, which agrees with the build's exit 3.
- No em dash in the plan (five spellings, with a control line that matched).

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | NIT | .claude/plans/wnpool-0847.md:10 | BRANCH | the base sha named is the base at run time | LEFT | True as history |
| 2 | 1 | NIT | .claude/plans/wnpool-0847.md:13 | BRANCH | tool output shortened with "..." | LEFT | Not misleading |

### Outstanding questions (ASKED, still unresolved when the run ended)
None.

### NITs (non-blocking, across all iterations)
- [NIT] the plan names the base that was current when the commands ran (iteration 1)
- [NIT] the plan shortens the tool's output (iteration 1)

### Strengths (across all iterations)
- The record is reproducible from the tool alone: the reviewer got the same bytes.

### Not yet proven
- One model reviewed this, once. The loop converged on its first pass, so no second model saw it.
- The reviewer did not read the Windows manifest itself, and did not compare the served builds' words with the
  pool's titles one by one (the plan's own weakest premise).
