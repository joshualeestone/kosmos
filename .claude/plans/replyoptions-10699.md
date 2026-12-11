# kosmos#10699 part 2: answer buttons on a reply (`kosmos reply --option`)

## Finished looks like
- `kosmos reply --option "Yes" --option "No" "Ship it tonight?"` keeps the answers on the reply's row.
- The board page and the iPhone app draw them as buttons under that reply. A tap sends the answer's words as the person's own message; typing still works.
- A reply without `--option` is unchanged.
- On an older Kosmos the reply still goes, and the command says no buttons will show.

## Decision (written on the card at 17:16): a new flag, not the question menu
The question menu (DM_CHOICES) is Claude Code's own on-screen prompt, read from the agent's pane, and a press there sends a key, not words. An agent's reply has no prompt waiting for a key. So answers ride on the reply's row (`options`) and a tap is an ordinary message.
- Rejected: reusing the menu. It would need a fake prompt in the pane, and it breaks while the agent is working.
- Rejected: one message per answer.

## Calls
- Up to 6 answers, each 1 to 80 characters once whitespace is folded, none twice (case-insensitive). `engine/chat.js replyOptionsProblem` checks them; the route refuses with a 400, and `appendMessage` checks them again (what is checked is what is kept). Only an agent's row keeps them.
- Answers need the question in words: a reply that is only a file's name is refused.
- Buttons are drawn on one row: the newest agent reply carrying answers, while the person has written nothing after it. Kosmos's own rows and an automatic row do not close it.
- A tap sends through the same path as the box: no waiting files, no reply-to, and the typed draft is untouched.
- A reply kept for later (another Kosmos open) carries its answers; a list that no longer passes is dropped and the words still go.
- The board answers `optionsKept: N`. An older board sends no such field, and the command then says no buttons will show.

## Weakest premise
That a question's buttons are still useful after the agent has written again without answers. It stays open until the person writes. Easy to change in one function on each side (dmOpenOptionsAt, Board.openOptionsRow).
