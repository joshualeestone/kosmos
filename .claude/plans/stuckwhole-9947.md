# kosmos#9947: a long line of Kosmos's own left in a box for days

## What was measured (Mortals, 2026-12-04, read only; the card has the detail)
- The #6717 sweep ran every pass and left four boxes as "too long to read whole": each held about 13 rows, over
  STUCK_ROWS_MAX (6), and the board had no unsent record to press.
- Each held a line of Kosmos's own (an instructions notice, a community reminder from 11-28), logged as placed or
  sent, that never reached Claude: it is in none of the agents' transcripts.
- Why Claude took no turn is not answered here (the four Claude processes started in one second on 11-24).

## What this changes
- `deliver` keeps a sha256 of each pasted line at least TYPED_MIN (400, spaces not counted) characters long, for its pane: five per pane,
  200 panes, 14 days, in `typed-lines.json` under the data root (owner-only, through securewrite). Hashes only.
- `recoverStuckInput`: a box over STUCK_SCROLL_ROWS (7: a pasted line scrolls at 7, so a 7-row box may be the end of
  a longer text) that reads exactly as one of those lines goes the existing draft
  path (save as a draft in the conversation, then clear a row at a time). It is never pressed: the line is stale.

## Decisions
- Save and clear, not press. Rejected pressing: a six-day-old reminder sent as if new.
- A hash of the whole squashed text, not the end. Rejected an end match: a scrolled box shows only an end, and words
  above it may be a person's. A scrolled box never matches, so it is still left (test).
- Only long lines are kept. A short line already goes the draft path, and its hash could be guessed back.
- Rejected raising STUCK_ROWS_MAX, and clearing any box that reads like a Kosmos notice (a person can paste one).

## Not here
- The four boxes on Mortals today: their lines were typed before any record existed, so they are still left. The
  21:00 restart of those agents clears them.
- A `left` text reaching the card or the phone, not only the log; and the list's "since" starting again at every
  board restart. Both noted on the card.

## Weakest premise
1. That no Claude Code version scrolls a pasted line inside its box at more than 7 rows. Measured: 2.1.302 and 2.1.304
   scroll at 7 (pane heights 15, 24, 40, 60), which the 7-row gate covers. 2.1.337 (this Mac, 12-04, 256-byte chunks
   as Kosmos pastes, panes 80x24 and 80x50) does not scroll at all: 600, 1,200 and 2,400 characters drew 9, 17 and
   34 rows with the line's first word on the prompt row. A version that scrolled at, say, 13 rows could show only the
   end of a person's text followed by our line; that needs a person to have typed in front of our line (Kosmos never
   pastes into a box that holds text) and then left the box detached for 10 minutes.
2. That the box squashes to exactly what was pasted. It does for a line pasted whole (composerIsAll relies on the
   same); Mortals' 13-row boxes of about 1,000 characters most likely came back by restore (Claude Code putting the
   line back after Enter), and the restored text is the line pasted.
3. That a person's own long message, sent through Kosmos and later recalled from the box's history, is touched only
   once it sits 10 minutes detached and unchanged (recalling needs a terminal attached, and an attached box is
   left). It is then saved as a draft first.

## Review ledger
| round | model | finding | outcome |
|---|---|---|---|
| 1 | Sonnet | WARNING: a 7-row box may be scrolled, its end all of one of ours, a person's words above | FIXED: rows > STUCK_SCROLL_ROWS; test with an 8-row control |
| 1 | Sonnet | WARNING: TYPED_MIN 200 keeps hashes that can never be used | FIXED: 400 |
| 1 | Sonnet | NIT: expired hashes stay on disk until evicted | FIXED: dropped on load, so the next save leaves them off |
| 1 | Sonnet | NIT: wrap the record call in its own try | REJECTED: saveTyped already swallows the only throw; a second guard is unreachable. Test: a record that cannot be written leaves the delivery placed |
| 1 | Sonnet | NIT: the comment overclaims for hidden text | FIXED with the first |
| 1 | Sonnet | NIT: expired hashes dropped on load (above) | SUPERSEDED in round 2: dropped at every save, load filter removed as a duplicate |
| 2 | Opus | WARNING: a box taller than the pane could hide a person's words above our line | NO CHANGE, premise recorded: the box is read from its last prompt row and the capture reads 40 rows of history, so a tall box's top is still read (reasoned from status.composerText) |
| 2 | Opus | WARNING: no tests for the caps and eviction order, a person's words after our line, or that a failed save was tried | FIXED: three tests, mutants for each cap and the order |
| 2 | Opus | NIT: a running board writes hashes past their days back to disk | FIXED: every save prunes |
| 2 | Opus | NIT: two writers can lose each other's hashes | REJECTED: a lost hash fails safe (the box is left); same as the unsent store |
| 2 | Opus | NIT: a hash stamped in the future (clock set back) outlives 14 days | REJECTED: fails safe, only a whole match is drafted |
| 3 | Sonnet | WARNING: a person's own long message, recalled from history, could be cleared under them | NO CHANGE, recorded under Weakest premise: recalling needs a terminal attached, and an attached box is left; after 10 min detached and unchanged it is the #6717 stuck case, saved as a draft first |
| 3 | Sonnet | NIT: the 80-column figure is unsourced | FIXED: cites #6436's 80x24 measurement; a narrower pane fails safe (said in the comment) |
| 3 | Sonnet | NIT: test seam on the export surface | REJECTED: the module's existing seams are exported the same way |
| 3 | Sonnet | NIT: require('node:crypto') per call | REJECTED: the file already requires it inline at its other sha256 use |
| 3 | Sonnet | NIT: loadTyped does not cap or prune | REJECTED: fails safe; typedWhole checks age and the next save prunes and caps |
| 3 | Sonnet | NIT: plan's test count | FIXED: the count is for the stuck-input file alone, now said so |
| 4 | Opus | WARNING: the four Mortals boxes are not cleared by this (no record for lines typed before it) | NO CODE: said under "Not here" and on the card; the 21:00 restart clears them tonight |
| 4 | Opus | WARNING: 13-row boxes of about 1,000 characters were probably restored, not pasted (a paste that long folds) | NO CODE: plan names restore as the likely route; the hash still matches, the restored text being the line pasted |
| 4 | Opus | NIT: "whole in the box" overclaims | FIXED: "tmux took every chunk" |
| 4 | Opus | NIT: nothing pins the paste-succeeded condition | FIXED: test with a control; mutant M12 |
| 4 | Opus | NIT: a synchronous save between paste and Enter | REJECTED: the unsent store saves the same way at the same point, and the Enter delay is applied after it |
| 4 | Opus | NIT: an unsalted hash could confirm which notice went to which pane | REJECTED: owner-only file; templated notices are not secret |
| 4 | Opus | NIT: rendering differences turn a match into a miss | REJECTED: fails safe (left as before) |
| 5 | Sonnet | WARNING: a version that scrolls above 7 rows could show only our line after a person's text | MEASURED 2.1.337 instead: it does not scroll in the box at all (premise 1); no code |
| 5 | Sonnet | WARNING: store the row count with the hash | REJECTED: a box scrolled to show only our line draws exactly our line's rows, so a row count cannot tell the two apart |
| 5 | Sonnet | CONVENTION: the premise section was garbled | FIXED: one premise per item |
| 5 | Sonnet | NIT: TYPED_MIN boundary untested | FIXED: 399 and 400 test |
| 5 | Sonnet | NIT: two tests leave the record file behind | REJECTED: beforeEach resets it for every test |
| 6 | Opus | WARNING: unsentdrafts MAX_TEXT comment says a whole box is at most six rows | FIXED: one line |
| 6 | Opus | NIT: 400 letters rarely reaches 8 rows on an 80-wide pane | COMMENT FIXED; value kept: it is what lets a 60-wide pane benefit, and an unused hash costs one slot |
| 6 | Opus | NIT: no test for an attached terminal on this path | FIXED: test with a detached control |
| 6 | Opus | NIT: the comment reads as notices only; a person's long message is hashed too | FIXED: comment says both |
| 6 | Opus | NIT: the scrolled-box test is held by two causes | FIXED: a note above it names which tests pin each |
| 7 | Sonnet | WARNING: versions other than those measured may scroll differently | ALREADY RECORDED (premise 1); a row-count check cannot tell the cases apart (round 5) |
| 7 | Sonnet | WARNING: a stale Kosmos line shown as a draft may read as the person's words | NO CHANGE: the draft row says "This text sat unsent in its input box ... It was not sent.", true for any text, and a Kosmos line names itself |
| 7 | Sonnet | WARNING: a synchronous save on each long delivery | REJECTED (as round 4): the unsent store does the same at the same point |
| 7 | Sonnet | NIT: "kept for days" does not say 14 | FIXED |
| 7 | Sonnet | NIT: require per call; future-stamped entries | REJECTED (as rounds 2 and 3) |
| 7 | Sonnet | NIT: the plan's wider-suite count is from before review | RERUN at final validation (below) |
| 8 | Opus, whole branch, no plan | WARNING: nothing in the code shows the Mortals boxes were over 7 rows; if they drew 7 this does not fix them | MEASURED, read only on Mortals with the sweep's own capture and composerText: Johnny Cage and Kano 14 rows, Raiden 13 (covered); Scorpion 6 rows plus a blank row, read as 7 (NOT covered). Comment now says so. The blank-row miscount is slice 2 on this card |
| 8 | Opus | WARNING: a synchronous save between paste and Enter | REJECTED (as rounds 4 and 7) |
| 8 | Opus | NIT: a failed save is not logged | TO FOLLOW-UP (8-round rule) |
| 8 | Opus | NIT: a future-stamped entry never expires | REJECTED (as rounds 2 and 7): fails safe, capped |
| 8 | Opus | NIT: "a few thousand characters" understates a whole box | TO FOLLOW-UP: still far under MAX_TEXT |
| 8 | Opus | NIT: STUCK_SCROLL_ROWS duplicates STUCK_ROWS_MAX + 1 | TO FOLLOW-UP: STUCK_ROWS_MAX is declared below it |
| 8 | Opus | NIT: CLAUDE.md routing row does not name the record | FIXED |
| 8 | Opus | NIT: a dropped notice is not told to its sender | TO FOLLOW-UP |

Loop ended at round 8 with no BLOCKER open (8-round rule): the round-8 items marked TO FOLLOW-UP go to the card.

## Tests
engine/chat.stuckinput-6717.test.js alone: 46 (14 new); with rawwrites-8718: 48. Mutants: no check in the sweep, nothing recorded, every long box ours,
short lines recorded, no expiry, a 7-row box trusted, a save failure thrown, no per-pane cap, the wrong pane evicted, no prune on save, recorded on a failed paste, off by one at TYPED_MIN: each turns it red. Final validation (6j): every chat test, every test that reads chat.js, unsentdrafts.js or CLAUDE.md, every web test and the static guards, 775 files: 10571 pass, 1 fail, engine.reachable, which caught the new typedForTests seam unexcused. Excused with its reason; engine.reachable then 8 pass, 0 fail.
