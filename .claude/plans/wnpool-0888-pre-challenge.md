---
pre_challenge: true
method: challenge-loop
branch: wnpool-0888
diff_hash: 71fe67e75f6a4d79c6045e6c02d3d95ee804f5baf0d70d2e16c9b13bc51de6d8
validation: passed (yarn test:pre-pr PASSED rc 0 (80 test files and the gates), on beb4873d5a)
subdir_audit: passed (no subdir CLAUDE.md in the diff)
timestamp: 2027-01-01T20:55:58Z
iterations: 3
converged: true
---

# wnpool-0888: challenge-loop proof

## Iteration 1 (sonnet, blind): 1 BLOCKER, 1 WARNING, 0 CONVENTION, 1 NIT

- [BLOCKER] lastProdWin stayed 0.8.85 while Windows prod went to 0.8.87 at 14:46 CST, a minute after the first commit; prod-check exited 3. Fixed: lastProdWin set to 0.8.87 by hand as the tool asks, then `stamp 0.8.87 --platform=windows` (0 notes); prod-check exits 0.
- [WARNING] the Browser-check trailer said "What's New text only"; no What's New text changed. Fixed: the trailer now says no What's New text changes and no web/ file is touched.
- [NIT] the message said build writes lastProd; `shown` does. Fixed.

## Iteration 2 (opus, blind): 0 BLOCKER, 1 WARNING, 0 CONVENTION, 3 NIT

- [WARNING] the head commit's message said the 0.8.83 web/whats-new.json had no Windows-only line; it has one (still pending, never shown). The true reason is that the file names 0.8.83 with no `also`, so no window opened. Fixed: the pool commits were folded into one whose message gives that reason.
- [NIT] the first commit's lastProd sentence and trailer: fixed by the same fold.
- [NIT] times: the pointer commit is 14:36 CST, the promote run ended 14:44. Fixed in message and plan.

## Iteration 3 (sonnet, blind): 0 BLOCKER, 0 WARNING, 0 CONVENTION, 2 NIT. Converged.

- [NIT] "0.8.86 never reached prod" is proven for Mac and Linux only. Fixed in the plan.
- [NIT] the plan did not say step 1b-ii still stops the 0.8.88 cut on no Mac highlight. Fixed in the plan.

Each round replayed the tool sequence on a clone at 5c1c15cfc3 and found the pool file byte-identical; prod-check exits 0; all three prod pointers name 0.8.87; no note is left unstamped; merge with current origin/main is clean.

## Final ledger
1 [BLOCKER] fixed, 2 [WARNING] fixed, 0 [CONVENTION]; 6 [NIT] fixed. Converged at iteration 3.

Validation: yarn test:pre-pr PASSED rc 0 (80 test files and the gates), run on beb4873d5a.
