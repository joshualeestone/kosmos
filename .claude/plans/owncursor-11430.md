# owncursor-11430: a suggestion under Claude Code's own cursor is not typed text

Card: #11430.

## Problem
When Claude Code draws the cursor itself, the first letter of its dim suggestion ("Once fixed, resend your message") is drawn
inverse, not dim. Kosmos read that one letter as text a person had typed, so it held messages for an agent whose box was empty.
With the terminal's own cursor the whole suggestion is dim and this does not happen.

## Change
`engine/status.js`: in a row of the input box, one inverse letter followed directly by dim text belongs to the suggestion.

## Why that is safe
The danger is the other way round: typed text read as an empty box, which Kosmos would paste into. Measured on Claude Code
2.1.351 in an 80x24 window: with the cursor on a typed letter (one letter alone, the first, or the last of several), the next
thing tmux writes is a plain reset, never dim. Those rows are in the test.

## Weakest part
- It rests on how this version of Claude Code draws its cursor and how tmux writes it down.
- A completion after typed words, under the drawn cursor, is a constructed row in the test, not a captured one.

## Done when
- `engine/chat.composer-6249.test.js` passes and its first row fails on main (it answers "O").
- On a throwaway board with a stand-in provider, with the drawn cursor, a message held during a sign-out reaches the agent
  after the sign-in.
