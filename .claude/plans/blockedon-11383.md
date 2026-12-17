# kosmos#11383: a blocked report re-set on something else is reminded as a day old

## What the card says

From a daily feedback report (one install, 0.8.63, not reproduced). An agent re-set its `blocked` report hours earlier,
with new wording, and still got the "standing over a day" reminder (engine/stalereport-nudge.js).

## Cause (read from the code)

The reminder, and `kosmos report show`, age a waiting report by `askedAt`, the start of its run (selfreport.read). A run is
keyed on state + `because` (the free text) + project (+ held, for a question). A blocked report carries two texts: the
words after the state (`because`) and what it is blocked on (`--on`). `--on` is not in the key, so a block re-set on
something else, with the same or no free text, kept the first block's start and was reminded as a day old.

## The call

Key a `blocked` run on its `--on` too (selfreport.js, the one place a run start is computed). A block on something else is a
new block, dated from when it was set.

## What I rejected

- **Refresh on every re-report** (the card's literal "count from the latest refresh"). A refreshed time is the lie the
  run rule exists to catch: an agent that re-reports the same block every hour would never be reminded. The same block
  reported again stays one run, as before; the control test pins that.
- **Add `--on` for `needs_you` too.** A question's `askedAt` also places it in the chat (#5943), and its words are the ask.
  A different `--on` with the same question stays one ask.
- **Add `--owner` or `--until`.** `--until` already holds a reminder back (untilDefers, #6683); `--owner` was not in the
  report.

## Review 1 (Opus)

- MINOR, fixed: the report hook writes Kosmos's own provider blocks as `blocked --auto --on "provider api (<kind>)"`, so an
  outage changing kind would have restarted the card's wait time (display only; the reminder skips automatic blocks).
  A block by 'auto' is keyed as before; tested.
- MINOR, left: a slightly different `--on` can now hide a stale wait. Changing the free text already could, so the
  exposure is the same in kind.
- Gap filled: adding `--on` to a block that had none is a new block; tested.

## Weakest premise

That the agent's "new wording" went into `--on`. If it changed the free text, the run already restarted and the reminder
would not have fired; then the cause is elsewhere (a reminder recorded for the old run and matched again, or a clock).
The report gave no command line. What would change my mind: a reproduction where the free text changed and the reminder
still came.

## Test

engine/stalereport-on-11383.test.js:
- A block re-set on something else is dated from the re-set and not reminded.
- Control: the same block re-reported keeps its first time and is reminded.
- New free text still restarts the run, and a new `--on` with the same text now does too.
- A question with the same words and a different `--on` stays one ask.

Without the change, the two re-set cases fail and the two controls pass.

Neighbours: answeredq-5943, stalereport-nudge-5959, status.waitingsince-5942, heldq-7915, askwait-11009 and
diagnostics-5959 pass (80 of 80 with the new file).

## Review 2 (Sonnet): converged

No blocker or major. MINOR, left: rows from before the `by` field (#565 to #1453) have no `by`, so an old provider block
would be keyed on its `--on`; months old, outside the read window, and matching the text would also catch an agent's own
block. Mixed auto/agent sequences and the cut-tail rule checked correct. NIT on the "(review 1)" pointer, left.
