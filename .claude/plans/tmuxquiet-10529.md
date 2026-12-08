# kosmos#10529: a board with no agents writes "no server running" to its log

Done when: a board with no agents and no tmux server writes nothing of tmux's answer to board.log, callers read the same answers, and a test fails when any synchronous tmux call echoes again.

Cause (measured): execFileSync with no stdio echoes the child's stderr to the board's stderr (board.log). Fix: stdio ['ignore','pipe','pipe'] at chat.tmux, status.shDetail, messages.paneSession/paneClaim, sessionccd.runTmux, runningas.sh. Decided: quiet, not "say it once" (normal state, already on screen, no reader).
