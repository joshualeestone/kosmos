# wnpool-0856: record the 0.8.55 prod promote in the What's New pool

**Why.** 0.8.55 was promoted to Mac prod at 16:18 CST 12-09 (Windows by Homer). main's
web/whats-new.json for 0.8.56 still carried the two 0.8.55 highlights, which prod users have already
seen, and release/whats-new-pool.json still recorded lastProd 0.8.54. docs/releasing.md says the next
`build` after a Mac prod promote reads prod, marks that version's highlights shown and records it
(#5713), and the cut's step 1b-ii stops while prod is newer than the pool records.

**What.** Run `node tools/whats-new-pool.js build 0.8.56` from the branch, commit its two output files
unchanged. No hand edit, no new pool item (owners add their own with their PRs).

**Checks.** `whats-new-pool.js prod-check` rc 0 (pool records prod 0.8.55 and Windows prod 0.8.55);
`whats-new-check.js 0.8.56` rc 0; an `--offline` rebuild equals the committed highlights;
`yarn test:pre-pr` before the PR. The commit carries the Browser-check trailer (#1720 gate, web/ change).

**Weakest premise.** #10598's highlight ("Two agents no longer answer each other non-stop") stays
for 0.8.56 although its code shipped in 0.8.55: the pool rule (#5711) is "not yet ANNOUNCED", and
0.8.55's window did not announce it. That is the tool's documented behaviour, not a choice made here.
