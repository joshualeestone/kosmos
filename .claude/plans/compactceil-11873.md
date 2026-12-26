# compactceil-11873: measure an agent's fill against where Claude Code compacts by itself (kosmos#11873)

## Why
Measured on the fleet Mac, 12-26 (card comments 8101921637 and 8101935097):
- The board log has auto-save prompts until 12-03 and none from 12-04 on. The log is live, and auto-save is on by
  default.
- Opus 5.5 agents now compact at 355K to 413K tokens (each `compact_boundary` row's `preTokens`). In late November the
  same model compacted at 910K to 967K.
- `status.js` divides by `ASSUMED_LIMIT = 1000000`, so a full agent reads about 40%. Auto-save's 85% default can never
  be reached, and neither can its lowest option (75%).
- As a result, #11532's room note never fires, and the memory ring shows a nearly-full agent as under half full.

## Change
`engine/status.js`:
- `autoCompactIn(text)` returns the last `compact_boundary` row in a transcript tail that has `trigger` `auto` and a
  positive `preTokens`. The row is parsed as JSON and its type is checked. It records:
  - `preTokens`, `postTokens` and the row's time;
  - the model of the last turn with usage before the row;
  - whether any turn with usage comes after it.
- `ceilingFor(model, file, compacted, tokens)` is used by `readContext` in place of `limitFor`. It keeps a point per
  transcript file, and per model and Claude config folder (the folder above `projects`). The rules:
  - a point is recorded only when its model is the agent's current model;
  - a newer point replaces an older one, never the reverse;
  - the transcript's own point is used before the folder's;
  - a reading more than 25% past the agent's own point drops it; a folder point that an agent reads past is skipped
    for that agent only, so it stays for the others;
  - no folder key is used when a transcript path has no `projects` segment, and at most 500 transcript points are kept;
  - only a point below `limitFor`'s limit is used, and the reading keeps `limitFor`'s assumed flag.
- When no turn has come since the last automatic compaction, the reading is `postTokens`, not the turn before it.
  Otherwise an agent that has just compacted would read as full.

## Decided and rejected (also on the card)
- Rejected: lowering the default threshold, a fixed 400K for Opus, and a running maximum (status.js already explains
  why a running maximum fails).
- Shape 1 (read a window size Claude Code reports) is not available: transcripts carry none.

## Costs and limits
- The board reads only the last 256 KB, so a compaction is seen only while it is in that tail.
- What was seen lives in memory: after a board restart, nothing is known until a tail shows a compaction again. Until
  then the 1M assumption is used, as today.
- One compaction row's `preTokens` is the usage sum of the turn before it plus under 1K tokens (5 of 6 measured), and
  25K more when that turn's tool result was large. So a fill can briefly read just over the learned ceiling, which
  `measuredResult` caps at 100%.
- The folder key keeps one account's window off another's. Two agents on one account and one model are assumed to share
  a window. If one agent's window is larger, a folder point makes auto-save ask it for a handoff early (up to 25% past the
  point), until its own compaction gives it its own point. That costs an early prompt, not lost work.
- Only `trigger: "auto"` counts. No manual compaction was found on this Mac (1974 rows, all auto), so how a manual
  `/compact` is labelled is not measured here. The test assumes the label "manual".

## Checks
- `engine/status.test.js`, one test with these cases:
  - a manual compaction leaves 1M;
  - an automatic compaction gives 85% at 340K of 400K;
  - another agent with no boundary takes the folder point;
  - an older point does not replace a newer one, and an agent's own point comes first;
  - the own point is kept after its boundary leaves the tail;
  - a reading past the agent's own point drops it;
  - an agent reading past the folder point skips it, and the folder point stays for the others;
  - just compacted reads `postTokens`;
  - a Haiku point is not lent to Sonnet and does not replace the Sonnet folder point;
  - an Opus point is not used after a switch to Sonnet;
  - a point above 1M does not raise the ceiling.
- Each rule was taken out on its own in a separate worktree, and every one turned the test red: keeping the own point,
  the overshoot drop, deleting only the own point (not the folder's), both model checks, newest-wins, and `postTokens`.
- `engine.reachable.test.js` excuses the test seam `autoCompactSeenForTests`, as it does its siblings.
