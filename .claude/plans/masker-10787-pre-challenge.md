---
pre_challenge: true
method: challenge-loop
branch: masker-10787
diff_hash: a9f7173533ecb0d925950dfe7d83efa4a1a5e4e51ff27b522aba96ba9062fa61
validation: passed (focused: 724 of 724 tests across the 23 secretmask and backup test files; browser-check gate rc 0; surface gate rc 0; every reviewer probe of rounds 1 to 6 rerun on the final code, 0 generated keys through that main refuses, apart from the named residual. No whole-suite local run, per Splinter 11-30; CI runs the suite)
subdir_audit: passed (no subdir CLAUDE.md changed)
timestamp: 2026-12-11T16:05:45Z
iterations: 6
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 6 blind reviews, alternating Opus and Sonnet, one reviewer at a time.
**Converged:** Yes. Round 6 raised no BLOCKER and no MAJOR; its two MINORs are recorded as known costs, and its one
tidy-up (two repeated list entries) changed no behaviour.

Origin column: not looked up per finding, so every row counts as BRANCH, the fail-safe value.

### Per-iteration breakdown (details in .claude/plans/masker-10787.md, one section per round)

- **Round 1 (Opus):** no BLOCKER (140,000 keys); three MAJORs, ordinary links still refused (short path names and words
  with y, dated paths, a slug ending in an id). FIXED (04ff3f358d).
- **Round 2 (Sonnet):** BLOCKER in round 1's own change: a hex key after three words passed. FIXED by removing that
  allowance (e912268955).
- **Round 3 (Opus):** no BLOCKER (360,000 keys); two MAJORs (a site id beside another digit; bill, PMC and real-estate
  links). FIXED (6fbf00ecc6, 2e06b65e5f).
- **Round 4 (Sonnet):** MAJOR in round 3's own allowances: digit-heavy marks could stack. FIXED, one heavy mark per run
  and none beside a free id (88fa770d50).
- **Round 5 (Opus):** code read as a whole; wiring, cache, edges and speed clean; two MAJORs (abbreviations, mixed-case
  product and unit names) FIXED with a fixed abbreviation list after a wider shape leaked 1,381 keys in my own probe
  run (b3af7604eb).
- **Round 6 (Sonnet):** no BLOCKER, no MAJOR (about half a million keys). Converged (69bf3f0ee9, 6188af7937).

Every fix has a test that fails on the code before it; mutants killed per round: 8 of 8, (removal), 7 of 8 (the
survivor is a deliberate narrowing with no observable effect, named in the plan), 5 of 5, 9 of 9.

### Known limits and costs, in the plan

- Residual: a secret cut by hand into pronounceable lowercase pieces, or lowercase base36 cut at letter and digit
  boundaries (about 0.01 to 0.1 percent).
- A commit-sized hex after tree, commit, commits or blob is free (hand-built to carry a key).
- Links whose id is random stay refused: Google Docs and Drive, YouTube playlists, Notion and Medium ids, Amazon ASINs,
  Figma, LinkedIn, Spotify, UUIDs, Zillow ids, hex error codes.
- A few real words fail the word test (strengths, rhythms), and slugs with two years and another number, or many
  product versions, go over the digit cap or the mark limit.
- Callers that do not pass { plain: true } are unchanged (105,071 engine lines and 20,000 random texts compared).
