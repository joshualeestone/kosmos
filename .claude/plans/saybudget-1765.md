# saybudget-1765: the channel helper fits its whole life inside the time say() gives it (#1765 item 4)

**Posture:** production

## Finished looks like
1. A busy-pipe connect followed by a slow owner check can no longer push the Windows channel helper past say()'s bound, where it was killed and read as "unsure".
2. The connect and the check spend one budget (the conversation's bound plus the check's bound); the conversation gets what is left, never more than its own bound.
3. With nothing left before the request is written, the answer is a definite no in plain words, and nothing reaches the channel.
4. When connect and check together fit inside the check's bound, the conversation still gets its full bound; a slow connect shortens it. Off Windows (no check) nothing changes.
5. Below a floor (half the conversation's bound, at most 1.5 s) nothing is written, so a sliver of time cannot turn a delivery into "unsure". The helper exits once its verdict is out.

## Change
- `engine/win32channel.js` `clientMain`: one start time and one budget; after the owner check, the remaining budget caps the conversation's timeout, and an empty budget is a definite no. `checkBudgetMs` and `now` are test seams.
- `engine/win32channel.budget-1765.test.js`: the three cases plus the clock seam and the no-check case; the budget-used, shortened-conversation, clock and sliver cases fail on main; the fast-check and no-check controls pass on both.

## Not in scope
#1765 item 1 (a PowerShell per delivery; a native owner check) and item 3 (a second Windows account).
