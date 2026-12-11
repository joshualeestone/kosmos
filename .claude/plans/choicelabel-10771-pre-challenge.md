# Challenge loop proof: choicelabel-10771
diff_hash: a3f5e703f5f411dc55e225c41f7bbbd16499fc3174d61b76081881197f5be7a6
diff_base: 15ab4f17f7a9f785dcb544ff55087c2be156a215
reviewed_head: c554319b2b5ec1647229b63df393b871e59ee752

Two blind rounds (Opus 5.5, then Sonnet 5.5 over the whole change after the rebase). No blocker in either.

#### Iteration 1
- [WARNING] A long Korean choice, and a Japanese one with spaces, was still cut with no ellipsis: a word with a wide character counted as two columns. FIXED: the whole word is measured.
- [WARNING] A whole choice that fills its row, above a description with line breaks, takes the description's first line. KEPT as a known limit in the plan: the screen is the same as a two-row choice.
- [NIT] The floor of 32 overrode a known width. FIXED.
- [NIT] An address broken inside itself got a space. FIXED, with the edge case in the plan.
- [NIT] The served question now carries cols. KEPT: it is not stored and not part of the question's identity.
- [NIT] The route was not tested. FIXED: read and press through the real route at 120 columns; dropping the width at either site is red.

#### Iteration 2
- [WARNING] Symbols one column wide (a check mark, a trade mark sign) counted as two, so a choice could be cut with no ellipsis. FIXED, with a test that is red on the old rule.
- [NIT] Plan and comment wording. FIXED.
- [NIT] Two long choices alike up to the ellipsis get no buttons. KEPT, as before this change; in the plan.

The fix of iteration 2 was not read by a third reviewer; its test and the sweeps below cover it.

## Runs
- 776 choice labels on real Claude Code screens (2.1.337 and 2.1.341, 36 to 200 columns): 709 whole, 67 with an ellipsis, 0 cut without one.
- Real agents on a throwaway board, before the review fixes: four presses on long choices, both versions, right each time.
- The question, permission, window-growing and route test files: 1332 pass, 0 fail.

## Mutations, each put back
- no ellipsis; only the first row; wide characters as one column; the width not handed on (reader, read route, press route); always a space; the margin removed: each red.
