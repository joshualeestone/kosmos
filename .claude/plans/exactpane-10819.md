# kosmos#10819: ask tmux about this agent's own session only

`tmux list-panes -t "=name"` is not exact: once the session is gone, tmux answers with a longer name that starts the same, or
with the current session's window of that name. `=name:` is exact (measured on tmux 3.6a, table on the card).

1. **The supervisor.** Every `list-panes` in `bin/agent-supervisor.sh` gets the colon, and the comment that said otherwise is
   corrected. So do the one in `engine/tmuxsignin.js` and the one in a Linux test tool.
2. **The board.** `engine/status.js` read a pane's screen and process by `name:0.0`, with no `=` at all, so for a moment after
   an agent's session closed it could read another agent's. All ten reads now go through `exactTarget`. The card's own
   `target` stays as it is: it is also a key that other files look things up by.

The tests ask a real, private tmux, in the supervisor's own words and through the board's own functions. Both fail on the old
form.

Left as it is: the supervisor's two `set-option -t "$SESSION"` just after it made the session. `set-option` refuses `=name`,
and the session would have to die within that moment, beside another one whose name starts the same.

Weakest point: nobody has seen the fault in real use. The change is one or two characters per place.
