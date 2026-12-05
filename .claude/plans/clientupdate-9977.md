# clientupdate-9977: `kosmos agent list` says when an agent's Claude Code update waits for its restart

Card: kosmos#9977, slice 3 of 3 (slice 1 is PR #9988, this branch stacks on it).

## Problem (measured 12-04 22:00 CST on this Mac)
13 agents' processes mapped claude/versions/2.1.336 while the launcher ~/.local/bin/claude pointed at 2.1.337. Only each
agent's own pane said an update was waiting; the board, the list and the phone said nothing.

## Decision
engine/clientupdate.js reads one process: `ps -o comm=` (the launcher it was started as) resolved through its links,
against `lsof -d txt` (the binary it maps). Both must be native-installer versions; anything else says nothing.
status.js keeps it warm off the thread (CLIENT_UPDATE_TTL_MS, 10 min) using the pid the login notice's warm read already
holds (no tmux call of its own), for our own Claude panes, and the snapshot carries `clientUpdates`
[{ running, installed, agents }]. The list route keys it by sessionName as slice 1 does; rosterRow carries
clientRunning/clientInstalled for our own cards; stateLines prints one line.

Rejected: the transcript's "version" field (the newest row can predate a restart, and rows carry it sparsely); a tmux
display-message of its own (one more pane read per agent; status.sessions-gathered-9486 counts them).

## Weakest premise
That the pane leader is the Claude process (paneCcdRead's measured premise). A pane whose leader is a shell reads as
nothing, so the failure is silence, never a false line.

## Proof
engine/clientupdate.test.js (pure parts, readProcess with stubbed ps/lsof/realpath, rosterRow) and
server.agentlist-clientupdate-9977.test.js (the real route, stubbed reader: ours behind, a current control, a stranger
never read). Six mutants red. Live run of readProcess on this Mac: one group, 13 pids, 2.1.336 -> 2.1.337; pid 1 and a
shell said nothing.
