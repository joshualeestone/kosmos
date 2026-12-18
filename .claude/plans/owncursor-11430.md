# owncursor-11430: a suggestion under Claude Code's own cursor is not typed text

Card: #11430.

## Problem
When Claude Code draws the cursor itself, the first letter of its dim suggestion ("Once fixed, resend your message") is drawn
inverse, not dim. Kosmos read that one letter as text a person had typed, so it held messages for an agent whose box was empty.
With the terminal's own cursor the whole suggestion is dim and this does not happen.

## Change
`engine/status.js`: when the first letter in the input box is inverse and dim text follows it directly, that letter belongs to
the suggestion. Anywhere else in the box it still counts as typed: when in doubt, hold.

## Why that is safe
The danger is the other way round: typed text read as an empty box, which Kosmos would paste into. Measured on Claude Code
2.1.351 in an 80x24 window: with the cursor on a typed letter (one letter alone, the first or last of several, the last of `/compact`
with its hint showing), the next thing tmux writes is a plain reset, never dim. Typing the suggestion's own first letter
("O") makes the rest of the suggestion disappear; with the cursor moved back onto that "O" the row is the inverse "O" then a
plain reset, so it still holds.

## Weakest part
- It rests on how this version of Claude Code draws its cursor and how tmux writes it down.
- A suggestion drawn after typed words, under the drawn cursor, keeps its first letter. The box is held then anyway.

## Done when
- `engine/chat.composer-6249.test.js` passes and its first row fails on main (it answers "O").
- On a throwaway board with a stand-in provider, with the drawn cursor, a message held during a sign-out reaches the agent
  after the sign-in. Run 12-17 (80x24, pretend API): without the fix it was not delivered in the 4 minutes watched; with it,
  delivered and answered after 81 seconds (on card #11430).
