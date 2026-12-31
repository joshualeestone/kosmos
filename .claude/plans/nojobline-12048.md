Follow-up to kosmos#12016 (PRs #12024 and #12027, in 0.8.82).

## What a person sees

With Auto-save on, an agent that Kosmos did not start (one started by a launchd job or by hand, outside Kosmos) gets this line in its direct conversation, and in each of its rooms once per climb, every time its memory passes the Auto-save level:

> Auto-save cannot restart <name> by itself: Kosmos cannot find how it was started. To start it fresh, start it again yourself the way it was first started.

It was seen on 0.8.82 in the operator's direct conversation with one fleet agent (12-31 10:27 CST), and for a second fleet agent at 02:44. The operator's words: "Still getting these messages in here that I shouldn't see."

## Why

`engine/autohandoff-sweep.js` `cannotRestartNote` speaks for every reason `restartBlocker` gives. For the three where Kosmos has no launch of its own to repeat (`Kosmos cannot read it`, `Kosmos did not start it`, `Kosmos cannot find how it was started`; the `NO_DIALOG` set), the person can do nothing from Kosmos, and the agent is restarted by whatever started it. So the line is a notice they cannot act on, and it repeats on every climb. #12016 kept it on purpose ("a failed restart is told"). That was wrong for this group: nothing failed here, because Kosmos never had a restart to make.

## Decision (Ice Cream Kitty, from Splinter's report, 12-31)

- For the `NO_DIALOG` reasons: **no line for the person at all**, in rooms or in the direct conversation.
- The agent's own session gets the note instead: the handoff prompt's closing line says Kosmos cannot restart it by itself, so it keeps working and gets restarted the way it usually is.
- Unchanged: the line for the reasons where the person *can* act from Kosmos (restarts off on this computer, Windows, not a Claude agent). They keep the Restart dialog steps.
- Unchanged: the give-up and stuck lines for a restart Kosmos promised and could not make.

**Weakest premise:** that a person whose agent Kosmos did not start never needs Kosmos to tell them. Someone who started an agent by hand in a terminal may not know Auto-save will not restart it. The handoff still gets written, and the agent's own session is told. **What would change it:** a report from someone who expected Auto-save to restart a hand-started agent.

## Finished looks like

1. An agent Kosmos did not start climbs past the level: no Kosmos line in its rooms or its direct conversation, and its handoff prompt says Kosmos cannot restart it.
2. An agent on a board with restarts off still gets the existing line with the dialog steps.
3. Tests pin both, and the old line is gone for the `NO_DIALOG` reasons.
