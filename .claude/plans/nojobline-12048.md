Follow-up to kosmos#12016 (PRs #12024 and #12027, in 0.8.82).

## What a person sees

With Auto-save on, an agent that Kosmos did not start (one started by a launchd job or by hand, outside Kosmos) gets this line in its direct conversation, and in each of its rooms once per climb, every time its memory passes the Auto-save level:

> Auto-save cannot restart <name> by itself: Kosmos cannot find how it was started. To start it fresh, start it again yourself the way it was first started.

It was seen on 0.8.82 in the operator's direct conversation with one fleet agent (12-31 10:27 CST), and for a second fleet agent at 02:44. The operator's words: "Still getting these messages in here that I shouldn't see."

## Why

`engine/autohandoff-sweep.js` `cannotRestartNote` speaks for every reason `restartBlocker` gives. For the three where Kosmos has no launch of its own to repeat (`Kosmos cannot read it`, `Kosmos did not start it`, `Kosmos cannot find how it was started`; the `NO_DIALOG` set), the person can do nothing from Kosmos, and the agent is restarted by whatever started it. So the line is a notice they cannot act on, and it repeats on every climb. #12016 kept it on purpose ("a failed restart is told"). That was wrong for this group: nothing failed here, because Kosmos never had a restart to make.

## Decision (Ice Cream Kitty, from Splinter's report, 12-31)

- For the `NO_DIALOG` reasons (Kosmos did not start it, cannot find how it was started, cannot read it): **no line for
  the person at all**, in rooms or in the direct conversation. The tick keeps such a climb decided, so its later prompts
  do not read the reason again.
- The agent's own session is told instead: the handoff prompt's closing line reads "Kosmos cannot restart you by itself.
  Keep working after this, and refresh the handoff as the work moves."
- **Exception, a window linked by hand** (kosmos#8724: ours, its window named as its session, a register entry with no
  launch job). The Restart dialog can set it up, so the person can act, and is told: "Auto-save cannot restart <name> by
  itself: Kosmos has not set it up to start on its own yet. To start it fresh, open <name>'s AI Settings in Kosmos on
  your computer, press Restart under Fresh start, then Restart <name>, then "Set up and restart" when Kosmos offers it."
  (`linkedBlocker` in engine/autohandoff-sweep.js; the register is read only for a card that can be such a window, so a
  launchd agent's thread poll never pays for it. server.js `linkedCardWithoutJob` uses the card the caller holds, no
  fresh tmux read.)
- Unchanged for an agent Kosmos HAS a launch job for: the line for the reasons where the person can act from Kosmos
  (restarts off on this computer, Windows, not a Claude agent, a paused swarm stays silent as before), with the Restart
  dialog steps; and the give-up and stuck lines for a restart Kosmos promised and could not make.
- **Order in `restartBlocker` (reviews 4 and 5):** card unreadable, not ours, then the launch job, then the runner, the
  swarm and the board. The dialog's "Write a handoff, then restart" needs a launch job whatever the other reason is, so
  an agent with none is silent on a board with restarts off, and for a non-Claude or paused-swarm agent, too.
- **Cost of that order on Windows (review 6, accepted):** a board that restarts nobody (every Windows board) now reads the
  job before returning, where it used to return first. On Windows `jobPresence` answers from the memoised listing, and
  only an agent the listing does not show (or an unreadable listing) costs a per-name `schtasks /Query`. Accepted because
  the status snapshot already asks every agent's job presence on each poll (kosmos#9998), and win32job memoises a
  per-name answer for 2 s, so the thread read asks the same question the poll just asked. Also on Windows: when the
  listing cannot be read and the query answers "unknown", a Kosmos-started agent used to get the Windows line and now
  gets nothing; its steps would have needed the job that could not be found. What would change it: a Windows report of
  a slow conversation page on an over-threshold agent.
- **A failed read silences a climb's room note (review 7, accepted):** NO_JOB also covers a job that could not be read,
  and a failed register survey makes a linked window look unlinked. The tick keeps a silent reason decided for the climb,
  so a one-off read failure on its first prompt sends no room note for that climb. The direct conversation recomputes on
  each read and recovers. Accepted because retrying would ask again on every prompt of every climb of every launchd agent
  Kosmos did not start, which is the common silent case; the next climb is decided afresh.

**Weakest premise:** that a person whose agent Kosmos did not start never needs Kosmos to tell them. Someone who started
an agent by hand in a terminal may not know Auto-save will not restart it. The handoff still gets written, and the
agent's own session is told. **What would change it:** a report from someone who expected Auto-save to restart a
hand-started agent.

## Finished looks like

1. An agent Kosmos did not start climbs past the level: no Kosmos line in its rooms or its direct conversation, and its
   handoff prompt says Kosmos cannot restart it.
2. A window linked by hand with no launch job still gets a line, with the Set up and restart steps.
3. An agent on a board with restarts off still gets the existing line with the dialog steps.
4. Tests pin all three, with controls, and the old "start it again yourself" line is gone.
