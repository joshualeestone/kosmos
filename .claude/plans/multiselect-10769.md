# multiselect-10769: buttons for Claude Code's tick-several question form (kosmos#10769, second half)

## What a person gets
On an agent's page, a question that lets them tick several answers (AskUserQuestion with multiSelect) gets buttons
instead of "answer at the computer": Tick/Untick for each row, and Submit (Next on a tab of a several-question form)
once something is ticked.

## Measured keys (Claude Code 2.1.345, throwaway sessions, on the card)
- A digit on a row toggles THAT row only; a digit on Submit/Next does nothing; Down stops at Submit.
- Submit with nothing ticked opens a review step instead of submitting, so Submit is offered only with a tick.
- On a tab the last row reads Next and the footer adds "<-/-> to switch"; Enter on Next opens the Submit tab, which
  #10788's buttons answer.

## Design
- A row button sends its digit (a toggle, never an answer).
- Submit/Next walks: Down one row at a time, re-reading the screen each time, Enter only when Submit/Next itself is
  highlighted with the same ticks the person saw; anything else refuses and keys stop.
- The form's identity includes its question, rows, ticks and (on a tab) the tab header, so a press meant for one form
  or tab can never land in another.
- A typed reply stays refused on this form (Escape there is unmeasured).
- The redraw watcher's judge (tools/lib/claude-redraw-screens.js) learns the form, as it learned #10788's.

## Limits stated, not built
- A long label that wraps in a narrow window shows only its first line on its button (claudeAskMulti does not take
  #10771's window width). The digit still reaches the right row; identical first lines refuse the buttons.
- Submit shows the made-up number the walk uses ("5 Submit: Rye"); hiding it is a page change with browser checks.
- Keys measured on 2.1.345 only; another version that behaves differently reads as a changed screen and is refused.
