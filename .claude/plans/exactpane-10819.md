# kosmos#10819: the supervisor asks about its own session's windows only

`tmux list-panes -t "=name"` is not exact: once the session is gone, tmux answers with a longer name that starts the same, or
with any session's window of that name. `=name:` is exact (measured on tmux 3.6a, table on the card). So every `list-panes`
in `bin/agent-supervisor.sh` gets the colon, the comment that said otherwise is corrected, and so does the one in
`engine/tmuxsignin.js` (on a tmux of its own, where it could not go wrong).

The test asks every such question in the script of a real, private tmux. It fails on the old form.

Weakest point: nobody has seen the fault in real use, and it needs a session to close within a moment. The change is one
character per place.
