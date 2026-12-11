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

### Final Ledger

| Round | Finding | Outcome |
|---|---|---|
| 1 | [WARNING] permalinks with short path names (src, pkg) and words with y or 4 consonants (nightly) refused | FIXED 04ff3f358d |
| 1 | [WARNING] dated paths /YYYY/MM/DD/ refused over the digit cap and mark limit | FIXED 04ff3f358d |
| 1 | [WARNING] a slug ending in a Notion or Medium id refused | FIXED 04ff3f358d, taken out in round 2 |
| 1 | [NIT] Google Docs, Drive and YouTube ids still refused | known cost |
| 2 | [BLOCKER] a hex key after three words passed (round 1's slug-id allowance) | FIXED e912268955, allowance removed |
| 3 | [WARNING] a site id beside any other digit went over the cap (Stack Overflow, The Verge) | FIXED 6fbf00ecc6 |
| 3 | [WARNING] bill numbers, PMC ids and real-estate links refused | FIXED 6fbf00ecc6 |
| 3 | [NIT] comment wording for the word and mark rules | FIXED 6fbf00ecc6 |
| 4 | [WARNING] digit-heavy marks could stack, or sit beside a free id, carrying a random tail | FIXED 88fa770d50 |
| 4 | [NIT] comment named only one git word | FIXED 88fa770d50 |
| 5 | [WARNING] tech abbreviations and numeronyms in a slug refused | FIXED b3af7604eb (a fixed list) |
| 5 | [WARNING] mixed-case product and unit names refused | FIXED b3af7604eb |
| 5 | [NIT] a long number could stack with a site id; a commit-sized hex after a git word is free | FIXED b3af7604eb; the second is a known limit |
| 5 | [NIT] a few words fail the word test (strengths) | known cost |
| 6 | No issues found at BLOCKER or WARNING level | converged |
| 6 | [NIT] a slug with two years and another number refused; two repeated list entries | known cost; repeats FIXED 69bf3f0ee9 |
| 5 | [STRENGTH] wiring, cache, edge cases and speed checked clean | |
