# memhint-12016: Auto-save on, the agent page drops "Memory nearly full."

Addresses kosmos#12016, second part. Ruling (relayed by Splinter 12-30 17:24): a person should never see the words
"memory is nearly full" with Auto-save on, and the same words on the agent page read as that notice. Keep the meter
(the gauge itself), drop the hint text when Auto-save is on.

## Calls
- The page learns Auto-save's state from GET /api/settings (`autohandoff.enabled`), the same read the Settings switch
  uses. A page global AUTOSAVE_ON is null until read; the Settings paint and save set it; the agent page reads it
  each time it opens and repaints the Memory box when the answer lands.
- Unknown (no answer yet from a failed read) shows today's words: the page never hides a warning on a guess.
- With Auto-save on and the agent at or past the near-full mark, the Memory box shows the meter and its figure and no
  sentence. Below the mark the "Room to spare" line stays, on or off.
- The header badge (the near-full number) is a figure, not words, and is unchanged.
- Built on quiet-12016 (PR #12024); opened only after #12024 merges, then rebased onto main.
- Round 2: before the first answer the agent page paints the box without the sentence ('pending') and paints it again
  when the read lands, so a person with Auto-save on (the default) never sees the words flash. A failed first read
  then shows today's words; a failed later read keeps the last known value. The read runs on every open.
- Round 4: a browser-check assertion in docs/browser-checks/render-detail-ring-1915.js at 88% (no words with Auto-save
  on, the words off, gone again back on). Playwright is not on this Mac, so it runs only in CI.
- Rounds 6 to 9: a read of the setting is dropped only when a Settings paint or save STORED a value while it was out
  (a counter of stores, so a save that started before the read and stored after it still wins); a paint that only
  started or failed leaves the read's answer standing. A store repaints the open Memory box.

