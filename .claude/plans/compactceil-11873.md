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
`engine/status.js`. `readContext` measures a fill against `ceilingFor(model, file, tokens)` in place of `limitFor`.

**Finding the compaction.** The `compact_boundary` row is NOT in the 256 KB tail `readContext` reads: Claude Code writes
about 1.6 MB of summary and attachments after it before the next turn (measured 12-26, my own transcript and a
reviewer's sample of 111 boundaries). So `compactionScan(file)` scans each transcript forward on its own:
- the first time, from `autoCompactSeen.scanBytes` (8 MB) before its end, skipping the first, partial line;
- after that, only the bytes appended since, up to the last whole line;
- again from 8 MB before its end if the file got shorter;
- for at most 500 transcripts, the most recently read kept.

It keeps the model of the last usage row it has passed. On an automatic boundary row (parsed as JSON, type checked,
`trigger` `auto`, positive `preTokens`) it records `{ pre, model }` as that transcript's point.

**Using it.**
- The transcript's own point is used when its model is the agent's current model.
- A reading more than 25% past the point drops it.
- Only a point below `limitFor`'s limit is used, and the reading keeps `limitFor`'s assumed flag.
- A point is never lent to another transcript.
- Sidechain (subagent) rows do not set the model.

**Not done:** the reading right after a compaction, before the next turn, is unchanged. The tail then holds no usage
row, so it reads as no reading, which auto-save skips. The compaction's `postTokens` was measured 100K to 150K below the
first turn after it, so it is not used as one either.

## Decided and rejected (also on the card)
- Rejected:
  - lowering the default threshold;
  - a fixed 400K for Opus;
  - a running maximum (status.js already explains why it fails).
- Shape 1 (read a window size Claude Code reports) is not available: transcripts carry none.
- Removed in review: a point shared per model and Claude config folder, which an agent with no compaction of its own
  would borrow.
  - Why: nothing keys the window itself, so one agent on a smaller window would make another read full, and send the
    room note and the "memory is nearly full" line falsely. Four review rounds found defects in that shared path.
  - The cost: a new session's first climb, before its first compaction, gets no prompt. Every later climb does. So does
    a session whose last 8 MB holds a compaction when the board starts.
  - Weakest premise: that a false "nearly full" in a room is worse than a missed prompt on a session's first climb.

## Costs and limits
- The first read of a transcript after the board starts reads up to 8 MB of it once. Measured 10 to 15 ms each on this
  Mac's seven largest live transcripts (44 MB to 121 MB), so about 270 ms once for 18 agents, in the first snapshot. Not
  staggered for that reason.
- Later reads read only what was appended. A backlog larger than 8 MB is read from the window again, keeping the
  transcript's point.
- A compaction more than 8 MB back is not seen until the next one; a compaction cycle here is 4 to 5 MB.
- A boundary with no usage row before it inside the window has no known model and is not used.
- Everything is in memory. After a board restart it is found again from the 8 MB window.
- One compaction row's `preTokens` is the usage sum of the turn before it plus under 1K tokens (5 of 6 measured), and
  25K more when that turn's tool result was large.
- Only `trigger: "auto"` counts. No manual compaction was found on this Mac (1974 rows, all auto), so how a manual
  `/compact` is labelled is not measured here. The test assumes the label "manual".

## Left for a follow-up card (review round 8 was the cap)
- No lower bound on a point: a small `preTokens` would become the ceiling. Measured on this Mac: 1976 automatic rows,
  smallest 200,074, 1st percentile 205K, median 368K.
- The first read allocates up to 8 MB per transcript at once, so about 150 MB in short-lived buffers across 18 agents in
  the first snapshot. A final line longer than 8 MB with no newline yet would be read again on every snapshot.
- A backlog restart keeps the old point and skips any boundary in the bytes it skips, and a boundary with no known model
  in the new window replaces the kept point.
- A ceiling taken from a compaction point keeps `limitFor`'s assumed flag, so the memory panel still says the limit is
  assumed. For an agent's own point it was in fact watched. The wording is the person's to read, so it goes through a
  design review on its own card, not this one.

## Checks
- `engine/status.test.js`, one test. Every boundary is followed by 300 KB of attachment rows, more than the tail, and a
  growing transcript is appended to. The cases:
  - a manual compaction leaves 1M;
  - an automatic one gives 85%;
  - another agent is not lent the point;
  - the point is kept as the file grows, and the scan reaches the end;
  - a compaction appended later is found;
  - a reading past the point drops it;
  - a Haiku point is not used for Sonnet, nor an Opus point after a switch to Sonnet;
  - a subagent row does not set the model;
  - a row that only mentions `compact_boundary` still gives its turn's model;
  - a half-written last line is read once whole;
  - a file that got shorter is read again;
  - a transcript longer than the first window is read from inside it;
  - a boundary with no turn before it in the window is not used;
  - a backlog larger than the window is read from the window and keeps its point;
  - a point above 1M does not raise the ceiling.
- Twelve mutants, one at a time in a separate worktree, each turned the test red:
  - scanning only the 256 KB tail;
  - no overshoot drop;
  - no model check;
  - manual compactions counted;
  - a point above the limit used;
  - sidechain rows counted;
  - a half line consumed;
  - no rescan of a shorter file;
  - no backlog restart;
  - the point not kept on restart;
  - an unknown model filled in;
  - a mention row returning early.
- `engine.reachable.test.js` excuses the test seam `autoCompactSeenForTests`, as it does its siblings.
