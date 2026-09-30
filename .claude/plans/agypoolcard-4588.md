# agypoolcard-4588: a card held by a colleague's pause says so (#4588 part 3)

Card: #4588 ("show the shared pool" in its title). Stacked on PR B (agyhold-4588), which is stacked on PR A.
Found by PR B's review 11; recorded on the card (comment 5903897664).

## Call
- engine/agyquota.js `poolPausedAt(now)`: the pool's reset while still ahead, from the memory alone (no roster).
- engine/status.js, the post-reset branch: if the pool is paused past this agent's own reset, the card reads
  rate_limited (Paused): "its own quota reset at X, but another agent on this Google account is still paused until Y,
  and they share one quota", with the time in a new `poolUntil` field; the snapshot copies poolUntil.
- web/index.html stateReason: "Waiting for the shared Google quota. Another agent on this account used it up; it
  resets at Y."

## Rejected
- Putting Y in quotaUntil: quotaUntil feeds the pool memory (notePool), so a card echoing the pool's reset would keep
  the pool held after the colleague's reset was corrected (a self-sustaining hold).
- Showing every idle agy colleague as Paused while the pool is held: they have no quota report of their own, and the
  card rule keys on the agent's own report; left for later if wanted.

## Weakest premise
The memory is fed by the timers and the resume sweep each minute, so the card can lag a sweep behind a new pause or a
correction; and after a board restart the memory is empty until a sweep runs.

## Measured
- engine/status.agypoolcard-4588.test.js 3/3, web.agypoolcard-4588.test.js 1/1, with PR A's status and web files and
  engine/agyhold-4588.test.js: 42/42.
- Both browser-check gates run directly: the web/ gate accepts the Browser-check trailer; the surface gate passes.
