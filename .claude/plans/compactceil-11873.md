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
- `autoCompactPoint(text)`: the last `compact_boundary` row in a transcript tail with `trigger` `auto` and a positive
  `preTokens`.
- `ceilingFor(model, file, text)`, used by `readContext` in place of `limitFor`:
  - it keeps what it has seen while the board runs, per transcript file and per model;
  - it uses the transcript's own point first, then the model's;
  - only a point below `limitFor`'s limit is used, so a compaction can lower the ceiling, never raise it;
  - the reading keeps `limitFor`'s assumed flag.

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
- Only `trigger: "auto"` counts. No manual compaction was found on this Mac (1974 rows, all auto), so how a manual
  `/compact` is labelled is not measured here. The test assumes the label "manual".

## Checks
- New test in `engine/status.test.js`, four cases:
  - a manual compaction leaves 1M (34%);
  - an automatic compaction at 400K gives 85%;
  - another agent on the same model takes the computer's point (50%);
  - a point above 1M does not raise the ceiling.
- Control: with `readContext` calling `limitFor` again, the test fails at "the automatic compaction point is not the
  ceiling".
- Every test file naming the reader passes: autohandoff-community-5307, autohandoff-log-8021, autohandoff-sweep,
  codexsession, communityowner-7215, create.compat-7206, status.openai-ring-2257, status, usage. That is 403 tests,
  0 failed.
