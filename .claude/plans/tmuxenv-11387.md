# tmuxenv-11387: the agent that starts the tmux server no longer gives it its whole environment

Card: kosmos#11387 (follow-up of #11382).

## Problem
After a reboot, launchd starts every agent at once, and usually an agent's `tmux new-session` is what starts the tmux server. tmux then copies that client's whole environment into the server's global one, and every later pane on the machine inherits it: one agent's board port, token or provider key. #11382 removed the four account variables. The rest still leaked.

## Change
- `bin/agent-supervisor.sh`, `tmux_new_session`: every exported variable is dropped before `new-session` except a short list that is the same for every agent of this person (tmux's own update-environment names, what tmux reads, home and shell, language, the desktop session, proxies and certificates).
- What an agent's own pane needs already goes to it by `-e` or the one-use secrets file. On a running server a client's other variables were never used, so no pane could rely on them.

## Decisions
- **A keep list, not a drop list.** A drop list misses the next variable somebody adds.
- **The list is inside the function.** Tests lift the function out by name, so a separate helper broke them.
- **update-environment names stay.** Measured on tmux 3.6a: a client without SSH_AUTH_SOCK takes it away from a new pane, even on a running server.
- **The four account variables are also dropped by name**, for a bash built without `compgen`.
- **Not a cleared environment (`env -i`)**: that would put the kept values in a process's arguments.

## Weakest premise
A variable a person set for the whole login (for example a provider key, with `launchctl setenv`) reached every pane when an agent happened to start the server, and no longer does. It never did when something else started the server, so it was not dependable. The card asks for exactly this. If somebody is found relying on it, the answer is a named variable in Kosmos's own settings, not a longer list here.

## Tests
- New `engine/supervisor-tmuxenv-11387.test.js`: real tmux on a private socket, with a control that shows the leak without the change.
- The stand-in tmux scripts used to be told where to record through the supervisor's environment, which is exactly what is now dropped. `test-support/tmux-with.js` gives a stand-in its settings directly; the shell suites' stand-ins find their own folder. No assertion was changed, and nothing was added to the product for tests.
