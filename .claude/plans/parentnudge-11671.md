# parentnudge-11671: the parent's idle nudge says who built its subtasks, and what that covers

Card: kosmos#11671 (follow-up to #11569, from feedback 12-18 to 12-21).

## Why

An agent holding part of a parent task is nudged every stall with "Every subtask under it is closed or built (1 is
built, waiting for the person...)". It is not told who built them, or that a mark on a subtask covers that subtask
only, so it opens the task each time to learn whether its own part is open. The marked line (#8067, #11144) is only
added when the nudged task is itself marked.

## Change (engine/agentnudge.js; engine/builtunseentell.js under Also)

1. `openParts`: when it adds `subs`, it also adds who marked the built subtasks (open, not held, `builtAt`):
   `builtMine` (how many this agent's mark covers: builtWho names it, or builtBy when no builtWho) and `builtOthers`
   (the other names, de-duplicated, in subtask order), and `builtNoName` (built subtasks whose mark names nobody,
   such as the person's own from the screen).
2. `nudgeText`, the subtask line: after "built" it says by whom: "by you", "by bo", "by you and bo" (at most three
   names, then "and N more"), only when every built subtask's mark names someone: with one unnamed mark among
   them, "by" would claim more than is known, so it is left out. When someone else built any and the task itself
   carries no mark (`part.marked`, whose own line already says what a mark covers), one sentence, except when
   every subtask is closed or built and the agent holds the task alone (that ending already tells it to mark its
   own part when done): "A mark on a subtask covers that subtask only, so your
   own part of this task is still open."
3. Unchanged: the counts, which arm applies, the commands offered, the repeating-task and held-only arms.

## Rejected

- Skipping the nudge when others built every subtask: the reader's part of the parent is open until they mark it
  (#11569 rejected the same skip for the wake path).
- (Reversed in flight: the builtunseentell reviewer line, the card's smaller second path, is in this change after
  all. It is one clause on a line sent once per mark, with its own test file, and leaving it would be a second card
  for the same words.)

## Also

4. engine/builtunseentell.js: the line to an agent asked to review a mark it is not covered by says whose mark it is
   and that it does not cover its own part ("That mark is rex's and does not cover your own part.
   It waits on a review..."); in the many-task list, "waits on a review of rex's mark, which does not cover your
   part". Only when the mark is certainly one agent's: the last marker (builtBy) is the builder and no other
   member has marked it since; otherwise the line is as before. The builder's own line is unchanged.

## Weakest premise

That the reported nudge is this arm: the delivered text was not seen (the install is not this computer).

## Checks

- New engine test: the parent case for holders ann and bo (built by bo; by ann; by both; with the task itself marked,
  where the sentence is not repeated; an unnamed mark), with a control that a parent with no built subtask is as
  before.
- Every test file that names agentnudge, builtunseentell, nudgeText or openParts (48 files), run whole.
