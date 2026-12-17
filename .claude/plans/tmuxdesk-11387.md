# tmuxdesk-11387: keep XDG_SESSION_DESKTOP for an agent's pane (kosmos#11387 follow-up, blocks 0.8.65)

**Problem.** `engine/supervisor-tmuxenv-11387.test.js`, "on a running server a pane still gets the names tmux takes from
every client", fails on a Mac with tmux 3.7c. `tmux_new_session` in `bin/agent-supervisor.sh` keeps the names tmux itself
takes from every client, and that list was read from tmux 3.6a.

**Measured.** tmux's source (`options-table.c`, `update-environment`): 3.6a has 9 names. 3.7, 3.7a, 3.7b, 3.7c and master
have 13: the same 9 plus WAYLAND_DISPLAY, XDG_CURRENT_DESKTOP, XDG_SESSION_DESKTOP and XDG_SESSION_TYPE. Only
XDG_SESSION_DESKTOP was not kept. A running server that is told to take a name the client does not have removes it from
the new session, so on Linux with tmux 3.7 an agent lost it.

**Change.**
1. The supervisor's line for tmux's own names holds 3.7's whole list. Three of the four moved there from the desktop
   line; XDG_SESSION_DESKTOP is new.
2. The test adds 3.7's four names to the private server's list, so an older tmux tests them too. With the supervisor
   unchanged it fails on 3.6a, naming only XDG_SESSION_DESKTOP.

**Rejected.** Reading the list from the running server at launch: with no server there is none to read, and it adds a
tmux call to every agent start.

**Weakest point.** A later tmux can add another name. The test reads the installed tmux's own list, so it fails there
again and names it.
