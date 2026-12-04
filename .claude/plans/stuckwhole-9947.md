# kosmos#9947: a long line of Kosmos's own left in a box for days

## What was measured (Mortals, 2026-12-04, read only; the card has the detail)
- The #6717 sweep ran every pass and left four boxes as "too long to read whole": each held about 13 rows, over
  STUCK_ROWS_MAX (6), and the board had no unsent record to press.
- Each held a line of Kosmos's own (an instructions notice, a community reminder from 11-28), logged as placed or
  sent, that never reached Claude: it is in none of the agents' transcripts.
- Why Claude took no turn is not answered here (the four Claude processes started in one second on 11-24).

## What this changes
- `deliver` keeps a sha256 of each pasted line at least TYPED_MIN (200) characters long, for its pane: five per pane,
  200 panes, 14 days, in `typed-lines.json` under the data root (owner-only, through securewrite). Hashes only.
- `recoverStuckInput`: a box over STUCK_ROWS_MAX that reads exactly as one of those lines goes the existing draft
  path (save as a draft in the conversation, then clear a row at a time). It is never pressed: the line is stale.

## Decisions
- Save and clear, not press. Rejected pressing: a six-day-old reminder sent as if new.
- A hash of the whole squashed text, not the end. Rejected an end match: a scrolled box shows only an end, and words
  above it may be a person's. A scrolled box never matches, so it is still left (test).
- Only long lines are kept. A short line already goes the draft path, and its hash could be guessed back.
- Rejected raising STUCK_ROWS_MAX, and clearing any box that reads like a Kosmos notice (a person can paste one).

## Not here
- A `left` text reaching the card or the phone, not only the log; and the list's "since" starting again at every
  board restart. Both noted on the card.

## Weakest premise
That the box text squashes to exactly what was pasted. It does for a line pasted whole (composerIsAll relies on the
same thing); if Claude Code ever drew a long paste differently (a fold), the box is left as before.

## Tests
engine/chat.stuckinput-6717.test.js: 36 (4 new). Mutants: no check in the sweep, nothing recorded, every long box ours,
short lines recorded, no expiry: each turns it red. Every chat test and every test that reads chat.js: 1529 pass.
