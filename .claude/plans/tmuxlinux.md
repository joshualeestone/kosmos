# Plan: tmuxlinux (kosmos#9407)

Goal: a Linux board started without AGENT_WORKFORCE_TMUX_BIN can restart and remove a running agent.

1. Measure every Linux start path for the variable (done; table on #9407 and #9405).
2. Route remove.js's two Homebrew-literal fallbacks (sessionOps, removeInner) through connect.tmuxBinPath. Done.
3. Test that reds on the literal: engine/remove.linux-tmux-9405.test.js. Done, mutation measured.
4. Blind review, full validation, proof, PR, merge, content check on main, close #9407.

Status: steps 1-3 done; review 1 converged (0 BLOCKER); validation passed on 79095a8388.
