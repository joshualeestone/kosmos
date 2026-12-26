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
- again from the start if the file got shorter;
- for at most 500 transcripts, the most recently read kept.

It keeps the model of the last usage row it has passed. On an automatic boundary row (parsed as JSON, type checked,
`trigger` `auto`, positive `preTokens`) it records `{ pre, at, model }` as that transcript's point.

**Using it.** The rules:
- the agent's own point is used when its model is the agent's current model;
- it is also kept per model and Claude config folder (the folder above `projects`), where a newer point replaces an older
  one, never the reverse;
- a reading more than 25% past the agent's own point drops it, from the folder too when it is the folder point;
- a folder point that an agent reads past is skipped for that agent only;
- no folder key is used when a path has no `projects` segment;
- only a point below `limitFor`'s limit is used, and the reading keeps `limitFor`'s assumed flag.

**Not done:** the reading right after a compaction, before the next turn, is unchanged. The tail then holds no usage
row, so it reads as no reading, which auto-save skips. The compaction's `postTokens` was measured 100K to 150K below the
first turn after it, so it is not used as one either.

## Decided and rejected (also on the card)
- Rejected: lowering the default threshold, a fixed 400K for Opus, and a running maximum (status.js already explains
  why a running maximum fails).
- Shape 1 (read a window size Claude Code reports) is not available: transcripts carry none.

## Costs and limits
- The first read of a transcript after the board starts reads up to 8 MB of it once: measured 10 ms each on this Mac's
  seven largest live transcripts (44 MB to 121 MB), so about 180 ms once for 18 agents, in the first snapshot. Not
  staggered for that reason. Later reads read only what was appended; a backlog larger than 8 MB is read from the window
  again, keeping the transcript's point.
- A boundary with no usage row before it inside the window has no known model and is not used. A compaction more than 8 MB back is not seen until the next one; a compaction cycle here is 4 to 5 MB.
- Everything is in memory. After a board restart it is found again from the 8 MB window.
- One compaction row's `preTokens` is the usage sum of the turn before it plus under 1K tokens (5 of 6 measured), and
  25K more when that turn's tool result was large.
- The folder key keeps one account's window off another's. Two agents on one account and one model are assumed to share
  a window. If one agent's window is larger, a folder point makes auto-save ask it for a handoff early (up to 25% past the
  point), until its own compaction gives it its own point. That costs an early prompt, not lost work.
- Only `trigger: "auto"` counts. No manual compaction was found on this Mac (1974 rows, all auto), so how a manual
  `/compact` is labelled is not measured here. The test assumes the label "manual".

## Left for a follow-up card
- A ceiling taken from a compaction point keeps `limitFor`'s assumed flag, so the memory panel still says the limit is
  assumed. For an agent's own point it was in fact watched. The wording is the person's to read, so it goes through a
  design review on its own card, not this one.

## Checks
- `engine/status.test.js`, one test. Every boundary is followed by 300 KB of attachment rows, more than the tail, and a
  growing transcript is appended to. The cases:
  - a manual compaction leaves 1M;
  - an automatic one gives 85%;
  - another agent takes the folder point;
  - the own point comes first, and an older point does not replace a newer folder point;
  - the own point is kept as the file grows;
  - a compaction appended later is found and becomes the folder point;
  - a reading past the own point drops it, from the folder too when it is the folder point;
  - a row that only mentions `compact_boundary` still gives its turn's model;
  - an agent past the folder point skips it, and the point stays for the others;
  - a Haiku point is not lent to Sonnet and does not replace the Sonnet folder point;
  - an Opus point is not used after a switch to Sonnet;
  - a transcript longer than the first window is read from inside it;
  - a boundary with no turn before it in the window is not used;
  - a backlog larger than the window is read again from the window, to the end of the file, and keeps its point;
  - the folder point is keyed by model and config folder, and another folder's point is not used;
  - after a read the scan has reached the end of the file;
  - a point above 1M does not raise the ceiling.
- Mutants, one at a time in a separate worktree, each turning the test red:
  - scanning only the 256 KB tail;
  - no overshoot drop;
  - no overshoot skip for the folder point;
  - no newest-wins;
  - no model check on the own point;
  - manual compactions counted;
  - a point above the limit used.
- `engine.reachable.test.js` excuses the test seam `autoCompactSeenForTests`, as it does its siblings.
