# Wire four more checks into the release gate (#812, batch 2)

Branch `wire-batch2-812`. Follows `wire-full-width-812` (kosmos#828, merged), the first of the corrected-15 batch.

## What changed

Added four more of the corrected 15 genuinely-unwired checks to the B8 batch in `tools/browser-checks.sh`, all sharing the existing board's fixture fleet (`write_fleet`, called inside `boot_board`) with no extra setup needed:

- `render-list-row.js` -- the not-running row in the list layout, measured cell by cell (#278). No output-dir argument (doesn't screenshot).
- `render-not-running.js` -- the card and tile for an agent Kosmos knows about that isn't running (#278). No output-dir argument.
- `render-org-chart.js` -- the org chart itself: opaque faces, no hub stroke, a pressable callout (#284). No output-dir argument.
- `render-survival.js` -- the panel naming agents that won't come back after a restart (#277). Takes an output-dir argument, given `$sb7/shots-survival`.

All four confirmed against their own doc comments / `KOSMOS_URL` env usage before wiring (none needed anything beyond what B8 already provides). Added to the batch's `server did not boot` fallback list too.

## Finished when

- All four appear in a real run's "ran:" list and PASS.
- The rest of the batch (everything before and after, including `render-full-width` from the prior PR) still passes.

## Not in this change

The remaining checks from the corrected 15 that need a different setup than a drop-in to B8 (render-fields, render-found-board, render-special-purpose, render-create-made -- argv-based BASE defaulting to a different port, suggesting a different board setup; render-memory-controls, render-model-change -- invocation not yet confirmed; render-update-toast -- self-contained, spawns its own server; click-first-run -- needs a specific first-run fixture, not a running board) -- batched separately once each is confirmed correct, not rushed to hit a deadline.
